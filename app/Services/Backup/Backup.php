<?php

namespace App\Services\Backup;

use App\Models\Setting;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Process;
use RuntimeException;
use Throwable;

/**
 * The nightly backup: a consistent copy of the database plus every uploaded file
 * (storage/app: item and rental photos, chat files — which stay encrypted as they are),
 * packed into one .tar.gz, encrypted with BACKUP_PASSWORD (AES-256), and uploaded to
 * S3-compatible storage. A few recent copies also stay on this server.
 * Restore steps: deploy/BACKUPS.md.
 */
class Backup
{
    public const STATUS = 'backup_status';

    /** @return array<string, mixed> the status saved for Admin → Storage */
    public function run(): array
    {
        $started = microtime(true);
        $dir = storage_path('app/backups');
        File::ensureDirectoryExists($dir, 0700);
        $stamp = now()->format('Y-m-d_His');
        $work = storage_path("framework/backup-{$stamp}");
        File::ensureDirectoryExists($work, 0700);
        $password = (string) config('inventory.backup.password');
        $s3 = S3::fromConfig();
        $file = "{$dir}/remmo-inventory_{$stamp}.tar.gz".($password !== '' ? '.enc' : '');
        $status = ['at' => now()->toIso8601String(), 'ok' => false, 'offsite' => false, 'bytes' => 0, 'error' => null, 'file' => basename($file)];

        try {
            // 1. The database, consistent even while people use the app.
            $db = "{$work}/database.sqlite";
            DB::statement('VACUUM INTO ?', [$db]);

            // 2. Pack it with the uploaded files; 3. encrypt (the password never goes on the command line).
            $tar = 'tar -czf - -C '.escapeshellarg($work).' database.sqlite -C '.escapeshellarg(storage_path()).
                ' --exclude=app/backups --exclude=app/livewire-tmp app';
            $cmd = $password !== ''
                ? "set -o pipefail; {$tar} | openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass env:BACKUP_PASSWORD -out ".escapeshellarg($file)
                : "set -o pipefail; {$tar} > ".escapeshellarg($file);
            $run = Process::timeout(3600)->env(['BACKUP_PASSWORD' => $password])->run(['bash', '-c', $cmd]);

            if (! $run->successful()) {
                throw new RuntimeException('Packing failed: '.trim($run->errorOutput()));
            }

            chmod($file, 0600);
            $status['bytes'] = filesize($file);

            // 4. Off-site (only encrypted: never send the files out readable).
            if ($s3 && $password !== '') {
                $prefix = trim((string) config('inventory.backup.s3.prefix', 'remmo-inventory'), '/');
                $s3->put("{$prefix}/".basename($file), $file);
                $status['offsite'] = true;
                $this->pruneRemote($s3, $prefix);
            } elseif ($s3) {
                $status['error'] = 'Not sent off-site: set BACKUP_PASSWORD so backups are encrypted first.';
            }

            $status['ok'] = true;
            $this->pruneLocal($dir);
        } catch (Throwable $e) {
            report($e);
            $status['error'] = mb_substr($e->getMessage(), 0, 300);
        } finally {
            File::deleteDirectory($work);
        }

        $status['seconds'] = round(microtime(true) - $started, 1);
        $last = (array) Setting::get(self::STATUS, []);
        $status['last_ok_at'] = $status['ok'] ? $status['at'] : ($last['last_ok_at'] ?? null);
        $status['last_offsite_at'] = $status['offsite'] ? $status['at'] : ($last['last_offsite_at'] ?? null);
        Setting::put(self::STATUS, $status);

        return $status;
    }

    /** Keep the newest few on this server (it's the off-site copy that matters). */
    private function pruneLocal(string $dir): void
    {
        $keep = max(1, (int) config('inventory.backup.local_keep', 3));
        collect(File::files($dir))
            ->filter(fn ($f) => str_starts_with($f->getFilename(), 'remmo-inventory_'))
            ->sortByDesc(fn ($f) => $f->getFilename())
            ->slice($keep)
            ->each(fn ($f) => File::delete($f->getPathname()));
    }

    /** Off-site: every day for KEEP_DAYS, then one a month (the 1st) for a year. */
    private function pruneRemote(S3 $s3, string $prefix): void
    {
        $days = max(7, (int) config('inventory.backup.keep_days', 30));

        foreach ($s3->list("{$prefix}/") as $o) {
            $age = $o['at']->diffInDays(now());
            $monthly = preg_match('/_\d{4}-\d{2}-01_/', $o['key']) === 1;

            if ($age > $days && (! $monthly || $age > 366)) {
                $s3->delete($o['key']);
            }
        }
    }
}
