import { router, usePoll } from '@inertiajs/react';
import { Smartphone, Trash2 } from 'lucide-react';
import { useState } from 'react';
import Heading from '@/components/heading';
import { Panel } from '@/components/inventory/page';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { lastSeen } from '@/lib/when';

type Install = {
    id: number;
    user: string | null;
    device: string;
    android: string | null;
    version: string;
    build: number;
    outdated: boolean;
    active: boolean;
    online: boolean;
    first_seen_at: string;
    last_seen_at: string;
};

export type InstallsData = {
    activeDays: number;
    latest: { version: string | null; build: number } | null;
    summary: {
        online: number;
        active: number;
        total: number;
        people: number;
        outdated: number;
    };
    versions: { version: string; build: number; count: number }[];
    installs: Install[];
};

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
    return (
        <div className="rounded-lg border p-3">
            <p className="text-2xl font-semibold tabular-nums">{value}</p>
            <p className="text-xs text-muted-foreground">{label}</p>
        </div>
    );
}

/**
 * Admins, on Settings → Android app: every phone with the app, which version it's on,
 * and who's online now.
 */
export function AppInstalls({
    activeDays,
    latest,
    summary,
    versions,
    installs,
}: InstallsData) {
    // Keep "online now" current while this page is open.
    usePoll(30_000, { only: ['installs'] });
    const [removing, setRemoving] = useState<Install | null>(null);

    return (
        <div id="phones" className="scroll-mt-20 space-y-4">
            <Heading
                variant="small"
                title="Phones with the app"
                description={`Admins only. Each phone reports in while the app is open and logged in. “Online now” = open in the last 2 minutes; “active” = opened in the last ${activeDays} days.`}
            />

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <Stat label="Online now" value={summary.online} />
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
                        None yet. Phones appear here the next time someone opens
                        the app while logged in.
                    </p>
                ) : (
                    <ul className="divide-y">
                        {installs.map((i) => (
                            <li
                                key={i.id}
                                className={`flex items-center gap-3 px-4 py-3 ${i.active ? '' : 'opacity-60'}`}
                            >
                                <div className="relative flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                                    <Smartphone className="size-4" />
                                    {i.online && (
                                        <span
                                            className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-background bg-emerald-500"
                                            title="Online now"
                                        />
                                    )}
                                </div>
                                <div className="min-w-0 flex-1">
                                    <p className="truncate text-sm font-medium">
                                        {i.user ?? 'Unknown user'} · {i.device}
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
                                        ·{' '}
                                        {i.online ? (
                                            <span className="font-medium text-emerald-700 dark:text-emerald-400">
                                                online now
                                            </span>
                                        ) : (
                                            <>
                                                last opened{' '}
                                                {lastSeen(i.last_seen_at)}
                                            </>
                                        )}
                                        {i.active ? '' : ' · inactive'}
                                    </p>
                                </div>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    title="Remove from the list"
                                    aria-label={`Remove ${i.device}`}
                                    onClick={() => setRemoving(i)}
                                >
                                    <Trash2 />
                                </Button>
                            </li>
                        ))}
                    </ul>
                )}
            </Panel>

            <Dialog
                open={removing !== null}
                onOpenChange={(o) => !o && setRemoving(null)}
            >
                <DialogContent className="sm:max-w-sm">
                    <DialogHeader>
                        <DialogTitle>
                            Remove this phone from the list?
                        </DialogTitle>
                        <DialogDescription>
                            {removing
                                ? `${removing.device} (${removing.user ?? 'unknown user'}). It comes back if that phone opens the app again.`
                                : ''}
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter className="gap-2">
                        <Button
                            variant="outline"
                            onClick={() => setRemoving(null)}
                        >
                            Keep it
                        </Button>
                        <Button
                            variant="destructive"
                            onClick={() => {
                                if (removing) {
                                    router.delete(
                                        `/admin/installs/${removing.id}`,
                                        { preserveScroll: true },
                                    );
                                }

                                setRemoving(null);
                            }}
                        >
                            Remove
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
