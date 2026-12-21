<?php

namespace App\Services\Push;

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * Sends push notifications through Firebase Cloud Messaging (HTTP v1).
 *
 * Needs the Firebase service-account key file on the server (never in git):
 *   storage/app/private/firebase-service-account.json  (or FIREBASE_CREDENTIALS=/path/to/file.json)
 * Without it, push is simply off and nothing else changes.
 */
class Firebase
{
    private const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';

    /** @return array{project_id: string, client_email: string, private_key: string, token_uri: string}|null */
    public function credentials(): ?array
    {
        $path = (string) config('inventory.push.credentials');

        if ($path === '' || ! is_file($path) || ! is_readable($path)) {
            return null;
        }

        $json = json_decode((string) file_get_contents($path), true);

        if (! is_array($json) || empty($json['project_id']) || empty($json['client_email']) || empty($json['private_key'])) {
            return null;
        }

        return [
            'project_id' => (string) $json['project_id'],
            'client_email' => (string) $json['client_email'],
            'private_key' => (string) $json['private_key'],
            'token_uri' => (string) ($json['token_uri'] ?? 'https://oauth2.googleapis.com/token'),
        ];
    }

    public function configured(): bool
    {
        return $this->credentials() !== null;
    }

    /**
     * Send one notification to one phone.
     *
     * @return bool false when Firebase says the token is no longer valid (app removed / reinstalled),
     *              so the caller can forget that phone.
     *
     * @throws RuntimeException for any other failure
     */
    public function send(string $token, string $title, string $body, string $url = '/alerts'): bool
    {
        $creds = $this->credentials() ?? throw new RuntimeException('Push is not set up: the Firebase key file is missing.');

        $res = Http::withToken($this->accessToken($creds))
            ->acceptJson()
            ->timeout(10)
            ->post("https://fcm.googleapis.com/v1/projects/{$creds['project_id']}/messages:send", [
                'message' => [
                    'token' => $token,
                    'notification' => ['title' => $title, 'body' => $body],
                    'data' => ['url' => $url],
                    'android' => [
                        'priority' => 'high',
                        'notification' => ['channel_id' => 'alerts', 'icon' => 'ic_stat_notify'],
                    ],
                ],
            ]);

        if ($res->successful()) {
            return true;
        }

        $codes = collect($res->json('error.details') ?? [])->pluck('errorCode')->filter()->all();

        if ($res->status() === 404 || in_array('UNREGISTERED', $codes, true)) {
            return false;
        }

        if ($res->status() === 401) {
            Cache::forget($this->cacheKey($creds));
        }

        throw new RuntimeException('Firebase refused the notification ('.$res->status().'): '.($res->json('error.message') ?? 'no details'));
    }

    /**
     * Send data only (no notification shown by Android itself): the app decides what to show.
     * Used for end-to-end encrypted chat messages, which only the phone can read.
     *
     * @param  array<string, string>  $data
     * @return bool false when the token is no longer valid
     */
    public function sendData(string $token, array $data, ?int $ttlSeconds = null): bool
    {
        $creds = $this->credentials() ?? throw new RuntimeException('Push is not set up: the Firebase key file is missing.');

        $res = Http::withToken($this->accessToken($creds))
            ->acceptJson()
            ->timeout(10)
            ->post("https://fcm.googleapis.com/v1/projects/{$creds['project_id']}/messages:send", [
                'message' => [
                    'token' => $token,
                    'data' => $data,
                    // A ring that arrives late is worse than none.
                    'android' => array_filter(['priority' => 'high', 'ttl' => $ttlSeconds !== null ? "{$ttlSeconds}s" : null]),
                ],
            ]);

        if ($res->successful()) {
            return true;
        }

        $codes = collect($res->json('error.details') ?? [])->pluck('errorCode')->filter()->all();

        if ($res->status() === 404 || in_array('UNREGISTERED', $codes, true)) {
            return false;
        }

        throw new RuntimeException('Firebase refused the message ('.$res->status().'): '.($res->json('error.message') ?? 'no details'));
    }

    /** Short-lived Google access token, made from the service-account key and cached ~50 minutes. */
    private function accessToken(array $creds): string
    {
        return Cache::remember($this->cacheKey($creds), now()->addMinutes(50), function () use ($creds) {
            $now = time();
            $b64 = fn (string $s) => rtrim(strtr(base64_encode($s), '+/', '-_'), '=');
            $unsigned = $b64(json_encode(['alg' => 'RS256', 'typ' => 'JWT'])).'.'.$b64(json_encode([
                'iss' => $creds['client_email'],
                'scope' => self::SCOPE,
                'aud' => $creds['token_uri'],
                'iat' => $now,
                'exp' => $now + 3600,
            ]));

            $key = openssl_pkey_get_private($creds['private_key']);

            if ($key === false || ! openssl_sign($unsigned, $signature, $key, OPENSSL_ALGO_SHA256)) {
                throw new RuntimeException('The Firebase key file has an invalid private key.');
            }

            $res = Http::asForm()->acceptJson()->timeout(10)->post($creds['token_uri'], [
                'grant_type' => 'urn:ietf:params:oauth:grant-type:jwt-bearer',
                'assertion' => $unsigned.'.'.$b64($signature),
            ]);

            $token = $res->json('access_token');

            if (! $res->successful() || ! is_string($token)) {
                throw new RuntimeException('Google did not accept the Firebase key ('.$res->status().'): '.($res->json('error_description') ?? $res->json('error') ?? 'no details'));
            }

            return $token;
        });
    }

    private function cacheKey(array $creds): string
    {
        return 'push.google-token.'.md5($creds['client_email']);
    }
}
