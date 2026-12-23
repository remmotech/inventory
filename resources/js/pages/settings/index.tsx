import { Head, Link, usePage } from '@inertiajs/react';
import { ChevronRight } from 'lucide-react';
import { settingsNavGroups } from '@/components/settings-nav';
import { toUrl } from '@/lib/utils';

/** One line under each setting, so the list says what's behind it. */
const HINTS: Record<string, string> = {
    Profile: 'Name, email, username',
    Security: 'Password, two-step sign-in, app lock',
    Notifications: 'Alerts by email and on your phone',
    Appearance: 'Light or dark, call quality on calls',
    Locations: 'Rooms, shelves and where things live',
    Categories: 'Groups for your items',
    'Android app': 'Updates, and (admins) which phones have the app',
    Autotask: 'Customers and billing',
    Archive: 'Items you put away',
    Users: 'People, invites and access',
    Activity: 'Who changed what',
    Storage: 'Disk space and clean-up',
    Rewards: 'Prizes for Remmies',
    'Days off': 'Yom Tov and days off for the Team clock',
    'Game questions': '“Who’s most likely to…” questions',
    'Push notifications': 'Phone notification setup',
};

/** Settings home: every setting in groups, like a phone’s own Settings app. */
export default function SettingsIndex() {
    const page = usePage<{ auth: { user: { is_admin?: boolean } | null } }>();
    const groups = settingsNavGroups(page.props.auth.user?.is_admin === true);

    return (
        <>
            <Head title="Settings" />
            <div className="space-y-6">
                {groups.map((g) => (
                    <section key={g.title} className="space-y-1.5">
                        <h2 className="px-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                            {g.title}
                        </h2>
                        <ul className="divide-y overflow-hidden rounded-xl border bg-card shadow-xs">
                            {g.items.map((item) => (
                                <li key={toUrl(item.href)}>
                                    <Link
                                        href={item.href}
                                        prefetch
                                        className="flex items-center gap-3 px-3.5 py-3 transition-colors hover:bg-muted/50 active:bg-muted"
                                    >
                                        {item.icon && (
                                            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#F07569]/10 text-[#D45F54]">
                                                <item.icon className="size-4" />
                                            </span>
                                        )}
                                        <span className="min-w-0 flex-1">
                                            <span className="block text-sm font-medium">
                                                {item.title}
                                            </span>
                                            {HINTS[item.title] && (
                                                <span className="block truncate text-xs text-muted-foreground">
                                                    {HINTS[item.title]}
                                                </span>
                                            )}
                                        </span>
                                        <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    </section>
                ))}
            </div>
        </>
    );
}

SettingsIndex.layout = {
    breadcrumbs: [{ title: 'Settings', href: '/settings' }],
};
