/* ============================================================
 * 世界基底（自动） · 魔棒入口的「占位冲突」回归测试（v2.6.3）
 * ------------------------------------------------------------
 * 用户 11-17 报：装了别的也走魔棒的插件后，点不进世界基底（自动），只能重启刷新。
 * 两个成因，各钉一条：
 *   ① 点击是挂在**我们那个菜单项节点**上的 —— ST 的菜单是 Vue 管的，
 *      被别的插件一改就重建，节点没了/换新了，监听跟着失效；
 *   ② 用 `replaceScriptButtons` 去隐藏顶栏按钮 —— 它整份替换按钮表，
 *      跟别的插件互相清空（占位冲突的根源）。
 *
 * 跑法： node _test/test-menu.mjs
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

/* 允许用 ST_SRC 指向别的版本 —— 用来证明「这条测试在旧代码上真的会失败」 */
const SRC = fs.readFileSync(process.env.ST_SRC || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'script', '编辑器.src.js'), 'utf8');

let pass = 0, fail = 0;
const check = (n, c, e) => c ? (pass++, console.log('  PASS  ' + n))
                             : (fail++, console.log('  FAIL  ' + n + (e ? ' >> ' + e : '')));

/* 宿主页面里先摆好「魔棒按钮 + 菜单 + 别家插件的菜单项」 */
const parentDom = new JSDOM(`<!doctype html><html><body>
  <div id="extensionsMenuButton" class="interactable">魔棒</div>
  <div id="extensionsMenu">
    <!-- 真机上的样子：yuzuki-Memory 把自己的入口做成一个 .extension_container，
         并插在菜单最前面。它的 pointerdown 会 preventDefault（会吞掉 click），
         所以我们**绝不能**把按钮塞进它里面。 -->
    <div class="extension_container" id="yzm-entry" data-yzm="1">
      <div class="list-group-item" id="other-plugin-item">柚月の记忆</div>
    </div>
  </div>
</body></html>`);
const parentWin = parentDom.window;
const iframeWin = new JSDOM('<!doctype html><html><body></body></html>').window;
Object.defineProperty(iframeWin, 'parent', { value: parentWin, configurable: true });

const meta = {};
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
  eventSource: { on() {}, removeListener() {} },
  setExtensionPrompt() {}, saveMetadata() {},
};
parentWin.toastr = { info() {}, success() {}, warning() {}, error() {} };
parentWin.prompt = () => ''; parentWin.confirm = () => true;

/* 酒馆助手的接口：记录调用。
 * v2.6.7：按钮表里**故意先放一颗我们自己的旧按钮**（v2.6.3 之前注册的，
 * 会跨会话留在 TH 设置里）—— 用来验证"只摘自己那一项、别人的一个不动"。 */
let scriptButtons = [
  { name: '别人的按钮', visible: true },
  { name: '编辑世界基底（自动）', visible: true },
  { name: '又一个别人的按钮', visible: false },
];
const thCalls = { append: [], replace: 0, replaceArg: null, onButton: [] };
const btnHandlers = {};
const sandbox = {
  SillyTavern: { getContext: () => ctx }, console,
  window: iframeWin, document: iframeWin.document, navigator: iframeWin.navigator,
  appendInexistentScriptButtons: (b) => { thCalls.append.push(b); },
  getScriptButtons: () => scriptButtons.slice(),
  replaceScriptButtons: (list) => {
    thCalls.replace++; thCalls.replaceArg = list;
    scriptButtons = (list || []).slice();
  },
  eventOnButton: (n, cb) => { thCalls.onButton.push(n); btnHandlers[n] = cb; },
};
sandbox.globalThis = sandbox;
sandbox.addEventListener = () => {};

new Function('globalThis','window','document','navigator','SillyTavern','console',
             'appendInexistentScriptButtons','replaceScriptButtons','eventOnButton', SRC)(
  sandbox, iframeWin, iframeWin.document, iframeWin.navigator, sandbox.SillyTavern, console,
  sandbox.appendInexistentScriptButtons, sandbox.replaceScriptButtons, sandbox.eventOnButton);

const doc = parentWin.document;
const ITEM = '#sjda-ext-menu-item';
const panel = () => doc.getElementById('sjda-panel');
const click = (el) => el.dispatchEvent(new parentWin.MouseEvent('click', { bubbles: true }));
const tick = () => new Promise((r) => setTimeout(r, 5));
const closePanel = () => {
  const p = panel();
  if (!p) return;
  const b = p.querySelector('[data-sjda-close]') || p.querySelector('[data-sjda-close="1"]');
  if (b) click(b);
};

