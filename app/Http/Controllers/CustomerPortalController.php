<?php

namespace App\Http\Controllers;

use App\Models\Customer;
use App\Services\CustomerStatement;
use Carbon\CarbonImmutable;
use Illuminate\Http\RedirectResponse;
use Illuminate\Support\Str;
use Inertia\Inertia;
use Inertia\Response;

/**
 * The customer's own page (no sign-in): a private link staff give them, showing what they
 * have out, when it's due, and what's owed. Read-only; staff can turn the link off any time.
 */
class CustomerPortalController extends Controller
{
    public function show(string $token): Response
    {
        abort_unless(strlen($token) === 40, 404);
        $customer = Customer::where('portal_token_hash', hash('sha256', $token))->first();
        abort_unless($customer && $customer->is_active, 404);
        $customer->forceFill(['portal_seen_at' => now()])->saveQuietly();

        $today = CarbonImmutable::today();
        $data = (new CustomerStatement($customer, $today->subDays(90), $today))->data();

        return Inertia::render('portal/show', [
            'company' => [
                'name' => config('inventory.portal.company', config('app.name')),
                'phone' => config('inventory.portal.phone'),
                'email' => config('inventory.portal.email', config('mail.from.address')),
            ],
            'customer' => ['name' => $customer->name],
            'out' => $data['out'],
            'unpaid' => $data['unpaid'],
            'owed' => $data['owed'],
            'recent' => collect($data['rentals'])->filter(fn ($r) => $r['returned_at'])->values(),
        ]);
    }

    /** Make (or remake) the link: the old one stops working. */
    public function create(Customer $customer): RedirectResponse
    {
        $token = Str::random(40);
        $customer->forceFill(['portal_token_hash' => hash('sha256', $token), 'portal_token' => encrypt($token)])->save();
        \Inertia\Inertia::flash('toast', ['type' => 'success', 'message' => 'Customer link ready. Copy it and send it to them.']);

        return back();
    }

    public function destroy(Customer $customer): RedirectResponse
    {
        $customer->forceFill(['portal_token_hash' => null, 'portal_token' => null])->save();
        \Inertia\Inertia::flash('toast', ['type' => 'success', 'message' => 'Customer link turned off.']);

        return back();
    }

    public static function linkFor(Customer $customer): ?string
    {
        try {
            return $customer->portal_token ? url('/c/'.decrypt($customer->portal_token)) : null;
        } catch (\Throwable) {
            return null;
        }
    }
}
