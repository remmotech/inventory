import { Head, Link, router, useForm } from '@inertiajs/react';
import { CustomerPicker } from '@/components/inventory/customer-picker';
import type { CustomerChoice } from '@/components/inventory/customer-picker';
import { Bell, Loader2, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { formatDate, todayISO } from '@/components/inventory/battery';
import { Field, NativeSelect, Textarea } from '@/components/inventory/fields';
import { DraftNote } from '@/components/inventory/draft-note';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { RentalCondition } from '@/components/inventory/rental-condition';
import { ScanItemButton } from '@/components/inventory/scan-item-button';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { unitsInDrafts, useDraft, useDraftList } from '@/hooks/use-draft';
import { sendOrDraft } from '@/lib/drafts';
import type { CustomerOption, RentableItem, Rental } from '@/types';

type Props = {
    rental: Rental | null;
    items: RentableItem[];
    presetItemId: number | null;
    presetCustomerId?: number | null;
    customers?: CustomerOption[];
    warnDays: number;
};

function addDays(iso: string, days: number): string {
    const d = new Date(`${iso}T00:00:00`);
    d.setDate(d.getDate() + days);
    const pad = (n: number) => String(n).padStart(2, '0');

    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const DUE_PRESETS = [
    { label: 'Tomorrow', days: 1 },
    { label: '3 days', days: 3 },
    { label: '1 week', days: 7 },
    { label: '2 weeks', days: 14 },
    { label: '1 month', days: 30 },
];

export default function RentalForm({
    rental,
    items,
    presetItemId,
    presetCustomerId = null,
    customers = [],
    warnDays,
}: Props) {
    const editing = rental !== null;
    const [scanNote, setScanNote] = useState<React.ReactNode | null>(null);

    const start = rental?.rented_at ?? todayISO();
    const presetCustomer = customers.find(
        (c) => c.id === (rental?.customer_id ?? presetCustomerId),
    );
    const [customer, setCustomer] = useState<CustomerChoice>({
        id: presetCustomer?.id ?? null,
        name: presetCustomer?.name ?? rental?.customer_name ?? '',
    });

    const form = useForm({
        item_id: rental
            ? String(rental.item_id)
            : presetItemId
              ? String(presetItemId)
              : '',
        quantity: String(rental?.quantity ?? 1),
        customer_name: rental?.customer_name ?? '',
        customer_phone: rental?.customer_phone ?? presetCustomer?.phone ?? '',
        customer_email: rental?.customer_email ?? presetCustomer?.email ?? '',
        rented_at: start,
        due_at: rental?.due_at ?? addDays(start, 7),
        price: rental?.price ?? '',
        deposit: rental?.deposit ?? '',
        notes: rental?.notes ?? '',
        out_condition: rental?.out_condition ?? '',
    });

    // Opened from the Drafts list: fill the form again.
    const { userId, draftId, reopened } = useDraft((fields) => {
        form.setData(fields.data as typeof form.data);
        setCustomer(fields.customer as CustomerChoice);
    });

    const set =
        (key: keyof typeof form.data) =>
        (
            e: React.ChangeEvent<
                HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
            >,
        ) =>
            form.setData(key, e.target.value);

    const selected = items.find((i) => String(i.id) === form.data.item_id);
    // Units free to rent (this rental's own units count as free when editing it).
    const free = selected
        ? Math.max(
              0,
              selected.quantity -
                  selected.out +
                  (editing &&
                  rental.item_id === selected.id &&
                  !rental.returned_at
                      ? rental.quantity
                      : 0),
          )
        : null;

    // Rentals of this item already waiting in drafts on this device (not sent yet).
    const drafts = useDraftList(userId);
    const pending =
        selected && !editing
            ? unitsInDrafts(drafts, 'rental', selected.id, draftId)
            : { units: 0, titles: [] };
    const freeAfterDrafts = free !== null ? free - pending.units : null;

    const alertOn = useMemo(
        () => (form.data.due_at ? addDays(form.data.due_at, -warnDays) : null),
        [form.data.due_at, warnDays],
    );

    const submit = (e: React.FormEvent) => {
        e.preventDefault();
        if (editing) {
            // The condition is saved from its own panel on this page.
            form.transform(({ out_condition: _skip, ...d }) => ({
                ...d,
                customer_id: customer.id,
                customer_name: customer.name,
            }));
            form.put(`/rentals/${rental.id}`);

            return;
        }

        // New rental with no connection: kept as a draft, sent when back online.
        const d = form.data;
        const wanted = parseInt(d.quantity, 10) || 1;

        // Already renting this out in a waiting draft: ask first.
        if (
            selected &&
            pending.units > 0 &&
            !confirm(
                `${selected.name} is already in ${pending.titles.length === 1 ? 'a draft' : `${pending.titles.length} drafts`} not sent yet:\n• ${pending.titles.join('\n• ')}\n\n` +
                    (freeAfterDrafts !== null && wanted > freeAfterDrafts
                        ? `Only ${Math.max(0, freeAfterDrafts)} will be free after ${pending.titles.length === 1 ? 'it' : 'them'}, and you’re renting ${wanted}. `
                        : '') +
                    'Rent it out again anyway?',
            )
        ) {
            return;
        }

        sendOrDraft({
            form: form as never,
            url: '/rentals',
            payload: {
                ...d,
                customer_id: customer.id,
                customer_name: customer.name,
            },
            kind: 'rental',
            title: `Rental: ${selected?.name ?? 'item'}${Number(d.quantity) > 1 ? ` ×${d.quantity}` : ''}${customer.name ? ` to ${customer.name}` : ''}`,
            userId,
            fields: { data: d, customer },
            draftId,
            onDrafted: () => {
                toast.success(
                    'No connection: the rental is saved as a draft and sends by itself when you’re back online.',
                );
                form.reset();
                setCustomer({ id: null, name: '' });
            },
        });
    };

    const destroy = () => {
        if (
            rental &&
            confirm(
                'Delete this rental? Use “Mark returned” instead if the item came back.',
            )
        ) {
            router.delete(`/rentals/${rental.id}`, {
                onSuccess: () => router.visit('/rentals'),
            });
        }
    };

    return (
        <>
            <Head title={editing ? 'Edit rental' : 'New rental'} />
            <PageShell className="max-w-2xl pb-28 lg:pb-6">
                <PageHeader
                    title={editing ? 'Edit rental' : 'New rental'}
                    description={
                        editing
                            ? `${rental.item?.name ?? ''} · ${rental.customer_name}`
                            : 'What’s going out, to whom, and when it must be back.'
                    }
                    actions={
                        editing && (
                            <Button
                                variant="ghost"
                                size="icon"
                                onClick={destroy}
                                aria-label="Delete rental"
                            >
                                <Trash2 />
                                {reopened && (
                                    <DraftNote errors={reopened.errors} />
                                )}
                            </Button>
                        )
                    }
                />

                <form onSubmit={submit} className="space-y-6">
                    <Panel title="Item">
                        <div className="grid grid-cols-3 gap-4 p-4">
                            <Field
                                label="Item"
                                htmlFor="item_id"
                                error={form.errors.item_id}
                                className="col-span-3"
                                hint={
                                    scanNote ??
                                    (selected
                                        ? pending.units > 0
                                            ? `${free} of ${selected.quantity} available, ${pending.units} already in your drafts: ${Math.max(0, freeAfterDrafts ?? 0)} left`
                                            : `${free} of ${selected.quantity} available`
                                        : undefined)
                                }
                            >
                                <div className="flex gap-2">
                                    <NativeSelect
                                        id="item_id"
                                        value={form.data.item_id}
                                        onChange={set('item_id')}
                                        className="h-11"
                                        required
                                    >
                                        <option value="">
                                            Choose an item…
                                        </option>
                                        {items.map((i) => {
                                            const left = i.quantity - i.out;

                                            return (
                                                <option key={i.id} value={i.id}>
                                                    {i.name}
                                                    {i.sku ? ` (${i.sku})` : ''}
                                                    {left <= 0
                                                        ? ' — all out'
                                                        : i.quantity > 1
                                                          ? ` — ${left} free`
                                                          : ''}
                                                </option>
                                            );
                                        })}
                                    </NativeSelect>
                                    <ScanItemButton
                                        purpose="rental"
                                        choices={items.map((i) => ({
                                            id: i.id,
                                            name: i.name,
                                            available:
                                                i.quantity -
                                                i.out +
                                                (rental?.item_id === i.id
                                                    ? rental.quantity
                                                    : 0),
                                        }))}
                                        onPick={(id) =>
                                            form.setData('item_id', String(id))
                                        }
                                        onMessage={setScanNote}
                                    />
                                </div>
                            </Field>
                            <Field
                                label="How many"
                                htmlFor="quantity"
                                error={form.errors.quantity}
                            >
                                <Input
                                    id="quantity"
                                    type="number"
                                    inputMode="numeric"
                                    min={1}
                                    max={free ?? undefined}
                                    value={form.data.quantity}
                                    onChange={set('quantity')}
                                    required
                                    className="h-11"
                                />
                            </Field>
                        </div>
                    </Panel>

                    <Panel title="Customer">
                        <div className="grid gap-4 p-4 sm:grid-cols-2">
                            <Field
                                label="Name"
                                htmlFor="customer"
                                error={
                                    (form.errors as Record<string, string>)
                                        .customer_id ??
                                    form.errors.customer_name
                                }
                                className="sm:col-span-2"
                                hint="Pick a customer, or type a new name — it gets added to Customers."
                            >
                                <CustomerPicker
                                    customers={customers}
                                    value={customer}
                                    onChange={(v) => {
                                        setCustomer(v);
                                        const c = v.id
                                            ? customers.find(
                                                  (x) => x.id === v.id,
                                              )
                                            : null;

                                        if (c) {
                                            form.setData((d) => ({
                                                ...d,
                                                customer_phone:
                                                    c.phone ?? d.customer_phone,
                                                customer_email:
                                                    c.email ?? d.customer_email,
                                            }));
                                        }
                                    }}
                                />
                            </Field>
                            <Field
                                label="Phone"
                                htmlFor="customer_phone"
                                error={form.errors.customer_phone}
                            >
                                <Input
                                    id="customer_phone"
                                    type="tel"
                                    inputMode="tel"
                                    value={form.data.customer_phone}
                                    onChange={set('customer_phone')}
                                    className="h-11"
                                />
                            </Field>
                            <Field
                                label="Email"
                                htmlFor="customer_email"
                                error={form.errors.customer_email}
                            >
                                <Input
                                    id="customer_email"
                                    type="email"
                                    inputMode="email"
                                    value={form.data.customer_email}
                                    onChange={set('customer_email')}
                                    className="h-11"
                                />
                            </Field>
                        </div>
                    </Panel>

                    <Panel title="Dates">
                        <div className="grid grid-cols-2 gap-4 p-4">
                            <Field
                                label="Rented out on"
                                htmlFor="rented_at"
                                error={form.errors.rented_at}
                            >
                                <Input
                                    id="rented_at"
                                    type="date"
                                    value={form.data.rented_at}
                                    onChange={set('rented_at')}
                                    required
                                    className="h-11"
                                />
                            </Field>
                            <Field
                                label="Must be back by"
                                htmlFor="due_at"
                                error={form.errors.due_at}
                            >
                                <Input
                                    id="due_at"
                                    type="date"
                                    min={form.data.rented_at}
                                    value={form.data.due_at}
                                    onChange={set('due_at')}
                                    required
                                    className="h-11"
                                />
                            </Field>
                            <div className="col-span-2 flex flex-wrap gap-1.5">
                                {DUE_PRESETS.map((p) => {
                                    const value = addDays(
                                        form.data.rented_at || todayISO(),
                                        p.days,
                                    );

                                    return (
                                        <button
                                            key={p.days}
                                            type="button"
                                            onClick={() =>
                                                form.setData('due_at', value)
                                            }
                                            aria-pressed={
                                                form.data.due_at === value
                                            }
                                            className="rounded-full border px-3 py-1 text-xs hover:bg-accent aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                                        >
                                            {p.label}
                                        </button>
                                    );
                                })}
                            </div>
                            {form.data.due_at && (
                                <p className="col-span-2 flex items-start gap-2 rounded-lg bg-muted px-3 py-2 text-sm">
                                    <Bell className="mt-0.5 size-4 shrink-0" />
                                    <span>
                                        Alert on{' '}
                                        <strong>{formatDate(alertOn)}</strong>
                                        {warnDays > 0
                                            ? ` (${warnDays} day${warnDays === 1 ? '' : 's'} before)`
                                            : ''}
                                        , then every day after{' '}
                                        <strong>
                                            {formatDate(form.data.due_at)}
                                        </strong>{' '}
                                        until it’s marked returned.
                                    </span>
                                </p>
                            )}
                        </div>
                    </Panel>

                    <Panel title="Money & notes">
                        <div className="grid grid-cols-2 gap-4 p-4">
                            <Field
                                label="Price"
                                htmlFor="price"
                                error={form.errors.price}
                            >
                                <Input
                                    id="price"
                                    type="number"
                                    inputMode="decimal"
                                    step="0.01"
                                    min={0}
                                    value={form.data.price}
                                    onChange={set('price')}
                                    className="h-11"
                                />
                            </Field>
                            <Field
                                label="Deposit"
                                htmlFor="deposit"
                                error={form.errors.deposit}
                            >
                                <Input
                                    id="deposit"
                                    type="number"
                                    inputMode="decimal"
                                    step="0.01"
                                    min={0}
                                    value={form.data.deposit}
                                    onChange={set('deposit')}
                                    className="h-11"
                                />
                            </Field>
                            <Field
                                label="Notes"
                                htmlFor="notes"
                                error={form.errors.notes}
                                className="col-span-2"
                            >
                                <Textarea
                                    id="notes"
                                    value={form.data.notes}
                                    onChange={set('notes')}
                                    placeholder="Accessories included, anything to remember…"
                                />
                            </Field>
                            {!editing && (
                                <Field
                                    label="Condition going out"
                                    htmlFor="out_condition"
                                    error={
                                        (
                                            form.errors as Record<
                                                string,
                                                string | undefined
                                            >
                                        ).out_condition
                                    }
                                    hint="Photos can be added on the rental's page after."
                                    className="col-span-2"
                                >
                                    <Textarea
                                        id="out_condition"
                                        value={form.data.out_condition}
                                        onChange={set('out_condition')}
                                        placeholder="Like new / small scratch on the lid…"
                                        className="min-h-16"
                                    />
                                </Field>
                            )}
                        </div>
                    </Panel>

                    {editing && (
                        <Panel title="Condition">
                            <div className="p-4">
                                <RentalCondition rental={rental} />
                            </div>
                        </Panel>
                    )}

                    <div className="fixed inset-x-0 bottom-0 z-20 flex gap-2 border-t bg-background/95 p-3 backdrop-blur md:static md:justify-end md:border-0 md:bg-transparent md:p-0">
                        <Button
                            variant="outline"
                            className="h-11 flex-1 md:flex-none"
                            asChild
                        >
                            <Link href="/rentals">Cancel</Link>
                        </Button>
                        <Button
                            type="submit"
                            className="h-11 flex-[2] md:flex-none"
                            disabled={form.processing}
                        >
                            {form.processing && (
                                <Loader2 className="animate-spin" />
                            )}
                            {editing ? 'Save changes' : 'Rent out'}
                        </Button>
                    </div>
                </form>
            </PageShell>
        </>
    );
}

RentalForm.layout = {
    breadcrumbs: [
        { title: 'Rentals', href: '/rentals' },
        { title: 'Rental', href: '#' },
    ],
};
