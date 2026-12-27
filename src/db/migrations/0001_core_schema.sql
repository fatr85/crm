-- 0001: core schema (identity, RBAC, clinic settings, customers, animals,
-- doctors, appointments, audit). Times are stored as INTEGER UTC epoch ms.
-- Clinic/pet-shop data boundary: every customer carries segment in {clinic, petshop}.

CREATE TABLE clinics (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Tehran',
  created_at INTEGER NOT NULL
);

CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  full_name TEXT NOT NULL,
  phone TEXT,
  password_hash TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER,
  must_change_password INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0,1)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);

CREATE TABLE roles (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name_fa TEXT NOT NULL
);

CREATE TABLE permissions (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL
);

CREATE TABLE role_permission (
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id INTEGER NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE user_role (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
  PRIMARY KEY (user_id, role_id)
);

CREATE TABLE sessions (
  id_hash TEXT PRIMARY KEY,           -- SHA-256 of the session token; raw token never stored
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  ip TEXT,
  user_agent TEXT
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE login_attempts (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL,
  ip TEXT,
  success INTEGER NOT NULL CHECK (success IN (0,1)),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_login_attempts_email_time ON login_attempts(email, created_at);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE doctors (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT,
  specialty TEXT,
  visit_minutes INTEGER NOT NULL DEFAULT 30 CHECK (visit_minutes BETWEEN 5 AND 240),
  rest_minutes INTEGER NOT NULL DEFAULT 5 CHECK (rest_minutes BETWEEN 0 AND 60),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE customers (
  id INTEGER PRIMARY KEY,
  segment TEXT NOT NULL CHECK (segment IN ('clinic','petshop')),
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  address TEXT,
  user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE SET NULL, -- portal login, if any
  responsible_doctor_id INTEGER REFERENCES doctors(id) ON DELETE SET NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX idx_customers_phone ON customers(phone);
CREATE INDEX idx_customers_responsible ON customers(responsible_doctor_id);

CREATE TABLE customer_history (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  field TEXT NOT NULL,
  old_value TEXT,
  new_value TEXT,
  changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  changed_at INTEGER NOT NULL
);
CREATE INDEX idx_customer_history_customer ON customer_history(customer_id, changed_at);

CREATE TABLE animal_species (
  id INTEGER PRIMARY KEY,
  name_fa TEXT NOT NULL UNIQUE
);

CREATE TABLE animal_breeds (
  id INTEGER PRIMARY KEY,
  species_id INTEGER NOT NULL REFERENCES animal_species(id) ON DELETE RESTRICT,
  name_fa TEXT NOT NULL,
  UNIQUE (species_id, name_fa)
);

CREATE TABLE animals (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  species_id INTEGER NOT NULL REFERENCES animal_species(id) ON DELETE RESTRICT,
  breed_id INTEGER REFERENCES animal_breeds(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  birth_date TEXT,                     -- ISO Gregorian YYYY-MM-DD (display converts to Jalali)
  sex TEXT CHECK (sex IN ('male','female','unknown')),
  allergies TEXT,
  notes TEXT,
  is_visited INTEGER NOT NULL DEFAULT 0 CHECK (is_visited IN (0,1)),
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX idx_animals_customer ON animals(customer_id);

CREATE TABLE appointments (
  id INTEGER PRIMARY KEY,
  doctor_id INTEGER NOT NULL REFERENCES doctors(id) ON DELETE RESTRICT,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  animal_id INTEGER NOT NULL REFERENCES animals(id) ON DELETE RESTRICT,
  starts_at INTEGER NOT NULL,          -- UTC epoch ms
  ends_at INTEGER NOT NULL,            -- visit end
  blocked_until INTEGER NOT NULL,      -- visit end + doctor rest; used for overlap checks
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','confirmed','done','cancelled','no_show')),
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_by_role TEXT NOT NULL CHECK (created_by_role IN ('admin','doctor','customer','system')),
  cancelled_at INTEGER,
  cancel_reason TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (ends_at > starts_at),
  CHECK (blocked_until >= ends_at)
);
CREATE INDEX idx_appt_doctor_start ON appointments(doctor_id, starts_at);
CREATE INDEX idx_appt_customer ON appointments(customer_id, starts_at);
CREATE INDEX idx_appt_animal ON appointments(animal_id);

-- No double booking, enforced by the database (not only by UI/service).
-- An active booking (not cancelled/no_show) blocks [starts_at, blocked_until).
-- Two active intervals of the same doctor may not overlap.
CREATE TRIGGER trg_appt_no_overlap_insert
BEFORE INSERT ON appointments
WHEN NEW.status NOT IN ('cancelled','no_show')
BEGIN
  SELECT RAISE(ABORT, 'APPT_OVERLAP')
  WHERE EXISTS (
    SELECT 1 FROM appointments o
    WHERE o.doctor_id = NEW.doctor_id
      AND o.status NOT IN ('cancelled','no_show')
      AND o.starts_at < NEW.blocked_until
      AND o.blocked_until > NEW.starts_at
  );
END;

CREATE TRIGGER trg_appt_no_overlap_update
BEFORE UPDATE OF doctor_id, starts_at, ends_at, blocked_until, status ON appointments
WHEN NEW.status NOT IN ('cancelled','no_show')
BEGIN
  SELECT RAISE(ABORT, 'APPT_OVERLAP')
  WHERE EXISTS (
    SELECT 1 FROM appointments o
    WHERE o.doctor_id = NEW.doctor_id
      AND o.id <> NEW.id
      AND o.status NOT IN ('cancelled','no_show')
      AND o.starts_at < NEW.blocked_until
      AND o.blocked_until > NEW.starts_at
  );
END;

CREATE TABLE audit_logs (
  id INTEGER PRIMARY KEY,
  occurred_at INTEGER NOT NULL,
  actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  actor_role TEXT,
  action TEXT NOT NULL,
  entity TEXT,
  entity_id INTEGER,
  ip TEXT,
  summary TEXT,
  meta_json TEXT
);
CREATE INDEX idx_audit_time ON audit_logs(occurred_at);
CREATE INDEX idx_audit_actor ON audit_logs(actor_user_id, occurred_at);
CREATE INDEX idx_audit_entity ON audit_logs(entity, entity_id);

-- Append-only audit trail: no UPDATE or DELETE through any path.
CREATE TRIGGER trg_audit_no_update BEFORE UPDATE ON audit_logs
BEGIN SELECT RAISE(ABORT, 'AUDIT_APPEND_ONLY'); END;
CREATE TRIGGER trg_audit_no_delete BEFORE DELETE ON audit_logs
BEGIN SELECT RAISE(ABORT, 'AUDIT_APPEND_ONLY'); END;

-- Reference data: roles and permissions (RBAC matrix, see docs/rbac-matrix.md).
INSERT INTO roles (code, name_fa) VALUES
  ('admin', 'مدیر کلینیک'),
  ('doctor', 'پزشک'),
  ('customer', 'مشتری');

INSERT INTO permissions (code, description) VALUES
  ('customers.manage', 'مدیریت مشتریان (ایجاد/ویرایش/حذف نرم)'),
  ('animals.manage', 'مدیریت حیوانات و بیمه/مدارک'),
  ('animals.view_own', 'مشاهده حیوانات خود (مشتری)'),
  ('medical.write_own', 'ثبت تشخیص برای بیماران مجاز پزشک'),
  ('medical.read_assigned', 'مشاهده پرونده بیماران مرتبط پزشک'),
  ('appointments.manage_all', 'مدیریت همه نوبت‌ها و تقویم تجمیعی'),
  ('appointments.manage_own', 'مدیریت نوبت‌های مرتبط پزشک'),
  ('appointments.book_self', 'رزرو نوبت برای حیوانات خود'),
  ('schedule.manage_all', 'مدیریت شیفت و تعطیلات همه پزشکان'),
  ('schedule.manage_own', 'مدیریت برنامه کاری شخصی پزشک'),
  ('users.manage', 'مدیریت کاربران و نقش‌ها'),
  ('settings.manage', 'تنظیمات کلینیک، قوانین و سفیدبرچسب'),
  ('reports.view', 'مشاهده گزارش‌ها'),
  ('audit.view', 'مشاهده لاگ و ممیزی'),
  ('backup.manage', 'بکاپ و بازیابی'),
  ('profile.view_own', 'مشاهده داشبورد و پروفایل خود');

-- admin: everything except personal-only permissions.
INSERT INTO role_permission (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.code = 'admin' AND p.code NOT IN ('animals.view_own','medical.write_own','medical.read_assigned','appointments.manage_own','appointments.book_self','schedule.manage_own');

INSERT INTO role_permission (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.code = 'doctor' AND p.code IN ('medical.write_own','medical.read_assigned','appointments.manage_own','schedule.manage_own','profile.view_own');

INSERT INTO role_permission (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.code = 'customer' AND p.code IN ('animals.view_own','appointments.book_self','profile.view_own');

INSERT INTO settings (key, value, updated_at) VALUES
  ('clinic.name', 'کلینیک دامپزشکی', 0),
  ('clinic.timezone', 'Asia/Tehran', 0),
  ('booking.visit_minutes_default', '30', 0),
  ('booking.rest_minutes_default', '5', 0),
  ('booking.max_unvisited_animals', '3', 0),
  ('booking.max_per_day', '2', 0),
  ('booking.max_per_week', '5', 0),
  ('booking.cancel_deadline_hours', '2', 0),
  ('security.max_failed_logins', '5', 0),
  ('security.lockout_minutes', '15', 0),
  ('retention.audit_days', '1095', 0);
