'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { openDatabase } = require('./connection');

const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

/** Lists migration files (NNNN_name.sql) sorted by version. */
function listMigrations() {
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => /^\d{4}_[a-z0-9_]+\.sql$/.test(f))
    .sort()
    .map((file) => {
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
      return {
        version: parseInt(file.slice(0, 4), 10),
        name: file,
        sql,
        checksum: crypto.createHash('sha256').update(sql).digest('hex'),
      };
    });
}

function ensureTable(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    checksum TEXT NOT NULL,
    applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );`);
}

/** Applies pending migrations, each in its own transaction. Detects tampered files. */
function migrateUp(db) {
  ensureTable(db);
  const applied = new Map(
    db.prepare('SELECT version, name, checksum FROM schema_migrations ORDER BY version').all()
      .map((r) => [r.version, r])
  );
  const pending = [];
  for (const m of listMigrations()) {
    const done = applied.get(m.version);
    if (done) {
      if (done.checksum !== m.checksum) {
        throw new Error(`Migration ${m.name} was modified after being applied (checksum mismatch).`);
      }
      continue;
    }
    pending.push(m);
  }
  for (const m of pending) {
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(m.sql);
      db.prepare('INSERT INTO schema_migrations (version, name, checksum) VALUES (?, ?, ?)')
        .run(m.version, m.name, m.checksum);
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw new Error(`Migration ${m.name} failed: ${err.message}`);
    }
  }
  return pending.map((m) => m.name);
}

function status(db) {
  ensureTable(db);
  const applied = new Set(db.prepare('SELECT version FROM schema_migrations').all().map((r) => r.version));
  return listMigrations().map((m) => ({ name: m.name, applied: applied.has(m.version) }));
}

module.exports = { migrateUp, status, listMigrations };

if (require.main === module) {
  const cmd = process.argv[2] || 'up';
  const db = openDatabase();
  if (cmd === 'up') console.log('applied:', migrateUp(db));
  else if (cmd === 'status') console.table(status(db));
  else { console.error('usage: migrate.js up|status'); process.exit(1); }
  db.close();
}
