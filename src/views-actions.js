// نماهای سیستم اکشن‌ها و موتور ورک‌فلو + ویزارد نصب چندمرحله‌ای
import { esc } from './util.js';
import { statusBadge, emptyState, field, input, textarea, select, csrfField } from './ui.js';
import { digits, fmtJalali } from './time.js';
import { ACTION_EFFECTS, ENTITY_TYPES } from './actions.js';
import { WORKFLOW_EVENTS, WORKFLOW_STEP_TYPES, SCHEDULE_KINDS, SCHEDULED_EVENTS, describeSchedule } from './workflow.js';
import { INSTALL_STEPS } from './install.js';

// ---------- پنل اکشن‌ها ----------

const EFFECT_HINTS = {
  transition_status: 'وضعیت رکورد انتخاب‌شده را به مقدار «to» تغییر می‌دهد.',
  add_note: 'متن «text» به یادداشت رکورد اضافه می‌کند.',
  notify: 'اعلان با عنوان «title» و متن «body» برای کاربر مرتبط می‌فرستد.',
  assign_doctor: 'پزشک «doctorId» را به مشتری انتساب می‌دهد.',
  set_flag: 'پرچم «flag» را روی مقدار «value» تنظیم می‌کند.',
};

export function actionsPage({ csrf, actions = [], csrfOk = '', error = '', lastResult = null, entityCounts = {} }) {
  const entityOptions = Object.entries(ENTITY_TYPES).map(([k, v]) => ({ value: k, label: v }));
  const effectOptions = Object.entries(ACTION_EFFECTS).map(([k, v]) => ({ value: k, label: v }));
  return `${error ? `<div class="alert alert-err" role="alert">${esc(error)}</div>` : ''}
${lastResult ? lastResultHtml(lastResult) : ''}

<div class="card"><h2 class="section">⚡ ایجاد اکشن جدید</h2>
<p class="hint">اکشن یک عملیات قابل استفادهٔ مجدد است که می‌توانید آن را روی یک یا چند رکورد به‌صورت گروهی اجرا کنید. تنظیمات اثر به‌صورت JSON وارد می‌شود.</p>
<form method="post" action="/admin/actions">${csrfField(csrf)}
<div class="formgrid">
  ${field('نام اکشن *', input('name', '', 'required maxlength="120" placeholder="مثلاً: تأیید گروهی نوبت‌ها"'))}
  ${field('نوع موجودیت *', select('entity_type', entityOptions, 'appointment'))}
  ${field('نوع اثر *', select('effect', effectOptions, 'transition_status'))}
  ${field('توضیح', input('description', '', 'maxlength="500"'))}
</div>
${field('تنظیمات اثر (JSON) *', textarea('config_json', '{"to":"confirmed"}', 'rows="4" dir="ltr" maxlength="2000"'),
    'نمونه: <span dir="ltr">{"to":"confirmed"}</span> — فهرست اثرها و کلیدهای هر اثر در راهنمای زیر آمده است.')}
<div class="card" style="background:#fafafa"><strong>راهنمای اثرها:</strong><ul class="hint" style="margin:8px 0 0;padding-right:20px">
${Object.entries(ACTION_EFFECTS).map(([k, v]) => `<li><span dir="ltr">${esc(k)}</span> — ${esc(v)}: ${esc(EFFECT_HINTS[k] || '')}</li>`).join('')}
</ul></div>
<div style="display:flex;gap:8px;margin-top:12px"><button class="btn" type="submit">ثبت اکشن</button></div>
</form></div>

<div class="card"><h2 class="section">📚 کتابخانهٔ اکشن‌ها</h2>
${actions.length ? `<div class="tablewrap"><table><thead><tr><th>نام</th><th>موجودیت</th><th>اثر</th><th>تنظیمات</th><th>وضعیت</th><th>عملیات</th></tr></thead><tbody>
${actions.map(a => `<tr>
  <td><strong>${esc(a.name)}</strong>${a.description ? `<div class="hint">${esc(a.description)}</div>` : ''}</td>
  <td>${esc(ENTITY_TYPES[a.entity_type] || a.entity_type)}</td>
  <td>${esc(ACTION_EFFECTS[a.effect] || a.effect)}</td>
  <td dir="ltr" style="text-align:left;font-size:12px">${esc(JSON.stringify(a.config))}</td>
  <td>${a.is_active ? '<span class="badge badge-confirmed">فعال</span>' : '<span class="badge badge-default">غیرفعال</span>'}</td>
  <td>
    <form method="post" action="/admin/actions/${a.id}/toggle" style="display:inline">${csrfField(csrf)}
      <button class="btn small secondary" type="submit">${a.is_active ? 'غیرفعال' : 'فعال‌سازی'}</button></form>
    <form method="post" action="/admin/actions/${a.id}/delete" style="display:inline" onsubmit="return confirm('این اکشن حذف شود؟')">${csrfField(csrf)}
      <button class="btn small danger" type="submit">حذف</button></form>
    <a class="btn small" href="/admin/actions/run?action_id=${a.id}">اجرای گروهی</a>
  </td></tr>`).join('')}
</tbody></table></div>` : emptyState('هنوز اکشنی تعریف نشده است', 'با فرم بالا اولین اکشن را بسازید.')}
</div>

<div class="card"><h2 class="section">🚀 اجرای گروهی اکشن</h2>
<form method="post" action="/admin/actions/run">${csrfField(csrf)}
<div class="formgrid">
  ${field('اکشن', select('action_id', actions.map(a => ({ value: a.id, label: `${a.name} (${ENTITY_TYPES[a.entity_type] || a.entity_type})` })), ''))}
  ${field('شناسهٔ رکوردها (با کاما جدا کنید)', input('target_ids', '', 'placeholder="12,15,21" dir="ltr"'),
    'می‌توانید شناسه‌ها را از جدول‌های نوبت/مشتری/حیوان کپی کنید.')}
</div>
${field('معیار انتخاب خودکار', select('where_mode', [
    { value: '', label: 'بدون معیار — فقط شناسه‌های بالا' },
    { value: 'pending', label: 'نوبت‌های در انتظار تأیید' },
    { value: 'confirmed', label: 'نوبت‌های تأییدشده' },
    { value: 'all', label: 'همهٔ نوبت‌های فعال' },
  ], ''), 'وقتی شناسه‌ای وارد نکنید می‌توانید با معیار، رکوردها را به‌صورت خودکار انتخاب کنید.')}
<div style="display:flex;gap:8px"><button class="btn" type="submit">اجرای اکشن</button>
<button class="btn secondary" type="submit" name="dry_run" value="1">پیش‌نمایش بدون اجرا</button></div>
</form>
${entityCounts && Object.keys(entityCounts).length ? `<p class="hint">تعداد رکوردهای در دسترس: ${Object.entries(entityCounts).map(([k, v]) => `${esc(ENTITY_TYPES[k] || k)}: ${digits(v)}`).join(' • ')}</p>` : ''}
</div>`;
}

