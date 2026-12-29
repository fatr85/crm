// موتور اتوماسیون CRM: تریگر → شرط → اکشن، با اجرای واقعی، لاگ اجرا، تست خشک و صف تأخیر.
import { nowIso } from './util.js';
import { tehranDateStr, addDays } from './time.js';
import * as C from './crm.js';

// ---------- کاتالوگ تریگرها ----------
export const TRIGGERS = [
  {
    entity: 'contact', label: 'مخاطب', events: [
      { key: 'created', label: 'مخاطب جدید ایجاد شد' },
      { key: 'updated', label: 'مخاطب ویرایش شد' },
      { key: 'status_changed', label: 'وضعیت مخاطب تغییر کرد' },
    ],
  },
  {
    entity: 'lead', label: 'سرنخ', events: [
      { key: 'created', label: 'سرنخ جدید ثبت شد' },
      { key: 'updated', label: 'سرنخ ویرایش شد' },
      { key: 'status_changed', label: 'وضعیت سرنخ تغییر کرد' },
      { key: 'converted', label: 'سرنخ تبدیل شد' },
    ],
  },
  {
    entity: 'deal', label: 'معامله', events: [
      { key: 'created', label: 'معامله جدید ایجاد شد' },
      { key: 'updated', label: 'معامله ویرایش شد' },
      { key: 'stage_changed', label: 'مرحله معامله تغییر کرد' },
      { key: 'won', label: 'معامله برنده شد' },
      { key: 'lost', label: 'معامله از دست رفت' },
    ],
  },
  {
    entity: 'task', label: 'وظیفه', events: [
      { key: 'created', label: 'وظیفه جدید ایجاد شد' },
      { key: 'completed', label: 'وظیفه انجام شد' },
      { key: 'overdue', label: 'وظیفه از موعد گذشته' },
    ],
  },
  {
    entity: 'appointment', label: 'نوبت', events: [
      { key: 'created', label: 'نوبت ثبت شد' },
      { key: 'confirmed', label: 'نوبت تأیید شد' },
      { key: 'cancelled', label: 'نوبت لغو شد' },
      { key: 'done', label: 'نوبت انجام شد' },
      { key: 'no_show', label: 'عدم حضور بیمار' },
    ],
  },
  {
    entity: 'animal', label: 'حیوان', events: [
      { key: 'created', label: 'حیوان جدید ثبت شد' },
      { key: 'visited', label: 'حیوان ویزیت شد' },
    ],
  },
  {
    entity: 'customer', label: 'مشتری', events: [
      { key: 'created', label: 'مشتری جدید ثبت شد' },
    ],
  },
  {
    entity: 'customer_activity', label: 'فعالیت مشتری', events: [
      { key: 'created', label: 'فعالیت/یادداشت مشتری ثبت شد' },
    ],
  },
  {
    entity: 'medical_record', label: 'پرونده پزشکی', events: [
      { key: 'created', label: 'ویزیت/پرونده پزشکی ثبت شد' },
    ],
  },
  {
    entity: 'insurance', label: 'مدرک دامی (بیمه/شناسنامه)', events: [
      { key: 'expiring', label: 'نزدیک شدن انقضا (روزانه با Cron)' },
    ],
  },
  {
    entity: 'doctor', label: 'پزشک', events: [
      { key: 'created', label: 'پزشک جدید ثبت شد' },
    ],
  },
];

export const ENTITY_LABEL = Object.fromEntries(TRIGGERS.map(t => [t.entity, t.label]));
export const TRIGGER_KEYS = Object.fromEntries(TRIGGERS.map(t => [t.entity, t.events.map(e => `${t.entity}.${e.key}`)]));
export function allTriggerOptions() {
  return TRIGGERS.flatMap(t => t.events.map(e => ({ value: `${t.entity}.${e.key}`, label: `${t.label}: ${e.label}`, entity: t.entity })));
}
export function triggerLabel(key) {
  return allTriggerOptions().find(o => o.value === key)?.label || key;
}

export const OPERATORS = {
  eq: 'برابر است با', neq: 'برابر نیست با', contains: 'شامل است', not_contains: 'شامل نیست',
  gt: 'بزرگ‌تر از', gte: 'بزرگ‌تر یا مساوی', lt: 'کوچک‌تر از', lte: 'کوچک‌تر یا مساوی',
  in: 'یکی از فهرست', not_in: 'هیچ‌کدام از فهرست', is_set: 'مقدار دارد', is_empty: 'خالی است', changed: 'تغییر کرده است',
};

export const FIELDS = {
  contact: [
    { key: 'name', label: 'نام', type: 'text' },
    { key: 'email', label: 'ایمیل', type: 'text' },
    { key: 'phone', label: 'تلفن', type: 'text' },
    { key: 'job_title', label: 'عنوان شغلی', type: 'text' },
    { key: 'company_id', label: 'شناسه شرکت', type: 'number' },
    { key: 'status', label: 'وضعیت', type: 'select', options: C.CONTACT_STATUS },
    { key: 'score', label: 'امتیاز', type: 'number' },
    { key: 'source', label: 'منبع', type: 'select', options: C.SOURCES },
    { key: 'owner_id', label: 'شناسه مسئول', type: 'number' },
  ],
  lead: [
    { key: 'name', label: 'نام', type: 'text' },
    { key: 'email', label: 'ایمیل', type: 'text' },
    { key: 'phone', label: 'تلفن', type: 'text' },
    { key: 'company_name', label: 'نام شرکت', type: 'text' },
    { key: 'status', label: 'وضعیت', type: 'select', options: C.LEAD_STATUS },
    { key: 'score', label: 'امتیاز', type: 'number' },
    { key: 'source', label: 'منبع', type: 'select', options: C.SOURCES },
    { key: 'owner_id', label: 'شناسه مسئول', type: 'number' },
  ],
  deal: [
    { key: 'title', label: 'عنوان', type: 'text' },
    { key: 'amount', label: 'مبلغ', type: 'number' },
    { key: 'status', label: 'وضعیت', type: 'select', options: C.DEAL_STATUS },
    { key: 'stage_id', label: 'شناسه مرحله', type: 'number' },
    { key: 'probability', label: 'احتمال (٪)', type: 'number' },
    { key: 'owner_id', label: 'شناسه مسئول', type: 'number' },
    { key: 'source', label: 'منبع', type: 'select', options: C.SOURCES },
    { key: 'expected_close', label: 'تاریخ بستن', type: 'date' },
  ],
  task: [
    { key: 'title', label: 'عنوان', type: 'text' },
    { key: 'status', label: 'وضعیت', type: 'select', options: C.TASK_STATUS },
    { key: 'priority', label: 'اولویت', type: 'select', options: C.TASK_PRIORITY },
    { key: 'assignee_id', label: 'شناسه مسئول', type: 'number' },
  ],
  appointment: [
    { key: 'status', label: 'وضعیت نوبت', type: 'select', options: { pending: 'در انتظار', confirmed: 'تأییدشده', done: 'انجام‌شده', cancelled: 'لغوشده', no_show: 'عدم حضور' } },
    { key: 'reason', label: 'علت مراجعه', type: 'text' },
    { key: 'doctor_id', label: 'شناسه پزشک', type: 'number' },
    { key: 'customer_id', label: 'شناسه مشتری', type: 'number' },
  ],
  animal: [
    { key: 'name', label: 'نام حیوان', type: 'text' },
    { key: 'is_visited', label: 'ویزیت‌شده', type: 'select', options: { 1: 'بله', 0: 'خیر' } },
  ],
  customer: [
    { key: 'name', label: 'نام', type: 'text' },
    { key: 'email', label: 'ایمیل', type: 'text' },
    { key: 'phone', label: 'تلفن', type: 'text' },
  ],
  customer_activity: [
    { key: 'kind', label: 'نوع', type: 'select', options: { call: 'تماس', message: 'پیام', note: 'یادداشت', followup: 'پیگیری', meeting: 'جلسه' } },
    { key: 'subject', label: 'موضوع', type: 'text' },
    { key: 'body', label: 'متن', type: 'text' },
    { key: 'customer_id', label: 'شناسه مشتری', type: 'number' },
  ],
  medical_record: [
    { key: 'title', label: 'عنوان', type: 'text' },
    { key: 'diagnosis', label: 'تشخیص', type: 'text' },
    { key: 'doctor_id', label: 'شناسه پزشک', type: 'number' },
    { key: 'animal_id', label: 'شناسه حیوان', type: 'number' },
  ],
  insurance: [
    { key: 'kind', label: 'نوع مدرک', type: 'select', options: { insurance: 'بیمه', passport: 'شناسنامه دامی' } },
    { key: 'expires_on', label: 'تاریخ انقضا', type: 'text' },
    { key: 'animal_id', label: 'شناسه حیوان', type: 'number' },
  ],
  doctor: [
    { key: 'name', label: 'نام', type: 'text' },
    { key: 'email', label: 'ایمیل', type: 'text' },
    { key: 'phone', label: 'تلفن', type: 'text' },
  ],
};

