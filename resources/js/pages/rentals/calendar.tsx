import { Head, Link, router } from '@inertiajs/react';
import {
    CalendarPlus,
    ChevronLeft,
    ChevronRight,
    PlayCircle,
    Pencil,
    XCircle,
} from 'lucide-react';
import { useMemo } from 'react';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { Reservation } from '@/pages/reservations/form';

type Booking = {
    type: 'rental' | 'reservation';
    id: number;
    from: string;
    to: string;
    quantity: number;
    who: string;
};
type Row = { id: number; name: string; quantity: number; bookings: Booking[] };
type Props = {
    month: string;
    from: string;
    to: string;
    rows: Row[];
    upcoming: Reservation[];
};

const LANE = 26; // px per bar row

const iso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const shiftMonth = (month: string, by: number) => {
    const [y, m] = month.split('-').map(Number);
    const d = new Date(y, m - 1 + by, 1);

    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const short = (d: string) =>
    new Date(`${d}T00:00:00`).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
    });

/** Bars that overlap go on separate lines. */
function lanes(bookings: Booking[]): (Booking & { lane: number })[] {
    const ends: string[] = [];

    return [...bookings]
        .sort((a, b) => a.from.localeCompare(b.from))
        .map((b) => {
            let lane = ends.findIndex((end) => end < b.from);

            if (lane === -1) {
                lane = ends.length;
            }

            ends[lane] = b.to;

            return { ...b, lane };
        });
}

const STATUS: Record<Reservation['status'], string> = {
    upcoming: 'Upcoming',
    today: 'Starts today',
    missed: 'Start date passed',
    started: 'Started',
    cancelled: 'Cancelled',
};

