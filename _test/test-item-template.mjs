/* ============================================================
 * 世界基底（自动） · 「条目模板」回归测试（v2.2）
 * ------------------------------------------------------------
 * 这套功能的危险点不是崩溃，是**悄悄改动已有设定**。
 * 所以断言的重点全在「不覆盖」这一侧：
 *   ① 只合并不覆盖：同分类同标题 → 跳过并报数，已有正文一个字不动
 *   ② 分类按名字认：没有就新建，同名分类直接用现成的
 *   ③ 关系条目既不进片段、也不进导入结果（它只在本设定内有意义）
 *   ④ 条目进目标库换新 id（源 id 只在模板内部有效）
 *   ⑤ 条目模板**不参与**新聊天自动套用（那是基础模板的事）
 *
 * 跑法： node _test/test-item-template.mjs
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
    console.log('SKIP: 未安装 jsdom（' + (lastErr && lastErr.message) + '），跳过。');
    process.exit(0);
  }
}

const SRC = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'script', '编辑器.src.js'), 'utf8');

let pass = 0, fail = 0;
const check = (n, c, e) => c ? (pass++, console.log('  PASS  ' + n))
                             : (fail++, console.log('  FAIL  ' + n + (e ? ' >> ' + e : '')));

/* ---------- 双 document 环境（与 test-panel 同构） ---------- */
const parentDom = new JSDOM('<!doctype html><html><body id="toppage"></body></html>');
const parentWin = parentDom.window;
const iframeDom = new JSDOM('<!doctype html><html><body id="scripthost"></body></html>');
const iframeWin = iframeDom.window;
Object.defineProperty(iframeWin, 'parent', { value: parentWin, configurable: true });

const meta = {};
const listeners = {};
const ctx = {
  chatMetadata: meta,
  chatId: 'chat-A', getCurrentChatId: () => 'chat-A',
  chat: [{ is_user: true, mes: '开始' }],
  name1: '白鹭',
  powerUserSettings: { personas: { 'bailu.png': '白鹭' } },
  event_types: {
    MESSAGE_RECEIVED: 'message_received', MESSAGE_DELETED: 'message_deleted',
    MESSAGE_EDITED: 'message_edited', MESSAGE_SWIPED: 'message_swiped',
    CHAT_CHANGED: 'chat_id_changed', CHAT_LOADED: 'chat_loaded',
    GENERATION_AFTER_COMMANDS: 'G', MESSAGE_SENT: 'message_sent',
    PERSONA_CHANGED: 'persona_changed',
  },
  extension_prompt_types: { NONE: -1, IN_CHAT: 1, BEFORE_PROMPT: 2 },
  eventSource: { on(e, cb) { (listeners[e] = listeners[e] || []).push(cb); }, removeListener() {} },
  setExtensionPrompt() {}, saveMetadata() {},
};

const btnHandlers = {};
const toastLog = [];
parentWin.toastr = {
  info(m) { toastLog.push(['info', m]); },
  success(m) { toastLog.push(['success', m]); },
  warning(m) { toastLog.push(['warning', m]); },
  error(m) { toastLog.push(['error', m]); },
};
let confirmAnswer = true;
parentWin.confirm = () => confirmAnswer;
parentWin.prompt = () => '';

const sandbox = {
  SillyTavern: { getContext: () => ctx }, console,
  window: iframeWin, document: iframeWin.document, navigator: iframeWin.navigator,
  appendInexistentScriptButtons: () => {},
  eventOnButton: (n, cb) => { btnHandlers[n] = cb; },
};
sandbox.globalThis = sandbox;
sandbox.addEventListener = () => {};

new Function('globalThis','window','document','navigator','SillyTavern','console',
             'appendInexistentScriptButtons','eventOnButton', SRC)(
  sandbox, iframeWin, iframeWin.document, iframeWin.navigator, sandbox.SillyTavern, console,
  sandbox.appendInexistentScriptButtons, sandbox.eventOnButton);

/* ---------- 全局存储桩 ---------- */
const store = new Map();
ctx.accountStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); },
};
const ITPLKEY = 'sjda_itemtpls';
const itplLib = () => (store.has(ITPLKEY) ? JSON.parse(store.get(ITPLKEY)) : null);
const itplOne = (n) => ((itplLib() && itplLib().list) || []).find((x) => x.name === n) || null;

