<?php

namespace App\Services\SmartThings;

use App\Models\Setting;
use Carbon\CarbonImmutable;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use RuntimeException;
use Throwable;

/**
 * SmartThings Find: tag LOCATIONS, which the official SmartThings API never gives.
 *
 * UNOFFICIAL. This signs in the way Samsung's own SmartThings app does (Samsung's app IDs,
 * the Windows app's return address), based on the open-source Home Assistant add-on
 * github.com/PixelShober/HA-SmartThings-Find (MIT). Samsung can change or block it at any
 * time, and it isn't allowed by their terms, so:
 *
 *  - use a SEPARATE Samsung account that only has the work tags shared to it, and is not
 *    signed in on any phone or watch (its token can reach whatever that account can);
 *  - we keep only the SmartThings token. The "master" sign-in token is thrown away right
 *    after sign-in, and the SmartThings Find web token is never requested;
 *  - we only ever ask for the locations of tags the app already knows, read-only. No ringing,
 *    no other devices, no "active mode";
 *  - tokens are stored encrypted (APP_KEY) and never logged; requests only go to Samsung and
 *    SmartThings hosts.
 *
 * If it breaks, nothing else depends on it: trackers keep working from the official API.
 */
class FindConnection
{
    private const ENTRY_POINT = 'https://account.samsung.com/accounts/ANDROIDSDK/getEntryPoint';

    /** Samsung's own client IDs (sign-in, and the SmartThings app). */
    private const CLIENT_AUTH = 'yfrtglt53o';

    private const CLIENT_SMARTTHINGS = '6iado3s6jc';

    /** Samsung's Windows SmartThings app return address: the browser can't open it, you copy it. */
    public const REDIRECT_URI = 'ms-app://s-1-15-2-4027708247-2189610-1983755848-2937435718-1578786913-2158692839-1974417358';

    private const APP_VERSION = '1.8.21.28';

    private const DEVICE_MODEL = 'Google Pixel 8 Pro';

    /** SmartThings Find's plugin, installed on every account that uses Find. */
    private const FIND_PLUGIN = 'com.samsung.android.plugin.fme';

    private const API = 'https://api.smartthings.com';

    private const SETTING = 'smartthings_find';

    private const STATUS_KEY = 'smartthings-find-status';

    // ---- Sign-in ------------------------------------------------------------------------

    /**
     * Step 1: the Samsung sign-in link. Returns the link and the secrets to keep (in the
     * session) until the person pastes back the ms-app:// address.
     *
     * @return array{url: string, pending: array{state: string, verifier: string, device_id: string}}
     */
    public function startLogin(string $country = 'us'): array
    {
        $entry = Http::acceptJson()->timeout(15)->get(self::ENTRY_POINT);

        $signIn = $entry->json('signInURI');
        $publicKey = $entry->json('pkiPublicKey');
        $chk = (int) $entry->json('chkDoNum');

        if (! $entry->successful() || ! is_string($signIn) || ! is_string($publicKey) || $chk <= 0 || ! self::isSamsungHost($signIn)) {
            throw new RuntimeException('Samsung’s sign-in page didn’t answer as expected ('.$entry->status().'). Try again later.');
        }

        $state = Str::random(20);
        $verifier = self::base64url(random_bytes(32));
        $deviceId = $this->deviceId();

        $svcParam = json_encode([
            'clientId' => self::CLIENT_AUTH,
            'code_challenge' => self::base64url(hash('sha256', $verifier, true)),
            'code_challenge_method' => 'S256',
            'competitorDeviceYNFlag' => 'Y',
            'countryCode' => strtolower($country),
            'deviceInfo' => 'Google|com.android.chrome',
            'deviceModelID' => 'Pixel 8 Pro',
            'deviceName' => self::DEVICE_MODEL,
            'deviceOSVersion' => '35',
            'devicePhysicalAddressText' => "ANID:{$deviceId}",
            'deviceType' => 'APP',
            'deviceUniqueID' => $deviceId,
            'redirect_uri' => self::REDIRECT_URI,
            'replaceableClientConnectYN' => 'N',
            'replaceableClientId' => '',
            'replaceableDevicePhysicalAddressText' => '',
            'responseEncryptionType' => '1',
            'responseEncryptionYNFlag' => 'Y',
            'scope' => '',
            'state' => $state,
            'svcIptLgnID' => '',
            'iosYNFlag' => 'Y',
        ], JSON_UNESCAPED_SLASHES);

        $url = $signIn.'?locale=en&svcParam='.rawurlencode(self::encryptSvcParam($svcParam, $chk, $publicKey)).'&mode=C';

        return ['url' => $url, 'pending' => ['state' => $state, 'verifier' => $verifier, 'device_id' => $deviceId]];
    }

