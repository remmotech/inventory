import { Head, Link, useForm } from '@inertiajs/react';
import { formatDate, todayISO } from '@/components/inventory/battery';
import { Field, NativeSelect, Textarea } from '@/components/inventory/fields';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { Tracker } from '@/types';

type Props = {
    tracker: Tracker | null;
    items: { id: number; name: string; sku: string | null }[];
    models: string[];
    presetItemId: number | null;
};

const genericLifePresets = [
    { label: '6 months', days: 182 },
    { label: '1 year', days: 365 },
    { label: '18 months', days: 547 },
    { label: '2 years', days: 730 },
];

// Samsung's figures per SmartTag model: [normal, Power Saving Mode].
// A plain "Galaxy SmartTag" (generation unknown) uses the SmartTag2 figures.
const smartTagLife: Record<string, [number, number]> = {
    'Galaxy SmartTag3': [550, 790],
    'Galaxy SmartTag2': [500, 700],
    'Galaxy SmartTag': [500, 700],
};

function smartTagPresets(model: string) {
    const life = smartTagLife[model];

    return life
        ? [
              { label: `Normal mode · ${life[0]} days`, days: life[0] },
              { label: `Power Saving Mode · ${life[1]} days`, days: life[1] },
          ]
        : null;
}

/** Same mode (normal / Power Saving) on the new model; a hand-typed value is kept. */
function lifeForModelChange(days: string, from: string, to: string): string {
    const next = smartTagLife[to];

    if (!next) {
        return days;
    }

    const mode = smartTagLife[from]?.indexOf(Number(days)) ?? -1;

    if (mode >= 0) {
        return String(next[mode]);
    }

    return days === '365' ? String(next[0]) : days;
}

function addDays(iso: string, days: number): string {
    const d = new Date(`${iso}T00:00:00`);
    d.setDate(d.getDate() + days);

    return d.toISOString().slice(0, 10);
}

