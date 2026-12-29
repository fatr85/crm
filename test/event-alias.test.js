import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { boot, userByEmail } from './helpers.js';
import { createWorkflow, emitEvent } from '../src/automation.js';
import * as B from '../src/booking.js';
import { getSettings } from '../src/db.js';
import { addDays, tehranDateStr } from '../src/time.js';

let ctx, adminUser, doctorUser, customerUser;
before(async () => {
  ctx = await boot({ seed: true });
  adminUser = userByEmail(ctx.db, 'admin@clinic.local');
  doctorUser = userByEmail(ctx.db, 'doctor@clinic.local');
  customerUser = userByEmail(ctx.db, 'customer@clinic.local');
});
after(async () => { await ctx.close(); });

test('رویداد appointment.booked هنگام رزرو اجرا می‌شود و نام قدیمی created همچنان سازگار است', async () => {
  const { db } = ctx;
  const settings = getSettings(db);
  const animal = db.prepare('SELECT * FROM animals WHERE customer_id=? AND deleted_at IS NULL LIMIT 1').get(customerUser.id);
  assert.ok(animal);
  const title = 'اعلان رویداد appointment.booked';
  const workflowId = createWorkflow(db, {
    name: 'رویداد رزرو با نام توافق‌شده', triggerEvent: 'appointment.booked',
    actions: [{ action_type: 'notify', config: { target: 'customer', title, body: 'نوبت ثبت شد' } }],
  });

  let slot = null;
  for (let i = 1; i <= 45 && !slot; i++) {
    const date = addDays(tehranDateStr(new Date()), i);
    const slots = B.freeSlots(db, doctorUser.id, date, settings);
    if (slots.length) slot = slots[0];
  }
  assert.ok(slot, 'اسلات آزاد برای رویداد رزرو پیدا شود');
  const appointment = B.createAppointment(db, settings, {
    actor: customerUser, doctorId: doctorUser.id, customerId: customerUser.id,
    animalId: animal.id, startsAtISO: slot.startsAt, bypassLimits: true,
  });
  await new Promise(resolve => setImmediate(resolve));

  assert.ok(db.prepare('SELECT 1 FROM notifications WHERE user_id=? AND title=?').get(customerUser.id, title));
  const run = db.prepare('SELECT * FROM workflow_runs WHERE workflow_id=? ORDER BY id DESC LIMIT 1').get(workflowId);
  assert.ok(run);
  assert.equal(run.entity_id, appointment.id);
  assert.equal(run.status, 'success');

  // نام قدیمی همچنان به عنوان alias پذیرفته می‌شود؛ نه اینکه ورک‌فلو‌های موجود از کار بیفتند.
  const legacyTitle = 'اعلان alias رویداد رزرو';
  const legacyId = createWorkflow(db, {
    name: 'ورک‌فلو قدیمی رزرو', triggerEvent: 'appointment.created',
    actions: [{ action_type: 'notify', config: { target: 'customer', title: legacyTitle, body: 'سازگار' } }],
  });
  const results = await emitEvent(db, 'appointment.booked', { appointmentId: appointment.id }, { actor: adminUser });
  assert.ok(results.some(r => r.workflowId === legacyId), 'نام قدیمی باید هنگام emit canonical هم اجرا شود');
  assert.ok(db.prepare('SELECT 1 FROM notifications WHERE user_id=? AND title=?').get(customerUser.id, legacyTitle));
});
