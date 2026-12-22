import { Link } from '@inertiajs/react';
import {
    ChevronRight,
    Copy,
    Mail,
    MapPin,
    MessageSquare,
    Phone,
    Search,
    UserRound,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export type Contact = {
    id: number;
    name: string;
    email: string | null;
    phone: string | null;
    address: string | null;
};

/** A contact card (the details travel end-to-end encrypted, like a message). */
export type ContactPayload = { v: 1; contact: Contact };

const str = (v: unknown, max: number) =>
    typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;

export function parseContact(
    text: string | null | undefined,
): ContactPayload | null {
    if (!text || !text.startsWith('{')) {
        return null;
    }

    try {
        const p = JSON.parse(text) as {
            v?: number;
            contact?: Partial<Contact>;
        };
        const name = str(p?.contact?.name, 200);

        if (p?.v !== 1 || !name) {
            return null;
        }

        return {
            v: 1,
            contact: {
                id: Number(p.contact?.id) || 0,
                name,
                email: str(p.contact?.email, 200),
                phone: str(p.contact?.phone, 60),
                address: str(p.contact?.address, 500),
            },
        };
    } catch {
        return null;
    }
}

export function contactPayload(c: Contact): ContactPayload {
    return {
        v: 1,
        contact: {
            id: c.id,
            name: c.name,
            email: c.email || null,
            phone: c.phone || null,
            address: c.address || null,
        },
    };
}

function initials(name: string) {
    const parts = name.split(/\s+/).filter(Boolean);

    return (
        (parts[0]?.[0] ?? '') + (parts.length > 1 ? parts.at(-1)![0] : '')
    ).toUpperCase();
}

function Avatar({ name, className }: { name: string; className?: string }) {
    return (
        <span
            className={cn(
                'flex shrink-0 items-center justify-center rounded-full bg-[#F07569] font-semibold text-white',
                className,
            )}
        >
            {initials(name) || <UserRound className="size-1/2" />}
        </span>
    );
}

const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;
const smsHref = (phone: string) => `sms:${phone.replace(/[^\d+]/g, '')}`;
const mapsHref = (address: string) =>
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;

/** Paperclip → Contact: search the app's customers and pick one to send. */
export function ContactPicker({
    open,
    onOpenChange,
    onPick,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onPick: (c: Contact) => void;
}) {
    const [search, setSearch] = useState('');
    const [contacts, setContacts] = useState<Contact[] | null>(null);
    const seq = useRef(0);

    useEffect(() => {
        if (!open) {
            return;
        }

        const n = ++seq.current;
        const t = window.setTimeout(
            () => {
                fetch(
                    `/chat/contacts?search=${encodeURIComponent(search.trim())}`,
                    {
                        headers: { Accept: 'application/json' },
                        credentials: 'same-origin',
                    },
                )
                    .then((r) => (r.ok ? r.json() : Promise.reject(r)))
                    .then((d: { contacts: Contact[] }) => {
                        if (n === seq.current) {
                            setContacts(d.contacts);
                        }
                    })
                    .catch(() => {
                        if (n === seq.current) {
                            setContacts([]);
                            toast.error('Couldn’t load contacts.');
                        }
                    });
            },
            search ? 250 : 0,
        );

        return () => window.clearTimeout(t);
    }, [open, search]);

    useEffect(() => {
        if (!open) {
            setSearch('');
            setContacts(null);
        }
    }, [open]);

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[85dvh] flex-col gap-3 sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>Send a contact</DialogTitle>
                    <DialogDescription>
                        Pick a customer to share in this chat.
                    </DialogDescription>
                </DialogHeader>
                <div className="relative">
                    <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                        autoFocus
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search by name, phone or email"
                        className="pl-9"
                    />
                </div>
                <ul className="-mx-2 min-h-0 flex-1 overflow-y-auto">
                    {contacts === null && (
                        <li className="px-2 py-6 text-center text-sm text-muted-foreground">
                            Loading…
                        </li>
                    )}
                    {contacts?.length === 0 && (
                        <li className="px-2 py-6 text-center text-sm text-muted-foreground">
                            {search
                                ? 'No customers match that.'
                                : 'No customers yet.'}
                        </li>
                    )}
                    {contacts?.map((c) => (
                        <li key={c.id}>
                            <button
                                type="button"
                                onClick={() => onPick(c)}
                                className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-muted"
                            >
                                <Avatar name={c.name} className="size-10" />
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate text-sm font-medium">
                                        {c.name}
                                    </span>
                                    <span className="block truncate text-xs text-muted-foreground">
                                        {[c.phone, c.email]
                                            .filter(Boolean)
                                            .join(' · ') || 'No phone or email'}
                                    </span>
                                </span>
                            </button>
                        </li>
                    ))}
                </ul>
            </DialogContent>
        </Dialog>
    );
}

