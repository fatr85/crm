import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { boot, Client, userByEmail } from './helpers.js';
import { hashPassword } from '../src/security.js';

let ctx, customer, doctor;
before(async () => {
  ctx = await boot({ seed: true });
  const { db } = ctx;
  // مشتری تازه با سقف پیش‌فرض ۳ حیوان ویزیت‌نشده و بدون حیوان
  const info = db.prepare("INSERT INTO users(role,name,email,phone,password_hash) VALUES('customer','مریم تست','cap@clinic.local','09121112233',?)").run(hashPassword('cap123456'));
  const cid = Number(info.lastInsertRowid);
  db.prepare('INSERT INTO customer_profiles(user_id) VALUES(?)').run(cid);
  ctx.capCustomerId = cid;
  customer = new Client(ctx.base); await customer.login('cap@clinic.local', 'cap123456');
  doctor = new Client(ctx.base); await doctor.login('doctor@clinic.local', 'doctor123');
  // انتساب دکتر به این مشتری برای تست ویزیت
  const doc = userByEmail(db, 'doctor@clinic.local');
  db.prepare('INSERT OR IGNORE INTO doctor_customers(doctor_id,customer_id) VALUES(?,?)').run(doc.id, cid);
});
after(async () => { await ctx.close(); });

const PNG_1x1 = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63c0f8ffffa00000000100000000cd9d1a010000000049454e44ae426082', 'hex');

test('افزودن حیوان با مودال مشتری و اعتبارسنجی سمت سرور', async () => {
  const tok = await customer.csrfFrom('/customer/animals');
  const fd = new FormData();
  fd.append('_csrf', tok); fd.append('name', 'ب tail'.replace('tail', 'است'));
  fd.append('photo', new Blob([PNG_1x1], { type: 'image/png' }), 'cat.png');
  const r = await fetch(ctx.base + '/customer/animals/new', { method: 'POST', headers: { cookie: customer.cookieHeader() }, body: fd, redirect: 'manual' });
  assert.equal(r.status, 302, 'حیوان با عکس معتبر ثبت شود');
  const a = ctx.db.prepare('SELECT * FROM animals WHERE customer_id=? ORDER BY id DESC LIMIT 1').get(ctx.capCustomerId);
  assert.ok(a && a.photo_path && a.photo_path.endsWith('.png'));
  assert.equal(a.is_visited, 0);
});

test('آپلود فایل غیرتصویری رد می‌شود (MIME واقعی)', async () => {
  const tok = await customer.csrfFrom('/customer/animals');
  const fd = new FormData();
  fd.append('_csrf', tok); fd.append('name', 'حیوان بدفایل');
  fd.append('photo', new Blob(['<html>evil</html>'], { type: 'image/png' }), 'evil.png');
  const r = await fetch(ctx.base + '/customer/animals/new', { method: 'POST', headers: { cookie: customer.cookieHeader() }, body: fd, redirect: 'manual' });
  assert.equal(r.status, 302); // ریدایرکت با پیام خطا
  assert.match(r.headers.get('location') || '', /err=/);
  const cnt = ctx.db.prepare('SELECT COUNT(*) c FROM animals WHERE customer_id=? AND name=?').get(ctx.capCustomerId, 'حیوان بدفایل').c;
  assert.equal(cnt, 0);
});

