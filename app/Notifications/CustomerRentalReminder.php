<?php

namespace App\Notifications;

use App\Models\Rental;
use Illuminate\Bus\Queueable;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/** To the customer: their rental is due back tomorrow, or is overdue. */
class CustomerRentalReminder extends Notification
{
    use Queueable;

    public function __construct(public Rental $rental, public string $kind) {}

    /** @return list<string> */
    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $r = $this->rental;
        $item = ($r->item?->name ?? 'the item you rented').($r->quantity > 1 ? " (×{$r->quantity})" : '');
        $due = $r->due_at->format('l, F j');
        $name = $r->customer?->name ?? $r->customer_name;
        $from = config('mail.from.name') ?: config('app.name');
        $mail = (new MailMessage)->greeting($name ? "Hi {$name}," : 'Hi,');

        if ($this->kind === 'overdue') {
            $days = -$r->days_left;

            return $mail->subject("Reminder: {$item} was due back {$r->due_at->format('M j')}")
                ->line("{$item} was due back on {$due} ({$days} ".str('day')->plural($days).' ago).')
                ->line('Please return it as soon as you can, or reply to this email if you need more time.')
                ->salutation("Thank you,\n{$from}");
        }

        return $mail->subject("Reminder: {$item} is due back tomorrow")
            ->line("Just a reminder that {$item} is due back tomorrow, {$due}.")
            ->line('If you need it for longer, reply to this email and let us know.')
            ->salutation("Thank you,\n{$from}");
    }
}
