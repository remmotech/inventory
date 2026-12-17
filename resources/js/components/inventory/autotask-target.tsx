import { Cloud, HardDrive, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { Field, NativeSelect } from './fields';

export type TargetValue = {
    send_to_autotask: boolean;
    autotask_target: 'contract' | 'ticket';
    autotask_contract_id: string;
    autotask_ticket_number: string;
};

export const emptyTarget: TargetValue = {
    send_to_autotask: true,
    autotask_target: 'contract',
    autotask_contract_id: '',
    autotask_ticket_number: '',
};

type Contract = { id: number; name: string; isDefault: boolean };

/**
 * "Where should this charge go in Autotask?"
 * Autotask charges attach to a contract or a ticket of the customer's company.
 */
export function AutotaskTarget({
    customerId,
    isAutotask,
    autotaskReady,
    value,
    onChange,
    errors = {},
}: {
    customerId: number | null;
    isAutotask: boolean;
    autotaskReady: boolean;
    value: TargetValue;
    onChange: (v: TargetValue) => void;
    errors?: Partial<Record<keyof TargetValue, string>>;
}) {
    const [contracts, setContracts] = useState<Contract[] | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const active = isAutotask && autotaskReady && !!customerId;

    useEffect(() => {
        if (!active || !customerId) {
            return;
        }

        let cancelled = false;
        setContracts(null);
        setLoadError(null);

        fetch(`/autotask/customers/${customerId}/contracts`, {
            headers: {
                Accept: 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
            },
            credentials: 'same-origin',
        })
            .then(async (res) => {
                const json = await res.json().catch(() => ({}));

                if (cancelled) {
                    return;
                }

                const list: Contract[] = json.contracts ?? [];
                setContracts(list);
                setLoadError(
                    json.error ?? (res.ok ? null : 'Could not load contracts.'),
                );

                if (list.length && !value.autotask_contract_id) {
                    const pick =
                        list.find((c) => c.id === json.lastUsed) ??
                        list.find((c) => c.isDefault) ??
                        list[0];
                    onChange({
                        ...value,
                        autotask_contract_id: String(pick.id),
                    });
                }

                if (!list.length) {
                    onChange({ ...value, autotask_target: 'ticket' });
                }
            })
            .catch(
                () => !cancelled && setLoadError('Could not reach the server.'),
            );

        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [active, customerId]);

    if (!customerId) {
        return (
            <p className="text-sm text-muted-foreground">
                No customer — nothing will be charged.
            </p>
        );
    }

    if (!isAutotask) {
        return (
            <p className="flex items-start gap-2 text-sm text-muted-foreground">
                <HardDrive className="mt-0.5 size-4 shrink-0" />
                This customer was added here, not in Autotask — the charge is
                kept in this app.
            </p>
        );
    }

    if (!autotaskReady) {
        return (
            <p className="flex items-start gap-2 text-sm text-muted-foreground">
                <HardDrive className="mt-0.5 size-4 shrink-0" />
                Autotask charges aren't set up yet (Settings → Autotask). The
                charge is kept in this app.
            </p>
        );
    }

    return (
        <div className="space-y-3">
            <label className="flex items-center gap-2 text-sm font-medium">
                <input
                    type="checkbox"
                    className="size-4"
                    checked={value.send_to_autotask}
                    onChange={(e) =>
                        onChange({
                            ...value,
                            send_to_autotask: e.target.checked,
                        })
                    }
                />
                <Cloud className="size-4" /> Also add the charge in Autotask
            </label>

            {value.send_to_autotask && (
                <>
                    <div className="flex rounded-md border p-0.5">
                        {(['contract', 'ticket'] as const).map((t) => (
                            <button
                                key={t}
                                type="button"
                                onClick={() =>
                                    onChange({ ...value, autotask_target: t })
                                }
                                className={cn(
                                    'flex-1 rounded px-3 py-1.5 text-sm capitalize',
                                    value.autotask_target === t
                                        ? 'bg-primary text-primary-foreground'
                                        : 'hover:bg-accent',
                                )}
                            >
                                On a {t}
                            </button>
                        ))}
                    </div>

                    {value.autotask_target === 'contract' ? (
                        <Field
                            label="Contract"
                            htmlFor="autotask_contract_id"
                            error={
                                errors.autotask_contract_id ??
                                loadError ??
                                undefined
                            }
                        >
                            {contracts === null && !loadError ? (
                                <div className="flex h-11 items-center gap-2 text-sm text-muted-foreground">
                                    <Loader2 className="size-4 animate-spin" />{' '}
                                    Loading contracts from Autotask…
                                </div>
                            ) : (
                                <NativeSelect
                                    id="autotask_contract_id"
                                    className="h-11"
                                    value={value.autotask_contract_id}
                                    onChange={(e) =>
                                        onChange({
                                            ...value,
                                            autotask_contract_id:
                                                e.target.value,
                                        })
                                    }
                                >
                                    <option value="">
                                        {contracts?.length
                                            ? 'Choose a contract…'
                                            : 'No active contracts'}
                                    </option>
                                    {(contracts ?? []).map((c) => (
                                        <option key={c.id} value={c.id}>
                                            {c.name}
                                            {c.isDefault ? ' (default)' : ''}
                                        </option>
                                    ))}
                                </NativeSelect>
                            )}
                        </Field>
                    ) : (
                        <Field
                            label="Ticket number"
                            htmlFor="autotask_ticket_number"
                            error={errors.autotask_ticket_number}
                            hint="As shown in Autotask, e.g. T20261216.0042"
                        >
                            <Input
                                id="autotask_ticket_number"
                                className="h-11 font-mono"
                                value={value.autotask_ticket_number}
                                onChange={(e) =>
                                    onChange({
                                        ...value,
                                        autotask_ticket_number: e.target.value,
                                    })
                                }
                                placeholder="T20261216.0042"
                                autoCapitalize="characters"
                            />
                        </Field>
                    )}
                    <p className="text-xs text-muted-foreground">
                        If Autotask doesn’t accept it, the charge is still saved
                        here and you can retry from the customer page.
                    </p>
                </>
            )}
        </div>
    );
}
