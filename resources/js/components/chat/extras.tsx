import { ExternalLink, MapPin, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { xsrf } from '@/lib/e2e';
import { cn } from '@/lib/utils';

/** A one-time location (the coordinates travel end-to-end encrypted, like a message). */
export type LocationPayload = {
    v: 1;
    loc: { lat: number; lng: number; acc?: number };
};

export function parseLocation(
    text: string | null | undefined,
): LocationPayload | null {
    if (!text || !text.startsWith('{')) {
        return null;
    }

    try {
        const p = JSON.parse(text) as LocationPayload;
        const { lat, lng } = p?.loc ?? {};

        return p?.v === 1 &&
            Number.isFinite(lat) &&
            Number.isFinite(lng) &&
            Math.abs(lat) <= 90 &&
            Math.abs(lng) <= 180
            ? p
            : null;
    } catch {
        return null;
    }
}

/** This device's location, once (asks for permission the first time). */
export function currentLocation(): Promise<LocationPayload> {
    return new Promise((resolve, reject) => {
        if (!navigator.geolocation) {
            reject(new Error('Location isn’t available on this device.'));

            return;
        }

        navigator.geolocation.getCurrentPosition(
            (p) =>
                resolve({
                    v: 1,
                    loc: {
                        lat: Math.round(p.coords.latitude * 1e6) / 1e6,
                        lng: Math.round(p.coords.longitude * 1e6) / 1e6,
                        acc: Math.round(p.coords.accuracy),
                    },
                }),
            (e) =>
                reject(
                    new Error(
                        e.code === e.PERMISSION_DENIED
                            ? 'Allow location for this app to share where you are.'
                            : 'Couldn’t find your location. Try again outside or with Wi-Fi on.',
                    ),
                ),
            { enableHighAccuracy: true, timeout: 20_000, maximumAge: 30_000 },
        );
    });
}

/**
 * The location in the chat. No map picture is loaded (that would tell a map company where you
 * are); "Open in Maps" hands it to the maps app only when tapped.
 */
export function LocationCard({
    payload,
    mine,
}: {
    payload: LocationPayload;
    mine: boolean;
}) {
    const { lat, lng, acc } = payload.loc;
    const maps = `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

    return (
        <div className="w-60 max-w-full py-0.5">
            <div
                className={cn(
                    'flex items-center gap-3 rounded-lg p-2.5',
                    mine ? 'bg-white/15' : 'bg-background/70',
                )}
            >
                <span
                    className={cn(
                        'flex size-10 shrink-0 items-center justify-center rounded-full',
                        mine ? 'bg-white/25' : 'bg-[#F07569] text-white',
                    )}
                >
                    <MapPin className="size-5" />
                </span>
                <span className="min-w-0 flex-1 text-sm">
                    <span className="block font-medium">Location</span>
                    <span className="block truncate text-xs tabular-nums opacity-80">
                        {lat.toFixed(5)}, {lng.toFixed(5)}
                    </span>
                    {acc ? (
                        <span className="block text-[11px] opacity-70">
                            Within about {acc} m
                        </span>
                    ) : null}
                </span>
            </div>
            <a
                href={maps}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(
                    'mt-1.5 flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-sm font-medium',
                    mine ? 'bg-white/20' : 'bg-[#F07569]/10 text-[#D45F54]',
                )}
            >
                <ExternalLink className="size-3.5" /> Open in Maps
            </a>
        </div>
    );
}

export type GameState = {
    game: 'connect4' | 'tictactoe';
    players: [number, number | null];
    board: number[];
    turn: 0 | 1;
    winner: 0 | 1 | 'draw' | null;
    line: number[];
    last: number | null;
};

export const GAME_TITLES: Record<GameState['game'], string> = {
    connect4: 'Connect 4',
    tictactoe: 'Tic-tac-toe',
};

async function post<T>(url: string, body: unknown): Promise<T> {
    const res = await fetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-XSRF-TOKEN': xsrf(),
            'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify(body),
    });

    if (!res.ok) {
        let message = 'That didn’t work.';

        try {
            const j = (await res.json()) as {
                message?: string;
                errors?: Record<string, string[]>;
            };
            message =
                Object.values(j.errors ?? {})[0]?.[0] ?? j.message ?? message;
        } catch {
            // keep it
        }

        throw new Error(message);
    }

    return (await res.json()) as T;
}

export function startGame(
    conversationId: number,
    game: GameState['game'] | 'likely',
    topics: string[] = [],
) {
    return post<{ message: unknown }>(`/chat/${conversationId}/games`, {
        game,
        topics,
    });
}

const PIECES = ['bg-[#F07569]', 'bg-amber-400'];
const MARKS = ['✕', '◯'];

/**
 * A game in the chat. The board updates live for both players; the server checks every move
 * (whose turn, and that it's allowed), so nobody can cheat.
 */
export function GameCard({
    state,
    conversationId,
    messageId,
    meId,
    names,
    onUpdate,
}: {
    state: GameState;
    conversationId: number;
    messageId: number;
    meId: number;
    names: Record<number, string>;
    onUpdate: (message: unknown) => void;
}) {
    const [busy, setBusy] = useState(false);
    const seat = state.players.indexOf(meId);
    const open = state.players[1] === null;
    // My turn: my seat's turn, or a team game nobody has joined yet (I'd join as player 2).
    const myTurn =
        state.winner === null &&
        ((seat !== -1 && state.turn === seat) ||
            (seat === -1 && open && state.turn === 1));
    const name = (i: 0 | 1) => {
        const id = state.players[i];

        return id === null
            ? 'Anyone'
            : id === meId
              ? 'You'
              : (names[id] ?? 'Them');
    };

    const play = async (at: number) => {
        if (!myTurn || busy) {
            return;
        }

        setBusy(true);

        try {
            onUpdate(
                (
                    await post<{ message: unknown }>(
                        `/chat/${conversationId}/games/${messageId}`,
                        { at },
                    )
                ).message,
            );
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'That didn’t work.');
        } finally {
            setBusy(false);
        }
    };

    const again = async () => {
        try {
            onUpdate((await startGame(conversationId, state.game)).message);
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'That didn’t work.');
        }
    };

    const status =
        state.winner === 'draw'
            ? 'It’s a draw.'
            : state.winner !== null
              ? `${name(state.winner)} won!`
              : myTurn
                ? 'Your turn'
                : `${name(state.turn)}’s turn`;

    return (
        <div className="w-[17rem] max-w-full rounded-lg bg-background/90 p-2 text-foreground">
            <div className="mb-2 flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold">
                    🎮 {GAME_TITLES[state.game]}
                </span>
                <span className="flex items-center gap-2">
                    {[0, 1].map((i) => (
                        <span key={i} className="flex items-center gap-1">
                            {state.game === 'connect4' ? (
                                <span
                                    className={cn(
                                        'size-2.5 rounded-full',
                                        PIECES[i],
                                    )}
                                />
                            ) : (
                                <span className="font-bold">{MARKS[i]}</span>
                            )}
                            {name(i as 0 | 1)}
                        </span>
                    ))}
                </span>
            </div>

            {state.game === 'connect4' ? (
                <div className="grid grid-cols-7 gap-1 rounded-md bg-sky-700 p-1.5">
                    {state.board.map((v, i) => (
                        <button
                            key={i}
                            type="button"
                            disabled={!myTurn || busy}
                            onClick={() => void play(i % 7)}
                            aria-label={`Column ${(i % 7) + 1}`}
                            className={cn(
                                'aspect-square rounded-full transition',
                                v === -1 ? 'bg-white/90' : PIECES[v],
                                state.line.includes(i) && 'ring-2 ring-white',
                                myTurn && 'cursor-pointer hover:brightness-95',
                            )}
                        />
                    ))}
                </div>
            ) : (
                <div className="mx-auto grid w-48 grid-cols-3 gap-1">
                    {state.board.map((v, i) => (
                        <button
                            key={i}
                            type="button"
                            disabled={!myTurn || busy || v !== -1}
                            onClick={() => void play(i)}
                            aria-label={`Square ${i + 1}`}
                            className={cn(
                                'flex aspect-square items-center justify-center rounded-md bg-muted text-3xl font-bold transition',
                                v === 0 && 'text-[#F07569]',
                                v === 1 && 'text-amber-500',
                                state.line.includes(i) &&
                                    'bg-emerald-100 dark:bg-emerald-950',
                                myTurn &&
                                    v === -1 &&
                                    'cursor-pointer hover:bg-muted/70',
                            )}
                        >
                            {v === -1 ? '' : MARKS[v]}
                        </button>
                    ))}
                </div>
            )}

            <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                <span className={cn('font-medium', myTurn && 'text-[#D45F54]')}>
                    {status}
                </span>
                {state.winner !== null && (seat !== -1 || open) && (
                    <button
                        type="button"
                        onClick={() => void again()}
                        className="flex items-center gap-1 rounded-full bg-[#F07569] px-2.5 py-1 font-medium text-white"
                    >
                        <RotateCcw className="size-3" /> Play again
                    </button>
                )}
            </div>
        </div>
    );
}

/** "Who's most likely to…" as everyone sees it (votes are anonymous: totals only). */
export type LikelyState = {
    game: 'likely';
    topics: string[];
    started_by: number;
    candidates: number[];
    round: number;
    question: string;
    voted: number[];
    counts: Record<string, number>;
    revealed: boolean;
    ended: boolean;
};

/**
 * Who's most likely to…: everyone in the chat votes for a person (yourself too). Results
 * show once everyone has voted, or someone taps Show results; then Next question, until
 * someone taps End game.
 */
export function LikelyCard({
    state,
    conversationId,
    messageId,
    meId,
    names,
    onUpdate,
}: {
    state: LikelyState;
    conversationId: number;
    messageId: number;
    meId: number;
    names: Record<number, string>;
    onUpdate: (message: unknown) => void;
}) {
    const [busy, setBusy] = useState(false);
    // My own pick (only this device knows it: votes are anonymous).
    const pickKey = `likely:${messageId}:${state.round}`;
    const [mine, setMine] = useState<number | null>(() => {
        try {
            const v = localStorage.getItem(pickKey);

            return v ? Number(v) : null;
        } catch {
            return null;
        }
    });
    const voted = state.voted.includes(meId);
    const name = (id: number) =>
        id === meId ? 'You' : (names[id] ?? 'Someone');
    const most = Math.max(0, ...Object.values(state.counts));

    const act = async (
        action: 'vote' | 'reveal' | 'next' | 'end',
        choice?: number,
    ) => {
        if (busy) {
            return;
        }

        setBusy(true);

        try {
            const r = await post<{ message: unknown }>(
                `/chat/${conversationId}/games/${messageId}/likely`,
                {
                    action,
                    choice,
                },
            );

            if (action === 'vote' && choice !== undefined) {
                setMine(choice);

                try {
                    localStorage.setItem(pickKey, String(choice));
                } catch {
                    // fine
                }
            }

            onUpdate(r.message);
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'That didn’t work.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="w-[17rem] max-w-full rounded-lg bg-background/90 p-3 text-foreground">
            <div className="mb-1 flex items-center justify-between text-[11px] text-muted-foreground">
                <span>🎮 Who’s most likely to…</span>
                <span>
                    {state.ended ? 'Game over' : `Question ${state.round}`}
                </span>
            </div>
            <p className="mb-3 text-sm leading-snug font-semibold">
                {state.question}
            </p>

            {state.ended && !Object.keys(state.counts).length ? (
                <p className="text-xs text-muted-foreground">
                    Thanks for playing! {state.round} question
                    {state.round === 1 ? '' : 's'}.
                </p>
            ) : state.revealed ? (
                <ul className="space-y-1.5">
                    {[...state.candidates]
                        .sort(
                            (a, b) =>
                                (state.counts[b] ?? 0) - (state.counts[a] ?? 0),
                        )
                        .map((id) => {
                            const n = state.counts[String(id)] ?? 0;
                            const total = Math.max(1, state.voted.length);

                            return (
                                <li key={id} className="text-xs">
                                    <div className="mb-0.5 flex justify-between">
                                        <span
                                            className={cn(
                                                n === most &&
                                                    n > 0 &&
                                                    'font-semibold',
                                            )}
                                        >
                                            {n === most && n > 0 ? '👑 ' : ''}
                                            {name(id)}
                                        </span>
                                        <span className="tabular-nums">
                                            {n} vote{n === 1 ? '' : 's'}
                                        </span>
                                    </div>
                                    <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                                        <div
                                            className="h-full rounded-full bg-[#F07569]"
                                            style={{
                                                width: `${(n / total) * 100}%`,
                                            }}
                                        />
                                    </div>
                                </li>
                            );
                        })}
                </ul>
            ) : (
                <div className="grid grid-cols-2 gap-1.5">
                    {state.candidates.map((id) => (
                        <button
                            key={id}
                            type="button"
                            disabled={busy}
                            onClick={() => void act('vote', id)}
                            className={cn(
                                'truncate rounded-full border px-2.5 py-1.5 text-xs font-medium transition',
                                voted && mine === id
                                    ? 'border-[#F07569] bg-[#F07569] text-white'
                                    : 'hover:border-[#F07569]',
                            )}
                        >
                            {name(id)}
                        </button>
                    ))}
                </div>
            )}

            {!state.ended && (
                <div className="mt-3 flex items-center justify-between gap-2 text-xs">
                    <span className="text-muted-foreground">
                        {state.revealed
                            ? 'Anonymous votes'
                            : `${state.voted.length} of ${state.candidates.length} voted${voted ? ' · you can change yours' : ''}`}
                    </span>
                    <span className="flex gap-1.5">
                        {!state.revealed && state.voted.length > 0 && (
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() => void act('reveal')}
                                className="rounded-full border px-2.5 py-1 font-medium"
                            >
                                Show results
                            </button>
                        )}
                        {(state.revealed || state.started_by === meId) && (
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() => void act('next')}
                                className="rounded-full bg-[#F07569] px-2.5 py-1 font-medium text-white"
                            >
                                Next question
                            </button>
                        )}
                    </span>
                </div>
            )}

            {!state.ended && (
                <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                        if (window.confirm('End the game for everyone?')) {
                            void act('end');
                        }
                    }}
                    className="mt-2 w-full text-center text-[11px] text-muted-foreground underline-offset-2 hover:underline"
                >
                    End game
                </button>
            )}
        </div>
    );
}
