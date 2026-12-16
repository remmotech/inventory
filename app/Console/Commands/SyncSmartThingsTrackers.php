<?php

namespace App\Console\Commands;

use App\Services\SmartThings\Connection;
use App\Services\SmartThings\TrackerSync;
use Illuminate\Console\Command;
use RuntimeException;

/** Hourly: re-sync SmartTags while a pasted token is still valid. */
class SyncSmartThingsTrackers extends Command
{
    protected $signature = 'trackers:sync-smartthings';

    protected $description = 'Refresh SmartTag battery and last-seen data using the stored SmartThings token (if still valid)';

    public function handle(Connection $connection, TrackerSync $sync): int
    {
        $token = $connection->token();

        if (! $token) {
            $this->line('No valid SmartThings token — paste one on the Trackers page.');

            return self::SUCCESS;
        }

        try {
            $r = $sync->run($token);
        } catch (RuntimeException $e) {
            $this->warn($e->getMessage());

            return self::FAILURE;
        }

        $this->info("Synced {$r['total']} tags.");

        return self::SUCCESS;
    }
}
