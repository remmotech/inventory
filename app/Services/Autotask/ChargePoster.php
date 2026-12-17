<?php

namespace App\Services\Autotask;

use App\Models\Charge;
use Throwable;

/**
 * Sends a charge to Autotask when its customer is an Autotask company.
 * Otherwise (or if Autotask isn't set up) the charge simply stays in this app.
 * Failures are saved on the charge with the reason, so it can be retried.
 */
class ChargePoster
{
    public function __construct(private AutotaskClient $client) {}

    public function post(Charge $charge): Charge
    {
        $charge->loadMissing('customer');

        if ($charge->status === Charge::STATUS_POSTED) {
            return $charge;
        }

        if (! $charge->customer?->isAutotask() || ! $charge->autotask_target) {
            $charge->forceFill(['status' => Charge::STATUS_LOCAL, 'autotask_error' => null])->save();

            return $charge;
        }

        try {
            if (! $this->client->chargesConfigured()) {
                throw new AutotaskException('Autotask billing codes are not set. Add AUTOTASK_BILLING_CODE_TAXABLE and AUTOTASK_BILLING_CODE_NONTAXABLE to .env.');
            }

            $payload = $this->payload($charge);

            if ($charge->autotask_target === 'ticket') {
                $ticketId = $charge->autotask_ticket_id;

                if (! $ticketId && $charge->autotask_ticket_number) {
                    $ticket = $this->client->findTicket($charge->autotask_ticket_number)
                        ?? throw new AutotaskException("Ticket {$charge->autotask_ticket_number} was not found in Autotask.");

                    if ((int) ($ticket['companyID'] ?? 0) !== $charge->customer->autotask_id) {
                        throw new AutotaskException("Ticket {$charge->autotask_ticket_number} belongs to a different company.");
                    }

                    $ticketId = (int) $ticket['id'];
                    $charge->autotask_ticket_id = $ticketId;
                }

                if (! $ticketId) {
                    throw new AutotaskException('Choose a ticket for this charge.');
                }

                $id = $this->client->createTicketCharge($ticketId, $payload + ['costType' => config('services.autotask.cost_type', 1)]);
            } else {
                if (! $charge->autotask_contract_id) {
                    throw new AutotaskException('Choose a contract for this charge.');
                }

                $id = $this->client->createContractCharge($charge->autotask_contract_id, $payload);
                $charge->customer->forceFill(['autotask_default_contract_id' => $charge->autotask_contract_id])->save();
            }

            $charge->forceFill([
                'status' => Charge::STATUS_POSTED,
                'autotask_charge_id' => $id,
                'autotask_error' => null,
                'posted_at' => now(),
            ])->save();
        } catch (Throwable $e) {
            $charge->forceFill([
                'status' => Charge::STATUS_FAILED,
                'autotask_error' => mb_substr($e->getMessage(), 0, 2000),
            ])->save();
        }

        return $charge;
    }

    /** @return array<string, mixed> */
    private function payload(Charge $charge): array
    {
        $billingCode = $charge->taxable
            ? config('services.autotask.billing_code_taxable')
            : config('services.autotask.billing_code_nontaxable');

        return array_filter([
            'name' => mb_substr($charge->name, 0, 100),
            'description' => $charge->description ? mb_substr($charge->description, 0, 2000) : null,
            'chargeType' => (int) config('services.autotask.charge_type', 1),
            'datePurchased' => $charge->charged_at->format('Y-m-d').'T00:00:00Z',
            'unitQuantity' => (float) $charge->quantity,
            'unitPrice' => (float) $charge->unit_price,
            'unitCost' => $charge->unit_cost !== null ? (float) $charge->unit_cost : null,
            'billingCodeID' => (int) $billingCode,
            'isBillableToCompany' => true,
        ], fn ($v) => $v !== null);
    }
}
