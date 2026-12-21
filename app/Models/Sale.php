<?php

namespace App\Models;

use App\Models\Concerns\RecordsActivity;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasOne;

class Sale extends Model
{
    use RecordsActivity;

    protected $guarded = ['id'];

    protected function casts(): array
    {
        return [
            'sold_at' => 'date:Y-m-d',
            'quantity' => 'integer',
            'bought_tax_exempt' => 'boolean',
            'invoice_taxable' => 'boolean',
            'seller_price' => 'decimal:2',
            'markup_percent' => 'decimal:3',
            'tax_percent' => 'decimal:3',
            'unit_cost' => 'decimal:2',
            'unit_invoice_price' => 'decimal:2',
            'unit_customer_total' => 'decimal:2',
            'total_invoice' => 'decimal:2',
            'total_customer' => 'decimal:2',
            'total_profit' => 'decimal:2',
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

    /** @return HasOne<Charge, $this> */
    public function charge(): HasOne
    {
        return $this->hasOne(Charge::class);
    }

    /** How this sale reads in the activity log. */
    public function activityLabel(): string
    {
        $item = $this->item?->name ?? 'item';
        $who = $this->customer?->name ?? $this->customer_name ?? null;

        return "{$item} ×{$this->quantity}".($who ? " to {$who}" : '');
    }
}
