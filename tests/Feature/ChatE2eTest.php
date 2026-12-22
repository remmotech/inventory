<?php

namespace Tests\Feature;

use App\Models\Conversation;
use App\Models\Message;
use App\Models\PushDevice;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/** End-to-end encryption in every chat: new devices, shared history, notifications. */
class ChatE2eTest extends TestCase
{
    use RefreshDatabase;

    private const SHIYA_LAPTOP = '11111111-1111-4111-8111-111111111111';

    private const DOVID_PHONE = '22222222-2222-4222-8222-222222222222';

    private const DOVID_NEW = '33333333-3333-4333-8333-333333333333';

    private const DOVID_PUSH = '44444444-4444-4444-8444-444444444444';

    private const ZEV_PHONE = '55555555-5555-4555-8555-555555555555';

    private User $shiya;

    private User $dovid;

    private ?string $keyFile = null;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        $this->withoutDefer();
        Http::preventStrayRequests();
        $this->shiya = User::factory()->create(['name' => 'Shiya']);
        $this->dovid = User::factory()->create(['name' => 'Dovid']);
    }

    protected function tearDown(): void
    {
        if ($this->keyFile) {
            @unlink($this->keyFile);
        }

        parent::tearDown();
    }

    private function key(User $u, string $device, array $extra = []): void
    {
        $this->actingAs($u)->postJson('/chat-keys', [
            'device_id' => $device,
            'public_key' => json_encode(['kty' => 'EC', 'crv' => 'P-256', 'x' => substr(md5($device), 0, 8), 'y' => 'yy']),
            ...$extra,
        ])->assertOk();
    }

    private function dm(): Conversation
    {
        $this->actingAs($this->shiya)->get("/chat/with/{$this->dovid->id}");

        return Conversation::where('type', 'direct')->sole();
    }

    private function team(): Conversation
    {
        $this->actingAs($this->shiya)->get('/chat')->assertOk();

        return Conversation::where('type', 'team')->sole();
    }

    private function say(User $u, Conversation $c, string $text, array $devices)
    {
        return $this->actingAs($u)->postJson("/chat/{$c->id}/messages", ['cipher' => ChatTest::enc($text, $devices)])->assertCreated();
    }

    private function withPhone(): void
    {
        $key = openssl_pkey_new(['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA]);
        openssl_pkey_export($key, $pem);
        $this->keyFile = tempnam(sys_get_temp_dir(), 'fcm');
        file_put_contents($this->keyFile, json_encode(['type' => 'service_account', 'project_id' => 'p', 'client_email' => 'a@p.iam.gserviceaccount.com', 'private_key' => $pem, 'token_uri' => 'https://oauth2.googleapis.com/token']));
        config(['inventory.push.credentials' => $this->keyFile]);
        Http::fake([
            'oauth2.googleapis.com/token' => Http::response(['access_token' => 't', 'expires_in' => 3599]),
            'fcm.googleapis.com/*' => Http::response(['name' => 'x']),
        ]);
        PushDevice::create(['user_id' => $this->dovid->id, 'token' => 'dovid-phone-cccccccccccccccc', 'name' => 'Phone', 'last_seen_at' => now()]);
    }

    public function test_a_new_device_gets_earlier_messages_from_a_device_that_can_read_them()
    {
        $this->key($this->shiya, self::SHIYA_LAPTOP);
        $this->key($this->dovid, self::DOVID_PHONE);
        $c = $this->dm();
        $id = $this->say($this->shiya, $c, 'Docks are in', [self::SHIYA_LAPTOP, self::DOVID_PHONE])->json('message.id');

        // Nothing to do while every device has it.
        $this->actingAs($this->shiya)->getJson('/chat-rewrap?device_id='.self::SHIYA_LAPTOP)->assertJsonCount(0, 'work');

        // Dovid sets up a new phone.
        $this->key($this->dovid, self::DOVID_NEW);
        $this->actingAs($this->shiya)->getJson('/chat-rewrap?device_id='.self::SHIYA_LAPTOP)
            ->assertJsonPath('work.0.id', $id)
            ->assertJsonPath('work.0.locked_by', self::SHIYA_LAPTOP)
            ->assertJsonPath('work.0.mine.k', 'a2V5')
            ->assertJsonCount(1, 'work.0.missing')
            ->assertJsonPath('work.0.missing.0.id', self::DOVID_NEW);

        $entry = ['message_id' => $id, 'device_id' => self::DOVID_NEW, 'iv' => 'bmV3', 'k' => 'cmV3cmFw'];
        \Illuminate\Support\Facades\Event::fake([\App\Events\ChatMessageUpdated::class]);
        $this->actingAs($this->shiya)->postJson('/chat-rewrap', ['device_id' => self::SHIYA_LAPTOP, 'entries' => [$entry]])
            ->assertJsonPath('added', 1);
        // Sent again live, so Dovid's new phone unlocks it right away.
        \Illuminate\Support\Facades\Event::assertDispatchedTimes(\App\Events\ChatMessageUpdated::class, 1);
        $this->assertSame(['iv' => 'bmV3', 'k' => 'cmV3cmFw', 'by' => self::SHIYA_LAPTOP], Message::find($id)->cipher['keys'][self::DOVID_NEW]);

        // Once is enough: nobody can overwrite it.
        $this->actingAs($this->dovid)->postJson('/chat-rewrap', ['device_id' => self::DOVID_PHONE, 'entries' => [[...$entry, 'k' => 'b3RoZXI=']]])
            ->assertJsonPath('added', 0);
        \Illuminate\Support\Facades\Event::assertDispatchedTimes(\App\Events\ChatMessageUpdated::class, 1); // nothing changed: not again
        $this->assertSame('cmV3cmFw', Message::find($id)->cipher['keys'][self::DOVID_NEW]['k']);

        // Only from your own device, and only for members' devices.
        $this->actingAs($this->dovid)->postJson('/chat-rewrap', ['device_id' => self::SHIYA_LAPTOP, 'entries' => [$entry]])->assertForbidden();
        $zev = User::factory()->create();
        $this->key($zev, self::ZEV_PHONE);
        $this->actingAs($this->shiya)->postJson('/chat-rewrap', ['device_id' => self::SHIYA_LAPTOP, 'entries' => [[...$entry, 'device_id' => self::ZEV_PHONE]]])
            ->assertJsonPath('added', 0);
    }

    public function test_people_who_join_later_see_new_messages_until_someone_shares_the_history()
    {
        $this->key($this->shiya, self::SHIYA_LAPTOP);
        $team = $this->team();
        $first = $this->say($this->shiya, $team, 'Before Zev', [self::SHIYA_LAPTOP])->json('message.id');

        $zev = User::factory()->create(['name' => 'Zev']);
        $this->key($zev, self::ZEV_PHONE);
        $this->actingAs($zev)->get('/chat')->assertOk(); // joins the team chat
        $this->actingAs($zev)->get("/chat/{$team->id}")->assertInertia(fn ($page) => $page->has('open.messages', 0));
        $this->actingAs($zev)->get('/dashboard')->assertInertia(fn ($page) => $page->where('chatUnread', 0));

        $second = $this->say($this->shiya, $team, 'Welcome Zev', [self::SHIYA_LAPTOP])->json('message.id');
        $this->actingAs($zev)->get("/chat/{$team->id}")->assertInertia(fn ($page) => $page->has('open.messages', 1)->where('open.messages.0.id', $second));

        // Shiya's laptop re-locks only the newer message for Zev.
        $work = collect($this->actingAs($this->shiya)->getJson('/chat-rewrap?device_id='.self::SHIYA_LAPTOP)->json('work'));
        $this->assertSame([$second], $work->pluck('id')->all());
        $this->actingAs($this->shiya)->get("/chat/{$team->id}")->assertInertia(fn ($page) => $page->where('open.without_history', [$zev->id]));

        // Only someone with the whole history can share it: not Zev himself, not another newcomer.
        $this->actingAs($zev)->postJson("/chat/{$team->id}/share-history/{$zev->id}")->assertForbidden();
        $newer = User::factory()->create();
        $this->actingAs($newer)->get('/chat')->assertOk();
        $this->actingAs($newer)->postJson("/chat/{$team->id}/share-history/{$zev->id}")->assertForbidden();
        // And not in a chat you're not in.
        $dm = $this->dm();
        $this->actingAs($newer)->postJson("/chat/{$dm->id}/share-history/{$this->dovid->id}")->assertForbidden();

        $this->actingAs($this->shiya)->postJson("/chat/{$team->id}/share-history/{$zev->id}")->assertOk();
        $this->assertSame('Shiya shared the chat history with Zev.', Message::where('kind', 'history')->sole()->body);
        $this->actingAs($zev)->get("/chat/{$team->id}")->assertInertia(fn ($page) => $page->has('open.messages', 3)->where('open.messages.0.id', $first));

        $work = collect($this->actingAs($this->shiya)->getJson('/chat-rewrap?device_id='.self::SHIYA_LAPTOP)->json('work'));
        $this->assertEqualsCanonicalizing([$first, $second], $work->pluck('id')->all());
    }

    public function test_the_phone_gets_the_locked_text_for_its_notification_but_never_for_secure_chats()
    {
        $this->withPhone();
        $this->key($this->shiya, self::SHIYA_LAPTOP);
        $this->key($this->dovid, self::DOVID_PUSH, ['kind' => 'push', 'push_token' => 'dovid-phone-cccccccccccccccc']);
        $c = $this->dm();

        // Senders see the notification key in normal chats, never in secure ones.
        $this->actingAs($this->shiya)->getJson("/chat/{$c->id}/keys")->assertJsonFragment(['id' => self::DOVID_PUSH, 'kind' => 'push']);
        $this->actingAs($this->shiya)->get("/chat/secure/{$this->dovid->id}");
        $secure = Conversation::where('type', 'secure')->sole();
        $this->actingAs($this->shiya)->getJson("/chat/{$secure->id}/keys")->assertJsonMissing(['id' => self::DOVID_PUSH]);

        $this->say($this->shiya, $c, 'Docks are in', [self::SHIYA_LAPTOP, self::DOVID_PUSH]);
        Http::assertSent(fn (Request $r) => str_contains($r->url(), 'messages:send')
            && ! isset($r['message']['notification'])
            && $r['message']['data']['type'] === 'e2e-chat'
            && $r['message']['data']['title'] === 'Shiya'
            && $r['message']['data']['url'] === "/chat/{$c->id}"
            && $r['message']['data']['ct'] === base64_encode('Docks are in')
            && $r['message']['data']['k'] === 'a2V5'
            && str_contains($r['message']['data']['from_key'], 'P-256')
            && ! str_contains(json_encode($r->data()), 'Docks are in'));

        // Secure chat: just "open the app", even if a sender's device locked it for the phone.
        $this->say($this->shiya, $secure, 'pin 1234', [self::SHIYA_LAPTOP, self::DOVID_PUSH]);
        Http::assertSent(fn (Request $r) => str_contains($r->url(), 'messages:send')
            && ($r['message']['notification']['title'] ?? null) === '🔒 Secure message from Shiya'
            && $r['message']['notification']['body'] === 'Open the app to read it.');
        Http::assertNotSent(fn (Request $r) => ($r['message']['data']['type'] ?? null) === 'e2e-chat'
            && ($r['message']['data']['url'] ?? null) === "/chat/{$secure->id}");
    }

    public function test_a_new_notification_key_for_the_same_phone_replaces_the_old_one()
    {
        $this->key($this->dovid, self::DOVID_PUSH, ['kind' => 'push', 'push_token' => 'tok-1']);
        $this->key($this->dovid, self::DOVID_NEW, ['kind' => 'push', 'push_token' => 'tok-1']);

        $this->assertSame([self::DOVID_NEW], \App\Models\ChatDeviceKey::where('kind', 'push')->pluck('device_id')->all());
        $this->actingAs($this->dovid)->postJson('/chat-keys', [
            'device_id' => self::DOVID_PHONE, 'kind' => 'push',
            'public_key' => json_encode(['kty' => 'EC', 'crv' => 'P-256', 'x' => 'a', 'y' => 'b']),
        ])->assertStatus(422);
    }

    public function test_a_device_key_belongs_to_one_account()
    {
        $this->key($this->shiya, self::SHIYA_LAPTOP);

        // Another account signed in on the same browser gets its own key, never this one.
        $this->actingAs($this->dovid)->postJson('/chat-keys', [
            'device_id' => self::SHIYA_LAPTOP,
            'public_key' => json_encode(['kty' => 'EC', 'crv' => 'P-256', 'x' => 'a', 'y' => 'b']),
        ])->assertStatus(422);
        $this->assertSame(1, \App\Models\ChatDeviceKey::where('device_id', self::SHIYA_LAPTOP)->count());

        // A key that was shared (from before) is retired: listed for reading old messages,
        // but nothing new is locked for it and it can't be registered again.
        \App\Models\ChatDeviceKey::where('device_id', self::SHIYA_LAPTOP)->update(['kind' => 'retired']);
        $c = $this->dm();
        $this->actingAs($this->dovid)->getJson("/chat/{$c->id}/keys")->assertJsonFragment(['id' => self::SHIYA_LAPTOP, 'kind' => 'retired']);
        $this->actingAs($this->shiya)->postJson('/chat-keys', [
            'device_id' => self::SHIYA_LAPTOP,
            'public_key' => json_encode(['kty' => 'EC', 'crv' => 'P-256', 'x' => 'a', 'y' => 'b']),
        ])->assertStatus(422);
    }

    public function test_a_device_can_check_which_keys_are_its_accounts()
    {
        $this->key($this->shiya, self::SHIYA_LAPTOP);
        $this->key($this->dovid, self::DOVID_PHONE);
        \App\Models\ChatDeviceKey::where('device_id', self::SHIYA_LAPTOP)->update(['kind' => 'retired']);
        $this->key($this->shiya, self::ZEV_PHONE);

        $this->actingAs($this->shiya)->getJson('/chat-keys')
            ->assertJsonCount(2, 'keys')
            ->assertJsonFragment(['id' => self::SHIYA_LAPTOP, 'kind' => 'retired'])
            ->assertJsonFragment(['id' => self::ZEV_PHONE, 'kind' => 'device'])
            ->assertJsonMissing(['id' => self::DOVID_PHONE]);
    }
}
