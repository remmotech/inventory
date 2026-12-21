<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Voice and video calls between two people (from a direct or secure chat).
        Schema::create('calls', function (Blueprint $table) {
            $table->id();
            $table->foreignId('conversation_id')->constrained()->cascadeOnDelete();
            $table->foreignId('caller_id')->constrained('users')->cascadeOnDelete();
            $table->foreignId('callee_id')->constrained('users')->cascadeOnDelete();
            $table->string('media', 8); // audio | video
            $table->string('status', 12)->default('ringing'); // ringing, active, ended, missed, declined, busy
            $table->string('caller_device', 64);
            $table->string('answered_device', 64)->nullable();
            // The caller's opening offer, encrypted on their device for the callee's devices
            // (the server can't read it), and its early network candidates: a phone that was
            // closed when it started ringing picks these up when it opens.
            $table->json('offer')->nullable();
            $table->json('caller_ice')->nullable();
            $table->timestamp('answered_at')->nullable();
            $table->timestamp('ended_at')->nullable();
            $table->foreignId('ended_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['callee_id', 'status']);
            $table->index(['caller_id', 'status']);
        });

        // Call notes in the chat ("Missed voice call", "Video call · 4:12"): which call, how it went.
        Schema::table('messages', function (Blueprint $table) {
            $table->json('meta')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('messages', fn (Blueprint $table) => $table->dropColumn('meta'));
        Schema::dropIfExists('calls');
    }
};
