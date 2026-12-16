<?php

namespace App\Http\Controllers;

use App\Models\Category;
use App\Models\Item;
use App\Models\Location;
use App\Services\ItemPhotos;
use App\Services\ProductLookup;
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

        return Inertia::render('items/form', $this->formOptions() + [
            'item' => null,
            'prefill' => $prefill,
        ]);
    }

    public function store(Request $request, ItemPhotos $photos): RedirectResponse
    {
        $data = $this->validated($request);
        $item = Item::create($data);
        $photos->sync($item, $request);

        Inertia::flash('toast', ['type' => 'success', 'message' => "“{$item->name}” added."]);

        return to_route('items.show', $item);
    }

    public function show(Item $item): Response
    {
        $item->load(['category:id,name,color', 'location', 'trackers' => fn ($q) => $q->whereNull('archived_at'), 'photos']);

        $rentals = $item->rentals()
            ->orderByRaw('returned_at is null desc')
            ->orderBy('due_at')
            ->limit(10)
            ->get();

        return Inertia::render('items/show', [
            'item' => $item,
            'locationPath' => $item->location?->path(),
            'rentals' => $rentals,
            'unitsOut' => (int) $item->rentals()->active()->sum('quantity'),
        ]);
    }

    public function edit(Item $item): Response
    {
        return Inertia::render('items/form', $this->formOptions() + ['item' => $item->load('photos')]);
    }

    public function update(Request $request, Item $item, ItemPhotos $photos): RedirectResponse
    {
        $data = $this->validated($request, $item);

        $item->update($data);
        $photos->sync($item, $request);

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
            'barcode' => ['nullable', 'string', 'max:191', Rule::unique('items', 'barcode')->ignore($item?->id)],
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
}
