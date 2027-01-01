/**
 * 世界基底（自动） · 世界书构建器（v6.20.0：复用 ext/build-ext.mjs 单源构建）
 * ------------------------------------------------------------------
 * 源：
 *   books/skeleton.json   书的顶层字段 + 每条条目的完整元数据（content 为空，键顺序保留）
 *   books/entries.json    uid → { file }
 *   books/frag/*.md       条目正文（逐字进世界书）
 *
 * 产物：
 *   books/世界基底-自动-世界书.json
 *
 * 用法：
 *   node books/build.mjs          生成世界书 JSON
 *   node books/build.mjs --check  只校验产物是否与源逐字一致
 * 守卫见 _test/test-drift.mjs（产物与源一致、字数、全角引号）。
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { buildRulesArtifacts } from '../ext/build-ext.mjs';

const 本目录 = dirname(fileURLToPath(import.meta.url));
const rootDir = join(本目录, '..');
const check = process.argv.includes('--check');

const { worldbookJson, entryCount, totalChars, bookName } = buildRulesArtifacts(rootDir);

const 输出 = '世界基底-自动-世界书.json';
const 输出路径 = join(本目录, 输出);
if (check) {
  const 旧内容 = existsSync(输出路径) ? readFileSync(输出路径, 'utf8') : null;
  if (旧内容 === worldbookJson) {
    console.log(`books/${输出}：产物 = 源（${entryCount} 条 · 正文 ${totalChars} 字）`);
  } else {
    console.error(`✗ books/${输出} 与源不一致（请运行 node books/build.mjs）`);
    process.exit(1);
  }
} else {
  writeFileSync(输出路径, worldbookJson, 'utf8');
  console.log(`books/${输出}  →  ${entryCount} 条 · 正文 ${totalChars} 字  ·  ${bookName}`);
}
