import { Head } from '@inertiajs/react';
import {
    Check,
    Clock,
    Copy,
    FileText,
    Loader2,
    RotateCcw,
    Tag,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { AddToQuote } from '@/components/inventory/add-to-quote';
import { salePrice } from '@/components/inventory/pricing';
import { cn } from '@/lib/utils';

/**
 * Remmo Calculator, inside the app (same rules as cal.remmotech.com):
 *   Price       - what to tell the customer and put on the invoice (13% markup, tax as bought)
 *   Time        - labor quote in 30-minute blocks (remote / on-site, first / return visit)
 *   Description - a product description written from pasted specs (Google AI, your own key)
 * Rates, key and writing rules are remembered on this device.
 */

const CORAL = '#F07569';

// Labor rates.
const RATE_REMOTE = 95; // first 30 min, remote
const RATE_ONSITE = 115; // first 30 min, on-site
const RATE_EXTRA = 65; // each additional 30 min, and all return-visit time

// Description: the lite model answers fast; the other is often busy.
const AI_MODELS = ['gemini-flash-lite-latest', 'gemini-flash-latest'];
const AI_URL = 'https://generativelanguage.googleapis.com/v1beta/models/';
const DEFAULT_RULES = `You write short product descriptions for a small IT company's quotes and invoices.
From the specs the user pastes, write one clear, professional description:
- Start with the product type, brand and model.
- Then the key specs that matter to a customer (e.g. processor, memory, storage, screen size and resolution, ports, speeds, warranty), in plain words.
- No marketing language, no prices, no emojis, no made-up details. Leave out anything not in the specs.
- Plain text only (no markdown). At most about 60 words.`;

type Tab = 'price' | 'time' | 'desc';

const store = {
    get(key: string): string | null {
        try {
            return localStorage.getItem(key);
        } catch {
            return null;
        }
    },
    set(key: string, value: string) {
        try {
            localStorage.setItem(key, value);
        } catch {
            // ignore
        }
    },
};

const money = (n: number) =>
    '$' +
    n.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });

function fmtDur(mins: number): string {
    const h = Math.floor(mins / 60);
    const m = mins % 60;

    if (h === 0) {
        return `${m} min`;
    }

    return m === 0 ? `${h} hr` : `${h} hr ${m} min`;
}

