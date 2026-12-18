<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            // Sign in with this or the email. Lowercase; invited users get a one-time one first.
            $table->string('username', 40)->nullable()->unique()->after('name');
            // Invited and hasn't picked their own username + password yet.
            $table->boolean('setup_required')->default(false)->after('is_admin');
            // The one-time username/password stop working after this.
            $table->timestamp('invite_expires_at')->nullable()->after('setup_required');
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropUnique(['username']);
            $table->dropColumn(['username', 'setup_required', 'invite_expires_at']);
        });
    }
};
