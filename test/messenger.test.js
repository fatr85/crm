// آزمون ماژول پیام‌رسان مشترک: ارسال پیام متنی به تلگرام/بله + گام پیام‌رسان در ورک‌فلو.
// نکته: هیچ ارسال شبکه‌ای واقعی انجام نمی‌شود؛ ارسال‌کننده تزریق‌شده (stub) آزمون می‌شود.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { boot, Client } from './helpers.js';
import { setMessengerSender, resetMessengerSender, sendTextMessage, messengerConfigured, messengerInfo } from '../src/messenger.js';
import { createWorkflow, runWorkflowsForEvent } from '../src/workflow.js';
import { encryptText } from '../src/util.js';
import { setSetting } from '../src/db.js';

let ctx, admin, doctor, customer, sent;
before(async () => {
  ctx = await boot({ seed: true });
  admin = new Client(ctx.base); await admin.login('admin@clinic.local', 'admin123');
  doctor = new Client(ctx.base); await doctor.login('doctor@clinic.local', 'doctor123');
  customer = new Client(ctx.base); await customer.login('customer@clinic.local', 'customer123');
  sent = [];
  // ارسال‌کنندهٔ آزمایشی به‌جای شبکه
  setMessengerSender(async (messenger, token, chatId, text, extra) => {
    sent.push({ messenger, token, chatId, text, extra });
    return { ok: true, id: sent.length };
  });
});
after(async () => {
  resetMessengerSender();
  await ctx.close();
});

// ---------- ماژول پیام‌رسان ----------

test('messengerConfigured وقتی توکن و شناسهٔ چت تنظیم شده باشد درست است', async () => {
  setSetting(ctx.db, 'messenger_type', 'telegram', 1);
  setSetting(ctx.db, 'messenger_token_enc', encryptText('123:ABC'), 1, true);
  setSetting(ctx.db, 'messenger_chat_id', '998877', 1);
  assert.equal(messengerConfigured(ctx.db), true);
});

test('messengerConfigured وقتی تنظیمات ناقص باشد false است', async () => {
  const db2 = ctx.db;
  setSetting(db2, 'messenger_token_enc', '', 1, true);
  assert.equal(messengerConfigured(db2), false);
  setSetting(db2, 'messenger_token_enc', encryptText('123:ABC'), 1, true);
  setSetting(db2, 'messenger_chat_id', '', 1);
  assert.equal(messengerConfigured(db2), false);
});

test('messengerInfo نوع پیام‌رسان را گزارش می‌کند و توکن را افشا نمی‌کند', async () => {
  setSetting(ctx.db, 'messenger_chat_id', '998877', 1);
  const info = messengerInfo(ctx.db);
  assert.equal(info.type, 'telegram');
  assert.equal(info.configured, true);
  assert.ok(!JSON.stringify(info).includes('123:ABC'), 'توکن نباید افشا شود');
});

test('sendTextMessage متن را به پیام‌رسان تنظیم‌شده می‌فرستد', async () => {
  sent.length = 0;
  const res = await sendTextMessage(ctx.db, 'سلام، این یک پیام آزمایشی است');
  assert.equal(res.ok, true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].messenger, 'telegram');
  assert.equal(sent[0].chatId, '998877');
  assert.ok(sent[0].text.includes('سلام'));
});

test('sendTextMessage وقتی پیام‌رسان تنظیم نشده باشد خطای فارسی می‌دهد', async () => {
  setSetting(ctx.db, 'messenger_token_enc', '', 1, true);
  await assert.rejects(() => sendTextMessage(ctx.db, 'x'), /پیام‌رسان/);
  setSetting(ctx.db, 'messenger_token_enc', encryptText('123:ABC'), 1, true);
});

