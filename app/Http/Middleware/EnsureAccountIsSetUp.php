<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Invited people sign in with a one-time username and password, then must choose their own
 * before they can use anything else.
 */
class EnsureAccountIsSetUp
{
    /** Routes that still work before set-up. */
    private const ALLOWED = [
        'account.setup', 'account.setup.store', 'logout',
        'app.checkin', 'push.register', 'push.unregister',
        'android.latest', 'android.download',
    ];

    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();

        if ($user?->setup_required && ! $request->routeIs(...self::ALLOWED)) {
            if ($request->expectsJson() && ! $request->header('X-Inertia')) {
                return response()->json(['message' => 'Finish setting up your account first.'], 403);
            }

            return redirect()->route('account.setup');
        }

        return $next($request);
    }
}
