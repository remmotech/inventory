<?php

namespace App\Http\Controllers;

use App\Models\Item;
use App\Models\Location;
use App\Models\Rental;
use App\Models\StockCount;
use App\Models\StockCountLine;
use App\Services\ProductLookup;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;

/** Stock tools: counts, the reorder list, and moving items between locations by scanning. */
class StockToolsController extends Controller
{
    // ---------------------------------------------------------------- Reorder list

    /** Items at or under their low-stock minimum, with how many to order (up to twice the minimum). */
    public function reorder(): Response
    {
        return Inertia::render('items/reorder', ['items' => $this->reorderRows()]);
    }

    public function reorderExport(): StreamedResponse
    {
        $rows = $this->reorderRows();

        return response()->streamDownload(function () use ($rows) {
            $out = fopen('php://output', 'w');
            fputcsv($out, ['item', 'sku', 'brand', 'model', 'barcode', 'have', 'minimum', 'order', 'last price', 'estimated cost'], escape: '');

            foreach ($rows as $r) {
                fputcsv($out, array_map(fn ($v) => is_string($v) && preg_match('/^[=+\-@\t\r]/', $v) ? "'".$v : $v, [
                    $r['name'], $r['sku'], $r['brand'], $r['model_number'], $r['barcode'], $r['quantity'], $r['min_quantity'], $r['suggested'], $r['price'], $r['cost'],
                ]), escape: '');
            }

            fclose($out);
        }, 'reorder-'.now()->toDateString().'.csv', ['Content-Type' => 'text/csv; charset=UTF-8']);
    }

    /** @return list<array<string, mixed>> */
    private function reorderRows(): array
    {
        return Item::active()->lowStock()->with('location:id,name')->orderBy('name')
            ->get(['id', 'name', 'sku', 'brand', 'model_number', 'barcode', 'quantity', 'min_quantity', 'purchase_price', 'location_id'])
            ->map(function (Item $i) {
                $suggested = max(1, $i->min_quantity * 2 - $i->quantity);

                return [
                    'id' => $i->id,
                    'name' => $i->name,
                    'sku' => $i->sku,
                    'brand' => $i->brand,
                    'model_number' => $i->model_number,
                    'barcode' => $i->barcode,
                    'location' => $i->location?->name,
                    'quantity' => $i->quantity,
                    'min_quantity' => $i->min_quantity,
                    'suggested' => $suggested,
                    'price' => $i->purchase_price !== null ? (float) $i->purchase_price : null,
                    'cost' => $i->purchase_price !== null ? round($suggested * (float) $i->purchase_price, 2) : null,
                ];
            })->values()->all();
    }

    // ---------------------------------------------------------------- Move by scanning

    public function move(): Response
    {
        return Inertia::render('items/move', ['locations' => Location::options()]);
    }

    /** Scanned on the Move page: put this item in that location. */
    public function moveItem(Request $request, ProductLookup $lookup): JsonResponse
    {
        $data = $request->validate([
            'location_id' => ['nullable', 'integer', 'exists:locations,id'],
            'code' => ['required_without:item_id', 'nullable', 'string', 'max:2000'],
            'item_id' => ['nullable', 'integer', 'exists:items,id'],
        ]);

        $item = isset($data['item_id'])
            ? Item::find($data['item_id'])
            : (($found = $lookup->inInventory($data['code'])['existing']) ? Item::find($found['id']) : null);

        if (! $item) {
            return response()->json(['message' => 'That isn’t in your inventory.'], 404);
        }

        $from = $item->location_id;
        $item->forceFill(['location_id' => $data['location_id'] ?? null])->save(); // logged in Activity

        return response()->json([
            'item' => ['id' => $item->id, 'name' => $item->name],
            'from' => $from,
            'to' => $item->location_id,
            'same' => $from === $item->location_id,
        ]);
    }

    // ---------------------------------------------------------------- Stock counts

    public function counts(): Response
    {
        return Inertia::render('stock-counts/index', [
            'locations' => Location::options(),
            'counts' => StockCount::with(['location:id,name', 'user:id,name'])->withCount([
                'lines', 'lines as counted_count' => fn ($q) => $q->where('touched', true),
                'lines as off_count' => fn ($q) => $q->whereColumn('counted', '!=', 'expected'),
            ])->latest()->limit(50)->get()->map(fn (StockCount $c) => [
                'id' => $c->id,
                'location' => $c->location?->name ?? 'Everything',
                'user' => $c->user?->name,
                'status' => $c->status,
                'lines' => $c->lines_count,
                'counted' => $c->counted_count,
                'off' => $c->off_count,
                'at' => $c->created_at->toIso8601String(),
            ]),
        ]);
    }

