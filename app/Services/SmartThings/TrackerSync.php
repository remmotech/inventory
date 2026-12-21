<?php

namespace App\Services\SmartThings;

use App\Models\IgnoredSmartThingsTag;
use App\Models\Tracker;
use App\Models\TrackerBatteryReading;
use Carbon\CarbonImmutable;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * Pulls SmartTags from SmartThings with a token the user pastes in.
 * The token is never logged; Connection keeps it encrypted until it expires.
 *
 * Existing trackers are matched by SmartThings device id, then by serial number;
 * tags we don't have yet are added. Only the battery reading, last-seen time and
 * names are saved — never the tag's encryption keys.
 */
class TrackerSync
{
    private const API = 'https://api.smartthings.com/v1/';

    private const MAX_PAGES = 20;

    public function __construct(private Connection $connection) {}

    /**
     * @param  bool  $ownToken  false when the token isn't the pasted / signed-in one (e.g. the
     *                          SmartThings Find sign-in's): then a refusal doesn't touch that status.
     * @param  string|null  $home  only tags in this SmartThings home (location ID)
     * @return array{created: list<string>, updated: list<string>, total: int}
     */
    public function run(string $token, bool $ownToken = true, ?string $home = null): array
    {
        // Syncs aren't people's actions: keep them out of the activity log.
        return \App\Models\Activity::quietly(fn () => $this->runNow($token, $ownToken, $home));
    }

    private function runNow(string $token, bool $ownToken = true, ?string $home = null): array
    {
        $created = $updated = [];

        try {
            $tags = $this->tags($token, $home);
        } catch (TokenRejected $e) {
            if ($ownToken) {
                $this->connection->markExpired();
                $this->connection->updateStatus(['last_error' => $e->getMessage()]);
            }

            throw $e;
        } catch (RuntimeException $e) {
            if ($ownToken) {
                $this->connection->updateStatus(['last_error' => $e->getMessage()]);
            }

            throw $e;
        }

        foreach ($tags as $device) {
            $deviceId = (string) $device['deviceId'];
            $meta = $device['bleD2D']['metadata'] ?? [];
            $serial = $device['bleD2D']['identifier'] ?? null;
            $stName = trim((string) ($device['label'] ?? '')) ?: trim((string) ($device['name'] ?? 'SmartTag'));

            // Deleted from the app on purpose: don't bring it back (matched by device ID or serial).
            if (IgnoredSmartThingsTag::matches($deviceId, $serial)) {
                continue;
            }

            // Same tag by SmartThings device ID, or by its own serial (a tag that was reset and
            // re-added in SmartThings gets a new device ID but keeps its serial). Archived ones count
            // too: they're updated quietly and stay archived.
            $tracker = Tracker::where('smartthings_device_id', $deviceId)->first()
                ?? ($serial ? Tracker::where('identifier', $serial)->first() : null);
            $isNew = $tracker === null;

            // Which generation the tag is: Samsung's model number (EI-T5900 = SmartTag3,
            // EI-T5600 = SmartTag2), its presentation id (IM-SmartTag3-BLE-UWB) and factory
            // name (Tag3(UWB)) all say it; any one is enough.
            $text = fn (mixed $v): ?string => is_string($v) ? $v : null;
            $model = Tracker::smartTagModelFrom(
                $text($meta['vendor']['modelName'] ?? null),
                $text($device['presentationId'] ?? null),
                $text($device['name'] ?? null),
            );

            $tracker ??= new Tracker([
                'label' => $stName,
                'model' => $model,
                'battery_type' => 'CR2032',
                'battery_life_days' => Tracker::smartTagLifeDays($model)[0],
                'warn_days_before' => 30,
            ]);

            // A tag first synced as a plain "Galaxy SmartTag" gets its generation once it's known.
            // A model the user picked by hand is left alone.
            if (! $isNew && $tracker->model === Tracker::SMARTTAG && $model !== Tracker::SMARTTAG) {
                $tracker->battery_life_days = Tracker::lifeDaysForModelChange((int) $tracker->battery_life_days, $tracker->model, $model);
                $tracker->model = $model;
            }

            $battery = $meta['battery'] ?? null;
            $seen = $meta['lastKnownConnection']['updated'] ?? null;

            $tracker->forceFill([
                'smartthings_device_id' => $deviceId,
                'smartthings_label' => $stName,
                'identifier' => $tracker->identifier ?: $serial,
                'last_seen_at' => $this->time($seen) ?? $tracker->last_seen_at,
                'synced_at' => now(),
            ]);

            // Tags only report a battery level when a phone was near them recently;
            // keep the previous reading when this sync has none.
            if (is_array($battery) && ! empty($battery['level'])) {
                $tracker->forceFill([
                    'synced_battery_level' => strtoupper((string) $battery['level']),
                    'synced_battery_at' => $this->time($battery['updated'] ?? null) ?? now(),
                ]);
            }

            $this->applyLocation($token, $device, $tracker);

            $tracker->save();

            if ($tracker->synced_battery_level && $tracker->synced_battery_at) {
                TrackerBatteryReading::firstOrCreate(
                    ['tracker_id' => $tracker->id, 'reported_at' => $tracker->synced_battery_at],
                    ['level' => $tracker->synced_battery_level],
                );
            }

            if ($isNew) {
                $created[] = $tracker->label;
            } else {
                $updated[] = $tracker->label;
            }
        }

        $this->connection->updateStatus([
            'last_sync' => now()->toIso8601String(),
            'last_error' => null,
            'homes' => $this->homes($token) ?? ($this->connection->rawStatus()['homes'] ?? []),
        ]);

        return ['created' => $created, 'updated' => $updated, 'total' => count($created) + count($updated)];
    }

