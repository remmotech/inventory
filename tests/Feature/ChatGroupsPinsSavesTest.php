<?php

namespace Tests\Feature;

use App\Models\Conversation;
use App\Models\Message;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ChatGroupsPinsSavesTest extends TestCase
{
    use RefreshDatabase;

    public function test_groups_pins_and_saved_messages()
    {
        $this->withoutVite();
        [$a, $b, $c, $outsider] = User::factory()->count(4)->create();

        $this->actingAs($a)->post('/chat/groups', ['title' => 'Field techs', 'members' => [$b->id]])->assertRedirect();
        $g = Conversation::where('type', 'group')->sole();
        $this->assertSame('Field techs', $g->title);
        $this->assertEqualsCanonicalizing([$a->id, $b->id], $g->members()->pluck('users.id')->all());
        $this->actingAs($outsider)->get("/chat/{$g->id}")->assertForbidden();

        $this->actingAs($a)->get("/chat/{$g->id}")->assertInertia(fn ($p) => $p->where('open.title', 'Field techs')->where('open.type', 'group')->where('open.other', null));

        // Added later: messages from now on (the history can be shared).
        $m = $g->messages()->create(['user_id' => $a->id, 'kind' => 'text', 'body' => 'Van keys are in the office']);
        $this->actingAs($b)->post("/chat/{$g->id}/members", ['members' => [$c->id]])->assertRedirect();
        $this->assertNotNull(\DB::table('conversation_user')->where('conversation_id', $g->id)->where('user_id', $c->id)->value('history_from_id'));

        // Pins: anyone in the chat; at most 3.
        $this->actingAs($b)->postJson("/chat/{$g->id}/messages/{$m->id}/pin", ['on' => true])->assertOk()->assertJsonPath('pinned', [$m->id]);
        $more = collect(range(1, 3))->map(fn ($i) => $g->messages()->create(['user_id' => $a->id, 'kind' => 'text', 'body' => "m{$i}"]));
        foreach ($more as $x) {
            $this->travel(1)->seconds();
            $this->actingAs($a)->postJson("/chat/{$g->id}/messages/{$x->id}/pin", ['on' => true])->assertOk();
        }
        $this->assertNull($m->fresh()->pinned_at); // the oldest dropped off
        $this->assertSame(3, Message::whereNotNull('pinned_at')->count());
        $this->actingAs($outsider)->postJson("/chat/{$g->id}/messages/{$m->id}/pin", ['on' => true])->assertForbidden();

        // Saved: mine only.
        $this->actingAs($b)->postJson("/chat/{$g->id}/messages/{$m->id}/save", ['on' => true])->assertOk();
        $this->actingAs($b)->get('/chat/saved')->assertInertia(fn ($p) => $p->component('chat/saved')->has('items', 1)->where('items.0.chat.title', 'Field techs'));
        $this->actingAs($a)->get('/chat/saved')->assertInertia(fn ($p) => $p->has('items', 0));
        $this->actingAs($b)->get("/chat/{$g->id}")->assertInertia(fn ($p) => $p->where('open.saved', [$m->id]));

        // Rename and leave.
        $this->actingAs($c)->patch("/chat/{$g->id}/title", ['title' => 'Techs'])->assertRedirect();
        $this->assertSame('Techs', $g->fresh()->title);
        $this->actingAs($b)->post("/chat/{$g->id}/leave")->assertRedirect('/chat');
        $this->actingAs($b)->get("/chat/{$g->id}")->assertForbidden();
    }
}
