<?php

namespace Tests\Feature;

use App\Models\Conversation;
use App\Models\Message;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ChatGamesTest extends TestCase
{
    use RefreshDatabase;

    private User $shiya;

    private User $dovid;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        $this->withoutDefer();
        $this->shiya = User::factory()->create(['name' => 'Shiya']);
        $this->dovid = User::factory()->create(['name' => 'Dovid']);
    }

    private function dm(): Conversation
    {
        $this->actingAs($this->shiya)->get("/chat/with/{$this->dovid->id}");

        return Conversation::where('type', 'direct')->sole();
    }

    private function move(User $u, Conversation $c, int $id, int $at)
    {
        return $this->actingAs($u)->postJson("/chat/{$c->id}/games/{$id}", ['at' => $at]);
    }

    public function test_connect_4_takes_turns_and_finds_the_winner()
    {
        $c = $this->dm();
        $id = $this->actingAs($this->shiya)->postJson("/chat/{$c->id}/games", ['game' => 'connect4'])
            ->assertCreated()->assertJsonPath('message.kind', 'game')
            ->assertJsonPath('message.meta.players', [$this->shiya->id, $this->dovid->id])->json('message.id');

        // Not your turn / not in the game / bad column.
        $this->move($this->dovid, $c, $id, 0)->assertStatus(422);
        $this->move(User::factory()->create(), $c, $id, 0)->assertForbidden();
        $this->move($this->shiya, $c, $id, 9)->assertStatus(422);

        // Shiya stacks column 0, Dovid column 1: Shiya gets four in a column.
        foreach ([0, 1, 0, 1, 0, 1] as $i => $col) {
            $this->move($i % 2 ? $this->dovid : $this->shiya, $c, $id, $col)->assertOk();
        }
        $this->move($this->shiya, $c, $id, 0)->assertOk()
            ->assertJsonPath('message.meta.winner', 0)
            ->assertJsonPath('message.meta.line', [14, 21, 28, 35]);

        $this->move($this->dovid, $c, $id, 1)->assertStatus(422); // over
        $this->actingAs($this->dovid)->get('/chat')->assertInertia(fn ($page) => $page->where('conversations.1.last.body', '🎮 Connect 4'));
    }

    public function test_tic_tac_toe_draw_and_full_squares()
    {
        $c = $this->dm();
        $id = $this->actingAs($this->dovid)->postJson("/chat/{$c->id}/games", ['game' => 'tictactoe'])->json('message.id');

        $this->move($this->dovid, $c, $id, 4)->assertOk();
        $this->move($this->shiya, $c, $id, 4)->assertStatus(422); // taken

        // X O X / X O O / O X X → draw.
        foreach ([[$this->shiya, 0], [$this->dovid, 2], [$this->shiya, 6], [$this->dovid, 3], [$this->shiya, 5], [$this->dovid, 1], [$this->shiya, 7]] as [$u, $at]) {
            $this->move($u, $c, $id, $at)->assertOk();
        }
        $this->move($this->dovid, $c, $id, 8)->assertOk()->assertJsonPath('message.meta.winner', 'draw');
    }

    public function test_team_games_let_the_first_player_join_and_notes_have_none()
    {
        $this->actingAs($this->shiya)->get('/chat');
        $team = Conversation::where('type', 'team')->sole();
        $zev = User::factory()->create();
        $this->actingAs($zev)->get('/chat');

        $id = $this->actingAs($this->shiya)->postJson("/chat/{$team->id}/games", ['game' => 'tictactoe'])
            ->assertJsonPath('message.meta.players', [$this->shiya->id, null])->json('message.id');
        $this->move($this->shiya, $team, $id, 0)->assertOk();
        $this->move($this->dovid, $team, $id, 1)->assertOk()->assertJsonPath('message.meta.players', [$this->shiya->id, $this->dovid->id]);
        $this->move($zev, $team, $id, 2)->assertForbidden(); // seats taken

        $this->actingAs($this->shiya)->get('/chat/notes');
        $notes = Conversation::where('type', 'notes')->sole();
        $this->actingAs($this->shiya)->postJson("/chat/{$notes->id}/games", ['game' => 'connect4'])->assertStatus(422);
        $this->actingAs($this->shiya)->postJson("/chat/{$team->id}/games", ['game' => 'chess'])->assertStatus(422);
    }

    public function test_a_location_is_an_encrypted_message()
    {
        $c = $this->dm();
        $this->actingAs($this->shiya)->postJson("/chat/{$c->id}/messages", ['cipher' => ChatTest::enc('{"v":1,"loc":{"lat":40.7,"lng":-74}}'), 'kind' => 'location'])
            ->assertCreated()->assertJsonPath('message.kind', 'location')->assertJsonPath('message.body', '');
        $this->actingAs($this->dovid)->get('/chat')->assertInertia(fn ($page) => $page
            ->where('conversations.1.last.body', '📍 Location')->where('conversations.1.last.cipher', null));
        $this->actingAs($this->shiya)->postJson("/chat/{$c->id}/messages", ['cipher' => ChatTest::enc('x'), 'kind' => 'game'])->assertStatus(422);
        $this->assertSame(1, Message::where('kind', 'location')->count());
    }

    public function test_a_contact_card_can_be_sent_and_deleted_for_everyone()
    {
        \App\Models\Customer::create(['name' => 'Acme Plumbing', 'phone' => '555-0100', 'email' => 'office@acme.test', 'address' => '1 Main St']);
        \App\Models\Customer::create(['name' => 'Old Client', 'is_active' => false]);
        \App\Models\Customer::create(['name' => 'Beta Builders']);

        // The picker: active customers only, searchable, signed-in only.
        $this->getJson('/chat/contacts')->assertUnauthorized();
        $list = $this->actingAs($this->dovid)->getJson('/chat/contacts')->assertOk()->json('contacts');
        $this->assertSame(['Acme Plumbing', 'Beta Builders'], array_column($list, 'name'));
        $this->assertSame(['id', 'name', 'email', 'phone', 'address'], array_keys($list[0]));
        $this->assertSame(['Acme Plumbing'], array_column($this->actingAs($this->dovid)->getJson('/chat/contacts?search=0100')->json('contacts'), 'name'));

        $c = $this->dm();
        $r = $this->actingAs($this->shiya)->postJson("/chat/{$c->id}/messages", ['cipher' => ChatTest::enc('{"v":1,"contact":{"id":1,"name":"Acme Plumbing"}}'), 'kind' => 'contact'])
            ->assertCreated()->assertJsonPath('message.kind', 'contact')->assertJsonPath('message.body', '');
        $this->actingAs($this->dovid)->get('/chat')->assertInertia(fn ($page) => $page
            ->where('conversations.1.last.body', '👤 Contact')->where('conversations.1.last.cipher', null));

        // Reactions and delete for everyone work on it.
        $this->actingAs($this->dovid)->postJson("/chat/{$c->id}/messages/".$r->json('message.id').'/react', ['emoji' => '👍'])->assertOk();
        $this->actingAs($this->shiya)->deleteJson("/chat/{$c->id}/messages/".$r->json('message.id'), ['for' => 'everyone'])->assertOk();
        $this->assertNotNull(Message::find($r->json('message.id'))->deleted_at);
    }

    private function likely(User $u, Conversation $c, int $id, string $action, ?int $choice = null)
    {
        return $this->actingAs($u)->postJson("/chat/{$c->id}/games/{$id}/likely", array_filter(['action' => $action, 'choice' => $choice], fn ($v) => $v !== null));
    }

    public function test_whos_most_likely_votes_are_anonymous_and_questions_dont_repeat()
    {
        $c = $this->dm();
        $r = $this->actingAs($this->shiya)->postJson("/chat/{$c->id}/games", ['game' => 'likely', 'topics' => ['team']])->assertCreated();
        $id = $r->json('message.id');
        $this->assertStringStartsWith('Who’s most likely to ', $r->json('message.meta.question'));
        $this->assertEqualsCanonicalizing([$this->shiya->id, $this->dovid->id], $r->json('message.meta.candidates'));

        // Before the results: only the one who started it can move on.
        $this->likely($this->dovid, $c, $id, 'next')->assertStatus(422);
        $skipped = $this->likely($this->shiya, $c, $id, 'next')->assertOk()->assertJsonPath('message.meta.round', 2);
        $this->assertNotSame($r->json('message.meta.question'), $skipped->json('message.meta.question'));

        // Vote for yourself is fine; nobody else learns who you picked, and no totals yet.
        $v = $this->likely($this->shiya, $c, $id, 'vote', $this->shiya->id)->assertOk();
        $this->assertSame([$this->shiya->id], $v->json('message.meta.voted'));
        $this->assertSame([], $v->json('message.meta.counts'));
        $this->assertArrayNotHasKey('votes', $v->json('message.meta'));
        $this->likely($this->shiya, $c, $id, 'vote', 999)->assertStatus(422); // not in the chat
        $this->likely(User::factory()->create(), $c, $id, 'vote', $this->shiya->id)->assertForbidden();

        // Everyone voted: totals show, still without who voted for whom.
        $done = $this->likely($this->dovid, $c, $id, 'vote', $this->shiya->id)->assertOk();
        $this->assertTrue($done->json('message.meta.revealed'));
        $this->assertSame([(string) $this->shiya->id => 2], $done->json('message.meta.counts'));
        $this->assertStringNotContainsString('"votes"', json_encode(Message::find($id)->present()));
        $this->likely($this->dovid, $c, $id, 'vote', $this->dovid->id)->assertStatus(422); // in already

        // The team topic has 5 questions: 5 rounds, no repeats.
        $seen = [$r->json('message.meta.question'), $done->json('message.meta.question')];
        for ($i = 0; $i < 3; $i++) {
            $seen[] = $this->likely($this->dovid, $c, $id, 'next')->json('message.meta.question');
            $this->likely($this->shiya, $c, $id, 'vote', $this->dovid->id);
            $this->likely($this->shiya, $c, $id, 'reveal')->assertOk();
        }
        $this->assertCount(5, array_unique($seen));

        $this->likely($this->shiya, $c, $id, 'end')->assertOk()->assertJsonPath('message.meta.ended', true);
        $this->likely($this->dovid, $c, $id, 'next')->assertStatus(422);
        $this->actingAs($this->shiya)->postJson("/chat/{$c->id}/games/{$id}", ['at' => 0])->assertNotFound(); // not a board game

        // A new game in this chat: those 5 were all asked, so it starts over.
        $this->actingAs($this->shiya)->postJson("/chat/{$c->id}/games", ['game' => 'likely', 'topics' => ['team']])->assertCreated();
        $this->actingAs($this->shiya)->postJson("/chat/{$c->id}/games", ['game' => 'likely', 'topics' => ['nope']])->assertStatus(422);
    }
}
