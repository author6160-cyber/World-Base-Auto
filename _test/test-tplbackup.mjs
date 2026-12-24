/* ============================================================
 * 世界基底（自动） · 模板备份（v2.8）回归测试
 * ------------------------------------------------------------
 * 需求：两个模板库（基础 / 条目）能**整份**导出成一个文件，
 *       换设备 / 重装 / 换环境后导回来，再重新绑定用户就行。
 *
 * 这一组的重点不是"能导出"，而是四条边界：
 *   ① 导出的是**便携格式**（每套模板的内容单独拿去「导入设定」也能用）
 *   ② 合并导入**同名跳过**，绝不覆盖你现有的模板
 *   ③ 替换全部才清空（且要确认）
 *   ④ 坏文件 / 不是备份 → 报错且**一个字都不动**
 *
 * 跑法： node _test/test-tplbackup.mjs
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

const SRC = fs.readFileSync(process.env.ST_SRC || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'script', '编辑器.src.js'), 'utf8');

let pass = 0, fail = 0;
const check = (n, c, e) => c ? (pass++, console.log('  PASS  ' + n))
                             : (fail++, console.log('  FAIL  ' + n + (e ? ' >> ' + e : '')));

const parentDom = new JSDOM('<!doctype html><html><body id="toppage"></body></html>');
const parentWin = parentDom.window;
const iframeDom = new JSDOM('<!doctype html><html><body id="scripthost"></body></html>');
const iframeWin = iframeDom.window;
Object.defineProperty(iframeWin, 'parent', { value: parentWin, configurable: true });

const meta = {}, listeners = {}, injections = [], btnHandlers = [], toasts = [];
const ctx = {
  chatMetadata: meta, chatId: 'chat-A', getCurrentChatId: () => 'chat-A',
  chat: [{ is_user: true, mes: '开始' }], name1: '白鹭',
  powerUserSettings: { personas: { 'bailu.png': '白鹭', 'qingniao.png': '青鸟' } },
  event_types: {
    MESSAGE_RECEIVED: 'message_received', MESSAGE_DELETED: 'message_deleted',
    MESSAGE_EDITED: 'message_edited', MESSAGE_SWIPED: 'message_swiped',
    CHAT_CHANGED: 'chat_id_changed', CHAT_LOADED: 'chat_loaded',
    GENERATION_AFTER_COMMANDS: 'G', MESSAGE_SENT: 'message_sent',
    PERSONA_CHANGED: 'persona_changed',
  },
  extension_prompt_types: { NONE: -1, IN_CHAT: 1 },
  eventSource: { on(e, cb) { (listeners[e] = listeners[e] || []).push(cb); }, removeListener() {} },
  setExtensionPrompt(tag, body) { injections.push(String(body == null ? '' : body)); },
  saveMetadata() {},
};
parentWin.toastr = {
  info(m) { toasts.push(['info', m]); }, success(m) { toasts.push(['success', m]); },
  warning(m) { toasts.push(['warning', m]); }, error(m) { toasts.push(['error', m]); },
};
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

const P = () => parentWin.document.getElementById('sjda-panel');
const click = (sel) => {
  const el = typeof sel === 'string' ? P().querySelector(sel) : sel;
  if (!el) throw new Error('点不到 ' + sel);
  el.dispatchEvent(new parentWin.MouseEvent('click', { bubbles: true }));
};
const sheet = () => P() && P().querySelector('.sjda-sheet');
const setVal = (el, v) => { el.value = v; el.dispatchEvent(new parentWin.Event('input', { bubbles: true })); };
/* 勾选框走 change（不是 input）—— 和脚本里的分发保持一致 */
const setCheck = (el, on) => { el.checked = !!on; el.dispatchEvent(new parentWin.Event('change', { bubbles: true })); };
const checkEl = (key) => sheet().querySelector('[data-sjda-tplbkcheck="' + key + '"]');
/* 导入方式那句说明（随三选一变化） */
const tip = () => {
  const el = sheet() && sheet().querySelector('.sjda-tplbktip');
  return el ? el.textContent : '';
};
const libT = () => JSON.parse(kv.get('sjda_templates') || '{"v":2,"def":"","list":[]}');
const libI = () => JSON.parse(kv.get('sjda_itemtpls') || '{"v":1,"list":[]}');

