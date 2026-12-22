<?php

namespace App\Console\Commands;

use App\Http\Controllers\Settings\NotificationController;
use App\Models\Rental;
use App\Notifications\CustomerRentalReminder;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Notification;
use Throwable;

/**
 * Emails customers about their rentals, when an admin has switched it on (Settings →
 * Notifications): the day before it's due, then when it's overdue and every week after
 * while it's still out. Only rentals with an email address.
 */
class RemindRentalCustomers extends Command
{
    /** While overdue, a reminder again after this many days. */
    public const REPEAT_DAYS = 7;

    protected $signature = 'rentals:remind-customers';

    protected $description = 'Email customers a reminder the day before their rental is due and when it is overdue';

    public function handle(): int
    {
        if (! NotificationController::allowed(NotificationController::CUSTOMER_REMINDERS)) {
            $this->info('Customer reminder emails are switched off.');

            return self::SUCCESS;
        }

        if (! NotificationController::emailReady()) {
            $this->warn('Email isn’t set up on the server.');

            return self::SUCCESS;
        }

        $sent = 0;

        foreach (Rental::active()->with(['item:id,name', 'customer:id,name,email'])->get() as $rental) {
            $email = $rental->customer_email ?: $rental->customer?->email;
            $kind = match (true) {
                $rental->days_left === 1 && $rental->customer_notice === null => 'due',
                $rental->days_left < 0 && $rental->customer_notice !== 'overdue' => 'overdue',
                $rental->days_left < 0 && $rental->customer_noticed_at?->lte(now()->subDays(self::REPEAT_DAYS)->addHour()) => 'overdue',
                default => null,
            };

            if (! $kind || ! $email || ! filter_var($email, FILTER_VALIDATE_EMAIL)) {
                continue;
            }

            try {
                Notification::route('mail', $email)->notifyNow(new CustomerRentalReminder($rental, $kind));
                $rental->forceFill(['customer_notice' => $kind, 'customer_noticed_at' => now()])->saveQuietly();
                $sent++;
            } catch (Throwable $e) {
                report($e);
            }
        }

        $this->info("Sent {$sent} reminder(s).");

        return self::SUCCESS;
    }
}
