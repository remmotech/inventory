<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** A quote for a customer: lines (products from the calculator, labor, other), and how it went. */
class Quote extends Model
{
    public const STATUSES = ['draft', 'sent', 'accepted', 'declined'];

    protected $fillable = ['customer_id', 'customer_name', 'title', 'status', 'valid_until', 'notes'];

    protected $appends = ['total'];

    protected function casts(): array
    {
        return ['valid_until' => 'date:Y-m-d', 'sent_at' => 'datetime', 'decided_at' => 'datetime'];
    }

    /** "Q-0042". */
    public static function nextNumber(): string
    {
        $last = (int) static::query()->max('id');

        return sprintf('Q-%04d', $last + 1);
    }

    public function getTotalAttribute(): float
    {
        $lines = $this->relationLoaded('lines') ? $this->lines : $this->lines()->get();

        return round((float) $lines->sum(fn (QuoteLine $l) => $l->quantity * $l->unit_price), 2);
    }

    public function customerLabel(): string
    {
        return $this->customer?->name ?? $this->customer_name ?? 'No customer';
    }

    /** @return BelongsTo<Customer, $this> */
    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }

    /** @return BelongsTo<User, $this> */
    public function author(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    /** @return HasMany<QuoteLine, $this> */
    public function lines(): HasMany
    {
        return $this->hasMany(QuoteLine::class)->orderBy('position')->orderBy('id');
    }
}
