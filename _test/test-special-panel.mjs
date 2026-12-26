/* ============================================================
 * 特殊系统 · 面板 DOM 回归测试（双 document 环境）
 *
 * v2.3.0：导演指令不删不搬（oneShotAlive 判活）；生成中占位 / 重生成 / 连续重试都保留；发下一条消息才清。
 * 跑法： node _test/test-special-panel.mjs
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
  } catch (e) {}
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
    console.log('SKIP: 未安装 jsdom（' + (lastErr && lastErr.message) + '），面板 DOM 测试跳过。');
    process.exit(0);
  }
}

const SRC = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'script', '特殊系统.src.js'), 'utf8');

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
const listeners = {}, injections = {};
const sent = [];
const ctx = {
  chatMetadata: meta,
  chatId: 'fake-chat-id',
  getCurrentChatId: () => 'fake-chat-id',
  chat: [{ is_user: true, mes: '开始' }],
  event_types: {
    MESSAGE_RECEIVED: 'message_received', MESSAGE_DELETED: 'message_deleted',
    MESSAGE_EDITED: 'message_edited', MESSAGE_SWIPED: 'message_swiped',
    CHAT_CHANGED: 'chat_id_changed', CHAT_LOADED: 'chat_loaded',
    GENERATION_AFTER_COMMANDS: 'G', MESSAGE_SENT: 'message_sent', GENERATION_ENDED: 'generation_ended',
  },
  extension_prompt_types: { NONE: -1, IN_CHAT: 1, BEFORE_PROMPT: 2 },
  eventSource: { on(e, cb) { (listeners[e] = listeners[e] || []).push(cb); }, removeListener() {} },
  setExtensionPrompt(k, v, p, d) { injections[k] = { value: v, pos: p, depth: d }; },
  saveMetadata() {},
  executeSlashCommandsWithOptions(cmd) {
    sent.push(cmd);
    ctx.chat.push({ is_user: true, mes: cmd.replace(/^\/send\s*/, '') });
    (listeners['message_sent'] || []).forEach((cb) => cb());
  },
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

const fn = new Function('globalThis', 'window', 'document', 'navigator', 'SillyTavern', 'console',
  'appendInexistentScriptButtons', 'eventOnButton', SRC);
fn(sandbox, iframeWin, iframeWin.document, iframeWin.navigator, sandbox.SillyTavern, console,
  sandbox.appendInexistentScriptButtons, sandbox.eventOnButton);

const P = () => parentWin.document.getElementById('tsxt-panel');
const click = (el) => { if (!el) throw new Error('click: 元素不存在'); el.dispatchEvent(new parentWin.MouseEvent('click', { bubbles: true })); };
const setVal = (el, v) => { el.value = v; el.dispatchEvent(new parentWin.Event('input', { bubbles: true })); };
const fire = (ev) => (listeners[ev] || []).forEach((cb) => cb());
const inj = (tag) => (injections[tag] || {}).value || '';
const injState = () => inj('tsxt_state');
const injDir = () => inj('tsxt_dir');

function openPanel(tab) {
  btnHandlers['编辑特殊系统']();
  if (tab) { const b = P() && P().querySelector('[data-tsxt-tab="' + tab + '"]'); if (b) click(b); }
}
function closeP() { const c = P() && P().querySelector('[data-tsxt-close]'); if (c) click(c); }
function aiReply(txt) { ctx.chat.push({ is_user: false, mes: txt || '正文。' }); fire('message_received'); fire('G'); }
function resetMeta() {
  Object.keys(meta).forEach((k) => { delete meta[k]; });
  ctx.chat = [{ is_user: true, mes: '开始' }];
  sent.length = 0;
  fire('G');
}

