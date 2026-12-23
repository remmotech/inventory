<?php

namespace App\Http\Middleware;

use Illuminate\Http\Request;
use Inertia\Middleware;

class HandleInertiaRequests extends Middleware
{
    /**
     * The root template that's loaded on the first page visit.
     *
     * @see https://inertiajs.com/server-side-setup#root-template
     *
     * @var string
     */
    protected $rootView = 'app';

    /**
     * Determines the current asset version.
     *
     * @see https://inertiajs.com/asset-versioning
     */
    public function version(Request $request): ?string
    {
        return parent::version($request);
    }

    /**
     * Define the props that are shared by default.
     *
     * @see https://inertiajs.com/shared-data
     *
     * @return array<string, mixed>
     */
    public function share(Request $request): array
    {
        return [
            ...parent::share($request),
            'name' => config('app.name'),
            'auth' => [
                'user' => $request->user(),
            ],
            'unreadAlerts' => fn () => $request->user()?->unreadNotifications()->count() ?? 0,
            // Unread chat messages (the badge on Chat in the menu).
            'chatUnread' => function () use ($request) {
                try {
                    return $request->user() ? app(\App\Services\Chat\Chat::class)->unreadCount($request->user()) : 0;
                } catch (\Throwable $e) {
                    report($e); // e.g. mid-update, before the chat tables exist

                    return 0;
                }
            },
            // Stays up until the item is back (not cleared by reading the alert).
            // The Clock (and Autotask points) only show once Autotask is connected.
            'autotaskOn' => fn () => app(\App\Services\Autotask\AutotaskClient::class)->configured(),
            // Changes when you get points or a reward is handed over: the app celebrates.
            'pointsPulse' => fn () => $request->user() ? \App\Http\Controllers\PointsController::pulse($request->user()) : null,
            // Maintenance checks due today or late (side menu badge).
            'maintenanceDue' => fn () => $request->user() ? \App\Models\MaintenanceTask::due()->count() : 0,
            'overdueRentals' => fn () => $request->user() ? \App\Models\Rental::overdue()->count() : 0,
            // Charges Autotask didn't accept — shown on Customers until retried.
            'failedCharges' => fn () => $request->user() ? \App\Models\Charge::where('status', 'failed')->count() : 0,
            'sidebarOpen' => ! $request->hasCookie('sidebar_state') || $request->cookie('sidebar_state') === 'true',
        ];
    }
}
