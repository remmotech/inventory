import { Head, Link, router } from '@inertiajs/react';
import {
    ArchiveRestore,
    Loader2,
    Package,
    Radar,
    RefreshCw,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { formatDate } from '@/components/inventory/battery';
import Heading from '@/components/heading';
import { Button } from '@/components/ui/button';

type ArchivedItem = {
    id: number;
    name: string;
    sku: string | null;
    quantity: number;
    photo_url: string | null;
    archived_at: string | null;
};

type ArchivedTracker = {
    id: number;
    label: string;
    model: string | null;
    item: string | null;
    archived_at: string | null;
};

type DeletedTag = {
    id: number;
    label: string | null;
    serial: string | null;
    deleted_at: string | null;
};

function Section({
    title,
    description,
    empty,
    children,
    count,
}: {
    title: string;
    description: string;
    empty: string;
    count: number;
    children: React.ReactNode;
}) {
    return (
        <section className="space-y-3">
            <Heading
                variant="small"
                title={`${title} (${count})`}
                description={description}
            />
            {count === 0 ? (
                <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                    {empty}
                </p>
            ) : (
                <ul className="divide-y rounded-lg border">{children}</ul>
            )}
        </section>
    );
}

export default function ArchiveSettings({
    items,
    trackers,
    deletedTags,
}: {
    items: ArchivedItem[];
    trackers: ArchivedTracker[];
    deletedTags: DeletedTag[];
}) {
    const post = (url: string) =>
        router.post(url, {}, { preserveScroll: true });
    const [refreshing, setRefreshing] = useState(false);

    // Always show what's archived right now: reload when the page opens (it may have been
    // loaded ahead of time, before something was archived) and when you come back to it.
    const refresh = useCallback(() => {
        router.reload({
            only: ['items', 'trackers', 'deletedTags'],
            onStart: () => setRefreshing(true),
            onFinish: () => setRefreshing(false),
        });
    }, []);

    useEffect(() => {
        refresh();

        const onVisible = () => {
            if (document.visibilityState === 'visible') {
                refresh();
            }
        };

        document.addEventListener('visibilitychange', onVisible);

        return () =>
            document.removeEventListener('visibilitychange', onVisible);
    }, [refresh]);

    return (
        <>
            <Head title="Archive" />
            <div className="space-y-10">
                <div className="flex justify-end">
                    <Button
                        size="sm"
                        variant="outline"
                        onClick={refresh}
                        disabled={refreshing}
                    >
                        {refreshing ? (
                            <Loader2 className="animate-spin" />
                        ) : (
                            <RefreshCw />
                        )}
                        Refresh
                    </Button>
                </div>
                <Section
                    title="Archived items"
                    description="Hidden from lists, selling, renting and alerts. Their history, photos and barcodes are kept."
                    empty="No archived items. Use Archive on an item’s page to hide it without deleting it."
                    count={items.length}
                >
                    {items.map((i) => (
                        <li
                            key={i.id}
                            className="flex items-center gap-3 px-3 py-2.5"
                        >
                            <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted text-muted-foreground">
                                {i.photo_url ? (
                                    <img
                                        src={i.photo_url}
                                        alt=""
                                        className="size-full object-cover"
                                    />
                                ) : (
                                    <Package className="size-4" />
                                )}
                            </div>
                            <div className="min-w-0 flex-1">
                                <Link
                                    href={`/items/${i.id}`}
                                    className="block truncate text-sm font-medium hover:underline"
                                >
                                    {i.name}
                                </Link>
                                <p className="truncate text-xs text-muted-foreground">
                                    {i.sku ? `${i.sku} · ` : ''}qty {i.quantity}
                                    {i.archived_at
                                        ? ` · archived ${formatDate(i.archived_at)}`
                                        : ''}
                                </p>
                            </div>
                            <Button
                                size="sm"
                                variant="outline"
                                onClick={() => post(`/items/${i.id}/unarchive`)}
                            >
                                <ArchiveRestore /> Restore
                            </Button>
                        </li>
                    ))}
                </Section>

                <Section
                    title="Archived trackers"
                    description="Hidden from the Trackers page, the dashboard and alerts. SmartThings syncs keep them up to date in the background."
                    empty="No archived trackers."
                    count={trackers.length}
                >
                    {trackers.map((t) => (
                        <li
                            key={t.id}
                            className="flex items-center gap-3 px-3 py-2.5"
                        >
                            <div className="flex size-10 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                                <Radar className="size-4" />
                            </div>
                            <div className="min-w-0 flex-1">
                                <Link
                                    href={`/trackers/${t.id}`}
                                    className="block truncate text-sm font-medium hover:underline"
                                >
                                    {t.label}
                                </Link>
                                <p className="truncate text-xs text-muted-foreground">
                                    {[
                                        t.model,
                                        t.item,
                                        t.archived_at
                                            ? `archived ${formatDate(t.archived_at)}`
                                            : null,
                                    ]
                                        .filter(Boolean)
                                        .join(' · ')}
                                </p>
                            </div>
                            <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                    post(`/trackers/${t.id}/restore`)
                                }
                            >
                                <ArchiveRestore /> Restore
                            </Button>
                        </li>
                    ))}
                </Section>

                <Section
                    title="Deleted SmartThings tags"
                    description="Deleted from the app on purpose, so SmartThings syncs leave them out (recognised by device ID and serial)."
                    empty="None. Deleting a SmartThings tag puts it here so it doesn’t come back on the next sync."
                    count={deletedTags.length}
                >
                    {deletedTags.map((t) => (
                        <li
                            key={t.id}
                            className="flex items-center gap-3 px-3 py-2.5"
                        >
                            <div className="flex size-10 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                                <Radar className="size-4" />
                            </div>
                            <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-medium">
                                    {t.label ?? 'SmartThings tag'}
                                </p>
                                <p className="truncate text-xs text-muted-foreground">
                                    {t.serial ? `Serial ${t.serial} · ` : ''}
                                    {t.deleted_at
                                        ? `deleted ${formatDate(t.deleted_at)}`
                                        : ''}
                                </p>
                            </div>
                            <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                    router.delete(`/trackers/ignored/${t.id}`, {
                                        preserveScroll: true,
                                    })
                                }
                            >
                                <RefreshCw /> Sync it again
                            </Button>
                        </li>
                    ))}
                </Section>
            </div>
        </>
    );
}

ArchiveSettings.layout = {
    breadcrumbs: [
        { title: 'Settings', href: '/settings' },
        { title: 'Archive', href: '/settings/archive' },
    ],
};
