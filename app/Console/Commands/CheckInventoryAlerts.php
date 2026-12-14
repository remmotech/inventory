<?php

namespace App\Console\Commands;

use App\Models\Item;
use App\Models\Tracker;
use App\Models\User;
use App\Notifications\InventoryAlert;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Notification;

/**
 * Runs daily (see routes/console.php).
 *
 * Alerts once when a tracker battery becomes "due soon", once when it becomes
 * "overdue", then repeats overdue reminders every N days until replaced.
 * Low stock alerts once until the quantity goes back above the minimum.
 */
class CheckInventoryAlerts extends Command
{
    /** @var string */
    protected $signature = 'inventory:check-alerts {--dry-run : List what would be sent without sending}';

    /** @var string */
    protected $description = 'Send alerts for tracker batteries that are due or overdue, and for low stock items';

    public function handle(): int
    {
        $repeatDays = (int) config('inventory.alerts.repeat_overdue_days', 7);
        $lines = [];
        $toMark = [];

        foreach (Tracker::with('item:id,name')->get() as $tracker) {
            $level = $tracker->battery_level;

            if (! in_array($level, [Tracker::LEVEL_DUE_SOON, Tracker::LEVEL_OVERDUE], true)) {
                continue;
            }

            $isNewLevel = $tracker->last_alert_level !== $level;
            $repeatDue = $level === Tracker::LEVEL_OVERDUE
                && $repeatDays > 0
                && $tracker->last_alerted_at?->lte(now()->subDays($repeatDays));

            if (! $isNewLevel && ! $repeatDue) {
                continue;
            }

            $days = $tracker->days_left;
            $detail = $level === Tracker::LEVEL_OVERDUE
                ? 'battery overdue by '.abs($days).' '.str('day')->plural(abs($days))." (due {$tracker->battery_due_at})"
                : "battery due in {$days} ".str('day')->plural($days)." ({$tracker->battery_due_at})";

            $lines[] = [
                'kind' => 'battery',
                'level' => $level,
                'title' => $tracker->label.($tracker->item ? " · {$tracker->item->name}" : ''),
                'detail' => $detail,
                'url' => "/trackers/{$tracker->id}",
            ];
            $toMark[] = [$tracker, $level];
        }

        $lowItems = Item::lowStock()->whereNull('low_stock_alerted_at')->get();

        foreach ($lowItems as $item) {
            $lines[] = [
                'kind' => 'stock',
                'level' => 'low_stock',
                'title' => $item->name,
                'detail' => "only {$item->quantity} left (minimum {$item->min_quantity})",
                'url' => "/items/{$item->id}",
            ];
        }

        if ($lines === []) {
            $this->info('Nothing needs attention.');

            return self::SUCCESS;
        }

        foreach ($lines as $line) {
            $this->line("[{$line['level']}] {$line['title']} — {$line['detail']}");
        }

        if ($this->option('dry-run')) {
            $this->warn('Dry run: nothing sent.');

            return self::SUCCESS;
        }

        Notification::send(User::all(), new InventoryAlert($lines));

        foreach ($toMark as [$tracker, $level]) {
            $tracker->forceFill(['last_alert_level' => $level, 'last_alerted_at' => now()])->save();
        }
        Item::whereKey($lowItems->modelKeys())->update(['low_stock_alerted_at' => now()]);

        $this->info('Sent '.count($lines).' alert line(s) to '.User::count().' user(s).');

        return self::SUCCESS;
    }
}
