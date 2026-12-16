<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('trackers', function (Blueprint $table) {
            // Archived trackers are hidden from lists, the dashboard and alerts.
            $table->timestamp('archived_at')->nullable()->index();
        });

        // Every battery reading a tag has reported, so we remember them after syncing stops.
        Schema::create('tracker_battery_readings', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tracker_id')->constrained()->cascadeOnDelete();
            $table->string('level', 20);
            $table->timestamp('reported_at');
            $table->timestamps();
            $table->unique(['tracker_id', 'reported_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('tracker_battery_readings');
        Schema::table('trackers', function (Blueprint $table) {
            $table->dropIndex(['archived_at']);
            $table->dropColumn('archived_at');
        });
    }
};
