/* ============================================================
 * 世界基底（自动） · v2.6.9：三个真机 bug 的回归测试
 * ------------------------------------------------------------
 * 用户 11-17 报的三件事：
 *   ① 加了想法，**页头「想法」上的数字不动**（要关掉面板再开才对）；
 *   ② 同一人物的多个关系"只注入了一个"；
 *   ③ "有些人物设定注入了，但关系设定没注入"。
 *
 * ②③ 查下来是**配额**问题，不是"挂在哪一端"：
 *   旧逻辑把所有生效关系按命中排序取前 cap 条 → 排在后面的人**整片被砍掉**，
 *   表现就是"两端都不挂"。用户明确说「单边挂其实没事」，所以关系仍是单边挂，
 *   但配额改成**按端点轮流取**（cap 只会让人少带几条，不会让某个人一条都没有），
 *   默认上限也从 6 提到 12。
 *
 * 跑法： node _test/test-bugfix-268.mjs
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

/* 允许用 ST_SRC 指向旧版本 —— 用来证明这几条断言在旧代码上真的会失败 */
/* v2.22.0：上帝版封存，只读扮演版产物。 */
const SRC = fs.readFileSync(process.env.ST_SRC || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'script', '编辑器.src.js'), 'utf8');

let pass = 0, fail = 0;
const check = (n, c, e) => c ? (pass++, console.log('  PASS  ' + n))
                             : (fail++, console.log('  FAIL  ' + n + (e ? ' >> ' + e : '')));

const parentDom = new JSDOM('<!doctype html><html><body id="toppage"></body></html>');
const parentWin = parentDom.window;
const iframeDom = new JSDOM('<!doctype html><html><body id="scripthost"></body></html>');
const iframeWin = iframeDom.window;
Object.defineProperty(iframeWin, 'parent', { value: parentWin, configurable: true });

const meta = {}, listeners = {}, injections = {}, btnHandlers = {};
const ctx = {
  chatMetadata: meta, chatId: 'chat-A', getCurrentChatId: () => 'chat-A',
  chat: [{ is_user: true, mes: '开始' }], name1: '白鹭',
  powerUserSettings: { personas: { 'bailu.png': '白鹭' } },
  event_types: {
    MESSAGE_RECEIVED: 'message_received', MESSAGE_DELETED: 'message_deleted',
    MESSAGE_EDITED: 'message_edited', MESSAGE_SWIPED: 'message_swiped',
    CHAT_CHANGED: 'chat_id_changed', CHAT_LOADED: 'chat_loaded',
    GENERATION_AFTER_COMMANDS: 'G', MESSAGE_SENT: 'message_sent',
    PERSONA_CHANGED: 'persona_changed',
  },
  extension_prompt_types: { NONE: -1, IN_CHAT: 1 },
  eventSource: { on(e, cb) { (listeners[e] = listeners[e] || []).push(cb); }, removeListener() {} },
  /* v2.26：注入改成**两条独立槽位**（sjda_base = 设定+心气 / sjda_plot = 剧情），
   * 所以按 tag 存，不能再拿"最后一次 push"当设定正文 —— 最后那次往往是剧情（可能为空）。 */
  setExtensionPrompt(tag, body) { injections[String(tag || '')] = String(body == null ? '' : body); },
  saveMetadata() {},
};
parentWin.toastr = { info() {}, success() {}, warning() {}, error() {} };
parentWin.prompt = () => '';
parentWin.confirm = () => true;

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

const kv = new Map();
ctx.accountStorage = {
  getItem: (k) => (kv.has(k) ? kv.get(k) : null),
  setItem: (k, v) => { kv.set(k, String(v)); },
  removeItem: (k) => { kv.delete(k); },
};
/* v2.9.0：关系上限已删 —— 以前这里有一对 setCap / clearCap，现在不需要了。
 * 要造「残留旧设置」就直接 kv.set('sjda_settings', ...)。 */

const P = () => parentWin.document.getElementById('sjda-panel');
const click = (sel) => {
  const el = typeof sel === 'string' ? P().querySelector(sel) : sel;
  if (!el) throw new Error('点不到 ' + sel);
  el.dispatchEvent(new parentWin.MouseEvent('click', { bubbles: true }));
};
const setVal = (el, v) => { el.value = v; el.dispatchEvent(new parentWin.Event('input', { bubbles: true })); };
const fire = () => {
  (listeners[ctx.event_types.GENERATION_AFTER_COMMANDS] || []).forEach((f) => f());
  return injections['sjda_base'] || '';
};
const lastInj = () => injections['sjda_base'] || '';
const headBtn = (sel) => P() && P().querySelector(sel);
/* 取某个条目在注入里的那一块（从 `- 名字：` 到下一条 `- ` 或块尾） */
const block = (name, text) => {
  const t = text || lastInj();
  const i = t.indexOf('- ' + name + '：');
  if (i < 0) return '';
  const j = t.indexOf('\n- ', i + 3);
  const k = t.indexOf('\n</world_auto>', i + 3);
  const ends = [j, k].filter((x) => x >= 0);
  return t.slice(i, ends.length ? Math.min.apply(null, ends) : t.length);
};
const relLineCount = (t) => ((t || lastInj()).match(/关系：/g) || []).length;

