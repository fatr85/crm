import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, setDbPathForLock } from '../src/db.js';
import { createApp } from '../src/app.js';
import { seedDemo } from '../src/seed.js';

export async function boot({ seed = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vetclinic-test-'));
  const dbPath = path.join(dir, 'test.db');
  setDbPathForLock(dbPath);
  const db = openDb(dbPath);
  if (seed) seedDemo(db, {});
  const handle = createApp({ db, dbPath });
  const server = http.createServer((req, res) => { handle(req, res).catch(e => { console.error(e); if (!res.headersSent) { res.writeHead(500); res.end('err'); } }); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { db, dbPath, dir, server, base, close: () => new Promise(r => server.close(r)) };
}

export class Client {
  constructor(base) { this.base = base; this.cookies = new Map(); }
  cookieHeader() { return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; '); }
  storeCookies(res) {
    const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const c of setCookies) { const [pair] = c.split(';'); const i = pair.indexOf('='); if (i > 0) this.cookies.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim()); }
  }
  async req(method, pathUrl, { form, headers = {}, rawBody, contentType } = {}) {
    const h = { cookie: this.cookieHeader(), ...headers };
    let body = rawBody;
    if (form) { body = new URLSearchParams(form).toString(); h['content-type'] = 'application/x-www-form-urlencoded'; }
    if (contentType) h['content-type'] = contentType;
    const res = await fetch(this.base + pathUrl, { method, headers: h, body, redirect: 'manual' });
    this.storeCookies(res);
    const text = await res.text();
    return { status: res.status, location: res.headers.get('location') || '', text, headers: res.headers };
  }
  async csrfFrom(pathUrl) {
    const r = await this.req('GET', pathUrl);
    const m = /name="_csrf" value="([^"]+)"/.exec(r.text);
    return m ? m[1] : null;
  }
  async login(email, password) {
    const tok = await this.csrfFrom('/login');
    const r = await this.req('POST', '/login', { form: { email, password, _csrf: tok } });
    return r;
  }
  async postForm(pathUrl, fields, csrfPath) {
    const tok = await this.csrfFrom(csrfPath || pathUrl);
    return this.req('POST', pathUrl, { form: { ...fields, _csrf: tok } });
  }
}

export function userByEmail(db, email) { return db.prepare('SELECT * FROM users WHERE email=?').get(email); }