export default function RentalsCalendar({
    month,
    from,
    to,
    rows,
    upcoming,
}: Props) {
    const days = useMemo(() => {
        const out: string[] = [];
        const d = new Date(`${from}T00:00:00`);

        while (iso(d) <= to) {
            out.push(iso(d));
            d.setDate(d.getDate() + 1);
        }

        return out;
    }, [from, to]);
    const today = iso(new Date());
    const title = new Date(`${month}-01T00:00:00`).toLocaleDateString(
        undefined,
        { month: 'long', year: 'numeric' },
    );
    const go = (m: string) =>
        router.get('/rentals/calendar', { month: m }, { preserveScroll: true });
    const cols = `repeat(${days.length}, minmax(1.75rem, 1fr))`;
    const index = (d: string) =>
        d < from ? 0 : d > to ? days.length - 1 : days.indexOf(d);

    return (
        <>
            <Head title="Rentals calendar" />
            <PageShell className="max-w-none">
                <PageHeader
                    title="Rentals calendar"
                    description="What's out and what's reserved, by item. Tap an empty day to reserve that item."
                    actions={
                        <div className="flex flex-wrap gap-2">
                            <Button asChild>
                                <Link href="/reservations/create">
                                    <CalendarPlus /> New reservation
                                </Link>
                            </Button>
                            <Button variant="outline" asChild>
                                <Link href="/rentals">Rentals list</Link>
                            </Button>
                        </div>
                    }
                />

                <div className="mb-3 flex flex-wrap items-center gap-2">
                    <Button
                        variant="outline"
                        size="icon"
                        aria-label="Previous month"
                        onClick={() => go(shiftMonth(month, -1))}
                    >
                        <ChevronLeft />
                    </Button>
                    <p className="min-w-36 text-center font-medium">{title}</p>
                    <Button
                        variant="outline"
                        size="icon"
                        aria-label="Next month"
                        onClick={() => go(shiftMonth(month, 1))}
                    >
                        <ChevronRight />
                    </Button>
                    {month !== today.slice(0, 7) && (
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => go(today.slice(0, 7))}
                        >
                            Today
                        </Button>
                    )}
                    <div className="ml-auto flex items-center gap-4 text-xs text-muted-foreground">
                        <span className="flex items-center gap-1.5">
                            <span className="h-3 w-5 rounded-sm bg-[#F07569]" />
                            Rented out
                        </span>
                        <span className="flex items-center gap-1.5">
                            <span className="h-3 w-5 rounded-sm border-2 border-dashed border-slate-500 bg-slate-100 dark:bg-slate-800" />
                            Reserved
                        </span>
                    </div>
                </div>

                <div className="overflow-x-auto rounded-xl border bg-card">
                    <div className="min-w-[56rem]">
                        {/* Day numbers */}
                        <div className="sticky top-0 z-10 flex border-b bg-card">
                            <div className="sticky left-0 z-10 w-36 shrink-0 border-r bg-card px-2 py-1.5 text-xs font-medium text-muted-foreground">
                                Item
                            </div>
                            <div
                                className="grid flex-1"
                                style={{ gridTemplateColumns: cols }}
                            >
                                {days.map((d) => {
                                    const date = new Date(`${d}T00:00:00`);
                                    const weekend =
                                        date.getDay() === 6 ||
                                        date.getDay() === 0;

                                    return (
                                        <div
                                            key={d}
                                            className={cn(
                                                'py-1 text-center text-[11px] leading-tight tabular-nums',
                                                weekend &&
                                                    'text-muted-foreground',
                                                d === today &&
                                                    'rounded-t bg-[#F07569]/15 font-semibold text-[#D45F54]',
                                            )}
                                        >
                                            {date.toLocaleDateString(
                                                undefined,
                                                { weekday: 'narrow' },
                                            )}
                                            <br />
                                            {date.getDate()}
                                        </div>
                                    );
                                })}
                            </div>
                        </div>

                        {rows.map((row) => {
                            const bars = lanes(row.bookings);
                            const height =
                                Math.max(1, ...bars.map((b) => b.lane + 1)) *
                                    LANE +
                                8;

                            return (
                                <div
                                    key={row.id}
                                    className="flex border-b last:border-0"
                                >
                                    <Link
                                        href={`/items/${row.id}`}
                                        className="sticky left-0 z-[5] w-36 shrink-0 truncate border-r bg-card px-2 py-1.5 text-sm hover:underline"
                                        title={row.name}
                                    >
                                        {row.name}
                                        {row.quantity > 1 && (
                                            <span className="text-xs text-muted-foreground">
                                                {' '}
                                                ×{row.quantity}
                                            </span>
                                        )}
                                    </Link>
                                    <div
                                        className="relative flex-1"
                                        style={{ height }}
                                    >
                                        <div
                                            className="absolute inset-0 grid"
                                            style={{
                                                gridTemplateColumns: cols,
                                            }}
                                        >
                                            {days.map((d) => (
                                                <Link
                                                    key={d}
                                                    href={`/reservations/create?item=${row.id}&date=${d}`}
                                                    aria-label={`Reserve ${row.name} from ${short(d)}`}
                                                    className={cn(
                                                        'border-r border-border/40 hover:bg-muted/60',
                                                        d === today &&
                                                            'bg-[#F07569]/5',
                                                    )}
                                                />
                                            ))}
                                        </div>
                                        {bars.map((b) => {
                                            const start = index(b.from);
                                            const end = index(b.to);
                                            const rental = b.type === 'rental';

                                            return (
                                                <Link
                                                    key={`${b.type}${b.id}`}
                                                    href={
                                                        rental
                                                            ? `/rentals/${b.id}/edit`
                                                            : `/reservations/${b.id}/edit`
                                                    }
                                                    title={`${rental ? 'Rented to' : 'Reserved for'} ${b.who}${b.quantity > 1 ? ` ×${b.quantity}` : ''}: ${short(b.from)} – ${short(b.to)}`}
                                                    className={cn(
                                                        'absolute z-[1] flex items-center truncate rounded px-1.5 text-[11px] font-medium',
                                                        rental
                                                            ? 'bg-[#F07569] text-white'
                                                            : 'border-2 border-dashed border-slate-500 bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100',
                                                    )}
                                                    style={{
                                                        left: `calc(${(start / days.length) * 100}% + 2px)`,
                                                        width: `calc(${((end - start + 1) / days.length) * 100}% - 4px)`,
                                                        top: 4 + b.lane * LANE,
                                                        height: LANE - 4,
                                                    }}
                                                >
                                                    {b.who}
                                                    {b.quantity > 1 &&
                                                        ` ×${b.quantity}`}
                                                </Link>
                                            );
                                        })}
                                    </div>
                                </div>
                            );
                        })}
                        {!rows.length && (
                            <p className="p-6 text-center text-sm text-muted-foreground">
                                No items are set as rentable yet.
                            </p>
                        )}
                    </div>
                </div>

                <Panel title="Reservations" className="mt-4">
                    {upcoming.length ? (
                        <ul className="divide-y">
                            {upcoming.map((r) => (
                                <li
                                    key={r.id}
                                    className="flex flex-wrap items-center gap-2 py-2.5"
                                >
                                    <div className="min-w-0 flex-1">
                                        <p className="truncate text-sm font-medium">
                                            {r.item?.name ?? 'Item'}
                                            {r.quantity > 1 &&
                                                ` ×${r.quantity}`}{' '}
                                            <span className="font-normal text-muted-foreground">
                                                for {r.customer_name}
                                            </span>
                                        </p>
                                        <p className="text-xs text-muted-foreground">
                                            {short(r.starts_on)} –{' '}
                                            {short(r.ends_on)} ·{' '}
                                            <span
                                                className={cn(
                                                    r.status === 'today' &&
                                                        'font-medium text-[#D45F54]',
                                                    r.status === 'missed' &&
                                                        'font-medium text-amber-700 dark:text-amber-400',
                                                )}
                                            >
                                                {STATUS[r.status]}
                                            </span>
                                        </p>
                                    </div>
                                    <Button
                                        size="sm"
                                        variant={
                                            r.status === 'upcoming'
                                                ? 'outline'
                                                : 'default'
                                        }
                                        onClick={() =>
                                            router.post(
                                                `/reservations/${r.id}/start`,
                                            )
                                        }
                                    >
                                        <PlayCircle /> Start rental
                                    </Button>
                                    <Button
                                        size="icon"
                                        variant="ghost"
                                        aria-label="Edit"
                                        asChild
                                    >
                                        <Link
                                            href={`/reservations/${r.id}/edit`}
                                        >
                                            <Pencil />
                                        </Link>
                                    </Button>
                                    <Button
                                        size="icon"
                                        variant="ghost"
                                        aria-label="Cancel reservation"
                                        onClick={() =>
                                            confirm(
                                                `Cancel the reservation for ${r.customer_name}?`,
                                            ) &&
                                            router.post(
                                                `/reservations/${r.id}/cancel`,
                                                {},
                                                { preserveScroll: true },
                                            )
                                        }
                                    >
                                        <XCircle />
                                    </Button>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="text-sm text-muted-foreground">
                            No reservations coming up.
                        </p>
                    )}
                </Panel>
            </PageShell>
        </>
    );
}
