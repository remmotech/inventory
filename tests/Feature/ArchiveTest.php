<?php

namespace Tests\Feature;

use App\Models\IgnoredSmartThingsTag;
use App\Models\Item;
use App\Models\Tracker;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ArchiveTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        $this->actingAs(User::factory()->create());
    }

    public function test_an_archived_item_disappears_from_lists_and_comes_back_when_restored()
    {
        $item = Item::create(['name' => 'Old projector', 'quantity' => 1, 'min_quantity' => 2, 'status' => 'available', 'type' => 'sellable', 'barcode' => '012345678905']);

        $this->post("/items/{$item->id}/archive")->assertRedirect('/items');
        $this->assertNotNull($item->fresh()->archived_at);

        $this->get('/items')->assertInertia(fn ($page) => $page->has('items.data', 0));
        $this->get('/sales/create')->assertInertia(fn ($page) => $page->has('items', 0));
        $this->get('/dashboard')->assertInertia(fn ($page) => $page->where('stats.items', 0)->where('stats.low_stock', 0));
        // Still found by its barcode, marked archived (so scanning can say so).
        $this->getJson('/scan/lookup?local=1&code=012345678905')->assertJsonPath('existing.archived', true);
        // Its own page still opens.
        $this->get("/items/{$item->id}")->assertOk();

        $this->get('/settings/archive')->assertOk()->assertInertia(fn ($page) => $page
            ->component('settings/archive')->has('items', 1)->where('items.0.name', 'Old projector'));

        $this->post("/items/{$item->id}/unarchive")->assertRedirect();
        $this->assertNull($item->fresh()->archived_at);
        $this->get('/items')->assertInertia(fn ($page) => $page->has('items.data', 1));
    }

    public function test_settings_archive_lists_archived_trackers_and_deleted_tags()
    {
        Tracker::forceCreate(['label' => 'Old tag', 'model' => Tracker::SMARTTAG2, 'battery_type' => 'CR2032',
            'battery_life_days' => 500, 'warn_days_before' => 30, 'archived_at' => now()]);
        IgnoredSmartThingsTag::create(['device_id' => 'd1', 'serial' => 'Y1', 'label' => 'white tag']);

        $this->get('/settings/archive')->assertInertia(fn ($page) => $page
            ->has('trackers', 1)->where('trackers.0.label', 'Old tag')
            ->has('deletedTags', 1)->where('deletedTags.0.serial', 'Y1'));
    }
}