function lastResultHtml(res) {
  return `<div class="card"><h2 class="section">📋 نتیجهٔ اجرای قبلی</h2>
  <p>انجام شد: <strong>${digits(res.ok?.length || 0)}</strong> • ناموفق: <strong>${digits(res.failed?.length || 0)}</strong></p>
  ${res.ok?.length ? `<ul class="hint" style="padding-right:20px">${res.ok.map(o => `<li>#${digits(o.id)} — ${esc(o.message)}</li>`).join('')}</ul>` : ''}
  ${res.failed?.length ? `<ul style="padding-right:20px;color:#991b1b">${res.failed.map(f => `<li>#${digits(f.id)} — ${esc(f.error)}</li>`).join('')}</ul>` : ''}
  </div>`;
}

export function actionRunPage({ csrf, actions = [], selected = '', targets = [], error = '' }) {
  return `${error ? `<div class="alert alert-err" role="alert">${esc(error)}</div>` : ''}
<div class="card"><h2 class="section">🚀 اجرای گروهی اکشن «${esc(actions.find(a => String(a.id) === String(selected))?.name || '—')}»</h2>
<p class="hint">شناسهٔ رکوردها را با کاما جدا کنید. نتیجهٔ اجرا در همان صفحه گزارش می‌شود.</p>
<form method="post" action="/admin/actions/run">${csrfField(csrf)}
<input type="hidden" name="action_id" value="${esc(String(selected))}">
${field('شناسهٔ رکوردها', input('target_ids', targets.join(','), 'dir="ltr" placeholder="12,15,21"'))}
<div style="display:flex;gap:8px"><button class="btn" type="submit">اجرا</button>
<a class="btn secondary" href="/admin/actions">بازگشت</a></div>
</form></div>`;
}

