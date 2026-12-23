<?php

namespace App\Services\Autotask;

use App\Models\Point;
use App\Models\Setting;
use App\Models\User;
use App\Models\WorkDay;
use App\Services\Points;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;

/**
 * The Clock: each person's Autotask ticket time for a day, counted toward that day's
 * working hours (Mon–Thu 9–6, Fri 9–12; weekends off — config inventory.clock.schedule). Reaching 70 / 80 / 90% of the day is Silver / Gold /
 * Diamond, worth gold points (the day's total: reaching a higher level tops it up).
 */
class WorkClock
{
    public function __construct(private AutotaskClient $client, private AutotaskPoints $people) {}

    /** The office's today. */
    public static function today(): CarbonImmutable
    {
        return CarbonImmutable::now(config('inventory.clock.timezone'))->startOfDay();
    }

    /** [start, end] for this day, as times on that day, or null on a day off. */
    public static function hoursOf(CarbonImmutable $day): ?array
    {
        $span = config('inventory.clock.schedule')[$day->dayOfWeekIso] ?? null;

        if (! $span) {
            return null;
        }

        $at = fn (string $hm) => $day->setTimezone(config('inventory.clock.timezone'))->startOfDay()->setTimeFromTimeString($hm);

        return [$at($span[0]), $at($span[1])];
    }

    /** Hours that make 100% on this day (0 on a day off). */
    public static function target(CarbonImmutable $day): float
    {
        $span = self::hoursOf($day);

        return $span ? round($span[0]->diffInMinutes($span[1]) / 60, 2) : 0.0;
    }

    /** % of the day's hours, or null on a day off. */
    public static function percent(float $hours, CarbonImmutable $day): ?int
    {
        $target = self::target($day);

        return $target > 0 ? (int) floor($hours / $target * 100 + 1e-9) : null;
    }

    /** "silver" | "gold" | "diamond" | null. */
    public static function level(float $hours, CarbonImmutable $day): ?string
    {
        $pct = self::percent($hours, $day);
        $reached = null;

        foreach (config('inventory.clock.levels') as $name => $at) {
            if ($pct !== null && $pct >= $at) {
                $reached = $name;
            }
        }

        return $reached;
    }

    /**
     * Re-read time entries for these days (default: today and yesterday) and save each
     * person's totals; then the level points. Today is re-read at most every 2 minutes.
     */
    public function refresh(?CarbonImmutable $from = null, ?CarbonImmutable $to = null, bool $force = false): void
    {
        if (! $this->client->configured()) {
            return;
        }

        $to ??= self::today();
        $from ??= $to->subDay();

        if (! $force && Cache::has('clock:fresh')) {
            return;
        }

        $people = $this->people->matchPeople();

        if ($people->isEmpty()) {
            return;
        }

        $entries = $this->client->query('TimeEntries', [
            ['op' => 'gte', 'field' => 'dateWorked', 'value' => $from->toDateString()],
            ['op' => 'lte', 'field' => 'dateWorked', 'value' => $to->toDateString().'T23:59:59'],
            ['op' => 'in', 'field' => 'resourceID', 'value' => $people->keys()->all()],
        ], ['id', 'resourceID', 'dateWorked', 'hoursWorked', 'billingCodeID']);

        $billable = $this->billableCodes(collect($entries)->pluck('billingCodeID')->filter()->unique()->values()->all());
        $days = [];

        foreach ($entries as $e) {
            $user = $people[(int) ($e['resourceID'] ?? 0)] ?? null;

            if (! $user || empty($e['dateWorked'])) {
                continue;
            }

            $date = substr((string) $e['dateWorked'], 0, 10);
            $key = "{$user->id}|{$date}";
            $days[$key] ??= ['user' => $user, 'date' => $date, 'hours' => 0.0, 'billable' => 0.0, 'entries' => 0];
            $days[$key]['hours'] += (float) ($e['hoursWorked'] ?? 0);
            $days[$key]['entries']++;

            if (isset($billable[(int) ($e['billingCodeID'] ?? 0)])) {
                $days[$key]['billable'] += (float) ($e['hoursWorked'] ?? 0);
            }
        }

        // Every matched person gets a row for each day read (0 if nothing logged).
        for ($d = $from; $d->lte($to); $d = $d->addDay()) {
            foreach ($people as $user) {
                $row = $days["{$user->id}|{$d->toDateString()}"] ?? ['hours' => 0.0, 'billable' => 0.0, 'entries' => 0];
                WorkDay::updateOrCreate(
                    ['user_id' => $user->id, 'date' => $d->toDateString()],
                    ['hours' => round($row['hours'], 2), 'billable_hours' => round($row['billable'], 2), 'entries' => $row['entries']],
                );
                $this->levelPoints($user, $d, $row['hours']);
            }
        }

        Cache::put('clock:fresh', true, now()->addMinutes(2));
    }

