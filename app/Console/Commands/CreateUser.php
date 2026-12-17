<?php

namespace App\Console\Commands;

use App\Models\User;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rules\Password;

/**
 * Add a login (or reset an existing one's password) from the server's terminal:
 *   php artisan user:create
 * The account is marked verified, so it works before email sending is set up.
 */
class CreateUser extends Command
{
    protected $signature = 'user:create {--email=} {--name=} {--admin : Make this person an admin (can manage users)}';

    protected $description = 'Create a login for the inventory app (or reset its password)';

    public function handle(): int
    {
        $email = strtolower(trim((string) ($this->option('email') ?: $this->ask('Email'))));
        $existing = User::where('email', $email)->first();
        $name = (string) ($this->option('name') ?: ($existing?->name ?? $this->ask('Name')));
        $password = (string) $this->secret($existing ? 'New password' : 'Password (at least 8 characters)');

        $check = Validator::make(
            ['email' => $email, 'name' => $name, 'password' => $password],
            ['email' => ['required', 'email', 'max:255'], 'name' => ['required', 'string', 'max:255'], 'password' => ['required', Password::min(8)]],
        );

        if ($check->fails()) {
            foreach ($check->errors()->all() as $error) {
                $this->error($error);
            }

            return self::FAILURE;
        }

        $user = $existing ?? new User;
        $user->forceFill([
            'name' => $name,
            'email' => $email,
            'password' => Hash::make($password),
            'email_verified_at' => $user->email_verified_at ?? now(),
        ])->save();

        if ($this->option('admin') || User::where('is_admin', true)->doesntExist()) {
            $user->forceFill(['is_admin' => true])->save();
            $this->line("{$email} is an admin.");
        }

        $this->info($existing ? "Password updated for {$email}." : "Created {$email}. You can log in now.");

        return self::SUCCESS;
    }
}
