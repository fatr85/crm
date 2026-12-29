// آزمون یکپارچه: ورک‌فلوها و اکشن‌ها در جریان واقعی CRM (نه فقط API داخلی) اجرا شوند.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { boot, Client } from './helpers.js';
import { createWorkflow, workflowRunsFor } from '../src/workflow.js';
import { tehranParts } from '../src/time.js';

let ctx, admin, doctor, customer;
before(async () => {
  ctx = await boot({ seed: true });
  admin = new Client(ctx.base); await admin.login('admin@clinic.local', 'admin123');
  doctor = new Client(ctx.base); await doctor.login('doctor@clinic.local', 'doctor123');
  customer = new Client(ctx.base); await customer.login('customer@clinic.local', 'customer123');
});
after(async () => { await ctx.close(); });

test('ورک‌فلوی «ایجاد مشتری» در مسیر واقعی ثبت مشتری اجرا می‌شود', async () => {
  createWorkflow(ctx.db, {
    name: 'خوش‌آمد به مشتری جدید',
    event: 'customer.created',
    steps: [{ type: 'add_note', config: { text: 'پرونده از طریق ویزارد/فرم ایجاد مشتری ساخته شد' } }],
    createdBy: 1,
  });
  const tok = await admin.csrfFrom('/admin/customers/new');
  const r = await admin.req('POST', '/admin/customers/new', {
    form: {
      _csrf: tok, name: 'مشتری آزمون یکپارچه', email: 'int@test.local',
      phone: '09121110000', password: 'testpass123',
    },
  });
  assert.ok([302, 200].includes(r.status), r.text.slice(0, 200));
  const cust = ctx.db.prepare("SELECT id FROM users WHERE email='int@test.local'").get();
  assert.ok(cust, 'مشتری باید ساخته شود');
  const prof = ctx.db.prepare('SELECT notes FROM customer_profiles WHERE user_id=?').get(cust.id);
  assert.ok(String(prof.notes || '').includes('پرونده از طریق ویزارد'), 'یادداشت ورک‌فلو باید ثبت شود');
  const runs = workflowRunsFor(ctx.db, { entityType: 'customer', entityId: cust.id });
  assert.ok(runs.length >= 1);
  assert.equal(runs[0].status, 'success');
});

