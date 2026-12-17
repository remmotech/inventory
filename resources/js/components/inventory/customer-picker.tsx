import { Check, Search, UserPlus, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { CustomerOption } from '@/types';
import { SourceBadge } from './customer-bits';

/**
 * Search your customers, or type a new name (it's added as a customer when you save).
 * value = { id } for an existing customer, or { name } for a new one.
 */
export type CustomerChoice = { id: number | null; name: string };

export function CustomerPicker({
    customers,
    value,
    onChange,
    error,
    id = 'customer',
}: {
    customers: CustomerOption[];
    value: CustomerChoice;
    onChange: (v: CustomerChoice) => void;
    error?: string;
    id?: string;
}) {
    const selected = value.id ? customers.find((c) => c.id === value.id) : null;
    const [query, setQuery] = useState(selected ? '' : value.name);
    const [open, setOpen] = useState(false);

    const matches = useMemo(() => {
        const q = query.trim().toLowerCase();
        const list = q
            ? customers.filter(
                  (c) =>
                      c.name.toLowerCase().includes(q) ||
                      (c.phone ?? '').includes(q),
              )
            : customers;

        return list.slice(0, 8);
    }, [customers, query]);

    const exact = customers.some(
        (c) => c.name.trim().toLowerCase() === query.trim().toLowerCase(),
    );

    if (selected) {
        return (
            <div className="flex h-11 items-center gap-2 rounded-md border bg-muted/40 px-3">
                <Check className="size-4 shrink-0 text-green-600" />
                <span className="min-w-0 flex-1 truncate font-medium">
                    {selected.name}
                </span>
                <SourceBadge source={selected.source} />
                <button
                    type="button"
                    onClick={() => {
                        onChange({ id: null, name: '' });
                        setQuery('');
                        setOpen(true);
                    }}
                    className="rounded p-1 text-muted-foreground hover:bg-accent"
                    aria-label="Change customer"
                >
                    <X className="size-4" />
                </button>
            </div>
        );
    }

    return (
        <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
                id={id}
                value={query}
                autoComplete="off"
                placeholder="Search customers or type a new name"
                className="h-11 pl-9"
                aria-invalid={!!error}
                onFocus={() => setOpen(true)}
                onBlur={() => window.setTimeout(() => setOpen(false), 150)}
                onChange={(e) => {
                    setQuery(e.target.value);
                    onChange({ id: null, name: e.target.value });
                    setOpen(true);
                }}
            />
            {open && (matches.length > 0 || (query.trim() && !exact)) && (
                <ul className="absolute z-30 mt-1 max-h-72 w-full overflow-auto rounded-md border bg-popover p-1 shadow-lg">
                    {matches.map((c) => (
                        <li key={c.id}>
                            <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => {
                                    onChange({ id: c.id, name: c.name });
                                    setOpen(false);
                                }}
                                className="flex w-full items-center gap-2 rounded px-2 py-2 text-left text-sm hover:bg-accent"
                            >
                                <span className="min-w-0 flex-1 truncate">
                                    {c.name}
                                </span>
                                {c.phone && (
                                    <span className="text-xs text-muted-foreground">
                                        {c.phone}
                                    </span>
                                )}
                                <SourceBadge source={c.source} />
                            </button>
                        </li>
                    ))}
                    {query.trim() && !exact && (
                        <li
                            className={cn(
                                matches.length > 0 && 'border-t pt-1',
                            )}
                        >
                            <div className="flex items-center gap-2 px-2 py-2 text-sm text-muted-foreground">
                                <UserPlus className="size-4" /> “{query.trim()}”
                                will be added as a new customer
                            </div>
                        </li>
                    )}
                </ul>
            )}
        </div>
    );
}
