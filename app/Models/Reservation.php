<?php

namespace App\Models;

use App\Models\Concerns\RecordsActivity;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * An item booked for a customer for future dates. "Start rental" turns it into a rental.
 *
 * Status: upcoming · today (starts today) · missed (start date passed, never started)
 *       · started (became a rental) · cancelled
 */
class Reservation extends Model
{
    use RecordsActivity;

    protected $fillable = [
        'item_id', 'quantity', 'customer_id', 'customer_name', 'customer_phone', 'customer_email',
        'starts_on', 'ends_on', 'price', 'notes',
    ];

    protected $appends = ['status'];

    protected function casts(): array
    {
        return [
            'starts_on' => 'date:Y-m-d',
            'ends_on' => 'date:Y-m-d',
            'price' => 'decimal:2',
            'quantity' => 'integer',
            'cancelled_at' => 'datetime',
        ];
    }

    /** @return BelongsTo<Item, $this> */
    public function item(): BelongsTo
    {
        return $this->belongsTo(Item::class);
    }

    /** @return BelongsTo<Customer, $this> */
    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }

    /** @return BelongsTo<Rental, $this> */
    public function rental(): BelongsTo
    {
        return $this->belongsTo(Rental::class);
    }

    /** Still holding the item: not cancelled, not started yet. @param  Builder<self>  $query */
    public function scopeOpen(Builder $query): void
    {
        $query->whereNull('cancelled_at')->whereNull('rental_id');
    }

    public function getStatusAttribute(): string
    {
        $today = Carbon::today();

        return match (true) {
            $this->cancelled_at !== null => 'cancelled',
            $this->rental_id !== null => 'started',
            $this->starts_on?->isSameDay($today) => 'today',
            $this->starts_on?->lt($today) => 'missed',
            default => 'upcoming',
        };
    }

    public function activityLabel(): string
    {
        return ($this->item?->name ?? 'item').($this->quantity > 1 ? " ×{$this->quantity}" : '')." for {$this->customer_name}";
    }
}
