/* ============================================================
 * 世界基底（自动） · 「新建条目顺手加关系」回归测试（v2.4.1）
 * ------------------------------------------------------------
 * 修的是两件事，都要钉死：
 *   ① 新建条目页原来只显示一句「保存后可以在这里加关系」，按钮根本不在 ——
 *      现在直接给「＋ 添加关系」，点它先落盘拿到真实 id，再进关系浮层。
 *   ② 跳转会 rerender 编辑页 —— 表单值只在 DOM 里，**不先写回 base 就会静默丢字**。
 *      所以新建态与编辑态都要验证"回来之后刚填的东西还在"。
 *
 * 跑法： node _test/test-rel-inline.mjs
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

/* ---------- 双 document 环境 ---------- */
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

const store = new Map();
ctx.accountStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
};

const P = () => parentWin.document.getElementById('sjda-panel');
const click = (el) => el.dispatchEvent(new parentWin.MouseEvent('click', { bubbles: true }));
const sheet = () => P() && P().querySelector('.sjda-sheet');
const base = () => (meta.sjda_base ? JSON.parse(meta.sjda_base) : null);
const items = (catName) => {
  const c = (base().cats || []).find((x) => x.name === (catName || '人物'));
  return (c && c.items) || [];
};
const titleEl = () => P().querySelector('[data-sjda-f-title]');
const bodyEl = () => P().querySelector('[data-sjda-f-body]');
const setVal = (el, v) => { el.value = v; el.dispatchEvent(new parentWin.Event('input', { bubbles: true })); };
const openCur = () => {
  if (!P()) btnHandlers['编辑世界基底（自动）']();
  const tab = P() && P().querySelector('[data-sjda-tab="cur"]');
  if (tab) click(tab);
};
const expand = (catId) => {
  if (P().querySelector('[data-sjda-incat="' + catId + '"]')) return;
  const b = P().querySelector('[data-sjda-opencat="' + catId + '"]');
  if (b) click(b);
};
const reopen = (catId) => {
  const c = P() && P().querySelector('[data-sjda-close]');
  if (c) click(c);
  btnHandlers['编辑世界基底（自动）']();
  if (catId) expand(catId);
};
const newItem = (catId) => {
  const b = P().querySelector('[data-sjda-additem="' + catId + '"]');
  if (!b) throw new Error('找不到新建按钮');
  click(b);
};

const SEED = {
  v: 1,
  cats: [
    { id: 'c1', name: '人物', items: [
      { id: 'i1', title: '白鹭', body: '引路人' },
      { id: 'i2', title: '青鸟', body: '信使' },
    ] },
    { id: 'c2', name: '人物关系', items: [
      { id: 'r1', title: '白鹭与青鸟', body: '师徒', rel: { a: 'i1', b: 'i2', ab: '师父', ba: '徒弟' } },
    ] },
  ],
};
meta.sjda_base = JSON.stringify(SEED);
reopen('c1');

/* ---------------------------------------------------------------- */
console.log('=== 1. 新建条目页现在**有**「＋ 添加关系」 ===');
{
  newItem('c1');
  const add = P().querySelector('[data-sjda-reladd]');
  check('★ 新建条目页里能找到添加关系按钮', !!add, add ? 'ok' : '没找到 data-sjda-reladd');
  check('★ 文案点明"会先存下来"（不让用户以为可以白加）',
    /先.*存/.test(P().textContent), (() => {
      const box = P().querySelector('[data-sjda-reladd]');
      const near = box && box.closest('.sjda-itemrelacts');
      return near && near.previousElementSibling ? near.previousElementSibling.textContent.trim() : '(没有提示行)';
    })());
  check('不再是旧提示「保存后可以在这里加关系」',
    P().textContent.indexOf('保存后可以在这里加关系') < 0);
}

