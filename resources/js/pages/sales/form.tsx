import { Head, Link, useForm } from '@inertiajs/react';
import { Loader2, Receipt } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
    AutotaskTarget,
    emptyTarget,
} from '@/components/inventory/autotask-target';
import type { TargetValue } from '@/components/inventory/autotask-target';
import { todayISO } from '@/components/inventory/battery';
import { money } from '@/components/inventory/customer-bits';
import { CustomerPicker } from '@/components/inventory/customer-picker';
import type { CustomerChoice } from '@/components/inventory/customer-picker';
import { Field, NativeSelect, Textarea } from '@/components/inventory/fields';
import { DraftNote } from '@/components/inventory/draft-note';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { ScanItemButton } from '@/components/inventory/scan-item-button';
import { salePrice } from '@/components/inventory/pricing';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { unitsInDrafts, useDraft, useDraftList } from '@/hooks/use-draft';
import { sendOrDraft } from '@/lib/drafts';
import { cn } from '@/lib/utils';
import type { CustomerOption } from '@/types';

type SellableItem = {
    id: number;
    name: string;
    sku: string | null;
    quantity: number;
    purchase_price: string | null;
    bought_tax_exempt: boolean;
    photo_url: string | null;
};

type Props = {
    items: SellableItem[];
    customers: CustomerOption[];
    presetItemId: number | null;
    presetCustomerId: number | null;
    /** From an accepted quote. */
    presetQuantity?: number | null;
    presetSellerPrice?: number | null;
    presetExempt?: boolean | null;
    defaults: { markup: number; tax: number };
    autotaskReady: boolean;
};

