<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // One row per installed Android app (a random id the app keeps), updated each time it opens.
        Schema::create('app_installs', function (Blueprint $table) {
            $table->id();
            $table->string('install_id', 64)->unique();
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->string('device', 120)->nullable();
            $table->string('android_version', 20)->nullable();
            $table->string('app_version', 20);
            $table->unsignedInteger('app_build')->default(0);
            $table->timestamp('first_seen_at');
            $table->timestamp('last_seen_at');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('app_installs');
    }
};
