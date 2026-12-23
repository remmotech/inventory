<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Points spent on a reward: pending until an admin marks it given or declines it. The person
 * can cancel it while it's pending. Declined and cancelled ones give the points back.
 */
class RewardRedemption extends Model
{
    protected $fillable = ['reward_id', 'user_id', 'title', 'cost', 'status'];

    protected function casts(): array
    {
        return ['cost' => 'integer', 'handled_at' => 'datetime'];
    }

    /** @return BelongsTo<User, $this> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
