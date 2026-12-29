// ویزارد نصب چندمرحله‌ای: بررسی محیط → پایگاه‌داده → کلینیک → مدیر → پایان.
// ماژول مستقل از app.js تا ویزارد بتواند پیش از هر نشست و پیش از نصب هم اجرا شود.
import fs from 'node:fs';
import path from 'node:path';

export const INSTALL_STEPS = [
  { key: 'env', title: 'بررسی محیط', hint: 'نسخه Node، دسترسی پوشه‌ها و ابزارهای لازم را بررسی می‌کنیم.' },
  { key: 'database', title: 'پایگاه‌داده', hint: 'محل ذخیرهٔ پایگاه‌داده را تعیین و دسترسی آن را می‌آزماییم.' },
  { key: 'clinic', title: 'اطلاعات کلینیک', hint: 'نام، تلفن و نشانی کلینیک را وارد کنید.' },
  { key: 'admin', title: 'حساب مدیر', hint: 'حساب مدیر سامانه را می‌سازیم.' },
  { key: 'done', title: 'تکمیل نصب', hint: 'نصب تمام شد؛ اکنون وارد شوید.' },
];

export const MIN_NODE_MAJOR = 22;
export const MIN_NODE_MINOR = 5;

function check(key, label, status, detail, hint = '') {
  return { key, label, status, detail, hint };
}

// checkEnvironment: بررسی پیش‌نیازهای نصب.
// ورودی: { dataDir, dbPath } — خروجی: { status, checks: [...] }
export function checkEnvironment({ dataDir = process.cwd(), dbPath = '' } = {}) {
  const checks = [];

  // ۱) نسخه Node
  const major = Number(process.versions.node.split('.')[0]);
  const minor = Number(process.versions.node.split('.')[1] || 0);
  const nodeOk = major > MIN_NODE_MAJOR || (major === MIN_NODE_MAJOR && minor >= MIN_NODE_MINOR);
  checks.push(check('node_version', 'نسخه Node.js', nodeOk ? 'ok' : 'fail',
    `نسخه نصب‌شده: ${process.versions.node} (حداقل لازم: ${MIN_NODE_MAJOR}.${MIN_NODE_MINOR})`,
    nodeOk ? '' : 'برای اجرای سامانه باید Node.js به‌روزرسانی شود.'));

  // ۲) پوشه داده قابل نوشتن
  let dataWritable = false;
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    const probe = path.join(dataDir, `.write-probe-${process.pid}`);
    fs.writeFileSync(probe, 'ok');
    fs.rmSync(probe);
    dataWritable = true;
  } catch { dataWritable = false; }
  checks.push(check('data_writable', 'دسترسی نوشتن پوشهٔ داده', dataWritable ? 'ok' : 'fail',
    `مسیر: ${dataDir}`,
    dataWritable ? '' : 'دسترسی نوشتن روی پوشهٔ داده وجود ندارد. سطح دسترسی پوشه را اصلاح کنید.'));

  // ۳) پوشهٔ بکاپ
  let backupWritable = false;
  const backupDir = path.join(dataDir, 'backups');
  try {
    fs.mkdirSync(backupDir, { recursive: true });
    const probe = path.join(backupDir, `.probe-${process.pid}`);
    fs.writeFileSync(probe, 'ok');
    fs.rmSync(probe);
    backupWritable = true;
  } catch { backupWritable = false; }
  checks.push(check('backup_writable', 'دسترسی نوشتن پوشهٔ بکاپ', backupWritable ? 'ok' : 'fail',
    `مسیر: ${backupDir}`,
    backupWritable ? '' : 'پوشهٔ بکاپ قابل نوشتن نیست.'));

  // ۴) پوشهٔ آپلود
  let uploadWritable = false;
  const uploadDir = path.join(dataDir, 'uploads');
  try {
    fs.mkdirSync(uploadDir, { recursive: true });
    const probe = path.join(uploadDir, `.probe-${process.pid}`);
    fs.writeFileSync(probe, 'ok');
    fs.rmSync(probe);
    uploadWritable = true;
  } catch { uploadWritable = false; }
  checks.push(check('upload_writable', 'دسترسی نوشتن پوشهٔ آپلود', uploadWritable ? 'ok' : 'fail',
    `مسیر: ${uploadDir}`,
    uploadWritable ? '' : 'پوشهٔ آپلود قابل نوشتن نیست.'));

  // ۵) ماژول داخلی SQLite
  let sqliteOk = false, sqliteDetail = '';
  try {
    const mod = createRequire()('node:sqlite');
    sqliteOk = typeof mod.DatabaseSync === 'function';
    sqliteDetail = sqliteOk ? 'node:sqlite در دسترس است.' : 'node:sqlite یافت نشد.';
  } catch (e) {
    sqliteOk = false;
    sqliteDetail = 'node:sqlite در دسترس نیست: ' + (e.message || e);
  }
  checks.push(check('sqlite', 'موتور پایگاه‌دادهٔ داخلی', sqliteOk ? 'ok' : 'fail', sqliteDetail,
    sqliteOk ? '' : 'بدون node:sqlite سامانه اجرا نمی‌شود.'));

  // ۶) حافظهٔ کافی
  const memMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
  const memOk = memMb < 1500;
  checks.push(check('memory', 'مصرف حافظهٔ فرایند', memOk ? 'ok' : 'warn',
    `مصرف فعلی: حدود ${memMb} مگابایت`,
    memOk ? '' : 'مصرف حافظه بالاست؛ اگر خطاهایی دیدید مقدار حافظه هاست را بررسی کنید.'));

  // ۷) مسیر پایگاه‌داده (در صورت تعیین)
  if (dbPath) {
    let dbOk = true, dbDetail = 'پوشهٔ پایگاه‌داده در دسترس است.';
    try {
      const dir = path.dirname(path.resolve(dbPath));
      const probe = path.join(dir, `.db-probe-${process.pid}`);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(probe, 'ok');
      fs.rmSync(probe);
    } catch (e) {
      dbOk = false;
      dbDetail = 'دسترسی به مسیر پایگاه‌داده وجود ندارد: ' + (e.message || e);
    }
    checks.push(check('db_path', 'مسیر پایگاه‌داده', dbOk ? 'ok' : 'fail', dbDetail,
      dbOk ? '' : 'مسیر پایگاه‌داده را تغییر دهید یا دسترسی پوشه را اصلاح کنید.'));
  }

  const status = checks.some(c => c.status === 'fail') ? 'fail' : (checks.some(c => c.status === 'warn') ? 'warn' : 'ok');
  return { status, checks, nodeVersion: process.versions.node };
}

