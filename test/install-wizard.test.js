import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { boot, Client, userByEmail } from './helpers.js';
import { getSettings } from '../src/db.js';
import { listCapabilities } from '../src/capabilities.js';

let ctx;
before(async () => { ctx = await boot({ seed: false }); });
after(async () => { await ctx.close(); });

async function installGet(client, step = '') {
  return client.req('GET', '/install' + (step ? `?step=${step}` : ''));
}
async function installPost(client, step, fields) {
  const getPath = '/install' + (step ? `?step=${step}` : '');
  const token = await client.csrfFrom(getPath);
  assert.ok(token, `CSRF برای ${getPath}`);
  return client.req('POST', getPath, { form: { ...fields, _csrf: token } });
}

test('مرحله نامعتبر نصب و توکن CSRF طولانی رد می‌شوند', async () => {
  const c = new Client(ctx.base);
  let token = await c.csrfFrom('/install?step=environment');
  let r = await c.req('POST', '/install?step=not-a-step', { form: { _csrf: token, clinic_name: 'نباید نصب شود', admin_name: 'مدیر', admin_email: 'invalid-step@test.local', admin_password: 'password123', admin_password2: 'password123' } });
  assert.equal(r.status, 400);
  assert.equal(getSettings(ctx.db).installed, '0');
  token = await c.csrfFrom('/install');
  r = await c.req('POST', '/install', { form: { _csrf: 'x'.repeat(100), clinic_name: 'نباید نصب شود', admin_name: 'مدیر', admin_email: 'bad-csrf@test.local', admin_password: 'password123', admin_password2: 'password123' } });
  assert.equal(r.status, 403);
  assert.equal(getSettings(ctx.db).installed, '0');
});

test('ویزارد چندمرحله‌ای: محیط، کلینیک، مدیر، قابلیت و تأیید نهایی', async () => {
  const c = new Client(ctx.base);
  let r = await installGet(c);
  assert.equal(r.status, 200);
  assert.match(r.text, /بررسی محیط|Node\.js|SQLite/);
  assert.match(r.text, /dir="rtl"/);

  r = await installPost(c, 'environment', {});
  assert.equal(r.status, 302, r.text.slice(0, 300));
  assert.match(r.location, /step=clinic/);

  r = await installPost(c, 'clinic', { clinic_name: 'کلینیک ویزارد', clinic_phone: '02112345678', clinic_address: 'تهران' });
  assert.equal(r.status, 302, r.text.slice(0, 300));
  assert.match(r.location, /step=admin/);

  r = await installPost(c, 'admin', { admin_name: 'مدیر ویزارد', admin_email: 'wizard@test.local', admin_password: 'wizard12345', admin_password2: 'wizard12345', seed_demo: '1' });
  assert.equal(r.status, 302, r.text.slice(0, 300));
  assert.match(r.location, /step=capabilities/);

  const capabilities = Object.fromEntries(listCapabilities(ctx.db).filter(x => !x.is_core).map(x => [`capability_${x.key}`, '1']));
  capabilities.capability_backup = '0';
  r = await installPost(c, 'capabilities', capabilities);
  assert.equal(r.status, 302, r.text.slice(0, 300));
  assert.match(r.location, /step=confirm/);

  r = await installGet(c, 'confirm');
  assert.equal(r.status, 200);
  assert.match(r.text, /کلینیک ویزارد/);
  assert.match(r.text, /قفل/);

  r = await installPost(c, 'confirm', {});
  assert.equal(r.status, 302, r.text.slice(0, 300));
  assert.match(r.location, /\/login/);
  assert.equal(getSettings(ctx.db).installed, '1');
  assert.equal(getSettings(ctx.db).clinic_name, 'کلینیک ویزارد');
  assert.ok(fs.existsSync(path.join(ctx.dir, 'installed.lock')));
  const admin = userByEmail(ctx.db, 'wizard@test.local');
  assert.ok(admin && admin.role === 'admin');
  assert.equal(ctx.db.prepare("SELECT enabled FROM capabilities WHERE key='backup'").get().enabled, 0);
  assert.equal(getSettings(ctx.db).install_draft, undefined);

  const login = new Client(ctx.base);
  assert.equal((await login.login('wizard@test.local', 'wizard12345')).status, 302);
  const again = new Client(ctx.base);
  r = await installGet(again);
  assert.equal(r.status, 302);
  assert.equal((await again.req('GET', '/admin')).status, 302);
});

test('ارسال مستقیم فرم قدیمی نصب همچنان قرارداد قفل را حفظ می‌کند', async () => {
  // این تست در پرونده auth.test.js نیز قرارداد را پوشش می‌دهد؛ اینجا فقط بررسی می‌کنیم
  // پس از قفل، هیچ فرم نصب یا تغییر مجدد کلینیک امکان‌پذیر نیست.
  const c = new Client(ctx.base);
  const r = await c.req('POST', '/install', { form: { clinic_name: 'تکرار نصب', admin_name: 'تکرار', admin_email: 'again@test.local', admin_password: 'again12345', admin_password2: 'again12345' } });
  assert.equal(r.status, 302);
  assert.notEqual(userByEmail(ctx.db, 'again@test.local')?.role, 'admin');
});