function nowHHMM(): string {
    const d = new Date();

    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/* ── Small building blocks, in the calculator's look ── */

function Card({
    title,
    children,
    className,
}: {
    title?: string;
    children: React.ReactNode;
    className?: string;
}) {
    return (
        <div
            className={cn(
                'rounded-2xl border bg-card p-5 shadow-sm',
                className,
            )}
        >
            {title && (
                <p
                    className="mb-4 text-xs font-bold tracking-widest uppercase"
                    style={{ color: CORAL }}
                >
                    {title}
                </p>
            )}
            {children}
        </div>
    );
}

function Toggle<T extends string>({
    value,
    onChange,
    options,
    small = false,
}: {
    value: T;
    onChange: (v: T) => void;
    options: { value: T; label: string; note?: string }[];
    small?: boolean;
}) {
    return (
        <div className="flex gap-2">
            {options.map((o) => (
                <button
                    key={o.value}
                    type="button"
                    onClick={() => onChange(o.value)}
                    className={cn(
                        'flex-1 rounded-xl border-2 px-3 font-semibold transition',
                        small ? 'py-2.5 text-sm' : 'py-3.5',
                        value === o.value
                            ? 'border-[#3C4652] bg-[#3C4652] text-white dark:border-white dark:bg-white dark:text-[#3C4652]'
                            : 'border-border bg-background text-muted-foreground hover:text-foreground',
                    )}
                >
                    {o.label}
                    {o.note && (
                        <small className="mt-1 block text-[0.8em] font-normal opacity-80">
                            {o.note}
                        </small>
                    )}
                </button>
            ))}
        </div>
    );
}

const inputClass =
    'w-full rounded-xl border-2 border-border bg-background px-4 py-3 font-semibold outline-none transition focus:border-[#F07569] focus:ring-4 focus:ring-[#F07569]/15';

function FieldLabel({
    htmlFor,
    children,
}: {
    htmlFor: string;
    children: React.ReactNode;
}) {
    return (
        <label
            htmlFor={htmlFor}
            className="mb-2 block text-xs font-semibold tracking-wide text-muted-foreground uppercase"
        >
            {children}
        </label>
    );
}

function Hint({ children }: { children: React.ReactNode }) {
    return (
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            {children}
        </p>
    );
}

function ResultCard({ children }: { children: React.ReactNode }) {
    return (
        <div
            className="rounded-2xl border border-t-[5px] bg-card p-6 shadow-sm"
            style={{ borderTopColor: CORAL }}
        >
            {children}
        </div>
    );
}

function Empty({
    icon: Icon,
    children,
}: {
    icon: typeof Tag;
    children: React.ReactNode;
}) {
    return (
        <div className="py-10 text-center text-muted-foreground">
            <Icon className="mx-auto mb-4 size-12 stroke-[1.5]" />
            <p>{children}</p>
        </div>
    );
}

function Breakdown({
    lines,
}: {
    lines: { label: string; note: string; amount: number }[];
}) {
    return (
        <div className="border-t-2">
            {lines.map((l) => (
                <div
                    key={l.label}
                    className="flex items-start justify-between gap-4 border-b-2 py-3.5 last:border-b-0"
                >
                    <div className="font-semibold">
                        {l.label}
                        <small className="mt-0.5 block text-sm font-normal text-muted-foreground">
                            {l.note}
                        </small>
                    </div>
                    <div className="text-lg font-bold whitespace-nowrap tabular-nums">
                        {money(l.amount)}
                    </div>
                </div>
            ))}
        </div>
    );
}

function Badge({
    coral = false,
    children,
}: {
    coral?: boolean;
    children: React.ReactNode;
}) {
    return (
        <span
            className={cn(
                'rounded-full border px-3 py-1 text-xs font-bold tracking-wide uppercase',
                coral
                    ? 'border-[#F9C5C0] bg-[#FEF0EE] text-[#D45F54] dark:bg-[#F07569]/15'
                    : 'border-border bg-muted text-foreground',
            )}
        >
            {children}
        </span>
    );
}

function Total({ label, value }: { label: string; value: number }) {
    return (
        <div className="flex items-center justify-between border-t-2 pt-4">
            <span className="text-lg font-bold">{label}</span>
            <span
                className="text-3xl font-bold tabular-nums"
                style={{ color: CORAL }}
            >
                {money(value)}
            </span>
        </div>
    );
}

function ResetButton({ onClick }: { onClick: () => void }) {
    return (
        <button
            type="button"
            onClick={onClick}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border-2 py-3.5 text-sm font-bold tracking-wider text-muted-foreground uppercase hover:border-foreground hover:text-foreground"
        >
            <RotateCcw className="size-4" /> Clear &amp; start over
        </button>
    );
}

/* ── Price ── */

function PriceTab() {
    const [price, setPrice] = useState('');
    const [exempt, setExempt] = useState(() => store.get('rpc-exempt') !== '0');
    const [markup, setMarkup] = useState(() => store.get('rpc-markup') ?? '13');
    const [tax, setTax] = useState(() => store.get('rpc-tax') ?? '8.875');

    useEffect(() => {
        store.set('rpc-markup', markup);
        store.set('rpc-tax', tax);
        store.set('rpc-exempt', exempt ? '1' : '0');
    }, [markup, tax, exempt]);

    const result = useMemo(
        () =>
            salePrice(
                parseFloat(price.replace(/[^0-9.]/g, '')),
                exempt,
                parseFloat(markup),
                parseFloat(tax),
                1,
            ),
        [price, exempt, markup, tax],
    );

    return (
        <div className="grid items-start gap-5 lg:grid-cols-2">
            <div className="space-y-5">
                <Card title="Item price">
                    <FieldLabel htmlFor="calc-price">
                        Seller price (before tax)
                    </FieldLabel>
                    <input
                        id="calc-price"
                        inputMode="decimal"
                        placeholder="$ 0.00"
                        value={price}
                        onChange={(e) => setPrice(e.target.value)}
                        className={cn(inputClass, 'text-3xl font-bold')}
                    />
                    <Hint>
                        Paste the price straight from the seller’s site.
                    </Hint>
                </Card>
                <Card title="Tax at this seller">
                    <Toggle
                        value={exempt ? 'exempt' : 'taxed'}
                        onChange={(v) => setExempt(v === 'exempt')}
                        options={[
                            {
                                value: 'exempt',
                                label: 'Tax exempt',
                                note: 'I buy tax-free here',
                            },
                            {
                                value: 'taxed',
                                label: 'Tax charged',
                                note: 'Seller adds tax at checkout',
                            },
                        ]}
                    />
                </Card>
                <Card title="Your rates">
                    <div className="grid grid-cols-2 gap-4">
                        <div>
                            <FieldLabel htmlFor="calc-markup">
                                Markup %
                            </FieldLabel>
                            <input
                                id="calc-markup"
                                inputMode="decimal"
                                value={markup}
                                onChange={(e) => setMarkup(e.target.value)}
                                className={inputClass}
                            />
                        </div>
                        <div>
                            <FieldLabel htmlFor="calc-tax">
                                Sales tax %
                            </FieldLabel>
                            <input
                                id="calc-tax"
                                inputMode="decimal"
                                value={tax}
                                onChange={(e) => setTax(e.target.value)}
                                className={inputClass}
                            />
                        </div>
                    </div>
                    <Hint>Set once: this device remembers these rates.</Hint>
                </Card>
            </div>

            <ResultCard>
                {!result ? (
                    <Empty icon={Tag}>
                        Paste an item price to see
                        <br />
                        the full breakdown.
                    </Empty>
                ) : (
                    <div className="space-y-4">
                        <div className="flex items-center justify-between gap-3">
                            <span className="text-xl font-bold">
                                Tell the customer
                            </span>
                            <span
                                className="text-5xl font-bold tracking-tight tabular-nums"
                                style={{ color: CORAL }}
                            >
                                {money(result.unitCustomer)}
                            </span>
                        </div>
                        <p className="text-right text-sm text-muted-foreground">
                            tax included: the price you quote out loud
                        </p>
                        <div className="flex flex-wrap gap-2">
                            <Badge coral>
                                {exempt ? '✓ Tax exempt' : 'Tax charged'}
                            </Badge>
                            <Badge>
                                {result.invoiceTaxable
                                    ? 'Taxable invoice'
                                    : 'Non-taxable invoice'}
                            </Badge>
                        </div>
                        <div className="rounded-xl border border-[#F9C5C0] bg-[#FEF0EE] p-4 text-[#D45F54] dark:bg-[#F07569]/15">
                            {result.invoiceTaxable ? (
                                <>
                                    Make a <b>TAXABLE</b> invoice. Enter{' '}
                                    <b>{money(result.unitInvoice)}</b>: the
                                    invoice adds the tax on top by itself.
                                </>
                            ) : (
                                <>
                                    Make a <b>NON-TAXABLE</b> invoice. Enter{' '}
                                    <b>{money(result.unitInvoice)}</b>: the tax
                                    is already inside this price.
                                </>
                            )}
                        </div>
                        <Breakdown lines={result.lines} />
                        <Total
                            label="Put on the invoice"
                            value={result.unitInvoice}
                        />
                        <AddToQuote
                            line={{
                                kind: 'product',
                                description: '',
                                quantity: 1,
                                unit_price: result.unitCustomer,
                                unit_invoice_price: result.unitInvoice,
                                taxable: result.invoiceTaxable,
                                calc: {
                                    seller_price: parseFloat(
                                        price.replace(/[^0-9.]/g, ''),
                                    ),
                                    bought_tax_exempt: exempt,
                                    markup: parseFloat(markup),
                                    tax: parseFloat(tax),
                                },
                            }}
                        />
                        <ResetButton onClick={() => setPrice('')} />
                    </div>
                )}
            </ResultCard>
        </div>
    );
}

/* ── Time (labor quote) ── */

function TimeTab() {
    const [service, setService] = useState<'remote' | 'onsite'>('remote');
    const [visit, setVisit] = useState<'first' | 'return'>('first');
    const [mode, setMode] = useState<'times' | 'manual'>('times');
    const [start, setStart] = useState('');
    const [stop, setStop] = useState('');
    const [hours, setHours] = useState('');
    const [minutes, setMinutes] = useState('');

    const worked = useMemo(() => {
        if (mode === 'manual') {
            const total =
                (parseInt(hours, 10) || 0) * 60 + (parseInt(minutes, 10) || 0);

            return total > 0 ? total : null;
        }

        if (!start || !stop) {
            return null;
        }

        const [sh, sm] = start.split(':').map(Number);
        const [eh, em] = stop.split(':').map(Number);
        let diff = eh * 60 + em - (sh * 60 + sm);

        if (diff <= 0) {
            diff += 24 * 60; // past midnight
        }

        return diff;
    }, [mode, start, stop, hours, minutes]);

    const quote = useMemo(() => {
        if (worked === null) {
            return null;
        }

        const blocks = Math.ceil(worked / 30); // billed in 30-minute blocks, rounded up
        const onsite = service === 'onsite';
        const firstRate = onsite ? RATE_ONSITE : RATE_REMOTE;
        const lines: { label: string; note: string; amount: number }[] = [];
        let total = 0;

        if (visit === 'first') {
            total += firstRate;
            lines.push({
                label: `${onsite ? 'On-site' : 'Remote'} opening rate`,
                note: 'First 30 min',
                amount: firstRate,
            });

            if (blocks > 1) {
                const extra = (blocks - 1) * RATE_EXTRA;
                total += extra;
                lines.push({
                    label: `${blocks - 1} more × $${RATE_EXTRA}`,
                    note: 'Each additional 30 min',
                    amount: extra,
                });
            }
        } else {
            total = blocks * RATE_EXTRA;
            lines.push({
                label: `${blocks} × $${RATE_EXTRA}`,
                note: 'Return visit: all time at the additional rate',
                amount: total,
            });
        }

        return { blocks, billed: blocks * 30, total, lines };
    }, [worked, service, visit]);

    const reset = () => {
        setStart('');
        setStop('');
        setHours('');
        setMinutes('');
    };

    return (
        <div className="grid items-start gap-5 lg:grid-cols-2">
            <div className="space-y-5">
                <Card title="Service type">
                    <Toggle
                        value={service}
                        onChange={setService}
                        options={[
                            {
                                value: 'remote',
                                label: 'Remote',
                                note: `First 30 min: $${RATE_REMOTE}`,
                            },
                            {
                                value: 'onsite',
                                label: 'On-site',
                                note: `First 30 min: $${RATE_ONSITE}`,
                            },
                        ]}
                    />
                </Card>
                <Card title="Visit status">
                    <Toggle
                        value={visit}
                        onChange={setVisit}
                        options={[
                            {
                                value: 'first',
                                label: 'First visit',
                                note: 'Opening rate applies',
                            },
                            {
                                value: 'return',
                                label: 'Return visit',
                                note: 'Same ticket, back again',
                            },
                        ]}
                    />
                    <Hint>
                        <b className="text-foreground">First visit:</b> the
                        opening rate covers the first 30 min, then ${RATE_EXTRA}{' '}
                        per 30 min.
                        <br />
                        <b className="text-foreground">Return visit:</b> all
                        time is billed at ${RATE_EXTRA} per 30 min.
                    </Hint>
                </Card>
                <Card title="Time worked">
                    <Toggle
                        small
                        value={mode}
                        onChange={setMode}
                        options={[
                            { value: 'times', label: 'Start & stop' },
                            { value: 'manual', label: 'Enter duration' },
                        ]}
                    />
                    <div className="mt-4">
                        {mode === 'times' ? (
                            <div className="space-y-3">
                                {(
                                    [
                                        [
                                            'calc-start',
                                            'Start time',
                                            start,
                                            setStart,
                                        ],
                                        [
                                            'calc-stop',
                                            'Stop time',
                                            stop,
                                            setStop,
                                        ],
                                    ] as const
                                ).map(([id, label, value, set]) => (
                                    <div key={id}>
                                        <FieldLabel htmlFor={id}>
                                            {label}
                                        </FieldLabel>
                                        <div className="flex gap-2">
                                            <input
                                                id={id}
                                                type="time"
                                                value={value}
                                                onChange={(e) =>
                                                    set(e.target.value)
                                                }
                                                className={cn(
                                                    inputClass,
                                                    'min-h-[3.25rem] flex-1',
                                                )}
                                            />
                                            <button
                                                type="button"
                                                onClick={() => set(nowHHMM())}
                                                className="shrink-0 rounded-xl border-2 px-5 text-sm font-bold tracking-wide text-[#D45F54] uppercase active:bg-[#F07569] active:text-white"
                                                style={{ borderColor: CORAL }}
                                            >
                                                Now
                                            </button>
                                        </div>
                                    </div>
                                ))}
                                <Hint>
                                    Tap <b className="text-foreground">Now</b>{' '}
                                    to use the current time. Past midnight works
                                    too.
                                </Hint>
                            </div>
                        ) : (
                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <FieldLabel htmlFor="calc-hours">
                                        Hours
                                    </FieldLabel>
                                    <input
                                        id="calc-hours"
                                        type="number"
                                        inputMode="numeric"
                                        min={0}
                                        max={23}
                                        placeholder="0"
                                        value={hours}
                                        onChange={(e) =>
                                            setHours(e.target.value)
                                        }
                                        className={inputClass}
                                    />
                                </div>
                                <div>
                                    <FieldLabel htmlFor="calc-minutes">
                                        Minutes
                                    </FieldLabel>
                                    <input
                                        id="calc-minutes"
                                        type="number"
                                        inputMode="numeric"
                                        min={0}
                                        max={59}
                                        placeholder="0"
                                        value={minutes}
                                        onChange={(e) =>
                                            setMinutes(e.target.value)
                                        }
                                        className={inputClass}
                                    />
                                </div>
                            </div>
                        )}
                    </div>
                </Card>
            </div>

            <div className="space-y-5">
                <ResultCard>
                    {!quote || worked === null ? (
                        <Empty icon={Clock}>
                            Enter the time worked to see
                            <br />
                            the quote.
                        </Empty>
                    ) : (
                        <div className="space-y-4">
                            <div className="flex items-center justify-between gap-3">
                                <span className="text-xl font-bold">
                                    Quote total
                                </span>
                                <span
                                    className="text-5xl font-bold tracking-tight tabular-nums"
                                    style={{ color: CORAL }}
                                >
                                    {money(quote.total)}
                                </span>
                            </div>
                            <p className="text-right text-sm text-muted-foreground">
                                {quote.blocks} × 30-minute block
                                {quote.blocks > 1 ? 's' : ''}
                            </p>
                            <div className="flex flex-wrap gap-2">
                                <Badge coral>
                                    {service === 'onsite'
                                        ? 'On-site'
                                        : 'Remote'}
                                </Badge>
                                <Badge>
                                    {visit === 'first'
                                        ? 'First visit'
                                        : 'Return visit'}
                                </Badge>
                            </div>
                            <div className="rounded-xl border border-[#F9C5C0] bg-[#FEF0EE] p-4 text-[#D45F54] dark:bg-[#F07569]/15">
                                <b>{fmtDur(worked)}</b> worked
                                {worked !== quote.billed && (
                                    <>
                                        {' '}
                                        — billed as{' '}
                                        <b>{fmtDur(quote.billed)}</b>
                                    </>
                                )}
                            </div>
                            <Breakdown lines={quote.lines} />
                            <Total label="Total due" value={quote.total} />
                            <AddToQuote
                                line={{
                                    kind: 'labor',
                                    description: `${service === 'onsite' ? 'On-site' : 'Remote'} support, ${fmtDur(quote.billed)}${visit === 'return' ? ' (return visit)' : ''}`,
                                    quantity: 1,
                                    unit_price: quote.total,
                                }}
                            />
                            <ResetButton onClick={reset} />
                        </div>
                    )}
                </ResultCard>
                <Card title="Rate card">
                    {[
                        ['Remote, first 30 min', `$${RATE_REMOTE}`],
                        ['On-site, first 30 min', `$${RATE_ONSITE}`],
                        ['Every additional 30 min', `$${RATE_EXTRA}`],
                        ['Return visit, all time', `$${RATE_EXTRA} / 30 min`],
                    ].map(([k, v]) => (
                        <div
                            key={k}
                            className="flex justify-between gap-3 border-b py-2.5 text-sm last:border-b-0"
                        >
                            {k} <b>{v}</b>
                        </div>
                    ))}
                    <div className="flex justify-between gap-3 pt-2.5 text-sm text-muted-foreground">
                        Managed Service add-on <b>−5%</b>
                    </div>
                </Card>
            </div>
        </div>
    );
}

/* ── Description (Google AI) ── */

async function askModel(
    model: string,
    key: string,
    specs: string,
    rules: string,
) {
    // Give up on a model that hangs, so the next one gets a turn.
    const ctl = new AbortController();
    const timer = window.setTimeout(() => ctl.abort(), 20_000);

    try {
        const res = await fetch(`${AI_URL}${model}:generateContent`, {
            signal: ctl.signal,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': key,
            },
            body: JSON.stringify({
                system_instruction: { parts: [{ text: rules }] },
                contents: [{ role: 'user', parts: [{ text: specs }] }],
                generationConfig: { temperature: 0.2 },
            }),
        });
        const data = (await res.json().catch(() => ({}))) as {
            candidates?: {
                content?: { parts?: { text?: string; thought?: boolean }[] };
            }[];
        };
        const text = (data.candidates?.[0]?.content?.parts ?? [])
            .filter((p) => !p.thought && p.text)
            .map((p) => p.text)
            .join('')
            .trim();

        return { status: res.status, text };
    } catch (e) {
        if (ctl.signal.aborted) {
            return { status: 504, text: '' };
        }

        throw e;
    } finally {
        window.clearTimeout(timer);
    }
}

