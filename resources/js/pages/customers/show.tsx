import { Head, Link, router } from '@inertiajs/react';
import {
    CalendarClock,
    FileText,
    Mail,
    MapPin,
    Pencil,
    Phone,
    Plus,
    Receipt,
    ShoppingCart,
    Trash2,
    Undo2,
} from 'lucide-react';
import { formatDate } from '@/components/inventory/battery';
import {
    ChargeStatusBadge,
    money,
    RetryChargeButton,
    SourceBadge,
} from '@/components/inventory/customer-bits';
import {
    EmptyState,
    PageHeader,
    PageShell,
    Panel,
} from '@/components/inventory/page';
import { CustomerLink } from '@/components/inventory/customer-link';
import { RentalRow } from '@/components/inventory/rental-row';
import { Button } from '@/components/ui/button';
import type { Charge, Customer, Rental, Sale } from '@/types';

type Props = {
    customer: Customer;
    rentals: Rental[];
    sales: Sale[];
    charges: Charge[];
    autotaskReady: boolean;
    summary: {
        spent: number;
        owed: number;
        rentals: number;
        sales: number;
        since: string | null;
        last: string | null;
    };
    reservations: {
        id: number;
        item?: { name: string } | null;
        quantity: number;
        starts_on: string;
        ends_on: string;
    }[];
    canEmail: boolean;
    portal?: { link: string | null; seen_at: string | null };
};

