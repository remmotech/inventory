<?php

namespace App\Http\Controllers;

use App\Models\Customer;
use App\Models\Item;
use App\Models\Quote;
use App\Models\QuoteLine;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;

/** Quotes: build them from the calculator (or by hand), send, and record the sale when accepted. */
class QuoteController extends Controller
{
    public function index(Request $request): Response
    {
        $f = $request->validate(['status' => ['nullable', Rule::in(Quote::STATUSES)], 'search' => ['nullable', 'string', 'max:100']]);

        return Inertia::render('quotes/index', [
            'quotes' => Quote::with(['customer:id,name', 'lines', 'author:id,name'])
                ->when($f['status'] ?? null, fn ($q, $s) => $q->where('status', $s))
                ->when($f['search'] ?? null, fn ($q, $s) => $q->where(fn ($w) => $w->where('number', 'like', "%{$s}%")->orWhere('title', 'like', "%{$s}%")
                    ->orWhere('customer_name', 'like', "%{$s}%")->orWhereHas('customer', fn ($c) => $c->where('name', 'like', "%{$s}%"))))
                ->latest('id')->limit(200)->get()
                ->map(fn (Quote $q) => [
                    'id' => $q->id, 'number' => $q->number, 'title' => $q->title, 'status' => $q->status,
                    'customer' => $q->customerLabel(), 'total' => $q->total, 'lines' => $q->lines->count(),
                    'valid_until' => $q->valid_until?->toDateString(), 'created_at' => $q->created_at->toIso8601String(), 'by' => $q->author?->name,
                ]),
            'filters' => $f,
            'customers' => Customer::pickerOptions(),
        ]);
    }

    public function store(Request $request): RedirectResponse
    {
        $quote = $this->make($request->validate([
            'customer_id' => ['nullable', 'exists:customers,id'],
            'customer_name' => ['nullable', 'string', 'max:255'],
            'title' => ['nullable', 'string', 'max:160'],
        ]), $request);

        return to_route('quotes.show', $quote);
    }

    /** @param  array<string, mixed>  $data */
    private function make(array $data, Request $request): Quote
    {
        return DB::transaction(function () use ($data, $request) {
            $quote = new Quote([
                'customer_id' => $data['customer_id'] ?? null,
                'customer_name' => ($data['customer_id'] ?? null) ? null : ($data['customer_name'] ?? null),
                'title' => $data['title'] ?? null,
                'valid_until' => now()->addDays(30)->toDateString(),
            ]);
            $quote->number = 'tmp-'.uniqid();
            $quote->created_by = $request->user()->id;
            $quote->save();
            $quote->forceFill(['number' => sprintf('Q-%04d', $quote->id)])->save();

            return $quote;
        });
    }

    public function show(Quote $quote): Response
    {
        $quote->load(['customer:id,name,email,phone', 'lines.item:id,name', 'author:id,name']);

        return Inertia::render('quotes/show', [
            'quote' => [
                ...$quote->only(['id', 'number', 'title', 'status', 'notes', 'customer_id', 'customer_name', 'total']),
                'valid_until' => $quote->valid_until?->toDateString(),
                'customer' => $quote->customer?->only(['id', 'name', 'email', 'phone']),
                'customer_label' => $quote->customerLabel(),
                'created_at' => $quote->created_at->toIso8601String(),
                'sent_at' => $quote->sent_at?->toIso8601String(),
                'decided_at' => $quote->decided_at?->toIso8601String(),
                'by' => $quote->author?->name,
                'lines' => $quote->lines->map(fn (QuoteLine $l) => [
                    ...$l->only(['id', 'kind', 'description', 'quantity', 'unit_price', 'unit_invoice_price', 'taxable', 'item_id', 'calc']),
                    'item' => $l->item?->only(['id', 'name']),
                ]),
            ],
            'customers' => Customer::pickerOptions(),
            'items' => Item::active()->where('type', 'sellable')->orderBy('name')->get(['id', 'name']),
        ]);
    }

