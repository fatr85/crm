import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { boot, Client, userByEmail } from './helpers.js';
import * as B from '../src/booking.js';
import { getSettings } from '../src/db.js';
import { fromTehranDateTime, addDays, tehranDateStr } from '../src/time.js';
import { hashPassword } from '../src/security.js';

let ctx, s, doctor, customer, animalId, animal2Id;
function slotAt(daysAhead, hhmm) {
  const d = addDays(tehranDateStr(new Date()), daysAhead);
  return { date: d, at: fromTehranDateTime(d, hhmm).toISOString() };
}
before(async () => {
  ctx = await boot({ seed: true });
  const { db } = ctx;
  s = getSettings(db);
  doctor = userByEmail(db, 'doctor@clinic.local');
  customer = userByEmail(db, 'customer@clinic.local');
  animalId = db.prepare("SELECT id FROM animals WHERE name='رکس'").get().id;
  animal2Id = db.prepare("SELECT id FROM animals WHERE name='میشا'").get().id;
  // شیفت همه‌روزه ۰۸ تا ۲۰ برای پزشک اول در محیط تست
  db.prepare('DELETE FROM doctor_schedules WHERE doctor_id=?').run(doctor.id);
  for (let wd = 0; wd <= 6; wd++) db.prepare("INSERT INTO doctor_schedules(doctor_id,weekday,start_time,end_time) VALUES(?,?, '08:00','20:00')").run(doctor.id, wd);
  // پزشک: ویزیت ۳۰ + استراحت ۵
  db.prepare('UPDATE doctor_profiles SET visit_duration_min=30, break_min=5 WHERE user_id=?').run(doctor.id);
  // سقف شخصی مشتری تست: روزانه ۲ (برای تست روزانه) و هفتگی ۵۰ تا نوبت‌های نمونه/تست‌ها مزاحم نشوند؛ سقف هفتگی با مشتری جدا تست می‌شود
  db.prepare('INSERT INTO booking_limits(user_id,daily_limit,weekly_limit) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET daily_limit=2, weekly_limit=50').run(customer.id, 2, 50);
});
after(async () => { await ctx.close(); });

test('رزرو موفق و ثبت در دیتابیس با وضعیت در انتظار', () => {
  const { at } = slotAt(1, '10:00');
  const a = B.createAppointment(ctx.db, s, { actor: customer, doctorId: doctor.id, customerId: customer.id, animalId, startsAtISO: at, reason: 'تست' });
  assert.equal(a.status, 'pending');
  assert.equal(new Date(a.ends_at) - new Date(a.starts_at), 30 * 60000);
});

test('جلوگیری از هم‌پوشانی: شروع ۱۰:۱۵ (داخل استراحت) رد می‌شود', () => {
  const { date } = slotAt(2, '10:00');
  B.createAppointment(ctx.db, s, { actor: customer, doctorId: doctor.id, customerId: customer.id, animalId, startsAtISO: fromTehranDateTime(date, '10:00').toISOString() });
  assert.throws(() => B.createAppointment(ctx.db, s, { actor: customer, doctorId: doctor.id, customerId: customer.id, animalId, startsAtISO: fromTehranDateTime(date, '10:15').toISOString() }), /تداخل/);
  assert.throws(() => B.createAppointment(ctx.db, s, { actor: customer, doctorId: doctor.id, customerId: customer.id, animalId, startsAtISO: fromTehranDateTime(date, '10:30').toISOString() }), /تداخل/, 'دقیقاً پایان+استراحت هم باید تداخل باشد (10:30 شروع و قبلی تا 10:30+5 اشغال)');
  // ۱۰:۳۵ آزاد است (۳۰ دقیقه + ۵ استراحت تمام شده) — ولی سقف روزانه مشتری ۲ است؛ با bypassLimits بازیگر پزشک چک می‌شود
  const ok = B.createAppointment(ctx.db, s, { actor: { ...doctor }, doctorId: doctor.id, customerId: customer.id, animalId, startsAtISO: fromTehranDateTime(date, '10:35').toISOString(), bypassLimits: true });
  assert.ok(ok.id);
});

