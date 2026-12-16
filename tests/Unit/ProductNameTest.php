<?php

namespace Tests\Unit;

use App\Support\ProductName;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

class ProductNameTest extends TestCase
{
    /** @return array<string, array{string, ?string, string}> */
    public static function titles(): array
    {
        return [
            'sales words and tail' => ['Brand New Apple AirTag 4 Pack - Bluetooth Tracker for Keys, Wallet, Luggage [2024 Newest]', 'Apple', 'Apple AirTag 4 Pack'],
            'already short' => ['Apple AirTag', 'Apple', 'Apple AirTag'],
            'keeps size from later part' => ['Anker USB C Charger, 735 Charger (Nano II 65W), 3-Port Fast Compact Foldable GaN Charger for MacBook Pro/Air, iPad Pro', 'Anker', 'Anker USB C Charger 65W'],
            'shouting title' => ['DURACELL CR2032 3V LITHIUM BATTERY, CHILD SAFETY FEATURES, 6 COUNT PACK, LITHIUM COIN BATTERY FOR KEY FOB', 'Duracell', 'Duracell CR2032 3V Lithium Battery 6 Count'],
            'pack count kept' => ['Samsung Galaxy SmartTag2 Bluetooth Tracker, Smart Tag GPS Locator Tracking Device, Item Finder for Keys, 2023, 2 Pack, Black/White', 'Samsung', 'Samsung Galaxy SmartTag2 Bluetooth Tracker 2 Pack'],
            'sentences' => ['Tile Mate (2022) 4-Pack. Bluetooth Tracker, Keys Finder and Item Locator for Keys, Bags and More; Up to 250 ft. Range.', 'Tile', 'Tile Mate 4-Pack'],
            'drops long with-clause instead of cutting it' => ['Manfrotto Befree Advanced Travel Aluminium Tripod with Twist Locks and Ball Head, Portable and Compact Camera Tripod for Travel', 'Manfrotto', 'Manfrotto Befree Advanced Travel Aluminium Tripod'],
            'size in parentheses' => ['Coca-Cola Classic (12 fl oz)', 'Coca-Cola', 'Coca-Cola Classic 12 fl oz'],
            'adds missing brand' => ['Sparkling Water (500 ml)', 'Acme', 'Acme Sparkling Water 500 ml'],
            'part number, repeated keywords, sales words' => ['New 825763 Kleenex Facial Tissue 230Ct 2 Ply Trusted (10-Pack) Facial Tissue Cheap Wholesale Discount Bulk Disposables Facial Tissue Winter', 'Kleenex', 'Kleenex Facial Tissue 230Ct 2 Ply 10-Pack'],
            'season word that is part of the product stays' => ['Winter Gloves for Men, Touchscreen', 'Acme', 'Acme Winter Gloves'],
            'hot glue gun stays' => ['Hot Glue Gun Kit with 30 Glue Sticks', null, 'Hot Glue Gun Kit with 30 Glue Sticks'],
            'web page title' => ['DeWalt 20V MAX Cordless Drill / Driver Kit | Home Depot', 'DeWalt', 'DeWalt 20V MAX Cordless Drill / Driver Kit'],
        ];
    }

    #[DataProvider('titles')]
    public function test_shortens_online_titles(string $title, ?string $brand, string $expected)
    {
        $this->assertSame($expected, ProductName::shorten($title, $brand));
    }

    public function test_never_longer_than_the_limit()
    {
        $long = str_repeat('Professional Heavy Duty Industrial ', 10).'Widget';

        $this->assertLessThanOrEqual(ProductName::MAX_LENGTH, mb_strlen((string) ProductName::shorten($long)));
    }

    public function test_empty_input()
    {
        $this->assertNull(ProductName::shorten(null));
        $this->assertNull(ProductName::shorten('   '));
    }
}