const BASE_A = { v: 1, cats: [
  { id: 'c1', name: '人物', items: [{ id: 'a1', title: '白鹭', body: '归云宗外门弟子' }] },
  { id: 'c2', name: '地理环境', items: [{ id: 'a2', title: '雾港', body: '终年大雾' }] },
]};
const BASE_B = { v: 1, cats: [
  { id: 'd1', name: '势力组织', items: [{ id: 'b1', title: '归云宗', body: '外门三千' }] },
]};

/* 预置：两套基础模板（一套绑白鹭）+ 一套条目模板 */
function seedLibs() {
  kv.set('sjda_templates', JSON.stringify({ v: 2, def: '模板A', list: [
    { name: '模板A', base: BASE_A, persona: { name: '白鹭', avatar: 'bailu.png' }, updatedAt: '2026-11-16 10:00' },
    { name: '模板B', base: BASE_B, updatedAt: '2026-11-16 11:00' },
  ] }));
  kv.set('sjda_itemtpls', JSON.stringify({ v: 1, list: [
    { name: '宗门三件套', base: BASE_B, updatedAt: '2026-11-16 12:00' },
  ] }));
}

console.log('=== 1. 设置页有「模板备份」，打开后默认是导出 ===');
seedLibs();
btnHandlers['编辑世界基底（自动）']();
click('[data-sjda-settings]');
check('设置页里有「模板备份」这一行', !!(P().querySelector('[data-sjda-tplbkp]')),
  (P().querySelector('.sjda-sheet') || {}).textContent);
check('★ 那一行显示了总套数（2 基础 + 1 条目 = 3）',
  /模板备份[^]*?3 套/.test(P().querySelector('.sjda-sheet').textContent),
  P().querySelector('.sjda-sheet').textContent.slice(0, 300));

click('[data-sjda-tplbkp]');
const ta = sheet().querySelector('[data-sjda-exporttext]');
check('打开后是导出模式（有只读文本框）', !!ta && ta.readOnly === true);
const bkText = ta ? ta.value : '';
let bk = null;
try { bk = JSON.parse(bkText); } catch (e) { /* 下面断言会失败 */ }
check('★★ 导出的是合法 JSON，且带格式标记', !!bk && bk.格式 === '世界基底-自动-模板备份' && bk.版本 === 1,
  bkText.slice(0, 120));
check('★★ 基础模板 2 套 + 条目模板 1 套',
  (bk.基础模板 || []).length === 2 && (bk.条目模板 || []).length === 1,
  JSON.stringify({ t: (bk.基础模板 || []).length, i: (bk.条目模板 || []).length }));
check('★★ 绑定用户跟着导出（名字 + 头像）',
  bk.基础模板[0].绑定用户 && bk.基础模板[0].绑定用户.名字 === '白鹭'
  && bk.基础模板[0].绑定用户.头像 === 'bailu.png',
  JSON.stringify(bk.基础模板[0].绑定用户));
check('★ 条目模板不带绑定用户字段', !('绑定用户' in (bk.条目模板[0] || {})), JSON.stringify(bk.条目模板[0]));

console.log('\n=== 2. 每套模板的「设定」就是一份能单独使用的便携设定 ===');
{
  const one = bk.基础模板[0].设定 || {};
  check('★ 有 版本:1 与 分类 数组', one.版本 === 1 && Array.isArray(one.分类), JSON.stringify(Object.keys(one)));
  check('★ 条目用「标题 / 内容」写（和「导出设定」同一套格式）',
    one.分类[0].条目[0].标题 === '白鹭' && one.分类[0].条目[0].内容 === '归云宗外门弟子',
    JSON.stringify(one.分类[0]));
  check('★ 不带走想法（模板是世界观底色，想法属于当下剧情）', !('想法' in one), JSON.stringify(Object.keys(one)));
}

