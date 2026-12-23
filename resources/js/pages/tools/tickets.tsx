import { Head, Link, router, useForm, usePage } from '@inertiajs/react';
import {
    Building2,
    CalendarClock,
    Clock,
    Loader2,
    PlugZap,
    RefreshCw,
    Ticket,
} from 'lucide-react';
import { useState } from 'react';
import { Field, NativeSelect, Textarea } from '@/components/inventory/fields';
import { PageHeader, PageShell } from '@/components/inventory/page';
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

type TicketRow = {
    id: number;
    number: string;
    title: string;
    description: string;
    status: string;
    status_label: string;
    priority: string | null;
    due: string | null;
    company: string | null;
    last_activity: string | null;
};
type Props = {
    connected: boolean;
    matched: boolean;
    error: string | null;
    tickets: TicketRow[];
    statuses: { value: string; label: string }[];
    workTypes: { id: number; name: string }[];
    defaultWorkType: number | null;
    timezone: string;
};

/** Now (rounded to 5 minutes) and half an hour before, as HH:MM in the office's time zone. */
function defaultTimes(tz: string) {
    const parts = (d: Date) =>
        new Intl.DateTimeFormat('en-CA', {
            timeZone: tz,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23',
        })
            .formatToParts(d)
            .reduce<Record<string, string>>(
                (o, p) => ({ ...o, [p.type]: p.value }),
                {},
            );
    const now = new Date(Math.round(Date.now() / 300_000) * 300_000);
    const a = parts(new Date(now.getTime() - 30 * 60_000));
    const b = parts(now);

    return {
        date: `${b.year}-${b.month}-${b.day}`,
        start: `${a.hour}:${a.minute}`,
        end: `${b.hour}:${b.minute}`,
    };
}

function hoursBetween(start: string, end: string) {
    const [sh, sm] = start.split(':').map(Number);
    const [eh, em] = end.split(':').map(Number);
    const mins = eh * 60 + em - (sh * 60 + sm);

    return mins > 0 ? mins / 60 : 0;
}

