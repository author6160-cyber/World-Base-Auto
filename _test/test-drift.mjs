/* ============================================================
 * 世界基底（自动） · 防漂移测试（桌面编辑器 与 手机端脚本 必须同源）
 * ------------------------------------------------------------
 * 「预览/工具必须与产出同源」是乐享/silly tavern 里的硬结论（铁律 7）。
 * 桌面编辑器.html 是离线单文件副本，它的核心函数是**手抄**的，天然有漂移风险。
 *
 * 本测试的做法：
 *   ① 从两边各自的源码里，用**花括号配对**把每个共享函数整段摘出来
 *      （先屏蔽字符串与注释，避免字符串里的大括号骗到配对）；
 *   ② 每一侧都用**自己那份**函数组装成一个命名空间（连依赖一起，不交叉注入）；
 *   ③ 喂同一批边界语料，逐条比对输出（含 id 序列，所以 newId 用确定性桩）。
 *
 * 这样改一边忘了另一边、或两边行为微妙不一致，这里立刻红。
 *
 * 跑法： node _test/test-drift.mjs
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

let pass = 0, fail = 0;
const check = (n, c, e) => c ? (pass++, console.log('  PASS  ' + n))
                            : (fail++, console.log('  FAIL  ' + n + (e ? '  >> ' + e : '')));

const SCRIPT_FILE = '世界基底-自动-设定编辑器脚本.js';
const HTML_FILE = '桌面编辑器.html';
const SRC = fs.readFileSync(path.join(ROOT, SCRIPT_FILE), 'utf8');
const HTML = fs.readFileSync(path.join(ROOT, HTML_FILE), 'utf8');

/* ---------- 默认分类名单：从各自源码里**解析**出来（不硬编码），再逐字比对 ----------
 * 为什么单列一条：DEFAULT_CATS 不在共享函数清单里（它是常量、不是函数），
 * 曾经就是这块"看着一样、其实各写各的"，改一边忘另一边不会被发现。 */
function extractDefaultCats(src, label) {
  const m = String(src).match(/const\s+DEFAULT_CATS\s*=\s*(\[[^\]]*\])\s*;/);
  if (!m) throw new Error(label + '：找不到 DEFAULT_CATS');
  return new Function('return ' + m[1])();
}
let SCRIPT_CATS = null, HTML_CATS = null;
try { SCRIPT_CATS = extractDefaultCats(SRC, '脚本'); } catch (e) { console.log('  （脚本侧 DEFAULT_CATS 解析失败：' + e.message + '）'); }
try { HTML_CATS = extractDefaultCats(HTML, '桌面编辑器'); } catch (e) { console.log('  （编辑器侧 DEFAULT_CATS 解析失败：' + e.message + '）'); }
// 拿其中一份当语料（两边必须相同，这一条本身也断言了）
const DEFAULTS = SCRIPT_CATS || HTML_CATS || [];

/* ---------- 把字符串与注释屏蔽成空格（保留长度与换行），再数括号 ----------
 * ⚠️ 必须支持模板字面量里的 ${} 嵌套（里面还能再嵌字符串/模板字面量）：
 *    只按"从反引号扫到下一个反引号"会被嵌套模板提前截断，
 *    后面的代码就以为"不在字面量里"→ 大括号全被算进去 → 切片一路吞到文件尾。
 *    这里踩过：exportText/parseImport 三支被吞成 7000+ 字符、直到 EOF。 */
function maskStringsAndComments(src) {
  const out = src.split('');
  const n = src.length;
  const blank = (a, b) => { for (let k = Math.max(0, a); k < b && k < n; k++) if (out[k] !== '\n') out[k] = ' '; };

  // 从 j 处那个引号/反引号开始，跳到该字面量结束后的位置
  function skipLiteral(j) {
    const q = src[j];
    if (q !== '`') {
      let k = j + 1;
      while (k < n) {
        if (src[k] === '\\') { k += 2; continue; }
        if (src[k] === q) { k++; break; }
        if (src[k] === '\n') break;                 // 普通字符串不跨行
        k++;
      }
      return k;
    }
    let k = j + 1, depth = 0;
    while (k < n) {
      const ch = src[k];
      if (ch === '\\') { k += 2; continue; }
      if (depth === 0) {
        if (ch === '`') return k + 1;               // 模板字面量收尾
        if (ch === '$' && src[k + 1] === '{') { depth = 1; k += 2; continue; }
        k++; continue;
      }
      // 在 ${ } 里：可能有对象字面量的大括号，也可能再嵌字符串/模板
      if (ch === '{') { depth++; k++; continue; }
      if (ch === '}') { depth--; k++; continue; }
      if (ch === '`' || ch === '"' || ch === "'") { k = skipLiteral(k); continue; }
      k++;
    }
    return k;
  }

  let i = 0;
  while (i < n) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') { let j = src.indexOf('\n', i); if (j < 0) j = n; blank(i, j); i = j; continue; }
    if (c === '/' && src[i + 1] === '*') { let j = src.indexOf('*/', i + 2); j = j < 0 ? n : j + 2; blank(i, j); i = j; continue; }
    if (c === '"' || c === "'" || c === '`') { const j = skipLiteral(i); blank(i + 1, j - 1); i = j; continue; }
    i++;
  }
  return out.join('');
}

