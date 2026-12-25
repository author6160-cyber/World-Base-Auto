/* ============================================================
 * 世界基底（自动） · 「模板绑定用户」回归测试（v2.1）
 * ------------------------------------------------------------
 * 为什么单独一支：这套功能最容易出的不是崩溃，而是**静默错配** ——
 * 切了 persona 却套了别人的模板，用户的设定被换成另一套还不自知。
 *
 * 钉住的语义：
 *   ① 识别：name1 + powerUserSettings.personas（{头像: 名字}）→ avatar 优先、名字兜底
 *   ② 绑定：一个用户最多一套；改绑自动解绑旧的；v1 旧库读进来不炸
 *   ③ 自动套用：只在「本聊天没有任何设定」时；空聊天按绑定，没绑定走全局默认
 *   ④ 已有设定：切 persona **绝不覆盖**，只出提示条；点一下才替换（走快照）
 *   ⑤ 记录 sjda_tpl_used 只喂提示条，不进导出、不动 base
 *   ⑥ 名字/模板名当文本渲染（XSS）
 *
 * 跑法： node _test/test-persona-template.mjs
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
const listeners = {}, injections = {};
const ctx = {
  chatMetadata: meta,
  chatId: 'chat-A', getCurrentChatId: () => 'chat-A',
  chat: [{ is_user: true, mes: '开始' }],
  name1: '白鹭',
  powerUserSettings: { personas: { 'bailu.png': '白鹭', 'qingniao.png': '青鸟' } },
  event_types: {
    MESSAGE_RECEIVED: 'message_received', MESSAGE_DELETED: 'message_deleted',
    MESSAGE_EDITED: 'message_edited', MESSAGE_SWIPED: 'message_swiped',
    CHAT_CHANGED: 'chat_id_changed', CHAT_LOADED: 'chat_loaded',
    GENERATION_AFTER_COMMANDS: 'G', MESSAGE_SENT: 'message_sent',
    PERSONA_CHANGED: 'persona_changed',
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
let confirmAnswer = true;
const dialogLog = [];
parentWin.confirm = (m) => { dialogLog.push(m); return confirmAnswer; };
parentWin.prompt = () => '';

const sandbox = {
  SillyTavern: { getContext: () => ctx }, console,
  window: iframeWin, document: iframeWin.document, navigator: iframeWin.navigator,
  appendInexistentScriptButtons: () => {},
  eventOnButton: (n, cb) => { btnHandlers[n] = cb; },
};
sandbox.globalThis = sandbox;
sandbox.addEventListener = () => {};

const fn = new Function('globalThis','window','document','navigator','SillyTavern','console',
                        'appendInexistentScriptButtons','eventOnButton', SRC);
fn(sandbox, iframeWin, iframeWin.document, iframeWin.navigator, sandbox.SillyTavern, console,
   sandbox.appendInexistentScriptButtons, sandbox.eventOnButton);

/* ---------- 全局存储桩 ---------- */
const store = new Map();
ctx.accountStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); },
};
const TPLKEY = 'sjda_templates';
const libOf = () => (store.has(TPLKEY) ? JSON.parse(store.get(TPLKEY)) : null);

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
const titles = () => {
  const b = base();
  if (!b) return [];
  return (b.cats || []).reduce((a, c) => a.concat((c.items || []).map((x) => x.title)), []);
};
const used = () => (meta.sjda_tpl_used ? JSON.parse(meta.sjda_tpl_used) : null);

/* 新聊天：清空本聊天元数据 → 触发 CHAT_CHANGED（与 ST 换聊天时的路径一致） */
const newChat = () => {
  Object.keys(meta).forEach((k) => delete meta[k]);
  (listeners[ctx.event_types.CHAT_CHANGED] || []).forEach((f) => f());
};
/* 切 persona：只改 name1 + 触发事件（ST 的行为：persona 是全局的，不重载聊天） */
const switchPersona = (name) => {
  ctx.name1 = name;
  (listeners[ctx.event_types.PERSONA_CHANGED] || []).forEach((f) => f());
};

const TPL = (name, marker) => ({
  name: name,
  base: { v: 1, cats: [{ id: 'c1', name: '人物', items: [{ id: 'i1', title: marker, body: marker + '的正文' }] }] },
  updatedAt: '2026-11-16 10:00',
});

/* 旧库（v:1）—— 顺便验证迁移 */
store.set(TPLKEY, JSON.stringify({ v: 1, def: '', list: [TPL('模板A', '白鹭专属'), TPL('模板B', '青鸟专属')] }));

