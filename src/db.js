// لایه پایگاه‌داده (SQLite داخلی Node). روی cPanel/MySQL: همین طرح با migration معادل
// در docs/02-database.md مستند شده؛ موتور فعلی SQLite با قیود FK، ایندکس و تریگر ضد هم‌پوشانی است.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_WORKFLOWS } from './workflows.js';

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

-- اکشن‌ها و ورک‌فلوهای CRM (اتوماسیون): رویداد + شرط‌ها + اکشن‌ها
CREATE TABLE IF NOT EXISTS workflows (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  trigger_event TEXT NOT NULL,
  conditions_json TEXT NOT NULL DEFAULT '[]',
  actions_json TEXT NOT NULL DEFAULT '[]',
  is_active INTEGER NOT NULL DEFAULT 1,
  runs_count INTEGER NOT NULL DEFAULT 0,
  last_run_at TEXT,
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_workflows_trigger ON workflows(trigger_event, is_active);

CREATE TABLE IF NOT EXISTS workflow_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workflow_id INTEGER NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  trigger_event TEXT NOT NULL,
  entity_type TEXT DEFAULT '',
  entity_id INTEGER,
  status TEXT NOT NULL DEFAULT 'success' CHECK (status IN ('success','skipped','error')),
  message TEXT DEFAULT '',
  context_json TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_wfr_workflow ON workflow_runs(workflow_id, id);
CREATE INDEX IF NOT EXISTS idx_wfr_entity ON workflow_runs(trigger_event, entity_id, created_at);

-- اقدامات و یادداشت‌های CRM روی پرونده مشتری (تماس، پیام، پیگیری، ...)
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
  workflow_enabled: '1', insurance_remind_days: '30',
  installed: '0',
};

// ورک‌فلوهای پیش‌فرض اتوماسیون؛ فقط اگر جدول خالی باشد (یک‌بار پس از اولین باز کردن پایگاه‌داده)
function seedWorkflows(db) {
  try {
    if (db.prepare('SELECT COUNT(*) c FROM workflows').get().c > 0) return;
    const ins = db.prepare('INSERT INTO workflows(title,trigger_event,conditions_json,actions_json,is_active,created_by) VALUES(?,?,?,?,1,NULL)');
    for (const w of DEFAULT_WORKFLOWS)
      ins.run(w.title, w.trigger_event, JSON.stringify(w.conditions || []), JSON.stringify(w.actions || []));
  } catch (e) { console.error('seedWorkflows failed:', e.message); }
}

export function openDb(dbPath) {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA synchronous=NORMAL;');
  db.exec(SCHEMA);
  db.prepare("INSERT OR IGNORE INTO schema_meta(key,value) VALUES('version',?)").run(String(SCHEMA_VERSION));
  const ins = db.prepare('INSERT OR IGNORE INTO settings(key,value,is_secret) VALUES(?,?,?)');
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) ins.run(k, v, k === 'messenger_token_enc' ? 1 : 0);
  seedWorkflows(db);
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