const P = () => parentWin.document.getElementById('sjda-panel');
const click = (el) => el.dispatchEvent(new parentWin.MouseEvent('click', { bubbles: true }));
const sheet = () => P() && P().querySelector('.sjda-sheet');
const openCur = () => {
  if (!P()) btnHandlers['编辑世界基底（自动）']();
  const tab = P() && P().querySelector('[data-sjda-tab="cur"]');
  if (tab) click(tab);
};
const openTpl = () => {
  openCur();
  click(P().querySelector('[data-sjda-tpl]'));
  return sheet();
};
const closeSheet = () => { const b = P() && P().querySelector('[data-sjda-sheetclose]'); if (b) click(b); };
const base = () => (meta.sjda_base ? JSON.parse(meta.sjda_base) : null);
const picks = () => Array.from(P().querySelectorAll('[data-sjda-itplpick]'));
const pickLabel = (el) => {
  const row = el && el.closest ? el.closest('.sjda-itplrow') : null;
  return row ? row.textContent.trim() : '';
};
const check_ = (el, on) => { el.checked = !!on; el.dispatchEvent(new parentWin.Event('change', { bubbles: true })); };
const setItplName = (v) => { const el = P().querySelector('[data-sjda-itplname]'); if (el) el.value = v; return el; };
const titlesOf = (b) => {
  const x = b || base();
  if (!x) return [];
  return (x.cats || []).reduce((a, c) => a.concat((c.items || []).map((i) => i.title)), []);
};

/* 初始设定：2 条人物 + 1 条势力 + 1 条关系（关系必须被排除） */
const SEED = {
  v: 1,
  cats: [
    { id: 'c1', name: '人物', items: [
      { id: 'i1', title: '白鹭', body: '雾港的引路人' },
      { id: 'i2', title: '青鸟', body: '夜行的信使' },
    ] },
    { id: 'c2', name: '势力组织', items: [{ id: 'i3', title: '天枢阁', body: '正道之首' }] },
    { id: 'c3', name: '人物关系', items: [
      { id: 'i4', title: '白鹭与青鸟', body: '师父与徒弟', rel: { a: 'i1', b: 'i2', ab: '师父', ba: '徒弟' } },
    ] },
  ],
};
meta.sjda_base = JSON.stringify(SEED);

/* ---------------------------------------------------------------- */
console.log('=== 1. 两类模板在同一个浮层里，但分得清 ===');
{
  openTpl();
  const txt = sheet().textContent;
  check('★ 浮层里同时列出「基础模板」「条目模板」两组',
    /基础模板/.test(txt) && /条目模板/.test(txt), txt.slice(0, 140));
  check('★ 每组都有用途说明（整套 vs 片段）',
    /整套设定/.test(txt) && /片段/.test(txt), txt.slice(0, 160));
  check('★ 明说条目模板「只合并不覆盖」（用户拍板的行为）',
    /只合并/.test(txt) && /不覆盖/.test(txt), txt.slice(0, 200));
  check('基础模板的保存按钮写明了是「基础」',
    (P().querySelector('[data-sjda-tplsave]') || {}).textContent === '存为基础模板…',
    (P().querySelector('[data-sjda-tplsave]') || {}).textContent);
  check('条目模板有独立入口（从本聊天挑条目）',
    !!P().querySelector('[data-sjda-itplnew]'));
  check('此时还没有条目模板 → 空态给下一步',
    /还没有条目模板/.test(txt), txt.slice(-120));
}

console.log('\n=== 2. 挑条目：只列可搬的，关系条目不在其中 ===');
{
  click(P().querySelector('[data-sjda-itplnew]'));
  const n = picks().length;
  check('★ 打开挑条目浮层', !!sheet() && /存为条目模板/.test(sheet().textContent));
  check('★★ 只列 3 条（关系条目被排除）', n === 3, String(n));
  check('关系条目的标题不在列表里',
    !picks().some((el) => pickLabel(el).indexOf('白鹭与青鸟') >= 0),
    picks().map(pickLabel).join(' / '));
  check('明说关系条目为什么不在（不是静默少一条）',
    /关系条目不在其中/.test(sheet().textContent), sheet().textContent.slice(0, 160));
  check('有名称输入框', !!P().querySelector('[data-sjda-itplname]'));
  check('初始「已选 0 条」', /已选 0 条/.test(sheet().textContent), sheet().textContent.slice(0, 120));
}

