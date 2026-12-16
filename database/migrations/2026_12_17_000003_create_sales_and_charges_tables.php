<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('sales', function (Blueprint $table) {
            $table->id();
            $table->foreignId('item_id')->nullable()->constrained()->nullOnDelete();
            $table->string('item_name'); // kept even if the item is deleted later
            $table->foreignId('customer_id')->nullable()->constrained()->nullOnDelete();
            $table->unsignedInteger('quantity');
            $table->date('sold_at');
            // Calculator inputs
            $table->decimal('seller_price', 12, 2);
            $table->boolean('bought_tax_exempt');
            $table->decimal('markup_percent', 6, 3);
            $table->decimal('tax_percent', 6, 3);
            // Calculator results (per unit, then totals)
            $table->decimal('unit_cost', 12, 2);
            $table->decimal('unit_invoice_price', 12, 2);
            $table->decimal('unit_customer_total', 12, 2);
            $table->boolean('invoice_taxable');
            $table->decimal('total_invoice', 12, 2);
            $table->decimal('total_customer', 12, 2);
            $table->decimal('total_profit', 12, 2);
            $table->text('notes')->nullable();
            $table->timestamps();
        });

        Schema::create('charges', function (Blueprint $table) {
            $table->id();
            $table->foreignId('customer_id')->constrained()->cascadeOnDelete();
            $table->foreignId('sale_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('rental_id')->nullable()->constrained()->nullOnDelete();
            $table->string('name', 100);
            $table->text('description')->nullable();
            $table->decimal('quantity', 10, 2);
            $table->decimal('unit_price', 12, 2);
            $table->decimal('unit_cost', 12, 2)->nullable();
            $table->boolean('taxable');
            $table->date('charged_at');
            // local = kept in this app only · pending = waiting to go to Autotask ·
            // posted = in Autotask · failed = Autotask said no (see autotask_error), can retry
            $table->string('status', 20)->default('local')->index();
            $table->string('autotask_target', 20)->nullable(); // contract | ticket
            $table->unsignedBigInteger('autotask_contract_id')->nullable();
            $table->unsignedBigInteger('autotask_ticket_id')->nullable();
            $table->string('autotask_ticket_number', 50)->nullable();
            $table->unsignedBigInteger('autotask_charge_id')->nullable();
            $table->text('autotask_error')->nullable();
            $table->timestamp('posted_at')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('charges');
        Schema::dropIfExists('sales');
    }
};
