<?php

namespace Tests\Feature;

use App\Models\Customer;
use App\Models\Item;
use App\Models\Rental;
use App\Models\Setting;
use App\Models\User;
use App\Notifications\CustomerStatementMail;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Notification;
use Tests\TestCase;

class CustomerStatementTest extends TestCase
{
    use RefreshDatabase;

    public function test_customer_history_and_statements()
    {
        $this->withoutVite();
        Notification::fake();
        config(['mail.default' => 'smtp', 'inventory.alerts.mail' => true]);
        Carbon::setTestNow('2026-07-01 08:00:00');
        $u = User::factory()->create();
        $acme = Customer::create(['name' => 'Acme', 'email' => 'acme@example.com']);
        $quiet = Customer::create(['name' => 'Quiet', 'email' => 'quiet@example.com']);
        $item = Item::create(['name' => 'Projector', 'type' => 'rentable', 'quantity' => 3, 'status' => 'available']);

        // June: one paid, one unpaid and still out (late).
        $paid = Rental::create(['item_id' => $item->id, 'customer_id' => $acme->id, 'customer_name' => 'Acme', 'rented_at' => '2026-06-02', 'due_at' => '2026-06-05', 'returned_at' => '2026-06-05 10:00', 'price' => 40]);
        $paid->forceFill(['paid_at' => now()])->save();
        Rental::create(['item_id' => $item->id, 'customer_id' => $acme->id, 'customer_name' => 'Acme', 'rented_at' => '2026-06-20', 'due_at' => '2026-06-28', 'price' => 60]);

        $this->actingAs($u)->get("/customers/{$acme->id}")->assertInertia(fn ($p) => $p
            ->where('summary.spent', 100)->where('summary.owed', 60)->where('summary.rentals', 2)
            ->where('summary.since', '2026-06-02')->where('summary.last', '2026-06-20')->where('canEmail', true));

        $this->actingAs($u)->get("/customers/{$acme->id}/statement")->assertInertia(fn ($p) => $p
            ->component('customers/statement')->where('from', '2026-06-01')->where('to', '2026-06-30')
            ->where('owed', 60)->has('unpaid', 1)->has('out', 1)->where('out.0.late', true)
            ->has('rentals', 2)->where('period_total', 100));
        $this->actingAs($u)->get("/customers/{$acme->id}/statement?month=2026-05")->assertInertia(fn ($p) => $p->has('rentals', 0)->where('owed', 60));

        // Email it now.
        $this->actingAs($u)->post("/customers/{$acme->id}/statement", ['month' => '2026-06'])->assertRedirect();
        Notification::assertSentOnDemand(CustomerStatementMail::class, fn ($n, $ch, $to) => $to->routes['mail'] === ['acme@example.com' => 'Acme']);
        $mail = (new CustomerStatementMail(\App\Services\CustomerStatement::lastMonth($acme)))->toMail(new \Illuminate\Notifications\AnonymousNotifiable);
        $this->assertStringContainsString('Balance owed: $60.00', implode("\n", $mail->introLines));

        // Monthly: off until an admin switches it on; only customers with something to report.
        $this->artisan('customers:statements')->assertSuccessful();
        Notification::assertSentOnDemandTimes(CustomerStatementMail::class, 1);
        Setting::put('customer_statements', true);
        $this->artisan('customers:statements')->expectsOutputToContain('Sent 1 statement(s).');
        Notification::assertSentOnDemandTimes(CustomerStatementMail::class, 2);
    }
}
