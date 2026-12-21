<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * One browser used to share its chat key between every account signed in on it. Those
     * shared keys are retired: nothing new is encrypted for them (each account now gets its
     * own key on that browser), but older messages they locked can still be read.
     */
    public function up(): void
    {
        $shared = DB::table('chat_device_keys')->select('device_id')
            ->groupBy('device_id')->havingRaw('COUNT(DISTINCT user_id) > 1')->pluck('device_id');

        if ($shared->isNotEmpty()) {
            DB::table('chat_device_keys')->whereIn('device_id', $shared)->update(['kind' => 'retired', 'push_token' => null]);
        }
    }

    public function down(): void
    {
        // Retired keys stay retired.
    }
};
