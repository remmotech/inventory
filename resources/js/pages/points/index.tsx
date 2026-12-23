import { Head, Link, router } from '@inertiajs/react';
import {
    Gift,
    Hourglass,
    Loader2,
    Lock,
    PartyPopper,
    RotateCcw,
    Trophy,
} from 'lucide-react';
import { useState } from 'react';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { celebrate } from '@/components/points/celebration';
import { RemmyCoin, remmies } from '@/components/points/remmy-coin';
import { cn } from '@/lib/utils';

type Redemption = {
    id: number;
    title: string;
    cost: number;
    status: 'pending' | 'given' | 'declined' | 'cancelled';
    created_at: string;
    handled_at: string | null;
};
type RewardRow = {
    id: number;
    title: string;
    description: string | null;
    cost: number;
    stock: number | null;
};

const STATUS: Record<
    Redemption['status'],
    { label: string; className: string }
> = {
    pending: {
        label: 'Waiting for an admin',
        className:
            'bg-pink-100 text-pink-900 dark:bg-pink-950 dark:text-pink-200',
    },
    given: {
        label: 'Given — enjoy!',
        className:
            'bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200',
    },
    declined: {
        label: 'Declined, Remmies back',
        className: 'bg-muted text-muted-foreground',
    },
    cancelled: {
        label: 'Cancelled, Remmies back',
        className: 'bg-muted text-muted-foreground',
    },
};

const day = (iso: string) =>
    new Date(iso).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
    });

/** History rows: points earned, spent on a reward, or given back. */
const KIND = {
    earned: {
        Icon: RemmyCoin,
        prefix: '',
        icon: 'bg-pink-100 text-pink-700 dark:bg-pink-950 dark:text-pink-300',
        amount: 'text-pink-700 dark:text-pink-300',
    },
    reward: {
        Icon: Gift,
        prefix: 'Reward:',
        icon: 'bg-[#F07569]/15 text-[#D45F54]',
        amount: 'text-[#D45F54]',
    },
    refund: {
        Icon: RotateCcw,
        prefix: 'Remmies back:',
        icon: 'bg-muted text-muted-foreground',
        amount: 'text-green-700 dark:text-green-400',
    },
} as const;

/** One reward request: what, how much, and where it stands. */
function RewardCard({ r, onCancel }: { r: Redemption; onCancel: () => void }) {
    const done = r.status === 'given';
    const back = r.status === 'declined' || r.status === 'cancelled';

    return (
        <li
            className={cn(
                'flex items-start gap-3 rounded-xl border p-3',
                r.status === 'pending' &&
                    'border-pink-200 bg-pink-50/60 dark:border-pink-900 dark:bg-pink-950/30',
                back && 'opacity-75',
            )}
        >
            <span
                className={cn(
                    'flex size-10 shrink-0 items-center justify-center rounded-full',
                    done
                        ? 'bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300'
                        : back
                          ? 'bg-muted text-muted-foreground'
                          : 'bg-pink-100 text-pink-700 dark:bg-pink-950 dark:text-pink-300',
                )}
            >
                {done ? (
                    <PartyPopper className="size-5" />
                ) : back ? (
                    <RotateCcw className="size-5" />
                ) : (
                    <Hourglass className="size-5" />
                )}
            </span>
            <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                    <p
                        className={cn(
                            'text-sm font-medium break-words',
                            back && 'line-through decoration-1',
                        )}
                    >
                        {r.title}
                    </p>
                    <span className="flex shrink-0 items-center gap-1 text-sm font-semibold text-pink-700 tabular-nums dark:text-pink-300">
                        <RemmyCoin className="size-3.5" /> {r.cost}
                    </span>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                    Asked {day(r.created_at)}
                    {r.handled_at &&
                        ` · ${done ? 'given' : r.status === 'cancelled' ? 'cancelled' : 'declined'} ${day(r.handled_at)}`}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span
                        className={cn(
                            'rounded-full px-2 py-0.5 text-[11px] font-medium',
                            STATUS[r.status].className,
                        )}
                    >
                        {STATUS[r.status].label}
                    </span>
                    {r.status === 'pending' && (
                        <Button
                            size="sm"
                            variant="ghost"
                            className="ml-auto h-7 px-2 text-xs text-muted-foreground"
                            onClick={onCancel}
                        >
                            Cancel request
                        </Button>
                    )}
                </div>
            </div>
        </li>
    );
}

