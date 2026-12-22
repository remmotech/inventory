<?php

namespace Tests\Feature;

use App\Models\Item;
use App\Models\PushDevice;
use App\Models\User;
use App\Notifications\InventoryAlert;
use App\Support\PushSettings;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class PushNotificationsTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;

    private string $keyFile;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        Http::preventStrayRequests();

        $this->admin = User::factory()->create();
        $this->admin->forceFill(['is_admin' => true])->save();

        // A throwaway service-account key, like the one Firebase gives you.
        $key = openssl_pkey_new(['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA]);
        openssl_pkey_export($key, $pem);
        $this->keyFile = tempnam(sys_get_temp_dir(), 'fcm');
        file_put_contents($this->keyFile, json_encode([
            'type' => 'service_account',
            'project_id' => 'remmo-inventory',
            'client_email' => 'push@remmo-inventory.iam.gserviceaccount.com',
            'private_key' => $pem,
            'token_uri' => 'https://oauth2.googleapis.com/token',
        ]));
        config(['inventory.push.credentials' => $this->keyFile]);
    }

    protected function tearDown(): void
    {
        @unlink($this->keyFile);
        parent::tearDown();
    }

    private function fakeFirebase(array $sendResponses = []): void
    {
        Http::fake([
            'oauth2.googleapis.com/token' => Http::response(['access_token' => 'ya29.test', 'expires_in' => 3599]),
            'fcm.googleapis.com/*' => $sendResponses === []
                ? Http::response(['name' => 'projects/remmo-inventory/messages/1'])
                : Http::sequence($sendResponses),
        ]);
    }

    private function phone(User $user, string $token = 'fcm-token-aaaaaaaaaaaaaaaaaaaa'): PushDevice
    {
        return PushDevice::create(['user_id' => $user->id, 'token' => $token, 'name' => 'SM-S711U', 'last_seen_at' => now()]);
    }

    public function test_the_app_registers_a_phone_for_the_signed_in_user()
    {
        $this->postJson('/push/devices', ['token' => 'fcm-token-aaaaaaaaaaaaaaaaaaaa'])->assertUnauthorized();

        $this->actingAs($this->admin)
            ->postJson('/push/devices', ['token' => 'fcm-token-aaaaaaaaaaaaaaaaaaaa', 'name' => 'SM-S711U'])
            ->assertOk();

        // Someone else signs in on the same phone: it moves to them, no duplicate.
        $other = User::factory()->create();
        $this->actingAs($other)->postJson('/push/devices', ['token' => 'fcm-token-aaaaaaaaaaaaaaaaaaaa'])->assertOk();

        $this->assertSame(1, PushDevice::count());
        $this->assertSame($other->id, PushDevice::sole()->user_id);
        $this->assertArrayNotHasKey('token', PushDevice::sole()->toArray());

        $this->actingAs($other)->deleteJson('/push/devices', ['token' => 'fcm-token-aaaaaaaaaaaaaaaaaaaa'])->assertOk();
        $this->assertSame(0, PushDevice::count());
    }

    public function test_only_admins_see_the_push_page_and_send_alerts_to_everyone()
    {
        $user = User::factory()->create();
        $this->actingAs($user)->get('/admin/push')->assertForbidden();
        $this->actingAs($user)->post('/admin/push/announce', ['title' => 'Hi', 'message' => 'x'])->assertForbidden();
        $this->actingAs($user)->post('/admin/push/test', ['to' => 'all'])->assertForbidden();

        $this->phone($user);

        $this->actingAs($this->admin)->get('/admin/push')->assertOk()
            ->assertInertia(fn ($page) => $page->component('admin/push')
                ->where('configured', true)
                ->where('people', 2)
                ->has('devices', 1)
                ->missing('devices.0.token'));
    }

    public function test_each_person_chooses_which_alerts_reach_their_phone()
    {
        // Everything until they change it, except the opt-in ones (new app versions).
        $this->assertSame(array_values(array_diff(array_keys(PushSettings::KINDS), PushSettings::OPT_IN, PushSettings::EMAIL_ONLY)), $this->admin->pushAlertKinds());
        $this->assertNotContains('app_update', $this->admin->pushAlertKinds());

        $this->actingAs($this->admin)
            ->put('/settings/notifications', ['email' => [], 'push' => ['rental_overdue', 'low_stock']])
            ->assertRedirect();
        $this->assertSame(['rental_overdue', 'low_stock'], $this->admin->fresh()->pushAlertKinds());

        $this->actingAs($this->admin)->put('/settings/notifications', ['email' => [], 'push' => ['nonsense']])->assertSessionHasErrors('push.0');

        $this->actingAs($this->admin)->put('/settings/notifications', ['email' => [], 'push' => []])->assertRedirect();
        $this->assertSame([], $this->admin->fresh()->pushAlertKinds());
    }

    public function test_admin_sends_an_alert_to_everyone()
    {
        $this->fakeFirebase();
        $this->phone($this->admin);
        $other = User::factory()->create();
        $other->forceFill(['push_alerts' => []])->save(); // even people who turned push off
        $this->phone($other, 'fcm-token-bbbbbbbbbbbbbbbbbbbb');
        $noPhone = User::factory()->create();

        $this->actingAs($this->admin)
            ->post('/admin/push/announce', ['title' => 'Stocktake Friday', 'message' => 'Please be in by 9.'])
            ->assertRedirect();

        // Pops up on both phones…
        Http::assertSent(fn (Request $r) => str_contains($r->url(), 'messages:send') && $r['message']['token'] === 'fcm-token-bbbbbbbbbbbbbbbbbbbb'
            && $r['message']['notification']['title'] === 'Stocktake Friday');
        Http::assertSentCount(3); // Google sign-in + 2 phones
        // …and is on everyone's Alerts page.
        foreach ([$this->admin, $other, $noPhone] as $u) {
            $this->assertSame('Stocktake Friday', $u->notifications()->sole()->data['summary']);
        }

        $this->actingAs($this->admin)->post('/admin/push/announce', ['title' => '', 'message' => ''])->assertSessionHasErrors(['title', 'message']);
    }

    public function test_publishing_a_new_app_version_pushes_only_to_people_who_asked()
    {
        \Illuminate\Support\Facades\Storage::fake('local');
        $this->fakeFirebase();
        $this->phone($this->admin); // never ticked it: off by default
        $wants = User::factory()->create();
        $wants->forceFill(['push_alerts' => ['app_update']])->save();
        $this->phone($wants, 'fcm-token-cccccccccccccccccccc');

        $apk = tempnam(sys_get_temp_dir(), 'apk').'.apk';
        file_put_contents($apk, "PK\x03\x04".str_repeat('x', 4096));

        $this->artisan('android:publish', ['file' => $apk, '--build' => 7, '--app-version' => '1.2.3'])
            ->expectsOutputToContain('Told 1 person')
            ->assertSuccessful();

        Http::assertSent(fn (Request $r) => str_contains($r->url(), 'messages:send') && $r['message']['token'] === 'fcm-token-cccccccccccccccccccc'
            && str_contains($r['message']['notification']['title'], '1.2.3'));
        Http::assertNotSent(fn (Request $r) => str_contains($r->url(), 'messages:send') && $r['message']['token'] === 'fcm-token-aaaaaaaaaaaaaaaaaaaa');

        // --no-push tells nobody.
        $this->artisan('android:publish', ['file' => $apk, '--build' => 8, '--app-version' => '1.2.4', '--no-push' => true])
            ->doesntExpectOutputToContain('Told')
            ->assertSuccessful();
    }

    public function test_test_push_to_me_everyone_or_one_phone()
    {
        $this->fakeFirebase();
        $mine = $this->phone($this->admin);
        $theirs = $this->phone(User::factory()->create(), 'fcm-token-bbbbbbbbbbbbbbbbbbbb');

        $this->actingAs($this->admin)->post('/admin/push/test', ['to' => 'me', 'title' => 'Hello'])->assertRedirect();
        Http::assertSentCount(2); // Google sign-in + one push
        Http::assertSent(fn (Request $r) => str_contains($r->url(), 'fcm.googleapis.com/v1/projects/remmo-inventory/messages:send')
            && $r->hasHeader('Authorization', 'Bearer ya29.test')
            && $r['message']['token'] === 'fcm-token-aaaaaaaaaaaaaaaaaaaa'
            && $r['message']['notification']['title'] === 'Hello');

        $this->actingAs($this->admin)->post('/admin/push/test', ['to' => 'all'])->assertRedirect();
        Http::assertSentCount(4); // the Google token is reused

        $this->actingAs($this->admin)->post('/admin/push/test', ['to' => "device:{$theirs->id}"])->assertRedirect();
        Http::assertSentCount(5);

        $this->actingAs($this->admin)->post('/admin/push/test', ['to' => 'someone'])->assertSessionHasErrors('to');
        $this->assertTrue($mine->exists);
    }

    public function test_a_phone_that_removed_the_app_is_forgotten()
    {
        $this->fakeFirebase([Http::response(['error' => ['code' => 404, 'status' => 'NOT_FOUND', 'details' => [['errorCode' => 'UNREGISTERED']]]], 404)]);
        $this->phone($this->admin);

        $this->actingAs($this->admin)->post('/admin/push/test', ['to' => 'me'])->assertRedirect();

        $this->assertSame(0, PushDevice::count());
    }

    public function test_without_the_firebase_key_nothing_is_sent()
    {
        config(['inventory.push.credentials' => '/nonexistent/firebase.json']);
        $this->phone($this->admin);

        $this->actingAs($this->admin)->get('/admin/push')->assertInertia(fn ($page) => $page->where('configured', false));
        $this->actingAs($this->admin)->post('/admin/push/test', ['to' => 'me'])->assertRedirect();

        Http::assertNothingSent();
    }

    public function test_daily_alerts_are_pushed_only_for_the_chosen_types()
    {
        $line = fn (string $kind, string $level, string $url) => ['kind' => $kind, 'level' => $level, 'title' => 'Thing', 'detail' => 'needs you', 'url' => $url];
        $alert = new InventoryAlert([
            $line('rental', 'overdue', '/rentals/1/edit'),
            $line('stock', 'low_stock', '/items/4'),
        ]);

        $this->assertSame('/alerts', $alert->toPush($this->admin)['url']);
        $this->assertSame('1 rental overdue, 1 item low on stock', $alert->toPush($this->admin)['title']);

        $this->admin->forceFill(['push_alerts' => ['low_stock']])->save();
        $push = $alert->toPush($this->admin);
        $this->assertSame('1 item low on stock', $push['title']);
        $this->assertSame('/items/4', $push['url']); // one alert → straight to it

        $this->admin->forceFill(['push_alerts' => []])->save();
        $this->assertNull($alert->toPush($this->admin));
    }

    public function test_the_daily_check_sends_a_push_to_phones()
    {
        $this->fakeFirebase();
        $this->phone($this->admin);
        User::factory()->create(); // no phone: gets the in-app alert only
        Item::create(['name' => 'HDMI cable', 'quantity' => 1, 'min_quantity' => 5, 'status' => 'available']);

        $this->artisan('inventory:check-alerts')->assertSuccessful();

        Http::assertSent(fn (Request $r) => str_contains($r->url(), 'messages:send')
            && $r['message']['notification']['title'] === '1 item low on stock'
            && $r['message']['data']['url'] === '/items/'.Item::sole()->id);
        $this->assertSame(2, $this->admin->notifications()->count() + User::latest('id')->first()->notifications()->count());
    }
}
