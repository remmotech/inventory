<?php

namespace Tests\Feature;

use App\Models\Item;
use App\Models\Rental;
use App\Models\Tracker;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Cache;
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
    private function tag(string $id, string $label, string $serial, ?array $battery, int $seen, string $name = 'Tag2(UWB)'): array
    {
        $meta = ['lastKnownConnection' => ['updated' => $seen, 'nearby' => true, 'connectedDevice' => ['id' => 'phone-1']], 'searchingStatus' => 'stop'];

        if ($battery) {
            $meta['battery'] = $battery;
        }

        return [
            'deviceId' => $id,
            'name' => $name,
            'label' => $label,
            'type' => 'BLE_D2D',
            'locationId' => '6e72c1d4',
            'roomId' => 'r1',
            'components' => [['id' => 'main', 'categories' => [['name' => 'BluetoothTracker']]]],
            'bleD2D' => ['encryptionKey' => 'SECRET-KEY-DO-NOT-STORE', 'identifier' => $serial, 'bleDeviceType' => 'TAG', 'metadata' => $meta],
        ];
    }

    private const NO_POSITION = ['latitude' => ['value' => null], 'longitude' => ['value' => null], 'lastUpdateTime' => ['value' => null]];

    /** @param  array<string, mixed>  $extra */
    private function fakeDevices(array $extra = []): void
    {
        Http::fake($extra + [
            'api.smartthings.com/v1/devices/*/geolocation/status' => Http::response(self::NO_POSITION),
            'api.smartthings.com/v1/locations/*/rooms/*' => Http::response(['roomId' => 'r1', 'name' => 'Front desk']),
            'api.smartthings.com/v1/locations/*' => Http::response(['locationId' => '6e72c1d4', 'name' => 'Remmo Office', 'latitude' => 40.6782, 'longitude' => -73.9442]),
            'api.smartthings.com/v1/locations' => Http::response(['items' => [['locationId' => '6e72c1d4', 'name' => 'Remmo Office']]]),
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
        $this->assertSame(Tracker::SMARTTAG2, $white->model);
        $this->assertSame('LOW', $white->synced_battery_level);
        $this->assertSame('2026-11-03', $white->synced_battery_at->toDateString());
        $this->assertSame('2026-11-03', $white->last_seen_at->toDateString());
        $this->assertSame('synced', $white->battery_source);
        // LOW on Nov 3 → expected to run out ~30 days later (Dec 3), so it's overdue now.
        $this->assertSame('2026-12-03', $white->battery_due_at);
        $this->assertSame(Tracker::LEVEL_OVERDUE, $white->battery_level);
        $this->assertSame(Tracker::SMARTTAG_LIFE_DAYS, $white->battery_life_days);
        $this->assertSame(1, $white->readings()->count());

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

    public function test_location_falls_back_to_the_assigned_home_when_tags_share_no_position()
    {
        $this->fakeDevices();
        $this->post('/trackers/smartthings/sync', ['token' => self::TOKEN]);

        $white = Tracker::where('identifier', 'Y54281030610')->sole();
        $this->assertNull($white->location_lat);
        $this->assertNotNull($white->location_checked_at);
        $this->assertSame('Remmo Office', $white->home_name);
        $this->assertSame('Front desk', $white->room_name);
        $this->assertSame(40.6782, $white->home_lat);
    }

    public function test_tag_position_is_used_when_smartthings_shares_it()
    {
        $this->fakeDevices([
            'api.smartthings.com/v1/devices/51bd5752-5601-4488-b8b2-87118d248c58/*' => Http::response([
                'latitude' => ['value' => 40.7128], 'longitude' => ['value' => -74.006],
                'accuracy' => ['value' => 12.4], 'lastUpdateTime' => ['value' => 1797450000],
            ]),
        ]);
        $this->post('/trackers/smartthings/sync', ['token' => self::TOKEN]);

        $white = Tracker::where('identifier', 'Y54281030610')->sole();
        $this->assertSame('tag', $white->location_source);
        $this->assertSame(40.7128, $white->location_lat);
        $this->assertSame(12, $white->location_accuracy_m);
    }

    public function test_phone_position_is_not_used_if_it_is_from_long_after_the_tag_was_seen()
    {
        // The phone reports where it is now; the tags were last seen weeks ago.
        $this->fakeDevices([
            'api.smartthings.com/v1/devices/phone-1/*' => Http::response([
                'latitude' => ['value' => 40.7], 'longitude' => ['value' => -74.0], 'lastUpdateTime' => ['value' => now()->timestamp],
            ]),
        ]);
        $this->post('/trackers/smartthings/sync', ['token' => self::TOKEN]);

        $this->assertNull(Tracker::where('identifier', 'Y54281030610')->value('location_lat'));
    }

    public function test_phone_position_is_used_when_it_was_there_when_it_saw_the_tag()
    {
        $this->fakeDevices([
            'api.smartthings.com/v1/devices/phone-1/*' => Http::response([
                'latitude' => ['value' => 40.7], 'longitude' => ['value' => -74.0], 'lastUpdateTime' => ['value' => 1793745115 + 600],
            ]),
        ]);
        $this->post('/trackers/smartthings/sync', ['token' => self::TOKEN]);

        $white = Tracker::where('identifier', 'Y54281030610')->sole();
        $this->assertSame('phone', $white->location_source);
        $this->assertSame(40.7, $white->location_lat);
    }

    public function test_smartthings_reading_wins_over_a_newer_opened_date()
    {
        $this->fakeDevices();
        $this->post('/trackers/smartthings/sync', ['token' => self::TOKEN]);

        // We say we opened it 2 days ago, but SmartThings reported LOW on Nov 3 (43 days ago).
        $white = Tracker::where('identifier', 'Y54281030610')->sole();
        $white->replaceBattery(now()->subDays(2));
        $white->refresh();

        $this->assertTrue($white->reading_before_opened);
        $this->assertSame('synced', $white->battery_source);
        $this->assertSame(Tracker::LEVEL_OVERDUE, $white->battery_level);
        $this->assertSame(Tracker::LEVEL_OK, $white->estimated_level); // what the date alone would say
    }

    public function test_an_old_reading_from_before_a_new_battery_gives_way_to_the_date()
    {
        $t = Tracker::create(['label' => 'x', 'model' => 'Galaxy SmartTag', 'battery_type' => 'CR2032',
            'battery_opened_at' => now()->subDays(5)->toDateString(), 'battery_life_days' => 365, 'warn_days_before' => 30]);
        $t->forceFill(['synced_battery_level' => 'VERY_LOW', 'synced_battery_at' => now()->subDays(90)])->save();

        $t->refresh();
        $this->assertSame('estimate', $t->battery_source);
        $this->assertSame(Tracker::LEVEL_OK, $t->battery_level);
    }

    public function test_an_old_reading_keeps_predicting_after_syncing_stops()
    {
        $t = Tracker::create(['label' => 'x', 'model' => 'Galaxy SmartTag', 'battery_type' => 'CR2032',
            'battery_opened_at' => now()->subDays(100)->toDateString(), 'battery_life_days' => 365, 'warn_days_before' => 30]);
        $t->forceFill(['synced_battery_level' => 'VERY_LOW', 'synced_battery_at' => now()->subDays(90)])->save();

        $t->refresh();
        $this->assertSame('predicted', $t->battery_source);
        $this->assertSame(Tracker::LEVEL_OVERDUE, $t->battery_level);
        $this->assertSame(Tracker::LEVEL_OK, $t->estimated_level); // the date alone would say fine
    }

    public function test_prediction_learns_how_fast_this_tag_uses_battery()
    {
        $t = Tracker::create(['label' => 'x', 'model' => 'Galaxy SmartTag', 'battery_type' => 'CR2032',
            'battery_opened_at' => now()->subDays(300)->toDateString(), 'battery_life_days' => 500, 'warn_days_before' => 30]);
        $t->forceFill(['synced_battery_level' => 'MEDIUM', 'synced_battery_at' => now()])->save();

        $t->refresh();
        // ~55% used in 300 days → ~545 days in total.
        $this->assertSame(now()->subDays(300)->addDays(545)->toDateString(), $t->battery_due_at);
        $this->assertSame(245, $t->days_left);
        $this->assertSame(Tracker::LEVEL_OK, $t->battery_level);
    }

    public function test_low_and_very_low_count_a_fixed_number_of_days_from_the_reading()
    {
        $t = Tracker::create(['label' => 'x', 'model' => 'Galaxy SmartTag', 'battery_type' => 'CR2032',
            'battery_opened_at' => now()->subDays(300)->toDateString(), 'battery_life_days' => 500, 'warn_days_before' => 30]);

        $t->forceFill(['synced_battery_level' => 'LOW', 'synced_battery_at' => now()->subDays(5)])->save();
        $this->assertSame(25, $t->fresh()->days_left);
        $this->assertSame(Tracker::LEVEL_DUE_SOON, $t->fresh()->battery_level);

        $t->forceFill(['synced_battery_level' => 'VERY_LOW', 'synced_battery_at' => now()->subDays(2)])->save();
        $this->assertSame(5, $t->fresh()->days_left);
        $this->assertSame(Tracker::LEVEL_OVERDUE, $t->fresh()->battery_level); // Very low = replace now

        $t->forceFill(['synced_battery_level' => 'VERY_LOW', 'synced_battery_at' => now()->subDays(10)])->save();
        $this->assertSame(Tracker::LEVEL_OVERDUE, $t->fresh()->battery_level);
    }

    public function test_token_is_kept_encrypted_until_it_expires_and_sync_now_reuses_it()
    {
        $this->fakeDevices();
        $expires = now()->addHours(20)->startOfMinute();

        $this->post('/trackers/smartthings/sync', ['token' => self::TOKEN, 'expires_at' => $expires->toIso8601String()]);

        $this->assertNotSame(self::TOKEN, Cache::get('smartthings-token'));
        $this->assertStringNotContainsString(self::TOKEN, (string) Cache::get('smartthings-token'));

        $this->get('/trackers')->assertInertia(fn ($page) => $page
            ->where('smartthings.connected', true)
            ->where('smartthings.linked', 3)
            ->where('smartthings.homes', ['Remmo Office'])
            ->where('smartthings.expires_at', $expires->toIso8601String()));

        // "Sync now" — no token in the request.
        $this->post('/trackers/smartthings/sync')->assertRedirect('/trackers')->assertSessionHasNoErrors();
        $this->artisan('trackers:sync-smartthings')->assertSuccessful();

        $this->travel(21)->hours();
        $this->get('/trackers')->assertInertia(fn ($page) => $page->where('smartthings.connected', false));
        $this->post('/trackers/smartthings/sync')->assertSessionHasErrors('token');
    }

    public function test_disconnect_forgets_the_token_but_keeps_readings()
    {
        $this->fakeDevices();
        $this->post('/trackers/smartthings/sync', ['token' => self::TOKEN]);

        $this->delete('/trackers/smartthings')->assertRedirect();

        $this->assertNull(Cache::get('smartthings-token'));
        $this->assertSame('LOW', Tracker::where('identifier', 'Y54281030610')->value('synced_battery_level'));
    }

    public function test_archived_trackers_are_hidden_and_can_be_restored()
    {
        $this->fakeDevices();
        $this->post('/trackers/smartthings/sync', ['token' => self::TOKEN]);
        $white = Tracker::where('identifier', 'Y54281030610')->sole();

        $this->post("/trackers/{$white->id}/archive")->assertRedirect('/trackers');

        $this->get('/trackers')->assertInertia(fn ($page) => $page->has('trackers', 2)->where('archivedCount', 1));
        $this->get('/trackers?archived=1')->assertInertia(fn ($page) => $page->has('trackers', 1)->where('trackers.0.is_archived', true));
        $this->get('/dashboard')->assertOk();

        // A sync updates it but doesn't un-archive it or duplicate it.
        $this->post('/trackers/smartthings/sync');
        $this->assertSame(3, Tracker::count());
        $this->assertTrue($white->fresh()->is_archived);

        $this->post("/trackers/{$white->id}/restore");
        $this->assertFalse($white->fresh()->is_archived);
    }

    public function test_expired_token_shows_a_clear_error_and_changes_nothing()
    {
        Http::fake(['api.smartthings.com/*' => Http::response(['error' => 'invalid_token'], 401)]);

        $this->post('/trackers/smartthings/sync', ['token' => self::TOKEN])
            ->assertSessionHasErrors(['token' => 'SmartThings didn’t accept that token — it may have expired (tokens last 24 hours). Make a new one and paste it again.']);

        $this->assertSame(0, Tracker::count());
        $this->assertNull(Cache::get('smartthings-token'));
    }

    public function test_token_is_never_sent_outside_smartthings()
    {
        Http::fake([
            'api.smartthings.com/v1/locations' => Http::response(['items' => []]),
            'api.smartthings.com/v1/devices' => Http::response(['items' => [], '_links' => ['next' => ['href' => 'https://evil.example/steal']]]),
        ]);

        $this->post('/trackers/smartthings/sync', ['token' => self::TOKEN])->assertRedirect('/trackers');

        Http::assertNotSent(fn (Request $r) => str_contains($r->url(), 'evil.example'));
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

    /** @param  list<array<string, mixed>>  $devices */
    /** @var array<int, array<string, mixed>> The tags SmartThings "has" right now. */
    private array $fakeDevices = [];

    private bool $fakedOnce = false;

    /**
     * SmartThings answers with just these tags. Calling it again swaps the tags: Laravel keeps
     * the first fake it was given, so the answer reads the current list each time.
     */
    private function fakeOnly(array $devices): void
    {
        $this->fakeDevices = $devices;

        if ($this->fakedOnce) {
            return;
        }

        $this->fakedOnce = true;
        Http::fake([
            'api.smartthings.com/v1/devices/*/geolocation/status' => Http::response(self::NO_POSITION),
            'api.smartthings.com/v1/locations/*/rooms/*' => Http::response(['roomId' => 'r1', 'name' => 'Front desk']),
            'api.smartthings.com/v1/locations/*' => Http::response(['locationId' => '6e72c1d4', 'name' => 'Remmo Office']),
            'api.smartthings.com/v1/locations' => Http::response(['items' => []]),
            'api.smartthings.com/v1/devices' => fn () => Http::response(['items' => $this->fakeDevices, '_links' => []]),
        ]);
    }

    public function test_a_smarttag3_is_recognised_and_gets_its_longer_battery_life()
    {
        $this->fakeOnly([$this->tag('d3', 'Tag v3', 'RF7L9K20F8XCYB', null, 1793745115, 'Tag3(UWB)')]);

        $this->post('/trackers/smartthings/sync', ['token' => self::TOKEN])->assertRedirect('/trackers');

        $tag = Tracker::sole();
        $this->assertSame(Tracker::SMARTTAG3, $tag->model);
        $this->assertSame(550, $tag->battery_life_days);
    }

    public function test_a_tag_synced_before_as_plain_smarttag_is_upgraded_keeping_its_mode()
    {
        $normal = Tracker::forceCreate(['label' => 'a', 'model' => Tracker::SMARTTAG, 'battery_type' => 'CR2032',
            'battery_life_days' => 500, 'warn_days_before' => 30, 'smartthings_device_id' => 'd1']);
        $saving = Tracker::forceCreate(['label' => 'b', 'model' => Tracker::SMARTTAG, 'battery_type' => 'CR2032',
            'battery_life_days' => 700, 'warn_days_before' => 30, 'smartthings_device_id' => 'd2']);
        $custom = Tracker::forceCreate(['label' => 'c', 'model' => Tracker::SMARTTAG, 'battery_type' => 'CR2032',
            'battery_life_days' => 420, 'warn_days_before' => 30, 'smartthings_device_id' => 'd3']);
        $picked = Tracker::forceCreate(['label' => 'd', 'model' => Tracker::SMARTTAG2, 'battery_type' => 'CR2032',
            'battery_life_days' => 500, 'warn_days_before' => 30, 'smartthings_device_id' => 'd4']);

        $this->fakeOnly([
            $this->tag('d1', 'a', 'S1', null, 1793745115, 'Tag3(UWB)'),
            $this->tag('d2', 'b', 'S2', null, 1793745115, 'Tag3(UWB)'),
            $this->tag('d3', 'c', 'S3', null, 1793745115, 'Tag3(UWB)'),
            $this->tag('d4', 'd', 'S4', null, 1793745115, 'Tag3(UWB)'),
        ]);

        $this->post('/trackers/smartthings/sync', ['token' => self::TOKEN])->assertRedirect('/trackers');

        $this->assertSame([Tracker::SMARTTAG3, 550], [$normal->fresh()->model, $normal->fresh()->battery_life_days]);
        $this->assertSame([Tracker::SMARTTAG3, 790], [$saving->fresh()->model, $saving->fresh()->battery_life_days]);
        $this->assertSame([Tracker::SMARTTAG3, 420], [$custom->fresh()->model, $custom->fresh()->battery_life_days]);
        // A model the user chose by hand is not overwritten.
        $this->assertSame([Tracker::SMARTTAG2, 500], [$picked->fresh()->model, $picked->fresh()->battery_life_days]);
    }

    public function test_smarttag_generation_is_read_from_the_factory_name()
    {
        $this->assertSame(Tracker::SMARTTAG3, Tracker::smartTagModelFrom('Tag3(UWB)'));
        $this->assertSame(Tracker::SMARTTAG3, Tracker::smartTagModelFrom('Galaxy SmartTag3'));
        $this->assertSame(Tracker::SMARTTAG3, Tracker::smartTagModelFrom(null, null, 'EI-T5900'));
        $this->assertSame(Tracker::SMARTTAG2, Tracker::smartTagModelFrom('Tag2(UWB)'));
        $this->assertSame(Tracker::SMARTTAG2, Tracker::smartTagModelFrom('EI-T5600'));
        $this->assertSame(Tracker::SMARTTAG, Tracker::smartTagModelFrom('SmartTag'));
        $this->assertSame(Tracker::SMARTTAG, Tracker::smartTagModelFrom(null));
        // The model number wins over a factory name that says something else.
        $this->assertSame(Tracker::SMARTTAG3, Tracker::smartTagModelFrom('EI-T5900', null, 'Tag2(UWB)'));
    }

    public function test_a_smarttag3_is_recognised_from_its_model_number_alone()
    {
        $tag = $this->tag('d3', 'Tag v3', 'RF7L9K20F8XCYB', ['level' => 'FULL', 'updated' => 1797604176], 1797604176, 'Tag');
        $tag['bleD2D']['metadata']['vendor'] = ['mnId' => '0AFD', 'setupId' => '461', 'modelName' => 'EI-T5900'];
        $tag['presentationId'] = 'IM-SmartTag3-BLE-UWB';
        $this->fakeOnly([$tag]);

        $this->post('/trackers/smartthings/sync', ['token' => self::TOKEN])->assertRedirect('/trackers');

        $this->assertSame([Tracker::SMARTTAG3, 550], [Tracker::sole()->model, Tracker::sole()->battery_life_days]);
    }

    public function test_a_deleted_tag_is_not_added_back_until_allowed_again()
    {
        $this->fakeOnly([$this->tag('d1', 'white tag', 'Y54281030610', null, 1793745115)]);
        $this->post('/trackers/smartthings/sync', ['token' => self::TOKEN]);
        $tag = Tracker::sole();

        $this->delete("/trackers/{$tag->id}")->assertRedirect('/trackers');
        $this->post('/trackers/smartthings/sync', ['token' => self::TOKEN]);
        $this->assertSame(0, Tracker::count());

        // Even reset and re-added in SmartThings (new device ID, same serial): still left out.
        $this->fakeOnly([$this->tag('d1-new', 'white tag', 'Y54281030610', null, 1793745115)]);
        $this->post('/trackers/smartthings/sync', ['token' => self::TOKEN]);
        $this->assertSame(0, Tracker::count());

        $ignored = \App\Models\IgnoredSmartThingsTag::sole();
        $this->delete("/trackers/ignored/{$ignored->id}")->assertRedirect();
        $this->post('/trackers/smartthings/sync', ['token' => self::TOKEN]);
        $this->assertSame('d1-new', Tracker::sole()->smartthings_device_id);
    }

    public function test_a_reset_tag_is_matched_by_its_serial_not_duplicated()
    {
        $this->fakeOnly([$this->tag('d1', 'white tag', 'Y54281030610', null, 1793745115)]);
        $this->post('/trackers/smartthings/sync', ['token' => self::TOKEN]);

        $this->fakeOnly([$this->tag('d1-after-reset', 'white tag', 'Y54281030610', null, 1793745115)]);
        $this->post('/trackers/smartthings/sync', ['token' => self::TOKEN]);

        $this->assertSame('d1-after-reset', Tracker::sole()->smartthings_device_id);
    }

    public function test_an_archived_tag_stays_archived_after_a_sync()
    {
        $this->fakeOnly([$this->tag('d1', 'white tag', 'Y54281030610', null, 1793745115)]);
        $this->post('/trackers/smartthings/sync', ['token' => self::TOKEN]);
        $tag = Tracker::sole();
        $this->post("/trackers/{$tag->id}/archive");

        $this->post('/trackers/smartthings/sync', ['token' => self::TOKEN]);

        $this->assertNotNull($tag->fresh()->archived_at);
        $this->assertSame(1, Tracker::count());
    }
}
