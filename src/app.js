import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { layout, flashHtml, csrfField } from './ui.js';
import * as V from './views.js';
import * as IV from './install-view.js';
import * as AV from './automation-view.js';
import * as TV from './todos-view.js';
import * as A from './automation.js';
import * as I from './install.js';
import { listCapabilities, isCapabilityEnabled, setCapability } from './capabilities.js';
import { esc, isEmail, normalizePhone, isMobile, encryptText, intIn, nowIso } from './util.js';
import { getSettings, setSetting, isInstalled } from './db.js';
import { hashPassword, verifyPassword, createSession, getSessionUser, destroySession, destroyAllSessions, csrfTokenFor, verifyCsrf, parseMultipart, validateUpload, hasPerm, canAccessCustomer, canAccessAnimal } from './security.js';
import { audit, notify } from './audit.js';
import { tehranParts, tehranDateStr, fmtJalali, digits, setDigitsMode, toFa, parseJalaliInput, jalaliInputValue, fromTehranDateTime, weekStartTehran, addDays, WEEKDAY_NAMES_FA } from './time.js';
import { gregorianToJalali, jalaliToGregorian, jalaliMonthStart, jalaliMonthLength, JALALI_MONTH_NAMES } from './jalali.js';
import * as B from './booking.js';
import * as BK from './backup.js';

const ROLE_HOME = { admin: '/admin', doctor: '/doctor', customer: '/customer', receptionist: '/admin/customers' };
const APPT_JOIN = `SELECT a.*, u.name AS doctor_name, c.name AS customer_name, an.name AS animal_name, an.species_id, an.is_visited AS animal_visited
  FROM appointments a JOIN users u ON u.id=a.doctor_id JOIN users c ON c.id=a.customer_id JOIN animals an ON an.id=a.animal_id`;

