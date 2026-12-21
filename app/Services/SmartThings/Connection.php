<?php

namespace App\Services\SmartThings;

use Carbon\CarbonImmutable;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * How the app talks to SmartThings. Two ways:
 *
 *  1. Sign in with SmartThings (OAuth): SmartThings gives an access token (24 h) and a
 *     refresh token. The server swaps the refresh token for a new pair before the access
 *     token runs out, so it stays connected. The hourly sync keeps the refresh token in use
 *     (it lapses after ~29 days unused).
 *  2. A pasted token (24 h), kept until it expires.
 *
 * Tokens are stored encrypted (APP_KEY), never logged, and only ever sent to api.smartthings.com.
 */
class Connection
{
    public const AUTHORIZE_URL = 'https://api.smartthings.com/oauth/authorize';

    public const TOKEN_URL = 'https://api.smartthings.com/oauth/token';

    /** What the app needs: read devices (battery, last seen) and locations/rooms (names). */
    public const SCOPES = 'r:devices:* r:locations:*';

    private const TOKEN_KEY = 'smartthings-token';

    private const OAUTH_KEY = 'smartthings-oauth';

    private const STATUS_KEY = 'smartthings-status';

    /** Renew the access token when it has less than this left. */
    private const RENEW_BEFORE_MINUTES = 60;

    /** The SmartThings sign-in is set up on this server (client ID and secret in .env). */
    public static function oauthConfigured(): bool
    {
        return filled(config('services.smartthings.client_id')) && filled(config('services.smartthings.client_secret'));
    }

    // ---- Pasted token -------------------------------------------------------------------

    public function remember(string $token, CarbonImmutable $expiresAt): void
    {
        Cache::put(self::TOKEN_KEY, Crypt::encryptString($token), $expiresAt);
        $this->updateStatus(['expires_at' => $expiresAt->toIso8601String(), 'expired' => false, 'connected_at' => now()->toIso8601String(), 'mode' => 'token']);
    }

    // ---- Sign in with SmartThings -------------------------------------------------------

    /**
     * Swap the code SmartThings sent back after "Allow" for tokens.
     *
     * @throws \RuntimeException
     */
    public function connectWithCode(string $code, string $redirectUri): void
    {
        $this->saveOAuth($this->tokenRequest([
            'grant_type' => 'authorization_code',
            'code' => $code,
            'redirect_uri' => $redirectUri,
        ]));

        // The sign-in replaces any pasted token.
        Cache::forget(self::TOKEN_KEY);
        $this->updateStatus(['mode' => 'oauth', 'expired' => false, 'disconnected' => false, 'last_error' => null, 'connected_at' => now()->toIso8601String()]);
    }

