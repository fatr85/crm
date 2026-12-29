// سیستم اکشن‌ها: کتابخانه اکشن قابل تعریف توسط مدیر + اجرای گروهی (bulk) روی رکوردها.
// هر اکشن = نام + نوع موجودیت + اثر (effect) + پیکربندی. اثرها فقط از فهرست بستهٔ زیر مجازند
// تا مدیر بتواند بدون نوشتن کد، عملیات تکرارشونده را روی چند رکورد اجرا کند.
import { audit, notify } from './audit.js';
import { transitionAppointment } from './hooks.js';

// انواع موجودیت‌هایی که اکشن می‌تواند روی آن‌ها اجرا شود
export const ENTITY_TYPES = {
  appointment: 'نوبت',
  customer: 'مشتری',
  animal: 'حیوان',
  medical_record: 'پرونده پزشکی',
};

// فهرست بستهٔ اثرهای مجاز
export const ACTION_EFFECTS = {
  transition_status: 'تغییر وضعیت',
  add_note: 'افزودن یادداشت',
  notify: 'ارسال اعلان',
  assign_doctor: 'انتساب پزشک',
  set_flag: 'تغییر پرچم',
};

export class ActionError extends Error {
  constructor(message, code = 422) { super(message); this.code = code; }
}

// ستون‌های مجاز برای اثر set_flag (جلوگیری از تزریق SQL از طریق نام ستون)
const FLAG_FIELDS = {
  animal: ['is_visited'],
  customer: ['is_active'],
  appointment: ['is_active'],
};

const TABLE_FOR = {
  appointment: 'appointments',
  customer: 'users',
  animal: 'animals',
  medical_record: 'medical_records',
};

