import { esc } from './util.js';
import { digits, fmtJalali } from './time.js';

export const STATUS_FA = { pending: 'در انتظار تأیید', confirmed: 'تأییدشده', done: 'انجام‌شده', cancelled: 'لغوشده', no_show: 'عدم حضور' };
export const ROLE_FA = { admin: 'مدیر کلینیک', doctor: 'پزشک', customer: 'مشتری', receptionist: 'پذیرش' };

export function statusBadge(status) {
  const cls = { pending: 'badge-pending', confirmed: 'badge-confirmed', done: 'badge-done', cancelled: 'badge-cancelled', no_show: 'badge-noshow' }[status] || 'badge-default';
  return `<span class="badge ${cls}">${esc(STATUS_FA[status] || status)}</span>`;
}
export function animalBadge(isVisited) {
  return isVisited
    ? '<span class="badge badge-visited">✓ ویزیت‌شده</span>'
    : '<span class="badge badge-unvisited">● ویزیت‌نشده</span>';
}

// نشان وضعیت اجرای اتوماسیون (مشترک بین داشبورد CRM و صفحات اتوماسیون)
export function runBadge(status) {
  const map = {
    success: ['موفق', 'badge-confirmed'], partial: ['نیمه‌موفق', 'badge-pending'],
    failed: ['ناموفق', 'badge-cancelled'], skipped: ['رد شد', 'badge-default'],
    dry_run: ['آزمایشی', 'badge-done'], queued: ['در صف', 'badge-pending'],
  };
  const [label, cls] = map[status] || [status, 'badge-default'];
  return `<span class="badge ${cls}">${esc(label)}</span>`;
}

export function emptyState(title, hint = '') {
  return `<div class="empty"><div class="empty-icon" aria-hidden="true">🐾</div><strong>${esc(title)}</strong>${hint ? `<p>${esc(hint)}</p>` : ''}</div>`;
}
export function flashHtml(query = {}) {
  let h = '';
  if (query.ok) h += `<div class="alert alert-ok" role="status">${esc(query.ok)}</div>`;
  if (query.err) h += `<div class="alert alert-err" role="alert">${esc(query.err)}</div>`;
  return h;
}
export function csrfField(token) { return `<input type="hidden" name="_csrf" value="${esc(token)}">`; }
export function field(label, inputHtml, hint = '') {
  return `<label class="field"><span>${esc(label)}</span>${inputHtml}${hint ? `<small class="hint">${esc(hint)}</small>` : ''}</label>`;
}
export function input(name, value = '', attrs = '') { return `<input name="${esc(name)}" value="${esc(value)}" ${attrs}>`; }
export function textarea(name, value = '', attrs = '') { return `<textarea name="${esc(name)}" ${attrs}>${esc(value)}</textarea>`; }
export function select(name, options, selected = '', attrs = '') {
  const opts = options.map(o => {
    const v = typeof o === 'object' ? o.value : o; const l = typeof o === 'object' ? o.label : o;
    return `<option value="${esc(v)}" ${String(v) === String(selected) ? 'selected' : ''}>${esc(l)}</option>`;
  }).join('');
  return `<select name="${esc(name)}" ${attrs}>${opts}</select>`;
}

