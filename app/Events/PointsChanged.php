<?php

namespace App\Events;

use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcastNow;

/** Someone got points (or a reward was handed over): their app plays the celebration. */
class PointsChanged implements ShouldBroadcastNow
{
    public function __construct(public int $userId) {}

    /** @return list<PrivateChannel> */
    public function broadcastOn(): array
    {
        return [new PrivateChannel("chat.user.{$this->userId}")];
    }

    public function broadcastAs(): string
    {
        return 'points.changed';
    }

    /** @return array<string, never> */
    public function broadcastWith(): array
    {
        return []; // the app asks what's new
    }
}
