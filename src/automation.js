// موتور اتوماتیک‌سازی (Workflow Engine): رویداد → شرط → اکشن.
// اکشن‌های همگام در همان رویداد اصلی اجرا می‌شوند؛ خطای پیام‌رسان یا ورک‌فلو
// هرگز عملیات اصلی (رزرو/ثبت پرونده) را متوقف نمی‌کند.
import { getSettings } from './db.js';
import { audit, notify } from './audit.js';
import { isCapabilityEnabled } from './capabilities.js';
import { sendMessengerText } from './messenger.js';

export const TRIGGER_EVENTS = [
  { event: 'appointment.booked', label: 'ثبت نوبت جدید', entity: 'appointment', hint: 'هنگام ثبت نوبت توسط هر نقش' },
  // alias برای ورک‌فلو‌های نسخه قبلی؛ هر دو نام به یک رویداد متصل می‌شوند.
  { event: 'appointment.created', label: 'ثبت نوبت جدید (created؛ سازگاری)', entity: 'appointment', hint: 'نام قدیمی رویداد ثبت نوبت' },
  { event: 'appointment.confirmed', label: 'تأیید نوبت', entity: 'appointment', hint: 'هنگامی که نوبت تأیید می‌شود' },
  { event: 'appointment.cancelled', label: 'لغو نوبت', entity: 'appointment', hint: 'هنگام لغو نوبت' },
  { event: 'appointment.done', label: 'انجام نوبت', entity: 'appointment', hint: 'هنگام ثبت انجام‌شدن نوبت' },
  { event: 'appointment.no_show', label: 'عدم حضور', entity: 'appointment', hint: 'هنگام ثبت عدم حضور' },
  { event: 'animal.created', label: 'ثبت حیوان جدید', entity: 'animal', hint: 'هنگام افزودن حیوان به پروفایل مشتری' },
  { event: 'animal.visited', label: 'نخستین ویزیت حیوان', entity: 'animal', hint: 'هنگام نخستین ویزیت حیوان' },
  { event: 'customer.created', label: 'ثبت مشتری جدید', entity: 'customer', hint: 'هنگام ثبت حساب مشتری جدید' },
  { event: 'medical.created', label: 'ثبت ویزیت/تشخیص', entity: 'medical', hint: 'هنگام ثبت رکورد پزشکی جدید' },
];
const EVENT_MAP = Object.fromEntries(TRIGGER_EVENTS.map(e => [e.event, e]));
const EVENT_GROUPS = {
  'appointment.booked': ['appointment.booked', 'appointment.created'],
  'appointment.created': ['appointment.booked', 'appointment.created'],
};
function eventGroup(event) { return EVENT_GROUPS[event] || [event]; }

