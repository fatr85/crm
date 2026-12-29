// لایه CRM عمومی: شرکت، مخاطب، سرنخ، معامله، قیف فروش، وظیفه، برچسب و فعالیت.
// همه توابع این فایل داده‌محور و مستقل از HTTP هستند تا در ویزارد نصب، موتور اتوماسیون و تست‌ها بازاستفاده شوند.
import { nowIso } from './util.js';
import { digits } from './time.js';

export const CONTACT_STATUS = { new: 'جدید', active: 'فعال', inactive: 'غیرفعال' };
export const LEAD_STATUS = {
  new: 'جدید', contacted: 'تماس گرفته‌شده', qualified: 'واجد شرایط', converted: 'تبدیل‌شده', disqualified: 'ردشده',
};
export const DEAL_STATUS = { open: 'باز', won: 'برنده', lost: 'از دست‌رفته' };
export const TASK_STATUS = { open: 'باز', done: 'انجام‌شده', cancelled: 'لغوشده' };
export const TASK_PRIORITY = { low: 'کم', normal: 'معمولی', high: 'فوری' };
export const ACTIVITY_KIND = { note: 'یادداشت', call: 'تماس', email: 'ایمیل', meeting: 'جلسه', system: 'سیستمی' };
export const SOURCES = {
  manual: 'ثبت دستی', site: 'وب‌سایت', instagram: 'اینستاگرام', referral: 'معرفی مشتری',
  phone: 'تماس تلفنی', campaign: 'کمپین تبلیغاتی', automation: 'اتوماسیون', clinic: 'پذیرش کلینیک',
};
export const CURRENCIES = {
  IRT: { label: 'تومان', code: 'IRT' },
  IRR: { label: 'ریال', code: 'IRR' },
  USD: { label: 'دلار', code: 'USD' },
  EUR: { label: 'یورو', code: 'EUR' },
};
export const DEFAULT_STAGES = [
  { name: 'تماس اولیه', probability: 10, kind: 'open', color: '#94a3b8' },
  { name: 'نیازسنجی', probability: 30, kind: 'open', color: '#38bdf8' },
  { name: 'ارسال پیشنهاد', probability: 55, kind: 'open', color: '#f59e0b' },
  { name: 'مذاکره', probability: 75, kind: 'open', color: '#8b5cf6' },
  { name: 'برنده', probability: 100, kind: 'won', color: '#16a34a' },
  { name: 'از دست‌رفته', probability: 0, kind: 'lost', color: '#dc2626' },
];

export class CrmError extends Error {
  constructor(message, code = 422) { super(message); this.name = 'CrmError'; this.code = code; }
}

export function toFaDigitsSafe(s) { return digits(s); }

export function parseAmount(v) {
  const raw = String(v ?? '').replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[,٬\s]/g, '').replace(/[^\d.-]/g, '');
  if (raw === '' || raw === '-' || raw === '.') return 0;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) throw new CrmError('مبلغ واردشده معتبر نیست.');
  return Math.round(n * 100) / 100;
}

export function formatMoney(amount, currency = 'IRT') {
  const cur = CURRENCIES[currency] ? currency : 'IRT';
  const n = Number(amount || 0);
  const num = n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return `${digits(num)} ${CURRENCIES[cur].label}`;
}

export function currencyLabel(code, fallback = 'تومان') {
  return CURRENCIES[code]?.label || fallback;
}

// ---------- قیف فروش ----------
export function ensurePipeline(db, { name = 'قیف فروش اصلی', stages = DEFAULT_STAGES, makeDefault = true } = {}) {
  let row = db.prepare('SELECT * FROM pipelines WHERE name=?').get(name);
  let id;
  if (row) id = row.id;
  else {
    id = Number(db.prepare('INSERT INTO pipelines(name,is_default) VALUES(?,?)').run(name, makeDefault ? 1 : 0).lastInsertRowid);
  }
  const hasStages = db.prepare('SELECT COUNT(*) c FROM pipeline_stages WHERE pipeline_id=?').get(id).c;
  if (!hasStages) {
    stages.forEach((st, i) => {
      db.prepare('INSERT OR IGNORE INTO pipeline_stages(pipeline_id,name,position,probability,kind,color) VALUES(?,?,?,?,?,?)')
        .run(id, st.name, i, st.probability ?? 50, st.kind || 'open', st.color || '#0f766e');
    });
  }
  if (makeDefault) {
    db.prepare('UPDATE pipelines SET is_default=0 WHERE id<>?').run(id);
    db.prepare('UPDATE pipelines SET is_default=1 WHERE id=?').run(id);
  }
  return id;
}

export function listPipelines(db) {
  return db.prepare('SELECT * FROM pipelines ORDER BY is_default DESC, id').all();
}

export function listStages(db, pipelineId) {
  return db.prepare('SELECT * FROM pipeline_stages WHERE pipeline_id=? ORDER BY position, id').all(Number(pipelineId));
}

export function defaultPipeline(db, fallbackId = null) {
  let p = db.prepare('SELECT * FROM pipelines ORDER BY is_default DESC, id LIMIT 1').get();
  if (!p && fallbackId) p = db.prepare('SELECT * FROM pipelines WHERE id=?').get(fallbackId);
  return p || null;
}

export function stagesWithDeals(db, pipelineId) {
  const stages = listStages(db, pipelineId);
  return stages.map(st => {
    const deals = db.prepare(`SELECT d.*, c.name AS contact_name, co.name AS company_name, u.name AS owner_name
      FROM deals d LEFT JOIN contacts c ON c.id=d.contact_id LEFT JOIN companies co ON co.id=d.company_id
      LEFT JOIN users u ON u.id=d.owner_id
      WHERE d.pipeline_id=? AND d.stage_id=? AND d.deleted_at IS NULL AND d.status='open'
      ORDER BY d.amount DESC, d.id DESC`).all(Number(pipelineId), st.id);
    return { ...st, deals, total: deals.reduce((a, d) => a + (d.amount || 0), 0) };
  });
}