test('sendTextMessage برای بله از ارسال‌کنندهٔ بله استفاده می‌کند', async () => {
  sent.length = 0;
  setSetting(ctx.db, 'messenger_type', 'bale', 1);
  await sendTextMessage(ctx.db, 'پیام بله');
  assert.equal(sent[0].messenger, 'bale');
  setSetting(ctx.db, 'messenger_type', 'telegram', 1);
});

test('sendTextMessage توکن را در پیام خطا لو نمی‌دهد', async () => {
  setMessengerSender(async () => { throw new Error('network down: token=123:ABC'); });
  await assert.rejects(() => sendTextMessage(ctx.db, 'x'), (err) => {
    assert.ok(!err.message.includes('123:ABC'), 'توکن نباید در پیام خطا باشد');
    return true;
  });
  setMessengerSender(async (messenger, token, chatId, text, extra) => { sent.push({ messenger, token, chatId, text, extra }); return { ok: true }; });
});

// ---------- گام پیام‌رسان در ورک‌فلو ----------

test('گام send_messenger پیام را به پیام‌رسان می‌فرستد', async () => {
  sent.length = 0;
  const w = createWorkflow(ctx.db, {
    name: 'اعلان پیام‌رسان خودکار',
    event: 'customer.created',
    steps: [{ type: 'send_messenger', config: { text: 'پرونده شما به‌روزرسانی شد' } }],
    createdBy: 1,
  });
  const cust = ctx.db.prepare("SELECT id FROM users WHERE role='customer' ORDER BY id LIMIT 1").get();
  const res = await runWorkflowsForEvent(ctx.db, 'customer.created', {
    entityType: 'customer', entityId: cust.id, actor: { id: 1, role: 'admin' }, ip: '', settings: {},
  });
  const run = res.find(r => r.workflow_id === w.id);
  assert.ok(run);
  assert.equal(run.status, 'success', run.error || '');
  assert.equal(sent.length, 1);
  assert.ok(sent[0].text.includes('به‌روزرسانی شد'));
});

test('گام send_messenger با متن خالی ناموفق می‌شود و علت ثبت می‌شود', async () => {
  const w = createWorkflow(ctx.db, {
    name: 'پیام خالی', event: 'animal.created',
    steps: [{ type: 'send_messenger', config: { text: '   ' } }], createdBy: 1,
  });
  const cust = ctx.db.prepare("SELECT id FROM users WHERE role='customer' ORDER BY id LIMIT 1").get();
  const res = await runWorkflowsForEvent(ctx.db, 'animal.created', {
    entityType: 'animal', entityId: cust.id, actor: { id: 1, role: 'admin' }, ip: '', settings: {},
  });
  const run = res.find(r => r.workflow_id === w.id);
  assert.equal(run.status, 'failed');
  assert.ok(run.error.length > 0);
});

test('گام send_messenger متن را می‌تواند با قالب موجودیت ترکیب کند', async () => {
  sent.length = 0;
  const cust = ctx.db.prepare("SELECT id,name FROM users WHERE role='customer' ORDER BY id LIMIT 1").get();
  createWorkflow(ctx.db, {
    name: 'پیام با نام', event: 'medical_record.created',
    steps: [{ type: 'send_messenger', config: { text: 'سلام ${name}' } }], createdBy: 1,
  });
  await runWorkflowsForEvent(ctx.db, 'medical_record.created', {
    entityType: 'customer', entityId: cust.id, actor: { id: 1, role: 'admin' }, ip: '', settings: {},
  });
  assert.equal(sent.length, 1);
  assert.ok(sent[0].text.includes(cust.name), 'نام موجودیت باید در متن جایگزین شود');
});

