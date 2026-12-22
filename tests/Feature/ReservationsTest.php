<?php

namespace Tests\Feature;

use App\Models\Item;
use App\Models\Rental;
use App\Models\Reservation;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

class ReservationsTest extends TestCase
{
    use RefreshDatabase;

    private User $user;

    private Item $item;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        Carbon::setTestNow('2026-06-10 10:00:00');
        $this->user = User::factory()->create();
        $this->item = Item::create(['name' => 'Projector', 'type' => 'rentable', 'quantity' => 2, 'status' => 'available']);
    }

    private function reserve(array $data = [])
    {
        return $this->actingAs($this->user)->post('/reservations', [
            'item_id' => $this->item->id, 'quantity' => 1, 'customer_name' => 'Acme',
            'starts_on' => '2026-06-20', 'ends_on' => '2026-06-22', 'price' => 75, ...$data,
        ]);
    }

    public function test_reserving_warns_about_clashes()
    {
        $this->reserve()->assertRedirect('/rentals/calendar?month=2026-06')->assertSessionHasNoErrors();
        $this->reserve(['customer_name' => 'Beta'])->assertSessionHasNoErrors(); // second unit

        // A third on overlapping days: no unit left; it says who has them.
        $this->reserve(['customer_name' => 'Gamma', 'starts_on' => '2026-06-22', 'ends_on' => '2026-06-25'])
            ->assertSessionHasErrors(['clash' => 'Not enough Projector free on those dates: reserved for Acme (Jun 20 – Jun 22), reserved for Beta (Jun 20 – Jun 22).']);
        // The day after is fine; "book anyway" overrides.
        $this->reserve(['customer_name' => 'Gamma', 'starts_on' => '2026-06-23', 'ends_on' => '2026-06-25'])->assertSessionHasNoErrors();
        $this->reserve(['customer_name' => 'Delta', 'book_anyway' => true])->assertSessionHasNoErrors();
        $this->assertSame(4, Reservation::count());

        // A rental that's out (and late) blocks the days until today; due later blocks until due.
        Rental::create(['item_id' => $this->item->id, 'quantity' => 2, 'customer_name' => 'Zed', 'rented_at' => '2026-06-01', 'due_at' => '2026-06-15']);
        $this->reserve(['customer_name' => 'Eps', 'starts_on' => '2026-06-14', 'ends_on' => '2026-06-14'])->assertSessionHasErrors('clash');
        $this->reserve(['customer_name' => 'Eps', 'starts_on' => '2026-06-16', 'ends_on' => '2026-06-16'])->assertSessionHasNoErrors();

        // Checks.
        $this->reserve(['quantity' => 3])->assertSessionHasErrors('quantity');
        $this->reserve(['ends_on' => '2026-06-01'])->assertSessionHasErrors('ends_on');
        $sellable = Item::create(['name' => 'Cable', 'type' => 'sellable', 'quantity' => 5, 'status' => 'available']);
        $this->reserve(['item_id' => $sellable->id])->assertSessionHasErrors('item_id');
    }

    public function test_start_cancel_and_edit()
    {
        $this->reserve(['starts_on' => '2026-06-10', 'ends_on' => '2026-06-12']);
        $r = Reservation::sole();
        $this->assertSame('today', $r->status);
        $this->assertNotNull($r->customer_id); // made a customer from the name

        $this->actingAs($this->user)->post("/reservations/{$r->id}/start")->assertRedirect();
        $rental = Rental::sole();
        $this->assertSame(['2026-06-10', '2026-06-12', '75.00', 'Acme'], [$rental->rented_at->toDateString(), $rental->due_at->toDateString(), $rental->price, $rental->customer_name]);
        $this->assertSame('started', $r->fresh()->status);
        $this->assertSame('rented', $this->item->fresh()->status);
        $this->actingAs($this->user)->post("/reservations/{$r->id}/start")->assertSessionHasErrors('reservation');
        $this->actingAs($this->user)->put("/reservations/{$r->id}", ['item_id' => $this->item->id, 'quantity' => 1, 'customer_name' => 'X', 'starts_on' => '2026-06-10', 'ends_on' => '2026-06-12'])->assertStatus(422);

        // Can't start when nothing is on the shelf.
        Rental::create(['item_id' => $this->item->id, 'quantity' => 1, 'customer_name' => 'Zed', 'rented_at' => '2026-06-10', 'due_at' => '2026-06-30']);
        $this->reserve(['customer_name' => 'Late', 'starts_on' => '2026-07-01', 'ends_on' => '2026-07-02']);
        $late = Reservation::latest('id')->first();
        $this->actingAs($this->user)->post("/reservations/{$late->id}/start")->assertSessionHasErrors('reservation');

        // Edit, then cancel: a cancelled one no longer blocks.
        $this->actingAs($this->user)->put("/reservations/{$late->id}", ['item_id' => $this->item->id, 'quantity' => 2, 'customer_name' => 'Late', 'starts_on' => '2026-07-05', 'ends_on' => '2026-07-06'])->assertSessionHasNoErrors();
        $this->assertSame(2, $late->fresh()->quantity);
        $this->actingAs($this->user)->post("/reservations/{$late->id}/cancel")->assertRedirect();
        $this->assertSame('cancelled', $late->fresh()->status);
        $this->reserve(['quantity' => 2, 'starts_on' => '2026-07-05', 'ends_on' => '2026-07-06'])->assertSessionHasNoErrors();
    }

    public function test_calendar_and_renting_over_a_reservation()
    {
        $this->reserve(['quantity' => 2]);
        Rental::create(['item_id' => $this->item->id, 'quantity' => 1, 'customer_name' => 'Zed', 'rented_at' => '2026-05-28', 'due_at' => '2026-06-05', 'returned_at' => '2026-06-04 12:00']);

        $this->actingAs($this->user)->get('/rentals/calendar?month=2026-06')->assertOk()->assertInertia(fn (AssertableInertia $p) => $p
            ->component('rentals/calendar')->where('from', '2026-06-01')->where('to', '2026-06-30')
            ->has('rows', 1)->has('rows.0.bookings', 2)
            ->where('rows.0.bookings.0.type', 'rental')->where('rows.0.bookings.0.to', '2026-06-04')
            ->where('rows.0.bookings.1.type', 'reservation')
            ->has('upcoming', 1));
        $this->actingAs($this->user)->get('/rentals/calendar?month=bad')->assertOk()->assertInertia(fn ($p) => $p->where('month', '2026-06'));

        // Renting it out over the reserved dates works (they're here), with a warning.
        $this->actingAs($this->user)->post('/rentals', ['item_id' => $this->item->id, 'quantity' => 1, 'customer_name' => 'Walk-in', 'rented_at' => '2026-06-10', 'due_at' => '2026-06-21'])
            ->assertSessionHasNoErrors();
        $this->assertStringContainsString('Heads up: it’s also reserved for Acme (Jun 20 – Jun 22) ×2', json_encode(session()->all(), JSON_UNESCAPED_UNICODE));
        $this->actingAs($this->user)->post('/rentals', ['item_id' => $this->item->id, 'quantity' => 1, 'customer_name' => 'Quick', 'rented_at' => '2026-06-10', 'due_at' => '2026-06-11'])
            ->assertSessionHasNoErrors();
        $this->assertStringNotContainsString('Heads up', json_encode(session()->all(), JSON_UNESCAPED_UNICODE));
    }
}
