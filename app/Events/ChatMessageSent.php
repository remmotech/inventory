<?php

namespace App\Events;

use App\Models\Message;
use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcastNow;

/** A new chat message, sent straight to each member's own channel. */
class ChatMessageSent implements ShouldBroadcastNow
{
    /** @param  list<int>  $memberIds */
    public function __construct(public Message $message, public string $type, public array $memberIds) {}

    /** @return list<PrivateChannel> */
    public function broadcastOn(): array
    {
        return array_map(fn (int $id) => new PrivateChannel("chat.user.{$id}"), $this->memberIds);
    }

    public function broadcastAs(): string
    {
        return 'chat.message';
    }

    /** @return array<string, mixed> */
    public function broadcastWith(): array
    {
        return ['message' => $this->message->present(), 'type' => $this->type];
    }
}
