<?php

namespace App\Notifications\Channels;

use App\Services\Push\Pusher;
use Illuminate\Notifications\Notification;

/** Laravel notification channel: sends $notification->toPush() to the user's phones. */
class PushChannel
{
    public function __construct(private Pusher $pusher) {}

    public function send(object $notifiable, Notification $notification): void
    {
        if (! method_exists($notification, 'toPush')) {
            return;
        }

        /** @var array{title: string, body: string, url: string}|null $push */
        $push = $notification->toPush($notifiable);

        if ($push !== null) {
            // A failed push never stops the in-app / email alerts; errors are logged.
            $this->pusher->send([$notifiable], $push['title'], $push['body'], $push['url']);
        }
    }
}
