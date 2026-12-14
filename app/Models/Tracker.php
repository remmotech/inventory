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

    protected $appends = ['battery_due_at', 'days_left', 'battery_level', 'battery_percent'];

    protected function casts(): array
    {
        return [
            'battery_opened_at' => 'date:Y-m-d',
            'battery_life_days' => 'integer',
            'warn_days_before' => 'integer',
            'last_alerted_at' => 'datetime',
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

    public function getBatteryLevelAttribute(): string
    {
        $days = $this->days_left;

        return match (true) {
            $days === null => self::LEVEL_UNKNOWN,
            $days < 0 => self::LEVEL_OVERDUE,
            $days <= $this->warn_days_before => self::LEVEL_DUE_SOON,
            default => self::LEVEL_OK,
        };
    }

    /** Estimated remaining life as 0–100, based purely on elapsed time. */
    public function getBatteryPercentAttribute(): ?int
    {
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
