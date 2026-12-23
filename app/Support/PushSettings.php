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
        'warranty_expiring' => 'Warranties ending soon',
        'maintenance_overdue' => 'Maintenance checks late',
        'maintenance_due' => 'Maintenance checks due today',
        'clock_nudge' => 'Team clock: a reminder an hour before the end of the day, when you’re under Silver',
        'app_update' => 'New Android app version',
        'chat_direct' => 'Chat: direct messages to me',
        'chat_team' => 'Chat: team chat messages',
        'weekly_summary' => 'Weekly summary (Monday mornings)',
    ];

    /** Types that stay off until the person ticks them (everything else starts on for push). */
    public const OPT_IN = ['app_update', 'chat_team'];

    /** Email only: a summary with tables doesn't fit on a phone notification. */
    public const EMAIL_ONLY = ['weekly_summary'];

    /** Phone only: no email for these (a chat message by email would be too much). */
    public const PUSH_ONLY = ['chat_direct', 'chat_team', 'clock_nudge'];

    /** The alert type of one line of the daily alert digest. */
    public static function kindOf(array $line): string
    {
        return ($line['kind'] ?? '') === 'stock' ? 'low_stock' : ($line['kind'] ?? '').'_'.($line['level'] ?? '');
    }
}
