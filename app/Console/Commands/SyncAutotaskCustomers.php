<?php

namespace App\Console\Commands;

use App\Services\Autotask\AutotaskClient;
use App\Services\Autotask\AutotaskException;
use App\Services\Autotask\CustomerSync;
use Illuminate\Console\Command;

class SyncAutotaskCustomers extends Command
{
    /** @var string */
    protected $signature = 'autotask:sync';

    /** @var string */
    protected $description = 'Copy active Autotask companies into Customers';

    public function handle(AutotaskClient $client, CustomerSync $sync): int
    {
        if (! $client->configured()) {
            $this->warn('Autotask is not set up (.env AUTOTASK_*). Nothing to do.');

            return self::SUCCESS;
        }

        try {
            $r = $sync->run();
        } catch (AutotaskException $e) {
            $this->error($e->getMessage());

            return self::FAILURE;
        }

        $this->info("Autotask customers: {$r['created']} new, {$r['updated']} updated, {$r['deactivated']} no longer active.");

        return self::SUCCESS;
    }
}
