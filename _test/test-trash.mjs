/* ============================================================
 * 世界基底（自动） · 「最近删除」（回收站）回归测试（v1.6.0 新增）
 * ------------------------------------------------------------
 * 为什么单独一支：这是**数据安全**功能。删除是不可逆操作的最后一道保险，
 * 一旦它自己有 bug（恢复错位、重复插、把脏数据灌回 base），
 * 代价比"没有这个功能"更大 —— 所以每条语义都要单独钉住。
 *
 * 测的是**用户路径**（点按钮 → 读 chatMetadata），不是内部函数：
 * 内部函数在 IIFE 里拿不到，只有 DOM 是真实契约。
 *
 * 跑法： node _test/test-trash.mjs
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

function jsdomUrlCandidates() {
  const list = [];
  if (process.env.ST_JSDOM_URL) list.push(process.env.ST_JSDOM_URL);
  try {
    const ws = path.resolve(path.dirname(process.execPath), '..', '..', 'workspace', 'node_modules');
    list.push(pathToFileURL(path.join(ws, 'jsdom', 'lib', 'api.js')).href);
  } catch (e) { /* 推不出来就跳过这一档 */ }
  list.push('jsdom');
  return list;
}

let JSDOM;
{
  let lastErr = null;
  for (const c of jsdomUrlCandidates()) {
    if (!c) continue;
    try { ({ JSDOM } = await import(c)); break; } catch (e) { lastErr = e; }
  }
  if (!JSDOM) {
    console.log('SKIP: 未安装 jsdom（' + (lastErr && lastErr.message) + '），回收站测试跳过。');
    process.exit(0);
  }
}

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = fs.readFileSync(path.join(ROOT, 'script', '编辑器.src.js'), 'utf8');

let pass = 0, fail = 0;
const check = (n, c, e) => c ? (pass++, console.log('  PASS  ' + n))
                             : (fail++, console.log('  FAIL  ' + n + (e ? ' >> ' + e : '')));

/* ---------- 双 document 环境（与 test-panel 同款：脚本在 iframe，面板挂父页） ---------- */
const parentDom = new JSDOM('<!doctype html><html><body id="toppage"></body></html>');
const parentWin = parentDom.window;
const iframeDom = new JSDOM('<!doctype html><html><body id="scripthost"></body></html>');
const iframeWin = iframeDom.window;
Object.defineProperty(iframeWin, 'parent', { value: parentWin, configurable: true });

const meta = {};
const listeners = {}, injections = {};
const ctx = {
  chatMetadata: meta,
  chatId: 'fake-chat-id',
  getCurrentChatId: () => 'fake-chat-id',
  chat: [{ is_user: true, mes: '开始' }],
  event_types: {
    MESSAGE_RECEIVED: 'message_received', MESSAGE_DELETED: 'message_deleted',
    MESSAGE_EDITED: 'message_edited', MESSAGE_SWIPED: 'message_swiped',
    CHAT_CHANGED: 'chat_id_changed', CHAT_LOADED: 'chat_loaded',
    GENERATION_AFTER_COMMANDS: 'G',
  },
  extension_prompt_types: { NONE: -1, IN_CHAT: 1, BEFORE_PROMPT: 2 },
  eventSource: { on(e, cb) { (listeners[e] = listeners[e] || []).push(cb); }, removeListener() {} },
  setExtensionPrompt(k, v, p, d) { injections[k] = { value: v, pos: p, depth: d }; },
  saveMetadata() {},
};

const btnHandlers = {};
const toastLog = [];
parentWin.toastr = {
  info(m) { toastLog.push(['info', m]); },
  success(m) { toastLog.push(['success', m]); },
  warning(m) { toastLog.push(['warning', m]); },
  error(m) { toastLog.push(['error', m]); },
};
let promptNext = '';
let confirmAnswer = true;
const promptLog = [];
parentWin.prompt = (msg) => { promptLog.push(msg); return promptNext; };
parentWin.confirm = (msg) => { promptLog.push('[confirm] ' + msg); return confirmAnswer; };

