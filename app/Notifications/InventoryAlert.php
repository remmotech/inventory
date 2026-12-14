<?php

namespace App\Notifications;

use Illuminate\Bus\Queueable;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * One digest per run: batteries due soon / overdue + low stock items.
 *
 * @phpstan-type Line array{kind: string, level: string, title: string, detail: string, url: string}
 */
class InventoryAlert extends Notification
{
    use Queueable;

    /**
     * @param  array<int, Line>  $lines
     */
    public function __construct(public array $lines) {}

    /** @return array<int, string> */
    public function via(object $notifiable): array
    {
        $channels = ['database'];

        if (config('inventory.alerts.mail')) {
            $channels[] = 'mail';
        }

        return $channels;
    }

    public function toMail(object $notifiable): MailMessage
    {
        $mail = (new MailMessage)
            ->subject($this->summary())
            ->greeting('Inventory alerts')
            ->line('These need your attention:');

        foreach ($this->lines as $line) {
            $icon = match ($line['level']) {
                'overdue' => '🔴',
                'due_soon' => '🟠',
                default => '🟡',
            };
            $mail->line("{$icon} **{$line['title']}** — {$line['detail']}");
        }

        return $mail->action('Open dashboard', url('/dashboard'));
    }

    /** @return array<string, mixed> */
    public function toArray(object $notifiable): array
    {
        return [
            'summary' => $this->summary(),
            'lines' => $this->lines,
        ];
    }

    public function summary(): string
    {
        $overdue = collect($this->lines)->where('level', 'overdue')->count();
        $dueSoon = collect($this->lines)->where('level', 'due_soon')->count();
        $low = collect($this->lines)->where('kind', 'stock')->count();

        $parts = array_filter([
            $overdue ? "{$overdue} battery overdue" : null,
            $dueSoon ? "{$dueSoon} battery due soon" : null,
            $low ? "{$low} item low on stock" : null,
        ]);

        return implode(', ', $parts) ?: 'Inventory alerts';
    }
}
