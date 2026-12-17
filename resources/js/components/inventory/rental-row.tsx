import { Link, router } from '@inertiajs/react';
import { ImageIcon, Pencil, Phone, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { Rental } from '@/types';
import { formatDate } from './battery';
import {
    MarkReturnedButton,
    RentalStatusBadge,
    rentalDueText,
} from './rental-bits';

export function RentalRow({
    rental: r,
    compact = false,
}: {
    rental: Rental;
    compact?: boolean;
}) {
    return (
        <li
            className={cn(
                'space-y-3 px-4 py-3',
                r.status === 'overdue' && 'bg-red-50/60 dark:bg-red-950/30',
            )}
        >
            <div className="flex items-start gap-3">
                {!compact && (
                    <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-muted">
                        {r.item?.photo_url ? (
                            <img
                                src={r.item.photo_url}
                                alt=""
                                className="size-full object-cover"
                            />
                        ) : (
                            <ImageIcon className="size-4 text-muted-foreground" />
                        )}
                    </div>
                )}
                <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                        <Link
                            href={r.item ? `/items/${r.item.id}` : '#'}
                            className="min-w-0 font-medium hover:underline"
                        >
                            <span className="line-clamp-1">
                                {r.item?.name ?? 'Deleted item'}
                                {r.quantity > 1 && (
                                    <span className="text-muted-foreground">
                                        {' '}
                                        ×{r.quantity}
                                    </span>
                                )}
                            </span>
                        </Link>
                        <RentalStatusBadge status={r.status} />
                    </div>
                    <p className="truncate text-sm">
                        {r.customer_id ? (
                            <Link
                                href={`/customers/${r.customer_id}`}
                                className="underline-offset-2 hover:underline"
                            >
                                {r.customer?.name ?? r.customer_name}
                            </Link>
                        ) : (
                            r.customer_name
                        )}
                        {r.customer_phone && (
                            <>
                                {' · '}
                                <a
                                    href={`tel:${r.customer_phone}`}
                                    className="inline-flex items-center gap-1 text-muted-foreground underline"
                                >
                                    <Phone className="size-3" />
                                    {r.customer_phone}
                                </a>
                            </>
                        )}
                    </p>
                    <p className="text-xs text-muted-foreground">
                        {formatDate(r.rented_at)} → {formatDate(r.due_at)} ·{' '}
                        <span
                            className={cn(
                                r.status === 'overdue' &&
                                    'font-semibold text-red-700 dark:text-red-400',
                                r.status === 'due_soon' &&
                                    'font-semibold text-amber-700 dark:text-amber-400',
                            )}
                        >
                            {rentalDueText(r)}
                        </span>
                    </p>
                </div>
            </div>
            <div className="flex gap-2">
                {r.status === 'returned' ? (
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                            router.post(
                                `/rentals/${r.id}/reopen`,
                                {},
                                { preserveScroll: true },
                            )
                        }
                    >
                        <RotateCcw /> Reopen
                    </Button>
                ) : (
                    <MarkReturnedButton
                        rental={r}
                        className="flex-1 sm:flex-none"
                    />
                )}
                <Button size="sm" variant="outline" asChild>
                    <Link href={`/rentals/${r.id}/edit`}>
                        <Pencil /> Edit
                    </Link>
                </Button>
            </div>
        </li>
    );
}
