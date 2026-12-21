<?php

namespace App\Events;

use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcastNow;

/**
 * Call setup between two people's devices: incoming, answered, ended, and the connection
 * details they swap (relayed only: the call itself goes phone to phone).
 */
class CallEvent implements ShouldBroadcastNow
{
    /**
     * @param  array<string, mixed>  $payload
     * @param  list<int>  $userIds
     */
    public function __construct(public string $name, public array $payload, public array $userIds) {}

    /** @return list<PrivateChannel> */
    public function broadcastOn(): array
    {
        return array_map(fn (int $id) => new PrivateChannel("chat.user.{$id}"), array_values(array_unique($this->userIds)));
    }

    public function broadcastAs(): string
    {
        return "call.{$this->name}";
    }

    /** @return array<string, mixed> */
    public function broadcastWith(): array
    {
        return $this->payload;
    }
}
