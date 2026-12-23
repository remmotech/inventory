import { usePage } from '@inertiajs/react';
import { Award, Gem, Gift, Medal, Volume2, VolumeX } from 'lucide-react';
import type { ReactNode } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { echo } from '@/lib/echo';
import { cn } from '@/lib/utils';
import {
    LEVEL_COLORS,
    burst,
    buzz,
    isMuted,
    reducedMotion,
    setMuted,
    sound,
} from './fx';

/**
 * Celebrations: points coming in (coins and a count-up), a Silver/Gold/Diamond day,
 * a new badge, a reward handed over, and spending on a reward. They play when the
 * server says something changed (live, or on the next page) — or when a page fires
 * `celebrate(...)` directly.
 */

type Level = 'silver' | 'gold' | 'diamond';
export type Scene =
    | {
          kind: 'points';
          total: number;
          items: { label: string; amount: number }[];
          from: number;
          to: number;
      }
    | { kind: 'level'; level: Level; points: number; note: string | null }
    | { kind: 'badge'; emoji: string; title: string; hint: string }
    | { kind: 'given'; title: string }
    | { kind: 'spent'; title: string; cost: number; left: number };

const EVENT = 'remmo:celebrate';

/** Play a scene from anywhere (e.g. right after spending on a reward). */
export function celebrate(scene: Scene) {
    window.dispatchEvent(new CustomEvent<Scene>(EVENT, { detail: scene }));
}

type Seen = { point: number; reward: number; badges: string[] | null };
type Feed = {
    points: {
        id: number;
        amount: number;
        reason: string;
        label: string;
        note: string | null;
    }[];
    rewards: { id: number; title: string }[];
    balance: number;
    badges: { key: string; title: string; emoji: string; hint: string }[];
    pulse: string;
};

const DURATION: Record<Scene['kind'], number> = {
    points: 2900,
    level: 3600,
    badge: 3200,
    given: 3800,
    spent: 2700,
};

const LEVEL_LOOK: Record<
    Level,
    { label: string; from: string; to: string; ink: string }
> = {
    silver: { label: 'Silver', from: '#f8fafc', to: '#94a3b8', ink: '#334155' },
    gold: { label: 'Gold', from: '#fff7ae', to: '#f59e0b', ink: '#78350f' },
    diamond: {
        label: 'Diamond',
        from: '#e0f2fe',
        to: '#38bdf8',
        ink: '#0c4a6e',
    },
};

const parsePulse = (p: string | null | undefined) => {
    const [point, reward] = (p ?? '0:0').split(':').map((n) => Number(n) || 0);

    return { point, reward };
};

