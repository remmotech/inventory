<?php

namespace App\Http\Controllers;

use App\Models\Customer;
use App\Services\Autotask\AutotaskClient;
use App\Services\Autotask\AutotaskException;
use App\Services\Autotask\CustomerSync;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Inertia\Inertia;
use Inertia\Response;

class AutotaskController extends Controller
{
    /** Settings → Autotask: what's configured, and a connection test. */
    public function setup(AutotaskClient $client): Response
    {
        return Inertia::render('settings/autotask', [
            'configured' => $client->configured(),
            'chargesConfigured' => $client->chargesConfigured(),
            'settings' => [
                'username' => config('services.autotask.username'),
                'zone_url' => config('services.autotask.zone_url'),
                'billing_code_taxable' => config('services.autotask.billing_code_taxable'),
                'billing_code_nontaxable' => config('services.autotask.billing_code_nontaxable'),
                'charge_type' => config('services.autotask.charge_type'),
                'cost_type' => config('services.autotask.cost_type'),
            ],
            'lastSync' => cache('autotask-last-sync'),
            // Gold points from Autotask: who's matched (by email), and the amounts.
            'points' => [
                'people' => \App\Models\User::whereNotNull('autotask_resource_id')->orderBy('name')->pluck('name'),
                'checkedAt' => \App\Models\Setting::get('autotask_points_checked_at'),
                'billable' => \App\Services\Points::value('autotask_billable'),
                'minimum' => \App\Services\Points::value('autotask_minimum'),
                'minimumTypes' => (string) config('services.autotask.minimum_work_types', 'Regular Support NB'),
                'other' => \App\Services\Points::value('autotask_other'),
                'ticket' => \App\Services\Points::value('autotask_ticket'),
                'billableTypes' => (string) config('services.autotask.billable_work_types', 'Regular Support B'),
            ],
        ]);
    }

    /** Checks the login and lists the billing codes and picklists needed for .env. */
    public function test(AutotaskClient $client): JsonResponse
    {
        try {
            $codes = collect($client->billingCodes())
                ->map(fn ($c) => [
                    'id' => $c['id'] ?? null,
                    'name' => $c['name'] ?? '',
                    'useType' => $c['useType'] ?? null,
                    'billingCodeType' => $c['billingCodeType'] ?? null,
                    'taxCategoryID' => $c['taxCategoryID'] ?? null,
                ])
                ->sortBy('name', SORT_NATURAL | SORT_FLAG_CASE)
                ->values();

            return response()->json([
                'ok' => true,
                'zone' => $client->baseUrl(),
                'billingCodes' => $codes,
                'chargeTypes' => $client->picklist('ContractCharges', 'chargeType'),
                'costTypes' => $client->picklist('TicketCharges', 'costType'),
            ]);
        } catch (AutotaskException $e) {
            return response()->json(['ok' => false, 'error' => $e->getMessage()], 422);
        }
    }

    public function sync(CustomerSync $sync): RedirectResponse
    {
        try {
            $r = $sync->run();
            Inertia::flash('toast', ['type' => 'success', 'message' => "Autotask customers synced: {$r['created']} new, {$r['updated']} updated."]);
        } catch (AutotaskException $e) {
            Inertia::flash('toast', ['type' => 'error', 'message' => $e->getMessage()]);
        }

        return back();
    }

    /** Active contracts of a customer's Autotask company (for the "bill to" picker). */
    public function contracts(Customer $customer, AutotaskClient $client): JsonResponse
    {
        if (! $customer->isAutotask()) {
            return response()->json(['contracts' => []]);
        }

        try {
            $contracts = collect($client->contractsFor($customer->autotask_id))
                ->map(fn ($c) => [
                    'id' => (int) $c['id'],
                    'name' => (string) ($c['contractName'] ?? 'Contract '.$c['id']),
                    'isDefault' => (bool) ($c['isDefaultContract'] ?? false),
                ])
                ->sortByDesc(fn ($c) => [$c['id'] === $customer->autotask_default_contract_id, $c['isDefault']])
                ->values();

            return response()->json(['contracts' => $contracts, 'lastUsed' => $customer->autotask_default_contract_id]);
        } catch (AutotaskException $e) {
            return response()->json(['contracts' => [], 'error' => $e->getMessage()], 422);
        }
    }
}
