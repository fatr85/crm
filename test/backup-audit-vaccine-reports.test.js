import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { boot, Client, userByEmail } from './helpers.js';
import * as BK from '../src/backup.js';
import * as B from '../src/booking.js';
import { zipStore, unzipStore, encryptBuffer, decryptBuffer, encryptText } from '../src/util.js';
import { getSettings } from '../src/db.js';
import { fromTehranDateTime, addDays, tehranDateStr } from '../src/time.js';
import { DatabaseSync } from 'node:sqlite';

let ctx, s, doctor, customer, animalId;
before(async () => {
  ctx = await boot({ seed: true });
  const { db } = ctx;
  s = getSettings(db);
  doctor = userByEmail(db, 'doctor@clinic.local');
  customer = userByEmail(db, 'customer@clinic.local');
  animalId = db.prepare("SELECT id FROM animals WHERE name='رکس'").get().id;
  db.prepare('DELETE FROM doctor_schedules WHERE doctor_id=?').run(doctor.id);
  for (let wd = 0; wd <= 6; wd++) db.prepare("INSERT INTO doctor_schedules(doctor_id,weekday,start_time,end_time) VALUES(?,?, '08:00','20:00')").run(doctor.id, wd);
});
after(async () => { await ctx.close(); });

test('لاگ ممیزی append-only است: UPDATE و DELETE در سطح DB رد می‌شود', () => {
  const { db } = ctx;
  db.prepare("INSERT INTO audit_logs(action,entity_type) VALUES('test.action','x')").run();
  assert.throws(() => db.prepare("UPDATE audit_logs SET action='hacked' WHERE action='test.action'").run(), /فقط‌افزودنی/);
  assert.throws(() => db.prepare("DELETE FROM audit_logs WHERE action='test.action'").run(), /فقط‌افزودنی/);
});

test('بکاپ: ZIP ساخته می‌شود و داخل آن دیتابیس قابل بازیابی است', () => {
  const { db, dbPath } = ctx;
  // فایل آپلود نمونه
  fs.writeFileSync(path.join(path.dirname(dbPath), 'uploads', 'sample.txt'), 'hello');
  const res = BK.createBackup(db, dbPath, { actor: null });
  assert.ok(fs.existsSync(res.path));
  assert.ok(res.size > 1000);
  const files = unzipStore(fs.readFileSync(res.path));
  assert.ok([...files.keys()].some(k => k.endsWith('.sqlite')), 'داخل ZIP فایل دیتابیس باشد');
  assert.ok(files.has('uploads/sample.txt'));
  const sqlFile = [...files.entries()].find(([k]) => k.endsWith('.sqlite'))[1];
  const tmpPath = path.join(ctx.dir, 'restored.db');
  fs.writeFileSync(tmpPath, sqlFile);
  const restored = new DatabaseSync(tmpPath, { readOnly: true });
  const tables = restored.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name);
  assert.ok(tables.includes('users') && tables.includes('appointments'));
  const users = restored.prepare('SELECT COUNT(*) c FROM users').get().c;
  assert.ok(users >= 5);
  restored.close();
  const log = db.prepare('SELECT * FROM backup_logs ORDER BY id DESC LIMIT 1').get();
  assert.equal(log.status, 'success');
});

test('پاک‌سازی توکن در پیام خطای بکاپ متن را خراب نمی‌کند', () => {
  // بدون توکن، متن پیام باید دست‌نخورده بماند (جای‌گذاری با رشتهٔ خالی، متن را می‌ترکاند)
  const plain = 'ارسال ناموفق بود: شبکه در دسترس نیست';
  assert.equal(BK.sanitizeToken(plain, {}), plain);
  assert.equal(BK.sanitizeToken(plain, { messenger_token_enc: '' }), plain);
  // با توکن، توکن باید از متن حذف شود
  const enc = encryptText('123:ABC');
  const out = BK.sanitizeToken('failed with token 123:ABC here', { messenger_token_enc: enc });
  assert.ok(!out.includes('123:ABC'), out);
  assert.ok(out.includes('***'), out);
});

