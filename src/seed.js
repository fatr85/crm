import { hashPassword } from './security.js';
import { setSetting } from './db.js';
import { writeInstallLock } from './db.js';
import { fromTehranDateTime, tehranDateStr, addDays } from './time.js';

export const DEMO_USERS = [
  { role: 'admin', name: 'مدیر کلینیک', email: 'admin@clinic.local', password: 'admin123' },
  { role: 'doctor', name: 'دکتر نیلوفر محمدی', email: 'doctor@clinic.local', password: 'doctor123', specialty: 'دامپزشکی عمومی' },
  { role: 'doctor', name: 'دکتر آرش کاظمی', email: 'doctor2@clinic.local', password: 'doctor123', specialty: 'جراحی حیوانات کوچک' },
  { role: 'customer', name: 'سارا رضایی', email: 'customer@clinic.local', password: 'customer123', phone: '09123456789' },
  { role: 'receptionist', name: 'نگار پذیرش', email: 'reception@clinic.local', password: 'reception123' },
];

export function createDemoUsers(db) {
  const ids = {};
  for (const u of DEMO_USERS) {
    const ex = db.prepare('SELECT id FROM users WHERE email=?').get(u.email);
    if (ex) { ids[u.email] = ex.id; continue; }
    const info = db.prepare('INSERT INTO users(role,name,email,phone,password_hash) VALUES(?,?,?,?,?)')
      .run(u.role, u.name, u.email, u.phone || '', hashPassword(u.password));
    const id = Number(info.lastInsertRowid);
    if (u.role === 'doctor') db.prepare('INSERT OR IGNORE INTO doctor_profiles(user_id,specialty) VALUES(?,?)').run(id, u.specialty || '');
    if (u.role === 'customer') db.prepare('INSERT OR IGNORE INTO customer_profiles(user_id) VALUES(?)').run(id);
    ids[u.email] = id;
  }
  return ids;
}

