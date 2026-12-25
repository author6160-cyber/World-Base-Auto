/* ============================================================
 * 世界基底（自动） · 「注入体量」与「触发命中可见」回归测试（v1.6.0 新增）
 * ------------------------------------------------------------
 * 这两项都不是新数据，而是**把已有的内部状态摆到台面上**：
 *   · 注入体量：renderText 的长度（原来完全不可见）
 *   · 命中状态：hits 里记的「最后命中消息索引」（原来只写不读）
 * 所以测试重点不是"算得对"（那由 test-base 守），而是：
 *   ① 口径与注入**完全一致**（停用/未命中的条目一个都不能算进去）；
 *   ② 三种命中状态不会互相冒充（用户会把"未命中"误读成"坏了"）；
 *   ③ 数字与真实注入文本逐字对得上（不是拍脑袋估的）。
 *
 * 跑法： node _test/test-hint.mjs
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
    console.log('SKIP: 未安装 jsdom（' + (lastErr && lastErr.message) + '），注入体量/命中测试跳过。');
    process.exit(0);
  }
}

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = fs.readFileSync(path.join(ROOT, 'script', '编辑器.src.js'), 'utf8');

let pass = 0, fail = 0;
const check = (n, c, e) => c ? (pass++, console.log('  PASS  ' + n))
                             : (fail++, console.log('  FAIL  ' + n + (e ? ' >> ' + e : '')));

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
parentWin.prompt = () => '';
parentWin.confirm = () => true;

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
// 注入只在「生成前」事件里发生（打开面板不会注入）—— 所以每次断言注入内容前要真的跑一遍。
const runInject = () => (listeners['G'] || []).forEach((f) => f());
/* v1.9.0：面板默认开在「设定共建」页 → 下面这些用例关心的是「当前设定」页 */
const toTab = (n) => {
  const p = parentWin.document.getElementById('sjda-panel');
  const b = p && p.querySelector('[data-sjda-tab="' + n + '"]');
  if (b) b.dispatchEvent(new parentWin.MouseEvent('click', { bubbles: true }));
};
/* v1.9.0：命中徽标渲染在**条目卡**上，而条目卡只在分类展开时才渲染
 *（收起时是空字符串，为省 DOM）→ 打开面板后把所有分类展开。 */
const open = () => {
  btnHandlers['编辑世界基底（自动）']();
  runInject();
  toTab('cur');
  const p = parentWin.document.getElementById('sjda-panel');
  for (const b of p.querySelectorAll('[data-sjda-opencat]')) {
    const card = b.closest('[data-sjda-card]');
    if (card && !card.classList.contains('sjda-catrow-open')) {
      b.dispatchEvent(new parentWin.MouseEvent('click', { bubbles: true }));
    }
  }
};
const injBadge = () => P().querySelector('.sjda-count-inj');
const injText = () => String((injections['sjda_base'] || {}).value || '');
/* 注入正文长度（去掉 <world_auto> 外壳）—— 与面板口径完全一致的算法。
 * 2026-12-03：注入里还有 <world_edit_rule>（记录规则，固定开销），
 * 徽标只算**设定体**，所以这里也只切 <world_auto> 段来比。 */
const bodyLen = () => {
    const t = injText();
    const i = t.indexOf('<world_auto>');
    const k = t.lastIndexOf('</world_auto>');
    const seg = (i >= 0 && k > i) ? t.slice(i, k + '</world_auto>'.length) : t;
    return seg.replace(/^<world_auto>\n/, '').replace(/\n<\/world_auto>$/, '').length;
};

const setBase = (cats, extra) => {
  meta.sjda_base = JSON.stringify(Object.assign({ v: 1, cats, nouns: [] }, extra || {}));
  meta.sjda_hits = undefined;
  meta.sjda_trash = undefined;
};

/* ---------------------------------------------------------------- */
console.log('=== 1. 头部出现「注入 N 条 · M 字」 ===');
setBase([{ id: 'c1', name: 'A', items: [{ id: 'i1', title: 'X', body: 'Y' }] }]);
open();
const b1 = injBadge();
check('★ 头部有注入体量徽标', !!b1);
check('文案格式 = 「注入 1 条 · 9 字」', b1 && b1.textContent.replace(/\s+/g, ' ').includes('注入 1 条 · 9 字'),
  b1 && b1.textContent);
