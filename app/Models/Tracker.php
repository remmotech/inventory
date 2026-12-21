<?php

namespace App\Models;

use App\Models\Concerns\RecordsActivity;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;

/**
 * A smart tracker (AirTag, Tile...) whose coin-cell battery we watch.
 *
 * Due date = battery_opened_at + battery_life_days.
 * "Due soon" starts warn_days_before the due date.
 */
class Tracker extends Model
{
    use RecordsActivity;

    /** Only what people change; SmartThings sync fields (battery, location, seen) are left out. */
    protected array $activityOnly = ['label', 'model', 'identifier', 'item_id', 'battery_type', 'battery_opened_at', 'battery_life_days', 'warn_days_before', 'notes', 'archived_at'];

    public const SMARTTAG = 'Galaxy SmartTag';

    public const SMARTTAG2 = 'Galaxy SmartTag2';

    public const SMARTTAG3 = 'Galaxy SmartTag3';

    /** "Galaxy SmartTag" on its own means "a SmartTag, generation not known" (older syncs, the original tag). */
    public const MODELS = ['AirTag', 'Tile', self::SMARTTAG3, self::SMARTTAG2, self::SMARTTAG, 'Chipolo', 'Pebblebee', 'Other'];

    /** Samsung's figures for the Galaxy SmartTag2: 500 days normally, 700 in Power Saving Mode. */
    public const SMARTTAG_LIFE_DAYS = 500;

    public const SMARTTAG_POWER_SAVING_LIFE_DAYS = 700;

    /** Samsung's figures for the Galaxy SmartTag3: 550 days normally, 790 in Power Saving Mode. */
    public const SMARTTAG3_LIFE_DAYS = 550;

    public const SMARTTAG3_POWER_SAVING_LIFE_DAYS = 790;

    /**
     * Samsung's battery life per SmartTag model: [normal, Power Saving Mode].
     * An unknown generation keeps the SmartTag2 figures the app has always used.
     *
     * @return array{0: int, 1: int}|null
     */
    public static function smartTagLifeDays(?string $model): ?array
    {
        return match ($model) {
            self::SMARTTAG3 => [self::SMARTTAG3_LIFE_DAYS, self::SMARTTAG3_POWER_SAVING_LIFE_DAYS],
            self::SMARTTAG2, self::SMARTTAG => [self::SMARTTAG_LIFE_DAYS, self::SMARTTAG_POWER_SAVING_LIFE_DAYS],
            default => null,
        };
    }

    /**
     * Which SmartTag generation a SmartThings device is, from what SmartThings reports about
     * the hardware (model number "EI-T5900", presentation id "IM-SmartTag3-BLE-UWB", factory
     * name "Tag3(UWB)") — never the label the user gave it. The first value that names a
     * generation wins, so pass the most specific one first.
     */
    public static function smartTagModelFrom(?string ...$names): string
    {
        foreach ($names as $name) {
            $text = strtolower((string) $name);

            if (preg_match('/(smart\s*)?tag\s*3|t59\d\d/', $text)) {
                return self::SMARTTAG3;
            }

            if (preg_match('/(smart\s*)?tag\s*2|t56\d\d/', $text)) {
                return self::SMARTTAG2;
            }
        }

        return self::SMARTTAG;
    }

    /**
     * Battery life to use after switching SmartTag model: Samsung's figure for the same mode
     * (normal or Power Saving) on the new model, or the current value if it was set by hand.
     */
    public static function lifeDaysForModelChange(int $days, ?string $from, string $to): int
    {
        $old = self::smartTagLifeDays($from);
        $new = self::smartTagLifeDays($to);

        if ($new === null) {
            return $days;
        }

        if ($old !== null && ($mode = array_search($days, $old, true)) !== false) {
            return $new[$mode];
        }

        return $days === 365 ? $new[0] : $days; // 365 = the form's generic default.
    }

    public const LEVEL_OK = 'ok';

    public const LEVEL_DUE_SOON = 'due_soon';

    public const LEVEL_OVERDUE = 'overdue';

    public const LEVEL_UNKNOWN = 'unknown';

    protected $fillable = [
        'label', 'model', 'identifier', 'item_id', 'battery_type',
        'battery_opened_at', 'battery_life_days', 'warn_days_before', 'notes',
    ];

    /** Readings the tag itself reported (SmartThings), mapped to our levels. */
    public const SYNCED_LEVELS = [
        'FULL' => self::LEVEL_OK,
        'HIGH' => self::LEVEL_OK,
        'MEDIUM' => self::LEVEL_OK,
        'LOW' => self::LEVEL_DUE_SOON,
        'VERY_LOW' => self::LEVEL_OVERDUE,
        'CRITICAL' => self::LEVEL_OVERDUE,
        'EMPTY' => self::LEVEL_OVERDUE,
    ];

