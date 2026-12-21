<?php

namespace App\Notifications;

use App\Models\User;
use App\Notifications\Channels\PushChannel;
use App\Services\Push\Firebase;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * A new Android app version was published (php artisan android:publish). Only for people who
 * ticked "New Android app version" in Settings → Notifications (off until they do).
 */
class AppVersionPublished extends Notification
{
    public function __construct(
        public string $version,
        public bool $test = false,
    ) {}

    /** @return array<int, string> */
    public function via(object $notifiable): array
    {
        if (! $notifiable instanceof User) {
            return [];
        }

        $channels = [];

        if (in_array('app_update', $notifiable->pushAlertKinds(), true)
            && $notifiable->pushDevices()->exists() && app(Firebase::class)->configured()) {
            $channels[] = PushChannel::class;
        }

        if (in_array('app_update', $notifiable->emailAlertKinds(), true)
            && ! in_array(config('mail.default'), ['log', 'array', null], true)) {
            $channels[] = 'mail';
        }

        return $channels;
    }

    private function title(): string
    {
        return "Remmo Inventory {$this->version}".($this->test ? ' (test build)' : '').' is out';
    }

    /** @return array{title: string, body: string, url: string} */
    public function toPush(object $notifiable): array
    {
        return [
            'title' => $this->title(),
            'body' => 'Open the app: it downloads the update in the background and installs it when you’re not using it.',
            'url' => '/settings/android',
        ];
    }

    public function toMail(object $notifiable): MailMessage
    {
        return (new MailMessage)
            ->subject($this->title())
            ->greeting($this->title())
            ->line('Open the Android app: it downloads the update in the background and installs it when you’re not using it.')
            ->action('Open the app', url('/settings/android'))
            ->line('You get this because “New Android app version” is ticked in Settings → Notifications.')
            ->salutation('— Remmo Inventory');
    }
}