export function PointsCelebration() {
    const page = usePage<{
        pointsPulse?: string | null;
        auth: { user?: { id: number } | null };
    }>();
    const userId = page.props.auth?.user?.id;
    const pulse = page.props.pointsPulse;
    const [queue, setQueue] = useState<Scene[]>([]);
    const busy = useRef(false);
    const key = userId ? `celebrate:seen:${userId}` : null;

    const readSeen = useCallback((): Seen | null => {
        try {
            return key
                ? (JSON.parse(
                      localStorage.getItem(key) ?? 'null',
                  ) as Seen | null)
                : null;
        } catch {
            return null;
        }
    }, [key]);
    const writeSeen = useCallback(
        (s: Seen) => {
            try {
                if (key) {
                    localStorage.setItem(key, JSON.stringify(s));
                }
            } catch {
                // private mode: it just celebrates again next time
            }
        },
        [key],
    );

    /** Ask what's new since last time, and queue the scenes. */
    const check = useCallback(async () => {
        if (!key || busy.current) {
            return;
        }

        const seen = readSeen();

        if (!seen) {
            return;
        }

        busy.current = true;

        try {
            const res = await fetch(
                `/points/celebrate?point=${seen.point}&reward=${seen.reward}`,
                {
                    headers: {
                        Accept: 'application/json',
                        'X-Requested-With': 'XMLHttpRequest',
                    },
                    credentials: 'same-origin',
                },
            );

            if (!res.ok) {
                return;
            }

            const feed = (await res.json()) as Feed;
            const next = parsePulse(feed.pulse);
            const scenes: Scene[] = [];
            const plain = feed.points.filter(
                (p) => !p.reason.startsWith('clock_'),
            );
            const levels = feed.points.filter((p) =>
                p.reason.startsWith('clock_'),
            );
            const total = plain.reduce((s, p) => s + p.amount, 0);
            const all = feed.points.reduce((s, p) => s + p.amount, 0);

            if (plain.length) {
                // Same reason more than once (e.g. three time entries): one line, summed.
                const grouped = new Map<string, number>();
                plain.forEach((p) =>
                    grouped.set(
                        p.label,
                        (grouped.get(p.label) ?? 0) + p.amount,
                    ),
                );
                scenes.push({
                    kind: 'points',
                    total,
                    items: [...grouped].map(([label, amount]) => ({
                        label,
                        amount,
                    })),
                    from: feed.balance - all,
                    to: feed.balance - all + total,
                });
            }

            levels.forEach((p) =>
                scenes.push({
                    kind: 'level',
                    level: p.reason.replace('clock_', '') as Level,
                    points: p.amount,
                    note: p.note,
                }),
            );

            if (seen.badges) {
                feed.badges
                    .filter((b) => !seen.badges!.includes(b.key))
                    .forEach((b) =>
                        scenes.push({
                            kind: 'badge',
                            emoji: b.emoji,
                            title: b.title,
                            hint: b.hint,
                        }),
                    );
            }

            feed.rewards.forEach((r) =>
                scenes.push({ kind: 'given', title: r.title }),
            );

            writeSeen({
                point: Math.max(seen.point, next.point),
                reward: Math.max(seen.reward, next.reward),
                badges: feed.badges.map((b) => b.key),
            });

            if (scenes.length) {
                setQueue((q) => [...q, ...scenes]);
            }
        } catch {
            // offline: try again next time
        } finally {
            busy.current = false;
        }
    }, [key, readSeen, writeSeen]);

    // A new pulse (on any page load): first time on this phone, just remember where we are.
    useEffect(() => {
        if (!key || pulse == null) {
            return;
        }

        const now = parsePulse(pulse);
        const seen = readSeen();

        if (!seen) {
            writeSeen({ ...now, badges: null });
            void check(); // learns the badges you already have, quietly

            return;
        }

        if (now.point > seen.point || now.reward > seen.reward) {
            void check();
        }
    }, [key, pulse, readSeen, writeSeen, check]);

    // Live: the server says points just came in.
    useEffect(() => {
        const live = echo();

        if (!userId || !live) {
            return;
        }

        const own = live.private(`chat.user.${userId}`);
        own.listen('.points.changed', () => void check());

        return () => {
            own.stopListening('.points.changed');
        };
    }, [userId, check]);

    // Direct from a page.
    useEffect(() => {
        const on = (e: Event) =>
            setQueue((q) => [...q, (e as CustomEvent<Scene>).detail]);
        window.addEventListener(EVENT, on);

        return () => window.removeEventListener(EVENT, on);
    }, []);

    const scene = queue[0];
    const next = useCallback(() => setQueue((q) => q.slice(1)), []);

    if (!scene) {
        return null;
    }

    return (
        <Stage
            key={`${queue.length}-${scene.kind}`}
            scene={scene}
            onDone={next}
        />
    );
}

/* ---------------- The stage ---------------- */

