<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** A check that repeats ("Test the generator every 90 days"), on an item or general. */
class MaintenanceTask extends Model
{
    /** Shown as "due soon" this many days ahead. */
    public const SOON_DAYS = 7;

    protected $fillable = ['item_id', 'title', 'every_days', 'next_due', 'notes'];

    protected $appends = ['status'];

    protected function casts(): array
    {
        return [
            'next_due' => 'date:Y-m-d',
            'last_done_at' => 'datetime',
            'alerted_at' => 'datetime',
            'every_days' => 'integer',
        ];
    }

    /** "overdue" | "due" (today) | "soon" | "ok" */
    public function getStatusAttribute(): string
    {
        $days = (int) today()->diffInDays($this->next_due, false);

        return $days < 0 ? 'overdue' : ($days === 0 ? 'due' : ($days <= self::SOON_DAYS ? 'soon' : 'ok'));
    }

    /** Due today or late. */
    public function scopeDue(Builder $q): Builder
    {
        return $q->whereDate('next_due', '<=', today()->toDateString());
    }

    /** @return BelongsTo<Item, $this> */
    public function item(): BelongsTo
    {
        return $this->belongsTo(Item::class);
    }

    /** @return BelongsTo<User, $this> */
    public function doneBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'last_done_by');
    }

    /** @return HasMany<MaintenanceLog, $this> */
    public function logs(): HasMany
    {
        return $this->hasMany(MaintenanceLog::class);
    }
}
