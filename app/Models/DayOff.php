<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** A day the Team clock skips, or a short day (for everyone, or one person). */
class DayOff extends Model
{
    protected $table = 'days_off';

    protected $fillable = ['date', 'user_id', 'ends_at', 'label'];

    protected function casts(): array
    {
        return ['date' => 'date:Y-m-d'];
    }

    /** @return BelongsTo<User, $this> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
