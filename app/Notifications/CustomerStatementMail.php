<?php

namespace App\Notifications;

use App\Services\CustomerStatement;
use Carbon\CarbonImmutable;
use Illuminate\Bus\Queueable;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/** To a customer: their statement (what's out, what's owed, last month's activity). */
class CustomerStatementMail extends Notification
{
    use Queueable;

    public function __construct(public CustomerStatement $statement) {}

    /** @return list<string> */
    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $d = $this->statement->data();
        $usd = fn (float $v) => '$'.number_format($v, 2);
        $day = fn (string $date) => CarbonImmutable::parse($date)->format('M j');
        $from = config('mail.from.name') ?: config('app.name');
        $period = CarbonImmutable::parse($d['from'])->format('M j').' – '.CarbonImmutable::parse($d['to'])->format('M j, Y');

        $mail = (new MailMessage)
            ->subject("Your statement: {$period}")
            ->greeting("Hi {$d['customer']['name']},")
            ->line("Here’s your statement for {$period}.");

        $mail->line('**Balance owed: '.$usd($d['owed']).'**');

        foreach ($d['unpaid'] as $r) {
            $mail->line("• {$r['item']} – {$usd($r['price'])}, due {$day($r['due_at'])}");
        }

        if ($d['out']) {
            $mail->line('**Still out with you**');

            foreach ($d['out'] as $r) {
                $mail->line("• {$r['item']} – due back {$day($r['due_at'])}".($r['late'] ? ' (overdue)' : ''));
            }
        }

        if ($d['rentals'] || $d['sales'] || $d['charges']) {
            $mail->line("**Activity, {$period}**");

            foreach ($d['rentals'] as $r) {
                $mail->line("• {$day($r['rented_at'])}: rented {$r['item']}".($r['price'] ? ' – '.$usd($r['price']) : ''));
            }

            foreach ($d['sales'] as $s) {
                $mail->line("• {$day($s['date'])}: {$s['item']} – {$usd($s['total'])}");
            }

            foreach ($d['charges'] as $x) {
                $mail->line("• {$day($x['date'])}: {$x['name']} – {$usd($x['total'])}");
            }
        }

        return $mail->line('Questions? Just reply to this email.')->salutation("Thank you,\n{$from}");
    }
}
