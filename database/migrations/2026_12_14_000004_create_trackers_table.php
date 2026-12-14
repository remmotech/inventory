<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('trackers', function (Blueprint $table) {
            $table->id();
            $table->string('label');
            // AirTag, Tile, Galaxy SmartTag, Chipolo, Other...
            $table->string('model')->default('AirTag');
            $table->string('identifier')->nullable();
            $table->foreignId('item_id')->nullable()->constrained()->nullOnDelete();
            $table->string('battery_type', 30)->default('CR2032');
            $table->date('battery_opened_at')->nullable();
            $table->unsignedInteger('battery_life_days')->default(365);
            $table->unsignedInteger('warn_days_before')->default(30);
            $table->text('notes')->nullable();
            // ok | due_soon | overdue — last level we alerted on, so we don't spam
            $table->string('last_alert_level', 20)->nullable();
            $table->timestamp('last_alerted_at')->nullable();
            $table->timestamps();
        });

        Schema::create('battery_changes', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tracker_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->date('opened_at');
            $table->text('notes')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('battery_changes');
        Schema::dropIfExists('trackers');
    }
};