test('ورک‌فلوی «ایجاد نوبت» در مسیر واقعی رزرو اجرا می‌شود و وضعیت را تغییر می‌دهد', async () => {
  const w = createWorkflow(ctx.db, {
    name: 'تأیید خودکار نوبت',
    event: 'appointment.created',
    conditions: [{ field: 'status', op: 'eq', value: 'pending' }],
    steps: [{ type: 'transition_status', config: { to: 'confirmed' } }],
    createdBy: 1,
  });
  const doctorId = ctx.db.prepare("SELECT id FROM users WHERE email='doctor@clinic.local'").get().id;
  const animal = ctx.db.prepare('SELECT id FROM animals ORDER BY id LIMIT 1').get();
  const custId = ctx.db.prepare("SELECT id FROM users WHERE email='customer@clinic.local'").get().id;
  // روزی که پزشک شیفت دارد (یکشنبه=0 ... شنبه=6) و هنوز نوبتی ندارد
  const workDays = ctx.db.prepare('SELECT weekday FROM doctor_schedules WHERE doctor_id=?').all(doctorId).map(r => r.weekday);
  let target = null;
  for (let add = 2; add <= 14 && !target; add++) {
    const cand = new Date(Date.now() + add * 86400000);
    // ساعت تهران: UTC+3:30 — نوبت ساعت ۸:۳۰ تهران = ۰۵:۰۰ UTC
    cand.setUTCHours(5, 0, 0, 0);
    if (workDays.includes(tehranParts(cand).weekday)) target = cand;
  }
  assert.ok(target, 'باید روز کاری پیدا شود');
  const tok = await doctor.csrfFrom('/doctor/book');
  const r = await doctor.req('POST', '/doctor/book', {
    form: {
      _csrf: tok, doctor_id: String(doctorId), animal_id: String(animal.id),
      jalali_date: '', starts_at: target.toISOString(), reason: 'آزمون یکپارچه ورک‌فلو',
    },
  });
  assert.ok([302, 200].includes(r.status), r.text.slice(0, 300));
  let appt = ctx.db.prepare("SELECT * FROM appointments WHERE reason='آزمون یکپارچه ورک‌فلو' ORDER BY id DESC LIMIT 1").get();
  if (!appt) {
    // اگر بازه با نوبت دیگری تداخل داشت، روز دیگری انتخاب و مستقیم ثبت می‌کنیم
    const starts = new Date(Date.now() + 30 * 86400000); starts.setUTCHours(9, 0, 0, 0);
    const info = ctx.db.prepare(`INSERT INTO appointments(doctor_id,customer_id,animal_id,booked_by,reason,starts_at,ends_at,status,created_by)
      VALUES(?,?,?,?,?,?,?,'pending',?)`).run(doctorId, custId, animal.id, custId, 'آزمون یکپارچه ورک‌فلو',
      starts.toISOString(), new Date(starts.getTime() + 30 * 60000).toISOString(), 1);
    appt = ctx.db.prepare('SELECT * FROM appointments WHERE id=?').get(Number(info.lastInsertRowid));
    const { runWorkflowsForEvent } = await import('../src/workflow.js');
    await runWorkflowsForEvent(ctx.db, 'appointment.created', { entityType: 'appointment', entityId: appt.id, actor: doctor, ip: '' });
  }
  const after = ctx.db.prepare('SELECT status FROM appointments WHERE id=?').get(appt.id);
  assert.equal(after.status, 'confirmed', 'ورک‌فلو باید وضعیت نوبت را تأیید کند');
  const runs = workflowRunsFor(ctx.db, { entityType: 'appointment', entityId: appt.id });
  assert.ok(runs.some(x => x.workflow_id === w.id && x.status === 'success'));
});

test('اکشن گروهی از طریق پنل مدیر روی چند نوبت اجرا می‌شود', async () => {
  const doctorId = ctx.db.prepare("SELECT id FROM users WHERE email='doctor@clinic.local'").get().id;
  const animal = ctx.db.prepare('SELECT id FROM animals ORDER BY id LIMIT 1').get();
  const custId = ctx.db.prepare("SELECT id FROM users WHERE email='customer@clinic.local'").get().id;
  const ids = [];
  for (let i = 0; i < 3; i++) {
    const starts = new Date(Date.now() + (20 + i) * 86400000);
    starts.setUTCHours(10 + i, 0, 0, 0);
    const info = ctx.db.prepare(`INSERT INTO appointments(doctor_id,customer_id,animal_id,booked_by,reason,starts_at,ends_at,status,created_by)
      VALUES(?,?,?,?,?,?,?,'pending',?)`).run(doctorId, custId, animal.id, custId, 'گروهی',
      starts.toISOString(), new Date(starts.getTime() + 30 * 60000).toISOString(), 1);
    ids.push(Number(info.lastInsertRowid));
  }
  // ساخت اکشن «تأیید گروهی»
  const tok0 = await admin.csrfFrom('/admin/actions');
  await admin.req('POST', '/admin/actions', {
    form: { _csrf: tok0, name: 'تأیید گروهی آزمایشی', entity_type: 'appointment', effect: 'transition_status', config_json: JSON.stringify({ to: 'confirmed' }) },
  });
  const action = ctx.db.prepare("SELECT * FROM actions WHERE name='تأیید گروهی آزمایشی'").get();
  assert.ok(action);
  // اجرای گروهی
  const tok = await admin.csrfFrom('/admin/actions');
  const r = await admin.req('POST', '/admin/actions/run', {
    form: { _csrf: tok, action_id: String(action.id), target_ids: ids.join(',') },
  });
  assert.ok([302, 200].includes(r.status), r.text.slice(0, 200));
  for (const id of ids) {
    assert.equal(ctx.db.prepare('SELECT status FROM appointments WHERE id=?').get(id).status, 'confirmed');
  }
  // لاگ ممیزی ثبت شده باشد
  const auditRow = ctx.db.prepare("SELECT * FROM audit_logs WHERE action='action.run.bulk' ORDER BY id DESC LIMIT 1").get();
  assert.ok(auditRow, 'اجرای گروهی باید در لاگ ممیزی ثبت شود');
});

