import { esc } from './util.js';
import { statusBadge, animalBadge, emptyState, field, input, textarea, select, csrfField, chartBars } from './ui.js';
import { fmtJalali, digits, jalaliInputValue, WEEKDAY_NAMES_FA, tehranParts } from './time.js';
import { JALALI_MONTH_NAMES, jalaliMonthLength } from './jalali.js';
import { EVENT_OPTIONS, ACTION_OPTIONS, CONDITION_OPTIONS } from './workflows.js';

const apptTitle = (a) => `${a.animal_name || ''} — ${a.reason || 'ویزیت'}`;

// ---------- عمومی ----------
export function loginPage({ settings, error = '' }) {
  const brand = settings?.primary_color || '#0f766e';
  return `<!DOCTYPE html><html lang="fa" dir="rtl"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>ورود | ${esc(settings?.app_name || '')}</title><link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;600;800&display=swap" rel="stylesheet">
<style>:root{--brand:${esc(brand)}}*{box-sizing:border-box}body{margin:0;font-family:'Vazirmatn',Tahoma,sans-serif;background:linear-gradient(135deg,#0b4f4a,var(--brand));min-height:100vh;display:flex;align-items:center;justify-content:center;padding:18px;color:#1f2937}
.card{background:#fff;border-radius:18px;padding:30px;max-width:430px;width:100%;box-shadow:0 18px 40px rgba(0,0,0,.25);text-align:center}
input{width:100%;padding:11px;border:1px solid #e5e7eb;border-radius:10px;font-family:inherit;margin-bottom:12px}label{display:block;text-align:right;font-size:13px;font-weight:600;margin-bottom:4px}
button{width:100%;padding:12px;background:var(--brand);color:#fff;border:0;border-radius:10px;font-family:inherit;font-size:16px;cursor:pointer}
.err{background:#fee2e2;color:#7f1d1d;padding:10px;border-radius:10px;margin-bottom:12px}.demo{background:#f0fdf9;border:1px solid #a7f3d0;border-radius:10px;padding:10px;font-size:12px;margin-top:14px;text-align:right}</style></head>
<body><main class="card">
<div style="font-size:44px" aria-hidden="true">🏥</div>
<h1 style="font-size:20px;margin:6px 0">${esc(settings?.clinic_name || 'کلینیک دامپزشکی')}</h1>
<p style="color:#6b7280;margin-top:0">${esc(settings?.app_name || 'سامانه مدیریت کلینیک')}</p>
${error ? `<div class="err" role="alert">${esc(error)}</div>` : ''}
<form method="post" action="/login">
<label for="email">ایمیل</label><input id="email" name="email" type="email" required autocomplete="username">
<label for="password">رمز عبور</label><input id="password" name="password" type="password" required autocomplete="current-password">
<button type="submit">ورود به سامانه</button>
</form>
<div class="demo"><strong>حساب‌های نمونه (پس از نصب با داده نمونه):</strong><br>مدیر: admin@clinic.local / admin123<br>پزشک: doctor@clinic.local / doctor123<br>مشتری: customer@clinic.local / customer123</div>
</main></body></html>`;
}

// کارت حیوان (مشترک)
export function animalCard(a, { detailHref = null, csrf = '', canEdit = false, editModalId = null } = {}) {
  const photo = a.photo_path ? `<img class="photo" src="/animals/${a.id}/photo" alt="عکس ${esc(a.name)}">` : `<div class="photo" style="display:flex;align-items:center;justify-content:center;font-size:52px" aria-hidden="true">🐾</div>`;
  const species = a.species_name || a.species_text || 'نامشخص';
  const breed = a.breed_name || a.breed_text || '';
  return `<article class="animal-card ${a.is_visited ? '' : 'unvisited'}">${photo}
  <div style="display:flex;justify-content:space-between;align-items:start;gap:8px"><strong style="font-size:17px">${esc(a.name)}</strong>${animalBadge(a.is_visited)}</div>
  <div style="color:var(--muted);font-size:13px">${esc(species)}${breed ? ' • ' + esc(breed) : ''}${a.sex ? ' • ' + (a.sex === 'female' ? 'ماده' : a.sex === 'male' ? 'نر' : esc(a.sex)) : ''}</div>
  ${a.allergies ? `<div class="chips"><span class="chip">⚠️ حساسیت: ${esc(a.allergies)}</span></div>` : ''}
  ${a.last_visit_at ? `<div class="hint">آخرین ویزیت: ${esc(fmtJalali(a.last_visit_at))}</div>` : `<div class="hint" style="color:#9a3412;font-weight:700">هنوز توسط پزشک ویزیت نشده است</div>`}
  <div class="chips">
    ${detailHref ? `<a class="btn small secondary" href="${detailHref}">پرونده</a>` : ''}
    ${canEdit && editModalId ? `<button type="button" class="btn small secondary" data-open-modal="${esc(editModalId)}">ویرایش</button>` : ''}
  </div></article>`;
}

export function animalModal({ id, title, csrf, action, animal = null, speciesList = [], breedsList = [], error = '' }) {
  const a = animal || {};
  return `<div class="modal-overlay" id="${esc(id)}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
  <div class="modal"><div style="display:flex;justify-content:space-between;align-items:center"><h2 style="margin:0">${esc(title)}</h2>
  <button type="button" class="btn secondary small" data-close-modal>بستن ✕</button></div>
  ${error ? `<div class="alert alert-err" role="alert">${esc(error)}</div>` : ''}
  <form method="post" action="${esc(action)}" enctype="multipart/form-data" style="margin-top:14px">${csrfField(csrf)}
  <div class="formgrid">
    ${field('نام حیوان *', input('name', a.name || '', 'required maxlength="80"'))}
    ${field('گونه', select('species_id', [{ value: '', label: 'انتخاب گونه…' }, ...speciesList.map(s => ({ value: s.id, label: s.name }))], a.species_id || ''))}
    ${field('نژاد (ثبت آزاد)', input('breed_text', a.breed_text || '', 'placeholder="مثلاً لابرادور میکس" maxlength="80"'))}
    ${field('جنسیت', select('sex', [{ value: '', label: '—' }, { value: 'female', label: 'ماده' }, { value: 'male', label: 'نر' }], a.sex || ''))}
    ${field('تاریخ تولد (میلادی)', `<input type="date" name="birth_date" value="${esc(a.birth_date || '')}">`, 'در پرونده به شمسی نمایش داده می‌شود')}
    ${field('وزن (کیلوگرم)', input('weight_kg', a.weight_kg ?? '', 'type="number" step="0.1" min="0" max="500"'))}
    ${field('رنگ', input('color', a.color || '', 'maxlength="60"'))}
    ${field('شماره میکروچیپ', input('microchip', a.microchip || '', 'maxlength="40"'))}
    ${field('حساسیت‌ها', input('allergies', a.allergies || '', 'maxlength="200" placeholder="مثلاً به مرغ حساسیت دارد"'))}
    ${field('تصویر حیوان', `<input type="file" name="photo" accept=".jpg,.jpeg,.png,.webp">`, 'JPG/PNG/WebP تا ۴ مگابایت؛ پس از انتخاب بدون نیاز به بارگذاری جداگانه ذخیره می‌شود')}
  </div>
  ${field('یادداشت تکمیلی', textarea('notes', a.notes || '', 'rows="3" maxlength="1000"'))}
  <div style="display:flex;gap:8px;justify-content:flex-start"><button class="btn" type="submit">ثبت حیوان</button>
  <button type="button" class="btn secondary" data-close-modal>انصراف</button></div>
  </form></div></div>`;
}

// ---------- داشبوردها ----------
export function adminDashboard({ stats, last7, doctorPerf, speciesTop }) {
  const bars = last7.map(d => ({ label: `${d.jd}/${d.jm}`, value: d.count }));
  return `
  <div class="grid grid-4">
    <div class="stat"><div class="num">${digits(stats.todayCount)}</div><div class="lbl">نوبت‌های امروز</div></div>
    <div class="stat"><div class="num">${digits(stats.pendingCount)}</div><div class="lbl">در انتظار تأیید</div></div>
    <div class="stat"><div class="num">${digits(stats.customers)}</div><div class="lbl">مشتری فعال</div></div>
    <div class="stat"><div class="num">${digits(stats.animals)}</div><div class="lbl">حیوان در پرونده</div></div>
  </div>
  <div class="card" style="margin-top:16px"><h2 class="section">مراجعات روزانه (۷ روز اخیر)</h2>${chartBars(bars)}
  <div class="tablewrap"><table><thead><tr><th>روز هفته</th><th>تاریخ شمسی</th><th>تعداد نوبت</th></tr></thead><tbody>
  ${last7.map(d => `<tr><td>${esc(d.weekday)}</td><td>${esc(d.label)}</td><td>${digits(d.count)}</td></tr>`).join('')}</tbody></table></div></div>
  <div class="grid grid-2">
    <div class="card"><h2 class="section">عملکرد پزشکان</h2>
    ${doctorPerf.length ? `<div class="tablewrap"><table><thead><tr><th>پزشک</th><th>انجام‌شده</th><th>لغوشده</th><th>عدم حضور</th></tr></thead><tbody>
    ${doctorPerf.map(d => `<tr><td>${esc(d.name)}</td><td>${digits(d.done)}</td><td>${digits(d.cancelled)}</td><td>${digits(d.no_show)}</td></tr>`).join('')}</tbody></table></div>` : emptyState('هنوز نوبتی ثبت نشده است')}
    </div>
    <div class="card"><h2 class="section">بیشترین مراجعه به تفکیک گونه</h2>
    ${speciesTop.length ? `<div class="tablewrap"><table><thead><tr><th>گونه</th><th>تعداد ویزیت/نوبت</th><th>سهم</th></tr></thead><tbody>
    ${speciesTop.map(s => `<tr><td>${esc(s.species)}</td><td>${digits(s.count)}</td><td style="min-width:110px"><div class="kpi-bar"><div class="kpi-fill" style="width:${s.pct}%"></div></div></td></tr>`).join('')}</tbody></table></div>` : emptyState('داده‌ای برای نمایش وجود ندارد')}
    </div>
  </div>`;
}