/* ============================================================ */
console.log('\n=== 1. 启动 / 面板 / 三页签 / 两张卡 ===');
{
  check('★★ 启动后注入 tsxt_state(d1) / tsxt_dir(d0) 两个 IN_CHAT 槽，旧 tsxt_before 槽被清空',
    injections['tsxt_state'] && injections['tsxt_state'].value === '' && injections['tsxt_state'].pos === 1 && injections['tsxt_state'].depth === 1
    && injections['tsxt_dir'] && injections['tsxt_dir'].value === '' && injections['tsxt_dir'].pos === 1 && injections['tsxt_dir'].depth === 0
    && injections['tsxt_before'] && injections['tsxt_before'].value === '' && injections['tsxt_before'].pos === -1,
    JSON.stringify(injections));
  check('★ 入口注册了按钮「编辑特殊系统」', typeof btnHandlers['编辑特殊系统'] === 'function');
  openPanel();
  check('★★ 面板挂在父页面（跨 document）', !!P());
  const tabs = Array.from(P().querySelectorAll('.tsxt-tab')).map((x) => x.textContent.trim());
  check('★★★ 三个页签：通用 / 角色扮演 / 注入', JSON.stringify(tabs) === JSON.stringify(['通用', '角色扮演', '注入']), JSON.stringify(tabs));
  check('★ 默认停在「通用」页', P().querySelector('[data-tsxt-tab="common"]').className.indexOf('tsxt-tabon') >= 0);
  { const allCls = []; P().querySelectorAll('*').forEach((el) => { String(el.getAttribute('class') || '').split(/\s+/).filter(Boolean).forEach((c) => allCls.push(c)); }); check('★★ 面板内所有 class 都是 tsxt- 前缀（不串别人的样式）', allCls.length > 10 && allCls.every((c) => c.startsWith('tsxt')), JSON.stringify([...new Set(allCls)].filter((c) => !c.startsWith('tsxt')).slice(0, 10))); }
  const cards = Array.from(P().querySelectorAll('.tsxt-cardtitle')).map((x) => x.textContent.trim());
  check('★★★ 通用页只剩导演指令一张卡（万能修改 / 绝对真理 已删）',
    JSON.stringify(cards) === JSON.stringify(['导演指令']), JSON.stringify(cards));
  check('★ 通用页不再有万能修改 / 绝对真理 输入框',
    !P().querySelector('[data-tsxt-rewrite-text]') && !P().querySelector('[data-tsxt-truth-text]'));
  click(P().querySelector('[data-tsxt-tab="roleplay"]'));
  const cards2 = Array.from(P().querySelectorAll('.tsxt-cardtitle')).map((x) => x.textContent.trim());
  check('★★★ 角色扮演页只剩上帝模式一张卡（强制共情 / 设定剥离 已删）',
    JSON.stringify(cards2) === JSON.stringify(['上帝模式']), JSON.stringify(cards2));
  check('★ 角色扮演页不再有强制共情 / 设定剥离 输入框',
    !P().querySelector('[data-tsxt-empathy-name]') && !P().querySelector('[data-tsxt-strip-name]'));
  click(P().querySelector('[data-tsxt-tab="inj"]'));
  check('★ 注入页空态说明', /当前没有任何生效中的特殊系统/.test(P().textContent));
  click(P().querySelector('[data-tsxt-tab="common"]'));
}