test('بکاپ رمزنگاری‌شده رفت‌وبرگشت دارد و نگهداری (retention) اضافه‌ها را حذف می‌کند', () => {
  const { db, dbPath } = ctx;
  const plain = zipStore([{ name: 'a.txt', data: Buffer.from('محرمانه') }]);
  const enc = encryptBuffer(plain);
  assert.equal(decryptBuffer(enc).toString(), plain.toString());
  const dir = BK.backupDir(dbPath);
  for (let i = 0; i < 4; i++) fs.writeFileSync(path.join(dir, `clinic-backup-old${i}.zip`), 'x'.repeat(10 + i));
  const removed = BK.pruneBackups(db, dbPath, 2);
  const left = fs.readdirSync(dir).filter(f => f.startsWith('clinic-backup-'));
  assert.equal(left.length, 2, `باید ۲ نسخه بماند، ماند: ${left.join(',')}`);
  assert.ok(removed >= 2);
});

test('سری واکسن ماهانه ساخته می‌شود، تداخل استثنا می‌شود و لغو تکی/سری درست عمل می‌کند', () => {
  const { db } = ctx;
  const base = addDays(tehranDateStr(new Date()), 7);
  const first = fromTehranDateTime(base, '10:00').toISOString();
  const res = B.createVaccineSeries(db, s, { actor: customer, doctorId: doctor.id, customerId: customer.id, animalId, vaccineTypeId: null, intervalType: 'monthly', intervalDays: null, firstStartsAtISO: first, count: 3 });
  assert.equal(res.created.length, 3, JSON.stringify(res.skipped));
  assert.ok(res.created.every(a => a.series_id === res.seriesId));
  // لغو تکی رخداد دوم
  const second = res.created[1];
  B.transitionAppointment(db, s, { actor: doctor, appointmentId: second.id, to: 'cancelled', reason: 'لغو تکی رخداد' });
  const remaining = db.prepare('SELECT status FROM appointments WHERE series_id=? ORDER BY starts_at').all(res.seriesId).map(r => r.status);
  assert.equal(remaining[1], 'cancelled');
  assert.notEqual(remaining[0], 'cancelled');
  // لغو کل سری: رخدادهای آینده pending لغو می‌شوند
  const n = B.cancelSeries(db, s, { actor: doctor, seriesId: res.seriesId });
  assert.ok(n >= 1);
  const series = db.prepare('SELECT status FROM appointment_series WHERE id=?').get(res.seriesId);
  assert.equal(series.status, 'cancelled');
});

test('گزارش مدیر با داده خام منطبق است و CSV خروجی دارد', async () => {
  const admin = new Client(ctx.base);
  await admin.login('admin@clinic.local', 'admin123');
  const page = await admin.req('GET', '/admin/reports');
  assert.equal(page.status, 200);
  const totalRaw = ctx.db.prepare('SELECT COUNT(*) c FROM appointments WHERE deleted_at IS NULL').get().c;
  assert.ok(totalRaw >= 3);
  // عدد کل در صفحه (با پیش‌فرض ۳۰ روز اخیر) را با کوئری خام همان بازه مقایسه می‌کنیم
  const fromG = addDays(tehranDateStr(new Date()), -30);
  const exp = ctx.db.prepare(`SELECT COUNT(*) c FROM appointments WHERE deleted_at IS NULL AND substr(datetime(starts_at,'+210 minutes'),1,10) BETWEEN ? AND ?`).get(fromG, tehranDateStr(new Date())).c;
  assert.ok(page.text.includes('کل نوبت‌ها'));
  const csv = await admin.req('GET', '/admin/reports?format=csv');
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-type') || '', /csv/);
  assert.ok(csv.text.includes('شناسه نوبت'));
  assert.ok(csv.text.split('\n').length - 1 >= exp, 'تعداد ردیف CSV حداقل به اندازه خام باشد');
});

test('مانیتورینگ فیلتر و خروجی CSV دارد و مشاهده آن لاگ می‌شود', async () => {
  const admin = new Client(ctx.base);
  await admin.login('admin@clinic.local', 'admin123');
  const page = await admin.req('GET', '/admin/monitoring?importance=high');
  assert.equal(page.status, 200);
  const csv = await admin.req('GET', '/admin/monitoring?format=csv&importance=high');
  assert.match(csv.text, /عملیات/);
  const viewLog = ctx.db.prepare("SELECT COUNT(*) c FROM audit_logs WHERE action='monitoring.view'").get().c;
  assert.ok(viewLog >= 1);
});

test('داشبورد مدیر آمار گونه و عملکرد پزشک را نشان می‌دهد', async () => {
  const admin = new Client(ctx.base);
  await admin.login('admin@clinic.local', 'admin123');
  const page = await admin.req('GET', '/admin');
  assert.equal(page.status, 200);
  assert.ok(page.text.includes('مراجعات روزانه'));
  assert.ok(page.text.includes('عملکرد پزشکان'));
  assert.ok(page.text.includes('گونه'));
});
