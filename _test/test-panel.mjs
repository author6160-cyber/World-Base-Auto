/* ============================================================
 * 世界基底（自动） · 面板 DOM 回归测试（双 document 环境）
 *
 * 关键：脚本真的跑在 iframe 里，面板要挂到父页面。
 * 必须用「两个独立 document」——单 document 测试测不出跨 document bug
 * （乐享/silly tavern/ST脚本零依赖测试方法论.md 第四节）。
 * 跑法： node _test/test-panel.mjs
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/* 换机可移植：不写死用户名 / 盘符。
 * 优先级：环境变量 → 从「当前 node 可执行文件」反推 managed workspace → 裸包名。
 * ⚠️ NODE_PATH 对 ESM import 无效（只对 CJS require 生效），所以不能靠它兜底；
 *    旧版写死 C:/Users/<某人>/… 的候选其实一次都没成功过，只会静默 SKIP。 */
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
    console.log('SKIP: 未安装 jsdom（' + (lastErr && lastErr.message) + '），面板 DOM 测试跳过。');
    process.exit(0);
  }
}

const SRC = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'script', '编辑器.src.js'), 'utf8');

let pass = 0, fail = 0;
const check = (n, c, e) => c ? (pass++, console.log('  PASS  ' + n))
                             : (fail++, console.log('  FAIL  ' + n + (e ? ' >> ' + e : '')));

/* 取出某个媒体查询块的内容（按花括号配对，不依赖"规则在多少字符以内"这种脆弱假设）。 */
function mq(css, query) {
  const flat = String(css).replace(/\s+/g, ' ');
  const i = flat.indexOf(query);
  if (i < 0) return null;
  const j = flat.indexOf('{', i);
  if (j < 0) return null;
  let d = 0;
  for (let k = j; k < flat.length; k++) {
    if (flat[k] === '{') d++;
    else if (flat[k] === '}') { d--; if (d === 0) return flat.slice(j + 1, k); }
  }
  return null;
}

/* ---------- 双 document 环境 ---------- */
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
    GENERATION_AFTER_COMMANDS: 'G', MESSAGE_SENT: 'message_sent',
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
// 宿主 prompt / confirm：jsdom 默认未实现，手动打桩
const promptLog = [];
parentWin.prompt = (msg, def) => { promptLog.push(msg); return promptLog._next; };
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
/* v1.9.0：面板改为**默认打开在「设定共建」页**（副 API 是唯一通道，开面板就该看见那个按钮）。
 * 下面绝大多数用例关心的是「当前设定」页（分类 / 条目 / 工具行），所以统一走这个辅助：
 * 打开面板 → 点一下「当前设定」tab。要测共建页的用例直接调 btnHandlers 即可。 */
function openCur() {
  btnHandlers['编辑世界基底（自动）']();
  const tab = P() && P().querySelector('[data-sjda-tab="cur"]');
  if (tab) click(tab);
}
/* 反向：打开面板并留在「设定共建」页（待审区 / 自检 / 副 API 都在那一页）。 */
function openBuild() { btnHandlers['编辑世界基底（自动）'](); }
/* 等一拍再断言：副 API 是 async 的，点完立刻查 DOM 会看到 busy 态 */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const runClick = async (el) => { click(el); await sleep(30); };
const setVal = (el, v) => {
  el.value = v;
  el.dispatchEvent(new parentWin.Event('input', { bubbles: true }));
};

console.log('\n=== 1. 跨 document 挂载 ===');
check('按钮回调已注册', typeof btnHandlers['编辑世界基底（自动）'] === 'function');
let threw = null;
try { btnHandlers['编辑世界基底（自动）'](); } catch (e) { threw = e; }
check('点击按钮不抛异常', threw === null, threw && threw.message);
check('面板挂在【父页面】', !!P());
check('脚本 iframe 内无残留', !iframeWin.document.getElementById('sjda-panel'));

console.log('\n=== 2. 首次加载自动预置默认分类（seedIfEmpty）===');
check('★★ v2.0：打开就在「当前设定」页（设定共建已隐藏，停在它就是白屏）',
      (P().querySelector('[data-sjda-tab="cur"]') || {}).className.indexOf('sjda-tabon') >= 0,
      (P().querySelector('[data-sjda-tab="cur"]') || {}).className);
check('★★ 导航里没有「设定共建」（AI 完善隐藏）', !P().querySelector('[data-sjda-tab="build"]'));
check('★★ 导航里有「反馈」页', !!P().querySelector('[data-sjda-tab="fb"]'));
check('预置了 7 个默认分类卡', P().querySelectorAll('.sjda-card').length === 7, String(P().querySelectorAll('.sjda-card').length));
check('预置分类不含条目（计数为 0 条）', P().querySelector('.sjda-secttitle').textContent.includes('0 条设定'),
      (P().querySelector('.sjda-secttitle') || {}).textContent);
check('已落盘', (meta.sjda_base || '').includes('世界规则'));

console.log('\n=== 2b. 预置只发生一次（写过就不再重建）===');
// 清空所有分类后重开面板 → 不应再次预置
meta.sjda_base = JSON.stringify({ v: 1, cats: [] });
openCur();
check('已写过设定 → 不再预置（空状态）', P().querySelector('.sjda-empty') !== null);
check('空状态引导文案正确', P().querySelector('.sjda-empty').textContent.includes('还没有任何分类'));
click(P().querySelector('[data-sjda-close]'));

console.log('\n=== 3. 新建分类（走宿主 prompt）===');
meta.sjda_base = JSON.stringify({ v: 1, cats: [] });   // 置空，进入干净起点
toastLog.length = 0;
openCur();
promptLog.length = 0; promptLog._next = '世界规则';
click(P().querySelector('[data-sjda-newcat]'));
check('宿主 prompt 被调用', promptLog.length === 1 && promptLog[0].includes('新建分类'), JSON.stringify(promptLog));
check('出现 1 张分类卡', P().querySelectorAll('.sjda-card').length === 1);
check('分类名渲染正确', P().querySelector('.sjda-cardname').textContent === '世界规则');
check('落盘到 chatMetadata', (meta.sjda_base || '').includes('世界规则'), meta.sjda_base);

console.log('\n=== 4. 同名分类被拒绝 ===');
promptLog._next = '世界规则';
click(P().querySelector('[data-sjda-newcat]'));
check('仍只有 1 张卡', P().querySelectorAll('.sjda-card').length === 1);
check('给出警告提示', toastLog.some(t => t[0] === 'warning'), JSON.stringify(toastLog.slice(-2)));

console.log('\n=== 5. 分类 = 下拉框：点了就地展开，不再换页（v1.9.0）===');
click(P().querySelector('[data-sjda-opencat]'));
check('★ 点分类就地展开（根卡带 sjda-catrow-open）', !!P().querySelector('.sjda-catrow-open'));
check('★★ 展开的内容在**同一页**里（旧的「分类页」已删，没有 .sjda-detailhead）',
      P().querySelector('.sjda-detailhead') === null, '仍存在 .sjda-detailhead');
check('★ 展开后能看到条目区（空分类也有指路文案）',
      !!(P().querySelector('.sjda-catrow-open .sjda-items') || P().querySelector('.sjda-catrow-open .sjda-empty')));
check('★★ 只看不写：内容区没有任何"打字"控件（勾选框不算）',
  P().querySelectorAll('.sjda-body-wrap input:not([type=checkbox]), .sjda-body-wrap textarea').length === 0,
  String(P().querySelectorAll('.sjda-body-wrap input:not([type=checkbox]), .sjda-body-wrap textarea').length));
check('★★ 展开/收起不切任何"打字/半屏"类（键盘让位交给容器，不靠改高度）',
  !/(^|\s)sjda-typing(\s|$)/.test(P().className), P().className);
check('★ 再点一次收起', (click(P().querySelector('[data-sjda-opencat]')), !P().querySelector('.sjda-catrow-open')));
check('★ 收起后预览行回来（前三条标题）', !!P().querySelector('.sjda-catprev'));
/* 「全部展开 / 全部收起」：分类多时想通读一遍 */
click(P().querySelector('[data-sjda-toggleall]'));
check('★★ 全部展开（一次看完全部条目）',
      P().querySelectorAll('.sjda-catrow-open').length === P().querySelectorAll('.sjda-card').length,
      P().querySelectorAll('.sjda-catrow-open').length + '/' + P().querySelectorAll('.sjda-card').length);
click(P().querySelector('[data-sjda-toggleall]'));
check('★★ 全部收起', P().querySelectorAll('.sjda-catrow-open').length === 0);

console.log('\n=== 6. 新建一条：分类旁的「＋」 ===');
check('★ 每个分类旁都有「＋」',
      P().querySelectorAll('[data-sjda-additem]').length === P().querySelectorAll('.sjda-card').length,
      P().querySelectorAll('[data-sjda-additem]').length + ' vs ' + P().querySelectorAll('.sjda-card').length);
click(P().querySelector('[data-sjda-opencat]'));       // 先展开这个分类（新建完要回到它）
click(P().querySelector('[data-sjda-additem]'));
const ti = P().querySelector('[data-sjda-f-title]');
const ta = P().querySelector('[data-sjda-f-body]');
check('编辑页有表单', !!ti && !!ta);
const clsBeforeEdit = P().className;
check('★★ 进编辑页不改任何尺寸类（面板高矮由酒馆容器决定）',
  P().className === clsBeforeEdit, P().className);
{
  // 聚焦正文框：v1.7.5 起**不做任何布局变化**（上一版在这里切 55vh，真机闪退）
  ta.focus();
  check('★★ 聚焦输入框也不改类（零布局突变 → 不会再闪退）',
    P().className === clsBeforeEdit, P().className);
  ta.blur();
}
setVal(ti, '魔法');
setVal(ta, '这个世界人人可学');
click(P().querySelector('[data-sjda-saveitem]'));
check('★ 保存后回列表，不留在空表单里', !P().querySelector('[data-sjda-f-body]'));
check('★★ 回到原来的分类且仍然展开着（不用重新点开）',
      !!P().querySelector('.sjda-catrow-open .sjda-item'),
      'open=' + P().querySelectorAll('.sjda-catrow-open').length);
check('列表里有这一条', P().querySelector('.sjda-catrow-open').textContent.includes('魔法'));
check('有添加成功提示', toastLog.some(t => t[1].includes('已添加设定')), JSON.stringify(toastLog.slice(-1)));
check('已注入（含新条目）', injections['sjda_base'].value.includes('魔法：这个世界人人可学'));

console.log('\n=== 7. 条目卡：内容 / 字数 / 操作收起（v1.9.0 直接铺在分类下拉框里）===');
check('卡片渲染出来', P().querySelectorAll('.sjda-item').length === 1);
check('标题正确', P().querySelector('.sjda-itemtitle').textContent === '魔法');
check('内容正确', P().querySelector('.sjda-itembody').textContent === '这个世界人人可学');
check('元信息带字数', /\d+ 字/.test(P().querySelector('.sjda-itemmeta').textContent),
  P().querySelector('.sjda-itemmeta').textContent);
check('★★ 收起态：操作区默认不显示（CSS 规则存在）',
  /\.sjda-itemacts\{display:none/.test(P().querySelector('style').textContent),
  '缺少 .sjda-itemacts{display:none}');
check('★ 但按钮仍在 DOM 里（只是不占高度）', !!P().querySelector('[data-sjda-delitem]'));

console.log('\n=== 8. 再加一条 + 数量徽标（v1.9.0：仍然走分类旁的「＋」）===');
{
  click(P().querySelector('[data-sjda-additem]'));
  setVal(P().querySelector('[data-sjda-f-title]'), '铁桥');
  setVal(P().querySelector('[data-sjda-f-body]'), '横跨裂谷的唯一通路');
  click(P().querySelector('[data-sjda-saveitem]'));
  check('分类里共 2 张条目卡', P().querySelectorAll('.sjda-catrow-open .sjda-item').length === 2,
    String(P().querySelectorAll('.sjda-catrow-open .sjda-item').length));
  check('分类徽标显示 2', P().querySelector('.sjda-catrow-open .sjda-badge').textContent === '2',
    (P().querySelector('.sjda-catrow-open .sjda-badge') || {}).textContent);
}

console.log('\n=== 9. 从阅读模式点「改」→ 编辑页 → 保存回原位 ===');
click(P().querySelectorAll('[data-sjda-edititem]')[0]);
check('编辑页标题是条目名（不是笼统的"修改条目"）', P().querySelector('.sjda-detailname').textContent === '魔法',
  P().querySelector('.sjda-detailname').textContent);
check('标题已回填', P().querySelector('[data-sjda-f-title]').value === '魔法');
check('内容已回填', P().querySelector('[data-sjda-f-body]').value === '这个世界人人可学');
setVal(P().querySelector('[data-sjda-f-body]'), '这个世界人人可学（已修正）');
click(P().querySelector('[data-sjda-saveitem]'));
check('★ 从阅读点进来的，保存后回阅读（不是把人扔进另一个模式）',
  !!P().querySelector('.sjda-items') && !P().querySelector('[data-sjda-f-body]'),
  P().querySelector('.sjda-detailhead') ? P().querySelector('.sjda-detailhead').textContent : '(无头)');
check('修改已生效', P().querySelector('.sjda-itembody').textContent === '这个世界人人可学（已修正）');
check('条目数仍为 2（不是新增）', P().querySelectorAll('.sjda-item').length === 2);

console.log('\n=== 10. 取消编辑（一个字都不该落盘）===');
click(P().querySelectorAll('[data-sjda-edititem]')[0]);
setVal(P().querySelector('[data-sjda-f-body]'), '改到一半反悔了');
click(P().querySelector('[data-sjda-canceledit]'));
check('回到原屏（阅读）', !!P().querySelector('.sjda-items'));
check('没有表单残留', !P().querySelector('[data-sjda-f-title]'));
check('取消的内容没有写进去', !injections['sjda_base'].value.includes('改到一半反悔了'));

console.log('\n=== 11. 删除条目（从编辑页删）===');
click(P().querySelectorAll('[data-sjda-edititem]')[1]);
click(P().querySelector('[data-sjda-delitem]'));
check('删完回到阅读', !!P().querySelector('.sjda-items') && !P().querySelector('[data-sjda-f-body]'));
check('剩 1 张卡', P().querySelectorAll('.sjda-item').length === 1, String(P().querySelectorAll('.sjda-item').length));
check('删的是第 2 条（铁桥）', P().querySelector('.sjda-itemtitle').textContent === '魔法');
check('注入已同步', !injections['sjda_base'].value.includes('铁桥'));

console.log('\n=== 12. 分类下拉框：默认收起，预览写在行里 ===');
/* 删完条目后已经回到总览，且那个分类仍展开着 → 先收起，验"收起态" */
if (P().querySelector('.sjda-catrow-open')) click(P().querySelector('[data-sjda-opencat]'));
check('收起态：body 不渲染内容（按需渲染，省 DOM）',
  P().querySelector('.sjda-cardbody').style.display === 'none',
  P().querySelector('.sjda-cardbody').style.display);
check('★★ 收起态的条目卡**不在 DOM 里**（400 条上限下这条很关键）',
  P().querySelectorAll('.sjda-item').length === 0,
  String(P().querySelectorAll('.sjda-item').length));
check('收起态也有预览（前三条标题写在行里，不用展开就能认）',
  /魔法/.test(P().querySelector('.sjda-catprev').textContent),
  (P().querySelector('.sjda-catprev') || {}).textContent);
click(P().querySelector('[data-sjda-opencat]'));
check('展开后能看到条目卡', P().querySelectorAll('.sjda-item').length === 1,
  String(P().querySelectorAll('.sjda-item').length));
check('展开后有排序 / 删分类（低频操作不占常驻高度）',
  !!P().querySelector('.sjda-cardbody [data-sjda-catup]') &&
  !!P().querySelector('.sjda-cardbody [data-sjda-delcat]'));

console.log('\n=== 12. 删分类 ===');
click(P().querySelector('[data-sjda-delcat]'));
check('分类已删除，回到空状态', P().querySelector('.sjda-empty') !== null);
check('元数据里分类已空', JSON.parse(meta.sjda_base).cats.length === 0);

console.log('\n=== 12b. 删空全部分类后，切聊天/重载时默认骨架被补回（只补不覆盖）===');
meta.sjda_base = JSON.stringify({ v: 1, cats: [] });   // 用户把分类全删了
listeners['chat_loaded'].forEach(f => f());            // 重载/切聊天 → seedIfEmpty 补齐
check('默认分类被补回（7 个骨架）', JSON.parse(meta.sjda_base).cats.length === 7, meta.sjda_base);
check('补回的都是空分类', JSON.parse(meta.sjda_base).cats.every(c => c.items.length === 0));
openCur();
check('面板显示 7 个骨架分类', P().querySelectorAll('.sjda-card').length === 7, String(P().querySelectorAll('.sjda-card').length));
click(P().querySelector('[data-sjda-close]'));

console.log('\n=== 13. XSS 转义（关键安全断言）===');
meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'x1', name: '<img src=x onerror=alert(1)>', items: [
  { id: 'y1', title: '<script>bad()</script>', body: '"><svg onload=alert(2)>' },
]}]});
openCur();
const px = P();
check('恶意的 <img> 未被解析成元素', px.querySelectorAll('img').length === 0);
check('恶意的 <script> 未被解析成元素', px.querySelectorAll('script').length === 0);
check('恶意的 <svg> 未被解析成元素', px.querySelectorAll('svg').length === 0);
check('原文在 textContent 里可见', px.textContent.includes('<img src=x onerror=alert(1)>'));
check('原文在 textContent 里可见（script）', px.textContent.includes('<script>bad()</script>'));

console.log('\n=== 14. 点面板内部不误关（回归：裸 closest 老 bug）===');
const p4 = P();
click(p4.querySelector('.sjda-title'));
check('点标题不会关闭面板', !!P());
click(p4.querySelector('.sjda-toolrow'));
check('点工具行不会关闭面板', !!P());

console.log('\n=== 15. 点遮罩空白处关闭 ===');
click(P().querySelector('.sjda-mask'));
check('遮罩点击可关闭', !P());

console.log('\n=== 16. 关闭按钮 ===');
openCur();
click(P().querySelector('[data-sjda-close]'));
check('关闭按钮生效', !P());

console.log('\n=== 17. 注入原文（v1.12：独立的「当前注入」页，不折叠）===');
meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'p1', name: '规则', items: [{ id: 'p2', title: 'T', body: 'B' }] }] });
btnHandlers['编辑世界基底（自动）']();
check('★ 导航里有「当前注入」页', !!P().querySelector('[data-sjda-tab="inj"]'));
click(P().querySelector('[data-sjda-tab="inj"]'));
check('存在注入原文 <pre>', P().querySelector('.sjda-injtext') !== null);
check('预览含 <world_auto> 标签', P().querySelector('.sjda-injtext').textContent.includes('<world_auto>'));
check('预览含条目内容', P().querySelector('.sjda-injtext').textContent.includes('- T：B'));
check('★ 三个框都在（注入原文 / 体量分布 / 命中记录）',
      P().querySelectorAll('.sjda-injblock').length === 3,
      String(P().querySelectorAll('.sjda-injblock').length));
