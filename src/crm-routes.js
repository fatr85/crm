// مسیرهای HTTP لایه CRM و اتوماسیون. برای جلوگیری از رشد app.js جدا شده‌اند.
// ctx: {db, user, csrf, s, page, redirect, send, errPage, form, q, pathname, req, ip, audit, perm}
import { esc, nowIso } from './util.js';
import * as C from './crm.js';
import * as A from './automation.js';
import * as VC from './views-crm.js';
import * as VA from './views-automation.js';
import { parseJalaliInput, jalaliInputValue, digits, fmtJalali } from './time.js';

const TABLES = { contact: 'contacts', lead: 'leads', deal: 'deals', task: 'tasks', appointment: 'appointments', animal: 'animals', customer: 'users' };

function jalaliDateToIso(value) {
  const g = parseJalaliInput(value);
  if (!g) return null;
  return new Date(`${g}T09:00:00+03:30`).toISOString();
}

function teamUsers(db) {
  return db.prepare(`SELECT id,name,role FROM users WHERE role IN ('admin','receptionist','doctor') AND is_active=1 AND deleted_at IS NULL ORDER BY name`).all();
}

function samplesFor(db, entity) {
  const table = TABLES[entity];
  if (!table) return [];
  try {
    const rows = db.prepare(`SELECT * FROM ${table} WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 20`).all();
    return rows.map(r => ({ id: r.id, label: r.name || r.title || `#${r.id}` }));
  } catch { return []; }
}

function crmContext(ctx) {
  const currency = ctx.s.crm_currency || 'IRT';
  const pipelines = C.listPipelines(ctx.db);
  return { currency, pipelines };
}

function flashRedirect(ctx, base, message, key = 'ok') {
  return ctx.redirect(`${base}${base.includes('?') ? '&' : '?'}${key}=${encodeURIComponent(message)}`);
}

function handleError(ctx, e, base) {
  if (e instanceof C.CrmError) return flashRedirect(ctx, base, e.message, 'err');
  throw e;
}