export function doctorDashboard({ todayAppts, pending, totalPatients, unvisitedCount }) {
  return `<div class="grid grid-3">
    <div class="stat"><div class="num">${digits(todayAppts.length)}</div><div class="lbl">نوبت‌های امروز من</div></div>
    <div class="stat"><div class="num">${digits(pending.length)}</div><div class="lbl">در انتظار تأیید</div></div>
    <div class="stat"><div class="num">${digits(totalPatients)}</div><div class="lbl">حیوانِ بیماران منتسب</div></div>
  </div>
  ${pending.length ? `<div class="card" style="margin-top:16px"><h2 class="section">⚠️ نوبت‌های در انتظار تأیید</h2>${apptTable(pending, { showActions: true })}</div>` : ''}
  <div class="card" style="margin-top:16px"><h2 class="section">برنامه امروز</h2>${todayAppts.length ? apptTable(todayAppts, { showActions: true }) : emptyState('امروز نوبتی ندارید', 'برای مشاهده همه نوبت‌ها به تقویم من بروید.')}</div>`;
}

export function customerDashboard({ upcoming, animals, dueVaccines, notifications }) {
  return `<div class="grid grid-2">
    <div class="card"><h2 class="section">🗓️ نوبت‌های پیشِ رو</h2>
      ${upcoming.length ? apptTable(upcoming.slice(0, 5)) : emptyState('نوبت پیشِ رو ندارید', 'از بخش «رزرو نوبت» می‌توانید نوبت جدید بگیرید.')}
      <p><a class="btn small" href="/customer/book">رزرو نوبت جدید</a></p></div>
    <div class="card"><h2 class="section">💉 واکسن و بیمه نزدیک به سررسید (۳۰ روز)</h2>
      ${dueVaccines.length ? `<div class="tablewrap"><table><thead><tr><th>حیوان</th><th>مورد</th><th>سررسید</th></tr></thead><tbody>
      ${dueVaccines.map(v => `<tr><td>${esc(v.animal_name)}</td><td>${esc(v.title)}</td><td>${esc(fmtJalali(v.due))}</td></tr>`).join('')}</tbody></table></div>` : emptyState('مورد نزدیک به سررسیدی نیست')}
    </div>
  </div>
  <div class="card"><h2 class="section">🐾 حیوانات من</h2>
    ${animals.length ? `<div class="grid grid-3">${animals.map(a => animalCard(a, { detailHref: `/customer/animals/${a.id}` })).join('')}</div>` : emptyState('هنوز حیوانی ثبت نکرده‌اید', 'با دکمه «افزودن حیوان» اولین حیوان را ثبت کنید.')}
  </div>
  ${notifications.length ? `<div class="card"><h2 class="section">🔔 اعلان‌های اخیر</h2><ul>${notifications.map(n => `<li>${esc(n.title)} — ${esc(n.body)} <span class="hint">(${fmtJalali(n.created_at)})</span></li>`).join('')}</ul></div>` : ''}`;
}

// جدول نوبت‌ها
export function apptTable(appts, { showActions = false, csrf = '', basePath = '' } = {}) {
  if (!appts.length) return emptyState('نوبتی یافت نشد');
  return `<div class="tablewrap"><table><thead><tr><th>تاریخ و ساعت</th><th>حیوان / مشتری</th><th>پزشک</th><th>وضعیت</th><th>علت</th>${showActions ? '<th>اقدام</th>' : ''}</tr></thead><tbody>
  ${appts.map(a => `<tr><td>${esc(fmtJalali(a.starts_at, { withTime: true }))}</td>
    <td>${esc(a.animal_name || '')}${a.customer_name ? `<br><span class="hint">${esc(a.customer_name)}</span>` : ''}</td>
    <td>${esc(a.doctor_name || '')}</td><td>${statusBadge(a.status)}</td><td>${esc(a.reason || '—')}${a.series_id ? ' <span class="chip">سری واکسن</span>' : ''}</td>
    ${showActions ? `<td><div style="display:flex;gap:5px;flex-wrap:wrap">
      ${a.status === 'pending' ? `<form method="post" action="${basePath}/appointments/${a.id}/transition" style="margin:0">${csrfField(csrf)}<input type="hidden" name="to" value="confirmed"><button class="btn small" type="submit">تأیید</button></form>` : ''}
      ${a.status === 'confirmed' ? `<form method="post" action="${basePath}/appointments/${a.id}/transition" style="margin:0">${csrfField(csrf)}<input type="hidden" name="to" value="done"><button class="btn small secondary" type="submit">انجام‌شده</button></form>
      <form method="post" action="${basePath}/appointments/${a.id}/transition" style="margin:0">${csrfField(csrf)}<input type="hidden" name="to" value="no_show"><button class="btn small secondary" type="submit">عدم حضور</button></form>` : ''}
      ${(a.status === 'pending' || a.status === 'confirmed') ? `<form method="post" action="${basePath}/appointments/${a.id}/transition" style="margin:0" onsubmit="return confirm('این نوبت لغو شود؟')">${csrfField(csrf)}<input type="hidden" name="to" value="cancelled"><button class="btn small danger" type="submit">لغو</button></form>` : ''}
    </div></td>` : ''}
  </tr>`).join('')}</tbody></table></div>`;
}

// ---------- مشتریان ----------
export function customersList({ customers, q = '' }) {
  return `<div class="card"><div class="toolbar"><form method="get" action="/admin/customers">
    ${field('جستجو (نام، موبایل، ایمیل)', input('q', q, 'placeholder="بخشی از نام یا شماره موبایل"'))}
    <button class="btn" type="submit">جستجو</button></form>
    <a class="btn" href="/admin/customers/new">+ مشتری جدید</a></div>
  ${customers.length ? `<div class="tablewrap"><table><thead><tr><th>نام</th><th>موبایل</th><th>ایمیل</th><th>تعداد حیوان</th><th>پزشک مسئول</th><th>اقدام</th></tr></thead><tbody>
  ${customers.map(c => `<tr><td><a href="/admin/customers/${c.id}">${esc(c.name)}</a></td><td dir="ltr">${esc(c.phone || '—')}</td><td>${esc(c.email)}</td><td>${digits(c.animals_count)}</td><td>${esc(c.doctors || '—')}</td>
  <td><a class="btn small secondary" href="/admin/customers/${c.id}">مشاهده</a></td></tr>`).join('')}</tbody></table></div>`
  : emptyState('مشتری‌ای یافت نشد', 'با «مشتری جدید» اولین مشتری را ثبت کنید.')}</div>`;
}

export function customerForm({ csrf, customer = null, error = '' }) {
  const c = customer || {};
  const isNew = !customer?.id;
  return `<div class="card"><h2 class="section">${isNew ? 'ثبت مشتری جدید' : 'ویرایش مشتری'}</h2>
  ${error ? `<div class="alert alert-err" role="alert">${esc(error)}</div>` : ''}
  <form method="post" action="${isNew ? '/admin/customers/new' : `/admin/customers/${c.id}/edit`}">${csrfField(csrf)}
  <div class="formgrid">
    ${field('نام و نام خانوادگی *', input('name', c.name || '', 'required maxlength="100"'))}
    ${field('موبایل * (۰۹...)', input('phone', c.phone || '', 'required maxlength="13" dir="ltr" placeholder="09123456789"'))}
    ${field('ایمیل *', input('email', c.email || '', 'type="email" required maxlength="120" dir="ltr"'))}
    ${field('رمز عبور اولیه (فقط مشتری جدید)', input('password', '', 'type="password" minlength="8" autocomplete="new-password"'), isNew ? 'اگر خالی بماند رمز موقت ۱۲۳۴۵۶۷۸ ساخته و در پاسخ نمایش داده می‌شود' : 'برای تغییر رمز از صفحه حساب کاربری استفاده کنید')}
    ${field('کد ملی', input('national_code', c.national_code || '', 'maxlength="10" dir="ltr"'))}
    ${field('آدرس', input('address', c.address || '', 'maxlength="300"'))}
  </div>
  ${field('یادداشت', textarea('notes', c.notes || '', 'rows="3" maxlength="1000"'))}
  ${field('سقف رزرو روزانه اختصاصی (اختیاری)', input('daily_limit', c.daily_limit ?? '', 'type="number" min="0" max="50" placeholder="پیش‌فرض سراسری"'))}
  ${field('سقف رزرو هفتگی اختصاصی (اختیاری)', input('weekly_limit', c.weekly_limit ?? '', 'type="number" min="0" max="200" placeholder="پیش‌فرض سراسری"'))}
  <button class="btn" type="submit">${isNew ? 'ثبت مشتری' : 'ذخیره تغییرات'}</button> <a class="btn secondary" href="/admin/customers">بازگشت</a>
  </form></div>`;
}

export function customerDetail({ customer, animals, doctors, assignedIds, history, csrf, speciesList = [], breedsList = [], unvisitedCap }) {
  return `<div class="card"><h2 class="section">👤 ${esc(customer.name)}</h2>
  <div class="grid grid-3" style="font-size:14px">
    <div>📱 موبایل: <span dir="ltr">${esc(customer.phone || '—')}</span></div>
    <div>✉️ ایمیل: ${esc(customer.email)}</div>
    <div>🪪 کد ملی: ${esc(customer.national_code || '—')}</div>
    <div>🏠 آدرس: ${esc(customer.address || '—')}</div>
  </div>
  ${customer.notes ? `<p class="hint">${esc(customer.notes)}</p>` : ''}
  <p><a class="btn secondary small" href="/admin/customers/${customer.id}/edit">ویرایش مشتری</a>
  <button type="button" class="btn small" data-open-modal="add-animal-modal">+ افزودن حیوان</button></p></div>

  <div class="card"><h2 class="section">🐾 حیوانات (${digits(animals.length)})</h2>
  ${animals.length ? `<div class="grid grid-3">${animals.map(a => animalCard(a, { detailHref: `/admin/animals/${a.id}` })).join('')}</div>` : emptyState('هنوز حیوانی برای این مشتری ثبت نشده است')}
  </div>

  <div class="card"><h2 class="section">🩺 پزشک مسئول مشتری</h2>
  <form method="post" action="/admin/assign">${csrfField(csrf)}<input type="hidden" name="customer_id" value="${customer.id}">
  <div class="toolbar"><div class="field"><span>پزشکان کلینیک</span><div style="display:flex;flex-direction:column;gap:4px;margin-top:6px">
  ${doctors.map(d => `<label style="font-weight:400"><input type="checkbox" name="doctor_ids" value="${d.id}" ${assignedIds.includes(d.id) ? 'checked' : ''} style="width:auto"> ${esc(d.name)} ${d.specialty ? `(${esc(d.specialty)})` : ''}</label>`).join('') || '<span class="hint">پزشکی ثبت نشده است</span>'}
  </div></div><button class="btn" type="submit">ذخیره انتساب پزشکان</button></div></form>
  ${history.length ? `<h3 style="font-size:14px">تاریخچه تغییرات انتساب</h3><ul>${history.map(h => `<li>${h.action === 'assign' ? 'انتساب' : 'حذف انتساب'} دکتر ${esc(h.doctor_name || '')} — ${esc(fmtJalali(h.created_at))}${h.note ? ` (${esc(h.note)})` : ''}</li>`).join('')}</ul>` : '<p class="hint">تاریخچه‌ای ثبت نشده است.</p>'}
  </div>
  ${animalModal({ id: 'add-animal-modal', title: `افزودن حیوان برای ${customer.name}`, csrf, action: `/admin/customers/${customer.id}/animals/new`, speciesList, breedsList })}
  <p class="hint">سقف حیوان ویزیت‌نشده هر مشتری در تنظیمات قابل تغییر است (مقدار فعلی: ${digits(unvisitedCap)}). کارکنان کلینیک از این سقف معاف‌اند؛ سقف برای افزودن توسط خود مشتری اعمال می‌شود.</p>`;
}

