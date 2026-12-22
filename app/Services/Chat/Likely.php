<?php

namespace App\Services\Chat;

use App\Models\Conversation;
use App\Models\LikelyQuestion;
use App\Models\Message;
use App\Models\User;
use Illuminate\Validation\ValidationException;

/**
 * "Who's most likely to…": everyone in the chat votes for a person. Votes are anonymous:
 * only totals are ever sent out (after the reveal). Questions are grouped by topic (a game
 * can use some topics or all; admins manage them under Admin → Game questions), and a chat doesn't see a question again until it has had them all.
 */
class Likely
{
    /**
     * The questions now in play (Admin → Game questions), by id: these topics, or every topic.
     *
     * @param  list<string>  $topics
     * @return array<int, string>
     */
    public static function questions(array $topics): array
    {
        return LikelyQuestion::active()
            ->when($topics, fn ($q) => $q->whereHas('topic', fn ($t) => $t->whereIn('key', $topics)))
            ->pluck('text', 'id')->all();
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

        if (! $pool) {
            throw ValidationException::withMessages(['game' => 'There are no questions for this game yet. An admin can add some under Admin → Game questions.']);
        }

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
            'text' => self::text($q),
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
                $state['text'] = self::text($q);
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

    private static function text(int $id): string
    {
        return LikelyQuestion::whereKey($id)->value('text') ?? '…';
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
            'question' => 'Who’s most likely to '.($state['text'] ?? self::text($state['q'])),
            'voted' => array_map('intval', array_keys($state['votes'])),
            'counts' => $counts,
            'revealed' => $state['revealed'],
            'ended' => $state['ended'],
        ];
    }
}
