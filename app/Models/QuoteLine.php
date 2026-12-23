<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class QuoteLine extends Model
{
    public const KINDS = ['product', 'labor', 'other'];

    protected $fillable = ['kind', 'description', 'quantity', 'unit_price', 'unit_invoice_price', 'taxable', 'item_id', 'calc', 'position'];

    protected function casts(): array
    {
        return [
            'quantity' => 'float',
            'unit_price' => 'float',
            'unit_invoice_price' => 'float',
            'taxable' => 'boolean',
            'calc' => 'array',
        ];
    }

    /** @return BelongsTo<Item, $this> */
    public function item(): BelongsTo
    {
        return $this->belongsTo(Item::class);
    }
}
