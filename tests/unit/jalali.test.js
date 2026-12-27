'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const j = require('../../src/core/jalali');

test('known Nowruz dates (g2j)', () => {
  assert.deepEqual(j.g2j(2026, 3, 21), { jy: 1405, jm: 1, jd: 1 });
  assert.deepEqual(j.g2j(2000, 3, 20), { jy: 1379, jm: 1, jd: 1 });
});

test('clinic-day boundary: 2026-12-27 is 1405/10/06', () => {
  assert.deepEqual(j.g2j(2026, 12, 27), { jy: 1405, jm: 10, jd: 6 });
});

test('j2g inverts g2j across 1390..1420 (no mismatches)', () => {
  for (let jy = 1390; jy <= 1420; jy++)
    for (let jm = 1; jm <= 12; jm++) {
      const md = jm <= 6 ? 31 : jm <= 11 ? 30 : 29;
      for (let jd = 1; jd <= md; jd++) {
        const g = j.j2g(jy, jm, jd);
        assert.deepEqual(j.g2j(g.gy, g.gm, g.gd), { jy, jm, jd });
      }
    }
});

test('Tehran wall clock 14:30 is stored as 11:00 UTC (UTC+3:30, no DST)', () => {
  const ms = j.jalaliToUtc(1405, 10, 6, 14, 30, 'Asia/Tehran');
  assert.equal(new Date(ms).toISOString(), '2026-12-27T11:00:00.000Z');
});

test('round-trip UTC -> Jalali display in clinic timezone', () => {
  const ms = Date.UTC(2026, 11, 27, 11, 0);
  assert.equal(j.formatJalaliDateTime(ms, 'Asia/Tehran'), '1405/10/06 14:30');
});

test('day boundary: 23:30 Tehran on 1405/10/06 stays on that Jalali day', () => {
  const ms = j.jalaliToUtc(1405, 10, 6, 23, 30, 'Asia/Tehran');
  assert.equal(j.formatJalaliDate(ms, 'Asia/Tehran'), '1405/10/06');
});

test('invalid Jalali date is rejected', () => {
  assert.throws(() => j.j2g(1405, 13, 1));
  assert.throws(() => j.j2g(1405, 1, 32));
});
