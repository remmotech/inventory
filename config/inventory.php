<?php

return [
    'alerts' => [
        // Also email alerts (in addition to the in-app bell). Uses your MAIL_* settings.
        'mail' => env('INVENTORY_ALERTS_MAIL', true),

        // While a battery is overdue, remind again every N days (0 = never repeat).
        'repeat_overdue_days' => (int) env('INVENTORY_REPEAT_OVERDUE_DAYS', 7),

        // Time of day the daily check runs (server time).
        'daily_at' => env('INVENTORY_ALERTS_AT', '08:00'),
    ],

    'lookup' => [
        // Never let a scanned QR link make the server fetch addresses on your own network.
        'block_private_networks' => true,
    ],
];
