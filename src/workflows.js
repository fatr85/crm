// موتور اتوماسیون CRM: رویدادها (Triggers)، اکشن‌ها (Actions) و ورک‌فلوها.
// ورک‌فلو = رویداد + شرط‌ها (اختیاری) + ترتیب اکشن‌ها. اجرا فقط‌افزودنی و خطاپذیر است:
// خطای یک ورک‌فلو هرگز عملیات اصلی (مثلاً ثبت نوبت) را نمی‌شکند.
import { audit, notify } from './audit.js';
import { tehranDateStr, tehranParts, fmtJalali, addDays } from './time.js';

// ---------- کاتالوگ رویدادها ----------
export const TRIGGERS = {
  'appointment.created': { title: 'ثبت نوبت جدید', entity: 'appointment', desc: 'هنگام ساخت نوبت (تکی یا سری واکسن)' },
  'appointment.confirmed': { title: 'تأیید نوبت', entity: 'appointment', desc: 'تغییر «در انتظار تأیید» به «تأییدشده»' },
  'appointment.done': { title: 'انجام نوبت', entity: 'appointment', desc: 'تکمیل ویزت توسط پزشک' },
  'appointment.cancelled': { title: 'لغو نوبت', entity: 'appointment', desc: 'لغو نوبت (تکی، توسط مشتری یا لغو کل سری)' },
  'appointment.no_show': { title: 'عدم حضور به نوبت', entity: 'appointment', desc: 'ثبت «عدم حضور» برای نوبت' },
  'customer.created': { title: 'مشتری جدید', entity: 'user', desc: 'ثبت مشتری توسط پنل مدیریت/پذیرش' },
  'doctor.created': { title: 'پزشک جدید', entity: 'user', desc: 'ثبت پزشک توسط مدیر' },
  'animal.created': { title: 'حیوان جدید', entity: 'animal', desc: 'افزودن حیوان به پرونده مشتری' },
  'medical_record.created': { title: 'ثبت ویزیت / پرونده پزشکی', entity: 'medical_record', desc: 'ثبت بیماری/تشخیص توسط پزشک' },
  'vaccine.series_created': { title: 'ساخت سری واکسن', entity: 'appointment_series', desc: 'ساخت چند نوبت دوره‌ای واکسن' },
  'vaccine.series_cancelled': { title: 'لغو سری واکسن', entity: 'appointment_series', desc: 'لغو کل سری واکسن' },
  'customer.activity_created': { title: 'ثبت اقدام / یادداشت مشتری', entity: 'customer_activity', desc: 'تماس، پیام، یادداشت یا پیگیری روی پرونده مشتری' },
  'insurance.expiring': { title: 'نزدیک شدن انقضای بیمه / شناسنامه دامی', entity: 'insurance', desc: 'روزانه از طریق Cron برای مدارک نزدیک به انقضا' },
};

// ---------- کاتالوگ اکشن‌ها ----------
export const ACTIONS = {
  notify_customer: { title: 'ارسال اعلان درون‌سامانه‌ای به مشتری', target: 'customer', fields: ['title', 'message'] },
  notify_doctor: { title: 'ارسال اعلان درون‌سامانه‌ای به پزشک نوبت', target: 'doctor', fields: ['title', 'message'] },
  notify_admins: { title: 'ارسال اعلان درون‌سامانه‌ای به همه مدیران', target: 'admins', fields: ['title', 'message'] },
  audit_log: { title: 'ثبت رویداد در لاگ ممیزی', target: 'audit', fields: ['audit_action', 'importance', 'message'] },
};

export const CONDITION_KEYS = {
  status: 'وضعیت نوبت',
  role: 'نقش کاربر',
  actor_role: 'نقش کاربر ایجادکننده',
  is_visited: 'ویزیت‌شده بودن حیوان (1/0)',
  species_id: 'شناسه گونه حیوان',
  interval_type: 'نوع بازه واکسن',
  days_to_expiry: 'روزهای باقی‌مانده تا انقضای مدرک',
  kind: 'نوع مدرک (insurance / passport)',
  first_visit: 'اولین ویزیت حیوان (1/0)',
};

const STATUS_FA = { pending: 'در انتظار تأیید', confirmed: 'تأییدشده', done: 'انجام‌شده', cancelled: 'لغوشده', no_show: 'عدم حضور' };
const IMPORTANCES = ['low', 'medium', 'high'];

