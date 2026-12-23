<?php

namespace App\Http\Controllers;

use App\Models\Customer;
use App\Models\Item;
use App\Models\Rental;
use App\Models\RentalPhoto;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Carbon;
use App\Services\CustomerResolver;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

class RentalController extends Controller
{
    public const TABS = ['active', 'due_soon', 'overdue', 'returned'];

    public function index(Request $request): Response
    {
        $tab = in_array($request->query('tab'), self::TABS, true) ? $request->query('tab') : 'active';
        $search = trim((string) $request->query('search', ''));

        $query = Rental::with(['item:id,name,photo_path,sku', 'customer:id,name,source', 'kit:id,name'])
            ->when($search !== '', function (Builder $q) use ($search) {
                $q->where(function (Builder $q) use ($search) {
                    $q->where('customer_name', 'like', "%{$search}%")
                        ->orWhere('customer_phone', 'like', "%{$search}%")
                        ->orWhereHas('item', fn (Builder $q) => $q->where('name', 'like', "%{$search}%"));
                });
            });

        $this->applyTab($query, $tab);

        $tab === 'returned'
            ? $query->orderByDesc('returned_at')
            : $query->orderBy('due_at')->orderBy('id');

        // Returned: money made (paid) and still due, for what's listed (search included).
        $money = null;

        if ($tab === 'returned') {
            $priced = (clone $query)->reorder()->whereNotNull('price')->where('price', '>', 0);
            $money = [
                'made' => round((float) (clone $priced)->whereNotNull('paid_at')->sum('price'), 2),
                'due' => round((float) (clone $priced)->whereNull('paid_at')->sum('price'), 2),
                'due_count' => (clone $priced)->whereNull('paid_at')->count(),
            ];
        }

        return Inertia::render('rentals/index', [
            'rentals' => $query->paginate(50)->withQueryString(),
            'money' => $money,
            'tab' => $tab,
            'search' => $search,
            'counts' => [
                'active' => Rental::active()->count(),
                'due_soon' => $this->applyTab(Rental::query(), 'due_soon')->count(),
                'overdue' => Rental::overdue()->count(),
            ],
            'warnDays' => Rental::warnDays(),
        ]);
    }

    public function create(Request $request): Response
    {
        return Inertia::render('rentals/form', $this->formOptions() + [
            'rental' => null,
            'presetItemId' => $request->integer('item') ?: null,
            'presetCustomerId' => $request->integer('customer') ?: null,
        ]);
    }

    public function store(Request $request, CustomerResolver $customers): RedirectResponse
    {
        $data = $this->withCustomer($this->validated($request), $customers);

        // Check what's free and save in one go, one rental at a time for this item: two people
        // renting the last unit at the same moment (or a rental made offline arriving later)
        // can't both get it.
        $rental = DB::transaction(function () use ($data) {
            self::lockItem((int) $data['item_id']);
            self::ensureFree(Item::findOrFail($data['item_id']), (int) $data['quantity']);

            return Rental::create($data);
        });
        Rental::syncItemStatus($rental->item);

        // Out over dates someone reserved it for: say so (it's still rented: they're here now).
        $reserved = \App\Services\Bookings::clashes($rental->item, $rental->rented_at->toDateString(), $rental->due_at->toDateString(), $rental->quantity, exceptRental: $rental->id)
            ->where('type', 'reservation');

        Inertia::flash('toast', $reserved->isEmpty()
            ? ['type' => 'success', 'message' => "Rented to {$rental->customer_name}, due back {$rental->due_at->format('M j')}."]
            : ['type' => 'warning', 'message' => "Rented to {$rental->customer_name}. Heads up: it’s also {$this->reservedText($reserved)}, and there won’t be enough for both."]);

        return to_route('rentals.index');
    }

    public function edit(Rental $rental): Response
    {
        $rental->load(['item:id,name,sku', 'customer:id,name,source', 'photos']);

        return Inertia::render('rentals/form', $this->formOptions($rental) + [
            'rental' => $rental,
            'presetItemId' => null,
            'presetCustomerId' => null,
        ]);
    }

