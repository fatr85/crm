// تست‌های سیستم اکشن‌ها: کتابخانه اکشن قابل تعریف توسط مدیر + اجرای گروهی (bulk)
// قرارداد: هر اکشن = (entity_type, name, effect) و روی مجموعه‌ای از رکوردها اجرا می‌شود.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { boot, Client } from './helpers.js';
import { hashPassword } from '../src/security.js';
import {
  ACTION_EFFECTS, ENTITY_TYPES, createAction, listActions, getAction, updateAction, deleteAction,
  runAction, resolveTargets, buildActionContext,
} from '../src/actions.js';

let ctx, admin, doctor, customer, doctorId, customerId;
before(async () => {
  ctx = await boot({ seed: true });
  // مشتری دوم برای آزمون انتخاب گروهی
  const info = ctx.db.prepare("INSERT INTO users(role,name,email,phone,password_hash) VALUES('customer','مشتری دوم','c2@clinic.local','09120000000',?)")
    .run(hashPassword('c2passw0rd'));
  ctx.db.prepare('INSERT INTO customer_profiles(user_id) VALUES(?)').run(Number(info.lastInsertRowid));
  admin = new Client(ctx.base); await admin.login('admin@clinic.local', 'admin123');
  doctor = new Client(ctx.base); await doctor.login('doctor@clinic.local', 'doctor123');
  customer = new Client(ctx.base); await customer.login('customer@clinic.local', 'customer123');
  doctorId = ctx.db.prepare("SELECT id FROM users WHERE email='doctor@clinic.local'").get().id;
  customerId = ctx.db.prepare("SELECT id FROM users WHERE email='customer@clinic.local'").get().id;
});
after(async () => { await ctx.close(); });

// ---------- اعتبارسنجی تعریف اکشن ----------

test('ایجاد اکشن با نام، نوع موجودیت و اثر معتبر', () => {
  const a = createAction(ctx.db, {
    name: 'تأیید گروهی نوبت‌ها',
    entityType: 'appointment',
    effect: 'transition_status',
    config: { to: 'confirmed' },
    createdBy: 1,
  });
  assert.ok(a.id > 0);
  assert.equal(a.name, 'تأیید گروهی نوبت‌ها');
  assert.equal(a.entity_type, 'appointment');
  assert.equal(a.effect, 'transition_status');
  assert.equal(a.is_active, 1);
  assert.equal(a.config.to, 'confirmed');
});

test('ایجاد اکشن با اثر ناشناخته رد می‌شود', () => {
  assert.throws(() => createAction(ctx.db, { name: 'بد', entityType: 'appointment', effect: 'drop_table', createdBy: 1 }), /اثر/);
});

test('ایجاد اکشن با نوع موجودیت ناشناخته رد می‌شود', () => {
  assert.throws(() => createAction(ctx.db, { name: 'بد', entityType: 'spaceship', effect: 'transition_status', createdBy: 1 }), /موجودیت/);
});

test('اکشن با نام خالی یا تکراری رد می‌شود', () => {
  assert.throws(() => createAction(ctx.db, { name: '  ', entityType: 'appointment', effect: 'transition_status', createdBy: 1 }), /نام/);
  assert.throws(() => createAction(ctx.db, { name: 'تأیید گروهی نوبت‌ها', entityType: 'appointment', effect: 'transition_status', createdBy: 1 }), /تکرار/);
});

test('فهرست اکشن‌ها فقط اکشن‌های فعال را برمی‌گرداند مگر inactive=true', () => {
  const a = createAction(ctx.db, { name: 'موقت', entityType: 'customer', effect: 'add_note', config: { text: 'سلام' }, createdBy: 1 });
  assert.ok(listActions(ctx.db).some(x => x.id === a.id));
  updateAction(ctx.db, a.id, { isActive: 0 });
  assert.ok(!listActions(ctx.db).some(x => x.id === a.id));
  assert.ok(listActions(ctx.db, { includeInactive: true }).some(x => x.id === a.id));
});

