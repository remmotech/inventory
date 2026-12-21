<?php

namespace App\Services\SmartThings;

use App\Models\Tracker;
use RuntimeException;
use Throwable;

/**
 * Hourly / "Sync now" with the SmartThings Find sign-in:
 *  1. battery and last seen through the official device API, with the same token
 *     (skipped when a pasted or signed-in SmartThings token already does it);
 *  2. the position of each of OUR tags from SmartThings Find.
 */
class FindSync
{
    public function __construct(
        private FindConnection $find,
        private TrackerSync $trackers,
        private Connection $connection,
    ) {}

    /** @return array{tags: int, located: int} */
    public function run(): array
    {
        // Syncs aren't people's actions: keep them out of the activity log.
        return \App\Models\Activity::quietly(fn () => $this->runNow());
    }

    private function runNow(): array
    {
        $token = $this->find->token() ?? throw new RuntimeException('SmartThings Find isn’t connected (or the sign-in ended). Connect again.');

        if ($this->connection->token() === null) {
            try {
                $this->trackers->run($token, ownToken: false, home: $this->find->home());
            } catch (Throwable) {
                // Locations below still work; battery comes from the last readings.
            }
        }

        $trackers = Tracker::active()->whereNotNull('smartthings_device_id')->get();

        try {
            $positions = $this->find->tagLocations($trackers->pluck('smartthings_device_id')->map(fn ($id) => (string) $id)->all());
        } catch (RuntimeException $e) {
            $this->find->updateStatus(['last_error' => $e->getMessage()]);

            throw $e;
        }

        $located = 0;

        foreach ($trackers as $tracker) {
            $pos = $positions[(string) $tracker->smartthings_device_id] ?? null;
            $tracker->location_checked_at = now();

            // Keep whichever position is newest (Find, or the tag/phone position from the official API).
            if ($pos && ($tracker->location_at === null || $pos['at']->gte($tracker->location_at))) {
                $tracker->forceFill([
                    'location_lat' => $pos['lat'],
                    'location_lng' => $pos['lng'],
                    'location_accuracy_m' => $pos['accuracy'],
                    'location_at' => $pos['at'],
                    'location_source' => 'find',
                ]);
            }

            $located += $pos ? 1 : 0;
            $tracker->save();
        }

        $this->find->updateStatus(['last_sync' => now()->toIso8601String(), 'last_error' => null, 'located' => $located]);

        return ['tags' => $trackers->count(), 'located' => $located];
    }
}
