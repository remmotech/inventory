import { Head } from '@inertiajs/react';
import { ArrowRight, Loader2, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { NativeSelect } from '@/components/inventory/fields';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { Scanner } from '@/components/inventory/scanner';
import { Button } from '@/components/ui/button';
import { xsrf } from '@/lib/e2e';

type Moved = {
    key: number;
    id: number;
    name: string;
    from: number | null;
    to: number | null;
    same: boolean;
};

async function post(body: Record<string, unknown>) {
    const r = await fetch('/items/move', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-XSRF-TOKEN': xsrf(),
        },
        body: JSON.stringify(body),
    });
    const data = await r.json().catch(() => ({}));

    if (!r.ok) {
        throw new Error(data.message ?? 'Couldn’t move it.');
    }

    return data as {
        item: { id: number; name: string };
        from: number | null;
        to: number | null;
        same: boolean;
    };
}

export default function MoveItems({
    locations,
}: {
    locations: { id: number; name: string }[];
}) {
    const [to, setTo] = useState('');
    const [busy, setBusy] = useState(false);
    const [moved, setMoved] = useState<Moved[]>([]);
    const name = (id: number | null) =>
        id
            ? (locations.find((l) => l.id === id)?.name ?? 'another place')
            : 'No location';

    const onCode = async (code: string) => {
        if (busy) {
            return;
        }

        setBusy(true);

        try {
            const r = await post({ code, location_id: to ? Number(to) : null });
            setMoved((m) => [
                {
                    key: Date.now(),
                    id: r.item.id,
                    name: r.item.name,
                    from: r.from,
                    to: r.to,
                    same: r.same,
                },
                ...m,
            ]);
            navigator.vibrate?.(60);
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'Couldn’t move it.');
        } finally {
            setBusy(false);
        }
    };

    const undo = async (m: Moved) => {
        try {
            await post({ item_id: m.id, location_id: m.from });
            setMoved((list) => list.filter((x) => x.key !== m.key));
            toast.success(`${m.name} is back in ${name(m.from)}.`);
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'Couldn’t undo.');
        }
    };

    return (
        <>
            <Head title="Move items" />
            <PageShell>
                <PageHeader
                    title="Move items"
                    description="Pick where things are going, then scan each item. Every move is saved right away and shows in the Activity log."
                />
                <Panel>
                    <div className="space-y-4 p-4">
                        <label className="block space-y-1 text-sm">
                            <span className="font-medium">Moving to</span>
                            <NativeSelect
                                value={to}
                                onChange={(e) => setTo(e.target.value)}
                                className="h-11"
                            >
                                <option value="">Choose a location…</option>
                                {locations.map((l) => (
                                    <option key={l.id} value={l.id}>
                                        {l.name}
                                    </option>
                                ))}
                            </NativeSelect>
                        </label>
                        {to ? (
                            <div className="relative">
                                <Scanner
                                    onCode={(c) => void onCode(c)}
                                    paused={busy}
                                />
                                {busy && (
                                    <div className="absolute inset-0 flex items-center justify-center bg-black/30">
                                        <Loader2 className="size-8 animate-spin text-white" />
                                    </div>
                                )}
                            </div>
                        ) : (
                            <p className="text-sm text-muted-foreground">
                                Choose a location to start scanning.
                            </p>
                        )}
                    </div>
                </Panel>

                {moved.length > 0 && (
                    <Panel
                        title={`Moved (${moved.filter((m) => !m.same).length})`}
                    >
                        <ul className="divide-y">
                            {moved.map((m) => (
                                <li
                                    key={m.key}
                                    className="flex items-center gap-2 px-4 py-2.5 text-sm"
                                >
                                    <div className="min-w-0 flex-1">
                                        <p className="truncate font-medium">
                                            {m.name}
                                        </p>
                                        <p className="flex items-center gap-1 truncate text-xs text-muted-foreground">
                                            {m.same ? (
                                                'Was already there'
                                            ) : (
                                                <>
                                                    {name(m.from)}{' '}
                                                    <ArrowRight className="size-3" />{' '}
                                                    {name(m.to)}
                                                </>
                                            )}
                                        </p>
                                    </div>
                                    {!m.same && (
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            onClick={() => void undo(m)}
                                        >
                                            <Undo2 /> Undo
                                        </Button>
                                    )}
                                </li>
                            ))}
                        </ul>
                    </Panel>
                )}
            </PageShell>
        </>
    );
}

MoveItems.layout = {
    breadcrumbs: [
        { title: 'Items', href: '/items' },
        { title: 'Move items', href: '/items/move' },
    ],
};
