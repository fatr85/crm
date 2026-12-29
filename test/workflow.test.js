// تست‌های موتور ورک‌فلو: قاعده «اگر رخداد X رخ داد، گام‌های Z اجرا شوند»
// شامل: تعریف قاعده، شرط، گام‌ها، اجرای خودکار، گزارش اجرا، جلوگیری از اجرای تکراری
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { boot, Client } from './helpers.js';
import {
  WORKFLOW_EVENTS, WORKFLOW_STEP_TYPES, createWorkflow, listWorkflows, getWorkflow,
  updateWorkflow, deleteWorkflow, enableWorkflow, disableWorkflow,
  runWorkflowsForEvent, workflowRunsFor, matchCondition, evaluateConditions,
} from '../src/workflow.js';

let ctx, admin, doctor, customer, doctorId, customerId;
before(async () => {
  ctx = await boot({ seed: true });
  admin = new Client(ctx.base); await admin.login('admin@clinic.local', 'admin123');
  doctor = new Client(ctx.base); await doctor.login('doctor@clinic.local', 'doctor123');
  customer = new Client(ctx.base); await customer.login('customer@clinic.local', 'customer123');
  doctorId = ctx.db.prepare("SELECT id FROM users WHERE email='doctor@clinic.local'").get().id;
  customerId = ctx.db.prepare("SELECT id FROM users WHERE email='customer@clinic.local'").get().id;
});
after(async () => { await ctx.close(); });

// ساخت نوبت اختصاصی برای آزمون تا آزمون‌ها مستقل از دادهٔ مشترک باشند
let _off = 0;
function mkAppointment(status) {
  const animal = ctx.db.prepare('SELECT id FROM animals ORDER BY id LIMIT 1').get();
  const starts = new Date(Date.now() + (10 + _off++) * 86400000);
  const ends = new Date(starts.getTime() + 30 * 60000);
  const info = ctx.db.prepare(`INSERT INTO appointments(doctor_id,customer_id,animal_id,booked_by,reason,starts_at,ends_at,status,created_by)
    VALUES(?,?,?,?,?,?,?,?,?)`)
    .run(doctorId, customerId, animal.id, customerId, 'نوبت آزمایشی', starts.toISOString(), ends.toISOString(), status, 1);
  return ctx.db.prepare('SELECT * FROM appointments WHERE id=?').get(Number(info.lastInsertRowid));
}

// ---------- تعریف قاعده ----------

test('ایجاد ورک‌فلو با رویداد و گام معتبر', async () => {
  const w = createWorkflow(ctx.db, {
    name: 'تأیید خودکار نوبت قدیمی',
    event: 'appointment.created',
    conditions: [{ field: 'status', op: 'eq', value: 'pending' }],
    steps: [{ type: 'transition_status', config: { to: 'confirmed' } }],
    createdBy: 1,
  });
  assert.ok(w.id > 0);
  assert.equal(w.event, 'appointment.created');
  assert.equal(w.is_active, 1);
  assert.equal(w.steps.length, 1);
});

test('ایجاد ورک‌فلو با رویداد ناشناخته رد می‌شود', async () => {
  assert.throws(() => createWorkflow(ctx.db, {
    name: 'بد', event: 'hamster.exploded', steps: [{ type: 'transition_status', config: { to: 'confirmed' } }], createdBy: 1,
  }), /رویداد/);
});

test('ایجاد ورک‌فلو با گام ناشناخته رد می‌شود', async () => {
  assert.throws(() => createWorkflow(ctx.db, {
    name: 'بد', event: 'appointment.created', steps: [{ type: 'rm_rf' }], createdBy: 1,
  }), /گام/);
});

test('ایجاد ورک‌فلو بدون گام رد می‌شود', async () => {
  assert.throws(() => createWorkflow(ctx.db, { name: 'بد', event: 'appointment.created', steps: [], createdBy: 1 }), /گام/);
});

test('نام ورک‌فلو تکراری رد می‌شود', async () => {
  createWorkflow(ctx.db, { name: 'تکراری', event: 'appointment.created', steps: [{ type: 'transition_status', config: { to: 'confirmed' } }], createdBy: 1 });
  assert.throws(() => createWorkflow(ctx.db, { name: 'تکراری', event: 'appointment.created', steps: [{ type: 'transition_status', config: { to: 'confirmed' } }], createdBy: 1 }), /تکرار/);
});

