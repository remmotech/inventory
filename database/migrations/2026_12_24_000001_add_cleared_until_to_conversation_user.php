<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // "Delete chat" (for me): messages up to here are gone for this person only.
        Schema::table('conversation_user', function (Blueprint $table) {
            $table->unsignedBigInteger('cleared_until')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('conversation_user', fn (Blueprint $table) => $table->dropColumn('cleared_until'));
    }
};