export function layout({ settings, user, title, body, active = '', csrf = '', notificationsCount = 0, flash = '' }) {
  const brand = settings?.primary_color || '#0f766e';
  const appName = settings?.app_name || 'سامانه مدیریت کلینیک دامپزشکی';
  const clinicName = settings?.clinic_name || 'کلینیک دامپزشکی';
  const role = user?.role || '';
  const menu = [];
  if (role === 'admin') {
    menu.push(
      ['/admin', 'داشبورد', '🏠'], ['/admin/customers', 'مشتریان', '👥'], ['/admin/doctors', 'پزشکان', '🩺'],
      ['/admin/animals', 'حیوانات', '🐾'], ['/admin/calendar', 'تقویم کلینیک', '📅'],
      ['/crm', 'CRM و معاملات', '💼'], ['/automation', 'اتوماسیون', '⚡'],
      ['/admin/reports', 'گزارش‌ها', '📊'], ['/admin/monitoring', 'مانیتورینگ و ممیزی', '🔎'],
      ['/admin/backups', 'بکاپ', '💾'], ['/admin/settings', 'تنظیمات', '⚙️'],
    );
  } else if (role === 'doctor') {
    menu.push(
      ['/doctor', 'داشبورد من', '🏠'], ['/doctor/calendar', 'تقویم من', '📅'],
      ['/doctor/appointments', 'نوبت‌های من', '🗓️'], ['/doctor/patients', 'بیماران من', '🐾'],
      ['/doctor/book', 'ثبت نوبت', '➕'], ['/doctor/schedule', 'برنامه کاری من', '⏰'],
      ['/doctor/audit', 'فعالیت‌های من', '🔎'], ['/crm/contacts', 'مخاطبین CRM', '👤'],
    );
  } else if (role === 'customer') {
    menu.push(
      ['/customer', 'داشبورد من', '🏠'], ['/customer/animals', 'حیوانات من', '🐾'],
      ['/customer/book', 'رزرو نوبت', '📅'], ['/customer/appointments', 'نوبت‌های من', '🗓️'],
      ['/customer/notifications', `اعلان‌ها${notificationsCount ? ` (${digits(notificationsCount)})` : ''}`, '🔔'],
    );
  } else if (role === 'receptionist') {
    menu.push(
      ['/admin/customers', 'مشتریان', '👥'], ['/admin/animals', 'حیوانات', '🐾'],
      ['/admin/calendar', 'تقویم', '📅'], ['/admin/book', 'ثبت نوبت', '➕'],
      ['/crm', 'CRM و معاملات', '💼'], ['/crm/tasks', 'وظایف من', '✅'],
    );
  }
  const menuHtml = menu.map(([href, label, icon]) =>
    `<a class="nav-item ${active === href ? 'active' : ''}" href="${href}"><span aria-hidden="true">${icon}</span> ${esc(label)}</a>`).join('');

  return `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} | ${esc(appName)}</title>
<meta name="description" content="${esc(clinicName)} — ${esc(appName)}">
<style>
:root{--brand:${esc(brand)};--brand-dark:#0b4f4a;--bg:#f4f6f5;--card:#ffffff;--text:#1f2937;--muted:#6b7280;--border:#e5e7eb;--danger:#dc2626;--warning:#d97706;--success:#15803d;--radius:14px}
*{box-sizing:border-box}
body{margin:0;font-family:'Vazirmatn',Tahoma,'Segoe UI',sans-serif;background:var(--bg);color:var(--text);font-size:15px;line-height:1.7}
a{color:var(--brand);text-decoration:none} a:hover{text-decoration:underline}
.layout{display:flex;min-height:100vh}
.sidebar{width:250px;flex:0 0 250px;background:#0f2e2b;color:#e5f3f1;padding:20px 14px;display:flex;flex-direction:column;gap:6px}
.brandbox{display:flex;align-items:center;gap:10px;padding:6px 8px 16px;border-bottom:1px solid rgba(255,255,255,.15);margin-bottom:12px}
.brandbox img{width:44px;height:44px;object-fit:contain;background:#fff;border-radius:10px}
.brandbox .bname{font-weight:800;font-size:16px;line-height:1.4}
.brandbox .bsub{font-size:12px;color:#9fc6c0}
.nav-item{color:#d7ebe7;padding:9px 12px;border-radius:10px;display:block}
.nav-item:hover{background:rgba(255,255,255,.08);text-decoration:none}
.nav-item.active{background:var(--brand);color:#fff}
.sidebar .spacer{flex:1}
.userbox{font-size:13px;color:#9fc6c0;padding:8px}
.main{flex:1;min-width:0;padding:22px}
.topbar{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px;flex-wrap:wrap}
.topbar h1{font-size:21px;margin:0}
.card{background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:18px;margin-bottom:16px;box-shadow:0 1px 3px rgba(0,0,0,.04)}
.grid{display:grid;gap:14px}
.grid-4{grid-template-columns:repeat(auto-fit,minmax(180px,1fr))}
.grid-3{grid-template-columns:repeat(auto-fit,minmax(230px,1fr))}
.grid-2{grid-template-columns:repeat(auto-fit,minmax(300px,1fr))}
.stat{background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px}
.stat .num{font-size:26px;font-weight:800;color:var(--brand-dark)}
.stat .lbl{color:var(--muted);font-size:13px}
h2.section{font-size:17px;margin:0 0 12px}
table{width:100%;border-collapse:collapse;font-size:14px}
th,td{padding:9px 10px;border-bottom:1px solid var(--border);text-align:right;vertical-align:top}
th{color:var(--muted);font-weight:600;background:#fafafa}
.tablewrap{overflow-x:auto}
.btn{display:inline-flex;align-items:center;gap:6px;background:var(--brand);color:#fff;border:0;border-radius:10px;padding:8px 16px;cursor:pointer;font-family:inherit;font-size:14px}
.btn:hover{filter:brightness(1.08);text-decoration:none}
.btn.secondary{background:#eef2f2;color:var(--text);border:1px solid var(--border)}
.btn.danger{background:var(--danger)} .btn.small{padding:4px 10px;font-size:13px}
.btn:disabled{opacity:.5;cursor:not-allowed}
button{font-family:inherit}
.badge{display:inline-block;padding:2px 10px;border-radius:999px;font-size:12px;font-weight:700;border:1px solid transparent}
.badge-pending{background:#fef3c7;color:#92400e;border-style:dashed;border-color:#d97706}
.badge-confirmed{background:#dcfce7;color:#166534}
.badge-done{background:#dbeafe;color:#1e40af}
.badge-cancelled{background:#fee2e2;color:#991b1b;text-decoration:line-through}
.badge-noshow{background:#ede9fe;color:#5b21b6}
.badge-visited{background:#dcfce7;color:#166534}
.badge-unvisited{background:#ffedd5;color:#9a3412;border:2px dashed #ea580c}
.badge-default{background:#f3f4f6;color:#374151}
.field{display:block;margin-bottom:12px}
.field>span{display:block;font-size:13px;font-weight:600;margin-bottom:4px;color:#374151}
input,select,textarea{width:100%;padding:9px 11px;border:1px solid var(--border);border-radius:10px;font-family:inherit;font-size:14px;background:#fff;color:var(--text)}
input:focus,select:focus,textarea:focus{outline:2px solid var(--brand);outline-offset:1px;border-color:transparent}
.hint{color:var(--muted);font-size:12px}
.formgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:0 14px}
.alert{padding:11px 14px;border-radius:10px;margin-bottom:14px}
.alert-ok{background:#dcfce7;color:#14532d;border:1px solid #86efac}
.alert-err{background:#fee2e2;color:#7f1d1d;border:1px solid #fca5a5}
.empty{text-align:center;padding:34px 16px;color:var(--muted)}
.empty-icon{font-size:38px;margin-bottom:8px}
.animal-card{border:1px solid var(--border);border-radius:var(--radius);background:#fff;padding:14px}
.animal-card.unvisited{border:2px dashed #ea580c;background:#fff7ed}
.animal-card img.photo{width:100%;height:150px;object-fit:cover;border-radius:10px;margin-bottom:8px;background:#eef2f2}
.chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
.chip{font-size:12px;background:#eef2f2;border-radius:999px;padding:2px 10px;color:#374151}
.toolbar{display:flex;gap:8px;flex-wrap:wrap;align-items:end;margin-bottom:14px}
.toolbar form{display:flex;gap:8px;flex-wrap:wrap;align-items:end}
.toolbar .field{margin-bottom:0}
.cal-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:6px}
.cal-head{text-align:center;font-weight:700;color:var(--muted);font-size:13px;padding:6px 0}
.cal-cell{border:1px solid var(--border);border-radius:10px;min-height:92px;padding:6px;background:#fff;font-size:12px}
.cal-cell.today{border:2px solid var(--brand)}
.cal-cell.holiday{background:#fef2f2}
.cal-cell .daynum{font-weight:800;font-size:14px}
.cal-cell .holiday-tag{color:var(--danger);font-weight:700}
.cal-appt{display:block;border-radius:6px;padding:1px 5px;margin-top:3px;color:#111;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cal-appt.pending{background:#fef3c7;border:1px dashed #d97706}
.cal-appt.confirmed{background:#dcfce7}
.cal-appt.done{background:#dbeafe}
.cal-appt.cancelled{background:#fee2e2;text-decoration:line-through}
.cal-appt.no_show{background:#ede9fe}
.slot{display:inline-block;margin:4px}
.slot input{position:absolute;opacity:0}
.slot label{display:inline-block;padding:7px 13px;border:1px solid var(--brand);border-radius:999px;cursor:pointer;background:#fff}
.slot input:checked+label{background:var(--brand);color:#fff}
.slot input:focus-visible+label{outline:2px solid var(--brand-dark);outline-offset:2px}
.modal-overlay{position:fixed;inset:0;background:rgba(0,0,0,.5);display:none;align-items:flex-start;justify-content:center;z-index:50;padding:18px;overflow:auto}
.modal-overlay.open{display:flex}
.modal{background:#fff;border-radius:16px;max-width:640px;width:100%;padding:20px;margin-top:24px}
.timeline{border-right:3px solid var(--border);padding-right:16px;margin-right:6px}
.timeline-item{position:relative;padding:10px 0 10px 0}
.timeline-item::before{content:'';position:absolute;right:-22px;top:18px;width:10px;height:10px;border-radius:50%;background:var(--brand)}
.kpi-bar{height:10px;background:#e5e7eb;border-radius:6px;overflow:hidden}
.kpi-fill{height:100%;background:var(--brand)}
.login-wrap{min-height:100vh;display:flex;align-items:center;justify-content:center;padding:18px;background:linear-gradient(135deg,var(--brand-dark),var(--brand))}
.login-card{background:#fff;border-radius:18px;padding:28px;max-width:430px;width:100%;box-shadow:0 18px 40px rgba(0,0,0,.25)}
.week-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.week-col{border:1px solid var(--border);border-radius:12px;background:#fff;padding:10px;min-height:120px}
.week-col.today{border:2px solid var(--brand)}
.menu-toggle{display:none}
@media(max-width:820px){
 .layout{flex-direction:column}
 .sidebar{width:100%;flex:none}
 .menu-toggle{display:inline-block}
 .sidebar nav{display:none}
 .sidebar.open nav{display:block}
 .main{padding:14px}
 .cal-cell{min-height:64px;font-size:11px;padding:4px}
}
@media print{.sidebar,.topbar .btn,.no-print{display:none!important}.main{padding:0}}
:focus-visible{outline:2px solid var(--brand);outline-offset:2px}
/* --- CRM و اتوماسیون --- */
.crm-tabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px;background:#fff;border:1px solid var(--border);border-radius:12px;padding:6px}
.crm-tab{display:inline-flex;align-items:center;gap:4px;padding:7px 12px;border-radius:9px;font-size:13px;color:#374151;text-decoration:none}
.crm-tab:hover{background:#f1f5f4;text-decoration:none}
.crm-tab.active{background:var(--brand);color:#fff;font-weight:700}
.kanban{display:flex;gap:10px;overflow-x:auto;padding-bottom:6px;align-items:flex-start}
.kanban-col{min-width:230px;flex:1 0 230px;background:#f8faf9;border:1px solid var(--border);border-radius:12px;padding:8px}
.kanban-head{display:flex;justify-content:space-between;align-items:center;gap:6px;padding:6px 4px 8px;font-size:13px;flex-wrap:wrap}
.kanban-card{background:#fff;border:1px solid var(--border);border-radius:10px;padding:8px 10px;margin-bottom:8px;font-size:13px}.kanban-card[draggable="true"]{cursor:grab}
.kanban-card.dragging{opacity:.45}
.kanban-col.drag-over{outline:2px dashed var(--brand);outline-offset:-3px;background:rgba(15,118,110,.06)}
.kanban-card a{color:var(--brand-dark);font-weight:700;text-decoration:none}
.builder-box{display:flex;flex-direction:column;gap:8px;margin-bottom:8px}
.builder-row{display:grid;grid-template-columns:1.2fr 1fr 1.4fr auto;gap:6px;align-items:center;background:#f8faf9;border:1px solid var(--border);border-radius:10px;padding:8px}
.builder-action{background:#f8faf9;border:1px solid var(--border);border-radius:12px;padding:10px;margin-bottom:8px}
.builder-action-head{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:6px}
.builder-action-head select{width:auto;min-width:220px}
.builder-action-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:6px 10px;margin-top:6px}
.bfield{display:block;margin:0}
.bfield>span{display:block;font-size:12px;color:var(--muted);margin-bottom:3px}
.runlog{background:#0f172a;color:#e2e8f0;padding:10px;border-radius:8px;font-size:11px;overflow:auto;max-height:260px;direction:ltr;text-align:left}
.checklist{list-style:none;padding:0;margin:0}
@media(max-width:600px){.builder-row{grid-template-columns:1fr 1fr}.kanban-col{min-width:200px}}
</style>
</head>
<body>
${user ? `<div class="layout">
  <aside class="sidebar" id="sidebar">
    <div class="brandbox">
      ${settings?.logo_path ? `<img src="/brand/logo" alt="لوگوی کلینیک">` : '<div style="font-size:30px" aria-hidden="true">🏥</div>'}
      <div><div class="bname">${esc(clinicName)}</div><div class="bsub">${esc(appName)}</div></div>
    </div>
    <button class="btn secondary menu-toggle" type="button" onclick="document.getElementById('sidebar').classList.toggle('open')" aria-label="باز و بسته‌کردن منو">☰ منو</button>
    <nav aria-label="ناوبری اصلی">${menuHtml}</nav>
    <div class="spacer"></div>
    <div class="userbox">👤 ${esc(user.name)}<br>${esc(ROLE_FA[user.role] || user.role)}<br>${esc(user.email)}</div>
    <a class="nav-item" href="/profile">⚙️ حساب من و تغییر رمز</a>
    <form method="post" action="/logout" style="margin:0">${csrfField(csrf)}<button class="nav-item" type="submit" style="background:none;border:0;width:100%;text-align:right;cursor:pointer;font-family:inherit">🚪 خروج</button></form>
  </aside>
  <main class="main">
    <div class="topbar"><h1>${esc(title)}</h1></div>
    ${flash}${body}
    <footer style="color:var(--muted);font-size:12px;margin-top:24px" class="no-print">${esc(settings?.footer_text || '')} — ${esc(clinicName)}</footer>
  </main>
</div>` : body}
<script>
document.querySelectorAll('[data-open-modal]').forEach(function(b){b.addEventListener('click',function(){var m=document.getElementById(b.getAttribute('data-open-modal'));if(m){m.classList.add('open');var f=m.querySelector('input,select,textarea');if(f)f.focus();}})});
document.querySelectorAll('[data-close-modal]').forEach(function(b){b.addEventListener('click',function(){b.closest('.modal-overlay').classList.remove('open')})});
document.querySelectorAll('.modal-overlay').forEach(function(m){m.addEventListener('click',function(e){if(e.target===m)m.classList.remove('open')})});
document.addEventListener('keydown',function(e){if(e.key==='Escape')document.querySelectorAll('.modal-overlay.open').forEach(function(m){m.classList.remove('open')})});
</script>
</body>
</html>`;
}