/* ============================================================ */
console.log('\n=== 2. 导演指令 · 统一注入（不分模式，不代发消息） ===');
{
  resetMeta();
  openPanel('common');
  check('★★ 不再有模式切换 / 保持 / 发送按钮（只有「下一轮执行」+ 取消）',
    !P().querySelector('[data-tsxt-director-mode]') && !P().querySelector('[data-tsxt-director-hold]')
    && !P().querySelector('[data-tsxt-director-send]')
    && /下一轮执行$/.test(P().querySelector('[data-tsxt-director-run]').textContent.trim()),
    P().textContent.slice(0, 200));
  check('★ 文案不再提「写作模式 / 角色扮演模式 / 保持」',
    !/写作模式|角色扮演模式|保持/.test(P().textContent));
  setVal(P().querySelector('[data-tsxt-director-text]'), '老陈下一轮把账本摔在桌上。');
  click(P().querySelector('[data-tsxt-director-run]'));
  const d = JSON.parse(meta.tsxt_director || '{}');
  check('★★ 落盘 tsxt_director：at=0 + 原文（无 held / 无 mode）',
    d.at === 0 && /账本/.test(d.text) && !('held' in d), JSON.stringify(d));
  check('★★ 不发送任何消息（走注入，不是 /send）', sent.length === 0 && ctx.chat.length === 1, JSON.stringify(sent));
  check('★★ 注入 <director_note> 走 IN_CHAT d0（贴在最后一条消息之后；不进 tsxt_state）',
    injDir().indexOf('<director_note>') >= 0 && /账本/.test(injDir()) && injState().indexOf('<director_note>') < 0
    && injections['tsxt_dir'].pos === 1 && injections['tsxt_dir'].depth === 0,
    injDir().slice(0, 200));
  check('★★★ 导演指令强祈使：本轮强制执行 + 用户消息不能替代/取消 + 双方有来有往 + 自由发挥写足 + 不替 <user> 写台词',
    /本轮强制执行/.test(injDir()) && /不能替代或取消本指令/.test(injDir()) && /有来有往/.test(injDir())
    && /自由发挥/.test(injDir()) && /正常延展/.test(injDir())
    && /不要只扩写成一小段/.test(injDir()) && /不替 <user> 写台词与行动/.test(injDir()),
    injDir().slice(0, 600));
  check('★ 卡片显示待生效 + 待生效行含原文与取消',
    /待生效/.test(P().textContent) && P().querySelector('[data-tsxt-director-cancel]') !== null);

  /* 用户发消息 → 生成前仍生效 */
  ctx.chat.push({ is_user: true, mes: '我看着他。' });
  fire('message_sent');
  check('★ 用户消息入 chat 后仍注入（指令未被消费）', injDir().indexOf('<director_note>') >= 0);

  /* 回复落地 → **不删除**指令；面板显示「已生效 · 可重新生成重试」，注入仍在（方便重新生成重试） */
  aiReply('老陈把账本摔在桌上，把主角赶出门。');
  check('★★★ 回复落地后 tsxt_director 仍在（绝不因落地删除指令）',
    !!meta.tsxt_director && /账本/.test(meta.tsxt_director), meta.tsxt_director);
  check('★★★ 回复落地后仍显示「已生效 · 可重新生成重试」+ 原文行 + 取消（不再是待生效）',
    /已生效/.test(P().textContent) && /可重新生成重试/.test(P().textContent) && !/待生效/.test(P().textContent)
    && P().querySelector('[data-tsxt-director-cancel]') !== null,
    P().querySelector('.tsxt-cardstate').textContent);
  check('★★ 回复落地后注入仍含 <director_note>（重新生成要用）',
    injDir().indexOf('<director_note>') >= 0 && /账本/.test(injDir()), injDir().slice(0, 160));

  /* 重新生成（swipe）：仍注入；多试几次都在 */
  fire('message_swiped');
  check('★★ 重新生成（swipe）仍注入 <director_note>（可重试）', injDir().indexOf('<director_note>') >= 0);
  fire('message_swiped');
  check('★★ 连续重新生成仍注入（不丢、不删）',
    injDir().indexOf('<director_note>') >= 0 && !!meta.tsxt_director);

  /* 用户发出下一条消息 → 翻篇，自动清除 */
  ctx.chat.push({ is_user: true, mes: '继续走。' });
  fire('message_sent');
  check('★★★ 用户发出下一条消息 → 指令自动清除、注入为空',
    meta.tsxt_director === undefined && injDir() === '', meta.tsxt_director + ' | ' + injDir());

  /* 取消（待生效时） */
  setVal(P().querySelector('[data-tsxt-director-text]'), '再来一条');
  click(P().querySelector('[data-tsxt-director-run]'));
  check('★ 再执行 → 重新生效（at=当前 depth）', JSON.parse(meta.tsxt_director).at === ctx.chat.filter((m) => !m.is_user).length);
  click(P().querySelector('[data-tsxt-director-cancel]'));
  check('★★ 取消 → 清键且注入为空', meta.tsxt_director === undefined && injDir() === '');
}

