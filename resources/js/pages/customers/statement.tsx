import { Head, Link, router } from '@inertiajs/react';
import { ChevronLeft, ChevronRight, Mail, Printer } from 'lucide-react';
import { money } from '@/components/inventory/customer-bits';
import { Button } from '@/components/ui/button';

type R = {
    id: number;
    item: string;
    rented_at: string;
    due_at: string;
    returned_at: string | null;
    price: number | null;
    paid: boolean;
    late: boolean;
};
type Props = {
    customer: {
        id: number;
        name: string;
        email: string | null;
        phone: string | null;
        address: string | null;
    };
    from: string;
    to: string;
    owed: number;
    unpaid: R[];
    out: R[];
    rentals: R[];
    sales: { date: string; item: string; total: number }[];
    charges: { date: string; name: string; total: number }[];
    period_total: number;
};

const day = (d: string) =>
    new Date(`${d}T00:00:00`).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
    });

function Section({
    title,
    children,
}: {
    title: string;
    children: React.ReactNode;
}) {
    return (
        <section className="space-y-1.5">
            <h2 className="border-b pb-1 text-sm font-semibold tracking-wide uppercase">
                {title}
            </h2>
            {children}
        </section>
    );
}

function Rows({ rows }: { rows: [string, string, string][] }) {
    return (
        <table className="w-full text-sm">
            <tbody>
                {rows.map(([a, b, c], i) => (
                    <tr
                        key={i}
                        className="border-b border-dashed last:border-0"
                    >
                        <td className="py-1.5 pr-3 align-top whitespace-nowrap text-muted-foreground">
                            {a}
                        </td>
                        <td className="py-1.5 pr-3 align-top">{b}</td>
                        <td className="py-1.5 text-right align-top whitespace-nowrap tabular-nums">
                            {c}
                        </td>
                    </tr>
                ))}
            </tbody>
        </table>
    );
}

export default function Statement(p: Props) {
    const month = p.from.slice(0, 7);
    const shift = (by: number) => {
        const [y, m] = month.split('-').map(Number);
        const d = new Date(y, m - 1 + by, 1);

        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    };
    const go = (m: string) =>
        router.get(
            `/customers/${p.customer.id}/statement`,
            { month: m },
            { preserveScroll: true },
        );
    const title = new Date(`${p.from}T00:00:00`).toLocaleDateString(undefined, {
        month: 'long',
        year: 'numeric',
    });

    return (
        <>
            <Head title={`Statement: ${p.customer.name}`} />
            <div className="mx-auto w-full max-w-3xl space-y-4 p-4 md:p-6">
                <div className="flex flex-wrap items-center gap-2 print:hidden">
                    <Button variant="ghost" size="sm" asChild>
                        <Link href={`/customers/${p.customer.id}`}>
                            <ChevronLeft /> {p.customer.name}
                        </Link>
                    </Button>
                    <div className="ml-auto flex items-center gap-1">
                        <Button
                            variant="outline"
                            size="icon"
                            aria-label="Previous month"
                            onClick={() => go(shift(-1))}
                        >
                            <ChevronLeft />
                        </Button>
                        <span className="min-w-32 text-center text-sm font-medium">
                            {title}
                        </span>
                        <Button
                            variant="outline"
                            size="icon"
                            aria-label="Next month"
                            onClick={() => go(shift(1))}
                        >
                            <ChevronRight />
                        </Button>
                    </div>
                    <Button variant="outline" onClick={() => window.print()}>
                        <Printer /> Print / PDF
                    </Button>
                    {p.customer.email && (
                        <Button
                            onClick={() =>
                                confirm(
                                    `Email this statement to ${p.customer.email}?`,
                                ) &&
                                router.post(
                                    `/customers/${p.customer.id}/statement`,
                                    { month },
                                    { preserveScroll: true },
                                )
                            }
                        >
                            <Mail /> Email it
                        </Button>
                    )}
                </div>

                <article className="space-y-6 rounded-xl border bg-card p-6 shadow-xs print:border-0 print:p-0 print:shadow-none">
                    <header className="flex flex-wrap items-start justify-between gap-4">
                        <div>
                            <p className="text-xs tracking-wide text-muted-foreground uppercase">
                                Statement
                            </p>
                            <h1 className="text-xl font-semibold">
                                {p.customer.name}
                            </h1>
                            <p className="text-sm whitespace-pre-line text-muted-foreground">
                                {[
                                    p.customer.address,
                                    p.customer.phone,
                                    p.customer.email,
                                ]
                                    .filter(Boolean)
                                    .join('\n')}
                            </p>
                        </div>
                        <div className="text-right">
                            <p className="text-xs text-muted-foreground">
                                {day(p.from)} – {day(p.to)}
                            </p>
                            <p className="mt-2 text-xs text-muted-foreground">
                                Balance owed
                            </p>
                            <p className="text-2xl font-semibold tabular-nums">
                                {money(p.owed)}
                            </p>
                        </div>
                    </header>

                    {p.unpaid.length > 0 && (
                        <Section title="Not paid yet">
                            <Rows
                                rows={p.unpaid.map((r) => [
                                    `Due ${day(r.due_at)}`,
                                    r.item,
                                    money(r.price ?? 0),
                                ])}
                            />
                        </Section>
                    )}

                    {p.out.length > 0 && (
                        <Section title="Still out">
                            <Rows
                                rows={p.out.map((r) => [
                                    `Since ${day(r.rented_at)}`,
                                    r.item,
                                    `${r.late ? 'Overdue, was due' : 'Due'} ${day(r.due_at)}`,
                                ])}
                            />
                        </Section>
                    )}

                    <Section title={`Activity in ${title}`}>
                        {p.rentals.length +
                        p.sales.length +
                        p.charges.length ? (
                            <>
                                <Rows
                                    rows={[
                                        ...p.rentals.map((r) => ({
                                            date: r.rented_at,
                                            what: `Rental: ${r.item}`,
                                            amount: r.price
                                                ? money(r.price)
                                                : '—',
                                        })),
                                        ...p.sales.map((x) => ({
                                            date: x.date,
                                            what: x.item,
                                            amount: money(x.total),
                                        })),
                                        ...p.charges.map((x) => ({
                                            date: x.date,
                                            what: x.name,
                                            amount: money(x.total),
                                        })),
                                    ]
                                        .sort((a, b) =>
                                            a.date.localeCompare(b.date),
                                        )
                                        .map((x): [string, string, string] => [
                                            day(x.date),
                                            x.what,
                                            x.amount,
                                        ])}
                                />
                                <p className="pt-1 text-right text-sm font-semibold">
                                    Total {money(p.period_total)}
                                </p>
                            </>
                        ) : (
                            <p className="text-sm text-muted-foreground">
                                Nothing this month.
                            </p>
                        )}
                    </Section>
                </article>
            </div>
        </>
    );
}

Statement.layout = {
    breadcrumbs: [
        { title: 'Customers', href: '/customers' },
        { title: 'Statement', href: '#' },
    ],
};
