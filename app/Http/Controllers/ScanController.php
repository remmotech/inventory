<?php

namespace App\Http\Controllers;

use App\Services\ProductLookup;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class ScanController extends Controller
{
    public function index(): Response
    {
        // What the Add item form needs, so a new item can still be added (as a draft) when
        // the connection is gone by the time something is scanned.
        return Inertia::render('scan/index', [
            'itemForm' => [
                'categories' => \App\Models\Category::orderBy('name')->get(['id', 'name', 'color']),
                'locations' => \App\Models\Location::options(),
                'statuses' => \App\Models\Item::STATUSES,
            ],
        ]);
    }

    /**
     * Called by the scanner after a code is read.
     */
    public function lookup(Request $request, ProductLookup $lookup): JsonResponse
    {
        $data = $request->validate([
            'code' => ['required', 'string', 'max:2000'],
            'fresh' => ['nullable', 'boolean'],
            'item' => ['nullable', 'integer'],
            'local' => ['nullable', 'boolean'],
        ]);

        // Sell / Rent pages: is it in our inventory? (no online lookup until they choose to add it)
        if ($request->boolean('local')) {
            return response()->json($lookup->inInventory($data['code']));
        }

        return response()->json($lookup->lookup(
            $data['code'],
            fresh: (bool) ($data['fresh'] ?? false),
            ignoreItemId: isset($data['item']) ? (int) $data['item'] : null,
        ));
    }
}
