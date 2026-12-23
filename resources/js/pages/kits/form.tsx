import { Head, Link, router, useForm } from '@inertiajs/react';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { Field, NativeSelect, Textarea } from '@/components/inventory/fields';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type Props = {
    kit: {
        id: number;
        name: string;
        notes: string | null;
        items: { item_id: number; quantity: number }[];
    } | null;
    items: { id: number; name: string; sku: string | null; quantity: number }[];
};

type Row = { item_id: string; quantity: string };

export default function KitForm({ kit, items }: Props) {
    const form = useForm<{ name: string; notes: string; items: Row[] }>({
        name: kit?.name ?? '',
        notes: kit?.notes ?? '',
        items: kit?.items.map((i) => ({
            item_id: String(i.item_id),
            quantity: String(i.quantity),
        })) ?? [{ item_id: '', quantity: '1' }],
    });
    const errors = form.errors as Record<string, string | undefined>;
    const setRow = (n: number, row: Partial<Row>) =>
        form.setData(
            'items',
            form.data.items.map((r, i) => (i === n ? { ...r, ...row } : r)),
        );
    const used = new Set(form.data.items.map((r) => r.item_id));

    return (
        <>
            <Head title={kit ? `Edit ${kit.name}` : 'New kit'} />
            <PageShell>
                <PageHeader title={kit ? 'Edit kit' : 'New kit'} />
                <form
                    className="space-y-4"
                    onSubmit={(e) => {
                        e.preventDefault();
                        form.transform((d) => ({
                            ...d,
                            items: d.items.filter((r) => r.item_id),
                        }));

                        if (kit) {
                            form.put(`/kits/${kit.id}`);
                        } else {
                            form.post('/kits');
                        }
                    }}
                >
                    <Panel>
                        <div className="space-y-4 p-4">
                            <Field
                                label="Name"
                                htmlFor="name"
                                error={form.errors.name}
                            >
                                <Input
                                    id="name"
                                    value={form.data.name}
                                    onChange={(e) =>
                                        form.setData('name', e.target.value)
                                    }
                                    placeholder="Presentation set"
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
                                        form.setData('notes', e.target.value)
                                    }
                                    className="min-h-16"
                                />
                            </Field>
                        </div>
                    </Panel>

                    <Panel title="What's in it">
                        <div className="space-y-2 p-4">
                            {form.data.items.map((r, n) => (
                                <div key={n}>
                                    <div className="flex gap-2">
                                        <NativeSelect
                                            aria-label="Item"
                                            value={r.item_id}
                                            onChange={(e) =>
                                                setRow(n, {
                                                    item_id: e.target.value,
                                                })
                                            }
                                            className="flex-1"
                                        >
                                            <option value="">
                                                Choose a rentable item…
                                            </option>
                                            {items.map((i) => (
                                                <option
                                                    key={i.id}
                                                    value={i.id}
                                                    disabled={
                                                        used.has(
                                                            String(i.id),
                                                        ) &&
                                                        r.item_id !==
                                                            String(i.id)
                                                    }
                                                >
                                                    {i.name}
                                                    {i.quantity > 1
                                                        ? ` (${i.quantity})`
                                                        : ''}
                                                </option>
                                            ))}
                                        </NativeSelect>
                                        <Input
                                            aria-label="How many"
                                            type="number"
                                            min={1}
                                            inputMode="numeric"
                                            value={r.quantity}
                                            onChange={(e) =>
                                                setRow(n, {
                                                    quantity: e.target.value,
                                                })
                                            }
                                            className="w-20"
                                        />
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            aria-label="Remove"
                                            onClick={() =>
                                                form.setData(
                                                    'items',
                                                    form.data.items.filter(
                                                        (_, i) => i !== n,
                                                    ),
                                                )
                                            }
                                        >
                                            <Trash2 />
                                        </Button>
                                    </div>
                                    {(errors[`items.${n}.item_id`] ??
                                        errors[`items.${n}.quantity`]) && (
                                        <p className="mt-1 text-xs text-destructive">
                                            {errors[`items.${n}.item_id`] ??
                                                errors[`items.${n}.quantity`]}
                                        </p>
                                    )}
                                </div>
                            ))}
                            {errors.items && (
                                <p className="text-sm text-destructive">
                                    {errors.items}
                                </p>
                            )}
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                    form.setData('items', [
                                        ...form.data.items,
                                        { item_id: '', quantity: '1' },
                                    ])
                                }
                            >
                                <Plus /> Add an item
                            </Button>
                            {!items.length && (
                                <p className="text-sm text-muted-foreground">
                                    No rentable items yet: mark items as
                                    Rentable first.
                                </p>
                            )}
                        </div>
                    </Panel>

                    <div className="flex flex-wrap gap-2">
                        <Button type="submit" disabled={form.processing}>
                            {form.processing && (
                                <Loader2 className="animate-spin" />
                            )}
                            Save kit
                        </Button>
                        <Button variant="outline" asChild>
                            <Link href={kit ? `/kits/${kit.id}` : '/kits'}>
                                Cancel
                            </Link>
                        </Button>
                        {kit && (
                            <Button
                                type="button"
                                variant="ghost"
                                className="ml-auto text-red-600"
                                onClick={() =>
                                    confirm(
                                        `Delete the kit “${kit.name}”? The items stay in inventory.`,
                                    ) && router.delete(`/kits/${kit.id}`)
                                }
                            >
                                <Trash2 /> Delete kit
                            </Button>
                        )}
                    </div>
                </form>
            </PageShell>
        </>
    );
}

KitForm.layout = {
    breadcrumbs: [
        { title: 'Rentals', href: '/rentals' },
        { title: 'Kits', href: '/kits' },
        { title: 'Kit', href: '#' },
    ],
};
