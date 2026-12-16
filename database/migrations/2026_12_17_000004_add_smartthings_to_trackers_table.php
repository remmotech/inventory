<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('trackers', function (Blueprint $table) {
            // The tag's device id in SmartThings (set by "Sync SmartThings").
            $table->string('smartthings_device_id', 64)->nullable()->unique()->after('identifier');
            // Name the tag has in the SmartThings app (ours can differ).
            $table->string('smartthings_label')->nullable()->after('smartthings_device_id');
            // Last battery reading the tag reported: HIGH, MEDIUM, LOW, VERY_LOW…
            $table->string('synced_battery_level', 20)->nullable();
            // When the tag reported that reading.
            $table->timestamp('synced_battery_at')->nullable();
            // Last time any phone picked up the tag.
            $table->timestamp('last_seen_at')->nullable();
            // When we last pulled this tag from SmartThings.
            $table->timestamp('synced_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('trackers', function (Blueprint $table) {
            $table->dropUnique(['smartthings_device_id']);
            $table->dropColumn(['smartthings_device_id', 'smartthings_label', 'synced_battery_level', 'synced_battery_at', 'last_seen_at', 'synced_at']);
        });
    }
};
