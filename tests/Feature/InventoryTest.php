<?php

namespace Tests\Feature;

use App\Models\Item;
use App\Models\Location;
use App\Models\Tracker;
use App\Models\User;
use App\Notifications\InventoryAlert;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Notification;
use Tests\TestCase;

class InventoryTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        $this->actingAs(User::factory()->create());
    }

    public function test_all_pages_load()
    {
        $item = Item::create(['name' => 'Drill', 'quantity' => 2, 'status' => 'available']);
        $tracker = Tracker::create(['label' => 'AirTag #1', 'item_id' => $item->id, 'battery_opened_at' => now()->subDays(10)]);

        foreach (['/dashboard', '/items', '/items/create', "/items/{$item->id}", "/items/{$item->id}/edit",
            '/trackers', '/trackers/create', "/trackers/{$tracker->id}", "/trackers/{$tracker->id}/edit",
            '/locations', '/categories', '/alerts'] as $url) {
            $this->get($url)->assertOk();
        }
    }

    public function test_can_create_update_and_delete_an_item()
    {
        $loc = Location::create(['name' => 'Shelf A']);

        $this->post('/items', [
            'name' => 'Camera', 'sku' => 'CAM-1', 'quantity' => 3, 'min_quantity' => 1,
            'status' => 'available', 'location_id' => $loc->id,
        ])->assertRedirect();

        $item = Item::firstWhere('sku', 'CAM-1');
        $this->assertSame(3, $item->quantity);

        $this->put("/items/{$item->id}", [
            'name' => 'Camera body', 'sku' => 'CAM-1', 'quantity' => 1, 'status' => 'rented',
        ])->assertRedirect("/items/{$item->id}");
        $this->assertSame('rented', $item->fresh()->status);

        $this->post("/items/{$item->id}/adjust", ['delta' => -5]);
        $this->assertSame(0, $item->fresh()->quantity, 'quantity never goes below zero');

        $this->delete("/items/{$item->id}")->assertRedirect('/items');
        $this->assertModelMissing($item);
    }

    public function test_tracker_battery_levels_are_computed_from_the_opened_date()
    {
        $make = fn (?int $daysAgo) => Tracker::create([
            'label' => 'T',
            'battery_opened_at' => $daysAgo === null ? null : now()->subDays($daysAgo),
            'battery_life_days' => 365,
            'warn_days_before' => 30,
        ]);

        $this->assertSame('ok', $make(100)->battery_level);
        $this->assertSame('due_soon', $make(340)->battery_level);
        $this->assertSame('overdue', $make(400)->battery_level);
        $this->assertSame('unknown', $make(null)->battery_level);

        $fresh = $make(0);
        $this->assertSame(365, $fresh->days_left);
        $this->assertSame(now()->addDays(365)->toDateString(), $fresh->battery_due_at);
    }

    public function test_logging_a_new_battery_restarts_the_countdown_and_keeps_history()
    {
        $tracker = Tracker::create(['label' => 'T', 'battery_opened_at' => now()->subDays(400)]);
        $tracker->forceFill(['last_alert_level' => 'overdue', 'last_alerted_at' => now()])->save();

        $this->post("/trackers/{$tracker->id}/battery", ['opened_at' => now()->toDateString(), 'notes' => 'Fresh'])
            ->assertRedirect();

        $tracker->refresh();
        $this->assertSame('ok', $tracker->battery_level);
        $this->assertNull($tracker->last_alert_level);
        $this->assertCount(1, $tracker->batteryChanges);
    }

    public function test_battery_date_cannot_be_in_the_future()
    {
        $tracker = Tracker::create(['label' => 'T']);

        $this->post("/trackers/{$tracker->id}/battery", ['opened_at' => now()->addDay()->toDateString()])
            ->assertSessionHasErrors('opened_at');
    }

    public function test_alert_command_notifies_once_per_level_and_for_low_stock()
    {
        Notification::fake();

        Tracker::create(['label' => 'Due soon', 'battery_opened_at' => now()->subDays(340)]);
        Tracker::create(['label' => 'Fine', 'battery_opened_at' => now()->subDays(10)]);
        Item::create(['name' => 'Coin cells', 'quantity' => 2, 'min_quantity' => 5, 'status' => 'available']);

        $this->artisan('inventory:check-alerts')->assertSuccessful();

        Notification::assertSentTo(User::first(), InventoryAlert::class, function (InventoryAlert $n) {
            return count($n->lines) === 2
                && collect($n->lines)->pluck('title')->contains('Due soon')
                && collect($n->lines)->pluck('title')->contains('Coin cells');
        });

        // Running again the same day must not repeat the same alerts.
        Notification::fake();
        $this->artisan('inventory:check-alerts')->assertSuccessful();
        Notification::assertNothingSent();
    }

    public function test_location_cannot_be_moved_inside_itself()
    {
        $parent = Location::create(['name' => 'Warehouse']);
        $child = Location::create(['name' => 'Shelf', 'parent_id' => $parent->id]);

        $this->put("/locations/{$parent->id}", ['name' => 'Warehouse', 'parent_id' => $child->id])
            ->assertSessionHasErrors('parent_id');
    }
}
