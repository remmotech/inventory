<?php

namespace App\Services\Android;

use Illuminate\Support\Facades\Process;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

/**
 * The Android APK that phones download and update to.
 * Kept in storage/app/android/: latest.apk + latest.json.
 */
class AppRelease
{
    private const DIR = 'android';

    /** @return array{version_code: int, version_name: string, size: int, sha256: string, test: bool, published_at: string, release: ?string}|null */
    public function latest(): ?array
    {
        $disk = Storage::disk('local');

        if (! $disk->exists(self::DIR.'/latest.json') || ! $disk->exists(self::DIR.'/latest.apk')) {
            return null;
        }

        $info = json_decode((string) $disk->get(self::DIR.'/latest.json'), true);

        return is_array($info) && isset($info['version_code']) ? $info : null;
    }

    public function apkPath(): string
    {
        return Storage::disk('local')->path(self::DIR.'/latest.apk');
    }

    /** Make $file the APK phones are offered. */
    public function publish(string $file, int $versionCode, string $versionName, bool $test = false, ?string $release = null): array
    {
        if (! is_file($file) || filesize($file) < 1024) {
            throw new RuntimeException("Not an APK file: {$file}");
        }

        if (file_get_contents($file, false, null, 0, 2) !== 'PK') {
            throw new RuntimeException('That file isn’t an APK (APKs are zip files).');
        }

        if ($versionCode < 1) {
            throw new RuntimeException('The version code must be a positive number.');
        }

        $current = $this->latest();

        if ($current && $versionCode < $current['version_code']) {
            throw new RuntimeException("Build {$versionCode} is older than the published build {$current['version_code']}; phones can't install an older build over a newer one.");
        }

        $disk = Storage::disk('local');
        $disk->makeDirectory(self::DIR);
        copy($file, $disk->path(self::DIR.'/latest.apk.tmp'));
        rename($disk->path(self::DIR.'/latest.apk.tmp'), $disk->path(self::DIR.'/latest.apk'));

        $info = [
            'version_code' => $versionCode,
            'version_name' => $versionName,
            'size' => filesize($file),
            'sha256' => hash_file('sha256', $file),
            'test' => $test,
            'published_at' => now()->toIso8601String(),
            'release' => $release,
        ];
        $disk->put(self::DIR.'/latest.json', json_encode($info, JSON_PRETTY_PRINT));

        return $info;
    }

    /**
     * Download an APK from a GitHub Release (made by the "Android APK" workflow) with the gh CLI.
     * Tag format: android-1.0.5-build12 → version 1.0.5, build 12.
     *
     * @return array{file: string, version_code: int, version_name: string, test: bool, release: string}
     */
    public function downloadFromGitHub(?string $tag, string $repo): array
    {
        if (! $tag) {
            $list = Process::timeout(60)->run(['gh', 'release', 'list', '--repo', $repo, '--limit', '30', '--json', 'tagName,isPrerelease']);

            if (! $list->successful()) {
                throw new RuntimeException('Couldn’t list GitHub releases (is the gh CLI installed and logged in?): '.trim($list->errorOutput()));
            }

            $tag = collect(json_decode($list->output(), true) ?: [])
                ->pluck('tagName')
                ->first(fn ($t) => preg_match('/^android-.+-build\d+$/', (string) $t));

            if (! $tag) {
                throw new RuntimeException("No Android releases found in {$repo}. Run the “Android APK” workflow first.");
            }
        }

        if (! preg_match('/^android-(.+)-build(\d+)$/', $tag, $m)) {
            throw new RuntimeException("“{$tag}” isn’t an Android release tag (expected android-1.0.5-build12).");
        }

        $dir = storage_path('app/android/download');
        @mkdir($dir, 0775, true);
        array_map('unlink', glob($dir.'/*.apk') ?: []);

        $get = Process::timeout(300)->run(['gh', 'release', 'download', $tag, '--repo', $repo, '--pattern', '*.apk', '--dir', $dir, '--clobber']);

        if (! $get->successful()) {
            throw new RuntimeException("Couldn’t download {$tag}: ".trim($get->errorOutput()));
        }

        $file = glob($dir.'/*.apk')[0] ?? null;

        if (! $file) {
            throw new RuntimeException("Release {$tag} has no APK attached.");
        }

        return [
            'file' => $file,
            'version_name' => $m[1],
            'version_code' => (int) $m[2],
            'test' => str_ends_with($file, '-test.apk'),
            'release' => $tag,
        ];
    }
}
