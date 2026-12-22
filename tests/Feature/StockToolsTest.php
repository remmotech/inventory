<?php

namespace Tests\Feature;

use App\Models\Item;
use App\Models\Location;
use App\Models\Rental;
use App\Models\StockCount;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

class StockToolsTest extends TestCase
{
    use RefreshDatabase;

    private User $u;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        $this->u = User::factory()->create();
    }

    public function test_stock_count_finds_missing_extra_and_applies()
    {
        $shelf = Location::create(['name' => 'Shelf A']);
        $other = Location::create(['name' => 'Back room']);
        $cable = Item::create(['name' => 'Cable', 'sku' => 'CAB', 'quantity' => 5, 'location_id' => $shelf->id, 'status' => 'available']);
        $laptop = Item::create(['name' => 'Laptop', 'sku' => 'LAP', 'type' => 'rentable', 'quantity' => 3, 'location_id' => $shelf->id, 'status' => 'available']);
        $mouse = Item::create(['name' => 'Mouse', 'sku' => 'MOU', 'quantity' => 2, 'location_id' => $shelf->id, 'status' => 'available']);
        $stray = Item::create(['name' => 'Router', 'sku' => 'ROU', 'quantity' => 1, 'location_id' => $other->id, 'status' => 'available']);
        Rental::create(['item_id' => $laptop->id, 'quantity' => 1, 'customer_name' => 'Acme', 'rented_at' => today(), 'due_at' => today()->addDay()]);

        $this->actingAs($this->u)->post('/stock-counts', ['location_id' => $shelf->id])->assertRedirect();
        $count = StockCount::sole();
        $this->assertSame(['Cable' => 5, 'Laptop' => 2, 'Mouse' => 2], $count->lines()->with('item')->get()->mapWithKeys(fn ($l) => [$l->item->name => $l->expected])->sortKeys()->all());

        // Scan 3 cables, 2 laptops, and a router that belongs elsewhere.
        foreach (['CAB', 'CAB', 'CAB', 'LAP', 'LAP', 'ROU'] as $code) {
            $this->actingAs($this->u)->postJson("/stock-counts/{$count->id}/scan", ['code' => $code])->assertOk();
        }
        $this->actingAs($this->u)->postJson("/stock-counts/{$count->id}/scan", ['code' => 'nope'])->assertNotFound();
        $router = $count->lines()->where('item_id', $stray->id)->sole();
        $this->assertTrue($router->extra);

        // Type a number for one line (lines of another count are refused).
        $line = $count->lines()->where('item_id', $cable->id)->sole();
        $this->actingAs($this->u)->putJson("/stock-counts/{$count->id}/lines/{$line->id}", ['counted' => 4])->assertOk();
        $other = StockCount::create(['user_id' => $this->u->id]);
        $this->actingAs($this->u)->putJson("/stock-counts/{$other->id}/lines/{$line->id}", ['counted' => 1])->assertNotFound();

        $this->actingAs($this->u)->get("/stock-counts/{$count->id}")->assertInertia(fn (AssertableInertia $p) => $p->component('stock-counts/show')->has('count.lines', 4));

        // Apply: cable 4, laptop 2 on shelf + 1 out = 3 (unchanged), mouse not counted = left alone, router untouched.
        $this->actingAs($this->u)->post("/stock-counts/{$count->id}/finish", ['apply' => true])->assertRedirect();
        $this->assertSame([4, 3, 2, 1], [$cable->fresh()->quantity, $laptop->fresh()->quantity, $mouse->fresh()->quantity, $stray->fresh()->quantity]);
        $this->assertSame('applied', $count->fresh()->status);
        $this->actingAs($this->u)->postJson("/stock-counts/{$count->id}/scan", ['code' => 'CAB'])->assertStatus(422);

        // "Not counted = none there".
        $this->actingAs($this->u)->post('/stock-counts', ['location_id' => $shelf->id]);
        $second = StockCount::latest('id')->first();
        $this->actingAs($this->u)->postJson("/stock-counts/{$second->id}/scan", ['code' => 'CAB'])->assertOk();
        $this->actingAs($this->u)->post("/stock-counts/{$second->id}/finish", ['apply' => true, 'uncounted_zero' => true]);
        $this->assertSame([1, 1, 0], [$cable->fresh()->quantity, $laptop->fresh()->quantity, $mouse->fresh()->quantity]);

        $this->actingAs($this->u)->get('/stock-counts')->assertInertia(fn ($p) => $p->has('counts', 3));
    }

    public function test_reorder_list_and_move()
    {
        $a = Location::create(['name' => 'A']);
        $b = Location::create(['name' => 'B']);
        $low = Item::create(['name' => 'Toner', 'sku' => 'TON', 'quantity' => 1, 'min_quantity' => 4, 'purchase_price' => 20, 'location_id' => $a->id, 'status' => 'available']);
        Item::create(['name' => 'Plenty', 'quantity' => 10, 'min_quantity' => 2, 'status' => 'available']);

        $this->actingAs($this->u)->get('/items/reorder')->assertInertia(fn ($p) => $p->component('items/reorder')->has('items', 1)
            ->where('items.0.suggested', 7)->where('items.0.cost', 140));
        $csv = $this->actingAs($this->u)->get('/items/reorder/export')->assertOk()->streamedContent();
        $this->assertStringContainsString('Toner,TON', $csv);

        $this->actingAs($this->u)->postJson('/items/move', ['code' => 'TON', 'location_id' => $b->id])->assertOk()
            ->assertJsonPath('from', $a->id)->assertJsonPath('to', $b->id)->assertJsonPath('same', false);
        $this->assertSame($b->id, $low->fresh()->location_id);
        $this->actingAs($this->u)->postJson('/items/move', ['item_id' => $low->id, 'location_id' => $a->id])->assertOk(); // undo
        $this->assertSame($a->id, $low->fresh()->location_id);
        $this->actingAs($this->u)->postJson('/items/move', ['code' => 'zzz', 'location_id' => $b->id])->assertNotFound();
        $this->actingAs($this->u)->get('/items/move')->assertOk();
    }

    public function test_warranty_alert_once_per_date()
    {
        Carbon::setTestNow('2026-06-01 08:00:00');
        $item = Item::create(['name' => 'Server', 'serial_number' => 'SN1', 'quantity' => 1, 'status' => 'available', 'warranty_until' => '2026-06-20']);
        Item::create(['name' => 'Far', 'quantity' => 1, 'status' => 'available', 'warranty_until' => '2027-06-20']);

        $this->artisan('inventory:check-alerts')->expectsOutputToContain('Server (SN1) — warranty ends in 19 days')->assertSuccessful();
        $this->assertNotNull($item->fresh()->warranty_alerted_at);
        $this->artisan('inventory:check-alerts')->doesntExpectOutputToContain('Server');

        // A new date: alerted again when it's near.
        $item->fresh()->update(['warranty_until' => '2026-06-25']);
        $this->assertNull($item->fresh()->warranty_alerted_at);
    }
}