export const ACTION_CATALOG = {
  notify: {
    label: 'اعلان درون‌سامانه', hint: 'اعلان برای یک نقش یا یک کاربر مشخص',
    fields: [{ key: 'role', label: 'نقش گیرنده', type: 'role' }, { key: 'title', label: 'عنوان اعلان' }, { key: 'body', label: 'متن اعلان' }],
  },
  notify_customer: {
    label: 'اعلان به مشتریِ رکورد', hint: 'گیرنده از customer_id رکورد (نوبت/حیوان/پرونده/مدرک) خوانده می‌شود',
    fields: [{ key: 'title', label: 'عنوان اعلان' }, { key: 'body', label: 'متن اعلان' }],
  },
  notify_doctor: {
    label: 'اعلان به پزشکِ رکورد', hint: 'گیرنده از doctor_id رکورد خوانده می‌شود',
    fields: [{ key: 'title', label: 'عنوان اعلان' }, { key: 'body', label: 'متن اعلان' }],
  },
  notify_owner: {
    label: 'اعلان به مسئول رکورد', hint: 'اعلان برای owner_id همان رکورد',
    fields: [{ key: 'title', label: 'عنوان اعلان' }, { key: 'body', label: 'متن اعلان' }],
  },
  assign_owner: {
    label: 'انتساب مسئول', hint: 'مالک رکورد را تعیین می‌کند',
    fields: [{ key: 'user_id', label: 'کاربر', type: 'user' }],
  },
  set_field: {
    label: 'تغییر مقدار فیلد', hint: 'مثلاً وضعیت سرنخ یا امتیاز مخاطب',
    fields: [{ key: 'field', label: 'فیلد', type: 'field' }, { key: 'value', label: 'مقدار جدید' }],
  },
  create_task: {
    label: 'ایجاد وظیفه پیگیری', hint: 'وظیفه با مهلت نسبی برای مسئول رکورد',
    fields: [
      { key: 'title', label: 'عنوان وظیفه' }, { key: 'due_hours', label: 'مهلت (ساعت)', type: 'number' },
      { key: 'priority', label: 'اولویت', type: 'priority' }, { key: 'assignee', label: 'مسئول', type: 'user' },
    ],
  },
  add_tag: { label: 'افزودن برچسب', hint: 'برچسب به مخاطب/سرنخ/معامله می‌افزاید', fields: [{ key: 'name', label: 'نام برچسب' }] },
  log_activity: {
    label: 'ثبت یادداشت در تایم‌لاین', hint: 'یک فعالیت روی رکورد ثبت می‌کند',
    fields: [{ key: 'kind', label: 'نوع', type: 'activity_kind' }, { key: 'body', label: 'متن' }],
  },
  move_stage: { label: 'تغییر مرحله معامله', hint: 'فقط برای تریگر معامله', fields: [{ key: 'stage_id', label: 'مرحله مقصد', type: 'stage' }] },
  create_deal: {
    label: 'ایجاد معامله از مخاطب', hint: 'برای مخاطب/سرنخ، معامله می‌سازد',
    fields: [{ key: 'title', label: 'عنوان معامله' }, { key: 'amount', label: 'مبلغ', type: 'number' }, { key: 'stage_id', label: 'مرحله', type: 'stage' }],
  },
  webhook: {
    label: 'فراخوانی وب‌هوک (POST)', hint: 'ارسال JSON به یک آدرس اینترنتی؛ در صورت خطا تا ۵ بار با فاصله زمانی دوباره تلاش می‌شود',
    fields: [{ key: 'url', label: 'آدرس وب‌هوک' }, { key: 'retries', label: 'تعداد تلاش مجدد (۰-۵، پیش‌فرض ۲)', type: 'number' }],
  },
  wait: { label: 'تأخیر', hint: 'اکشن‌های بعدی پس از این مدت اجرا می‌شوند', fields: [{ key: 'minutes', label: 'مدت (دقیقه)', type: 'number' }] },
};

export const SETTABLE_FIELDS = {
  contact: {
    name: 'text', email: 'text', phone: 'text', job_title: 'text', status: 'contact_status', score: 'number', owner_id: 'user', company_id: 'number',
  },
  lead: {
    name: 'text', email: 'text', phone: 'text', company_name: 'text', status: 'lead_status', score: 'number', owner_id: 'user',
  },
  deal: {
    title: 'text', amount: 'amount', probability: 'number', owner_id: 'user', expected_close: 'date', loss_reason: 'text',
  },
  task: { title: 'text', status: 'task_status', priority: 'priority', assignee_id: 'user' },
  appointment: { status: 'appointment_status', reason: 'text' },
  animal: { name: 'text' },
  customer: { name: 'text', phone: 'text' },
};

export function actionFieldCatalog() {
  return ACTION_CATALOG;
}

// ---------- ابزارها ----------
function safeJson(str, fallback) {
  try { const v = JSON.parse(str); return v ?? fallback; } catch { return fallback; }
}
export function parseActions(str) { const a = safeJson(str, []); return Array.isArray(a) ? a : []; }
export function parseConditions(str) { const a = safeJson(str, []); return Array.isArray(a) ? a : []; }

function toComparable(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  const s = String(v).trim();
  const n = Number(s.replace(/[,٬\s]/g, ''));
  return Number.isFinite(n) && s !== '' && /^-?[\d.,٬\s]+$/.test(s) ? String(n) : s;
}

function compareValues(op, actual, expected) {
  const a = toComparable(actual), e = toComparable(expected);
  const an = Number(a), en = Number(e);
  const numeric = a !== '' && e !== '' && Number.isFinite(an) && Number.isFinite(en);
  switch (op) {
    case 'eq': return numeric ? an === en : a.toLowerCase() === e.toLowerCase();
    case 'neq': return numeric ? an !== en : a.toLowerCase() !== e.toLowerCase();
    case 'contains': return a.toLowerCase().includes(e.toLowerCase());
    case 'not_contains': return !a.toLowerCase().includes(e.toLowerCase());
    case 'gt': return numeric && an > en;
    case 'gte': return numeric && an >= en;
    case 'lt': return numeric && an < en;
    case 'lte': return numeric && an <= en;
    case 'in': return String(expected).split(',').map(s => s.trim().toLowerCase()).includes(a.toLowerCase());
    case 'not_in': return !String(expected).split(',').map(s => s.trim().toLowerCase()).includes(a.toLowerCase());
    case 'is_set': return a !== '' && a !== 'null' && a !== 'undefined';
    case 'is_empty': return a === '' || a === 'null' || a === 'undefined';
    case 'changed': return true; // در evaluateConditions با منطق جداگانه سنجیده می‌شود
    default: return false;
  }
}

export function conditionChanged(cond, entity, before) {
  if (!before) return false;
  const from = toComparable(before[cond.field]), to = toComparable(entity?.[cond.field]);
  return from !== to;
}

export function evaluateConditions(conditions, matchMode, entity, before = null) {
  if (!Array.isArray(conditions) || conditions.length === 0) return { pass: true, details: [] };
  const details = conditions.map(c => {
    const ok = c.op === 'changed'
      ? conditionChanged(c, entity, before)
      : compareValues(c.op, entity?.[c.field], c.value);
    return { ...c, ok };
  });
  const pass = matchMode === 'any' ? details.some(d => d.ok) : details.every(d => d.ok);
  return { pass, details };
}

