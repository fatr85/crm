import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { boot, Client, userByEmail } from './helpers.js';
import * as B from '../src/booking.js';
import { getSettings } from '../src/db.js';
import { fromTehranDateTime, addDays, tehranDateStr } from '../src/time.js';
import { parseWorkflowForm, renderTemplate, runInsuranceReminders, runWorkflows } from '../src/workflows.js';

let ctx, s, doctor, customer, animalId;
const slotAt = (daysAhead, hhmm) => {
  const d = addDays(tehranDateStr(new Date()), daysAhead);
  return fromTehranDateTime(d, hhmm).toISOString();
};
const notifCount = (uid, title) => ctx.db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id=? AND title=?').get(uid, title).c;

before(async () => {
  ctx = await boot({ seed: true });
  const { db } = ctx;
  s = getSettings(db);
  doctor = userByEmail(db, 'doctor@clinic.local');
  customer = userByEmail(db, 'customer@clinic.local');
  animalId = db.prepare("SELECT id FROM animals WHERE name='رکس'").get().id;
  db.prepare('DELETE FROM doctor_schedules WHERE doctor_id=?').run(doctor.id);
  for (let wd = 0; wd <= 6; wd++) db.prepare("INSERT INTO doctor_schedules(doctor_id,weekday,start_time,end_time) VALUES(?,?, '08:00','20:00')").run(doctor.id, wd);
  db.prepare('INSERT INTO booking_limits(user_id,daily_limit,weekly_limit) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET daily_limit=10, weekly_limit=50').run(customer.id, 10, 50);
});
after(async () => { await ctx.close(); });

test('ورک‌فلوهای پیش‌فرض CRM پس از نصب/باز شدن پایگاه‌داده ساخته می‌شوند', () => {
  const rows = ctx.db.prepare('SELECT trigger_event FROM workflows WHERE is_active=1').all().map(r => r.trigger_event);
  assert.ok(rows.includes('appointment.confirmed'));
  assert.ok(rows.includes('appointment.cancelled'));
  assert.ok(rows.includes('insurance.expiring'));
});

test('قالب‌رسانی: متغیرهای ناشناخته خالی می‌شوند و متغیر معتبر جایگذاری می‌شود', () => {
  assert.equal(renderTemplate('سلام {animal_name} — {nope}!', { animal_name: 'رکس' }), 'سلام رکس — !');
});

test('تأیید نوبت توسط پزشک، اعلان ورک‌فلو را با نام حیوان به مشتری می‌فرستد', () => {
  const a = B.createAppointment(ctx.db, s, { actor: customer, doctorId: doctor.id, customerId: customer.id, animalId, startsAtISO: slotAt(3, '10:00'), reason: 'واکسن' });
  B.transitionAppointment(ctx.db, s, { actor: doctor, appointmentId: a.id, to: 'confirmed' });
  const n = ctx.db.prepare("SELECT body FROM notifications WHERE user_id=? AND title='نوبت شما تأیید شد' ORDER BY id DESC LIMIT 1").get(customer.id);
  assert.ok(n, 'اعلان تأیید ارسال شود');
  assert.match(n.body, /رکس/);
  assert.doesNotMatch(n.body, /\{[a-z_]+\}/, 'هیچ متغیر خام نماند');
  const run = ctx.db.prepare("SELECT status FROM workflow_runs WHERE entity_id=? AND trigger_event='appointment.confirmed' ORDER BY id DESC LIMIT 1").get(a.id);
  assert.equal(run.status, 'success');
});

test('شرط ورک‌فلو: اگر شرط برقرار نباشد اجرا «رد شده» ثبت می‌شود و اعلانی ارسال نمی‌شود', async () => {
  const { db } = ctx;
  const info = db.prepare('INSERT INTO workflows(title,trigger_event,conditions_json,actions_json,is_active) VALUES(?,?,?,?,1)')
    .run('تست شرط', 'appointment.confirmed', JSON.stringify([{ key: 'status', op: 'eq', value: 'done' }]), JSON.stringify([{ code: 'notify_customer', title: 'تست شرط', message: 'x' }]));
  const wid = Number(info.lastInsertRowid);
  const a = B.createAppointment(db, s, { actor: customer, doctorId: doctor.id, customerId: customer.id, animalId, startsAtISO: slotAt(4, '09:00') });
  B.transitionAppointment(db, s, { actor: doctor, appointmentId: a.id, to: 'confirmed' });
  const r = db.prepare('SELECT status FROM workflow_runs WHERE workflow_id=? AND entity_id=?').get(wid, a.id);
  assert.equal(r.status, 'skipped');
  assert.equal(notifCount(customer.id, 'تست شرط'), 0);
  db.prepare('DELETE FROM workflows WHERE id=?').run(wid);
});

