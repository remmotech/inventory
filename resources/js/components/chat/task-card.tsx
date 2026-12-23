import {
    CalendarDays,
    Check,
    CheckCircle2,
    ChevronDown,
    Hand,
    ListTodo,
    Loader2,
    MoreHorizontal,
    RotateCcw,
    UserRound,
    Users,
    X,
} from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { xsrf } from '@/lib/e2e';
import { RemmyCoin } from '@/components/points/remmy-coin';
import { cn } from '@/lib/utils';

/** The task's words, end-to-end encrypted like a message. */
export type TaskPayload = { v: 1; task: { title: string; details?: string } };

/** What the server keeps: who it's for, when it's due, and where it stands. */
export type TaskState = {
    task: true;
    created_by: number;
    assignee: number | null;
    due: string | null;
    volunteers: number[];
    status: 'open' | 'done' | 'cancelled';
    done_by: number | null;
    done_at: string | null;
    credited: number[];
};

/** Points for finishing a task (and on time), same as the server. */
const POINTS = { done: 10, onTime: 5 };

export function parseTask(text: string | null | undefined): TaskPayload | null {
    if (!text || !text.startsWith('{')) {
        return null;
    }

    try {
        const p = JSON.parse(text) as TaskPayload;

        return p?.v === 1 &&
            typeof p.task?.title === 'string' &&
            p.task.title.trim()
            ? {
                  v: 1,
                  task: {
                      title: p.task.title.slice(0, 200),
                      details: p.task.details?.slice(0, 2000),
                  },
              }
            : null;
    } catch {
        return null;
    }
}

const today = () => {
    const d = new Date();

    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function dueText(due: string): { text: string; late: boolean; soon: boolean } {
    const t = today();
    const days = Math.round(
        (new Date(`${due}T00:00:00`).getTime() -
            new Date(`${t}T00:00:00`).getTime()) /
            86_400_000,
    );
    const pretty = new Date(`${due}T00:00:00`).toLocaleDateString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
    });

    return {
        text:
            days === 0
                ? 'Due today'
                : days === 1
                  ? 'Due tomorrow'
                  : days < 0
                    ? `Was due ${pretty}`
                    : `Due ${pretty}`,
        late: days < 0,
        soon: days >= 0 && days <= 1,
    };
}

function initials(name: string) {
    const p = name.split(/\s+/).filter(Boolean);

    return (
        (
            (p[0]?.[0] ?? '') + (p.length > 1 ? p.at(-1)![0] : '')
        ).toUpperCase() || '?'
    );
}

function Face({ name, me }: { name: string; me?: boolean }) {
    return (
        <span
            title={name}
            className={cn(
                'flex size-6 items-center justify-center rounded-full border-2 border-background text-[10px] font-semibold',
                me ? 'bg-[#F07569] text-white' : 'bg-muted text-foreground',
            )}
        >
            {initials(name)}
        </span>
    );
}

