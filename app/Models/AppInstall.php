<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** An installed copy of the Android app, as last reported by the app itself. */
class AppInstall extends Model
{
    protected $fillable = ['install_id', 'user_id', 'device', 'android_version', 'app_version', 'app_build', 'first_seen_at', 'last_seen_at'];

    protected function casts(): array
    {
        return [
            'app_build' => 'integer',
            'first_seen_at' => 'datetime',
            'last_seen_at' => 'datetime',
        ];
    }

    /** @return BelongsTo<User, $this> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
