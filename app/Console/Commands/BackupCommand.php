<?php

namespace App\Console\Commands;

use App\Services\Backup\Backup;
use Illuminate\Console\Command;

class BackupCommand extends Command
{
    protected $signature = 'backup:run';

    protected $description = 'Back up the database and uploaded files (encrypted, off-site when set up)';

    public function handle(Backup $backup): int
    {
        $s = $backup->run();

        if (! $s['ok']) {
            $this->error('Backup failed: '.$s['error']);

            return self::FAILURE;
        }

        $this->info(sprintf('Backed up %s (%.1f MB) %s.', $s['file'], $s['bytes'] / 1048576, $s['offsite'] ? 'and sent off-site' : 'on this server only'));

        if ($s['error']) {
            $this->warn($s['error']);
        }

        return self::SUCCESS;
    }
}