    public function update(Request $request, Rental $rental, CustomerResolver $customers): RedirectResponse
    {
        $oldItem = $rental->item;
        $rental->fill($this->withCustomer($this->validated($request, $rental), $customers));

        // New due date → alerts start over for it.
        if ($rental->isDirty('due_at')) {
            $rental->last_alert_level = null;
            $rental->last_alerted_at = null;
            $rental->customer_notice = null;
            $rental->customer_noticed_at = null;
        }

        $rental->save();
        Rental::syncItemStatus($rental->item);

        if ($oldItem && $oldItem->id !== $rental->item_id) {
            Rental::syncItemStatus($oldItem);
        }

        Inertia::flash('toast', ['type' => 'success', 'message' => 'Rental saved.']);

        return to_route('rentals.index');
    }

    public function destroy(Rental $rental): RedirectResponse
    {
        $item = $rental->item;
        $rental->photos->each->delete(); // and their files
        \Illuminate\Support\Facades\Storage::disk('local')->deleteDirectory("rental-signatures/{$rental->id}");
        $rental->delete();
        Rental::syncItemStatus($item);

        Inertia::flash('toast', ['type' => 'success', 'message' => 'Rental deleted.']);

        return back();
    }

    /**
     * The customer signs on the phone (going out or coming back): a PNG from the signature
     * pad, kept privately with the rental, with the name they gave and when.
     */
    public function sign(Request $request, Rental $rental): RedirectResponse
    {
        $data = $request->validate([
            'stage' => ['required', Rule::in(RentalPhoto::STAGES)],
            'name' => ['required', 'string', 'max:120'],
            'image' => ['required', 'string', 'max:700000', 'starts_with:data:image/png;base64,'],
        ]);

        if ($data['stage'] === 'in' && ! $rental->returned_at) {
            throw ValidationException::withMessages(['stage' => 'It isn’t back yet.']);
        }

        $this->saveSignature($rental, $data['stage'], $data['name'], $data['image']);
        Inertia::flash('toast', ['type' => 'success', 'message' => 'Signature saved.']);

        return back();
    }

    /** The signature image (signed-in staff only). */
    public function signature(Rental $rental, string $stage): \Symfony\Component\HttpFoundation\StreamedResponse
    {
        abort_unless(in_array($stage, RentalPhoto::STAGES, true), 404);
        $path = $rental->{"{$stage}_signature_path"};
        abort_unless($path && \Illuminate\Support\Facades\Storage::disk('local')->exists($path), 404);

        return \Illuminate\Support\Facades\Storage::disk('local')->response($path, "signature-{$rental->id}-{$stage}.png", [
            'Cache-Control' => 'private, max-age=3600',
        ]);
    }

    private function saveSignature(Rental $rental, string $stage, string $name, string $dataUrl): void
    {
        $png = base64_decode(substr($dataUrl, strlen('data:image/png;base64,')), true);

        // A real PNG, and not too big.
        if ($png === false || ! str_starts_with($png, "\x89PNG\r\n\x1a\n") || strlen($png) > 500_000 || @getimagesizefromstring($png) === false) {
            throw ValidationException::withMessages(['image' => 'That signature didn’t come through. Try again.']);
        }

        $disk = \Illuminate\Support\Facades\Storage::disk('local');
        $old = $rental->{"{$stage}_signature_path"};
        $path = "rental-signatures/{$rental->id}/{$stage}-".now()->format('YmdHis').'.png';
        $disk->put($path, $png);

        if ($old && $old !== $path) {
            $disk->delete($old);
        }

        $rental->forceFill([
            "{$stage}_signature_path" => $path,
            "{$stage}_signed_by" => $name,
            "{$stage}_signed_at" => now(),
        ])->save();
    }

    /** "We have it back." Ends the rental and its alerts; optionally how it came back. */
    public function markReturned(Request $request, Rental $rental): RedirectResponse
    {
        $data = $request->validate([
            'in_condition' => ['nullable', 'string', 'max:2000'],
            'photos' => ['nullable', 'array', 'max:'.RentalPhoto::MAX_PER_STAGE],
            'photos.*' => self::PHOTO_RULES,
            'whole_kit' => ['nullable', 'boolean'],
            'signature' => ['nullable', 'string', 'max:700000', 'starts_with:data:image/png;base64,'],
            'signed_by' => ['nullable', 'required_with:signature', 'string', 'max:120'],
        ]);

        if (! $rental->returned_at) {
            // Part of a kit: the rest of the kit can come back with it.
            $together = $request->boolean('whole_kit') && $rental->batch
                ? Rental::active()->where('batch', $rental->batch)->get()
                : collect([$rental]);

            foreach ($together as $r) {
                $r->forceFill(['returned_at' => now(), 'in_condition' => $data['in_condition'] ?? $r->in_condition])->save();
                Rental::syncItemStatus($r->item);
            }

            $this->storePhotos($request, $rental, 'in');

            if (! empty($data['signature'])) {
                $this->saveSignature($rental, 'in', $data['signed_by'], $data['signature']);
            }

            if ($together->count() > 1) {
                Inertia::flash('toast', ['type' => 'success', 'message' => "Marked returned: the whole kit ({$together->count()} items)."]);

                return back();
            }
        }

        Inertia::flash('toast', ['type' => 'success', 'message' => "Marked returned: {$rental->item?->name}."]);

        return back();
    }

