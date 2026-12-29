import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { boot, Client } from './helpers.js';
import * as C from '../src/crm.js';
import * as A from '../src/automation.js';

let ctx, admin, doctor;

before(async () => {
  ctx = await boot({ seed: true });
  C.ensurePipeline(ctx.db, {});
  admin = new Client(ctx.base); await admin.login('admin@clinic.local', 'admin123');
  doctor = new Client(ctx.base); await doctor.login('doctor@clinic.local', 'doctor123');
});
after(async () => { await ctx.close(); });

function makeDeal(db, amount, title = 'معامله موتور') {
  const p = C.defaultPipeline(db);
  const stage = C.listStages(db, p.id).find(s => s.kind === 'open');
  return C.createDeal(db, { title, amount, pipeline_id: p.id, stage_id: stage.id }, null);
}

test('دسترسی اتوماسیون فقط مدیر است', async () => {
  assert.equal((await admin.req('GET', '/automation')).status, 200);
  assert.equal((await doctor.req('GET', '/automation')).status, 403);
  assert.equal((await doctor.req('GET', '/automation/new')).status, 403);
});

test('ورک‌فلو با شرط مبلغ: اجرا روی معامله بزرگ و رد روی معامله کوچک', async () => {
  const wfId = A.createWorkflow(ctx.db, {
    name: 'پیگیری معامله بزرگ', entity: 'deal', trigger_key: 'deal.created',
    conditions_json: JSON.stringify([{ field: 'amount', op: 'gte', value: '50000000' }]),
    actions_json: JSON.stringify([
      { type: 'notify', params: { role: 'admin', title: 'معامله بزرگ: {{title}}', body: 'مبلغ {{amount}}' } },
      { type: 'create_task', params: { title: 'پیگیری {{title}}', due_hours: '4', priority: 'high', assignee: '' } },
    ]),
    is_active: 1,
  }, null);

  const big = makeDeal(ctx.db, 90000000, 'معامله بزرگ موتور');
  await A.trigger(ctx.db, { entityType: 'deal', event: 'created', entityId: big });
  const runs = ctx.db.prepare('SELECT * FROM workflow_runs WHERE workflow_id=? ORDER BY id').all(wfId);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].status, 'success');
  const log = JSON.parse(runs[0].log_json);
  assert.ok(log.some(l => l.action === 'notify' && l.ok));
  assert.ok(ctx.db.prepare("SELECT COUNT(*) c FROM notifications WHERE title LIKE 'معامله بزرگ%'").get().c >= 1);
  assert.ok(ctx.db.prepare("SELECT COUNT(*) c FROM tasks WHERE title='پیگیری معامله بزرگ موتور'").get().c === 1);
  assert.equal(ctx.db.prepare('SELECT run_count FROM workflows WHERE id=?').get(wfId).run_count, 1);

  const small = makeDeal(ctx.db, 1000, 'معامله کوچک موتور');
  await A.trigger(ctx.db, { entityType: 'deal', event: 'created', entityId: small });
  const runs2 = ctx.db.prepare('SELECT * FROM workflow_runs WHERE workflow_id=? ORDER BY id').all(wfId);
  assert.equal(runs2.length, 2);
  assert.equal(runs2[1].status, 'skipped', 'شرط برقرار نیست و اجرا رد می‌شود');
});

test('خاموش‌بودن ورک‌فلو و کلید کلی اتوماسیون اجرا را متوقف می‌کند', async () => {
  const wfId = A.createWorkflow(ctx.db, {
    name: 'ورک‌فلوی خاموش', entity: 'contact', trigger_key: 'contact.created',
    conditions_json: '[]', actions_json: JSON.stringify([{ type: 'add_tag', params: { name: 'تست' } }]), is_active: 0,
  }, null);
  const cId = C.createContact(ctx.db, { name: 'مخاطب خاموش', email: 'off@test.local' }, null);
  await A.trigger(ctx.db, { entityType: 'contact', event: 'created', entityId: cId });
  assert.equal(ctx.db.prepare('SELECT COUNT(*) c FROM workflow_runs WHERE workflow_id=?').get(wfId).c, 0);

  ctx.db.prepare("UPDATE settings SET value='0' WHERE key='crm_workflows_enabled'").run();
  const active = A.createWorkflow(ctx.db, {
    name: 'برچسب خودکار', entity: 'contact', trigger_key: 'contact.created',
    conditions_json: '[]', actions_json: JSON.stringify([{ type: 'add_tag', params: { name: 'خودکار' } }]), is_active: 1,
  }, null);
  const cId2 = C.createContact(ctx.db, { name: 'مخاطب دوم', email: 'off2@test.local' }, null);
  await A.trigger(ctx.db, { entityType: 'contact', event: 'created', entityId: cId2 });
  assert.equal(ctx.db.prepare('SELECT COUNT(*) c FROM workflow_runs WHERE workflow_id=?').get(active).c, 0);
  ctx.db.prepare("UPDATE settings SET value='1' WHERE key='crm_workflows_enabled'").run();
  assert.ok(C.listTags(ctx.db, 'contact', cId2).length === 0);

  await A.trigger(ctx.db, { entityType: 'contact', event: 'created', entityId: cId2 });
  assert.ok(C.listTags(ctx.db, 'contact', cId2).some(t => t.name === 'خودکار'), 'پس از فعال‌سازی اجرا شود');
});

