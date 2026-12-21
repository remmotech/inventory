<?php

namespace App\Notifications;

use App\Models\User;
use App\Notifications\Channels\PushChannel;
use App\Services\Push\Firebase;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/** An alert an admin sends to everyone: Alerts page, phones, and optionally email. */
class Announcement extends Notification
{
    public function __construct(
        public string $title,
        public string $message,
        public string $from,
        public bool $email = false,
    ) {}

    /** @return array<int, string> */
    public function via(object $notifiable): array
    {
        $channels = ['database'];

        if ($notifiable instanceof User && $notifiable->pushDevices()->exists() && app(Firebase::class)->configured()) {
            $channels[] = PushChannel::class;
        }

        if ($this->email && ! in_array(config('mail.default'), ['log', 'array', null], true)) {
            $channels[] = 'mail';
        }

        return $channels;
    }

    /** Same shape as the daily alerts, so the Alerts page shows it. */
    public function toArray(object $notifiable): array
    {
        return [
            'summary' => $this->title,
            'lines' => [[
                'kind' => 'announcement',
                'level' => 'info',
                'title' => "From {$this->from}",
                'detail' => $this->message,
                'url' => '/alerts',
            ]],
        ];
    }

    /** @return array{title: string, body: string, url: string} */
    public function toPush(object $notifiable): array
    {
        return ['title' => $this->title, 'body' => $this->message, 'url' => '/alerts'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        return (new MailMessage)
            ->subject($this->title)
            ->greeting($this->title)
            ->line($this->message)
            ->line("— {$this->from}")
            ->action('Open the app', url('/alerts'))
            ->salutation('— Remmo Inventory');
    }
}
