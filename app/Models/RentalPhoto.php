<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Facades\Storage;

/** A photo of a rental's condition going out ("out") or coming back ("in"). */
class RentalPhoto extends Model
{
    public const STAGES = ['out', 'in'];

    /** Most photos for each stage of one rental. */
    public const MAX_PER_STAGE = 6;

    protected $fillable = ['rental_id', 'stage', 'path', 'user_id'];

    protected $appends = ['url'];

    protected $hidden = ['path'];

    protected static function booted(): void
    {
        static::deleted(fn (self $p) => Storage::disk('public')->delete($p->path));
    }

    /** @return BelongsTo<Rental, $this> */
    public function rental(): BelongsTo
    {
        return $this->belongsTo(Rental::class);
    }

    public function getUrlAttribute(): string
    {
        return Storage::disk('public')->url($this->path);
    }
}
