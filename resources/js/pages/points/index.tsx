import { Head, router } from '@inertiajs/react';
import { Coins, Gift, Lock, Trophy } from 'lucide-react';
import { useState } from 'react';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

type Badge = { key: string; title: string; emoji: string; hint: string };
type Row = { user_id: number; name: string; points: number };
type Props = {
    balance: number;
    earned: number;
    badges: Badge[];
    allBadges: Badge[];
    week: Row[];
    allTime: Row[];
    history: { id: number; amount: number; label: string; at: string | null }[];
    rewards: {
        id: number;
        title: string;
        description: string | null;
        cost: number;
        stock: number | null;
    }[];
    redemptions: {
        id: number;
        title: string;
        cost: number;
        status: 'pending' | 'given' | 'declined';
        created_at: string;
    }[];
    howToEarn: { label: string; points: number }[];
};

const MEDALS = ['🥇', '🥈', '🥉'];

export default function PointsPage(p: Props) {
    const [board, setBoard] = useState<'week' | 'all'>('week');
    const rows = board === 'week' ? p.week : p.allTime;
    const have = new Set(p.badges.map((b) => b.key));

    return (
        <>
            <Head title="Points" />
            <PageShell>
                <PageHeader
                    title="Points"
                    description="Gold points for getting things done. They’re just for fun, and admins can set up rewards to spend them on."
                />

                <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-xl border border-amber-200 bg-gradient-to-br from-amber-50 to-amber-100 p-4 dark:border-amber-900 dark:from-amber-950 dark:to-amber-900/40">
                        <p className="flex items-center gap-1.5 text-sm text-amber-900 dark:text-amber-200">
                            <Coins className="size-4" /> Your points
                        </p>
                        <p className="text-3xl font-bold text-amber-700 tabular-nums dark:text-amber-300">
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
                                        ? 'border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/50'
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
                                    <span className="flex items-center gap-1 text-sm font-semibold text-amber-700 tabular-nums dark:text-amber-300">
                                        <Coins className="size-3.5" />{' '}
                                        {r.points}
                                    </span>
                                </li>
                            ))}
                        </ol>
                    ) : (
                        <p className="p-4 text-sm text-muted-foreground">
                            No points {board === 'week' ? 'this week' : 'yet'}.
                            Finish a task in a chat to get on the board.
                        </p>
                    )}
                </Panel>

                <Panel title="How to earn">
                    <ul className="divide-y">
                        {p.howToEarn.map((h) => (
                            <li
                                key={h.label}
                                className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm"
                            >
                                <span>{h.label}</span>
                                <span className="shrink-0 font-semibold text-amber-700 dark:text-amber-300">
                                    +{h.points}
                                </span>
                            </li>
                        ))}
                    </ul>
                </Panel>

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
                                        onClick={() =>
                                            confirm(
                                                `Spend ${r.cost} points on “${r.title}”?`,
                                            ) &&
                                            router.post(
                                                `/points/rewards/${r.id}`,
                                                {},
                                                { preserveScroll: true },
                                            )
                                        }
                                    >
                                        <Coins /> {r.cost}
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
                    {p.redemptions.length > 0 && (
                        <ul className="border-t px-4 py-2 text-xs text-muted-foreground">
                            {p.redemptions.map((r) => (
                                <li key={r.id} className="py-1">
                                    {r.title} · {r.cost} ·{' '}
                                    {r.status === 'pending'
                                        ? 'waiting for an admin'
                                        : r.status === 'given'
                                          ? 'given ✓'
                                          : 'declined (points back)'}
                                </li>
                            ))}
                        </ul>
                    )}
                </Panel>

                <Panel title="Your history">
                    {p.history.length ? (
                        <ul className="divide-y">
                            {p.history.map((h) => (
                                <li
                                    key={h.id}
                                    className="flex items-center justify-between gap-3 px-4 py-2 text-sm"
                                >
                                    <span className="min-w-0">
                                        <span className="block truncate">
                                            {h.label}
                                        </span>
                                        {h.at && (
                                            <span className="text-[11px] text-muted-foreground">
                                                {new Date(h.at).toLocaleString(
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
                                            h.amount > 0
                                                ? 'text-amber-700 dark:text-amber-300'
                                                : 'text-muted-foreground',
                                        )}
                                    >
                                        {h.amount > 0 ? '+' : ''}
                                        {h.amount}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="p-4 text-sm text-muted-foreground">
                            Nothing yet.
                        </p>
                    )}
                </Panel>
            </PageShell>
        </>
    );
}

PointsPage.layout = { breadcrumbs: [{ title: 'Points', href: '/points' }] };