check('★★ 字数与真实注入正文逐字对得上（不是估算）', bodyLen() === 9, 'bodyLen=' + bodyLen());
check('徽标 title 说明了口径（不含外壳）', b1 && (b1.getAttribute('title') || '').includes('不含 <world_auto> 外壳'),
  b1 && b1.getAttribute('title'));

console.log('\n=== 2. 空设定 → 0 条 0 字，且照样显示（不留空档） ===');
setBase([]);
open();
check('提示 0 条 · 0 字', injBadge() && injBadge().textContent.includes('0 条 · 0 字'), injBadge() && injBadge().textContent);
check('没有注入内容', injText() === '' || injText() === undefined, JSON.stringify(injText()));

console.log('\n=== 3. 停用的条目**不计入**体量（口径必须与注入一致） ===');
setBase([{ id: 'c1', name: 'A', items: [
  { id: 'i1', title: 'X', body: 'Y' },
  { id: 'i2', title: 'ZZZ', body: '这一条被停用了', on: false },
] }]);
open();
check('只算启用的 1 条', injBadge() && injBadge().textContent.includes('注入 1 条'), injBadge() && injBadge().textContent);
check('★ 停用条目的字不进总数（仍是 9）', injBadge() && injBadge().textContent.includes('9 字'), injBadge() && injBadge().textContent);
check('页内标题同时提示"1 条停用"', P().querySelector('.sjda-secttitle').textContent.includes('停用'), P().querySelector('.sjda-secttitle').textContent);

console.log('\n=== 4. 触发条目未命中 → 不计入体量（分流真的生效） ===');
ctx.chat = [{ is_user: true, mes: '开始' }, { is_user: false, mes: '今天天气不错' }];
setBase([{ id: 'c1', name: 'A', items: [
  { id: 'i1', title: '常驻条', body: '常在' },
  { id: 'i2', title: '触发条', body: '只在提到天枢阁时出现', trigger: ['天枢阁'] },
] }]);
open();
check('注入 1 条（触发那条未命中）', injBadge() && injBadge().textContent.includes('注入 1 条'), injBadge() && injBadge().textContent);
check('★ 未命中条目的字没算进去', !injText().includes('天枢阁'), injText());

console.log('\n=== 5. 触发条目命中 → 计入体量 + 显示「命中 · 注入中」 ===');
ctx.chat = [{ is_user: true, mes: '开始' }, { is_user: false, mes: '我们去找天枢阁' }];
setBase([{ id: 'c1', name: 'A', items: [
  { id: 'i1', title: '常驻条', body: '常在' },
  { id: 'i2', title: '触发条', body: '只在提到天枢阁时出现', trigger: ['天枢阁'] },
] }]);
open();
check('注入 2 条', injBadge() && injBadge().textContent.includes('注入 2 条'), injBadge() && injBadge().textContent);
check('★ 命中后正文真的进了注入', injText().includes('只在提到天枢阁时出现'), injText());
/* open() 已把所有分类展开（条目卡只有展开时才渲染）→ 这里不用再点 */
const onBadge = P().querySelector('.sjda-hit-on');
check('★ 条目行显示「本轮注入」', onBadge && onBadge.textContent.includes('本轮注入'), onBadge && onBadge.textContent);
check('★ 不再有独立的「触发」标签（合成一个徽标省 40px，否则 390px 下按钮换行）',
  !P().querySelector('.sjda-trigbadge'), '仍存在 .sjda-trigbadge');
check('★ 徽标文案 ≤4 字（长了会把「删」挤到第二行）',
  onBadge && onBadge.textContent.trim().length <= 4, onBadge && onBadge.textContent);
check('title 里给出"几条消息前命中"', onBadge && (onBadge.getAttribute('title') || '').includes('0 条消息前'),
  onBadge && onBadge.getAttribute('title'));