check('★★ 没有折叠块（用户要求"不用收起和下拉"）',
      P().querySelectorAll('.sjda-body-wrap details').length === 0);
click(P().querySelector('[data-sjda-close]'));

console.log('\n=== 17b. 空设定时页面给出明确说明（不是空白）===');
meta.sjda_base = '';
btnHandlers['编辑世界基底（自动）']();
click(P().querySelector('[data-sjda-tab="inj"]'));
check('空设定时给出明确说明文案',
      P().querySelector('.sjda-body-wrap').textContent.includes('没有启用的设定'),
      P().querySelector('.sjda-body-wrap').textContent.slice(0, 200));
check('副 API 已彻底下线（注入页不再有它的块）',
      P().querySelector('.sjda-body-wrap').textContent.indexOf('副 API') < 0,
      P().querySelector('.sjda-body-wrap').textContent.slice(0, 260));
click(P().querySelector('[data-sjda-close]'));

console.log('\n=== 17f. 设定方向页（v3.0.0：剧情页与作弊页已删）===');
{
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [{ id: 'p1', title: '阿七', body: '跑腿的' }] }] });
  meta.sjda_setgoals = '';
  openCur();
  check('★ 导航只剩四页（没有剧情 / 作弊 / 系统页）',
    !!P().querySelector('[data-sjda-tab="dirs"]')
    && !P().querySelector('[data-sjda-tab="plot"]')
    && !P().querySelector('[data-sjda-tab="cheat"]')
    && !P().querySelector('[data-sjda-tab="sys"]'));

  /* ---------- 设定方向页：目标 + 分类 + 条数（2026-12-04 改语义） ---------- */
  click(P().querySelector('[data-sjda-tab="dirs"]'));
  check('★ 设定方向页有自己的「＋ 新增设定方向」', !!P().querySelector('[data-sjda-plotnew="dirs"]'));
  {
    const t = P().querySelector('.sjda-body-wrap').textContent;
    check('★★ 页面说明写清「预先建好 / 不要求正文使用」',
      /预先建好/.test(t) && /不要求正文使用/.test(t), t.slice(0, 300));
  }
  click(P().querySelector('[data-sjda-plotnew="dirs"]'));
  /* v3.2.1：新建设定方向默认选中「自动判断」，本节测试建设类需先显式切换 */
  check('★★ 新建设定方向默认选中「自动判断」',
    P().querySelector('[data-sjda-goalkind="auto"]').checked
    && !P().querySelector('[data-sjda-goalkind="auto"]').disabled);
  {
    const kB = P().querySelector('[data-sjda-goalkind="build"]');
    kB.checked = true;
    kB.dispatchEvent(new parentWin.Event('change', { bubbles: true }));
  }
  check('★★ 表单：目标 + 分类 + 条数 + 启用（时效 / 阶段 / 长设定开关都已撤掉）',
    P().querySelector('[data-sjda-plottext]').tagName === 'TEXTAREA'
    && !!P().querySelector('[data-sjda-goalcat]')
    && !!P().querySelector('[data-sjda-goalneed]')
    && !!P().querySelector('[data-sjda-ploton]')
    && !P().querySelector('[data-sjda-dirrounds]')
    && !P().querySelector('[data-sjda-dirsteps]')
    && !P().querySelector('[data-sjda-dirgrow]'));
  setVal(P().querySelector('[data-sjda-plottext]'), '城南医院需要外科医生，要求女性');
  setVal(P().querySelector('[data-sjda-goalcat]'), '人物');
  setVal(P().querySelector('[data-sjda-goalneed]'), '2');
  click(P().querySelector('[data-sjda-plotsave]'));
  const dm = JSON.parse(meta.sjda_setgoals);
  check('★★ 目标存本聊天（v4 / cat / need / base / on / done=false）',
    dm.v === 4 && dm.list.length === 1 && dm.list[0].cat === '人物'
    && dm.list[0].need === 2 && dm.list[0].base === 1 && dm.list[0].on === true && dm.list[0].done === false,
    JSON.stringify(dm.list[0]));

  /* ---------- 注入：v2.1.0 起走 BEFORE_PROMPT 单槽 sjda_before ---------- */
  (listeners['G'] || []).forEach((cb) => cb());
  const binj = injections['sjda_before'];
  check('★★ 设定方向在单槽 sjda_before（BEFORE_PROMPT 2 / depth 0），以 <setting_goal> 开头',
    !!binj && binj.pos === 2 && binj.depth === 0 && String(binj.value).indexOf('<setting_goal>') === 0,
    JSON.stringify(binj && { pos: binj.pos, depth: binj.depth, head: String(binj.value).slice(0, 24) }));
  check('★★ 旧槽位 sjda_dir / sjda_goal / sjda_plot 不再写入内容（三槽合一 + 旧 key 首跑写空串自清）',
    !injections['sjda_dir']
    && (!injections['sjda_goal'] || injections['sjda_goal'].value === '')
    && (!injections['sjda_plot'] || injections['sjda_plot'].value === ''), '');
  check('★★★ 明确写「不必为了它们让谁特意出场」—— 前瞻设定不要求在正文使用',
    /不必为了它们让谁特意出场/.test(binj.value) && /真的建出来/.test(binj.value),
    binj.value.slice(0, 340));
  check('★★ 写法是「补 1~3 条 / 已有的用 ~ / 没有的用 +」',
    /补 1~3 条/.test(binj.value) && /已有的用 ~/.test(binj.value) && /没有的用 \+/.test(binj.value));
  check('★★ 不再是剧情指令（没有剩余轮数 / 不许提前达成 / 照办）',
    !/还剩/.test(binj.value) && !/提前达成/.test(binj.value) && !/照办/.test(binj.value),
    binj.value.slice(0, 300));
  check('★★ 带分类与新增进度（要新增 2 条 · 已新增 0 条 · 还差 2 条；原有条目不算进度）',
    /分类「人物」/.test(binj.value) && /要新增 2 条/.test(binj.value)
    && /已新增 0 条/.test(binj.value) && /还差 2 条/.test(binj.value)
    && /原有条目不算进度/.test(binj.value),
    binj.value.slice(-280));
  check('★★ 注入里不再用 `[分类]` 前缀（模型会照抄进 + 行）',
    !/\[人物\]/.test(binj.value));
  {
    const b = JSON.parse(meta.sjda_base);
    b.cats[0].items.push({ id: 'p2', title: '阿八', body: '另一个跑腿的' });
    meta.sjda_base = JSON.stringify(b);
    (listeners['G'] || []).forEach((cb) => cb());
    check('★★ 只新增 1 条（未够 2 条）→ 进度 1/2、还差 1 条，方向仍在跟踪',
      /<setting_goal>/.test(injections['sjda_before'].value)
      && /已新增 1 条/.test(injections['sjda_before'].value)
      && /还差 1 条/.test(injections['sjda_before'].value),
      injections['sjda_before'].value.slice(-240));
    b.cats[0].items.push({ id: 'p3', title: '阿九', body: '第三个跑腿的' });
    meta.sjda_base = JSON.stringify(b);
    (listeners['G'] || []).forEach((cb) => cb());
    check('★★★ 新增够数（2/2）→ 自动标记已达成：不再注入 <setting_goal>（不用手动勾）',
      !/<setting_goal>/.test(injections['sjda_before'].value),
      injections['sjda_before'].value.slice(-200));
    click(P().querySelector('[data-sjda-tab="cur"]'));
    click(P().querySelector('[data-sjda-tab="dirs"]'));
    check('★★ 列表自动显示「已达成」（由条数够自动判定）',
      /已达成/.test(P().querySelector('.sjda-body-wrap').textContent),
      P().querySelector('.sjda-body-wrap').textContent.slice(0, 260));
    /* 删掉新增的条目 → 条数掉回基线 → 自动恢复跟踪（衍生判定，不写死 done） */
    b.cats[0].items.pop(); b.cats[0].items.pop();
    meta.sjda_base = JSON.stringify(b);
    (listeners['G'] || []).forEach((cb) => cb());
    check('★★ 新条目被删回不够数 → 自动恢复跟踪（不是永久写死已达成）',
      /<setting_goal>/.test(injections['sjda_before'].value)
      && /要新增 2 条/.test(injections['sjda_before'].value),
      injections['sjda_before'].value.slice(-200));
  }

  /* ---- 行内按钮：改 / 返回 / 启停 ---- */
  click(P().querySelector('[data-sjda-tab="dirs"]'));
  const dkey = 'dirs:' + JSON.parse(meta.sjda_setgoals).list[0].id;
  click(P().querySelector('[data-sjda-plotedit="' + dkey + '"]'));
  check('★ 点「改」进编辑态（标题是「改设定方向」，不是「新增」）',
    /改设定方向|改/.test(P().querySelector('.sjda-detailname').textContent),
    P().querySelector('.sjda-detailname').textContent);
  check('★ 表单回填了原来的文本', P().querySelector('[data-sjda-plottext]').value === '城南医院需要外科医生，要求女性',
    P().querySelector('[data-sjda-plottext]').value);
  click(P().querySelector('[data-sjda-plotback]'));
  check('★ 「‹ 返回」回到列表', !!P().querySelector('[data-sjda-plotnew="dirs"]'));

  check('★★ 每一行都有 开/关 按钮', !!P().querySelector('[data-sjda-plottoggle^="dirs:"]'));
  click(P().querySelector('[data-sjda-plottoggle^="dirs:"]'));
  (listeners['G'] || []).forEach((cb) => cb());
  check('★★ 关掉方向 → 注入不再有 <setting_goal>', !/<setting_goal>/.test(injections['sjda_before'].value),
    JSON.stringify(injections['sjda_before'].value));
  const dmOff = JSON.parse(meta.sjda_setgoals);
  check('★ 关掉只是 on=false，内容还留着',
    dmOff.list.length === 1 && dmOff.list[0].on === false && dmOff.list[0].text === '城南医院需要外科医生，要求女性',
    JSON.stringify(dmOff.list[0]));
  check('★ 关掉的那行压暗但仍在列表里',
    !!P().querySelector('.sjda-dirdead [data-sjda-plottoggle^="dirs:"]'), '');
  click(P().querySelector('[data-sjda-plottoggle^="dirs:"]'));
  (listeners['G'] || []).forEach((cb) => cb());
  check('★★ 开回来 → 又注入了', /<setting_goal>/.test(injections['sjda_before'].value));

  /* ---- 勾「已达成」→ 停止注入（脚本没有语义判断力，由作者核对） ---- */
  click(P().querySelector('[data-sjda-plotedit^="dirs:"]'));
  check('★ 编辑态有「已达成」勾选', !!P().querySelector('[data-sjda-goaldone]'));
  P().querySelector('[data-sjda-goaldone]').checked = true;
  click(P().querySelector('[data-sjda-plotsave]'));
  (listeners['G'] || []).forEach((cb) => cb());
  check('★★ 勾了已达成 → 设定方向段不再注入，但条目留着',
    !/<setting_goal>/.test(injections['sjda_before'].value)
    && JSON.parse(meta.sjda_setgoals).list.length === 1,
    JSON.stringify(injections['sjda_before'].value));
  click(P().querySelector('[data-sjda-tab="dirs"]'));
  check('★ 列表里能看见「已达成」（机制不能是隐形的）',
    /已达成/.test(P().querySelector('.sjda-body-wrap').textContent));

  /* 取消达成 → 重新跟踪 */
  click(P().querySelector('[data-sjda-plotedit^="dirs:"]'));
  P().querySelector('[data-sjda-goaldone]').checked = false;
  click(P().querySelector('[data-sjda-plotsave]'));
  (listeners['G'] || []).forEach((cb) => cb());
  check('★★ 取消达成 → 恢复注入', injections['sjda_before'].value.indexOf('<setting_goal>') >= 0);

  /* 预览页：world_auto + setting_goal，不再有 <plot> */
  click(P().querySelector('[data-sjda-tab="inj"]'));
  const injTxt2 = P().querySelector('.sjda-injtext').textContent;
  check('★ 注入预览里有 world_auto 与 setting_goal（不再有 <plot>）',
    injTxt2.indexOf('<world_auto>') >= 0 && injTxt2.indexOf('<setting_goal>') >= 0
    && injTxt2.indexOf('<plot>') < 0 && injTxt2.indexOf('BEFORE_PROMPT') >= 0,
    injTxt2.slice(-200));

  /* 全清：方向空 → 不注入 */
  click(P().querySelector('[data-sjda-tab="dirs"]'));
  let guard = 0;
  while (P() && P().querySelector('[data-sjda-plotdel]') && guard++ < 8) {
    click(P().querySelector('[data-sjda-plotdel]'));
  }
  (listeners['G'] || []).forEach((cb) => cb());
  check('★★ 设定方向全清 → 单槽完全不注入',
    injections['sjda_before'].value === '', JSON.stringify(injections['sjda_before'].value));
  if (P()) click(P().querySelector('[data-sjda-close]'));
}

console.log('\n=== 17f1. 设定方向·自动判断 + 相关条目全文注入（v3.2.0） ===');
{
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [
    { id: 'p1', title: '老陈', body: '看夜的，嘴碎，左腿有旧伤。' + '乙'.repeat(70) + '【尾标】' },
  ] }] });
  delete meta.sjda_setgoals;
  ctx.chat = [{ is_user: true, mes: '开始' }];
  openCur();
  click(P().querySelector('[data-sjda-tab="dirs"]'));
  click(P().querySelector('[data-sjda-plotnew="dirs"]'));
  check('★★ 表单有三类单选：自动判断（默认）/ 建设 / 修改',
    !!P().querySelector('[data-sjda-goalkind="auto"]') && !!P().querySelector('[data-sjda-goalkind="build"]')
    && !!P().querySelector('[data-sjda-goalkind="modify"]')
    && P().querySelector('[data-sjda-goalkind="auto"]').checked);
  check('★★ 默认自动判断：目标条目块显示（可选）、要新增几条块隐藏',
    P().querySelector('[data-sjda-onlymodify]').style.display !== 'none'
    && P().querySelector('[data-sjda-onlybuild]').style.display === 'none');
  setVal(P().querySelector('[data-sjda-plottext]'), '街坊间流传老陈其实有个隐藏身份');
  setVal(P().querySelector('[data-sjda-goalcat]'), '人物');
  click(P().querySelector('[data-sjda-plotsave]'));
  const da = JSON.parse(meta.sjda_setgoals || '{}');
  check('★★ 自动判断落盘：kind=auto / need=0 / base=0 / target 空',
    da.list && da.list.length === 1 && da.list[0].kind === 'auto' && da.list[0].need === 0
    && da.list[0].base === 0 && (da.list[0].target == null || da.list[0].target === ''),
    JSON.stringify(da.list && da.list[0]));
  (listeners['G'] || []).forEach((cb) => cb());
  const bAuto = injections['sjda_before'].value;
  check('★★★ 自动判断注入：交代 AI 自己看现有条目决定 ~ 改写或 + 新建 + 必须写 ! 行',
    /自动判断「人物」：街坊间流传老陈其实有个隐藏身份/.test(bAuto)
    && /有能直接满足它的就用 ~ 改写它，没有就用 \+ 新建/.test(bAuto)
    && /! 设定方向｜街坊间流传老陈其实有个隐藏身份｜达成/.test(bAuto), bAuto.slice(-420));
  check('★★★ 注入相关现有条目全文（完整正文不截断，含尾部标记）',
    /相关现有条目全文/.test(bAuto) && bAuto.indexOf('【尾标】') >= 0 && bAuto.indexOf('乙'.repeat(70)) >= 0, bAuto.slice(-360));
  click(P().querySelector('[data-sjda-tab="cur"]'));
  click(P().querySelector('[data-sjda-tab="dirs"]'));
  check('★★ 列表显示「待判断」+ 自动前缀', /待判断/.test(P().querySelector('.sjda-body-wrap').textContent)
    && /自动：街坊间流传老陈/.test(P().querySelector('.sjda-body-wrap').textContent));
  click(P().querySelector('[data-sjda-plotedit^="dirs:"]'));
  check('★ 编辑态自动判断单选保持选中且锁定', P().querySelector('[data-sjda-goalkind="auto"]').checked
    && P().querySelector('[data-sjda-goalkind="auto"]').disabled);
  delete meta.sjda_setgoals;
  if (P()) click(P().querySelector('[data-sjda-close]'));
}

