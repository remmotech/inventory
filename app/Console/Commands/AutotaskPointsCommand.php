<?php

namespace App\Console\Commands;

use App\Services\Autotask\AutotaskPoints;
use Illuminate\Console\Command;

class AutotaskPointsCommand extends Command
{
    protected $signature = 'autotask:points';

    protected $description = 'Give gold points for Autotask time entries and closed tickets, and update the Clock';

    public function handle(AutotaskPoints $points, \App\Services\Autotask\WorkClock $clock): int
    {
        $r = $points->run();

        // The Clock: today and yesterday (the first time, the last 30 days for history).
        try {
            $today = \App\Services\Autotask\WorkClock::today();
            $clock->refresh(\App\Models\WorkDay::exists() ? $today->subDay() : $today->subDays(30), $today, force: true);
        } catch (\Throwable $e) {
            report($e);
        }
        $this->info("Matched {$r['matched']} people; {$r['entries']} time entries and {$r['tickets']} tickets rewarded ({$r['points']} points).");

        return self::SUCCESS;
    }
}