export async function handleCrmRoutes(ctx) {
  const { db, user, csrf, s, page, pathname, req, q, perm } = ctx;
  if (!pathname.startsWith('/crm')) return false;
  if (!perm('crm.view')) { ctx.errPage(403, 'دسترسی غیرمجاز', 'نقش شما اجازه دسترسی به بخش CRM را ندارد.'); return true; }
  const canManage = perm('crm.manage');
  const { currency, pipelines } = crmContext(ctx);
  const users = teamUsers(db);
  const companies = C.listCompanies(db, { limit: 500 });
  const pipeline = C.defaultPipeline(db);
  const todayTitle = (iso) => (iso ? fmtJalali(iso, { withTime: true }) : '—');

  // ---------- داشبورد ----------
  if (pathname === '/crm' || pathname === '/crm/') {
    const selectedPipeline = q.pipeline ? db.prepare('SELECT * FROM pipelines WHERE id=?').get(Number(q.pipeline)) : pipeline;
    const funnel = selectedPipeline ? C.stageFunnel(db, selectedPipeline.id) : [];
    const stats = C.crmStats(db);
    const tasks = C.listTasks(db, { status: 'open', limit: 8 });
    const activities = db.prepare(`SELECT a.*, u.name AS actor_name FROM activities a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT 12`).all();
    const workflows = A.listWorkflows(db);
    const runs = A.listRuns(db, { limit: 8 });
    const body = VC.crmDashboard({ stats, funnel, pipeline: selectedPipeline, tasks, activities, workflows, runs, currency, csrf });
    return page(200, 'CRM — داشبورد', body, '/crm'), true;
  }

  // ---------- مخاطبین ----------
  if (pathname === '/crm/import-customers' && req.method === 'POST') {
    if (!canManage) return ctx.errPage(403, 'دسترسی غیرمجاز', 'این عملیات فقط برای مدیر یا پذیرش است.'), true;
    const res = C.importClinicCustomers(db, user.id);
    ctx.audit(db, { actor: user, action: 'crm.import_customers', entityType: 'contacts', ip: ctx.ip, importance: 'medium', after: res });
    const msg = res.total === 0
      ? 'همه مشتریان کلینیک از قبل مخاطب CRM داشتند.'
      : `${digits(res.created)} مخاطب جدید ساخته و ${digits(res.linked)} مورد پیوند شد.`;
    return flashRedirect(ctx, '/crm/contacts', msg), true;
  }
  // خروجی CSV برای فهرست‌ها (هم‌فیلتر با صفحه، سازگار با Excel: BOM + CRLF)
  const csvMatch = pathname.match(/^\/crm\/(contacts|leads|deals|tasks)\/export\.csv$/);
  if (csvMatch) {
    if (!perm('crm.view')) return ctx.errPage(403, 'دسترسی غیرمجاز', 'مجوز مشاهده CRM را ندارید.'), true;
    const kind = csvMatch[1];
    const base = `/crm/${kind}`;
    ctx.audit(db, { actor: user, action: `crm.export.${kind}`, entityType: kind, ip: ctx.ip });
    if (kind === 'contacts') {
      const rows = C.listContacts(db, { q: String(q.q || ''), status: String(q.status || ''), limit: 5000 });
      return ctx.sendCsv('crm-contacts.csv', [
        ['شناسه', 'نام', 'شرکت', 'ایمیل', 'تلفن', 'عنوان شغلی', 'منبع', 'وضعیت', 'امتیاز', 'مسئول', 'مشتری کلینیک', 'تاریخ ایجاد', 'تاریخ شمسی'],
        ...rows.map(c => [c.id, c.name, c.company_name || '', c.email || '', c.phone || '', c.job_title || '',
          C.SOURCES[c.source] || c.source, C.CONTACT_STATUS[c.status] || c.status, c.score, c.owner_name || '',
          c.customer_id || '', c.created_at || '', fmtJalali(c.created_at)]),
      ]), true;
    }
    if (kind === 'leads') {
      const rows = C.listLeads(db, { q: String(q.q || ''), status: String(q.status || ''), source: String(q.source || ''), limit: 5000 });
      return ctx.sendCsv('crm-leads.csv', [
        ['شناسه', 'نام', 'شرکت', 'ایمیل', 'تلفن', 'منبع', 'وضعیت', 'امتیاز', 'مسئول', 'مخاطب تبدیل', 'معامله تبدیل', 'تاریخ ایجاد', 'تاریخ شمسی'],
        ...rows.map(l => [l.id, l.name, l.company_name || '', l.email || '', l.phone || '',
          C.SOURCES[l.source] || l.source, C.LEAD_STATUS[l.status] || l.status, l.score, l.owner_name || '',
          l.converted_contact_id || '', l.converted_deal_id || '', l.created_at || '', fmtJalali(l.created_at)]),
      ]), true;
    }
    if (kind === 'deals') {
      const rows = C.listDeals(db, { q: String(q.q || ''), status: String(q.status || ''), limit: 5000 });
      return ctx.sendCsv('crm-deals.csv', [
        ['شناسه', 'عنوان', 'مخاطب', 'شرکت', 'قیف', 'مرحله', 'مبلغ', 'واحد پول', 'وضعیت', 'احتمال', 'مسئول', 'تاریخ بستن', 'تاریخ بستن شمسی', 'تاریخ ایجاد'],
        ...rows.map(d => [d.id, d.title, d.contact_name || '', d.company_name || '', d.pipeline_name || '', d.stage_name || '',
          d.amount, d.currency, C.DEAL_STATUS[d.status] || d.status, d.probability, d.owner_name || '',
          d.expected_close || '', d.expected_close ? fmtJalali(d.expected_close) : '', d.created_at || '']),
      ]), true;
    }
    const rows = C.listTasks(db, { status: String(q.status || ''), assigneeId: q.assignee || null, limit: 5000 });
    return ctx.sendCsv('crm-tasks.csv', [
      ['شناسه', 'عنوان', 'وضعیت', 'اولویت', 'مسئول', 'موجودیت', 'شناسه موجودیت', 'سررسید', 'سررسید شمسی', 'عقب‌افتاده', 'تاریخ انجام'],
      ...rows.map(t => [t.id, t.title, C.TASK_STATUS[t.status] || t.status, C.TASK_PRIORITY[t.priority] || t.priority,
        t.assignee_name || '', t.entity_type || '', t.entity_id || '', t.due_at || '',
        t.due_at ? fmtJalali(t.due_at) : '', t.is_overdue ? 'بله' : 'خیر', t.done_at || '']),
    ]), true;
  }
  if (pathname === '/crm/contacts') {
    const list = C.listContacts(db, { q: String(q.q || ''), status: String(q.status || ''), companyId: q.company ? Number(q.company) : null });
    return page(200, 'مخاطبین CRM', VC.contactsPage({ contacts: list, q: String(q.q || ''), status: String(q.status || ''), companies, users, csrf, canManage, unlinkedCustomers: C.countUnlinkedCustomers(db) }), '/crm/contacts'), true;
  }
  if (pathname === '/crm/contacts/new' && req.method === 'POST') {
    if (!canManage) return ctx.errPage(403, 'دسترسی غیرمجاز', 'ثبت مخاطب مجاز نیست.'), true;
    try {
      const id = C.createContact(db, ctx.form, user.id);
      ctx.audit(db, { actor: user, action: 'crm.contact.create', entityType: 'contact', entityId: id, ip: ctx.ip, after: { name: ctx.form.name } });
      await A.trigger(db, { entityType: 'contact', event: 'created', entityId: id, actor: user });
      return flashRedirect(ctx, `/crm/contacts/${id}`, 'مخاطب جدید ثبت شد.'), true;
    } catch (e) { return handleError(ctx, e, '/crm/contacts'), true; }
  }
  const contactMatch = pathname.match(/^\/crm\/contacts\/(\d+)(?:\/(note|tag|delete))?$/);
  if (contactMatch) {
    const id = Number(contactMatch[1]);
    const contact = C.getContact(db, id);
    if (!contact) return ctx.errPage(404, 'مخاطب یافت نشد', 'این مخاطب وجود ندارد یا حذف شده است.'), true;
    const action = contactMatch[2];
    if (action === 'note' && req.method === 'POST') {
      if (!canManage) return ctx.errPage(403, 'دسترسی غیرمجاز', ''), true;
      C.addActivity(db, { entityType: 'contact', entityId: id, kind: ctx.form.kind, body: ctx.form.body, actorId: user.id });
      return flashRedirect(ctx, `/crm/contacts/${id}`, 'یادداشت ثبت شد.'), true;
    }
    if (action === 'tag' && req.method === 'POST') {
      if (!canManage) return ctx.errPage(403, 'دسترسی غیرمجاز', ''), true;
      C.addTag(db, { entityType: 'contact', entityId: id, name: ctx.form.tag });
      return flashRedirect(ctx, `/crm/contacts/${id}`, 'برچسب افزوده شد.'), true;
    }
    if (action === 'delete' && req.method === 'POST') {
      if (!canManage) return ctx.errPage(403, 'دسترسی غیرمجاز', ''), true;
      C.deleteContact(db, id);
      ctx.audit(db, { actor: user, action: 'crm.contact.delete', entityType: 'contact', entityId: id, ip: ctx.ip, importance: 'medium' });
      return flashRedirect(ctx, '/crm/contacts', 'مخاطب حذف نرم شد.'), true;
    }
    const deals = C.listDeals(db, {}).filter(d => d.contact_id === id);
    const tasks = C.listTasks(db, { status: '', entityType: 'contact', entityId: id });
    const activities = C.listActivities(db, 'contact', id, 30);
    const tags = C.listTags(db, 'contact', id);
    return page(200, `مخاطب: ${contact.name}`, VC.contactDetailPage({ contact, deals, tasks, activities, tags, companies, users, csrf, canManage }), '/crm/contacts'), true;
  }

  // ---------- شرکت‌ها ----------
  if (pathname === '/crm/companies') {
    const list = C.listCompanies(db, { q: String(q.q || '') });
    return page(200, 'شرکت‌ها', VC.companiesPage({ companies: list, q: String(q.q || ''), users, csrf, canManage }), '/crm/companies'), true;
  }
  if (pathname === '/crm/companies/new' && req.method === 'POST') {
    if (!canManage) return ctx.errPage(403, 'دسترسی غیرمجاز', ''), true;
    try {
      const id = C.createCompany(db, ctx.form, user.id);
      ctx.audit(db, { actor: user, action: 'crm.company.create', entityType: 'company', entityId: id, ip: ctx.ip });
      return flashRedirect(ctx, `/crm/companies/${id}`, 'شرکت ثبت شد.'), true;
    } catch (e) { return handleError(ctx, e, '/crm/companies'), true; }
  }
  const companyMatch = pathname.match(/^\/crm\/companies\/(\d+)(?:\/(delete|edit))?$/);
  if (companyMatch) {
    const id = Number(companyMatch[1]);
    const company = C.getCompany(db, id);
    if (!company) return ctx.errPage(404, 'شرکت یافت نشد', ''), true;
    if (companyMatch[2] === 'delete' && req.method === 'POST') {
      if (!canManage) return ctx.errPage(403, 'دسترسی غیرمجاز', ''), true;
      C.deleteCompany(db, id);
      return flashRedirect(ctx, '/crm/companies', 'شرکت حذف نرم شد.'), true;
    }
    if (companyMatch[2] === 'edit' && req.method === 'POST') {
      if (!canManage) return ctx.errPage(403, 'دسترسی غیرمجاز', ''), true;
      try { C.updateCompany(db, id, ctx.form, user.id); return flashRedirect(ctx, `/crm/companies/${id}`, 'تغییرات ذخیره شد.'), true; }
      catch (e) { return handleError(ctx, e, `/crm/companies/${id}`), true; }
    }
    const contacts = C.listContacts(db, { companyId: id });
    const deals = C.listDeals(db, {}).filter(d => d.company_id === id);
    return page(200, `شرکت: ${company.name}`, VC.companyDetailPage({ company, contacts, deals, csrf, canManage }), '/crm/companies'), true;
  }

  // ---------- سرنخ‌ها ----------
  if (pathname === '/crm/leads') {
    const list = C.listLeads(db, { q: String(q.q || ''), status: String(q.status || '') });
    return page(200, 'سرنخ‌ها', VC.leadsPage({ leads: list, q: String(q.q || ''), status: String(q.status || ''), users, csrf, canManage, pipeline }), '/crm/leads'), true;
  }
  if (pathname === '/crm/leads/new' && req.method === 'POST') {
    if (!canManage) return ctx.errPage(403, 'دسترسی غیرمجاز', ''), true;
    try {
      const id = C.createLead(db, ctx.form, user.id);
      ctx.audit(db, { actor: user, action: 'crm.lead.create', entityType: 'lead', entityId: id, ip: ctx.ip });
      await A.trigger(db, { entityType: 'lead', event: 'created', entityId: id, actor: user });
      return flashRedirect(ctx, '/crm/leads', 'سرنخ ثبت شد.'), true;
    } catch (e) { return handleError(ctx, e, '/crm/leads'), true; }
  }
  const leadMatch = pathname.match(/^\/crm\/leads\/(\d+)\/(status|convert)$/);
  if (leadMatch && req.method === 'POST') {
    if (!canManage) return ctx.errPage(403, 'دسترسی غیرمجاز', ''), true;
    const id = Number(leadMatch[1]);
    const before = C.getLead(db, id);
    if (!before) return ctx.errPage(404, 'سرنخ یافت نشد', ''), true;
    if (leadMatch[2] === 'status') {
      try {
        const status = String(ctx.form.status || '');
        if (!C.LEAD_STATUS[status] || status === 'converted') return flashRedirect(ctx, '/crm/leads', 'وضعیت انتخاب‌شده معتبر نیست.', 'err'), true;
        C.updateLead(db, id, { status }, user.id);
        ctx.audit(db, { actor: user, action: 'crm.lead.update', entityType: 'lead', entityId: id, ip: ctx.ip, before: { status: before.status }, after: { status } });
        if (before.status !== status) await A.trigger(db, { entityType: 'lead', event: 'status_changed', entityId: id, before, actor: user });
        return flashRedirect(ctx, '/crm/leads', 'وضعیت سرنخ به‌روز شد.'), true;
      } catch (e) { return handleError(ctx, e, '/crm/leads'), true; }
    }
    try {
      const res = C.convertLead(db, id, { ownerId: before.owner_id, actorId: user.id });
      ctx.audit(db, { actor: user, action: 'crm.lead.convert', entityType: 'lead', entityId: id, ip: ctx.ip, importance: 'medium', after: res });
      await A.trigger(db, { entityType: 'lead', event: 'converted', entityId: id, before, actor: user });
      return flashRedirect(ctx, `/crm/deals/${res.dealId}`, 'سرنخ به مخاطب و معامله تبدیل شد.'), true;
    } catch (e) { return handleError(ctx, e, '/crm/leads'), true; }
  }

  // ---------- معاملات ----------
  if (pathname === '/crm/deals') {
    const selectedPipeline = q.pipeline ? db.prepare('SELECT * FROM pipelines WHERE id=?').get(Number(q.pipeline)) : pipeline;
    if (!selectedPipeline) {
      const body = `<div class="card"><div class="alert alert-err">هیچ قیف فروشی تعریف نشده است. ابتدا از بخش «قیف فروش» یک قیف بسازید.</div><a class="btn" href="/crm/pipelines">ساخت قیف</a></div>`;
      return page(200, 'معاملات', body, '/crm/deals'), true;
    }
    const stages = C.stagesWithDeals(db, selectedPipeline.id);
    const deals = C.listDeals(db, {
      q: String(q.q || ''), status: String(q.status || ''),
      pipelineId: selectedPipeline.id,
    });
    const newHref = `/crm/deals/new${q.pipeline ? `?pipeline=${selectedPipeline.id}` : ''}`;
    return page(200, 'معاملات', VC.dealsBoard({
      stages, pipeline: selectedPipeline, pipelines, deals, q: String(q.q || ''), status: String(q.status || ''),
      currency, csrf, canManage, newDealHref: newHref,
    }), '/crm/deals'), true;
  }
  if (pathname === '/crm/deals/new' && req.method === 'GET') {
    if (!canManage) return ctx.errPage(403, 'دسترسی غیرمجاز', 'ثبت معامله مجاز نیست.'), true;
    const pid = q.pipeline ? Number(q.pipeline) : pipeline?.id;
    const stages = pid ? C.listStages(db, pid) : [];
    const contacts = C.listContacts(db, { limit: 300 });
    const deal = { contact_id: q.contact_id ? Number(q.contact_id) : '', pipeline_id: pid, stage_id: stages[0]?.id || '' };
    return page(200, 'معامله جدید', VC.dealFormPage({
      csrf, deal, contacts, companies, users, pipelines, stages, currency,
    }), '/crm/deals'), true;
  }
  if (pathname === '/crm/deals/new' && req.method === 'POST') {
    if (!canManage) return ctx.errPage(403, 'دسترسی غیرمجاز', ''), true;
    try {
      const data = { ...ctx.form, expected_close: parseJalaliInput(ctx.form.expected_close_j) || null };
      const id = C.createDeal(db, data, user.id);
      ctx.audit(db, { actor: user, action: 'crm.deal.create', entityType: 'deal', entityId: id, ip: ctx.ip, after: { title: data.title, amount: data.amount } });
      await A.trigger(db, { entityType: 'deal', event: 'created', entityId: id, actor: user });
      const created = C.getDeal(db, id);
      if (created?.status === 'won') await A.trigger(db, { entityType: 'deal', event: 'won', entityId: id, actor: user });
      if (created?.status === 'lost') await A.trigger(db, { entityType: 'deal', event: 'lost', entityId: id, actor: user });
      return flashRedirect(ctx, `/crm/deals/${id}`, 'معامله ایجاد شد.'), true;
    } catch (e) { return handleError(ctx, e, '/crm/deals/new'), true; }
  }
  const dealMatch = pathname.match(/^\/crm\/deals\/(\d+)(?:\/(edit|stage|close|note|delete))?$/);
  if (dealMatch) {
    const id = Number(dealMatch[1]);
    const deal = C.getDeal(db, id);
    if (!deal) return ctx.errPage(404, 'معامله یافت نشد', ''), true;
    const action = dealMatch[2];
    if (action === 'edit') {
      if (!canManage) return ctx.errPage(403, 'دسترسی غیرمجاز', ''), true;
      const pid = q.pipeline ? Number(q.pipeline) : deal.pipeline_id;
      const stages = C.listStages(db, pid);
      if (req.method === 'GET') {
        const contacts = C.listContacts(db, { limit: 300 });
        return page(200, 'ویرایش معامله', VC.dealFormPage({ csrf, deal, contacts, companies, users, pipelines, stages, currency }), '/crm/deals'), true;
      }
      try {
        const before = { ...deal };
        C.updateDeal(db, id, { ...ctx.form, expected_close: ctx.form.expected_close_j ? parseJalaliInput(ctx.form.expected_close_j) : undefined }, user.id);
        ctx.audit(db, { actor: user, action: 'crm.deal.update', entityType: 'deal', entityId: id, ip: ctx.ip, before: { title: before.title, amount: before.amount } });
        await A.trigger(db, { entityType: 'deal', event: 'updated', entityId: id, before, actor: user });
        return flashRedirect(ctx, `/crm/deals/${id}`, 'تغییرات معامله ذخیره شد.'), true;
      } catch (e) { return handleError(ctx, e, `/crm/deals/${id}/edit`), true; }
    }
    if (action === 'stage' && req.method === 'POST') {
      if (!canManage) return ctx.errPage(403, 'دسترسی غیرمجاز', ''), true;
      try {
        const before = { ...deal };
        const res = C.moveDealStage(db, id, Number(ctx.form.stage_id), user.id);
        ctx.audit(db, { actor: user, action: 'crm.deal.stage', entityType: 'deal', entityId: id, ip: ctx.ip, before: { stage_id: before.stage_id }, after: { stage_id: res.stage.id } });
        if (res.changed) await A.trigger(db, { entityType: 'deal', event: 'stage_changed', entityId: id, before, actor: user });
        if (res.changed && res.stage.kind === 'won') await A.trigger(db, { entityType: 'deal', event: 'won', entityId: id, before, actor: user });
        if (res.changed && res.stage.kind === 'lost') await A.trigger(db, { entityType: 'deal', event: 'lost', entityId: id, before, actor: user });
        return flashRedirect(ctx, `/crm/deals/${id}`, res.changed ? `مرحله به «${res.stage.name}» تغییر کرد.` : 'مرحله تغییری نکرد.'), true;
      } catch (e) { return handleError(ctx, e, `/crm/deals/${id}`), true; }
    }
    if (action === 'close' && req.method === 'POST') {
      if (!canManage) return ctx.errPage(403, 'دسترسی غیرمجاز', ''), true;
      try {
        const before = { ...deal };
        const status = ctx.form.status === 'won' ? 'won' : 'lost';
        C.closeDeal(db, id, { status, reason: ctx.form.reason, actorId: user.id });
        ctx.audit(db, { actor: user, action: status === 'won' ? 'crm.deal.won' : 'crm.deal.lost', entityType: 'deal', entityId: id, ip: ctx.ip, importance: 'medium' });
        await A.trigger(db, { entityType: 'deal', event: status, entityId: id, before, actor: user });
        return flashRedirect(ctx, `/crm/deals/${id}`, status === 'won' ? 'معامله برنده ثبت شد.' : 'معامله از دست‌رفته ثبت شد.'), true;
      } catch (e) { return handleError(ctx, e, `/crm/deals/${id}`), true; }
    }
    if (action === 'note' && req.method === 'POST') {
      if (!canManage) return ctx.errPage(403, 'دسترسی غیرمجاز', ''), true;
      const body = String(ctx.form.body || '').trim();
      if (body.length < 2) return flashRedirect(ctx, `/crm/deals/${id}`, 'متن یادداشت لازم است.', 'err'), true;
      C.addActivity(db, { entityType: 'deal', entityId: id, kind: ctx.form.kind, body, actorId: user.id });
      if (ctx.form.also_task) {
        const due = ctx.form.task_due_j ? jalaliDateToIso(ctx.form.task_due_j) : new Date(Date.now() + 86400000).toISOString();
        C.createTask(db, { title: `پیگیری معامله: ${deal.title}`, due_at: due, entity_type: 'deal', entity_id: id, assignee_id: deal.owner_id || user.id, notes: body.slice(0, 300) }, user.id);
      }
      return flashRedirect(ctx, `/crm/deals/${id}`, 'یادداشت ثبت شد.'), true;
    }
    if (action === 'delete' && req.method === 'POST') {
      if (!canManage) return ctx.errPage(403, 'دسترسی غیرمجاز', ''), true;
      C.deleteDeal(db, id);
      ctx.audit(db, { actor: user, action: 'crm.deal.delete', entityType: 'deal', entityId: id, ip: ctx.ip, importance: 'medium' });
      return flashRedirect(ctx, '/crm/deals', 'معامله حذف نرم شد.'), true;
    }
    const tasks = C.listTasks(db, { status: '', entityType: 'deal', entityId: id });
    const activities = C.listActivities(db, 'deal', id, 40);
    const stages = C.listStages(db, deal.pipeline_id);
    return page(200, `معامله: ${deal.title}`, VC.dealDetailPage({ deal, tasks, activities, stages, users, csrf, canManage, currency }), '/crm/deals'), true;
  }

  // ---------- وظایف ----------
  if (pathname === '/crm/tasks') {
    const status = q.status === undefined ? 'open' : String(q.status);
    const assignee = q.assignee ? Number(q.assignee) : null;
    const list = C.listTasks(db, { status, assigneeId: assignee });
    return page(200, 'وظایف', VC.tasksPage({ tasks: list, users, csrf, canManage, filters: { status, assignee: q.assignee || '' }, userId: user.id }), '/crm/tasks'), true;
  }
  if (pathname === '/crm/tasks/new' && req.method === 'POST') {
    if (!canManage) return ctx.errPage(403, 'دسترسی غیرمجاز', ''), true;
    try {
      const id = C.createTask(db, {
        ...ctx.form,
        due_at: ctx.form.due_j ? jalaliDateToIso(ctx.form.due_j) : null,
        assignee_id: ctx.form.assignee_id || user.id,
      }, user.id);
      ctx.audit(db, { actor: user, action: 'crm.task.create', entityType: 'task', entityId: id, ip: ctx.ip });
      await A.trigger(db, { entityType: 'task', event: 'created', entityId: id, actor: user });
      return flashRedirect(ctx, '/crm/tasks', 'وظیفه ایجاد شد.'), true;
    } catch (e) { return handleError(ctx, e, '/crm/tasks'), true; }
  }
  const taskMatch = pathname.match(/^\/crm\/tasks\/(\d+)\/(complete|delete)$/);
  if (taskMatch && req.method === 'POST') {
    const id = Number(taskMatch[1]);
    if (taskMatch[2] === 'complete') {
      const t = db.prepare('SELECT * FROM tasks WHERE id=? AND deleted_at IS NULL').get(id);
      if (!t) return ctx.errPage(404, 'وظیفه یافت نشد', ''), true;
      if (!canManage && t.assignee_id !== user.id) return ctx.errPage(403, 'دسترسی غیرمجاز', 'این وظیفه به شما واگذار نشده است.'), true;
      C.completeTask(db, id, user.id);
      await A.trigger(db, { entityType: 'task', event: 'completed', entityId: id, before: t, actor: user });
      return flashRedirect(ctx, '/crm/tasks', 'وظیفه انجام‌شده ثبت شد.'), true;
    }
    if (!canManage) return ctx.errPage(403, 'دسترسی غیرمجاز', ''), true;
    C.deleteTask(db, id);
    return flashRedirect(ctx, '/crm/tasks', 'وظیفه حذف شد.'), true;
  }

  // ---------- قیف فروش ----------
  if (pathname === '/crm/pipelines') {
    const stagesByPipeline = {};
    for (const p of pipelines) {
      stagesByPipeline[p.id] = db.prepare(`SELECT st.*,
        (SELECT COUNT(*) FROM deals d WHERE d.stage_id=st.id AND d.deleted_at IS NULL AND d.status='open') AS open_count,
        (SELECT COALESCE(SUM(d.amount),0) FROM deals d WHERE d.stage_id=st.id AND d.deleted_at IS NULL AND d.status='open') AS open_value
        FROM pipeline_stages st WHERE st.pipeline_id=? ORDER BY st.position`).all(p.id);
    }
    return page(200, 'قیف فروش', VC.pipelinesPage({ pipelines, stagesByPipeline, csrf, canManage, currency }), '/crm/pipelines'), true;
  }
  if (pathname === '/crm/pipelines/new' && req.method === 'POST') {
    if (!canManage) return ctx.errPage(403, 'دسترسی غیرمجاز', ''), true;
    const name = String(ctx.form.name || '').trim();
    if (name.length < 2) return flashRedirect(ctx, '/crm/pipelines', 'نام قیف لازم است.', 'err'), true;
    if (db.prepare('SELECT id FROM pipelines WHERE name=?').get(name)) return flashRedirect(ctx, '/crm/pipelines', 'قیفی با این نام وجود دارد.', 'err'), true;
    const id = C.ensurePipeline(db, { name, stages: ctx.form.with_default_stages ? C.DEFAULT_STAGES : [], makeDefault: !pipeline });
    ctx.audit(db, { actor: user, action: 'crm.pipeline.create', entityType: 'pipeline', entityId: id, ip: ctx.ip });
    return flashRedirect(ctx, '/crm/pipelines', 'قیف فروش ایجاد شد.'), true;
  }
  const pipeDefault = pathname.match(/^\/crm\/pipelines\/(\d+)\/default$/);
  if (pipeDefault && req.method === 'POST') {
    if (!canManage) return ctx.errPage(403, 'دسترسی غیرمجاز', ''), true;
    db.prepare('UPDATE pipelines SET is_default=0').run();
    db.prepare('UPDATE pipelines SET is_default=1 WHERE id=?').run(Number(pipeDefault[1]));
    return flashRedirect(ctx, '/crm/pipelines', 'قیف پیش‌فرض تغییر کرد.'), true;
  }
  const pipeStage = pathname.match(/^\/crm\/pipelines\/(\d+)\/stages\/new$/);
  if (pipeStage && req.method === 'POST') {
    if (!canManage) return ctx.errPage(403, 'دسترسی غیرمجاز', ''), true;
    const pid = Number(pipeStage[1]);
    const name = String(ctx.form.name || '').trim();
    if (!name) return flashRedirect(ctx, '/crm/pipelines', 'نام مرحله لازم است.', 'err'), true;
    try {
      const pos = db.prepare('SELECT COALESCE(MAX(position),0)+1 p FROM pipeline_stages WHERE pipeline_id=?').get(pid).p;
      db.prepare('INSERT INTO pipeline_stages(pipeline_id,name,position,probability,kind,color) VALUES(?,?,?,?,?,?)')
        .run(pid, name.slice(0, 60), pos, Math.max(0, Math.min(100, Number(ctx.form.probability) || 50)), 'open', '#0f766e');
      return flashRedirect(ctx, '/crm/pipelines', 'مرحله افزوده شد.'), true;
    } catch { return flashRedirect(ctx, '/crm/pipelines', 'این مرحله قبلاً در قیف وجود دارد.', 'err'), true; }
  }

  return ctx.errPage(404, 'صفحه یافت نشد', 'این نشانی در بخش CRM وجود ندارد.'), true;
}