export function renderTemplate(text, entity = {}) {
  return String(text ?? '').replace(/\{\{\s*([a-z_0-9]+)\s*\}\}/gi, (_, k) => {
    const v = entity?.[k];
    return v === null || v === undefined ? '' : String(v);
  }).slice(0, 1000);
}

function loadEntity(db, entityType, entityId) {
  const table = {
    contact: 'contacts', lead: 'leads', deal: 'deals', task: 'tasks', appointment: 'appointments',
    animal: 'animals', customer: 'users', customer_activity: 'customer_activities',
    medical_record: 'medical_records', insurance: 'insurances', doctor: 'users',
  }[entityType];
  if (!table || !entityId) return null;
  try {
    const extra = entityType === 'customer' ? ' AND role=\'customer\'' : entityType === 'doctor' ? ' AND role=\'doctor\'' : '';
    return db.prepare(`SELECT * FROM ${table} WHERE id=?${extra}`).get(Number(entityId)) || null;
  } catch { return null; }
}

function isPrivateHost(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (['localhost', '127.0.0.1', '0.0.0.0', '::1', 'metadata.google.internal'].includes(h)) return true;
  if (/^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(h)) return true;
  if (/^fc|^fd|^fe80/i.test(h.replace(/:/g, '')) && h.includes(':')) return true;
  return false;
}

export function validateWebhookUrl(raw) {
  let u;
  try { u = new URL(String(raw)); } catch { return { ok: false, error: 'آدرس وب‌هوک معتبر نیست.' }; }
  if (!['http:', 'https:'].includes(u.protocol)) return { ok: false, error: 'فقط آدرس http/https مجاز است.' };
  if (isPrivateHost(u.hostname)) return { ok: false, error: 'آدرس‌های داخلی/شبکه محلی برای وب‌هوک مجاز نیستند.' };
  return { ok: true, url: u.toString() };
}

// برای تست‌پذیری: امکان جایگزینی fetch در تست‌ها (پیش‌فرض همان fetch سراسری است)
let webhookFetch = (...args) => fetch(...args);
export function setWebhookFetch(fn) { webhookFetch = typeof fn === 'function' ? fn : (...args) => fetch(...args); }

async function callWebhook(url, payload) {
  const check = validateWebhookUrl(url);
  if (!check.ok) return { ok: false, error: check.error };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  try {
    const res = await webhookFetch(check.url, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'vet-clinic-crm-workflow/2' },
      body: JSON.stringify(payload), signal: ctrl.signal,
    });
    return { ok: res.ok, detail: `پاسخ وب‌هوک: ${res.status}` };
  } catch (e) {
    return { ok: false, error: `فراخوانی وب‌هوک ناموفق بود: ${e.name === 'AbortError' ? 'مهلت پاسخ تمام شد' : e.message}` };
  } finally { clearTimeout(timer); }
}

function recipientCustomerId(db, entity) {
  if (!entity) return null;
  if (entity.customer_id) return Number(entity.customer_id);
  if (entity.animal_id) {
    const row = db.prepare('SELECT customer_id FROM animals WHERE id=?').get(Number(entity.animal_id));
    return row?.customer_id ? Number(row.customer_id) : null;
  }
  return null;
}

function recipientDoctorId(db, entity, entityType) {
  if (!entity) return null;
  if (entity.doctor_id) return Number(entity.doctor_id);
  if (entityType === 'animal' && entity.id) {
    const row = db.prepare('SELECT doctor_id FROM medical_records WHERE animal_id=? ORDER BY id DESC LIMIT 1').get(Number(entity.id));
    return row?.doctor_id ? Number(row.doctor_id) : null;
  }
  return null;
}

function notifyRole(db, role, title, body) {
  const users = db.prepare('SELECT id FROM users WHERE role=? AND is_active=1 AND deleted_at IS NULL').all(role);
  for (const u of users) db.prepare('INSERT INTO notifications(user_id,title,body) VALUES(?,?,?)').run(u.id, String(title).slice(0, 200), String(body).slice(0, 1000));
  return users.length;
}

function coerceFieldValue(entityType, field, raw) {
  const kind = SETTABLE_FIELDS[entityType]?.[field];
  if (!kind) throw new Error(`تغییر فیلد «${field}» برای این موجودیت مجاز نیست.`);
  if (kind === 'number' || kind === 'user') {
    if (raw === '' || raw === null) return null;
    const n = Number(String(raw).replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))));
    if (!Number.isFinite(n)) throw new Error('مقدار عددی معتبر نیست.');
    return n;
  }
  if (kind === 'amount') return C.parseAmount(raw);
  if (kind === 'contact_status') { if (!C.CONTACT_STATUS[raw]) throw new Error('وضعیت مخاطب معتبر نیست.'); return raw; }
  if (kind === 'lead_status') { if (!C.LEAD_STATUS[raw]) throw new Error('وضعیت سرنخ معتبر نیست.'); return raw; }
  if (kind === 'task_status') { if (!C.TASK_STATUS[raw]) throw new Error('وضعیت وظیفه معتبر نیست.'); return raw; }
  if (kind === 'priority') { if (!C.TASK_PRIORITY[raw]) throw new Error('اولویت معتبر نیست.'); return raw; }
  if (kind === 'appointment_status') { if (!['pending', 'confirmed', 'done', 'cancelled', 'no_show'].includes(raw)) throw new Error('وضعیت نوبت معتبر نیست.'); return raw; }
  if (kind === 'date') {
    if (!raw) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(raw))) throw new Error('تاریخ باید به شکل YYYY-MM-DD باشد.');
    return String(raw);
  }
  return String(raw ?? '').slice(0, 1000);
}

const TABLE_OF = { contact: 'contacts', lead: 'leads', deal: 'deals', task: 'tasks', appointment: 'appointments', animal: 'animals', customer: 'users' };

function applySetField(db, entityType, entityId, field, value) {
  const table = TABLE_OF[entityType];
  if (!table) throw new Error('موجودیت پشتیبانی نمی‌شود.');
  const v = coerceFieldValue(entityType, field, value);
  const hasUpdatedAt = !['task', 'appointment'].includes(entityType);
  db.prepare(`UPDATE ${table} SET ${field}=?${hasUpdatedAt ? ', updated_at=?' : ''} WHERE id=?`)
    .run(...(hasUpdatedAt ? [v, nowIso(), Number(entityId)] : [v, Number(entityId)]));
  return v;
}

function ownerOf(entityType, entity) {
  if (!entity) return null;
  if (entityType === 'task') return entity.assignee_id || entity.created_by || null;
  return entity.owner_id || entity.created_by || null;
}

