import { Head, Link, useForm } from '@inertiajs/react';
import { Loader2, Pencil, Printer } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useState } from 'react';
import { Pill } from '@/components/inventory/badges';
import { todayISO } from '@/components/inventory/battery';
import { CustomerPicker } from '@/components/inventory/customer-picker';
import type { CustomerChoice } from '@/components/inventory/customer-picker';
import { Field, Textarea } from '@/components/inventory/fields';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { Kit } from '@/pages/kits/index';
import type { CustomerOption } from '@/types';

type Props = {
    kit: Kit;
    labelUrl: string;
    customers: CustomerOption[];
    rentals: {
        id: number;
        quantity: number;
        customer_name: string;
        due_at: string;
        item?: { id: number; name: string } | null;
    }[];
};

function addDays(iso: string, days: number): string {
    const d = new Date(`${iso}T00:00:00`);
    d.setDate(d.getDate() + days);
    const pad = (n: number) => String(n).padStart(2, '0');

    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export default function KitShow({ kit, labelUrl, customers, rentals }: Props) {
    const [customer, setCustomer] = useState<CustomerChoice>({
        id: null,
        name: '',
    });
    const today = todayISO();
    const form = useForm({
        customer_phone: '',
        customer_email: '',
        rented_at: today,
        due_at: addDays(today, 7),
        price: '',
        deposit: '',
        notes: '',
        out_condition: '',
    });
    const errors = form.errors as Record<string, string | undefined>;

    return (
        <>
            <Head title={kit.name} />
            <PageShell>
                <PageHeader
                    title={kit.name}
                    description={`${kit.code} · ${kit.items.length} item${kit.items.length === 1 ? '' : 's'}`}
                    actions={
                        <div className="flex flex-wrap gap-2">
                            <Button variant="outline" asChild>
                                <Link href={`/kits/${kit.id}/edit`}>
                                    <Pencil /> Edit
                                </Link>
                            </Button>
                            <Button variant="outline" asChild>
                                <Link href={`/items/labels?kits=${kit.id}`}>
                                    <Printer /> Print label
                                </Link>
                            </Button>
                        </div>
                    }
                />

                <div className="grid gap-4 lg:grid-cols-[1fr_16rem]">
                    <Panel title="In this kit">
                        <ul className="divide-y px-4">
                            {kit.items.map((i) => (
                                <li
                                    key={i.id}
                                    className="flex items-center justify-between gap-2 py-2.5 text-sm"
                                >
                                    <Link
                                        href={`/items/${i.id}`}
                                        className="hover:underline"
                                    >
                                        {i.name}
                                        {i.quantity > 1 && ` ×${i.quantity}`}
                                    </Link>
                                    <span
                                        className={cn(
                                            'text-xs',
                                            i.free < i.quantity
                                                ? 'font-medium text-red-600'
                                                : 'text-muted-foreground',
                                        )}
                                    >
                                        {i.free} on the shelf
                                    </span>
                                </li>
                            ))}
                        </ul>
                        {kit.notes && (
                            <p className="border-t px-4 py-3 text-sm whitespace-pre-line text-muted-foreground">
                                {kit.notes}
                            </p>
                        )}
                    </Panel>
                    <Panel>
                        <div className="flex flex-col items-center gap-2 p-4 text-center">
                            <QRCodeSVG
                                value={labelUrl}
                                level="M"
                                className="size-32"
                            />
                            <p className="font-mono text-xs">{kit.code}</p>
                            <p className="text-xs text-muted-foreground">
                                Scan this to rent the kit out.
                            </p>
                        </div>
                    </Panel>
                </div>

                {rentals.length > 0 && (
                    <Panel title="Out now">
                        <ul className="divide-y px-4">
                            {rentals.map((r) => (
                                <li key={r.id} className="py-2.5 text-sm">
                                    <Link
                                        href={`/rentals/${r.id}/edit`}
                                        className="hover:underline"
                                    >
                                        {r.item?.name ?? 'Item'}
                                    </Link>{' '}
                                    <span className="text-muted-foreground">
                                        with {r.customer_name}, due{' '}
                                        {new Date(
                                            `${r.due_at}T00:00:00`,
                                        ).toLocaleDateString(undefined, {
                                            month: 'short',
                                            day: 'numeric',
                                        })}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </Panel>
                )}

                <Panel
                    title={
                        <span className="flex items-center gap-2">
                            Rent out the whole kit
                            {!kit.ready && (
                                <Pill color="amber">Not all here</Pill>
                            )}
                        </span>
                    }
                >
                    <form
                        className="space-y-4 p-4"
                        onSubmit={(e) => {
                            e.preventDefault();
                            form.transform((d) => ({
                                ...d,
                                customer_id: customer.id,
                                customer_name: customer.name,
                            }));
                            form.post(`/kits/${kit.id}/rent`);
                        }}
                    >
                        <CustomerPicker
                            customers={customers}
                            value={customer}
                            error={errors.customer_name}
                            onChange={(v) => {
                                setCustomer(v);
                                const c = v.id
                                    ? customers.find((x) => x.id === v.id)
                                    : null;

                                if (c) {
                                    form.setData((d) => ({
                                        ...d,
                                        customer_phone:
                                            d.customer_phone || c.phone || '',
                                        customer_email:
                                            d.customer_email || c.email || '',
                                    }));
                                }
                            }}
                        />
                        <div className="grid gap-4 sm:grid-cols-2">
                            <Field
                                label="Phone"
                                htmlFor="customer_phone"
                                error={errors.customer_phone}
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
                                error={errors.customer_email}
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
                            <Field
                                label="Out from"
                                htmlFor="rented_at"
                                error={errors.rented_at}
                            >
                                <Input
                                    id="rented_at"
                                    type="date"
                                    value={form.data.rented_at}
                                    onChange={(e) =>
                                        form.setData(
                                            'rented_at',
                                            e.target.value,
                                        )
                                    }
                                />
                            </Field>
                            <Field
                                label="Due back"
                                htmlFor="due_at"
                                error={errors.due_at}
                            >
                                <Input
                                    id="due_at"
                                    type="date"
                                    min={form.data.rented_at}
                                    value={form.data.due_at}
                                    onChange={(e) =>
                                        form.setData('due_at', e.target.value)
                                    }
                                />
                            </Field>
                            <Field
                                label="Price for the kit"
                                htmlFor="price"
                                error={errors.price}
                            >
                                <Input
                                    id="price"
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    inputMode="decimal"
                                    value={form.data.price}
                                    onChange={(e) =>
                                        form.setData('price', e.target.value)
                                    }
                                />
                            </Field>
                            <Field
                                label="Deposit"
                                htmlFor="deposit"
                                error={errors.deposit}
                            >
                                <Input
                                    id="deposit"
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    inputMode="decimal"
                                    value={form.data.deposit}
                                    onChange={(e) =>
                                        form.setData('deposit', e.target.value)
                                    }
                                />
                            </Field>
                        </div>
                        <Field
                            label="Condition going out"
                            htmlFor="out_condition"
                            error={errors.out_condition}
                        >
                            <Textarea
                                id="out_condition"
                                value={form.data.out_condition}
                                onChange={(e) =>
                                    form.setData(
                                        'out_condition',
                                        e.target.value,
                                    )
                                }
                                className="min-h-16"
                                placeholder="Everything in the bag, all working…"
                            />
                        </Field>
                        {errors.kit && (
                            <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">
                                {errors.kit}
                            </p>
                        )}
                        <Button
                            type="submit"
                            className="h-11 w-full sm:w-auto"
                            disabled={form.processing}
                        >
                            {form.processing && (
                                <Loader2 className="animate-spin" />
                            )}
                            Rent out kit
                        </Button>
                    </form>
                </Panel>
            </PageShell>
        </>
    );
}

KitShow.layout = {
    breadcrumbs: [
        { title: 'Rentals', href: '/rentals' },
        { title: 'Kits', href: '/kits' },
        { title: 'Kit', href: '#' },
    ],
};
