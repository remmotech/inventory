<?php

namespace App\Http\Controllers;

use App\Models\Category;
use App\Models\Item;
use App\Models\Location;
use App\Services\ProductLookup;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;

class ItemController extends Controller
{
    public function index(Request $request): Response
    {
        $filters = $request->only(['search', 'category', 'location', 'status', 'low']);

        $items = Item::query()
            ->with(['category:id,name,color', 'location:id,name'])
            ->withCount('trackers')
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

    public function store(Request $request, ProductLookup $lookup): RedirectResponse
    {
        $data = $this->validated($request);
        $data['photo_path'] = $this->storePhoto($request);

        // No photo uploaded but the scan found one online? Download it.
        // We only use the image URL from our own cached lookup, never one sent by the browser.
        if (! $data['photo_path'] && $request->boolean('import_photo') && ! empty($data['barcode'])) {
            $imageUrl = $lookup->cachedOnly($data['barcode'])['product']['image_url'] ?? null;
            $data['photo_path'] = $imageUrl ? $lookup->downloadImage($imageUrl) : null;
        }

        $item = Item::create($data);

        Inertia::flash('toast', ['type' => 'success', 'message' => "“{$item->name}” added."]);

        return to_route('items.show', $item);
    }

    public function show(Item $item): Response
    {
        $item->load(['category:id,name,color', 'location', 'trackers']);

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
        return Inertia::render('items/form', $this->formOptions() + ['item' => $item]);
    }

    public function update(Request $request, Item $item, ProductLookup $lookup): RedirectResponse
    {
        $data = $this->validated($request, $item);

        if ($request->boolean('remove_photo') && $item->photo_path) {
            Storage::disk('public')->delete($item->photo_path);
            $data['photo_path'] = null;
        }

        if ($path = $this->storePhoto($request)) {
            if ($item->photo_path) {
                Storage::disk('public')->delete($item->photo_path);
            }
            $data['photo_path'] = $path;
        }

        // "Refresh info" chose the online photo: download it and replace the old one.
        if (! $request->hasFile('photo') && $request->boolean('import_photo') && ! empty($data['barcode'])) {
            $imageUrl = $lookup->cachedOnly($data['barcode'])['product']['image_url'] ?? null;

            if ($imageUrl && ($path = $lookup->downloadImage($imageUrl))) {
                if ($item->photo_path) {
                    Storage::disk('public')->delete($item->photo_path);
                }
                $data['photo_path'] = $path;
            }
        }

        $item->update($data);

        // Back above the threshold? Allow a future low-stock alert again.
        if (! $item->is_low_stock && $item->low_stock_alerted_at) {
            $item->forceFill(['low_stock_alerted_at' => null])->save();
        }

        Inertia::flash('toast', ['type' => 'success', 'message' => 'Item saved.']);

        return to_route('items.show', $item);
    }

    public function destroy(Item $item): RedirectResponse
    {
        if ($item->photo_path) {
            Storage::disk('public')->delete($item->photo_path);
        }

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
            'serial_number' => ['nullable', 'string', 'max:255'],
            'purchase_date' => ['nullable', 'date'],
            'purchase_price' => ['nullable', 'numeric', 'min:0'],
            'notes' => ['nullable', 'string', 'max:5000'],
            'photo' => ['nullable', 'image', 'max:5120'],
            'remove_photo' => ['nullable', 'boolean'],
            'import_photo' => ['nullable', 'boolean'],
        ], [
            'barcode.unique' => 'Another item already has this barcode.',
        ]);

        unset($data['photo'], $data['remove_photo'], $data['import_photo']);

        return $data;
    }

    private function storePhoto(Request $request): ?string
    {
        return $request->hasFile('photo') ? $request->file('photo')->store('items', 'public') : null;
    }
}