test('اکشن تغییر فیلد و برچسب با متغیر قالب', async () => {
  const cId = C.createContact(ctx.db, { name: 'مخاطب متغیر', email: 'var@test.local', status: 'new' }, null);
  A.createWorkflow(ctx.db, {
    name: 'تنظیم وضعیت', entity: 'contact', trigger_key: 'contact.updated',
    conditions_json: '[]',
    actions_json: JSON.stringify([
      { type: 'set_field', params: { field: 'status', value: 'active' } },
      { type: 'add_tag', params: { name: 'کیفیت-{{name}}' } },
    ]),
    is_active: 1,
  }, null);
  await A.trigger(ctx.db, { entityType: 'contact', event: 'updated', entityId: cId });
  assert.equal(C.getContact(ctx.db, cId).status, 'active');
  assert.ok(C.listTags(ctx.db, 'contact', cId).some(t => t.name === 'کیفیت-مخاطب متغیر'));
});

test('اکشن نامعتبر در فیلد مجاز نیست و وب‌هوک داخلی رد می‌شود', () => {
  assert.ok(A.validateWebhookUrl('http://127.0.0.1:3000/hook').ok === false);
  assert.ok(A.validateWebhookUrl('http://localhost/hook').ok === false);
  assert.ok(A.validateWebhookUrl('http://192.168.1.10/hook').ok === false);
  assert.ok(A.validateWebhookUrl('ftp://example.com/hook').ok === false);
  assert.ok(A.validateWebhookUrl('https://example.com/hook').ok === true);
  const bad = A.validateWorkflowInput({
    name: 'وب‌هوک بد', entity: 'contact', trigger_key: 'contact.created',
    conditions_json: '[]', actions_json: JSON.stringify([{ type: 'webhook', params: { url: 'http://127.0.0.1/x' } }]),
  });
  assert.ok(bad.error, 'آدرس داخلی نباید پذیرفته شود');
  const badField = A.validateWorkflowInput({
    name: 'فیلد ممنوع', entity: 'contact', trigger_key: 'contact.created',
    conditions_json: '[]', actions_json: JSON.stringify([{ type: 'set_field', params: { field: 'password_hash', value: 'x' } }]),
  });
  assert.ok(badField.error, 'فیلد غیرمجاز نباید پذیرفته شود');
  const badTrigger = A.validateWorkflowInput({
    name: 'تریگر ناهم‌خوان', entity: 'contact', trigger_key: 'deal.won',
    conditions_json: '[]', actions_json: JSON.stringify([{ type: 'add_tag', params: { name: 'x' } }]),
  });
  assert.ok(badTrigger.error);
});

