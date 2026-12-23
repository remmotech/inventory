<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** The customer's signature going out and coming back (private image, name, when). */
    public function up(): void
    {
        Schema::table('rentals', function (Blueprint $table) {
            foreach (['out', 'in'] as $stage) {
                $table->string("{$stage}_signature_path")->nullable();
                $table->string("{$stage}_signed_by", 120)->nullable();
                $table->timestamp("{$stage}_signed_at")->nullable();
            }
        });
    }

    public function down(): void
    {
        Schema::table('rentals', function (Blueprint $table) {
            $table->dropColumn(['out_signature_path', 'out_signed_by', 'out_signed_at', 'in_signature_path', 'in_signed_by', 'in_signed_at']);
        });
    }
};
