import { esc } from './util.js';
import { csrfField } from './ui.js';

const STEPS = [
  ['environment', 'بررسی محیط'], ['clinic', 'اطلاعات کلینیک'], ['admin', 'حساب مدیر'],
  ['capabilities', 'قابلیت‌ها'], ['confirm', 'تأیید و قفل'],
];

function shell({ settings, error, step, draft, checks, capabilities, csrf, content }) {
  const current = STEPS.findIndex(s => s[0] === step);
  const progress = step === 'legacy' ? '' : `<ol class="steps">${STEPS.map(([key, label], i) => `<li class="${i === current ? 'current' : i < current ? 'done' : ''}"><span>${i + 1}</span>${esc(label)}</li>`).join('')}</ol>`;
  return `<!DOCTYPE html><html lang="fa" dir="rtl"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>نصب سامانه | ${esc(settings?.app_name || '')}</title><link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;600;800&display=swap" rel="stylesheet">
<style>:root{--brand:#0f766e}*{box-sizing:border-box}body{margin:0;font-family:'Vazirmatn',Tahoma,sans-serif;background:#f4f6f5;color:#1f2937;line-height:1.8}.wrap{max-width:760px;margin:0 auto;padding:24px 16px}.card{background:#fff;border-radius:18px;padding:26px;box-shadow:0 8px 30px #0f2e2b12}h1{font-size:23px;margin:0 0 6px}h2{font-size:18px;margin:0 0 14px}.hint{color:#6b7280;font-size:13px}.err{background:#fee2e2;color:#7f1d1d;padding:11px;border-radius:10px;margin:14px 0}.steps{list-style:none;padding:0;margin:20px 0;display:flex;gap:6px;flex-wrap:wrap}.steps li{font-size:12px;color:#6b7280;display:flex;align-items:center;gap:5px}.steps li span{display:inline-flex;width:23px;height:23px;border-radius:50%;align-items:center;justify-content:center;background:#e5e7eb}.steps li.current{color:var(--brand);font-weight:800}.steps li.current span,.steps li.done span{background:var(--brand);color:#fff}.steps li.done{color:#15803d}label{display:block;font-size:13px;font-weight:600;margin:12px 0 4px}input,textarea{width:100%;padding:10px;border:1px solid #e5e7eb;border-radius:10px;font-family:inherit;font-size:14px}textarea{min-height:80px}.check{display:flex;gap:8px;align-items:flex-start;font-weight:400}.check input{width:auto;margin-top:6px}.btn{display:inline-block;border:0;border-radius:10px;padding:11px 20px;background:var(--brand);color:#fff;font-family:inherit;font-size:15px;cursor:pointer;margin-top:18px}.btn.secondary{background:#eef2f2;color:#1f2937;border:1px solid #e5e7eb;margin-left:8px}.btn:disabled{opacity:.5;cursor:not-allowed}.checks{list-style:none;padding:0}.checks li{padding:10px 12px;border-bottom:1px solid #e5e7eb;display:flex;justify-content:space-between;gap:12px}.ok{color:#15803d;font-weight:700}.bad{color:#b91c1c;font-weight:700}.warn{color:#b45309;font-weight:700}.cap{border:1px solid #e5e7eb;border-radius:12px;padding:12px;margin:8px 0}.cap small{display:block;color:#6b7280}.summary{background:#f0fdf9;border:1px solid #a7f3d0;border-radius:12px;padding:14px}.lock{background:#fff7ed;border:1px solid #fed7aa;border-radius:12px;padding:14px;color:#9a3412}.actions{margin-top:20px;display:flex;gap:8px;flex-wrap:wrap}</style></head>
<body><main class="wrap"><section class="card"><h1>🔧 نصب سامانه ${esc(settings?.app_name || '')}</h1><p class="hint">ویزارد آسان نصب؛ پس از تأیید نهایی، نصب با تنظیم و فایل قفل غیرفعال می‌شود.</p>${progress}${error ? `<div class="err" role="alert">${esc(error)}</div>` : ''}${content}</section></main></body></html>`;
}

function legacy({ settings, error, csrf }) {
  return shell({ settings, error, step: 'legacy', content: `<h2>ورود اطلاعات اولیه</h2><p class="hint">این فرم سازگار با نسخه قبلی نصب است؛ برای نصب مرحله‌ای از مسیرهای ویزارد استفاده کنید.</p>
<form method="post" action="/install">${csrfField(csrf)}
<label>نام کلینیک</label><input name="clinic_name" required value="کلینیک دامپزشکی مهر">
<label>نام مدیر</label><input name="admin_name" required value="مدیر کلینیک">
<label>ایمیل مدیر</label><input name="admin_email" type="email" required>
<label>رمز عبور مدیر (حداقل ۸ حرف)</label><input name="admin_password" type="password" required minlength="8" autocomplete="new-password">
<label>تکرار رمز عبور</label><input name="admin_password2" type="password" required minlength="8" autocomplete="new-password">
<label class="check"><input type="checkbox" name="seed_demo" value="1" checked> بارگذاری داده نمونه برای شروع سریع</label>
<button class="btn" type="submit">ایجاد کلینیک و مدیر اولیه</button></form>` });
}