// ---------- پزشکان ----------
export function doctorsList({ doctors }) {
  return `<div class="card"><p><a class="btn" href="/admin/doctors/new">+ پزشک جدید</a></p>
  ${doctors.length ? `<div class="tablewrap"><table><thead><tr><th>نام</th><th>ایمیل</th><th>تخصص</th><th>مدت ویزیت / استراحت</th><th>شیفت فعال</th><th>وضعیت</th><th>اقدام</th></tr></thead><tbody>
  ${doctors.map(d => `<tr><td>${esc(d.name)}</td><td>${esc(d.email)}</td><td>${esc(d.specialty || '—')}</td><td>${digits(d.visit_duration_min)} دقیقه / ${digits(d.break_min)} دقیقه</td><td>${digits(d.schedules_count)} بازه</td><td>${d.is_active ? '✅ فعال' : '⛔ غیرفعال'}</td>
  <td><a class="btn small secondary" href="/admin/doctors/${d.id}/edit">ویرایش و شیفت</a></td></tr>`).join('')}</tbody></table></div>` : emptyState('پزشکی ثبت نشده است')}
  </div>`;
}

export function doctorForm({ csrf, doctor = null, user = null, schedules = [], error = '' }) {
  const isNew = !user?.id;
  return `<div class="card"><h2 class="section">${isNew ? 'ثبت پزشک جدید' : 'ویرایش پزشک و برنامه کاری'}</h2>
  ${error ? `<div class="alert alert-err" role="alert">${esc(error)}</div>` : ''}
  <form method="post" action="${isNew ? '/admin/doctors/new' : `/admin/doctors/${user.id}/edit`}">${csrfField(csrf)}
  <div class="formgrid">
    ${field('نام پزشک *', input('name', user?.name || '', 'required maxlength="100"'))}
    ${field('ایمیل *', input('email', user?.email || '', 'type="email" required dir="ltr"'))}
    ${field('موبایل', input('phone', user?.phone || '', 'dir="ltr" maxlength="13"'))}
    ${field('رمز عبور (فقط پزشک جدید)', input('password', '', 'type="password" minlength="8"'), isNew ? 'در صورت خالی‌ماندن رمز موقت ساخته می‌شود' : '')}
    ${field('تخصص', input('specialty', doctor?.specialty || '', 'maxlength="100"'))}
    ${field('مدت معمول ویزیت (دقیقه)', input('visit_duration_min', doctor?.visit_duration_min ?? 30, 'type="number" min="10" max="120" step="5" required'))}
    ${field('استراحت بین ویزیت‌ها (دقیقه)', input('break_min', doctor?.break_min ?? 5, 'type="number" min="0" max="60" required'))}
  </div>
  ${field('معرفی کوتاه', textarea('bio', doctor?.bio || '', 'rows="2" maxlength="800"'))}
  ${!isNew ? `<label style="font-weight:400"><input type="checkbox" name="is_active" value="1" ${user.is_active ? 'checked' : ''} style="width:auto"> فعال</label><br>` : ''}
  <button class="btn" type="submit">${isNew ? 'ثبت پزشک' : 'ذخیره'}</button></form></div>
  ${!isNew ? `<div class="card"><h2 class="section">⏰ شیفت‌های هفتگی</h2>
  ${schedules.length ? `<div class="tablewrap"><table><thead><tr><th>روز هفته</th><th>شروع</th><th>پایان</th><th>اقدام</th></tr></thead><tbody>
  ${schedules.map(s => `<tr><td>${esc(WEEKDAY_NAMES_FA[s.weekday])}</td><td>${digits(s.start_time)}</td><td>${digits(s.end_time)}</td>
  <td><form method="post" action="/admin/doctors/${user.id}/schedules/${s.id}/delete" style="margin:0" onsubmit="return confirm('این بازه شیفت حذف شود؟')">${csrfField(csrf)}<button class="btn small danger" type="submit">حذف</button></form></td></tr>`).join('')}</tbody></table></div>` : emptyState('شیفتی تعریف نشده است', 'بدون شیفت، هیچ اسلات رزروی برای این پزشک تولید نمی‌شود.')}
  <form method="post" action="/admin/doctors/${user.id}/schedules/new" style="margin-top:14px">${csrfField(csrf)}
  <div class="toolbar">
    ${field('روز هفته', select('weekday', WEEKDAY_NAMES_FA.map((n, i) => ({ value: i, label: n }))))}
    ${field('ساعت شروع', input('start_time', '08:00', 'type="time" required'))}
    ${field('ساعت پایان', input('end_time', '16:00', 'type="time" required'))}
    <button class="btn" type="submit">+ افزودن بازه شیفت</button>
  </div></form></div>` : ''}`;
}

// ---------- حیوانات (ادمین) ----------
export function animalsList({ animals, q = '', speciesList = [] }) {
  return `<div class="card"><div class="toolbar"><form method="get" action="/admin/animals">
  ${field('جستجو (نام حیوان یا مشتری)', input('q', q, 'placeholder="رکس یا نام مشتری"'))}
  ${field('گونه', select('species_id', [{ value: '', label: 'همه گونه‌ها' }, ...speciesList.map(s => ({ value: s.id, label: s.name }))], ''))}
  <button class="btn" type="submit">جستجو</button></form></div>
  ${animals.length ? `<div class="tablewrap"><table><thead><tr><th>حیوان</th><th>گونه/نژاد</th><th>مشتری</th><th>وضعیت ویزیت</th><th>آخرین ویزیت</th><th>اقدام</th></tr></thead><tbody>
  ${animals.map(a => `<tr><td>${esc(a.name)}</td><td>${esc(a.species_name || a.species_text || '—')}${a.breed_name || a.breed_text ? ' / ' + esc(a.breed_name || a.breed_text) : ''}</td><td>${esc(a.customer_name || '')}</td><td>${animalBadge(a.is_visited)}</td><td>${a.last_visit_at ? esc(fmtJalali(a.last_visit_at)) : '—'}</td>
  <td><a class="btn small secondary" href="/admin/animals/${a.id}">پرونده</a></td></tr>`).join('')}</tbody></table></div>` : emptyState('حیوانی یافت نشد')}
  </div>`;
}

export function animalDetail({ animal, insurances, records, appointments, csrf, canEditMedical = false, vaccineTypes = [] }) {
  return `<div class="card"><div style="display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start">
  ${animal.photo_path ? `<img src="/animals/${animal.id}/photo" alt="عکس حیوان" style="width:170px;height:170px;object-fit:cover;border-radius:14px">` : '<div style="font-size:70px" aria-hidden="true">🐾</div>'}
  <div><h2 style="margin:0 0 6px">${esc(animal.name)} ${animalBadge(animal.is_visited)}</h2>
  <div class="hint">${esc(animal.species_name || animal.species_text || 'گونه نامشخص')}${animal.breed_name || animal.breed_text ? ' • ' + esc(animal.breed_name || animal.breed_text) : ''} • مالک: ${esc(animal.customer_name || '')} (کد ${digits(animal.customer_id)})</div>
  <div class="grid grid-3" style="font-size:14px;margin-top:8px">
    <div>جنسیت: ${animal.sex === 'female' ? 'ماده' : animal.sex === 'male' ? 'نر' : '—'}</div>
    <div>تاریخ تولد: ${animal.birth_date ? esc(fmtJalali(animal.birth_date + 'T12:00:00Z')) : '—'}</div>
    <div>وزن: ${animal.weight_kg ? digits(animal.weight_kg) + ' کیلوگرم' : '—'}</div>
    <div>رنگ: ${esc(animal.color || '—')}</div><div>میکروچیپ: ${esc(animal.microchip || '—')}</div>
    <div>حساسیت: ${esc(animal.allergies || '—')}</div>
  </div>${animal.notes ? `<p class="hint">${esc(animal.notes)}</p>` : ''}</div></div></div>

  <div class="grid grid-2">
    <div class="card"><h2 class="section">🛡️ بیمه و شناسنامه</h2>
    ${insurances.length ? `<div class="tablewrap"><table><thead><tr><th>نوع</th><th>شرکت/مرجع</th><th>شماره</th><th>اعتبار تا</th></tr></thead><tbody>
    ${insurances.map(i => `<tr><td>${i.kind === 'passport' ? 'شناسنامه دامی' : 'بیمه'}</td><td>${esc(i.provider || '—')}</td><td>${esc(i.policy_no || '—')}</td><td>${i.expires_on ? esc(fmtJalali(i.expires_on + 'T12:00:00Z')) : '—'}</td></tr>`).join('')}</tbody></table></div>` : emptyState('مدرکی ثبت نشده است')}
    ${canEditMedical ? `<form method="post" action="/admin/animals/${animal.id}/insurances" style="margin-top:12px">${csrfField(csrf)}
    <div class="formgrid">
      ${field('نوع مدرک', select('kind', [{ value: 'insurance', label: 'بیمه' }, { value: 'passport', label: 'شناسنامه دامی' }]))}
      ${field('شرکت بیمه‌گر / مرجع', input('provider', '', 'maxlength="120"'))}
      ${field('شماره', input('policy_no', '', 'maxlength="60"'))}
      ${field('شروع اعتبار (میلادی)', '<input type="date" name="starts_on">')}
      ${field('پایان اعتبار (میلادی)', '<input type="date" name="expires_on">')}
    </div><button class="btn small" type="submit">+ افزودن مدرک</button></form>` : ''}
    </div>
    <div class="card"><h2 class="section">🗓️ نوبت‌های این حیوان</h2>
    ${appointments.length ? apptTable(appointments) : emptyState('نوبتی ثبت نشده است')}</div>
  </div>

  <div class="card"><h2 class="section">🩺 پرونده پزشکی — خط زمانی تشخیص‌ها</h2>
  ${records.length ? `<div class="timeline">${records.map(r => `<div class="timeline-item">
    <strong>${esc(r.title)}</strong> — دکتر ${esc(r.doctor_name || '')} <span class="hint">(${esc(fmtJalali(r.visit_at, { withTime: true }))})</span>
    ${r.symptoms ? `<div>علائم: ${esc(r.symptoms)}</div>` : ''}
    ${r.diagnosis ? `<div>تشخیص: ${esc(r.diagnosis)}</div>` : ''}
    ${r.treatment ? `<div>درمان: ${esc(r.treatment)}</div>` : ''}
    ${r.prescription ? `<div>نسخه: ${esc(r.prescription)}</div>` : ''}
    ${r.follow_up ? `<div>پیگیری: ${esc(r.follow_up)}</div>` : ''}
  </div>`).join('')}</div>` : emptyState('هنوز ویزیت یا تشخیصی ثبت نشده است', 'اولین ثبت ویزیت توسط پزشک، وضعیت حیوان را به «ویزیت‌شده» تغییر می‌دهد.')}
  </div>`;
}

