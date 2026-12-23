import { Head, Link, usePage } from '@inertiajs/react';
import {
    Calculator,
    ChevronRight,
    Clock,
    ExternalLink,
    Gauge,
    Ticket,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { PageHeader, PageShell } from '@/components/inventory/page';

type Tool = {
    title: string;
    description: string;
    href: string;
    icon: LucideIcon;
    /** Another site: opens in a new tab (the browser, in the Android app). */
    external?: boolean;
};

/** Handy extras. Add more here as they come. */
const TOOLS: Tool[] = [
    {
        title: 'Remmo Calculator',
        description:
            'Price to tell the customer and put on the invoice, labor quotes by time, and product descriptions written for you.',
        href: '/tools/calculator',
        icon: Calculator,
    },
    {
        title: 'Remmo Clock',
        description: 'Staff time tracker: clock in and out.',
        href: '/tools/clock',
        icon: Clock,
    },
];

/** Only once Autotask is connected. */
const MY_TICKETS: Tool = {
    title: 'My tickets',
    description:
        'Your open Autotask tickets: log time from your phone and change the status. Time counts toward the Team clock right away.',
    href: '/tools/tickets',
    icon: Ticket,
};

const TEAM_CLOCK: Tool = {
    title: 'Team clock',
    description:
        'Today’s Autotask ticket time for everyone, toward the working day — and your past days. Silver, Gold and Diamond days earn Remmies.',
    href: '/tools/team-clock',
    icon: Gauge,
};

export default function ToolsIndex() {
    const { autotaskOn } = usePage().props as { autotaskOn?: boolean };
    const tools = autotaskOn ? [TEAM_CLOCK, MY_TICKETS, ...TOOLS] : TOOLS;

    return (
        <>
            <Head title="Tools" />
            <PageShell className="max-w-3xl">
                <PageHeader
                    title="Tools"
                    description="Handy extras for the job."
                />
                <ul className="grid gap-3 sm:grid-cols-2">
                    {tools.map((t) => (
                        <li key={t.href}>
                            {(() => {
                                const body = (
                                    <>
                                        <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-[#F07569] text-white">
                                            <t.icon className="size-6" />
                                        </span>
                                        <span className="min-w-0 flex-1">
                                            <span className="flex items-center justify-between gap-2 font-semibold">
                                                {t.title}
                                                {t.external ? (
                                                    <ExternalLink className="size-4 text-muted-foreground" />
                                                ) : (
                                                    <ChevronRight className="size-4 text-muted-foreground" />
                                                )}
                                            </span>
                                            <span className="mt-1 block text-sm text-muted-foreground">
                                                {t.description}
                                            </span>
                                        </span>
                                    </>
                                );
                                const cls =
                                    'flex h-full items-start gap-4 rounded-xl border bg-card p-4 shadow-sm transition hover:border-[#F07569] hover:shadow';

                                return t.external ? (
                                    <a
                                        href={t.href}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className={cls}
                                    >
                                        {body}
                                    </a>
                                ) : (
                                    <Link href={t.href} className={cls}>
                                        {body}
                                    </Link>
                                );
                            })()}
                        </li>
                    ))}
                </ul>
            </PageShell>
        </>
    );
}

ToolsIndex.layout = {
    breadcrumbs: [{ title: 'Tools', href: '/tools' }],
};
