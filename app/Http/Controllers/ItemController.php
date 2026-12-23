<?php

namespace App\Http\Controllers;

use App\Models\Activity;
use App\Models\Category;
use App\Models\Item;
use App\Models\ItemBarcode;
use App\Models\Location;
use App\Services\ItemDuplicates;
use App\Services\ItemPhotos;
use App\Services\ProductLookup;
use App\Support\Barcode;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;

class ItemController extends Controller
{
    public function index(Request $request): Response
    {
        $filters = $request->only(['search', 'category', 'location', 'status', 'low', 'type']);

        $items = Item::query()
            ->active()
            ->with(['category:id,name,color', 'location:id,name'])
            ->withCount(['trackers' => fn ($q) => $q->whereNull('archived_at')])
            ->when($filters['search'] ?? null, function ($q, $search) {
                $q->where(function ($q) use ($search) {
                    $q->where('name', 'like', "%{$search}%")
                        ->orWhere('sku', 'like', "%{$search}%")
                        ->orWhere('barcode', 'like', "%{$search}%")
                        ->orWhere('brand', 'like', "%{$search}%")
                        ->orWhere('serial_number', 'like', "%{$search}%");
                });
            })
            ->when($filters['category'] ?? null, fn ($q, $id) => $q->where('category_id', $id))
            ->when($filters['location'] ?? null, fn ($q, $id) => $q->where('location_id', $id))
            ->when($filters['status'] ?? null, fn ($q, $status) => $q->where('status', $status))
            ->when($filters['type'] ?? null, fn ($q, $type) => $q->where('type', $type))
            ->when($filters['low'] ?? null, fn ($q) => $q->lowStock())
            ->orderBy('name')
            ->paginate(25)
            ->withQueryString();

        return Inertia::render('items/index', [
            'items' => $items,
            'filters' => $filters,
            'categories' => Category::orderBy('name')->get(['id', 'name', 'color']),
            'locations' => Location::options(),
            'statuses' => Item::STATUSES,
            'types' => Item::TYPES,
        ]);
    }

    /**
     * New item form. After a scan, ?barcode=… pre-fills it from the lookup
     * the scanner just did (read from cache — no second online request).
     */
    public function create(Request $request, ProductLookup $lookup): Response
    {
        $barcode = $request->filled('barcode') ? $lookup->normalize((string) $request->query('barcode')) : null;
        $prefill = null;

        if ($barcode) {
            $hit = $lookup->cachedOnly($barcode);
            $prefill = [
                // Save whatever was scanned (UPC, QR text or QR link) so a re-scan finds this item.
                'barcode' => mb_strlen($barcode) <= 191 ? $barcode : null,
                'source' => $hit['source'] ?? null,
                'product' => $hit['product'] ?? null,
            ];

            // Plain-text QR codes: suggest the text as the name.
            if (! $hit && $lookup->typeOf($barcode) === 'text') {
                $prefill['product'] = ['name' => $barcode];
            }
        }

        // Came from scanning on the Sell or Rent page: preset the type and go back there after saving.
        $for = in_array($request->query('for'), ['sale', 'rental'], true) ? $request->query('for') : null;

        return Inertia::render('items/form', $this->formOptions() + [
            'item' => null,
            'prefill' => $prefill,
            'returnTo' => $for,
        ]);
    }

    public function store(Request $request, ItemPhotos $photos): RedirectResponse
    {
        $data = $this->validated($request);
        $item = Item::create($data);
        $photos->sync($item, $request);

        Inertia::flash('toast', ['type' => 'success', 'message' => "“{$item->name}” added."]);

        // Added while selling / renting out: go back to that form with the new item picked.
        return match ($request->input('return_to')) {
            'sale' => redirect()->to('/sales/create?item='.$item->id),
            'rental' => redirect()->to('/rentals/create?item='.$item->id),
            default => to_route('items.show', $item),
        };
    }

