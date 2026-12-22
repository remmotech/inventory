import { Head, Link, router, useForm } from '@inertiajs/react';
import { CalendarCheck, Loader2, PlayCircle, XCircle } from 'lucide-react';
import { useState } from 'react';
import { todayISO } from '@/components/inventory/battery';
import { CustomerPicker } from '@/components/inventory/customer-picker';
import type { CustomerChoice } from '@/components/inventory/customer-picker';
import { Field, NativeSelect, Textarea } from '@/components/inventory/fields';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import type { CustomerOption } from '@/types';

export type Reservation = {
    id: number;
    item_id: number;
    item?: { id: number; name: string } | null;
    quantity: number;
    customer_id: number | null;
    customer_name: string;
    customer_phone: string | null;
    customer_email: string | null;
    starts_on: string;
    ends_on: string;
    price: string | null;
    notes: string | null;
    rental_id: number | null;
    status: 'upcoming' | 'today' | 'missed' | 'started' | 'cancelled';
};

type Props = {
    reservation: Reservation | null;
    items: { id: number; name: string; sku: string | null; quantity: number }[];
    customers: CustomerOption[];
    presetItemId: number | null;
    presetDate: string | null;
};

function addDays(iso: string, days: number): string {
    const d = new Date(`${iso}T00:00:00`);
    d.setDate(d.getDate() + days);
    const pad = (n: number) => String(n).padStart(2, '0');

    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export default function ReservationForm({
    reservation,
    items,
    customers,
    presetItemId,
    presetDate,
}: Props) {
    const editing = reservation !== null;
    const locked =
        reservation?.status === 'started' ||
        reservation?.status === 'cancelled';
    const start =
        reservation?.starts_on ?? presetDate ?? addDays(todayISO(), 1);
    const preset = customers.find((c) => c.id === reservation?.customer_id);
    const [customer, setCustomer] = useState<CustomerChoice>({
        id: preset?.id ?? null,
        name: preset?.name ?? reservation?.customer_name ?? '',
    });
    const form = useForm({
        item_id: String(reservation?.item_id ?? presetItemId ?? ''),
        quantity: String(reservation?.quantity ?? 1),
        customer_id: reservation?.customer_id ?? (null as number | null),
        customer_name: reservation?.customer_name ?? '',
        customer_phone: reservation?.customer_phone ?? '',
        customer_email: reservation?.customer_email ?? '',
        starts_on: start,
        ends_on: reservation?.ends_on ?? addDays(start, 2),
        price: reservation?.price ?? '',
        notes: reservation?.notes ?? '',
        book_anyway: false,
    });
    const errors = form.errors as Record<string, string | undefined>;

    const submit = (e: React.FormEvent) => {
        e.preventDefault();
        form.transform((d) => ({
            ...d,
            customer_id: customer.id,
            customer_name: customer.name,
        }));

        if (editing) {
            form.put(`/reservations/${reservation.id}`, {
                preserveScroll: true,
            });
        } else {
            form.post('/reservations', { preserveScroll: true });
        }
    };

    return (
        <>
            <Head title={editing ? 'Reservation' : 'New reservation'} />
            <PageShell>
                <PageHeader
                    title={editing ? 'Reservation' : 'New reservation'}
                    description="Book an item for a customer for future dates. When they come, tap Start rental."
                    actions={
                        <Button variant="outline" asChild>
                            <Link href="/rentals/calendar">Calendar</Link>
                        </Button>
                    }
                />

                {reservation?.status === 'started' && (
                    <p className="mb-4 rounded-lg bg-muted p-3 text-sm">
                        This reservation was started.{' '}
                        <Link
                            href={`/rentals/${reservation.rental_id}/edit`}
                            className="font-medium underline"
                        >
                            Open the rental
                        </Link>
                    </p>
                )}
                {reservation?.status === 'cancelled' && (
                    <p className="mb-4 rounded-lg bg-muted p-3 text-sm">
                        This reservation was cancelled.
                    </p>
                )}

                <form onSubmit={submit} className="space-y-4">
                    <fieldset disabled={locked} className="space-y-4">
                        <Panel title="What and when">
                            <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
                                <Field
                                    label="Item"
                                    htmlFor="item_id"
                                    error={form.errors.item_id}
                                >
                                    <NativeSelect
                                        id="item_id"
                                        value={form.data.item_id}
                                        onChange={(e) =>
                                            form.setData(
                                                'item_id',
                                                e.target.value,
                                            )
                                        }
                                    >
                                        <option value="">
                                            Choose an item…
                                        </option>
                                        {items.map((i) => (
                                            <option key={i.id} value={i.id}>
                                                {i.name}
                                                {i.quantity > 1
                                                    ? ` (${i.quantity})`
                                                    : ''}
                                            </option>
                                        ))}
                                    </NativeSelect>
                                </Field>
                                <Field
                                    label="How many"
                                    htmlFor="quantity"
                                    error={form.errors.quantity}
                                >
                                    <Input
                                        id="quantity"
                                        type="number"
                                        min={1}
                                        inputMode="numeric"
                                        value={form.data.quantity}
                                        onChange={(e) =>
                                            form.setData(
                                                'quantity',
                                                e.target.value,
                                            )
                                        }
                                    />
                                </Field>
                            </div>
                            <div className="mt-4 grid gap-4 sm:grid-cols-2">
                                <Field
                                    label="From"
                                    htmlFor="starts_on"
                                    error={form.errors.starts_on}
                                >
                                    <Input
                                        id="starts_on"
                                        type="date"
                                        value={form.data.starts_on}
                                        onChange={(e) => {
                                            const v = e.target.value;
                                            form.setData((d) => ({
                                                ...d,
                                                starts_on: v,
                                                ends_on:
                                                    d.ends_on < v
                                                        ? v
                                                        : d.ends_on,
                                                book_anyway: false,
                                            }));
                                        }}
                                    />
                                </Field>
                                <Field
                                    label="Until (due back)"
                                    htmlFor="ends_on"
                                    error={form.errors.ends_on}
                                >
                                    <Input
                                        id="ends_on"
                                        type="date"
                                        min={form.data.starts_on}
                                        value={form.data.ends_on}
                                        onChange={(e) =>
                                            form.setData((d) => ({
                                                ...d,
                                                ends_on: e.target.value,
                                                book_anyway: false,
                                            }))
                                        }
                                    />
                                </Field>
                            </div>

                            {errors.clash && (
                                <div className="mt-4 space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
                                    <p>{errors.clash}</p>
                                    <label className="flex cursor-pointer items-center gap-2 font-medium">
                                        <Checkbox
                                            checked={form.data.book_anyway}
                                            onCheckedChange={(v) =>
                                                form.setData(
                                                    'book_anyway',
                                                    v === true,
                                                )
                                            }
                                        />
                                        Book it anyway
                                    </label>
                                </div>
                            )}
                        </Panel>

                        <Panel title="Customer">
                            <div className="space-y-4">
                                <CustomerPicker
                                    customers={customers}
                                    value={customer}
                                    error={form.errors.customer_name}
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
                                                    d.customer_phone ||
                                                    c.phone ||
                                                    '',
                                                customer_email:
                                                    d.customer_email ||
                                                    c.email ||
                                                    '',
                                            }));
                                        }
                                    }}
                                />
                                <div className="grid gap-4 sm:grid-cols-2">
                                    <Field
                                        label="Phone"
                                        htmlFor="customer_phone"
                                        error={form.errors.customer_phone}
                                    >
                                        <Input
                                            id="customer_phone"
                                            type="tel"
                                            value={form.data.customer_phone}
                                            onChange={(e) =>
                                                form.setData(
                                                    'customer_phone',
                                                    e.target.value,
                                                )
                                            }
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
                                            value={form.data.customer_email}
                                            onChange={(e) =>
                                                form.setData(
                                                    'customer_email',
                                                    e.target.value,
                                                )
                                            }
                                        />
                                    </Field>
                                </div>
                            </div>
                        </Panel>

                        <Panel title="Price and notes">
                            <div className="space-y-4">
                                <Field
                                    label="Price for the rental (optional)"
                                    htmlFor="price"
                                    error={form.errors.price}
                                >
                                    <Input
                                        id="price"
                                        type="number"
                                        min={0}
                                        step="0.01"
                                        inputMode="decimal"
                                        value={form.data.price}
                                        onChange={(e) =>
                                            form.setData(
                                                'price',
                                                e.target.value,
                                            )
                                        }
                                    />
                                </Field>
                                <Field
                                    label="Notes"
                                    htmlFor="notes"
                                    error={form.errors.notes}
                                >
                                    <Textarea
                                        id="notes"
                                        value={form.data.notes}
                                        onChange={(e) =>
                                            form.setData(
                                                'notes',
                                                e.target.value,
                                            )
                                        }
                                    />
                                </Field>
                            </div>
                        </Panel>
                    </fieldset>

                    {!locked && (
                        <div className="flex flex-wrap gap-2">
                            <Button type="submit" disabled={form.processing}>
                                {form.processing ? (
                                    <Loader2 className="animate-spin" />
                                ) : (
                                    <CalendarCheck />
                                )}
                                {editing ? 'Save' : 'Reserve'}
                            </Button>
                            {editing && (
                                <>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        onClick={() =>
                                            router.post(
                                                `/reservations/${reservation.id}/start`,
                                            )
                                        }
                                    >
                                        <PlayCircle /> Start rental now
                                    </Button>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        className="text-red-600"
                                        onClick={() =>
                                            confirm(
                                                'Cancel this reservation?',
                                            ) &&
                                            router.post(
                                                `/reservations/${reservation.id}/cancel`,
                                            )
                                        }
                                    >
                                        <XCircle /> Cancel reservation
                                    </Button>
                                </>
                            )}
                        </div>
                    )}
                    {(errors as Record<string, string>).reservation && (
                        <p className="text-sm text-destructive">
                            {(errors as Record<string, string>).reservation}
                        </p>
                    )}
                </form>
            </PageShell>
        </>
    );
}
