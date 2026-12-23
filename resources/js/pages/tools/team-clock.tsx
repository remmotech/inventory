import { Head, Link, usePage, usePoll } from '@inertiajs/react';
import { Info, PlugZap } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { PageHeader, PageShell } from '@/components/inventory/page';
import { RemmyCoin, remmies } from '@/components/points/remmy-coin';
import { cn } from '@/lib/utils';

type Level = 'silver' | 'gold' | 'diamond';
type LevelRow = { name: Level; at: number; points: number };
type Person = {
    id: number;
    name: string;
    hours: number;
    billable: number;
    percent: number | null;
    level: Level | null;
    before: { day: string; percent: number | null; level: Level | null } | null;
    /** Their own day (a personal day off or short day changes it). */
    target: number;
    day: { start: string; end: string } | null;
    off: string | null;
};
type MyDay = {
    date: string;
    hours: number;
    billable: number;
    target: number;
    off?: string | null;
    percent: number | null;
    level: Level | null;
    points: number;
};
type Props = {
    connected: boolean;
    error: string | null;
    today: string;
    target: number;
    day: { start: string; end: string } | null;
    schedule: { day: string; start: string; end: string }[];
    offToday: { label: string; ends_at: string | null } | null;
    upcoming: { date: string; label: string; ends_at: string | null }[];
    timezone: string;
    levels: LevelRow[];
    board: { people: Person[] };
    mine: MyDay[];
    meId: number;
};

const LEVEL: Record<Level, { label: string; ring: string; chip: string }> = {
    silver: {
        label: 'Silver',
        ring: '#94a3b8',
        chip: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
    },
    gold: {
        label: 'Gold',
        ring: '#f59e0b',
        chip: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200',
    },
    diamond: {
        label: 'Diamond',
        ring: '#0ea5e9',
        chip: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200',
    },
};
const BELOW = '#ef4444';

const h = (n: number) => `${n.toFixed(2)}h`;

/** "09:00" → "9am", "18:00" → "6pm", "12:30" → "12:30pm". */
function ampm(hm: string) {
    const [hh, mm] = hm.split(':').map(Number);
    const suffix = hh >= 12 ? 'pm' : 'am';
    const h12 = hh % 12 || 12;

    return mm
        ? `${h12}:${String(mm).padStart(2, '0')}${suffix}`
        : `${h12}${suffix}`;
}

/** "67% to Silver", or the level reached at the top. */
function nextLevel(percent: number | null, levels: LevelRow[]) {
    if (percent === null) {
        return null;
    }

    const next = levels.find((l) => percent < l.at);

    return next
        ? { text: `${next.at - percent}%`, sub: `to ${LEVEL[next.name].label}` }
        : null;
}

/** How far through today's working hours the clock is (0–1), or null on a day off. */
function useDayClock(day: Props['day']) {
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => {
        const t = window.setInterval(() => setNow(Date.now()), 1000);

        return () => window.clearInterval(t);
    }, []);

    const through = useMemo(() => {
        if (!day) {
            return null;
        }

        const start = Date.parse(day.start);
        const end = Date.parse(day.end);

        return Math.min(1, Math.max(0, (now - start) / (end - start)));
    }, [day, now]);

    return { now, through };
}

function Ring({
    percent,
    level,
    through,
}: {
    percent: number | null;
    level: Level | null;
    through: number | null;
}) {
    const r = 52;
    const c = 2 * Math.PI * r;
    const filled = Math.min(100, percent ?? 0) / 100;
    const color = level ? LEVEL[level].ring : BELOW;
    // The clock hand: where the day is now (from the top, clockwise).
    const angle = (through ?? 0) * 2 * Math.PI - Math.PI / 2;

    return (
        <div className="relative size-36 sm:size-40">
            <svg viewBox="0 0 120 120" className="size-full">
                <circle
                    cx="60"
                    cy="60"
                    r={r}
                    fill="none"
                    className="stroke-muted"
                    strokeWidth="9"
                />
                {filled > 0 && (
                    <circle
                        cx="60"
                        cy="60"
                        r={r}
                        fill="none"
                        stroke={color}
                        strokeWidth="9"
                        strokeLinecap="round"
                        strokeDasharray={`${Math.max(0.01, filled) * c} ${c}`}
                        transform="rotate(-90 60 60)"
                        className="transition-all duration-700"
                    />
                )}
                {through !== null && (
                    <line
                        x1={60 + Math.cos(angle) * 46}
                        y1={60 + Math.sin(angle) * 46}
                        x2={60 + Math.cos(angle) * 62}
                        y2={60 + Math.sin(angle) * 62}
                        className="stroke-foreground"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                    />
                )}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span
                    className="font-mono text-4xl font-semibold tabular-nums"
                    style={{ color }}
                >
                    {percent ?? '–'}
                </span>
                <span className="text-xs text-muted-foreground">%</span>
            </div>
        </div>
    );
}