check('常驻条目**不显示**命中徽标（它没有命中概念）',
  !P().querySelectorAll('.sjda-item')[0].querySelector('.sjda-hit'));

console.log('\n=== 6. 命中过但超出粘性 → 「命中过 · 已失效」且不再注入 ===');
// 10 条消息，触发词在第 2 条（索引 1）。默认粘性 1 → 距现在 8 条 → 失效。
ctx.chat = [{ is_user: true, mes: '开始' }, { is_user: false, mes: '我们去找天枢阁' }]
  .concat(Array.from({ length: 8 }, (_, k) => ({ is_user: k % 2 === 0, mes: '无关对话 ' + k })));
setBase([{ id: 'c1', name: 'A', items: [
  { id: 'i2', title: '触发条', body: '只在提到天枢阁时出现', trigger: ['天枢阁'] },
] }]);
meta.sjda_hits = JSON.stringify({ i2: 1 });        // 上一次的命中记录（索引 1）
open();
/* open() 已把所有分类展开（条目卡只有展开时才渲染）→ 这里不用再点 */
const offBadge = P().querySelector('.sjda-hit-off');
check('★ 显示「已失效」', offBadge && offBadge.textContent.includes('已失效'), offBadge && offBadge.textContent);
check('title 里说清"超出粘性"', offBadge && (offBadge.getAttribute('title') || '').includes('超出粘性'),
  offBadge && offBadge.getAttribute('title'));
check('失效后确实不注入', !injText().includes('天枢阁'), injText());
check('体量回到 0 条', injBadge() && injBadge().textContent.includes('注入 0 条'), injBadge() && injBadge().textContent);

console.log('\n=== 7. 粘性轮数延长 → 同一条重新"注入中"（用户改了就立刻看到） ===');
setBase([{ id: 'c1', name: 'A', items: [
  { id: 'i2', title: '触发条', body: '只在提到天枢阁时出现', trigger: ['天枢阁'], sticky: 9 },
] }]);
meta.sjda_hits = JSON.stringify({ i2: 1 });
open();
/* open() 已把所有分类展开（条目卡只有展开时才渲染）→ 这里不用再点 */
check('★ 粘性 9 时重新变「注入中」', !!P().querySelector('.sjda-hit-on'), P().querySelector('.sjda-hit') && P().querySelector('.sjda-hit').textContent);
check('title 里写的是实际的粘性 9', (P().querySelector('.sjda-hit-on').getAttribute('title') || '').includes('粘性 9'),
  P().querySelector('.sjda-hit-on').getAttribute('title'));

console.log('\n=== 8. 从未命中 → 「未命中」，且不是警告色 ===');
ctx.chat = [{ is_user: true, mes: '开始' }, { is_user: false, mes: '随便聊聊' }];
setBase([{ id: 'c1', name: 'A', items: [
  { id: 'i2', title: '触发条', body: '正文', trigger: ['天枢阁'] },
] }]);
open();
/* open() 已把所有分类展开（条目卡只有展开时才渲染）→ 这里不用再点 */
const noBadge = P().querySelector('.sjda-hit-no');
check('★ 显示「未命中」', noBadge && noBadge.textContent.includes('未命中'), noBadge && noBadge.textContent);
check('未命中文案也 ≤4 字', noBadge && noBadge.textContent.trim().length <= 4, noBadge && noBadge.textContent);
check('title 说明这是正常状态（"目前不注入"）', noBadge && (noBadge.getAttribute('title') || '').includes('目前不注入'),
  noBadge && noBadge.getAttribute('title'));
check('用的是中性灰类（不是红色警告）', noBadge && noBadge.className.includes('sjda-hit-no'), noBadge && noBadge.className);

console.log('\n=== 9. 停用的触发条目 → 不显示命中徽标（它已经不参与分流） ===');
setBase([{ id: 'c1', name: 'A', items: [
  { id: 'i2', title: '触发条', body: '正文', trigger: ['天枢阁'], on: false },
] }]);
meta.sjda_hits = JSON.stringify({ i2: 1 });
open();
/* open() 已把所有分类展开（条目卡只有展开时才渲染）→ 这里不用再点 */
check('停用行不显示命中徽标', !P().querySelector('.sjda-hit'), P().querySelector('.sjda-hit') && P().querySelector('.sjda-hit').textContent);
check('但仍显示「已停用」', !!P().querySelector('.sjda-offbadge'));

