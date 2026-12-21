<?php

namespace App\Console\Commands;

use App\Models\User;
use App\Notifications\AppVersionPublished;
use App\Services\Android\AppRelease;
use Illuminate\Console\Command;
use RuntimeException;

/**
 * Offer a new APK to the phones:
 *   php artisan android:publish                       (newest GitHub Release, via the GitHub API)
 *   php artisan android:publish --release=android-1.0.5-build12
 *   php artisan android:publish path/to/app.apk --build=12 --app-version=1.0.5
 */
class PublishAndroidApp extends Command
{
    protected $signature = 'android:publish
        {file? : An APK file (otherwise it’s downloaded from GitHub Releases)}
        {--release= : GitHub Release tag, e.g. android-1.0.5-build12 (default: the newest)}
        {--build= : Version code (whole number that goes up every build) when giving a file}
        {--app-version= : Version name, e.g. 1.0.5, when giving a file}
        {--no-push : Don’t notify the people who asked for app-update notifications}';

    protected $description = 'Publish an Android APK so the app offers it as an update';

    public function handle(AppRelease $releases): int
    {
        try {
            if ($file = $this->argument('file')) {
                if (! $this->option('build')) {
                    $this->error('Give the build number too: --build=12 (and --app-version=1.0.5).');

                    return self::FAILURE;
                }

                $info = $releases->publish($file, (int) $this->option('build'), (string) ($this->option('app-version') ?: '1.0.'.$this->option('build')));
            } else {
                $this->line('Downloading from GitHub Releases…');
                $got = $releases->downloadFromGitHub(
                    $this->option('release'),
                    (string) config('inventory.android.github_repo'),
                    config('inventory.android.github_token'),
                );
                $info = $releases->publish($got['file'], $got['version_code'], $got['version_name'], $got['test'], $got['release']);
            }
        } catch (RuntimeException $e) {
            $this->error($e->getMessage());

            return self::FAILURE;
        }

        $this->info("Published Android {$info['version_name']} (build {$info['version_code']}).".($info['test'] ? ' This is a TEST build.' : ''));
        $this->line('Phones with an older build will see “Update available”. Download page: '.url('/app/android/download'));

        // Tell the people who ticked "New Android app version" (Settings → Notifications).
        if (! $this->option('no-push')) {
            $notification = new AppVersionPublished($info['version_name'], (bool) $info['test']);
            $told = User::query()->get()->filter(fn (User $u) => $notification->via($u) !== []);
            \Illuminate\Support\Facades\Notification::send($told, $notification);
            $this->line("Told {$told->count()} ".($told->count() === 1 ? 'person' : 'people').' about the new version.');
        }

        return self::SUCCESS;
    }
}
