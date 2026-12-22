<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /** Questions that didn't suit the team, reworded. Only changed if an admin hasn't edited them. */
    private const CHANGES = [
        11 => ['have the best playlist for the workday?', 'have a song stuck in their head all day?'],
        30 => ['try every new app the day it comes out?', 'have the neatest computer desktop?'],
        32 => ['be late to their own party?', 'be the first one in the office every morning?'],
        38 => ['adopt five pets at once?', 'fix anything with just a screwdriver?'],
        39 => ['go viral online by accident?', 'find a good deal on anything?'],
        40 => ['become famous?', 'always have an umbrella when it rains?'],
        43 => ['travel to every continent?', 'pack the car the fastest?'],
        44 => ['run a marathon without training?', 'have their sukkah up first?'],
        49 => ['win a game show?', 'have the most creative Purim costume?'],
    ];

    public function up(): void
    {
        foreach (self::CHANGES as $id => [$old, $new]) {
            DB::table('likely_questions')->where('id', $id)->where('text', $old)->update(['text' => $new, 'updated_at' => now()]);
        }
    }

    public function down(): void
    {
        foreach (self::CHANGES as $id => [$old, $new]) {
            DB::table('likely_questions')->where('id', $id)->where('text', $new)->update(['text' => $old, 'updated_at' => now()]);
        }
    }
};
