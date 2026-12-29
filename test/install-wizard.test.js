import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, setDbPathForLock, getSettings } from '../src/db.js';
import { createApp } from '../src/app.js';
import { Client } from './helpers.js';
import { runPreflight, STEPS, normalizeStepData, STEP_INDEX } from '../src/install-wizard.js';

function freshServer() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crm-wizard-'));
  const dbPath = path.join(dir, 'fresh.db');
  setDbPathForLock(dbPath);
  const db = openDb(dbPath);
  const handle = createApp({ db, dbPath });
  const server = http.createServer((req, res) => { handle(req, res).catch(e => { console.error(e); if (!res.headersSent) { res.writeHead(500); res.end('err'); } }); });
  return { dir, dbPath, db, server };
}

async function listen(server) {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return `http://127.0.0.1:${server.address().port}`;
}

function multiBody(fields) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(fields)) {
    if (Array.isArray(v)) v.forEach(x => p.append(k, x)); else p.append(k, v);
  }
  return p.toString();
}

async function postWizard(client, fields, csrfPath = '/install') {
  const tok = await client.csrfFrom(csrfPath);
  const body = multiBody({ ...fields, _csrf: tok, wizard: '1' });
  return client.req('POST', '/install', { rawBody: body, contentType: 'application/x-www-form-urlencoded' });
}

let ctx;
before(() => { ctx = freshServer(); });
after(async () => { await new Promise(r => ctx.server.close(r)); });

test('پیش‌بررسی محیط: همه موارد گزارش می‌شوند و مسدودکننده‌ای در این محیط نیست', () => {
  const pf = runPreflight({ dbPath: ctx.dbPath });
  assert.ok(Array.isArray(pf.checks) && pf.checks.length >= 5);
  const names = pf.checks.map(c => c.name);
  assert.ok(names.some(n => n.includes('Node.js')));
  assert.ok(names.some(n => n.includes('نوشتن')));
  assert.equal(pf.ok, true, JSON.stringify(pf.checks.map(c => [c.name, c.ok])));
  assert.equal(pf.blockers, 0);
});

test('صفحه اول ویزارد با نوار پیشرفت و مراحل نمایش داده می‌شود', async () => {
  ctx.base = await listen(ctx.server);
  const c = new Client(ctx.base);
  ctx.wc = c;
  const r = await c.req('GET', '/install');
  assert.equal(r.status, 200);
  assert.ok(r.text.includes('بررسی نیازمندی‌ها'));
  assert.ok(r.text.includes('progress'));
  for (const s of STEPS) assert.ok(r.text.includes(s.title), `مرحله ${s.title} باید دیده شود`);
  assert.ok(r.text.includes('name="_csrf"'));
});

test('POST بدون توکن CSRF رد می‌شود', async () => {
  const c = new Client(ctx.base);
  await c.req('GET', '/install');
  const r = await c.req('POST', '/install', { form: { wizard: '1', step: '1' } });
  assert.equal(r.status, 403);
});

test('اعتبارسنجی هر مرحله: نام خالی و رمز ضعیف پذیرفته نمی‌شوند', async () => {
  const c = ctx.wc;
  await c.req('GET', '/install');
  const step1 = await postWizard(c, { step: '1' });
  assert.equal(step1.status, 302);
  assert.match(step1.location, /step=2/);

  const badName = await postWizard(c, { step: '2', clinic_name: '', business_type: 'clinic' });
  assert.equal(badName.status, 200);
  assert.ok(badName.text.includes('نام کسب‌وکار'));
  assert.equal(getSettings(ctx.db).installed, '0');

  const okName = await postWizard(c, { step: '2', clinic_name: 'کلینیک ویزارد', crm_currency: 'IRT', app_name: 'CRM ویزارد', digits_mode: 'fa' });
  assert.equal(okName.status, 302);
  assert.match(okName.location, /step=3/);

  const weak = await postWizard(c, { step: '3', admin_name: 'مدیر', admin_email: 'wiz@test.local', admin_password: '123', admin_password2: '123' });
  assert.equal(weak.status, 200);
  assert.ok(weak.text.includes('رمز عبور حداقل'));

  const mismatch = await postWizard(c, { step: '3', admin_name: 'مدیر', admin_email: 'wiz@test.local', admin_password: 'Strong12345', admin_password2: 'Strong54321' });
  assert.equal(mismatch.status, 200);
  assert.ok(mismatch.text.includes('تکرار رمز'));

  const badEmail = await postWizard(c, { step: '3', admin_name: 'مدیر', admin_email: 'not-an-email', admin_password: 'Strong12345', admin_password2: 'Strong12345' });
  assert.equal(badEmail.status, 200);
  assert.ok(badEmail.text.includes('ایمیل'));
});

test('بازگشت به مرحله قبل، داده‌های واردشده را حفظ می‌کند', async () => {
  const c = ctx.wc;
  const back = await c.req('GET', '/install?step=2');
  assert.equal(back.status, 200);
  assert.ok(back.text.includes('کلینیک ویزارد'), 'نام کسب‌وکار باید در فرم باشد');
});

test('مرور نهایی بدون تکمیل حساب مدیر اجازه نصب نمی‌دهد', async () => {
  const c = ctx.wc;
  await c.req('GET', '/install?step=6');
  const r = await postWizard(c, { step: '6' }, '/install?step=6');
  assert.equal(r.status, 200);
  assert.ok(r.text.includes('کامل نشده') || r.text.includes('حساب مدیر'));
  assert.equal(getSettings(ctx.db).installed, '0');
});

