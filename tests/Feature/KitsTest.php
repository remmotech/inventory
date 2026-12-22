<?php

namespace Tests\Feature;

use App\Models\Item;
use App\Models\Kit;
use App\Models\Rental;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class KitsTest extends TestCase
{
    use RefreshDatabase;

    public function test_a_kit_rents_out_and_comes_back_together()
    {
        $this->withoutVite();
        $u = User::factory()->create();
        $projector = Item::create(['name' => 'Projector', 'type' => 'rentable', 'quantity' => 1, 'status' => 'available']);
        $cable = Item::create(['name' => 'HDMI cable', 'type' => 'rentable', 'quantity' => 5, 'status' => 'available']);
        $sellable = Item::create(['name' => 'Battery', 'type' => 'sellable', 'quantity' => 5, 'status' => 'available']);

        // Only rentable items, no item twice.
        $this->actingAs($u)->post('/kits', ['name' => 'Bad', 'items' => [['item_id' => $sellable->id, 'quantity' => 1]]])->assertSessionHasErrors('items.0.item_id');
        $this->actingAs($u)->post('/kits', ['name' => 'Bad', 'items' => [['item_id' => $cable->id, 'quantity' => 1], ['item_id' => $cable->id, 'quantity' => 1]]])->assertSessionHasErrors('items.1.item_id');
        $this->actingAs($u)->post('/kits', ['name' => 'Bad', 'items' => []])->assertSessionHasErrors('items');

        $this->actingAs($u)->post('/kits', ['name' => 'Presentation set', 'items' => [['item_id' => $projector->id, 'quantity' => 1], ['item_id' => $cable->id, 'quantity' => 2]]])->assertRedirect();
        $kit = Kit::sole();
        $this->actingAs($u)->get("/kits/{$kit->id}")->assertInertia(fn ($p) => $p->where('kit.code', "KIT-{$kit->id}")->where('kit.ready', true)->has('kit.items', 2));

        // The scanner knows its label (QR or the code under it).
        $this->actingAs($u)->getJson('/scan/lookup?code='.urlencode(url("/kits/{$kit->id}")))->assertJsonPath('kit.name', 'Presentation set')->assertJsonPath('kit.items', 2);
        $this->actingAs($u)->getJson("/scan/lookup?local=1&code=KIT-{$kit->id}")->assertJsonPath('kit.url', "/kits/{$kit->id}");
        // And kit labels print from the labels page.
        $this->actingAs($u)->get("/items/labels?kits={$kit->id}")->assertInertia(fn ($p) => $p->where('selected', [-$kit->id])->where('items.3.url', "/kits/{$kit->id}")->where('items.3.name', 'Kit: Presentation set'));

        // Rent it: one rental per item, price once.
        $rent = ['customer_name' => 'Acme', 'rented_at' => today()->toDateString(), 'due_at' => today()->addDays(2)->toDateString(), 'price' => 90];
        $this->actingAs($u)->post("/kits/{$kit->id}/rent", $rent)->assertRedirect('/rentals')->assertSessionHasNoErrors();
        $rentals = Rental::orderBy('id')->get();
        $this->assertCount(2, $rentals);
        $this->assertSame([2, 1], $rentals->pluck('quantity')->all()); // by name: cable, projector
        $this->assertSame(['90.00', null], $rentals->pluck('price')->all());
        $this->assertSame(1, $rentals->pluck('batch')->unique()->count());
        $this->assertSame('rented', $projector->fresh()->status);
        $this->assertStringStartsWith('Kit: Presentation set', $rentals[0]->notes);

        // Not all on the shelf: nothing is rented.
        $this->actingAs($u)->post("/kits/{$kit->id}/rent", $rent)->assertSessionHasErrors('kit');
        $this->assertSame(2, Rental::count());

        // Mark one returned with "whole kit": both come back.
        $this->actingAs($u)->post("/rentals/{$rentals[1]->id}/return", ['whole_kit' => true, 'in_condition' => 'All there'])->assertRedirect();
        $this->assertSame(0, Rental::active()->count());
        $this->assertSame('available', $projector->fresh()->status);
        $this->assertSame(['All there', 'All there'], Rental::pluck('in_condition')->all());

        // Without it, just the one.
        $this->actingAs($u)->post("/kits/{$kit->id}/rent", $rent)->assertSessionHasNoErrors();
        $one = Rental::active()->first();
        $this->actingAs($u)->post("/rentals/{$one->id}/return")->assertRedirect();
        $this->assertSame(1, Rental::active()->count());

        // Deleting the kit keeps the rentals and items.
        $this->actingAs($u)->delete("/kits/{$kit->id}")->assertRedirect('/kits');
        $this->assertSame(4, Rental::count());
        $this->assertNull(Rental::first()->kit_id);
    }
}