function PersonCard({
    p,
    me,
    now,
    levels,
}: {
    p: Person;
    me: boolean;
    now: number;
    levels: LevelRow[];
}) {
    const target = p.target;
    const through = p.day
        ? Math.min(
              1,
              Math.max(
                  0,
                  (now - Date.parse(p.day.start)) /
                      (Date.parse(p.day.end) - Date.parse(p.day.start)),
              ),
          )
        : null;
    const expected = (through ?? 0) * target;
    const gap = expected - p.hours;
    const next = nextLevel(p.percent, levels);

    return (
        <li
            className={cn(
                'flex flex-col items-center rounded-2xl border bg-card px-4 pt-4 pb-5 text-center shadow-sm',
                me && 'ring-2 ring-[#F07569]/60',
            )}
        >
            <p className="text-lg font-semibold">
                {p.name}
                {me && (
                    <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                        (you)
                    </span>
                )}
            </p>
            <div className="relative mt-2">
                <Ring percent={p.percent} level={p.level} through={through} />
                {p.before && (
                    <span className="absolute -top-1 -left-3 flex size-14 flex-col items-center justify-center rounded-full border bg-background text-[10px] leading-tight shadow-sm">
                        <span className="text-muted-foreground uppercase">
                            {p.before.day}
                        </span>
                        <span className="font-semibold tabular-nums">
                            {p.before.percent ?? '–'}%
                        </span>
                        {p.before.level && (
                            <span className="text-[9px] text-muted-foreground">
                                {LEVEL[p.before.level].label}
                            </span>
                        )}
                    </span>
                )}
                {next ? (
                    <span className="absolute -right-3 -bottom-1 flex size-14 flex-col items-center justify-center rounded-full border bg-background text-[10px] leading-tight shadow-sm">
                        <span className="font-semibold tabular-nums">
                            {next.text}
                        </span>
                        <span className="text-[9px] text-muted-foreground uppercase">
                            {next.sub}
                        </span>
                    </span>
                ) : (
                    p.level && (
                        <span
                            className={cn(
                                'absolute -right-3 -bottom-1 rounded-full px-2 py-1 text-[11px] font-semibold',
                                LEVEL[p.level].chip,
                            )}
                        >
                            {LEVEL[p.level].label}
                        </span>
                    )
                )}
            </div>
            {target > 0 ? (
                <>
                    <p className="mt-3 font-mono text-lg tabular-nums">
                        {h(p.hours)}{' '}
                        <span className="text-muted-foreground">of</span>{' '}
                        {h(target)}
                    </p>
                    {through !== null && through > 0 && (
                        <span
                            className={cn(
                                'mt-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium',
                                gap > 0.01
                                    ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-200'
                                    : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-200',
                            )}
                        >
                            {gap > 0.01
                                ? `${h(gap)} behind the clock`
                                : `${h(-gap)} ahead of the clock`}
                        </span>
                    )}
                </>
            ) : (
                <>
                    <p className="mt-3 font-mono text-lg tabular-nums">
                        {h(p.hours)}
                    </p>
                    <span className="mt-1.5 rounded-full bg-muted px-2.5 py-0.5 text-xs text-muted-foreground">
                        {p.off ?? 'Day off'}
                    </span>
                </>
            )}
            <p className="mt-1 text-xs text-muted-foreground">
                {h(p.billable)} billable
            </p>
        </li>
    );
}

