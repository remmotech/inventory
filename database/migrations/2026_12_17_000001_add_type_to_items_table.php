<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('items', function (Blueprint $table) {
            // internal = our own gear (stock only) · rentable = can be rented out · sellable = can be sold
            $table->string('type', 20)->default('internal')->index()->after('status');
            // How we bought it: true = tax-exempt (no tax paid), false = the seller charged tax.
            $table->boolean('bought_tax_exempt')->default(true)->after('purchase_price');
        });

        // Anything already rented out is clearly rentable.
        DB::table('items')->whereIn('id', DB::table('rentals')->select('item_id'))->update(['type' => 'rentable']);
    }

    public function down(): void
    {
        Schema::table('items', function (Blueprint $table) {
            $table->dropIndex(['type']);
            $table->dropColumn(['type', 'bought_tax_exempt']);
        });
    }
};
