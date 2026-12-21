import { Link } from '@inertiajs/react';
import {
    CalendarClock,
    ExternalLink,
    Pencil,
    ShoppingCart,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { LookupResult } from '@/types';

type Existing = NonNullable<LookupResult['existing']>;

/**
 * What you can do with a scanned item that's already in inventory: Sell it (Sellable),
 * Rent it out (Rentable), or open it. Internal items say how to make them sellable/rentable.
 */
export function ExistingItemActions({
    item,
    className = '',
}: {
    item: Existing;
    className?: string;
}) {
    const soldOut = item.quantity <= 0;

    if (item.archived) {
        return (
            <div className={`space-y-2 ${className}`}>
                <p className="text-sm text-muted-foreground">
                    This item is archived. Restore it on its page to sell or
                    rent it again.
                </p>
                <Button variant="outline" className="h-11 w-full" asChild>
                    <Link href={item.url}>
                        <ExternalLink /> Open item
                    </Link>
                </Button>
            </div>
        );
    }

    return (
        <div className={`grid grid-cols-2 gap-2 ${className}`}>
            {item.type === 'sellable' &&
                (soldOut ? (
                    <Button className="h-11" disabled>
                        <ShoppingCart /> Sold out
                    </Button>
                ) : (
                    <Button className="h-11" asChild>
                        <Link href={`/sales/create?item=${item.id}`}>
                            <ShoppingCart /> Sell
                        </Link>
                    </Button>
                ))}
            {item.type === 'rentable' && (
                <Button className="h-11" asChild>
                    <Link href={`/rentals/create?item=${item.id}`}>
                        <CalendarClock /> Rent out
                    </Link>
                </Button>
            )}
            {item.type !== 'sellable' && item.type !== 'rentable' && (
                <Button variant="outline" className="h-11" asChild>
                    <Link
                        href={`/items/${item.id}/edit`}
                        title="It's an Internal item (your own gear). Change its type to sell or rent it."
                    >
                        <Pencil /> Make sellable or rentable
                    </Link>
                </Button>
            )}
            <Button variant="outline" className="h-11" asChild>
                <Link href={item.url}>
                    <ExternalLink /> Open item
                </Link>
            </Button>
        </div>
    );
}
