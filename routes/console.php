<?php

use Illuminate\Support\Facades\Schedule;

// Daily battery + low stock check. Needs the scheduler running:
//   on your PC:  php artisan schedule:work
//   on a server: cron  * * * * * cd /path/to/app && php artisan schedule:run >> /dev/null 2>&1
Schedule::command('inventory:check-alerts')
    ->dailyAt(config('inventory.alerts.daily_at', '08:00'))
    ->withoutOverlapping();

// Keep Autotask customers up to date (does nothing if Autotask isn't set up).
Schedule::command('autotask:sync')->dailyAt('06:15')->withoutOverlapping();

// While a pasted SmartThings token is still valid, refresh tags every hour.
Schedule::command('trackers:sync-smartthings')->hourly()->withoutOverlapping();

// The activity log keeps a year.
Schedule::command('model:prune', ['--model' => [\App\Models\Activity::class]])->dailyAt('03:30');

// Secure chats: messages whose time is up are removed (they're already hidden in the apps).
\Illuminate\Support\Facades\Artisan::command('chat:expire', function () {
    $this->info(app(\App\Services\Chat\Chat::class)->expire().' expired chat messages removed.');
})->purpose('Remove disappeared secure chat messages');
Schedule::command('chat:expire')->everyMinute()->withoutOverlapping();

// Calls: ringing too long → missed; calls whose phones went quiet → ended.
\Illuminate\Support\Facades\Artisan::command('calls:cleanup', function () {
    $this->info(app(\App\Services\Calls\Calls::class)->cleanup().' calls closed.');
})->purpose('Close calls that rang out or went quiet');
Schedule::command('calls:cleanup')->everyMinute()->withoutOverlapping();

// Rental reminder emails to customers (only when an admin switches them on: Settings → Notifications).
Schedule::command('rentals:remind-customers')->dailyAt('09:00')->withoutOverlapping();

// Monday morning summary email to everyone who chose it.
Schedule::command('reports:weekly-summary')->weeklyOn(1, '07:45')->withoutOverlapping();

// Monthly statements to customers, on the 1st (only when an admin switches them on).
Schedule::command('customers:statements')->monthlyOn(1, '09:30')->withoutOverlapping();

// Gold points for Autotask time entries and closed tickets (does nothing if Autotask isn't set up).
Schedule::command('autotask:points')->everyThirtyMinutes()->withoutOverlapping();

// Nightly backup: database + uploaded files, encrypted, off-site when set up (deploy/BACKUPS.md).
Schedule::command('backup:run')->dailyAt('02:40')->withoutOverlapping();

// Team clock: a nudge an hour before the end of the day (under Silver), and the week on Friday.
Schedule::command('clock:nudge')->weekdays()->everyFifteenMinutes()->withoutOverlapping();
Schedule::command('clock:weekly')->weeklyOn(5, '12:20')->timezone(config('inventory.clock.timezone'))->withoutOverlapping();