test('خارج از شیفت و روز تعطیل رد می‌شود', () => {
  const { date } = slotAt(3, '07:00');
  assert.throws(() => B.createAppointment(ctx.db, s, { actor: customer, doctorId: doctor.id, customerId: customer.id, animalId, startsAtISO: fromTehranDateTime(date, '07:00').toISOString() }), /شیفت|ساعات کاری/);
  assert.throws(() => B.createAppointment(ctx.db, s, { actor: customer, doctorId: doctor.id, customerId: customer.id, animalId, startsAtISO: fromTehranDateTime(date, '19:45').toISOString() }), /شیفت|ساعات کاری/, 'پایان بعد از ۲۰:۰۰ مجاز نیست');
  ctx.db.prepare('INSERT INTO holidays(date,title) VALUES(?,?)').run(date, 'تعطیلی تست');
  assert.throws(() => B.createAppointment(ctx.db, s, { actor: customer, doctorId: doctor.id, customerId: customer.id, animalId, startsAtISO: fromTehranDateTime(date, '12:00').toISOString() }), /تعطیل/);
  assert.equal(B.freeSlots(ctx.db, doctor.id, date, s).length, 0, 'در روز تعطیل اسلات تولید نشود');
});

test('سقف روزانه و هفتگی رزرو مشتری اعمال می‌شود و لغوشده شمرده نمی‌شود', () => {
  const d5 = slotAt(5, '09:00').date; // روزی دیگر برای شمارش روزانه مستقل
  const mk = (date, time) => B.createAppointment(ctx.db, s, { actor: customer, doctorId: doctor.id, customerId: customer.id, animalId, startsAtISO: fromTehranDateTime(date, time).toISOString() });
  const a1 = mk(d5, '09:00');
  mk(d5, '10:00');
  assert.throws(() => mk(d5, '11:00'), /روزانه/, 'سومین رزرو روزانه (سقف پیش‌فرض ۲) رد شود');
  // لغو یکی از آن‌ها جا باز می‌کند
  B.transitionAppointment(ctx.db, s, { actor: customer, appointmentId: a1.id, to: 'cancelled' });
  const a3 = mk(d5, '11:00');
  assert.ok(a3.id);
  // سقف هفتگی با مشتری تازه (شمارش تمیز): سقف شخصی روزانه ۱۰ / هفتگی ۳
  // (hashPassword در بالای فایل import شده)
  const info = ctx.db.prepare("INSERT INTO users(role,name,email,phone,password_hash) VALUES('customer','مشتری هفتگی','weekly@clinic.local','09123334455',?)").run(hashPassword('weekly123'));
  const wCust = ctx.db.prepare('SELECT * FROM users WHERE id=?').get(Number(info.lastInsertRowid));
  ctx.db.prepare('INSERT INTO customer_profiles(user_id) VALUES(?)').run(wCust.id);
  ctx.db.prepare('INSERT INTO booking_limits(user_id,daily_limit,weekly_limit) VALUES(?,?,?)').run(wCust.id, 10, 3);
  const wAnimal = Number(ctx.db.prepare('INSERT INTO animals(customer_id,name,created_by) VALUES(?,?,?)').run(wCust.id, 'حیوان هفتگی', wCust.id).lastInsertRowid);
  const target = slotAt(4, '09:00').date; // +3 در تست تعطیلی، تعطیل شده است
  const bookW = (time) => B.createAppointment(ctx.db, s, { actor: wCust, doctorId: doctor.id, customerId: wCust.id, animalId: wAnimal, startsAtISO: fromTehranDateTime(target, time).toISOString() });
  const w1 = bookW('09:00'); bookW('10:00');
  const w3 = bookW('11:00');
  assert.throws(() => bookW('12:00'), /هفتگی/, 'چهارمین رزرو در هفته (سقف شخصی ۳) رد شود');
  // لغو یکی جا باز می‌کند چون لغوشده شمرده نمی‌شود
  B.transitionAppointment(ctx.db, s, { actor: wCust, appointmentId: w3.id, to: 'cancelled' });
  assert.ok(bookW('12:00').id);
});

test('انتقال وضعیت نامعتبر رد می‌شود؛ تأیید توسط پزشک همان نوبت مجاز است', () => {
  const { date } = slotAt(8, '09:00');
  const a = B.createAppointment(ctx.db, s, { actor: customer, doctorId: doctor.id, customerId: customer.id, animalId, startsAtISO: fromTehranDateTime(date, '09:00').toISOString(), bypassLimits: true });
  assert.throws(() => B.transitionAppointment(ctx.db, s, { actor: doctor, appointmentId: a.id, to: 'done' }), /مجاز نیست/);
  assert.throws(() => B.transitionAppointment(ctx.db, s, { actor: customer, appointmentId: a.id, to: 'confirmed' }), /مجاز/);
  const conf = B.transitionAppointment(ctx.db, s, { actor: doctor, appointmentId: a.id, to: 'confirmed' });
  assert.equal(conf.status, 'confirmed');
  assert.throws(() => B.transitionAppointment(ctx.db, s, { actor: doctor, appointmentId: a.id, to: 'pending' }), /مجاز نیست/);
  const done = B.transitionAppointment(ctx.db, s, { actor: doctor, appointmentId: a.id, to: 'done' });
  assert.equal(done.status, 'done');
});

