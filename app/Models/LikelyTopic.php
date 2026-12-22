<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** A topic of "Who's most likely to…" questions (Admin → Game questions). */
class LikelyTopic extends Model
{
    protected $fillable = ['key', 'title', 'position'];

    /** @return HasMany<LikelyQuestion, $this> */
    public function questions(): HasMany
    {
        return $this->hasMany(LikelyQuestion::class);
    }
}
