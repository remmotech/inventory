<?php

namespace Tests\Feature;

use App\Models\Conversation;
use App\Models\Item;
use App\Models\Message;
use App\Models\Point;
use App\Models\Reward;
use App\Models\User;
use App\Services\Points;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

class ChatTasksTest extends TestCase
{
    use RefreshDatabase;

    private User $shiya;

    private User $dovid;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        $this->withoutDefer();
        Carbon::setTestNow('2026-06-10 10:00:00');
        // These tests were written with these amounts (admins can change them).
        \App\Models\Setting::put('points_values', ['task_done' => 10, 'task_on_time' => 5, 'streak' => 25, 'item_detail' => 2]);
        $this->shiya = User::factory()->create(['name' => 'Shiya']);
        $this->dovid = User::factory()->create(['name' => 'Dovid']);
    }

    private function dm(): Conversation
    {
        $this->actingAs($this->shiya)->get("/chat/with/{$this->dovid->id}");

        return Conversation::where('type', 'direct')->sole();
    }

    private function newTask(Conversation $c, array $extra = [])
    {
        return $this->actingAs($this->shiya)->postJson("/chat/{$c->id}/messages", [
            'cipher' => ChatTest::enc('{"v":1,"task":{"title":"Restock toner"}}'), 'kind' => 'task', ...$extra,
        ])->assertCreated();
    }

    private function act(User $u, Conversation $c, int $id, string $action)
    {
        return $this->actingAs($u)->postJson("/chat/{$c->id}/tasks/{$id}", ['action' => $action]);
    }

    public function test_volunteer_done_points_and_reopen()
    {
        $c = $this->dm();
        $r = $this->newTask($c, ['task_assignee' => $this->dovid->id, 'task_due' => '2026-06-12'])
            ->assertJsonPath('message.kind', 'task')->assertJsonPath('message.meta.status', 'open')
            ->assertJsonPath('message.meta.assignee', $this->dovid->id)->assertJsonPath('message.body', '');
        $id = $r->json('message.id');
        $this->actingAs($this->shiya)->postJson("/chat/{$c->id}/messages", ['cipher' => ChatTest::enc('{"v":1,"task":{"title":"x"}}'), 'kind' => 'task', 'task_assignee' => 999])
            ->assertStatus(422); // not in the chat
        $this->actingAs($this->dovid)->get('/chat')->assertInertia(fn ($p) => $p->where('conversations.1.last.body', '📋 Task'));

        // On it, let go, on it again.
        $this->act($this->dovid, $c, $id, 'volunteer')->assertOk()->assertJsonPath('message.meta.volunteers', [$this->dovid->id]);
        $this->act($this->dovid, $c, $id, 'letgo')->assertJsonPath('message.meta.volunteers', []);
        $this->act($this->dovid, $c, $id, 'volunteer');
        $this->act(User::factory()->create(), $c, $id, 'volunteer')->assertForbidden();
        $this->act($this->dovid, $c, $id, 'cancel')->assertStatus(422); // only the maker

        // Done on time: 10 + 5 to Dovid.
        $this->act($this->dovid, $c, $id, 'done')->assertOk()->assertJsonPath('message.meta.status', 'done')
            ->assertJsonPath('message.meta.done_by', $this->dovid->id)->assertJsonPath('message.meta.credited', [$this->dovid->id]);
        $this->assertSame(15, Points::earned($this->dovid));
        $this->act($this->dovid, $c, $id, 'done')->assertStatus(422); // already done
        $this->act($this->dovid, $c, $id, 'volunteer')->assertStatus(422);

        // Reopen takes the points back; done again pays once.
        $this->act($this->shiya, $c, $id, 'reopen')->assertJsonPath('message.meta.status', 'open');
        $this->assertSame(0, Points::earned($this->dovid));
        $this->act($this->dovid, $c, $id, 'done');
        $this->act($this->dovid, $c, $id, 'done');
        $this->assertSame(15, Points::earned($this->dovid));
        $this->assertSame(['first_task'], array_column(Points::badges($this->dovid), 'key'));
    }

    public function test_the_maker_can_finish_any_time_and_cancel()
    {
        $c = $this->dm();
        $id = $this->newTask($c)->json('message.id');

        // 15+ minutes later, the maker closes it alone: no points for closing your own task.
        Carbon::setTestNow(now()->addMinutes(40));
        $this->act($this->shiya, $c, $id, 'done')->assertOk()->assertJsonPath('message.meta.credited', []);
        $this->assertSame(0, Points::earned($this->shiya));

        // Late: no on-time bonus. Cancel takes points back.
        $late = $this->newTask($c, ['task_due' => '2026-06-09'])->json('message.id');
        $this->act($this->dovid, $c, $late, 'done');
        $this->assertSame(10, Points::earned($this->dovid));
        $other = $this->newTask($c)->json('message.id');
        $this->act($this->dovid, $c, $other, 'volunteer');
        $this->act($this->shiya, $c, $other, 'done')->assertJsonPath('message.meta.credited', [$this->dovid->id]);
        $this->assertSame(20, Points::earned($this->dovid));
        $this->act($this->shiya, $c, $other, 'cancel')->assertStatus(422); // done: reopen first
        $this->act($this->shiya, $c, $other, 'reopen');
        $this->act($this->shiya, $c, $other, 'cancel')->assertJsonPath('message.meta.status', 'cancelled');
        $this->assertSame(10, Points::earned($this->dovid));
        $this->assertSame('cancelled', Message::find($other)->meta['status']);
    }

    public function test_streak_badges_details_rewards_and_profiles()
    {
        $c = $this->dm();

        // A task done 5 days in a row: a 25 bonus, once.
        for ($d = 0; $d < 6; $d++) {
            Carbon::setTestNow(Carbon::parse('2026-06-01 10:00')->addDays($d));
            $id = $this->newTask($c)->json('message.id');
            $this->act($this->dovid, $c, $id, 'done');
        }
        $this->assertSame(1, Point::where('user_id', $this->dovid->id)->where('reason', 'streak')->count());
        $this->assertSame(6 * 10 + 25, Points::earned($this->dovid));
        $this->assertContains('on_a_roll', array_column(Points::badges($this->dovid), 'key'));

        // Filling in what an item was missing: 2 points each, once.
        $item = Item::create(['name' => 'Router', 'quantity' => 1, 'status' => 'available']);
        $save = fn (array $d) => $this->actingAs($this->shiya)->put("/items/{$item->id}", ['name' => 'Router', 'quantity' => 1, 'status' => 'available', ...$d]);
        $save(['purchase_price' => 50, 'serial_number' => 'SN9'])->assertRedirect();
        $save(['purchase_price' => 60, 'serial_number' => 'SN9'])->assertRedirect();
        $this->assertSame(4, Points::earned($this->shiya));

        // Rewards: nothing set up yet; an admin adds one; spending and declining.
        $this->actingAs($this->dovid)->get('/points')->assertOk()->assertInertia(fn ($p) => $p
            ->component('points/index')->where('earned', 85)->where('balance', 85)->has('rewards', 0)
            ->where('week.0.name', 'Dovid'));
        $admin = User::factory()->create();
        $admin->forceFill(['is_admin' => true])->save();
        $this->actingAs($this->dovid)->post('/admin/rewards', ['title' => 'x', 'cost' => 1])->assertForbidden();
        $this->actingAs($admin)->post('/admin/rewards', ['title' => 'Lunch', 'cost' => 50, 'stock' => 1])->assertRedirect();
        $reward = Reward::sole();
        $this->actingAs($this->shiya)->post("/points/rewards/{$reward->id}")->assertSessionHasErrors('reward'); // 4 points
        $this->actingAs($this->dovid)->post("/points/rewards/{$reward->id}")->assertSessionHasNoErrors();
        $this->assertSame(35, Points::balance($this->dovid));
        $this->assertSame(85, Points::earned($this->dovid)); // the score doesn't drop
        $this->actingAs($this->dovid)->post("/points/rewards/{$reward->id}")->assertSessionHasErrors('reward'); // none left
        $req = \App\Models\RewardRedemption::sole();
        $this->actingAs($admin)->post("/admin/rewards/requests/{$req->id}", ['status' => 'declined'])->assertRedirect();
        $this->assertSame(85, Points::balance($this->dovid));
        $this->assertSame(1, $reward->fresh()->stock);

        // Cancelling my own request while it waits: points and stock come back; then it can't be handed over.
        $this->actingAs($this->dovid)->post("/points/rewards/{$reward->id}")->assertSessionHasNoErrors();
        $mine = \App\Models\RewardRedemption::latest('id')->first();
        $this->assertSame(35, Points::balance($this->dovid));
        $this->actingAs($this->shiya)->post("/points/requests/{$mine->id}/cancel")->assertForbidden(); // not hers
        $this->actingAs($this->dovid)->post("/points/requests/{$mine->id}/cancel")->assertRedirect()->assertSessionHasNoErrors();
        $this->assertSame('cancelled', $mine->fresh()->status);
        $this->assertSame(85, Points::balance($this->dovid));
        $this->assertSame(1, $reward->fresh()->stock);
        $this->actingAs($admin)->post("/admin/rewards/requests/{$mine->id}", ['status' => 'given'])->assertSessionHasErrors('reward');
        $this->actingAs($this->dovid)->post("/points/requests/{$mine->id}/cancel")->assertSessionHasErrors('reward'); // already closed

        // Once given, it can't be cancelled.
        $this->actingAs($this->dovid)->post("/points/rewards/{$reward->id}");
        $given = \App\Models\RewardRedemption::latest('id')->first();
        $this->actingAs($admin)->post("/admin/rewards/requests/{$given->id}", ['status' => 'given'])->assertSessionHasNoErrors();
        $this->actingAs($this->dovid)->post("/points/requests/{$given->id}/cancel")->assertSessionHasErrors(['reward' => 'An admin already handed this one over.']);

        // Profile (tap someone in a chat) and badges next to names.
        $this->actingAs($this->shiya)->getJson("/people/{$this->dovid->id}")->assertOk()
            ->assertJsonPath('name', 'Dovid')->assertJsonPath('points', 85)->assertJsonPath('tasks_done', 6)->assertJsonPath('is_me', false);
        $this->actingAs($this->shiya)->get("/chat/{$c->id}")->assertInertia(fn ($p) => $p->where('open.people', fn ($people) => collect($people)->firstWhere('name', 'Dovid')['badges'] !== []));
    }
}
