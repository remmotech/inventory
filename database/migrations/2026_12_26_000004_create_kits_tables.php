<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** Kits: a set of rentable items checked out (and back) together. */
    public function up(): void
    {
        Schema::create('kits', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            $table->text('notes')->nullable();
            $table->timestamps();
        });

        Schema::create('kit_items', function (Blueprint $table) {
            $table->id();
            $table->foreignId('kit_id')->constrained()->cascadeOnDelete();
            $table->foreignId('item_id')->constrained()->cascadeOnDelete();
            $table->unsignedInteger('quantity')->default(1);
            $table->unique(['kit_id', 'item_id']);
        });

        // Rentals made from a kit share a batch, so the kit can be returned in one go.
        Schema::table('rentals', function (Blueprint $table) {
            $table->foreignId('kit_id')->nullable()->constrained()->nullOnDelete();
            $table->uuid('batch')->nullable()->index();
        });
    }

    public function down(): void
    {
        Schema::table('rentals', function (Blueprint $table) {
            $table->dropConstrainedForeignId('kit_id');
            $table->dropColumn('batch');
        });
        Schema::dropIfExists('kit_items');
        Schema::dropIfExists('kits');
    }
};
