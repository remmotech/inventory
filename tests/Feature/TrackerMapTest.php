<?php

namespace Tests\Feature;

use App\Models\Item;
use App\Models\Tracker;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class TrackerMapTest extends TestCase
{
    use RefreshDatabase;

    public function test_the_map_shows_trackers_that_have_a_location()
    {
        $this->withoutVite();
        $item = Item::create(['name' => 'Projector', 'type' => 'rentable', 'quantity' => 1, 'status' => 'available']);
        $here = Tracker::create(['label' => 'T1', 'item_id' => $item->id, 'battery_type' => 'CR2032', 'battery_opened_at' => today(), 'battery_life_days' => 365]);
        $here->forceFill(['location_lat' => 40.0951, 'location_lng' => -74.2179, 'location_accuracy_m' => 30, 'location_at' => now()])->save();
        Tracker::create(['label' => 'T2', 'battery_type' => 'CR2032', 'battery_opened_at' => today(), 'battery_life_days' => 365]);

        $this->actingAs(User::factory()->create())->get('/trackers/map')->assertOk()
            ->assertInertia(fn ($p) => $p->component('trackers/map')->has('points', 1)->where('total', 2)
                ->where('points.0.item.name', 'Projector')->where('points.0.lat', 40.0951));
    }
}
