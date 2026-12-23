import {
    Gamepad2,
    Gift,
    HardDrive,
    Archive,
    Bell,
    BellRing,
    History,
    Lock,
    MapPin,
    Palette,
    PlugZap,
    Smartphone,
    Tags,
    UserRound,
    Users,
    CalendarOff,
} from 'lucide-react';
import { edit as editAppearance } from '@/routes/appearance';
import { edit as editProfile } from '@/routes/profile';
import { edit as editSecurity } from '@/routes/security';
import type { NavItem } from '@/types';

export type SettingsNavGroup = { title: string; items: NavItem[] };

/** The Settings links, shown in the side menu while you're in Settings (and as tabs on phones). */
export function settingsNavGroups(isAdmin: boolean): SettingsNavGroup[] {
    const groups: SettingsNavGroup[] = [
        {
            title: 'Your account',
            items: [
                { title: 'Profile', href: editProfile(), icon: UserRound },
                { title: 'Security', href: editSecurity(), icon: Lock },
                {
                    title: 'Notifications',
                    href: '/settings/notifications',
                    icon: Bell,
                },
                { title: 'Appearance', href: editAppearance(), icon: Palette },
            ],
        },
        {
            title: 'Inventory setup',
            items: [
                { title: 'Locations', href: '/locations', icon: MapPin },
                { title: 'Categories', href: '/categories', icon: Tags },
            ],
        },
        {
            title: 'App',
            items: [
                {
                    title: 'Android app',
                    href: '/settings/android',
                    icon: Smartphone,
                },
                {
                    title: 'Autotask',
                    href: '/settings/autotask',
                    icon: PlugZap,
                },
                {
                    title: 'Archive',
                    href: '/settings/archive',
                    icon: Archive,
                },
            ],
        },
    ];

    if (isAdmin) {
        groups.push({
            title: 'Admin',
            items: [
                { title: 'Users', href: '/admin/users', icon: Users },
                { title: 'Activity', href: '/admin/activity', icon: History },
                { title: 'Storage', href: '/admin/storage', icon: HardDrive },
                { title: 'Rewards', href: '/admin/rewards', icon: Gift },
                {
                    title: 'Days off',
                    href: '/admin/days-off',
                    icon: CalendarOff,
                },
                {
                    title: 'Game questions',
                    href: '/admin/games',
                    icon: Gamepad2,
                },
                {
                    title: 'Push notifications',
                    href: '/admin/push',
                    icon: BellRing,
                },
            ],
        });
    }

    return groups;
}

/** Settings and the admin pages share the Settings menu. */
export function isSettingsUrl(url: string): boolean {
    return /^\/(settings|admin|categories|locations)(\/|$|\?)/.test(url);
}
