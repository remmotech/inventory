<?php

use App\Models\Conversation;
use App\Models\User;
use App\Services\Chat\Chat;
use Illuminate\Support\Facades\Broadcast;

// Each person's own channel: new chat messages and "seen" updates for their chats.
Broadcast::channel('chat.user.{id}', fn (User $user, int $id) => $user->id === $id);

// One chat: typing indicators go here (only its members can listen or type).
Broadcast::channel('chat.conversation.{conversation}', fn (User $user, Conversation $conversation) => app(Chat::class)->isMember($user, $conversation));

// Who has the app open right now (the green "online" dots).
Broadcast::channel('chat.online', fn (User $user) => ['id' => $user->id, 'name' => $user->name]);
