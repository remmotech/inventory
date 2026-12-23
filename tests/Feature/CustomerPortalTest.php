<?php

namespace Tests\Feature;

use App\Http\Controllers\CustomerPortalController;
use App\Models\Customer;
use App\Models\Item;
use App\Models\Rental;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class CustomerPortalTest extends TestCase
{
    use RefreshDatabase;

    public function test_a_private_link_shows_only_that_customers_rentals()
    {
        $this->withoutVite();
        $u = User::factory()->create();
        $acme = Customer::create(['name' => 'Acme', 'is_active' => true]);
        $other = Customer::create(['name' => 'Other Co', 'is_active' => true]);
        $item = Item::create(['name' => 'Projector', 'type' => 'rentable', 'quantity' => 2, 'status' => 'available']);
        Rental::create(['item_id' => $item->id, 'customer_id' => $acme->id, 'customer_name' => 'Acme', 'rented_at' => today()->subDays(5), 'due_at' => today()->subDay(), 'price' => 120]);
        Rental::create(['item_id' => $item->id, 'customer_id' => $other->id, 'customer_name' => 'Other Co', 'rented_at' => today(), 'due_at' => today()->addDays(3)]);

        // Nothing until staff make the link.
        $this->actingAs($u)->get("/customers/{$acme->id}")->assertInertia(fn ($p) => $p->where('portal.link', null)->missing('customer.portal_token')->missing('customer.portal_token_hash'));
        $this->actingAs($u)->post("/customers/{$acme->id}/portal")->assertRedirect();
        $link = CustomerPortalController::linkFor($acme->fresh());
        $this->assertMatchesRegularExpression('#/c/[A-Za-z0-9]{40}$#', $link);
        $path = parse_url($link, PHP_URL_PATH);

        // No sign-in needed; only Acme's things.
        auth()->logout();
        $this->get($path)->assertOk()->assertInertia(fn ($p) => $p->component('portal/show')
            ->where('customer.name', 'Acme')->has('out', 1)->where('out.0.item', 'Projector')->where('out.0.late', true)->where('owed', 120));
        $this->assertNotNull($acme->fresh()->portal_seen_at);
        // After they've opened it, the customer page still works (and says when).
        $this->actingAs($u)->get("/customers/{$acme->id}")->assertOk()->assertInertia(fn ($p) => $p->whereType('portal.seen_at', 'string'));
        auth()->logout();
        $this->get('/c/'.str_repeat('a', 40))->assertNotFound();

        // A new link: the old one stops working. Off: gone.
        $this->actingAs($u)->post("/customers/{$acme->id}/portal");
        auth()->logout();
        $this->get($path)->assertNotFound();
        $this->actingAs($u)->delete("/customers/{$acme->id}/portal");
        $this->assertNull(CustomerPortalController::linkFor($acme->fresh()));
    }
}
