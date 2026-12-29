import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { boot, Client } from './helpers.js';
import * as C from '../src/crm.js';

let ctx, admin, doctor, customer, reception;

before(async () => {
  ctx = await boot({ seed: true });
  C.ensurePipeline(ctx.db, {});
  C.crmDemoData(ctx.db, { ownerId: ctx.db.prepare("SELECT id FROM users WHERE role='admin'").get().id });
  admin = new Client(ctx.base); await admin.login('admin@clinic.local', 'admin123');
  doctor = new Client(ctx.base); await doctor.login('doctor@clinic.local', 'doctor123');
  customer = new Client(ctx.base); await customer.login('customer@clinic.local', 'customer123');
  reception = new Client(ctx.base); await reception.login('reception@clinic.local', 'reception123');
});
after(async () => { await ctx.close(); });

function pipelineOf(db) {
  const p = C.defaultPipeline(db);
  return { pipeline: p, stages: C.listStages(db, p.id) };
}

test('دسترسی CRM: مدیر و پذیرش کامل، پزشک فقط مشاهده، مشتری بدون دسترسی', async () => {
  assert.equal((await admin.req('GET', '/crm')).status, 200);
  assert.equal((await reception.req('GET', '/crm')).status, 200);
  assert.equal((await doctor.req('GET', '/crm')).status, 200);
  const denied = await customer.req('GET', '/crm');
  assert.equal(denied.status, 403);
  // پزشک نمی‌تواند مخاطب بسازد (فقط crm.view)
  const r = await doctor.postForm('/crm/contacts/new', { name: 'مخاطب غیرمجاز' }, '/crm/contacts');
  assert.equal(r.status, 403);
});

test('ساخت مخاطب، جلوگیری از ایمیل تکراری و نمایش امن (XSS)', async () => {
  const r = await admin.postForm('/crm/contacts/new', {
    name: 'مخاطب <script>alert(1)</script>', email: 'xss@test.local', phone: '09121234567', status: 'active', score: '42',
  }, '/crm/contacts');
  assert.equal(r.status, 302);
  const list = await admin.req('GET', '/crm/contacts?q=xss@test.local');
  assert.ok(list.text.includes('مخاطب &lt;script&gt;'), 'نام مخاطب باید escape شود');
  assert.ok(!list.text.includes('<script>alert(1)</script>'), 'اسکریپت نباید خام چاپ شود');
  const dup = await admin.postForm('/crm/contacts/new', { name: 'تکراری', email: 'xss@test.local' }, '/crm/contacts');
  assert.equal(dup.status, 302);
  assert.ok(decodeURIComponent(dup.location).includes('err='), 'ایمیل تکراری باید خطا برگرداند');
  assert.equal(ctx.db.prepare('SELECT COUNT(*) c FROM contacts WHERE email=?').get('xss@test.local').c, 1);
});

test('شرکت، مخاطب متصل و صفحه جزئیات شرکت', async () => {
  const r = await admin.postForm('/crm/companies/new', { name: 'شرکت آزمون الف', industry: 'فناوری', phone: '02112345678' }, '/crm/companies');
  assert.equal(r.status, 302);
  const companyId = Number(r.location.match(/\/crm\/companies\/(\d+)/)[1]);
  const c = await admin.postForm('/crm/contacts/new', { name: 'مخاطب شرکتی', email: 'corp@test.local', company_id: String(companyId) }, '/crm/contacts');
  assert.equal(c.status, 302);
  const page = await admin.req('GET', `/crm/companies/${companyId}`);
  assert.equal(page.status, 200);
  assert.ok(page.text.includes('مخاطب شرکتی'));
});

test('معامله: ساخت، تغییر مرحله و برنده شدن', async () => {
  const { pipeline, stages } = pipelineOf(ctx.db);
  const first = stages.find(s => s.kind === 'open');
  const won = stages.find(s => s.kind === 'won');
  const r = await admin.postForm('/crm/deals/new', {
    title: 'معامله آزمون', amount: '12000000', pipeline_id: String(pipeline.id), stage_id: String(first.id), currency: 'IRT',
  }, '/crm/deals/new');
  assert.equal(r.status, 302, r.text.slice(0, 200));
  const dealId = Number(r.location.match(/\/crm\/deals\/(\d+)/)[1]);
  const deal = C.getDeal(ctx.db, dealId);
  assert.equal(deal.amount, 12000000);
  assert.equal(deal.status, 'open');

  const mv = await admin.postForm(`/crm/deals/${dealId}/stage`, { stage_id: String(won.id) }, `/crm/deals/${dealId}`);
  assert.equal(mv.status, 302);
  const after = C.getDeal(ctx.db, dealId);
  assert.equal(after.status, 'won');
  assert.equal(after.probability, 100);
  assert.ok(after.closed_at, 'تاریخ بسته‌شدن ثبت شود');

  const board = await admin.req('GET', '/crm/deals');
  assert.equal(board.status, 200);
  assert.ok(board.text.includes('برد معاملات'));
});

