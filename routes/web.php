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
Route::get('app/android/latest', [AndroidAppController::class, 'latest'])->middleware('throttle:60,1,android.latest')->name('android.latest');
Route::get('app/android/download', [AndroidAppController::class, 'download'])->middleware('throttle:20,1,android.download')->name('android.download');

Route::middleware(['auth', \App\Http\Middleware\BlockLimitedUsers::class])->group(function () {
    Route::get('dashboard', DashboardController::class)->name('dashboard');

    Route::get('scan', [ScanController::class, 'index'])->name('scan');
    Route::get('scan/lookup', [ScanController::class, 'lookup'])->middleware('throttle:60,1,scan.lookup')->name('scan.lookup');

    Route::get('items/similar', [ItemController::class, 'similar'])->middleware('throttle:60,1,items.similar')->name('items.similar');
    // Tools (profile menu): handy extras, like the Remmo Calculator.
    Route::inertia('tools', 'tools/index')->name('tools.index');
    Route::inertia('tools/calculator', 'tools/calculator')->name('tools.calculator');
    Route::inertia('tools/clock', 'tools/clock')->name('tools.clock');
    Route::get('me/widget', [\App\Http\Controllers\ClockController::class, 'widget'])->middleware('throttle:30,1,me.widget')->name('me.widget');
    Route::get('tools/tickets', [\App\Http\Controllers\MyTicketsController::class, 'index'])->middleware('throttle:30,1,tools.tickets')->name('tools.tickets');
    Route::post('tools/tickets/{ticket}/time', [\App\Http\Controllers\MyTicketsController::class, 'logTime'])->whereNumber('ticket')->middleware('throttle:30,1,tools.tickets.time')->name('tools.tickets.time');
    Route::post('tools/tickets/{ticket}/status', [\App\Http\Controllers\MyTicketsController::class, 'status'])->whereNumber('ticket')->middleware('throttle:30,1,tools.tickets.status')->name('tools.tickets.status');
    Route::get('tools/team-clock', [\App\Http\Controllers\ClockController::class, 'index'])->middleware('throttle:60,1,team-clock')->name('tools.team-clock');

    // Team chat and direct messages.
    // Voice and video calls (set up here; the call itself goes phone to phone).
    Route::get('calls/ice', [\App\Http\Controllers\CallController::class, 'ice'])->middleware('throttle:60,1,calls.ice')->name('calls.ice');
    Route::get('calls/current', [\App\Http\Controllers\CallController::class, 'current'])->middleware('throttle:120,1,calls.current')->name('calls.current');
    Route::post('chat/{conversation}/call', [\App\Http\Controllers\CallController::class, 'start'])->middleware('throttle:20,1,calls.start')->name('calls.start');
    Route::get('calls/{call}', [\App\Http\Controllers\CallController::class, 'show'])->middleware('throttle:120,1,calls.show')->name('calls.show');
    Route::post('calls/{call}/answer', [\App\Http\Controllers\CallController::class, 'answer'])->middleware('throttle:30,1,calls.answer')->name('calls.answer');
    Route::post('calls/{call}/decline', [\App\Http\Controllers\CallController::class, 'decline'])->middleware('throttle:30,1,calls.decline')->name('calls.decline');
    Route::post('calls/{call}/end', [\App\Http\Controllers\CallController::class, 'end'])->middleware('throttle:30,1,calls.end')->name('calls.end');
    Route::post('calls/{call}/signal', [\App\Http\Controllers\CallController::class, 'signal'])->middleware('throttle:600,1,calls.signal')->name('calls.signal');
    Route::get('calls/{call}/signals/{ref}', [\App\Http\Controllers\CallController::class, 'fetchSignal'])->middleware('throttle:120,1,calls.fetch-signal')->name('calls.fetch-signal');
    Route::post('calls/{call}/ping', [\App\Http\Controllers\CallController::class, 'ping'])->middleware('throttle:60,1,calls.ping')->name('calls.ping');

    Route::get('points', [\App\Http\Controllers\PointsController::class, 'index'])->name('points.index');
    Route::get('points/celebrate', [\App\Http\Controllers\PointsController::class, 'celebrate'])->middleware('throttle:60,1,points.celebrate')->name('points.celebrate');

    Route::post('points/rewards/{reward}', [\App\Http\Controllers\PointsController::class, 'redeem'])->middleware('throttle:10,1,points.redeem')->name('points.redeem');
    Route::post('points/requests/{redemption}/cancel', [\App\Http\Controllers\PointsController::class, 'cancelRequest'])->middleware('throttle:20,1,points.cancel')->name('points.cancel');
    Route::get('people/{user}', [\App\Http\Controllers\PointsController::class, 'profile'])->middleware('throttle:120,1,people.profile')->name('people.show');
    Route::get('chat', [\App\Http\Controllers\ChatController::class, 'index'])->name('chat.index');
    Route::get('chat/contacts', [\App\Http\Controllers\ChatController::class, 'contacts'])->middleware('throttle:60,1,chat.contacts')->name('chat.contacts');
    Route::get('chat/with/{user}', [\App\Http\Controllers\ChatController::class, 'direct'])->name('chat.direct');
    Route::post('chat/with/{user}/start', [\App\Http\Controllers\ChatController::class, 'directId'])->middleware('throttle:30,1,chat.direct-start')->name('chat.direct-start');
    Route::get('chat/secure/{user}', [\App\Http\Controllers\ChatController::class, 'secure'])->name('chat.secure');
    Route::get('chat/notes', [\App\Http\Controllers\ChatController::class, 'notes'])->name('chat.notes');
    Route::get('chat/saved', [\App\Http\Controllers\ChatController::class, 'saved'])->name('chat.saved');
    Route::post('chat/groups', [\App\Http\Controllers\ChatController::class, 'createGroup'])->middleware('throttle:20,1,chat.group')->name('chat.group');
    Route::post('chat/{conversation}/members', [\App\Http\Controllers\ChatController::class, 'addMembers'])->name('chat.members');
    Route::post('chat/{conversation}/leave', [\App\Http\Controllers\ChatController::class, 'leave'])->name('chat.leave');
    Route::patch('chat/{conversation}/title', [\App\Http\Controllers\ChatController::class, 'rename'])->name('chat.rename');
    Route::post('chat/{conversation}/messages/{message}/pin', [\App\Http\Controllers\ChatController::class, 'pin'])->middleware('throttle:60,1,chat.pin')->name('chat.pin');
    Route::post('chat/{conversation}/messages/{message}/save', [\App\Http\Controllers\ChatController::class, 'save'])->middleware('throttle:120,1,chat.save')->name('chat.save');
    Route::get('chat/{conversation}', [\App\Http\Controllers\ChatController::class, 'show'])->name('chat.show');
    Route::get('chat/{conversation}/messages', [\App\Http\Controllers\ChatController::class, 'messages'])->middleware('throttle:120,1,chat.messages')->name('chat.messages');
    Route::post('chat/{conversation}/messages', [\App\Http\Controllers\ChatController::class, 'send'])->middleware('throttle:60,1,chat.send')->name('chat.send');
    Route::post('chat/{conversation}/attachments', [\App\Http\Controllers\ChatController::class, 'attachment'])->middleware('throttle:30,1,chat.attachment')->name('chat.attachment');
    Route::get('chat/{conversation}/attachments/{message}', [\App\Http\Controllers\ChatController::class, 'attachmentFile'])->middleware('throttle:300,1,chat.attachment-file')->name('chat.attachment-file');
    Route::post('chat/{conversation}/games', [\App\Http\Controllers\ChatController::class, 'startGame'])->middleware('throttle:20,1,chat.game')->name('chat.game');
    Route::post('chat/{conversation}/tasks/{message}', [\App\Http\Controllers\ChatController::class, 'task'])->middleware('throttle:120,1,chat.task')->name('chat.task');
    Route::post('chat/{conversation}/games/{message}/likely', [\App\Http\Controllers\ChatController::class, 'likely'])->middleware('throttle:120,1,chat.game-likely')->name('chat.game-likely');
    Route::post('chat/{conversation}/games/{message}', [\App\Http\Controllers\ChatController::class, 'playMove'])->middleware('throttle:120,1,chat.game-move')->name('chat.game-move');
    Route::post('chat/{conversation}/clear', [\App\Http\Controllers\ChatController::class, 'clear'])->middleware('throttle:30,1,chat.clear')->name('chat.clear');
    Route::post('chat/{conversation}/read', [\App\Http\Controllers\ChatController::class, 'read'])->middleware('throttle:120,1,chat.read')->name('chat.read');
    Route::patch('chat/{conversation}/messages/{message}', [\App\Http\Controllers\ChatController::class, 'edit'])->middleware('throttle:60,1,chat.edit')->name('chat.edit');
    Route::delete('chat/{conversation}/messages/{message}', [\App\Http\Controllers\ChatController::class, 'destroy'])->middleware('throttle:60,1,chat.destroy')->name('chat.destroy');
    Route::post('chat/{conversation}/messages/{message}/react', [\App\Http\Controllers\ChatController::class, 'react'])->middleware('throttle:120,1,chat.react')->name('chat.react');
    Route::post('chat/{conversation}/timer', [\App\Http\Controllers\ChatController::class, 'timer'])->middleware('throttle:30,1,chat.timer')->name('chat.timer');
    Route::get('chat/{conversation}/keys', [\App\Http\Controllers\ChatController::class, 'keys'])->middleware('throttle:600,1,chat.keys')->name('chat.keys');
    Route::get('chat-keys', [\App\Http\Controllers\ChatController::class, 'myKeys'])->middleware('throttle:60,1,chat.my-keys')->name('chat.my-keys');
    Route::post('chat-keys', [\App\Http\Controllers\ChatController::class, 'registerKey'])->middleware('throttle:30,1,chat.register-key')->name('chat.register-key');
    Route::get('chat-rewrap', [\App\Http\Controllers\ChatController::class, 'rewrapWork'])->middleware('throttle:30,1,chat.rewrap-work')->name('chat.rewrap-work');
    Route::post('chat-rewrap', [\App\Http\Controllers\ChatController::class, 'rewrap'])->middleware('throttle:30,1,chat.rewrap')->name('chat.rewrap');
    Route::post('chat/{conversation}/share-history/{user}', [\App\Http\Controllers\ChatController::class, 'shareHistory'])->middleware('throttle:30,1,chat.share-history')->name('chat.share-history');

    Route::get('items/labels', [ItemController::class, 'labels'])->name('items.labels');
    Route::get('items/reorder', [\App\Http\Controllers\StockToolsController::class, 'reorder'])->name('items.reorder');
    Route::get('items/reorder/export', [\App\Http\Controllers\StockToolsController::class, 'reorderExport'])->name('items.reorder.export');
    Route::get('items/move', [\App\Http\Controllers\StockToolsController::class, 'move'])->name('items.move');
    Route::post('items/move', [\App\Http\Controllers\StockToolsController::class, 'moveItem'])->middleware('throttle:120,1,items.move')->name('items.move.store');
    Route::get('stock-counts', [\App\Http\Controllers\StockToolsController::class, 'counts'])->name('stock-counts.index');
    Route::post('stock-counts', [\App\Http\Controllers\StockToolsController::class, 'startCount'])->name('stock-counts.store');
    Route::get('stock-counts/{count}', [\App\Http\Controllers\StockToolsController::class, 'showCount'])->name('stock-counts.show');
    Route::post('stock-counts/{count}/scan', [\App\Http\Controllers\StockToolsController::class, 'scanCount'])->middleware('throttle:240,1,stock-counts.scan')->name('stock-counts.scan');
    Route::put('stock-counts/{count}/lines/{line}', [\App\Http\Controllers\StockToolsController::class, 'setCount'])->middleware('throttle:240,1,stock-counts.line')->name('stock-counts.line');
    Route::post('stock-counts/{count}/finish', [\App\Http\Controllers\StockToolsController::class, 'finishCount'])->name('stock-counts.finish');
    Route::resource('items', ItemController::class);
    Route::post('items/{item}/add-stock', [ItemController::class, 'addStock'])->name('items.add-stock');
    Route::post('items/{item}/merge', [ItemController::class, 'merge'])->name('items.merge');
    Route::delete('items/{item}/barcodes/{barcode}', [ItemController::class, 'removeBarcode'])->name('items.barcodes.destroy');
    Route::post('items/{item}/adjust', [ItemController::class, 'adjust'])->name('items.adjust');
    Route::post('items/{item}/archive', [ItemController::class, 'archive'])->name('items.archive');
    Route::post('items/{item}/unarchive', [ItemController::class, 'unarchive'])->name('items.unarchive');

    Route::resource('locations', LocationController::class)->only(['index', 'store', 'update', 'destroy']);
    Route::resource('categories', CategoryController::class)->only(['index', 'store', 'update', 'destroy']);

    Route::get('reports', [\App\Http\Controllers\ReportController::class, 'index'])->name('reports.index');
    Route::get('reports/export/{report}', [\App\Http\Controllers\ReportController::class, 'export'])->middleware('throttle:30,1,reports.export')->name('reports.export');

    Route::resource('kits', \App\Http\Controllers\KitController::class);
    Route::post('kits/{kit}/rent', [\App\Http\Controllers\KitController::class, 'rent'])->name('kits.rent');
    Route::get('rentals/calendar', [\App\Http\Controllers\ReservationController::class, 'calendar'])->name('rentals.calendar');
    Route::resource('reservations', \App\Http\Controllers\ReservationController::class)->only(['create', 'store', 'edit', 'update']);
    Route::post('reservations/{reservation}/cancel', [\App\Http\Controllers\ReservationController::class, 'cancel'])->name('reservations.cancel');
    Route::post('reservations/{reservation}/start', [\App\Http\Controllers\ReservationController::class, 'start'])->name('reservations.start');
    Route::resource('rentals', RentalController::class)->except(['show']);
    Route::post('rentals/{rental}/return', [RentalController::class, 'markReturned'])->name('rentals.return');
    Route::post('rentals/{rental}/reopen', [RentalController::class, 'reopen'])->name('rentals.reopen');
    Route::post('rentals/{rental}/condition', [RentalController::class, 'condition'])->middleware('throttle:30,1,rentals.condition')->name('rentals.condition');
    Route::delete('rentals/{rental}/photos/{photo}', [RentalController::class, 'destroyPhoto'])->name('rentals.photos.destroy');
    Route::post('rentals/{rental}/paid', [RentalController::class, 'paid'])->name('rentals.paid');
    Route::get('quotes/drafts', [\App\Http\Controllers\QuoteController::class, 'drafts'])->name('quotes.drafts');
    Route::post('quotes/from-calculator', [\App\Http\Controllers\QuoteController::class, 'fromCalculator'])->middleware('throttle:60,1,quotes.calc')->name('quotes.from-calculator');
    Route::resource('quotes', \App\Http\Controllers\QuoteController::class)->only(['index', 'store', 'show', 'update', 'destroy']);
    Route::post('quotes/{quote}/lines', [\App\Http\Controllers\QuoteController::class, 'addLine'])->name('quotes.lines.store');
    Route::patch('quotes/{quote}/lines/{line}', [\App\Http\Controllers\QuoteController::class, 'updateLine'])->name('quotes.lines.update');
    Route::delete('quotes/{quote}/lines/{line}', [\App\Http\Controllers\QuoteController::class, 'deleteLine'])->name('quotes.lines.destroy');
    Route::get('maintenance', [\App\Http\Controllers\MaintenanceController::class, 'index'])->name('maintenance.index');
    Route::post('maintenance', [\App\Http\Controllers\MaintenanceController::class, 'store'])->name('maintenance.store');
    Route::put('maintenance/{task}', [\App\Http\Controllers\MaintenanceController::class, 'update'])->name('maintenance.update');
    Route::delete('maintenance/{task}', [\App\Http\Controllers\MaintenanceController::class, 'destroy'])->name('maintenance.destroy');
    Route::post('maintenance/{task}/done', [\App\Http\Controllers\MaintenanceController::class, 'done'])->middleware('throttle:60,1,maintenance.done')->name('maintenance.done');
    Route::post('rentals/{rental}/sign', [RentalController::class, 'sign'])->middleware('throttle:30,1,rentals.sign')->name('rentals.sign');
    Route::get('rentals/{rental}/signature/{stage}', [RentalController::class, 'signature'])->name('rentals.signature');

    Route::resource('customers', CustomerController::class);
    Route::post('customers/{customer}/portal', [\App\Http\Controllers\CustomerPortalController::class, 'create'])->name('customers.portal.create');
    Route::delete('customers/{customer}/portal', [\App\Http\Controllers\CustomerPortalController::class, 'destroy'])->name('customers.portal.destroy');
    Route::get('customers/{customer}/statement', [CustomerController::class, 'statement'])->name('customers.statement');
    Route::post('customers/{customer}/statement', [CustomerController::class, 'emailStatement'])->middleware('throttle:10,1,customers.statement')->name('customers.statement.email');
    Route::get('customers/{customer}/charges/create', [ChargeController::class, 'create'])->name('charges.create');
    Route::post('customers/{customer}/charges', [ChargeController::class, 'store'])->name('charges.store');
    Route::post('charges/{charge}/retry', [ChargeController::class, 'retry'])->name('charges.retry');
    Route::delete('charges/{charge}', [ChargeController::class, 'destroy'])->name('charges.destroy');

    Route::resource('sales', SaleController::class)->only(['index', 'create', 'store', 'destroy']);

    // Admin → Users
    Route::middleware(EnsureUserIsAdmin::class)->prefix('admin')->name('admin.')->group(function () {
        Route::get('users', [UserAdminController::class, 'index'])->name('users.index');
        Route::post('users', [UserAdminController::class, 'store'])->name('users.store');
        Route::post('users/invite', [UserAdminController::class, 'invite'])->middleware('throttle:20,1,users.invite')->name('users.invite');
        Route::post('users/{user}/invite', [UserAdminController::class, 'resendInvite'])->middleware('throttle:20,1,users.reinvite')->name('users.reinvite');
        Route::put('users/{user}', [UserAdminController::class, 'update'])->name('users.update');
        Route::post('users/{user}/password', [UserAdminController::class, 'resetPassword'])->name('users.password');
        Route::delete('users/{user}', [UserAdminController::class, 'destroy'])->name('users.destroy');

        Route::get('activity', [\App\Http\Controllers\ActivityController::class, 'index'])->name('activity.index');

        Route::get('rewards', [\App\Http\Controllers\PointsController::class, 'admin'])->name('rewards.index');
        Route::get('days-off', [\App\Http\Controllers\DaysOffController::class, 'index'])->name('days-off.index');
        Route::post('days-off', [\App\Http\Controllers\DaysOffController::class, 'store'])->name('days-off.store');
        Route::post('days-off/yom-tov', [\App\Http\Controllers\DaysOffController::class, 'yomTov'])->name('days-off.yom-tov');
        Route::delete('days-off/{dayOff}', [\App\Http\Controllers\DaysOffController::class, 'destroy'])->name('days-off.destroy');
        Route::put('rewards/values', [\App\Http\Controllers\PointsController::class, 'updateValues'])->name('rewards.values');
        Route::post('rewards', [\App\Http\Controllers\PointsController::class, 'storeReward'])->name('rewards.store');
        Route::put('rewards/{reward}', [\App\Http\Controllers\PointsController::class, 'updateReward'])->name('rewards.update');
        Route::delete('rewards/{reward}', [\App\Http\Controllers\PointsController::class, 'destroyReward'])->name('rewards.destroy');
        Route::post('rewards/requests/{redemption}', [\App\Http\Controllers\PointsController::class, 'handle'])->name('rewards.handle');
        Route::get('storage', [\App\Http\Controllers\StorageController::class, 'index'])->name('storage.index');
        Route::post('storage/orphans', [\App\Http\Controllers\StorageController::class, 'cleanOrphans'])->name('storage.orphans');
        Route::post('storage/old-chat-files', [\App\Http\Controllers\StorageController::class, 'cleanOldChatFiles'])->name('storage.old-chat-files');
        Route::post('storage/logs', [\App\Http\Controllers\StorageController::class, 'clearLogs'])->name('storage.logs');
        Route::post('storage/backup', [\App\Http\Controllers\StorageController::class, 'backupNow'])->middleware('throttle:6,60,storage.backup')->name('storage.backup');

        // Game questions ("Who's most likely to…").
        Route::get('games', [\App\Http\Controllers\GameQuestionController::class, 'index'])->name('games.index');
        Route::get('games/export', [\App\Http\Controllers\GameQuestionController::class, 'export'])->name('games.export');
        Route::post('games/import', [\App\Http\Controllers\GameQuestionController::class, 'import'])->middleware('throttle:20,1,games.import')->name('games.import');
        Route::post('games/topics', [\App\Http\Controllers\GameQuestionController::class, 'storeTopic'])->name('games.topics.store');
        Route::put('games/topics/{topic}', [\App\Http\Controllers\GameQuestionController::class, 'updateTopic'])->name('games.topics.update');
        Route::delete('games/topics/{topic}', [\App\Http\Controllers\GameQuestionController::class, 'destroyTopic'])->name('games.topics.destroy');
        Route::post('games/questions', [\App\Http\Controllers\GameQuestionController::class, 'store'])->name('games.questions.store');
        Route::put('games/questions/{question}', [\App\Http\Controllers\GameQuestionController::class, 'update'])->name('games.questions.update');
        Route::delete('games/questions/{question}', [\App\Http\Controllers\GameQuestionController::class, 'destroy'])->name('games.questions.destroy');

        Route::get('installs', [AppInstallController::class, 'index'])->name('installs.index');
        Route::delete('installs/{install}', [AppInstallController::class, 'destroy'])->name('installs.destroy');

        Route::get('push', [PushController::class, 'index'])->name('push.index');
        Route::post('push/announce', [PushController::class, 'announce'])->middleware('throttle:10,1,push.announce')->name('push.announce');
        Route::post('push/test', [PushController::class, 'test'])->middleware('throttle:20,1,push.test')->name('push.test');
        Route::delete('push/devices/{device}', [PushController::class, 'destroyDevice'])->name('push.devices.destroy');
    });

    // First sign-in after an invite: choose your own username and password.
    Route::get('welcome/setup', [AccountSetupController::class, 'show'])->name('account.setup');
    Route::post('welcome/setup', [AccountSetupController::class, 'store'])->middleware('throttle:10,1,account.setup.store')->name('account.setup.store');

    // The Android app reports its version each time it opens (Admin → App installs).
    Route::post('app/checkin', [AppInstallController::class, 'checkin'])->middleware('throttle:30,1,app.checkin')->name('app.checkin');

    // The Android app registers its push token here.
    Route::post('push/devices', [PushController::class, 'register'])->middleware('throttle:20,1,push.register')->name('push.register');
    Route::delete('push/devices', [PushController::class, 'unregister'])->name('push.unregister');

    Route::get('settings/android', [AndroidAppController::class, 'settings'])->name('android.settings');
    Route::get('settings/autotask', [AutotaskController::class, 'setup'])->name('autotask.setup');
    Route::post('settings/autotask/test', [AutotaskController::class, 'test'])->middleware('throttle:10,1,autotask.test')->name('autotask.test');
    Route::post('autotask/sync', [AutotaskController::class, 'sync'])->middleware('throttle:6,1,autotask.sync')->name('autotask.sync');
    Route::get('autotask/customers/{customer}/contracts', [AutotaskController::class, 'contracts'])->middleware('throttle:30,1,autotask.contracts')->name('autotask.contracts');

    Route::post('trackers/smartthings/sync', [TrackerController::class, 'syncSmartThings'])->middleware('throttle:10,1,trackers.smartthings')->name('trackers.smartthings');
    Route::delete('trackers/smartthings', [TrackerController::class, 'disconnectSmartThings'])->name('trackers.smartthings.disconnect');
    // SmartThings Find (unofficial, admins only): tag locations.
    Route::middleware(EnsureUserIsAdmin::class)->prefix('trackers/find')->name('trackers.find.')->group(function () {
        Route::post('start', [SmartThingsFindController::class, 'start'])->middleware('throttle:10,1,find.start')->name('start');
        Route::post('connect', [SmartThingsFindController::class, 'connect'])->middleware('throttle:10,1,find.connect')->name('connect');
        Route::post('sync', [SmartThingsFindController::class, 'sync'])->middleware('throttle:10,1,find.sync')->name('sync');
        Route::put('home', [SmartThingsFindController::class, 'home'])->name('home');
        Route::delete('/', [SmartThingsFindController::class, 'disconnect'])->name('disconnect');
    });
    Route::get('trackers/smartthings/connect', [TrackerController::class, 'connectSmartThings'])->name('trackers.smartthings.connect');
    Route::get('trackers/smartthings/callback', [TrackerController::class, 'smartThingsCallback'])->middleware('throttle:20,1,trackers.smartthings.callback')->name('trackers.smartthings.callback');
    Route::post('trackers/{tracker}/archive', [TrackerController::class, 'archive'])->name('trackers.archive');
    Route::post('trackers/{tracker}/restore', [TrackerController::class, 'restore'])->name('trackers.restore');
    Route::delete('trackers/ignored/{ignored}', [TrackerController::class, 'unignore'])->name('trackers.unignore');
    Route::get('trackers/map', [TrackerController::class, 'map'])->name('trackers.map');
    Route::resource('trackers', TrackerController::class);
    Route::post('trackers/{tracker}/battery', [TrackerController::class, 'replaceBattery'])->name('trackers.battery');

    Route::get('alerts', [NotificationController::class, 'index'])->name('alerts.index');
    Route::post('alerts/read-all', [NotificationController::class, 'readAll'])->name('alerts.read-all');
    Route::post('alerts/{id}/read', [NotificationController::class, 'read'])->name('alerts.read');
});

require __DIR__.'/settings.php';

// A customer's own page: a private link (no sign-in), read-only. Staff make it on the customer page.
Route::get('c/{token}', [\App\Http\Controllers\CustomerPortalController::class, 'show'])->middleware('throttle:30,1')->name('portal.show');
