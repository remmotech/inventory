<?php

namespace Tests\Feature;

use App\Models\Reward;
use App\Models\RewardRedemption;
use App\Models\User;
use App\Services\Points;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PointsCelebrateTest extends TestCase
{
    use RefreshDatabase;

    public function test_the_app_hears_whats_new_since_it_last_celebrated()
    {
        $me = User::factory()->create();
        $other = User::factory()->create();
        Points::award($me, 10, 'task_done', 'message', 1);
        Points::award($other, 10, 'task_done', 'message', 2);

        $first = $this->actingAs($me)->getJson('/points/celebrate')->assertOk()
            ->assertJsonCount(1, 'points')
            ->assertJsonPath('points.0.label', 'Finished a task')
            ->assertJsonPath('balance', 10)
            ->assertJsonPath('badges.0.key', 'first_task')
            ->json();

        [$seenPoint] = explode(':', $first['pulse']);
        Points::award($me, 4, 'clock_gold', 'clock', 20261223, 'Gold on Dec 23 (82%)');
        $redemption = RewardRedemption::forceCreate(['user_id' => $me->id, 'reward_id' => Reward::forceCreate(['title' => 'Coffee', 'cost' => 5, 'active' => true])->id, 'title' => 'Coffee', 'cost' => 5, 'status' => 'given']);

        $this->actingAs($me)->getJson("/points/celebrate?point={$seenPoint}&reward=0")->assertOk()
            ->assertJsonCount(1, 'points')
            ->assertJsonPath('points.0.reason', 'clock_gold')
            ->assertJsonPath('rewards.0.title', 'Coffee')
            ->assertJsonPath('pulse', "{$seenPoint}" === '' ? '' : (string) \App\Models\Point::where('user_id', $me->id)->max('id').':'.$redemption->id);

        // Every page carries the cheap pulse.
        $this->actingAs($me)->get('/points')->assertInertia(fn ($page) => $page->has('pointsPulse'));
    }
}
