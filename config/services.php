<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    |
    | This file is for storing the credentials for third party services such
    | as Resend, Postmark, AWS, and more. This file provides the de facto
    | location for this type of information, allowing packages to have
    | a conventional file to locate the various service credentials.
    |
    */

    'postmark' => [
        'key' => env('POSTMARK_API_KEY'),
    ],

    'resend' => [
        'key' => env('RESEND_API_KEY'),
    ],

    'ses' => [
        'key' => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
    ],

    'slack' => [
        'notifications' => [
            'bot_user_oauth_token' => env('SLACK_BOT_USER_OAUTH_TOKEN'),
            'channel' => env('SLACK_BOT_USER_DEFAULT_CHANNEL'),
        ],
    ],

    // Barcode lookups. Works without a key (free plan, 100 lookups a day).
    // With a paid key, set UPCITEMDB_KEY in .env.
    // SmartThings sign-in (OAuth) so the connection renews itself instead of pasting a
    // 24-hour token. From a free OAuth-In app made with the SmartThings CLI (see README).
    'smartthings' => [
        'client_id' => env('SMARTTHINGS_CLIENT_ID'),
        'client_secret' => env('SMARTTHINGS_CLIENT_SECRET'),
    ],

    'upcitemdb' => [
        'key' => env('UPCITEMDB_KEY'),
        'key_type' => env('UPCITEMDB_KEY_TYPE', '3scale'),
    ],

    // Autotask PSA (REST API). Leave AUTOTASK_USERNAME empty to run without Autotask.
    // Create an API-only user in Autotask (Admin → Resources/Users) to get these.
    'autotask' => [
        'username' => env('AUTOTASK_USERNAME'),
        'secret' => env('AUTOTASK_SECRET'),
        'integration_code' => env('AUTOTASK_INTEGRATION_CODE'),
        // Optional: e.g. https://webservices3.autotask.net/ATServicesRest — otherwise looked up from the username.
        'zone_url' => env('AUTOTASK_ZONE_URL'),
        // Material Cost Code IDs (Admin → Billing codes). One where Autotask adds tax, one where it doesn't.
        'billing_code_taxable' => env('AUTOTASK_BILLING_CODE_TAXABLE'),
        'billing_code_nontaxable' => env('AUTOTASK_BILLING_CODE_NONTAXABLE'),
        // Picklist values for new charges (check them on the Autotask setup page).
        'charge_type' => (int) env('AUTOTASK_CHARGE_TYPE', 1),
        'cost_type' => (int) env('AUTOTASK_COST_TYPE', 1),
        // Gold points: the work type(s) that pay most (comma-separated names) and, optionally,
        // the ticket status IDs that count as done (otherwise: every status after "Waiting To Complete").
        'billable_work_types' => env('AUTOTASK_BILLABLE_WORK_TYPES', 'Regular Support B'),
        // Minimum service charge work types: worth a half hour's points even when shorter.
        'minimum_work_types' => env('AUTOTASK_MINIMUM_WORK_TYPES', 'Regular Support NB'),
        'closed_statuses' => env('AUTOTASK_CLOSED_STATUSES'),
    ],

];
