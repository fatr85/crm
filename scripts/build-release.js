// ساخت بستهٔ نصب ZIP برای cPanel — بدون وابستگی خارجی.
// اجرا: node scripts/build-release.js   (یا: npm run release)
// خروجی: dist/vet-clinic-crm.zip شامل کد، مستندات و راهنمای نصب.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipStore } from '../src/util.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const OUT = path.join(DIST, 'vet-clinic-crm.zip');

// پوشه‌ها و الگوهایی که در بسته قرار می‌گیرند
const INCLUDE_FILES = [
  'package.json', 'server.js', 'README.md', 'PROMPT.md',
  'data/.htaccess',
];
const INCLUDE_DIRS = ['src', 'docs', 'test', 'scripts'];
// فایل‌هایی که نباید در بسته نصب باشند
const EXCLUDE = [
  /(^|\/)\.git(\/|$)/,
  /(^|\/)node_modules(\/|$)/,
  /(^|\/)data\/clinic\.db(-wal|-shm)?$/,
  /(^|\/)data\/installed\.lock$/,
  /(^|\/)data\/backups\/.+/,
  /(^|\/)data\/uploads\/.+/,
  /(^|\/)dist\/.+/,
  /(^|\/)\.DS_Store$/,
];

function walk(dir, base = '') {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = base ? `${base}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);
    if (EXCLUDE.some(re => re.test(rel))) continue;
    if (entry.isDirectory()) out.push(...walk(full, rel));
    else if (entry.isFile()) out.push({ rel, full });
  }
  return out;
}

// نام‌های دارای نویسهٔ غیرلاتین (مثل «راهنمای-نصب.md») نیز باید در ZIP درست ذخیره شوند.

export function buildRelease({ outPath = OUT, quiet = false } = {}) {
  const files = [];
  for (const rel of INCLUDE_FILES) {
    const full = path.join(ROOT, rel);
    if (fs.existsSync(full)) files.push({ name: rel, data: fs.readFileSync(full) });
  }
  for (const dir of INCLUDE_DIRS) {
    const full = path.join(ROOT, dir);
    if (!fs.existsSync(full)) continue;
    for (const f of walk(full, dir)) files.push({ name: f.rel, data: fs.readFileSync(f.full) });
  }
  // راهنمای نصب آسان در ریشهٔ بسته قرار می‌گیرد تا نصب‌کننده آن را ببیند.
  // نام فایل عمداً ASCII است تا روی هاست‌هایی با locale غیر UTF-8 هم درست باز شود؛
  // عنوان فارسی در محتوای فایل آمده است.
  const quick = path.join(ROOT, 'docs', 'deployment', 'cpanel-install.md');
  if (fs.existsSync(quick)) files.push({ name: 'INSTALL-GUIDE.md', data: fs.readFileSync(quick) });

  const zip = zipStore(files);
  fs.mkdirSync(DIST, { recursive: true });
  fs.writeFileSync(outPath, zip);
  const info = {
    path: outPath,
    fileCount: files.length,
    sizeBytes: zip.length,
    builtAt: new Date().toISOString(),
  };
  if (!quiet) {
    console.log(`بستهٔ نصب ساخته شد: ${outPath}`);
    console.log(`  تعداد فایل‌ها: ${info.fileCount}`);
    console.log(`  حجم: ${(info.sizeBytes / 1024).toFixed(1)} کیلوبایت`);
  }
  return info;
}

// اجرای مستقیم
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  buildRelease();
}
