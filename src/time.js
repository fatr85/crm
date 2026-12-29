// کمک‌های زمان: ذخیره UTC میلادی، نمایش شمسی با منطقه زمانی کلینیک (Asia/Tehran).
import { gregorianToJalali, jalaliToGregorian, JALALI_MONTH_NAMES } from './jalali.js';

export const CLINIC_TZ = 'Asia/Tehran';
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
export const toFa = (s) => String(s ?? '').replace(/[0-9]/g, d => FA_DIGITS[Number(d)]);
export const toEn = (s) => String(s ?? '').replace(/[۰-۹]/g, d => String(FA_DIGITS.indexOf(d))).replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

export function tehranParts(date = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: CLINIC_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', weekday: 'short' });
  const parts = {};
  for (const p of fmt.formatToParts(date)) parts[p.type] = p.value;
  const weekdayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    gy: Number(parts.year), gm: Number(parts.month), gd: Number(parts.day),
    hour: Number(parts.hour), minute: Number(parts.minute), second: Number(parts.second),
    weekday: weekdayMap[parts.weekday] ?? new Date(date).getDay(),
  };
}

export function tehranDateStr(date = new Date()) {
  const p = tehranParts(date);
  return `${p.gy}-${String(p.gm).padStart(2, '0')}-${String(p.gd).padStart(2, '0')}`;
}

// ساخت Date (UTC) از تاریخ تهران + ساعت "HH:MM"
export function fromTehranDateTime(dateStr, timeStr) {
  const [gy, gm, gd] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  // تهران: UTC+3:30 (به‌جز دوره‌های قدیمی DST که در بازه کاربردی جدید ثابت است؛ برای دقت از Intl offset استفاده می‌شود)
  // محاسبه آفست واقعی تهران در آن لحظه:
  const guess = Date.UTC(gy, gm - 1, gd, hh, mm); // به‌عنوان UTC فرضی
  const offsetMin = tehranOffsetMinutes(new Date(guess));
  return new Date(guess - offsetMin * 60000);
}
function tehranOffsetMinutes(date) {
  const p = tehranParts(date);
  const asUtc = Date.UTC(p.gy, p.gm - 1, p.gd, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000);
}

export function jalaliOf(date) {
  const p = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? (() => { const [gy, gm, gd] = date.split('-').map(Number); return { gy, gm, gd }; })()
    : tehranParts(date instanceof Date ? date : new Date(date));
  return gregorianToJalali(p.gy, p.gm, p.gd);
}

let digitsMode = 'fa'; // از تنظیمات در لایه اپ ست می‌شود
export function setDigitsMode(m) { digitsMode = m === 'en' ? 'en' : 'fa'; }
export function digits(s) { return digitsMode === 'en' ? toEn(s) : toFa(s); }

export function fmtJalali(date, { withTime = false } = {}) {
  const d = date instanceof Date ? date : new Date(date);
  const j = jalaliOf(d);
  let s = `${digits(j.jd)} ${JALALI_MONTH_NAMES[j.jm - 1]} ${digits(j.jy)}`;
  if (withTime) {
    const p = tehranParts(d);
    s += `، ساعت ${digits(String(p.hour).padStart(2, '0') + ':' + String(p.minute).padStart(2, '0'))}`;
  }
  return s;
}

export function fmtJalaliParts(jy, jm, jd) {
  return `${digits(jd)} ${JALALI_MONTH_NAMES[jm - 1]} ${digits(jy)}`;
}

export function parseJalaliInput(s) {
  // ورودی کاربر: "1405/10/06" یا "1405-10-06" یا با ارقام فارسی
  if (!s) return null;
  const m = String(toEn(s)).trim().match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (!m) return null;
  try {
    const g = jalaliToGregorian(Number(m[1]), Number(m[2]), Number(m[3]));
    return `${g.gy}-${String(g.gm).padStart(2, '0')}-${String(g.gd).padStart(2, '0')}`;
  } catch { return null; }
}

export function jalaliInputValue(gregDateStr) {
  if (!gregDateStr) return '';
  const j = jalaliOf(gregDateStr);
  return `${toEn(j.jy)}/${String(j.jm).padStart(2, '0')}/${String(j.jd).padStart(2, '0')}`;
}

// ابتدای هفته ایرانی (شنبه) برای یک تاریخ میلادی تهران به‌صورت رشته YYYY-MM-DD
export function weekStartTehran(dateStr) {
  const [gy, gm, gd] = dateStr.split('-').map(Number);
  const d = new Date(Date.UTC(gy, gm - 1, gd, 12));
  const wd = d.getUTCDay(); // 0=یکشنبه ... 6=شنبه (UTC ظهر، تهران همان روز)
  const diffToSaturday = (wd + 1) % 7; // شنبه=6 -> 0
  const start = new Date(d.getTime() - diffToSaturday * 86400000);
  return `${start.getUTCFullYear()}-${String(start.getUTCMonth() + 1).padStart(2, '0')}-${String(start.getUTCDate()).padStart(2, '0')}`;
}
export function addDays(dateStr, days) {
  const [gy, gm, gd] = dateStr.split('-').map(Number);
  const d = new Date(Date.UTC(gy, gm - 1, gd, 12) + days * 86400000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}
export const WEEKDAY_NAMES_FA = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه'];
export function fmtGregorianDateOnly(isoDate) {
  // isoDate رشته YYYY-MM-DD میلادی (ذخیره تولد و...) -> نمایش شمسی
  if (!isoDate) return '—';
  return fmtJalali(isoDate + 'T12:00:00Z');
}
