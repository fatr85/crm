// آزمون ساخت بستهٔ نصب ZIP: وجود فایل‌های ضروری، نبود فایل‌های حساس، و قابل‌بازیابی بودن.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildRelease } from '../scripts/build-release.js';
import { unzipStore } from '../src/util.js';

let dir, outPath, info, entries;
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vet-release-'));
  outPath = path.join(dir, 'release.zip');
  info = buildRelease({ outPath, quiet: true });
  entries = unzipStore(fs.readFileSync(outPath));
});
after(async () => { fs.rmSync(dir, { recursive: true, force: true }); });

test('ساخت بسته، فایل ZIP معتبر و غیرخالی تولید می‌کند', () => {
  assert.ok(fs.existsSync(outPath));
  assert.ok(info.sizeBytes > 1000);
  assert.ok(info.fileCount > 10);
});

test('بسته شامل فایل‌های اصلی اجرای سامانه است', () => {
  for (const name of ['server.js', 'package.json', 'README.md', 'src/app.js', 'src/db.js']) {
    assert.ok(entries.has(name), `فایل ${name} باید در بسته باشد`);
  }
});

test('بسته شامل ماژول‌های جدید اکشن، ورک‌فلو و ویزارد نصب است', () => {
  for (const name of ['src/actions.js', 'src/workflow.js', 'src/install.js', 'src/hooks.js', 'src/views-actions.js']) {
    assert.ok(entries.has(name), `فایل ${name} باید در بسته باشد`);
  }
});

test('بسته شامل ماژول پیام‌رسان، آزمون‌های زمان‌بندی و مستندات فاز ۱۰ است', () => {
  for (const name of [
    'src/messenger.js',
    'test/messenger.test.js',
    'test/workflow-schedule.test.js',
    'test/cron.test.js',
    'docs/phases/phase-10.md',
    'docs/deployment/cron-setup.md',
  ]) {
    assert.ok(entries.has(name), `فایل ${name} باید در بسته باشد`);
  }
});

test('بسته شامل مستندات و راهنمای نصب است', () => {
  assert.ok(entries.has('docs/README.md'));
  assert.ok(entries.has('docs/deployment/cpanel-install.md'));
  assert.ok(entries.has('INSTALL-GUIDE.md'), 'راهنمای نصب باید در ریشهٔ بسته باشد');
});

test('نام همهٔ فایل‌های بسته ASCII است تا روی هاست با locale غیر UTF-8 هم باز شود', () => {
  for (const name of entries.keys()) {
    // /^[\x20-\x7E]+$/ یعنی فقط کاراکترهای چاپی ASCII
    assert.ok(/^[\x20-\x7E]+$/.test(name), `نام فایل باید ASCII باشد: ${name}`);
  }
});

test('بسته شامل پوشهٔ محافظت‌شدهٔ داده است', () => {
  assert.ok(entries.has('data/.htaccess'));
});

test('بسته شامل پایگاه‌داده، فایل قفل یا بکاپ کاربر نیست', () => {
  for (const name of entries.keys()) {
    assert.ok(!name.endsWith('clinic.db'), `نباید پایگاه‌داده در بسته باشد: ${name}`);
    assert.ok(!name.endsWith('installed.lock'), `نباید فایل قفل در بسته باشد: ${name}`);
    assert.ok(!name.includes('data/backups/'), `نباید بکاپ در بسته باشد: ${name}`);
    assert.ok(!name.includes('data/uploads/'), `نباید آپلود کاربر در بسته باشد: ${name}`);
    assert.ok(!name.includes('.git/'), `نباید .git در بسته باشد: ${name}`);
  }
});

test('محتوای فایل‌های بسته با فایل‌های مخزن یکسان است', () => {
  const appSrc = fs.readFileSync(new URL('../src/app.js', import.meta.url));
  assert.deepEqual(Buffer.from(entries.get('src/app.js')), Buffer.from(appSrc));
});