// ---------- فعالیت‌ها و برچسب‌ها ----------
export function addActivity(db, { entityType, entityId, kind = 'note', body = '', actorId = null }) {
  if (!entityType || !entityId) return null;
  const safeKind = ACTIVITY_KIND[kind] ? kind : 'note';
  return Number(db.prepare('INSERT INTO activities(entity_type,entity_id,kind,body,actor_id) VALUES(?,?,?,?,?)')
    .run(entityType, Number(entityId), safeKind, String(body).slice(0, 2000), actorId).lastInsertRowid);
}

export function listActivities(db, entityType, entityId, limit = 50) {
  return db.prepare(`SELECT a.*, u.name AS actor_name FROM activities a LEFT JOIN users u ON u.id=a.actor_id
    WHERE a.entity_type=? AND a.entity_id=? ORDER BY a.id DESC LIMIT ?`).all(entityType, Number(entityId), Number(limit));
}

export function addTag(db, { entityType, entityId, name, color = '#0f766e' }) {
  const tagName = String(name || '').trim().slice(0, 40);
  if (!tagName) return null;
  db.prepare('INSERT OR IGNORE INTO tags(name,color) VALUES(?,?)').run(tagName, color);
  const tag = db.prepare('SELECT * FROM tags WHERE name=?').get(tagName);
  db.prepare('INSERT OR IGNORE INTO entity_tags(entity_type,entity_id,tag_id) VALUES(?,?,?)').run(entityType, Number(entityId), tag.id);
  return tag;
}

export function listTags(db, entityType, entityId) {
  return db.prepare(`SELECT t.* FROM tags t JOIN entity_tags et ON et.tag_id=t.id
    WHERE et.entity_type=? AND et.entity_id=? ORDER BY t.name`).all(entityType, Number(entityId));
}

export function allTags(db) {
  return db.prepare('SELECT * FROM tags ORDER BY name').all();
}

// ---------- شرکت ----------
export function createCompany(db, data, actorId = null) {
  const name = String(data.name || '').trim();
  if (name.length < 2) throw new CrmError('نام شرکت/کسب‌وکار لازم است (حداقل ۲ حرف).');
  const info = db.prepare(`INSERT INTO companies(name,domain,industry,phone,address,owner_id,notes,created_by)
    VALUES(?,?,?,?,?,?,?,?)`).run(
    name.slice(0, 150), String(data.domain || '').slice(0, 150), String(data.industry || '').slice(0, 100),
    String(data.phone || '').slice(0, 30), String(data.address || '').slice(0, 300),
    data.owner_id ? Number(data.owner_id) : null, String(data.notes || '').slice(0, 1000), actorId);
  const id = Number(info.lastInsertRowid);
  addActivity(db, { entityType: 'company', entityId: id, kind: 'system', body: 'شرکت ایجاد شد.', actorId });
  return id;
}

export function updateCompany(db, id, data, actorId = null) {
  const cur = db.prepare('SELECT * FROM companies WHERE id=? AND deleted_at IS NULL').get(Number(id));
  if (!cur) throw new CrmError('شرکت یافت نشد.', 404);
  const name = String(data.name ?? cur.name).trim();
  if (name.length < 2) throw new CrmError('نام شرکت لازم است.');
  db.prepare(`UPDATE companies SET name=?,domain=?,industry=?,phone=?,address=?,owner_id=?,notes=?,updated_at=? WHERE id=?`)
    .run(name.slice(0, 150), String(data.domain ?? cur.domain).slice(0, 150), String(data.industry ?? cur.industry).slice(0, 100),
      String(data.phone ?? cur.phone).slice(0, 30), String(data.address ?? cur.address).slice(0, 300),
      data.owner_id === undefined ? cur.owner_id : (data.owner_id ? Number(data.owner_id) : null),
      String(data.notes ?? cur.notes).slice(0, 1000), nowIso(), Number(id));
  return Number(id);
}

export function deleteCompany(db, id) {
  db.prepare('UPDATE companies SET deleted_at=? WHERE id=?').run(nowIso(), Number(id));
  db.prepare('UPDATE contacts SET company_id=NULL WHERE company_id=?').run(Number(id));
}

export function listCompanies(db, { q = '', ownerId = null, limit = 300 } = {}) {
  const where = ['c.deleted_at IS NULL'];
  const params = [];
  if (q) { where.push('(c.name LIKE ? OR c.domain LIKE ? OR c.industry LIKE ?)'); params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  if (ownerId) { where.push('c.owner_id=?'); params.push(Number(ownerId)); }
  return db.prepare(`SELECT c.*, u.name AS owner_name,
      (SELECT COUNT(*) FROM contacts ct WHERE ct.company_id=c.id AND ct.deleted_at IS NULL) AS contacts_count,
      (SELECT COUNT(*) FROM deals d WHERE d.company_id=c.id AND d.deleted_at IS NULL AND d.status='open') AS open_deals,
      (SELECT COALESCE(SUM(d.amount),0) FROM deals d WHERE d.company_id=c.id AND d.deleted_at IS NULL AND d.status='open') AS open_value
    FROM companies c LEFT JOIN users u ON u.id=c.owner_id WHERE ${where.join(' AND ')}
    ORDER BY c.name LIMIT ?`).all(...params, Number(limit));
}

export function getCompany(db, id) {
  return db.prepare(`SELECT c.*, u.name AS owner_name FROM companies c LEFT JOIN users u ON u.id=c.owner_id
    WHERE c.id=? AND c.deleted_at IS NULL`).get(Number(id)) || null;
}

// ---------- مخاطب ----------
function normalizeEmail(v) { return String(v || '').trim().toLowerCase().slice(0, 150); }
function normalizePhone(v) {
  return String(v || '').replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[\s\-()]/g, '').slice(0, 30);
}

