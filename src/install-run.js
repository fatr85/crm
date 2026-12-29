// اجرای نصب نهایی ویزارد: ساخت مدیر، تنظیمات، قیف فروش، قالب‌های ورک‌فلو و داده اولیه.
import { setSetting, writeInstallLock } from './db.js';
import { hashPassword } from './security.js';
import { nowIso } from './util.js';
import { seedDemo, createDemoUsers } from './seed.js';
import * as C from './crm.js';
import * as A from './automation.js';

export function completeInstall(db, data = {}) {
  const b = data.business || {}, a = data.admin || {}, c = data.crm || {}, d = data.data || {};
  const email = String(a.admin_email || '').trim().toLowerCase();
  const password = String(a.admin_password || '');
  if (!email || password.length < 8) throw new Error('اطلاعات مدیر کامل نیست.');

  let admin = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  if (!admin) {
    const info = db.prepare("INSERT INTO users(role,name,email,password_hash,is_active) VALUES('admin',?,?,?,1)")
      .run(String(a.admin_name || 'مدیر سامانه').slice(0, 100), email, hashPassword(password));
    admin = db.prepare('SELECT * FROM users WHERE id=?').get(Number(info.lastInsertRowid));
  } else {
    db.prepare("UPDATE users SET role='admin', name=?, password_hash=?, is_active=1, deleted_at=NULL WHERE id=?")
      .run(String(a.admin_name || admin.name).slice(0, 100), hashPassword(password), admin.id);
    admin = db.prepare('SELECT * FROM users WHERE id=?').get(admin.id);
  }

  const clinicName = String(b.clinic_name || 'کسب‌وکار من').slice(0, 120);
  const currency = C.CURRENCIES[b.crm_currency] ? b.crm_currency : 'IRT';
  const settingsMap = {
    clinic_name: clinicName,
    app_name: String(b.app_name || 'سامانه مدیریت ارتباط با مشتری').slice(0, 120),
    clinic_phone: String(b.clinic_phone || '').slice(0, 30),
    clinic_address: String(b.clinic_address || '').slice(0, 300),
    business_type: String(b.business_type || 'clinic'),
    crm_currency: currency,
    crm_currency_label: C.CURRENCIES[currency].label,
    digits_mode: b.digits_mode === 'en' ? 'en' : 'fa',
    primary_color: /^#[0-9a-fA-F]{6}$/.test(String(b.primary_color || '')) ? b.primary_color : '#0f766e',
  };
  for (const [k, v] of Object.entries(settingsMap)) setSetting(db, k, v, admin.id);
  db.prepare('UPDATE clinics SET name=?, phone=?, address=? WHERE id=1')
    .run(clinicName, settingsMap.clinic_phone, settingsMap.clinic_address);

  const pipelineId = C.ensurePipeline(db, {
    name: String(c.pipeline_name || 'قیف فروش اصلی').slice(0, 80),
    stages: c.with_default_stages === 0 ? [] : C.DEFAULT_STAGES,
  });
  setSetting(db, 'crm_default_pipeline', String(pipelineId), admin.id);

  let workflows = 0;
  for (const key of [].concat(c.workflows || [])) {
    const tpl = A.TEMPLATES.find(t => t.key === key);
    if (!tpl) continue;
    if (db.prepare('SELECT id FROM workflows WHERE template_key=?').get(key)) continue;
    A.createWorkflow(db, A.templateToWorkflow(tpl), admin.id);
    workflows++;
  }

  let seedLabel = 'بدون داده نمونه';
  if (d.seed_mode === 'full') {
    seedDemo(db, { clinicName, adminEmail: email, adminName: a.admin_name, adminPassword: password });
    C.crmDemoData(db, { ownerId: admin.id });
    seedLabel = 'داده کامل کلینیک + CRM';
  } else if (d.seed_mode === 'crm') {
    C.crmDemoData(db, { ownerId: admin.id });
    seedLabel = 'داده نمونه CRM';
  }
  if (d.install_demo_users && d.seed_mode !== 'full') {
    createDemoUsers(db);
  }

  setSetting(db, 'installed', '1', admin.id);
  setSetting(db, 'install_completed_at', nowIso(), admin.id);
  writeInstallLock(db);

  return {
    adminId: admin.id, adminEmail: email, clinicName, pipelineId, workflows, seed: seedLabel,
  };
}
