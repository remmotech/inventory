<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class StockCountLine extends Model
{
    protected $fillable = ['stock_count_id', 'item_id', 'expected', 'counted', 'touched', 'extra'];

    protected function casts(): array
    {
        return ['expected' => 'integer', 'counted' => 'integer', 'touched' => 'boolean', 'extra' => 'boolean'];
    }

    /** @return BelongsTo<Item, $this> */
    public function item(): BelongsTo
    {
        return $this->belongsTo(Item::class);
    }
}
