<?php

namespace App\Support;

use App\Support\Jalali\CalendarUtils;
use DateTimeImmutable;
use DateTimeInterface;
use DateTimeZone;
use InvalidArgumentException;

/**
 * Boundary between Gregorian database values and Jalali presentation values.
 * The calendar calculations are vendored from moree-dev/jalali v3.5.0 (MIT).
 */
final class JalaliDate
{
    private function __construct(
        private readonly int $year,
        private readonly int $month,
        private readonly int $day,
    ) {
    }

    public static function fromGregorian(DateTimeInterface $date): self
    {
        [$year, $month, $day] = CalendarUtils::toJalali(
            (int) $date->format('Y'),
            (int) $date->format('m'),
            (int) $date->format('d'),
        );

        return new self($year, $month, $day);
    }

    public static function toGregorian(int $year, int $month, int $day): DateTimeImmutable
    {
        if (! CalendarUtils::isValidateJalaliDate($year, $month, $day)) {
            throw new InvalidArgumentException('تاریخ شمسی معتبر نیست.');
        }

        [$gregorianYear, $gregorianMonth, $gregorianDay] = CalendarUtils::toGregorian($year, $month, $day);

        return new DateTimeImmutable(
            sprintf('%04d-%02d-%02d 00:00:00', $gregorianYear, $gregorianMonth, $gregorianDay),
            new DateTimeZone('Asia/Tehran'),
        );
    }

    public static function parse(string $value): DateTimeImmutable
    {
        $value = trim($value);
        if (preg_match('/^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})$/', $value, $matches)) {
            return self::toGregorian((int) $matches[1], (int) $matches[2], (int) $matches[3]);
        }

        try {
            return new DateTimeImmutable($value, new DateTimeZone('Asia/Tehran'));
        } catch (\Exception $exception) {
            throw new InvalidArgumentException('فرمت تاریخ معتبر نیست.', 0, $exception);
        }
    }

    /** @return array{0:int, 1:int, 2:int} */
    public function parts(): array
    {
        return [$this->year, $this->month, $this->day];
    }

    public function format(string $format = 'Y/m/d'): string
    {
        return strtr($format, [
            'Y' => sprintf('%04d', $this->year),
            'm' => sprintf('%02d', $this->month),
            'd' => sprintf('%02d', $this->day),
        ]);
    }

    public static function formatDate(?DateTimeInterface $date, string $format = 'Y/m/d'): string
    {
        return $date ? self::fromGregorian($date)->format($format) : '—';
    }

    public static function toPersianDigits(string $value): string
    {
        return strtr($value, [
            '0' => '۰', '1' => '۱', '2' => '۲', '3' => '۳', '4' => '۴',
            '5' => '۵', '6' => '۶', '7' => '۷', '8' => '۸', '9' => '۹',
        ]);
    }
}
