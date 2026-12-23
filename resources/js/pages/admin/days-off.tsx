import { Head, router, useForm } from '@inertiajs/react';
import { CalendarPlus, Sparkles, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Field, NativeSelect } from '@/components/inventory/fields';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

type Day = {
    id: number;
    date: string;
    label: string;
    ends_at: string | null;
    who: string | null;
};
type Props = {
    days: Day[];
    people: { id: number; name: string }[];
    today: string;
    yomTovYears: number[];
};

const nice = (d: string) =>
    new Date(`${d}T12:00:00`).toLocaleDateString([], {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
    });

function ampm(hm: string) {
    const [hh, mm] = hm.split(':').map(Number);

    return `${hh % 12 || 12}${mm ? `:${String(mm).padStart(2, '0')}` : ''}${hh >= 12 ? 'pm' : 'am'}`;
}

/** Admin → Days off: what the Team clock skips or cuts short. */
export default function AdminDaysOff({
    days,
    people,
    today,
    yomTovYears,
}: Props) {
    const form = useForm({
        from: today,
        to: '',
        label: '',
        user_id: '',
        kind: 'off' as 'off' | 'short',
        ends_at: '13:00',
    });
    const [year, setYear] = useState(String(yomTovYears[1] ?? ''));
    const [erevEnds, setErevEnds] = useState('13:00');
    const upcoming = days.filter((d) => d.date >= today);
    const past = days.filter((d) => d.date < today);

    const row = (d: Day) => (
        <li key={d.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
            <span className="w-36 shrink-0 tabular-nums">{nice(d.date)}</span>
            <span className="min-w-0 flex-1">
                <span className="font-medium">{d.label}</span>
                <span className="block text-xs text-muted-foreground">
                    {d.who ?? 'Everyone'} ·{' '}
                    {d.ends_at
                        ? `short day, until ${ampm(d.ends_at)}`
                        : 'whole day off'}
                </span>
            </span>
            <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove ${d.label} on ${nice(d.date)}`}
                onClick={() =>
                    router.delete(`/admin/days-off/${d.id}`, {
                        preserveScroll: true,
                    })
                }
            >
                <Trash2 />
            </Button>
        </li>
    );

    return (
        <>
            <Head title="Days off" />
            <PageShell className="mx-0 max-w-none p-0 md:p-0">
                <PageHeader
                    title="Days off"
                    description="Days the Team clock skips (no target, no one behind) or cuts short. Everyone, or just one person."
                />

                {yomTovYears.length > 0 && (
                    <Panel title="Add Yom Tov for a year">
                        <form
                            className="flex flex-wrap items-end gap-3 p-4"
                            onSubmit={(e) => {
                                e.preventDefault();
                                router.post(
                                    '/admin/days-off/yom-tov',
                                    {
                                        year: Number(year),
                                        erev_ends_at: erevEnds,
                                    },
                                    { preserveScroll: true },
                                );
                            }}
                        >
                            <Field label="Year" htmlFor="yt-year">
                                <NativeSelect
                                    id="yt-year"
                                    value={year}
                                    onChange={(e) => setYear(e.target.value)}
                                    className="w-28"
                                >
                                    {yomTovYears.map((y) => (
                                        <option key={y} value={y}>
                                            {y}
                                        </option>
                                    ))}
                                </NativeSelect>
                            </Field>
                            <Field
                                label="Erev Yom Tov ends at"
                                htmlFor="yt-erev"
                            >
                                <Input
                                    id="yt-erev"
                                    type="time"
                                    value={erevEnds}
                                    onChange={(e) =>
                                        setErevEnds(e.target.value)
                                    }
                                    className="w-32"
                                />
                            </Field>
                            <Button type="submit">
                                <Sparkles /> Add Yom Tov
                            </Button>
                            <p className="w-full text-xs text-muted-foreground">
                                Pesach, Shavuos, Rosh Hashanah, Yom Kippur,
                                Sukkos, Shemini Atzeres and Simchas Torah (two
                                days, as in chutz la’aretz), plus each Erev Yom
                                Tov and Hoshana Rabbah as short days. Add Chol
                                Hamoed or other days below if the office is
                                closed.
                            </p>
                        </form>
                    </Panel>
                )}

                <Panel title="Add a day off">
                    <form
                        className="grid gap-3 p-4 sm:grid-cols-2"
                        onSubmit={(e) => {
                            e.preventDefault();
                            form.transform((d) => ({
                                from: d.from,
                                to: d.to || null,
                                label: d.label,
                                user_id: d.user_id || null,
                                ends_at: d.kind === 'short' ? d.ends_at : null,
                            }));
                            form.post('/admin/days-off', {
                                preserveScroll: true,
                                onSuccess: () => form.reset('label', 'to'),
                            });
                        }}
                    >
                        <Field
                            label="From"
                            htmlFor="do-from"
                            error={form.errors.from}
                        >
                            <Input
                                id="do-from"
                                type="date"
                                value={form.data.from}
                                onChange={(e) =>
                                    form.setData('from', e.target.value)
                                }
                                required
                            />
                        </Field>
                        <Field
                            label="To (optional)"
                            htmlFor="do-to"
                            error={form.errors.to}
                            hint="For a few days in a row"
                        >
                            <Input
                                id="do-to"
                                type="date"
                                value={form.data.to}
                                min={form.data.from}
                                onChange={(e) =>
                                    form.setData('to', e.target.value)
                                }
                            />
                        </Field>
                        <Field
                            label="What it is"
                            htmlFor="do-label"
                            error={form.errors.label}
                        >
                            <Input
                                id="do-label"
                                value={form.data.label}
                                onChange={(e) =>
                                    form.setData('label', e.target.value)
                                }
                                placeholder="e.g. Chol Hamoed, Vacation, Chasuna"
                                maxLength={80}
                                required
                            />
                        </Field>
                        <Field
                            label="Who"
                            htmlFor="do-who"
                            error={form.errors.user_id}
                        >
                            <NativeSelect
                                id="do-who"
                                value={form.data.user_id}
                                onChange={(e) =>
                                    form.setData('user_id', e.target.value)
                                }
                            >
                                <option value="">Everyone</option>
                                {people.map((p) => (
                                    <option key={p.id} value={p.id}>
                                        {p.name}
                                    </option>
                                ))}
                            </NativeSelect>
                        </Field>
                        <div className="flex flex-wrap items-end gap-2 sm:col-span-2">
                            {(['off', 'short'] as const).map((k) => (
                                <button
                                    key={k}
                                    type="button"
                                    onClick={() => form.setData('kind', k)}
                                    className={cn(
                                        'h-9 rounded-md border px-3 text-sm',
                                        form.data.kind === k
                                            ? 'border-[#F07569] bg-[#F07569]/10 font-medium'
                                            : 'text-muted-foreground',
                                    )}
                                    aria-pressed={form.data.kind === k}
                                >
                                    {k === 'off'
                                        ? 'Whole day off'
                                        : 'Short day'}
                                </button>
                            ))}
                            {form.data.kind === 'short' && (
                                <label className="flex items-center gap-2 text-sm">
                                    ends at
                                    <Input
                                        type="time"
                                        value={form.data.ends_at}
                                        onChange={(e) =>
                                            form.setData(
                                                'ends_at',
                                                e.target.value,
                                            )
                                        }
                                        className="w-32"
                                        aria-label="Short day ends at"
                                    />
                                </label>
                            )}
                            <Button
                                type="submit"
                                className="ml-auto"
                                disabled={form.processing}
                            >
                                <CalendarPlus /> Add
                            </Button>
                        </div>
                    </form>
                </Panel>

                <Panel title={`Coming up (${upcoming.length})`}>
                    {upcoming.length ? (
                        <ul className="divide-y">{upcoming.map(row)}</ul>
                    ) : (
                        <p className="p-4 text-sm text-muted-foreground">
                            Nothing yet.
                        </p>
                    )}
                </Panel>

                {past.length > 0 && (
                    <Panel title="Last 30 days">
                        <ul className="divide-y opacity-70">{past.map(row)}</ul>
                    </Panel>
                )}
            </PageShell>
        </>
    );
}

AdminDaysOff.layout = {
    breadcrumbs: [
        { title: 'Settings', href: '/settings' },
        { title: 'Days off', href: '/admin/days-off' },
    ],
};