// ---------- اجرای یک اکشن ----------
export async function executeAction(db, ctx, action, { dryRun = false } = {}) {
  const type = String(action?.type || '');
  const entity = ctx.entity || {};
  const entityType = ctx.entityType;
  const entityId = ctx.entityId;
  const actorId = ctx.actorId || null;
  const p = action.params || action;
  const t = (s) => renderTemplate(s, entity);
  if (!dryRun && !ACTION_CATALOG[type]) throw new Error(`اکشن ناشناخته: ${type}`);

  switch (type) {
    case 'notify': {
      const title = t(p.title) || 'اعلان اتوماسیون';
      const body = t(p.body) || '';
      if (dryRun) return { ok: true, detail: `شبیه‌سازی اعلان به ${p.role ? 'نقش «' + p.role + '»' : 'کاربر #' + (p.user_id || '?')}` };
      if (p.role && ['admin', 'doctor', 'customer', 'receptionist'].includes(p.role)) {
        const n = notifyRole(db, p.role, title, body);
        return { ok: true, detail: `اعلان برای ${n} کاربر نقش ${p.role} ثبت شد.` };
      }
      if (p.user_id) {
        db.prepare('INSERT INTO notifications(user_id,title,body) VALUES(?,?,?)').run(Number(p.user_id), title.slice(0, 200), body.slice(0, 1000));
        return { ok: true, detail: `اعلان برای کاربر #${p.user_id} ثبت شد.` };
      }
      return { ok: false, error: 'گیرنده اعلان مشخص نیست.' };
    }
    case 'notify_customer': {
      const uid = recipientCustomerId(db, entity);
      if (!uid) return { ok: false, error: 'مشتری مرتبط با این رکورد مشخص نیست؛ اعلان ارسال نشد.' };
      if (dryRun) return { ok: true, detail: `شبیه‌سازی اعلان به مشتری #${uid}` };
      db.prepare('INSERT INTO notifications(user_id,title,body) VALUES(?,?,?)')
        .run(uid, (t(p.title) || 'اعلان اتوماسیون').slice(0, 200), t(p.body).slice(0, 1000));
      return { ok: true, detail: `اعلان برای مشتری #${uid} ثبت شد.` };
    }
    case 'notify_doctor': {
      const uid = recipientDoctorId(db, entity, entityType);
      if (!uid) return { ok: false, error: 'پزشک مرتبط با این رکورد مشخص نیست؛ اعلان ارسال نشد.' };
      if (dryRun) return { ok: true, detail: `شبیه‌سازی اعلان به پزشک #${uid}` };
      db.prepare('INSERT INTO notifications(user_id,title,body) VALUES(?,?,?)')
        .run(uid, (t(p.title) || 'اعلان اتوماسیون').slice(0, 200), t(p.body).slice(0, 1000));
      return { ok: true, detail: `اعلان برای پزشک #${uid} ثبت شد.` };
    }
    case 'notify_owner': {
      const uid = ownerOf(entityType, entity);
      if (!uid) return { ok: false, error: 'مسئول رکورد مشخص نیست؛ اعلان ارسال نشد.' };
      if (dryRun) return { ok: true, detail: `شبیه‌سازی اعلان به مسئول رکورد (#${uid})` };
      db.prepare('INSERT INTO notifications(user_id,title,body) VALUES(?,?,?)')
        .run(uid, (t(p.title) || 'اعلان اتوماسیون').slice(0, 200), t(p.body).slice(0, 1000));
      return { ok: true, detail: `اعلان به مسئول رکورد (#${uid}) ارسال شد.` };
    }
    case 'assign_owner': {
      const uid = Number(p.user_id);
      if (!Number.isFinite(uid) || uid <= 0) return { ok: false, error: 'کاربر مقصد معتبر نیست.' };
      if (!db.prepare('SELECT id FROM users WHERE id=? AND deleted_at IS NULL').get(uid)) return { ok: false, error: 'کاربر مقصد یافت نشد.' };
      if (dryRun) return { ok: true, detail: `شبیه‌سازی انتساب به کاربر #${uid}` };
      if (['contact', 'lead', 'deal'].includes(entityType)) {
        db.prepare(`UPDATE ${TABLE_OF[entityType]} SET owner_id=?, updated_at=? WHERE id=?`).run(uid, nowIso(), entityId);
      } else if (entityType === 'task') {
        db.prepare('UPDATE tasks SET assignee_id=? WHERE id=?').run(uid, entityId);
      } else return { ok: false, error: 'این موجودیت مسئول قابل انتساب ندارد.' };
      return { ok: true, detail: `مسئول رکورد به کاربر #${uid} تغییر کرد.` };
    }
    case 'set_field': {
      const field = String(p.field || '');
      if (dryRun) return { ok: true, detail: `شبیه‌سازی تغییر ${field} به «${t(p.value)}»` };
      const v = applySetField(db, entityType, entityId, field, t(p.value));
      C.addActivity(db, { entityType, entityId, kind: 'system', body: `اتوماسیون «${ctx.workflowName || ''}» مقدار ${field} را به «${v}» تغییر داد.`, actorId });
      return { ok: true, detail: `فیلد ${field} به «${v}» تغییر کرد.` };
    }
    case 'create_task': {
      const hours = Math.max(0, Math.min(24 * 365, Number(p.due_hours) || 24));
      const dueAt = new Date(Date.now() + hours * 3600 * 1000).toISOString();
      const assignee = Number(p.assignee) || ownerOf(entityType, entity) || null;
      const title = t(p.title) || 'پیگیری اتوماسیون';
      if (dryRun) return { ok: true, detail: `شبیه‌سازی ایجاد وظیفه «${title}» با مهلت ${hours} ساعت` };
      const id = C.createTask(db, {
        title, due_at: dueAt, priority: C.TASK_PRIORITY[p.priority] ? p.priority : 'normal',
        entity_type: entityType, entity_id: entityId, assignee_id: assignee,
      }, actorId);
      return { ok: true, detail: `وظیفه #${id} با مهلت ${hours} ساعت ساخته شد.` };
    }
    case 'add_tag': {
      const name = t(p.name).trim();
      if (!name) return { ok: false, error: 'نام برچسب خالی است.' };
      if (dryRun) return { ok: true, detail: `شبیه‌سازی افزودن برچسب «${name}»` };
      C.addTag(db, { entityType, entityId, name });
      return { ok: true, detail: `برچسب «${name}» افزوده شد.` };
    }
    case 'log_activity': {
      if (dryRun) return { ok: true, detail: `شبیه‌سازی ثبت یادداشت: ${t(p.body).slice(0, 80)}` };
      C.addActivity(db, { entityType, entityId, kind: C.ACTIVITY_KIND[p.kind] ? p.kind : 'note', body: t(p.body) || 'اتوماسیون اجرا شد.', actorId });
      return { ok: true, detail: 'یادداشت در تایم‌لاین ثبت شد.' };
    }
    case 'move_stage': {
      if (entityType !== 'deal') return { ok: false, error: 'این اکشن فقط برای معامله است.' };
      const stageId = Number(p.stage_id);
      if (!Number.isFinite(stageId)) return { ok: false, error: 'مرحله مقصد معتبر نیست.' };
      if (dryRun) return { ok: true, detail: `شبیه‌سازی انتقال به مرحله #${stageId}` };
      const res = C.moveDealStage(db, entityId, stageId, actorId);
      return { ok: true, detail: `مرحله به «${res.stage.name}» تغییر کرد.` };
    }
    case 'create_deal': {
      if (!['contact', 'lead'].includes(entityType)) return { ok: false, error: 'این اکشن فقط برای مخاطب یا سرنخ است.' };
      const title = t(p.title) || `${entity.name || 'معامله'} — اتوماسیون`;
      const amount = Number(String(p.amount || 0).replace(/[^\d.]/g, '')) || 0;
      if (dryRun) return { ok: true, detail: `شبیه‌سازی ایجاد معامله «${title}»` };
      const id = C.createDeal(db, {
        title, amount, stage_id: p.stage_id ? Number(p.stage_id) : undefined,
        contact_id: entityType === 'contact' ? entityId : null,
        lead_id: entityType === 'lead' ? entityId : null,
        owner_id: ownerOf(entityType, entity), source: 'automation',
      }, actorId);
      return { ok: true, detail: `معامله #${id} ایجاد شد.` };
    }
    case 'webhook': {
      const url = t(p.url);
      if (dryRun) return { ok: true, detail: `شبیه‌سازی فراخوانی وب‌هوک ${url}` };
      const check = validateWebhookUrl(url);
      if (!check.ok) return { ok: false, error: check.error };
      const res = await callWebhook(url, {
        workflow: ctx.workflowName, trigger: ctx.triggerKey, entityType, entityId,
        entity: Object.fromEntries(Object.entries(entity).filter(([k]) => !['password_hash'].includes(k))),
        at: nowIso(),
      });
      return res.ok ? { ok: true, detail: res.detail } : { ok: false, error: res.error, retryable: true };
    }
    case 'wait': {
      const minutes = Math.max(1, Math.min(60 * 24 * 30, Number(p.minutes) || 10));
      return { ok: true, detail: `تأخیر ${minutes} دقیقه‌ای`, waitMinutes: minutes };
    }
    default:
      return { ok: false, error: `نوع اکشن «${type}» پشتیبانی نمی‌شود.` };
  }
}