const TARGET_OPTIONS = [
  { value: 'customer', label: 'مشتری مربوطه' }, { value: 'doctor', label: 'پزشک مربوطه' },
  { value: 'admin', label: 'همه مدیران' }, { value: 'receptionist', label: 'همه پذیرش' },
  { value: 'creator', label: 'ایجادکننده رویداد' }, { value: 'role:doctor', label: 'نقش: پزشک' },
];
export const ACTION_TYPES = [
  {
    type: 'notify', label: 'ارسال اعلان درون‌سامانه‌ای',
    desc: 'ارسال پیام به کاربر مرتبط',
    configSchema: [
      { name: 'target', label: 'گیرنده', type: 'select', options: TARGET_OPTIONS },
      { name: 'title', label: 'عنوان اعلان', type: 'text', placeholder: 'مثلاً: یادآوری نوبت' },
      { name: 'body', label: 'متن اعلان', type: 'textarea', placeholder: 'متغیرها: {{animal.name}}، {{customer.name}}، {{doctor.name}}، {{appointment.starts_at}}' },
    ],
  },
  {
    type: 'reminder', label: 'ثبت یادآوری درون‌سامانه‌ای',
    desc: 'ثبت یک یادآوری برای پیگیری یا واکسن',
    configSchema: [
      { name: 'target', label: 'گیرنده یادآوری', type: 'select', options: TARGET_OPTIONS },
      { name: 'title', label: 'عنوان یادآوری', type: 'text', placeholder: 'یادآوری پیگیری' },
      { name: 'body', label: 'متن یادآوری', type: 'textarea', placeholder: 'مثلاً: پیگیری وضعیت {{animal.name}}' },
    ],
  },
  {
    type: 'todo', label: 'ایجاد کار (Todo)',
    desc: 'ایجاد یک کار قابل پیگیری برای کاربر مقصد',
    configSchema: [
      { name: 'target', label: 'مسئول کار', type: 'select', options: TARGET_OPTIONS },
      { name: 'title', label: 'عنوان کار', type: 'text', placeholder: 'پیگیری مشتری تازه' },
      { name: 'body', label: 'توضیحات', type: 'textarea', placeholder: 'شرح کار' },
      { name: 'due_at', label: 'موعد کار (شمسی، اختیاری)', type: 'text', placeholder: '1405/10/06' },
    ],
  },
  {
    type: 'audit', label: 'ثبت در لاگ ممیزی',
    desc: 'ثبت یک رخداد در لاگ فعالیت‌ها',
    configSchema: [
      { name: 'importance', label: 'اهمیت', type: 'select', options: [
        { value: 'low', label: 'کم' }, { value: 'medium', label: 'متوسط' }, { value: 'high', label: 'بالا' }] },
      { name: 'message', label: 'پیام لاگ', type: 'textarea', placeholder: 'متن رخداد؛ متغیرها مجازند' },
    ],
  },
  {
    type: 'set_appointment_status', label: 'تغییر وضعیت نوبت',
    desc: 'تغییر خودکار وضعیت نوبت (فقط برای رویدادهای نوبت)',
    configSchema: [
      { name: 'status', label: 'وضعیت جدید', type: 'select', options: [
        { value: 'confirmed', label: 'تأییدشده' }, { value: 'cancelled', label: 'لغوشده' },
        { value: 'done', label: 'انجام‌شده' }, { value: 'no_show', label: 'عدم حضور' }] },
    ],
  },
  {
    type: 'telegram', label: 'ارسال پیام تلگرام/بله',
    desc: 'ارسال پیام از طریق پیام‌رسان تنظیم‌شده',
    configSchema: [
      { name: 'messenger', label: 'پیام‌رسان', type: 'select', options: [
        { value: 'telegram', label: 'تلگرام' }, { value: 'bale', label: 'بله' }] },
      { name: 'chat_id', label: 'شناسه چت مقصد (اختیاری)', type: 'text', placeholder: 'اگر خالی باشد از تنظیمات استفاده می‌شود' },
      { name: 'text', label: 'متن پیام', type: 'textarea', placeholder: 'متن پیام؛ متغیرها مجازند' },
    ],
  },
];
const ACTION_MAP = Object.fromEntries(ACTION_TYPES.map(a => [a.type, a]));

function getByPath(obj, path) {
  return String(path).split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}
function interp(text, flat) {
  if (typeof text !== 'string' || !text.includes('{{')) return text || '';
  return text.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, p) => {
    const v = Object.prototype.hasOwnProperty.call(flat, p) ? flat[p] : getByPath(flat, p);
    return v == null ? '' : String(v);
  });
}
function flattenForInterp(ctx) {
  const f = { clinic_name: ctx.clinic_name || '', event: ctx.event || '' };
  for (const ns of ['appointment', 'animal', 'customer', 'doctor', 'medical', 'actor']) {
    const o = ctx[ns];
    if (o) for (const [k, v] of Object.entries(o)) f[`${ns}.${k}`] = v;
  }
  f.is_first_visit = ctx.is_first_visit ? '1' : '0';
  f.is_new_customer = ctx.is_new_customer ? '1' : '0';
  return f;
}

function safeUser(user) {
  if (!user) return user;
  const safe = { ...user };
  delete safe.password_hash;
  delete safe.failed_logins;
  delete safe.locked_until;
  return safe;
}

