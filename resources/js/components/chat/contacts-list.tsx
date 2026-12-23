import { Link } from '@inertiajs/react';
import {
    Building2,
    Lock,
    Mail,
    MessageSquare,
    Phone,
    Search,
    Video,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ChatAvatar } from '@/components/chat/conversation';
import { ProfileSheet } from '@/components/chat/profile-sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { startCall } from '@/lib/calls';
import { useOnline } from '@/lib/chat-live';
import { xsrf } from '@/lib/e2e';

export type ContactPerson = {
    id: number;
    name: string;
    last_seen_at: string | null;
    direct_id: number | null;
};
type Customer = {
    id: number;
    name: string;
    email: string | null;
    phone: string | null;
    address: string | null;
};

function seen(at: string | null) {
    if (!at) {
        return 'Not seen yet';
    }

    const mins = Math.round((Date.now() - new Date(at).getTime()) / 60000);

    if (mins < 60) {
        return `Last seen ${Math.max(1, mins)} min ago`;
    }

    if (mins < 60 * 24) {
        return `Last seen ${Math.round(mins / 60)} h ago`;
    }

    return `Last seen ${new Date(at).toLocaleDateString([], { month: 'short', day: 'numeric' })}`;
}

/** Call someone: in your direct chat with them (started now if you've never messaged). */
async function call(p: ContactPerson, media: 'audio' | 'video') {
    try {
        let id = p.direct_id;

        if (!id) {
            const res = await fetch(`/chat/with/${p.id}/start`, {
                method: 'POST',
                headers: {
                    Accept: 'application/json',
                    'X-XSRF-TOKEN': xsrf(),
                    'X-Requested-With': 'XMLHttpRequest',
                },
                credentials: 'same-origin',
            });

            if (!res.ok) {
                throw new Error('The call didn’t start.');
            }

            id = ((await res.json()) as { id: number }).id;
            p.direct_id = id;
        }

        await startCall(id, { id: p.id, name: p.name }, media);
    } catch (e) {
        toast.error(e instanceof Error ? e.message : 'The call didn’t start.');
    }
}

/**
 * Contacts: the team (online first; message, voice or video call, secure chat; tap for
 * their profile) and customers (call or email them; open the customer).
 */
