<?php

namespace App\Services;

use App\Models\Category;
use App\Models\Item;
use App\Models\ItemBarcode;
use App\Support\Barcode;
use App\Support\ProductName;
use Carbon\CarbonImmutable;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Throwable;

/**
 * Turns a scanned code into product details.
 *
 * Order:
 *  1. Your own inventory (barcode or SKU match, or one of this app's QR labels).
 *  2. Product barcodes (UPC/EAN, 8–14 digits): UPCitemdb, then Open Food Facts,
 *     then Open Products Facts.
 *  3. QR codes holding a web link: the page's title, description and image.
 *  4. Anything else: the text itself becomes the suggested name.
 *
 * Online results are cached for a week so re-scans don't use up the free
 * UPCitemdb quota (100 lookups/day without a key).
 */
class ProductLookup
{
    /**
     * @return array{
     *     code: string,
     *     type: 'barcode'|'url'|'text',
     *     existing: array{id: int, name: string, type: string, quantity: int, url: string}|null,
     *     found: bool,
     *     source: string|null,
     *     product: array{name: ?string, full_name: ?string, brand: ?string, model_number: ?string, description: ?string, image_url: ?string, image_urls: array<int, string>, category: ?string, category_id: ?int, link: ?string},
     *     message: string|null
     * }
     */
    public function lookup(string $code, bool $fresh = false, ?int $ignoreItemId = null): array
    {
        $code = $this->normalize($code);
        $type = $this->typeOf($code);

        // "Refresh info" on an item: ask the online sources again, and don't
        // report the item being edited as "already in your inventory".
        if ($fresh) {
            Cache::forget($this->cacheKey($code));
        }

        // One of this app's kit labels.
        if ($kit = $this->findKit($code)) {
            return ['code' => $code, 'type' => $type, 'existing' => null, 'kit' => $kit, 'found' => false, 'source' => null,
                'product' => $this->emptyProduct(), 'message' => null, 'limits' => []];
        }

        $existing = $this->findExisting($code);

        if ($existing && $existing['id'] === $ignoreItemId) {
            $existing = null;
        }

        $result = [
            'code' => $code,
            'type' => $type,
            'existing' => $existing,
            'found' => false,
            'source' => null,
            'product' => $this->emptyProduct(),
            'message' => null,
            'limits' => [],
        ];

        if ($result['existing']) {
            return $result;
        }

        $online = match ($type) {
            'barcode' => $this->cached($code, fn () => $this->lookupBarcode($code)),
            'url' => $this->cached($code, fn () => $this->lookupUrl($code)),
            default => null,
        };

        if ($online && ($online['found'] ?? false)) {
            $result['found'] = true;
            $result['source'] = $online['source'];
            $result['product'] = $this->withShortName(array_merge($this->emptyProduct(), $online['product']));
        } elseif ($online && isset($online['message'])) {
            $result['message'] = $online['message'];
            $result['limits'] = $online['limits'] ?? [];
        }

        if ($type === 'text' && $code !== '') {
            // Plain text QR codes (e.g. "Tripod T-200"): use the text as a starting name.
            $result['product']['name'] = Str::limit($code, 120, '');
        }

        $result['product']['category_id'] = $this->matchCategory($result['product']['category']);

        return $result;
    }

    /**
     * The cached online result for a code (used when the item form opens), without hitting the APIs again.
     *
     * @return array<string, mixed>|null
     */
    public function cachedOnly(string $code): ?array
    {
        $code = $this->normalize($code);
        $hit = Cache::get($this->cacheKey($code));

        if (! $hit || ! ($hit['found'] ?? false)) {
            return null;
        }

        $product = $this->withShortName(array_merge($this->emptyProduct(), $hit['product']));
        $product['category_id'] = $this->matchCategory($product['category']);

        return ['source' => $hit['source'], 'product' => $product];
    }

    public function normalize(string $code): string
    {
        $code = trim(preg_replace('/[\x00-\x1F\x7F]/u', '', $code) ?? '');

        // "0 12345 67890 5" or "012345-678905" → digits only, for product barcodes.
        $digits = preg_replace('/[\s-]/', '', $code) ?? '';
        if (preg_match('/^\d{8,14}$/', $digits)) {
            return $digits;
        }

        return Str::limit($code, 1000, '');
    }