console.log('\n=== 3. 勾选计数随勾选变化（不重绘、不丢滚动） ===');
{
  check_(picks()[0], true);
  check('勾 1 条 → 计数 1', /已选 1 条/.test(sheet().textContent), sheet().textContent.slice(0, 120));
  check_(picks()[2], true);
  check('跨分类再勾 1 条 → 计数 2', /已选 2 条/.test(sheet().textContent), sheet().textContent.slice(0, 120));
  check('浮层没被整块重建（还能看到全选按钮）', !!P().querySelector('[data-sjda-itplall]'));
}

console.log('\n=== 4. 保存：只存勾中的，跨分类保留 ===');
{
  setItplName('片段A');
  click(P().querySelector('[data-sjda-itplsave]'));
  const t = itplOne('片段A');
  check('★ 存进独立的库（不是基础模板库）',
    !!t && !store.has('sjda_templates'), JSON.stringify(Object.keys(Object.fromEntries(store))));
  check('★ 只存了勾中的 2 条', !!t && t.base.cats.reduce((a, c) => a + c.items.length, 0) === 2,
    t && JSON.stringify(t.base.cats.map((c) => [c.name, c.items.length])));
  check('跨分类都保住了（人物 + 势力组织）',
    !!t && t.base.cats.map((c) => c.name).sort().join(',') === '人物,势力组织',
    t && t.base.cats.map((c) => c.name).join(','));
  check('没有把整份设定塞进去（分类数 2 不是 3）', !!t && t.base.cats.length === 2, t && String(t.base.cats.length));
  check('存完自动回到模板浮层，能立刻看到这一行',
    !!sheet() && /片段A/.test(sheet().textContent), sheet() ? sheet().textContent.slice(-200) : '(没回)');
  check('行上写了条数与分类', /2 条 · 人物/.test(sheet().textContent), sheet().textContent.slice(-200));
  check('行上有「导入…」而不是「套用到本聊天」（两类语义不同）',
    !!P().querySelector('[data-sjda-itpluse="片段A"]') && !P().querySelector('[data-sjda-tpluse="片段A"]'));
}

console.log('\n=== 5. 导入：合并进当前设定，分类按名字认 ===');
{
  /* 换到一个只有「人物」分类的聊天（模拟别的世界观/别的角色） */
  meta.sjda_base = JSON.stringify({ v: 1, cats: [
    { id: 'x1', name: '人物', items: [{ id: 'x2', title: '路人甲', body: '不重要的人' }] },
  ] });
  closeSheet();
  openTpl();
  click(P().querySelector('[data-sjda-itpluse="片段A"]'));
  check('导入浮层默认全选（多数场景就是整份都要）', picks().length === 2 && picks().every((el) => el.checked),
    picks().map((el) => el.checked + ':' + pickLabel(el)).join(' / '));
  check('导入浮层也写明不覆盖', /只合并/.test(sheet().textContent), sheet().textContent.slice(0, 140));
  click(P().querySelector('[data-sjda-itplapply="片段A"]'));
  const b = base();
  check('★ 人物分类里多出白鹭', titlesOf(b).indexOf('白鹭') >= 0, JSON.stringify(titlesOf(b)));
  check('★ 没有的分类（势力组织）被自动新建', (b.cats || []).some((c) => c.name === '势力组织'),
    (b.cats || []).map((c) => c.name).join(','));
  check('原有条目一条没少', titlesOf(b).indexOf('路人甲') >= 0, JSON.stringify(titlesOf(b)));
  check('原有正文没被改', (b.cats.find((c) => c.name === '人物').items.find((i) => i.title === '路人甲') || {}).body === '不重要的人');
  check('toast 报出导入了多少条', toastLog.some((x) => x[1].indexOf('已导入 2 条') >= 0), JSON.stringify(toastLog.slice(-1)));
  const ids = (b.cats || []).reduce((a, c) => a.concat((c.items || []).map((i) => i.id)), []);
  check('★ 新条目的 id 与模板里的不同（不会和别的聊天撞）',
    new Set(ids).size === ids.length && ids.indexOf('i1') < 0 && ids.indexOf('i3') < 0, JSON.stringify(ids));
}

