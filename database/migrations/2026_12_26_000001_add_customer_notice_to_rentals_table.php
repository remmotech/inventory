<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** Which reminder email the customer last got for this rental (due / overdue), and when. */
    public function up(): void
    {
        Schema::table('rentals', function (Blueprint $table) {
            $table->string('customer_notice', 20)->nullable();
            $table->timestamp('customer_noticed_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('rentals', function (Blueprint $table) {
            $table->dropColumn(['customer_notice', 'customer_noticed_at']);
        });
    }
};
