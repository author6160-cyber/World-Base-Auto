/* ============================================================
 * ST 原生扩展产物构建器（单一真源 → 零漂移）
 * ------------------------------------------------------------
 * 源：
 *   books/skeleton.json + books/entries.json + books/frag/*.md + books/sub/*.md
 *   script/src/*.js + script/src/09-panel.css
 *
 * 产物（供测试与根目录 index.js 作为 ES Module 直接加载）：
 *   script/编辑器.src.js            由 script/src/* 组装的完整 IIFE 源（供测试与历史兼容）
 *   ext/rules.js                    3 条内置常驻规则（逐字等于 books/frag/*.md）+ RULES_TOKEN_BUDGET
 *   ext/editor.js                   世界基底编辑器 ESM 包装（export function bootEditor）
 *   books/世界基底-自动-世界书.json  可手动导入酒馆的独立规则世界书 JSON
 *
 * 用法：
 *   node ext/build-ext.mjs          生成全部产物
 *   node ext/build-ext.mjs --check  只校验全部产物是否与源逐字一致 + manifest 版本同步
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const check = process.argv.includes('--check');

const EDITOR_MODULES = [
  '00-header.js',
  // [自动内联 ext/shared.js]
  '01-schema.js',
  '02-store.js',
  '03-render-player.js',
  '04-story-inject.js',
  '05-ui-core.js',
  '07-ui-pages.js',
  '08-maint.js',
  '08b-graph-export.js',
  '09-panel.css',
  '09b-panel-actions.js',
  '10-subapi-org.js',
  '10a-subapi-mgr.js',
  '10b-assist.js',
  '11-sheets-export.js',
  '11b-panel-events.js',
  '12-we-engine.js',
  '13-templates-boot.js',
];

function readText(rel, rootDir = ROOT) {
  const p = path.join(rootDir, rel);
  if (!fs.existsSync(p)) throw new Error('源文件不存在：' + rel);
  return fs.readFileSync(p, 'utf8');
}

function inlineSharedModule(rootDir = ROOT) {
  const raw = readText('ext/shared.js', rootDir).replace(/\r\n/g, '\n');
  if (/^\s*import\s+/m.test(raw)) {
    throw new Error('ext/shared.js 必须零依赖自包含，禁止 import 语句');
  }
  if (/^\s*export\s+default\b/m.test(raw) || /^\s*export\s*\{/m.test(raw)) {
    throw new Error('ext/shared.js 必须使用顶层 export const/function 声明，禁止 export default 或 export { ... }');
  }
  const stripped = raw.replace(/^export\s+(?=(?:const|let|var|function|async\s+function)\b)/gm, '');
  const indented = stripped
    .split('\n')
    .map((line) => (line.length ? '  ' + line : ''))
    .join('\n')
    .replace(/\n*$/, '\n');
  return '  /* ---- [auto-inlined from ext/shared.js] ---- */\n' + indented + '  /* ---- [end ext/shared.js] ---- */\n';
}

function assembleEditorSource() {
  const parts = [];
  for (const name of EDITOR_MODULES) {
    const raw = readText(path.join('script/src', name)).replace(/\r\n/g, '\n');
    if (name.endsWith('.css')) {
      const cssBody = raw.replace(/\n$/, '');
      if (cssBody.includes('`') || cssBody.includes('\\')) {
        throw new Error('script/src/' + name + ' 含反引号或反斜杠，需先转义再打包进模板字符串');
      }
      parts.push('  const PANEL_CSS = `\n' + cssBody + '\n`;\n');
    } else {
      parts.push(raw);
      if (name === '00-header.js') {
        parts.push(inlineSharedModule(ROOT));
      }
    }
  }
  return parts.join('');
}