console.log('\n=== 6. 同名跳过：绝不覆盖，且报出跳了几条 ===');
{
  /* 本聊天已有「白鹭」但正文不同 —— 导入后必须保持我这边的版本 */
  const before = base();
  const cat = before.cats.find((c) => c.name === '人物');
  cat.items.find((i) => i.title === '白鹭').body = '我这边的白鹭，改过';
  meta.sjda_base = JSON.stringify(before);
  closeSheet();
  openTpl();
  click(P().querySelector('[data-sjda-itpluse="片段A"]'));
  toastLog.length = 0;
  click(P().querySelector('[data-sjda-itplapply="片段A"]'));
  const after = base();
  const bai = after.cats.find((c) => c.name === '人物').items.filter((i) => i.title === '白鹭');
  check('★★ 同名条目没有被覆盖（正文仍是我改过的那句）',
    bai.length === 1 && bai[0].body === '我这边的白鹭，改过', JSON.stringify(bai));
  check('★★ 也不产生第二条同名', bai.length === 1, String(bai.length));
  check('★ 全部同名时明确告知「没导入」并说明原因',
    toastLog.some((x) => x[0] === 'warning' && x[1].indexOf('都已经有了') >= 0), JSON.stringify(toastLog));
  check('设定条数没有变化',
    titlesOf(after).length === titlesOf(before).length, titlesOf(after).length + ' vs ' + titlesOf(before).length);
}

console.log('\n=== 7. 部分导入：只勾一条就只进一条 ===');
{
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'y1', name: '人物', items: [] }] });
  closeSheet();
  openTpl();
  click(P().querySelector('[data-sjda-itpluse="片段A"]'));
  const all = picks();
  check_(all[0], false);          // 取消「人物」那条，只留「势力组织」那条
  click(P().querySelector('[data-sjda-itplapply="片段A"]'));
  const t = titlesOf();
  check('★ 只导入了还勾着的那一条', t.length === 1, JSON.stringify(t));
  check('导入的是被勾中的那条（天枢阁）', t[0] === '天枢阁', JSON.stringify(t));
}

console.log('\n=== 8. 空勾选 / 空名称：给可读原因，不静默失败 ===');
{
  closeSheet();
  openTpl();
  click(P().querySelector('[data-sjda-itplnew]'));
  toastLog.length = 0;
  setItplName('');                // 名称空
  check_(picks()[0], true);
  click(P().querySelector('[data-sjda-itplsave]'));
  check('★ 名称为空 → 拒存并说清要先起名',
    toastLog.some((x) => x[0] === 'warning' && x[1].indexOf('起个名字') >= 0), JSON.stringify(toastLog));
  check('拒存后浮层还在（不用重挑）', !!P().querySelector('[data-sjda-itplname]'));

  setItplName('空片段');
  for (const el of picks()) check_(el, false);
  toastLog.length = 0;
  click(P().querySelector('[data-sjda-itplsave]'));
  check('★ 一条都没勾 → 拒存并说明',
    toastLog.some((x) => x[0] === 'warning' && x[1].indexOf('一条都没勾') >= 0), JSON.stringify(toastLog));
  check('没有把空模板写进库', !itplOne('空片段'), JSON.stringify(itplLib()));
}

console.log('\n=== 9. 改名 / 删除（只动模板，不动任何聊天） ===');
{
  closeSheet();
  openTpl();
  const before = JSON.stringify(base());
  parentWin.prompt = () => '片段A2';
  click(P().querySelector('[data-sjda-itplren="片段A"]'));
  check('★ 改名生效', !!itplOne('片段A2') && !itplOne('片段A'), JSON.stringify((itplLib().list || []).map((x) => x.name)));
  check('改名不动本聊天设定', JSON.stringify(base()) === before);

  confirmAnswer = false;
  click(P().querySelector('[data-sjda-itpldel="片段A2"]'));
  check('取消删除 → 模板还在', !!itplOne('片段A2'));
  confirmAnswer = true;
  click(P().querySelector('[data-sjda-itpldel="片段A2"]'));
  check('★ 确认后删掉', !itplOne('片段A2'), JSON.stringify(itplLib()));
  check('删模板不动本聊天设定', JSON.stringify(base()) === before);
  parentWin.prompt = () => '';
}