test('حذف اکشن نرم است و اکشن حذف‌شده در اجرا یافت نمی‌شود', () => {
  const a = createAction(ctx.db, { name: 'برای حذف', entityType: 'customer', effect: 'add_note', config: { text: 'x' }, createdBy: 1 });
  deleteAction(ctx.db, a.id);
  assert.equal(getAction(ctx.db, a.id), undefined);
});

// ---------- اثرها ----------

// ساخت نوبت اختصاصی برای آزمون تا آزمون‌ها به دادهٔ مشترک وابسته نباشند
function mkAppointment(status, offsetDays = 5) {
  const animal = ctx.db.prepare('SELECT id FROM animals ORDER BY id LIMIT 1').get();
  const starts = new Date(Date.now() + offsetDays * 86400000);
  const ends = new Date(starts.getTime() + 30 * 60000);
  const info = ctx.db.prepare(`INSERT INTO appointments(doctor_id,customer_id,animal_id,booked_by,reason,starts_at,ends_at,status,created_by)
    VALUES(?,?,?,?,?,?,?,?,?)`)
    .run(doctorId, customerId, animal.id, customerId, 'نوبت آزمایشی', starts.toISOString(), ends.toISOString(), status, 1);
  return ctx.db.prepare('SELECT * FROM appointments WHERE id=?').get(Number(info.lastInsertRowid));
}

test('اثر transition_status وضعیت نوبت را تغییر می‌دهد', () => {
  const a = createAction(ctx.db, { name: 'انجام وضعیت', entityType: 'appointment', effect: 'transition_status', config: { to: 'confirmed' }, createdBy: 1 });
  const appt = mkAppointment('pending');
  const res = runAction(ctx.db, { appointment_duration_min: '30' }, {
    actionId: a.id, actor: { id: 1, role: 'admin', name: 'مدیر' }, targetIds: [appt.id], ip: '127.0.0.1',
  });
  assert.equal(res.ok.length, 1);
  assert.equal(res.failed.length, 0);
  const after = ctx.db.prepare('SELECT status FROM appointments WHERE id=?').get(appt.id);
  assert.equal(after.status, 'confirmed');
});

test('گذار غیرمجاز در اکشن گروهی خطا می‌دهد و بقیه رکوردها اجرا می‌شوند', () => {
  const a = createAction(ctx.db, { name: 'انجام نوبت', entityType: 'appointment', effect: 'transition_status', config: { to: 'done' }, createdBy: 1 });
  const done = mkAppointment('done', 6);       // وضعیت نهایی — گذار دیگری مجاز نیست
  const confirmed = mkAppointment('confirmed', 7); // گذار به «انجام‌شده» مجاز است
  const res = runAction(ctx.db, { appointment_duration_min: '30' }, {
    actionId: a.id, actor: { id: 1, role: 'admin', name: 'مدیر' }, targetIds: [done.id, confirmed.id], ip: '',
  });
  assert.equal(res.ok.length, 1);
  assert.equal(res.failed.length, 1);
  assert.equal(res.failed[0].id, done.id);
  assert.ok(res.failed[0].error);
  assert.equal(ctx.db.prepare('SELECT status FROM appointments WHERE id=?').get(confirmed.id).status, 'done');
});

test('اثر add_note یادداشت مشتری را به‌روزرسانی می‌کند', () => {
  const a = createAction(ctx.db, { name: 'یادداشت خودکار', entityType: 'customer', effect: 'add_note', config: { text: 'پیگیری شد' }, createdBy: 1 });
  const cust = ctx.db.prepare("SELECT id FROM users WHERE role='customer' LIMIT 1").get();
  const res = runAction(ctx.db, {}, { actionId: a.id, actor: { id: 1, role: 'admin', name: 'مدیر' }, targetIds: [cust.id], ip: '' });
  assert.equal(res.ok.length, 1);
  const prof = ctx.db.prepare('SELECT notes FROM customer_profiles WHERE user_id=?').get(cust.id);
  assert.ok(String(prof.notes).includes('پیگیری شد'));
});

