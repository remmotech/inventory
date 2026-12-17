<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('customers', function (Blueprint $table) {
            $table->id();
            $table->string('name')->index();
            $table->string('email')->nullable();
            $table->string('phone', 50)->nullable();
            $table->string('address')->nullable();
            $table->text('notes')->nullable();
            // manual = added in this app · autotask = synced from Autotask (company)
            $table->string('source', 20)->default('manual')->index();
            $table->unsignedBigInteger('autotask_id')->nullable()->unique();
            $table->boolean('is_active')->default(true);
            $table->timestamp('autotask_synced_at')->nullable();
            // Last contract used for charges, offered first next time.
            $table->unsignedBigInteger('autotask_default_contract_id')->nullable();
            $table->timestamps();
        });

        Schema::table('rentals', function (Blueprint $table) {
            $table->foreignId('customer_id')->nullable()->after('quantity')->constrained()->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('rentals', function (Blueprint $table) {
            $table->dropConstrainedForeignId('customer_id');
        });
        Schema::dropIfExists('customers');
    }
};