export function createContact(db, data, actorId = null) {
  const name = String(data.name || '').trim();
  if (name.length < 2) throw new CrmError('نام مخاطب لازم است (حداقل ۲ حرف).');
  const email = normalizeEmail(data.email);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new CrmError('ایمیل مخاطب معتبر نیست.');
  const dup = email ? db.prepare('SELECT id FROM contacts WHERE email=? AND deleted_at IS NULL').get(email) : null;
  if (dup) throw new CrmError(`مخاطبی با این ایمیل قبلاً ثبت شده است (#${dup.id}).`);
  const companyId = data.company_id ? Number(data.company_id) : null;
  if (companyId && !db.prepare('SELECT id FROM companies WHERE id=? AND deleted_at IS NULL').get(companyId)) throw new CrmError('شرکت انتخاب‌شده معتبر نیست.');
  const status = CONTACT_STATUS[data.status] ? data.status : 'active';
  const score = Math.max(0, Math.min(100, Number(data.score) || 0));
  const info = db.prepare(`INSERT INTO contacts(name,email,phone,job_title,company_id,owner_id,source,status,score,customer_id,notes,created_by)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    name.slice(0, 120), email, normalizePhone(data.phone), String(data.job_title || '').slice(0, 100), companyId,
    data.owner_id ? Number(data.owner_id) : null, SOURCES[data.source] ? data.source : 'manual', status, score,
    data.customer_id ? Number(data.customer_id) : null, String(data.notes || '').slice(0, 1000), actorId);
  const id = Number(info.lastInsertRowid);
  addActivity(db, { entityType: 'contact', entityId: id, kind: 'system', body: 'مخاطب ایجاد شد.', actorId });
  return id;
}

// پیوند مشتری کلینیک به مخاطب CRM: اگر مخاطبی با همان ایمیل باشد فقط پیوند می‌خورد،
// وگرنه مخاطب جدید با منبع «پذیرش کلینیک» ساخته می‌شود. بازگشتی: { id, created } یا null.
export function linkCustomerContact(db, customer, actorId = null) {
  const cid = Number(customer?.id);
  if (!cid) return null;
  const existing = db.prepare('SELECT id FROM contacts WHERE customer_id=? AND deleted_at IS NULL').get(cid);
  if (existing) return { id: existing.id, created: false };
  const email = normalizeEmail(customer.email);
  const byEmail = email ? db.prepare('SELECT id, customer_id FROM contacts WHERE email=? AND deleted_at IS NULL').get(email) : null;
  if (byEmail) {
    if (!byEmail.customer_id) {
      db.prepare('UPDATE contacts SET customer_id=?, updated_at=? WHERE id=?').run(cid, nowIso(), byEmail.id);
      addActivity(db, { entityType: 'contact', entityId: byEmail.id, kind: 'system', body: 'به مشتری کلینیک پیوند شد.', actorId });
    }
    return { id: byEmail.id, created: false };
  }
  try {
    const id = createContact(db, {
      name: customer.name || `مشتری #${cid}`, email: customer.email || '', phone: customer.phone || '',
      source: 'clinic', status: 'active', customer_id: cid, notes: 'ایجاد خودکار از پرونده مشتری کلینیک',
    }, actorId);
    return { id, created: true };
  } catch (e) {
    if (e instanceof CrmError) return null;   // مثلاً ایمیل تکراری/نامعتبر: نباید جریان پذیرش را بشکند
    throw e;
  }
}

// واردکردن مشتریان بدون مخاطب به CRM (اکشن دستی مدیر). بازگشتی: { total, created, linked }
export function importClinicCustomers(db, actorId = null) {
  const rows = db.prepare(`SELECT u.id, u.name, u.email, u.phone FROM users u
    WHERE u.role='customer' AND u.deleted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM contacts c WHERE c.customer_id=u.id AND c.deleted_at IS NULL)
    ORDER BY u.id`).all();
  let created = 0, linked = 0;
  for (const row of rows) {
    const res = linkCustomerContact(db, row, actorId);
    if (res) { if (res.created) created++; else linked++; }
  }
  return { total: rows.length, created, linked };
}

export function countUnlinkedCustomers(db) {
  return db.prepare(`SELECT COUNT(*) c FROM users u WHERE u.role='customer' AND u.deleted_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM contacts c WHERE c.customer_id=u.id AND c.deleted_at IS NULL)`).get().c;
}

