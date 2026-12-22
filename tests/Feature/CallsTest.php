<?php

namespace Tests\Feature;

use App\Events\CallEvent;
use App\Models\Call;
use App\Models\Conversation;
use App\Models\Message;
use App\Models\PushDevice;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class CallsTest extends TestCase
{
    use RefreshDatabase;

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

    private function dm(?User $a = null, ?User $b = null): Conversation
    {
        $a ??= $this->shiya;
        $b ??= $this->dovid;
        $this->actingAs($a)->get("/chat/with/{$b->id}");

        return Conversation::where('type', 'direct')->whereHas('members', fn ($q) => $q->whereKey($a->id))
            ->whereHas('members', fn ($q) => $q->whereKey($b->id))->sole();
    }

    private function ring(User $from, Conversation $c, string $media = 'audio', string $device = 'shiya-laptop')
    {
        return $this->actingAs($from)->postJson("/chat/{$c->id}/call", [
            'media' => $media, 'device_id' => $device, 'offer' => ChatTest::enc('{"type":"offer","sdp":"v=0"}'),
        ]);
    }

    private function answer(User $u, Call $call, string $device = 'dovid-phone')
    {
        return $this->actingAs($u)->postJson("/calls/{$call->id}/answer", [
            'device_id' => $device, 'answer' => ChatTest::enc('{"type":"answer","sdp":"v=0"}'),
        ]);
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
        PushDevice::create(['user_id' => $this->dovid->id, 'token' => 'dovid-phone-dddddddddddddddd', 'name' => 'Phone', 'last_seen_at' => now()]);
    }

    public function test_a_call_rings_the_other_person_with_the_encrypted_offer()
    {
        Event::fake([CallEvent::class]);
        $c = $this->dm();

        $id = $this->ring($this->shiya, $c, 'video')->assertCreated()
            ->assertJsonPath('call.status', 'ringing')->assertJsonPath('call.media', 'video')
            ->assertJsonMissingPath('call.offer')
            ->json('call.id');

        // The live note is small (the live connection takes ~10 KB a message); the offer is fetched.
        Event::assertDispatched(CallEvent::class, fn (CallEvent $e) => $e->name === 'incoming'
            && $e->userIds === [$this->dovid->id]
            && $e->payload['call']['id'] === $id
            && ! isset($e->payload['call']['offer']));
        $this->actingAs($this->dovid)->getJson("/calls/{$id}")->assertJsonPath('call.offer.ct', base64_encode('{"type":"offer","sdp":"v=0"}'));
        $this->actingAs($this->shiya)->getJson("/calls/{$id}")->assertJsonMissingPath('call.offer');

        // Opening the app from the ringing notification: the call (and how to answer it) is there.
        $this->actingAs($this->dovid)->getJson('/calls/current')->assertJsonPath('call.id', $id)
            ->assertJsonPath('call.caller.name', 'Shiya')->assertJsonPath('call.offer.v', 1);
        $this->actingAs($this->shiya)->getJson('/calls/current')->assertJsonPath('call', null);
        $this->actingAs(User::factory()->create())->getJson("/calls/{$id}")->assertForbidden();
    }

    public function test_only_two_person_chats_with_an_encrypted_offer()
    {
        $this->actingAs($this->shiya)->get('/chat');
        $team = Conversation::where('type', 'team')->sole();
        $this->ring($this->shiya, $team)->assertStatus(422);

        $c = $this->dm();
        $this->actingAs(User::factory()->create())->postJson("/chat/{$c->id}/call", [
            'media' => 'audio', 'device_id' => 'x', 'offer' => ChatTest::enc('x'),
        ])->assertForbidden();
        $this->actingAs($this->shiya)->postJson("/chat/{$c->id}/call", [
            'media' => 'audio', 'device_id' => 'x', 'offer' => ['sdp' => 'v=0 readable'],
        ])->assertStatus(422)->assertJsonValidationErrors('cipher');

        // Secure chats can call too.
        $this->actingAs($this->shiya)->get("/chat/secure/{$this->dovid->id}");
        $this->ring($this->shiya, Conversation::where('type', 'secure')->sole())->assertCreated();
    }

    public function test_answered_once_then_hang_up_leaves_a_call_note_with_the_length()
    {
        $this->freezeSecond(); // the length is measured to the second
        $c = $this->dm();
        $call = Call::find($this->ring($this->shiya, $c)->json('call.id'));

        $this->answer($this->shiya, $call)->assertForbidden();
        $this->answer($this->dovid, $call)->assertOk()->assertJsonPath('call.status', 'active')
            ->assertJsonPath('call.answered_device', 'dovid-phone');
        // His other phone was too late.
        $this->answer($this->dovid, $call, 'dovid-tablet')->assertStatus(422)->assertJsonValidationErrors('call');
        // The caller fetches the (encrypted) answer; nobody else gets it.
        $this->actingAs($this->shiya)->getJson("/calls/{$call->id}")->assertJsonPath('call.answer.ct', base64_encode('{"type":"answer","sdp":"v=0"}'));
        $this->actingAs($this->dovid)->getJson("/calls/{$call->id}")->assertJsonMissingPath('call.answer');

        $this->travel(252)->seconds();
        $this->actingAs($this->dovid)->postJson("/calls/{$call->id}/end")->assertJsonPath('call.status', 'ended');

        $note = Message::where('kind', 'call')->sole();
        $this->assertSame('Voice call · 4:12', $note->body);
        $this->assertSame(['call_id' => $call->id, 'media' => 'audio', 'outcome' => 'ended', 'seconds' => 252], $note->meta);
        $this->assertSame($this->shiya->id, $note->user_id);
        // Not unread for either of them.
        $this->actingAs($this->dovid)->get('/dashboard')->assertInertia(fn ($page) => $page->where('chatUnread', 0));
    }

    public function test_a_call_nobody_answered_is_a_missed_call_for_them()
    {
        $c = $this->dm();
        $call = Call::find($this->ring($this->shiya, $c, 'video')->json('call.id'));

        $this->actingAs($this->shiya)->postJson("/calls/{$call->id}/end")->assertJsonPath('call.status', 'missed');
        $this->assertSame('Missed video call', Message::where('kind', 'missed_call')->sole()->body);

        $this->actingAs($this->dovid)->get('/dashboard')->assertInertia(fn ($page) => $page->where('chatUnread', 1));
        $this->actingAs($this->shiya)->get('/dashboard')->assertInertia(fn ($page) => $page->where('chatUnread', 0));
        // Ended: nothing more passes between them.
        $this->actingAs($this->shiya)->postJson("/calls/{$call->id}/signal", ['device_id' => 'shiya-laptop', 'type' => 'ice', 'data' => ['candidate' => 'x']])
            ->assertStatus(410);
    }

    public function test_declined_and_busy()
    {
        $c = $this->dm();
        $call = Call::find($this->ring($this->shiya, $c)->json('call.id'));
        $this->actingAs($this->shiya)->postJson("/calls/{$call->id}/decline")->assertForbidden();
        $this->actingAs($this->dovid)->postJson("/calls/{$call->id}/decline")->assertJsonPath('call.status', 'declined');
        $this->assertSame('Declined voice call', Message::where('kind', 'call')->sole()->body);

        // Dovid is on a call with Zev: Shiya gets "busy", Dovid sees a missed call.
        $zev = User::factory()->create(['name' => 'Zev']);
        $zc = $this->dm($zev, $this->dovid);
        $this->ring($zev, $zc, 'audio', 'zev-phone')->assertCreated();
        $this->ring($this->shiya, $c)->assertCreated()->assertJsonPath('call.status', 'busy');
        $this->assertSame(1, Message::where('kind', 'missed_call')->where('conversation_id', $c->id)->count());

        // And Zev can't start a second call while his first one rings.
        $this->ring($zev, $zc, 'audio', 'zev-phone')->assertStatus(422)->assertJsonValidationErrors('call');
    }

    public function test_connection_details_go_only_between_the_two_devices()
    {
        Event::fake([CallEvent::class]);
        $c = $this->dm();
        $call = Call::find($this->ring($this->shiya, $c)->json('call.id'));
        $ice = ['candidate' => 'candidate:1 1 udp 2122260223 192.0.2.1 54321 typ host', 'sdpMid' => '0'];

        // While it rings, the caller's early candidates are kept for a phone that opens later.
        $this->actingAs($this->shiya)->postJson("/calls/{$call->id}/signal", ['device_id' => 'shiya-laptop', 'type' => 'ice', 'data' => $ice])->assertOk();
        $this->assertSame([$ice], $call->fresh()->caller_ice);
        // Usually they come in batches.
        $more = [['candidate' => 'candidate:2 1 udp 1 192.0.2.2 5000 typ srflx', 'sdpMid' => '0']];
        $this->actingAs($this->shiya)->postJson("/calls/{$call->id}/signal", ['device_id' => 'shiya-laptop', 'type' => 'ice', 'data' => ['candidates' => $more]])->assertOk();
        $this->assertSame([$ice, $more[0]], $call->fresh()->caller_ice);
        $this->actingAs($this->dovid)->getJson('/calls/current')->assertJsonPath('call.caller_ice.1.sdpMid', '0');
        Event::assertDispatched(CallEvent::class, fn (CallEvent $e) => $e->name === 'signal' && $e->userIds === [$this->dovid->id]);

        // Not from another of the caller's devices, nor from outsiders.
        $this->actingAs($this->shiya)->postJson("/calls/{$call->id}/signal", ['device_id' => 'shiya-phone', 'type' => 'ice', 'data' => $ice])->assertForbidden();
        $this->actingAs(User::factory()->create())->postJson("/calls/{$call->id}/signal", ['device_id' => 'x', 'type' => 'ice', 'data' => $ice])->assertStatus(410);

        $this->answer($this->dovid, $call)->assertOk();
        $this->assertNull($call->fresh()->caller_ice);
        // Once answered: only the phone that answered.
        $this->actingAs($this->dovid)->postJson("/calls/{$call->id}/signal", ['device_id' => 'dovid-tablet', 'type' => 'state', 'data' => ['camera' => true]])->assertForbidden();
        $this->actingAs($this->dovid)->postJson("/calls/{$call->id}/signal", ['device_id' => 'dovid-phone', 'type' => 'state', 'data' => ['camera' => true]])->assertOk();
        // A new connection offer must be encrypted too…
        $this->actingAs($this->shiya)->postJson("/calls/{$call->id}/signal", ['device_id' => 'shiya-laptop', 'type' => 'offer', 'data' => ['sdp' => 'v=0']])->assertStatus(422);

        // …and is passed by reference: the other phone fetches it, nobody else can.
        $this->actingAs($this->shiya)->postJson("/calls/{$call->id}/signal", ['device_id' => 'shiya-laptop', 'type' => 'offer', 'data' => ['cipher' => ChatTest::enc('restart')]])->assertOk();
        $ref = null;
        Event::assertDispatched(CallEvent::class, function (CallEvent $e) use (&$ref) {
            if ($e->name === 'signal' && $e->payload['type'] === 'offer') {
                $ref = $e->payload['data']['ref'];

                return ! isset($e->payload['data']['cipher']);
            }

            return false;
        });
        $this->actingAs($this->dovid)->getJson("/calls/{$call->id}/signals/{$ref}")->assertJsonPath('data.cipher.ct', base64_encode('restart'));
        $this->actingAs($this->shiya)->getJson("/calls/{$call->id}/signals/{$ref}")->assertNotFound();
    }

    public function test_calls_that_ring_out_or_go_quiet_are_closed()
    {
        $c = $this->dm();
        $ringing = Call::find($this->ring($this->shiya, $c)->json('call.id'));
        // Rang out: opening the app doesn't ring for it any more.
        $this->travel(21)->seconds();
        $this->actingAs($this->dovid)->getJson('/calls/current')->assertJsonPath('call', null);
        $this->travel(40)->seconds();
        $this->artisan('calls:cleanup')->assertSuccessful();
        $this->assertSame('missed', $ringing->fresh()->status);

        $call = Call::find($this->ring($this->shiya, $c)->json('call.id'));
        $this->answer($this->dovid, $call);
        $this->travel(90)->seconds();
        $this->actingAs($this->shiya)->postJson("/calls/{$call->id}/ping")->assertJsonPath('call.status', 'active');
        $this->travel(90)->seconds();
        $this->artisan('calls:cleanup');
        $this->assertSame('active', $call->fresh()->status); // pinged 90 s ago
        $this->travel(60)->seconds();
        $this->artisan('calls:cleanup');
        $this->assertSame('ended', $call->fresh()->status);
    }

    public function test_relay_passwords_are_made_from_the_shared_secret()
    {
        config(['inventory.calls.turn_host' => null, 'inventory.calls.turn_secret' => null]);
        $this->actingAs($this->shiya)->getJson('/calls/ice')->assertJsonCount(1, 'ice_servers');

        config(['inventory.calls.turn_host' => 'inventory.example.com', 'inventory.calls.turn_secret' => 's3cret', 'inventory.calls.turn_tls' => true]);
        $turn = $this->actingAs($this->shiya)->getJson('/calls/ice')->json('ice_servers.1');

        $this->assertContains('turn:inventory.example.com:3478?transport=udp', $turn['urls']);
        $this->assertContains('turns:inventory.example.com:5349?transport=tcp', $turn['urls']);
        [$expires, $user] = explode(':', $turn['username']);
        $this->assertSame((string) $this->shiya->id, $user);
        $this->assertEqualsWithDelta(now()->addHours(12)->timestamp, (int) $expires, 5);
        $this->assertSame(base64_encode(hash_hmac('sha1', $turn['username'], 's3cret', true)), $turn['credential']);
    }

    public function test_the_phone_rings_and_stops_and_a_missed_call_is_pushed()
    {
        $this->withPhone();
        $c = $this->dm();
        $call = Call::find($this->ring($this->shiya, $c, 'video')->json('call.id'));

        Http::assertSent(fn (Request $r) => str_contains($r->url(), 'messages:send')
            && ! isset($r['message']['notification'])
            && $r['message']['data']['type'] === 'call'
            && $r['message']['data']['call_id'] === (string) $call->id
            && $r['message']['data']['name'] === 'Shiya'
            && $r['message']['data']['media'] === 'video'
            && $r['message']['android']['ttl'] === '20s');

        $this->actingAs($this->shiya)->postJson("/calls/{$call->id}/end");
        Http::assertSent(fn (Request $r) => ($r['message']['data']['type'] ?? null) === 'call-end'
            && $r['message']['data']['call_id'] === (string) $call->id);
        Http::assertSent(fn (Request $r) => ($r['message']['notification']['title'] ?? null) === 'Missed video call'
            && $r['message']['notification']['body'] === 'Shiya called you.');
    }
}
