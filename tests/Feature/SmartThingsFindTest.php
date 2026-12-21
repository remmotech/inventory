<?php

namespace Tests\Feature;

use App\Models\Setting;
use App\Models\Tracker;
use App\Models\User;
use App\Services\SmartThings\FindConnection;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class SmartThingsFindTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;

    private string $publicKey;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        Http::preventStrayRequests();

        $this->admin = User::factory()->create();
        $this->admin->forceFill(['is_admin' => true])->save();

        $key = openssl_pkey_new(['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA]);
        $pem = openssl_pkey_get_details($key)['key'];
        $this->publicKey = preg_replace('/-----[^-]+-----|\s+/', '', $pem);
    }

    /** What Samsung's servers would answer, in order of the sign-in. */
    private function fakeSamsung(array $execute = [], array $token = []): void
    {
        $now = now()->getTimestampMs();

        Http::fake([
            'account.samsung.com/accounts/ANDROIDSDK/getEntryPoint' => Http::response([
                'signInURI' => 'https://account.samsung.com/accounts/v1/STWS/signInGate',
                'pkiPublicKey' => $this->publicKey,
                'chkDoNum' => '1000',
            ]),
            'us-auth2.samsungosp.com/auth/oauth2/authenticate' => Http::response(['userauth_token' => 'MASTER-TOKEN', 'userId' => 'sa-guid-1']),
            'us-auth2.samsungosp.com/auth/oauth2/v2/authorize*' => Http::response(['code' => 'grant-1']),
            'us-auth2.samsungosp.com/auth/oauth2/token' => Http::sequence($token ?: [
                Http::response(['access_token' => 'st-1', 'refresh_token' => 'refresh-1', 'expires_in' => 86400]),
                Http::response(['access_token' => 'st-2', 'refresh_token' => 'refresh-2', 'expires_in' => 86400]),
            ]),
            'api.smartthings.com/installedapps/app-9/execute' => Http::sequence($execute ?: [
                Http::response(['statusCode' => 200, 'message' => ['items' => [[
                    'deviceId' => 'tag-1',
                    'geolocations' => [['latitude' => '40.6782', 'longitude' => '-73.9442', 'accuracy' => '12.4', 'lastUpdateTime' => $now]],
                ]]]]),
            ]),
            'auth.api.smartthings.com/users/me' => Http::response(['uuid' => 'st-user-1']),
            'api.smartthings.com/installedapps*' => Http::response(['items' => [
                ['installedAppId' => 'other', 'ui' => ['pluginId' => 'com.example'], 'owner' => ['ownerId' => 'st-user-1']],
                // The home owner's own Find plugin (visible to members, but not usable by them).
                ['installedAppId' => 'owners-find', 'ui' => ['pluginId' => 'com.samsung.android.plugin.fme'], 'owner' => ['ownerId' => 'someone-else']],
                ['installedAppId' => 'app-9', 'ui' => ['pluginId' => 'com.samsung.android.plugin.fme'], 'owner' => ['ownerId' => 'st-user-1']],
            ], '_links' => []]),
            'api.smartthings.com/v1/*' => Http::response(['items' => [], '_links' => []]),
        ]);
    }

    private function enc(string $plain, string $key): string
    {
        return bin2hex(openssl_encrypt($plain, 'aes-128-ecb', substr(str_pad($key, 16, "\0"), 0, 16), OPENSSL_RAW_DATA));
    }

    /** The ms-app:// address Samsung would end on, encrypted the way Samsung does. */
    private function address(array $pending, string $authServer = 'us-auth2.samsungosp.com'): string
    {
        $inner = 'InnerStateKey123';

        return FindConnection::REDIRECT_URI.'?'.http_build_query([
            'state' => $this->enc($inner, $pending['state']),
            'auth_server_url' => $this->enc($authServer, $inner),
            'code' => $this->enc('auth-code-1', $inner),
            'retValue' => $this->enc('tags@example.com', $inner),
        ]);
    }

    private function connect(): void
    {
        $this->actingAs($this->admin)->postJson('/trackers/find/start')->assertOk()
            ->assertJson(fn ($json) => $json->where('url', fn ($url) => str_starts_with($url, 'https://account.samsung.com/accounts/v1/STWS/signInGate?locale=en&svcParam=')));
        $pending = session('smartthings_find_pending');

        $this->withSession(['smartthings_find_pending' => $pending])
            ->post('/trackers/find/connect', ['address' => $this->address($pending)])
            ->assertRedirect('/trackers');
    }

    public function test_connecting_stores_only_the_smartthings_token_and_locates_our_tags()
    {
        $this->fakeSamsung();
        $tag = Tracker::forceCreate(['label' => 'Tag v3', 'model' => Tracker::SMARTTAG3, 'battery_type' => 'CR2032',
            'battery_life_days' => 550, 'warn_days_before' => 30, 'smartthings_device_id' => 'tag-1']);

        $this->connect();

        // Code swapped with the verifier we kept; the account's SmartThings token requested.
        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/auth/oauth2/authenticate')
            && $r['code'] === 'auth-code-1' && $r['username'] === 'tags@example.com' && $r['client_id'] === 'yfrtglt53o');
        Http::assertSent(fn (Request $r) => str_contains($r->url(), '/auth/oauth2/v2/authorize') && str_contains($r->url(), 'scope=iot.client'));
        // Only the location of our tag was asked for, read-only.
        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/installedapps/app-9/execute')
            && $r['parameters']['uri'] === '/trackers/geolocation' && $r['parameters']['method'] === 'GET'
            && $r['parameters']['stDids'] === 'tag-1' && $r->hasHeader('Authorization', 'Bearer st-1'));

        $tag->refresh();
        $this->assertSame(['find', 40.6782, -73.9442, 12], [$tag->location_source, (float) $tag->location_lat, (float) $tag->location_lng, $tag->location_accuracy_m]);

        // Stored encrypted, and the master sign-in token is NOT kept.
        $stored = Crypt::decryptString(Setting::get('smartthings_find'));
        $this->assertStringContainsString('st-1', $stored);
        $this->assertStringNotContainsString('MASTER-TOKEN', $stored);
        $this->assertTrue(app(FindConnection::class)->status()['connected']);

        // The pasted-token banner is hidden while Find keeps the tags synced.
        $this->actingAs($this->admin)->get('/trackers')->assertInertia(fn ($page) => $page->where('smartthings.via_find', true));
    }

    public function test_only_admins_can_connect()
    {
        $this->actingAs(User::factory()->create())->postJson('/trackers/find/start')->assertForbidden();
        $this->actingAs(User::factory()->create())->get('/trackers')->assertInertia(fn ($page) => $page->where('find', null));
    }

    public function test_a_pasted_address_pointing_anywhere_but_samsung_is_refused()
    {
        $this->fakeSamsung();
        $this->actingAs($this->admin)->postJson('/trackers/find/start');
        $pending = session('smartthings_find_pending');

        $this->withSession(['smartthings_find_pending' => $pending])
            ->post('/trackers/find/connect', ['address' => $this->address($pending, 'evil.example.com')])
            ->assertSessionHasErrors('address');
        $this->withSession(['smartthings_find_pending' => $pending])
            ->post('/trackers/find/connect', ['address' => 'https://evil.example.com/?code=x'])
            ->assertSessionHasErrors('address');

        Http::assertNotSent(fn (Request $r) => str_contains($r->url(), 'evil.example.com'));
        $this->assertFalse(app(FindConnection::class)->connected());
    }

    public function test_an_expired_token_is_renewed_and_the_request_retried()
    {
        $now = now()->getTimestampMs();
        $this->fakeSamsung(execute: [
            Http::response(['statusCode' => 401, 'errorCode' => 'UnauthorizedError']),
            Http::response(['statusCode' => 200, 'message' => ['items' => [['deviceId' => 'tag-1', 'geolocations' => [['latitude' => 1.5, 'longitude' => 2.5, 'lastUpdateTime' => $now]]]]]]),
        ]);
        $this->connect();
        Tracker::forceCreate(['label' => 't', 'model' => Tracker::SMARTTAG2, 'battery_type' => 'CR2032',
            'battery_life_days' => 500, 'warn_days_before' => 30, 'smartthings_device_id' => 'tag-1']);

        $this->actingAs($this->admin)->post('/trackers/find/sync')->assertRedirect();

        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/auth/oauth2/token') && ($r['grant_type'] ?? null) === 'refresh_token'
            && $r['refresh_token'] === 'refresh-1' && $r['client_id'] === '6iado3s6jc');
        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/execute') && $r->hasHeader('Authorization', 'Bearer st-2'));
        $this->assertSame('find', Tracker::sole()->location_source);
    }

    public function test_a_refused_renewal_disconnects_and_asks_to_connect_again()
    {
        $this->fakeSamsung(token: [
            Http::response(['access_token' => 'st-1', 'refresh_token' => 'refresh-1', 'expires_in' => 3600]),
            Http::response(['error' => 'invalid_grant'], 400),
        ]);
        $this->connect();
        $this->travel(2)->hours();

        $this->assertNull(app(FindConnection::class)->token());
        $status = app(FindConnection::class)->status();
        $this->assertFalse($status['connected']);
        $this->assertStringContainsString('Connect again', $status['last_error']);
    }

    public function test_the_accounts_own_find_plugin_is_used_not_the_home_owners()
    {
        $this->fakeSamsung();
        Tracker::forceCreate(['label' => 't', 'model' => Tracker::SMARTTAG2, 'battery_type' => 'CR2032',
            'battery_life_days' => 500, 'warn_days_before' => 30, 'smartthings_device_id' => 'tag-1']);

        $this->connect();

        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/installedapps/app-9/execute'));
        Http::assertNotSent(fn (Request $r) => str_contains($r->url(), '/installedapps/owners-find/'));
    }

    public function test_a_refusal_says_why_and_looks_for_the_plugin_again()
    {
        $this->fakeSamsung(execute: [
            Http::response(['statusCode' => 403, 'errorCode' => 'Forbidden', 'message' => 'not allowed'], 200),
            Http::response(['statusCode' => 403, 'errorCode' => 'Forbidden', 'message' => 'not allowed'], 200),
        ]);
        $this->connect();
        Tracker::forceCreate(['label' => 't', 'model' => Tracker::SMARTTAG2, 'battery_type' => 'CR2032',
            'battery_life_days' => 500, 'warn_days_before' => 30, 'smartthings_device_id' => 'tag-1']);

        $this->actingAs($this->admin)->post('/trackers/find/sync')->assertRedirect();

        $status = app(FindConnection::class)->status();
        $this->assertStringContainsString('403: Forbidden', (string) $status['last_error']);
        // Its own copy of Find was refused: open Find once with this account.
        $this->assertStringContainsString('smartthingsfind.samsung.com', (string) $status['last_error']);
    }

    public function test_a_chosen_home_limits_which_find_plugin_and_devices_are_used()
    {
        $home = '6e72c1d4-065b-4deb-a71a-015be1952cb2';
        $now = now()->getTimestampMs();
        Http::fake([
            'account.samsung.com/accounts/ANDROIDSDK/getEntryPoint' => Http::response(['signInURI' => 'https://account.samsung.com/accounts/v1/STWS/signInGate', 'pkiPublicKey' => $this->publicKey, 'chkDoNum' => '1000']),
            'us-auth2.samsungosp.com/auth/oauth2/authenticate' => Http::response(['userauth_token' => 'M', 'userId' => 'sa-guid-1']),
            'us-auth2.samsungosp.com/auth/oauth2/v2/authorize*' => Http::response(['code' => 'g']),
            'us-auth2.samsungosp.com/auth/oauth2/token' => Http::response(['access_token' => 'st-1', 'refresh_token' => 'r-1', 'expires_in' => 86400]),
            'auth.api.smartthings.com/users/me' => Http::response(['uuid' => 'st-user-1']),
            'api.smartthings.com/installedapps/in-home/execute' => Http::response(['statusCode' => 200, 'message' => ['items' => [['deviceId' => 'tag-1', 'geolocations' => [['latitude' => 1, 'longitude' => 2, 'lastUpdateTime' => $now]]]]]]),
            'api.smartthings.com/installedapps*' => Http::response(['items' => [
                ['installedAppId' => 'elsewhere', 'locationId' => 'aaaaaaaa-0000-0000-0000-000000000000', 'ui' => ['pluginId' => 'com.samsung.android.plugin.fme'], 'owner' => ['ownerId' => 'st-user-1']],
                ['installedAppId' => 'in-home', 'locationId' => $home, 'ui' => ['pluginId' => 'com.samsung.android.plugin.fme'], 'owner' => ['ownerId' => 'someone-else']],
            ], '_links' => []]),
            'api.smartthings.com/v1/*' => Http::response(['items' => [], '_links' => []]),
        ]);
        Tracker::forceCreate(['label' => 't', 'model' => Tracker::SMARTTAG3, 'battery_type' => 'CR2032',
            'battery_life_days' => 550, 'warn_days_before' => 30, 'smartthings_device_id' => 'tag-1']);

        $this->actingAs($this->admin)->postJson('/trackers/find/start');
        $pending = session('smartthings_find_pending');
        $this->withSession(['smartthings_find_pending' => $pending])
            ->post('/trackers/find/connect', ['address' => $this->address($pending), 'home' => "https://my.smartthings.com/location/{$home}"])
            ->assertRedirect('/trackers');

        $this->assertSame($home, app(FindConnection::class)->home());
        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/installedapps/in-home/execute'));
        Http::assertNotSent(fn (Request $r) => str_contains($r->url(), '/installedapps/elsewhere/'));
        Http::assertSent(fn (Request $r) => str_contains($r->url(), '/v1/devices?locationId='.$home));

        // Change / clear it later; junk is refused.
        $this->actingAs($this->admin)->put('/trackers/find/home', ['home' => 'not a link'])->assertSessionHasErrors('home');
        $this->actingAs($this->admin)->put('/trackers/find/home', ['home' => ''])->assertRedirect();
        $this->assertNull(app(FindConnection::class)->home());
    }
}