export function medicalRecordForm({ csrf, animalId, catalog = [], error = '' }) {
  return `<div class="card"><h2 class="section">🩺 ثبت ویزیت / تشخیص جدید</h2>
  ${error ? `<div class="alert alert-err" role="alert">${esc(error)}</div>` : ''}
  <form method="post" action="/doctor/animals/${animalId}/medical">${csrfField(csrf)}
  <div class="formgrid">
    ${field('عنوان بیماری/ویزیت *', input('title', '', 'required maxlength="150" placeholder="عنوان تشخیص"'))}
    ${field('از کاتالوگ بیماری', select('catalog_id', [{ value: '', label: 'مورد جدید (دستی)' }, ...catalog.map(c => ({ value: c.id, label: c.title }))]))}
    ${field('تاریخ و ساعت ویزیت', '<input type="datetime-local" name="visit_at">', 'خالی بماند: هم‌اکنون')}
  </div>
  ${field('علائم', textarea('symptoms', '', 'rows="2" maxlength="1000"'))}
  ${field('تشخیص اختصاصی این پزشک', textarea('diagnosis', '', 'rows="2" maxlength="1500"'))}
  ${field('درمان', textarea('treatment', '', 'rows="2" maxlength="1500"'))}
  ${field('نسخه', textarea('prescription', '', 'rows="2" maxlength="1500"'))}
  ${field('پیگیری / نوبت بعدی', textarea('follow_up', '', 'rows="2" maxlength="1000"'))}
  <button class="btn" type="submit">ثبت در پرونده</button></form></div>`;
}

// ---------- تقویم ----------
export function calendarMonth({ jy, jm, cells, doctors = [], selectedDoctor = '', basePath, monthNav }) {
  const head = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'];
  return `<div class="card no-print"><form method="get" action="${basePath}" class="toolbar" style="margin:0">
  ${doctors.length ? field('پزشک', select('doctor', [{ value: '', label: 'همه پزشکان (نمای تجمیعی)' }, ...doctors.map(d => ({ value: d.id, label: d.name }))], selectedDoctor, 'onchange="this.form.submit()"')) : ''}
  ${field('ماه شمسی (مثلاً 1405/10)', input('ym', `${jy}/${String(jm).padStart(2, '0')}`, 'placeholder="1405/10" dir="ltr"'))}
  <button class="btn" type="submit">نمایش</button>
  <a class="btn secondary" href="${monthNav.prev}">‹ ماه قبل</a>
  <a class="btn secondary" href="${monthNav.next}">ماه بعد ›</a>
  <a class="btn secondary" href="${monthNav.week}">نمای هفته</a>
  </form></div>
  <div class="card"><h2 class="section">📅 ${esc(JALALI_MONTH_NAMES[jm - 1])} ${digits(jy)}</h2>
  <div class="cal-grid" role="grid" aria-label="تقویم ماه شمسی">
  ${head.map(h => `<div class="cal-head">${h}</div>`).join('')}
  ${cells.map(c => c.empty ? '<div class="cal-cell" style="background:transparent;border-style:dashed"></div>' : `
    <div class="cal-cell ${c.isToday ? 'today' : ''} ${c.isHoliday ? 'holiday' : ''}">
      <a class="daynum" href="${c.dayHref}">${digits(c.jd)}</a>
      ${c.isHoliday ? `<div class="holiday-tag">تعطیل${c.holidayTitle ? ' — ' + esc(c.holidayTitle) : ''}</div>` : ''}
      ${c.appts.slice(0, 3).map(a => `<a class="cal-appt ${a.status}" href="${c.dayHref}#a${a.id}" title="${esc(apptTitle(a))}">${digits(a.time)} ${esc(a.animal_name || '')}</a>`).join('')}
      ${c.appts.length > 3 ? `<a class="hint" href="${c.dayHref}">+${digits(c.appts.length - 3)} مورد دیگر</a>` : ''}
    </div>`).join('')}
  </div>
  <p class="hint" style="margin-top:10px">رنگ‌ها: <span class="badge badge-pending">در انتظار تأیید</span> <span class="badge badge-confirmed">تأییدشده</span> <span class="badge badge-done">انجام‌شده</span> <span class="badge badge-cancelled">لغوشده</span></p>
  </div>`;
}

export function calendarWeek({ weekDays, basePath, doctorId = '', doctors = [] }) {
  return `<div class="card no-print"><div class="toolbar">
  ${doctors.length ? `<form method="get" action="${basePath}">${field('پزشک', select('doctor', [{ value: '', label: 'همه پزشکان' }, ...doctors.map(d => ({ value: d.id, label: d.name }))], doctorId, 'onchange="this.form.submit()"'))}<button class="btn" type="submit">نمایش</button></form>` : ''}
  </div></div>
  <div class="week-grid">${weekDays.map(d => `<section class="week-col ${d.isToday ? 'today' : ''}">
    <strong>${esc(d.weekdayName)}</strong><br><a href="${d.dayHref}">${esc(d.label)}</a>
    ${d.isHoliday ? '<div class="holiday-tag" style="color:var(--danger);font-weight:700">تعطیل</div>' : ''}
    ${d.appts.length ? d.appts.map(a => `<div style="margin-top:6px"><span class="badge ${a.status === 'pending' ? 'badge-pending' : a.status === 'confirmed' ? 'badge-confirmed' : a.status === 'done' ? 'badge-done' : a.status === 'cancelled' ? 'badge-cancelled' : 'badge-noshow'}">${digits(a.time)}</span> ${esc(a.animal_name || '')} <span class="hint">(${esc(a.doctor_name || '')})</span></div>`).join('') : '<div class="hint" style="margin-top:6px">نوبتی نیست</div>'}
  </section>`).join('')}</div>`;
}

export function calendarDay({ gregDate, label, weekdayName, slots, appointments, isHoliday, holidayTitle, doctors = [], selectedDoctor = '', basePath, csrf = '', canBook = false, animalsForBook = [], seriesEnabled = false }) {
  return `<div class="card"><h2 class="section">${esc(weekdayName)}، ${esc(label)}</h2>
  ${isHoliday ? `<div class="alert alert-err">⛔ این روز تعطیل است${holidayTitle ? ' — ' + esc(holidayTitle) : ''}؛ اسلات رزروی تولید نمی‌شود.</div>` : ''}
  ${doctors.length ? `<form method="get" action="${basePath}" class="toolbar">${field('پزشک', select('doctor', doctors.map(d => ({ value: d.id, label: d.name })), selectedDoctor, 'onchange="this.form.submit()"'))}<button class="btn" type="submit">نمایش</button></form>` : ''}
  <h3 style="font-size:15px">نوبت‌های این روز</h3>
  ${appointments.length ? apptTable(appointments, { showActions: canBook, csrf, basePath: basePath.split('/calendar')[0] }) : emptyState('در این روز نوبتی ثبت نشده است')}
  </div>
  ${canBook ? `<div class="card"><h2 class="section">اسلات‌های آزاد برای رزرو</h2>
  ${slots.length ? `<div>${slots.map((s, i) => `<span class="slot"><input type="radio" name="slot_time_day" id="slot${i}" value="${esc(s.startsAt)}" form="bookform"><label for="slot${i}">${digits(s.time)}</label></span>`).join('')}</div>` : emptyState('اسلات آزادی در این روز نیست', 'روز کاری دیگری را انتخاب کنید یا با کلینیک تماس بگیرید.')}
  </div>` : ''}`;
}

// فرم رزرو (مشترک مشتری/پزشک/مدیر)
export function bookingForm({ csrf, action, doctors, animals, selectedDoctor = '', selectedAnimal = '', gregDate = '', jalaliDate = '', slots = [], vaccineTypes = [], error = '', appt = null }) {
  return `<div class="card"><h2 class="section">📅 رزرو نوبت</h2>
  ${error ? `<div class="alert alert-err" role="alert">${esc(error)}</div>` : ''}
  <form method="get" action="${action}" class="toolbar">
    ${field('پزشک', select('doctor', [{ value: '', label: 'انتخاب پزشک…' }, ...doctors.map(d => ({ value: d.id, label: d.name + (d.specialty ? ` (${d.specialty})` : '') }))], selectedDoctor, 'onchange="this.form.submit()"'))}
    ${field('تاریخ شمسی نوبت', input('jalali_date', jalaliDate, 'placeholder="1405/10/06" dir="ltr" required'), 'مثلاً 1405/10/06')}
    <button class="btn secondary" type="submit">مشاهده اسلات‌های آزاد</button>
  </form>
  ${selectedDoctor && jalaliDate ? `<form method="post" action="${action}" id="bookform">${csrfField(csrf)}
    <input type="hidden" name="doctor_id" value="${esc(selectedDoctor)}">
    ${field('حیوان *', select('animal_id', [{ value: '', label: 'انتخاب حیوان…' }, ...animals.map(a => ({ value: a.id, label: `${a.name} — ${a.species_name || a.species_text || ''}${a.is_visited ? '' : ' (ویزیت‌نشده)'}` }))], selectedAnimal, 'required'))}
    <div class="field"><span>ساعت شروع * (اسلات‌های آزاد پزشک در این تاریخ)</span>
    ${slots.length ? slots.map((s, i) => `<span class="slot"><input type="radio" name="starts_at" id="bslot${i}" value="${esc(s.startsAt)}" required><label for="bslot${i}">${digits(s.time)}</label></span>`).join('') : '<p class="hint">اسلات آزادی برای این پزشک در تاریخ انتخابی یافت نشد (ممکن است تعطیل یا خارج از شیفت باشد).</p>'}
    </div>
    ${field('علت مراجعه / شرح حال کوتاه', input('reason', '', 'maxlength="200" placeholder="مثلاً واکسن سالانه"'))}
    ${vaccineTypes?.length ? `<fieldset class="field" style="border:1px solid var(--border);border-radius:10px;padding:12px"><legend style="font-size:13px;font-weight:600">رزرو دوره‌ای واکسن (اختیاری)</legend>
      <label style="font-weight:400"><input type="checkbox" name="is_series" value="1" style="width:auto"> این نوبت، اولین نوبت یک سری دوره‌ای است</label>
      <div class="formgrid" style="margin-top:8px">
        ${field('نوع واکسن', select('vaccine_type_id', [{ value: '', label: '—' }, ...vaccineTypes.map(v => ({ value: v.id, label: v.name }))]))}
        ${field('تناوب', select('interval_type', [{ value: 'monthly', label: 'ماهانه' }, { value: 'yearly', label: 'سالانه' }, { value: 'custom', label: 'دوره دلخواه (روز)' }]))}
        ${field('فاصله دلخواه (روز)', input('interval_days', '30', 'type="number" min="1" max="730"'))}
        ${field('تعداد رخداد سری', input('series_count', '6', 'type="number" min="1" max="24"'))}
      </div><p class="hint">رخدادهای تداخل‌دار به‌عنوان استثنا رد می‌شوند و در پاسخ گزارش می‌شوند. لغو تکی یک رخداد یا لغو کل سری ممکن است.</p></fieldset>` : ''}
    <button class="btn" type="submit" ${slots.length ? '' : 'disabled'}>ثبت رزرو</button>
  </form>` : '<p class="hint">ابتدا پزشک و تاریخ شمسی را انتخاب کنید تا اسلات‌های آزاد نمایش داده شود.</p>'}
  </div>`;
}

