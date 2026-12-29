/**
 * 世界基底（自动） · 世界书构建器（v2.22.0：上帝版封存后回归单本）
 * ------------------------------------------------------------------
 * 为什么还要"构建"而不是直接手写这本书的 JSON：
 *   正文（规则）用 Markdown 写才看得清，但世界书里需要几十个字段的元数据。
 *   两者混在一个 JSON 里，改一句话要在几百行转义里找 —— 必然改错。
 *   所以：元数据在 skeleton.json（content 留空），正文在 frag/*.md，这里拼起来。
 *
 * 源：
 *   books/skeleton.json   书的顶层字段 + 每条条目的完整元数据（content 为空，键顺序保留）
 *   books/entries.json    uid → { file }
 *   books/frag/*.md       条目正文（逐字进世界书）
 *
 * 产物：
 *   世界基底-自动-世界书.json
 *
 * 加一条规则：写一个 frag/*.md → 往 skeleton.json 复制一条条目元数据 → 往 entries.json 加一行。
 *
 * 用法（本目录下）：node build.mjs
 * 守卫见 _test/test-drift.mjs（产物与源一致、字数、全角引号）。
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const 本目录 = dirname(fileURLToPath(import.meta.url));
const check = process.argv.includes('--check');

const 读 = (p) => {
  if (!existsSync(p)) throw new Error('源文件不存在：' + p);
  return readFileSync(p, 'utf8');
};

const 骨架 = JSON.parse(读(join(本目录, 'skeleton.json')));
const 条目表 = JSON.parse(读(join(本目录, 'entries.json')));

if (骨架._variants) throw new Error('skeleton.json 里还有 _variants —— 双版构建已下线（v2.22.0 上帝版封存），请删掉它');
if (!骨架.name) throw new Error('skeleton.json 缺少 name');

const entries = {};
let i = 0;
let 字数 = 0;

for (const uid of Object.keys(条目表)) {
  const 元 = 骨架.entries[uid];
  if (!元) throw new Error('skeleton.entries 里没有 uid=' + uid);

  const 正文 = 读(join(本目录, 'frag', 条目表[uid].file)).replace(/\r\n/g, '\n');
  if (!正文.trim()) throw new Error('片段是空的：' + 条目表[uid].file);
  /* 世界书里的中文一律全角引号 —— ASCII 双引号会破坏 JSON（这条有测试守着） */
  entries[String(i)] = { ...元, uid: i, content: 正文 };
  字数 += 正文.length;
  i++;
}

/* 键顺序沿用 skeleton：name → description → 其它顶层 → entries */
const 书 = { name: 骨架.name, description: 骨架.description };
for (const [k, val] of Object.entries(骨架)) {
  if (k === 'name' || k === 'description' || k === 'entries') continue;
  书[k] = val;
}
书.entries = entries;

const 输出 = '世界基底-自动-世界书.json';
const 输出路径 = join(本目录, 输出);
const 新内容 = JSON.stringify(书, null, 2) + '\n';
if (check) {
  const 旧内容 = existsSync(输出路径) ? readFileSync(输出路径, 'utf8') : null;
  if (旧内容 === 新内容) {
    console.log(`books/${输出}：产物 = 源（${i} 条 · 正文 ${字数} 字）`);
  } else {
    console.error(`✗ books/${输出} 与源不一致（请运行 node books/build.mjs）`);
    process.exit(1);
  }
} else {
  writeFileSync(输出路径, 新内容, 'utf8');
  console.log(`books/${输出}  →  ${i} 条 · 正文 ${字数} 字  ·  ${骨架.name}`);
}
