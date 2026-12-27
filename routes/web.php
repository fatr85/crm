<?php

use App\Http\Controllers\AnimalController;
use App\Http\Controllers\AnimalPhotoController;
use App\Http\Controllers\AppointmentController;
use App\Http\Controllers\AuditController;
use App\Http\Controllers\BackupController;
use App\Http\Controllers\AppointmentSeriesController;
use App\Http\Controllers\VaccineTypeController;
use App\Http\Controllers\Auth\AuthenticatedSessionController;
use App\Http\Controllers\CustomerController;
use App\Http\Controllers\DashboardController;
use App\Http\Controllers\DoctorController;
use App\Http\Controllers\ScheduleController;
use App\Http\Controllers\InstallController;
use App\Http\Controllers\LookupController;
use App\Http\Controllers\MedicalRecordController;
use App\Http\Controllers\ReportController;
use App\Http\Controllers\SettingController;
use App\Http\Controllers\DiagnosisCatalogController;
use Illuminate\Support\Facades\Route;

Route::middleware('installer')->group(function () {
    Route::get('/install', [InstallController::class, 'create'])->name('install.index');
    Route::post('/install', [InstallController::class, 'store'])->name('install.store');
});

Route::get('/login', [AuthenticatedSessionController::class, 'create'])->name('login');
Route::post('/login', [AuthenticatedSessionController::class, 'store'])->name('login.store');

