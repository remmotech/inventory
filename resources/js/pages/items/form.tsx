import { Head, Link, useForm } from '@inertiajs/react';
import { ImageIcon, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { StatusLabel } from '@/components/inventory/badges';
import { Field, NativeSelect, Textarea } from '@/components/inventory/fields';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { Category, Item, Option } from '@/types';

type Props = {
    item: Item | null;
    categories: Category[];
    locations: Option[];
    statuses: string[];
};

export default function ItemForm({
    item,
    categories,
    locations,
    statuses,
}: Props) {
    const editing = item !== null;
    const [preview, setPreview] = useState<string | null>(
        item?.photo_url ?? null,
    );

    const form = useForm({
        name: item?.name ?? '',
        sku: item?.sku ?? '',
        category_id: item?.category_id ? String(item.category_id) : '',
        location_id: item?.location_id ? String(item.location_id) : '',
        quantity: String(item?.quantity ?? 1),
        min_quantity:
            item?.min_quantity != null ? String(item.min_quantity) : '',
        status: item?.status ?? 'available',
        serial_number: item?.serial_number ?? '',
        purchase_date: item?.purchase_date ?? '',
        purchase_price: item?.purchase_price ?? '',
        notes: item?.notes ?? '',
        photo: null as File | null,
        remove_photo: false,
    });

    const submit = (e: React.FormEvent) => {
        e.preventDefault();

        if (editing) {
            // File uploads need POST + _method=PUT.
            form.transform((data) => ({ ...data, _method: 'put' }));
            form.post(`/items/${item.id}`, { forceFormData: true });
        } else {
            form.post('/items', { forceFormData: true });
        }
    };

    const set =
        (key: keyof typeof form.data) =>
        (
            e: React.ChangeEvent<
                HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
            >,
        ) =>
            form.setData(key, e.target.value as never);

    return (
        <>
            <Head title={editing ? `Edit ${item.name}` : 'Add item'} />
            <PageShell className="max-w-3xl">
                <PageHeader
                    title={editing ? 'Edit item' : 'Add item'}
                    description={
                        editing ? item.name : 'Add something to your inventory.'
                    }
                />

                <form onSubmit={submit} className="space-y-6">
                    <Panel title="Basics">
                        <div className="grid gap-5 p-4 sm:grid-cols-2">
                            <Field
                                label="Name"
                                htmlFor="name"
                                error={form.errors.name}
                                className="sm:col-span-2"
                            >
                                <Input
                                    id="name"
                                    value={form.data.name}
                                    onChange={set('name')}
                                    required
                                    autoFocus
                                    placeholder="e.g. Sony A7 IV camera body"
                                />
                            </Field>
                            <Field
                                label="SKU / asset tag"
                                htmlFor="sku"
                                error={form.errors.sku}
                            >
                                <Input
                                    id="sku"
                                    value={form.data.sku}
                                    onChange={set('sku')}
                                    placeholder="e.g. CAM-001"
                                />
                            </Field>
                            <Field
                                label="Status"
                                htmlFor="status"
                                error={form.errors.status}
                            >
                                <NativeSelect
                                    id="status"
                                    value={form.data.status}
                                    onChange={set('status')}
                                >
                                    {statuses.map((s) => (
                                        <option key={s} value={s}>
                                            {StatusLabel(s)}
                                        </option>
                                    ))}
                                </NativeSelect>
                            </Field>
                            <Field
                                label="Category"
                                htmlFor="category_id"
                                error={form.errors.category_id}
                                hint={
                                    <Link
                                        href="/categories"
                                        className="underline"
                                    >
                                        Manage categories
                                    </Link>
                                }
                            >
                                <NativeSelect
                                    id="category_id"
                                    value={form.data.category_id}
                                    onChange={set('category_id')}
                                >
                                    <option value="">— None —</option>
                                    {categories.map((c) => (
                                        <option key={c.id} value={c.id}>
                                            {c.name}
                                        </option>
                                    ))}
                                </NativeSelect>
                            </Field>
                            <Field
                                label="Location"
                                htmlFor="location_id"
                                error={form.errors.location_id}
                                hint={
                                    <Link
                                        href="/locations"
                                        className="underline"
                                    >
                                        Manage locations
                                    </Link>
                                }
                            >
                                <NativeSelect
                                    id="location_id"
                                    value={form.data.location_id}
                                    onChange={set('location_id')}
                                >
                                    <option value="">— None —</option>
                                    {locations.map((l) => (
                                        <option key={l.id} value={l.id}>
                                            {l.name}
                                        </option>
                                    ))}
                                </NativeSelect>
                            </Field>
                        </div>
                    </Panel>

                    <Panel title="Stock">
                        <div className="grid gap-5 p-4 sm:grid-cols-2">
                            <Field
                                label="Quantity"
                                htmlFor="quantity"
                                error={form.errors.quantity}
                            >
                                <Input
                                    id="quantity"
                                    type="number"
                                    min={0}
                                    value={form.data.quantity}
                                    onChange={set('quantity')}
                                    required
                                />
                            </Field>
                            <Field
                                label="Low stock alert at"
                                htmlFor="min_quantity"
                                error={form.errors.min_quantity}
                                hint="Get an alert when quantity drops to this number. Leave empty for no alert."
                            >
                                <Input
                                    id="min_quantity"
                                    type="number"
                                    min={0}
                                    value={form.data.min_quantity}
                                    onChange={set('min_quantity')}
                                    placeholder="e.g. 5"
                                />
                            </Field>
                        </div>
                    </Panel>

                    <Panel title="Details">
                        <div className="grid gap-5 p-4 sm:grid-cols-2">
                            <Field
                                label="Serial number"
                                htmlFor="serial_number"
                                error={form.errors.serial_number}
                            >
                                <Input
                                    id="serial_number"
                                    value={form.data.serial_number}
                                    onChange={set('serial_number')}
                                />
                            </Field>
                            <Field
                                label="Purchase date"
                                htmlFor="purchase_date"
                                error={form.errors.purchase_date}
                            >
                                <Input
                                    id="purchase_date"
                                    type="date"
                                    value={form.data.purchase_date}
                                    onChange={set('purchase_date')}
                                />
                            </Field>
                            <Field
                                label="Purchase price"
                                htmlFor="purchase_price"
                                error={form.errors.purchase_price}
                            >
                                <Input
                                    id="purchase_price"
                                    type="number"
                                    step="0.01"
                                    min={0}
                                    value={form.data.purchase_price}
                                    onChange={set('purchase_price')}
                                />
                            </Field>
                            <Field
                                label="Photo"
                                htmlFor="photo"
                                error={form.errors.photo}
                            >
                                <div className="flex items-center gap-3">
                                    <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted">
                                        {preview ? (
                                            <img
                                                src={preview}
                                                alt=""
                                                className="size-full object-cover"
                                            />
                                        ) : (
                                            <ImageIcon className="size-5 text-muted-foreground" />
                                        )}
                                    </div>
                                    <Input
                                        id="photo"
                                        type="file"
                                        accept="image/*"
                                        onChange={(e) => {
                                            const file =
                                                e.target.files?.[0] ?? null;
                                            form.setData('photo', file);
                                            form.setData('remove_photo', false);
                                            setPreview(
                                                file
                                                    ? URL.createObjectURL(file)
                                                    : (item?.photo_url ?? null),
                                            );
                                        }}
                                    />
                                    {preview && (
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            aria-label="Remove photo"
                                            onClick={() => {
                                                form.setData('photo', null);
                                                form.setData(
                                                    'remove_photo',
                                                    true,
                                                );
                                                setPreview(null);
                                            }}
                                        >
                                            <Trash2 />
                                        </Button>
                                    )}
                                </div>
                            </Field>
                            <Field
                                label="Notes"
                                htmlFor="notes"
                                error={form.errors.notes}
                                className="sm:col-span-2"
                            >
                                <Textarea
                                    id="notes"
                                    value={form.data.notes}
                                    onChange={set('notes')}
                                />
                            </Field>
                        </div>
                    </Panel>

                    <div className="flex justify-end gap-2">
                        <Button variant="outline" asChild>
                            <Link
                                href={editing ? `/items/${item.id}` : '/items'}
                            >
                                Cancel
                            </Link>
                        </Button>
                        <Button type="submit" disabled={form.processing}>
                            {editing ? 'Save changes' : 'Add item'}
                        </Button>
                    </div>
                </form>
            </PageShell>
        </>
    );
}

ItemForm.layout = {
    breadcrumbs: [
        { title: 'Items', href: '/items' },
        { title: 'Edit', href: '#' },
    ],
};