test('اکشن تأخیر: بقیه اکشن‌ها صف می‌شوند و با runQueue اجرا می‌شوند', async () => {
  const cId = C.createContact(ctx.db, { name: 'مخاطب صف', email: 'queue@test.local' }, null);
  const wfId = A.createWorkflow(ctx.db, {
    name: 'تأخیر و پیگیری', entity: 'contact', trigger_key: 'contact.created',
    conditions_json: '[]',
    actions_json: JSON.stringify([
      { type: 'wait', params: { minutes: '5' } },
      { type: 'add_tag', params: { name: 'بعد-از-تأخیر' } },
    ]),
    is_active: 1,
  }, null);
  await A.trigger(ctx.db, { entityType: 'contact', event: 'created', entityId: cId });
  const q = ctx.db.prepare('SELECT * FROM workflow_queue WHERE workflow_id=?').get(wfId);
  assert.ok(q, 'اکشن باقی‌مانده در صف ثبت شود');
  assert.equal(q.status, 'pending');
  assert.ok(!C.listTags(ctx.db, 'contact', cId).some(t => t.name === 'بعد-از-تأخیر'), 'پیش از موعد اجرا نشود');

  // موعد را به گذشته می‌بریم و صف را اجرا می‌کنیم
  ctx.db.prepare('UPDATE workflow_queue SET execute_at=? WHERE id=?').run(new Date(Date.now() - 1000).toISOString(), q.id);
  const res = await A.runQueue(ctx.db);
  assert.ok(res.processed >= 1);
  assert.equal(ctx.db.prepare('SELECT status FROM workflow_queue WHERE id=?').get(q.id).status, 'done');
  assert.ok(C.listTags(ctx.db, 'contact', cId).some(t => t.name === 'بعد-از-تأخیر'));
});

test('اجرای آزمایشی داده را تغییر نمی‌دهد', async () => {
  const cId = C.createContact(ctx.db, { name: 'مخاطب خشک', email: 'dry@test.local', status: 'new' }, null);
  const wf = {
    id: null, name: 'آزمایشی', entity: 'contact', trigger_key: 'contact.created', match_mode: 'all',
    conditions_json: '[]',
    actions_json: JSON.stringify([
      { type: 'set_field', params: { field: 'status', value: 'inactive' } },
      { type: 'notify', params: { role: 'admin', title: 'اعلان آزمایشی', body: '' } },
    ]),
  };
  const res = await A.dryRunWorkflow(ctx.db, wf, { entityType: 'contact', entityId: cId });
  assert.equal(res.runId > 0, true);
  assert.equal(C.getContact(ctx.db, cId).status, 'new');
  assert.equal(ctx.db.prepare("SELECT COUNT(*) c FROM notifications WHERE title='اعلان آزمایشی'").get().c, 0);
  const run = ctx.db.prepare('SELECT status FROM workflow_runs WHERE id=?').get(res.runId);
  assert.equal(run.status, 'dry_run');
});

test('قالب‌های آماده از طریق HTTP ساخته می‌شوند و تکرار نمی‌شوند', async () => {
  const r = await admin.postForm('/automation/templates/lead_welcome', {}, '/automation');
  assert.equal(r.status, 302);
  const wf = ctx.db.prepare("SELECT * FROM workflows WHERE template_key='lead_welcome'").get();
  assert.ok(wf, 'ورک‌فلو از قالب ساخته شود');
  assert.equal(wf.is_active, 1);
  const r2 = await admin.postForm('/automation/templates/lead_welcome', {}, '/automation');
  assert.ok(decodeURIComponent(r2.location).includes('err='), 'قالب تکراری نباید ساخته شود');
  assert.equal(ctx.db.prepare("SELECT COUNT(*) c FROM workflows WHERE template_key='lead_welcome'").get().c, 1);
});

test('ساخت ورک‌فلو از فرم بیلدر و اجرای واقعی روی سرنخ جدید', async () => {
  const r = await admin.postForm('/automation/new', {
    entity: 'lead', trigger_key: 'lead.created', name: 'ورک‌فلوی فرمی',
    conditions_json: JSON.stringify([{ field: 'source', op: 'eq', value: 'instagram' }]),
    actions_json: JSON.stringify([{ type: 'add_tag', params: { name: 'اینستاگرام' } }]),
    match_mode: 'all', is_active: '1',
  }, '/automation/new?entity=lead');
  assert.equal(r.status, 302, r.text.slice(0, 300));
  const wf = ctx.db.prepare("SELECT * FROM workflows WHERE name='ورک‌فلوی فرمی'").get();
  assert.ok(wf);
  const lr = await admin.postForm('/crm/leads/new', { name: 'سرنخ اینستاگرام', email: 'ig@test.local', source: 'instagram' }, '/crm/leads');
  assert.equal(lr.status, 302);
  const lead = ctx.db.prepare("SELECT * FROM leads WHERE email='ig@test.local'").get();
  const runs = ctx.db.prepare('SELECT * FROM workflow_runs WHERE workflow_id=?').all(wf.id);
  assert.equal(runs.length, 1);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) c FROM workflow_runs WHERE workflow_id=? AND status=?').get(wf.id, 'success').c, 1);
  assert.ok(lead);
});

