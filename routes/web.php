<?php

use App\Http\Controllers\AccountSetupController;
use App\Http\Controllers\AndroidAppController;
use App\Http\Controllers\AppInstallController;
use App\Http\Controllers\AutotaskController;
use App\Http\Controllers\CategoryController;
use App\Http\Controllers\ChargeController;
use App\Http\Controllers\CustomerController;
use App\Http\Controllers\DashboardController;
use App\Http\Controllers\ItemController;
use App\Http\Controllers\LocationController;
use App\Http\Controllers\NotificationController;
use App\Http\Controllers\PushController;
use App\Http\Controllers\RentalController;
use App\Http\Controllers\SaleController;
use App\Http\Controllers\ScanController;
use App\Http\Controllers\SmartThingsFindController;
use App\Http\Controllers\TrackerController;
use App\Http\Controllers\UserAdminController;
use App\Http\Middleware\EnsureUserIsAdmin;
use Illuminate\Support\Facades\Route;

Route::redirect('/', '/dashboard')->name('home');

// Android app updates: the app checks this (logged in or not) and downloads the APK.
Route::get('app/android/latest', [AndroidAppController::class, 'latest'])->middleware('throttle:60,1')->name('android.latest');
Route::get('app/android/download', [AndroidAppController::class, 'download'])->middleware('throttle:20,1')->name('android.download');

