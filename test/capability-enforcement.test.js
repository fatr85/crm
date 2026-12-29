import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { boot, Client, userByEmail } from './helpers.js';
import { setCapability } from '../src/capabilities.js';
import { getSettings, setSetting } from '../src/db.js';
import * as B from '../src/booking.js';
import { addDays, tehranDateStr } from '../src/time.js';

let ctx, adminUser, customerUser;
before(async () => {
  ctx = await boot({ seed: true });
  adminUser = userByEmail(ctx.db, 'admin@clinic.local');
  customerUser = userByEmail(ctx.db, 'customer@clinic.local');
});
after(async () => { await ctx.close(); });

function dedicatedDoctor() {
  const { db } = ctx;
  const existing = db.prepare("SELECT id FROM users WHERE email='capability-doctor@clinic.local'").get();
  if (existing) return existing.id;
  const info = db.prepare("INSERT INTO users(role,name,email,password_hash) VALUES('doctor','پزشک تست قابلیت','capability-doctor@clinic.local','x')").run();
  const id = Number(info.lastInsertRowid);
  db.prepare("INSERT INTO doctor_profiles(user_id,visit_duration_min,break_min) VALUES(?,30,5)").run(id);
  for (let weekday = 0; weekday <= 6; weekday++) {
    db.prepare("INSERT INTO doctor_schedules(doctor_id,weekday,start_time,end_time) VALUES(?,?,'08:00','20:00')").run(id, weekday);
  }
  return id;
}

test('با غیرفعال‌بودن نوبت‌دهی، اسلات آزاد تولید نمی‌شود', () => {
  const { db } = ctx;
  const doctorId = dedicatedDoctor();
  const settings = getSettings(db);
  const date = addDays(tehranDateStr(new Date()), 2);
  assert.ok(B.freeSlots(db, doctorId, date, settings).length > 0);
  setCapability(db, 'appointments', false, adminUser);
  try {
    assert.deepEqual(B.freeSlots(db, doctorId, date, settings), []);
  } finally {
    setCapability(db, 'appointments', true, adminUser);
  }
});

test('لغو سری با نوبت‌دهی خاموش، سری را نیمه‌تغییر نمی‌دهد', () => {
  const { db } = ctx;
  const doctorId = dedicatedDoctor();
  const animal = db.prepare('SELECT * FROM animals WHERE customer_id=? AND deleted_at IS NULL LIMIT 1').get(customerUser.id);
  const settings = getSettings(db);
  const date = addDays(tehranDateStr(new Date()), 3);
  const slot = B.freeSlots(db, doctorId, date, settings)[0];
  assert.ok(slot);
  const series = B.createVaccineSeries(db, settings, {
    actor: adminUser, doctorId, customerId: customerUser.id, animalId: animal.id,
    vaccineTypeId: null, intervalType: 'custom', intervalDays: 30,
    firstStartsAtISO: slot.startsAt, count: 1,
  });
  setCapability(db, 'appointments', false, adminUser);
  try {
    assert.throws(() => B.cancelSeries(db, settings, { actor: adminUser, seriesId: series.seriesId }), /نوبت‌دهی|غیرفعال/);
    assert.equal(db.prepare('SELECT status FROM appointment_series WHERE id=?').get(series.seriesId).status, 'active');
    assert.equal(db.prepare('SELECT status FROM appointments WHERE id=?').get(series.created[0].id).status, 'pending');
  } finally {
    setCapability(db, 'appointments', true, adminUser);
  }
});

test('با white_label خاموش، لوگوی سفارشی از مسیر عمومی سرو نمی‌شود', async () => {
  const { db, dir } = ctx;
  const fileName = 'white-label-test.png';
  fs.writeFileSync(path.join(dir, 'uploads', fileName), Buffer.from('png-test'));
  setSetting(db, 'logo_path', fileName, adminUser.id);
  setCapability(db, 'white_label', false, adminUser);
  try {
    const response = await new Client(ctx.base).req('GET', '/brand/logo');
    assert.equal(response.status, 404);
  } finally {
    setCapability(db, 'white_label', true, adminUser);
    setSetting(db, 'logo_path', '', adminUser.id);
  }
});