// ---------- گزارش‌ها ----------
export function reportsPage({ filters, summary, dailySeries, doctorRows, speciesRows, doctors = [], speciesList = [], printMode = false }) {
  return `<div class="card no-print"><h2 class="section">📊 گزارش عملکرد کلینیک</h2>
  <form method="get" action="/admin/reports" class="toolbar">
    ${field('از تاریخ (شمسی)', input('from_j', filters.fromJ || '', 'placeholder="1405/01/01" dir="ltr"'))}
    ${field('تا تاریخ (شمسی)', input('to_j', filters.toJ || '', 'placeholder="1405/12/29" dir="ltr"'))}
    ${field('پزشک', select('doctor_id', [{ value: '', label: 'همه' }, ...doctors.map(d => ({ value: d.id, label: d.name }))], filters.doctor_id || ''))}
    ${field('گونه', select('species_id', [{ value: '', label: 'همه' }, ...speciesList.map(s => ({ value: s.id, label: s.name }))], filters.species_id || ''))}
    <button class="btn" type="submit">تهیه گزارش</button>
    <a class="btn secondary" href="/admin/reports?format=csv&from_j=${encodeURIComponent(filters.fromJ || '')}&to_j=${encodeURIComponent(filters.toJ || '')}&doctor_id=${esc(filters.doctor_id || '')}&species_id=${esc(filters.species_id || '')}">⬇ خروجی CSV</a>
    <button class="btn secondary" type="button" onclick="window.print()">🖨 چاپ / PDF</button>
  </form></div>
  <div class="grid grid-4">
    <div class="stat"><div class="num">${digits(summary.total)}</div><div class="lbl">کل نوبت‌ها در بازه</div></div>
    <div class="stat"><div class="num">${digits(summary.done)}</div><div class="lbl">انجام‌شده</div></div>
    <div class="stat"><div class="num">${digits(summary.cancelled)}</div><div class="lbl">لغوشده</div></div>
    <div class="stat"><div class="num">${digits(summary.no_show)}</div><div class="lbl">عدم حضور</div></div>
  </div>
  <div class="card" style="margin-top:16px"><h2 class="section">مراجعات روزانه در بازه</h2>
  ${dailySeries.length ? chartBars(dailySeries.map(d => ({ label: d.label, value: d.count }))) : emptyState('در این بازه داده‌ای نیست')}
  <div class="tablewrap"><table><thead><tr><th>تاریخ شمسی</th><th>تعداد</th></tr></thead><tbody>
  ${dailySeries.map(d => `<tr><td>${esc(d.label)}</td><td>${digits(d.count)}</td></tr>`).join('')}</tbody></table></div></div>
  <div class="grid grid-2">
    <div class="card"><h2 class="section">کارکرد پزشکان در بازه</h2>
    ${doctorRows.length ? `<div class="tablewrap"><table><thead><tr><th>پزشک</th><th>انجام‌شده</th><th>لغوشده</th><th>عدم حضور</th><th>در انتظار</th></tr></thead><tbody>
    ${doctorRows.map(d => `<tr><td>${esc(d.name)}</td><td>${digits(d.done)}</td><td>${digits(d.cancelled)}</td><td>${digits(d.no_show)}</td><td>${digits(d.pending)}</td></tr>`).join('')}</tbody></table></div>` : emptyState('داده‌ای نیست')}</div>
    <div class="card"><h2 class="section">مراجعه به تفکیک گونه</h2>
    ${speciesRows.length ? `<div class="tablewrap"><table><thead><tr><th>گونه</th><th>تعداد</th></tr></thead><tbody>
    ${speciesRows.map(s => `<tr><td>${esc(s.species)}</td><td>${digits(s.count)}</td></tr>`).join('')}</tbody></table></div>` : emptyState('داده‌ای نیست')}</div>
  </div>`;
}

// ---------- مانیتورینگ ----------
export function monitoringPage({ logs, filters, users = [], total }) {
  const actions = [...new Set(logs.map(l => l.action))];
  return `<div class="card"><h2 class="section">🔎 لاگ ممیزی (فقط‌خواندنی و append-only)</h2>
  <p class="hint">مجموع رکوردهای منطبق: ${digits(total)} — مشاهده این صفحه نیز در لاگ ثبت می‌شود.</p>
  <form method="get" action="/admin/monitoring" class="toolbar">
    ${field('کاربر', select('actor_id', [{ value: '', label: 'همه کاربران' }, ...users.map(u => ({ value: u.id, label: `${u.name} (${u.role})` }))], filters.actor_id || ''))}
    ${field('اهمیت', select('importance', [{ value: '', label: 'همه' }, { value: 'low', label: 'کم' }, { value: 'medium', label: 'متوسط' }, { value: 'high', label: 'بالا' }], filters.importance || ''))}
    ${field('نوع موجودیت', input('entity_type', filters.entity_type || '', 'placeholder="appointment" dir="ltr"'))}
    ${field('از (شمسی)', input('from_j', filters.from_j || '', 'placeholder="1405/01/01" dir="ltr"'))}
    ${field('تا (شمسی)', input('to_j', filters.to_j || '', 'placeholder="1405/12/29" dir="ltr"'))}
    ${field('جستجوی متنی', input('q', filters.q || '', 'placeholder="بخشی از عملیات یا نام کاربر"'))}
    <button class="btn" type="submit">فیلتر</button>
    <a class="btn secondary" href="/admin/monitoring?format=csv&actor_id=${encodeURIComponent(filters.actor_id || '')}&importance=${encodeURIComponent(filters.importance || '')}&entity_type=${encodeURIComponent(filters.entity_type || '')}&from_j=${encodeURIComponent(filters.from_j || '')}&to_j=${encodeURIComponent(filters.to_j || '')}&q=${encodeURIComponent(filters.q || '')}">⬇ خروجی CSV</a>
  </form>
  ${logs.length ? `<div class="tablewrap"><table><thead><tr><th>زمان</th><th>کاربر</th><th>عملیات</th><th>موجودیت</th><th>IP</th><th>اهمیت</th><th>جزئیات قبل/بعد</th></tr></thead><tbody>
  ${logs.map(l => `<tr><td>${esc(fmtJalali(l.created_at, { withTime: true }))}</td><td>${esc(l.actor_name || 'سیستم')} <span class="hint">(${esc(l.actor_role || '')})</span></td>
  <td dir="ltr" style="text-align:left">${esc(l.action)}</td><td>${esc(l.entity_type || '')}${l.entity_id ? ' #' + digits(l.entity_id) : ''}</td><td dir="ltr">${esc(l.ip || '—')}</td>
  <td>${l.importance === 'high' ? '<span class="badge badge-cancelled">بالا</span>' : l.importance === 'medium' ? '<span class="badge badge-pending">متوسط</span>' : '<span class="badge badge-default">کم</span>'}</td>
  <td style="max-width:320px;font-size:12px" dir="ltr">${esc((l.before_json ? 'قبل: ' + l.before_json + ' ' : '') + (l.after_json ? 'بعد: ' + l.after_json : ''))}</td></tr>`).join('')}</tbody></table></div>`
  : emptyState('رکوردی با این فیلترها یافت نشد')}</div>`;
}

export function myAuditPage({ logs }) {
  return `<div class="card"><h2 class="section">🔎 فعالیت‌های من</h2>
  ${logs.length ? `<div class="tablewrap"><table><thead><tr><th>زمان</th><th>عملیات</th><th>موجودیت</th><th>جزئیات</th></tr></thead><tbody>
  ${logs.map(l => `<tr><td>${esc(fmtJalali(l.created_at, { withTime: true }))}</td><td dir="ltr">${esc(l.action)}</td><td>${esc(l.entity_type || '')}</td><td style="font-size:12px" dir="ltr">${esc(l.after_json || '')}</td></tr>`).join('')}</tbody></table></div>` : emptyState('هنوز فعالیتی ثبت نشده است')}
  </div>`;
}