Route::middleware(['auth'])->group(function () {
    Route::get('dashboard', DashboardController::class)->name('dashboard');

    Route::get('scan', [ScanController::class, 'index'])->name('scan');
    Route::get('scan/lookup', [ScanController::class, 'lookup'])->middleware('throttle:60,1')->name('scan.lookup');

    Route::get('items/similar', [ItemController::class, 'similar'])->middleware('throttle:60,1')->name('items.similar');
    // Tools (profile menu): handy extras, like the Remmo Calculator.
    Route::inertia('tools', 'tools/index')->name('tools.index');
    Route::inertia('tools/calculator', 'tools/calculator')->name('tools.calculator');

    // Team chat and direct messages.
    Route::get('chat', [\App\Http\Controllers\ChatController::class, 'index'])->name('chat.index');
    Route::get('chat/with/{user}', [\App\Http\Controllers\ChatController::class, 'direct'])->name('chat.direct');
    Route::get('chat/secure/{user}', [\App\Http\Controllers\ChatController::class, 'secure'])->name('chat.secure');
    Route::get('chat/notes', [\App\Http\Controllers\ChatController::class, 'notes'])->name('chat.notes');
    Route::get('chat/{conversation}', [\App\Http\Controllers\ChatController::class, 'show'])->name('chat.show');
    Route::get('chat/{conversation}/messages', [\App\Http\Controllers\ChatController::class, 'messages'])->middleware('throttle:120,1')->name('chat.messages');
    Route::post('chat/{conversation}/messages', [\App\Http\Controllers\ChatController::class, 'send'])->middleware('throttle:60,1')->name('chat.send');
    Route::post('chat/{conversation}/read', [\App\Http\Controllers\ChatController::class, 'read'])->middleware('throttle:120,1')->name('chat.read');
    Route::patch('chat/{conversation}/messages/{message}', [\App\Http\Controllers\ChatController::class, 'edit'])->middleware('throttle:60,1')->name('chat.edit');
    Route::delete('chat/{conversation}/messages/{message}', [\App\Http\Controllers\ChatController::class, 'destroy'])->middleware('throttle:60,1')->name('chat.destroy');
    Route::post('chat/{conversation}/messages/{message}/react', [\App\Http\Controllers\ChatController::class, 'react'])->middleware('throttle:120,1')->name('chat.react');
    Route::post('chat/{conversation}/timer', [\App\Http\Controllers\ChatController::class, 'timer'])->middleware('throttle:30,1')->name('chat.timer');
    Route::get('chat/{conversation}/keys', [\App\Http\Controllers\ChatController::class, 'keys'])->middleware('throttle:120,1')->name('chat.keys');
    Route::post('chat-keys', [\App\Http\Controllers\ChatController::class, 'registerKey'])->middleware('throttle:30,1')->name('chat.register-key');

    Route::get('items/labels', [ItemController::class, 'labels'])->name('items.labels');
    Route::resource('items', ItemController::class);
    Route::post('items/{item}/add-stock', [ItemController::class, 'addStock'])->name('items.add-stock');
    Route::post('items/{item}/merge', [ItemController::class, 'merge'])->name('items.merge');
    Route::delete('items/{item}/barcodes/{barcode}', [ItemController::class, 'removeBarcode'])->name('items.barcodes.destroy');
    Route::post('items/{item}/adjust', [ItemController::class, 'adjust'])->name('items.adjust');
    Route::post('items/{item}/archive', [ItemController::class, 'archive'])->name('items.archive');
    Route::post('items/{item}/unarchive', [ItemController::class, 'unarchive'])->name('items.unarchive');

    Route::resource('locations', LocationController::class)->only(['index', 'store', 'update', 'destroy']);
    Route::resource('categories', CategoryController::class)->only(['index', 'store', 'update', 'destroy']);

    Route::resource('rentals', RentalController::class)->except(['show']);
    Route::post('rentals/{rental}/return', [RentalController::class, 'markReturned'])->name('rentals.return');
    Route::post('rentals/{rental}/reopen', [RentalController::class, 'reopen'])->name('rentals.reopen');
    Route::post('rentals/{rental}/paid', [RentalController::class, 'paid'])->name('rentals.paid');

    Route::resource('customers', CustomerController::class);
    Route::get('customers/{customer}/charges/create', [ChargeController::class, 'create'])->name('charges.create');
    Route::post('customers/{customer}/charges', [ChargeController::class, 'store'])->name('charges.store');
    Route::post('charges/{charge}/retry', [ChargeController::class, 'retry'])->name('charges.retry');
    Route::delete('charges/{charge}', [ChargeController::class, 'destroy'])->name('charges.destroy');

    Route::resource('sales', SaleController::class)->only(['index', 'create', 'store', 'destroy']);

    // Admin → Users
    Route::middleware(EnsureUserIsAdmin::class)->prefix('admin')->name('admin.')->group(function () {
        Route::get('users', [UserAdminController::class, 'index'])->name('users.index');
        Route::post('users', [UserAdminController::class, 'store'])->name('users.store');
        Route::post('users/invite', [UserAdminController::class, 'invite'])->middleware('throttle:20,1')->name('users.invite');
        Route::post('users/{user}/invite', [UserAdminController::class, 'resendInvite'])->middleware('throttle:20,1')->name('users.reinvite');
        Route::put('users/{user}', [UserAdminController::class, 'update'])->name('users.update');
        Route::post('users/{user}/password', [UserAdminController::class, 'resetPassword'])->name('users.password');
        Route::delete('users/{user}', [UserAdminController::class, 'destroy'])->name('users.destroy');

        Route::get('activity', [\App\Http\Controllers\ActivityController::class, 'index'])->name('activity.index');

        Route::get('installs', [AppInstallController::class, 'index'])->name('installs.index');
        Route::delete('installs/{install}', [AppInstallController::class, 'destroy'])->name('installs.destroy');

        Route::get('push', [PushController::class, 'index'])->name('push.index');
        Route::post('push/announce', [PushController::class, 'announce'])->middleware('throttle:10,1')->name('push.announce');
        Route::post('push/test', [PushController::class, 'test'])->middleware('throttle:20,1')->name('push.test');
        Route::delete('push/devices/{device}', [PushController::class, 'destroyDevice'])->name('push.devices.destroy');
    });

    // First sign-in after an invite: choose your own username and password.
    Route::get('welcome/setup', [AccountSetupController::class, 'show'])->name('account.setup');
    Route::post('welcome/setup', [AccountSetupController::class, 'store'])->middleware('throttle:10,1')->name('account.setup.store');

    // The Android app reports its version each time it opens (Admin → App installs).
    Route::post('app/checkin', [AppInstallController::class, 'checkin'])->middleware('throttle:30,1')->name('app.checkin');

    // The Android app registers its push token here.
    Route::post('push/devices', [PushController::class, 'register'])->middleware('throttle:20,1')->name('push.register');
    Route::delete('push/devices', [PushController::class, 'unregister'])->name('push.unregister');

    Route::get('settings/android', [AndroidAppController::class, 'settings'])->name('android.settings');
    Route::get('settings/autotask', [AutotaskController::class, 'setup'])->name('autotask.setup');
    Route::post('settings/autotask/test', [AutotaskController::class, 'test'])->middleware('throttle:10,1')->name('autotask.test');
    Route::post('autotask/sync', [AutotaskController::class, 'sync'])->middleware('throttle:6,1')->name('autotask.sync');
    Route::get('autotask/customers/{customer}/contracts', [AutotaskController::class, 'contracts'])->middleware('throttle:30,1')->name('autotask.contracts');

    Route::post('trackers/smartthings/sync', [TrackerController::class, 'syncSmartThings'])->middleware('throttle:10,1')->name('trackers.smartthings');
    Route::delete('trackers/smartthings', [TrackerController::class, 'disconnectSmartThings'])->name('trackers.smartthings.disconnect');
    // SmartThings Find (unofficial, admins only): tag locations.
    Route::middleware(EnsureUserIsAdmin::class)->prefix('trackers/find')->name('trackers.find.')->group(function () {
        Route::post('start', [SmartThingsFindController::class, 'start'])->middleware('throttle:10,1')->name('start');
        Route::post('connect', [SmartThingsFindController::class, 'connect'])->middleware('throttle:10,1')->name('connect');
        Route::post('sync', [SmartThingsFindController::class, 'sync'])->middleware('throttle:10,1')->name('sync');
        Route::put('home', [SmartThingsFindController::class, 'home'])->name('home');
        Route::delete('/', [SmartThingsFindController::class, 'disconnect'])->name('disconnect');
    });
    Route::get('trackers/smartthings/connect', [TrackerController::class, 'connectSmartThings'])->name('trackers.smartthings.connect');
    Route::get('trackers/smartthings/callback', [TrackerController::class, 'smartThingsCallback'])->middleware('throttle:20,1')->name('trackers.smartthings.callback');
    Route::post('trackers/{tracker}/archive', [TrackerController::class, 'archive'])->name('trackers.archive');
    Route::post('trackers/{tracker}/restore', [TrackerController::class, 'restore'])->name('trackers.restore');
    Route::delete('trackers/ignored/{ignored}', [TrackerController::class, 'unignore'])->name('trackers.unignore');
    Route::resource('trackers', TrackerController::class);
    Route::post('trackers/{tracker}/battery', [TrackerController::class, 'replaceBattery'])->name('trackers.battery');

    Route::get('alerts', [NotificationController::class, 'index'])->name('alerts.index');
    Route::post('alerts/read-all', [NotificationController::class, 'readAll'])->name('alerts.read-all');
    Route::post('alerts/{id}/read', [NotificationController::class, 'read'])->name('alerts.read');
});

require __DIR__.'/settings.php';
