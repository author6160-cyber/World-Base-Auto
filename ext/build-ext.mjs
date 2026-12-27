/* ============================================================
 * ST 原生扩展产物构建器（单一真源 → 零漂移）
 * ------------------------------------------------------------
 * 源：
 *   books/skeleton.json + books/entries.json + books/frag/*.md
 *   script/编辑器.src.js
 *   script/特殊系统.src.js
 *
 * 产物（纯 ASCII 模块路径，供根目录 index.js 作为 ES Module 直接加载）：
 *   ext/rules.js    5 条内置常驻规则（逐字等于 books/frag/*.md）
 *   ext/editor.js   世界基底编辑器 ESM 包装（export function bootEditor）
 *   ext/special.js  特殊系统面板 ESM 包装（export function bootSpecial）
 *
 * 用法：
 *   node ext/build-ext.mjs          生成 ext/*.js
 *   node ext/build-ext.mjs --check  只校验产物是否与源逐字一致 + manifest 版本同步
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const check = process.argv.includes('--check');

function readText(rel) {
  const p = path.join(ROOT, rel);
  if (!fs.existsSync(p)) throw new Error('源文件不存在：' + rel);
  return fs.readFileSync(p, 'utf8');
}

function buildRulesModule() {
  const skeleton = JSON.parse(readText('books/skeleton.json'));
  const entriesMap = JSON.parse(readText('books/entries.json'));
  const items = [];
  let totalChars = 0;

  for (const uid of Object.keys(entriesMap)) {
    const meta = skeleton.entries && skeleton.entries[uid];
    if (!meta) throw new Error('books/skeleton.json 缺少 uid=' + uid);
    const file = entriesMap[uid].file;
    const content = readText(path.join('books/frag', file)).replace(/\r\n/g, '\n');
    if (!content.trim()) throw new Error('规则片段为空：' + file);
    const scope = Number(uid) >= 3 ? 'special' : 'world_base';
    items.push({
      uid: Number(uid),
      file,
      scope,
      comment: String(meta.comment || ''),
      position: Number(meta.position),
      depth: Number(meta.depth),
      order: Number(meta.order),
      content,
    });
    totalChars += content.length;
  }

  /* v5.2.0：副 API 模式（主 AI 只写正文）的规则替换文本 —— books/sub/<同名文件>.md。
   * 只替换 content，位置/深度/顺序沿用主规则（同一 uid），切换模式时不会打乱世界书落位。 */
  const subItems = {};
  const subDir = path.join(ROOT, 'books', 'sub');
  if (fs.existsSync(subDir)) {
    for (const f of fs.readdirSync(subDir).filter((x) => x.endsWith('.md')).sort()) {
      const c = fs.readFileSync(path.join(subDir, f), 'utf8').replace(/\r\n/g, '\n');
      if (c.trim()) subItems[f] = c;
    }
  }

  return [
    '/* 由 ext/build-ext.mjs 从 books/frag/*.md + books/skeleton.json 自动生成，请勿手改。 */',
    'export const RULES_BOOK_NAME = ' + JSON.stringify(String(skeleton.name || '')) + ';',
    'export const RULES_TOTAL_CHARS = ' + totalChars + ';',
    'export const BUILTIN_RULES = ' + JSON.stringify(items, null, 2) + ';',
    'export const SUB_RULES = ' + JSON.stringify(subItems, null, 2) + ';',
    '',
  ].join('\n');
}

function wrapIifeAsModule(srcRel, exportName) {
  const raw = readText(srcRel).replace(/\r\n/g, '\n');
  const openToken = '\n(() => {\n  \'use strict\';\n';
  const closeToken = '\n})();';
  const openIdx = raw.indexOf(openToken);
  if (openIdx < 0) throw new Error(srcRel + ' 找不到标准 IIFE 起点：' + JSON.stringify(openToken));
  const closeIdx = raw.lastIndexOf(closeToken);
  if (closeIdx < openIdx) throw new Error(srcRel + ' 找不到标准 IIFE 终点');
  const tail = raw.slice(closeIdx + closeToken.length);
  if (tail.trim()) throw new Error(srcRel + ' IIFE 结尾后存在多余代码');

  const header = raw.slice(0, openIdx);
  const body = raw.slice(openIdx + openToken.length, closeIdx);

  return [
    '/* 由 ext/build-ext.mjs 从 ' + srcRel + ' 自动生成，请勿手改。 */',
    header,
    'export function ' + exportName + '() {',
    '  \'use strict\';',
    body,
    '  return { teardown, openPanel, inject, version: VERSION };',
    '}',
    '',
  ].join('\n');
}

const editorRaw = readText('script/编辑器.src.js');
const editorVer = (editorRaw.match(/const VERSION\s*=\s*'([\d.]+)'/) || [])[1];
const specialRaw = readText('script/特殊系统.src.js');
const specialVer = (specialRaw.match(/const VERSION\s*=\s*'([\d.]+)'/) || [])[1];
if (!editorVer || !specialVer) throw new Error('无法从脚本源码读取 VERSION');

const outputs = [
  { rel: 'ext/rules.js', content: buildRulesModule() },
  { rel: 'ext/editor.js', content: wrapIifeAsModule('script/编辑器.src.js', 'bootEditor') },
  { rel: 'ext/special.js', content: wrapIifeAsModule('script/特殊系统.src.js', 'bootSpecial') },
];

let bad = false;
for (const item of outputs) {
  const abs = path.join(ROOT, item.rel);
  const old = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null;
  if (old === item.content) {
    console.log(item.rel + '：产物 = 源（' + item.content.split('\n').length + ' 行）');
  } else if (check) {
    console.error('✗ 扩展产物与源不一致（请运行 node ext/build-ext.mjs）：' + item.rel);
    bad = true;
  } else {
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, item.content, 'utf8');
    console.log('写入 ' + item.rel + '（' + item.content.split('\n').length + ' 行）');
  }
}

const manifestPath = path.join(ROOT, 'manifest.json');
if (!fs.existsSync(manifestPath)) {
  console.error('✗ 缺少根目录 manifest.json');
  bad = true;
} else {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (manifest.version !== editorVer) {
    if (check) {
      console.error('✗ manifest.json 版本(' + manifest.version + ') ≠ 编辑器 VERSION(' + editorVer + ')');
      bad = true;
    } else {
      manifest.version = editorVer;
      fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
      console.log('同步 manifest.json version → ' + editorVer);
    }
  } else {
    console.log('manifest.json：version = ' + manifest.version + '（编辑器 ' + editorVer + ' / 特殊系统 ' + specialVer + '）');
  }
}

if (bad) process.exit(1);
