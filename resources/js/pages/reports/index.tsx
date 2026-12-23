import { Head, Link, router } from '@inertiajs/react';
import { Download } from 'lucide-react';
import { useState } from 'react';
import { money } from '@/components/inventory/customer-bits';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

/** A report box: a Panel with room around what's inside. */
function Section({ children, ...rest }: React.ComponentProps<typeof Panel>) {
    return (
        <Panel {...rest}>
            <div className="p-4 sm:p-5">{children}</div>
        </Panel>
    );
}
import { cn } from '@/lib/utils';

type Money = {
    rentals_count: number;
    rental_income: number;
    rental_paid: number;
    rental_unpaid: number;
    sales_count: number;
    sales_total: number;
    sales_profit: number;
    charges_count: number;
    charges_total: number;
    income: number;
    owed_now: number;
};
type TopItem = {
    item_id: number | null;
    name: string;
    rentals: number;
    rental_income: number;
    sold: number;
    sales_income: number;
    total: number;
};
type Use = {
    item_id: number;
    name: string;
    units: number;
    rentals: number;
    days_out: number;
    percent: number;
    income: number;
};
type Unpaid = {
    rental_id: number;
    item: string;
    customer: string | null;
    due_at: string;
    days_late: number;
    returned: boolean;
    amount: number;
    bucket: string;
};
type Overdue = {
    rental_id: number;
    item: string;
    quantity: number;
    customer: string | null;
    phone: string | null;
    due_at: string;
    days_late: number;
};
type Group = { name: string; items: number; units: number; value: number };
type Props = {
    from: string;
    to: string;
    days: number;
    money: Money;
    topItems: TopItem[];
    utilization: Use[];
    aging: {
        buckets: Record<string, number>;
        unpaid: Unpaid[];
        overdue: Overdue[];
    };
    stock: {
        total: number;
        items: number;
        units: number;
        no_price: number;
        by_category: Group[];
        by_location: Group[];
        by_type: Group[];
    };
};

const BUCKETS: [string, string][] = [
    ['not_due', 'Not due yet'],
    ['1_30', '1–30 days late'],
    ['31_60', '31–60 days'],
    ['61_90', '61–90 days'],
    ['90_plus', 'Over 90 days'],
];

const iso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function presets(): { label: string; from: string; to: string }[] {
    const t = new Date();
    const y = t.getFullYear();
    const m = t.getMonth();
    const back = (days: number) => iso(new Date(y, m, t.getDate() - days + 1));

    return [
        { label: 'This month', from: iso(new Date(y, m, 1)), to: iso(t) },
        {
            label: 'Last month',
            from: iso(new Date(y, m - 1, 1)),
            to: iso(new Date(y, m, 0)),
        },
        { label: 'Last 30 days', from: back(30), to: iso(t) },
        { label: 'Last 90 days', from: back(90), to: iso(t) },
        { label: 'This year', from: iso(new Date(y, 0, 1)), to: iso(t) },
        {
            label: 'Last year',
            from: iso(new Date(y - 1, 0, 1)),
            to: iso(new Date(y - 1, 11, 31)),
        },
    ];
}

const niceDate = (d: string) =>
    new Date(`${d}T00:00:00`).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
    });

function Tile({
    label,
    value,
    sub,
    tone,
}: {
    label: string;
    value: string;
    sub?: string;
    tone?: 'warn';
}) {
    return (
        <div className="rounded-lg bg-muted/50 p-3 sm:p-4">
            <p className="text-xs font-medium text-muted-foreground sm:text-sm">
                {label}
            </p>
            <p
                className={cn(
                    'mt-0.5 text-xl font-semibold tabular-nums sm:text-2xl',
                    tone === 'warn' && 'text-amber-700 dark:text-amber-400',
                )}
            >
                {value}
            </p>
            {sub && (
                <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
                    {sub}
                </p>
            )}
        </div>
    );
}

/** A thin single-colour bar with its value beside it (never colour alone). */
function Meter({ percent, label }: { percent: number; label: string }) {
    return (
        <div className="flex items-center gap-2" title={label}>
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                <div
                    className="h-full rounded-full bg-[#F07569]"
                    style={{
                        width: `${Math.max(percent > 0 ? 2 : 0, Math.min(100, percent))}%`,
                    }}
                />
            </div>
            <span className="w-24 shrink-0 text-right text-xs tabular-nums">
                {label}
            </span>
        </div>
    );
}