// ---------- پنل ورک‌فلو ----------

export function workflowsPage({ csrf, workflows = [], runs = [], error = '' }) {
  const eventOptions = Object.entries(WORKFLOW_EVENTS).map(([k, v]) => ({ value: k, label: v + (SCHEDULED_EVENTS.includes(k) ? ' ⏱' : '') }));
  const stepOptions = Object.entries(WORKFLOW_STEP_TYPES).map(([k, v]) => ({ value: k, label: v }));
  return `${error ? `<div class="alert alert-err" role="alert">${esc(error)}</div>` : ''}

<div class="card"><h2 class="section">🔁 ایجاد ورک‌فلوی جدید</h2>
<p class="hint">ورک‌فلو یعنی: «اگر <b>رویداد</b> رخ داد و <b>شرط‌ها</b> برقرار بود، <b>گام‌ها</b> اجرا شوند». شرط‌ها و گام‌ها به‌صورت JSON وارد می‌شوند.</p>
<form method="post" action="/admin/workflows">${csrfField(csrf)}
<div class="formgrid">
  ${field('نام ورک‌فلو *', input('name', '', 'required maxlength="120" placeholder="مثلاً: تأیید خودکار نوبت‌های واکسن"'))}
  ${field('رویداد *', select('event', eventOptions, 'appointment.created'))}
  ${field('توضیح', input('description', '', 'maxlength="500"'))}
</div>
<div class="card" style="background:#fafafa"><strong>⏱ زمان‌بندی (اختیاری)</strong>
<p class="hint">برای رویدادهای «زمان‌بندی روزانه» و «زمان‌بندی بازه‌ای» <b>الزامی</b> است. ساعت‌ها بر پایهٔ منطقهٔ زمانی تهران محاسبه می‌شوند و توسط Cron سرور اجرا می‌شوند.</p>
<div class="formgrid">
  ${field('نوع زمان‌بندی', select('schedule_kind', [{ value: '', label: 'بدون زمان‌بندی' }, ...Object.entries(SCHEDULE_KINDS).map(([k, v]) => ({ value: k, label: v }))], ''))}
  ${field('ساعت اجرا (برای روزانه)', input('schedule_time', '', 'placeholder="08:00" dir="ltr" maxlength="5"'))}
  ${field('فاصلهٔ اجرا به دقیقه (برای بازه‌ای)', input('schedule_interval_minutes', '', 'type="number" min="1" max="43200" dir="ltr"'))}
</div></div>
${field('شرط‌ها (JSON آرایه‌ای)', textarea('conditions_json', '[]', 'rows="3" dir="ltr" maxlength="2000"'),
    'نمونه: <span dir="ltr">[{"field":"status","op":"eq","value":"pending"}]</span> — اگر خالی باشد همهٔ رکوردها منطبق‌اند.')}
${field('گام‌ها (JSON آرایه‌ای) *', textarea('steps_json', '[{"type":"transition_status","config":{"to":"confirmed"}}]', 'rows="4" dir="ltr" maxlength="2000"'),
    'نمونه: <span dir="ltr">[{"type":"notify","config":{"title":"یادآوری","body":"..."}}]</span>')}
<div class="card" style="background:#fafafa"><strong>عملگرهای شرط:</strong>
<span dir="ltr" style="font-size:12px">eq، ne، in، contains، gt، gte، lt، lte، exists</span><br>
<strong>گام‌های موجود:</strong> ${Object.entries(WORKFLOW_STEP_TYPES).map(([k, v]) => `<span dir="ltr">${esc(k)}</span> (${esc(v)})`).join(' • ')}
</div>
<div style="display:flex;gap:8px;margin-top:12px"><button class="btn" type="submit">ثبت ورک‌فلو</button></div>
</form></div>

<div class="card"><h2 class="section">📚 ورک‌فلوهای تعریف‌شده</h2>
${workflows.length ? `<div class="tablewrap"><table><thead><tr><th>نام</th><th>رویداد</th><th>زمان‌بندی</th><th>شرط‌ها</th><th>گام‌ها</th><th>وضعیت</th><th>عملیات</th></tr></thead><tbody>
${workflows.map(w => `<tr>
  <td><strong>${esc(w.name)}</strong>${w.description ? `<div class="hint">${esc(w.description)}</div>` : ''}</td>
  <td>${esc(WORKFLOW_EVENTS[w.event] || w.event)}<div class="hint" dir="ltr" style="text-align:left">${esc(w.event)}</div></td>
  <td>${w.schedule_kind ? `<span class="badge badge-pending">${esc(describeSchedule({ kind: w.schedule_kind, time: w.schedule_time, minutes: w.schedule_interval_minutes }))}</span>` : '<span class="hint">—</span>'}</td>
  <td dir="ltr" style="text-align:left;font-size:12px">${esc(JSON.stringify(w.conditions))}</td>
  <td dir="ltr" style="text-align:left;font-size:12px">${esc(JSON.stringify(w.steps))}</td>
  <td>${w.is_active ? '<span class="badge badge-confirmed">فعال</span>' : '<span class="badge badge-default">غیرفعال</span>'}</td>
  <td>
    <form method="post" action="/admin/workflows/${w.id}/toggle" style="display:inline">${csrfField(csrf)}
      <button class="btn small secondary" type="submit">${w.is_active ? 'غیرفعال' : 'فعال‌سازی'}</button></form>
    <form method="post" action="/admin/workflows/${w.id}/delete" style="display:inline" onsubmit="return confirm('این ورک‌فلو حذف شود؟')">${csrfField(csrf)}
      <button class="btn small danger" type="submit">حذف</button></form>
  </td></tr>`).join('')}
</tbody></table></div>` : emptyState('هنوز ورک‌فلویی تعریف نشده است', 'با فرم بالا اولین قاعدهٔ خودکار را بسازید.')}
</div>

<div class="card"><h2 class="section">🧾 تاریخچهٔ اجرای ورک‌فلوها</h2>
${runs.length ? `<div class="tablewrap"><table><thead><tr><th>زمان</th><th>ورک‌فلو</th><th>رویداد</th><th>موجودیت</th><th>نتیجه</th><th>پیام</th></tr></thead><tbody>
${runs.map(r => `<tr><td>${esc(fmtJalali(r.created_at, { withTime: true }))}</td>
  <td>${esc(r.workflow_name || '—')}</td>
  <td dir="ltr" style="text-align:left">${esc(r.event || '')}</td>
  <td>${esc(r.entity_type || '')}${r.entity_id ? ' #' + digits(r.entity_id) : ''}</td>
  <td>${r.status === 'success' ? '<span class="badge badge-confirmed">موفق</span>' : r.status === 'failed' ? '<span class="badge badge-cancelled">ناموفق</span>' : '<span class="badge badge-default">رد شد</span>'}</td>
  <td style="font-size:12px">${esc(r.error || '—')}</td></tr>`).join('')}
</tbody></table></div>` : emptyState('هنوز اجرایی ثبت نشده است')}
</div>`;
}

