<?php

namespace App\Http\Controllers;

use App\Models\Location;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

class LocationController extends Controller
{
    public function index(): Response
    {
        $locations = Location::withCount(['items', 'children'])->get();
        $paths = collect(Location::options())->pluck('name', 'id');

        return Inertia::render('locations/index', [
            'locations' => $locations
                ->map(fn (Location $l) => [
                    'id' => $l->id,
                    'name' => $l->name,
                    'parent_id' => $l->parent_id,
                    'description' => $l->description,
                    'path' => $paths[$l->id] ?? $l->name,
                    'items_count' => $l->items_count,
                    'children_count' => $l->children_count,
                ])
                ->sortBy('path', SORT_NATURAL | SORT_FLAG_CASE)
                ->values(),
        ]);
    }

    public function store(Request $request): RedirectResponse
    {
        Location::create($this->validated($request));

        Inertia::flash('toast', ['type' => 'success', 'message' => 'Location added.']);

        return back();
    }

    public function update(Request $request, Location $location): RedirectResponse
    {
        $data = $this->validated($request);

        // Prevent loops: a location can't be moved inside itself or its descendants.
        $parentId = $data['parent_id'] ?? null;
        $guard = 0;
        while ($parentId && $guard++ < 50) {
            if ((int) $parentId === $location->id) {
                throw ValidationException::withMessages(['parent_id' => 'A location cannot be placed inside itself.']);
            }
            $parentId = Location::whereKey($parentId)->value('parent_id');
        }

        $location->update($data);

        Inertia::flash('toast', ['type' => 'success', 'message' => 'Location saved.']);

        return back();
    }

    public function destroy(Location $location): RedirectResponse
    {
        // Children move up one level; items become "no location".
        Location::where('parent_id', $location->id)->update(['parent_id' => $location->parent_id]);
        $location->delete();

        Inertia::flash('toast', ['type' => 'success', 'message' => 'Location deleted.']);

        return back();
    }

    /** @return array<string, mixed> */
    private function validated(Request $request): array
    {
        return $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'parent_id' => ['nullable', 'exists:locations,id'],
            'description' => ['nullable', 'string', 'max:2000'],
        ]);
    }
}
