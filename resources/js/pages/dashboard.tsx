import { Head, Link } from '@inertiajs/react';
import {
    AlertTriangle,
    BatteryWarning,
    Boxes,
    CheckCircle2,
    PackageMinus,
    Plus,
    Radar,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import {
    CategoryBadge,
    LevelBadge,
    StatusBadge,
} from '@/components/inventory/badges';
import {
    BatteryBar,
    daysText,
    formatDate,
} from '@/components/inventory/battery';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { ReplaceBatteryDialog } from '@/components/inventory/replace-battery-dialog';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { Item, Tracker } from '@/types';

type Props = {
    stats: {
        items: number;
        units: number;
        low_stock: number;
        trackers: number;
        due_soon: number;
        overdue: number;
    };
    attentionTrackers: Tracker[];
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
    lowStockItems,
    recentItems,
}: Props) {
    return (
        <>
            <Head title="Dashboard" />
            <PageShell>
                <PageHeader
                    title="Dashboard"
                    description="What needs attention across your inventory."
                    actions={
                        <>
                            <Button variant="outline" asChild>
                                <Link href="/trackers/create">
                                    <Radar /> Add tracker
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
                        label="Low stock"
                        value={stats.low_stock}
                        sub="At or below minimum"
                        icon={PackageMinus}
                        tone="warn"
                        href="/items?low=1"
                    />
                    <Stat
                        label="Batteries due soon"
                        value={stats.due_soon}
                        sub={`of ${stats.trackers} trackers`}
                        icon={BatteryWarning}
                        tone="warn"
                        href="/trackers?level=due_soon"
                    />
                    <Stat
                        label="Batteries overdue"
                        value={stats.overdue}
                        sub="Replace now"
                        icon={AlertTriangle}
                        tone="danger"
                        href="/trackers?level=overdue"
                    />
                </div>

                <div className="grid gap-6 lg:grid-cols-5">
                    <Panel
                        className="lg:col-span-3"
                        title="Tracker batteries needing attention"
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
                            <div className="flex items-center gap-3 px-4 py-8 text-sm text-muted-foreground">
                                <CheckCircle2 className="size-5 text-green-600" />
                                All tracker batteries are fine.
                            </div>
                        ) : (
                            <ul className="divide-y">
                                {attentionTrackers.map((t) => (
                                    <li
                                        key={t.id}
                                        className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3"
                                    >
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-2">
                                                <Link
                                                    href={`/trackers/${t.id}`}
                                                    className="truncate font-medium hover:underline"
                                                >
                                                    {t.label}
                                                </Link>
                                                <LevelBadge
                                                    level={t.battery_level}
                                                />
                                            </div>
                                            <p className="truncate text-xs text-muted-foreground">
                                                {t.item?.name ?? 'Not attached'}{' '}
                                                ·{' '}
                                                {t.battery_due_at
                                                    ? `due ${formatDate(t.battery_due_at)}`
                                                    : 'set the battery date'}
                                            </p>
                                        </div>
                                        <div className="w-40">
                                            <BatteryBar tracker={t} />
                                            <p className="mt-1 text-xs text-muted-foreground">
                                                {daysText(t.days_left)}
                                            </p>
                                        </div>
                                        <ReplaceBatteryDialog tracker={t} />
                                    </li>
                                ))}
                            </ul>
                        )}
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

                <Panel title="Recently added">
                    <ul className="divide-y">
                        {recentItems.map((i) => (
                            <li
                                key={i.id}
                                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                            >
                                <Link
                                    href={`/items/${i.id}`}
                                    className="font-medium hover:underline"
                                >
                                    {i.name}
                                </Link>
                                <div className="flex items-center gap-2">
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
            </PageShell>
        </>
    );
}

Dashboard.layout = {
    breadcrumbs: [{ title: 'Dashboard', href: '/dashboard' }],
};
