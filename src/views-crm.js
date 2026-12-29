// نماهای لایه CRM، اتوماسیون و ویزارد نصب — RTL و فارسی، بدون وابستگی خارجی.
import { esc } from './util.js';
import { csrfField, emptyState, field, input, textarea, select, chartBars, runBadge } from './ui.js';
import { fmtJalali, digits, jalaliInputValue } from './time.js';
import * as C from './crm.js';
import { ACTION_CATALOG, FIELDS, OPERATORS, TRIGGERS, SETTABLE_FIELDS, TEMPLATES } from './automation.js';

const fmtDate = (iso) => (iso ? fmtJalali(iso, { withTime: true }) : '—');
const fmtDay = (iso) => (iso ? fmtJalali(iso) : '—');
const money = (v, cur) => C.formatMoney(v, cur);
const badge = (text, cls = 'badge-default') => `<span class="badge ${cls}">${esc(text)}</span>`;
const contactBadge = (s) => badge(C.CONTACT_STATUS[s] || s, s === 'active' ? 'badge-confirmed' : s === 'new' ? 'badge-pending' : 'badge-default');
const leadBadge = (s) => badge(C.LEAD_STATUS[s] || s, s === 'qualified' ? 'badge-confirmed' : s === 'converted' ? 'badge-done' : s === 'disqualified' ? 'badge-cancelled' : s === 'new' ? 'badge-pending' : 'badge-default');
const dealBadge = (s) => badge(C.DEAL_STATUS[s] || s, s === 'won' ? 'badge-confirmed' : s === 'lost' ? 'badge-cancelled' : 'badge-default');
const taskBadge = (t) => badge(C.TASK_STATUS[t.status] || t.status, t.status === 'done' ? 'badge-done' : t.is_overdue ? 'badge-cancelled' : 'badge-pending');
const kindLabel = (k) => C.ACTIVITY_KIND[k] || k;

function userOptions(users, selected = '') {
  return users.map(u => ({ value: u.id, label: `${u.name} (${u.role})` }));
}
function companyOptions(companies, selected = '') {
  return [{ value: '', label: '— بدون شرکت —' }, ...companies.map(c => ({ value: c.id, label: c.name }))];
}
function contactOptions(contacts) {
  return [{ value: '', label: '— بدون مخاطب —' }, ...contacts.map(c => ({ value: c.id, label: `${c.name}${c.company_name ? ' — ' + c.company_name : ''}` }))];
}

export function crmTabs(active = '') {
  const items = [
    ['/crm', 'داشبورد', '📊'], ['/crm/contacts', 'مخاطبین', '👤'], ['/crm/companies', 'شرکت‌ها', '🏢'],
    ['/crm/leads', 'سرنخ‌ها', '🌱'], ['/crm/deals', 'معاملات', '💼'], ['/crm/tasks', 'وظایف', '✅'], ['/crm/pipelines', 'قیف فروش', '🧭'],
  ];
  return `<nav class="crm-tabs" aria-label="بخش‌های CRM">${items.map(([href, label, icon]) =>
    `<a class="crm-tab ${active === href ? 'active' : ''}" href="${href}">${icon} ${esc(label)}</a>`).join('')}</nav>`;
}

function card(title, body, extra = '') {
  return `<section class="card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><h2 class="section" style="margin:0">${esc(title)}</h2>${extra}</div>${body}</section>`;
}

function modal({ id, title, body, action, csrf, submit = 'ذخیره' }) {
  return `<div class="modal-overlay" id="${esc(id)}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="modal"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
      <h2 class="section" style="margin:0">${esc(title)}</h2>
      <button type="button" class="btn secondary small" data-close-modal="1">بستن</button></div>
      <form method="post" action="${esc(action)}">${csrfField(csrf)}${body}
      <div style="display:flex;gap:8px;margin-top:10px"><button class="btn" type="submit">${esc(submit)}</button>
      <button class="btn secondary" type="button" data-close-modal="1">انصراف</button></div></form></div></div>`;
}