    /** Start counting: list what should be on the shelves there. */
    public function startCount(Request $request): RedirectResponse
    {
        $data = $request->validate(['location_id' => ['nullable', 'integer', 'exists:locations,id']]);

        $count = DB::transaction(function () use ($data, $request) {
            $count = StockCount::create(['location_id' => $data['location_id'] ?? null, 'user_id' => $request->user()->id]);
            $out = $this->outNow();

            Item::active()
                ->when($count->location_id, fn ($q) => $q->where('location_id', $count->location_id))
                ->get(['id', 'quantity'])
                ->each(fn (Item $i) => $count->lines()->create([
                    'item_id' => $i->id,
                    'expected' => max(0, $i->quantity - ($out[$i->id] ?? 0)),
                ]));

            return $count;
        });

        return to_route('stock-counts.show', $count);
    }

    public function showCount(StockCount $count): Response
    {
        $count->load(['location:id,name', 'lines.item:id,name,sku,barcode,location_id,photo_path', 'lines.item.location:id,name']);

        return Inertia::render('stock-counts/show', [
            'count' => [
                'id' => $count->id,
                'location' => $count->location?->name ?? 'Everything',
                'location_id' => $count->location_id,
                'status' => $count->status,
                'lines' => $count->lines->sortBy(fn ($l) => mb_strtolower($l->item?->name ?? ''))->values()->map(fn (StockCountLine $l) => [
                    'id' => $l->id,
                    'item_id' => $l->item_id,
                    'name' => $l->item?->name ?? 'Deleted item',
                    'sku' => $l->item?->sku,
                    'photo_url' => $l->item?->photo_url,
                    'listed_at' => $l->item?->location?->name,
                    'expected' => $l->expected,
                    'counted' => $l->counted,
                    'touched' => $l->touched,
                    'extra' => $l->extra,
                ]),
            ],
        ]);
    }

    /** A scan while counting: one more of that item. */
    public function scanCount(Request $request, StockCount $count, ProductLookup $lookup): JsonResponse
    {
        abort_unless($count->status === 'open', 422, 'This count is finished.');
        $data = $request->validate(['code' => ['required', 'string', 'max:2000']]);
        $found = $lookup->inInventory($data['code'])['existing'];

        if (! $found) {
            return response()->json(['message' => 'Not in your inventory: '.$data['code']], 404);
        }

        $line = DB::transaction(function () use ($count, $found) {
            $line = $count->lines()->firstOrNew(['item_id' => $found['id']]);

            if (! $line->exists) {
                // Here, but not on this location's list.
                $line->fill(['expected' => 0, 'counted' => 0, 'extra' => true]);
            }

            $line->counted++;
            $line->touched = true;
            $line->save();

            return $line;
        });

        return response()->json(['line' => ['id' => $line->id, 'item_id' => $line->item_id, 'name' => $found['name'], 'counted' => $line->counted, 'expected' => $line->expected, 'extra' => $line->extra]]);
    }

    /** Typed count for one line (or +/-). */
    public function setCount(Request $request, StockCount $count, StockCountLine $line): JsonResponse
    {
        abort_unless($line->stock_count_id === $count->id, 404);
        abort_unless($count->status === 'open', 422, 'This count is finished.');
        $data = $request->validate(['counted' => ['required', 'integer', 'min:0', 'max:1000000']]);
        $line->update(['counted' => $data['counted'], 'touched' => true]);

        return response()->json(['line' => ['id' => $line->id, 'counted' => $line->counted]]);
    }

    /**
     * Finish: apply the counts (each counted item's quantity becomes what was counted plus
     * what's out on rent) or just close it without changing anything.
     */
    public function finishCount(Request $request, StockCount $count): RedirectResponse
    {
        abort_unless($count->status === 'open', 422, 'This count is finished.');
        $apply = $request->validate(['apply' => ['required', 'boolean'], 'uncounted_zero' => ['nullable', 'boolean']]);
        abort_if($apply['apply'] && $request->user()->isLimited(), 403, 'Only staff and admins can apply a count. Close it and ask one of them.');
        $changed = 0;

        DB::transaction(function () use ($count, $apply, &$changed) {
            if ($apply['apply']) {
                $out = $this->outNow();

                foreach ($count->lines()->with('item')->get() as $line) {
                    // Untouched lines: left alone, unless "not found = none there" was chosen.
                    if (! $line->touched && ! ($apply['uncounted_zero'] ?? false)) {
                        continue;
                    }

                    if (! $line->item || $line->extra || $line->counted === $line->expected) {
                        continue;
                    }

                    $line->item->quantity = $line->counted + ($out[$line->item_id] ?? 0);

                    if (! $line->item->is_low_stock) {
                        $line->item->low_stock_alerted_at = null;
                    }

                    $line->item->save();
                    $changed++;
                }
            }

            $count->forceFill(['status' => $apply['apply'] ? 'applied' : 'closed', 'finished_at' => now()])->save();
        });

        Inertia::flash('toast', ['type' => 'success', 'message' => $apply['apply']
            ? "Count applied: {$changed} item quantit".($changed === 1 ? 'y' : 'ies').' updated.'
            : 'Count closed without changes.']);

        return to_route('stock-counts.show', $count);
    }

    /** @return array<int, int> */
    private function outNow(): array
    {
        return Rental::active()->selectRaw('item_id, SUM(quantity) as qty')->groupBy('item_id')->pluck('qty', 'item_id')->map(fn ($q) => (int) $q)->all();
    }
}