    /** The current token to call SmartThings with, renewing the signed-in one when needed. */
    public function token(): ?string
    {
        $oauth = $this->oauth();

        if ($oauth) {
            if (CarbonImmutable::parse($oauth['expires_at'])->subMinutes(self::RENEW_BEFORE_MINUTES)->isFuture()) {
                return $oauth['access_token'];
            }

            return $this->renew();
        }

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

    /** SmartThings said 401. Signed in: renew on the next call. Pasted token: it's dead. */
    public function markExpired(): void
    {
        if ($oauth = $this->oauth()) {
            $oauth['expires_at'] = now()->subMinute()->toIso8601String();
            $this->storeOAuth($oauth);

            return;
        }

        Cache::forget(self::TOKEN_KEY);
        $this->updateStatus(['expired' => true, 'expires_at' => now()->toIso8601String()]);
    }

    public function forget(): void
    {
        Cache::forget(self::TOKEN_KEY);
        Cache::forget(self::OAUTH_KEY);
        $this->updateStatus(['expired' => true, 'disconnected' => true, 'mode' => null]);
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
     * For the Trackers page banner. Doesn't call SmartThings.
     *
     * @return array{connected: bool, mode: ?string, expires_at: ?string, last_sync: ?string, homes: list<string>, linked: int, last_error: ?string, oauth_available: bool}
     */
    public function status(int $linked): array
    {
        $s = $this->rawStatus();
        $oauth = $this->oauth();

        return [
            'connected' => $oauth !== null || Cache::has(self::TOKEN_KEY),
            'mode' => $oauth ? 'oauth' : (Cache::has(self::TOKEN_KEY) ? 'token' : null),
            'expires_at' => $oauth ? null : ($s['expires_at'] ?? null),
            'last_sync' => $s['last_sync'] ?? null,
            'homes' => $s['homes'] ?? [],
            'linked' => $linked,
            'last_error' => $s['last_error'] ?? null,
            'oauth_available' => self::oauthConfigured(),
        ];
    }

    // ---- internals ----------------------------------------------------------------------

    /** Get a new access token with the refresh token. One renewal at a time (refresh tokens are single-use). */
    private function renew(): ?string
    {
        return Cache::lock('smartthings-oauth-renew', 30)->block(20, function () {
            $oauth = $this->oauth();

            if (! $oauth) {
                return null;
            }

            // Another request may have just renewed it.
            if (CarbonImmutable::parse($oauth['expires_at'])->subMinutes(self::RENEW_BEFORE_MINUTES)->isFuture()) {
                return $oauth['access_token'];
            }

            try {
                $this->saveOAuth($this->tokenRequest([
                    'grant_type' => 'refresh_token',
                    'refresh_token' => $oauth['refresh_token'],
                ]));
                $this->updateStatus(['last_error' => null]);

                return $this->oauth()['access_token'] ?? null;
            } catch (TokenRejected) {
                // The sign-in was revoked or lapsed: connect again.
                Cache::forget(self::OAUTH_KEY);
                $this->updateStatus(['expired' => true, 'mode' => null, 'last_error' => 'The SmartThings sign-in ended. Connect again.']);

                return null;
            } catch (Throwable $e) {
                // SmartThings unreachable: keep the refresh token and try again later.
                Log::warning('SmartThings token renewal failed: '.$e->getMessage());
                $this->updateStatus(['last_error' => 'Couldn’t renew the SmartThings sign-in just now; will retry.']);

                return CarbonImmutable::parse($oauth['expires_at'])->isFuture() ? $oauth['access_token'] : null;
            }
        });
    }

    /**
     * @param  array<string, string>  $form
     * @return array<string, mixed>
     *
     * @throws TokenRejected when SmartThings refuses the code / refresh token
     * @throws \RuntimeException for other failures
     */
    private function tokenRequest(array $form): array
    {
        $id = (string) config('services.smartthings.client_id');
        $secret = (string) config('services.smartthings.client_secret');

        $response = Http::asForm()->acceptJson()->timeout(15)
            ->withBasicAuth($id, $secret)
            ->post(self::TOKEN_URL, $form + ['client_id' => $id]);

        if (in_array($response->status(), [400, 401], true)) {
            throw new TokenRejected('SmartThings refused the sign-in ('.($response->json('error') ?? $response->status()).').');
        }

        if (! $response->successful() || ! is_string($response->json('access_token')) || ! is_string($response->json('refresh_token'))) {
            throw new \RuntimeException('SmartThings sign-in failed ('.$response->status().').');
        }

        return $response->json();
    }

    /** @param  array<string, mixed>  $tokens */
    private function saveOAuth(array $tokens): void
    {
        $this->storeOAuth([
            'access_token' => $tokens['access_token'],
            'refresh_token' => $tokens['refresh_token'],
            'expires_at' => now()->addSeconds((int) ($tokens['expires_in'] ?? 86400))->toIso8601String(),
            'renewed_at' => now()->toIso8601String(),
        ]);
    }

    /** @param  array<string, string>  $oauth */
    private function storeOAuth(array $oauth): void
    {
        Cache::forever(self::OAUTH_KEY, Crypt::encryptString(json_encode($oauth)));
    }

    /** @return array{access_token: string, refresh_token: string, expires_at: string}|null */
    private function oauth(): ?array
    {
        $encrypted = Cache::get(self::OAUTH_KEY);

        if (! $encrypted) {
            return null;
        }

        try {
            $data = json_decode(Crypt::decryptString($encrypted), true);
        } catch (DecryptException) {
            Cache::forget(self::OAUTH_KEY);

            return null;
        }

        return is_array($data) && isset($data['access_token'], $data['refresh_token'], $data['expires_at']) ? $data : null;
    }
}