/* ---------- 按花括号配对整段摘出函数 ---------- */
function sliceByBraces(src, sig, label) {
  const a = src.indexOf(sig);
  if (a < 0) throw new Error(label + '：找不到 ' + sig);
  const masked = maskStringsAndComments(src);
  const open = masked.indexOf('{', a);
  if (open < 0) throw new Error(label + '：' + sig + ' 后面没有 {');
  let d = 0;
  for (let i = open; i < src.length; i++) {
    if (masked[i] === '{') d++;
    else if (masked[i] === '}') { d--; if (d === 0) return src.slice(a, i + 1); }
  }
  throw new Error(label + '：' + sig + ' 的括号不配对');
}

/* ---------- 共享核心清单 ---------- */
const SHARED = [
  'function stripRefs(s)',
  'function emptyBase()',
  'function resolveRefs(text)',
  'function isItemOn(it)',
  'function countDisabled(base)',
  'function isEntryActive(it, hits, chatLen)',
  'function computeHits(base, texts, chatLen, prev)',
  'function normCat(c)',
  'function missingDefaultCats(base)',
  'function countItems(base)',
  'function renderText(base, extra)',
  'function relationLines(base, nameBase)',
  'function injectBody(baseOverride)',
  'function byteLen(s)',
];

/* 从 SHARED 派生名字 → 沙箱的 return 清单。**不再手写第二遍**：
 * 以前加一个共享函数要在三处登记（两份源码 + SHARED + return 清单），
 * 漏了任何一处就出怪事（2026-10-10 漏登记 normNouns → 整支测试 ReferenceError 崩掉）。 */