// ---------- پنل پیام‌رسان ----------

export function messengerPage({ csrf, info, error = '', ok = '' }) {
  return `${error ? `<div class="alert alert-err" role="alert">${esc(error)}</div>` : ''}
${ok ? `<div class="alert alert-ok" role="status">${esc(ok)}</div>` : ''}
<div class="card"><h2 class="section">📨 پیام‌رسان (تلگرام / بله)</h2>
<p class="hint">این پنل وضعیت اتصال پیام‌رسان را نشان می‌دهد و امکان ارسال پیام آزمایشی را فراهم می‌کند. توکن در تنظیمات رمزنگاری‌شده ذخیره می‌شود و هرگز به‌صورت خام نمایش داده نمی‌شود.</p>
<div class="grid grid-3">
  <div class="stat"><div class="num">${esc(info.typeFa)}</div><div class="lbl">پیام‌رسان فعال</div></div>
  <div class="stat"><div class="num">${info.configured ? 'متصل' : 'تنظیم نشده'}</div><div class="lbl">وضعیت تنظیمات</div></div>
  <div class="stat"><div class="num" dir="ltr" style="font-size:18px">${esc(info.maskedToken || '—')}</div><div class="lbl">توکن (پوشانده‌شده)</div></div>
</div>
${info.configured ? '' : `<div class="alert alert-err" style="margin-top:14px">برای ارسال پیام، توکن و شناسهٔ چت را در <a href="/admin/settings">تنظیمات</a> وارد کنید.</div>`}
</div>

<div class="card"><h2 class="section">⚙️ نشانی سرویس پیام‌رسان</h2>
<p class="hint">به‌صورت پیش‌فرض از سرویس عمومی تلگرام/بله استفاده می‌شود. اگر پراکسی یا درگاه داخلی دارید، نشانی پایهٔ API را اینجا وارد کنید (بدون اسلش انتهایی). نمونه: <span dir="ltr">https://proxy.example.com</span></p>
<form method="post" action="/admin/messenger/api-base">${csrfField(csrf)}
${field('نشانی پایهٔ API', input('api_base', info.apiBase || '', 'dir="ltr" placeholder="https://api.telegram.org" maxlength="200"'), 'خالی بگذارید تا سرویس پیش‌فرض استفاده شود.')}
<div style="display:flex;gap:8px"><button class="btn" type="submit">ذخیرهٔ نشانی</button></div>
</form>
</div>

<div class="card"><h2 class="section">✉️ ارسال پیام آزمایشی</h2>
<form method="post" action="/admin/messenger/test">${csrfField(csrf)}
${field('متن پیام *', textarea('message', '', 'rows="4" maxlength="4000" required placeholder="متن پیام آزمایشی…'))}
<div style="display:flex;gap:8px"><button class="btn" type="submit">ارسال پیام آزمایشی</button></div>
</form></div>

<div class="card"><h2 class="section">ℹ️ استفاده در ورک‌فلو</h2>
<p class="hint">با گام <span dir="ltr">send_messenger</span> می‌توانید در ورک‌فلو پیام بفرستید. نمونه:</p>
<p dir="ltr" style="font-size:12px;background:#fafafa;padding:10px;border-radius:8px">[{"type":"send_messenger","config":{"text":"سلام \${name}، نوبت شما یادآوری شد."}}]</p>
<p class="hint">قالب‌های <span dir="ltr">\${name}</span>، <span dir="ltr">\${email}</span>، <span dir="ltr">\${phone}</span> و سایر فیلدهای موجودیت در متن جایگزین می‌شوند.</p>
</div>`;
}

