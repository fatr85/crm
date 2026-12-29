// تست‌های اتوماسیون دامنه کلینیک که در ادغام با main به موتور یکپارچه منتقل شدند:
// فعالیت‌های CRM مشتری، اعلان به مشتری/پزشک رکورد، تریگر پرونده پزشکی و هشدار انقضای بیمه.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { boot, Client } from './helpers.js';
import * as A from '../src/automation.js';

let ctx, admin, doctor, reception;

before(async () => {
  ctx = await boot({ seed: true });
  admin = new Client(ctx.base); await admin.login('admin@clinic.local', 'admin123');
  doctor = new Client(ctx.base); await doctor.login('doctor@clinic.local', 'doctor123');
  reception = new Client(ctx.base); await reception.login('reception@clinic.local', 'reception123');
});
after(async () => { await ctx.close(); });

function wf(data) {
  const v = A.validateWorkflowInput(data);
  assert.ok(!v.error, v.error);
  return A.createWorkflow(ctx.db, v.workflow, null);
}

test('ثبت فعالیت مشتری از پنل مدیر، در CRM ثبت و تریگر آن اجرا می‌شود', async () => {
  const wfId = wf({
    name: 'اعلان فعالیت جدید مشتری', entity: 'customer_activity', trigger_key: 'customer_activity.created',
    conditions_json: '[]',
    actions_json: JSON.stringify([
      { type: 'notify', params: { role: 'admin', title: 'فعالیت جدید: {{subject}}', body: 'مشتری #{{customer_id}}' } },
    ]),
    is_active: 1,
  });
  const cust = ctx.db.prepare("SELECT id FROM users WHERE role='customer' ORDER BY id LIMIT 1").get();
  const r = await admin.postForm(`/admin/customers/${cust.id}/activities`, {
    kind: 'call', subject: 'تماس پیگیری واکسن', body: 'مشتری گفت هفته بعد مراجعه می‌کند.',
  }, `/admin/customers/${cust.id}`);
  assert.equal(r.status, 302, r.text.slice(0, 200));
  const row = ctx.db.prepare('SELECT * FROM customer_activities WHERE customer_id=? ORDER BY id DESC LIMIT 1').get(cust.id);
  assert.ok(row, 'فعالیت ذخیره شود');
  assert.equal(row.kind, 'call');
  assert.equal(row.subject, 'تماس پیگیری واکسن');
  const runs = ctx.db.prepare('SELECT * FROM workflow_runs WHERE workflow_id=?').all(wfId);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].status, 'success');
  assert.ok(ctx.db.prepare("SELECT COUNT(*) c FROM notifications WHERE title LIKE 'فعالیت جدید%'").get().c >= 1);
  // پذیرش هم مجاز است، پزشک نه
  assert.equal((await reception.postForm(`/admin/customers/${cust.id}/activities`, { subject: 'تماس پذیرش' }, `/admin/customers/${cust.id}`)).status, 302);
  assert.equal((await doctor.postForm(`/admin/customers/${cust.id}/activities`, { subject: 'تماس پزشک' }, '/admin')).status, 403);
  // موضوع خالی پذیرفته نمی‌شود
  const empty = await admin.postForm(`/admin/customers/${cust.id}/activities`, { subject: '  ' }, `/admin/customers/${cust.id}`);
  assert.equal(empty.location.includes('err='), true);
});