// ---------- تلاش مجدد وب‌هوک ----------
// هر اکشن وب‌هوک می‌تواند param.retries (۰ تا ۵، پیش‌فرض ۲) داشته باشد. شکست شبکه‌ای/غیر‌۲xx
// با تأخیر پلکانی در workflow_queue دوباره صف می‌شود؛ خطای اعتبارسنجی آدرس (SSRF) تکرار نمی‌شود.
export function webhookRetryLimit(action) {
  const raw = Number(action?.params?.retries ?? action?.retries);
  const n = Number.isFinite(raw) ? Math.trunc(raw) : 2;
  return Math.max(0, Math.min(5, n));
}

export function retryBackoffMinutes(attempt) {
  return [2, 10, 30, 60, 120][Math.min(Math.max(attempt, 1) - 1, 4)];
}

function scheduleWebhookRetry(db, { wf, entityType, entityId, action, attempt, error }) {
  if (attempt > webhookRetryLimit(action)) return null;
  const delay = retryBackoffMinutes(attempt);
  const executeAt = new Date(Date.now() + delay * 60000).toISOString();
  const info = db.prepare(`INSERT INTO workflow_queue(workflow_id,entity_type,entity_id,actions_json,execute_at,attempts,last_error)
    VALUES(?,?,?,?,?,?,?)`).run(
    wf?.id ?? null, entityType, Number(entityId), JSON.stringify([action]), executeAt,
    attempt, String(error || '').slice(0, 500));
  return { id: Number(info.lastInsertRowid), delay, nextAttempt: attempt + 1, maxAttempts: webhookRetryLimit(action) + 1 };
}

// ---------- اجرای ورک‌فلو ----------
function insertRun(db, wf, triggerKey, entityType, entityId, status, log, startedAt) {
  const finished = nowIso();
  const duration = Math.max(0, new Date(finished) - new Date(startedAt));
  const info = db.prepare(`INSERT INTO workflow_runs(workflow_id,workflow_name,trigger_key,entity_type,entity_id,status,log_json,started_at,finished_at,duration_ms)
    VALUES(?,?,?,?,?,?,?,?,?,?)`).run(
    wf?.id ?? null, wf?.name ?? '', triggerKey, entityType || '', entityId ? Number(entityId) : null,
    status, JSON.stringify(log).slice(0, 20000), startedAt, finished, duration);
  return Number(info.lastInsertRowid);
}

export async function runWorkflow(db, wf, { entityType, entityId, event = '', before = null, actorId = null, dryRun = false, retryAttempt = 1 } = {}) {
  const started = nowIso();
  const entity = loadEntity(db, entityType, entityId);
  if (!entity) {
    const runId = insertRun(db, wf, `${entityType}.${event}`, entityType, entityId, 'failed', [{ step: 'load', ok: false, error: 'رکورد موردنظر یافت نشد.' }], started);
    return { ok: false, runId, log: [{ step: 'load', ok: false, error: 'رکورد موردنظر یافت نشد.' }] };
  }
  const conditions = parseConditions(wf.conditions_json);
  const evalRes = evaluateConditions(conditions, wf.match_mode || 'all', entity, before);
  const log = [{ step: 'conditions', ok: evalRes.pass, detail: evalRes.pass ? 'شرط‌ها برقرار است.' : 'شرط‌ها برقرار نیست.', details: evalRes.details }];
  if (!evalRes.pass && !dryRun) {
    const runId = insertRun(db, wf, `${entityType}.${event}`, entityType, entityId, 'skipped', log, started);
    return { ok: false, skipped: true, runId, log };
  }

  const actions = parseActions(wf.actions_json);
  const attempt = Math.max(1, Number(retryAttempt) || 1);
  const retryableFailures = [];
  if (!dryRun) {
    // اگر اکشن wait دیده شود، اجرای بقیه اکشن‌ها به صف می‌رود
    for (let i = 0; i < actions.length; i++) {
      const a = actions[i];
      if (a?.type === 'wait') {
        const minutes = Math.max(1, Math.min(60 * 24 * 30, Number(a?.params?.minutes ?? a?.minutes) || 10));
        log.push({ step: `action:${i + 1}`, action: 'wait', ok: true, detail: `تأخیر ${minutes} دقیقه؛ ${actions.length - i - 1} اکشن در صف قرار گرفت.` });
        const executeAt = new Date(Date.now() + minutes * 60000).toISOString();
        db.prepare(`INSERT INTO workflow_queue(workflow_id,entity_type,entity_id,actions_json,execute_at) VALUES(?,?,?,?,?)`)
          .run(wf.id, entityType, Number(entityId), JSON.stringify(actions.slice(i + 1)), executeAt);
        const runId = insertRun(db, wf, `${entityType}.${event}`, entityType, entityId, 'success', log, started);
        db.prepare('UPDATE workflow_queue SET run_id=? WHERE id=(SELECT MAX(id) FROM workflow_queue)').run(runId);
        db.prepare('UPDATE workflows SET run_count=run_count+1, last_run_at=? WHERE id=?').run(nowIso(), wf.id);
        return { ok: true, runId, queued: actions.length - i - 1, log };
      }
      try {
        const res = await executeAction(db, { db, entity, entityType, entityId, actorId, workflowName: wf.name, triggerKey: `${entityType}.${event}`, workflow: wf }, a, { dryRun: false });
        log.push({ step: `action:${i + 1}`, action: a?.type, ok: res.ok, detail: res.detail || '', error: res.error || '' });
        if (!res.ok && res.retryable) retryableFailures.push({ action: a, error: res.error });
      } catch (e) {
        log.push({ step: `action:${i + 1}`, action: a?.type, ok: false, error: String(e.message || e) });
      }
    }
  } else {
    for (let i = 0; i < actions.length; i++) {
      const a = actions[i];
      try {
        const res = await executeAction(db, { db, entity, entityType, entityId, actorId, workflowName: wf.name, triggerKey: `${entityType}.${event}`, workflow: wf }, a, { dryRun: true });
        log.push({ step: `action:${i + 1}`, action: a?.type, ok: res.ok, detail: res.detail || '', error: res.error || '' });
      } catch (e) {
        log.push({ step: `action:${i + 1}`, action: a?.type, ok: false, error: String(e.message || e) });
      }
    }
  }

  const actionLogs = log.filter(l => l.action);
  const okCount = actionLogs.filter(l => l.ok).length;
  let status = actionLogs.length === 0 ? 'success' : okCount === actionLogs.length ? 'success' : okCount === 0 ? 'failed' : 'partial';
  if (!dryRun && retryableFailures.length) {
    let scheduled = 0;
    for (const fail of retryableFailures) {
      const plan = scheduleWebhookRetry(db, { wf, entityType, entityId, action: fail.action, attempt, error: fail.error });
      if (plan) {
        scheduled++;
        log.push({ step: 'retry', action: 'webhook', ok: true, detail: `تلاش ${plan.nextAttempt} از ${plan.maxAttempts} در ${plan.delay} دقیقه دیگر صف شد.` });
      }
    }
    if (scheduled) status = status === 'success' ? 'partial' : status === 'failed' ? 'partial' : status;
  }
  const runId = insertRun(db, wf, `${entityType}.${event}`, entityType, entityId, dryRun ? 'dry_run' : status, log, started);
  if (!dryRun) {
    db.prepare('UPDATE workflows SET run_count=run_count+1, last_run_at=? WHERE id=?').run(nowIso(), wf.id);
  }
  return { ok: status === 'success', runId, status, log };
}

export async function trigger(db, { entityType, event, entityId, before = null, after = null, actor = null }) {
  const enabled = db.prepare("SELECT value FROM settings WHERE key='crm_workflows_enabled'").get();
  if (enabled && enabled.value === '0') return { runs: [] };
  const key = `${entityType}.${event}`;
  const wfs = db.prepare('SELECT * FROM workflows WHERE is_active=1 AND entity=? AND trigger_key=? ORDER BY id').all(entityType, key);
  const results = [];
  for (const wf of wfs) {
    try {
      results.push({ workflowId: wf.id, ...(await runWorkflow(db, wf, { entityType, entityId, event, before, actorId: actor?.id ?? null })) });
    } catch (e) {
      results.push({ workflowId: wf.id, ok: false, error: String(e.message || e) });
    }
  }
  return { runs: results };
}

