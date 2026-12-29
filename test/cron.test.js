// آزمون سرتاسری حالت «--cron» در server.js:
// فرمان واقعی cron (پردازهٔ جداگانه) باید قواعد زمان‌بندی‌شدهٔ سررسیدشده را اجرا کند
// و گام «ارسال پیام» را به پیام‌رسان برساند.
// نکته: در این آزمون هیچ درخواست شبکه‌ای بیرونی انجام نمی‌شود؛ پیام‌ها با قابلیت
// «صف پیام محلی» (MESSENGER_SINK_FILE) در یک فایل ثبت می‌شوند.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { openDb, setDbPathForLock, setSetting } from '../src/db.js';
import { seedDemo } from '../src/seed.js';
import { createWorkflow } from '../src/workflow.js';
import { encryptText } from '../src/util.js';

let dir, dbPath, db, sinkPath;

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vetclinic-cron-'));
  dbPath = path.join(dir, 'cron.db');
  sinkPath = path.join(dir, 'messages.jsonl');
  setDbPathForLock(dbPath);
  db = openDb(dbPath);
  seedDemo(db, {});
});
after(async () => {
  try { db.close(); } catch { /* از قبل بسته شده */ }
  fs.rmSync(dir, { recursive: true, force: true });
});

function runCron(env = {}) {
  const out = execFileSync(process.execPath, ['server.js', '--cron'], {
    cwd: path.resolve(import.meta.dirname, '..'),
    env: { ...process.env, DB_PATH: dbPath, MESSENGER_SINK_FILE: sinkPath, ...env },
    encoding: 'utf8',
    timeout: 30000,
  });
  return JSON.parse(out.trim());
}

function sinkMessages() {
  if (!fs.existsSync(sinkPath)) return [];
  return fs.readFileSync(sinkPath, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
}

function firstCustomer() {
  return db.prepare("SELECT id,name FROM users WHERE role='customer' AND deleted_at IS NULL ORDER BY id LIMIT 1").get();
}

// ---------- اجرای واقعی فرمان --cron ----------

test('فرمان --cron خروجی JSON معتبر برمی‌گرداند', () => {
  const parsed = runCron();
  assert.ok(parsed && typeof parsed === 'object');
  assert.ok('reminders' in parsed);
  assert.ok('workflows' in parsed);
  assert.ok(Array.isArray(parsed.workflows));
});

test('قاعدهٔ روزانهٔ سررسیدشده در اجرای واقعی cron اجرا و در گزارش آمده است', () => {
  const cust = firstCustomer();
  const rule = createWorkflow(db, {
    name: 'گزارش کرون شبانه',
    event: 'scheduled.daily',
    schedule: { kind: 'daily', time: '00:01' },
    conditions: [{ field: 'id', op: 'eq', value: cust.id }],
    steps: [{ type: 'add_note', config: { text: 'گزارش کرون اجرا شد' } }],
    createdBy: 1,
  });
  const parsed = runCron();
  const entry = parsed.workflows.find(w => w.id === rule.id);
  assert.ok(entry, 'قاعده باید در گزارش cron بیاید: ' + JSON.stringify(parsed));
  assert.equal(entry.ok, 1);
  assert.equal(entry.failed, 0);
  const prof = db.prepare('SELECT notes FROM customer_profiles WHERE user_id=?').get(cust.id);
  assert.ok(String(prof.notes).includes('گزارش کرون اجرا شد'), prof.notes);
  // اجرای دوباره در همان روز نباید تکرار شود
  const parsed2 = runCron();
  assert.ok(!parsed2.workflows.some(w => w.id === rule.id), 'اجرای دوباره در همان روز نباید رخ دهد');
});

test('قواعد بازه‌ای در اجرای واقعی cron سررسید می‌شوند', () => {
  const cust = firstCustomer();
  const rule = createWorkflow(db, {
    name: 'بازه‌ای کرون',
    event: 'scheduled.interval',
    schedule: { kind: 'interval', minutes: 1 },
    conditions: [{ field: 'id', op: 'eq', value: cust.id }],
    steps: [{ type: 'add_note', config: { text: 'اجرای بازه‌ای کرون' } }],
    createdBy: 1,
  });
  const parsed = runCron();
  const entry = parsed.workflows.find(w => w.id === rule.id);
  assert.ok(entry, JSON.stringify(parsed));
  assert.equal(entry.ok, 1);
});

test('گام ارسال پیام در اجرای واقعی cron به پیام‌رسان می‌رسد', () => {
  fs.rmSync(sinkPath, { force: true });
  setSetting(db, 'messenger_type', 'telegram', 1);
  setSetting(db, 'messenger_token_enc', encryptText('123:ABC'), 1, true);
  setSetting(db, 'messenger_chat_id', '998877', 1);

  const cust = firstCustomer();
  const rule = createWorkflow(db, {
    name: 'پیام کرون',
    event: 'scheduled.interval',
    schedule: { kind: 'interval', minutes: 1 },
    conditions: [{ field: 'id', op: 'eq', value: cust.id }],
    steps: [{ type: 'send_messenger', config: { text: 'سلام ${name}، نوبت شما یادآوری شد.' } }],
    createdBy: 1,
  });
  const parsed = runCron();
  const entry = parsed.workflows.find(w => w.id === rule.id);
  assert.ok(entry, JSON.stringify(parsed));
  assert.equal(entry.failed, 0, JSON.stringify(entry));
  assert.equal(entry.ok, 1);

  // پیام باید در صف پیام محلی ثبت شده باشد
  const msgs = sinkMessages();
  const msg = msgs.find(m => m.text.includes('یادآوری شد'));
  assert.ok(msg, 'پیام باید ثبت شود: ' + JSON.stringify(msgs));
  assert.equal(msg.messenger, 'telegram');
  assert.equal(msg.chatId, '998877');
  assert.ok(msg.text.includes(cust.name), msg.text);
  // توکن هرگز در پیام ثبت‌شده نباید باشد
  assert.ok(!JSON.stringify(msgs).includes('123:ABC'), 'توکن نباید در صف پیام ذخیره شود');

  // تاریخچهٔ اجرا باید موفق باشد
  const run = db.prepare('SELECT * FROM workflow_runs WHERE workflow_id=? ORDER BY id DESC LIMIT 1').get(rule.id);
  assert.equal(run.status, 'success', run.error || '');
});

test('توکن پیام‌رسان در متن خطای ناموفق افشا نمی‌شود', () => {
  // صف پیام محلی خراب می‌شود تا ارسال ناموفق گزارش شود
  const cust = firstCustomer();
  const rule = createWorkflow(db, {
    name: 'پیام خراب کرون',
    event: 'scheduled.interval',
    schedule: { kind: 'interval', minutes: 1 },
    conditions: [{ field: 'id', op: 'eq', value: cust.id }],
    steps: [{ type: 'send_messenger', config: { text: 'آزمایش' } }],
    createdBy: 1,
  });
  // مسیری که ساختن آن ممکن نیست (یک فایل معمولی به‌جای دایرکتوری)
  const blocker = path.join(dir, 'not-a-dir');
  fs.writeFileSync(blocker, 'x');
  runCron({ MESSENGER_SINK_FILE: path.join(blocker, 'messages.jsonl') });
  const run = db.prepare('SELECT * FROM workflow_runs WHERE workflow_id=? ORDER BY id DESC LIMIT 1').get(rule.id);
  assert.equal(run.status, 'failed', 'ارسال باید ناموفق ثبت شود');
  assert.ok(!String(run.error).includes('123:ABC'), run.error);
});