test('مسیر کامل ویزارد: نصب، ساخت مدیر، قیف، ورک‌فلو و داده نمونه', async () => {
  const c = ctx.wc;
  await c.req('GET', '/install');

  let r = await postWizard(c, { step: '3', admin_name: 'مدیر ویزارد', admin_email: 'wiz@test.local', admin_password: 'Strong12345', admin_password2: 'Strong12345' });
  assert.equal(r.status, 302);
  assert.match(r.location, /step=4/);

  r = await postWizard(c, {
    step: '4', pipeline_name: 'قیف ویزارد', with_default_stages: '1',
    workflows: ['lead_welcome', 'high_value_deal', 'deal_won_celebrate'],
  });
  assert.equal(r.status, 302);
  assert.match(r.location, /step=5/);

  r = await postWizard(c, { step: '5', seed_mode: 'crm', install_demo_users: '1' });
  assert.equal(r.status, 302);
  assert.match(r.location, /step=6/);

  const review = await c.req('GET', '/install?step=6');
  assert.equal(review.status, 200);
  assert.ok(review.text.includes('قیف ویزارد'));
  assert.ok(review.text.includes('خوش‌آمد سرنخ تازه'));

  r = await postWizard(c, { step: '6' }, '/install?step=6');
  assert.equal(r.status, 302, r.text.slice(0, 300));
  assert.match(r.location, /\/login\?ok=/);

  const s = getSettings(ctx.db);
  assert.equal(s.installed, '1');
  assert.equal(s.clinic_name, 'کلینیک ویزارد');
  assert.equal(s.crm_currency, 'IRT');
  assert.ok(fs.existsSync(path.join(ctx.dir, 'installed.lock')), 'قفل نصب ساخته شود');
  assert.equal(ctx.db.prepare('SELECT COUNT(*) c FROM install_sessions').get().c, 0, 'نشست ویزارد پاک شود');

  const admin = ctx.db.prepare("SELECT * FROM users WHERE email='wiz@test.local'").get();
  assert.ok(admin && admin.role === 'admin');
  const pipeline = ctx.db.prepare('SELECT * FROM pipelines WHERE name=?').get('قیف ویزارد');
  assert.ok(pipeline);
  assert.ok(ctx.db.prepare('SELECT COUNT(*) c FROM pipeline_stages WHERE pipeline_id=?').get(pipeline.id).c >= 4);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) c FROM workflows').get().c, 3, 'سه ورک‌فلوی انتخاب‌شده ساخته شوند');
  assert.ok(ctx.db.prepare('SELECT COUNT(*) c FROM contacts').get().c >= 2, 'داده نمونه CRM ساخته شود');
  assert.ok(ctx.db.prepare('SELECT COUNT(*) c FROM tasks').get().c >= 1);
  assert.ok(ctx.db.prepare("SELECT COUNT(*) c FROM users WHERE email='admin@clinic.local'").get().c === 1, 'حساب‌های نمونه ساخته شوند');

  // ویزارد پس از نصب قفل است
  const again = await c.req('GET', '/install');
  assert.equal(again.status, 302);

  // ورود مدیر جدید و دسترسی به CRM
  const adminClient = new Client(ctx.base);
  const login = await adminClient.login('wiz@test.local', 'Strong12345');
  assert.equal(login.status, 302);
  const dash = await adminClient.req('GET', '/crm');
  assert.equal(dash.status, 200);
  assert.ok(dash.text.includes('قیف ویزارد'));
  const auto = await adminClient.req('GET', '/automation');
  assert.equal(auto.status, 200);
  assert.ok(auto.text.includes('خوش‌آمد سرنخ تازه'));
});

test('اعتبارسنجی مرحله: تنها قالب‌های موجود و واحد پول مجاز پذیرفته می‌شوند', () => {
  const ok = normalizeStepData('data', { seed_mode: 'hack', install_demo_users: '1' });
  assert.equal(ok.ok, true);
  assert.equal(ok.data.seed_mode, 'crm', 'مقدار نامعتبر به پیش‌فرض برمی‌گردد');
  const cur = normalizeStepData('business', { clinic_name: 'الف', crm_currency: 'XXX' });
  assert.equal(cur.data.crm_currency, 'IRT');
  const tpl = normalizeStepData('crm', { workflows: ['lead_welcome', 'nonexistent', 'lead_welcome'] });
  assert.deepEqual(tpl.data.workflows, ['lead_welcome']);
  assert.equal(STEP_INDEX.review, 6);
});

test('مسیر قدیمی تک‌مرحله‌ای هم سازگار مانده است', async () => {
  const s2 = freshServer();
  const base = await listen(s2.server);
  try {
    const c = new Client(base);
    await c.req('GET', '/install');
    const tok = await c.csrfFrom('/install');
    const r = await c.req('POST', '/install', {
      form: { _csrf: tok, clinic_name: 'کلینیک قدیمی', admin_name: 'مدیر قدیمی', admin_email: 'old@test.local', admin_password: 'OldPass123', admin_password2: 'OldPass123' },
    });
    assert.equal(r.status, 302);
    assert.equal(getSettings(s2.db).installed, '1');
    assert.ok(s2.db.prepare("SELECT * FROM users WHERE email='old@test.local'").get());
  } finally { await new Promise(r => s2.server.close(r)); }
});
