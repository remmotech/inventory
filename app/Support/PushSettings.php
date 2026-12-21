<?php

namespace App\Support;

/**
 * The alert types people can choose for email and push (Settings → Notifications).
 */
class PushSettings
{
    /** Alert type => label shown on the admin page. */
    public const KINDS = [
        'rental_overdue' => 'Rentals overdue',
        'rental_due_soon' => 'Rentals due back soon',
        'battery_overdue' => 'Tracker batteries overdue',
        'battery_due_soon' => 'Tracker batteries due soon',
        'low_stock' => 'Items low on stock',
        'app_update' => 'New Android app version',
    ];

    /** Types that stay off until the person ticks them (everything else starts on for push). */
    public const OPT_IN = ['app_update'];

    /** The alert type of one line of the daily alert digest. */
    public static function kindOf(array $line): string
    {
        return ($line['kind'] ?? '') === 'stock' ? 'low_stock' : ($line['kind'] ?? '').'_'.($line['level'] ?? '');
    }
}
