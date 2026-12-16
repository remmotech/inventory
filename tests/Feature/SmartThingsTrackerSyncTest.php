<?php

namespace Tests\Feature;

use App\Models\Item;
use App\Models\Rental;
use App\Models\Tracker;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class SmartThingsTrackerSyncTest extends TestCase
{
    use RefreshDatabase;

    private const TOKEN = '0b9f6c8e-1234-4abc-9def-0123456789ab';

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        $this->actingAs(User::factory()->create());
        $this->travelTo('2026-12-16 20:42:00');
        Http::preventStrayRequests();
    }

    /** Shape of a real /v1/devices answer (three SmartTag2s), keys trimmed. */
    private function tag(string $id, string $label, string $serial, ?array $battery, int $seen): array
    {
        $meta = ['lastKnownConnection' => ['updated' => $seen, 'nearby' => true], 'searchingStatus' => 'stop'];

        if ($battery) {
            $meta['battery'] = $battery;
        }

        return [
            'deviceId' => $id,
            'name' => 'Tag2(UWB)',
            'label' => $label,
            'type' => 'BLE_D2D',
            'components' => [['id' => 'main', 'categories' => [['name' => 'BluetoothTracker']]]],
            'bleD2D' => ['encryptionKey' => 'SECRET-KEY-DO-NOT-STORE', 'identifier' => $serial, 'bleDeviceType' => 'TAG', 'metadata' => $meta],
        ];
    }

    private function fakeDevices(): void
    {
        Http::fake([
            'api.smartthings.com/v1/devices' => Http::response(['items' => [
                $this->tag('51bd5752-5601-4488-b8b2-87118d248c58', 'white tag', 'Y54281030610', ['level' => 'LOW', 'updated' => 1793748274], 1793745115),
                $this->tag('6ad696ea-ca59-4379-a8b2-49fc15b6f117', 'tracker', 'Y38017053308', null, 1751044872),
                $this->tag('79f4aac5-de6b-4a17-8be1-213602107d6b', 'Tag', 'Y3A047079711', null, 1754697044),
                ['deviceId' => 'tv-1', 'name' => 'TV', 'type' => 'OCF', 'components' => [['id' => 'main', 'categories' => [['name' => 'Television']]]]],
            ], '_links' => []]),
        ]);
    }

    public function test_sync_adds_new_tags_with_battery_and_last_seen()
    {
        $this->fakeDevices();

        $this->post('/trackers/smartthings/sync', ['token' => self::TOKEN])->assertRedirect('/trackers');

        $this->assertSame(3, Tracker::count());

        $white = Tracker::where('identifier', 'Y54281030610')->sole();
        $this->assertSame('white tag', $white->label);
        $this->assertSame('Galaxy SmartTag', $white->model);
        $this->assertSame('LOW', $white->synced_battery_level);
        $this->assertSame('2026-11-03', $white->synced_battery_at->toDateString());
        $this->assertSame('2026-11-03', $white->last_seen_at->toDateString());
        $this->assertSame('synced', $white->battery_source);
        $this->assertSame(Tracker::LEVEL_DUE_SOON, $white->battery_level);

        $old = Tracker::where('identifier', 'Y38017053308')->sole();
        $this->assertNull($old->synced_battery_level);
        $this->assertSame('none', $old->battery_source);
        $this->assertSame('2025-06-27', $old->last_seen_at->toDateString());

        Http::assertSent(fn (Request $r) => $r->hasHeader('Authorization', 'Bearer '.self::TOKEN));
        $this->assertStringNotContainsString('SECRET-KEY', Tracker::all()->toJson());
    }

    public function test_sync_updates_existing_trackers_and_keeps_our_label_and_item()
    {
        $this->fakeDevices();
        $camera = Item::create(['name' => 'Sony A7', 'quantity' => 1, 'status' => 'available']);
        $mine = Tracker::create([
            'label' => 'Camera bag tag', 'model' => 'Galaxy SmartTag', 'identifier' => 'Y54281030610',
            'item_id' => $camera->id, 'battery_type' => 'CR2032', 'battery_life_days' => 365, 'warn_days_before' => 30,
        ]);

        $this->post('/trackers/smartthings/sync', ['token' => self::TOKEN]);
        $this->post('/trackers/smartthings/sync', ['token' => self::TOKEN]);

        $this->assertSame(3, Tracker::count()); // matched by serial, no duplicates on the second run
        $mine->refresh();
        $this->assertSame('Camera bag tag', $mine->label);
        $this->assertSame('white tag', $mine->smartthings_label);
        $this->assertSame($camera->id, $mine->item_id);
        $this->assertSame('51bd5752-5601-4488-b8b2-87118d248c58', $mine->smartthings_device_id);
    }

    public function test_a_reading_from_before_the_new_battery_is_ignored()
    {
        $this->fakeDevices();
        $this->post('/trackers/smartthings/sync', ['token' => self::TOKEN]);

        $white = Tracker::where('identifier', 'Y54281030610')->sole();
        $white->replaceBattery(now()->subDays(2));
        $white->refresh();

        $this->assertSame('estimate', $white->battery_source);
        $this->assertSame(Tracker::LEVEL_OK, $white->battery_level);
    }

    public function test_old_readings_fall_back_to_the_estimate()
    {
        $t = Tracker::create(['label' => 'x', 'model' => 'Galaxy SmartTag', 'battery_type' => 'CR2032',
            'battery_opened_at' => now()->subDays(100)->toDateString(), 'battery_life_days' => 365, 'warn_days_before' => 30]);
        $t->forceFill(['synced_battery_level' => 'VERY_LOW', 'synced_battery_at' => now()->subDays(90)])->save();

        $this->assertSame('estimate', $t->fresh()->battery_source);
        $this->assertSame(Tracker::LEVEL_OK, $t->fresh()->battery_level);
    }

    public function test_expired_token_shows_a_clear_error_and_changes_nothing()
    {
        Http::fake(['api.smartthings.com/*' => Http::response(['error' => 'invalid_token'], 401)]);

        $this->post('/trackers/smartthings/sync', ['token' => self::TOKEN])
            ->assertSessionHasErrors(['token' => 'SmartThings didn’t accept that token — it may have expired (tokens last 24 hours). Make a new one and paste it again.']);

        $this->assertSame(0, Tracker::count());
    }

    public function test_token_is_never_sent_outside_smartthings()
    {
        Http::fake([
            'api.smartthings.com/v1/devices' => Http::response(['items' => [], '_links' => ['next' => ['href' => 'https://evil.example/steal']]]),
        ]);

        $this->post('/trackers/smartthings/sync', ['token' => self::TOKEN])->assertRedirect('/trackers');

        Http::assertSentCount(1);
    }

    public function test_trackers_page_shows_where_each_tracker_is()
    {
        $this->fakeDevices();
        $this->post('/trackers/smartthings/sync', ['token' => self::TOKEN]);

        $camera = Item::create(['name' => 'Sony A7', 'type' => 'rentable', 'quantity' => 1, 'status' => 'available']);
        Tracker::where('identifier', 'Y54281030610')->update(['item_id' => $camera->id]);
        Rental::create(['item_id' => $camera->id, 'quantity' => 1, 'customer_name' => 'Maya',
            'rented_at' => now()->toDateString(), 'due_at' => now()->addDays(3)->toDateString()]);

        $this->get('/trackers')->assertOk()->assertInertia(fn ($page) => $page
            ->component('trackers/index')
            ->has('trackers', 3)
            ->where('trackers.0.label', 'white tag') // due soon sorts first
            ->where('trackers.0.item.rentals.0.customer_name', 'Maya')
            ->where('trackers.0.battery_source', 'synced')
            ->where('smartthings.notSeenDays', 30));

        $id = Tracker::where('identifier', 'Y54281030610')->value('id');
        $this->get("/trackers/{$id}")->assertOk();
        $this->get("/trackers/{$id}/edit")->assertOk();
    }

    public function test_unlink_clears_synced_data()
    {
        $this->fakeDevices();
        $this->post('/trackers/smartthings/sync', ['token' => self::TOKEN]);
        $t = Tracker::where('identifier', 'Y54281030610')->sole();

        $this->put("/trackers/{$t->id}", [
            'label' => 'white tag', 'model' => 'Galaxy SmartTag', 'identifier' => 'Y54281030610',
            'battery_type' => 'CR2032', 'battery_life_days' => 365, 'warn_days_before' => 30,
            'unlink_smartthings' => true,
        ])->assertRedirect();

        $t->refresh();
        $this->assertNull($t->smartthings_device_id);
        $this->assertNull($t->synced_battery_level);
        $this->assertSame('none', $t->battery_source);
    }
}