    /** Hide from lists, selling, renting and alerts; history, photos and barcodes are kept. */
    public function archive(Item $item): RedirectResponse
    {
        $item->forceFill(['archived_at' => now()])->save();
        Inertia::flash('toast', ['type' => 'success', 'message' => "“{$item->name}” archived. Find it under Settings → Archive."]);

        return to_route('items.index');
    }

    public function unarchive(Item $item): RedirectResponse
    {
        $item->forceFill(['archived_at' => null])->save();
        Inertia::flash('toast', ['type' => 'success', 'message' => "“{$item->name}” is back in the inventory."]);

        return back();
    }

    public function show(Item $item, ItemDuplicates $duplicates): Response
    {
        $item->load(['category:id,name,color', 'location', 'trackers' => fn ($q) => $q->whereNull('archived_at'), 'photos', 'barcodes:id,item_id,code']);

        $rentals = $item->rentals()
            ->orderByRaw('returned_at is null desc')
            ->orderBy('due_at')
            ->limit(10)
            ->get();

        return Inertia::render('items/show', [
            'item' => $item,
            'locationPath' => $item->location?->path(),
            // Who changed this item, newest first (the full log is Settings → Activity).
            'history' => Activity::with('user:id,name')->where('subject_type', 'item')->where('subject_id', $item->id)
                ->latest('id')->limit(20)->get()->map->present(),
            'rentals' => $rentals,
            'unitsOut' => (int) $item->rentals()->active()->sum('quantity'),
            'maintenance' => \App\Models\MaintenanceTask::where('item_id', $item->id)->orderBy('next_due')->get()
                ->map(fn ($t) => ['id' => $t->id, 'title' => $t->title, 'next_due' => $t->next_due->toDateString(), 'status' => $t->status]),
            'possibleDuplicates' => $duplicates->sameBarcode($item->barcode, $item->id)
                ->concat($duplicates->similarTo($item->name, $item->id))
                ->unique('id')->take(5)->values(),
        ]);
    }

