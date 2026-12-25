/* ============================================================
 * 世界基底（自动） · 搜索回归测试（v1.6.3 新增）
 * ------------------------------------------------------------
 * 搜索的两条硬要求，比"能搜出来"更容易被写坏：
 *   ① **打字不失焦**：输入时只重绘 body，搜索框节点必须原地不动。
 *      这一条只能靠"节点引用是否相同"来断言 —— 看截图、看功能都发现不了。
 *   ② **命中要说得清**：标题/正文/触发词/分类名四种来源各自成立，
 *      且正文片段要围绕命中处（否则用户看到的是开头，跟搜索词毫无关系）。
 *
 * 跑法： node _test/test-search.mjs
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
    console.log('SKIP: 未安装 jsdom（' + (lastErr && lastErr.message) + '），搜索测试跳过。');
    process.exit(0);
  }
}

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = fs.readFileSync(path.join(ROOT, 'script', '编辑器.src.js'), 'utf8');

let pass = 0, fail = 0;
const check = (n, c, e) => c ? (pass++, console.log('  PASS  ' + n))
                             : (fail++, console.log('  FAIL  ' + n + (e ? ' >> ' + e : '')));

const parentDom = new JSDOM('<!doctype html><html><body></body></html>');
const parentWin = parentDom.window;
const iframeDom = new JSDOM('<!doctype html><html><body></body></html>');
const iframeWin = iframeDom.window;
Object.defineProperty(iframeWin, 'parent', { value: parentWin, configurable: true });

const meta = {};
const listeners = {}, injections = {};
const ctx = {
  chatMetadata: meta, chatId: 'x', getCurrentChatId: () => 'x',
  chat: [{ is_user: true, mes: '开始' }],
  event_types: { MESSAGE_RECEIVED: 'message_received', MESSAGE_SWIPED: 'message_swiped',
    CHAT_CHANGED: 'chat_id_changed', CHAT_LOADED: 'chat_loaded', GENERATION_AFTER_COMMANDS: 'G' },
  extension_prompt_types: { IN_CHAT: 1, BEFORE_PROMPT: 2 },
  eventSource: { on(e, cb) { (listeners[e] = listeners[e] || []).push(cb); }, removeListener() {} },
  setExtensionPrompt(k, v, p, d) { injections[k] = { value: v, pos: p, depth: d }; },
  saveMetadata() {},
};
const btnHandlers = {};
const toastLog = [];
parentWin.toastr = {
  info(m) { toastLog.push(['info', m]); }, success(m) { toastLog.push(['success', m]); },
  warning(m) { toastLog.push(['warning', m]); }, error(m) { toastLog.push(['error', m]); },
};
parentWin.prompt = () => '';
parentWin.confirm = () => true;

const sandbox = {
  SillyTavern: { getContext: () => ctx }, console,
  window: iframeWin, document: iframeWin.document, navigator: iframeWin.navigator,
  appendInexistentScriptButtons: () => {}, eventOnButton: (n, cb) => { btnHandlers[n] = cb; },
};
sandbox.globalThis = sandbox;
sandbox.addEventListener = () => {};
new Function('globalThis','window','document','navigator','SillyTavern','console',
  'appendInexistentScriptButtons','eventOnButton', SRC)
  (sandbox, iframeWin, iframeWin.document, iframeWin.navigator, sandbox.SillyTavern, console,
   sandbox.appendInexistentScriptButtons, sandbox.eventOnButton);

const P = () => parentWin.document.getElementById('sjda-panel');
const click = (el) => el.dispatchEvent(new parentWin.MouseEvent('click', { bubbles: true }));
/* v1.9.0：面板默认开在「设定共建」页 → 下面这些用例关心的是「当前设定」页 */
const toTab = (n) => {
  const p = parentWin.document.getElementById('sjda-panel');
  const b = p && p.querySelector('[data-sjda-tab="' + n + '"]');
  if (b) b.dispatchEvent(new parentWin.MouseEvent('click', { bubbles: true }));
};
const open = () => { btnHandlers['编辑世界基底（自动）'](); toTab('cur'); };
const box = () => P().querySelector('[data-sjda-search]');
// 真实输入：改 value + 派发冒泡 input（脚本正是监听这个）
const type = (v) => { const el = box(); el.value = v; el.dispatchEvent(new parentWin.Event('input', { bubbles: true })); };
const rows = () => P().querySelectorAll('.sjda-srow');
const sum = () => P().querySelector('.sjda-searchsum');

