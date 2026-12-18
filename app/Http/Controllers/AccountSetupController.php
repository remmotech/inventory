<?php

namespace App\Http\Controllers;

use App\Support\Username;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Illuminate\Validation\Rules\Password;
use Inertia\Inertia;
use Inertia\Response;

/** First sign-in after an invite: choose your own username, name and password. */
class AccountSetupController extends Controller
{
    public function show(Request $request): Response|RedirectResponse
    {
        $user = $request->user();

        if (! $user->setup_required) {
            return redirect()->route('dashboard');
        }

        return Inertia::render('auth/setup-account', [
            'name' => $user->name,
            'email' => $user->email,
            'passwordRules' => Password::defaults()->toPasswordRulesString(),
        ]);
    }

    public function store(Request $request): RedirectResponse
    {
        $user = $request->user();

        if (! $user->setup_required) {
            return redirect()->route('dashboard');
        }

        $request->merge(['username' => Username::normalize($request->input('username'))]);
        $data = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'username' => Username::rules($user->id),
            'password' => ['required', 'string', 'confirmed', Password::default()],
        ], Username::messages());

        // The one-time password can't be kept as the real one.
        if (Hash::check($data['password'], $user->password)) {
            return back()->withErrors(['password' => 'Choose a new password, not the one from the invite email.']);
        }

        $user->forceFill([
            'name' => $data['name'],
            'username' => $data['username'],
            'password' => Hash::make($data['password']),
            'remember_token' => Str::random(60),
            'setup_required' => false,
            'invite_expires_at' => null,
        ])->save();

        $request->session()->regenerate();
        Inertia::flash('toast', ['type' => 'success', 'message' => "Welcome, {$user->name}! From now on, sign in as “{$user->username}” or with your email."]);

        return redirect()->route('dashboard');
    }
}
