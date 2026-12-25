/* ============================================================
 * 世界基底（自动） · 「整体覆盖前快照」回归测试（v1.6.6）
 * ------------------------------------------------------------
 * 为什么单独一支：导入替换 / 套用模板 会把 sjda_base **整个换掉**。
 * 这两条路径原先只有一句 confirm —— 点错一次，全部设定没了且**无处可恢复**。
 * 这是数据安全功能，所以每条语义单独钉：
 *   ① 覆盖前真的存了、存的是覆盖前的内容
 *   ② 恢复真的整体换回、且「换回来」还能再换回去（否则恢复本身就是新的不可逆操作）
 *   ③ 快照与局部删除**分开计数**（否则连删 5 次会把快照挤掉）
 *   ④ 空设定不占额度（也不在文案里假承诺）
 *   ⑤ 坏快照不许把设定清空（normBase 对坏数据返回空 base —— 这是最危险的一条）
 *
 * 测的是**用户路径**（点按钮 → 读 chatMetadata），不是内部函数。
 * 跑法： node _test/test-snapshot.mjs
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
    console.log('SKIP: 未安装 jsdom（' + (lastErr && lastErr.message) + '），快照测试跳过。');
    process.exit(0);
  }
}

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = fs.readFileSync(path.join(ROOT, 'script', '编辑器.src.js'), 'utf8');

let pass = 0, fail = 0;
const check = (n, c, e) => c ? (pass++, console.log('  PASS  ' + n))
                             : (fail++, console.log('  FAIL  ' + n + (e ? ' >> ' + e : '')));

/* ---------- 双 document 环境（脚本在 iframe，面板挂父页） ---------- */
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
const dialogLog = [];
let confirmAnswer = true;
parentWin.confirm = (msg) => { dialogLog.push('[confirm] ' + msg); return confirmAnswer; };
parentWin.prompt = (msg) => { dialogLog.push('[prompt] ' + msg); return ''; };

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
const setVal = (el, v) => { el.value = v; el.dispatchEvent(new parentWin.Event('input', { bubbles: true })); };
/* v1.9.0：面板默认开在「设定共建」页 → 下面这些用例关心的是「当前设定（模板/导入）」页 */
const sheet = () => parentWin.document.querySelector('#sjda-panel .sjda-sheet');
const sheetText = () => { const s = sheet(); return (s || P() || { textContent: '' }).textContent; };
const toTab = (n) => {
  /* v1.12：最近删除搬进「设置」浮层 —— 测试里的 toTab('trash') 统一走这条入口 */
  if (n === 'trash') {
    const gear = parentWin.document.querySelector('#sjda-panel [data-sjda-settings]');
    if (gear) click(gear);
    const row = sheet() && sheet().querySelector('[data-sjda-trash]');
    if (row) click(row);
    return;
  }
  const p = parentWin.document.getElementById('sjda-panel');
  const b = p && p.querySelector('[data-sjda-tab="' + n + '"]');
  if (b) b.dispatchEvent(new parentWin.MouseEvent('click', { bubbles: true }));
};
const open = () => { btnHandlers['编辑世界基底（自动）'](); toTab('cur'); };
const base = () => JSON.parse(meta.sjda_base || '{"v":1,"cats":[]}');
const trash = () => {
  const raw = meta.sjda_trash;
  if (!raw) return [];
  try { const o = JSON.parse(raw); return Array.isArray(o.list) ? o.list : []; } catch (e) { return []; }
};
const allSnaps = () => trash().filter((r) => r.kind === 'all');
const names = () => base().cats.map((c) => c.name);

const OLD = { v: 1, nouns: ['雾港'], cats: [
  { id: 'old1', name: '旧势力', items: [
    { id: 'o1', title: '天枢阁', body: '正道之首' },
    { id: 'o2', title: '血月教', body: '邪道' },
  ] },
] };
const NEW_JSON = JSON.stringify({ 版本: 1, 分类: [
  { 名称: '地理', 条目: [{ 标题: '裂谷', 内容: '横贯大陆' }] },
  { 名称: '势力', 条目: [{ 标题: '议会', 内容: '统治北方' }, { 标题: '商会', 内容: '把持码头' }] },
] });

