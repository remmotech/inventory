import { Link, usePage } from '@inertiajs/react';
import {
    Bell,
    Boxes,
    CalendarClock,
    LayoutGrid,
    MapPin,
    Radar,
    Receipt,
    ScanLine,
    ShieldCheck,
    Tags,
    Users,
} from 'lucide-react';
import AppLogo from '@/components/app-logo';
import { NavMain } from '@/components/nav-main';
import { NavUser } from '@/components/nav-user';
import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarGroup,
    SidebarGroupLabel,
    SidebarHeader,
    SidebarMenu,
    SidebarMenuBadge,
    SidebarMenuButton,
    SidebarMenuItem,
} from '@/components/ui/sidebar';
import { useCurrentUrl } from '@/hooks/use-current-url';
import type { NavItem } from '@/types';

const setupNav: NavItem[] = [
    { title: 'Locations', href: '/locations', icon: MapPin },
    { title: 'Categories', href: '/categories', icon: Tags },
];

export function AppSidebar() {
    const { unreadAlerts, overdueRentals, failedCharges, auth } = usePage<{
        unreadAlerts: number;
        overdueRentals: number;
        failedCharges: number;
        auth: { user: { is_admin?: boolean } | null };
    }>().props;
    const setupLinks: NavItem[] = auth.user?.is_admin
        ? [
              ...setupNav,
              { title: 'Users', href: '/admin/users', icon: ShieldCheck },
          ]
        : setupNav;

    const inventoryNav: NavItem[] = [
        { title: 'Dashboard', href: '/dashboard', icon: LayoutGrid },
        { title: 'Scan', href: '/scan', icon: ScanLine },
        { title: 'Items', href: '/items', icon: Boxes },
        {
            title: 'Rentals',
            href: '/rentals',
            icon: CalendarClock,
            badge: overdueRentals,
        },
        {
            title: 'Customers',
            href: '/customers',
            icon: Users,
            badge: failedCharges,
        },
        { title: 'Sales', href: '/sales', icon: Receipt },
        { title: 'Trackers', href: '/trackers', icon: Radar },
    ];
    const { isCurrentOrParentUrl } = useCurrentUrl();

    return (
        <Sidebar collapsible="icon" variant="inset">
            <SidebarHeader>
                <SidebarMenu>
                    <SidebarMenuItem>
                        <SidebarMenuButton size="lg" asChild>
                            <Link href="/dashboard" prefetch>
                                <AppLogo />
                            </Link>
                        </SidebarMenuButton>
                    </SidebarMenuItem>
                </SidebarMenu>
            </SidebarHeader>

            <SidebarContent>
                <NavMain items={inventoryNav} />

                <SidebarGroup className="px-2 py-0">
                    <SidebarMenu>
                        <SidebarMenuItem>
                            <SidebarMenuButton
                                asChild
                                isActive={isCurrentOrParentUrl('/alerts')}
                                tooltip={{ children: 'Alerts' }}
                            >
                                <Link href="/alerts" prefetch>
                                    <Bell />
                                    <span>Alerts</span>
                                </Link>
                            </SidebarMenuButton>
                            {unreadAlerts > 0 && (
                                <SidebarMenuBadge className="bg-red-500 text-white">
                                    {unreadAlerts}
                                </SidebarMenuBadge>
                            )}
                        </SidebarMenuItem>
                    </SidebarMenu>
                </SidebarGroup>

                <SidebarGroup className="px-2 py-0">
                    <SidebarGroupLabel>Setup</SidebarGroupLabel>
                    <SidebarMenu>
                        {setupLinks.map((item) => (
                            <SidebarMenuItem key={item.title}>
                                <SidebarMenuButton
                                    asChild
                                    isActive={isCurrentOrParentUrl(item.href)}
                                    tooltip={{ children: item.title }}
                                >
                                    <Link href={item.href} prefetch>
                                        {item.icon && <item.icon />}
                                        <span>{item.title}</span>
                                    </Link>
                                </SidebarMenuButton>
                            </SidebarMenuItem>
                        ))}
                    </SidebarMenu>
                </SidebarGroup>
            </SidebarContent>

            <SidebarFooter>
                <NavUser />
            </SidebarFooter>
        </Sidebar>
    );
}