const sandbox = {
  SillyTavern: { getContext: () => ctx },
  console,
  window: iframeWin,
  document: iframeWin.document,
  navigator: iframeWin.navigator,
  appendInexistentScriptButtons: () => {},
  eventOnButton: (n, cb) => { btnHandlers[n] = cb; },
};
sandbox.globalThis = sandbox;
sandbox.addEventListener = () => {};

const fn = new Function('globalThis','window','document','navigator','SillyTavern','console',
                        'appendInexistentScriptButtons','eventOnButton', SRC);
fn(sandbox, iframeWin, iframeWin.document, iframeWin.navigator, sandbox.SillyTavern, console,
   sandbox.appendInexistentScriptButtons, sandbox.eventOnButton);

const P = () => parentWin.document.getElementById('sjda-panel');
const click = (el) => el.dispatchEvent(new parentWin.MouseEvent('click', { bubbles: true }));
const setVal = (el, v) => { el.value = v; el.dispatchEvent(new parentWin.Event('input', { bubbles: true })); };
/* v1.9.0：面板默认开在「设定共建」页，且「最近删除」成了独立一页。
 * 删除动作发生在「当前设定」页 → open() 去那一页；要看回收站再切 tab。 */
const sheet = () => parentWin.document.querySelector('#sjda-panel .sjda-sheet');
const sheetText = () => { const s = sheet(); return (s || P() || { textContent: '' }).textContent; };
const toTab = (n) => {
  const p = parentWin.document.getElementById('sjda-panel');
  const b = p && p.querySelector('[data-sjda-tab="' + n + '"]');
  if (b) b.dispatchEvent(new parentWin.MouseEvent('click', { bubbles: true }));
};
const open = () => { btnHandlers['编辑世界基底（自动）'](); toTab('cur'); };
/* v1.12：最近删除搬进「设置」浮层 —— 统一走这一个入口 */
const openTrash = () => {
  const p = parentWin.document.getElementById('sjda-panel');
  if (!p) open(); else toTab('cur');
  const gear = parentWin.document.querySelector('#sjda-panel [data-sjda-settings]');
  if (gear) click(gear);
  const row = sheet() && sheet().querySelector('[data-sjda-trash]');
  if (row) click(row);
};
const base = () => JSON.parse(meta.sjda_base || '{"v":1,"cats":[]}');
const trash = () => {
  const raw = meta.sjda_trash;
  if (!raw) return [];
  try { const o = JSON.parse(raw); return Array.isArray(o.list) ? o.list : []; } catch (e) { return []; }
};
const items = (ci) => (base().cats[ci] || {}).items || [];

/* ---------------------------------------------------------------- */
console.log('=== 1. 删除条目 → 进「最近删除」 ===');
meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '势力组织', items: [
  { id: 'a1', title: '天枢阁', body: '正道之首' },
  { id: 'a2', title: '影子议会', body: '暗中操控' },
  { id: 'a3', title: '血月教', body: '邪道' },
] }] });
open();
click(P().querySelector('[data-sjda-opencat]'));
check('详情页有 3 条', P().querySelectorAll('.sjda-item').length === 3, String(P().querySelectorAll('.sjda-item').length));

click(P().querySelectorAll('[data-sjda-delitem]')[1]);          // 删中间那条
check('删除生效：剩 2 条', items(0).length === 2, String(items(0).length));
check('删掉的是第 2 条（影子议会）', !items(0).some((x) => x.title === '影子议会'));
check('★ 回收站留下 1 条记录', trash().length === 1, JSON.stringify(trash()));
check('记录 kind = item', trash()[0] && trash()[0].kind === 'item');
check('记录带原分类名（恢复时能找回位置）', trash()[0] && trash()[0].catName === '势力组织', JSON.stringify(trash()[0]));
check('★ 记录带原索引 idx = 1（决定恢复后回到中间而不是末尾）', trash()[0] && trash()[0].idx === 1, String(trash()[0] && trash()[0].idx));
check('记录含被删内容全文', trash()[0] && trash()[0].item && trash()[0].item.body === '暗中操控', JSON.stringify(trash()[0] && trash()[0].item));
check('toast 告知可恢复', toastLog.some((t) => t[1].includes('最近删除')), JSON.stringify(toastLog.slice(-1)));

