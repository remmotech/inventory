<?php

namespace Tests\Feature;

use App\Models\Item;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\Support\TestImages;
use Tests\TestCase;

class ItemPhotosTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        $this->actingAs(User::factory()->create());
        Storage::fake('public');
    }

    /** @return array<string, mixed> */
    private function base(array $extra = []): array
    {
        return $extra + ['name' => 'Tripod', 'quantity' => 1, 'status' => 'available'];
    }

    private function photo(string $name = 'a.jpg'): UploadedFile
    {
        return TestImages::upload($name);
    }

    public function test_upload_several_photos_first_is_the_cover()
    {
        $this->post('/items', $this->base([
            'photos_submitted' => 1,
            'photos' => [$this->photo('a.jpg'), $this->photo('b.jpg'), $this->photo('c.jpg')],
            'photo_order' => ['n:1', 'n:0', 'n:2'],
        ]))->assertRedirect();

        $item = Item::first();
        $this->assertCount(3, $item->photos);
        $this->assertSame($item->photos[0]->path, $item->photo_path);
        $this->assertSame([0, 1, 2], $item->photos->pluck('position')->all());
    }

    public function test_reorder_and_remove_on_edit()
    {
        $this->post('/items', $this->base([
            'photos_submitted' => 1,
            'photos' => [$this->photo('a.jpg'), $this->photo('b.jpg'), $this->photo('c.jpg')],
            'photo_order' => ['n:0', 'n:1', 'n:2'],
        ]));
        $item = Item::first();
        [$a, $b, $c] = $item->photos->all();

        // Make c the cover, drop b, add a new one.
        $this->put("/items/{$item->id}", $this->base([
            'photos_submitted' => 1,
            'photos' => [$this->photo('d.jpg')],
            'photo_order' => ["e:{$c->id}", "e:{$a->id}", 'n:0'],
        ]))->assertRedirect();

        $item->refresh()->load('photos');
        $this->assertSame([$c->id, $a->id], $item->photos->take(2)->pluck('id')->all());
        $this->assertCount(3, $item->photos);
        $this->assertSame($c->path, $item->photo_path);
        $this->assertModelMissing($b);
        Storage::disk('public')->assertMissing($b->path);
    }

    public function test_editing_other_fields_leaves_photos_alone()
    {
        $this->post('/items', $this->base(['photos_submitted' => 1, 'photos' => [$this->photo()], 'photo_order' => ['n:0']]));
        $item = Item::first();

        $this->put("/items/{$item->id}", $this->base(['name' => 'Big tripod']));

        $this->assertCount(1, $item->fresh()->photos);
    }

    public function test_at_most_five_photos()
    {
        $this->post('/items', $this->base([
            'photos_submitted' => 1,
            'photos' => array_map(fn ($i) => $this->photo("p{$i}.jpg"), range(1, 6)),
            'photo_order' => ['n:0', 'n:1', 'n:2', 'n:3', 'n:4', 'n:5'],
        ]))->assertSessionHasErrors();
    }

    public function test_removing_all_photos_clears_the_cover()
    {
        $this->post('/items', $this->base(['photos_submitted' => 1, 'photos' => [$this->photo()], 'photo_order' => ['n:0']]));
        $item = Item::first();

        $this->put("/items/{$item->id}", $this->base(['photos_submitted' => 1]));

        $this->assertCount(0, $item->fresh()->photos);
        $this->assertNull($item->fresh()->photo_path);
    }

    public function test_deleting_an_item_deletes_its_photo_files()
    {
        $this->post('/items', $this->base(['photos_submitted' => 1, 'photos' => [$this->photo()], 'photo_order' => ['n:0']]));
        $item = Item::first();
        $path = $item->photos->first()->path;

        $this->delete("/items/{$item->id}");

        Storage::disk('public')->assertMissing($path);
    }
}
