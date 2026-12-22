<?php

namespace App\Http\Controllers;

use App\Models\Customer;
use App\Models\Item;
use App\Models\Kit;
use App\Models\Rental;
use App\Services\Bookings;
use App\Services\CustomerResolver;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

/** Kits: sets of rentable items rented out and returned together. */
class KitController extends Controller
{
    public function index(): Response
    {
        $out = $this->outNow();

        return Inertia::render('kits/index', [
            'kits' => Kit::with('items:id,name,quantity')->orderBy('name')->get()
                ->map(fn (Kit $k) => $this->present($k, $out)),
        ]);
    }

    public function create(): Response
    {
        return Inertia::render('kits/form', ['kit' => null, 'items' => $this->rentableItems()]);
    }

    public function store(Request $request): RedirectResponse
    {
        $kit = DB::transaction(function () use ($request) {
            [$data, $items] = $this->validated($request);
            $kit = Kit::create($data);
            $kit->items()->sync($items);

            return $kit;
        });
        Inertia::flash('toast', ['type' => 'success', 'message' => "Kit “{$kit->name}” saved. Print its label to rent it out with one scan."]);

        return to_route('kits.show', $kit);
    }

    public function show(Kit $kit): Response
    {
        $kit->load('items:id,name,quantity,sku');

        return Inertia::render('kits/show', [
            'kit' => $this->present($kit, $this->outNow()),
            'labelUrl' => url("/kits/{$kit->id}"),
            'customers' => Customer::pickerOptions(),
            'rentals' => Rental::where('kit_id', $kit->id)->whereNull('returned_at')->with('item:id,name')
                ->orderBy('due_at')->get(['id', 'item_id', 'quantity', 'customer_name', 'due_at', 'returned_at', 'batch', 'rented_at']),
        ]);
    }

    public function edit(Kit $kit): Response
    {
        $kit->load('items:id,name');

        return Inertia::render('kits/form', [
            'kit' => ['id' => $kit->id, 'name' => $kit->name, 'notes' => $kit->notes,
                'items' => $kit->items->map(fn ($i) => ['item_id' => $i->id, 'quantity' => $i->pivot->quantity])->values()],
            'items' => $this->rentableItems($kit),
        ]);
    }

    public function update(Request $request, Kit $kit): RedirectResponse
    {
        DB::transaction(function () use ($request, $kit) {
            [$data, $items] = $this->validated($request);
            $kit->update($data);
            $kit->items()->sync($items);
        });
        Inertia::flash('toast', ['type' => 'success', 'message' => 'Kit saved.']);

        return to_route('kits.show', $kit);
    }

    public function destroy(Kit $kit): RedirectResponse
    {
        $kit->delete(); // rentals keep their items; they just stop being linked to the kit
        Inertia::flash('toast', ['type' => 'success', 'message' => "Kit “{$kit->name}” deleted."]);

        return to_route('kits.index');
    }