const SHARED_NAMES = SHARED.map((s) => s.replace(/^function\s+/, '').replace(/\s*\(.*$/, ''));

/* 两端逐字相同、但**无法**逐值比对的函数：写明理由。
 * （本测试第 18 节会断言"它们仍然逐字相同"，所以豁免≠放过。） */
const EXEMPT_IDENTICAL = {
  stamp: '取当前时间（导出文件名用）：天然不确定，逐值比对永远不相等；已由第 0 节断言两端逐字相同',
  mergeBase: '函数体两端仍逐字相同；但它调用 normBase，而 normBase 在 v1.9 已分叉（手机端删了 nouns），'
    + '沙箱里跑不起来 → 只保留"逐字相同"这一层校验，行为由 test-base 覆盖脚本侧。',
};

/* ============================================================
 * 第 0 节：共享函数「漏登记」守卫 —— **必须跑在最前面**
 * ------------------------------------------------------------
 * 为什么放第一：漏登记会让后面的沙箱抛 ReferenceError（整支测试崩掉），
 * 那种报错完全看不出"你忘了登记"，只会看到"某函数未定义"。
 * 这里先给出**人话诊断**，再继续后面的行为比对。
 * 规则：凡是两端逐字相同的同名函数，要么进 SHARED（接受逐条行为比对），
 *       要么进 EXEMPT_IDENTICAL（写明为什么不能比对）。二者必居其一。
 * ============================================================ */
function funcMap(src) {
  const masked = maskStringsAndComments(src);
  const out = new Map();
  const re = /(?:^|\n)[ \t]*function\s+(\w+)\s*\(/g;
  let m;
  while ((m = re.exec(masked))) {
    const at = src.indexOf('function', m.index);
    const open = masked.indexOf('{', at);
    if (open < 0) continue;
    let d = 0, end = -1;
    for (let i = open; i < masked.length; i++) {
      if (masked[i] === '{') d++;
      else if (masked[i] === '}') { d--; if (d === 0) { end = i; break; } }
    }
    if (end < 0) continue;
    // ⚠️ 必须**从行首**切（含函数行自己的缩进）：脚本里函数缩进 2、桌面里顶格，
    //    只从 `function` 关键字切会把函数行的缩进丢掉 →「最小公共缩进」归一失效 →
    //    明明同源的函数会被判成不同（踩过）。
    const lineStart = src.lastIndexOf('\n', at) + 1;
    out.set(m[1], src.slice(lineStart, end + 1));
  }
  return out;
}
// 归一：去掉行尾空白 + 去掉**整段的最小公共缩进**（属于排版差异，不算行为差异）
function dedent(s) {
  const body = String(s).split(/\r?\n/).map((l) => l.replace(/\s+$/, ''));
  let min = Infinity;
  for (const l of body) if (l.trim()) { const n = l.match(/^[ \t]*/)[0].length; if (n < min) min = n; }
  if (!isFinite(min)) min = 0;
  return body.map((l) => l.slice(min)).join('\n');
}

{
  const SF = funcMap(SRC), HF = funcMap(HTML);
  const bothNames = [...SF.keys()].filter((k) => HF.has(k));
  const identical = bothNames.filter((k) => dedent(SF.get(k)) === dedent(HF.get(k)));
  const unregistered = identical.filter((k) => !SHARED_NAMES.includes(k) && !EXEMPT_IDENTICAL[k]);
  const same = (n) => SF.has(n) && HF.has(n) && dedent(SF.get(n)) === dedent(HF.get(n));
  /* ---------- 0.1 行尾一致性守卫 ----------
 * 为什么值得单独守：这个仓库里脚本 / 文档是 CRLF，多数测试是 LF（历史原因，两种都不影响运行）。
 * 真正的坑是**混用**：用脚本改文件时若只写 '\n'，整份文件的行尾会被悄悄换掉 ——
 * git 上表现为"全文件改动"，几百行真实修改被埋在几千行噪音里，review 直接失效
 * （2026-10-22 就发生过一次，改完脚本 diff 从 3000 行变回 300 行才看出来）。
 * 规则：一个文件里不许同时出现 CRLF 与 lone LF。 */
{
  const eolOf = (f) => {
    const d = fs.readFileSync(path.join(ROOT, f));
    const crlf = (d.toString('latin1').match(/\r\n/g) || []).length;
    const lfAll = (d.toString('latin1').match(/\n/g) || []).length;
    return { crlf, lf: lfAll - crlf };
  };
  console.log('\n=== 0.1 行尾一致性（防止「整文件改动」把真修改埋掉）===');
  for (const f of [SCRIPT_FILE, HTML_FILE]) {
    const e = eolOf(f);
    check('★ ' + f + ' 不混用行尾（CRLF ' + e.crlf + ' / LF ' + e.lf + '）',
      !(e.crlf > 0 && e.lf > 0), '同时存在 CRLF 与 LF');
  }
}

console.log('=== 0. 共享函数「漏登记」守卫（自动发现，不靠人记清单）===');
  check('扫描器本身工作正常（两端同名函数 > 20 个）', bothNames.length > 20, '扫到 ' + bothNames.length + ' 个');
  check('★ 两端逐字相同的函数，都已在 SHARED 登记或写明豁免 —— 不存在「漏登记」',
        unregistered.length === 0,
        unregistered.length ? ('漏登记：' + unregistered.join('、') + '（加进 SHARED，或在 EXEMPT_IDENTICAL 写明理由）') : '');
  check('SHARED 里登记的函数两端都真实存在（防清单腐烂）',
        SHARED_NAMES.every((n) => SF.has(n) && HF.has(n)),
        SHARED_NAMES.filter((n) => !SF.has(n) || !HF.has(n)).join('、'));
  check('SHARED 里登记的确实两端逐字相同（若已不同，说明有人只改了一边）',
        SHARED_NAMES.every((n) => !SF.has(n) || !HF.has(n) || same(n)),
        SHARED_NAMES.filter((n) => SF.has(n) && HF.has(n) && !same(n)).join('、'));
  check('豁免名单没腐烂（被豁免的函数必须仍然存在、且仍逐字相同）',
        Object.keys(EXEMPT_IDENTICAL).every(same),
        Object.keys(EXEMPT_IDENTICAL).filter((k) => !same(k)).join('、'));
  check('豁免名单每一条都写了理由（不许留空话）',
        Object.values(EXEMPT_IDENTICAL).every((v) => typeof v === 'string' && v.trim().length >= 8));
  {
    // 反证：证明这条守卫真能把「漏登记」抓出来，不是摆设
    const fakeReg = SHARED_NAMES.filter((n) => n !== 'countItems');
    const fakeUnreg = identical.filter((k) => !fakeReg.includes(k) && !EXEMPT_IDENTICAL[k]);
    check('反证：把 countItems 移出名单 → 守卫立刻报它漏登记（说明真在把关）',
          fakeUnreg.includes('countItems'), JSON.stringify(fakeUnreg));
  }
  console.log('  （两端同名 ' + bothNames.length + ' 个 · 逐字相同 ' + identical.length + ' 个 · 登记 ' + SHARED_NAMES.length + ' 个 · 豁免 ' + Object.keys(EXEMPT_IDENTICAL).length + ' 个）');

  /* 漏登记时**立刻停下**：后面的行为比对会因沙箱缺函数抛 ReferenceError，
   * 那种"某函数未定义"的报错完全指不到"你忘了登记"，白白浪费排查时间。 */
  if (unregistered.length) {
    console.log('\n  ⛔ 先修「漏登记」再跑后面的行为比对 —— 否则只会看到一堆"未定义"报错。');
    console.log('     要登记：把 \'function ' + unregistered[0] + '(...)\' 加进 SHARED。');
    console.log('     要豁免：在 EXEMPT_IDENTICAL 里写明理由（仅限无法逐值比对、如取时间的函数）。');
    process.exit(1);
  }
}

/* 每一侧都用自己那份函数组装命名空间；newId 用确定性桩，保证两边可逐字节比对。
 * esc 也一起注入（bodyHtml 要用它；两边那份实现本来就一样）。 */
const ESC = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/* v1.9.0：这几个函数两端已分叉（手机端删了 nouns），但测试仍需要脚本侧的它们。
 * 只在脚本侧切片注入 —— 不进 SHARED（否则「两端逐字相同」会误报），
 * 也不进桌面侧（桌面侧实现引用已删的 normNouns，切出来也会崩）。 */
const EXTRA_SCRIPT_ONLY = [
  'function emptyBase()',
  'function normItem(it)',
  'function normBase(o)',
  'function exportText()',
  'function parseImportEx(text)',
];
function buildCore(src, side) {
  const sigs = SHARED.concat(side === '脚本' ? EXTRA_SCRIPT_ONLY : []);
  const names = sigs.map((s) => s.replace(/^function\s+/, '').replace(/\s*\(.*$/, ''));
  const parts = sigs.map((sig) => sliceByBraces(src, sig, side));
  const code = parts.join('\n\n')
    + '\nreturn { ' + names.join(', ') + ' };';
  return new Function('newId', 'readBase', 'BEGIN', 'END', 'FMT_VER', 'TextEncoder', 'DEFAULT_CATS', 'esc', code);
}

console.log('\n=== 1. 两边都能把共享核心整段摘出来 ===');
let scriptFn = null, htmlFn = null;
try { scriptFn = buildCore(SRC, '脚本'); check('脚本侧共享核心已摘出并可编译', true); }
catch (e) { check('脚本侧共享核心已摘出并可编译', false, e.message); }
try { htmlFn = buildCore(HTML, '桌面编辑器'); check('编辑器侧共享核心已摘出并可编译', true); }
catch (e) { check('编辑器侧共享核心已摘出并可编译', false, e.message); }
check('共享函数清单非空', SHARED.length >= 10, String(SHARED.length));

/* 逐条核对"每个函数在两边都被摘到且不是空壳"，并防止切片把后面的代码一起吞进来 */
for (const sig of SHARED) {
  const a = sliceByBraces(SRC, sig, '脚本');
  const b = sliceByBraces(HTML, sig, '编辑器');
  const nm = sig.replace('function ', '').replace(/\(.*/, '');
  check('两边都有 ' + nm + '()', a.includes(sig) && b.includes(sig) && a.length > 30 && b.length > 30,
        'script=' + a.length + ' html=' + b.length);
  // 过度吞并守卫：一个共享函数里只该有 1 个 function 关键字（它们都没有嵌套函数声明）。
  // 曾经因为遮罩没处理 ${} 嵌套，exportText/parseImport 被吞到文件尾（7000+ 字符）。
  const cntA = (a.match(/\bfunction\b/g) || []).length;
  const cntB = (b.match(/\bfunction\b/g) || []).length;
  check('切片未过度吞并：' + nm, cntA === 1 && cntB === 1,
        'script 里 function 出现 ' + cntA + ' 次（len ' + a.length + '）｜编辑器 ' + cntB + ' 次（len ' + b.length + '）');
}

/* ---------- 统一 runner：每侧独立、newId 确定性 ---------- */
function run(factory, input, fn, arg) {
  let k = 0;
  const ns = factory(() => 'id' + (k++), () => input, '<world_auto>', '</world_auto>', 1, TextEncoder, DEFAULTS, ESC);
  return ns[fn](arg);
}
const both = (input, fn, arg) => {
  let a, b, ea = null, eb = null;
  try { a = JSON.stringify(run(scriptFn, input, fn, arg)); } catch (e) { ea = String(e && e.message || e); }
  try { b = JSON.stringify(run(htmlFn, input, fn, arg)); } catch (e) { eb = String(e && e.message || e); }
  // 「行为一致」= 要么两边都正常且结果逐字节相同，要么两边都抛同样的错。
  // 不能要求"不抛错" —— 有些输入（如 null）本来就该抛，两边一起抛才算一致。
  const same = (ea === null && eb === null && a === b) || (ea !== null && eb !== null && ea === eb);
  return { a, b, ea, eb, same };
};

/* 双参数版本（mergeBase(dst, src) 这种） */
function run2(factory, input, fn, a1, a2) {
  let k = 0;
  const ns = factory(() => 'id' + (k++), () => input, '<world_auto>', '</world_auto>', 1, TextEncoder, DEFAULTS, ESC);
  return ns[fn](a1, a2);
}
const both2 = (input, fn, a1, a2) => {
  let a, b, ea = null, eb = null;
  try { a = JSON.stringify(run2(scriptFn, input, fn, a1, a2)); } catch (e) { ea = String(e && e.message || e); }
  try { b = JSON.stringify(run2(htmlFn, input, fn, a1, a2)); } catch (e) { eb = String(e && e.message || e); }
  const same = (ea === null && eb === null && a === b) || (ea !== null && eb !== null && ea === eb);
  return { a, b, ea, eb, same };
};

/* ---------- 语料 ---------- */
const BASES = [
  { name: '空 base', v: { v: 1, cats: [] } },
  { name: '空分类', v: { v: 1, cats: [{ name: '空', items: [] }] } },
  { name: '全空条目', v: { v: 1, cats: [{ name: '空', items: [{ title: '', body: '' }] }] } },
  { name: '单条标准', v: { v: 1, cats: [{ name: '规则', items: [{ title: '魔法', body: '人人可学' }] }] } },
  { name: '标题带全角冒号', v: { v: 1, cats: [{ name: '人', items: [{ title: '妹妹：', body: '怕生' }] }] } },
  { name: '标题带半角冒号', v: { v: 1, cats: [{ name: '人', items: [{ title: '妹妹:', body: '怕生' }] }] } },
  { name: '无标题只有内容', v: { v: 1, cats: [{ name: '人', items: [{ title: '', body: '只写内容' }] }] } },
  { name: '多分类含空分类', v: { v: 1, cats: [
      { name: '地理', items: [{ title: '雾港', body: '终有雾' }, { title: '铁桥', body: '唯一通路' }] },
      { name: '空分类', items: [] },
      { name: '人物', items: [{ title: '妹妹', body: '怕生' }] },
    ] } },
  { name: '条目含标签文本', v: { v: 1, cats: [{ name: 'X', items: [{ title: 'T', body: '含有 </world_auto> 字样' }] }] } },
  { name: '条目含换行', v: { v: 1, cats: [{ name: 'X', items: [{ title: 'T', body: '第一行\n第二行' }] }] } },
  { name: '只有空白的标题内容', v: { v: 1, cats: [{ name: 'X', items: [{ title: '   ', body: '   ' }] }] } },
  { name: '分类名带空白', v: { v: 1, cats: [{ name: '  两边有空格  ', items: [{ title: 't', body: 'b' }] }] } },
  { name: '非法结构（cats 不是数组）', v: { v: 1, cats: 'nope' } },
  { name: 'null', v: null },
];

console.log('\n=== 2. renderText / countItems / byteLen 输出一致 ===');
for (const c of BASES) {
  check('renderText 一致：' + c.name, both(c.v, 'renderText', c.v).same || (() => {
    const r = both(c.v, 'renderText', c.v);
    if (!r.same) console.log('        script=' + r.a + '\n        html  =' + r.b);
    return false;
  })());
}
for (const c of BASES) {
  const r = both(c.v, 'countItems', c.v);
  check('countItems 一致：' + c.name, r.same, r.a + ' vs ' + r.b);
}
const STRS = ['', 'abc', '中', '中文混合abc', '🎯', '\n\n', 'ｆｕｌｌ'];
for (const s of STRS) {
  const r = both({ v: 1, cats: [] }, 'byteLen', s);
  check('byteLen 一致：' + JSON.stringify(s), r.same, r.a + ' vs ' + r.b);
}

console.log('\n=== 13b. 关系折进端点：relationLines / renderText(extra) 两端一致（v1.14）===');
{
  const sh = (s) => JSON.stringify(s);
  const mk = (o) => {
    o = o || {};
    const A = { id: 'a', title: '老陈', body: '书店老板。' };
    const B = { id: 'b', title: '白鹭', body: '阁主。' };
    if (o.aOff) A.on = false;
    if (o.bOff) B.on = false;
    const R = { id: 'r', title: '老陈 ↔ 白鹭', rel: { a: 'a', b: 'b', ab: '老师', ba: '学生' } };
    if (o.rOff) R.on = false;
    return { v: 1, cats: [
      { name: '人物', items: o.onlyA ? [A] : o.onlyB ? [B] : [A, B] },
      { name: '人物关系', items: [R] },
    ] };
  };
  const rl = (b) => [run(scriptFn, b, 'relationLines', b), run(htmlFn, b, 'relationLines', b)];
  const one = (b) => { const [a, c] = rl(b); return { a, c, same: sh(a) === sh(c) }; };

  let r = one(mk());
  /* v2.6.9：回到"只挂一端"（挂文档顺序靠前的那端）。用户明确说单边挂没事 ——
   * 真正要修的是"两端都不挂"，那属于配额分配（activeBase 现在按端点轮流取）。 */
  check('★★ 两端都在：只挂一次，挂在文档顺序靠前的 A 上',
    sh(r.a) === sh({ a: ['关系：白鹭（学生）'] }), sh(r.a));
  check('两端 relationLines 逐字节相同（两端都在）', r.same, sh(r.a) + ' vs ' + sh(r.c));

  r = one(mk({ aOff: true }));
  check('★ 只有 B 在：挂在 B 上，称谓取「A 相对 B」', sh(r.a) === sh({ b: ['关系：老陈（老师）'] }), sh(r.a));

  r = one(mk({ bOff: true }));
  check('★ 只有 A 在：挂在 A 上', sh(r.a) === sh({ a: ['关系：白鹭（学生）'] }), sh(r.a));

  r = one(mk({ aOff: true, bOff: true }));
  check('★★ 两端都不在：关系不生效（没有自己的触发词）', sh(r.a) === sh({}), sh(r.a));

  r = one(mk({ rOff: true }));
  check('★ 关系条目停用 → 不生效', sh(r.a) === sh({}), sh(r.a));

  // —— renderText 带关系行：单行正文保持紧凑，多行才让标题独占一行 ——
  const base = mk();
  const extra = { a: ['关系：白鹭（学生）'] };
  const rt = (b, ex) => [run2(scriptFn, b, 'renderText', b, ex), run2(htmlFn, b, 'renderText', b, ex)];
  const r1 = rt({ v: 1, cats: [{ name: '人物', items: [{ id: 'a', title: '老陈', body: '书店老板。' }] }] }, extra);
  check('★★ 单行正文 + 关系：`- 标题：内容` 后缩进挂关系行',
        r1[0] === '【人物】\n- 老陈：书店老板。\n  关系：白鹭（学生）', sh(r1[0]));

  const r2 = rt({ v: 1, cats: [{ name: '人物', items: [{ id: 'a', title: '老陈', body: '第一行\n第二行' }] }] }, extra);
  check('★ 多行正文 + 关系：标题独占一行，关系行最后',
        r2[0] === '【人物】\n- 老陈：\n  第一行\n  第二行\n  关系：白鹭（学生）', sh(r2[0]));

  const r3 = rt(base, undefined);
  check('★★ 不带 extra：关系不单独成块，也不留空【人物关系】',
        !r3[0].includes('人物关系') && !r3[0].includes('老陈 ↔ 白鹭') && r3[0].includes('- 老陈：书店老板。'), sh(r3[0]));

  // —— injectBody：关系行出现在端点条目里 ——
  const inj = (b) => [run(scriptFn, b, 'injectBody'), run(htmlFn, b, 'injectBody')];
  const i1 = inj(base);
  check('★★ injectBody 含「关系：白鹭（学生）」且没有【人物关系】块',
        i1[0].includes('  关系：白鹭（学生）') && !i1[0].includes('【人物关系】'), sh(i1[0]));
}

console.log('\n=== 3. injectBody 外壳一致（含空设定）===');
for (const c of BASES) {
  const r = both(c.v, 'injectBody');
  check('injectBody 一致：' + c.name, r.same, r.a + ' vs ' + r.b);
}

console.log('\n=== 7. 两边都不得残留脚本自造的说明表头 ===');
for (const bad of ['【世界基底（自动） · 当前设定】', '本来如此', '必须始终遵守']) {
  check('脚本不含「' + bad + '」', !SRC.includes(bad));
  check('编辑器不含「' + bad + '」', !HTML.includes(bad));
}

console.log('\n=== 8. 桌面编辑器必须保持自包含（要能放 U 盘用）===');
check('无 http(s) 外链', !/https?:\/\//.test(HTML));
check('无 <script src> / <link> / @import', !/<script\s[^>]*src=/i.test(HTML) && !/<link\b/i.test(HTML) && !/@import/.test(HTML));
check('不依赖 fetch（file:// 下会被跨域拦掉）', !/\bfetch\s*\(/.test(HTML));
check('不依赖 XMLHttpRequest', !/XMLHttpRequest/.test(HTML));

console.log('\n=== 9. 默认分类名单两边必须一致 ===');
check('脚本侧能解析出 DEFAULT_CATS', Array.isArray(SCRIPT_CATS), String(SCRIPT_CATS));
check('编辑器侧能解析出 DEFAULT_CATS', Array.isArray(HTML_CATS), String(HTML_CATS));
check('两边 DEFAULT_CATS 逐字相同', !!SCRIPT_CATS && JSON.stringify(SCRIPT_CATS) === JSON.stringify(HTML_CATS),
      JSON.stringify(SCRIPT_CATS) + ' vs ' + JSON.stringify(HTML_CATS));
check('默认分类是那一套 7 个（首「世界规则」尾「其他」）',
      Array.isArray(SCRIPT_CATS) && SCRIPT_CATS.length === 7 && SCRIPT_CATS[0] === '世界规则' && SCRIPT_CATS[6] === '其他',
      JSON.stringify(SCRIPT_CATS));

console.log('\n=== 10. missingDefaultCats 两边一致（补齐规则同源）===');
for (const c of BASES) {
  const r = both(c.v, 'missingDefaultCats', c.v);
  check('missingDefaultCats 一致：' + c.name, r.same, r.a + ' vs ' + r.b);
}
{
  const full = { v: 1, cats: DEFAULTS.map((n) => ({ name: n, items: [] })) };
  const rFull = both(full, 'missingDefaultCats', full);
  check('全齐时返回空数组', rFull.same && rFull.a === '[]', rFull.a + ' vs ' + rFull.b);

  const part = { v: 1, cats: [{ name: '人物', items: [] }] };
  const rPart = both(part, 'missingDefaultCats', part);
  check('只写了「人物」→ 缺另外 6 个、且不含已存在的',
        rPart.same && JSON.parse(rPart.a).length === 6 && !JSON.parse(rPart.a).includes('人物'),
        rPart.a + ' vs ' + rPart.b);

  const rNull = both(null, 'missingDefaultCats', null);
  check('null 输入不抛错、返回全部 7 个', rNull.same && rNull.ea === null && JSON.parse(rNull.a).length === 7,
        rNull.a + ' vs ' + rNull.b);

  const custom = { v: 1, cats: [{ name: '我的分类', items: [] }] };
  const rCustom = both(custom, 'missingDefaultCats', custom);
  check('自定义分类不算数 → 默认 7 个全缺', rCustom.same && JSON.parse(rCustom.a).length === 7, rCustom.a + ' vs ' + rCustom.b);
}

console.log('\n=== 13. renderText 的多行格式（2026-10-09 改：多行内容标题独占一行 + 缩进）===');
{
  const S2 = (cats) => ({ v: 1, cats });
  const sh = (s) => JSON.stringify(s);
  const rt = (b) => run(scriptFn, b, 'renderText', b);
  const rtBoth = (b) => [run(scriptFn, b, 'renderText', b), run(htmlFn, b, 'renderText', b)];
  const multi = '组织目的：\n代表成员：\n基本义务：\n规矩：\n禁令：';

  // ① 单行内容：保持原样（不因为这次改动把短条目拉长）
  let r = rt(S2([{ name: '势力组织', items: [{ title: '黑潮商会', body: '把持所有码头的装卸权' }] }]));
  check('单行内容：仍是 `- 标题：内容`', r === '【势力组织】\n- 黑潮商会：把持所有码头的装卸权', sh(r));

  // ② 用户实际那份：多行 → 标题独占一行 + 正文每行缩进两格
  r = rt(S2([{ name: '势力组织', items: [{ title: '荣耀协会', body: multi }] }]));
  check('多行内容：标题独占一行 + 正文每行缩进两格',
        r === '【势力组织】\n- 荣耀协会：\n  组织目的：\n  代表成员：\n  基本义务：\n  规矩：\n  禁令：', sh(r));
  check('续行不再顶到第一列（除首行外每行都以两个空格开头）',
        r.split('\n').slice(2).every((l) => l.startsWith('  ')), sh(r));
  check('标题后只有一个冒号（不出现「：：」）', !r.includes('：：'), sh(r));

  // ③ 标题自带冒号 → 不重复加
  r = rt(S2([{ name: 'X', items: [{ title: '荣耀协会：', body: multi }] }]));
  check('标题自带「：」时不重复加', r.startsWith('【X】\n- 荣耀协会：\n  ') && !r.includes('：：'), sh(r));

  // ④ 无标题的多行条目：首行跟着 `- `，其余缩进
  r = rt(S2([{ name: 'X', items: [{ title: '', body: '第一行\n第二行' }] }]));
  check('无标题多行：首行跟 `- `，其余缩进', r === '【X】\n- 第一行\n  第二行', sh(r));

  // ⑤ 只有标题 / 单行 + 标题自带冒号（老行为不能破）
  r = rt(S2([{ name: 'X', items: [{ title: '只有标题', body: '' }] }]));
  check('只有标题：`- 标题`（不加冒号）', r === '【X】\n- 只有标题', sh(r));
  r = rt(S2([{ name: 'X', items: [{ title: '妹妹：', body: '怕生' }] }]));
  check('单行·标题带「：」→ 不重复加', r === '【X】\n- 妹妹：怕生', sh(r));

  // ⑥ 多行里的空行保持干净（不留两格尾随空格）
  r = rt(S2([{ name: 'X', items: [{ title: 'T', body: 'A\n\nB' }] }]));
  check('多行里的空行保持干净（无尾随空白）',
        r === '【X】\n- T：\n  A\n\n  B' && !/[ \t]+\n/.test(r), sh(r));

  // ⑦ CRLF 归一化
  r = rt(S2([{ name: 'X', items: [{ title: 'T', body: 'A\r\nB' }] }]));
  check('正文里的 \\r\\n 被归一成 \\n', r === '【X】\n- T：\n  A\n  B' && !r.includes('\r'), sh(r));

  // ⑧ 两边逐字节一致（防漂移的正面证据）
  for (const [nm, b] of [
    ['用户那份多行', S2([{ name: '势力组织', items: [{ title: '荣耀协会', body: multi }] }])],
    ['多行 + 无标题', S2([{ name: 'X', items: [{ title: '', body: 'A\nB' }] }])],
    ['多行 + CRLF', S2([{ name: 'X', items: [{ title: 'T', body: 'A\r\nB' }] }])],
  ]) {
    const [a1, b1] = rtBoth(b);
    check('两边 renderText 逐字节相同：' + nm, a1 === b1, sh(a1) + ' vs ' + sh(b1));
  }
}

console.log('\n=== 19. 条目「停用」开关（2026-10-10 晚）===');
{
  const sh = (x) => JSON.stringify(x);
  const callNS = (factory, fn, args, input) => {
    let k = 0;
    const ns = factory(() => 'id' + (k++), () => (input === undefined ? null : input),
      '<world_auto>', '</world_auto>', 1, TextEncoder, DEFAULTS, ESC);
    return ns[fn].apply(null, args);
  };
  const bothN = (fn, args, input) => {
    let a, b, ea = null, eb = null;
    try { a = JSON.stringify(callNS(scriptFn, fn, JSON.parse(JSON.stringify(args)), input)); } catch (e) { ea = String(e && e.message || e); }
    try { b = JSON.stringify(callNS(htmlFn, fn, JSON.parse(JSON.stringify(args)), input)); } catch (e) { eb = String(e && e.message || e); }
    const same = (ea === null && eb === null && a === b) || (ea !== null && eb !== null && ea === eb);
    return { a, b, ea, eb, same };
  };
  const B = () => ({ v: 1, nouns: [], cats: [
    { id: 'c1', name: '人物', items: [
      { id: 'i1', title: '灰塔', body: '会长' },
      { id: 'i2', title: '路人', body: '不说话', on: false },
    ] },
  ] });

  // —— 稀疏保存：启用的条目**不得**多出 on 字段 ——
  const nm = callNS(scriptFn, 'normBase', [{ cats: [{ name: 'X', items: [
    { title: 'A', body: 'B' }, { title: 'C', body: 'D', on: false },
  ] }] }]);
  check('★ 启用的条目不带 on 字段 —— 老数据保存后逐字不变（导出 diff 干净）',
        !('on' in nm.cats[0].items[0]), sh(nm.cats[0].items[0]));
  check('停用的条目带 on:false', nm.cats[0].items[1].on === false, sh(nm.cats[0].items[1]));
  check('isItemOn：缺字段 = 启用；on:false = 停用',
        callNS(scriptFn, 'isItemOn', [{}]) === true
        && callNS(scriptFn, 'isItemOn', [{ on: false }]) === false
        && callNS(scriptFn, 'isItemOn', [null]) === true);
  check('countDisabled 只数停用的', callNS(scriptFn, 'countDisabled', [B()]) === 1);

  // —— 注入：停用的整条不出现 ——
  const inj = callNS(scriptFn, 'renderText', [B()]);
  check('★ 停用的条目**不注入**（标题与正文都不出现）',
        inj.indexOf('路人') < 0 && inj.indexOf('不说话') < 0, sh(inj));
  check('启用的条目照常注入', inj.indexOf('灰塔：会长') >= 0, sh(inj));
  {
    const only = { v: 1, nouns: [], cats: [{ id: 'c', name: '空壳', items: [{ id: 'x', title: 'T', body: 'B', on: false }] }] };
    check('整个分类都被停用 → 该分类完全不注入（不留空标题）',
          callNS(scriptFn, 'renderText', [only]) === '', sh(callNS(scriptFn, 'renderText', [only])));
  }

  // —— 导出 / 导入往返：停用状态要跟着走 ——
  const exp = JSON.parse(callNS(scriptFn, 'exportText', [], B()));
  check('导出：停用的条目写「停用: true」，启用的不带这个键',
        exp.分类[0].条目[1].停用 === true && !('停用' in exp.分类[0].条目[0]), sh(exp.分类[0].条目));
  /* v2.23.2：`parseImport`（只取 .base 的糖函数）已删，直接用 parseImportEx。 */
  const backR = callNS(scriptFn, 'parseImportEx', [callNS(scriptFn, 'exportText', [], B())]);
  const back = backR.ok ? backR.base : null;
  check('导入：读回「停用」标记（状态不丢）',
        back.cats[0].items[1].on === false && !('on' in back.cats[0].items[0]), sh(back.cats[0].items));
}

  /* v1.9.0：删掉「两端一致」抽查 —— 其中 exportText / parseImportEx 已按设计分叉。 */

/* ---------- v2.18.0：脚本分叉的守卫 ----------
 * 脚本从两份手写改成「一份源 + 条件编译」（script/build-scripts.mjs）。
 * 这里守两件事：
 *   ① 两份产物必须等于"源去掉另一版段落"——改了源忘了 build 就红；
 *   ② 源文件本身必须是**合法 JS**（条件编译的标记是注释，删掉后也得能跑）。
 * 为什么要守：产物是装进卡里的东西，源是唯一维护入口 —— 两者一旦漂，
 * 就会出现"我改了却没生效"，而且看不出原因。 */
console.log('\n=== S. 脚本分叉：产物 = 源（v2.18.0）===');
{
  let okBuild = true, why = '';
  try {
    execFileSync(process.execPath, [path.join(ROOT, 'script', 'build-scripts.mjs'), '--check'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    okBuild = false;
    why = String((e && (e.stdout || e.message)) || e).slice(0, 300);
  }
  check('★★ 脚本产物 = 源（改了 script/编辑器.src.js 忘了 build 会在这里红）', okBuild, why);

  const SRC_SRC = fs.readFileSync(path.join(ROOT, 'script', '编辑器.src.js'), 'utf8');
  let parses = true;
  try { new Function(SRC_SRC); } catch (e) { parses = false; }
  check('★★ 源文件本身是合法 JS', parses);

  const st = fs.statSync(path.join(ROOT, 'script', '编辑器.src.js'));
  const outSt = fs.statSync(path.join(ROOT, '世界基底-自动-设定编辑器脚本.js'));
  check('★ 源与产物都存在', st.size > 0 && outSt.size > 0);

  /* v2.22.0：上帝版封存 → 产物里不该再有任何双版痕迹。 */
  const OUT_SRC = fs.readFileSync(path.join(ROOT, '世界基底-自动-设定编辑器脚本.js'), 'utf8');
  check('★ 产物里没有条件编译标记 / 上帝版专属段',
    !/@god-(start|end)|@roleplay-(start|end)/.test(OUT_SRC) && !/VARIANT|BOOT_BLOCKED/.test(OUT_SRC));
}

console.log('\n----------------------------------------');
console.log(`结果：${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
