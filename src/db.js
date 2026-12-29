// لایه پایگاه‌داده (SQLite داخلی Node). روی cPanel/MySQL: همین طرح با migration معادل
// در docs/02-database.md مستند شده؛ موتور فعلی SQLite با قیود FK، ایندکس و تریگر ضد هم‌پوشانی است.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export const SCHEMA_VERSION = 2;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS schema_meta (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS clinics (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name TEXT NOT NULL DEFAULT 'کلینیک دامپزشکی',
  phone TEXT DEFAULT '', address TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT OR IGNORE INTO clinics (id, name) VALUES (1, 'کلینیک دامپزشکی');

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '', is_secret INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT, updated_by INTEGER
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  role TEXT NOT NULL CHECK (role IN ('admin','doctor','customer','receptionist')),
  name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE, phone TEXT DEFAULT '',
  password_hash TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  failed_logins INTEGER NOT NULL DEFAULT 0, locked_until TEXT,
  last_login_at TEXT, last_login_ip TEXT,
  created_by INTEGER, deleted_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);

CREATE TABLE IF NOT EXISTS doctor_profiles (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  specialty TEXT DEFAULT '', bio TEXT DEFAULT '',
  visit_duration_min INTEGER NOT NULL DEFAULT 30 CHECK (visit_duration_min BETWEEN 10 AND 120),
  break_min INTEGER NOT NULL DEFAULT 5 CHECK (break_min BETWEEN 0 AND 60),
  is_available INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS customer_profiles (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  national_code TEXT DEFAULT '', address TEXT DEFAULT '', notes TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS doctor_schedules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doctor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6), -- 0=یکشنبه..6=شنبه (تهران)
  start_time TEXT NOT NULL, end_time TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  CHECK (end_time > start_time),
  UNIQUE(doctor_id, weekday, start_time)
);
CREATE INDEX IF NOT EXISTS idx_schedule_doctor ON doctor_schedules(doctor_id, weekday);

CREATE TABLE IF NOT EXISTS holidays (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL, -- YYYY-MM-DD میلادی (تاریخ تهران)
  title TEXT NOT NULL,
  doctor_id INTEGER REFERENCES users(id) ON DELETE CASCADE, -- NULL = کل کلینیک
  created_by INTEGER, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_holidays_date ON holidays(date, doctor_id);

CREATE TABLE IF NOT EXISTS species (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE,
  is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS breeds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  species_id INTEGER NOT NULL REFERENCES species(id) ON DELETE CASCADE,
  name TEXT NOT NULL, is_active INTEGER NOT NULL DEFAULT 1, UNIQUE(species_id, name)
);

CREATE TABLE IF NOT EXISTS doctor_customers (
  doctor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  customer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assigned_by INTEGER, assigned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (doctor_id, customer_id)
);
CREATE TABLE IF NOT EXISTS doctor_customer_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doctor_id INTEGER NOT NULL, customer_id INTEGER NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('assign','unassign')),
  by_user INTEGER, note TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS animals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL, species_id INTEGER REFERENCES species(id), species_text TEXT DEFAULT '',
  breed_id INTEGER REFERENCES breeds(id), breed_text TEXT DEFAULT '',
  sex TEXT DEFAULT '', birth_date TEXT, weight_kg REAL, color TEXT DEFAULT '',
  microchip TEXT DEFAULT '', allergies TEXT DEFAULT '', notes TEXT DEFAULT '',
  photo_path TEXT, is_visited INTEGER NOT NULL DEFAULT 0, last_visit_at TEXT,
  created_by INTEGER, deleted_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_animals_customer ON animals(customer_id, deleted_at);

