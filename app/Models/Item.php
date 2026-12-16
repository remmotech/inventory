<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Item extends Model
{
    public const STATUSES = ['available', 'rented', 'maintenance', 'retired'];

    protected $fillable = [
        'name', 'sku', 'barcode', 'brand', 'model_number', 'category_id', 'location_id', 'quantity', 'min_quantity',
        'status', 'serial_number', 'purchase_date', 'purchase_price', 'photo_path', 'notes',
    ];

    protected $appends = ['photo_url', 'is_low_stock'];

    protected function casts(): array
    {
        return [
            'purchase_date' => 'date:Y-m-d',
            'purchase_price' => 'decimal:2',
            'quantity' => 'integer',
            'min_quantity' => 'integer',
            'low_stock_alerted_at' => 'datetime',
        ];
    }

    /** @return BelongsTo<Category, $this> */
    public function category(): BelongsTo
    {
        return $this->belongsTo(Category::class);
    }

    /** @return BelongsTo<Location, $this> */
    public function location(): BelongsTo
    {
        return $this->belongsTo(Location::class);
    }

    /** @return HasMany<Tracker, $this> */
    public function trackers(): HasMany
    {
        return $this->hasMany(Tracker::class);
    }

    /** Up to 5 photos; the first (position 0) is the cover. @return HasMany<ItemPhoto, $this> */
    public function photos(): HasMany
    {
        return $this->hasMany(ItemPhoto::class)->orderBy('position')->orderBy('id');
    }

    /** @return HasMany<Rental, $this> */
    public function rentals(): HasMany
    {
        return $this->hasMany(Rental::class);
    }

    public function getPhotoUrlAttribute(): ?string
    {
        // Relative URL so it works on any host (localhost:8000, *.test, your VPS domain).
        return $this->photo_path ? '/storage/'.ltrim($this->photo_path, '/') : null;
    }

    public function getIsLowStockAttribute(): bool
    {
        return $this->min_quantity !== null && $this->quantity <= $this->min_quantity;
    }

    /**
     * @param  Builder<Item>  $query
     */
    public function scopeLowStock(Builder $query): void
    {
        $query->whereNotNull('min_quantity')->whereColumn('quantity', '<=', 'min_quantity');
    }
}
