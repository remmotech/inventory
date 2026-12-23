<?php

return [
    // Public sign-up page. Turn off on an internet-facing server and add people
    // with: php artisan user:create
    'allow_registration' => (bool) env('INVENTORY_ALLOW_REGISTRATION', true),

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

    'trackers' => [
        // A battery reading synced from the tag counts for this many days;
        // after that the app goes back to its estimate from the opened date.
        'synced_valid_days' => (int) env('INVENTORY_TRACKER_SYNC_VALID_DAYS', 60),

        // Warn when no phone has seen a synced tag for this many days (0 = off).
        'not_seen_days' => (int) env('INVENTORY_TRACKER_NOT_SEEN_DAYS', 30),

        // Coin cells drop fast at the end: once a tag reports Low / Very low,
        // expect it to run out this many days after that reading.
        'days_left_when_low' => (int) env('INVENTORY_TRACKER_DAYS_LEFT_LOW', 30),
        'days_left_when_very_low' => (int) env('INVENTORY_TRACKER_DAYS_LEFT_VERY_LOW', 7),
    ],

    /*
    | Push notifications to the Android app, through Firebase Cloud Messaging.
    | Put the Firebase service-account key file here (never commit it). Without it,
    | push is off. Which alerts are pushed is chosen by an admin on Admin → Push.
    */
    'push' => [
        'credentials' => env('FIREBASE_CREDENTIALS', storage_path('app/private/firebase-service-account.json')),
    ],

    /*
    | Voice and video calls. Calls go phone to phone; when two networks can't reach each other
    | directly, a relay (TURN, coturn on this server: deploy/turn-setup.sh) passes the call along.
    | It can't listen in: the call is encrypted end to end either way.
    */
    'calls' => [
        'turn_host' => env('TURN_HOST'),
        'turn_secret' => env('TURN_SECRET'),
        'turn_tls' => (bool) env('TURN_TLS', false),
        'stun' => env('CALLS_STUN', 'stun:stun.l.google.com:19302'),
    ],

    'android' => [
        // Where the "Android APK" workflow publishes releases (for php artisan android:publish).
        'github_repo' => env('ANDROID_GITHUB_REPO', 'remmotech/inventory'),

        // Token that can read that repo's releases. Codespaces set GITHUB_TOKEN automatically;
        // on a server, use a fine-grained token with read-only "Contents" access.
        'github_token' => env('ANDROID_GITHUB_TOKEN', env('GITHUB_TOKEN')),
    ],
    // The Clock page: Autotask ticket time counted toward a working day.
    'clock' => [
        // Working hours by weekday (1 = Monday … 7 = Sunday), in the office's time zone.
        // The day's 100% is the hours between start and end; days not listed are off.
        'schedule' => [
            1 => ['09:00', '18:00'],
            2 => ['09:00', '18:00'],
            3 => ['09:00', '18:00'],
            4 => ['09:00', '18:00'],
            5 => ['09:00', '12:00'],
        ],
        'timezone' => env('CLOCK_TIMEZONE', 'America/New_York'),
        // Daily levels: % of the day, and the points for reaching it (the day's total).
        'levels' => [
            'silver' => 70,
            'gold' => 80,
            'diamond' => 90,
        ],
    ],

    // Nightly backups (deploy/BACKUPS.md). Off-site needs all of BACKUP_S3_* and a password.
    'backup' => [
        // Encrypts every backup (AES-256). Keep it somewhere safe too: without it a backup can't be opened.
        'password' => env('BACKUP_PASSWORD', ''),
        's3' => [
            // e.g. https://s3.us-west-004.backblazeb2.com or https://us-east-1.linodeobjects.com
            'endpoint' => env('BACKUP_S3_ENDPOINT'),
            'region' => env('BACKUP_S3_REGION', 'us-east-1'),
            'bucket' => env('BACKUP_S3_BUCKET'),
            'key' => env('BACKUP_S3_KEY'),
            'secret' => env('BACKUP_S3_SECRET'),
            'prefix' => env('BACKUP_S3_PREFIX', 'remmo-inventory'),
        ],
        'keep_days' => (int) env('BACKUP_KEEP_DAYS', 30),
        'local_keep' => (int) env('BACKUP_LOCAL_KEEP', 3),
    ],

    // The customer link page (Customers → a customer → Customer link).
    'portal' => [
        'company' => env('PORTAL_COMPANY', 'Remmo Tech'),
        'phone' => env('PORTAL_PHONE'),
        'email' => env('PORTAL_EMAIL'),
    ],

];
