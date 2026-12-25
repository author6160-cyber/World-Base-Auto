/* ============================================================
 * 世界基底（自动） · 面板布局渲染（用于真机前的人工视觉核验）
 * ------------------------------------------------------------
 * 用 jsdom 跑真实脚本，把面板 HTML+CSS 抽出来，再生成若干
 * 「不同视口宽度」的静态截图页，方便用无头 Edge 渲染成 PNG 看效果。
 *
 * 跑法： node _test/render-panel.mjs
 * 产出： _test/_preview/panel-<宽度>.html
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC = fs.readFileSync(path.join(__dirname, '..', 'script', '编辑器.src.js'), 'utf8');
const OUT = path.join(__dirname, '_preview');
fs.mkdirSync(OUT, { recursive: true });

/* 换机可移植：不写死用户名 / 盘符。
 * ⚠️ NODE_PATH 对 ESM import 无效，所以靠"从当前 node 反推 workspace"。 */
let JSDOM = null;
{
  const cands = [];
  if (process.env.ST_JSDOM_URL) cands.push(process.env.ST_JSDOM_URL);
  try {
    const ws = path.resolve(path.dirname(process.execPath), '..', '..', 'workspace', 'node_modules');
    cands.push(pathToFileURL(path.join(ws, 'jsdom', 'lib', 'api.js')).href);
  } catch (e) { /* 忽略 */ }
  cands.push('jsdom');
  for (const u of cands) {
    if (!u) continue;
    try { ({ JSDOM } = await import(u)); break; } catch (e) {}
  }
}
if (!JSDOM) { console.log('SKIP: 未安装 jsdom，布局预览生成跳过。'); process.exit(0); }

const parentDom = new JSDOM('<!doctype html><html><body></body></html>');
const parentWin = parentDom.window;
const iframeDom = new JSDOM('<!doctype html><html><body id="scripthost"></body></html>');
const iframeWin = iframeDom.window;
Object.defineProperty(iframeWin, 'parent', { value: parentWin, configurable: true });

const PANEL_ID = 'sjda-panel';
const meta = {};
const listeners = {}, injections = {}, btnHandlers = {};
const ctx = {
  chatMetadata: meta,
  chatId: 'render-chat', getCurrentChatId: () => 'render-chat',
  chat: [{ is_user: true, mes: '开始' }],
  event_types: { CHAT_CHANGED: 'chat_id_changed', CHAT_LOADED: 'chat_loaded', GENERATION_AFTER_COMMANDS: 'G' },
  extension_prompt_types: { NONE: -1, IN_CHAT: 1 },
  eventSource: { on(e, cb) { (listeners[e] = listeners[e] || []).push(cb); }, removeListener() {} },
  setExtensionPrompt(k, v, p, d) { injections[k] = { value: v, pos: p, depth: d }; },
  saveMetadata() {},
};
parentWin.toastr = { info(){}, success(){}, warning(){}, error(){} };
parentWin.prompt = () => 'X';
parentWin.confirm = () => true;

const sandbox = {
  SillyTavern: { getContext: () => ctx }, console,
  window: iframeWin, document: iframeWin.document, navigator: iframeWin.navigator,
  appendInexistentScriptButtons: () => {},
  eventOnButton: (n, cb) => { btnHandlers[n] = cb; },
};
sandbox.globalThis = sandbox;
sandbox.addEventListener = () => {};

// 造一份有代表性的设定：多分类、长名称、多条目
meta.sjda_base = JSON.stringify({ v: 1, cats: [
  { id: 'c1', name: '世界规则', items: [
    { id: 'a1', title: '没有手机', body: '这个世界从未发明手机，远程靠信鸽与电报。跨城传讯通常要等三到五天。' },
    { id: 'a2', title: '魔法公开存在', body: '魔法是中产以上的日常技能，街头有廉价符纸店。' },
  ]},
  { id: 'c2', name: '地理环境', items: [
    { id: 'b1', title: '雾港', body: '终年不散的浓雾笼罩的海港城市，灯塔以鲸油为燃料。' },
  ]},
  { id: 'c3', name: '势力组织', items: [] },
  { id: 'c4', name: '人物', items: [
    { id: 'd1', title: '主角的妹妹', body: '经营一家街角书店，怕生但嘴硬。' },
    { id: 'd2', title: '灯塔守夜人', body: '寡言的老兵，左腿有旧伤。' },
    { id: 'd3', title: '一个名字特别长的角色用来测试溢出', body: '测试超长标题是否会撑破布局。' },
  ]},
  { id: 'c5', name: '器物', items: [] },
  { id: 'c6', name: '历史', items: [] },
  { id: 'c7', name: '其他', items: [] },
]});

const fn = new Function('globalThis','window','document','navigator','SillyTavern','console',
                        'appendInexistentScriptButtons','eventOnButton', SRC);
fn(sandbox, iframeWin, iframeWin.document, iframeWin.navigator, sandbox.SillyTavern, console,
   sandbox.appendInexistentScriptButtons, sandbox.eventOnButton);

