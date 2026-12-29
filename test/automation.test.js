import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { boot, Client, userByEmail } from './helpers.js';
import { getSettings, setSetting } from '../src/db.js';
import { encryptText } from '../src/util.js';
import { listCapabilities, isCapabilityEnabled, setCapability } from '../src/capabilities.js';
import { createWorkflow, getWorkflow, emitEvent, runWorkflow, listRuns } from '../src/automation.js';
import { notify } from '../src/audit.js';

let ctx, adminUser, doctorUser, customerUser;
before(async () => {
  ctx = await boot({ seed: true });
  adminUser = userByEmail(ctx.db, 'admin@clinic.local');
  doctorUser = userByEmail(ctx.db, 'doctor@clinic.local');
  customerUser = userByEmail(ctx.db, 'customer@clinic.local');
});
after(async () => { await ctx.close(); });

test('قابلیت‌ها seed می‌شوند؛ هسته قفل است و غیرهسته ذخیره می‌شود', () => {
  const { db } = ctx;
  assert.ok(listCapabilities(db).length >= 12);
  assert.equal(isCapabilityEnabled(db, 'auth'), true);
  assert.equal(setCapability(db, 'auth', false, adminUser), false);
  assert.equal(setCapability(db, 'backup', false, adminUser), true);
  assert.equal(isCapabilityEnabled(db, 'backup'), false);
  assert.equal(setCapability(db, 'backup', true, adminUser), true);
  assert.equal(setCapability(db, 'does-not-exist', false, adminUser), false);
});

test('ورک‌فلو رویداد مشتری: شرط، اعلان، لاگ و کار انجام می‌شود', async () => {
  const { db } = ctx;
  const title = 'خوش‌آمدگویی خودکار';
  const id = createWorkflow(db, {
    name: 'خوش‌آمدگویی مشتری', triggerEvent: 'customer.created',
    conditions: [{ field: 'customer.role', op: 'eq', value: 'customer' }],
    actions: [
      { action_type: 'notify', config: { target: 'customer', title, body: 'سلام {{customer.name}}' } },
      { action_type: 'audit', config: { importance: 'medium', message: 'ورک‌فلو برای {{customer.name}} اجرا شد' } },
      { action_type: 'todo', config: { target: 'admin', title: 'پیگیری مشتری تازه', body: 'مشتری تازه را راهنمایی کنید' } },
    ], createdBy: adminUser.id,
  });
  const wf = getWorkflow(db, id);
  assert.equal(wf.actions.length, 3);
  const customer = userByEmail(db, 'workflow-customer@clinic.local') || (() => {
    const info = db.prepare("INSERT INTO users(role,name,email,password_hash) VALUES('customer','مشتری ورک‌فلو','workflow-customer@clinic.local','x')").run();
    return db.prepare('SELECT * FROM users WHERE id=?').get(Number(info.lastInsertRowid));
  })();
  const result = await emitEvent(db, 'customer.created', { customerId: customer.id }, { actor: adminUser, ip: '127.0.0.1' });
  assert.equal(result.length, 1);
  assert.equal(result[0].status, 'success', JSON.stringify(result[0]));
  const note = db.prepare('SELECT * FROM notifications WHERE user_id=? AND title=?').get(customer.id, title);
  assert.ok(note);
  assert.match(note.body, /مشتری ورک‌فلو/);
  assert.ok(db.prepare("SELECT 1 FROM audit_logs WHERE action='workflow.audit' AND entity_id=?").get(id));
  assert.ok(db.prepare('SELECT 1 FROM todos WHERE title=?').get('پیگیری مشتری تازه'));
  assert.equal(db.prepare('SELECT run_count FROM workflows WHERE id=?').get(id).run_count, 1);
  assert.equal(listRuns(db, id).length, 1);
});

test('شرط برقرار نشود اکشن اجرا نمی‌شود و رویداد ناشناخته ایمن است', async () => {
  const { db } = ctx;
  const title = 'نباید ارسال شود';
  const id = createWorkflow(db, {
    name: 'شرط نامعتبر', triggerEvent: 'appointment.created',
    conditions: [{ field: 'appointment.status', op: 'eq', value: 'confirmed' }],
    actions: [{ action_type: 'notify', config: { target: 'customer', title, body: 'x' } }],
  });
  const appt = db.prepare("SELECT * FROM appointments WHERE status='pending' LIMIT 1").get();
  const result = await emitEvent(db, 'appointment.created', { appointmentId: appt.id }, { actor: adminUser });
  assert.equal(result[0].skipped, true);
  assert.equal(db.prepare('SELECT 1 FROM notifications WHERE title=?').get(title), undefined);
  assert.deepEqual(await emitEvent(db, 'unknown.event', {}), []);
});

