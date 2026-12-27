<?php

namespace Tests;

use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use Illuminate\Support\Facades\Artisan;

abstract class TestCase extends BaseTestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        // The sandbox PHP runtime cannot execute RefreshDatabase's internal
        // console lifecycle. Running the same migration through the facade is
        // equivalent and keeps the feature tests isolated.
        Artisan::call('migrate:fresh', ['--force' => true]);
    }
}