test('صفحه جزئیات، روشن/خاموش و حذف ورک‌فلو', async () => {
  const wf = ctx.db.prepare("SELECT * FROM workflows WHERE name='ورک‌فلوی فرمی'").get();
  const detail = await admin.req('GET', `/automation/${wf.id}`);
  assert.equal(detail.status, 200);
  assert.ok(detail.text.includes('اجرای آزمایشی'));
  const toggle = await admin.postForm(`/automation/${wf.id}/toggle`, {}, `/automation/${wf.id}`);
  assert.equal(toggle.status, 302);
  assert.equal(ctx.db.prepare('SELECT is_active FROM workflows WHERE id=?').get(wf.id).is_active, 0);
  const del = await admin.postForm(`/automation/${wf.id}/delete`, {}, `/automation/${wf.id}`);
  assert.equal(del.status, 302);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) c FROM workflows WHERE id=?').get(wf.id).c, 0);
});

test('اجرای آزمایشی از HTTP رکورد اجرا می‌سازد و به تاریخچه می‌رود', async () => {
  const wf = ctx.db.prepare("SELECT * FROM workflows WHERE template_key='lead_welcome'").get();
  const lead = ctx.db.prepare('SELECT id FROM leads LIMIT 1').get();
  assert.ok(wf && lead);
  const r = await admin.postForm(`/automation/${wf.id}/test`, { entity_id: String(lead.id) }, `/automation/${wf.id}`);
  assert.equal(r.status, 302);
  assert.match(r.location, /automation\/runs/);
  const run = ctx.db.prepare("SELECT * FROM workflow_runs WHERE workflow_id=? AND status='dry_run'").get(wf.id);
  assert.ok(run, 'اجرای آزمایشی ثبت شود');
  const page = await admin.req('GET', `/automation/runs?workflow=${wf.id}`);
  assert.equal(page.status, 200);
});

test('تریگر رخداد کلینیک: ثبت حیوان جدید ورک‌فلو را اجرا می‌کند', async () => {
  const wfId = A.createWorkflow(ctx.db, {
    name: 'اعلان حیوان جدید', entity: 'animal', trigger_key: 'animal.created',
    conditions_json: '[]',
    actions_json: JSON.stringify([
      { type: 'notify', params: { role: 'admin', title: 'حیوان جدید: {{name}}', body: 'پرونده جدید ساخته شد.' } },
      { type: 'log_activity', params: { kind: 'system', body: 'ورک‌فلوی حیوان جدید اجرا شد.' } },
    ]),
    is_active: 1,
  }, null);
  const cust = ctx.db.prepare("SELECT id FROM users WHERE role='customer' ORDER BY id LIMIT 1").get();
  const r = await admin.postForm(`/admin/customers/${cust.id}/animals/new`, { name: 'حیوان اتوماسیون', sex: 'male' }, `/admin/customers/${cust.id}`);
  assert.equal(r.status, 302, r.text.slice(0, 200));
  const animal = ctx.db.prepare("SELECT id FROM animals WHERE name='حیوان اتوماسیون'").get();
  assert.ok(animal, 'حیوان ثبت شود');
  const runs = ctx.db.prepare('SELECT * FROM workflow_runs WHERE workflow_id=?').all(wfId);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].status, 'success');
  assert.ok(ctx.db.prepare("SELECT COUNT(*) c FROM notifications WHERE title LIKE 'حیوان جدید%'").get().c === 1);
  assert.ok(ctx.db.prepare("SELECT COUNT(*) c FROM activities WHERE entity_type='animal' AND entity_id=? AND body LIKE 'ورک‌فلو%'").get(animal.id).c === 1);
});

