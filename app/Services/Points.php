<?php

namespace App\Services;

use App\Models\Point;
use App\Models\RewardRedemption;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Database\QueryException;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Remmies (the app's reward points; called "points" in the code): what people earn (finishing tasks, streaks, filling in item details),
 * badges worked out from that, the leaderboard, and the balance left to spend on rewards.
 */
class Points
{
    public const STREAK_DAYS = 5;

    /**
     * What each thing is worth, scaled to Autotask time: half an hour of billable work
     * (Regular Support B) is 5 points; minimum service charge work (Regular Support NB) and
     * any other work type 3 per half hour, and a minimum service charge entry is worth at
     * least 3 even under half an hour. Admins can change these (Admin → Rewards).
     *
     * @var array<string, array{points: int, label: string}>
     */
    public const VALUES = [
        'autotask_billable' => ['points' => 5, 'label' => 'Each half hour of Regular Support B (billable) on an Autotask ticket'],
        'autotask_minimum' => ['points' => 3, 'label' => 'Each half hour of Regular Support NB (minimum service charge), and at least this even under half an hour'],
        'autotask_other' => ['points' => 3, 'label' => 'Each half hour of any other work type on an Autotask ticket'],
        'autotask_ticket' => ['points' => 8, 'label' => 'Your Autotask ticket moves past Waiting To Complete'],
        'clock_silver' => ['points' => 2, 'label' => 'Silver day: 70% of the day on the clock (Autotask time)'],
        'clock_gold' => ['points' => 4, 'label' => 'Gold day: 80% on the clock (the day’s total)'],
        'clock_diamond' => ['points' => 5, 'label' => 'Diamond day: 90% on the clock (the day’s total)'],
        'task_done' => ['points' => 10, 'label' => 'Finish a task in a chat'],
        'task_on_time' => ['points' => 3, 'label' => 'Finish it by its due date'],
        'streak' => ['points' => 25, 'label' => 'A task done 5 days in a row'],
        'maintenance_done' => ['points' => 5, 'label' => 'Do a maintenance check when it’s due'],
        'item_detail' => ['points' => 2, 'label' => 'Add a missing purchase price, photo or serial number to an item'],
    ];

    /** The current value of something (an admin may have changed it). */
    public static function value(string $key): int
    {
        return (int) (self::values()[$key] ?? 0);
    }

    /** @return array<string, int> */
    /** Which list a way of earning goes in: Autotask (time, tickets, the Clock) or the app. */
    public static function group(string $key): string
    {
        return str_starts_with($key, 'autotask_') || str_starts_with($key, 'clock_') ? 'autotask' : 'app';
    }

    public static function values(): array
    {
        $saved = (array) \App\Models\Setting::get('points_values', []);

        return collect(self::VALUES)->map(fn ($v, $k) => isset($saved[$k]) ? (int) $saved[$k] : $v['points'])->all();
    }

    /** Reason => how it reads in a person's history. */
    public const LABELS = [
        'task_done' => 'Finished a task',
        'task_on_time' => 'Task done on time',
        'streak' => '5 days in a row with a task done',
        'autotask_time' => 'Time on an Autotask ticket',
        'autotask_ticket' => 'Closed an Autotask ticket',
        'maintenance_done' => 'Did a maintenance check',
        'clock_silver' => 'Silver day on the clock',
        'clock_gold' => 'Gold day on the clock',
        'clock_diamond' => 'Diamond day on the clock',
        'item_price' => 'Added a purchase price',
        'item_photo' => 'Added a photo',
        'item_serial' => 'Added a serial number',
        'reward' => 'Spent on a reward',
        'refund' => 'Reward refunded',
        'admin' => 'From an admin',
    ];

    /**
     * The badges and what earns them.
     *
     * @var array<string, array{title: string, emoji: string, hint: string}>
     */
    public const BADGES = [
        'first_task' => ['title' => 'First task', 'emoji' => '🎯', 'hint' => 'Finished a first task'],
        'ten_tasks' => ['title' => '10 tasks', 'emoji' => '🔟', 'hint' => 'Finished 10 tasks'],
        'never_late' => ['title' => 'Never late', 'emoji' => '⏰', 'hint' => '5 tasks with a due date, all done on time'],
        'inventory_hero' => ['title' => 'Inventory hero', 'emoji' => '📦', 'hint' => 'Filled in 10 missing item details'],
        'on_a_roll' => ['title' => 'On a roll', 'emoji' => '🔥', 'hint' => 'A 5-day streak'],
    ];

    /** Give points once for this thing. Returns false if they already got them. */
    public static function award(User|int $user, int $amount, string $reason, ?string $sourceType = null, ?int $sourceId = null, ?string $note = null): bool
    {
        try {
            Point::create([
                'user_id' => $user instanceof User ? $user->id : $user,
                'amount' => $amount,
                'reason' => $reason,
                'source_type' => $sourceType,
                'source_id' => $sourceId,
                'note' => $note,
            ]);
            self::ping($user instanceof User ? $user->id : $user);

            return true;
        } catch (QueryException $e) {
            if (str_contains(strtolower($e->getMessage()), 'unique')) {
                return false; // already paid for this
            }

            throw $e;
        }
    }

    /** Tell their app (live) so it can celebrate. Never breaks the thing that gave the points. */
    public static function ping(int $userId): void
    {
        rescue(fn () => event(new \App\Events\PointsChanged($userId)), report: false);
    }

    /** Take back what was given for this thing (e.g. a task reopened). */
    public static function revoke(string $sourceType, int $sourceId, array $reasons): void
    {
        Point::where('source_type', $sourceType)->where('source_id', $sourceId)->whereIn('reason', $reasons)->delete();
    }

    /** Everything ever earned (rewards spent don't lower this: it's the score). */
    public static function earned(User $user): int
    {
        return (int) Point::where('user_id', $user->id)->where('amount', '>', 0)->whereNotIn('reason', ['refund'])->sum('amount');
    }

    /** What's left to spend: earned, minus rewards that weren't declined. */
    public static function balance(User $user): int
    {
        return self::earned($user) - (int) RewardRedemption::where('user_id', $user->id)->whereNotIn('status', ['declined', 'cancelled'])->sum('cost');
    }

    /** After a task is done: a bonus for 5 days in a row (once per streak). */
    public static function checkStreak(User $user): void
    {
        $days = Point::where('user_id', $user->id)->where('reason', 'task_done')
            ->where('created_at', '>=', now()->subDays(self::STREAK_DAYS + 1)->startOfDay())
            ->pluck('created_at')->map(fn ($d) => CarbonImmutable::parse($d)->toDateString())->unique()->flip();

        for ($i = 0; $i < self::STREAK_DAYS; $i++) {
            if (! isset($days[CarbonImmutable::today()->subDays($i)->toDateString()])) {
                return;
            }
        }

        // One bonus per 5-day run: keyed by the day the run started.
        $start = (int) CarbonImmutable::today()->subDays(self::STREAK_DAYS - 1)->format('Ymd');
        $last = Point::where('user_id', $user->id)->where('reason', 'streak')->max('source_id');

        if (! $last || $start > (int) CarbonImmutable::createFromFormat('Ymd', (string) $last)->addDays(self::STREAK_DAYS - 1)->format('Ymd')) {
            self::award($user, self::value('streak'), 'streak', 'streak', $start);
        }
    }

    /** @return list<array{key: string, title: string, emoji: string, hint: string}> */
    public static function badges(User $user): array
    {
        $counts = Point::where('user_id', $user->id)->selectRaw('reason, count(*) as n')->groupBy('reason')->pluck('n', 'reason');
        $tasks = (int) ($counts['task_done'] ?? 0);
        $details = (int) (($counts['item_price'] ?? 0) + ($counts['item_photo'] ?? 0) + ($counts['item_serial'] ?? 0));
        $late = (int) DB::table('messages')->where('kind', 'task')->whereNull('deleted_at')->get(['meta'])
            ->map(fn ($m) => json_decode((string) $m->meta, true) ?: [])
            ->filter(fn ($t) => ($t['status'] ?? null) === 'done' && in_array($user->id, $t['credited'] ?? [], true)
                && ! empty($t['due']) && ! empty($t['done_at']) && substr($t['done_at'], 0, 10) > $t['due'])
            ->count();

        $has = [
            'first_task' => $tasks >= 1,
            'ten_tasks' => $tasks >= 10,
            'never_late' => (int) ($counts['task_on_time'] ?? 0) >= 5 && $late === 0,
            'inventory_hero' => $details >= 10,
            'on_a_roll' => (int) ($counts['streak'] ?? 0) >= 1,
        ];

        return collect(self::BADGES)->filter(fn ($b, $key) => $has[$key])
            ->map(fn ($b, $key) => ['key' => $key, ...$b])->values()->all();
    }

    /**
     * Who earned the most, from a date (null = all time).
     *
     * @return Collection<int, array{user_id: int, name: string, points: int}>
     */
    public static function leaderboard(?CarbonImmutable $since = null): Collection
    {
        $rows = Point::query()->where('amount', '>', 0)->where('reason', '!=', 'refund')
            ->when($since, fn ($q) => $q->where('created_at', '>=', $since))
            ->selectRaw('user_id, sum(amount) as total')->groupBy('user_id')->orderByDesc('total')->get();
        $names = User::whereIn('id', $rows->pluck('user_id'))->pluck('name', 'id');

        return $rows->map(fn ($r) => ['user_id' => (int) $r->user_id, 'name' => $names[$r->user_id] ?? 'Former member', 'points' => (int) $r->total])->values();
    }
}