test('اکشن تغییر وضعیت نوبت وضعیت را به‌روز و اجرای آن را ثبت می‌کند', async () => {
  const { db } = ctx;
  const appt = db.prepare("SELECT * FROM appointments WHERE status='pending' LIMIT 1").get();
  assert.ok(appt);
  const id = createWorkflow(db, {
    name: 'تأیید خودکار', triggerEvent: 'appointment.created',
    actions: [{ action_type: 'set_appointment_status', config: { status: 'confirmed' } }],
  });
  const wf = getWorkflow(db, id);
  const result = await runWorkflow(db, wf, 'appointment.created', { appointmentId: appt.id }, { actor: adminUser });
  assert.equal(result.status, 'success', JSON.stringify(result));
  assert.equal(db.prepare('SELECT status FROM appointments WHERE id=?').get(appt.id).status, 'confirmed');
  assert.ok(db.prepare('SELECT 1 FROM workflow_runs WHERE workflow_id=? AND status=?').get(id, 'success'));
});

test('مدیریت ورک‌فلو و قابلیت فقط برای مدیر با مجوز سرور', async () => {
  const admin = new Client(ctx.base); await admin.login('admin@clinic.local', 'admin123');
  const doctor = new Client(ctx.base); await doctor.login('doctor@clinic.local', 'doctor123');
  const reception = new Client(ctx.base); await reception.login('reception@clinic.local', 'reception123');
  for (const c of [doctor, reception]) {
    assert.equal((await c.req('GET', '/admin/automation')).status, 403);
    assert.equal((await c.req('GET', '/admin/capabilities')).status, 403);
  }
  assert.equal((await admin.req('GET', '/admin/automation')).status, 200);
  assert.equal((await admin.req('GET', '/admin/capabilities')).status, 200);
  const created = await admin.postForm('/admin/automation/new', {
    name: 'ورک‌فلو از فرم', description: 'تست', trigger_event: 'customer.created',
    action_type_1: 'notify', action_target_1: 'customer', action_title_1: 'اعلانی فرم', action_body_1: 'متن {{customer.name}}',
  }, '/admin/automation/new');
  assert.equal(created.status, 302, created.text.slice(0, 300));
  assert.ok(ctx.db.prepare("SELECT 1 FROM workflows WHERE name='ورک‌فلو از فرم'").get());
  const cap = await admin.postForm('/admin/capabilities', { capability_backup: '0' }, '/admin/capabilities');
  assert.equal(cap.status, 302, cap.text.slice(0, 300));
  assert.equal(isCapabilityEnabled(ctx.db, 'backup'), false);
  await admin.postForm('/admin/capabilities', { capability_backup: '1' }, '/admin/capabilities');
  const formWorkflow = ctx.db.prepare("SELECT * FROM workflows WHERE name='ورک‌فلو از فرم'").get();
  assert.ok(formWorkflow);
  assert.equal((await admin.req('GET', `/admin/automation/${formWorkflow.id}/edit`)).status, 200);
  assert.equal((await admin.postForm(`/admin/automation/${formWorkflow.id}/toggle`, {}, '/admin/automation')).status, 302);
  assert.equal(ctx.db.prepare('SELECT is_active FROM workflows WHERE id=?').get(formWorkflow.id).is_active, 0);
  assert.equal((await admin.postForm(`/admin/automation/${formWorkflow.id}/delete`, {}, '/admin/automation')).status, 302);
  assert.equal(ctx.db.prepare('SELECT 1 FROM workflows WHERE id=?').get(formWorkflow.id), undefined);
});

test('ثبت مشتری در HTTP رویداد customer.created را به ورک‌فلو متصل می‌کند', async () => {
  const { db } = ctx;
  const title = 'رویداد HTTP مشتری';
  const id = createWorkflow(db, {
    name: 'رویداد HTTP', triggerEvent: 'customer.created',
    actions: [{ action_type: 'notify', config: { target: 'customer', title, body: 'خوش آمدید' } }],
  });
  const admin = new Client(ctx.base); await admin.login('admin@clinic.local', 'admin123');
  const response = await admin.postForm('/admin/customers/new', {
    name: 'مشتری رویداد', phone: '09121112233', email: 'http-event@clinic.local', password: 'password123',
  }, '/admin/customers/new');
  assert.equal(response.status, 302, response.text.slice(0, 300));
  const customer = userByEmail(db, 'http-event@clinic.local');
  assert.ok(customer);
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(db.prepare('SELECT 1 FROM notifications WHERE user_id=? AND title=?').get(customer.id, title));
  assert.ok(db.prepare('SELECT 1 FROM workflow_runs WHERE workflow_id=?').get(id));
});

