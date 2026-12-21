<?php

namespace App\Services\Autotask;

use App\Models\Customer;

/**
 * Copies active Autotask companies into customers (source = autotask).
 * Companies that are no longer active in Autotask are marked inactive here
 * (never deleted, so their rentals/sales/charges stay linked).
 */
class CustomerSync
{
    public function __construct(private AutotaskClient $client) {}

    /** @return array{created: int, updated: int, deactivated: int} */
    public function run(): array
    {
        // Syncs aren't people's actions: keep them out of the activity log.
        return \App\Models\Activity::quietly(fn () => $this->runNow());
    }

    private function runNow(): array
    {
        $companies = $this->client->activeCompanies();
        $seen = [];
        $created = $updated = 0;
        $now = now();

        foreach ($companies as $c) {
            $id = (int) ($c['id'] ?? 0);

            if (! $id) {
                continue;
            }

            $seen[] = $id;
            $address = implode(', ', array_filter([
                $c['address1'] ?? null,
                $c['city'] ?? null,
                trim(($c['state'] ?? '').' '.($c['postalCode'] ?? '')),
            ]));

            // autotask_id isn't mass-assignable, so look it up and set it explicitly.
            $customer = Customer::where('autotask_id', $id)->first() ?? new Customer;
            $isNew = ! $customer->exists;

            $customer->forceFill([
                'autotask_id' => $id,
                'name' => trim((string) ($c['companyName'] ?? 'Company '.$id)),
                'phone' => $c['phone'] ?? null,
                'address' => $address !== '' ? $address : null,
                'source' => Customer::SOURCE_AUTOTASK,
                'is_active' => true,
                'autotask_synced_at' => $now,
            ])->save();

            $isNew ? $created++ : $updated++;
        }

        $deactivated = Customer::where('source', Customer::SOURCE_AUTOTASK)
            ->whereNotIn('autotask_id', $seen === [] ? [0] : $seen)
            ->where('is_active', true)
            ->update(['is_active' => false]);

        cache()->forever('autotask-last-sync', $now->toIso8601String());

        return compact('created', 'updated', 'deactivated');
    }
}