console.log('\n=== 2. 空内容点它：拒绝，且不产生空条目 ===');
{
  toastLog.length = 0;
  const before = items().length;
  click(P().querySelector('[data-sjda-reladd]'));
  check('★ 给的是可读原因（不是静默失败）',
    toastLog.some((x) => x[0] === 'warning' && x[1].indexOf('不能都为空') >= 0), JSON.stringify(toastLog));
  check('★★ 没有凭空多出一条空条目', items().length === before, String(items().length));
  check('★ 也没有打开关系浮层', !sheet());
}

console.log('\n=== 3. 填了内容再点：先落盘，再进关系页 ===');
{
  setVal(titleEl(), '陈九');
  setVal(bodyEl(), '码头管事，谁的账都不赊');
  toastLog.length = 0;
  click(P().querySelector('[data-sjda-reladd]'));
  const hit = items().find((x) => x.title === '陈九');
  check('★★ 条目已经存进 base（关系需要真实 id）', !!hit, JSON.stringify(items().map((x) => x.title)));
  check('★ 正文也一起存了（不是只存标题）', !!hit && hit.body === '码头管事，谁的账都不赊', hit && hit.body);
  check('★ toast 说明"已先保存"',
    toastLog.some((x) => x[1].indexOf('已先保存') >= 0), JSON.stringify(toastLog));
  check('★ 关系浮层确实打开了', !!sheet() && /添加关系/.test(sheet().textContent),
    sheet() ? sheet().textContent.slice(0, 80) : '(没开)');
  check('★★ A 端锁定成刚建的这条（不是让你重新选）',
    /陈九/.test(sheet().textContent), sheet().textContent.slice(0, 160));
}

console.log('\n=== 4. 从关系页返回：刚填的内容一个都不少 ===');
{
  /* 关系浮层 → 取消（closeSheet + rerender）。这一步正是"会重建表单"的地方。 */
  const cancel = P().querySelector('[data-sjda-relcancel]');
  check('关系浮层有取消按钮', !!cancel);
  click(cancel);
  check('★★ 回到编辑页，标题还在', !!titleEl() && titleEl().value === '陈九',
    titleEl() ? titleEl().value : '(没有输入框)');
  check('★★ 正文还在', !!bodyEl() && bodyEl().value === '码头管事，谁的账都不赊',
    bodyEl() ? bodyEl().value : '(没有输入框)');
  check('★ 已是编辑态（不是新建态）',
    /编辑|修改/.test(P().textContent) || !!P().querySelector('[data-sjda-delitem]'),
    P().querySelector('[data-sjda-delitem]') ? 'ok' : '没找到编辑态的删除按钮');
}

console.log('\n=== 5. 编辑已有条目时改标题 → 去关系页 → 回来必须是新值 ===');
{
  reopen('c1');
  click(P().querySelector('[data-sjda-edititem="i1"]'));
  setVal(titleEl(), '白鹭（改过）');
  click(P().querySelector('[data-sjda-itemreledge="r1"]'));
  check('改关系浮层打开了', !!sheet());
  const back = P().querySelector('[data-sjda-relcancel]');
  click(back);
  check('★★ 标题没被 base 里的旧值覆盖（跳转前已落盘）',
    !!titleEl() && titleEl().value === '白鹭（改过）', titleEl() ? titleEl().value : '(没有输入框)');
  check('★ base 里也确实是新标题',
    items().some((x) => x.title === '白鹭（改过）'), JSON.stringify(items().map((x) => x.title)));
}

console.log('\n=== 6. 删关系也要先落盘（同一条纪律） ===');
{
  reopen('c1');
  click(P().querySelector('[data-sjda-edititem="i1"]'));
  setVal(bodyEl(), '改过的正文，还没点保存');
  confirmAnswer = true;
  const del = P().querySelector('[data-sjda-itemreldel="r1"]');
  check('删除关系按钮存在', !!del);
  click(del);
  check('★★ 删关系后正文仍是刚改的那句（没被旧值盖掉）',
    !!bodyEl() && bodyEl().value === '改过的正文，还没点保存', bodyEl() ? bodyEl().value : '(没有输入框)');
}

console.log('\n----------------------------------------');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