console.log('\n=== 10. 单条字数（详情页每条都标明体量） ===');
setBase([{ id: 'c1', name: 'A', items: [
  { id: 'i1', title: '四字标题', body: '正文十二个字' },   // 4 + 6 = 10
] }]);
open();
/* open() 已把所有分类展开（条目卡只有展开时才渲染）→ 这里不用再点 */
const lenEl = P().querySelector('.sjda-len');
check('★ 条目行显示字数', !!lenEl);
check('字数 = 标题 + 内容（10 字）', lenEl && /^10\s*字$/.test(lenEl.textContent.trim()),
  lenEl && lenEl.textContent);
check('title 说明口径', lenEl && (lenEl.getAttribute('title') || '').includes('标题 + 内容'));

console.log('\n=== 11. 超过 3000 字 → 琥珀提示（不是限制，只是提醒） ===');
const big = '字'.repeat(3100);
setBase([{ id: 'c1', name: 'A', items: [{ id: 'i1', title: '大条目', body: big }] }]);
open();
check('★ 带 warn 类', injBadge() && injBadge().className.includes('sjda-count-warn'), injBadge() && injBadge().className);
check('title 给出改进建议（加触发词）', injBadge() && (injBadge().getAttribute('title') || '').includes('触发词'),
  injBadge() && injBadge().getAttribute('title'));
check('仍如实显示条数（不挡、不截断）', injBadge() && injBadge().textContent.includes('注入 1 条'), injBadge() && injBadge().textContent);

console.log('\n=== 12. 3000 字以内不带 warn（阈值不误报） ===');
setBase([{ id: 'c1', name: 'A', items: [{ id: 'i1', title: '小条目', body: '字'.repeat(2000) }] }]);
open();
check('没有 warn 类', injBadge() && !injBadge().className.includes('sjda-count-warn'), injBadge() && injBadge().className);
check('title 里也没有"偏大"', injBadge() && !(injBadge().getAttribute('title') || '').includes('偏大'),
  injBadge() && injBadge().getAttribute('title'));

console.log('\n=== 13. hits 脏数据 → 当作未命中，不崩 ===');
setBase([{ id: 'c1', name: 'A', items: [{ id: 'i2', title: '触发条', body: '正文', trigger: ['天枢阁'] }] }]);
let crashed = null;
for (const raw of ['不是JSON', '[]', '{"i2":"abc"}', '{"i2":null}', 'null']) {
  meta.sjda_hits = raw;
  try { open(); } catch (e) { crashed = raw + ' → ' + e.message; }
  check('脏 hits 不崩：' + raw, crashed === null, crashed);
  /* open() 已把所有分类展开（条目卡只有展开时才渲染）→ 这里不用再点 */
  check('脏 hits 视为未命中：' + raw, !!P().querySelector('.sjda-hit-no'), P().querySelector('.sjda-hit') && P().querySelector('.sjda-hit').className);
  click(P().querySelector('[data-sjda-close]'));
}

console.log('\n=== 14. 体量徽标在手机端不溢出（320px 是关键） ===');
open();
const css = P().querySelector('style').textContent;
// 取出窄屏媒体查询块（按花括号配对，不靠"规则在多少字符内"这种脆弱假设）
function mqBlock(s, query) {
  const flat = String(s).replace(/\s+/g, ' ');
  const i = flat.indexOf(query);
  if (i < 0) return '';
  const j = flat.indexOf('{', i);
  if (j < 0) return '';
  let d = 0;
  for (let k = j; k < flat.length; k++) {
    if (flat[k] === '{') d++;
    else if (flat[k] === '}') { d--; if (d === 0) return flat.slice(j + 1, k); }
  }
  return '';
}
const mobile = mqBlock(css, '@media (max-width:640px)');
check('存在窄屏媒体查询', mobile.length > 100, String(mobile.length));
check('★ 手机端标题允许换行（否则第二个徽标被 overflow:hidden 静默裁掉）',
  /\.sjda-title\{[^}]*white-space:normal/.test(mobile), '窄屏 .sjda-title 缺 white-space:normal');
