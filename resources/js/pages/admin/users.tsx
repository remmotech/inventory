import { Head, router, useForm, usePage } from '@inertiajs/react';
import {
    Check,
    Copy,
    KeyRound,
    Loader2,
    Pencil,
    Plus,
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
    email: string;
    is_admin: boolean;
    two_factor: boolean;
    created_at: string | null;
    is_me: boolean;
};

type NewPassword = {
    email: string;
    password: string | null;
    created: boolean;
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
    });
    const errors = form.errors as Record<string, string>;

    const submit = (e: React.FormEvent) => {
        e.preventDefault();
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
                    <AdminCheckbox
                        checked={form.data.is_admin}
                        onChange={(v) => form.setData('is_admin', v)}
                    />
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
}: {
    users: AdminUser[];
    newPassword: NewPassword;
}) {
    const [adding, setAdding] = useState(false);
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
            <PageShell className="max-w-3xl">
                <PageHeader
                    title="Users"
                    description="Who can log in to the inventory app."
                    actions={
                        <Button onClick={() => setAdding(true)}>
                            <Plus /> Add user
                        </Button>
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
                                        {u.email}
                                    </p>
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                    {u.is_admin && (
                                        <span className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary">
                                            Admin
                                        </span>
                                    )}
                                    {u.two_factor && (
                                        <span className="rounded-full bg-muted px-2 py-0.5">
                                            2FA
                                        </span>
                                    )}
                                </div>
                                <div className="flex gap-1">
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
    breadcrumbs: [{ title: 'Users', href: '/admin/users' }],
};