export default function CustomerShow({
    customer: c,
    rentals,
    sales,
    charges,
    autotaskReady,
    summary,
    reservations,
    canEmail,
    portal,
}: Props) {
    const open = rentals.filter((r) => !r.returned_at);
    const past = rentals.filter((r) => r.returned_at);
    const failed = charges.filter((x) => x.status === 'failed');
    const unpaidTotal = charges.reduce(
        (sum, x) => sum + parseFloat(x.total || '0'),
        0,
    );
    const billedRentalIds = new Set(
        charges.map((x) => x.rental_id).filter(Boolean),
    );

    const removeCharge = (x: Charge) => {
        if (confirm(`Delete the charge “${x.name}”?`)) {
            router.delete(`/charges/${x.id}`, { preserveScroll: true });
        }
    };

    const undoSale = (s: Sale) => {
        if (
            confirm(
                `Undo this sale? ${s.quantity} × ${s.item_name} go back into stock.`,
            )
        ) {
            router.delete(`/sales/${s.id}`, { preserveScroll: true });
        }
    };

    return (
        <>
            <Head title={c.name} />
            <PageShell>
                <PageHeader
                    title={c.name}
                    description={
                        c.is_active ? undefined : 'Inactive in Autotask'
                    }
                    actions={
                        <div className="flex flex-wrap gap-2">
                            <Button variant="outline" asChild>
                                <Link href={`/customers/${c.id}/statement`}>
                                    <FileText /> Statement
                                </Link>
                            </Button>
                            <Button variant="outline" asChild>
                                <Link href={`/customers/${c.id}/edit`}>
                                    <Pencil />{' '}
                                    {c.source === 'autotask' ? 'Notes' : 'Edit'}
                                </Link>
                            </Button>
                        </div>
                    }
                />

                <div className="grid grid-cols-3 gap-2">
                    <Button className="h-12" asChild>
                        <Link href={`/sales/create?customer=${c.id}`}>
                            <ShoppingCart /> Sell
                        </Link>
                    </Button>
                    <Button className="h-12" variant="secondary" asChild>
                        <Link href={`/rentals/create?customer=${c.id}`}>
                            <CalendarClock /> Rent out
                        </Link>
                    </Button>
                    <Button className="h-12" variant="secondary" asChild>
                        <Link href={`/customers/${c.id}/charges/create`}>
                            <Plus /> Charge
                        </Link>
                    </Button>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {(
                        [
                            ['Spent with us', money(summary.spent)],
                            ['Owes now', money(summary.owed)],
                            ['Rentals', String(summary.rentals)],
                            ['Purchases', String(summary.sales)],
                        ] as const
                    ).map(([label, value]) => (
                        <div
                            key={label}
                            className="rounded-xl border bg-card p-3 shadow-xs"
                        >
                            <p className="text-xs text-muted-foreground">
                                {label}
                            </p>
                            <p
                                className={
                                    label === 'Owes now' && summary.owed > 0
                                        ? 'text-lg font-semibold text-amber-700 tabular-nums dark:text-amber-400'
                                        : 'text-lg font-semibold tabular-nums'
                                }
                            >
                                {value}
                            </p>
                        </div>
                    ))}
                </div>
                {(summary.since || summary.last) && (
                    <p className="-mt-3 text-xs text-muted-foreground">
                        {summary.since &&
                            `Customer since ${formatDate(summary.since)}`}
                        {summary.since && summary.last && ' · '}
                        {summary.last &&
                            `last activity ${formatDate(summary.last)}`}
                        {canEmail && ' · statements can be emailed'}
                    </p>
                )}

                {portal && (
                    <CustomerLink
                        customerId={c.id}
                        link={portal.link}
                        seenAt={portal.seen_at}
                    />
                )}

                {reservations.length > 0 && (
                    <Panel title={`Reserved (${reservations.length})`}>
                        <ul className="divide-y">
                            {reservations.map((r) => (
                                <li key={r.id}>
                                    <Link
                                        href={`/reservations/${r.id}/edit`}
                                        className="flex items-center justify-between gap-2 px-4 py-2.5 text-sm hover:bg-muted/50"
                                    >
                                        <span>
                                            {r.item?.name ?? 'Item'}
                                            {r.quantity > 1 &&
                                                ` ×${r.quantity}`}
                                        </span>
                                        <span className="text-xs text-muted-foreground">
                                            {formatDate(r.starts_on)} –{' '}
                                            {formatDate(r.ends_on)}
                                        </span>
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    </Panel>
                )}

                <Panel>
                    <div className="space-y-2 p-4 text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                            <SourceBadge source={c.source} />
                            {c.source === 'autotask' && c.autotask_id && (
                                <span className="text-xs text-muted-foreground">
                                    Company #{c.autotask_id}
                                </span>
                            )}
                            {c.source === 'autotask' && !autotaskReady && (
                                <span className="text-xs text-amber-700 dark:text-amber-400">
                                    Charges stay in this app until Autotask
                                    charges are set up.
                                </span>
                            )}
                        </div>
                        {c.phone && (
                            <a
                                href={`tel:${c.phone}`}
                                className="flex items-center gap-2 underline-offset-2 hover:underline"
                            >
                                <Phone className="size-4 text-muted-foreground" />{' '}
                                {c.phone}
                            </a>
                        )}
                        {c.email && (
                            <a
                                href={`mailto:${c.email}`}
                                className="flex items-center gap-2 underline-offset-2 hover:underline"
                            >
                                <Mail className="size-4 text-muted-foreground" />{' '}
                                {c.email}
                            </a>
                        )}
                        {c.address && (
                            <p className="flex items-center gap-2">
                                <MapPin className="size-4 text-muted-foreground" />{' '}
                                {c.address}
                            </p>
                        )}
                        {c.notes && (
                            <p className="rounded-md bg-muted px-3 py-2 whitespace-pre-line">
                                {c.notes}
                            </p>
                        )}
                    </div>
                </Panel>

                {failed.length > 0 && (
                    <div className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-100">
                        {failed.length} charge{failed.length === 1 ? '' : 's'}{' '}
                        couldn’t be sent to Autotask. They’re saved here — fix
                        the problem and tap Retry below.
                    </div>
                )}

                <Panel title={`Out now (${open.length})`}>
                    {open.length === 0 ? (
                        <p className="px-4 py-6 text-center text-sm text-muted-foreground">
                            Nothing rented out to this customer.
                        </p>
                    ) : (
                        <ul className="divide-y">
                            {open.map((r) => (
                                <RentalRow key={r.id} rental={r} />
                            ))}
                        </ul>
                    )}
                </Panel>

                <Panel
                    title={`Charges (${charges.length})`}
                    action={
                        charges.length ? (
                            <span className="text-sm text-muted-foreground tabular-nums">
                                Total {money(unpaidTotal)}
                            </span>
                        ) : undefined
                    }
                >
                    {charges.length === 0 ? (
                        <EmptyState
                            icon={Receipt}
                            title="No charges yet"
                            description="Selling an item to this customer adds a charge automatically."
                        />
                    ) : (
                        <ul className="divide-y">
                            {charges.map((x) => (
                                <li
                                    key={x.id}
                                    className="space-y-1.5 px-4 py-3"
                                >
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0">
                                            <p className="font-medium">
                                                {x.name}
                                            </p>
                                            <p className="text-xs text-muted-foreground">
                                                {formatDate(x.charged_at)} ·{' '}
                                                {+x.quantity} ×{' '}
                                                {money(x.unit_price)} ·{' '}
                                                {x.taxable
                                                    ? 'taxable'
                                                    : 'non-taxable'}
                                                {x.autotask_target ===
                                                    'ticket' &&
                                                    x.autotask_ticket_number &&
                                                    ` · ticket ${x.autotask_ticket_number}`}
                                                {x.autotask_target ===
                                                    'contract' &&
                                                    x.autotask_contract_id &&
                                                    ` · contract #${x.autotask_contract_id}`}
                                            </p>
                                        </div>
                                        <p className="shrink-0 font-semibold tabular-nums">
                                            {money(x.total)}
                                        </p>
                                    </div>
                                    {x.status === 'failed' &&
                                        x.autotask_error && (
                                            <p className="text-xs text-red-700 dark:text-red-400">
                                                {x.autotask_error}
                                            </p>
                                        )}
                                    <div className="flex flex-wrap items-center gap-2">
                                        <ChargeStatusBadge charge={x} />
                                        <RetryChargeButton charge={x} />
                                        {x.status !== 'posted' &&
                                            !x.sale_id && (
                                                <Button
                                                    size="sm"
                                                    variant="ghost"
                                                    className="ml-auto h-7 text-muted-foreground"
                                                    onClick={() =>
                                                        removeCharge(x)
                                                    }
                                                >
                                                    <Trash2 /> Delete
                                                </Button>
                                            )}
                                    </div>
                                </li>
                            ))}
                        </ul>
                    )}
                </Panel>

                <Panel title={`Sales (${sales.length})`}>
                    {sales.length === 0 ? (
                        <p className="px-4 py-6 text-center text-sm text-muted-foreground">
                            No sales yet.
                        </p>
                    ) : (
                        <ul className="divide-y">
                            {sales.map((s) => (
                                <li
                                    key={s.id}
                                    className="flex items-center gap-3 px-4 py-3"
                                >
                                    <div className="min-w-0 flex-1">
                                        <p className="truncate font-medium">
                                            {s.item_name}
                                            {s.quantity > 1 && (
                                                <span className="text-muted-foreground">
                                                    {' '}
                                                    ×{s.quantity}
                                                </span>
                                            )}
                                        </p>
                                        <p className="text-xs text-muted-foreground">
                                            {formatDate(s.sold_at)} · invoice{' '}
                                            {money(s.total_invoice)} (
                                            {s.invoice_taxable
                                                ? 'taxable'
                                                : 'non-taxable'}
                                            )
                                        </p>
                                    </div>
                                    <span className="font-semibold tabular-nums">
                                        {money(s.total_customer)}
                                    </span>
                                    {s.charge?.status !== 'posted' && (
                                        <Button
                                            size="icon"
                                            variant="ghost"
                                            aria-label="Undo sale"
                                            onClick={() => undoSale(s)}
                                        >
                                            <Undo2 />
                                        </Button>
                                    )}
                                </li>
                            ))}
                        </ul>
                    )}
                </Panel>

                {past.length > 0 && (
                    <Panel title="Past rentals">
                        <ul className="divide-y">
                            {past.map((r) => (
                                <li
                                    key={r.id}
                                    className="flex items-center gap-3 px-4 py-3 text-sm"
                                >
                                    <span className="min-w-0 flex-1 truncate">
                                        {r.item?.name ?? 'Deleted item'}
                                    </span>
                                    <span className="text-xs text-muted-foreground">
                                        {formatDate(r.rented_at)} →{' '}
                                        {formatDate(r.returned_at)}
                                    </span>
                                    {!billedRentalIds.has(r.id) && (
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            asChild
                                        >
                                            <Link
                                                href={`/customers/${c.id}/charges/create?rental=${r.id}`}
                                            >
                                                Bill
                                            </Link>
                                        </Button>
                                    )}
                                </li>
                            ))}
                        </ul>
                    </Panel>
                )}
            </PageShell>
        </>
    );
}

CustomerShow.layout = {
    breadcrumbs: [
        { title: 'Customers', href: '/customers' },
        { title: 'Customer', href: '#' },
    ],
};
