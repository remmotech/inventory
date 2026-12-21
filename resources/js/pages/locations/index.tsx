import { Head, Link, router, useForm } from '@inertiajs/react';
import { MapPin, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Field, NativeSelect, Textarea } from '@/components/inventory/fields';
import {
    EmptyState,
    PageHeader,
    PageShell,
    Panel,
    td,
    th,
} from '@/components/inventory/page';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import type { Location } from '@/types';

export default function LocationsIndex({
    locations,
}: {
    locations: Location[];
}) {
    const [editing, setEditing] = useState<Location | null>(null);
    const [open, setOpen] = useState(false);
    const form = useForm({ name: '', parent_id: '', description: '' });

    const openForm = (loc: Location | null) => {
        setEditing(loc);
        form.clearErrors();
        form.setData({
            name: loc?.name ?? '',
            parent_id: loc?.parent_id ? String(loc.parent_id) : '',
            description: loc?.description ?? '',
        });
        setOpen(true);
    };

    const submit = (e: React.FormEvent) => {
        e.preventDefault();
        const opts = { preserveScroll: true, onSuccess: () => setOpen(false) };

        if (editing) {
            form.put(`/locations/${editing.id}`, opts);
        } else {
            form.post('/locations', opts);
        }
    };

    const destroy = (loc: Location) => {
        if (
            confirm(
                `Delete “${loc.name}”? Items there will have no location; sub-locations move up a level.`,
            )
        ) {
            router.delete(`/locations/${loc.id}`, { preserveScroll: true });
        }
    };

    const depth = (loc: Location) => (loc.path?.split(' › ').length ?? 1) - 1;

    return (
        <>
            <Head title="Locations" />
            <PageShell className="mx-0 max-w-none p-0 md:p-0">
                <PageHeader
                    title="Locations"
                    description="Where things live. Nest them: Warehouse › Shelf A › Box 3."
                    actions={
                        <Button onClick={() => openForm(null)}>
                            <Plus /> Add location
                        </Button>
                    }
                />

                <Panel>
                    {locations.length === 0 ? (
                        <EmptyState
                            icon={MapPin}
                            title="No locations yet"
                            description="Add rooms, shelves, vans or boxes so you always know where an item is."
                            action={
                                <Button onClick={() => openForm(null)}>
                                    <Plus /> Add location
                                </Button>
                            }
                        />
                    ) : (
                        <table className="w-full text-sm">
                            <thead className="border-b bg-muted/40">
                                <tr>
                                    <th className={th}>Location</th>
                                    <th className={`${th} text-right`}>
                                        Items
                                    </th>
                                    <th className={th}>
                                        <span className="sr-only">Actions</span>
                                    </th>
                                </tr>
                            </thead>
                            <tbody className="divide-y">
                                {locations.map((loc) => (
                                    <tr
                                        key={loc.id}
                                        className="hover:bg-muted/40"
                                    >
                                        <td className={td}>
                                            <div
                                                className="flex items-center gap-2"
                                                style={{
                                                    paddingLeft:
                                                        depth(loc) * 20,
                                                }}
                                            >
                                                <MapPin className="size-4 shrink-0 text-muted-foreground" />
                                                <div>
                                                    <p className="font-medium">
                                                        {loc.name}
                                                    </p>
                                                    {loc.description && (
                                                        <p className="text-xs text-muted-foreground">
                                                            {loc.description}
                                                        </p>
                                                    )}
                                                </div>
                                            </div>
                                        </td>
                                        <td
                                            className={`${td} text-right tabular-nums`}
                                        >
                                            <Link
                                                href={`/items?location=${loc.id}`}
                                                className="hover:underline"
                                            >
                                                {loc.items_count}
                                            </Link>
                                        </td>
                                        <td className={`${td} w-24 text-right`}>
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                onClick={() => openForm(loc)}
                                                aria-label="Edit"
                                            >
                                                <Pencil />
                                            </Button>
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                onClick={() => destroy(loc)}
                                                aria-label="Delete"
                                            >
                                                <Trash2 />
                                            </Button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </Panel>
            </PageShell>

            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent>
                    <form onSubmit={submit} className="space-y-5">
                        <DialogHeader>
                            <DialogTitle>
                                {editing ? 'Edit location' : 'Add location'}
                            </DialogTitle>
                        </DialogHeader>
                        <Field
                            label="Name"
                            htmlFor="loc_name"
                            error={form.errors.name}
                        >
                            <Input
                                id="loc_name"
                                value={form.data.name}
                                onChange={(e) =>
                                    form.setData('name', e.target.value)
                                }
                                required
                                autoFocus
                            />
                        </Field>
                        <Field
                            label="Inside"
                            htmlFor="loc_parent"
                            error={form.errors.parent_id}
                        >
                            <NativeSelect
                                id="loc_parent"
                                value={form.data.parent_id}
                                onChange={(e) =>
                                    form.setData('parent_id', e.target.value)
                                }
                            >
                                <option value="">— Top level —</option>
                                {locations
                                    .filter((l) => l.id !== editing?.id)
                                    .map((l) => (
                                        <option key={l.id} value={l.id}>
                                            {l.path}
                                        </option>
                                    ))}
                            </NativeSelect>
                        </Field>
                        <Field
                            label="Description (optional)"
                            htmlFor="loc_desc"
                            error={form.errors.description}
                        >
                            <Textarea
                                id="loc_desc"
                                className="min-h-16"
                                value={form.data.description}
                                onChange={(e) =>
                                    form.setData('description', e.target.value)
                                }
                            />
                        </Field>
                        <DialogFooter>
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setOpen(false)}
                            >
                                Cancel
                            </Button>
                            <Button type="submit" disabled={form.processing}>
                                Save
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </>
    );
}

LocationsIndex.layout = {
    breadcrumbs: [
        { title: 'Settings', href: '/settings/profile' },
        { title: 'Locations', href: '/locations' },
    ],
};