function LogTime({
    t,
    props,
    onClose,
}: {
    t: TicketRow;
    props: Props;
    onClose: () => void;
}) {
    const d = defaultTimes(props.timezone);
    const form = useForm({
        date: d.date,
        start: d.start,
        end: d.end,
        work_type: String(
            props.defaultWorkType ?? props.workTypes[0]?.id ?? '',
        ),
        summary: '',
        internal: '',
    });
    const hours = hoursBetween(form.data.start, form.data.end);

    return (
        <Dialog open onOpenChange={(o) => !o && !form.processing && onClose()}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>Log time</DialogTitle>
                    <DialogDescription>
                        {t.number} · {t.title}
                    </DialogDescription>
                </DialogHeader>
                <form
                    className="grid gap-3"
                    onSubmit={(e) => {
                        e.preventDefault();
                        form.post(`/tools/tickets/${t.id}/time`, {
                            preserveScroll: true,
                            onSuccess: onClose,
                        });
                    }}
                >
                    <div className="grid grid-cols-3 gap-2">
                        <Field
                            label="Date"
                            htmlFor="lt-date"
                            error={form.errors.date}
                        >
                            <Input
                                id="lt-date"
                                type="date"
                                value={form.data.date}
                                onChange={(e) =>
                                    form.setData('date', e.target.value)
                                }
                                required
                            />
                        </Field>
                        <Field
                            label="Start"
                            htmlFor="lt-start"
                            error={form.errors.start}
                        >
                            <Input
                                id="lt-start"
                                type="time"
                                value={form.data.start}
                                onChange={(e) =>
                                    form.setData('start', e.target.value)
                                }
                                required
                            />
                        </Field>
                        <Field
                            label="End"
                            htmlFor="lt-end"
                            error={form.errors.end}
                        >
                            <Input
                                id="lt-end"
                                type="time"
                                value={form.data.end}
                                onChange={(e) =>
                                    form.setData('end', e.target.value)
                                }
                                required
                            />
                        </Field>
                    </div>
                    <p className="-mt-1 text-xs text-muted-foreground">
                        {hours > 0
                            ? `${hours.toFixed(2)} hours`
                            : 'The end has to be after the start.'}
                    </p>
                    <Field
                        label="Work type"
                        htmlFor="lt-type"
                        error={form.errors.work_type}
                    >
                        <NativeSelect
                            id="lt-type"
                            value={form.data.work_type}
                            onChange={(e) =>
                                form.setData('work_type', e.target.value)
                            }
                        >
                            {props.workTypes.map((w) => (
                                <option key={w.id} value={w.id}>
                                    {w.name}
                                </option>
                            ))}
                        </NativeSelect>
                    </Field>
                    <Field
                        label="What you did (the customer can see this)"
                        htmlFor="lt-summary"
                        error={form.errors.summary}
                    >
                        <Textarea
                            id="lt-summary"
                            value={form.data.summary}
                            onChange={(e) =>
                                form.setData('summary', e.target.value)
                            }
                            required
                            maxLength={8000}
                            className="min-h-24"
                        />
                    </Field>
                    <Field
                        label="Internal notes (optional)"
                        htmlFor="lt-internal"
                        error={form.errors.internal}
                    >
                        <Textarea
                            id="lt-internal"
                            value={form.data.internal}
                            onChange={(e) =>
                                form.setData('internal', e.target.value)
                            }
                            maxLength={8000}
                        />
                    </Field>
                    <DialogFooter>
                        <Button
                            type="button"
                            variant="outline"
                            onClick={onClose}
                            disabled={form.processing}
                        >
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            disabled={form.processing || hours <= 0}
                        >
                            {form.processing ? (
                                <Loader2 className="animate-spin" />
                            ) : (
                                <Clock />
                            )}{' '}
                            Log {hours > 0 ? `${hours.toFixed(2)} h` : 'time'}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

export default function MyTickets(p: Props) {
    const [logging, setLogging] = useState<TicketRow | null>(null);
    const [open, setOpen] = useState<number | null>(null);
    const [busy, setBusy] = useState(false);
    const isAdmin = (
        usePage().props as { auth?: { user?: { is_admin?: boolean } } }
    ).auth?.user?.is_admin;

    const header = (
        <PageHeader
            title="My tickets"
            description="Your open Autotask tickets. Log time from here: it counts toward the Team clock and Remmies right away."
            actions={
                p.connected && p.matched ? (
                    <Button
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                            router.reload({
                                onStart: () => setBusy(true),
                                onFinish: () => setBusy(false),
                            })
                        }
                    >
                        <RefreshCw className={cn(busy && 'animate-spin')} />{' '}
                        Refresh
                    </Button>
                ) : undefined
            }
        />
    );

    if (!p.connected || !p.matched) {
        return (
            <>
                <Head title="My tickets" />
                <PageShell className="max-w-3xl">
                    {header}
                    <div className="rounded-xl border bg-card p-6 text-center text-sm">
                        <PlugZap className="mx-auto size-8 text-muted-foreground" />
                        <p className="mt-3 font-medium">
                            {!p.connected
                                ? 'This works once Autotask is connected.'
                                : 'Your app email doesn’t match anyone in Autotask yet.'}
                        </p>
                        <p className="mt-1 text-muted-foreground">
                            {!p.connected
                                ? isAdmin && (
                                      <Link
                                          href="/settings/autotask"
                                          className="text-[#F07569] underline"
                                      >
                                          Connect Autotask
                                      </Link>
                                  )
                                : 'People are matched by email every half hour. Ask an admin to check your email in Users.'}
                        </p>
                    </div>
                </PageShell>
            </>
        );
    }

    return (
        <>
            <Head title="My tickets" />
            <PageShell className="max-w-3xl">
                {header}
                {p.error && (
                    <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                        {p.error}
                    </p>
                )}
                {p.tickets.length === 0 && !p.error ? (
                    <div className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
                        <Ticket className="mx-auto mb-2 size-8 opacity-40" />
                        No open tickets assigned to you. 🎉
                    </div>
                ) : (
                    <ul className="space-y-3">
                        {p.tickets.map((t) => {
                            const late =
                                t.due && new Date(t.due).getTime() < Date.now();

                            return (
                                <li
                                    key={t.id}
                                    className="rounded-xl border bg-card shadow-sm"
                                >
                                    <button
                                        type="button"
                                        className="w-full px-4 pt-3 text-left"
                                        onClick={() =>
                                            setOpen(open === t.id ? null : t.id)
                                        }
                                        aria-expanded={open === t.id}
                                    >
                                        <p className="flex items-center gap-2 text-xs text-muted-foreground">
                                            <span className="font-mono">
                                                {t.number}
                                            </span>
                                            {t.priority && (
                                                <span className="rounded bg-muted px-1.5">
                                                    {t.priority}
                                                </span>
                                            )}
                                        </p>
                                        <p className="mt-0.5 font-medium">
                                            {t.title}
                                        </p>
                                        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                                            {t.company && (
                                                <span className="flex items-center gap-1">
                                                    <Building2 className="size-3" />{' '}
                                                    {t.company}
                                                </span>
                                            )}
                                            {t.due && (
                                                <span
                                                    className={cn(
                                                        'flex items-center gap-1',
                                                        late &&
                                                            'font-medium text-red-600',
                                                    )}
                                                >
                                                    <CalendarClock className="size-3" />
                                                    {late ? 'Was due ' : 'Due '}
                                                    {new Date(
                                                        t.due,
                                                    ).toLocaleDateString([], {
                                                        month: 'short',
                                                        day: 'numeric',
                                                    })}
                                                </span>
                                            )}
                                        </p>
                                        {open === t.id && t.description && (
                                            <p className="mt-2 text-sm whitespace-pre-line text-muted-foreground">
                                                {t.description}
                                            </p>
                                        )}
                                    </button>
                                    <div className="flex flex-wrap items-center gap-2 px-4 pt-2 pb-3">
                                        <Button
                                            size="sm"
                                            onClick={() => setLogging(t)}
                                        >
                                            <Clock /> Log time
                                        </Button>
                                        <NativeSelect
                                            aria-label={`Status of ${t.number}`}
                                            value={t.status}
                                            onChange={(e) =>
                                                router.post(
                                                    `/tools/tickets/${t.id}/status`,
                                                    {
                                                        status: Number(
                                                            e.target.value,
                                                        ),
                                                    },
                                                    { preserveScroll: true },
                                                )
                                            }
                                            className="h-8 w-auto max-w-56 text-xs"
                                        >
                                            {!p.statuses.some(
                                                (s) => s.value === t.status,
                                            ) && (
                                                <option value={t.status}>
                                                    {t.status_label ||
                                                        'Current status'}
                                                </option>
                                            )}
                                            {p.statuses.map((s) => (
                                                <option
                                                    key={s.value}
                                                    value={s.value}
                                                >
                                                    {s.label}
                                                </option>
                                            ))}
                                        </NativeSelect>
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </PageShell>
            {logging && (
                <LogTime
                    t={logging}
                    props={p}
                    onClose={() => setLogging(null)}
                />
            )}
        </>
    );
}

MyTickets.layout = {
    breadcrumbs: [
        { title: 'Tools', href: '/tools' },
        { title: 'My tickets', href: '/tools/tickets' },
    ],
};
