<?php

namespace App\Models;

use App\Models\Concerns\RecordsActivity;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * An item that is (or was) out with a customer.
 *
 * Status:
 *  - returned  — returned_at is set
 *  - overdue   — not returned and the due date has passed
 *  - due_soon  — not returned, due within the warning window (default 2 days, includes "due today")
 *  - out       — not returned, due later
 */
class Rental extends Model
{
    use RecordsActivity;

    public const STATUS_OUT = 'out';

    public const STATUS_DUE_SOON = 'due_soon';

    public const STATUS_OVERDUE = 'overdue';

    public const STATUS_RETURNED = 'returned';

    protected $fillable = [
        'item_id', 'quantity', 'customer_id', 'customer_name', 'customer_phone', 'customer_email',
        'rented_at', 'due_at', 'returned_at', 'price', 'deposit', 'notes', 'out_condition',
    ];

    protected $appends = ['status', 'days_left'];

    /** Signature images are private: shown through the signature route, never as a path. */
    protected $hidden = ['out_signature_path', 'in_signature_path'];

    protected function casts(): array
    {
        return [
            'rented_at' => 'date:Y-m-d',
            'due_at' => 'date:Y-m-d',
            'returned_at' => 'datetime',
            'paid_at' => 'datetime',
            'quantity' => 'integer',
            'price' => 'decimal:2',
            'deposit' => 'decimal:2',
            'last_alerted_at' => 'datetime',
            'customer_noticed_at' => 'datetime',
            'out_signed_at' => 'datetime',
            'in_signed_at' => 'datetime',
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

    /** @return \Illuminate\Database\Eloquent\Relations\HasMany<Charge, $this> */
    public function charges(): \Illuminate\Database\Eloquent\Relations\HasMany
    {
        return $this->hasMany(Charge::class);
    }

    /** @return BelongsTo<Kit, $this> */
    public function kit(): BelongsTo
    {
        return $this->belongsTo(Kit::class);
    }

    /** @return \Illuminate\Database\Eloquent\Relations\HasMany<RentalPhoto, $this> */
    public function photos(): \Illuminate\Database\Eloquent\Relations\HasMany
    {
        return $this->hasMany(RentalPhoto::class)->orderBy('id');
    }

    /** @param  Builder<Rental>  $query */
    public function scopeActive(Builder $query): void
    {
        $query->whereNull('returned_at');
    }

    /** @param  Builder<Rental>  $query */
    public function scopeOverdue(Builder $query): void
    {
        $query->whereNull('returned_at')->whereDate('due_at', '<', Carbon::today());
    }

    public static function warnDays(): int
    {
        return max(0, (int) config('inventory.rentals.warn_days_before', 2));
    }

    /** Whole days until it's due back (negative = late). */
    public function getDaysLeftAttribute(): ?int
    {
        return $this->due_at instanceof CarbonInterface
            ? (int) Carbon::today()->diffInDays($this->due_at->toImmutable()->startOfDay(), false)
            : null;
    }

    public function getStatusAttribute(): string
    {
        if ($this->returned_at) {
            return self::STATUS_RETURNED;
        }

        $days = $this->days_left;

        return match (true) {
            $days === null => self::STATUS_OUT,
            $days < 0 => self::STATUS_OVERDUE,
            $days <= self::warnDays() => self::STATUS_DUE_SOON,
            default => self::STATUS_OUT,
        };
    }

    /**
     * Keep the item's status in step with its rentals:
     * "rented" while any rental is open, back to "available" when all are returned.
     * Items in maintenance / retired are left alone.
     */
    public static function syncItemStatus(?Item $item): void
    {
        if (! $item) {
            return;
        }

        $out = $item->rentals()->active()->exists();

        if ($out && $item->status === 'available') {
            $item->forceFill(['status' => 'rented'])->save();
        } elseif (! $out && $item->status === 'rented') {
            $item->forceFill(['status' => 'available'])->save();
        }
    }

    /** How this rental reads in the activity log. */
    public function activityLabel(): string
    {
        $item = $this->item?->name ?? 'item';
        $who = $this->customer?->name ?? $this->customer_name ?? null;

        return "{$item}".($this->quantity > 1 ? " ×{$this->quantity}" : '').($who ? " to {$who}" : '');
    }
}