    public function update(Request $request, Quote $quote): RedirectResponse
    {
        $data = $request->validate([
            'customer_id' => ['nullable', 'exists:customers,id'],
            'customer_name' => ['nullable', 'string', 'max:255'],
            'title' => ['nullable', 'string', 'max:160'],
            'valid_until' => ['nullable', 'date'],
            'notes' => ['nullable', 'string', 'max:5000'],
            'status' => ['sometimes', Rule::in(Quote::STATUSES)],
        ]);

        if (array_key_exists('customer_id', $data) && $data['customer_id']) {
            $data['customer_name'] = null;
        }

        if (isset($data['status']) && $data['status'] !== $quote->status) {
            $quote->sent_at = $data['status'] === 'sent' ? now() : $quote->sent_at;
            $quote->decided_at = in_array($data['status'], ['accepted', 'declined'], true) ? now() : null;
        }

        $quote->fill($data)->save();

        // Just the status (Mark sent / Accepted…): stay on the quote.
        if (array_keys($data) === ['status']) {
            Inertia::flash('toast', ['type' => 'success', 'message' => "{$quote->number}: ".ucfirst($data['status']).'.']);

            return back();
        }

        // Details saved: back to the list, where it shows with its total.
        Inertia::flash('toast', ['type' => 'success', 'message' => "Quote {$quote->number} saved."]);

        return to_route('quotes.index');
    }

    public function destroy(Quote $quote): RedirectResponse
    {
        $quote->delete();
        Inertia::flash('toast', ['type' => 'success', 'message' => "Quote {$quote->number} deleted."]);

        return to_route('quotes.index');
    }

    /** @return array<string, mixed> */
    private function lineRules(): array
    {
        return [
            'kind' => ['required', Rule::in(QuoteLine::KINDS)],
            'description' => ['required', 'string', 'max:500'],
            'quantity' => ['required', 'numeric', 'min:0.01', 'max:100000'],
            'unit_price' => ['required', 'numeric', 'min:0', 'max:9999999'],
            'unit_invoice_price' => ['nullable', 'numeric', 'min:0', 'max:9999999'],
            'taxable' => ['nullable', 'boolean'],
            'item_id' => ['nullable', Rule::exists('items', 'id')],
            'calc' => ['nullable', 'array'],
            'calc.seller_price' => ['nullable', 'numeric'],
            'calc.bought_tax_exempt' => ['nullable', 'boolean'],
            'calc.markup' => ['nullable', 'numeric'],
            'calc.tax' => ['nullable', 'numeric'],
        ];
    }

    public function addLine(Request $request, Quote $quote): RedirectResponse
    {
        $data = $request->validate($this->lineRules());
        $quote->lines()->create($data + ['position' => (int) $quote->lines()->max('position') + 1]);

        return back();
    }

    public function updateLine(Request $request, Quote $quote, QuoteLine $line): RedirectResponse
    {
        abort_unless($line->quote_id === $quote->id, 404);
        $line->update($request->validate(array_map(fn ($r) => ['sometimes', ...(array) $r], $this->lineRules())));

        return back();
    }

    public function deleteLine(Quote $quote, QuoteLine $line): RedirectResponse
    {
        abort_unless($line->quote_id === $quote->id, 404);
        $line->delete();

        return back();
    }

    /** The calculator: open drafts to add to. */
    public function drafts(): JsonResponse
    {
        return response()->json([
            'drafts' => Quote::with(['customer:id,name', 'lines'])->where('status', 'draft')->latest('updated_at')->limit(15)->get()
                ->map(fn (Quote $q) => ['id' => $q->id, 'number' => $q->number, 'customer' => $q->customerLabel(), 'title' => $q->title, 'total' => $q->total]),
            'customers' => Customer::pickerOptions(),
        ]);
    }

    /** The calculator: add a line to a draft, or to a new quote. */
    public function fromCalculator(Request $request): JsonResponse
    {
        $data = $request->validate([
            'quote_id' => ['nullable', Rule::exists('quotes', 'id')->where('status', 'draft')],
            'customer_id' => ['nullable', 'exists:customers,id'],
            'customer_name' => ['nullable', 'string', 'max:255'],
            'line' => ['required', 'array'],
            ...collect($this->lineRules())->mapWithKeys(fn ($r, $k) => ["line.{$k}" => $r])->all(),
        ]);

        $quote = ! empty($data['quote_id']) ? Quote::findOrFail($data['quote_id']) : $this->make($data, $request);
        $quote->lines()->create($data['line'] + ['position' => (int) $quote->lines()->max('position') + 1]);
        $quote->touch();

        return response()->json(['id' => $quote->id, 'number' => $quote->number, 'url' => route('quotes.show', $quote, false)]);
    }
}
