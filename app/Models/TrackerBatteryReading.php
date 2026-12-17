<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** One battery level a tag reported (e.g. LOW on Nov 3). */
class TrackerBatteryReading extends Model
{
    protected $fillable = ['tracker_id', 'level', 'reported_at'];

    protected function casts(): array
    {
        return ['reported_at' => 'datetime'];
    }

    /** @return BelongsTo<Tracker, $this> */
    public function tracker(): BelongsTo
    {
        return $this->belongsTo(Tracker::class);
    }
}