const rel = (id, a, b, ab, ba) => ({ id: id, title: a + ' ↔ ' + b, rel: { a: a, b: b, ab: ab, ba: ba } });

console.log('\n=== 2. 关系"整条消失"：默认上限下不该再有人被饿死 ===');
{
  btnHandlers['编辑世界基底（自动）']();
  /* 星星型：1 个人认识 8 个人。旧默认 6 条时，最后两个人的关系整条消失。 */
  const ppl = [], rls = [];
  for (let i = 1; i <= 9; i++) ppl.push({ id: 'p' + i, title: '人' + i, body: 'x' + i });
  for (let i = 2; i <= 9; i++) rls.push(rel('r' + i, 'p1', 'p' + i, '熟人', '熟人'));
  meta.sjda_base = JSON.stringify({ v: 1, cats: [
    { id: 'c1', name: '人物', items: ppl },
    { id: 'c9', name: '人物关系', items: rls },
  ]});
  delete meta.sjda_hearts;
  delete meta.sjda_hits;
  ctx.chat = [{ is_user: true, mes: '开始' }];
  fire();
  check('★★ 8 条关系全部带出（上限已删，一条也不截断）', relLineCount() === 8, String(relLineCount()));
  check('★★ 最后那两个人也有关系了（以前整条消失）',
    block('人1', lastInj()).indexOf('人8（熟人）') >= 0 && block('人1', lastInj()).indexOf('人9（熟人）') >= 0,
    JSON.stringify(block('人1', lastInj())));
}

console.log('\n=== 3. 大量关系也不再被砍（v2.9.0 上限已删）===');
{
  /* 6 对各 3 条 = 18 条。以前上限 6 时要靠“轮流取”才不至于把后四对砍光；
   * 现在上限整个删了 → 18 条全带出，每一对都有关系。 */
  const ppl = [], rls = [];
  for (let i = 1; i <= 12; i++) ppl.push({ id: 'g' + i, title: '小组' + i, body: 'z' + i });
  for (let k = 0; k < 6; k++) {
    const a = 'g' + (k * 2 + 1), b = 'g' + (k * 2 + 2);
    rls.push(rel('ga' + k, a, b, '朋友', '朋友'));
    rls.push(rel('gb' + k, a, b, '同乡', '同乡'));
    rls.push(rel('gc' + k, a, b, '同事', '同事'));
  }
  meta.sjda_base = JSON.stringify({ v: 1, cats: [
    { id: 'c1', name: '人物', items: ppl },
    { id: 'c9', name: '人物关系', items: rls },
  ]});
  delete meta.sjda_hits;
  fire();
  const t = lastInj();
  /* 18 条关系会按 (host, other) 合并成 6 行（每对 3 条 → 一行 3 个称谓）。
   * 断言同时守两件事：行数对得上、且每行的 3 个称谓都在（证明一条都没被砍）。 */
  check('★★ 6 对合并成 6 行（18 条一条不少）', relLineCount(t) === 6, String(relLineCount(t)));
  const with3 = (t.match(/关系：[^\n]*（朋友、同乡、同事）/g) || []).length;
  check('★★ 每行 3 个称谓都在（朋友、同乡、同事）', with3 === 6, String(with3));
  let hosts = 0;
  for (let k = 0; k < 6; k++) {
    if (block('小组' + (k * 2 + 1), t).indexOf('关系：') >= 0) hosts++;
  }
  check('★★ 6 对全都有关系（不会被别人吃光）',
    hosts === 6, '分到关系的组数 = ' + hosts);

  click('[data-sjda-tab="inj"]');
  const txt = P().textContent || '';
  check('★ 注入页写明「共 18 条，本轮带出 18 条」（按条数算，不是行数）', /共\s*18\s*条，本轮带出\s*18/.test(txt),
    (txt.match(/关系：[^\n]*/) || [''])[0]);
  check('★ 不再出现「被上限挡住」这种话', !/被上限挡住/.test(txt));
  click('[data-sjda-tab="cur"]');
}

