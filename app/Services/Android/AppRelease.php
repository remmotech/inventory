<?php

namespace App\Services\Android;

use Illuminate\Support\Facades\Http;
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
     * Download an APK from a GitHub Release (made by the "Android APK" workflow) via the GitHub API.
     * Tag format: android-1.0.5-build12 → version 1.0.5, build 12.
     * Public repos need no token; private ones need GITHUB_TOKEN (set in Codespaces) or ANDROID_GITHUB_TOKEN.
     *
     * @return array{file: string, version_code: int, version_name: string, test: bool, release: string}
     */
    public function downloadFromGitHub(?string $tag, string $repo, ?string $token): array
    {
        // Public repositories need no token; private ones do.
        $api = Http::when($token, fn ($http) => $http->withToken((string) $token))
            ->withHeaders(['X-GitHub-Api-Version' => '2022-11-28'])
            ->acceptJson()
            ->timeout(60)
            ->baseUrl('https://api.github.com/repos/'.$repo.'/');

        $res = $tag ? $api->get('releases/tags/'.rawurlencode($tag)) : $api->get('releases', ['per_page' => 30]);

        if ($res->status() === 404) {
            throw new RuntimeException($tag ? "Release {$tag} not found in {$repo}." : ($token
                ? "Repository {$repo} not found (or the token can’t read it)."
                : "Repository {$repo} not found. If it's private, set ANDROID_GITHUB_TOKEN in .env (a token that can read its releases)."));
        }

        if (! $res->successful()) {
            throw new RuntimeException('GitHub answered '.$res->status().': '.($res->json('message') ?? 'error'));
        }

        $release = $tag
            ? $res->json()
            : collect($res->json())->first(fn ($r) => preg_match('/^android-.+-build\d+$/', (string) ($r['tag_name'] ?? '')));

        if (! $release) {
            throw new RuntimeException("No Android releases found in {$repo}. Run the “Android APK” build first.");
        }

        $tag = (string) $release['tag_name'];

        if (! preg_match('/^android-(.+)-build(\d+)$/', $tag, $m)) {
            throw new RuntimeException("“{$tag}” isn’t an Android release tag (expected android-1.0.5-build12).");
        }

        $asset = collect($release['assets'] ?? [])->first(fn ($a) => str_ends_with((string) $a['name'], '.apk'));

        if (! $asset) {
            throw new RuntimeException("Release {$tag} has no APK attached.");
        }

        $dir = storage_path('app/android/download');
        @mkdir($dir, 0775, true);
        array_map('unlink', glob($dir.'/*.apk') ?: []);
        $file = $dir.'/'.basename((string) $asset['name']);

        // Asset downloads redirect to a storage URL; the token isn't sent there.
        $get = Http::withHeaders(['Accept' => 'application/octet-stream', 'X-GitHub-Api-Version' => '2022-11-28'])
            ->when($token, fn ($http) => $http->withToken((string) $token))
            ->timeout(300)
            ->get('https://api.github.com/repos/'.$repo.'/releases/assets/'.$asset['id']);

        if (! $get->successful()) {
            throw new RuntimeException("Couldn’t download {$asset['name']} (GitHub answered {$get->status()}).");
        }

        file_put_contents($file, $get->body());

        return [
            'file' => $file,
            'version_name' => $m[1],
            'version_code' => (int) $m[2],
            'test' => str_ends_with($file, '-test.apk'),
            'release' => $tag,
        ];
    }
}
