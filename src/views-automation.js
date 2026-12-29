// نماهای اتوماسیون (فهرست، بیلدر ورک‌فلو، تاریخچه اجرا، قالب‌ها) و ویزارد نصب چندمرحله‌ای.
import { esc } from './util.js';
import { csrfField, emptyState, field, input, textarea, select, runBadge } from './ui.js';
import { fmtJalali, digits, jalaliInputValue } from './time.js';
import * as C from './crm.js';
import {
  ACTION_CATALOG, FIELDS, OPERATORS, TRIGGERS, SETTABLE_FIELDS, TEMPLATES, triggerLabel, allTriggerOptions,
} from './automation.js';
import { STEPS, BUSINESS_TYPES, summarize } from './install-wizard.js';

const fmtDate = (iso) => (iso ? fmtJalali(iso, { withTime: true }) : '—');
const badge = (text, cls = 'badge-default') => `<span class="badge ${cls}">${esc(text)}</span>`;
const card = (title, body, extra = '') => `<section class="card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><h2 class="section" style="margin:0">${esc(title)}</h2>${extra}</div>${body}</section>`;
function countJson(str) {
  try { const v = JSON.parse(str || '[]'); return Array.isArray(v) ? v.length : 0; } catch { return 0; }
}
function jsonPretty(str) {
  try { return JSON.stringify(JSON.parse(str || '[]'), null, 2); } catch { return String(str || ''); }
}
function actionSummary(a) {
  const p = a?.params || {};
  switch (a?.type) {
    case 'notify': return `اعلان به ${p.role ? 'نقش ' + p.role : 'کاربر'}: «${p.title || ''}»`;
    case 'notify_owner': return `اعلان به مسئول رکورد: «${p.title || ''}»`;
    case 'assign_owner': return `انتساب به کاربر #${p.user_id || '—'}`;
    case 'set_field': return `تغییر ${p.field || '—'} به «${p.value || ''}»`;
    case 'create_task': return `وظیفه «${p.title || ''}» (${p.due_hours || 24} ساعت)`;
    case 'add_tag': return `افزودن برچسب «${p.name || ''}»`;
    case 'log_activity': return `یادداشت: ${String(p.body || '').slice(0, 60)}`;
    case 'move_stage': return `انتقال معامله به مرحله #${p.stage_id || '—'}`;
    case 'create_deal': return `ایجاد معامله «${p.title || ''}»`;
    case 'webhook': return `وب‌هوک: ${p.url || '—'}`;
    case 'wait': return `تأخیر ${p.minutes || 10} دقیقه`;
    default: return a?.type || '—';
  }
}

// ================= فهرست اتوماسیون =================
export function automationPage({ workflows, stats, existingTemplates, csrf, canManage }) {
  const rows = workflows.map(w => `<tr>
      <td><a href="/automation/${w.id}"><strong>${esc(w.name)}</strong></a><div class="hint">${esc(w.description || '')}</div></td>
      <td>${esc(triggerLabel(w.trigger_key))}</td>
      <td>${digits(countJson(w.conditions_json))}</td>
      <td>${digits(countJson(w.actions_json))}</td>
      <td>${w.is_active ? badge('فعال', 'badge-confirmed') : badge('غیرفعال', 'badge-default')}</td>
      <td>${digits(w.run_count)}${w.runs_failed ? ` <span class="hint">(${digits(w.runs_failed)} خطا)</span>` : ''}</td>
      <td class="hint">${w.last_run ? fmtDate(w.last_run) : '—'}</td>
      <td class="no-print" style="white-space:nowrap">
        ${canManage ? `<form method="post" action="/automation/${w.id}/toggle" style="display:inline">${csrfField(csrf)}<button class="btn small secondary" type="submit">${w.is_active ? 'خاموش' : 'روشن'}</button></form>
        <a class="btn small secondary" href="/automation/${w.id}/edit">ویرایش</a>
        <a class="btn small secondary" href="/automation/${w.id}">اجراها</a>` : `<a class="btn small secondary" href="/automation/${w.id}">جزئیات</a>`}
      </td></tr>`).join('');
  const tplCards = TEMPLATES.map(t => {
    const exists = existingTemplates.includes(t.key);
    return `<article class="animal-card" style="border-radius:12px">
      <strong>${esc(t.name)}</strong>
      <div class="hint" style="margin:4px 0 8px">${esc(t.description)}</div>
      <div class="chips">${badge(triggerLabel(t.trigger_key), 'badge-done')}${badge(`${digits(t.actions.length)} اکشن`)}</div>
      ${canManage ? (exists
        ? `<div class="hint" style="margin-top:8px">${badge('افزوده شده', 'badge-confirmed')}</div>`
        : `<form method="post" action="/automation/templates/${esc(t.key)}" style="margin-top:8px">${csrfField(csrf)}<button class="btn small" type="submit">افزودن از قالب</button></form>`) : ''}
    </article>`;
  }).join('');
  return `<div class="crm-tabs-wrap">
  <nav class="crm-tabs" aria-label="بخش‌های اتوماسیون">
    <a class="crm-tab active" href="/automation">⚙️ ورک‌فلوها</a>
    <a class="crm-tab" href="/automation/queue">⏳ صف تأخیر</a>
    <a class="crm-tab" href="/automation/runs">📜 تاریخچه اجرا</a>
    <a class="crm-tab" href="/crm">↩️ بازگشت به CRM</a>
  </nav></div>
  <div class="grid grid-4">
    <div class="stat"><div class="num">${digits(stats.total)}</div><div class="lbl">ورک‌فلو</div></div>
    <div class="stat"><div class="num">${digits(stats.active)}</div><div class="lbl">فعال</div></div>
    <div class="stat"><div class="num">${digits(stats.runs24)}</div><div class="lbl">اجرای ۲۴ ساعت اخیر</div></div>
    <div class="stat"><div class="num" style="color:${stats.failed24 ? 'var(--danger)' : 'var(--brand-dark)'}">${digits(stats.failed24)}</div><div class="lbl">اجرای ناموفق ۲۴ ساعت اخیر</div></div>
  </div>
  ${card('ورک‌فلوها', `${canManage ? `<div style="margin:10px 0"><a class="btn" href="/automation/new">+ ورک‌فلو جدید</a></div>` : ''}
    ${workflows.length ? `<div class="tablewrap"><table><thead><tr><th>نام</th><th>تریگر</th><th>شرط</th><th>اکشن</th><th>وضعیت</th><th>اجرا</th><th>آخرین اجرا</th><th class="no-print">اقدام</th></tr></thead><tbody>${rows}</tbody></table></div>` : emptyState('ورک‌فلویی ساخته نشده است', 'از قالب‌های آماده پایین یکی را اضافه کنید.')}`)}
  ${card('قالب‌های آماده', `<p class="hint">با یک کلیک یک ورک‌فلوی آماده و قابل ویرایش بسازید.</p><div class="grid grid-3">${tplCards}</div>`)}`;
}