    public const PHOTO_RULES = ['image', 'mimes:jpeg,png,webp', 'max:10240'];

    /** Condition photos (and note) going out or coming back, added any time. */
    public function condition(Request $request, Rental $rental): RedirectResponse
    {
        $data = $request->validate([
            'stage' => ['required', Rule::in(RentalPhoto::STAGES)],
            'note' => ['nullable', 'string', 'max:2000'],
            'photos' => ['nullable', 'array', 'max:'.RentalPhoto::MAX_PER_STAGE],
            'photos.*' => self::PHOTO_RULES,
        ]);

        if ($data['stage'] === 'in' && ! $rental->returned_at) {
            throw ValidationException::withMessages(['stage' => 'It isn’t back yet.']);
        }

        if ($request->has('note')) {
            $rental->forceFill([$data['stage'] === 'out' ? 'out_condition' : 'in_condition' => $data['note']])->save();
        }

        $added = $this->storePhotos($request, $rental, $data['stage']);
        Inertia::flash('toast', ['type' => 'success', 'message' => $added ? "{$added} photo(s) added." : 'Condition saved.']);

        return back();
    }

    public function destroyPhoto(Rental $rental, RentalPhoto $photo): RedirectResponse
    {
        abort_unless($photo->rental_id === $rental->id, 404);
        $photo->delete();
        Inertia::flash('toast', ['type' => 'success', 'message' => 'Photo removed.']);

        return back();
    }

    /** Saves uploaded photos for a stage, up to the limit. Returns how many were saved. */
    private function storePhotos(Request $request, Rental $rental, string $stage): int
    {
        $room = RentalPhoto::MAX_PER_STAGE - $rental->photos()->where('stage', $stage)->count();
        $files = array_slice(array_values((array) $request->file('photos', [])), 0, max(0, $room));

        if (count((array) $request->file('photos', [])) > $room) {
            Inertia::flash('toast', ['type' => 'warning', 'message' => 'Only '.RentalPhoto::MAX_PER_STAGE.' photos each for going out and coming back.']);
        }

        foreach ($files as $file) {
            $rental->photos()->create(['stage' => $stage, 'path' => $file->store("rentals/{$rental->id}", 'public'), 'user_id' => $request->user()?->id]);
        }

        return count($files);
    }

    /** The customer paid (or, undone, hasn't yet). */
    public function paid(Request $request, Rental $rental): RedirectResponse
    {
        $paid = $request->validate(['paid' => ['required', 'boolean']])['paid'];
        $rental->forceFill(['paid_at' => $paid ? ($rental->paid_at ?? now()) : null])->save();

        Inertia::flash('toast', ['type' => 'success', 'message' => $paid
            ? 'Marked paid: '.($rental->item?->name ?? 'rental').'.'
            : 'Marked not paid yet.']);

        return back();
    }

    /** Undo an accidental "returned". */
    public function reopen(Rental $rental): RedirectResponse
    {
        $rental->forceFill(['returned_at' => null, 'last_alert_level' => null, 'last_alerted_at' => null, 'customer_notice' => null, 'customer_noticed_at' => null])->save();
        Rental::syncItemStatus($rental->item);

        Inertia::flash('toast', ['type' => 'success', 'message' => 'Rental is open again.']);

        return back();
    }

    /**
     * @param  Builder<Rental>  $query
     * @return Builder<Rental>
     */
    private function applyTab(Builder $query, string $tab): Builder
    {
        $today = Carbon::today();

        return match ($tab) {
            'returned' => $query->whereNotNull('returned_at'),
            'overdue' => $query->whereNull('returned_at')->whereDate('due_at', '<', $today),
            'due_soon' => $query->whereNull('returned_at')
                ->whereDate('due_at', '>=', $today)
                ->whereDate('due_at', '<=', $today->copy()->addDays(Rental::warnDays())),
            default => $query->whereNull('returned_at'),
        };
    }

