<?php

namespace App\Http\Controllers;

use App\Models\Customer;
use App\Services\Autotask\AutotaskClient;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

class CustomerController extends Controller
{
    public function index(Request $request, AutotaskClient $autotask): Response
    {
        $tab = in_array($request->query('tab'), ['autotask', 'manual'], true) ? $request->query('tab') : 'all';
        $search = (string) $request->query('search', '');
        $showInactive = $request->boolean('inactive');

        $customers = Customer::query()
            ->search($search)
            ->when($tab !== 'all', fn ($q) => $q->where('source', $tab))
            ->when(! $showInactive, fn ($q) => $q->where('is_active', true))
            ->withCount([
                'rentals as open_rentals_count' => fn ($q) => $q->whereNull('returned_at'),
                'charges as failed_charges_count' => fn ($q) => $q->where('status', 'failed'),
            ])
            ->orderBy('name')
            ->paginate(50)
            ->withQueryString();

        return Inertia::render('customers/index', [
            'customers' => $customers,
            'tab' => $tab,
            'search' => $search,
            'showInactive' => $showInactive,
            'counts' => [
                'all' => Customer::where('is_active', true)->count(),
                'autotask' => Customer::where('is_active', true)->where('source', Customer::SOURCE_AUTOTASK)->count(),
                'manual' => Customer::where('is_active', true)->where('source', Customer::SOURCE_MANUAL)->count(),
            ],
            'autotask' => [
                'configured' => $autotask->configured(),
                'lastSync' => cache('autotask-last-sync'),
            ],
        ]);
    }

    public function show(Customer $customer, AutotaskClient $autotask): Response
    {
        return Inertia::render('customers/show', [
            'customer' => $customer,
            'rentals' => $customer->rentals()->with('item:id,name,sku,photo_path')
                ->orderByRaw('returned_at is null desc')->orderByDesc('due_at')->limit(50)->get(),
            'sales' => $customer->sales()->with('charge')->latest('sold_at')->latest('id')->limit(50)->get(),
            'charges' => $customer->charges()->latest('charged_at')->latest('id')->limit(100)->get(),
            'autotaskReady' => $autotask->chargesConfigured(),
        ]);
    }

    public function create(): Response
    {
        return Inertia::render('customers/form', ['customer' => null]);
    }

    public function store(Request $request): RedirectResponse
    {
        $customer = new Customer($this->validated($request));
        $customer->source = Customer::SOURCE_MANUAL;
        $customer->save();

        Inertia::flash('toast', ['type' => 'success', 'message' => "Customer “{$customer->name}” added."]);

        return to_route('customers.show', $customer);
    }

    public function edit(Customer $customer): Response
    {
        return Inertia::render('customers/form', ['customer' => $customer]);
    }

    public function update(Request $request, Customer $customer): RedirectResponse
    {
        // Autotask customers: their details come from Autotask; only notes are ours.
        $data = $customer->isAutotask()
            ? $request->validate(['notes' => ['nullable', 'string', 'max:5000']])
            : $this->validated($request);

        $customer->update($data);

        Inertia::flash('toast', ['type' => 'success', 'message' => 'Customer saved.']);

        return to_route('customers.show', $customer);
    }

    public function destroy(Customer $customer): RedirectResponse
    {
        if ($customer->isAutotask()) {
            throw ValidationException::withMessages(['customer' => 'Autotask customers are managed in Autotask.']);
        }

        if ($customer->rentals()->exists() || $customer->sales()->exists() || $customer->charges()->exists()) {
            throw ValidationException::withMessages(['customer' => 'This customer has rentals, sales or charges, so it can’t be deleted.']);
        }

        $customer->delete();

        Inertia::flash('toast', ['type' => 'success', 'message' => 'Customer deleted.']);

        return to_route('customers.index');
    }

    /** @return array<string, mixed> */
    private function validated(Request $request): array
    {
        return $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'email' => ['nullable', 'email', 'max:255'],
            'phone' => ['nullable', 'string', 'max:50'],
            'address' => ['nullable', 'string', 'max:255'],
            'notes' => ['nullable', 'string', 'max:5000'],
        ]);
    }
}
