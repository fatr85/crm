<?php

namespace Tests\Unit;

use App\Support\JalaliDate;
use DateTimeImmutable;
use DateTimeZone;
use PHPUnit\Framework\TestCase;

class JalaliDateTest extends TestCase
{
    public function test_gregorian_date_is_converted_to_jalali(): void
    {
        $date = new DateTimeImmutable('2024-03-20', new DateTimeZone('Asia/Tehran'));

        $this->assertSame([1403, 1, 1], JalaliDate::fromGregorian($date)->parts());
        $this->assertSame('1403/01/01', JalaliDate::fromGregorian($date)->format('Y/m/d'));
    }

    public function test_jalali_date_can_be_converted_back_to_gregorian(): void
    {
        $date = JalaliDate::toGregorian(1403, 1, 1);

        $this->assertSame('2024-03-20', $date->format('Y-m-d'));
    }

    public function test_round_trip_preserves_the_calendar_day(): void
    {
        $original = new DateTimeImmutable('2026-12-27 10:30:00', new DateTimeZone('Asia/Tehran'));
        $jalali = JalaliDate::fromGregorian($original);
        $restored = JalaliDate::toGregorian(...$jalali->parts());

        $this->assertSame($original->format('Y-m-d'), $restored->format('Y-m-d'));
    }
}
