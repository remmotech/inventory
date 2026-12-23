import { Link, usePage } from '@inertiajs/react';
import { CalendarDays, ClipboardList, Package } from 'lucide-react';
import { cn } from '@/lib/utils';

const TABS = [
    { href: '/rentals', label: 'Rentals', icon: ClipboardList },
    { href: '/rentals/calendar', label: 'Calendar', icon: CalendarDays },
    { href: '/kits', label: 'Kits', icon: Package },
] as const;

/** Rentals · Calendar · Kits: the parts of Rentals, one tap apart. */
export function RentalsTabs() {
    const path = usePage().url.split(/[?#]/)[0];
    const active = path.startsWith('/kits')
        ? '/kits'
        : path.startsWith('/rentals/calendar')
          ? '/rentals/calendar'
          : '/rentals';

    return (
        <nav
            aria-label="Rentals"
            className="-mt-2 flex gap-1 rounded-xl border bg-muted/50 p-1"
        >
            {TABS.map((t) => (
                <Link
                    key={t.href}
                    href={t.href}
                    prefetch
                    aria-current={active === t.href ? 'page' : undefined}
                    className={cn(
                        'flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                        active === t.href
                            ? 'bg-background text-foreground shadow-xs'
                            : 'text-muted-foreground hover:text-foreground',
                    )}
                >
                    <t.icon className="size-4" />
                    {t.label}
                </Link>
            ))}
        </nav>
    );
}
