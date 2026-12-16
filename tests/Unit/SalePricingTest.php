<?php

namespace Tests\Unit;

use App\Support\SalePricing;
use PHPUnit\Framework\TestCase;

class SalePricingTest extends TestCase
{
    public function test_tax_exempt_purchase_gets_a_taxable_invoice_with_markup_on_cost()
    {
        $r = SalePricing::calculate(100, true, 13, 8.875, 1);

        $this->assertTrue($r['invoice_taxable']);
        $this->assertSame(113.0, $r['unit_invoice_price']);
        $this->assertSame(123.03, $r['unit_customer_total']);
        $this->assertSame(13.0, $r['total_profit']);
    }

    public function test_tax_charged_purchase_gets_a_non_taxable_invoice_with_tax_inside()
    {
        $r = SalePricing::calculate(100, false, 13, 8.875, 1);

        $this->assertFalse($r['invoice_taxable']);
        $this->assertSame(108.88, $r['unit_cost']);
        $this->assertSame(123.03, $r['unit_invoice_price']);
        $this->assertSame(123.03, $r['unit_customer_total']);
        $this->assertSame(14.15, $r['total_profit']);
    }

    public function test_quantity_multiplies_totals()
    {
        $r = SalePricing::calculate(19.99, true, 13, 8.875, 3);

        $this->assertSame(3, $r['quantity']);
        $this->assertSame(67.77, $r['total_invoice']);
        $this->assertSame(73.78, $r['total_customer']);
    }
}