const book = () => JSON.stringify({ v: 1, nouns: [], cats: [
  { id: 'c1', name: '势力组织', items: [
    { id: 'i1', title: '天枢阁', body: '正道之首，掌门闭关二十年。' },
    { id: 'i2', title: '影子议会', body: '暗中操控朝局的十二人，彼此不知身份。', trigger: ['影子议会', '议会'] },
  ] },
  { id: 'c2', name: '人物', items: [
    { id: 'i3', title: '林昭', body: '书店老板，怕生但嘴硬。' },
  ] },
] });

meta.sjda_base = book();
open();

/* ---------------------------------------------------------------- */
console.log('=== 1. 搜索框存在且不影响原有视图 ===');
check('★ 面板上有搜索框', !!box());
check('搜索框在 body 之外（不吃 body 的重绘）',
  !!P().querySelector('.sjda-search') && !P().querySelector('[data-sjda-body] .sjda-search'));
check('未搜索时显示正常的分类总览', P().querySelectorAll('.sjda-card').length === 2,
  String(P().querySelectorAll('.sjda-card').length));
const clr0 = P().querySelector('[data-sjda-searchclear]');
check('未搜索时「清除」按钮存在但隐藏（hidden 属性）',
  !!clr0 && clr0.hasAttribute('hidden'), clr0 ? clr0.outerHTML.slice(0, 120) : '按钮不存在');
check('未搜索时不显示结果行', rows().length === 0);

console.log('\n=== 2. ★ 打字不失焦：搜索框节点必须原地不动 ===');
const beforeNode = box();
type('天枢');
check('★★ 输入后搜索框仍是**同一个 DOM 节点**（节点没被重建 → 焦点与光标保住）',
  box() === beforeNode, '节点被替换了');
check('★ 输入框仍是文档里的活动元素（jsdom 里手动 focus 后保持）',
  (() => { box().focus(); type('天枢阁'); return parentWin.document.activeElement === box(); })(),
  '输入后失焦');
check('输入后「清除」按钮出现', box().parentNode.querySelector('[data-sjda-searchclear]')
  && !box().parentNode.querySelector('[data-sjda-searchclear]').hasAttribute('hidden'));

console.log('\n=== 3. 四种命中来源 ===');
type('天枢');
check('★ 标题命中 → 1 条', rows().length === 1, String(rows().length));
check('结果里显示分类名与标题',
  rows()[0].textContent.includes('势力组织') && rows()[0].textContent.includes('天枢阁'),
  rows()[0].textContent.slice(0, 80));

type('书店');
check('★ 正文命中 → 1 条（林昭）', rows().length === 1 && rows()[0].textContent.includes('林昭'),
  rows()[0] && rows()[0].textContent.slice(0, 80));
check('正文片段围绕命中处（能直接看到「书店」）',
  rows()[0].textContent.includes('书店'), rows()[0].textContent);

type('议会');
check('★ 触发词/标题命中 → 影子议会', rows().length === 1 && rows()[0].textContent.includes('影子议会'),
  rows()[0] && rows()[0].textContent.slice(0, 80));

type('人物');
check('★ 分类名命中 → 该分类的条目全部列出', rows().length === 1 && rows()[0].textContent.includes('林昭'),
  String(rows().length));
check('标出命中原因是「分类命中」', rows()[0].textContent.includes('分类命中'), rows()[0].textContent);