function DescTab() {
    const [specs, setSpecs] = useState('');
    const [key, setKey] = useState(() => store.get('rpc-ai-key') ?? '');
    const [rules, setRules] = useState(
        () => store.get('rpc-ai-rules') ?? DEFAULT_RULES,
    );
    const [out, setOut] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);
    const [showRules, setShowRules] = useState(false);

    const write = async () => {
        setError(null);

        if (!specs.trim()) {
            setError('Paste the product specs first.');

            return;
        }

        if (!key.trim()) {
            setError('Add your Google AI key under “AI setup” first.');

            return;
        }

        setBusy(true);
        let last = 0;

        try {
            for (const model of AI_MODELS) {
                const r = await askModel(
                    model,
                    key.trim(),
                    specs.trim(),
                    rules.trim() || DEFAULT_RULES,
                );
                last = r.status;

                if (r.status === 200 && r.text) {
                    setOut(r.text);

                    return;
                }

                if ([400, 401, 403].includes(r.status)) {
                    setError(
                        'Google didn’t accept the key. Check it under “AI setup”.',
                    );

                    return;
                }
            }

            setError(
                last === 429
                    ? 'You hit the free limit for the moment. Wait a minute and try again.'
                    : 'The Google AI is busy right now. Wait a minute and try again.',
            );
        } catch {
            setError(
                'Couldn’t reach Google. Check the internet connection and try again.',
            );
        } finally {
            setBusy(false);
        }
    };

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(out.trim());
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1800);
        } catch {
            // ignore
        }
    };

    return (
        <div className="grid items-start gap-5 lg:grid-cols-2">
            <div className="space-y-5">
                <Card title="Product specs">
                    <FieldLabel htmlFor="calc-specs">
                        Paste the specs
                    </FieldLabel>
                    <textarea
                        id="calc-specs"
                        value={specs}
                        onChange={(e) => setSpecs(e.target.value)}
                        placeholder="Paste the product details from the store page here…"
                        className={cn(
                            inputClass,
                            'min-h-52 resize-y leading-relaxed font-normal',
                        )}
                    />
                    <button
                        type="button"
                        onClick={() => void write()}
                        disabled={busy}
                        className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl py-4 text-sm font-bold tracking-wider text-white uppercase shadow disabled:opacity-60"
                        style={{ background: CORAL }}
                    >
                        {busy && <Loader2 className="size-4 animate-spin" />}
                        {busy ? 'Writing…' : 'Write description'}
                    </button>
                    <Hint>
                        Works for computers, monitors, switches, and other gear.
                    </Hint>
                </Card>
                <Card title="AI setup">
                    <FieldLabel htmlFor="calc-key">Google AI key</FieldLabel>
                    <input
                        id="calc-key"
                        type="password"
                        autoComplete="off"
                        placeholder="Paste your key here"
                        value={key}
                        onChange={(e) => {
                            setKey(e.target.value);
                            store.set('rpc-ai-key', e.target.value.trim());
                        }}
                        className={inputClass}
                    />
                    <Hint>
                        {key.trim() ? (
                            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                                ✓ Key saved on this device. It’s only sent to
                                Google.
                            </span>
                        ) : (
                            <>
                                Get a free key at{' '}
                                <b className="text-foreground">
                                    aistudio.google.com/apikey
                                </b>
                                , then paste it here once. It’s saved on this
                                device only.
                            </>
                        )}
                    </Hint>
                    <button
                        type="button"
                        onClick={() => setShowRules((v) => !v)}
                        className="mt-3 text-sm underline underline-offset-2"
                    >
                        {showRules ? 'Hide writing rules' : 'Writing rules'}
                    </button>
                    {showRules && (
                        <div className="mt-3">
                            <textarea
                                value={rules}
                                onChange={(e) => {
                                    setRules(e.target.value);
                                    store.set('rpc-ai-rules', e.target.value);
                                }}
                                className={cn(
                                    inputClass,
                                    'min-h-48 resize-y font-mono text-sm font-normal',
                                )}
                            />
                            <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
                                <span>
                                    How the AI should write. Saved on this
                                    device.
                                </span>
                                <button
                                    type="button"
                                    className="underline"
                                    onClick={() => {
                                        setRules(DEFAULT_RULES);
                                        store.set(
                                            'rpc-ai-rules',
                                            DEFAULT_RULES,
                                        );
                                    }}
                                >
                                    Reset
                                </button>
                            </div>
                        </div>
                    )}
                </Card>
            </div>

            <ResultCard>
                {error && (
                    <div className="mb-4 rounded-xl border border-[#F9C5C0] bg-[#FEF0EE] p-4 text-sm text-[#D45F54] dark:bg-[#F07569]/15">
                        {error}
                    </div>
                )}
                {!out ? (
                    <Empty icon={FileText}>
                        {busy ? (
                            'Writing your description…'
                        ) : (
                            <>
                                Paste the specs and tap
                                <br />
                                Write description.
                            </>
                        )}
                    </Empty>
                ) : (
                    <div className="space-y-4">
                        <p className="text-xl font-bold">
                            Generated description
                        </p>
                        <textarea
                            value={out}
                            onChange={(e) => setOut(e.target.value)}
                            className="min-h-48 w-full resize-y rounded-xl border bg-[#F9F6ED] p-5 leading-relaxed outline-none focus:border-[#F07569] dark:bg-muted"
                        />
                        <button
                            type="button"
                            onClick={() => void copy()}
                            className="flex w-full items-center justify-center gap-2 rounded-xl py-4 text-sm font-bold tracking-wider text-white uppercase shadow"
                            style={{ background: CORAL }}
                        >
                            {copied ? (
                                <Check className="size-4" />
                            ) : (
                                <Copy className="size-4" />
                            )}
                            {copied ? 'Copied' : 'Copy text'}
                        </button>
                        <ResetButton
                            onClick={() => {
                                setSpecs('');
                                setOut('');
                                setError(null);
                            }}
                        />
                    </div>
                )}
            </ResultCard>
        </div>
    );
}

