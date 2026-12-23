<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Erev Yom Tov is an ordinary work day for now: drop the short days the Yom Tov button added. */
return new class extends Migration
{
    public function up(): void
    {
        DB::table('days_off')->whereNull('user_id')->whereNotNull('ends_at')->whereIn('label', [
            'Erev Pesach', 'Erev Shevi’i shel Pesach', 'Erev Shavuos', 'Erev Rosh Hashanah',
            'Erev Yom Kippur', 'Erev Sukkos', 'Hoshana Rabbah',
        ])->delete();
    }

    public function down(): void {}
};
