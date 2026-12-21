<?php

namespace Tests\Feature;

use App\Models\Item;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class ScanToSellOrRentTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        Http::preventStrayRequests(); // the inventory-only check must never go online
        $this->actingAs(User::factory()->create());
    }

    public function test_scanning_on_sell_or_rent_only_checks_our_inventory()
    {
        $item = Item::create(['name' => 'Switch', 'barcode' => '766623561792', 'quantity' => 2, 'status' => 'available', 'type' => 'sellable']);

        // Same barcode written as EAN-13 still matches.
        $this->getJson('/scan/lookup?local=1&code=0766623561792')->assertOk()
            ->assertJsonPath('existing.id', $item->id)
            ->assertJsonPath('existing.type', 'sellable');

        $this->getJson('/scan/lookup?local=1&code=012345678905')->assertOk()
            ->assertJsonPath('existing', null)
            ->assertJsonMissingPath('product');

        Http::assertNothingSent();
    }

    public function test_adding_a_scanned_item_from_the_sell_page_goes_back_to_selling_it()
    {
        $this->get('/items/create?barcode=012345678905&for=sale')->assertOk()
            ->assertInertia(fn ($page) => $page->where('returnTo', 'sale')->where('prefill.barcode', '012345678905'));
        $this->get('/items/create?for=nonsense')->assertInertia(fn ($page) => $page->where('returnTo', null));

        $this->post('/items', ['name' => 'Cable', 'barcode' => '012345678905', 'quantity' => 3, 'status' => 'available', 'type' => 'sellable', 'return_to' => 'sale'])
            ->assertRedirect('/sales/create?item='.Item::where('name', 'Cable')->value('id'));

        $this->post('/items', ['name' => 'Projector', 'quantity' => 1, 'status' => 'available', 'type' => 'rentable', 'return_to' => 'rental'])
            ->assertRedirect('/rentals/create?item='.Item::where('name', 'Projector')->value('id'));

        // Without return_to: the item page, as before.
        $this->post('/items', ['name' => 'Mouse', 'quantity' => 1, 'status' => 'available'])
            ->assertRedirect('/items/'.Item::where('name', 'Mouse')->value('id'));
    }
}
