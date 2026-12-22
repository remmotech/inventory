import { Link } from '@inertiajs/react';
import { lastSeen } from '@/lib/when';

export type ActivityEntry = {
    id: number;
    at: string;
    user: string;
    action: string;
    type: string;
    label: string | null;
    changes: { field: string; from: unknown; to: unknown }[];
    note: string | null;
    url: string | null;
};

const NOUN: Record<string, string> = {
    item: 'item',
    sale: 'sale',
    rental: 'rental',
    reservation: 'reservation',
    tracker: 'tracker',
    customer: 'customer',
    category: 'category',
    location: 'location',
    user: 'person',
};

const VERB: Record<string, string> = {
    created: 'added',
    updated: 'changed',
    deleted: 'deleted',
    archived: 'archived',
    restored: 'restored',
    merged: 'merged into',
    stock_added: 'added stock to',
};

const DOT: Record<string, string> = {
    created: 'bg-emerald-500',
    deleted: 'bg-red-500',
    archived: 'bg-amber-500',
    restored: 'bg-sky-500',
    merged: 'bg-violet-500',
    stock_added: 'bg-emerald-500',
};

const show = (v: unknown): string => {
    if (v === null || v === undefined || v === '') {
        return '—';
    }

    return typeof v === 'object' ? JSON.stringify(v) : String(v as string);
};

/** One readable line per change: "Shiya changed item Dell dock · Quantity 5 → 4". */
export function ActivityList({
    entries,
    showSubject = true,
    empty = 'Nothing yet.',
}: {
    entries: ActivityEntry[];
    showSubject?: boolean;
    empty?: string;
}) {
    if (entries.length === 0) {
        return <p className="p-4 text-sm text-muted-foreground">{empty}</p>;
    }

    return (
        <ul className="divide-y">
            {entries.map((e) => {
                const subject = e.label ?? NOUN[e.type] ?? e.type;
                const verb = VERB[e.action] ?? e.action.replace('_', ' ');

                return (
                    <li key={e.id} className="flex gap-3 px-4 py-3">
                        <span
                            className={`mt-1.5 size-2 shrink-0 rounded-full ${DOT[e.action] ?? 'bg-muted-foreground/50'}`}
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                            <p className="text-sm">
                                <span className="font-medium">{e.user}</span>{' '}
                                {verb}
                                {showSubject ? (
                                    <>
                                        {' '}
                                        {NOUN[e.type] ?? e.type}{' '}
                                        {e.url ? (
                                            <Link
                                                href={e.url}
                                                className="font-medium underline-offset-2 hover:underline"
                                            >
                                                {subject}
                                            </Link>
                                        ) : (
                                            <span className="font-medium">
                                                {subject}
                                            </span>
                                        )}
                                    </>
                                ) : (
                                    ` this ${NOUN[e.type] ?? e.type}`
                                )}
                            </p>
                            {e.note && (
                                <p className="text-sm text-muted-foreground">
                                    {e.note}
                                </p>
                            )}
                            {e.changes.length > 0 && (
                                <ul className="space-y-0.5 text-xs text-muted-foreground">
                                    {e.changes.map((c) => (
                                        <li
                                            key={c.field}
                                            className="break-words"
                                        >
                                            <span className="text-foreground/80">
                                                {c.field}:
                                            </span>{' '}
                                            <span className="line-through decoration-muted-foreground/40">
                                                {show(c.from)}
                                            </span>{' '}
                                            → {show(c.to)}
                                        </li>
                                    ))}
                                </ul>
                            )}
                            <p className="text-xs text-muted-foreground">
                                {lastSeen(e.at)}
                            </p>
                        </div>
                    </li>
                );
            })}
        </ul>
    );
}