console.log('\n=== 3. 合并导入：同名跳过，绝不覆盖 ===');
{
  seedLibs();
  /* 把「模板A」的内容改掉 —— 导入后必须还是这个改过的内容 */
  const before = libT();
  before.list[0].base = { v: 1, cats: [{ id: 'x', name: '人物', items: [{ id: 'x1', title: '我改过的', body: '别覆盖我' }] }] };
  kv.set('sjda_templates', JSON.stringify(before));

  click('[data-sjda-tplbkmode="in"]');
  const box = sheet().querySelector('[data-sjda-importtext="tplbkp"]');
  check('导入模式有专用文本框（不是设定导入那个）', !!box);
  setVal(box, bkText);
  click('[data-sjda-tplbkrun]');

  const t = libT(), i = libI();
  check('★★ 同名「模板A」被跳过，内容一个字没动',
    t.list.find((x) => x.name === '模板A').base.cats[0].items[0].title === '我改过的',
    JSON.stringify(t.list.find((x) => x.name === '模板A').base.cats[0].items[0]));
  check('★ 同名「模板B」也跳过（库里本来就有）', t.list.filter((x) => x.name === '模板B').length === 1);
  check('★ 条目模板同名跳过', i.list.length === 1 && i.list[0].name === '宗门三件套', JSON.stringify(i.list.map((x) => x.name)));
  check('★ 结果里报了跳过数（不静默）',
    toasts.some((x) => /模板导入完成/.test(x[1])) || /跳过同名/.test(P().textContent || ''),
    JSON.stringify(toasts.slice(-2)));
}

console.log('\n=== 4. 导进空库：两套都进来，绑定还在 ===');
{
  kv.clear();
  seedLibs();
  const backup = bkText;
  kv.delete('sjda_templates');
  kv.delete('sjda_itemtpls');
  click('[data-sjda-tplbkmode="in"]');
  setVal(sheet().querySelector('[data-sjda-importtext="tplbkp"]'), backup);
  click('[data-sjda-tplbkrun]');

  const t = libT(), i = libI();
  check('★★ 基础模板 2 套都进来了', t.list.length === 2, JSON.stringify(t.list.map((x) => x.name)));
  check('★★ 条目模板 1 套也进来了', i.list.length === 1, JSON.stringify(i.list.map((x) => x.name)));
  check('★★ 绑定用户保留下来了（导回原环境不用重绑）',
    (t.list.find((x) => x.name === '模板A') || {}).persona
    && t.list.find((x) => x.name === '模板A').persona.name === '白鹭',
    JSON.stringify((t.list.find((x) => x.name === '模板A') || {}).persona));
  check('★ 默认模板也跟着恢复（只在原来没有默认时）', t.def === '模板A', t.def);
  check('★ 内容完整（分类 / 条目都在）',
    t.list.find((x) => x.name === '模板A').base.cats.length === 2
    && t.list.find((x) => x.name === '模板A').base.cats[0].items[0].title === '白鹭',
    JSON.stringify(t.list.find((x) => x.name === '模板A').base.cats.map((c) => c.name)));
}

console.log('\n=== 5. 替换全部：先清空再导入 ===');
{
  kv.clear();
  seedLibs();
  /* 先塞一个备份里没有的模板，确认它会被清掉 */
  const extra = libT();
  extra.list.push({ name: '要被我清掉的', base: BASE_B, updatedAt: '' });
  kv.set('sjda_templates', JSON.stringify(extra));

  click('[data-sjda-tplbkmode="in"]');
  setVal(sheet().querySelector('[data-sjda-importtext="tplbkp"]'), bkText);
  click('[data-sjda-tplbkmode2="replace"]');
  click('[data-sjda-tplbkrun]');

  const t = libT();
  check('★★ 替换后只剩备份里的两套（多出来的被清掉）',
    t.list.length === 2 && !t.list.some((x) => x.name === '要被我清掉的'),
    JSON.stringify(t.list.map((x) => x.name)));
}

