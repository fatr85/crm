// موتور ورک‌فلو: قاعده‌ای با شکل «اگر رخداد X رخ داد و شرط‌ها برقرار بود، گام‌های Z اجرا شوند».
// گام‌ها می‌توانند وضعیت نوبت را تغییر دهند، یادداشت/اعلان ثبت کنند یا یک اکشن تعریف‌شده را اجرا کنند.
import { audit, notify } from './audit.js';
import { buildActionContext, getAction, runAction } from './actions.js';
import { transitionAppointment } from './hooks.js';
import { sendTextMessage } from './messenger.js';
import { tehranParts, tehranDateStr } from './time.js';

export const WORKFLOW_EVENTS = {
  'appointment.created': 'ایجاد نوبت',
  'appointment.status_changed': 'تغییر وضعیت نوبت',
  'appointment.cancelled': 'لغو نوبت',
  'customer.created': 'ایجاد مشتری',
  'customer.updated': 'ویرایش مشتری',
  'animal.created': 'ایجاد حیوان',
  'medical_record.created': 'ثبت پرونده پزشکی',
  'scheduled.daily': 'زمان‌بندی روزانه',
  'scheduled.interval': 'زمان‌بندی بازه‌ای',
};

export const WORKFLOW_STEP_TYPES = {
  transition_status: 'تغییر وضعیت نوبت',
  add_note: 'افزودن یادداشت',
  notify: 'ارسال اعلان',
  run_action: 'اجرای اکشن',
  send_messenger: 'ارسال پیام (تلگرام/بله)',
};

// انواع رویدادهایی که فقط با زمان‌بندی اجرا می‌شوند
export const SCHEDULED_EVENTS = ['scheduled.daily', 'scheduled.interval'];

// انواع زمان‌بندی پشتیبانی‌شده
export const SCHEDULE_KINDS = {
  daily: 'روزانه (ساعت مشخص)',
  interval: 'بازه‌ای (هر N دقیقه)',
};

export class WorkflowError extends Error {
  constructor(message, code = 422) { super(message); this.code = code; }
}

function parseJson(value, fallback) {
  if (value && typeof value === 'object') return value;
  if (!value) return fallback;
  try { const v = JSON.parse(String(value)); return v ?? fallback; } catch { return fallback; }
}

// ---------- زمان‌بندی ----------

const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;

// parseSchedule: ساختار زمان‌بندی را به شکل نرمال‌شده درمی‌آورد یا null برمی‌گرداند.
export function parseSchedule(schedule) {
  if (!schedule || typeof schedule !== 'object') return null;
  const kind = String(schedule.kind || '');
  if (kind === 'daily') {
    const m = TIME_RE.exec(String(schedule.time || '').trim());
    if (!m) return null;
    return { kind: 'daily', hour: Number(m[1]), minute: Number(m[2]), time: `${String(m[1]).padStart(2, '0')}:${m[2]}` };
  }
  if (kind === 'interval') {
    const minutes = Number(schedule.minutes);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 60 * 24 * 30) return null;
    return { kind: 'interval', minutes };
  }
  return null;
}

// describeSchedule: توضیح فارسی زمان‌بندی برای نمایش در پنل
export function describeSchedule(schedule) {
  const s = parseSchedule(schedule);
  if (!s) return 'بدون زمان‌بندی';
  if (s.kind === 'daily') return `هر روز ساعت ${s.time}`;
  const h = Math.floor(s.minutes / 60), m = s.minutes % 60;
  const parts = [];
  if (h) parts.push(`${h} ساعت`);
  if (m) parts.push(`${m} دقیقه`);
  return `هر ${parts.join(' و ') || '۱ دقیقه'}`;
}

// validateSchedule: اعتبارسنجی زمان‌بندی با پیام فارسی
export function validateSchedule(schedule) {
  if (!schedule || typeof schedule !== 'object') throw new WorkflowError('زمان‌بندی نامعتبر است.');
  const kind = String(schedule.kind || '');
  if (!SCHEDULE_KINDS[kind]) throw new WorkflowError('نوع زمان‌بندی معتبر نیست.');
  if (kind === 'daily') {
    const time = String(schedule.time || '').trim();
    if (!TIME_RE.test(time)) throw new WorkflowError('ساعت زمان‌بندی نامعتبر است (قالب درست: HH:MM).');
    return { kind: 'daily', time };
  }
  const minutes = Number(schedule.minutes);
  if (!Number.isInteger(minutes) || minutes < 1) throw new WorkflowError('فاصلهٔ زمانی باید حداقل ۱ دقیقه باشد.');
  if (minutes > 60 * 24 * 30) throw new WorkflowError('فاصلهٔ زمانی حداکثر ۳۰ روز است.');
  return { kind: 'interval', minutes };
}