// ================= داشبورد CRM =================
export function crmDashboard({ stats, funnel, pipeline, tasks, activities, workflows, runs, currency, csrf }) {
  const kpi = (num, label, hint = '') => `<div class="stat"><div class="num">${num}</div><div class="lbl">${esc(label)}</div>${hint ? `<div class="hint">${esc(hint)}</div>` : ''}</div>`;
  const funnelRows = funnel.map((s) => {
    const maxValue = Math.max(1, ...funnel.map(x => Number(x.v) || 0));
    const value = Number(s.v) || 0;
    const pct = value ? Math.max(4, Math.round((value / maxValue) * 100)) : 0;
    return `<div style="margin-bottom:10px">
      <div style="display:flex;justify-content:space-between;font-size:13px"><span>${esc(s.name)} ${s.kind === 'won' ? badge('برنده', 'badge-confirmed') : s.kind === 'lost' ? badge('از دست‌رفته', 'badge-cancelled') : ''}</span>
      <span class="hint">${digits(s.c)} معامله • ${money(s.v, currency)}</span></div>
      <div class="kpi-bar"><div class="kpi-fill" style="width:${pct}%;background:${esc(s.color || '#0f766e')}"></div></div></div>`;
  }).join('');
  const taskRows = tasks.length ? `<div class="tablewrap"><table><thead><tr><th>وظیفه</th><th>مهلت</th><th>اولویت</th><th>مسئول</th></tr></thead><tbody>
    ${tasks.map(t => `<tr><td>${esc(t.title)}${t.is_overdue ? ' ' + badge('عقب‌افتاده', 'badge-cancelled') : ''}</td><td>${fmtDate(t.due_at)}</td><td>${esc(C.TASK_PRIORITY[t.priority])}</td><td>${esc(t.assignee_name || '—')}</td></tr>`).join('')}
    </tbody></table></div>` : emptyState('وظیفه بازی نیست', 'از بخش وظایف، پیگیری جدید بسازید.');
  const actRows = activities.length ? `<div class="timeline">${activities.map(a => `<div class="timeline-item">
      <div><strong>${esc(a.actor_name || 'سیستم')}</strong> <span class="hint">${fmtDate(a.created_at)}</span> ${badge(kindLabel(a.kind))}</div>
      <div style="font-size:13px">${esc(a.body)}</div>
      <div class="hint">${esc(a.entity_type)} #${digits(a.entity_id)}</div></div>`).join('')}</div>` : emptyState('فعالیتی ثبت نشده است');
  const runRows = runs.length ? `<table><thead><tr><th>ورک‌فلو</th><th>وضعیت</th><th>زمان</th></tr></thead><tbody>
    ${runs.slice(0, 8).map(r => `<tr><td>${esc(r.wf_name || r.workflow_name)}</td><td>${runBadge(r.status)}</td><td class="hint">${fmtDate(r.started_at)}</td></tr>`).join('')}
    </tbody></table>` : emptyState('ورک‌فلویی اجرا نشده است');
  return `${crmTabs('/crm')}
  <div class="grid grid-4">
    ${kpi(digits(stats.openDeals), 'معامله باز', money(stats.openValue, currency))}
    ${kpi(digits(stats.wonDeals), 'معامله برنده', money(stats.wonValue, currency))}
    ${kpi(digits(stats.winRate) + '٪', 'نرخ برد', `${digits(stats.lostDeals)} معامله از دست‌رفته`)}
    ${kpi(digits(stats.contacts), 'مخاطب فعال', `${digits(stats.companies)} شرکت`)}
    ${kpi(digits(stats.newLeads), 'سرنخ در جریان', 'جدید و تماس‌گرفته‌شده')}
    ${kpi(digits(stats.openTasks), 'وظیفه باز', `${digits(stats.dueTasks)} عقب‌افتاده`)}
  </div>
  <div class="grid grid-2" style="margin-top:14px">
    <div>${card(pipeline?.name ? `قیف فروش: ${pipeline.name}` : 'قیف فروش', funnelRows || emptyState('مرحله‌ای تعریف نشده'))}</div>
    <div>${card('وظایف نزدیک', taskRows, `<a class="btn secondary small" href="/crm/tasks">همه وظایف</a>`)}</div>
  </div>
  <div class="grid grid-2">
    <div>${card('آخرین فعالیت‌ها', actRows)}</div>
    <div>${card('اجرای اخیر ورک‌فلوها', runRows, `<a class="btn secondary small" href="/automation">اتوماسیون</a>`)}</div>
  </div>`;
}