console.log('\n=== 17f2. 设定方向·修改类（v2.2.0）：指定条目 + 要改成什么样 ===');
{
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [{ id: 'p1', title: '老陈', body: '看夜的。' }] }] });
  delete meta.sjda_setgoals;
  ctx.chat = [{ is_user: true, mes: '开始' }];
  openCur();
  click(P().querySelector('[data-sjda-tab="dirs"]'));
  click(P().querySelector('[data-sjda-plotnew="dirs"]'));

  check('★ 表单有类型单选（自动判断默认勾选）',
    !!P().querySelector('[data-sjda-goalkind="auto"]')
    && P().querySelector('[data-sjda-goalkind="auto"]').checked
    && !P().querySelector('[data-sjda-goalkind="auto"]').disabled);
  {
    const kB = P().querySelector('[data-sjda-goalkind="build"]');
    kB.checked = true;
    kB.dispatchEvent(new parentWin.Event('change', { bubbles: true }));
    check('★ 切建设类露出「要几条」、藏住「目标条目」',
      P().querySelector('[data-sjda-onlybuild]').style.display !== 'none'
      && P().querySelector('[data-sjda-onlymodify]').style.display === 'none');
  }

  /* 切到修改类 —— 只切显隐、不重绘（文本不丢） */
  setVal(P().querySelector('[data-sjda-plottext]'), '这条先别丢');
  const kM = P().querySelector('[data-sjda-goalkind="modify"]');
  kM.checked = true;
  kM.dispatchEvent(new parentWin.Event('change', { bubbles: true }));
  check('★★ 切「修改」→ 目标条目露出、要几条藏住、已填文本不丢',
    P().querySelector('[data-sjda-onlymodify]').style.display !== 'none'
    && P().querySelector('[data-sjda-onlybuild]').style.display === 'none'
    && P().querySelector('[data-sjda-plottext]').value === '这条先别丢');

  /* 不填目标条目 → 拦截，不落盘 */
  setVal(P().querySelector('[data-sjda-plottext]'), '其实是码头帮的暗桩');
  click(P().querySelector('[data-sjda-plotsave]'));
  check('★★ 修改类缺「目标条目」→ 拦截且不落盘',
    meta.sjda_setgoals === undefined, String(meta.sjda_setgoals));

  /* 正常保存 */
  setVal(P().querySelector('[data-sjda-goaltarget]'), '老陈');
  setVal(P().querySelector('[data-sjda-goalcat]'), '人物');
  click(P().querySelector('[data-sjda-plotsave]'));
  const dm1 = JSON.parse(meta.sjda_setgoals || '{}');
  check('★★ 落盘 kind=modify + target + need 归零',
    dm1.list && dm1.list.length === 1 && dm1.list[0].kind === 'modify'
    && dm1.list[0].target === '老陈' && dm1.list[0].cat === '人物'
    && dm1.list[0].need === 0 && dm1.list[0].text.indexOf('暗桩') >= 0,
    JSON.stringify(dm1.list && dm1.list[0]));

  /* 同一目标去重（同一分类里同标题只留一个方向） */
  click(P().querySelector('[data-sjda-plotnew="dirs"]'));
  const kM2 = P().querySelector('[data-sjda-goalkind="modify"]');
  kM2.checked = true;
  kM2.dispatchEvent(new parentWin.Event('change', { bubbles: true }));
  setVal(P().querySelector('[data-sjda-goaltarget]'), '老陈');
  setVal(P().querySelector('[data-sjda-goalcat]'), '人物');
  setVal(P().querySelector('[data-sjda-plottext]'), '重复的方向');
  click(P().querySelector('[data-sjda-plotsave]'));
  check('★★ 同分类同目标只留一个修改方向（后加的丢弃）',
    JSON.parse(meta.sjda_setgoals).list.length === 1, JSON.stringify(JSON.parse(meta.sjda_setgoals).list));

  /* 注入 */
  (listeners['G'] || []).forEach((cb) => cb());
  const b1 = injections['sjda_before'].value;
  check('★★ 注入里出现「改「老陈」」+ ~ 指引 + 不占新增额度',
    b1.indexOf('改「人物」') >= 0 && b1.indexOf('「老陈」') >= 0
    && /用 ~ 改写这一条目/.test(b1) && /不占新增额度/.test(b1),
    b1.slice(0, 300));
  check('★★ 做法行带修改类指引',
    /标「改」的方向：用 ~ 改写对应条目/.test(b1));

  /* 列表行徽标 */
  click(P().querySelector('[data-sjda-tab="cur"]'));
  click(P().querySelector('[data-sjda-tab="dirs"]'));
  check('★ 列表行显示「改「老陈」：…」+ 徽标「待改」',
    P().textContent.indexOf('改「老陈」：') >= 0 && P().textContent.indexOf('待改') >= 0,
    P().querySelector('.sjda-body-wrap').textContent.slice(0, 200));

  /* 勾已达成 → 不再注入 */
  click(P().querySelector('[data-sjda-plotedit^="dirs:"]'));
  check('★ 编辑态类型锁定（radio 禁用且勾选修改）',
    P().querySelector('[data-sjda-goalkind="modify"]').disabled
    && P().querySelector('[data-sjda-goalkind="modify"]').checked);
  P().querySelector('[data-sjda-goaldone]').checked = true;
  click(P().querySelector('[data-sjda-plotsave]'));
  (listeners['G'] || []).forEach((cb) => cb());
  check('★★ 勾已达成 → 注入里不再有修改方向',
    injections['sjda_before'].value.indexOf('改「') < 0,
    injections['sjda_before'].value.slice(0, 200));

  /* 老数据兼容：没有 kind 的按建设类归一化 */
  meta.sjda_setgoals = JSON.stringify({ v: 4, list: [
    { id: 'old1', text: '城南医院需要外科医生', cat: '人物', need: 2, on: true, done: false },
  ] });
  click(P().querySelector('[data-sjda-tab="cur"]'));
  click(P().querySelector('[data-sjda-tab="dirs"]'));
  (listeners['G'] || []).forEach((cb) => cb());
  const b2 = injections['sjda_before'].value;
  const g2 = JSON.parse(meta.sjda_setgoals).list[0];
  check('★★ 老数据（无 kind）→ 归一化为建设类，注入按建设类渲染（存储原文不动）',
    !g2.kind && g2.target === undefined
    && b2.indexOf('分类「人物」：城南医院需要外科医生') >= 0
    && b2.indexOf('改「') < 0, b2.slice(0, 240));
  if (P()) click(P().querySelector('[data-sjda-close]'));
}

console.log('\n=== 17j. 注入页：常驻大户提示（2026-12-04）===');
{
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '地理', items: [
    { id: 'i1', title: '雾港', body: '终年有雾，能见度不到十步，船只靠钟声辨位。' + '港口的人早就习惯了这种天气。' },
    { id: 'i2', title: '码头', body: '货运码头。', trigger: ['码头'] },
  ] }] });
  openCur();
  click(P().querySelector('[data-sjda-tab="inj"]'));
  const it = P().querySelector('.sjda-body-wrap').textContent;
  check('★★ 指出具体哪几条在吃体量（常驻大户）',
    /常驻大户/.test(it) && /雾港/.test(it), it.slice(0, 320));
  check('★ 有触发词的条目不算常驻大户', it.indexOf('常驻大户：码头') < 0);
  click(P().querySelector('[data-sjda-close]'));
}

console.log('\n=== 17k. 反馈页：被挡的记录可「重试」（2026-12-04）===');
{
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [] }] });
  meta.sjda_feedback = JSON.stringify({ v: 1, at: 0, runs: 0, items: [
    /* 模拟 v1.7.0 的老数据：kind 还是「问」 —— 新代码要按 title 认回来。 */
    { id: 'fbx', kind: '问', cat: '', title: '未生效的记录',
      raw: '+ [人物] 林知夏｜17 岁，高二（3）班。',
      problem: '新增至少要「分类｜标题」', state: 'open', at: 0 },
  ] });
  openCur();
  click(P().querySelector('[data-sjda-tab="fb"]'));
  check('★ 被挡的记录有「重试」按钮', !!P().querySelector('[data-sjda-fbretry="fbx"]'));
  check('★★ 老数据（kind=问）也显示成「挡」（脚本挡下 ≠ AI 提问）',
    P().querySelector('.sjda-fbtag').textContent === '挡',
    P().querySelector('.sjda-fbtag').textContent);
  check('★ 老数据也出现「重扫上一条」（不能按 kind 判死）',
    !!P().querySelector('[data-sjda-fbrescan]'));
  click(P().querySelector('[data-sjda-fbretry="fbx"]'));
  {
    const b2 = JSON.parse(meta.sjda_base);
    check('★★ 点重试 → 按原文落盘（带括号的分类也能建）',
      b2.cats[0].items.some((x) => x.title === '林知夏'),
      JSON.stringify(b2.cats[0].items));
  }
  check('★ 重试成功的项转为「已处理」',
    JSON.parse(meta.sjda_feedback).items.find((x) => x.id === 'fbx').state === 'done');

  /* ---- 重扫上一条：一次被挡三条，点一下全救回来 ---- */
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [] }] });
  meta.sjda_feedback = JSON.stringify({ v: 1, at: 0, runs: 0, items: [
    { id: 'fby', kind: '挡', cat: '', title: '未生效的记录', raw: '+ [人物] 林知夏｜17 岁。',
      problem: '新增至少要「分类｜标题」', state: 'open', at: 0 },
  ] });
  ctx.chat.push({ is_user: false,
    mes: '正文照常。\n<world_edit>\n+ [人物] 林知夏｜17 岁，高二。\n+ [人物] 周语桐｜16 岁，同班。\n</world_edit>' });
  click(P().querySelector('[data-sjda-tab="cur"]'));
  click(P().querySelector('[data-sjda-tab="fb"]'));
  check('★ 有「挡」记录时出现「重扫上一条」', !!P().querySelector('[data-sjda-fbrescan]'));
  click(P().querySelector('[data-sjda-fbrescan]'));
  {
    const b3 = JSON.parse(meta.sjda_base);
    const titles = (b3.cats[0].items || []).map((x) => x.title);
    check('★★ 重扫上一条 → 把区块里的条目全部落盘',
      titles.indexOf('林知夏') >= 0 && titles.indexOf('周语桐') >= 0, JSON.stringify(titles));
  }
  check('★ 重扫后旧的「挡」记录结案（不再重复堆）',
    JSON.parse(meta.sjda_feedback).items.every((x) => x.state !== 'open'),
    JSON.stringify(JSON.parse(meta.sjda_feedback).items.map((x) => x.state)));
  ctx.chat.pop();

  delete meta.sjda_feedback;
  delete meta.sjda_base;
  if (P()) click(P().querySelector('[data-sjda-close]'));
}












console.log('\n=== 18. 重开面板会重置到总览页（不会停在上次的详情页）===');
meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c9', name: '分类九', items: [{ id: 'i9', title: 'T', body: 'B' }] }] });
openCur();
click(P().querySelector('[data-sjda-opencat]'));
check('展开该分类（v1.9.0：不再有"详情页"，就地铺开）', !!P().querySelector('.sjda-catrow-open'));
click(P().querySelector('[data-sjda-close]'));
openCur();
check('重开回到总览', P().querySelectorAll('.sjda-card').length === 1);
click(P().querySelector('[data-sjda-close]'));

console.log('\n=== 18b. 排序：分类上移 / 下移（含边界禁用）===');
meta.sjda_base = JSON.stringify({ v: 1, cats: [
  { id: 'A', name: '甲', items: [{ id: 'a1', title: '甲条', body: 'x' }] },
  { id: 'B', name: '乙', items: [{ id: 'b1', title: '乙条', body: 'x' }] },
  { id: 'C', name: '丙', items: [{ id: 'c1', title: '丙条', body: 'x' }] },
]});
openCur();
const catNames = () => [...P().querySelectorAll('.sjda-cardname')].map(e => e.textContent).join(',');
check('初始顺序 甲,乙,丙', catNames() === '甲,乙,丙', catNames());
check('第一个的 ↑ 被禁用', P().querySelector('[data-sjda-catup="A"]').disabled === true);
check('最后一个的 ↓ 被禁用', P().querySelector('[data-sjda-catdown="C"]').disabled === true);
click(P().querySelector('[data-sjda-catdown="A"]'));      // 甲 下移
check('甲下移后：乙,甲,丙', catNames() === '乙,甲,丙', catNames());
click(P().querySelector('[data-sjda-catup="C"]'));        // 丙 上移
check('丙上移后：乙,丙,甲', catNames() === '乙,丙,甲', catNames());
check('顺序已落盘', JSON.parse(meta.sjda_base).cats.map(c => c.name).join(',') === '乙,丙,甲');
check('注入顺序同步', injections['sjda_base'].value.indexOf('乙') < injections['sjda_base'].value.indexOf('丙'));
click(P().querySelector('[data-sjda-close]'));

console.log('\n=== 18c. 排序：条目上移 / 下移 ===');
meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'K', name: '类', items: [
  { id: 'i1', title: '一', body: 'b1' }, { id: 'i2', title: '二', body: 'b2' },
]}]});
openCur();
click(P().querySelector('[data-sjda-opencat]'));
const itemNames = () => [...P().querySelectorAll('.sjda-itemtitle')].map(e => e.textContent).join(',');
check('初始顺序 一,二', itemNames() === '一,二', itemNames());
check('首条 ↑ 禁用', P().querySelector('[data-sjda-itemup="i1"]').disabled === true);
check('末条 ↓ 禁用', P().querySelector('[data-sjda-itemdown="i2"]').disabled === true);
click(P().querySelector('[data-sjda-itemdown="i1"]'));
check('下移后 二,一', itemNames() === '二,一', itemNames());
check('条目顺序落盘', JSON.parse(meta.sjda_base).cats[0].items.map(i => i.title).join(',') === '二,一');
click(P().querySelector('[data-sjda-close]'));

console.log('\n=== 18d. 导出 → 浮层显示可见结果 + 剪贴板收到可移植 JSON ===');
let clip = '';
parentWin.navigator.clipboard = { writeText: (t) => { clip = t; return Promise.resolve(); } };
meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'q1', name: '规则', items: [{ id: 'q2', title: '魔法', body: '人人可学' }] }] });
toastLog.length = 0;
openCur();
click(P().querySelector('[data-sjda-export]'));

const sheet = P().querySelector('.sjda-sheet');
check('导出弹出浮层（不再是"悄悄复制"）', !!sheet);
check('浮层显示分类/条目/体积统计', !!sheet && /分类/.test(sheet.textContent) && /条目/.test(sheet.textContent) && /字节/.test(sheet.textContent),
      sheet ? sheet.textContent.slice(0, 80) : '');
const expArea = sheet ? sheet.querySelector('[data-sjda-exporttext]') : null;
check('浮层里有可全选复制的文本框', !!expArea);
let exported = null; try { exported = JSON.parse(expArea.value); } catch (e) {}
check('文本框里是完整可移植 JSON', !!(exported && exported.分类 && exported.分类[0].条目[0].标题 === '魔法'), expArea ? expArea.value.slice(0, 80) : '');
check('剪贴板同时收到文本（自动复制保留）', clip.length > 0);
check('导出不含内部 id（可移植）', !/q1|q2/.test(clip));
check('浮层明确告知复制成功', !!sheet && sheet.textContent.includes('已复制到剪贴板'));
// 点浮层背景只关浮层，不关整个面板
click(P().querySelector('.sjda-sheet'));
check('点浮层背景只关浮层', !P().querySelector('.sjda-sheet'));
check('面板仍在（没被一起关掉）', !!P().querySelector('.sjda-mask'));
click(P().querySelector('[data-sjda-close]'));

console.log('\n=== 18e. 导入：浮层多行框 + 可移植格式（整体替换）===');
const portJson = JSON.stringify({ 版本: 1, 分类: [
  { 名称: '地理', 条目: [{ 标题: '裂谷', 内容: '横贯大陆' }, { 标题: '铁桥', 内容: '唯一通路' }] },
  { 名称: '势力', 条目: [{ 标题: '议会', 内容: '统治北方' }] },
]});
parentWin.confirm = () => true;
meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'old', name: '旧的', items: [{ id: 'o1', title: 'X', body: 'Y' }] }] });
toastLog.length = 0;
openCur();
click(P().querySelector('[data-sjda-import]'));
const impSheet = P().querySelector('.sjda-sheet');
check('导入弹出浮层（不再是原生 prompt）', !!impSheet);
check('导入入口是多行文本区（不是单行）', !!impSheet && !!impSheet.querySelector('textarea[data-sjda-importtext]'));
setVal(impSheet.querySelector('[data-sjda-importtext]'), portJson);
click(impSheet.querySelector('[data-sjda-sheetok]'));
const imp = JSON.parse(meta.sjda_base);
check('导入后共 2 个分类', imp.cats.length === 2, String(imp.cats.length));
check('分类名正确', imp.cats.map(c => c.name).join(',') === '地理,势力');
check('条目数正确（2+1）', imp.cats.reduce((n, c) => n + c.items.length, 0) === 3);
check('旧数据已被替换', !meta.sjda_base.includes('旧的'));
check('面板已刷新为新数据', P().querySelector('.sjda-cardname').textContent === '地理');
check('注入已同步', injections['sjda_base'].value.includes('裂谷：横贯大陆'));
check('成功后浮层自动关闭', !P().querySelector('.sjda-sheet'));
check('有导入成功提示', toastLog.some(t => t[1].includes('已导入')), JSON.stringify(toastLog.slice(-1)));
click(P().querySelector('[data-sjda-close]'));

console.log('\n=== 18e2. 导入：可直接「选择文件」（.json 直选，不用先变文本）===');
{
  const beforeFile = meta.sjda_base;
  openCur();
  click(P().querySelector('[data-sjda-import]'));
  const s2 = P().querySelector('.sjda-sheet');
  const pickBtn = s2 ? s2.querySelector('[data-sjda-pickfile]') : null;
  check('导入浮层有「选择文件」按钮', !!pickBtn, s2 ? s2.textContent.slice(0, 60) : '');
  check('浮层仍保留粘贴框（选文件失败也能用）', !!(s2 && s2.querySelector('textarea[data-sjda-importtext]')));

  click(pickBtn);
  const hostInput = parentWin.document.querySelector('input[type=file]');
  check('点「选择文件」在【宿主 document】建了 file input（跨 document）', !!hostInput);
  check('脚本 iframe 内没有残留 input', !iframeWin.document.querySelector('input[type=file]'));
  check('input 接受 .json', !!hostInput && String(hostInput.accept).includes('json'), hostInput ? hostInput.accept : '');

  // 塞一个假文件 → 触发 change
  const fileJson = JSON.stringify({ 版本: 1, 分类: [{ 名称: '文件来', 条目: [{ 标题: 'A', 内容: 'B' }] }] });
  const fakeFile = new parentWin.File([fileJson], 'world.json', { type: 'application/json' });
  Object.defineProperty(hostInput, 'files', { value: [fakeFile], configurable: true });
  hostInput.dispatchEvent(new parentWin.Event('change', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 40));

  check('读入后临时 input 已被收走（不留垃圾）', !parentWin.document.querySelector('input[type=file]'));
  const ta2 = P().querySelector('.sjda-sheet [data-sjda-importtext]');
  check('文件内容被填进文本框', !!(ta2 && ta2.value.includes('文件来')), ta2 ? ta2.value.slice(0, 60) : '');
  check('读入【不直接提交】（数据未动，留给用户核对）', meta.sjda_base === beforeFile);

  click(P().querySelector('[data-sjda-sheetok]'));
  check('核对后点「导入并替换」才真正生效', JSON.parse(meta.sjda_base).cats[0].name === '文件来', meta.sjda_base.slice(0, 60));
  check('文件导入后浮层自动关闭', !P().querySelector('.sjda-sheet'));
  click(P().querySelector('[data-sjda-close]'));
}
// 退出导入浮层时也应把临时 input 收掉（用户点开文件框又取消）
{
  openCur();
  click(P().querySelector('[data-sjda-import]'));
  click(P().querySelector('[data-sjda-pickfile]'));
  check('又建了一个临时 input', !!parentWin.document.querySelector('input[type=file]'));
  click(P().querySelector('[data-sjda-sheetclose]'));
  check('关浮层时临时 input 被收走', !parentWin.document.querySelector('input[type=file]'));
  click(P().querySelector('[data-sjda-close]'));
}

