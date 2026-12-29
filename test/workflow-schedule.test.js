// آزمون زمان‌بندی ورک‌فلو: قاعده‌ای که در ساعت/فاصلهٔ مشخص اجرا می‌شود (از طریق Cron).
// منبع زمان به‌صورت تزریق‌پذیر است تا آزمون قطعی و بدون انتظار باشد.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { boot, Client } from './helpers.js';
import {
  SCHEDULE_KINDS, createWorkflow, listWorkflows, getWorkflow, updateWorkflow,
  dueWorkflows, markWorkflowRun, parseSchedule, describeSchedule, workflowRunsFor,
  runWorkflowsForEvent,
} from '../src/workflow.js';

let ctx, admin, doctor;
before(async () => {
  ctx = await boot({ seed: true });
  admin = new Client(ctx.base); await admin.login('admin@clinic.local', 'admin123');
  doctor = new Client(ctx.base); await doctor.login('doctor@clinic.local', 'doctor123');
});
after(async () => { await ctx.close(); });

// ---------- ساخت قاعدهٔ زمان‌بندی‌شده ----------

test('ایجاد ورک‌فلوی زمان‌بندی‌شده با نوع daily و ساعت مشخص', async () => {
  const w = createWorkflow(ctx.db, {
    name: 'یادآوری روزانه',
    event: 'scheduled.daily',
    schedule: { kind: 'daily', time: '08:00' },
    steps: [{ type: 'notify', config: { title: 'یادآوری', body: 'گزارش روزانه آماده است' } }],
    createdBy: 1,
  });
  assert.ok(w.id > 0);
  assert.equal(w.schedule_kind, 'daily');
  assert.equal(w.schedule_time, '08:00');
  assert.equal(w.event, 'scheduled.daily');
});

test('ایجاد ورک‌فلوی زمان‌بندی‌شده با نوع interval و فاصلهٔ دقیقه', async () => {
  const w = createWorkflow(ctx.db, {
    name: 'بررسی هر ۳۰ دقیقه',
    event: 'scheduled.interval',
    schedule: { kind: 'interval', minutes: 30 },
    steps: [{ type: 'notify', config: { title: 'تیک', body: 'بررسی دوره‌ای' } }],
    createdBy: 1,
  });
  assert.equal(w.schedule_kind, 'interval');
  assert.equal(w.schedule_interval_minutes, 30);
});

test('ساعت نامعتبر در زمان‌بندی رد می‌شود', async () => {
  assert.throws(() => createWorkflow(ctx.db, {
    name: 'ساعت بد', event: 'scheduled.daily', schedule: { kind: 'daily', time: '25:99' },
    steps: [{ type: 'notify', config: { title: 'x' } }], createdBy: 1,
  }), /ساعت/);
});

test('فاصلهٔ نامعتبر در زمان‌بندی رد می‌شود', async () => {
  assert.throws(() => createWorkflow(ctx.db, {
    name: 'فاصله بد', event: 'scheduled.interval', schedule: { kind: 'interval', minutes: 0 },
    steps: [{ type: 'notify', config: { title: 'x' } }], createdBy: 1,
  }), /فاصله/);
});

test('نوع زمان‌بندی ناشناخته رد می‌شود', async () => {
  assert.throws(() => createWorkflow(ctx.db, {
    name: 'نوع بد', event: 'scheduled.daily', schedule: { kind: 'hourly', time: '08:00' },
    steps: [{ type: 'notify', config: { title: 'x' } }], createdBy: 1,
  }), /زمان‌بند/);
});

test('ورک‌فلوی زمان‌بندی‌شده باید رویداد scheduled.* داشته باشد', async () => {
  assert.throws(() => createWorkflow(ctx.db, {
    name: 'رویداد نامتناسب', event: 'appointment.created', schedule: { kind: 'daily', time: '08:00' },
    steps: [{ type: 'notify', config: { title: 'x' } }], createdBy: 1,
  }), /رویداد/);
});

test('رویداد scheduled.* بدون زمان‌بندی رد می‌شود', async () => {
  assert.throws(() => createWorkflow(ctx.db, {
    name: 'بدون زمان‌بندی', event: 'scheduled.daily',
    steps: [{ type: 'notify', config: { title: 'x' } }], createdBy: 1,
  }), /زمان‌بند/);
});

// ---------- parseSchedule ----------

test('parseSchedule انواع daily و interval را درست تفسیر می‌کند', async () => {
  const d = parseSchedule({ kind: 'daily', time: '08:30' });
  assert.equal(d.kind, 'daily');
  assert.equal(d.hour, 8);
  assert.equal(d.minute, 30);
  const i = parseSchedule({ kind: 'interval', minutes: 45 });
  assert.equal(i.kind, 'interval');
  assert.equal(i.minutes, 45);
});

