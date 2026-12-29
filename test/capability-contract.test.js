import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { boot, Client, userByEmail } from './helpers.js';
import { setCapability } from '../src/capabilities.js';
import { createWorkflow, getWorkflow, runWorkflow } from '../src/automation.js';
import * as B from '../src/booking.js';
import { getSettings } from '../src/db.js';
import { addDays, fromTehranDateTime, parseJalaliInput, tehranDateStr } from '../src/time.js';

let ctx, adminUser, doctorUser, customerUser;
before(async () => {
  ctx = await boot({ seed: true });
  adminUser = userByEmail(ctx.db, 'admin@clinic.local');
  doctorUser = userByEmail(ctx.db, 'doctor@clinic.local');
  customerUser = userByEmail(ctx.db, 'customer@clinic.local');
});
after(async () => { await ctx.close(); });

test('غیرفعال‌بودن رزرو آنلاین در لایه سرویس هم از ایجاد نوبت مشتری جلوگیری می‌کند', () => {
  const { db } = ctx;
  const animal = db.prepare("SELECT * FROM animals WHERE customer_id=? AND deleted_at IS NULL LIMIT 1").get(customerUser.id);
  const settings = getSettings(db);
  let slot = null;
  for (let i = 1; i <= 30 && !slot; i++) {
    const date = addDays(tehranDateStr(new Date()), i);
    const slots = B.freeSlots(db, doctorUser.id, date, settings);
    if (slots.length) slot = slots[0];
  }
  assert.ok(slot, 'یک اسلات آزاد برای تست پیدا شود');
  setCapability(db, 'online_booking', false, adminUser);
  let createdId = null;
  try {
    assert.throws(() => {
      const created = B.createAppointment(db, settings, {
        actor: customerUser, doctorId: doctorUser.id, customerId: customerUser.id,
        animalId: animal.id, startsAtISO: slot.startsAt, bypassLimits: true,
      });
      createdId = created.id;
    }, /رزرو آنلاین|غیرفعال/);
  } finally {
    if (createdId) db.prepare('DELETE FROM appointments WHERE id=?').run(createdId);
    setCapability(db, 'online_booking', true, adminUser);
  }
});

test('سری واکسن هنگام غیرفعال‌بودن نوبت‌دهی قبل از ایجاد رکورد رد می‌شود', () => {
  const { db } = ctx;
  const animal = db.prepare("SELECT * FROM animals WHERE customer_id=? AND deleted_at IS NULL LIMIT 1").get(customerUser.id);
  const before = db.prepare('SELECT COUNT(*) c FROM appointment_series').get().c;
  setCapability(db, 'appointments', false, adminUser);
  try {
    assert.throws(() => B.createVaccineSeries(db, getSettings(db), {
      actor: adminUser, doctorId: doctorUser.id, customerId: customerUser.id, animalId: animal.id,
      vaccineTypeId: null, intervalType: 'monthly', intervalDays: 30,
      firstStartsAtISO: fromTehranDateTime(addDays(tehranDateStr(new Date()), 40), '10:00').toISOString(), count: 1,
    }), /نوبت‌دهی|غیرفعال/);
    assert.equal(db.prepare('SELECT COUNT(*) c FROM appointment_series').get().c, before);
  } finally { setCapability(db, 'appointments', true, adminUser); }
});

test('اجرای مستقیم ورک‌فلو وقتی قابلیت workflows غیرفعال است اکشن نمی‌سازد', async () => {
  const { db } = ctx;
  const title = 'نباید با قابلیت خاموش اجرا شود';
  const id = createWorkflow(db, {
    name: 'تست قابلیت workflow', triggerEvent: 'customer.created',
    actions: [{ action_type: 'notify', config: { target: 'customer', title, body: 'x' } }],
  });
  setCapability(db, 'workflows', false, adminUser);
  try {
    const result = await runWorkflow(db, getWorkflow(db, id), 'customer.created', { customerId: customerUser.id }, { actor: adminUser });
    assert.equal(result.skipped, true);
    assert.equal(db.prepare('SELECT 1 FROM notifications WHERE title=?').get(title), undefined);
    assert.equal(db.prepare('SELECT run_count FROM workflows WHERE id=?').get(id).run_count, 0);
  } finally {
    setCapability(db, 'workflows', true, adminUser);
    db.prepare('DELETE FROM workflows WHERE id=?').run(id);
  }
});

test('موعد Todo در فرم شمسی دریافت و به ISO گریگوری ذخیره می‌شود', async () => {
  const { db } = ctx;
  const admin = new Client(ctx.base);
  await admin.login('admin@clinic.local', 'admin123');
  const jalaliDate = '1405/10/06';
  const response = await admin.postForm('/admin/automation/new', {
    name: 'Todo با موعد شمسی', trigger_event: 'customer.created',
    action_type_1: 'todo', action_target_1: 'admin', action_title_1: 'پیگیری شمسی',
    action_due_at_1: jalaliDate,
  }, '/admin/automation/new');
  assert.equal(response.status, 302, response.text.slice(0, 300));
  const workflow = db.prepare("SELECT * FROM workflows WHERE name='Todo با موعد شمسی'").get();
  assert.ok(workflow);
  const action = db.prepare('SELECT * FROM workflow_actions WHERE workflow_id=?').get(workflow.id);
  const config = JSON.parse(action.config_json);
  const gregorian = parseJalaliInput(jalaliDate);
  assert.ok(gregorian);
  assert.equal(config.due_at, fromTehranDateTime(gregorian, '12:00').toISOString());
  const edit = await admin.req('GET', `/admin/automation/${workflow.id}/edit`);
  assert.equal(edit.status, 200);
  assert.match(edit.text, /value="1405\/10\/06"/);
});
