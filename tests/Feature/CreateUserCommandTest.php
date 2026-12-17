<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class CreateUserCommandTest extends TestCase
{
    use RefreshDatabase;

    public function test_creates_a_verified_login()
    {
        $this->artisan('user:create', ['--email' => 'Shiya@Example.com', '--name' => 'Shiya'])
            ->expectsQuestion('Password (at least 8 characters)', 'correct-horse-9')
            ->assertSuccessful();

        $user = User::where('email', 'shiya@example.com')->sole();
        $this->assertTrue(Hash::check('correct-horse-9', $user->password));
        $this->assertNotNull($user->email_verified_at);
    }

    public function test_resets_an_existing_password_and_rejects_short_ones()
    {
        $user = User::factory()->create(['email' => 'boss@example.com']);

        $this->artisan('user:create', ['--email' => 'boss@example.com'])
            ->expectsQuestion('New password', 'short')
            ->assertFailed();

        $this->artisan('user:create', ['--email' => 'boss@example.com'])
            ->expectsQuestion('New password', 'a-much-better-one')
            ->assertSuccessful();

        $this->assertTrue(Hash::check('a-much-better-one', $user->fresh()->password));
    }

    public function test_sign_up_can_be_turned_off()
    {
        config(['inventory.allow_registration' => false]);
        $this->withoutVite();

        $this->get('/register')->assertNotFound();
        $this->post('/register', ['name' => 'X', 'email' => 'x@example.com', 'password' => 'password123', 'password_confirmation' => 'password123'])
            ->assertForbidden();
        $this->assertSame(0, User::count());
        $this->get('/login')->assertInertia(fn ($page) => $page->where('canRegister', false));
    }
}