function Stage({ scene, onDone }: { scene: Scene; onDone: () => void }) {
    const [leaving, setLeaving] = useState(false);
    const [muted, setMute] = useState(isMuted);
    const center = useRef<HTMLDivElement>(null);

    const leave = useCallback(() => {
        setLeaving(true);
        window.setTimeout(onDone, 260);
    }, [onDone]);

    useEffect(() => {
        const t = window.setTimeout(leave, DURATION[scene.kind]);

        return () => window.clearTimeout(t);
    }, [scene, leave]);

    // The big moment: particles + sound + buzz.
    useEffect(() => {
        const r = center.current?.getBoundingClientRect();
        const x = r ? r.left + r.width / 2 : window.innerWidth / 2;
        const y = r ? r.top + r.height / 2 : window.innerHeight / 2;
        const motion = !reducedMotion();

        if (scene.kind === 'points') {
            sound.coin();
            buzz([25, 40, 25]);
            if (motion) {
                burst.emit(x, y, {
                    coins: 18 + Math.min(scene.total, 40),
                    confetti: 24,
                    colors: LEVEL_COLORS.coins,
                });
            }
        } else if (scene.kind === 'level') {
            sound.fanfare();
            buzz([40, 60, 40, 60, 120]);

            if (motion) {
                burst.emit(x, y, {
                    coins: 20,
                    confetti: 70,
                    colors: LEVEL_COLORS[scene.level],
                    power: 1.3,
                });
                window.setTimeout(
                    () => burst.rain(LEVEL_COLORS[scene.level], 110),
                    250,
                );
            }
        } else if (scene.kind === 'badge') {
            sound.fanfare();
            buzz([30, 50, 90]);
            if (motion) {
                burst.emit(x, y, {
                    confetti: 90,
                    colors: LEVEL_COLORS.party,
                    power: 1.1,
                });
            }
        } else if (scene.kind === 'given') {
            // Shake first, then the lid pops.
            buzz([15, 30, 15, 30, 15]);
            const t = window.setTimeout(() => {
                sound.fanfare();
                buzz(140);
                const r2 = center.current?.getBoundingClientRect();
                const y2 = r2 ? r2.top + r2.height * 0.35 : y;

                if (motion) {
                    burst.emit(x, y2, {
                        coins: 16,
                        confetti: 110,
                        colors: LEVEL_COLORS.party,
                        power: 1.4,
                    });
                    window.setTimeout(
                        () => burst.rain(LEVEL_COLORS.party, 90),
                        200,
                    );
                }
            }, 700);

            return () => window.clearTimeout(t);
        } else if (scene.kind === 'spent') {
            sound.whoosh();
            buzz([20, 30, 20]);
            if (motion) {
                burst.emit(x, y, {
                    coins: 14 + Math.min(scene.cost, 30),
                    power: 0.9,
                });
            }
        }
    }, [scene]);

    return (
        <div
            role="status"
            aria-live="polite"
            onClick={leave}
            className={cn(
                'fixed inset-0 z-[2147482000] flex cursor-pointer items-center justify-center bg-[radial-gradient(circle_at_50%_42%,rgba(40,24,10,0.62),rgba(0,0,0,0.86))] px-6 backdrop-blur-[3px] select-none',
                leaving ? 'fx-fade-out' : 'fx-fade-in',
            )}
        >
            <button
                type="button"
                aria-label={muted ? 'Turn sounds on' : 'Turn sounds off'}
                onClick={(e) => {
                    e.stopPropagation();
                    setMuted(!muted);
                    setMute(!muted);
                }}
                className="absolute top-[max(1rem,env(safe-area-inset-top))] right-4 rounded-full bg-white/15 p-2.5 text-white backdrop-blur hover:bg-white/25"
            >
                {muted ? (
                    <VolumeX className="size-5" />
                ) : (
                    <Volume2 className="size-5" />
                )}
            </button>

            <div
                ref={center}
                className="flex max-w-sm flex-col items-center text-center text-white"
            >
                {scene.kind === 'points' && <PointsScene s={scene} />}
                {scene.kind === 'level' && <LevelScene s={scene} />}
                {scene.kind === 'badge' && <BadgeScene s={scene} />}
                {scene.kind === 'given' && (
                    <GiftScene title={scene.title} open />
                )}
                {scene.kind === 'spent' && <SpentScene s={scene} />}
            </div>

            <p className="absolute bottom-[max(1.5rem,env(safe-area-inset-bottom))] text-xs text-white/60">
                Tap to continue
            </p>
        </div>
    );
}

/** Counts from `from` to `to`, with a blip per step (at most ~24 blips). */
function useCountUp(from: number, to: number, ms: number, delay = 0) {
    const [v, setV] = useState(from);

    useEffect(() => {
        let raf = 0;
        let lastShown = from;
        const start = performance.now() + delay;
        const blipEvery = Math.max(1, Math.ceil(Math.abs(to - from) / 24));

        const tick = (now: number) => {
            const t = Math.min(1, Math.max(0, (now - start) / ms));
            const eased = 1 - Math.pow(1 - t, 3);
            const cur = Math.round(from + (to - from) * eased);

            if (cur !== lastShown) {
                if (Math.abs(cur - from) % blipEvery === 0) {
                    sound.tick(Math.abs(cur - from) / blipEvery);
                }

                lastShown = cur;
                setV(cur);
            }

            if (t < 1) {
                raf = requestAnimationFrame(tick);
            }
        };

        raf = requestAnimationFrame(tick);

        return () => cancelAnimationFrame(raf);
    }, [from, to, ms, delay]);

    return v;
}