// ---------- ورک‌فلوهای پیش‌فرض (فقط یک‌بار و فقط اگر جدول خالی باشد) ----------
export const DEFAULT_WORKFLOWS = [
  {
    title: 'اطلاع‌رسانی نوبت جدید به مدیران',
    trigger_event: 'appointment.created',
    conditions: [],
    actions: [
      { code: 'notify_admins', title: 'نوبت جدید ثبت شد', message: 'نوبت جدیدی برای حیوان «{animal_name}» (مشتری {customer_name}) توسط {actor_name} ثبت شد — {appointment_date} ساعت {appointment_time}.' },
      { code: 'audit_log', audit_action: 'workflow.appointment_created', importance: 'medium', message: 'نوبت #{entity_id} برای حیوان «{animal_name}» ثبت شد' },
    ],
  },
  {
    title: 'اطلاع‌رسانی تأیید نوبت به مشتری',
    trigger_event: 'appointment.confirmed',
    conditions: [],
    actions: [
      { code: 'notify_customer', title: 'نوبت شما تأیید شد', message: 'نوبت حیوان «{animal_name}» در تاریخ {appointment_date} ساعت {appointment_time} تأیید شد. لطفاً به‌موقع حضور یابید.' },
    ],
  },
  {
    title: 'اطلاع‌رسانی لغو نوبت به مشتری',
    trigger_event: 'appointment.cancelled',
    conditions: [],
    actions: [
      { code: 'notify_customer', title: 'نوبت لغو شد', message: 'نوبت حیوان «{animal_name}» در تاریخ {appointment_date} ساعت {appointment_time} لغو شد. برای رزرو مجدد به کلینیک مراجعه کنید.' },
    ],
  },
  {
    title: 'پیگیری پس از اولین ویزیت',
    trigger_event: 'medical_record.created',
    conditions: [{ key: 'first_visit', op: 'eq', value: '1' }],
    actions: [
      { code: 'notify_customer', title: 'ثبت اولین ویزیت', message: 'برای حیوان «{animal_name}» اولین ویزیت توسط دکتر {doctor_name} ثبت شد. در صورت بروز مشکل با کلینیک تماس بگیرید.' },
    ],
  },
  {
    title: 'هشدار انقضای بیمه / شناسنامه دامی',
    trigger_event: 'insurance.expiring',
    conditions: [],
    actions: [
      { code: 'notify_customer', title: 'نزدیک شدن انقضای مدرک دامی', message: 'مدرک {kind_title} حیوان «{animal_name}» به تاریخ {expiry_date} ({days_to_expiry} روز دیگر) منقضی می‌شود.' },
      { code: 'notify_admins', title: 'انقضای مدرک دامی', message: 'مدرک {kind_title} حیوان «{animal_name}» (مشتری {customer_name}) نزدیک انقضا است: {expiry_date}.' },
    ],
  },
];

// ---------- قالب‌رسانی: جایگذاری {کلید} از زمینه رویداد ----------
export function renderTemplate(tpl, ctx = {}) {
  return String(tpl ?? '').replace(/\{([a-z_][a-z0-9_]*)\}/gi, (m, k) => (ctx[k] === undefined || ctx[k] === null ? '' : String(ctx[k])));
}

function daysUntil(dateStr) {
  const target = Date.parse(dateStr + 'T12:00:00Z');
  const today = Date.parse(tehranDateStr(new Date()) + 'T12:00:00Z');
  if (isNaN(target) || isNaN(today)) return null;
  return Math.round((target - today) / 86400000);
}