test('اثر assign_doctor پزشک را به مشتری انتساب می‌دهد', () => {
  const a = createAction(ctx.db, { name: 'انتساب پزشک', entityType: 'customer', effect: 'assign_doctor', config: { doctorId: doctorId }, createdBy: 1 });
  const cust = ctx.db.prepare("SELECT id FROM users WHERE role='customer' ORDER BY id LIMIT 1").get();
  const res = runAction(ctx.db, {}, { actionId: a.id, actor: { id: 1, role: 'admin', name: 'مدیر' }, targetIds: [cust.id], ip: '' });
  assert.equal(res.ok.length, 1);
  const link = ctx.db.prepare('SELECT * FROM doctor_customers WHERE doctor_id=? AND customer_id=?').get(doctorId, cust.id);
  assert.ok(link);
});

test('اثر notify اعلان برای مشتری می‌فرستد', () => {
  const a = createAction(ctx.db, { name: 'اعلان', entityType: 'customer', effect: 'notify', config: { title: 'یادآوری', body: 'نوبت شما نزدیک است' }, createdBy: 1 });
  const cust = ctx.db.prepare("SELECT id FROM users WHERE role='customer' LIMIT 1").get();
  const before = ctx.db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id=?').get(cust.id).c;
  const res = runAction(ctx.db, {}, { actionId: a.id, actor: { id: 1, role: 'admin', name: 'مدیر' }, targetIds: [cust.id], ip: '' });
  assert.equal(res.ok.length, 1);
  const after = ctx.db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id=?').get(cust.id).c;
  assert.equal(after, before + 1);
});

test('اثر set_flag روی حیوان وضعیت ویزیت را تغییر می‌دهد', () => {
  const a = createAction(ctx.db, { name: 'علامت ویزیت', entityType: 'animal', effect: 'set_flag', config: { flag: 'is_visited', value: 1 }, createdBy: 1 });
  const an = ctx.db.prepare('SELECT * FROM animals WHERE is_visited=0 LIMIT 1').get();
  const res = runAction(ctx.db, {}, { actionId: a.id, actor: { id: 1, role: 'admin', name: 'مدیر' }, targetIds: [an.id], ip: '' });
  assert.equal(res.ok.length, 1);
  assert.equal(ctx.db.prepare('SELECT is_visited FROM animals WHERE id=?').get(an.id).is_visited, 1);
});

test('اثر set_flag با نام ستون نامعتبر رد می‌شود (جلوگیری از تزریق SQL)', () => {
  const a = createAction(ctx.db, { name: 'ستون بد', entityType: 'animal', effect: 'set_flag', config: { flag: 'id = 1; DROP TABLE animals', value: 1 }, createdBy: 1 });
  const res = runAction(ctx.db, {}, { actionId: a.id, actor: { id: 1, role: 'admin', name: 'مدیر' }, targetIds: [1], ip: '' });
  assert.equal(res.ok.length, 0);
  assert.equal(res.failed.length, 1);
});

// ---------- انتخاب هدف ----------

test('resolveTargets رکوردهای مشتری را بر اساس وضعیت فیلتر می‌کند', () => {
  const ids = resolveTargets(ctx.db, { entityType: 'customer' }, { where: "role='customer'" });
  assert.ok(ids.length >= 2);
  const none = resolveTargets(ctx.db, { entityType: 'customer' }, { where: "role='doctor'" });
  assert.equal(none.length, 0);
});

test('resolveTargets برای نوبت فقط رکوردهای ناموجود را برمی‌گرداند', () => {
  const appt = mkAppointment('pending', 8);
  const ids = resolveTargets(ctx.db, { entityType: 'appointment' }, { status: 'pending' });
  assert.ok(ids.includes(appt.id));
  for (const id of ids) assert.equal(ctx.db.prepare('SELECT status FROM appointments WHERE id=?').get(id).status, 'pending');
});

test('resolveTargets با شناسه‌های صریح فقط همان‌ها را برمی‌گرداند', () => {
  const appt = ctx.db.prepare('SELECT id FROM appointments LIMIT 1').get();
  const ids = resolveTargets(ctx.db, { entityType: 'appointment' }, { ids: [appt.id] });
  assert.deepEqual(ids, [appt.id]);
});

