<?php

namespace App\Http\Controllers;

use App\Services\SmartThings\FindConnection;
use App\Services\SmartThings\FindSync;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use RuntimeException;

/**
 * Trackers → SmartThings Find (admins only): connect the separate Samsung account that has
 * the work tags shared with it, to get tag locations. Unofficial; see FindConnection.
 */
class SmartThingsFindController extends Controller
{
    public function __construct(private FindConnection $find) {}

    /** Step 1: the Samsung sign-in link (opened in a new tab). */
    public function start(Request $request): JsonResponse
    {
        try {
            $login = $this->find->startLogin();
        } catch (RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 502);
        }

        // Secrets for step 2 stay on the server, in this session.
        $request->session()->put('smartthings_find_pending', $login['pending']);

        return response()->json(['url' => $login['url']]);
    }

    /** Step 2: the ms-app:// address copied after signing in. */
    public function connect(Request $request, FindSync $sync): RedirectResponse
    {
        $data = $request->validate([
            'address' => ['required', 'string', 'max:8000'],
            'home' => ['nullable', 'string', 'max:300'],
        ]);
        $pending = $request->session()->get('smartthings_find_pending');

        if (! is_array($pending)) {
            return back()->withErrors(['address' => 'Start with step 1 (open the Samsung sign-in) in this browser, then paste the address.']);
        }

        try {
            $this->find->setHome($data['home'] ?? null);
        } catch (RuntimeException $e) {
            return back()->withErrors(['home' => $e->getMessage()]);
        }

        try {
            $this->find->finishLogin($data['address'], $pending);
        } catch (RuntimeException $e) {
            return back()->withErrors(['address' => $e->getMessage()]);
        }

        $request->session()->forget('smartthings_find_pending');

        try {
            $r = $sync->run();
            $message = "SmartThings Find connected: {$r['located']} of {$r['tags']} ".str('tag')->plural($r['tags']).' located. It updates every hour.';
        } catch (RuntimeException $e) {
            $message = 'SmartThings Find connected, but the first update failed: '.$e->getMessage();
        }

        Inertia::flash('toast', ['type' => 'success', 'message' => $message]);

        return to_route('trackers.index');
    }

    /** Only use one SmartThings home (or any, when emptied). */
    public function home(Request $request): RedirectResponse
    {
        $data = $request->validate(['home' => ['nullable', 'string', 'max:300']]);

        try {
            $home = $this->find->setHome($data['home'] ?? null);
        } catch (RuntimeException $e) {
            return back()->withErrors(['home' => $e->getMessage()]);
        }

        Inertia::flash('toast', ['type' => 'success', 'message' => $home ? 'SmartThings Find will only use that home.' : 'SmartThings Find will use any home the account can see.']);

        return back();
    }

    public function sync(FindSync $sync): RedirectResponse
    {
        try {
            $r = $sync->run();
        } catch (RuntimeException $e) {
            Inertia::flash('toast', ['type' => 'error', 'message' => $e->getMessage()]);

            return back();
        }

        Inertia::flash('toast', ['type' => 'success', 'message' => "SmartThings Find: {$r['located']} of {$r['tags']} ".str('tag')->plural($r['tags']).' located.']);

        return back();
    }

    public function disconnect(): RedirectResponse
    {
        $this->find->forget();
        Inertia::flash('toast', ['type' => 'success', 'message' => 'SmartThings Find disconnected. Last known locations are kept. To fully revoke it, also sign that Samsung account out of “SmartThings” under Samsung account → Security → Devices.']);

        return back();
    }
}