    protected $appends = [
        'battery_due_at', 'days_left', 'battery_level', 'battery_percent',
        'estimated_level', 'battery_source', 'is_synced', 'estimated_due_at', 'is_archived',
        'reading_before_opened',
    ];

    /**
     * Rough share of the battery left at each level a tag reports.
     * Tags only report coarse levels, so predictions from them are approximate.
     */
    public const REMAINING = [
        'FULL' => 1.0,
        'HIGH' => 0.75,
        'MEDIUM' => 0.45,
        'LOW' => 0.1,
        'VERY_LOW' => 0.03,
        'CRITICAL' => 0.02,
        'EMPTY' => 0.0,
    ];

    protected function casts(): array
    {
        return [
            'battery_opened_at' => 'date:Y-m-d',
            'battery_life_days' => 'integer',
            'warn_days_before' => 'integer',
            'last_alerted_at' => 'datetime',
            'synced_battery_at' => 'datetime',
            'last_seen_at' => 'datetime',
            'synced_at' => 'datetime',
            'archived_at' => 'datetime',
            'location_at' => 'datetime',
            'location_checked_at' => 'datetime',
            'location_lat' => 'float',
            'location_lng' => 'float',
            'home_lat' => 'float',
            'home_lng' => 'float',
        ];
    }

    /** @return BelongsTo<Item, $this> */
    public function item(): BelongsTo
    {
        return $this->belongsTo(Item::class);
    }

    /** @return HasMany<TrackerBatteryReading, $this> */
    public function readings(): HasMany
    {
        return $this->hasMany(TrackerBatteryReading::class)->latest('reported_at');
    }

    /** Not archived. */
    public function scopeActive(Builder $query): void
    {
        $query->whereNull('archived_at');
    }

    public function getIsArchivedAttribute(): bool
    {
        return $this->archived_at !== null;
    }

    /** @return HasMany<BatteryChange, $this> */
    public function batteryChanges(): HasMany
    {
        return $this->hasMany(BatteryChange::class)->latest('opened_at')->latest('id');
    }

    /** Due date: predicted from the tag's last reading when we have one, else counted from the opened date. */
    public function dueDate(): ?CarbonInterface
    {
        return $this->predictedDueDate() ?? $this->estimatedDueDate();
    }

    /** Opened date + expected life. */
    public function estimatedDueDate(): ?CarbonInterface
    {
        return $this->battery_opened_at?->toImmutable()->addDays($this->battery_life_days);
    }

    public function getEstimatedDueAtAttribute(): ?string
    {
        return $this->estimatedDueDate()?->toDateString();
    }

    /** Has the tag ever reported a level we understand? */
    public function hasReading(): bool
    {
        return $this->synced_battery_level && $this->synced_battery_at
            && array_key_exists(strtoupper($this->synced_battery_level), self::REMAINING);
    }

    /** The opened date entered here is later than the tag's last reading. */
    public function getReadingBeforeOpenedAttribute(): bool
    {
        return $this->hasReading() && $this->battery_opened_at
            && $this->synced_battery_at->lt($this->battery_opened_at->toImmutable()->startOfDay());
    }

    /**
     * Should the tag's reading drive the battery status?
     *
     * SmartThings is the source of truth: a recent reading (within synced_valid_days)
     * always wins, even if a later opened date was entered here. Only once the reading
     * is old AND a battery was put in after it do we go back to counting from the date.
     */
    public function hasReadingForCurrentBattery(): bool
    {
        if (! $this->hasReading()) {
            return false;
        }

        return $this->hasFreshReading() || ! $this->reading_before_opened;
    }

    /** Days left after a Low / Very low reading (config), or null for higher levels. */
    public static function daysLeftAfter(string $level): ?int
    {
        return match (strtoupper($level)) {
            'LOW' => (int) config('inventory.trackers.days_left_when_low', 30),
            'VERY_LOW' => (int) config('inventory.trackers.days_left_when_very_low', 7),
            'CRITICAL' => 2,
            'EMPTY' => 0,
            default => null,
        };
    }

