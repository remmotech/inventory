<?php

namespace App\Http\Controllers;

use App\Models\User;
use App\Notifications\UserInvited;
use App\Services\Android\AppRelease;
use App\Support\Username;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;
use Throwable;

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
                ->get(['id', 'name', 'username', 'email', 'is_admin', 'role', 'setup_required', 'invite_expires_at', 'email_verified_at', 'two_factor_confirmed_at', 'created_at'])
                ->map(fn (User $u) => [
                    'id' => $u->id,
                    'name' => $u->name,
                    // A one-time invite username isn't theirs yet.
                    'username' => $u->setup_required ? null : $u->username,
                    'email' => $u->email,
                    'invite_pending' => $u->setup_required,
                    'invite_expires_at' => $u->setup_required ? $u->invite_expires_at?->toIso8601String() : null,
                    'invite_expired' => $u->setup_required && (bool) $u->invite_expires_at?->isPast(),
                    'is_admin' => $u->is_admin,
                    'role' => $u->is_admin ? 'admin' : ($u->role ?: 'staff'),
                    'two_factor' => $u->two_factor_confirmed_at !== null,
                    'created_at' => $u->created_at?->toIso8601String(),
                    'is_me' => $u->id === $request->user()->id,
                ]),
            // Shown once after creating a user or resetting a password.
            'newPassword' => $request->session()->get('newPassword'),
            'emailReady' => self::emailReady(),
            'inviteDays' => self::INVITE_DAYS,
        ]);
    }

    /** How long the one-time username and password in an invite work. */
    public const INVITE_DAYS = 7;

    /**
     * Invite someone by email: they get the website and Android app links plus a one-time
     * username and password, and choose their own on first sign-in.
     */
    public function invite(Request $request): RedirectResponse
    {
        $request->merge(['email' => strtolower(trim((string) $request->input('email')))]);
        $data = $request->validate([
            'email' => ['required', 'string', 'email', 'max:255', Rule::unique(User::class)],
            'name' => ['nullable', 'string', 'max:255'],
            'is_admin' => ['boolean'],
        ], ['email.unique' => 'Someone with this email already has an account.']);

        $user = new User;
        $user->forceFill([
            'name' => ($data['name'] ?? null) ?: Str::of($data['email'])->before('@')->replace(['.', '_', '-'], ' ')->title()->toString(),
            'email' => $data['email'],
            'is_admin' => (bool) ($data['is_admin'] ?? false),
            'email_verified_at' => now(), // the admin vouches for the address
            'setup_required' => true,
        ]);

        return $this->sendInvite($request, $user, 'Invited');
    }

    /** New one-time username and password (the old ones stop working), emailed again. */
    public function resendInvite(Request $request, User $user): RedirectResponse
    {
        if (! $user->setup_required) {
            throw ValidationException::withMessages(['user' => "{$user->name} has already set up their account. Use “Reset password” instead."]);
        }

        return $this->sendInvite($request, $user, 'Sent a new invite to');
    }

    private function sendInvite(Request $request, User $user, string $verb): RedirectResponse
    {
        $username = Username::oneTime();
        $password = $this->generatePassword();
        $expires = now()->addDays(self::INVITE_DAYS)->endOfDay();

        $user->forceFill([
            'username' => $username,
            'password' => Hash::make($password),
            'remember_token' => Str::random(60),
            'invite_expires_at' => $expires,
        ])->save();

        $emailed = false;
        $problem = null;

        if (self::emailReady()) {
            try {
                $latest = app(AppRelease::class)->latest();
                $user->notify(new UserInvited(
                    invitedBy: $request->user()->name,
                    username: $username,
                    password: $password,
                    expiresAt: $expires,
                    appUrl: $latest ? url('/app/android/download') : null,
                ));
                $emailed = true;
            } catch (Throwable $e) {
                report($e);
                $problem = 'The email could not be sent: '.$e->getMessage();
            }
        } else {
            $problem = 'Email isn’t set up on the server, so no email was sent.';
        }

        if ($emailed) {
            Inertia::flash('toast', ['type' => 'success', 'message' => "{$verb} {$user->email}. The one-time login works for ".self::INVITE_DAYS.' days.']);

            return to_route('admin.users.index');
        }

        // No email: show the one-time details once so the admin can pass them on.
        return to_route('admin.users.index')->with('newPassword', [
            'email' => $user->email,
            'username' => $username,
            'password' => $password,
            'created' => true,
            'invite' => true,
            'problem' => $problem,
        ]);
    }

    /** A real mail service is configured (not the "log" placeholder). */
    private static function emailReady(): bool
    {
        return ! in_array(config('mail.default'), ['log', 'array', null], true);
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
            'role' => ['nullable', Rule::in(User::ROLES)],
        ]);

        $makeAdmin = (bool) ($data['is_admin'] ?? false);
        $this->keepAnAdmin($user, $makeAdmin);

        $user->forceFill([
            'name' => $data['name'],
            'email' => strtolower($data['email']),
            'is_admin' => $makeAdmin,
            'role' => $data['role'] ?? $user->role ?? 'staff',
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