// ---------- تنظیمات / بکاپ ----------
export function settingsPage({ csrf, s, maskedToken, holidays = [], doctors = [], error = '' }) {
  const num = (name, v, attrs = '') => input(name, v ?? '', `type="number" ${attrs}`);
  return `${error ? `<div class="alert alert-err" role="alert">${esc(error)}</div>` : ''}
  <form method="post" action="/admin/settings" enctype="multipart/form-data">${csrfField(csrf)}
  <div class="card"><h2 class="section">🏥 اطلاعات کلینیک و وایت‌لیبل</h2><div class="formgrid">
    ${field('نام سامانه (نمایشی)', input('app_name', s.app_name, 'maxlength="80"'))}
    ${field('نام کلینیک', input('clinic_name', s.clinic_name, 'maxlength="100"'))}
    ${field('تلفن کلینیک', input('phone', s.clinic_phone, 'dir="ltr" maxlength="20"'))}
    ${field('رنگ اصلی سامانه', `<input type="color" name="primary_color" value="${esc(s.primary_color || '#0f766e')}" style="width:70px;height:40px;padding:2px">`)}
    ${field('لوگوی جدید', '<input type="file" name="logo" accept=".jpg,.jpeg,.png,.webp">', 'تصویر لوگو (JPG/PNG/WebP)')}
  </div>
  ${field('آدرس کلینیک', input('clinic_address', s.clinic_address, 'maxlength="300"'))}
  ${field('متن فوتر', input('footer_text', s.footer_text, 'maxlength="200"'))}
  ${field('نمایش ارقام', select('digits_mode', [{ value: 'fa', label: 'فارسی (۱۲۳)' }, { value: 'en', label: 'انگلیسی (123)' }], s.digits_mode))}
  </div>
  <div class="card"><h2 class="section">📅 قوانین نوبت‌دهی و ساعات کلینیک</h2><div class="formgrid">
    ${field('مدت پیش‌فرض ویزیت (دقیقه)', num('default_visit_duration_min', s.default_visit_duration_min))}
    ${field('استراحت پیش‌فرض بین ویزیت (دقیقه)', num('default_break_min', s.default_break_min))}
    ${field('سقف رزرو روزانه هر مشتری', num('daily_booking_limit', s.daily_booking_limit))}
    ${field('سقف رزرو هفتگی هر مشتری', num('weekly_booking_limit', s.weekly_booking_limit))}
    ${field('سقف حیوان ویزیت‌نشده هر مشتری', num('unvisited_animals_cap', s.unvisited_animals_cap))}
    ${field('مهلت لغو مشتری (ساعت پیش از نوبت)', num('cancel_deadline_hours', s.cancel_deadline_hours))}
    ${field('باز شدن کلینیک', input('clinic_open_time', s.clinic_open_time, 'type="time"'))}
    ${field('بسته شدن کلینیک', input('clinic_close_time', s.clinic_close_time, 'type="time"'))}
  </div></div>
  <div class="card"><h2 class="section">🔐 امنیت</h2><div class="formgrid">
    ${field('عمر نشست (ساعت)', num('session_lifetime_hours', s.session_lifetime_hours))}
    ${field('حداکثر تلاش ناموفق ورود', num('max_failed_logins', s.max_failed_logins))}
    ${field('مدت قفل حساب (دقیقه)', num('lockout_minutes', s.lockout_minutes))}
  </div></div>
  <div class="card"><h2 class="section">🤖 بکاپ و پیام‌رسان</h2>
  <label style="font-weight:400"><input type="checkbox" name="backup_enabled" value="1" ${s.backup_enabled === '1' ? 'checked' : ''} style="width:auto"> بکاپ روزانه خودکار فعال باشد</label>
  <div class="formgrid" style="margin-top:10px">
    ${field('ساعت اجرای بکاپ روزانه', input('backup_time', s.backup_time, 'type="time"'))}
    ${field('نگهداری چند نسخه اخیر', num('backup_retention', s.backup_retention))}
    ${field('پیام‌رسان مقصد', select('messenger_type', [{ value: 'telegram', label: 'تلگرام' }, { value: 'bale', label: 'بله' }], s.messenger_type))}
    ${field('شناسه چت مقصد', input('messenger_chat_id', s.messenger_chat_id, 'dir="ltr" maxlength="40"'))}
  </div>
  ${field('توکن ربات (خالی بماند = بدون تغییر)', '<input type="password" name="messenger_token" dir="ltr" autocomplete="new-password">', maskedToken ? `توکن ذخیره‌شده: ${esc(maskedToken)} (رمزنگاری‌شده در دیتابیس؛ هرگز در صفحه نمایش داده نمی‌شود)` : 'توکنی ذخیره نشده است')}
  <label style="font-weight:400"><input type="checkbox" name="backup_encrypt" value="1" ${s.backup_encrypt === '1' ? 'checked' : ''} style="width:auto"> رمزنگاری فایل بکاپ پیش از ارسال (AES-256-GCM با APP_KEY سرور)</label>
  <p class="hint">محدودیت حجم: فایل‌های بزرگ‌تر از ۴۵ مگابایت به بخش‌های متوالی تقسیم و جداگانه ارسال می‌شوند؛ برای بازیابی همه بخش‌ها لازم است.</p>
  </div>
  <button class="btn" type="submit">ذخیره تنظیمات</button></form>

  <div class="card" style="margin-top:16px"><h2 class="section">🗓️ تعطیلات و روزهای غیرکاری</h2>
  ${holidays.length ? `<div class="tablewrap"><table><thead><tr><th>تاریخ</th><th>عنوان</th><th>دامنه</th><th>اقدام</th></tr></thead><tbody>
  ${holidays.map(h => `<tr><td>${esc(fmtJalali(h.date + 'T12:00:00Z'))}</td><td>${esc(h.title)}</td><td>${h.doctor_name ? esc(h.doctor_name) : 'کل کلینیک'}</td>
  <td><form method="post" action="/admin/holidays/${h.id}/delete" style="margin:0" onsubmit="return confirm('این تعطیلی حذف شود؟')"><input type="hidden" name="_csrf" value="${esc(csrf)}"><button class="btn small danger" type="submit">حذف</button></form></td></tr>`).join('')}</tbody></table></div>` : emptyState('تعطیلی‌ای ثبت نشده است')}
  <form method="post" action="/admin/holidays/new" style="margin-top:12px"><input type="hidden" name="_csrf" value="${esc(csrf)}">
  <div class="toolbar">
    ${field('تاریخ شمسی تعطیلی *', input('jalali_date', '', 'required placeholder="1405/01/01" dir="ltr"'))}
    ${field('عنوان', input('title', '', 'required maxlength="120"'))}
    ${field('دامنه', select('doctor_id', [{ value: '', label: 'کل کلینیک' }, ...doctors.map(d => ({ value: d.id, label: d.name }))]))}
    <button class="btn" type="submit">+ ثبت تعطیلی</button>
  </div></form></div>`;
}

export function backupsPage({ csrf, logs = [], files = [] }) {
  return `<div class="card"><h2 class="section">💾 بکاپ‌گیری</h2>
  <p class="hint">بکاپ شامل کپی سازگار دیتابیس (SQLite) و فایل‌های آپلودی است و به‌صورت ZIP (Store) ساخته می‌شود؛ بدون نیاز به mysqldump یا دستورات سیستم. زمان‌بندی از Cron پنل cPanel انجام می‌شود (راهنما: docs/deployment/cron-setup.md).</p>
  <form method="post" action="/admin/backups/create" style="display:flex;gap:8px;flex-wrap:wrap">${csrfField(csrf)}
    <button class="btn" type="submit">ساخت بکاپ دستی</button>
    <label style="font-weight:400;align-self:center"><input type="checkbox" name="encrypt" value="1" style="width:auto"> رمزنگاری‌شده (.enc)</label>
    <button class="btn secondary" type="submit" name="send" value="1">ساخت و ارسال به پیام‌رسان</button>
  </form>
  <h3 style="font-size:15px;margin-top:18px">تاریخچه بکاپ‌ها</h3>
  ${logs.length ? `<div class="tablewrap"><table><thead><tr><th>زمان شروع</th><th>وضعیت</th><th>فایل</th><th>حجم</th><th>ارسال</th><th>پیام</th></tr></thead><tbody>
  ${logs.map(l => `<tr><td>${esc(fmtJalali(l.started_at, { withTime: true }))}</td><td>${l.status === 'success' ? '✅ موفق' : l.status === 'failed' ? '❌ ناموفق' : '⏳ در حال اجرا'}</td><td dir="ltr">${esc(l.file_name || '—')}</td><td>${l.size_bytes ? digits((l.size_bytes / 1024).toFixed(0)) + ' KB' : '—'}</td><td>${esc(l.sent_to || '—')}</td><td>${esc(l.message || '')}</td></tr>`).join('')}</tbody></table></div>` : emptyState('هنوز بکاپی گرفته نشده است')}
  ${files.length ? `<h3 style="font-size:15px">دانلود فایل‌های بکاپ روی سرور</h3><ul>${files.map(f => `<li dir="ltr" style="text-align:right"><a href="/admin/backups/download?name=${encodeURIComponent(f.name)}">${esc(f.name)}</a> <span class="hint">(${(f.size / 1024).toFixed(0)} KB)</span></li>`).join('')}</ul>` : ''}
  </div>
  <div class="card"><h2 class="section">♻️ بازیابی</h2><p class="hint">روش کامل در <span dir="ltr">docs/backup/restore-guide.md</span> آمده است. خلاصه: توقف دسترسی، بررسی صحت آرشیو (و رمزگشایی در صورت .enc)، جایگزینی فایل دیتابیس و پوشه uploads، پاک‌کردن قفل/کش برنامه و ورود آزمایشی مدیر.</p></div>`;
}

// ---------- صفحات پزشک ----------
export function doctorSchedulePage({ csrf, profile, schedules, error = '' }) {
  return `<div class="card"><h2 class="section">⏰ برنامه کاری و تنظیمات ویزیت من</h2>
  ${error ? `<div class="alert alert-err" role="alert">${esc(error)}</div>` : ''}
  <form method="post" action="/doctor/schedule/profile">${csrfField(csrf)}<div class="formgrid">
    ${field('مدت معمول ویزیت (دقیقه)', input('visit_duration_min', profile?.visit_duration_min ?? 30, 'type="number" min="10" max="120" step="5" required'))}
    ${field('استراحت بین ویزیت‌ها (دقیقه)', input('break_min', profile?.break_min ?? 5, 'type="number" min="0" max="60" required'))}
    ${field('تخصص', input('specialty', profile?.specialty || '', 'maxlength="100"'))}
  </div>
  ${field('معرفی کوتاه', textarea('bio', profile?.bio || '', 'rows="2" maxlength="800"'))}
  <button class="btn" type="submit">ذخیره مدت ویزیت و استراحت</button></form></div>
  <div class="card"><h2 class="section">شیفت‌های هفتگی من</h2>
  ${schedules.length ? `<div class="tablewrap"><table><thead><tr><th>روز</th><th>شروع</th><th>پایان</th><th>اقدام</th></tr></thead><tbody>
  ${schedules.map(s => `<tr><td>${esc(WEEKDAY_NAMES_FA[s.weekday])}</td><td>${digits(s.start_time)}</td><td>${digits(s.end_time)}</td>
  <td><form method="post" action="/doctor/schedule/${s.id}/delete" style="margin:0" onsubmit="return confirm('حذف شود؟')">${csrfField(csrf)}<button class="btn small danger" type="submit">حذف</button></form></td></tr>`).join('')}</tbody></table></div>` : emptyState('شیفتی تعریف نکرده‌اید')}
  <form method="post" action="/doctor/schedule/new" style="margin-top:12px">${csrfField(csrf)}<div class="toolbar">
    ${field('روز هفته', select('weekday', WEEKDAY_NAMES_FA.map((n, i) => ({ value: i, label: n }))))}
    ${field('شروع', input('start_time', '08:00', 'type="time" required'))}
    ${field('پایان', input('end_time', '16:00', 'type="time" required'))}
    <button class="btn" type="submit">+ افزودن بازه</button></div></form></div>`;
}

