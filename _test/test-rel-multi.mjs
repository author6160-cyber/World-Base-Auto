/* ============================================================
 * 世界基底（自动） · 「同一个人对同一个人可以有多条关系」回归测试（v2.6.2）
 * ------------------------------------------------------------
 * 场景：白鹭既是沈砚的同学，也是他的恋人。
 *   ① 注入必须合并成一行「关系：沈砚（同学、恋人）」——
 *      不合并就是两行同名关系，模型容易读成"两个沈砚"；
 *   ② 列表标题必须分得开（否则改/删时点错）；
 *   ③ 完全同义的关系不许重复存，但**不同称谓**必须允许。
 *
 * 跑法： node _test/test-rel-multi.mjs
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
  if (!JSDOM) { console.log('SKIP: 未安装 jsdom（' + (lastErr && lastErr.message) + '），跳过。'); process.exit(0); }
}

const SRC = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'script', '编辑器.src.js'), 'utf8');

let pass = 0, fail = 0;
const check = (n, c, e) => c ? (pass++, console.log('  PASS  ' + n))
                             : (fail++, console.log('  FAIL  ' + n + (e ? ' >> ' + e : '')));

const parentWin = new JSDOM('<!doctype html><html><body></body></html>').window;
const iframeWin = new JSDOM('<!doctype html><html><body></body></html>').window;
Object.defineProperty(iframeWin, 'parent', { value: parentWin, configurable: true });

const meta = {}, listeners = {}, injections = {};
const ctx = {
  chatMetadata: meta, chatId: 'chat-A', getCurrentChatId: () => 'chat-A',
  chat: [{ is_user: true, mes: '白鹭走进来' }], name1: '白鹭',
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
  /* v2.26：注入改成两条独立槽位（sjda_base / sjda_plot），按 tag 存取 */
  setExtensionPrompt(k, v) { injections[String(k || '')] = String(v == null ? '' : v); },
  saveMetadata() {},
};
const btnHandlers = {}, toastLog = [];
parentWin.toastr = {
  info(m) { toastLog.push(['info', m]); }, success(m) { toastLog.push(['success', m]); },
  warning(m) { toastLog.push(['warning', m]); }, error(m) { toastLog.push(['error', m]); },
};
parentWin.prompt = () => ''; parentWin.confirm = () => true;
const sandbox = {
  SillyTavern: { getContext: () => ctx }, console,
  window: iframeWin, document: iframeWin.document, navigator: iframeWin.navigator,
  appendInexistentScriptButtons: () => {}, eventOnButton: (n, cb) => { btnHandlers[n] = cb; },
};
sandbox.globalThis = sandbox; sandbox.addEventListener = () => {};
new Function('globalThis','window','document','navigator','SillyTavern','console',
             'appendInexistentScriptButtons','eventOnButton', SRC)(
  sandbox, iframeWin, iframeWin.document, iframeWin.navigator, sandbox.SillyTavern, console,
  sandbox.appendInexistentScriptButtons, sandbox.eventOnButton);
ctx.accountStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };

const P = () => parentWin.document.getElementById('sjda-panel');
const click = (sel) => {
  const el = P().querySelector(sel);
  if (!el) throw new Error('找不到 ' + sel);
  el.dispatchEvent(new parentWin.MouseEvent('click', { bubbles: true }));
  return el;
};
const sheet = () => P() && P().querySelector('.sjda-sheet');
const base = () => (meta.sjda_base ? JSON.parse(meta.sjda_base) : null);
const rels = () => {
  const c = (base().cats || []).find((x) => x.name === '人物关系');
  return (c && c.items) || [];
};
const lastInj = () => injections['sjda_base'] || '';
const setVal = (el, v) => { el.value = v; el.dispatchEvent(new parentWin.Event('input', { bubbles: true })); };
const fire = () => (listeners['G'] || []).forEach((f) => f());
const reopen = () => {
  const c = P() && P().querySelector('[data-sjda-close]');
  if (c) c.dispatchEvent(new parentWin.MouseEvent('click', { bubbles: true }));
  btnHandlers['编辑世界基底（自动）']();
  click('[data-sjda-tab="cur"]');
  /* 上一次可能停在「单条编辑页」——UI.itemId 会保留，那一页没有条目卡。
   * 必须先退回总览，否则找不到 [data-sjda-edititem]。 */
  const ce = P().querySelector('[data-sjda-canceledit]');
  if (ce) ce.dispatchEvent(new parentWin.MouseEvent('click', { bubbles: true }));
};

/* 用「自定义称谓」建关系：不依赖内置类型库的分组，测试更稳 */
function mkRel(aId, bId, ab, ba) {
  reopen();
  /* 展开是 toggle：已经展开时再点会收起 —— 必须先看有没有条目卡 */
  if (!P().querySelector('[data-sjda-incat="c1"]')) click('[data-sjda-opencat="c1"]');
  click('[data-sjda-edititem="' + aId + '"]');
  click('[data-sjda-reladd]');
  click('[data-sjda-relpick="b"]');
  click('[data-sjda-relpickitem="' + bId + '"]');
  click('[data-sjda-relpick="type"]');
  click('[data-sjda-reltypepick="custom"]');
  const ia = P().querySelector('[data-sjda-relab]'), ib = P().querySelector('[data-sjda-relba]');
  if (!ia || !ib) throw new Error('没有自定义称谓输入框');
  setVal(ia, ab); setVal(ib, ba);
  click('[data-sjda-relsave]');
}