console.log('\n=== 18e3. 导入：合并导入（只丢重复正文；同名不同正文两条都留）===');
{
  parentWin.confirm = () => true;
  const mergeJson = JSON.stringify({ 版本: 1, 分类: [
    { 名称: '地理', 条目: [{ 标题: '雾港', 内容: '终年有雾' }, { 标题: '雾港', 内容: '改成浓雾了' }] },
    { 名称: '人物', 条目: [{ 标题: '别名', 内容: '独一份' }] },
    { 名称: '全新', 条目: [{ 标题: 'X', 内容: '独一份' }, { 标题: 'Y', 内容: '真正新的' }] },
    { 名称: '空壳', 条目: [] },
  ]});
  const openImport = () => { openCur(); click(P().querySelector('[data-sjda-import]')); return P().querySelector('.sjda-sheet'); };

  meta.sjda_base = JSON.stringify({ v: 1, cats: [
    { id: 'm1', name: '地理', items: [{ id: 'm2', title: '雾港', body: '终年有雾' }] },
    { id: 'm3', name: '人物', items: [] },
  ]});
  toastLog.length = 0;
  const s1 = openImport();
  check('导入浮层同时给出两种方式（合并导入 / 导入并替换）',
        !!(s1.querySelector('[data-sjda-sheetmerge]') && s1.querySelector('[data-sjda-sheetok]')));
  setVal(s1.querySelector('[data-sjda-importtext]'), mergeJson);
  click(s1.querySelector('[data-sjda-sheetmerge]'));
  const mg = JSON.parse(meta.sjda_base);
  check('合并后 3 个分类（地理 / 人物 / 全新）', mg.cats.length === 3, JSON.stringify(mg.cats.map(c => c.name)));
  check('空分类 / 整类都重复的 → 不留空壳分类', !mg.cats.some(c => c.name === '空壳'), JSON.stringify(mg.cats.map(c => c.name)));
  check('原有分类/条目的 id 与顺序一字未动',
        mg.cats[0].id === 'm1' && mg.cats[0].items[0].id === 'm2' && mg.cats[0].items[0].body === '终年有雾',
        JSON.stringify(mg.cats[0]));
  check('同名不同正文 → 两条都留（旧的在前）',
        mg.cats[0].items.length === 2 && mg.cats[0].items[0].body === '终年有雾' && mg.cats[0].items[1].body === '改成浓雾了');
  check('正文重复的条目被跳过（「独一份」只出现一次）',
        JSON.stringify(mg).split('独一份').length - 1 === 1);
  check('新分类追加在最后', mg.cats[2].name === '全新', JSON.stringify(mg.cats.map(c => c.name)));
  check('合并后浮层自动关闭', !P().querySelector('.sjda-sheet'));
  check('有合并完成提示（含新增/跳过条数）', toastLog.some(t => /已合并/.test(t[1])), JSON.stringify(toastLog.map(t => t[1])));
  check('同名冲突被单独点出来提醒核对', toastLog.some(t => /两条都保留/.test(t[1])), JSON.stringify(toastLog.map(t => t[1])));
  check('注入已同步（合并结果进了 prompt）',
        injections['sjda_base'].value.includes('改成浓雾了') && injections['sjda_base'].value.includes('【全新】'),
        injections['sjda_base'].value.slice(0, 90));
  click(P().querySelector('[data-sjda-close]'));

  // ★ 幂等：同一个文件再合并一次 → 没有新内容，且浮层不关（让人看清）
  const catsBefore = JSON.parse(meta.sjda_base).cats.length;
  const itemsBefore = JSON.parse(meta.sjda_base).cats.reduce((n, c) => n + c.items.length, 0);
  toastLog.length = 0;
  const s2 = openImport();
  setVal(s2.querySelector('[data-sjda-importtext]'), mergeJson);
  click(s2.querySelector('[data-sjda-sheetmerge]'));
  const mg2 = JSON.parse(meta.sjda_base);
  check('★ 重复合并：分类数 / 条目数都不变',
        mg2.cats.length === catsBefore && mg2.cats.reduce((n, c) => n + c.items.length, 0) === itemsBefore,
        catsBefore + '/' + itemsBefore + ' → ' + mg2.cats.length + '/' + mg2.cats.reduce((n, c) => n + c.items.length, 0));
  check('★ 重复合并：提示「没有新内容」，浮层保持打开',
        !!P().querySelector('.sjda-sheet') && toastLog.some(t => /没有新内容/.test(t[1])),
        JSON.stringify(toastLog.map(t => t[1])));
  click(P().querySelector('[data-sjda-sheetclose]'));
  click(P().querySelector('[data-sjda-close]'));
}

console.log('\n=== 18f. 导入：容错 + 人话报错 + 版本校验 ===');
// 内部格式（带 id）也能吃
const doImportWith = (text) => {
  openCur();
  click(P().querySelector('[data-sjda-import]'));
  const s = P().querySelector('.sjda-sheet');
  setVal(s.querySelector('[data-sjda-importtext]'), text);
  click(s.querySelector('[data-sjda-sheetok]'));
  return s;
};
const errTextOf = () => {
  const s = P().querySelector('.sjda-sheet');
  const e = s ? s.querySelector('.sjda-sheeterr') : null;
  return e && e.style.display === 'block' ? e.textContent : '';
};
doImportWith(JSON.stringify({ v: 1, cats: [{ name: '内', items: [{ title: 't', body: 'b' }] }] }));
check('兼容内部格式 {v,cats}', JSON.parse(meta.sjda_base).cats[0].name === '内');
click(P().querySelector('[data-sjda-close]'));
// 纯数组
doImportWith(JSON.stringify([{ name: '数组类', items: [{ title: 'a', body: 'b' }] }]));
check('兼容纯数组', JSON.parse(meta.sjda_base).cats[0].name === '数组类');
click(P().querySelector('[data-sjda-close]'));
// 非 JSON：必须【不改动】现有数据，且给可读报错
let before = meta.sjda_base;
toastLog.length = 0;
doImportWith('这不是 JSON {{{');
check('非法输入不抛异常', true);
check('非法输入不改动现有数据', meta.sjda_base === before);
check('非法输入给出人话报错（浮层内）', errTextOf().includes('不是合法的 JSON'), JSON.stringify(errTextOf()));
check('非法输入时浮层保持打开（方便改）', !!P().querySelector('.sjda-sheet'));
click(P().querySelector('[data-sjda-sheetclose]'));
check('取消按钮只关浮层', !P().querySelector('.sjda-sheet') && !!P().querySelector('.sjda-mask'));
click(P().querySelector('[data-sjda-close]'));
// 空内容
before = meta.sjda_base;
doImportWith('   ');
check('空内容报错且不动数据', meta.sjda_base === before && errTextOf().includes('内容为空'), JSON.stringify(errTextOf()));
click(P().querySelector('[data-sjda-close]'));
// 结构不对（合法 JSON 但没分类/cats）
before = meta.sjda_base;
doImportWith(JSON.stringify({ 你好: 1 }));
check('结构不对时给可读报错', meta.sjda_base === before && errTextOf().includes('结构不对'), JSON.stringify(errTextOf()));
click(P().querySelector('[data-sjda-close]'));
// 顶层是数字
before = meta.sjda_base;
doImportWith('42');
check('顶层非对象/数组时给可读报错', meta.sjda_base === before && errTextOf().includes('顶层既不是'), JSON.stringify(errTextOf()));
click(P().querySelector('[data-sjda-close]'));
// —— 版本校验：不认识的版本必须【明确拒绝】，不能静默清洗 ——
before = meta.sjda_base;
doImportWith(JSON.stringify({ 版本: 99, 分类: [{ 名称: '未来', 条目: [] }] }));
check('未知「版本」被明确拒绝（不清洗成残缺数据）', meta.sjda_base === before, meta.sjda_base.slice(0, 60));
check('未知版本给出可读提示（说明文件版本 vs 支持版本）',
      errTextOf().includes('格式版本不认识') && errTextOf().includes('99'), JSON.stringify(errTextOf()));
click(P().querySelector('[data-sjda-close]'));
before = meta.sjda_base;
doImportWith(JSON.stringify({ v: 7, cats: [{ name: '未来', items: [] }] }));
check('未知内部版本 v 也被拒绝', meta.sjda_base === before && errTextOf().includes('格式版本不认识'), JSON.stringify(errTextOf()));
click(P().querySelector('[data-sjda-close]'));
// 缺版本号的老文件仍要能导入（向后兼容）
doImportWith(JSON.stringify({ 分类: [{ 名称: '无版本', 条目: [{ 标题: 't', 内容: 'b' }] }] }));
check('缺版本号仍可导入（向后兼容）', JSON.parse(meta.sjda_base).cats[0].name === '无版本');
click(P().querySelector('[data-sjda-close]'));
parentWin.confirm = () => true;

console.log('\n=== 18g. 没有「立即保存」也不用担心：改动当场写进 chatMetadata（v1.9.0） ===');
{
  /* 原来这里验「立即保存」按钮。v1.9 把 ⋯ 菜单连同它一起删了 —— 理由是它本来就是
   * 一颗"保险按钮"：writeBase 当场写 meta，关面板还会 flush 一次。与其留一颗没人点的按钮，
   * 不如把这条保证写成断言。 */
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 's1', name: '存', items: [{ id: 's2', title: 'T', body: 'B' }] }] });
  openCur();
  check('★ 面板里没有「立即保存」按钮（不再需要）', !P().querySelector('[data-sjda-save]'));
  check('★ 也没有 ⋯ 菜单（六项各有归处）', !P().querySelector('[data-sjda-more]'));
  click(P().querySelector('[data-sjda-opencat]'));
  const b4 = meta.sjda_base;
  click(P().querySelector('[data-sjda-itemtoggle]'));
  check('★★ 点一下就写进 chatMetadata（不依赖手动保存）',
        meta.sjda_base !== b4 && JSON.parse(meta.sjda_base).cats[0].items[0].on === false,
        meta.sjda_base);
  click(P().querySelector('[data-sjda-close]'));
}

console.log('\n=== 18i. 「补齐默认分类」按钮 ===');
{
  // 缺 3 个默认分类 + 1 个自定义分类
  meta.sjda_base = JSON.stringify({ v: 1, cats: [
    { id: 'k1', name: '世界规则', items: [{ id: 'i1', title: '无神', body: '这个世界没有神' }] },
    { id: 'k2', name: '我的私设', items: [] },
  ] });
  toastLog.length = 0;
  openCur();
  const btn = P().querySelector('[data-sjda-restorecats]');
  check('按钮存在', !!btn);
  click(btn);
  const restored = JSON.parse(meta.sjda_base);
  const names = restored.cats.map(c => c.name);
  check('补齐到 7 个默认 + 1 自定义 = 8', restored.cats.length === 8, JSON.stringify(names));
  check('已有条目不丢', restored.cats.find(c => c.id === 'k1').items[0].body === '这个世界没有神');
  check('自定义分类保留', names.includes('我的私设'));
  check('补回的是缺失的那几个', ['地理环境', '势力组织', '人物', '器物', '历史', '其他'].every(n => names.includes(n)));
  check('给出补齐提示', toastLog.some(t => t[0] === 'success' && t[1].includes('补齐')), JSON.stringify(toastLog.slice(-1)));

  // 再点一次 → 提示"无需补齐"，不重复添加
  toastLog.length = 0;
  click(P().querySelector('[data-sjda-restorecats]'));
  check('已齐时不重复添加', JSON.parse(meta.sjda_base).cats.length === 8, String(JSON.parse(meta.sjda_base).cats.length));
  check('已齐时给出"无需补齐"提示', toastLog.some(t => t[1].includes('无需补齐') || t[1].includes('一个不缺')), JSON.stringify(toastLog.slice(-1)));
  click(P().querySelector('[data-sjda-close]'));
}

console.log('\n=== 18j. 自动落盘：改动后无需点按钮，关面板即结清 ===');
{
  let saved = 0;
  const origSave = ctx.saveMetadata;
  ctx.saveMetadata = () => { saved++; };
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'z1', name: '甲', items: [] }] });
  openCur();
  click(P().querySelector('[data-sjda-opencat]'));           // 展开这个分类
  click(P().querySelector('[data-sjda-additem]'));            // 分类旁的「＋」→ 编辑页
  const ti = P().querySelector('[data-sjda-f-title]');
  const bo = P().querySelector('[data-sjda-f-body]');
  setVal(ti, '新条目标题'); setVal(bo, '新条目内容');
  click(P().querySelector('[data-sjda-saveitem]'));          // 这一步产生改动 → 进入防抖队列
  check('改动已写入元数据', JSON.parse(meta.sjda_base).cats[0].items.length === 1);
  saved = 0;
  click(P().querySelector('[data-sjda-close]'));             // 关面板 = 结清 → 必须落盘
  check('关面板时把待写的一次结清（自动保存）', saved > 0, String(saved));
  ctx.saveMetadata = origSave;
}

console.log('\n=== 18k. 卡片头两行结构（移动端布局回归） ===');
{
  const meta3 = { sjda_base: JSON.stringify({ v: 1, cats: [
    { id: 'k1', name: '甲分类', items: [{ id: 'ka', title: 'T', body: 'B' }] },
    { id: 'k2', name: '乙分类', items: [] },
  ] }) };
  // 注意：脚本在 CHAT_CHANGED 时会「只补不覆盖」地补默认分类。
  // 这里没有触发 CHAT_CHANGED，所以不会补；断言用「前两张」而不是总数，
  // 以免将来接入补分类逻辑时误报。
  const EXPECT_CARD0 = { name: '甲分类', badge: '1' };
  const listeners3 = {}, inj3 = {};
  const ctx3 = {
    chatMetadata: meta3, chat: [],
    chatId: 'pc', getCurrentChatId: () => 'pc',
    event_types: { MESSAGE_RECEIVED: 'message_received', CHAT_CHANGED: 'chat_id_changed', CHAT_LOADED: 'chat_loaded', GENERATION_AFTER_COMMANDS: 'G', MESSAGE_SENT: 'message_sent' },
    extension_prompt_types: { NONE: -1, IN_CHAT: 1 },
    eventSource: { on(e, cb) { (listeners3[e] = listeners3[e] || []).push(cb); }, removeListener() {} },
    setExtensionPrompt(k, v) { inj3[k] = v; },
    saveMetadata() {},
  };
  const sb3 = { SillyTavern: { getContext: () => ctx3 }, console };
  sb3.window = sb3; sb3.globalThis = sb3;
  sb3.addEventListener = () => {};
  const handlers3 = {};
  sb3.appendInexistentScriptButtons = () => {};
  sb3.eventOnButton = (n, cb) => { handlers3[n] = cb; };
  const f3 = new Function('globalThis','window','document','navigator','SillyTavern','console',
                          'appendInexistentScriptButtons','eventOnButton', SRC);
  // 用独立 DOM 承载，避免污染前面的 harness
  const dom3 = new JSDOM('<!doctype html><html><body></body></html>');
  const win3 = dom3.window;
  f3(sb3, win3, win3.document, win3.navigator, sb3.SillyTavern, console,
     sb3.appendInexistentScriptButtons, sb3.eventOnButton);
  handlers3['编辑世界基底（自动）']();
  const doc3 = win3.document;
  /* v1.9.0：面板默认在「设定共建」页 → 先切到「当前设定」才看得到分类卡 */
  doc3.querySelector('[data-sjda-tab="cur"]').dispatchEvent(new win3.MouseEvent('click', { bubbles: true }));
  const cards = doc3.querySelectorAll('.sjda-card');
  check('至少渲染出 2 张分类卡（前两张为夹具数据）', cards.length >= 2, String(cards.length));

  const h1 = cards[0].querySelector('.sjda-cardhead');
  check('分类行有 .sjda-cardinfo（名称 + 预览，点它进分类）', !!h1.querySelector('.sjda-cardinfo'));
  check('★ 进分类的可点区域带 data-sjda-opencat', !!h1.querySelector('.sjda-cardinfo[data-sjda-opencat]'));
  // 行结构的关键：操作按钮**不能**在 cardinfo 里 —— 否则点名称想进分类时会误触排序/删除
  check('操作按钮不在 .sjda-cardinfo 内部（点名称不会误触排序/删除）',
        h1.querySelector('.sjda-cardinfo .sjda-mini') === null);
  check('分类名在 .sjda-cardinfo 内', (h1.querySelector('.sjda-cardinfo .sjda-cardname') || {}).textContent === '甲分类');
  check('★ 计数徽标在 info **外面**（行内右对齐，不跟名称抢宽度）',
        !h1.querySelector('.sjda-cardinfo .sjda-badge') && !!h1.querySelector('.sjda-badge'));
  check('★ 分类行不换行（名称/预览省略号，⋯ 留在同一行）',
        /\.sjda-catrow \.sjda-cardhead\{[^}]*flex-wrap:nowrap/.test(doc3.getElementById('sjda-panel').querySelector('style').textContent),
        '缺少 flex-wrap:nowrap');

  // v1.7.1：行内只留「进入」，排序与删除收进展开区（低频操作不占常驻高度）
  const acts = cards[0].querySelector('.sjda-cardbody');   // body 是 cardhead 的兄弟节点
  check('展开区里有排序与删除（catup / catdown / delcat）',
        ['catup', 'catdown', 'delcat'].every(k => !!acts.querySelector('[data-sjda-' + k + ']')),
        acts.innerHTML.slice(0, 80));
  check('★ 进入分类的入口仍在行里（opencat）', !!h1.querySelector('[data-sjda-opencat]'));

  // 弃用类名不得再出现（历史遗留的占位 spacer 曾造成移动端叠行）
  check('不再存在已废弃的 .sjda-spacer', doc3.querySelectorAll('.sjda-spacer').length === 0,
        String(doc3.querySelectorAll('.sjda-spacer').length));
  check('条目行也不再使用 .sjda-spacer', !/sjda-spacer/.test(win3.document.querySelector('#sjda-panel style').textContent),
        '样式表里仍残留 .sjda-spacer 规则');

  // 移动端媒体查询必须存在，且**不得**再让 .sjda-cardinfo 独占整行
  // （那是卡片时代的规则；行布局下会把 ⋯ 挤到第二行，等于每条又长一行）
  const css3 = win3.document.querySelector('#sjda-panel style').textContent;
  check('样式表包含 max-width:640px 移动端断点', css3.indexOf('max-width:640px') >= 0 || css3.indexOf('max-width: 640px') >= 0);
  const mq3 = mq(css3, '@media (max-width:640px)');
  check('能取出移动端媒体查询块', !!mq3, String(mq3 && mq3.length));
  check('★ 移动端不再让 .sjda-cardinfo 独占整行（否则 ⋯ 被挤到第二行）',
        !!mq3 && mq3.indexOf('.sjda-cardinfo{flex:1 1 100%}') < 0,
        '移动端仍有 .sjda-cardinfo{flex:1 1 100%}');
  check('输入框字号 16px（防 iOS 聚焦自动缩放）', /\.sjda-input[\s\S]{0,300}?font-size:\s*16px/.test(css3));
}

