/* ============================================================
 * ST 原生扩展产物构建器（单一真源 → 零漂移）
 * ------------------------------------------------------------
 * 源：
 *   books/skeleton.json + books/entries.json + books/frag/*.md
 *   script/编辑器.src.js
 *
 * 产物（纯 ASCII 模块路径，供根目录 index.js 作为 ES Module 直接加载）：
 *   ext/rules.js    5 条内置常驻规则（逐字等于 books/frag/*.md）
 *   ext/editor.js   世界基底编辑器 ESM 包装（export function bootEditor）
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
    const scope = 'world_base';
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

  /* v6.0.0：把写入协议 03 拆成「8 个分类段」的元数据（供按聊天启用 / 停用 / 改写分类提示词用）。
   * 默认全启用、无改写时拼装结果与原 03 逐字一致；这里只标记每类的字段键行 + 归属该类的写法行。 */
  function buildProtocolTemplate() {
    const protoFile = Object.values(entriesMap).map((x) => x.file).find((f) => /^03-/.test(f));
    if (!protoFile) throw new Error('找不到 03 写入协议片段（books/entries.json）');
    const text = readText(path.join('books/frag', protoFile)).replace(/\r\n/g, '\n');
    const lines = text.split('\n');
    const catOrder = ['世界规则', '地理环境', '律法制度', '势力组织', '角色', '器物', '历史', '力量体系'];
    const extraPrefix = {
      '地理环境': ['- 地理：'],
      '角色': ['- 衣装：', '- 习惯与性癖：', '- 当前状态：'],
      '历史': ['- 「历史」只记'],
    };
    const cats = {}, defaults = {};
    for (const cat of catOrder) {
      const keyLine = lines.find((l) => l.startsWith('  ' + cat + '（'));
      if (!keyLine) throw new Error('03 写入协议缺少分类键行：' + cat);
      const prefixes = extraPrefix[cat] || [];
      const extras = lines.filter((l) => prefixes.some((p) => l.startsWith(p)));
      if (extras.length !== prefixes.length) throw new Error('03 写入协议分类写法行数量不符：' + cat + '（期望 ' + prefixes.length + '，实际 ' + extras.length + '）');
      cats[cat] = { key: keyLine, extras: extras };
      const dparts = [keyLine.replace(/^  /, '').trim()].concat(extras.map((l) => l.replace(/^- /, '').trim()));
      defaults[cat] = dparts.join('\n');
    }
    return { file: protoFile, text: text, cats: cats, defaults: defaults };
  }
  const proto = buildProtocolTemplate();

  return [
    '/* 由 ext/build-ext.mjs 从 books/frag/*.md + books/skeleton.json 自动生成，请勿手改。 */',
    'export const RULES_BOOK_NAME = ' + JSON.stringify(String(skeleton.name || '')) + ';',
    'export const RULES_TOTAL_CHARS = ' + totalChars + ';',
    'export const BUILTIN_RULES = ' + JSON.stringify(items, null, 2) + ';',
    'export const SUB_RULES = ' + JSON.stringify(subItems, null, 2) + ';',
    'export const PROTOCOL_FILE = ' + JSON.stringify(proto.file) + ';',
    'export const PROTOCOL_TEMPLATE = ' + JSON.stringify({ text: proto.text, cats: proto.cats }, null, 2) + ';',
    'export const CAT_DEFAULT_PROMPTS = ' + JSON.stringify(proto.defaults, null, 2) + ';',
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
if (!editorVer) throw new Error('无法从编辑器脚本源码读取 VERSION');

const outputs = [
  { rel: 'ext/rules.js', content: buildRulesModule() },
  { rel: 'ext/editor.js', content: wrapIifeAsModule('script/编辑器.src.js', 'bootEditor') },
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
    console.log('manifest.json：version = ' + manifest.version + '（编辑器 ' + editorVer + '）');
  }
}

if (bad) process.exit(1);
