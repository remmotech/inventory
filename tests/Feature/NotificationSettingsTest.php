<?php

namespace Tests\Feature;

use App\Models\Item;
use App\Models\User;
use App\Notifications\InventoryAlert;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Notification;
use Tests\TestCase;

class NotificationSettingsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        config(['mail.default' => 'smtp', 'inventory.alerts.mail' => true, 'inventory.push.credentials' => '/nonexistent']);
    }

    private function line(string $kind, string $level): array
    {
        return ['kind' => $kind, 'level' => $level, 'title' => ucfirst($kind), 'detail' => 'needs you', 'url' => '/alerts'];
    }

    public function test_every_user_picks_their_own_email_alerts()
    {
        $user = User::factory()->create();

        $this->actingAs($user)->get('/settings/notifications')->assertOk()
            ->assertInertia(fn ($page) => $page->component('settings/notifications')
                ->where('emailReady', true)
                ->has('kinds', count(\App\Support\PushSettings::KINDS))
                ->where('kinds.0.email', false)); // nothing by default

        $this->actingAs($user)->put('/settings/notifications', ['email' => ['rental_overdue', 'low_stock'], 'push' => []])->assertRedirect();
        $this->assertSame(['rental_overdue', 'low_stock'], $user->fresh()->emailAlertKinds());

        $this->actingAs($user)->put('/settings/notifications', ['email' => ['everything'], 'push' => []])->assertSessionHasErrors('email.0');

        $this->actingAs($user)->put('/settings/notifications', ['email' => [], 'push' => []])->assertRedirect();
        $this->assertSame([], $user->fresh()->emailAlertKinds());
    }

    public function test_alert_email_only_goes_to_people_who_chose_that_type()
    {
        $rentals = User::factory()->create();
        $rentals->forceFill(['email_alerts' => ['rental_overdue']])->save();
        $stock = User::factory()->create();
        $stock->forceFill(['email_alerts' => ['low_stock']])->save();
        $nothing = User::factory()->create();

        $alert = new InventoryAlert([$this->line('rental', 'overdue'), $this->line('battery', 'due_soon')]);

        $this->assertContains('mail', $alert->via($rentals));
        $this->assertNotContains('mail', $alert->via($stock)); // no low stock today
        $this->assertNotContains('mail', $alert->via($nothing));

        $mail = $alert->toMail($rentals);
        $this->assertSame('1 rental overdue', $mail->subject);
        $this->assertStringNotContainsString('Battery', implode(' ', $mail->introLines));

        // The server switch still turns all alert emails off.
        config(['inventory.alerts.mail' => false]);
        $this->assertNotContains('mail', $alert->via($rentals));
    }

    public function test_daily_check_emails_only_the_chosen_alerts()
    {
        Notification::fake();
        $wants = User::factory()->create();
        $wants->forceFill(['email_alerts' => ['low_stock']])->save();
        $doesnt = User::factory()->create();
        Item::create(['name' => 'HDMI cable', 'quantity' => 1, 'min_quantity' => 5, 'status' => 'available']);

        $this->artisan('inventory:check-alerts')->assertSuccessful();

        Notification::assertSentTo($wants, InventoryAlert::class, fn ($n, array $channels) => in_array('mail', $channels, true));
        Notification::assertSentTo($doesnt, InventoryAlert::class, fn ($n, array $channels) => $channels === ['database']);
    }

    public function test_send_me_a_test_email()
    {
        // A real-looking mailer whose messages stay in memory.
        config(['mail.mailers.smtp' => ['transport' => 'array']]);
        $user = User::factory()->create(['email' => 'shiya@example.com']);

        $this->actingAs($user)->post('/settings/notifications/test')->assertRedirect();

        $sent = Mail::mailer('smtp')->getSymfonyTransport()->messages();
        $this->assertCount(1, $sent);
        $this->assertSame('shiya@example.com', $sent->first()->getEnvelope()->getRecipients()[0]->getAddress());

        config(['mail.default' => 'log']);
        $this->actingAs($user)->get('/settings/notifications')
            ->assertInertia(fn ($page) => $page->where('emailReady', false));
    }
}