function CsvButton({
    report,
    from,
    to,
}: {
    report: string;
    from: string;
    to: string;
}) {
    return (
        <Button variant="ghost" size="sm" asChild>
            <a
                href={`/reports/export/${report}?from=${from}&to=${to}`}
                aria-label="Download CSV"
            >
                <Download className="size-4" /> CSV
            </a>
        </Button>
    );
}

function Table({
    head,
    children,
    empty,
    phoneHides,
}: {
    head: string[];
    /** Column numbers (from 1) to leave out on phones so the table fits. */
    phoneHides?: number[];
    children: React.ReactNode;
    empty?: string | false;
}) {
    return (
        <div className="-mx-4 overflow-x-auto px-4 sm:-mx-5 sm:px-5">
            <table
                data-phone-hide={phoneHides?.join(' ')}
                className="w-full text-sm sm:min-w-[32rem] [&_td]:py-2.5 [&_th]:pb-2 [&_th]:font-medium"
            >
                <thead>
                    <tr className="border-b text-left text-xs text-muted-foreground">
                        {head.map((h, i) => (
                            <th
                                key={h}
                                className={cn(
                                    'py-2 pr-3 font-medium',
                                    i > 0 && 'text-right',
                                )}
                            >
                                {h}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody className="divide-y">{children}</tbody>
            </table>
            {empty && (
                <p className="py-4 text-center text-sm text-muted-foreground">
                    {empty}
                </p>
            )}
        </div>
    );
}

const td = 'py-2 pr-3 text-right tabular-nums';

export default function Reports(props: Props) {
    const {
        from,
        to,
        days,
        money: m,
        topItems,
        utilization,
        aging,
        stock,
    } = props;
    const [range, setRange] = useState({ from, to });
    const [stockBy, setStockBy] = useState<
        'by_category' | 'by_location' | 'by_type'
    >('by_category');
    const go = (r: { from: string; to: string }) => {
        setRange(r);
        router.get('/reports', r, {
            preserveScroll: true,
            preserveState: true,
        });
    };
    const maxBucket = Math.max(1, ...Object.values(aging.buckets));
    const owedTotal = Object.values(aging.buckets).reduce((a, b) => a + b, 0);

    return (
        <>
            <Head title="Reports" />
            <PageShell>
                <PageHeader
                    title="Reports"
                    description={`${niceDate(from)} – ${niceDate(to)} · ${days} day${days === 1 ? '' : 's'}`}
                />

                <div className="mb-4 space-y-2">
                    <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
                        {presets().map((p) => (
                            <button
                                key={p.label}
                                type="button"
                                onClick={() => go(p)}
                                className={cn(
                                    'shrink-0 rounded-full border px-3 py-1 text-sm',
                                    p.from === from && p.to === to
                                        ? 'border-[#F07569] bg-[#F07569] text-white'
                                        : 'hover:bg-muted',
                                )}
                            >
                                {p.label}
                            </button>
                        ))}
                    </div>
                    <form
                        className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:flex sm:flex-wrap"
                        onSubmit={(e) => {
                            e.preventDefault();
                            go(range);
                        }}
                    >
                        <Input
                            type="date"
                            value={range.from}
                            onChange={(e) =>
                                setRange({ ...range, from: e.target.value })
                            }
                            className="w-full sm:w-auto"
                            aria-label="From"
                        />
                        <span className="text-sm text-muted-foreground">
                            to
                        </span>
                        <Input
                            type="date"
                            value={range.to}
                            onChange={(e) =>
                                setRange({ ...range, to: e.target.value })
                            }
                            className="w-full sm:w-auto"
                            aria-label="To"
                        />
                        <Button
                            type="submit"
                            variant="outline"
                            className="col-span-3 sm:col-span-1"
                        >
                            Show these dates
                        </Button>
                    </form>
                </div>

                <div className="space-y-5 sm:space-y-6">
                    <Section
                        title="Money"
                        action={
                            <CsvButton report="money" from={from} to={to} />
                        }
                    >
                        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                            <Tile
                                label="Income"
                                value={money(m.income)}
                                sub="Rentals + sales"
                            />
                            <Tile
                                label="Rentals"
                                value={money(m.rental_income)}
                                sub={`${m.rentals_count} rental${m.rentals_count === 1 ? '' : 's'} · ${money(m.rental_unpaid)} not paid yet`}
                            />
                            <Tile
                                label="Sales"
                                value={money(m.sales_total)}
                                sub={`${m.sales_count} sale${m.sales_count === 1 ? '' : 's'} · ${money(m.sales_profit)} profit`}
                            />
                            <Tile
                                label="Charges"
                                value={money(m.charges_total)}
                                sub={`${m.charges_count} billed`}
                            />
                        </div>
                    </Section>

                    <Section
                        title="Top items"
                        action={
                            <CsvButton report="top-items" from={from} to={to} />
                        }
                    >
                        <Table
                            head={[
                                'Item',
                                'Rentals',
                                'Rental income',
                                'Sold',
                                'Sales',
                                'Total',
                            ]}
                            phoneHides={[3, 4, 5]}
                            empty={
                                !topItems.length &&
                                'No rentals or sales in these dates.'
                            }
                        >
                            {topItems.map((t, i) => (
                                <tr key={`${t.item_id}-${i}`}>
                                    <td className="py-2 pr-3">
                                        {t.item_id ? (
                                            <Link
                                                href={`/items/${t.item_id}`}
                                                className="hover:underline"
                                            >
                                                {t.name}
                                            </Link>
                                        ) : (
                                            t.name
                                        )}
                                    </td>
                                    <td className={td}>{t.rentals || '—'}</td>
                                    <td className={td}>
                                        {t.rentals
                                            ? money(t.rental_income)
                                            : '—'}
                                    </td>
                                    <td className={td}>{t.sold || '—'}</td>
                                    <td className={td}>
                                        {t.sold ? money(t.sales_income) : '—'}
                                    </td>
                                    <td className={cn(td, 'font-medium')}>
                                        {money(t.total)}
                                    </td>
                                </tr>
                            ))}
                        </Table>
                    </Section>

                    <Section
                        title="How much rental gear is used"
                        action={
                            <CsvButton
                                report="utilization"
                                from={from}
                                to={to}
                            />
                        }
                    >
                        <p className="mb-3 text-xs text-muted-foreground">
                            Days out in these dates, against days × units owned.
                            Low numbers are gear sitting on the shelf.
                        </p>
                        {utilization.length ? (
                            <ul className="divide-y">
                                {utilization.map((u) => (
                                    <li key={u.item_id} className="py-2">
                                        <div className="flex items-baseline justify-between gap-2 text-sm">
                                            <Link
                                                href={`/items/${u.item_id}`}
                                                className="min-w-0 truncate hover:underline"
                                            >
                                                {u.name}
                                                {u.units > 1 && (
                                                    <span className="text-muted-foreground">
                                                        {' '}
                                                        ×{u.units}
                                                    </span>
                                                )}
                                            </Link>
                                            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                                                {u.rentals} rental
                                                {u.rentals === 1
                                                    ? ''
                                                    : 's'} ·{' '}
                                                {u.days_out} day
                                                {u.days_out === 1
                                                    ? ''
                                                    : 's'}{' '}
                                                out
                                                {u.income > 0 &&
                                                    ` · ${money(u.income)}`}
                                            </span>
                                        </div>
                                        <Meter
                                            percent={u.percent}
                                            label={`${u.percent}% used`}
                                        />
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="text-sm text-muted-foreground">
                                No items are set as rentable.
                            </p>
                        )}
                    </Section>

                    <Section
                        title={`Owed for rentals · ${money(owedTotal)}`}
                        action={
                            <CsvButton report="unpaid" from={from} to={to} />
                        }
                    >
                        <p className="mb-3 text-xs text-muted-foreground">
                            Rentals not marked paid, as of today, by how long
                            past their due date.
                        </p>
                        <div className="mb-4 space-y-1.5">
                            {BUCKETS.map(([key, label]) => (
                                <div
                                    key={key}
                                    className="grid grid-cols-[7.5rem_1fr] items-center gap-2 text-sm"
                                >
                                    <span className="text-muted-foreground">
                                        {label}
                                    </span>
                                    <Meter
                                        percent={
                                            ((aging.buckets[key] ?? 0) /
                                                maxBucket) *
                                            100
                                        }
                                        label={money(aging.buckets[key] ?? 0)}
                                    />
                                </div>
                            ))}
                        </div>
                        {aging.unpaid.length > 0 && (
                            <Table
                                head={[
                                    'Rental',
                                    'Customer',
                                    'Due',
                                    'Days late',
                                    'Amount',
                                ]}
                                phoneHides={[2, 4]}
                            >
                                {aging.unpaid.map((u) => (
                                    <tr key={u.rental_id}>
                                        <td className="py-2 pr-3">
                                            <Link
                                                href={`/rentals/${u.rental_id}/edit`}
                                                className="hover:underline"
                                            >
                                                {u.item}
                                            </Link>
                                            {!u.returned && (
                                                <span className="ml-1 text-xs text-muted-foreground">
                                                    (still out)
                                                </span>
                                            )}
                                        </td>
                                        <td className="py-2 pr-3 text-right">
                                            {u.customer ?? '—'}
                                        </td>
                                        <td className={td}>
                                            {niceDate(u.due_at)}
                                        </td>
                                        <td
                                            className={cn(
                                                td,
                                                u.days_late > 30 &&
                                                    'font-medium text-red-600',
                                            )}
                                        >
                                            {u.days_late || '—'}
                                        </td>
                                        <td className={td}>
                                            {money(u.amount)}
                                        </td>
                                    </tr>
                                ))}
                            </Table>
                        )}
                    </Section>

                    <Section
                        title={`Overdue to come back · ${aging.overdue.length}`}
                        action={
                            aging.overdue.length > 0 && (
                                <CsvButton
                                    report="overdue"
                                    from={from}
                                    to={to}
                                />
                            )
                        }
                    >
                        {aging.overdue.length ? (
                            <Table
                                head={[
                                    'Item',
                                    'Customer',
                                    'Phone',
                                    'Due',
                                    'Days late',
                                ]}
                                phoneHides={[3]}
                            >
                                {aging.overdue.map((o) => (
                                    <tr key={o.rental_id}>
                                        <td className="py-2 pr-3">
                                            <Link
                                                href={`/rentals/${o.rental_id}/edit`}
                                                className="hover:underline"
                                            >
                                                {o.item}
                                                {o.quantity > 1 &&
                                                    ` ×${o.quantity}`}
                                            </Link>
                                        </td>
                                        <td className="py-2 pr-3 text-right">
                                            {o.customer ?? '—'}
                                        </td>
                                        <td className="py-2 pr-3 text-right">
                                            {o.phone ? (
                                                <a
                                                    href={`tel:${o.phone.replace(/[^\d+]/g, '')}`}
                                                    className="text-[#D45F54] hover:underline"
                                                >
                                                    {o.phone}
                                                </a>
                                            ) : (
                                                '—'
                                            )}
                                        </td>
                                        <td className={td}>
                                            {niceDate(o.due_at)}
                                        </td>
                                        <td
                                            className={cn(
                                                td,
                                                'font-medium text-red-600',
                                            )}
                                        >
                                            {o.days_late}
                                        </td>
                                    </tr>
                                ))}
                            </Table>
                        ) : (
                            <p className="text-sm text-muted-foreground">
                                Nothing is overdue.
                            </p>
                        )}
                    </Section>

                    <Section
                        title={`Stock value · ${money(stock.total)}`}
                        action={
                            <CsvButton report="stock" from={from} to={to} />
                        }
                    >
                        <p className="mb-3 text-xs text-muted-foreground">
                            Today: quantity × purchase price for {stock.items}{' '}
                            items ({stock.units} units).
                            {stock.no_price > 0 &&
                                ` ${stock.no_price} item${stock.no_price === 1 ? ' has' : 's have'} no purchase price, so ${stock.no_price === 1 ? "it isn't" : "they aren't"} counted.`}
                        </p>
                        <div className="mb-3 flex gap-2">
                            {(
                                [
                                    ['by_category', 'Category'],
                                    ['by_location', 'Location'],
                                    ['by_type', 'Type'],
                                ] as const
                            ).map(([k, label]) => (
                                <button
                                    key={k}
                                    type="button"
                                    onClick={() => setStockBy(k)}
                                    className={cn(
                                        'rounded-full border px-3 py-1 text-sm',
                                        stockBy === k
                                            ? 'border-[#F07569] bg-[#F07569] text-white'
                                            : 'hover:bg-muted',
                                    )}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>
                        <Table head={['Name', 'Items', 'Units', 'Value']}>
                            {stock[stockBy].map((g) => (
                                <tr key={g.name}>
                                    <td className="py-2 pr-3">{g.name}</td>
                                    <td className={td}>{g.items}</td>
                                    <td className={td}>{g.units}</td>
                                    <td className={cn(td, 'font-medium')}>
                                        {money(g.value)}
                                    </td>
                                </tr>
                            ))}
                        </Table>
                    </Section>
                </div>
            </PageShell>
        </>
    );
}