// ---------- CRUD قاعده ----------

export function createWorkflow(db, { name, event, conditions = [], steps = [], description = '', schedule = null, createdBy = null }) {
  const nm = String(name || '').trim();
  if (nm.length < 2) throw new WorkflowError('نام ورک‌فلو باید حداقل ۲ حرف باشد.');
  if (nm.length > 120) throw new WorkflowError('نام ورک‌فلو حداکثر ۱۲۰ حرف است.');
  if (!WORKFLOW_EVENTS[event]) throw new WorkflowError('رویداد انتخاب‌شده معتبر نیست.');
  const st = Array.isArray(steps) ? steps : [];
  if (!st.length) throw new WorkflowError('ورک‌فلو باید حداقل یک گام داشته باشد.');
  for (const s of st) {
    if (!s || !WORKFLOW_STEP_TYPES[s.type]) throw new WorkflowError('نوع گام ورک‌فلو معتبر نیست.');
  }
  // زمان‌بندی: برای رویدادهای scheduled.* الزامی، برای بقیه اختیاری (و در آن صورت نادیده گرفته می‌شود)
  const isScheduledEvent = SCHEDULED_EVENTS.includes(event);
  let sched = null;
  if (isScheduledEvent) {
    if (!schedule) throw new WorkflowError('برای این رویداد، زمان‌بندی الزامی است.');
    sched = validateSchedule(schedule);
  } else if (schedule) {
    // زمان‌بندی با رویداد غیرزمان‌بندی ناسازگار است
    const parsed = parseSchedule(schedule);
    if (!parsed) throw new WorkflowError('زمان‌بندی نامعتبر است.');
    throw new WorkflowError('این رویداد زمان‌بندی‌شده نیست؛ زمان‌بندی فقط با رویدادهای scheduled.* مجاز است.');
  }
  const dup = db.prepare('SELECT id FROM workflows WHERE name=? AND deleted_at IS NULL').get(nm);
  if (dup) throw new WorkflowError('ورک‌فلویی با این نام قبلاً ثبت شده است (نام تکراری مجاز نیست).');
  const info = db.prepare(`INSERT INTO workflows(name,description,event,conditions_json,steps_json,schedule_kind,schedule_time,schedule_interval_minutes,created_by)
    VALUES(?,?,?,?,?,?,?,?,?)`).run(
    nm, String(description || '').slice(0, 500), event, JSON.stringify(conditions || []), JSON.stringify(st),
    sched?.kind || null, sched?.kind === 'daily' ? sched.time : null, sched?.kind === 'interval' ? sched.minutes : null, createdBy);
  const id = Number(info.lastInsertRowid);
  audit(db, { actor: createdBy ? { id: createdBy, role: 'admin', name: '' } : null, action: 'workflow.create', entityType: 'workflow', entityId: id, after: { name: nm, event, schedule: sched } });
  return getWorkflow(db, id);
}

export function listWorkflows(db, { includeInactive = false } = {}) {
  const sql = includeInactive
    ? 'SELECT * FROM workflows WHERE deleted_at IS NULL ORDER BY id DESC'
    : 'SELECT * FROM workflows WHERE deleted_at IS NULL AND is_active=1 ORDER BY id DESC';
  return db.prepare(sql).all().map(hydrate);
}

export function getWorkflow(db, id) {
  const row = db.prepare('SELECT * FROM workflows WHERE id=? AND deleted_at IS NULL').get(Number(id));
  return row ? hydrate(row) : undefined;
}