check('★ 手机端徽标改成 inline-block（行内盒之间才有换行机会）',
  /\.sjda-count\{[^}]*display:inline-block/.test(mobile), '窄屏 .sjda-count 缺 display:inline-block');
check('★ 手机端徽标内部也允许换行（"常驻 5 / 触发 3" 这一串在 320px 下自身就超宽）',
  /\.sjda-count\{[^}]*white-space:normal/.test(mobile), '窄屏 .sjda-count 缺 white-space:normal');
check('★ 手机端隐藏单条字数（390px 下会把「删」挤到第二行，每条多占一行）',
  /\.sjda-len\{[^}]*display:none/.test(mobile), '窄屏 .sjda-len 未隐藏');
check('桌面端仍显示单条字数', /\.sjda-len\{font-size:11px/.test(css), '桌面 .sjda-len 样式丢失');
check('注入徽标有独立样式（不同底色，跟条数徽标区分）', css.includes('.sjda-count-inj'));
check('头部允许换行（flex-wrap）', /\.sjda-head\{[^}]*flex-wrap:wrap/.test(css), 'sjda-head 缺 flex-wrap');

console.log('\n=== 15. 「当前注入」页的体量分布（v1.12） ===');
{
  // 语料：一个分类一条，renderText = 【A】\n- X：Y = 9 字
  setBase([{ id: 'c1', name: 'A', items: [{ id: 'i1', title: 'X', body: 'Y' }] }]);
  open();
  toTab('inj');
  const diag = P().querySelector('.sjda-body-wrap').textContent;
  check('★ 出现体量分布块', diag.includes('体量分布'), diag.slice(-200));
  check('★ 合计字数与注入口径一致（9 字）', /总字数 9/.test(diag),
    (diag.match(/总字数[^\n]*/) || [''])[0]);
  check('★ 按分类列出字数与占比', /A[\s\S]{0,20}9 字/.test(diag),
    (diag.match(/A[\s\S]{0,20}9 字/) || [''])[0]);
  check('★ 常驻 / 触发分开计数', /常驻 1/.test(diag) && /触发 0/.test(diag),
    (diag.match(/常驻[^\n]*/) || [''])[0]);
  check('★ 关系条数写出来（总数 + 本轮带出，不截断）', /关系：共\s*\d+\s*条，本轮带出/.test(diag),
    (diag.match(/关系：[^\n]*/) || [''])[0]);
  check('★ 注入页明说关系不截断', /不截断/.test(diag), (diag.match(/关系：[^\n]*/) || [''])[0]);

  // 大体量：造 3200 字 → 应提示超上限（阈值 3000，v2.9.0 从 1200 放宽）
  setBase([{ id: 'c2', name: 'B', items: [{ id: 'i2', title: '大条目', body: '字'.repeat(3200) }] }]);
  open();
  toTab('inj');
  const diag2 = P().querySelector('.sjda-body-wrap').textContent;
  check('★ 超过 3000 字时给出提示', /超过建议上限/.test(diag2),
    (diag2.match(/总字数[^\n]*/) || [''])[0]);
  check('给出可执行建议（加触发词）', /触发词/.test(diag2), diag2.slice(-200));

  // 空设定 → 注入原文块给出说明
  setBase([]);
  open();
  toTab('inj');
  const diag3 = P().querySelector('.sjda-body-wrap').textContent;
  check('空设定时给出说明（不是空白）', /没有启用的设定/.test(diag3), diag3.slice(0, 160));
}

/* v2.0：待审区随 AI 完善隐藏，这一节（AI 已写进正文的标记）不可达，整段移除。
 * 恢复 AI_POLISH_ON 时从 git 历史取回。 */

console.log('\n----------------------------------------');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
