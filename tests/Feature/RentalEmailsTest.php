<?php

namespace Tests\Feature;

use App\Models\Item;
use App\Models\Rental;
use App\Models\Setting;
use App\Models\User;
use App\Notifications\CustomerRentalReminder;
use App\Notifications\WeeklySummary;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Notifications\AnonymousNotifiable;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Notification;
use Tests\TestCase;

class RentalEmailsTest extends TestCase
{
    use RefreshDatabase;

    private Item $item;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        config(['mail.default' => 'smtp', 'inventory.alerts.mail' => true]);
        Carbon::setTestNow('2026-06-10 09:00:00');
        $this->item = Item::create(['name' => 'Projector', 'type' => 'rentable', 'quantity' => 10, 'status' => 'available']);
        Notification::fake();
    }

    private function rental(string $due, ?string $email = 'client@example.com'): Rental
    {
        return Rental::create(['item_id' => $this->item->id, 'customer_name' => 'Acme', 'customer_email' => $email, 'rented_at' => '2026-06-01', 'due_at' => $due]);
    }

    public function test_only_admins_switch_customer_emails_on()
    {
        $url = '/settings/notifications/admin-emails';
        $this->actingAs(User::factory()->create())->put($url, ['key' => 'customer_rental_reminders', 'on' => true])->assertForbidden();
        $admin = User::factory()->create();
        $admin->forceFill(['is_admin' => true])->save();
        $this->actingAs($admin)->get('/settings/notifications')->assertInertia(fn ($p) => $p
            ->where('adminEmails', ['customer_rental_reminders' => false, 'customer_statements' => false, 'emails_daily_alerts' => true, 'emails_weekly_summary' => true]));
        $this->actingAs($admin)->put($url, ['key' => 'customer_rental_reminders', 'on' => true])->assertRedirect();
        $this->assertTrue(Setting::get('customer_rental_reminders'));
        $this->actingAs($admin)->put($url, ['key' => 'app_key', 'on' => true])->assertSessionHasErrors('key');

        // Turning the team's emails off: everyone is told, and nothing goes out.
        $this->actingAs($admin)->put($url, ['key' => 'emails_weekly_summary', 'on' => false]);
        $this->actingAs($admin)->put($url, ['key' => 'emails_daily_alerts', 'on' => false]);
        $this->actingAs(User::factory()->create())->get('/settings/notifications')->assertInertia(fn ($p) => $p
            ->where('adminEmails', null)->where('emailsOff', ['daily', 'weekly_summary']));
        User::factory()->create(['email_alerts' => ['weekly_summary', 'low_stock']]);
        $this->artisan('reports:weekly-summary')->assertSuccessful();
        Notification::assertNothingSentTo(User::all());
        $u = User::factory()->create(['email_alerts' => ['low_stock']]);
        $this->assertNotContains('mail', (new \App\Notifications\InventoryAlert([['kind' => 'stock', 'level' => 'low', 'title' => 'x', 'detail' => 'y', 'url' => '/']]))->via($u));
    }

    public function test_customers_get_due_and_overdue_reminders_once()
    {
        $tomorrow = $this->rental('2026-06-11');
        $late = $this->rental('2026-06-08');
        $later = $this->rental('2026-06-20');
        $this->rental('2026-06-11', null); // no email: skipped

        // Off: nothing.
        $this->artisan('rentals:remind-customers')->assertSuccessful();
        Notification::assertNothingSent(); // off until an admin switches it on

        Setting::put('customer_rental_reminders', true);
        $this->artisan('rentals:remind-customers')->assertSuccessful();
        Notification::assertSentOnDemandTimes(CustomerRentalReminder::class, 2);
        Notification::assertSentOnDemand(CustomerRentalReminder::class, fn ($n, $ch, $to) => $n->rental->is($tomorrow) && $n->kind === 'due' && $to->routes['mail'] === 'client@example.com');
        Notification::assertSentOnDemand(CustomerRentalReminder::class, fn ($n) => $n->rental->is($late) && $n->kind === 'overdue');

        // Running again the same day: nothing new.
        $this->artisan('rentals:remind-customers');
        Notification::assertSentOnDemandTimes(CustomerRentalReminder::class, 2);

        // Next day the first one is overdue; a week later the late one gets another.
        Carbon::setTestNow('2026-06-12 09:00:00');
        $this->artisan('rentals:remind-customers');
        Notification::assertSentOnDemandTimes(CustomerRentalReminder::class, 3);
        Carbon::setTestNow('2026-06-17 09:00:00');
        $this->artisan('rentals:remind-customers');
        Notification::assertSentOnDemandTimes(CustomerRentalReminder::class, 4);

        // The mail reads right.
        $mail = (new CustomerRentalReminder($late->fresh(), 'overdue'))->toMail(new AnonymousNotifiable);
        $this->assertStringContainsString('Projector was due back', $mail->subject);
        $this->assertNull($later->fresh()->customer_notice);

        // A new due date starts over.
        $admin = User::factory()->create();
        $this->actingAs($admin)->put("/rentals/{$late->id}", ['item_id' => $this->item->id, 'quantity' => 1, 'customer_name' => 'Acme', 'rented_at' => '2026-06-01', 'due_at' => '2026-06-30'])->assertSessionHasNoErrors();
        $this->assertNull($late->fresh()->customer_notice);
    }

    public function test_weekly_summary_goes_to_people_who_chose_it()
    {
        $yes = User::factory()->create(['email_alerts' => ['weekly_summary']]);
        $no = User::factory()->create(['email_alerts' => ['low_stock']]);
        $this->rental('2026-06-08');

        $this->artisan('reports:weekly-summary')->assertSuccessful();
        Notification::assertSentTo($yes, WeeklySummary::class, fn ($n) => $n->week->from->toDateString() === '2026-06-01' && $n->week->to->toDateString() === '2026-06-07');
        Notification::assertNotSentTo($no, WeeklySummary::class);

        $mail = (new WeeklySummary(\App\Services\Reports::for('2026-06-01', '2026-06-07')))->toMail($yes);
        $this->assertSame('Weekly summary: Jun 1 – Jun 7', $mail->subject);
        $this->assertStringContainsString('Overdue: 1', implode("\n", $mail->introLines));

        // Email only: it can't be picked for the phone.
        $this->actingAs($yes)->put('/settings/notifications', ['email' => ['weekly_summary'], 'push' => ['weekly_summary']])->assertSessionHasErrors('push.0');
        $this->assertNotContains('weekly_summary', $yes->pushAlertKinds());
    }
}
