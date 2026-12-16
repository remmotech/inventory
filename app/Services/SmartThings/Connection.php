<?php

namespace App\Services\SmartThings;

use Carbon\CarbonImmutable;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Crypt;

/**
 * The pasted SmartThings token, kept encrypted (APP_KEY) only until it expires,
 * so "Sync now" and the hourly sync work without pasting it again.
 * SmartThings can't tell us a token's expiry, so the user confirms it (default: 24 h).
 */
class Connection
{
    private const TOKEN_KEY = 'smartthings-token';

    private const STATUS_KEY = 'smartthings-status';

    public function remember(string $token, CarbonImmutable $expiresAt): void
    {
        Cache::put(self::TOKEN_KEY, Crypt::encryptString($token), $expiresAt);
        $this->updateStatus(['expires_at' => $expiresAt->toIso8601String(), 'expired' => false, 'connected_at' => now()->toIso8601String()]);
    }

    public function token(): ?string
    {
        $encrypted = Cache::get(self::TOKEN_KEY);

        if (! $encrypted) {
            return null;
        }

        try {
            return Crypt::decryptString($encrypted);
        } catch (DecryptException) {
            $this->forget();

            return null;
        }
    }

    /** SmartThings said 401: the token is dead whatever date we were told. */
    public function markExpired(): void
    {
        Cache::forget(self::TOKEN_KEY);
        $this->updateStatus(['expired' => true, 'expires_at' => now()->toIso8601String()]);
    }

    public function forget(): void
    {
        Cache::forget(self::TOKEN_KEY);
        $this->updateStatus(['expired' => true, 'disconnected' => true]);
    }

    /** @param  array<string, mixed>  $values */
    public function updateStatus(array $values): void
    {
        Cache::forever(self::STATUS_KEY, array_merge($this->rawStatus(), $values));
    }

    /** @return array<string, mixed> */
    public function rawStatus(): array
    {
        return Cache::get(self::STATUS_KEY, []);
    }

    /**
     * For the Trackers page banner.
     *
     * @return array{connected: bool, expires_at: ?string, last_sync: ?string, homes: list<string>, linked: int, last_error: ?string}
     */
    public function status(int $linked): array
    {
        $s = $this->rawStatus();

        return [
            'connected' => $this->token() !== null,
            'expires_at' => $s['expires_at'] ?? null,
            'last_sync' => $s['last_sync'] ?? null,
            'homes' => $s['homes'] ?? [],
            'linked' => $linked,
            'last_error' => $s['last_error'] ?? null,
        ];
    }
}
