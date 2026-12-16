<?php

use App\Http\Controllers\CategoryController;
use App\Http\Controllers\DashboardController;
use App\Http\Controllers\ItemController;
use App\Http\Controllers\LocationController;
use App\Http\Controllers\NotificationController;
use App\Http\Controllers\RentalController;
use App\Http\Controllers\ScanController;
use App\Http\Controllers\TrackerController;
use Illuminate\Support\Facades\Route;

Route::redirect('/', '/dashboard')->name('home');

Route::middleware(['auth'])->group(function () {
    Route::get('dashboard', DashboardController::class)->name('dashboard');

    Route::get('scan', [ScanController::class, 'index'])->name('scan');
    Route::get('scan/lookup', [ScanController::class, 'lookup'])->middleware('throttle:60,1')->name('scan.lookup');

    Route::resource('items', ItemController::class);
    Route::post('items/{item}/adjust', [ItemController::class, 'adjust'])->name('items.adjust');

    Route::resource('locations', LocationController::class)->only(['index', 'store', 'update', 'destroy']);
    Route::resource('categories', CategoryController::class)->only(['index', 'store', 'update', 'destroy']);

    Route::resource('rentals', RentalController::class)->except(['show']);
    Route::post('rentals/{rental}/return', [RentalController::class, 'markReturned'])->name('rentals.return');
    Route::post('rentals/{rental}/reopen', [RentalController::class, 'reopen'])->name('rentals.reopen');

    Route::resource('trackers', TrackerController::class);
    Route::post('trackers/{tracker}/battery', [TrackerController::class, 'replaceBattery'])->name('trackers.battery');

    Route::get('alerts', [NotificationController::class, 'index'])->name('alerts.index');
    Route::post('alerts/read-all', [NotificationController::class, 'readAll'])->name('alerts.read-all');
    Route::post('alerts/{id}/read', [NotificationController::class, 'read'])->name('alerts.read');
});

require __DIR__.'/settings.php';
