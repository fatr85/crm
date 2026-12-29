import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gregorianToJalali, jalaliToGregorian, jalaliMonthLength, isLeapJalali } from '../src/jalali.js';
import { parseJalaliInput, jalaliInputValue, fmtJalali, fromTehranDateTime, tehranParts } from '../src/time.js';

test('لنگرهای نوروز شناخته‌شده', () => {
  assert.deepEqual(gregorianToJalali(2024, 3, 20), { jy: 1403, jm: 1, jd: 1 });
  assert.deepEqual(gregorianToJalali(2025, 3, 21), { jy: 1404, jm: 1, jd: 1 });
  assert.deepEqual(gregorianToJalali(2026, 3, 21), { jy: 1405, jm: 1, jd: 1 });
  assert.deepEqual(gregorianToJalali(1979, 3, 21), { jy: 1358, jm: 1, jd: 1 });
  assert.deepEqual(jalaliToGregorian(1403, 1, 1), { gy: 2024, gm: 3, gd: 20 });
});

test('سال ۱۴۰۳ کبیسه و ۱۴۰۴ عادی است', () => {
  assert.equal(isLeapJalali(1403), true);
  assert.equal(isLeapJalali(1404), false);
  assert.equal(jalaliMonthLength(1403, 12), 30);
  assert.equal(jalaliMonthLength(1404, 12), 29);
  assert.equal(jalaliMonthLength(1405, 1), 31);
  assert.equal(jalaliMonthLength(1405, 7), 30);
});

test('رفت‌وبرگشت تبدیل در بازه ۲۰۲۰ تا ۲۰۳۰', () => {
  const start = Date.UTC(2020, 0, 1, 12);
  for (let i = 0; i < 4000; i += 37) {
    const d = new Date(start + i * 86400000);
    const j = gregorianToJalali(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
    const g = jalaliToGregorian(j.jy, j.jm, j.jd);
    assert.deepEqual(g, { gy: d.getUTCFullYear(), gm: d.getUTCMonth() + 1, gd: d.getUTCDate() }, `fail at ${d.toISOString()}`);
  }
});

test('پارس ورودی شمسی و قالب‌بندی', () => {
  assert.equal(parseJalaliInput('1405/10/06'), '2026-12-27');
  assert.equal(parseJalaliInput('۱۴۰۵/۱۰/۰۶'), '2026-12-27'); // ارقام فارسی
  assert.equal(parseJalaliInput('نامعتبر'), null);
  assert.equal(jalaliInputValue('2026-12-27'), '1405/10/06');
  assert.match(fmtJalali('2026-12-27T12:00:00Z'), /دی/);
});

test('تبدیل تهران: ظهر تهران در UTC صبح است', () => {
  const d = fromTehranDateTime('2026-12-28', '08:00');
  assert.equal(d.toISOString(), '2026-12-28T04:30:00.000Z');
  const p = tehranParts(d);
  assert.equal(p.hour, 8); assert.equal(p.minute, 0);
});
