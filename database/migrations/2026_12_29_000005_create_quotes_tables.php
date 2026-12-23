<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** Quotes for customers (from the calculator or typed), with their lines. */
    public function up(): void
    {
        Schema::create('quotes', function (Blueprint $table) {
            $table->id();
            $table->string('number', 20)->unique();
            $table->foreignId('customer_id')->nullable()->constrained()->nullOnDelete();
            $table->string('customer_name')->nullable();
            $table->string('title', 160)->nullable();
            $table->string('status', 12)->default('draft')->index(); // draft | sent | accepted | declined
            $table->date('valid_until')->nullable();
            $table->text('notes')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('sent_at')->nullable();
            $table->timestamp('decided_at')->nullable();
            $table->timestamps();
        });

        Schema::create('quote_lines', function (Blueprint $table) {
            $table->id();
            $table->foreignId('quote_id')->constrained()->cascadeOnDelete();
            $table->string('kind', 10)->default('product'); // product | labor | other
            $table->string('description', 500);
            $table->decimal('quantity', 10, 2)->default(1);
            // What the customer pays per unit (tax included where taxed), and what goes on the invoice.
            $table->decimal('unit_price', 12, 2);
            $table->decimal('unit_invoice_price', 12, 2)->nullable();
            $table->boolean('taxable')->default(false);
            $table->foreignId('item_id')->nullable()->constrained()->nullOnDelete();
            // Calculator inputs (cost, tax as bought, markup, tax %), for recording the sale later.
            $table->json('calc')->nullable();
            $table->unsignedSmallInteger('position')->default(0);
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('quote_lines');
        Schema::dropIfExists('quotes');
    }
};
