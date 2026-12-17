<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('item_photos', function (Blueprint $table) {
            $table->id();
            $table->foreignId('item_id')->constrained()->cascadeOnDelete();
            $table->string('path');
            // 0 = cover (also kept in items.photo_path for quick lists)
            $table->unsignedTinyInteger('position')->default(0);
            $table->timestamps();

            $table->index(['item_id', 'position']);
        });

        // Existing single photos become each item's cover.
        $now = now();
        DB::table('items')->whereNotNull('photo_path')->orderBy('id')->each(function ($item) use ($now) {
            DB::table('item_photos')->insert([
                'item_id' => $item->id,
                'path' => $item->photo_path,
                'position' => 0,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('item_photos');
    }
};
