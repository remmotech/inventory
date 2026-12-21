<?php

namespace App\Http\Controllers\Settings;

use App\Http\Controllers\Controller;
use App\Models\IgnoredSmartThingsTag;
use App\Models\Item;
use App\Models\Tracker;
use Inertia\Inertia;
use Inertia\Response;

/** Settings → Archive: archived items and trackers, and deleted SmartThings tags, to restore. */
class ArchiveController extends Controller
{
    public function index(): Response
    {
        return Inertia::render('settings/archive', [
            'items' => Item::whereNotNull('archived_at')->latest('archived_at')
                ->get(['id', 'name', 'sku', 'quantity', 'photo_path', 'archived_at'])
                ->map(fn (Item $i) => [
                    'id' => $i->id,
                    'name' => $i->name,
                    'sku' => $i->sku,
                    'quantity' => $i->quantity,
                    'photo_url' => $i->photo_url,
                    'archived_at' => $i->archived_at?->toIso8601String(),
                ]),
            'trackers' => Tracker::whereNotNull('archived_at')->with('item:id,name')->latest('archived_at')
                ->get(['id', 'label', 'model', 'identifier', 'item_id', 'archived_at'])
                ->map(fn (Tracker $t) => [
                    'id' => $t->id,
                    'label' => $t->label,
                    'model' => $t->model,
                    'item' => $t->item?->name,
                    'archived_at' => $t->archived_at?->toIso8601String(),
                ]),
            'deletedTags' => IgnoredSmartThingsTag::latest()->get(['id', 'label', 'serial', 'created_at'])
                ->map(fn (IgnoredSmartThingsTag $t) => [
                    'id' => $t->id,
                    'label' => $t->label,
                    'serial' => $t->serial,
                    'deleted_at' => $t->created_at?->toIso8601String(),
                ]),
        ]);
    }
}
