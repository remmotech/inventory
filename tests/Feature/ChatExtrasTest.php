<?php

namespace Tests\Feature;

use App\Events\ChatMessageUpdated;
use App\Models\ChatDeviceKey;
use App\Models\Conversation;
use App\Models\Message;
use App\Models\PushDevice;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class ChatExtrasTest extends TestCase
{
    use RefreshDatabase;

    private User $shiya;

    private User $dovid;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        $this->withoutDefer();
        Http::preventStrayRequests();
        $this->shiya = User::factory()->create(['name' => 'Shiya']);
        $this->dovid = User::factory()->create(['name' => 'Dovid']);
    }

    private function dm(): Conversation
    {
        $this->actingAs($this->shiya)->get("/chat/with/{$this->dovid->id}");

        return Conversation::where('type', 'direct')->sole();
    }

    private function secureChat(): Conversation
    {
        $this->actingAs($this->shiya)->get("/chat/secure/{$this->dovid->id}")->assertRedirect();

        return Conversation::where('type', 'secure')->sole();
    }

    /** Sends like a device: a 'body' is encrypted first (every chat is end-to-end). */
    private function say(User $u, Conversation $c, array $data)
    {
        if (isset($data['body']) && ! isset($data['cipher'])) {
            $data['cipher'] = ChatTest::enc($data['body']);
            unset($data['body']);
        }

        return $this->actingAs($u)->postJson("/chat/{$c->id}/messages", $data);
    }

    /** What a device would send: only encrypted text, per device. */
    private function cipher(): array
    {
        return ['v' => 1, 'from' => 'dev-a', 'iv' => 'aXY=', 'ct' => 'Y2lwaGVy', 'keys' => ['dev-a' => ['iv' => 'aXY=', 'k' => 'a2V5'], 'dev-b' => ['iv' => 'aXY=', 'k' => 'a2V5']]];
    }

    public function test_every_chat_refuses_readable_text()
    {
        $dm = $this->dm();
        $team = app(\App\Services\Chat\Chat::class)->team();
        $this->actingAs($this->shiya)->get('/chat/notes');
        $notes = Conversation::where('type', 'notes')->sole();

        foreach ([$dm, $team, $notes] as $c) {
            $this->actingAs($this->shiya)->postJson("/chat/{$c->id}/messages", ['body' => 'Bank code is 4421'])
                ->assertStatus(422)->assertJsonValidationErrors('cipher');
        }

        $id = $this->say($this->shiya, $dm, ['body' => 'Bank code is 4421'])->json('message.id');
        $this->assertSame('', Message::find($id)->body);
        $this->assertStringNotContainsString('4421', json_encode(DB::table('messages')->get()));

        // A broken one is refused too.
        $this->say($this->shiya, $dm, ['cipher' => ['v' => 1, 'from' => 'a', 'iv' => 'x', 'ct' => 'y', 'keys' => ['a' => ['iv' => 'x']]]])
            ->assertStatus(422);
    }

    public function test_replies_point_at_the_original()
    {
        $c = $this->dm();
        $first = $this->say($this->shiya, $c, ['body' => 'Who has the van?'])->json('message.id');

        $this->say($this->dovid, $c, ['body' => 'Me', 'reply_to_id' => $first])
            ->assertCreated()
            ->assertJsonPath('message.reply_to_id', $first)
            ->assertJsonPath('message.reply_to.id', $first)
            ->assertJsonPath('message.reply_to.user_name', 'Shiya');

        // Replying to a message from another chat isn't possible.
        $other = Conversation::where('type', 'team')->firstOr(fn () => app(\App\Services\Chat\Chat::class)->team());
        $this->say($this->dovid, $other, ['body' => 'x', 'reply_to_id' => $first])->assertJsonPath('message.reply_to_id', null);
    }

    public function test_your_own_message_can_be_edited_and_deleted_for_everyone_for_15_minutes()
    {
        Event::fake([ChatMessageUpdated::class]);
        $c = $this->dm();
        $id = $this->say($this->shiya, $c, ['body' => 'Meet at 3'])->json('message.id');

        $this->actingAs($this->shiya)->patchJson("/chat/{$c->id}/messages/{$id}", ['cipher' => ChatTest::enc('Meet at 4')])
            ->assertOk()->assertJsonPath('message.cipher.ct', base64_encode('Meet at 4'))->assertJsonPath('message.edited', true);
        Event::assertDispatched(ChatMessageUpdated::class);

        // Not someone else's.
        $this->actingAs($this->dovid)->patchJson("/chat/{$c->id}/messages/{$id}", ['cipher' => ChatTest::enc('hacked')])->assertForbidden();
        $this->actingAs($this->dovid)->deleteJson("/chat/{$c->id}/messages/{$id}", ['for' => 'everyone'])->assertStatus(422);

        // After 15 minutes: no more.
        $this->travel(16)->minutes();
        $this->actingAs($this->shiya)->patchJson("/chat/{$c->id}/messages/{$id}", ['cipher' => ChatTest::enc('late')])->assertStatus(422);
        $this->actingAs($this->shiya)->deleteJson("/chat/{$c->id}/messages/{$id}", ['for' => 'everyone'])->assertStatus(422);
        $this->travelBack();

        $fresh = $this->say($this->shiya, $c, ['body' => 'oops wrong chat'])->json('message.id');
        $this->actingAs($this->shiya)->deleteJson("/chat/{$c->id}/messages/{$fresh}", ['for' => 'everyone'])
            ->assertOk()->assertJsonPath('message.deleted', true)->assertJsonPath('message.body', '');
        $this->assertSame('', Message::find($fresh)->body);
    }

    public function test_delete_for_me_hides_it_only_for_me()
    {
        $c = $this->dm();
        $id = $this->say($this->shiya, $c, ['body' => 'Hi'])->json('message.id');

        $this->actingAs($this->dovid)->deleteJson("/chat/{$c->id}/messages/{$id}", ['for' => 'me'])->assertOk();

        $this->actingAs($this->dovid)->get("/chat/{$c->id}")->assertInertia(fn ($page) => $page->has('open.messages', 0));
        $this->actingAs($this->shiya)->get("/chat/{$c->id}")->assertInertia(fn ($page) => $page->has('open.messages', 1));
    }

    public function test_one_reaction_each_and_the_same_one_again_takes_it_off()
    {
        $c = $this->dm();
        $id = $this->say($this->shiya, $c, ['body' => 'Done!'])->json('message.id');

        $this->actingAs($this->dovid)->postJson("/chat/{$c->id}/messages/{$id}/react", ['emoji' => '👍'])
            ->assertJsonPath('message.reactions.0.emoji', '👍')
            ->assertJsonPath('message.reactions.0.users', [$this->dovid->id]);
        $this->actingAs($this->dovid)->postJson("/chat/{$c->id}/messages/{$id}/react", ['emoji' => '❤️'])
            ->assertJsonCount(1, 'message.reactions')->assertJsonPath('message.reactions.0.emoji', '❤️');
        $this->actingAs($this->dovid)->postJson("/chat/{$c->id}/messages/{$id}/react", ['emoji' => '❤️'])
            ->assertJsonCount(0, 'message.reactions');
        $this->actingAs($this->dovid)->postJson("/chat/{$c->id}/messages/{$id}/react", ['emoji' => '💩'])->assertStatus(422);
    }

    public function test_secure_chats_hold_only_encrypted_text_and_disappear_after_an_hour_by_default()
    {
        $c = $this->secureChat();
        $this->assertSame(3600, $c->ttl_seconds);
        // Its own chat, separate from the normal direct one.
        $this->assertNotSame($c->id, $this->dm()->id);

        $this->actingAs($this->shiya)->postJson("/chat/{$c->id}/messages", ['body' => 'plain text'])
            ->assertStatus(422)->assertJsonValidationErrors('cipher');

        $r = $this->say($this->shiya, $c, ['cipher' => $this->cipher(), 'body' => 'ignored'])->assertCreated();
        $r->assertJsonPath('message.body', '')->assertJsonPath('message.cipher.ct', 'Y2lwaGVy');
        $this->assertNotNull($r->json('message.expires_at'));

        // Gone after an hour: not listed, and removed by the minute job.
        $this->travel(61)->minutes();
        $this->actingAs($this->dovid)->get("/chat/{$c->id}")->assertInertia(fn ($page) => $page->has('open.messages', 0));
        $this->artisan('chat:expire')->assertSuccessful();
        $this->assertSame(0, Message::count());
    }

    public function test_either_person_can_change_the_timer_up_to_an_hour()
    {
        $c = $this->secureChat();

        $this->actingAs($this->dovid)->postJson("/chat/{$c->id}/timer", ['seconds' => 300])->assertOk();
        $this->assertSame(300, $c->fresh()->ttl_seconds);
        $this->assertSame('Dovid set messages to disappear after 5 minutes.', Message::where('kind', 'timer')->sole()->body);

        $this->actingAs($this->dovid)->postJson("/chat/{$c->id}/timer", ['seconds' => 7200])->assertStatus(422);
        $this->actingAs($this->dovid)->postJson("/chat/{$this->dm()->id}/timer", ['seconds' => 300])->assertStatus(422);

        $expires = $this->say($this->shiya, $c, ['cipher' => $this->cipher()])->json('message.expires_at');
        $this->assertEqualsWithDelta(now()->addMinutes(5)->timestamp, strtotime($expires), 5);
    }

    public function test_device_keys_only_public_and_only_for_the_chats_members()
    {
        $c = $this->secureChat();
        $public = json_encode(['kty' => 'EC', 'crv' => 'P-256', 'x' => 'abc', 'y' => 'def']);
        $private = json_encode(['kty' => 'EC', 'crv' => 'P-256', 'x' => 'abc', 'y' => 'def', 'd' => 'secret']);
        $device = '4a1c2b3d-0000-4000-8000-000000000001';

        $this->actingAs($this->shiya)->postJson('/chat-keys', ['device_id' => $device, 'public_key' => $private])->assertStatus(422);
        $this->actingAs($this->shiya)->postJson('/chat-keys', ['device_id' => $device, 'public_key' => $public])->assertOk();
        $this->assertSame(1, ChatDeviceKey::count());

        $this->actingAs($this->dovid)->getJson("/chat/{$c->id}/keys")
            ->assertOk()->assertJsonPath('keys.0.id', $device)->assertJsonPath('keys.0.user_id', $this->shiya->id);
        $this->actingAs(User::factory()->create())->getJson("/chat/{$c->id}/keys")->assertForbidden();
    }

    public function test_secure_pushes_never_carry_the_text()
    {
        $key = openssl_pkey_new(['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA]);
        openssl_pkey_export($key, $pem);
        $file = tempnam(sys_get_temp_dir(), 'fcm');
        file_put_contents($file, json_encode(['type' => 'service_account', 'project_id' => 'p', 'client_email' => 'a@p.iam.gserviceaccount.com', 'private_key' => $pem, 'token_uri' => 'https://oauth2.googleapis.com/token']));
        config(['inventory.push.credentials' => $file]);
        Http::fake([
            'oauth2.googleapis.com/token' => Http::response(['access_token' => 't', 'expires_in' => 3599]),
            'fcm.googleapis.com/*' => Http::response(['name' => 'x']),
        ]);
        PushDevice::create(['user_id' => $this->dovid->id, 'token' => 'dovid-phone-bbbbbbbbbbbbbbbb', 'name' => 'Phone', 'last_seen_at' => now()]);

        $c = $this->secureChat();
        $this->say($this->shiya, $c, ['cipher' => $this->cipher()])->assertCreated();

        Http::assertSent(fn (Request $r) => str_contains($r->url(), 'messages:send')
            && $r['message']['notification']['title'] === '🔒 Secure message from Shiya'
            && $r['message']['notification']['body'] === 'Open the app to read it.');
        @unlink($file);
    }

    public function test_my_notes_is_a_chat_with_just_me()
    {
        $this->actingAs($this->shiya)->get('/chat/notes')->assertRedirect();
        $notes = Conversation::where('type', 'notes')->sole();
        // The same one again.
        $this->actingAs($this->shiya)->get('/chat/notes')->assertRedirect("/chat/{$notes->id}");
        $this->assertSame([$this->shiya->id], $notes->members()->pluck('users.id')->all());

        $this->say($this->shiya, $notes, ['body' => 'Serial of the new router: X123'])->assertCreated();
        $this->actingAs($this->shiya)->get("/chat/{$notes->id}")->assertInertia(fn ($page) => $page
            ->where('open.title', 'My notes')
            ->where('open.type', 'notes')
            ->where('open.messages.0.cipher.ct', base64_encode('Serial of the new router: X123')));

        // Nobody else sees it, and it never counts as unread.
        $this->actingAs($this->dovid)->get("/chat/{$notes->id}")->assertForbidden();
        $this->actingAs($this->shiya)->get('/dashboard')->assertInertia(fn ($page) => $page->where('chatUnread', 0));
        // Dovid's notes are his own.
        $this->actingAs($this->dovid)->get('/chat/notes');
        $this->assertSame(2, Conversation::where('type', 'notes')->count());
    }

    public function test_delete_chat_for_me_only()
    {
        $c = $this->dm();
        $this->say($this->shiya, $c, ['body' => 'old one']);
        $this->say($this->dovid, $c, ['body' => 'old two']);

        $this->actingAs($this->dovid)->post("/chat/{$c->id}/clear")->assertRedirect('/chat');

        // Gone for Dovid (and out of his list), still there for Shiya.
        $this->actingAs($this->dovid)->get('/chat')->assertInertia(fn ($page) => $page->has('conversations', 1)); // team chat only
        $this->actingAs($this->dovid)->get("/chat/{$c->id}")->assertInertia(fn ($page) => $page->has('open.messages', 0));
        $this->actingAs($this->shiya)->get("/chat/{$c->id}")->assertInertia(fn ($page) => $page->has('open.messages', 2));

        // Someone writes again: it's back, with only the new message.
        $this->say($this->shiya, $c, ['body' => 'new']);
        $this->actingAs($this->dovid)->get('/chat')->assertInertia(fn ($page) => $page->has('conversations', 2));
        $this->actingAs($this->dovid)->get("/chat/{$c->id}")->assertInertia(fn ($page) => $page->has('open.messages', 1));
        $this->actingAs($this->dovid)->get('/dashboard')->assertInertia(fn ($page) => $page->where('chatUnread', 1));

        // Not someone else's chat.
        $this->actingAs(User::factory()->create())->post("/chat/{$c->id}/clear")->assertForbidden();
    }

    public function test_the_calls_tab_lists_my_calls()
    {
        $c = $this->dm();
        $call = \App\Models\Call::create([
            'conversation_id' => $c->id, 'caller_id' => $this->shiya->id, 'callee_id' => $this->dovid->id,
            'media' => 'video', 'status' => 'missed', 'caller_device' => 'x', 'ended_at' => now(),
        ]);

        $this->actingAs($this->dovid)->get('/chat')->assertInertia(fn ($page) => $page
            ->where('calls.0.id', $call->id)->where('calls.0.outgoing', false)->where('calls.0.outcome', 'missed')
            ->where('calls.0.other.name', $this->shiya->name)->where('calls.0.media', 'video'));
        $this->actingAs($this->shiya)->get('/chat')->assertInertia(fn ($page) => $page->where('calls.0.outgoing', true));
        $this->actingAs(User::factory()->create())->get('/chat')->assertInertia(fn ($page) => $page->has('calls', 0));
    }
}