console.log('\n=== 18l. 手机端键盘让位：挂进 #sheld，不手算高度（v1.7.5） ===');
{
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  /* 宿主页按真实酒馆的结构造：有一个 #sheld。
   * 核心契约：**窄屏面板必须挂进 #sheld** —— 酒馆在软键盘弹出时收窄的就是这个容器，
   * 面板作为它的子节点会跟着一起上移（"整体上移、中间没有缝隙"就是这么来的）。
   * 前两版为什么都不行：① 读 visualViewport（读到的是 iframe 自己的，恒 0）；
   * ② 手算 55vh（聚焦瞬间面板高度骤减四成，真机报"点编辑正要弹输入法就闪退"）。 */
  const pDom = new JSDOM('<!doctype html><html><body><div id="sheld"></div></body></html>');
  const pw = pDom.window;
  Object.defineProperty(pw, 'innerWidth', { value: 390, configurable: true });
  const iDom = new JSDOM('<!doctype html><html><body id="scripthost"></body></html>');
  const iw = iDom.window;
  Object.defineProperty(iw, 'parent', { value: pw, configurable: true });

  pw.toastr = { info() {}, success() {}, warning() {}, error() {} };
  pw.prompt = () => null;
  pw.confirm = () => true;

  const meta2 = { sjda_base: JSON.stringify({ v: 1, cats: [{ id: 'm1', name: '甲', items: [{ id: 'mi', title: 'T', body: 'B' }] }] }) };
  const l2 = {}, inj2 = {};
  const c2 = {
    chatMetadata: meta2, chat: [],
    chatId: 'kb', getCurrentChatId: () => 'kb',
    event_types: { MESSAGE_RECEIVED: 'message_received', CHAT_CHANGED: 'chat_id_changed', CHAT_LOADED: 'chat_loaded', GENERATION_AFTER_COMMANDS: 'G', MESSAGE_SENT: 'message_sent' },
    extension_prompt_types: { NONE: -1, IN_CHAT: 1 },
    eventSource: { on(e, cb) { (l2[e] = l2[e] || []).push(cb); }, removeListener() {} },
    setExtensionPrompt(k, v) { inj2[k] = v; },
    saveMetadata() {},
  };
  const sb2 = { SillyTavern: { getContext: () => c2 }, console, window: iw, document: iw.document, navigator: iw.navigator };
  sb2.globalThis = sb2;
  sb2.addEventListener = () => {};
  const h2 = {};
  sb2.appendInexistentScriptButtons = () => {};
  sb2.eventOnButton = (n, cb) => { h2[n] = cb; };
  const f2 = new Function('globalThis','window','document','navigator','SillyTavern','console',
                          'appendInexistentScriptButtons','eventOnButton', SRC);
  f2(sb2, iw, iw.document, iw.navigator, sb2.SillyTavern, console,
     sb2.appendInexistentScriptButtons, sb2.eventOnButton);

  h2['编辑世界基底（自动）']();
  const root = pw.document.getElementById('sjda-panel');
  /* v1.9.0：面板默认在「设定共建」页；分类相关契约都在「当前设定」页 */
  root.querySelector('[data-sjda-tab="cur"]').dispatchEvent(new pw.MouseEvent('click', { bubbles: true }));
  const click = (sel) => root.querySelector(sel).dispatchEvent(new pw.MouseEvent('click', { bubbles: true }));
  check('面板已挂到宿主 document', !!root);

  // —— 挂载点契约（v1.12：全屏覆盖，挂 body；高度跟 #sheld 的底边）——
  check('★★ 面板挂到 body（这样才盖得住酒馆顶栏）',
        !!root.parentElement && root.parentElement === pw.document.body,
        'parent=' + (root.parentElement && (root.parentElement.id || root.parentElement.tagName)));
  check('★ 根节点写了 --sjda-h（高度来自 #sheld 的底边，不自己算键盘）',
        !!root.style.getPropertyValue('--sjda-h'),
        root.getAttribute('style') || '');

  // —— 视图切换**不得**改任何高度类（这正是上一版闪退的来源）——
  const cls0 = root.className;
  check('总览页没有任何"打字视图"类', cls0.indexOf('sjda-typing') < 0, cls0);
  click('[data-sjda-opencat]');
  check('★★ 展开分类不切任何高度类（就地展开，不是换页）',
        !!root.querySelector('.sjda-catrow-open') && root.className.indexOf('sjda-typing') < 0,
        root.className);

  click('[data-sjda-additem]');
  const clsEdit = root.className;
  check('★★ 进编辑页不改高度（只切视图类，面板尺寸由容器决定）',
        clsEdit.indexOf('sjda-typing') < 0 && clsEdit.indexOf('sjda-view-item') >= 0, clsEdit);

  // —— 聚焦正文框：**仍然不改任何类** ——
  const fBody = root.querySelector('[data-sjda-f-body]');
  if (fBody) fBody.focus();
  check('★★ 聚焦正文框后面板类一字不变（零布局突变 → 不会再闪退）',
        root.className === clsEdit,
        root.className + ' active=' + (root.ownerDocument.activeElement || {}).tagName);

  click('[data-sjda-canceledit]');
  check('保存/取消后回到总览：只回退视图类，仍无高度类',
        root.className.indexOf('sjda-typing') < 0 && root.className.indexOf('sjda-view-overview') >= 0,
        root.className);

  // —— CSS 契约：键盘让位靠"跟随容器"，不再靠 55vh ——
  const css2 = pw.document.querySelector('#sjda-panel style').textContent.replace(/\n/g, '');
  const mq2 = mq(css2, '@media (max-width:640px)');
  check('能取出移动端媒体查询块', !!mq2, String(mq2 && mq2.length));
  check('CSS：根节点 fixed 铺满（桌面 + 兜底路径）',
        /#sjda-panel\{[^}]*position:fixed/.test(css2), '未找到 #sjda-panel{position:fixed}');
  check('★★ CSS：根节点高度用 --sjda-h（键盘弹出时由脚本同步 #sheld 底边）',
        /#sjda-panel\{[^}]*height:var\(--sjda-h/.test(css2),
        '未找到 #sjda-panel{height:var(--sjda-h)}');
  check('★ CSS：遮罩是 absolute（相对根节点，而不是锚在视口上）',
        /#sjda-panel \.sjda-mask\{[^}]*position:absolute/.test(css2),
        '未找到 .sjda-mask{position:absolute}');
  check('★★ 样式表里已彻底没有 .sjda-typing（整套高度切换删干净，防回归）',
        css2.indexOf('.sjda-typing') < 0, '仍残留 .sjda-typing 规则');
  check('★★ 窄屏不再用 vh 给面板封顶（vh 不跟键盘，会把面板顶出屏幕外）',
        !!mq2 && !/\.sjda-box\{[^}]*max-height:\s*[0-9.]+vh/.test(mq2),
        '窄屏 .sjda-box 仍写了 vh 上限');
  check('★★ 窄屏面板高度上限 = 100%（相对容器：容器矮它就矮）',
        !!mq2 && /\.sjda-box\{[^}]*max-height:100%/.test(mq2),
        '未找到 .sjda-box{max-height:100%}');
  check('CSS：顶部留白由 --sjda-top 统一驱动（含 safe-area）',
        /#sjda-panel\{[^}]*--sjda-top:calc\(6px \+ env\(safe-area-inset-top/.test(css2),
        '未找到 --sjda-top 定义');
  check('CSS：遮罩的 padding-top 取自该变量（不是写死的 6px）',
        /\.sjda-mask\{[^}]*padding-top:var\(--sjda-top/.test(css2),
        '未找到 padding-top:var(--sjda-top)');

  // —— 浮层（导入/导出/名词库/模板）CSS 契约 ——
  check('CSS：浮层也是 absolute（与遮罩同一套定位上下文）',
        /#sjda-panel \.sjda-sheet\{[^}]*position:absolute/.test(css2),
        '未找到 .sjda-sheet{position:absolute}');
  check('★ CSS：窄屏浮层同样 max-height:100%（跟着容器缩，输入区不被键盘盖）',
        !!mq2 && /\.sjda-sheetbox\{[^}]*max-height:100%/.test(mq2),
        '窄屏浮层没写 max-height:100%');
  check('CSS：窄屏浮层输入框字号 16px（防 iOS 聚焦缩放）',
        !!mq2 && /\.sjda-sheetarea\{[^}]*font-size:16px/.test(mq2));
  check('CSS：错误提示块默认不占位（display:none）',
        /#sjda-panel \.sjda-sheeterr\{[^}]*display:none/.test(css2));

  // —— 绝不回退到「测量键盘高度」的老路（真机验证过无效，见脚本 5.5 注释）——
    // v1.14.1: MESSAGE_SENT -> inject must be hooked (trigger-word miss on first gen)
  check('\u2605\u2605 MESSAGE_SENT \u4e5f\u6302\u4e86 inject\uff08\u4fee\u9996\u6b21\u751f\u6210\u89e6\u53d1\u8bcd\u6f0f\u68c0\uff09',
        /hookSave\('MESSAGE_SENT',\s*inject\)/.test(SRC),
        'MESSAGE_SENT hook missing');

check('代码不再拿 visualViewport 当尺寸来源（只用来触发重新同步）',
        !/\.visualViewport\s*&&\s*[^;]*\.height/.test(SRC) && !/visualViewport\.height/.test(SRC));
  check('代码不再写入 --sjda-kb', !/--sjda-kb/.test(SRC));
  check('代码里已没有 syncTypingView / sjda-typing 残留',
        !/syncTypingView|sjda-typing/.test(SRC), '源码仍引用打字视图');

  // —— 聚焦后把输入框滚进面板自己的可视区（jsdom 无布局，手写几何）——
  // 输入框只在编辑页存在 → 先进去；再等一拍让自动聚焦跑完，
  // 否则它会在我们设好几何之后偷偷滚一次，造成假失败。
  click('[data-sjda-additem]');     // 上一步已回总览 → 直接从分类旁的「＋」进编辑页
  await sleep(60);
  const wrap = root.querySelector('.sjda-body-wrap');
  const input = root.querySelector('[data-sjda-f-title]');
  check('编辑页有输入框与滚动容器', !!input && !!wrap);
  // jsdom 的 scrollTop 恒为 0 且不可写 → 换成可记录的存取器
  let scrolled = 0;
  Object.defineProperty(wrap, 'scrollTop', { get: () => scrolled, set: (v) => { scrolled = v; }, configurable: true });

  const rect = (top, bottom) => ({ top, bottom, left: 0, right: 120, width: 120, height: bottom - top });
  // 滚动容器的可视矩形（固定不动）
  wrap.getBoundingClientRect = () => rect(200, 500);
  // 元素在「文档坐标」里的位置：视口坐标 = 文档坐标 − scrollTop。
  // 这样 stub 才贴近真实布局（滚过之后元素确实上移），重复调用天然幂等 ——
  // 若返回恒定矩形，第二次调用会重复滚动同一距离，造出假失败。
  let docTop = 700, docBottom = 740;
  input.getBoundingClientRect = () => rect(docTop - scrolled, docBottom - scrolled);
  // 注意：对**已聚焦**的元素再调 focus() 不会再触发 focusin。
  // 每次都要先 blur 再 focus，否则后两拍定时器不会排上 → 假失败。
  const refocus = () => { input.blur(); input.focus(); };

  // 输入框在可视区下方（740 > 500）→ 应上滚 740+14-500 = 254
  refocus();
  await sleep(500);   // focusin 路径有两拍（120ms / 350ms）
  check('聚焦输入框后自动滚进可视区（+254）', scrolled === 254, String(scrolled));

  // 本就在可视区内 → 不动
  scrolled = 0; docTop = 300; docBottom = 340;
  refocus();
  await sleep(500);
  check('输入框本就在可视区内 → 不滚动', scrolled === 0, String(scrolled));

  // 在可视区上方 → 反向回滚 300-(200+14-180) = 266
  scrolled = 300; docTop = 480; docBottom = 520;   // 视口坐标 = 180~220，高于可视顶 200
  refocus();
  await sleep(500);
  check('输入框在可视区上方 → 向下回滚（266）', scrolled === 266, String(scrolled));

  // 关面板 → 节点移除（根节点类随节点一起消失，不会残留）
  click('[data-sjda-close]');
  check('关面板后面板节点已移除', !pw.document.getElementById('sjda-panel'));

  // —— 桌面宽度：不能挂 #sheld（桌面侧栏在 #sheld 里，挂进去面板会被裁窄）——
  Object.defineProperty(pw, 'innerWidth', { value: 1280, configurable: true });
  h2['编辑世界基底（自动）']();
  const rootD = pw.document.getElementById('sjda-panel');
  check('★ 桌面（>640）：面板挂 body，不挂 #sheld',
        !!rootD && rootD.parentElement === pw.document.body,
        rootD && rootD.parentElement && (rootD.parentElement.id || rootD.parentElement.tagName));
  check('桌面同样是 fixed 铺满（不再区分挂载点）',
        !!rootD && !rootD.classList.contains('sjda-in-sheld'));
  if (rootD) rootD.querySelector('[data-sjda-close]').dispatchEvent(new pw.MouseEvent('click', { bubbles: true }));
}

/* v1.9.0：删掉了 18m（名词库）/ 18n（转为引用）/ 18o（标题引用）三节 ——
 * 名词库与 [[ ]] 机制整体下线，这几节测的东西已经不存在。
 * 老数据的 [[X]] 会在读入时剥成纯文字 X（由 normItem → stripRefs 完成，
 * 行为校验在 test-base 的 normItem 一节）。 */

console.log('\n=== 18p. 转义审计：手机面板里的用户文本不会被当成标签 ===');
{
  const PAY = '"><img src=x onerror="window.__xss=1">';
  parentWin.__xss = 0;
  meta.sjda_base = JSON.stringify({ v: 1, nouns: [PAY], cats: [
    { id: 'x1', name: PAY, items: [{ id: 'x2', title: PAY, body: PAY }] },
  ]});
  toastLog.length = 0;
  openCur();
  const p = P();
  check('★ 面板里没有因载荷产生的 img / script 元素（分类名/标题/正文/名词都试了）',
        p.querySelectorAll('img').length === 0 && p.querySelectorAll('script').length === 0,
        'img=' + p.querySelectorAll('img').length + ' script=' + p.querySelectorAll('script').length);
  check('载荷以纯文本原样可见（是转义，不是被吞掉）',
        p.textContent.indexOf('<img src=x') >= 0, p.textContent.slice(0, 120));

  /* v1.9.0：名词库浮层已下线，这段 XSS 抽查随之删除（其余转义断言保留）。 */
  click(P().querySelector('[data-sjda-close]'));
}

console.log('\n=== 18q. 设定模板：全局存储 / 新聊天自动带入 / 绝不回写模板 ===');
{
  // 给假 ST 装一个全局存储桩（模拟 ST 的 accountStorage：账号级 KV，setItem 即视为已落盘）
  const store = new Map();
  const asImpl = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
  };
  ctx.accountStorage = asImpl;
  const TPLKEY = 'sjda_templates';
  const libOf = () => (store.has(TPLKEY) ? JSON.parse(store.get(TPLKEY)) : null);
  const newChat = (extra) => {
    Object.keys(meta).forEach((k) => delete meta[k]);
    if (extra) Object.assign(meta, extra);
    listeners[ctx.event_types.CHAT_CHANGED].forEach((f) => f());
  };
  parentWin.confirm = () => true;

  // —— 库里没有模板：行为与改造前**完全一致**（不该凭空多出东西）——
  toastLog.length = 0;
  newChat();
  check('无模板时：新聊天仍是「7 个默认分类 / 0 条」的骨架（行为不变）',
        JSON.parse(meta.sjda_base).cats.length === 7
        && JSON.parse(meta.sjda_base).cats.every((c) => c.items.length === 0),
        meta.sjda_base.slice(0, 70));

  // —— 存为模板 ——
  meta.sjda_base = JSON.stringify({ v: 1, nouns: ['雾港'], cats: [
    { id: 't1', name: '势力组织', items: [{ id: 't2', title: '荣耀协会', body: '把持码头' }] },
  ] });
  openCur();
  click(P().querySelector('[data-sjda-tpl]'));
  let sheet = P().querySelector('.sjda-sheet');
  check('「模板」浮层打开，写明关键保证（副本 / 不回写模板）',
        !!sheet && sheet.textContent.indexOf('副本') >= 0 && sheet.textContent.indexOf('不会') >= 0,
        sheet ? sheet.textContent.slice(0, 110) : '(没弹)');
  check('浮层显示当前用的是哪条全局存储通道', !!sheet && sheet.textContent.indexOf('accountStorage') >= 0);
  promptLog.length = 0; promptLog._next = '基础模板';
  click(sheet.querySelector('[data-sjda-tplsave="1"]'));
  check('「存为模板」后库里出现它',
        !!libOf() && libOf().list.length === 1 && libOf().list[0].name === '基础模板', JSON.stringify(libOf()).slice(0, 140));
  check('模板里带上了条目与更新时间',
        (libOf().list[0].base.cats || []).length > 0 && !!libOf().list[0].updatedAt);

  sheet = P().querySelector('.sjda-sheet');
  click(sheet.querySelector('[data-sjda-tpldef="基础模板"]'));
  check('可以设为「新聊天默认」', libOf().def === '基础模板', JSON.stringify(libOf().def));

  // —— 新聊天：自动带入副本（这就是"免导入"）——
  toastLog.length = 0;
  newChat();
  const auto = JSON.parse(meta.sjda_base);
  check('★ 新聊天自动带上了默认模板的内容（不用再导入）',
        auto.cats.length === 1 && auto.cats[0].name === '势力组织' && auto.cats[0].items[0].body === '把持码头',
        JSON.stringify(auto).slice(0, 110));
  check('自动带入时给出提示，并说明是副本',
        toastLog.some((t) => t[1].indexOf('设定模板') >= 0 && t[1].indexOf('不会影响模板') >= 0),
        JSON.stringify(toastLog.map((t) => t[1])));

  // —— ★ 核心保证：本聊天改了，模板一动不动 ——
  click(P().querySelector('[data-sjda-opencat="' + auto.cats[0].id + '"]'));
  click(P().querySelector('[data-sjda-edititem="' + auto.cats[0].items[0].id + '"]'));
  setVal(P().querySelector('[data-sjda-f-body]'), '把持码头（本聊天改过的版本）');
  click(P().querySelector('[data-sjda-saveitem]'));
  click(P().querySelector('[data-sjda-close]'));
  check('本聊天确实改了',
        JSON.parse(meta.sjda_base).cats[0].items[0].body === '把持码头（本聊天改过的版本）');
  check('★★ 模板库里那份**一字未变** —— 这就是"不会被单个聊天特化"的保证',
        libOf().list[0].base.cats[0].items[0].body === '把持码头',
        libOf().list[0].base.cats[0].items[0].body);

  // —— 再开一个新聊天：带的是模板原文，不是"上一个聊天改过的版本" ——
  newChat();
  check('★★ 下一个新聊天拿到的是**模板原文**，不是上一个聊天的特化版本',
        JSON.parse(meta.sjda_base).cats[0].items[0].body === '把持码头',
        JSON.parse(meta.sjda_base).cats[0].items[0].body);

  // —— 手动「套用」= 整体替换本聊天（模板仍不受影响）——
  meta.sjda_base = JSON.stringify({ v: 1, nouns: [], cats: [{ id: 'x1', name: '临时', items: [{ id: 'x2', title: 'X', body: 'Y' }] }] });
  openCur();
  click(P().querySelector('[data-sjda-tpl]'));
  click(P().querySelector('.sjda-sheet').querySelector('[data-sjda-tpluse="基础模板"]'));
  const used = JSON.parse(meta.sjda_base);
  check('手动「套用」= 整体替换本聊天',
        used.cats[0].name === '势力组织' && JSON.stringify(used).indexOf('临时') < 0, JSON.stringify(used).slice(0, 90));
  check('套用后模板仍然完好', libOf().list[0].base.cats[0].name === '势力组织');
  check('套用后浮层自动关闭（不用用户再点一次）', !P().querySelector('.sjda-sheet'));
  click(P().querySelector('[data-sjda-close]'));

  // —— 本聊天「别再自动套用」 ——
  newChat({ sjda_noauto: 1 });
  check('标记「别再自动套用」后，新聊天不会再被塞模板（回到默认分类骨架）',
        JSON.parse(meta.sjda_base).cats.length === 7, meta.sjda_base.slice(0, 60));

  // —— 改名 / 删除 ——
  openCur();
  click(P().querySelector('[data-sjda-tpl]'));
  promptLog.length = 0; promptLog._next = '基础模板v2';
  click(P().querySelector('.sjda-sheet').querySelector('[data-sjda-tplren="基础模板"]'));
  check('模板改名可用（默认指向跟着改）',
        libOf().list[0].name === '基础模板v2' && libOf().def === '基础模板v2', JSON.stringify(libOf()).slice(0, 110));
  click(P().querySelector('.sjda-sheet').querySelector('[data-sjda-tpldel="基础模板v2"]'));
  check('删除模板可用（只删模板，不动聊天设定）',
        libOf().list.length === 0 && libOf().def === '' && !!meta.sjda_base, JSON.stringify(libOf()));
  click(P().querySelector('[data-sjda-close]'));

  // —— 脏数据：库里内容破损 ——
  store.set(TPLKEY, '{这不是合法 JSON');
  openCur();
  click(P().querySelector('[data-sjda-tpl]'));
  check('模板库破损 → 当空库处理，不抛异常、不影响本聊天设定',
        P().querySelector('.sjda-sheet').textContent.indexOf('还没有基础模板') >= 0);
  click(P().querySelector('[data-sjda-sheetclose]'));
  click(P().querySelector('[data-sjda-close]'));

  // —— 通道回退：accountStorage 取不到 → extensionSettings ——
  const es = {};
  delete ctx.accountStorage;
  ctx.extensionSettings = es;
  ctx.saveSettingsDebounced = () => {};
  openCur();
  click(P().querySelector('[data-sjda-tpl]'));
  check('accountStorage 取不到时自动改走 extensionSettings（同样全局、同样自动落盘）',
        P().querySelector('.sjda-sheet').textContent.indexOf('extensionSettings') >= 0);
  click(P().querySelector('[data-sjda-sheetclose]'));
  click(P().querySelector('[data-sjda-close]'));

  // —— 两条通道都没有：如实说用不了 ——
  delete ctx.extensionSettings; delete ctx.saveSettingsDebounced;
  openCur();
  click(P().querySelector('[data-sjda-tpl]'));
  check('两条通道都没有 → 如实说明模板用不了（不影响本聊天原有能力）',
        P().querySelector('.sjda-sheet').textContent.indexOf('用不了') >= 0);
  click(P().querySelector('[data-sjda-sheetclose]'));
  click(P().querySelector('[data-sjda-close]'));

  ctx.accountStorage = asImpl;      // 还原，免得影响后面
}

console.log('\n=== 18r. 条目「停用」开关（手机端）===');
{
  meta.sjda_base = JSON.stringify({ v: 1, nouns: [], cats: [
    { id: 'o1', name: '人物', items: [
      { id: 'o2', title: '灰塔', body: '会长' },
      { id: 'o3', title: '路人', body: '不说话' },
    ] },
  ]});
  toastLog.length = 0;
  openCur();
  listeners[ctx.event_types.GENERATION_AFTER_COMMANDS].forEach((f) => f());
  const inj0 = injections['sjda_base'].value;
  check('停用前：两条都在注入里', inj0.indexOf('灰塔：会长') >= 0 && inj0.indexOf('路人：不说话') >= 0, inj0.slice(0, 80));

  click(P().querySelector('[data-sjda-opencat="o1"]'));
  const tgl = P().querySelector('[data-sjda-itemtoggle="o3"]');
  check('条目行有「开 / 关」开关，默认是「开」', !!tgl && tgl.textContent.trim() === '开', tgl ? tgl.textContent : '(没有)');
  click(tgl);
  toastLog.length = 0;
  const after = JSON.parse(meta.sjda_base);
  check('★ 点一下 → 停用写进数据（只给停用的写 on:false，启用的不受污染）',
        after.cats[0].items[1].on === false && !('on' in after.cats[0].items[0]),
        JSON.stringify(after.cats[0].items));
  check('★ 停用后注入里**不再有**这一条（标题与正文都没有）',
        injections['sjda_base'].value.indexOf('路人') < 0 && injections['sjda_base'].value.indexOf('不说话') < 0,
        injections['sjda_base'].value.slice(0, 80));
  check('但面板里仍看得到它（没被删），并标注「已停用」',
        !!P().querySelector('.sjda-item-off') && !!P().querySelector('.sjda-offbadge')
        && P().textContent.indexOf('路人') >= 0);
  check('表头能看出有几条停用（免得以为设定丢了）',
        P().querySelector('.sjda-secttitle').textContent.indexOf('1 条停用') >= 0,
        P().querySelector('.sjda-secttitle').textContent);
  check('开关本身变成「关」', P().querySelector('[data-sjda-itemtoggle="o3"]').textContent.trim() === '关');

  click(P().querySelector('[data-sjda-itemtoggle="o3"]'));
  check('★ 再点一下 → 恢复启用，且 on 字段被删掉（数据回到干净态）',
        !('on' in JSON.parse(meta.sjda_base).cats[0].items[1])
        && injections['sjda_base'].value.indexOf('路人：不说话') >= 0);
  check('恢复后页内标题不再显示停用数', P().querySelector('.sjda-secttitle').textContent.indexOf('条停用') < 0);

  click(P().querySelector('[data-sjda-itemtoggle="o3"]'));      // 再停用一次，验证能落盘
  click(P().querySelector('[data-sjda-close]'));
  listeners[ctx.event_types.CHAT_CHANGED].forEach((f) => f());  // 重新读同一条聊天
  check('停用状态能落盘并被重新读出（不是只活在内存里）',
        JSON.parse(meta.sjda_base).cats[0].items[1].on === false,
        meta.sjda_base.slice(0, 130));
  check('重读后注入依然跳过它', injections['sjda_base'].value.indexOf('路人') < 0);
}

console.log('\n=== 19. 卸载清理 ===');
{
  const h2 = { listeners: {}, injections: {} };
  // 直接用一个独立 harness 验证 teardown 清注入
  const meta2 = { sjda_base: JSON.stringify({ v: 1, cats: [{ id: 'a', name: 'N', items: [{ id: 'b', title: 'T', body: 'B' }] }] }) };
  const listeners2 = {}, inj2 = {};
  let pagehideCb = null;
  const ctx2 = {
    chatMetadata: meta2, chat: [],
    chatId: 'fake-chat-id', getCurrentChatId: () => 'fake-chat-id',
    event_types: { MESSAGE_RECEIVED: 'message_received', CHAT_CHANGED: 'chat_id_changed', CHAT_LOADED: 'chat_loaded', GENERATION_AFTER_COMMANDS: 'G', MESSAGE_SENT: 'message_sent' },
    extension_prompt_types: { NONE: -1, IN_CHAT: 1 },
    eventSource: { on(e, cb) { (listeners2[e] = listeners2[e] || []).push(cb); }, removeListener(e, cb) { if (listeners2[e]) listeners2[e] = listeners2[e].filter(x => x !== cb); } },
    setExtensionPrompt(k, v) { inj2[k] = v; },
    saveMetadata() {},
  };
  const sb = { SillyTavern: { getContext: () => ctx2 }, console };
  sb.window = sb; sb.globalThis = sb;
  sb.addEventListener = (ev, cb) => { if (ev === 'pagehide') pagehideCb = cb; };
  const f2 = new Function('globalThis','window','document','navigator','SillyTavern','console', SRC);
  f2(sb, sb, undefined, undefined, sb.SillyTavern, console);
  check('已注入非空', typeof inj2['sjda_base'] === 'string' && inj2['sjda_base'].includes('<world_auto>'));
  check('pagehide 钩子已注册', typeof pagehideCb === 'function');
  if (pagehideCb) pagehideCb();
  check('卸载后注入被清空', inj2['sjda_base'] === '', JSON.stringify(inj2['sjda_base']));
  check('卸载后监听被移除', !listeners2['message_received'] || listeners2['message_received'].length === 0);
}

/* v2.0：AI 完善（设定共建页 / 待审区 / 三种完善方式）已隐藏，
 * 对应的 23939 行测试一并移除 —— 入口不可达，断言只会变成噪声。
 * 恢复 AI_POLISH_ON 时从 git 历史（v1.14.1 之前）取回这一块。 */

console.log('\n=== 40. 当前设定页的工具行：模板 / 导入 / 导出 / 补齐分类（v1.9.0）===');
{
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '势力组织', items: [
    { id: 'i1', title: '天枢阁', body: '正道之首' }] }] });
  openCur();
  const head = P().querySelector('.sjda-head');
  check('★ 头部只剩 1 个常驻按钮（关闭）—— 副 API 是胶囊、不是按钮',
        head.querySelectorAll('.sjda-btn').length === 1,
        String(head.querySelectorAll('.sjda-btn').length));
  check('★★ ⋯ 菜单整块删除', !P().querySelector('[data-sjda-more]') && !P().querySelector('.sjda-moremenu'));

  const tools = ['tpl', 'import', 'export', 'restorecats'];
  check('★ 四个工具按钮都在「当前设定」页（以前埋在菜单里，要多点一次）',
        tools.every((k) => !!P().querySelector('[data-sjda-' + k + ']')),
        tools.filter((k) => !P().querySelector('[data-sjda-' + k + ']')).join(','));
  check('★ 工具行渲染在 body 内（跟着内容滚，不占常驻高度）',
        !!P().querySelector('[data-sjda-body] .sjda-toolrow'));
  check('★ 「＋ 新建分类」也在这一页', !!P().querySelector('[data-sjda-newcat]'));

  // 按钮真的还能用（不是只渲染）：补齐分类
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '我的私设', items: [] }] });
  openCur();
  toastLog.length = 0;
  click(P().querySelector('[data-sjda-restorecats]'));
  check('★ 「补齐分类」按钮生效', JSON.parse(meta.sjda_base).cats.length === 8,
        String(JSON.parse(meta.sjda_base).cats.length));

  // v2.0：设定共建页已隐藏 → 工具行只在「当前设定」页存在这件事，改成断言"页不存在"
  check('★★ 设定共建页已隐藏（工具行归属问题不再存在）',
        !P().querySelector('[data-sjda-tab="build"]'));
}

