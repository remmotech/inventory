<?php

namespace Tests\Feature;

use App\Models\Item;
use App\Models\Rental;
use App\Models\User;
use App\Notifications\InventoryAlert;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Notification;
use Tests\TestCase;

class RentalTest extends TestCase
{
    use RefreshDatabase;

    private Item $camera;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        $this->actingAs(User::factory()->create());
        $this->camera = Item::create(['name' => 'Camera', 'type' => 'rentable', 'quantity' => 2, 'status' => 'available']);
    }

    /** @param  array<string, mixed>  $overrides */
    private function rent(array $overrides = []): Rental
    {
        return Rental::create($overrides + [
            'item_id' => $this->camera->id,
            'quantity' => 1,
            'customer_name' => 'Maya',
            'rented_at' => now()->subDays(3)->toDateString(),
            'due_at' => now()->addDays(7)->toDateString(),
        ]);
    }

    public function test_returned_rentals_show_money_made_and_still_due()
    {
        $paid = $this->rent(['price' => 120, 'deposit' => 50]);
        $owed = $this->rent(['price' => 80.5, 'customer_name' => 'Ben']);
        $free = $this->rent(['customer_name' => 'Free loan']);
        $out = $this->rent(['price' => 999]); // still out: not counted
        foreach ([$paid, $owed, $free] as $r) {
            $r->forceFill(['returned_at' => now()])->save();
        }

        $this->post("/rentals/{$paid->id}/paid", ['paid' => true])->assertRedirect();
        $this->assertNotNull($paid->fresh()->paid_at);

        $this->get('/rentals?tab=returned')->assertInertia(fn ($page) => $page
            ->where('money.made', 120)
            ->where('money.due', 80.5)
            ->where('money.due_count', 1));

        // Search narrows the totals too.
        $this->get('/rentals?tab=returned&search=Ben')->assertInertia(fn ($page) => $page
            ->where('money.made', 0)->where('money.due', 80.5));

        // Undo.
        $this->post("/rentals/{$paid->id}/paid", ['paid' => false]);
        $this->assertNull($paid->fresh()->paid_at);
        $this->get('/rentals')->assertInertia(fn ($page) => $page->where('money', null));
    }

    public function test_pages_load()
    {
        $rental = $this->rent();

        foreach (['/rentals', '/rentals?tab=due_soon', '/rentals?tab=overdue', '/rentals?tab=returned',
            '/rentals/create', "/rentals/create?item={$this->camera->id}", "/rentals/{$rental->id}/edit",
            "/items/{$this->camera->id}", '/dashboard'] as $url) {
            $this->get($url)->assertOk();
        }
    }

    public function test_renting_out_marks_the_item_rented_and_returning_makes_it_available()
    {
        $this->post('/rentals', [
            'item_id' => $this->camera->id,
            'quantity' => 1,
            'customer_name' => 'Northside Studio',
            'customer_phone' => '555-0102',
            'rented_at' => now()->toDateString(),
            'due_at' => now()->addDays(3)->toDateString(),
        ])->assertRedirect('/rentals');

        $rental = Rental::first();
        $this->assertSame('rented', $this->camera->fresh()->status);
        $this->assertSame(Rental::STATUS_OUT, $rental->status);

        $this->post("/rentals/{$rental->id}/return")->assertRedirect();

        $this->assertNotNull($rental->fresh()->returned_at);
        $this->assertSame(Rental::STATUS_RETURNED, $rental->fresh()->status);
        $this->assertSame('available', $this->camera->fresh()->status);

        $this->post("/rentals/{$rental->id}/reopen");
        $this->assertNull($rental->fresh()->returned_at);
        $this->assertSame('rented', $this->camera->fresh()->status);
    }

    public function test_cannot_rent_out_more_than_is_on_the_shelf()
    {
        $this->rent(['quantity' => 2]);

        $this->post('/rentals', [
            'item_id' => $this->camera->id,
            'quantity' => 1,
            'customer_name' => 'Ben',
            'rented_at' => now()->toDateString(),
            'due_at' => now()->addDay()->toDateString(),
        ])->assertSessionHasErrors('quantity');
    }

    public function test_return_date_cannot_be_before_the_start()
    {
        $this->post('/rentals', [
            'item_id' => $this->camera->id,
            'quantity' => 1,
            'customer_name' => 'Ben',
            'rented_at' => now()->toDateString(),
            'due_at' => now()->subDay()->toDateString(),
        ])->assertSessionHasErrors('due_at');
    }

    public function test_status_follows_the_due_date()
    {
        $this->assertSame(Rental::STATUS_OUT, $this->rent(['due_at' => now()->addDays(3)->toDateString()])->status);
        $this->assertSame(Rental::STATUS_DUE_SOON, $this->rent(['due_at' => now()->addDays(2)->toDateString()])->status);
        $this->assertSame(Rental::STATUS_DUE_SOON, $this->rent(['due_at' => now()->toDateString()])->status); // due today
        $this->assertSame(Rental::STATUS_OVERDUE, $this->rent(['due_at' => now()->subDay()->toDateString()])->status);
    }

    public function test_alert_two_days_before_then_every_day_while_late_until_returned()
    {
        Notification::fake();
        $rental = $this->rent(['due_at' => now()->addDays(2)->toDateString()]);

        // 2 days before: "due soon" alert, once.
        $this->artisan('inventory:check-alerts')->assertSuccessful();
        Notification::assertSentTimes(InventoryAlert::class, 1);
        $this->artisan('inventory:check-alerts');
        Notification::assertSentTimes(InventoryAlert::class, 1);

        // The day after it was due: overdue alert…
        $this->travel(3)->days();
        $this->artisan('inventory:check-alerts');
        Notification::assertSentTimes(InventoryAlert::class, 2);

        // …not twice on the same day…
        $this->artisan('inventory:check-alerts');
        Notification::assertSentTimes(InventoryAlert::class, 2);

        // …but again the next day, and the overdue badge stays up.
        $this->travel(1)->days();
        $this->artisan('inventory:check-alerts');
        Notification::assertSentTimes(InventoryAlert::class, 3);
        $this->get('/dashboard')->assertInertia(fn ($page) => $page->where('overdueRentals', 1));

        // Back in the shop: alerts and badge stop.
        $this->post("/rentals/{$rental->id}/return");
        $this->travel(1)->days();
        $this->artisan('inventory:check-alerts');
        Notification::assertSentTimes(InventoryAlert::class, 3);
        $this->get('/dashboard')->assertInertia(fn ($page) => $page->where('overdueRentals', 0));
    }

    public function test_alert_text_names_the_item_and_customer()
    {
        Notification::fake();
        $this->rent(['due_at' => now()->subDays(2)->toDateString(), 'customer_name' => 'Northside Studio']);

        $this->artisan('inventory:check-alerts');

        Notification::assertSentTo(User::first(), InventoryAlert::class, function (InventoryAlert $n) {
            $line = $n->lines[0];

            return $line['kind'] === 'rental'
                && $line['level'] === 'overdue'
                && str_contains($line['title'], 'Camera')
                && str_contains($line['title'], 'Northside Studio')
                && str_contains($line['detail'], 'overdue by 2 days')
                && str_contains($n->summary(), '1 rental overdue');
        });
    }

    public function test_dashboard_lists_rentals_due_back()
    {
        $late = $this->rent(['due_at' => now()->subDay()->toDateString()]);
        $this->rent(['due_at' => now()->addDays(20)->toDateString(), 'quantity' => 1]);

        $this->get('/dashboard')->assertInertia(fn ($page) => $page
            ->has('rentalsDue', 1)
            ->where('rentalsDue.0.id', $late->id)
            ->where('rentalStats.out', 2)
            ->where('rentalStats.overdue', 1));
    }
}
