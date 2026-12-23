<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** One line of the gold-points ledger. */
class Point extends Model
{
    public const UPDATED_AT = null;

    protected $fillable = ['user_id', 'amount', 'reason', 'source_type', 'source_id', 'note'];

    protected function casts(): array
    {
        return ['amount' => 'integer'];
    }

    /** @return BelongsTo<User, $this> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
