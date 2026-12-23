import { Head, router, useForm } from '@inertiajs/react';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { Field } from '@/components/inventory/fields';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
    Dialog,
    DialogContent,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { RemmyCoin, remmies } from '@/components/points/remmy-coin';
import { Input } from '@/components/ui/input';

type Reward = {
    id: number;
    title: string;
    description: string | null;
    cost: number;
    stock: number | null;
    active: boolean;
};
type Request = {
    id: number;
    title: string;
    cost: number;
    status: 'pending' | 'given' | 'declined' | 'cancelled';
    user: string;
    at: string;
};

function RewardDialog({
    reward,
    onClose,
}: {
    reward: Reward | null;
    onClose: () => void;
}) {
    const form = useForm({
        title: reward?.title ?? '',
        description: reward?.description ?? '',
        cost: String(reward?.cost ?? 100),
        stock:
            reward?.stock === null || reward?.stock === undefined
                ? ''
                : String(reward.stock),
        active: reward?.active ?? true,
    });

    return (
        <Dialog open onOpenChange={(o) => !o && onClose()}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>
                        {reward ? 'Edit reward' : 'New reward'}
                    </DialogTitle>
                </DialogHeader>
                <form
                    id="reward"
                    className="space-y-3"
                    onSubmit={(e) => {
                        e.preventDefault();
                        form.transform((d) => ({
                            ...d,
                            cost: Number(d.cost),
                            stock: d.stock === '' ? null : Number(d.stock),
                        }));
                        const opts = {
                            preserveScroll: true,
                            onSuccess: onClose,
                        };

                        if (reward) {
                            form.put(`/admin/rewards/${reward.id}`, opts);
                        } else {
                            form.post('/admin/rewards', opts);
                        }
                    }}
                >
                    <Field
                        label="What"
                        htmlFor="r-title"
                        error={form.errors.title}
                    >
                        <Input
                            id="r-title"
                            value={form.data.title}
                            onChange={(e) =>
                                form.setData('title', e.target.value)
                            }
                            placeholder="Lunch on the company"
                        />
                    </Field>
                    <Field
                        label="Details (optional)"
                        htmlFor="r-desc"
                        error={form.errors.description}
                    >
                        <Input
                            id="r-desc"
                            value={form.data.description}
                            onChange={(e) =>
                                form.setData('description', e.target.value)
                            }
                        />
                    </Field>
                    <div className="grid grid-cols-2 gap-3">
                        <Field
                            label="Cost in Remmies"
                            htmlFor="r-cost"
                            error={form.errors.cost}
                        >
                            <Input
                                id="r-cost"
                                type="number"
                                min={1}
                                value={form.data.cost}
                                onChange={(e) =>
                                    form.setData('cost', e.target.value)
                                }
                            />
                        </Field>
                        <Field
                            label="How many (empty = no limit)"
                            htmlFor="r-stock"
                            error={form.errors.stock}
                        >
                            <Input
                                id="r-stock"
                                type="number"
                                min={0}
                                value={form.data.stock}
                                onChange={(e) =>
                                    form.setData('stock', e.target.value)
                                }
                            />
                        </Field>
                    </div>
                    <label className="flex items-center gap-2 text-sm">
                        <Checkbox
                            checked={form.data.active}
                            onCheckedChange={(v) =>
                                form.setData('active', v === true)
                            }
                        />
                        Show it on the Remmies page
                    </label>
                </form>
                <DialogFooter>
                    <Button variant="outline" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button
                        type="submit"
                        form="reward"
                        disabled={form.processing}
                    >
                        Save
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

type Value = {
    key: string;
    label: string;
    points: number;
    default: number;
    group?: 'app' | 'autotask';
};

/** What each way of earning is worth (from now on; points already given stay). */
function ValuesPanel({ values }: { values: Value[] }) {
    const form = useForm({
        values: Object.fromEntries(
            values.map((v) => [v.key, String(v.points)]),
        ),
    });
    const changed = values.some(
        (v) => form.data.values[v.key] !== String(v.points),
    );

    return (
        <Panel title="What things are worth">
            <form
                onSubmit={(e) => {
                    e.preventDefault();
                    form.transform((d) => ({
                        values: Object.fromEntries(
                            Object.entries(d.values).map(([k, v]) => [
                                k,
                                Number(v) || 0,
                            ]),
                        ),
                    }));
                    form.put('/admin/rewards/values', { preserveScroll: true });
                }}
            >
                {(['app', 'autotask'] as const).map((g) => (
                    <div key={g}>
                        <p className="border-b bg-muted/40 px-4 py-1.5 text-xs font-semibold text-muted-foreground uppercase">
                            {g === 'app'
                                ? 'In the app'
                                : 'Autotask (time, tickets and Team clock levels)'}
                        </p>
                        <ul className="divide-y">
                            {values
                                .filter((v) => (v.group ?? 'app') === g)
                                .map((v) => (
                                    <li
                                        key={v.key}
                                        className="flex items-center gap-3 px-4 py-2.5"
                                    >
                                        <label
                                            htmlFor={`pv-${v.key}`}
                                            className="min-w-0 flex-1 text-sm"
                                        >
                                            {v.label}
                                            {String(v.default) !==
                                                form.data.values[v.key] && (
                                                <span className="block text-[11px] text-muted-foreground">
                                                    Normally {v.default}
                                                </span>
                                            )}
                                        </label>
                                        <Input
                                            id={`pv-${v.key}`}
                                            type="number"
                                            min={0}
                                            inputMode="numeric"
                                            value={form.data.values[v.key]}
                                            onChange={(e) =>
                                                form.setData('values', {
                                                    ...form.data.values,
                                                    [v.key]: e.target.value,
                                                })
                                            }
                                            className="h-9 w-20 text-right"
                                        />
                                    </li>
                                ))}
                        </ul>
                    </div>
                ))}
                <div className="flex items-center justify-between gap-3 border-t px-4 py-3">
                    <p className="text-xs text-muted-foreground">
                        Changes count from now on; Remmies already given stay.
                    </p>
                    <Button
                        type="submit"
                        size="sm"
                        disabled={!changed || form.processing}
                    >
                        Save
                    </Button>
                </div>
            </form>
        </Panel>
    );
}

export default function AdminRewards({
    rewards,
    redemptions,
    values,
}: {
    rewards: Reward[];
    redemptions: Request[];
    values: Value[];
}) {
    const [editing, setEditing] = useState<Reward | null | 'new'>(null);
    const pending = redemptions.filter((r) => r.status === 'pending');

    return (
        <>
            <Head title="Rewards" />
            <PageShell className="mx-0 max-w-none p-0 md:p-0">
                <PageHeader
                    title="Rewards"
                    description="Gold points: what people can spend them on, and what things are worth. When someone asks for a reward, hand it over and mark it given (or decline to give the points back)."
                    actions={
                        <Button onClick={() => setEditing('new')}>
                            <Plus /> New reward
                        </Button>
                    }
                />

                {pending.length > 0 && (
                    <Panel
                        title={`Waiting to be handed over (${pending.length})`}
                    >
                        <ul className="divide-y">
                            {pending.map((r) => (
                                <li
                                    key={r.id}
                                    className="flex flex-wrap items-center gap-2 px-4 py-3"
                                >
                                    <div className="min-w-0 flex-1 text-sm">
                                        <p className="font-medium">{r.title}</p>
                                        <p className="text-xs text-muted-foreground">
                                            {r.user} · {remmies(r.cost)} ·{' '}
                                            {new Date(
                                                r.at,
                                            ).toLocaleDateString()}
                                        </p>
                                    </div>
                                    <Button
                                        size="sm"
                                        onClick={() =>
                                            router.post(
                                                `/admin/rewards/requests/${r.id}`,
                                                { status: 'given' },
                                                { preserveScroll: true },
                                            )
                                        }
                                    >
                                        <Check /> Given
                                    </Button>
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        onClick={() =>
                                            confirm(
                                                'Decline? The Remmies go back to them.',
                                            ) &&
                                            router.post(
                                                `/admin/rewards/requests/${r.id}`,
                                                { status: 'declined' },
                                                { preserveScroll: true },
                                            )
                                        }
                                    >
                                        <X /> Decline
                                    </Button>
                                </li>
                            ))}
                        </ul>
                    </Panel>
                )}

                <Panel title="Rewards">
                    {rewards.length ? (
                        <ul className="divide-y">
                            {rewards.map((r) => (
                                <li
                                    key={r.id}
                                    className={`flex items-center gap-2 px-4 py-3 ${r.active ? '' : 'opacity-50'}`}
                                >
                                    <div className="min-w-0 flex-1 text-sm">
                                        <p className="font-medium">{r.title}</p>
                                        <p className="text-xs text-muted-foreground">
                                            <RemmyCoin className="inline size-3" />{' '}
                                            {r.cost}
                                            {r.stock !== null &&
                                                ` · ${r.stock} left`}
                                            {!r.active && ' · hidden'}
                                        </p>
                                    </div>
                                    <Button
                                        size="icon"
                                        variant="ghost"
                                        aria-label="Edit"
                                        onClick={() => setEditing(r)}
                                    >
                                        <Pencil />
                                    </Button>
                                    <Button
                                        size="icon"
                                        variant="ghost"
                                        aria-label="Delete"
                                        onClick={() =>
                                            confirm(`Delete “${r.title}”?`) &&
                                            router.delete(
                                                `/admin/rewards/${r.id}`,
                                                { preserveScroll: true },
                                            )
                                        }
                                    >
                                        <Trash2 />
                                    </Button>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="p-4 text-sm text-muted-foreground">
                            No rewards yet. Ideas: lunch on the company, leave
                            early on Friday, pick the team outing.
                        </p>
                    )}
                </Panel>

                <ValuesPanel values={values} />

                {redemptions.some((r) => r.status !== 'pending') && (
                    <Panel title="History">
                        <ul className="divide-y text-xs text-muted-foreground">
                            {redemptions
                                .filter((r) => r.status !== 'pending')
                                .map((r) => (
                                    <li key={r.id} className="px-4 py-2">
                                        {r.user}: {r.title} ({r.cost}) ·{' '}
                                        {r.status === 'cancelled'
                                            ? 'they cancelled it'
                                            : r.status}
                                    </li>
                                ))}
                        </ul>
                    </Panel>
                )}
            </PageShell>
            {editing && (
                <RewardDialog
                    reward={editing === 'new' ? null : editing}
                    onClose={() => setEditing(null)}
                />
            )}
        </>
    );
}

AdminRewards.layout = {
    breadcrumbs: [
        { title: 'Settings', href: '/settings' },
        { title: 'Rewards', href: '/admin/rewards' },
    ],
};