    /**
     * "You may already have this": items with the same or nearly the same name.
     * Used while adding/editing an item.
     */
    public function similar(Request $request, ItemDuplicates $duplicates): JsonResponse
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'except' => ['nullable', 'integer'],
            'search' => ['nullable', 'boolean'],
            'barcode' => ['nullable', 'string', 'max:191'],
        ]);

        // search=1: plain search by name / SKU / barcode (for picking an item to merge).
        $items = $request->boolean('search')
            ? Item::query()
                ->when($data['except'] ?? null, fn ($q, $id) => $q->whereKeyNot($id))
                ->where(fn ($q) => $q->where('name', 'like', '%'.$data['name'].'%')
                    ->orWhere('sku', $data['name'])->orWhere('barcode', $data['name']))
                ->orderBy('name')->limit(10)->get()
            : $duplicates->sameBarcode($data['barcode'] ?? null, $data['except'] ?? null)
                ->concat($duplicates->similarTo($data['name'], $data['except'] ?? null))
                ->unique('id')->take(5)->values();

        return response()->json([
            'items' => $items
                ->map(fn (Item $i) => $i->only(['id', 'name', 'quantity', 'barcode', 'sku', 'type', 'photo_url', 'similarity', 'match'])),
        ]);
    }

    /** "Add to this item instead": bump its quantity and remember the scanned barcode. */
    public function addStock(Request $request, Item $item, ItemDuplicates $duplicates): RedirectResponse
    {
        $data = $request->validate([
            'quantity' => ['required', 'integer', 'min:1', 'max:1000000'],
            'barcode' => ['nullable', 'string', 'max:191'],
        ]);

        $before = $item->quantity;
        Activity::quietly(function () use ($item, $data, $duplicates) {
            $item->increment('quantity', $data['quantity']);
            $duplicates->addBarcode($item, $data['barcode'] ?? null);
        });
        Activity::record('stock_added', $item, ['quantity' => [$before, $item->quantity]],
            filled($data['barcode'] ?? null) ? "Scanned {$data['barcode']}" : null);

        Inertia::flash('toast', ['type' => 'success', 'message' => "Added {$data['quantity']} to {$item->name} — now {$item->quantity}."]);

        return to_route('items.show', $item);
    }

    /** Fold another item (a duplicate) into this one. */
    public function merge(Request $request, Item $item, ItemDuplicates $duplicates): RedirectResponse
    {
        $data = $request->validate([
            'duplicate_id' => ['required', 'integer', 'exists:items,id', Rule::notIn([$item->id])],
        ], ['duplicate_id.not_in' => 'Pick a different item to merge.']);

        $duplicate = Item::findOrFail($data['duplicate_id']);
        $name = $duplicate->name;
        $before = $item->quantity;
        Activity::quietly(fn () => $duplicates->merge($item, $duplicate));
        Activity::record('merged', $item, ['quantity' => [$before, $item->fresh()->quantity]], "Merged “{$name}” into this item");

        Inertia::flash('toast', ['type' => 'success', 'message' => "Merged “{$name}” into this item — quantity now {$item->fresh()->quantity}."]);

        return to_route('items.show', $item);
    }

    public function removeBarcode(Item $item, ItemBarcode $barcode): RedirectResponse
    {
        abort_unless($barcode->item_id === $item->id, 404);
        $barcode->delete();
        Activity::record('updated', $item, ['barcodes' => [$barcode->code, null]], 'Removed an extra barcode');

        return back();
    }

    public function edit(Item $item): Response
    {
        return Inertia::render('items/form', $this->formOptions() + ['item' => $item->load('photos')]);
    }

    public function update(Request $request, Item $item, ItemPhotos $photos): RedirectResponse
    {
        $data = $this->validated($request, $item);

        // The Limited role can't change what things cost.
        if ($request->user()->isLimited()) {
            unset($data['purchase_price'], $data['bought_tax_exempt']);
        }

        $had = ['price' => $item->purchase_price !== null, 'serial' => filled($item->serial_number), 'photo' => $item->photos()->exists()];
        $item->update($data);
        $photos->sync($item, $request);
        $this->pointsForDetails($request->user(), $item, $had);

        // Back above the threshold? Allow a future low-stock alert again.
        if (! $item->is_low_stock && $item->low_stock_alerted_at) {
            $item->forceFill(['low_stock_alerted_at' => null])->save();
        }

        Inertia::flash('toast', ['type' => 'success', 'message' => 'Item saved.']);

        return to_route('items.show', $item);
    }

    public function destroy(Item $item, ItemPhotos $photos): RedirectResponse
    {
        $photos->deleteAll($item);

        $item->delete();

        Inertia::flash('toast', ['type' => 'success', 'message' => 'Item deleted.']);

        return to_route('items.index');
    }

    /**
     * Quick +/- stock adjustment from the item page.
     */
    public function adjust(Request $request, Item $item): RedirectResponse
    {
        $request->validate(['delta' => ['required', 'integer', 'between:-100000,100000']]);

        $item->quantity = max(0, $item->quantity + (int) $request->input('delta'));

        if (! $item->is_low_stock) {
            $item->low_stock_alerted_at = null;
        }

        $item->save();

        return back();
    }

    /** Print QR labels for one or many items, in label-printer or sheet sizes. */
    public function labels(Request $request): Response
    {
        $ids = collect(explode(',', (string) $request->query('ids', '')))
            ->map(fn ($id) => (int) $id)->filter()
            // Kits are listed with negative ids (?kits=3 picks kit 3).
            ->merge(collect(explode(',', (string) $request->query('kits', '')))->map(fn ($id) => -(int) $id)->filter())
            ->values();

        return Inertia::render('items/labels', [
            'items' => Item::active()->with(['category:id,name', 'location:id,name'])
                ->orderBy('name')
                ->get(['id', 'name', 'sku', 'barcode', 'category_id', 'location_id'])
                ->map(fn (Item $i) => [
                    'id' => $i->id,
                    'name' => $i->name,
                    'code' => $i->sku ?: $i->barcode,
                    'category' => $i->category?->name,
                    'location' => $i->location?->name,
                    'url' => null,
                ])
                ->concat(\App\Models\Kit::orderBy('name')->get()->map(fn (\App\Models\Kit $k) => [
                    'id' => -$k->id,
                    'name' => "Kit: {$k->name}",
                    'code' => $k->code(),
                    'category' => 'Kit',
                    'location' => null,
                    'url' => "/kits/{$k->id}",
                ]))->values(),
            'selected' => $ids,
        ]);
    }

    /** @return array<string, mixed> */
    private function formOptions(): array
    {
        return [
            'types' => Item::TYPES,
            'categories' => Category::orderBy('name')->get(['id', 'name', 'color']),
            'locations' => Location::options(),
            'statuses' => Item::STATUSES,
        ];
    }

    /** @return array<string, mixed> */
    private function validated(Request $request, ?Item $item = null): array
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'sku' => ['nullable', 'string', 'max:100', Rule::unique('items', 'sku')->ignore($item?->id)],
            'barcode' => ['nullable', 'string', 'max:191', function (string $attribute, mixed $value, \Closure $fail) use ($item) {
                // Also catches the same code in another format (UPC-A vs EAN-13).
                $variants = Barcode::variants((string) $value);
                $taken = Item::whereIn('barcode', $variants)->when($item, fn ($q) => $q->whereKeyNot($item->id))->first()
                    ?? ItemBarcode::whereIn('code', $variants)->when($item, fn ($q) => $q->where('item_id', '!=', $item->id))->first()?->item;

                if ($taken) {
                    $fail("“{$taken->name}” already has this barcode.");
                }
            }],
            'brand' => ['nullable', 'string', 'max:255'],
            'model_number' => ['nullable', 'string', 'max:255'],
            'category_id' => ['nullable', 'exists:categories,id'],
            'location_id' => ['nullable', 'exists:locations,id'],
            'quantity' => ['required', 'integer', 'min:0'],
            'min_quantity' => ['nullable', 'integer', 'min:0'],
            'status' => ['required', Rule::in(Item::STATUSES)],
            'type' => ['nullable', Rule::in(Item::TYPES)],
            'bought_tax_exempt' => ['nullable', 'boolean'],
            'serial_number' => ['nullable', 'string', 'max:255'],
            'purchase_date' => ['nullable', 'date'],
            'warranty_until' => ['nullable', 'date'],
            'purchase_price' => ['nullable', 'numeric', 'min:0'],
            'notes' => ['nullable', 'string', 'max:5000'],
            // Photos: see App\Services\ItemPhotos for how photo_order works.
            'photos_submitted' => ['nullable', 'boolean'],
            'photos' => ['nullable', 'array', 'max:5'],
            'photos.*' => ['image', 'max:10240'],
            'photo_order' => ['nullable', 'array', 'max:5'],
            'photo_order.*' => ['string', 'regex:/^[eno]:\d+$/'],
        ], [
            'photos.*.image' => 'Each photo must be an image.',
            'photos.*.max' => 'Each photo must be under 10 MB.',
            'photos.max' => 'Up to 5 photos per item.',
            'barcode.unique' => 'Another item already has this barcode.',
        ]);

        unset($data['photos_submitted'], $data['photos'], $data['photo_order']);

        // Not sent (older forms / API): keep the current type, or "internal" for new items.
        foreach (['type', 'bought_tax_exempt'] as $key) {
            if (($data[$key] ?? null) === null) {
                unset($data[$key]);
            }
        }

        return $data;
    }

    /**
     * Gold points for filling in what an item was missing: a purchase price, a serial number,
     * a photo (once per item and detail, so deleting and re-adding doesn't pay again).
     *
     * @param  array{price: bool, serial: bool, photo: bool}  $had
     */
    private function pointsForDetails(\App\Models\User $user, Item $item, array $had): void
    {
        $now = ['price' => $item->purchase_price !== null, 'serial' => filled($item->serial_number), 'photo' => $item->photos()->exists()];

        foreach ($now as $detail => $has) {
            if ($has && ! $had[$detail]) {
                \App\Services\Points::award($user, \App\Services\Points::value('item_detail'), "item_{$detail}", 'item', $item->id);
            }
        }
    }
}
