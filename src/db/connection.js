'use strict';
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { getConfig } = require('../core/config');

/**
 * Opens the SQLite database (node:sqlite, built into Node >= 22.5).
 * Foreign keys are enforced per-connection; WAL + busy_timeout make
 * concurrent writers wait instead of failing immediately.
 */
function openDatabase(dbPath) {
  const file = dbPath || getConfig().dbPath;
  if (file !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = FULL;');
  return db;
}

/** Runs fn inside BEGIN IMMEDIATE (write lock taken up-front) and rolls back on error. */
function withImmediateTx(db, fn) {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try { db.exec('ROLLBACK;'); } catch (_) { /* already rolled back */ }
    throw err;
  }
}

module.exports = { openDatabase, withImmediateTx };
