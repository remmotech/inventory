import { Head, Link, router, useForm } from '@inertiajs/react';
import {
    Check,
    Copy,
    Plus,
    Printer,
    Receipt,
    Send,
    Trash2,
    X,
} from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { CustomerPicker } from '@/components/inventory/customer-picker';
import type { CustomerChoice } from '@/components/inventory/customer-picker';
import { Field, NativeSelect, Textarea } from '@/components/inventory/fields';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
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
import { QUOTE_STATUS, money } from './index';

type Line = {
    id: number;
    kind: 'product' | 'labor' | 'other';
    description: string;
    quantity: number;
    unit_price: number;
    unit_invoice_price: number | null;
    taxable: boolean;
    item_id: number | null;
    item: { id: number; name: string } | null;
    calc: {
        seller_price?: number;
        bought_tax_exempt?: boolean;
        markup?: number;
        tax?: number;
    } | null;
};
type Quote = {
    id: number;
    number: string;
    title: string | null;
    status: 'draft' | 'sent' | 'accepted' | 'declined';
    notes: string | null;
    customer_id: number | null;
    customer_name: string | null;
    customer: {
        id: number;
        name: string;
        email: string | null;
        phone: string | null;
    } | null;
    customer_label: string;
    total: number;
    valid_until: string | null;
    created_at: string;
    sent_at: string | null;
    decided_at: string | null;
    by: string | null;
    lines: Line[];
};

const KIND_LABEL = { product: 'Product', labor: 'Labor', other: 'Other' };

function asText(q: Quote) {
    const lines = q.lines
        .map(
            (l) =>
                `• ${l.description}${l.quantity !== 1 ? ` × ${l.quantity}` : ''} — ${money(l.quantity * l.unit_price)}`,
        )
        .join('\n');

    return [
        `Quote ${q.number}${q.title ? `: ${q.title}` : ''}`,
        `For ${q.customer_label}`,
        '',
        lines,
        '',
        `Total: ${money(q.total)}`,
        q.valid_until
            ? `Valid until ${new Date(`${q.valid_until}T12:00:00`).toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' })}`
            : '',
        q.notes ? `\n${q.notes}` : '',
    ]
        .filter((x) => x !== '')
        .join('\n');
}