export function getEventContext(db, event, payload = {}) {
  const ctx = { event };
  try { ctx.clinic_name = getSettings(db).clinic_name || ''; } catch { ctx.clinic_name = ''; }
  const appt = payload.appointmentId ? db.prepare('SELECT * FROM appointments WHERE id=?').get(payload.appointmentId) : null;
  if (appt) ctx.appointment = appt;
  if (payload.medicalId) ctx.medical = db.prepare('SELECT * FROM medical_records WHERE id=?').get(payload.medicalId);
  let animal = ctx.appointment ? db.prepare('SELECT * FROM animals WHERE id=?').get(ctx.appointment.animal_id) : null;
  if (!animal && ctx.medical?.animal_id) animal = db.prepare('SELECT * FROM animals WHERE id=?').get(ctx.medical.animal_id);
  if (!animal && payload.animalId) animal = db.prepare('SELECT * FROM animals WHERE id=?').get(payload.animalId);
  if (animal) ctx.animal = animal;
  let customer = ctx.appointment ? db.prepare('SELECT * FROM users WHERE id=?').get(ctx.appointment.customer_id) : null;
  if (!customer && ctx.animal) customer = db.prepare('SELECT * FROM users WHERE id=?').get(ctx.animal.customer_id);
  if (!customer && payload.customerId) customer = db.prepare('SELECT * FROM users WHERE id=?').get(payload.customerId);
  if (customer) ctx.customer = safeUser(customer);
  let doctor = ctx.appointment ? db.prepare('SELECT * FROM users WHERE id=?').get(ctx.appointment.doctor_id) : null;
  if (!doctor && ctx.medical?.doctor_id) doctor = db.prepare('SELECT * FROM users WHERE id=?').get(ctx.medical.doctor_id);
  if (!doctor && payload.doctorId) doctor = db.prepare('SELECT * FROM users WHERE id=?').get(payload.doctorId);
  if (doctor) ctx.doctor = safeUser(doctor);
  if (payload.actor) ctx.actor = safeUser(payload.actor);
  ctx.is_first_visit = payload.firstVisit !== undefined ? !!payload.firstVisit : (ctx.animal ? !ctx.animal.is_visited : false);
  if (event === 'animal.visited' && payload.firstVisit === undefined) ctx.is_first_visit = true;
  if (ctx.customer) {
    const cnt = db.prepare('SELECT COUNT(*) c FROM animals WHERE customer_id=? AND deleted_at IS NULL').get(ctx.customer.id).c;
    ctx.is_new_customer = cnt <= 1;
  }
  return ctx;
}

function conditionText(value) {
  if (typeof value === 'boolean') return value ? '1' : '0';
  return String(value ?? '');
}

export function evaluateConditions(conditions = [], ctx) {
  if (!Array.isArray(conditions) || conditions.length === 0) return true;
  for (const c of conditions) {
    if (!c || !c.field || typeof c.field !== 'string' || !/^[\w.]+$/.test(c.field)) return false;
    const actual = getByPath(ctx, c.field);
    const expected = c.value;
    const op = c.op || 'eq';
    let ok = false;
    switch (op) {
      case 'eq': ok = conditionText(actual) === conditionText(expected); break;
      case 'neq': ok = conditionText(actual) !== conditionText(expected); break;
      case 'in': ok = (Array.isArray(expected) ? expected : String(expected || '').split(',')).map(x => conditionText(x).trim()).includes(conditionText(actual)); break;
      case 'gt': ok = Number.isFinite(Number(actual)) && Number.isFinite(Number(expected)) && Number(actual) > Number(expected); break;
      case 'lt': ok = Number.isFinite(Number(actual)) && Number.isFinite(Number(expected)) && Number(actual) < Number(expected); break;
      case 'contains': ok = String(actual || '').includes(String(expected || '')); break;
      case 'truthy': ok = !!actual; break;
      case 'falsy': ok = !actual; break;
      default: ok = false;
    }
    if (!ok) return false;
  }
  return true;
}

function resolveTargetUserIds(db, target, ctx, actor) {
  if (target === 'customer' && ctx.customer) return [ctx.customer.id];
  if (target === 'doctor' && ctx.doctor) return [ctx.doctor.id];
  if (target === 'creator' && actor?.id) return [actor.id];
  if (target && target.startsWith('role:')) {
    const role = target.slice(5);
    return db.prepare('SELECT id FROM users WHERE role=? AND deleted_at IS NULL AND is_active=1').all(role).map(r => r.id);
  }
  if (target === 'admin') return db.prepare("SELECT id FROM users WHERE role='admin' AND deleted_at IS NULL AND is_active=1").all().map(r => r.id);
  if (target === 'receptionist') return db.prepare("SELECT id FROM users WHERE role='receptionist' AND deleted_at IS NULL AND is_active=1").all().map(r => r.id);
  if (!target && ctx.customer) return [ctx.customer.id];
  return [];
}

