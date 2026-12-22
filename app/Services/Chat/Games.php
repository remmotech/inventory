<?php

namespace App\Services\Chat;

use Illuminate\Validation\ValidationException;

/**
 * Games played in a chat (Connect 4, Tic-tac-toe). The server keeps the board and checks
 * every move, so nobody can cheat by sending a made-up board.
 */
class Games
{
    public const TYPES = ['connect4', 'tictactoe', 'likely'];

    /** @return array<string, mixed> */
    public static function start(string $game, int $first, ?int $second): array
    {
        $cells = $game === 'connect4' ? 42 : 9;

        return [
            'game' => $game,
            'players' => [$first, $second],
            'board' => array_fill(0, $cells, -1),
            'turn' => 0,
            'winner' => null, // 0 or 1, or 'draw'
            'line' => [],      // the winning cells
            'last' => null,
        ];
    }

    public static function title(string $game): string
    {
        return match ($game) {
            'connect4' => 'Connect 4',
            'likely' => 'Who’s most likely to…',
            default => 'Tic-tac-toe',
        };
    }

    /**
     * Play a move. For Connect 4, $at is the column (0–6); for Tic-tac-toe, the cell (0–8).
     *
     * @param  array<string, mixed>  $state
     * @return array<string, mixed>
     */
    public static function move(array $state, int $player, int $at): array
    {
        if ($state['winner'] !== null) {
            throw ValidationException::withMessages(['move' => 'This game is over.']);
        }

        if ($state['turn'] !== $player) {
            throw ValidationException::withMessages(['move' => 'It’s not your turn.']);
        }

        $board = $state['board'];

        if ($state['game'] === 'connect4') {
            if ($at < 0 || $at > 6) {
                throw ValidationException::withMessages(['move' => 'Pick a column.']);
            }

            $cell = null;

            for ($row = 5; $row >= 0; $row--) {
                if ($board[$row * 7 + $at] === -1) {
                    $cell = $row * 7 + $at;
                    break;
                }
            }

            if ($cell === null) {
                throw ValidationException::withMessages(['move' => 'That column is full.']);
            }
        } else {
            if ($at < 0 || $at > 8 || $board[$at] !== -1) {
                throw ValidationException::withMessages(['move' => 'Pick an empty square.']);
            }

            $cell = $at;
        }

        $board[$cell] = $player;
        $state['board'] = $board;
        $state['last'] = $cell;
        $line = $state['game'] === 'connect4' ? self::connect4Line($board, $cell) : self::tictactoeLine($board);

        if ($line) {
            $state['winner'] = $player;
            $state['line'] = $line;
        } elseif (! in_array(-1, $board, true)) {
            $state['winner'] = 'draw';
        } else {
            $state['turn'] = 1 - $player;
        }

        return $state;
    }

    /** @param  list<int>  $board @return list<int> */
    private static function connect4Line(array $board, int $cell): array
    {
        $who = $board[$cell];
        $r0 = intdiv($cell, 7);
        $c0 = $cell % 7;

        foreach ([[0, 1], [1, 0], [1, 1], [1, -1]] as [$dr, $dc]) {
            $line = [$cell];

            foreach ([1, -1] as $dir) {
                $r = $r0 + $dr * $dir;
                $c = $c0 + $dc * $dir;

                while ($r >= 0 && $r < 6 && $c >= 0 && $c < 7 && $board[$r * 7 + $c] === $who) {
                    $line[] = $r * 7 + $c;
                    $r += $dr * $dir;
                    $c += $dc * $dir;
                }
            }

            if (count($line) >= 4) {
                sort($line);

                return $line;
            }
        }

        return [];
    }

    /** @param  list<int>  $board @return list<int> */
    private static function tictactoeLine(array $board): array
    {
        foreach ([[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]] as $l) {
            if ($board[$l[0]] !== -1 && $board[$l[0]] === $board[$l[1]] && $board[$l[1]] === $board[$l[2]]) {
                return $l;
            }
        }

        return [];
    }
}
