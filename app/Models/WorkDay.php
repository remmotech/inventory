<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** One person's day on the clock (from their Autotask time entries). */
class WorkDay extends Model
{
    protected $fillable = ['user_id', 'date', 'hours', 'billable_hours', 'entries'];

    protected function casts(): array
    {
        return ['date' => 'date:Y-m-d', 'hours' => 'float', 'billable_hours' => 'float', 'entries' => 'integer'];
    }

    /** @return BelongsTo<User, $this> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