test('تریگر نوبت: تأیید نوبت در پنل مدیر ورک‌فلو را اجرا می‌کند', async () => {
  const wfId = A.createWorkflow(ctx.db, {
    name: 'پیگیری تأیید نوبت', entity: 'appointment', trigger_key: 'appointment.confirmed',
    conditions_json: '[]',
    actions_json: JSON.stringify([{ type: 'log_activity', params: { kind: 'system', body: 'نوبت تأیید شد (اتوماسیون).' } }]),
    is_active: 1,
  }, null);
  const appt = ctx.db.prepare("SELECT * FROM appointments WHERE status='pending' LIMIT 1").get();
  assert.ok(appt, 'نوبت در انتظار در داده نمونه موجود باشد');
  const r = await admin.postForm(`/admin/appointments/${appt.id}/transition`, { to: 'confirmed' }, '/admin/calendar');
  assert.equal(r.status, 302);
  assert.equal(ctx.db.prepare('SELECT status FROM appointments WHERE id=?').get(appt.id).status, 'confirmed');
  const runs = ctx.db.prepare('SELECT * FROM workflow_runs WHERE workflow_id=?').all(wfId);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].status, 'success');
});

test('وب‌هوک ناموفق با تأخیر پلکانی در صف دوباره تلاش می‌شود', async () => {
  const url = 'http://198.51.100.7/hook';   // TEST-NET-2: عمومی اما غیرقابل‌مسیریابی
  const wfId = A.createWorkflow(ctx.db, {
    name: 'وب‌هوک با تلاش مجدد', entity: 'contact', trigger_key: 'contact.created',
    conditions_json: '[]',
    actions_json: JSON.stringify([{ type: 'webhook', params: { url, retries: 2 } }]),
    is_active: 1,
  }, null);
  const id = C.createContact(ctx.db, { name: 'مخاطب وب‌هوک', email: `hook.${Date.now()}@test.local` }, null);
  A.setWebhookFetch(() => Promise.reject(new Error('boom')));
  const res = await A.trigger(ctx.db, { entityType: 'contact', event: 'created', entityId: id });
  const run = res.runs.find(r => r.workflowId === wfId);
  assert.equal(run.status, 'partial', 'اجرای نیمه‌موفق چون تلاش مجدد صف شده است');
  const q = ctx.db.prepare('SELECT * FROM workflow_queue WHERE workflow_id=?').all(wfId);
  assert.equal(q.length, 1);
  assert.equal(q[0].status, 'pending');
  assert.equal(q[0].attempts, 1);
  assert.match(q[0].last_error, /وب‌هوک/);
  assert.ok(Date.parse(q[0].execute_at) > Date.now(), 'زمان اجرا در آینده باشد');
  assert.ok(run.log.some(l => l.step === 'retry'), 'لاگ شامل مرحله تلاش مجدد باشد');

  // اجرای صف: تلاش دوم انجام و چون هنوز ناموفق است، تلاش سوم صف می‌شود
  ctx.db.prepare('UPDATE workflow_queue SET execute_at=? WHERE id=?').run(new Date(Date.now() - 1000).toISOString(), q[0].id);
  await A.runQueue(ctx.db);
  const items = ctx.db.prepare('SELECT * FROM workflow_queue WHERE workflow_id=? ORDER BY id').all(wfId);
  assert.equal(items.length, 2);
  assert.equal(items[0].status, 'failed');
  assert.equal(items[1].attempts, 2);

  // تلاش چهارم نباید صف شود: سقف retries=2 → حداکثر ۳ تلاش
  ctx.db.prepare('UPDATE workflow_queue SET execute_at=? WHERE id=?').run(new Date(Date.now() - 1000).toISOString(), items[1].id);
  await A.runQueue(ctx.db);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) c FROM workflow_queue WHERE workflow_id=?').get(wfId).c, 2);
  A.setWebhookFetch(null);
});

test('آدرس نامعتبر وب‌هوک (SSRF) اصلاً صف تلاش مجدد نمی‌شود', async () => {
  const wfId = A.createWorkflow(ctx.db, {
    name: 'وب‌هوک داخلی', entity: 'contact', trigger_key: 'contact.created',
    conditions_json: '[]',
    actions_json: JSON.stringify([{ type: 'webhook', params: { url: 'http://127.0.0.1:9/hook', retries: 3 } }]),
    is_active: 1,
  }, null);
  const id = C.createContact(ctx.db, { name: 'مخاطب SSRF', email: `ssrf.${Date.now()}@test.local` }, null);
  const res = await A.trigger(ctx.db, { entityType: 'contact', event: 'created', entityId: id });
  assert.equal(res.runs.find(r => r.workflowId === wfId).status, 'failed');
  assert.equal(ctx.db.prepare('SELECT COUNT(*) c FROM workflow_queue WHERE workflow_id=?').get(wfId).c, 0);
});

