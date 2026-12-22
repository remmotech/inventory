<?php

namespace App\Services;

use App\Models\Charge;
use App\Models\Item;
use App\Models\Rental;
use App\Models\Sale;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;

/**
 * Numbers for the Reports page (and its CSV downloads and the weekly summary email).
 * Everything is worked out for one date range, from and to included.
 *
 * Money: rentals count on the day they went out (their price is the whole rental), sales on
 * the day sold, charges on the day charged. Rentals are "paid" once marked paid.
 */
class Reports
{
    public function __construct(
        public readonly CarbonImmutable $from,
        public readonly CarbonImmutable $to,
    ) {}

    public static function for(?string $from, ?string $to): self
    {
        $start = $from ? CarbonImmutable::parse($from)->startOfDay() : CarbonImmutable::today()->startOfMonth();
        $end = $to ? CarbonImmutable::parse($to)->startOfDay() : CarbonImmutable::today();

        if ($end->lt($start)) {
            [$start, $end] = [$end, $start];
        }

        return new self($start, $end);
    }

    public function days(): int
    {
        return (int) $this->from->diffInDays($this->to) + 1;
    }

    /** @return array<string, float|int> */
    public function money(): array
    {
        $rentals = $this->rentalsInRange()->filter(fn (Rental $r) => (float) $r->price > 0);
        $sales = $this->salesInRange();
        $charges = Charge::whereBetween('charged_at', $this->range())->get();

        $rentalPaid = $rentals->whereNotNull('paid_at')->sum(fn ($r) => (float) $r->price);
        $rentalDue = $rentals->whereNull('paid_at')->sum(fn ($r) => (float) $r->price);
        $salesTotal = $sales->sum(fn ($s) => (float) $s->total_customer);

        return [
            'rentals_count' => $this->rentalsInRange()->count(),
            'rental_income' => round($rentalPaid + $rentalDue, 2),
            'rental_paid' => round($rentalPaid, 2),
            'rental_unpaid' => round($rentalDue, 2),
            'sales_count' => $sales->count(),
            'sales_total' => round($salesTotal, 2),
            'sales_profit' => round($sales->sum(fn ($s) => (float) $s->total_profit), 2),
            'charges_count' => $charges->count(),
            'charges_total' => round($charges->sum(fn ($c) => (float) $c->total), 2),
            'income' => round($rentalPaid + $rentalDue + $salesTotal, 2),
            // Everything not paid yet, whenever it went out.
            'owed_now' => round((float) Rental::whereNull('paid_at')->where('price', '>', 0)->sum('price'), 2),
        ];
    }

    /**
     * What earned the most: rentals and sales per item.
     *
     * @return list<array<string, mixed>>
     */
    public function topItems(int $limit = 20): array
    {
        $rows = [];

        foreach ($this->rentalsInRange() as $r) {
            $key = $r->item_id ? "i{$r->item_id}" : 'r'.$r->id;
            $rows[$key] ??= ['item_id' => $r->item_id, 'name' => $r->item?->name ?? 'Deleted item', 'rentals' => 0, 'rental_income' => 0.0, 'sold' => 0, 'sales_income' => 0.0];
            $rows[$key]['rentals']++;
            $rows[$key]['rental_income'] += (float) $r->price;
        }

        foreach ($this->salesInRange() as $s) {
            $key = $s->item_id ? "i{$s->item_id}" : 's'.$s->id;
            $rows[$key] ??= ['item_id' => $s->item_id, 'name' => $s->item_name, 'rentals' => 0, 'rental_income' => 0.0, 'sold' => 0, 'sales_income' => 0.0];
            $rows[$key]['sold'] += $s->quantity;
            $rows[$key]['sales_income'] += (float) $s->total_customer;
        }

        return collect($rows)
            ->map(fn ($r) => [...$r, 'rental_income' => round($r['rental_income'], 2), 'sales_income' => round($r['sales_income'], 2), 'total' => round($r['rental_income'] + $r['sales_income'], 2)])
            ->sortByDesc('total')->take($limit)->values()->all();
    }

    /**
     * Rentable items: how many days they were out in this range, against how many they could
     * have been (days × how many we have).
     *
     * @return list<array<string, mixed>>
     */
    public function utilization(): array
    {
        $days = $this->days();
        $rentals = Rental::with('item:id')
            ->whereDate('rented_at', '<=', $this->to)
            ->where(fn ($q) => $q->whereNull('returned_at')->orWhereDate('returned_at', '>=', $this->from))
            ->get()->groupBy('item_id');

        return Item::whereNull('archived_at')->where('type', 'rentable')->orderBy('name')
            ->get(['id', 'name', 'quantity', 'purchase_price'])
            ->map(function (Item $item) use ($rentals, $days) {
                $out = 0;
                $count = 0;

                foreach ($rentals->get($item->id, collect()) as $r) {
                    $start = CarbonImmutable::parse($r->rented_at)->max($this->from);
                    $end = ($r->returned_at ? CarbonImmutable::parse($r->returned_at)->startOfDay() : CarbonImmutable::today())->min($this->to);

                    if ($end->gte($start)) {
                        $out += ((int) $start->diffInDays($end) + 1) * max(1, $r->quantity);
                        $count++;
                    }
                }

                $capacity = $days * max(1, $item->quantity);

                return [
                    'item_id' => $item->id,
                    'name' => $item->name,
                    'units' => max(1, $item->quantity),
                    'rentals' => $count,
                    'days_out' => $out,
                    'percent' => $capacity ? (int) round(min(100, $out / $capacity * 100)) : 0,
                    'income' => round($rentals->get($item->id, collect())
                        ->filter(fn ($r) => CarbonImmutable::parse($r->rented_at)->betweenIncluded($this->from, $this->to))
                        ->sum(fn ($r) => (float) $r->price), 2),
                ];
            })
            ->sortByDesc('percent')->values()->all();
    }