/* ---------------------------------------------------------------- */
console.log('=== 1. 菜单项挂进去了，且没碰别人的项 ===');
{
  check('★ 我们的菜单项在 #extensionsMenu 里', !!doc.querySelector(ITEM));
  check('★ 别家插件那一项还在（没有被我们清掉）', !!doc.getElementById('other-plugin-item'));
  /* v2.6.7 语义更新：replace 只允许用于"摘掉**我们自己**的残留项"。
   * 判据不是"没调用过"，而是"别人的一个不少"（旧版本是整份覆盖 → 别人全没）。 */
  check('★★ 摘掉了历史遗留的自家按钮（用户要求只留魔棒）',
    !scriptButtons.some((b) => b && b.name === '编辑世界基底（自动）'),
    JSON.stringify(scriptButtons));
  check('★★ 别人的按钮一个不少（这才是不等于"整份替换"的关键）',
    scriptButtons.length === 2
      && scriptButtons.some((b) => b.name === '别人的按钮')
      && scriptButtons.some((b) => b.name === '又一个别人的按钮'),
    JSON.stringify(scriptButtons));
  check('★ 只写了一次（没有反复改写别人的按钮表）', thCalls.replace === 1, String(thCalls.replace));
  check('★ 隐藏态的那一项也原样保留（visible:false 不动）',
    !!thCalls.replaceArg && thCalls.replaceArg.some((b) => b.name === '又一个别人的按钮' && b.visible === false),
    JSON.stringify(thCalls.replaceArg));
  /* v2.6.4：用户明确要求"只要魔棒里的按钮" → 菜单可用时**不注册**脚本按钮 */
  check('★★ 菜单可用时不注册任何脚本按钮（只留魔棒一个入口）',
    thCalls.append.length === 0, JSON.stringify(thCalls.append));

  /* ⚠️ 这是 11-17 那次"点不进"的真正原因（v2.6.5 修）：
   * 原来用 menu.querySelector('.extension_container') 去"复用容器"，
   * 而那个容器正好是 yuzuki-Memory 的入口 —— 我们的按钮成了它的子节点，
   * 它的 pointerdown preventDefault 把 click 吞掉 → 看得见、点不动。 */
  const wrap = doc.getElementById('sjda-ext-menu-wrap');
  check('★★ 按钮在自己的容器里（不寄生在别人的 .extension_container）',
    !!wrap && doc.querySelector(ITEM).parentElement === wrap,
    wrap ? 'wrap 存在' : '没有自家容器');
  check('★★ 自家容器是 #extensionsMenu 的直接子节点（跟别人的入口平级）',
    !!wrap && wrap.parentElement === doc.getElementById('extensionsMenu'));
  check('★ 别人的入口原样留在菜单里、没被搬动',
    (() => {
      const y = doc.getElementById('yzm-entry');
      return !!y && y.parentElement === doc.getElementById('extensionsMenu')
        && !!doc.getElementById('other-plugin-item')
        && y.querySelector('#sjda-ext-menu-item') === null;
    })(),
    doc.getElementById('extensionsMenu').innerHTML.slice(0, 200));
}

console.log('\n=== 2. 菜单被重建（别的插件/ST 清空）→ 点魔棒能补回来 ===');
{
  const menu = doc.getElementById('extensionsMenu');
  menu.innerHTML = '';                       // 模拟 Vue 重建：我们的项一起没了
  /* 魔棒按钮本身也可能被重建 —— 旧实现把监听挂在这个节点上，换一个节点就失效。
   * 这一步是这条测试的关键：只清菜单、不换按钮的话，旧代码也能蒙混过关。 */
  const wb = doc.getElementById('extensionsMenuButton');
  const fresh = wb.cloneNode(true);          // 克隆节点：没有监听
  wb.replaceWith(fresh);
  check('前提：重建后菜单里确实没有我们了', !doc.querySelector(ITEM));

  click(doc.getElementById('extensionsMenuButton'));
  await tick();
  check('★★ 点一下魔棒就补回来了（不用重启）', !!doc.querySelector(ITEM), menu.innerHTML.slice(0, 120));
  check('★ 补回来时也是自建容器，没钻进别人的 .extension_container',
    (() => {
      const w = doc.getElementById('sjda-ext-menu-wrap');
      return !!w && w.parentElement === menu && doc.querySelector(ITEM).parentElement === w;
    })());
  check('★ 补回来的是活的：点它能开面板', (() => {
    const it = doc.querySelector(ITEM);
    if (!it) return false;                   // 回归时别直接抛错，让报告更好读
    click(it);
    const ok = !!panel();
    closePanel();
    return ok;
  })());
}

