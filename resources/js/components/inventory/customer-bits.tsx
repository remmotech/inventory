import { router } from '@inertiajs/react';
import {
    AlertTriangle,
    CheckCircle2,
    Cloud,
    HardDrive,
    Loader2,
    RotateCw,
} from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import type { Charge, CustomerSource } from '@/types';
import { Pill } from './badges';

export function SourceBadge({ source }: { source: CustomerSource }) {
    return source === 'autotask' ? (
        <Pill color="indigo">
            <Cloud className="size-3" /> Autotask
        </Pill>
    ) : (
        <Pill color="slate">
            <HardDrive className="size-3" /> Added here
        </Pill>
    );
}

export function money(v: string | number | null | undefined): string {
    const n = typeof v === 'number' ? v : parseFloat(v ?? '');

    return Number.isFinite(n)
        ? n.toLocaleString('en-US', { style: 'currency', currency: 'USD' })
        : '—';
}

/** Where a charge is: in Autotask, only here, or failed (with Retry). */
export function ChargeStatusBadge({
    charge,
}: {
    charge: Pick<Charge, 'status' | 'autotask_error'>;
}) {
    switch (charge.status) {
        case 'posted':
            return (
                <Pill color="green">
                    <CheckCircle2 className="size-3" /> In Autotask
                </Pill>
            );
        case 'failed':
            return (
                <Pill color="red">
                    <AlertTriangle className="size-3" /> Not sent
                </Pill>
            );
        case 'pending':
            return <Pill color="amber">Sending…</Pill>;
        default:
            return (
                <Pill color="slate">
                    <HardDrive className="size-3" /> In this app
                </Pill>
            );
    }
}

export function RetryChargeButton({
    charge,
}: {
    charge: Pick<Charge, 'id' | 'status'>;
}) {
    const [busy, setBusy] = useState(false);

    if (charge.status !== 'failed') {
        return null;
    }

    return (
        <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() =>
                router.post(
                    `/charges/${charge.id}/retry`,
                    {},
                    {
                        preserveScroll: true,
                        onStart: () => setBusy(true),
                        onFinish: () => setBusy(false),
                    },
                )
            }
        >
            {busy ? <Loader2 className="animate-spin" /> : <RotateCw />} Retry
        </Button>
    );
}
