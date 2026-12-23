<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** Days the Team clock skips (Yom Tov, personal days) or shortens (Erev Yom Tov). */
    public function up(): void
    {
        Schema::create('days_off', function (Blueprint $table) {
            $table->id();
            $table->date('date')->index();
            $table->foreignId('user_id')->nullable()->constrained()->cascadeOnDelete(); // null = everyone
            $table->string('ends_at', 5)->nullable(); // "13:00" = a short day; null = the whole day off
            $table->string('label', 80);
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('days_off');
    }
};