test('گام send_messenger وقتی پیام‌رسان تنظیم نشده باشد ناموفق می‌شود', async () => {
  setSetting(ctx.db, 'messenger_token_enc', '', 1, true);
  const w = createWorkflow(ctx.db, {
    name: 'بدون پیام‌رسان', event: 'appointment.cancelled',
    steps: [{ type: 'send_messenger', config: { text: 'x' } }], createdBy: 1,
  });
  const cust = ctx.db.prepare("SELECT id FROM users WHERE role='customer' ORDER BY id LIMIT 1").get();
  const res = await runWorkflowsForEvent(ctx.db, 'appointment.cancelled', {
    entityType: 'appointment', entityId: cust.id, actor: { id: 1, role: 'admin' }, ip: '', settings: {},
  });
  const run = res.find(r => r.workflow_id === w.id);
  assert.equal(run.status, 'failed');
  assert.ok(/پیام‌رسان/.test(run.error), run.error);
  setSetting(ctx.db, 'messenger_token_enc', encryptText('123:ABC'), 1, true);
});

// ---------- پنل مدیریتی ----------

test('پنل پیام‌رسان برای مدیر باز است و وضعیت را نشان می‌دهد', async () => {
  const r = await admin.req('GET', '/admin/messenger');
  assert.equal(r.status, 200);
  assert.ok(r.text.includes('پیام‌رسان'));
});

test('پنل پیام‌رسان برای مشتری مسدود است', async () => {
  const r = await customer.req('GET', '/admin/messenger');
  assert.equal(r.status, 403);
});

test('ارسال پیام آزمایشی از پنل مدیر گزارش نتیجه می‌دهد', async () => {
  sent.length = 0;
  const tok = await admin.csrfFrom('/admin/messenger');
  const r = await admin.req('POST', '/admin/messenger/test', {
    form: { _csrf: tok, message: 'پیام آزمایشی از پنل مدیر' },
  });
  assert.ok([302, 200].includes(r.status), r.text.slice(0, 200));
  assert.equal(sent.length, 1);
  assert.ok(sent[0].text.includes('آزمایشی'));
});

test('ارسال پیام آزمایشی بدون توکن CSRF رد می‌شود', async () => {
  const r = await admin.req('POST', '/admin/messenger/test', { form: { message: 'بدون توکن' } });
  assert.equal(r.status, 403);
});

test('ارسال پیام آزمایشی با متن خالی رد می‌شود', async () => {
  const tok = await admin.csrfFrom('/admin/messenger');
  const r = await admin.req('POST', '/admin/messenger/test', { form: { _csrf: tok, message: '   ' } });
  assert.ok([302, 400].includes(r.status));
  assert.ok(r.location?.includes('err=') || r.status === 400);
});

// ---------- نشانی پایهٔ API (پراکسی/درگاه داخلی) ----------

test('نشانی پایهٔ API از پنل مدیر ذخیره و نمایش داده می‌شود', async () => {
  const tok = await admin.csrfFrom('/admin/messenger');
  const r = await admin.req('POST', '/admin/messenger/api-base', {
    form: { _csrf: tok, api_base: 'https://proxy.example.com/' },
  });
  assert.ok([302, 200].includes(r.status));
  const row = ctx.db.prepare("SELECT value FROM settings WHERE key='messenger_api_base'").get();
  assert.equal(row.value, 'https://proxy.example.com');
  const page = await admin.req('GET', '/admin/messenger');
  assert.ok(page.text.includes('proxy.example.com'), 'نشانی باید در پنل نمایش داده شود');
});

test('نشانی پایهٔ API نامعتبر رد می‌شود', async () => {
  const tok = await admin.csrfFrom('/admin/messenger');
  const r = await admin.req('POST', '/admin/messenger/api-base', {
    form: { _csrf: tok, api_base: 'ftp://bad-host' },
  });
  assert.ok([302, 400].includes(r.status));
  const row = ctx.db.prepare("SELECT value FROM settings WHERE key='messenger_api_base'").get();
  assert.equal(row.value, 'https://proxy.example.com', 'مقدار نامعتبر نباید ذخیره شود');
});

test('پنل پیام‌رسان برای مشتری مسدود است و POST هم مسدود است', async () => {
  const r = await customer.req('POST', '/admin/messenger/test', { form: { message: 'x' } });
  assert.equal(r.status, 403);
});