    /**
     * Step 2: the ms-app:// address the person copied after signing in. Swaps it for the
     * SmartThings token, then checks SmartThings Find is available on that account.
     *
     * @param  array{state: string, verifier: string, device_id: string}  $pending
     */
    public function finishLogin(string $pasted, array $pending): void
    {
        $pasted = trim($pasted);

        if (! str_starts_with($pasted, 'ms-app://')) {
            throw new RuntimeException('That isn’t the right address. It must start with ms-app:// (see the steps).');
        }

        $params = [];
        parse_str((string) parse_url($pasted, PHP_URL_QUERY), $params);
        $fragment = [];
        parse_str((string) parse_url($pasted, PHP_URL_FRAGMENT), $fragment);
        $params += $fragment;

        $authServer = (string) ($params['auth_server_url'] ?? '');
        $code = (string) ($params['code'] ?? '');
        $username = (string) ($params['retValue'] ?? '');

        // Samsung encrypts the values with the state we sent.
        if (! empty($params['state']) && ($key = self::decryptValue((string) $params['state'], $pending['state']))) {
            $authServer = self::decryptValue($authServer, $key) ?? $authServer;
            $code = self::decryptValue($code, $key) ?? $code;
            $username = self::decryptValue($username, $key) ?? $username;
        }

        if ($authServer !== '' && ! str_starts_with($authServer, 'http')) {
            $authServer = "https://{$authServer}";
        }

        if ($code === '' || $username === '' || ! self::isSamsungHost($authServer)) {
            throw new RuntimeException('That address is missing the sign-in details, or it’s from an older sign-in. Start again and paste the newest ms-app:// address.');
        }

        $authServer = rtrim($authServer, '/');
        $deviceId = $pending['device_id'];

        $auth = Http::asForm()->acceptJson()->timeout(15)->post("{$authServer}/auth/oauth2/authenticate", [
            'grant_type' => 'authorization_code',
            'serviceType' => 'M',
            'client_id' => self::CLIENT_AUTH,
            'code' => $code,
            'code_verifier' => $pending['verifier'],
            'username' => $username,
            'physical_address_text' => $deviceId,
        ]);

        // The "master" sign-in token: used once below to get the SmartThings token, never stored.
        $master = $auth->json('userauth_token') ?? $auth->json('userAuthToken');
        $userId = $auth->json('userId') ?? $auth->json('user_id');
        $loginId = $auth->json('loginId') ?? $auth->json('login_id') ?? $username;

        if (! $auth->successful() || ! is_string($master) || ! $userId) {
            throw new RuntimeException('Samsung didn’t accept that sign-in ('.$auth->status().self::reason($auth->json()).'). Start again; the address only works once and for a few minutes.');
        }

        $verifier = self::base64url(random_bytes(32));
        $authorize = fn (bool $withLogin) => Http::acceptJson()->timeout(15)->get("{$authServer}/auth/oauth2/v2/authorize", array_filter([
            'response_type' => 'code',
            'client_id' => self::CLIENT_SMARTTHINGS,
            'scope' => 'iot.client',
            'code_challenge' => self::base64url(hash('sha256', $verifier, true)),
            'code_challenge_method' => 'S256',
            'userauth_token' => $master,
            'serviceType' => 'M',
            'childAccountSupported' => 'Y',
            'physical_address_text' => $deviceId,
            'login_id' => $withLogin ? $loginId : null,
        ], fn ($v) => $v !== null));

        $res = $authorize(true);
        $grant = $res->json('code');

        if (! $grant && $res->json('privacyAccepted') === 'N') {
            $res = $authorize(false);
            $grant = $res->json('code');
        }

        unset($master);

        if (! $res->successful() || ! is_string($grant)) {
            throw new RuntimeException('Samsung signed you in but wouldn’t give SmartThings access ('.$res->status().self::reason($res->json()).'). Make sure this account has used SmartThings at least once.');
        }

        $tokens = $this->tokenRequest($authServer, [
            'grant_type' => 'authorization_code',
            'client_id' => self::CLIENT_SMARTTHINGS,
            'code' => $grant,
            'code_verifier' => $verifier,
            'physical_address_text' => $deviceId,
        ]);

        $this->save([
            'auth_server' => $authServer,
            'user_id' => (string) $userId,
            'device_id' => $deviceId,
            'access_token' => $tokens['access_token'],
            'refresh_token' => $tokens['refresh_token'],
            'expires_at' => self::expiry($tokens),
            'installed_app_id' => null,
        ]);

        // Fail now, with a clear message, if Find isn't available on this account.
        if (! $this->installedAppId()) {
            $this->forget();

            throw new RuntimeException('Signed in, but SmartThings Find isn’t set up on this Samsung account. Open SmartThings Find once with this account, then connect again.');
        }

        $this->updateStatus(['connected_at' => now()->toIso8601String(), 'last_error' => null]);
    }

