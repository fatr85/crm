// بکاپ بدون exec/shell: خروجی SQLite با API خود Node + ZIP76. ارسال Telegram/Bale با Adapter.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { zipStore, encryptText, decryptText, encryptBuffer } from './util.js';
import { getSettings } from './db.js';
import { audit } from './audit.js';
import { messengerApiBase } from './messenger.js';

export const TELEGRAM_MAX_BYTES = 50 * 1024 * 1024;
export const SAFE_CHUNK_BYTES = 45 * 1024 * 1024; // حاشیه امن زیر سقف تلگرام
export const BACKUP_SEND_TIMEOUT_MS = 30000; // سقف زمان ارسال فایل بکاپ

// fetchWithTimeout: درخواست شبکه با سقف زمانی؛ بدون آن، یک شبکهٔ مسدود
// می‌تواند اجرای cron را برای همیشه نگه دارد.
async function fetchWithTimeout(url, opts = {}, timeoutMs = BACKUP_SEND_TIMEOUT_MS) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } catch (e) {
    if (e?.name === 'AbortError') throw new Error('ارسال بکاپ به پیام‌رسان به‌دلیل پایان زمان مجاز انجام نشد.');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

export function backupDir(dbPath) {
  const dir = path.join(path.dirname(path.resolve(dbPath)), 'backups');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
export function uploadsDir(dbPath) {
  const dir = path.join(path.dirname(path.resolve(dbPath)), 'uploads');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function createBackup(db, dbPath, { actor = null, encrypt = false } = {}) {
  const startedAt = new Date().toISOString();
  const logInfo = db.prepare(`INSERT INTO backup_logs(started_at,status,created_by) VALUES(?,?,?)`)
    .run(startedAt, 'running', actor?.id ?? null);
  const logId = Number(logInfo.lastInsertRowid);
  try {
    const dir = backupDir(dbPath);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const dumpName = `clinic-${stamp}.sqlite`;
    const dumpPath = path.join(dir, dumpName);
    // VACUUM INTO یک کپی سازگار از دیتابیس می‌سازد (بدون mysqldump/exec)
    const tmp = new DatabaseSync(dbPath, { readOnly: true });
    try { tmp.exec(`VACUUM INTO '${dumpPath.replace(/'/g, "''")}'`); } finally { tmp.close(); }
    const files = [{ name: dumpName, data: fs.readFileSync(dumpPath) }];
    // فایل‌های آپلودی (عکس حیوانات و لوگو)
    const up = uploadsDir(dbPath);
    for (const name of fs.readdirSync(up)) {
      const full = path.join(up, name);
      if (fs.statSync(full).isFile()) files.push({ name: `uploads/${name}`, data: fs.readFileSync(full) });
    }
    let zip = zipStore(files);
    let fileName = `clinic-backup-${stamp}.zip`;
    if (encrypt) { zip = encryptBuffer(zip); fileName += '.enc'; }
    const outPath = path.join(dir, fileName);
    fs.writeFileSync(outPath, zip);
    fs.rmSync(dumpPath, { force: true });
    db.prepare(`UPDATE backup_logs SET finished_at=?, status='success', file_name=?, size_bytes=? WHERE id=?`)
      .run(new Date().toISOString(), fileName, zip.length, logId);
    audit(db, { actor, action: 'backup.create', entityType: 'backup', entityId: logId, after: { fileName, size: zip.length, encrypt } });
    return { id: logId, fileName, path: outPath, size: zip.length, buffer: zip };
  } catch (e) {
    db.prepare(`UPDATE backup_logs SET finished_at=?, status='failed', message=? WHERE id=?`)
      .run(new Date().toISOString(), String(e.message || e).slice(0, 500), logId);
    throw e;
  }
}

export function pruneBackups(db, dbPath, retention) {
  const dir = backupDir(dbPath);
  const files = fs.readdirSync(dir).filter(f => f.startsWith('clinic-backup-'))
    .map(f => { const full = path.join(dir, f); return { name: f, full, mtime: fs.statSync(full).mtimeMs }; })
    .sort((a, b) => b.mtime - a.mtime);
  let removed = 0;
  for (const f of files.slice(Math.max(0, retention))) { fs.rmSync(f.full, { force: true }); removed++; }
  return removed;
}

async function sendTelegram(token, chatId, buffer, filename, base) {
  const form = new FormData();
  form.append('chat_id', String(chatId));
  form.append('document', new Blob([buffer], { type: 'application/zip' }), filename);
  form.append('caption', filename);
  const res = await fetchWithTimeout(`${base}/bot${token}/sendDocument`, { method: 'POST', body: form });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.ok === false) throw new Error(`Telegram sendDocument failed: ${body.description || res.status}`);
  return body;
}
async function sendBale(token, chatId, buffer, filename, base) {
  // API بله بر پایه Bot API تلگرام است (api.telegram.org سازگار / bottale).
  const form = new FormData();
  form.append('chat_id', String(chatId));
  form.append('document', new Blob([buffer], { type: 'application/zip' }), filename);
  form.append('caption', filename);
  const res = await fetchWithTimeout(`${base}/bot${token}/sendDocument`, { method: 'POST', body: form });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.ok === false) throw new Error(`Bale sendDocument failed: ${body.description || res.status}`);
  return body;
}

export async function sendBackupToMessenger(db, filePath, fileName) {
  const s = getSettings(db);
  const tokenEnc = s.messenger_token_enc;
  const chatId = s.messenger_chat_id;
  if (!tokenEnc || !chatId) throw new Error('توکن یا شناسه مقصد پیام‌رسان تنظیم نشده است');
  const token = decryptText(tokenEnc); // توکن هرگز لاگ نمی‌شود
  const data = fs.readFileSync(filePath);
  const type = s.messenger_type === 'bale' ? 'bale' : 'telegram';
  const base = messengerApiBase(db, type);
  const sender = type === 'bale' ? sendBale : sendTelegram;
  const parts = [];
  if (data.length <= SAFE_CHUNK_BYTES) parts.push({ buf: data, name: fileName });
  else {
    const total = Math.ceil(data.length / SAFE_CHUNK_BYTES);
    for (let i = 0; i < total; i++) {
      parts.push({ buf: data.subarray(i * SAFE_CHUNK_BYTES, (i + 1) * SAFE_CHUNK_BYTES), name: `${fileName}.part${i + 1}of${total}` });
    }
  }
  for (const p of parts) await sender(token, chatId, p.buf, p.name, base);
  return { parts: parts.length, messenger: type };
}

export async function runScheduledBackup(db, dbPath, { actor = null } = {}) {
  const s = getSettings(db);
  const res = createBackup(db, dbPath, { actor, encrypt: s.backup_encrypt === '1' });
  let sent = null, error = null;
  try { sent = await sendBackupToMessenger(db, res.path, res.fileName); }
  catch (e) { error = sanitizeToken(String(e.message || e), s); }
  pruneBackups(db, dbPath, Number(s.backup_retention || 14));
  db.prepare('UPDATE backup_logs SET sent_to=?, message=? WHERE id=?')
    .run(sent ? `${sent.messenger} (${sent.parts} part)` : '', error ? `ارسال پیام‌رسان ناموفق: ${error}`.slice(0, 500) : 'ارسال شد', res.id);
  return { ...res, sent, error };
}

export function maskToken(enc) {
  if (!enc) return '';
  try { const t = decryptText(enc); return t.slice(0, 4) + '•••' + t.slice(-2); } catch { return '•••'; }
}

// sanitizeToken: توکن (خام یا رمزنگاری‌شده) را از پیام خطا حذف می‌کند.
// اگر توکنی وجود ندارد، متن پیام **بدون تغییر** می‌ماند (جای‌گذاری خالی باعث خرابی متن می‌شد).
export function sanitizeToken(message, settings) {
  let out = String(message ?? '');
  const candidates = [String(settings?.messenger_token_enc || '')];
  try { if (settings?.messenger_token_enc) candidates.push(decryptText(settings.messenger_token_enc)); }
  catch { /* توکن قابل رمزگشایی نیست */ }
  for (const c of candidates) {
    if (!c) continue;               // رشتهٔ خالی هرگز جای‌گذاری نشود
    out = out.split(c).join('***');
  }
  return out;
}
export { encryptText };