    /** @return list<array<string, mixed>> */
    private function tags(string $token, ?string $home = null): array
    {
        $tags = [];
        $url = self::API.'devices'.($home ? '?locationId='.rawurlencode($home) : '');
        $pages = 0;

        while ($url && $pages++ < self::MAX_PAGES) {
            $res = $this->get($token, $url);

            foreach ($res->json('items') ?? [] as $device) {
                if ($this->isTag($device) && (! $home || ($device['locationId'] ?? null) === $home)) {
                    $tags[] = $device;
                }
            }

            $next = $res->json('_links.next.href');
            // Only ever send the token to SmartThings itself.
            $url = is_string($next) && str_starts_with($next, self::API) ? $next : null;
        }

        return $tags;
    }

    /**
     * Names of the SmartThings homes ("locations") on the account, to show which account is linked.
     * Needs the token's "Locations → See all locations" permission; quietly skipped without it.
     *
     * @return list<string>|null
     */
    private function homes(string $token): ?array
    {
        try {
            $res = Http::withToken($token)->acceptJson()->timeout(10)->get(self::API.'locations');
        } catch (ConnectionException) {
            return null;
        }

        if (! $res->successful()) {
            return null;
        }

        return collect($res->json('items') ?? [])->pluck('name')->filter()->map(fn ($n) => (string) $n)->values()->all();
    }

    /** @var array<string, array<string, mixed>|null> per-sync cache of homes and rooms */
    private array $places = [];

    /**
     * Where is the tag? Tried in order:
     *  1. the tag's own position (SmartTags usually don't share it — SmartThings Find keeps it);
     *  2. the phone that last saw the tag, if that phone reported a position within an hour of it;
     *  3. always recorded as well: the SmartThings home and room the tag is assigned to.
     * Failures here never stop the sync.
     *
     * @param  array<string, mixed>  $device
     */
    private function applyLocation(string $token, array $device, Tracker $tracker): void
    {
        $tracker->location_checked_at = now();
        $seen = $device['bleD2D']['metadata']['lastKnownConnection'] ?? [];

        if ($pos = $this->position($token, (string) $device['deviceId'])) {
            $tracker->forceFill($pos + ['location_source' => 'tag']);
        } elseif (! empty($seen['connectedDevice']['id']) && ($seenAt = $this->time($seen['updated'] ?? null))
            && ($pos = $this->position($token, (string) $seen['connectedDevice']['id']))
            && abs($pos['location_at']->diffInMinutes($seenAt)) <= 60) {
            $tracker->forceFill($pos + ['location_source' => 'phone']);
        }

        // Assigned home / room (needs "Locations → See all locations" on the token).
        $home = ! empty($device['locationId']) ? $this->place($token, 'locations/'.rawurlencode((string) $device['locationId'])) : null;
        $room = $home && ! empty($device['roomId'])
            ? $this->place($token, 'locations/'.rawurlencode((string) $device['locationId']).'/rooms/'.rawurlencode((string) $device['roomId']))
            : null;

        if ($home) {
            $tracker->forceFill([
                'home_name' => $home['name'] ?? null,
                'room_name' => $room['name'] ?? null,
                'home_lat' => is_numeric($home['latitude'] ?? null) ? round((float) $home['latitude'], 7) : null,
                'home_lng' => is_numeric($home['longitude'] ?? null) ? round((float) $home['longitude'], 7) : null,
            ]);
        }
    }

