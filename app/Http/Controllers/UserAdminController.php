<?php

namespace App\Http\Controllers;

use App\Models\User;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

/**
 * Admin → Users: add people, reset passwords, make admins, remove access.
 * Accounts made here are verified straight away (no email needed).
 */
class UserAdminController extends Controller
{
    public function index(Request $request): Response
    {
        return Inertia::render('admin/users', [
            'users' => User::orderByDesc('is_admin')->orderBy('name')
                ->get(['id', 'name', 'email', 'is_admin', 'email_verified_at', 'two_factor_confirmed_at', 'created_at'])
                ->map(fn (User $u) => [
                    'id' => $u->id,
                    'name' => $u->name,
                    'email' => $u->email,
                    'is_admin' => $u->is_admin,
                    'two_factor' => $u->two_factor_confirmed_at !== null,
                    'created_at' => $u->created_at?->toIso8601String(),
                    'is_me' => $u->id === $request->user()->id,
                ]),
            // Shown once after creating a user or resetting a password.
            'newPassword' => $request->session()->get('newPassword'),
        ]);
    }

    public function store(Request $request): RedirectResponse
    {
        $request->merge(['email' => strtolower(trim((string) $request->input('email')))]);
        $data = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'email' => ['required', 'string', 'lowercase', 'email', 'max:255', Rule::unique(User::class)],
            'password' => ['nullable', 'string', Password::default()],
            'is_admin' => ['boolean'],
        ]);

        $password = $data['password'] ?: $this->generatePassword();

        $user = new User;
        $user->forceFill([
            'name' => $data['name'],
            'email' => strtolower($data['email']),
            'password' => Hash::make($password),
            'is_admin' => (bool) ($data['is_admin'] ?? false),
            'email_verified_at' => now(),
        ])->save();

        return to_route('admin.users.index')->with('newPassword', [
            'email' => $user->email,
            'password' => $data['password'] ? null : $password,
            'created' => true,
        ]);
    }

    public function update(Request $request, User $user): RedirectResponse
    {
        $request->merge(['email' => strtolower(trim((string) $request->input('email')))]);
        $data = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'email' => ['required', 'string', 'lowercase', 'email', 'max:255', Rule::unique(User::class)->ignore($user->id)],
            'is_admin' => ['boolean'],
        ]);

        $makeAdmin = (bool) ($data['is_admin'] ?? false);
        $this->keepAnAdmin($user, $makeAdmin);

        $user->forceFill([
            'name' => $data['name'],
            'email' => strtolower($data['email']),
            'is_admin' => $makeAdmin,
        ])->save();

        Inertia::flash('toast', ['type' => 'success', 'message' => "Saved {$user->name}."]);

        return to_route('admin.users.index');
    }

    /** Set a new password (typed, or generated and shown once). */
    public function resetPassword(Request $request, User $user): RedirectResponse
    {
        $data = $request->validate(['password' => ['nullable', 'string', Password::default()]]);
        $password = $data['password'] ?: $this->generatePassword();

        $user->forceFill(['password' => Hash::make($password), 'remember_token' => Str::random(60)])->save();

        return to_route('admin.users.index')->with('newPassword', [
            'email' => $user->email,
            'password' => $data['password'] ? null : $password,
            'created' => false,
        ]);
    }

    public function destroy(Request $request, User $user): RedirectResponse
    {
        if ($user->is($request->user())) {
            throw ValidationException::withMessages(['user' => 'You can’t remove your own account here.']);
        }

        $this->keepAnAdmin($user, false);
        $name = $user->name;
        $user->notifications()->delete();
        $user->delete();

        Inertia::flash('toast', ['type' => 'success', 'message' => "Removed {$name}."]);

        return to_route('admin.users.index');
    }

    /** There must always be at least one admin. */
    private function keepAnAdmin(User $user, bool $staysAdmin): void
    {
        if ($user->is_admin && ! $staysAdmin && User::where('is_admin', true)->count() <= 1) {
            throw ValidationException::withMessages(['is_admin' => 'There must be at least one admin.']);
        }
    }

    /** Easy to read out or type: e.g. "Tiger-Lamp-Cobalt-48". */
    private function generatePassword(): string
    {
        $words = ['Amber', 'Basil', 'Cedar', 'Cobalt', 'Delta', 'Ember', 'Falcon', 'Garnet', 'Harbor', 'Indigo', 'Juniper', 'Kestrel',
            'Lantern', 'Maple', 'Nimbus', 'Onyx', 'Pepper', 'Quartz', 'Raven', 'Saffron', 'Tiger', 'Umber', 'Velvet', 'Willow', 'Zephyr'];

        return collect(range(1, 3))->map(fn () => $words[random_int(0, count($words) - 1)])->implode('-')
            .'-'.random_int(10, 99);
    }
}
