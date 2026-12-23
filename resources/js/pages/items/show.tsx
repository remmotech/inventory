import { Head, Link, router } from '@inertiajs/react';
import { useState } from 'react';
import {
    Archive,
    ArchiveRestore,
    CalendarClock,
    Copy,
    ImageIcon,
    Minus,
    Pencil,
    Plus,
    Printer,
    Radar,
    ShoppingCart,
    Trash2,
    X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import {
    CategoryBadge,
    LevelBadge,
    StatusBadge,
} from '@/components/inventory/badges';
import { BatteryBar, formatDate } from '@/components/inventory/battery';
import { batteryText } from '@/components/inventory/tracker-bits';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { ReplaceBatteryDialog } from '@/components/inventory/replace-battery-dialog';
import { Button } from '@/components/ui/button';
import { ItemTypeBadge } from '@/components/inventory/item-type';
import { RentalRow } from '@/components/inventory/rental-row';
import { MergeDialog } from '@/components/inventory/duplicates';
import type { SimilarItem } from '@/components/inventory/duplicates';
import { ActivityList } from '@/components/inventory/activity-list';
import type { ActivityEntry } from '@/components/inventory/activity-list';
import type { Item, Rental } from '@/types';

export default function ItemShow({
    item,
    locationPath,
    rentals = [],
    unitsOut = 0,
    possibleDuplicates = [],
    maintenance = [],
    history = [],
}: {
    item: Item;
    locationPath: string | null;
    rentals?: Rental[];
    unitsOut?: number;
    possibleDuplicates?: SimilarItem[];
    maintenance?: {
        id: number;
        title: string;
        next_due: string;
        status: 'overdue' | 'due' | 'soon' | 'ok';
    }[];
    history?: ActivityEntry[];
}) {
    // Up to 5 photos; older items may only have the single cover photo.
    const gallery = item.photos?.length
        ? item.photos
        : item.photo_url
          ? [{ id: 0, url: item.photo_url }]
          : [];
    const [shown, setShown] = useState(0);

    const url =
        typeof window !== 'undefined'
            ? `${window.location.origin}/items/${item.id}`
            : '';

    const adjust = (delta: number) =>
        router.post(
            `/items/${item.id}/adjust`,
            { delta },
            { preserveScroll: true },
        );

    const destroy = () => {
        if (
            confirm(
                `Delete “${item.name}”? This cannot be undone. To just hide it but keep its history, use Archive instead.`,
            )
        ) {
            router.delete(`/items/${item.id}`);
        }
    };

    const archived = !!item.archived_at;
    const toggleArchive = () => {
        if (archived) {
            router.post(
                `/items/${item.id}/unarchive`,
                {},
                { preserveScroll: true },
            );
        } else if (
            confirm(
                `Archive “${item.name}”? It disappears from lists, selling, renting and alerts; its history stays. Restore it any time under Settings → Archive.`,
            )
        ) {
            router.post(`/items/${item.id}/archive`);
        }
    };

    const details: [string, React.ReactNode][] = [
        [
            'Barcode',
            item.barcode || item.barcodes?.length ? (
                <span key="b" className="flex flex-col gap-1">
                    {item.barcode && (
                        <span className="font-mono break-all">
                            {item.barcode}
                        </span>
                    )}
                    {item.barcodes?.map((b) => (
                        <span
                            key={b.id}
                            className="flex items-center gap-1.5 font-mono text-sm break-all text-muted-foreground"
                        >
                            {b.code}
                            <button
                                type="button"
                                aria-label={`Remove barcode ${b.code}`}
                                className="rounded p-0.5 hover:bg-accent"
                                onClick={() =>
                                    confirm(
                                        `Remove the extra barcode ${b.code}? Scanning it won’t find this item any more.`,
                                    ) &&
                                    router.delete(
                                        `/items/${item.id}/barcodes/${b.id}`,
                                        { preserveScroll: true },
                                    )
                                }
                            >
                                <X className="size-3.5" />
                            </button>
                        </span>
                    ))}
                </span>
            ) : (
                '—'
            ),
        ],
        ['Brand', item.brand ?? '—'],
        ['Model', item.model_number ?? '—'],
        ['SKU', item.sku ?? '—'],
        ['Category', <CategoryBadge key="c" category={item.category} />],
        ['Location', locationPath ?? '—'],
        ['Serial number', item.serial_number ?? '—'],
        ['Purchase date', formatDate(item.purchase_date)],
        [
            'Warranty until',
            item.warranty_until
                ? `${formatDate(item.warranty_until)}${item.warranty_until < new Date().toISOString().slice(0, 10) ? ' (ended)' : ''}`
                : '—',
        ],
        [
            'Purchase price',
            item.purchase_price ? Number(item.purchase_price).toFixed(2) : '—',
        ],
        ['Low stock alert at', item.min_quantity ?? 'Off'],
    ];

    return (
        <>
            <Head title={item.name} />
            <PageShell>
                <PageHeader
                    title={item.name}
                    description={
                        <span className="flex flex-wrap items-center gap-1.5">
                            <ItemTypeBadge type={item.type} />
                            <StatusBadge status={item.status} />
                        </span>
                    }
                    actions={
                        <>
                            {item.type === 'rentable' && (
                                <Button asChild>
                                    <Link
                                        href={`/rentals/create?item=${item.id}`}
                                    >
                                        <CalendarClock /> Rent out
                                    </Link>
                                </Button>
                            )}
                            {item.type === 'sellable' && (
                                <Button asChild disabled={item.quantity <= 0}>
                                    <Link
                                        href={`/sales/create?item=${item.id}`}
                                    >
                                        <ShoppingCart /> Sell
                                    </Link>
                                </Button>
                            )}
                            <Button
                                variant="outline"
                                onClick={() => window.print()}
                            >
                                <Printer /> Print label
                            </Button>
                            <Button variant="outline" asChild>
                                <Link href={`/items/${item.id}/edit`}>
                                    <Pencil /> Edit
                                </Link>
                            </Button>
                            <MergeDialog
                                itemId={item.id}
                                itemName={item.name}
                                suggestions={possibleDuplicates}
                            />

                            {possibleDuplicates.length > 0 && (
                                <div className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">
                                    <Copy className="size-4 shrink-0" />
                                    <p className="min-w-0 flex-1">
                                        Possible duplicate:{' '}
                                        {possibleDuplicates.map((d, n) => (
                                            <span key={d.id}>
                                                {n > 0 && ', '}
                                                <Link
                                                    href={`/items/${d.id}`}
                                                    className="font-medium underline"
                                                >
                                                    {d.name} (#{d.id}, qty{' '}
                                                    {d.quantity})
                                                </Link>
                                            </span>
                                        ))}
                                        . Use <b>Merge duplicate</b> to combine
                                        them.
                                    </p>
                                </div>
                            )}
                            <Button variant="outline" onClick={toggleArchive}>
                                {archived ? <ArchiveRestore /> : <Archive />}{' '}
                                {archived ? 'Restore' : 'Archive'}
                            </Button>
                            <Button
                                variant="ghost"
                                size="icon"
                                onClick={destroy}
                                aria-label="Delete item"
                            >
                                <Trash2 />
                            </Button>
                        </>
                    }
                />

                {archived && (
                    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">
                        <Archive className="size-4 shrink-0" />
                        <p className="min-w-0 flex-1">
                            Archived — hidden from lists, selling, renting and
                            alerts.
                        </p>
                        <Button
                            size="sm"
                            variant="secondary"
                            onClick={toggleArchive}
                        >
                            <ArchiveRestore /> Restore
                        </Button>
                    </div>
                )}

                <div className="grid gap-6 lg:grid-cols-3">
                    <div className="space-y-6 lg:col-span-2">
                        <Panel title="Stock">
                            <div className="flex flex-wrap items-center justify-between gap-4 p-4">
                                <div>
                                    <p className="text-4xl font-semibold tabular-nums">
                                        {item.quantity}
                                    </p>
                                    <p className="text-sm text-muted-foreground">
                                        {item.is_low_stock ? (
                                            <span className="font-medium text-amber-700 dark:text-amber-400">
                                                Low stock — at or below{' '}
                                                {item.min_quantity}
                                            </span>
                                        ) : (
                                            'units in stock'
                                        )}
                                    </p>
                                    {unitsOut > 0 && (
                                        <p className="mt-1 text-sm font-medium text-blue-700 dark:text-blue-400">
                                            {unitsOut} out on rental ·{' '}
                                            {Math.max(
                                                0,
                                                item.quantity - unitsOut,
                                            )}{' '}
                                            on the shelf
                                        </p>
                                    )}
                                </div>
                                <div className="flex gap-2">
                                    <Button
                                        variant="outline"
                                        size="icon"
                                        onClick={() => adjust(-1)}
                                        aria-label="Remove one"
                                        disabled={item.quantity === 0}
                                    >
                                        <Minus />
                                    </Button>
                                    <Button
                                        variant="outline"
                                        size="icon"
                                        onClick={() => adjust(1)}
                                        aria-label="Add one"
                                    >
                                        <Plus />
                                    </Button>
                                </div>
                            </div>
                        </Panel>

                        <Panel title="Details">
                            <dl className="divide-y">
                                {details.map(([k, v]) => (
                                    <div
                                        key={k}
                                        className="grid grid-cols-3 gap-4 px-4 py-2.5 text-sm"
                                    >
                                        <dt className="text-muted-foreground">
                                            {k}
                                        </dt>
                                        <dd className="col-span-2">{v}</dd>
                                    </div>
                                ))}
                            </dl>
                            {item.notes && (
                                <p className="border-t px-4 py-3 text-sm whitespace-pre-line">
                                    {item.notes}
                                </p>
                            )}
                        </Panel>

                        {(item.type === 'rentable' || rentals.length > 0) && (
                            <Panel
                                title="Rentals"
                                action={
                                    item.type === 'rentable' && (
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            asChild
                                        >
                                            <Link
                                                href={`/rentals/create?item=${item.id}`}
                                            >
                                                <Plus /> Rent out
                                            </Link>
                                        </Button>
                                    )
                                }
                            >
                                {rentals.length > 0 ? (
                                    <ul className="divide-y">
                                        {rentals.map((r) => (
                                            <RentalRow
                                                key={r.id}
                                                rental={{
                                                    ...r,
                                                    item: {
                                                        id: item.id,
                                                        name: item.name,
                                                        sku: item.sku,
                                                    },
                                                }}
                                                compact
                                            />
                                        ))}
                                    </ul>
                                ) : (
                                    <div className="flex items-center gap-3 px-4 py-6 text-sm text-muted-foreground">
                                        <CalendarClock className="size-4" />{' '}
                                        Never rented out.
                                    </div>
                                )}
                            </Panel>
                        )}

                        <Panel
                            title="Trackers"
                            action={
                                <Button size="sm" variant="outline" asChild>
                                    <Link
                                        href={`/trackers/create?item=${item.id}`}
                                    >
                                        <Plus /> Attach tracker
                                    </Link>
                                </Button>
                            }
                        >
                            {item.trackers && item.trackers.length > 0 ? (
                                <ul className="divide-y">
                                    {item.trackers.map((t) => (
                                        <li
                                            key={t.id}
                                            className="flex flex-wrap items-center gap-4 px-4 py-3"
                                        >
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center gap-2">
                                                    <Link
                                                        href={`/trackers/${t.id}`}
                                                        className="font-medium hover:underline"
                                                    >
                                                        {t.label}
                                                    </Link>
                                                    <LevelBadge
                                                        level={t.battery_level}
                                                    />
                                                </div>
                                                <p className="text-xs text-muted-foreground">
                                                    {t.model} · opened{' '}
                                                    {formatDate(
                                                        t.battery_opened_at,
                                                    )}
                                                </p>
                                            </div>
                                            <div className="w-36">
                                                <BatteryBar tracker={t} />
                                                <p className="mt-1 text-xs text-muted-foreground">
                                                    {batteryText(t)}
                                                </p>
                                            </div>
                                            <ReplaceBatteryDialog tracker={t} />
                                        </li>
                                    ))}
                                </ul>
                            ) : (
                                <div className="flex items-center gap-3 px-4 py-6 text-sm text-muted-foreground">
                                    <Radar className="size-4" /> No tracker
                                    attached.
                                </div>
                            )}
                        </Panel>
                    </div>

                    <div className="space-y-6">
                        <Panel>
                            <div className="flex aspect-square items-center justify-center bg-white">
                                {gallery[shown] ? (
                                    <img
                                        src={gallery[shown].url}
                                        alt={item.name}
                                        className="size-full object-contain"
                                    />
                                ) : (
                                    <ImageIcon className="size-10 text-muted-foreground" />
                                )}
                            </div>
                            {gallery.length > 1 && (
                                <div className="flex gap-2 overflow-x-auto border-t p-2">
                                    {gallery.map((ph, i) => (
                                        <button
                                            key={ph.id}
                                            type="button"
                                            onClick={() => setShown(i)}
                                            aria-label={`Photo ${i + 1}`}
                                            aria-pressed={i === shown}
                                            className={`size-14 shrink-0 overflow-hidden rounded-md border-2 bg-white ${i === shown ? 'border-primary' : 'border-transparent'}`}
                                        >
                                            <img
                                                src={ph.url}
                                                alt=""
                                                className="size-full object-contain"
                                            />
                                        </button>
                                    ))}
                                </div>
                            )}
                        </Panel>
                        <Panel title="Label">
                            <div
                                id="print-label"
                                className="flex flex-col items-center gap-2 p-4 text-center"
                            >
                                <div className="rounded-md bg-white p-2">
                                    <QRCodeSVG value={url} size={140} />
                                </div>
                                <p className="text-sm font-medium">
                                    {item.name}
                                </p>
                                {item.sku && (
                                    <p className="font-mono text-xs text-muted-foreground">
                                        {item.sku}
                                    </p>
                                )}
                            </div>
                            <div className="border-t p-2 text-center print:hidden">
                                <Link
                                    href={`/items/labels?ids=${item.id}`}
                                    className="text-sm text-primary underline-offset-2 hover:underline"
                                >
                                    Other sizes, or print several
                                </Link>
                            </div>
                        </Panel>
                        <Panel title="Maintenance" className="print:hidden">
                            <div className="space-y-2 p-4 text-sm">
                                {maintenance.length ? (
                                    <ul className="space-y-1">
                                        {maintenance.map((m) => (
                                            <li
                                                key={m.id}
                                                className="flex items-center justify-between gap-2"
                                            >
                                                <span className="min-w-0 truncate">
                                                    {m.title}
                                                </span>
                                                <span
                                                    className={
                                                        m.status === 'overdue'
                                                            ? 'shrink-0 text-xs font-medium text-red-600'
                                                            : m.status === 'due'
                                                              ? 'shrink-0 text-xs font-medium text-amber-600'
                                                              : 'shrink-0 text-xs text-muted-foreground'
                                                    }
                                                >
                                                    {m.status === 'overdue'
                                                        ? 'Late · '
                                                        : m.status === 'due'
                                                          ? 'Today · '
                                                          : ''}
                                                    {new Date(
                                                        `${m.next_due}T12:00:00`,
                                                    ).toLocaleDateString([], {
                                                        month: 'short',
                                                        day: 'numeric',
                                                    })}
                                                </span>
                                            </li>
                                        ))}
                                    </ul>
                                ) : (
                                    <p className="text-muted-foreground">
                                        No repeating checks for this item.
                                    </p>
                                )}
                                <Link
                                    href="/maintenance"
                                    className="inline-block text-primary underline-offset-2 hover:underline"
                                >
                                    {maintenance.length
                                        ? 'Open maintenance'
                                        : 'Add a check'}
                                </Link>
                            </div>
                        </Panel>
                        <Panel title="History" className="print:hidden">
                            <ActivityList
                                entries={history}
                                showSubject={false}
                                empty="No changes recorded yet."
                            />
                        </Panel>
                    </div>
                </div>
            </PageShell>
        </>
    );
}

ItemShow.layout = {
    breadcrumbs: [
        { title: 'Items', href: '/items' },
        { title: 'Item', href: '#' },
    ],
};
