// ویزارد نصب چندمرحله‌ای: بررسی نیازمندی‌ها، اطلاعات کسب‌وکار، حساب مدیر، قیف/ورک‌فلو، داده اولیه و مرور نهایی.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isEmail } from './util.js';
import * as C from './crm.js';
import { TEMPLATES } from './automation.js';

export const STEPS = [
  { key: 'requirements', title: 'بررسی نیازمندی‌ها', icon: '🩺', hint: 'محیط اجرا پیش از نصب سنجیده می‌شود.' },
  { key: 'business', title: 'اطلاعات کسب‌وکار', icon: '🏥', hint: 'نام، واحد پول و ظاهر سامانه.' },
  { key: 'admin', title: 'حساب مدیر', icon: '👤', hint: 'اولین کاربر مدیر و رمز ورود.' },
  { key: 'crm', title: 'قیف و اتوماسیون', icon: '🧭', hint: 'قیف فروش پیش‌فرض و قالب‌های ورک‌فلو.' },
  { key: 'data', title: 'داده اولیه', icon: '🌱', hint: 'شروع خالی یا با داده نمونه.' },
  { key: 'review', title: 'مرور و نصب', icon: '✅', hint: 'تأیید نهایی و ساخت پایگاه‌داده.' },
];
export const STEP_INDEX = Object.fromEntries(STEPS.map((s, i) => [s.key, i + 1]));

export function stepByNumber(n) {
  const i = Number(n);
  return STEPS[i - 1] || null;
}

