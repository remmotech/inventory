import { Head, Link } from '@inertiajs/react';
import { Calculator, ChevronRight } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { PageHeader, PageShell } from '@/components/inventory/page';

type Tool = {
    title: string;
    description: string;
    href: string;
    icon: LucideIcon;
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
];

export default function ToolsIndex() {
    return (
        <>
            <Head title="Tools" />
            <PageShell className="max-w-3xl">
                <PageHeader
                    title="Tools"
                    description="Handy extras for the job."
                />
                <ul className="grid gap-3 sm:grid-cols-2">
                    {TOOLS.map((t) => (
                        <li key={t.href}>
                            <Link
                                href={t.href}
                                className="flex h-full items-start gap-4 rounded-xl border bg-card p-4 shadow-sm transition hover:border-[#F07569] hover:shadow"
                            >
                                <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-[#F07569] text-white">
                                    <t.icon className="size-6" />
                                </span>
                                <span className="min-w-0 flex-1">
                                    <span className="flex items-center justify-between gap-2 font-semibold">
                                        {t.title}
                                        <ChevronRight className="size-4 text-muted-foreground" />
                                    </span>
                                    <span className="mt-1 block text-sm text-muted-foreground">
                                        {t.description}
                                    </span>
                                </span>
                            </Link>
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