// ================= مخاطبین =================
export function contactsPage({ contacts, q, status, companies, users, csrf, canManage, unlinkedCustomers = 0 }) {
  const rows = contacts.map(c => `<tr>
    <td><a href="/crm/contacts/${c.id}"><strong>${esc(c.name)}</strong></a><div class="hint">${esc(c.job_title || '')}</div></td>
    <td>${esc(c.company_name || '—')}</td>
    <td dir="ltr" style="text-align:right">${esc(c.email || '—')}<div class="hint" dir="ltr">${esc(c.phone || '')}</div></td>
    <td>${contactBadge(c.status)}</td>
    <td>${digits(c.score)}</td>
    <td>${digits(c.open_deals)}</td>
    <td>${esc(c.owner_name || '—')}</td>
  </tr>`).join('');
  const body = contacts.length ? `<div class="tablewrap"><table><thead><tr><th>نام</th><th>شرکت</th><th>تماس</th><th>وضعیت</th><th>امتیاز</th><th>معامله باز</th><th>مسئول</th></tr></thead>
    <tbody>${rows}</tbody></table></div>` : emptyState('مخاطبی یافت نشد', 'با دکمه «مخاطب جدید» شروع کنید.');
  return `${crmTabs('/crm/contacts')}
  ${card('مخاطبین', `<form method="get" action="/crm/contacts" class="toolbar" style="margin-top:10px">
      <label class="field"><span>جستجو</span><input name="q" value="${esc(q)}" placeholder="نام، ایمیل یا تلفن"></label>
      <label class="field"><span>وضعیت</span><select name="status"><option value="">همه</option>${Object.entries(C.CONTACT_STATUS).map(([k, v]) => `<option value="${k}" ${status === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
      <button class="btn secondary" type="submit">فیلتر</button>
      ${canManage ? `<button type="button" class="btn" data-open-modal="new-contact">+ مخاطب جدید</button>` : ''}
      <a class="btn secondary" href="/crm/contacts/export.csv?q=${encodeURIComponent(q)}&status=${encodeURIComponent(status)}">⬇ CSV</a>
    </form>
    ${canManage && unlinkedCustomers ? `<form method="post" action="/crm/import-customers" style="margin:0 0 10px" onsubmit="return confirm('${digits(unlinkedCustomers)} مشتری کلینیک هنوز مخاطب CRM ندارند. همه اضافه/پیوند شوند؟')">
      ${csrfField(csrf)}<button class="btn secondary" type="submit">⬇️ وارد کردن مشتریان کلینیک (${digits(unlinkedCustomers)})</button>
      <span class="hint" style="margin-inline-start:8px">مخاطب با همان ایمیل به‌جای ساخت تکراری، پیوند می‌شود.</span></form>` : ''}
    ${body}`)}
  ${canManage ? modal({
    id: 'new-contact', title: 'مخاطب جدید', action: '/crm/contacts/new', csrf, body: `
      <div class="formgrid">
        ${field('نام و نام خانوادگی *', input('name', '', 'required maxlength="120"'))}
        ${field('شرکت', select('company_id', companyOptions(companies)))}
        ${field('ایمیل', input('email', '', 'type="email" dir="ltr"'))}
        ${field('تلفن', input('phone', '', 'dir="ltr"'))}
        ${field('عنوان شغلی', input('job_title', ''))}
        ${field('منبع آشنایی', select('source', Object.entries(C.SOURCES).map(([k, v]) => ({ value: k, label: v })), 'manual'))}
        ${field('وضعیت', select('status', Object.entries(C.CONTACT_STATUS).map(([k, v]) => ({ value: k, label: v })), 'active'))}
        ${field('امتیاز (۰-۱۰۰)', input('score', '0', 'type="number" min="0" max="100"'))}
        ${field('مسئول', select('owner_id', [{ value: '', label: '— بدون مسئول —' }, ...userOptions(users)]))}
      </div>
      ${field('یادداشت', textarea('notes', '', 'rows="2"'))}`,
  }) : ''}`;
}

export function contactDetailPage({ contact, deals, tasks, activities, tags, companies, users, csrf, canManage }) {
  const dealRows = deals.length ? `<table><thead><tr><th>معامله</th><th>مرحله</th><th>مبلغ</th><th>وضعیت</th></tr></thead><tbody>
    ${deals.map(d => `<tr><td><a href="/crm/deals/${d.id}">${esc(d.title)}</a></td><td>${esc(d.stage_name || '—')}</td><td>${money(d.amount, d.currency)}</td><td>${dealBadge(d.status)}</td></tr>`).join('')}
    </tbody></table>` : emptyState('معامله‌ای ثبت نشده است');
  const taskRows = tasks.length ? `<table><tbody>${tasks.map(t => `<tr><td>${esc(t.title)}${t.is_overdue ? ' ' + badge('عقب‌افتاده', 'badge-cancelled') : ''}</td><td class="hint">${fmtDate(t.due_at)}</td>
    <td>${t.status === 'open' ? `<form method="post" action="/crm/tasks/${t.id}/complete">${csrfField(csrf)}<button class="btn small secondary" type="submit">انجام شد</button></form>` : taskBadge(t)}</td></tr>`).join('')}</tbody></table>` : emptyState('وظیفه‌ای ندارد');
  const actRows = activities.length ? `<div class="timeline">${activities.map(a => `<div class="timeline-item"><div><strong>${esc(a.actor_name || 'سیستم')}</strong> <span class="hint">${fmtDate(a.created_at)}</span> ${badge(kindLabel(a.kind))}</div><div style="font-size:13px">${esc(a.body)}</div></div>`).join('')}</div>` : emptyState('فعالیتی ثبت نشده');
  return `${crmTabs('/crm/contacts')}
  <div class="grid grid-2">
    <div>${card(contact.name, `
      <div class="chips">${contactBadge(contact.status)}${tags.map(t => badge(t.name, 'badge-done')).join('')}</div>
      <table style="margin-top:10px"><tbody>
        <tr><th>شرکت</th><td>${contact.company_name ? esc(contact.company_name) : '—'}</td></tr>
        <tr><th>عنوان شغلی</th><td>${esc(contact.job_title || '—')}</td></tr>
        <tr><th>ایمیل</th><td dir="ltr" style="text-align:right">${esc(contact.email || '—')}</td></tr>
        <tr><th>تلفن</th><td dir="ltr" style="text-align:right">${esc(contact.phone || '—')}</td></tr>
        <tr><th>منبع</th><td>${esc(C.SOURCES[contact.source] || contact.source)}</td></tr>
        <tr><th>امتیاز</th><td>${digits(contact.score)}</td></tr>
        <tr><th>مسئول</th><td>${esc(contact.owner_name || '—')}</td></tr>
        <tr><th>ساخته‌شده</th><td>${fmtDate(contact.created_at)}</td></tr>
        <tr><th>یادداشت</th><td>${esc(contact.notes || '—')}</td></tr>
      </tbody></table>
      <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
        <a class="btn secondary small" href="/crm/deals/new?contact_id=${contact.id}">+ معامله برای این مخاطب</a>
        <a class="btn secondary small" href="/crm/leads?q=${encodeURIComponent(contact.email || contact.name)}">سرنخ مرتبط</a>
        ${canManage ? `<form method="post" action="/crm/contacts/${contact.id}/delete" onsubmit="return confirm('این مخاطب حذف نرم شود؟')">${csrfField(csrf)}<button class="btn danger small" type="submit">حذف مخاطب</button></form>` : ''}
      </div>`, `<a class="btn secondary small" href="/crm/contacts">بازگشت</a>`)}</div>
    <div>${card('وظایف باز', taskRows)}
      ${card('برچسب‌ها', `<div class="chips">${tags.length ? tags.map(t => badge(t.name, 'badge-done')).join('') : '<span class="hint">برچسبی ندارد</span>'}</div>
        ${canManage ? `<form method="post" action="/crm/contacts/${contact.id}/tag" style="display:flex;gap:6px;margin-top:10px">${csrfField(csrf)}
          <input name="tag" placeholder="نام برچسب" maxlength="40" required><button class="btn small" type="submit">افزودن</button></form>` : ''}`)}</div>
  </div>
  ${card('معاملات', dealRows)}
  ${card('تایم‌لاین', actRows)}
  ${canManage ? card('ثبت یادداشت', `<form method="post" action="/crm/contacts/${contact.id}/note">${csrfField(csrf)}
      <div class="formgrid">${field('نوع', select('kind', Object.entries(C.ACTIVITY_KIND).filter(([k]) => k !== 'system').map(([k, v]) => ({ value: k, label: v })), 'note'))}</div>
      ${field('متن', textarea('body', '', 'rows="2" required'))}<button class="btn" type="submit">ثبت در تایم‌لاین</button></form>`) : ''}`;
}

// ================= شرکت‌ها =================
export function companiesPage({ companies, q, users, csrf, canManage }) {
  const rows = companies.map(c => `<tr>
    <td><a href="/crm/companies/${c.id}"><strong>${esc(c.name)}</strong></a><div class="hint">${esc(c.domain || '')}</div></td>
    <td>${esc(c.industry || '—')}</td><td>${esc(c.phone || '—')}</td>
    <td>${digits(c.contacts_count)}</td><td>${digits(c.open_deals)}</td><td>${money(c.open_value, 'IRT')}</td><td>${esc(c.owner_name || '—')}</td></tr>`).join('');
  return `${crmTabs('/crm/companies')}
  ${card('شرکت‌ها و کسب‌وکارها', `<form method="get" class="toolbar"><label class="field"><span>جستجو</span><input name="q" value="${esc(q)}"></label>
      <button class="btn secondary" type="submit">جستجو</button>
      ${canManage ? `<button type="button" class="btn" data-open-modal="new-company">+ شرکت جدید</button>` : ''}</form>
    ${companies.length ? `<div class="tablewrap"><table><thead><tr><th>نام</th><th>صنعت</th><th>تلفن</th><th>مخاطب</th><th>معامله باز</th><th>ارزش باز</th><th>مسئول</th></tr></thead><tbody>${rows}</tbody></table></div>` : emptyState('شرکتی ثبت نشده است')}`)}
  ${canManage ? modal({ id: 'new-company', title: 'شرکت جدید', action: '/crm/companies/new', csrf, body: `<div class="formgrid">
      ${field('نام شرکت *', input('name', '', 'required maxlength="150"'))}
      ${field('دامنه/وب‌سایت', input('domain', '', 'dir="ltr"'))}
      ${field('صنعت', input('industry', ''))}
      ${field('تلفن', input('phone', '', 'dir="ltr"'))}
      ${field('مسئول', select('owner_id', [{ value: '', label: '— بدون مسئول —' }, ...userOptions(users)]))}
    </div>${field('آدرس', input('address', ''))}${field('یادداشت', textarea('notes', '', 'rows="2"'))}` }) : ''}`;
}

export function companyDetailPage({ company, contacts, deals, csrf, canManage }) {
  const contactRows = contacts.length ? `<table><thead><tr><th>نام</th><th>عنوان</th><th>ایمیل</th><th>وضعیت</th></tr></thead><tbody>
    ${contacts.map(c => `<tr><td><a href="/crm/contacts/${c.id}">${esc(c.name)}</a></td><td>${esc(c.job_title || '—')}</td><td dir="ltr" style="text-align:right">${esc(c.email || '—')}</td><td>${contactBadge(c.status)}</td></tr>`).join('')}</tbody></table>` : emptyState('مخاطبی ندارد');
  const dealRows = deals.length ? `<table><thead><tr><th>معامله</th><th>مرحله</th><th>مبلغ</th><th>وضعیت</th></tr></thead><tbody>
    ${deals.map(d => `<tr><td><a href="/crm/deals/${d.id}">${esc(d.title)}</a></td><td>${esc(d.stage_name || '—')}</td><td>${money(d.amount, d.currency)}</td><td>${dealBadge(d.status)}</td></tr>`).join('')}</tbody></table>` : emptyState('معامله‌ای ندارد');
  return `${crmTabs('/crm/companies')}
  ${card(company.name, `<table><tbody>
      <tr><th>دامنه</th><td dir="ltr" style="text-align:right">${esc(company.domain || '—')}</td></tr>
      <tr><th>صنعت</th><td>${esc(company.industry || '—')}</td></tr>
      <tr><th>تلفن</th><td dir="ltr" style="text-align:right">${esc(company.phone || '—')}</td></tr>
      <tr><th>آدرس</th><td>${esc(company.address || '—')}</td></tr>
      <tr><th>مسئول</th><td>${esc(company.owner_name || '—')}</td></tr>
      <tr><th>یادداشت</th><td>${esc(company.notes || '—')}</td></tr></tbody></table>
      <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap"><a class="btn secondary small" href="/crm/companies">بازگشت</a>
      <a class="btn small" href="/crm/contacts?company=${company.id}">مشاهده در مخاطبین</a>
      ${canManage ? `<form method="post" action="/crm/companies/${company.id}/delete" onsubmit="return confirm('این شرکت حذف نرم شود؟')">${csrfField(csrf)}<button class="btn danger small" type="submit">حذف شرکت</button></form>` : ''}</div>`)}
  ${card('مخاطبین این شرکت', contactRows)}
  ${card('معاملات', dealRows)}`;
}

// ================= سرنخ‌ها =================
export function leadsPage({ leads, q, status, users, csrf, canManage, pipeline }) {
  const rows = leads.map(l => `<tr>
    <td><strong>${esc(l.name)}</strong><div class="hint">${esc(l.company_name || '')}</div></td>
    <td dir="ltr" style="text-align:right">${esc(l.email || '—')}<div class="hint" dir="ltr">${esc(l.phone || '')}</div></td>
    <td>${esc(C.SOURCES[l.source] || l.source)}</td>
    <td>${leadBadge(l.status)}</td><td>${digits(l.score)}</td><td>${esc(l.owner_name || '—')}</td>
    <td class="no-print">
      ${canManage && l.status !== 'converted' ? `<div style="display:flex;gap:6px;flex-wrap:wrap">
        <form method="post" action="/crm/leads/${l.id}/status" style="display:flex;gap:4px">${csrfField(csrf)}
          <select name="status" style="width:auto">${Object.entries(C.LEAD_STATUS).filter(([k]) => k !== 'converted').map(([k, v]) => `<option value="${k}" ${l.status === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>
          <button class="btn small secondary" type="submit">تغییر</button></form>
        <form method="post" action="/crm/leads/${l.id}/convert">${csrfField(csrf)}<button class="btn small" type="submit" onclick="return confirm('این سرنخ به مخاطب و معامله تبدیل شود؟')">تبدیل</button></form>
      </div>` : (l.converted_contact_id ? `<a class="btn secondary small" href="/crm/contacts/${l.converted_contact_id}">مخاطب</a> <a class="btn secondary small" href="/crm/deals/${l.converted_deal_id}">معامله</a>` : '')}
    </td></tr>`).join('');
  return `${crmTabs('/crm/leads')}
  ${card('سرنخ‌ها', `<p class="hint">سرنخ را پیگیری کنید و در صورت واجد شرایط بودن، با یک کلیک به مخاطب و معامله تبدیل کنید (قیف: ${esc(pipeline?.name || '—')}).</p>
    <form method="get" class="toolbar"><label class="field"><span>جستجو</span><input name="q" value="${esc(q)}"></label>
      <label class="field"><span>وضعیت</span><select name="status"><option value="">همه</option>${Object.entries(C.LEAD_STATUS).map(([k, v]) => `<option value="${k}" ${status === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
      <button class="btn secondary" type="submit">فیلتر</button>
      ${canManage ? `<button type="button" class="btn" data-open-modal="new-lead">+ سرنخ جدید</button>` : ''}
      <a class="btn secondary" href="/crm/leads/export.csv?q=${encodeURIComponent(q)}&status=${encodeURIComponent(status)}">⬇ CSV</a></form>
    ${leads.length ? `<div class="tablewrap"><table><thead><tr><th>نام</th><th>تماس</th><th>منبع</th><th>وضعیت</th><th>امتیاز</th><th>مسئول</th><th class="no-print">اقدام</th></tr></thead><tbody>${rows}</tbody></table></div>` : emptyState('سرنخی ثبت نشده است')}`)}
  ${canManage ? modal({ id: 'new-lead', title: 'سرنخ جدید', action: '/crm/leads/new', csrf, body: `<div class="formgrid">
      ${field('نام *', input('name', '', 'required maxlength="120"'))}
      ${field('نام شرکت', input('company_name', ''))}
      ${field('ایمیل', input('email', '', 'type="email" dir="ltr"'))}
      ${field('تلفن', input('phone', '', 'dir="ltr"'))}
      ${field('منبع', select('source', Object.entries(C.SOURCES).map(([k, v]) => ({ value: k, label: v })), 'manual'))}
      ${field('وضعیت', select('status', Object.entries(C.LEAD_STATUS).filter(([k]) => k !== 'converted').map(([k, v]) => ({ value: k, label: v })), 'new'))}
      ${field('امتیاز (۰-۱۰۰)', input('score', '0', 'type="number" min="0" max="100"'))}
      ${field('مسئول', select('owner_id', [{ value: '', label: '— بدون مسئول —' }, ...userOptions(users)]))}
    </div>${field('یادداشت', textarea('notes', '', 'rows="2"'))}` }) : ''}`;
}

// ================= معاملات =================
export function dealsBoard({ stages, pipeline, pipelines, deals, q, status, currency, csrf, canManage, newDealHref }) {
  const cols = stages.map(st => `<div class="kanban-col" data-stage-id="${st.id}" aria-label="${esc(st.name)}">
      <div class="kanban-head" style="border-top:3px solid ${esc(st.color || '#0f766e')}">
        <strong>${esc(st.name)}</strong>
        <span class="hint">${digits(st.deals.length)} • ${money(st.total, currency)}</span>
      </div>
      ${st.deals.map(d => `<article class="kanban-card" ${canManage ? 'draggable="true"' : ''} data-deal-id="${d.id}">
        <a href="/crm/deals/${d.id}"><strong>${esc(d.title)}</strong></a>
        <div class="hint">${esc(d.contact_name || d.company_name || '—')}</div>
        <div style="font-size:13px;margin-top:4px">${money(d.amount, d.currency)}</div>
        ${canManage ? `<form method="post" action="/crm/deals/${d.id}/stage" style="margin-top:6px;display:flex;gap:4px">${csrfField(csrf)}
          <select name="stage_id" style="width:auto;font-size:12px;padding:4px">${stages.map(s2 => `<option value="${s2.id}" ${s2.id === st.id ? 'selected' : ''}>${esc(s2.name)}</option>`).join('')}</select>
          <button class="btn small secondary" type="submit">↔</button></form>` : ''}
      </article>`).join('') || '<div class="hint" style="padding:8px">خالی</div>'}
    </div>`).join('');
  const rows = deals.map(d => `<tr><td><a href="/crm/deals/${d.id}">${esc(d.title)}</a></td><td>${esc(d.contact_name || '—')}</td>
    <td>${esc(d.stage_name || '—')}</td><td>${money(d.amount, d.currency)}</td><td>${TESTPROB(d)}</td><td>${dealBadge(d.status)}</td><td>${esc(d.owner_name || '—')}</td></tr>`).join('');
  return `${crmTabs('/crm/deals')}
  <div class="card">
    <div class="toolbar" style="margin:0">
      <form method="get" class="toolbar" style="margin:0">
        <label class="field"><span>قیف</span><select name="pipeline">${pipelines.map(p => `<option value="${p.id}" ${pipeline?.id === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
        <label class="field"><span>وضعیت</span><select name="status"><option value="">همه</option>${Object.entries(C.DEAL_STATUS).map(([k, v]) => `<option value="${k}" ${status === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
        <label class="field"><span>جستجو</span><input name="q" value="${esc(q)}"></label>
        <button class="btn secondary" type="submit">فیلتر</button>
        <a class="btn secondary" href="/crm/deals/export.csv?q=${encodeURIComponent(q)}&status=${encodeURIComponent(status)}">⬇ CSV</a>
      </form>
      ${canManage ? `<a class="btn" href="${newDealHref}">+ معامله جدید</a>` : ''}
    </div>
  </div>
  ${card(`برد معاملات — ${pipeline?.name || ''}`, `<div class="kanban">${cols}</div>
    ${canManage ? `<p class="hint no-print" style="margin-top:10px">کارت را با ماوس بکشید و روی ستون مقصد رها کنید (روی موبایل/کیبورد از منوی داخل کارت استفاده کنید).</p>
    <script>
    (function () {
      var cols = document.querySelectorAll('.kanban [data-stage-id]');
      var dragged = null;
      document.querySelectorAll('.kanban-card[draggable="true"]').forEach(function (card) {
        card.addEventListener('dragstart', function (e) {
          dragged = card;
          card.classList.add('dragging');
          e.dataTransfer.effectAllowed = 'move';
          try { e.dataTransfer.setData('text/plain', card.getAttribute('data-deal-id')); } catch (_) {}
        });
        card.addEventListener('dragend', function () { card.classList.remove('dragging'); dragged = null; });
      });
      cols.forEach(function (col) {
        col.addEventListener('dragover', function (e) {
          if (!dragged) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          col.classList.add('drag-over');
        });
        col.addEventListener('dragleave', function () { col.classList.remove('drag-over'); });
        col.addEventListener('drop', function (e) {
          e.preventDefault();
          col.classList.remove('drag-over');
          if (!dragged) return;
          var stageId = col.getAttribute('data-stage-id');
          var dealId = dragged.getAttribute('data-deal-id');
          if (!stageId || !dealId) return;
          var f = document.createElement('form');
          f.method = 'post';
          f.action = '/crm/deals/' + dealId + '/stage';
          var a = document.createElement('input'); a.type = 'hidden'; a.name = '_csrf'; a.value = ${JSON.stringify(String(csrf || '')).replace(/</g, '\\u003c')};
          var b = document.createElement('input'); b.type = 'hidden'; b.name = 'stage_id'; b.value = stageId;
          f.appendChild(a); f.appendChild(b); document.body.appendChild(f); f.submit();
        });
      });
    })();
    </script>` : ''}`)}
  ${card('فهرست معاملات', deals.length ? `<div class="tablewrap"><table><thead><tr><th>عنوان</th><th>مخاطب</th><th>مرحله</th><th>مبلغ</th><th>احتمال</th><th>وضعیت</th><th>مسئول</th></tr></thead><tbody>${rows}</tbody></table></div>` : emptyState('معامله‌ای یافت نشد'))}`;
}
const TESTPROB = (d) => `${digits(d.probability)}٪`;

export function dealFormPage({ csrf, deal = null, contacts, companies, users, pipelines, stages, currency, error = '' }) {
  return `${crmTabs('/crm/deals')}
  ${card(deal ? 'ویرایش معامله' : 'معامله جدید', `${error ? `<div class="alert alert-err">${esc(error)}</div>` : ''}
    <form method="post" action="${deal ? `/crm/deals/${deal.id}/edit` : '/crm/deals/new'}">${csrfField(csrf)}
      <div class="formgrid">
        ${field('عنوان معامله *', input('title', deal?.title || '', 'required maxlength="150"'))}
        ${field('مخاطب', select('contact_id', contactOptions(contacts), deal?.contact_id || ''))}
        ${field('شرکت', select('company_id', companyOptions(companies), deal?.company_id || ''))}
        ${field('مبلغ', input('amount', deal?.amount ?? 0, 'inputmode="decimal"'))}
        ${field('واحد پول', select('currency', Object.entries(C.CURRENCIES).map(([k, v]) => ({ value: k, label: v.label })), deal?.currency || currency))}
        ${field('قیف', `<select name="pipeline_id" onchange="this.form.method='get';this.form.action='${deal ? `/crm/deals/${deal.id}/edit` : '/crm/deals/new'}';this.form.submit()">${pipelines.map(p => `<option value="${p.id}" ${String(p.id) === String(deal?.pipeline_id || pipelines[0]?.id) ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>`, 'با تغییر قیف، فهرست مراحل به‌روز می‌شود')}
        ${field('مرحله', select('stage_id', stages.map(s => ({ value: s.id, label: s.name })), deal?.stage_id || ''))}
        ${field('تاریخ تخمینی بستن (شمسی)', input('expected_close_j', deal?.expected_close ? jalaliInputValue(deal.expected_close) : '', 'placeholder="1405/01/01"'))}
        ${field('مسئول', select('owner_id', [{ value: '', label: '— بدون مسئول —' }, ...userOptions(users)], deal?.owner_id || ''))}
        ${field('منبع', select('source', Object.entries(C.SOURCES).map(([k, v]) => ({ value: k, label: v })), deal?.source || 'manual'))}
      </div>
      <div style="display:flex;gap:8px"><button class="btn" type="submit">${deal ? 'ذخیره تغییرات' : 'ایجاد معامله'}</button>
      <a class="btn secondary" href="${deal ? `/crm/deals/${deal.id}` : '/crm/deals'}">انصراف</a></div>
    </form>`, `<a class="btn secondary small" href="/crm/deals">بازگشت به برد</a>`)}`;
}

export function dealDetailPage({ deal, tasks, activities, stages, users, csrf, canManage, currency }) {
  const taskRows = tasks.length ? `<table><tbody>${tasks.map(t => `<tr><td>${esc(t.title)}</td><td class="hint">${fmtDate(t.due_at)}</td>
    <td>${t.status === 'open' ? `<form method="post" action="/crm/tasks/${t.id}/complete">${csrfField(csrf)}<button class="btn small secondary" type="submit">انجام شد</button></form>` : taskBadge(t)}</td></tr>`).join('')}</tbody></table>` : emptyState('وظیفه‌ای ندارد');
  const actRows = activities.length ? `<div class="timeline">${activities.map(a => `<div class="timeline-item"><div><strong>${esc(a.actor_name || 'سیستم')}</strong> <span class="hint">${fmtDate(a.created_at)}</span> ${badge(kindLabel(a.kind))}</div><div style="font-size:13px">${esc(a.body)}</div></div>`).join('')}</div>` : emptyState('فعالیتی ثبت نشده');
  return `${crmTabs('/crm/deals')}
  <div class="grid grid-2">
    <div>${card(deal.title, `<div class="chips">${dealBadge(deal.status)}${badge(deal.stage_name || '—', 'badge-done')}${badge(`${digits(deal.probability)}٪ احتمال`)}</div>
      <table style="margin-top:10px"><tbody>
        <tr><th>مبلغ</th><td><strong>${money(deal.amount, deal.currency)}</strong></td></tr>
        <tr><th>مخاطب</th><td>${deal.contact_id ? `<a href="/crm/contacts/${deal.contact_id}">${esc(deal.contact_name || '—')}</a>` : '—'}</td></tr>
        <tr><th>شرکت</th><td>${deal.company_id ? `<a href="/crm/companies/${deal.company_id}">${esc(deal.company_name)}</a>` : '—'}</td></tr>
        <tr><th>قیف</th><td>${esc(deal.pipeline_name || '—')}</td></tr>
        <tr><th>تاریخ بستن</th><td>${deal.expected_close ? fmtDay(deal.expected_close) : '—'}</td></tr>
        <tr><th>مسئول</th><td>${esc(deal.owner_name || '—')}</td></tr>
        <tr><th>منبع</th><td>${esc(C.SOURCES[deal.source] || deal.source)}</td></tr>
        <tr><th>بسته‌شده در</th><td>${deal.closed_at ? fmtDate(deal.closed_at) : '—'}</td></tr>
        ${deal.loss_reason ? `<tr><th>دلیل از دست‌رفتن</th><td>${esc(deal.loss_reason)}</td></tr>` : ''}
      </tbody></table>
      <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
        <a class="btn secondary small" href="/crm/deals">بازگشت</a>
        ${canManage ? `<a class="btn secondary small" href="/crm/deals/${deal.id}/edit">ویرایش</a>` : ''}
        ${canManage ? `<form method="post" action="/crm/deals/${deal.id}/delete" onsubmit="return confirm('این معامله حذف نرم شود؟')">${csrfField(csrf)}<button class="btn danger small" type="submit">حذف</button></form>` : ''}
      </div>`, `<a class="btn secondary small" href="/crm/deals/${deal.id}/edit">✏️</a>`)}</div>
    <div>
      ${canManage ? card('تغییر مرحله', `<form method="post" action="/crm/deals/${deal.id}/stage" style="display:flex;gap:8px;align-items:end">${csrfField(csrf)}
        <label class="field" style="flex:1;margin:0"><span>مرحله جدید</span><select name="stage_id">${stages.map(s => `<option value="${s.id}" ${s.id === deal.stage_id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
        <button class="btn" type="submit">جابه‌جایی</button></form>
        <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
          <form method="post" action="/crm/deals/${deal.id}/close">${csrfField(csrf)}<input type="hidden" name="status" value="won"><button class="btn small" type="submit">✅ برنده شد</button></form>
          <form method="post" action="/crm/deals/${deal.id}/close" style="display:flex;gap:4px;align-items:center">${csrfField(csrf)}<input type="hidden" name="status" value="lost">
            <input name="reason" placeholder="دلیل از دست‌رفتن" maxlength="300"><button class="btn small danger" type="submit">از دست رفت</button></form>
        </div>`) : ''}
      ${card('وظایف', taskRows)}
    </div>
  </div>
  ${card('تایم‌لاین معامله', actRows)}
  ${canManage ? card('ثبت یادداشت / تماس', `<form method="post" action="/crm/deals/${deal.id}/note">${csrfField(csrf)}
      <div class="formgrid">${field('نوع', select('kind', Object.entries(C.ACTIVITY_KIND).filter(([k]) => k !== 'system').map(([k, v]) => ({ value: k, label: v })), 'note'))}
      ${field('مهلت وظیفه پیگیری (اختیاری، شمسی)', input('task_due_j', '', 'placeholder="1405/01/01"'))}</div>
      ${field('متن', textarea('body', '', 'rows="2" required'))}
      <label class="field" style="display:flex;gap:6px;align-items:center"><input type="checkbox" name="also_task" value="1" style="width:auto"> یک وظیفه پیگیری هم بساز</label>
      <button class="btn" type="submit">ثبت</button></form>`) : ''}`;
}

// ================= وظایف =================
export function tasksPage({ tasks, users, csrf, canManage, filters, userId }) {
  const rows = tasks.map(t => `<tr>
    <td>${esc(t.title)}${t.is_overdue ? ' ' + badge('عقب‌افتاده', 'badge-cancelled') : ''}<div class="hint">${esc(t.notes || '')}</div></td>
    <td>${t.due_at ? fmtDate(t.due_at) : '—'}</td>
    <td>${badge(C.TASK_PRIORITY[t.priority], t.priority === 'high' ? 'badge-cancelled' : t.priority === 'low' ? 'badge-default' : 'badge-pending')}</td>
    <td>${esc(t.assignee_name || '—')}</td>
    <td>${t.entity_type ? `${esc(t.entity_type)} #${digits(t.entity_id)}` : '—'}</td>
    <td class="no-print">${t.status === 'open'
      ? `<form method="post" action="/crm/tasks/${t.id}/complete">${csrfField(csrf)}<button class="btn small secondary" type="submit">انجام شد</button></form>`
      : taskBadge(t)}</td></tr>`).join('');
  return `${crmTabs('/crm/tasks')}
  ${card('وظایف', `<form method="get" class="toolbar"><label class="field"><span>وضعیت</span><select name="status">
      <option value="open" ${filters.status === 'open' ? 'selected' : ''}>باز</option>
      <option value="done" ${filters.status === 'done' ? 'selected' : ''}>انجام‌شده</option>
      <option value="" ${filters.status === '' ? 'selected' : ''}>همه</option></select></label>
      <label class="field"><span>مسئول</span><select name="assignee"><option value="">همه</option>
        <option value="${userId}" ${filters.assignee === String(userId) ? 'selected' : ''}>فقط من</option>
        ${users.filter(u => u.id !== userId).map(u => `<option value="${u.id}" ${filters.assignee === String(u.id) ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label>
      <button class="btn secondary" type="submit">فیلتر</button>
      ${canManage ? `<button type="button" class="btn" data-open-modal="new-task">+ وظیفه جدید</button>` : ''}
      <a class="btn secondary" href="/crm/tasks/export.csv?status=${encodeURIComponent(filters.status)}&assignee=${encodeURIComponent(filters.assignee || '')}">⬇ CSV</a></form>
    ${tasks.length ? `<div class="tablewrap"><table><thead><tr><th>وظیفه</th><th>مهلت</th><th>اولویت</th><th>مسئول</th><th>مرتبط با</th><th class="no-print">اقدام</th></tr></thead><tbody>${rows}</tbody></table></div>` : emptyState('وظیفه‌ای نیست')}
    <p class="hint">وظایف عقب‌افتاده با ورک‌فلوی «هشدار وظیفه عقب‌افتاده» قابل پیگیری خودکار هستند.</p>`)}
  ${canManage ? modal({ id: 'new-task', title: 'وظیفه جدید', action: '/crm/tasks/new', csrf, body: `<div class="formgrid">
      ${field('عنوان *', input('title', '', 'required maxlength="150"'))}
      ${field('مهلت (شمسی)', input('due_j', '', 'placeholder="1405/01/01"'))}
      ${field('اولویت', select('priority', Object.entries(C.TASK_PRIORITY).map(([k, v]) => ({ value: k, label: v })), 'normal'))}
      ${field('مسئول', select('assignee_id', [{ value: '', label: '— بدون مسئول —' }, ...userOptions(users)], userId))}
    </div>${field('یادداشت', textarea('notes', '', 'rows="2"'))}` }) : ''}`;
}

// ================= قیف فروش =================
export function pipelinesPage({ pipelines, stagesByPipeline, csrf, canManage, currency }) {
  const blocks = pipelines.map(p => {
    const stages = stagesByPipeline[p.id] || [];
    return `<section class="card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
      <h2 class="section" style="margin:0">${esc(p.name)} ${p.is_default ? badge('پیش‌فرض', 'badge-confirmed') : ''}</h2>
      ${canManage ? `<form method="post" action="/crm/pipelines/${p.id}/default">${csrfField(csrf)}<button class="btn secondary small" type="submit">پیش‌فرض کن</button></form>` : ''}</div>
      <table style="margin-top:10px"><thead><tr><th>مرحله</th><th>نوع</th><th>احتمال</th><th>معامله باز</th><th>ارزش</th></tr></thead><tbody>
      ${stages.map(s => `<tr><td><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${esc(s.color || '#0f766e')}"></span> ${esc(s.name)}</td>
        <td>${s.kind === 'won' ? badge('برنده', 'badge-confirmed') : s.kind === 'lost' ? badge('از دست‌رفته', 'badge-cancelled') : badge('باز')}</td>
        <td>${digits(s.probability)}٪</td><td>${digits(s.open_count || 0)}</td><td>${money(s.open_value || 0, currency)}</td></tr>`).join('')}
      </tbody></table>
      ${canManage ? `<form method="post" action="/crm/pipelines/${p.id}/stages/new" class="toolbar" style="margin-top:10px">${csrfField(csrf)}
        <label class="field"><span>مرحله جدید</span><input name="name" required maxlength="60" placeholder="مثلاً: پیگیری دوم"></label>
        <label class="field"><span>احتمال</span><input name="probability" type="number" min="0" max="100" value="50"></label>
        <button class="btn small" type="submit">افزودن مرحله</button></form>` : ''}</section>`;
  }).join('');
  return `${crmTabs('/crm/pipelines')}
  ${canManage ? card('قیف جدید', `<form method="post" action="/crm/pipelines/new" class="toolbar" style="margin:0">${csrfField(csrf)}
      <label class="field"><span>نام قیف</span><input name="name" required maxlength="80" placeholder="مثلاً: فروش پت‌شاپ"></label>
      <label class="field" style="display:flex;gap:6px;align-items:end"><input type="checkbox" name="with_default_stages" value="1" checked style="width:auto"><span>مراحل پیش‌فرض ساخته شود</span></label>
      <button class="btn" type="submit">ایجاد قیف</button></form>`) : ''}
  ${blocks || emptyState('قیفی تعریف نشده است')}`;
}
