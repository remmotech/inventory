import { Link, usePage } from '@inertiajs/react';
import {
    Bell,
    House,
    BellRing,
    ChartColumn,
    Lock,
    Palette,
    PlugZap,
    Smartphone,
    UserRound,
    Users,
} from 'lucide-react';
import type { PropsWithChildren } from 'react';
import Heading from '@/components/heading';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { useCurrentUrl } from '@/hooks/use-current-url';
import { cn, toUrl } from '@/lib/utils';
import { edit as editAppearance } from '@/routes/appearance';
import { edit } from '@/routes/profile';
import { edit as editSecurity } from '@/routes/security';
import type { NavItem } from '@/types';

type NavGroup = { title: string; items: NavItem[]; adminOnly?: boolean };

const navGroups: NavGroup[] = [
    {
        title: 'Your account',
        items: [
            { title: 'Profile', href: edit(), icon: UserRound },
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
        title: 'App',
        items: [
            {
                title: 'Android app',
                href: '/settings/android',
                icon: Smartphone,
            },
            { title: 'Autotask', href: '/settings/autotask', icon: PlugZap },
        ],
    },
    {
        title: 'Admin',
        adminOnly: true,
        items: [
            { title: 'Users', href: '/admin/users', icon: Users },
            {
                title: 'Push notifications',
                href: '/admin/push',
                icon: BellRing,
            },
            {
                title: 'App installs',
                href: '/admin/installs',
                icon: ChartColumn,
            },
        ],
    },
];

export default function SettingsLayout({ children }: PropsWithChildren) {
    const { isCurrentOrParentUrl } = useCurrentUrl();
    const page = usePage<{ auth: { user: { is_admin?: boolean } | null } }>();
    const isAdmin = page.props.auth.user?.is_admin === true;
    const groups = navGroups.filter((g) => !g.adminOnly || isAdmin);
    // Admin pages (lists of users and phones) need more room than a settings form.
    const wide = page.url.startsWith('/admin');

    return (
        <div className="px-4 py-6">
            <div className="flex items-start justify-between gap-4">
                <Heading
                    title="Settings"
                    description={
                        isAdmin
                            ? 'Your account, the app, and managing users and phones'
                            : 'Your account and the app'
                    }
                />
                <Button variant="outline" asChild className="h-10 shrink-0">
                    <Link href="/dashboard">
                        <House /> Home
                    </Link>
                </Button>
            </div>

            <div className="flex flex-col lg:flex-row lg:space-x-12">
                <aside className="w-full max-w-xl lg:w-48">
                    <nav className="flex flex-col gap-5" aria-label="Settings">
                        {groups.map((group) => (
                            <div key={group.title} className="space-y-1">
                                <p className="px-3 pb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                                    {group.title}
                                </p>
                                {group.items.map((item) => (
                                    <Button
                                        key={toUrl(item.href)}
                                        size="sm"
                                        variant="ghost"
                                        asChild
                                        className={cn(
                                            'h-10 w-full justify-start lg:h-8',
                                            {
                                                'bg-muted':
                                                    isCurrentOrParentUrl(
                                                        item.href,
                                                    ),
                                            },
                                        )}
                                    >
                                        <Link href={item.href}>
                                            {item.icon && (
                                                <item.icon className="h-4 w-4" />
                                            )}
                                            {item.title}
                                        </Link>
                                    </Button>
                                ))}
                            </div>
                        ))}
                    </nav>
                </aside>

                <Separator className="my-6 lg:hidden" />

                <div
                    className={cn(
                        'flex-1',
                        wide ? 'min-w-0 md:max-w-4xl' : 'md:max-w-2xl',
                    )}
                >
                    <section
                        className={cn(
                            'space-y-12',
                            wide ? 'max-w-3xl' : 'max-w-xl',
                        )}
                    >
                        {children}
                    </section>
                </div>
            </div>
        </div>
    );
}