console.log('\n=== 4. 旧设置里写着 relCap:0 也被无视（上限已删） ===');
{
  meta.sjda_base = JSON.stringify({ v: 1, cats: [
    { id: 'c1', name: '人物', items: [{ id: 'z1', title: '甲', body: 'a' }, { id: 'z2', title: '乙', body: 'b' }] },
    { id: 'c9', name: '人物关系', items: [rel('z9', 'z1', 'z2', '朋友', '朋友')] },
  ]});
  delete meta.sjda_hits;
  kv.set('sjda_settings', JSON.stringify({ v: 1, relCap: 0 }));   // 以前这会关掉关系注入
  fire();
  check('★★ relCap:0 不再关掉关系（旧设置不会把人的关系弄没）', relLineCount() === 1, String(relLineCount()));
  click('[data-sjda-tab="inj"]');
  check('★ 页面也没有「一条都不会带出」的警告', !/一条都不会带出/.test(P().textContent || ''));
  click('[data-sjda-tab="cur"]');
  kv.delete('sjda_settings');
}

console.log('\n=== 5. 对方条目标题为空：关系不再静默消失 ===');
{
  meta.sjda_base = JSON.stringify({ v: 1, cats: [
    { id: 'c1', name: '人物', items: [{ id: 'z1', title: '甲', body: 'a' }, { id: 'z2', title: '', body: 'b' }] },
    { id: 'c9', name: '人物关系', items: [rel('z9', 'z1', 'z2', '朋友', '朋友')] },
  ]});
  delete meta.sjda_hits;
  fire();
  check('★★ 标题为空时给占位名，关系仍然出现（以前整条被 continue 掉）',
    block('甲', lastInj()).indexOf('关系：（未命名条目）（朋友）') >= 0,
    JSON.stringify(block('甲', lastInj())));
}

console.log('\n=== 6. 单边挂是设计：两端都在时只出现一次 ===');
{
  meta.sjda_base = JSON.stringify({ v: 1, cats: [
    { id: 'c1', name: '人物', items: [
      { id: 'i1', title: '白鹭', body: '归云宗外门弟子' },
      { id: 'i2', title: '沈砚', body: '押送犯人的差役' },
    ] },
    { id: 'c9', name: '人物关系', items: [
      rel('m1', 'i1', 'i2', '同学', '同学'),
      rel('m2', 'i1', 'i2', '恋人', '恋人'),
    ] },
  ]});
  delete meta.sjda_hits;
  fire();
  check('★ 两端都在也只出现一次（用户 11-17：单边挂其实没事）',
    relLineCount() === 1, String(relLineCount()));
  check('★ 同一对的多条仍合并成一行（称谓用「、」）',
    block('白鹭', lastInj()).indexOf('关系：沈砚（同学、恋人）') >= 0,
    JSON.stringify(block('白鹭', lastInj())));
}

console.log('\n=== 8. 关系上限设置已删（v2.9.0）：一条也不截断 ===');
{
  const ppl = [], rls = [];
  for (let i = 1; i <= 11; i++) ppl.push({ id: 'h' + i, title: '人物' + i, body: 'b' + i });
  for (let i = 2; i <= 11; i++) rls.push(rel('hr' + i, 'h1', 'h' + i, '熟人', '熟人'));
  meta.sjda_base = JSON.stringify({ v: 1, cats: [
    { id: 'c1', name: '人物', items: ppl },
    { id: 'c9', name: '人物关系', items: rls },
  ]});
  delete meta.sjda_hits;
  delete meta.sjda_hearts;
  /* 故意留着旧设置：v2.7 及以前存过 relCap=3 的人，升级后不该被自己以前的设置卡住。 */
  kv.set('sjda_settings', JSON.stringify({ v: 1, relCap: 3 }));
  if (!P()) btnHandlers['编辑世界基底（自动）']();
  fire();
  check('★★ 残留的旧上限设置被无视 → 10 条关系全部带出', relLineCount() === 10, String(relLineCount()));

  click('[data-sjda-settings]');
  const sheetTxt = P().textContent || '';
  check('★★ 设置页里已经没有「关系带出上限」这一项', !/关系带出上限/.test(sheetTxt), sheetTxt.slice(0, 160));
  check('★ 也不再有上限输入框', !P().querySelector('[data-sjda-relcap]'));
  check('★ 也不再有「保存」按钮（剩下全是跳转行，没有要填的）',
    !P().querySelector('[data-sjda-saveettings]'));
  check('★ 设置页里仍能看到模板备份 / 关系类型库 / 最近删除',
    /模板备份/.test(sheetTxt) && /关系类型库/.test(sheetTxt) && /最近删除/.test(sheetTxt));
}

console.log('\n----------------------------------------');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
