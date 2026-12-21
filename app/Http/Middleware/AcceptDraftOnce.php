<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Symfony\Component\HttpFoundation\Response;

/**
 * Offline drafts are sent with an X-Draft-Id. If the phone lost its connection after the
 * server saved one but before the answer arrived, the phone sends it again: the second time is
 * answered "already saved" without saving it twice.
 */
class AcceptDraftOnce
{
    public function handle(Request $request, Closure $next): Response
    {
        $id = (string) $request->header('X-Draft-Id', '');

        if ($id === '' || ! $request->isMethod('post') || ! preg_match('/^[0-9a-f-]{36}$/i', $id)) {
            return $next($request);
        }

        $key = 'draft-accepted:'.($request->user()?->id ?? 'guest').':'.strtolower($id);

        if (Cache::has($key)) {
            return response()->json(['saved' => true, 'duplicate' => true]);
        }

        $response = $next($request);

        // Saved (a redirect or OK) — remember it for a week; errors can be retried.
        if ($response->getStatusCode() < 400) {
            Cache::put($key, true, now()->addWeek());
        }

        return $response;
    }
}