    /** @return array<string, mixed> */
    private function formOptions(?Rental $editing = null): array
    {
        $out = Rental::active()->selectRaw('item_id, SUM(quantity) as qty')->groupBy('item_id')->pluck('qty', 'item_id');

        return [
            'items' => Item::where(fn ($q) => $q->where(fn ($q) => $q->where('type', 'rentable')->whereNull('archived_at'))->when($editing, fn ($q) => $q->orWhere('id', $editing->item_id)))
                ->orderBy('name')
                ->get(['id', 'name', 'sku', 'barcode', 'quantity', 'status'])
                ->map(fn (Item $i) => [
                    'id' => $i->id,
                    'name' => $i->name,
                    'sku' => $i->sku,
                    'barcode' => $i->barcode,
                    'quantity' => $i->quantity,
                    'out' => (int) ($out[$i->id] ?? 0),
                    'status' => $i->status,
                ]),
            'warnDays' => Rental::warnDays(),
            'customers' => Customer::pickerOptions(),
        ];
    }

    /**
     * Link the rental to a customer: the one picked, or find/create one from the typed name.
     *
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    private function withCustomer(array $data, CustomerResolver $customers): array
    {
        $customer = $customers->resolve(
            $data['customer_id'] ?? null,
            $data['customer_name'] ?? null,
            ['phone' => $data['customer_phone'] ?? null, 'email' => $data['customer_email'] ?? null],
        );

        if ($customer) {
            $data['customer_id'] = $customer->id;
            $data['customer_name'] = $customer->name;
            $data['customer_phone'] = ($data['customer_phone'] ?? null) ?: $customer->phone;
            $data['customer_email'] = ($data['customer_email'] ?? null) ?: $customer->email;
        }

        return $data;
    }

    /** @return array<string, mixed> */
    private function validated(Request $request, ?Rental $rental = null): array
    {
        $data = $request->validate([
            'item_id' => ['required', 'exists:items,id'],
            'quantity' => ['required', 'integer', 'min:1', 'max:100000'],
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
        ], [
            'due_at.after_or_equal' => 'The return date can’t be before the rental starts.',
            'customer_name.required_without' => 'Choose a customer or type a name.',
        ]);

        // Can't rent out more units than are on the shelf.
        $item = Item::findOrFail($data['item_id']);

        if ($item->type !== 'rentable' && $rental?->item_id !== $item->id) {
            throw ValidationException::withMessages(['item_id' => 'Only items marked as Rentable can be rented out.']);
        }
        if ($item->archived_at !== null && $rental?->item_id !== $item->id) {
            throw ValidationException::withMessages(['item_id' => "{$item->name} was archived, so it can’t be rented out."]);
        }

        if ($rental?->returned_at === null) {
            self::ensureFree($item, (int) $data['quantity'], $rental);
        }

        return $data;
    }

    /** Refuse if fewer units than asked are on the shelf (not rented out right now). */
    private static function ensureFree(Item $item, int $wanted, ?Rental $except = null): void
    {
        $alreadyOut = (int) Rental::active()
            ->where('item_id', $item->id)
            ->when($except, fn (Builder $q) => $q->whereKeyNot($except->id))
            ->sum('quantity');
        $free = max(0, $item->quantity - $alreadyOut);

        if ($wanted > $free) {
            throw ValidationException::withMessages([
                'quantity' => $free === 0
                    ? "All units of {$item->name} are already out. Someone may have rented it in the meantime."
                    : "Only {$free} of {$item->name} free right now, not {$wanted}. Someone may have rented some in the meantime.",
            ]);
        }
    }

    /**
     * Hold this item until the transaction ends, so its rentals are checked and saved one at a
     * time (a row lock on MySQL/Postgres; on SQLite the first write makes others wait).
     */
    private static function lockItem(int $itemId): void
    {
        Item::whereKey($itemId)->lockForUpdate()->first(['id']);
        DB::table('items')->where('id', $itemId)->update(['updated_at' => DB::raw('updated_at')]);
    }

    private function reservedText(\Illuminate\Support\Collection $reserved): string
    {
        return \App\Services\Bookings::describe($reserved);
    }
}