function DetailRow({
    icon: Icon,
    label,
    value,
    href,
    external,
    actions,
}: {
    icon: typeof Phone;
    label: string;
    value: string;
    href: string;
    external?: boolean;
    actions?: React.ReactNode;
}) {
    return (
        <div className="flex items-center gap-3 rounded-lg border p-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#F07569]/10 text-[#D45F54]">
                <Icon className="size-4" />
            </span>
            <a
                href={href}
                {...(external
                    ? { target: '_blank', rel: 'noopener noreferrer' }
                    : {})}
                className="min-w-0 flex-1"
            >
                <span className="block text-xs text-muted-foreground">
                    {label}
                </span>
                <span className="block text-sm break-words whitespace-pre-line text-[#D45F54]">
                    {value}
                </span>
            </a>
            {actions}
            <button
                type="button"
                aria-label={`Copy ${label.toLowerCase()}`}
                onClick={() =>
                    void navigator.clipboard
                        ?.writeText(value)
                        .then(() => toast.success('Copied.'))
                }
                className="rounded-full p-2 text-muted-foreground hover:bg-muted"
            >
                <Copy className="size-4" />
            </button>
        </div>
    );
}

/** Tapping a contact card: everything on it, with call / text / email / map. */
export function ContactDetails({
    contact,
    onClose,
}: {
    contact: Contact;
    onClose: () => void;
}) {
    return (
        <Dialog open onOpenChange={(o) => !o && onClose()}>
            <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
                <DialogHeader className="items-center text-center">
                    <Avatar name={contact.name} className="size-20 text-2xl" />
                    <DialogTitle className="pt-2 text-xl">
                        {contact.name}
                    </DialogTitle>
                    <DialogDescription>Contact</DialogDescription>
                </DialogHeader>

                {contact.phone && (
                    <div className="grid grid-cols-2 gap-2">
                        <a
                            href={telHref(contact.phone)}
                            className="flex flex-col items-center gap-1 rounded-lg bg-[#F07569]/10 py-2.5 text-sm font-medium text-[#D45F54]"
                        >
                            <Phone className="size-5" /> Call
                        </a>
                        <a
                            href={smsHref(contact.phone)}
                            className="flex flex-col items-center gap-1 rounded-lg bg-[#F07569]/10 py-2.5 text-sm font-medium text-[#D45F54]"
                        >
                            <MessageSquare className="size-5" /> Text
                        </a>
                    </div>
                )}

                <div className="space-y-2">
                    {contact.phone && (
                        <DetailRow
                            icon={Phone}
                            label="Phone"
                            value={contact.phone}
                            href={telHref(contact.phone)}
                        />
                    )}
                    {contact.email && (
                        <DetailRow
                            icon={Mail}
                            label="Email"
                            value={contact.email}
                            href={`mailto:${contact.email}`}
                        />
                    )}
                    {contact.address && (
                        <DetailRow
                            icon={MapPin}
                            label="Address"
                            value={contact.address}
                            href={mapsHref(contact.address)}
                            external
                        />
                    )}
                    {!contact.phone && !contact.email && !contact.address && (
                        <p className="text-center text-sm text-muted-foreground">
                            No phone, email or address on this contact.
                        </p>
                    )}
                </div>

                {contact.id > 0 && (
                    <Link
                        href={`/customers/${contact.id}`}
                        className="flex items-center justify-between rounded-lg border p-3 text-sm font-medium hover:bg-muted"
                    >
                        Open in Customers
                        <ChevronRight className="size-4 text-muted-foreground" />
                    </Link>
                )}
            </DialogContent>
        </Dialog>
    );
}

/** The card in the chat bubble. */
export function ContactCard({
    payload,
    mine,
}: {
    payload: ContactPayload;
    mine: boolean;
}) {
    const [open, setOpen] = useState(false);
    const c = payload.contact;

    return (
        <div className="w-60 max-w-full py-0.5">
            <button
                type="button"
                onClick={() => setOpen(true)}
                className={cn(
                    'flex w-full items-center gap-3 rounded-lg p-2.5 text-left',
                    mine ? 'bg-white/15' : 'bg-background/70',
                )}
            >
                <Avatar
                    name={c.name}
                    className={cn('size-10', mine && 'bg-white/25')}
                />
                <span className="min-w-0 flex-1 text-sm">
                    <span className="block truncate font-medium">{c.name}</span>
                    <span className="block truncate text-xs opacity-80">
                        {c.phone || c.email || 'Contact'}
                    </span>
                </span>
            </button>
            <button
                type="button"
                onClick={() => setOpen(true)}
                className={cn(
                    'mt-1.5 flex w-full items-center justify-center gap-1.5 rounded-lg py-1.5 text-sm font-medium',
                    mine ? 'bg-white/20' : 'bg-[#F07569]/10 text-[#D45F54]',
                )}
            >
                <UserRound className="size-3.5" /> View contact
            </button>
            {open && (
                <ContactDetails contact={c} onClose={() => setOpen(false)} />
            )}
        </div>
    );
}