// اجرای اکشن‌های صف‌شده (توسط Cron/بک‌گراند)
export async function runQueue(db, { limit = 50 } = {}) {
  const due = db.prepare("SELECT * FROM workflow_queue WHERE status='pending' AND execute_at<=? ORDER BY id LIMIT ?").all(nowIso(), Number(limit));
  let done = 0, failed = 0;
  for (const item of due) {
    const wfRow = db.prepare('SELECT * FROM workflows WHERE id=?').get(item.workflow_id);
    const wf = wfRow || { id: null, name: 'ورک‌فلو حذف‌شده' };
    const actions = safeJson(item.actions_json, []);
    const entity = loadEntity(db, item.entity_type, item.entity_id);
    const started = nowIso();
    const log = [{ step: 'queue', ok: true, detail: `اجرای ${actions.length} اکشن صف‌شده` }];
    const attempt = Number(item.attempts || 0) + 1;
    for (let i = 0; i < actions.length; i++) {
      try {
        const res = await executeAction(db, { db, entity: entity || {}, entityType: item.entity_type, entityId: item.entity_id, actorId: null, workflowName: wf.name, workflow: wf }, actions[i], { dryRun: false });
        log.push({ step: `queued:${i + 1}`, action: actions[i]?.type, ok: res.ok, detail: res.detail || '', error: res.error || '' });
        if (!res.ok && res.retryable) {
          const plan = scheduleWebhookRetry(db, { wf, entityType: item.entity_type, entityId: item.entity_id, action: actions[i], attempt, error: res.error });
          if (plan) log.push({ step: 'retry', action: 'webhook', ok: true, detail: `تلاش ${plan.nextAttempt} از ${plan.maxAttempts} در ${plan.delay} دقیقه دیگر صف شد.` });
        }
      } catch (e) {
        log.push({ step: `queued:${i + 1}`, action: actions[i]?.type, ok: false, error: String(e.message || e) });
      }
    }
    const bad = log.filter(l => l.action && !l.ok).length;
    const status = bad === 0 ? 'success' : bad === log.filter(l => l.action).length ? 'failed' : 'partial';
    insertRun(db, wf, `queue.${item.entity_type}`, item.entity_type, item.entity_id, status, log, started);
    db.prepare("UPDATE workflow_queue SET status=?, attempts=attempts+1 WHERE id=?").run(bad ? 'failed' : 'done', item.id);
    bad ? failed++ : done++;
  }
  return { processed: due.length, done, failed };
}

// ---------- مدیریت صف تأخیر/تلاش مجدد (برای پنل مدیر) ----------
export function listQueue(db, { status = 'pending', limit = 100 } = {}) {
  const where = ["1=1"]; const params = [];
  if (['pending', 'done', 'failed'].includes(status)) { where.push('qu.status=?'); params.push(status); }
  return db.prepare(`SELECT qu.*, w.name AS workflow_name FROM workflow_queue qu
    LEFT JOIN workflows w ON w.id=qu.workflow_id WHERE ${where.join(' AND ')}
    ORDER BY qu.execute_at, qu.id LIMIT ?`).all(...params, Number(limit));
}

export function queueStats(db) {
  const rows = db.prepare("SELECT status, COUNT(*) c FROM workflow_queue GROUP BY status").all();
  const out = { pending: 0, done: 0, failed: 0, due: 0 };
  for (const r of rows) out[r.status] = r.c;
  out.due = db.prepare("SELECT COUNT(*) c FROM workflow_queue WHERE status='pending' AND execute_at<=?").get(nowIso()).c;
  return out;
}

export function retryQueueItem(db, id) {
  const item = db.prepare('SELECT * FROM workflow_queue WHERE id=?').get(Number(id));
  if (!item) throw new Error('آیتم صف یافت نشد.');
  db.prepare("UPDATE workflow_queue SET status='pending', execute_at=?, last_error='' WHERE id=?").run(new Date(Date.now() - 1000).toISOString(), Number(id));
  return item;
}

export function cancelQueueItem(db, id) {
  const info = db.prepare("UPDATE workflow_queue SET status='failed', last_error='لغو دستی توسط مدیر' WHERE id=? AND status='pending'").run(Number(id));
  return Number(info.changes || 0) > 0;
}

// ---------- هشدار انقضای بیمه/شناسنامه دامی (روزانه با Cron) ----------
// برای هر مدرک نزدیک به انقضا رویداد insurance.expiring اجرا می‌شود؛ اجرای هر مدرک
// در هر روز میلادی فقط یک‌بار (بر اساس workflow_runs) تا اعلان تکراری ساخته نشود.
export async function runInsuranceReminders(db, settings, { actorId = null, now = new Date() } = {}) {
  const days = Math.max(0, Math.min(365, Number(settings?.insurance_remind_days) || 30));
  const today = tehranDateStr(now);
  const limit = addDays(today, days);
  const utcDay = now.toISOString().slice(0, 10);
  const rows = db.prepare(`SELECT i.*, a.name AS animal_name, a.customer_id, u.name AS customer_name
    FROM insurances i JOIN animals a ON a.id=i.animal_id JOIN users u ON u.id=a.customer_id
    WHERE i.expires_on IS NOT NULL AND i.expires_on >= ? AND i.expires_on <= ? AND a.deleted_at IS NULL
    ORDER BY i.expires_on`).all(today, limit);
  let run = 0, errors = 0, deduped = 0;
  for (const r of rows) {
    const seen = db.prepare(`SELECT 1 FROM workflow_runs WHERE trigger_key='insurance.expiring' AND entity_id=?
      AND substr(created_at,1,10)=? LIMIT 1`).get(r.id, utcDay);
    if (seen) { deduped++; continue; }
    try {
      const res = await trigger(db, { entityType: 'insurance', event: 'expiring', entityId: r.id, actor: actorId ? { id: actorId } : null });
      if (res.runs.length) run += res.runs.length;
    } catch (e) { errors++; console.error('insurance reminder failed', e.message); }
  }
  return { candidates: rows.length, run, errors, deduped };
}

// تست خشک برای دکمه «اجرای آزمایشی»
export async function dryRunWorkflow(db, wf, { entityType, entityId, before = null, actorId = null } = {}) {
  return runWorkflow(db, wf, { entityType, entityId, before, actorId, dryRun: true });
}

export function pruneRuns(db, keep = 2000) {
  const c = db.prepare('SELECT COUNT(*) c FROM workflow_runs').get().c;
  if (c <= keep) return 0;
  const cut = db.prepare('SELECT id FROM workflow_runs ORDER BY id DESC LIMIT 1 OFFSET ?').get(keep - 1);
  const info = db.prepare('DELETE FROM workflow_runs WHERE id<?').run(cut?.id || 1);
  return Number(info.changes || 0);
}