    /** @return 'barcode'|'url'|'text' */
    public function typeOf(string $code): string
    {
        if (preg_match('/^\d{8,14}$/', $code)) {
            return 'barcode';
        }

        if (filter_var($code, FILTER_VALIDATE_URL) && preg_match('#^https?://#i', $code)) {
            return 'url';
        }

        return 'text';
    }

    /**
     * Only check this inventory (no online lookup) — used when scanning on the Sell and Rent pages.
     *
     * @return array{code: string, type: string, existing: array<string, mixed>|null}
     */
    public function inInventory(string $code): array
    {
        $code = $this->normalize($code);

        return ['code' => $code, 'type' => $this->typeOf($code), 'existing' => $this->findExisting($code), 'kit' => $this->findKit($code)];
    }

    /**
     * A kit label: ".../kits/{id}" (its QR) or "KIT-{id}" (printed under it).
     *
     * @return array{id: int, name: string, items: int, url: string}|null
     */
    private function findKit(string $code): ?array
    {
        if (! preg_match('#(?:/kits/|^KIT-)(\d+)/?$#i', trim($code), $m)) {
            return null;
        }

        $kit = \App\Models\Kit::withCount('items')->find((int) $m[1]);

        return $kit ? ['id' => $kit->id, 'name' => $kit->name, 'items' => $kit->items_count, 'url' => "/kits/{$kit->id}"] : null;
    }

    /**
     * @return array{id: int, name: string, type: string, quantity: int, url: string}|null
     */
    private function findExisting(string $code): ?array
    {
        // This app's own QR labels encode ".../items/{id}".
        if (preg_match('#/items/(\d+)/?$#', $code, $m)) {
            $item = Item::find((int) $m[1]);
        } else {
            // 766623561792 (UPC-A) and 0766623561792 (EAN-13) are the same barcode.
            $variants = Barcode::variants($code);
            $item = Item::whereIn('barcode', $variants)->orWhere('sku', $code)->first()
                ?? ItemBarcode::whereIn('code', $variants)->first()?->item;
        }

        return $item ? [
            'id' => $item->id,
            'name' => $item->name,
            'type' => $item->type,
            'quantity' => $item->quantity,
            'archived' => $item->archived_at !== null,
            'url' => "/items/{$item->id}",
        ] : null;
    }

    /**
     * @param  callable(): ?array<string, mixed>  $fetch
     * @return array<string, mixed>|null
     */
    private function cached(string $code, callable $fetch): ?array
    {
        $key = $this->cacheKey($code);

        if (($hit = Cache::get($key)) !== null) {
            return $hit;
        }

        $result = $fetch();

        // Only cache real answers, not "limit reached" or network errors.
        if ($result !== null && ! ($result['temporary'] ?? false)) {
            Cache::put($key, $result, now()->addDays(7));
        }

        return $result;
    }

    private function cacheKey(string $code): string
    {
        return 'product-lookup:'.sha1($code);
    }

    /** @return array<string, mixed> */
    private function lookupBarcode(string $code): array
    {
        $limits = [];

        foreach (['upcItemDb' => 'UPCitemdb', 'openFoodFacts' => 'Open Food Facts', 'openProductsFacts' => 'Open Products Facts'] as $provider => $label) {
            try {
                // Still blocked from an earlier "too many requests"? Don't call again:
                // UPCitemdb pushes the reset time further out if you keep calling.
                if ($blocked = Cache::get($this->limitKey($label))) {
                    throw LookupLimitReached::fromArray($blocked);
                }

                $found = $this->{$provider}($code);
            } catch (LookupLimitReached $e) {
                $this->rememberLimit($e);
                $limits[] = $e->toArray();

                continue;
            } catch (Throwable $e) {
                Log::warning("Product lookup via {$provider} failed: {$e->getMessage()}");

                continue;
            }

            if ($found) {
                return ['found' => true] + $found;
            }
        }

        if ($limits) {
            $checked = count($limits) < 3 ? " The other sources were checked and didn't have this code." : '';

            return [
                'found' => false,
                'temporary' => true,
                'limits' => $limits,
                'message' => implode(' ', array_column($limits, 'message')).$checked.' You can fill in the details yourself meanwhile.',
            ];
        }

        return [
            'found' => false,
            'message' => 'No details found online for this code. Fill them in yourself.',
        ];
    }

