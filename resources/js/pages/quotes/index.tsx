import { Head, Link, router, useForm } from '@inertiajs/react';
import { FileText, Plus, Search } from 'lucide-react';
import { useState } from 'react';
import { CustomerPicker } from '@/components/inventory/customer-picker';
import type { CustomerChoice } from '@/components/inventory/customer-picker';
import { PageHeader, PageShell } from '@/components/inventory/page';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

type Row = {
    id: number;
    number: string;
    title: string | null;
    status: 'draft' | 'sent' | 'accepted' | 'declined';
    customer: string;
    total: number;
    lines: number;
    valid_until: string | null;
    created_at: string;
    by: string | null;
};

export const QUOTE_STATUS: Record<
    Row['status'],
    { label: string; cls: string }
> = {
    draft: { label: 'Draft', cls: 'bg-muted text-muted-foreground' },
    sent: {
        label: 'Sent',
        cls: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200',
    },
    accepted: {
        label: 'Accepted',
        cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200',
    },
    declined: {
        label: 'Declined',
        cls: 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-200',
    },
};

export const money = (n: number) =>
    n.toLocaleString(undefined, { style: 'currency', currency: 'USD' });

export default function QuotesIndex({
    quotes,
    filters,
    customers,
}: {
    quotes: Row[];
    filters: { status?: string; search?: string };
    customers: Parameters<typeof CustomerPicker>[0]['customers'];
}) {
    const [search, setSearch] = useState(filters.search ?? '');
    const [making, setMaking] = useState(false);
    const [customer, setCustomer] = useState<CustomerChoice>({
        id: null,
        name: '',
    });
    const form = useForm({ title: '' });
    const go = (f: Record<string, string | undefined>) =>
        router.get(
            '/quotes',
            { ...filters, ...f },
            { preserveState: true, replace: true },
        );

    return (
        <>
            <Head title="Quotes" />
            <PageShell className="max-w-4xl">
                <PageHeader
                    title="Quotes"
                    description="Prices for customers before they buy. Build them from the calculator (Add to quote) or here."
                    actions={
                        <Button onClick={() => setMaking(true)}>
                            <Plus /> New quote
                        </Button>
                    }
                />
                <div className="flex flex-wrap items-center gap-2">
                    <div className="flex rounded-lg border p-0.5 text-sm">
                        {['', 'draft', 'sent', 'accepted', 'declined'].map(
                            (s) => (
                                <button
                                    key={s || 'all'}
                                    type="button"
                                    onClick={() =>
                                        go({ status: s || undefined })
                                    }
                                    className={cn(
                                        'rounded-md px-3 py-1',
                                        (filters.status ?? '') === s
                                            ? 'bg-foreground text-background'
                                            : 'text-muted-foreground',
                                    )}
                                >
                                    {s
                                        ? QUOTE_STATUS[s as Row['status']].label
                                        : 'All'}
                                </button>
                            ),
                        )}
                    </div>
                    <form
                        className="relative min-w-48 flex-1"
                        onSubmit={(e) => {
                            e.preventDefault();
                            go({ search: search || undefined });
                        }}
                    >
                        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search number, customer…"
                            className="pl-9"
                        />
                    </form>
                </div>

                {quotes.length ? (
                    <ul className="divide-y rounded-xl border bg-card">
                        {quotes.map((q) => (
                            <li key={q.id}>
                                <Link
                                    href={`/quotes/${q.id}`}
                                    className="flex items-center gap-3 px-4 py-3 hover:bg-muted/50"
                                >
                                    <FileText className="size-5 shrink-0 text-muted-foreground" />
                                    <div className="min-w-0 flex-1">
                                        <p className="truncate text-sm font-medium">
                                            {q.customer}
                                            {q.title ? (
                                                <span className="font-normal text-muted-foreground">
                                                    {' '}
                                                    · {q.title}
                                                </span>
                                            ) : null}
                                        </p>
                                        <p className="text-xs text-muted-foreground">
                                            {q.number} · {q.lines}{' '}
                                            {q.lines === 1 ? 'line' : 'lines'} ·{' '}
                                            {new Date(
                                                q.created_at,
                                            ).toLocaleDateString([], {
                                                month: 'short',
                                                day: 'numeric',
                                            })}
                                            {q.by
                                                ? ` · ${q.by.split(' ')[0]}`
                                                : ''}
                                        </p>
                                    </div>
                                    <span
                                        className={cn(
                                            'rounded-full px-2 py-0.5 text-xs font-medium',
                                            QUOTE_STATUS[q.status].cls,
                                        )}
                                    >
                                        {QUOTE_STATUS[q.status].label}
                                    </span>
                                    <span className="w-24 text-right font-semibold tabular-nums">
                                        {money(q.total)}
                                    </span>
                                </Link>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <div className="rounded-xl border bg-card p-10 text-center text-sm text-muted-foreground">
                        <FileText className="mx-auto mb-2 size-8 opacity-40" />
                        No quotes
                        {filters.status
                            ? ` ${QUOTE_STATUS[filters.status as Row['status']].label.toLowerCase()}`
                            : ''}{' '}
                        yet.
                    </div>
                )}
            </PageShell>

            <Dialog open={making} onOpenChange={setMaking}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>New quote</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-3">
                        <CustomerPicker
                            customers={customers}
                            value={customer}
                            onChange={setCustomer}
                        />
                        <Input
                            value={form.data.title}
                            onChange={(e) =>
                                form.setData('title', e.target.value)
                            }
                            placeholder="What it’s for (optional), e.g. Office network upgrade"
                            maxLength={160}
                        />
                    </div>
                    <DialogFooter>
                        <Button
                            variant="outline"
                            onClick={() => setMaking(false)}
                        >
                            Cancel
                        </Button>
                        <Button
                            disabled={form.processing}
                            onClick={() =>
                                router.post('/quotes', {
                                    customer_id: customer.id,
                                    customer_name: customer.id
                                        ? null
                                        : customer.name || null,
                                    title: form.data.title || null,
                                })
                            }
                        >
                            <Plus /> Make quote
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}

QuotesIndex.layout = { breadcrumbs: [{ title: 'Quotes', href: '/quotes' }] };