export function seedDemo(db, { clinicName, adminEmail, adminName, adminPassword } = {}) {
  const mkUser = (u) => {
    const ex = db.prepare('SELECT id FROM users WHERE email=?').get(u.email);
    if (ex) return ex.id;
    const info = db.prepare('INSERT INTO users(role,name,email,phone,password_hash) VALUES(?,?,?,?,?)')
      .run(u.role, u.name, u.email, u.phone || '', hashPassword(u.password));
    const id = Number(info.lastInsertRowid);
    if (u.role === 'doctor') db.prepare('INSERT OR IGNORE INTO doctor_profiles(user_id,specialty) VALUES(?,?)').run(id, u.specialty || '');
    if (u.role === 'customer') db.prepare('INSERT OR IGNORE INTO customer_profiles(user_id) VALUES(?)').run(id);
    return id;
  };
  const ids = {};
  for (const u of DEMO_USERS) ids[u.email] = mkUser(u);

  // مدیر سفارشی نصب‌کننده (در صورت ارائه)
  if (adminEmail && adminPassword) {
    const ex = db.prepare('SELECT id FROM users WHERE email=?').get(adminEmail);
    if (!ex) {
      const info = db.prepare("INSERT INTO users(role,name,email,password_hash) VALUES('admin',?,?,?)")
        .run(adminName || 'مدیر کلینیک', adminEmail, hashPassword(adminPassword));
      ids[adminEmail] = Number(info.lastInsertRowid);
    }
  }
  if (clinicName) {
    db.prepare('UPDATE clinics SET name=? WHERE id=1').run(clinicName);
    setSetting(db, 'clinic_name', clinicName, ids['admin@clinic.local'] || null);
  }

  const speciesSeed = ['سگ', 'گربه', 'پرنده', 'خرگوش', 'همستر', 'اسب'];
  const breedSeed = { 'سگ': ['لابردار', 'ژرمن شپرد', 'پودل', 'دوبرمن'], 'گربه': ['پرشین', 'اسکاتیش فالد', 'سیامی', 'بریتیش شورت‌هیر'], 'پرنده': ['عروس هلندی', 'قناری', 'مرغ عشق'] };
  for (const s of speciesSeed) {
    db.prepare('INSERT OR IGNORE INTO species(name) VALUES(?)').run(s);
    const sp = db.prepare('SELECT id FROM species WHERE name=?').get(s).id;
    for (const b of breedSeed[s] || []) db.prepare('INSERT OR IGNORE INTO breeds(species_id,name) VALUES(?,?)').run(sp, b);
  }
  for (const v of ['واکسن هاری', 'واکسن سه‌گانه سگ', 'واکسن سه‌گانه گربه', 'انگل‌زدایی', 'چپ‌چپ'])
    db.prepare('INSERT OR IGNORE INTO vaccine_types(name) VALUES(?)').run(v);
  for (const d of ['عفونت گوش', 'اسهال و استفراغ', 'زخم جلدی', 'عقیم‌سازی', 'چشم قرمز'])
    db.prepare('INSERT OR IGNORE INTO diagnosis_catalog(title) VALUES(?)').run(d);

  const doctorId = ids['doctor@clinic.local'];
  const doctor2Id = ids['doctor2@clinic.local'];
  const customerId = ids['customer@clinic.local'];
  // شیفت: شنبه تا چهارشنبه ۸ تا ۱۶ (شنبه=6, یکشنبه=0 ... چهارشنبه=3)
  const days = [6, 0, 1, 2, 3];
  for (const d of days) {
    db.prepare("INSERT OR IGNORE INTO doctor_schedules(doctor_id,weekday,start_time,end_time) VALUES(?,?, '08:00','16:00')").run(doctorId, d);
    db.prepare("INSERT OR IGNORE INTO doctor_schedules(doctor_id,weekday,start_time,end_time) VALUES(?,?, '16:00','20:00')").run(doctor2Id, d === 6 ? 0 : d);
  }
  db.prepare('INSERT OR IGNORE INTO doctor_customers(doctor_id,customer_id,assigned_by) VALUES(?,?,?)').run(doctorId, customerId, ids['admin@clinic.local']);
  db.prepare("INSERT INTO doctor_customer_history(doctor_id,customer_id,action,by_user,note) VALUES(?,?,?,?,?)")
    .run(doctorId, customerId, 'assign', ids['admin@clinic.local'], 'انتساب اولیه در داده نمونه');

  const dog = db.prepare('SELECT id FROM species WHERE name=?').get('سگ').id;
  const cat = db.prepare('SELECT id FROM species WHERE name=?').get('گربه').id;
  const lab = db.prepare('SELECT id FROM breeds WHERE name=?').get('لابردار').id;
  const mkAnimal = (name, sp, br, visited, notes = '') => {
    const ex = db.prepare('SELECT id FROM animals WHERE customer_id=? AND name=? AND deleted_at IS NULL').get(customerId, name);
    if (ex) return ex.id;
    const info = db.prepare(`INSERT INTO animals(customer_id,name,species_id,breed_id,sex,birth_date,weight_kg,allergies,notes,is_visited,last_visit_at,created_by)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(customerId, name, sp, br, name === 'میشا' ? 'female' : 'male', '2022-05-10', 12.5, '', notes, visited ? 1 : 0, visited ? new Date(Date.now() - 86400000 * 20).toISOString() : null, customerId);
    return Number(info.lastInsertRowid);
  };
  const a1 = mkAnimal('رکس', dog, lab, true, 'حیوان نمونه ویزیت‌شده');
  mkAnimal('میشا', cat, null, false, 'حیوان نمونه ویزیت‌نشده');
  db.prepare("INSERT OR IGNORE INTO insurances(animal_id,kind,provider,policy_no,starts_on,expires_on) VALUES(?,?,?,?,?,?)")
    .run(a1, 'insurance', 'بیمه نمونه', 'INS-1001', '2026-01-01', '2027-01-01');

  // چند نوبت نمونه برای داشبوردها (دیروز انجام‌شده، فردا در انتظار، پس‌فردا تأییدشده)
  const today = tehranDateStr(new Date());
  const a2 = db.prepare('SELECT id FROM animals WHERE customer_id=? ORDER BY id ASC LIMIT 1').get(customerId).id;
  const sample = [
    { days: -1, time: '10:00', status: 'done', animal: a1, reason: 'چکاپ دوره‌ای' },
    { days: 1, time: '09:00', status: 'pending', animal: a2, reason: 'واکسن هاری' },
    { days: 2, time: '11:30', status: 'confirmed', animal: a1, reason: 'کنترل پوست' },
  ];
  for (const sm of sample) {
    const starts = fromTehranDateTime(addDays(today, sm.days), sm.time);
    const ends = new Date(starts.getTime() + 30 * 60000);
    const exists = db.prepare('SELECT 1 FROM appointments WHERE animal_id=? AND starts_at=?').get(sm.animal, starts.toISOString());
    if (!exists) {
      try {
        db.prepare(`INSERT INTO appointments(doctor_id,customer_id,animal_id,booked_by,reason,starts_at,ends_at,status,created_by,confirmed_by,confirmed_at)
          VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(doctorId, customerId, sm.animal, customerId, sm.reason, starts.toISOString(), ends.toISOString(), sm.status, customerId,
          sm.status === 'confirmed' ? doctorId : null, sm.status === 'confirmed' ? new Date().toISOString() : null);
      } catch { /* تداخل نمونه نادیده گرفته می‌شود */ }
    }
  }

  setSetting(db, 'installed', '1', ids['admin@clinic.local'] || null);
  writeInstallLock(db);
  return ids;
}