export function updateContact(db, id, data, actorId = null) {
  const cur = db.prepare('SELECT * FROM contacts WHERE id=? AND deleted_at IS NULL').get(Number(id));
  if (!cur) throw new CrmError('مخاطب یافت نشد.', 404);
  const name = String(data.name ?? cur.name).trim();
  if (name.length < 2) throw new CrmError('نام مخاطب لازم است.');
  const email = data.email === undefined ? cur.email : normalizeEmail(data.email);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new CrmError('ایمیل مخاطب معتبر نیست.');
  if (email) {
    const dup = db.prepare('SELECT id FROM contacts WHERE email=? AND deleted_at IS NULL AND id<>?').get(email, Number(id));
    if (dup) throw new CrmError('مخاطب دیگری با این ایمیل ثبت شده است.');
  }
  const companyId = data.company_id === undefined ? cur.company_id : (data.company_id ? Number(data.company_id) : null);
  if (companyId && !db.prepare('SELECT id FROM companies WHERE id=? AND deleted_at IS NULL').get(companyId)) throw new CrmError('شرکت انتخاب‌شده معتبر نیست.');
  const status = CONTACT_STATUS[data.status] ? data.status : cur.status;
  db.prepare(`UPDATE contacts SET name=?,email=?,phone=?,job_title=?,company_id=?,owner_id=?,source=?,status=?,score=?,notes=?,updated_at=? WHERE id=?`)
    .run(name.slice(0, 120), email, data.phone === undefined ? cur.phone : normalizePhone(data.phone),
      String(data.job_title ?? cur.job_title).slice(0, 100), companyId,
      data.owner_id === undefined ? cur.owner_id : (data.owner_id ? Number(data.owner_id) : null),
      SOURCES[data.source] ? data.source : cur.source, status,
      data.score === undefined ? cur.score : Math.max(0, Math.min(100, Number(data.score) || 0)),
      String(data.notes ?? cur.notes).slice(0, 1000), nowIso(), Number(id));
  return Number(id);
}

export function deleteContact(db, id) {
  db.prepare('UPDATE contacts SET deleted_at=? WHERE id=?').run(nowIso(), Number(id));
}

export function getContact(db, id) {
  return db.prepare(`SELECT ct.*, co.name AS company_name, u.name AS owner_name
    FROM contacts ct LEFT JOIN companies co ON co.id=ct.company_id LEFT JOIN users u ON u.id=ct.owner_id
    WHERE ct.id=? AND ct.deleted_at IS NULL`).get(Number(id)) || null;
}