// ---------- ویزارد نصب چندمرحله‌ای ----------

const STATUS_ICON = { ok: '✅', warn: '⚠️', fail: '⛔' };

export function installWizardPage({ step = 'env', csrf = '', env = null, clinic = {}, error = '', dataDir = '', dbPath = '', installed = false }) {
  const idx = Math.max(0, INSTALL_STEPS.findIndex(s => s.key === step));
  const current = INSTALL_STEPS[idx] || INSTALL_STEPS[0];
  const stepsNav = INSTALL_STEPS.map((s, i) => {
    const cls = i < idx ? 'done' : (i === idx ? 'current' : '');
    const mark = i < idx ? '✔' : String(i + 1);
    return `<li class="step ${cls}"><span class="mark">${mark}</span> ${esc(s.title)}</li>`;
  }).join('');

  let body = '';
  if (step === 'env') {
    body = `<div class="card"><h2 class="section">${esc(current.title)}</h2>
    <p class="hint">${esc(current.hint)}</p>
    ${env ? `<ul style="list-style:none;padding:0;margin:0">${env.checks.map(c => `<li class="check-row">
      <span aria-hidden="true">${STATUS_ICON[c.status] || ''}</span>
      <div><strong>${esc(c.label)}</strong> — <span class="hint">${esc(c.detail)}</span>
      ${c.hint && c.status !== 'ok' ? `<div class="hint" style="color:#991b1b">${esc(c.hint)}</div>` : ''}</div></li>`).join('')}</ul>` : ''}
    <form method="post" action="/install">${csrfField(csrf)}<input type="hidden" name="step" value="env">
    <div style="display:flex;gap:8px;margin-top:14px">
      <button class="btn" type="submit" ${env && env.status === 'fail' ? 'disabled' : ''}>ادامه به مرحلهٔ بعد</button>
      ${env && env.status === 'fail' ? '<span class="hint" style="color:#991b1b">تا رفع خطاهای بالا نمی‌توانید ادامه دهید.</span>' : ''}
    </div></form></div>`;
  } else if (step === 'database') {
    body = `<div class="card"><h2 class="section">${esc(current.title)}</h2>
    <p class="hint">${esc(current.hint)}</p>
    <div class="alert alert-ok">پایگاه‌دادهٔ داخلی سامانه با مسیر زیر ساخته می‌شود. اگر می‌خواهید محل دیگری را انتخاب کنید، مسیر را ویرایش کنید (پوشه باید قابل نوشتن باشد).</div>
    <form method="post" action="/install">${csrfField(csrf)}<input type="hidden" name="step" value="database">
    ${field('مسیر فایل پایگاه‌داده', input('db_path', dbPath || '', `dir="ltr" placeholder="${esc(dataDir ? dataDir + '/clinic.db' : 'data/clinic.db')}"`), 'نمونه: <span dir="ltr">data/clinic.db</span>')}
    <div style="display:flex;gap:8px"><button class="btn" type="submit">آزمون و ادامه</button>
    <a class="btn secondary" href="/install?step=env">بازگشت</a></div></form></div>`;
  } else if (step === 'clinic') {
    body = `<div class="card"><h2 class="section">${esc(current.title)}</h2>
    <p class="hint">${esc(current.hint)}</p>
    <form method="post" action="/install">${csrfField(csrf)}<input type="hidden" name="step" value="clinic">
    <div class="formgrid">
      ${field('نام کلینیک *', input('clinic_name', clinic.clinic_name || '', 'required maxlength="120"'))}
      ${field('تلفن کلینیک', input('clinic_phone', clinic.clinic_phone || '', 'dir="ltr" maxlength="20"'))}
    </div>
    ${field('نشانی کلینیک', textarea('clinic_address', clinic.clinic_address || '', 'rows="2" maxlength="300"'))}
    <div style="display:flex;gap:8px"><button class="btn" type="submit">ادامه</button>
    <a class="btn secondary" href="/install?step=database">بازگشت</a></div></form></div>`;
  } else if (step === 'admin') {
    body = `<div class="card"><h2 class="section">${esc(current.title)}</h2>
    <p class="hint">${esc(current.hint)}</p>
    <form method="post" action="/install">${csrfField(csrf)}<input type="hidden" name="step" value="admin">
    <div class="formgrid">
      ${field('نام مدیر *', input('admin_name', '', 'required maxlength="100"'))}
      ${field('ایمیل مدیر *', input('admin_email', '', 'required type="email" autocomplete="username"'))}
    </div>
    <div class="formgrid">
      ${field('رمز عبور * (حداقل ۸ حرف، شامل حرف و رقم)', input('admin_password', '', 'required type="password" minlength="8" autocomplete="new-password"'))}
      ${field('تکرار رمز عبور *', input('admin_password2', '', 'required type="password" minlength="8" autocomplete="new-password"'))}
    </div>
    <label style="display:flex;gap:8px;align-items:center;font-weight:400;margin:10px 0">
      <input type="checkbox" name="seed_demo" value="1" style="width:auto"> بارگذاری دادهٔ نمونه (گونه‌ها، پزشک و مشتری نمونه) برای شروع سریع</label>
    <div style="display:flex;gap:8px"><button class="btn" type="submit">نصب و ساخت حساب مدیر</button>
    <a class="btn secondary" href="/install?step=clinic">بازگشت</a></div></form></div>`;
  } else {
    body = `<div class="card"><h2 class="section">${esc(current.title)}</h2>
    ${installed ? `<div class="alert alert-ok">نصب با موفقیت انجام شد. اکنون با حساب مدیر وارد شوید.</div>
    <a class="btn" href="/login">ورود به سامانه</a>`
      : `<div class="alert alert-err">نصب هنوز کامل نشده است. مراحل قبلی را تکمیل کنید.</div>
    <a class="btn" href="/install?step=env">شروع مجدد از مرحلهٔ اول</a>`}
    </div>`;
  }

  return `<!DOCTYPE html><html lang="fa" dir="rtl"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>نصب سامانه | ${esc(current.title)}</title><link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;600;800&display=swap" rel="stylesheet">
<style>:root{--brand:#0f766e;--bg:#f4f6f5;--muted:#6b7280;--border:#e5e7eb;--danger:#dc2626}
*{box-sizing:border-box}body{margin:0;font-family:'Vazirmatn',Tahoma,sans-serif;background:var(--bg);color:#1f2937;padding:22px}
.wrap{max-width:860px;margin:0 auto}.card{background:#fff;border:1px solid var(--border);border-radius:16px;padding:22px;margin-bottom:16px}
h1{font-size:21px;margin:0 0 4px}h2.section{font-size:17px;margin:0 0 10px}
.hint{color:var(--muted);font-size:12px}.err{background:#fee2e2;color:#7f1d1d;padding:11px;border-radius:10px;margin-bottom:12px}
.ok{background:#dcfce7;color:#14532d;border:1px solid #86efac}
label{display:block;font-size:13px;font-weight:600;margin:10px 0 4px}
input,select,textarea{width:100%;padding:10px;border:1px solid var(--border);border-radius:10px;font-family:inherit;font-size:14px}
button,.btn{display:inline-block;padding:11px 18px;background:var(--brand);color:#fff;border:0;border-radius:10px;font-family:inherit;font-size:14px;cursor:pointer;text-decoration:none}
.btn.secondary{background:#eef2f2;color:#1f2937;border:1px solid var(--border)}button:disabled{opacity:.5;cursor:not-allowed}
.steps{list-style:none;padding:0;margin:0 0 18px;display:flex;flex-wrap:wrap;gap:8px}
.steps .step{font-size:13px;color:var(--muted);background:#fff;border:1px solid var(--border);border-radius:999px;padding:6px 14px;display:flex;align-items:center;gap:6px}
.steps .step .mark{width:20px;height:20px;border-radius:50%;background:#e5e7eb;color:#6b7280;display:inline-flex;align-items:center;justify-content:center;font-size:11px}
.steps .step.current{border-color:var(--brand);color:var(--brand);font-weight:700}.steps .step.current .mark{background:var(--brand);color:#fff}
.steps .step.done{color:#15803d;border-color:#86efac}.steps .step.done .mark{background:#15803d;color:#fff}
.check-row{display:flex;gap:10px;align-items:flex-start;padding:10px 0;border-bottom:1px solid var(--border)}.check-row:last-child{border-bottom:0}
.alert{padding:11px 14px;border-radius:10px;margin-bottom:14px}
</style></head><body><div class="wrap">
<h1>🔧 نصب سامانهٔ مدیریت کلینیک دامپزشکی</h1>
<p class="hint">گام ${idx + 1} از ${INSTALL_STEPS.length} (مرحلهٔ ${idx + 1}) — ${esc(current.title)}</p>
<ul class="steps">${stepsNav}</ul>
${error ? `<div class="err" role="alert">${esc(error)}</div>` : ''}
${body}
</div></body></html>`;
}
