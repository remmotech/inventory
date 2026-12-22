<?php

namespace App\Http\Controllers;

use App\Models\Customer;
use App\Models\Item;
use App\Models\Rental;
use App\Models\Reservation;
use App\Services\Bookings;
use App\Services\CustomerResolver;
use Carbon\CarbonImmutable;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

/**
 * Reservations (items booked for future dates) and the rentals calendar that shows them
 * next to what's out.
 */
class ReservationController extends Controller
{
    /** The calendar: one month, an item per row, rentals and reservations as bars. */
    public function calendar(Request $request): Response
    {
        $month = preg_match('/^\d{4}-\d{2}$/', (string) $request->query('month'))
            ? CarbonImmutable::parse($request->query('month').'-01')
            : CarbonImmutable::today()->startOfMonth();
        $from = $month->startOfMonth()->toDateString();
        $to = $month->endOfMonth()->toDateString();

        $rows = Item::where('type', 'rentable')->whereNull('archived_at')->orderBy('name')->get(['id', 'name', 'quantity'])
            ->map(fn (Item $i) => [
                'id' => $i->id,
                'name' => $i->name,
                'quantity' => $i->quantity,
                'bookings' => Bookings::overlapping($i, $from, $to)->all(),
            ])
            ->values();

        return Inertia::render('rentals/calendar', [
            'month' => $month->format('Y-m'),
            'from' => $from,
            'to' => $to,
            'rows' => $rows,
            'upcoming' => Reservation::open()->with('item:id,name')
                ->whereDate('ends_on', '>=', CarbonImmutable::today()->subDays(7))
                ->orderBy('starts_on')->limit(100)->get(),
        ]);
    }