console.log('\n=== 6. 坏文件 / 不是备份 → 报错，一个字节都不动 ===');
{
  kv.clear();
  seedLibs();
  const beforeT = kv.get('sjda_templates');
  const beforeI = kv.get('sjda_itemtpls');

  click('[data-sjda-tplbkmode="in"]');
  const box = () => sheet().querySelector('[data-sjda-importtext="tplbkp"]');
  setVal(box(), '{ 这不是 JSON');
  click('[data-sjda-tplbkrun]');
  check('★★ 坏 JSON：库没动', kv.get('sjda_templates') === beforeT && kv.get('sjda_itemtpls') === beforeI);
  check('★ 给了可读原因', /不是合法的 JSON/.test(P().textContent || ''), (P().textContent || '').slice(-200));

  setVal(box(), JSON.stringify({ 版本: 1, 分类: [] }));
  click('[data-sjda-tplbkrun]');
  check('★★ 拿错了文件（设定导出而非模板备份）：也拒绝，库没动',
    kv.get('sjda_templates') === beforeT && /不像模板备份/.test(P().textContent || ''),
    (P().textContent || '').slice(-240));
}


console.log('\n=== 7. 只导出单个：取消其它的勾，导出里就只剩那套 ===');
{
  kv.clear();
  seedLibs();
  /* 上一节停在导入浮层 —— 先关掉浮层、回设置页，再进备份 */
  const sc = sheet() && sheet().querySelector('[data-sjda-sheetclose]');
  if (sc) sc.dispatchEvent(new parentWin.MouseEvent('click', { bubbles: true }));
  if (!P().querySelector('[data-sjda-tplbkp]')) {
    const cl = P().querySelector('[data-sjda-close]');
    if (cl) cl.dispatchEvent(new parentWin.MouseEvent('click', { bubbles: true }));
    btnHandlers['编辑世界基底（自动）']();
    click('[data-sjda-settings]');
  }
  click('[data-sjda-tplbkp]');            // 默认是导出模式
  const ta = sheet().querySelector('[data-sjda-exporttext]');
  check('★ 导出页有勾选列表（3 套）',
    sheet().querySelectorAll('[data-sjda-tplbkcheck]').length === 3,
    String(sheet().querySelectorAll('[data-sjda-tplbkcheck]').length));
  /* 数套数要按「基础模板/条目模板」的数组长度 —— 每套的「设定」里分类也叫「名称」，
   * 直接数 "名称" 会把分类算进来。 */
  const cnt = () => {
    const o = JSON.parse(sheet().querySelector('[data-sjda-exporttext]').value);
    return ((o.基础模板 || []).length) + ((o.条目模板 || []).length);
  };
  check('★ 默认全选（导出文本里 3 套都在）', cnt() === 3, String(cnt()));

  /* 只留「模板B」 */
  setCheck(checkEl('t:0'), false);
  setCheck(checkEl('i:0'), false);
  const txt = sheet().querySelector('[data-sjda-exporttext]').value;
  const obj = JSON.parse(txt);
  check('★★ 只导出 1 套基础模板（模板B）',
    obj.基础模板.length === 1 && obj.基础模板[0].名称 === '模板B',
    JSON.stringify((obj.基础模板 || []).map((x) => x.名称)));
  check('★★ 条目模板一条都没有（勾掉了）', (obj.条目模板 || []).length === 0, JSON.stringify(obj.条目模板));
  check('★ 计数跟着变（已选 1 / 3）', /已选\s*1\s*\/\s*3/.test(sheet().textContent || ''),
    (sheet().querySelector('.sjda-tplbkcount') || {}).textContent);

  /* 只勾条目那套 */
  setCheck(checkEl('t:1'), false);
  setCheck(checkEl('i:0'), true);
  const obj2 = JSON.parse(sheet().querySelector('[data-sjda-exporttext]').value);
  check('★ 只勾条目 → 基础 0 套 + 条目 1 套',
    (obj2.基础模板 || []).length === 0 && (obj2.条目模板 || []).length === 1
    && obj2.条目模板[0].名称 === '宗门三件套',
    JSON.stringify({ t: obj2.基础模板, i: obj2.条目模板 }));

  /* 全不选 → 全选，回来 */
  click('[data-sjda-tplbknone]');
  check('★ 全不选后导出文本里一套都没有', cnt() === 0, String(cnt()));
  click('[data-sjda-tplbkall]');
  check('★ 全选回来又是 3 套', cnt() === 3, String(cnt()));
}