    private function limitKey(string $source): string
    {
        return 'lookup-limit:'.Str::slug($source);
    }

    /** Remember a limit until it resets, so scans skip that service meanwhile. */
    private function rememberLimit(LookupLimitReached $e): void
    {
        if (Cache::has($this->limitKey($e->source))) {
            return;
        }

        $until = $e->retryAt ?? match ($e->reason) {
            LookupLimitReached::DAILY => now()->addHour(), // unknown reset time: check again in an hour
            default => now()->addMinute(),
        };

        if ($until->isFuture()) {
            Cache::put($this->limitKey($e->source), $e->toArray(), $until);
        }
    }

    /** Reset time from X-RateLimit-Reset (unix time) or Retry-After (seconds or a date). */
    private function retryAt(Response $response): ?CarbonImmutable
    {
        $reset = $response->header('X-RateLimit-Reset');

        if (is_numeric($reset) && (int) $reset > 0) {
            $at = (int) $reset > 1_000_000_000
                ? CarbonImmutable::createFromTimestamp((int) $reset)
                : CarbonImmutable::now()->addSeconds((int) $reset);

            return $at->isFuture() && $at->lt(now()->addDays(2)) ? $at : null;
        }

        $after = $response->header('Retry-After');

        if (is_numeric($after)) {
            return CarbonImmutable::now()->addSeconds(max(1, (int) $after));
        }

        if ($after !== '') {
            try {
                $at = CarbonImmutable::parse($after);

                return $at->isFuture() ? $at : null;
            } catch (Throwable) {
                return null;
            }
        }

        return null;
    }

    /** @return array{source: string, product: array<string, mixed>}|null */
    private function upcItemDb(string $code): ?array
    {
        $key = config('services.upcitemdb.key');
        $endpoint = $key
            ? 'https://api.upcitemdb.com/prod/v1/lookup'
            : 'https://api.upcitemdb.com/prod/trial/lookup';

        $response = $this->http()
            ->withHeaders($key ? ['user_key' => $key, 'key_type' => config('services.upcitemdb.key_type', '3scale')] : [])
            ->get($endpoint, ['upc' => $code]);

        if ($response->status() === 429) {
            // UPCitemdb: {"code":"EXCEED_LIMIT"} = daily limit, {"code":"TOO_FAST"} = burst limit.
            $error = (string) ($response->json('code') ?? '');
            $reason = $error === 'TOO_FAST' ? LookupLimitReached::BURST : LookupLimitReached::DAILY;
            $retryAt = $this->retryAt($response)
                ?? ($reason === LookupLimitReached::BURST ? CarbonImmutable::now()->addMinute() : null);

            throw new LookupLimitReached('UPCitemdb', $reason, $retryAt, $error ?: null);
        }

        $item = $response->successful() ? ($response->json('items.0') ?? null) : null;

        if (! $item || empty($item['title'])) {
            return null;
        }

        return [
            'source' => 'UPCitemdb',
            'product' => [
                'name' => $this->clean($item['title']),
                'brand' => $this->clean($item['brand'] ?? null),
                'model_number' => $this->clean($item['model'] ?? null),
                'description' => $this->clean($item['description'] ?? null, 2000),
                'image_urls' => $this->httpsImages($item['images'] ?? []),
                'category' => $this->lastCategory($item['category'] ?? null, '>'),
                'link' => null,
            ],
        ];
    }

    /** @return array{source: string, product: array<string, mixed>}|null */
    private function openFoodFacts(string $code): ?array
    {
        return $this->openFacts('https://world.openfoodfacts.org', 'Open Food Facts', $code);
    }

    /** @return array{source: string, product: array<string, mixed>}|null */
    private function openProductsFacts(string $code): ?array
    {
        return $this->openFacts('https://world.openproductsfacts.org', 'Open Products Facts', $code);
    }