btnHandlers['编辑世界基底（自动）']();
const styleEl = parentWin.document.querySelector(`#${PANEL_ID} style`);
const rootEl  = parentWin.document.querySelector(`#${PANEL_ID} .sjda-mask`);
if (!styleEl || !rootEl) { console.error('没能取到面板；检查脚本是否被渲染'); process.exit(1); }
const css = styleEl.textContent;
const html = rootEl.outerHTML;
// 脚本里所有规则都写成 `#sjda-panel .xxx{...}`，所以渲染页必须保留这层 id 包裹，
// 否则 74 条规则一条都不会命中，截图会得到「没有样式」的假象。
// 根节点上的类也要带上——「打字视图」是靠 #sjda-panel.sjda-typing 生效的。
const rootCls0 = (parentWin.document.getElementById(PANEL_ID) || {}).className || '';
/* 渲染页要复刻真机的**尺寸来源**（v1.12）：面板 fixed 铺满整屏，
 * 高度由脚本读 #sheld 的底边写进 --sjda-h。预览页没有酒馆的 JS，
 * 所以页面里放一段"宿主模拟"（见下）做同一件事 ——
 * 不这么做的话，量到的永远是 jsdom 的 768px，键盘用例全失效。 */
const wrapWith = (inner, cls) =>
  `<div id="sheld"><div id="${PANEL_ID}"${cls ? ' class="' + cls + '"' : ''}>${inner}</div></div>`;
const wrappedHtml = wrapWith(html, rootCls0);

/* 再取两份「当前设定」的页面快照：
 *   detail = 总览页（分类下拉框全展开的样子，含页头按钮）
 *   item   = 单条编辑页（**唯一**含输入框的那一屏）—— 软键盘避让要拿它验
 *
 * ⚠️ 2026-11-04 修：这段原来还在走 v1.7 的交互（`data-sjda-mode` + `data-sjda-newitem`），
 *    而 v1.9 把「阅读/改设定」双模式和那个按钮都删了，面板默认也改成了「设定共建」页 ——
 *    于是三次点击全部落空，detail/item **一直是 10-26 的过期快照**，
 *    shoot-panel 的键盘测试其实在验旧页面。现在按当前交互重走：
 *    切到「当前设定」→ 展开第一个分类 → 点分类旁的「＋」进编辑页。 */
const grab = () => {
  const root2 = parentWin.document.getElementById(PANEL_ID);
  if (!root2) return null;
  const mask = root2.querySelector('.sjda-mask');
  /* v1.12：浮层（设置 / 关系 / 类型库）是 root 的子节点、**不在 mask 里** ——
   * 只抓 mask 会得到"浮层没打开"的过期快照（截图看着像点了没反应）。 */
  const sheet = root2.querySelector('.sjda-sheet');
  if (!mask && !sheet) return null;
  const inner = (mask ? mask.outerHTML : '') + (sheet ? sheet.outerHTML : '');
  return wrapWith(inner, root2.className || '');
};
const clickIn = (sel) => {
  const el = parentWin.document.querySelector(`#${PANEL_ID} ${sel}`);
  if (el) el.dispatchEvent(new parentWin.MouseEvent('click', { bubbles: true }));
  return !!el;
};
let wrappedDetail = null, wrappedItem = null;
if (clickIn('[data-sjda-tab="cur"]') && clickIn('[data-sjda-opencat]')) {
  wrappedDetail = grab();
  console.log('总览页根节点类名 =', JSON.stringify(parentWin.document.getElementById(PANEL_ID).className));
  if (clickIn('[data-sjda-additem]')) {
    wrappedItem = grab();
    console.log('编辑页根节点类名 =', JSON.stringify(parentWin.document.getElementById(PANEL_ID).className));
  } else {
    console.log('⚠ 没找到分类旁的「＋」—— item 页快照会缺失（键盘测试将无页可验）');
  }
} else {
  console.log('⚠ 没能走到「当前设定」页 —— detail/item 快照会缺失');
}

/* v1.12：再取几屏「新页面」的快照 —— 预览页是纯静态的（事件监听不会被序列化），
 * 所以必须在 jsdom 里点到位、再抓 HTML，不能指望在浏览器里点。
 * 顺序有依赖：注入页 → 回当前设定 → 关系浮层（列表/编辑）→ 设置（类型库）。 */