function Rays({ color = 'rgba(251,191,36,0.55)' }: { color?: string }) {
    return (
        <div
            aria-hidden
            className="fx-rays pointer-events-none absolute top-1/2 left-1/2 size-[30rem] -translate-x-1/2 -translate-y-1/2 rounded-full"
            style={{
                background: `repeating-conic-gradient(${color} 0deg 9deg, transparent 9deg 24deg)`,
                maskImage:
                    'radial-gradient(circle, black 18%, transparent 62%)',
                WebkitMaskImage:
                    'radial-gradient(circle, black 18%, transparent 62%)',
            }}
        />
    );
}

function Coin({ size = 'size-28' }: { size?: string }) {
    return (
        <div className={cn('fx-coin-spin relative', size)}>
            <div className="absolute inset-0 rounded-full bg-[radial-gradient(circle_at_32%_30%,#fff7c2_0%,#fbbf24_45%,#b45309_100%)] shadow-[0_0_40px_rgba(251,191,36,0.75)]" />
            <div className="absolute inset-[16%] flex items-center justify-center rounded-full border-[3px] border-amber-800/40 text-4xl font-black text-amber-900/70">
                ★
            </div>
        </div>
    );
}

function PointsScene({ s }: { s: Extract<Scene, { kind: 'points' }> }) {
    const shown = useCountUp(0, s.total, 900, 250);
    const balance = useCountUp(s.from, s.to, 900, 1300);

    return (
        <>
            <div className="relative mb-4 flex items-center justify-center">
                <Rays />
                <div className="fx-pop relative">
                    <Coin />
                </div>
            </div>
            <p className="fx-slam bg-gradient-to-b from-[#fff7c2] to-[#f59e0b] bg-clip-text font-mono text-7xl font-black text-transparent tabular-nums drop-shadow-[0_4px_12px_rgba(245,158,11,0.6)]">
                +{shown}
            </p>
            {s.items.length > 1 && (
                <span className="fx-wiggle mt-2 rounded-full bg-[#F07569] px-3 py-1 text-sm font-black tracking-wider uppercase shadow-lg">
                    Combo ×{s.items.length}
                </span>
            )}
            <ul className="mt-3 space-y-1 text-sm">
                {s.items.slice(0, 4).map((it, i) => (
                    <li
                        key={it.label}
                        className="fx-rise"
                        style={{ animationDelay: `${350 + i * 120}ms` }}
                    >
                        {it.label}{' '}
                        <span className="font-semibold text-amber-300">
                            +{it.amount}
                        </span>
                    </li>
                ))}
                {s.items.length > 4 && (
                    <li
                        className="fx-rise text-white/70"
                        style={{ animationDelay: '850ms' }}
                    >
                        and {s.items.length - 4} more
                    </li>
                )}
            </ul>
            <p
                className="fx-rise mt-5 rounded-full bg-white/15 px-4 py-1.5 text-sm"
                style={{ animationDelay: '1100ms' }}
            >
                Balance{' '}
                <span className="font-mono font-bold tabular-nums">
                    {balance}
                </span>
            </p>
        </>
    );
}

function LevelScene({ s }: { s: Extract<Scene, { kind: 'level' }> }) {
    const look = LEVEL_LOOK[s.level];
    const Icon =
        s.level === 'diamond' ? Gem : s.level === 'gold' ? Award : Medal;

    return (
        <>
            <div className="relative mb-5 flex items-center justify-center">
                <Rays color={`${look.to}88`} />
                <div
                    className="fx-medal relative flex size-32 items-center justify-center rounded-full border-4 border-white/70 shadow-[0_0_60px_rgba(255,255,255,0.45)]"
                    style={{
                        background: `radial-gradient(circle at 32% 28%, ${look.from}, ${look.to})`,
                    }}
                >
                    <Icon className="size-14" style={{ color: look.ink }} />
                    <span className="fx-shine pointer-events-none absolute inset-0 overflow-hidden rounded-full" />
                </div>
            </div>
            <p
                className="fx-slam text-5xl font-black tracking-tight uppercase drop-shadow-[0_4px_14px_rgba(0,0,0,0.35)]"
                style={{ color: look.from }}
            >
                {look.label} day!
            </p>
            {s.note && (
                <p
                    className="fx-rise mt-2 text-sm text-white/85"
                    style={{ animationDelay: '400ms' }}
                >
                    {s.note}
                </p>
            )}
            <p
                className="fx-rise mt-4 rounded-full bg-amber-400 px-4 py-1.5 text-lg font-black text-amber-950 shadow-lg"
                style={{ animationDelay: '650ms' }}
            >
                +{s.points} points
            </p>
        </>
    );
}

