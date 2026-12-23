import { Head, Link, router, useForm } from '@inertiajs/react';
import { Check, Loader2, Plus, Repeat, Trash2, Wrench } from 'lucide-react';
import { useState } from 'react';
import { Field, NativeSelect, Textarea } from '@/components/inventory/fields';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { RemmyCoin, remmies } from '@/components/points/remmy-coin';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

type Task = {
    id: number;
    title: string;
    notes: string | null;
    every_days: number;
    next_due: string;
    status: 'overdue' | 'due' | 'soon' | 'ok';
    item: { id: number; name: string } | null;
    last_done_at: string | null;
    last_done_by: string | null;
};
type Props = {
    tasks: Task[];
    items: { id: number; name: string }[];
    recent: {
        id: number;
        title: string;
        note: string | null;
        at: string;
        by: string | null;
    }[];
    points: number;
};

const STATUS: Record<Task['status'], { label: string; cls: string }> = {
    overdue: {
        label: 'Late',
        cls: 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-200',
    },
    due: {
        label: 'Due today',
        cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200',
    },
    soon: {
        label: 'This week',
        cls: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200',
    },
    ok: { label: 'Later', cls: 'bg-muted text-muted-foreground' },
};

/** "every 90 days" → "every 3 months" where it divides evenly. */
function every(days: number) {
    if (days % 365 === 0)
        return days === 365 ? 'every year' : `every ${days / 365} years`;
    if (days % 30 === 0)
        return days === 30 ? 'every month' : `every ${days / 30} months`;
    if (days % 7 === 0)
        return days === 7 ? 'every week' : `every ${days / 7} weeks`;

    return days === 1 ? 'every day' : `every ${days} days`;
}

const date = (d: string) =>
    new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString([], {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
    });