console.log('\n=== 3. 节点被克隆（监听会丢）→ 点击照样有效 ===');
{
  /* ST 重建时常见形态：节点还在、但事件监听没了（innerHTML 复制/替换）。
   * 我们把容器内容重新赋值一遍 —— 新节点、没有监听。 */
  const holder = doc.getElementById('extensionsMenu').querySelector('.extension_container');
  holder.innerHTML = holder.innerHTML;
  check('前提：节点还在', !!doc.querySelector(ITEM));
  check('★★ 点了能开面板（靠 document 委托，不靠节点上的监听）', (() => {
    click(doc.querySelector(ITEM));
    const ok = !!panel();
    closePanel();
    return ok;
  })());
}

console.log('\n=== 4. 关掉再点还能开（不会因为"已经开过"就失效） ===');
{
  click(doc.querySelector(ITEM));
  check('第一次打开', !!panel());
  closePanel();
  check('关掉了', !panel());
  click(doc.querySelector(ITEM));
  check('★★ 第二次照样能打开', !!panel(), '第二次点没反应 —— 像是"只能重启"那种症状');
  closePanel();
}

console.log('\n=== 5. 只留魔棒：不注册脚本按钮，但留一个手动开关 ===');
{
  check('★★ 全程没有注册脚本按钮', thCalls.append.length === 0, JSON.stringify(thCalls.append));
  check('★ 也没有绑脚本按钮回调（不再有第二个入口）',
    thCalls.onButton.length === 0, JSON.stringify(thCalls.onButton));
  check('★ 宿主 window 上留了排查用的 __sjdaOpen()',
    typeof parentWin.__sjdaOpen === 'function');
  check('★ __sjdaOpen() 真的能开面板', (() => {
    parentWin.__sjdaOpen();
    const ok = !!panel();
    closePanel();
    return ok;
  })());
}

console.log('\n=== 6. 脚本被重新执行（换了 iframe）→ 入口必须重新绑定 ===');
{
  /* 这是"点不进去、只能重启"的真正原因：
   * 旧实现在宿主 document 上留了个「已绑定」标记，脚本重新执行后新实例不肯再绑，
   * 而旧实例的监听随它的 iframe 一起消失了 —— 页面还在，点了却没反应。 */
  const h1 = parentWin.__sjdaEntryHandler;
  check('第一次执行后有绑定的监听', typeof h1 === 'function');

  /* 模拟重新执行：全新的 iframe（旧 iframe 里的监听随之消失） */
  const iw2 = new JSDOM('<!doctype html><html><body></body></html>').window;
  Object.defineProperty(iw2, 'parent', { value: parentWin, configurable: true });
  const calls2 = { append: [], replace: 0, onButton: [] };
  const sb2 = {
    SillyTavern: { getContext: () => ctx }, console,
    window: iw2, document: iw2.document, navigator: iw2.navigator,
    appendInexistentScriptButtons: (b) => calls2.append.push(b),
    /* 列表里已经没有我们了（上一轮摘掉了）→ 这次**一次都不该写**。
     * 这条守着"干净安装永远不碰别人的按钮表"。 */
    getScriptButtons: () => scriptButtons.slice(),
    replaceScriptButtons: () => { calls2.replace++; },
    eventOnButton: (n, cb) => calls2.onButton.push(n),
  };
  sb2.globalThis = sb2; sb2.addEventListener = () => {};
  new Function('globalThis','window','document','navigator','SillyTavern','console',
               'appendInexistentScriptButtons','replaceScriptButtons','eventOnButton', SRC)(
    sb2, iw2, iw2.document, iw2.navigator, sb2.SillyTavern, console,
    sb2.appendInexistentScriptButtons, sb2.replaceScriptButtons, sb2.eventOnButton);

  const h2 = parentWin.__sjdaEntryHandler;
  check('★★ 新实例把旧监听换掉了（不再"已绑定就不管"）',
    typeof h2 === 'function' && h2 !== h1, typeof h2 === 'function' ? '换成了新函数' : '没绑上');
  check('★ 菜单项没有重复挂', parentWin.document.querySelectorAll(ITEM).length === 1,
    String(parentWin.document.querySelectorAll(ITEM).length));
  check('★★ 列表里没有我们的残留时，**一次都不碰**按钮表（干净安装零副作用）',
    calls2.replace === 0, String(calls2.replace));

  closePanel();
  click(parentWin.document.querySelector(ITEM));
  check('★★ 重新执行后点入口仍然能开面板', !!panel(), '点了没反应 —— 就是"只能重启"那个症状');
  closePanel();
}

console.log('\n----------------------------------------');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