test('خطای ورک‌فلو عملیات اصلی (ثبت مشتری) را نمی‌شکند و خطا در تاریخچه ثبت می‌شود', async () => {
  const c = new Client(ctx.base);
  await c.login('admin@clinic.local', 'admin123');
  const r = await c.postForm('/admin/workflows/new', {
    title: 'تست خطا', trigger_event: 'customer.created', cond_key: '', cond_op: 'eq', cond_value: '',
    action_code_1: 'notify_doctor', action_title_1: 'x', action_message_1: 'پیام {customer_name}',
  }, '/admin/workflows');
  assert.equal(r.status, 302);
  const created = await c.postForm('/admin/customers/new', { name: 'مشتری تست خطا', email: 'err-test@clinic.local', phone: '09120000001', password: 'pass12345', national_code: '', address: '', notes: '' }, '/admin/customers/new');
  assert.equal(created.status, 302, 'ثبت مشتری باید موفق باشد');
  const wf = ctx.db.prepare("SELECT id FROM workflows WHERE title='تست خطا'").get();
  const run = ctx.db.prepare('SELECT status, message FROM workflow_runs WHERE workflow_id=? ORDER BY id DESC LIMIT 1').get(wf.id);
  assert.equal(run.status, 'error');
  assert.match(run.message, /پزشک/);
});

test('مدیر ورک‌فلو می‌سازد، غیرفعال و حذف می‌کند؛ پزشک به این صفحه دسترسی ندارد', async () => {
  const d = new Client(ctx.base);
  await d.login('doctor@clinic.local', 'doctor123');
  assert.equal((await d.req('GET', '/admin/workflows')).status, 403);
  const a = new Client(ctx.base);
  await a.login('admin@clinic.local', 'admin123');
  const page = await a.req('GET', '/admin/workflows');
  assert.equal(page.status, 200);
  assert.match(page.text, /اکشن‌ها و ورک‌فلوهای CRM/);
  const bad = await a.postForm('/admin/workflows/new', { title: '', trigger_event: 'nope' }, '/admin/workflows');
  assert.match(bad.location, /err=/);
  const wf = ctx.db.prepare("SELECT id, is_active FROM workflows WHERE title='تست خطا'").get();
  await a.postForm(`/admin/workflows/${wf.id}/toggle`, {}, '/admin/workflows');
  assert.equal(ctx.db.prepare('SELECT is_active FROM workflows WHERE id=?').get(wf.id).is_active, 0);
  await a.postForm(`/admin/workflows/${wf.id}/delete`, {}, '/admin/workflows');
  assert.equal(ctx.db.prepare('SELECT id FROM workflows WHERE id=?').get(wf.id), undefined);
});

test('فعالیت CRM: پذیرش ثبت می‌کند، مشتری نمی‌تواند ثبت کند', async () => {
  const rec = new Client(ctx.base);
  await rec.login('reception@clinic.local', 'reception123');
  const r = await rec.postForm(`/admin/customers/${customer.id}/activities`, { kind: 'call', subject: 'پیگیری واکسن', body: 'تماس گرفته شد' }, `/admin/customers/${customer.id}`);
  assert.equal(r.status, 302);
  const page = await rec.req('GET', `/admin/customers/${customer.id}`);
  assert.match(page.text, /پیگیری واکسن/);
  const cust = new Client(ctx.base);
  await cust.login('customer@clinic.local', 'customer123');
  const denied = await cust.postForm(`/admin/customers/${customer.id}/activities`, { kind: 'note', subject: 'هک' }, '/customer');
  assert.ok(denied.status === 403 || denied.status === 302 && !/ok=/.test(denied.location), 'مشتری نباید فعالیت ثبت کند');
  assert.equal(ctx.db.prepare("SELECT COUNT(*) c FROM customer_activities WHERE subject='هک'").get().c, 0);
});

test('parseWorkflowForm: ورودی نامعتبر رد و ورودی معتبر پذیرفته می‌شود', () => {
  assert.match(parseWorkflowForm({ title: 'x', trigger_event: 'bogus' }).error, /رویداد/);
  assert.match(parseWorkflowForm({ title: 'x', trigger_event: 'customer.created', action_code_1: 'notify_customer', action_message_1: '' }).error, /متن/);
  const ok = parseWorkflowForm({ title: 'ok', trigger_event: 'appointment.confirmed', cond_key: 'status', cond_op: 'eq', cond_value: 'confirmed', action_code_1: 'audit_log', action_message_1: 'm' });
  assert.equal(ok.actions[0].code, 'audit_log');
  assert.equal(ok.conditions[0].key, 'status');
});

