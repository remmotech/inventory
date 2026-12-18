<?php

namespace App\Services\Push;

use App\Models\PushDevice;
use App\Models\User;
use Illuminate\Support\Collection;
use Throwable;

/** Sends one notification to every phone of the given users, and forgets phones Firebase no longer knows. */
class Pusher
{
    public function __construct(private Firebase $firebase) {}

    public function configured(): bool
    {
        return $this->firebase->configured();
    }

    /**
     * @param  iterable<User>|Collection<int, PushDevice>  $to  users, or specific phones
     * @return array{sent: int, removed: int, failed: int, error: ?string}
     */
    public function send(iterable $to, string $title, string $body, string $url = '/alerts'): array
    {
        $devices = collect($to)->flatMap(fn ($x) => $x instanceof PushDevice ? [$x] : $x->pushDevices);
        $result = ['sent' => 0, 'removed' => 0, 'failed' => 0, 'error' => null];

        foreach ($devices as $device) {
            try {
                if ($this->firebase->send($device->token, $title, $body, $url)) {
                    $result['sent']++;
                } else {
                    $device->delete();
                    $result['removed']++;
                }
            } catch (Throwable $e) {
                $result['failed']++;
                $result['error'] ??= $e->getMessage();
                report($e);
            }
        }

        return $result;
    }
}