// require سازگار با ESM برای بارگذاری ماژول داخلی node:sqlite
import { createRequire as _createRequire } from 'node:module';
let _req = null;
function createRequire() {
  if (!_req) _req = _createRequire(import.meta.url);
  return _req;
}

// ---------- اعتبارسنجی مراحل ----------

export const STEP_KEYS = INSTALL_STEPS.map(s => s.key);

export function stepIndex(key) {
  const i = STEP_KEYS.indexOf(key);
  return i < 0 ? 0 : i;
}

export function isValidStep(key) {
  return STEP_KEYS.includes(key);
}

// اعتبارسنجی فرم مرحلهٔ کلینیک
export function validateClinicForm(form) {
  const name = String(form.clinic_name || '').trim();
  const phone = String(form.clinic_phone || '').trim();
  const address = String(form.clinic_address || '').trim();
  if (name.length < 2) return { error: 'نام کلینیک باید حداقل ۲ حرف باشد.' };
  if (name.length > 120) return { error: 'نام کلینیک حداکثر ۱۲۰ حرف است.' };
  if (phone && !/^[\d\s\-+()]{6,20}$/.test(phone)) return { error: 'شمارهٔ تلفن معتبر نیست.' };
  if (address.length > 300) return { error: 'نشانی حداکثر ۳۰۰ حرف است.' };
  return { clinic_name: name, clinic_phone: phone.slice(0, 20), clinic_address: address.slice(0, 300) };
}

// اعتبارسنجی فرم مرحلهٔ مدیر
export function validateAdminForm(form) {
  const name = String(form.admin_name || '').trim();
  const email = String(form.admin_email || '').trim().toLowerCase();
  const pw = String(form.admin_password || '');
  const pw2 = String(form.admin_password2 || '');
  if (name.length < 2) return { error: 'نام مدیر باید حداقل ۲ حرف باشد.' };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) return { error: 'ایمیل مدیر معتبر نیست.' };
  if (pw.length < 8) return { error: 'رمز عبور باید حداقل ۸ حرف باشد.' };
  if (pw !== pw2) return { error: 'تکرار رمز عبور باید با رمز عبور یکسان باشد.' };
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return { error: 'رمز عبور باید شامل حرف و رقم باشد.' };
  return { admin_name: name.slice(0, 100), admin_email: email, admin_password: pw };
}