console.log('\n=== 10. 关系条目：就算出现在库里，导入也不会带进去 ===');
{
  /* 手改库（模拟旧数据 / 用户手工编辑）：模板里塞一条带 rel 的条目 */
  store.set(ITPLKEY, JSON.stringify({ v: 1, list: [{
    name: '脏片段',
    base: { v: 1, cats: [
      { id: 'z1', name: '人物', items: [{ id: 'z3', title: '正常条目', body: '可以搬的' }] },
      { id: 'z4', name: '人物关系', items: [
        { id: 'z2', title: '坏关系', body: '关系：师父', rel: { a: 'i1', b: 'i2', ab: '师父', ba: '徒弟' } },
      ] },
    ] },
    updatedAt: '2026-11-16 10:00',
  }] }));
  meta.sjda_base = JSON.stringify({ v: 1, cats: [] });
  closeSheet();
  openTpl();
  click(P().querySelector('[data-sjda-itpluse="脏片段"]'));
  check('★ 导入列表里只有可搬的那条', picks().length === 1, String(picks().length));
  check('★★ 带 rel 的条目压根不出现在列表里（点进去也只会变孤儿）',
    !picks().some((el) => pickLabel(el).indexOf('坏关系') >= 0), picks().map(pickLabel).join(' / '));
  click(P().querySelector('[data-sjda-itplapply="脏片段"]'));
  const b = base();
  const all = (b.cats || []).reduce((a, c) => a.concat(c.items || []), []);
  check('正常条目导进来了', all.some((i) => i.title === '正常条目'), JSON.stringify(all.map((i) => i.title)));
  check('坏了的那条没进来', !all.some((i) => i.title === '坏关系'), JSON.stringify(all.map((i) => i.title)));
  check('★★ 结果里没有任何 rel 字段（绝不会产生指向不存在 id 的孤儿关系）',
    all.every((i) => !i.rel), JSON.stringify(all));
}

console.log('\n=== 11. 不参与新聊天自动套用（那是基础模板的事） ===');
{
  store.set(ITPLKEY, JSON.stringify({ v: 1, list: [{
    name: '片段B',
    base: { v: 1, cats: [{ id: 'q1', name: '人物', items: [{ id: 'q2', title: '不该出现', body: 'x' }] }] },
    updatedAt: '2026-11-16 10:00',
  }] }));
  Object.keys(meta).forEach((k) => delete meta[k]);
  (listeners[ctx.event_types.CHAT_CHANGED] || []).forEach((f) => f());
  check('★★ 新聊天不受条目模板影响（落回默认分类骨架）',
    (base().cats || []).length === 7 && titlesOf().length === 0,
    JSON.stringify((base().cats || []).map((c) => c.name)));
  check('条目模板库还在（没被自动套用消耗掉）', !!itplOne('片段B'));
}

console.log('\n=== 12. XSS：条目标题是用户文本，必须当文本 ===');
{
  meta.sjda_base = JSON.stringify({ v: 1, cats: [
    { id: 'w1', name: '人物', items: [{ id: 'w2', title: '<img src=x>坏人', body: 'x' }] },
  ] });
  closeSheet();
  openTpl();
  click(P().querySelector('[data-sjda-itplnew]'));
  check('★ 挑条目列表不产生 img 元素', P().querySelectorAll('img').length === 0,
    String(P().querySelectorAll('img').length));
  check('标题原样以文本可见', sheet().textContent.indexOf('<img src=x>坏人') >= 0,
    sheet().textContent.slice(-120));
}

console.log('\n=== 13. 分类已满：导入不能绕过条目上限 ===');
{
  /* 手写条目有 MAX_ITEMS=400 的闸门；导入若不管，就成了绕过它的后门。 */
  const fullItems = [];
  for (let i = 0; i < 400; i++) fullItems.push({ id: 'f' + i, title: '旧条目' + i, body: 'x' });
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'g1', name: '人物', items: fullItems }] });
  store.set(ITPLKEY, JSON.stringify({ v: 1, list: [{
    name: '一条片段',
    base: { v: 1, cats: [{ id: 'h1', name: '人物', items: [{ id: 'h2', title: '挤不进去的', body: 'y' }] }] },
    updatedAt: '2026-11-16 10:00',
  }] }));
  closeSheet();
  openTpl();
  click(P().querySelector('[data-sjda-itpluse="一条片段"]'));
  toastLog.length = 0;
  click(P().querySelector('[data-sjda-itplapply="一条片段"]'));
  const cat = base().cats.find((c) => c.name === '人物');
  check('★★ 分类已满时不再往里塞（导入不是绕过 400 条上限的后门）', cat.items.length === 400, String(cat.items.length));
  check('★ 明确告知是因上限没导入',
    toastLog.some((x) => x[0] === 'warning' && x[1].indexOf('上限') >= 0), JSON.stringify(toastLog));
  check('原有 400 条一条没少',
    cat.items.filter((i) => String(i.title).indexOf('旧条目') === 0).length === 400,
    String(cat.items.length));
}

