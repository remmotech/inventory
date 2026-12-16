<?php

namespace App\Services;

use App\Models\Customer;

/**
 * Forms let you pick a customer, or just type a name.
 * A typed name matches an existing customer with that exact name (any case),
 * otherwise a new "added here" customer is created.
 */
class CustomerResolver
{
    /** @param  array{phone?: ?string, email?: ?string}  $contact */
    public function resolve(?int $customerId, ?string $typedName, array $contact = []): ?Customer
    {
        if ($customerId) {
            return Customer::find($customerId);
        }

        $name = trim((string) $typedName);

        if ($name === '') {
            return null;
        }

        $existing = Customer::whereRaw('LOWER(name) = ?', [mb_strtolower($name)])->orderByDesc('is_active')->first();

        if ($existing) {
            return $existing;
        }

        $customer = new Customer([
            'name' => $name,
            'phone' => $contact['phone'] ?? null,
            'email' => $contact['email'] ?? null,
        ]);
        $customer->source = Customer::SOURCE_MANUAL;
        $customer->save();

        return $customer;
    }
}
