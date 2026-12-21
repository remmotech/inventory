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
