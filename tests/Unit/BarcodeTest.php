<?php

namespace Tests\Unit;

use App\Support\Barcode;
use PHPUnit\Framework\TestCase;

class BarcodeTest extends TestCase
{
    public function test_upc_a_and_ean_13_are_the_same_code()
    {
        $this->assertTrue(Barcode::same('766623561792', '0766623561792'));
        $this->assertTrue(Barcode::same('0766623561792', '766623561792'));
        $this->assertTrue(Barcode::same('00766623561792', '766623561792'));
        $this->assertTrue(Barcode::same('0766-6235 61792', '766623561792'));
    }

    public function test_different_codes_are_not_the_same()
    {
        $this->assertFalse(Barcode::same('766623561792', '766623561793'));
        $this->assertFalse(Barcode::same('561792', '0561792')); // short / non-GTIN codes must match exactly
        $this->assertFalse(Barcode::same('ABC123', 'abc123'));
        $this->assertFalse(Barcode::same(null, '766623561792'));
    }

    public function test_variants()
    {
        $this->assertSame(['766623561792', '0766623561792', '00766623561792'], Barcode::variants('766623561792'));
        $this->assertSame(['SW-5'], Barcode::variants('SW-5'));
    }
}
