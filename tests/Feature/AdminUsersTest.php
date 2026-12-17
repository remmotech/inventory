<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class AdminUsersTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        $this->admin = User::factory()->create(['email' => 'ssherman@remmotech.com']);
        $this->admin->forceFill(['is_admin' => true])->save();
    }

    public function test_only_admins_can_manage_users()
    {
        $this->actingAs(User::factory()->create())->get('/admin/users')->assertForbidden();
        $this->actingAs(User::factory()->create())->post('/admin/users', ['name' => 'X', 'email' => 'x@example.com'])->assertForbidden();

        $this->actingAs($this->admin)->get('/admin/users')->assertOk()
            ->assertInertia(fn ($page) => $page->component('admin/users')->where('users.0.email', 'ssherman@remmotech.com')->where('users.0.is_me', true));
    }

    public function test_add_a_user_with_a_made_up_password_shown_once()
    {
        $this->actingAs($this->admin)
            ->post('/admin/users', ['name' => 'Dovid', 'email' => 'Dovid@Remmotech.com', 'password' => '', 'is_admin' => false])
            ->assertRedirect('/admin/users');

        $user = User::where('email', 'dovid@remmotech.com')->sole();
        $this->assertNotNull($user->email_verified_at);
        $this->assertFalse($user->is_admin);

        $shown = session('newPassword');
        $this->assertSame('dovid@remmotech.com', $shown['email']);
        $this->assertTrue(Hash::check($shown['password'], $user->password));

        // Shown on the next page load only.
        $this->get('/admin/users')->assertInertia(fn ($page) => $page->where('newPassword.email', 'dovid@remmotech.com'));
        $this->get('/admin/users')->assertInertia(fn ($page) => $page->where('newPassword', null));
    }

    public function test_add_a_user_with_a_typed_password_and_admin()
    {
        $this->actingAs($this->admin)
            ->post('/admin/users', ['name' => 'Boss', 'email' => 'boss@remmotech.com', 'password' => 'a-strong-password-1', 'is_admin' => true]);

        $user = User::where('email', 'boss@remmotech.com')->sole();
        $this->assertTrue($user->is_admin);
        $this->assertTrue(Hash::check('a-strong-password-1', $user->password));
        $this->assertNull(session('newPassword.password'));
    }

    public function test_duplicate_email_is_refused()
    {
        $this->actingAs($this->admin)
            ->post('/admin/users', ['name' => 'Again', 'email' => 'SSHERMAN@remmotech.com'])
            ->assertSessionHasErrors('email');
    }

    public function test_edit_reset_password_and_remove()
    {
        $user = User::factory()->create(['email' => 'staff@remmotech.com']);

        $this->actingAs($this->admin)->put("/admin/users/{$user->id}", ['name' => 'Staff Member', 'email' => 'staff@remmotech.com', 'is_admin' => true]);
        $this->assertTrue($user->fresh()->is_admin);
        $this->assertSame('Staff Member', $user->fresh()->name);

        $this->post("/admin/users/{$user->id}/password", ['password' => '']);
        $this->assertTrue(Hash::check(session('newPassword.password'), $user->fresh()->password));

        $this->delete("/admin/users/{$user->id}")->assertRedirect('/admin/users');
        $this->assertNull($user->fresh());
    }

    public function test_there_is_always_an_admin_and_you_cant_remove_yourself()
    {
        $this->actingAs($this->admin)
            ->put("/admin/users/{$this->admin->id}", ['name' => 'Shiya', 'email' => 'ssherman@remmotech.com', 'is_admin' => false])
            ->assertSessionHasErrors('is_admin');
        $this->assertTrue($this->admin->fresh()->is_admin);

        $this->delete("/admin/users/{$this->admin->id}")->assertSessionHasErrors('user');
        $this->assertNotNull($this->admin->fresh());
    }

    public function test_the_sidebar_knows_who_is_admin()
    {
        $this->actingAs($this->admin)->get('/dashboard')->assertInertia(fn ($page) => $page->where('auth.user.is_admin', true));
    }
}
