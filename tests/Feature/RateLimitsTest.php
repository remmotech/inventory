<?php

namespace Tests\Feature;

use App\Models\Conversation;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Each limit has its own count. A plain "throttle:6,1" in Laravel shares one count per person
 * with every other plain limit, so using the chat (it says "read" every 20 s) used up the 6
 * password confirmations before anyone typed a password.
 */
class RateLimitsTest extends TestCase
{
    use RefreshDatabase;

    public function test_using_the_chat_doesnt_use_up_password_confirmations()
    {
        $this->withoutVite();
        $user = User::factory()->create();
        $this->actingAs($user)->get('/chat')->assertOk();
        $team = Conversation::where('type', 'team')->sole();

        foreach (range(1, 12) as $n) {
            $this->actingAs($user)->postJson("/chat/{$team->id}/read", ['viewing' => true])->assertOk();
        }

        $this->actingAs($user)->post('/user/confirm-password', ['password' => 'password'])
            ->assertSessionHasNoErrors()
            ->assertRedirect();
    }

    public function test_password_confirmation_still_has_its_own_limit()
    {
        $user = User::factory()->create();

        foreach (range(1, 6) as $n) {
            $this->actingAs($user)->post('/user/confirm-password', ['password' => 'wrong'])->assertStatus(302);
        }

        $this->actingAs($user)->post('/user/confirm-password', ['password' => 'wrong'])->assertStatus(429);
    }
}