const resetTo = (b, tr) => {
  Object.keys(meta).forEach((k) => delete meta[k]);
  if (b) meta.sjda_base = JSON.stringify(b);
  if (tr) meta.sjda_trash = JSON.stringify({ v: 1, list: tr });
  Object.keys(injections).forEach((k) => delete injections[k]);
  toastLog.length = 0;
  dialogLog.length = 0;
  confirmAnswer = true;
};

const importReplace = (text) => {
  open();
  click(P().querySelector('[data-sjda-import]'));
  const sheet = P().querySelector('.sjda-sheet');
  setVal(sheet.querySelector('[data-sjda-importtext]'), text);
  click(sheet.querySelector('[data-sjda-sheetok]'));
};

/* ---------------------------------------------------------------- */
console.log('=== 1. 「导入并替换」→ 写盘前留下完整快照 ===');
resetTo(OLD);
importReplace(NEW_JSON);
check('导入按预期整体替换了', names().join('/') === '地理/势力', names().join('/'));
check('★ 回收站出现一条整体快照', allSnaps().length === 1, JSON.stringify(trash().map((r) => r.kind)));
check('★★ 快照存的是**覆盖前**的内容（旧势力 / 天枢阁）',
  allSnaps()[0] && allSnaps()[0].base.cats[0].name === '旧势力'
  && allSnaps()[0].base.cats[0].items[1].title === '血月教',
  JSON.stringify(allSnaps()[0] && allSnaps()[0].base).slice(0, 120));
check('快照带原因，能看出是哪一次覆盖', /导入替换/.test(allSnaps()[0].reason), allSnaps()[0].reason);
check('★ 快照不再带名词库（v1.9 已下线，旧字段读入即丢弃）',
  allSnaps()[0].base.nouns === undefined, JSON.stringify(allSnaps()[0].base.nouns));
check('★ 确认框提前告知"会存一份"', dialogLog.some((m) => m.indexOf('最近删除') >= 0),
  JSON.stringify(dialogLog));
check('★ toast 明确说可以换回来（不是静默备份）',
  toastLog.some((t) => t[1].indexOf('最近删除') >= 0), JSON.stringify(toastLog));

console.log('\n=== 2. 面板上的呈现：与"删一条"明显不是一类 ===');
{
  toTab('trash');          // v1.9.0：回收站是独立一页
  const row = (sheet() || P()).querySelector('.sjda-trashrow-all');
  check('快照行有独立的类（视觉上能区分）', !!row);
  check('写明"完整设定 1 个分类 / 2 条"', !!row && /完整设定 1 个分类 \/ 2 条/.test(row.textContent),
    row && row.textContent);
  check('★ 写出体积（用户有权知道它占多大）', !!row && /KB/.test(row.textContent), row && row.textContent);
  const btn = row && row.querySelector('[data-sjda-restoretrash]');
  check('按钮文案是「换回」而不是「恢复」（它有覆盖性，措辞必须不同）',
    !!btn && btn.textContent.trim() === '换回', btn && btn.textContent);
  check('按钮 title 说明"当前这份会自动留一份"',
    !!btn && /再换回来/.test(btn.getAttribute('title') || ''), btn && btn.getAttribute('title'));
  check('★ 体量单独一行（小字），不跟原因挤在同一行',
    !!row && !!row.querySelector('.sjda-trashmeta')
    && row.querySelector('.sjda-trashmeta').textContent.indexOf('完整设定') === 0,
    row && row.querySelector('.sjda-trashmeta') && row.querySelector('.sjda-trashmeta').textContent);
  check('体量行是块级 + 11px（否则 320px 下会折成三行、把按钮再挤一行）',
    /\.sjda-trashmeta\{[^}]*display:block/.test(P().querySelector('style').textContent)
    && /\.sjda-trashmeta\{[^}]*font-size:11px/.test(P().querySelector('style').textContent),
    '缺少 .sjda-trashmeta 样式');
}