test('مشتری نمی‌تواند داخل مهلت لغو لغو کند؛ پزشک می‌تواند', () => {
  // مهلت لغو را موقتاً ۴۸ ساعت می‌کنیم و نوبت فردا می‌سازیم: مشتری حق لغو ندارد، پزشک دارد
  ctx.db.prepare("UPDATE settings SET value='48' WHERE key='cancel_deadline_hours'").run();
  try {
    const s2 = getSettings(ctx.db);
    const { date: d9 } = slotAt(1, '13:00'); // فردا ساعت 13، داخل مهلت ۴۸ ساعته
    const apptId = B.createAppointment(ctx.db, s2, { actor: customer, doctorId: doctor.id, customerId: customer.id, animalId: animal2Id, startsAtISO: fromTehranDateTime(d9, '13:00').toISOString(), bypassLimits: true }).id;
    assert.throws(() => B.transitionAppointment(ctx.db, s2, { actor: customer, appointmentId: apptId, to: 'cancelled' }), /مهلت لغو/);
    const byDoctor = B.transitionAppointment(ctx.db, s2, { actor: doctor, appointmentId: apptId, to: 'cancelled' });
    assert.equal(byDoctor.status, 'cancelled');
  } finally {
    ctx.db.prepare("UPDATE settings SET value='2' WHERE key='cancel_deadline_hours'").run();
  }
});

test('تریگر دیتابیس به‌تنهایی هم‌پوشانی خام را رد می‌کند', () => {
  const { date } = slotAt(11, '09:00');
  const t1 = fromTehranDateTime(date, '09:00').toISOString();
  const t2 = fromTehranDateTime(date, '09:15').toISOString();
  const end1 = new Date(new Date(t1).getTime() + 30 * 60000).toISOString();
  const end2 = new Date(new Date(t2).getTime() + 30 * 60000).toISOString();
  ctx.db.prepare(`INSERT INTO appointments(doctor_id,customer_id,animal_id,booked_by,starts_at,ends_at,status,created_by) VALUES(?,?,?,?,?,?, 'pending',?)`)
    .run(doctor.id, customer.id, animalId, customer.id, t1, end1, customer.id);
  assert.throws(() => ctx.db.prepare(`INSERT INTO appointments(doctor_id,customer_id,animal_id,booked_by,starts_at,ends_at,status,created_by) VALUES(?,?,?,?,?,?, 'pending',?)`)
    .run(doctor.id, customer.id, animalId, customer.id, t2, end2, customer.id), /تداخل/);
});

test('همزمانی HTTP: ۸ درخواست هم‌زمان برای یک اسلات، دقیقاً یکی موفق', async () => {
  const admin = new Client(ctx.base);
  await admin.login('admin@clinic.local', 'admin123');
  const { date } = slotAt(12, '10:00');
  const slotISO = fromTehranDateTime(date, '14:00').toISOString();
  const animals = ctx.db.prepare('SELECT an.id FROM animals an WHERE an.deleted_at IS NULL LIMIT 20').all().map(r => r.id);
  const tok = await admin.csrfFrom('/admin/book');
  const results = await Promise.all(animals.slice(0, 8).map(async (aid) => {
    const c = new Client(ctx.base);
    c.cookies = new Map(admin.cookies);
    const r = await c.req('POST', '/admin/book', { form: { _csrf: tok, doctor_id: String(doctor.id), animal_id: String(aid), starts_at: slotISO, reason: 'همزمانی' } });
    return r.status;
  }));
  const successes = results.filter(st => st === 302).length;
  assert.equal(successes, 1, `نتایج: ${results.join(',')}`);
  const cnt = ctx.db.prepare(`SELECT COUNT(*) c FROM appointments WHERE doctor_id=? AND starts_at=? AND status IN ('pending','confirmed')`).get(doctor.id, slotISO).c;
  assert.equal(cnt, 1);
});