test('parseSchedule برای مقدار نامعتبر null برمی‌گرداند', async () => {
  assert.equal(parseSchedule(null), null);
  assert.equal(parseSchedule({ kind: 'daily', time: '8am' }), null);
  assert.equal(parseSchedule({ kind: 'interval', minutes: -5 }), null);
});

test('describeSchedule توضیح فارسی قابل فهم می‌دهد', async () => {
  const d = describeSchedule({ kind: 'daily', time: '08:30' });
  assert.ok(d.includes('۰۸:۳۰') || d.includes('08:30'), d);
  const i = describeSchedule({ kind: 'interval', minutes: 30 });
  assert.ok(i.includes('۳۰') || i.includes('30'), i);
});

// ---------- dueWorkflows ----------

test('dueWorkflows قاعدهٔ روزانه را فقط پس از رسیدن به ساعت اجرا برمی‌گرداند', async () => {
  const w = createWorkflow(ctx.db, {
    name: 'ساعت ۸ صبح', event: 'scheduled.daily', schedule: { kind: 'daily', time: '08:00' },
    steps: [{ type: 'notify', config: { title: 'x' } }], createdBy: 1,
  });
  const early = dueWorkflows(ctx.db, { now: new Date('2026-12-29T00:30:00Z') });  // ۰۴:۰۰ تهران
  const late = dueWorkflows(ctx.db, { now: new Date('2026-12-29T05:00:00Z') });   // ۰۸:۳۰ تهران
  assert.ok(!early.some(x => x.id === w.id), 'قبل از ساعت نباید اجرا شود');
  assert.ok(late.some(x => x.id === w.id), 'بعد از ساعت باید اجرا شود');
});

test('dueWorkflows قاعدهٔ بازه‌ای را پس از گذشت فاصله برمی‌گرداند', async () => {
  const w = createWorkflow(ctx.db, {
    name: 'هر ۶۰ دقیقه', event: 'scheduled.interval', schedule: { kind: 'interval', minutes: 60 },
    steps: [{ type: 'notify', config: { title: 'x' } }], createdBy: 1,
  });
  const t0 = new Date('2026-12-29T00:00:00Z');
  // اولین اجرا بلافاصله پس از ساخت (بدون اجرای قبلی)
  const first = dueWorkflows(ctx.db, { now: t0 });
  assert.ok(first.some(x => x.id === w.id));
  markWorkflowRun(ctx.db, w.id, { now: t0 });
  // بلافاصله بعد نباید دوباره اجرا شود
  const again = dueWorkflows(ctx.db, { now: new Date(t0.getTime() + 5 * 60000) });
  assert.ok(!again.some(x => x.id === w.id), 'نباید زودتر از فاصله اجرا شود');
  // پس از گذشت فاصله باید اجرا شود
  const later = dueWorkflows(ctx.db, { now: new Date(t0.getTime() + 61 * 60000) });
  assert.ok(later.some(x => x.id === w.id));
});

test('قاعدهٔ غیرفعال در dueWorkflows برنمی‌گردد', async () => {
  const w = createWorkflow(ctx.db, {
    name: 'غیرفعال', event: 'scheduled.daily', schedule: { kind: 'daily', time: '08:00' },
    steps: [{ type: 'notify', config: { title: 'x' } }], createdBy: 1,
  });
  updateWorkflow(ctx.db, w.id, { isActive: false });
  const res = dueWorkflows(ctx.db, { now: new Date('2026-12-29T05:00:00Z') });
  assert.ok(!res.some(x => x.id === w.id));
});

test('یک قاعده در هر چرخه فقط یک‌بار برگردانده می‌شود', async () => {
  const w = createWorkflow(ctx.db, {
    name: 'یکتا', event: 'scheduled.daily', schedule: { kind: 'daily', time: '08:00' },
    steps: [{ type: 'notify', config: { title: 'x' } }], createdBy: 1,
  });
  const res = dueWorkflows(ctx.db, { now: new Date('2026-12-29T05:00:00Z') }); // ۰۸:۳۰ تهران
  assert.equal(res.filter(x => x.id === w.id).length, 1);
});