export function updateWorkflow(db, id, { name, description, conditions, steps, isActive } = {}) {
  const cur = getWorkflow(db, id);
  if (!cur) throw new WorkflowError('ورک‌فلو یافت نشد.', 404);
  const nm = name === undefined ? cur.name : String(name || '').trim();
  if (nm.length < 2) throw new WorkflowError('نام ورک‌فلو باید حداقل ۲ حرف باشد.');
  const dup = db.prepare('SELECT id FROM workflows WHERE name=? AND id<>? AND deleted_at IS NULL').get(nm, cur.id);
  if (dup) throw new WorkflowError('ورک‌فلویی با این نام قبلاً ثبت شده است (نام تکراری مجاز نیست).');
  const cond = conditions === undefined ? cur.conditions : (Array.isArray(conditions) ? conditions : []);
  const st = steps === undefined ? cur.steps : (Array.isArray(steps) ? steps : []);
  if (!st.length) throw new WorkflowError('ورک‌فلو باید حداقل یک گام داشته باشد.');
  for (const s of st) if (!s || !WORKFLOW_STEP_TYPES[s.type]) throw new WorkflowError('نوع گام ورک‌فلو معتبر نیست.');
  const act = isActive === undefined ? cur.is_active : (isActive ? 1 : 0);
  db.prepare('UPDATE workflows SET name=?, description=?, conditions_json=?, steps_json=?, is_active=?, updated_at=? WHERE id=?')
    .run(nm, description === undefined ? cur.description : String(description || '').slice(0, 500),
      JSON.stringify(cond), JSON.stringify(st), act, new Date().toISOString(), cur.id);
  audit(db, { actor: null, action: 'workflow.update', entityType: 'workflow', entityId: cur.id, before: { name: cur.name, is_active: cur.is_active }, after: { name: nm, is_active: act } });
  return getWorkflow(db, cur.id);
}

export function deleteWorkflow(db, id) {
  const cur = getWorkflow(db, id);
  if (!cur) throw new WorkflowError('ورک‌فلو یافت نشد.', 404);
  db.prepare('UPDATE workflows SET deleted_at=?, is_active=0 WHERE id=?').run(new Date().toISOString(), cur.id);
  audit(db, { actor: null, action: 'workflow.delete', entityType: 'workflow', entityId: cur.id, before: { name: cur.name } });
  return true;
}

export function enableWorkflow(db, id) { return updateWorkflow(db, id, { isActive: true }); }
export function disableWorkflow(db, id) { return updateWorkflow(db, id, { isActive: false }); }

function hydrate(row) {
  return {
    ...row,
    conditions: parseJson(row.conditions_json, []),
    steps: parseJson(row.steps_json, []),
    is_active: row.is_active ? 1 : 0,
  };
}

// ---------- شرط‌ها ----------

const OPS = {
  eq: (a, b) => String(a) === String(b),
  ne: (a, b) => String(a) !== String(b),
  in: (a, b) => Array.isArray(b) ? b.map(String).includes(String(a)) : String(b).split(',').map(s => s.trim()).includes(String(a)),
  contains: (a, b) => String(a ?? '').includes(String(b ?? '')),
  gt: (a, b) => Number(a) > Number(b),
  gte: (a, b) => Number(a) >= Number(b),
  lt: (a, b) => Number(a) < Number(b),
  lte: (a, b) => Number(a) <= Number(b),
  exists: (a) => a !== undefined && a !== null && a !== '',
};

export function matchCondition(data, cond) {
  if (!cond || !cond.field) return false;
  const op = OPS[cond.op] || OPS.eq;
  const raw = data ? data[cond.field] : undefined;
  if (raw === undefined || raw === null) return cond.op === 'exists' ? false : false;
  return !!op(raw, cond.value);
}

export function evaluateConditions(data, conditions) {
  const list = Array.isArray(conditions) ? conditions : [];
  if (!list.length) return true;
  return list.every(c => matchCondition(data, c));
}

// ---------- اجرا ----------

// runWorkflowsForEvent: همهٔ قاعده‌های فعال این رویداد را بررسی و در صورت انطباق اجرا می‌کند.
// async است چون گام «ارسال پیام» به شبکه نیاز دارد.
export async function runWorkflowsForEvent(db, event, { entityType, entityId, actor = null, ip = '', settings = {} } = {}) {
  if (!WORKFLOW_EVENTS[event]) return [];
  const rules = listWorkflows(db).filter(w => w.event === event);
  if (!rules.length) return [];
  const ctxInfo = buildActionContext(db, entityType, entityId);
  const results = [];
  for (const rule of rules) {
    const matched = evaluateConditions(ctxInfo.data, rule.conditions);
    const status = matched ? 'success' : 'skipped';
    let error = '';
    if (matched) {
      try {
        for (const step of rule.steps) await runStep(db, settings, { step, ctxInfo, actor, ip, rule });
      } catch (e) {
        error = e.message || String(e);
      }
    }
    const finalStatus = matched && error ? 'failed' : status;
    const info = db.prepare(`INSERT INTO workflow_runs(workflow_id,workflow_name,event,entity_type,entity_id,status,error,actor_id,ip,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?)`)
      .run(rule.id, rule.name, event, entityType || ctxInfo.entityType, Number(entityId || ctxInfo.entityId), finalStatus, error.slice(0, 1000), actor?.id ?? null, ip || '', new Date().toISOString());
    const row = db.prepare('SELECT * FROM workflow_runs WHERE id=?').get(Number(info.lastInsertRowid));
    results.push(row);
    audit(db, {
      actor, action: 'workflow.run', entityType: 'workflow', entityId: rule.id, ip,
      importance: finalStatus === 'failed' ? 'medium' : 'low',
      after: { name: rule.name, event, status: finalStatus, entityId: Number(entityId || ctxInfo.entityId), error: error || undefined },
    });
  }
  return results;
}