/* ============================================================ */
console.log('\n=== 3. 回归：生成中占位 AI / 重生成同深度 / 过期清理 / 老数据 ===');
{
  /* ★ 根因回归：设置指令后发消息，生成过程中聊天里已有占位 AI（非 user 消息）——
   *   注入不能被清空（v2.2 的 alive 只认 at===aiDepth，会把指令误判过期并清空） */
  resetMeta();
  meta.tsxt_director = JSON.stringify({ v: 1, at: 0, text: '生成中也必须保留' });
  ctx.chat.push({ is_user: true, mes: '我推门进去。' });
  ctx.chat.push({ is_user: false, mes: '' });   // 占位 AI
  fire('G');
  check('★★★ 生成中已有占位 AI（depth 变 1）时注入仍保留（第一次不生效的根因回归）',
    injDir().indexOf('生成中也必须保留') >= 0, injDir().slice(0, 140));
  /* 占位填充 → 回复落地：指令仍在 */
  ctx.chat[ctx.chat.length - 1].mes = '正文。';
  fire('message_received');
  check('★★ 占位生成结束后指令仍在（不删）', !!meta.tsxt_director && injDir().indexOf('生成中也必须保留') >= 0);

  /* 老版本留下的 held / mode / last 字段：读侧忽略，不崩、不会自动发 */
  resetMeta();
  meta.tsxt_director = JSON.stringify({ v: 1, at: 0, text: '老数据里的指令', held: true });
  meta.tsxt_director_mode = JSON.stringify({ v: 1, mode: 'write' });
  meta.tsxt_director_last = JSON.stringify({ v: 1, at: 0, text: '旧缓存' });
  fire('G');
  check('★★ 老数据 held=true 仍按普通待生效注入，且旧 last 缓存被清掉',
    injDir().indexOf('老数据里的指令') >= 0 && meta.tsxt_director_last === undefined && sent.length === 0,
    injDir().slice(0, 120) + ' | ' + meta.tsxt_director_last);
  fire('message_sent');
  aiReply('回复。');
  check('★★ 老数据回复落地后指令仍保留（不删、可重新生成）',
    !!meta.tsxt_director && /老数据里的指令/.test(meta.tsxt_director), meta.tsxt_director);
  ctx.chat.push({ is_user: true, mes: '下一条。' });
  fire('message_sent');
  check('★★ 发出下一条消息后才清除', meta.tsxt_director === undefined && injDir() === '');

  /* 真正过期（at 远远落后）：不注入并在 inject 时清掉 */
  resetMeta();
  ctx.chat.push({ is_user: false, mes: 'AI 一。' });
  ctx.chat.push({ is_user: false, mes: 'AI 二。' });
  meta.tsxt_director = JSON.stringify({ v: 1, at: 0, text: '过期的指令' });
  fire('G');
  check('★★ 过期指令不注入且被清掉', injDir() === '' && meta.tsxt_director === undefined, injDir() + ' | ' + meta.tsxt_director);

  /* 深度不变的重生成 / 继续：末尾是 AI，指令一直在窗口内（不消费、不清） */
  resetMeta();
  ctx.chat.push({ is_user: false, mes: '旧回复。' });
  meta.tsxt_director = JSON.stringify({ v: 1, at: 0, text: '重生成也要用' });
  fire('G');
  check('★ 末尾是 AI 时指令注入（支持直接重新生成）', /重生成也要用/.test(injDir()));
  ctx.chat[ctx.chat.length - 1].mes = '新回复。';
  fire('message_received');
  check('★★★ 重生成（depth 不变）落地后指令仍在、注入仍在（可继续重试）',
    !!meta.tsxt_director && /重生成也要用/.test(injDir()), meta.tsxt_director + ' | ' + injDir().slice(0, 80));

  /* GENERATION_ENDED（只触发这个事件时）也不删、只刷新 */
  resetMeta();
  meta.tsxt_director = JSON.stringify({ v: 1, at: 0, text: '结束事件也要保留' });
  ctx.chat.push({ is_user: false, mes: '回复。' });
  fire('generation_ended');
  check('★★ GENERATION_ENDED 触发不删除指令、注入仍含',
    !!meta.tsxt_director && /结束事件也要保留/.test(injDir()), meta.tsxt_director);

  /* 字数不足拦截 */
  resetMeta();
  openPanel('common');
  setVal(P().querySelector('[data-tsxt-director-text]'), '一');
  click(P().querySelector('[data-tsxt-director-run]'));
  check('★ 少于 2 字不落盘并提示', meta.tsxt_director === undefined
    && toastLog.some((x) => x[0] === 'warning' && /至少 2 个字/.test(x[1])));
}

