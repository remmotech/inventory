<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->boolean('is_admin')->default(false)->after('email');
        });

        // The first admin. If that account doesn't exist, the oldest account becomes admin
        // so someone can always manage users.
        $updated = DB::table('users')->where('email', 'ssherman@remmotech.com')->update(['is_admin' => true]);

        if ($updated === 0 && ($first = DB::table('users')->orderBy('id')->value('id'))) {
            DB::table('users')->where('id', $first)->update(['is_admin' => true]);
        }
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn('is_admin');
        });
    }
};
