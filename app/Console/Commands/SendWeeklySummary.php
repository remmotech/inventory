<?php

namespace App\Console\Commands;

use App\Http\Controllers\Settings\NotificationController;
use App\Models\User;
use App\Notifications\WeeklySummary;
use App\Services\Reports;
use Illuminate\Console\Command;
use Throwable;

/** Mondays: last week's summary to everyone who ticked "Weekly summary" (Settings → Notifications). */
class SendWeeklySummary extends Command
{
    protected $signature = 'reports:weekly-summary';

    protected $description = 'Email last week’s summary to people who chose it';

    public function handle(): int
    {
        if (! NotificationController::allowed('emails_weekly_summary')) {
            $this->info('Weekly summary emails are switched off by an admin.');

            return self::SUCCESS;
        }

        if (! NotificationController::emailReady()) {
            $this->warn('Email isn’t set up on the server.');

            return self::SUCCESS;
        }

        $lastWeek = today()->subWeek();
        $week = Reports::for($lastWeek->startOfWeek()->toDateString(), $lastWeek->endOfWeek()->toDateString());
        $sent = 0;

        User::all()
            ->filter(fn (User $u) => in_array('weekly_summary', $u->emailAlertKinds(), true))
            ->each(function (User $u) use ($week, &$sent) {
                try {
                    $u->notifyNow(new WeeklySummary($week));
                    $sent++;
                } catch (Throwable $e) {
                    report($e);
                }
            });

        $this->info("Sent to {$sent} people.");

        return self::SUCCESS;
    }
}
