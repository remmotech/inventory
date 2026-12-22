<?php

namespace App\Console\Commands;

use App\Http\Controllers\Settings\NotificationController;
use App\Models\Customer;
use App\Notifications\CustomerStatementMail;
use App\Services\CustomerStatement;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Notification;
use Throwable;

/** On the 1st: last month's statement to every customer with an email and something to report. */
class SendCustomerStatements extends Command
{
    protected $signature = 'customers:statements';

    protected $description = 'Email last month’s statement to customers (when an admin switched it on)';

    public function handle(): int
    {
        if (! NotificationController::allowed('customer_statements')) {
            $this->info('Customer statements are switched off.');

            return self::SUCCESS;
        }

        if (! NotificationController::emailReady()) {
            $this->warn('Email isn’t set up on the server.');

            return self::SUCCESS;
        }

        $sent = 0;

        Customer::where('is_active', true)->whereNotNull('email')->where('email', '!=', '')->get()
            ->each(function (Customer $c) use (&$sent) {
                $statement = CustomerStatement::lastMonth($c);

                if (! filter_var($c->email, FILTER_VALIDATE_EMAIL) || ! $statement->hasNews()) {
                    return;
                }

                try {
                    Notification::route('mail', [$c->email => $c->name])->notifyNow(new CustomerStatementMail($statement));
                    $sent++;
                } catch (Throwable $e) {
                    report($e);
                }
            });

        $this->info("Sent {$sent} statement(s).");

        return self::SUCCESS;
    }
}
