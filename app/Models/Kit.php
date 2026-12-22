<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;

/** A set of rentable items rented out together (one scan, one return). */
class Kit extends Model
{
    protected $fillable = ['name', 'notes'];

    /** @return BelongsToMany<Item, $this> */
    public function items(): BelongsToMany
    {
        return $this->belongsToMany(Item::class, 'kit_items')->withPivot('quantity')->orderBy('name');
    }

    /** What's printed under its QR label and typed into the scanner. */
    public function code(): string
    {
        return 'KIT-'.$this->id;
    }
}