    /**
     * Unpaid rentals by how long they've been owed (counted from the due date), and what's
     * overdue to come back. These are "as of today", not for the range.
     *
     * @return array<string, mixed>
     */
    public function aging(): array
    {
        $today = CarbonImmutable::today();
        $buckets = ['not_due' => 0.0, '1_30' => 0.0, '31_60' => 0.0, '61_90' => 0.0, '90_plus' => 0.0];
        $unpaid = Rental::with(['item:id,name', 'customer:id,name'])->whereNull('paid_at')->where('price', '>', 0)->orderBy('due_at')->get();
        $rows = [];

        foreach ($unpaid as $r) {
            $late = (int) CarbonImmutable::parse($r->due_at)->diffInDays($today, false);
            $bucket = match (true) {
                $late <= 0 => 'not_due',
                $late <= 30 => '1_30',
                $late <= 60 => '31_60',
                $late <= 90 => '61_90',
                default => '90_plus',
            };
            $buckets[$bucket] += (float) $r->price;
            $rows[] = [
                'rental_id' => $r->id,
                'item' => $r->item?->name ?? 'Deleted item',
                'customer' => $r->customer?->name ?? $r->customer_name,
                'due_at' => $r->due_at->toDateString(),
                'days_late' => max(0, $late),
                'returned' => $r->returned_at !== null,
                'amount' => round((float) $r->price, 2),
                'bucket' => $bucket,
            ];
        }

        $overdue = Rental::overdue()->with(['item:id,name', 'customer:id,name'])->orderBy('due_at')->get()
            ->map(fn (Rental $r) => [
                'rental_id' => $r->id,
                'item' => $r->item?->name ?? 'Deleted item',
                'quantity' => $r->quantity,
                'customer' => $r->customer?->name ?? $r->customer_name,
                'phone' => $r->customer_phone,
                'due_at' => $r->due_at->toDateString(),
                'days_late' => -$r->days_left,
            ])->all();

        return [
            'buckets' => array_map(fn ($v) => round($v, 2), $buckets),
            'unpaid' => $rows,
            'overdue' => $overdue,
        ];
    }

    /**
     * What the stock is worth now (quantity × purchase price), by category and location.
     *
     * @return array<string, mixed>
     */
    public function stockValue(): array
    {
        $items = Item::with(['category:id,name', 'location:id,name'])->whereNull('archived_at')
            ->get(['id', 'name', 'quantity', 'purchase_price', 'category_id', 'location_id', 'type']);
        $value = fn (Collection $c) => round($c->sum(fn (Item $i) => $i->quantity * (float) $i->purchase_price), 2);
        $group = fn (string $by) => $items->groupBy(fn (Item $i) => $i->{$by}?->name ?? 'None')
            ->map(fn (Collection $c, string $name) => ['name' => $name, 'items' => $c->count(), 'units' => (int) $c->sum('quantity'), 'value' => $value($c)])
            ->sortByDesc('value')->values()->all();

        return [
            'total' => $value($items),
            'items' => $items->count(),
            'units' => (int) $items->sum('quantity'),
            'no_price' => $items->filter(fn (Item $i) => $i->purchase_price === null)->count(),
            'by_category' => $group('category'),
            'by_location' => $group('location'),
            'by_type' => $items->groupBy('type')
                ->map(fn (Collection $c, string $type) => ['name' => ucfirst($type), 'items' => $c->count(), 'units' => (int) $c->sum('quantity'), 'value' => $value($c)])
                ->sortByDesc('value')->values()->all(),
        ];
    }

    /** @return Collection<int, Rental> */
    private function rentalsInRange(): Collection
    {
        return $this->rentals ??= Rental::with('item:id,name')->whereBetween('rented_at', $this->range())->get();
    }

    /** @return Collection<int, Sale> */
    private function salesInRange(): Collection
    {
        return $this->sales ??= Sale::whereBetween('sold_at', $this->range())->get();
    }

    /** @var Collection<int, Rental>|null */
    private ?Collection $rentals = null;

    /** @var Collection<int, Sale>|null */
    private ?Collection $sales = null;

    /** @return array{0: string, 1: string} */
    private function range(): array
    {
        return [$this->from->toDateString(), $this->to->toDateString()];
    }
}