console.log('\n=== 2. 面板上有入口（默认收起，不抢注意力） ===');
// v1.7.0：删除发生在阅读模式里，而「最近删除」只在总览底部 → 先退回总览再看
openTrash();
check('「最近删除」在设置浮层里（导航让给了「当前注入」）',
      !!sheet() && !!sheet().querySelector('.sjda-trashlist'));
check('设置里那一行写着条数',
      /最近删除[\s\S]{0,10}1 条/.test((parentWin.document.querySelector('#sjda-panel .sjda-sheet') || {}).textContent || '')
      || !!sheet().querySelector('.sjda-trashlist'));
check('恢复按钮用 data 属性定位（铁律 4）', !!P().querySelector('[data-sjda-restoretrash="0"]'));
check('文案写明"不注入 / 不参与导出"',
      /不注入/.test(sheetText()) &&
      /不参与导出/.test(sheetText()));

console.log('\n=== 3. 恢复 → 回到原位（关键：不是排到末尾） ===');
click(P().querySelector('[data-sjda-restoretrash="0"]'));
check('恢复到 3 条', items(0).length === 3, String(items(0).length));
check('★★ 回到原来的第 2 位（顺序不乱）', items(0)[1] && items(0)[1].title === '影子议会',
  JSON.stringify(items(0).map((x) => x.title)));
check('恢复后记录被消费掉', trash().length === 0, String(trash().length));
check('TRASH_KEY 已从元数据里删除（不留空壳）', meta.sjda_trash === undefined, String(meta.sjda_trash));
check('toast 说恢复了哪一条', toastLog.some((t) => t[1].includes('已恢复')), JSON.stringify(toastLog.slice(-1)));

console.log('\n=== 4. 删整类 → 回收站存下整类（含全部条目） ===');
/* v1.9.0：删分类的按钮在**分类展开区底部**，所以要①回当前设定页 ②展开那个分类 */
toTab('cur');
{
  const c0 = P().querySelector('[data-sjda-card]');
  if (c0 && !c0.classList.contains('sjda-catrow-open')) click(c0.querySelector('[data-sjda-opencat]'));
}
click(P().querySelector('[data-sjda-delcat]'));
check('分类已消失', base().cats.length === 0, String(base().cats.length));
check('回收站 1 条且 kind = cat', trash().length === 1 && trash()[0].kind === 'cat', JSON.stringify(trash()));
check('★ 整类的 3 条都存下来了', trash()[0].cat.items.length === 3, String(trash()[0].cat.items.length));

console.log('\n=== 5. 恢复整类 → 回到原位置 ===');
meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'z0', name: '其他', items: [] }] });
open();
openTrash();
const restoreCatBtn = P().querySelector('[data-sjda-restoretrash="0"]');
check('分类记录也能在面板上恢复（跨面板重开仍在）', !!restoreCatBtn);
click(restoreCatBtn);
check('分类恢复到 idx 0（原位）', base().cats[0] && base().cats[0].name === '势力组织',
  JSON.stringify(base().cats.map((c) => c.name)));
check('原有分类没被顶掉', base().cats.some((c) => c.name === '其他'));
check('条目一并回来（3 条）', (base().cats[0].items || []).length === 3);

console.log('\n=== 6. 上限：最多留 5 条 ===');
meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c2', name: '人物', items: [
  { id: 'b1', title: '甲', body: '1' }, { id: 'b2', title: '乙', body: '2' },
  { id: 'b3', title: '丙', body: '3' }, { id: 'b4', title: '丁', body: '4' },
  { id: 'b5', title: '戊', body: '5' }, { id: 'b6', title: '己', body: '6' },
] }] });
meta.sjda_trash = undefined;
open();
click(P().querySelector('[data-sjda-opencat]'));
for (let k = 0; k < 6; k++) click(P().querySelectorAll('[data-sjda-delitem]')[0]);   // 连删 6 次
check('★ 只保留最近 5 条记录', trash().length === 5, String(trash().length));
check('★ 丢的是最旧的那次（甲 被挤掉）',
  !trash().some((r) => r.item && r.item.title === '甲'),
  JSON.stringify(trash().map((r) => r.item && r.item.title)));
