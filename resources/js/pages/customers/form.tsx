import { Head, Link, router, useForm } from '@inertiajs/react';
import { Loader2, Trash2 } from 'lucide-react';
import { Field, Textarea } from '@/components/inventory/fields';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { Customer } from '@/types';

export default function CustomerForm({
    customer,
}: {
    customer: Customer | null;
}) {
    const fromAutotask = customer?.source === 'autotask';
    const form = useForm({
        name: customer?.name ?? '',
        email: customer?.email ?? '',
        phone: customer?.phone ?? '',
        address: customer?.address ?? '',
        notes: customer?.notes ?? '',
    });
    const errors = form.errors as Record<string, string>;

    const submit = (e: React.FormEvent) => {
        e.preventDefault();

        if (customer) {
            form.put(`/customers/${customer.id}`);
        } else {
            form.post('/customers');
        }
    };

    return (
        <>
            <Head title={customer ? 'Edit customer' : 'Add customer'} />
            <PageShell className="max-w-2xl pb-28 lg:pb-6">
                <PageHeader
                    title={customer ? customer.name : 'Add a customer'}
                    description={
                        fromAutotask
                            ? 'This customer comes from Autotask — change the name and contact details there. You can keep your own notes here.'
                            : undefined
                    }
                />
                <form onSubmit={submit} className="space-y-6">
                    <Panel>
                        <div className="grid gap-4 p-4 sm:grid-cols-2">
                            {!fromAutotask && (
                                <>
                                    <Field
                                        label="Name"
                                        htmlFor="name"
                                        error={errors.name}
                                        className="sm:col-span-2"
                                    >
                                        <Input
                                            id="name"
                                            value={form.data.name}
                                            onChange={(e) =>
                                                form.setData(
                                                    'name',
                                                    e.target.value,
                                                )
                                            }
                                            className="h-11"
                                            required
                                            autoFocus={!customer}
                                        />
                                    </Field>
                                    <Field
                                        label="Phone"
                                        htmlFor="phone"
                                        error={errors.phone}
                                    >
                                        <Input
                                            id="phone"
                                            type="tel"
                                            value={form.data.phone}
                                            onChange={(e) =>
                                                form.setData(
                                                    'phone',
                                                    e.target.value,
                                                )
                                            }
                                            className="h-11"
                                        />
                                    </Field>
                                    <Field
                                        label="Email"
                                        htmlFor="email"
                                        error={errors.email}
                                    >
                                        <Input
                                            id="email"
                                            type="email"
                                            value={form.data.email}
                                            onChange={(e) =>
                                                form.setData(
                                                    'email',
                                                    e.target.value,
                                                )
                                            }
                                            className="h-11"
                                        />
                                    </Field>
                                    <Field
                                        label="Address"
                                        htmlFor="address"
                                        error={errors.address}
                                        className="sm:col-span-2"
                                    >
                                        <Input
                                            id="address"
                                            value={form.data.address}
                                            onChange={(e) =>
                                                form.setData(
                                                    'address',
                                                    e.target.value,
                                                )
                                            }
                                            className="h-11"
                                        />
                                    </Field>
                                </>
                            )}
                            <Field
                                label="Notes"
                                htmlFor="notes"
                                error={errors.notes}
                                className="sm:col-span-2"
                            >
                                <Textarea
                                    id="notes"
                                    value={form.data.notes}
                                    onChange={(e) =>
                                        form.setData('notes', e.target.value)
                                    }
                                />
                            </Field>
                        </div>
                    </Panel>
                    {errors.customer && (
                        <p className="text-sm text-red-600">
                            {errors.customer}
                        </p>
                    )}

                    <div className="fixed inset-x-0 bottom-0 z-20 flex gap-2 border-t bg-background/95 p-3 backdrop-blur md:static md:border-0 md:bg-transparent md:p-0">
                        {customer && !fromAutotask && (
                            <Button
                                type="button"
                                variant="ghost"
                                className="h-11 text-red-600"
                                onClick={() =>
                                    confirm(`Delete ${customer.name}?`) &&
                                    router.delete(`/customers/${customer.id}`)
                                }
                            >
                                <Trash2 />
                                <span className="sr-only sm:not-sr-only">
                                    Delete
                                </span>
                            </Button>
                        )}
                        <div className="flex flex-1 gap-2 md:justify-end">
                            <Button
                                variant="outline"
                                className="h-11 flex-1 md:flex-none"
                                asChild
                            >
                                <Link
                                    href={
                                        customer
                                            ? `/customers/${customer.id}`
                                            : '/customers'
                                    }
                                >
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
                                Save
                            </Button>
                        </div>
                    </div>
                </form>
            </PageShell>
        </>
    );
}

CustomerForm.layout = {
    breadcrumbs: [{ title: 'Customers', href: '/customers' }],
};
