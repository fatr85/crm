<?php

namespace App\Http\Controllers;

use App\Models\Customer;
use Illuminate\Http\JsonResponse;

class CustomerApiController extends Controller
{
    public function index(): JsonResponse
    {
        return response()->json([
            'data' => Customer::query()->latest()->limit(100)->get(['id', 'name', 'mobile', 'email']),
        ]);
    }
}
