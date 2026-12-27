'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { openDatabase } = require('../../src/db/connection');
const { migrateUp } = require('../../src/db/migrate');

const MIN = 60 * 1000;
const T0 = Date.UTC(2027, 0, 10, 8, 0); // fixed UTC base

function fresh() {
  const db = openDatabase(':memory:');
  migrateUp(db);
  db.prepare("INSERT INTO users (email, full_name, password_hash, created_at, updated_at) VALUES ('d@x.ir','Dr','h',0,0)").run();
  db.prepare("INSERT INTO doctors (user_id, created_at, updated_at) VALUES (1,0,0)").run();
  db.prepare("INSERT INTO customers (segment, full_name, phone, created_at, updated_at) VALUES ('clinic','C','0912',0,0)").run();
  db.prepare("INSERT INTO animal_species (name_fa) VALUES ('سگ')").run();
  db.prepare("INSERT INTO animals (customer_id, species_id, name, created_at, updated_at) VALUES (1,1,'Rex',0,0)").run();
  return db;
}

function book(db, { start, end, rest = 5, status = 'confirmed', doctor = 1 }) {
  return db.prepare(`INSERT INTO appointments
    (doctor_id, customer_id, animal_id, starts_at, ends_at, blocked_until, status, created_by_role, created_at, updated_at)
    VALUES (?,1,1,?,?,?,?,'admin',0,0)`).run(doctor, start, end, end + rest * MIN, status);
}

test('FK: doctor row must reference an existing user', () => {
  const db = fresh();
  assert.throws(() => db.prepare("INSERT INTO doctors (user_id, created_at, updated_at) VALUES (999,0,0)").run());
});

test('overlapping booking for the same doctor is rejected by the DB', () => {
  const db = fresh();
  book(db, { start: T0, end: T0 + 30 * MIN });
  assert.throws(() => book(db, { start: T0 + 10 * MIN, end: T0 + 40 * MIN }), /APPT_OVERLAP/);
});

test('rest period counts as occupied: booking starting inside rest is rejected', () => {
  const db = fresh();
  book(db, { start: T0, end: T0 + 30 * MIN, rest: 5 }); // blocked until T0+35
  assert.throws(() => book(db, { start: T0 + 32 * MIN, end: T0 + 60 * MIN }), /APPT_OVERLAP/);
});

test('back-to-back booking exactly after rest is allowed', () => {
  const db = fresh();
  book(db, { start: T0, end: T0 + 30 * MIN, rest: 5 });
  assert.doesNotThrow(() => book(db, { start: T0 + 35 * MIN, end: T0 + 65 * MIN }));
});

test('cancelled booking frees its slot', () => {
  const db = fresh();
  book(db, { start: T0, end: T0 + 30 * MIN, status: 'cancelled' });
  assert.doesNotThrow(() => book(db, { start: T0, end: T0 + 30 * MIN }));
});

test('different doctors may book the same time', () => {
  const db = fresh();
  db.prepare("INSERT INTO users (email, full_name, password_hash, created_at, updated_at) VALUES ('d2@x.ir','Dr2','h',0,0)").run();
  db.prepare("INSERT INTO doctors (user_id, created_at, updated_at) VALUES (2,0,0)").run();
  book(db, { start: T0, end: T0 + 30 * MIN, doctor: 1 });
  assert.doesNotThrow(() => book(db, { start: T0, end: T0 + 30 * MIN, doctor: 2 }));
});

test('moving an existing booking onto another one is rejected on UPDATE too', () => {
  const db = fresh();
  book(db, { start: T0, end: T0 + 30 * MIN });
  book(db, { start: T0 + 60 * MIN, end: T0 + 90 * MIN });
  assert.throws(
    () => db.prepare('UPDATE appointments SET starts_at=?, ends_at=?, blocked_until=? WHERE id=2')
      .run(T0 + 10 * MIN, T0 + 40 * MIN, T0 + 45 * MIN),
    /APPT_OVERLAP/
  );
});

test('invalid time range (ends <= starts) is rejected', () => {
  const db = fresh();
  assert.throws(() => book(db, { start: T0, end: T0 }));
});

test('audit_logs is append-only: UPDATE and DELETE are rejected', () => {
  const db = fresh();
  db.prepare("INSERT INTO audit_logs (occurred_at, action) VALUES (1,'login')").run();
  assert.throws(() => db.prepare("UPDATE audit_logs SET action='x'").run(), /AUDIT_APPEND_ONLY/);
  assert.throws(() => db.prepare('DELETE FROM audit_logs').run(), /AUDIT_APPEND_ONLY/);
});

test('customer segment is restricted to clinic|petshop', () => {
  const db = fresh();
  assert.throws(() => db.prepare("INSERT INTO customers (segment, full_name, phone, created_at, updated_at) VALUES ('other','X','1',0,0)").run());
});

test('a doctor cannot be deleted while referenced by appointments (RESTRICT)', () => {
  const db = fresh();
  book(db, { start: T0, end: T0 + 30 * MIN });
  assert.throws(() => db.prepare('DELETE FROM doctors WHERE id=1').run());
});