test('صف تأخیر: نمایش، اجرای فوری و لغو دستی از پنل مدیر', async () => {
  const wfId = A.createWorkflow(ctx.db, {
    name: 'تأخیر پنل صف', entity: 'contact', trigger_key: 'contact.created',
    conditions_json: '[]',
    actions_json: JSON.stringify([
      { type: 'wait', params: { minutes: 30 } },
      { type: 'log_activity', params: { kind: 'system', body: 'پس از تأخیر اجرا شد.' } },
    ]),
    is_active: 1,
  }, null);
  const id = C.createContact(ctx.db, { name: 'مخاطب صف', email: `queue.${Date.now()}@test.local` }, null);
  await A.trigger(ctx.db, { entityType: 'contact', event: 'created', entityId: id });
  const item = ctx.db.prepare('SELECT * FROM workflow_queue WHERE workflow_id=?').get(wfId);
  assert.ok(item, 'آیتم صف ساخته شود');

  const page = await admin.req('GET', '/automation/queue');
  assert.equal(page.status, 200);
  assert.match(page.text, /صف تأخیر/);
  assert.match(page.text, new RegExp(`/automation/queue/${item.id}/retry`));
  const stats = A.queueStats(ctx.db);
  assert.ok(stats.pending >= 1);

  // دسترسی غیرمدیر
  assert.equal((await doctor.req('GET', '/automation/queue')).status, 403);

  // لغو دستی
  const cancel = await admin.postForm(`/automation/queue/${item.id}/cancel`, {}, '/automation/queue');
  assert.equal(cancel.status, 302);
  assert.equal(ctx.db.prepare('SELECT status FROM workflow_queue WHERE id=?').get(item.id).status, 'failed');
  assert.match(ctx.db.prepare('SELECT last_error FROM workflow_queue WHERE id=?').get(item.id).last_error, /لغو دستی/);

  // بازپخش: دوباره در انتظار و آماده اجرا
  const retry = await admin.postForm(`/automation/queue/${item.id}/retry`, {}, '/automation/queue');
  assert.equal(retry.status, 302);
  const after = ctx.db.prepare('SELECT * FROM workflow_queue WHERE id=?').get(item.id);
  assert.equal(after.status, 'pending');
  assert.ok(Date.parse(after.execute_at) <= Date.now());
  const run = await A.runQueue(ctx.db);
  assert.equal(run.processed, 1);
  assert.equal(ctx.db.prepare('SELECT status FROM workflow_queue WHERE id=?').get(item.id).status, 'done');
});

test('قالب‌های کلینیکی: «پیگیری پس از ویزیت» و «خوش‌آمد حیوان جدید» معتبر و قابل اجرا هستند', async () => {
  const tplKeys = ['appointment_done_followup', 'animal_new_welcome'];
  for (const key of tplKeys) {
    const tpl = A.TEMPLATES.find(t => t.key === key);
    assert.ok(tpl, `قالب ${key} وجود دارد`);
    const v = A.validateWorkflowInput(A.templateToWorkflow(tpl));
    assert.ok(!v.error, v.error);
  }
  const tpl = A.TEMPLATES.find(t => t.key === 'animal_new_welcome');
  const wfId = A.createWorkflow(ctx.db, A.templateToWorkflow(tpl), null);
  const cust = ctx.db.prepare("SELECT id FROM users WHERE role='customer' ORDER BY id LIMIT 1").get();
  const info = ctx.db.prepare('INSERT INTO animals(customer_id,name,sex) VALUES(?,?,?)').run(cust.id, 'پنجی اتوماسیون', 'male');
  const animalId = Number(info.lastInsertRowid);
  const res = await A.trigger(ctx.db, { entityType: 'animal', event: 'created', entityId: animalId });
  const run = res.runs.find(r => r.workflowId === wfId);
  assert.equal(run.status, 'success');
  const tags = ctx.db.prepare("SELECT t.name FROM entity_tags et JOIN tags t ON t.id=et.tag_id WHERE et.entity_type='animal' AND et.entity_id=?").all(animalId).map(t => t.name);
  assert.ok(tags.includes('تازه'), 'برچسب «تازه» به حیوان خورده باشد');
  assert.ok(ctx.db.prepare("SELECT COUNT(*) c FROM activities WHERE entity_type='animal' AND entity_id=?").get(animalId).c >= 1);
});
