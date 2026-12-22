<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** When an item's warranty ends (alert 30 days before). */
    public function up(): void
    {
        Schema::table('items', function (Blueprint $table) {
            $table->date('warranty_until')->nullable();
            $table->timestamp('warranty_alerted_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('items', fn (Blueprint $table) => $table->dropColumn(['warranty_until', 'warranty_alerted_at']));
    }
};