export function patientsPage({ customers }) {
  return `<div class="card"><h2 class="section">🐾 بیماران و مشتریان منتسب به من</h2>
  ${customers.length ? customers.map(c => `<div style="border:1px solid var(--border);border-radius:12px;padding:12px;margin-bottom:12px">
    <strong>${esc(c.name)}</strong> <span class="hint">${esc(c.phone || '')}</span>
    <div class="grid grid-3" style="margin-top:8px">${c.animals.map(a => animalCard(a, { detailHref: `/doctor/animals/${a.id}` })).join('') || '<p class="hint">حیوانی ندارد</p>'}</div></div>`).join('')
  : emptyState('مشتری منتسبی ندارید', 'مدیر کلینیک باید شما را به مشتریان منتسب کند تا پرونده حیواناتشان را ببینید.')}
  </div>`;
}

export function notificationsPage({ items, csrf }) {
  return `<div class="card"><h2 class="section">🔔 اعلان‌های من</h2>
  ${items.length ? `<ul>${items.map(n => `<li>${n.is_read ? '' : '<strong>● </strong>'}${esc(n.title)} — ${esc(n.body)} <span class="hint">(${esc(fmtJalali(n.created_at))})</span></li>`).join('')}</ul>
  <form method="post" action="/customer/notifications/read">${csrfField(csrf)}<button class="btn secondary small" type="submit">علامت‌گذاری همه به‌عنوان خوانده‌شده</button></form>`
  : emptyState('اعلانی ندارید')}</div>`;
}

export function profilePage({ csrf, user, error = '' }) {
  return `<div class="card"><h2 class="section">👤 حساب من: ${esc(user.name)}</h2>
  ${error ? `<div class="alert alert-err" role="alert">${esc(error)}</div>` : ''}
  <p class="hint">ایمیل: ${esc(user.email)} • نقش: ${esc(user.role)}</p>
  <form method="post" action="/profile/password">${csrfField(csrf)}
  <div class="formgrid">
    ${field('رمز عبور فعلی', '<input type="password" name="current_password" required autocomplete="current-password">')}
    ${field('رمز عبور جدید (حداقل ۸ حرف)', '<input type="password" name="new_password" required minlength="8" autocomplete="new-password">')}
    ${field('تکرار رمز جدید', '<input type="password" name="new_password2" required minlength="8" autocomplete="new-password">')}
  </div>
  <label style="font-weight:400"><input type="checkbox" name="logout_all" value="1" style="width:auto"> خروج از همه دستگاه‌ها (نشست‌های دیگر باطل شود)</label><br><br>
  <button class="btn" type="submit">تغییر رمز عبور</button></form></div>`;
}

export function seriesResultPage({ created, skipped, seriesId }) {
  return `<div class="card"><h2 class="section">💉 نتیجه ساخت سری واکسن (شماره سری: ${digits(seriesId)})</h2>
  <div class="alert alert-ok">✅ ${digits(created.length)} رخداد با موفقیت ساخته شد.</div>
  ${created.length ? `<ul>${created.map(a => `<li>${esc(fmtJalali(a.starts_at, { withTime: true }))} — ${esc(a.reason || '')}</li>`).join('')}</ul>` : ''}
  ${skipped.length ? `<div class="alert alert-err">⚠️ ${digits(skipped.length)} رخداد به‌عنوان استثنا رد شد:<ul>${skipped.map(s => `<li>${esc(s.message)} (تاریخ: ${esc(s.date)})</li>`).join('')}</ul></div>` : ''}
  <p class="hint">برای لغو یک رخداد، از فهرست نوبت‌ها همان نوبت را لغو کنید؛ برای لغو کل سری از دکمه زیر استفاده کنید.</p></div>`;
}

export function notFoundPage() {
  return `<div class="card">${emptyState('صفحه یافت نشد (404)', 'ممکن است دسترسی شما به این داده مجاز نباشد یا نشانی تغییر کرده باشد.')}</div>`;
}
export { apptTitle };

// ---------- ویزارد نصب چندمرحله‌ای ----------
// مراحل: ۱) بررسی پیش‌نیازها ۲) کلینیک و مدیر ۳) تنظیمات نوبت‌دهی ۴) داده نمونه و تأیید
// بدون JavaScript همه مراحل نمایش داده می‌شوند (fallback)؛ با JavaScript یک مرحله در هر زمان.
export function installWizard({ settings, checks = [], error = '', values = {}, step = 1 }) {
  const v = (k, d = '') => esc(values[k] ?? d);
  const criticalFail = checks.some(c => !c.ok);
  const STEPS = ['بررسی پیش‌نیازها', 'کلینیک و مدیر', 'تنظیمات نوبت‌دهی', 'داده نمونه و تأیید'];
  const current = Math.min(Math.max(Number(step) || 1, 1), STEPS.length);
  const checkRows = checks.map(c => `<tr><td>${c.ok ? (c.warn ? '⚠️' : '✅') : '❌'}</td><td>${esc(c.label)}</td><td class="hint">${esc(c.detail)}</td></tr>`).join('');
  const numField = (name, label, val, min, max, hint = '') => `<div class="fld"><label>${esc(label)}</label><input type="number" name="${name}" value="${v(name, val)}" min="${min}" max="${max}" required>${hint ? `<small class="hint">${esc(hint)}</small>` : ''}</div>`;
  const stepHead = STEPS.map((t, i) => `<li class="${i + 1 === current ? 'cur' : ''} ${i + 1 < current ? 'done' : ''}"><span>${i + 1}</span> ${esc(t)}</li>`).join('');
  const nav = (n) => `<div class="nav">${n > 1 ? `<button type="button" class="btn2" data-prev>← مرحله قبل</button>` : '<span></span>'}${n < STEPS.length ? `<button type="button" class="btn" data-next${n === 1 && criticalFail ? ' disabled' : ''}>مرحله بعد →</button>` : '<button type="submit" class="btn">پایان نصب و ایجاد کلینیک</button>'}</div>`;
  return `<!DOCTYPE html><html lang="fa" dir="rtl"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>ویزارد نصب سامانه</title><style>
body{font-family:'Vazirmatn',Tahoma,sans-serif;background:#f4f6f5;display:flex;justify-content:center;padding:20px;color:#1f2937;margin:0}
.card{background:#fff;border-radius:16px;padding:26px;max-width:680px;width:100%;box-shadow:0 2px 14px rgba(0,0,0,.06)}
h1{font-size:20px;margin:0 0 6px}.hint{color:#6b7280;font-size:12px}
ol.steps{list-style:none;padding:0;display:flex;flex-wrap:wrap;gap:8px;margin:16px 0;font-size:13px}
ol.steps li{background:#f3f4f6;border-radius:999px;padding:6px 12px;color:#6b7280}
ol.steps li.cur{background:#0f766e;color:#fff}ol.steps li.done{background:#d1fae5;color:#065f46}
ol.steps span{display:inline-block;width:20px;height:20px;line-height:20px;text-align:center;border-radius:50%;background:rgba(255,255,255,.3);margin-left:4px}
.fld{margin:10px 0}label{display:block;font-size:13px;font-weight:600;margin:10px 0 4px}
input[type=text],input:not([type]),input[type=email],input[type=password],input[type=number]{width:100%;box-sizing:border-box;padding:10px;border:1px solid #e5e7eb;border-radius:10px;font-family:inherit}
table{width:100%;border-collapse:collapse;font-size:14px}td{padding:8px;border-bottom:1px solid #f1f5f9}
.err{background:#fee2e2;color:#7f1d1d;padding:10px;border-radius:10px;margin:10px 0}
.warn{background:#fef3c7;color:#92400e;padding:10px;border-radius:10px;margin:10px 0;font-size:13px}
.nav{display:flex;justify-content:space-between;gap:10px;margin-top:20px}
.btn,.btn2{padding:11px 18px;border:0;border-radius:10px;font-family:inherit;cursor:pointer;font-size:14px}
.btn{background:#0f766e;color:#fff}.btn:disabled{background:#9ca3af;cursor:not-allowed}.btn2{background:#e5e7eb;color:#1f2937}
.chk{font-weight:400;display:flex;gap:8px;align-items:flex-start;margin:10px 0}
body.js .step:not(.on){display:none}
</style></head>
<body><main class="card"><h1>🔧 ویزارد نصب ${esc(settings?.app_name || 'سامانه کلینیک')}</h1>
<p class="hint">این ویزارد فقط پیش از نصب فعال است و پس از تکمیل غیرفعال می‌شود. رمز مدیر را قوی انتخاب کنید.</p>
<ol class="steps">${stepHead}</ol>
${error ? `<div class="err" role="alert">${esc(error)}</div>` : ''}
<form method="post" action="/install">
<section class="step ${current === 1 ? 'on' : ''}" data-step="1">
  <h2 style="font-size:16px">مرحله ۱ — بررسی پیش‌نیازها</h2>
  <table>${checkRows}</table>
  ${criticalFail ? '<div class="err">یک یا چند پیش‌نیاز اجباری برقرار نیست. پس از رفع آن صفحه را تازه کنید.</div>' : '<div class="warn" style="background:#d1fae5;color:#065f46">همه پیش‌نیازهای اجباری برقرار است.</div>'}
  ${checks.some(c => c.warn) ? '<div class="warn">هشدار: کلید APP_KEY تنظیم نشده است. نصب ادامه دارد، اما توصیه می‌شود آن را در cPanel تعیین کنید.</div>' : ''}
  ${nav(1)}
</section>
<section class="step ${current === 2 ? 'on' : ''}" data-step="2">
  <h2 style="font-size:16px">مرحله ۲ — کلینیک و حساب مدیر</h2>
  <div class="fld"><label>نام کلینیک *</label><input type="text" name="clinic_name" required maxlength="120" value="${v('clinic_name', 'کلینیک دامپزشکی مهر')}"></div>
  <div class="fld"><label>نام مدیر *</label><input type="text" name="admin_name" required maxlength="100" value="${v('admin_name', 'مدیر کلینیک')}"></div>
  <div class="fld"><label>ایمیل مدیر *</label><input type="email" name="admin_email" required dir="ltr" value="${v('admin_email')}"></div>
  <div class="fld"><label>رمز عبور مدیر * (حداقل ۸ حرف)</label><input type="password" name="admin_password" required minlength="8" autocomplete="new-password"></div>
  <div class="fld"><label>تکرار رمز عبور *</label><input type="password" name="admin_password2" required minlength="8" autocomplete="new-password"></div>
  ${nav(2)}
</section>
<section class="step ${current === 3 ? 'on' : ''}" data-step="3">
  <h2 style="font-size:16px">مرحله ۳ — تنظیمات نوبت‌دهی (قابل تغییر بعدی در پنل مدیریت)</h2>
  ${numField('default_visit_duration_min', 'مدت معمول ویزیت (دقیقه)', 30, 10, 120)}
  ${numField('default_break_min', 'استراحت بین ویزیت‌ها (دقیقه)', 5, 0, 60)}
  ${numField('daily_booking_limit', 'سقف رزرو روزانه هر مشتری', 2, 0, 50, 'فقط برای مشتریان اعمال می‌شود')}
  ${numField('weekly_booking_limit', 'سقف رزرو هفتگی هر مشتری', 5, 0, 200)}
  ${numField('unvisited_animals_cap', 'سقف حیوان ویزیت‌نشده برای افزودن توسط مشتری', 3, 0, 100)}
  ${numField('cancel_deadline_hours', 'مهلت لغو توسط مشتری (ساعت قبل از نوبت)', 2, 0, 72)}
  ${nav(3)}
</section>
<section class="step ${current === 4 ? 'on' : ''}" data-step="4">
  <h2 style="font-size:16px">مرحله ۴ — داده نمونه و تأیید نهایی</h2>
  <label class="chk"><input type="checkbox" name="seed_demo" value="1" ${values.seed_demo === undefined || values.seed_demo ? 'checked' : ''} style="width:auto"> بارگذاری داده نمونه (گونه‌ها، پزشکان، مشتری و حیوان نمونه) برای شروع سریع</label>
  <p class="hint">با داده نمونه، حساب‌های آزمایشی با رمزهای پیش‌فرض ساخته می‌شوند؛ پس از آزمایش، آن‌ها را غیرفعال یا حذف کنید. بدون داده نمونه، فقط حساب مدیر ساخته می‌شود.</p>
  <div class="warn">پس از دکمه پایان، کلینیک ایجاد و ویزارد قفل می‌شود.</div>
  ${nav(4)}
</section>
</form>
<script>
(function(){
  document.body.classList.add('js');
  var form = document.querySelector('form[action="/install"]');
  var sections = form.querySelectorAll('.step');
  var steps = document.querySelectorAll('ol.steps li');
  var cur = ${current};
  function show(n){ cur = n; for (var i=0;i<sections.length;i++){ sections[i].classList.toggle('on', i+1===n); }
    for (var j=0;j<steps.length;j++){ steps[j].classList.toggle('cur', j+1===n); steps[j].classList.toggle('done', j+1<n); }
    window.scrollTo(0,0); }
  form.addEventListener('click', function(e){
    var t = e.target;
    if (t.hasAttribute('data-next')) {
      var inputs = sections[cur-1].querySelectorAll('input,select,textarea');
      for (var k=0;k<inputs.length;k++){ if (!inputs[k].checkValidity()) { inputs[k].reportValidity(); return; } }
      show(cur+1);
    }
    if (t.hasAttribute('data-prev')) show(cur-1);
  });
  show(cur);
})();
</script>
</main></body></html>`;
}

