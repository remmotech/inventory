<?php

namespace App\Services;

use App\Models\Customer;
use App\Models\Rental;
use Carbon\CarbonImmutable;

/**
 * What a customer has out, what they owe, and what happened in a period (a month by
 * default). Used by the customer page, the printable statement and the statement email.
 */
class CustomerStatement
{
    public function __construct(
        public readonly Customer $customer,
        public readonly CarbonImmutable $from,
        public readonly CarbonImmutable $to,
    ) {}

    /** Last calendar month. */
    public static function lastMonth(Customer $customer): self
    {
        $m = CarbonImmutable::today()->subMonthNoOverflow();

        return new self($customer, $m->startOfMonth(), $m->endOfMonth()->startOfDay());
    }

    /** @return array<string, mixed> */
    public function data(): array
    {
        $c = $this->customer;
        $range = [$this->from->toDateString(), $this->to->toDateString()];
        $rental = fn (Rental $r) => [
            'id' => $r->id,
            'item' => ($r->item?->name ?? 'Item').($r->quantity > 1 ? " ×{$r->quantity}" : ''),
            'rented_at' => $r->rented_at->toDateString(),
            'due_at' => $r->due_at->toDateString(),
            'returned_at' => $r->returned_at?->toDateString(),
            'price' => $r->price !== null ? (float) $r->price : null,
            'paid' => $r->paid_at !== null,
            'late' => ! $r->returned_at && $r->days_left < 0,
        ];

        $unpaid = $c->rentals()->with('item:id,name')->whereNull('paid_at')->where('price', '>', 0)->orderBy('due_at')->get();
        $out = $c->rentals()->with('item:id,name')->whereNull('returned_at')->orderBy('due_at')->get();
        $rentals = $c->rentals()->with('item:id,name')->whereBetween('rented_at', $range)->orderBy('rented_at')->get();
        $sales = $c->sales()->whereBetween('sold_at', $range)->orderBy('sold_at')->get();
        $charges = $c->charges()->whereBetween('charged_at', $range)->orderBy('charged_at')->get();

        return [
            'customer' => ['id' => $c->id, 'name' => $c->name, 'email' => $c->email, 'phone' => $c->phone, 'address' => $c->address],
            'from' => $this->from->toDateString(),
            'to' => $this->to->toDateString(),
            'owed' => round((float) $unpaid->sum('price'), 2),
            'unpaid' => $unpaid->map($rental)->values()->all(),
            'out' => $out->map($rental)->values()->all(),
            'rentals' => $rentals->map($rental)->values()->all(),
            'sales' => $sales->map(fn ($s) => ['date' => $s->sold_at->toDateString(), 'item' => $s->item_name.($s->quantity > 1 ? " ×{$s->quantity}" : ''), 'total' => (float) $s->total_customer])->values()->all(),
            'charges' => $charges->map(fn ($x) => ['date' => $x->charged_at->toDateString(), 'name' => $x->name, 'total' => (float) $x->total])->values()->all(),
            'period_total' => round((float) $rentals->sum('price') + (float) $sales->sum('total_customer') + $charges->sum(fn ($x) => (float) $x->total), 2),
        ];
    }

    /** Worth sending: something owed, out, or happened in the period. */
    public function hasNews(): bool
    {
        $d = $this->data();

        return $d['owed'] > 0 || $d['out'] || $d['rentals'] || $d['sales'] || $d['charges'];
    }
}