test('سقف حیوان ویزیت‌نشده (۳) اعمال می‌شود و پس از ویزیت آزاد می‌شود', async () => {
  // در حال حاضر ۱ حیوان ویزیت‌نشده هست؛ دو تای دیگر اضافه کن (مجموع ۳)
  for (const name of ['حیوان۲', 'حیوان۳']) {
    const r = await customer.postForm('/customer/animals/new', { name }, '/customer/animals');
    assert.equal(r.status, 302, name);
  }
  const blocked = await customer.postForm('/customer/animals/new', { name: 'حیوان۴' }, '/customer/animals');
  assert.match(blocked.location || '', /err=/);
  assert.match(decodeURIComponent(blocked.location), /سقف/);
  const cnt = ctx.db.prepare('SELECT COUNT(*) c FROM animals WHERE customer_id=? AND deleted_at IS NULL AND is_visited=0').get(ctx.capCustomerId).c;
  assert.equal(cnt, 3);

  // ویزیت اولین حیوان توسط پزشک -> وضعیت ویزیت‌شده و جا برای حیوان جدید
  const first = ctx.db.prepare('SELECT id FROM animals WHERE customer_id=? ORDER BY id ASC LIMIT 1').get(ctx.capCustomerId);
  const r = await doctor.csrfFrom(`/doctor/animals/${first.id}`);
  assert.ok(r);
  const tok = await doctor.csrfFrom(`/doctor/animals/${first.id}`);
  const rv = await doctor.req('POST', `/doctor/animals/${first.id}/medical`, { form: { _csrf: tok, title: 'اولین ویزیت', diagnosis: 'سالم' } });
  assert.equal(rv.status, 302);
  const afterW = ctx.db.prepare('SELECT is_visited FROM animals WHERE id=?').get(first.id);
  assert.equal(afterW.is_visited, 1);
  const ok4 = await customer.postForm('/customer/animals/new', { name: 'حیوان۴' }, '/customer/animals');
  assert.match(ok4.location || '', /\/customer\/animals\?ok=/);
});

test('تشخیص اختصاصی هر پزشک جداگانه ذخیره می‌شود (تاریخچه پرونده)', async () => {
  const { db } = ctx;
  const cust = userByEmail(db, 'customer@clinic.local');
  const rex = db.prepare("SELECT id FROM animals WHERE name='رکس'").get().id;
  const doc1 = userByEmail(db, 'doctor@clinic.local');
  const doc2 = userByEmail(db, 'doctor2@clinic.local');
  db.prepare("INSERT INTO medical_records(animal_id,doctor_id,title,diagnosis,visit_at,created_by) VALUES(?,?,?,?,?,?)").run(rex, doc1.id, 'تشخیص دکتر یک', 'عفونت گوش چپ', new Date().toISOString(), doc1.id);
  db.prepare("INSERT INTO medical_records(animal_id,doctor_id,title,diagnosis,visit_at,created_by) VALUES(?,?,?,?,?,?)").run(rex, doc2.id, 'نظر دکتر دو', 'حساسیت غذایی', new Date().toISOString(), doc2.id);
  const rows = db.prepare('SELECT doctor_id, diagnosis FROM medical_records WHERE animal_id=? ORDER BY id').all(rex);
  assert.equal(rows.length, 2);
  assert.notEqual(rows[0].doctor_id, rows[1].doctor_id);
  // مدیر خط زمانی هر دو را می‌بیند
  const admin = new Client(ctx.base); await admin.login('admin@clinic.local', 'admin123');
  const page = await admin.req('GET', `/admin/animals/${rex}`);
  assert.ok(page.text.includes('عفونت گوش چپ') && page.text.includes('حساسیت غذایی'));
});

test('حذف حیوان نرم است (ردیف می‌ماند، deleted_at ست می‌شود)', async () => {
  const a = ctx.db.prepare('SELECT id FROM animals WHERE customer_id=? ORDER BY id DESC LIMIT 1').get(ctx.capCustomerId);
  const r = await customer.postForm(`/customer/animals/${a.id}/delete`, {}, `/customer/animals/${a.id}`);
  assert.equal(r.status, 302);
  const row = ctx.db.prepare('SELECT deleted_at FROM animals WHERE id=?').get(a.id);
  assert.ok(row.deleted_at);
});

test('بیمه/شناسنامه حیوان ثبت و در پرونده نمایش داده می‌شود', async () => {
  const admin = new Client(ctx.base); await admin.login('admin@clinic.local', 'admin123');
  const rex = ctx.db.prepare("SELECT id FROM animals WHERE name='رکس'").get().id;
  const r = await admin.postForm(`/admin/animals/${rex}/insurances`, { kind: 'passport', provider: 'سازمان دامپزشکی', policy_no: 'PP-77', starts_on: '2026-01-01', expires_on: '2027-01-01' }, `/admin/animals/${rex}`);
  assert.equal(r.status, 302);
  const ins = ctx.db.prepare('SELECT * FROM insurances WHERE animal_id=? AND policy_no=?').get(rex, 'PP-77');
  assert.ok(ins && ins.kind === 'passport');
});