export function chartBars(items, maxVal) {
  // items: [{label, value}] -> SVG bar chart راست‌به‌چپ
  const max = Math.max(1, maxVal ?? Math.max(...items.map(i => i.value), 1));
  const w = 640, h = 190, pad = 34, bw = items.length ? (w - pad * 2) / items.length : 0;
  const bars = items.map((it, i) => {
    const bh = Math.round((it.value / max) * (h - 60));
    const x = pad + i * bw + bw * 0.18, y = h - 30 - bh;
    return `<rect x="${x.toFixed(1)}" y="${y}" width="${(bw * 0.64).toFixed(1)}" height="${bh}" rx="5" fill="var(--brand)"><title>${esc(it.label)}: ${digits(it.value)}</title></rect>
    <text x="${(x + bw * 0.32).toFixed(1)}" y="${h - 10}" text-anchor="middle" font-size="10" fill="#374151">${esc(it.label)}</text>
    <text x="${(x + bw * 0.32).toFixed(1)}" y="${y - 5}" text-anchor="middle" font-size="11" font-weight="700" fill="#0b4f4a">${digits(it.value)}</text>`;
  }).join('');
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="نمودار میله‌ای مراجعات" style="max-width:700px"><line x1="${pad}" y1="${h - 30}" x2="${w - pad}" y2="${h - 30}" stroke="#d1d5db"/>${bars}</svg>`;
}
export { fmtJalali, digits };
