<?php

namespace App\Console\Commands;

use App\Models\Item;
use App\Models\Rental;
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
 * Rentals: once when due back soon (default 2 days before), then every day
 * while overdue, until marked returned.
 */
class CheckInventoryAlerts extends Command
{
    /** @var string */
    protected $signature = 'inventory:check-alerts {--dry-run : List what would be sent without sending}';

    /** @var string */
    protected $description = 'Send alerts for rentals due back, tracker batteries due or overdue, and low stock items';

    public function handle(): int
    {
        $repeatDays = (int) config('inventory.alerts.repeat_overdue_days', 7);
        $lines = [];
        $toMark = [];
        $rentalsToMark = [];

        // Rentals first: getting gear back matters most.
        $rentalRepeat = max(1, (int) config('inventory.rentals.repeat_overdue_days', 1));

        foreach (Rental::active()->with('item:id,name')->orderBy('due_at')->get() as $rental) {
            $level = $rental->status;

            if (! in_array($level, [Rental::STATUS_DUE_SOON, Rental::STATUS_OVERDUE], true)) {
                continue;
            }

            $isNewLevel = $rental->last_alert_level !== $level;
            // "Not on the same day twice": compare calendar days, not exact hours.
            $repeatDue = $level === Rental::STATUS_OVERDUE
                && $rental->last_alerted_at?->startOfDay()->lte(now()->startOfDay()->subDays($rentalRepeat));

            if (! $isNewLevel && ! $repeatDue) {
                continue;
            }

            $days = (int) $rental->days_left;
            $due = $rental->due_at->format('D M j');
            $detail = match (true) {
                $days < 0 => 'overdue by '.abs($days).' '.str('day')->plural(abs($days))." (was due {$due})",
                $days === 0 => "due back today ({$due})",
                default => "due back in {$days} ".str('day')->plural($days)." ({$due})",
            };

            $lines[] = [
                'kind' => 'rental',
                'level' => $level,
                'title' => ($rental->item?->name ?? 'Item').($rental->quantity > 1 ? " ×{$rental->quantity}" : '')." · {$rental->customer_name}",
                'detail' => $detail,
                'url' => "/rentals/{$rental->id}/edit",
            ];
            $rentalsToMark[] = [$rental, $level];
        }

        foreach (Tracker::active()->with('item:id,name')->get() as $tracker) {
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
            $when = $days < 0
                ? 'overdue by '.abs($days).' '.str('day')->plural(abs($days))." (due {$tracker->battery_due_at})"
                : "due in {$days} ".str('day')->plural($days)." ({$tracker->battery_due_at})";

            $detail = match ($tracker->battery_source) {
                'synced' => 'the tag reports its battery is '.str_replace('_', ' ', strtolower($tracker->synced_battery_level))
                    .' (as of '.$tracker->synced_battery_at->format('M j').") — predicted to run out {$tracker->battery_due_at}",
                'predicted' => "battery {$when}, predicted from the tag's ".strtolower($tracker->synced_battery_level)
                    .' reading on '.$tracker->synced_battery_at->format('M j'),
                default => "battery {$when}",
            };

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

        foreach ($rentalsToMark as [$rental, $level]) {
            $rental->forceFill(['last_alert_level' => $level, 'last_alerted_at' => now()])->save();
        }

        foreach ($toMark as [$tracker, $level]) {
            $tracker->forceFill(['last_alert_level' => $level, 'last_alerted_at' => now()])->save();
        }
        Item::whereKey($lowItems->modelKeys())->update(['low_stock_alerted_at' => now()]);

        $this->info('Sent '.count($lines).' alert line(s) to '.User::count().' user(s).');

        return self::SUCCESS;
    }
}