export default function TrackerForm({
    tracker,
    items,
    models,
    presetItemId,
}: Props) {
    const editing = tracker !== null;

    const form = useForm({
        label: tracker?.label ?? '',
        model: tracker?.model ?? 'AirTag',
        identifier: tracker?.identifier ?? '',
        item_id: tracker?.item_id
            ? String(tracker.item_id)
            : presetItemId
              ? String(presetItemId)
              : '',
        battery_type: tracker?.battery_type ?? 'CR2032',
        battery_opened_at:
            tracker?.battery_opened_at ?? (editing ? '' : todayISO()),
        battery_life_days: String(tracker?.battery_life_days ?? 365),
        warn_days_before: String(tracker?.warn_days_before ?? 30),
        notes: tracker?.notes ?? '',
        unlink_smartthings: false,
    });

    const submit = (e: React.FormEvent) => {
        e.preventDefault();

        if (editing) {
            form.put(`/trackers/${tracker.id}`);
        } else {
            form.post('/trackers');
        }
    };

    const set =
        (key: keyof typeof form.data) =>
        (
            e: React.ChangeEvent<
                HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
            >,
        ) =>
            form.setData(key, e.target.value);

    const life = Number(form.data.battery_life_days) || 0;
    const warn = Number(form.data.warn_days_before) || 0;
    const due =
        form.data.battery_opened_at && life > 0
            ? addDays(form.data.battery_opened_at, life)
            : null;
    const alertOn = due ? addDays(due, -warn) : null;

    return (
        <>
            <Head title={editing ? `Edit ${tracker.label}` : 'Add tracker'} />
            <PageShell className="max-w-3xl">
                <PageHeader
                    title={editing ? 'Edit tracker' : 'Add tracker'}
                    description="Track the coin battery in an AirTag, Tile or similar."
                />

                <form onSubmit={submit} className="space-y-6">
                    <Panel title="Tracker">
                        <div className="grid gap-5 p-4 sm:grid-cols-2">
                            <Field
                                label="Label"
                                htmlFor="label"
                                error={form.errors.label}
                                hint="What's written on it, e.g. “AirTag #12”."
                            >
                                <Input
                                    id="label"
                                    value={form.data.label}
                                    onChange={set('label')}
                                    required
                                    autoFocus
                                />
                            </Field>
                            <Field
                                label="Model"
                                htmlFor="model"
                                error={form.errors.model}
                            >
                                <NativeSelect
                                    id="model"
                                    value={form.data.model}
                                    onChange={(e) => {
                                        const model = e.target.value;
                                        form.setData((d) => ({
                                            ...d,
                                            model,
                                            // Switching SmartTag model → Samsung's figure for that model.
                                            battery_life_days:
                                                lifeForModelChange(
                                                    d.battery_life_days,
                                                    d.model,
                                                    model,
                                                ),
                                        }));
                                    }}
                                >
                                    {models.map((m) => (
                                        <option key={m} value={m}>
                                            {m}
                                        </option>
                                    ))}
                                </NativeSelect>
                            </Field>
                            <Field
                                label="Serial / ID (optional)"
                                htmlFor="identifier"
                                error={form.errors.identifier}
                            >
                                <Input
                                    id="identifier"
                                    value={form.data.identifier}
                                    onChange={set('identifier')}
                                />
                            </Field>
                            <Field
                                label="Attached to item"
                                htmlFor="item_id"
                                error={form.errors.item_id}
                                hint="Leave as “spare” if the tag is sitting in inventory, not on anything."
                            >
                                <NativeSelect
                                    id="item_id"
                                    value={form.data.item_id}
                                    onChange={set('item_id')}
                                >
                                    <option value="">
                                        — Spare (in inventory) —
                                    </option>
                                    {items.map((i) => (
                                        <option key={i.id} value={i.id}>
                                            {i.name}
                                            {i.sku ? ` (${i.sku})` : ''}
                                        </option>
                                    ))}
                                </NativeSelect>
                            </Field>
                        </div>
                    </Panel>

                    <Panel title="Battery">
                        <div className="grid gap-5 p-4 sm:grid-cols-2">
                            <Field
                                label="Battery opened on"
                                htmlFor="battery_opened_at"
                                error={form.errors.battery_opened_at}
                                hint={
                                    tracker?.is_synced
                                        ? 'Optional for SmartThings tags. The tag’s own battery reading always comes first; this date is used to predict how fast it drains, and only takes over if SmartThings hasn’t reported for a long time.'
                                        : editing
                                          ? 'To log a replacement, use “New battery” on the tracker page so it is kept in the history.'
                                          : 'The day the battery was unwrapped / first used.'
                                }
                            >
                                <Input
                                    id="battery_opened_at"
                                    type="date"
                                    max={todayISO()}
                                    value={form.data.battery_opened_at}
                                    onChange={set('battery_opened_at')}
                                />
                            </Field>
                            <Field
                                label="Battery type"
                                htmlFor="battery_type"
                                error={form.errors.battery_type}
                            >
                                <Input
                                    id="battery_type"
                                    value={form.data.battery_type}
                                    onChange={set('battery_type')}
                                    required
                                />
                            </Field>
                            <Field
                                label="Expected battery life (days)"
                                htmlFor="battery_life_days"
                                error={form.errors.battery_life_days}
                                hint={
                                    smartTagPresets(form.data.model)
                                        ? 'SmartThings doesn’t say whether Power Saving Mode is on — check the tag in the SmartThings app and pick the matching one.'
                                        : undefined
                                }
                            >
                                <Input
                                    id="battery_life_days"
                                    type="number"
                                    min={1}
                                    value={form.data.battery_life_days}
                                    onChange={set('battery_life_days')}
                                    required
                                />
                                <div className="flex flex-wrap gap-1.5">
                                    {(
                                        smartTagPresets(form.data.model) ??
                                        genericLifePresets
                                    ).map((p) => (
                                        <button
                                            key={p.days}
                                            type="button"
                                            onClick={() =>
                                                form.setData(
                                                    'battery_life_days',
                                                    String(p.days),
                                                )
                                            }
                                            className="rounded-full border px-2.5 py-0.5 text-xs hover:bg-accent aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                                            aria-pressed={life === p.days}
                                        >
                                            {p.label}
                                        </button>
                                    ))}
                                </div>
                            </Field>
                            <Field
                                label="Warn me this many days before"
                                htmlFor="warn_days_before"
                                error={form.errors.warn_days_before}
                            >
                                <Input
                                    id="warn_days_before"
                                    type="number"
                                    min={0}
                                    value={form.data.warn_days_before}
                                    onChange={set('warn_days_before')}
                                    required
                                />
                            </Field>
                        </div>
                        {due && (
                            <div className="mx-4 mb-4 rounded-lg bg-muted px-4 py-3 text-sm">
                                Battery due <strong>{formatDate(due)}</strong>.
                                First alert on{' '}
                                <strong>{formatDate(alertOn)}</strong>.
                            </div>
                        )}
                    </Panel>

                    {tracker?.is_synced && (
                        <Panel title="SmartThings">
                            <div className="space-y-3 p-4 text-sm">
                                <p className="text-muted-foreground">
                                    Linked to “
                                    {tracker.smartthings_label ?? 'SmartTag'}”
                                    in SmartThings. Syncing updates its battery
                                    and last-seen time; your label, item and
                                    notes here are kept.
                                </p>
                                <label className="flex items-start gap-2">
                                    <input
                                        type="checkbox"
                                        className="mt-0.5 size-4"
                                        checked={form.data.unlink_smartthings}
                                        onChange={(e) =>
                                            form.setData(
                                                'unlink_smartthings',
                                                e.target.checked,
                                            )
                                        }
                                    />
                                    <span>
                                        Unlink from SmartThings
                                        <span className="block text-xs text-muted-foreground">
                                            Clears the synced battery and
                                            last-seen data. A later sync links
                                            it again by its serial number — to
                                            stop syncing a tag for good, remove
                                            it from SmartThings.
                                        </span>
                                    </span>
                                </label>
                            </div>
                        </Panel>
                    )}

                    <Panel title="Notes">
                        <div className="p-4">
                            <Textarea
                                id="notes"
                                aria-label="Notes"
                                value={form.data.notes}
                                onChange={set('notes')}
                            />
                        </div>
                    </Panel>

                    <div className="flex justify-end gap-2">
                        <Button variant="outline" asChild>
                            <Link
                                href={
                                    editing
                                        ? `/trackers/${tracker.id}`
                                        : '/trackers'
                                }
                            >
                                Cancel
                            </Link>
                        </Button>
                        <Button type="submit" disabled={form.processing}>
                            {editing ? 'Save changes' : 'Add tracker'}
                        </Button>
                    </div>
                </form>
            </PageShell>
        </>
    );
}

TrackerForm.layout = {
    breadcrumbs: [
        { title: 'Trackers', href: '/trackers' },
        { title: 'Edit', href: '#' },
    ],
};
