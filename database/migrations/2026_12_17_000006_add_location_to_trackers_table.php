<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('trackers', function (Blueprint $table) {
            // Last position SmartThings reported for the tag (usually not shared for SmartTags).
            $table->decimal('location_lat', 10, 7)->nullable();
            $table->decimal('location_lng', 10, 7)->nullable();
            $table->unsignedInteger('location_accuracy_m')->nullable();
            $table->timestamp('location_at')->nullable();
            // tag = the tag's own position; phone = the phone that last saw it (near that time)
            $table->string('location_source', 10)->nullable();
            // When we last asked SmartThings.
            $table->timestamp('location_checked_at')->nullable();
            // Fallback: the SmartThings home and room the tag is assigned to.
            $table->string('home_name')->nullable();
            $table->string('room_name')->nullable();
            $table->decimal('home_lat', 10, 7)->nullable();
            $table->decimal('home_lng', 10, 7)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('trackers', function (Blueprint $table) {
            $table->dropColumn(['location_lat', 'location_lng', 'location_accuracy_m', 'location_at', 'location_source',
                'location_checked_at', 'home_name', 'room_name', 'home_lat', 'home_lng']);
        });
    }
};
