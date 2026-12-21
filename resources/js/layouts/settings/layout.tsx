import { Link, usePage } from '@inertiajs/react';
import { House } from 'lucide-react';
import type { PropsWithChildren } from 'react';
import { useEffect, useRef } from 'react';
import Heading from '@/components/heading';
import { settingsNavGroups } from '@/components/settings-nav';
import { Button } from '@/components/ui/button';
import { useCurrentUrl } from '@/hooks/use-current-url';
import { cn, toUrl } from '@/lib/utils';

/**
 * Settings pages. The Settings links are in the side menu (it switches to them while you're
 * here); on phones they're also a row of tabs at the top, so the content is right below.
 */
export default function SettingsLayout({ children }: PropsWithChildren) {
    const { isCurrentOrParentUrl } = useCurrentUrl();
    const page = usePage<{ auth: { user: { is_admin?: boolean } | null } }>();
    const isAdmin = page.props.auth.user?.is_admin === true;
    const items = settingsNavGroups(isAdmin).flatMap((g) => g.items);
    // Admin pages (lists of users and phones) need more room than a settings form.
    const wide = /^\/(admin|categories|locations)/.test(page.url);

    // Keep the current tab in view in the phone tab row.
    const tabs = useRef<HTMLDivElement>(null);
    useEffect(() => {
        tabs.current
            ?.querySelector<HTMLElement>('[aria-current="page"]')
            ?.scrollIntoView({ block: 'nearest', inline: 'center' });
    }, [page.url]);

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

            <nav
                ref={tabs}
                aria-label="Settings"
                className="-mx-4 -mt-4 mb-6 flex [scrollbar-width:none] gap-2 overflow-x-auto px-4 pb-2 lg:hidden"
            >
                {items.map((item) => {
                    const active = isCurrentOrParentUrl(item.href);

                    return (
                        <Link
                            key={toUrl(item.href)}
                            href={item.href}
                            prefetch
                            aria-current={active ? 'page' : undefined}
                            className={cn(
                                'flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm whitespace-nowrap transition-colors',
                                active
                                    ? 'border-primary bg-primary text-primary-foreground'
                                    : 'bg-background text-muted-foreground hover:text-foreground',
                            )}
                        >
                            {item.icon && <item.icon className="size-4" />}
                            {item.title}
                        </Link>
                    );
                })}
            </nav>

            <section
                key={page.url.split(/[?#]/)[0]}
                className={cn(
                    'page-enter space-y-12',
                    wide ? 'max-w-3xl' : 'max-w-xl',
                )}
            >
                {children}
            </section>
        </div>
    );
}