/* ---------------------------------------------------------------- */
console.log('=== 1. 旧库迁移 + 识别当前用户 ===');
{
  openTpl();
  check('★ v1 旧库能读（不因版本号变化丢模板）', !!(libOf() && libOf().list.length === 2),
    JSON.stringify(libOf() && libOf().list.map((x) => x.name)));
  check('★ 读的时候不偷偷改写你的库（只归一，v 仍是 1）', libOf().v === 1, String(libOf().v));
  check('旧模板没有 persona 字段（不凭空绑定）',
    !libOf().list[0].persona && !libOf().list[1].persona, JSON.stringify(libOf().list[0]));
  check('★ 浮层同时报出「当前用户」（绑定前先让你看清绑给谁）',
    /当前用户：白鹭/.test(sheet().textContent), sheet().textContent.slice(0, 120));
  check('未绑定时每行都写明「用户：未绑定」',
    (sheet().textContent.match(/用户：未绑定/g) || []).length === 2,
    String((sheet().textContent.match(/用户：未绑定/g) || []).length));
  check('按钮文案说明会绑给谁', !!P().querySelector('[data-sjda-tplbind="模板A"]')
    && P().querySelector('[data-sjda-tplbind="模板A"]').textContent.indexOf('白鹭') >= 0,
    P().querySelector('[data-sjda-tplbind="模板A"]') && P().querySelector('[data-sjda-tplbind="模板A"]').textContent);
}

console.log('\n=== 2. 绑定：记下头像（改名不变）+ 名字 ===');
{
  click(P().querySelector('[data-sjda-tplbind="模板A"]'));
  const t = libOf().list.find((x) => x.name === '模板A');
  check('★ 绑定写进全局库', !!(t && t.persona), JSON.stringify(t));
  check('★ 记的是头像文件名（唯一标识，改显示名不丢）', t.persona.avatar === 'bailu.png', JSON.stringify(t.persona));
  check('同时记显示名（给界面看 / 头像取不到时兜底）', t.persona.name === '白鹭', JSON.stringify(t.persona));
  check('★ 真正发生写入后版本号才升到 2', libOf().v === 2, String(libOf().v));
  check('绑完浮层自动刷新，立刻显示绑定对象',
    /用户：白鹭/.test(sheet().textContent), sheet().textContent.slice(0, 160));
  check('已绑当前用户的模板，按钮变成「解除绑定」',
    !!P().querySelector('[data-sjda-tplunbind="模板A"]'));
  check('toast 说清楚"新聊天会自动用它"',
    toastLog.some((x) => x[1].indexOf('新聊天会自动用它') >= 0), JSON.stringify(toastLog.slice(-1)));
  // 未绑的那套仍是「绑定」按钮 —— 两行状态不能串
  check('未绑的模板仍显示「绑定到当前用户」',
    !!P().querySelector('[data-sjda-tplbind="模板B"]'));
}

console.log('\n=== 3. 一个用户最多一套：改绑自动解绑旧的 ===');
{
  click(P().querySelector('[data-sjda-tplbind="模板B"]'));       // 白鹭改绑 B
  const a = libOf().list.find((x) => x.name === '模板A');
  const b = libOf().list.find((x) => x.name === '模板B');
  check('★★ 旧的那套被解绑（不留两套同时绑一个人）', !a.persona, JSON.stringify(a));
  check('★ 新的那套绑上了', !!(b.persona && b.persona.avatar === 'bailu.png'), JSON.stringify(b.persona));
  check('toast 明说原模板已不绑这个用户（不是静默换）',
    toastLog.some((x) => x[1].indexOf('不再绑定这个用户') >= 0), JSON.stringify(toastLog.slice(-1)));
}