// ---------- HTTP: مجوزها ----------

test('پنل اکشن‌ها برای مدیر باز است', async () => {
  const r = await admin.req('GET', '/admin/actions');
  assert.equal(r.status, 200);
  assert.ok(r.text.includes('اکشن'));
});

test('پنل اکشن‌ها برای پزشک و مشتری مسدود است', async () => {
  const r1 = await doctor.req('GET', '/admin/actions');
  assert.equal(r1.status, 403);
  const r2 = await customer.req('GET', '/admin/actions');
  assert.equal(r2.status, 403);
});

test('کاربر ناشناس به پنل اکشن‌ها دسترسی ندارد', async () => {
  const anon = new Client(ctx.base);
  const r = await anon.req('GET', '/admin/actions');
  assert.ok([302, 401].includes(r.status));
});

test('ایجاد اکشن از طریق HTTP توسط مدیر ثبت می‌شود', async () => {
  const tok = await admin.csrfFrom('/admin/actions');
  const r = await admin.req('POST', '/admin/actions', {
    form: { _csrf: tok, name: 'اکشن از وب', entity_type: 'appointment', effect: 'transition_status', config_json: JSON.stringify({ to: 'confirmed' }) },
  });
  assert.ok([302, 200].includes(r.status));
  assert.ok(ctx.db.prepare("SELECT * FROM actions WHERE name='اکشن از وب'").get());
});

test('POST بدون توکن CSRF رد می‌شود', async () => {
  const r = await admin.req('POST', '/admin/actions', { form: { name: 'بد', entity_type: 'appointment', effect: 'transition_status' } });
  assert.equal(r.status, 403);
});

test('اجرای گروهی اکشن از طریق HTTP گزارش نتیجه می‌دهد', async () => {
  const action = ctx.db.prepare("SELECT * FROM actions WHERE effect='transition_status' AND deleted_at IS NULL LIMIT 1").get();
  const pending = mkAppointment('pending', 9);
  const tok = await admin.csrfFrom('/admin/actions');
  const r = await admin.req('POST', '/admin/actions/run', {
    form: { _csrf: tok, action_id: String(action.id), target_ids: String(pending.id) },
  });
  assert.ok([200, 302].includes(r.status));
  assert.ok(r.text.includes('انجام شد') || r.location.includes('actions'));
  assert.equal(ctx.db.prepare('SELECT status FROM appointments WHERE id=?').get(pending.id).status, 'confirmed');
});

test('اجرای اکشن روی رکورد خارج از دسترس کاربر باید محدود شود', async () => {
  // پزشک اجازه اجرای اکشن مدیریتی ندارد
  const action = ctx.db.prepare("SELECT * FROM actions WHERE deleted_at IS NULL LIMIT 1").get();
  const tok = await doctor.csrfFrom('/doctor');
  const r = await doctor.req('POST', '/admin/actions/run', { form: { _csrf: tok, action_id: String(action.id), target_ids: '1' } });
  assert.ok([403, 302].includes(r.status));
});

// ---------- اعتبارسنجی و کاتالوگ ----------

test('کاتالوگ اثرها و نوع موجودیت‌ها ثابت و مستند است', () => {
  assert.ok(ACTION_EFFECTS.transition_status);
  assert.ok(ACTION_EFFECTS.add_note);
  assert.ok(ENTITY_TYPES.appointment);
  assert.ok(ENTITY_TYPES.customer);
  assert.ok(ENTITY_TYPES.animal);
});

test('buildActionContext اطلاعات موجودیت را برای اعلان آماده می‌کند', () => {
  const cust = ctx.db.prepare("SELECT id,name FROM users WHERE role='customer' LIMIT 1").get();
  const ctxData = buildActionContext(ctx.db, 'customer', cust.id);
  assert.equal(ctxData.entityType, 'customer');
  assert.equal(ctxData.entityId, cust.id);
  assert.equal(ctxData.entityName, cust.name);
});
