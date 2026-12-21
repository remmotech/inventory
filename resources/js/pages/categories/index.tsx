import { Head, Link, router, useForm } from '@inertiajs/react';
import { Pencil, Plus, Tags, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Pill } from '@/components/inventory/badges';
import { Field } from '@/components/inventory/fields';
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
import { cn } from '@/lib/utils';
import type { Category } from '@/types';

const swatch: Record<string, string> = {
    slate: 'bg-slate-400',
    red: 'bg-red-500',
    orange: 'bg-orange-500',
    amber: 'bg-amber-400',
    green: 'bg-green-500',
    teal: 'bg-teal-500',
    blue: 'bg-blue-500',
    indigo: 'bg-indigo-500',
    violet: 'bg-violet-500',
    pink: 'bg-pink-500',
};

export default function CategoriesIndex({
    categories,
    colors,
}: {
    categories: Category[];
    colors: string[];
}) {
    const [editing, setEditing] = useState<Category | null>(null);
    const [open, setOpen] = useState(false);
    const form = useForm({ name: '', color: 'slate' });

    const openForm = (cat: Category | null) => {
        setEditing(cat);
        form.clearErrors();
        form.setData({ name: cat?.name ?? '', color: cat?.color ?? 'slate' });
        setOpen(true);
    };

    const submit = (e: React.FormEvent) => {
        e.preventDefault();
        const opts = { preserveScroll: true, onSuccess: () => setOpen(false) };

        if (editing) {
            form.put(`/categories/${editing.id}`, opts);
        } else {
            form.post('/categories', opts);
        }
    };

    const destroy = (cat: Category) => {
        if (
            confirm(
                `Delete “${cat.name}”? Items in it will become uncategorised.`,
            )
        ) {
            router.delete(`/categories/${cat.id}`, { preserveScroll: true });
        }
    };

    return (
        <>
            <Head title="Categories" />
            <PageShell className="mx-0 max-w-none p-0 md:p-0">
                <PageHeader
                    title="Categories"
                    description="Group similar items together."
                    actions={
                        <Button onClick={() => openForm(null)}>
                            <Plus /> Add category
                        </Button>
                    }
                />

                <Panel>
                    {categories.length === 0 ? (
                        <EmptyState
                            icon={Tags}
                            title="No categories yet"
                            action={
                                <Button onClick={() => openForm(null)}>
                                    <Plus /> Add category
                                </Button>
                            }
                        />
                    ) : (
                        <table className="w-full text-sm">
                            <thead className="border-b bg-muted/40">
                                <tr>
                                    <th className={th}>Category</th>
                                    <th className={`${th} text-right`}>
                                        Items
                                    </th>
                                    <th className={th}>
                                        <span className="sr-only">Actions</span>
                                    </th>
                                </tr>
                            </thead>
                            <tbody className="divide-y">
                                {categories.map((cat) => (
                                    <tr
                                        key={cat.id}
                                        className="hover:bg-muted/40"
                                    >
                                        <td className={td}>
                                            <Pill color={cat.color}>
                                                {cat.name}
                                            </Pill>
                                        </td>
                                        <td
                                            className={`${td} text-right tabular-nums`}
                                        >
                                            <Link
                                                href={`/items?category=${cat.id}`}
                                                className="hover:underline"
                                            >
                                                {cat.items_count}
                                            </Link>
                                        </td>
                                        <td className={`${td} w-24 text-right`}>
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                onClick={() => openForm(cat)}
                                                aria-label="Edit"
                                            >
                                                <Pencil />
                                            </Button>
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                onClick={() => destroy(cat)}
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
                                {editing ? 'Edit category' : 'Add category'}
                            </DialogTitle>
                        </DialogHeader>
                        <Field
                            label="Name"
                            htmlFor="cat_name"
                            error={form.errors.name}
                        >
                            <Input
                                id="cat_name"
                                value={form.data.name}
                                onChange={(e) =>
                                    form.setData('name', e.target.value)
                                }
                                required
                                autoFocus
                            />
                        </Field>
                        <Field
                            label="Colour"
                            htmlFor="cat_color"
                            error={form.errors.color}
                        >
                            <div
                                id="cat_color"
                                className="flex flex-wrap gap-2"
                            >
                                {colors.map((c) => (
                                    <button
                                        key={c}
                                        type="button"
                                        aria-label={c}
                                        aria-pressed={form.data.color === c}
                                        onClick={() => form.setData('color', c)}
                                        className={cn(
                                            'size-7 rounded-full ring-offset-2 ring-offset-background transition',
                                            swatch[c],
                                            form.data.color === c
                                                ? 'ring-2 ring-foreground'
                                                : 'hover:scale-110',
                                        )}
                                    />
                                ))}
                            </div>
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

CategoriesIndex.layout = {
    breadcrumbs: [
        { title: 'Settings', href: '/settings/profile' },
        { title: 'Categories', href: '/categories' },
    ],
};
