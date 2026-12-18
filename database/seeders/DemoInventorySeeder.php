<?php

namespace Database\Seeders;

use App\Models\Category;
use App\Models\Charge;
use App\Models\Customer;
use App\Models\Item;
use App\Models\Location;
use App\Models\Rental;
use App\Models\Sale;
use App\Models\Tracker;
use App\Support\SalePricing;
use Illuminate\Database\Seeder;

/**
 * Sample data so the app isn't empty on first run.
 * Run:  php artisan db:seed --class=DemoInventorySeeder
 */
class DemoInventorySeeder extends Seeder
{
    public function run(): void
    {
        $warehouse = Location::create(['name' => 'Warehouse']);
        $shelfA = Location::create(['name' => 'Shelf A', 'parent_id' => $warehouse->id]);
        $shelfB = Location::create(['name' => 'Shelf B', 'parent_id' => $warehouse->id]);
        $van = Location::create(['name' => 'Van 1', 'description' => 'Delivery van']);
        $office = Location::create(['name' => 'Office']);

        $cats = collect([
            ['Cameras', 'blue'], ['Audio', 'violet'], ['Lighting', 'amber'],
            ['Tools', 'orange'], ['Batteries & Power', 'green'], ['Trackers', 'teal'],
        ])->mapWithKeys(fn ($c) => [$c[0] => Category::create(['name' => $c[0], 'color' => $c[1]])]);

        $items = [
            ['Sony A7 IV camera body', 'CAM-001', 'Cameras', $shelfA, 2, null, 'available', 2499],
            ['Canon RF 24-70mm lens', 'LEN-002', 'Cameras', $shelfA, 1, null, 'rented', 2299],
            ['Rode Wireless GO II', 'AUD-001', 'Audio', $shelfB, 4, 2, 'available', 299],
            ['Shure SM7B microphone', 'AUD-002', 'Audio', $shelfB, 1, null, 'maintenance', 399],
            ['Aputure 300d light', 'LGT-001', 'Lighting', $van, 3, null, 'available', 799],
            ['Light stand (heavy)', 'LGT-010', 'Lighting', $van, 6, 4, 'available', 89],
            ['DeWalt cordless drill', 'TLS-001', 'Tools', $office, 2, null, 'available', 179],
            ['CR2032 coin batteries', 'BAT-2032', 'Batteries & Power', $office, 3, 10, 'available', 0.8],
            ['V-mount battery 150Wh', 'BAT-V150', 'Batteries & Power', $shelfB, 5, 2, 'available', 249],
            ['Spare AirTags (boxed)', 'TRK-SPARE', 'Trackers', $office, 1, 2, 'available', 29],
        ];

        // Internal = our own stock, rentable = goes out and comes back, sellable = sold with markup.
        $types = [
            'CAM-001' => 'rentable', 'LEN-002' => 'rentable', 'AUD-001' => 'rentable', 'LGT-001' => 'rentable',
            'TLS-001' => 'rentable', 'BAT-2032' => 'sellable', 'BAT-V150' => 'sellable', 'TRK-SPARE' => 'sellable',
        ];

        $created = [];
        foreach ($items as [$name, $sku, $cat, $loc, $qty, $min, $status, $price]) {
            $created[$sku] = Item::create([
                'type' => $types[$sku] ?? 'internal',
                'bought_tax_exempt' => $sku !== 'TRK-SPARE',
                'name' => $name,
                'sku' => $sku,
                'category_id' => $cats[$cat]->id,
                'location_id' => $loc->id,
                'quantity' => $qty,
                'min_quantity' => $min,
                'status' => $status,
                'purchase_date' => now()->subMonths(rand(2, 30))->toDateString(),
                'purchase_price' => $price,
            ]);
        }

        // Trackers at different points in their battery life.
        $trackers = [
            ['AirTag #1', 'AirTag', 'CAM-001', 400],   // overdue
            ['AirTag #2', 'AirTag', 'LEN-002', 350],   // due soon
            ['AirTag #3', 'AirTag', 'LGT-001', 120],   // fine
            ['Tile Mate #1', 'Tile', 'AUD-002', 340],  // due soon
            ['AirTag #4', 'AirTag', 'TLS-001', 30],    // fresh
            ['SmartTag #1', 'Galaxy SmartTag2', 'BAT-V150', null], // unknown — no date yet
        ];

        foreach ($trackers as $i => [$label, $model, $sku, $daysAgo]) {
            $tracker = Tracker::create([
                'label' => $label,
                'model' => $model,
                'identifier' => 'SN-'.str_pad((string) ($i + 1), 4, '0', STR_PAD_LEFT),
                'item_id' => $created[$sku]->id,
                'battery_type' => 'CR2032',
                'battery_opened_at' => $daysAgo === null ? null : now()->subDays($daysAgo)->toDateString(),
                'battery_life_days' => 365,
                'warn_days_before' => 30,
            ]);

            if ($daysAgo !== null) {
                $tracker->batteryChanges()->create([
                    'opened_at' => $tracker->battery_opened_at->toDateString(),
                    'notes' => 'Initial battery',
                ]);
            }
        }

        // Rentals: one late, one due tomorrow, one out for a while, one already back.
        $rentals = [
            ['LEN-002', 'Maya Cohen', '555-0101', -6, 1, null],
            ['LGT-001', 'Northside Studio', '555-0102', -10, -3, null],
            ['AUD-001', 'Daniel Park', null, -2, 12, null],
            ['TLS-001', 'Ben Levi', '555-0104', -20, -14, -13],
        ];

        // Customers added here (Autotask ones arrive with `php artisan autotask:sync`).
        $customers = [];
        foreach ($rentals as [, $customer, $phone]) {
            $customers[$customer] = Customer::firstOrCreate(['name' => $customer], ['phone' => $phone]);
        }

        foreach ($rentals as [$sku, $customer, $phone, $from, $due, $returned]) {
            Rental::create([
                'customer_id' => $customers[$customer]->id,
                'item_id' => $created[$sku]->id,
                'quantity' => 1,
                'customer_name' => $customer,
                'customer_phone' => $phone,
                'rented_at' => now()->addDays($from)->toDateString(),
                'due_at' => now()->addDays($due)->toDateString(),
                'returned_at' => $returned === null ? null : now()->addDays($returned),
                'price' => 75,
            ]);
            Rental::syncItemStatus($created[$sku]);
        }

        // One sample sale with its charge.
        $battery = $created['BAT-V150'];
        $buyer = $customers['Northside Studio'];
        $price = SalePricing::calculate(249, true, 13, 8.875, 1);
        $sale = Sale::create([
            'item_id' => $battery->id,
            'item_name' => $battery->name,
            'customer_id' => $buyer->id,
            'quantity' => 1,
            'sold_at' => now()->subDays(2)->toDateString(),
            'seller_price' => 249,
            'bought_tax_exempt' => true,
            'markup_percent' => 13,
            'tax_percent' => 8.875,
            'unit_cost' => $price['unit_cost'],
            'unit_invoice_price' => $price['unit_invoice_price'],
            'unit_customer_total' => $price['unit_customer_total'],
            'invoice_taxable' => $price['invoice_taxable'],
            'total_invoice' => $price['total_invoice'],
            'total_customer' => $price['total_customer'],
            'total_profit' => $price['total_profit'],
        ]);
        $battery->decrement('quantity');
        Charge::create([
            'customer_id' => $buyer->id,
            'sale_id' => $sale->id,
            'name' => $battery->name,
            'quantity' => 1,
            'unit_price' => $price['unit_invoice_price'],
            'unit_cost' => $price['unit_cost'],
            'taxable' => true,
            'charged_at' => $sale->sold_at,
            'status' => Charge::STATUS_LOCAL,
        ]);
    }
}