async function runStep(db, settings, { step, ctxInfo, actor, ip, rule }) {
  const cfg = step.config || {};
  switch (step.type) {
    case 'transition_status': {
      const to = String(cfg.to || '');
      if (!to) throw new Error('وضعیت مقصد گام تغییر وضعیت تعیین نشده است.');
      if (ctxInfo.entityType !== 'appointment') throw new Error('گام تغییر وضعیت فقط روی نوبت کاربرد دارد.');
      transitionAppointment(db, settings, {
        actor: actor || { id: null, role: 'admin', name: 'موتور ورک‌فلو' },
        appointmentId: ctxInfo.entityId, to,
        reason: cfg.reason || `اجرای ورک‌فلو «${rule.name}»`, ip, internal: !!cfg.internal,
      });
      return;
    }
    case 'add_note': {
      const text = String(cfg.text || '').trim();
      if (!text) throw new Error('متن یادداشت گام خالی است.');
      const stamp = `[${new Date().toISOString().slice(0, 10)}] ${text}`;
      if (ctxInfo.entityType === 'customer') {
        const prof = db.prepare('SELECT notes FROM customer_profiles WHERE user_id=?').get(ctxInfo.entityId);
        const next = (prof?.notes ? prof.notes + '\n' : '') + stamp;
        if (prof) db.prepare('UPDATE customer_profiles SET notes=? WHERE user_id=?').run(next.slice(0, 4000), ctxInfo.entityId);
        else db.prepare('INSERT INTO customer_profiles(user_id,notes) VALUES(?,?)').run(ctxInfo.entityId, next.slice(0, 4000));
      } else if (ctxInfo.entityType === 'animal') {
        const old = ctxInfo.data.notes || '';
        db.prepare('UPDATE animals SET notes=?, updated_at=? WHERE id=?').run((old ? old + '\n' : '') + stamp, new Date().toISOString(), ctxInfo.entityId);
      } else if (ctxInfo.entityType === 'appointment') {
        const old = ctxInfo.data.reason || '';
        db.prepare('UPDATE appointments SET reason=? WHERE id=?').run((old ? old + ' | ' : '') + text, ctxInfo.entityId);
      } else if (ctxInfo.entityType === 'medical_record') {
        const old = ctxInfo.data.follow_up || '';
        db.prepare('UPDATE medical_records SET follow_up=? WHERE id=?').run((old ? old + '\n' : '') + stamp, ctxInfo.entityId);
      } else throw new Error('افزودن یادداشت برای این نوع موجودیت پشتیبانی نمی‌شود.');
      return;
    }
    case 'notify': {
      const title = String(cfg.title || '').trim();
      if (!title) throw new Error('عنوان اعلان گام خالی است.');
      let userId = null;
      if (ctxInfo.entityType === 'customer') userId = ctxInfo.entityId;
      else if (ctxInfo.entityType === 'appointment') userId = ctxInfo.data.customer_id;
      else if (ctxInfo.entityType === 'animal') userId = ctxInfo.data.customer_id;
      else if (ctxInfo.entityType === 'medical_record') userId = ctxInfo.data.doctor_id;
      if (!userId) throw new Error('گیرندهٔ اعلان مشخص نشد.');
      notify(db, userId, title, String(cfg.body || '').slice(0, 1000));
      return;
    }
    case 'run_action': {
      const actionId = Number(cfg.actionId);
      if (!Number.isInteger(actionId) || actionId <= 0) throw new Error('اکشن مرجع گام مشخص نیست.');
      const res = runAction(db, settings, {
        actionId, actor: actor || { id: null, role: 'admin', name: 'موتور ورک‌فلو' },
        targetIds: [ctxInfo.entityId], ip,
      });
      if (res.failed.length) throw new Error(res.failed[0].error);
      return;
    }
    case 'send_messenger': {
      const raw = String(cfg.text || '').trim();
      if (!raw) throw new Error('متن پیام گام خالی است.');
      // جایگزینی ${field} با دادهٔ موجودیت
      const text = raw.replace(/\$\{\s*([A-Za-z0-9_]+)\s*\}/g, (m, key) => {
        const v = ctxInfo.data ? ctxInfo.data[key] : undefined;
        return v === undefined || v === null ? m : String(v);
      });
      await sendTextMessage(db, text, typeof cfg.extra === 'object' && cfg.extra ? cfg.extra : {});
      return;
    }
    default:
      throw new Error('نوع گام پشتیبانی نمی‌شود.');
  }
}

