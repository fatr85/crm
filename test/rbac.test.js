import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { boot, Client, userByEmail } from './helpers.js';
import { hashPassword } from '../src/security.js';

let ctx, admin, doctor, doctor2, customer, customer2, reception;
before(async () => {
  ctx = await boot({ seed: true });
  const { db } = ctx;
  // مشتری دوم و حیوان او (خارج از دامنه مشتری اول و دکتر اول)
  const info = db.prepare("INSERT INTO users(role,name,email,phone,password_hash) VALUES('customer','علی کریمی','other@clinic.local','09120000000',?)").run(hashPassword('other12345'));
  const otherId = Number(info.lastInsertRowid);
  db.prepare('INSERT INTO customer_profiles(user_id) VALUES(?)').run(otherId);
  const ainfo = db.prepare('INSERT INTO animals(customer_id,name,created_by) VALUES(?,?,?)').run(otherId, 'طوطی ناطق', otherId);
  ctx.otherAnimalId = Number(ainfo.lastInsertRowid);
  ctx.otherCustomer = db.prepare('SELECT * FROM users WHERE id=?').get(otherId);

  admin = new Client(ctx.base); await admin.login('admin@clinic.local', 'admin123');
  doctor = new Client(ctx.base); await doctor.login('doctor@clinic.local', 'doctor123');
  doctor2 = new Client(ctx.base); await doctor2.login('doctor2@clinic.local', 'doctor123');
  customer = new Client(ctx.base); await customer.login('customer@clinic.local', 'customer123');
  customer2 = new Client(ctx.base); await customer2.login('other@clinic.local', 'other12345');
  reception = new Client(ctx.base); await reception.login('reception@clinic.local', 'reception123');
});
after(async () => { await ctx.close(); });

test('مشتری به حیوان مشتری دیگر دسترسی ندارد (404 بدون افشای وجود)', async () => {
  const r = await customer.req('GET', `/customer/animals/${ctx.otherAnimalId}`);
  assert.equal(r.status, 404);
  assert.ok(!r.text.includes('طوطی ناطق'));
});

test('پزشک غیرمنتسب به پرونده حیوان مشتری دیگر دسترسی ندارد', async () => {
  // دکتر دوم به مشتری نمونه منتسب نیست؛ حیوان مشتری نمونه (رکس) برای او نباید باز شود
  const rex = ctx.db.prepare("SELECT id FROM animals WHERE name='رکس'").get().id;
  const r = await doctor2.req('GET', `/doctor/animals/${rex}`);
  assert.equal(r.status, 404);
  // دکتر اول که منتسب است می‌تواند
  const r2 = await doctor.req('GET', `/doctor/animals/${rex}`);
  assert.equal(r2.status, 200);
});

test('مشتری نمی‌تواند پنل مدیر/پزشک را باز کند (403)', async () => {
  for (const p of ['/admin', '/admin/settings', '/admin/backups', '/admin/monitoring', '/admin/reports', '/doctor/calendar']) {
    const r = await customer.req('GET', p);
    assert.ok([403, 404].includes(r.status), `${p} -> ${r.status}`);
  }
});

test('پذیرش به تنظیمات/بکاپ/گزارش/مانیتورینگ دسترسی ندارد ولی مشتری و نوبت دارد', async () => {
  for (const p of ['/admin/settings', '/admin/backups', '/admin/reports', '/admin/monitoring', '/admin/doctors']) {
    const r = await reception.req('GET', p);
    assert.equal(r.status, 403, p);
  }
  assert.equal((await reception.req('GET', '/admin/customers')).status, 200);
  assert.equal((await reception.req('GET', '/admin/book')).status, 200);
  assert.equal((await reception.req('GET', '/admin/calendar')).status, 200);
});

test('پزشک به تنظیمات و بکاپ دسترسی ندارد', async () => {
  for (const p of ['/admin/settings', '/admin/backups', '/admin/monitoring', '/admin/reports']) {
    const r = await doctor.req('GET', p);
    assert.equal(r.status, 403, p);
  }
});

test('عکس حیوان: مالک می‌بیند، مشتری دیگر نه', async () => {
  // آپلود عکس برای حیوان مشتری دوم توسط خودش، سپس تلاش مشتری اول
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63c0f8ffffa00000000100000000cd9d1a010000000049454e44ae426082', 'hex');
  const fd = new FormData();
  const tok = await customer2.csrfFrom('/customer/animals');
  fd.append('_csrf', tok);
  fd.append('name', 'طوطی ناطق');
  fd.append('photo', new Blob([png], { type: 'image/png' }), 'parrot.png');
  const up = await fetch(ctx.base + `/customer/animals/${ctx.otherAnimalId}/edit`, { method: 'POST', headers: { cookie: customer2.cookieHeader() }, body: fd, redirect: 'manual' });
  assert.equal(up.status, 302, 'آپلود عکس مالک باید موفق باشد: ' + up.status);
  const mine = await customer2.req('GET', `/animals/${ctx.otherAnimalId}/photo`);
  assert.equal(mine.status, 200);
  const other = await customer.req('GET', `/animals/${ctx.otherAnimalId}/photo`);
  assert.equal(other.status, 404);
  const guest = new Client(ctx.base);
  const g = await guest.req('GET', `/animals/${ctx.otherAnimalId}/photo`);
  assert.equal(g.status, 302);
});

test('انتساب پزشک به مشتری و تاریخچه آن', async () => {
  const { db } = ctx;
  const doc2 = userByEmail(db, 'doctor2@clinic.local');
  const before2 = await doctor2.req('GET', `/doctor/patients`);
  assert.ok(!before2.text.includes('سارا رضایی'));
  // مدیر دکتر۲ را به مشتری نمونه منتسب می‌کند
  const cust = userByEmail(db, 'customer@clinic.local');
  const r2 = await admin.postForm('/admin/assign', { customer_id: String(cust.id), doctor_ids: String(doc2.id) }, `/admin/customers/${cust.id}`);
  assert.equal(r2.status, 302);
  const hist = db.prepare('SELECT * FROM doctor_customer_history WHERE customer_id=? AND doctor_id=? ORDER BY id DESC LIMIT 1').get(cust.id, doc2.id);
  assert.ok(hist && hist.action === 'assign');
  const after2 = await doctor2.req('GET', '/doctor/patients');
  assert.ok(after2.text.includes('سارا رضایی'));
});
