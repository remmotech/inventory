<?php

namespace Database\Seeders;

use App\Models\User;
use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    /**
     * php artisan db:seed  → creates a login + sample inventory.
     */
    public function run(): void
    {
        $user = User::firstOrNew(['email' => 'admin@example.com']);
        $user->forceFill([
            'name' => 'Admin',
            'password' => 'password',
            'email_verified_at' => now(),
        ])->save();

        $this->call(DemoInventorySeeder::class);
    }
}
