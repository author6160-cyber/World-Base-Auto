#!/usr/bin/env node
/**
 * 一键体检 agent 生成的世界设定。
 * 本体是 ../_test/check-world.mjs —— 这里只做批量调度，不重写规则。
 *
 *   node agent/校验.mjs                # 体检 输出/ 下所有 JSON
 *   node agent/校验.mjs 输出/某世界.json  # 只体检指定文件
 *
 * 退出码：0 全通过 / 1 有未通过的 / 2 还没有可体检的文件。
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const outDir = path.join(here, '输出');
const checker = path.join(root, '_test', 'check-world.mjs');

const args = process.argv.slice(2);
let files;
if (args.length) {
  files = args.map((a) => path.resolve(a));
} else {
  if (!fs.existsSync(outDir)) {
    console.error(`找不到输出目录：${outDir}`);
    process.exit(2);
  }
  files = fs.readdirSync(outDir)
    .filter((f) => f.toLowerCase().endsWith('.json'))
    .sort()
    .map((f) => path.join(outDir, f));
}

if (!files.length) {
  console.error('输出/ 下还没有 JSON。先按 AGENTS.md 生成一份。');
  process.exit(2);
}
if (!fs.existsSync(checker)) {
  console.error(`找不到体检器：${checker}`);
  process.exit(2);
}

let ok = 0, bad = 0;
for (const f of files) {
  console.log('\n' + '='.repeat(64));
  console.log('体检：' + (path.relative(root, f) || f));
  try {
    const out = execFileSync(process.execPath, [checker, f], { encoding: 'utf8', stdio: 'pipe' });
    process.stdout.write(out);
    ok++;
  } catch (e) {
    process.stdout.write(String(e.stdout || ''));
    if (e.stderr) process.stderr.write(String(e.stderr));
    bad++;
  }
}

console.log('\n' + '='.repeat(64));
console.log(`共 ${files.length} 份：通过 ${ok}，未通过 ${bad}`);
process.exit(bad ? 1 : 0);
