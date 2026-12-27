// تبدیل میلادی <-> شمسی.
// مبنا: تقویم فارسی ICU کتابخانه استاندارد Node (Intl, en-u-ca-persian) که برای
// بازه امروز با تقویم رسمی ایران (نجومی) منطبق است و با تست‌های لنگر (Nowruz)
// در test/jalali.test.js راستی‌آزمایی می‌شود. اگر ICU فارسی در دسترس نباشد،
// یک تقریب چرخه ۳۳ ساله به‌عنوان جایگزین به کار می‌رود (در ISSUES ثبت شده).
const persianFmt = (() => {
  try {
    const f = new Intl.DateTimeFormat('en-u-ca-persian', { year: 'numeric', month: 'numeric', day: 'numeric' });
    const parts = f.formatToParts(new Date(Date.UTC(2024, 2, 20)));
    const y = Number(parts.find(p => p.type === 'year').value.replace(/[^0-9]/g, ''));
    if (y !== 1403) return null;
    return f;
  } catch { return null; }
})();

function gregorianToJalaliViaIntl(dateUtc) {
  const parts = persianFmt.formatToParts(dateUtc);
  const get = t => Number(parts.find(p => p.type === t).value.replace(/[^0-9]/g, ''));
  return { jy: get('year'), jm: get('month'), jd: get('day') };
}

// جایگزین تقریبی (چرخه ۳۳ساله) — فقط وقتی ICU فارسی نیست.
function gregorianToJalaliApprox(gy, gm, gd) {
  const gDaysInMonth = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const jDaysInMonth = [31, 31, 31, 31, 31, 31, 30, 30, 30, 30, 30, 29];
  let jy = gy - 621;
  let day = gd - 1;
  // روزهای گذشته در سال جاری میلادی تا (gm,gd)
  for (let i = 0; i < gm - 1; i++) day += gDaysInMonth[i] + (i === 1 && ((gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0) ? 1 : 0);
  // روز ژانویه ۱ میلادی به روز ۱ فروردین همان jy میلادی: از ۲۱/۲۰ مارس سال قبل شروع می‌کنیم.
  // لنگر شناخته‌شده: 2024-03-20 = 1403-01-01 (و 2025-03-21=1404-01-01)
  const anchor = Date.UTC(2024, 2, 20);
  const cur = Date.UTC(gy, gm - 1, gd);
  let diff = Math.floor((cur - anchor) / 86400000);
  const isLeapJ = y => { const r = ((y + 12) % 33 + 33) % 33; return [1, 5, 9, 13, 17, 22, 26, 30].includes(r); };
  let y = 1403;
  while (diff < 0) { y--; diff += isLeapJ(y) ? 366 : 365; }
  while (true) { const len = isLeapJ(y) ? 366 : 365; if (diff < len) break; diff -= len; y++; }
  let jm = 1;
  while (true) {
    let len = jDaysInMonth[jm - 1] + (jm === 12 && isLeapJ(y) ? 1 : 0);
    if (diff < len) break;
    diff -= len; jm++;
  }
  return { jy: y, jm, jd: diff + 1 };
}

export function gregorianToJalali(gy, gm, gd) {
  const d = new Date(Date.UTC(gy, gm - 1, gd, 12));
  if (persianFmt) return gregorianToJalaliViaIntl(d);
  return gregorianToJalaliApprox(gy, gm, gd);
}

export function jalaliToGregorian(jy, jm, jd) {
  // تخمین + جستجوی خطی حداکثر چندصد روز (برای تولید تقویم با کش ماه‌ها کافی است)
  let gy = jy + 621;
  let lo = Date.UTC(gy, 2, 1); // اول مارس
  let cur = gregorianToJalali(new Date(lo).getUTCFullYear(), new Date(lo).getUTCMonth() + 1, new Date(lo).getUTCDate());
  const cmp = (a) => (a.jy - jy) || (a.jm - jm) || (a.jd - jd);
  let c = cmp(cur);
  let t = lo;
  while (c < 0) { t += 86400000; const d = new Date(t); c = cmp(gregorianToJalali(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())); }
  while (true) {
    const d = new Date(t);
    const j = gregorianToJalali(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
    if (j.jy === jy && j.jm === jm && j.jd === jd) return { gy: d.getUTCFullYear(), gm: d.getUTCMonth() + 1, gd: d.getUTCDate() };
    if (cmp(j) > 0) break; // نباید رخ دهد
    t += 86400000;
  }
  throw new Error(`تاریخ شمسی نامعتبر: ${jy}/${jm}/${jd}`);
}

const monthStartCache = new Map();
export function jalaliMonthStart(jy, jm) {
  const k = `${jy}-${jm}`;
  if (!monthStartCache.has(k)) {
    const { gy, gm, gd } = jalaliToGregorian(jy, jm, 1);
    monthStartCache.set(k, { gy, gm, gd });
  }
  return monthStartCache.get(k);
}

export function jalaliMonthLength(jy, jm) {
  const a = jalaliMonthStart(jy, jm);
  const next = jm === 12 ? jalaliMonthStart(jy + 1, 1) : jalaliMonthStart(jy, jm + 1);
  return Math.round((Date.UTC(next.gy, next.gm - 1, next.gd) - Date.UTC(a.gy, a.gm - 1, a.gd)) / 86400000);
}

export function isLeapJalali(jy) {
  return jalaliMonthLength(jy, 12) === 30;
}

export function addMonthsJalali(jy, jm, jd, months) {
  const total = (jy * 12 + (jm - 1)) + months;
  const ny = Math.floor(total / 12), nm = (total % 12) + 1;
  const len = jalaliMonthLength(ny, nm);
  return { jy: ny, jm: nm, jd: Math.min(jd, len) };
}

export const JALALI_MONTH_NAMES = ['فروردین','اردیبهشت','خرداد','تیر','مرداد','شهریور','مهر','آبان','آذر','دی','بهمن','اسفند'];
