import { esc } from './util.js';
import { csrfField } from './ui.js';
import { fmtJalali, digits, jalaliInputValue, tehranDateStr } from './time.js';

const STATUS_FA = { success: 'موفق', partial: 'خطای جزئی', skipped: 'شرط برقرار نشد', error: 'خطا' };
const OP_LABEL = { eq: 'برابر است با', neq: 'برابر نیست با', in: 'در فهرست', gt: 'بزرگ‌تر از', lt: 'کوچک‌تر از', contains: 'شامل', truthy: 'مقدار دارد', falsy: 'مقدار ندارد' };

function eventLabel(events, value) { return events.find(e => e.event === value)?.label || value; }
function actionLabel(types, value) { return types.find(a => a.type === value)?.label || value; }
function dueInputValue(value) {
  if (!value) return '';
  const date = new Date(value);
  return isNaN(date) ? String(value) : jalaliInputValue(tehranDateStr(date));
}
function options(items, selected, blank = '') {
  return `${blank ? `<option value="">${esc(blank)}</option>` : ''}${items.map(x => `<option value="${esc(x.value)}" ${String(x.value) === String(selected ?? '') ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}`;
}

export function automationPage({ csrf = '', workflows = [], runs = [], events = [], actionTypes = [] }) {
  return `<div class="card"><div style="display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap"><div><h2 class="section" style="margin:0">ورک‌فلو‌های اتوماتیک</h2><p class="hint">رویداد → شرط → اکشن؛ اجرای خودکار بدون توقف عملیات اصلی</p></div><a class="btn" href="/admin/automation/new">+ ورک‌فلو جدید</a></div>
  ${workflows.length ? `<div class="tablewrap"><table><thead><tr><th>نام</th><th>رویداد</th><th>وضعیت</th><th>اکشن‌ها</th><th>اجراها</th><th>آخرین اجرا</th><th>عملیات</th></tr></thead><tbody>${workflows.map(w => `<tr><td><strong>${esc(w.name)}</strong><br><small class="hint">${esc(w.description || '')}</small></td><td>${esc(eventLabel(events, w.trigger_event))}</td><td>${w.is_active ? '<span class="badge badge-confirmed">فعال</span>' : '<span class="badge badge-default">غیرفعال</span>'}</td><td>${digits(w.action_count)}</td><td>${digits(w.run_count)}</td><td>${w.last_run_at ? esc(fmtJalali(w.last_run_at, { withTime: true })) : '—'}</td><td><div style="display:flex;gap:5px;flex-wrap:wrap"><a class="btn small secondary" href="/admin/automation/${w.id}/edit">ویرایش</a><form method="post" action="/admin/automation/${w.id}/test" onsubmit="return confirm('این ورک‌فلو روی داده نمونه اجرا شود؟ اکشن‌های واقعی مانند تغییر وضعیت یا ارسال پیام انجام می‌شوند.')">${csrfField(csrf)}<button class="btn small secondary" type="submit">تست</button></form><form method="post" action="/admin/automation/${w.id}/toggle">${csrfField(csrf)}<button class="btn small secondary" type="submit">${w.is_active ? 'غیرفعال' : 'فعال'}</button></form><form method="post" action="/admin/automation/${w.id}/delete" onsubmit="return confirm('این ورک‌فلو حذف شود؟ سابقه اجرای آن باقی می‌ماند.')">${csrfField(csrf)}<button class="btn small danger" type="submit">حذف</button></form></div></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty"><strong>هنوز ورک‌فلویی ساخته نشده است</strong><p>با دکمه بالا اولین اتوماتیک‌سازی را بسازید.</p></div>'}</div>
  <div class="card"><h2 class="section">تاریخچه اجرای ورک‌فلو‌ها</h2>${runs.length ? `<div class="tablewrap"><table><thead><tr><th>زمان</th><th>ورک‌فلو</th><th>رویداد</th><th>وضعیت</th><th>جزئیات اکشن‌ها</th></tr></thead><tbody>${runs.map(r => { const w = workflows.find(x => x.id === r.workflow_id); let details = ''; try { details = JSON.parse(r.actions_json || '[]').map(a => `${actionLabel(actionTypes, a.action_type)}: ${a.detail || a.status}`).join(' | '); } catch { details = r.actions_json || ''; } return `<tr><td>${esc(fmtJalali(r.started_at, { withTime: true }))}</td><td>${esc(w?.name || '#' + r.workflow_id)}</td><td>${esc(eventLabel(events, r.trigger_event))}</td><td><span class="badge ${r.status === 'success' ? 'badge-confirmed' : r.status === 'skipped' ? 'badge-default' : 'badge-noshow'}">${esc(STATUS_FA[r.status] || r.status)}</span></td><td><small>${esc(details)}</small></td></tr>`; }).join('')}</tbody></table></div>` : '<p class="hint">هنوز اجرایی ثبت نشده است.</p>'}</div>`;
}

function conditionRows(conditions) {
  const rows = Array.from({ length: Math.max(3, conditions.length) }, (_, i) => conditions[i] || {});
  return rows.map((c, i) => `<div class="cap"><strong>شرط ${digits(i + 1)}</strong><div class="formgrid" style="margin-top:8px"><label class="field"><span>مقدار رویداد</span><input name="condition_field_${i + 1}" value="${esc(c.field || '')}" placeholder="مثلاً appointment.status"></label><label class="field"><span>عملگر</span><select name="condition_op_${i + 1}">${options(Object.entries(OP_LABEL).map(([value, label]) => ({ value, label })), c.op || 'eq')}</select></label><label class="field"><span>مقدار مورد انتظار</span><input name="condition_value_${i + 1}" value="${esc(c.value ?? '')}" placeholder="خالی برای truthy/falsy"></label></div></div>`).join('');
}

function actionRows(actions, actionTypes) {
  const targetOptions = actionTypes.find(a => a.type === 'notify')?.configSchema.find(x => x.name === 'target')?.options || [];
  const statusOptions = actionTypes.find(a => a.type === 'set_appointment_status')?.configSchema.find(x => x.name === 'status')?.options || [];
  const messengerOptions = actionTypes.find(a => a.type === 'telegram')?.configSchema.find(x => x.name === 'messenger')?.options || [];
  const rows = Array.from({ length: Math.max(3, actions.length) }, (_, i) => actions[i] || {});
  return rows.map((a, i) => {
    const n = i + 1, c = a.config || {};
    return `<div class="cap"><strong>اکشن ${digits(n)}</strong><div class="formgrid" style="margin-top:8px"><label class="field"><span>نوع اکشن</span><select name="action_type_${n}">${options(actionTypes.map(x => ({ value: x.type, label: x.label })), a.action_type || '', 'انتخاب اکشن…')}</select></label><label class="field"><span>گیرنده (برای اعلان/یادآوری/کار)</span><select name="action_target_${n}">${options(targetOptions, c.target || 'customer')}</select></label><label class="field"><span>عنوان</span><input name="action_title_${n}" value="${esc(c.title || '')}" placeholder="عنوان اعلان یا کار"></label><label class="field"><span>وضعیت نوبت</span><select name="action_status_${n}">${options(statusOptions, c.status || 'confirmed')}</select></label><label class="field"><span>اهمیت لاگ</span><select name="action_importance_${n}">${options([{ value: 'low', label: 'کم' }, { value: 'medium', label: 'متوسط' }, { value: 'high', label: 'بالا' }], c.importance || 'low')}</select></label><label class="field"><span>پیام‌رسان</span><select name="action_messenger_${n}">${options(messengerOptions, c.messenger || 'telegram')}</select></label></div>
    <label class="field"><span>متن / توضیحات</span><textarea name="action_body_${n}" placeholder="متغیرهایی مانند {{customer.name}} مجازند">${esc(c.body || c.message || c.text || '')}</textarea></label>
    <div class="formgrid"><label class="field"><span>پیام لاگ جداگانه</span><input name="action_message_${n}" value="${esc(c.message || '')}"></label><label class="field"><span>شناسه چت (اختیاری)</span><input name="action_chat_id_${n}" value="${esc(c.chat_id || '')}"></label><label class="field"><span>موعد کار (شمسی، اختیاری)</span><input name="action_due_at_${n}" value="${esc(dueInputValue(c.due_at))}" placeholder="1405/10/06"></label></div>
    <p class="hint">برای هر اکشن فقط فیلدهای مربوط به نوع انتخاب‌شده خوانده می‌شوند.</p></div>`;
  }).join('');
}

export function workflowFormPage({ csrf = '', workflow = null, events = [], actionTypes = [], error = '' }) {
  const w = workflow || {};
  const editing = Boolean(workflow?.id);
  const conditions = w.conditions || [];
  const actions = w.actions || [{ action_type: 'notify', config: { target: 'customer', title: '', body: '' } }];
  const action = editing ? `/admin/automation/${workflow.id}/edit` : '/admin/automation/new';
  return `${error ? `<div class="alert alert-err" role="alert">${esc(error)}</div>` : ''}<div class="card"><h2 class="section">${editing ? 'ویرایش ورک‌فلو' : 'ورک‌فلو جدید'}</h2><form method="post" action="${esc(action)}">${csrfField(csrf)}
  <div class="formgrid"><label class="field"><span>نام ورک‌فلو *</span><input name="name" required maxlength="120" value="${esc(w.name || '')}"></label><label class="field"><span>رویداد محرک *</span><select name="trigger_event" required>${options(events.map(e => ({ value: e.event, label: e.label })), w.trigger_event || 'customer.created')}</select></label></div>
  <label class="field"><span>توضیح</span><textarea name="description" maxlength="500">${esc(w.description || '')}</textarea></label>
  ${editing ? `<label class="check"><input type="checkbox" name="is_active" value="1" ${w.is_active ? 'checked' : ''}> ورک‌فلو فعال باشد</label>` : ''}
  <h3>شرط‌ها (اختیاری؛ همه شرط‌ها باید برقرار باشند)</h3><p class="hint">مثال میدان‌ها: appointment.status، animal.is_visited، customer.role، medical.title، is_first_visit</p>${conditionRows(conditions)}
  <h3>اکشن‌ها (به ترتیب اجرا می‌شوند)</h3>${actionRows(actions, actionTypes)}
  <div class="actions"><button class="btn" type="submit">ذخیره ورک‌فلو</button><a class="btn secondary" href="/admin/automation">انصراف</a></div></form></div>`;
}

export function capabilitiesPage({ csrf = '', capabilities = [] }) {
  return `<div class="card"><h2 class="section">قابلیت‌های سامانه</h2><p class="hint">تغییر یک قابلیت بلافاصله اثر می‌کند. ماژول‌های هسته برای حفظ امنیت و یکپارچگی همیشه فعال‌اند.</p><form method="post" action="/admin/capabilities">${csrfField(csrf)}
  ${capabilities.map(c => `<div class="cap"><label class="check"><input type="hidden" name="capability_${esc(c.key)}" value="0"><input type="checkbox" name="capability_${esc(c.key)}" value="1" ${c.enabled || c.is_core ? 'checked' : ''} ${c.is_core ? 'disabled' : ''}><span><strong>${esc(c.label)}</strong> ${c.is_core ? '<span class="badge badge-default">هسته</span>' : ''}<small style="display:block">${esc(c.description || '')}</small></span></label></div>`).join('')}
  <button class="btn" type="submit">ذخیره قابلیت‌ها</button></form></div>`;
}
