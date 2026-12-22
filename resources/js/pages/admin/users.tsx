import { Head, router, useForm, usePage } from '@inertiajs/react';
import {
    Check,
    Copy,
    KeyRound,
    Loader2,
    Mail,
    Pencil,
    Plus,
    Send,
    ShieldCheck,
    Trash2,
    UserRound,
} from 'lucide-react';
import { useState } from 'react';
import { Field } from '@/components/inventory/fields';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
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

type AdminUser = {
    id: number;
    name: string;
    username: string | null;
    email: string;
    invite_pending: boolean;
    invite_expires_at: string | null;
    invite_expired: boolean;
    is_admin: boolean;
    role?: 'admin' | 'staff' | 'limited';
    two_factor: boolean;
    created_at: string | null;
    is_me: boolean;
};

type NewPassword = {
    email: string;
    password: string | null;
    created: boolean;
    username?: string;
    invite?: boolean;
    problem?: string | null;
} | null;

function AdminCheckbox({
    checked,
    onChange,
    disabled,
}: {
    checked: boolean;
    onChange: (v: boolean) => void;
    disabled?: boolean;
}) {
    return (
        <label className="flex items-start gap-2 text-sm">
            <input
                type="checkbox"
                className="mt-0.5 size-4"
                checked={checked}
                disabled={disabled}
                onChange={(e) => onChange(e.target.checked)}
            />
            <span>
                Admin
                <span className="block text-xs text-muted-foreground">
                    Can add, edit and remove users.
                </span>
            </span>
        </label>
    );
}