test('اجرای یک قاعدهٔ زمان‌بندی‌شده گام‌ها را اجرا و تاریخچه ثبت می‌کند', async () => {
  const cust = ctx.db.prepare("SELECT id FROM users WHERE role='customer' LIMIT 1").get();
  const w = createWorkflow(ctx.db, {
    name: 'گزارش روزانه',
    event: 'scheduled.daily',
    schedule: { kind: 'daily', time: '08:00' },
    conditions: [{ field: 'id', op: 'eq', value: cust.id }],
    steps: [{ type: 'add_note', config: { text: 'گزارش روزانه تولید شد' } }],
    createdBy: 1,
  });
  const now = new Date('2026-12-29T05:00:00Z'); // ۰۸:۳۰ تهران
  const due = dueWorkflows(ctx.db, { now });
  const target = due.find(x => x.id === w.id);
  assert.ok(target);
  const res = await runWorkflowsForEvent(ctx.db, 'scheduled.daily', {
    entityType: 'customer', entityId: cust.id, actor: { id: 1, role: 'admin' }, ip: '', settings: {},
  });
  const run = res.find(r => r.workflow_id === w.id);
  assert.equal(run.status, 'success', run.error || '');
  const prof = ctx.db.prepare('SELECT notes FROM customer_profiles WHERE user_id=?').get(cust.id);
  assert.ok(String(prof.notes).includes('گزارش روزانه'));
  markWorkflowRun(ctx.db, w.id, { now });
  const runs = workflowRunsFor(ctx.db, { workflowId: w.id });
  assert.ok(runs.length >= 1);
});

test('قواعد روزانه در روز جدید دوباره اجرا می‌شوند', async () => {
  const w = createWorkflow(ctx.db, {
    name: 'هر روز ساعت ۸', event: 'scheduled.daily', schedule: { kind: 'daily', time: '08:00' },
    steps: [{ type: 'notify', config: { title: 'x' } }], createdBy: 1,
  });
  const day1 = new Date('2026-12-29T05:00:00Z'); // ۰۸:۳۰ تهران
  markWorkflowRun(ctx.db, w.id, { now: day1 });
  const sameDay = dueWorkflows(ctx.db, { now: new Date('2026-12-29T05:30:00Z') });
  assert.ok(!sameDay.some(x => x.id === w.id), 'در همان روز نباید دوباره اجرا شود');
  const day2 = dueWorkflows(ctx.db, { now: new Date('2026-12-30T05:00:00Z') });
  assert.ok(day2.some(x => x.id === w.id), 'روز بعد باید اجرا شود');
});

// ---------- HTTP ----------

test('پنل ورک‌فلو فرم زمان‌بندی را نشان می‌دهد', async () => {
  const r = await admin.req('GET', '/admin/workflows');
  assert.equal(r.status, 200);
  assert.ok(r.text.includes('زمان‌بند'));
});

test('ایجاد ورک‌فلوی زمان‌بندی‌شده از طریق HTTP ثبت می‌شود', async () => {
  const tok = await admin.csrfFrom('/admin/workflows');
  const r = await admin.req('POST', '/admin/workflows', {
    form: {
      _csrf: tok, name: 'گزارش ساعت ۸', event: 'scheduled.daily',
      schedule_kind: 'daily', schedule_time: '08:00',
      steps_json: JSON.stringify([{ type: 'notify', config: { title: 'گزارش', body: 'آماده شد' } }]),
    },
  });
  assert.ok([302, 200].includes(r.status), r.text.slice(0, 200));
  const row = ctx.db.prepare("SELECT * FROM workflows WHERE name='گزارش ساعت ۸'").get();
  assert.ok(row);
  assert.equal(row.schedule_kind, 'daily');
  assert.equal(row.schedule_time, '08:00');
});

test('ایجاد ورک‌فلوی بازه‌ای از طریق HTTP ثبت می‌شود', async () => {
  const tok = await admin.csrfFrom('/admin/workflows');
  const r = await admin.req('POST', '/admin/workflows', {
    form: {
      _csrf: tok, name: 'هر ۱۵ دقیقه', event: 'scheduled.interval',
      schedule_kind: 'interval', schedule_interval_minutes: '15',
      steps_json: JSON.stringify([{ type: 'notify', config: { title: 'تیک', body: 'ok' } }]),
    },
  });
  assert.ok([302, 200].includes(r.status));
  const row = ctx.db.prepare("SELECT * FROM workflows WHERE name='هر ۱۵ دقیقه'").get();
  assert.ok(row);
  assert.equal(row.schedule_interval_minutes, 15);
});

test('ایجاد ورک‌فلوی نامعتبر از طریق HTTP خطای فارسی می‌دهد', async () => {
  const tok = await admin.csrfFrom('/admin/workflows');
  const r = await admin.req('POST', '/admin/workflows', {
    form: {
      _csrf: tok, name: 'زمان‌بندی بد', event: 'scheduled.daily', schedule_kind: 'daily', schedule_time: '99:99',
      steps_json: JSON.stringify([{ type: 'notify', config: { title: 'x' } }]),
    },
  });
  assert.ok([302, 400].includes(r.status));
  assert.ok(!ctx.db.prepare("SELECT * FROM workflows WHERE name='زمان‌بندی بد'").get());
});

test('پزشک به پنل ورک‌فلو دسترسی ندارد', async () => {
  const r = await doctor.req('GET', '/admin/workflows');
  assert.equal(r.status, 403);
});
