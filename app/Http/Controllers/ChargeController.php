<?php

namespace App\Http\Controllers;

use App\Models\Charge;
use App\Models\Customer;
use App\Models\Rental;
use App\Services\Autotask\AutotaskClient;
use App\Services\Autotask\ChargePoster;
use App\Services\BillingTarget;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

class ChargeController extends Controller
{
    /** New charge for a customer; ?rental=ID pre-fills it to bill a rental. */
    public function create(Request $request, Customer $customer, AutotaskClient $autotask): Response
    {
        $rental = $request->filled('rental')
            ? Rental::with('item:id,name')->where('customer_id', $customer->id)->find($request->integer('rental'))
            : null;

        return Inertia::render('charges/form', [
            'customer' => $customer->only(['id', 'name', 'source', 'autotask_id', 'autotask_default_contract_id']),
            'rental' => $rental,
            'autotaskReady' => $autotask->chargesConfigured(),
            'rentalTaxable' => (bool) config('inventory.rentals.taxable', true),
        ]);
    }

    public function store(Request $request, Customer $customer, ChargePoster $poster): RedirectResponse
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:100'],
            'description' => ['nullable', 'string', 'max:2000'],
            'quantity' => ['required', 'numeric', 'min:0.01', 'max:100000'],
            'unit_price' => ['required', 'numeric', 'min:0', 'max:9999999'],
            'unit_cost' => ['nullable', 'numeric', 'min:0', 'max:9999999'],
            'taxable' => ['required', 'boolean'],
            'charged_at' => ['required', 'date'],
            'rental_id' => ['nullable', 'integer'],
        ] + BillingTarget::rules());

        $rentalId = isset($data['rental_id']) && Rental::where('customer_id', $customer->id)->whereKey($data['rental_id'])->exists()
            ? (int) $data['rental_id']
            : null;

        $charge = Charge::create([
            'customer_id' => $customer->id,
            'rental_id' => $rentalId,
            'name' => $data['name'],
            'description' => $data['description'] ?? null,
            'quantity' => $data['quantity'],
            'unit_price' => $data['unit_price'],
            'unit_cost' => $data['unit_cost'] ?? null,
            'taxable' => (bool) $data['taxable'],
            'charged_at' => $data['charged_at'],
            'status' => Charge::STATUS_PENDING,
        ] + BillingTarget::fromRequest($request, $customer));

        $charge = $poster->post($charge);
        $this->flashResult($charge, 'Charge added.');

        return to_route('customers.show', $customer);
    }

    /** Try sending a failed (or local) charge to Autotask again. */
    public function retry(Request $request, Charge $charge, ChargePoster $poster): RedirectResponse
    {
        if ($charge->status === Charge::STATUS_POSTED) {
            return back();
        }

        // Allow fixing the target before retrying.
        if ($request->hasAny(['autotask_target', 'autotask_contract_id', 'autotask_ticket_number'])) {
            $request->validate(BillingTarget::rules());
            $request->merge(['send_to_autotask' => true]);
            $charge->forceFill(BillingTarget::fromRequest($request, $charge->customer) + ['autotask_ticket_id' => null]);
        }

        $charge->status = Charge::STATUS_PENDING;
        $charge = $poster->post($charge);
        $this->flashResult($charge, 'Charge kept in this app.');

        return back();
    }

    public function destroy(Charge $charge): RedirectResponse
    {
        if ($charge->status === Charge::STATUS_POSTED) {
            throw ValidationException::withMessages(['charge' => 'This charge is in Autotask. Remove it in Autotask; it stays here as a record.']);
        }

        if ($charge->sale_id) {
            throw ValidationException::withMessages(['charge' => 'This charge belongs to a sale. Undo the sale instead.']);
        }

        $charge->delete();
        Inertia::flash('toast', ['type' => 'success', 'message' => 'Charge removed.']);

        return back();
    }

    private function flashResult(Charge $charge, string $localMessage): void
    {
        Inertia::flash('toast', match ($charge->status) {
            Charge::STATUS_POSTED => ['type' => 'success', 'message' => 'Charge added in Autotask.'],
            Charge::STATUS_FAILED => ['type' => 'error', 'message' => 'Autotask didn’t take it: '.$charge->autotask_error],
            default => ['type' => 'success', 'message' => $localMessage],
        });
    }
}