function AddUserDialog({
    open,
    onClose,
}: {
    open: boolean;
    onClose: () => void;
}) {
    const form = useForm({
        name: '',
        email: '',
        password: '',
        is_admin: false,
    });

    const submit = (e: React.FormEvent) => {
        e.preventDefault();
        form.post('/admin/users', {
            preserveScroll: true,
            onSuccess: () => {
                form.reset();
                onClose();
            },
        });
    };

    return (
        <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
            <DialogContent>
                <form onSubmit={submit} className="space-y-4">
                    <DialogHeader>
                        <DialogTitle>Add a user</DialogTitle>
                        <DialogDescription>
                            They can log in straight away — no email
                            confirmation needed.
                        </DialogDescription>
                    </DialogHeader>
                    <Field
                        label="Name"
                        htmlFor="new-name"
                        error={form.errors.name}
                    >
                        <Input
                            id="new-name"
                            value={form.data.name}
                            onChange={(e) =>
                                form.setData('name', e.target.value)
                            }
                            className="h-11"
                            required
                            autoFocus
                        />
                    </Field>
                    <Field
                        label="Email"
                        htmlFor="new-email"
                        error={form.errors.email}
                    >
                        <Input
                            id="new-email"
                            type="email"
                            value={form.data.email}
                            onChange={(e) =>
                                form.setData('email', e.target.value)
                            }
                            className="h-11"
                            required
                        />
                    </Field>
                    <Field
                        label="Password"
                        htmlFor="new-password"
                        error={form.errors.password}
                        hint="Leave empty to make one up — you’ll see it once to pass on."
                    >
                        <Input
                            id="new-password"
                            type="password"
                            autoComplete="new-password"
                            value={form.data.password}
                            onChange={(e) =>
                                form.setData('password', e.target.value)
                            }
                            className="h-11"
                        />
                    </Field>
                    <AdminCheckbox
                        checked={form.data.is_admin}
                        onChange={(v) => form.setData('is_admin', v)}
                    />
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button type="submit" disabled={form.processing}>
                            {form.processing ? (
                                <Loader2 className="animate-spin" />
                            ) : (
                                <Plus />
                            )}{' '}
                            Add user
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

function InviteDialog({
    open,
    onClose,
    emailReady,
    inviteDays,
}: {
    open: boolean;
    onClose: () => void;
    emailReady: boolean;
    inviteDays: number;
}) {
    const form = useForm({ email: '', name: '', is_admin: false });

    const submit = (e: React.FormEvent) => {
        e.preventDefault();
        form.post('/admin/users/invite', {
            preserveScroll: true,
            onSuccess: () => {
                form.reset();
                onClose();
            },
        });
    };

    return (
        <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
            <DialogContent>
                <form onSubmit={submit} className="space-y-4">
                    <DialogHeader>
                        <DialogTitle>Invite someone</DialogTitle>
                        <DialogDescription>
                            They get an email with the website and Android app
                            links and a one-time username and password (valid{' '}
                            {inviteDays} days). On first sign-in they choose
                            their own.
                        </DialogDescription>
                    </DialogHeader>
                    {!emailReady && (
                        <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                            Email isn’t set up on the server, so the login
                            details will be shown here for you to pass on.
                        </p>
                    )}
                    <Field
                        label="Email"
                        htmlFor="invite-email"
                        error={form.errors.email}
                    >
                        <Input
                            id="invite-email"
                            type="email"
                            value={form.data.email}
                            onChange={(e) =>
                                form.setData('email', e.target.value)
                            }
                            className="h-11"
                            required
                            autoFocus
                        />
                    </Field>
                    <Field
                        label="Name (optional)"
                        htmlFor="invite-name"
                        error={form.errors.name}
                        hint="Used in the email. They can change it when they set up."
                    >
                        <Input
                            id="invite-name"
                            value={form.data.name}
                            onChange={(e) =>
                                form.setData('name', e.target.value)
                            }
                            className="h-11"
                        />
                    </Field>
                    <AdminCheckbox
                        checked={form.data.is_admin}
                        onChange={(v) => form.setData('is_admin', v)}
                    />
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button type="submit" disabled={form.processing}>
                            {form.processing ? (
                                <Loader2 className="animate-spin" />
                            ) : (
                                <Mail />
                            )}{' '}
                            Send invite
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

function EditUserDialog({
    user,
    onClose,
}: {
    user: AdminUser;
    onClose: () => void;
}) {
    const form = useForm({
        name: user.name,
        email: user.email,
        is_admin: user.is_admin,
        access: user.is_admin ? 'admin' : (user.role ?? 'staff'),
    });
    const errors = form.errors as Record<string, string>;

    const submit = (e: React.FormEvent) => {
        e.preventDefault();
        form.transform(({ access, ...d }) => ({
            ...d,
            is_admin: access === 'admin',
            role: access === 'admin' ? 'staff' : access,
        }));
        form.put(`/admin/users/${user.id}`, {
            preserveScroll: true,
            onSuccess: onClose,
        });
    };

    return (
        <Dialog open onOpenChange={(o) => !o && onClose()}>
            <DialogContent>
                <form onSubmit={submit} className="space-y-4">
                    <DialogHeader>
                        <DialogTitle>Edit {user.name}</DialogTitle>
                    </DialogHeader>
                    <Field label="Name" htmlFor="edit-name" error={errors.name}>
                        <Input
                            id="edit-name"
                            value={form.data.name}
                            onChange={(e) =>
                                form.setData('name', e.target.value)
                            }
                            className="h-11"
                            required
                        />
                    </Field>
                    <Field
                        label="Email"
                        htmlFor="edit-email"
                        error={errors.email}
                    >
                        <Input
                            id="edit-email"
                            type="email"
                            value={form.data.email}
                            onChange={(e) =>
                                form.setData('email', e.target.value)
                            }
                            className="h-11"
                            required
                        />
                    </Field>
                    <fieldset className="space-y-2">
                        <legend className="mb-1 text-sm font-medium">
                            Access
                        </legend>
                        {(
                            [
                                [
                                    'admin',
                                    'Admin',
                                    'Everything, plus users, settings for everyone and the admin pages.',
                                ],
                                [
                                    'staff',
                                    'Staff',
                                    'Everything except the admin pages.',
                                ],
                                [
                                    'limited',
                                    'Limited',
                                    'Scan, rent out, take back, sell and count. Can’t delete things, change prices, apply counts or see Reports.',
                                ],
                            ] as const
                        ).map(([value, label, hint]) => (
                            <label
                                key={value}
                                className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 has-checked:border-[#F07569] has-checked:bg-[#F07569]/5"
                            >
                                <input
                                    type="radio"
                                    name="access"
                                    value={value}
                                    checked={form.data.access === value}
                                    onChange={() =>
                                        form.setData('access', value)
                                    }
                                    className="mt-1 accent-[#F07569]"
                                />
                                <span>
                                    <span className="block text-sm font-medium">
                                        {label}
                                    </span>
                                    <span className="block text-xs text-muted-foreground">
                                        {hint}
                                    </span>
                                </span>
                            </label>
                        ))}
                    </fieldset>
                    {errors.is_admin && (
                        <p className="text-sm text-red-600">
                            {errors.is_admin}
                        </p>
                    )}
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button type="submit" disabled={form.processing}>
                            {form.processing && (
                                <Loader2 className="animate-spin" />
                            )}{' '}
                            Save
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

function ResetPasswordDialog({
    user,
    onClose,
}: {
    user: AdminUser;
    onClose: () => void;
}) {
    const form = useForm({ password: '' });

    const submit = (e: React.FormEvent) => {
        e.preventDefault();
        form.post(`/admin/users/${user.id}/password`, {
            preserveScroll: true,
            onSuccess: onClose,
        });
    };

    return (
        <Dialog open onOpenChange={(o) => !o && onClose()}>
            <DialogContent>
                <form onSubmit={submit} className="space-y-4">
                    <DialogHeader>
                        <DialogTitle>New password for {user.name}</DialogTitle>
                        <DialogDescription>
                            Their old password stops working. They can change
                            this one under Settings → Password.
                        </DialogDescription>
                    </DialogHeader>
                    <Field
                        label="New password"
                        htmlFor="reset-password"
                        error={form.errors.password}
                        hint="Leave empty to make one up — you’ll see it once."
                    >
                        <Input
                            id="reset-password"
                            type="password"
                            autoComplete="new-password"
                            value={form.data.password}
                            onChange={(e) =>
                                form.setData('password', e.target.value)
                            }
                            className="h-11"
                            autoFocus
                        />
                    </Field>
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button type="submit" disabled={form.processing}>
                            {form.processing ? (
                                <Loader2 className="animate-spin" />
                            ) : (
                                <KeyRound />
                            )}{' '}
                            Set password
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

function PasswordNotice({ info }: { info: NonNullable<NewPassword> }) {
    const [copied, setCopied] = useState(false);

    if (info.invite) {
        const text = `Website: ${window.location.origin}/login\nUsername: ${info.username}\nPassword: ${info.password}`;

        return (
            <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
                <p>
                    Invited <b>{info.email}</b>, but no email went out
                    {info.problem ? ` (${info.problem})` : ''}. Pass on these
                    one-time details; they’re shown only now:
                </p>
                <pre className="rounded bg-background px-3 py-2 font-mono text-sm whitespace-pre-wrap text-foreground">
                    {text}
                </pre>
                <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                        void navigator.clipboard
                            ?.writeText(text)
                            .then(() => setCopied(true));
                    }}
                >
                    {copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy'}
                </Button>
            </div>
        );
    }

    if (!info.password) {
        return (
            <div className="rounded-lg border border-green-300 bg-green-50 px-4 py-3 text-sm text-green-900 dark:border-green-900 dark:bg-green-950 dark:text-green-100">
                {info.created
                    ? `Added ${info.email} with the password you typed.`
                    : `New password set for ${info.email}.`}
            </div>
        );
    }

    return (
        <div className="space-y-2 rounded-lg border border-green-300 bg-green-50 px-4 py-3 text-sm text-green-900 dark:border-green-900 dark:bg-green-950 dark:text-green-100">
            <p>
                {info.created ? 'Added' : 'New password for'}{' '}
                <b>{info.email}</b>. Give them this password — it’s shown only
                now:
            </p>
            <div className="flex flex-wrap items-center gap-2">
                <code className="rounded bg-background px-3 py-1.5 font-mono text-base text-foreground">
                    {info.password}
                </code>
                <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                        void navigator.clipboard
                            ?.writeText(info.password ?? '')
                            .then(() => setCopied(true));
                    }}
                >
                    {copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy'}
                </Button>
            </div>
        </div>
    );
}

export default function AdminUsers({
    users,
    newPassword,
    emailReady,
    inviteDays,
}: {
    users: AdminUser[];
    newPassword: NewPassword;
    emailReady: boolean;
    inviteDays: number;
}) {
    const [adding, setAdding] = useState(false);
    const [inviting, setInviting] = useState(false);
    const [resending, setResending] = useState<number | null>(null);

    const resend = (u: AdminUser) => {
        if (
            confirm(
                `Send ${u.name} a new invite? The one-time login in their earlier email stops working.`,
            )
        ) {
            setResending(u.id);
            router.post(
                `/admin/users/${u.id}/invite`,
                {},
                {
                    preserveScroll: true,
                    onFinish: () => setResending(null),
                },
            );
        }
    };
    const [editing, setEditing] = useState<AdminUser | null>(null);
    const [resetting, setResetting] = useState<AdminUser | null>(null);
    const errors = usePage().props.errors as Record<string, string>;

    const remove = (u: AdminUser) => {
        if (
            confirm(
                `Remove ${u.name} (${u.email})? They won’t be able to log in. Their past alerts are removed; items, rentals and sales stay.`,
            )
        ) {
            router.delete(`/admin/users/${u.id}`, { preserveScroll: true });
        }
    };

    return (
        <>
            <Head title="Users" />
            <PageShell className="mx-0 max-w-none p-0 md:p-0">
                <PageHeader
                    title="Users"
                    description="Who can log in to the inventory app."
                    actions={
                        <div className="flex flex-wrap gap-2">
                            <Button onClick={() => setInviting(true)}>
                                <Mail /> Invite
                            </Button>
                            <Button
                                variant="outline"
                                onClick={() => setAdding(true)}
                            >
                                <Plus /> Add user
                            </Button>
                        </div>
                    }
                />

                {newPassword && <PasswordNotice info={newPassword} />}
                {(errors.user || errors.is_admin) && (
                    <p className="text-sm text-red-600">
                        {errors.user ?? errors.is_admin}
                    </p>
                )}

                <Panel>
                    <ul className="divide-y">
                        {users.map((u) => (
                            <li
                                key={u.id}
                                className="flex flex-wrap items-center gap-3 px-4 py-3"
                            >
                                <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                                    {u.is_admin ? (
                                        <ShieldCheck className="size-4" />
                                    ) : (
                                        <UserRound className="size-4" />
                                    )}
                                </div>
                                <div className="min-w-0 flex-1">
                                    <p className="truncate font-medium">
                                        {u.name}
                                        {u.is_me && (
                                            <span className="font-normal text-muted-foreground">
                                                {' '}
                                                (you)
                                            </span>
                                        )}
                                    </p>
                                    <p className="truncate text-sm text-muted-foreground">
                                        {u.username ? `@${u.username} · ` : ''}
                                        {u.email}
                                    </p>
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                    {u.is_admin && (
                                        <span className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary">
                                            Admin
                                        </span>
                                    )}
                                    {u.role === 'limited' && (
                                        <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                                            Limited
                                        </span>
                                    )}
                                    {u.two_factor && (
                                        <span className="rounded-full bg-muted px-2 py-0.5">
                                            2FA
                                        </span>
                                    )}
                                    {u.invite_pending && (
                                        <span
                                            className={`rounded-full px-2 py-0.5 font-medium ${u.invite_expired ? 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'}`}
                                            title={
                                                u.invite_expires_at
                                                    ? `One-time login ${u.invite_expired ? 'expired' : 'works until'} ${new Date(u.invite_expires_at).toLocaleDateString()}`
                                                    : undefined
                                            }
                                        >
                                            {u.invite_expired
                                                ? 'Invite expired'
                                                : 'Invite pending'}
                                        </span>
                                    )}
                                </div>
                                <div className="flex gap-1">
                                    {u.invite_pending && (
                                        <Button
                                            size="icon"
                                            variant="ghost"
                                            title="Send a new invite"
                                            aria-label={`Send ${u.name} a new invite`}
                                            disabled={resending === u.id}
                                            onClick={() => resend(u)}
                                        >
                                            {resending === u.id ? (
                                                <Loader2 className="animate-spin" />
                                            ) : (
                                                <Send />
                                            )}
                                        </Button>
                                    )}
                                    <Button
                                        size="icon"
                                        variant="ghost"
                                        aria-label={`Edit ${u.name}`}
                                        onClick={() => setEditing(u)}
                                    >
                                        <Pencil />
                                    </Button>
                                    <Button
                                        size="icon"
                                        variant="ghost"
                                        aria-label={`New password for ${u.name}`}
                                        onClick={() => setResetting(u)}
                                    >
                                        <KeyRound />
                                    </Button>
                                    {!u.is_me && (
                                        <Button
                                            size="icon"
                                            variant="ghost"
                                            className="text-red-600"
                                            aria-label={`Remove ${u.name}`}
                                            onClick={() => remove(u)}
                                        >
                                            <Trash2 />
                                        </Button>
                                    )}
                                </div>
                            </li>
                        ))}
                    </ul>
                </Panel>
            </PageShell>

            <AddUserDialog open={adding} onClose={() => setAdding(false)} />
            <InviteDialog
                open={inviting}
                onClose={() => setInviting(false)}
                emailReady={emailReady}
                inviteDays={inviteDays}
            />
            {editing && (
                <EditUserDialog
                    user={editing}
                    onClose={() => setEditing(null)}
                />
            )}
            {resetting && (
                <ResetPasswordDialog
                    user={resetting}
                    onClose={() => setResetting(null)}
                />
            )}
        </>
    );
}

AdminUsers.layout = {
    breadcrumbs: [
        { title: 'Settings', href: '/settings/profile' },
        { title: 'Users', href: '/admin/users' },
    ],
};