type Badge = { key: string; title: string; emoji: string; hint: string };
type Row = { user_id: number; name: string; points: number };
type Props = {
    balance: number;
    earned: number;
    badges: Badge[];
    allBadges: Badge[];
    week: Row[];
    allTime: Row[];
    history: {
        id: string;
        kind: 'earned' | 'reward' | 'refund';
        amount: number;
        label: string;
        at: string | null;
    }[];
    rewards: RewardRow[];
    redemptions: Redemption[];
    howToEarn: { label: string; points: number; group?: 'app' | 'autotask' }[];
};

const MEDALS = ['🥇', '🥈', '🥉'];

export default function PointsPage(p: Props) {
    const [board, setBoard] = useState<'week' | 'all'>('week');
    const [spending, setSpending] = useState<RewardRow | null>(null);
    const [cancelling, setCancelling] = useState<Redemption | null>(null);
    const [busy, setBusy] = useState(false);
    const counts = {
        given: p.redemptions.filter((r) => r.status === 'given').length,
        pending: p.redemptions.filter((r) => r.status === 'pending').length,
    };
    const send = (url: string, done: () => void) =>
        router.post(
            url,
            {},
            {
                preserveScroll: true,
                onStart: () => setBusy(true),
                onFinish: () => setBusy(false),
                onSuccess: done,
            },
        );
    const rows = board === 'week' ? p.week : p.allTime;
    const have = new Set(p.badges.map((b) => b.key));

    return (
        <>
            <Head title="Remmies" />
            <PageShell>
                <PageHeader
                    title="Remmies"
                    description="Remmies for getting things done. They’re just for fun, and admins can set up rewards to spend them on."
                />

                <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-xl border border-pink-200 bg-gradient-to-br from-pink-50 to-pink-100 p-4 dark:border-pink-900 dark:from-pink-950 dark:to-pink-900/40">
                        <p className="flex items-center gap-1.5 text-sm text-pink-900 dark:text-pink-200">
                            <RemmyCoin className="size-4" /> Your Remmies
                        </p>
                        <p className="text-3xl font-bold text-pink-700 tabular-nums dark:text-pink-300">
                            {p.earned}
                        </p>
                    </div>
                    <div className="rounded-xl border bg-card p-4 shadow-xs">
                        <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                            <Gift className="size-4" /> To spend
                        </p>
                        <p className="text-3xl font-bold tabular-nums">
                            {p.balance}
                        </p>
                    </div>
                </div>

                <Panel title="Badges">
                    <div className="grid grid-cols-2 gap-2 p-4 sm:grid-cols-3">
                        {p.allBadges.map((b) => (
                            <div
                                key={b.key}
                                className={cn(
                                    'flex items-center gap-2 rounded-lg border p-2.5',
                                    have.has(b.key)
                                        ? 'border-pink-200 bg-pink-50 dark:border-pink-900 dark:bg-pink-950/50'
                                        : 'opacity-60',
                                )}
                            >
                                <span
                                    className={cn(
                                        'text-2xl',
                                        !have.has(b.key) && 'grayscale',
                                    )}
                                >
                                    {b.emoji}
                                </span>
                                <span className="min-w-0">
                                    <span className="flex items-center gap-1 text-sm font-medium">
                                        {b.title}
                                        {!have.has(b.key) && (
                                            <Lock className="size-3 text-muted-foreground" />
                                        )}
                                    </span>
                                    <span className="block text-[11px] leading-tight text-muted-foreground">
                                        {b.hint}
                                    </span>
                                </span>
                            </div>
                        ))}
                    </div>
                </Panel>

                <Panel
                    title={
                        <span className="flex items-center gap-1.5">
                            <Trophy className="size-4" /> Leaderboard
                        </span>
                    }
                    action={
                        <div className="flex rounded-full border p-0.5 text-xs">
                            {(
                                [
                                    ['week', 'This week'],
                                    ['all', 'All time'],
                                ] as const
                            ).map(([k, label]) => (
                                <button
                                    key={k}
                                    type="button"
                                    onClick={() => setBoard(k)}
                                    className={cn(
                                        'rounded-full px-2.5 py-1',
                                        board === k &&
                                            'bg-[#F07569] text-white',
                                    )}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>
                    }
                >
                    {rows.length ? (
                        <ol className="divide-y">
                            {rows.map((r, i) => (
                                <li
                                    key={r.user_id}
                                    className="flex items-center gap-3 px-4 py-2.5"
                                >
                                    <span className="w-6 text-center text-lg">
                                        {MEDALS[i] ?? (
                                            <span className="text-sm text-muted-foreground">
                                                {i + 1}
                                            </span>
                                        )}
                                    </span>
                                    <span className="min-w-0 flex-1 truncate text-sm font-medium">
                                        {r.name}
                                    </span>
                                    <span className="flex items-center gap-1 text-sm font-semibold text-pink-700 tabular-nums dark:text-pink-300">
                                        <RemmyCoin className="size-3.5" />{' '}
                                        {r.points}
                                    </span>
                                </li>
                            ))}
                        </ol>
                    ) : (
                        <p className="p-4 text-sm text-muted-foreground">
                            No Remmies {board === 'week' ? 'this week' : 'yet'}.
                            Finish a task in a chat to get on the board.
                        </p>
                    )}
                </Panel>

                {(['app', 'autotask'] as const).map((g) => {
                    const ways = p.howToEarn.filter(
                        (w) => (w.group ?? 'app') === g,
                    );

                    return ways.length ? (
                        <Panel
                            key={g}
                            title={
                                g === 'app'
                                    ? 'How to earn'
                                    : 'How to earn from Autotask'
                            }
                        >
                            {g === 'autotask' && (
                                <p className="border-b px-4 py-2 text-xs text-muted-foreground">
                                    From your Autotask time and tickets, plus
                                    the daily{' '}
                                    <Link
                                        href="/tools/team-clock"
                                        className="underline"
                                    >
                                        Team clock
                                    </Link>{' '}
                                    levels. These all add up.
                                </p>
                            )}
                            <ul className="divide-y">
                                {ways.map((w) => (
                                    <li
                                        key={w.label}
                                        className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm"
                                    >
                                        <span>{w.label}</span>
                                        <span className="shrink-0 font-semibold text-pink-700 dark:text-pink-300">
                                            +{w.points}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        </Panel>
                    ) : null;
                })}

                <Panel title="Rewards">
                    {p.rewards.length ? (
                        <ul className="divide-y">
                            {p.rewards.map((r) => (
                                <li
                                    key={r.id}
                                    className="flex items-center gap-3 px-4 py-3"
                                >
                                    <div className="min-w-0 flex-1">
                                        <p className="text-sm font-medium">
                                            {r.title}
                                        </p>
                                        {r.description && (
                                            <p className="text-xs text-muted-foreground">
                                                {r.description}
                                            </p>
                                        )}
                                        {r.stock !== null && (
                                            <p className="text-[11px] text-muted-foreground">
                                                {r.stock} left
                                            </p>
                                        )}
                                    </div>
                                    <Button
                                        size="sm"
                                        variant={
                                            p.balance >= r.cost
                                                ? 'default'
                                                : 'outline'
                                        }
                                        disabled={
                                            p.balance < r.cost || r.stock === 0
                                        }
                                        onClick={() => setSpending(r)}
                                    >
                                        <RemmyCoin /> {r.cost}
                                    </Button>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="p-4 text-sm text-muted-foreground">
                            No rewards yet. Keep collecting: an admin can add
                            some.
                        </p>
                    )}
                </Panel>

                {p.redemptions.length > 0 && (
                    <Panel
                        title={
                            <span className="flex items-center gap-1.5">
                                <Gift className="size-4" /> Your rewards
                            </span>
                        }
                        action={
                            <span className="text-xs text-muted-foreground">
                                {[
                                    counts.given && `${counts.given} given`,
                                    counts.pending &&
                                        `${counts.pending} waiting`,
                                ]
                                    .filter(Boolean)
                                    .join(' · ')}
                            </span>
                        }
                    >
                        <ul className="space-y-2 p-3">
                            {p.redemptions.map((r) => (
                                <RewardCard
                                    key={r.id}
                                    r={r}
                                    onCancel={() => setCancelling(r)}
                                />
                            ))}
                        </ul>
                    </Panel>
                )}

                <Panel title="Your history">
                    {p.history.length ? (
                        <ul className="divide-y">
                            {p.history.map((h) => {
                                const k = KIND[h.kind];

                                return (
                                    <li
                                        key={h.id}
                                        className="flex items-center gap-3 px-4 py-2.5 text-sm"
                                    >
                                        <span
                                            className={cn(
                                                'flex size-8 shrink-0 items-center justify-center rounded-full',
                                                k.icon,
                                            )}
                                        >
                                            <k.Icon className="size-4" />
                                        </span>
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate">
                                                {k.prefix && (
                                                    <span className="text-muted-foreground">
                                                        {k.prefix}{' '}
                                                    </span>
                                                )}
                                                {h.label}
                                            </span>
                                            {h.at && (
                                                <span className="text-[11px] text-muted-foreground">
                                                    {new Date(
                                                        h.at,
                                                    ).toLocaleString(
                                                        undefined,
                                                        {
                                                            month: 'short',
                                                            day: 'numeric',
                                                            hour: 'numeric',
                                                            minute: '2-digit',
                                                        },
                                                    )}
                                                </span>
                                            )}
                                        </span>
                                        <span
                                            className={cn(
                                                'shrink-0 font-semibold tabular-nums',
                                                k.amount,
                                            )}
                                        >
                                            {h.amount > 0 ? '+' : '−'}
                                            {Math.abs(h.amount)}
                                        </span>
                                    </li>
                                );
                            })}
                        </ul>
                    ) : (
                        <p className="p-4 text-sm text-muted-foreground">
                            Nothing yet.
                        </p>
                    )}
                </Panel>
            </PageShell>

            <Dialog
                open={spending !== null}
                onOpenChange={(o) => !o && !busy && setSpending(null)}
            >
                <DialogContent className="sm:max-w-sm">
                    {spending && (
                        <>
                            <DialogHeader className="items-center text-center">
                                <span className="flex size-14 items-center justify-center rounded-full bg-pink-100 text-pink-700 dark:bg-pink-950 dark:text-pink-300">
                                    <Gift className="size-7" />
                                </span>
                                <DialogTitle className="pt-1">
                                    {spending.title}
                                </DialogTitle>
                                <DialogDescription>
                                    {spending.description ??
                                        'Spend your Remmies on this reward?'}
                                </DialogDescription>
                            </DialogHeader>
                            <div className="space-y-1.5 rounded-xl bg-muted/60 p-3 text-sm">
                                <p className="flex justify-between">
                                    <span className="text-muted-foreground">
                                        Costs
                                    </span>
                                    <span className="flex items-center gap-1 font-semibold text-pink-700 dark:text-pink-300">
                                        <RemmyCoin className="size-3.5" />
                                        {spending.cost}
                                    </span>
                                </p>
                                <p className="flex justify-between">
                                    <span className="text-muted-foreground">
                                        Left to spend after
                                    </span>
                                    <span className="font-semibold tabular-nums">
                                        {p.balance - spending.cost}
                                    </span>
                                </p>
                            </div>
                            <p className="text-center text-xs text-muted-foreground">
                                An admin hands it over.
                            </p>
                            <DialogFooter className="gap-2 sm:justify-center">
                                <Button
                                    variant="outline"
                                    disabled={busy}
                                    onClick={() => setSpending(null)}
                                >
                                    Not now
                                </Button>
                                <Button
                                    disabled={busy}
                                    onClick={() =>
                                        send(
                                            `/points/rewards/${spending.id}`,
                                            () => {
                                                celebrate({
                                                    kind: 'spent',
                                                    title: spending.title,
                                                    cost: spending.cost,
                                                    left:
                                                        p.balance -
                                                        spending.cost,
                                                });
                                                setSpending(null);
                                            },
                                        )
                                    }
                                >
                                    {busy ? (
                                        <Loader2 className="animate-spin" />
                                    ) : (
                                        <RemmyCoin />
                                    )}
                                    Spend {remmies(spending.cost)}
                                </Button>
                            </DialogFooter>
                        </>
                    )}
                </DialogContent>
            </Dialog>

            <Dialog
                open={cancelling !== null}
                onOpenChange={(o) => !o && !busy && setCancelling(null)}
            >
                <DialogContent className="sm:max-w-sm">
                    {cancelling && (
                        <>
                            <DialogHeader>
                                <DialogTitle>Cancel this request?</DialogTitle>
                                <DialogDescription>
                                    “{cancelling.title}” won’t be handed over,
                                    and your {remmies(cancelling.cost)} come
                                    back right away.
                                </DialogDescription>
                            </DialogHeader>
                            <DialogFooter className="gap-2">
                                <Button
                                    variant="outline"
                                    disabled={busy}
                                    onClick={() => setCancelling(null)}
                                >
                                    Keep it
                                </Button>
                                <Button
                                    variant="destructive"
                                    disabled={busy}
                                    onClick={() =>
                                        send(
                                            `/points/requests/${cancelling.id}/cancel`,
                                            () => setCancelling(null),
                                        )
                                    }
                                >
                                    {busy && (
                                        <Loader2 className="animate-spin" />
                                    )}
                                    Cancel request
                                </Button>
                            </DialogFooter>
                        </>
                    )}
                </DialogContent>
            </Dialog>
        </>
    );
}

PointsPage.layout = { breadcrumbs: [{ title: 'Remmies', href: '/points' }] };
