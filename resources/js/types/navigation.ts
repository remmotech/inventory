import type { InertiaLinkProps } from '@inertiajs/react';
import type { LucideIcon } from 'lucide-react';

export type BreadcrumbItem = {
    title: string;
    href: NonNullable<InertiaLinkProps['href']>;
};

export type NavItem = {
    title: string;
    href: NonNullable<InertiaLinkProps['href']>;
    icon?: LucideIcon | null;
    isActive?: boolean;
    /** Red count bubble (e.g. overdue rentals). Hidden when 0. */
    badge?: number;
    /** Other pages that belong to this item (it stays highlighted there). */
    also?: string[];
    /** Badge colour (default red) and text (default the number). */
    badgeClassName?: string;
    badgeText?: string;
};