// ================= اتوماسیون =================
export async function handleAutomationRoutes(ctx) {
  const { db, user, csrf, s, page, pathname, req, q, perm } = ctx;
  if (!pathname.startsWith('/automation')) return false;
  if (!perm('automation.manage')) { ctx.errPage(403, 'دسترسی غیرمجاز', 'مدیریت اتوماسیون فقط برای مدیر سامانه است.'); return true; }

  if (pathname === '/automation' && req.method === 'GET') {
    const workflows = A.listWorkflows(db);
    const stats = A.workflowStats(db);
    const existingTemplates = workflows.map(w => w.template_key).filter(Boolean);
    return page(200, 'اتوماسیون — ورک‌فلوها', VA.automationPage({ workflows, stats, existingTemplates, csrf, canManage: true }), '/automation'), true;
  }

  if (pathname === '/automation/runs') {
    const runs = A.listRuns(db, { workflowId: q.workflow ? Number(q.workflow) : null, status: String(q.status || ''), limit: 150 });
    return page(200, 'تاریخچه اجرای ورک‌فلوها', VA.runsPage({ runs, workflows: A.listWorkflows(db), filters: { workflow: q.workflow || '', status: q.status || '' }, csrf, canManage: true }), '/automation'), true;
  }

  if (pathname === '/automation/queue') {
    const status = ['pending', 'done', 'failed'].includes(String(q.status || '')) ? String(q.status) : 'pending';
    return page(200, 'صف تأخیر و تلاش مجدد',
      VA.queuePage({ items: A.listQueue(db, { status, limit: 200 }), stats: A.queueStats(db), status, csrf }), '/automation'), true;
  }
  const queueMatch = pathname.match(/^\/automation\/queue\/(\d+)\/(retry|cancel)$/);
  if (queueMatch) {
    const id = Number(queueMatch[1]);
    if (queueMatch[2] === 'retry') {
      A.retryQueueItem(db, id);
      ctx.audit(db, { actor: user, action: 'automation.queue.retry', entityType: 'workflow_queue', entityId: id, ip: ctx.ip });
      return flashRedirect(ctx, '/automation/queue', 'آیتم برای اجرای فوری آماده شد؛ با اجرای بعدی Cron اجرا می‌شود.'), true;
    }
    A.cancelQueueItem(db, id);
    ctx.audit(db, { actor: user, action: 'automation.queue.cancel', entityType: 'workflow_queue', entityId: id, ip: ctx.ip });
    return flashRedirect(ctx, '/automation/queue', 'آیتم صف لغو شد.'), true;
  }

  if (pathname === '/automation/new') {
    const entity = String(q.entity || 'lead');
    if (req.method === 'GET') {
      const stages = C.listStages(db, (C.defaultPipeline(db)?.id) || 0);
      return page(200, 'ورک‌فلو جدید', VA.workflowFormPage({ csrf, workflow: null, entity, users: teamUsers(db), stages, canManage: true }), '/automation'), true;
    }
    const v = A.validateWorkflowInput(ctx.form);
    if (v.error) {
      const stages = C.listStages(db, (C.defaultPipeline(db)?.id) || 0);
      return page(400, 'ورک‌فلو جدید', VA.workflowFormPage({
        csrf, workflow: { ...ctx.form, conditions_json: ctx.form.conditions_json, actions_json: ctx.form.actions_json, is_active: ctx.form.is_active ? 1 : 0 },
        entity: ctx.form.entity, users: teamUsers(db), stages, error: v.error, canManage: true,
      }), '/automation'), true;
    }
    const id = A.createWorkflow(db, v.workflow, user.id);
    ctx.audit(db, { actor: user, action: 'automation.workflow.create', entityType: 'workflow', entityId: id, ip: ctx.ip, importance: 'medium', after: { name: v.workflow.name, trigger: v.workflow.trigger_key } });
    return flashRedirect(ctx, `/automation/${id}`, 'ورک‌فلو ساخته شد.'), true;
  }

  const wfMatch = pathname.match(/^\/automation\/(\d+)(?:\/(edit|toggle|delete|test))?$/);
  if (wfMatch) {
    const id = Number(wfMatch[1]);
    const wf = db.prepare('SELECT * FROM workflows WHERE id=?').get(id);
    if (!wf) return ctx.errPage(404, 'ورک‌فلو یافت نشد', ''), true;
    const action = wfMatch[2];
    if (action === 'toggle' && req.method === 'POST') {
      db.prepare('UPDATE workflows SET is_active=?, updated_at=? WHERE id=?').run(wf.is_active ? 0 : 1, nowIso(), id);
      ctx.audit(db, { actor: user, action: 'automation.workflow.toggle', entityType: 'workflow', entityId: id, ip: ctx.ip, after: { is_active: wf.is_active ? 0 : 1 } });
      return flashRedirect(ctx, '/automation', wf.is_active ? 'ورک‌فلو خاموش شد.' : 'ورک‌فلو روشن شد.'), true;
    }
    if (action === 'delete' && req.method === 'POST') {
      db.prepare('DELETE FROM workflows WHERE id=?').run(id);
      db.prepare('UPDATE workflow_queue SET status=\'failed\', last_error=? WHERE workflow_id=? AND status=\'pending\'').run('ورک‌فلو حذف شد', id);
      ctx.audit(db, { actor: user, action: 'automation.workflow.delete', entityType: 'workflow', entityId: id, ip: ctx.ip, importance: 'medium' });
      return flashRedirect(ctx, '/automation', 'ورک‌فلو حذف شد.'), true;
    }
    if (action === 'edit') {
      const entity = String(q.entity || wf.entity);
      const stages = C.listStages(db, (C.defaultPipeline(db)?.id) || 0);
      if (req.method === 'GET') {
        return page(200, 'ویرایش ورک‌فلو', VA.workflowFormPage({ csrf, workflow: wf, entity, users: teamUsers(db), stages, canManage: true }), '/automation'), true;
      }
      const v = A.validateWorkflowInput(ctx.form);
      if (v.error) {
        return page(400, 'ویرایش ورک‌فلو', VA.workflowFormPage({
          csrf, workflow: { ...wf, ...ctx.form }, entity: ctx.form.entity || wf.entity,
          users: teamUsers(db), stages, error: v.error, canManage: true,
        }), '/automation'), true;
      }
      A.updateWorkflow(db, id, v.workflow);
      ctx.audit(db, { actor: user, action: 'automation.workflow.update', entityType: 'workflow', entityId: id, ip: ctx.ip, importance: 'medium' });
      return flashRedirect(ctx, `/automation/${id}`, 'ورک‌فلو ذخیره شد.'), true;
    }
    if (action === 'test' && req.method === 'POST') {
      const entityId = Number(ctx.form.entity_id);
      const entity = db.prepare(`SELECT id FROM ${TABLES[wf.entity]} WHERE id=?`).get(entityId);
      if (!entity) return flashRedirect(ctx, `/automation/${id}`, 'رکورد انتخاب‌شده معتبر نیست.', 'err'), true;
      const res = await A.dryRunWorkflow(db, wf, { entityType: wf.entity, entityId, actorId: user.id });
      ctx.audit(db, { actor: user, action: 'automation.workflow.test', entityType: 'workflow', entityId: id, ip: ctx.ip, after: { runId: res.runId, status: res.status } });
      return ctx.redirect(`/automation/runs?workflow=${id}`), true;
    }
    const runs = A.listRuns(db, { workflowId: id, limit: 50 });
    const samples = samplesFor(db, wf.entity);
    return page(200, `ورک‌فلو: ${wf.name}`, VA.workflowDetailPage({
      workflow: wf, runs, csrf, canManage: true, sampleEntities: samples,
      entityLabel: A.ENTITY_LABEL[wf.entity] || wf.entity,
    }), '/automation'), true;
  }

  const tplMatch = pathname.match(/^\/automation\/templates\/([a-z0-9_]+)$/);
  if (tplMatch && req.method === 'POST') {
    const tpl = A.TEMPLATES.find(t => t.key === tplMatch[1]);
    if (!tpl) return ctx.errPage(404, 'قالب یافت نشد', ''), true;
    if (db.prepare('SELECT id FROM workflows WHERE template_key=?').get(tpl.key)) {
      return flashRedirect(ctx, '/automation', 'این قالب قبلاً افزوده شده است.', 'err'), true;
    }
    const id = A.createWorkflow(db, A.templateToWorkflow(tpl), user.id);
    ctx.audit(db, { actor: user, action: 'automation.workflow.from_template', entityType: 'workflow', entityId: id, ip: ctx.ip, after: { template: tpl.key } });
    return flashRedirect(ctx, `/automation/${id}`, `ورک‌فلو «${tpl.name}» از قالب ساخته شد.`), true;
  }

  return ctx.errPage(404, 'صفحه یافت نشد', 'این نشانی در بخش اتوماسیون وجود ندارد.'), true;
}
