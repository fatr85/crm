import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { boot, Client, userByEmail } from './helpers.js';
import { createWorkflow, getEventContext } from '../src/automation.js';
import { hashPassword } from '../src/security.js';

let ctx, adminUser, customerUser, doctorUser;
before(async () => {
  ctx = await boot({ seed: true });
  adminUser = userByEmail(ctx.db, 'admin@clinic.local');
  customerUser = userByEmail(ctx.db, 'customer@clinic.local');
  doctorUser = userByEmail(ctx.db, 'doctor@clinic.local');
});
after(async () => { await ctx.close(); });

test('تست یک ورک‌فلو نباید ورک‌فلوهای دیگر همان رویداد را اجرا کند', async () => {
  const { db } = ctx;
  const firstTitle = 'فقط ورک‌فلو انتخاب‌شده';
  const secondTitle = 'نباید در تست اجرا شود';
  const firstId = createWorkflow(db, {
    name: 'تست ایزوله اول', triggerEvent: 'customer.created',
    actions: [{ action_type: 'notify', config: { target: 'customer', title: firstTitle, body: 'first' } }],
  });
  const secondId = createWorkflow(db, {
    name: 'تست ایزوله دوم', triggerEvent: 'customer.created',
    actions: [{ action_type: 'notify', config: { target: 'customer', title: secondTitle, body: 'second' } }],
  });
  const admin = new Client(ctx.base);
  await admin.login('admin@clinic.local', 'admin123');
  const response = await admin.postForm(`/admin/automation/${firstId}/test`, {}, '/admin/automation');
  assert.equal(response.status, 302, response.text.slice(0, 300));
  assert.equal(db.prepare('SELECT run_count FROM workflows WHERE id=?').get(firstId).run_count, 1);
  assert.equal(db.prepare('SELECT run_count FROM workflows WHERE id=?').get(secondId).run_count, 0);
  assert.ok(db.prepare('SELECT 1 FROM notifications WHERE user_id=? AND title=?').get(customerUser.id, firstTitle));
  assert.equal(db.prepare('SELECT 1 FROM notifications WHERE user_id=? AND title=?').get(customerUser.id, secondTitle), undefined);
});

test('شرط is_first_visit برای رویداد medical.created درست ارزیابی می‌شود', async () => {
  const { db } = ctx;
  const title = 'ورک‌فلو نخستین ویزیت';
  const id = createWorkflow(db, {
    name: 'نخستین ویزیت', triggerEvent: 'medical.created',
    conditions: [{ field: 'is_first_visit', op: 'eq', value: '1' }],
    actions: [{ action_type: 'notify', config: { target: 'customer', title, body: 'first visit' } }],
  });
  const animalId = Number(db.prepare("INSERT INTO animals(customer_id,name,created_by) VALUES(?,?,?)").run(customerUser.id, 'حیوان نخستین ویزیت', customerUser.id).lastInsertRowid);
  const doctor = new Client(ctx.base);
  await doctor.login('doctor@clinic.local', 'doctor123');
  const response = await doctor.postForm(`/doctor/animals/${animalId}/medical`, { title: 'اولین ویزیت تست' }, `/doctor/animals/${animalId}`);
  assert.equal(response.status, 302, response.text.slice(0, 300));
  await new Promise(resolve => setImmediate(resolve));
  const run = db.prepare('SELECT * FROM workflow_runs WHERE workflow_id=? ORDER BY id DESC LIMIT 1').get(id);
  assert.ok(run);
  assert.equal(run.status, 'success', JSON.stringify(run));
  assert.ok(db.prepare('SELECT 1 FROM notifications WHERE user_id=? AND title=?').get(customerUser.id, title));
});

test('context رویداد پزشکی با medicalId، حیوان و کاربران مرتبط را می‌سازد', () => {
  const { db } = ctx;
  const animal = db.prepare("SELECT * FROM animals WHERE name='حیوان نخستین ویزیت'").get();
  const medicalId = Number(db.prepare(`INSERT INTO medical_records(animal_id,doctor_id,title,visit_at,created_by) VALUES(?,?,?,?,?)`).run(animal.id, doctorUser.id, 'رکورد برای context', new Date().toISOString(), doctorUser.id).lastInsertRowid);
  const eventContext = getEventContext(db, 'medical.created', { medicalId });
  assert.equal(eventContext.animal?.id, animal.id);
  assert.equal(eventContext.customer?.id, customerUser.id);
  assert.equal(eventContext.doctor?.id, doctorUser.id);
});

test('Todoهای کاربر نمایش داده می‌شوند و فقط مالک/مدیر می‌تواند آن را تکمیل کند', async () => {
  const { db } = ctx;
  const ownTodoId = Number(db.prepare("INSERT INTO todos(user_id,title,body) VALUES(?,?,?)").run(customerUser.id, 'کار شخصی تست', 'توضیح کار').lastInsertRowid);
  const otherTodoId = Number(db.prepare("INSERT INTO todos(user_id,title,body) VALUES(?,?,?)").run(adminUser.id, 'کار مدیر تست', 'توضیح مدیر').lastInsertRowid);
  const customer = new Client(ctx.base);
  await customer.login('customer@clinic.local', 'customer123');
  const page = await customer.req('GET', '/todos');
  assert.equal(page.status, 200, page.text.slice(0, 300));
  assert.match(page.text, /کار شخصی تست/);
  assert.ok(!page.text.includes('کار مدیر تست'));
  const completed = await customer.postForm(`/todos/${ownTodoId}/complete`, {}, '/customer');
  assert.equal(completed.status, 302, completed.text.slice(0, 300));
  const ownTodo = db.prepare('SELECT * FROM todos WHERE id=?').get(ownTodoId);
  assert.equal(ownTodo.status, 'done');
  assert.ok(ownTodo.completed_at);
  assert.ok(db.prepare("SELECT 1 FROM audit_logs WHERE action='todo.complete' AND entity_id=?").get(ownTodoId));

  const other = new Client(ctx.base);
  const info = db.prepare("INSERT INTO users(role,name,email,password_hash) VALUES('customer','کاربر دیگر','other-todo@clinic.local',?)").run(hashPassword('other12345'));
  const otherUserId = Number(info.lastInsertRowid);
  await other.login('other-todo@clinic.local', 'other12345');
  const forbidden = await other.postForm(`/todos/${otherTodoId}/complete`, {}, '/customer');
  // کاربر دیگر مالک Todo مدیر نیست؛ باید رد شود و وضعیت باز بماند.
  assert.ok([403, 404].includes(forbidden.status), String(forbidden.status));
  assert.equal(db.prepare('SELECT status FROM todos WHERE id=?').get(otherTodoId).status, 'open');
});