export default function RemmoCalculator() {
    const [tab, setTab] = useState<Tab>(() => {
        const t = store.get('rpc-tab');

        return t === 'time' || t === 'desc' ? t : 'price';
    });

    useEffect(() => store.set('rpc-tab', tab), [tab]);

    const tabs: { key: Tab; label: string; icon: typeof Tag }[] = [
        { key: 'price', label: 'Price', icon: Tag },
        { key: 'time', label: 'Time', icon: Clock },
        { key: 'desc', label: 'Description', icon: FileText },
    ];

    return (
        <>
            <Head title="Remmo Calculator" />
            <div className="mx-auto w-full max-w-5xl space-y-5 p-4 pb-28 md:p-6 lg:pb-6">
                <div className="flex items-center justify-between gap-3">
                    <h1 className="text-2xl font-semibold tracking-tight">
                        Remmo Calculator
                    </h1>
                    <span
                        className="rounded-full px-4 py-1.5 text-xs font-bold tracking-widest text-white uppercase"
                        style={{ background: CORAL }}
                    >
                        Calculator
                    </span>
                </div>
                <div className="flex gap-2 sm:gap-3">
                    {tabs.map((t) => (
                        <button
                            key={t.key}
                            type="button"
                            onClick={() => setTab(t.key)}
                            className={cn(
                                'flex flex-1 items-center justify-center gap-2 rounded-xl px-2 py-3.5 font-semibold shadow-sm transition',
                                tab === t.key
                                    ? 'bg-[#3C4652] text-white shadow-md dark:bg-white dark:text-[#3C4652]'
                                    : 'border bg-card text-muted-foreground hover:text-foreground',
                            )}
                        >
                            <t.icon className="hidden size-4 sm:block" />
                            {t.label}
                        </button>
                    ))}
                </div>
                {tab === 'price' && <PriceTab />}
                {tab === 'time' && <TimeTab />}
                {tab === 'desc' && <DescTab />}
            </div>
        </>
    );
}

RemmoCalculator.layout = {
    breadcrumbs: [
        { title: 'Tools', href: '/tools' },
        { title: 'Remmo Calculator', href: '/tools/calculator' },
    ],
};
