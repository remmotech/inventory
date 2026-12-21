<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\Response;

/** "Last seen" in chat: when this person last used the app (saved at most once a minute). */
class TouchLastSeen
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();

        if ($user && (! $user->last_seen_at || $user->last_seen_at->lt(now()->subMinute()))) {
            // Straight to the table: not a change worth the activity log. Never worth an error
            // page either (e.g. mid-update, before the database has the column).
            try {
                DB::table('users')->where('id', $user->id)->update(['last_seen_at' => now()]);
                $user->last_seen_at = now();
            } catch (\Throwable $e) {
                report($e);
            }
        }

        return $next($request);
    }
}