async function act(conversationId: number, messageId: number, action: string) {
    const r = await fetch(`/chat/${conversationId}/tasks/${messageId}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-XSRF-TOKEN': xsrf(),
        },
        body: JSON.stringify({ action }),
    });
    const data = await r.json().catch(() => ({}));

    if (!r.ok) {
        throw new Error(
            data?.errors?.task?.[0] ?? data?.message ?? 'That didn’t work.',
        );
    }

    return data.message as unknown;
}

/** A task in the chat: open (with I'm on it / Done), done (small until tapped), or cancelled. */
export function TaskCard({
    payload,
    state,
    conversationId,
    messageId,
    meId,
    names,
    onUpdate,
}: {
    payload: TaskPayload;
    state: TaskState;
    conversationId: number;
    messageId: number;
    meId: number;
    names: Record<number, string>;
    onUpdate: (message: unknown) => void;
}) {
    const [busy, setBusy] = useState<string | null>(null);
    const [open, setOpen] = useState(false);
    const name = (id: number | null) =>
        id === meId ? 'You' : (names[id ?? 0] ?? 'Someone');
    const mine = state.created_by === meId;
    const onIt = state.volunteers.includes(meId);
    const due = state.due ? dueText(state.due) : null;
    const { title, details } = payload.task;
    const earned = state.credited.includes(meId);
    const onTime =
        !!state.due &&
        !!state.done_at &&
        state.done_at.slice(0, 10) <= state.due;

    const run = async (action: string) => {
        if (busy) {
            return;
        }

        setBusy(action);

        try {
            onUpdate(await act(conversationId, messageId, action));

            if (action === 'done') {
                navigator.vibrate?.([30, 40, 30]);
            }
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'That didn’t work.');
        } finally {
            setBusy(null);
        }
    };

    // Done or cancelled: one small line until tapped.
    if (state.status !== 'open' && !open) {
        return (
            <button
                type="button"
                onClick={() => setOpen(true)}
                className="flex w-[17rem] max-w-full items-center gap-2 rounded-lg bg-background/90 px-3 py-2 text-left text-foreground"
            >
                {state.status === 'done' ? (
                    <CheckCircle2 className="size-4 shrink-0 text-green-600" />
                ) : (
                    <X className="size-4 shrink-0 text-muted-foreground" />
                )}
                <span
                    className={cn(
                        'min-w-0 flex-1 truncate text-sm',
                        'text-muted-foreground line-through decoration-1',
                    )}
                >
                    {title}
                </span>
                <span className="shrink-0 text-[11px] text-muted-foreground">
                    {state.status === 'done'
                        ? `done by ${name(state.done_by)}`
                        : 'cancelled'}
                </span>
                <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
            </button>
        );
    }

    return (
        <div className="w-[17rem] max-w-full overflow-hidden rounded-lg bg-background/90 text-foreground">
            <div className="flex items-start gap-2 px-3 pt-3">
                <span
                    className={cn(
                        'mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full',
                        state.status === 'done'
                            ? 'bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300'
                            : 'bg-[#F07569]/15 text-[#D45F54]',
                    )}
                >
                    {state.status === 'done' ? (
                        <Check className="size-3.5" />
                    ) : (
                        <ListTodo className="size-3.5" />
                    )}
                </span>
                <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                        Task
                        {state.assignee
                            ? ` for ${state.assignee === meId ? 'you' : name(state.assignee)}`
                            : ' for anyone'}
                    </p>
                    <p
                        className={cn(
                            'text-sm font-semibold break-words',
                            state.status !== 'open' &&
                                'text-muted-foreground line-through',
                        )}
                    >
                        {title}
                    </p>
                </div>
                {state.status !== 'open' ? (
                    <button
                        type="button"
                        aria-label="Make small"
                        onClick={() => setOpen(false)}
                        className="rounded p-1 text-muted-foreground hover:bg-muted"
                    >
                        <ChevronDown className="size-4 rotate-180" />
                    </button>
                ) : (
                    mine && (
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <button
                                    type="button"
                                    aria-label="Task options"
                                    className="rounded p-1 text-muted-foreground hover:bg-muted"
                                >
                                    <MoreHorizontal className="size-4" />
                                </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                                <DropdownMenuItem
                                    className="text-red-600 focus:text-red-600"
                                    onSelect={() =>
                                        confirm('Cancel this task?') &&
                                        void run('cancel')
                                    }
                                >
                                    <X /> Cancel task
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    )
                )}
            </div>

            {details && (
                <p className="px-3 pt-1.5 pl-11 text-[13px] whitespace-pre-line text-muted-foreground">
                    {details}
                </p>
            )}

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 pt-2 pl-11 text-xs">
                {due && (
                    <span
                        className={cn(
                            'flex items-center gap-1',
                            state.status === 'open' &&
                                due.late &&
                                'font-medium text-red-600',
                            state.status === 'open' &&
                                due.soon &&
                                'font-medium text-amber-700 dark:text-amber-400',
                            state.status !== 'open' && 'text-muted-foreground',
                        )}
                    >
                        <CalendarDays className="size-3.5" /> {due.text}
                    </span>
                )}
                {state.volunteers.length > 0 && state.status === 'open' && (
                    <span className="flex items-center gap-1.5 text-muted-foreground">
                        <span className="flex -space-x-1.5">
                            {state.volunteers.slice(0, 4).map((id) => (
                                <Face
                                    key={id}
                                    name={names[id] ?? '?'}
                                    me={id === meId}
                                />
                            ))}
                        </span>
                        {state.volunteers.length === 1
                            ? `${name(state.volunteers[0])} ${state.volunteers[0] === meId ? 'are' : 'is'} on it`
                            : `${state.volunteers.length} on it`}
                    </span>
                )}
                {state.status === 'open' && state.volunteers.length === 0 && (
                    <span className="flex items-center gap-1 text-muted-foreground">
                        {state.assignee ? (
                            <UserRound className="size-3.5" />
                        ) : (
                            <Users className="size-3.5" />
                        )}
                        Nobody on it yet
                    </span>
                )}
            </div>

            {state.status === 'done' && (
                <div className="mx-3 mt-2 rounded-md bg-green-50 px-2.5 py-1.5 text-xs text-green-800 dark:bg-green-950 dark:text-green-200">
                    Done by {name(state.done_by)}
                    {state.done_at &&
                        `, ${new Date(state.done_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`}
                    {state.credited.length > 0 && (
                        <span className="mt-0.5 block font-medium">
                            <RemmyCoin className="-mt-0.5 mr-0.5 size-3.5 align-middle" />
                            +{POINTS.done + (onTime ? POINTS.onTime : 0)}
                            {state.credited.length > 1 ? ' each' : ''} for{' '}
                            {state.credited.map((id) => name(id)).join(', ')}
                            {earned && ' 🎉'}
                        </span>
                    )}
                </div>
            )}
            {state.status === 'cancelled' && (
                <p className="px-3 pt-2 pl-11 text-xs text-muted-foreground">
                    Cancelled
                </p>
            )}

            <div className="flex gap-2 p-3">
                {state.status === 'open' && (
                    <>
                        {onIt ? (
                            <Button
                                size="sm"
                                variant="outline"
                                className="h-8 flex-1"
                                disabled={!!busy}
                                onClick={() => void run('letgo')}
                            >
                                {busy === 'letgo' ? (
                                    <Loader2 className="animate-spin" />
                                ) : (
                                    <X />
                                )}{' '}
                                Let go
                            </Button>
                        ) : (
                            <Button
                                size="sm"
                                variant="outline"
                                className="h-8 flex-1"
                                disabled={!!busy}
                                onClick={() => void run('volunteer')}
                            >
                                {busy === 'volunteer' ? (
                                    <Loader2 className="animate-spin" />
                                ) : (
                                    <Hand />
                                )}{' '}
                                I’m on it
                            </Button>
                        )}
                        <Button
                            size="sm"
                            className="h-8 flex-1 bg-[#F07569] text-white hover:bg-[#E5665A]"
                            disabled={!!busy}
                            onClick={() => void run('done')}
                        >
                            {busy === 'done' ? (
                                <Loader2 className="animate-spin" />
                            ) : (
                                <Check />
                            )}{' '}
                            Done
                        </Button>
                    </>
                )}
                {state.status === 'done' &&
                    (mine || state.done_by === meId) && (
                        <Button
                            size="sm"
                            variant="ghost"
                            className="h-8"
                            disabled={!!busy}
                            onClick={() => void run('reopen')}
                        >
                            {busy === 'reopen' ? (
                                <Loader2 className="animate-spin" />
                            ) : (
                                <RotateCcw />
                            )}{' '}
                            Reopen
                        </Button>
                    )}
            </div>
        </div>
    );
}

/** Paperclip → Task: what needs doing, for whom, by when. */
export function TaskComposer({
    open,
    onOpenChange,
    people,
    meId,
    onSend,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    people: { id: number; name: string }[];
    meId: number;
    onSend: (task: {
        title: string;
        details: string;
        assignee: number | null;
        due: string | null;
    }) => void;
}) {
    const [title, setTitle] = useState('');
    const [details, setDetails] = useState('');
    const [assignee, setAssignee] = useState<number | null>(null);
    const [due, setDue] = useState('');
    const others = people.filter((p) => p.id !== meId);
    const quick = [
        ['Today', 0],
        ['Tomorrow', 1],
        ['In a week', 7],
    ] as const;
    const plus = (days: number) => {
        const d = new Date();
        d.setDate(d.getDate() + days);

        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };
    const reset = () => {
        setTitle('');
        setDetails('');
        setAssignee(null);
        setDue('');
    };

    return (
        <Dialog
            open={open}
            onOpenChange={(o) => {
                onOpenChange(o);

                if (!o) {
                    reset();
                }
            }}
        >
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>New task</DialogTitle>
                    <DialogDescription>
                        Anyone here can say they’re on it, and mark it done.
                    </DialogDescription>
                </DialogHeader>
                <form
                    id="new-task"
                    className="space-y-4"
                    onSubmit={(e) => {
                        e.preventDefault();

                        if (!title.trim()) {
                            return;
                        }

                        onSend({
                            title: title.trim(),
                            details: details.trim(),
                            assignee,
                            due: due || null,
                        });
                        reset();
                    }}
                >
                    <Input
                        autoFocus
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder="What needs doing?"
                        maxLength={200}
                        className="h-11 text-base"
                    />
                    <textarea
                        value={details}
                        onChange={(e) => setDetails(e.target.value)}
                        placeholder="Details (optional)"
                        maxLength={2000}
                        rows={2}
                        className="w-full resize-none rounded-md border bg-transparent px-3 py-2 text-sm"
                    />

                    <div className="space-y-1.5">
                        <p className="text-xs font-medium text-muted-foreground">
                            For
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                            {[
                                {
                                    id: null as number | null,
                                    name:
                                        others.length > 1
                                            ? 'Anyone'
                                            : 'Anyone here',
                                },
                                ...others,
                            ].map((p) => (
                                <button
                                    key={p.id ?? 'any'}
                                    type="button"
                                    onClick={() => setAssignee(p.id)}
                                    className={cn(
                                        'rounded-full border px-3 py-1 text-sm',
                                        assignee === p.id
                                            ? 'border-[#F07569] bg-[#F07569] text-white'
                                            : 'hover:bg-muted',
                                    )}
                                >
                                    {p.name}
                                </button>
                            ))}
                            <button
                                type="button"
                                onClick={() => setAssignee(meId)}
                                className={cn(
                                    'rounded-full border px-3 py-1 text-sm',
                                    assignee === meId
                                        ? 'border-[#F07569] bg-[#F07569] text-white'
                                        : 'hover:bg-muted',
                                )}
                            >
                                Me
                            </button>
                        </div>
                    </div>

                    <div className="space-y-1.5">
                        <p className="text-xs font-medium text-muted-foreground">
                            Due (optional)
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5">
                            {quick.map(([label, days]) => (
                                <button
                                    key={label}
                                    type="button"
                                    onClick={() =>
                                        setDue(
                                            due === plus(days)
                                                ? ''
                                                : plus(days),
                                        )
                                    }
                                    className={cn(
                                        'rounded-full border px-3 py-1 text-sm',
                                        due === plus(days)
                                            ? 'border-[#F07569] bg-[#F07569] text-white'
                                            : 'hover:bg-muted',
                                    )}
                                >
                                    {label}
                                </button>
                            ))}
                            <Input
                                type="date"
                                min={plus(0)}
                                value={due}
                                onChange={(e) => setDue(e.target.value)}
                                className="h-8 w-auto"
                                aria-label="Due date"
                            />
                        </div>
                    </div>
                </form>
                <DialogFooter>
                    <Button
                        variant="outline"
                        onClick={() => onOpenChange(false)}
                    >
                        Cancel
                    </Button>
                    <Button
                        type="submit"
                        form="new-task"
                        disabled={!title.trim()}
                        className="bg-[#F07569] text-white hover:bg-[#E5665A]"
                    >
                        <ListTodo /> Send task
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
