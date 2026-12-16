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

    'rentals' => [
        // Alert this many days before a rental is due back (0 = only on the day).
        'warn_days_before' => (int) env('INVENTORY_RENTAL_WARN_DAYS', 2),

        // Once a rental is late, remind again every N days until it's returned.
        'repeat_overdue_days' => (int) env('INVENTORY_RENTAL_REPEAT_DAYS', 1),

        // When billing a rental, the charge starts as taxable (changeable per charge).
        'taxable' => (bool) env('INVENTORY_RENTAL_TAXABLE', true),
    ],

    'sales' => [
        // Selling calculator defaults (changeable per sale).
        'markup_percent' => (float) env('INVENTORY_MARKUP_PERCENT', 13),
        'tax_percent' => (float) env('INVENTORY_SALES_TAX_PERCENT', 8.875),
    ],
];
