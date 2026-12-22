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
}
