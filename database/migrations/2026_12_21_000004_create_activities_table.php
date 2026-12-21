<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Who changed what, and when (Settings → Activity, and History on item pages).
        Schema::create('activities', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->string('user_name')->nullable(); // kept if the person is deleted later
            $table->string('action', 40);            // created, updated, deleted, archived, merged…
            $table->string('subject_type', 40);      // item, sale, rental, tracker, customer…
            $table->unsignedBigInteger('subject_id')->nullable();
            $table->string('subject_label')->nullable(); // its name at the time
            $table->json('changes')->nullable();          // {field: [before, after]}
            $table->string('note', 500)->nullable();
            $table->timestamp('created_at')->useCurrent()->index();

            $table->index(['subject_type', 'subject_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('activities');
    }
};
