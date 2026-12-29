// ورودی سرور: اجرای HTTP روی 0.0.0.0، حالت‌های --seed / --cron / --backup برای cPanel بدون SSH.
// راهنمای cPanel: docs/deployment/cpanel-install.md — فایل را در File Manager آپلود و اکسترکت کنید،
// در cPanel > Setup Node.js App یک اپ با Startup File = server.js بسازید (بدون نیاز به npm install؛
// فقط کتابخانه استاندارد Node >= 22.5 و node:sqlite داخلی استفاده می‌شود).
import http from 'node:http';
import { openDb, getSettings, setDbPathForLock } from './src/db.js';
import { createApp } from './src/app.js';
import { seedDemo } from './src/seed.js';
import * as BK from './src/backup.js';
import * as W from './src/workflow.js';
import { notify } from './src/audit.js';
import { tehranParts, tehranDateStr, fmtJalali, addDays } from './src/time.js';

const DB_PATH = process.env.DB_PATH || new URL('./data/clinic.db', import.meta.url).pathname;
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

// اجرای قواعد ورک‌فلوی زمان‌بندی‌شده که سررسید شده‌اند.
// موجودیت هدف هر قاعده، مشتری است تا شرط‌ها و گام‌ها (مثل یادداشت یا اعلان) روی آن اجرا شوند.
async function runScheduledWorkflows(db, now = new Date()) {
  const due = W.dueWorkflows(db, { now });
  const summary = [];
  if (!due.length) return summary;
  const customers = db.prepare("SELECT id FROM users WHERE role='customer' AND deleted_at IS NULL AND is_active=1").all();
  for (const rule of due) {
    let ok = 0, failed = 0, skipped = 0;
    for (const c of customers) {
      try {
        const runs = await W.runWorkflowsForEvent(db, rule.event, {
          entityType: 'customer', entityId: c.id, actor: null, ip: '', settings: getSettings(db),
        });
        for (const r of runs) {
          if (r.workflow_id !== rule.id) continue;
          if (r.status === 'success') ok++;
          else if (r.status === 'failed') failed++;
          else skipped++;
        }
      } catch (e) {
        failed++;
        console.error('scheduled workflow error', rule.id, e.message);
      }
    }
    W.markWorkflowRun(db, rule.id, { now });
    summary.push({ id: rule.id, name: rule.name, event: rule.event, ok, failed, skipped });
  }
  return summary;
}

async function cronTick(db) {
  const s = getSettings(db);
  const nowTehran = tehranParts(new Date());
  const hhmm = `${String(nowTehran.hour).padStart(2, '0')}:${String(nowTehran.minute).padStart(2, '0')}`;
  const today = tehranDateStr(new Date());
  // بکاپ روزانه: اگر زمان گذشته و امروز بکاپ موفق نداریم
  let backupResult = null;
  if (s.backup_enabled === '1' && (s.backup_time || '02:00') <= hhmm) {
    const doneToday = db.prepare(`SELECT COUNT(*) c FROM backup_logs WHERE status='success' AND substr(datetime(started_at,'+210 minutes'),1,10)=?`).get(today).c;
    if (!doneToday) {
      backupResult = await BK.runScheduledBackup(db, DB_PATH, { actor: null })
        .then(r => ({ fileName: r.fileName, error: r.error || null }))
        .catch(e => ({ backupError: String(e.message || e) }));
    }
  }
  // یادآوری نوبت فردا (بدون تکرار در همان روز)
  const tomorrow = addDays(today, 30);
  const rows = db.prepare(`SELECT a.id, a.starts_at, a.customer_id, a.doctor_id, an.name AS animal_name FROM appointments a JOIN animals an ON an.id=a.animal_id
    WHERE a.deleted_at IS NULL AND a.status IN ('pending','confirmed') AND a.starts_at >= ? AND a.starts_at < ?`)
    .all(new Date().toISOString(), new Date(Date.now() + 24 * 3600 * 1000).toISOString());
  let reminders = 0;
  for (const r of rows) {
    const marker = `یادآوری نوبت #${r.id}`;
    const exists = db.prepare(`SELECT 1 FROM notifications WHERE user_id=? AND title LIKE ? LIMIT 1`).get(r.customer_id, marker + '%');
    if (!exists) {
      notify(db, r.customer_id, marker, `نوبت «${r.animal_name}» در ${fmtJalali(r.starts_at, { withTime: true })} برگزار می‌شود. لطفاً به‌موقع حاضر شوید.`);
      notify(db, r.doctor_id, marker, `یادآوری نوبت ${r.animal_name} در ${fmtJalali(r.starts_at, { withTime: true })}`);
      reminders++;
    }
  }
  // قواعد ورک‌فلوی زمان‌بندی‌شده
  let workflows = [];
  try { workflows = await runScheduledWorkflows(db); }
  catch (e) { console.error('scheduled workflows error', e.message); }
  return { ...(backupResult ? { backup: backupResult } : {}), reminders, workflows, checkedAtTehran: hhmm };
}

async function main() {
  const mode = process.argv[2];
  setDbPathForLock(DB_PATH);
  const db = openDb(DB_PATH);
  if (mode === '--seed') {
    seedDemo(db, {});
    console.log('داده نمونه بارگذاری شد: admin@clinic.local / doctor@clinic.local / customer@clinic.local');
    process.exit(0);
  }
  if (mode === '--backup') {
    const r = await BK.runScheduledBackup(db, DB_PATH, { actor: null });
    console.log(JSON.stringify({ fileName: r.fileName, size: r.size, sent: r.sent, error: r.error }));
    process.exit(r.error ? 1 : 0);
  }
  if (mode === '--cron') {
    const out = await cronTick(db);
    console.log(JSON.stringify(out));
    process.exit(0);
  }
  const handle = createApp({ db, dbPath: DB_PATH });
  const server = http.createServer((req, res) => {
    handle(req, res).catch(e => {
      console.error('unhandled', e);
      if (!res.headersSent) { res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' }); res.end('خطای داخلی سرور'); }
    });
  });
  server.listen(PORT, HOST, () => console.log(`سامانه کلینیک روی http://${HOST}:${PORT} اجرا شد (DB: ${DB_PATH})`));
}
main();
