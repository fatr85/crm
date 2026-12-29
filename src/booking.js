// موتور رزرو: تراکنش + قفل، بررسی شیفت/تعطیلی/استراحت/سقف رزرو، انتقال وضعیت، سری واکسن.
import { tehranParts, tehranDateStr, fromTehranDateTime, weekStartTehran, addDays } from './time.js';
import { jalaliToGregorian, gregorianToJalali } from './jalali.js';
import { audit, notify } from './audit.js';
import { emitEvent } from './automation.js';
import { isCapabilityEnabled } from './capabilities.js';

export class BookingError extends Error {
  constructor(message, code = 422) { super(message); this.code = code; this.statusCode = code; }
}

export function getDoctorProfile(db, doctorId) {
  return db.prepare('SELECT * FROM doctor_profiles WHERE user_id=?').get(doctorId);
}
export function doctorDurationBreak(db, doctorId, settings) {
  const p = getDoctorProfile(db, doctorId);
  return {
    duration: p?.visit_duration_min ?? Number(settings.default_visit_duration_min || 30),
    breakMin: p?.break_min ?? Number(settings.default_break_min || 5),
  };
}

export function isHoliday(db, doctorId, gregDateStr) {
  return !!db.prepare('SELECT 1 FROM holidays WHERE date=? AND (doctor_id IS NULL OR doctor_id=?) LIMIT 1').get(gregDateStr, doctorId);
}

export function getSchedules(db, doctorId) {
  return db.prepare('SELECT * FROM doctor_schedules WHERE doctor_id=? AND is_active=1 ORDER BY weekday,start_time').all(doctorId);
}

function toMin(t) { const [h, m] = t.split(':').map(Number); return h * 60 + m; }
function startsMin(startsAt, dateStr) {
  const d = new Date(startsAt); const p = tehranParts(d); return p.hour * 60 + p.minute;
}

// اسلات‌های آزاد پزشک در یک تاریخ میلادی (رشته تهران) — با لحاظ استراحت و تعطیلی
export function freeSlots(db, doctorId, gregDateStr, settings, { durationMin = null } = {}) {
  if (!isCapabilityEnabled(db, 'appointments')) return [];
  if (isHoliday(db, doctorId, gregDateStr)) return [];
  const dayDate = new Date(Date.UTC(...gregDateStr.split('-').map(Number).map((v, i) => i === 1 ? v - 1 : v), 12));
  const weekday = dayDate.getUTCDay();
  const schedules = getSchedules(db, doctorId).filter(s => s.weekday === weekday);
  if (!schedules.length) return [];
  const { duration, breakMin } = doctorDurationBreak(db, doctorId, settings);
  const dur = durationMin ?? duration;
  const now = new Date();
  const existing = db.prepare(`SELECT starts_at, ends_at FROM appointments WHERE doctor_id=? AND deleted_at IS NULL AND status IN ('pending','confirmed')`).all(doctorId);
  const slots = [];
  for (const sch of schedules) {
    const startM = toMin(sch.start_time), endM = toMin(sch.end_time);
    for (let m = startM; m + dur <= endM; m += dur + breakMin) {
      const hh = String(Math.floor(m / 60)).padStart(2, '0'), mm = String(m % 60).padStart(2, '0');
      const startsAt = fromTehranDateTime(gregDateStr, `${hh}:${mm}`);
      if (startsAt <= now) continue;
      const endsAt = new Date(startsAt.getTime() + dur * 60000);
      const clash = existing.some(a => {
        const aS = new Date(a.starts_at).getTime(), aE = new Date(a.ends_at).getTime();
        return aS < endsAt.getTime() + breakMin * 60000 && aE + breakMin * 60000 > startsAt.getTime();
      });
      if (!clash) slots.push({ startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), time: `${hh}:${mm}` });
    }
  }
  return slots;
}

export function effectiveLimits(db, customerId, settings) {
  const row = db.prepare('SELECT * FROM booking_limits WHERE user_id=?').get(customerId);
  return {
    daily: row?.daily_limit ?? Number(settings.daily_booking_limit || 2),
    weekly: row?.weekly_limit ?? Number(settings.weekly_booking_limit || 5),
  };
}