console.log('\n=== 4. 新聊天：按当前用户选模板（avatar 优先） ===');
{
  /* 复原成"白鹭→A / 青鸟→B" */
  click(P().querySelector('[data-sjda-tplbind="模板A"]'));
  switchPersona('青鸟');
  closeSheet();
  openTpl();
  click(P().querySelector('[data-sjda-tplbind="模板B"]'));
  const a = libOf().list.find((x) => x.name === '模板A');
  const b = libOf().list.find((x) => x.name === '模板B');
  check('两套各绑一个人', a.persona.avatar === 'bailu.png' && b.persona.avatar === 'qingniao.png',
    JSON.stringify([a.persona, b.persona]));

  closeSheet();
  switchPersona('白鹭');
  newChat();
  check('★★ 白鹭的新聊天自动带入「模板A」的内容', titles().indexOf('白鹭专属') >= 0, JSON.stringify(titles()));
  check('★ 没有串到另一套（不含青鸟的内容）', titles().indexOf('青鸟专属') < 0, JSON.stringify(titles()));
  check('★ 记下"本聊天由哪套模板起"', !!(used() && used().name === '模板A'), JSON.stringify(used()));
  check('toast 说明是"用户绑定的"模板（而不是含糊的"默认"）',
    toastLog.some((x) => x[1].indexOf('白鹭') >= 0 && x[1].indexOf('绑定的设定模板') >= 0),
    JSON.stringify(toastLog.slice(-2)));

  newChat();
  check('同一用户再开新聊天，仍是同一套（不随机）', titles().indexOf('白鹭专属') >= 0, JSON.stringify(titles()));

  switchPersona('青鸟');
  newChat();
  check('★★ 换成青鸟后，新聊天用的是「模板B」', titles().indexOf('青鸟专属') >= 0, JSON.stringify(titles()));
  check('确实不是白鹭那套', titles().indexOf('白鹭专属') < 0, JSON.stringify(titles()));
}

console.log('\n=== 5. 没绑定的用户 → 退回全局默认模板 ===');
{
  const lib = libOf();
  lib.def = '模板A';
  store.set(TPLKEY, JSON.stringify(lib));
  switchPersona('路人甲');                 // powerUserSettings 里没有这个人
  newChat();
  check('★ 没绑定的用户用「默认模板」', titles().indexOf('白鹭专属') >= 0, JSON.stringify(titles()));
  check('toast 用的是"默认的"，没假冒成"用户绑定的"',
    toastLog.some((x) => x[1].indexOf('默认的设定模板') >= 0), JSON.stringify(toastLog.slice(-1)));

  const lib2 = libOf();
  lib2.def = '';
  store.set(TPLKEY, JSON.stringify(lib2));
  newChat();
  check('★ 既没绑定也没默认 → 回到默认分类骨架（7 类 0 条，行为与旧版一致）',
    (base().cats || []).length === 7 && titles().length === 0,
    JSON.stringify((base().cats || []).map((c) => c.name)));
}

console.log('\n=== 6. 已有设定的聊天切 persona：绝不覆盖，只出提示条 ===');
{
  switchPersona('白鹭');
  newChat();                                    // 白鹭专属
  switchPersona('青鸟');                        // 已有设定 → 只该提示
  check('★★ 设定一条都没被换掉', titles().indexOf('白鹭专属') >= 0 && titles().indexOf('青鸟专属') < 0,
    JSON.stringify(titles()));
  check('★ 面板没开时也不该崩（rerender 无 root 直接返回）', true);

  openCur();
  const notice = P().querySelector('.sjda-pnotice');
  check('★ 出现提示条', !!notice, notice ? 'ok' : '没找到 .sjda-pnotice');
  check('★ 提示条写明当前用户与它绑定的模板',
    !!notice && /当前用户是/.test(notice.textContent) && /青鸟/.test(notice.textContent) && /模板B/.test(notice.textContent),
    notice && notice.textContent.slice(0, 120));
  check('★★ 明说"切用户不会自动覆盖"（用户才敢放心切）',
    !!notice && /不会自动覆盖/.test(notice.textContent), notice && notice.textContent.slice(0, 120));
  check('提示条带一个明确的动作按钮', !!P().querySelector('[data-sjda-papply="模板B"]'));

  const before = titles().slice();
  confirmAnswer = false;
  click(P().querySelector('[data-sjda-papply="模板B"]'));
  check('★★ 取消 → 设定原地不动', JSON.stringify(titles()) === JSON.stringify(before), JSON.stringify(titles()));
  check('取消时确实问过（不是静默替换）', dialogLog.some((m) => m.indexOf('整体替换') >= 0), JSON.stringify(dialogLog.slice(-1)));

  confirmAnswer = true;
  click(P().querySelector('[data-sjda-papply="模板B"]'));
  check('★ 确认后才换成模板B', titles().indexOf('青鸟专属') >= 0, JSON.stringify(titles()));
  check('★ 换完提示条消失（不会一直挂着催）', !P().querySelector('.sjda-pnotice'),
    P().querySelector('.sjda-pnotice') && P().querySelector('.sjda-pnotice').textContent.slice(0, 80));
  check('★ 套前存了快照（还能换回来）', meta.sjda_trash !== undefined, Object.keys(meta).join(','));
  check('套用后"本聊天由哪套起"也更新了', used().name === '模板B', JSON.stringify(used()));
}