// زمینه مشترک برای همه رویدادها؛ کلیدهایی مثل {animal_name} در پیام‌ها به این نام‌ها وابسته‌اند.
export function buildContext(entity = {}, extra = {}, settings = {}) {
  const ctx = { clinic_name: settings.clinic_name || '', ...entity, ...extra };
  if (ctx.status && STATUS_FA[ctx.status]) ctx.status_fa = STATUS_FA[ctx.status];
  if (ctx.starts_at) {
    try {
      ctx.appointment_date = fmtJalali(ctx.starts_at);
      const p = tehranParts(new Date(ctx.starts_at));
      ctx.appointment_time = `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
    } catch { /* تاریخ نامعتبر = بدون تکمیل زمینه */ }
  }
  if (ctx.expires_on) {
    try {
      ctx.expiry_date = fmtJalali(ctx.expires_on + 'T12:00:00Z');
      ctx.days_to_expiry = daysUntil(ctx.expires_on);
    } catch { /* تاریخ نامعتبر */ }
  }
  return ctx;
}

export function matchesConditions(conditions, ctx) {
  if (!Array.isArray(conditions)) return true;
  for (const c of conditions) {
    const key = String(c?.key || '').trim();
    if (!key) continue;
    const actual = String(ctx[key] ?? '');
    const expected = String(c?.value ?? '');
    const op = c?.op || 'eq';
    if (op === 'eq' && actual !== expected) return false;
    if (op === 'neq' && actual === expected) return false;
    if (op === 'contains' && !actual.includes(expected)) return false;
  }
  return true;
}

function recordRun(db, workflowId, event, entityType, entityId, status, message, ctx) {
  try {
    db.prepare(`INSERT INTO workflow_runs(workflow_id,trigger_event,entity_type,entity_id,status,message,context_json)
      VALUES(?,?,?,?,?,?,?)`).run(workflowId, event, entityType, entityId ?? null, status, String(message).slice(0, 500), JSON.stringify(ctx).slice(0, 2000));
    if (status !== 'skipped')
      db.prepare('UPDATE workflows SET runs_count=runs_count+1, last_run_at=? WHERE id=?').run(new Date().toISOString(), workflowId);
  } catch (e) {
    console.error('workflow run log failed:', e.message);
  }
}

function runAction(db, action, ctx, meta) {
  const code = String(action?.code || '');
  if (!ACTIONS[code]) throw new Error(`اکشن نامعتبر: ${code}`);
  const title = renderTemplate(String(action.title || 'اعلان سامانه'), ctx).slice(0, 200);
  const message = renderTemplate(String(action.message || ''), ctx).slice(0, 1000);
  if (code === 'notify_customer') {
    const uid = ctx.customer_id;
    if (!uid) throw new Error('مشتریی برای ارسال اعلان در زمینه رویداد وجود ندارد');
    notify(db, uid, title, message);
  } else if (code === 'notify_doctor') {
    const uid = ctx.doctor_id;
    if (!uid) throw new Error('پزشکی برای ارسال اعلان در زمینه رویداد وجود ندارد');
    notify(db, uid, title, message);
  } else if (code === 'notify_admins') {
    const admins = db.prepare("SELECT id FROM users WHERE role='admin' AND is_active=1 AND deleted_at IS NULL").all();
    if (!admins.length) throw new Error('مدیر فعالی برای ارسال اعلان وجود ندارد');
    for (const a of admins) notify(db, a.id, title, message);
  } else if (code === 'audit_log') {
    const act = renderTemplate(String(action.audit_action || `workflow.${meta.event}`), ctx).slice(0, 120);
    const importance = IMPORTANCES.includes(action.importance) ? action.importance : 'low';
    audit(db, {
      actor: meta.actor ?? null, action: act, entityType: meta.entityType || '', entityId: meta.entityId ?? null,
      ip: meta.ip || '', importance,
      after: { workflow: meta.workflowTitle || '', message: renderTemplate(String(action.message || ''), ctx).slice(0, 500) },
    });
  }
}

// اجرای همه ورک‌فلوهای فعال یک رویداد. خروجی: تعداد اجرا/رد/خطا.
export function runWorkflows(db, settings, { event, entity = {}, actor = null, ip = '', extra = {} } = {}) {
  const out = { run: 0, skipped: 0, errors: 0 };
  if (String(settings?.workflow_enabled ?? '1') === '0') return out;
  if (!TRIGGERS[event]) return out;
  let rows = [];
  try { rows = db.prepare('SELECT * FROM workflows WHERE trigger_event=? AND is_active=1 ORDER BY id').all(event); }
  catch { return out; }
  const ctx = buildContext(entity, extra, settings);
  const entityType = TRIGGERS[event].entity;
  const entityId = entity?.id ?? null;
  for (const wf of rows) {
    let conditions = [], actions = [];
    try { conditions = JSON.parse(wf.conditions_json || '[]'); actions = JSON.parse(wf.actions_json || '[]'); } catch { continue; }
    if (!Array.isArray(actions) || !actions.length) continue;
    if (!matchesConditions(conditions, ctx)) {
      recordRun(db, wf.id, event, entityType, entityId, 'skipped', 'شرط‌های ورک‌فلو برقرار نبود', ctx);
      out.skipped++;
      continue;
    }
    try {
      for (const a of actions) runAction(db, a, ctx, { actor, ip, entityType, entityId, workflowTitle: wf.title, event });
      recordRun(db, wf.id, event, entityType, entityId, 'success', `${actions.length} اکشن اجرا شد`, ctx);
      out.run++;
    } catch (e) {
      recordRun(db, wf.id, event, entityType, entityId, 'error', e.message || 'خطای ناشناخته', ctx);
      out.errors++;
    }
  }
  return out;
}

// نسخه یک‌روزه: برای رویدادهای زمان‌بندی‌شده (مثل انقضای بیمه) که نباید در روز تکراری اجرا شوند.
export function runWorkflowsOncePerDay(db, settings, opts = {}) {
  const { event, entity = {} } = opts;
  const today = tehranDateStr(new Date());
  try {
    const dup = db.prepare(`SELECT 1 FROM workflow_runs WHERE trigger_event=? AND entity_id=? AND status='success'
      AND substr(datetime(created_at,'+210 minutes'),1,10)=? LIMIT 1`).get(event, entity?.id ?? null, today);
    if (dup) return { run: 0, skipped: 0, errors: 0, deduped: true };
  } catch { /* ادامه به اجرا */ }
  return runWorkflows(db, settings, opts);
}

// ---------- اعتبارسنجی فرم ساخت ورک‌فلو (از پنل مدیریت) ----------
export function parseWorkflowForm(form = {}) {
  const title = String(form.title || '').trim().slice(0, 120);
  const trigger = String(form.trigger_event || '');
  if (!title) return { error: 'عنوان ورک‌فلو لازم است.' };
  if (!TRIGGERS[trigger]) return { error: 'رویداد انتخاب‌شده معتبر نیست.' };
  const conditions = [];
  const ck = String(form.cond_key || '').trim();
  if (ck) {
    if (!CONDITION_KEYS[ck]) return { error: 'شرط انتخاب‌شده معتبر نیست.' };
    const op = ['eq', 'neq', 'contains'].includes(form.cond_op) ? form.cond_op : 'eq';
    const value = String(form.cond_value ?? '').trim().slice(0, 100);
    if (value === '') return { error: 'مقدار شرط را وارد کنید.' };
    conditions.push({ key: ck, op, value });
  }
  const actions = [];
  for (const n of [1, 2]) {
    const code = String(form[`action_code_${n}`] || '').trim();
    if (!code) continue;
    if (!ACTIONS[code]) return { error: `اکشن ${n} معتبر نیست.` };
    const aTitle = String(form[`action_title_${n}`] || '').trim().slice(0, 200);
    const message = String(form[`action_message_${n}`] || '').trim().slice(0, 1000);
    if (!message) return { error: `متن پیام اکشن ${n} لازم است.` };
    const action = { code, title: aTitle || 'اعلان سامانه', message };
    if (code === 'audit_log') { action.audit_action = `workflow.${trigger}`; action.importance = 'low'; }
    actions.push(action);
  }
  if (!actions.length) return { error: 'حداقل یک اکشن انتخاب کنید.' };
  return { title, trigger_event: trigger, conditions, actions };
}

// ---------- هشدار انقضای مدارک دامی (بیمه/شناسنامه) — از Cron روزانه ----------
export function runInsuranceReminders(db, settings) {
  const days = Math.max(0, Math.min(365, Number(settings?.insurance_remind_days) || 30));
  const today = tehranDateStr(new Date());
  const limit = addDays(today, days);
  const rows = db.prepare(`SELECT i.id, i.kind, i.expires_on, i.provider, a.id AS animal_id, a.name AS animal_name, a.customer_id,
      u.name AS customer_name FROM insurances i JOIN animals a ON a.id=i.animal_id JOIN users u ON u.id=a.customer_id
      WHERE i.expires_on IS NOT NULL AND i.expires_on >= ? AND i.expires_on <= ? AND a.deleted_at IS NULL`).all(today, limit);
  let run = 0, errors = 0, deduped = 0;
  for (const r of rows) {
    const res = runWorkflowsOncePerDay(db, settings, {
      event: 'insurance.expiring',
      entity: { id: r.id, animal_id: r.animal_id, animal_name: r.animal_name, customer_id: r.customer_id, customer_name: r.customer_name, expires_on: r.expires_on, kind: r.kind, kind_title: r.kind === 'passport' ? 'شناسنامه دامی' : 'بیمه', provider: r.provider },
    });
    run += res.run || 0; errors += res.errors || 0; if (res.deduped) deduped++;
  }
  return { candidates: rows.length, run, errors, deduped };
}

// ---------- صفحه مدیریت ورک‌فلوها ----------
export const EVENT_OPTIONS = Object.entries(TRIGGERS).map(([value, t]) => ({ value, label: t.title }));
export const ACTION_OPTIONS = [{ value: '', label: '— بدون اکشن —' }, ...Object.entries(ACTIONS).map(([value, a]) => ({ value, label: a.title }))];
export const CONDITION_OPTIONS = [{ value: '', label: '— بدون شرط —' }, ...Object.entries(CONDITION_KEYS).map(([value, label]) => ({ value, label }))];
export const STATUS_OPTIONS = STATUS_FA;