export default function TeamClock(p: Props) {
    const { now, through } = useDayClock(p.day);
    const isAdmin = (
        usePage().props as { auth?: { user?: { is_admin?: boolean } } }
    ).auth?.user?.is_admin;

    usePoll(60_000, { only: ['board', 'mine', 'error'] });

    // You first, then everyone else.
    const people = [...p.board.people].sort(
        (a, b) => Number(b.id === p.meId) - Number(a.id === p.meId),
    );
    const together = people.reduce((s, x) => s + x.hours, 0);
    const teamTarget = people.reduce((s, x) => s + x.target, 0);
    const teamPct = teamTarget
        ? Math.floor((together / teamTarget) * 100)
        : null;
    const time = new Date(now).toLocaleTimeString([], {
        timeZone: p.timezone,
        hour: 'numeric',
        minute: '2-digit',
        second: '2-digit',
    });
    const date = new Date(`${p.today}T12:00:00`).toLocaleDateString([], {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
    });

    if (!p.connected) {
        return (
            <>
                <Head title="Team clock" />
                <PageShell className="max-w-3xl">
                    <PageHeader
                        title="Team clock"
                        description="Autotask ticket time, counted toward the working day."
                    />
                    <div className="rounded-xl border bg-card p-6 text-center">
                        <PlugZap className="mx-auto size-8 text-muted-foreground" />
                        <p className="mt-3 font-medium">
                            This works once Autotask is connected.
                        </p>
                        {isAdmin && (
                            <Link
                                href="/settings/autotask"
                                className="mt-2 inline-block text-sm text-[#F07569] underline"
                            >
                                Connect Autotask
                            </Link>
                        )}
                    </div>
                </PageShell>
            </>
        );
    }

    return (
        <>
            <Head title="Team clock" />
            <PageShell className="max-w-6xl">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                        <h1 className="text-xl font-semibold">{date}</h1>
                        <p className="text-sm text-muted-foreground">
                            {p.day ? (
                                <>
                                    Together{' '}
                                    <span className="font-mono text-foreground">
                                        {h(together)}
                                    </span>{' '}
                                    of {h(teamTarget)}
                                </>
                            ) : p.offToday ? (
                                `${p.offToday.label} — no clock today.`
                            ) : (
                                'Day off — no clock today.'
                            )}
                        </p>
                    </div>
                    <div className="text-right">
                        <p className="font-mono text-2xl tabular-nums">
                            {time}
                        </p>
                        {teamPct !== null && (
                            <p className="text-xs text-muted-foreground">
                                Team{' '}
                                <span className="font-semibold text-foreground">
                                    {teamPct}%
                                </span>
                            </p>
                        )}
                    </div>
                </div>

                {p.day && through !== null && (
                    <div className="mt-3">
                        <div className="relative h-2 rounded-full bg-muted">
                            <div
                                className="h-2 rounded-full bg-[#F07569] transition-all duration-700"
                                style={{
                                    width: `${Math.min(100, teamPct ?? 0)}%`,
                                }}
                            />
                            <span
                                className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background bg-foreground"
                                style={{ left: `${through * 100}%` }}
                                title="Where the clock is"
                            />
                        </div>
                        <p className="mt-1 text-center text-xs text-muted-foreground">
                            The clock is{' '}
                            <span className="font-semibold text-foreground">
                                {Math.round(through * 100)}%
                            </span>{' '}
                            through the day
                        </p>
                    </div>
                )}

                {p.error && (
                    <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                        {p.error}
                    </p>
                )}

                {people.length ? (
                    <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {people.map((x) => (
                            <PersonCard
                                key={x.id}
                                p={x}
                                me={x.id === p.meId}
                                now={now}
                                levels={p.levels}
                            />
                        ))}
                    </ul>
                ) : (
                    <p className="mt-6 rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground">
                        Nobody is matched to Autotask yet. People show up here
                        when their email in the app is the same as in Autotask.
                    </p>
                )}

                <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_20rem]">
                    <section>
                        <h2 className="mb-2 text-base font-semibold">
                            Your days
                        </h2>
                        {p.mine.length ? (
                            <ul className="divide-y rounded-xl border bg-card">
                                {p.mine.map((d) => (
                                    <li
                                        key={d.date}
                                        className="flex items-center gap-3 px-4 py-2.5 text-sm"
                                    >
                                        <span className="w-32 shrink-0">
                                            {new Date(
                                                `${d.date}T12:00:00`,
                                            ).toLocaleDateString([], {
                                                weekday: 'short',
                                                month: 'short',
                                                day: 'numeric',
                                            })}
                                            {d.date === p.today && (
                                                <span className="ml-1 text-xs text-muted-foreground">
                                                    today
                                                </span>
                                            )}
                                        </span>
                                        <span className="min-w-0 flex-1 font-mono text-xs text-muted-foreground tabular-nums">
                                            {h(d.hours)}
                                            {d.target > 0
                                                ? ` of ${h(d.target)}`
                                                : ` · ${d.off ?? 'day off'}`}
                                        </span>
                                        {d.percent !== null && (
                                            <span className="w-12 text-right font-semibold tabular-nums">
                                                {d.percent}%
                                            </span>
                                        )}
                                        <span className="w-16 text-right">
                                            {d.level && (
                                                <span
                                                    className={cn(
                                                        'rounded-full px-2 py-0.5 text-[11px] font-medium',
                                                        LEVEL[d.level].chip,
                                                    )}
                                                >
                                                    {LEVEL[d.level].label}
                                                </span>
                                            )}
                                        </span>
                                        <span className="w-10 text-right text-xs font-semibold text-pink-700 dark:text-pink-300">
                                            {d.points > 0 ? `+${d.points}` : ''}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">
                                Your days show here once your Autotask time
                                comes in (your app email has to match Autotask).
                            </p>
                        )}
                    </section>

                    <aside className="space-y-4 text-sm">
                        <div className="rounded-xl border bg-card p-4">
                            <p className="flex items-center gap-1.5 font-semibold">
                                <RemmyCoin className="size-4" />
                                Daily levels
                            </p>
                            <ul className="mt-2 space-y-1.5">
                                {p.levels.map((l) => (
                                    <li
                                        key={l.name}
                                        className="flex items-center justify-between gap-2"
                                    >
                                        <span>
                                            <span
                                                className={cn(
                                                    'rounded-full px-2 py-0.5 text-[11px] font-medium',
                                                    LEVEL[l.name].chip,
                                                )}
                                            >
                                                {LEVEL[l.name].label}
                                            </span>{' '}
                                            {l.at}% of the day
                                        </span>
                                        <span className="font-semibold text-pink-700 dark:text-pink-300">
                                            {remmies(l.points)}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                            <p className="mt-2 text-xs text-muted-foreground">
                                Remmies for the day, on top of the Autotask
                                Remmies for time and tickets. Reaching a higher
                                level tops you up to its amount.
                            </p>
                        </div>
                        <div className="rounded-xl border bg-card p-4">
                            <p className="flex items-center gap-1.5 font-semibold">
                                <Info className="size-4 text-muted-foreground" />
                                The working day
                            </p>
                            <ul className="mt-2 space-y-0.5 text-muted-foreground">
                                {p.schedule.map((s) => (
                                    <li key={s.day}>
                                        {s.day} {ampm(s.start)}–{ampm(s.end)}
                                    </li>
                                ))}
                                <li>Sat, Sun off</li>
                            </ul>
                            {p.upcoming.length > 0 && (
                                <>
                                    <p className="mt-3 text-xs font-semibold text-foreground">
                                        Coming up
                                    </p>
                                    <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                                        {p.upcoming.map((u) => (
                                            <li key={u.date + u.label}>
                                                {new Date(
                                                    `${u.date}T12:00:00`,
                                                ).toLocaleDateString([], {
                                                    weekday: 'short',
                                                    month: 'short',
                                                    day: 'numeric',
                                                })}
                                                : {u.label}
                                                {u.ends_at
                                                    ? ` (until ${ampm(u.ends_at)})`
                                                    : ''}
                                            </li>
                                        ))}
                                    </ul>
                                </>
                            )}
                            <p className="mt-2 text-xs text-muted-foreground">
                                Your Autotask ticket time for the day counts
                                toward the clock. It updates every minute or
                                two.
                            </p>
                        </div>
                    </aside>
                </div>
            </PageShell>
        </>
    );
}

TeamClock.layout = {
    breadcrumbs: [
        { title: 'Tools', href: '/tools' },
        { title: 'Team clock', href: '/tools/team-clock' },
    ],
};