console.log('\n=== 4. 命中高亮（<mark> 而不是纯文本） ===');
type('天枢');
const marks = rows()[0].querySelectorAll('mark.sjda-mark');
check('★ 标题里的命中被包成 <mark>', marks.length >= 1, String(marks.length));
check('高亮的内容就是搜索词', marks[0] && marks[0].textContent === '天枢', marks[0] && marks[0].textContent);

console.log('\n=== 5. 大小写不敏感（英文） ===');
meta.sjda_base = JSON.stringify({ v: 1, nouns: [], cats: [{ id: 'cx', name: 'Other', items: [
  { id: 'ix', title: 'Shadow Council', body: 'A secret council.' },
] }] });
click(P().querySelector('[data-sjda-close]'));
open();
type('shadow');
check('★ 小写搜大写标题也能命中', rows().length === 1, String(rows().length));
check('高亮保留原文大小写', rows()[0].querySelector('mark') && rows()[0].querySelector('mark').textContent === 'Shadow',
  rows()[0].querySelector('mark') && rows()[0].querySelector('mark').textContent);

console.log('\n=== 6. 无匹配 → 空态说清范围（不是一片空白） ===');
type('zzz-不存在');
check('显示空态', !!P().querySelector('.sjda-empty'));
check('★ 空态里回显搜索词', P().querySelector('.sjda-empty').textContent.includes('zzz-不存在'),
  P().querySelector('.sjda-empty').textContent.slice(0, 80));
check('★ 空态写明搜索范围（标题/内容/触发词/分类名）',
  P().querySelector('.sjda-empty').textContent.includes('标题') &&
  P().querySelector('.sjda-empty').textContent.includes('触发词'),
  P().querySelector('.sjda-empty').textContent.slice(0, 160));

console.log('\n=== 7. 搜索视图不混入别的区块 ===');
meta.sjda_base = book();
meta.sjda_pending = JSON.stringify({ v: 1, items: [
  { op: '+', cat: '人物', catRaw: '人物', catSrc: 'existing', title: '白鹭', body: '阁主。', at: 1, declared: true },
] });
click(P().querySelector('[data-sjda-close]'));
open();
type('天枢');
check('★ 搜索时不显示待审区（列表保持干净）', !P().querySelector('.sjda-pending'));
check('★ 搜索时不显示「设定共建」区', !P().querySelector('.sjda-req'));
check('★ 搜索时不显示回收站', !P().querySelector('.sjda-trash'));
check('★ 搜索时隐藏「AI 完善」选择栏（加 sjda-searching 类，由 CSS 隐藏；节点留着给 refreshSelBar）',
  P().classList.contains('sjda-searching'), P().className || '(无类)');
