<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class BatteryChange extends Model
{
    protected $fillable = ['tracker_id', 'user_id', 'opened_at', 'notes'];

    protected function casts(): array
    {
        return ['opened_at' => 'date:Y-m-d'];
    }

    /** @return BelongsTo<Tracker, $this> */
    public function tracker(): BelongsTo
    {
        return $this->belongsTo(Tracker::class);
    }

    /** @return BelongsTo<User, $this> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
