import crypto from 'node:crypto';
import { uid, timingSafeEqualStr } from './util.js';

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$16384$${salt.toString('base64')}$${hash.toString('base64')}`;
}
export function verifyPassword(password, stored) {
  try {
    const [scheme, n, saltB, hashB] = String(stored).split('$');
    if (scheme !== 'scrypt') return false;
    const salt = Buffer.from(saltB, 'base64'), expected = Buffer.from(hashB, 'base64');
    const actual = crypto.scryptSync(String(password), salt, expected.length, { N: Number(n) || 16384, r: 8, p: 1 });
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch { return false; }
}

export function createSession(db, user, { ip = '', userAgent = '', lifetimeHours = 12 } = {}) {
  const token = uid() + uid();
  const expires = new Date(Date.now() + lifetimeHours * 3600 * 1000).toISOString();
  const idHash = crypto.createHash('sha256').update(token).digest('hex');
  db.prepare('INSERT INTO sessions(id,user_id,expires_at,ip,user_agent) VALUES(?,?,?,?,?)')
    .run(idHash, user.id, expires, ip, String(userAgent).slice(0, 300));
  return token;
}
export function getSessionUser(db, token) {
  if (!token) return null;
  const idHash = crypto.createHash('sha256').update(token).digest('hex');
  const row = db.prepare(`SELECT s.expires_at, u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ? AND u.deleted_at IS NULL AND u.is_active = 1`).get(idHash);
  if (!row) return null;
  if (new Date(row.expires_at) < new Date()) { db.prepare('DELETE FROM sessions WHERE id=?').run(idHash); return null; }
  return row;
}
export function destroySession(db, token) {
  if (!token) return;
  const idHash = crypto.createHash('sha256').update(token).digest('hex');
  db.prepare('DELETE FROM sessions WHERE id=?').run(idHash);
}
export function destroyAllSessions(db, userId, exceptToken) {
  if (exceptToken) {
    const keep = crypto.createHash('sha256').update(exceptToken).digest('hex');
    db.prepare('DELETE FROM sessions WHERE user_id=? AND id<>?').run(userId, keep);
  } else db.prepare('DELETE FROM sessions WHERE user_id=?').run(userId);
}

export function csrfTokenFor(sessionToken) {
  const key = process.env.APP_KEY || 'dev-only-change-me-in-production-please-set-APP_KEY';
  return crypto.createHmac('sha256', key).update('csrf:' + sessionToken).digest('hex').slice(0, 48);
}
export function verifyCsrf(sessionToken, provided) {
  if (!sessionToken || !provided) return false;
  return timingSafeEqualStr(csrfTokenFor(sessionToken), String(provided));
}

// --- آپلود امن: پارس multipart حداقلی + بررسی MIME واقعی (magic bytes) ---
export function parseMultipart(buf, contentType, { maxBytes = 6 * 1024 * 1024 } = {}) {
  if (buf.length > maxBytes) throw new Error(`حجم فایل بیش از حد مجاز است`);
  const m = /boundary=(.+)$/.exec(contentType || '');
  if (!m) throw new Error('مرزبندی فرم نامعتبر است');
  const boundary = Buffer.from('--' + m[1].trim().replace(/^"|"$/g, ''));
  const fields = {}, files = {};
  let start = 0;
  while (true) {
    const idx = buf.indexOf(boundary, start);
    if (idx === -1) break;
    let pos = idx + boundary.length;
    if (buf[pos] === 45 && buf[pos + 1] === 45) break; // پایان
    if (buf[pos] === 13) pos++;
    if (buf[pos] === 10) pos++;
    const headerEnd = buf.indexOf('\r\n\r\n', pos);
    if (headerEnd === -1) { pos = idx + boundary.length + 2; start = pos; continue; }
    const header = buf.subarray(pos, headerEnd).toString('utf8');
    const dataStart = headerEnd + 4;
    const next = buf.indexOf(boundary, dataStart);
    let dataEnd = next === -1 ? buf.length : next;
    if (dataEnd >= 2 && buf[dataEnd - 2] === 13 && buf[dataEnd - 1] === 10) dataEnd -= 2;
    const data = Buffer.from(buf.subarray(dataStart, dataEnd));
    const nameMatch = /name="([^"]+)"/.exec(header);
    const fileMatch = /filename="([^"]*)"/.exec(header);
    if (nameMatch) {
      if (fileMatch && fileMatch[1]) files[nameMatch[1]] = { filename: fileMatch[1], data, contentType: (/content-type:\s*([^\r\n]+)/i.exec(header)?.[1] || '').trim() };
      else if (!fileMatch) fields[nameMatch[1]] = data.toString('utf8');
      else fields[nameMatch[1]] = '';
    }
    start = next === -1 ? buf.length : next;
  }
  return { fields, files };
}

export function sniffImageType(buf) {
  if (buf.length > 12 && buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return { ext: 'jpg', mime: 'image/jpeg' };
  if (buf.length > 8 && buf.toString('ascii', 1, 4) === 'PNG' && buf[0] === 0x89) return { ext: 'png', mime: 'image/png' };
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return { ext: 'webp', mime: 'image/webp' };
  return null;
}
export function validateUpload(file, { maxBytes = 4 * 1024 * 1024 } = {}) {
  if (!file || !file.data?.length) return { ok: false, error: 'فایلی ارسال نشده است' };
  if (file.data.length > maxBytes) return { ok: false, error: 'حجم تصویر بیش از حد مجاز (۴ مگابایت) است' };
  const sniff = sniffImageType(file.data);
  if (!sniff) return { ok: false, error: 'نوع فایل معتبر نیست؛ فقط تصویر JPG، PNG یا WebP مجاز است' };
  const name = `${uid()}.${sniff.ext}`;
  return { ok: true, ext: sniff.ext, mime: sniff.mime, name };
}

// مجوزها (permission-based، سمت سرور)
export const PERMISSIONS = {
  // مدیریت اتوماتیک‌سازی و قابلیت‌ها فقط برای مدیر؛ بررسی در هندلر با hasPerm انجام می‌شود.
  admin: ['*', 'automation.manage', 'capabilities.manage'],
  doctor: [
    'doctor.dashboard', 'doctor.calendar', 'doctor.schedule.edit', 'doctor.profile.edit',
    'appointments.view.own', 'appointments.create', 'appointments.confirm', 'appointments.complete',
    'appointments.cancel', 'animals.view.assigned', 'animals.view.own_appointments',
    'medical.create', 'medical.view.assigned', 'customers.view.assigned', 'audit.view.own',
  ],
  customer: [
    'customer.dashboard', 'customer.animals.manage', 'customer.calendar', 'appointments.book',
    'appointments.cancel.own', 'appointments.view.own', 'medical.view.own', 'audit.view.own',
  ],
  receptionist: [
    'customers.manage', 'animals.manage', 'appointments.create', 'appointments.view.all', 'appointments.cancel',
  ],
};
export function hasPerm(user, perm) {
  if (!user) return false;
  const list = PERMISSIONS[user.role] || [];
  return list.includes('*') || list.includes(perm);
}
export function canAccessCustomer(user, customerId, db) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (user.role === 'customer') return user.id === Number(customerId);
  if (user.role === 'doctor') {
    return !!db.prepare('SELECT 1 FROM doctor_customers WHERE doctor_id=? AND customer_id=?').get(user.id, Number(customerId));
  }
  if (user.role === 'receptionist') return true;
  return false;
}
export function canAccessAnimal(user, animal, db) {
  if (!user || !animal) return false;
  if (user.role === 'admin' || user.role === 'receptionist') return true;
  if (user.role === 'customer') return animal.customer_id === user.id;
  if (user.role === 'doctor') {
    if (canAccessCustomer(user, animal.customer_id, db)) return true;
    // اگر نوبت (تکمیل‌شده/فعال) با این پزشک دارد هم مجاز است
    return !!db.prepare(`SELECT 1 FROM appointments WHERE animal_id=? AND doctor_id=? AND deleted_at IS NULL LIMIT 1`).get(animal.id, user.id);
  }
  return false;
}