console.log('\n=== 7. 「本聊天别再自动套用」优先于用户绑定 ===');
{
  meta.sjda_noauto = 1;
  switchPersona('白鹭');
  /* 用 reloadChat 而不是 newChat：newChat 会清空整份元数据（noauto 也就没了）。
   * 真实场景是同一个聊天重新载入—— 标记必须还在。 */
  delete meta.sjda_base; delete meta.sjda_tpl_used;
  (listeners[ctx.event_types.CHAT_CHANGED] || []).forEach((f) => f());
  check('★★ 手动关了自动套用 → 即使白鹭绑了模板A 也不带',
    titles().length === 0 && (base().cats || []).length === 7, JSON.stringify(titles()));
}

console.log('\n=== 8. 头像取不到 → 退化成按名字认（功能不消失） ===');
{
  delete ctx.powerUserSettings;
  switchPersona('白鹭');
  newChat();
  check('★★ 宿主不暴露 personas 时，仍能按名字命中模板A', titles().indexOf('白鹭专属') >= 0,
    JSON.stringify(titles()));
  openTpl();
  check('★ 界面如实标出"仅按名字认"（改名会失配，得让人知道）',
    /（仅按名字认）/.test(sheet().textContent) || /仅名字/.test(sheet().textContent),
    sheet().textContent.slice(0, 180));
  ctx.powerUserSettings = { personas: { 'bailu.png': '白鹭', 'qingniao.png': '青鸟' } };
}

console.log('\n=== 8b. 不弄头像 / 换头像 / 改名：都不该失配 ===');
{
  /* 用户 2026-11-16："我基本不弄头像的"。ST 给每条 persona 生成唯一头像文件名
   *（时间戳-名字.png，图是默认头像），所以"不弄头像"本来就有唯一标识；
   * 但绑定不该让用户为看不见的文件名负责 —— 匹配改成名字为主、头像只兜底。 */
  ctx.powerUserSettings = { personas: { 'brand-new.png': '白鹭', 'qingniao.png': '青鸟' } };
  switchPersona('白鹭');
  newChat();
  check('★★ 换了头像文件名、名字没变 → 仍命中模板A',
    titles().indexOf('白鹭专属') >= 0, JSON.stringify(titles()));

  // 改名（头像没变）→ 名字失配，头像兜底
  ctx.powerUserSettings = { personas: { 'bailu.png': '白鹭改名了' } };
  switchPersona('白鹭改名了');
  newChat();
  check('★★ 改名后名字失配 → 靠头像兜底仍命中模板A',
    titles().indexOf('白鹭专属') >= 0, JSON.stringify(titles()));

  /* 优先级证明：名字与头像**指向不同模板**时，必须听名字。
   * （若还按头像优先，这里会套到「别套我」= 青鸟那套，正是用户担心的错配。） */
  const cross = {
    v: 2, def: '',
    list: [
      { name: '别套我', base: TPL('别套我', '青鸟专属').base, persona: { name: '青鸟', avatar: 'cross.png' } },
      { name: '模板A', base: TPL('模板A', '白鹭专属').base, persona: { name: '白鹭', avatar: 'bailu.png' } },
    ],
  };
  store.set(TPLKEY, JSON.stringify(cross));
  ctx.powerUserSettings = { personas: { 'cross.png': '白鹭' } };
  switchPersona('白鹭');
  newChat();
  check('★★★ 名字与头像指向不同模板时，听名字的（不被头像带跑）',
    titles().indexOf('白鹭专属') >= 0 && titles().indexOf('青鸟专属') < 0, JSON.stringify(titles()));

  // 复原
  store.set(TPLKEY, JSON.stringify({ v: 2, def: '', list: [TPL('模板A', '白鹭专属'), TPL('模板B', '青鸟专属')] }));
  const lib = libOf();
  lib.list[0].persona = { name: '白鹭', avatar: 'bailu.png' };
  lib.list[1].persona = { name: '青鸟', avatar: 'qingniao.png' };
  store.set(TPLKEY, JSON.stringify(lib));
  ctx.powerUserSettings = { personas: { 'bailu.png': '白鹭', 'qingniao.png': '青鸟' } };
}