export default function QuoteShow({
    quote,
    customers,
    items,
}: {
    quote: Quote;
    customers: Parameters<typeof CustomerPicker>[0]['customers'];
    items: { id: number; name: string }[];
}) {
    const [customer, setCustomer] = useState<CustomerChoice>({
        id: quote.customer_id,
        name: quote.customer?.name ?? quote.customer_name ?? '',
    });
    const head = useForm({
        title: quote.title ?? '',
        valid_until: quote.valid_until ?? '',
        notes: quote.notes ?? '',
    });
    const line = useForm({
        kind: 'other',
        description: '',
        quantity: '1',
        unit_price: '',
    });
    const [deleting, setDeleting] = useState(false);
    const patch = (data: Record<string, unknown>) =>
        router.patch(`/quotes/${quote.id}`, data as never, {
            preserveScroll: true,
        });
    const patchLine = (l: Line, data: Record<string, unknown>) =>
        router.patch(`/quotes/${quote.id}/lines/${l.id}`, data as never, {
            preserveScroll: true,
        });

    return (
        <>
            <Head title={`Quote ${quote.number}`} />
            <PageShell className="max-w-4xl print:max-w-none">
                <PageHeader
                    title={`${quote.number} · ${quote.customer_label}`}
                    description={quote.title ?? undefined}
                    actions={
                        <div className="flex flex-wrap gap-2 print:hidden">
                            <Button
                                variant="outline"
                                onClick={() =>
                                    void navigator.clipboard
                                        ?.writeText(asText(quote))
                                        .then(() =>
                                            toast.success(
                                                'Copied. Paste it into an email or WhatsApp.',
                                            ),
                                        )
                                }
                                title="Copy as text, for an email or WhatsApp"
                            >
                                <Copy /> Copy as text
                            </Button>
                            <Button
                                variant="outline"
                                onClick={() => window.print()}
                            >
                                <Printer /> Print
                            </Button>
                        </div>
                    }
                />

                <div className="flex flex-wrap items-center gap-2 print:hidden">
                    <span
                        className={cn(
                            'rounded-full px-2.5 py-1 text-xs font-medium',
                            QUOTE_STATUS[quote.status].cls,
                        )}
                    >
                        {QUOTE_STATUS[quote.status].label}
                    </span>
                    {quote.status === 'draft' && (
                        <Button
                            size="sm"
                            variant="outline"
                            onClick={() => patch({ status: 'sent' })}
                        >
                            <Send /> Mark sent
                        </Button>
                    )}
                    {(quote.status === 'draft' || quote.status === 'sent') && (
                        <>
                            <Button
                                size="sm"
                                onClick={() => patch({ status: 'accepted' })}
                            >
                                <Check /> Accepted
                            </Button>
                            <Button
                                size="sm"
                                variant="outline"
                                onClick={() => patch({ status: 'declined' })}
                            >
                                <X /> Declined
                            </Button>
                        </>
                    )}
                    {(quote.status === 'accepted' ||
                        quote.status === 'declined') && (
                        <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => patch({ status: 'draft' })}
                        >
                            Back to draft
                        </Button>
                    )}
                    <span className="ml-auto text-xs text-muted-foreground">
                        Made {new Date(quote.created_at).toLocaleDateString()}
                        {quote.by ? ` by ${quote.by}` : ''}
                    </span>
                </div>

                <Panel title="Lines">
                    <ul className="divide-y">
                        {quote.lines.map((l) => (
                            <li
                                key={l.id}
                                className="flex flex-wrap items-center gap-2 px-4 py-3"
                            >
                                <div className="min-w-0 flex-1 basis-56">
                                    <p className="text-sm font-medium">
                                        {l.description}
                                    </p>
                                    <p className="text-xs text-muted-foreground">
                                        {KIND_LABEL[l.kind]}
                                        {l.unit_invoice_price !== null &&
                                            ` · invoice ${money(l.unit_invoice_price)} ${l.taxable ? '(taxable)' : '(non-taxable)'}`}
                                        {l.item && ` · ${l.item.name}`}
                                    </p>
                                </div>
                                <Input
                                    type="number"
                                    min={0.01}
                                    step="any"
                                    defaultValue={l.quantity}
                                    onBlur={(e) =>
                                        Number(e.target.value) !== l.quantity &&
                                        patchLine(l, {
                                            quantity: Number(e.target.value),
                                        })
                                    }
                                    className="h-8 w-20 text-right print:hidden"
                                    aria-label="Quantity"
                                />
                                <Input
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    defaultValue={l.unit_price}
                                    onBlur={(e) =>
                                        Number(e.target.value) !==
                                            l.unit_price &&
                                        patchLine(l, {
                                            unit_price: Number(e.target.value),
                                        })
                                    }
                                    className="h-8 w-28 text-right print:hidden"
                                    aria-label="Price each"
                                />
                                <span className="hidden text-sm print:inline">
                                    {l.quantity} × {money(l.unit_price)}
                                </span>
                                <span className="w-24 text-right text-sm font-semibold tabular-nums">
                                    {money(l.quantity * l.unit_price)}
                                </span>
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    className="print:hidden"
                                    aria-label={`Remove ${l.description}`}
                                    onClick={() =>
                                        router.delete(
                                            `/quotes/${quote.id}/lines/${l.id}`,
                                            { preserveScroll: true },
                                        )
                                    }
                                >
                                    <Trash2 />
                                </Button>
                                {l.kind === 'product' && (
                                    <div className="flex w-full flex-wrap items-center gap-2 pl-0 print:hidden">
                                        <NativeSelect
                                            value={l.item_id ?? ''}
                                            onChange={(e) =>
                                                patchLine(l, {
                                                    item_id: e.target.value
                                                        ? Number(e.target.value)
                                                        : null,
                                                })
                                            }
                                            className="h-8 w-auto max-w-64 text-xs"
                                            aria-label="Inventory item"
                                        >
                                            <option value="">
                                                Link to an inventory item…
                                            </option>
                                            {items.map((i) => (
                                                <option key={i.id} value={i.id}>
                                                    {i.name}
                                                </option>
                                            ))}
                                        </NativeSelect>
                                        {quote.status === 'accepted' &&
                                            l.item_id && (
                                                <Button
                                                    size="sm"
                                                    variant="outline"
                                                    asChild
                                                >
                                                    <Link
                                                        href={`/sales/create?item=${l.item_id}${quote.customer_id ? `&customer=${quote.customer_id}` : ''}&qty=${Math.max(1, Math.round(l.quantity))}${l.calc?.seller_price !== undefined ? `&cost=${l.calc.seller_price}` : ''}${l.calc?.bought_tax_exempt !== undefined ? `&exempt=${l.calc.bought_tax_exempt ? 1 : 0}` : ''}`}
                                                    >
                                                        <Receipt /> Record sale
                                                    </Link>
                                                </Button>
                                            )}
                                    </div>
                                )}
                            </li>
                        ))}
                        {quote.lines.length === 0 && (
                            <li className="p-4 text-sm text-muted-foreground">
                                No lines yet. Add from the calculator (Add to
                                quote), or below.
                            </li>
                        )}
                        <li className="flex items-center justify-between px-4 py-3 text-base font-semibold">
                            <span>Total</span>
                            <span className="tabular-nums">
                                {money(quote.total)}
                            </span>
                        </li>
                    </ul>
                    <form
                        className="flex flex-wrap items-end gap-2 border-t p-4 print:hidden"
                        onSubmit={(e) => {
                            e.preventDefault();
                            line.transform((d) => ({
                                ...d,
                                quantity: Number(d.quantity),
                                unit_price: Number(d.unit_price),
                            }));
                            line.post(`/quotes/${quote.id}/lines`, {
                                preserveScroll: true,
                                onSuccess: () => line.reset(),
                            });
                        }}
                    >
                        <NativeSelect
                            value={line.data.kind}
                            onChange={(e) =>
                                line.setData('kind', e.target.value)
                            }
                            className="w-28"
                            aria-label="Kind"
                        >
                            <option value="product">Product</option>
                            <option value="labor">Labor</option>
                            <option value="other">Other</option>
                        </NativeSelect>
                        <Input
                            value={line.data.description}
                            onChange={(e) =>
                                line.setData('description', e.target.value)
                            }
                            placeholder="Description"
                            className="min-w-48 flex-1"
                            required
                            maxLength={500}
                        />
                        <Input
                            type="number"
                            min={0.01}
                            step="any"
                            value={line.data.quantity}
                            onChange={(e) =>
                                line.setData('quantity', e.target.value)
                            }
                            className="w-20 text-right"
                            aria-label="Quantity"
                            required
                        />
                        <Input
                            type="number"
                            min={0}
                            step="0.01"
                            value={line.data.unit_price}
                            onChange={(e) =>
                                line.setData('unit_price', e.target.value)
                            }
                            placeholder="Price each"
                            className="w-28 text-right"
                            required
                        />
                        <Button
                            type="submit"
                            variant="outline"
                            disabled={line.processing}
                        >
                            <Plus /> Add line
                        </Button>
                    </form>
                </Panel>

                <Panel title="Details" className="print:hidden">
                    <form
                        className="grid gap-3 p-4 sm:grid-cols-2"
                        onSubmit={(e) => {
                            e.preventDefault();
                            patch({
                                ...head.data,
                                valid_until: head.data.valid_until || null,
                                customer_id: customer.id,
                                customer_name: customer.id
                                    ? null
                                    : customer.name || null,
                            });
                        }}
                    >
                        <div className="sm:col-span-2">
                            <CustomerPicker
                                customers={customers}
                                value={customer}
                                onChange={setCustomer}
                            />
                        </div>
                        <Field label="What it’s for" htmlFor="q-title">
                            <Input
                                id="q-title"
                                value={head.data.title}
                                onChange={(e) =>
                                    head.setData('title', e.target.value)
                                }
                                maxLength={160}
                            />
                        </Field>
                        <Field label="Valid until" htmlFor="q-valid">
                            <Input
                                id="q-valid"
                                type="date"
                                value={head.data.valid_until}
                                onChange={(e) =>
                                    head.setData('valid_until', e.target.value)
                                }
                            />
                        </Field>
                        <Field
                            label="Notes (shown on the quote)"
                            htmlFor="q-notes"
                            className="sm:col-span-2"
                        >
                            <Textarea
                                id="q-notes"
                                value={head.data.notes}
                                onChange={(e) =>
                                    head.setData('notes', e.target.value)
                                }
                                maxLength={5000}
                            />
                        </Field>
                        <div className="flex justify-between sm:col-span-2">
                            <Button
                                type="button"
                                variant="ghost"
                                className="text-red-600"
                                onClick={() => setDeleting(true)}
                            >
                                <Trash2 /> Delete quote
                            </Button>
                            <Button type="submit">Save quote</Button>
                        </div>
                    </form>
                </Panel>

                {quote.notes && (
                    <p className="hidden text-sm whitespace-pre-line print:block">
                        {quote.notes}
                    </p>
                )}
            </PageShell>

            <Dialog open={deleting} onOpenChange={setDeleting}>
                <DialogContent className="sm:max-w-sm">
                    <DialogHeader>
                        <DialogTitle>Delete {quote.number}?</DialogTitle>
                        <DialogDescription>
                            The quote and its lines are removed.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button
                            variant="outline"
                            onClick={() => setDeleting(false)}
                        >
                            Keep it
                        </Button>
                        <Button
                            variant="destructive"
                            onClick={() => router.delete(`/quotes/${quote.id}`)}
                        >
                            <Trash2 /> Delete
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}

QuoteShow.layout = {
    breadcrumbs: [
        { title: 'Quotes', href: '/quotes' },
        { title: 'Quote', href: '#' },
    ],
};
