import { Head, Link, useForm } from '@inertiajs/react';
import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import {
    AutotaskTarget,
    emptyTarget,
} from '@/components/inventory/autotask-target';
import type { TargetValue } from '@/components/inventory/autotask-target';
import { formatDate, todayISO } from '@/components/inventory/battery';
import { money, SourceBadge } from '@/components/inventory/customer-bits';
import { Field, Textarea } from '@/components/inventory/fields';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { Customer, Rental } from '@/types';

type Props = {
    customer: Pick<
        Customer,
        | 'id'
        | 'name'
        | 'source'
        | 'autotask_id'
        | 'autotask_default_contract_id'
    >;
    rental: (Rental & { item?: { id: number; name: string } | null }) | null;
    autotaskReady: boolean;
    rentalTaxable: boolean;
};

export default function ChargeForm({
    customer,
    rental,
    autotaskReady,
    rentalTaxable,
}: Props) {
    const [target, setTarget] = useState<TargetValue>(emptyTarget);
    const form = useForm({
        name: rental
            ? `Rental: ${rental.item?.name ?? 'item'}`.slice(0, 100)
            : '',
        description: rental
            ? `${formatDate(rental.rented_at)} → ${formatDate(rental.returned_at ?? rental.due_at)}`
            : '',
        quantity: rental ? String(rental.quantity) : '1',
        unit_price:
            rental?.price && rental.quantity
                ? String(
                      +(parseFloat(rental.price) / rental.quantity).toFixed(2),
                  )
                : '',
        unit_cost: '',
        taxable: rental ? rentalTaxable : true,
        charged_at: todayISO(),
        rental_id: rental ? String(rental.id) : '',
    });

    const total =
        (parseFloat(form.data.quantity) || 0) *
        (parseFloat(form.data.unit_price) || 0);
    const errors = form.errors as Record<string, string>;

    const submit = (e: React.FormEvent) => {
        e.preventDefault();
        form.transform((d) => ({
            ...d,
            rental_id: d.rental_id || null,
            unit_cost: d.unit_cost || null,
            ...target,
        }));
        form.post(`/customers/${customer.id}/charges`);
    };

    return (
        <>
            <Head title="Add charge" />
            <PageShell className="max-w-2xl pb-28 md:pb-6">
                <PageHeader
                    title="Add a charge"
                    description={customer.name}
                    actions={<SourceBadge source={customer.source} />}
                />
                <form onSubmit={submit} className="space-y-6">
                    <Panel>
                        <div className="grid grid-cols-2 gap-4 p-4">
                            <Field
                                label="What for"
                                htmlFor="name"
                                error={errors.name}
                                className="col-span-2"
                            >
                                <Input
                                    id="name"
                                    maxLength={100}
                                    value={form.data.name}
                                    onChange={(e) =>
                                        form.setData('name', e.target.value)
                                    }
                                    className="h-11"
                                    required
                                />
                            </Field>
                            <Field
                                label="Details"
                                htmlFor="description"
                                error={errors.description}
                                className="col-span-2"
                            >
                                <Textarea
                                    id="description"
                                    className="min-h-16"
                                    value={form.data.description}
                                    onChange={(e) =>
                                        form.setData(
                                            'description',
                                            e.target.value,
                                        )
                                    }
                                />
                            </Field>
                            <Field
                                label="Quantity"
                                htmlFor="quantity"
                                error={errors.quantity}
                            >
                                <Input
                                    id="quantity"
                                    inputMode="decimal"
                                    value={form.data.quantity}
                                    onChange={(e) =>
                                        form.setData('quantity', e.target.value)
                                    }
                                    className="h-11"
                                    required
                                />
                            </Field>
                            <Field
                                label="Price each"
                                htmlFor="unit_price"
                                error={errors.unit_price}
                            >
                                <Input
                                    id="unit_price"
                                    inputMode="decimal"
                                    placeholder="0.00"
                                    value={form.data.unit_price}
                                    onChange={(e) =>
                                        form.setData(
                                            'unit_price',
                                            e.target.value,
                                        )
                                    }
                                    className="h-11"
                                    required
                                />
                            </Field>
                            <Field
                                label="Your cost each (optional)"
                                htmlFor="unit_cost"
                                error={errors.unit_cost}
                            >
                                <Input
                                    id="unit_cost"
                                    inputMode="decimal"
                                    value={form.data.unit_cost}
                                    onChange={(e) =>
                                        form.setData(
                                            'unit_cost',
                                            e.target.value,
                                        )
                                    }
                                    className="h-11"
                                />
                            </Field>
                            <Field
                                label="Date"
                                htmlFor="charged_at"
                                error={errors.charged_at}
                            >
                                <Input
                                    id="charged_at"
                                    type="date"
                                    value={form.data.charged_at}
                                    onChange={(e) =>
                                        form.setData(
                                            'charged_at',
                                            e.target.value,
                                        )
                                    }
                                    className="h-11"
                                    required
                                />
                            </Field>
                            <label className="col-span-2 flex items-center gap-2 text-sm">
                                <input
                                    type="checkbox"
                                    className="size-4"
                                    checked={form.data.taxable}
                                    onChange={(e) =>
                                        form.setData(
                                            'taxable',
                                            e.target.checked,
                                        )
                                    }
                                />
                                Taxable — sales tax gets added on the invoice
                            </label>
                            <p className="col-span-2 text-right text-lg font-semibold tabular-nums">
                                {money(total)}
                                {form.data.taxable ? ' + tax' : ''}
                            </p>
                        </div>
                    </Panel>

                    <Panel title="Bill to">
                        <div className="p-4">
                            <AutotaskTarget
                                customerId={customer.id}
                                isAutotask={customer.source === 'autotask'}
                                autotaskReady={autotaskReady}
                                value={target}
                                onChange={setTarget}
                                errors={errors}
                            />
                        </div>
                    </Panel>

                    <div className="fixed inset-x-0 bottom-0 z-20 flex gap-2 border-t bg-background/95 p-3 backdrop-blur md:static md:justify-end md:border-0 md:bg-transparent md:p-0">
                        <Button
                            variant="outline"
                            className="h-11 flex-1 md:flex-none"
                            asChild
                        >
                            <Link href={`/customers/${customer.id}`}>
                                Cancel
                            </Link>
                        </Button>
                        <Button
                            type="submit"
                            className="h-11 flex-[2] md:flex-none"
                            disabled={form.processing}
                        >
                            {form.processing && (
                                <Loader2 className="animate-spin" />
                            )}{' '}
                            Add charge
                        </Button>
                    </div>
                </form>
            </PageShell>
        </>
    );
}

ChargeForm.layout = {
    breadcrumbs: [
        { title: 'Customers', href: '/customers' },
        { title: 'Add charge', href: '#' },
    ],
};
