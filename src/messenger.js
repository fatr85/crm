// ارسال متن به پیام‌رسان‌های سازگار با Bot API؛ توکن هرگز در لاگ یا پاسخ ثبت نمی‌شود.
import { getSettings } from './db.js';
import { decryptText } from './util.js';

export async function sendMessengerText(db, { text, chatId = '', messenger = '' } = {}) {
  const settings = getSettings(db);
  const token = settings.messenger_token_enc ? decryptText(settings.messenger_token_enc) : '';
  const destination = String(chatId || settings.messenger_chat_id || '').trim();
  const channel = messenger === 'bale' || (!messenger && settings.messenger_type === 'bale') ? 'bale' : 'telegram';
  if (!token || !destination) throw new Error('توکن یا شناسه مقصد پیام‌رسان تنظیم نشده است');
  const base = channel === 'bale' ? 'https://tapi.bale.ai' : 'https://api.telegram.org';
  const response = await fetch(`${base}/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    signal: AbortSignal.timeout(10000),
    body: JSON.stringify({ chat_id: destination, text: String(text || '').slice(0, 4000) }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.ok === false) throw new Error(body.description || `${channel} sendMessage failed (${response.status})`);
  return { messenger: channel, messageId: body?.result?.message_id };
}