    /** @return array{source: string, product: array<string, mixed>}|null */
    private function openFacts(string $base, string $label, string $code): ?array
    {
        $response = $this->http()->get("{$base}/api/v2/product/{$code}.json", [
            'fields' => 'product_name,generic_name,brands,quantity,categories,image_front_url,image_url',
        ]);

        // Open Food Facts limits per minute (429), and answers 503 when overloaded.
        if (in_array($response->status(), [429, 503], true)) {
            throw new LookupLimitReached(
                $label,
                $response->status() === 429 ? LookupLimitReached::BURST : LookupLimitReached::BUSY,
                $this->retryAt($response) ?? CarbonImmutable::now()->addMinute(),
                null,
                $response->status(),
            );
        }

        $p = $response->successful() && (int) $response->json('status') === 1 ? $response->json('product') : null;

        if (! $p || empty($p['product_name'])) {
            return null;
        }

        $name = trim($p['product_name'].(! empty($p['quantity']) ? " ({$p['quantity']})" : ''));

        return [
            'source' => $label,
            'product' => [
                'name' => $this->clean($name),
                'brand' => $this->clean(Str::before($p['brands'] ?? '', ',') ?: null),
                'model_number' => null,
                'description' => $this->clean($p['generic_name'] ?? null, 2000),
                'image_urls' => $this->httpsImages([$p['image_front_url'] ?? null, $p['image_url'] ?? null]),
                'category' => $this->lastCategory($p['categories'] ?? null, ','),
                'link' => "{$base}/product/{$code}",
            ],
        ];
    }

    /**
     * QR code with a web link → read the page's title / description / image.
     *
     * @return array<string, mixed>
     */
    private function lookupUrl(string $url): array
    {
        $none = ['found' => false, 'message' => 'This QR code is a web link, but no product details could be read from the page.'];

        if (! $this->isPublicUrl($url)) {
            return $none;
        }

        try {
            $response = $this->http()->get($url);
        } catch (Throwable) {
            return $none + ['temporary' => true];
        }

        if (! $response->successful() || ! str_contains((string) $response->header('Content-Type'), 'html')) {
            return $none;
        }

        $html = substr($response->body(), 0, 500_000);
        $meta = fn (string $prop) => $this->metaTag($html, $prop);

        $title = $meta('og:title') ?? $meta('twitter:title') ?? $this->titleTag($html);

        if (! $title) {
            return $none;
        }

        $image = $meta('og:image') ?? $meta('twitter:image');

        return [
            'found' => true,
            'source' => parse_url($url, PHP_URL_HOST) ?: 'Web page',
            'product' => [
                'name' => $this->clean($title),
                'brand' => $this->clean($meta('og:site_name') ?? $meta('product:brand')),
                'model_number' => null,
                'description' => $this->clean($meta('og:description') ?? $meta('description'), 2000),
                'image_urls' => $this->httpsImages([$image]),
                'category' => null,
                'link' => $url,
            ],
        ];
    }

    /**
     * Download a product image found by a lookup and store it as the item's photo.
     * Only called with an image_url that came from our own cached lookup result.
     */
    public function downloadImage(string $url): ?string
    {
        if (! str_starts_with($url, 'https://') || ! $this->isPublicUrl($url)) {
            return null;
        }

        try {
            $response = $this->http()->timeout(10)->get($url);
        } catch (Throwable) {
            return null;
        }

        $type = strtolower((string) $response->header('Content-Type'));
        $ext = match (true) {
            str_contains($type, 'jpeg'), str_contains($type, 'jpg') => 'jpg',
            str_contains($type, 'png') => 'png',
            str_contains($type, 'webp') => 'webp',
            str_contains($type, 'gif') => 'gif',
            default => null,
        };

        $body = $response->body();

        if (! $response->successful() || ! $ext || strlen($body) > 5 * 1024 * 1024 || @getimagesizefromstring($body) === false) {
            return null;
        }

        $path = 'items/'.Str::random(32).'.'.$ext;
        Storage::disk('public')->put($path, $body);

        return $path;
    }

    private function http(): PendingRequest
    {
        return Http::timeout(6)
            ->connectTimeout(4)
            ->acceptJson()
            ->withUserAgent(config('app.name', 'Inventory').'/1.0 (inventory app)')
            ->withOptions(['allow_redirects' => [
                'max' => 3,
                'protocols' => ['https', 'http'],
                // Never follow a redirect into this machine or the local network.
                'on_redirect' => function ($request, $response, $uri): void {
                    if (! $this->isPublicUrl((string) $uri)) {
                        throw new \RuntimeException('Redirect to a private address blocked.');
                    }
                },
            ]]);
    }

