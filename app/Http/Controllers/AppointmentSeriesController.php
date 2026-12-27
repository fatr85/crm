<?php

namespace App\Http\Controllers;

use App\Models\AppointmentSeries;
use App\Services\AppointmentSeriesService;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;

class AppointmentSeriesController extends Controller
{
    public function store(Request $request): RedirectResponse
    {
        AppointmentSeriesService::create($request->user(), $request->all());

        return back()->with('status', 'سری نوبت‌های دوره‌ای ثبت شد.');
    }

    public function cancel(Request $request, AppointmentSeries $series): RedirectResponse
    {
        AppointmentSeriesService::cancel($request->user(), $series);

        return back()->with('status', 'کل سری نوبت‌ها لغو شد.');
    }
}