export function createApp({ db, dbPath }) {
  const dataDir = dbPath === ':memory:' ? process.cwd() : path.dirname(path.resolve(dbPath));
  const uploadsDir = path.join(dataDir, 'uploads');
  const backupsDir = path.join(dataDir, 'backups');
  fs.mkdirSync(uploadsDir, { recursive: true });
  fs.mkdirSync(backupsDir, { recursive: true });

  function settings() {
    const s = getSettings(db);
    if (!isCapabilityEnabled(db, 'white_label')) Object.assign(s, { app_name: 'سامانه مدیریت کلینیک دامپزشکی', primary_color: '#0f766e', logo_path: '', footer_text: '' });
    setDigitsMode(s.digits_mode);
    return s;
  }
  function todayTehran() { return tehranDateStr(new Date()); }
  function speciesList() { return db.prepare('SELECT * FROM species WHERE is_active=1 ORDER BY name').all(); }
  function breedsList() { return db.prepare('SELECT * FROM breeds WHERE is_active=1 ORDER BY name').all(); }
  function doctorsList() { return db.prepare("SELECT u.id,u.name,u.email,u.phone,u.is_active,p.specialty,p.visit_duration_min,p.break_min,p.bio FROM users u LEFT JOIN doctor_profiles p ON p.user_id=u.id WHERE u.role='doctor' AND u.deleted_at IS NULL ORDER BY u.name").all(); }
  function vaccineTypes() { return db.prepare('SELECT * FROM vaccine_types WHERE is_active=1 ORDER BY name').all(); }
  function animalEnriched(where = '', ...params) {
    return db.prepare(`SELECT an.*, sp.name AS species_name, br.name AS breed_name, cu.name AS customer_name
      FROM animals an LEFT JOIN species sp ON sp.id=an.species_id LEFT JOIN breeds br ON br.id=an.breed_id
      JOIN users cu ON cu.id=an.customer_id ${where}`).all(...params);
  }
  function apptsEnriched(where = '', ...params) { return db.prepare(`${APPT_JOIN} ${where}`).all(...params); }

  return async function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const pathname = url.pathname;
    const q = Object.fromEntries(url.searchParams);
    const ip = (req.headers['x-forwarded-for']?.split(',')[0] || req.socket.remoteAddress || '').trim();
    const s = settings();
    const cookies = Object.fromEntries(String(req.headers.cookie || '').split(';').map(c => c.trim().split('=').map(v => decodeURIComponent(v || ''))).filter(c => c[0]));
    const sessionToken = cookies.vc_session || '';
    let user = sessionToken ? getSessionUser(db, sessionToken) : null;
    const csrf = sessionToken ? csrfTokenFor(sessionToken) : '';
    const isSecure = req.headers['x-forwarded-proto'] === 'https' || process.env.COOKIE_SECURE === '1';

    const send = (status, body, headers = {}) => {
      res.writeHead(status, { 'Content-Type': headers['Content-Type'] || 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin', 'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self' 'unsafe-inline'", ...headers });
      res.end(body);
    };
    const redirect = (loc, extraHeaders = {}) => { res.writeHead(302, { Location: loc, ...extraHeaders }); res.end(); };
    const json = (status, obj) => send(status, JSON.stringify(obj), { 'Content-Type': 'application/json; charset=utf-8' });
    const page = (status, title, body, active = '') => {
      let notifCount = 0;
      if (user) notifCount = db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id=? AND is_read=0').get(user.id).c;
      send(status, layout({ settings: s, user, title, body, active, csrf, notificationsCount: notifCount, flash: flashHtml(q) }));
    };
    const errPage = (status, title, msg) => page(status, title, `<div class="card"><div class="alert alert-err" role="alert">${esc(msg)}</div><p><a class="btn secondary" href="${user ? ROLE_HOME[user.role] : '/login'}">بازگشت</a></p></div>`);

    // خواندن بدنه
    let form = {}, files = {}, rawBody = Buffer.alloc(0);
    if (['POST', 'PUT', 'DELETE'].includes(req.method)) {
      const chunks = []; let total = 0;
      for await (const ch of req) { total += ch.length; if (total > 8 * 1024 * 1024) { send(413, 'حجم درخواست بیش از حد مجاز است'); return; } chunks.push(ch); }
      rawBody = Buffer.concat(chunks);
      const ct = req.headers['content-type'] || '';
      try {
        if (ct.includes('multipart/form-data')) { const parsed = parseMultipart(rawBody, ct); form = parsed.fields; files = parsed.files; }
        else if (ct.includes('application/json')) { const j = JSON.parse(rawBody.toString() || '{}'); form = j; }
        else form = Object.fromEntries(new URLSearchParams(rawBody.toString()));
      } catch (e) { form = {}; }
    }
    // JSON API-like: فیلدهای آرایه‌ای (doctor_ids) از فرم تکراری
    const formMulti = (name) => {
      const vals = [];
      const raw = rawBody.toString();
      if (raw.includes(name + '=')) for (const v of new URLSearchParams(raw).getAll(name)) vals.push(v);
      if (form[name] !== undefined) vals.push(...[].concat(form[name]));
      return [...new Set(vals.map(String))];
    };

    const preCsrfOk = () => {
      const pre = cookies.vc_pre || '';
      if (!pre) return false;
      const expected = crypto.createHmac('sha256', process.env.APP_KEY || 'dev-only').update('pre:' + pre).digest('hex').slice(0, 48);
      const provided = String(form._csrf || '');
      return provided.length === expected.length && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(provided));
    };
    const setPreCookie = () => {
      const pre = crypto.randomBytes(16).toString('hex');
      const tok = crypto.createHmac('sha256', process.env.APP_KEY || 'dev-only').update('pre:' + pre).digest('hex').slice(0, 48);
      const secure = isSecure ? '; Secure' : '';
      return { cookie: `vc_pre=${pre}; HttpOnly; SameSite=Lax; Path=/` + secure, tok };
    };

    try {
      // ---------- مسیرهای عمومی ----------
      if (pathname === '/health') return json(200, { status: 'ok', installed: isInstalled(db) });
      if (pathname === '/brand/logo') {
        if (!isCapabilityEnabled(db, 'white_label')) return send(404, 'یافت نشد');
        const cur = getSettings(db);
        if (cur.logo_path) {
          const fp = path.join(uploadsDir, path.basename(cur.logo_path));
          if (fs.existsSync(fp)) { const ext = path.extname(fp).slice(1); res.writeHead(200, { 'Content-Type': ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg', 'Cache-Control': 'public, max-age=3600' }); return res.end(fs.readFileSync(fp)); }
        }
        return send(404, 'یافت نشد');
      }

      const installed = isInstalled(db);
      if (!installed && pathname !== '/install') return redirect('/install');
      if (pathname === '/install') {
        if (installed) return redirect(user ? ROLE_HOME[user.role] : '/login');
        const requestedStep = String(q.step || form.step || '').trim();
        const validStep = I.INSTALL_STEPS.includes(requestedStep);
        const preToken = (pre) => pre ? crypto.createHmac('sha256', process.env.APP_KEY || 'dev-only').update('pre:' + pre).digest('hex').slice(0, 48) : '';
        const renderInstall = (status, error = '', stepName = requestedStep) => {
          let csrf = preToken(cookies.vc_pre || '');
          if (req.method === 'GET') {
            const pre = setPreCookie();
            res.setHeader('Set-Cookie', pre.cookie);
            csrf = pre.tok;
          }
          const draft = I.getInstallDraft(db);
          const capabilities = listCapabilities(db).map(c => ({ ...c, enabled: c.is_core ? true : (draft.capabilities?.[c.key] ?? !!c.enabled) }));
          const viewStep = stepName === 'legacy' ? 'legacy' : (I.INSTALL_STEPS.includes(stepName) ? stepName : 'environment');
          return send(status, IV.installPage({
            settings: s, error, step: viewStep,
            draft, checks: I.environmentChecks(db, dbPath), capabilities, csrf,
          }));
        };
        if (req.method === 'GET') return renderInstall(200, '', validStep ? requestedStep : 'environment');
        if (req.method !== 'POST') return send(405, 'روش درخواست مجاز نیست');
        if (!preCsrfOk()) return send(403, 'توکن امنیتی فرم نامعتبر یا منقضی است؛ صفحه را تازه کنید.');

        if (requestedStep && !validStep) return renderInstall(400, 'مرحله نصب معتبر نیست.', 'environment');
        // قرارداد قدیمی: POST مستقیم با اطلاعات کلینیک و مدیر، نصب را کامل می‌کند.
        if (!requestedStep) {
          const clinicName = String(form.clinic_name || '').trim().slice(0, 120);
          const adminName = String(form.admin_name || '').trim().slice(0, 100);
          const adminEmail = String(form.admin_email || '').trim().toLowerCase();
          const pw = String(form.admin_password || ''), pw2 = String(form.admin_password2 || '');
          if (!clinicName || !adminName || !isEmail(adminEmail)) return renderInstall(400, 'نام کلینیک، نام مدیر و ایمیل معتبر لازم است.', 'legacy');
          if (pw.length < 8 || pw !== pw2) return renderInstall(400, 'رمز عبور حداقل ۸ حرف و تکرار آن باید یکسان باشد.', 'legacy');
          const draft = { ...I.getInstallDraft(db), clinic_name: clinicName, admin_name: adminName, admin_email: adminEmail, admin_password_hash: hashPassword(pw), seed_demo: !!form.seed_demo };
          try {
            const adminRow = I.completeInstall(db, draft, { ip });
            audit(db, { actor: adminRow, action: 'install.complete', entityType: 'clinic', entityId: 1, ip, importance: 'high', after: { clinicName } });
            return redirect('/login?ok=' + encodeURIComponent('نصب با موفقیت انجام شد. اکنون با حساب مدیر وارد شوید.'));
          } catch (e) { return renderInstall(400, e.message || 'نصب انجام نشد.', 'legacy'); }
        }

        let draft = I.getInstallDraft(db);
        if (requestedStep === 'environment') {
          const checks = I.environmentChecks(db, dbPath);
          if (checks.some(c => c.blocking && !c.ok)) return renderInstall(400, 'برخی پیش‌نیازهای محیط آماده نیستند.', 'environment');
          return redirect('/install?step=clinic');
        }
        if (requestedStep === 'clinic') {
          const clinicName = String(form.clinic_name || '').trim();
          if (!clinicName) return renderInstall(400, 'نام کلینیک لازم است.', 'clinic');
          draft = { ...draft, clinic_name: clinicName.slice(0, 120), clinic_phone: String(form.clinic_phone || '').trim().slice(0, 40), clinic_address: String(form.clinic_address || '').trim().slice(0, 300) };
          I.saveInstallDraft(db, draft);
          return redirect('/install?step=admin');
        }
        if (requestedStep === 'admin') {
          const adminName = String(form.admin_name || '').trim();
          const adminEmail = String(form.admin_email || '').trim().toLowerCase();
          const pw = String(form.admin_password || ''), pw2 = String(form.admin_password2 || '');
          if (!adminName || !isEmail(adminEmail)) return renderInstall(400, 'نام مدیر و ایمیل معتبر لازم است.', 'admin');
          if (pw.length < 8 || pw !== pw2) return renderInstall(400, 'رمز عبور حداقل ۸ حرف و تکرار آن باید یکسان باشد.', 'admin');
          draft = { ...draft, admin_name: adminName.slice(0, 100), admin_email: adminEmail, admin_password_hash: hashPassword(pw), seed_demo: form.seed_demo === '1' };
          I.saveInstallDraft(db, draft);
          return redirect('/install?step=capabilities');
        }
        if (requestedStep === 'capabilities') {
          const capabilities = { ...(draft.capabilities || {}) };
          for (const c of listCapabilities(db)) {
            const key = `capability_${c.key}`;
            if (!c.is_core && form[key] !== undefined) capabilities[c.key] = form[key] === '1' || form[key] === 'true';
          }
          I.saveInstallDraft(db, { ...draft, capabilities });
          return redirect('/install?step=confirm');
        }
        if (requestedStep === 'confirm') {
          if (!draft.clinic_name || !draft.admin_email || !draft.admin_password_hash) return redirect('/install?step=admin');
          try {
            const adminRow = I.completeInstall(db, draft, { ip });
            audit(db, { actor: adminRow, action: 'install.complete', entityType: 'clinic', entityId: 1, ip, importance: 'high', after: { clinicName: draft.clinic_name } });
            return redirect('/login?ok=' + encodeURIComponent('نصب با موفقیت انجام شد. اکنون با حساب مدیر وارد شوید.'));
          } catch (e) { return renderInstall(400, e.message || 'نصب انجام نشد.', 'confirm'); }
        }
      }

      if (pathname === '/login') {
        if (user) return redirect(ROLE_HOME[user.role]);
        const { cookie, tok } = setPreCookie();
        if (req.method === 'GET') {
          res.setHeader('Set-Cookie', cookie);
          const body = V.loginPage({ settings: s, error: q.err || '' }).replace('<form method="post" action="/login">', `<form method="post" action="/login"><input type="hidden" name="_csrf" value="${tok}">`);
          return send(200, body);
        }
        if (req.method === 'POST') {
          if (!preCsrfOk()) return send(403, 'توکن امنیتی فرم نامعتبر یا منقضی است؛ صفحه ورود را تازه کنید.');
          const email = String(form.email || '').trim().toLowerCase();
          const password = String(form.password || '');
          const row = db.prepare('SELECT * FROM users WHERE email=? AND deleted_at IS NULL').get(email);
          const maxFails = Number(s.max_failed_logins || 5), lockMin = Number(s.lockout_minutes || 15);
          const fail = async (msg) => send(401, V.loginPage({ settings: s, error: msg }).replace('<form method="post" action="/login">', `<form method="post" action="/login"><input type="hidden" name="_csrf" value="${crypto.createHmac('sha256', process.env.APP_KEY || 'dev-only').update('pre:' + (cookies.vc_pre || '')).digest('hex').slice(0, 48)}">`));
          if (!row || !row.is_active) {
            audit(db, { actor: null, action: 'login.failed', entityType: 'user', entityId: row?.id || null, ip, importance: 'high', after: { email } });
            return fail('ایمیل یا رمز عبور نادرست است.');
          }
          if (row.locked_until && new Date(row.locked_until) > new Date()) {
            audit(db, { actor: row, action: 'login.locked', entityType: 'user', entityId: row.id, ip, importance: 'high' });
            return fail('حساب شما به‌دلیل تلاش‌های ناموفق موقتاً قفل شده است. کمی بعد دوباره تلاش کنید.');
          }
          if (!verifyPassword(password, row.password_hash)) {
            const fails = (row.failed_logins || 0) + 1;
            const lockedUntil = fails >= maxFails ? new Date(Date.now() + lockMin * 60000).toISOString() : row.locked_until;
            db.prepare('UPDATE users SET failed_logins=?, locked_until=? WHERE id=?').run(fails, lockedUntil, row.id);
            audit(db, { actor: row, action: fails >= maxFails ? 'login.lockout' : 'login.failed', entityType: 'user', entityId: row.id, ip, importance: 'high', after: { fails } });
            return fail(fails >= maxFails ? 'حساب به‌دلیل تلاش‌های ناموفق قفل شد.' : 'ایمیل یا رمز عبور نادرست است.');
          }
          db.prepare('UPDATE users SET failed_logins=0, locked_until=NULL, last_login_at=?, last_login_ip=? WHERE id=?').run(new Date().toISOString(), ip, row.id);
          const lifetime = Number(s.session_lifetime_hours || 12);
          const token = createSession(db, row, { ip, userAgent: req.headers['user-agent'], lifetimeHours: lifetime });
          audit(db, { actor: row, action: 'login.success', entityType: 'user', entityId: row.id, ip });
          const secure = isSecure ? '; Secure' : '';
          res.setHeader('Set-Cookie', `vc_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${lifetime * 3600}${secure}`);
          return redirect(ROLE_HOME[row.role] || '/login');
        }
      }

      // ---------- احراز هویت برای همه مسیرهای دیگر ----------
      if (!user) {
        if (req.method === 'GET') return redirect('/login');
        return send(401, 'برای دسترسی باید وارد شوید.');
      }
      if (['POST', 'PUT', 'DELETE'].includes(req.method) && pathname !== '/logout') {
        if (!verifyCsrf(sessionToken, form._csrf)) return send(403, 'توکن امنیتی فرم نامعتبر است؛ صفحه را تازه کنید.');
      }
      const requireRole = (...roles) => roles.includes(user.role);
      const guard = (...roles) => { if (!requireRole(...roles)) { errPage(403, 'دسترسی غیرمجاز', 'نقش شما اجازه دسترسی به این بخش را ندارد.'); return false; } return true; };

      if (pathname === '/logout' && req.method === 'POST') {
        audit(db, { actor: user, action: 'logout', ip });
        destroySession(db, sessionToken);
        res.setHeader('Set-Cookie', 'vc_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
        return redirect('/login');
      }
      if (pathname === '/') return redirect(ROLE_HOME[user.role]);

      // کارهای ایجادشده توسط ورک‌فلو؛ هر کاربر فقط کارهای خودش را می‌بیند،
      // مدیر می‌تواند با ?all=1 همه کارها را مدیریت کند.
      if (pathname === '/todos' || pathname === '/todos/') {
        if (req.method !== 'GET') return send(405, 'روش درخواست مجاز نیست');
        const showAll = user.role === 'admin' && q.all === '1';
        const todos = showAll
          ? db.prepare('SELECT t.*, u.name AS assignee_name FROM todos t JOIN users u ON u.id=t.user_id ORDER BY t.status, t.due_at, t.id DESC').all()
          : db.prepare('SELECT t.*, u.name AS assignee_name FROM todos t JOIN users u ON u.id=t.user_id WHERE t.user_id=? ORDER BY t.status, t.due_at, t.id DESC').all(user.id);
        return page(200, showAll ? 'همه کارها' : 'کارهای من', TV.todosPage({ csrf, todos, showAll, canViewAll: user.role === 'admin' }), '/todos');
      }
      const todoMatch = pathname.match(/^\/todos\/(\d+)\/(complete|reopen)$/);
      if (todoMatch) {
        if (req.method !== 'POST') return send(405, 'روش درخواست مجاز نیست');
        const todoId = Number(todoMatch[1]);
        const todo = db.prepare('SELECT * FROM todos WHERE id=?').get(todoId);
        if (!todo) return errPage(404, 'کار یافت نشد', 'این کار وجود ندارد.');
        if (todo.user_id !== user.id && user.role !== 'admin') return errPage(403, 'دسترسی غیرمجاز', 'شما مجاز به تغییر این کار نیستید.');
        const done = todoMatch[2] === 'complete';
        db.prepare('UPDATE todos SET status=?, completed_at=? WHERE id=?').run(done ? 'done' : 'open', done ? nowIso() : null, todoId);
        audit(db, { actor: user, action: done ? 'todo.complete' : 'todo.reopen', entityType: 'todo', entityId: todoId, ip, after: { status: done ? 'done' : 'open' } });
        return redirect('/todos?ok=' + encodeURIComponent(done ? 'کار تکمیل شد.' : 'کار به وضعیت باز برگشت.'));
      }

      // عکس حیوان (کنترل‌شده با مجوز مالکیت/ارتباط)
      const photoMatch = pathname.match(/^\/animals\/(\d+)\/photo$/);
      if (photoMatch && req.method === 'GET') {
        const animal = db.prepare('SELECT * FROM animals WHERE id=? AND deleted_at IS NULL').get(Number(photoMatch[1]));
        if (!animal || !canAccessAnimal(user, animal, db)) return send(404, 'یافت نشد');
        if (!animal.photo_path) return send(404, 'تصویری ندارد');
        const fp = path.join(uploadsDir, path.basename(animal.photo_path));
        if (!fs.existsSync(fp)) return send(404, 'فایل یافت نشد');
        const ext = path.extname(fp).slice(1).toLowerCase();
        res.writeHead(200, { 'Content-Type': ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
        return res.end(fs.readFileSync(fp));
      }

      // حساب کاربری
      if (pathname === '/profile') return page(200, 'حساب من', V.profilePage({ csrf, user }), '/profile');
      if (pathname === '/profile/password' && req.method === 'POST') {
        if (!verifyPassword(form.current_password || '', user.password_hash)) return page(400, 'حساب من', V.profilePage({ csrf, user, error: 'رمز عبور فعلی نادرست است.' }));
        if (!form.new_password || form.new_password.length < 8 || form.new_password !== form.new_password2) return page(400, 'حساب من', V.profilePage({ csrf, user, error: 'رمز جدید حداقل ۸ حرف و تکرار آن باید یکسان باشد.' }));
        db.prepare('UPDATE users SET password_hash=?, updated_at=? WHERE id=?').run(hashPassword(form.new_password), nowIso(), user.id);
        if (form.logout_all) destroyAllSessions(db, user.id, sessionToken);
        audit(db, { actor: user, action: 'user.password_change', entityType: 'user', entityId: user.id, ip, importance: 'high' });
        return redirect('/profile?ok=' + encodeURIComponent('رمز عبور با موفقیت تغییر کرد.'));
      }

      // ---------- helpers دامنه ----------
      const getAnimalVisible = (id) => {
        const a = animalEnriched('WHERE an.id=? AND an.deleted_at IS NULL', Number(id))[0];
        if (!a || !canAccessAnimal(user, a, db)) return null;
        return a;
      };
      const savePhoto = (file) => {
        const v = validateUpload(file);
        if (!v.ok) return v;
        fs.writeFileSync(path.join(uploadsDir, v.name), file.data);
        return { ...v, path: v.name };
      };
      function handleAnimalCreate(customerId, actorRole) {
        const name = String(form.name || '').trim();
        if (!name || name.length > 80) throw new Error('نام حیوان لازم است (حداکثر ۸۰ حرف).');
        const speciesId = form.species_id ? Number(form.species_id) : null;
        const breedId = form.breed_id ? Number(form.breed_id) : null;
        if (speciesId && !db.prepare('SELECT id FROM species WHERE id=?').get(speciesId)) throw new Error('گونه انتخاب‌شده معتبر نیست.');
        if (breedId) {
          const br = db.prepare('SELECT * FROM breeds WHERE id=?').get(breedId);
          if (!br || (speciesId && br.species_id !== speciesId)) throw new Error('نژاد انتخاب‌شده معتبر نیست.');
        }
        if (actorRole === 'customer') {
          const cap = Number(s.unvisited_animals_cap || 3);
          const cnt = db.prepare('SELECT COUNT(*) c FROM animals WHERE customer_id=? AND deleted_at IS NULL AND is_visited=0').get(customerId).c;
          if (cnt >= cap) throw new Error(`سقف حیوان ویزیت‌نشده شما (${cap} حیوان) تکمیل شده است. پس از ویزیت اولین حیوان توسط پزشک می‌توانید حیوان جدید اضافه کنید.`);
        }
        let photoPath = null;
        if (files.photo?.data?.length) { const v = savePhoto(files.photo); if (!v.ok) throw new Error(v.error); photoPath = v.path; }
        const birth = form.birth_date && /^\d{4}-\d{2}-\d{2}$/.test(form.birth_date) ? form.birth_date : null;
        const info = db.prepare(`INSERT INTO animals(customer_id,name,species_id,species_text,breed_id,breed_text,sex,birth_date,weight_kg,color,microchip,allergies,notes,photo_path,created_by)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
          .run(customerId, name, speciesId, String(form.species_text || speciesId ? '' : (form.species_text || '')).slice(0, 80), breedId, String(form.breed_text || '').slice(0, 80),
            ['male', 'female'].includes(form.sex) ? form.sex : '', birth, form.weight_kg ? Math.min(500, Math.max(0, Number(form.weight_kg) || 0)) : null,
            String(form.color || '').slice(0, 60), String(form.microchip || '').slice(0, 40), String(form.allergies || '').slice(0, 200), String(form.notes || '').slice(0, 1000), photoPath, user.id);
        const id = Number(info.lastInsertRowid);
        audit(db, { actor: user, action: 'animal.create', entityType: 'animal', entityId: id, ip, after: { name, customerId } });
        A.emitEvent(db, 'animal.created', { animalId: id, customerId }, { actor: user, ip }).catch(() => {});
        return id;
      }
      function handleAnimalUpdate(animal) {
        const name = String(form.name || animal.name).trim();
        if (!name) throw new Error('نام حیوان لازم است.');
        let photoPath = animal.photo_path;
        if (files.photo?.data?.length) {
          const v = savePhoto(files.photo); if (!v.ok) throw new Error(v.error);
          if (photoPath) { try { fs.rmSync(path.join(uploadsDir, path.basename(photoPath))); } catch {} }
          photoPath = v.path;
        }
        db.prepare(`UPDATE animals SET name=?, species_id=?, breed_text=?, sex=?, birth_date=?, weight_kg=?, color=?, microchip=?, allergies=?, notes=?, photo_path=?, updated_at=? WHERE id=?`)
          .run(name, form.species_id ? Number(form.species_id) : animal.species_id, String(form.breed_text || '').slice(0, 80),
            ['male', 'female'].includes(form.sex) ? form.sex : animal.sex || '', form.birth_date || animal.birth_date,
            form.weight_kg === '' ? null : Number(form.weight_kg) || null, String(form.color || '').slice(0, 60), String(form.microchip || '').slice(0, 40),
            String(form.allergies || '').slice(0, 200), String(form.notes || '').slice(0, 1000), photoPath, nowIso(), animal.id);
        audit(db, { actor: user, action: 'animal.update', entityType: 'animal', entityId: animal.id, ip });
      }
      function animalFormErrorRedirect(backPath, message, modalId) {
        return redirect(`${backPath}?err=${encodeURIComponent(message)}&modal=${encodeURIComponent(modalId)}`);
      }

      // نگهبان پیشوند پنل‌ها: هر نقش فقط پنل خودش (پذیرش: فقط /admin/* محدودشده در هندلرها)
      const panelFor = pathname.startsWith('/admin') ? ['admin', 'receptionist'] : pathname.startsWith('/doctor') ? ['doctor'] : pathname.startsWith('/customer') ? ['customer'] : null;
      if (panelFor && !panelFor.includes(user.role)) return errPage(403, 'دسترسی غیرمجاز', 'نقش شما اجازه دسترسی به این پنل را ندارد.');

      // ================= مشتری: پنل مشتری =================
      if (user.role === 'customer') {
        if ((pathname.startsWith('/customer/book') || pathname.startsWith('/customer/appointments')) && (!isCapabilityEnabled(db, 'appointments') || (pathname.startsWith('/customer/book') && !isCapabilityEnabled(db, 'online_booking')))) return errPage(404, 'ماژول غیرفعال است', 'این بخش به‌دلیل تنظیمات قابلیت غیرفعال شده است.');
        if (pathname.startsWith('/customer/notifications') && !isCapabilityEnabled(db, 'notifications')) return errPage(404, 'ماژول غیرفعال است', 'اعلان‌های درون‌سامانه‌ای غیرفعال هستند.');
        const custAnimals = () => animalEnriched('WHERE an.customer_id=? AND an.deleted_at IS NULL ORDER BY an.is_visited, an.id DESC', user.id);
        if (pathname === '/customer' || pathname === '/customer/') {
          const upcoming = apptsEnriched(`WHERE a.customer_id=? AND a.status IN ('pending','confirmed') AND a.starts_at >= ? ORDER BY a.starts_at ASC LIMIT 20`, user.id, new Date().toISOString());
          const today = todayTehran();
          let due = [];
          const insRows = db.prepare(`SELECT i.expires_on AS due, an.name AS animal_name, i.kind, i.provider FROM insurances i JOIN animals an ON an.id=i.animal_id WHERE an.customer_id=? AND an.deleted_at IS NULL AND i.expires_on IS NOT NULL`).all(user.id);
          for (const r of insRows) { if (r.due >= today && r.due <= addDays(today, 30)) due.push({ animal_name: r.animal_name, title: (r.kind === 'passport' ? 'شناسنامه دامی' : 'بیمه') + ' ' + (r.provider || ''), due: r.due }); }
          const srows = db.prepare(`SELECT a.starts_at AS due_at, an.name AS animal_name, vt.name AS vname FROM appointments a JOIN animals an ON an.id=a.animal_id LEFT JOIN vaccine_types vt ON vt.id=a.vaccine_type_id
            WHERE a.customer_id=? AND a.series_id IS NOT NULL AND a.status IN ('pending','confirmed') AND a.starts_at >= ? ORDER BY a.starts_at ASC LIMIT 10`).all(user.id, new Date().toISOString());
          for (const r of srows) due.push({ animal_name: r.animal_name, title: 'واکسن دوره‌ای ' + (r.vname || ''), due: tehranDateStr(new Date(r.due_at)) });
          const notifications = db.prepare('SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 5').all(user.id);
          return page(200, 'داشبورد من', V.customerDashboard({ upcoming, animals: custAnimals(), dueVaccines: due, notifications }), '/customer');
        }
        if (pathname === '/customer/animals') {
          const err = q.err ? `<div class="alert alert-err" role="alert">${esc(q.err)}</div>` : '';
          const autoOpen = q.modal ? `<script>document.getElementById('${esc(q.modal)}')?.classList.add('open')</script>` : '';
          const body = `${err}<div class="card"><div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;align-items:center">
            <h2 class="section" style="margin:0">🐾 حیوانات من</h2>
            <button type="button" class="btn" data-open-modal="add-animal-modal">+ افزودن حیوان</button></div>
            <p class="hint">حیوان ویزیت‌نشده با کادر نارنجی مشخص است. سقف حیوان ویزیت‌نشده: ${digits(s.unvisited_animals_cap || 3)} حیوان.</p>
            ${custAnimals().length ? `<div class="grid grid-3" style="margin-top:12px">${custAnimals().map(a => V.animalCard(a, { detailHref: `/customer/animals/${a.id}`, canEdit: true, editModalId: `edit-animal-${a.id}` })).join('')}</div>` : V.emptyState ? '' : ''}
            ${custAnimals().length ? '' : `<div class="empty"><div class="empty-icon">🐾</div><strong>هنوز حیوانی ثبت نکرده‌اید</strong><p>با دکمه «افزودن حیوان» شروع کنید.</p></div>`}
            </div>
            ${custAnimals().map(a => V.animalModal({ id: `edit-animal-${a.id}`, title: `ویرایش ${a.name}`, csrf, action: `/customer/animals/${a.id}/edit`, animal: a, speciesList: speciesList(), breedsList: breedsList() })).join('')}
            ${V.animalModal({ id: 'add-animal-modal', title: 'افزودن حیوان جدید', csrf, action: '/customer/animals/new', speciesList: speciesList(), breedsList: breedsList(), error: q.modal === 'add-animal-modal' ? (q.err || '') : '' })}
            ${autoOpen}`;
          return page(200, 'حیوانات من', body, '/customer/animals');
        }
        if (pathname === '/customer/animals/new' && req.method === 'POST') {
          try { handleAnimalCreate(user.id, 'customer'); return redirect('/customer/animals?ok=' + encodeURIComponent('حیوان جدید ثبت شد.')); }
          catch (e) { return animalFormErrorRedirect('/customer/animals', e.message, 'add-animal-modal'); }
        }
        const custAnimalMatch = pathname.match(/^\/customer\/animals\/(\d+)(?:\/(edit|delete))?$/);
        if (custAnimalMatch) {
          const a = getAnimalVisible(Number(custAnimalMatch[1]));
          if (!a) return errPage(404, 'حیوان یافت نشد', 'این حیوان یافت نشد یا دسترسی شما مجاز نیست.');
          if (custAnimalMatch[2] === 'edit' && req.method === 'POST') {
            try { handleAnimalUpdate(a); return redirect(`/customer/animals/${a.id}?ok=` + encodeURIComponent('تغییرات حیوان ذخیره شد.')); }
            catch (e) { return redirect(`/customer/animals/${a.id}?err=${encodeURIComponent(e.message)}`); }
          }
          if (custAnimalMatch[2] === 'delete' && req.method === 'POST') {
            db.prepare('UPDATE animals SET deleted_at=? WHERE id=?').run(nowIso(), a.id);
            audit(db, { actor: user, action: 'animal.delete', entityType: 'animal', entityId: a.id, ip, importance: 'medium' });
            return redirect('/customer/animals?ok=' + encodeURIComponent('حیوان حذف شد (حذف نرم؛ در سوابق کلینیک می‌ماند).'));
          }
          const records = db.prepare(`SELECT mr.*, u.name AS doctor_name FROM medical_records mr JOIN users u ON u.id=mr.doctor_id WHERE mr.animal_id=? AND mr.deleted_at IS NULL ORDER BY mr.visit_at DESC`).all(a.id);
          const ins = db.prepare('SELECT * FROM insurances WHERE animal_id=? ORDER BY expires_on DESC').all(a.id);
          const appts = apptsEnriched('WHERE a.animal_id=? AND a.deleted_at IS NULL ORDER BY a.starts_at DESC LIMIT 20', a.id);
          const body = `${V.animalDetail({ animal: a, insurances: ins, records, appointments: appts, csrf, canEditMedical: false, medicalEnabled: isCapabilityEnabled(db, 'medical_records') })}
            <div class="card"><div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn secondary" data-open-modal="edit-animal-${a.id}">ویرایش مشخصات</button>
            <form method="post" action="/customer/animals/${a.id}/delete" onsubmit="return confirm('این حیوان حذف شود؟ سوابق پزشکی آن در کلینیک می‌ماند.')">${csrfField(csrf)}<button class="btn danger" type="submit">حذف حیوان</button></form>
            </div></div>
            ${V.animalModal({ id: `edit-animal-${a.id}`, title: `ویرایش ${a.name}`, csrf, action: `/customer/animals/${a.id}/edit`, animal: a, speciesList: speciesList() })}`;
          return page(200, `پرونده ${a.name}`, body, '/customer/animals');
        }
        if (pathname === '/customer/book') {
          const opts = { actor: user, allowedAnimals: custAnimals(), doctors: doctorsList().filter(d => d.is_active), baseAction: '/customer/book' };
          if (req.method === 'POST') return bookingPost(opts);
          return page(200, 'رزرو نوبت', bookingPageGet(opts), '/customer/book');
        }
        if (pathname === '/customer/appointments') {
          const appts = apptsEnriched('WHERE a.customer_id=? AND a.deleted_at IS NULL ORDER BY a.starts_at DESC LIMIT 100', user.id);
          const body = `<div class="card"><h2 class="section">🗓️ نوبت‌های من</h2>${V.apptTable(appts, { showActions: false })}
          ${appts.filter(a => ['pending', 'confirmed'].includes(a.status)).map(a => `<form method="post" action="/customer/appointments/${a.id}/cancel" style="margin:6px 0" onsubmit="return confirm('این نوبت لغو شود؟')">${csrfField(csrf)}<span class="hint">${esc(fmtJalali(a.starts_at, { withTime: true }))} — ${esc(a.animal_name)}: </span><button class="btn small danger" type="submit">لغو نوبت</button></form>`).join('')}
          </div>`;
          return page(200, 'نوبت‌های من', body, '/customer/appointments');
        }
        const custCancel = pathname.match(/^\/customer\/appointments\/(\d+)\/cancel$/);
        if (custCancel && req.method === 'POST') {
          try { B.transitionAppointment(db, s, { actor: user, appointmentId: Number(custCancel[1]), to: 'cancelled', reason: String(form.reason || 'لغو توسط مشتری'), ip }); return redirect('/customer/appointments?ok=' + encodeURIComponent('نوبت لغو شد.')); }
          catch (e) { return redirect(`/customer/appointments?err=${encodeURIComponent(e.message)}`); }
        }
        if (pathname === '/customer/notifications') {
          const items = db.prepare('SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 50').all(user.id);
          return page(200, 'اعلان‌ها', V.notificationsPage({ items, csrf }), '/customer/notifications');
        }
        if (pathname === '/customer/notifications/read' && req.method === 'POST') {
          db.prepare('UPDATE notifications SET is_read=1 WHERE user_id=?').run(user.id);
          return redirect('/customer/notifications?ok=' + encodeURIComponent('همه اعلان‌ها خوانده‌شده علامت خورد.'));
        }
        const seriesCancelC = pathname.match(/^\/series\/(\d+)\/cancel$/);
        if (seriesCancelC && req.method === 'POST') return handleSeriesCancel(Number(seriesCancelC[1]));
        return errPage(404, 'صفحه یافت نشد', 'این نشانی در پنل مشتری وجود ندارد.');
      }

      // ================= پزشک =================
      if (user.role === 'doctor') {
        if (/^\/doctor\/(calendar|week|day|appointments|book)(?:\/|$)/.test(pathname) && !isCapabilityEnabled(db, 'appointments')) return errPage(404, 'ماژول غیرفعال است', 'ماژول نوبت‌دهی غیرفعال است.');
        if (pathname.endsWith('/medical') && !isCapabilityEnabled(db, 'medical_records')) return errPage(404, 'ماژول غیرفعال است', 'ثبت پرونده پزشکی غیرفعال است.');
        if (pathname === '/doctor' || pathname === '/doctor/') {
          const today = todayTehran();
          const rows = apptsEnriched('WHERE a.doctor_id=? AND a.deleted_at IS NULL ORDER BY a.starts_at ASC', user.id);
          const todayAppts = rows.filter(a => tehranDateStr(new Date(a.starts_at)) === today && a.status !== 'cancelled');
          const pending = rows.filter(a => a.status === 'pending' && new Date(a.starts_at) >= new Date());
          const totalPatients = db.prepare(`SELECT COUNT(*) c FROM animals an JOIN doctor_customers dc ON dc.customer_id=an.customer_id WHERE dc.doctor_id=? AND an.deleted_at IS NULL`).get(user.id).c;
          return page(200, 'داشبورد من', V.doctorDashboard({ todayAppts, pending, totalPatients }) + autoTransitionScripts(), '/doctor');
        }
        if (pathname === '/doctor/calendar') return renderCalendar({ role: 'doctor' });
        if (pathname === '/doctor/week') return renderWeek({ role: 'doctor' });
        const doctorDay = pathname.match(/^\/doctor\/day$/);
        if (doctorDay) return renderDay({ role: 'doctor' });
        if (pathname === '/doctor/appointments') {
          const status = q.status || '';
          const appts = apptsEnriched(`WHERE a.doctor_id=? AND a.deleted_at IS NULL ${status ? 'AND a.status=?' : ''} ORDER BY a.starts_at DESC LIMIT 200`, ...(status ? [user.id, status] : [user.id]));
          const body2 = `<div class="card"><h2 class="section">🗓️ نوبت‌های من</h2>
          <form method="get" action="/doctor/appointments" class="toolbar"><label class="field"><span>وضعیت</span><select name="status">
          <option value="">همه وضعیت‌ها</option>${['pending', 'confirmed', 'done', 'cancelled', 'no_show'].map(st => `<option value="${st}" ${status === st ? 'selected' : ''}>${{ pending: 'در انتظار تأیید', confirmed: 'تأییدشده', done: 'انجام‌شده', cancelled: 'لغوشده', no_show: 'عدم حضور' }[st]}</option>`).join('')}
          </select></label><button class="btn" type="submit">فیلتر</button></form>
          ${V.apptTable(appts, { showActions: true, csrf, basePath: '/doctor' })}</div>`;
          return page(200, 'نوبت‌های من', body2, '/doctor/appointments');
        }
        const docTrans = pathname.match(/^\/doctor\/appointments\/(\d+)\/transition$/);
        if (docTrans && req.method === 'POST') {
          try { B.transitionAppointment(db, s, { actor: user, appointmentId: Number(docTrans[1]), to: String(form.to || ''), reason: String(form.reason || ''), ip }); return redirect(backOr('/doctor/appointments') + '?ok=' + encodeURIComponent('وضعیت نوبت به‌روز شد.')); }
          catch (e) { return redirect(`/doctor/appointments?err=${encodeURIComponent(e.message)}`); }
        }
        if (pathname === '/doctor/book') {
          const assigned = db.prepare(`SELECT DISTINCT cu.* FROM users cu JOIN doctor_customers dc ON dc.customer_id=cu.id WHERE dc.doctor_id=? AND cu.role='customer' AND cu.deleted_at IS NULL ORDER BY cu.name`).all(user.id);
          const animals = [];
          for (const c of assigned) for (const a of animalEnriched('WHERE an.customer_id=? AND an.deleted_at IS NULL AND an.is_visited IS NOT NULL', c.id)) animals.push(a);
          const opts = { actor: user, allowedAnimals: animals, doctors: doctorsList().filter(d => d.id === user.id || d.is_active), baseAction: '/doctor/book' };
          if (req.method === 'POST') return bookingPost(opts);
          return page(200, 'ثبت نوبت برای بیمار', bookingPageGet(opts), '/doctor/book');
        }
        if (pathname === '/doctor/patients') {
          const assigned = db.prepare(`SELECT cu.* FROM users cu JOIN doctor_customers dc ON dc.customer_id=cu.id WHERE dc.doctor_id=? AND cu.role='customer' AND cu.deleted_at IS NULL ORDER BY cu.name`).all(user.id)
            .map(c => ({ ...c, animals: animalEnriched('WHERE an.customer_id=? AND an.deleted_at IS NULL ORDER BY an.id DESC', c.id) }));
          return page(200, 'بیماران من', V.patientsPage({ customers: assigned }), '/doctor/patients');
        }
        const docAnimal = pathname.match(/^\/doctor\/animals\/(\d+)(?:\/medical)?$/);
        if (docAnimal) {
          const a = getAnimalVisible(Number(docAnimal[1]));
          if (!a) return errPage(404, 'پرونده یافت نشد', 'این حیوان در دامنه دسترسی شما نیست.');
          if (pathname.endsWith('/medical') && req.method === 'POST') {
            const title = String(form.title || '').trim();
            if (!title) return page(400, 'ثبت ویزیت', V.medicalRecordForm({ csrf, animalId: a.id, catalog: db.prepare('SELECT * FROM diagnosis_catalog ORDER BY title').all(), error: 'عنوان ویزیت/تشخیص لازم است.' }));
            let visitAt = form.visit_at ? new Date(form.visit_at) : new Date();
            if (isNaN(visitAt)) visitAt = new Date();
            const catalogId = form.catalog_id ? Number(form.catalog_id) : null;
            const info = db.prepare(`INSERT INTO medical_records(animal_id,doctor_id,catalog_id,title,symptoms,diagnosis,treatment,prescription,follow_up,visit_at,created_by)
              VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(a.id, user.id, catalogId, title.slice(0, 150), String(form.symptoms || '').slice(0, 1000), String(form.diagnosis || '').slice(0, 1500), String(form.treatment || '').slice(0, 1500), String(form.prescription || '').slice(0, 1500), String(form.follow_up || '').slice(0, 1000), visitAt.toISOString(), user.id);
            const recId = Number(info.lastInsertRowid);
            const wasVisited = a.is_visited;
            db.prepare(`UPDATE animals SET is_visited=1, last_visit_at=?, updated_at=? WHERE id=?`).run(visitAt.toISOString(), nowIso(), a.id);
            audit(db, { actor: user, action: 'medical.create', entityType: 'medical_record', entityId: recId, ip, importance: 'medium', after: { animalId: a.id, title, firstVisit: !wasVisited } });
            notify(db, a.customer_id, 'ویزیت جدید ثبت شد', `برای «${a.name}» ویزیت جدید توسط دکتر ${user.name} ثبت شد${wasVisited ? '' : ' و وضعیت حیوان به ویزیت‌شده تغییر کرد'}.`);
            A.emitEvent(db, 'medical.created', { medicalId: recId, animalId: a.id, doctorId: user.id, firstVisit: !wasVisited }, { actor: user, ip }).catch(() => {});
            if (!wasVisited) A.emitEvent(db, 'animal.visited', { animalId: a.id, customerId: a.customer_id, doctorId: user.id, firstVisit: true }, { actor: user, ip }).catch(() => {});
            return redirect(`/doctor/animals/${a.id}?ok=` + encodeURIComponent('ویزیت در پرونده ثبت شد.'));
          }
          const records = db.prepare(`SELECT mr.*, u.name AS doctor_name FROM medical_records mr JOIN users u ON u.id=mr.doctor_id WHERE mr.animal_id=? AND mr.deleted_at IS NULL ORDER BY mr.visit_at DESC`).all(a.id);
          const ins = db.prepare('SELECT * FROM insurances WHERE animal_id=? ORDER BY expires_on DESC').all(a.id);
          const appts = apptsEnriched('WHERE a.animal_id=? AND a.deleted_at IS NULL ORDER BY a.starts_at DESC LIMIT 20', a.id);
          const body = `${V.animalDetail({ animal: a, insurances: ins, records, appointments: appts, csrf, canEditMedical: true, medicalEnabled: isCapabilityEnabled(db, 'medical_records') })}
            ${isCapabilityEnabled(db, 'medical_records') ? V.medicalRecordForm({ csrf, animalId: a.id, catalog: db.prepare('SELECT * FROM diagnosis_catalog ORDER BY title').all() }) : ''}`;
          return page(200, `پرونده ${a.name}`, body, '/doctor/patients');
        }
        if (pathname === '/doctor/schedule') {
          const profile = B.getDoctorProfile(db, user.id);
          const schedules = B.getSchedules(db, user.id);
          return page(200, 'برنامه کاری من', V.doctorSchedulePage({ csrf, profile, schedules }), '/doctor/schedule');
        }
        if (pathname === '/doctor/schedule/profile' && req.method === 'POST') {
          const dur = intIn(form.visit_duration_min, 10, 120, 30), brk = intIn(form.break_min, 0, 60, 5);
          db.prepare(`INSERT INTO doctor_profiles(user_id,specialty,bio,visit_duration_min,break_min) VALUES(?,?,?,?,?)
            ON CONFLICT(user_id) DO UPDATE SET visit_duration_min=excluded.visit_duration_min, break_min=excluded.break_min, specialty=excluded.specialty, bio=excluded.bio`)
            .run(user.id, String(form.specialty || '').slice(0, 100), String(form.bio || '').slice(0, 800), dur, brk);
          audit(db, { actor: user, action: 'doctor.schedule.profile', entityType: 'doctor', entityId: user.id, ip, after: { dur, brk } });
          return redirect('/doctor/schedule?ok=' + encodeURIComponent('مدت ویزیت و استراحت ذخیره شد.'));
        }
        const schedNew = pathname === '/doctor/schedule/new' && req.method === 'POST';
        const schedDel = pathname.match(/^\/doctor\/schedule\/(\d+)\/delete$/);
        if (schedNew || (schedDel && req.method === 'POST')) {
          if (schedNew) addSchedule(user.id);
          else db.prepare('DELETE FROM doctor_schedules WHERE id=? AND doctor_id=?').run(Number(schedDel[1]), user.id);
          return redirect('/doctor/schedule?ok=' + encodeURIComponent('برنامه کاری به‌روز شد.'));
        }
        if (pathname === '/doctor/audit') {
          const logs = db.prepare('SELECT * FROM audit_logs WHERE actor_id=? ORDER BY id DESC LIMIT 200').all(user.id);
          return page(200, 'فعالیت‌های من', V.myAuditPage({ logs }), '/doctor/audit');
        }
        const seriesCancelD = pathname.match(/^\/series\/(\d+)\/cancel$/);
        if (seriesCancelD && req.method === 'POST') return handleSeriesCancel(Number(seriesCancelD[1]));
        return errPage(404, 'صفحه یافت نشد', 'این نشانی در پنل پزشک وجود ندارد.');
      }

      // ================= مدیر و پذیرش =================
      if (user.role === 'admin' || user.role === 'receptionist') {
        const isAdmin = user.role === 'admin';
        if (/^\/admin\/(calendar|week|day|book|appointments)(?:\/|$)/.test(pathname) && !isCapabilityEnabled(db, 'appointments')) return errPage(404, 'ماژول غیرفعال است', 'ماژول نوبت‌دهی غیرفعال است.');
        if (pathname.startsWith('/series/') && !isCapabilityEnabled(db, 'vaccine_series')) return errPage(404, 'ماژول غیرفعال است', 'سری واکسن غیرفعال است.');

        // قابلیت‌ها و اتوماتیک‌سازی فقط با permission سمت سرور قابل مدیریت‌اند.
        if (pathname === '/admin/capabilities') {
          if (!hasPerm(user, 'capabilities.manage')) return errPage(403, 'دسترسی غیرمجاز', 'مدیریت قابلیت‌ها فقط برای مدیر کلینیک است.');
          if (req.method === 'POST') {
            let changed = 0;
            for (const c of listCapabilities(db)) {
              const key = `capability_${c.key}`;
              if (!c.is_core && form[key] !== undefined) {
                if (setCapability(db, c.key, form[key] === '1' || form[key] === 'true', user)) changed++;
              }
            }
            audit(db, { actor: user, action: 'capabilities.update', entityType: 'capabilities', ip, importance: 'high', after: { changed } });
            return redirect('/admin/capabilities?ok=' + encodeURIComponent('قابلیت‌ها ذخیره شد.'));
          }
          if (req.method !== 'GET') return send(405, 'روش درخواست مجاز نیست');
          return page(200, 'قابلیت‌های سامانه', AV.capabilitiesPage({ csrf, capabilities: listCapabilities(db) }), '/admin/capabilities');
        }

        if (pathname === '/admin/automation' || pathname === '/admin/automation/') {
          if (!hasPerm(user, 'automation.manage')) return errPage(403, 'دسترسی غیرمجاز', 'مدیریت ورک‌فلو فقط برای مدیر کلینیک است.');
          if (req.method !== 'GET') return send(405, 'روش درخواست مجاز نیست');
          return page(200, 'ورک‌فلو و اتوماتیک‌سازی', AV.automationPage({ csrf, workflows: A.listWorkflows(db), runs: A.listRuns(db, null, 100), events: A.TRIGGER_EVENTS, actionTypes: A.ACTION_TYPES }), '/admin/automation');
        }
        if (pathname === '/admin/automation/new') {
          if (!hasPerm(user, 'automation.manage')) return errPage(403, 'دسترسی غیرمجاز', 'مدیریت ورک‌فلو فقط برای مدیر کلینیک است.');
          if (req.method === 'GET') return page(200, 'ورک‌فلو جدید', AV.workflowFormPage({ csrf, events: A.TRIGGER_EVENTS, actionTypes: A.ACTION_TYPES }), '/admin/automation');
          if (req.method !== 'POST') return send(405, 'روش درخواست مجاز نیست');
          const parsed = readWorkflowForm();
          if (parsed.error) return page(400, 'ورک‌فلو جدید', AV.workflowFormPage({ csrf, workflow: parsed.draft, events: A.TRIGGER_EVENTS, actionTypes: A.ACTION_TYPES, error: parsed.error }), '/admin/automation');
          try {
            const id = A.createWorkflow(db, { ...parsed.data, createdBy: user.id });
            audit(db, { actor: user, action: 'workflow.create', entityType: 'workflow', entityId: id, ip, importance: 'medium', after: { name: parsed.data.name, triggerEvent: parsed.data.triggerEvent } });
            return redirect('/admin/automation?ok=' + encodeURIComponent('ورک‌فلو ساخته شد.'));
          } catch (e) { return page(400, 'ورک‌فلو جدید', AV.workflowFormPage({ csrf, workflow: parsed.draft, events: A.TRIGGER_EVENTS, actionTypes: A.ACTION_TYPES, error: e.message }), '/admin/automation'); }
        }
        const autoMatch = pathname.match(/^\/admin\/automation\/(\d+)(?:\/(edit|toggle|delete|test))?$/);
        if (autoMatch) {
          if (!hasPerm(user, 'automation.manage')) return errPage(403, 'دسترسی غیرمجاز', 'مدیریت ورک‌فلو فقط برای مدیر کلینیک است.');
          const id = Number(autoMatch[1]), operation = autoMatch[2] || 'edit';
          const wf = A.getWorkflow(db, id);
          if (!wf) return errPage(404, 'ورک‌فلو یافت نشد', 'این ورک‌فلو وجود ندارد.');
          if (operation === 'toggle' && req.method === 'POST') {
            A.toggleWorkflow(db, id);
            audit(db, { actor: user, action: 'workflow.toggle', entityType: 'workflow', entityId: id, ip, after: { active: !wf.is_active } });
            return redirect('/admin/automation?ok=' + encodeURIComponent('وضعیت ورک‌فلو تغییر کرد.'));
          }
          if (operation === 'delete' && req.method === 'POST') {
            A.deleteWorkflow(db, id);
            audit(db, { actor: user, action: 'workflow.delete', entityType: 'workflow', entityId: id, ip, importance: 'medium', after: { name: wf.name } });
            return redirect('/admin/automation?ok=' + encodeURIComponent('ورک‌فلو حذف شد؛ سابقه اجرا باقی ماند.'));
          }
          if (operation === 'test' && req.method === 'POST') {
            const entityId = A.sampleEntityId(db, wf.trigger_event);
            if (!entityId) return redirect('/admin/automation?err=' + encodeURIComponent('برای آزمایش، داده متناسب با رویداد وجود ندارد.'));
            const payload = wf.trigger_event.startsWith('appointment.') ? { appointmentId: entityId } : wf.trigger_event.startsWith('animal.') ? { animalId: entityId } : wf.trigger_event === 'customer.created' ? { customerId: entityId } : { medicalId: entityId };
            let result;
            try { result = await A.runWorkflow(db, wf, wf.trigger_event, payload, { actor: user, ip }); }
            catch (e) { return redirect('/admin/automation?err=' + encodeURIComponent('اجرای آزمایشی ناموفق بود: ' + e.message)); }
            const failed = result.status === 'partial' || result.status === 'error';
            const message = result.skipped ? 'شرط‌های ورک‌فلو برقرار نبودند؛ هیچ اکشنی اجرا نشد.' : failed ? 'ورک‌فلو اجرا شد ولی برخی اکشن‌ها خطا داشتند.' : 'ورک‌فلو انتخاب‌شده روی داده نمونه اجرا شد.';
            return redirect(`/admin/automation?${failed || result.skipped ? 'err' : 'ok'}=` + encodeURIComponent(message));
          }
          if (operation === 'edit') {
            if (req.method === 'GET') return page(200, 'ویرایش ورک‌فلو', AV.workflowFormPage({ csrf, workflow: wf, events: A.TRIGGER_EVENTS, actionTypes: A.ACTION_TYPES }), '/admin/automation');
            if (req.method !== 'POST') return send(405, 'روش درخواست مجاز نیست');
            const parsed = readWorkflowForm();
            if (parsed.error) return page(400, 'ویرایش ورک‌فلو', AV.workflowFormPage({ csrf, workflow: { ...parsed.draft, id, is_active: wf.is_active }, events: A.TRIGGER_EVENTS, actionTypes: A.ACTION_TYPES, error: parsed.error }), '/admin/automation');
            try {
              A.updateWorkflow(db, id, { ...parsed.data, isActive: form.is_active === '1' });
              audit(db, { actor: user, action: 'workflow.update', entityType: 'workflow', entityId: id, ip, after: { name: parsed.data.name } });
              return redirect('/admin/automation?ok=' + encodeURIComponent('ورک‌فلو به‌روز شد.'));
            } catch (e) { return page(400, 'ویرایش ورک‌فلو', AV.workflowFormPage({ csrf, workflow: { ...parsed.draft, id, is_active: wf.is_active }, events: A.TRIGGER_EVENTS, actionTypes: A.ACTION_TYPES, error: e.message }), '/admin/automation'); }
          }
        }

        if (pathname === '/admin' || pathname === '/admin/') {
          if (!isAdmin) return redirect('/admin/customers');
          const today = todayTehran();
          const cntToday = apptsEnriched(`WHERE a.deleted_at IS NULL AND substr(datetime(a.starts_at,'+210 minutes'),1,10)=? AND a.status<>'cancelled'`, today).length;
          const pendingCount = db.prepare("SELECT COUNT(*) c FROM appointments WHERE deleted_at IS NULL AND status='pending'").get().c;
          const customers = db.prepare("SELECT COUNT(*) c FROM users WHERE role='customer' AND deleted_at IS NULL").get().c;
          const animals = db.prepare('SELECT COUNT(*) c FROM animals WHERE deleted_at IS NULL').get().c;
          const last7 = [];
          for (let i = 6; i >= 0; i--) {
            const d = addDays(today, -i);
            const c = db.prepare(`SELECT COUNT(*) c FROM appointments WHERE deleted_at IS NULL AND substr(datetime(starts_at,'+210 minutes'),1,10)=? AND status<>'cancelled'`).get(d).c;
            const j = gregorianToJalali(...d.split('-').map(Number));
            last7.push({ label: fmtJalali(d + 'T12:00:00Z'), jd: j.jd, jm: j.jm, weekday: WEEKDAY_NAMES_FA[new Date(Date.UTC(...d.split('-').map(Number).map((v, ix) => ix === 1 ? v - 1 : v), 12)).getUTCDay()], count: c });
          }
          const doctorPerf = doctorsList().map(d => {
            const g = db.prepare(`SELECT status, COUNT(*) c FROM appointments WHERE doctor_id=? AND deleted_at IS NULL GROUP BY status`).all(d.id);
            const m = Object.fromEntries(g.map(r => [r.status, r.c]));
            return { name: d.name, done: m.done || 0, cancelled: m.cancelled || 0, no_show: m.no_show || 0 };
          });
          const spRows = db.prepare(`SELECT COALESCE(sp.name, an.species_text, 'نامشخص') AS species, COUNT(*) c FROM appointments a JOIN animals an ON an.id=a.animal_id LEFT JOIN species sp ON sp.id=an.species_id WHERE a.deleted_at IS NULL AND a.status<>'cancelled' GROUP BY species ORDER BY c DESC LIMIT 10`).all();
          const maxC = Math.max(1, ...spRows.map(r => r.c));
          const speciesTop = spRows.map(r => ({ species: r.species, count: r.c, pct: Math.round(r.c / maxC * 100) }));
          return page(200, 'داشبورد مدیر کلینیک', V.adminDashboard({ stats: { todayCount: cntToday, pendingCount, customers, animals }, last7, doctorPerf, speciesTop }), '/admin');
        }

        // مشتریان
        if (pathname === '/admin/customers') {
          const searchQ = String(q.q || '').trim();
          let rows = db.prepare(`SELECT u.id,u.name,u.email,u.phone, cp.national_code,
            (SELECT COUNT(*) FROM animals an WHERE an.customer_id=u.id AND an.deleted_at IS NULL) AS animals_count,
            (SELECT GROUP_CONCAT(du.name, '، ') FROM doctor_customers dc JOIN users du ON du.id=dc.doctor_id WHERE dc.customer_id=u.id) AS doctors
            FROM users u LEFT JOIN customer_profiles cp ON cp.user_id=u.id
            WHERE u.role='customer' AND u.deleted_at IS NULL ${searchQ ? 'AND (u.name LIKE ? OR u.phone LIKE ? OR u.email LIKE ?)' : ''} ORDER BY u.name`)
            .all(...(searchQ ? [`%${searchQ}%`, `%${searchQ}%`, `%${searchQ}%`] : []));
          return page(200, 'مشتریان', V.customersList({ customers: rows, q: searchQ }), '/admin/customers');
        }
        if (pathname === '/admin/customers/new') {
          if (req.method === 'GET') return page(200, 'ثبت مشتری جدید', V.customerForm({ csrf }), '/admin/customers');
          const v = validateCustomerForm(form, true);
          if (v.error) return page(400, 'ثبت مشتری جدید', V.customerForm({ csrf, customer: form, error: v.error }), '/admin/customers');
          const info = db.prepare('INSERT INTO users(role,name,email,phone,password_hash,created_by) VALUES(?,?,?,?,?,?)')
            .run('customer', v.name, v.email, v.phone, hashPassword(v.password), user.id);
          const cid = Number(info.lastInsertRowid);
          db.prepare('INSERT OR IGNORE INTO customer_profiles(user_id,national_code,address,notes) VALUES(?,?,?,?)').run(cid, v.national_code, v.address, v.notes);
          if (v.daily_limit !== null || v.weekly_limit !== null) db.prepare('INSERT INTO booking_limits(user_id,daily_limit,weekly_limit) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET daily_limit=excluded.daily_limit, weekly_limit=excluded.weekly_limit').run(cid, v.daily_limit, v.weekly_limit);
          audit(db, { actor: user, action: 'customer.create', entityType: 'user', entityId: cid, ip, after: { name: v.name, email: v.email } });
          A.emitEvent(db, 'customer.created', { customerId: cid }, { actor: user, ip }).catch(() => {});
          return redirect(`/admin/customers/${cid}?ok=` + encodeURIComponent(`مشتری ثبت شد. رمز ورود موقت: ${v.generatedPassword || ''}`));
        }
        const adminCust = pathname.match(/^\/admin\/customers\/(\d+)(?:\/(edit|animals\/new|delete))?$/);
        if (adminCust) {
          const cid = Number(adminCust[1]);
          const cust = db.prepare(`SELECT u.*, cp.national_code, cp.address, cp.notes, bl.daily_limit, bl.weekly_limit FROM users u
            LEFT JOIN customer_profiles cp ON cp.user_id=u.id LEFT JOIN booking_limits bl ON bl.user_id=u.id
            WHERE u.id=? AND u.role='customer' AND u.deleted_at IS NULL`).get(cid);
          if (!cust) return errPage(404, 'مشتری یافت نشد', 'این مشتری وجود ندارد.');
          if (adminCust[2] === 'edit') {
            if (req.method === 'GET') return page(200, 'ویرایش مشتری', V.customerForm({ csrf, customer: cust }), '/admin/customers');
            const v = validateCustomerForm(form, false, cid);
            if (v.error) return page(400, 'ویرایش مشتری', V.customerForm({ csrf, customer: { ...cust, ...form }, error: v.error }), '/admin/customers');
            db.prepare('UPDATE users SET name=?, email=?, phone=?, updated_at=? WHERE id=?').run(v.name, v.email, v.phone, nowIso(), cid);
            db.prepare(`INSERT INTO customer_profiles(user_id,national_code,address,notes) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET national_code=excluded.national_code,address=excluded.address,notes=excluded.notes`).run(cid, v.national_code, v.address, v.notes);
            if (v.daily_limit !== null || v.weekly_limit !== null) db.prepare('INSERT INTO booking_limits(user_id,daily_limit,weekly_limit) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET daily_limit=excluded.daily_limit, weekly_limit=excluded.weekly_limit').run(cid, v.daily_limit, v.weekly_limit);
            else db.prepare('DELETE FROM booking_limits WHERE user_id=?').run(cid);
            audit(db, { actor: user, action: 'customer.update', entityType: 'user', entityId: cid, ip });
            return redirect(`/admin/customers/${cid}?ok=` + encodeURIComponent('تغییرات مشتری ذخیره شد.'));
          }
          if (adminCust[2] === 'animals/new' && req.method === 'POST') {
            try { const aid = handleAnimalCreate(cid, user.role); return redirect(`/admin/customers/${cid}?ok=` + encodeURIComponent('حیوان ثبت شد.')); }
            catch (e) { return redirect(`/admin/customers/${cid}?err=${encodeURIComponent(e.message)}`); }
          }
          if (adminCust[2] === 'delete' && req.method === 'POST') {
            if (!isAdmin) return errPage(403, 'دسترسی غیرمجاز', 'حذف مشتری فقط برای مدیر است.');
            db.prepare('UPDATE users SET deleted_at=?, is_active=0 WHERE id=?').run(nowIso(), cid);
            destroyAllSessions(db, cid);
            audit(db, { actor: user, action: 'customer.delete', entityType: 'user', entityId: cid, ip, importance: 'medium' });
            return redirect('/admin/customers?ok=' + encodeURIComponent('مشتری حذف شد (حذف نرم).'));
          }
          const animals = animalEnriched('WHERE an.customer_id=? AND an.deleted_at IS NULL ORDER BY an.id DESC', cid);
          const assignedIds = db.prepare('SELECT doctor_id FROM doctor_customers WHERE customer_id=?').all(cid).map(r => r.doctor_id);
          const history = db.prepare(`SELECT h.*, u.name AS doctor_name FROM doctor_customer_history h LEFT JOIN users u ON u.id=h.doctor_id WHERE h.customer_id=? ORDER BY h.id DESC LIMIT 30`).all(cid);
          const body = `${V.customerDetail({ customer: cust, animals, doctors: doctorsList().filter(d => d.is_active), assignedIds, history, csrf, speciesList: speciesList(), breedsList: breedsList(), unvisitedCap: s.unvisited_animals_cap })}
          ${isAdmin ? `<div class="card"><form method="post" action="/admin/customers/${cid}/delete" onsubmit="return confirm('این مشتری حذف نرم شود؟ دسترسی ورود او قطع می‌شود.')">${csrfField(csrf)}<button class="btn danger" type="submit">حذف مشتری</button></form></div>` : ''}`;
          return page(200, `مشتری: ${cust.name}`, body, '/admin/customers');
        }
        if (pathname === '/admin/assign' && req.method === 'POST') {
          if (!isAdmin) return errPage(403, 'دسترسی غیرمجاز', 'انتساب پزشک فقط برای مدیر است.');
          const cid = Number(form.customer_id);
          if (!db.prepare("SELECT id FROM users WHERE id=? AND role='customer' AND deleted_at IS NULL").get(cid)) return errPage(404, 'مشتری یافت نشد', 'مشتری انتخاب‌شده معتبر نیست.');
          const validDoctorIds = new Set(doctorsList().map(d => d.id));
          const wanted = new Set(formMulti('doctor_ids').map(Number).filter(n => Number.isInteger(n) && validDoctorIds.has(n)));
          const current = new Set(db.prepare('SELECT doctor_id FROM doctor_customers WHERE customer_id=?').all(cid).map(r => r.doctor_id));
          for (const d of wanted) if (!current.has(d)) {
            db.prepare('INSERT OR IGNORE INTO doctor_customers(doctor_id,customer_id,assigned_by) VALUES(?,?,?)').run(d, cid, user.id);
            db.prepare("INSERT INTO doctor_customer_history(doctor_id,customer_id,action,by_user,note) VALUES(?,?, 'assign', ?,?)").run(d, cid, user.id, 'انتساب توسط مدیر');
          }
          for (const d of current) if (!wanted.has(d)) {
            db.prepare('DELETE FROM doctor_customers WHERE doctor_id=? AND customer_id=?').run(d, cid);
            db.prepare("INSERT INTO doctor_customer_history(doctor_id,customer_id,action,by_user,note) VALUES(?,?, 'unassign', ?,?)").run(d, cid, user.id, 'حذف انتساب توسط مدیر');
          }
          audit(db, { actor: user, action: 'doctor_customer.assign', entityType: 'customer', entityId: cid, ip, importance: 'medium', after: { doctors: [...wanted] } });
          return redirect(`/admin/customers/${cid}?ok=` + encodeURIComponent('انتساب پزشکان به‌روز شد.'));
        }

        // پزشکان
        if (pathname === '/admin/doctors') {
          if (!isAdmin) return errPage(403, 'دسترسی غیرمجاز', 'مدیریت پزشکان فقط برای مدیر است.');
          const docs = doctorsList().map(d => ({ ...d, schedules_count: db.prepare('SELECT COUNT(*) c FROM doctor_schedules WHERE doctor_id=? AND is_active=1').get(d.id).c }));
          return page(200, 'پزشکان', V.doctorsList({ doctors: docs }), '/admin/doctors');
        }
        if (pathname === '/admin/doctors/new') {
          if (!isAdmin) return errPage(403, 'دسترسی غیرمجاز', '');
          if (req.method === 'GET') return page(200, 'ثبت پزشک جدید', V.doctorForm({ csrf }), '/admin/doctors');
          const v = validateStaffForm(form);
          if (v.error) return page(400, 'ثبت پزشک جدید', V.doctorForm({ csrf, error: v.error }), '/admin/doctors');
          const info = db.prepare('INSERT INTO users(role,name,email,phone,password_hash,created_by) VALUES(?,?,?,?,?,?)')
            .run('doctor', v.name, v.email, v.phone, hashPassword(v.password), user.id);
          const did = Number(info.lastInsertRowid);
          db.prepare('INSERT INTO doctor_profiles(user_id,specialty,bio,visit_duration_min,break_min) VALUES(?,?,?,?,?)')
            .run(did, v.specialty, v.bio, v.dur, v.brk);
          audit(db, { actor: user, action: 'doctor.create', entityType: 'user', entityId: did, ip, importance: 'medium' });
          return redirect(`/admin/doctors/${did}/edit?ok=` + encodeURIComponent(`پزشک ثبت شد.${v.generatedPassword ? ' رمز موقت: ' + v.generatedPassword : ''}`));
        }
        const adminDoc = pathname.match(/^\/admin\/doctors\/(\d+)(?:\/(edit|schedules\/new|schedules\/(\d+)\/delete))?$/);
        if (adminDoc) {
          if (!isAdmin) return errPage(403, 'دسترسی غیرمجاز', '');
          const did = Number(adminDoc[1]);
          const du = db.prepare('SELECT * FROM users WHERE id=? AND role=\'doctor\' AND deleted_at IS NULL').get(did);
          if (!du) return errPage(404, 'پزشک یافت نشد', '');
          const dprof = B.getDoctorProfile(db, did);
          if (adminDoc[2] === 'edit') {
            if (req.method === 'POST') {
              const v = validateStaffForm(form, false);
              if (v.error) return page(400, 'ویرایش پزشک', V.doctorForm({ csrf, doctor: dprof, user: du, schedules: B.getSchedules(db, did), error: v.error }), '/admin/doctors');
              db.prepare('UPDATE users SET name=?, email=?, phone=?, is_active=?, updated_at=? WHERE id=?').run(v.name, v.email, v.phone, form.is_active ? 1 : 0, nowIso(), did);
              db.prepare(`INSERT INTO doctor_profiles(user_id,specialty,bio,visit_duration_min,break_min) VALUES(?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET specialty=excluded.specialty,bio=excluded.bio,visit_duration_min=excluded.visit_duration_min,break_min=excluded.break_min`)
                .run(did, v.specialty, v.bio, v.dur, v.brk);
              audit(db, { actor: user, action: 'doctor.update', entityType: 'user', entityId: did, ip, importance: 'medium' });
              return redirect(`/admin/doctors/${did}/edit?ok=` + encodeURIComponent('تغییرات پزشک ذخیره شد.'));
            }
            return page(200, 'ویرایش پزشک', V.doctorForm({ csrf, doctor: dprof, user: du, schedules: B.getSchedules(db, did) }), '/admin/doctors');
          }
          if (adminDoc[2] === 'schedules/new' && req.method === 'POST') { addSchedule(did); return redirect(`/admin/doctors/${did}/edit?ok=` + encodeURIComponent('بازه شیفت اضافه شد.')); }
          if (adminDoc[3] && req.method === 'POST') { db.prepare('DELETE FROM doctor_schedules WHERE id=? AND doctor_id=?').run(Number(adminDoc[3]), did); return redirect(`/admin/doctors/${did}/edit?ok=` + encodeURIComponent('بازه شیفت حذف شد.')); }
          return page(200, 'ویرایش پزشک', V.doctorForm({ csrf, doctor: dprof, user: du, schedules: B.getSchedules(db, did) }), '/admin/doctors');
        }

        // حیوانات مدیر
        if (pathname === '/admin/animals') {
          const searchQ = String(q.q || '').trim();
          let animals = animalEnriched(`WHERE an.deleted_at IS NULL ${searchQ ? 'AND (an.name LIKE ? OR cu.name LIKE ?)' : ''} ORDER BY an.id DESC LIMIT 200`, ...(searchQ ? [`%${searchQ}%`, `%${searchQ}%`] : []));
          return page(200, 'حیوانات کلینیک', V.animalsList({ animals, q: searchQ, speciesList: speciesList() }), '/admin/animals');
        }
        const adminAnimal = pathname.match(/^\/admin\/animals\/(\d+)(?:\/(insurances|edit|delete))?$/);
        if (adminAnimal) {
          const a = getAnimalVisible(Number(adminAnimal[1]));
          if (!a) return errPage(404, 'حیوان یافت نشد', '');
          if (adminAnimal[2] === 'insurances' && req.method === 'POST') {
            if (!isAdmin) return errPage(403, 'دسترسی غیرمجاز', '');
            db.prepare('INSERT INTO insurances(animal_id,kind,provider,policy_no,starts_on,expires_on,created_by) VALUES(?,?,?,?,?,?,?)')
              .run(a.id, form.kind === 'passport' ? 'passport' : 'insurance', String(form.provider || '').slice(0, 120), String(form.policy_no || '').slice(0, 60),
                /^\d{4}-\d{2}-\d{2}$/.test(form.starts_on || '') ? form.starts_on : null, /^\d{4}-\d{2}-\d{2}$/.test(form.expires_on || '') ? form.expires_on : null, user.id);
            audit(db, { actor: user, action: 'insurance.create', entityType: 'animal', entityId: a.id, ip });
            return redirect(`/admin/animals/${a.id}?ok=` + encodeURIComponent('مدرک حیوان ثبت شد.'));
          }
          if (adminAnimal[2] === 'edit' && req.method === 'POST') {
            try { handleAnimalUpdate(a); return redirect(`/admin/animals/${a.id}?ok=` + encodeURIComponent('تغییرات ذخیره شد.')); }
            catch (e) { return redirect(`/admin/animals/${a.id}?err=${encodeURIComponent(e.message)}`); }
          }
          if (adminAnimal[2] === 'delete' && req.method === 'POST') {
            db.prepare('UPDATE animals SET deleted_at=? WHERE id=?').run(nowIso(), a.id);
            audit(db, { actor: user, action: 'animal.delete', entityType: 'animal', entityId: a.id, ip, importance: 'medium' });
            return redirect('/admin/animals?ok=' + encodeURIComponent('حیوان حذف نرم شد.'));
          }
          const records = db.prepare(`SELECT mr.*, u.name AS doctor_name FROM medical_records mr JOIN users u ON u.id=mr.doctor_id WHERE mr.animal_id=? AND mr.deleted_at IS NULL ORDER BY mr.visit_at DESC`).all(a.id);
          const ins = db.prepare('SELECT * FROM insurances WHERE animal_id=? ORDER BY expires_on DESC').all(a.id);
          const appts = apptsEnriched('WHERE a.animal_id=? AND a.deleted_at IS NULL ORDER BY a.starts_at DESC LIMIT 30', a.id);
          const body = `${V.animalDetail({ animal: a, insurances: ins, records, appointments: appts, csrf, canEditMedical: isAdmin, medicalEnabled: isCapabilityEnabled(db, 'medical_records') })}
          <div class="card"><h2 class="section">اقدام‌ها</h2><div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn secondary" data-open-modal="edit-animal-admin">ویرایش مشخصات و تصویر</button>
          <form method="post" action="/admin/animals/${a.id}/delete" onsubmit="return confirm('حذف نرم شود؟')">${csrfField(csrf)}<button class="btn danger" type="submit">حذف حیوان</button></form></div></div>
          ${V.animalModal({ id: 'edit-animal-admin', title: `ویرایش ${a.name}`, csrf, action: `/admin/animals/${a.id}/edit`, animal: a, speciesList: speciesList() })}`;
          return page(200, `پرونده ${a.name}`, body, '/admin/animals');
        }

        // تقویم مدیر/پذیرش
        if (pathname === '/admin/calendar') return renderCalendar({ role: 'admin' });
        if (pathname === '/admin/week') return renderWeek({ role: 'admin' });
        if (pathname === '/admin/day') return renderDay({ role: 'admin' });
        if (pathname === '/admin/book') {
          const animals = animalEnriched('WHERE an.deleted_at IS NULL ORDER BY cu.name, an.name LIMIT 500');
          const opts = { actor: user, allowedAnimals: animals, doctors: doctorsList().filter(d => d.is_active), baseAction: '/admin/book' };
          if (req.method === 'POST') return bookingPost(opts);
          return page(200, 'ثبت نوبت (پذیرش/مدیر)', bookingPageGet(opts), '/admin/calendar');
        }
        const adminTrans = pathname.match(/^\/admin\/appointments\/(\d+)\/transition$/);
        if (adminTrans && req.method === 'POST') {
          try { B.transitionAppointment(db, s, { actor: user, appointmentId: Number(adminTrans[1]), to: String(form.to || ''), reason: String(form.reason || ''), ip }); return redirect('/admin/calendar?ok=' + encodeURIComponent('وضعیت نوبت به‌روز شد.')); }
          catch (e) { return redirect(`/admin/calendar?err=${encodeURIComponent(e.message)}`); }
        }
        const seriesCancelA = pathname.match(/^\/series\/(\d+)\/cancel$/);
        if (seriesCancelA && req.method === 'POST') return handleSeriesCancel(Number(seriesCancelA[1]));

        // گزارش‌ها (فقط مدیر)
        if (pathname === '/admin/reports') {
          if (!isAdmin) return errPage(403, 'دسترسی غیرمجاز', 'گزارش‌ها فقط برای مدیر کلینیک است.');
          if (!isCapabilityEnabled(db, 'reports')) return errPage(404, 'ماژول غیرفعال است', 'گزارش‌ها غیرفعال هستند.');
          const r = reportData(q);
          if (q.format === 'csv') return sendCsv('clinic-report.csv', [
            ['شناسه نوبت', 'تاریخ نوبت (شمسی)', 'ساعت', 'پزشک', 'مشتری', 'حیوان', 'گونه', 'وضعیت', 'علت'],
            ...r.rawRows.map(x => [x.id, x.jalali, x.time, x.doctor_name, x.customer_name, x.animal_name, x.species, x.status, x.reason || '']),
          ]);
          return page(200, 'گزارش‌ها', V.reportsPage({ filters: r.filters, summary: r.summary, dailySeries: r.dailySeries, doctorRows: r.doctorRows, speciesRows: r.speciesRows, doctors: doctorsList(), speciesList: speciesList(), printMode: q.print === '1' }), '/admin/reports');
        }

        // مانیتورینگ (فقط مدیر)
        if (pathname === '/admin/monitoring') {
          if (!isAdmin) return errPage(403, 'دسترسی غیرمجاز', 'مانیتورینگ فقط برای مدیر کلینیک است.');
          if (!isCapabilityEnabled(db, 'audit')) return errPage(404, 'ماژول غیرفعال است', 'نمایش مانیتورینگ غیرفعال است.');
          const m = monitoringData(q);
          if (q.format === 'csv') return sendCsv('audit-log.csv', [
            ['شناسه', 'زمان (شمسی)', 'کاربر', 'نقش', 'عملیات', 'موجودیت', 'شناسه موجودیت', 'IP', 'اهمیت', 'قبل', 'بعد'],
            ...m.rows.map(x => [x.id, x.jalali, x.actor_name, x.actor_role, x.action, x.entity_type, x.entity_id || '', x.ip, x.importance, x.before_json || '', x.after_json || '']),
          ]);
          audit(db, { actor: user, action: 'monitoring.view', entityType: 'audit_logs', ip });
          return page(200, 'مانیتورینگ و ممیزی', V.monitoringPage({ logs: m.rows, filters: q, users: db.prepare('SELECT id,name,role FROM users ORDER BY name').all(), total: m.total }), '/admin/monitoring');
        }

        // تنظیمات (فقط مدیر)
        if (pathname === '/admin/settings') {
          if (!isAdmin) return errPage(403, 'دسترسی غیرمجاز', 'تنظیمات فقط برای مدیر کلینیک است.');
          if (req.method === 'POST') {
            const before = { ...s }; delete before.messenger_token_enc;
            const numFields = ['default_visit_duration_min', 'default_break_min', 'daily_booking_limit', 'weekly_booking_limit', 'unvisited_animals_cap', 'cancel_deadline_hours', 'session_lifetime_hours', 'max_failed_logins', 'lockout_minutes', 'backup_retention'];
            for (const k of numFields) if (form[k] !== undefined && form[k] !== '') setSetting(db, k, String(intIn(form[k], 0, 100000, Number(s[k] || 0))), user.id);
            const textFields = ['app_name', 'clinic_name', 'clinic_phone', 'clinic_address', 'footer_text', 'backup_time', 'clinic_open_time', 'clinic_close_time', 'messenger_chat_id'];
            for (const k of textFields) if (form[k] !== undefined) setSetting(db, k, String(form[k]).slice(0, 300), user.id);
            if (form.primary_color && /^#[0-9a-fA-F]{6}$/.test(form.primary_color)) setSetting(db, 'primary_color', form.primary_color, user.id);
            setSetting(db, 'digits_mode', form.digits_mode === 'en' ? 'en' : 'fa', user.id);
            setSetting(db, 'backup_enabled', form.backup_enabled ? '1' : '0', user.id);
            setSetting(db, 'backup_encrypt', form.backup_encrypt ? '1' : '0', user.id);
            setSetting(db, 'messenger_type', form.messenger_type === 'bale' ? 'bale' : 'telegram', user.id);
            if (form.messenger_token) setSetting(db, 'messenger_token_enc', encryptText(String(form.messenger_token).trim()), user.id, true);
            if (files.logo?.data?.length) {
              const v = validateUpload(files.logo);
              if (!v.ok) return page(400, 'تنظیمات', V.settingsPage({ csrf, s: getSettings(db), maskedToken: BK.maskToken(getSettings(db).messenger_token_enc), holidays: holidaysWithNames(), doctors: doctorsList(), error: v.error }), '/admin/settings');
              fs.writeFileSync(path.join(uploadsDir, v.name), files.logo.data);
              setSetting(db, 'logo_path', v.name, user.id);
            }
            if (form.clinic_name) db.prepare('UPDATE clinics SET name=?, phone=?, address=? WHERE id=1').run(String(form.clinic_name).slice(0, 120), s.clinic_phone, String(form.clinic_address || '').slice(0, 300));
            audit(db, { actor: user, action: 'settings.update', entityType: 'settings', ip, importance: 'high', before, after: { clinic_name: form.clinic_name, tokenChanged: !!form.messenger_token } });
            return redirect('/admin/settings?ok=' + encodeURIComponent('تنظیمات ذخیره شد.'));
          }
          const holidays = holidaysWithNames();
          return page(200, 'تنظیمات', V.settingsPage({ csrf, s, maskedToken: BK.maskToken(s.messenger_token_enc), holidays, doctors: doctorsList() }), '/admin/settings');
        }
        if (pathname === '/admin/holidays/new' && req.method === 'POST') {
          if (!isAdmin) return errPage(403, 'دسترسی غیرمجاز', '');
          const greg = parseJalaliInput(form.jalali_date);
          if (!greg) return redirect('/admin/settings?err=' + encodeURIComponent('تاریخ شمسی تعطیلی نامعتبر است.'));
          const docId = form.doctor_id ? Number(form.doctor_id) : null;
          if (docId && !db.prepare("SELECT id FROM users WHERE id=? AND role='doctor'").get(docId)) return redirect('/admin/settings?err=' + encodeURIComponent('پزشک انتخاب‌شده معتبر نیست.'));
          db.prepare('INSERT INTO holidays(date,title,doctor_id,created_by) VALUES(?,?,?,?)').run(greg, String(form.title || 'تعطیلی').slice(0, 120), docId, user.id);
          audit(db, { actor: user, action: 'holiday.create', entityType: 'holiday', ip, after: { greg, title: form.title, docId } });
          return redirect('/admin/settings?ok=' + encodeURIComponent('تعطیلی ثبت شد؛ اسلات‌های آن روز تولید نمی‌شوند.'));
        }
        const holDel = pathname.match(/^\/admin\/holidays\/(\d+)\/delete$/);
        if (holDel && req.method === 'POST') {
          if (!isAdmin) return errPage(403, 'دسترسی غیرمجاز', '');
          db.prepare('DELETE FROM holidays WHERE id=?').run(Number(holDel[1]));
          audit(db, { actor: user, action: 'holiday.delete', entityType: 'holiday', entityId: Number(holDel[1]), ip, importance: 'medium' });
          return redirect('/admin/settings?ok=' + encodeURIComponent('تعطیلی حذف شد.'));
        }

        // بکاپ (فقط مدیر)
        if (pathname === '/admin/backups') {
          if (!isAdmin) return errPage(403, 'دسترسی غیرمجاز', 'بکاپ فقط برای مدیر کلینیک است.');
          if (!isCapabilityEnabled(db, 'backup')) return errPage(404, 'ماژول غیرفعال است', 'بکاپ غیرفعال است.');
          const logs = db.prepare('SELECT * FROM backup_logs ORDER BY id DESC LIMIT 30').all();
          const files = fs.existsSync(backupsDir) ? fs.readdirSync(backupsDir).filter(f => f.startsWith('clinic-backup-')).map(f => ({ name: f, size: fs.statSync(path.join(backupsDir, f)).size })).sort((a, b) => b.name.localeCompare(a.name)) : [];
          return page(200, 'بکاپ', V.backupsPage({ csrf, logs, files }), '/admin/backups');
        }
        if (pathname === '/admin/backups/create' && req.method === 'POST') {
          if (!isAdmin) return errPage(403, 'دسترسی غیرمجاز', '');
          if (!isCapabilityEnabled(db, 'backup')) return errPage(404, 'ماژول غیرفعال است', 'بکاپ غیرفعال است.');
          try {
            if (form.send) {
              const r = await BK.runScheduledBackup(db, dbPath, { actor: user });
              return redirect(`/admin/backups?ok=` + encodeURIComponent(r.error ? `بکاپ ساخته شد ولی ارسال ناموفق بود: ${r.error}` : `بکاپ ساخته و به ${r.sent?.messenger || 'پیام‌رسان'} ارسال شد (${r.sent?.parts || 1} بخش).`));
            }
            const r = BK.createBackup(db, dbPath, { actor: user, encrypt: !!form.encrypt });
            BK.pruneBackups(db, dbPath, Number(s.backup_retention || 14));
            return redirect(`/admin/backups?ok=` + encodeURIComponent(`بکاپ ساخته شد: ${r.fileName}`));
          } catch (e) { return redirect(`/admin/backups?err=${encodeURIComponent('خطا در بکاپ: ' + e.message)}`); }
        }
        if (pathname === '/admin/backups/download' && req.method === 'GET') {
          if (!isAdmin) return errPage(403, 'دسترسی غیرمجاز', '');
          if (!isCapabilityEnabled(db, 'backup')) return errPage(404, 'ماژول غیرفعال است', 'بکاپ غیرفعال است.');
          const name = path.basename(String(q.name || ''));
          if (!name.startsWith('clinic-backup-')) return send(400, 'نام فایل نامعتبر');
          const fp = path.join(backupsDir, name);
          if (!fs.existsSync(fp)) return send(404, 'فایل یافت نشد');
          audit(db, { actor: user, action: 'backup.download', entityType: 'backup', ip, importance: 'high', after: { name } });
          res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'private, no-store' });
          return res.end(fs.readFileSync(fp));
        }
        return errPage(404, 'صفحه یافت نشد', 'این نشانی در پنل مدیریت وجود ندارد.');
      }

      // مسیر هر نقش دیگر (مثلاً مشتری رفتن به /admin) -> خانه خودش
      return redirect(ROLE_HOME[user.role] || '/login');
    } catch (e) {
      console.error('request error', pathname, e);
      if (e instanceof B.BookingError) return errPage(e.code || 422, 'خطا', e.message);
      return send(500, `<!DOCTYPE html><html lang="fa" dir="rtl"><head><meta charset="UTF-8"><title>خطای سرور</title></head><body style="font-family:Tahoma;padding:30px"><h1>خطای داخلی سرور</h1><p>مشکلی پیش آمد؛ لطفاً دوباره تلاش کنید. اگر ادامه داشت با مدیر کلینیک تماس بگیرید.</p></body></html>`);
    }

    // ---------- توابع داخلی ----------
    function backOr(fallback) { const r = req.headers.referer || ''; try { const u = new URL(r); return (u.pathname + u.search) || fallback; } catch { return fallback; } }
    function autoTransitionScripts() { return ''; }
    function holidaysWithNames() {
      return db.prepare(`SELECT h.*, u.name AS doctor_name FROM holidays h LEFT JOIN users u ON u.id=h.doctor_id ORDER BY h.date DESC LIMIT 100`).all();
    }
    function addSchedule(doctorId) {
      const wd = Number(form.weekday), st = String(form.start_time || ''), en = String(form.end_time || '');
      if (!Number.isInteger(wd) || wd < 0 || wd > 6 || !/^\d{2}:\d{2}$/.test(st) || !/^\d{2}:\d{2}$/.test(en) || en <= st) throw new B.BookingError('بازه شیفت نامعتبر است (پایان باید بعد از شروع باشد).');
      try { db.prepare('INSERT INTO doctor_schedules(doctor_id,weekday,start_time,end_time) VALUES(?,?,?,?)').run(doctorId, wd, st, en); }
      catch { throw new B.BookingError('این بازه شیفت قبلاً ثبت شده است.'); }
      audit(db, { actor: user, action: 'doctor.schedule.add', entityType: 'doctor', entityId: doctorId, ip, after: { wd, st, en } });
    }
    function readWorkflowForm() {
      const errors = [];
      const conditions = [], actions = [];
      const ops = new Set(['eq', 'neq', 'in', 'gt', 'lt', 'contains', 'truthy', 'falsy']);
      for (let i = 1; i <= 3; i++) {
        const fieldName = String(form[`condition_field_${i}`] || '').trim();
        const op = String(form[`condition_op_${i}`] || 'eq');
        const value = String(form[`condition_value_${i}`] || '');
        if (!fieldName && !value) continue;
        if (!/^[\w.]+$/.test(fieldName)) errors.push('میدان شرط معتبر نیست.');
        if (!ops.has(op)) errors.push('عملگر شرط معتبر نیست.');
        conditions.push({ field: fieldName, op, value });
      }
      const targets = new Set(['customer', 'doctor', 'admin', 'receptionist', 'creator', 'role:doctor']);
      const statuses = new Set(['confirmed', 'cancelled', 'done', 'no_show']);
      for (let i = 1; i <= 6; i++) {
        const type = String(form[`action_type_${i}`] || '');
        if (!type) continue;
        if (!A.ACTION_TYPES.some(a => a.type === type)) { errors.push('نوع اکشن معتبر نیست.'); continue; }
        const target = String(form[`action_target_${i}`] || 'customer');
        const title = String(form[`action_title_${i}`] || '').trim();
        const body = String(form[`action_body_${i}`] || '').trim();
        const message = String(form[`action_message_${i}`] || '').trim() || body;
        const config = {};
        if (['notify', 'reminder', 'todo'].includes(type)) {
          if (!targets.has(target)) errors.push('گیرنده اکشن معتبر نیست.');
          if (!title) errors.push('عنوان اعلان/یادآوری/کار لازم است.');
          Object.assign(config, { target, title, body });
          if (type === 'todo') {
            const dueInput = String(form[`action_due_at_${i}`] || '').trim();
            config.due_at = '';
            if (dueInput) {
              const gregorian = parseJalaliInput(dueInput);
              if (gregorian) config.due_at = fromTehranDateTime(gregorian, '12:00').toISOString();
              else if (!isNaN(new Date(dueInput))) config.due_at = new Date(dueInput).toISOString(); // سازگاری با مقادیر ISO قدیمی
              else errors.push('موعد کار معتبر نیست.');
            }
          }
        } else if (type === 'audit') {
          const importance = String(form[`action_importance_${i}`] || 'low');
          if (!['low', 'medium', 'high'].includes(importance)) errors.push('اهمیت لاگ معتبر نیست.');
          if (!message) errors.push('متن لاگ لازم است.');
          Object.assign(config, { importance, message });
        } else if (type === 'set_appointment_status') {
          const status = String(form[`action_status_${i}`] || '');
          if (!statuses.has(status)) errors.push('وضعیت نوبت معتبر نیست.');
          config.status = status;
        } else if (type === 'telegram') {
          const messenger = String(form[`action_messenger_${i}`] || 'telegram');
          if (!['telegram', 'bale'].includes(messenger)) errors.push('پیام‌رسان معتبر نیست.');
          if (!message) errors.push('متن پیام تلگرام/بله لازم است.');
          Object.assign(config, { messenger, chat_id: String(form[`action_chat_id_${i}`] || '').trim(), text: message });
        }
        actions.push({ action_type: type, config });
      }
      if (!actions.length) errors.push('حداقل یک اکشن برای ورک‌فلو انتخاب کنید.');
      const name = String(form.name || '').trim();
      const triggerEvent = String(form.trigger_event || '');
      if (name.length < 2) errors.push('نام ورک‌فلو لازم است.');
      if (!A.TRIGGER_EVENTS.some(e => e.event === triggerEvent)) errors.push('رویداد محرک معتبر نیست.');
      const data = { name, description: String(form.description || '').trim(), triggerEvent, conditions, actions };
      const draft = { name, description: data.description, trigger_event: triggerEvent, conditions, actions, is_active: form.is_active === '1' };
      return { error: errors[0] || '', data, draft };
    }

    function validateCustomerForm(f, isNew, excludeId = null) {
      const name = String(f.name || '').trim();
      const phone = normalizePhone(f.phone || '');
      const email = String(f.email || '').trim().toLowerCase();
      if (name.length < 2) return { error: 'نام مشتری لازم است.' };
      if (!isMobile(phone)) return { error: 'شماره موبایل معتبر نیست (با ۰۹ شروع شود).' };
      if (!isEmail(email)) return { error: 'ایمیل معتبر نیست.' };
      const dup = db.prepare('SELECT id FROM users WHERE email=? AND deleted_at IS NULL').get(email);
      if (dup && dup.id !== excludeId) return { error: 'کاربری با این ایمیل قبلاً ثبت شده است.' };
      let password = null, generatedPassword = null;
      if (isNew) {
        if (f.password && String(f.password).length >= 8) password = String(f.password);
        else if (f.password) return { error: 'رمز عبور حداقل ۸ حرف باشد.' };
        else { generatedPassword = crypto.randomBytes(6).toString('hex') + 'Aa1'; password = generatedPassword; }
      }
      const daily = f.daily_limit === '' || f.daily_limit === undefined ? null : intIn(f.daily_limit, 0, 50, null);
      const weekly = f.weekly_limit === '' || f.weekly_limit === undefined ? null : intIn(f.weekly_limit, 0, 200, null);
      return { name, phone, email, password, generatedPassword, national_code: String(f.national_code || '').replace(/\D/g, '').slice(0, 10), address: String(f.address || '').slice(0, 300), notes: String(f.notes || '').slice(0, 1000), daily_limit: daily, weekly_limit: weekly };
    }
    function validateStaffForm(f, isNew = true) {
      const name = String(f.name || '').trim();
      const phone = normalizePhone(f.phone || '');
      const email = String(f.email || '').trim().toLowerCase();
      if (name.length < 2) return { error: 'نام لازم است.' };
      if (!isEmail(email)) return { error: 'ایمیل معتبر نیست.' };
      let password = null, generatedPassword = null;
      if (isNew) {
        if (f.password && String(f.password).length >= 8) password = String(f.password);
        else if (f.password) return { error: 'رمز عبور حداقل ۸ حرف باشد.' };
        else { generatedPassword = crypto.randomBytes(6).toString('hex') + 'Aa1'; password = generatedPassword; }
      }
      return { name, phone, email, password, generatedPassword, specialty: String(f.specialty || '').slice(0, 100), bio: String(f.bio || '').slice(0, 800), dur: intIn(f.visit_duration_min, 10, 120, 30), brk: intIn(f.break_min, 0, 60, 5) };
    }
    function handleSeriesCancel(seriesId) {
      const series = db.prepare('SELECT * FROM appointment_series WHERE id=?').get(seriesId);
      if (!series) return errPage(404, 'سری یافت نشد', '');
      const allowed = user.role === 'admin' || series.doctor_id === user.id || series.customer_id === user.id || user.role === 'receptionist';
      if (!allowed) return errPage(403, 'دسترسی غیرمجاز', 'شما مجاز به لغو این سری نیستید.');
      try {
        const n = B.cancelSeries(db, s, { actor: user, seriesId, ip });
        return redirect(`${ROLE_HOME[user.role]}?ok=` + encodeURIComponent(`کل سری واکسن لغو شد (${digits(n)} نوبت آینده لغو شد).`));
      } catch (e) { return redirect(`${ROLE_HOME[user.role]}?err=${encodeURIComponent(e.message)}`); }
    }
    function bookingSuccessPath(actor) {
      return actor.role === 'customer' ? '/customer/appointments' : actor.role === 'doctor' ? '/doctor/appointments' : '/admin/calendar';
    }
    function bookingPageGet({ actor, allowedAnimals, doctors, baseAction }) {
      const selectedDoctor = String(q.doctor || '').trim();
      const gregDate = parseJalaliInput(q.jalali_date);
      let slots = [];
      const selDocNum = selectedDoctor ? Number(selectedDoctor) : null;
      if (selDocNum && gregDate) slots = B.freeSlots(db, selDocNum, gregDate, s);
      return V.bookingForm({ csrf, action: baseAction, doctors, animals: allowedAnimals, selectedDoctor, selectedAnimal: '', gregDate, jalaliDate: q.jalali_date ? String(q.jalali_date) : '', slots, vaccineTypes: vaccineTypes(), error: q.err ? String(q.err) : '', appt: null });
    }
    function bookingPost({ actor, allowedAnimals, doctors, baseAction }) {
      const doctorId = Number(form.doctor_id), animalId = Number(form.animal_id);
      const animal = allowedAnimals.find(a => a.id === animalId) || animalEnriched('WHERE an.id=? AND an.deleted_at IS NULL', animalId)[0];
      const renderError = (message) => page(422, 'رزرو نوبت', V.bookingForm({ csrf, action: baseAction, doctors, animals: allowedAnimals, selectedDoctor: String(form.doctor_id || ''), selectedAnimal: String(form.animal_id || ''), gregDate: null, jalaliDate: String(form.jalali_date || ''), slots: [], vaccineTypes: vaccineTypes(), error: message, appt: null }), baseAction);
      if (!animal) return renderError('حیوان انتخاب‌شده یافت نشد یا در دامنه دسترسی شما نیست.');
      if (actor.role === 'doctor' && !canAccessCustomer(actor, animal.customer_id, db)) return renderError('این حیوان متعلق به مشتری منتسب به شما نیست.');
      if (actor.role === 'customer' && animal.customer_id !== actor.id) return renderError('این حیوان متعلق به شما نیست.');
      try {
        if (form.is_series) {
          const count = intIn(form.series_count, 1, 24, 6);
          const res = B.createVaccineSeries(db, s, { actor, doctorId, customerId: animal.customer_id, animalId, vaccineTypeId: form.vaccine_type_id ? Number(form.vaccine_type_id) : null, intervalType: ['monthly', 'yearly', 'custom'].includes(form.interval_type) ? form.interval_type : 'monthly', intervalDays: intIn(form.interval_days, 1, 730, 30), firstStartsAtISO: form.starts_at, count, reason: String(form.reason || 'واکسن دوره‌ای'), ip });
          const body = `${V.seriesResultPage(res)}<div class="card"><form method="post" action="/series/${res.seriesId}/cancel" onsubmit="return confirm('کل سری واکسن لغو شود؟')">${csrfField(csrf)}<button class="btn danger" type="submit">لغو کل سری واکسن (${digits(res.seriesId)})</button></form><p><a class="btn secondary" href="${bookingSuccessPath(actor)}">مشاهده نوبت‌ها</a></p></div>`;
          return page(200, 'نتیجه سری واکسن', body, baseAction);
        }
        B.createAppointment(db, s, { actor, doctorId, customerId: animal.customer_id, animalId, startsAtISO: form.starts_at, reason: String(form.reason || ''), bypassLimits: actor.role !== 'customer', ip });
        return redirect(bookingSuccessPath(actor) + '?ok=' + encodeURIComponent('رزرو با موفقیت ثبت شد و در انتظار تأیید پزشک است.'));
      } catch (e) { return renderError(e.message); }
    }
    function monthData(jy, jm, doctorId) {
      const start = jalaliMonthStart(jy, jm);
      const startStr = `${start.gy}-${String(start.gm).padStart(2, '0')}-${String(start.gd).padStart(2, '0')}`;
      const len = jalaliMonthLength(jy, jm);
      const endStr = addDays(startStr, len);
      const firstWd = new Date(Date.UTC(start.gy, start.gm - 1, start.gd, 12)).getUTCDay();
      const offset = (firstWd + 1) % 7;
      const today = todayTehran();
      const fromUtc = new Date(startStr + 'T00:00:00+03:30').toISOString();
      const toUtc = new Date(endStr + 'T00:00:00+03:30').toISOString();
      const appts = apptsEnriched(`WHERE a.deleted_at IS NULL AND a.starts_at >= ? AND a.starts_at < ? ${doctorId ? 'AND a.doctor_id=?' : ''} ORDER BY a.starts_at`, ...(doctorId ? [fromUtc, toUtc, doctorId] : [fromUtc, toUtc]));
      const byDate = new Map();
      for (const a of appts) {
        const d = tehranDateStr(new Date(a.starts_at));
        if (!byDate.has(d)) byDate.set(d, []);
        const p = tehranParts(new Date(a.starts_at));
        byDate.get(d).push({ ...a, time: `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}` });
      }
      const cells = [];
      for (let i = 0; i < offset; i++) cells.push({ empty: true });
      for (let jd = 1; jd <= len; jd++) {
        const gDate = addDays(startStr, jd - 1);
        const hol = db.prepare(`SELECT title FROM holidays WHERE date=? AND (doctor_id IS NULL ${doctorId ? 'OR doctor_id=?' : ''}) LIMIT 1`).get(...(doctorId ? [gDate, doctorId] : [gDate]));
        cells.push({ empty: false, jd, gDate, isToday: gDate === today, isHoliday: !!hol, holidayTitle: hol?.title || '', appts: byDate.get(gDate) || [], dayHref: `day?date=${gDate}${doctorId ? '&doctor=' + doctorId : ''}` });
      }
      return { cells, startStr };
    }
    async function renderCalendar({ role }) {
      const isAdminLike = role === 'admin';
      const basePath = isAdminLike ? '/admin/calendar' : '/doctor/calendar';
      const todayJ = gregorianToJalali(...todayTehran().split('-').map(Number));
      let jy = todayJ.jy, jm = todayJ.jm;
      if (q.ym && /^\d{4}\/\d{1,2}$/.test(q.ym)) { const [y, m] = q.ym.split('/').map(Number); if (y >= 1200 && y <= 1700 && m >= 1 && m <= 12) { jy = y; jm = m; } }
      let doctorId = null;
      if (role === 'doctor') doctorId = user.id;
      else if (q.doctor) doctorId = Number(q.doctor);
      const { cells } = monthData(jy, jm, doctorId);
      // لینک روز باید به مسیر درست نقش اشاره کند
      for (const c of cells) if (!c.empty) c.dayHref = (isAdminLike ? '/admin/day' : '/doctor/day') + c.dayHref.slice(3);
      const prev = jm === 1 ? `${jy - 1}/12` : `${jy}/${jm - 1}`;
      const next = jm === 12 ? `${jy + 1}/01` : `${jy}/${jm + 1}`;
      const docParam = doctorId && role === 'admin' ? `&doctor=${doctorId}` : '';
      const nav = {
        prev: `${basePath}?ym=${prev}${docParam}`,
        next: `${basePath}?ym=${next}${docParam}`,
        week: `${isAdminLike ? '/admin/week' : '/doctor/week'}?date=${cells.find(c => !c.empty)?.gDate || todayTehran()}${docParam}`,
      };
      const { page: _p } = {}; // noop
      // page() در اسکوپ بالا است؛ از طریق closure فراخوانی می‌شود (تعریف تابعی پایین)
      return pageCalendarMonth(basePath, role, jy, jm, cells, nav, doctorId);
    }
    function pageCalendarMonth(basePath, role, jy, jm, cells, nav, doctorId) {
      const doctors = role === 'admin' ? doctorsList().filter(d => d.is_active) : [];
      const body = V.calendarMonth({ jy, jm, cells, doctors, selectedDoctor: doctorId ? String(doctorId) : '', basePath, monthNav: nav });
      return page(200, 'تقویم', body, basePath);
    }
    async function renderWeek({ role }) {
      const isAdminLike = role === 'admin';
      const basePath = isAdminLike ? '/admin/week' : '/doctor/week';
      let doctorId = role === 'doctor' ? user.id : (q.doctor ? Number(q.doctor) : null);
      let anchor = /^\d{4}-\d{2}-\d{2}$/.test(q.date || '') ? q.date : todayTehran();
      const ws = weekStartTehran(anchor);
      const weekDays = [];
      for (let i = 0; i < 7; i++) {
        const gDate = addDays(ws, i);
        const fromUtc = new Date(gDate + 'T00:00:00+03:30').toISOString();
        const toUtc = new Date(addDays(gDate, 1) + 'T00:00:00+03:30').toISOString();
        const appts = apptsEnriched(`WHERE a.deleted_at IS NULL AND a.starts_at >= ? AND a.starts_at < ? ${doctorId ? 'AND a.doctor_id=?' : ''} ORDER BY a.starts_at`, ...(doctorId ? [fromUtc, toUtc, doctorId] : [fromUtc, toUtc]))
          .filter(a => a.status !== 'cancelled' || true)
          .map(a => { const p = tehranParts(new Date(a.starts_at)); return { ...a, time: `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}` }; });
        const hol = db.prepare(`SELECT title FROM holidays WHERE date=? AND (doctor_id IS NULL ${doctorId ? 'OR doctor_id=?' : ''}) LIMIT 1`).get(...(doctorId ? [gDate, doctorId] : [gDate]));
        weekDays.push({ gDate, weekdayName: WEEKDAY_NAMES_FA[new Date(Date.UTC(...gDate.split('-').map(Number).map((v, ix) => ix === 1 ? v - 1 : v), 12)).getUTCDay()], label: fmtJalali(gDate + 'T12:00:00Z'), isToday: gDate === todayTehran(), isHoliday: !!hol, appts, dayHref: `${isAdminLike ? '/admin/day' : '/doctor/day'}?date=${gDate}${doctorId ? '&doctor=' + doctorId : ''}` });
      }
      const doctors = role === 'admin' ? doctorsList().filter(d => d.is_active) : [];
      return page(200, 'تقویم هفتگی', V.calendarWeek({ weekDays, basePath, doctorId: doctorId ? String(doctorId) : '', doctors }), basePath);
    }
    async function renderDay({ role }) {
      const isAdminLike = role === 'admin';
      const basePath = isAdminLike ? '/admin/day' : '/doctor/day';
      let doctorId = role === 'doctor' ? user.id : (q.doctor ? Number(q.doctor) : null);
      const gDate = /^\d{4}-\d{2}-\d{2}$/.test(q.date || '') ? q.date : todayTehran();
      const fromUtc = new Date(gDate + 'T00:00:00+03:30').toISOString();
      const toUtc = new Date(addDays(gDate, 1) + 'T00:00:00+03:30').toISOString();
      const appointments = apptsEnriched(`WHERE a.deleted_at IS NULL AND a.starts_at >= ? AND a.starts_at < ? ${doctorId ? 'AND a.doctor_id=?' : ''} ORDER BY a.starts_at`, ...(doctorId ? [fromUtc, toUtc, doctorId] : [fromUtc, toUtc]));
      const hol = db.prepare(`SELECT title FROM holidays WHERE date=? AND (doctor_id IS NULL ${doctorId ? 'OR doctor_id=?' : ''}) LIMIT 1`).get(...(doctorId ? [gDate, doctorId] : [gDate]));
      const slots = doctorId ? B.freeSlots(db, doctorId, gDate, s) : [];
      const doc = doctorId ? doctorsList().find(d => d.id === Number(doctorId)) : null;
      const body = V.calendarDay({
        gregDate: gDate, label: fmtJalali(gDate + 'T12:00:00Z'),
        weekdayName: WEEKDAY_NAMES_FA[new Date(Date.UTC(...gDate.split('-').map(Number).map((v, ix) => ix === 1 ? v - 1 : v), 12)).getUTCDay()],
        slots, appointments, isHoliday: !!hol, holidayTitle: hol?.title || '',
        doctors: role === 'admin' ? doctorsList().filter(d => d.is_active) : [], selectedDoctor: doctorId ? String(doctorId) : '',
        basePath, csrf, canBook: false,
      }) + (role === 'admin' ? `<div class="card no-print"><h2 class="section">ثبت نوبت برای این پزشک در این روز</h2><p class="hint">پزشک: ${esc(doc?.name || 'انتخاب نشده')}</p><a class="btn" href="/admin/book?doctor=${doctorId || ''}&jalali_date=${encodeURIComponent(jalaliInputValue(gDate))}">رفتن به فرم رزرو</a></div>` : '')
        + (role === 'doctor' ? `<div class="card no-print"><a class="btn" href="/doctor/book?doctor=${user.id}&jalali_date=${encodeURIComponent(jalaliInputValue(gDate))}">رزرو نوبت در این روز برای بیمار</a></div>` : '');
      return page(200, 'تقویم روزانه', body, isAdminLike ? '/admin/calendar' : '/doctor/calendar');
    }
    function reportData(query) {
      const today = todayTehran();
      const fromG = parseJalaliInput(query.from_j) || addDays(today, -30);
      const toG = parseJalaliInput(query.to_j) || today;
      const doctorId = query.doctor_id ? Number(query.doctor_id) : null;
      const speciesId = query.species_id ? Number(query.species_id) : null;
      const where = ['a.deleted_at IS NULL', `substr(datetime(a.starts_at,'+210 minutes'),1,10) BETWEEN ? AND ?`];
      const params = [fromG, toG];
      if (doctorId) { where.push('a.doctor_id=?'); params.push(doctorId); }
      if (speciesId) { where.push('an.species_id=?'); params.push(speciesId); }
      const w = where.join(' AND ');
      const summaryRow = db.prepare(`SELECT COUNT(*) total, SUM(status='done') done, SUM(status='cancelled') cancelled, SUM(status='no_show') no_show, SUM(status='pending') pending FROM appointments a JOIN animals an ON an.id=a.animal_id WHERE ${w}`).get(...params);
      const dayRows = db.prepare(`SELECT substr(datetime(a.starts_at,'+210 minutes'),1,10) d, COUNT(*) c FROM appointments a JOIN animals an ON an.id=a.animal_id WHERE ${w} GROUP BY d ORDER BY d`).all(...params);
      const dailySeries = dayRows.map(r => ({ label: fmtJalali(r.d + 'T12:00:00Z'), count: r.c }));
      const doctorRows = doctorsList().filter(d => !doctorId || d.id === doctorId).map(d => {
        const g = db.prepare(`SELECT status, COUNT(*) c FROM appointments a JOIN animals an ON an.id=a.animal_id WHERE ${w} AND a.doctor_id=? GROUP BY status`).all(...params, d.id);
        const m = Object.fromEntries(g.map(r => [r.status, r.c]));
        return { name: d.name, done: m.done || 0, cancelled: m.cancelled || 0, no_show: m.no_show || 0, pending: m.pending || 0 };
      });
      const speciesRows = db.prepare(`SELECT COALESCE(sp.name, an.species_text, 'نامشخص') species, COUNT(*) c FROM appointments a JOIN animals an ON an.id=a.animal_id LEFT JOIN species sp ON sp.id=an.species_id WHERE ${w} GROUP BY species ORDER BY c DESC`).all(...params)
        .map(r => ({ species: r.species, count: r.c }));
      const raw = apptsEnriched(`WHERE ${w.replaceAll('a.', 'a.')} ORDER BY a.starts_at`, ...params);
      const rawRows = raw.map(a => { const p = tehranParts(new Date(a.starts_at)); return { ...a, jalali: fmtJalali(a.starts_at), time: `${p.hour}:${String(p.minute).padStart(2, '0')}`, species: speciesNameOf(a) }; });
      return { filters: { fromJ: query.from_j || jalaliInputValue(fromG), toJ: query.to_j || jalaliInputValue(toG), doctor_id: query.doctor_id || '', species_id: query.species_id || '' }, summary: { total: summaryRow.total || 0, done: summaryRow.done || 0, cancelled: summaryRow.cancelled || 0, no_show: summaryRow.no_show || 0 }, dailySeries, doctorRows, speciesRows, rawRows };
    }
    function speciesNameOf(a) {
      const an = db.prepare('SELECT sp.name AS sn, an.species_text FROM animals an LEFT JOIN species sp ON sp.id=an.species_id WHERE an.id=?').get(a.animal_id);
      return an?.sn || an?.species_text || 'نامشخص';
    }
    function monitoringData(query) {
      const clauses = [], params = [];
      if (query.actor_id) { clauses.push('l.actor_id=?'); params.push(Number(query.actor_id)); }
      if (query.importance) { clauses.push('l.importance=?'); params.push(query.importance); }
      if (query.entity_type) { clauses.push('l.entity_type LIKE ?'); params.push('%' + query.entity_type + '%'); }
      const fromG = parseJalaliInput(query.from_j), toG = parseJalaliInput(query.to_j);
      if (fromG) { clauses.push(`substr(datetime(l.created_at,'+210 minutes'),1,10) >= ?`); params.push(fromG); }
      if (toG) { clauses.push(`substr(datetime(l.created_at,'+210 minutes'),1,10) <= ?`); params.push(toG); }
      if (query.q) { clauses.push('(l.action LIKE ? OR l.actor_name LIKE ?)'); params.push('%' + query.q + '%', '%' + query.q + '%'); }
      const w = clauses.length ? 'WHERE ' + clauses.join(' AND ') : '';
      const total = db.prepare(`SELECT COUNT(*) c FROM audit_logs l ${w}`).get(...params).c;
      const rows = db.prepare(`SELECT l.* FROM audit_logs l ${w} ORDER BY l.id DESC LIMIT 200`).all(...params)
        .map(r => ({ ...r, jalali: fmtJalali(r.created_at, { withTime: true }) }));
      return { rows, total };
    }
    function sendCsv(filename, rows) {
      const escCsv = (v) => { const str = String(v ?? ''); return /[",\n]/.test(str) ? '"' + str.replaceAll('"', '""') + '"' : str; };
      const csv = '﻿' + rows.map(r => r.map(escCsv).join(',')).join('\n');
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${filename}"` });
      return res.end(csv);
    }
  };
}