test('رویداد animal.created هنگام ثبت حیوان در HTTP اجرا می‌شود', async () => {
  const { db } = ctx;
  const title = 'رویداد حیوان جدید';
  const id = createWorkflow(db, {
    name: 'رویداد حیوان', triggerEvent: 'animal.created',
    actions: [{ action_type: 'notify', config: { target: 'customer', title, body: 'حیوان ثبت شد' } }],
  });
  const admin = new Client(ctx.base); await admin.login('admin@clinic.local', 'admin123');
  const response = await admin.postForm(`/admin/customers/${customerUser.id}/animals/new`, { name: 'حیوان رویداد' }, `/admin/customers/${customerUser.id}`);
  assert.equal(response.status, 302, response.text.slice(0, 300));
  const animal = db.prepare("SELECT * FROM animals WHERE name='حیوان رویداد'").get();
  assert.ok(animal);
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(db.prepare('SELECT 1 FROM notifications WHERE user_id=? AND title=?').get(customerUser.id, title));
  assert.ok(db.prepare('SELECT 1 FROM workflow_runs WHERE workflow_id=?').get(id));
});

test('رویداد medical.created هنگام ثبت ویزیت پزشک اجرا می‌شود', async () => {
  const { db } = ctx;
  const title = 'رویداد ویزیت جدید';
  const id = createWorkflow(db, {
    name: 'رویداد پزشکی', triggerEvent: 'medical.created',
    actions: [{ action_type: 'notify', config: { target: 'customer', title, body: 'ویزیت ثبت شد' } }],
  });
  const rex = db.prepare("SELECT * FROM animals WHERE name='رکس'").get();
  const doctor = new Client(ctx.base); await doctor.login('doctor@clinic.local', 'doctor123');
  const response = await doctor.postForm(`/doctor/animals/${rex.id}/medical`, { title: 'ویزیت رویداد', diagnosis: 'تشخیص تست' }, `/doctor/animals/${rex.id}`);
  assert.equal(response.status, 302, response.text.slice(0, 300));
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(db.prepare('SELECT 1 FROM notifications WHERE user_id=? AND title=?').get(customerUser.id, title));
  assert.ok(db.prepare('SELECT 1 FROM workflow_runs WHERE workflow_id=?').get(id));
});

test('قابلیت غیرفعال مسیر و اعلان را واقعاً غیرفعال می‌کند', async () => {
  const { db } = ctx;
  const admin = new Client(ctx.base); await admin.login('admin@clinic.local', 'admin123');
  const customer = new Client(ctx.base); await customer.login('customer@clinic.local', 'customer123');
  setCapability(db, 'online_booking', false, adminUser);
  try { assert.equal((await customer.req('GET', '/customer/book')).status, 404); } finally { setCapability(db, 'online_booking', true, adminUser); }
  setCapability(db, 'backup', false, adminUser);
  try { assert.equal((await admin.req('GET', '/admin/backups')).status, 404); } finally { setCapability(db, 'backup', true, adminUser); }
  const before = db.prepare('SELECT COUNT(*) c FROM notifications').get().c;
  setCapability(db, 'notifications', false, adminUser);
  setCapability(db, 'workflows', false, adminUser);
  try {
    assert.equal(notify(db, customerUser.id, 'نباید ثبت شود', 'x'), false);
    assert.equal(db.prepare('SELECT COUNT(*) c FROM notifications').get().c, before);
    assert.deepEqual(await emitEvent(db, 'customer.created', { customerId: customerUser.id }), []);
  } finally { setCapability(db, 'notifications', true, adminUser); setCapability(db, 'workflows', true, adminUser); }
});

test('اکشن پیام‌رسان تلگرام/بله با تنظیمات امن و مقصد قابل انتخاب اجرا می‌شود', async () => {
  const { db } = ctx;
  const oldSettings = getSettings(db);
  const oldFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), body: JSON.parse(options.body) });
    return { ok: true, json: async () => ({ ok: true, result: { message_id: 42 } }) };
  };
  try {
    setSetting(db, 'messenger_token_enc', encryptText('test-token'), null, true);
    setSetting(db, 'messenger_chat_id', 'default-chat', null);
    const id = createWorkflow(db, {
      name: 'پیام بله', triggerEvent: 'customer.created',
      actions: [{ action_type: 'telegram', config: { messenger: 'bale', chat_id: 'bale-chat', text: 'سلام {{customer.name}}' } }],
    });
    const results = await emitEvent(db, 'customer.created', { customerId: customerUser.id }, { actor: adminUser });
    const result = results.find(r => r.workflowId === id);
    assert.equal(result.status, 'success', JSON.stringify(result));
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /tapi\.bale\.ai/);
    assert.equal(calls[0].body.chat_id, 'bale-chat');
    assert.equal(calls[0].body.text, 'سلام سارا رضایی');
  } finally {
    globalThis.fetch = oldFetch;
    setSetting(db, 'messenger_token_enc', oldSettings.messenger_token_enc || '', null, true);
    setSetting(db, 'messenger_chat_id', oldSettings.messenger_chat_id || '', null);
  }
});
