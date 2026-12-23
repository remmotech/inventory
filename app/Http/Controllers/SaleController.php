<?php

namespace App\Http\Controllers;

use App\Models\Charge;
use App\Models\Customer;
use App\Models\Item;
use App\Models\Sale;
use App\Services\Autotask\AutotaskClient;
use App\Services\Autotask\ChargePoster;
use App\Services\BillingTarget;
use App\Services\CustomerResolver;
use App\Support\SalePricing;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

class SaleController extends Controller
{
    public function index(Request $request): Response
    {
        $search = trim((string) $request->query('search', ''));

        return Inertia::render('sales/index', [
            'sales' => Sale::with(['customer:id,name,source', 'charge'])
                ->when($search !== '', fn ($q) => $q->where(fn ($q) => $q
                    ->where('item_name', 'like', "%{$search}%")
                    ->orWhereHas('customer', fn ($q) => $q->where('name', 'like', "%{$search}%"))))
                ->latest('sold_at')->latest('id')
                ->paginate(50)->withQueryString(),
            'search' => $search,
        ]);
    }

    public function create(Request $request, AutotaskClient $autotask): Response
    {
        return Inertia::render('sales/form', [
            'items' => Item::active()->where('type', 'sellable')->orderBy('name')
                ->get(['id', 'name', 'sku', 'quantity', 'purchase_price', 'bought_tax_exempt', 'photo_path']),
            'customers' => Customer::pickerOptions(),
            'presetItemId' => $request->integer('item') ?: null,
            'presetCustomerId' => $request->integer('customer') ?: null,
            // From an accepted quote: how many, what it cost, and whether it was bought tax-free.
            'presetQuantity' => $request->integer('qty') ?: null,
            'presetSellerPrice' => $request->filled('cost') ? (float) $request->input('cost') : null,
            'presetExempt' => $request->has('exempt') ? $request->boolean('exempt') : null,
            'defaults' => [
                'markup' => (float) config('inventory.sales.markup_percent'),
                'tax' => (float) config('inventory.sales.tax_percent'),
            ],
            'autotaskReady' => $autotask->chargesConfigured(),
        ]);
    }

