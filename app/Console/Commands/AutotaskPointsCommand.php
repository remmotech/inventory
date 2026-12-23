<?php

namespace App\Console\Commands;

use App\Services\Autotask\AutotaskPoints;
use Illuminate\Console\Command;

class AutotaskPointsCommand extends Command
{
    protected $signature = 'autotask:points';

    protected $description = 'Give gold points for Autotask time entries and closed tickets';

    public function handle(AutotaskPoints $points): int
    {
        $r = $points->run();
        $this->info("Matched {$r['matched']} people; {$r['entries']} time entries and {$r['tickets']} tickets rewarded ({$r['points']} points).");

        return self::SUCCESS;
    }
}