function parseConfig(raw) {
  if (raw && typeof raw === 'object') return raw;
  if (!raw) return {};
  try { const v = JSON.parse(String(raw)); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}

// ---------- CRUD کتابخانه اکشن ----------

export function createAction(db, { name, entityType, effect, config = {}, description = '', createdBy = null }) {
  const nm = String(name || '').trim();
  if (nm.length < 2) throw new ActionError('نام اکشن باید حداقل ۲ حرف باشد.');
  if (nm.length > 120) throw new ActionError('نام اکشن حداکثر ۱۲۰ حرف است.');
  if (!ENTITY_TYPES[entityType]) throw new ActionError('نوع موجودیت اکشن معتبر نیست.');
  if (!ACTION_EFFECTS[effect]) throw new ActionError('نوع اثر اکشن معتبر نیست.');
  const dup = db.prepare('SELECT id FROM actions WHERE name=? AND deleted_at IS NULL').get(nm);
  if (dup) throw new ActionError('اکشنی با این نام قبلاً ثبت شده است (نام تکراری مجاز نیست).');
  const info = db.prepare(`INSERT INTO actions(name,description,entity_type,effect,config_json,created_by)
    VALUES(?,?,?,?,?,?)`).run(nm, String(description || '').slice(0, 500), entityType, effect, JSON.stringify(config || {}), createdBy);
  const id = Number(info.lastInsertRowid);
  audit(db, { actor: createdBy ? { id: createdBy, role: 'admin', name: '' } : null, action: 'action.create', entityType: 'action', entityId: id, after: { name: nm, entityType, effect } });
  return getAction(db, id);
}

export function listActions(db, { includeInactive = false } = {}) {
  const sql = includeInactive
    ? 'SELECT * FROM actions WHERE deleted_at IS NULL ORDER BY id DESC'
    : 'SELECT * FROM actions WHERE deleted_at IS NULL AND is_active=1 ORDER BY id DESC';
  return db.prepare(sql).all().map(hydrate);
}

export function getAction(db, id) {
  const row = db.prepare('SELECT * FROM actions WHERE id=? AND deleted_at IS NULL').get(Number(id));
  return row ? hydrate(row) : undefined;
}

export function updateAction(db, id, { name, description, config, isActive } = {}) {
  const cur = getAction(db, id);
  if (!cur) throw new ActionError('اکشن یافت نشد.', 404);
  const nm = name === undefined ? cur.name : String(name || '').trim();
  if (nm.length < 2) throw new ActionError('نام اکشن باید حداقل ۲ حرف باشد.');
  const dup = db.prepare('SELECT id FROM actions WHERE name=? AND id<>? AND deleted_at IS NULL').get(nm, cur.id);
  if (dup) throw new ActionError('اکشنی با این نام قبلاً ثبت شده است (نام تکراری مجاز نیست).');
  const cfg = config === undefined ? cur.config : (config || {});
  const desc = description === undefined ? cur.description : String(description || '').slice(0, 500);
  const act = isActive === undefined ? cur.is_active : (isActive ? 1 : 0);
  db.prepare('UPDATE actions SET name=?, description=?, config_json=?, is_active=?, updated_at=? WHERE id=?')
    .run(nm, desc, JSON.stringify(cfg), act, new Date().toISOString(), cur.id);
  audit(db, { actor: null, action: 'action.update', entityType: 'action', entityId: cur.id, before: { name: cur.name, is_active: cur.is_active }, after: { name: nm, is_active: act } });
  return getAction(db, cur.id);
}

export function deleteAction(db, id) {
  const cur = getAction(db, id);
  if (!cur) throw new ActionError('اکشن یافت نشد.', 404);
  db.prepare('UPDATE actions SET deleted_at=?, is_active=0 WHERE id=?').run(new Date().toISOString(), cur.id);
  audit(db, { actor: null, action: 'action.delete', entityType: 'action', entityId: cur.id, before: { name: cur.name } });
  return true;
}

function hydrate(row) {
  return { ...row, config: parseConfig(row.config_json), is_active: row.is_active ? 1 : 0 };
}

// ---------- انتخاب هدف (Target resolution) ----------

// resolveTargets: شناسه‌های رکوردهایی که اکشن باید روی آن‌ها اجرا شود.
// opts: { ids?: number[], where?: string, status?: string, limit?: number, actor?: user }
export function resolveTargets(db, action, opts = {}) {
  // پشتیبانی از هر دو شکل نام فیلد (entity_type از آبجکت‌های پایگاه‌داده و entityType از آبجکت‌های درون‌خطی)
  const entityType = action.entity_type || action.entityType;
  const table = TABLE_FOR[entityType];
  if (!table) throw new ActionError('نوع موجودیت پشتیبانی نمی‌شود.');
  const ids = [];
  if (Array.isArray(opts.ids) && opts.ids.length) {
    for (const raw of opts.ids) {
      const n = Number(raw);
      if (Number.isInteger(n) && n > 0) ids.push(n);
    }
    return [...new Set(ids)].slice(0, 500);
  }
  const clauses = [];
  const params = [];
  if (entityType === 'appointment') { clauses.push('deleted_at IS NULL'); }
  if (entityType === 'customer') { clauses.push('deleted_at IS NULL', "role='customer'"); }
  if (entityType === 'animal') { clauses.push('deleted_at IS NULL'); }
  if (opts.status) { clauses.push('status=?'); params.push(String(opts.status)); }
  if (opts.where) {
    // فقط فیلدها/عملگرهای سادهٔ متنی مجاز؛ واژگان SQL خطرناک مسدود می‌شود
    const w = String(opts.where);
    if (/(;|--|\bdrop\b|\bdelete\b|\bupdate\b|\binsert\b|\bexec\b)/i.test(w)) throw new ActionError('شرط جست‌وجو معتبر نیست.');
    clauses.push(`(${w})`);
  }
  const limit = Math.min(Math.max(Number(opts.limit) || 200, 1), 500);
  const sql = `SELECT id FROM ${table}${clauses.length ? ' WHERE ' + clauses.join(' AND ') : ''} ORDER BY id LIMIT ${limit}`;
  for (const r of db.prepare(sql).all(...params)) ids.push(r.id);
  return ids;
}

// ---------- زمینه (context) موجودیت برای شرط‌ها و اعلان‌ها ----------

export function buildActionContext(db, entityType, entityId) {
  const id = Number(entityId);
  if (entityType === 'appointment') {
    const r = db.prepare(`SELECT a.*, an.name AS animal_name, u.name AS customer_name, d.name AS doctor_name
      FROM appointments a JOIN animals an ON an.id=a.animal_id JOIN users u ON u.id=a.customer_id JOIN users d ON d.id=a.doctor_id
      WHERE a.id=?`).get(id);
    return { entityType, entityId: id, entityName: r ? `${r.animal_name} (${r.customer_name})` : `نوبت ${id}`, data: r || {} };
  }
  if (entityType === 'customer') {
    const r = db.prepare("SELECT * FROM users WHERE id=? AND role='customer'").get(id);
    return { entityType, entityId: id, entityName: r ? r.name : `مشتری ${id}`, data: r || {} };
  }
  if (entityType === 'animal') {
    const r = db.prepare('SELECT * FROM animals WHERE id=?').get(id);
    return { entityType, entityId: id, entityName: r ? r.name : `حیوان ${id}`, data: r || {} };
  }
  if (entityType === 'medical_record') {
    const r = db.prepare('SELECT * FROM medical_records WHERE id=?').get(id);
    return { entityType, entityId: id, entityName: r ? r.title : `پرونده ${id}`, data: r || {} };
  }
  return { entityType, entityId: id, entityName: `${entityType} ${id}`, data: {} };
}

// ---------- اجرای اکشن ----------

// runAction: اکشن را روی مجموعه‌ای از شناسه‌ها اجرا می‌کند.
// خروجی: { ok: [{id, message}], failed: [{id, error}] }
export function runAction(db, settings, { actionId, actor, targetIds = [], ip = '', dryRun = false } = {}) {
  const action = getAction(db, actionId);
  if (!action) throw new ActionError('اکشن یافت نشد.', 404);
  if (!action.is_active) throw new ActionError('این اکشن غیرفعال است.');
  const ids = (targetIds || []).map(Number).filter(n => Number.isInteger(n) && n > 0);
  const ok = [], failed = [];
  for (const id of ids) {
    try {
      const ctxInfo = buildActionContext(db, action.entity_type, id);
      if (dryRun) { ok.push({ id, message: `[پیش‌نمایش] ${ACTION_EFFECTS[action.effect]} روی ${ctxInfo.entityName}` }); continue; }
      const message = applyEffect(db, settings, { action, ctxInfo, actor, ip });
      ok.push({ id, message });
    } catch (e) {
      failed.push({ id, error: e.message || String(e) });
      audit(db, { actor, action: 'action.run.failed', entityType: action.entity_type, entityId: id, ip, importance: 'medium', after: { actionId: action.id, error: e.message } });
    }
  }
  audit(db, {
    actor, action: 'action.run', entityType: 'action', entityId: action.id, ip, importance: 'medium',
    after: { actionId: action.id, name: action.name, targets: ids.length, ok: ok.length, failed: failed.length },
  });
  return { action, ok, failed };
}

function applyEffect(db, settings, { action, ctxInfo, actor, ip }) {
  const cfg = action.config || {};
  switch (action.effect) {
    case 'transition_status': {
      const to = String(cfg.to || '');
      if (!to) throw new ActionError('وضعیت مقصد برای این اکشن تعیین نشده است.');
      // انتقال وضعیت نوبت از مسیر قانونی رزرو انجام می‌شود تا قواعد بازیگر/ممیزی حفظ شود
      if (ctxInfo.entityType !== 'appointment') throw new ActionError('این اثر فقط روی نوبت کاربرد دارد.');
      const after = transitionAppointment(db, settings, { actor: actor || { id: null, role: 'admin', name: 'سیستم' }, appointmentId: ctxInfo.entityId, to, reason: cfg.reason || `اجرای اکشن «${action.name}»`, ip });
      return `وضعیت به «${to}» تغییر کرد (نوبت ${after.id}).`;
    }
    case 'add_note': {
      const text = String(cfg.text || '').trim();
      if (!text) throw new ActionError('متن یادداشت خالی است.');
      if (ctxInfo.entityType === 'customer') {
        const uidv = ctxInfo.entityId;
        const prof = db.prepare('SELECT notes FROM customer_profiles WHERE user_id=?').get(uidv);
        const old = prof?.notes || '';
        const next = (old ? old + '\n' : '') + `[${new Date().toISOString().slice(0, 10)}] ${text}`;
        if (db.prepare('SELECT 1 FROM customer_profiles WHERE user_id=?').get(uidv)) {
          db.prepare('UPDATE customer_profiles SET notes=? WHERE user_id=?').run(next.slice(0, 4000), uidv);
        } else {
          db.prepare('INSERT INTO customer_profiles(user_id,notes) VALUES(?,?)').run(uidv, next.slice(0, 4000));
        }
        return 'یادداشت مشتری ثبت شد.';
      }
      if (ctxInfo.entityType === 'animal') {
        const old = ctxInfo.data.notes || '';
        const next = (old ? old + '\n' : '') + `[${new Date().toISOString().slice(0, 10)}] ${text}`;
        db.prepare('UPDATE animals SET notes=?, updated_at=? WHERE id=?').run(next.slice(0, 4000), new Date().toISOString(), ctxInfo.entityId);
        return 'یادداشت حیوان ثبت شد.';
      }
      if (ctxInfo.entityType === 'medical_record') {
        const old = ctxInfo.data.follow_up || '';
        const next = (old ? old + '\n' : '') + `[${new Date().toISOString().slice(0, 10)}] ${text}`;
        db.prepare('UPDATE medical_records SET follow_up=? WHERE id=?').run(next.slice(0, 4000), ctxInfo.entityId);
        return 'یادداشت پرونده ثبت شد.';
      }
      if (ctxInfo.entityType === 'appointment') {
        const old = ctxInfo.data.reason || '';
        const next = (old ? old + ' | ' : '') + text;
        db.prepare('UPDATE appointments SET reason=? WHERE id=?').run(next.slice(0, 500), ctxInfo.entityId);
        return 'یادداشت نوبت ثبت شد.';
      }
      throw new ActionError('افزودن یادداشت برای این نوع موجودیت پشتیبانی نمی‌شود.');
    }
    case 'notify': {
      const title = String(cfg.title || '').trim();
      const body = String(cfg.body || '').trim();
      if (!title) throw new ActionError('عنوان اعلان خالی است.');
      let userId = null;
      if (ctxInfo.entityType === 'customer') userId = ctxInfo.entityId;
      else if (ctxInfo.entityType === 'appointment') userId = ctxInfo.data.customer_id;
      else if (ctxInfo.entityType === 'animal') userId = ctxInfo.data.customer_id;
      else if (ctxInfo.entityType === 'medical_record') userId = ctxInfo.data.doctor_id;
      if (!userId) throw new ActionError('گیرندهٔ اعلان مشخص نشد.');
      notify(db, userId, title, body);
      return 'اعلان ارسال شد.';
    }
    case 'assign_doctor': {
      const doctorId = Number(cfg.doctorId);
      if (!Number.isInteger(doctorId) || doctorId <= 0) throw new ActionError('پزشک برای این اکشن تعیین نشده است.');
      if (ctxInfo.entityType !== 'customer') throw new ActionError('این اثر فقط روی مشتری کاربرد دارد.');
      const doc = db.prepare("SELECT id FROM users WHERE id=? AND role='doctor' AND deleted_at IS NULL").get(doctorId);
      if (!doc) throw new ActionError('پزشک یافت نشد یا فعال نیست.');
      const exists = db.prepare('SELECT 1 FROM doctor_customers WHERE doctor_id=? AND customer_id=?').get(doctorId, ctxInfo.entityId);
      if (!exists) {
        db.prepare('INSERT INTO doctor_customers(doctor_id,customer_id,assigned_by,assigned_at) VALUES(?,?,?,?)')
          .run(doctorId, ctxInfo.entityId, actor?.id ?? null, new Date().toISOString());
        db.prepare('INSERT INTO doctor_customer_history(doctor_id,customer_id,action,by_user,note) VALUES(?,?,?,?,?)')
          .run(doctorId, ctxInfo.entityId, 'assign', actor?.id ?? null, `توسط اکشن «${action.name}»`);
      }
      return 'پزشک به مشتری انتساب یافت.';
    }
    case 'set_flag': {
      const field = String(cfg.flag || '');
      const allowed = FLAG_FIELDS[ctxInfo.entityType] || [];
      if (!allowed.includes(field)) throw new ActionError('پرچم انتخاب‌شده برای این نوع موجودیت مجاز نیست.');
      const value = cfg.value === undefined ? 1 : Number(cfg.value);
      const table = TABLE_FOR[ctxInfo.entityType];
      db.prepare(`UPDATE ${table} SET ${field}=? WHERE id=?`).run(Number.isFinite(value) ? value : 1, ctxInfo.entityId);
      return `پرچم «${field}» به‌روزرسانی شد.`;
    }
    default:
      throw new ActionError('نوع اثر پشتیبانی نمی‌شود.');
  }
}

// گذار وضعیت از طریق قلاب مشترک (hooks.js) انجام می‌شود تا وابستگی چرخه‌ای ایجاد نشود.