    /** Rent the whole kit out: one rental per item, all or nothing. */
    public function rent(Request $request, Kit $kit, CustomerResolver $customers): RedirectResponse
    {
        $data = $request->validate([
            'customer_id' => ['nullable', 'exists:customers,id'],
            'customer_name' => ['required_without:customer_id', 'nullable', 'string', 'max:255'],
            'customer_phone' => ['nullable', 'string', 'max:50'],
            'customer_email' => ['nullable', 'email', 'max:255'],
            'rented_at' => ['required', 'date'],
            'due_at' => ['required', 'date', 'after_or_equal:rented_at'],
            'price' => ['nullable', 'numeric', 'min:0'],
            'deposit' => ['nullable', 'numeric', 'min:0'],
            'notes' => ['nullable', 'string', 'max:5000'],
            'out_condition' => ['nullable', 'string', 'max:2000'],
        ], ['customer_name.required_without' => 'Choose a customer or type a name.']);

        $kit->load('items');

        if ($kit->items->isEmpty()) {
            throw ValidationException::withMessages(['kit' => 'This kit has no items yet.']);
        }

        $customer = $customers->resolve($data['customer_id'] ?? null, $data['customer_name'] ?? null,
            ['phone' => $data['customer_phone'] ?? null, 'email' => $data['customer_email'] ?? null]);

        if ($customer) {
            $data['customer_id'] = $customer->id;
            $data['customer_name'] = $customer->name;
            $data['customer_phone'] = ($data['customer_phone'] ?? null) ?: $customer->phone;
            $data['customer_email'] = ($data['customer_email'] ?? null) ?: $customer->email;
        }

        $batch = (string) Str::uuid();
        $warnings = collect();

        DB::transaction(function () use ($kit, $data, $batch, &$warnings) {
            $short = [];

            foreach ($kit->items as $i => $item) {
                $item = Item::lockForUpdate()->find($item->id);
                $want = (int) $kit->items[$i]->pivot->quantity;
                $out = (int) Rental::active()->where('item_id', $item->id)->sum('quantity');

                if ($item->archived_at || $want > $item->quantity - $out) {
                    $short[] = $item->name.' ('.max(0, $item->quantity - $out)." free, needs {$want})";
                }
            }

            if ($short) {
                throw ValidationException::withMessages(['kit' => 'Not everything in the kit is on the shelf: '.implode(', ', $short).'.']);
            }

            foreach ($kit->items as $i => $item) {
                $rental = Rental::create([
                    ...$data,
                    'item_id' => $item->id,
                    'quantity' => (int) $item->pivot->quantity,
                    // The kit's price and deposit go on its first item, so they're counted once.
                    'price' => $i === 0 ? ($data['price'] ?? null) : null,
                    'deposit' => $i === 0 ? ($data['deposit'] ?? null) : null,
                    'notes' => trim("Kit: {$kit->name}\n".($data['notes'] ?? '')),
                ]);
                $rental->forceFill(['kit_id' => $kit->id, 'batch' => $batch])->save();
                Rental::syncItemStatus($item);

                $reserved = Bookings::clashes($item, $rental->rented_at->toDateString(), $rental->due_at->toDateString(), $rental->quantity, exceptRental: $rental->id)
                    ->where('type', 'reservation');

                if ($reserved->isNotEmpty()) {
                    $warnings->push("{$item->name} is also ".Bookings::describe($reserved));
                }
            }
        });

        Inertia::flash('toast', $warnings->isEmpty()
            ? ['type' => 'success', 'message' => "Kit “{$kit->name}” rented to {$data['customer_name']} ({$kit->items->count()} items)."]
            : ['type' => 'warning', 'message' => "Kit rented to {$data['customer_name']}. Heads up: ".$warnings->implode('; ').'.']);

        return to_route('rentals.index');
    }

    /** @return array{0: array<string, mixed>, 1: array<int, array{quantity: int}>} */
    private function validated(Request $request): array
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'notes' => ['nullable', 'string', 'max:5000'],
            'items' => ['required', 'array', 'min:1', 'max:50'],
            'items.*.item_id' => ['required', 'integer', 'distinct', 'exists:items,id'],
            'items.*.quantity' => ['required', 'integer', 'min:1', 'max:1000'],
        ], ['items.required' => 'Add at least one item.', 'items.*.item_id.distinct' => 'An item is in the list twice.']);

        $rentable = Item::whereIn('id', array_column($data['items'], 'item_id'))->where('type', 'rentable')->pluck('id')->all();

        foreach ($data['items'] as $n => $row) {
            if (! in_array((int) $row['item_id'], $rentable, true)) {
                throw ValidationException::withMessages(["items.{$n}.item_id" => 'Only rentable items can go in a kit.']);
            }
        }

        return [
            ['name' => $data['name'], 'notes' => $data['notes'] ?? null],
            collect($data['items'])->mapWithKeys(fn ($r) => [(int) $r['item_id'] => ['quantity' => (int) $r['quantity']]])->all(),
        ];
    }

    /** @return array<int, int> item id => units out */
    private function outNow(): array
    {
        return Rental::active()->selectRaw('item_id, SUM(quantity) as qty')->groupBy('item_id')->pluck('qty', 'item_id')->map(fn ($q) => (int) $q)->all();
    }

    /**
     * @param  array<int, int>  $out
     * @return array<string, mixed>
     */
    private function present(Kit $kit, array $out): array
    {
        $items = $kit->items->map(fn (Item $i) => [
            'id' => $i->id,
            'name' => $i->name,
            'quantity' => (int) $i->pivot->quantity,
            'free' => max(0, $i->quantity - ($out[$i->id] ?? 0)),
        ]);

        return [
            'id' => $kit->id,
            'name' => $kit->name,
            'code' => $kit->code(),
            'notes' => $kit->notes,
            'items' => $items->values(),
            'ready' => $items->isNotEmpty() && $items->every(fn ($i) => $i['free'] >= $i['quantity']),
        ];
    }

    /** @return \Illuminate\Support\Collection<int, Item> */
    private function rentableItems(?Kit $kit = null)
    {
        $ids = $kit?->items->pluck('id')->all() ?? [];

        return Item::where(fn ($q) => $q->where('type', 'rentable')->whereNull('archived_at'))->orWhereIn('id', $ids)
            ->orderBy('name')->get(['id', 'name', 'sku', 'quantity']);
    }
}
