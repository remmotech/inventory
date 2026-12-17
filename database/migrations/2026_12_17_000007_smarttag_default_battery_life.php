<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Galaxy SmartTags that still have the old generic 365-day life get Samsung's 500 days. */
return new class extends Migration
{
    public function up(): void
    {
        DB::table('trackers')
            ->where('model', 'Galaxy SmartTag')
            ->where('battery_life_days', 365)
            ->update(['battery_life_days' => 500]);
    }

    public function down(): void
    {
        // Leave the values as they are.
    }
};
