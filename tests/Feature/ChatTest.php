<?php

namespace Tests\Feature;

use App\Events\ChatMessageSent;
use App\Events\ChatRead;
use App\Models\Conversation;
use App\Models\Message;
use App\Models\PushDevice;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class ChatTest extends TestCase
{
    use RefreshDatabase;

    private User $shiya;

    private User $dovid;

    private string $keyFile;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        $this->withoutDefer(); // phone pushes run right away in tests
        Http::preventStrayRequests();

        $this->shiya = User::factory()->create(['name' => 'Shiya']);
        $this->dovid = User::factory()->create(['name' => 'Dovid']);
    }

    protected function tearDown(): void
    {
        if (isset($this->keyFile)) {
            @unlink($this->keyFile);
        }

        parent::tearDown();
    }

    private function send(User $from, int $conversationId, string $body, ?string $clientId = null)
    {
        return $this->actingAs($from)->postJson("/chat/{$conversationId}/messages", array_filter(['cipher' => self::enc($body), 'client_id' => $clientId]));
    }

    /** What a device sends (every chat is end-to-end encrypted): stands in for the real thing. */
    public static function enc(string $text, array $devices = ['dev-a', 'dev-b']): array
    {
        return [
            'v' => 1, 'from' => $devices[0], 'iv' => 'aXY=', 'ct' => base64_encode($text),
            'keys' => collect($devices)->mapWithKeys(fn ($d) => [$d => ['iv' => 'aXY=', 'k' => 'a2V5']])->all(),
        ];
    }

    private function team(): Conversation
    {
        $this->actingAs($this->shiya)->get('/chat')->assertOk();

        return Conversation::where('type', 'team')->sole();
    }

    private function withPhones(): void
    {
        $key = openssl_pkey_new(['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA]);
        openssl_pkey_export($key, $pem);
        $this->keyFile = tempnam(sys_get_temp_dir(), 'fcm');
        file_put_contents($this->keyFile, json_encode([
            'type' => 'service_account', 'project_id' => 'remmo-inventory',
            'client_email' => 'push@remmo-inventory.iam.gserviceaccount.com',
            'private_key' => $pem, 'token_uri' => 'https://oauth2.googleapis.com/token',
        ]));
        config(['inventory.push.credentials' => $this->keyFile]);
        Http::fake([
            'oauth2.googleapis.com/token' => Http::response(['access_token' => 'ya29.test', 'expires_in' => 3599]),
            'fcm.googleapis.com/*' => Http::response(['name' => 'projects/remmo-inventory/messages/1']),
        ]);
        PushDevice::create(['user_id' => $this->dovid->id, 'token' => 'dovid-phone-aaaaaaaaaaaaaaaa', 'name' => 'SM-S711U', 'last_seen_at' => now()]);
    }

    public function test_everyone_is_in_the_team_chat_and_messages_arrive_live_and_unread()
    {
        Event::fake([ChatMessageSent::class]);
        $team = $this->team();

        $this->send($this->shiya, $team->id, 'Stocktake at 9')->assertCreated()
            // The server only ever has the encrypted form.
            ->assertJsonPath('message.body', '')
            ->assertJsonPath('message.kind', 'text')
            ->assertJsonPath('message.cipher.ct', base64_encode('Stocktake at 9'))
            ->assertJsonPath('message.user_name', 'Shiya');

        // The live copy says what it is (a normal message), like the one loaded later.
        Event::assertDispatched(ChatMessageSent::class, fn (ChatMessageSent $e) => $e->broadcastWith()['message']['kind'] === 'text');
        Event::assertDispatched(ChatMessageSent::class, fn (ChatMessageSent $e) => collect($e->broadcastOn())->map->name->sort()->values()->all()
            === collect(["private-chat.user.{$this->shiya->id}", "private-chat.user.{$this->dovid->id}"])->sort()->values()->all());

        // Dovid has it unread (badge), Shiya doesn't (her own).
        $this->actingAs($this->dovid)->get('/dashboard')->assertInertia(fn ($page) => $page->where('chatUnread', 1));
        $this->actingAs($this->shiya)->get('/dashboard')->assertInertia(fn ($page) => $page->where('chatUnread', 0));

        $this->actingAs($this->dovid)->get("/chat/{$team->id}")->assertOk()->assertInertia(fn ($page) => $page
            ->component('chat/index')
            ->where('open.title', 'Team chat')
            ->where('open.messages.0.cipher.ct', base64_encode('Stocktake at 9'))
            ->where('conversations.0.type', 'team')
            ->where('conversations.0.unread', 1));

        $this->actingAs($this->dovid)->postJson("/chat/{$team->id}/read", ['viewing' => true])
            ->assertJsonPath('unread', 0);
        $this->actingAs($this->dovid)->get('/dashboard')->assertInertia(fn ($page) => $page->where('chatUnread', 0));
    }

    public function test_direct_chats_are_private_to_the_two_people()
    {
        $this->actingAs($this->shiya)->get("/chat/with/{$this->dovid->id}")->assertRedirect();
        $dm = Conversation::where('type', 'direct')->sole();
        // The same chat again, not a second one (either way round).
        $this->actingAs($this->dovid)->get("/chat/with/{$this->shiya->id}")->assertRedirect("/chat/{$dm->id}");

        $this->send($this->shiya, $dm->id, 'Can you check the Dell docks?')->assertCreated();
        $this->actingAs($this->dovid)->get("/chat/{$dm->id}")->assertInertia(fn ($page) => $page
            ->where('open.title', 'Shiya')->where('open.type', 'direct'));

        $outsider = User::factory()->create();
        $this->actingAs($outsider)->get("/chat/{$dm->id}")->assertForbidden();
        $this->send($outsider, $dm->id, 'hi')->assertForbidden();
        $this->actingAs($outsider)->getJson("/chat/{$dm->id}/messages")->assertForbidden();
        $this->actingAs($this->shiya)->get("/chat/with/{$this->shiya->id}")->assertStatus(422);
    }

    public function test_a_retried_message_is_saved_once()
    {
        $team = $this->team();
        $id = '0b7e6c2a-1f3d-4c5e-8a9b-1c2d3e4f5a6b';

        $first = $this->send($this->shiya, $team->id, 'Hello', $id)->json('message.id');
        $again = $this->send($this->shiya, $team->id, 'Hello', $id)->json('message.id');

        $this->assertSame($first, $again);
        $this->assertSame(1, Message::count());
    }

    public function test_older_and_newer_messages_and_who_has_read()
    {
        Event::fake([ChatRead::class]);
        $team = $this->team();
        $ids = collect(range(1, 55))->map(fn ($n) => $this->send($this->shiya, $team->id, "m{$n}")->json('message.id'));

        $this->actingAs($this->dovid)->get("/chat/{$team->id}")->assertInertia(fn ($page) => $page
            ->has('open.messages', 50)->where('open.has_more', true)->where('open.messages.0.cipher.ct', base64_encode('m6')));

        $this->actingAs($this->dovid)->getJson("/chat/{$team->id}/messages?before={$ids[5]}")
            ->assertJsonCount(5, 'messages')->assertJsonPath('has_more', false)->assertJsonPath('messages.0.cipher.ct', base64_encode('m1'));
        $this->actingAs($this->dovid)->getJson("/chat/{$team->id}/messages?after={$ids[53]}")
            ->assertJsonCount(1, 'messages')->assertJsonPath('messages.0.cipher.ct', base64_encode('m55'));

        $this->actingAs($this->dovid)->postJson("/chat/{$team->id}/read")->assertOk();
        Event::assertDispatched(ChatRead::class, fn (ChatRead $e) => $e->userId === $this->dovid->id && $e->lastReadMessageId === $ids[54]);
        $this->actingAs($this->shiya)->getJson("/chat/{$team->id}/messages?after={$ids[54]}")
            ->assertJsonPath("reads.{$this->dovid->id}", $ids[54]);
    }

    public function test_direct_messages_push_to_the_phone_unless_the_chat_is_open_and_team_chat_only_if_chosen()
    {
        $this->withPhones();
        $this->actingAs($this->shiya)->get("/chat/with/{$this->dovid->id}");
        $dm = Conversation::where('type', 'direct')->sole();
        $team = $this->team();

        $this->send($this->shiya, $dm->id, 'Docks are in')->assertCreated();
        Http::assertSent(fn (Request $r) => str_contains($r->url(), 'messages:send')
            && $r['message']['notification']['title'] === 'Shiya'
            // No notification key on that phone (older app): no text, just a nudge.
            && $r['message']['notification']['body'] === 'New message. Open the app to read it.'
            && $r['message']['data']['url'] === "/chat/{$dm->id}");

        // Dovid has the chat open: no push.
        $this->actingAs($this->dovid)->postJson("/chat/{$dm->id}/read", ['viewing' => true]);
        $this->send($this->shiya, $dm->id, 'Thanks')->assertCreated();
        // Team chat: off until Dovid turns it on.
        $this->send($this->shiya, $team->id, 'Morning all')->assertCreated();
        Http::assertSentCount(2); // Google sign-in + the one push

        $this->dovid->forceFill(['push_alerts' => ['chat_direct', 'chat_team']])->save();
        $this->send($this->shiya, $team->id, 'Lunch at 1')->assertCreated();
        Http::assertSent(fn (Request $r) => str_contains($r->url(), 'messages:send')
            && $r['message']['notification']['title'] === 'Shiya · Team chat');
    }

    public function test_chat_notifications_are_phone_only_and_last_seen_is_kept()
    {
        $this->actingAs($this->dovid)
            ->put('/settings/notifications', ['email' => ['chat_direct'], 'push' => []])
            ->assertSessionHasErrors('email.0');
        $this->actingAs($this->dovid)
            ->put('/settings/notifications', ['email' => [], 'push' => ['chat_team']])
            ->assertRedirect();

        $this->assertNull($this->shiya->fresh()->last_seen_at);
        $this->actingAs($this->shiya)->get('/dashboard');
        $this->assertNotNull($this->shiya->fresh()->last_seen_at);

        $this->actingAs($this->dovid)->get('/chat')->assertInertia(fn ($page) => $page
            ->where('people.0.name', 'Shiya')
            ->whereNot('people.0.last_seen_at', null));
    }
}