// ---------- تاریخچه اجرا ----------

export function workflowRunsFor(db, { entityType = '', entityId = null, workflowId = null, status = '', limit = 100 } = {}) {
  const clauses = [], params = [];
  if (entityType) { clauses.push('entity_type=?'); params.push(entityType); }
  if (entityId !== null && entityId !== undefined) { clauses.push('entity_id=?'); params.push(Number(entityId)); }
  if (workflowId) { clauses.push('workflow_id=?'); params.push(Number(workflowId)); }
  if (status) { clauses.push('status=?'); params.push(String(status)); }
  const w = clauses.length ? 'WHERE ' + clauses.join(' AND ') : '';
  const lim = Math.min(Math.max(Number(limit) || 100, 1), 500);
  return db.prepare(`SELECT * FROM workflow_runs ${w} ORDER BY id DESC LIMIT ${lim}`).all(...params);
}

// ---------- زمان‌بندی: انتخاب قواعد «سررسیدشده» ----------

// scheduleOf: زمان‌بندی ذخیره‌شدهٔ قاعده را به شکل نرمال‌شده برمی‌گرداند
export function scheduleOf(workflow) {
  if (!workflow) return null;
  if (workflow.schedule_kind === 'daily' && workflow.schedule_time) {
    return parseSchedule({ kind: 'daily', time: workflow.schedule_time });
  }
  if (workflow.schedule_kind === 'interval' && workflow.schedule_interval_minutes) {
    return parseSchedule({ kind: 'interval', minutes: workflow.schedule_interval_minutes });
  }
  return null;
}

// dueWorkflows: قواعد زمان‌بندی‌شدهٔ فعالی که زمان اجرای آن‌ها رسیده است.
// opts: { now?: Date } — برای آزمون قطعی قابل تزریق است.
export function dueWorkflows(db, { now = new Date() } = {}) {
  const nowMs = now.getTime();
  const today = tehranDateStr(now);
  const rules = listWorkflows(db).filter(w => SCHEDULED_EVENTS.includes(w.event));
  const due = [];
  for (const rule of rules) {
    const sched = scheduleOf(rule);
    if (!sched) continue;
    const last = db.prepare('SELECT last_run_at, last_run_date FROM workflow_schedules WHERE workflow_id=?').get(rule.id);
    if (sched.kind === 'daily') {
      // اگر امروز قبلاً اجرا شده، دوباره اجرا نمی‌شود
      if (last?.last_run_date === today) continue;
      const p = tehranParts(now);
      const dueNow = p.hour > sched.hour || (p.hour === sched.hour && p.minute >= sched.minute);
      if (!dueNow) continue;
      due.push(rule);
    } else {
      // بازه‌ای: از آخرین اجرا باید فاصله گذشته باشد.
      // نخستین اجرا (بدون اجرای قبلی) بلافاصله پس از ایجاد قاعده سررسید است.
      if (!last?.last_run_at) { due.push(rule); continue; }
      const base = new Date(last.last_run_at).getTime();
      if (!Number.isFinite(base)) { due.push(rule); continue; }
      if (nowMs - base < sched.minutes * 60000) continue;
      due.push(rule);
    }
  }
  return due;
}

// markWorkflowRun: ثبت «آخرین زمان اجرا» قاعده تا در چرخهٔ بعدی دوباره اجرا نشود.
export function markWorkflowRun(db, workflowId, { now = new Date() } = {}) {
  const id = Number(workflowId);
  db.prepare(`INSERT INTO workflow_schedules(workflow_id,last_run_at,last_run_date) VALUES(?,?,?)
    ON CONFLICT(workflow_id) DO UPDATE SET last_run_at=excluded.last_run_at, last_run_date=excluded.last_run_date`)
    .run(id, now.toISOString(), tehranDateStr(now));
  return true;
}