console.log('\n=== 9. 脏库（两套绑同一人）→ 归一后只留一套 ===');
{
  const dirty = {
    v: 2, def: '',
    list: [
      { name: 'X', base: TPL('X', 'X内容').base, persona: { name: '白鹭', avatar: 'bailu.png' } },
      { name: 'Y', base: TPL('Y', 'Y内容').base, persona: { name: '白鹭', avatar: 'bailu.png' } },
    ],
  };
  store.set(TPLKEY, JSON.stringify(dirty));
  closeSheet();
  openTpl();
  /* 按行统计，不按整块文本 —— 表头那行写着「当前用户：白鹭」，
   * 直接 match 整块会把表头也算进来（把自己坑了一次）。 */
  const tplRows = () => Array.from(P().querySelectorAll('.sjda-tplrow'));
  const n = tplRows().filter((r) => /用户：白鹭/.test(r.textContent)).length;
  check('★★ 界面上只有一个「用户：白鹭」（另一套当没绑）', n === 1, String(n));
  check('另一套显示未绑定', /用户：未绑定/.test(sheet().textContent), sheet().textContent.slice(0, 160));
}

console.log('\n=== 10. sjda_tpl_used 只喂提示条：不进导出、不动设定 ===');
{
  store.set(TPLKEY, JSON.stringify({ v: 2, def: '', list: [TPL('模板A', '白鹭专属'), TPL('模板B', '青鸟专属')] }));
  const lib = libOf();
  lib.list[0].persona = { name: '白鹭', avatar: 'bailu.png' };
  lib.list[1].persona = { name: '青鸟', avatar: 'qingniao.png' };
  store.set(TPLKEY, JSON.stringify(lib));
  switchPersona('白鹭');
  newChat();
  closeSheet();
  openCur();
  click(P().querySelector('[data-sjda-export]'));
  const area = P().querySelector('[data-sjda-exporttext]');
  check('导出浮层打开了', !!area);
  check('★★ 导出里没有模板记录（那是本聊天的元数据，不是设定）',
    !!area && area.value.indexOf('sjda_tpl_used') < 0 && area.value.indexOf('模板A') < 0,
    area ? area.value.slice(0, 100) : '(没弹)');
  check('导入/导出仍只有设定条目本身', !!area && area.value.indexOf('白鹭专属') >= 0,
    area ? area.value.slice(0, 100) : '(没弹)');
  closeSheet();
  check('模板库没被导出动作改动', libOf().list.length === 2 && !!libOf().list[0].persona);
}

console.log('\n=== 10b. 聊天还没载入时，绝不写任何设定 ===');
{
  /* PERSONA_CHANGED 可能在启动阶段就触发，那一刻 chatMetadata 还是空的。
   * 写进去就是一份没人认领的孤儿设定（ST 随后加载真聊天时把它盖掉）。 */
  const keepId = ctx.getCurrentChatId;
  const keepChat = ctx.chatId;
  ctx.getCurrentChatId = () => '';
  ctx.chatId = '';
  delete meta.sjda_base;
  (listeners[ctx.event_types.CHAT_CHANGED] || []).forEach((f) => f());
  check('★★ chat 就绪前触发 CHAT_CHANGED → 一条设定都不写', meta.sjda_base === undefined,
    String(meta.sjda_base));
  ctx.getCurrentChatId = keepId;
  ctx.chatId = keepChat;
  check('恢复就绪后功能照常（不因守卫卡死）', (() => { openCur(); return !!P(); })());
}

console.log('\n=== 11. XSS：模板名 / 用户名都是用户输入，必须当文本 ===');
{
  store.set(TPLKEY, JSON.stringify({
    v: 2, def: '',
    list: [{ name: '<img src=x>', base: TPL('x', 'x内容').base, persona: { name: '<b>黑</b>', avatar: 'x.png' } }],
  }));
  switchPersona('<b>黑</b>');
  closeSheet();
  openTpl();
  check('★ 模板名不产生 img 元素', P().querySelectorAll('img').length === 0,
    String(P().querySelectorAll('img').length));
  check('模板名原样以文本可见（是转义，不是吞掉）',
    sheet().textContent.indexOf('<img src=x>') >= 0, sheet().textContent.slice(0, 120));
  check('用户名里的标签同样是文本', sheet().textContent.indexOf('<b>黑</b>') >= 0,
    sheet().textContent.slice(0, 160));
}

console.log('\n----------------------------------------');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