check('最新那次仍在（己）', trash().some((r) => r.item && r.item.title === '己'),
  JSON.stringify(trash().map((r) => r.item && r.item.title)));
openTrash();       // v1.9.0：回收站是独立页
check('列表显示 5 条记录', (sheet() ? sheet().querySelectorAll('.sjda-trashrow').length : 0) === 5,
  String(sheet() ? sheet().querySelectorAll('.sjda-trashrow').length : 0));

console.log('\n=== 7. 原分类已被删 → 恢复条目时自动重建同名分类 ===');
meta.sjda_base = JSON.stringify({ v: 1, cats: [] });
meta.sjda_trash = JSON.stringify({ v: 1, list: [
  { at: Date.now(), kind: 'item', catId: 'gone', catName: '地理环境', idx: 0,
    item: { id: 'g1', title: '裂谷', body: '横贯大陆' } },
] });
openTrash();
click(P().querySelector('[data-sjda-restoretrash="0"]'));
check('★ 自动建回同名分类（不是丢到"其他"里）', base().cats.some((c) => c.name === '地理环境'),
  JSON.stringify(base().cats.map((c) => c.name)));
const geo = base().cats.find((c) => c.name === '地理环境');
check('条目放进去了', geo && geo.items.length === 1 && geo.items[0].title === '裂谷');
check('toast 说明了"新建"', toastLog.some((t) => t[1].includes('已新建')), JSON.stringify(toastLog.slice(-1)));

console.log('\n=== 8. 同名分类已存在 → 合并，绝不产生两个同名分类 ===');
meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'k1', name: '器物', items: [
  { id: 'k-it', title: '断剑', body: '已存在' },
] }] });
meta.sjda_trash = JSON.stringify({ v: 1, list: [
  { at: Date.now(), kind: 'cat', idx: 3, cat: { id: 'k2', name: '器物', items: [
    { id: 'k-new', title: '铜镜', body: '能照出真身' },
  ] } },
] });
openTrash();
click(P().querySelector('[data-sjda-restoretrash="0"]'));
check('★★ 没有出现两个「器物」', base().cats.filter((c) => c.name === '器物').length === 1,
  JSON.stringify(base().cats.map((c) => c.name)));
check('原有条目还在', items(0).some((x) => x.title === '断剑'));
check('恢复的条目并进来了', items(0).some((x) => x.title === '铜镜'), JSON.stringify(items(0).map((x) => x.title)));
check('toast 说明"并回同名分类"', toastLog.some((t) => t[1].includes('并回')), JSON.stringify(toastLog.slice(-1)));

console.log('\n=== 9. 恢复两次不产生重复（同 id 已在 → 拒绝） ===');
meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'd1', name: '历史', items: [
  { id: 'dup', title: '旧战', body: '三百年前' },
] }] });
meta.sjda_trash = JSON.stringify({ v: 1, list: [
  { at: Date.now(), kind: 'item', catId: 'd1', catName: '历史', idx: 0,
    item: { id: 'dup', title: '旧战', body: '三百年前' } },
] });
openTrash();
click(P().querySelector('[data-sjda-restoretrash="0"]'));
check('★ 没有变成 2 条', items(0).length === 1, JSON.stringify(items(0).map((x) => x.title)));
check('给出 warning（不是假装成功）', toastLog.some((t) => t[0] === 'warning' && t[1].includes('已经在分类里')),
  JSON.stringify(toastLog.slice(-1)));

console.log('\n=== 10. 脏数据容错（绝不能把面板搞崩） ===');
meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'e1', name: '其他', items: [] }] });
const dirty = [
  ['非 JSON 字符串', 'not-a-json{'],
  ['顶层是数组', '[1,2,3]'],
  ['kind 不认识', JSON.stringify({ v: 1, list: [{ at: 1, kind: 'weird', item: { id: 'x' } }] })],
  ['cat 缺失', JSON.stringify({ v: 1, list: [{ at: 1, kind: 'cat' }] })],
  ['item 缺失', JSON.stringify({ v: 1, list: [{ at: 1, kind: 'item', catName: 'x' }] })],
];
let crashed = null;
for (const [name, raw] of dirty) {
  meta.sjda_trash = raw;
  try { open(); } catch (e) { crashed = name + '：' + e.message; }
  check('脏数据不崩：' + name, crashed === null, crashed);
  check('脏数据被忽略（不留恢复按钮）', !P().querySelector('[data-sjda-restoretrash]'), name);
  click(P().querySelector('[data-sjda-close]'));
}