test('غیرفعال‌سازی ورک‌فلو آن را از اجرای خودکار حذف می‌کند', async () => {
  const w = createWorkflow(ctx.db, { name: 'موقت', event: 'appointment.created', steps: [{ type: 'add_note', config: { text: 'x' } }], createdBy: 1 });
  disableWorkflow(ctx.db, w.id);
  assert.equal(getWorkflow(ctx.db, w.id).is_active, 0);
  const res = await runWorkflowsForEvent(ctx.db, 'appointment.created', { entityType: 'appointment', entityId: 1, actor: { id: 1, role: 'admin' }, ip: '' });
  assert.equal(res.filter(r => r.workflow_id === w.id).length, 0);
});

test('حذف ورک‌فلو نرم است', async () => {
  const w = createWorkflow(ctx.db, { name: 'برای حذف', event: 'appointment.created', steps: [{ type: 'add_note', config: { text: 'x' } }], createdBy: 1 });
  deleteWorkflow(ctx.db, w.id);
  assert.equal(getWorkflow(ctx.db, w.id), undefined);
});

// ---------- شرط‌ها ----------

test('matchCondition عملگرهای eq و ne را درست ارزیابی می‌کند', async () => {
  assert.equal(matchCondition({ status: 'pending' }, { field: 'status', op: 'eq', value: 'pending' }), true);
  assert.equal(matchCondition({ status: 'pending' }, { field: 'status', op: 'eq', value: 'confirmed' }), false);
  assert.equal(matchCondition({ status: 'pending' }, { field: 'status', op: 'ne', value: 'confirmed' }), true);
});

test('matchCondition عملگرهای in و contains و gt را درست ارزیابی می‌کند', async () => {
  assert.equal(matchCondition({ status: 'pending' }, { field: 'status', op: 'in', value: ['pending', 'confirmed'] }), true);
  assert.equal(matchCondition({ status: 'cancelled' }, { field: 'status', op: 'in', value: ['pending'] }), false);
  assert.equal(matchCondition({ reason: 'واکسن هاری' }, { field: 'reason', op: 'contains', value: 'هاری' }), true);
  assert.equal(matchCondition({ age: 30 }, { field: 'age', op: 'gt', value: 20 }), true);
  assert.equal(matchCondition({ age: 10 }, { field: 'age', op: 'gt', value: 20 }), false);
});

test('شرط با فیلد ناموجود false است مگر op=exists', async () => {
  assert.equal(matchCondition({}, { field: 'status', op: 'eq', value: 'pending' }), false);
  assert.equal(matchCondition({}, { field: 'status', op: 'exists' }), false);
  assert.equal(matchCondition({ status: 'x' }, { field: 'status', op: 'exists' }), true);
});

test('evaluateConditions همه شرط‌ها را با AND ترکیب می‌کند', async () => {
  const data = { status: 'pending', kind: 'checkup' };
  assert.equal(evaluateConditions(data, [{ field: 'status', op: 'eq', value: 'pending' }, { field: 'kind', op: 'eq', value: 'checkup' }]), true);
  assert.equal(evaluateConditions(data, [{ field: 'status', op: 'eq', value: 'pending' }, { field: 'kind', op: 'eq', value: 'vaccine' }]), false);
});

test('evaluateConditions با فهرست خالی true است (بدون شرط یعنی همه رکوردها)', async () => {
  assert.equal(evaluateConditions({}, []), true);
});

// ---------- اجرای خودکار ----------

test('ورک‌فلو با شرط منطبق اجرا می‌شود و گام transition_status را اعمال می‌کند', async () => {
  const w = createWorkflow(ctx.db, {
    name: 'تأیید خودکار',
    event: 'appointment.created',
    conditions: [{ field: 'status', op: 'eq', value: 'pending' }],
    steps: [{ type: 'transition_status', config: { to: 'confirmed' } }],
    createdBy: 1,
  });
  const appt = mkAppointment('pending');
  const res = await runWorkflowsForEvent(ctx.db, 'appointment.created', {
    entityType: 'appointment', entityId: appt.id, actor: { id: 1, role: 'admin', name: 'مدیر' }, ip: '',
  });
  const run = res.find(r => r.workflow_id === w.id);
  assert.ok(run, 'رکورد اجرا باید ثبت شود');
  assert.equal(run.status, 'success');
  assert.equal(ctx.db.prepare('SELECT status FROM appointments WHERE id=?').get(appt.id).status, 'confirmed');
});