test('هشدار انقضای بیمه: یک‌بار برای هر مدرک در روز، بدون تکرار با اجرای دوباره', () => {
  const { db } = ctx;
  db.prepare('INSERT INTO insurances(animal_id,kind,provider,policy_no,expires_on,created_by) VALUES(?,?,?,?,?,NULL)')
    .run(animalId, 'insurance', 'بیمه تست', 'P-1', addDays(tehranDateStr(new Date()), 5));
  const before = notifCount(customer.id, 'نزدیک شدن انقضای مدرک دامی');
  const r1 = runInsuranceReminders(db, getSettings(db));
  const r2 = runInsuranceReminders(db, getSettings(db));
  assert.ok(r1.run >= 1);
  assert.equal(r2.run, 0, 'اجرای دوم همان روز تکراری نباشد');
  const today = tehranDateStr(new Date());
  const expectedDocs = db.prepare(`SELECT COUNT(*) c FROM insurances i JOIN animals a ON a.id=i.animal_id
    WHERE a.customer_id=? AND i.expires_on >= ? AND i.expires_on <= ?`).get(customer.id, today, addDays(today, 30)).c;
  assert.ok(expectedDocs >= 1);
  assert.equal(notifCount(customer.id, 'نزدیک شدن انقضای مدرک دامی') - before, expectedDocs, 'هر مدرک نزدیک‌انقضا فقط یک‌بار اعلان بدهد');
});

test('خاموش‌کردن کل موتور ورک‌فلو: با workflow_enabled=0 هیچ اجرایی نیست', () => {
  const out = runWorkflows(ctx.db, { ...s, workflow_enabled: '0' }, { event: 'appointment.confirmed', entity: { id: 1 } });
  assert.equal(out.run, 0);
});

test('ویزارد نصب: مرحله‌ها نمایش داده می‌شوند و اعتبارسنجی مرحله ۲ کار می‌کند؛ پس از نصب تنظیمات ذخیره می‌شود', async () => {
  const b = await boot({ seed: false });
  try {
    const c = new Client(b.base);
    let r = await c.req('GET', '/install');
    assert.equal(r.status, 200);
    assert.match(r.text, /ویزارد نصب/);
    assert.match(r.text, /بررسی پیش‌نیازها/);
    assert.match(r.text, /Node\.js/);
    const tok = await c.csrfFrom('/install');
    r = await c.req('POST', '/install', { form: { _csrf: tok, clinic_name: 'کلینیک', admin_name: 'مدیر', admin_email: 'bad-email', admin_password: 'boss12345', admin_password2: 'boss12345' } });
    assert.equal(r.status, 400);
    assert.match(r.text, /ایمیل معتبر/);
    r = await c.req('POST', '/install', { form: { _csrf: tok, clinic_name: 'کلینیک', admin_name: 'مدیر', admin_email: 'boss@w.local', admin_password: 'boss12345', admin_password2: 'other1234' } });
    assert.equal(r.status, 400);
    assert.match(r.text, /یکسان/);
    r = await c.req('POST', '/install', { form: { _csrf: tok, clinic_name: 'کلینیک ویزارد', admin_name: 'مدیر', admin_email: 'boss@w.local', admin_password: 'boss12345', admin_password2: 'boss12345', default_visit_duration_min: '45', daily_booking_limit: '4' } });
    assert.equal(r.status, 302, r.text.slice(0, 200));
    assert.equal(getSettings(b.db).installed, '1');
    assert.equal(getSettings(b.db).default_visit_duration_min, '45');
    assert.equal(getSettings(b.db).daily_booking_limit, '4');
    assert.equal(getSettings(b.db).clinic_name, 'کلینیک ویزارد');
  } finally { await b.close(); }
});

test('ورک‌فلو پیگیری اولین ویزیت: ثبت ویزیت اول حیوان اعلان می‌دهد، ویزیت دوم نه', async () => {
  const { db } = ctx;
  const misha = db.prepare("SELECT id, customer_id, is_visited FROM animals WHERE name='میشا'").get();
  db.prepare('UPDATE animals SET is_visited=0 WHERE id=?').run(misha.id);
  db.prepare('INSERT OR IGNORE INTO doctor_customers(doctor_id,customer_id,assigned_by) VALUES(?,?,NULL)').run(doctor.id, misha.customer_id);
  const d = new Client(ctx.base);
  await d.login('doctor@clinic.local', 'doctor123');
  const title = 'ثبت اولین ویزیت';
  const before = db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id=? AND title=?').get(misha.customer_id, title).c;
  const r1 = await d.postForm(`/doctor/animals/${misha.id}/medical`, { title: 'معاینه اول', visit_at: '' }, `/doctor/animals/${misha.id}`);
  assert.equal(r1.status, 302, 'ثبت ویزیت باید موفق باشد');
  const mid = db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id=? AND title=?').get(misha.customer_id, title).c;
  assert.equal(mid - before, 1);
  await d.postForm(`/doctor/animals/${misha.id}/medical`, { title: 'ویزیت دوم', visit_at: '' }, `/doctor/animals/${misha.id}`);
  const after = db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id=? AND title=?').get(misha.customer_id, title).c;
  assert.equal(after, mid, 'ویزیت دوم دیگر اعلان اولین ویزیت نفرستد');
});
