<?php

namespace Tests\Feature;

use App\Models\Item;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ItemLabelsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        $this->actingAs(User::factory()->create());
    }

    public function test_the_labels_page_lists_active_items_and_preselects_the_asked_ones()
    {
        $cable = Item::create(['name' => 'HDMI cable 2m', 'quantity' => 10, 'min_quantity' => 0, 'status' => 'available', 'type' => 'internal']);
        $dock = Item::create(['name' => 'Dell dock', 'sku' => 'DK-1', 'quantity' => 1, 'min_quantity' => 0, 'status' => 'available', 'type' => 'sellable']);
        $old = Item::create(['name' => 'Old thing', 'quantity' => 1, 'min_quantity' => 0, 'status' => 'available', 'type' => 'internal']);
        $old->forceFill(['archived_at' => now()])->save();

        $this->get("/items/labels?ids={$cable->id},abc")->assertOk()->assertInertia(fn ($page) => $page
            ->component('items/labels')
            ->has('items', 2)
            ->where('items.0.name', 'Dell dock')
            ->where('items.0.code', 'DK-1')
            ->where('items.1.code', null)
            ->where('selected', [$cable->id]));
    }

    public function test_scanning_a_printed_label_finds_the_item_on_sell_and_rent()
    {
        $cable = Item::create(['name' => 'HDMI cable 2m', 'quantity' => 10, 'min_quantity' => 0, 'status' => 'available', 'type' => 'rentable']);

        $this->getJson('/scan/lookup?local=1&code='.urlencode("https://inventory.example.com/items/{$cable->id}"))
            ->assertOk()
            ->assertJsonPath('existing.id', $cable->id);
    }
}