console.log('\n=== 3. 换回：整体还原（含 id / 顺序 / 停用状态） ===');
{
  meta.sjda_base = JSON.stringify({ ...OLD, cats: [
    { id: 'old1', name: '旧势力', items: [
      { id: 'o1', title: '天枢阁', body: '正道之首' },
      { id: 'o2', title: '血月教', body: '邪道', on: false },
    ] },
  ] });
  open();
  // 上面为了测 on:false 改了 base，快照里还是原样 —— 换成以快照为准重建一次
  resetTo(OLD);
  importReplace(NEW_JSON);
  toTab('trash');          // 快照在「最近删除」页
  toTab('trash');
  click(P().querySelector('[data-sjda-restoretrash="0"]'));
  check('★ 设定整体换回旧内容', names().join('/') === '旧势力', names().join('/'));
  check('条目一并回来（2 条，正文原样）',
    base().cats[0].items.length === 2 && base().cats[0].items[0].body === '正道之首',
    JSON.stringify(base().cats[0].items));
  check('恢复后不带名词库字段（旧数据里的 nouns 已被丢弃）',
    base().nouns === undefined, JSON.stringify(base().nouns));
  check('toast 说明换回了哪一份 + 条数',
    toastLog.some((t) => t[1].indexOf('已整体换回') >= 0 && t[1].indexOf('2 条') >= 0),
    JSON.stringify(toastLog.slice(-1)));
}

console.log('\n=== 4. 「换回来」还能再换回去（恢复本身不能是不可逆操作） ===');
{
  check('★ 换回之后，被换掉的那份也留了一份', allSnaps().length === 1,
    JSON.stringify(trash().map((r) => ({ k: r.kind, why: r.reason }))));
  check('留存原因写明是"恢复快照前的当前设定"',
    /恢复快照前/.test(allSnaps()[0].reason), allSnaps()[0].reason);
  toTab('trash');
  click(P().querySelector('[data-sjda-restoretrash="0"]'));
  check('★★ 再换回 → 回到「地理/势力」（导入后的那份）', names().join('/') === '地理/势力', names().join('/'));
  check('两份都在（来回切换不会越换越少）', allSnaps().length === 1, String(allSnaps().length));
}

console.log('\n=== 5. 空设定不占额度、也不假承诺 ===');
resetTo({ v: 1, cats: [] });
importReplace(NEW_JSON);
check('空聊天被导入替换 → 不产生快照', trash().length === 0, JSON.stringify(trash()));
check('toast 不会说"已存进最近删除"',
  !toastLog.some((t) => t[1].indexOf('已存进「最近删除」') >= 0), JSON.stringify(toastLog));
check('确认框也不会承诺留存', !dialogLog.some((m) => m.indexOf('会先存一份') >= 0), JSON.stringify(dialogLog));

console.log('\n=== 6. 「套用模板」同样留快照，且写明模板名 ===');
{
  const store = new Map();
  ctx.accountStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
  };
  store.set('sjda_templates', JSON.stringify({ v: 1, def: '', list: [
    { name: '基础模板', base: { v: 1, cats: [{ id: 't1', name: '模板势力', items: [
      { id: 't2', title: '码头帮', body: '把持码头' }] }] }, updatedAt: '2026-10-01' },
  ] }));

  resetTo(OLD);
  open();
  click(P().querySelector('[data-sjda-tpl]'));
  click(P().querySelector('.sjda-sheet').querySelector('[data-sjda-tpluse="基础模板"]'));
  check('模板套用生效（设定换成模板内容）', names().join('/') === '模板势力', names().join('/'));
  check('★ 套用前也留了快照', allSnaps().length === 1 && allSnaps()[0].base.cats[0].name === '旧势力',
    JSON.stringify(allSnaps().map((r) => r.reason)));
  check('★ 快照原因带模板名（以后能分辨是哪次套用）',
    /基础模板/.test(allSnaps()[0].reason), allSnaps()[0].reason);
  check('确认框提到留存', dialogLog.some((m) => m.indexOf('最近删除') >= 0), JSON.stringify(dialogLog));
  // 换回去，确认模板路径也可逆
  toTab('trash');
  click(P().querySelector('[data-sjda-restoretrash="0"]'));
  check('★★ 套用模板也能整体换回', names().join('/') === '旧势力', names().join('/'));
  delete ctx.accountStorage;
}