// ---------- اعتبارسنجی ورودی فرم ----------
export function validateWorkflowInput(form, { entityTypes = null } = {}) {
  const name = String(form.name || '').trim();
  if (name.length < 3) return { error: 'نام ورک‌فلو لازم است (حداقل ۳ حرف).' };
  const entity = String(form.entity || '').trim();
  if (!TRIGGER_KEYS[entity]) return { error: 'نوع موجودیت تریگر معتبر نیست.' };
  if (entityTypes && !entityTypes.includes(entity)) return { error: 'این موجودیت پشتیبانی نمی‌شود.' };
  const triggerKey = String(form.trigger_key || '').trim();
  if (!TRIGGER_KEYS[entity].includes(triggerKey)) return { error: 'تریگر انتخاب‌شده با موجودیت هم‌خوان نیست.' };
  const conditions = parseConditions(form.conditions_json);
  if (!Array.isArray(conditions) || conditions.length > 20) return { error: 'تعداد شرط‌ها باید حداکثر ۲۰ باشد.' };
  const allowedFields = new Set((FIELDS[entity] || []).map(f => f.key));
  for (const c of conditions) {
    if (!c || typeof c !== 'object') return { error: 'شرط نامعتبر است.' };
    if (!allowedFields.has(String(c.field || ''))) return { error: `فیلد شرط «${c.field}» برای این موجودیت مجاز نیست.` };
    if (!OPERATORS[c.op]) return { error: 'عملگر شرط نامعتبر است.' };
  }
  const actions = parseActions(form.actions_json);
  if (!Array.isArray(actions) || actions.length === 0) return { error: 'حداقل یک اکشن لازم است.' };
  if (actions.length > 20) return { error: 'تعداد اکشن‌ها باید حداکثر ۲۰ باشد.' };
  const cleanActions = [];
  for (const a of actions) {
    if (!a || !ACTION_CATALOG[a.type]) return { error: 'نوع اکشن نامعتبر است.' };
    const params = a.params && typeof a.params === 'object' ? a.params : {};
    const out = {};
    for (const f of ACTION_CATALOG[a.type].fields) out[f.key] = String(params[f.key] ?? '').slice(0, 500);
    if (a.type === 'webhook') {
      const chk = validateWebhookUrl(out.url);
      if (!chk.ok) return { error: chk.error };
    }
    if (a.type === 'set_field' && !SETTABLE_FIELDS[entity]?.[out.field]) {
      return { error: `فیلد «${out.field || '—'}» برای تغییر مجاز نیست.` };
    }
    if (a.type === 'move_stage' && entity !== 'deal') return { error: 'اکشن تغییر مرحله فقط برای معامله مجاز است.' };
    if (a.type === 'create_deal' && !['contact', 'lead'].includes(entity)) return { error: 'اکشن ایجاد معامله فقط برای مخاطب یا سرنخ مجاز است.' };
    cleanActions.push({ type: a.type, params: out });
  }
  return {
    workflow: {
      name: name.slice(0, 120),
      description: String(form.description || '').slice(0, 500),
      entity, trigger_key: triggerKey,
      match_mode: form.match_mode === 'any' ? 'any' : 'all',
      conditions_json: JSON.stringify(conditions.map(c => ({ field: String(c.field), op: String(c.op), value: String(c.value ?? '').slice(0, 300) }))),
      actions_json: JSON.stringify(cleanActions),
      is_active: form.is_active ? 1 : (form.is_active === undefined ? 1 : 0),
    },
  };
}

// ---------- قالب‌های آماده ----------
export const TEMPLATES = [
  {
    key: 'lead_welcome', name: 'خوش‌آمد سرنخ تازه', entity: 'lead', trigger_key: 'lead.created',
    description: 'برای هر سرنخ جدید: اعلان به مسئول، وظیفه تماس اولیه ۲۴ ساعته و یادداشت در تایم‌لاین.',
    match_mode: 'all', conditions: [],
    actions: [
      { type: 'notify_owner', params: { title: 'سرنخ تازه: {{name}}', body: 'سرنخ جدیدی ثبت شد. تا ۲۴ ساعت آینده تماس اولیه بگیرید.' } },
      { type: 'create_task', params: { title: 'تماس اولیه با {{name}}', due_hours: '24', priority: 'high', assignee: '' } },
      { type: 'log_activity', params: { kind: 'system', body: 'ورک‌فلو خوش‌آمد سرنخ اجرا شد.' } },
    ],
  },
  {
    key: 'lead_qualified_deal', name: 'ساخت معامله از سرنخ واجد شرایط', entity: 'lead', trigger_key: 'lead.status_changed',
    description: 'وقتی وضعیت سرنخ «واجد شرایط» می‌شود، معامله ساخته و به مسئول اطلاع داده می‌شود.',
    match_mode: 'all',
    conditions: [{ field: 'status', op: 'eq', value: 'qualified' }],
    actions: [
      { type: 'create_deal', params: { title: 'معامله {{name}}', amount: '0', stage_id: '' } },
      { type: 'notify_owner', params: { title: 'سرنخ واجد شرایط: {{name}}', body: 'معامله جدید از این سرنخ ساخته شد؛ مرحله اول را بررسی کنید.' } },
      { type: 'add_tag', params: { name: 'سرنخ واجد شرایط' } },
    ],
  },
  {
    key: 'high_value_deal', name: 'معامله با مبلغ بالا', entity: 'deal', trigger_key: 'deal.created',
    description: 'معامله‌های بالای ۵۰ میلیون: اعلان به مدیران و وظیفه پیگیری فوری.',
    match_mode: 'all',
    conditions: [{ field: 'amount', op: 'gte', value: '50000000' }],
    actions: [
      { type: 'notify', params: { role: 'admin', title: 'معامله بزرگ: {{title}}', body: 'مبلغ: {{amount}} — لطفاً شخصاً پیگیری کنید.' } },
      { type: 'create_task', params: { title: 'پیگیری معامله بزرگ: {{title}}', due_hours: '8', priority: 'high', assignee: '' } },
    ],
  },
  {
    key: 'deal_won_celebrate', name: 'ثبت موفقیت معامله برنده', entity: 'deal', trigger_key: 'deal.won',
    description: 'در برنده‌شدن معامله: اعلان به مدیران، برچسب «مشتری» و یادداشت تایم‌لاین.',
    match_mode: 'all', conditions: [],
    actions: [
      { type: 'notify', params: { role: 'admin', title: 'معامله برنده شد: {{title}}', body: 'مبلغ معامله: {{amount}}' } },
      { type: 'add_tag', params: { name: 'خریدار' } },
      { type: 'log_activity', params: { kind: 'system', body: 'معامله برنده شد و ورک‌فلو موفقیت اجرا شد.' } },
    ],
  },
  {
    key: 'deal_lost_reason', name: 'پیگیری معامله از دست‌رفته', entity: 'deal', trigger_key: 'deal.lost',
    description: 'برای معامله از دست‌رفته وظیفه بازبینی ۳ روزه و یادداشت دلیل ایجاد می‌شود.',
    match_mode: 'all', conditions: [],
    actions: [
      { type: 'create_task', params: { title: 'بازبینی معامله از دست‌رفته: {{title}}', due_hours: '72', priority: 'normal', assignee: '' } },
      { type: 'log_activity', params: { kind: 'system', body: 'دلیل از دست‌رفتن: {{loss_reason}}' } },
    ],
  },
  {
    key: 'contact_new_tag', name: 'برچسب‌گذاری مخاطب جدید', entity: 'contact', trigger_key: 'contact.created',
    description: 'هر مخاطب جدید برچسب «تازه» می‌گیرد و وظیفه آشنایی ساخته می‌شود.',
    match_mode: 'all', conditions: [],
    actions: [
      { type: 'add_tag', params: { name: 'تازه' } },
      { type: 'create_task', params: { title: 'آشنایی و تکمیل پروفایل {{name}}', due_hours: '48', priority: 'normal', assignee: '' } },
    ],
  },
  {
    key: 'appointment_done_followup', name: 'پیگیری پس از ویزیت', entity: 'appointment', trigger_key: 'appointment.done',
    description: 'پس از انجام ویزیت: وظیفه تماس پیگیری ۲۴ ساعته برای پذیرش و یادداشت در تایم‌لاین نوبت.',
    match_mode: 'all', conditions: [],
    actions: [
      { type: 'create_task', params: { title: 'تماس پیگیری حال حیوان پس از ویزیت #{{id}}', due_hours: '24', priority: 'normal', assignee: '' } },
      { type: 'log_activity', params: { kind: 'system', body: 'ویزیت انجام شد؛ ورک‌فلو پیگیری پس از ویزیت اجرا شد.' } },
    ],
  },
  {
    key: 'animal_new_welcome', name: 'خوش‌آمد حیوان جدید', entity: 'animal', trigger_key: 'animal.created',
    description: 'با ثبت پرونده حیوان جدید: برچسب «تازه» و یادداشت خوش‌آمد در پرونده.',
    match_mode: 'all', conditions: [],
    actions: [
      { type: 'add_tag', params: { name: 'تازه' } },
      { type: 'log_activity', params: { kind: 'system', body: 'پرونده {{name}} ساخته شد؛ پیام خوش‌آمد ثبت شد.' } },
    ],
  },
  {
    key: 'appointment_created_admins', name: 'اطلاع‌رسانی نوبت جدید به مدیران', entity: 'appointment', trigger_key: 'appointment.created',
    description: 'با ثبت هر نوبت: اعلان به مدیران و یادداشت در تایم‌لاین نوبت.',
    match_mode: 'all', conditions: [],
    actions: [
      { type: 'notify', params: { role: 'admin', title: 'نوبت جدید ثبت شد', body: 'نوبت #{{id}} برای حیوان «{{animal_name}}» ثبت شد.' } },
      { type: 'log_activity', params: { kind: 'system', body: 'نوبت جدید ثبت شد؛ اطلاع‌رسانی به مدیران انجام شد.' } },
    ],
  },
  {
    key: 'appointment_confirmed_customer', name: 'اطلاع‌رسانی تأیید نوبت به مشتری', entity: 'appointment', trigger_key: 'appointment.confirmed',
    description: 'وقتی نوبت تأیید می‌شود، به مشتریِ همان نوبت اعلان درون‌سامانه‌ای می‌رود.',
    match_mode: 'all', conditions: [],
    actions: [{ type: 'notify_customer', params: { title: 'نوبت شما تأیید شد', body: 'نوبت حیوان «{{animal_name}}» تأیید شد. لطفاً به‌موقع حاضر شوید.' } }],
  },
  {
    key: 'appointment_cancelled_customer', name: 'اطلاع‌رسانی لغو نوبت به مشتری', entity: 'appointment', trigger_key: 'appointment.cancelled',
    description: 'با لغو نوبت، مشتری اعلان می‌گیرد تا برای رزرو مجدد اقدام کند.',
    match_mode: 'all', conditions: [],
    actions: [{ type: 'notify_customer', params: { title: 'نوبت لغو شد', body: 'نوبت حیوان «{{animal_name}}» لغو شد. برای رزرو مجدد با کلینیک تماس بگیرید.' } }],
  },
  {
    key: 'medical_record_notify_customer', name: 'اطلاع‌رسانی ثبت ویزیت به مشتری', entity: 'medical_record', trigger_key: 'medical_record.created',
    description: 'پس از ثبت پرونده پزشکی، به مشتریِ حیوان اعلان و یادداشت در پرونده ثبت می‌شود.',
    match_mode: 'all', conditions: [],
    actions: [
      { type: 'notify_customer', params: { title: 'ویزیت جدید ثبت شد', body: 'برای حیوان شما ویزیت جدیدی ثبت شد. در صورت بروز مشکل با کلینیک تماس بگیرید.' } },
      { type: 'log_activity', params: { kind: 'system', body: 'پرونده پزشکی ثبت شد و به مشتری اطلاع داده شد.' } },
    ],
  },
  {
    key: 'insurance_expiry_alert', name: 'هشدار انقضای بیمه / شناسنامه دامی', entity: 'insurance', trigger_key: 'insurance.expiring',
    description: 'روزانه با Cron برای مدارک نزدیک انقضا: اعلان به مشتری و به مدیران (هر مدرک روزی یک‌بار).',
    match_mode: 'all', conditions: [],
    actions: [
      { type: 'notify_customer', params: { title: 'نزدیک شدن انقضای مدرک دامی', body: 'مدرک دامی شما به تاریخ {{expires_on}} منقضی می‌شود؛ برای تمدید اقدام کنید.' } },
      { type: 'notify', params: { role: 'admin', title: 'انقضای مدرک دامی', body: 'مدرک #{{id}} (حیوان {{animal_id}}) در تاریخ {{expires_on}} منقضی می‌شود.' } },
    ],
  },
  {
    key: 'task_overdue_alert', name: 'هشدار وظیفه عقب‌افتاده', entity: 'task', trigger_key: 'task.overdue',
    description: 'وظیفه از موعد گذشته: اعلان به مسئول و افزایش اولویت به فوری.',
    match_mode: 'all', conditions: [],
    actions: [
      { type: 'notify_owner', params: { title: 'وظیفه عقب‌افتاده: {{title}}', body: 'این وظیفه از موعد گذشته است؛ لطفاً امروز تعیین تکلیف کنید.' } },
      { type: 'set_field', params: { field: 'priority', value: 'high' } },
    ],
  },
  {
    key: 'appointment_cancelled_followup', name: 'پیگیری نوبت لغوشده', entity: 'appointment', trigger_key: 'appointment.cancelled',
    description: 'لغو نوبت: اطلاع به پذیرش و وظیفه تماس برای رزرو مجدد.',
    match_mode: 'all', conditions: [],
    actions: [
      { type: 'notify', params: { role: 'receptionist', title: 'نوبت لغو شد', body: 'نوبت #{{id}} لغو شد؛ برای رزرو مجدد تماس بگیرید.' } },
      { type: 'log_activity', params: { kind: 'system', body: 'نوبت لغو شد و ورک‌فلو پیگیری اجرا شد.' } },
    ],
  },
];