// ================= بیلدر ورک‌فلو =================
export function workflowFormPage({ csrf, workflow, entity, users, stages, error = '', canManage }) {
  const entityList = TRIGGERS.map(t => t.entity);
  const ent = entityList.includes(entity) ? entity : (workflow?.entity || 'lead');
  const conds = (() => { try { return JSON.parse(workflow?.conditions_json || '[]'); } catch { return []; } })();
  const acts = (() => { try { return JSON.parse(workflow?.actions_json || '[]'); } catch { return []; } })();
  const builderData = {
    fields: FIELDS[ent] || [],
    operators: OPERATORS,
    actions: ACTION_CATALOG,
    users: users.map(u => ({ id: u.id, label: `${u.name} (${u.role})` })),
    roles: { admin: 'مدیر', doctor: 'پزشک', customer: 'مشتری', receptionist: 'پذیرش' },
    stages: stages.map(s => ({ id: s.id, label: s.name })),
    setFields: Object.entries(SETTABLE_FIELDS[ent] || {}).map(([k, type]) => ({ key: k, label: (FIELDS[ent] || []).find(f => f.key === k)?.label || k, type })),
    priorities: C.TASK_PRIORITY,
    activityKinds: { note: 'یادداشت', call: 'تماس', email: 'ایمیل', meeting: 'جلسه' },
  };
  const initial = JSON.stringify({ conditions: conds, actions: acts }).replace(/</g, '\\u003c');
  return `${error ? `<div class="alert alert-err" role="alert">${esc(error)}</div>` : ''}
  <section class="card">
    <form method="get" action="${workflow ? `/automation/${workflow.id}/edit` : '/automation/new'}" style="display:flex;gap:8px;align-items:end;flex-wrap:wrap;margin-bottom:12px">
      <label class="field" style="margin:0"><span>موجودیت تریگر</span>
        <select name="entity" onchange="this.form.submit()">${TRIGGERS.map(t => `<option value="${t.entity}" ${ent === t.entity ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}</select></label>
      <span class="hint">با تغییر موجودیت، فیلدهای شرط و اکشن هم‌خوان می‌شوند.</span>
    </form>
    <form method="post" action="${workflow ? `/automation/${workflow.id}/edit` : '/automation/new'}" id="wf-form">
      ${csrfField(csrf)}
      <input type="hidden" name="entity" value="${esc(ent)}">
      <input type="hidden" name="conditions_json" id="conditions_json" value="[]">
      <input type="hidden" name="actions_json" id="actions_json" value="[]">
      <div class="formgrid">
        ${field('نام ورک‌فلو *', input('name', workflow?.name || '', 'required maxlength="120" placeholder="مثلاً: پیگیری سرنخ تازه"'))}
        ${field('تریگر *', `<select name="trigger_key" required>${TRIGGERS.find(t => t.entity === ent).events.map(e => {
          const k = `${ent}.${e.key}`;
          return `<option value="${k}" ${workflow?.trigger_key === k ? 'selected' : ''}>${esc(e.label)}</option>`;
        }).join('')}</select>`)}
        ${field('حالت شرط‌ها', `<select name="match_mode"><option value="all" ${workflow?.match_mode !== 'any' ? 'selected' : ''}>همه شرط‌ها برقرار باشند (AND)</option><option value="any" ${workflow?.match_mode === 'any' ? 'selected' : ''}>هر یک از شرط‌ها کافی است (OR)</option></select>`)}
      </div>
      ${field('توضیح', textarea('description', workflow?.description || '', 'rows="2" maxlength="500"'))}
      <label class="field" style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="is_active" value="1" ${workflow ? (workflow.is_active ? 'checked' : '') : 'checked'} style="width:auto"><span>ورک‌فلو فعال باشد</span></label>

      <h3 class="section" style="margin-top:18px">شرط‌ها <span class="hint">(اختیاری)</span></h3>
      <div id="conditions-box" class="builder-box"></div>
      <button type="button" class="btn secondary small" id="add-condition">+ افزودن شرط</button>

      <h3 class="section" style="margin-top:18px">اکشن‌ها <span class="hint">(حداقل یکی؛ به ترتیب اجرا می‌شوند)</span></h3>
      <div id="actions-box" class="builder-box"></div>
      <button type="button" class="btn secondary small" id="add-action">+ افزودن اکشن</button>

      <div style="display:flex;gap:8px;margin-top:18px">
        <button class="btn" type="submit">${workflow ? 'ذخیره ورک‌فلو' : 'ساخت ورک‌فلو'}</button>
        <a class="btn secondary" href="/automation">انصراف</a>
      </div>
      <p class="hint" style="margin-top:10px">در متن‌ها می‌توانید از متغیرهایی مثل <code>{{name}}</code>، <code>{{title}}</code>، <code>{{amount}}</code> استفاده کنید.</p>
    </form>
  </section>
  <script type="application/json" id="wf-builder-data">${JSON.stringify(builderData).replace(/</g, '\\u003c')}</script>
  <script type="application/json" id="wf-builder-init">${initial}</script>
  <script>${WF_BUILDER_JS}</script>`;
}

const WF_BUILDER_JS = `(function(){
  var dataEl = document.getElementById('wf-builder-data');
  var initEl = document.getElementById('wf-builder-init');
  if (!dataEl || !initEl) return;
  var D = JSON.parse(dataEl.textContent);
  var state = JSON.parse(initEl.textContent || '{"conditions":[],"actions":[]}');
  var condBox = document.getElementById('conditions-box');
  var actBox = document.getElementById('actions-box');
  function e(s){ return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }
  function opts(list, sel){ return list.map(function(o){ return '<option value="'+e(o.value)+'"'+(String(o.value)===String(sel)?' selected':'')+'>'+e(o.label)+'</option>'; }).join(''); }
  function renderConds(){
    condBox.innerHTML = state.conditions.map(function(c, i){
      var fieldOpts = D.fields.map(function(f){ return {value:f.key,label:f.label}; });
      var opOpts = Object.keys(D.operators).map(function(k){ return {value:k,label:D.operators[k]}; });
      return '<div class="builder-row" data-i="'+i+'">'
        + '<select data-c-field aria-label="فیلد">'+opts(fieldOpts, c.field)+'</select>'
        + '<select data-c-op aria-label="عملگر">'+opts(opOpts, c.op)+'</select>'
        + '<input data-c-value value="'+e(c.value||'')+'" placeholder="مقدار">'
        + '<button type="button" class="btn small danger" data-c-del aria-label="حذف شرط">✕</button></div>';
    }).join('') || '<div class="hint">شرطی تعریف نشده است؛ ورک‌فلو برای همه رکوردها اجرا می‌شود.</div>';
  }
  function fieldInput(f, value){
    var v = value==null?'':value;
    if (f.type==='user') return '<select data-a-key="'+e(f.key)+'"><option value="">— مسئول رکورد —</option>'+D.users.map(function(u){return '<option value="'+u.id+'"'+(String(u.id)===String(v)?' selected':'')+'>'+e(u.label)+'</option>';}).join('')+'</select>';
    if (f.type==='role') return '<select data-a-key="'+e(f.key)+'"><option value="">— انتخاب نقش —</option>'+Object.keys(D.roles).map(function(r){return '<option value="'+r+'"'+(r===v?' selected':'')+'>'+e(D.roles[r])+'</option>';}).join('')+'</select>';
    if (f.type==='field') return '<select data-a-key="'+e(f.key)+'">'+D.setFields.map(function(x){return '<option value="'+e(x.key)+'"'+(x.key===v?' selected':'')+'>'+e(x.label)+'</option>';}).join('')+'</select>';
    if (f.type==='stage') return '<select data-a-key="'+e(f.key)+'"><option value="">— مرحله —</option>'+D.stages.map(function(s){return '<option value="'+s.id+'"'+(String(s.id)===String(v)?' selected':'')+'>'+e(s.label)+'</option>';}).join('')+'</select>';
    if (f.type==='priority') return '<select data-a-key="'+e(f.key)+'">'+Object.keys(D.priorities).map(function(k){return '<option value="'+k+'"'+(k===v?' selected':'')+'>'+e(D.priorities[k])+'</option>';}).join('')+'</select>';
    if (f.type==='activity_kind') return '<select data-a-key="'+e(f.key)+'">'+Object.keys(D.activityKinds).map(function(k){return '<option value="'+k+'"'+(k===v?' selected':'')+'>'+e(D.activityKinds[k])+'</option>';}).join('')+'</select>';
    if (f.type==='number') return '<input data-a-key="'+e(f.key)+'" inputmode="numeric" value="'+e(v)+'" placeholder="'+e(f.label)+'">';
    return '<input data-a-key="'+e(f.key)+'" value="'+e(v)+'" placeholder="'+e(f.label)+'">';
  }
  function renderActs(){
    actBox.innerHTML = state.actions.map(function(a, i){
      var spec = D.actions[a.type] || D.actions.notify;
      var typeOpts = Object.keys(D.actions).map(function(k){ return {value:k,label:D.actions[k].label}; });
      var params = a.params||{};
      var fieldsHtml = spec.fields.map(function(f){
        return '<label class="bfield"><span>'+e(f.label)+'</span>'+fieldInput(f, params[f.key])+'</label>';
      }).join('');
      return '<div class="builder-action" data-i="'+i+'">'
        + '<div class="builder-action-head"><strong>اکشن '+(i+1)+'</strong>'
        + '<select data-a-type aria-label="نوع اکشن">'+opts(typeOpts, a.type)+'</select>'
        + '<button type="button" class="btn small danger" data-a-del aria-label="حذف اکشن">✕</button></div>'
        + '<div class="hint">'+e(spec.hint||'')+'</div>'
        + '<div class="builder-action-fields">'+fieldsHtml+'</div></div>';
    }).join('') || '<div class="hint">اکشنی افزوده نشده است.</div>';
  }
  condBox.addEventListener('click', function(ev){
    var btn = ev.target.closest('[data-c-del]'); if (!btn) return;
    var row = btn.closest('.builder-row'); var i = Number(row.getAttribute('data-i'));
    state.conditions.splice(i,1); renderConds();
  });
  condBox.addEventListener('change', function(ev){
    var row = ev.target.closest('.builder-row'); if (!row) return; var i = Number(row.getAttribute('data-i'));
    var c = state.conditions[i]; if (!c) return;
    if (ev.target.hasAttribute('data-c-field')) c.field = ev.target.value;
    if (ev.target.hasAttribute('data-c-op')) c.op = ev.target.value;
    if (ev.target.hasAttribute('data-c-value')) c.value = ev.target.value;
  });
  condBox.addEventListener('input', function(ev){
    var row = ev.target.closest('.builder-row'); if (!row) return; var i = Number(row.getAttribute('data-i'));
    var c = state.conditions[i]; if (c && ev.target.hasAttribute('data-c-value')) c.value = ev.target.value;
  });
  actBox.addEventListener('click', function(ev){
    var btn = ev.target.closest('[data-a-del]'); if (!btn) return;
    var box = btn.closest('.builder-action'); var i = Number(box.getAttribute('data-i'));
    state.actions.splice(i,1); renderActs();
  });
  actBox.addEventListener('change', function(ev){
    var box = ev.target.closest('.builder-action'); if (!box) return; var i = Number(box.getAttribute('data-i'));
    var a = state.actions[i]; if (!a) return;
    if (ev.target.hasAttribute('data-a-type')) { a.type = ev.target.value; a.params = {}; renderActs(); return; }
    if (ev.target.hasAttribute('data-a-key')) { a.params = a.params || {}; a.params[ev.target.getAttribute('data-a-key')] = ev.target.value; }
  });
  actBox.addEventListener('input', function(ev){
    var box = ev.target.closest('.builder-action'); if (!box) return; var i = Number(box.getAttribute('data-i'));
    var a = state.actions[i]; if (!a) return;
    if (ev.target.hasAttribute('data-a-key')) { a.params = a.params || {}; a.params[ev.target.getAttribute('data-a-key')] = ev.target.value; }
  });
  document.getElementById('add-condition').addEventListener('click', function(){
    state.conditions.push({field:(D.fields[0]&&D.fields[0].key)||'status', op:'eq', value:''}); renderConds();
  });
  document.getElementById('add-action').addEventListener('click', function(){
    var first = Object.keys(D.actions)[0]||'notify';
    state.actions.push({type:first, params:{}}); renderActs();
  });
  document.getElementById('wf-form').addEventListener('submit', function(){
    document.getElementById('conditions_json').value = JSON.stringify(state.conditions);
    document.getElementById('actions_json').value = JSON.stringify(state.actions);
  });
  renderConds(); renderActs();
})();`;

// ================= جزئیات و اجراهای یک ورک‌فلو =================
export function workflowDetailPage({ workflow, runs, csrf, canManage, sampleEntities, entityLabel }) {
  const conds = (() => { try { return JSON.parse(workflow.conditions_json || '[]'); } catch { return []; } })();
  const acts = (() => { try { return JSON.parse(workflow.actions_json || '[]'); } catch { return []; } })();
  const condText = conds.length ? conds.map(c => `${(FIELDS[workflow.entity] || []).find(f => f.key === c.field)?.label || c.field} ${OPERATORS[c.op] || c.op} «${c.value}»`).join(workflow.match_mode === 'any' ? ' یا ' : ' و ') : 'بدون شرط (همه رکوردها)';
  const runRows = runs.map(r => `<tr>
      <td>#${digits(r.id)}</td><td>${runBadge(r.status)}</td>
      <td>${r.entity_type} #${digits(r.entity_id)}</td>
      <td class="hint">${fmtDate(r.started_at)}</td><td>${digits(r.duration_ms)}ms</td>
      <td><details><summary class="hint">جزئیات</summary><pre class="runlog">${esc(jsonPretty(r.log_json))}</pre></details></td></tr>`).join('');
  return `${card(workflow.name, `
    <div class="chips">${workflow.is_active ? badge('فعال', 'badge-confirmed') : badge('غیرفعال', 'badge-default')}${badge(triggerLabel(workflow.trigger_key), 'badge-done')}${badge(workflow.match_mode === 'any' ? 'یا (OR)' : 'و (AND)')}</div>
    <p class="hint" style="margin-top:8px">${esc(workflow.description || '')}</p>
    <table style="margin-top:8px"><tbody>
      <tr><th>تریگر</th><td>${esc(triggerLabel(workflow.trigger_key))}</td></tr>
      <tr><th>شرط‌ها</th><td>${esc(condText)}</td></tr>
      <tr><th>اکشن‌ها</th><td><ol style="margin:0;padding-inline-start:18px">${acts.map(a => `<li>${esc(actionSummary(a))}</li>`).join('')}</ol></td></tr>
      <tr><th>اجرای کل</th><td>${digits(workflow.run_count)}</td></tr>
      <tr><th>آخرین اجرا</th><td>${workflow.last_run_at ? fmtDate(workflow.last_run_at) : '—'}</td></tr>
    </tbody></table>
    <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
      <a class="btn secondary small" href="/automation">بازگشت</a>
      ${canManage ? `<a class="btn small" href="/automation/${workflow.id}/edit">ویرایش</a>
      <form method="post" action="/automation/${workflow.id}/toggle">${csrfField(csrf)}<button class="btn secondary small" type="submit">${workflow.is_active ? 'غیرفعال کن' : 'فعال کن'}</button></form>
      <form method="post" action="/automation/${workflow.id}/delete" onsubmit="return confirm('این ورک‌فلو حذف شود؟ تاریخچه اجراها می‌ماند.')">${csrfField(csrf)}<button class="btn danger small" type="submit">حذف</button></form>` : ''}
    </div>`, `<a class="btn secondary small" href="/automation/runs?workflow=${workflow.id}">همه اجراها</a>`)}
  ${canManage ? card('اجرای آزمایشی (بدون تغییر داده)', `<p class="hint">یک ${esc(entityLabel)} انتخاب کنید تا شرط‌ها و اکشن‌ها شبیه‌سازی شوند (هیچ داده‌ای تغییر نمی‌کند).</p>
    <form method="post" action="/automation/${workflow.id}/test" class="toolbar" style="margin:0">${csrfField(csrf)}
      <label class="field"><span>رکورد نمونه</span><select name="entity_id" required>
        <option value="">— انتخاب —</option>${sampleEntities.map(x => `<option value="${x.id}">#${x.id} — ${esc(x.label)}</option>`).join('')}</select></label>
      <button class="btn secondary" type="submit">اجرای آزمایشی</button></form>`) : ''}
  ${card('تاریخچه اجرا', runs.length ? `<div class="tablewrap"><table><thead><tr><th>#</th><th>وضعیت</th><th>رکورد</th><th>زمان</th><th>مدت</th><th>لاگ</th></tr></thead><tbody>${runRows}</tbody></table></div>` : emptyState('هنوز اجرایی ثبت نشده است'))}`;
}

export function runsPage({ runs, workflows, filters, csrf, canManage }) {
  const rows = runs.map(r => `<tr>
    <td>#${digits(r.id)}</td>
    <td>${esc(r.wf_name || r.workflow_name || '—')}</td>
    <td>${runBadge(r.status)}</td>
    <td>${esc(r.trigger_key)}</td>
    <td>${esc(r.entity_type)} #${digits(r.entity_id)}</td>
    <td class="hint">${fmtDate(r.started_at)}</td>
    <td><details><summary class="hint">${esc((JSON.parse(r.log_json || '[]')).length)} مرحله</summary><pre class="runlog">${esc(jsonPretty(r.log_json))}</pre></details></td></tr>`).join('');
  return `<nav class="crm-tabs"><a class="crm-tab" href="/automation">⚙️ ورک‌فلوها</a><a class="crm-tab" href="/automation/queue">⏳ صف تأخیر</a><a class="crm-tab active" href="/automation/runs">📜 تاریخچه اجرا</a></nav>
  ${card('تاریخچه اجرای ورک‌فلوها', `<form method="get" class="toolbar" style="margin-top:8px">
      <label class="field"><span>ورک‌فلو</span><select name="workflow"><option value="">همه</option>${workflows.map(w => `<option value="${w.id}" ${String(filters.workflow) === String(w.id) ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}</select></label>
      <label class="field"><span>وضعیت</span><select name="status"><option value="">همه</option>
        ${['success', 'partial', 'failed', 'skipped', 'dry_run'].map(s => `<option value="${s}" ${filters.status === s ? 'selected' : ''}>${esc({ success: 'موفق', partial: 'نیمه‌موفق', failed: 'ناموفق', skipped: 'رد شد', dry_run: 'آزمایشی' }[s])}</option>`).join('')}</select></label>
      <button class="btn secondary" type="submit">فیلتر</button></form>
    ${runs.length ? `<div class="tablewrap"><table><thead><tr><th>#</th><th>ورک‌فلو</th><th>وضعیت</th><th>تریگر</th><th>رکورد</th><th>زمان</th><th>لاگ</th></tr></thead><tbody>${rows}</tbody></table></div>` : emptyState('اجرایی ثبت نشده است')}`)}`;
}

// ================= صف تأخیر و تلاش مجدد =================
export function queuePage({ items, stats, status, csrf }) {
  const rows = items.map(it => `<tr>
    <td>#${digits(it.id)}</td>
    <td>${esc(it.workflow_name || `#${it.workflow_id}`)}<div class="hint">${esc(it.entity_type)} #${digits(it.entity_id)}</div></td>
    <td>${digits(countJson(it.actions_json))} اکشن</td>
    <td>${fmtDate(it.execute_at)}</td>
    <td>${digits(it.attempts)}</td>
    <td>${it.status === 'pending' ? badge('در انتظار', 'badge-pending') : it.status === 'done' ? badge('انجام‌شده', 'badge-confirmed') : badge('ناموفق', 'badge-cancelled')}</td>
    <td class="hint" style="max-width:260px">${esc(it.last_error || '—')}</td>
    <td class="no-print">${it.status === 'pending' ? `<form method="post" action="/automation/queue/${it.id}/retry" style="display:inline">${csrfField(csrf)}<button class="btn small secondary" type="submit" title="اجرای فوری در نوبت بعدی Cron">↻ اجرا</button></form>
      <form method="post" action="/automation/queue/${it.id}/cancel" style="display:inline" onsubmit="return confirm('این آیتم لغو شود؟')">${csrfField(csrf)}<button class="btn small danger" type="submit">لغو</button></form>`
      : `<form method="post" action="/automation/queue/${it.id}/retry" style="display:inline">${csrfField(csrf)}<button class="btn small secondary" type="submit">↻ بازپخش</button></form>`}</td>
  </tr>`).join('');
  const tabs = `<nav class="crm-tabs"><a class="crm-tab" href="/automation">⚙️ ورک‌فلوها</a><a class="crm-tab active" href="/automation/queue">⏳ صف تأخیر</a><a class="crm-tab" href="/automation/runs">📜 تاریخچه اجرا</a></nav>`;
  return `${tabs}
  ${card('صف تأخیر و تلاش مجدد', `<div class="chips" style="margin:8px 0">
      ${badge(`در انتظار: ${digits(stats.pending)}`, 'badge-pending')}
      ${badge(`آماده اجرا: ${digits(stats.due)}`, 'badge-done')}
      ${badge(`انجام‌شده: ${digits(stats.done)}`, 'badge-confirmed')}
      ${badge(`ناموفق: ${digits(stats.failed)}`, 'badge-cancelled')}
    </div>
    <form method="get" class="toolbar">
      <label class="field"><span>وضعیت</span><select name="status">
        <option value="pending" ${status === 'pending' ? 'selected' : ''}>در انتظار</option>
        <option value="failed" ${status === 'failed' ? 'selected' : ''}>ناموفق</option>
        <option value="done" ${status === 'done' ? 'selected' : ''}>انجام‌شده</option>
      </select></label>
      <button class="btn secondary" type="submit">نمایش</button>
    </form>
    <p class="hint">آیتم‌های این صف با Cron (<code>npm run cron</code> یا <code>CRON_INTERNAL=1</code>) اجرا می‌شوند؛ دکمه «↻ اجرا» زمان اجرا را به «اکنون» می‌آورد و دکمه «بازپخش» آیتم‌های ناموفق/انجام‌شده را دوباره در انتظار می‌گذارد.</p>
    ${items.length ? `<div class="tablewrap"><table><thead><tr><th>#</th><th>ورک‌فلو / رکورد</th><th>اقدام</th><th>زمان اجرا</th><th>تلاش</th><th>وضعیت</th><th>آخرین خطا</th><th class="no-print">عملیات</th></tr></thead><tbody>${rows}</tbody></table></div>` : emptyState('آیتمی با این وضعیت نیست')}`)}`;
}

// ================= ویزارد نصب =================
export function installWizardPage({ step, data = {}, checks = [], error = '', csrf, appName = '', finished = false, summary = null, installResult = null }) {
  const total = STEPS.length;
  const idx = Math.max(1, Math.min(total, Number(step) || 1));
  const current = STEPS[idx - 1];
  const pct = Math.round(((idx - 1) / total) * 100);
  const stepper = STEPS.map((s, i) => {
    const n = i + 1;
    const cls = n < idx ? 'done' : n === idx ? 'active' : '';
    return `<li class="wstep ${cls}"><span class="wnum">${n < idx ? '✓' : digits(n)}</span><span>${esc(s.title)}</span></li>`;
  }).join('');
  const b = data.business || {}, a = data.admin || {}, c = data.crm || {}, d = data.data || {};
  const bodyFor = () => {
    switch (current.key) {
      case 'requirements':
        return `<ul class="checklist">${checks.map(ch => `<li class="${ch.ok ? 'ok' : ch.level === 'warn' ? 'warn' : 'bad'}">
            <span>${ch.ok ? '✔' : ch.level === 'warn' ? '!' : '✖'}</span>
            <div><strong>${esc(ch.name)}</strong><div class="hint">${esc(ch.detail)}</div></div></li>`).join('')}</ul>
          ${checks.some(ch => !ch.ok && ch.level === 'block') ? `<div class="err">برای ادامه باید موارد مسدودکننده برطرف شوند.</div>` : ''}`;
      case 'business':
        return `<div class="wgrid">
          <label><span>نام کسب‌وکار / کلینیک *</span><input name="clinic_name" required maxlength="120" value="${esc(b.clinic_name || '')}" placeholder="کلینیک دامپزشکی مهر"></label>
          <label><span>نوع کسب‌وکار</span><select name="business_type">${Object.entries(BUSINESS_TYPES).map(([k, v]) => `<option value="${k}" ${(b.business_type || 'clinic') === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
          <label><span>نام سامانه (وایت‌لیبل)</span><input name="app_name" maxlength="120" value="${esc(b.app_name || 'سامانه مدیریت ارتباط با مشتری')}"></label>
          <label><span>واحد پول</span><select name="crm_currency">${Object.entries(C.CURRENCIES).map(([k, v]) => `<option value="${k}" ${(b.crm_currency || 'IRT') === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select></label>
          <label><span>تلفن</span><input name="clinic_phone" dir="ltr" maxlength="30" value="${esc(b.clinic_phone || '')}"></label>
          <label><span>نمایش ارقام</span><select name="digits_mode"><option value="fa" ${(b.digits_mode || 'fa') === 'fa' ? 'selected' : ''}>فارسی (۱۲۳)</option><option value="en" ${b.digits_mode === 'en' ? 'selected' : ''}>انگلیسی (123)</option></select></label>
          <label class="wide"><span>آدرس</span><input name="clinic_address" maxlength="300" value="${esc(b.clinic_address || '')}"></label>
          <label><span>رنگ اصلی برند</span><input name="primary_color" value="${esc(b.primary_color || '#0f766e')}" placeholder="#0f766e"></label>
        </div>`;
      case 'admin':
        return `<div class="wgrid">
          <label><span>نام مدیر *</span><input name="admin_name" required maxlength="100" value="${esc(a.admin_name || '')}" placeholder="مدیر سامانه"></label>
          <label><span>ایمیل مدیر *</span><input name="admin_email" type="email" dir="ltr" required value="${esc(a.admin_email || '')}" placeholder="admin@example.com"></label>
          <label><span>رمز عبور (حداقل ۸ حرف) *</span><input name="admin_password" type="password" required minlength="8" autocomplete="new-password"></label>
          <label><span>تکرار رمز عبور *</span><input name="admin_password2" type="password" required minlength="8" autocomplete="new-password"></label>
        </div>
        <p class="hint">این حساب مدیر کل سامانه است و دسترسی کامل به CRM، اتوماسیون، تنظیمات و بکاپ دارد.</p>`;
      case 'crm':
        return `<div class="wgrid">
          <label><span>نام قیف فروش پیش‌فرض</span><input name="pipeline_name" maxlength="80" value="${esc(c.pipeline_name || 'قیف فروش اصلی')}"></label>
          <label class="checkline"><input type="checkbox" name="with_default_stages" value="1" ${c.with_default_stages !== 0 ? 'checked' : ''}><span>مراحل پیش‌فرض قیف ساخته شود (تماس اولیه، نیازسنجی، پیشنهاد، مذاکره، برنده، از دست‌رفته)</span></label>
        </div>
        <h3 style="margin:16px 0 6px;font-size:15px">ورک‌فلوهای آماده</h3>
        <p class="hint">هر کدام بعداً در بخش اتوماسیون قابل ویرایش است.</p>
        <div class="tplgrid">${TEMPLATES.map(t => {
          const checked = (c.workflows || []).includes(t.key) || (!c.workflows && ['lead_welcome', 'high_value_deal', 'deal_won_celebrate'].includes(t.key));
          return `<label class="tplcard"><input type="checkbox" name="workflows" value="${esc(t.key)}" ${checked ? 'checked' : ''}>
            <div><strong>${esc(t.name)}</strong><div class="hint">${esc(t.description)}</div>
            <div class="hint">${digits(t.actions.length)} اکشن</div></div></label>`;
        }).join('')}</div>`;
      case 'data':
        return `<div class="wgrid">
          <label class="checkline"><input type="radio" name="seed_mode" value="none" ${d.seed_mode === 'none' ? 'checked' : ''}><span><strong>شروع خالی</strong> — فقط ساختار و تنظیمات</span></label>
          <label class="checkline"><input type="radio" name="seed_mode" value="crm" ${!d.seed_mode || d.seed_mode === 'crm' ? 'checked' : ''}><span><strong>داده نمونه CRM</strong> — چند شرکت، مخاطب، سرنخ، معامله و وظیفه برای آزمایش</span></label>
          <label class="checkline"><input type="radio" name="seed_mode" value="full" ${d.seed_mode === 'full' ? 'checked' : ''}><span><strong>داده کامل نمونه</strong> — داده CRM به‌همراه کلینیک نمونه (پزشک، مشتری، حیوان، نوبت)</span></label>
          <label class="checkline"><input type="checkbox" name="install_demo_users" value="1" ${d.install_demo_users ? 'checked' : ''}><span>حساب‌های نمونه ورود هم ساخته شوند (admin@clinic.local / doctor@clinic.local / customer@clinic.local)</span></label>
        </div>
        <p class="hint">همه داده‌های نمونه بعداً از پنل مدیریت قابل حذف/ویرایش هستند.</p>`;
      case 'review': {
        const s = summary || summarize(data);
        const missing = [];
        if (!b.clinic_name) missing.push('اطلاعات کسب‌وکار');
        if (!a.admin_email) missing.push('حساب مدیر');
        return `${missing.length ? `<div class="err">تکمیل نشده: ${esc(missing.join('، '))}</div>` : ''}
          <table class="wreview"><tbody>
            <tr><th>کسب‌وکار</th><td>${esc(s.business)}</td></tr>
            <tr><th>نوع</th><td>${esc(s.businessType)}</td></tr>
            <tr><th>نام سامانه</th><td>${esc(s.appName)}</td></tr>
            <tr><th>واحد پول</th><td>${esc(s.currency)}</td></tr>
            <tr><th>مدیر</th><td>${esc(s.admin)}</td></tr>
            <tr><th>قیف</th><td>${esc(s.pipeline)}</td></tr>
            <tr><th>ورک‌فلوها</th><td>${s.templates.length ? esc(s.templates.join('، ')) : '—'}</td></tr>
            <tr><th>داده اولیه</th><td>${esc(s.seedMode)}${s.demoUsers === 'بله' ? ' + حساب‌های نمونه' : ''}</td></tr>
          </tbody></table>
          <p class="hint">با تأیید، پایگاه‌داده ساخته و نصب قفل می‌شود. پس از نصب، مسیر <code>/install</code> غیرفعال خواهد بود.</p>`;
      }
      default: return '';
    }
  };
  const isLast = idx === total;
  return `<!DOCTYPE html><html lang="fa" dir="rtl"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>نصب ${esc(appName || 'سامانه')} — ${esc(current.title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;600;800&display=swap" rel="stylesheet">
<style>
*{box-sizing:border-box}body{margin:0;font-family:'Vazirmatn',Tahoma,sans-serif;background:#f1f5f4;color:#1f2937;min-height:100vh}
.wrap{max-width:860px;margin:0 auto;padding:24px 16px 48px}
.head{display:flex;align-items:center;gap:12px;margin-bottom:16px}
.logo{font-size:34px}.head h1{font-size:19px;margin:0}.head p{margin:2px 0 0;color:#6b7280;font-size:13px}
.progress{height:8px;background:#e2e8e6;border-radius:99px;overflow:hidden;margin:10px 0 18px}
.progress>i{display:block;height:100%;background:#0f766e;border-radius:99px;transition:width .3s}
.steps{list-style:none;display:flex;gap:6px;padding:0;margin:0 0 16px;flex-wrap:wrap}
.wstep{display:flex;align-items:center;gap:6px;font-size:12px;color:#6b7280;background:#fff;border:1px solid #e5e7eb;border-radius:99px;padding:5px 10px}
.wstep .wnum{display:inline-flex;width:18px;height:18px;border-radius:50%;background:#eef2f2;align-items:center;justify-content:center;font-weight:700;font-size:11px}
.wstep.active{border-color:#0f766e;color:#0f766e;font-weight:700}.wstep.active .wnum{background:#0f766e;color:#fff}
.wstep.done{color:#166534;border-color:#bbf7d0;background:#f0fdf4}.wstep.done .wnum{background:#16a34a;color:#fff}
.card{background:#fff;border:1px solid #e5e7eb;border-radius:16px;padding:22px;box-shadow:0 4px 18px rgba(0,0,0,.05)}
.card h2{margin:0 0 4px;font-size:17px}.card .desc{color:#6b7280;font-size:13px;margin:0 0 16px}
.wgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:0 16px}
.wgrid .wide{grid-column:1/-1}
label>span{display:block;font-size:13px;font-weight:600;margin-bottom:4px}
input,select{width:100%;padding:10px;border:1px solid #e5e7eb;border-radius:10px;font-family:inherit;font-size:14px;background:#fff}
input:focus,select:focus{outline:2px solid #0f766e;outline-offset:1px}
label{margin-bottom:12px;display:block}
.checkline{display:flex;gap:8px;align-items:flex-start;border:1px solid #e5e7eb;border-radius:10px;padding:10px}
.checkline input{width:auto;margin-top:3px}.checkline span{font-weight:400;font-size:13px}
.checklist{list-style:none;padding:0;margin:0}
.checklist li{display:flex;gap:10px;padding:9px 0;border-bottom:1px dashed #e5e7eb;font-size:13px}
.checklist li>span{width:22px;height:22px;display:inline-flex;align-items:center;justify-content:center;border-radius:50%;background:#f3f4f6;flex:none;font-weight:700}
.checklist li.ok>span{background:#dcfce7;color:#166534}.checklist li.warn>span{background:#fef3c7;color:#92400e}.checklist li.bad>span{background:#fee2e2;color:#991b1b}
.tplgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:10px}
.tplcard{display:flex;gap:8px;border:1px solid #e5e7eb;border-radius:12px;padding:10px;margin:0;cursor:pointer}
.tplcard input{width:auto;margin-top:4px}.tplcard strong{font-size:13px}
.wreview{width:100%;border-collapse:collapse;font-size:14px}.wreview th,.wreview td{padding:8px 10px;border-bottom:1px solid #eef2f2;text-align:right}
.wreview th{width:140px;color:#6b7280;font-weight:600}
.err{background:#fee2e2;color:#7f1d1d;padding:10px 12px;border-radius:10px;margin-bottom:12px;font-size:13px}
.okbox{background:#f0fdf4;border:1px solid #bbf7d0;color:#14532d;padding:10px 12px;border-radius:10px;font-size:13px;margin-bottom:12px}
.actions{display:flex;justify-content:space-between;gap:8px;margin-top:18px}
.btn{display:inline-flex;align-items:center;gap:6px;background:#0f766e;color:#fff;border:0;border-radius:10px;padding:10px 18px;cursor:pointer;font-family:inherit;font-size:14px;text-decoration:none}
.btn:hover{filter:brightness(1.07)}.btn.secondary{background:#eef2f2;color:#1f2937;border:1px solid #e5e7eb}
.btn[disabled]{opacity:.5;cursor:not-allowed}.hint{color:#6b7280;font-size:12px}
code{background:#f3f4f6;padding:1px 4px;border-radius:4px;font-size:12px}
@media(max-width:600px){.card{padding:16px}.steps{display:none}}
</style></head>
<body><main class="wrap">
  <div class="head"><div class="logo" aria-hidden="true">🧭</div><div><h1>نصب آسان ${esc(appName || 'سامانه')}</h1><p>ویزارد گام‌به‌گام؛ پیش از نصب محیط بررسی می‌شود و پس از پایان، نصب‌کننده قفل می‌شود.</p></div></div>
  <div class="progress" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
  <ol class="steps">${stepper}</ol>
  <section class="card">
    <h2>${esc(current.icon)} ${digits(idx)}. ${esc(current.title)}</h2>
    <p class="desc">${esc(current.hint)}</p>
    ${error ? `<div class="err" role="alert">${esc(error)}</div>` : ''}
    ${finished && installResult ? `<div class="okbox">نصب با موفقیت انجام شد. مدیر: ${esc(installResult.adminEmail || '')} — ورک‌فلوهای ساخته‌شده: ${digits(installResult.workflows || 0)} — داده نمونه: ${esc(installResult.seed || 'بدون داده')}</div>` : ''}
    <form method="post" action="/install">
      <input type="hidden" name="_csrf" value="${esc(csrf)}">
      <input type="hidden" name="wizard" value="1">
      <input type="hidden" name="step" value="${idx}">
      ${bodyFor()}
      <div class="actions">
        ${idx > 1 ? `<a class="btn secondary" href="/install?step=${idx - 1}&back=1">مرحله قبل</a>` : '<span></span>'}
        ${isLast
          ? `<button class="btn" type="submit" ${checks.some(ch => !ch.ok && ch.level === 'block') ? 'disabled' : ''}>🚀 نصب نهایی</button>`
          : `<button class="btn" type="submit" ${current.key === 'requirements' && checks.some(ch => !ch.ok && ch.level === 'block') ? 'disabled' : ''}>ادامه ←</button>`}
      </div>
    </form>
  </section>
  <p class="hint" style="text-align:center;margin-top:14px">داده‌های این مرحله فقط روی همین سرور ذخیره می‌شود.</p>
</main></body></html>`;
}