function notificationAction(db, action, ctx, meta, reminder = false) {
  if (reminder && !isCapabilityEnabled(db, 'reminders')) return { ok: false, detail: 'قابلیت یادآوری غیرفعال است' };
  if (!isCapabilityEnabled(db, 'notifications')) return { ok: false, detail: 'اعلان‌های درون‌سامانه‌ای غیرفعال است' };
  const flat = flattenForInterp(ctx);
  const ids = resolveTargetUserIds(db, action.config.target, ctx, meta.actor);
  let sent = 0;
  for (const uid of ids) {
    const title = interp(action.config.title, flat) || (reminder ? 'یادآوری' : 'اعلان');
    if (notify(db, uid, (reminder ? '⏰ ' : '') + title, interp(action.config.body, flat))) sent++;
  }
  return { ok: true, detail: `${sent} ${reminder ? 'یادآوری' : 'اعلان'} ارسال شد` };
}

const ACTION_EXECUTORS = {
  notify(db, action, ctx, meta) { return notificationAction(db, action, ctx, meta); },
  reminder(db, action, ctx, meta) { return notificationAction(db, action, ctx, meta, true); },
  todo(db, action, ctx, meta) {
    const flat = flattenForInterp(ctx);
    const ids = resolveTargetUserIds(db, action.config.target, ctx, meta.actor);
    let created = 0;
    for (const uid of ids) {
      const due = action.config.due_at ? new Date(action.config.due_at) : null;
      if (due && isNaN(due)) throw new Error('موعد کار معتبر نیست');
      db.prepare('INSERT INTO todos(user_id,title,body,due_at,created_by) VALUES(?,?,?,?,?)')
        .run(uid, interp(action.config.title, flat) || 'کار جدید', interp(action.config.body, flat), due ? due.toISOString() : null, meta.actor?.id || null);
      created++;
    }
    return { ok: true, detail: `${created} کار ایجاد شد` };
  },
  audit(db, action, ctx, meta) {
    const flat = flattenForInterp(ctx);
    audit(db, {
      actor: meta.actor, action: 'workflow.audit', entityType: 'workflow', entityId: meta.workflow.id,
      ip: meta.ip || '', importance: ['low', 'medium', 'high'].includes(action.config.importance) ? action.config.importance : 'low',
      after: { message: interp(action.config.message, flat), workflow: meta.workflow.name },
    });
    return { ok: true, detail: 'در لاگ ثبت شد' };
  },
  async set_appointment_status(db, action, ctx, meta) {
    if (!ctx.appointment?.id) return { ok: false, detail: 'رویداد فاقد نوبت است' };
    const allowed = ['confirmed', 'cancelled', 'done', 'no_show'];
    const to = action.config.status;
    if (!allowed.includes(to)) return { ok: false, detail: 'وضعیت نامعتبر' };
    // استفاده از همان قواعد انتقال وضعیت؛ import پویا از چرخه وابستگی جلوگیری می‌کند.
    const { transitionAppointment } = await import('./booking.js');
    transitionAppointment(db, getSettings(db), {
      actor: meta.actor, appointmentId: ctx.appointment.id, to,
      reason: 'تغییر خودکار توسط ورک‌فلو', ip: meta.ip || '', internal: true,
    });
    return { ok: true, detail: `وضعیت به ${to} تغییر یافت` };
  },
  async telegram(db, action, ctx, meta) {
    const flat = flattenForInterp(ctx);
    const result = await sendMessengerText(db, {
      text: interp(action.config.text, flat), chatId: action.config.chat_id, messenger: action.config.messenger,
    });
    return { ok: true, detail: `پیام ${result.messenger} ارسال شد`, messageId: result.messageId };
  },
};

function parseJsonSafe(s, fallback) { try { return s ? JSON.parse(s) : fallback; } catch { return fallback; } }

const CONDITION_OPS = new Set(['eq', 'neq', 'in', 'gt', 'lt', 'contains', 'truthy', 'falsy']);
function validateDefinition({ name, triggerEvent, conditions = [], actions = [] }) {
  if (!String(name || '').trim()) throw new Error('نام ورک‌فلو لازم است');
  if (!EVENT_MAP[triggerEvent]) throw new Error('رویداد ورک‌فلو معتبر نیست');
  if (!Array.isArray(conditions) || !Array.isArray(actions)) throw new Error('شرط‌ها و اکشن‌ها باید فهرست باشند');
  for (const c of conditions) {
    if (!c || !/^[\w.]+$/.test(String(c.field || '')) || !CONDITION_OPS.has(c.op || 'eq')) throw new Error('شرط ورک‌فلو معتبر نیست');
  }
  for (const a of actions) if (!a || !ACTION_MAP[a.action_type]) throw new Error('نوع اکشن معتبر نیست');
}
function transactional(db, fn) {
  if (db.isTransaction) return fn();
  db.exec('BEGIN IMMEDIATE');
  try { const result = fn(); db.exec('COMMIT'); return result; }
  catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; }
}