/* ============================================================ */
console.log('\n=== 5. 上帝模式（开关 + 关闭 2 轮纠偏） ===');
{
  resetMeta();
  openPanel('roleplay');
  check('★ 默认未开启、未注入', !injState() && /未开启/.test(P().textContent));
  click(P().querySelector('[data-tsxt-god]'));
  check('★★ 开启 → 落盘 on=true + 注入 <special_system> 包 <god_mode>',
    (() => { const g = JSON.parse(meta.tsxt_god || '{}'); return g.on === true; })()
    && /<special_system>/.test(injState()) && /<god_mode>/.test(injState())
    && /想要的结果一定成/.test(injState()) && /人不捧着他/.test(injState()),
    injState().slice(0, 240));
  check('★ 上帝模式卡片显示已开启', /已开启/.test(P().textContent));

  click(P().querySelector('[data-tsxt-god]'));
  check('★★ 关闭 → 落盘 on=false + offFrom=当前深度 + 注入 <god_mode_off>',
    (() => { const g = JSON.parse(meta.tsxt_god || '{}'); return g.on === false && g.offFrom === 0; })()
    && /<god_mode_off>/.test(injState()) && /已经关闭/.test(injState()),
    injState().slice(0, 220));

  aiReply('第 1 轮。');
  check('★ 关闭后第 1 轮仍纠偏', /<god_mode_off>/.test(injState()));
  aiReply('第 2 轮。');
  check('★★ 关闭 2 轮后不再纠偏（注入为空串）', injState() === '', injState());
  check('★★ 上帝模式关闭时 tsxt_state 写空（不残留）', injections['tsxt_state'].value === '');
}

/* ============================================================ */
console.log('\n=== 6. 多模块共存 + 注入页预览 ===');
{
  resetMeta();
  openPanel('common');
  setVal(P().querySelector('[data-tsxt-director-text]'), '下一轮下雨，把众人困在客栈');
  click(P().querySelector('[data-tsxt-director-run]'));
  click(P().querySelector('[data-tsxt-tab="roleplay"]'));
  click(P().querySelector('[data-tsxt-god]'));
  const st = injState(), bf = injDir();
  check('★★ 导演指令 + 上帝模式同时生效：两个槽各自独立',
    st.indexOf('<special_system>') === 0 && st.indexOf('<god_mode>') >= 0 && st.indexOf('<director_note>') < 0
    && bf.indexOf('<director_note>') >= 0 && /困在客栈/.test(bf), st.slice(0, 160) + ' | ' + bf.slice(0, 160));
  click(P().querySelector('[data-tsxt-tab="inj"]'));
  const pre = P().querySelector('.tsxt-pre');
  check('★★ 注入页展示原文（含 <special_system> 与 <director_note>）',
    !!pre && pre.textContent.indexOf('<special_system>') >= 0 && pre.textContent.indexOf('<director_note>') >= 0);
  check('★★ 注入原文里不再出现已删模块的标签（rewrite/truth/empathy/strip/save_to_settings）',
    !/<rewrite|<truth|<empathy|<strip|save_to_settings/.test(pre ? pre.textContent : ''));
  check('★ XSS：面板里不产生真实 img 标签', P().querySelector('img') === null);
}

/* ============================================================ */
console.log('\n=== 7. 关闭 / 重开 / 持久化 ===');
{
  click(P().querySelector('[data-tsxt-tab="common"]'));
  closeP();
  check('★ 关闭按钮移除面板', !P());
  let saved = 0;
  const origSave = ctx.saveMetadata;
  ctx.saveMetadata = () => { saved++; };
  openPanel();
  check('★ 重开回到「通用」页（不记住上次页签）', P().querySelector('[data-tsxt-tab="common"]').className.indexOf('tsxt-tabon') >= 0);
  check('★ 重开后状态还在（读取的是 chatMetadata）', /困在客栈/.test(P().textContent));
  setVal(P().querySelector('[data-tsxt-director-text]'), '再来一条测试');
  click(P().querySelector('[data-tsxt-director-run]'));
  await new Promise((r) => setTimeout(r, 1000));
  check('★ 改动后自动落盘（saveMetadata 被调用）', saved > 0, 'saved=' + saved);
  ctx.saveMetadata = origSave;
}