export function templateToWorkflow(tpl, overrides = {}) {
  return {
    name: tpl.name, description: tpl.description, entity: tpl.entity, trigger_key: tpl.trigger_key,
    match_mode: tpl.match_mode || 'all',
    conditions_json: JSON.stringify(tpl.conditions || []),
    actions_json: JSON.stringify(tpl.actions || []),
    is_active: 1, template_key: tpl.key, ...overrides,
  };
}

export function createWorkflow(db, data, actorId = null) {
  const triggerKey = data.trigger_key;
  const info = db.prepare(`INSERT INTO workflows(name,description,entity,trigger_key,conditions_json,match_mode,actions_json,is_active,template_key,created_by)
    VALUES(?,?,?,?,?,?,?,?,?,?)`).run(
    data.name, data.description || '', data.entity, triggerKey, data.conditions_json || '[]',
    data.match_mode === 'any' ? 'any' : 'all', data.actions_json || '[]',
    data.is_active ? 1 : 0, data.template_key || '', actorId);
  return Number(info.lastInsertRowid);
}

export function updateWorkflow(db, id, data) {
  db.prepare(`UPDATE workflows SET name=?,description=?,entity=?,trigger_key=?,conditions_json=?,match_mode=?,actions_json=?,is_active=?,updated_at=? WHERE id=?`)
    .run(data.name, data.description || '', data.entity, data.trigger_key, data.conditions_json || '[]',
      data.match_mode === 'any' ? 'any' : 'all', data.actions_json || '[]', data.is_active ? 1 : 0, nowIso(), Number(id));
  return Number(id);
}

export function listWorkflows(db) {
  return db.prepare(`SELECT w.*,
      (SELECT COUNT(*) FROM workflow_runs r WHERE r.workflow_id=w.id) AS runs_total,
      (SELECT COUNT(*) FROM workflow_runs r WHERE r.workflow_id=w.id AND r.status IN ('failed','partial')) AS runs_failed,
      (SELECT MAX(started_at) FROM workflow_runs r WHERE r.workflow_id=w.id) AS last_run
    FROM workflows w ORDER BY w.is_active DESC, w.id DESC`).all();
}

export function listRuns(db, { workflowId = null, status = '', limit = 100 } = {}) {
  const where = [], params = [];
  if (workflowId) { where.push('r.workflow_id=?'); params.push(Number(workflowId)); }
  if (status) { where.push('r.status=?'); params.push(status); }
  return db.prepare(`SELECT r.*, w.name AS wf_name FROM workflow_runs r LEFT JOIN workflows w ON w.id=r.workflow_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY r.id DESC LIMIT ?`).all(...params, Number(limit));
}

export function workflowStats(db) {
  const total = db.prepare('SELECT COUNT(*) c FROM workflows').get().c;
  const active = db.prepare('SELECT COUNT(*) c FROM workflows WHERE is_active=1').get().c;
  const runs24 = db.prepare("SELECT COUNT(*) c FROM workflow_runs WHERE started_at >= ?").get(new Date(Date.now() - 86400000).toISOString()).c;
  const failed24 = db.prepare("SELECT COUNT(*) c FROM workflow_runs WHERE started_at >= ? AND status IN ('failed','partial')").get(new Date(Date.now() - 86400000).toISOString()).c;
  return { total, active, runs24, failed24 };
}
