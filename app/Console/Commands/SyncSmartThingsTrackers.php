<?php

namespace App\Console\Commands;

use App\Services\SmartThings\Connection;
use App\Services\SmartThings\FindConnection;
use App\Services\SmartThings\FindSync;
use App\Services\SmartThings\TrackerSync;
use Illuminate\Console\Command;
use RuntimeException;

/**
 * Hourly: re-sync SmartTags with whatever is connected — a pasted / signed-in SmartThings
 * token (battery, last seen) and/or the SmartThings Find sign-in (also locations).
 */
class SyncSmartThingsTrackers extends Command
{
    protected $signature = 'trackers:sync-smartthings';

    protected $description = 'Refresh SmartTag battery, last-seen and (with SmartThings Find) locations';

    public function handle(Connection $connection, TrackerSync $sync, FindConnection $find, FindSync $findSync): int
    {
        $ok = true;
        $token = $connection->token();

        if ($token) {
            try {
                $r = $sync->run($token);
                $this->info("SmartThings: synced {$r['total']} tags.");
            } catch (RuntimeException $e) {
                $this->warn('SmartThings: '.$e->getMessage());
                $ok = false;
            }
        }

        if ($find->connected()) {
            try {
                $r = $findSync->run();
                $this->info("SmartThings Find: {$r['located']} of {$r['tags']} tags located.");
            } catch (RuntimeException $e) {
                $this->warn('SmartThings Find: '.$e->getMessage());
                $ok = false;
            }
        }

        if (! $token && ! $find->connected()) {
            $this->line('Nothing connected — connect SmartThings on the Trackers page.');
        }

        return $ok ? self::SUCCESS : self::FAILURE;
    }
}