console.log('\n=== 14. 整份被换掉时，「本聊天由哪套模板起」必须失效 ===');
{
  /* 导入替换：整份设定换掉 → 模板血统不再成立。
   * 不清的话，之后切 persona 的提示条会拿一份早已不存在的血统来比较。 */
  meta.sjda_tpl_used = JSON.stringify({ name: '旧模板', persona: '白鹭', avatar: 'bailu.png' });
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'k1', name: '人物', items: [{ id: 'k2', title: '旧', body: 'x' }] }] });
  closeSheet();
  openCur();
  click(P().querySelector('[data-sjda-import]'));
  const ta = P().querySelector('[data-sjda-importtext]');
  check('导入浮层打开了', !!ta);
  ta.value = JSON.stringify({ v: 1, cats: [{ id: 'm1', name: '人物', items: [{ id: 'm2', title: '导入来的', body: 'y' }] }] });
  confirmAnswer = true;
  click(P().querySelector('[data-sjda-sheetok]'));
  check('★★ 导入替换后 sjda_tpl_used 被清掉', meta.sjda_tpl_used === undefined, String(meta.sjda_tpl_used));
  check('替换本身生效了', titlesOf().indexOf('导入来的') >= 0, JSON.stringify(titlesOf()));
}

console.log('\n=== 15. 快照换回同样让模板血统失效 ===');
{
  meta.sjda_trash = JSON.stringify({ v: 1, list: [{
    at: Date.now(), kind: 'all', reason: '测试快照',
    base: { v: 1, cats: [{ id: 'p1', name: '人物', items: [{ id: 'p2', title: '快照里的', body: 'z' }] }] },
  }] });
  meta.sjda_tpl_used = JSON.stringify({ name: '另一套', persona: '白鹭', avatar: 'bailu.png' });
  closeSheet();
  openCur();
  click(P().querySelector('[data-sjda-settings]'));
  click(P().querySelector('[data-sjda-trash]'));
  check('回收站浮层打开了', !!P().querySelector('[data-sjda-restoretrash]'));
  click(P().querySelector('[data-sjda-restoretrash="0"]'));
  check('★★ 换回快照后 sjda_tpl_used 也被清掉', meta.sjda_tpl_used === undefined, String(meta.sjda_tpl_used));
  check('快照内容确实换回来了', titlesOf().indexOf('快照里的') >= 0, JSON.stringify(titlesOf()));
}

console.log('\n=== 16. 全局存储不可用 → 说明页，不崩 ===');
{
  delete ctx.accountStorage;
  delete ctx.extensionSettings;
  delete ctx.saveSettingsDebounced;
  closeSheet();
  openCur();
  click(P().querySelector('[data-sjda-tpl]'));
  check('★ 仍能打开浮层', !!sheet());
  check('★ 说清「用不了」及原因', /全局存储/.test(sheet().textContent), sheet().textContent.slice(0, 120));
  check('★ 明确写「设定本身不受影响」', /不受影响/.test(sheet().textContent));
}

