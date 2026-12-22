<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Item;
use App\Models\Rental;
use App\Models\Sale;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

class ReportsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        Carbon::setTestNow('2026-06-30 12:00:00');
    }

    private function rental(Item $item, string $out, string $due, ?string $back, ?float $price, bool $paid = false, int $qty = 1): Rental
    {
        $r = Rental::create(['item_id' => $item->id, 'quantity' => $qty, 'customer_name' => 'Acme', 'rented_at' => $out, 'due_at' => $due, 'returned_at' => $back, 'price' => $price]);
        $r->forceFill(['paid_at' => $paid ? now() : null])->save();

        return $r;
    }

    private function sale(Item $item, string $on, float $total, float $profit): void
    {
        Sale::forceCreate([
            'item_id' => $item->id, 'item_name' => $item->name, 'quantity' => 2, 'sold_at' => $on, 'seller_price' => 10,
            'bought_tax_exempt' => true, 'markup_percent' => 0, 'tax_percent' => 0, 'unit_cost' => 10, 'unit_invoice_price' => 10,
            'unit_customer_total' => 10, 'invoice_taxable' => false, 'total_invoice' => $total, 'total_customer' => $total, 'total_profit' => $profit,
        ]);
    }

    public function test_reports_add_up()
    {
        $cat = Category::create(['name' => 'Laptops']);
        $laptop = Item::create(['name' => 'Laptop', 'type' => 'rentable', 'quantity' => 2, 'purchase_price' => 500, 'category_id' => $cat->id, 'status' => 'available']);
        $projector = Item::create(['name' => 'Projector', 'type' => 'rentable', 'quantity' => 1, 'status' => 'available']);
        $cable = Item::create(['name' => 'Cable', 'type' => 'sellable', 'quantity' => 10, 'purchase_price' => 3, 'status' => 'available']);

        // June: two laptop rentals (one paid), one projector rental with no price.
        $this->rental($laptop, '2026-06-01', '2026-06-10', '2026-06-10 15:00', 100, paid: true);  // 10 days
        $this->rental($laptop, '2026-06-21', '2026-06-25', null, 80);                              // out 21–30: 10 days, 5 days late
        $this->rental($projector, '2026-06-01', '2026-06-03', '2026-06-03 09:00', null);          // 3 days
        // May, unpaid, 41 days late: counts in "owed" but not in June's income.
        $this->rental($projector, '2026-05-01', '2026-05-20', '2026-05-20 09:00', 50);
        $this->sale($cable, '2026-06-15', 40, 12);
        $this->sale($cable, '2026-05-15', 99, 9); // outside

        $page = $this->actingAs(User::factory()->create())->get('/reports?from=2026-06-01&to=2026-06-30')->assertOk();
        $page->assertInertia(fn (AssertableInertia $p) => $p->component('reports/index')
            ->where('days', 30)
            ->where('money.rentals_count', 3)
            ->where('money.rental_income', 180)
            ->where('money.rental_paid', 100)
            ->where('money.rental_unpaid', 80)
            ->where('money.sales_total', 40)
            ->where('money.sales_profit', 12)
            ->where('money.income', 220)
            ->where('money.owed_now', 130)
            ->where('topItems.0.name', 'Laptop')
            ->where('topItems.0.total', 180)
            ->where('topItems.1.name', 'Cable')
            // Laptop: 20 days out of 30 × 2 units = 33%. Projector: 3 of 30 = 10%.
            ->where('utilization.0.name', 'Laptop')
            ->where('utilization.0.days_out', 20)
            ->where('utilization.0.percent', 33)
            ->where('utilization.1.percent', 10)
            ->where('aging.buckets.1_30', 80)
            ->where('aging.buckets.31_60', 50)
            ->has('aging.overdue', 1)
            ->where('aging.overdue.0.days_late', 5)
            // Stock: laptops 2 × 500 + cables 10 × 3; the projector has no price.
            ->where('stock.total', 1030)
            ->where('stock.no_price', 1)
            ->where('stock.by_category.0.name', 'Laptops')
            ->where('stock.by_category.0.value', 1000));

        // Defaults to this month; dates the wrong way round are swapped.
        $this->actingAs(User::factory()->create())->get('/reports')->assertInertia(fn ($p) => $p->where('from', '2026-06-01')->where('to', '2026-06-30'));
        $this->actingAs(User::factory()->create())->get('/reports?from=2026-06-30&to=2026-06-01')->assertInertia(fn ($p) => $p->where('from', '2026-06-01'));
        $this->actingAs(User::factory()->create())->get('/reports?from=nope')->assertSessionHasErrors('from');
    }

    public function test_csv_downloads()
    {
        $item = Item::create(['name' => '=cmd|evil', 'type' => 'rentable', 'quantity' => 1, 'status' => 'available']);
        $this->rental($item, '2026-06-01', '2026-06-05', null, 25);
        $u = User::factory()->create();

        $csv = $this->actingAs($u)->get('/reports/export/top-items?from=2026-06-01&to=2026-06-30')
            ->assertOk()->assertDownload('top-items-2026-06-01_to_2026-06-30.csv')->streamedContent();
        $this->assertStringContainsString("'=cmd|evil", $csv); // never a spreadsheet formula

        foreach (['money', 'utilization', 'unpaid', 'overdue', 'stock'] as $r) {
            $this->actingAs($u)->get("/reports/export/{$r}")->assertOk();
        }

        $this->actingAs($u)->get('/reports/export/users')->assertNotFound();
        auth()->logout();
        $this->get('/reports')->assertRedirect('/login');
    }
}
