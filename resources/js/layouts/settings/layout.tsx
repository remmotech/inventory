import { Link, usePage } from '@inertiajs/react';
import { House } from 'lucide-react';
import type { PropsWithChildren } from 'react';
import Heading from '@/components/heading';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * Settings pages. On computers the Settings links are in the side menu (it switches to them
 * while you're here). On phones, Settings opens a grouped list (/settings); the top bar's
 * back arrow and "Settings ›" lead back to it.
 */
export default function SettingsLayout({ children }: PropsWithChildren) {
    const page = usePage<{ auth: { user: { is_admin?: boolean } | null } }>();
    const isAdmin = page.props.auth.user?.is_admin === true;
    const path = page.url.split(/[?#]/)[0];
    const home = path === '/settings';
    // Admin pages (lists of users and phones) need more room than a settings form.
    const wide = /^\/(admin|categories|locations)/.test(path);

    return (
        <div className="px-4 pt-3 pb-6 lg:py-6">
            {/* Computers: the heading (the side menu has the links). */}
            <div className="mb-8 hidden items-start justify-between gap-4 lg:flex">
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

            <section
                key={path}
                className={cn(
                    'page-enter space-y-8 lg:space-y-12',
                    home || !wide ? 'max-w-xl' : 'max-w-3xl',
                )}
            >
                {children}
            </section>
        </div>
    );
}
