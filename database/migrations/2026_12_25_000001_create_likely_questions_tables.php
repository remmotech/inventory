<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** "Who's most likely to…" questions, by topic, managed by admins (Admin → Games). */
    public function up(): void
    {
        Schema::create('likely_topics', function (Blueprint $table) {
            $table->id();
            $table->string('key', 60)->unique();
            $table->string('title', 80);
            $table->unsignedInteger('position')->default(0);
            $table->timestamps();
        });

        Schema::create('likely_questions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('likely_topic_id')->constrained()->cascadeOnDelete();
            $table->string('text', 200);
            $table->boolean('active')->default(true);
            $table->timestamps();
        });

        // The first 55, with the same numbers they had (games remember asked questions by number).
        $topics = [
            'work' => ['title' => 'At work', 'questions' => [
                1 => 'reply to an email at 2 a.m.?',
                2 => 'have 47 browser tabs open right now?',
                3 => 'fix a problem by turning it off and on again?',
                4 => 'forget their password the day after changing it?',
                5 => 'show up to a meeting that was cancelled?',
                6 => 'leave their mic unmuted on a call?',
                7 => 'say “it worked on my machine”?',
                8 => 'label every cable in the server room?',
                9 => 'still be at the office when everyone else has gone home?',
                10 => 'finish a ticket before the customer finishes explaining?',
                11 => 'have the best playlist for the workday?',
                12 => 'have the most sticky notes on their screen?',
                13 => 'spend all day on one bug, only to find a typo?',
                14 => 'say “quick question” and then talk for 30 minutes?',
                15 => 'read the whole manual before starting?',
                16 => 'never read the manual at all?',
                17 => 'know the answer before you finish asking?',
                18 => 'remember everyone’s birthday?',
                19 => 'bring snacks for the whole team?',
                20 => 'drink the most coffee in a day?',
            ]],
            'tech' => ['title' => 'Tech habits', 'questions' => [
                21 => 'own the most gadgets?',
                22 => 'have a phone at 1% battery right now?',
                23 => 'accidentally reply-all?',
                24 => 'spend a weekend building something nobody asked for?',
                25 => 'automate a five-minute job by spending five hours on it?',
                26 => 'know a keyboard shortcut for everything?',
                27 => 'have the most unread emails?',
                28 => 'still be using a phone from five years ago?',
                29 => 'name their Wi-Fi something funny?',
                30 => 'try every new app the day it comes out?',
            ]],
            'everyday' => ['title' => 'Everyday life', 'questions' => [
                31 => 'get lost even with GPS on?',
                32 => 'be late to their own party?',
                33 => 'win a cooking competition?',
                34 => 'laugh at their own joke before finishing it?',
                35 => 'talk their way out of a parking ticket?',
                36 => 'forget where they parked?',
                37 => 'survive the longest on a desert island?',
                38 => 'adopt five pets at once?',
                39 => 'go viral online by accident?',
                40 => 'become famous?',
            ]],
            'fun' => ['title' => 'Just for fun', 'questions' => [
                41 => 'win the lottery and still come to work the next day?',
                42 => 'plan the perfect team outing?',
                43 => 'travel to every continent?',
                44 => 'run a marathon without training?',
                45 => 'give the best advice?',
                46 => 'keep a secret the longest?',
                47 => 'stay calm when everything goes wrong?',
                48 => 'make everyone laugh in a tough moment?',
                49 => 'win a game show?',
                50 => 'be the first to try this game again tomorrow?',
            ]],
            'team' => ['title' => 'Team spirit', 'questions' => [
                51 => 'notice when someone’s having a rough day?',
                52 => 'cheer the loudest when someone else succeeds?',
                53 => 'check in on a teammate just to see how they’re doing?',
                54 => 'turn a bad day around with a good attitude?',
                55 => 'remember to say thank you for the little things?',
            ]],
        ];

        $now = now();
        $position = 0;

        foreach ($topics as $key => $topic) {
            $topicId = DB::table('likely_topics')->insertGetId([
                'key' => $key, 'title' => $topic['title'], 'position' => $position++, 'created_at' => $now, 'updated_at' => $now,
            ]);

            foreach ($topic['questions'] as $id => $text) {
                DB::table('likely_questions')->insert([
                    'id' => $id, 'likely_topic_id' => $topicId, 'text' => $text, 'active' => true, 'created_at' => $now, 'updated_at' => $now,
                ]);
            }
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('likely_questions');
        Schema::dropIfExists('likely_topics');
    }
};
