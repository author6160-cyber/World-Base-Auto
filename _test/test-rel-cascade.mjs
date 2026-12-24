/* ============================================================
 * 世界基底（自动） · 「关系级联删除」回归测试（v2.4）
 * ------------------------------------------------------------
 * 语义：删条目 / 删分类时，**引用它的关系一起删**，并在 toast 里报数。
 * 为什么要钉死：
 *   ① 关系两端都是本设定内的 id，一端没了它既不能注入也不能修 —— 留着只会越攒越脏；
 *   ② 但"静默删东西"是这项目最忌讳的事：连带删了几条必须说出来，且要能在回收站里找回；
 *   ③ 删分类是一条**批量**路径，最容易漏掉级联（条目 id 要趁分类还在时先收集）。
 *
 * 跑法： node _test/test-rel-cascade.mjs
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
const base = () => (meta.sjda_base ? JSON.parse(meta.sjda_base) : null);
const relCat = () => {
  const b = base();
  return (b && (b.cats || []).find((c) => c.name === '人物关系')) || null;
};
const rels = () => ((relCat() || {}).items || []);
const relPairs = () => rels().map((x) => String(x.rel.a) + '-' + String(x.rel.b));
const trash = () => {
  if (!meta.sjda_trash) return [];
  const o = typeof meta.sjda_trash === 'string' ? JSON.parse(meta.sjda_trash) : meta.sjda_trash;
  return Array.isArray(o.list) ? o.list : [];
};
const trashRels = () => trash().filter((x) => x.kind === 'item' && x.item && x.item.rel);

const openCur = () => {
  if (!P()) btnHandlers['编辑世界基底（自动）']();
  const tab = P() && P().querySelector('[data-sjda-tab="cur"]');
  if (tab) click(tab);
};
/* 展开分类才能渲染条目卡。必须是**幂等**的：这个按钮是 toggle，
 * 已经展开时再点一次会收起 —— 而 reset() 每轮都会调它。 */
const expand = (catId) => {
  if (P().querySelector('[data-sjda-incat="' + catId + '"]')) return;
  const b = P().querySelector('[data-sjda-opencat="' + catId + '"]');
  if (b) click(b);
};
const delItem = (id) => {
  const b = P().querySelector('[data-sjda-delitem="' + id + '"]');
  if (!b) throw new Error('找不到删除按钮：' + id);
  click(b);
};
const delCat = (id) => {
  const b = P().querySelector('[data-sjda-delcat="' + id + '"]');
  if (!b) throw new Error('找不到删除分类按钮：' + id);
  click(b);
};

/* 3 个人物 + 2 条关系：白鹭(i1)—青鸟(i2)、青鸟(i2)—陈九(i3) */
const SEED = {
  v: 1,
  cats: [
    { id: 'c1', name: '人物', items: [
      { id: 'i1', title: '白鹭', body: '引路人' },
      { id: 'i2', title: '青鸟', body: '信使' },
      { id: 'i3', title: '陈九', body: '码头管事' },
    ] },
    { id: 'c2', name: '人物关系', items: [
      { id: 'r1', title: '白鹭与青鸟', body: '师徒', rel: { a: 'i1', b: 'i2', ab: '师父', ba: '徒弟' } },
      { id: 'r2', title: '青鸟与陈九', body: '上下级', rel: { a: 'i2', b: 'i3', ab: '上级', ba: '下属' } },
    ] },
  ],
};
const reset = () => {
  meta.sjda_base = JSON.stringify(JSON.parse(JSON.stringify(SEED)));
  delete meta.sjda_trash;
  UIReset('c1');
};
/* 关掉面板再打开 = 强制按当前 base 重绘（只点 tab 不会重绘，DOM 会停在上一轮）。
 * 然后展开指定分类 —— 条目卡只在展开时渲染。 */
