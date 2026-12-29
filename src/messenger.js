// ماژول پیام‌رسان مشترک: ارسال پیام متنی به تلگرام/بله.
// ابتدا فقط در backup.js برای ارسال فایل بکاپ استفاده می‌شد؛ با این ماژول، ورک‌فلوها هم
// می‌توانند پیام بفرستند و منطق ارسال در یک نقطه متمرکز می‌ماند.
// قاعدهٔ امنیتی: توکن هرگز در پیام خطا یا لاگ نوشته نمی‌شود.
import fs from 'node:fs';
import path from 'node:path';
import { getSettings } from './db.js';
import { decryptText } from './util.js';

export const TELEGRAM_API = 'https://api.telegram.org';
export const BALE_API = 'https://tapi.bale.ai';

// ارسال‌کنندهٔ پیش‌فرض؛ برای آزمون قابل تزریق است.
let sender = defaultSender;

// messengerApiBase: نشانی پایهٔ API پیام‌رسان.
// به‌صورت پیش‌فرض سرویس عمومی تلگرام/بله است، اما مدیر می‌تواند نشانی دیگری
// (مثلاً پراکسی خودمیزبان یا درگاه داخلی سازمان) را تنظیم کند.
export function messengerApiBase(db, messenger) {
  const s = getSettings(db);
  const custom = String(s.messenger_api_base || '').trim().replace(/\/+$/, '');
  if (custom) return custom;
  return messenger === 'bale' ? BALE_API : TELEGRAM_API;
}

// MESSENGER_TIMEOUT_MS: سقف زمان انتظار برای پاسخ سرویس پیام‌رسان.
// بدون این سقف، یک شبکهٔ کند یا مسدود می‌تواند اجرای cron را برای همیشه نگه دارد.
export const MESSENGER_TIMEOUT_MS = 15000;

function defaultSender(messenger, token, chatId, text, extra = {}, base) {
  const apiBase = base || (messenger === 'bale' ? BALE_API : TELEGRAM_API);
  const url = `${apiBase}/bot${token}/sendMessage`;
  const body = {
    chat_id: String(chatId),
    text: String(text).slice(0, 4096),
    ...extra,
  };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), MESSENGER_TIMEOUT_MS);
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: ctrl.signal,
  }).then(async (res) => {
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      const reason = data.description || `HTTP ${res.status}`;
      throw new Error(`ارسال پیام ناموفق بود: ${reason}`);
    }
    return data;
  }).finally(() => clearTimeout(timer));
}

export function setMessengerSender(fn) { sender = fn || defaultSender; }
export function resetMessengerSender() { sender = defaultSender; }

// sinkFile: مسیر فایلی که پیام‌ها به‌جای شبکه در آن ثبت می‌شوند.
// با تنظیم متغیر محیطی MESSENGER_SINK_FILE فعال می‌شود؛ این قابلیت برای
// محیط‌هایی است که دسترسی به شبکهٔ بیرونی ندارند (صف پیام محلی) و برای آزمون
// سرتاسریِ فرمان cron (که در پردازهٔ جداگانه اجرا می‌شود) استفاده می‌شود.
export function sinkFile() {
  const p = String(process.env.MESSENGER_SINK_FILE || '').trim();
  return p ? path.resolve(p) : '';
}

// sinkSender: پیام را در فایل ثبت می‌کند (بدون توکن) و موفقیت را گزارش می‌دهد.
function sinkSender(messenger, token, chatId, text, extra = {}) {
  const file = sinkFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const line = JSON.stringify({ at: new Date().toISOString(), messenger, chatId, text, extra });
  fs.appendFileSync(file, line + '\n', 'utf8');
  return Promise.resolve({ ok: true, sink: true });
}

export function messengerType(db) {
  return getSettings(db).messenger_type === 'bale' ? 'bale' : 'telegram';
}

export function messengerConfigured(db) {
  const s = getSettings(db);
  return !!(s.messenger_token_enc && s.messenger_chat_id);
}

// messengerInfo: وضعیت پیام‌رسان برای نمایش در پنل — بدون افشای توکن.
export function messengerInfo(db) {
  const s = getSettings(db);
  const type = s.messenger_type === 'bale' ? 'bale' : 'telegram';
  const configured = !!(s.messenger_token_enc && s.messenger_chat_id);
  let masked = '';
  if (s.messenger_token_enc) {
    try { const t = decryptText(s.messenger_token_enc); masked = t.slice(0, 4) + '•••' + t.slice(-2); }
    catch { masked = '•••'; }
  }
  return { type, typeFa: type === 'bale' ? 'بله' : 'تلگرام', configured, maskedToken: masked, chatId: s.messenger_chat_id || '', apiBase: messengerApiBase(db, type) };
}

// sendTextMessage: یک پیام متنی به مقصد تنظیم‌شده می‌فرستد.
// در صورت خطای شبکه، پیام خطا پاک‌سازی می‌شود تا توکن افشا نشود.
export async function sendTextMessage(db, text, extra = {}) {
  const s = getSettings(db);
  if (!s.messenger_token_enc || !s.messenger_chat_id) {
    throw new Error('پیام‌رسان تنظیم نشده است. توکن و شناسهٔ چت را در تنظیمات وارد کنید.');
  }
  const type = s.messenger_type === 'bale' ? 'bale' : 'telegram';
  let token;
  try { token = decryptText(s.messenger_token_enc); }
  catch { throw new Error('توکن پیام‌رسان قابل رمزگشایی نیست. آن را دوباره در تنظیمات وارد کنید.'); }
  const body = String(text || '').trim();
  if (!body) throw new Error('متن پیام خالی است.');
  const useSender = sinkFile() ? sinkSender : sender;
  try {
    return await useSender(type, token, s.messenger_chat_id, body, extra, messengerApiBase(db, type));
  } catch (e) {
    // حذف توکن از پیام خطا در صورت نشت ناخواسته
    const raw = String(e.message || e);
    const msg = token ? raw.split(token).join('***') : raw;
    throw new Error(msg);
  }
}