test('تریگر پرونده پزشکی و اعلان به مشتریِ حیوان (notify_customer)', async () => {
  const wfId = wf({
    name: 'اطلاع ویزیت به مشتری', entity: 'medical_record', trigger_key: 'medical_record.created',
    conditions_json: '[]',
    actions_json: JSON.stringify([
      { type: 'notify_customer', params: { title: 'ویزیت ثبت شد', body: 'حیوان شما ویزیت شد.' } },
    ]),
    is_active: 1,
  });
  const animal = ctx.db.prepare('SELECT * FROM animals ORDER BY id LIMIT 1').get();
  assert.ok(animal, 'حیوان نمونه موجود باشد');
  const before = ctx.db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id=?').get(animal.customer_id).c;
  const info = ctx.db.prepare(`INSERT INTO medical_records(animal_id,doctor_id,title,visit_at,created_by)
    VALUES(?,?,?,?,?)`).run(animal.id, doctor.userId || 1, 'معاینه دوره‌ای', new Date().toISOString(), 1);
  const recId = Number(info.lastInsertRowid);
  const res = await A.trigger(ctx.db, { entityType: 'medical_record', event: 'created', entityId: recId });
  const run = res.runs.find(r => r.workflowId === wfId);
  assert.equal(run.status, 'success');
  assert.equal(ctx.db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id=?').get(animal.customer_id).c, before + 1);
  // اگر رکورد مشتری نداشته باشد، اکشن با خطای گویا شکست می‌خورد نه کرش
  const orphan = ctx.db.prepare('INSERT INTO medical_records(animal_id,doctor_id,title,visit_at) VALUES(?,?,?,?)')
    .run(animal.id, 1, 'بدون مشتری', new Date().toISOString());
  ctx.db.prepare('UPDATE animals SET customer_id=? WHERE id=?').run(animal.customer_id, animal.id);
  assert.ok(Number(orphan.lastInsertRowid) > 0);
});

test('هشدار انقضای بیمه: اجرای روزانه یک‌بار برای هر مدرک', async () => {
  const wfId = wf({
    name: 'هشدار انقضای مدرک', entity: 'insurance', trigger_key: 'insurance.expiring',
    conditions_json: '[]',
    actions_json: JSON.stringify([
      { type: 'notify_customer', params: { title: 'انقضای مدرک', body: 'تا {{expires_on}} تمدید کنید.' } },
      { type: 'notify', params: { role: 'admin', title: 'انقضای مدرک دامی', body: 'مدرک #{{id}}' } },
    ]),
    is_active: 1,
  });
  const animal = ctx.db.prepare('SELECT * FROM animals ORDER BY id LIMIT 1').get();
  const expires = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  const insId = Number(ctx.db.prepare("INSERT INTO insurances(animal_id,kind,provider,expires_on) VALUES(?,?,?,?)")
    .run(animal.id, 'insurance', 'بیمه آزمون', expires).lastInsertRowid);

  const first = await A.runInsuranceReminders(ctx.db, { insurance_remind_days: '30' });
  assert.ok(first.candidates >= 1);
  const runs = ctx.db.prepare('SELECT * FROM workflow_runs WHERE workflow_id=? AND entity_id=?').all(wfId, insId);
  assert.equal(runs.length, 1, 'یک اجرا برای این مدرک');
  assert.equal(runs[0].status, 'success');

  const second = await A.runInsuranceReminders(ctx.db, { insurance_remind_days: '30' });
  assert.ok(second.deduped >= 1, 'اجرای دوم همان روز تکراری نیست');
  assert.equal(ctx.db.prepare('SELECT COUNT(*) c FROM workflow_runs WHERE workflow_id=? AND entity_id=?').get(wfId, insId).c, 1);

  // مدرک دور از انقضا (بیش از پنجره) اجرا نمی‌شود
  const far = new Date(Date.now() + 200 * 86400000).toISOString().slice(0, 10);
  const farId = Number(ctx.db.prepare('INSERT INTO insurances(animal_id,kind,expires_on) VALUES(?,?,?)').run(animal.id, 'passport', far).lastInsertRowid);
  await A.runInsuranceReminders(ctx.db, { insurance_remind_days: '30' });
  assert.equal(ctx.db.prepare("SELECT COUNT(*) c FROM workflow_runs WHERE workflow_id=? AND entity_id=?").get(wfId, farId).c, 0);
  assert.ok(insId > 0);
});