function UIReset(catId) {
  const c = P() && P().querySelector('[data-sjda-close]');
  if (c) click(c);
  btnHandlers['编辑世界基底（自动）']();
  expand(catId || 'c1');
}

reset();

/* ---------------------------------------------------------------- */
console.log('=== 1. 删条目：引用它的关系一起删，别的关系不动 ===');
{
  toastLog.length = 0;
  confirmAnswer = true;
  delItem('i1');                       // 删白鹭 → r1 应被带走，r2 必须留
  check('★★ 引用白鹭的那条关系被删掉', relPairs().indexOf('i1-i2') < 0, JSON.stringify(relPairs()));
  check('★ 不涉及它的关系原样保留', relPairs().indexOf('i2-i3') >= 0, JSON.stringify(relPairs()));
  check('★ 只删了 1 条关系（不多删）', rels().length === 1, String(rels().length));
  check('条目本身也删了',
    !(base().cats.find((c) => c.name === '人物').items || []).some((i) => i.id === 'i1'),
    JSON.stringify((base().cats.find((c) => c.name === '人物').items || []).map((i) => i.id)));
}

console.log('\n=== 2. 连带删的关系要**说出来**，且能在回收站找回 ===');
{
  check('★★ toast 里报出连带删了几条（不静默删）',
    toastLog.some((x) => x[1].indexOf('连带删除 1 条关联关系') >= 0), JSON.stringify(toastLog.slice(-1)));
  const tr = trashRels();
  check('★ 被连带删的关系进了回收站', tr.length === 1, JSON.stringify(tr.map((x) => x.item.title)));
  check('★ 回收站那条带着两端 id（恢复后还能接上）',
    !!tr[0] && tr[0].item.rel.a === 'i1' && tr[0].item.rel.b === 'i2', JSON.stringify(tr[0] && tr[0].item.rel));
  check('★ 删除的条目本身也在回收站',
    trash().some((x) => x.kind === 'item' && x.item && x.item.id === 'i1'));
}

console.log('\n=== 3. 再删另一端：剩下的关系也跟着走 ===');
{
  reset();
  toastLog.length = 0;
  delItem('i2');                       // 删青鸟 → r1、r2 都引用它 → 两条都该走
  check('★★ 两端都指向青鸟 → 两条关系全删', rels().length === 0, JSON.stringify(relPairs()));
  check('★ 报数是 2', toastLog.some((x) => x[1].indexOf('连带删除 2 条关联关系') >= 0),
    JSON.stringify(toastLog.slice(-1)));
}

console.log('\n=== 4. 删分类：整类的条目都要参与级联（批量路径） ===');
{
  reset();
  toastLog.length = 0;
  delCat('c1');
  check('★ 分类没了', !(base().cats || []).some((c) => c.id === 'c1'),
    JSON.stringify((base().cats || []).map((c) => c.name)));
  check('★★ 该分类里所有条目引用的关系都被清掉', rels().length === 0, JSON.stringify(relPairs()));
  check('★ 回收站里有一条整类记录', trash().some((x) => x.kind === 'cat' && x.cat && x.cat.id === 'c1'));
  check('★ 连带删掉的关系也各有一条记录', trashRels().length === 2,
    JSON.stringify(trashRels().map((x) => x.item.title)));
}

console.log('\n=== 5. 没关系的设定：删除行为完全不变（不多一句废话） ===');
{
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'd1', name: '人物', items: [{ id: 'd2', title: '独行', body: 'x' }] }] });
  delete meta.sjda_trash;
  toastLog.length = 0;
  UIReset('d1');
  delItem('d2');
  check('条目删掉了', (base().cats.find((c) => c.name === '人物').items || []).length === 0);
  check('★ toast 不提"连带删除"（没有关系可删时不制造噪音）',
    !toastLog.some((x) => x[1].indexOf('连带删除') >= 0), JSON.stringify(toastLog.slice(-1)));
}

console.log('\n----------------------------------------');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