test('سرنخ: تبدیل به مخاطب و معامله، و جلوگیری از تبدیل دوباره', async () => {
  const r = await admin.postForm('/crm/leads/new', {
    name: 'سرنخ تبدیل‌شونده', email: 'conv@test.local', phone: '09123334444', company_name: 'شرکت تبدیل', source: 'site',
  }, '/crm/leads');
  assert.equal(r.status, 302);
  const lead = ctx.db.prepare('SELECT * FROM leads WHERE email=?').get('conv@test.local');
  assert.ok(lead, 'سرنخ ثبت شود');
  const conv = await admin.postForm(`/crm/leads/${lead.id}/convert`, {}, '/crm/leads');
  assert.equal(conv.status, 302);
  const updated = ctx.db.prepare('SELECT * FROM leads WHERE id=?').get(lead.id);
  assert.equal(updated.status, 'converted');
  assert.ok(updated.converted_contact_id && updated.converted_deal_id);
  const contact = C.getContact(ctx.db, updated.converted_contact_id);
  assert.equal(contact.email, 'conv@test.local');
  assert.ok(C.getDeal(ctx.db, updated.converted_deal_id), 'معامله ساخته شود');
  const again = await admin.postForm(`/crm/leads/${lead.id}/convert`, {}, '/crm/leads');
  assert.ok(decodeURIComponent(again.location).includes('err='), 'تبدیل دوباره باید خطا بدهد');
});

test('وظایف: ساخت و تکمیل، و شمارش عقب‌افتاده', async () => {
  const r = await admin.postForm('/crm/tasks/new', { title: 'وظیفه آزمون', due_j: '1404/10/01', priority: 'high' }, '/crm/tasks');
  assert.equal(r.status, 302);
  const t = ctx.db.prepare("SELECT * FROM tasks WHERE title='وظیفه آزمون'").get();
  assert.ok(t, 'وظیفه ساخته شود');
  assert.ok(t.due_at, 'مهلت ذخیره شود');
  const done = await admin.postForm(`/crm/tasks/${t.id}/complete`, {}, '/crm/tasks');
  assert.equal(done.status, 302);
  assert.equal(ctx.db.prepare('SELECT status FROM tasks WHERE id=?').get(t.id).status, 'done');
  const page = await admin.req('GET', '/crm/tasks?status=done');
  assert.equal(page.status, 200);
  assert.ok(page.text.includes('وظیفه آزمون'));
});

test('قیف فروش: ساخت قیف، افزودن مرحله و تنظیم پیش‌فرض', async () => {
  const r = await admin.postForm('/crm/pipelines/new', { name: 'قیف آزمون', with_default_stages: '1' }, '/crm/pipelines');
  assert.equal(r.status, 302);
  const p = ctx.db.prepare('SELECT * FROM pipelines WHERE name=?').get('قیف آزمون');
  assert.ok(p);
  assert.ok(C.listStages(ctx.db, p.id).length >= 4, 'مراحل پیش‌فرض ساخته شوند');
  const st = await admin.postForm(`/crm/pipelines/${p.id}/stages/new`, { name: 'مرحله آزمون', probability: '60' }, '/crm/pipelines');
  assert.equal(st.status, 302);
  assert.ok(C.listStages(ctx.db, p.id).some(s => s.name === 'مرحله آزمون'));
  const def = await admin.postForm(`/crm/pipelines/${p.id}/default`, {}, '/crm/pipelines');
  assert.equal(def.status, 302);
  assert.equal(ctx.db.prepare('SELECT is_default FROM pipelines WHERE id=?').get(p.id).is_default, 1);
  // قیف قبلی پیش‌فرض نباشد
  assert.equal(ctx.db.prepare('SELECT COUNT(*) c FROM pipelines WHERE is_default=1').get().c, 1);
});

test('شاخص‌های CRM محاسبه درست دارند', () => {
  const s = C.crmStats(ctx.db);
  assert.ok(s.openDeals >= 0 && s.wonDeals >= 1);
  assert.ok(s.winRate >= 0 && s.winRate <= 100);
  assert.ok(s.contacts >= 3);
});
