<?php

namespace App\Http\Controllers;

use App\Models\AppInstall;
use App\Services\Android\AppRelease;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

/**
 * Which phones have the Android app and which version they run.
 * The app checks in each time it is opened; Admin → App installs shows the result.
 */
class AppInstallController extends Controller
{
    /** Phones that haven't opened the app for this long count as inactive (maybe uninstalled). */
    public const ACTIVE_DAYS = 30;

    /** The app checks in every minute while it's on screen; within this many minutes = online now. */
    public const ONLINE_MINUTES = 2;

    public function checkin(Request $request): JsonResponse
    {
        $data = $request->validate([
            'install_id' => ['required', 'string', 'regex:/^[A-Za-z0-9-]{16,64}$/'],
            'version' => ['required', 'string', 'max:20', 'regex:/^[0-9A-Za-z.+-]+$/'],
            'build' => ['required', 'integer', 'min:0', 'max:100000000'],
        ]);

        [$device, $android] = self::fromUserAgent((string) $request->userAgent());

        $install = AppInstall::firstOrNew(['install_id' => $data['install_id']]);
        $install->fill([
            'user_id' => $request->user()->id,
            'device' => $device,
            'android_version' => $android,
            'app_version' => $data['version'],
            'app_build' => $data['build'],
            'last_seen_at' => now(),
        ]);
        $install->first_seen_at ??= now();
        $install->save();

        return response()->json(['ok' => true]);
    }

    /** The old Admin → App installs page now lives on Settings → Android app. */
    public function index(): \Illuminate\Http\RedirectResponse
    {
        return redirect('/settings/android#phones');
    }

    /**
     * Phones with the app, for admins (shown on Settings → Android app).
     *
     * @return array<string, mixed>
     */
    public static function overview(AppRelease $release): array
    {
        $latest = $release->latest();
        $activeSince = now()->subDays(self::ACTIVE_DAYS);
        $installs = AppInstall::with('user:id,name')->latest('last_seen_at')->get();
        $active = $installs->filter(fn (AppInstall $i) => $i->last_seen_at->gte($activeSince));
        $onlineSince = now()->subMinutes(self::ONLINE_MINUTES);

        return [
            'activeDays' => self::ACTIVE_DAYS,
            'latest' => $latest ? ['version' => $latest['version_name'] ?? null, 'build' => (int) $latest['version_code']] : null,
            'summary' => [
                'online' => $installs->filter(fn (AppInstall $i) => $i->last_seen_at->gte($onlineSince))->count(),
                'active' => $active->count(),
                'total' => $installs->count(),
                'people' => $active->pluck('user_id')->filter()->unique()->count(),
                'outdated' => $latest ? $active->filter(fn (AppInstall $i) => $i->app_build < (int) $latest['version_code'])->count() : 0,
            ],
            'versions' => $active->groupBy('app_version')
                ->map(fn ($group, $version) => ['version' => (string) $version, 'build' => (int) $group->max('app_build'), 'count' => $group->count()])
                ->sortByDesc('build')->values(),
            'installs' => $installs->map(fn (AppInstall $i) => [
                'id' => $i->id,
                'user' => $i->user?->name,
                'device' => $i->device ?: 'Android phone',
                'android' => $i->android_version,
                'version' => $i->app_version,
                'build' => $i->app_build,
                'outdated' => $latest !== null && $i->app_build < (int) $latest['version_code'],
                'active' => $i->last_seen_at->gte($activeSince),
                'online' => $i->last_seen_at->gte($onlineSince),
                'first_seen_at' => $i->first_seen_at->toIso8601String(),
                'last_seen_at' => $i->last_seen_at->toIso8601String(),
            ]),
        ];
    }

    public function destroy(AppInstall $install): \Illuminate\Http\RedirectResponse
    {
        $install->delete();
        Inertia::flash('toast', ['type' => 'success', 'message' => 'Removed from the list. It reappears if that phone opens the app again.']);

        return back();
    }

    /**
     * Phone model and Android version from the app's user agent,
     * e.g. "Mozilla/5.0 (Linux; Android 14; SM-S711U Build/UP1A; wv) …" → ["SM-S711U", "14"].
     *
     * @return array{0: ?string, 1: ?string}
     */
    public static function fromUserAgent(string $ua): array
    {
        $android = preg_match('/Android ([\d.]+)/', $ua, $m) ? $m[1] : null;
        $device = preg_match('/Android [\d.]+; ([^;)]+?)(?: Build|;|\))/', $ua, $m) ? trim($m[1]) : null;

        // Newer Android hides the model as "K"; that's not useful to show.
        if ($device === 'K' || $device === 'wv') {
            $device = null;
        }

        return [$device ? mb_substr($device, 0, 120) : null, $android ? mb_substr($android, 0, 20) : null];
    }
}
