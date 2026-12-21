<?php

namespace App\Events;

use App\Models\Message;
use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcastNow;

/** A message was edited, deleted for everyone, or got a reaction. */
class ChatMessageUpdated implements ShouldBroadcastNow
{
    /** @param  list<int>  $memberIds */
    public function __construct(public Message $message, public array $memberIds) {}

    /** @return list<PrivateChannel> */
    public function broadcastOn(): array
    {
        return array_map(fn (int $id) => new PrivateChannel("chat.user.{$id}"), $this->memberIds);
    }

    public function broadcastAs(): string
    {
        return 'chat.updated';
    }

    /** @return array<string, mixed> */
    public function broadcastWith(): array
    {
        return ['message' => $this->message->present()];
    }
}
