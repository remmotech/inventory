import { Head, Link, router } from '@inertiajs/react';
import {
    BatteryWarning,
    Bell,
    CalendarClock,
    CheckCheck,
    Megaphone,
    PackageMinus,
    Wrench,
} from 'lucide-react';
import {
    EmptyState,
    PageHeader,
    PageShell,
    Panel,
} from '@/components/inventory/page';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { AppNotification } from '@/types';

function timeAgo(iso: string): string {
    const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
    const units: [number, string][] = [
        [86400, 'day'],
        [3600, 'hour'],
        [60, 'minute'],
    ];

    for (const [secs, name] of units) {
        if (s >= secs) {
            const n = Math.floor(s / secs);

            return `${n} ${name}${n === 1 ? '' : 's'} ago`;
        }
    }

    return 'just now';
}

const dot = {
    overdue: 'bg-red-500',
    due_soon: 'bg-amber-500',
    low_stock: 'bg-amber-400',
    info: 'bg-sky-500',
    due: 'bg-amber-500',
    expiring: 'bg-amber-400',
} as const;

export default function AlertsIndex({
    notifications,
}: {
    notifications: AppNotification[];
}) {
    const unread = notifications.filter((n) => !n.read_at).length;

    return (
        <>
            <Head title="Alerts" />
            <PageShell className="max-w-3xl">
                <PageHeader
                    title="Alerts"
                    description="Checked once a day. You also get these by email."
                    actions={
                        unread > 0 && (
                            <Button
                                variant="outline"
                                onClick={() =>
                                    router.post(
                                        '/alerts/read-all',
                                        {},
                                        { preserveScroll: true },
                                    )
                                }
                            >
                                <CheckCheck /> Mark all read
                            </Button>
                        )
                    }
                />

                {notifications.length === 0 ? (
                    <Panel>
                        <EmptyState
                            icon={Bell}
                            title="No alerts yet"
                            description="When a tracker battery is due or an item runs low, it shows up here."
                        />
                    </Panel>
                ) : (
                    <div className="space-y-4">
                        {notifications.map((n) => (
                            <Panel
                                key={n.id}
                                className={cn(
                                    !n.read_at && 'border-primary/40',
                                )}
                                title={
                                    <span className="flex items-center gap-2">
                                        {!n.read_at && (
                                            <span className="size-2 rounded-full bg-primary" />
                                        )}
                                        {n.data.summary}
                                    </span>
                                }
                                action={
                                    <span className="flex items-center gap-3 text-xs text-muted-foreground">
                                        {timeAgo(n.created_at)}
                                        {!n.read_at && (
                                            <button
                                                type="button"
                                                className="underline hover:text-foreground"
                                                onClick={() =>
                                                    router.post(
                                                        `/alerts/${n.id}/read`,
                                                        {},
                                                        {
                                                            preserveScroll: true,
                                                        },
                                                    )
                                                }
                                            >
                                                Mark read
                                            </button>
                                        )}
                                    </span>
                                }
                            >
                                <ul className="divide-y">
                                    {n.data.lines.map((line, i) => (
                                        <li
                                            key={i}
                                            className="flex items-center gap-3 px-4 py-2.5 text-sm"
                                        >
                                            {line.kind === 'rental' ? (
                                                <CalendarClock className="size-4 shrink-0 text-muted-foreground" />
                                            ) : line.kind === 'battery' ? (
                                                <BatteryWarning className="size-4 shrink-0 text-muted-foreground" />
                                            ) : line.kind === 'announcement' ? (
                                                <Megaphone className="size-4 shrink-0 text-muted-foreground" />
                                            ) : line.kind === 'maintenance' ? (
                                                <Wrench className="size-4 shrink-0 text-muted-foreground" />
                                            ) : (
                                                <PackageMinus className="size-4 shrink-0 text-muted-foreground" />
                                            )}
                                            <span
                                                className={cn(
                                                    'size-2 shrink-0 rounded-full',
                                                    dot[line.level],
                                                )}
                                            />
                                            <Link
                                                href={line.url}
                                                className="font-medium hover:underline"
                                            >
                                                {line.title}
                                            </Link>
                                            <span className="text-muted-foreground">
                                                {line.detail}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            </Panel>
                        ))}
                    </div>
                )}
            </PageShell>
        </>
    );
}

AlertsIndex.layout = {
    breadcrumbs: [{ title: 'Alerts', href: '/alerts' }],
};
