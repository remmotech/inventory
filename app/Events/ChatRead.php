<?php

namespace App\Events;

use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcastNow;

/** Someone read up to a message: the "Seen" ticks move for the others. */
class ChatRead implements ShouldBroadcastNow
{
    /** @param  list<int>  $memberIds */
    public function __construct(
        public int $conversationId,
        public int $userId,
        public int $lastReadMessageId,
        public array $memberIds,
    ) {}

    /** @return list<PrivateChannel> */
    public function broadcastOn(): array
    {
        return array_map(fn (int $id) => new PrivateChannel("chat.user.{$id}"), $this->memberIds);
    }

    public function broadcastAs(): string
    {
        return 'chat.read';
    }

    /** @return array<string, int> */
    public function broadcastWith(): array
    {
        return [
            'conversation_id' => $this->conversationId,
            'user_id' => $this->userId,
            'last_read_message_id' => $this->lastReadMessageId,
        ];
    }
}