    /**
     * Points for the day's level (only from when the Clock started counting, never back-paid):
     * the total for the day is the level's value; reaching a higher one tops it up.
     */
    private function levelPoints(User $user, CarbonImmutable $day, float $hours): void
    {
        $level = self::level($hours, $day);
        $from = Setting::get('clock_points_from');

        if ($from === null) {
            Setting::put('clock_points_from', $from = self::today()->toDateString());
        }

        if (! $level || $day->toDateString() < $from) {
            return;
        }

        $source = (int) $day->format('Ymd');
        $already = (int) Point::where('user_id', $user->id)->where('source_type', 'clock')->where('source_id', $source)->sum('amount');
        $owed = Points::value("clock_{$level}") - $already;

        if ($owed > 0) {
            Points::award($user, $owed, "clock_{$level}", 'clock', $source, ucfirst($level).' on '.$day->format('M j').' ('.self::percent($hours, $day).'%)');
        }
    }

    private static function dayOf(WorkDay $w): CarbonImmutable
    {
        return CarbonImmutable::parse($w->date->toDateString(), config('inventory.clock.timezone'));
    }

    /** @return array<int, true> billing code ids that count as billable */
    private function billableCodes(array $ids): array
    {
        if (! $ids) {
            return [];
        }

        $names = array_map(fn ($n) => mb_strtolower(trim(ltrim(trim($n), '*'))), explode(',', (string) config('services.autotask.billable_work_types', 'Regular Support B')));

        return collect($this->client->query('BillingCodes', [
            ['op' => 'in', 'field' => 'id', 'value' => $ids],
        ], ['id', 'name']))
            ->filter(fn ($c) => in_array(mb_strtolower(trim(ltrim(trim((string) ($c['name'] ?? '')), '*'))), $names, true))
            ->mapWithKeys(fn ($c) => [(int) $c['id'] => true])->all();
    }

    /**
     * The board for one day: each matched person, their hours, %, level, and the day before.
     *
     * @return array<string, mixed>
     */
    public function board(CarbonImmutable $day): array
    {
        $people = User::whereNotNull('autotask_resource_id')->orderBy('name')->get(['id', 'name']);
        $rows = WorkDay::whereIn('user_id', $people->pluck('id'))->where('date', $day->toDateString())->get()->keyBy('user_id');

        return [
            'people' => $people->map(function (User $u) use ($rows, $day) {
                $w = $rows[$u->id] ?? null;
                $before = WorkDay::where('user_id', $u->id)->where('date', '<', $day->toDateString())
                    ->where('hours', '>', 0)->orderByDesc('date')->limit(10)->get()
                    ->first(fn (WorkDay $w) => self::target(self::dayOf($w)) > 0);

                return [
                    'id' => $u->id,
                    'name' => $u->name,
                    'hours' => $w?->hours ?? 0.0,
                    'billable' => $w?->billable_hours ?? 0.0,
                    'percent' => self::percent($w?->hours ?? 0.0, $day),
                    'level' => self::level($w?->hours ?? 0.0, $day),
                    'before' => $before ? [
                        'day' => $before->date->format('D'),
                        'percent' => self::percent($before->hours, self::dayOf($before)),
                        'level' => self::level($before->hours, self::dayOf($before)),
                    ] : null,
                ];
            })->values()->all(),
        ];
    }

    /**
     * My days (newest first): hours, %, level and the points they earned.
     *
     * @return Collection<int, array<string, mixed>>
     */
    public function history(User $user, int $days = 60): Collection
    {
        $points = Point::where('user_id', $user->id)->where('source_type', 'clock')
            ->selectRaw('source_id, sum(amount) as total')->groupBy('source_id')->pluck('total', 'source_id');

        return WorkDay::where('user_id', $user->id)->where('date', '>=', self::today()->subDays($days)->toDateString())
            ->orderByDesc('date')->get()
            ->filter(fn (WorkDay $w) => $w->hours > 0 || self::target(self::dayOf($w)) > 0)
            ->map(fn (WorkDay $w) => [
                'date' => $w->date->toDateString(),
                'hours' => $w->hours,
                'billable' => $w->billable_hours,
                'target' => self::target(self::dayOf($w)),
                'percent' => self::percent($w->hours, self::dayOf($w)),
                'level' => self::level($w->hours, self::dayOf($w)),
                'points' => (int) ($points[(int) $w->date->format('Ymd')] ?? 0),
            ])->values();
    }
}