function TaskRow({
    t,
    points,
    onDone,
    onRemove,
}: {
    t: Task;
    points: number;
    onDone: (t: Task) => void;
    onRemove: (t: Task) => void;
}) {
    const due = t.status !== 'ok';

    return (
        <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
            <span
                className={cn(
                    'flex size-9 shrink-0 items-center justify-center rounded-full',
                    t.status === 'overdue'
                        ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
                        : 'bg-muted text-muted-foreground',
                )}
            >
                <Wrench className="size-4" />
            </span>
            <div className="min-w-0 flex-1 basis-48">
                <p className="text-sm font-medium">
                    {t.title}
                    {t.item && (
                        <>
                            {' · '}
                            <Link
                                href={`/items/${t.item.id}`}
                                className="text-muted-foreground underline-offset-2 hover:underline"
                            >
                                {t.item.name}
                            </Link>
                        </>
                    )}
                </p>
                <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                    <span
                        className={cn(
                            'rounded-full px-1.5 py-px font-medium',
                            STATUS[t.status].cls,
                        )}
                    >
                        {STATUS[t.status].label}
                    </span>
                    <span>{date(t.next_due)}</span>
                    <span className="flex items-center gap-0.5">
                        <Repeat className="size-3" /> {every(t.every_days)}
                    </span>
                    {t.last_done_at && (
                        <span>
                            last {date(t.last_done_at)}
                            {t.last_done_by
                                ? ` by ${t.last_done_by.split(' ')[0]}`
                                : ''}
                        </span>
                    )}
                </p>
            </div>
            <div className="flex w-full items-center gap-1 sm:w-auto">
                <Button
                    size="sm"
                    className="flex-1 sm:flex-none"
                    variant={due ? 'default' : 'outline'}
                    onClick={() => onDone(t)}
                >
                    <Check /> Done
                    {due && points > 0 && (
                        <span className="ml-0.5 flex items-center gap-0.5 text-xs opacity-90">
                            <RemmyCoin className="size-3.5" />+{points}
                        </span>
                    )}
                </Button>
                <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Remove ${t.title}`}
                    onClick={() => onRemove(t)}
                >
                    <Trash2 />
                </Button>
            </div>
        </li>
    );
}

export default function MaintenanceIndex({
    tasks,
    items,
    recent,
    points,
}: Props) {
    const [doing, setDoing] = useState<Task | null>(null);
    const [removing, setRemoving] = useState<Task | null>(null);
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const today = new Date();
    const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const form = useForm({
        title: '',
        item_id: '',
        every: '3',
        unit: 'months',
        next_due: iso,
        notes: '',
    });
    const due = tasks.filter(
        (t) => t.status === 'overdue' || t.status === 'due',
    );
    const rest = tasks.filter((t) => t.status === 'soon' || t.status === 'ok');

    return (
        <>
            <Head title="Maintenance" />
            <PageShell className="max-w-4xl">
                <PageHeader
                    title="Maintenance"
                    description={`Checks that repeat: test the generator, replace the UPS battery, clean the projector filters. Doing one when it’s due earns ${remmies(points)}.`}
                />

                <Panel title={`Due now (${due.length})`}>
                    {due.length ? (
                        <ul className="divide-y">
                            {due.map((t) => (
                                <TaskRow
                                    key={t.id}
                                    t={t}
                                    points={points}
                                    onDone={setDoing}
                                    onRemove={setRemoving}
                                />
                            ))}
                        </ul>
                    ) : (
                        <p className="p-4 text-sm text-muted-foreground">
                            Nothing due. 🎉
                        </p>
                    )}
                </Panel>

                {rest.length > 0 && (
                    <Panel title="Coming up">
                        <ul className="divide-y">
                            {rest.map((t) => (
                                <TaskRow
                                    key={t.id}
                                    t={t}
                                    points={points}
                                    onDone={setDoing}
                                    onRemove={setRemoving}
                                />
                            ))}
                        </ul>
                    </Panel>
                )}

                <Panel title="Add a check">
                    <form
                        className="grid gap-3 p-4 sm:grid-cols-2"
                        onSubmit={(e) => {
                            e.preventDefault();
                            form.transform((d) => ({
                                ...d,
                                item_id: d.item_id || null,
                                every: Number(d.every),
                            }));
                            form.post('/maintenance', {
                                preserveScroll: true,
                                onSuccess: () =>
                                    form.reset('title', 'notes', 'item_id'),
                            });
                        }}
                    >
                        <Field
                            label="What to do"
                            htmlFor="m-title"
                            error={form.errors.title}
                        >
                            <Input
                                id="m-title"
                                value={form.data.title}
                                onChange={(e) =>
                                    form.setData('title', e.target.value)
                                }
                                placeholder="e.g. Test run the generator"
                                maxLength={160}
                                required
                            />
                        </Field>
                        <Field
                            label="Item (optional)"
                            htmlFor="m-item"
                            error={form.errors.item_id}
                        >
                            <NativeSelect
                                id="m-item"
                                value={form.data.item_id}
                                onChange={(e) =>
                                    form.setData('item_id', e.target.value)
                                }
                            >
                                <option value="">General (no item)</option>
                                {items.map((i) => (
                                    <option key={i.id} value={i.id}>
                                        {i.name}
                                    </option>
                                ))}
                            </NativeSelect>
                        </Field>
                        <Field
                            label="Repeats every"
                            htmlFor="m-every"
                            error={form.errors.every}
                        >
                            <div className="flex gap-2">
                                <Input
                                    id="m-every"
                                    type="number"
                                    min={1}
                                    max={120}
                                    inputMode="numeric"
                                    value={form.data.every}
                                    onChange={(e) =>
                                        form.setData('every', e.target.value)
                                    }
                                    className="w-20"
                                    required
                                />
                                <NativeSelect
                                    value={form.data.unit}
                                    onChange={(e) =>
                                        form.setData('unit', e.target.value)
                                    }
                                    aria-label="Unit"
                                >
                                    <option value="days">days</option>
                                    <option value="weeks">weeks</option>
                                    <option value="months">months</option>
                                    <option value="years">years</option>
                                </NativeSelect>
                            </div>
                        </Field>
                        <Field
                            label="First one due"
                            htmlFor="m-due"
                            error={form.errors.next_due}
                        >
                            <Input
                                id="m-due"
                                type="date"
                                value={form.data.next_due}
                                onChange={(e) =>
                                    form.setData('next_due', e.target.value)
                                }
                                required
                            />
                        </Field>
                        <Field
                            label="Notes (optional)"
                            htmlFor="m-notes"
                            className="sm:col-span-2"
                        >
                            <Textarea
                                id="m-notes"
                                value={form.data.notes}
                                onChange={(e) =>
                                    form.setData('notes', e.target.value)
                                }
                                placeholder="How to do it, where the parts are…"
                                maxLength={2000}
                            />
                        </Field>
                        <div className="sm:col-span-2">
                            <Button type="submit" disabled={form.processing}>
                                <Plus /> Add check
                            </Button>
                        </div>
                    </form>
                </Panel>

                {recent.length > 0 && (
                    <Panel title="Recently done">
                        <ul className="divide-y text-sm">
                            {recent.map((r) => (
                                <li key={r.id} className="px-4 py-2">
                                    <span className="font-medium">
                                        {r.title}
                                    </span>
                                    <span className="text-muted-foreground">
                                        {' · '}
                                        {date(r.at)}
                                        {r.by ? ` · ${r.by}` : ''}
                                    </span>
                                    {r.note && (
                                        <p className="text-xs text-muted-foreground">
                                            {r.note}
                                        </p>
                                    )}
                                </li>
                            ))}
                        </ul>
                    </Panel>
                )}
            </PageShell>

            <Dialog
                open={removing !== null}
                onOpenChange={(o) => !o && setRemoving(null)}
            >
                <DialogContent className="sm:max-w-sm">
                    {removing && (
                        <>
                            <DialogHeader>
                                <DialogTitle>Remove this check?</DialogTitle>
                                <DialogDescription>
                                    “{removing.title}” and its history will be
                                    removed.
                                </DialogDescription>
                            </DialogHeader>
                            <DialogFooter>
                                <Button
                                    variant="outline"
                                    onClick={() => setRemoving(null)}
                                >
                                    Keep it
                                </Button>
                                <Button
                                    variant="destructive"
                                    onClick={() =>
                                        router.delete(
                                            `/maintenance/${removing.id}`,
                                            {
                                                preserveScroll: true,
                                                onSuccess: () =>
                                                    setRemoving(null),
                                            },
                                        )
                                    }
                                >
                                    <Trash2 /> Remove
                                </Button>
                            </DialogFooter>
                        </>
                    )}
                </DialogContent>
            </Dialog>

            <Dialog
                open={doing !== null}
                onOpenChange={(o) => !o && !busy && setDoing(null)}
            >
                <DialogContent className="sm:max-w-md">
                    {doing && (
                        <>
                            <DialogHeader>
                                <DialogTitle>{doing.title}</DialogTitle>
                                <DialogDescription>
                                    {doing.notes ??
                                        'Mark it done. The next one is set from today.'}
                                </DialogDescription>
                            </DialogHeader>
                            <Textarea
                                value={note}
                                onChange={(e) => setNote(e.target.value)}
                                placeholder="Anything to note? (optional)"
                                maxLength={1000}
                            />
                            <DialogFooter>
                                <Button
                                    variant="outline"
                                    onClick={() => setDoing(null)}
                                    disabled={busy}
                                >
                                    Cancel
                                </Button>
                                <Button
                                    disabled={busy}
                                    onClick={() =>
                                        router.post(
                                            `/maintenance/${doing.id}/done`,
                                            { note: note || null },
                                            {
                                                preserveScroll: true,
                                                onStart: () => setBusy(true),
                                                onFinish: () => setBusy(false),
                                                onSuccess: () => {
                                                    setDoing(null);
                                                    setNote('');
                                                },
                                            },
                                        )
                                    }
                                >
                                    {busy ? (
                                        <Loader2 className="animate-spin" />
                                    ) : (
                                        <Check />
                                    )}{' '}
                                    Done
                                </Button>
                            </DialogFooter>
                        </>
                    )}
                </DialogContent>
            </Dialog>
        </>
    );
}

MaintenanceIndex.layout = {
    breadcrumbs: [{ title: 'Maintenance', href: '/maintenance' }],
};
