'use strict';

/**
 * Jalali (Persian) calendar conversion + clinic timezone helpers.
 *
 * Design notes:
 *  - All datetimes are stored in the database as UTC epoch milliseconds.
 *  - The clinic displays dates in its IANA timezone (default Asia/Tehran) and
 *    in the Jalali calendar. Conversion to/from Jalali happens ONLY at the
 *    display/input boundary.
 *  - g2j (Gregorian -> Jalali) uses the well-known 12053/1461 day arithmetic,
 *    which is monotonic and correct for the modern Persian calendar.
 *  - j2g (Jalali -> Gregorian) inverts g2j by searching the small Gregorian
 *    window around the obvious year estimate. This is O(days-in-3-years) and
 *    is guaranteed consistent with g2j (it reuses the same trusted function).
 *
 * Timezone offset computation uses Intl with full ICU (ships with Node), so
 * DST / historical offset changes for Asia/Tehran are handled correctly.
 */

const G_D_M = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

function isGregLeap(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

/** Gregorian (year,month 1-12,day) -> Jalali {jy,jm,jd} */
function g2j(gy, gm, gd) {
  const gy2 = gm > 2 ? gy + 1 : gy;
  let days =
    355666 +
    365 * gy +
    (Math.floor((gy2 + 3) / 4) - Math.floor((gy2 + 99) / 100) + Math.floor((gy2 + 399) / 400)) +
    gd +
    G_D_M[gm - 1];
  let jy = -1595 + 33 * Math.floor(days / 12053);
  days %= 12053;
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    jy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  const jm = days < 186 ? 1 + Math.floor(days / 31) : 7 + Math.floor((days - 186) / 30);
  const jd = 1 + (days - (jm < 7 ? (jm - 1) * 31 : 186 + (jm - 7) * 30));
  return { jy, jm, jd };
}

/** Day-of-year (1-based) -> month/day for a Gregorian year. */
function doyToMD(gy, doy) {
  const leap = isGregLeap(gy);
  const monthLen = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let acc = 0;
  for (let m = 0; m < 12; m++) {
    if (doy <= acc + monthLen[m]) return [m + 1, doy - acc];
    acc += monthLen[m];
  }
  return [12, 31];
}

/** Jalali (jy,jm,jd) -> Gregorian {gy,gm,gd} */
function j2g(jy, jm, jd) {
  if (jm < 1 || jm > 12 || jd < 1 || jd > 31) {
    throw new Error(`تاریخ شمسی نامعتبر: ${jy}/${jm}/${jd}`);
  }
  const guessGy = jy + 621;
  for (let gy = guessGy - 1; gy <= guessGy + 2; gy++) {
    const daysInYear = isGregLeap(gy) ? 366 : 365;
    for (let n = 1; n <= daysInYear; n++) {
      const [gm, gd] = doyToMD(gy, n);
      const j = g2j(gy, gm, gd);
      if (j.jy === jy && j.jm === jm && j.jd === jd) return { gy, gm, gd };
    }
  }
  throw new Error(`تاریخ شمسی خارج از محدوده پشتیبانی‌شده: ${jy}/${jm}/${jd}`);
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

/** Returns the UTC offset (ms) that, added to a *local wall-clock interpreted
 *  as if it were UTC, yields the true UTC instant. Uses Intl for DST. */
function tzOffsetMs(utcMs, tz) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const parts = dtf.formatToParts(new Date(utcMs));
  const map = {};
  for (const p of parts) if (p.type !== 'literal') map[p.type] = p.value;
  const hour = map.hour === '24' ? '00' : map.hour;
  const asUTC = Date.UTC(+map.year, +map.month - 1, +map.day, +hour, +map.minute, +map.second);
  return asUTC - utcMs;
}

/** Interpret a wall-clock (year,month,day,hour,minute) in tz as a UTC epoch (ms). */
function wallClockToUtc(year, month, day, hour, minute, tz) {
  const asIfUtc = Date.UTC(year, month - 1, day, hour, minute, 0);
  const off = tzOffsetMs(asIfUtc, tz);
  return asIfUtc - off;
}

/** Break a UTC epoch into wall-clock parts for the given tz. */
function utcToParts(utcMs, tz) {
  const off = tzOffsetMs(utcMs, tz);
  const local = new Date(utcMs + off);
  return {
    year: local.getUTCFullYear(),
    month: local.getUTCMonth() + 1,
    day: local.getUTCDate(),
    hour: local.getUTCHours(),
    minute: local.getUTCMinutes(),
    second: local.getUTCSeconds(),
    weekday: local.getUTCDay(), // 0=Sunday
  };
}

/** UTC epoch (ms) -> Jalali parts in the clinic timezone. */
function utcToJalali(utcMs, tz) {
  const p = utcToParts(utcMs, tz);
  const j = g2j(p.year, p.month, p.day);
  return { ...j, hour: p.hour, minute: p.minute, weekday: p.weekday };
}

/**
 * Parse a Jalali date+time (jy,jm,jd, hour, minute) in clinic tz into a UTC
 * epoch (ms). This is the single conversion point for all booking input.
 */
function jalaliToUtc(jy, jm, jd, hour, minute, tz) {
  const g = j2g(jy, jm, jd);
  return wallClockToUtc(g.gy, g.gm, g.gd, hour || 0, minute || 0, tz);
}

/** Human-readable Jalali date, e.g. "1404/10/06". */
function formatJalaliDate(utcMs, tz) {
  const j = utcToJalali(utcMs, tz);
  return `${j.jy}/${pad2(j.jm)}/${pad2(j.jd)}`;
}

/** Human-readable Jalali datetime, e.g. "1404/10/06 14:30". */
function formatJalaliDateTime(utcMs, tz) {
  const j = utcToJalali(utcMs, tz);
  return `${j.jy}/${pad2(j.jm)}/${pad2(j.jd)} ${pad2(j.hour)}:${pad2(j.minute)}`;
}

/** Jalali month names (Persian). */
const JALALI_MONTHS = [
  'فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
  'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند',
];

const WEEKDAYS_FA = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه'];

module.exports = {
  g2j,
  j2g,
  isGregLeap,
  tzOffsetMs,
  wallClockToUtc,
  utcToParts,
  utcToJalali,
  jalaliToUtc,
  formatJalaliDate,
  formatJalaliDateTime,
  JALALI_MONTHS,
  WEEKDAYS_FA,
};