    /**
     * A device's geolocation, or null when SmartThings has none (all nulls is the usual answer for tags).
     *
     * @return array{location_lat: float, location_lng: float, location_accuracy_m: ?int, location_at: CarbonImmutable}|null
     */
    private function position(string $token, string $deviceId): ?array
    {
        try {
            $res = Http::withToken($token)->acceptJson()->timeout(10)
                ->get(self::API.'devices/'.rawurlencode($deviceId).'/components/main/capabilities/geolocation/status');
        } catch (ConnectionException) {
            return null;
        }

        $lat = $res->successful() ? $res->json('latitude.value') : null;
        $lng = $res->successful() ? $res->json('longitude.value') : null;

        if (! is_numeric($lat) || ! is_numeric($lng) || abs((float) $lat) > 90 || abs((float) $lng) > 180) {
            return null;
        }

        $raw = $res->json('lastUpdateTime.value') ?? $res->json('latitude.timestamp');
        $at = is_numeric($raw) ? $this->time($raw) : (is_string($raw) ? rescue(fn () => CarbonImmutable::parse($raw), null, false) : null);
        $accuracy = $res->json('accuracy.value');

        return [
            'location_lat' => round((float) $lat, 7),
            'location_lng' => round((float) $lng, 7),
            'location_accuracy_m' => is_numeric($accuracy) ? (int) round((float) $accuracy) : null,
            'location_at' => $at ?? CarbonImmutable::now(),
        ];
    }

    /** @return array<string, mixed>|null */
    private function place(string $token, string $path): ?array
    {
        if (array_key_exists($path, $this->places)) {
            return $this->places[$path];
        }

        try {
            $res = Http::withToken($token)->acceptJson()->timeout(10)->get(self::API.$path);
        } catch (ConnectionException) {
            return $this->places[$path] = null;
        }

        return $this->places[$path] = $res->successful() ? $res->json() : null;
    }

    /** @param  array<string, mixed>  $device */
    private function isTag(array $device): bool
    {
        if (empty($device['deviceId'])) {
            return false;
        }

        if (($device['type'] ?? null) === 'BLE_D2D' && isset($device['bleD2D'])) {
            return true;
        }

        foreach ($device['components'] ?? [] as $component) {
            foreach ($component['categories'] ?? [] as $category) {
                if (($category['name'] ?? null) === 'BluetoothTracker') {
                    return true;
                }
            }
        }

        return false;
    }

    private function get(string $token, string $url): Response
    {
        try {
            $res = Http::withToken($token)->acceptJson()->timeout(20)->connectTimeout(10)->get($url);
        } catch (ConnectionException) {
            throw new RuntimeException('Could not reach SmartThings. Check the internet connection and try again.');
        }

        if ($res->successful()) {
            return $res;
        }

        if ($res->status() === 401) {
            throw new TokenRejected('SmartThings didn’t accept that token — it may have expired (tokens last 24 hours). Make a new one and paste it again.');
        }

        throw new RuntimeException(match ($res->status()) {
            403 => 'That token can’t read devices. When you make the token, tick “Devices → See all devices” (r:devices:*).',
            429 => 'SmartThings is limiting requests right now.'.($this->retryText($res) ?? ' Try again in a minute.'),
            default => 'SmartThings answered with error '.$res->status().'. Try again in a minute.',
        });
    }

    private function retryText(Response $res): ?string
    {
        $after = $res->header('Retry-After');

        return is_numeric($after) ? ' Try again after '.now()->addSeconds((int) $after)->format('g:i A T').'.' : null;
    }

    /** SmartThings sends seconds or milliseconds since 1970. */
    private function time(mixed $value): ?CarbonImmutable
    {
        if (! is_numeric($value) || (int) $value <= 0) {
            return null;
        }

        $ts = (int) $value > 100_000_000_000 ? intdiv((int) $value, 1000) : (int) $value;

        return CarbonImmutable::createFromTimestamp($ts);
    }
}
