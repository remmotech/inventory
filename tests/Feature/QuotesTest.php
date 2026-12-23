<?php

namespace Tests\Feature;

use App\Models\Customer;
use App\Models\Item;
use App\Models\Quote;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class QuotesTest extends TestCase
{
    use RefreshDatabase;

    public function test_quotes_from_the_calculator_through_to_the_sale()
    {
        $this->withoutVite();
        $u = User::factory()->create();
        $acme = Customer::create(['name' => 'Acme Corp', 'is_active' => true]);
        $monitor = Item::create(['name' => 'Dell monitor', 'type' => 'sellable', 'quantity' => 4, 'status' => 'available']);

        // Price tab → a new quote for Acme.
        $r = $this->actingAs($u)->postJson('/quotes/from-calculator', [
            'customer_id' => $acme->id,
            'line' => ['kind' => 'product', 'description' => 'Dell 24" monitor', 'quantity' => 2, 'unit_price' => 245.31, 'unit_invoice_price' => 225.35, 'taxable' => true,
                'calc' => ['seller_price' => 199.42, 'bought_tax_exempt' => true, 'markup' => 13, 'tax' => 8.875]],
        ])->assertOk()->assertJsonPath('number', 'Q-0001');
        $quote = Quote::findOrFail($r->json('id'));

        // Time tab → the same draft.
        $this->actingAs($u)->getJson('/quotes/drafts')->assertJsonPath('drafts.0.number', 'Q-0001');
        $this->actingAs($u)->postJson('/quotes/from-calculator', ['quote_id' => $quote->id, 'line' => ['kind' => 'labor', 'description' => 'On-site support, 1 h', 'quantity' => 1, 'unit_price' => 180]])->assertOk();
        $this->assertSame(670.62, $quote->fresh()->total);

        // Edit a line, link the item, accept.
        $line = $quote->lines()->where('kind', 'product')->first();
        $this->actingAs($u)->patch("/quotes/{$quote->id}/lines/{$line->id}", ['item_id' => $monitor->id, 'quantity' => 3])->assertSessionHasNoErrors();
        $this->actingAs($u)->patch("/quotes/{$quote->id}", ['title' => 'Office monitors', 'valid_until' => null, 'notes' => null])->assertRedirect('/quotes');
        $this->actingAs($u)->patch("/quotes/{$quote->id}", ['status' => 'accepted'])->assertSessionHasNoErrors();
        $this->assertNotNull($quote->fresh()->decided_at);
        $this->actingAs($u)->get("/quotes/{$quote->id}")->assertInertia(fn ($p) => $p->component('quotes/show')
            ->where('quote.lines.0.item_id', $monitor->id)->where('quote.lines.0.calc.seller_price', 199.42)->where('quote.total', 915.93));

        // Record sale opens the sale form filled in.
        $this->actingAs($u)->get("/sales/create?item={$monitor->id}&customer={$acme->id}&qty=3&cost=199.42&exempt=1")
            ->assertInertia(fn ($p) => $p->where('presetQuantity', 3)->where('presetSellerPrice', 199.42)->where('presetExempt', true));

        $this->actingAs($u)->get('/quotes?status=accepted')->assertInertia(fn ($p) => $p->has('quotes', 1)->where('quotes.0.customer', 'Acme Corp'));

        // Limited people can't delete quotes.
        $limited = User::factory()->create(['role' => 'limited']);
        $this->actingAs($limited)->delete("/quotes/{$quote->id}")->assertForbidden();
        $this->actingAs($u)->delete("/quotes/{$quote->id}")->assertRedirect('/quotes');
        $this->assertSame(0, Quote::count());
    }
}