    public function create(Request $request): Response
    {
        return Inertia::render('reservations/form', $this->options() + [
            'reservation' => null,
            'presetItemId' => $request->integer('item') ?: null,
            'presetDate' => preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) $request->query('date')) ? $request->query('date') : null,
        ]);
    }

    public function store(Request $request, CustomerResolver $customers): RedirectResponse
    {
        $data = $this->validated($request, $customers);

        $reservation = DB::transaction(function () use ($data, $request) {
            $item = Item::lockForUpdate()->findOrFail($data['item_id']);
            $this->ensureFits($item, $data, $request->boolean('book_anyway'));
            $r = new Reservation($data);
            $r->created_by = $request->user()->id;
            $r->save();

            return $r;
        });

        Inertia::flash('toast', ['type' => 'success', 'message' => "Reserved {$reservation->item->name} for {$reservation->customer_name}, {$reservation->starts_on->format('M j')} – {$reservation->ends_on->format('M j')}."]);

        return to_route('rentals.calendar', ['month' => $reservation->starts_on->format('Y-m')]);
    }

    public function edit(Reservation $reservation): Response
    {
        $reservation->load('item:id,name');

        return Inertia::render('reservations/form', $this->options($reservation) + [
            'reservation' => $reservation,
            'presetItemId' => null,
            'presetDate' => null,
        ]);
    }

    public function update(Request $request, Reservation $reservation, CustomerResolver $customers): RedirectResponse
    {
        abort_if($reservation->status === 'started' || $reservation->status === 'cancelled', 422, 'This reservation can’t be changed any more.');
        $data = $this->validated($request, $customers);

        DB::transaction(function () use ($data, $request, $reservation) {
            $item = Item::lockForUpdate()->findOrFail($data['item_id']);
            $this->ensureFits($item, $data, $request->boolean('book_anyway'), $reservation->id);
            $reservation->update($data);
        });

        Inertia::flash('toast', ['type' => 'success', 'message' => 'Reservation saved.']);

        return to_route('rentals.calendar', ['month' => $reservation->starts_on->format('Y-m')]);
    }

    public function cancel(Reservation $reservation): RedirectResponse
    {
        if ($reservation->rental_id === null && $reservation->cancelled_at === null) {
            $reservation->forceFill(['cancelled_at' => now()])->save();
        }

        Inertia::flash('toast', ['type' => 'success', 'message' => 'Reservation cancelled.']);

        return back();
    }

    /** The customer is here: rent it out (from today, due back on the reservation's end date). */
    public function start(Reservation $reservation): RedirectResponse
    {
        if ($reservation->rental_id !== null || $reservation->cancelled_at !== null) {
            throw ValidationException::withMessages(['reservation' => 'This reservation was already started or cancelled.']);
        }

        $rental = DB::transaction(function () use ($reservation) {
            $item = Item::lockForUpdate()->findOrFail($reservation->item_id);
            $out = (int) Rental::active()->where('item_id', $item->id)->sum('quantity');

            if ($reservation->quantity > $item->quantity - $out) {
                throw ValidationException::withMessages(['reservation' => "Only {$this->free($item, $out)} of {$item->name} on the shelf right now, so it can’t go out yet."]);
            }

            $today = CarbonImmutable::today();
            $rental = Rental::create([
                'item_id' => $item->id,
                'quantity' => $reservation->quantity,
                'customer_id' => $reservation->customer_id,
                'customer_name' => $reservation->customer_name,
                'customer_phone' => $reservation->customer_phone,
                'customer_email' => $reservation->customer_email,
                'rented_at' => $today->toDateString(),
                'due_at' => $reservation->ends_on->lt($today) ? $today->toDateString() : $reservation->ends_on->toDateString(),
                'price' => $reservation->price,
                'notes' => $reservation->notes,
            ]);
            $reservation->forceFill(['rental_id' => $rental->id])->save();

            return $rental;
        });
        Rental::syncItemStatus($rental->item);

        Inertia::flash('toast', ['type' => 'success', 'message' => "Rented to {$rental->customer_name}, due back {$rental->due_at->format('M j')}."]);

        return to_route('rentals.edit', $rental);
    }

    private function free(Item $item, int $out): int
    {
        return max(0, $item->quantity - $out);
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function ensureFits(Item $item, array $data, bool $anyway, ?int $except = null): void
    {
        if ((int) $data['quantity'] > $item->quantity) {
            throw ValidationException::withMessages(['quantity' => "There are only {$item->quantity} of {$item->name}."]);
        }

        $clashes = Bookings::clashes($item, $data['starts_on'], $data['ends_on'], (int) $data['quantity'], $except);

        if ($clashes->isNotEmpty() && ! $anyway) {
            throw ValidationException::withMessages([
                'clash' => "Not enough {$item->name} free on those dates: ".Bookings::describe($clashes).'.',
            ]);
        }
    }

    /** @return array<string, mixed> */
    private function validated(Request $request, CustomerResolver $customers): array
    {
        $data = $request->validate([
            'item_id' => ['required', 'exists:items,id'],
            'quantity' => ['required', 'integer', 'min:1', 'max:100000'],
            'customer_id' => ['nullable', 'exists:customers,id'],
            'customer_name' => ['required_without:customer_id', 'nullable', 'string', 'max:255'],
            'customer_phone' => ['nullable', 'string', 'max:50'],
            'customer_email' => ['nullable', 'email', 'max:255'],
            'starts_on' => ['required', 'date_format:Y-m-d'],
            'ends_on' => ['required', 'date_format:Y-m-d', 'after_or_equal:starts_on'],
            'price' => ['nullable', 'numeric', 'min:0'],
            'notes' => ['nullable', 'string', 'max:5000'],
        ], [
            'ends_on.after_or_equal' => 'The end date can’t be before the start.',
            'customer_name.required_without' => 'Choose a customer or type a name.',
        ]);

        if (CarbonImmutable::parse($data['starts_on'])->diffInDays(CarbonImmutable::parse($data['ends_on'])) > Bookings::MAX_DAYS) {
            throw ValidationException::withMessages(['ends_on' => 'A reservation can be at most a year long.']);
        }

        $item = Item::findOrFail($data['item_id']);

        if ($item->type !== 'rentable' || $item->archived_at !== null) {
            throw ValidationException::withMessages(['item_id' => 'Only rentable items can be reserved.']);
        }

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
    private function options(?Reservation $editing = null): array
    {
        return [
            'items' => Item::where('type', 'rentable')->whereNull('archived_at')
                ->when($editing, fn ($q) => $q->orWhere('id', $editing->item_id))
                ->orderBy('name')->get(['id', 'name', 'sku', 'quantity']),
            'customers' => Customer::pickerOptions(),
        ];
    }
}
