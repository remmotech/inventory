<?php

namespace App\Support;

/**
 * The shop's selling calculator (same math as the Remmo Calculator app).
 *
 * p  = seller price before tax (what we paid per unit, excluding tax)
 * mk = markup (default 13%)
 * tx = sales tax (default 8.875%)
 *
 * Bought TAX-EXEMPT (we paid no tax):
 *   invoice price   = p × (1 + mk)          → TAXABLE invoice; the invoice adds tax
 *   customer total  = invoice × (1 + tx)
 *   our cost        = p
 *
 * Bought with TAX CHARGED by the seller:
 *   our real cost   = p × (1 + tx)
 *   customer total  = cost × (1 + mk)       → NON-TAXABLE invoice; tax is already inside
 *   invoice price   = customer total
 *
 * Plain PHP so it's easy to test and to change when the rules change.
 */
final class SalePricing
{
    /**
     * @return array{
     *     unit_cost: float, unit_invoice_price: float, unit_tax: float, unit_customer_total: float, unit_profit: float,
     *     invoice_taxable: bool, quantity: int,
     *     total_invoice: float, total_tax: float, total_customer: float, total_profit: float, total_cost: float,
     *     lines: array<int, array{label: string, note: string, amount: float}>
     * }
     */
    public static function calculate(float $sellerPrice, bool $boughtTaxExempt, float $markupPercent, float $taxPercent, int $quantity = 1): array
    {
        $p = max(0.0, $sellerPrice);
        $mk = $markupPercent / 100;
        $tx = $taxPercent / 100;
        $qty = max(1, $quantity);
        $pct = fn (float $v) => rtrim(rtrim(number_format($v, 3, '.', ''), '0'), '.').'%';

        if ($boughtTaxExempt) {
            $cost = $p;
            $invoice = $p * (1 + $mk);
            $tax = $invoice * $tx;
            $customer = $invoice + $tax;
            $profit = $p * $mk;
            $lines = [
                ['label' => 'Item cost', 'note' => 'What you pay — no tax', 'amount' => $p],
                ['label' => 'Your profit · '.$pct($markupPercent), 'note' => 'Markup on your cost', 'amount' => $profit],
                ['label' => 'Invoice price', 'note' => 'Cost + markup', 'amount' => $invoice],
                ['label' => 'Sales tax · '.$pct($taxPercent), 'note' => 'The invoice adds this on its own', 'amount' => $tax],
            ];
        } else {
            $cost = $p * (1 + $tx);
            $profit = $cost * $mk;
            $customer = $cost * (1 + $mk);
            $invoice = $customer;
            $tax = 0.0;
            $lines = [
                ['label' => 'Item price', 'note' => "Seller's listed price", 'amount' => $p],
                ['label' => 'Tax you pay · '.$pct($taxPercent), 'note' => 'Charged at checkout', 'amount' => $p * $tx],
                ['label' => 'Your real cost', 'note' => 'Price + tax', 'amount' => $cost],
                ['label' => 'Your profit · '.$pct($markupPercent), 'note' => 'Markup on your real cost', 'amount' => $profit],
            ];
        }

        $r = fn (float $v) => round($v, 2);

        return [
            'quantity' => $qty,
            'invoice_taxable' => $boughtTaxExempt,
            'unit_cost' => $r($cost),
            'unit_invoice_price' => $r($invoice),
            'unit_tax' => $r($tax),
            'unit_customer_total' => $r($customer),
            'unit_profit' => $r($profit),
            'total_cost' => $r($cost * $qty),
            'total_invoice' => $r($invoice * $qty),
            'total_tax' => $r($tax * $qty),
            'total_customer' => $r($customer * $qty),
            'total_profit' => $r($profit * $qty),
            'lines' => array_map(fn ($l) => ['label' => $l['label'], 'note' => $l['note'], 'amount' => $r($l['amount'])], $lines),
        ];
    }
}
