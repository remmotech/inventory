<?php

namespace App\Http\Controllers;

use App\Models\Item;
use App\Models\Rental;
use App\Models\Tracker;
use Inertia\Inertia;
use Inertia\Response;

class DashboardController extends Controller
{
    public function __invoke(): Response
    {
        $trackers = Tracker::active()->with('item:id,name')->get();

        $attention = $trackers
            ->filter(fn (Tracker $t) => in_array($t->battery_level, [Tracker::LEVEL_DUE_SOON, Tracker::LEVEL_OVERDUE, Tracker::LEVEL_UNKNOWN], true))
            ->sortBy(fn (Tracker $t) => $t->days_left ?? PHP_INT_MIN)
            ->values();

        // Rentals that are late or due back within the warning window.
        $rentalsDue = Rental::active()
            ->with('item:id,name,sku,photo_path')
            ->whereDate('due_at', '<=', now()->addDays(Rental::warnDays()))
            ->orderBy('due_at')
            ->limit(10)
            ->get();

        return Inertia::render('dashboard', [
            'stats' => [
                'items' => Item::active()->count(),
                'units' => (int) Item::active()->sum('quantity'),
                'available' => Item::active()->where('status', 'available')->count(),
                'low_stock' => Item::active()->lowStock()->count(),
                'trackers' => $trackers->count(),
                'due_soon' => $trackers->where('battery_level', Tracker::LEVEL_DUE_SOON)->count(),
                'overdue' => $trackers->where('battery_level', Tracker::LEVEL_OVERDUE)->count(),
            ],
            'attentionTrackers' => $attention->take(10),
            'rentalsDue' => $rentalsDue,
            'rentalStats' => [
                'out' => Rental::active()->count(),
                'overdue' => Rental::overdue()->count(),
            ],
            'lowStockItems' => Item::active()->lowStock()->with('location:id,name')->orderBy('name')->limit(10)
                ->get(['id', 'name', 'sku', 'quantity', 'min_quantity', 'location_id']),
            'recentItems' => Item::active()->with(['category:id,name,color', 'location:id,name'])->latest()->limit(8)
                ->get(['id', 'name', 'sku', 'quantity', 'status', 'category_id', 'location_id', 'created_at']),
        ]);
    }
}