/* v2.0：AI 完善（设定共建页 / 待审区 / 三种完善方式）已隐藏，
 * 对应的 1427 行测试一并移除 —— 入口不可达，断言只会变成噪声。
 * 恢复 AI_POLISH_ON 时从 git 历史（v1.14.1 之前）取回这一块。 */

/* v2.0：43/44 两节测的是「设定共建页里的副 API 执行链」（点名 → 输入框 → 跑 generate → 待审区）。
 * 那一页已隐藏，整段移除。副 API 的**配置浮层**仍可用，见下一节。
 * 恢复 AI_POLISH_ON 时从 git 历史取回。 */

/* v2.0：43/44 两节测的是「设定共建页里的副 API 执行链」。
 * 2026-12-02 副 API 整体下线 → 43/44 两节一并删除（配置浮层也不存在了）。 */

console.log('\n=== 45. 滚动位置：就地更新不跳顶，换屏才回顶（v1.9.1）===');
{
  /* 真机病：点条目旁的「⋯」/ 点收起 / 点展开分类 → 整页弹回顶部。
   * 根因是 rerender() 里 `holder.innerHTML = ...` 把 .sjda-body-wrap 换成新节点，
   * 新节点 scrollTop 天然是 0。
   *
   * ⚠️ jsdom 里 scrollTop 永远读回 0（无布局，setter 会夹到 0），
   * 所以这一节把 Element.prototype.scrollTop 临时换成普通属性。测完必须还原，
   * 否则后面所有用例的滚动语义都被改掉（虽然目前没有别的用例依赖它）。
   * 只在本节内生效，是刻意为之：桩住的语义越窄，误报越少。 */
  const proto = parentWin.Element.prototype;
  const desc = Object.getOwnPropertyDescriptor(proto, 'scrollTop');
  Object.defineProperty(proto, 'scrollTop', {
    configurable: true,
    get() { return this.__st || 0; },
    set(v) { this.__st = Number(v) || 0; },
  });

  try {
    const oc = P() && P().querySelector('[data-sjda-close]');
    if (oc) click(oc);
    meta.sjda_base = JSON.stringify({ v: 1, cats: [{
      id: 'c1', name: '人物', items: [
        { id: 'i1', title: '甲', body: '甲的正文' },
        { id: 'i2', title: '乙', body: '乙的正文' },
        { id: 'i3', title: '丙', body: '丙的正文' },
      ],
    }] });
    delete meta.sjda_pending;
    delete meta.sjda_req_draft;
    openCur();

    const wrap = () => P().querySelector('.sjda-body-wrap');
    /* ⚠️ UI.catOpen 是**跨面板保留**的（关面板不清展开态，这是有意的）。
     * 前面几节用过 c1，所以这里必须先把状态归一成"收起"，否则第一下点击是收起、
     * 条目卡随之消失，后面全崩。 */
    if (P().querySelector('.sjda-catrow-open')) click(P().querySelector('[data-sjda-opencat]'));
    check('前置：分类先收起（展开态会跨面板保留，不能假设是空的）',
          !P().querySelector('.sjda-catrow-open'));
    // 展开分类（这次点击本身也该保住位置：它是最常被抱怨的那个）
    wrap().scrollTop = 300;
    click(P().querySelector('[data-sjda-opencat]'));
    check('★★ 展开分类不跳顶（滚动位置原样保留）', wrap().scrollTop === 300, String(wrap().scrollTop));
    check('★ 展开确实生效（分类已打开）', !!P().querySelector('.sjda-catrow-open'));

    // 点条目旁的「⋯」→ 展开该条全文
    wrap().scrollTop = 420;
    click(P().querySelector('[data-sjda-itemexpand]'));
    check('★★ 点条目「⋯」展开不跳顶', wrap().scrollTop === 420, String(wrap().scrollTop));
    check('★ 展开确实生效（卡片带 sjda-item-open）', !!P().querySelector('.sjda-item-open'));

    // 再点一次 → 收起，同样不该跳
    wrap().scrollTop = 520;
    click(P().querySelector('[data-sjda-itemexpand]'));
    check('★★ 点「收起」也不跳顶', wrap().scrollTop === 520, String(wrap().scrollTop));

    // 开关条目 / 排序：都是就地更新，同样保持
    wrap().scrollTop = 260;
    click(P().querySelector('[data-sjda-itemtoggle]'));
    check('★ 开关条目（停用/启用）不跳顶', wrap().scrollTop === 260, String(wrap().scrollTop));
    wrap().scrollTop = 275;
    click(P().querySelector('[data-sjda-itemdown]'));
    check('★ 条目上移/下移不跳顶', wrap().scrollTop === 275, String(wrap().scrollTop));

    /* 换屏必须回顶 —— 否则从编辑页返回时停在"上一次列表的中间"，
     * 用户会以为列表被截断了。 */
    wrap().scrollTop = 480;
    click(P().querySelector('[data-sjda-edititem]'));
    check('★★ 进编辑页是换屏 → 回到顶部', wrap().scrollTop === 0, String(wrap().scrollTop));
    check('★ 确实在编辑页', !!P().querySelector('[data-sjda-f-title]'));

    wrap().scrollTop = 350;          // 编辑页里滚了一段，再返回
    click(P().querySelector('[data-sjda-canceledit]'));
    check('★★ 返回总览也是换屏 → 回到顶部', wrap().scrollTop === 0, String(wrap().scrollTop));

    wrap().scrollTop = 390;
    click(P().querySelector('[data-sjda-tab="inj"]'));   // v2.0：build 已隐藏，用「当前注入」验证同样的契约
    check('★★ 切 tab 回顶（新页面从头上看）', wrap().scrollTop === 0, String(wrap().scrollTop));
  } finally {
    if (desc) Object.defineProperty(proto, 'scrollTop', desc);
    else delete proto.scrollTop;
  }

  delete meta.sjda_req_draft;
  ctx.chat = [{ is_user: true, mes: '开始' }];
}

