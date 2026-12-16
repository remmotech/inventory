import { router } from '@inertiajs/react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import type { Rental, RentalStatus } from '@/types';
import { Pill } from './badges';
import { formatDate } from './battery';

const statusLabel: Record<RentalStatus, string> = {
    out: 'Out',
    due_soon: 'Due soon',
    overdue: 'Overdue',
    returned: 'Returned',
};

const statusColor: Record<RentalStatus, string> = {
    out: 'blue',
    due_soon: 'amber',
    overdue: 'red',
    returned: 'green',
};

export function RentalStatusBadge({ status }: { status: RentalStatus }) {
    return <Pill color={statusColor[status]}>{statusLabel[status]}</Pill>;
}

/** "Due back today", "Back in 3 days", "3 days late", "Returned Dec 4". */
export function rentalDueText(
    r: Pick<Rental, 'status' | 'days_left' | 'returned_at' | 'due_at'>,
): string {
    if (r.status === 'returned') {
        return `Returned ${formatDate(r.returned_at)}`;
    }

    const d = r.days_left ?? 0;

    if (d < 0) {
        const n = Math.abs(d);

        return `${n} day${n === 1 ? '' : 's'} late`;
    }

    if (d === 0) {
        return 'Due back today';
    }

    if (d === 1) {
        return 'Due back tomorrow';
    }

    return `Due back in ${d} days`;
}

export function MarkReturnedButton({
    rental,
    size = 'sm',
    className,
}: {
    rental: Pick<Rental, 'id' | 'status'>;
    size?: 'sm' | 'default';
    className?: string;
}) {
    const [busy, setBusy] = useState(false);

    if (rental.status === 'returned') {
        return null;
    }

    return (
        <Button
            type="button"
            size={size}
            className={className}
            variant={rental.status === 'overdue' ? 'destructive' : 'default'}
            disabled={busy}
            onClick={() =>
                router.post(
                    `/rentals/${rental.id}/return`,
                    {},
                    {
                        preserveScroll: true,
                        onStart: () => setBusy(true),
                        onFinish: () => setBusy(false),
                    },
                )
            }
        >
            {busy ? <Loader2 className="animate-spin" /> : <CheckCircle2 />}
            Mark returned
        </Button>
    );
}