export function ContactsList({ people }: { people: ContactPerson[] }) {
    const online = useOnline();
    const [q, setQ] = useState('');
    const [customers, setCustomers] = useState<Customer[] | null>(null);
    const [profile, setProfile] = useState<number | null>(null);
    const seq = useRef(0);

    const team = people
        .filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()))
        .sort(
            (a, b) =>
                Number(online.has(b.id)) - Number(online.has(a.id)) ||
                a.name.localeCompare(b.name),
        );

    // Customers: searched on the server (only the first 30 without a search).
    useEffect(() => {
        const n = ++seq.current;
        const t = window.setTimeout(
            () => {
                fetch(`/chat/contacts?search=${encodeURIComponent(q.trim())}`, {
                    headers: { Accept: 'application/json' },
                    credentials: 'same-origin',
                })
                    .then((r) => (r.ok ? r.json() : Promise.reject(r)))
                    .then((d: { contacts: Customer[] }) => {
                        if (n === seq.current) {
                            setCustomers(d.contacts);
                        }
                    })
                    .catch(() => n === seq.current && setCustomers([]));
            },
            q ? 250 : 0,
        );

        return () => window.clearTimeout(t);
    }, [q]);

    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <div className="border-b p-2">
                <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                        value={q}
                        onChange={(e) => setQ(e.target.value)}
                        placeholder="Search team and customers"
                        className="h-9 pl-8"
                    />
                </div>
            </div>
            <ul className="min-h-0 flex-1 overflow-y-auto">
                <li className="sticky top-0 z-10 bg-muted/80 px-3 py-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase backdrop-blur">
                    Team · {team.length}
                </li>
                {team.map((p) => (
                    <li
                        key={`u${p.id}`}
                        className="flex items-center gap-1 border-b px-2 py-1.5"
                    >
                        <button
                            type="button"
                            onClick={() => setProfile(p.id)}
                            className="flex min-w-0 flex-1 items-center gap-3 rounded-md px-1 py-1 text-left hover:bg-muted/60"
                        >
                            <ChatAvatar
                                name={p.name}
                                online={online.has(p.id)}
                                className="size-9"
                            />
                            <span className="min-w-0">
                                <span className="block truncate text-sm font-medium">
                                    {p.name}
                                </span>
                                <span className="block truncate text-xs text-muted-foreground">
                                    {online.has(p.id) ? (
                                        <span className="text-emerald-600">
                                            Online
                                        </span>
                                    ) : (
                                        seen(p.last_seen_at)
                                    )}
                                </span>
                            </span>
                        </button>
                        <Button
                            variant="ghost"
                            size="icon"
                            asChild
                            aria-label={`Message ${p.name}`}
                            title="Message"
                        >
                            <Link href={`/chat/with/${p.id}`}>
                                <MessageSquare />
                            </Link>
                        </Button>
                        <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Voice call ${p.name}`}
                            title="Voice call"
                            onClick={() => void call(p, 'audio')}
                        >
                            <Phone />
                        </Button>
                        <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Video call ${p.name}`}
                            title="Video call"
                            onClick={() => void call(p, 'video')}
                        >
                            <Video />
                        </Button>
                        <Button
                            variant="ghost"
                            size="icon"
                            asChild
                            aria-label={`Secure chat with ${p.name}`}
                            title="Secure chat (end-to-end, disappearing)"
                            className="hidden sm:inline-flex"
                        >
                            <Link href={`/chat/secure/${p.id}`}>
                                <Lock />
                            </Link>
                        </Button>
                    </li>
                ))}
                {team.length === 0 && (
                    <li className="px-3 py-3 text-sm text-muted-foreground">
                        {q ? 'Nobody on the team matches.' : 'Nobody else yet.'}
                    </li>
                )}

                <li className="sticky top-0 z-10 bg-muted/80 px-3 py-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase backdrop-blur">
                    Customers
                    {customers
                        ? ` · ${customers.length}${customers.length === 30 ? '+' : ''}`
                        : ''}
                </li>
                {customers === null && (
                    <li className="px-3 py-3 text-sm text-muted-foreground">
                        Loading…
                    </li>
                )}
                {customers?.map((c) => (
                    <li
                        key={`c${c.id}`}
                        className="flex items-center gap-1 border-b px-2 py-1.5"
                    >
                        <Link
                            href={`/customers/${c.id}`}
                            className="flex min-w-0 flex-1 items-center gap-3 rounded-md px-1 py-1 hover:bg-muted/60"
                        >
                            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300">
                                <Building2 className="size-4" />
                            </span>
                            <span className="min-w-0">
                                <span className="block truncate text-sm font-medium">
                                    {c.name}
                                </span>
                                <span className="block truncate text-xs text-muted-foreground">
                                    {c.phone ||
                                        c.email ||
                                        c.address ||
                                        'No contact details'}
                                </span>
                            </span>
                        </Link>
                        {c.phone && (
                            <Button
                                variant="ghost"
                                size="icon"
                                asChild
                                aria-label={`Call ${c.name}`}
                                title={`Call ${c.phone}`}
                            >
                                <a
                                    href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}
                                >
                                    <Phone />
                                </a>
                            </Button>
                        )}
                        {c.email && (
                            <Button
                                variant="ghost"
                                size="icon"
                                asChild
                                aria-label={`Email ${c.name}`}
                                title={`Email ${c.email}`}
                            >
                                <a href={`mailto:${c.email}`}>
                                    <Mail />
                                </a>
                            </Button>
                        )}
                    </li>
                ))}
                {customers?.length === 0 && (
                    <li className="px-3 py-3 text-sm text-muted-foreground">
                        {q ? 'No customers match.' : 'No customers yet.'}
                    </li>
                )}
            </ul>

            <ProfileSheet
                userId={profile}
                online={profile ? online.has(profile) : false}
                onClose={() => setProfile(null)}
            />
        </div>
    );
}
