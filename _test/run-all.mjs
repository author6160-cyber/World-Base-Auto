/* ============================================================
 * 全量构建与测试统一入口（_test/run-all.mjs）
 * ------------------------------------------------------------
 * 用法：
 *   node _test/run-all.mjs           运行构建守卫与全部 _test/test-*.mjs（允许优雅 SKIP）
 *   node _test/run-all.mjs --strict  严格模式（CI 门禁）：任意 SKIP 或 FAIL 均返回退出码 1
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const strict = process.argv.includes('--strict');

const testFiles = fs
  .readdirSync(__dirname)
  .filter((name) => /^test-.*\.mjs$/.test(name))
  .sort()
  .map((name) => path.join('_test', name));

const tasks = [
  'ext/build-ext.mjs --check',
  'books/build.mjs --check',
  ...testFiles,
];

let passCount = 0;
let skipCount = 0;
let failCount = 0;
let totalAssertPass = 0;
let totalAssertFail = 0;
const skipped = [];
const failed = [];
const startAll = Date.now();

console.log(`=== World-Base-Auto 全量校验（${tasks.length} 项${strict ? ' · STRICT' : ''}）===`);

for (const task of tasks) {
  const parts = task.split(' ');
  const scriptRel = parts[0];
  const args = parts.slice(1);
  const t0 = Date.now();
  const res = spawnSync(process.execPath, [path.join(ROOT, scriptRel), ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 120000,
  });
  const ms = Date.now() - t0;
  const stdout = res.stdout || '';
  const stderr = res.stderr || '';
  const combined = stdout + (stderr ? '\n' + stderr : '');

  const summaryMatch = combined.match(/结果[：:]\s*(\d+)\s*通过\s*\/\s*(\d+)\s*失败/);
  if (summaryMatch) {
    totalAssertPass += Number(summaryMatch[1]);
    totalAssertFail += Number(summaryMatch[2]);
  }

  let status = 'PASS';
  if (res.error || res.status !== 0) {
    status = 'FAIL';
    failCount++;
    failed.push({ task, code: res.status, error: res.error, output: combined.trim() });
  } else if (/^SKIP:/m.test(combined)) {
    status = 'SKIP';
    skipCount++;
    skipped.push({ task, reason: (combined.match(/^SKIP:.*$/m) || ['SKIP'])[0] });
  } else {
    passCount++;
  }

  const badge = status === 'PASS' ? '[PASS]' : status === 'SKIP' ? '[SKIP]' : '[FAIL]';
  const extra = summaryMatch ? ` (${summaryMatch[1]}/${summaryMatch[2]})` : '';
  console.log(`${badge} ${task}${extra}  ${ms}ms`);
  if (status === 'SKIP') {
    const skipLines = combined.split('\n').filter((l) => /^SKIP:/.test(l));
    for (const l of skipLines) console.log(`       ${l}`);
  }
}

const totalMs = Date.now() - startAll;
console.log('------------------------------------------------------------');
console.log(`任务汇总：${passCount} PASS / ${skipCount} SKIP / ${failCount} FAIL  （总耗时 ${totalMs}ms）`);
console.log(`断言汇总：${totalAssertPass} 通过 / ${totalAssertFail} 失败`);

if (failed.length) {
  console.error('\n失败详情：');
  for (const f of failed) {
    console.error(`\n--- ${f.task} (exit=${f.code}) ---`);
    if (f.error) console.error(f.error.message || f.error);
    const lines = f.output ? f.output.split('\n') : [];
    const keyLines = lines.filter((l) => /(^|\s)(FAIL|✗|❌)\b|ReferenceError:|TypeError:|AssertionError:/.test(l)).slice(0, 20);
    if (keyLines.length) {
      console.error('关键错行：');
      for (const kl of keyLines) console.error('  ' + kl);
      console.error('尾部日志：');
    }
    const tail = lines.slice(-30).join('\n');
    if (tail) console.error(tail);
  }
  process.exit(1);
}

if (strict && skipped.length) {
  console.error(`\n✗ --strict 门禁失败：存在 ${skipped.length} 项 SKIP（${skipped.map((s) => s.task).join(', ')}）`);
  process.exit(1);
}