export function buildRulesArtifacts(rootDir = ROOT) {
  const skeleton = JSON.parse(readText('books/skeleton.json', rootDir));
  const entriesMap = JSON.parse(readText('books/entries.json', rootDir));
  if (skeleton._variants) throw new Error('books/skeleton.json 存在废弃字段 _variants');
  if (!skeleton.name) throw new Error('books/skeleton.json 缺少 name');
  const items = [];
  const wbEntries = {};
  let totalChars = 0;
  let wbIdx = 0;

  for (const uid of Object.keys(entriesMap)) {
    const meta = skeleton.entries && skeleton.entries[uid];
    if (!meta) throw new Error('books/skeleton.json 缺少 uid=' + uid);
    const file = entriesMap[uid].file;
    const content = readText(path.join('books/frag', file), rootDir).replace(/\r\n/g, '\n');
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
    wbEntries[String(wbIdx)] = { ...meta, uid: wbIdx, content };
    wbIdx++;
    totalChars += content.length;
  }

  const wbObj = { name: skeleton.name, description: skeleton.description };
  for (const [k, val] of Object.entries(skeleton)) {
    if (k === 'name' || k === 'description' || k === 'entries') continue;
    wbObj[k] = val;
  }
  wbObj.entries = wbEntries;

  /* v5.2.0：副 API 模式（主 AI 只写正文）的规则替换文本 —— books/sub/<同名文件>.md。
   * 只替换 content，位置/深度/顺序沿用主规则（同一 uid），切换模式时不会打乱世界书落位。 */
  const subItems = {};
  const subDir = path.join(rootDir, 'books', 'sub');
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
    const text = readText(path.join('books/frag', protoFile), rootDir).replace(/\r\n/g, '\n');
    const lines = text.split('\n');
    const catOrder = ['世界规则', '地理环境', '律法制度', '势力组织', '角色', '器物', '历史', '力量体系'];
    const extraPrefix = {
      '地理环境': ['- 地理：'],
      '角色': ['- 衣装：', '- 技能：', '- 秘密：', '- 习惯与性癖：', '- 当前状态：'],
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
  const tokenBudget = Number(skeleton.tokenBudget) || 7200;

  const rulesModule = [
    '/* 由 ext/build-ext.mjs 从 books/frag/*.md + books/skeleton.json 自动生成，请勿手改。 */',
    'export const RULES_BOOK_NAME = ' + JSON.stringify(String(skeleton.name || '')) + ';',
    'export const RULES_TOTAL_CHARS = ' + totalChars + ';',
    'export const RULES_TOKEN_BUDGET = ' + tokenBudget + ';',
    'export const BUILTIN_RULES = ' + JSON.stringify(items, null, 2) + ';',
    'export const SUB_RULES = ' + JSON.stringify(subItems, null, 2) + ';',
    'export const PROTOCOL_FILE = ' + JSON.stringify(proto.file) + ';',
    'export const PROTOCOL_TEMPLATE = ' + JSON.stringify({ text: proto.text, cats: proto.cats }, null, 2) + ';',
    'export const CAT_DEFAULT_PROMPTS = ' + JSON.stringify(proto.defaults, null, 2) + ';',
    '',
  ].join('\n');

  return {
    rulesModule,
    worldbookJson: JSON.stringify(wbObj, null, 2) + '\n',
    entryCount: wbIdx,
    totalChars,
    bookName: String(skeleton.name || ''),
  };
}

function wrapIifeAsModule(rawSrc, srcLabel, exportName) {
  const raw = rawSrc.replace(/\r\n/g, '\n');
  const openToken = '\n(() => {\n  \'use strict\';\n';
  const closeToken = '\n})();';
  const openIdx = raw.indexOf(openToken);
  if (openIdx < 0) throw new Error(srcLabel + ' 找不到标准 IIFE 起点：' + JSON.stringify(openToken));
  const closeIdx = raw.lastIndexOf(closeToken);
  if (closeIdx < openIdx) throw new Error(srcLabel + ' 找不到标准 IIFE 终点');
  const tail = raw.slice(closeIdx + closeToken.length);
  if (tail.trim()) throw new Error(srcLabel + ' IIFE 结尾后存在多余代码');

  const header = raw.slice(0, openIdx);
  const body = raw.slice(openIdx + openToken.length, closeIdx);

  return [
    '/* 由 ext/build-ext.mjs 从 ' + srcLabel + ' 自动生成，请勿手改。 */',
    header,
    'export const EDITOR_VERSION = \'' + ((rawSrc.match(/const VERSION\s*=\s*'([\d.]+)'/) || [])[1] || '') + '\';',
    'export function ' + exportName + '() {',
    '  \'use strict\';',
    body,
    '  return { teardown, openPanel, inject, version: VERSION };',
    '}',
    '',
  ].join('\n');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const editorRaw = assembleEditorSource();
  const editorVer = (editorRaw.match(/const VERSION\s*=\s*'([\d.]+)'/) || [])[1];
  if (!editorVer) throw new Error('无法从编辑器脚本源码读取 VERSION');
  const { rulesModule, worldbookJson } = buildRulesArtifacts();

  const outputs = [
    { rel: 'script/编辑器.src.js', content: editorRaw },
    { rel: 'ext/rules.js', content: rulesModule },
    { rel: 'ext/editor.js', content: wrapIifeAsModule(editorRaw, 'script/编辑器.src.js', 'bootEditor') },
    { rel: 'books/世界基底-自动-世界书.json', content: worldbookJson },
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

  for (const rel of ['manifest.json', 'package.json']) {
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) {
      console.error('✗ 缺少根目录 ' + rel);
      bad = true;
    } else {
      const obj = JSON.parse(fs.readFileSync(abs, 'utf8'));
      if (obj.version !== editorVer) {
        if (check) {
          console.error('✗ ' + rel + ' 版本(' + obj.version + ') ≠ 编辑器 VERSION(' + editorVer + ')');
          bad = true;
        } else {
          obj.version = editorVer;
          fs.writeFileSync(abs, JSON.stringify(obj, null, 2) + '\n', 'utf8');
          console.log('同步 ' + rel + ' version → ' + editorVer);
        }
      } else {
        console.log(rel + '：version = ' + obj.version + '（编辑器 ' + editorVer + '）');
      }
    }
  }

  if (bad) process.exit(1);
}
