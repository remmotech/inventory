import { Head, router } from '@inertiajs/react';
import {
    CheckCircle2,
    Loader2,
    PlugZap,
    RefreshCw,
    XCircle,
} from 'lucide-react';
import { useState } from 'react';
import Heading from '@/components/heading';
import { Button } from '@/components/ui/button';

type Props = {
    configured: boolean;
    chargesConfigured: boolean;
    settings: {
        username: string | null;
        zone_url: string | null;
        billing_code_taxable: string | null;
        billing_code_nontaxable: string | null;
        charge_type: string | number | null;
        cost_type: string | number | null;
    };
    lastSync: string | null;
    points: {
        people: string[];
        checkedAt: string | null;
        billable: number;
        minimum: number;
        minimumTypes: string;
        other: number;
        ticket: number;
        billableTypes: string;
    };
};

type Pick = { value: string; label: string };
type TestResult =
    | {
          ok: true;
          zone: string;
          billingCodes: {
              id: number;
              name: string;
              useType: number | null;
              billingCodeType: number | null;
              taxCategoryID: number | null;
          }[];
          chargeTypes: Pick[];
          costTypes: Pick[];
      }
    | { ok: false; error: string };

function xsrf(): string {
    const m = document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]+)/);

    return m ? decodeURIComponent(m[1]) : '';
}

function Row({
    label,
    value,
    ok,
}: {
    label: string;
    value: string | null;
    ok?: boolean;
}) {
    return (
        <div className="flex items-center justify-between gap-3 py-2 text-sm">
            <span className="text-muted-foreground">{label}</span>
            <span className="flex items-center gap-1.5 font-mono text-xs">
                {value || (
                    <span className="font-sans text-muted-foreground">
                        not set
                    </span>
                )}
                {ok !== undefined &&
                    (ok ? (
                        <CheckCircle2 className="size-4 text-green-600" />
                    ) : (
                        <XCircle className="size-4 text-red-500" />
                    ))}
            </span>
        </div>
    );
}

