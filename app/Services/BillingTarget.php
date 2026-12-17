<?php

namespace App\Services;

use App\Models\Customer;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

/**
 * "Where in Autotask should this charge go?" — shared by Sell, Bill rental and Add charge.
 * Only asked when the customer is an Autotask company and "Send to Autotask" is on.
 */
class BillingTarget
{
    /** @return array<string, array<int, mixed>> */
    public static function rules(): array
    {
        return [
            'send_to_autotask' => ['nullable', 'boolean'],
            'autotask_target' => ['nullable', 'in:contract,ticket'],
            'autotask_contract_id' => ['nullable', 'integer'],
            'autotask_ticket_number' => ['nullable', 'string', 'max:50'],
        ];
    }

    /**
     * Charge columns for the chosen target (all null = keep it in this app only).
     *
     * @return array<string, mixed>
     */
    public static function fromRequest(Request $request, ?Customer $customer): array
    {
        $none = ['autotask_target' => null, 'autotask_contract_id' => null, 'autotask_ticket_number' => null];

        if (! $customer?->isAutotask() || ! $request->boolean('send_to_autotask')
            || ! app(Autotask\AutotaskClient::class)->chargesConfigured()) {
            return $none;
        }

        $target = $request->input('autotask_target', 'contract');

        if ($target === 'ticket') {
            $ticket = trim((string) $request->input('autotask_ticket_number'));

            if ($ticket === '') {
                throw ValidationException::withMessages(['autotask_ticket_number' => 'Enter the Autotask ticket number (e.g. T20261216.0042), or untick “Also add the charge in Autotask”.']);
            }

            return ['autotask_target' => 'ticket', 'autotask_contract_id' => null, 'autotask_ticket_number' => $ticket];
        }

        if (! $request->filled('autotask_contract_id')) {
            throw ValidationException::withMessages(['autotask_contract_id' => 'Choose the Autotask contract to bill, or untick “Also add the charge in Autotask” to keep it in this app only.']);
        }

        return ['autotask_target' => 'contract', 'autotask_contract_id' => (int) $request->input('autotask_contract_id'), 'autotask_ticket_number' => null];
    }
}