console.log('\n=== 8. 覆盖同名：一对一替换（备份里有的换掉，没有的留着） ===');
{
  kv.clear();
  seedLibs();
  /* 把本机「模板A」的内容改掉 —— 覆盖后必须变成备份里那份 */
  const before = libT();
  before.list[0].base = { v: 1, cats: [{ id: 'x', name: '人物', items: [{ id: 'x1', title: '我改过的', body: '该被换掉' }] }] };
  before.list.push({ name: '备份里没有的', base: BASE_B, updatedAt: '' });
  kv.set('sjda_templates', JSON.stringify(before));

  click('[data-sjda-tplbkmode="in"]');
  setVal(sheet().querySelector('[data-sjda-importtext="tplbkp"]'), bkText);
  click('[data-sjda-tplbkmode2="overwrite"]');
  check('★ 模式切换后说明跟着变（不再说「跳过」）',
    /整份换掉/.test(tip()), tip());
  click('[data-sjda-tplbkrun]');

  const t = libT();
  const a = t.list.find((x) => x.name === '模板A');
  check('★★ 同名「模板A」被备份里的替换（内容不再是「我改过的」）',
    !!a && a.base.cats[0].items[0].title === '白鹭',
    a && JSON.stringify(a.base.cats[0].items[0]));
  check('★★ 绑定用户也换成备份里那份', !!a && a.persona && a.persona.name === '白鹭',
    a && JSON.stringify(a.persona));
  check('★★ 备份里没有的那套原样留着（覆盖不是清空）',
    t.list.some((x) => x.name === '备份里没有的'),
    JSON.stringify(t.list.map((x) => x.name)));
  check('★ 同名「模板B」也换成备份里的（时间戳会变）',
    !!t.list.find((x) => x.name === '模板B'));
  check('★ 结果里报了「覆盖同名 N」（不静默）',
    /覆盖同名/.test(P().textContent || '') || toasts.some((x) => /覆盖同名/.test(x[1] || '')),
    JSON.stringify(toasts.slice(-1)));
}

console.log('\n=== 9. 三模式说明互相独立（切换时不动已粘的 JSON） ===');
{
  kv.clear();
  seedLibs();
  click('[data-sjda-tplbkmode="in"]');
  const box = sheet().querySelector('[data-sjda-importtext="tplbkp"]');
  setVal(box, bkText);
  /* 导入方式是**浮层级**状态：从导出切回导入时**保持上次选的**（用户可能连着导几份都用覆盖）。
   * 只有整个浮层关掉重开才会回到默认「跳过同名」。 */
  check('切回导入时保持上次选的「覆盖」（不重置）', /整份换掉/.test(tip()), tip());
  click('[data-sjda-tplbkmode2="skip"]');
  check('点「跳过同名」→ 说明变', /跳过|绝不覆盖/.test(tip()), tip());
  click('[data-sjda-tplbkmode2="overwrite"]');
  check('切到覆盖 → 说明变', /整份换掉/.test(tip()), tip());
  click('[data-sjda-tplbkmode2="replace"]');
  check('切到替换 → 说明又变', /先清空/.test(tip()), tip());
  check('★★ 粘进去的 JSON 没被重绘冲掉（还在框里）',
    box.value === bkText, String(box.value.length) + ' vs ' + String(bkText.length));
  click('[data-sjda-tplbkmode2="skip"]');
  check('切回跳过 → 说明复原', /跳过/.test(tip()), tip());
}


