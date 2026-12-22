<?php

namespace App\Models;

use App\Models\Concerns\RecordsActivity;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Item extends Model
{
    use RecordsActivity;

    /** Not worth a line in the activity log. */
    protected array $activityIgnore = ['photo_path'];

    public const STATUSES = ['available', 'rented', 'maintenance', 'retired'];

    /** internal = our own gear · rentable = can be rented out · sellable = can be sold */
    public const TYPES = ['internal', 'rentable', 'sellable'];

    protected $fillable = [
        'name', 'sku', 'barcode', 'brand', 'model_number', 'category_id', 'location_id', 'quantity', 'min_quantity',
        'status', 'type', 'serial_number', 'purchase_date', 'purchase_price', 'bought_tax_exempt', 'photo_path', 'notes', 'warranty_until',
    ];

    protected $appends = ['photo_url', 'is_low_stock'];

    protected static function booted(): void
    {
        // A new warranty date gets its own "ending soon" alert.
        static::saving(function (Item $item) {
            if ($item->isDirty('warranty_until')) {
                $item->warranty_alerted_at = null;
            }
        });
    }

    protected function casts(): array
    {
        return [
            'archived_at' => 'datetime',
            'purchase_date' => 'date:Y-m-d',
            'warranty_until' => 'date:Y-m-d',
            'warranty_alerted_at' => 'datetime',
            'purchase_price' => 'decimal:2',
            'bought_tax_exempt' => 'boolean',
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

    /** Extra barcodes that also find this item. @return HasMany<ItemBarcode, $this> */
    public function barcodes(): HasMany
    {
        return $this->hasMany(ItemBarcode::class);
    }

    /** Up to 5 photos; the first (position 0) is the cover. @return HasMany<ItemPhoto, $this> */
    public function photos(): HasMany
    {
        return $this->hasMany(ItemPhoto::class)->orderBy('position')->orderBy('id');
    }

    /** @return HasMany<Sale, $this> */
    public function sales(): HasMany
    {
        return $this->hasMany(Sale::class);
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
    /** Not archived (archived items keep their history but are hidden from day-to-day lists). */
    public function scopeActive(Builder $query): void
    {
        $query->whereNull('archived_at');
    }

    public function isArchived(): bool
    {
        return $this->archived_at !== null;
    }

    public function scopeLowStock(Builder $query): void
    {
        $query->whereNotNull('min_quantity')->whereColumn('quantity', '<=', 'min_quantity');
    }
}