function BadgeScene({ s }: { s: Extract<Scene, { kind: 'badge' }> }) {
    return (
        <>
            <p className="fx-rise mb-4 text-sm font-bold tracking-[0.25em] text-amber-300 uppercase">
                Badge unlocked
            </p>
            <div className="relative mb-5 flex items-center justify-center">
                <Rays color="rgba(240,117,105,0.5)" />
                <div className="fx-flip relative flex size-32 items-center justify-center rounded-3xl border-4 border-white/80 bg-gradient-to-br from-[#F07569] to-amber-400 text-6xl shadow-[0_0_50px_rgba(240,117,105,0.7)]">
                    {s.emoji}
                    <span className="fx-shine pointer-events-none absolute inset-0 overflow-hidden rounded-3xl" />
                </div>
            </div>
            <p className="fx-slam text-4xl font-black">{s.title}</p>
            <p
                className="fx-rise mt-2 text-sm text-white/85"
                style={{ animationDelay: '450ms' }}
            >
                {s.hint}
            </p>
        </>
    );
}

function GiftBox({ open, children }: { open?: boolean; children?: ReactNode }) {
    return (
        <div
            className={cn(
                'relative h-32 w-32',
                open ? 'fx-shake-then' : 'fx-shake',
            )}
        >
            {/* lid */}
            <div
                className={cn(
                    'absolute -top-1 left-1/2 z-10 h-9 w-36 -translate-x-1/2',
                    open && 'fx-lid',
                )}
            >
                <div className="absolute inset-0 rounded-md bg-gradient-to-b from-[#ff9c90] to-[#F07569] shadow-lg" />
                <div className="absolute inset-y-0 left-1/2 w-5 -translate-x-1/2 bg-amber-300" />
                <div className="absolute -top-6 left-1/2 flex -translate-x-1/2 gap-0.5">
                    <span className="block h-7 w-7 -rotate-12 rounded-[60%_10%_60%_10%] border-4 border-amber-300" />
                    <span className="block h-7 w-7 rotate-12 rounded-[10%_60%_10%_60%] border-4 border-amber-300" />
                </div>
            </div>
            {/* body */}
            <div className="absolute inset-x-2 top-7 bottom-0 rounded-b-lg bg-gradient-to-b from-[#F07569] to-[#c94f44] shadow-xl">
                <div className="absolute inset-y-0 left-1/2 w-5 -translate-x-1/2 bg-amber-300" />
            </div>
            {open && (
                <div className="fx-glow pointer-events-none absolute -top-10 left-1/2 h-24 w-24 -translate-x-1/2 rounded-full bg-amber-200 blur-2xl" />
            )}
            {children}
        </div>
    );
}

function GiftScene({ title, open }: { title: string; open?: boolean }) {
    return (
        <>
            <div className="relative mb-6 flex items-center justify-center pt-6">
                <div className="fx-rays-late">
                    <Rays color="rgba(253,230,138,0.55)" />
                </div>
                <GiftBox open={open} />
            </div>
            <p className="fx-slam-late text-4xl font-black">Reward unlocked!</p>
            <p
                className="fx-rise mt-2 text-lg font-semibold text-amber-200"
                style={{ animationDelay: '1000ms' }}
            >
                {title}
            </p>
            <p
                className="fx-rise mt-1 text-sm text-white/80"
                style={{ animationDelay: '1150ms' }}
            >
                Enjoy — you earned it.
            </p>
        </>
    );
}

function SpentScene({ s }: { s: Extract<Scene, { kind: 'spent' }> }) {
    const left = useCountUp(s.left + s.cost, s.left, 800, 500);

    return (
        <>
            <div className="relative mb-5 flex items-center justify-center pt-6">
                <GiftBox />
            </div>
            <p className="fx-slam font-mono text-6xl font-black text-amber-300 tabular-nums">
                −{s.cost}
            </p>
            <p
                className="fx-rise mt-2 flex items-center gap-1.5 text-lg font-semibold"
                style={{ animationDelay: '300ms' }}
            >
                <Gift className="size-5" /> {s.title}
            </p>
            <p
                className="fx-rise mt-1 text-sm text-white/80"
                style={{ animationDelay: '450ms' }}
            >
                Requested — an admin hands it over.
            </p>
            <p
                className="fx-rise mt-4 rounded-full bg-white/15 px-4 py-1.5 text-sm"
                style={{ animationDelay: '600ms' }}
            >
                Left to spend{' '}
                <span className="font-mono font-bold tabular-nums">{left}</span>
            </p>
        </>
    );
}
