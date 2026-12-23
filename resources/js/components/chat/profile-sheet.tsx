import { Link } from '@inertiajs/react';
import { ListTodo, Loader2, Mail, MessageCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { RemmyCoin } from '@/components/points/remmy-coin';
import { lastSeen } from '@/lib/when';

type Profile = {
    id: number;
    name: string;
    username: string | null;
    email: string;
    role: string;
    last_seen_at: string | null;
    member_since: string | null;
    points: number;
    this_week: number;
    tasks_done: number;
    open_tasks: number;
    badges: { key: string; title: string; emoji: string; hint: string }[];
    is_me: boolean;
};

function initials(name: string) {
    const p = name.split(/\s+/).filter(Boolean);

    return (
        (
            (p[0]?.[0] ?? '') + (p.length > 1 ? p.at(-1)![0] : '')
        ).toUpperCase() || '?'
    );
}

/** Tap someone in a chat: who they are, their points and badges. */
export function ProfileSheet({
    userId,
    online,
    onClose,
}: {
    userId: number | null;
    online?: boolean;
    onClose: () => void;
}) {
    const [p, setP] = useState<Profile | null>(null);
    const [error, setError] = useState(false);

    useEffect(() => {
        if (!userId) {
            return;
        }

        setP(null);
        setError(false);
        fetch(`/people/${userId}`, {
            headers: { Accept: 'application/json' },
            credentials: 'same-origin',
        })
            .then((r) => (r.ok ? r.json() : Promise.reject(r)))
            .then(setP)
            .catch(() => setError(true));
    }, [userId]);

    return (
        <Dialog open={userId !== null} onOpenChange={(o) => !o && onClose()}>
            <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-sm">
                {!p ? (
                    <div className="flex h-40 items-center justify-center text-sm text-muted-foreground">
                        <DialogTitle className="sr-only">Profile</DialogTitle>
                        {error ? (
                            'Couldn’t load this profile.'
                        ) : (
                            <Loader2 className="size-6 animate-spin" />
                        )}
                    </div>
                ) : (
                    <>
                        <DialogHeader className="items-center text-center">
                            <span className="relative flex size-20 items-center justify-center rounded-full bg-[#F07569] text-2xl font-semibold text-white">
                                {initials(p.name)}
                                {online && (
                                    <span className="absolute right-1 bottom-1 size-4 rounded-full bg-emerald-500 ring-2 ring-background" />
                                )}
                            </span>
                            <DialogTitle className="pt-2 text-xl">
                                {p.name}
                            </DialogTitle>
                            <DialogDescription>
                                {[p.username && `@${p.username}`, p.role]
                                    .filter(Boolean)
                                    .join(' · ')}
                                <br />
                                {online
                                    ? 'Online now'
                                    : p.last_seen_at
                                      ? `Last seen ${lastSeen(p.last_seen_at)}`
                                      : null}
                            </DialogDescription>
                        </DialogHeader>

                        <div className="grid grid-cols-3 gap-2 text-center">
                            <div className="rounded-xl bg-pink-50 p-2.5 dark:bg-pink-950/50">
                                <p className="flex items-center justify-center gap-1 text-lg font-semibold text-pink-700 tabular-nums dark:text-pink-300">
                                    <RemmyCoin className="size-4" /> {p.points}
                                </p>
                                <p className="text-[11px] text-muted-foreground">
                                    Remmies
                                </p>
                            </div>
                            <div className="rounded-xl bg-muted p-2.5">
                                <p className="text-lg font-semibold tabular-nums">
                                    {p.tasks_done}
                                </p>
                                <p className="text-[11px] text-muted-foreground">
                                    tasks done
                                </p>
                            </div>
                            <div className="rounded-xl bg-muted p-2.5">
                                <p className="text-lg font-semibold tabular-nums">
                                    {p.open_tasks}
                                </p>
                                <p className="text-[11px] text-muted-foreground">
                                    on it now
                                </p>
                            </div>
                        </div>
                        {p.this_week > 0 && (
                            <p className="-mt-2 text-center text-xs text-muted-foreground">
                                +{p.this_week} this week
                            </p>
                        )}

                        {p.badges.length > 0 && (
                            <div className="space-y-1.5">
                                <p className="text-xs font-medium text-muted-foreground">
                                    Badges
                                </p>
                                <div className="flex flex-wrap gap-1.5">
                                    {p.badges.map((b) => (
                                        <span
                                            key={b.key}
                                            title={b.hint}
                                            className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
                                        >
                                            {b.emoji} {b.title}
                                        </span>
                                    ))}
                                </div>
                            </div>
                        )}

                        <div className="grid gap-2">
                            {!p.is_me ? (
                                <>
                                    <Button asChild>
                                        <Link href={`/chat/with/${p.id}`}>
                                            <MessageCircle /> Message
                                        </Link>
                                    </Button>
                                    <Button variant="outline" asChild>
                                        <a href={`mailto:${p.email}`}>
                                            <Mail /> {p.email}
                                        </a>
                                    </Button>
                                </>
                            ) : (
                                <Button variant="outline" asChild>
                                    <Link href="/points">
                                        <ListTodo /> My Remmies and badges
                                    </Link>
                                </Button>
                            )}
                        </div>
                        {p.member_since && (
                            <p className="text-center text-[11px] text-muted-foreground">
                                Member since{' '}
                                {new Date(
                                    `${p.member_since}T00:00:00`,
                                ).toLocaleDateString(undefined, {
                                    month: 'long',
                                    year: 'numeric',
                                })}
                            </p>
                        )}
                    </>
                )}
            </DialogContent>
        </Dialog>
    );
}