const SEED = {
  v: 1,
  cats: [
    { id: 'c1', name: '人物', items: [
      { id: 'i1', title: '白鹭', body: '归云宗外门弟子' },
      { id: 'i2', title: '沈砚', body: '押送犯人的差役' },
    ] },
  ],
};
meta.sjda_base = JSON.stringify(SEED);
reopen();

/* ---------------------------------------------------------------- */
console.log('=== 1. 同一对之间可以建多条关系（同学 + 恋人） ===');
{
  mkRel('i1', 'i2', '同学', '同学');
  check('第一条存进去了', rels().length === 1, JSON.stringify(rels().map((x) => x.rel)));
  mkRel('i1', 'i2', '恋人', '恋人');
  check('★★ 第二条（不同称谓）也存进去了', rels().length === 2, JSON.stringify(rels().map((x) => x.rel)));
  check('★ 两条的称谓各是各的',
    rels().some((x) => x.rel.ab === '同学') && rels().some((x) => x.rel.ab === '恋人'),
    JSON.stringify(rels().map((x) => x.rel.ab)));

  reopen();
  click('[data-sjda-rels]');
  const rows = Array.from(P().querySelectorAll('.sjda-relrow'));
  check('★ 关系列表里两行都在', rows.length === 2, String(rows.length));
  const titles = rows.map((r) => (r.querySelector('b') || {}).textContent || '');
  check('★★ 标题带称谓，两行分得开（不再是两个一模一样的「白鹭 ↔ 沈砚」）',
    titles.some((t) => /（同学）/.test(t)) && titles.some((t) => /（恋人）/.test(t)),
    JSON.stringify(titles));
}

console.log('\n=== 2. 注入合并成一行 ===');
{
  fire();
  const t = lastInj();
  check('★★ 合成一条「关系：沈砚（同学、恋人）」',
    t.indexOf('关系：沈砚（同学、恋人）') >= 0, t.slice(t.indexOf('<world_auto>')));
  check('★★ 不会出现两条同名关系行',
    (t.match(/关系：沈砚/g) || []).length === 1, JSON.stringify((t.match(/关系：沈砚/g) || [])));
  check('★ 白鹭那边也能看到（关系挂在他这条下面）',
    /- 白鹭：[\s\S]{0,80}关系：沈砚（同学、恋人）/.test(t), t.slice(t.indexOf('<world_auto>')));
}

console.log('\n=== 3. 完全同义的关系不许重复存 ===');
{
  toastLog.length = 0;
  const before = rels().length;
  mkRel('i1', 'i2', '同学', '同学');
  check('★★ 拒绝，条数没变', rels().length === before, String(rels().length));
  check('★★ 给的是可读原因（不是静默失败）',
    toastLog.some((x) => x[0] === 'warning' && /完全相同的关系/.test(x[1])), JSON.stringify(toastLog));
}

console.log('\n=== 4. 第三种称谓照样能加；停用其中一条只少一个称谓 ===');
{
  mkRel('i1', 'i2', '同乡', '同乡');
  check('第三条（同乡）加进来了', rels().length === 3, String(rels().length));
  fire();
  check('注入里三个称谓都在', lastInj().indexOf('（同学、恋人、同乡）') >= 0,
    lastInj().slice(lastInj().indexOf('<world_auto>')));

  /* 停用「恋人」那条 */
  const love = rels().find((x) => x.rel.ab === '恋人');
  reopen();
  click('[data-sjda-rels]');
  click('[data-sjda-reltoggle="' + love.id + '"]');
  fire();
  check('★ 停用后那一行里只剩另外两个称谓', lastInj().indexOf('（同学、同乡）') >= 0,
    lastInj().slice(lastInj().indexOf('<world_auto>')));
  check('★ 被停用的称谓不出现', lastInj().indexOf('恋人') < 0, lastInj().slice(lastInj().indexOf('<world_auto>')));
}

console.log('\n=== 5. 一端不在场：关系挂到在的那一端，称谓取对侧 ===');
{
  const b2 = base();
  b2.cats[0].items[1].trigger = ['沈砚'];    // 沈砚改成触发条目，聊天里不提他
  meta.sjda_base = JSON.stringify(b2);
  delete meta.sjda_hits;
  ctx.chat = [{ is_user: true, mes: '白鹭走进来' }];
  fire();
  const t = lastInj();
  check('★ 沈砚不在场，他的条目没注入', t.indexOf('押送犯人的差役') < 0, t.slice(t.indexOf('<world_auto>')));
  check('★★ 关系仍然挂在白鹭下面，称谓取「白鹭是沈砚的…」那一侧',
    t.indexOf('关系：沈砚（同学、同乡）') >= 0, t.slice(t.indexOf('<world_auto>')));
}

console.log('\n----------------------------------------');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