export function countCustomerBookings(db, customerId, gregDateStr) {
  const weekStart = weekStartTehran(gregDateStr);
  const weekEnd = addDays(weekStart, 6);
  const rows = db.prepare(`SELECT starts_at FROM appointments WHERE customer_id=? AND deleted_at IS NULL AND status IN ('pending','confirmed','done')`).all(customerId);
  let daily = 0, weekly = 0;
  for (const r of rows) {
    const d = tehranDateStr(new Date(r.starts_at));
    if (d === gregDateStr) daily++;
    if (d >= weekStart && d <= weekEnd) weekly++;
  }
  return { daily, weekly };
}

const TRANSITIONS = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['done', 'cancelled', 'no_show'],
  done: [], cancelled: [], no_show: [],
};

export function canTransition(from, to) { return (TRANSITIONS[from] || []).includes(to); }

// ایجاد نوبت با تراکنش فوری (BEGIN IMMEDIATE) و قفل ضمنی نوشتن SQLite + تریگر DB.
// opts: {actor, doctorId, customerId, animalId, startsAtISO, reason, seriesId, vaccineTypeId, bypassLimits}
export function createAppointment(db, settings, opts) {
  if (!isCapabilityEnabled(db, 'appointments')) throw new BookingError('ماژول نوبت‌دهی غیرفعال است', 403);
  if (opts.actor?.role === 'customer' && !isCapabilityEnabled(db, 'online_booking')) throw new BookingError('رزرو آنلاین مشتری غیرفعال است', 403);
  const { actor, doctorId, customerId, animalId, reason = '', seriesId = null, vaccineTypeId = null, bypassLimits = false, ip = '' } = opts;
  const startsAt = new Date(opts.startsAtISO);
  if (isNaN(startsAt)) throw new BookingError('زمان شروع نوبت نامعتبر است');
  const { duration, breakMin } = doctorDurationBreak(db, doctorId, settings);
  const endsAt = new Date(startsAt.getTime() + duration * 60000);
  const gregDate = tehranDateStr(startsAt);
  const p = tehranParts(startsAt);
  const timeStr = `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;

  db.exec('BEGIN IMMEDIATE');
  try {
    // قفل ضمنی: خواندن ردیف پزشک داخل تراکنش نوشتن
    const doc = db.prepare("SELECT id FROM users WHERE id=? AND role='doctor' AND is_active=1 AND deleted_at IS NULL").get(doctorId);
    if (!doc) throw new BookingError('پزشک یافت نشد یا فعال نیست', 404);
    const animal = db.prepare('SELECT * FROM animals WHERE id=? AND deleted_at IS NULL').get(animalId);
    if (!animal) throw new BookingError('حیوان یافت نشد', 404);
    if (animal.customer_id !== customerId) throw new BookingError('حیوان متعلق به این مشتری نیست');

    if (startsAt <= new Date()) throw new BookingError('زمان نوبت باید در آینده باشد');
    if (isHoliday(db, doctorId, gregDate)) throw new BookingError('این روز تعطیل است و نوبت پذیرفته نمی‌شود');

    const schedules = getSchedules(db, doctorId).filter(s => s.weekday === p.weekday);
    const startM = p.hour * 60 + p.minute;
    const inside = schedules.some(s => startM >= toMin(s.start_time) && startM + duration <= toMin(s.end_time));
    if (!inside) throw new BookingError('زمان انتخاب‌شده خارج از ساعات کاری پزشک است');

    // تداخل با لحاظ استراحت
    const clash = db.prepare(`SELECT id FROM appointments WHERE doctor_id=? AND deleted_at IS NULL AND status IN ('pending','confirmed')
      AND starts_at < ? AND ends_at > ? LIMIT 1`)
      .get(doctorId, new Date(endsAt.getTime() + breakMin * 60000).toISOString(), new Date(startsAt.getTime() - breakMin * 60000).toISOString());
    // بررسی دقیق با بافر استراحت:
    const rows = db.prepare(`SELECT starts_at, ends_at FROM appointments WHERE doctor_id=? AND deleted_at IS NULL AND status IN ('pending','confirmed')`).all(doctorId);
    const clash2 = rows.some(a => new Date(a.starts_at).getTime() < endsAt.getTime() + breakMin * 60000 && new Date(a.ends_at).getTime() + breakMin * 60000 > startsAt.getTime());
    if (clash2) throw new BookingError('این بازه با نوبت دیگری تداخل دارد');

    if (!bypassLimits && actor?.role === 'customer') {
      const lim = effectiveLimits(db, customerId, settings);
      const cnt = countCustomerBookings(db, customerId, gregDate);
      if (cnt.daily >= lim.daily) throw new BookingError(`سقف رزرو روزانه (${lim.daily}) برای شما تکمیل شده است`);
      if (cnt.weekly >= lim.weekly) throw new BookingError(`سقف رزرو هفتگی (${lim.weekly}) برای شما تکمیل شده است`);
    }

    const info = db.prepare(`INSERT INTO appointments(doctor_id,customer_id,animal_id,booked_by,series_id,vaccine_type_id,reason,starts_at,ends_at,status,created_by)
      VALUES(?,?,?,?,?,?,?,?,?,'pending',?)`)
      .run(doctorId, customerId, animalId, actor.id, seriesId, vaccineTypeId, reason, startsAt.toISOString(), endsAt.toISOString(), actor.id);
    const id = Number(info.lastInsertRowid);
    db.exec('COMMIT');
    audit(db, { actor, action: 'appointment.create', entityType: 'appointment', entityId: id, after: { doctorId, customerId, animalId, startsAt: startsAt.toISOString(), seriesId }, importance: 'medium' });
    notify(db, doctorId, 'نوبت جدید', `نوبت جدید برای حیوان «${animal.name}» در انتظار تأیید ثبت شد`);
    if (customerId !== actor.id) notify(db, customerId, 'نوبت شما ثبت شد', 'نوبت شما ثبت و در انتظار تأیید پزشک است');
    // اجرای ورک‌فلوهای رویداد «ثبت نوبت» (بدون انتظار؛ نباید جریان اصلی را ببندد)
    emitEvent(db, 'appointment.booked', { appointmentId: id }, { actor, ip }).catch(() => {});
    return db.prepare('SELECT * FROM appointments WHERE id=?').get(id);
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch {}
    if (e instanceof BookingError) throw e;
    if (String(e.message || '').includes('تداخل')) throw new BookingError('این بازه با نوبت دیگری تداخل دارد (قید پایگاه‌داده)');
    throw e;
  }
}

export function transitionAppointment(db, settings, { actor, appointmentId, to, reason = '', ip = '', internal = false }) {
  if (!isCapabilityEnabled(db, 'appointments')) throw new BookingError('ماژول نوبت‌دهی غیرفعال است', 403);
  const appt = db.prepare('SELECT * FROM appointments WHERE id=? AND deleted_at IS NULL').get(appointmentId);
  if (!appt) throw new BookingError('نوبت یافت نشد', 404);
  if (!canTransition(appt.status, to)) throw new BookingError(`انتقال وضعیت از «${appt.status}» به «${to}» مجاز نیست`);
  if (internal) {
    const before = { status: appt.status };
    const sets = ['status=?'], vals = [to];
    const at = new Date().toISOString();
    if (to === 'confirmed') { sets.push('confirmed_by=?', 'confirmed_at=?'); vals.push(actor?.id ?? null, at); }
    if (to === 'cancelled') { sets.push('cancelled_by=?', 'cancelled_at=?', 'cancel_reason=?'); vals.push(actor?.id ?? null, at, reason || ''); }
    vals.push(appt.id);
    db.prepare(`UPDATE appointments SET ${sets.join(',')} WHERE id=?`).run(...vals);
    const afterRow = db.prepare('SELECT * FROM appointments WHERE id=?').get(appt.id);
    audit(db, { actor, action: `appointment.${to}`, entityType: 'appointment', entityId: appt.id, before, after: { status: to, reason, internal: true }, ip, importance: 'medium' });
    const statusFa = { confirmed: 'تأیید شد', cancelled: 'لغو شد', done: 'انجام شد', no_show: 'عدم حضور ثبت شد' }[to];
    if (appt.customer_id !== actor?.id) notify(db, appt.customer_id, 'وضعیت نوبت به‌روز شد', `نوبت شما ${statusFa}`);
    emitEvent(db, `appointment.${to}`, { appointmentId: appt.id }, { actor, ip }).catch(() => {});
    return afterRow;
  }

  // قواعد بازیگر
  const isStaff = ['admin', 'doctor', 'receptionist'].includes(actor.role);
  if (to === 'confirmed') {
    if (!(actor.role === 'admin' || (actor.role === 'doctor' && appt.doctor_id === actor.id) || actor.role === 'receptionist'))
      throw new BookingError('شما مجاز به تأیید این نوبت نیستید', 403);
  } else if (to === 'done' || to === 'no_show') {
    if (!(actor.role === 'admin' || (actor.role === 'doctor' && appt.doctor_id === actor.id)))
      throw new BookingError('شما مجاز به این تغییر وضعیت نیستید', 403);
  } else if (to === 'cancelled') {
    if (actor.role === 'customer') {
      if (appt.customer_id !== actor.id) throw new BookingError('این نوبت متعلق به شما نیست', 403);
      const deadlineH = Number(settings.cancel_deadline_hours || 2);
      if (new Date(appt.starts_at).getTime() - Date.now() < deadlineH * 3600 * 1000)
        throw new BookingError(`مهلت لغو توسط مشتری ${deadlineH} ساعت پیش از نوبت است`);
    } else if (actor.role === 'doctor') {
      if (appt.doctor_id !== actor.id) throw new BookingError('این نوبت مربوط به شما نیست', 403);
    } else if (!isStaff) throw new BookingError('مجاز نیستید', 403);
  }

  const before = { status: appt.status };
  const sets = ['status=?'], vals = [to];
  if (to === 'confirmed') { sets.push('confirmed_by=?', 'confirmed_at=?'); vals.push(actor.id, new Date().toISOString()); }
  if (to === 'cancelled') { sets.push('cancelled_by=?', 'cancelled_at=?', 'cancel_reason=?'); vals.push(actor.id, new Date().toISOString(), reason || ''); }
  vals.push(appt.id);
  db.prepare(`UPDATE appointments SET ${sets.join(',')} WHERE id=?`).run(...vals);
  const afterRow = db.prepare('SELECT * FROM appointments WHERE id=?').get(appt.id);
  audit(db, { actor, action: `appointment.${to}`, entityType: 'appointment', entityId: appt.id, before, after: { status: to, reason }, ip, importance: 'medium' });
  const statusFa = { confirmed: 'تأیید شد', cancelled: 'لغو شد', done: 'انجام شد', no_show: 'عدم حضور ثبت شد' }[to];
  if (appt.customer_id !== actor.id) notify(db, appt.customer_id, 'وضعیت نوبت به‌روز شد', `نوبت شما ${statusFa}`);
  if (appt.doctor_id !== actor.id && actor.role === 'customer') notify(db, appt.doctor_id, 'وضعیت نوبت به‌روز شد', `نوبت ${statusFa}`);
  // اجرای ورک‌فلوهای رویداد تغییر وضعیت نوبت
  emitEvent(db, `appointment.${to}`, { appointmentId: appt.id }, { actor, ip }).catch(() => {});
  return afterRow;
}

// سری واکسن: تولید رخدادها (پیش‌فرض ۶ رخداد) با رد کردن تداخل/تعطیلی به‌عنوان استثنا
export function createVaccineSeries(db, settings, { actor, doctorId, customerId, animalId, vaccineTypeId, intervalType, intervalDays, firstStartsAtISO, count = 6, reason = '', ip = '' }) {
  if (!isCapabilityEnabled(db, 'vaccine_series')) throw new BookingError('ماژول سری واکسن غیرفعال است', 403);
  if (!isCapabilityEnabled(db, 'appointments')) throw new BookingError('ماژول نوبت‌دهی غیرفعال است', 403);
  if (actor?.role === 'customer' && !isCapabilityEnabled(db, 'online_booking')) throw new BookingError('رزرو آنلاین مشتری غیرفعال است', 403);
  const first = new Date(firstStartsAtISO);
  if (isNaN(first)) throw new BookingError('زمان اولین نوبت سری نامعتبر است');
  const seriesInfo = db.prepare(`INSERT INTO appointment_series(animal_id,doctor_id,customer_id,vaccine_type_id,interval_type,interval_days,created_by)
    VALUES(?,?,?,?,?,?,?)`).run(animalId, doctorId, customerId, vaccineTypeId || null, intervalType, intervalDays || null, actor.id);
  const seriesId = Number(seriesInfo.lastInsertRowid);
  const created = [], skipped = [];
  const p0 = tehranParts(first);
  const timeStr = `${String(p0.hour).padStart(2, '0')}:${String(p0.minute).padStart(2, '0')}`;
  let curGregDate = tehranDateStr(first);
  for (let i = 0; i < count; i++) {
    if (i > 0) {
      if (intervalType === 'monthly') {
        // یک ماه شمسی جلو (از روی تاریخ میلادی تهران)
        const [gy, gm, gd] = curGregDate.split('-').map(Number);
        const j = gregorianToJalali(gy, gm, gd);
        const total = j.jy * 12 + (j.jm - 1) + 1;
        const ny = Math.floor(total / 12), nm = (total % 12) + 1;
        const g = jalaliToGregorian(ny, nm, Math.min(j.jd, 28));
        curGregDate = `${g.gy}-${String(g.gm).padStart(2, '0')}-${String(g.gd).padStart(2, '0')}`;
      } else if (intervalType === 'yearly') {
        const [gy, gm, gd] = curGregDate.split('-').map(Number);
        const j = gregorianToJalali(gy, gm, gd);
        const g = jalaliToGregorian(j.jy + 1, j.jm, Math.min(j.jd, 28));
        curGregDate = `${g.gy}-${String(g.gm).padStart(2, '0')}-${String(g.gd).padStart(2, '0')}`;
      } else {
        curGregDate = addDays(curGregDate, Number(intervalDays || 30));
      }
    }
    const slotAt = fromTehranDateTime(curGregDate, timeStr);
    try {
      const appt = createAppointment(db, settings, { actor, doctorId, customerId, animalId, startsAtISO: slotAt.toISOString(), reason: reason || 'واکسن دوره‌ای', seriesId, vaccineTypeId, bypassLimits: true, ip });
      created.push(appt);
    } catch (e) {
      skipped.push({ date: curGregDate, message: e.message });
    }
  }
  audit(db, { actor, action: 'series.create', entityType: 'appointment_series', entityId: seriesId, after: { intervalType, count: created.length, skipped: skipped.length }, importance: 'medium' });
  return { seriesId, created, skipped };
}

export function cancelSeries(db, settings, { actor, seriesId, ip = '' }) {
  if (!isCapabilityEnabled(db, 'vaccine_series')) throw new BookingError('ماژول سری واکسن غیرفعال است', 403);
  if (!isCapabilityEnabled(db, 'appointments')) throw new BookingError('ماژول نوبت‌دهی غیرفعال است', 403);
  const series = db.prepare('SELECT * FROM appointment_series WHERE id=?').get(seriesId);
  if (!series) throw new BookingError('سری یافت نشد', 404);
  db.prepare("UPDATE appointment_series SET status='cancelled' WHERE id=?").run(seriesId);
  const future = db.prepare(`SELECT id FROM appointments WHERE series_id=? AND status IN ('pending','confirmed') AND starts_at > ?`)
    .all(seriesId, new Date().toISOString());
  let n = 0;
  for (const f of future) {
    try { transitionAppointment(db, settings, { actor, appointmentId: f.id, to: 'cancelled', reason: 'لغو کل سری واکسن', ip, internal: true }); n++; }
    catch { /* رد شونده‌ها (مثلاً گذشته) نادیده */ }
  }
  audit(db, { actor, action: 'series.cancel', entityType: 'appointment_series', entityId: seriesId, after: { cancelledCount: n }, ip, importance: 'medium' });
  return n;
}