function recordRun(db, workflow, event, payload, status, startedAt, results) {
  const info = db.prepare(`INSERT INTO workflow_runs(workflow_id,trigger_event,entity_type,entity_id,status,started_at,finished_at,actions_json)
    VALUES(?,?,?,?,?,?,?,?)`)
    .run(workflow.id, event, EVENT_MAP[event]?.entity || '', payload.appointmentId || payload.animalId || payload.customerId || payload.medicalId || null,
      status, startedAt, new Date().toISOString(), JSON.stringify(results));
  db.prepare('UPDATE workflows SET run_count = run_count + 1, last_run_at=? WHERE id=?').run(startedAt, workflow.id);
  return Number(info.lastInsertRowid);
}

export async function runWorkflow(db, workflow, event, payload, { actor = null, ip = '' } = {}) {
  if (!isCapabilityEnabled(db, 'workflows')) {
    return { workflowId: workflow.id, name: workflow.name, skipped: true, reason: 'قابلیت اتوماتیک‌سازی غیرفعال است', actions: [] };
  }
  const startedAt = new Date().toISOString();
  const ctx = getEventContext(db, event, { ...payload, actor });
  const conditions = parseJsonSafe(workflow.conditions_json, []);
  if (!evaluateConditions(conditions, ctx)) {
    const reason = 'شرط‌ها برقرار نبودند';
    const runId = recordRun(db, workflow, event, payload, 'skipped', startedAt, []);
    return { workflowId: workflow.id, name: workflow.name, skipped: true, reason, actions: [], runId };
  }
  const actions = db.prepare('SELECT * FROM workflow_actions WHERE workflow_id=? ORDER BY position ASC, id ASC').all(workflow.id);
  const results = [];
  for (const a of actions) {
    const cfg = parseJsonSafe(a.config_json, {});
    const exec = ACTION_EXECUTORS[a.action_type];
    try {
      if (!exec) throw new Error('نوع اکشن ناشناخته: ' + a.action_type);
      const maybe = exec(db, { config: cfg, type: a.action_type }, ctx, { actor, ip, workflow });
      const r = maybe && typeof maybe.then === 'function' ? await maybe : maybe;
      results.push({ action_type: a.action_type, status: r.ok ? 'success' : 'error', detail: r.detail || '' });
    } catch (e) {
      results.push({ action_type: a.action_type, status: 'error', detail: String(e.message || e) });
    }
  }
  const status = results.some(r => r.status === 'error') ? 'partial' : 'success';
  const runId = recordRun(db, workflow, event, payload, status, startedAt, results);
  return { workflowId: workflow.id, name: workflow.name, skipped: false, status, actions: results, runId };
}

export async function runTriggeredWorkflows(db, event, payload, opts = {}) {
  if (!isCapabilityEnabled(db, 'workflows')) return [];
  const events = eventGroup(event);
  const placeholders = events.map(() => '?').join(',');
  const rows = db.prepare(`SELECT * FROM workflows WHERE trigger_event IN (${placeholders}) AND is_active=1 ORDER BY id`).all(...events);
  const out = [];
  for (const wf of rows) {
    try { out.push(await runWorkflow(db, wf, event, payload, opts)); }
    catch (e) {
      console.error('workflow failed', wf.id, e);
      out.push({ workflowId: wf.id, name: wf.name, skipped: false, status: 'error', actions: [{ action_type: 'engine', status: 'error', detail: String(e.message || e) }] });
    }
  }
  return out;
}

// نقطه ورود عمومی — هرگز استثنا پرتاب نمی‌کند.
export async function emitEvent(db, event, payload = {}, opts = {}) {
  try {
    if (!EVENT_MAP[event] || !isCapabilityEnabled(db, 'workflows')) return [];
    return await runTriggeredWorkflows(db, event, payload, opts);
  } catch (e) {
    console.error('emitEvent failed for', event, e);
    return [];
  }
}