check('CSS 里有 .sjda-searching .sjda-selbar{display:none} 规则',
  /\.sjda-searching\.sjda-selbar\{display:none/.test(P().querySelector('style').textContent.replace(/\s+/g, '')),
  '缺少隐藏规则');

console.log('\n=== 8. 清除 → 回到原视图 ===');
click(P().querySelector('.sjda-searchsum [data-sjda-searchclear]'));
check('清除后搜索框清空', box().value === '', box().value);
check('清除后回到分类总览', P().querySelectorAll('.sjda-card').length === 2,
  String(P().querySelectorAll('.sjda-card').length));
/* v1.9.0：待审区搬到了「设定共建」页 —— 搜索页看不到它是**设计**，不是 bug。
 * 这里改成断言"清除后回到分类总览"。 */
check('清除后回到分类总览（待审区已移到设定共建页）',
  P().querySelectorAll('.sjda-card').length > 0 && P().querySelector('.sjda-search'));
check('清除后选择栏回来（去掉 sjda-searching 类）', !P().classList.contains('sjda-searching'), P().className || '(无类)');

console.log('\n=== 9. 点结果 → 直接打开该条的编辑页 ===');
type('林昭');
click(rows()[0]);
// v1.7.0：编辑是独立一屏 → 直接落在「改设定」的单条编辑页，顶栏显示条目名
check('★ 直接打开该条（顶栏是条目名）', P().querySelector('.sjda-detailname') &&
  P().querySelector('.sjda-detailname').textContent === '林昭',
  P().querySelector('.sjda-detailname') && P().querySelector('.sjda-detailname').textContent);
check('★ 点结果直接进了该条的编辑页（表单已渲染）',
  !!P().querySelector('[data-sjda-f-title]') && !P().querySelector('.sjda-card'));
check('★★ 表单已回填该条标题（省去再找一次）',
  P().querySelector('[data-sjda-f-title]').value === '林昭',
  P().querySelector('[data-sjda-f-title]').value);
check('★ 打开后搜索词被清空（回到正常视图，不残留搜索结果）',
  (P().querySelector('[data-sjda-search]') || {}).value === '',
  (P().querySelector('[data-sjda-search]') || {}).value);

console.log('\n=== 10. 结果上限：超过 100 条要明说，而不是硬撑 ===');
{
  const items = [];
  for (let k = 0; k < 120; k++) items.push({ id: 'm' + k, title: '条目甲' + k, body: '内容' });
  meta.sjda_base = JSON.stringify({ v: 1, nouns: [], cats: [{ id: 'cm', name: '批量', items }] });
  click(P().querySelector('[data-sjda-close]'));
  open();
  type('条目甲');
  check('★ 最多渲染 100 条', rows().length === 100, String(rows().length));
  check('★ 汇总行说明总数与截断', sum() && sum().textContent.includes('120') && sum().textContent.includes('只显示前'),
    sum() && sum().textContent.slice(0, 80));
}

console.log('\n=== 11. XSS：搜索词与内容都不产生元素 ===');
meta.sjda_base = JSON.stringify({ v: 1, nouns: [], cats: [{ id: 'c9', name: '<img src=x onerror=alert(1)>', items: [
  { id: 'i9', title: '<script>bad()</script>', body: '"><svg onload=alert(2)>' },
] }] });
click(P().querySelector('[data-sjda-close]'));
open();
type('<img');
check('★ 恶意搜索词不产生 img/svg 元素',
  P().querySelectorAll('img').length === 0 && P().querySelectorAll('svg').length === 0,
  '出现了元素');
check('★ 恶意内容以纯文本可见', P().querySelector('.sjda-srow') && P().querySelector('.sjda-srow').textContent.includes('<script>'),
  P().querySelector('.sjda-srow') && P().querySelector('.sjda-srow').textContent.slice(0, 80));
type('<script>');
check('★ 搜索词本身也被转义（空态/高亮里都不产生元素）',
  P().querySelectorAll('script').length === 0, String(P().querySelectorAll('script').length));

console.log('\n=== 12. 关面板 → 搜索词清空（临时意图不跨会话） ===');
meta.sjda_base = book();
click(P().querySelector('[data-sjda-close]'));
open();
type('天枢');
check('前置：确实在搜索结果里', rows().length === 1);
click(P().querySelector('[data-sjda-close]'));
open();
check('★★ 重开面板后搜索框为空', box().value === '', box().value);
check('★★ 重开面板显示分类总览（不残留上次的搜索结果）',
  P().querySelectorAll('.sjda-card').length === 2, String(P().querySelectorAll('.sjda-card').length));

console.log('\n=== 13. 搜索里的停用条目标出来（不做隐形过滤） ===');
meta.sjda_base = JSON.stringify({ v: 1, nouns: [], cats: [{ id: 'cf', name: '其他', items: [
  { id: 'f1', title: '旧设定甲', body: '已经不注入', on: false },
] }] });
click(P().querySelector('[data-sjda-close]'));
open();
type('旧设定');
check('★ 停用条目仍能搜到（否则用户以为它丢了）', rows().length === 1, String(rows().length));
check('★ 并标出「已停用」', rows()[0].textContent.includes('已停用'), rows()[0].textContent);

console.log('\n----------------------------------------');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
