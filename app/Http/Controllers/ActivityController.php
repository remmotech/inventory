<?php

namespace App\Http\Controllers;

use App\Models\Activity;
use App\Models\User;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

/** Settings → Activity (admins): who changed what, newest first. */
class ActivityController extends Controller
{
    public function index(Request $request): Response
    {
        $filters = $request->validate([
            'user' => ['nullable', 'integer'],
            'type' => ['nullable', 'string', 'in:'.implode(',', array_keys(Activity::TYPES))],
            'q' => ['nullable', 'string', 'max:100'],
        ]);

        $page = Activity::query()
            ->with('user:id,name')
            ->when($filters['user'] ?? null, fn ($q, $id) => $q->where('user_id', $id))
            ->when($filters['type'] ?? null, fn ($q, $type) => $q->where('subject_type', $type))
            ->when($filters['q'] ?? null, fn ($q, $text) => $q->where(fn ($w) => $w
                ->where('subject_label', 'like', '%'.$text.'%')
                ->orWhere('note', 'like', '%'.$text.'%')))
            ->latest('id')
            ->paginate(50)
            ->withQueryString();

        return Inertia::render('admin/activity', [
            'filters' => [
                'user' => $filters['user'] ?? null,
                'type' => $filters['type'] ?? null,
                'q' => $filters['q'] ?? '',
            ],
            'people' => User::orderBy('name')->get(['id', 'name']),
            'types' => collect(Activity::TYPES)->map(fn ($label, $key) => ['key' => $key, 'label' => $label])->values(),
            'entries' => collect($page->items())->map->present(),
            'page' => [
                'current' => $page->currentPage(),
                'last' => $page->lastPage(),
                'total' => $page->total(),
                'prev' => $page->previousPageUrl(),
                'next' => $page->nextPageUrl(),
            ],
        ]);
    }
}