console.log('\n=== 7. 两类记录分开计数（局部 5 / 整体 2） ===');
{
  resetTo({ v: 1, cats: [{ id: 'c9', name: '人物', items: [
    { id: 'p1', title: '甲', body: '1' }, { id: 'p2', title: '乙', body: '2' },
    { id: 'p3', title: '丙', body: '3' }, { id: 'p4', title: '丁', body: '4' },
    { id: 'p5', title: '戊', body: '5' }, { id: 'p6', title: '己', body: '6' },
  ] }] });
  open();
  click(P().querySelector('[data-sjda-opencat]'));
  for (let k = 0; k < 6; k++) click(P().querySelectorAll('[data-sjda-delitem]')[0]);
  check('局部记录仍是 5 条上限', trash().length === 5, String(trash().length));

  for (let k = 0; k < 3; k++) importReplace(NEW_JSON);
  check('★ 快照单独计数：最多 2 份', allSnaps().length === 2, String(allSnaps().length));
  check('★★ 局部删除记录**没有被快照挤掉**（仍是 5 条）',
    trash().filter((r) => r.kind !== 'all').length === 5,
    JSON.stringify(trash().map((r) => r.kind)));
  check('总数 = 5 + 2', trash().length === 7, String(trash().length));
}

console.log('\n=== 8. 坏快照：不许把设定清空（最危险的一条） ===');
{
  resetTo(OLD, [
    { at: Date.now(), kind: 'all', reason: '坏数据', base: {} },                 // 没有 cats
    { at: Date.now(), kind: 'all', reason: '空壳', base: null },
  ]);
  open();
  check('坏快照不进列表（读的时候就被挡住）',
    (toTab('trash'), (sheet() || P()).querySelectorAll('.sjda-trashrow').length === 0),
    String((sheet() || P()).querySelectorAll('.sjda-trashrow').length));
  check('设定原样，没被清空', names().join('/') === '旧势力', names().join('/'));
  check('面板上是空态（不会渲染半个坏行）',
    /还没有任何删除记录/.test(sheetText()));

  // 脏记录不该长期霸占额度：任何一次写入都会把它挤掉（只写回通过校验的记录）
  toTab('cur');
  {
    const c0 = P().querySelector('[data-sjda-card]');
    if (c0 && !c0.classList.contains('sjda-catrow-open')) click(c0.querySelector('[data-sjda-opencat]'));
  }
  click(P().querySelectorAll('[data-sjda-delitem]')[0]);
  check('★ 下一次写入时坏记录被清掉（只剩新记录）',
    trash().length === 1 && trash()[0].kind === 'item',
    JSON.stringify(trash().map((r) => r.kind)));
}

console.log('\n=== 9. 快照不进注入、不参与导出 ===');
{
  resetTo(OLD);
  importReplace(NEW_JSON);
  const inj = Object.values(injections).map((x) => String(x.value || '')).join('\n');
  check('★★ 快照内容不进入 prompt', inj.indexOf('天枢阁') < 0, inj.slice(0, 80));
  check('当前设定正常注入（对照）', inj.indexOf('裂谷') >= 0, inj.slice(0, 80));
  open();
  toTab('cur');            // 导出入口在「当前设定」页
  click(P().querySelector('[data-sjda-export]'));
  const area = P().querySelector('[data-sjda-exporttext]');
  check('★★ 导出只含当前设定，不含快照里的旧内容',
    !!area && area.value.indexOf('天枢阁') < 0 && area.value.indexOf('裂谷') >= 0,
    area ? area.value.slice(0, 80) : '(没弹)');
  click(P().querySelector('[data-sjda-sheetclose]'));
}

console.log('\n=== 10. 清空记录：连快照一起清，设定不受影响 ===');
{
  resetTo(OLD);
  importReplace(NEW_JSON);
  open();
  toTab('trash');
  click(P().querySelector('[data-sjda-cleartrash]'));
  check('回收站清空', trash().length === 0, String(trash().length));
  check('设定不受影响（还在导入后的版本）', names().join('/') === '地理/势力', names().join('/'));
  check('面板回到空态', /还没有任何删除记录/.test(sheetText()));
}

console.log('\n----------------------------------------');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
