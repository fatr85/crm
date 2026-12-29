// حالت نصب چندمرحله‌ای؛ اطلاعات موقت در setting محرمانه install_draft نگهداری می‌شود
// و رمز عبور خام هرگز در دیسک یا کوکی ذخیره نمی‌شود.
import fs from 'node:fs';
import path from 'node:path';
import { getSettings, setSetting, writeInstallLock } from './db.js';
import { seedDemo } from './seed.js';
import { listCapabilities, setCapability } from './capabilities.js';

export const INSTALL_STEPS = ['environment', 'clinic', 'admin', 'capabilities', 'confirm'];

export function defaultInstallDraft(db) {
  const capabilities = {};
  for (const c of listCapabilities(db)) if (!c.is_core) capabilities[c.key] = !!c.enabled;
  return {
    clinic_name: getSettings(db).clinic_name || 'کلینیک دامپزشکی مهر',
    clinic_phone: '', clinic_address: '',
    admin_name: 'مدیر کلینیک', admin_email: '', admin_password_hash: '',
    seed_demo: true, capabilities,
  };
}

export function getInstallDraft(db) {
  const raw = getSettings(db).install_draft;
  if (!raw) return defaultInstallDraft(db);
  try {
    const parsed = JSON.parse(raw);
    return { ...defaultInstallDraft(db), ...parsed, capabilities: { ...defaultInstallDraft(db).capabilities, ...(parsed.capabilities || {}) } };
  } catch { return defaultInstallDraft(db); }
}

export function saveInstallDraft(db, draft) {
  const clean = {
    clinic_name: String(draft.clinic_name || '').slice(0, 120),
    clinic_phone: String(draft.clinic_phone || '').slice(0, 40),
    clinic_address: String(draft.clinic_address || '').slice(0, 300),
    admin_name: String(draft.admin_name || '').slice(0, 100),
    admin_email: String(draft.admin_email || '').trim().toLowerCase().slice(0, 180),
    admin_password_hash: String(draft.admin_password_hash || ''),
    seed_demo: !!draft.seed_demo,
    capabilities: { ...(draft.capabilities || {}) },
  };
  setSetting(db, 'install_draft', JSON.stringify(clean), null, true);
  return clean;
}

export function clearInstallDraft(db) { db.prepare("DELETE FROM settings WHERE key='install_draft'").run(); }

export function environmentChecks(db, dbPath) {
  const checks = [];
  const [major, minor] = String(process.versions.node || '0').split('.').map(Number);
  const nodeOk = major > 22 || (major === 22 && minor >= 5);
  checks.push({ key: 'node', label: `Node.js ${process.versions.node} (حداقل ۲۲.۵)`, ok: nodeOk, blocking: true, detail: nodeOk ? 'نسخه سازگار است' : 'نسخهNode.js را به ۲۲.۵ یا بالاتر ارتقا دهید' });
  let sqliteOk = false, sqliteVersion = '';
  try { sqliteVersion = db.prepare('SELECT sqlite_version() AS v').get().v; sqliteOk = true; } catch {}
  checks.push({ key: 'sqlite', label: `SQLite ${sqliteVersion || 'در دسترس'}`, ok: sqliteOk, blocking: true, detail: sqliteOk ? 'موتور داخلی node:sqlite فعال است' : 'node:sqlite در دسترس نیست' });
  const dir = dbPath === ':memory:' ? process.cwd() : path.dirname(path.resolve(dbPath));
  let writable = false;
  try { fs.mkdirSync(dir, { recursive: true }); fs.accessSync(dir, fs.constants.W_OK); writable = true; } catch {}
  checks.push({ key: 'writable', label: 'نوشتن در پوشه داده', ok: writable, blocking: true, detail: writable ? dir : 'پوشه داده قابل نوشتن نیست' });
  let disk = null;
  try { const st = fs.statfsSync(dir); disk = Number(st.bavail) * Number(st.bsize); } catch {}
  checks.push({ key: 'disk', label: 'فضای دیسک', ok: disk === null || disk >= 50 * 1024 * 1024, blocking: false, warning: disk !== null && disk < 50 * 1024 * 1024, detail: disk === null ? 'اطلاعات فضای دیسک در دسترس نیست' : `${Math.floor(disk / 1024 / 1024)} مگابایت آزاد (۵۰ مگابایت توصیه می‌شود)` });
  return checks;
}

export function completeInstall(db, draft) {
  const clinicName = String(draft.clinic_name || '').trim();
  const adminEmail = String(draft.admin_email || '').trim().toLowerCase();
  const adminName = String(draft.admin_name || '').trim();
  const passwordHash = String(draft.admin_password_hash || '');
  if (!clinicName || !adminName || !adminEmail || !passwordHash) throw new Error('اطلاعات کلینیک و مدیر اولیه کامل نیست');
  const ownTransaction = !db.isTransaction;
  let committed = false;
  if (ownTransaction) db.exec('BEGIN IMMEDIATE');
  try {
    const existing = db.prepare('SELECT * FROM users WHERE email=?').get(adminEmail);
    if (existing && existing.role !== 'admin') throw new Error('این ایمیل به حساب غیرمدیر تعلق دارد');
    let adminRow;
    if (draft.seed_demo) {
      seedDemo(db, {
        clinicName, clinicPhone: draft.clinic_phone || '', clinicAddress: draft.clinic_address || '',
        adminEmail, adminName, adminPasswordHash: passwordHash, lock: false,
      });
      adminRow = db.prepare('SELECT * FROM users WHERE email=?').get(adminEmail);
    } else {
      db.prepare('UPDATE clinics SET name=?, phone=?, address=? WHERE id=1').run(clinicName, String(draft.clinic_phone || '').slice(0, 40), String(draft.clinic_address || '').slice(0, 300));
      setSetting(db, 'clinic_name', clinicName, null);
      setSetting(db, 'clinic_phone', String(draft.clinic_phone || '').slice(0, 40), null);
      setSetting(db, 'clinic_address', String(draft.clinic_address || '').slice(0, 300), null);
      if (existing) adminRow = existing;
      else {
        const info = db.prepare("INSERT INTO users(role,name,email,password_hash) VALUES('admin',?,?,?)").run(adminName, adminEmail, passwordHash);
        adminRow = db.prepare('SELECT * FROM users WHERE id=?').get(Number(info.lastInsertRowid));
      }
    }
    if (!adminRow) throw new Error('حساب مدیر اولیه ساخته نشد');
    db.prepare('UPDATE users SET name=?, password_hash=?, is_active=1, deleted_at=NULL WHERE id=?').run(adminName, passwordHash, adminRow.id);
    adminRow = db.prepare('SELECT * FROM users WHERE id=?').get(adminRow.id);
    for (const c of listCapabilities(db)) {
      if (!c.is_core && Object.prototype.hasOwnProperty.call(draft.capabilities || {}, c.key)) setCapability(db, c.key, !!draft.capabilities[c.key], adminRow);
    }
    setSetting(db, 'installed', '1', adminRow.id);
    clearInstallDraft(db);
    if (ownTransaction) { db.exec('COMMIT'); committed = true; }
    writeInstallLock(db);
    return adminRow;
  } catch (e) {
    if (ownTransaction && !committed) { try { db.exec('ROLLBACK'); } catch {} }
    throw e;
  }
}