    /**
     * When the battery should run out, from the tag's last reading.
     *
     * - If we know when the battery went in and it has clearly been used, we
     *   measure how fast *this* tag uses battery: e.g. MEDIUM (~45% left) after
     *   300 days → about 545 days in total.
     * - Otherwise: the share left at that level × the expected life, from the
     *   reading date (MEDIUM ≈ 45% × 500 ≈ 225 days after the reading).
     * - Low / Very low: a fixed number of days after the reading (30 / 7 by default).
     *
     * The reading is remembered, so this keeps counting down after syncing stops.
     */
    public function predictedDueDate(): ?CarbonInterface
    {
        if (! $this->hasReadingForCurrentBattery()) {
            return null;
        }

        $level = strtoupper($this->synced_battery_level);
        $left = self::REMAINING[$level];
        $readAt = $this->synced_battery_at->toImmutable()->startOfDay();

        // Coin cells hold their voltage until near the end, then drop fast:
        // once a tag says Low or worse, count a fixed number of days from that reading.
        $fixed = self::daysLeftAfter($level);

        if ($fixed !== null) {
            return $readAt->addDays($fixed);
        }

        if ($this->battery_opened_at && ! $this->reading_before_opened) {
            $opened = $this->battery_opened_at->toImmutable()->startOfDay();
            $daysUsed = $opened->diffInDays($readAt);
            $used = 1 - $left;

            if ($daysUsed >= 14 && $used >= 0.2) {
                $total = (int) round($daysUsed / $used);
                $total = max(30, min($total, $this->battery_life_days * 3));

                return $opened->addDays(max($total, (int) $daysUsed));
            }
        }

        return $readAt->addDays((int) round($left * $this->battery_life_days));
    }

    public function getBatteryDueAtAttribute(): ?string
    {
        return $this->dueDate()?->toDateString();
    }

    /** Whole days until the battery is due (negative = overdue). */
    public function getDaysLeftAttribute(): ?int
    {
        $due = $this->dueDate();

        return $due ? (int) Carbon::today()->diffInDays($due->startOfDay(), false) : null;
    }

    public function getIsSyncedAttribute(): bool
    {
        return $this->smartthings_device_id !== null;
    }

    /** The tag's reading is recent enough to trust its level as-is. */
    public function hasFreshReading(): bool
    {
        return $this->hasReading()
            && $this->synced_battery_at->gte(now()->subDays((int) config('inventory.trackers.synced_valid_days', 60)));
    }

    /**
     * synced    = the tag reported its level recently;
     * predicted = counting down from an older tag reading;
     * estimate  = counting down from the opened date only.
     */
    public function getBatterySourceAttribute(): string
    {
        return match (true) {
            $this->hasFreshReading() => 'synced',
            $this->hasReadingForCurrentBattery() => 'predicted',
            $this->battery_opened_at !== null => 'estimate',
            default => 'none',
        };
    }

    /** From the due date; with a fresh reading, also never better than what the tag says. */
    public function getBatteryLevelAttribute(): string
    {
        $level = $this->levelForDays($this->days_left);

        if ($this->hasFreshReading()) {
            $reported = self::SYNCED_LEVELS[strtoupper($this->synced_battery_level)] ?? self::LEVEL_UNKNOWN;
            $rank = [self::LEVEL_UNKNOWN => 0, self::LEVEL_OK => 1, self::LEVEL_DUE_SOON => 2, self::LEVEL_OVERDUE => 3];

            return $rank[$reported] > $rank[$level] ? $reported : $level;
        }

        return $level;
    }

    private function levelForDays(?int $days): string
    {
        return match (true) {
            $days === null => self::LEVEL_UNKNOWN,
            $days < 0 => self::LEVEL_OVERDUE,
            $days <= $this->warn_days_before => self::LEVEL_DUE_SOON,
            default => self::LEVEL_OK,
        };
    }

    /** Level counted from the opened date and expected life only. */
    public function getEstimatedLevelAttribute(): string
    {
        $due = $this->estimatedDueDate();

        return $this->levelForDays($due ? (int) Carbon::today()->diffInDays($due->startOfDay(), false) : null);
    }

    /** Rough 0–100 for the bar: the tag's level if fresh, else days left ÷ expected total. */
    public function getBatteryPercentAttribute(): ?int
    {
        if ($this->hasFreshReading()) {
            return (int) round(self::REMAINING[strtoupper($this->synced_battery_level)] * 100);
        }

        $due = $this->dueDate();

        if (! $due || $this->days_left === null) {
            return null;
        }

        $start = $this->battery_opened_at?->toImmutable()->startOfDay();
        $total = $start ? max(1, $start->diffInDays($due)) : $this->battery_life_days;

        return (int) max(0, min(100, round($this->days_left / $total * 100)));
    }

    /**
     * Record a fresh battery and restart the countdown.
     */
    public function replaceBattery(CarbonInterface $openedAt, ?int $userId = null, ?string $notes = null): BatteryChange
    {
        $change = $this->batteryChanges()->create([
            'opened_at' => $openedAt->toDateString(),
            'user_id' => $userId,
            'notes' => $notes,
        ]);

        $this->forceFill([
            'battery_opened_at' => $openedAt->toDateString(),
            'last_alert_level' => null,
            'last_alerted_at' => null,
        ])->save();

        return $change;
    }
}
