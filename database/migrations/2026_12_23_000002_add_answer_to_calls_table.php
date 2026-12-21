<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // The callee's encrypted answer, fetched by the caller's device (too big to send live).
        Schema::table('calls', function (Blueprint $table) {
            $table->json('answer')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('calls', fn (Blueprint $table) => $table->dropColumn('answer'));
    }
};