    // ---- Which SmartThings home --------------------------------------------------------

    /** The SmartThings home (location ID) to use, if one was chosen. */
    public function home(): ?string
    {
        $home = Setting::get('smartthings_find_home');

        return is_string($home) && self::isLocationId($home) ? $home : null;
    }

    /**
     * Only use this SmartThings home: a location ID, or a my.smartthings.com/location/… link.
     * Null = any home the account can see.
     */
    public function setHome(?string $input): ?string
    {
        $home = null;

        if ($input !== null && trim($input) !== '') {
            if (! preg_match('/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i', $input, $m)) {
                throw new RuntimeException('Paste the home’s link from my.smartthings.com (…/location/xxxxxxxx-xxxx-…), or leave it empty.');
            }

            $home = strtolower($m[0]);
        }

        Setting::put('smartthings_find_home', $home);

        // Look for the Find plugin again, in that home.
        if ($data = $this->load()) {
            $this->save(array_merge($data, ['installed_app_id' => null, 'own_plugin' => false]));
        }

        return $home;
    }

    private static function isLocationId(string $id): bool
    {
        return (bool) preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/', $id);
    }

    // ---- Reading tags -------------------------------------------------------------------

    public function connected(): bool
    {
        return $this->load() !== null;
    }

    /** The SmartThings token (renewed when needed). Also works for the official device API. */
    public function token(): ?string
    {
        $data = $this->load();

        if (! $data) {
            return null;
        }

        if ($data['expires_at'] && CarbonImmutable::parse($data['expires_at'])->subMinutes(10)->isFuture()) {
            return $data['access_token'];
        }

        return $this->renew();
    }

    /**
     * Where is each tag, according to SmartThings Find? Only the tags asked for.
     *
     * @param  list<string>  $deviceIds  SmartThings device IDs of our trackers
     * @return array<string, array{lat: float, lng: float, accuracy: ?int, at: CarbonImmutable}|null>
     */
    public function tagLocations(array $deviceIds): array
    {
        $out = [];

        foreach (array_unique($deviceIds) as $id) {
            $message = $this->execute('/trackers/geolocation', ['stDids' => $id]);
            $items = is_array($message['items'] ?? null) ? $message['items'] : [];
            $item = collect($items)->first(fn ($i) => in_array($id, [$i['deviceId'] ?? null, $i['stDid'] ?? null, $i['fmmDevId'] ?? null], true));

            // 403 for one tag = this account may see the tag but not where it is.
            if (! is_array($item) || ($item['resultCode'] ?? null) == 403) {
                $out[$id] = null;

                continue;
            }

            $geo = $item['geolocations'] ?? $item['geoLocations'] ?? $item['geoLocation'] ?? [];
            $geo = isset($geo['latitude']) ? $geo : ($geo[0] ?? []);
            $lat = $geo['latitude'] ?? null;
            $lng = $geo['longitude'] ?? null;
            $time = $geo['lastUpdateTime'] ?? $geo['lastUpdateAt'] ?? null;

            $out[$id] = is_numeric($lat) && is_numeric($lng) && abs((float) $lat) <= 90 && abs((float) $lng) <= 180
                ? [
                    'lat' => round((float) $lat, 7),
                    'lng' => round((float) $lng, 7),
                    'accuracy' => is_numeric($geo['accuracy'] ?? null) ? (int) round((float) $geo['accuracy']) : null,
                    'at' => is_numeric($time) ? CarbonImmutable::createFromTimestampMs((int) $time) : CarbonImmutable::now(),
                ]
                : null;
        }

        return $out;
    }

