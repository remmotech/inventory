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
    /** Alert this many days before a warranty ends. */
    public const WARRANTY_DAYS = 30;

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

            $detail = self::batteryDetail($tracker);

            $lines[] = [
                'kind' => 'battery',
                'level' => $level,
                'title' => $tracker->label.($tracker->item ? " · {$tracker->item->name}" : ''),
                'detail' => $detail,
                'url' => "/trackers/{$tracker->id}",
            ];
            $toMark[] = [$tracker, $level];
        }

        $lowItems = Item::active()->lowStock()->whereNull('low_stock_alerted_at')->get();

        foreach ($lowItems as $item) {
            $lines[] = [
                'kind' => 'stock',
                'level' => 'low_stock',
                'title' => $item->name,
                'detail' => "only {$item->quantity} left (minimum {$item->min_quantity})",
                'url' => "/items/{$item->id}",
            ];
        }

        // Warranties ending in the next 30 days (once per date).
        $warranties = Item::active()->whereNotNull('warranty_until')->whereNull('warranty_alerted_at')
            ->whereBetween('warranty_until', [today()->toDateString(), today()->addDays(self::WARRANTY_DAYS)->toDateString()])->get();

        foreach ($warranties as $item) {
            $days = (int) today()->diffInDays($item->warranty_until);
            $lines[] = [
                'kind' => 'warranty',
                'level' => 'expiring',
                'title' => $item->name.($item->serial_number ? " ({$item->serial_number})" : ''),
                'detail' => 'warranty ends '.($days === 0 ? 'today' : "in {$days} ".str('day')->plural($days)).', '.$item->warranty_until->format('M j'),
                'url' => "/items/{$item->id}",
            ];
        }

        // Maintenance: once when it comes due, then weekly while it's late.
        $maintenance = \App\Models\MaintenanceTask::with('item:id,name')->due()
            ->where(fn ($q) => $q->whereNull('alerted_at')->orWhere('alerted_at', '<=', now()->subDays(7)))->get();

        foreach ($maintenance as $task) {
            $late = (int) $task->next_due->diffInDays(today());
            $lines[] = [
                'kind' => 'maintenance',
                'level' => $late > 0 ? 'overdue' : 'due',
                'title' => $task->title.($task->item ? " — {$task->item->name}" : ''),
                'detail' => $late > 0 ? "maintenance {$late} ".str('day')->plural($late).' late' : 'maintenance due today',
                'url' => '/maintenance',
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

        foreach ($warranties as $item) {
            $item->forceFill(['warranty_alerted_at' => now()])->saveQuietly();
        }

        foreach ($maintenance as $task) {
            $task->forceFill(['alerted_at' => now()])->save();
        }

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

    /**
     * Plain-English battery line for the alert email/push, e.g.
     *   "battery probably ran out around Dec 3 — the tag last reported "low" on Nov 3"
     *   "battery expected to run out in 5 days (around Dec 26) — the tag reported "low" on Dec 18"
     * Past dates are never described as a future prediction, and old readings are called out.
     */
    public static function batteryDetail(Tracker $tracker): string
    {
        $days = (int) $tracker->days_left;
        $due = $tracker->battery_due_at ? self::day(\Carbon\CarbonImmutable::parse($tracker->battery_due_at)) : null;
        $source = $tracker->battery_source;

        $when = match (true) {
            $due === null => 'battery needs checking',
            $days < 0 && $source !== 'synced' && $source !== 'predicted' => 'battery change overdue by '.abs($days).' '.str('day')->plural(abs($days))." (was due {$due})",
            $days < 0 => "battery probably ran out around {$due}",
            $days === 0 => 'battery expected to run out today',
            default => "battery expected to run out in {$days} ".str('day')->plural($days)." (around {$due})",
        };

        if (! in_array($source, ['synced', 'predicted'], true) || ! $tracker->synced_battery_at) {
            return $when;
        }

        $level = str_replace('_', ' ', strtolower((string) $tracker->synced_battery_level));
        $readAt = self::day($tracker->synced_battery_at);
        $stale = $tracker->synced_battery_at->lt(now()->subDays(14));

        return $stale
            ? "{$when} — the tag last reported “{$level}” on {$readAt} and hasn’t reported since"
            : "{$when} — the tag reported “{$level}” on {$readAt}";
    }

    /** "Dec 3", or "Dec 3, 2025" when it's not this year. */
    private static function day(\DateTimeInterface $date): string
    {
        $d = \Carbon\CarbonImmutable::instance($date);

        return $d->year === now()->year ? $d->format('M j') : $d->format('M j, Y');
    }
}