const statePages = {};
{
  const back = () => clickIn('[data-sjda-tab="cur"]');
  if (clickIn('[data-sjda-tab="inj"]')) statePages.inj = grab();
  /* v2.0：反馈页（空态就是首次打开的样子） */
  if (clickIn('[data-sjda-tab="fb"]')) statePages.fb = grab();
  back();
  back();
  /* ⚠️ 前面取 item 快照时进了「单条编辑」页 —— 不先退出来，
   *    「当前设定」页头（含关系按钮）根本不会渲染。 */
  clickIn('[data-sjda-canceledit]');
  /* v1.14：新增入口在条目编辑页（A 固定为当前条目） */
  if (clickIn('[data-sjda-edititem]')) {
    statePages.itemedit = grab();
    if (clickIn('[data-sjda-reladd]')) {
      statePages.reladd = grab();
      if (clickIn('[data-sjda-relpick="type"]')) {
        statePages.reltype = grab();
        if (clickIn('[data-sjda-reltypecat="社会"]')) statePages.reltype2 = grab();
      }
      clickIn('[data-sjda-sheetclose]');
    }
    clickIn('[data-sjda-canceledit]');
  }
  if (clickIn('[data-sjda-rels]')) {
    statePages.rels = grab();
    clickIn('[data-sjda-sheetclose]');
  }
  if (clickIn('[data-sjda-settings]')) {
    statePages.settings = grab();
    if (clickIn('[data-sjda-reltypes]')) statePages.reltypes = grab();
    clickIn('[data-sjda-sheetclose]');
  }
  /* 回到默认页，别让后面的截图继承状态 */
  clickIn('[data-sjda-tab="cur"]');   // v2.0：默认页就是当前设定（build 已隐藏）
  for (const k of Object.keys(statePages)) {
    if (!statePages[k]) { delete statePages[k]; console.log('⚠ 状态页 ' + k + ' 没抓到'); }
  }
  console.log('状态页：' + Object.keys(statePages).join(', '));
}

const WIDTHS = [
  { w: 320, label: '极窄 320' },
  { w: 360, label: '安卓窄屏 360' },
  { w: 390, label: 'iPhone 竖屏 390' },
  { w: 414, label: 'iPhone Plus 414' },
  { w: 430, label: '大屏手机 430' },
  { w: 600, label: '折叠屏展开 600' },
  { w: 640, label: '移动断点边界 640' },
  { w: 641, label: '移动断点外侧 641' },
  { w: 900, label: '桌面 900（对照）' },
];
for (const { w, label } of WIDTHS) {
  const page = `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:#8a8a8a}
/* 酒馆的 #sheld：面板的挂载容器。高度会被脚本改小来模拟"键盘把界面顶上去"。 */
#sheld{position:absolute;top:0;left:0;width:100%;height:100vh;overflow:hidden}
/* 画一条视口右边界参考线，方便肉眼判断内容有没有溢出。 */
.vpline{position:fixed;top:0;bottom:0;right:0;width:1px;background:#e24b4a;z-index:2147483900}
.tag{position:fixed;top:0;left:0;font:12px/1.6 monospace;color:#fff;padding:4px 8px;background:#333;z-index:2147483901}
/* 软键盘模拟层：默认高度 0 不可见，截图脚本会把它撑到键盘高度。
 * 注意这层只是**视觉**占位；真正的键盘让位由 #sheld 高度变化表达（见 shoot-panel）。 */
.kbzone{position:fixed;left:0;right:0;bottom:0;height:0;overflow:hidden;z-index:2147483902;pointer-events:none;
  background:repeating-linear-gradient(45deg,rgba(20,20,20,.55) 0 10px,rgba(20,20,20,.75) 10px 20px);
  border-top:2px dashed #e24b4a;color:#fff;font:12px/1.6 monospace;display:flex;align-items:flex-start;justify-content:center;padding-top:6px}
</style>
<style>${css}</style></head><body>
<div class="tag">${label} · viewport ${w}px</div>
<div class="vpline"></div>
<div class="kbzone" id="kbzone"></div>
${wrappedHtml}
<script>
/* 宿主模拟（不是产品代码）：酒馆会把 #sheld 收起/收窄，产品脚本据此写 --sjda-h。
 * 预览页里没有酒馆的 JS，所以这里照着做一遍，才能量到"键盘弹出时面板跟着矮"。 */
(function () {
  var sheld = document.getElementById('sheld');
  var root = document.getElementById('${PANEL_ID}');
  if (!sheld || !root) return;
  function sync() {
    var b = sheld.getBoundingClientRect().bottom;
    root.style.setProperty('--sjda-h', Math.max(200, Math.round(b)) + 'px');
  }
  sync();
  window.addEventListener('resize', sync);
  if (window.ResizeObserver) { try { new ResizeObserver(sync).observe(sheld); } catch (e) {} }
  setTimeout(sync, 60); setTimeout(sync, 300);
})();
</script>
</body></html>`;
  fs.writeFileSync(path.join(OUT, `panel-${w}.html`), page, 'utf8');
  if (wrappedDetail) {
    fs.writeFileSync(path.join(OUT, `panel-${w}-detail.html`), page.replace(wrappedHtml, wrappedDetail), 'utf8');
  }
  if (wrappedItem) {
    fs.writeFileSync(path.join(OUT, `panel-${w}-item.html`), page.replace(wrappedHtml, wrappedItem), 'utf8');
  }
  for (const [k, v] of Object.entries(statePages)) {
    fs.writeFileSync(path.join(OUT, `panel-${w}-${k}.html`), page.replace(wrappedHtml, v), 'utf8');
  }
  console.log('已生成 _preview/panel-' + w + '.html  (' + label + ')');
}
console.log('CSS 长度 =', css.length, '｜HTML 长度 =', html.length);