export function listContacts(db, { q = '', status = '', companyId = null, ownerId = null, tag = '', limit = 300 } = {}) {
  const where = ['ct.deleted_at IS NULL'];
  const params = [];
  if (q) { where.push('(ct.name LIKE ? OR ct.email LIKE ? OR ct.phone LIKE ?)'); params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  if (status && CONTACT_STATUS[status]) { where.push('ct.status=?'); params.push(status); }
  if (companyId) { where.push('ct.company_id=?'); params.push(Number(companyId)); }
  if (ownerId) { where.push('ct.owner_id=?'); params.push(Number(ownerId)); }
  if (tag) { where.push('ct.id IN (SELECT et.entity_id FROM entity_tags et JOIN tags t ON t.id=et.tag_id WHERE et.entity_type=\'contact\' AND t.name=?)'); params.push(tag); }
  return db.prepare(`SELECT ct.*, co.name AS company_name, u.name AS owner_name,
      (SELECT COUNT(*) FROM deals d WHERE d.contact_id=ct.id AND d.deleted_at IS NULL AND d.status='open') AS open_deals,
      (SELECT COALESCE(SUM(d.amount),0) FROM deals d WHERE d.contact_id=ct.id AND d.deleted_at IS NULL AND d.status='won') AS won_value
    FROM contacts ct LEFT JOIN companies co ON co.id=ct.company_id LEFT JOIN users u ON u.id=ct.owner_id
    WHERE ${where.join(' AND ')} ORDER BY ct.id DESC LIMIT ?`).all(...params, Number(limit));
}

// ---------- سرنخ ----------
export function createLead(db, data, actorId = null) {
  const name = String(data.name || '').trim();
  if (name.length < 2) throw new CrmError('نام سرنخ لازم است (حداقل ۲ حرف).');
  const email = normalizeEmail(data.email);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new CrmError('ایمیل سرنخ معتبر نیست.');
  const status = LEAD_STATUS[data.status] ? data.status : 'new';
  const info = db.prepare(`INSERT INTO leads(name,email,phone,company_name,source,status,score,owner_id,notes,created_by)
    VALUES(?,?,?,?,?,?,?,?,?,?)`).run(
    name.slice(0, 120), email, normalizePhone(data.phone), String(data.company_name || '').slice(0, 150),
    SOURCES[data.source] ? data.source : 'manual', status, Math.max(0, Math.min(100, Number(data.score) || 0)),
    data.owner_id ? Number(data.owner_id) : null, String(data.notes || '').slice(0, 1000), actorId);
  const id = Number(info.lastInsertRowid);
  addActivity(db, { entityType: 'lead', entityId: id, kind: 'system', body: 'سرنخ ایجاد شد.', actorId });
  return id;
}

export function updateLead(db, id, data, actorId = null) {
  const cur = db.prepare('SELECT * FROM leads WHERE id=? AND deleted_at IS NULL').get(Number(id));
  if (!cur) throw new CrmError('سرنخ یافت نشد.', 404);
  const name = String(data.name ?? cur.name).trim();
  if (name.length < 2) throw new CrmError('نام سرنخ لازم است.');
  const status = LEAD_STATUS[data.status] ? data.status : cur.status;
  db.prepare(`UPDATE leads SET name=?,email=?,phone=?,company_name=?,source=?,status=?,score=?,owner_id=?,notes=?,updated_at=? WHERE id=?`)
    .run(name.slice(0, 120), data.email === undefined ? cur.email : normalizeEmail(data.email),
      data.phone === undefined ? cur.phone : normalizePhone(data.phone),
      String(data.company_name ?? cur.company_name).slice(0, 150),
      SOURCES[data.source] ? data.source : cur.source, status,
      data.score === undefined ? cur.score : Math.max(0, Math.min(100, Number(data.score) || 0)),
      data.owner_id === undefined ? cur.owner_id : (data.owner_id ? Number(data.owner_id) : null),
      String(data.notes ?? cur.notes).slice(0, 1000), nowIso(), Number(id));
  return Number(id);
}

export function deleteLead(db, id) {
  db.prepare('UPDATE leads SET deleted_at=? WHERE id=?').run(nowIso(), Number(id));
}

export function getLead(db, id) {
  return db.prepare(`SELECT l.*, u.name AS owner_name FROM leads l LEFT JOIN users u ON u.id=l.owner_id
    WHERE l.id=? AND l.deleted_at IS NULL`).get(Number(id)) || null;
}

export function listLeads(db, { q = '', status = '', source = '', ownerId = null, limit = 300 } = {}) {
  const where = ['l.deleted_at IS NULL'];
  const params = [];
  if (q) { where.push('(l.name LIKE ? OR l.email LIKE ? OR l.phone LIKE ? OR l.company_name LIKE ?)'); params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`); }
  if (status && LEAD_STATUS[status]) { where.push('l.status=?'); params.push(status); }
  if (source && SOURCES[source]) { where.push('l.source=?'); params.push(source); }
  if (ownerId) { where.push('l.owner_id=?'); params.push(Number(ownerId)); }
  return db.prepare(`SELECT l.*, u.name AS owner_name FROM leads l LEFT JOIN users u ON u.id=l.owner_id
    WHERE ${where.join(' AND ')} ORDER BY l.id DESC LIMIT ?`).all(...params, Number(limit));
}

// تبدیل سرنخ به مخاطب + معامله (یک‌بار برای هر سرنخ)
export function convertLead(db, leadId, { ownerId = null, pipelineId = null, stageId = null, amount = 0, title = '', actorId = null } = {}) {
  const lead = getLead(db, leadId);
  if (!lead) throw new CrmError('سرنخ یافت نشد.', 404);
  if (lead.status === 'converted' && lead.converted_contact_id) {
    throw new CrmError('این سرنخ قبلاً تبدیل شده است.', 409);
  }
  let companyId = null;
  if (lead.company_name) {
    const ex = db.prepare('SELECT id FROM companies WHERE name=? AND deleted_at IS NULL').get(lead.company_name);
    companyId = ex ? ex.id : createCompany(db, { name: lead.company_name, owner_id: ownerId ?? lead.owner_id }, actorId);
  }
  const contactId = createContact(db, {
    name: lead.name, email: lead.email, phone: lead.phone, company_id: companyId,
    owner_id: ownerId ?? lead.owner_id, source: lead.source, status: 'new', notes: lead.notes,
  }, actorId);
  const pipeline = pipelineId ? db.prepare('SELECT * FROM pipelines WHERE id=?').get(Number(pipelineId)) : defaultPipeline(db);
  if (!pipeline) throw new CrmError('هیچ قیف فروشی تعریف نشده است.', 409);
  const firstStage = stageId
    ? db.prepare('SELECT * FROM pipeline_stages WHERE id=? AND pipeline_id=?').get(Number(stageId), pipeline.id)
    : listStages(db, pipeline.id).find(s => s.kind === 'open');
  if (!firstStage) throw new CrmError('مرحله معتبر برای قیف انتخاب‌شده یافت نشد.');
  const dealId = createDeal(db, {
    title: title || `${lead.name}${lead.company_name ? ' — ' + lead.company_name : ''}`,
    contact_id: contactId, company_id: companyId, lead_id: lead.id,
    pipeline_id: pipeline.id, stage_id: firstStage.id, amount, owner_id: ownerId ?? lead.owner_id,
    source: lead.source,
  }, actorId);
  db.prepare("UPDATE leads SET status='converted', converted_contact_id=?, converted_deal_id=?, updated_at=? WHERE id=?")
    .run(contactId, dealId, nowIso(), Number(leadId));
  addActivity(db, { entityType: 'lead', entityId: Number(leadId), kind: 'system', body: `به مخاطب #${contactId} و معامله #${dealId} تبدیل شد.`, actorId });
  return { contactId, dealId, companyId };
}

// ---------- معامله ----------
export function createDeal(db, data, actorId = null) {
  const title = String(data.title || '').trim();
  if (title.length < 2) throw new CrmError('عنوان معامله لازم است (حداقل ۲ حرف).');
  const pipeline = data.pipeline_id ? db.prepare('SELECT * FROM pipelines WHERE id=?').get(Number(data.pipeline_id)) : defaultPipeline(db);
  if (!pipeline) throw new CrmError('هیچ قیف فروشی تعریف نشده است.', 409);
  const stages = listStages(db, pipeline.id);
  if (!stages.length) throw new CrmError('قیف انتخاب‌شده مرحله ندارد.', 409);
  const stage = data.stage_id ? stages.find(s => s.id === Number(data.stage_id)) : stages.find(s => s.kind === 'open') || stages[0];
  if (!stage) throw new CrmError('مرحله انتخاب‌شده در این قیف نیست.');
  const amount = data.amount === undefined ? 0 : parseAmount(data.amount);
  const status = stage.kind === 'won' ? 'won' : stage.kind === 'lost' ? 'lost' : 'open';
  const contactId = data.contact_id ? Number(data.contact_id) : null;
  if (contactId && !db.prepare('SELECT id FROM contacts WHERE id=? AND deleted_at IS NULL').get(contactId)) throw new CrmError('مخاطب انتخاب‌شده معتبر نیست.');
  const companyId = data.company_id ? Number(data.company_id) : null;
  if (companyId && !db.prepare('SELECT id FROM companies WHERE id=? AND deleted_at IS NULL').get(companyId)) throw new CrmError('شرکت انتخاب‌شده معتبر نیست.');
  const info = db.prepare(`INSERT INTO deals(title,contact_id,company_id,lead_id,pipeline_id,stage_id,amount,currency,expected_close,status,probability,owner_id,source,created_by)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    title.slice(0, 150), contactId, companyId, data.lead_id ? Number(data.lead_id) : null,
    pipeline.id, stage.id, amount, CURRENCIES[data.currency] ? data.currency : 'IRT',
    data.expected_close || null, status, stage.probability,
    data.owner_id ? Number(data.owner_id) : null, SOURCES[data.source] ? data.source : 'manual', actorId);
  const id = Number(info.lastInsertRowid);
  addActivity(db, { entityType: 'deal', entityId: id, kind: 'system', body: `معامله ایجاد شد (مرحله: ${stage.name}).`, actorId });
  return id;
}

export function updateDeal(db, id, data, actorId = null) {
  const cur = db.prepare('SELECT * FROM deals WHERE id=? AND deleted_at IS NULL').get(Number(id));
  if (!cur) throw new CrmError('معامله یافت نشد.', 404);
  const title = String(data.title ?? cur.title).trim();
  if (title.length < 2) throw new CrmError('عنوان معامله لازم است.');
  const amount = data.amount === undefined ? cur.amount : parseAmount(data.amount);
  const contactId = data.contact_id === undefined ? cur.contact_id : (data.contact_id ? Number(data.contact_id) : null);
  const companyId = data.company_id === undefined ? cur.company_id : (data.company_id ? Number(data.company_id) : null);
  db.prepare(`UPDATE deals SET title=?,contact_id=?,company_id=?,amount=?,currency=?,expected_close=?,owner_id=?,source=?,updated_at=? WHERE id=?`)
    .run(title.slice(0, 150), contactId, companyId, amount,
      CURRENCIES[data.currency] ? data.currency : cur.currency,
      data.expected_close === undefined ? cur.expected_close : (data.expected_close || null),
      data.owner_id === undefined ? cur.owner_id : (data.owner_id ? Number(data.owner_id) : null),
      SOURCES[data.source] ? data.source : cur.source, nowIso(), Number(id));
  return Number(id);
}

// جابه‌جایی مرحله: با تغییر مرحله، وضعیت/احتمال و در صورت لزوم closed_at به‌روز می‌شود
export function moveDealStage(db, id, stageId, actorId = null) {
  const deal = db.prepare('SELECT * FROM deals WHERE id=? AND deleted_at IS NULL').get(Number(id));
  if (!deal) throw new CrmError('معامله یافت نشد.', 404);
  const stage = db.prepare('SELECT * FROM pipeline_stages WHERE id=? AND pipeline_id=?').get(Number(stageId), deal.pipeline_id);
  if (!stage) throw new CrmError('مرحله انتخاب‌شده در قیف این معامله نیست.');
  if (deal.stage_id === stage.id) return { deal, stage, changed: false };
  const status = stage.kind === 'won' ? 'won' : stage.kind === 'lost' ? 'lost' : 'open';
  const closedAt = status === 'open' ? null : nowIso();
  db.prepare('UPDATE deals SET stage_id=?,status=?,probability=?,closed_at=?,updated_at=? WHERE id=?')
    .run(stage.id, status, stage.probability, closedAt, nowIso(), deal.id);
  const fromStage = db.prepare('SELECT name FROM pipeline_stages WHERE id=?').get(deal.stage_id);
  addActivity(db, { entityType: 'deal', entityId: deal.id, kind: 'system', body: `مرحله از «${fromStage?.name || '—'}» به «${stage.name}» تغییر کرد.`, actorId });
  return { deal: { ...deal, stage_id: stage.id, status, probability: stage.probability }, stage, changed: true, fromStage };
}

export function closeDeal(db, id, { status = 'lost', reason = '', actorId = null } = {}) {
  const deal = db.prepare('SELECT * FROM deals WHERE id=? AND deleted_at IS NULL').get(Number(id));
  if (!deal) throw new CrmError('معامله یافت نشد.', 404);
  if (!['won', 'lost'].includes(status)) throw new CrmError('وضعیت پایانی معتبر نیست.');
  const stage = db.prepare('SELECT * FROM pipeline_stages WHERE pipeline_id=? AND kind=? ORDER BY position LIMIT 1')
    .get(deal.pipeline_id, status);
  db.prepare('UPDATE deals SET status=?,stage_id=?,probability=?,loss_reason=?,closed_at=?,updated_at=? WHERE id=?')
    .run(status, stage ? stage.id : deal.stage_id, status === 'won' ? 100 : 0, String(reason || '').slice(0, 300), nowIso(), nowIso(), deal.id);
  addActivity(db, { entityType: 'deal', entityId: deal.id, kind: 'system', body: status === 'won' ? 'معامله برنده شد.' : `معامله از دست رفت${reason ? ': ' + reason : ''}`, actorId });
  return { deal: db.prepare('SELECT * FROM deals WHERE id=?').get(deal.id), stage };
}

export function getDeal(db, id) {
  return db.prepare(`SELECT d.*, ct.name AS contact_name, co.name AS company_name, u.name AS owner_name,
      st.name AS stage_name, st.kind AS stage_kind, p.name AS pipeline_name
    FROM deals d LEFT JOIN contacts ct ON ct.id=d.contact_id LEFT JOIN companies co ON co.id=d.company_id
    LEFT JOIN users u ON u.id=d.owner_id LEFT JOIN pipeline_stages st ON st.id=d.stage_id
    LEFT JOIN pipelines p ON p.id=d.pipeline_id
    WHERE d.id=? AND d.deleted_at IS NULL`).get(Number(id)) || null;
}

export function listDeals(db, { q = '', status = '', ownerId = null, pipelineId = null, stageId = null, limit = 300 } = {}) {
  const where = ['d.deleted_at IS NULL'];
  const params = [];
  if (q) { where.push('(d.title LIKE ? OR ct.name LIKE ? OR co.name LIKE ?)'); params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  if (status && DEAL_STATUS[status]) { where.push('d.status=?'); params.push(status); }
  if (ownerId) { where.push('d.owner_id=?'); params.push(Number(ownerId)); }
  if (pipelineId) { where.push('d.pipeline_id=?'); params.push(Number(pipelineId)); }
  if (stageId) { where.push('d.stage_id=?'); params.push(Number(stageId)); }
  return db.prepare(`SELECT d.*, ct.name AS contact_name, co.name AS company_name, u.name AS owner_name,
      st.name AS stage_name, pl.name AS pipeline_name
    FROM deals d LEFT JOIN contacts ct ON ct.id=d.contact_id LEFT JOIN companies co ON co.id=d.company_id
    LEFT JOIN users u ON u.id=d.owner_id LEFT JOIN pipeline_stages st ON st.id=d.stage_id
    LEFT JOIN pipelines pl ON pl.id=d.pipeline_id
    WHERE ${where.join(' AND ')} ORDER BY d.updated_at DESC, d.id DESC LIMIT ?`).all(...params, Number(limit));
}

export function deleteDeal(db, id) {
  db.prepare('UPDATE deals SET deleted_at=? WHERE id=?').run(nowIso(), Number(id));
}

// ---------- وظیفه ----------
export function createTask(db, data, actorId = null) {
  const title = String(data.title || '').trim();
  if (title.length < 2) throw new CrmError('عنوان وظیفه لازم است.');
  let dueAt = null;
  if (data.due_at) {
    const d = new Date(data.due_at);
    if (!isNaN(d)) dueAt = d.toISOString();
  }
  const info = db.prepare(`INSERT INTO tasks(title,notes,due_at,status,priority,entity_type,entity_id,assignee_id,created_by)
    VALUES(?,?,?,?,?,?,?,?,?)`).run(
    title.slice(0, 150), String(data.notes || '').slice(0, 1000), dueAt,
    TASK_STATUS[data.status] ? data.status : 'open',
    TASK_PRIORITY[data.priority] ? data.priority : 'normal',
    String(data.entity_type || '').slice(0, 30), data.entity_id ? Number(data.entity_id) : null,
    data.assignee_id ? Number(data.assignee_id) : null, actorId);
  return Number(info.lastInsertRowid);
}

export function completeTask(db, id, actorId = null) {
  const t = db.prepare('SELECT * FROM tasks WHERE id=? AND deleted_at IS NULL').get(Number(id));
  if (!t) throw new CrmError('وظیفه یافت نشد.', 404);
  db.prepare("UPDATE tasks SET status='done', completed_at=? WHERE id=?").run(nowIso(), t.id);
  if (t.entity_type && t.entity_id) addActivity(db, { entityType: t.entity_type, entityId: t.entity_id, kind: 'system', body: `وظیفه «${t.title}» انجام شد.`, actorId });
  return t;
}

export function deleteTask(db, id) {
  db.prepare('UPDATE tasks SET deleted_at=? WHERE id=?').run(nowIso(), Number(id));
}

export function listTasks(db, { status = 'open', assigneeId = null, entityType = '', entityId = null, q = '', limit = 300 } = {}) {
  const where = ['t.deleted_at IS NULL'];
  const params = [];
  if (status && TASK_STATUS[status]) { where.push('t.status=?'); params.push(status); }
  if (assigneeId) { where.push('t.assignee_id=?'); params.push(Number(assigneeId)); }
  if (entityType) { where.push('t.entity_type=?'); params.push(entityType); }
  if (entityId) { where.push('t.entity_id=?'); params.push(Number(entityId)); }
  if (q) { where.push('t.title LIKE ?'); params.push(`%${q}%`); }
  return db.prepare(`SELECT t.*, u.name AS assignee_name, c.name AS creator_name,
      CASE WHEN t.due_at IS NOT NULL AND t.status='open' AND t.due_at < ? THEN 1 ELSE 0 END AS is_overdue
    FROM tasks t LEFT JOIN users u ON u.id=t.assignee_id LEFT JOIN users c ON c.id=t.created_by
    WHERE ${where.join(' AND ')} ORDER BY (t.due_at IS NULL), t.due_at, t.id DESC LIMIT ?`)
    .all(nowIso(), ...params, Number(limit));
}

// ---------- شاخص‌ها ----------
export function crmStats(db, { ownerId = null } = {}) {
  const scoped = ownerId ? ' AND owner_id=? ' : ' ';
  const p = ownerId ? [Number(ownerId)] : [];
  const openDeals = db.prepare(`SELECT COUNT(*) c, COALESCE(SUM(amount),0) v FROM deals WHERE deleted_at IS NULL AND status='open'${scoped}`).get(...p);
  const won = db.prepare(`SELECT COUNT(*) c, COALESCE(SUM(amount),0) v FROM deals WHERE deleted_at IS NULL AND status='won'${scoped}`).get(...p);
  const lost = db.prepare(`SELECT COUNT(*) c, COALESCE(SUM(amount),0) v FROM deals WHERE deleted_at IS NULL AND status='lost'${scoped}`).get(...p);
  const contacts = db.prepare(`SELECT COUNT(*) c FROM contacts WHERE deleted_at IS NULL${scoped}`).get(...p);
  const companies = db.prepare(`SELECT COUNT(*) c FROM companies WHERE deleted_at IS NULL${scoped}`).get(...p);
  const newLeads = db.prepare(`SELECT COUNT(*) c FROM leads WHERE deleted_at IS NULL AND status IN ('new','contacted')${scoped}`).get(...p);
  const dueTasks = db.prepare(`SELECT COUNT(*) c FROM tasks WHERE deleted_at IS NULL AND status='open' AND due_at IS NOT NULL AND due_at < ?
      ${ownerId ? 'AND assignee_id=?' : ''}`).get(nowIso(), ...p);
  const openTasks = db.prepare(`SELECT COUNT(*) c FROM tasks WHERE deleted_at IS NULL AND status='open'${ownerId ? ' AND assignee_id=?' : ''}`).get(...p);
  const wonAll = won.c + lost.c;
  return {
    openDeals: openDeals.c, openValue: openDeals.v,
    wonDeals: won.c, wonValue: won.v, lostDeals: lost.c,
    winRate: wonAll ? Math.round((won.c / wonAll) * 100) : 0,
    contacts: contacts.c, companies: companies.c, newLeads: newLeads.c,
    dueTasks: dueTasks.c, openTasks: openTasks.c,
    avgDeal: won.c ? Math.round(won.v / won.c) : 0,
  };
}

export function monthlyWonSeries(db, months = 6) {
  // شش ماه اخیر بر اساس تاریخ بسته‌شدن معاملات برنده
  const rows = db.prepare(`SELECT substr(datetime(closed_at,'+210 minutes'),1,7) ym, COUNT(*) c, COALESCE(SUM(amount),0) v
    FROM deals WHERE deleted_at IS NULL AND status='won' AND closed_at IS NOT NULL GROUP BY ym ORDER BY ym DESC LIMIT ?`).all(months);
  return rows.reverse();
}

export function stageFunnel(db, pipelineId) {
  return db.prepare(`SELECT st.id, st.name, st.probability, st.kind, st.color,
      (SELECT COUNT(*) FROM deals d WHERE d.stage_id=st.id AND d.deleted_at IS NULL AND d.status='open') c,
      (SELECT COALESCE(SUM(d.amount),0) FROM deals d WHERE d.stage_id=st.id AND d.deleted_at IS NULL AND d.status='open') v
    FROM pipeline_stages st WHERE st.pipeline_id=? ORDER BY st.position`).all(Number(pipelineId));
}

export function crmDemoData(db, { ownerId = null } = {}) {
  // داده نمونه کوتاه و واقع‌نما برای CRM (idempotent با بررسی وجود)
  if (db.prepare('SELECT COUNT(*) c FROM contacts').get().c > 0) return { created: false };
  const existing = defaultPipeline(db);
  const pipelineId = existing ? existing.id : ensurePipeline(db);
  const stages = listStages(db, pipelineId);
  const st = (name) => stages.find(s => s.name === name) || stages[0];
  const co1 = createCompany(db, { name: 'کلینیک مهر', industry: 'سلامت و دامپزشکی', phone: '02188776655', owner_id: ownerId }, ownerId);
  const co2 = createCompany(db, { name: 'پت‌شاپ پرشین', industry: 'خرده‌فروشی', phone: '02177665544', owner_id: ownerId }, ownerId);
  const c1 = createContact(db, { name: 'سارا رضایی', email: 'sara@example.com', phone: '09123456789', company_id: co1, owner_id: ownerId, status: 'active', score: 80, job_title: 'مدیر کلینیک' }, ownerId);
  const c2 = createContact(db, { name: 'امیر تهرانی', email: 'amir@example.com', phone: '09121112233', company_id: co2, owner_id: ownerId, status: 'new', score: 45, job_title: 'مالک' }, ownerId);
  const c3 = createContact(db, { name: 'نگار احمدی', email: 'negar@example.com', phone: '09354445566', owner_id: ownerId, status: 'active', score: 65 }, ownerId);
  createLead(db, { name: 'حسین مرادی', email: 'hossein@example.com', phone: '09190001122', company_name: 'کلینیک آفتاب', source: 'instagram', owner_id: ownerId, score: 60 }, ownerId);
  createLead(db, { name: 'مریم کاظمی', email: 'maryam@example.com', phone: '09120003344', source: 'site', owner_id: ownerId, score: 30 }, ownerId);
  createDeal(db, { title: 'اشتراک سالانه پت‌شاپ', contact_id: c1, company_id: co1, stage_id: st('نیازسنجی').id, amount: 18500000, owner_id: ownerId, expected_close: null }, ownerId);
  createDeal(db, { title: 'خرید عمده غذای خشک', contact_id: c2, company_id: co2, stage_id: st('ارسال پیشنهاد').id, amount: 42500000, owner_id: ownerId }, ownerId);
  createDeal(db, { title: 'بسته واکسیناسیون سالانه', contact_id: c3, stage_id: st('مذاکره').id, amount: 9800000, owner_id: ownerId }, ownerId);
  createDeal(db, { title: 'تجهیز اتاق معاینه', contact_id: c1, company_id: co1, stage_id: st('برنده').id, amount: 120000000, owner_id: ownerId }, ownerId);
  createTask(db, { title: 'تماس پیگیری با امیر تهرانی', due_at: new Date(Date.now() + 86400000).toISOString(), priority: 'high', entity_type: 'contact', entity_id: c2, assignee_id: ownerId }, ownerId);
  createTask(db, { title: 'ارسال پیشنهاد قیمت به سارا رضایی', due_at: new Date(Date.now() + 2 * 86400000).toISOString(), entity_type: 'contact', entity_id: c1, assignee_id: ownerId }, ownerId);
  addTag(db, { entityType: 'contact', entityId: c1, name: 'مشتری وفادار' });
  addTag(db, { entityType: 'contact', entityId: c2, name: 'تازه' });
  return { created: true };
}
