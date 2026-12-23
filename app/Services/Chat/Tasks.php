<?php

namespace App\Services\Chat;

use App\Models\Conversation;
use App\Models\Message;
use App\Models\User;
use App\Services\Points;
use Carbon\CarbonImmutable;
use Illuminate\Validation\ValidationException;

/**
 * To-do tasks in a chat. The title and details are end-to-end encrypted like any message;
 * the server keeps who it's for, the due date and its state: who's on it, done, cancelled.
 *
 *  - anyone in the chat can say "I'm on it" (several people can) or let go again
 *  - anyone in the chat can mark it done; the one who made it can any time, and can reopen
 *    or cancel it
 *  - points go to whoever did it: the people on it, and whoever marked it done (not the
 *    maker closing their own task by themselves)
 */
class Tasks
{
    /** @return array<string, mixed> */
    public static function start(Conversation $conversation, User $by, ?int $assignee, ?string $due): array
    {
        if ($assignee !== null && ! $conversation->members()->whereKey($assignee)->exists()) {
            throw ValidationException::withMessages(['task_assignee' => 'Pick someone in this chat.']);
        }

        return [
            'task' => true,
            'created_by' => $by->id,
            'assignee' => $assignee,
            'due' => $due,
            'volunteers' => [],
            'status' => 'open',
            'done_by' => null,
            'done_at' => null,
            'credited' => [],
        ];
    }

    /**
     * @param  array<string, mixed>  $t
     * @return array<string, mixed>
     */
    public static function act(array $t, Message $message, User $me, string $action): array
    {
        $mine = $me->id === $t['created_by'];

        switch ($action) {
            case 'volunteer':
                self::mustBeOpen($t);
                $t['volunteers'] = array_values(array_unique([...$t['volunteers'], $me->id]));
                break;

            case 'letgo':
                self::mustBeOpen($t);
                $t['volunteers'] = array_values(array_diff($t['volunteers'], [$me->id]));
                break;

            case 'done':
                self::mustBeOpen($t);
                $credited = array_values(array_unique([...$t['volunteers'], ...($mine ? [] : [$me->id])]));
                $t['status'] = 'done';
                $t['done_by'] = $me->id;
                $t['done_at'] = now()->toIso8601String();
                $t['credited'] = $credited;
                $onTime = $t['due'] && CarbonImmutable::today()->toDateString() <= $t['due'];

                foreach ($credited as $id) {
                    Points::award($id, Points::value('task_done'), 'task_done', 'task', $message->id);

                    if ($onTime) {
                        Points::award($id, Points::value('task_on_time'), 'task_on_time', 'task', $message->id);
                    }

                    if ($user = User::find($id)) {
                        Points::checkStreak($user);
                    }
                }

                break;

            case 'reopen':
                if ($t['status'] !== 'done') {
                    throw ValidationException::withMessages(['task' => 'This task isn’t done.']);
                }

                if (! $mine && $me->id !== $t['done_by']) {
                    throw ValidationException::withMessages(['task' => 'Only the one who made it, or who marked it done, can reopen it.']);
                }

                Points::revoke('task', $message->id, ['task_done', 'task_on_time']);
                $t['status'] = 'open';
                $t['done_by'] = null;
                $t['done_at'] = null;
                $t['credited'] = [];
                break;

            case 'cancel':
                self::mustBeOpen($t);

                if (! $mine) {
                    throw ValidationException::withMessages(['task' => 'Only the one who made it can cancel it.']);
                }

                Points::revoke('task', $message->id, ['task_done', 'task_on_time']);
                $t['status'] = 'cancelled';
                $t['credited'] = [];
                break;
        }

        return $t;
    }

    /** @param  array<string, mixed>  $t */
    private static function mustBeOpen(array $t): void
    {
        if ($t['status'] !== 'open') {
            throw ValidationException::withMessages(['task' => $t['status'] === 'done' ? 'This task is already done.' : 'This task was cancelled.']);
        }
    }
}