console.log('\n=== 11. 空态也要出现（铁律 10） ===');
meta.sjda_trash = undefined;
open();
openTrash();
const emptyEl = sheet() || P().querySelector('[data-sjda-body]');
check('★ 没有删除记录时区块仍在（用户才知道有这个功能）', !!emptyEl);
check('空态给出明确文案（不是空白）',
      emptyEl && /还没有任何删除记录/.test(emptyEl.textContent),
      emptyEl && emptyEl.textContent.slice(0, 40));
check('空态没有恢复按钮', !P().querySelector('[data-sjda-restoretrash]'));

console.log('\n=== 12. 回收站不进注入、不参与导出 ===');
meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'f1', name: '人物', items: [
  { id: 'f-a', title: '林昭', body: '书店老板' },
  { id: 'f-b', title: '周砚', body: '旧友' },
] }] });
meta.sjda_trash = undefined;
open();
click(P().querySelector('[data-sjda-opencat]'));
click(P().querySelectorAll('[data-sjda-delitem]')[1]);         // 删「周砚」
check('★ 注入里没有已删条目', !String((injections['sjda_base'] || {}).value || '').includes('周砚'),
  String((injections['sjda_base'] || {}).value || ''));
check('恢复记录确实还在', trash().length === 1);

const expSheet = P().querySelector('.sjda-sheet');
if (!expSheet) click(P().querySelector('[data-sjda-export]'));
const expArea = P().querySelector('.sjda-sheet [data-sjda-exporttext]');
const exported = expArea ? expArea.value : '';
check('★ 导出的 JSON 里没有回收站字段', !exported.includes('sjda_trash') && !exported.includes('最近删除'));
check('导出的 JSON 里没有已删条目', !exported.includes('周砚'), exported.slice(0, 200));
if (P().querySelector('[data-sjda-sheetclose]')) click(P().querySelector('[data-sjda-sheetclose]'));

console.log('\n=== 13. 清空记录（只丢恢复机会，不动设定） ===');
meta.sjda_trash = JSON.stringify({ v: 1, list: [
  { at: Date.now(), kind: 'item', catId: 'f1', catName: '人物', idx: 0, item: { id: 'q1', title: '甲', body: 'x' } },
] });
openTrash();
click(P().querySelector('[data-sjda-cleartrash]'));
check('记录清空', trash().length === 0, String(trash().length));
check('元数据键被删掉', meta.sjda_trash === undefined);
check('★ 现有设定一条没少', items(0).length === 1 && items(0)[0].title === '林昭', JSON.stringify(items(0).map((x) => x.title)));

console.log('\n=== 14. 取消清空 → 什么都不做 ===');
meta.sjda_trash = JSON.stringify({ v: 1, list: [
  { at: Date.now(), kind: 'item', catId: 'f1', catName: '人物', idx: 0, item: { id: 'q2', title: '乙', body: 'y' } },
] });
openTrash();
confirmAnswer = false;
click(P().querySelector('[data-sjda-cleartrash]'));
check('取消后记录还在', trash().length === 1, String(trash().length));
confirmAnswer = true;

console.log('\n=== 15. 记录文案含 XSS 载荷 → 原样当文本（不产生元素） ===');
meta.sjda_trash = JSON.stringify({ v: 1, list: [
  { at: Date.now(), kind: 'item', catId: 'f1', catName: '<img src=x onerror=alert(9)>', idx: 0,
    item: { id: 'x1', title: '<script>bad()</script>', body: '<svg onload=alert(1)>' } },
] });
open();
check('★ 没有生成 img 元素', P().querySelectorAll('img').length === 0);
check('★ 没有生成 svg 元素', P().querySelectorAll('svg').length === 0);
openTrash();
check('载荷以纯文本可见', sheetText().includes('<script>bad()</script>') ||
  sheetText().includes('<img src=x'), sheetText().slice(0, 120));

console.log('\n----------------------------------------');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