Route::middleware(['auth', 'active', 'session.version'])->group(function () {
    Route::post('/logout', [AuthenticatedSessionController::class, 'destroy'])->name('logout');
    Route::get('/', fn () => redirect(auth()->user()->dashboardPath()));

    Route::get('/admin', [DashboardController::class, 'admin'])->middleware('permission:dashboard.view');
    Route::get('/doctor', [DashboardController::class, 'doctor'])->middleware('permission:dashboard.view');
    Route::get('/customer', [DashboardController::class, 'customer'])->middleware('permission:dashboard.view');
    Route::get('/reception', [DashboardController::class, 'reception'])->middleware('permission:dashboard.view');
    Route::get('/settings', [SettingController::class, 'index'])->name('settings.index')->middleware('permission:settings.manage');
    Route::post('/settings', [SettingController::class, 'store'])->name('settings.store')->middleware('permission:settings.manage');
    Route::post('/account/logout-all-devices', [AuthenticatedSessionController::class, 'logoutAllDevices'])->name('account.logout-all-devices')->middleware('session.version');

    Route::resource('admin/customers', CustomerController::class)
        ->names('admin.customers')->middleware('permission:customers.manage');
    Route::middleware('permission:doctors.manage')->group(function () {
        Route::get('/admin/doctors', [DoctorController::class, 'index'])->name('admin.doctors.index');
        Route::post('/admin/doctors', [DoctorController::class, 'store'])->name('admin.doctors.store');
        Route::post('/admin/doctors/{doctor}/schedules', [DoctorController::class, 'schedule'])->name('admin.doctors.schedule');
        Route::delete('/admin/doctors/{doctor}', [DoctorController::class, 'destroy'])->name('admin.doctors.destroy');
    });
    Route::middleware('permission:schedules.manage')->group(function () {
        Route::get('/admin/schedules', [ScheduleController::class, 'index'])->name('admin.schedules.index');
        Route::post('/admin/holidays', [ScheduleController::class, 'holiday'])->name('admin.holidays.store');
        Route::post('/admin/closures', [ScheduleController::class, 'closure'])->name('admin.closures.store');
    });
    Route::get('/admin/lookups', [LookupController::class, 'index'])->name('admin.lookups.index')->middleware('permission:animals.manage');
    Route::post('/admin/lookups/species', [LookupController::class, 'storeSpecies'])->name('admin.lookups.species.store')->middleware('permission:animals.manage');
    Route::post('/admin/lookups/breeds', [LookupController::class, 'storeBreed'])->name('admin.lookups.breeds.store')->middleware('permission:animals.manage');

    Route::middleware('permission:animals.own')->group(function () {
        Route::get('/customer/animals', [AnimalController::class, 'customerIndex'])->name('customer.animals.index');
        Route::post('/customer/animals', [AnimalController::class, 'customerStore'])->name('customer.animals.store');
        Route::get('/customer/animals/{animal}', [AnimalController::class, 'show'])->name('customer.animals.show');
        Route::post('/customer/animals/{animal}/photos', [AnimalController::class, 'storePhoto'])->name('customer.animals.photos.store');
        Route::post('/customer/animals/{animal}/insurances', [AnimalController::class, 'storeInsurance'])->name('customer.animals.insurances.store');
        Route::get('/customer/animals/photos/{photo}', [AnimalPhotoController::class, 'show'])->name('customer.animals.photos.show');
        Route::post('/customer/animals/{animal}/photos/{photo}/replace', [AnimalPhotoController::class, 'replace'])->name('customer.animals.photos.replace');
        Route::delete('/customer/animals/{animal}/photos/{photo}', [AnimalPhotoController::class, 'destroy'])->name('customer.animals.photos.destroy');
    });

    Route::middleware('permission:backups.manage')->group(function () {
        Route::get('/admin/backups', [BackupController::class, 'index'])->name('admin.backups.index');
        Route::post('/admin/backups', [BackupController::class, 'store'])->name('admin.backups.store');
    });

    Route::middleware('permission:audit.view')->group(function () {
        Route::get('/admin/audit', [AuditController::class, 'index'])->name('admin.audit.index');
        Route::get('/admin/audit/export', [AuditController::class, 'export'])->name('admin.audit.export');
        Route::get('/admin/audit/customers', [AuditController::class, 'customers'])->name('admin.audit.customers');
        Route::get('/admin/audit/doctors', [AuditController::class, 'doctors'])->name('admin.audit.doctors');
    });

    Route::middleware('permission:reports.view')->group(function () {
        Route::get('/admin/reports', [ReportController::class, 'index'])->name('admin.reports.index');
        Route::get('/admin/reports/export', [ReportController::class, 'export'])->name('admin.reports.export');
        Route::get('/admin/reports/pdf', [ReportController::class, 'pdf'])->name('admin.reports.pdf');
    });

    Route::middleware('permission:appointments.manage')->group(function () {
        Route::get('/doctor/appointments', [AppointmentController::class, 'doctorIndex'])->name('doctor.appointments.index');
        Route::get('/admin/appointments', [AppointmentController::class, 'adminIndex'])->name('admin.appointments.index');
        Route::post('/doctor/appointments', [AppointmentController::class, 'store'])->name('doctor.appointments.store');
        Route::post('/admin/appointments', [AppointmentController::class, 'store'])->name('admin.appointments.store');
        Route::post('/doctor/series', [AppointmentSeriesController::class, 'store'])->name('doctor.series.store');
        Route::post('/doctor/series/{series}/cancel', [AppointmentSeriesController::class, 'cancel'])->name('doctor.series.cancel');
        Route::post('/doctor/appointments/{appointment}/complete', [AppointmentController::class, 'complete'])->name('doctor.appointments.complete');
        Route::post('/doctor/appointments/{appointment}/no-show', [AppointmentController::class, 'noShow'])->name('doctor.appointments.no-show');
    });

    Route::middleware('permission:appointments.book')->group(function () {
        Route::get('/customer/appointments', [AppointmentController::class, 'customerIndex'])->name('customer.appointments.index');
        Route::post('/customer/appointments', [AppointmentController::class, 'store'])->name('customer.appointments.store');
    });

    Route::post('/admin/vaccine-types', [VaccineTypeController::class, 'store'])->name('admin.vaccine-types.store')->middleware('permission:vaccines.manage');
    Route::post('/appointments/{appointment}/confirm', [AppointmentController::class, 'confirm'])->name('appointments.confirm');
    Route::post('/appointments/{appointment}/cancel', [AppointmentController::class, 'cancel'])->name('appointments.cancel');

    Route::middleware('permission:medical.records.manage')->group(function () {
        Route::get('/doctor/animals/{animal}/records', [MedicalRecordController::class, 'index'])->name('doctor.records.index');
        Route::post('/doctor/animals/{animal}/records', [MedicalRecordController::class, 'store'])->name('doctor.records.store');
        Route::delete('/doctor/records/{record}', [MedicalRecordController::class, 'destroy'])->name('doctor.records.destroy');
        Route::post('/admin/diagnosis-catalog', [DiagnosisCatalogController::class, 'store'])->name('admin.diagnosis-catalog.store');
    });
});