console.log('\n=== 46. 入口：魔棒菜单项（v1.10.0）===');
{
  /* 这一节必须用**独立环境**：入口走哪条路由"宿主有没有 #extensionsMenu"决定，
   * 主 harness 只有一个 parentWin，测不了两种。
   * 结构与真机一致：菜单里酒馆助手自己会建一个 `.extension_container` 容器。 */
  const build = (withMenu, withReplace) => {
    const pDom = new JSDOM(withMenu
      ? '<!doctype html><html><body>'
        + '<div id="extensionsMenu"><div class="extension_container">'
        + '<div class="list-group-item flex-container flexGap5 interactable"><span>变量管理器</span></div>'
        + '</div></div>'
        + '<div id="extensionsMenuButton"></div>'
        + '</body></html>'
      : '<!doctype html><html><body></body></html>');
    const pw = pDom.window;
    const iDom = new JSDOM('<!doctype html><html><body id="scripthost"></body></html>');
    const iw = iDom.window;
    Object.defineProperty(iw, 'parent', { value: pw, configurable: true });
    const m = {};
    const c2 = {
      chatMetadata: m, getCurrentChatId: () => 'c1',
      chat: [{ is_user: true, mes: '开始' }],
      event_types: { MESSAGE_RECEIVED: 'message_received', MESSAGE_SWIPED: 'message_swiped',
        CHAT_CHANGED: 'chat_id_changed', CHAT_LOADED: 'chat_loaded', GENERATION_AFTER_COMMANDS: 'G', MESSAGE_SENT: 'message_sent' },
      extension_prompt_types: { NONE: -1, IN_CHAT: 1, BEFORE_PROMPT: 2 },
      eventSource: { on() {}, removeListener() {} },
      setExtensionPrompt() {}, saveMetadata() {},
    };
    const calls = { append: [], replace: [] };
    const handlers = {};
    pw.toastr = { info() {}, success() {}, warning() {}, error() {} };
    pw.prompt = () => 'x'; pw.confirm = () => true;
    const sb = {
      SillyTavern: { getContext: () => c2 }, console,
      window: iw, document: iw.document, navigator: iw.navigator,
      appendInexistentScriptButtons: (b) => calls.append.push(b),
      eventOnButton: (n, cb) => { handlers[n] = cb; },
    };
    if (withReplace) sb.replaceScriptButtons = (b) => calls.replace.push(b);
    sb.globalThis = sb; sb.addEventListener = () => {};
    const argNames = ['globalThis','window','document','navigator','SillyTavern','console',
      'appendInexistentScriptButtons','eventOnButton'];
    const argVals = [sb, iw, iw.document, iw.navigator, sb.SillyTavern, console,
      sb.appendInexistentScriptButtons, sb.eventOnButton];
    if (withReplace) { argNames.push('replaceScriptButtons'); argVals.push(sb.replaceScriptButtons); }
    new Function(...argNames, SRC)(...argVals);
    return { pw, calls, handlers };
  };

  // ① 宿主有魔棒菜单 → 注入成功，顶栏按钮隐藏
  {
    const h = build(true, true);
    const item = h.pw.document.getElementById('sjda-ext-menu-item');
    check('★ 魔棒菜单里出现「编辑世界基底（自动）」', !!item);
    check('项的文字就是按钮名', item && /编辑世界基底（自动）/.test(item.textContent), item && item.textContent);
    check('★★ 结构与酒馆助手自己那几项一致（list-group-item + interactable）',
          item && /list-group-item/.test(item.className) && /interactable/.test(item.className),
          item && item.className);
    check('★ 图标用 ST 的菜单图标类（主题换色/尺寸自动跟随）',
          item && !!item.querySelector('.extensionsMenuExtensionButton'));
    /* v2.6.5：不再复用别人的 .extension_container（那个可能是别家插件的入口），
     * 改用我们自己的 #sjda-ext-menu-wrap，直接挂在菜单下。 */
    check('★ 挂在自己的容器里（#sjda-ext-menu-wrap，菜单的直接子节点）',
          item && item.parentNode && item.parentNode.id === 'sjda-ext-menu-wrap'
          && item.parentNode.parentNode === h.pw.document.getElementById('extensionsMenu'),
          item && item.parentNode && item.parentNode.id);
    check('★ 菜单里原有项没被清掉（变量管理器还在）',
          /变量管理器/.test(h.pw.document.getElementById('extensionsMenu').textContent));
    /* v2.6.4：菜单可用时**只留魔棒一个入口** —— 连脚本按钮都不注册。
     * 也不再调用 replaceScriptButtons（它会整份替换、清空别人的按钮）。 */
    check('★★ 菜单可用时根本不注册脚本按钮（只留魔棒，不出现两个入口）',
          h.calls.append.length === 0, JSON.stringify(h.calls.append));
    check('★★ 从不调用 replaceScriptButtons（它会整份替换、清空别人的按钮）',
          h.calls.replace.length === 0,
          JSON.stringify(h.calls.replace));

    // 点菜单项 → 面板打开
    item.dispatchEvent(new h.pw.MouseEvent('click', { bubbles: true }));
    check('★★ 点菜单项能打开面板', !!h.pw.document.getElementById('sjda-panel'));
    const closeBtn = h.pw.document.querySelector('#sjda-panel [data-sjda-close]');
    if (closeBtn) closeBtn.dispatchEvent(new h.pw.MouseEvent('click', { bubbles: true }));
  }

  // ② 宿主没有魔棒菜单（老 ST / 结构变了）→ 兜底到顶栏按钮
  {
    const h = build(false, true);
    check('★ 没有魔棒菜单时不注入（不凭空造一个）',
          !h.pw.document.getElementById('sjda-ext-menu-item'));
    check('★★ 退回顶栏按钮：visible:true（绝不出现"没有任何入口"）',
          h.calls.append.length > 0 && h.calls.append[h.calls.append.length - 1][0].visible === true,
          JSON.stringify(h.calls.append));
    check('★ 兜底时不去 replace（那会把唯一的入口也藏掉）',
          h.calls.replace.length === 0, JSON.stringify(h.calls.replace));
    check('★ 兜底时按钮点击仍能开面板（path 没断）',
          typeof h.handlers['编辑世界基底（自动）'] === 'function');
  }

  // ③ 旧版酒馆助手没有 replaceScriptButtons → 保留按钮，不报错
  {
    const h = build(true, false);
    check('★ 没有 replaceScriptButtons 时也照样注入菜单项',
          !!h.pw.document.getElementById('sjda-ext-menu-item'));
    check('★ 菜单可用时同样**不注册**按钮（与有没有 replaceScriptButtons 无关）',
          h.calls.append.length === 0, JSON.stringify(h.calls.append));
    check('★ 全程没有 replace 调用', h.calls.replace.length === 0);
  }
}

/* v2.0：AI 完善（设定共建页 / 待审区 / 三种完善方式）已隐藏，
 * 对应的 7451 行测试一并移除 —— 入口不可达，断言只会变成噪声。
 * 恢复 AI_POLISH_ON 时从 git 历史（v1.14.1 之前）取回这一块。 */

console.log('\n=== 48. 人物关系（v1.14：跟随端点 + 条目内添加）===');
{
  /* 新的三条契约：
   *   ① 关系**不再自己触发**（没有 trigger/sticky），只跟着两端条目走；
   *   ② 两端都在 → **只挂一次**；挂到文档顺序靠前的那个；
   *   ③ 注入形态是端点条目下的一行「关系：对方（称谓）」，不再有【人物关系】块。 */
  const kv = {};
  ctx.accountStorage = {
    getItem: (k) => (k in kv ? kv[k] : null),
    setItem: (k, v) => { kv[k] = String(v); },
  };
  const oc = P() && P().querySelector('[data-sjda-close]');
  if (oc) click(oc);
  const baseObj = (items) => ({ v: 1, cats: [{ id: 'p1', name: '人物', items: items }] });
  const SET = (o) => { meta.sjda_base = JSON.stringify(o); };
  SET(baseObj([
    { id: 'i1', title: '老陈', body: '书店老板。', trigger: ['老陈'], sticky: 2 },
    { id: 'i2', title: '白鹭', body: '阁主。', trigger: ['白鹭'], sticky: 2 },
  ]));
  delete meta.sjda_hits;
  delete meta.sjda_settings;
  ctx.chat = [{ is_user: true, mes: '开始' }];

  const sheet = () => parentWin.document.querySelector('#sjda-panel .sjda-sheet');
  const runInject = () => {
    (listeners['G'] || []).forEach((f) => f());
    return String((injections['sjda_base'] || {}).value || '');
  };
  const relOf = () => {
    const b = JSON.parse(meta.sjda_base);
    const c = (b.cats || []).find((x) => x.name === '人物关系');
    return c ? c.items : [];
  };
  const pickB = (id) => {
    let el = sheet().querySelector('[data-sjda-relpickitem="' + id + '"]');
    if (!el) {
      const btn = sheet().querySelector('[data-sjda-relpick="b"]');
      if (btn) click(btn);
      el = sheet().querySelector('[data-sjda-relpickitem="' + id + '"]');
    }
    if (el) click(el);
  };
  const pickType = (val, cat) => {
    if (!sheet().querySelector('[data-sjda-reltypelist]')) click(sheet().querySelector('[data-sjda-relpick="type"]'));
    if (cat) {
      const c = sheet().querySelector('[data-sjda-reltypecat="' + cat + '"]');
      if (c) click(c);
    }
    const el = sheet().querySelector('[data-sjda-reltypepick="' + val + '"]');
    if (el) click(el);
  };
  const openItemEdit = (id) => {
    openCur();
    if (!P().querySelector('[data-sjda-edititem="' + id + '"]')) {
      const h = P().querySelector('[data-sjda-opencat]');
      if (h) click(h);
    }
    click(P().querySelector('[data-sjda-edititem="' + id + '"]'));
  };
  const closeSheet = () => { const b = sheet() && sheet().querySelector('[data-sjda-sheetclose]'); if (b) click(b); };

  // —— ① 入口在条目编辑页；A 固定为当前条目 ——
  openCur();
  check('★ 「当前设定」页头仍有「关系」总览入口', !!P().querySelector('[data-sjda-rels]'));
  openItemEdit('i1');
  check('★★ 条目编辑页有「关系」区', /关系/.test(P().textContent) && !!P().querySelector('[data-sjda-reladd]'));
  click(P().querySelector('[data-sjda-reladd]'));
  check('打开添加关系浮层', !!sheet());
  check('★★ A 固定为当前条目（静态行，没有 A 选择器）',
        !!sheet().querySelector('.sjda-pickbtn-static') && !sheet().querySelector('[data-sjda-relpick="a"]'));
  check('★ A 行显示的就是「老陈」', /老陈/.test(sheet().querySelector('.sjda-pickbtn-static').textContent),
        sheet().querySelector('.sjda-pickbtn-static').textContent);
  click(sheet().querySelector('[data-sjda-relpick="b"]'));
  check('★★ 选 B 的列表里没有自己（不能和自己配关系）',
        !sheet().querySelector('[data-sjda-relpickitem="i1"]')
        && sheet().querySelectorAll('[data-sjda-relpickitem]').length === 1,
        String(sheet().querySelectorAll('[data-sjda-relpickitem]').length));
  pickB('i2');
  pickType('老师/学生', '社会');
  check('★ 选完类型立刻显示两句称谓',
        /老陈 是 白鹭 的老师/.test(sheet().textContent) && /白鹭 是 老陈 的学生/.test(sheet().textContent),
        sheet().textContent.slice(0, 160));
  click(sheet().querySelector('[data-sjda-relsave]'));

  const rel1 = relOf()[0];
  check('★★ 自动建「人物关系」分类并生成条目', !!rel1, JSON.stringify(relOf().map((x) => x.title)));
  /* v2.6.2：标题带上称谓 —— 同一对之间可以有多条关系（同学 + 恋人），
   * 只写「A ↔ B」的话列表里两行长得一模一样。 */
  check('★★ 标题自动生成「A ↔ B（称谓）」', rel1 && rel1.title === '老陈 ↔ 白鹭（老师/学生）', rel1 && rel1.title);
  check('★★ rel 标记带两端 id + 两个称谓',
        rel1 && rel1.rel && rel1.rel.a === 'i1' && rel1.rel.b === 'i2'
        && rel1.rel.ab === '老师' && rel1.rel.ba === '学生',
        rel1 && JSON.stringify(rel1.rel));
  check('★★ 关系不再写 trigger/sticky/body（没有自己的激活机制）',
        rel1 && rel1.trigger === undefined && rel1.sticky === undefined && !rel1.body,
        rel1 && JSON.stringify(rel1));
  check('★★ 保存后回到条目编辑页（不是回关系列表）', !sheet() && !!P().querySelector('[data-sjda-reladd]'));
  check('★ 条目页的关系区显示「白鹭 · 学生」',
        /白鹭/.test(P().textContent) && /学生/.test(P().textContent), P().textContent.slice(-260));

  // —— ② 激活跟随端点 ——
  ctx.chat = [{ is_user: true, mes: '开始' }];
  delete meta.sjda_hits;
  check('★★ 两端都没提 → 关系不注入', !runInject().includes('关系：'), runInject().slice(0, 200));

  ctx.chat = [{ is_user: true, mes: '开始' }, { is_user: false, mes: '老陈推门进来。' }];
  delete meta.sjda_hits;
  let inj = runInject();
  check('★★ 只提 A（老陈）→ 关系挂在老陈下面',
        inj.includes('老陈：书店老板。') && inj.includes('  关系：白鹭（学生）'), inj.slice(0, 240));
  check('★★ 不再有【人物关系】独立块', !inj.includes('【人物关系】') && !inj.includes('老陈 ↔ 白鹭'), inj.slice(0, 240));

  ctx.chat = [{ is_user: true, mes: '开始' }, { is_user: false, mes: '白鹭站在阁楼上。' }];
  delete meta.sjda_hits;
  inj = runInject();
  check('★★ 只提 B（白鹭）→ 关系挂在白鹭下面，称谓取「老陈（老师）」',
        inj.includes('  关系：老陈（老师）'), inj.slice(0, 240));

  ctx.chat = [{ is_user: true, mes: '开始' }, { is_user: false, mes: '老陈抬头看见白鹭。' }];
  delete meta.sjda_hits;
  inj = runInject();
  /* v2.6.9：单边挂（用户 11-17 明确"单边挂其实没事"）。
   * 要守的是"别整条消失"——那由配额轮流分配负责（见 test-bugfix-268）。 */
  check('★★★ 两端都激活 → 只出现一次', (inj.match(/关系：/g) || []).length === 1, inj.slice(0, 260));
  check('★ 且挂在文档顺序靠前的老陈下面', inj.includes('  关系：白鹭（学生）'), inj.slice(0, 260));

  // —— ③ 关系不出现在分类列表 / 搜索 ——
  openCur();
  check('★★ 分类列表里没有「人物关系」',
        !/人物关系/.test(P().querySelector('.sjda-cards').textContent),
        P().querySelector('.sjda-cards').textContent.slice(0, 120));

  // —— ④ 配额：同时带出很多条时按上限截断（按端点最近提到优先） ——
  {
    // 加一条常驻的 i4 + 老陈↔城防军（成员/所属组织）
    openItemEdit('i1');
    click(P().querySelector('[data-sjda-reladd]'));
    // 先把 i4 塞进 base（浮层打开时它已经读过 base 了，所以关掉重开）
    closeSheet();
    const b4 = JSON.parse(meta.sjda_base);
    b4.cats[0].items.push({ id: 'i4', title: '城防军', body: '掌管城门。' });
    SET(b4);
    openItemEdit('i1');
    click(P().querySelector('[data-sjda-reladd]'));
    pickB('i4');
    pickType('成员/所属组织', '组织');
    click(sheet().querySelector('[data-sjda-relsave]'));
    check('第二条关系已建立', relOf().length === 2, String(relOf().length));

    /* v2.9.0：关系上限整个删掉了 —— 以前会截断的地方，现在两条都要在。 */
    Object.assign(kv, { sjda_settings: JSON.stringify({ v: 1, relCap: 1 }) });   // 故意留着旧上限
    ctx.chat = [{ is_user: true, mes: '开始' }, { is_user: false, mes: '老陈看着白鹭。' }];
    delete meta.sjda_hits;
    inj = runInject();
    check('★★ 即使旧设置里写着 relCap:1，两条关系照样都带出（上限已删，不读旧值）',
      (inj.match(/关系：/g) || []).length === 2, inj.slice(0, 260));
    check('★ 城防军那条关系也在（关系行里能看到）',
      /关系：[^\n]*城防军/.test(inj), inj.slice(0, 260));
    check('★ 普通条目的注入不受影响', inj.includes('老陈：书店老板。'));
  }

  // —— ⑤ 端点被删 → 关系不生效 ——
  {
    const bd = JSON.parse(meta.sjda_base);
    bd.cats[0].items = bd.cats[0].items.filter((x) => x.id !== 'i2');
    SET(bd);
    ctx.chat = [{ is_user: true, mes: '开始' }, { is_user: false, mes: '老陈推门进来。' }];
    delete meta.sjda_hits;
    inj = runInject();
    check('★★★ 对方被删 → 不再按旧名字注入', !inj.includes('白鹭'), inj.slice(0, 220));
    openCur();
    click(P().querySelector('[data-sjda-rels]'));
    check('★ 总览标「对方已删除 · 不生效」', /对方已删除/.test(sheet().textContent),
          sheet().textContent.slice(0, 200));
    closeSheet();
  }

  // —— ⑥ 停用关系 → 不生效（数据保留） ——
  {
    const bo = JSON.parse(meta.sjda_base);
    const rc = bo.cats.find((c) => c.name === '人物关系');
    rc.items[0].on = false;
    SET(bo);
    ctx.chat = [{ is_user: true, mes: '开始' }, { is_user: false, mes: '老陈推门进来。' }];
    delete meta.sjda_hits;
    check('★ 停用的关系不带出', !runInject().includes('白鹭'), runInject().slice(0, 200));
    check('★ 数据仍在（只是不生效）', /白鹭/.test(JSON.stringify(JSON.parse(meta.sjda_base))));
    rc.items[0].on = undefined; delete rc.items[0].on;
    SET(bo);
  }

  // —— ⑦ 从条目改关系：当前条目是 B 时自动换向，A 仍固定 ——
  {
    // ⑤ 删掉的 i2 先放回来（后面要用它验证“当前条目是 B”的换向）
    const br = JSON.parse(meta.sjda_base);
    if (!br.cats[0].items.some((x) => x.id === 'i2')) {
      br.cats[0].items.push({ id: 'i2', title: '白鹭', body: '阁主。', trigger: ['白鹭'], sticky: 2 });
      SET(br);
    }
    openItemEdit('i2');
    check('★ 白鹭的条目页能看到「老陈 · 老师」',
          /老陈/.test(P().textContent) && /老师/.test(P().textContent), P().textContent.slice(-240));
    click(P().querySelector('[data-sjda-itemreledge]'));
    check('★★ 改关系时 A 也固定为当前条目（白鹭）',
          /白鹭/.test(sheet().querySelector('.sjda-pickbtn-static').textContent),
          sheet().querySelector('.sjda-pickbtn-static').textContent);
    click(sheet().querySelector('[data-sjda-relsave]'));
    const rr = relOf().find((x) => x.rel.a === 'i2' && x.rel.b === 'i1');
    check('★★ 两端自动对调，称谓跟着换（语义不变）',
          !!rr && rr.rel.ab === '学生' && rr.rel.ba === '老师', rr && JSON.stringify(rr.rel));
    ctx.chat = [{ is_user: true, mes: '开始' }, { is_user: false, mes: '老陈推门进来。' }];
    delete meta.sjda_hits;
    check('★ 换向后再注入，显示仍是「白鹭（学生）」',
          runInject().includes('关系：白鹭（学生）'), runInject().slice(0, 220));
  }

  // —— ⑧ 总览：只做看/改/停/删，没有新建入口 ——
  {
    openCur();
    click(P().querySelector('[data-sjda-rels]'));
    check('★★ 总览里没有「新建关系」按钮（新增只在条目里）',
          !sheet().querySelector('[data-sjda-relnew]'));
    check('★ 总览有 改 / 停用 / 删 三个动作',
          !!sheet().querySelector('[data-sjda-reledit]')
          && !!sheet().querySelector('[data-sjda-reltoggle]')
          && !!sheet().querySelector('[data-sjda-reldel]'));
    closeSheet();
  }

  // —— ⑨ 从条目删关系 ——
  {
    openItemEdit('i2');
    const before = relOf().length;
    const del = P().querySelector('[data-sjda-itemreldel]');
    check('★ 条目页有关系「删」按钮', !!del);
    click(del);
    check('★★ 删除后条目页立刻少一条', relOf().length === before - 1, String(relOf().length));
  }

  // —— ⑩ 旧字段清理：老关系带的 trigger/sticky/body 会被 syncRels 清掉 ——
  {
    SET({ v: 1, cats: [
      { id: 'q1', name: '人物', items: [
        { id: 'q2', title: '甲', body: '甲。' },
        { id: 'q3', title: '乙', body: '乙。' },
      ] },
      { id: 'q4', name: '人物关系', items: [
        { id: 'q5', title: '甲 ↔ 乙', body: '甲 是 乙 的老师。', trigger: ['甲', '乙'], sticky: 3,
          rel: { a: 'q2', b: 'q3', ab: '老师', ba: '学生' } },
      ] },
    ] });
    openCur();
    const q5 = JSON.parse(meta.sjda_base).cats.find((c) => c.name === '人物关系').items[0];
    check('★★ 旧 trigger/sticky/body 被清掉', q5.trigger === undefined && q5.sticky === undefined && !q5.body,
          JSON.stringify(q5));
    check('★ 标题保留（总览里认人用）', q5.title === '甲 ↔ 乙（老师/学生）', q5.title);
  }

  // —— ⑪ 旧格式关系（没有 ab/ba）→ 读取时清掉 ——
  {
    SET({ v: 1, cats: [{ id: 'c9', name: '人物关系', items: [
      { id: 'r9', title: '甲 ↔ 乙', body: '一句旧描述', trigger: ['甲', '乙'], rel: { a: 'x', b: 'y' } },
    ] }] });
    const oldCid = ctx.getCurrentChatId;
    ctx.getCurrentChatId = () => 'another-chat';
    openCur();
    const after = JSON.parse(meta.sjda_base);
    check('★★ 旧格式关系被清掉（不做兼容转换）',
          !(after.cats || []).some((c) => (c.items || []).some((x) => x.rel)),
          JSON.stringify(after.cats));
    check('★ 空的「人物关系」分类一起消失', (after.cats || []).length === 0,
          JSON.stringify((after.cats || []).map((c) => c.name)));
    ctx.getCurrentChatId = oldCid;
    if (P()) click(P().querySelector('[data-sjda-close]'));
  }

  // —— ⑫ 导出 → 导入：关系不退化 ——
  {
    SET({ v: 1, cats: [
      { id: 'e1', name: '人物', items: [{ id: 'e2', title: '老陈', body: '书店老板。' }] },
      { id: 'e3', name: '势力组织', items: [{ id: 'e4', title: '城防军', body: '掌管城门。' }] },
      { id: 'e5', name: '人物关系', items: [{ id: 'e6', title: '老陈 ↔ 城防军',
        rel: { a: 'e2', b: 'e4', ab: '成员', ba: '所属组织' } }] },
    ] });
    openCur();
    click(P().querySelector('[data-sjda-export]'));
    const txt = P().querySelector('[data-sjda-exporttext]').value;
    check('★ 导出文本带上关系字段', /"关系"/.test(txt) && /甲称/.test(txt), txt.slice(0, 140));
    click(P().querySelector('.sjda-sheet [data-sjda-sheetclose]'));
    click(P().querySelector('[data-sjda-import]'));
    setVal(P().querySelector('.sjda-sheet [data-sjda-importtext]'), txt);
    click(P().querySelector('.sjda-sheet [data-sjda-sheetok]'));
    const b2 = JSON.parse(meta.sjda_base);
    const rel2 = (b2.cats || []).reduce((a, c) => a.concat(c.items || []), []).find((x) => x.rel);
    check('★★ 导出再导入：关系仍是关系（按分类+标题回填 id）', !!rel2,
          JSON.stringify((b2.cats || []).map((c) => c.name)));
    check('★ 两端指向新 id，称谓不变',
          !!rel2 && rel2.rel.a !== 'e2' && rel2.rel.ab === '成员' && rel2.rel.ba === '所属组织',
          rel2 && JSON.stringify(rel2.rel));
  }

  // —— ⑬ 类型库仍然可用（两步选择） ——
  {
    openCur();
    click(P().querySelector('[data-sjda-settings]'));
    click(sheet().querySelector('[data-sjda-reltypes]'));
    click(sheet().querySelector('[data-sjda-rtadd]'));
    setVal(sheet().querySelector('[data-sjda-rtg]'), '门派');
    setVal(sheet().querySelector('[data-sjda-rta]'), '同门师兄');
    setVal(sheet().querySelector('[data-sjda-rtb]'), '同门师弟');
    click(sheet().querySelector('[data-sjda-rtsave]'));
    check('★★ 自建类型写进全局', /同门师兄/.test(kv.sjda_reltypes || ''), kv.sjda_reltypes);
    check('★ 自建类型带着分组出现在库里', /门派/.test(sheet().textContent));
    closeSheet();
  }

  delete meta.sjda_hits;
  delete meta.sjda_settings;
  delete ctx.accountStorage;
  ctx.chat = [{ is_user: true, mes: '开始' }];
  const oc2 = P() && P().querySelector('[data-sjda-close]');
  if (oc2) click(oc2);
}

