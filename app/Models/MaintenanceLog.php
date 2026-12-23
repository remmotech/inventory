<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** One time a maintenance check was done. */
class MaintenanceLog extends Model
{
    protected $fillable = ['maintenance_task_id', 'user_id', 'done_at', 'note'];

    protected function casts(): array
    {
        return ['done_at' => 'datetime'];
    }

    /** @return BelongsTo<User, $this> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