export function runPreflight({ dbPath = '', appKey = process.env.APP_KEY || '' } = {}) {
  const checks = [];
  const push = (name, ok, detail, level = 'block') => checks.push({ name, ok, detail, level });

  const [major, minor] = process.versions.node.split('.').map(Number);
  push('نسخه Node.js', major > 22 || (major === 22 && minor >= 5), `نسخه فعلی: ${process.versions.node} — حداقل 22.5 لازم است.`);

  push('پایگاه‌داده SQLite داخلی', (() => {
    try { return typeof process.getBuiltinModule === 'function' ? !!process.getBuiltinModule('node:sqlite') : true; } catch { return false; }
  })(), 'ماژول node:sqlite در دسترس است (بدون نصب بسته خارجی).');

  const dataDir = dbPath && dbPath !== ':memory:' ? path.dirname(path.resolve(dbPath)) : process.cwd();
  let writable = false, writeDetail = '';
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    const probe = path.join(dataDir, `.write-test-${process.pid}`);
    fs.writeFileSync(probe, 'ok');
    fs.unlinkSync(probe);
    writable = true;
    writeDetail = `پوشه داده قابل نوشتن است: ${dataDir}`;
  } catch (e) { writeDetail = `پوشه داده قابل نوشتن نیست: ${dataDir} (${e.message})`; }
  push('دسترسی نوشتن به پوشه داده', writable, writeDetail);

  const tzOk = (() => { try { new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran' }).format(new Date()); return true; } catch { return false; } })();
  push('پشتیبانی منطقه زمانی تهران', tzOk, 'برای نمایش تاریخ شمسی لازم است.', 'warn');

  const keyIsDefault = !appKey || String(appKey).includes('dev-only');
  push('کلید امنیتی APP_KEY', !keyIsDefault, keyIsDefault
    ? 'مقدار پیش‌فرض استفاده می‌شود؛ برای محیط واقعی متغیر محیطی APP_KEY را روی یک رشته تصادفی بلند تنظیم کنید.'
    : 'کلید اختصاصی تنظیم شده است.', 'warn');

  let freeMb = null;
  try {
    if (typeof fs.statfsSync === 'function') {
      const st = fs.statfsSync(dataDir);
      freeMb = Math.round((st.bavail * st.bsize) / (1024 * 1024));
    }
  } catch { /* در بعضی محیط‌ها پشتیبانی نمی‌شود */ }
  push('فضای دیسک', freeMb === null || freeMb > 50, freeMb === null ? 'اندازه‌گیری فضای دیسک در این محیط ممکن نشد.' : `فضای آزاد تقریبی: ${freeMb} مگابایت.`, 'warn');

  push('Cron/زمان‌بندی', true, 'برای بکاپ روزانه و اجرای اکشن‌های تأخیری، یک Cron هر ۵ دقیقه روی `npm run cron` تنظیم کنید.', 'warn');

  const blockers = checks.filter(c => !c.ok && c.level === 'block');
  return { checks, blockers: blockers.length, ok: blockers.length === 0, dataDir };
}

function passwordStrength(pw) {
  const s = String(pw || '');
  let score = 0;
  if (s.length >= 8) score++;
  if (s.length >= 12) score++;
  if (/[a-z]/.test(s) && /[A-Z]/.test(s)) score++;
  if (/\d/.test(s)) score++;
  if (/[^A-Za-z0-9]/.test(s)) score++;
  return Math.min(5, score);
}

export const BUSINESS_TYPES = {
  clinic: 'کلینیک / درمان',
  petshop: 'پت‌شاپ و خرده‌فروشی',
  services: 'خدمات و مشاوره',
  education: 'آموزش',
  other: 'سایر',
};

export function normalizeStepData(stepKey, form = {}) {
  switch (stepKey) {
    case 'requirements':
      return { ok: true, data: {} };
    case 'business': {
      const clinic_name = String(form.clinic_name || '').trim().slice(0, 120);
      if (clinic_name.length < 2) return { ok: false, error: 'نام کسب‌وکار/کلینیک لازم است.' };
      const business_type = BUSINESS_TYPES[form.business_type] ? form.business_type : 'clinic';
      const currency = C.CURRENCIES[form.crm_currency] ? form.crm_currency : 'IRT';
      const primary_color = /^#[0-9a-fA-F]{6}$/.test(String(form.primary_color || '')) ? String(form.primary_color) : '#0f766e';
      return {
        ok: true,
        data: {
          clinic_name, business_type, crm_currency: currency,
          app_name: String(form.app_name || '').trim().slice(0, 120) || 'سامانه مدیریت ارتباط با مشتری',
          clinic_phone: String(form.clinic_phone || '').slice(0, 30),
          clinic_address: String(form.clinic_address || '').slice(0, 300),
          digits_mode: form.digits_mode === 'en' ? 'en' : 'fa',
          primary_color,
        },
      };
    }
    case 'admin': {
      const admin_name = String(form.admin_name || '').trim().slice(0, 100);
      const admin_email = String(form.admin_email || '').trim().toLowerCase();
      const pw = String(form.admin_password || '');
      const pw2 = String(form.admin_password2 || '');
      if (admin_name.length < 2) return { ok: false, error: 'نام مدیر لازم است.' };
      if (!isEmail(admin_email)) return { ok: false, error: 'ایمیل مدیر معتبر نیست.' };
      if (pw.length < 8) return { ok: false, error: 'رمز عبور حداقل ۸ حرف باشد.' };
      if (pw !== pw2) return { ok: false, error: 'تکرار رمز عبور یکسان نیست.' };
      if (passwordStrength(pw) < 2) return { ok: false, error: 'رمز عبور ضعیف است؛ از حرف و رقم استفاده کنید.' };
      return { ok: true, data: { admin_name, admin_email, admin_password: pw, strength: passwordStrength(pw) } };
    }
    case 'crm': {
      const pipeline_name = String(form.pipeline_name || '').trim().slice(0, 80) || 'قیف فروش اصلی';
      const with_default_stages = form.with_default_stages ? 1 : 0;
      const templates = [].concat(form.workflows || []).filter(k => TEMPLATES.some(t => t.key === k));
      return { ok: true, data: { pipeline_name, with_default_stages, workflows: [...new Set(templates)] } };
    }
    case 'data': {
      const seed_mode = ['none', 'crm', 'full'].includes(form.seed_mode) ? form.seed_mode : 'crm';
      return { ok: true, data: { seed_mode, install_demo_users: form.install_demo_users ? 1 : 0 } };
    }
    case 'review':
      return { ok: true, data: {} };
    default:
      return { ok: false, error: 'مرحله ناشناخته است.' };
  }
}

export function mergeStepData(current = {}, stepKey, data = {}) {
  if (stepKey === 'admin') {
    // رمز در داده نشست ذخیره نمی‌شود مگر در همان مرحله؛ برای نصب نهایی لازم است، پس نگه داشته و در نهایت پاک می‌شود.
    return { ...current, admin: { ...(current.admin || {}), ...data } };
  }
  return { ...current, [stepKey]: { ...(current[stepKey] || {}), ...data } };
}

export function validateForInstall(data = {}) {
  const missing = [];
  if (!data.business?.clinic_name) missing.push('اطلاعات کسب‌وکار');
  if (!data.admin?.admin_email || !data.admin?.admin_password) missing.push('حساب مدیر');
  return missing;
}

export function defaultTemplateSelection() {
  return ['lead_welcome', 'high_value_deal', 'deal_won_celebrate'];
}

export function summarize(data = {}) {
  const b = data.business || {}, a = data.admin || {}, c = data.crm || {}, d = data.data || {};
  return {
    business: b.clinic_name || '—',
    businessType: BUSINESS_TYPES[b.business_type] || '—',
    currency: C.CURRENCIES[b.crm_currency]?.label || '—',
    appName: b.app_name || '—',
    admin: a.admin_name ? `${a.admin_name} (${a.admin_email})` : (a.admin_email || '—'),
    pipeline: c.pipeline_name || '—',
    templates: (c.workflows || []).map(k => TEMPLATES.find(t => t.key === k)?.name).filter(Boolean),
    seedMode: { none: 'بدون داده نمونه', crm: 'داده نمونه CRM', full: 'داده کامل کلینیک + CRM' }[d.seed_mode] || '—',
    demoUsers: d.install_demo_users ? 'بله' : 'خیر',
  };
}

export function tmpDirHint() { return os.tmpdir(); }
