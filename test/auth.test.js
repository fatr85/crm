import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { boot, Client, userByEmail } from './helpers.js';
import { openDb, getSettings, setDbPathForLock } from '../src/db.js';
import { createApp } from '../src/app.js';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

let ctx;
before(async () => { ctx = await boot({ seed: true }); });
after(async () => { await ctx.close(); });

test('مهمان به صفحه ورود هدایت می‌شود (همه پنل‌ها)', async () => {
  const c = new Client(ctx.base);
  for (const p of ['/', '/admin', '/admin/customers', '/doctor/calendar', '/customer/animals']) {
    const r = await c.req('GET', p);
    assert.equal(r.status, 302, p);
    assert.match(r.location, /\/login$/, p);
  }
  // POST بدون ورود: 401 و بدون نشست
  const r = await c.req('POST', '/admin/settings', { form: { clinic_name: 'x' } });
  assert.equal(r.status, 401);
});

test('ورود موفق هر نقش به پنل خودش و رد ورود اشتباه', async () => {
  const cases = [
    ['admin@clinic.local', 'admin123', '/admin'],
    ['doctor@clinic.local', 'doctor123', '/doctor'],
    ['customer@clinic.local', 'customer123', '/customer'],
    ['reception@clinic.local', 'reception123', '/admin/customers'],
  ];
  for (const [email, pw, home] of cases) {
    const c = new Client(ctx.base);
    const r = await c.login(email, pw);
    assert.equal(r.status, 302, email);
    assert.equal(r.location, home, email);
    assert.ok(c.cookies.get('vc_session'), 'کوکی نشست HttpOnly باید باشد');
  }
  const bad = new Client(ctx.base);
  const r = await bad.login('admin@clinic.local', 'wrong-password');
  assert.equal(r.status, 401);
  assert.match(r.text, /نادرست/);
});

test('قفل حساب پس از تلاش‌های ناموفق مکرر', async () => {
  const { db } = ctx;
  db.prepare('UPDATE settings SET value=? WHERE key=?').run('3', 'max_failed_logins');
  const c = new Client(ctx.base);
  for (let i = 0; i < 3; i++) await c.login('customer@clinic.local', 'bad-bad-bad');
  const u = userByEmail(db, 'customer@clinic.local');
  assert.ok(u.locked_until && new Date(u.locked_until) > new Date(), 'حساب باید قفل شده باشد');
  const r = await c.login('customer@clinic.local', 'customer123');
  assert.equal(r.status, 401);
  assert.match(r.text, /قفل/);
  db.prepare('UPDATE users SET failed_logins=0, locked_until=NULL WHERE email=?').run('customer@clinic.local');
  db.prepare('UPDATE settings SET value=? WHERE key=?').run('5', 'max_failed_logins');
  const lockLog = db.prepare("SELECT COUNT(*) c FROM audit_logs WHERE action='login.lockout'").get().c;
  assert.ok(lockLog >= 1, 'رویداد قفل در ممیزی ثبت شود');
});

test('CSRF: POST بدون توکن معتبر رد می‌شود', async () => {
  const c = new Client(ctx.base);
  await c.login('admin@clinic.local', 'admin123');
  const r = await c.req('POST', '/admin/settings', { form: { clinic_name: 'هک' } });
  assert.equal(r.status, 403);
  const r2 = await c.req('POST', '/admin/settings', { form: { clinic_name: 'هک', _csrf: 'invalid-token' } });
  assert.equal(r2.status, 403);
});

test('نصب‌کننده: روی دیتابیس تازه فعال و پس از نصب قفل می‌شود', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vet-install-'));
  const dbPath = path.join(dir, 'fresh.db');
  setDbPathForLock(dbPath);
  const db = openDb(dbPath);
  const handle = createApp({ db, dbPath });
  const server = http.createServer((req, res) => { handle(req, res).catch(e => { console.error(e); if (!res.headersSent) { res.writeHead(500); res.end('err'); } }); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const c = new Client(base);
    let r = await c.req('GET', '/');
    assert.equal(r.status, 302); assert.match(r.location, /\/install$/);
    // گام ۱: بررسی محیط
    r = await c.req('GET', '/install');
    assert.equal(r.status, 200); assert.match(r.text, /نصب سامانه/);
    let tok = await c.csrfFrom('/install');
    r = await c.req('POST', '/install', { form: { _csrf: tok, step: 'env' } });
    assert.equal(r.status, 302, r.text.slice(0, 200));
    assert.match(r.location, /step=database/);
    // گام ۲: پایگاه‌داده
    r = await c.req('GET', '/install?step=database');
    assert.equal(r.status, 200);
    tok = await c.csrfFrom('/install?step=database');
    r = await c.req('POST', '/install', { form: { _csrf: tok, step: 'database' } });
    assert.equal(r.status, 302); assert.match(r.location, /step=clinic/);
    // گام ۳: اطلاعات کلینیک
    r = await c.req('GET', '/install?step=clinic');
    assert.equal(r.status, 200);
    tok = await c.csrfFrom('/install?step=clinic');
    r = await c.req('POST', '/install', { form: { _csrf: tok, step: 'clinic', clinic_name: 'کلینیک تست نصب' } });
    assert.equal(r.status, 302);
    // گام ۴: ساخت حساب مدیر
    r = await c.req('GET', '/install?step=admin');
    assert.equal(r.status, 200);
    tok = await c.csrfFrom('/install?step=admin');
    r = await c.req('POST', '/install', { form: { _csrf: tok, step: 'admin', clinic_name: 'کلینیک تست نصب', admin_name: 'مدیر نصب', admin_email: 'boss@test.local', admin_password: 'boss12345', admin_password2: 'boss12345' } });
    assert.equal(r.status, 302, r.text.slice(0, 200));
    assert.equal(getSettings(db).installed, '1');
    const boss = userByEmail(db, 'boss@test.local');
    assert.ok(boss && boss.role === 'admin');
    assert.ok(fs.existsSync(path.join(dir, 'installed.lock')), 'فایل قفل نصب ساخته شود');
    // پس از نصب: /install دیگر فرم نصب نشان نمی‌دهد
    const c2 = new Client(base);
    r = await c2.req('GET', '/install');
    assert.equal(r.status, 302);
    await c2.login('boss@test.local', 'boss12345');
    r = await c2.req('GET', '/admin');
    assert.equal(r.status, 200);
  } finally { await new Promise(res => server.close(res)); }
});
