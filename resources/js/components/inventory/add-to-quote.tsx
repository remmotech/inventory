import { router } from '@inertiajs/react';
import { FilePlus2, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { CustomerPicker } from '@/components/inventory/customer-picker';
import type { CustomerChoice } from '@/components/inventory/customer-picker';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export type QuoteLineDraft = {
    kind: 'product' | 'labor' | 'other';
    description: string;
    quantity: number;
    unit_price: number;
    unit_invoice_price?: number | null;
    taxable?: boolean;
    calc?: Record<string, number | boolean> | null;
};

type Draft = {
    id: number;
    number: string;
    customer: string;
    title: string | null;
    total: number;
};

function xsrf() {
    return decodeURIComponent(
        document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]+)/)?.[1] ?? '',
    );
}

/** Calculator → "Add to quote": to an open draft, or a new quote for a customer. */
export function AddToQuote({
    line,
    className,
}: {
    line: QuoteLineDraft;
    className?: string;
}) {
    const [open, setOpen] = useState(false);
    const [drafts, setDrafts] = useState<Draft[] | null>(null);
    const [customers, setCustomers] = useState<
        Parameters<typeof CustomerPicker>[0]['customers']
    >([]);
    const [target, setTarget] = useState<number | 'new'>('new');
    const [customer, setCustomer] = useState<CustomerChoice>({
        id: null,
        name: '',
    });
    const [description, setDescription] = useState(line.description);
    const [qty, setQty] = useState(String(line.quantity));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!open) {
            return;
        }

        setDescription(line.description);
        setQty(String(line.quantity));
        setError(null);
        void fetch('/quotes/drafts', {
            headers: { Accept: 'application/json' },
            credentials: 'same-origin',
        })
            .then((r) => r.json())
            .then((d: { drafts: Draft[]; customers: typeof customers }) => {
                setDrafts(d.drafts);
                setCustomers(d.customers);
                setTarget(d.drafts[0]?.id ?? 'new');
            })
            .catch(() => setDrafts([]));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    const add = async () => {
        if (!description.trim()) {
            setError('Say what it is (it goes on the quote).');

            return;
        }

        if (target === 'new' && !customer.id && !customer.name.trim()) {
            setError('Pick the customer, or type a name.');

            return;
        }

        setBusy(true);
        setError(null);

        try {
            const res = await fetch('/quotes/from-calculator', {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    Accept: 'application/json',
                    'Content-Type': 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                    'X-XSRF-TOKEN': xsrf(),
                },
                body: JSON.stringify({
                    quote_id: target === 'new' ? null : target,
                    customer_id: target === 'new' ? customer.id : null,
                    customer_name:
                        target === 'new' && !customer.id ? customer.name : null,
                    line: {
                        ...line,
                        description: description.trim(),
                        quantity: Number(qty) || 1,
                    },
                }),
            });

            if (!res.ok) {
                throw new Error();
            }

            const d = (await res.json()) as { number: string; url: string };
            setOpen(false);
            toast.success(`Added to ${d.number}.`, {
                action: { label: 'Open', onClick: () => router.visit(d.url) },
            });
        } catch {
            setError('It didn’t save. Try again.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <>
            <Button
                type="button"
                variant="outline"
                className={cn('w-full', className)}
                onClick={() => setOpen(true)}
            >
                <FilePlus2 /> Add to quote
            </Button>
            <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Add to quote</DialogTitle>
                        <DialogDescription>
                            {line.quantity !== 1 ? `${line.quantity} × ` : ''}
                            {line.unit_price.toLocaleString(undefined, {
                                style: 'currency',
                                currency: 'USD',
                            })}
                            {line.kind === 'product'
                                ? ' each, tax included'
                                : ''}
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-3">
                        <Input
                            value={description}
                            onChange={(e) => setDescription(e.target.value)}
                            placeholder="What it is, e.g. Dell 24” monitor"
                            maxLength={500}
                            aria-label="Description"
                        />
                        {line.kind === 'product' && (
                            <label className="flex items-center gap-2 text-sm">
                                How many
                                <Input
                                    type="number"
                                    min={1}
                                    value={qty}
                                    onChange={(e) => setQty(e.target.value)}
                                    className="h-8 w-20 text-right"
                                />
                            </label>
                        )}
                        {drafts === null ? (
                            <p className="flex items-center gap-2 text-sm text-muted-foreground">
                                <Loader2 className="size-4 animate-spin" />{' '}
                                Loading quotes…
                            </p>
                        ) : (
                            <div className="space-y-1.5">
                                <p className="text-sm font-medium">
                                    Which quote
                                </p>
                                <ul className="max-h-48 divide-y overflow-y-auto rounded-md border text-sm">
                                    {drafts.map((d) => (
                                        <li key={d.id}>
                                            <label className="flex cursor-pointer items-center gap-2 px-3 py-2 hover:bg-muted/60">
                                                <input
                                                    type="radio"
                                                    name="quote"
                                                    className="accent-[#F07569]"
                                                    checked={target === d.id}
                                                    onChange={() =>
                                                        setTarget(d.id)
                                                    }
                                                />
                                                <span className="min-w-0 flex-1 truncate">
                                                    {d.number} · {d.customer}
                                                    {d.title
                                                        ? ` · ${d.title}`
                                                        : ''}
                                                </span>
                                                <span className="text-xs text-muted-foreground tabular-nums">
                                                    {d.total.toLocaleString(
                                                        undefined,
                                                        {
                                                            style: 'currency',
                                                            currency: 'USD',
                                                        },
                                                    )}
                                                </span>
                                            </label>
                                        </li>
                                    ))}
                                    <li>
                                        <label className="flex cursor-pointer items-center gap-2 px-3 py-2 font-medium hover:bg-muted/60">
                                            <input
                                                type="radio"
                                                name="quote"
                                                className="accent-[#F07569]"
                                                checked={target === 'new'}
                                                onChange={() =>
                                                    setTarget('new')
                                                }
                                            />
                                            A new quote
                                        </label>
                                    </li>
                                </ul>
                                {target === 'new' && (
                                    <CustomerPicker
                                        customers={customers}
                                        value={customer}
                                        onChange={setCustomer}
                                    />
                                )}
                            </div>
                        )}
                        {error && (
                            <p className="text-sm text-red-600">{error}</p>
                        )}
                    </div>
                    <DialogFooter>
                        <Button
                            variant="outline"
                            onClick={() => setOpen(false)}
                            disabled={busy}
                        >
                            Cancel
                        </Button>
                        <Button
                            onClick={() => void add()}
                            disabled={busy || drafts === null}
                        >
                            {busy ? (
                                <Loader2 className="animate-spin" />
                            ) : (
                                <FilePlus2 />
                            )}{' '}
                            Add
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}
