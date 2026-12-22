<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** How an item looked going out and coming back: a note and photos for each. */
    public function up(): void
    {
        Schema::table('rentals', function (Blueprint $table) {
            $table->text('out_condition')->nullable();
            $table->text('in_condition')->nullable();
        });

        Schema::create('rental_photos', function (Blueprint $table) {
            $table->id();
            $table->foreignId('rental_id')->constrained()->cascadeOnDelete();
            $table->string('stage', 3); // out | in
            $table->string('path');
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('rental_photos');
        Schema::table('rentals', fn (Blueprint $table) => $table->dropColumn(['out_condition', 'in_condition']));
    }
};
