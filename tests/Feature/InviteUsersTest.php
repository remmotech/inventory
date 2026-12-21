<?php

namespace Tests\Feature;

use App\Models\User;
use App\Notifications\UserInvited;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Notification;
use Tests\TestCase;

class InviteUsersTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        config(['mail.default' => 'smtp']);
        $this->admin = User::factory()->create(['name' => 'Shiya Sherman']);
        $this->admin->forceFill(['is_admin' => true])->save();
    }

    /** Invite someone and return the one-time [username, password] from the email. */
    private function invite(string $email = 'dovid@example.com'): array
    {
        Notification::fake();
        $this->actingAs($this->admin)->post('/admin/users/invite', ['email' => $email])->assertRedirect('/admin/users');

        $creds = null;
        Notification::assertSentTo(User::where('email', strtolower($email))->sole(), UserInvited::class, function (UserInvited $n) use (&$creds) {
            $creds = [$n->username, $n->password];

            return $n->invitedBy === 'Shiya Sherman';
        });
        $this->app['auth']->forgetGuards();

        return $creds;
    }

    public function test_admin_invites_by_email_with_a_one_time_login()
    {
        [$username, $password] = $this->invite('Dovid.Klein@Example.com');

        $user = User::where('email', 'dovid.klein@example.com')->sole();
        $this->assertSame('Dovid Klein', $user->name);
        $this->assertTrue($user->setup_required);
        $this->assertNotNull($user->email_verified_at);
        $this->assertTrue($user->invite_expires_at->isFuture());
        $this->assertMatchesRegularExpression('/^new-[a-z0-9]{6}$/', $username);
        $this->assertSame($username, $user->username);

        // The server's dates are immutable (CarbonImmutable); the email must accept both kinds.
        $mail = (new UserInvited('Shiya Sherman', $username, $password, $user->invite_expires_at->toImmutable(), url('/app/android/download')))->toMail($user);
        $text = implode("\n", $mail->introLines).implode("\n", $mail->outroLines);
        $this->assertStringContainsString($username, $text);
        $this->assertStringContainsString($password, $text);
        $this->assertStringContainsString('/app/android/download', $text);

        // Already has an account.
        $this->actingAs($this->admin)->post('/admin/users/invite', ['email' => 'dovid.klein@example.com'])->assertSessionHasErrors('email');
        // Only admins invite.
        $this->actingAs(User::factory()->create())->post('/admin/users/invite', ['email' => 'x@example.com'])->assertForbidden();
    }

    public function test_without_email_the_one_time_login_is_shown_to_the_admin()
    {
        config(['mail.default' => 'log']);
        Notification::fake();

        $this->actingAs($this->admin)->post('/admin/users/invite', ['email' => 'dovid@example.com'])
            ->assertSessionHas('newPassword', fn (array $p) => $p['invite'] && str_starts_with($p['username'], 'new-') && $p['password'] !== '');

        Notification::assertNothingSent();
    }

    public function test_first_sign_in_must_choose_own_username_and_password()
    {
        [$username, $password] = $this->invite();

        $this->post('/login', ['email' => $username, 'password' => $password])->assertRedirect();
        $this->assertAuthenticated();

        // Everything leads to the set-up page until it's done.
        $this->get('/dashboard')->assertRedirect('/welcome/setup');
        $this->get('/items')->assertRedirect('/welcome/setup');
        $this->get('/welcome/setup')->assertOk()->assertInertia(fn ($page) => $page->component('auth/setup-account'));

        $this->post('/welcome/setup', ['name' => 'Dovid', 'username' => 'new-abc123', 'password' => 'Secret-pass-99', 'password_confirmation' => 'Secret-pass-99'])
            ->assertSessionHasErrors('username');
        $this->post('/welcome/setup', ['name' => 'Dovid', 'username' => 'x', 'password' => 'Secret-pass-99', 'password_confirmation' => 'Secret-pass-99'])
            ->assertSessionHasErrors('username');
        $this->post('/welcome/setup', ['name' => 'Dovid', 'username' => 'dovid', 'password' => $password, 'password_confirmation' => $password])
            ->assertSessionHasErrors('password');

        $this->post('/welcome/setup', ['name' => 'Dovid K', 'username' => 'Dovid.K', 'password' => 'Secret-pass-99', 'password_confirmation' => 'Secret-pass-99'])
            ->assertRedirect('/dashboard');
        $this->get('/dashboard')->assertOk();

        $user = User::where('email', 'dovid@example.com')->sole();
        $this->assertSame(['Dovid K', 'dovid.k', false, null], [$user->name, $user->username, $user->setup_required, $user->invite_expires_at]);

        // New username and email both work; the one-time login doesn't.
        $this->post('/logout');
        $this->flushSession();
        $this->app['auth']->forgetGuards();
        $this->post('/login', ['email' => $username, 'password' => $password]);
        $this->assertGuest();
        $this->post('/login', ['email' => 'DOVID.K', 'password' => 'Secret-pass-99']);
        $this->assertAuthenticatedAs($user);
        $this->app['auth']->forgetGuards();
        $this->post('/login', ['email' => 'dovid@example.com', 'password' => 'Secret-pass-99']);
        $this->assertAuthenticatedAs($user);
    }

    public function test_one_time_login_expires_and_can_be_resent()
    {
        [$username, $password] = $this->invite();
        $this->travel(8)->days();

        $this->post('/login', ['email' => $username, 'password' => $password])->assertSessionHasErrors('email');
        $this->assertGuest();

        $user = User::where('email', 'dovid@example.com')->sole();
        Notification::fake();
        $this->actingAs($this->admin)->post("/admin/users/{$user->id}/invite")->assertRedirect('/admin/users');

        $new = null;
        Notification::assertSentTo($user, UserInvited::class, function (UserInvited $n) use (&$new) {
            $new = [$n->username, $n->password];

            return true;
        });
        $this->assertNotSame($username, $new[0]);
        $this->app['auth']->forgetGuards();

        $this->post('/login', ['email' => $new[0], 'password' => $new[1]]);
        $this->assertAuthenticatedAs($user);

        // Someone who finished set-up can't be "re-invited".
        $this->actingAs($this->admin)->post("/admin/users/{$this->admin->id}/invite")->assertSessionHasErrors('user');
    }

    public function test_anyone_can_pick_a_username_in_their_profile()
    {
        $this->actingAs($this->admin)->patch('/settings/profile', ['name' => 'Shiya Sherman', 'email' => $this->admin->email, 'username' => 'Shiya'])
            ->assertSessionHasNoErrors();
        $this->assertSame('shiya', $this->admin->fresh()->username);

        $other = User::factory()->create();
        $this->actingAs($other)->patch('/settings/profile', ['name' => 'X', 'email' => $other->email, 'username' => 'shiya'])
            ->assertSessionHasErrors('username');

        // Leaving it out keeps it; clearing it removes it.
        $this->actingAs($this->admin)->patch('/settings/profile', ['name' => 'Shiya Sherman', 'email' => $this->admin->email]);
        $this->assertSame('shiya', $this->admin->fresh()->username);
        $this->actingAs($this->admin)->patch('/settings/profile', ['name' => 'Shiya Sherman', 'email' => $this->admin->email, 'username' => '']);
        $this->assertNull($this->admin->fresh()->username);
    }
}
