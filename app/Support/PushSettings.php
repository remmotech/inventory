<?php

namespace App\Support;

use App\Models\Setting;

/**
 * Which alert types are sent as push notifications. Chosen by an admin on the Push page;
 * everything is pushed until an admin turns something off.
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
    ];

    /** @return list<string> */
    public static function enabled(): array
    {
        $saved = Setting::get('push.kinds');

        return is_array($saved)
            ? array_values(array_intersect(array_keys(self::KINDS), $saved))
            : array_keys(self::KINDS);
    }

    /** @param  list<string>  $kinds */
    public static function setEnabled(array $kinds): void
    {
        Setting::put('push.kinds', array_values(array_intersect(array_keys(self::KINDS), $kinds)));
    }

    /** The alert type of one line of the daily alert digest. */
    public static function kindOf(array $line): string
    {
        return ($line['kind'] ?? '') === 'stock' ? 'low_stock' : ($line['kind'] ?? '').'_'.($line['level'] ?? '');
    }
}
