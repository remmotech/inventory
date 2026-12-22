<?php

namespace App\Http\Controllers;

use App\Services\Reports;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;

/** Reports: money, top items, how much rentable gear is used, what's owed, stock value. */
class ReportController extends Controller
{
    public const EXPORTS = ['money', 'top-items', 'utilization', 'unpaid', 'overdue', 'stock'];

    public function index(Request $request): Response
    {
        $r = $this->reports($request);

        return Inertia::render('reports/index', [
            'from' => $r->from->toDateString(),
            'to' => $r->to->toDateString(),
            'days' => $r->days(),
            'money' => $r->money(),
            'topItems' => $r->topItems(),
            'utilization' => $r->utilization(),
            'aging' => $r->aging(),
            'stock' => $r->stockValue(),
        ]);
    }

    public function export(Request $request, string $report): StreamedResponse
    {
        abort_unless(in_array($report, self::EXPORTS, true), 404);
        $r = $this->reports($request);
        $range = $r->from->toDateString().'_to_'.$r->to->toDateString();

        [$header, $rows] = match ($report) {
            'money' => [['what', 'amount'], collect($r->money())->map(fn ($v, $k) => [str_replace('_', ' ', $k), $v])->values()->all()],
            'top-items' => [['item', 'rentals', 'rental income', 'sold', 'sales income', 'total'],
                array_map(fn ($x) => [$x['name'], $x['rentals'], $x['rental_income'], $x['sold'], $x['sales_income'], $x['total']], $r->topItems(1000))],
            'utilization' => [['item', 'units', 'rentals', 'days out', 'percent used', 'rental income'],
                array_map(fn ($x) => [$x['name'], $x['units'], $x['rentals'], $x['days_out'], $x['percent'], $x['income']], $r->utilization())],
            'unpaid' => [['item', 'customer', 'due', 'days late', 'returned', 'amount'],
                array_map(fn ($x) => [$x['item'], $x['customer'], $x['due_at'], $x['days_late'], $x['returned'] ? 'yes' : 'no', $x['amount']], $r->aging()['unpaid'])],
            'overdue' => [['item', 'quantity', 'customer', 'phone', 'due', 'days late'],
                array_map(fn ($x) => [$x['item'], $x['quantity'], $x['customer'], $x['phone'], $x['due_at'], $x['days_late']], $r->aging()['overdue'])],
            'stock' => [['group', 'name', 'items', 'units', 'value'], [
                ...array_map(fn ($x) => ['category', ...array_values($x)], $r->stockValue()['by_category']),
                ...array_map(fn ($x) => ['location', ...array_values($x)], $r->stockValue()['by_location']),
            ]],
        };

        $name = in_array($report, ['unpaid', 'overdue', 'stock'], true)
            ? "{$report}-".now()->toDateString().'.csv'
            : "{$report}-{$range}.csv";

        return response()->streamDownload(function () use ($header, $rows) {
            $out = fopen('php://output', 'w');
            fputcsv($out, $header, escape: '');

            foreach ($rows as $row) {
                fputcsv($out, array_map(fn ($v) => is_string($v) && preg_match('/^[=+\-@\t\r]/', $v) ? "'".$v : $v, $row), escape: '');
            }

            fclose($out);
        }, $name, ['Content-Type' => 'text/csv; charset=UTF-8']);
    }

    private function reports(Request $request): Reports
    {
        $data = $request->validate([
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d'],
        ]);

        return Reports::for($data['from'] ?? null, $data['to'] ?? null);
    }
}
