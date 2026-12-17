<?php

namespace Tests\Feature;

use App\Models\Charge;
use App\Models\Customer;
use App\Models\Item;
use App\Models\Sale;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class SalesAndCustomersTest extends TestCase
{
    use RefreshDatabase;

    private Item $battery;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        $this->actingAs(User::factory()->create());
        config(['services.autotask.username' => null, 'services.autotask.secret' => null, 'services.autotask.integration_code' => null]);
        Http::preventStrayRequests();

        $this->battery = Item::create([
            'name' => 'CR2032 battery', 'type' => 'sellable', 'quantity' => 10,
            'status' => 'available', 'purchase_price' => 100, 'bought_tax_exempt' => true,
        ]);
    }

    /** @param  array<string, mixed>  $overrides  @return array<string, mixed> */
    private function sale(array $overrides = []): array
    {
        return $overrides + [
            'item_id' => $this->battery->id,
            'quantity' => 2,
            'sold_at' => now()->toDateString(),
            'seller_price' => 100,
            'bought_tax_exempt' => true,
            'markup_percent' => 13,
            'tax_percent' => 8.875,
        ];
    }

    public function test_pages_load()
    {
        $customer = Customer::create(['name' => 'Acme']);

        foreach (['/customers', '/customers?tab=autotask', '/customers?tab=manual', '/customers/create',
            "/customers/{$customer->id}", "/customers/{$customer->id}/edit", "/customers/{$customer->id}/charges/create",
            '/sales', '/sales/create', "/sales/create?item={$this->battery->id}&customer={$customer->id}",
            '/settings/autotask', "/items/{$this->battery->id}", '/items?type=sellable'] as $url) {
            $this->get($url)->assertOk();
        }
    }

    public function test_selling_to_a_typed_name_creates_a_manual_customer_and_a_local_charge()
    {
        $this->post('/sales', $this->sale(['customer_name' => 'Northside Studio']))->assertRedirect();

        $this->assertSame(8, $this->battery->fresh()->quantity);

        $customer = Customer::where('name', 'Northside Studio')->sole();
        $this->assertSame(Customer::SOURCE_MANUAL, $customer->source);

        $sale = Sale::sole();
        $this->assertTrue($sale->invoice_taxable);
        $this->assertEquals(226.00, (float) $sale->total_invoice);
        $this->assertEquals(246.06, (float) $sale->total_customer);

        $charge = Charge::sole();
        $this->assertSame(Charge::STATUS_LOCAL, $charge->status);
        $this->assertSame($customer->id, $charge->customer_id);
        $this->assertEquals(113.00, (float) $charge->unit_price);
        $this->assertTrue($charge->taxable);
    }

    public function test_sale_without_customer_has_no_charge()
    {
        $this->post('/sales', $this->sale())->assertRedirect();

        $this->assertSame(1, Sale::count());
        $this->assertSame(0, Charge::count());
    }

    public function test_cannot_sell_more_than_in_stock_or_a_non_sellable_item()
    {
        $this->post('/sales', $this->sale(['quantity' => 11]))->assertSessionHasErrors('quantity');

        $internal = Item::create(['name' => 'Drill', 'type' => 'internal', 'quantity' => 3, 'status' => 'available']);
        $this->post('/sales', $this->sale(['item_id' => $internal->id]))->assertSessionHasErrors('item_id');

        $this->assertSame(0, Sale::count());
    }

    public function test_undoing_a_sale_restocks_and_removes_its_charge()
    {
        $this->post('/sales', $this->sale(['customer_name' => 'Maya']));
        $sale = Sale::sole();

        $this->delete("/sales/{$sale->id}")->assertRedirect();

        $this->assertSame(10, $this->battery->fresh()->quantity);
        $this->assertSame(0, Charge::count());
    }

    public function test_rentals_only_accept_rentable_items_and_link_a_customer()
    {
        $camera = Item::create(['name' => 'Camera', 'type' => 'rentable', 'quantity' => 1, 'status' => 'available']);
        $customer = Customer::create(['name' => 'Acme', 'phone' => '555-0100']);

        $rental = [
            'quantity' => 1,
            'rented_at' => now()->toDateString(),
            'due_at' => now()->addDays(3)->toDateString(),
        ];

        $this->post('/rentals', $rental + ['item_id' => $this->battery->id, 'customer_id' => $customer->id])
            ->assertSessionHasErrors('item_id');

        $this->post('/rentals', $rental + ['item_id' => $camera->id, 'customer_id' => $customer->id])
            ->assertRedirect('/rentals');

        $this->assertSame($customer->id, $camera->rentals()->sole()->customer_id);
        $this->assertSame('555-0100', $camera->rentals()->sole()->customer_phone);
    }

    public function test_manual_charge_and_customer_filters()
    {
        $manual = Customer::create(['name' => 'Walk-in Wendy']);
        $at = new Customer(['name' => 'Big Client LLC']);
        $at->forceFill(['source' => Customer::SOURCE_AUTOTASK, 'autotask_id' => 501])->save();

        $this->post("/customers/{$manual->id}/charges", [
            'name' => 'Setup labor', 'quantity' => 2, 'unit_price' => 75, 'taxable' => false,
            'charged_at' => now()->toDateString(),
        ])->assertRedirect("/customers/{$manual->id}");

        $this->assertSame(Charge::STATUS_LOCAL, Charge::sole()->status);
        $this->assertEquals(150.0, (float) Charge::sole()->total);

        $this->get('/customers?tab=autotask')->assertInertia(fn ($page) => $page
            ->component('customers/index')
            ->has('customers.data', 1)
            ->where('customers.data.0.name', 'Big Client LLC'));

        $this->get('/customers?tab=manual')->assertInertia(fn ($page) => $page->has('customers.data', 1)
            ->where('customers.data.0.name', 'Walk-in Wendy'));
    }

    public function test_autotask_customers_only_allow_notes_and_cannot_be_deleted()
    {
        $at = new Customer(['name' => 'Big Client LLC']);
        $at->forceFill(['source' => Customer::SOURCE_AUTOTASK, 'autotask_id' => 501])->save();

        $this->put("/customers/{$at->id}", ['name' => 'Renamed', 'notes' => 'Gate code 1234'])->assertRedirect();
        $this->assertSame('Big Client LLC', $at->fresh()->name);
        $this->assertSame('Gate code 1234', $at->fresh()->notes);

        $this->delete("/customers/{$at->id}")->assertSessionHasErrors('customer');
        $this->assertNotNull($at->fresh());
    }
}
