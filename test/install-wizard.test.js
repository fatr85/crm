// تست‌های ویزارد نصب چندمرحله‌ای: بررسی محیط → دیتابیس → کلینیک → مدیر → پایان
// و قفل‌شدن پس از نصب (عدم اجرای مجدد).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { openDb, setDbPathForLock } from '../src/db.js';
import { createApp } from '../src/app.js';
import { checkEnvironment, INSTALL_STEPS } from '../src/install.js';

let dir, dbPath, db, handle, server, base;
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vet-install-'));
  dbPath = path.join(dir, 'clinic.db');
  setDbPathForLock(dbPath);
  db = openDb(dbPath);
  handle = createApp({ db, dbPath });
  server = http.createServer((req, res) => { handle(req, res).catch(e => { console.error(e); if (!res.headersSent) { res.writeHead(500); res.end('err'); } }); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { await new Promise(r => server.close(r)); fs.rmSync(dir, { recursive: true, force: true }); });

function cookiesFrom(res) {
  const list = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  const jar = new Map();
  for (const c of list) { const [pair] = c.split(';'); const i = pair.indexOf('='); if (i > 0) jar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim()); }
  return jar;
}
async function get(pathUrl, jar = new Map()) {
  const res = await fetch(base + pathUrl, { headers: { cookie: [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ') }, redirect: 'manual' });
  const text = await res.text();
  const newJar = cookiesFrom(res);
  for (const [k, v] of newJar) jar.set(k, v);
  return { status: res.status, text, location: res.headers.get('location') || '', jar };
}
async function post(pathUrl, fields, jar) {
  const res = await fetch(base + pathUrl, {
    method: 'POST',
    headers: { cookie: [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; '), 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString(), redirect: 'manual',
  });
  const text = await res.text();
  for (const [k, v] of cookiesFrom(res)) jar.set(k, v);
  return { status: res.status, text, location: res.headers.get('location') || '' };
}
function csrfFrom(text) { const m = /name="_csrf" value="([^"]+)"/.exec(text); return m ? m[1] : null; }

// ---------- بررسی محیط ----------

test('بررسی محیط، وضعیت هر بررسی و نتیجه کلی را برمی‌گرداند', () => {
  const env = checkEnvironment({ dataDir: dir });
  assert.ok(Array.isArray(env.checks));
  assert.ok(env.checks.length >= 5);
  for (const c of env.checks) {
    assert.ok(c.key, 'هر بررسی باید کلید داشته باشد');
    assert.ok(c.label, 'هر بررسی باید برچسب فارسی داشته باشد');
    assert.ok(['ok', 'warn', 'fail'].includes(c.status));
  }
  assert.ok(['ok', 'warn', 'fail'].includes(env.status));
});

test('بررسی محیط، نسخه Node و دسترسی نوشتن پوشه داده را گزارش می‌کند', () => {
  const env = checkEnvironment({ dataDir: dir });
  const nodeCheck = env.checks.find(c => c.key === 'node_version');
  assert.ok(nodeCheck);
  assert.ok(nodeCheck.detail);
  const writeCheck = env.checks.find(c => c.key === 'data_writable');
  assert.equal(writeCheck.status, 'ok');
});

test('پوشه داده غیرقابل‌نوشتن به‌عنوان خطا گزارش می‌شود', () => {
  const ro = fs.mkdtempSync(path.join(os.tmpdir(), 'vet-ro-'));
  fs.chmodSync(ro, 0o500);
  const env = checkEnvironment({ dataDir: ro });
  const writeCheck = env.checks.find(c => c.key === 'data_writable');
  if (process.getuid && process.getuid() === 0) {
    // root نادیده گرفته می‌شود
    assert.ok(['ok', 'warn'].includes(writeCheck.status));
  } else {
    assert.equal(writeCheck.status, 'fail');
  }
  fs.chmodSync(ro, 0o700);
  fs.rmSync(ro, { recursive: true, force: true });
});

test('فهرست مراحل ویزارد ثابت و فارسی است', () => {
  assert.ok(INSTALL_STEPS.length >= 5);
  assert.equal(INSTALL_STEPS[0].key, 'env');
  assert.equal(INSTALL_STEPS[INSTALL_STEPS.length - 1].key, 'done');
  for (const s of INSTALL_STEPS) assert.ok(s.title);
});

// ---------- جریان ویزارد ----------

test('پیش از نصب، همه مسیرها به ویزارد هدایت می‌شوند', async () => {
  const r = await get('/admin');
  assert.equal(r.status, 302);
  assert.ok(r.location.includes('/install'));
});

test('گام اول ویزارد، بررسی محیط را نمایش می‌دهد', async () => {
  const jar = new Map();
  const r = await get('/install', jar);
  assert.equal(r.status, 200);
  assert.ok(r.text.includes('نصب سامانه'));
  assert.ok(r.text.includes('بررسی محیط'));
  assert.ok(csrfFrom(r.text), 'گام اول باید توکن CSRF داشته باشد');
});

test('گام اول، کاربر را به گام بعد می‌برد', async () => {
  const jar = new Map();
  const r0 = await get('/install', jar);
  const tok = csrfFrom(r0.text);
  const r = await post('/install', { _csrf: tok, step: 'env' }, jar);
  assert.ok([302, 200].includes(r.status));
  assert.ok(r.location.includes('step=database') || r.text.includes('پایگاه‌داده'));
});

test('گام پایگاه‌داده، فرم دریافت اطلاعات را نشان می‌دهد', async () => {
  const jar = new Map();
  const r = await get('/install?step=database', jar);
  assert.equal(r.status, 200);
  assert.ok(r.text.includes('پایگاه‌داده'));
  assert.ok(csrfFrom(r.text));
});

test('گام پایگاه‌داده با مسیر غیرقابل‌نوشتن خطای فارسی می‌دهد', async () => {
  const jar = new Map();
  const r0 = await get('/install?step=database', jar);
  const tok = csrfFrom(r0.text);
  // مسیری که ساختن آن ممکن نیست (پوشهٔ فقط‌خواندنی زیر /proc)
  const r = await post('/install', { _csrf: tok, step: 'database', db_path: '/proc/self/mem/nope.db' }, jar);
  assert.ok([400, 302].includes(r.status));
  if (r.status === 400) assert.ok(r.text.includes('پایگاه‌داده') || r.text.includes('دسترسی'));
});

test('گام پایگاه‌داده با مسیر دارای نویسهٔ کنترلی رد می‌شود', async () => {
  const jar = new Map();
  const r0 = await get('/install?step=database', jar);
  const tok = csrfFrom(r0.text);
  const r = await post('/install', { _csrf: tok, step: 'database', db_path: 'data/\u0000bad.db' }, jar);
  assert.equal(r.status, 400);
});

test('گام کلینیک، فرم اطلاعات کلینیک را نمایش می‌دهد', async () => {
  const jar = new Map();
  const r = await get('/install?step=clinic', jar);
  assert.equal(r.status, 200);
  assert.ok(r.text.includes('نام کلینیک'));
  assert.ok(csrfFrom(r.text));
});

test('گام مدیر، فرم ساخت مدیر را با اعتبارسنجی رمز نمایش می‌دهد', async () => {
  const jar = new Map();
  const r = await get('/install?step=admin', jar);
  assert.equal(r.status, 200);
  assert.ok(r.text.includes('رمز عبور'));
  assert.ok(csrfFrom(r.text));
});

test('پیشرفت مراحل در صفحه ویزارد نمایش داده می‌شود', async () => {
  const jar = new Map();
  const r = await get('/install?step=admin', jar);
  assert.ok(r.text.includes('مرحله'));
  assert.ok(r.text.includes('گام'));
});

test('گام پایانی پیش از نصب کامل، «تکمیل نشده» را می‌گوید', async () => {
  const jar = new Map();
  const r = await get('/install?step=done', jar);
  assert.equal(r.status, 200);
  assert.ok(r.text.includes('نصب') || r.text.includes('تکمیل'));
});

test('ویزارد با ارسال مرحله نامعتبر رد می‌شود', async () => {
  const jar = new Map();
  const r0 = await get('/install', jar);
  const tok = csrfFrom(r0.text);
  const r = await post('/install', { _csrf: tok, step: 'hacker' }, jar);
  assert.ok([302, 400].includes(r.status));
});

test('POST ویزارد بدون توکن CSRF رد می‌شود', async () => {
  const jar = new Map();
  await get('/install', jar);
  const r = await post('/install', { step: 'env' }, jar);
  assert.equal(r.status, 403);
});

// ---------- نصب کامل و قفل ----------

test('نصب کامل از طریق ویزارد: مدیر ساخته و سامانه قفل می‌شود', async () => {
  const jar = new Map();
  const r0 = await get('/install', jar);
  const tok = csrfFrom(r0.text);
  const r = await post('/install', {
    _csrf: tok, step: 'admin', clinic_name: 'کلینیک تست', admin_name: 'مدیر تست',
    admin_email: 'tester@clinic.local', admin_password: 'Test12345!', admin_password2: 'Test12345!',
    seed_demo: '0',
  }, jar);
  assert.ok([302, 200].includes(r.status));
  const admin = db.prepare("SELECT * FROM users WHERE email='tester@clinic.local'").get();
  assert.ok(admin, 'کاربر مدیر باید ساخته شود');
  assert.equal(admin.role, 'admin');
  assert.ok(fs.existsSync(path.join(dir, 'installed.lock')), 'فایل قفل باید ساخته شود');
  assert.equal(db.prepare("SELECT value FROM settings WHERE key='installed'").get().value, '1');
});

test('پس از نصب، /install به صفحه ورود هدایت می‌شود و اجرای مجدد ممکن نیست', async () => {
  const jar = new Map();
  const r = await get('/install', jar);
  assert.equal(r.status, 302);
  assert.ok(r.location.includes('/login'));
});

test('پس از نصب، مسیرهای محافظت‌شده به ورود هدایت می‌شوند (نصب دوباره غیرممکن)', async () => {
  const jar = new Map();
  const r = await get('/admin/settings', jar);
  assert.equal(r.status, 302);
  assert.ok(r.location.includes('/login'));
});

test('پس از نصب، ورود با حساب مدیر ساخته‌شده کار می‌کند', async () => {
  const jar = new Map();
  const r0 = await get('/login', jar);
  const tok = csrfFrom(r0.text);
  const r = await post('/login', { _csrf: tok, email: 'tester@clinic.local', password: 'Test12345!' }, jar);
  assert.equal(r.status, 302);
  assert.ok(r.location.includes('/admin'));
});