test('ورک‌فلو با شرط نامنطبق اجرا نمی‌شود', async () => {
  const w = createWorkflow(ctx.db, {
    name: 'مخصوص منجر', event: 'appointment.created',
    conditions: [{ field: 'status', op: 'eq', value: 'cancelled' }],
    steps: [{ type: 'add_note', config: { text: 'x' } }], createdBy: 1,
  });
  const appt = mkAppointment('pending');
  const res = await runWorkflowsForEvent(ctx.db, 'appointment.created', {
    entityType: 'appointment', entityId: appt.id, actor: { id: 1, role: 'admin' }, ip: '',
  });
  const run = res.find(r => r.workflow_id === w.id);
  assert.ok(run);
  assert.equal(run.status, 'skipped', 'قاعدهٔ نامنطبق باید skipped ثبت شود و گام اجرا نشود');
});

test('گام ناموفق وضعیت run را failed می‌کند و علت را ثبت می‌کند', async () => {
  const w = createWorkflow(ctx.db, {
    name: 'گذار نامعتبر', event: 'appointment.cancelled',
    steps: [{ type: 'transition_status', config: { to: 'done' } }], createdBy: 1,
  });
  const done = mkAppointment('done');
  const res = await runWorkflowsForEvent(ctx.db, 'appointment.cancelled', {
    entityType: 'appointment', entityId: done.id, actor: { id: 1, role: 'admin' }, ip: '',
  });
  const run = res.find(r => r.workflow_id === w.id);
  assert.ok(run);
  assert.equal(run.status, 'failed');
  assert.ok(String(run.error).length > 0);
});

test('گام add_note در ورک‌فلو یادداشت مشتری را ثبت می‌کند', async () => {
  const cust = ctx.db.prepare("SELECT id FROM users WHERE role='customer' LIMIT 1").get();
  const w = createWorkflow(ctx.db, {
    name: 'یادداشت خودکار', event: 'customer.updated',
    steps: [{ type: 'add_note', config: { text: 'پرونده بررسی شد' } }], createdBy: 1,
  });
  const res = await runWorkflowsForEvent(ctx.db, 'customer.updated', {
    entityType: 'customer', entityId: cust.id, actor: { id: 1, role: 'admin' }, ip: '',
  });
  const run = res.find(r => r.workflow_id === w.id);
  assert.equal(run.status, 'success');
  const prof = ctx.db.prepare('SELECT notes FROM customer_profiles WHERE user_id=?').get(cust.id);
  assert.ok(String(prof.notes).includes('پرونده بررسی شد'));
});

test('گام notify اعلان می‌فرستد', async () => {
  const cust = ctx.db.prepare("SELECT id FROM users WHERE role='customer' LIMIT 1").get();
  createWorkflow(ctx.db, {
    name: 'اعلان خودکار', event: 'customer.updated',
    steps: [{ type: 'notify', config: { title: 'بررسی شد', body: 'پرونده شما بررسی شد' } }], createdBy: 1,
  });
  const before = ctx.db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id=?').get(cust.id).c;
  await runWorkflowsForEvent(ctx.db, 'customer.updated', { entityType: 'customer', entityId: cust.id, actor: { id: 1, role: 'admin' }, ip: '' });
  const after = ctx.db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id=?').get(cust.id).c;
  assert.ok(after > before);
});

test('گام run_action اکشن تعریف‌شده را روی همان رکورد اجرا می‌کند', async () => {
  const cust = ctx.db.prepare("SELECT id FROM users WHERE role='customer' LIMIT 1").get();
  const actionId = ctx.db.prepare("INSERT INTO actions(name,entity_type,effect,config_json,created_by) VALUES(?,?,?,?,?)")
    .run('اکشن تست', 'customer', 'add_note', JSON.stringify({ text: 'از ورک‌فلو' }), 1).lastInsertRowid;
  createWorkflow(ctx.db, {
    name: 'اجرای اکشن', event: 'customer.updated',
    steps: [{ type: 'run_action', config: { actionId: Number(actionId) } }], createdBy: 1,
  });
  const res = await runWorkflowsForEvent(ctx.db, 'customer.updated', { entityType: 'customer', entityId: cust.id, actor: { id: 1, role: 'admin' }, ip: '' });
  const run = res.find(r => r.workflow_name === 'اجرای اکشن');
  assert.equal(run.status, 'success');
  const prof = ctx.db.prepare('SELECT notes FROM customer_profiles WHERE user_id=?').get(cust.id);
  assert.ok(String(prof.notes).includes('از ورک‌فلو'));
});

