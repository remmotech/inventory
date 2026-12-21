<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** A SmartThings tag deleted from the app: SmartThings syncs leave it out. */
class IgnoredSmartThingsTag extends Model
{
    protected $table = 'ignored_smartthings_tags';

    protected $fillable = ['device_id', 'serial', 'label'];

    /** Was this tag (by device ID or by its own serial) deleted from the app? */
    public static function matches(?string $deviceId, ?string $serial): bool
    {
        return static::query()
            ->where(fn ($q) => $q
                ->when($deviceId, fn ($q) => $q->orWhere('device_id', $deviceId))
                ->when($serial, fn ($q) => $q->orWhere('serial', $serial)))
            ->when(! $deviceId && ! $serial, fn ($q) => $q->whereRaw('1 = 0'))
            ->exists();
    }
}