    /** Block links to this machine or the local network. */
    private function isPublicUrl(string $url): bool
    {
        $host = parse_url($url, PHP_URL_HOST);

        if (! $host || ! preg_match('#^https?://#i', $url)) {
            return false;
        }

        if (! config('inventory.lookup.block_private_networks', true)) {
            return true;
        }

        $ips = filter_var($host, FILTER_VALIDATE_IP) ? [$host] : (gethostbynamel($host) ?: []);

        if ($ips === []) {
            return false;
        }

        foreach ($ips as $ip) {
            if (! filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE)) {
                return false;
            }
        }

        return true;
    }

    private function metaTag(string $html, string $name): ?string
    {
        $n = preg_quote($name, '/');
        $patterns = [
            '/<meta[^>]+(?:property|name)\s*=\s*["\']'.$n.'["\'][^>]*content\s*=\s*["\']([^"\']*)["\']/i',
            '/<meta[^>]+content\s*=\s*["\']([^"\']*)["\'][^>]*(?:property|name)\s*=\s*["\']'.$n.'["\']/i',
        ];

        foreach ($patterns as $p) {
            if (preg_match($p, $html, $m) && trim($m[1]) !== '') {
                return html_entity_decode(trim($m[1]), ENT_QUOTES | ENT_HTML5);
            }
        }

        return null;
    }

    private function titleTag(string $html): ?string
    {
        return preg_match('/<title[^>]*>(.*?)<\/title>/is', $html, $m)
            ? html_entity_decode(trim(strip_tags($m[1])), ENT_QUOTES | ENT_HTML5) ?: null
            : null;
    }

    /**
     * Up to 5 distinct https image links.
     *
     * @param  array<int, mixed>  $images
     * @return array<int, string>
     */
    private function httpsImages(array $images): array
    {
        $out = [];

        foreach ($images as $img) {
            if (is_string($img) && str_starts_with($img, 'https://') && ! in_array($img, $out, true)) {
                $out[] = $img;
            }

            if (count($out) >= 5) {
                break;
            }
        }

        return $out;
    }

    private function lastCategory(?string $path, string $separator): ?string
    {
        if (! $path) {
            return null;
        }

        $parts = array_values(array_filter(array_map('trim', explode($separator, $path))));
        $last = end($parts) ?: null;

        // Open Food Facts tags look like "en:snacks".
        return $last ? $this->clean(Str::after($last, ':')) : null;
    }

    /**
     * Online titles are often 20+ words of keywords. Keep a short name and the full one.
     *
     * @param  array<string, mixed>  $product
     * @return array<string, mixed>
     */
    private function withShortName(array $product): array
    {
        $full = $product['name'] ?? null;
        $short = ProductName::shorten($full, $product['brand'] ?? null);

        $product['full_name'] = $full;
        $product['name'] = $short ?? $full;

        // Older cached results have a single image_url; newer ones a list.
        $urls = $product['image_urls'] ?? [];
        if ($urls === [] && ! empty($product['image_url'])) {
            $urls = [$product['image_url']];
        }
        $product['image_urls'] = array_values($urls);
        $product['image_url'] = $urls[0] ?? null;

        // Nothing else describes it? Keep the full title in the notes so no detail is lost.
        if (empty($product['description']) && $full && $short !== $full) {
            $product['description'] = $full;
        }

        return $product;
    }

    /** Find one of your categories whose name matches the suggested one. */
    private function matchCategory(?string $suggested): ?int
    {
        if (! $suggested) {
            return null;
        }

        $s = Str::lower($suggested);

        foreach (Category::all(['id', 'name']) as $cat) {
            $c = Str::lower($cat->name);
            if ($c === $s || str_contains($s, $c) || str_contains($c, $s) || str_contains($c, Str::singular($s))) {
                return $cat->id;
            }
        }

        return null;
    }

    private function clean(?string $value, int $limit = 255): ?string
    {
        if ($value === null) {
            return null;
        }

        $value = trim(preg_replace('/\s+/u', ' ', strip_tags($value)) ?? '');

        return $value === '' ? null : Str::limit($value, $limit, '');
    }

    /** @return array<string, null> */
    private function emptyProduct(): array
    {
        return [
            'name' => null, 'full_name' => null, 'brand' => null, 'model_number' => null, 'description' => null,
            'image_url' => null, 'image_urls' => [], 'category' => null, 'category_id' => null, 'link' => null,
        ];
    }
}
