import { cn } from '@/lib/utils';
import type { BatteryLevel, ItemStatus } from '@/types';

const colorMap: Record<string, string> = {
    slate: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
    red: 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300',
    orange: 'bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300',
    amber: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
    green: 'bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300',
    teal: 'bg-teal-100 text-teal-700 dark:bg-teal-950 dark:text-teal-300',
    blue: 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300',
    indigo: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300',
    violet: 'bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300',
    pink: 'bg-pink-100 text-pink-700 dark:bg-pink-950 dark:text-pink-300',
};

export function Pill({
    color = 'slate',
    className,
    children,
}: {
    color?: string;
    className?: string;
    children: React.ReactNode;
}) {
    return (
        <span
            className={cn(
                'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap',
                colorMap[color] ?? colorMap.slate,
                className,
            )}
        >
            {children}
        </span>
    );
}

export function CategoryBadge({
    category,
}: {
    category?: { name: string; color: string } | null;
}) {
    if (!category) {
        return <span className="text-muted-foreground">—</span>;
    }

    return <Pill color={category.color}>{category.name}</Pill>;
}

const statusColors: Record<ItemStatus, string> = {
    available: 'green',
    rented: 'blue',
    maintenance: 'amber',
    retired: 'slate',
};

export function StatusBadge({ status }: { status: ItemStatus }) {
    return (
        <Pill color={statusColors[status]} className="capitalize">
            {status}
        </Pill>
    );
}

export const levelLabel: Record<BatteryLevel, string> = {
    ok: 'Good',
    due_soon: 'Due soon',
    overdue: 'Overdue',
    unknown: 'No date set',
};

const levelColor: Record<BatteryLevel, string> = {
    ok: 'green',
    due_soon: 'amber',
    overdue: 'red',
    unknown: 'slate',
};

export function LevelBadge({ level }: { level: BatteryLevel }) {
    return <Pill color={levelColor[level]}>{levelLabel[level]}</Pill>;
}

export function StatusLabel(status: string): string {
    return status.charAt(0).toUpperCase() + status.slice(1);
}