export default function SaleForm({
    items,
    customers,
    presetItemId,
    presetCustomerId,
    presetQuantity = null,
    presetSellerPrice = null,
    presetExempt = null,
    defaults,
    autotaskReady,
}: Props) {
    const preset = items.find((i) => i.id === presetItemId);
    const presetCustomer = customers.find((c) => c.id === presetCustomerId);
    const [customer, setCustomer] = useState<CustomerChoice>({
        id: presetCustomer?.id ?? null,
        name: presetCustomer?.name ?? '',
    });
    const [target, setTarget] = useState<TargetValue>(emptyTarget);
    const [scanNote, setScanNote] = useState<React.ReactNode | null>(null);

    const form = useForm({
        item_id: preset ? String(preset.id) : '',
        quantity: String(presetQuantity ?? 1),
        sold_at: todayISO(),
        seller_price:
            presetSellerPrice !== null
                ? String(presetSellerPrice)
                : (preset?.purchase_price ?? ''),
        bought_tax_exempt: presetExempt ?? preset?.bought_tax_exempt ?? true,
        markup_percent: String(defaults.markup),
        tax_percent: String(defaults.tax),
        notes: '',
    });

    // Opened from the Drafts list: fill the form again.
    const { userId, draftId, reopened } = useDraft((fields) => {
        form.setData(fields.data as typeof form.data);
        setCustomer(fields.customer as CustomerChoice);
        setTarget(fields.target as TargetValue);
    });

    const item = items.find((i) => String(i.id) === form.data.item_id);
    // Sales of this item already waiting in drafts on this device (not sent yet).
    const drafts = useDraftList(userId);
    const pending = item
        ? unitsInDrafts(drafts, 'sale', item.id, draftId)
        : { units: 0, titles: [] };
    const leftAfterDrafts = item ? item.quantity - pending.units : 0;
    const pickedCustomer = customer.id
        ? customers.find((c) => c.id === customer.id)
        : null;

    const result = useMemo(
        () =>
            salePrice(
                parseFloat(
                    String(form.data.seller_price).replace(/[^0-9.]/g, ''),
                ),
                form.data.bought_tax_exempt,
                parseFloat(form.data.markup_percent),
                parseFloat(form.data.tax_percent),
                parseInt(form.data.quantity, 10),
            ),
        [form.data],
    );

    const chooseItem = (id: string) => {
        const it = items.find((i) => String(i.id) === id);
        form.setData((d) => ({
            ...d,
            item_id: id,
            seller_price: it?.purchase_price ?? d.seller_price,
            bought_tax_exempt: it?.bought_tax_exempt ?? d.bought_tax_exempt,
        }));
    };

    const submit = (e: React.FormEvent) => {
        e.preventDefault();
        const d = form.data;
        const wanted = parseInt(d.quantity, 10) || 1;

        // Already selling this in a waiting draft, or more than will be left: ask first.
        if (
            item &&
            pending.units > 0 &&
            !confirm(
                `${item.name} is already in ${pending.titles.length === 1 ? 'a draft' : `${pending.titles.length} drafts`} not sent yet:\n• ${pending.titles.join('\n• ')}\n\n` +
                    (wanted > leftAfterDrafts
                        ? `Only ${Math.max(0, leftAfterDrafts)} will be left after ${pending.titles.length === 1 ? 'it' : 'them'}, and you’re selling ${wanted}. `
                        : '') +
                    'Sell it again anyway?',
            )
        ) {
            return;
        }

        const payload = {
            ...d,
            seller_price: String(d.seller_price).replace(/[^0-9.]/g, ''),
            customer_id: customer.id,
            customer_name: customer.id ? null : customer.name,
            ...target,
        };

        // No connection: kept as a draft on this device and sent when back online.
        sendOrDraft({
            form: form as never,
            url: '/sales',
            payload,
            kind: 'sale',
            title: `Sale: ${item?.name ?? 'item'} ×${d.quantity}${customer.name ? ` to ${customer.name}` : ''}`,
            userId,
            fields: { data: d, customer, target },
            draftId,
            onDrafted: () => {
                toast.success(
                    'No connection: the sale is saved as a draft and sends by itself when you’re back online.',
                );
                form.reset();
                setCustomer({ id: null, name: '' });
                setTarget(emptyTarget);
            },
        });
    };

    const errors = form.errors as Record<string, string>;

    return (
        <>
            <Head title="Sell" />
            <PageShell className="max-w-5xl pb-28 lg:pb-6">
                <PageHeader
                    title="Sell an item"
                    description="13% markup on your cost, with tax handled the way you bought it."
                />
                {reopened && <DraftNote errors={reopened.errors} />}

                <form onSubmit={submit} className="grid gap-6 lg:grid-cols-5">
                    <div className="space-y-6 lg:col-span-3">
                        <Panel title="Item">
                            <div className="grid grid-cols-3 gap-4 p-4">
                                <Field
                                    label="Item"
                                    htmlFor="item_id"
                                    error={errors.item_id}
                                    className="col-span-3"
                                    hint={
                                        scanNote ??
                                        (item
                                            ? pending.units > 0
                                                ? `${item.quantity} in stock, ${pending.units} already in your drafts: ${Math.max(0, leftAfterDrafts)} left`
                                                : `${item.quantity} in stock`
                                            : items.length === 0
                                              ? 'No items are marked Sellable yet — scan one to add it, or set Type = Sellable on an item.'
                                              : undefined)
                                    }
                                >
                                    <div className="flex gap-2">
                                        <NativeSelect
                                            id="item_id"
                                            value={form.data.item_id}
                                            onChange={(e) =>
                                                chooseItem(e.target.value)
                                            }
                                            className="h-11"
                                            required
                                        >
                                            <option value="">
                                                Choose an item…
                                            </option>
                                            {items.map((i) => (
                                                <option
                                                    key={i.id}
                                                    value={i.id}
                                                    disabled={i.quantity <= 0}
                                                >
                                                    {i.name}
                                                    {i.sku
                                                        ? ` (${i.sku})`
                                                        : ''}{' '}
                                                    —{' '}
                                                    {i.quantity <= 0
                                                        ? 'out of stock'
                                                        : `${i.quantity} in stock`}
                                                </option>
                                            ))}
                                        </NativeSelect>
                                        <ScanItemButton
                                            purpose="sale"
                                            choices={items.map((i) => ({
                                                id: i.id,
                                                name: i.name,
                                                available: i.quantity,
                                            }))}
                                            onPick={(id) =>
                                                chooseItem(String(id))
                                            }
                                            onMessage={setScanNote}
                                        />
                                    </div>
                                </Field>
                                <Field
                                    label="How many"
                                    htmlFor="quantity"
                                    error={errors.quantity}
                                >
                                    <Input
                                        id="quantity"
                                        type="number"
                                        inputMode="numeric"
                                        min={1}
                                        max={item?.quantity}
                                        value={form.data.quantity}
                                        onChange={(e) =>
                                            form.setData(
                                                'quantity',
                                                e.target.value,
                                            )
                                        }
                                        className="h-11"
                                        required
                                    />
                                </Field>
                                <Field
                                    label="Date"
                                    htmlFor="sold_at"
                                    error={errors.sold_at}
                                    className="col-span-2"
                                >
                                    <Input
                                        id="sold_at"
                                        type="date"
                                        value={form.data.sold_at}
                                        onChange={(e) =>
                                            form.setData(
                                                'sold_at',
                                                e.target.value,
                                            )
                                        }
                                        className="h-11"
                                        required
                                    />
                                </Field>
                            </div>
                        </Panel>

                        <Panel title="Price">
                            <div className="grid grid-cols-2 gap-4 p-4">
                                <Field
                                    label="Seller price (before tax), per unit"
                                    htmlFor="seller_price"
                                    error={errors.seller_price}
                                    className="col-span-2"
                                    hint="What you paid — paste it straight from the seller's site."
                                >
                                    <Input
                                        id="seller_price"
                                        inputMode="decimal"
                                        placeholder="$ 0.00"
                                        value={form.data.seller_price}
                                        onChange={(e) =>
                                            form.setData(
                                                'seller_price',
                                                e.target.value,
                                            )
                                        }
                                        className="h-12 text-lg font-semibold"
                                        required
                                    />
                                </Field>
                                <div className="col-span-2 grid grid-cols-2 gap-2">
                                    {[
                                        {
                                            v: true,
                                            title: 'Tax exempt',
                                            sub: 'I bought it tax-free',
                                        },
                                        {
                                            v: false,
                                            title: 'Tax charged',
                                            sub: 'The seller added tax',
                                        },
                                    ].map((o) => (
                                        <button
                                            key={o.title}
                                            type="button"
                                            onClick={() =>
                                                form.setData(
                                                    'bought_tax_exempt',
                                                    o.v,
                                                )
                                            }
                                            aria-pressed={
                                                form.data.bought_tax_exempt ===
                                                o.v
                                            }
                                            className={cn(
                                                'rounded-lg border-2 p-3 text-left transition',
                                                form.data.bought_tax_exempt ===
                                                    o.v
                                                    ? 'border-primary bg-primary/5'
                                                    : 'border-border hover:bg-accent',
                                            )}
                                        >
                                            <span className="block font-medium">
                                                {o.title}
                                            </span>
                                            <span className="text-xs text-muted-foreground">
                                                {o.sub}
                                            </span>
                                        </button>
                                    ))}
                                </div>
                                <Field
                                    label="Markup %"
                                    htmlFor="markup_percent"
                                    error={errors.markup_percent}
                                >
                                    <Input
                                        id="markup_percent"
                                        inputMode="decimal"
                                        value={form.data.markup_percent}
                                        onChange={(e) =>
                                            form.setData(
                                                'markup_percent',
                                                e.target.value,
                                            )
                                        }
                                        className="h-11"
                                    />
                                </Field>
                                <Field
                                    label="Sales tax %"
                                    htmlFor="tax_percent"
                                    error={errors.tax_percent}
                                >
                                    <Input
                                        id="tax_percent"
                                        inputMode="decimal"
                                        value={form.data.tax_percent}
                                        onChange={(e) =>
                                            form.setData(
                                                'tax_percent',
                                                e.target.value,
                                            )
                                        }
                                        className="h-11"
                                    />
                                </Field>
                            </div>
                        </Panel>

                        <Panel title="Customer">
                            <div className="space-y-4 p-4">
                                <Field
                                    label="Sold to"
                                    htmlFor="customer"
                                    error={
                                        errors.customer_id ??
                                        errors.customer_name
                                    }
                                    hint="Optional. Pick a customer to add the charge to their account."
                                >
                                    <CustomerPicker
                                        customers={customers}
                                        value={customer}
                                        onChange={(v) => {
                                            setCustomer(v);
                                            setTarget(emptyTarget);
                                        }}
                                    />
                                </Field>
                                {(customer.id || customer.name.trim()) && (
                                    <AutotaskTarget
                                        customerId={customer.id}
                                        isAutotask={
                                            pickedCustomer?.source ===
                                            'autotask'
                                        }
                                        autotaskReady={autotaskReady}
                                        value={target}
                                        onChange={setTarget}
                                        errors={errors}
                                    />
                                )}
                                <Field
                                    label="Notes"
                                    htmlFor="notes"
                                    error={errors.notes}
                                >
                                    <Textarea
                                        id="notes"
                                        className="min-h-16"
                                        value={form.data.notes}
                                        onChange={(e) =>
                                            form.setData(
                                                'notes',
                                                e.target.value,
                                            )
                                        }
                                        placeholder="Serial number, warranty, order number…"
                                    />
                                </Field>
                            </div>
                        </Panel>
                    </div>

                    <div className="lg:col-span-2">
                        <div className="space-y-4 lg:sticky lg:top-4">
                            <Panel>
                                {!result ? (
                                    <div className="flex flex-col items-center gap-2 px-6 py-12 text-center text-sm text-muted-foreground">
                                        <Receipt className="size-8" />
                                        Enter the seller price to see the
                                        breakdown.
                                    </div>
                                ) : (
                                    <div className="space-y-4 p-4">
                                        <div>
                                            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                                                Tell the customer
                                            </p>
                                            <p className="text-3xl font-bold tabular-nums">
                                                {money(result.totalCustomer)}
                                            </p>
                                            <p className="text-xs text-muted-foreground">
                                                tax included — the price you
                                                quote out loud
                                            </p>
                                        </div>
                                        <div
                                            className={cn(
                                                'rounded-lg px-3 py-2 text-sm',
                                                result.invoiceTaxable
                                                    ? 'bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-100'
                                                    : 'bg-blue-50 text-blue-900 dark:bg-blue-950 dark:text-blue-100',
                                            )}
                                        >
                                            {result.invoiceTaxable ? (
                                                <>
                                                    Make a <b>TAXABLE</b>{' '}
                                                    invoice. Enter{' '}
                                                    <b>
                                                        {money(
                                                            result.unitInvoice,
                                                        )}
                                                    </b>{' '}
                                                    each — the invoice adds the
                                                    tax on top.
                                                </>
                                            ) : (
                                                <>
                                                    Make a <b>NON-TAXABLE</b>{' '}
                                                    invoice. Enter{' '}
                                                    <b>
                                                        {money(
                                                            result.unitInvoice,
                                                        )}
                                                    </b>{' '}
                                                    each — the tax is already
                                                    inside.
                                                </>
                                            )}
                                        </div>
                                        <dl className="divide-y text-sm">
                                            {result.lines.map((l) => (
                                                <div
                                                    key={l.label}
                                                    className="flex items-start justify-between gap-3 py-2"
                                                >
                                                    <dt>
                                                        {l.label}
                                                        <span className="block text-xs text-muted-foreground">
                                                            {l.note}
                                                        </span>
                                                    </dt>
                                                    <dd className="tabular-nums">
                                                        {money(l.amount)}
                                                    </dd>
                                                </div>
                                            ))}
                                        </dl>
                                        <div className="flex items-center justify-between rounded-lg bg-muted px-3 py-2">
                                            <span className="text-sm font-medium">
                                                Put on the invoice
                                                {parseInt(
                                                    form.data.quantity,
                                                    10,
                                                ) > 1
                                                    ? ` (×${form.data.quantity})`
                                                    : ''}
                                            </span>
                                            <span className="text-lg font-semibold tabular-nums">
                                                {money(result.totalInvoice)}
                                            </span>
                                        </div>
                                        <p className="text-xs text-muted-foreground">
                                            Profit on this sale:{' '}
                                            {money(result.totalProfit)}
                                        </p>
                                    </div>
                                )}
                            </Panel>
                        </div>
                    </div>

                    <div className="fixed inset-x-0 bottom-0 z-20 flex gap-2 border-t bg-background/95 p-3 backdrop-blur md:static md:col-span-5 md:justify-end md:border-0 md:bg-transparent md:p-0">
                        <Button
                            variant="outline"
                            className="h-11 flex-1 md:flex-none"
                            asChild
                        >
                            <Link href="/sales">Cancel</Link>
                        </Button>
                        <Button
                            type="submit"
                            className="h-11 flex-[2] md:flex-none"
                            disabled={form.processing || !result}
                        >
                            {form.processing && (
                                <Loader2 className="animate-spin" />
                            )}
                            Sell
                            {result ? ` · ${money(result.totalCustomer)}` : ''}
                        </Button>
                    </div>
                </form>
            </PageShell>
        </>
    );
}

SaleForm.layout = {
    breadcrumbs: [
        { title: 'Sales', href: '/sales' },
        { title: 'Sell', href: '/sales/create' },
    ],
};