/* ============================================================ */
console.log('\n=== 8. 魔棒菜单入口（独立环境：宿主有 #extensionsMenu） ===');
{
  const pDom = new JSDOM('<!doctype html><html><body>'
    + '<div id="extensionsMenu"><div class="extension_container">'
    + '<div class="list-group-item flex-container flexGap5 interactable"><span>变量管理器</span></div>'
    + '</div></div><div id="extensionsMenuButton"></div></body></html>');
  const pw = pDom.window;
  const iDom = new JSDOM('<!doctype html><html><body id="scripthost"></body></html>');
  const iw = iDom.window;
  Object.defineProperty(iw, 'parent', { value: pw, configurable: true });
  const m = {}, inj2 = {}, hs = {}, calls = { append: [], replace: [] };
  const c2 = {
    chatMetadata: m, getCurrentChatId: () => 'c1', chat: [{ is_user: true, mes: '开始' }],
    event_types: { MESSAGE_RECEIVED: 'message_received', CHAT_CHANGED: 'chat_id_changed',
      GENERATION_AFTER_COMMANDS: 'G', MESSAGE_SENT: 'message_sent' },
    extension_prompt_types: { NONE: -1, IN_CHAT: 1, BEFORE_PROMPT: 2 },
    eventSource: { on() {}, removeListener() {} },
    setExtensionPrompt(k, v) { inj2[k] = v; }, saveMetadata() {},
  };
  pw.toastr = { info() {}, success() {}, warning() {}, error() {} };
  pw.prompt = () => ''; pw.confirm = () => true;
  const sb = {
    SillyTavern: { getContext: () => c2 }, console,
    window: iw, document: iw.document, navigator: iw.navigator,
    appendInexistentScriptButtons: (b) => calls.append.push(b),
    eventOnButton: (n, cb) => { hs[n] = cb; },
  };
  sb.globalThis = sb; sb.addEventListener = () => {};
  new Function('globalThis', 'window', 'document', 'navigator', 'SillyTavern', 'console',
    'appendInexistentScriptButtons', 'eventOnButton', SRC)(
    sb, iw, iw.document, iw.navigator, sb.SillyTavern, console,
    sb.appendInexistentScriptButtons, sb.eventOnButton);
  const item = pw.document.getElementById('tsxt-ext-menu-item');
  check('★ 魔棒菜单里出现「编辑特殊系统」菜单项', !!item && /编辑特殊系统/.test(item.textContent), item && item.textContent);
  check('★ 结构与酒馆助手一致（list-group-item + interactable + 图标类）',
    !!item && /list-group-item/.test(item.className) && /interactable/.test(item.className)
    && !!item.querySelector('.extensionsMenuExtensionButton'));
  check('★ 有魔棒时不注册顶栏脚本按钮（只留魔棒一个入口）', calls.append.length === 0, JSON.stringify(calls.append));
  if (item) item.dispatchEvent(new pw.MouseEvent('click', { bubbles: true }));
  const p2 = pw.document.getElementById('tsxt-panel');
  check('★ 点菜单项 → 打开面板', !!p2);
  const cb = p2 && p2.querySelector('[data-tsxt-close]');
  if (cb) cb.dispatchEvent(new pw.MouseEvent('click', { bubbles: true }));
  check('★ 关闭按钮能关掉', !pw.document.getElementById('tsxt-panel'));
}

/* ============================================================ */
console.log('\n=== 8b. 纯 UI 增强回归（深浅主题 / 导演指令字数计数） ===');
{
  resetMeta();
  openPanel('common');
  const tb = P().querySelector('[data-tsxt-theme]');
  check('★ 特殊系统头部存在主题切换按钮', !!tb);
  const wasDark = P().classList.contains('tsxt-dark');
  click(tb);
  check('★★ 点击主题按钮切换 tsxt-dark', P().classList.contains('tsxt-dark') !== wasDark);
  click(tb);
  const cnt = P().querySelector('[data-tsxt-director-count]');
  check('★ 导演指令初始字数显示 0 / 160', !!cnt && cnt.textContent.trim() === '0 / 160', cnt && cnt.textContent);
  setVal(P().querySelector('[data-tsxt-director-text]'), '老陈推门进来');
  check('★★ 输入后字数实时更新为 6 / 160', cnt && cnt.textContent.trim() === '6 / 160', cnt && cnt.textContent);
  setVal(P().querySelector('[data-tsxt-director-text]'), '字'.repeat(145));
  check('★ 接近上限（≥140 字）高亮警告色', cnt && cnt.classList.contains('tsxt-counter-warn'));
  closeP();
}

/* ============================================================ */
console.log('\n=== 9. 卸载清理 ===');
{
  if (P()) closeP();
  iframeWin.dispatchEvent(new iframeWin.Event('pagehide'));
  check('★★ 卸载清理：注入槽写空 + 面板关闭',
    (injections['tsxt_state'] || {}).value === '' && !P(), JSON.stringify(injections).slice(0, 200));
}

console.log('\n----------------------------------------');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
