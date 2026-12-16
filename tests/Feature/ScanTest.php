<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Item;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class ScanTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        $this->actingAs(User::factory()->create());
        Cache::flush();
    }

    /** @param  array<string, mixed>  $extra */
    private function fakeUpcItemDb(array $extra = []): void
    {
        Http::fake($extra + [
            'api.upcitemdb.com/*' => Http::response([
                'code' => 'OK',
                'total' => 1,
                'items' => [[
                    'ean' => '0885909950805',
                    'title' => 'Apple AirTag 4 Pack',
                    'brand' => 'Apple',
                    'model' => 'MX542AM/A',
                    'description' => 'Keep track of your items.',
                    'category' => 'Electronics > GPS Trackers',
                    'images' => ['http://insecure.example/a.jpg', 'https://images.example/airtag.jpg'],
                ]],
            ]),
            '*' => Http::response('', 404),
        ]);
    }

    public function test_scan_page_loads()
    {
        $this->get('/scan')->assertOk();
    }

    public function test_barcode_found_online_fills_product_details()
    {
        $this->fakeUpcItemDb();
        Category::create(['name' => 'Trackers', 'color' => 'teal']);

        $this->getJson('/scan/lookup?code=0885909950805')
            ->assertOk()
            ->assertJson([
                'type' => 'barcode',
                'found' => true,
                'existing' => null,
                'source' => 'UPCitemdb',
                'product' => [
                    'name' => 'Apple AirTag 4 Pack',
                    'brand' => 'Apple',
                    'model_number' => 'MX542AM/A',
                    'image_url' => 'https://images.example/airtag.jpg',
                    'category' => 'GPS Trackers',
                ],
            ])
            ->assertJsonPath('product.category_id', Category::first()->id);
    }

    public function test_long_online_titles_are_shortened_and_the_full_title_kept()
    {
        $title = 'Brand New Apple AirTag 4 Pack - Bluetooth Tracker for Keys, Wallet, Luggage [2024 Newest]';
        Http::fake([
            'api.upcitemdb.com/*' => Http::response(['code' => 'OK', 'items' => [['title' => $title, 'brand' => 'Apple']]]),
            '*' => Http::response('', 404),
        ]);

        $this->getJson('/scan/lookup?code=0194253397168')
            ->assertJsonPath('product.name', 'Apple AirTag 4 Pack')
            ->assertJsonPath('product.full_name', $title)
            ->assertJsonPath('product.description', $title); // no description online → full title kept in notes
    }

    public function test_lookups_are_cached_so_rescans_do_not_use_the_daily_quota()
    {
        $this->fakeUpcItemDb();

        $this->getJson('/scan/lookup?code=0885909950805')->assertOk();
        $this->getJson('/scan/lookup?code=0885909950805')->assertOk();

        Http::assertSentCount(1);
    }

    public function test_spaces_and_dashes_in_a_typed_barcode_are_ignored()
    {
        $this->fakeUpcItemDb();

        $this->getJson('/scan/lookup?code='.urlencode('0 885909-950805'))
            ->assertJsonPath('code', '0885909950805');
    }

    public function test_falls_back_to_open_food_facts()
    {
        Http::fake([
            'api.upcitemdb.com/*' => Http::response(['code' => 'OK', 'total' => 0, 'items' => []]),
            'world.openfoodfacts.org/*' => Http::response([
                'status' => 1,
                'product' => ['product_name' => 'Sparkling Water', 'brands' => 'Acme, Other', 'quantity' => '500 ml'],
            ]),
            '*' => Http::response('', 404),
        ]);

        $this->getJson('/scan/lookup?code=3017620422003')
            ->assertJsonPath('found', true)
            ->assertJsonPath('source', 'Open Food Facts')
            ->assertJsonPath('product.name', 'Acme Sparkling Water 500 ml')
            ->assertJsonPath('product.full_name', 'Sparkling Water (500 ml)')
            ->assertJsonPath('product.brand', 'Acme');
    }

    public function test_daily_limit_is_reported_and_not_cached()
    {
        $reset = now()->addHours(3)->startOfMinute();

        Http::fake([
            'api.upcitemdb.com/*' => Http::response(['code' => 'EXCEED_LIMIT'], 429, ['X-RateLimit-Reset' => (string) $reset->timestamp]),
            '*' => Http::response('', 404),
        ]);

        $this->getJson('/scan/lookup?code=0885909950805')
            ->assertJsonPath('found', false)
            ->assertJsonPath('message', fn ($m) => str_contains($m, 'daily lookup limit'))
            ->assertJsonPath('limits.0.source', 'UPCitemdb')
            ->assertJsonPath('limits.0.reason', 'daily')
            ->assertJsonPath('limits.0.error', 'HTTP 429 EXCEED_LIMIT')
            ->assertJsonPath('limits.0.retry_at', $reset->toIso8601String());

        $this->assertNull(Cache::get('product-lookup:'.sha1('0885909950805')));
    }

    public function test_a_limited_service_is_skipped_until_it_resets()
    {
        Http::fake([
            'api.upcitemdb.com/*' => Http::response(['code' => 'TOO_FAST'], 429, ['X-RateLimit-Reset' => (string) now()->addMinutes(2)->timestamp]),
            '*' => Http::response('', 404),
        ]);

        $this->getJson('/scan/lookup?code=0885909950805')->assertJsonPath('limits.0.reason', 'burst');
        $this->getJson('/scan/lookup?code=0885909950812')->assertJsonPath('limits.0.source', 'UPCitemdb');

        // Asked UPCitemdb once; the second scan used the remembered limit instead.
        Http::assertSentCount(5);
        $this->assertCount(1, Http::recorded(fn ($r) => str_contains($r->url(), 'upcitemdb')));
    }

    public function test_open_food_facts_rate_limit_says_when_to_retry()
    {
        Http::fake([
            'api.upcitemdb.com/*' => Http::response(['code' => 'OK', 'total' => 0, 'items' => []]),
            'world.openfoodfacts.org/*' => Http::response('Too many requests', 429, ['Retry-After' => '60']),
            '*' => Http::response('', 404),
        ]);

        $this->getJson('/scan/lookup?code=3017620422003')
            ->assertJsonPath('found', false)
            ->assertJsonPath('limits.0.source', 'Open Food Facts')
            ->assertJsonPath('limits.0.reason', 'burst')
            ->assertJsonPath('limits.0.retry_at', fn ($at) => $at !== null);
    }

    public function test_scanning_a_known_barcode_finds_the_existing_item_without_going_online()
    {
        Http::fake();
        $item = Item::create(['name' => 'Drill', 'barcode' => '12345678', 'quantity' => 2, 'status' => 'available']);

        $this->getJson('/scan/lookup?code=12345678')
            ->assertJsonPath('existing.id', $item->id)
            ->assertJsonPath('existing.quantity', 2);

        Http::assertNothingSent();
    }

    public function test_scanning_this_apps_own_qr_label_finds_the_item()
    {
        Http::fake();
        $item = Item::create(['name' => 'Tripod', 'quantity' => 1, 'status' => 'available']);

        $this->getJson('/scan/lookup?code='.urlencode("https://inventory.test/items/{$item->id}"))
            ->assertJsonPath('existing.id', $item->id);
    }

    public function test_plain_text_qr_becomes_the_suggested_name()
    {
        Http::fake();

        $this->getJson('/scan/lookup?code='.urlencode('Tripod T-200'))
            ->assertJsonPath('type', 'text')
            ->assertJsonPath('product.name', 'Tripod T-200');
    }

    public function test_qr_links_to_private_addresses_are_not_fetched()
    {
        Http::fake();

        $this->getJson('/scan/lookup?code='.urlencode('http://127.0.0.1/admin'))
            ->assertJsonPath('type', 'url')
            ->assertJsonPath('found', false);

        Http::assertNothingSent();
    }

    public function test_create_form_is_prefilled_from_the_cached_lookup()
    {
        $this->fakeUpcItemDb();
        $this->getJson('/scan/lookup?code=0885909950805');

        $this->get('/items/create?barcode=0885909950805')
            ->assertOk()
            ->assertInertia(fn ($page) => $page
                ->component('items/form')
                ->where('prefill.barcode', '0885909950805')
                ->where('prefill.source', 'UPCitemdb')
                ->where('prefill.product.name', 'Apple AirTag 4 Pack'));

        Http::assertSentCount(1); // only the scan itself; the form reused the cached result
    }

    public function test_saving_downloads_the_online_photos_you_picked()
    {
        Storage::fake('public');
        config(['inventory.lookup.block_private_networks' => false]); // test host names don't resolve
        $png = UploadedFile::fake()->image('a.png', 10, 10)->getContent();
        Http::fake([
            'api.upcitemdb.com/*' => Http::response(['code' => 'OK', 'items' => [[
                'title' => 'Apple AirTag 4 Pack',
                'images' => ['https://images.example/1.jpg', 'https://images.example/2.jpg', 'https://images.example/3.jpg'],
            ]]]),
            'images.example/*' => Http::response($png, 200, ['Content-Type' => 'image/png']),
            '*' => Http::response('', 404),
        ]);

        $this->getJson('/scan/lookup?code=0885909950805')
            ->assertJsonPath('product.image_urls', ['https://images.example/1.jpg', 'https://images.example/2.jpg', 'https://images.example/3.jpg']);

        // Keep online photos #3 and #1, in that order (#3 = cover).
        $this->post('/items', [
            'name' => 'Apple AirTag 4 Pack',
            'barcode' => '0885909950805',
            'quantity' => 4,
            'status' => 'available',
            'photos_submitted' => 1,
            'photo_order' => ['o:2', 'o:0'],
        ])->assertRedirect();

        $item = Item::firstWhere('barcode', '0885909950805');
        $this->assertCount(2, $item->photos);
        $this->assertSame($item->photos[0]->path, $item->photo_path, 'cover mirrors the first photo');
        Storage::disk('public')->assertExists($item->photos[1]->path);
    }

    public function test_refresh_from_the_edit_form_asks_online_again_and_ignores_the_item_itself()
    {
        $this->fakeUpcItemDb();
        $item = Item::create(['name' => 'Old long name', 'barcode' => '0885909950805', 'quantity' => 7, 'status' => 'available']);

        // Normal scan: finds the existing item, no online call.
        $this->getJson('/scan/lookup?code=0885909950805')->assertJsonPath('existing.id', $item->id);
        Http::assertSentCount(0);

        // Refresh while editing that item: goes online, twice in a row (cache skipped).
        $this->getJson("/scan/lookup?code=0885909950805&fresh=1&item={$item->id}")
            ->assertJsonPath('existing', null)
            ->assertJsonPath('found', true)
            ->assertJsonPath('product.name', 'Apple AirTag 4 Pack');
        $this->getJson("/scan/lookup?code=0885909950805&fresh=1&item={$item->id}")->assertOk();

        Http::assertSentCount(2);
    }

    public function test_two_items_cannot_share_a_barcode()
    {
        Item::create(['name' => 'A', 'barcode' => '12345678', 'quantity' => 1, 'status' => 'available']);

        $this->post('/items', ['name' => 'B', 'barcode' => '12345678', 'quantity' => 1, 'status' => 'available'])
            ->assertSessionHasErrors('barcode');
    }
}
