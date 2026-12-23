<?php

namespace App\Http\Controllers;

use App\Services\Android\AppRelease;
use Illuminate\Http\JsonResponse;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

class AndroidAppController extends Controller
{
    /** What the app checks for updates (public: the APK is just a shell; the server still needs a login). */
    public function latest(AppRelease $releases): JsonResponse
    {
        $info = $releases->latest();

        return response()->json($info ? [
            'available' => true,
            'version_code' => $info['version_code'],
            'version_name' => $info['version_name'],
            'size' => $info['size'],
            'test' => $info['test'],
            'published_at' => $info['published_at'],
            'url' => url('/app/android/download'),
            // The app checks the download against this before installing it.
            'sha256' => $info['sha256'] ?? null,
        ] : ['available' => false])->header('Cache-Control', 'no-store');
    }

    public function download(AppRelease $releases): BinaryFileResponse
    {
        $info = $releases->latest();
        abort_unless($info, 404, 'No Android app has been published yet.');

        return response()->download(
            $releases->apkPath(),
            'remmo-inventory-'.$info['version_name'].'.apk',
            ['Content-Type' => 'application/vnd.android.package-archive', 'Cache-Control' => 'no-store'],
        );
    }

    /** Settings → Android app (for admins, with the phones that have it). */
    public function settings(\Illuminate\Http\Request $request, AppRelease $releases): Response
    {
        return Inertia::render('settings/android', [
            'latest' => $releases->latest(),
            'downloadUrl' => url('/app/android/download'),
            'serverUrl' => rtrim(config('app.url'), '/'),
            'repo' => config('inventory.android.github_repo'),
            'installs' => $request->user()->is_admin
                ? fn () => AppInstallController::overview($releases)
                : null,
        ]);
    }
}
