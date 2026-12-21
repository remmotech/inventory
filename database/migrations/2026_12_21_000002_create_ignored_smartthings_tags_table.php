<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // SmartThings tags someone deleted from the app: syncs skip them so they don't come back.
        Schema::create('ignored_smartthings_tags', function (Blueprint $table) {
            $table->id();
            $table->string('device_id', 64)->nullable()->index(); // SmartThings device ID (changes if the tag is reset)
            $table->string('serial', 64)->nullable()->index();    // the tag's own serial (stays the same)
            $table->string('label')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('ignored_smartthings_tags');
    }
};
