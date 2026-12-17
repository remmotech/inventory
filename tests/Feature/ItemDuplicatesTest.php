<?php

namespace Tests\Feature;

use App\Models\Item;
use App\Models\ItemBarcode;
use App\Models\ItemPhoto;
use App\Models\Rental;
use App\Models\Sale;
use App\Models\Tracker;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class ItemDuplicatesTest extends TestCase
{
    use RefreshDatabase;

    private const NAME = 'Intellinet 5-Port Gigabit Ethernet PoE+ Switch 561792';

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        $this->actingAs(User::factory()->create());
        Storage::fake('public');
        Http::preventStrayRequests();
    }

    public function test_similar_finds_the_same_product_despite_punctuation()
    {
        $switch = Item::create(['name' => self::NAME, 'quantity' => 1, 'status' => 'available']);
        Item::create(['name' => 'Netgear 8-Port Switch', 'quantity' => 1, 'status' => 'available']);

        $this->getJson('/items/similar?name='.urlencode('intellinet 5 port gigabit ethernet poe switch 561792'))
            ->assertOk()
            ->assertJsonCount(1, 'items')
            ->assertJsonPath('items.0.id', $switch->id);

        $this->getJson('/items/similar?name='.urlencode(self::NAME).'&except='.$switch->id)
            ->assertJsonCount(0, 'items');
    }

    public function test_add_stock_instead_of_a_new_item_remembers_the_scanned_barcode()
    {
        $switch = Item::create(['name' => self::NAME, 'barcode' => '0766623561792', 'quantity' => 1, 'status' => 'available']);

        $this->post("/items/{$switch->id}/add-stock", ['quantity' => 2, 'barcode' => '561792'])
            ->assertRedirect("/items/{$switch->id}");

        $this->assertSame(3, $switch->fresh()->quantity);
        $this->assertSame($switch->id, ItemBarcode::where('code', '561792')->value('item_id'));

        // Scanning that second barcode now finds the item.
        $this->getJson('/scan/lookup?code=561792')->assertJsonPath('existing.id', $switch->id);
    }

    public function test_add_stock_fills_an_empty_main_barcode()
    {
        $switch = Item::create(['name' => self::NAME, 'quantity' => 1, 'status' => 'available']);

        $this->post("/items/{$switch->id}/add-stock", ['quantity' => 1, 'barcode' => '0766623561792']);

        $this->assertSame('0766623561792', $switch->fresh()->barcode);
        $this->assertSame(0, ItemBarcode::count());
    }

    public function test_a_new_item_cannot_reuse_another_items_extra_barcode()
    {
        $switch = Item::create(['name' => self::NAME, 'quantity' => 1, 'status' => 'available']);
        ItemBarcode::create(['item_id' => $switch->id, 'code' => '561792']);

        $this->post('/items', ['name' => 'Other', 'barcode' => '561792', 'quantity' => 1, 'status' => 'available'])
            ->assertSessionHasErrors('barcode');
    }

    public function test_merge_combines_everything_and_deletes_the_duplicate()
    {
        $keep = Item::create(['name' => self::NAME, 'type' => 'rentable', 'barcode' => '0766623561792', 'quantity' => 1, 'status' => 'available']);
        $dup = Item::create(['name' => self::NAME, 'type' => 'rentable', 'barcode' => '561792', 'sku' => 'SW-5', 'quantity' => 2,
            'status' => 'available', 'notes' => 'Box on shelf B']);

        Storage::disk('public')->put('items/dup.jpg', 'x');
        ItemPhoto::create(['item_id' => $dup->id, 'path' => 'items/dup.jpg', 'position' => 0]);
        $dup->forceFill(['photo_path' => 'items/dup.jpg'])->save(); // its cover
        $tracker = Tracker::create(['label' => 'Switch tag', 'model' => 'Galaxy SmartTag', 'item_id' => $dup->id,
            'battery_type' => 'CR2032', 'battery_life_days' => 500, 'warn_days_before' => 30]);
        $rental = Rental::create(['item_id' => $dup->id, 'quantity' => 1, 'customer_name' => 'Maya',
            'rented_at' => now()->toDateString(), 'due_at' => now()->addDays(3)->toDateString()]);
        $sale = Sale::create(['item_id' => $dup->id, 'item_name' => $dup->name, 'quantity' => 1, 'sold_at' => now()->toDateString(),
            'seller_price' => 50, 'bought_tax_exempt' => true, 'markup_percent' => 13, 'tax_percent' => 8.875,
            'unit_cost' => 50, 'unit_invoice_price' => 56.5, 'unit_customer_total' => 61.51, 'invoice_taxable' => true,
            'total_invoice' => 56.5, 'total_customer' => 61.51, 'total_profit' => 6.5]);

        $this->post("/items/{$keep->id}/merge", ['duplicate_id' => $dup->id])->assertRedirect("/items/{$keep->id}");

        $keep->refresh();
        $this->assertNull(Item::find($dup->id));
        $this->assertSame(3, $keep->quantity);
        $this->assertSame('SW-5', $keep->sku);
        $this->assertStringContainsString('Box on shelf B', $keep->notes);
        $this->assertSame('items/dup.jpg', $keep->photo_path);
        Storage::disk('public')->assertExists('items/dup.jpg');
        $this->assertSame($keep->id, $tracker->fresh()->item_id);
        $this->assertSame($keep->id, $rental->fresh()->item_id);
        $this->assertSame($keep->id, $sale->fresh()->item_id);
        $this->assertSame($keep->id, ItemBarcode::where('code', '561792')->value('item_id'));
    }

    public function test_cannot_merge_an_item_into_itself()
    {
        $item = Item::create(['name' => self::NAME, 'quantity' => 1, 'status' => 'available']);

        $this->post("/items/{$item->id}/merge", ['duplicate_id' => $item->id])->assertSessionHasErrors('duplicate_id');
        $this->assertNotNull($item->fresh());
    }

    public function test_item_page_points_out_possible_duplicates()
    {
        $a = Item::create(['name' => self::NAME, 'quantity' => 1, 'status' => 'available']);
        $b = Item::create(['name' => self::NAME, 'quantity' => 1, 'status' => 'available']);

        $this->get("/items/{$a->id}")->assertOk()->assertInertia(fn ($page) => $page
            ->component('items/show')
            ->has('possibleDuplicates', 1)
            ->where('possibleDuplicates.0.id', $b->id));
    }

    public function test_upc_a_and_ean_13_forms_of_a_barcode_are_the_same_item()
    {
        $switch = Item::create(['name' => self::NAME, 'barcode' => '0766623561792', 'quantity' => 1, 'status' => 'available']);

        // Scanning the 12-digit UPC-A form finds the item stored with the EAN-13 form.
        $this->getJson('/scan/lookup?code=766623561792')->assertJsonPath('existing.id', $switch->id);

        // A new item can't take it in the other format.
        $this->post('/items', ['name' => 'Switch', 'barcode' => '766623561792', 'quantity' => 1, 'status' => 'available'])
            ->assertSessionHasErrors('barcode');

        // The duplicate check matches by barcode even with a different name.
        $this->getJson('/items/similar?name=Switch&barcode=766623561792')
            ->assertJsonPath('items.0.id', $switch->id)
            ->assertJsonPath('items.0.match', 'barcode');

        // Adding stock with the other format doesn't store it as an extra barcode.
        $this->post("/items/{$switch->id}/add-stock", ['quantity' => 1, 'barcode' => '766623561792']);
        $this->assertSame(0, ItemBarcode::count());
    }

    public function test_merging_items_whose_barcodes_differ_only_in_format()
    {
        $keep = Item::create(['name' => self::NAME, 'barcode' => '766623561792', 'quantity' => 1, 'status' => 'available']);
        $dup = Item::create(['name' => self::NAME, 'barcode' => '0766623561792', 'quantity' => 1, 'status' => 'available']);

        $this->get("/items/{$keep->id}")->assertInertia(fn ($page) => $page->where('possibleDuplicates.0.id', $dup->id));

        $this->post("/items/{$keep->id}/merge", ['duplicate_id' => $dup->id]);

        $this->assertSame(2, $keep->fresh()->quantity);
        $this->assertSame(0, ItemBarcode::count());
    }
}
