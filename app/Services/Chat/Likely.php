<?php

namespace App\Services\Chat;

use App\Models\Conversation;
use App\Models\Message;
use App\Models\User;
use Illuminate\Validation\ValidationException;

/**
 * "Who's most likely to…": everyone in the chat votes for a person. Votes are anonymous:
 * only totals are ever sent out (after the reveal). Questions are grouped by topic (a game
 * can use some topics or all), and a chat doesn't see a question again until it has had them all.
 */
class Likely
{
    /**
     * Ids are stable (what "already asked" remembers): never reuse or renumber one.
     *
     * @var array<string, array{title: string, questions: array<int, string>}>
     */
    public const TOPICS = [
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

    /** @param  list<string>  $topics @return array<int, string> */
    public static function questions(array $topics): array
    {
        $out = [];

        foreach (self::TOPICS as $key => $topic) {
            if (! $topics || in_array($key, $topics, true)) {
                $out += $topic['questions'];
            }
        }

        return $out;
    }

    /**
     * A question this chat hasn't had yet (from these topics); once it has had them all, it
     * starts over (but not with the one just asked).
     *
     * @param  list<string>  $topics
     * @param  list<int>  $alsoAsked  this game's own (not saved yet)
     */
    public static function pick(Conversation $conversation, array $topics, array $alsoAsked = [], ?int $notThis = null): int
    {
        $pool = array_keys(self::questions($topics));
        $asked = Message::where('conversation_id', $conversation->id)->where('kind', 'game')->get(['meta'])
            ->filter(fn (Message $m) => ($m->meta['game'] ?? null) === 'likely')
            ->flatMap(fn (Message $m) => $m->meta['asked'] ?? [])->merge($alsoAsked)->unique()->all();
        $fresh = array_values(array_diff($pool, $asked));

        if (! $fresh) {
            $fresh = array_values(array_diff($pool, [$notThis]));
        }

        return $fresh[array_rand($fresh)];
    }

    /** @param  list<string>  $topics @return array<string, mixed> */
    public static function start(Conversation $conversation, User $by, array $topics): array
    {
        $q = self::pick($conversation, $topics);

        return [
            'game' => 'likely',
            'topics' => $topics,
            'started_by' => $by->id,
            'candidates' => $conversation->members()->orderBy('users.name')->pluck('users.id')->all(),
            'round' => 1,
            'q' => $q,
            'asked' => [$q],
            'votes' => [], // voter id => chosen id (never sent out)
            'revealed' => false,
            'ended' => false,
        ];
    }

    /** @param  array<string, mixed>  $state @return array<string, mixed> */
    public static function act(array $state, Conversation $conversation, User $me, string $action, ?int $choice): array
    {
        if ($state['ended']) {
            throw ValidationException::withMessages(['game' => 'This game has ended.']);
        }

        switch ($action) {
            case 'vote':
                if ($state['revealed']) {
                    throw ValidationException::withMessages(['game' => 'Votes for this question are in.']);
                }

                if (! in_array($choice, $state['candidates'], true)) {
                    throw ValidationException::withMessages(['game' => 'Pick someone from the chat.']);
                }

                $state['votes'][(string) $me->id] = $choice;

                // Everyone has voted: show the results.
                if (count($state['votes']) >= count($state['candidates'])) {
                    $state['revealed'] = true;
                }

                break;
            case 'reveal':
                if (! $state['votes']) {
                    throw ValidationException::withMessages(['game' => 'Nobody has voted yet.']);
                }

                $state['revealed'] = true;
                break;
            case 'next':
                // The one who started the game can move on any time; everyone else once the
                // results are showing.
                if (! $state['revealed'] && $me->id !== $state['started_by']) {
                    throw ValidationException::withMessages(['game' => 'Wait for the results first.']);
                }

                $q = self::pick($conversation, $state['topics'] ?? [], $state['asked'], $state['q']);
                $state['q'] = $q;
                $state['asked'][] = $q;
                $state['round']++;
                $state['votes'] = [];
                $state['revealed'] = false;
                break;
            case 'end':
                $state['ended'] = true;
                $state['revealed'] = true;
                break;
        }

        return $state;
    }

    /**
     * What everyone sees: the question, who has voted (not for whom), and the totals only
     * once they're revealed.
     *
     * @param  array<string, mixed>  $state
     * @return array<string, mixed>
     */
    public static function present(array $state): array
    {
        $all = self::questions([]);
        $counts = [];

        if ($state['revealed']) {
            foreach ($state['votes'] as $choice) {
                $counts[(string) $choice] = ($counts[(string) $choice] ?? 0) + 1;
            }
        }

        return [
            'game' => 'likely',
            'topics' => $state['topics'] ?? [],
            'started_by' => $state['started_by'],
            'candidates' => $state['candidates'],
            'round' => $state['round'],
            'question' => 'Who’s most likely to '.($all[$state['q']] ?? '…'),
            'voted' => array_map('intval', array_keys($state['votes'])),
            'counts' => $counts,
            'revealed' => $state['revealed'],
            'ended' => $state['ended'],
        ];
    }
}
