// قابلیت‌ها (Capabilities): کلیدهای روشن/خاموش ماژول‌های سامانه.
// هر ماژول اصلی یک قابلیت دارد؛ مدیر می‌تواند ماژول‌های غیرهسته را غیرفعال کند.
// ماژول‌های هسته (is_core=1) همیشه فعال‌اند و در رابط قابل غیرفعال‌سازی نیستند.

export const DEFAULT_CAPABILITIES = [
  { key: 'auth', label: 'احراز هویت و نشست‌ها', description: 'ورود، خروج و مدیریت نشست کاربران', is_core: 1 },
  { key: 'customers', label: 'مشتریان', description: 'مدیریت مشتریان و انتساب پزشک', is_core: 1 },
  { key: 'animals', label: 'حیوانات و پرونده', description: 'ثبت حیوان و پرونده پزشکی', is_core: 1 },
  { key: 'appointments', label: 'نوبت‌دهی و تقویم', description: 'رزرو، تقویم و مدیریت نوبت‌ها', is_core: 0 },
  { key: 'online_booking', label: 'رزرو آنلاین مشتری', description: 'امکان رزرو نوبت توسط مشتری از پنل خود', is_core: 0 },
  { key: 'medical_records', label: 'پرونده پزشکی', description: 'ثبت تشخیص، ویزیت و درمان', is_core: 0 },
  { key: 'vaccine_series', label: 'سری‌های واکسن', description: 'رزرو دوره‌ای واکسن', is_core: 0 },
  { key: 'reports', label: 'گزارش‌ها', description: 'داشبورد مدیریت و خروجی گزارش', is_core: 0 },
  { key: 'audit', label: 'مانیتورینگ و ممیزی', description: 'لاگ فعالیت‌ها و تایم‌لاین', is_core: 0 },
  { key: 'backup', label: 'بکاپ و بازیابی', description: 'پشتیبان‌گیری خودکار و ارسال', is_core: 0 },
  { key: 'white_label', label: 'وایت‌لیبل و برندینگ', description: 'لوگو، رنگ و نام سامانه', is_core: 0 },
  { key: 'notifications', label: 'اعلان‌های درون‌سامانه‌ای', description: 'پیام و اعلان به کاربران', is_core: 0 },
  { key: 'reminders', label: 'یادآوری نوبت', description: 'یادآوری خودکار نوبت‌های آینده', is_core: 0 },
  { key: 'workflows', label: 'ورک‌فلو و اتوماتیک‌سازی', description: 'رویداد → شرط → اکشن', is_core: 0 },
];

export function seedCapabilities(db) {
  const ins = db.prepare('INSERT OR IGNORE INTO capabilities(key,label,description,enabled,is_core) VALUES(?,?,?,?,?)');
  for (const c of DEFAULT_CAPABILITIES) ins.run(c.key, c.label, c.description, 1, c.is_core ? 1 : 0);
}

// برمی‌گرداند: { key: boolean } — اگر کلید وجود نداشته باشد پیش‌فرض فعال است.
export function getCapabilities(db) {
  const rows = db.prepare('SELECT key, enabled, is_core FROM capabilities').all();
  const out = {};
  for (const r of rows) out[r.key] = !!r.enabled;
  for (const c of DEFAULT_CAPABILITIES) if (!(c.key in out)) out[c.key] = true;
  return out;
}

export function isCapabilityEnabled(db, key) {
  const row = db.prepare('SELECT enabled, is_core FROM capabilities WHERE key=?').get(key);
  if (!row) return true;
  if (row.is_core) return true; // هسته همیشه فعال
  return !!row.enabled;
}

export function listCapabilities(db) {
  return db.prepare('SELECT * FROM capabilities ORDER BY is_core DESC, label').all();
}

export function setCapability(db, key, enabled, byUser) {
  const row = db.prepare('SELECT is_core FROM capabilities WHERE key=?').get(key);
  if (!row) return false;
  if (row.is_core) return false; // ماژول هسته غیرفعال‌شدنی نیست
  db.prepare('UPDATE capabilities SET enabled=?, updated_at=? WHERE key=?').run(enabled ? 1 : 0, new Date().toISOString(), key);
  return true;
}