// ---------- اکشن‌ها و ورک‌فلوها (پنل مدیریت) ----------
export function workflowsPage({ csrf, workflows = [], runs = [], error = '', triggers = {}, actions = {}, conditionKeys = {} }) {
  const trigTitle = (k) => triggers[k]?.title || k;
  const actionSlot = (n) => `<div class="card" style="background:#f9fafb;padding:12px;margin:8px 0">
    <strong>اکشن ${digits(n)}</strong>
    <div class="formgrid">
      ${field('نوع اکشن', select(`action_code_${n}`, ACTION_OPTIONS, n === 1 ? 'notify_customer' : ''))}
      ${field('عنوان اعلان', input(`action_title_${n}`, '', 'maxlength="200" placeholder="مثلاً: نوبت شما تأیید شد"'))}
    </div>
    ${field('متن پیام', textarea(`action_message_${n}`, '', 'rows="2" maxlength="1000" placeholder="مثلاً: نوبت حیوان «{animal_name}» در {appointment_date} ساعت {appointment_time} ثبت شد."'))}
  </div>`;
  const placeholders = 'متغیرهای قابل استفاده: {animal_name} {customer_name} {doctor_name} {actor_name} {appointment_date} {appointment_time} {status_fa} {expiry_date} {days_to_expiry} {kind_title} {clinic_name} {reason}';
  return `<div class="card"><h2 class="section">⚙️ اکشن‌ها و ورک‌فلوهای CRM</h2>
  <p class="hint">ورک‌فلو = <strong>رویداد</strong> (مثلاً «ثبت نوبت جدید») + <strong>شرط اختیاری</strong> + <strong>اکشن‌ها</strong> (ارسال اعلان یا ثبت لاگ). ورک‌فلوها پس از هر رویداد خودکار اجرا می‌شوند و خطای آن‌ها عملیات اصلی را متوقف نمی‌کند.</p>
  ${error ? `<div class="alert alert-err" role="alert">${esc(error)}</div>` : ''}
  <div class="tablewrap"><table><thead><tr><th>عنوان</th><th>رویداد</th><th>شرط</th><th>اکشن‌ها</th><th>اجرا</th><th>وضعیت</th><th>اقدام</th></tr></thead><tbody>
  ${workflows.length ? workflows.map(w => {
    const conds = JSON.parse(w.conditions_json || '[]');
    const acts = JSON.parse(w.actions_json || '[]');
    return `<tr><td>${esc(w.title)}</td><td>${esc(trigTitle(w.trigger_event))}</td>
    <td>${conds.length ? conds.map(c => `${esc(conditionKeys[c.key] || c.key)} ${c.op === 'neq' ? '≠' : c.op === 'contains' ? 'شامل' : '='} ${esc(c.value)}`).join('<br>') : '<span class="hint">همیشه</span>'}</td>
    <td>${acts.map(a => `${esc(actions[a.code]?.title || a.code)}`).join('<br>')}</td>
    <td>${digits(w.runs_count)}${w.last_run_at ? `<br><span class="hint">${esc(fmtJalali(w.last_run_at, { withTime: true }))}</span>` : ''}</td>
    <td>${w.is_active ? '✅ فعال' : '⛔ غیرفعال'}</td>
    <td><form method="post" action="/admin/workflows/${w.id}/toggle" style="display:inline">${csrfField(csrf)}<button class="btn small secondary" type="submit">${w.is_active ? 'غیرفعال' : 'فعال'}</button></form>
    <form method="post" action="/admin/workflows/${w.id}/delete" style="display:inline" onsubmit="return confirm('این ورک‌فلو حذف شود؟')">${csrfField(csrf)}<button class="btn small danger" type="submit">حذف</button></form></td></tr>`;
  }).join('') : '<tr><td colspan="7">' + emptyState('ورک‌فلویی تعریف نشده است') + '</td></tr>'}
  </tbody></table></div></div>

  <div class="card"><h2 class="section">➕ ورک‌فلو جدید</h2>
  <form method="post" action="/admin/workflows/new">${csrfField(csrf)}
    <div class="formgrid">
      ${field('عنوان ورک‌فلو *', input('title', '', 'required maxlength="120"'))}
      ${field('رویداد (زمان اجرا) *', select('trigger_event', EVENT_OPTIONS, 'appointment.confirmed'))}
      ${field('شرط (اختیاری)', select('cond_key', CONDITION_OPTIONS, ''))}
      ${field('نوع مقایسه', select('cond_op', [{ value: 'eq', label: 'برابر باشد' }, { value: 'neq', label: 'برابر نباشد' }, { value: 'contains', label: 'شامل باشد' }], 'eq'))}
      ${field('مقدار شرط', input('cond_value', '', 'maxlength="100"'), 'مثلاً برای وضعیت: confirmed، برای نقش: customer')}
    </div>
    <p class="hint">${placeholders}</p>
    ${actionSlot(1)}${actionSlot(2)}
    <button class="btn" type="submit">ذخیره ورک‌فلو</button>
  </form></div>

  <div class="card"><h2 class="section">🧾 آخرین اجراها (۳۰ مورد)</h2>
  ${runs.length ? `<div class="tablewrap"><table><thead><tr><th>زمان</th><th>ورک‌فلو</th><th>رویداد</th><th>وضعیت</th><th>پیام</th></tr></thead><tbody>
  ${runs.map(r => `<tr><td>${esc(fmtJalali(r.created_at, { withTime: true }))}</td><td>${esc(r.workflow_title)}</td><td>${esc(trigTitle(r.trigger_event))}</td>
  <td>${r.status === 'success' ? '✅ موفق' : r.status === 'skipped' ? '⏭️ رد شد' : '❌ خطا'}</td><td>${esc(r.message)}</td></tr>`).join('')}</tbody></table></div>` : emptyState('هنوز ورک‌فلویی اجرا نشده است')}
  </div>`;
}

export function customerActivitiesCard({ csrf, customerId, activities = [] }) {
  const KIND = { call: '📞 تماس', message: '💬 پیام', note: '📝 یادداشت', followup: '🔔 پیگیری', meeting: '🤝 جلسه' };
  return `<div class="card"><h2 class="section">📇 فعالیت‌های CRM این مشتری</h2>
  ${activities.length ? `<ul>${activities.map(a => `<li><strong>${esc(KIND[a.kind] || a.kind)}</strong> — ${esc(a.subject)} <span class="hint">(${esc(fmtJalali(a.created_at, { withTime: true }))}${a.created_by_name ? '، ' + esc(a.created_by_name) : ''})</span>${a.body ? `<div class="hint">${esc(a.body)}</div>` : ''}</li>`).join('')}</ul>` : '<p class="hint">هنوز فعالیتی ثبت نشده است.</p>'}
  <form method="post" action="/admin/customers/${customerId}/activities">${csrfField(csrf)}
    <div class="formgrid">
      ${field('نوع', select('kind', [{ value: 'call', label: 'تماس' }, { value: 'message', label: 'پیام' }, { value: 'note', label: 'یادداشت' }, { value: 'followup', label: 'پیگیری' }, { value: 'meeting', label: 'جلسه' }], 'note'))}
      ${field('موضوع *', input('subject', '', 'required maxlength="150"'))}
    </div>
    ${field('شرح', textarea('body', '', 'rows="2" maxlength="1000"'))}
    <button class="btn small" type="submit">ثبت فعالیت</button>
  </form></div>`;
}
