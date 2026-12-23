<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * People with the Limited role can scan, rent out, take back, sell and count, but not delete
 * things, change settings like categories and locations, or see the money in Reports.
 */
class BlockLimitedUsers
{
    /** Route names a limited person can't use. */
    public const BLOCKED = [
        'items.destroy', 'items.merge', 'items.archive', 'items.unarchive',
        'rentals.destroy', 'quotes.destroy', 'maintenance.destroy', 'rentals.photos.destroy', 'sales.destroy', 'customers.destroy', 'charges.destroy',
        'categories.update', 'categories.destroy', 'locations.update', 'locations.destroy',
        'kits.update', 'kits.destroy',
        'reports.index', 'reports.export', 'customers.statement', 'customers.statement.email',
    ];

    public function handle(Request $request, Closure $next): Response
    {
        if ($request->user()?->isLimited() && in_array($request->route()?->getName(), self::BLOCKED, true)) {
            abort(403, 'Your account can’t do that. Ask an admin.');
        }

        return $next($request);
    }
}