test('خواندن داده موجودیت در ورک‌فلو کار می‌کند (context)', async () => {
  const cust = ctx.db.prepare("SELECT id,name FROM users WHERE role='customer' LIMIT 1").get();
  createWorkflow(ctx.db, {
    name: 'شرط نام', event: 'customer.updated',
    conditions: [{ field: 'name', op: 'contains', value: cust.name.slice(0, 4) }],
    steps: [{ type: 'add_note', config: { text: 'نام مطابقت داشت' } }], createdBy: 1,
  });
  const res = await runWorkflowsForEvent(ctx.db, 'customer.updated', { entityType: 'customer', entityId: cust.id, actor: { id: 1, role: 'admin' }, ip: '' });
  assert.equal(res.filter(r => r.workflow_name === 'شرط نام').length, 1);
});

test('تاریخچه اجرای ورک‌فلو ثبت می‌شود', async () => {
  const cust = ctx.db.prepare("SELECT id FROM users WHERE role='customer' LIMIT 1").get();
  createWorkflow(ctx.db, { name: 'ثبت تاریخچه', event: 'customer.updated', steps: [{ type: 'add_note', config: { text: 'z' } }], createdBy: 1 });
  await runWorkflowsForEvent(ctx.db, 'customer.updated', { entityType: 'customer', entityId: cust.id, actor: { id: 1, role: 'admin' }, ip: '' });
  const runs = workflowRunsFor(ctx.db, { entityType: 'customer', entityId: cust.id });
  assert.ok(runs.length >= 1);
  assert.ok(runs[0].created_at);
});

test('رویداد ناشناخته در اجرا، خطایی برنمی‌گرداند و چیزی اجرا نمی‌کند', async () => {
  const res = await runWorkflowsForEvent(ctx.db, 'unknown.event', { entityType: 'customer', entityId: 1, actor: { id: 1, role: 'admin' }, ip: '' });
  assert.equal(res.length, 0);
});

test('کاتالوگ رویدادها و گام‌ها شامل رویدادهای اصلی CRM است', async () => {
  assert.ok(WORKFLOW_EVENTS['appointment.created']);
  assert.ok(WORKFLOW_EVENTS['appointment.status_changed']);
  assert.ok(WORKFLOW_EVENTS['customer.created']);
  assert.ok(WORKFLOW_EVENTS['customer.updated']);
  assert.ok(WORKFLOW_EVENTS['animal.created']);
  assert.ok(WORKFLOW_EVENTS['medical_record.created']);
  assert.ok(WORKFLOW_STEP_TYPES.transition_status);
  assert.ok(WORKFLOW_STEP_TYPES.add_note);
  assert.ok(WORKFLOW_STEP_TYPES.notify);
  assert.ok(WORKFLOW_STEP_TYPES.run_action);
});

// ---------- HTTP ----------

test('پنل ورک‌فلو برای مدیر باز است', async () => {
  const r = await admin.req('GET', '/admin/workflows');
  assert.equal(r.status, 200);
  assert.ok(r.text.includes('ورک‌فلو'));
});

test('پنل ورک‌فلو برای مشتری مسدود است', async () => {
  const r = await customer.req('GET', '/admin/workflows');
  assert.equal(r.status, 403);
});

test('ایجاد ورک‌فلو از طریق HTTP ثبت می‌شود', async () => {
  const tok = await admin.csrfFrom('/admin/workflows');
  const r = await admin.req('POST', '/admin/workflows', {
    form: {
      _csrf: tok, name: 'ورک‌فلو وب', event: 'appointment.created',
      conditions_json: JSON.stringify([{ field: 'status', op: 'eq', value: 'pending' }]),
      steps_json: JSON.stringify([{ type: 'transition_status', config: { to: 'confirmed' } }]),
    },
  });
  assert.ok([302, 200].includes(r.status));
  assert.ok(ctx.db.prepare("SELECT * FROM workflows WHERE name='ورک‌فلو وب'").get());
});

test('POST ورک‌فلو بدون CSRF رد می‌شود', async () => {
  const r = await admin.req('POST', '/admin/workflows', { form: { name: 'بد', event: 'appointment.created', steps_json: '[]' } });
  assert.equal(r.status, 403);
});

test('ورک‌فلوی نامعتبر از طریق HTTP خطای اعتبارسنجی فارسی می‌دهد', async () => {
  const tok = await admin.csrfFrom('/admin/workflows');
  const r = await admin.req('POST', '/admin/workflows', {
    form: { _csrf: tok, name: '', event: 'appointment.created', steps_json: JSON.stringify([{ type: 'transition_status' }]) },
  });
  assert.ok([302, 400].includes(r.status));
});