CREATE TABLE IF NOT EXISTS insurances (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  animal_id INTEGER NOT NULL REFERENCES animals(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'insurance' CHECK (kind IN ('insurance','passport')),
  provider TEXT DEFAULT '', policy_no TEXT DEFAULT '',
  starts_on TEXT, expires_on TEXT, notes TEXT DEFAULT '',
  created_by INTEGER, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_insurance_animal ON insurances(animal_id);

CREATE TABLE IF NOT EXISTS vaccine_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE,
  default_interval_days INTEGER DEFAULT 365, is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS diagnosis_catalog (
  id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL UNIQUE,
  description TEXT DEFAULT '', created_by INTEGER, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS medical_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  animal_id INTEGER NOT NULL REFERENCES animals(id) ON DELETE CASCADE,
  doctor_id INTEGER NOT NULL REFERENCES users(id),
  catalog_id INTEGER REFERENCES diagnosis_catalog(id),
  title TEXT NOT NULL, symptoms TEXT DEFAULT '', diagnosis TEXT DEFAULT '',
  treatment TEXT DEFAULT '', prescription TEXT DEFAULT '', follow_up TEXT DEFAULT '',
  visit_at TEXT NOT NULL,
  created_by INTEGER, deleted_at TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_medical_animal ON medical_records(animal_id, visit_at);

CREATE TABLE IF NOT EXISTS appointment_series (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  animal_id INTEGER NOT NULL REFERENCES animals(id) ON DELETE CASCADE,
  doctor_id INTEGER NOT NULL REFERENCES users(id),
  customer_id INTEGER NOT NULL REFERENCES users(id),
  vaccine_type_id INTEGER REFERENCES vaccine_types(id),
  interval_type TEXT NOT NULL CHECK (interval_type IN ('monthly','yearly','custom')),
  interval_days INTEGER,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','cancelled')),
  created_by INTEGER, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS appointments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doctor_id INTEGER NOT NULL REFERENCES users(id),
  customer_id INTEGER NOT NULL REFERENCES users(id),
  animal_id INTEGER NOT NULL REFERENCES animals(id),
  booked_by INTEGER NOT NULL REFERENCES users(id),
  series_id INTEGER REFERENCES appointment_series(id),
  vaccine_type_id INTEGER REFERENCES vaccine_types(id),
  reason TEXT DEFAULT '',
  starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, -- UTC ISO
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','done','cancelled','no_show')),
  cancel_reason TEXT DEFAULT '', confirmed_by INTEGER, confirmed_at TEXT, cancelled_by INTEGER, cancelled_at TEXT,
  created_by INTEGER, deleted_at TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS idx_appt_doctor_time ON appointments(doctor_id, starts_at);
CREATE INDEX IF NOT EXISTS idx_appt_customer ON appointments(customer_id, starts_at);
CREATE INDEX IF NOT EXISTS idx_appt_animal ON appointments(animal_id, starts_at);
CREATE INDEX IF NOT EXISTS idx_appt_series ON appointments(series_id, starts_at);

-- قید پایگاه‌داده ضد هم‌پوشانی (بازه خام بدون استراحت؛ استراحت در سرویس رزرو اعمال می‌شود)
CREATE TRIGGER IF NOT EXISTS trg_appt_no_overlap_insert
BEFORE INSERT ON appointments
WHEN NEW.status IN ('pending','confirmed')
  AND EXISTS (SELECT 1 FROM appointments a WHERE a.doctor_id = NEW.doctor_id AND a.deleted_at IS NULL
              AND a.status IN ('pending','confirmed') AND a.starts_at < NEW.ends_at AND a.ends_at > NEW.starts_at)
BEGIN SELECT RAISE(ABORT, 'تداخل نوبت برای پزشک'); END;

CREATE TRIGGER IF NOT EXISTS trg_appt_no_overlap_update
BEFORE UPDATE OF starts_at, ends_at, doctor_id, status ON appointments
WHEN NEW.status IN ('pending','confirmed')
  AND EXISTS (SELECT 1 FROM appointments a WHERE a.doctor_id = NEW.doctor_id AND a.id <> NEW.id AND a.deleted_at IS NULL
              AND a.status IN ('pending','confirmed') AND a.starts_at < NEW.ends_at AND a.ends_at > NEW.starts_at)
BEGIN SELECT RAISE(ABORT, 'تداخل نوبت برای پزشک'); END;

CREATE TABLE IF NOT EXISTS booking_limits (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  daily_limit INTEGER CHECK (daily_limit IS NULL OR daily_limit >= 0),
  weekly_limit INTEGER CHECK (weekly_limit IS NULL OR weekly_limit >= 0)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id INTEGER, actor_role TEXT DEFAULT '', actor_name TEXT DEFAULT '',
  action TEXT NOT NULL, entity_type TEXT DEFAULT '', entity_id INTEGER,
  before_json TEXT, after_json TEXT, ip TEXT DEFAULT '',
  importance TEXT NOT NULL DEFAULT 'low' CHECK (importance IN ('low','medium','high')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_logs(actor_id, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_logs(action, created_at);

CREATE TRIGGER IF NOT EXISTS trg_audit_no_update BEFORE UPDATE ON audit_logs
BEGIN SELECT RAISE(ABORT, 'audit_logs فقط‌افزودنی است'); END;
CREATE TRIGGER IF NOT EXISTS trg_audit_no_delete BEFORE DELETE ON audit_logs
BEGIN SELECT RAISE(ABORT, 'audit_logs فقط‌افزودنی است'); END;

CREATE TABLE IF NOT EXISTS backup_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at TEXT NOT NULL, finished_at TEXT, status TEXT NOT NULL DEFAULT 'running',
  file_name TEXT DEFAULT '', size_bytes INTEGER DEFAULT 0, sent_to TEXT DEFAULT '', message TEXT DEFAULT '',
  created_by INTEGER
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, expires_at TEXT NOT NULL, ip TEXT DEFAULT '', user_agent TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL, body TEXT DEFAULT '', is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, is_read);

-- ================= لایه CRM عمومی (مخاطب، شرکت، سرنخ، معامله، قیف، وظیفه) =================
CREATE TABLE IF NOT EXISTS pipelines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS pipeline_stages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pipeline_id INTEGER NOT NULL REFERENCES pipelines(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  probability INTEGER NOT NULL DEFAULT 50 CHECK (probability BETWEEN 0 AND 100),
  kind TEXT NOT NULL DEFAULT 'open' CHECK (kind IN ('open','won','lost')),
  color TEXT DEFAULT '#0f766e',
  UNIQUE(pipeline_id, name)
);
CREATE INDEX IF NOT EXISTS idx_stage_pipeline ON pipeline_stages(pipeline_id, position);

CREATE TABLE IF NOT EXISTS companies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  domain TEXT DEFAULT '', industry TEXT DEFAULT '', phone TEXT DEFAULT '', address TEXT DEFAULT '',
  owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  notes TEXT DEFAULT '',
  created_by INTEGER, deleted_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_companies_name ON companies(name, deleted_at);

CREATE TABLE IF NOT EXISTS contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT DEFAULT '', phone TEXT DEFAULT '', job_title TEXT DEFAULT '',
  company_id INTEGER REFERENCES companies(id) ON DELETE SET NULL,
  owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  source TEXT NOT NULL DEFAULT 'manual',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('new','active','inactive')),
  score INTEGER NOT NULL DEFAULT 0,
  customer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  notes TEXT DEFAULT '',
  created_by INTEGER, deleted_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_contacts_company ON contacts(company_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_contacts_status ON contacts(status, deleted_at);

CREATE TABLE IF NOT EXISTS leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, email TEXT DEFAULT '', phone TEXT DEFAULT '', company_name TEXT DEFAULT '',
  source TEXT NOT NULL DEFAULT 'manual',
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','qualified','converted','disqualified')),
  score INTEGER NOT NULL DEFAULT 0,
  owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  notes TEXT DEFAULT '',
  converted_contact_id INTEGER, converted_deal_id INTEGER,
  created_by INTEGER, deleted_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_leads_status ON leads(status, deleted_at);

CREATE TABLE IF NOT EXISTS deals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
  company_id INTEGER REFERENCES companies(id) ON DELETE SET NULL,
  lead_id INTEGER REFERENCES leads(id) ON DELETE SET NULL,
  pipeline_id INTEGER NOT NULL REFERENCES pipelines(id),
  stage_id INTEGER NOT NULL REFERENCES pipeline_stages(id),
  amount REAL NOT NULL DEFAULT 0 CHECK (amount >= 0),
  currency TEXT NOT NULL DEFAULT 'IRT',
  expected_close TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','won','lost')),
  probability INTEGER NOT NULL DEFAULT 50 CHECK (probability BETWEEN 0 AND 100),
  owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  source TEXT NOT NULL DEFAULT 'manual',
  loss_reason TEXT DEFAULT '', closed_at TEXT,
  created_by INTEGER, deleted_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_deals_stage ON deals(pipeline_id, stage_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_deals_owner ON deals(owner_id, status);

CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL, notes TEXT DEFAULT '',
  due_at TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','cancelled')),
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high')),
  entity_type TEXT DEFAULT '', entity_id INTEGER,
  assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_by INTEGER, completed_at TEXT, overdue_notified_at TEXT, deleted_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status, due_at);
CREATE INDEX IF NOT EXISTS idx_tasks_assignee ON tasks(assignee_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_entity ON tasks(entity_type, entity_id);

CREATE TABLE IF NOT EXISTS activities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL, entity_id INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'note' CHECK (kind IN ('note','call','email','meeting','system')),
  body TEXT NOT NULL DEFAULT '',
  actor_id INTEGER, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_activities_entity ON activities(entity_type, entity_id, id);

CREATE TABLE IF NOT EXISTS tags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE, color TEXT DEFAULT '#0f766e',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS entity_tags (
  entity_type TEXT NOT NULL, entity_id INTEGER NOT NULL,
  tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (entity_type, entity_id, tag_id)
);

-- ================= موتور اتوماسیون: اکشن‌ها و ورک‌فلوها =================
CREATE TABLE IF NOT EXISTS workflows (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  entity TEXT NOT NULL,   -- اعتبارسنجی موجودیت در لایه برنامه (validateWorkflowInput) انجام می‌شود
  trigger_key TEXT NOT NULL,
  conditions_json TEXT NOT NULL DEFAULT '[]',
  match_mode TEXT NOT NULL DEFAULT 'all' CHECK (match_mode IN ('all','any')),
  actions_json TEXT NOT NULL DEFAULT '[]',
  is_active INTEGER NOT NULL DEFAULT 1,
  template_key TEXT DEFAULT '',
  run_count INTEGER NOT NULL DEFAULT 0,
  last_run_at TEXT,
  created_by INTEGER, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_workflows_trigger ON workflows(entity, trigger_key, is_active);

CREATE TABLE IF NOT EXISTS workflow_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workflow_id INTEGER REFERENCES workflows(id) ON DELETE SET NULL,
  workflow_name TEXT DEFAULT '',
  trigger_key TEXT NOT NULL DEFAULT '',
  entity_type TEXT NOT NULL DEFAULT '', entity_id INTEGER,
  status TEXT NOT NULL DEFAULT 'success' CHECK (status IN ('success','partial','failed','skipped','dry_run')),
  log_json TEXT NOT NULL DEFAULT '[]',
  started_at TEXT, finished_at TEXT, duration_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_runs_workflow ON workflow_runs(workflow_id, id);
CREATE INDEX IF NOT EXISTS idx_runs_entity ON workflow_runs(entity_type, entity_id);

CREATE TABLE IF NOT EXISTS workflow_queue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workflow_id INTEGER, run_id INTEGER,
  entity_type TEXT NOT NULL, entity_id INTEGER,
  actions_json TEXT NOT NULL DEFAULT '[]',
  execute_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','done','failed')),
  last_error TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_queue_due ON workflow_queue(status, execute_at);

-- ================= وضعیت ویزارد نصب چندمرحله‌ای =================
CREATE TABLE IF NOT EXISTS install_sessions (
  id TEXT PRIMARY KEY,
  step INTEGER NOT NULL DEFAULT 1,
  data_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT
);

-- اقدامات و یادداشت‌های CRM روی پرونده مشتری (تماس، پیام، پیگیری، ...) — از main
CREATE TABLE IF NOT EXISTS customer_activities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('call','message','note','followup','meeting')),
  subject TEXT NOT NULL, body TEXT DEFAULT '',
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_activity_customer ON customer_activities(customer_id, id);
`;

// مهاجرت سبک: اگر جدول workflows با CHECK قدیمی (بدون موجودیت‌های کلینیکی) ساخته شده باشد،
// بدون از دست دادن داده بازسازی می‌شود. اعتبارسنجی entity در لایه برنامه است.
function migrateWorkflowsEntityCheck(db) {
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='workflows'").get();
  if (!row || !row.sql || !/CHECK\s*\(\s*entity\s+IN/i.test(row.sql)) return false;
  db.exec('PRAGMA foreign_keys=OFF');
  try {
    db.exec(`CREATE TABLE workflows_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      entity TEXT NOT NULL,
      trigger_key TEXT NOT NULL,
      conditions_json TEXT NOT NULL DEFAULT '[]',
      match_mode TEXT NOT NULL DEFAULT 'all' CHECK (match_mode IN ('all','any')),
      actions_json TEXT NOT NULL DEFAULT '[]',
      is_active INTEGER NOT NULL DEFAULT 1,
      template_key TEXT DEFAULT '',
      run_count INTEGER NOT NULL DEFAULT 0,
      last_run_at TEXT,
      created_by INTEGER, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT
    )`);
    db.exec(`INSERT INTO workflows_new(id,name,description,entity,trigger_key,conditions_json,match_mode,actions_json,is_active,template_key,run_count,last_run_at,created_by,created_at,updated_at)
      SELECT id,name,description,entity,trigger_key,conditions_json,match_mode,actions_json,is_active,template_key,run_count,last_run_at,created_by,created_at,updated_at FROM workflows`);
    db.exec('DROP TABLE workflows');
    db.exec('ALTER TABLE workflows_new RENAME TO workflows');
    db.exec('CREATE INDEX IF NOT EXISTS idx_workflows_trigger ON workflows(entity, trigger_key, is_active)');
    return true;
  } finally {
    db.exec('PRAGMA foreign_keys=ON');
  }
}

export const DEFAULT_SETTINGS = {
  app_name: 'سامانه مدیریت کلینیک دامپزشکی',
  clinic_name: 'کلینیک دامپزشکی مهر',
  clinic_phone: '', clinic_address: '',
  footer_text: '', primary_color: '#0f766e', logo_path: '',
  digits_mode: 'fa', timezone: 'Asia/Tehran',
  default_visit_duration_min: '30', default_break_min: '5',
  daily_booking_limit: '2', weekly_booking_limit: '5',
  unvisited_animals_cap: '3', cancel_deadline_hours: '2',
  clinic_open_time: '08:00', clinic_close_time: '20:00',
  session_lifetime_hours: '12', max_failed_logins: '5', lockout_minutes: '15',
  backup_enabled: '1', backup_time: '02:00', backup_retention: '14', backup_encrypt: '0',
  messenger_type: 'telegram', messenger_token_enc: '', messenger_chat_id: '',
  business_type: 'clinic',
  crm_currency: 'IRT', crm_currency_label: 'تومان',
  crm_default_pipeline: '', crm_workflows_enabled: '1', crm_auto_contact: '1',
  install_completed_at: '', insurance_remind_days: '30',
  installed: '0',
};


export function openDb(dbPath) {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA synchronous=NORMAL;');
  db.exec(SCHEMA);
  try { migrateWorkflowsEntityCheck(db); } catch (e) { console.error('workflow schema migration failed', e.message); }
  db.prepare("INSERT INTO schema_meta(key,value) VALUES('version',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(String(SCHEMA_VERSION));
  const ins = db.prepare('INSERT OR IGNORE INTO settings(key,value,is_secret) VALUES(?,?,?)');
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) ins.run(k, v, k === 'messenger_token_enc' ? 1 : 0);
  return db;
}

export function getSettings(db) {
  const rows = db.prepare('SELECT key,value,is_secret FROM settings').all();
  const out = {};
  for (const r of rows) out[r.key] = r.value;
  return out;
}
export function setSetting(db, key, value, byUser, isSecret) {
  db.prepare(`INSERT INTO settings(key,value,is_secret,updated_at,updated_by) VALUES(?,?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, is_secret=excluded.is_secret, updated_at=excluded.updated_at, updated_by=excluded.updated_by`)
    .run(key, String(value ?? ''), isSecret ? 1 : 0, new Date().toISOString(), byUser ?? null);
}
export function isInstalled(db) {
  const s = getSettings(db);
  const lock = dbPathLock(db);
  return s.installed === '1' || (lock && fs.existsSync(lock));
}
let _dbPath = null;
export function setDbPathForLock(p) { _dbPath = p; }
function dbPathLock() { return _dbPath && _dbPath !== ':memory:' ? path.join(path.dirname(path.resolve(_dbPath)), 'installed.lock') : null; }
export function writeInstallLock(db) {
  const lock = dbPathLock();
  if (lock) { fs.mkdirSync(path.dirname(lock), { recursive: true }); fs.writeFileSync(lock, new Date().toISOString()); }
}
