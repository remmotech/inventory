import { Head, Link, usePoll } from '@inertiajs/react';
import {
    BatteryWarning,
    CalendarClock,
    Boxes,
    CheckCircle2,
    PackageCheck,
    PackageMinus,
    Plus,
    ScanLine,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import {
    CategoryBadge,
    LevelBadge,
    StatusBadge,
} from '@/components/inventory/badges';
import { BatteryBar, formatDate } from '@/components/inventory/battery';
import { batteryText } from '@/components/inventory/tracker-bits';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { RentalRow } from '@/components/inventory/rental-row';
import { ReplaceBatteryDialog } from '@/components/inventory/replace-battery-dialog';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { Item, Rental, Tracker } from '@/types';

type Props = {
    stats: {
        items: number;
        units: number;
        available: number;
        low_stock: number;
        trackers: number;
        due_soon: number;
        overdue: number;
    };
    attentionTrackers: Tracker[];
    rentalsDue: Rental[];
    rentalStats: { out: number; overdue: number };
    lowStockItems: Pick<
        Item,
        'id' | 'name' | 'sku' | 'quantity' | 'min_quantity' | 'location'
    >[];
    recentItems: Item[];
};

function Stat({
    label,
    value,
    sub,
    icon: Icon,
    tone = 'default',
    href,
}: {
    label: string;
    value: number;
    sub?: string;
    icon: LucideIcon;
    tone?: 'default' | 'warn' | 'danger';
    href: string;
}) {
    const toneClass = {
        default: 'text-muted-foreground bg-muted',
        warn: 'text-amber-700 bg-amber-100 dark:bg-amber-950 dark:text-amber-300',
        danger: 'text-red-700 bg-red-100 dark:bg-red-950 dark:text-red-300',
    }[value > 0 ? tone : 'default'];

    return (
        <Link
            href={href}
            className="group flex items-center gap-4 rounded-xl border bg-card p-4 shadow-xs transition-colors hover:bg-accent/50"
        >
            <div className={cn('rounded-lg p-2.5', toneClass)}>
                <Icon className="size-5" />
            </div>
            <div className="min-w-0">
                <p className="text-sm text-muted-foreground">{label}</p>
                <p className="text-2xl font-semibold tabular-nums">{value}</p>
                {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
            </div>
        </Link>
    );
}

export default function Dashboard({
    stats,
    attentionTrackers,
    rentalsDue,
    rentalStats,
    lowStockItems,
    recentItems,
}: Props) {
    // Keep the dashboard current while it's open (every minute, paused in the background).
    usePoll(60_000);

    const batteryAlerts = stats.due_soon + stats.overdue;

    const rentalPanel = rentalsDue.length > 0 && (
        <Panel
            className={
                rentalStats.overdue > 0
                    ? 'border-red-300 dark:border-red-900'
                    : undefined
            }
            title={
                <span className="flex items-center gap-2">
                    <CalendarClock className="size-4" />
                    Rentals due back
                    {rentalStats.overdue > 0 && (
                        <span className="rounded-full bg-red-500 px-2 py-0.5 text-xs text-white">
                            {rentalStats.overdue} overdue
                        </span>
                    )}
                </span>
            }
            action={
                <Link
                    href="/rentals"
                    className="text-sm text-muted-foreground hover:text-foreground"
                >
                    {rentalStats.out} out →
                </Link>
            }
        >
            <ul className="divide-y">
                {rentalsDue.map((r) => (
                    <RentalRow key={r.id} rental={r} />
                ))}
            </ul>
        </Panel>
    );

    // On phones, batteries that need attention move up right under the stats.
    const trackersFirst = attentionTrackers.length > 0;

    const trackerPanel = (
        <Panel
            title="Tracker batteries"
            action={
                <Link
                    href="/trackers"
                    className="text-sm text-muted-foreground hover:text-foreground"
                >
                    All trackers →
                </Link>
            }
        >
            {attentionTrackers.length === 0 ? (
                <div className="flex items-center gap-3 px-4 py-4 text-sm text-muted-foreground">
                    <CheckCircle2 className="size-5 text-green-600" />
                    All tracker batteries are fine.
                </div>
            ) : (
                <ul className="divide-y">
                    {attentionTrackers.slice(0, 5).map((t) => (
                        <li key={t.id} className="space-y-2 px-4 py-3">
                            <div className="flex items-start justify-between gap-3">
                                <Link
                                    href={`/trackers/${t.id}`}
                                    className="min-w-0"
                                >
                                    <p className="truncate font-medium">
                                        {t.label}
                                    </p>
                                    <p className="truncate text-xs text-muted-foreground">
                                        {t.item?.name ?? 'Not attached'} ·{' '}
                                        {t.battery_due_at
                                            ? `due ${formatDate(t.battery_due_at)}`
                                            : 'set the battery date'}
                                    </p>
                                </Link>
                                <LevelBadge level={t.battery_level} />
                            </div>
                            <div className="flex items-center gap-3">
                                <div className="flex-1">
                                    <BatteryBar tracker={t} className="h-2.5" />
                                    <p className="mt-1 text-xs text-muted-foreground">
                                        {batteryText(t)}
                                    </p>
                                </div>
                                <ReplaceBatteryDialog tracker={t} />
                            </div>
                        </li>
                    ))}
                </ul>
            )}
        </Panel>
    );

    return (
        <>
            <Head title="Dashboard" />
            <PageShell>
                <PageHeader
                    title="Dashboard"
                    description="Your items at a glance."
                    actions={
                        <>
                            <Button variant="outline" asChild>
                                <Link href="/scan">
                                    <ScanLine /> Scan
                                </Link>
                            </Button>
                            <Button variant="outline" asChild>
                                <Link href="/items">
                                    <Boxes /> All items
                                </Link>
                            </Button>
                            <Button asChild>
                                <Link href="/items/create">
                                    <Plus /> Add item
                                </Link>
                            </Button>
                        </>
                    }
                />

                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <Stat
                        label="Items"
                        value={stats.items}
                        sub={`${stats.units} units in total`}
                        icon={Boxes}
                        href="/items"
                    />
                    <Stat
                        label="Available"
                        value={stats.available}
                        sub="Ready to use"
                        icon={PackageCheck}
                        href="/items?status=available"
                    />
                    <Stat
                        label="Low stock"
                        value={stats.low_stock}
                        sub="At or below minimum"
                        icon={PackageMinus}
                        tone="warn"
                        href="/items?low=1"
                    />
                    <Stat
                        label="Battery alerts"
                        value={batteryAlerts}
                        sub={
                            stats.overdue > 0
                                ? `${stats.overdue} overdue`
                                : `of ${stats.trackers} trackers`
                        }
                        icon={BatteryWarning}
                        tone={stats.overdue > 0 ? 'danger' : 'warn'}
                        href="/trackers"
                    />
                </div>

                {rentalPanel}

                {trackersFirst && (
                    <div className="md:hidden">{trackerPanel}</div>
                )}

                <div className="grid gap-6 lg:grid-cols-5">
                    <Panel
                        className="lg:col-span-3"
                        title="Recently added items"
                        action={
                            <Link
                                href="/items"
                                className="text-sm text-muted-foreground hover:text-foreground"
                            >
                                All items →
                            </Link>
                        }
                    >
                        <ul className="divide-y">
                            {recentItems.map((i) => (
                                <li
                                    key={i.id}
                                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                                >
                                    <div className="min-w-0">
                                        <Link
                                            href={`/items/${i.id}`}
                                            className="block truncate font-medium hover:underline"
                                        >
                                            {i.name}
                                        </Link>
                                        <p className="truncate text-xs text-muted-foreground">
                                            {[i.sku, i.location?.name]
                                                .filter(Boolean)
                                                .join(' · ') || 'No location'}
                                        </p>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <span className="text-sm text-muted-foreground tabular-nums">
                                            Qty{' '}
                                            <span className="font-semibold text-foreground">
                                                {i.quantity}
                                            </span>
                                        </span>
                                        <CategoryBadge category={i.category} />
                                        <StatusBadge status={i.status} />
                                    </div>
                                </li>
                            ))}
                            {recentItems.length === 0 && (
                                <li className="px-4 py-8 text-sm text-muted-foreground">
                                    No items yet.{' '}
                                    <Link
                                        href="/items/create"
                                        className="underline"
                                    >
                                        Add your first item
                                    </Link>
                                    .
                                </li>
                            )}
                        </ul>
                    </Panel>

                    <Panel
                        className="lg:col-span-2"
                        title="Low stock"
                        action={
                            <Link
                                href="/items?low=1"
                                className="text-sm text-muted-foreground hover:text-foreground"
                            >
                                View all →
                            </Link>
                        }
                    >
                        {lowStockItems.length === 0 ? (
                            <div className="flex items-center gap-3 px-4 py-8 text-sm text-muted-foreground">
                                <CheckCircle2 className="size-5 text-green-600" />
                                Nothing is running low.
                            </div>
                        ) : (
                            <ul className="divide-y">
                                {lowStockItems.map((i) => (
                                    <li
                                        key={i.id}
                                        className="flex items-center justify-between gap-3 px-4 py-3"
                                    >
                                        <div className="min-w-0">
                                            <Link
                                                href={`/items/${i.id}`}
                                                className="block truncate font-medium hover:underline"
                                            >
                                                {i.name}
                                            </Link>
                                            <p className="truncate text-xs text-muted-foreground">
                                                {i.location?.name ??
                                                    'No location'}
                                            </p>
                                        </div>
                                        <span className="shrink-0 text-sm tabular-nums">
                                            <span className="font-semibold text-amber-700 dark:text-amber-400">
                                                {i.quantity}
                                            </span>
                                            <span className="text-muted-foreground">
                                                {' '}
                                                / min {i.min_quantity}
                                            </span>
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </Panel>
                </div>

                {/* Desktop: always at the bottom. Phones: at the bottom only when nothing needs attention. */}
                <div className={trackersFirst ? 'hidden md:block' : undefined}>
                    {trackerPanel}
                </div>
            </PageShell>
        </>
    );
}

Dashboard.layout = {
    breadcrumbs: [{ title: 'Dashboard', href: '/dashboard' }],
};
