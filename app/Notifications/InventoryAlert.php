<?php

namespace App\Notifications;

use App\Models\User;
use App\Notifications\Channels\PushChannel;
use App\Services\Push\Firebase;
use App\Support\PushSettings;
use Illuminate\Bus\Queueable;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * One digest per run: rentals due back / overdue, batteries due soon / overdue, low stock items.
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

        if ($notifiable instanceof User && $notifiable->pushDevices()->exists() && app(Firebase::class)->configured()) {
            $channels[] = PushChannel::class;
        }

        return $channels;
    }

    /**
     * The push notification: only the alert types an admin chose on the Push page.
     *
     * @return array{title: string, body: string, url: string}|null
     */
    public function toPush(object $notifiable): ?array
    {
        $enabled = PushSettings::enabled();
        $lines = array_values(array_filter($this->lines, fn (array $l) => in_array(PushSettings::kindOf($l), $enabled, true)));

        if ($lines === []) {
            return null;
        }

        $body = collect($lines)->take(3)->map(fn (array $l) => "{$l['title']} — {$l['detail']}")->implode("\n");

        if (count($lines) > 3) {
            $body .= "\n+".(count($lines) - 3).' more';
        }

        return [
            'title' => (new self($lines))->summary(),
            'body' => $body,
            // One alert opens that rental / tracker / item; several open the Alerts page.
            'url' => count($lines) === 1 ? $lines[0]['url'] : '/alerts',
        ];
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
        $lines = collect($this->lines);
        $count = fn (string $kind, string $level) => $lines->where('kind', $kind)->where('level', $level)->count();
        $n = fn (int $c, string $one, string $many) => $c ? $c.' '.($c === 1 ? $one : $many) : null;

        $parts = array_filter([
            $n($count('rental', 'overdue'), 'rental overdue', 'rentals overdue'),
            $n($count('rental', 'due_soon'), 'rental due back soon', 'rentals due back soon'),
            $n($count('battery', 'overdue'), 'battery overdue', 'batteries overdue'),
            $n($count('battery', 'due_soon'), 'battery due soon', 'batteries due soon'),
            $n($lines->where('kind', 'stock')->count(), 'item low on stock', 'items low on stock'),
        ]);

        return implode(', ', $parts) ?: 'Inventory alerts';
    }
}