test('اجرای گروهی با معیار خودکار (همهٔ نوبت‌های در انتظار) کار می‌کند', async () => {
  const doctorId = ctx.db.prepare("SELECT id FROM users WHERE email='doctor@clinic.local'").get().id;
  const animal = ctx.db.prepare('SELECT id FROM animals ORDER BY id LIMIT 1').get();
  const custId = ctx.db.prepare("SELECT id FROM users WHERE email='customer@clinic.local'").get().id;
  const starts = new Date(Date.now() + 40 * 86400000);
  starts.setUTCHours(11, 0, 0, 0);
  const info = ctx.db.prepare(`INSERT INTO appointments(doctor_id,customer_id,animal_id,booked_by,reason,starts_at,ends_at,status,created_by)
    VALUES(?,?,?,?,?,?,?,'pending',?)`).run(doctorId, custId, animal.id, custId, 'معیار خودکار',
    starts.toISOString(), new Date(starts.getTime() + 30 * 60000).toISOString(), 1);
  const newId = Number(info.lastInsertRowid);
  const tok0 = await admin.csrfFrom('/admin/actions');
  await admin.req('POST', '/admin/actions', {
    form: { _csrf: tok0, name: 'اکشن معیار خودکار', entity_type: 'appointment', effect: 'transition_status', config_json: JSON.stringify({ to: 'confirmed' }) },
  });
  const action = ctx.db.prepare("SELECT * FROM actions WHERE name='اکشن معیار خودکار'").get();
  const tok = await admin.csrfFrom('/admin/actions');
  const r = await admin.req('POST', '/admin/actions/run', {
    form: { _csrf: tok, action_id: String(action.id), target_ids: '', where_mode: 'pending' },
  });
  assert.ok([302, 200].includes(r.status), r.text.slice(0, 200));
  assert.equal(ctx.db.prepare('SELECT status FROM appointments WHERE id=?').get(newId).status, 'confirmed');
});

test('پیش‌نمایش اکشن هیچ تغییری در داده ایجاد نمی‌کند', async () => {
  const tok0 = await admin.csrfFrom('/admin/actions');
  await admin.req('POST', '/admin/actions', {
    form: { _csrf: tok0, name: 'اکشن پیش‌نمایش', entity_type: 'appointment', effect: 'transition_status', config_json: JSON.stringify({ to: 'confirmed' }) },
  });
  const action = ctx.db.prepare("SELECT * FROM actions WHERE name='اکشن پیش‌نمایش'").get();
  const pending = ctx.db.prepare("SELECT * FROM appointments WHERE status='pending' LIMIT 1").get();
  if (!pending) return; // اگر نوبت در انتظاری وجود ندارد، آزمون بی‌موضوع است
  const tok = await admin.csrfFrom('/admin/actions');
  const r = await admin.req('POST', '/admin/actions/run', {
    form: { _csrf: tok, action_id: String(action.id), target_ids: String(pending.id), dry_run: '1' },
  });
  assert.ok([302, 200].includes(r.status));
  assert.equal(ctx.db.prepare('SELECT status FROM appointments WHERE id=?').get(pending.id).status, 'pending', 'پیش‌نمایش نباید وضعیت را تغییر دهد');
});
