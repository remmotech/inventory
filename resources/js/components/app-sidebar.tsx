import { Link, router, usePage } from '@inertiajs/react';
import {
    ArrowLeft,
    Bell,
    Boxes,
    CalendarClock,
    ChevronLeft,
    LayoutGrid,
    MapPin,
    MessagesSquare,
    Radar,
    Receipt,
    RefreshCw,
    ScanLine,
    Tags,
    Users,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import AppLogo from '@/components/app-logo';
import { NavMain } from '@/components/nav-main';
import { isSettingsUrl, settingsNavGroups } from '@/components/settings-nav';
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
    useSidebar,
} from '@/components/ui/sidebar';
import { useCurrentUrl } from '@/hooks/use-current-url';
import { useChatUnread } from '@/lib/chat-live';
import type { NavItem } from '@/types';

const setupNav: NavItem[] = [
    { title: 'Locations', href: '/locations', icon: MapPin },
    { title: 'Categories', href: '/categories', icon: Tags },
];

export function AppSidebar() {
    const page = usePage<{
        unreadAlerts: number;
        overdueRentals: number;
        failedCharges: number;
        auth: { user: { is_admin?: boolean } | null };
    }>();
    const { unreadAlerts, overdueRentals, failedCharges, auth } = page.props;
    // Unread chat messages, kept live (see components/chat/chat-live.tsx).
    const chatUnreadCount = useChatUnread();
    // In Settings the side menu shows the Settings links instead.
    const inSettings = isSettingsUrl(page.url);
    // Settings (with Users, Push and App installs for admins) is in the account menu at the bottom.
    const setupLinks: NavItem[] = setupNav;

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
    const { isMobile, openMobile, setOpenMobile, setOpen } = useSidebar();

    // Touch tablets (up to ~1280px wide): start with the slim icon menu so the page gets the
    // room. Only until someone opens or closes the menu themselves (that choice is remembered).
    useEffect(() => {
        const chosen = document.cookie.includes('sidebar_state=');
        const touchTablet = window.matchMedia(
            '(pointer: coarse) and (min-width: 768px) and (max-width: 1279px)',
        ).matches;

        if (!chosen && touchTablet) {
            setOpen(false);
        }
    }, [setOpen]);
    const [refreshing, setRefreshing] = useState(false);

    // On phones the menu slides over the page: close it as soon as a link in it is tapped…
    const closeOnLinkTap = (e: React.MouseEvent) => {
        if (isMobile && (e.target as HTMLElement).closest('a')) {
            setOpenMobile(false);
        }
    };

    // …and whenever the app moves to another page some other way (e.g. Settings in the
    // account menu). Same-page reloads, like the dashboard's polling, leave it open.
    const lastPath = useRef(
        typeof window !== 'undefined' ? window.location.pathname : '',
    );
    useEffect(
        () =>
            router.on('navigate', () => {
                const path = window.location.pathname;

                if (path !== lastPath.current) {
                    lastPath.current = path;
                    setOpenMobile(false);
                }
            }),
        [setOpenMobile],
    );

    return (
        <Sidebar collapsible="icon" variant="inset">
            <SidebarHeader onClickCapture={closeOnLinkTap}>
                <div className="flex items-center gap-1">
                    <SidebarMenu className="min-w-0 flex-1">
                        <SidebarMenuItem>
                            <SidebarMenuButton size="lg" asChild>
                                <Link href="/dashboard" prefetch>
                                    <AppLogo />
                                </Link>
                            </SidebarMenuButton>
                        </SidebarMenuItem>
                    </SidebarMenu>
                    {isMobile && openMobile && (
                        <button
                            type="button"
                            onClick={() => {
                                // Full reload: fresh data and the newest version of the app's pages.
                                setRefreshing(true);
                                window.location.reload();
                            }}
                            className="flex size-10 shrink-0 items-center justify-center rounded-md text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                            aria-label="Refresh"
                            title="Refresh"
                        >
                            <RefreshCw
                                className={`size-5 ${refreshing ? 'animate-spin' : ''}`}
                            />
                        </button>
                    )}
                    {isMobile && openMobile && (
                        <button
                            type="button"
                            onClick={() => setOpenMobile(false)}
                            className="flex size-10 shrink-0 items-center justify-center rounded-md text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                            aria-label="Close menu"
                            title="Close menu"
                        >
                            <ChevronLeft className="size-6" />
                        </button>
                    )}
                </div>
            </SidebarHeader>

            <SidebarContent onClickCapture={closeOnLinkTap}>
                {inSettings ? (
                    <>
                        <SidebarGroup className="px-2 py-0">
                            <SidebarMenu>
                                <SidebarMenuItem>
                                    <SidebarMenuButton
                                        asChild
                                        tooltip={{
                                            children: 'Back to the app',
                                        }}
                                    >
                                        <Link href="/dashboard" prefetch>
                                            <ArrowLeft />
                                            <span>Back to the app</span>
                                        </Link>
                                    </SidebarMenuButton>
                                </SidebarMenuItem>
                            </SidebarMenu>
                        </SidebarGroup>
                        {settingsNavGroups(auth.user?.is_admin === true).map(
                            (group) => (
                                <SidebarGroup
                                    key={group.title}
                                    className="px-2 py-0"
                                >
                                    <SidebarGroupLabel>
                                        {group.title}
                                    </SidebarGroupLabel>
                                    <SidebarMenu>
                                        {group.items.map((item) => (
                                            <SidebarMenuItem key={item.title}>
                                                <SidebarMenuButton
                                                    asChild
                                                    isActive={isCurrentOrParentUrl(
                                                        item.href,
                                                    )}
                                                    tooltip={{
                                                        children: item.title,
                                                    }}
                                                >
                                                    <Link
                                                        href={item.href}
                                                        prefetch
                                                    >
                                                        {item.icon && (
                                                            <item.icon />
                                                        )}
                                                        <span>
                                                            {item.title}
                                                        </span>
                                                    </Link>
                                                </SidebarMenuButton>
                                            </SidebarMenuItem>
                                        ))}
                                    </SidebarMenu>
                                </SidebarGroup>
                            ),
                        )}
                    </>
                ) : (
                    <>
                        <NavMain items={inventoryNav} />

                        <SidebarGroup className="px-2 py-0">
                            <SidebarMenu>
                                <SidebarMenuItem>
                                    <SidebarMenuButton
                                        asChild
                                        isActive={isCurrentOrParentUrl(
                                            '/alerts',
                                        )}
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
                                <SidebarMenuItem>
                                    <SidebarMenuButton
                                        asChild
                                        isActive={isCurrentOrParentUrl('/chat')}
                                        tooltip={{ children: 'Chat' }}
                                    >
                                        <Link href="/chat">
                                            <MessagesSquare />
                                            <span>Chat</span>
                                        </Link>
                                    </SidebarMenuButton>
                                    {chatUnreadCount > 0 && (
                                        <SidebarMenuBadge className="bg-primary text-primary-foreground">
                                            {chatUnreadCount > 99
                                                ? '99+'
                                                : chatUnreadCount}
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
                                            isActive={isCurrentOrParentUrl(
                                                item.href,
                                            )}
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
                    </>
                )}
            </SidebarContent>

            <SidebarFooter onClickCapture={closeOnLinkTap}>
                <NavUser />
            </SidebarFooter>
        </Sidebar>
    );
}