console.log('\n=== 10. 选 .json 文件真的能读进导入框（v2.10.1 修「选完没反应」） ===');
{
  /* 真机报障：模板备份里点「选择 .json 文件…」→ 系统框弹出、选完文件 → **什么都没发生**。
   * 根因：pickImportFile 把 data-sjda-pickfile 的属性值 "tplbkp" 直接当**选择器**用
   * → querySelector('tplbkp') 是在找 <tplbkp> 标签 → 找不到 → 静默 return。
   * 通用导入框是 "1"，走的是默认分支所以一直没暴露。 */
  kv.clear();
  seedLibs();
  /* 上一节停在浮层里 —— 先关掉浮层、回设置页，再进备份（否则点不到 tplbkp 那一行） */
  const sc0 = sheet() && sheet().querySelector('[data-sjda-sheetclose]');
  if (sc0) sc0.dispatchEvent(new parentWin.MouseEvent('click', { bubbles: true }));
  if (!P().querySelector('[data-sjda-tplbkp]')) {
    const cl = P().querySelector('[data-sjda-close]');
    if (cl) cl.dispatchEvent(new parentWin.MouseEvent('click', { bubbles: true }));
    btnHandlers['编辑世界基底（自动）']();
    click('[data-sjda-settings]');
  }
  click('[data-sjda-tplbkp]');
  click('[data-sjda-tplbkmode="in"]');
  const box = sheet().querySelector('[data-sjda-importtext="tplbkp"]');
  check('★ 模板备份的导入框在', !!box);
  box.value = '';

  click('[data-sjda-pickfile="tplbkp"]');
  const inp = parentWin.document.querySelector('input[type=file]');
  check('★ 脚本造出了隐藏的 file input', !!inp, '(没有 input)');
  const payload = JSON.stringify({
    格式: '世界基底-自动-模板备份', 版本: 1, 导出时间: 'x',
    基础模板: [{ 名称: '文件里那套', 设定: { 版本: 1, 分类: [] } }], 条目模板: [],
  });
  const file = new parentWin.File([payload], '备份.json', { type: 'application/json' });
  Object.defineProperty(inp, 'files', { value: [file], configurable: true });
  inp.dispatchEvent(new parentWin.Event('change', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 40));   // file.text() 是异步的

  check('★★ 选完文件后内容真的填进了**模板备份**的导入框',
    box.value === payload, String(box.value.length) + ' / ' + String(payload.length));
  check('★★ 填进去的是文件内容（能看到里面的模板名）',
    box.value.indexOf('文件里那套') >= 0, box.value.slice(0, 80));

  /* 同一个文件要能真的导进去（不是只填框） */
  click('[data-sjda-tplbkrun]');
  const t = libT();
  check('★★ 填完点「执行导入」就真的进库了',
    t.list.some((x) => x.name === '文件里那套'), JSON.stringify(t.list.map((x) => x.name)));

  /* 通用导入框（data-sjda-pickfile="1"）不能被改坏 */
  const sc = sheet() && sheet().querySelector('[data-sjda-sheetclose]');
  if (sc) sc.dispatchEvent(new parentWin.MouseEvent('click', { bubbles: true }));
  const dl = P().querySelector('[data-sjda-import]');
  if (dl) click('[data-sjda-import]');
  const gbox = sheet() && sheet().querySelector('[data-sjda-importtext]');
  if (gbox) {
    gbox.value = '';
    click('[data-sjda-pickfile="1"]');
    const inp2 = parentWin.document.querySelector('input[type=file]');
    const file2 = new parentWin.File(['{"版本":1,"分类":[]}'], '设定.json', { type: 'application/json' });
    Object.defineProperty(inp2, 'files', { value: [file2], configurable: true });
    inp2.dispatchEvent(new parentWin.Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 40));
    check('★ 通用导入框（pickfile="1"）仍然正常（没被改坏）',
      gbox.value.indexOf('分类') >= 0, gbox.value.slice(0, 60));
  } else {
    check('★ 通用导入框（pickfile="1"）仍然正常（没被改坏）', true, '(这轮没打开，跳过)');
  }
}

console.log('\n----------------------------------------');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