export function installPage({ settings, error = '', step = 'environment', draft = {}, checks = [], capabilities = [], csrf = '' } = {}) {
  if (step === 'legacy') return legacy({ settings, error, csrf });
  const d = draft || {};
  const action = `/install?step=${esc(step)}`;
  let content = '';
  if (step === 'environment') {
    const blocked = checks.some(c => c.blocking && !c.ok);
    content = `<h2>مرحله ۱: بررسی محیط</h2><p class="hint">پیش از ساخت کلینیک، سازگاری runtime و دسترسی نوشتن بررسی می‌شود.</p><ul class="checks">${checks.map(c => `<li><span>${esc(c.label)}<small class="hint"> ${esc(c.detail || '')}</small></span><strong class="${c.ok ? 'ok' : c.warning ? 'warn' : 'bad'}">${c.ok ? '✓ آماده' : c.warning ? '! هشدار' : '✕ خطا'}</strong></li>`).join('')}</ul><form method="post" action="${action}">${csrfField(csrf)}<button class="btn" type="submit" ${blocked ? 'disabled' : ''}>ادامه: اطلاعات کلینیک</button></form>`;
  } else if (step === 'clinic') {
    content = `<h2>مرحله ۲: اطلاعات کلینیک</h2><form method="post" action="${action}">${csrfField(csrf)}
<label for="clinic_name">نام کلینیک *</label><input id="clinic_name" name="clinic_name" required maxlength="120" value="${esc(d.clinic_name || '')}">
<label for="clinic_phone">تلفن کلینیک</label><input id="clinic_phone" name="clinic_phone" value="${esc(d.clinic_phone || '')}" placeholder="۰۲۱...">
<label for="clinic_address">نشانی</label><textarea id="clinic_address" name="clinic_address" maxlength="300">${esc(d.clinic_address || '')}</textarea>
<div class="actions"><button class="btn" type="submit">ادامه: حساب مدیر</button><a class="btn secondary" href="/install?step=environment">بازگشت</a></div></form>`;
  } else if (step === 'admin') {
    content = `<h2>مرحله ۳: حساب مدیر اولیه</h2><form method="post" action="${action}">${csrfField(csrf)}
<label for="admin_name">نام مدیر *</label><input id="admin_name" name="admin_name" required maxlength="100" value="${esc(d.admin_name || '')}">
<label for="admin_email">ایمیل مدیر *</label><input id="admin_email" name="admin_email" type="email" required value="${esc(d.admin_email || '')}" autocomplete="username">
<label for="admin_password">رمز عبور * (حداقل ۸ حرف)</label><input id="admin_password" name="admin_password" type="password" required minlength="8" autocomplete="new-password">
<label for="admin_password2">تکرار رمز عبور *</label><input id="admin_password2" name="admin_password2" type="password" required minlength="8" autocomplete="new-password">
<label class="check"><input type="checkbox" name="seed_demo" value="1" ${d.seed_demo !== false ? 'checked' : ''}> بارگذاری داده نمونه (گونه‌ها، پزشکان و مشتری نمونه)</label>
<div class="actions"><button class="btn" type="submit">ادامه: انتخاب قابلیت‌ها</button><a class="btn secondary" href="/install?step=clinic">بازگشت</a></div></form>`;
  } else if (step === 'capabilities') {
    content = `<h2>مرحله ۴: قابلیت‌های سامانه</h2><p class="hint">ماژول‌های هسته همیشه فعال‌اند. می‌توانید ماژول‌های غیرهسته را روشن یا خاموش کنید.</p><form method="post" action="${action}">${csrfField(csrf)}
${capabilities.map(c => `<div class="cap"><label class="check"><input type="hidden" name="capability_${esc(c.key)}" value="0"><input type="checkbox" name="capability_${esc(c.key)}" value="1" ${c.enabled || c.is_core ? 'checked' : ''} ${c.is_core ? 'disabled' : ''}> <span><strong>${esc(c.label)}</strong>${c.is_core ? ' (هسته و همیشه فعال)' : ''}<small>${esc(c.description || '')}</small></span></label></div>`).join('')}
<div class="actions"><button class="btn" type="submit">ادامه: تأیید نهایی</button><a class="btn secondary" href="/install?step=admin">بازگشت</a></div></form>`;
  } else if (step === 'confirm') {
    const enabled = capabilities.filter(c => c.enabled || c.is_core);
    content = `<h2>مرحله ۵: تأیید و قفل نصب</h2><div class="summary"><strong>${esc(d.clinic_name || '')}</strong><br>${esc(d.admin_name || '')} — ${esc(d.admin_email || '')}<br><span class="hint">داده نمونه: ${d.seed_demo ? 'بارگذاری می‌شود' : 'بارگذاری نمی‌شود'}؛ قابلیت‌های فعال: ${enabled.map(c => esc(c.label)).join('، ') || 'فقط هسته'}</span></div><div class="lock" style="margin-top:14px"><strong>قفل نصب:</strong> با زدن دکمه زیر، تنظیم installed فعال و فایل installed.lock ساخته می‌شود. پس از آن ویزارد دیگر قابل اجرا نیست.</div><form method="post" action="${action}">${csrfField(csrf)}<button class="btn" type="submit">تأیید نهایی و قفل نصب</button><a class="btn secondary" href="/install?step=capabilities">بازگشت</a></form>`;
  } else {
    return installPage({ settings, error: 'مرحله نصب معتبر نیست', step: 'environment', draft: d, checks, capabilities, csrf });
  }
  return shell({ settings, error, step, draft: d, checks, capabilities, csrf, content });
}
