<?php

namespace App\Services\Autotask;

use App\Models\DayOff;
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

    /** Days off on a date (loaded once per date per request). @return \Illuminate\Support\Collection<int, DayOff> */
    private static function daysOffOn(string $date): \Illuminate\Support\Collection
    {
        return once(fn () => DayOff::whereDate('date', $date)->get());
    }

    /** The day off (or short day) that applies to this person on this day: theirs first, then everyone's, then Yom Tov. */
    public static function dayOff(CarbonImmutable $day, ?int $userId = null): ?DayOff
    {
        $all = self::daysOffOn($day->toDateString());

        return ($userId ? $all->firstWhere('user_id', $userId) : null)
            ?? $all->firstWhere('user_id', null)
            ?? self::yomTov($day);
    }

    /**
     * Yom Tov days (2 days, as outside Eretz Yisroel) in a Gregorian year, worked out on the spot:
     * every one is a day off with nothing to set up. Erev Yom Tov is an ordinary day for now.
     *
     * @return array<string, string> date => name
     */
    public static function yomTovDates(int $year): array
    {
        static $years = [];

        if (! function_exists('jewishtojd')) {
            return [];
        }

        return $years[$year] ??= collect(\App\Http\Controllers\DaysOffController::yomTovDays($year))
            ->reject(fn ($d) => $d[2])
            ->mapWithKeys(fn ($d) => [$d[0] => $d[1]])
            ->all();
    }

    /** Today's Yom Tov as an (unsaved) day off, if it is one. */
    public static function yomTov(CarbonImmutable $day): ?DayOff
    {
        $name = self::yomTovDates($day->year)[$day->toDateString()] ?? null;

        return $name ? new DayOff(['date' => $day->toDateString(), 'label' => $name, 'ends_at' => null]) : null;
    }

    /**
     * The next few days off for everyone (saved ones and Yom Tov), after a day.
     *
     * @return list<array{date: string, label: string, ends_at: ?string}>
     */
    public static function upcoming(CarbonImmutable $after, int $limit = 4): array
    {
        $saved = DayOff::whereNull('user_id')->whereDate('date', '>', $after->toDateString())
            ->orderBy('date')->limit($limit)->get()
            ->mapWithKeys(fn (DayOff $d) => [$d->date->toDateString() => ['date' => $d->date->toDateString(), 'label' => $d->label, 'ends_at' => $d->ends_at]]);

        $yomTov = collect(self::yomTovDates($after->year) + self::yomTovDates($after->year + 1))
            ->filter(fn ($name, $date) => $date > $after->toDateString())
            ->map(fn ($name, $date) => ['date' => $date, 'label' => $name, 'ends_at' => null]);

        // A saved day wins over Yom Tov on the same date.
        return $yomTov->merge($saved)->sortKeys()->take($limit)->values()->all();
    }

    /** [start, end] for this day (for this person), or null on a day off. */
    public static function hoursOf(CarbonImmutable $day, ?int $userId = null): ?array
    {
        $span = config('inventory.clock.schedule')[$day->dayOfWeekIso] ?? null;

        if (! $span) {
            return null;
        }

        $off = self::dayOff($day, $userId);

        if ($off && ! $off->ends_at) {
            return null;
        }

        $at = fn (string $hm) => $day->setTimezone(config('inventory.clock.timezone'))->startOfDay()->setTimeFromTimeString($hm);
        $start = $at($span[0]);
        $end = $at($span[1]);

        // A short day ends early (never later than usual).
        if ($off && $off->ends_at) {
            $end = $end->min($at($off->ends_at));
        }

        return $end->gt($start) ? [$start, $end] : null;
    }

    /** Hours that make 100% on this day (0 on a day off). */
    public static function target(CarbonImmutable $day, ?int $userId = null): float
    {
        $span = self::hoursOf($day, $userId);

        return $span ? round($span[0]->diffInMinutes($span[1]) / 60, 2) : 0.0;
    }

    /** % of the day's hours, or null on a day off. */
    public static function percent(float $hours, CarbonImmutable $day, ?int $userId = null): ?int
    {
        $target = self::target($day, $userId);

        return $target > 0 ? (int) floor($hours / $target * 100 + 1e-9) : null;
    }

    /** "silver" | "gold" | "diamond" | null. */
    public static function level(float $hours, CarbonImmutable $day, ?int $userId = null): ?string
    {
        $pct = self::percent($hours, $day, $userId);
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
        $level = self::level($hours, $day, $user->id);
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
            Points::award($user, $owed, "clock_{$level}", 'clock', $source, ucfirst($level).' on '.$day->format('M j').' ('.self::percent($hours, $day, $user->id).'%)');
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
                    ->first(fn (WorkDay $w) => self::target(self::dayOf($w), $u->id) > 0);
                $span = self::hoursOf($day, $u->id);
                $off = self::dayOff($day, $u->id);

                return [
                    'id' => $u->id,
                    'name' => $u->name,
                    'hours' => $w?->hours ?? 0.0,
                    'billable' => $w?->billable_hours ?? 0.0,
                    // Their own day: shorter or off when there's a day off for them (or everyone).
                    'target' => self::target($day, $u->id),
                    'day' => $span ? ['start' => $span[0]->toIso8601String(), 'end' => $span[1]->toIso8601String()] : null,
                    'off' => $off?->label,
                    'percent' => self::percent($w?->hours ?? 0.0, $day, $u->id),
                    'level' => self::level($w?->hours ?? 0.0, $day, $u->id),
                    'before' => $before ? [
                        'day' => $before->date->format('D'),
                        'percent' => self::percent($before->hours, self::dayOf($before), $u->id),
                        'level' => self::level($before->hours, self::dayOf($before), $u->id),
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
            ->filter(fn (WorkDay $w) => $w->hours > 0 || self::target(self::dayOf($w), $user->id) > 0 || self::dayOff(self::dayOf($w), $user->id))
            ->map(fn (WorkDay $w) => [
                'date' => $w->date->toDateString(),
                'hours' => $w->hours,
                'billable' => $w->billable_hours,
                'target' => self::target(self::dayOf($w), $user->id),
                'off' => self::dayOff(self::dayOf($w), $user->id)?->label,
                'percent' => self::percent($w->hours, self::dayOf($w), $user->id),
                'level' => self::level($w->hours, self::dayOf($w), $user->id),
                'points' => (int) ($points[(int) $w->date->format('Ymd')] ?? 0),
            ])->values();
    }
}
