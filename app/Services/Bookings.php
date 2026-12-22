<?php

namespace App\Services;

use App\Models\Item;
use App\Models\Rental;
use App\Models\Reservation;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;

/**
 * Who has an item when: rentals (out until returned; an unreturned one counts until its due
 * date, or today if it's late) and open reservations. Finds clashes: days on which more units
 * would be booked than the item has.
 */
class Bookings
{
    /** Longest range checked day by day. */
    public const MAX_DAYS = 400;

    /**
     * Bookings of this item that overlap these dates.
     *
     * @return Collection<int, array{type: string, id: int, from: string, to: string, quantity: int, who: string}>
     */
    public static function overlapping(Item $item, string $from, string $to, ?int $exceptReservation = null, ?int $exceptRental = null): Collection
    {
        $today = CarbonImmutable::today()->toDateString();

        $rentals = Rental::where('item_id', $item->id)
            ->when($exceptRental, fn ($q) => $q->whereKeyNot($exceptRental))
            ->whereDate('rented_at', '<=', $to)
            ->get()
            ->map(fn (Rental $r) => [
                'type' => 'rental',
                'id' => $r->id,
                'from' => $r->rented_at->toDateString(),
                'to' => $r->returned_at
                    ? $r->returned_at->toDateString()
                    : max($r->due_at->toDateString(), $today),
                'quantity' => $r->quantity,
                'who' => $r->customer_name,
            ])
            ->filter(fn ($b) => $b['to'] >= $from);

        $reservations = Reservation::open()->where('item_id', $item->id)
            ->when($exceptReservation, fn ($q) => $q->whereKeyNot($exceptReservation))
            ->whereDate('starts_on', '<=', $to)->whereDate('ends_on', '>=', $from)
            ->get()
            ->map(fn (Reservation $r) => [
                'type' => 'reservation',
                'id' => $r->id,
                'from' => $r->starts_on->toDateString(),
                'to' => $r->ends_on->toDateString(),
                'quantity' => $r->quantity,
                'who' => $r->customer_name,
            ]);

        return $rentals->concat($reservations)->sortBy('from')->values();
    }

    /**
     * The bookings that leave too few units for `$quantity` more on some day in the range
     * (empty = fits).
     *
     * @return Collection<int, array{type: string, id: int, from: string, to: string, quantity: int, who: string}>
     */
    public static function clashes(Item $item, string $from, string $to, int $quantity, ?int $exceptReservation = null, ?int $exceptRental = null): Collection
    {
        $others = self::overlapping($item, $from, $to, $exceptReservation, $exceptRental);
        $day = CarbonImmutable::parse($from);
        $end = CarbonImmutable::parse($to)->min($day->addDays(self::MAX_DAYS));
        $bad = collect();

        for (; $day->lte($end); $day = $day->addDay()) {
            $d = $day->toDateString();
            $that = $others->filter(fn ($b) => $b['from'] <= $d && $b['to'] >= $d);

            if ($that->sum('quantity') + $quantity > $item->quantity) {
                $bad = $bad->concat($that);
            }
        }

        return $bad->unique(fn ($b) => $b['type'].$b['id'])->values();
    }

    /** "Reserved for Acme (Dec 3 – Dec 5), rented to Bob (until Dec 4)". */
    public static function describe(Collection $bookings): string
    {
        $fmt = fn (string $d) => CarbonImmutable::parse($d)->format('M j');

        return $bookings->take(3)->map(fn ($b) => ($b['type'] === 'rental' ? 'rented to ' : 'reserved for ')
            ."{$b['who']} ({$fmt($b['from'])} – {$fmt($b['to'])})".($b['quantity'] > 1 ? " ×{$b['quantity']}" : ''))
            ->implode(', ').($bookings->count() > 3 ? ' and '.($bookings->count() - 3).' more' : '');
    }
}