    public function store(Request $request, CustomerResolver $customers, ChargePoster $poster): RedirectResponse
    {
        $data = $request->validate([
            'item_id' => ['required', Rule::exists('items', 'id')->where('type', 'sellable')],
            'quantity' => ['required', 'integer', 'min:1', 'max:100000'],
            'customer_id' => ['nullable', 'exists:customers,id'],
            'customer_name' => ['nullable', 'string', 'max:255'],
            'sold_at' => ['required', 'date'],
            'seller_price' => ['required', 'numeric', 'min:0', 'max:9999999'],
            'bought_tax_exempt' => ['required', 'boolean'],
            'markup_percent' => ['required', 'numeric', 'min:0', 'max:1000'],
            'tax_percent' => ['required', 'numeric', 'min:0', 'max:100'],
            'notes' => ['nullable', 'string', 'max:5000'],
        ] + BillingTarget::rules(), [
            'item_id.exists' => 'This item can’t be sold: it isn’t marked Sellable, or it was deleted.',
        ]);

        $item = Item::findOrFail($data['item_id']);

        if ($item->archived_at !== null) {
            throw ValidationException::withMessages(['item_id' => "{$item->name} was archived, so it can’t be sold."]);
        }

        if ($data['quantity'] > $item->quantity) {
            throw ValidationException::withMessages(['quantity' => self::notEnough($item, (int) $data['quantity'])]);
        }

        $customer = $customers->resolve($data['customer_id'] ?? null, $data['customer_name'] ?? null);
        $target = BillingTarget::fromRequest($request, $customer);

        $price = SalePricing::calculate(
            (float) $data['seller_price'],
            (bool) $data['bought_tax_exempt'],
            (float) $data['markup_percent'],
            (float) $data['tax_percent'],
            (int) $data['quantity'],
        );

        $charge = DB::transaction(function () use ($data, $item, $customer, $price, $target) {
            // Take the stock in one step: "only if there are still enough". Two people selling
            // the last unit at the same moment (or a sale made offline arriving later) can't
            // both succeed: the second is refused and nothing of it is saved.
            $taken = Item::whereKey($item->id)
                ->whereNull('archived_at')
                ->where('quantity', '>=', $price['quantity'])
                ->decrement('quantity', $price['quantity']);

            if ($taken === 0) {
                throw ValidationException::withMessages(['quantity' => self::notEnough($item->fresh() ?? $item, $price['quantity'])]);
            }

            $sale = Sale::create([
                'item_id' => $item->id,
                'item_name' => $item->name,
                'customer_id' => $customer?->id,
                'quantity' => $price['quantity'],
                'sold_at' => $data['sold_at'],
                'seller_price' => $data['seller_price'],
                'bought_tax_exempt' => (bool) $data['bought_tax_exempt'],
                'markup_percent' => $data['markup_percent'],
                'tax_percent' => $data['tax_percent'],
                'unit_cost' => $price['unit_cost'],
                'unit_invoice_price' => $price['unit_invoice_price'],
                'unit_customer_total' => $price['unit_customer_total'],
                'invoice_taxable' => $price['invoice_taxable'],
                'total_invoice' => $price['total_invoice'],
                'total_customer' => $price['total_customer'],
                'total_profit' => $price['total_profit'],
                'notes' => $data['notes'] ?? null,
            ]);


            if (! $customer) {
                return null;
            }

            return Charge::create([
                'customer_id' => $customer->id,
                'sale_id' => $sale->id,
                'name' => mb_substr($item->name, 0, 100),
                'description' => trim(($item->model_number ? "Model {$item->model_number}. " : '').($data['notes'] ?? '')) ?: null,
                'quantity' => $price['quantity'],
                'unit_price' => $price['unit_invoice_price'],
                'unit_cost' => $price['unit_cost'],
                'taxable' => $price['invoice_taxable'],
                'charged_at' => $data['sold_at'],
                'status' => Charge::STATUS_PENDING,
            ] + $target);
        });

        $message = "Sold {$price['quantity']} × {$item->name}.";

        if ($charge) {
            $charge = $poster->post($charge);
            $message .= match ($charge->status) {
                Charge::STATUS_POSTED => ' Charge added in Autotask.',
                Charge::STATUS_FAILED => ' Autotask didn’t take the charge — it’s saved here; retry from the customer page.',
                default => ' Charge saved here.',
            };
        }

        Inertia::flash('toast', ['type' => $charge?->status === Charge::STATUS_FAILED ? 'error' : 'success', 'message' => $message]);

        return $customer ? to_route('customers.show', $customer) : to_route('sales.index');
    }

    /** Undo a sale: puts the stock back. A charge already in Autotask must be removed there. */
    public function destroy(Sale $sale): RedirectResponse
    {
        $charge = $sale->charge;

        if ($charge?->status === Charge::STATUS_POSTED) {
            throw ValidationException::withMessages(['sale' => 'Its charge is already in Autotask. Remove the charge there first, then mark it removed here.']);
        }

        DB::transaction(function () use ($sale, $charge) {
            $sale->item?->increment('quantity', $sale->quantity);
            $charge?->delete();
            $sale->delete();
        });

        Inertia::flash('toast', ['type' => 'success', 'message' => 'Sale undone and stock put back.']);

        return back();
    }

    /** "Only 1 left: someone sold some in the meantime" — clear for a sale made offline too. */
    private static function notEnough(Item $item, int $wanted): string
    {
        return $item->quantity <= 0
            ? "{$item->name} is sold out (none left). Someone may have sold it in the meantime."
            : "Only {$item->quantity} of {$item->name} left, not {$wanted}. Someone may have sold some in the meantime.";
    }
}