console.log('\n=== 49. 反馈页 = AI 提问箱（2026-12-02 重构）===');
{
  const oc = P() && P().querySelector('[data-sjda-close]');
  if (oc) click(oc);
  meta.sjda_base = JSON.stringify({ v: 1, cats: [
    { id: 'f1', name: '人物', items: [
      { id: 'f2', title: '老陈', body: '退役士兵，在码头看夜。' },
      { id: 'f3', title: '白鹭', body: '阁主。' },
    ] },
  ] });
  delete meta.sjda_feedback;
  delete meta.sjda_hits;
  ctx.chat = [{ is_user: true, mes: '开始' }, { is_user: false, mes: '老陈推门进来，抖了抖伞。' }];

  const fbTab = () => P().querySelector('[data-sjda-tab="fb"]');
  openCur();
  check('★ 导航有「反馈」页', !!fbTab());
  click(fbTab());

  check('★★ 空态说人话（AI 提问箱，不是白屏）',
    /没有待裁决的问题/.test(P().textContent) && /提问箱/.test(P().textContent),
    P().textContent.slice(0, 120));
  check('★★ 副 API 时代的「跑一次评价」已不存在', !P().querySelector('[data-sjda-fbrun]'));

  /* 预置两条：一条指向既有条目（? 行），一条没有 itemId（题目本身待建） */
  meta.sjda_feedback = JSON.stringify({ v: 1, at: 2, runs: 0, items: [
    { id: 'q1', kind: '问', cat: '人物', title: '老陈', itemId: 'f2', problem: '他到底知不知道船被扣了？', advice: '', floor: '', state: 'open', at: 2 },
    { id: 'q2', kind: '问', cat: '势力组织', title: '码头帮', itemId: '', problem: '要建条目吗？正文三次提到但没有设定。', advice: '', floor: '', state: 'open', at: 2 },
  ] });
  click(P().querySelector('[data-sjda-tab="cur"]'));
  click(fbTab());
  check('★★ 预置的两条都渲染出来', /船被扣/.test(P().textContent) && /码头帮/.test(P().textContent),
    P().textContent.slice(0, 220));
  check('★ 导航徽章显示待裁决数', /2/.test(fbTab().textContent), fbTab().textContent);
  check('★★ 卡面上没有「照建议改」（没有副 API 了）', !P().querySelector('[data-sjda-fbfix]'));

  /* 去这条 */
  click(P().querySelector('[data-sjda-fbgoto]'));
  check('★★ 「去这条」→ 直接进这一条的编辑页',
    !!P().querySelector('[data-sjda-f-title]')
    && P().querySelector('[data-sjda-f-title]').value === '老陈',
    P().querySelector('[data-sjda-f-title]') && P().querySelector('[data-sjda-f-title]').value);
  click(P().querySelector('[data-sjda-canceledit]'));

  /* 忽略 */
  click(fbTab());
  const ignBtns = P().querySelectorAll('[data-sjda-fbignore]');
  click(ignBtns[1]);
  const st1 = JSON.parse(meta.sjda_feedback).items.find((x) => x.id === 'q2');
  check('★★ 点「忽略」→ 状态变 ignored', st1.state === 'ignored', st1.state);

  /* 已处理 */
  const doneBtns = P().querySelectorAll('[data-sjda-fbdone]');
  click(doneBtns[0]);
  const st2 = JSON.parse(meta.sjda_feedback).items.find((x) => x.id === 'q1');
  check('★★ 点「已处理」→ 状态变 done', st2.state === 'done', st2.state);
  check('★ 全部裁决完 → 回到空态', /没有待裁决的问题/.test(P().textContent), P().textContent.slice(0, 120));

  /* 折叠区 */
  check('★ 历史区显示「已处理 N 条 · 已忽略 N 条」',
    /已处理 1 条/.test(P().textContent) && /已忽略 1 条/.test(P().textContent),
    P().textContent.slice(-160));
  click(P().querySelector('[data-sjda-fbmore]'));
  check('★★ 展开后能看到裁决过的内容', /船被扣/.test(P().textContent) && /码头帮/.test(P().textContent));

  delete meta.sjda_feedback;
  delete meta.sjda_hits;
  ctx.chat = [{ is_user: true, mes: '开始' }];
  const ocEnd = P() && P().querySelector('[data-sjda-close]');
  if (ocEnd) click(ocEnd);
}


console.log('\n=== 24b. 把「模板备份」错塞进设定导入 → 给指路（v2.32）===');
{
  const tplBk = JSON.stringify({ 格式: '世界基底-自动-模板备份', 版本: 1, 导出时间: '',
    基础模板: [{ 名称: '套', 设定: { 版本: 1, 分类: [] } }], 条目模板: [] });
  const before = meta.sjda_base;
  toastLog.length = 0;
  openCur();
  click(P().querySelector('[data-sjda-import]'));
  const sh = P().querySelector('.sjda-sheet');
  setVal(sh.querySelector('[data-sjda-importtext]'), tplBk);
  click(sh.querySelector('[data-sjda-sheetok]'));
  /* 导入失败走浮层里的 .sjda-sheeterr（不是 toast） */
  const errBox = P().querySelector('.sjda-sheet .sjda-sheeterr');
  const msg = errBox ? errBox.textContent : '';
  /* 老提示是「顶层既没有分类」—— 用户读不出"我拿错了文件" */
  check('★★ 提示「这是模板备份」并指到设置里的模板备份',
    /模板备份/.test(msg) && /设置/.test(msg), msg || '(没显示错误)');
  check('★ 失败时数据一个字节都没动', meta.sjda_base === before);
  if (P()) click(P().querySelector('[data-sjda-close]'));
}

console.log('\n=== 24c. 纯 UI 增强回归（深浅主题 / 条目状态色条与锁定徽标 / 方向可折叠说明）===');
{
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [
    { id: 'i1', title: '常驻锁定', body: '常驻且锁定', lock: true },
    { id: 'i2', title: '未命中触发', body: '带触发词', trigger: ['不存在词'] },
  ] }] });
  meta.sjda_setgoals = JSON.stringify({ v: 4, list: [
    { id: 'g1', kind: 'auto', text: '测试折叠说明', cat: '人物', need: 0, base: 0, on: true, done: false },
  ] });
  ctx.chat = [{ is_user: true, mes: '开始' }];
  openCur();
  const tb = P().querySelector('[data-sjda-theme]');
  check('★ 头部存在纯 UI 主题切换按钮', !!tb);
  const wasDark = P().classList.contains('sjda-dark');
  click(tb);
  check('★★ 点击主题按钮立即切换 sjda-dark（不写 chatMetadata）',
    P().classList.contains('sjda-dark') !== wasDark && meta.wba_ui_theme === undefined);
  click(tb);
  check('★ 再点一次切回原主题', P().classList.contains('sjda-dark') === wasDark);
  if (!P().querySelector('[data-sjda-card="c1"].sjda-catrow-open')) {
    click(P().querySelector('[data-sjda-opencat="c1"]'));
  }
  check('★★ 常驻条目带 sjda-item-live 状态条与 🔒 锁定标识',
    !!P().querySelector('[data-sjda-itemcard="i1"].sjda-item-live .sjda-lockbadge'));
  check('★★ 未命中触发条目带 sjda-item-idle 状态条',
    !!P().querySelector('[data-sjda-itemcard="i2"].sjda-item-idle'));
  click(P().querySelector('[data-sjda-tab="dirs"]'));
  const hb = P().querySelector('.sjda-helpbox');
  check('★★ 已有设定方向时用法说明默认折叠（释放首屏空间）', !!hb && !hb.hasAttribute('open'));
  delete meta.sjda_setgoals;
  if (P()) click(P().querySelector('[data-sjda-close]'));
}

console.log('\n=== 24d. 3A 导演命中展示 + 3B 最近 AI 变更明细（查看 / 锁定 / 撤销本楼幂等）===');
{
  const fireEv = (ev) => (listeners[ev] || []).forEach((cb) => cb());
  delete meta.sjda_ops;
  delete meta.sjda_hits;
  delete meta.sjda_feedback;
  meta.sjda_setgoals = JSON.stringify({ v: 4, list: [
    { id: 'gd1', kind: 'auto', text: '补全码头人物', cat: '人物', need: 0, base: 0, on: true, done: false },
  ] });
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [
    { id: 'i1', title: '老陈', body: '看夜的。', trigger: ['老陈'] },
  ] }] });
  ctx.chat = [{ is_user: true, mes: '开始' }];
  const aiMes = '夜色很深。\n<world_edit>\n+ 人物｜掌柜｜茶馆老板，消息灵通。\n~ 人物｜老陈｜正文:看夜的，左手有伤。\n</world_edit>';
  ctx.chat.push({ is_user: false, mes: aiMes, swipe_id: 0 });
  fireEv('message_received');

  /* 导演指令点名老陈 → 面板应显示「导演命中」和「导演指令点名 · 本轮生效」 */
  meta.tsxt_director = JSON.stringify({ text: '让老陈露个面。', at: 1 });
  openCur();
  if (!P().querySelector('[data-sjda-card="c1"].sjda-catrow-open')) {
    click(P().querySelector('[data-sjda-opencat="c1"]'));
  }
  const cardChen = P().querySelector('[data-sjda-itemcard="i1"]');
  check('★★ 3A-2 导演点名条目在卡片上显示「导演命中」徽标',
    !!cardChen && /导演命中/.test(cardChen.textContent), cardChen && cardChen.textContent);

  /* 切到「注入」页检查 3A-2 命中记录 + 3B 最近 AI 设定变更卡 */
  click(P().querySelector('[data-sjda-tab="inj"]'));
  check('★★ 3A-2 注入页命中记录显示「导演指令点名 · 本轮生效」',
    /导演指令点名 · 本轮生效/.test(P().textContent));
  const rec = P().querySelector('[data-sjda-werecent="1"]');
  check('★★ 3B 注入页展示「最近 AI 设定变更」明细卡',
    !!rec && /掌柜/.test(rec.textContent) && /老陈/.test(rec.textContent)
    && !!rec.querySelector('[data-sjda-weundo]') && !!rec.querySelector('[data-sjda-welock]')
    && !!rec.querySelector('[data-sjda-gotoitem]'),
    rec && rec.textContent);

  /* 点「查看」直达条目编辑页 */
  click(rec.querySelector('[data-sjda-gotoitem]'));
  check('★ 3B 点「查看」直达对应条目编辑页', !!P().querySelector('[data-sjda-f-title]'));
  click(P().querySelector('[data-sjda-canceledit]'));

  /* 点「撤销本楼」→ 回滚该楼 AI 改动、不动 chat[1].mes，且再触发 MESSAGE_RECEIVED 也不重复写回 */
  click(P().querySelector('[data-sjda-tab="inj"]'));
  const undoBtn = P().querySelector('[data-sjda-weundo]');
  click(undoBtn);
  const afterUndo = JSON.parse(meta.sjda_base).cats[0].items;
  check('★★ 3B 撤销本楼：新增的「掌柜」被回滚、老陈恢复原正文、聊天原文不变',
    !afterUndo.some((x) => x.title === '掌柜')
    && afterUndo.find((x) => x.title === '老陈').body === '看夜的。'
    && ctx.chat[1].mes === aiMes,
    JSON.stringify(afterUndo));
  fireEv('message_received');
  const afterRefire = JSON.parse(meta.sjda_base).cats[0].items;
  check('★★ 3B 撤销本楼幂等：再次触发 MESSAGE_RECEIVED 不会重新应用已撤销楼层',
    !afterRefire.some((x) => x.title === '掌柜')
    && afterRefire.find((x) => x.title === '老陈').body === '看夜的。',
    JSON.stringify(afterRefire));

  /* 新一轮 AI 写入后点「🔒 锁定」→ 锁定条目且通过 o.last.lines 保留最近变更卡片可继续操作 */
  ctx.chat.push({ is_user: true, mes: '继续' });
  ctx.chat.push({ is_user: false, mes: '喝茶。\n<world_edit>\n+ 人物｜阿七｜茶馆伙计。\n</world_edit>', swipe_id: 0 });
  fireEv('message_received');
  click(P().querySelector('[data-sjda-tab="cur"]'));
  click(P().querySelector('[data-sjda-tab="inj"]'));
  const lockBtn = P().querySelector('[data-sjda-welock]');
  check('★ 新一轮写入后出现一键锁定按钮', !!lockBtn);
  click(lockBtn);
  const lockedItem = JSON.parse(meta.sjda_base).cats[0].items.find((x) => x.title === '阿七');
  check('★★ 3B 一键锁定生效（item.lock === true）且变更卡片仍保留显示「已手动更新基线」',
    lockedItem && lockedItem.lock === true
    && !!P().querySelector('[data-sjda-werecent="1"]')
    && /已手动更新基线/.test(P().querySelector('[data-sjda-werecent="1"]').textContent),
    JSON.stringify(lockedItem));

  /* 3B 撤销守卫：若 sjda_base 被外部改写与基线+补丁不一致，点「撤销本楼」必须拒绝覆盖（防误删） */
  ctx.chat.push({ is_user: true, mes: '再继续' });
  ctx.chat.push({ is_user: false, mes: '逛街。\n<world_edit>\n+ 人物｜小二｜客栈小二。\n</world_edit>', swipe_id: 0 });
  fireEv('message_received');
  const extB = JSON.parse(meta.sjda_base);
  extB.cats[0].items.push({ id: 'ext1', title: '外部新增', body: '绕过面板写入的条目' });
  meta.sjda_base = JSON.stringify(extB);
  click(P().querySelector('[data-sjda-tab="cur"]'));
  click(P().querySelector('[data-sjda-tab="inj"]'));
  const guardUndo = P().querySelector('[data-sjda-weundo]');
  if (guardUndo) click(guardUndo);
  const afterGuard = JSON.parse(meta.sjda_base).cats[0].items;
  check('★★★ 3B 撤销本楼守卫：设定与基线不一致时拒绝覆盖，绝不误删外部条目',
    afterGuard.some((x) => x.title === '外部新增') && afterGuard.some((x) => x.title === '小二'),
    JSON.stringify(afterGuard.map((x) => x.title)));

  delete meta.tsxt_director;
  delete meta.sjda_setgoals;
  delete meta.sjda_ops;
  delete meta.sjda_hits;
  ctx.chat = [{ is_user: true, mes: '开始' }];
  if (P()) click(P().querySelector('[data-sjda-close]'));
}

console.log('\n----------------------------------------');
console.log(`结果：${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
