<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** App-wide settings chosen in the admin pages, stored as JSON. */
class Setting extends Model
{
    protected $primaryKey = 'key';

    protected $keyType = 'string';

    public $incrementing = false;

    protected $fillable = ['key', 'value'];

    public static function get(string $key, mixed $default = null): mixed
    {
        $row = static::find($key);

        return $row === null ? $default : json_decode((string) $row->value, true);
    }

    public static function put(string $key, mixed $value): void
    {
        static::updateOrCreate(['key' => $key], ['value' => json_encode($value)]);
    }
}
