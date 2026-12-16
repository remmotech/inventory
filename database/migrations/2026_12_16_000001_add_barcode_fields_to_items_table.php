<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('items', function (Blueprint $table) {
            // The code printed on the product (UPC / EAN / QR text). Separate from your own SKU.
            $table->string('barcode', 191)->nullable()->unique()->after('sku');
            $table->string('brand')->nullable()->after('name');
            $table->string('model_number')->nullable()->after('brand');
        });
    }

    public function down(): void
    {
        Schema::table('items', function (Blueprint $table) {
            $table->dropUnique(['barcode']);
            $table->dropColumn(['barcode', 'brand', 'model_number']);
        });
    }
};
