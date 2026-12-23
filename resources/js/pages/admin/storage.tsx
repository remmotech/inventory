import { Head, router } from '@inertiajs/react';
import { Eraser, FileText, HardDrive, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

type Props = {
    disk: { total: number; free: number };
    parts: { key: string; label: string; bytes: number }[];
    people: {
        user_id: number;
        name: string;
        files: number;
        voice: number;
        bytes: number;
    }[];
    limitPerPerson: number;
    orphans: { count: number; bytes: number };
    oldChatFiles: Record<string, number>;
};

export function human(bytes: number): string {
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i =
        bytes > 0
            ? Math.min(4, Math.floor(Math.log(bytes) / Math.log(1024)))
            : 0;

    return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

/** A thin single-colour bar with its number beside it. */
function Bar({
    value,
    max,
    label,
    warn = false,
}: {
    value: number;
    max: number;
    label: string;
    /** Turn red when nearly full (only where full means something: the disk, a limit). */
    warn?: boolean;
}) {
    const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;

    return (
        <div className="flex items-center gap-2" title={label}>
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                <div
                    className={cn(
                        'h-full rounded-full',
                        warn && pct > 90 ? 'bg-red-500' : 'bg-[#F07569]',
                    )}
                    style={{ width: `${Math.max(value > 0 ? 1 : 0, pct)}%` }}
                />
            </div>
            <span className="w-28 shrink-0 text-right text-xs tabular-nums">
                {label}
            </span>
        </div>
    );
}

export default function AdminStorage({
    disk,
    parts,
    people,
    limitPerPerson,
    orphans,
    oldChatFiles,
}: Props) {
    const [months, setMonths] = useState('12');
    const used = disk.total - disk.free;
    const ours = parts.reduce((t, p) => t + p.bytes, 0);
    const post = (url: string, data: Record<string, number> = {}) =>
        router.post(url, data, { preserveScroll: true });

    return (
        <>
            <Head title="Storage" />
            <PageShell className="mx-0 max-w-none p-0 md:p-0">
                <PageHeader
                    title="Storage"
                    description="What takes up space on the server, and tools to free some up."
                />

                <Panel title="Server disk">
                    <div className="space-y-2 p-4">
                        <Bar
                            value={used}
                            max={disk.total}
                            label={`${human(disk.free)} free`}
                        />
                        <p className="text-xs text-muted-foreground">
                            {human(used)} used of {human(disk.total)}. This
                            app’s files and database: {human(ours)}. New uploads
                            stop when less than 2 GB is free.
                        </p>
                    </div>
                </Panel>

                <Panel title="What the app stores">
                    <ul className="divide-y">
                        {parts.map((p) => (
                            <li key={p.key} className="space-y-1 px-4 py-2.5">
                                <p className="text-sm">{p.label}</p>
                                <Bar
                                    value={p.bytes}
                                    max={Math.max(...parts.map((x) => x.bytes))}
                                    label={human(p.bytes)}
                                />
                            </li>
                        ))}
                    </ul>
                </Panel>

                <Panel title="Chat files by person">
                    {people.length ? (
                        <ul className="divide-y">
                            {people.map((p) => (
                                <li
                                    key={p.user_id}
                                    className="space-y-1 px-4 py-2.5"
                                >
                                    <p className="flex justify-between gap-2 text-sm">
                                        <span className="truncate">
                                            {p.name}
                                        </span>
                                        <span className="shrink-0 text-xs text-muted-foreground">
                                            {p.files} file
                                            {p.files === 1 ? '' : 's'}
                                            {p.voice > 0 &&
                                                ` (${p.voice} voice)`}
                                        </span>
                                    </p>
                                    <Bar
                                        value={p.bytes}
                                        max={limitPerPerson}
                                        label={`${human(p.bytes)} of ${human(limitPerPerson)}`}
                                        warn
                                    />
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="p-4 text-sm text-muted-foreground">
                            No chat files yet.
                        </p>
                    )}
                </Panel>

                <Panel title="Clean up">
                    <div className="divide-y">
                        <div className="flex flex-wrap items-center gap-3 p-4">
                            <Eraser className="size-5 text-muted-foreground" />
                            <div className="min-w-0 flex-1">
                                <p className="text-sm font-medium">
                                    Leftover files
                                </p>
                                <p className="text-xs text-muted-foreground">
                                    {orphans.count
                                        ? `${orphans.count} file${orphans.count === 1 ? '' : 's'} (${human(orphans.bytes)}) that nothing uses any more.`
                                        : 'None: every file belongs to something.'}
                                </p>
                            </div>
                            <Button
                                variant="outline"
                                size="sm"
                                disabled={!orphans.count}
                                onClick={() => post('/admin/storage/orphans')}
                            >
                                Remove
                            </Button>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 p-4">
                            <Trash2 className="size-5 text-muted-foreground" />
                            <div className="min-w-0 flex-1 basis-48">
                                <p className="text-sm font-medium">
                                    Old chat files and voice notes
                                </p>
                                <p className="text-xs text-muted-foreground">
                                    Deleted for everyone; the messages show
                                    “deleted”. Text messages stay.
                                </p>
                            </div>
                            <div className="flex w-full items-center justify-end gap-2 pl-8 sm:w-auto sm:pl-0">
                                <select
                                    value={months}
                                    onChange={(e) => setMonths(e.target.value)}
                                    className="h-9 rounded-md border bg-background px-2 text-sm"
                                    aria-label="Older than"
                                >
                                    {['3', '6', '12'].map((m) => (
                                        <option key={m} value={m}>
                                            Older than {m} months (
                                            {oldChatFiles[m] ?? 0})
                                        </option>
                                    ))}
                                </select>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="text-red-600"
                                    disabled={!(oldChatFiles[months] ?? 0)}
                                    onClick={() =>
                                        confirm(
                                            `Delete ${oldChatFiles[months]} chat file(s) older than ${months} months for everyone? This can’t be undone.`,
                                        ) &&
                                        post('/admin/storage/old-chat-files', {
                                            months: Number(months),
                                        })
                                    }
                                >
                                    Delete
                                </Button>
                            </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 p-4">
                            <FileText className="size-5 text-muted-foreground" />
                            <div className="min-w-0 flex-1">
                                <p className="text-sm font-medium">Logs</p>
                                <p className="text-xs text-muted-foreground">
                                    Only useful for fixing problems.{' '}
                                    {human(
                                        parts.find((p) => p.key === 'logs')
                                            ?.bytes ?? 0,
                                    )}
                                    .
                                </p>
                            </div>
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                    confirm('Clear the logs?') &&
                                    post('/admin/storage/logs')
                                }
                            >
                                Clear
                            </Button>
                        </div>
                    </div>
                </Panel>
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <HardDrive className="size-3.5" /> The database is backed up
                    by your Linode backups.
                </p>
            </PageShell>
        </>
    );
}

AdminStorage.layout = {
    breadcrumbs: [
        { title: 'Settings', href: '/settings' },
        { title: 'Storage', href: '/admin/storage' },
    ],
};
