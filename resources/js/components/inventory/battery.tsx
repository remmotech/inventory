import { cn } from '@/lib/utils';
import type { Tracker } from '@/types';

const barColor = {
    ok: 'bg-green-500',
    due_soon: 'bg-amber-500',
    overdue: 'bg-red-500',
    unknown: 'bg-slate-300',
} as const;

export function daysText(days: number | null): string {
    if (days === null) {
        return 'Battery date not set';
    }

    if (days < 0) {
        const n = Math.abs(days);

        return `Overdue by ${n} day${n === 1 ? '' : 's'}`;
    }

    if (days === 0) {
        return 'Due today';
    }

    return `${days} day${days === 1 ? '' : 's'} left`;
}

export function BatteryBar({
    tracker,
    className,
}: {
    tracker: Pick<Tracker, 'battery_level' | 'battery_percent'>;
    className?: string;
}) {
    const pct =
        tracker.battery_level === 'overdue'
            ? 100
            : (tracker.battery_percent ?? 0);

    return (
        <div
            className={cn(
                'h-2 w-full overflow-hidden rounded-full bg-muted',
                className,
            )}
            role="progressbar"
            aria-valuenow={tracker.battery_percent ?? 0}
            aria-valuemin={0}
            aria-valuemax={100}
        >
            <div
                className={cn(
                    'h-full rounded-full transition-all',
                    barColor[tracker.battery_level],
                )}
                style={{ width: `${pct}%` }}
            />
        </div>
    );
}

export function formatDate(value: string | null | undefined): string {
    if (!value) {
        return '—';
    }

    const d = new Date(value.length === 10 ? `${value}T00:00:00` : value);

    return d.toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
    });
}

export function todayISO(): string {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');

    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
