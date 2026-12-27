<?php

use App\Http\Controllers\CustomerApiController;
use Illuminate\Support\Facades\Route;

Route::middleware(['auth', 'active', 'permission:customers.manage', 'throttle:60,1'])->group(function () {
    Route::get('/customers', [CustomerApiController::class, 'index']);
});
