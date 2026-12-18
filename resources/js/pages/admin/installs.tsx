import { Head, router } from '@inertiajs/react';
import { Smartphone, Trash2 } from 'lucide-react';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { Button } from '@/components/ui/button';

type Install = {
    id: number;
    user: string | null;
    device: string;
    android: string | null;
    version: string;
    build: number;
    outdated: boolean;
    active: boolean;
    first_seen_at: string;
    last_seen_at: string;
};

type Props = {
    activeDays: number;
    latest: { version: string | null; build: number } | null;
    summary: {
        active: number;
        total: number;
        people: number;
        outdated: number;
    };
    versions: { version: string; build: number; count: number }[];
    installs: Install[];
};

function ago(iso: string): string {
    const days = Math.floor(
        (Date.now() - new Date(iso).getTime()) / 86_400_000,
    );

    return days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
    return (
        <div className="rounded-lg border p-3">
            <p className="text-2xl font-semibold tabular-nums">{value}</p>
            <p className="text-xs text-muted-foreground">{label}</p>
        </div>
    );
}

export default function AdminInstalls({
    activeDays,
    latest,
    summary,
    versions,
    installs,
}: Props) {
    const remove = (i: Install) => {
        if (
            confirm(
                `Remove ${i.device} (${i.user ?? 'unknown'}) from the list?`,
            )
        ) {
            router.delete(`/admin/installs/${i.id}`, { preserveScroll: true });
        }
    };

    return (
        <>
            <Head title="App installs" />
            <PageShell className="max-w-3xl">
                <PageHeader
                    title="App installs"
                    description={`Phones with the Android app. Each one reports its version when the app is opened while logged in. “Active” = opened in the last ${activeDays} days.`}
                />

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <Stat label="Active installs" value={summary.active} />
                    <Stat label="People using it" value={summary.people} />
                    <Stat
                        label={
                            latest
                                ? `Not on ${latest.version ?? 'latest'}`
                                : 'Outdated'
                        }
                        value={summary.outdated}
                    />
                    <Stat label="Ever seen" value={summary.total} />
                </div>

                {versions.length > 0 && (
                    <Panel title="Versions in use (active)">
                        <ul className="divide-y">
                            {versions.map((v) => (
                                <li
                                    key={v.version}
                                    className="flex items-center justify-between px-4 py-2.5 text-sm"
                                >
                                    <span>
                                        {v.version}
                                        {latest && v.build >= latest.build && (
                                            <span className="ml-2 rounded bg-emerald-100 px-1.5 py-0.5 text-xs text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                                                latest
                                            </span>
                                        )}
                                    </span>
                                    <span className="text-muted-foreground tabular-nums">
                                        {v.count}{' '}
                                        {v.count === 1 ? 'phone' : 'phones'}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </Panel>
                )}

                <Panel title="Phones">
                    {installs.length === 0 ? (
                        <p className="p-4 text-sm text-muted-foreground">
                            None yet. Phones appear here the next time someone
                            opens the app while logged in.
                        </p>
                    ) : (
                        <ul className="divide-y">
                            {installs.map((i) => (
                                <li
                                    key={i.id}
                                    className={`flex items-center gap-3 px-4 py-3 ${i.active ? '' : 'opacity-60'}`}
                                >
                                    <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                                        <Smartphone className="size-4" />
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <p className="truncate text-sm font-medium">
                                            {i.user ?? 'Unknown user'} ·{' '}
                                            {i.device}
                                        </p>
                                        <p className="truncate text-xs text-muted-foreground">
                                            App {i.version}
                                            {i.outdated && (
                                                <span className="font-medium text-amber-700 dark:text-amber-400">
                                                    {' '}
                                                    (update available)
                                                </span>
                                            )}
                                            {i.android
                                                ? ` · Android ${i.android}`
                                                : ''}{' '}
                                            · last opened {ago(i.last_seen_at)}
                                            {i.active ? '' : ' · inactive'}
                                        </p>
                                    </div>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        title="Remove from the list"
                                        aria-label={`Remove ${i.device}`}
                                        onClick={() => remove(i)}
                                    >
                                        <Trash2 />
                                    </Button>
                                </li>
                            ))}
                        </ul>
                    )}
                </Panel>
            </PageShell>
        </>
    );
}

AdminInstalls.layout = {
    breadcrumbs: [{ title: 'App installs', href: '/admin/installs' }],
};