console.log('\n=== 17. 基础模板也能挑条目存（关系按两端自动带上） ===');
{
  /* 上一节把全局存储的桩删了（测「不可用」），这里补回来 —— 否则模板浮层只会给说明页。 */
  ctx.accountStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
  };
  store.delete('sjda_templates');     // 从干净的基础模板库开始，断言才独立
  meta.sjda_base = JSON.stringify(SEED);       // 带关系：白鹭 ↔ 青鸟
  closeSheet();
  openTpl();
  click(P().querySelector('[data-sjda-tplnew]'));
  check('★ 挑条目浮层打开，标题写明是「基础模板」',
    /基础模板/.test(sheet().textContent), sheet().textContent.slice(0, 80));
  check('★ 说明里点出"套用时整体替换"（与条目模板的语义差别）',
    /整体替换/.test(sheet().textContent), sheet().textContent.slice(0, 140));
  check('★ 说明里写了"两端都被勾中"的关系会自动带上',
    /两端都被勾中/.test(sheet().textContent), sheet().textContent.slice(0, 160));
  const ps = picks();
  check('可勾列表里仍然没有关系条目（它跟着两端走，不单独勾）',
    !ps.some((el) => pickLabel(el).indexOf('白鹭与青鸟') >= 0), ps.map(pickLabel).join(' / '));

  check_(ps[0], true);      // 白鹭
  check_(ps[1], true);      // 青鸟
  setItplName('半套');
  click(P().querySelector('[data-sjda-itplsave]'));

  const lib = JSON.parse(store.get('sjda_templates'));
  const t = (lib.list || []).find((x) => x.name === '半套');
  check('★ 存进了**基础模板**库（不是条目模板库）', !!t, JSON.stringify((lib.list || []).map((x) => x.name)));
  /* 关系另有 1 条，所以按非关系分类计条数才看得清勾选是否被尊重。 */
  const nPicked = t ? t.base.cats.filter((c) => c.name !== '人物关系').reduce((a, c) => a + c.items.length, 0) : -1;
  check('★ 只含勾中的 2 条（关系另算）', nPicked === 2, String(nPicked));
  check('★★ 两端都被勾中的关系自动带上（否则套用后师徒关系就没了）',
    !!t && t.base.cats.some((c) => c.name === '人物关系' && c.items.length === 1),
    t && JSON.stringify(t.base.cats.map((c) => c.name)));
  check('没勾的那条（天枢阁）不在模板里',
    !!t && !t.base.cats.some((c) => c.items.some((i) => i.title === '天枢阁')),
    t && JSON.stringify(t.base.cats.map((c) => c.items.map((i) => i.title))));
}

console.log('\n=== 18. 用本聊天替换模板：内容全换，名称与绑定不动 ===');
{
  const b = base();
  b.cats.find((c) => c.name === '人物').items.push({ id: 'n1', title: '新加的', body: '只在本聊天里' });
  meta.sjda_base = JSON.stringify(b);
  closeSheet();
  openTpl();
  const before = JSON.parse(store.get('sjda_templates')).list.find((x) => x.name === '半套');
  const bindBefore = JSON.stringify(before.persona || null);
  confirmAnswer = true;
  click(P().querySelector('[data-sjda-tplreplace="半套"]'));
  const after = JSON.parse(store.get('sjda_templates')).list.find((x) => x.name === '半套');
  check('★★ 模板内容换成当前聊天的（多了那条新的）',
    !!after && after.base.cats.some((c) => c.items.some((i) => i.title === '新加的')),
    after && JSON.stringify(after.base.cats.map((c) => c.items.map((i) => i.title))));
  check('★ 条数跟着变（整套换成本聊天的 3 人物 + 1 势力 + 1 关系）',
    !!after && after.base.cats.reduce((a, c) => a + c.items.length, 0) === 5,
    after && String(after.base.cats.reduce((a, c) => a + c.items.length, 0)));
  check('★★ 名称不变', !!after && after.name === '半套');
  check('★★ 用户绑定保留（换内容不该把"这套给谁用"弄丢）',
    JSON.stringify(after.persona || null) === bindBefore, JSON.stringify(after.persona));
  check('★ 本聊天不受影响（本来就有那条）', titlesOf().indexOf('新加的') >= 0, JSON.stringify(titlesOf()));

  /* 空聊天不能拿去替换 —— 否则一次误点就把整套模板清空 */
  meta.sjda_base = JSON.stringify({ v: 1, cats: [] });
  closeSheet();
  openTpl();
  toastLog.length = 0;
  click(P().querySelector('[data-sjda-tplreplace="半套"]'));
  const keep = JSON.parse(store.get('sjda_templates')).list.find((x) => x.name === '半套');
  check('★★ 本聊天没有设定时拒绝替换（不会把模板清空）',
    keep.base.cats.reduce((a, c) => a + c.items.length, 0) === 5,
    String(keep.base.cats.reduce((a, c) => a + c.items.length, 0)));
  check('★ 拒绝时给可读原因',
    toastLog.some((x) => x[0] === 'warning' && x[1].indexOf('还没有设定') >= 0), JSON.stringify(toastLog));
}

console.log('\n----------------------------------------');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