    public function forget(): void
    {
        Setting::query()->whereKey(self::SETTING)->delete();
        $this->updateStatus(['connected_at' => null]);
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

    /** @return array{connected: bool, home: ?string, last_sync: ?string, last_error: ?string, located: ?int} */
    public function status(): array
    {
        $s = $this->rawStatus();

        return [
            'connected' => $this->connected(),
            'home' => $this->home(),
            'last_sync' => $s['last_sync'] ?? null,
            'last_error' => $s['last_error'] ?? null,
            'located' => $s['located'] ?? null,
        ];
    }

    // ---- internals ----------------------------------------------------------------------

    /**
     * Call SmartThings Find through its plugin (the way Samsung's app does), read-only.
     *
     * @param  array<string, string>  $extra
     * @return array<string, mixed>
     */
    private function execute(string $uri, array $extra = [], bool $retried = false): array
    {
        $data = $this->load() ?? throw new RuntimeException('SmartThings Find isn’t connected.');
        $appId = $this->installedAppId() ?? throw new RuntimeException('SmartThings Find isn’t available on this account any more.');
        $token = $this->token() ?? throw new RuntimeException('The SmartThings Find sign-in ended. Connect again.');

        $offset = now()->utcOffset();
        $res = $this->client($token)->post(self::API."/installedapps/{$appId}/execute", [
            'client' => [
                'displayMode' => 'LIGHT',
                'language' => 'en-US',
                'mobileDeviceId' => $data['device_id'],
                'os' => 'Android',
                'samsungAccountId' => $data['user_id'],
                'supportedTemplates' => ['BASIC_V1', 'BASIC_V2', 'BASIC_V3', 'BASIC_V4', 'BASIC_V5', 'BASIC_V6', 'BASIC_V7'],
                'timeZoneOffset' => sprintf('UTC%s%02d:%02d', $offset >= 0 ? '+' : '-', intdiv(abs($offset), 60), abs($offset) % 60),
                'version' => self::APP_VERSION,
            ],
            'parameters' => [
                'requester' => $data['user_id'],
                'requesterToken' => $token,
                'clientType' => 'aPlugin',
                'clientVersion' => '1',
                'method' => 'GET',
                'uri' => $uri,
                'extraUri' => null,
                'encodedHeaders' => '',
                'encodedBody' => '',
            ] + $extra,
        ]);

        $unauthorized = in_array($res->status(), [401, 403], true)
            || $res->json('statusCode') == 401 || $res->json('errorCode') === 'UnauthorizedError';

        if ($unauthorized && ! $retried) {
            $this->expireNow();

            return $this->execute($uri, $extra, true);
        }

        if (! $res->successful() || $res->json('statusCode') != 200 || ! is_array($res->json('message'))) {
            $code = $res->json('statusCode') ?? $res->status();
            $reason = self::reason($res->json());

            if ($code == 403) {
                // Maybe someone else's copy of the Find plugin: look again next time.
                $this->save(array_merge($data, ['installed_app_id' => null]));

                throw new RuntimeException(($data['own_plugin'] ?? false)
                    ? "SmartThings Find refused this account (403{$reason}). Open smartthingsfind.samsung.com once in a browser, signed in with this account, then press Update now."
                    : "SmartThings Find refused (403{$reason}): this account only has tags shared from another account, and the owner hasn’t shared them in SmartThings Find yet. On the owner’s phone: SmartThings → the tag → More (⋮) → Share location → pick this account. Then press Update now.");
            }

            throw new RuntimeException("SmartThings Find didn’t answer as expected ({$code}{$reason}).");
        }

        return $res->json('message');
    }

    /**
     * The account's own copy of the SmartThings Find plugin (every Find request goes through it),
     * remembered. A member of someone else's home can also see THAT person's copy, but may not
     * use it (403), so the copy owned by this account comes first.
     */
    private function installedAppId(): ?string
    {
        $data = $this->load();

        if (! $data) {
            return null;
        }

        if ($data['installed_app_id']) {
            return $data['installed_app_id'];
        }

        $token = $this->token();

        if (! $token) {
            return null;
        }

        // This account's SmartThings user ID (owner of its own installed apps).
        $me = $this->client($token)->get('https://auth.api.smartthings.com/users/me');
        $uuid = $me->successful() ? $me->json('uuid') : null;

        $url = self::API.'/installedapps?allowed=true';
        $own = null;
        $any = null;

        for ($page = 0; $url && $page < 10 && ! $own; $page++) {
            $res = $this->client($token)->get($url);

            if (! $res->successful()) {
                return null;
            }

            foreach ((array) $res->json('items') as $item) {
                if (($item['ui']['pluginId'] ?? null) !== self::FIND_PLUGIN || empty($item['installedAppId'])) {
                    continue;
                }

                // A home was chosen: only the Find plugin installed there.
                if (($home = $this->home()) && ($item['locationId'] ?? null) !== $home) {
                    continue;
                }

                $any ??= (string) $item['installedAppId'];

                if ($uuid && ($item['owner']['ownerId'] ?? null) === $uuid) {
                    $own = (string) $item['installedAppId'];

                    break;
                }
            }

            $next = $res->json('_links.next.href');
            $url = is_string($next) && str_starts_with($next, self::API.'/') ? $next : null;
        }

        $found = $own ?? $any;

        if ($found) {
            $this->save(['installed_app_id' => $found, 'own_plugin' => $own !== null] + $data);
        }

        return $found;
    }

    private function client(string $token): PendingRequest
    {
        return Http::withToken($token)->timeout(20)->withHeaders([
            'Accept' => 'application/vnd.smartthings+json;v=1',
            'Accept-Language' => 'en-US',
            'User-Agent' => 'Android/OneApp/'.self::APP_VERSION.'/Main ('.self::DEVICE_MODEL.'; Android 14/14) SmartKit/4.423.1',
            'X-St-Client-Appversion' => self::APP_VERSION,
            'X-St-Client-Devicemodel' => self::DEVICE_MODEL,
            'X-St-Client-Os' => 'Android 14',
            'X-St-Correlation' => (string) Str::uuid(),
        ]);
    }

    /** New SmartThings token from the refresh token. One at a time: refresh tokens are single-use. */
    private function renew(): ?string
    {
        return Cache::lock('smartthings-find-renew', 30)->block(20, function () {
            $data = $this->load();

            if (! $data) {
                return null;
            }

            if ($data['expires_at'] && CarbonImmutable::parse($data['expires_at'])->subMinutes(10)->isFuture()) {
                return $data['access_token'];
            }

            try {
                $tokens = $this->tokenRequest($data['auth_server'], [
                    'grant_type' => 'refresh_token',
                    'refresh_token' => $data['refresh_token'],
                    'client_id' => self::CLIENT_SMARTTHINGS,
                ]);
            } catch (TokenRejected) {
                $this->forget();
                $this->updateStatus(['last_error' => 'The SmartThings Find sign-in ended. Connect again.']);

                return null;
            } catch (Throwable $e) {
                Log::warning('SmartThings Find token renewal failed: '.$e->getMessage());
                $this->updateStatus(['last_error' => 'Couldn’t renew the SmartThings Find sign-in just now; will retry.']);

                return null;
            }

            $this->save(array_merge($data, [
                'access_token' => $tokens['access_token'],
                'refresh_token' => $tokens['refresh_token'],
                'expires_at' => self::expiry($tokens),
            ]));

            return $tokens['access_token'];
        });
    }

    /** Make the next call renew the token (SmartThings said 401). */
    private function expireNow(): void
    {
        if ($data = $this->load()) {
            $this->save(array_merge($data, ['expires_at' => now()->subMinute()->toIso8601String()]));
        }
    }

    /**
     * @param  array<string, string>  $form
     * @return array{access_token: string, refresh_token: string, expires_in?: int}
     */
    private function tokenRequest(string $authServer, array $form): array
    {
        if (! self::isSamsungHost($authServer)) {
            throw new TokenRejected('Unexpected Samsung sign-in server.');
        }

        $res = Http::asForm()->acceptJson()->timeout(15)->post(rtrim($authServer, '/').'/auth/oauth2/token', $form);

        if (in_array($res->status(), [400, 401], true)) {
            throw new TokenRejected('Samsung refused the sign-in ('.($res->json('error') ?? $res->status()).').');
        }

        if (! $res->successful() || ! is_string($res->json('access_token')) || ! is_string($res->json('refresh_token'))) {
            throw new RuntimeException('Samsung sign-in failed ('.$res->status().').');
        }

        return $res->json();
    }

    /** @param  array<string, mixed>  $tokens */
    private static function expiry(array $tokens): ?string
    {
        // Without a lifetime we renew when SmartThings says 401.
        return is_numeric($tokens['expires_in'] ?? null)
            ? now()->addSeconds((int) $tokens['expires_in'])->toIso8601String()
            : now()->addHours(12)->toIso8601String();
    }

    /** Samsung's own short reason from an error answer (error codes/messages only, never tokens). */
    private static function reason(mixed $json): string
    {
        if (! is_array($json)) {
            return '';
        }

        $parts = array_filter([
            $json['errorCode'] ?? null,
            $json['error']['code'] ?? (is_string($json['error'] ?? null) ? $json['error'] : null),
            $json['error']['message'] ?? $json['error_description'] ?? (is_string($json['message'] ?? null) ? $json['message'] : null),
        ], fn ($v) => is_string($v) && $v !== '');

        return $parts ? ': '.Str::limit(implode(' – ', array_unique($parts)), 160) : '';
    }

    /** One random "phone ID" for this server, reused on every sign-in. */
    private function deviceId(): string
    {
        $id = Setting::get('smartthings_find_device');

        if (! is_string($id) || ! preg_match('/^[0-9a-f]{32}$/', $id)) {
            $id = bin2hex(random_bytes(16));
            Setting::put('smartthings_find_device', $id);
        }

        return $id;
    }

    /** @param  array<string, mixed>  $data */
    private function save(array $data): void
    {
        Setting::put(self::SETTING, Crypt::encryptString(json_encode($data)));
    }

    /** @return array{auth_server: string, user_id: string, device_id: string, access_token: string, refresh_token: string, expires_at: ?string, installed_app_id: ?string}|null */
    private function load(): ?array
    {
        $raw = Setting::get(self::SETTING);

        if (! is_string($raw)) {
            return null;
        }

        try {
            $data = json_decode(Crypt::decryptString($raw), true);
        } catch (DecryptException) {
            return null;
        }

        return is_array($data) && isset($data['auth_server'], $data['access_token'], $data['refresh_token'], $data['user_id'], $data['device_id'])
            ? $data + ['expires_at' => null, 'installed_app_id' => null]
            : null;
    }

    // ---- Samsung's encryption (as in the add-on) ----------------------------------------

    /** Only talk to Samsung's own servers, whatever a pasted address says (no SSRF). */
    public static function isSamsungHost(string $url): bool
    {
        $parts = parse_url($url);

        return ($parts['scheme'] ?? '') === 'https'
            && empty($parts['user']) && empty($parts['port'])
            && (bool) preg_match('/(^|\.)(samsung\.com|samsungosp\.com)$/i', (string) ($parts['host'] ?? ''));
    }

    /** The sign-in request, encrypted for Samsung: AES with a key derived from chkDoNum, key wrapped with their RSA key. */
    public static function encryptSvcParam(string $json, int $chkDoNum, string $publicKeyBase64): string
    {
        $salt = random_bytes(16);
        $key = hash_pbkdf2('sha256', base64_encode(hash('sha256', (string) $chkDoNum, true)), $salt, $chkDoNum, 16, true);

        $pem = "-----BEGIN PUBLIC KEY-----\n".chunk_split($publicKeyBase64, 64, "\n").'-----END PUBLIC KEY-----';
        $wrapped = '';

        if (! openssl_public_encrypt(base64_encode($key), $wrapped, $pem, OPENSSL_PKCS1_PADDING)) {
            throw new RuntimeException('Couldn’t prepare the Samsung sign-in (bad public key).');
        }

        $iv = random_bytes(16);
        $cipher = openssl_encrypt($json, 'aes-128-cbc', $key, OPENSSL_RAW_DATA, $iv);

        return base64_encode(json_encode([
            'chkDoNum' => (string) $chkDoNum,
            'svcEncParam' => base64_encode($cipher),
            'svcEncKY' => base64_encode($wrapped),
            'svcEncIV' => bin2hex($iv),
        ]));
    }

    /** Samsung returns values hex-encoded and AES-ECB encrypted with a 16-byte key from the state. */
    public static function decryptValue(string $hex, string $key): ?string
    {
        if ($hex === '' || ! ctype_xdigit($hex) || strlen($hex) % 32 !== 0) {
            return null;
        }

        $plain = openssl_decrypt((string) hex2bin($hex), 'aes-128-ecb', substr(str_pad($key, 16, "\0"), 0, 16), OPENSSL_RAW_DATA);

        return $plain === false ? null : $plain;
    }

    private static function base64url(string $bytes): string
    {
        return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
    }
}