export function listWorkflows(db) {
  return db.prepare('SELECT w.*, (SELECT COUNT(*) FROM workflow_actions wa WHERE wa.workflow_id=w.id) action_count FROM workflows w ORDER BY w.created_at DESC, w.id DESC').all();
}
export function getWorkflow(db, id) {
  const wf = db.prepare('SELECT * FROM workflows WHERE id=?').get(id);
  if (!wf) return null;
  wf.conditions = parseJsonSafe(wf.conditions_json, []);
  wf.actions = db.prepare('SELECT * FROM workflow_actions WHERE workflow_id=? ORDER BY position ASC, id ASC').all(id)
    .map(a => ({ id: a.id, action_type: a.action_type, position: a.position, config: parseJsonSafe(a.config_json, {}) }));
  return wf;
}
export function listRuns(db, workflowId = null, limit = 50) {
  const where = workflowId ? 'WHERE workflow_id=?' : '';
  const params = workflowId ? [workflowId, limit] : [limit];
  return db.prepare(`SELECT * FROM workflow_runs ${where} ORDER BY id DESC LIMIT ?`).all(...params);
}
export function createWorkflow(db, { name, description = '', triggerEvent, conditions = [], actions = [], createdBy = null }) {
  const data = { name, description, triggerEvent, conditions, actions };
  validateDefinition(data);
  return transactional(db, () => {
    const info = db.prepare('INSERT INTO workflows(name,description,trigger_event,conditions_json,is_active,created_by,created_at) VALUES(?,?,?,?,1,?,?)')
      .run(String(name).trim().slice(0, 120), String(description || '').slice(0, 500), triggerEvent, JSON.stringify(conditions), createdBy, new Date().toISOString());
    const id = Number(info.lastInsertRowid);
    insertActions(db, id, actions);
    return id;
  });
}
export function updateWorkflow(db, id, { name, description = '', triggerEvent, conditions = [], actions = [], isActive = null }) {
  const data = { name, description, triggerEvent, conditions, actions };
  validateDefinition(data);
  if (!db.prepare('SELECT 1 FROM workflows WHERE id=?').get(id)) throw new Error('ورک‌فلو یافت نشد');
  transactional(db, () => {
    db.prepare('UPDATE workflows SET name=?, description=?, trigger_event=?, conditions_json=?, updated_at=? WHERE id=?')
      .run(String(name).trim().slice(0, 120), String(description || '').slice(0, 500), triggerEvent, JSON.stringify(conditions), new Date().toISOString(), id);
    if (isActive !== null) db.prepare('UPDATE workflows SET is_active=? WHERE id=?').run(isActive ? 1 : 0, id);
    db.prepare('DELETE FROM workflow_actions WHERE workflow_id=?').run(id);
    insertActions(db, id, actions);
  });
}
function insertActions(db, workflowId, actions) {
  const ins = db.prepare('INSERT INTO workflow_actions(workflow_id,position,action_type,config_json) VALUES(?,?,?,?)');
  let pos = 0;
  for (const a of (actions || [])) {
    if (!ACTION_MAP[a.action_type]) throw new Error('نوع اکشن معتبر نیست: ' + a.action_type);
    ins.run(workflowId, pos++, a.action_type, JSON.stringify(a.config || {}));
  }
}
export function deleteWorkflow(db, id) { db.prepare('DELETE FROM workflows WHERE id=?').run(id); }
export function toggleWorkflow(db, id) {
  const wf = db.prepare('SELECT is_active FROM workflows WHERE id=?').get(id);
  if (!wf) return false;
  db.prepare('UPDATE workflows SET is_active=?, updated_at=? WHERE id=?').run(wf.is_active ? 0 : 1, new Date().toISOString(), id);
  return true;
}
export function sampleEntityId(db, event) {
  const e = EVENT_MAP[event];
  if (!e) return null;
  if (e.entity === 'appointment') { const r = db.prepare('SELECT id FROM appointments WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 1').get(); return r?.id ?? null; }
  if (e.entity === 'animal') { const r = db.prepare('SELECT id FROM animals WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 1').get(); return r?.id ?? null; }
  if (e.entity === 'customer') { const r = db.prepare("SELECT id FROM users WHERE role='customer' AND deleted_at IS NULL ORDER BY id DESC LIMIT 1").get(); return r?.id ?? null; }
  if (e.entity === 'medical') { const r = db.prepare('SELECT id FROM medical_records ORDER BY id DESC LIMIT 1').get(); return r?.id ?? null; }
  return null;
}
