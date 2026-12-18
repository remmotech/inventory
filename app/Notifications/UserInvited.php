<?php

namespace App\Notifications;

use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;
use Carbon\CarbonInterface;

/** Invite email: website + Android app links and a one-time username and password. */
class UserInvited extends Notification
{
    public function __construct(
        public string $invitedBy,
        public string $username,
        public string $password,
        public CarbonInterface $expiresAt,
        public ?string $appUrl,
    ) {}

    /** @return array<int, string> */
    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $site = url('/login');
        $expires = $this->expiresAt->format('l, F j');

        $mail = (new MailMessage)
            ->subject("{$this->invitedBy} invited you to Remmo Inventory")
            ->greeting("Hi {$notifiable->name},")
            ->line("{$this->invitedBy} has invited you to Remmo Inventory, the app for our inventory, rentals and trackers.");

        if ($this->appUrl) {
            $mail->line('**1. Get the app**')
                ->line("On an Android phone, download and install the app: [Download the Android app]({$this->appUrl}). If your phone asks, allow installing apps from your browser.")
                ->line("On an iPhone or a computer, use the website instead: [{$site}]({$site})");
        } else {
            $mail->line('**1. Open the website**')->line("[{$site}]({$site})");
        }

        return $mail->line('**2. Sign in with these one-time details**')
            ->line("Username: **{$this->username}**")
            ->line("Password: **{$this->password}**")
            ->line('**3. Choose your own username and password**')
            ->line('Right after signing in you pick your own username and password; the one-time details then stop working.')
            ->action('Sign in now', $site)
            ->line("These one-time details work until {$expires}. If they’ve expired, ask {$this->invitedBy} to send a new invite.")
            ->salutation('— Remmo Inventory');
    }
}