export default function AutotaskSettings({
    configured,
    chargesConfigured,
    settings,
    lastSync,
    points,
}: Props) {
    const [testing, setTesting] = useState(false);
    const [syncing, setSyncing] = useState(false);
    const [result, setResult] = useState<TestResult | null>(null);

    const test = async () => {
        setTesting(true);
        setResult(null);

        try {
            const res = await fetch('/settings/autotask/test', {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                    'X-XSRF-TOKEN': xsrf(),
                },
            });
            setResult(await res.json());
        } catch {
            setResult({ ok: false, error: 'Could not reach the server.' });
        } finally {
            setTesting(false);
        }
    };

    return (
        <>
            <Head title="Autotask" />
            <div className="space-y-6">
                <Heading
                    variant="small"
                    title="Autotask"
                    description="Bring in your Autotask companies as customers, and post sale and rental charges to their contracts or tickets."
                />

                <div className="divide-y rounded-lg border px-4">
                    <Row
                        label="API user (AUTOTASK_USERNAME)"
                        value={settings.username}
                        ok={configured}
                    />
                    <Row
                        label="Zone"
                        value={settings.zone_url ?? 'found automatically'}
                    />
                    <Row
                        label="Taxable billing code ID"
                        value={settings.billing_code_taxable}
                        ok={!!settings.billing_code_taxable}
                    />
                    <Row
                        label="Non-taxable billing code ID"
                        value={settings.billing_code_nontaxable}
                        ok={!!settings.billing_code_nontaxable}
                    />
                    <Row
                        label="Charge type"
                        value={
                            settings.charge_type == null
                                ? null
                                : String(settings.charge_type)
                        }
                    />
                    <Row
                        label="Cost type (ticket charges)"
                        value={
                            settings.cost_type == null
                                ? null
                                : String(settings.cost_type)
                        }
                    />
                    <Row
                        label="Last customer sync"
                        value={
                            lastSync
                                ? new Date(lastSync).toLocaleString()
                                : null
                        }
                    />
                </div>

                {!configured ? (
                    <div className="space-y-2 rounded-lg bg-muted p-4 text-sm">
                        <p className="font-medium">
                            Not connected yet. Everything still works —
                            customers and charges are kept in this app.
                        </p>
                        <p>
                            To connect, create an <b>API-only user</b> in
                            Autotask (Admin → Resources/Users → New API User),
                            with a security level that can read Companies and
                            Contracts and add charges. Then put these in the
                            server’s <code>.env</code> file and restart:
                        </p>
                        <pre className="overflow-x-auto rounded bg-background p-3 text-xs">{`AUTOTASK_USERNAME=apiuser@yourcompany.com
AUTOTASK_SECRET=the-secret
AUTOTASK_INTEGRATION_CODE=your-tracking-identifier
AUTOTASK_BILLING_CODE_TAXABLE=
AUTOTASK_BILLING_CODE_NONTAXABLE=`}</pre>
                        <p className="text-muted-foreground">
                            Then come back here and tap “Test connection” to
                            find the billing code IDs.
                        </p>
                    </div>
                ) : (
                    !chargesConfigured && (
                        <p className="rounded-lg bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
                            Customers can sync, but charges stay in this app
                            until both billing code IDs are set. Tap “Test
                            connection” to see them, then add them to{' '}
                            <code>.env</code>.
                        </p>
                    )
                )}

                <div className="flex flex-wrap gap-2">
                    <Button onClick={test} disabled={!configured || testing}>
                        {testing ? (
                            <Loader2 className="animate-spin" />
                        ) : (
                            <PlugZap />
                        )}{' '}
                        Test connection
                    </Button>
                    <Button
                        variant="outline"
                        disabled={!configured || syncing}
                        onClick={() =>
                            router.post(
                                '/autotask/sync',
                                {},
                                {
                                    preserveScroll: true,
                                    onStart: () => setSyncing(true),
                                    onFinish: () => setSyncing(false),
                                },
                            )
                        }
                    >
                        {syncing ? (
                            <Loader2 className="animate-spin" />
                        ) : (
                            <RefreshCw />
                        )}{' '}
                        Sync customers now
                    </Button>
                </div>

                {/* After the how-to-connect: why it's worth it. */}
                <div className="space-y-3 rounded-lg border p-4">
                    <p className="text-sm font-medium">
                        {configured
                            ? 'What the connection does for you'
                            : 'Why connect Autotask'}
                    </p>
                    <ul className="space-y-2.5 text-sm">
                        {[
                            [
                                'No double typing',
                                'Your Autotask companies come in as customers on their own (every morning, or with Sync customers now), with their phone and address.',
                            ],
                            [
                                'Charges go straight to billing',
                                'Sales and rental charges post to the customer’s contract or ticket in Autotask, so they land on the invoice without re-entering them.',
                            ],
                            [
                                'Tax handled right',
                                'Taxable and non-taxable items post with the right billing code.',
                            ],
                            [
                                'Fewer mistakes',
                                'A ticket number is checked against Autotask before a charge posts, and a charge is never posted twice. If something fails, the reason shows on the charge so you can fix it and post again.',
                            ],
                            [
                                'Reward the team for finishing work',
                                `Time on tickets earns gold points: ${points.billable} for each half hour of ${points.billableTypes} (the work we can bill properly), ${points.minimum} for each half hour of ${points.minimumTypes} (minimum service charge, at least ${points.minimum} even under half an hour), ${points.other} for each half hour of any other work type, and ${points.ticket} more when a ticket moves past Waiting To Complete. People are motivated to get tasks done and log their time.`,
                            ],
                            [
                                'Nothing is lost if it’s off',
                                'Without Autotask, customers and charges simply stay in this app, and you can connect any time later.',
                            ],
                        ].map(([title, text]) => (
                            <li key={title} className="flex gap-2.5">
                                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[#D45F54]" />
                                <span>
                                    <span className="font-medium">
                                        {title}.
                                    </span>{' '}
                                    <span className="text-muted-foreground">
                                        {text}
                                    </span>
                                </span>
                            </li>
                        ))}
                    </ul>
                </div>

                {configured && (
                    <div className="space-y-1.5 rounded-lg border p-4 text-sm">
                        <p className="font-medium">Gold points from Autotask</p>
                        <p className="text-muted-foreground">
                            {points.people.length
                                ? `Earning points: ${points.people.join(', ')} (matched to Autotask by email).`
                                : 'Nobody matched yet: a team member’s email here has to be the same as in Autotask.'}{' '}
                            Checked every half hour
                            {points.checkedAt
                                ? `, last at ${new Date(points.checkedAt).toLocaleString()}`
                                : ''}
                            . Amounts can be changed in Admin → Rewards.
                        </p>
                    </div>
                )}

                {result && !result.ok && (
                    <p className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-100">
                        <XCircle className="mt-0.5 size-4 shrink-0" />{' '}
                        {result.error}
                    </p>
                )}

                {result?.ok && (
                    <div className="space-y-4">
                        <p className="flex items-center gap-2 text-sm text-green-700 dark:text-green-400">
                            <CheckCircle2 className="size-4" /> Connected — zone{' '}
                            {result.zone}
                        </p>

                        <div>
                            <h3 className="mb-1 text-sm font-medium">
                                Billing codes (Material Cost Codes)
                            </h3>
                            <p className="mb-2 text-xs text-muted-foreground">
                                Pick one for taxable items and one for
                                non-taxable, and put their IDs in{' '}
                                <code>AUTOTASK_BILLING_CODE_TAXABLE</code> /{' '}
                                <code>AUTOTASK_BILLING_CODE_NONTAXABLE</code>.
                            </p>
                            <div className="max-h-72 overflow-y-auto rounded-lg border">
                                <table className="w-full text-sm">
                                    <thead className="sticky top-0 bg-muted text-left text-xs text-muted-foreground">
                                        <tr>
                                            <th className="px-3 py-2">ID</th>
                                            <th className="px-3 py-2">Name</th>
                                            <th className="px-3 py-2">
                                                Tax category
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y">
                                        {result.billingCodes.length === 0 && (
                                            <tr>
                                                <td
                                                    colSpan={3}
                                                    className="px-3 py-4 text-center text-muted-foreground"
                                                >
                                                    No active Material Cost
                                                    Codes found.
                                                </td>
                                            </tr>
                                        )}
                                        {result.billingCodes.map((b) => (
                                            <tr
                                                key={b.id}
                                                className={
                                                    String(b.id) ===
                                                        settings.billing_code_taxable ||
                                                    String(b.id) ===
                                                        settings.billing_code_nontaxable
                                                        ? 'bg-green-50 dark:bg-green-950'
                                                        : ''
                                                }
                                            >
                                                <td className="px-3 py-2 font-mono text-xs">
                                                    {b.id}
                                                </td>
                                                <td className="px-3 py-2">
                                                    {b.name}
                                                </td>
                                                <td className="px-3 py-2 text-xs text-muted-foreground">
                                                    {b.taxCategoryID ?? '—'}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        <div className="grid gap-4 sm:grid-cols-2">
                            {[
                                {
                                    title: 'Charge types',
                                    env: 'AUTOTASK_CHARGE_TYPE',
                                    list: result.chargeTypes,
                                    current: settings.charge_type,
                                },
                                {
                                    title: 'Cost types (ticket charges)',
                                    env: 'AUTOTASK_COST_TYPE',
                                    list: result.costTypes,
                                    current: settings.cost_type,
                                },
                            ].map((g) => (
                                <div key={g.env}>
                                    <h3 className="mb-1 text-sm font-medium">
                                        {g.title}
                                    </h3>
                                    <p className="mb-2 text-xs text-muted-foreground">
                                        Set with <code>{g.env}</code>
                                    </p>
                                    <ul className="divide-y rounded-lg border text-sm">
                                        {g.list.map((p) => (
                                            <li
                                                key={p.value}
                                                className="flex justify-between px-3 py-1.5"
                                            >
                                                <span>{p.label}</span>
                                                <span className="font-mono text-xs">
                                                    {p.value}
                                                    {p.value ===
                                                        String(g.current) &&
                                                        ' ✓'}
                                                </span>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            ))}
                        </div>
                    </div>
                )}
            </div>
        </>
    );
}

AutotaskSettings.layout = {
    breadcrumbs: [
        { title: 'Settings', href: '/settings' },
        { title: 'Autotask', href: '/settings/autotask' },
    ],
};
