<?php

namespace App\Models;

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
    public const MODELS = ['AirTag', 'Tile', 'Galaxy SmartTag', 'Chipolo', 'Pebblebee', 'Other'];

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
        'estimated_level', 'battery_source', 'is_synced',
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
        ];
    }

    /** @return BelongsTo<Item, $this> */
    public function item(): BelongsTo
    {
        return $this->belongsTo(Item::class);
    }

    /** @return HasMany<BatteryChange, $this> */
    public function batteryChanges(): HasMany
    {
        return $this->hasMany(BatteryChange::class)->latest('opened_at')->latest('id');
    }

    public function dueDate(): ?CarbonInterface
    {
        return $this->battery_opened_at?->toImmutable()->addDays($this->battery_life_days);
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

    /**
     * Is the tag's own battery reading usable? Only if it was reported after the
     * last battery change and isn't too old (config inventory.trackers.synced_valid_days).
     */
    public function hasUsableSyncedReading(): bool
    {
        if (! $this->synced_battery_level || ! $this->synced_battery_at
            || ! array_key_exists(strtoupper($this->synced_battery_level), self::SYNCED_LEVELS)) {
            return false;
        }

        if ($this->battery_opened_at && $this->synced_battery_at->lt($this->battery_opened_at->toImmutable()->startOfDay())) {
            return false; // reading is from the old battery
        }

        return $this->synced_battery_at->gte(now()->subDays((int) config('inventory.trackers.synced_valid_days', 60)));
    }

    /** "synced" = level comes from the tag's own reading, "estimate" = from the opened date. */
    public function getBatterySourceAttribute(): string
    {
        return match (true) {
            $this->hasUsableSyncedReading() => 'synced',
            $this->battery_opened_at !== null => 'estimate',
            default => 'none',
        };
    }

    /** Level from the tag's reading when we have a recent one, otherwise our estimate. */
    public function getBatteryLevelAttribute(): string
    {
        if ($this->hasUsableSyncedReading()) {
            return self::SYNCED_LEVELS[strtoupper($this->synced_battery_level)];
        }

        return $this->estimated_level;
    }

    /** Level counted from the opened date and expected life. */
    public function getEstimatedLevelAttribute(): string
    {
        $days = $this->days_left;

        return match (true) {
            $days === null => self::LEVEL_UNKNOWN,
            $days < 0 => self::LEVEL_OVERDUE,
            $days <= $this->warn_days_before => self::LEVEL_DUE_SOON,
            default => self::LEVEL_OK,
        };
    }

    /** Rough 0–100 for the bar: from the tag's reading if usable, else from elapsed time. */
    public function getBatteryPercentAttribute(): ?int
    {
        if ($this->hasUsableSyncedReading()) {
            return match (strtoupper($this->synced_battery_level)) {
                'FULL' => 100, 'HIGH' => 80, 'MEDIUM' => 50, 'LOW' => 20, 'VERY_LOW' => 8, default => 0,
            };
        }

        if ($this->days_left === null || $this->battery_life_days < 1) {
            return null;
        }

        return (int) max(0, min(100, round($this->days_left / $this->battery_life_days * 100)));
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
