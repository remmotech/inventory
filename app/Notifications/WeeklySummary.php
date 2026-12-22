<?php

namespace App\Notifications;

use App\Models\Item;
use App\Models\Rental;
use App\Services\Reports;
use Illuminate\Bus\Queueable;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/** Monday morning: last week's numbers, what's out, overdue, owed and low on stock. */
class WeeklySummary extends Notification
{
    use Queueable;

    public function __construct(public Reports $week) {}

    /** @return list<string> */
    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $m = $this->week->money();
        $aging = $this->week->aging();
        $usd = fn (float $v) => '$'.number_format($v, 2);
        $range = $this->week->from->format('M j').' – '.$this->week->to->format('M j');
        $out = Rental::active()->count();
        $dueThisWeek = Rental::active()->whereBetween('due_at', [today()->toDateString(), today()->addDays(6)->toDateString()])->count();
        $low = Item::whereNull('archived_at')->where('min_quantity', '>', 0)->whereColumn('quantity', '<=', 'min_quantity')->orderBy('name')->pluck('name');
        $owed = array_sum($aging['buckets']);

        $mail = (new MailMessage)
            ->subject("Weekly summary: {$range}")
            ->greeting('Your week at a glance')
            ->line("**Last week ({$range})**")
            ->line("Income: {$usd($m['income'])}: rentals {$usd($m['rental_income'])} ({$m['rentals_count']}), sales {$usd($m['sales_total'])} ({$m['sales_count']}, {$usd($m['sales_profit'])} profit)")
            ->line("Charges billed: {$usd($m['charges_total'])} ({$m['charges_count']})")
            ->line('**Now**')
            ->line("Rentals out: {$out}, {$dueThisWeek} due back this week")
            ->line('Overdue: '.count($aging['overdue']))
            ->line("Owed for rentals: {$usd($owed)}".($aging['buckets']['31_60'] + $aging['buckets']['61_90'] + $aging['buckets']['90_plus'] > 0
                ? ' ('.$usd($aging['buckets']['31_60'] + $aging['buckets']['61_90'] + $aging['buckets']['90_plus']).' over 30 days late)'
                : ''))
            ->line('Low on stock: '.($low->isEmpty() ? 'nothing' : $low->take(10)->implode(', ').($low->count() > 10 ? ' and '.($low->count() - 10).' more' : '')));

        foreach (array_slice($aging['overdue'], 0, 10) as $o) {
            $mail->line("• Overdue: {$o['item']}".($o['quantity'] > 1 ? " ×{$o['quantity']}" : '')." – {$o['customer']}, {$o['days_late']} ".str('day')->plural($o['days_late']).' late');
        }

        return $mail->action('Open Reports', url('/reports?from='.$this->week->from->toDateString().'&to='.$this->week->to->toDateString()))
            ->line('Change this email in Settings → Notifications.');
    }
}
