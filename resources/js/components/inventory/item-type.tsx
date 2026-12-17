import { Boxes, CalendarClock, ShoppingCart } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ItemType } from '@/types';
import { Pill } from './badges';

export const itemTypes: {
    value: ItemType;
    label: string;
    hint: string;
    icon: typeof Boxes;
    color: string;
}[] = [
    {
        value: 'internal',
        label: 'Internal',
        hint: 'Our own stock — just track quantity',
        icon: Boxes,
        color: 'slate',
    },
    {
        value: 'rentable',
        label: 'Rentable',
        hint: 'Can be rented out and returned',
        icon: CalendarClock,
        color: 'violet',
    },
    {
        value: 'sellable',
        label: 'Sellable',
        hint: 'Sold to customers with markup',
        icon: ShoppingCart,
        color: 'teal',
    },
];

export function ItemTypeBadge({ type }: { type: ItemType | null | undefined }) {
    const t = itemTypes.find((x) => x.value === type) ?? itemTypes[0];

    return (
        <Pill color={t.color}>
            <t.icon className="size-3" /> {t.label}
        </Pill>
    );
}

export function ItemTypePicker({
    value,
    onChange,
}: {
    value: ItemType;
    onChange: (v: ItemType) => void;
}) {
    return (
        <div
            className="grid gap-2 sm:grid-cols-3"
            role="radiogroup"
            aria-label="Item type"
        >
            {itemTypes.map((t) => (
                <button
                    key={t.value}
                    type="button"
                    role="radio"
                    aria-checked={value === t.value}
                    onClick={() => onChange(t.value)}
                    className={cn(
                        'flex items-start gap-3 rounded-lg border-2 p-3 text-left transition',
                        value === t.value
                            ? 'border-primary bg-primary/5'
                            : 'border-border hover:bg-accent',
                    )}
                >
                    <t.icon className="mt-0.5 size-5 shrink-0" />
                    <span>
                        <span className="block font-medium">{t.label}</span>
                        <span className="text-xs text-muted-foreground">
                            {t.hint}
                        </span>
                    </span>
                </button>
            ))}
        </div>
    );
}
