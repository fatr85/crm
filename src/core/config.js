'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/**
 * Minimal, dependency-free environment loader + typed config.
 * .env is parsed manually (no dotenv dependency) and values are overridable
 * by real process.env (cPanel injects env vars directly, so .env is optional).
 */

function loadDotEnv() {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  const text = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = val;
  }
}

let _loaded = false;
function ensureLoaded() {
  if (_loaded) return;
  loadDotEnv();
  _loaded = true;
}

function intEnv(key, fallback) {
  const v = process.env[key];
  if (v === undefined || v === '') return fallback;
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : fallback;
}

function boolEnv(key, fallback) {
  const v = process.env[key];
  if (v === undefined || v === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase());
}

function getConfig() {
  ensureLoaded();
  const secret = process.env.APP_SECRET;
  if (!secret || secret.startsWith('CHANGE_ME')) {
    // In production a missing secret is fatal; in development we derive a temp one.
    if (process.env.APP_ENV === 'production') {
      throw new Error('APP_SECRET is not set. Generate one and put it in .env (or the cPanel env editor).');
    }
  }
  const resolvedSecret = secret && !secret.startsWith('CHANGE_ME')
    ? secret
    : crypto.randomBytes(32).toString('base64');

  return {
    env: process.env.APP_ENV || 'development',
    isProd: (process.env.APP_ENV || 'development') === 'production',
    appSecret: resolvedSecret,
    dbPath: process.env.DB_PATH || './data/app.db',
    timezone: process.env.CLINIC_TIMEZONE || 'Asia/Tehran',
    sessionLifetimeMinutes: intEnv('SESSION_LIFETIME_MINUTES', 120),
    installLocked: boolEnv('INSTALL_LOCKED', false),
    backupDir: process.env.BACKUP_DIR || './backups',
    uploadDir: process.env.UPLOAD_DIR || './uploads',
    maxUploadBytes: intEnv('MAX_UPLOAD_BYTES', 5 * 1024 * 1024),
    telegramToken: process.env.TELEGRAM_BOT_TOKEN || '',
    baleToken: process.env.BALE_BOT_TOKEN || '',
    appUrl: process.env.APP_URL || '',
  };
}

module.exports = { getConfig, loadDotEnv };
