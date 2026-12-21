<?php

namespace Tests\Feature;

use App\Models\Item;
use App\Models\Rental;
use App\Models\Sale;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Two people taking the last unit (one of them maybe offline, their draft arriving later):
 * only one gets it, and the other is told why, with nothing half-saved.
 */
class StockRacesTest extends TestCase
{
    use RefreshDatabase;

    private Item $last;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        $this->actingAs(User::factory()->create());
        $this->last = Item::create(['name' => 'Dell dock', 'type' => 'sellable', 'quantity' => 1, 'min_quantity' => 0, 'status' => 'available', 'purchase_price' => 100]);
    }

    private function sale(array $extra = []): array
    {
        return $extra + [
            'item_id' => $this->last->id, 'quantity' => 1, 'sold_at' => now()->toDateString(),
            'seller_price' => 100, 'bought_tax_exempt' => true, 'markup_percent' => 13, 'tax_percent' => 8.875,
        ];
    }

    private function asDraft(string $id): static
    {
        return $this->withHeaders(['X-Draft-Id' => $id, 'Accept' => 'application/json', 'X-Requested-With' => 'XMLHttpRequest']);
    }

    public function test_the_last_unit_sells_once_and_the_late_offline_sale_is_told_why()
    {
        // Someone online sells the last one…
        $this->post('/sales', $this->sale())->assertRedirect();

        // …then a sale made offline arrives.
        $this->asDraft('a1b2c3d4-0000-4000-8000-000000000001')
            ->post('/sales', $this->sale())
            ->assertStatus(422)
            ->assertJsonPath('errors.quantity.0', 'Dell dock is sold out (none left). Someone may have sold it in the meantime.');

        $this->assertSame(1, Sale::count());
        $this->assertSame(0, $this->last->fresh()->quantity); // never below zero
    }

    public function test_stock_is_taken_in_one_step_so_it_never_goes_negative()
    {
        // The stock changed after the page (or draft) was made: the checked-out quantity
        // in the request is more than what's there now.
        $this->last->update(['quantity' => 2]);
        $this->post('/sales', $this->sale(['quantity' => 2]))->assertRedirect();
        $this->post('/sales', $this->sale(['quantity' => 1]))->assertSessionHasErrors('quantity');

        $this->assertSame(0, $this->last->fresh()->quantity);
        $this->assertSame(1, Sale::count());
    }

    public function test_an_item_archived_meanwhile_cant_be_sold_or_rented()
    {
        $this->last->forceFill(['archived_at' => now()])->save();

        $this->post('/sales', $this->sale())->assertSessionHasErrors('item_id');

        $this->last->forceFill(['type' => 'rentable'])->save();
        $this->post('/rentals', [
            'item_id' => $this->last->id, 'quantity' => 1, 'customer_name' => 'Ben',
            'rented_at' => now()->toDateString(), 'due_at' => now()->addDay()->toDateString(),
        ])->assertSessionHasErrors('item_id');

        $this->assertSame(0, Sale::count() + Rental::count());
    }

    public function test_the_last_unit_rents_out_once()
    {
        $this->last->forceFill(['type' => 'rentable'])->save();
        $rent = fn () => [
            'item_id' => $this->last->id, 'quantity' => 1, 'customer_name' => 'Ben',
            'rented_at' => now()->toDateString(), 'due_at' => now()->addDays(2)->toDateString(),
        ];

        $this->post('/rentals', $rent())->assertRedirect('/rentals');
        $this->asDraft('a1b2c3d4-0000-4000-8000-000000000002')
            ->post('/rentals', $rent())
            ->assertStatus(422)
            ->assertJsonPath('errors.quantity.0', 'All units of Dell dock are already out. Someone may have rented it in the meantime.');

        $this->assertSame(1, Rental::count());
    }
}
