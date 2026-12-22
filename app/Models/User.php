<?php

namespace App\Models;

use App\Models\Concerns\RecordsActivity;
use Database\Factories\UserFactory;
use Illuminate\Contracts\Auth\MustVerifyEmail;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Illuminate\Support\Carbon;
use Laravel\Fortify\Contracts\PasskeyUser;
use Laravel\Fortify\PasskeyAuthenticatable;
use Laravel\Fortify\TwoFactorAuthenticatable;

/**
 * @property int $id
 * @property string $name
 * @property string|null $username
 * @property string $email
 * @property bool $is_admin
 * @property bool $setup_required
 * @property Carbon|null $invite_expires_at
 * @property list<string>|null $email_alerts
 * @property list<string>|null $push_alerts
 * @property Carbon|null $email_verified_at
 * @property string $password
 * @property string|null $two_factor_secret
 * @property string|null $two_factor_recovery_codes
 * @property Carbon|null $two_factor_confirmed_at
 * @property string|null $remember_token
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Fillable(['name', 'email', 'password'])]
#[Hidden(['password', 'two_factor_secret', 'two_factor_recovery_codes', 'remember_token'])]
class User extends Authenticatable implements MustVerifyEmail, PasskeyUser
{
    /** @use HasFactory<UserFactory> */
    use HasFactory, Notifiable, PasskeyAuthenticatable, RecordsActivity, TwoFactorAuthenticatable;

    /** Only these changes to people are recorded (never passwords or sign-in details). */
    protected array $activityOnly = ['name', 'email', 'username', 'is_admin'];


    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'password' => 'hashed',
            'is_admin' => 'boolean',
            'email_alerts' => 'array',
            'push_alerts' => 'array',
            'last_seen_at' => 'datetime',
            'setup_required' => 'boolean',
            'invite_expires_at' => 'datetime',
            /* @chisel-2fa */
            'two_factor_confirmed_at' => 'datetime',
            /* @end-chisel-2fa */
        ];
    }

    /** @return \Illuminate\Database\Eloquent\Relations\HasMany<PushDevice, $this> */
    public function pushDevices(): \Illuminate\Database\Eloquent\Relations\HasMany
    {
        return $this->hasMany(PushDevice::class);
    }

    /**
     * Alert types this person chose to get by email (Settings → Notifications). None by default.
     *
     * @return list<string>
     */
    public function emailAlertKinds(): array
    {
        return array_values(array_diff(
            array_intersect(array_keys(\App\Support\PushSettings::KINDS), $this->email_alerts ?? []),
            \App\Support\PushSettings::PUSH_ONLY,
        ));
    }

    /**
     * Alert types this person wants pushed to their phone (Settings → Notifications).
     * All of them until they change it (having the app and allowing notifications is the opt-in),
     * except the opt-in types such as new app versions, which stay off until ticked.
     *
     * @return list<string>
     */
    public function pushAlertKinds(): array
    {
        $all = array_keys(\App\Support\PushSettings::KINDS);

        $all = array_diff($all, \App\Support\PushSettings::EMAIL_ONLY);

        return $this->push_alerts === null
            ? array_values(array_diff($all, \App\Support\PushSettings::OPT_IN))
            : array_values(array_intersect($all, $this->push_alerts));
    }

    public const ROLES = ['staff', 'limited'];

    /** Limited role (never an admin): no deleting, no price changes, no Reports. */
    public function isLimited(): bool
    {
        return ! $this->is_admin && $this->role === 'limited';
    }
}
