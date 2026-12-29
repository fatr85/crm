// ورودی سرور: اجرای HTTP روی 0.0.0.0، حالت‌های --seed / --cron / --backup برای cPanel بدون SSH.
// راهنمای cPanel: docs/deployment/cpanel-install.md — فایل را در File Manager آپلود و اکسترکت کنید،
// در cPanel > Setup Node.js App یک اپ با Startup File = server.js بسازید (بدون نیاز به npm install؛
// فقط کتابخانه استاندارد Node >= 22.5 و node:sqlite داخلی استفاده می‌شود).
import http from 'node:http';
import { openDb, getSettings, setDbPathForLock } from './src/db.js';
import { createApp } from './src/app.js';
import { seedDemo } from './src/seed.js';
import * as BK from './src/backup.js';
import { notify } from './src/audit.js';
import { tehranParts, tehranDateStr, fmtJalali } from './src/time.js';
import * as AUTO from './src/automation.js';
import * as CRM from './src/crm.js';

const DB_PATH = process.env.DB_PATH || new URL('./data/clinic.db', import.meta.url).pathname;
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

async function cronTick(db) {
  const s = getSettings(db);
  const nowTehran = tehranParts(new Date());
  const hhmm = `${String(nowTehran.hour).padStart(2, '0')}:${String(nowTehran.minute).padStart(2, '0')}`;
  const today = tehranDateStr(new Date());
  const out = { backup: null, reminders: 0, automation: null, overdueTasks: 0, pruned: 0 };

  // بکاپ روزانه: اگر زمان گذشته و امروز بکاپ موفق نداریم
  if (s.backup_enabled === '1' && (s.backup_time || '02:00') <= hhmm) {
    const doneToday = db.prepare(`SELECT COUNT(*) c FROM backup_logs WHERE status='success' AND substr(datetime(started_at,'+210 minutes'),1,10)=?`).get(today).c;
    if (!doneToday) {
      try {
        const r = await BK.runScheduledBackup(db, DB_PATH, { actor: null });
        out.backup = { fileName: r.fileName, error: r.error || null };
      } catch (e) { out.backupError = String(e.message || e); }
    }
  }

  // یادآوری نوبت فردا (بدون تکرار در همان روز)
  const rows = db.prepare(`SELECT a.id, a.starts_at, a.customer_id, a.doctor_id, an.name AS animal_name FROM appointments a JOIN animals an ON an.id=a.animal_id
    WHERE a.deleted_at IS NULL AND a.status IN ('pending','confirmed') AND a.starts_at >= ? AND a.starts_at < ?`)
    .all(new Date().toISOString(), new Date(Date.now() + 24 * 3600 * 1000).toISOString());
  for (const r of rows) {
    const marker = `یادآوری نوبت #${r.id}`;
    const exists = db.prepare(`SELECT 1 FROM notifications WHERE user_id=? AND title LIKE ? LIMIT 1`).get(r.customer_id, marker + '%');
    if (!exists) {
      notify(db, r.customer_id, marker, `نوبت «${r.animal_name}» در ${fmtJalali(r.starts_at, { withTime: true })} برگزار می‌شود. لطفاً به‌موقع حاضر شوید.`);
      notify(db, r.doctor_id, marker, `یادآوری نوبت ${r.animal_name} در ${fmtJalali(r.starts_at, { withTime: true })}`);
      out.reminders++;
    }
  }

  // اکشن‌های تأخیری صف‌شده ورک‌فلوها
  try { out.automation = await AUTO.runQueue(db); } catch (e) { out.automationError = String(e.message || e); }

  // هشدار انقضای بیمه/شناسنامه دامی (یک‌بار در روز برای هر مدرک)
  try { out.insurance = await AUTO.runInsuranceReminders(db, s); } catch (e) { out.insuranceError = String(e.message || e); }

  // تریگر «وظیفه از موعد گذشته» (یک‌بار برای هر وظیفه)
  const nowIso = new Date().toISOString();
  const overdue = db.prepare(`SELECT * FROM tasks WHERE status='open' AND deleted_at IS NULL AND due_at IS NOT NULL
    AND due_at < ? AND overdue_notified_at IS NULL LIMIT 50`).all(nowIso);
  for (const t of overdue) {
    try { await AUTO.trigger(db, { entityType: 'task', event: 'overdue', entityId: t.id }); } catch (e) { console.error('overdue trigger', e.message); }
    db.prepare('UPDATE tasks SET overdue_notified_at=? WHERE id=?').run(nowIso, t.id);
    out.overdueTasks++;
  }
  try { out.pruned = AUTO.pruneRuns(db, 2000); } catch { /* پاک‌سازی اختیاری */ }

  out.checkedAtTehran = hhmm;
  return out;
}

async function main() {
  const mode = process.argv[2];
  setDbPathForLock(DB_PATH);
  const db = openDb(DB_PATH);
  if (mode === '--seed') {
    seedDemo(db, {});
    const admin = db.prepare("SELECT id FROM users WHERE role='admin' ORDER BY id LIMIT 1").get();
    CRM.ensurePipeline(db, {});
    CRM.crmDemoData(db, { ownerId: admin?.id ?? null });
    for (const key of ['lead_welcome', 'high_value_deal', 'deal_won_celebrate', 'appointment_done_followup']) {
      const tpl = AUTO.TEMPLATES.find(t => t.key === key);
      if (tpl && !db.prepare('SELECT id FROM workflows WHERE template_key=?').get(key)) {
        AUTO.createWorkflow(db, AUTO.templateToWorkflow(tpl), admin?.id ?? null);
      }
    }
    console.log('داده نمونه بارگذاری شد: admin@clinic.local / doctor@clinic.local / customer@clinic.local (+ CRM و ۴ ورک‌فلو)');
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
  // زمان‌بند درون‌پردازشی اختیاری (به‌جای Cron هاست؛ برای اجرای اکشن‌های تأخیری و یادآوری‌ها)
  if (process.env.CRON_INTERNAL === '1') {
    const everyMin = Math.max(1, Number(process.env.CRON_INTERVAL_MIN || 5));
    const timer = setInterval(() => { cronTick(db).then(r => console.log('cron', JSON.stringify(r))).catch(e => console.error('cron', e.message)); }, everyMin * 60000);
    timer.unref?.();
    console.log(`زمان‌بند داخلی فعال است (هر ${everyMin} دقیقه).`);
  }
}
main();
