import { Head } from '@inertiajs/react';
import { CalendarClock, CheckCircle2, Mail, Phone } from 'lucide-react';
import AppLogoIcon from '@/components/app-logo-icon';
import { cn } from '@/lib/utils';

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

const d = (s: string) =>
    new Date(`${s}T12:00:00`).toLocaleDateString([], {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
    });
const money = (n: number) =>
    n.toLocaleString(undefined, { style: 'currency', currency: 'USD' });

/** The customer's own page (from the link staff sent): what they have, when it's due. */
export default function Portal({
    company,
    customer,
    out,
    unpaid,
    owed,
    recent,
}: {
    company: { name: string; phone: string | null; email: string | null };
    customer: { name: string };
    out: R[];
    unpaid: R[];
    owed: number;
    recent: R[];
}) {
    return (
        <>
            <Head title={`${customer.name} · ${company.name}`}>
                <meta name="robots" content="noindex, nofollow" />
            </Head>
            <div className="min-h-dvh bg-neutral-50 text-neutral-900">
                <div className="mx-auto max-w-xl px-4 py-8">
                    <div className="flex items-center gap-3">
                        <span className="flex size-10 items-center justify-center rounded-xl bg-[#F07569]">
                            <AppLogoIcon className="size-6 fill-current text-white" />
                        </span>
                        <div>
                            <p className="text-sm text-neutral-500">
                                {company.name}
                            </p>
                            <h1 className="text-xl font-semibold">
                                {customer.name}
                            </h1>
                        </div>
                    </div>

                    <section className="mt-8">
                        <h2 className="text-sm font-semibold tracking-wide text-neutral-500 uppercase">
                            What you have
                        </h2>
                        {out.length ? (
                            <ul className="mt-2 divide-y rounded-xl border bg-white">
                                {out.map((r) => (
                                    <li
                                        key={r.id}
                                        className="flex items-center gap-3 px-4 py-3"
                                    >
                                        <CalendarClock
                                            className={cn(
                                                'size-5 shrink-0',
                                                r.late
                                                    ? 'text-red-600'
                                                    : 'text-neutral-400',
                                            )}
                                        />
                                        <div className="min-w-0 flex-1">
                                            <p className="font-medium">
                                                {r.item}
                                            </p>
                                            <p className="text-xs text-neutral-500">
                                                Since {d(r.rented_at)}
                                            </p>
                                        </div>
                                        <span
                                            className={cn(
                                                'rounded-full px-2.5 py-1 text-xs font-medium',
                                                r.late
                                                    ? 'bg-red-100 text-red-700'
                                                    : 'bg-neutral-100 text-neutral-700',
                                            )}
                                        >
                                            {r.late ? 'Was due ' : 'Due '}
                                            {d(r.due_at)}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="mt-2 flex items-center gap-2 rounded-xl border bg-white px-4 py-3 text-sm text-neutral-600">
                                <CheckCircle2 className="size-4 text-emerald-600" />{' '}
                                Nothing out right now.
                            </p>
                        )}
                    </section>

                    {owed > 0 && (
                        <section className="mt-6">
                            <h2 className="text-sm font-semibold tracking-wide text-neutral-500 uppercase">
                                To pay
                            </h2>
                            <div className="mt-2 rounded-xl border bg-white">
                                <ul className="divide-y">
                                    {unpaid.map((r) => (
                                        <li
                                            key={r.id}
                                            className="flex justify-between px-4 py-2.5 text-sm"
                                        >
                                            <span>
                                                {r.item}{' '}
                                                <span className="text-neutral-500">
                                                    · {d(r.rented_at)}
                                                </span>
                                            </span>
                                            <span className="tabular-nums">
                                                {r.price !== null
                                                    ? money(r.price)
                                                    : ''}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                                <p className="flex justify-between border-t px-4 py-3 font-semibold">
                                    <span>Total</span>
                                    <span className="tabular-nums">
                                        {money(owed)}
                                    </span>
                                </p>
                            </div>
                        </section>
                    )}

                    {recent.length > 0 && (
                        <section className="mt-6">
                            <h2 className="text-sm font-semibold tracking-wide text-neutral-500 uppercase">
                                Returned lately
                            </h2>
                            <ul className="mt-2 divide-y rounded-xl border bg-white text-sm">
                                {recent.map((r) => (
                                    <li
                                        key={r.id}
                                        className="flex justify-between px-4 py-2.5"
                                    >
                                        <span>{r.item}</span>
                                        <span className="text-neutral-500">
                                            back{' '}
                                            {r.returned_at
                                                ? d(r.returned_at)
                                                : ''}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}

                    {(company.phone || company.email) && (
                        <section className="mt-8 rounded-xl bg-white p-4 text-sm shadow-sm">
                            <p className="font-medium">
                                Questions? Need more time?
                            </p>
                            <div className="mt-2 flex flex-wrap gap-3">
                                {company.phone && (
                                    <a
                                        href={`tel:${company.phone.replace(/[^\d+]/g, '')}`}
                                        className="flex items-center gap-1.5 text-[#D45F54]"
                                    >
                                        <Phone className="size-4" />{' '}
                                        {company.phone}
                                    </a>
                                )}
                                {company.email && (
                                    <a
                                        href={`mailto:${company.email}`}
                                        className="flex items-center gap-1.5 text-[#D45F54]"
                                    >
                                        <Mail className="size-4" />{' '}
                                        {company.email}
                                    </a>
                                )}
                            </div>
                        </section>
                    )}
                    <p className="mt-8 text-center text-xs text-neutral-400">
                        This page is just for you. Please don’t share the link.
                    </p>
                </div>
            </div>
        </>
    );
}
