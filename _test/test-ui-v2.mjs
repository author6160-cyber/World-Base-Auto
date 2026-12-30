/* ============================================================
 * 世界基底（自动） · v4.0.0 面板 UI 回归（jsdom 双 document）
 * 覆盖：8 类导航 / 地理树 / 二级分组 / Schema 表单标签契约 / 关系块 / 级联删除与组恢复 / legacy 只读壳 / 搜索
 * 跑法： node _test/test-ui-v2.mjs
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { v2Seed, roleSpec, animalSpec, geoSpec, orgSpec } from './_fixtures.mjs';

function jsdomUrlCandidates() {
  const list = [];
  if (process.env.ST_JSDOM_URL) list.push(process.env.ST_JSDOM_URL);
  try {
    const ws = path.resolve(path.dirname(process.execPath), '..', '..', 'workspace', 'node_modules');
    list.push(pathToFileURL(path.join(ws, 'jsdom', 'lib', 'api.js')).href);
  } catch (e) { /* ignore */ }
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
  if (!JSDOM) { console.log('SKIP: 未安装 jsdom（' + (lastErr && lastErr.message) + '）'); process.exit(0); }
}

const SRC = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'script', '编辑器.src.js'), 'utf8');
let pass = 0, fail = 0;
const check = (n, c, e) => c ? (pass++, console.log('  PASS  ' + n)) : (fail++, console.log('  FAIL  ' + n + (e ? '  >> ' + e : '')));

const parentWin = new JSDOM('<!doctype html><html><body></body></html>').window;
const iframeWin = new JSDOM('<!doctype html><html><body></body></html>').window;
Object.defineProperty(iframeWin, 'parent', { value: parentWin, configurable: true });

const meta = {}, listeners = {}, injections = {}, btnHandlers = {};
const ctx = {
  chatMetadata: meta,
  chatId: 'fake-chat-id',
  getCurrentChatId: () => 'fake-chat-id',
  chat: [{ is_user: true, mes: '开始' }],
  event_types: {
    MESSAGE_RECEIVED: 'message_received', MESSAGE_SWIPED: 'message_swiped',
    MESSAGE_SENT: 'message_sent', CHAT_CHANGED: 'chat_id_changed', CHAT_LOADED: 'chat_loaded',
    MESSAGE_DELETED: 'message_deleted', MESSAGE_EDITED: 'message_edited',
    GENERATION_AFTER_COMMANDS: 'G',
  },
  extension_prompt_types: { NONE: -1, IN_CHAT: 1, BEFORE_PROMPT: 2 },
  eventSource: { on(e, cb) { (listeners[e] = listeners[e] || []).push(cb); }, removeListener() {} },
  setExtensionPrompt(k, v, p, d) { injections[k] = { value: v, pos: p, depth: d }; },
  accountStorage: (() => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); } }; })(),
  saveMetadata() {},
};
const toastLog = [];
parentWin.toastr = {
  info(m) { toastLog.push(['info', m]); }, success(m) { toastLog.push(['success', m]); },
  warning(m) { toastLog.push(['warning', m]); }, error(m) { toastLog.push(['error', m]); },
};
const promptLog = [];
parentWin.prompt = (msg, def) => { promptLog.push(msg); return promptLog._next; };
parentWin.confirm = () => true;

const sandbox = {
  SillyTavern: { getContext: () => ctx },
  console, window: iframeWin, document: iframeWin.document, navigator: iframeWin.navigator,
  appendInexistentScriptButtons: () => {}, eventOnButton: (n, cb) => { btnHandlers[n] = cb; },
};
sandbox.globalThis = sandbox;
sandbox.addEventListener = () => {};
const fn = new Function('globalThis', 'window', 'document', 'navigator', 'SillyTavern', 'console',
  'appendInexistentScriptButtons', 'eventOnButton', SRC);
fn(sandbox, iframeWin, iframeWin.document, iframeWin.navigator, sandbox.SillyTavern, console,
  sandbox.appendInexistentScriptButtons, sandbox.eventOnButton);

const P = () => parentWin.document.getElementById('sjda-panel');
const click = (el) => { if (el) el.dispatchEvent(new parentWin.MouseEvent('click', { bubbles: true })); };
const fire = (ev) => (listeners[ev] || []).forEach((cb) => { try { cb(); } catch (e) { console.log('   (事件回抛 ' + ev + ': ' + e.message + ')'); } });
const baseOf = () => JSON.parse(meta.sjda_base || '{"v":2,"cats":[]}');
const catOf = (name) => (baseOf().cats || []).find((c) => c.name === name) || { items: [] };
const itemOf = (cat, title) => (catOf(cat).items || []).find((x) => x && x.title === title) || null;
function openCur() { btnHandlers['编辑世界基底（自动）'](); const tab = P() && P().querySelector('[data-sjda-tab="cur"]'); if (tab) click(tab); }
function closeP() { const b = P() && P().querySelector('[data-sjda-close]'); if (b) click(b); }
function setInput(el, v) { el.value = v; el.dispatchEvent(new parentWin.Event('input', { bubbles: true })); }
/* 分类展开是 toggle（同一会话里 UI.catOpen 跨开面板保留）—— 只在没展开时才点 */
function openCat(name) {
  const row = Array.from(P().querySelectorAll('.sjda-catrow')).find((c) => c.querySelector('.sjda-cardname').textContent === name);
  if (!row) return;
  if (!row.classList.contains('sjda-catrow-open')) click(row.querySelector('[data-sjda-opencat]'));
}
/* 属性值里带 | 的 data-* 不能用 ^= 选择器（jsdom 的 nwsapi 对引号内 | 不稳），改用过滤 */
function pickAttr(sel, attr, prefix) {
  return Array.from(P().querySelectorAll(sel)).find((el) => String(el.getAttribute(attr) || '').startsWith(prefix)) || null;
}

/* ---------- 1. 固定 8 类 + 空设定 ---------- */
console.log('\n=== 1. 打开面板：固定 8 类，无新建 / 删除分类入口 ===');
meta.sjda_base = v2Seed([]);
openCur();
check('面板挂在父页面', !!P());
const cards = P().querySelectorAll('.sjda-card');
check('固定 8 个分类行（不再 7 类）', cards.length === 8, String(cards.length));
check('分类行顺序 = 8 类固定顺序', Array.from(cards).map((c) => c.querySelector('.sjda-cardname').textContent).join('|') === '世界规则|地理环境|律法制度|势力组织|角色|器物|历史|力量体系');
check('没有「＋ 新建分类」按钮', !P().querySelector('[data-sjda-newcat]'));
check('没有「关系」独立按钮（关系改为条目内编辑）', !P().querySelector('[data-sjda-rels]'));
check('工具行有「恢复 8 类」', !!P().querySelector('[data-sjda-restorecats]'));

/* ---------- 2. 分类展开 + 二级分组 + 表单标签契约 ---------- */
console.log('\n=== 2. 展开角色分类：二级分组 + 条目卡 + 表单标签契约 ===');
meta.sjda_base = v2Seed([
  { name: '角色', items: [roleSpec('林知夏', { '性格': '沉静' }, { id: 'r1' }), animalSpec('旺财', {}, { id: 'a1' })] },
]);
openCur();
openCat('角色');
check('角色展开后有二级分组头（人物 / 动物）', P().querySelectorAll('.sjda-subhead').length === 2 && /人物/.test(P().querySelector('.sjda-subhead').textContent));
const itemCards = P().querySelectorAll('.sjda-item');
check('角色展开后 2 张条目卡', itemCards.length === 2, String(itemCards.length));
check('人物卡标题 + 摘要（字段拼接，不读 body）', /林知夏/.test(P().textContent) && /沉静/.test(P().textContent));
/* v5.3.0 状态页：角色卡片「改」旁有「状态」按钮 → 角色状态页浮层（三格） */
{
  const btn = P().querySelector('[data-sjda-itemstate="r1"]');
  const acts = P().querySelector('[data-sjda-itemcard="r1"] .sjda-itemacts');
  const actBtns = acts ? Array.from(acts.querySelectorAll('button')).map((b) => b.textContent.trim()) : [];
  check('角色卡片「改」右邻有「状态」按钮（只给角色分类，紧挨在 改 前面）', !!btn && btn.textContent.trim() === '状态' && actBtns.indexOf('状态') >= 0 && actBtns.indexOf('状态') === actBtns.indexOf('改') - 1, actBtns.join('|'));
  click(btn);
  const sh = P().querySelector('.sjda-sheet');
  const keys = sh ? Array.from(sh.querySelectorAll('[data-sjda-st]')).map((e) => e.getAttribute('data-sjda-st')) : [];
  check('角色状态页浮层：标题「当前状态 · 林知夏」+ 两格（当前动作 / 内心想法；无下一步计划）', !!sh && /当前状态 · 林知夏/.test(sh.textContent) && keys.join('|') === '当前动作|内心想法' && !/下一步计划/.test(sh.textContent), keys.join('|'));
  setInput(sh.querySelector('[data-sjda-st="当前动作"]'), '在教室看书');
  setInput(sh.querySelector('[data-sjda-st="内心想法"]'), '不想被人打扰');
  click(sh.querySelector('[data-sjda-stateok]'));
  const it = itemOf('角色', '林知夏');
  check('角色状态页保存：两格落库（非必填）且浮层关闭', !!it && it.fields['当前动作'] === '在教室看书' && it.fields['内心想法'] === '不想被人打扰' && !P().querySelector('.sjda-sheet'), JSON.stringify(it && it.fields));
}
click(P().querySelector('[data-sjda-edititem="r1"]'));
check('进入编辑页（表单）', !!P().querySelector('.sjda-formpage'));
const fGender = P().querySelector('.sjda-field[data-sjda-field="性别"]');
check('字段标签在输入框外（块级 label），不是占位', !!fGender && /性别/.test(fGender.querySelector('.sjda-flabel').textContent));
const inpGender = fGender.querySelector('[data-sjda-f="性别"]');
check('输入框 placeholder 不含字段名', (inpGender.getAttribute('placeholder') || '') === '');
check('必填字段带 * 标记', !!fGender.querySelector('.sjda-freq'));
const fieldNames = Array.from(P().querySelectorAll('.sjda-field')).map((d) => d.getAttribute('data-sjda-field')).filter(Boolean);
check('人物字段全渲染：直填字段在上（性别…外貌、衣装、爱好、习惯、性癖、补充、当前动作、内心想法、长期规划、规划进展），关系字段在下（所属势力组织、器物、宠物、常住地址、关系）',
  fieldNames.join('|') === '二级|标题|性别|年龄|性格|种族|外貌|衣装|爱好|习惯|性癖|补充|当前动作|内心想法|长期规划|规划进展|所属势力组织|器物|宠物|常住地址|关系', fieldNames.join('|'));
check('「习惯 / 性癖」可空（没带必填 *），紧跟「爱好」之后、补充之前（v6.1.0）',
  ['习惯', '性癖'].every((k, i) => !!P().querySelector('.sjda-field[data-sjda-field="' + k + '"] [data-sjda-f="' + k + '"]') && !P().querySelector('.sjda-field[data-sjda-field="' + k + '"] .sjda-freq')
    && fieldNames.indexOf(k) === fieldNames.indexOf('爱好') + 1 + i && fieldNames.indexOf(k) < fieldNames.indexOf('补充')));
check('「补充」字段可空（没带必填 *）且排在关系字段上方',
  !!P().querySelector('.sjda-field[data-sjda-field="补充"] [data-sjda-f="补充"]') && !P().querySelector('.sjda-field[data-sjda-field="补充"] .sjda-freq')
  && fieldNames.indexOf('补充') < fieldNames.indexOf('所属势力组织'));
check('「当前动作 / 内心想法」两格可空（没带必填 *），紧跟在「补充」下面、关系字段上方（v6.0.0 状态页）',
  ['当前动作', '内心想法'].every((k, i) => !!P().querySelector('.sjda-field[data-sjda-field="' + k + '"] [data-sjda-f="' + k + '"]') && !P().querySelector('.sjda-field[data-sjda-field="' + k + '"] .sjda-freq')
    && fieldNames.indexOf(k) === fieldNames.indexOf('补充') + 1 + i && fieldNames.indexOf(k) < fieldNames.indexOf('所属势力组织')));
check('「衣装」字段可空（没带必填 *），排在「外貌」之后、关系字段上方',
  !!P().querySelector('.sjda-field[data-sjda-field="衣装"] [data-sjda-f="衣装"]') && !P().querySelector('.sjda-field[data-sjda-field="衣装"] .sjda-freq')
  && fieldNames.indexOf('衣装') === fieldNames.indexOf('外貌') + 1 && fieldNames.indexOf('衣装') < fieldNames.indexOf('所属势力组织'));
check('字段标签在输入框上方（DOM 顺序：label 在 input 前）', (() => {
  const f = P().querySelector('.sjda-field[data-sjda-field="性格"]');
  if (!f) return false;
  const kids = Array.from(f.children);
  return kids.findIndex((k) => k.classList.contains('sjda-flabel')) < kids.findIndex((k) => k.classList.contains('sjda-finput'));
})());
check('高级区有「跟随关系」勾选 + 写清作用/限制（最多 7 条、必须先填触发词、器物归属自动跟随）', (() => {
  const adv = P().querySelector('.sjda-adv');
  return !!adv && !!adv.querySelector('[data-sjda-f-follow]') && /跟随关系/.test(adv.textContent) && /最多 7 条/.test(adv.textContent) && /必须先填触发词/.test(adv.textContent) && /器物与普通人物有「归属」关系时会自动跟随/.test(adv.textContent);
})());
check('有关系区的分类表单有跟随提示（指向高级 + 器物归属自动跟随）', (() => { const h = P().querySelector('.sjda-relfollowhint'); return !!h && /跟随关系/.test(h.textContent) && /器物<\/b>有归属人物关系时会<b>自动跟随<\/b>/.test(h.innerHTML); })());
/* 保存字段修改（含 v4.0.12 新增的 补充 字段） */
setInput(P().querySelector('[data-sjda-f="性格"]'), '开朗');
setInput(P().querySelector('[data-sjda-f="补充"]'), '左眼角有颗泪痣。');
click(P().querySelector('[data-sjda-saveitem]'));
check('保存修改写回 base（字段级，含 补充）', itemOf('角色', '林知夏').fields['性格'] === '开朗' && itemOf('角色', '林知夏').fields['年龄'] === '18' && itemOf('角色', '林知夏').fields['补充'] === '左眼角有颗泪痣。');

/* 动物表单：直填字段（…种族、补充）在上，主人（关系）在下 */
openCur();
openCat('角色');
click(P().querySelector('[data-sjda-edititem="a1"]'));
{
  const fieldNamesA = Array.from(P().querySelectorAll('.sjda-field')).map((d) => d.getAttribute('data-sjda-field')).filter(Boolean);
  check('动物表单分区：性别|年龄|性格|种族|外貌|衣装|习惯|补充|当前动作|内心想法 在 主人 上方（动物有习惯、无性癖）', fieldNamesA.join('|') === '二级|标题|性别|年龄|性格|种族|外貌|衣装|习惯|补充|当前动作|内心想法|主人' && fieldNamesA.indexOf('性癖') < 0, fieldNamesA.join('|'));
}
click(P().querySelector('[data-sjda-canceledit="1"]'));

/* ---------- 3. 必填校验 ---------- */
console.log('\n=== 3. 新建条目：缺必填在表单拦截 ===');
openCur();
const powerCard = Array.from(P().querySelectorAll('.sjda-catrow')).find((c) => c.querySelector('.sjda-cardname').textContent === '力量体系');
click(powerCard.querySelector('[data-sjda-additem]'));
setInput(P().querySelector('[data-sjda-f-title]'), '炼气');
setInput(P().querySelector('[data-sjda-f="体系内容"]'), '引气入体');
toastLog.length = 0;
click(P().querySelector('[data-sjda-saveitem]'));
check('缺「适用范围」→ 不落库并 toast 提示', !itemOf('力量体系', '炼气') && toastLog.some((t) => /缺必填字段/.test(t[1]) && /适用范围/.test(t[1])), JSON.stringify(toastLog));
setInput(P().querySelector('[data-sjda-f="适用范围"]'), '全境');
click(P().querySelector('[data-sjda-saveitem]'));
check('补齐必填 → 落库成功', !!itemOf('力量体系', '炼气') && itemOf('力量体系', '炼气').fields['体系内容'] === '引气入体');

/* ---------- 4. 地理树 / 子条目 / 级联删除 / 整组恢复 ---------- */
console.log('\n=== 4. 地理树：缩进树 + 新建子条目默认触发词 + 级联删除 + 整组恢复 ===');
meta.sjda_base = v2Seed([
  { name: '地理环境', items: [
    geoSpec('中国', { '位置': '亚洲东部', '介绍': '东方大国' }, { id: 'g1' }),
    geoSpec('北京', { '位置': '华北', '介绍': '首府' }, { id: 'g2', parent: 'g1' }),
    geoSpec('上海', { '位置': '华东', '介绍': '港口' }, { id: 'g3', parent: 'g1' }),
  ] },
]);
openCur();
openCat('地理环境');
check('地理树渲染（3 个节点）', P().querySelectorAll('.sjda-georow').length === 3, String(P().querySelectorAll('.sjda-georow').length));
check('北京缩进（padding-left 14px）', (Array.from(P().querySelectorAll('.sjda-georow')).find((r) => /北京/.test(r.textContent)) || {}).style.paddingLeft === '14px');
click(P().querySelector('[data-sjda-addchild="g2"]'));
check('＋子 → 新建表单带「上级」下拉且默认选中北京', !!P().querySelector('[data-sjda-f-parent]') && P().querySelector('[data-sjda-f-parent]').value === 'g2');
setInput(P().querySelector('[data-sjda-f-title]'), '海淀区');
setInput(P().querySelector('[data-sjda-f="位置"]'), '北京西北部');
setInput(P().querySelector('[data-sjda-f="介绍"]'), '科教区');
click(P().querySelector('[data-sjda-saveitem]'));
const hd = itemOf('地理环境', '海淀区');
check('新建子条目：parent = 北京 + 默认触发词 = 标题', !!hd && hd.parent === 'g2' && Array.isArray(hd.trigger) && hd.trigger.indexOf('海淀区') >= 0, JSON.stringify(hd));
/* 删北京 → 北京 + 海淀区 一起进回收站（同组） */
openCur();
openCat('地理环境');
toastLog.length = 0;
click(P().querySelector('[data-sjda-delitem="g2"]'));
check('面板删地理父节点 → 级联删子树（北京 + 海淀区）', !itemOf('地理环境', '北京') && !itemOf('地理环境', '海淀区') && !!itemOf('地理环境', '中国') && !!itemOf('地理环境', '上海'), JSON.stringify((catOf('地理环境').items || []).map((x) => [x.title, x.parent])) + ' toast=' + JSON.stringify(toastLog));
const trash = JSON.parse(meta.sjda_trash || '{"list":[]}').list || [];
check('子树同组进回收站（2 条）', trash.filter((x) => x.group).length === 2 && trash[0].group === trash[1].group, JSON.stringify(trash.map((x) => [x.item && x.item.title, x.group])));
/* 通过设置 → 最近删除 → 恢复整组 */
click(P().querySelector('[data-sjda-settings]'));
check('设置浮层打开', !!P().querySelector('.sjda-sheet'));
click(P().querySelector('[data-sjda-trash]'));
check('没有「关系类型库」入口（已移除）', !P().querySelector('[data-sjda-reltypes]'));
const restoreBtn = P().querySelector('[data-sjda-restoretrash]');
check('回收站有「恢复整组」按钮', !!restoreBtn && /恢复整组/.test(restoreBtn.textContent), restoreBtn && restoreBtn.textContent);
click(restoreBtn);
check('整组恢复 → 北京 + 海淀区 回来且 parent 仍指向北京', !!itemOf('地理环境', '北京') && !!itemOf('地理环境', '海淀区') && itemOf('地理环境', '海淀区').parent === itemOf('地理环境', '北京').id);
click(P().querySelector('.sjda-sheet [data-sjda-sheetclose]'));
closeP();

/* ---------- 5. 关系块（选条目对话框 + 删除） ---------- */
console.log('\n=== 5. 关系块：人物·所属势力组织（选条目对话框）+ 两端显示 + 删关系 ===');
meta.sjda_base = v2Seed([
  { name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1' })] },
  { name: '势力组织', items: [orgSpec('青龙会', '宗门帮派', {}, { id: 'o1' })] },
]);
fire('G');
openCur();
openCat('角色');
click(P().querySelector('[data-sjda-edititem="r1"]'));
const addBtn = pickAttr('[data-sjda-reladdk]', 'data-sjda-reladdk', 'affil|');
check('人物表单有「所属势力组织」关系块（＋ 添加势力）', !!addBtn);
let seq = [];
parentWin.prompt = (msg, def) => { promptLog.push(msg); return seq.shift(); };
click(addBtn);
const dlg5 = P().querySelector('.sjda-sheet');
check('点「添加势力」弹选条目对话框（下拉只列势力组织 + 身份/职位栏）',
  !!dlg5 && !!dlg5.querySelector('[data-sjda-rl-target]') && !!dlg5.querySelector('[data-sjda-rl-one]')
  && Array.from(dlg5.querySelectorAll('[data-sjda-rl-target] option')).map((o) => o.value).join(',') === ',o1',
  dlg5 && dlg5.textContent.slice(0, 140));
dlg5.querySelector('[data-sjda-rl-target]').value = 'o1';
click(dlg5.querySelector('[data-sjda-rladdok]'));
check('没填身份/职位 → 不保存并提示', !(baseOf().cats || []).some((c) => c.name === '人物关系') && /必填/.test((dlg5.querySelector('[data-sjda-rlerr]') || {}).textContent || ''), (dlg5.querySelector('[data-sjda-rlerr]') || {}).textContent);
setInput(dlg5.querySelector('[data-sjda-rl-one]'), '学生');
click(dlg5.querySelector('[data-sjda-rladdok]'));
const baseAfter = baseOf();
const relCat = (baseAfter.cats || []).find((c) => c.name === '人物关系');
check('添加势力 → 人物关系边落库（affil, 学生）', !!relCat && relCat.items.some((x) => x.rel.kind === 'affil' && x.rel.a === 'r1' && x.rel.b === 'o1' && x.rel.ab === '学生'), JSON.stringify(relCat));
check('表单回显「青龙会（学生）」', /青龙会（学生）/.test(P().textContent));
const inj = (injections['sjda_base'] || {}).value || '';
check('注入两端显示：所属势力组织：青龙会（学生）+ 主要成员：林知夏（学生）', inj.includes('所属势力组织：青龙会（学生）') && inj.includes('主要成员：林知夏（学生）'), inj);
const delBtn = pickAttr('[data-sjda-reldelr]', 'data-sjda-reldelr', 'affil|');
click(delBtn);
check('点「删」→ 关系删除', !((baseOf().cats || []).find((c) => c.name === '人物关系') || { items: [] }).items.some((x) => x.rel.kind === 'affil'));
closeP();

/* ---------- 5b. 角色关系：双向称谓对话框（两栏必填 + 同词按钮）+ 两端各显示各的称谓 + 改称谓（v4.0.2） ---------- */
console.log('\n=== 5b. 角色关系：双栏称谓输入（同词按钮）+ 两端各显示各自称谓 ===');
meta.sjda_base = v2Seed([
  { name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1' }), roleSpec('沈砚', {}, { id: 'r2' })] },
]);
fire('G');
openCur();
openCat('角色');
click(P().querySelector('[data-sjda-edititem="r1"]'));
const addRoleBtn = pickAttr('[data-sjda-reladdk]', 'data-sjda-reladdk', 'role|');
check('人物表单有「关系」区（＋ 添加关系）', !!addRoleBtn);
click(addRoleBtn);
const dlg = P().querySelector('.sjda-sheet');
check('弹出添加关系对话框：选条目下拉 + 两栏称谓 + 同词按钮', !!dlg && !!dlg.querySelector('[data-sjda-rl-target]') && !!dlg.querySelector('[data-sjda-rl-my]') && !!dlg.querySelector('[data-sjda-rl-back]') && !!dlg.querySelector('[data-sjda-rlsame]'));
{
  const vals = Array.from(dlg.querySelectorAll('[data-sjda-rl-target] option')).map((o) => o.value);
  check('目标下拉只列「角色 · 人物」候选（沈砚在；自己不在）', vals.indexOf('r2') >= 0 && vals.indexOf('r1') < 0 && vals.length === 2, JSON.stringify(vals));
}
setInput(dlg.querySelector('[data-sjda-rl-my]'), '同学');
click(dlg.querySelector('[data-sjda-rladdok]'));
{
  const er = dlg.querySelector('[data-sjda-rlerr]');
  check('没选目标 → 不保存并提示', !(baseOf().cats || []).some((c) => c.name === '人物关系') && !!er && /选一个条目/.test(er.textContent || ''), er && er.textContent);
}
dlg.querySelector('[data-sjda-rl-target]').value = 'r2';
click(dlg.querySelector('[data-sjda-rladdok]'));
{
  const er = dlg.querySelector('[data-sjda-rlerr]');
  check('两栏都必填：第二栏空 → 不保存并提示', !(baseOf().cats || []).some((c) => c.name === '人物关系') && !!er && /也要填/.test(er.textContent || ''), er && er.textContent);
}
click(dlg.querySelector('[data-sjda-rlsame]'));
check('「同词」按钮把第一栏抄进第二栏', dlg.querySelector('[data-sjda-rl-back]').value === '同学');
setInput(dlg.querySelector('[data-sjda-rl-back]'), '同桌');
click(dlg.querySelector('[data-sjda-rladdok]'));
const relCatR = (baseOf().cats || []).find((c) => c.name === '人物关系');
const edgeRole = relCatR && relCatR.items.find((x) => x.rel && x.rel.kind === 'role');
check('添加角色关系 → 双向称谓都落库（ab=同学 / ba=同桌）', !!edgeRole && edgeRole.rel.ab === '同学' && edgeRole.rel.ba === '同桌' && edgeRole.rel.a === 'r2' && edgeRole.rel.b === 'r1', JSON.stringify(edgeRole));
check('本端（林知夏）显示「沈砚（同学）」', /沈砚（同学）/.test(P().textContent), P().textContent.slice(0, 300));
click(P().querySelector('[data-sjda-canceledit="1"]'));
click(P().querySelector('[data-sjda-edititem="r2"]'));
check('对方（沈砚）条目显示自己的方向「林知夏（同桌）」', /林知夏（同桌）/.test(P().textContent), P().textContent.slice(0, 300));

/* 只有单向称谓（AI 只写 甲称）：另一端不拿同词冒充，显示「未写称谓」 */
{
  const b1 = baseOf();
  const rc1 = (b1.cats || []).find((c) => c.name === '人物关系');
  rc1.items = rc1.items.map((x) => { const y = JSON.parse(JSON.stringify(x)); delete y.rel.ba; return y; });
  meta.sjda_base = JSON.stringify(b1);
}
openCur(); openCat('角色'); click(P().querySelector('[data-sjda-edititem="r2"]'));
check('单向称谓时，沈砚端显示「林知夏（未写称谓）」（不反着说）', /林知夏（未写称谓）/.test(P().textContent), P().textContent.slice(0, 300));

/* 「改」：同一个对话框预填两栏（沈砚端：第一栏=ba 空、第二栏=ab 同学） */
click(pickAttr('[data-sjda-reledge]', 'data-sjda-reledge', 'role|'));
const dlg2 = P().querySelector('.sjda-sheet');
check('「改」弹出同一对话框并预填（第一栏空、第二栏=同学）', !!dlg2 && dlg2.querySelector('[data-sjda-rl-my]').value === '' && dlg2.querySelector('[data-sjda-rl-back]').value === '同学');
setInput(dlg2.querySelector('[data-sjda-rl-my]'), '好友');
setInput(dlg2.querySelector('[data-sjda-rl-back]'), '挚友');
click(dlg2.querySelector('[data-sjda-rlok]'));
const rc2 = (baseOf().cats || []).find((c) => c.name === '人物关系');
const edge2 = rc2 && rc2.items.find((x) => x.rel && x.rel.kind === 'role');
check('改称谓：ab=挚友、ba=好友（沈砚端第一栏=ba / 第二栏=ab）', !!edge2 && edge2.rel.ab === '挚友' && edge2.rel.ba === '好友', JSON.stringify(edge2));
check('改后本端显示「林知夏（好友）」', /林知夏（好友）/.test(P().textContent), P().textContent.slice(0, 300));
closeP();

/* ---------- 5c. 新建条目直接加关系（方案 A：点按钮先校验落盘再选） ---------- */
console.log('\n=== 5c. 新建条目页直接点关系按钮（自动先保存拿 id / 校验不过不落盘） ===');
meta.sjda_base = v2Seed([
  { name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1' })] },
  { name: '势力组织', items: [orgSpec('青龙会', '宗门帮派', {}, { id: 'o1' })] },
]);
fire('G');
openCur();
openCat('角色');
{ const roleRow5c = Array.from(P().querySelectorAll('.sjda-catrow')).find((c) => c.querySelector('.sjda-cardname').textContent === '角色'); click(roleRow5c.querySelector('[data-sjda-additem]')); }
check('新建页：关系区有按钮（不再写「保存这一条后再添加」）', !/保存这一条后再添加/.test(P().textContent) && !!pickAttr('[data-sjda-reladdk]', 'data-sjda-reladdk', 'affil|'), P().querySelector('.sjda-formpage').textContent.slice(0, 200));
/* 先不填必填 → 点「＋ 添加势力」：校验不过不落盘、不弹选条目框 */
const pl0 = promptLog.length;
click(pickAttr('[data-sjda-reladdk]', 'data-sjda-reladdk', 'affil|'));
check('必填没填就点关系按钮 → 不保存、不弹选条目框', (catOf('角色').items || []).length === 1 && !P().querySelector('.sjda-sheet') && promptLog.length === pl0, JSON.stringify((catOf('角色').items || []).map((x) => x.title)));
/* 填好必填（标题 + 5 必填）再点：先落盘，再进关系输入 */
(() => {
  const q = (sel) => P().querySelector(sel);
  setInput(q('[data-sjda-f-title]'), '沈砚');
  setInput(q('[data-sjda-f="性别"]'), '男');
  setInput(q('[data-sjda-f="年龄"]'), '18');
  setInput(q('[data-sjda-f="性格"]'), '寡言');
  setInput(q('[data-sjda-f="种族"]'), '人类');
  setInput(q('[data-sjda-f="外貌"]'), '高瘦');
})();
click(pickAttr('[data-sjda-reladdk]', 'data-sjda-reladdk', 'affil|'));
const newItem = itemOf('角色', '沈砚');
check('新建页点「添加势力」→ 条目自动落盘（沈砚）', !!newItem, JSON.stringify((catOf('角色').items || []).map((x) => x.title)));
const dlg5c = P().querySelector('.sjda-sheet');
check('自动落盘后弹出选条目框（只列势力组织：青龙会）', !!dlg5c && !!dlg5c.querySelector('[data-sjda-rl-target]') && Array.from(dlg5c.querySelectorAll('[data-sjda-rl-target] option')).map((o) => o.value).join(',') === ',o1', dlg5c && dlg5c.textContent.slice(0, 140));
dlg5c.querySelector('[data-sjda-rl-target]').value = 'o1';
setInput(dlg5c.querySelector('[data-sjda-rl-one]'), '学生');
click(dlg5c.querySelector('[data-sjda-rladdok]'));
const relCatNew = (baseOf().cats || []).find((c) => c.name === '人物关系');
check('关系同时落库（沈砚 → 青龙会, 学生）', !!newItem && !!relCatNew && relCatNew.items.some((x) => x.rel.kind === 'affil' && x.rel.a === newItem.id && x.rel.b === 'o1' && x.rel.ab === '学生'), JSON.stringify(relCatNew));
check('关系加完仍停在沈砚的编辑页（不是跳回列表）', !!P().querySelector('.sjda-formpage') && /沈砚/.test(P().querySelector('.sjda-detailname').textContent), P().querySelector('.sjda-detailname') && P().querySelector('.sjda-detailname').textContent);
closeP();

/* ---------- 5d. 选条目对话框：候选按关系类型限定分类（器物→人物；历史→地理带路径） ---------- */
console.log('\n=== 5d. 选条目对话框：候选按关系类型限定分类 ===');
meta.sjda_base = v2Seed([
  { name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1' }), animalSpec('旺财', {}, { id: 'a1' })] },
  { name: '器物', items: [{ id: 'k1', title: '青锋剑', fields: { '介绍': '一柄剑' } }] },
  { name: '地理环境', items: [geoSpec('中国', {}, { id: 'g1' }), geoSpec('北京', {}, { id: 'g2', parent: 'g1' })] },
  { name: '历史', items: [{ id: 'h1', title: '三年前的大火', fields: { '历史内容': '烧了半座城' } }] },
]);
fire('G');
openCur();
openCat('器物');
click(P().querySelector('[data-sjda-edititem="k1"]'));
click(pickAttr('[data-sjda-reladdk]', 'data-sjda-reladdk', 'owner|'));
const dlgOwn = P().querySelector('.sjda-sheet');
const ownOpts = dlgOwn ? Array.from(dlgOwn.querySelectorAll('[data-sjda-rl-target] option')).map((o) => o.value) : [];
check('器物·属于 只列「角色 · 人物」（林知夏在；动物 / 自己不在）', ownOpts.indexOf('r1') >= 0 && ownOpts.indexOf('a1') < 0 && ownOpts.indexOf('k1') < 0, JSON.stringify(ownOpts));
click(dlgOwn.querySelector('[data-sjda-sheetclose]'));
click(P().querySelector('[data-sjda-canceledit="1"]'));
openCat('历史');
click(P().querySelector('[data-sjda-edititem="h1"]'));
click(pickAttr('[data-sjda-reladdk]', 'data-sjda-reladdk', 'aboutGeo|'));
const dlgGeo = P().querySelector('.sjda-sheet');
const geoTexts = dlgGeo ? Array.from(dlgGeo.querySelectorAll('[data-sjda-rl-target] option')).map((o) => o.textContent) : [];
check('历史·关联地理环境 只列地理，且带路径标签（中国 > 北京）', geoTexts.indexOf('中国') >= 0 && geoTexts.indexOf('中国 > 北京') >= 0 && geoTexts.indexOf('林知夏') < 0, JSON.stringify(geoTexts));
click(dlgGeo.querySelector('[data-sjda-sheetclose]'));
closeP();

/* ---------- 5e. 全分类关系「改」：无称谓类换对象 / 主要成员改身份（v4.0.4） ---------- */
console.log('\n=== 5e. 每个分类的关系行都有「改」并能改到位 ===');

/* ① 器物页「属于」：改 → 选条目框预选当前 → 换一个角色 */
meta.sjda_base = v2Seed([
  { name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1' }), roleSpec('沈砚', {}, { id: 'r2' })] },
  { name: '器物', items: [{ id: 'k1', title: '青锋剑', fields: { '介绍': '一柄剑' } }] },
]);
fire('G'); openCur(); openCat('器物'); click(P().querySelector('[data-sjda-edititem="k1"]'));
click(pickAttr('[data-sjda-reladdk]', 'data-sjda-reladdk', 'owner|'));
{ const d = P().querySelector('.sjda-sheet'); d.querySelector('[data-sjda-rl-target]').value = 'r1'; click(d.querySelector('[data-sjda-rladdok]')); }
{
  const rc = (baseOf().cats || []).find((c) => c.name === '人物关系');
  check('器物·属于：已加关系（青锋剑 → 林知夏）', !!rc && rc.items.some((x) => x.rel.kind === 'own' && x.rel.a === 'k1' && x.rel.b === 'r1'));
}
check('器物页「属于」行有「改」按钮', !!pickAttr('[data-sjda-reledge]', 'data-sjda-reledge', 'owner|k1|r1'));
click(pickAttr('[data-sjda-reledge]', 'data-sjda-reledge', 'owner|k1|r1'));
const dlgOwnE = P().querySelector('.sjda-sheet');
check('「改」弹选条目框并预选当前对象（林知夏）', !!dlgOwnE && !!dlgOwnE.querySelector('[data-sjda-rl-target]') && dlgOwnE.querySelector('[data-sjda-rl-target]').value === 'r1');
dlgOwnE.querySelector('[data-sjda-rl-target]').value = 'r2';
click(dlgOwnE.querySelector('[data-sjda-rladdok]'));
{
  const es = ((baseOf().cats || []).find((c) => c.name === '人物关系') || { items: [] }).items.filter((x) => x.rel.kind === 'own');
  check('器物·属于 已换成沈砚（旧边删、新边建）', es.length === 1 && es[0].rel.a === 'k1' && es[0].rel.b === 'r2', JSON.stringify(es));
}
check('面板回显换成沈砚', /沈砚/.test(P().querySelector('.sjda-formpage').textContent));
closeP();

/* ② 势力组织页「主要成员」：改身份/职位（prompt） */
meta.sjda_base = v2Seed([
  { name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1' })] },
  { name: '势力组织', items: [orgSpec('青龙会', '宗门帮派', {}, { id: 'o1' })] },
]);
fire('G'); openCur(); openCat('势力组织'); click(P().querySelector('[data-sjda-edititem="o1"]'));
click(pickAttr('[data-sjda-reladdk]', 'data-sjda-reladdk', 'member|'));
{ const d = P().querySelector('.sjda-sheet'); d.querySelector('[data-sjda-rl-target]').value = 'r1'; setInput(d.querySelector('[data-sjda-rl-one]'), '成员'); click(d.querySelector('[data-sjda-rladdok]')); }
check('势力·主要成员：已加（林知夏 成员）', ((baseOf().cats || []).find((c) => c.name === '人物关系') || { items: [] }).items.some((x) => x.rel.kind === 'affil' && x.rel.a === 'r1' && x.rel.b === 'o1' && x.rel.ab === '成员'));
check('势力页主要成员行有「改」按钮', !!pickAttr('[data-sjda-reledge]', 'data-sjda-reledge', 'affil|r1|o1'));
click(pickAttr('[data-sjda-reledge]', 'data-sjda-reledge', 'affil|r1|o1'));
{
  const dlg = P().querySelector('.sjda-sheet');
  check('主要成员「改」→ 弹出面板内输入浮层（身份/职位）', !!dlg && !!dlg.querySelector('[data-sjda-ps-input]'));
  if (dlg && dlg.querySelector('[data-sjda-ps-input]')) {
    dlg.querySelector('[data-sjda-ps-input]').value = '干部';
    click(dlg.querySelector('[data-sjda-psok]'));
  }
  const e = ((baseOf().cats || []).find((c) => c.name === '人物关系') || { items: [] }).items.find((x) => x.rel.kind === 'affil' && x.rel.a === 'r1' && x.rel.b === 'o1');
  check('主要成员「改」→ 身份/职位改成干部', !!e && e.rel.ab === '干部', JSON.stringify(e));
}
closeP();

/* ③ 历史页「关联人物」：改 → 换一个对象 */
meta.sjda_base = v2Seed([
  { name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1' }), roleSpec('沈砚', {}, { id: 'r2' })] },
  { name: '地理环境', items: [geoSpec('中国', {}, { id: 'g1' }), geoSpec('北京', {}, { id: 'g2', parent: 'g1' })] },
  { name: '历史', items: [{ id: 'h1', title: '三年前的大火', fields: { '历史内容': '烧了半座城' } }] },
]);
fire('G'); openCur(); openCat('历史'); click(P().querySelector('[data-sjda-edititem="h1"]'));
click(pickAttr('[data-sjda-reladdk]', 'data-sjda-reladdk', 'aboutRole|'));
{ const d = P().querySelector('.sjda-sheet'); d.querySelector('[data-sjda-rl-target]').value = 'r1'; click(d.querySelector('[data-sjda-rladdok]')); }
check('历史·关联人物：已加（林知夏）', ((baseOf().cats || []).find((c) => c.name === '人物关系') || { items: [] }).items.some((x) => x.rel.kind === 'about' && x.rel.a === 'h1' && x.rel.b === 'r1'));
click(pickAttr('[data-sjda-reledge]', 'data-sjda-reledge', 'aboutRole|h1|r1'));
const dlgAbout = P().querySelector('.sjda-sheet');
check('历史关联「改」预选当前（林知夏）', !!dlgAbout && !!dlgAbout.querySelector('[data-sjda-rl-target]') && dlgAbout.querySelector('[data-sjda-rl-target]').value === 'r1');
dlgAbout.querySelector('[data-sjda-rl-target]').value = 'r2';
click(dlgAbout.querySelector('[data-sjda-rladdok]'));
{
  const es = ((baseOf().cats || []).find((c) => c.name === '人物关系') || { items: [] }).items.filter((x) => x.rel.kind === 'about' && x.rel.a === 'h1');
  check('历史·关联人物 已换成沈砚（旧边删、新边建）', es.length === 1 && es[0].rel.b === 'r2', JSON.stringify(es));
}
closeP();

/* ④ 角色·人物「宠物」：改 → 只列动物、预选当前、换一只 */
meta.sjda_base = v2Seed([
  { name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1' }), roleSpec('沈砚', {}, { id: 'r2' }), animalSpec('旺财', {}, { id: 'a1' }), animalSpec('小黑', {}, { id: 'a2' })] },
]);
fire('G'); openCur(); openCat('角色'); click(P().querySelector('[data-sjda-edititem="r1"]'));
click(pickAttr('[data-sjda-reladdk]', 'data-sjda-reladdk', 'pet|'));
{ const d = P().querySelector('.sjda-sheet'); d.querySelector('[data-sjda-rl-target]').value = 'a1'; click(d.querySelector('[data-sjda-rladdok]')); }
check('角色·宠物：已加（旺财）', ((baseOf().cats || []).find((c) => c.name === '人物关系') || { items: [] }).items.some((x) => x.rel.kind === 'master' && x.rel.a === 'a1' && x.rel.b === 'r1'));
click(pickAttr('[data-sjda-reledge]', 'data-sjda-reledge', 'pet|r1|a1'));
const dlgPet = P().querySelector('.sjda-sheet');
{
  const vals = dlgPet ? Array.from(dlgPet.querySelectorAll('[data-sjda-rl-target] option')).map((o) => o.value) : [];
  check('宠物「改」只列动物（旺财/小黑 在；人物不在）并预选旺财', !!dlgPet && dlgPet.querySelector('[data-sjda-rl-target]').value === 'a1' && vals.indexOf('a1') >= 0 && vals.indexOf('a2') >= 0 && vals.indexOf('r1') < 0 && vals.indexOf('r2') < 0, JSON.stringify(vals));
}
dlgPet.querySelector('[data-sjda-rl-target]').value = 'a2';
click(dlgPet.querySelector('[data-sjda-rladdok]'));
{
  const es = ((baseOf().cats || []).find((c) => c.name === '人物关系') || { items: [] }).items.filter((x) => x.rel.kind === 'master');
  check('宠物已换成小黑（旧边删、新边建）', es.length === 1 && es[0].rel.a === 'a2' && es[0].rel.b === 'r1', JSON.stringify(es));
}
closeP();

/* ---------- 5f. 角色·常住地址（R2）：面板选地理（带路径）+ 单选 + 改 ---------- */
console.log('\n=== 5f. 角色·常住地址：只列地理并带路径 / 单选 / 可改 ===');
meta.sjda_base = v2Seed([
  { name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1' })] },
  { name: '地理环境', items: [geoSpec('中国', {}, { id: 'g1' }), geoSpec('北京', {}, { id: 'g2', parent: 'g1' }), geoSpec('上海', {}, { id: 'g3', parent: 'g1' })] },
]);
fire('G'); openCur(); openCat('角色'); click(P().querySelector('[data-sjda-edititem="r1"]'));
check('人物表单有「常住地址」字段（可不设）', !!P().querySelector('.sjda-formpage .sjda-field[data-sjda-field="常住地址"]'));
click(pickAttr('[data-sjda-reladdk]', 'data-sjda-reladdk', 'addr|'));
const dlgAddr = P().querySelector('.sjda-sheet');
{
  const texts = dlgAddr ? Array.from(dlgAddr.querySelectorAll('[data-sjda-rl-target] option')).map((o) => o.textContent) : [];
  check('常住地址弹框只列地理环境，且带路径标签', texts.indexOf('中国 > 北京') >= 0 && texts.indexOf('中国 > 上海') >= 0 && texts.indexOf('林知夏') < 0, JSON.stringify(texts));
  dlgAddr.querySelector('[data-sjda-rl-target]').value = 'g2';
  click(dlgAddr.querySelector('[data-sjda-rladdok]'));
}
{
  const e = ((baseOf().cats || []).find((c) => c.name === '人物关系') || { items: [] }).items.find((x) => x.rel.kind === 'addr');
  check('常住地址落库（林知夏 → 北京）', !!e && e.rel.a === 'r1' && e.rel.b === 'g2', JSON.stringify(e));
}
check('面板显示「北京」且单槽位已满不再显示添加按钮', /北京/.test(P().querySelector('.sjda-formpage .sjda-field[data-sjda-field="常住地址"]').textContent) && !pickAttr('[data-sjda-reladdk]', 'data-sjda-reladdk', 'addr|'));
click(pickAttr('[data-sjda-reledge]', 'data-sjda-reledge', 'addr|r1|g2'));
const dlgAddrE = P().querySelector('.sjda-sheet');
check('常住地址「改」预选当前北京', !!dlgAddrE && dlgAddrE.querySelector('[data-sjda-rl-target]').value === 'g2');
dlgAddrE.querySelector('[data-sjda-rl-target]').value = 'g3';
click(dlgAddrE.querySelector('[data-sjda-rladdok]'));
{
  const es = ((baseOf().cats || []).find((c) => c.name === '人物关系') || { items: [] }).items.filter((x) => x.rel.kind === 'addr');
  check('常住地址已改成上海（仍只有 1 条）', es.length === 1 && es[0].rel.b === 'g3', JSON.stringify(es));
}
closeP();

/* ---------- 5g. 势力组织：位置字段（R8，只列地理 / 标签可空 / 多地点 / 可改） ---------- */
console.log('\n=== 5g. 势力组织：位置字段（只列地理 / 标签可空 / 多地点 / 改标签） ===');
meta.sjda_base = v2Seed([
  { name: '势力组织', items: [orgSpec('青藤中学', '学校', {}, { id: 'o1' })] },
  { name: '地理环境', items: [geoSpec('中国', {}, { id: 'g1' }), geoSpec('北京', {}, { id: 'g2', parent: 'g1' }), geoSpec('上海', {}, { id: 'g3', parent: 'g1' })] },
]);
fire('G'); openCur(); openCat('势力组织'); click(P().querySelector('[data-sjda-edititem="o1"]'));
{
  const names = Array.from(P().querySelectorAll('.sjda-field')).map((d) => d.getAttribute('data-sjda-field')).filter(Boolean);
  check('势力编辑页字段顺序：类型|标题|介绍|位置|主要成员|势力关系（直填在上、关系在下）', names.join('|') === '二级|标题|介绍|位置|主要成员|势力关系', names.join('|'));
}
click(pickAttr('[data-sjda-reladdk]', 'data-sjda-reladdk', 'place|'));
const dlgPlace = P().querySelector('.sjda-sheet');
{
  const texts = dlgPlace ? Array.from(dlgPlace.querySelectorAll('[data-sjda-rl-target] option')).map((o) => o.textContent) : [];
  check('位置弹框只列地理环境（带路径），不含势力', texts.indexOf('中国 > 北京') >= 0 && texts.indexOf('中国 > 上海') >= 0 && texts.indexOf('青藤中学') < 0, JSON.stringify(texts));
  check('位置标签可留空（无必填 *）', (() => { const inp = dlgPlace.querySelector('[data-sjda-rl-one]'); const f = inp && inp.closest('.sjda-field'); return !!inp && !!f && !f.querySelector('.sjda-freq'); })());
  dlgPlace.querySelector('[data-sjda-rl-target]').value = 'g2';
  dlgPlace.querySelector('[data-sjda-rl-one]').value = '主校区';
  click(dlgPlace.querySelector('[data-sjda-rladdok]'));
}
{
  const es = ((baseOf().cats || []).find((c) => c.name === '人物关系') || { items: [] }).items.filter((x) => x.rel.kind === 'place');
  check('位置落库（青藤中学 → 北京，主校区）', es.length === 1 && es[0].rel.a === 'o1' && es[0].rel.b === 'g2' && es[0].rel.ab === '主校区', JSON.stringify(es));
}
check('势力页显示「北京（主校区）」', /北京（主校区）/.test(P().querySelector('.sjda-field[data-sjda-field="位置"]').textContent));
click(pickAttr('[data-sjda-reladdk]', 'data-sjda-reladdk', 'place|'));
{
  const d = P().querySelector('.sjda-sheet');
  d.querySelector('[data-sjda-rl-target]').value = 'g3';
  click(d.querySelector('[data-sjda-rladdok]'));
}
check('位置多地点：北京（主校区）+ 上海（无标签，不带括号）', (() => {
  const t = P().querySelector('.sjda-field[data-sjda-field="位置"]').textContent;
  return /北京（主校区）/.test(t) && /上海/.test(t) && !/上海（/.test(t) && ((baseOf().cats || []).find((c) => c.name === '人物关系') || { items: [] }).items.filter((x) => x.rel.kind === 'place').length === 2;
})());
click(pickAttr('[data-sjda-reledge]', 'data-sjda-reledge', 'place|o1|g2'));
{
  const d = P().querySelector('.sjda-sheet');
  check('位置「改」：预选当前地点并预填标签（主校区）', !!d && d.querySelector('[data-sjda-rl-target]').value === 'g2' && d.querySelector('[data-sjda-rl-one]').value === '主校区');
  d.querySelector('[data-sjda-rl-one]').value = '本部';
  click(d.querySelector('[data-sjda-rladdok]'));
}
{
  const es = ((baseOf().cats || []).find((c) => c.name === '人物关系') || { items: [] }).items.filter((x) => x.rel.kind === 'place');
  check('位置改标签：主校区 → 本部（同一地点，仍 2 条）', es.length === 2 && es.some((x) => x.rel.a === 'o1' && x.rel.b === 'g2' && x.rel.ab === '本部'), JSON.stringify(es));
}
closeP();

/* ---------- 5h. 位置按地理树归并（v4.0.14）：写时归一 / 旧数据折叠提示 / 地理改上级触发 ---------- */
console.log('\n=== 5h. 位置按地理树归并（写时归一 / 旧数据折叠提示 / 地理改上级） ===');
meta.sjda_base = v2Seed([
  { name: '势力组织', items: [orgSpec('青藤中学', '学校', {}, { id: 'o1' })] },
  { name: '地理环境', items: [
    geoSpec('中国', {}, { id: 'g1' }), geoSpec('北京', {}, { id: 'g2', parent: 'g1' }),
    geoSpec('海淀区', {}, { id: 'g4', parent: 'g2' }), geoSpec('上海', {}, { id: 'g3', parent: 'g1' }),
  ] },
]);
openCur(); openCat('势力组织'); click(P().querySelector('[data-sjda-edititem="o1"]'));
click(pickAttr('[data-sjda-reladdk]', 'data-sjda-reladdk', 'place|'));
{
  const d = P().querySelector('.sjda-sheet');
  d.querySelector('[data-sjda-rl-target]').value = 'g2';
  d.querySelector('[data-sjda-rl-one]').value = '主校区';
  click(d.querySelector('[data-sjda-rladdok]'));
}
check('前置：位置 北京（主校区）', (((baseOf().cats || []).find((c) => c.name === '人物关系') || { items: [] }).items || []).some((e) => e.rel && e.rel.kind === 'place' && e.rel.b === 'g2' && e.rel.ab === '主校区'));
toastLog.length = 0;
click(pickAttr('[data-sjda-reladdk]', 'data-sjda-reladdk', 'place|'));
{
  const d = P().querySelector('.sjda-sheet');
  d.querySelector('[data-sjda-rl-target]').value = 'g4';
  click(d.querySelector('[data-sjda-rladdok]'));
}
{
  const es = (((baseOf().cats || []).find((c) => c.name === '人物关系') || { items: [] }).items || []).filter((e) => e.rel && e.rel.kind === 'place' && e.rel.a === 'o1');
  check('面板加更具体位置 海淀区 → 自动吸收 北京，只留 1 条且继承「主校区」', es.length === 1 && es[0].rel.b === 'g4' && es[0].rel.ab === '主校区', JSON.stringify(es));
  check('提示已合并（toast 含 北京 → 海淀区）', toastLog.some((x) => /合并/.test(x[1]) && /北京 → 海淀区/.test(x[1])), JSON.stringify(toastLog));
  const t = P().querySelector('.sjda-field[data-sjda-field="位置"]').textContent;
  check('势力页只显示「海淀区（主校区）」', /海淀区（主校区）/.test(t) && !/北京（主校区）/.test(t), t);
}
closeP();

/* 旧数据（未经写时归一）读时折叠 + 面板提示 */
meta.sjda_base = v2Seed([
  { name: '势力组织', items: [orgSpec('青藤中学', '学校', {}, { id: 'o1' })] },
  { name: '地理环境', items: [geoSpec('北京', {}, { id: 'g2' }), geoSpec('海淀区', {}, { id: 'g4', parent: 'g2' })] },
  { name: '人物关系', items: [
    { title: '青藤中学↔北京', rel: { kind: 'place', a: 'o1', b: 'g2', ab: '主校区' } },
    { title: '青藤中学↔海淀区', rel: { kind: 'place', a: 'o1', b: 'g4' } },
  ] },
]);
openCur(); openCat('势力组织'); click(P().querySelector('[data-sjda-edititem="o1"]'));
{
  const fld = P().querySelector('.sjda-field[data-sjda-field="位置"]');
  check('旧数据折叠显示：只 1 行「海淀区（主校区）」+ 提示「已按地理层级合并：北京 → 海淀区（主校区）」',
    fld.querySelectorAll('.sjda-relrow').length === 1 && /海淀区（主校区）/.test(fld.textContent) && /已按地理层级合并：北京 → 海淀区（主校区）/.test(fld.textContent), fld.textContent);
}
closeP();

/* 地理条目改上级（面板保存）→ 触发一次归一 */
meta.sjda_base = v2Seed([
  { name: '势力组织', items: [orgSpec('青藤中学', '学校', {}, { id: 'o1' })] },
  { name: '地理环境', items: [geoSpec('北京', {}, { id: 'g2' }), geoSpec('海淀区', {}, { id: 'g4' })] },
  { name: '人物关系', items: [
    { title: '青藤中学↔北京', rel: { kind: 'place', a: 'o1', b: 'g2', ab: '主校区' } },
    { title: '青藤中学↔海淀区', rel: { kind: 'place', a: 'o1', b: 'g4', ab: '主校区' } },
  ] },
]);
openCur(); openCat('地理环境'); click(P().querySelector('[data-sjda-edititem="g4"]'));
{
  const ps = P().querySelector('[data-sjda-f-parent]');
  check('地理编辑页有上级下拉', !!ps);
  if (ps) { ps.value = 'g2'; click(P().querySelector('[data-sjda-saveitem]')); }
}
{
  const es = (((baseOf().cats || []).find((c) => c.name === '人物关系') || { items: [] }).items || []).filter((e) => e.rel && e.rel.kind === 'place');
  check('地理改上级（海淀区→北京）后面板触发归一：同链同标签 → 只留 海淀区（主校区）', es.length === 1 && es[0].rel.b === 'g4' && es[0].rel.ab === '主校区', JSON.stringify(es) + ' toast=' + JSON.stringify(toastLog.slice(-2)));
}
closeP();

/* ---------- 5i. 地理环境「位置」可空（v4.0.15）：表单无必填 * / 只填介绍可保存 ---------- */
console.log('\n=== 5i. 地理环境「位置」可空（表单 / 保存） ===');
meta.sjda_base = v2Seed([
  { name: '地理环境', items: [geoSpec('北京', {}, { id: 'g2' })] },
]);
openCur(); openCat('地理环境');
click(P().querySelector('[data-sjda-addchild="g2"]'));
{
  const posField = P().querySelector('.sjda-field[data-sjda-field="位置"]');
  const introField = P().querySelector('.sjda-field[data-sjda-field="介绍"]');
  check('地理表单：「位置」无必填 *，「介绍」保留必填 *', !!posField && !!introField && !posField.querySelector('.sjda-freq') && !!introField.querySelector('.sjda-freq'));
  setInput(P().querySelector('[data-sjda-f-title]'), '海淀区');
  setInput(P().querySelector('[data-sjda-f="介绍"]'), '科教区');
  click(P().querySelector('[data-sjda-saveitem]'));
}
{
  const hd = itemOf('地理环境', '海淀区');
  check('只填 介绍（不填 位置）可保存地理子条目', !!hd && hd.parent === 'g2' && hd.fields['介绍'] === '科教区' && !hd.fields['位置'], JSON.stringify(hd));
}
closeP();

/* ---------- 5j. 无关系分类不显示「跟随关系」（v5.0.0 修：世界规则 / 律法制度 / 力量体系 不参与关系） ---------- */
console.log('\n=== 5j. 无关系分类不显示「跟随关系」选项 ===');
meta.sjda_base = v2Seed([
  { name: '世界规则', items: [{ title: '宵禁', fields: { '适用范围': '全城', '规则内容': '入夜后不得上街。' }, id: 'w1' }] },
  { name: '地理环境', items: [geoSpec('北京', {}, { id: 'g2' })] },
]);
openCur(); openCat('世界规则'); click(P().querySelector('[data-sjda-edititem="w1"]'));
{
  const adv = P().querySelector('.sjda-adv');
  check('世界规则表单：高级区无「跟随关系」勾选、标题不含跟随关系', !!adv && !adv.querySelector('[data-sjda-f-follow]') && !/跟随关系/.test(adv.querySelector('summary').textContent), adv ? adv.querySelector('summary').textContent : 'no adv');
  check('世界规则表单：无「跟随关系」提示条', !P().querySelector('.sjda-relfollowhint'));
  check('世界规则表单：触发词 / 粘性 / 锁定仍保留', !!adv.querySelector('[data-sjda-f-trigger]') && !!adv.querySelector('[data-sjda-f-sticky]') && !!adv.querySelector('[data-sjda-f-lock]'));
}
closeP();
openCur(); openCat('地理环境'); click(P().querySelector('[data-sjda-edititem="g2"]'));
{
  const adv = P().querySelector('.sjda-adv');
  check('地理环境（参与 R2/R7/R8）仍保留「跟随关系」', !!adv && !!adv.querySelector('[data-sjda-f-follow]') && /跟随关系/.test(adv.querySelector('summary').textContent));
}
closeP();

/* ---------- 5j2. v5.3.1：器物归属隐式跟随徽标 + 建议上限 5000 ---------- */
console.log('\n=== 5j2. 器物隐式跟随徽标 / 建议上限 5000 ===');
{
  meta.sjda_base = v2Seed([
    { name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1' })] },
    { name: '器物', items: [
      { id: 'k1', title: '青锋剑', fields: { '介绍': '剑' }, trigger: ['青锋剑'] },
      { id: 'k2', title: '断水刀', fields: { '介绍': '刀' }, trigger: ['断水刀'] },
      { id: 'k3', title: '常驻物', fields: { '介绍': '常驻' } },
      { id: 'k4', title: '铁尺', fields: { '介绍': '尺' }, trigger: ['铁尺'], follow: true },
    ] },
    { name: '人物关系', items: [{ rel: { kind: 'own', a: 'k1', b: 'r1' } }] },
  ]);
  openCur(); openCat('器物');
  const badgeOf = (id) => { const card = P().querySelector('[data-sjda-itemcard="' + id + '"]'); return card ? (Array.from(card.querySelectorAll('.sjda-kind')).find((x) => x.textContent.trim() === '跟随') || null) : null; };
  check('器物卡：有归属关系 + 有触发词的器物（未勾跟随）显示「跟随」徽标（title 注明器物归属自动跟随）', (() => { const b = badgeOf('k1'); return !!b && /器物归属自动跟随/.test(b.getAttribute('title') || ''); })());
  check('器物卡：无归属关系的器物（断水刀）不显示「跟随」徽标', !badgeOf('k2'));
  check('器物卡：常驻器物（无触发词）不显示「跟随」徽标（本来就每轮注入）', !badgeOf('k3'));
  check('器物卡：手动勾「跟随关系」的器物显示「跟随」徽标（title 仍是跟随关系）', (() => { const b = badgeOf('k4'); return !!b && /跟随关系/.test(b.getAttribute('title') || ''); })());
  click(P().querySelector('[data-sjda-tab="inj"]'));
  const tip = P().querySelector('.sjda-injtip');
  check('注入页体量分布：建议上限文案 = 5000（v5.3.1：3000 → 5000）', !!tip && /建议上限 5000/.test(tip.textContent), tip && tip.textContent);
  click(P().querySelector('[data-sjda-tab="cur"]'));
  closeP();
}

/* ---------- 5k. 玩家页（v5.0.0）：默认页签 / 自动创建 / 身份 / 关系 / 金钱 / 物品 / 注入 / 开关 ---------- */
console.log('\n=== 5k. 玩家页（自动创建 / 身份 / 关系 / 金钱 / 物品 / 注入 / 开关） ===');
meta.sjda_base = v2Seed([
  { name: '势力组织', items: [orgSpec('青藤中学', '学校', {}, { id: 'o1' })] },
  { name: '地理环境', items: [geoSpec('北京', {}, { id: 'g1' })] },
  { name: '角色', items: [roleSpec('沈砚', {}, { id: 'r1' }), animalSpec('旺财', {}, { id: 'a1' })] },
  { name: '器物', items: [{ title: '青锋剑', fields: { '介绍': '一把剑' }, id: 'it1' }] },
]);
ctx.name1 = '林知夏';
const injTxt = () => { const o = injections['sjda_base'] || {}; return (o.value != null) ? o.value : (o['value'] || ''); };
btnHandlers['编辑世界基底（自动）']();
if (!P().querySelector('[data-sjda-player]')) click(P().querySelector('[data-sjda-tab="player"]'));
{
  const tabs = Array.from(P().querySelectorAll('[data-sjda-tab]')).map((b) => b.textContent.trim());
  check('页签顺序：玩家｜设定｜剧情｜设定方向｜反馈｜注入｜配置（剧情引擎已移除）', tabs.join('|') === '玩家|设定|剧情|设定方向|反馈|注入|配置', tabs.join('|'));
  const pl = itemOf('角色', '<user>');
  check('首次打开玩家页自动创建玩家（id=player、player:true、默认名存 <user> 宏）', !!pl && pl.player === true && pl.id === 'player' && pl.sub === '人物' && pl.title === '<user>', JSON.stringify(pl));
  check('注入时 <user> 宏换成当前用户角色名（【玩家】头行 = 林知夏｜玩家）', injTxt().includes('【玩家】\n林知夏｜玩家'), injTxt().slice(0, 120));
  check('玩家页默认是资料页（查看态 data-sjda-pmode="view"）：无任何常驻输入框（data-sjda-pf）+「编辑资料」按钮；只有当前动作卡（无下一步计划 / 无当前状态按钮）', (() => {
    const root = P().querySelector('[data-sjda-player]');
    return !!root && root.getAttribute('data-sjda-pmode') === 'view' && !P().querySelector('[data-sjda-player] [data-sjda-pf]')
      && !!P().querySelector('[data-sjda-pedit]') && !P().querySelector('[data-sjda-pstate]')
      && P().querySelector('[data-sjda-pfview="名称"]').textContent.trim() === '<user>'
      && ['外貌', '衣装', '爱好', '习惯', '性癖', '补充'].every((k) => !!P().querySelector('[data-sjda-player] [data-sjda-pfview="' + k + '"]'))
      && !!P().querySelector('[data-sjda-player] [data-sjda-pfview="当前动作"]')
      && !P().querySelector('[data-sjda-player] [data-sjda-pfview="下一步计划"]')
      && /未填写/.test(P().querySelector('[data-sjda-player]').textContent);
  })());
  check('资料页其余区块仍在（所属势力 / 宠物 / 角色关系 / 常住地址 / 金钱 / 物品）', (() => {
    const names = Array.from(P().querySelectorAll('[data-sjda-player] [data-sjda-pfield]')).map((el) => el.getAttribute('data-sjda-pfield'));
    return ['所属势力', '宠物', '角色关系', '常住地址', '金钱', '物品'].every((k) => names.indexOf(k) >= 0);
  })());
}
/* v5.3.2 资料页 →「编辑资料」进入编辑模式（有输入框 + 保存/取消）→ 保存回资料页 */
click(P().querySelector('[data-sjda-pedit]'));
{
  const root = P().querySelector('[data-sjda-player]');
  check('点「编辑资料」→ 编辑模式（data-sjda-pmode="edit"）：出现输入框（名称/性别/年龄/种族/外貌/衣装/爱好/补充/当前动作）+ 保存资料 / 取消；关系/金钱/物品区不在编辑页', !!root && root.getAttribute('data-sjda-pmode') === 'edit'
    && P().querySelector('[data-sjda-pf="名称"]').value === '<user>'
    && ['性别', '年龄', '种族', '外貌', '衣装', '爱好', '习惯', '性癖', '补充', '当前动作'].every((k) => !!P().querySelector('[data-sjda-pf="' + k + '"]'))
    && !!P().querySelector('[data-sjda-psave]') && !!P().querySelector('[data-sjda-pcancel]')
    && !P().querySelector('[data-sjda-pfield="金钱"]'));
}
/* 改名后切 persona 不再自动同步 */
setInput(P().querySelector('[data-sjda-pf="名称"]'), '林夏');
setInput(P().querySelector('[data-sjda-pf="性别"]'), '女');
setInput(P().querySelector('[data-sjda-pf="年龄"]'), '17');
setInput(P().querySelector('[data-sjda-pf="种族"]'), '人类');
setInput(P().querySelector('[data-sjda-pf="外貌"]'), '短发');
setInput(P().querySelector('[data-sjda-pf="衣装"]'), '校服');
setInput(P().querySelector('[data-sjda-pf="爱好"]'), '看书');
setInput(P().querySelector('[data-sjda-pf="习惯"]'), '睡前爱听歌');
setInput(P().querySelector('[data-sjda-pf="性癖"]'), '喜欢拥抱');
setInput(P().querySelector('[data-sjda-pf="补充"]'), '左眼角有痣');
setInput(P().querySelector('[data-sjda-pf="当前动作"]'), '在教室等人');
click(P().querySelector('[data-sjda-psave]'));
{
  const pl = itemOf('角色', '林夏');
  check('保存资料：名称 + 玩家独有字段 衣装 + 其余字段（含习惯 / 性癖 / 当前动作）落库', !!pl && pl.player === true && pl.fields['衣装'] === '校服' && pl.fields['年龄'] === '17' && pl.fields['习惯'] === '睡前爱听歌' && pl.fields['性癖'] === '喜欢拥抱' && pl.fields['补充'] === '左眼角有痣' && pl.fields['当前动作'] === '在教室等人' && !('下一步计划' in pl.fields), JSON.stringify(pl && pl.fields));
  check('保存后退出编辑、回到资料页：只读呈现 名字 / 标签（女·17·人类）/ 外在段落（短发 / 校服 / 左眼角有痣 / 看书 / 习惯 / 性癖）', P().querySelector('[data-sjda-player]').getAttribute('data-sjda-pmode') === 'view' && !P().querySelector('[data-sjda-pf="名称"]')
    && P().querySelector('[data-sjda-pfview="名称"]').textContent.trim() === '林夏'
    && /女/.test(P().querySelector('.sjda-pftags').textContent) && /17/.test(P().querySelector('.sjda-pftags').textContent) && /人类/.test(P().querySelector('.sjda-pftags').textContent)
    && /短发/.test(P().querySelector('[data-sjda-pfview="外貌"]').textContent) && /校服/.test(P().querySelector('[data-sjda-pfview="衣装"]').textContent)
    && /左眼角有痣/.test(P().querySelector('[data-sjda-pfview="补充"]').textContent) && /看书/.test(P().querySelector('[data-sjda-pfview="爱好"]').textContent)
    && /睡前爱听歌/.test(P().querySelector('[data-sjda-pfview="习惯"]').textContent) && /喜欢拥抱/.test(P().querySelector('[data-sjda-pfview="性癖"]').textContent)
    && /在教室等人/.test(P().querySelector('[data-sjda-pfview="当前动作"]').textContent));
}
/* v6.0.0：玩家状态浮层取消，当前动作并入编辑资料（上面已保存 在教室等人） */
{
  check('玩家页不再有「当前状态」按钮 / 玩家状态浮层；玩家字段无 下一步计划 / 内心想法', !P().querySelector('[data-sjda-pstate]') && !P().querySelector('.sjda-sheet')
    && itemOf('角色', '林夏').fields['当前动作'] === '在教室等人' && !('下一步计划' in itemOf('角色', '林夏').fields) && !('内心想法' in itemOf('角色', '林夏').fields), JSON.stringify(itemOf('角色', '林夏').fields));
}
{
  ctx.name1 = '别人';
  closeP();
  btnHandlers['编辑世界基底（自动）']();
  const pl = itemOf('角色', '林夏');
  check('切换 persona 后再开面板：玩家名不自动变（仍是 林夏）', !!pl && pl.title === '林夏' && !itemOf('角色', '别人'), JSON.stringify(catOf('角色').items.map((x) => x.title)));
}
/* 重名校验（在编辑模式里点保存 → 拦下、留在编辑态；取消 → 回资料页、不落盘） */
click(P().querySelector('[data-sjda-pedit]'));
toastLog.length = 0;
setInput(P().querySelector('[data-sjda-pf="名称"]'), '沈砚');
click(P().querySelector('[data-sjda-psave]'));
check('玩家名与已有角色重名 → 拦下（留在编辑模式、不写盘）', (() => { const pl = itemOf('角色', '林夏'); return !!pl && pl.player === true && pl.title === '林夏' && toastLog.some((t) => /同名角色/.test(t[1])) && P().querySelector('[data-sjda-player]').getAttribute('data-sjda-pmode') === 'edit'; })(), JSON.stringify(toastLog.slice(-1)));
click(P().querySelector('[data-sjda-pcancel]'));
check('取消编辑 → 回到资料页、改动丢弃（名称仍是 林夏）', P().querySelector('[data-sjda-player]').getAttribute('data-sjda-pmode') === 'view' && (() => { const pl = itemOf('角色', '林夏'); return !!pl && pl.player === true && pl.title === '林夏'; })());
/* 关系：所属势力 / 角色关系 / 宠物 */
click(P().querySelector('[data-sjda-reladdk="affil|player"]'));
{
  const d = P().querySelector('.sjda-sheet');
  d.querySelector('[data-sjda-rl-target]').value = 'o1';
  d.querySelector('[data-sjda-rl-one]').value = '学生';
  click(d.querySelector('[data-sjda-rladdok]'));
}
check('玩家 · 所属势力（R4 隶属）：青藤中学（学生）落库并显示', (((baseOf().cats || []).find((c) => c.name === '人物关系') || { items: [] }).items || []).some((e) => e.rel.kind === 'affil' && e.rel.a === 'player' && e.rel.b === 'o1' && e.rel.ab === '学生') && /青藤中学（学生）/.test(P().querySelector('[data-sjda-pfield="所属势力"]').textContent));
click(P().querySelector('[data-sjda-reladdk="role|player"]'));
{
  const d = P().querySelector('.sjda-sheet');
  d.querySelector('[data-sjda-rl-target]').value = 'r1';
  d.querySelector('[data-sjda-rl-my]').value = '同学';
  d.querySelector('[data-sjda-rl-back]').value = '同学';
  click(d.querySelector('[data-sjda-rladdok]'));
}
check('玩家 · 角色关系（R1）：与沈砚 同学落库并显示', /沈砚（同学）/.test(P().querySelector('[data-sjda-pfield="角色关系"]').textContent));
click(P().querySelector('[data-sjda-reladdk="pet|player"]'));
{
  const d = P().querySelector('.sjda-sheet');
  d.querySelector('[data-sjda-rl-target]').value = 'a1';
  click(d.querySelector('[data-sjda-rladdok]'));
}
check('玩家 · 宠物（R6 主人 = 玩家）：旺财落库并显示', (((baseOf().cats || []).find((c) => c.name === '人物关系') || { items: [] }).items || []).some((e) => e.rel.kind === 'master' && e.rel.a === 'a1' && e.rel.b === 'player') && /旺财/.test(P().querySelector('[data-sjda-pfield="宠物"]').textContent));
/* 金钱：币种 → 账户 → 负债 */
click(P().querySelector('[data-sjda-pcutnew]'));
{
  const sh = P().querySelector('.sjda-sheet');
  sh.querySelector('[data-sjda-pc-name]').value = '人民币';
  sh.querySelector('[data-sjda-pc-sym]').value = '¥';
  sh.querySelector('[data-sjda-pc-units]').value = '元,角:10,分:10';
  click(sh.querySelector('[data-sjda-pcurok]'));
}
check('货币设置：添加币种 人民币（元,角:10,分:10）→ 自动成为基准', (() => { const m = itemOf('角色', '林夏').playerExt.money; return m.currencies.length === 1 && m.currencies[0].name === '人民币' && m.currencies[0].units.length === 3 && m.base === m.currencies[0].id; })(), JSON.stringify(itemOf('角色', '林夏').playerExt.money));
click(P().querySelector('[data-sjda-pcutnew]'));
{
  const sh = P().querySelector('.sjda-sheet');
  sh.querySelector('[data-sjda-pc-name]').value = '美元';
  sh.querySelector('[data-sjda-pc-units]').value = '美元,美分:100';
  sh.querySelector('[data-sjda-pc-rate]').value = '7.2';
  click(sh.querySelector('[data-sjda-pcurok]'));
}
click(P().querySelector('[data-sjda-pacctnew]'));
{
  const sh = P().querySelector('.sjda-sheet');
  sh.querySelector('[data-sjda-pa-name]').value = '现金';
  sh.querySelector('[data-sjda-pa-bal]').value = '320元';
  click(sh.querySelector('[data-sjda-pacctok]'));
}
click(P().querySelector('[data-sjda-pacctnew]'));
{
  const sh = P().querySelector('.sjda-sheet');
  sh.querySelector('[data-sjda-pa-name]').value = '银行卡';
  const c2 = itemOf('角色', '林夏').playerExt.money.currencies.find((c) => c.name === '美元').id;
  sh.querySelector('[data-sjda-pa-cur]').value = c2;
  sh.querySelector('[data-sjda-pa-bal]').value = '100美元';
  click(sh.querySelector('[data-sjda-pacctok]'));
}
{
  const m = itemOf('角色', '林夏').playerExt.money;
  check('账户落库：现金 320.00元（32000 分）+ 银行卡 100.00美元（10000 美分）', m.accounts.length === 2 && m.accounts[0].balance === 32000 && m.accounts[1].balance === 10000, JSON.stringify(m.accounts));
  check('汇总：资产合计折算基准币 1040.00元', /资产合计\s*1040\.00元/.test(P().querySelector('[data-sjda-pfield="金钱"]').textContent), P().querySelector('[data-sjda-pfield="金钱"]').textContent.slice(0, 200));
}
click(P().querySelector('[data-sjda-pdbtnew]'));
{
  const sh = P().querySelector('.sjda-sheet');
  sh.querySelector('[data-sjda-pd-cred]').value = '房东';
  sh.querySelector('[data-sjda-pd-amt]').value = '50美元';
  const c2 = itemOf('角色', '林夏').playerExt.money.currencies.find((c) => c.name === '美元').id;
  sh.querySelector('[data-sjda-pd-cur]').value = c2;
  sh.querySelector('[data-sjda-pd-note]').value = '房租';
  click(sh.querySelector('[data-sjda-pdbtok]'));
}
{
  const m = itemOf('角色', '林夏').playerExt.money;
  check('负债落库（房东 50.00美元 · 房租）+ 汇总 负债合计 360.00元 / 净资产 680.00元', m.debts.length === 1 && m.debts[0].creditor === '房东' && m.debts[0].amount === 5000 && /负债合计\s*360\.00元/.test(P().querySelector('[data-sjda-pfield="金钱"]').textContent) && /净资产\s*680\.00元/.test(P().querySelector('[data-sjda-pfield="金钱"]').textContent), JSON.stringify(m.debts));
}
/* 账户「改」：余额 320元 → 250元 */
click(pickAttr('[data-sjda-pacctedit]', 'data-sjda-pacctedit', ''));
{
  const sh = P().querySelector('.sjda-sheet');
  sh.querySelector('[data-sjda-pa-bal]').value = '250元';
  click(sh.querySelector('[data-sjda-pacctok]'));
}
check('账户改余额：现金 → 250.00元（资产合计 970.00元）', itemOf('角色', '林夏').playerExt.money.accounts[0].balance === 25000 && /资产合计\s*970\.00元/.test(P().querySelector('[data-sjda-pfield="金钱"]').textContent), P().querySelector('[data-sjda-pfield="金钱"]').textContent.slice(0, 120));
/* 账户删（v5.2.0 优化 3）：有余额且没有其他同币种接收账户 → 挡下，不能虚空删 */
{
  const dels = Array.from(P().querySelectorAll('[data-sjda-pacctdel]'));
  click(dels[1]);
  const m = itemOf('角色', '林夏').playerExt.money;
  check('删除有余额且无同币种接收账户的账户 → 挡下（账户仍在、余额不变），toast 提示不能虚空删',
    m.accounts.length === 2 && m.accounts.some((a) => a.name === '银行卡' && a.balance === 10000)
    && toastLog.some((t) => t[0] === 'warning' && /没有其他同币种账户|不能虚空删/.test(t[1])),
    JSON.stringify(toastLog.slice(-1)) + ' | ' + JSON.stringify(m.accounts));
}
/* 物品 */
click(P().querySelector('[data-sjda-pitemnew]'));
{
  const sh = P().querySelector('.sjda-sheet');
  sh.querySelector('[data-sjda-pi-name]').value = '钥匙';
  sh.querySelector('[data-sjda-pi-qty]').value = '2';
  click(sh.querySelector('[data-sjda-pitemok]'));
}
click(P().querySelector('[data-sjda-pitemnew]'));
{
  const sh = P().querySelector('.sjda-sheet');
  sh.querySelector('[data-sjda-pi-name]').value = '旧日记';
  sh.querySelector('[data-sjda-pi-qty]').value = '1';
  sh.querySelector('[data-sjda-pi-loc]').value = '家中';
  click(sh.querySelector('[data-sjda-pitemok]'));
}
click(P().querySelector('[data-sjda-pitemnew]'));
{
  const sh = P().querySelector('.sjda-sheet');
  sh.querySelector('[data-sjda-pi-name]').value = '青锋剑';
  sh.querySelector('[data-sjda-pi-qty]').value = '1';
  sh.querySelector('[data-sjda-pi-relic]').value = 'it1';
  click(sh.querySelector('[data-sjda-pitemok]'));
}
{
  const its = itemOf('角色', '林夏').playerExt.items;
  check('物品落库：钥匙×2（随身）/ 旧日记（家中）/ 青锋剑（关联器物）', its.length === 3 && its.find((x) => x.name === '钥匙').qty === 2 && its.find((x) => x.name === '旧日记').loc === '家中' && its.find((x) => x.name === '青锋剑').relic === 'it1', JSON.stringify(its));
  const t = P().querySelector('[data-sjda-pfield="物品"]').textContent;
  check('物品区：随身显示 钥匙 ×2；其他物品显示 位置：家中；关联器物显示 青锋剑', /钥匙 ×2/.test(t) && /旧日记 · 位置：家中/.test(t) && /关联器物：青锋剑/.test(t), t);
}
/* 物品「改」：钥匙 → 数量 3、位置 储物戒 */
{
  const k = itemOf('角色', '林夏').playerExt.items.find((x) => x.name === '钥匙');
  click(P().querySelector('[data-sjda-pitemedit="' + k.id + '"]'));
  const sh = P().querySelector('.sjda-sheet');
  sh.querySelector('[data-sjda-pi-qty]').value = '3';
  sh.querySelector('[data-sjda-pi-loc]').value = '储物戒';
  click(sh.querySelector('[data-sjda-pitemok]'));
}
check('物品改数量 / 位置：钥匙 ×3 → 其他物品（储物戒）', (() => { const k = itemOf('角色', '林夏').playerExt.items.find((x) => x.name === '钥匙'); const t = P().querySelector('[data-sjda-pfield="物品"]').textContent; return k.qty === 3 && k.loc === '储物戒' && /钥匙 ×3 · 位置：储物戒/.test(t); })(), P().querySelector('[data-sjda-pfield="物品"]').textContent);
/* 注入块：玩家页改动后已刷新 */
{
  const v = injTxt();
  check('注入：【玩家】块置顶，含 名称 / 衣装 / 所属 / 宠物 / 关系 / 金钱 / 负债 / 物品 / 维护指引', v.indexOf('<world_auto>\n【玩家】') >= 0 && v.includes('林夏（女·17·人类）｜玩家') && v.includes('衣装：校服') && v.includes('所属：青藤中学（学生）') && v.includes('宠物：旺财') && v.includes('关系：沈砚（同学）') && v.includes('现金 250.00元') && v.includes('银行卡 100.00美元') && v.includes('负债：房东 50.00美元（房租）') && v.includes('钥匙×3（储物戒）') && v.includes('【玩家维护】'), v.slice(0, 600));
}
/* 设定页隐身 + 关系里标注（玩家） */
click(P().querySelector('[data-sjda-tab="cur"]'));
{
  const roleRow = Array.from(P().querySelectorAll('.sjda-catrow')).find((c) => c.querySelector('.sjda-cardname').textContent === '角色');
  check('设定页角色计数不含玩家（2 条：沈砚 / 旺财）', roleRow && roleRow.querySelector('.sjda-badge').textContent === '2', roleRow ? roleRow.querySelector('.sjda-badge').textContent : 'no row');
  openCat('角色');
  check('设定页角色列表不显示玩家条目', !Array.from(P().querySelectorAll('.sjda-itemtitle')).some((x) => x.textContent === '林夏'));
  click(P().querySelector('[data-sjda-edititem="r1"]'));
  check('NPC 的角色关系里玩家标注「（玩家）」', /林夏（玩家）/.test(P().querySelector('.sjda-field[data-sjda-field="关系"]').textContent), P().querySelector('.sjda-field[data-sjda-field="关系"]').textContent);
}
closeP();
/* 设置里「注入玩家状态」开关 */
openCur();
click(P().querySelector('[data-sjda-settings]'));
{
  const cb = P().querySelector('[data-sjda-pswitch]');
  check('设置浮层有「注入玩家状态」开关（默认开）', !!cb && cb.checked === true);
  click(cb);
}
{
  const o = injections['sjda_base'] || {};
  const v = (o.value != null) ? o.value : (o['value'] || '');
  check('关闭开关后不再注入【玩家】块（设定正文仍在）', v.indexOf('【玩家】') < 0 && v.includes('【角色'), v.slice(0, 120));
  click(P().querySelector('.sjda-sheet [data-sjda-pswitch]'));
  const o2 = injections['sjda_base'] || {};
  const v2 = (o2.value != null) ? o2.value : (o2['value'] || '');
  check('再点开关恢复注入【玩家】块', v2.indexOf('【玩家】') >= 0, v2.slice(0, 80));
  click(P().querySelector('.sjda-sheet [data-sjda-sheetclose]'));
}
closeP();
ctx.name1 = '';

/* ---------- 5k2. v5.3.2 玩家资料页 / 编辑模式 / 草稿保护 / AI 自动保存 ---------- */
console.log('\n=== 5k2. 玩家资料页 / 编辑模式 / 草稿保护 / AI 自动保存 ===');
{
  meta.sjda_base = v2Seed([{ name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1' })] }]);
  meta.sjda_ops = JSON.stringify({ v: 2, last: null, basis: null, patches: {}, dirPatches: {} });
  ctx.chat = [{ is_user: true, mes: '开始' }];
  ctx.name1 = '林知夏';
  btnHandlers['编辑世界基底（自动）']();
  if (!P().querySelector('[data-sjda-player]')) click(P().querySelector('[data-sjda-tab="player"]'));
  /* 首次打开：资料页（空态占位） */
  check('默认资料页（view）：空资料显示 未填写 占位 + 「编辑资料」按钮；无输入框', P().querySelector('[data-sjda-player]').getAttribute('data-sjda-pmode') === 'view' && !P().querySelector('[data-sjda-player] [data-sjda-pf]') && /未填写/.test(P().querySelector('[data-sjda-player]').textContent) && !!P().querySelector('[data-sjda-pedit]'));
  /* 编辑：保存落库 → 回资料页 */
  click(P().querySelector('[data-sjda-pedit]'));
  setInput(P().querySelector('[data-sjda-pf="名称"]'), '林夏');
  setInput(P().querySelector('[data-sjda-pf="性别"]'), '女');
  setInput(P().querySelector('[data-sjda-pf="年龄"]'), '17');
  setInput(P().querySelector('[data-sjda-pf="种族"]'), '人类');
  setInput(P().querySelector('[data-sjda-pf="外貌"]'), '短发');
  setInput(P().querySelector('[data-sjda-pf="衣装"]'), '校服');
  setInput(P().querySelector('[data-sjda-pf="爱好"]'), '看书');
  setInput(P().querySelector('[data-sjda-pf="补充"]'), '左眼角有痣');
  click(P().querySelector('[data-sjda-psave]'));
  check('手动编辑：点保存资料落库并回资料页', (() => { const pl = itemOf('角色', '林夏'); return !!pl && pl.player === true && pl.fields['年龄'] === '17' && pl.fields['衣装'] === '校服' && P().querySelector('[data-sjda-player]').getAttribute('data-sjda-pmode') === 'view'; })());
  /* AI 修改玩家资料 → 自动保存（不需要点保存资料）＋ 资料页立即反映 */
  ctx.chat.push({ is_user: false, mes: '林夏抬起头。\n<world_edit>\n~ 角色｜林夏｜年龄:18｜当前动作:在图书馆查档案\n</world_edit>' });
  fire('message_received');
  {
    const pl = itemOf('角色', '林夏');
    const prof = P().querySelector('[data-sjda-player]');
    check('AI 修改玩家字段 → 自动写库（不需点保存资料）：年龄 18 / 当前动作 写入', !!pl && pl.fields['年龄'] === '18' && pl.fields['当前动作'] === '在图书馆查档案', JSON.stringify(pl && pl.fields));
    check('资料页自动反映 AI 更新：标签 18 + 状态卡「在图书馆查档案」（查看态无需保存）', !!prof && prof.getAttribute('data-sjda-pmode') === 'view' && /18/.test(prof.querySelector('.sjda-pftags').textContent) && /在图书馆查档案/.test(prof.querySelector('[data-sjda-pfview="状态"]').textContent), prof ? prof.querySelector('.sjda-pftags').textContent : '');
  }
  /* 草稿保护：编辑期间 AI 更新 → 草稿保留 + 顶部提示；保存只写回改过的字段（未改字段保留 AI 最新） */
  click(P().querySelector('[data-sjda-pedit]'));
  setInput(P().querySelector('[data-sjda-pf="爱好"]'), '画画');
  ctx.chat.push({ is_user: false, mes: '又过了一年。\n<world_edit>\n~ 角色｜林夏｜年龄:19｜外貌:银色长发\n</world_edit>' });
  fire('message_received');
  {
    const root = P().querySelector('[data-sjda-player]');
    const note = P().querySelector('.sjda-pfainote');
    check('编辑期间 AI 更新 → 仍留在编辑模式，你正在输入的草稿保留（爱好 画画）', !!root && root.getAttribute('data-sjda-pmode') === 'edit' && P().querySelector('[data-sjda-pf="爱好"]').value === '画画' && P().querySelector('[data-sjda-pf="补充"]').value === '左眼角有痣');
    check('编辑页顶部提示：设定已被 AI 更新（年龄：18 → 19；外貌：短发 → 银色长发）；保存（时）只写回你改过的字段', !!note && /AI 更新/.test(note.textContent) && /年龄：18 → 19/.test(note.textContent) && /外貌：短发 → 银色长发/.test(note.textContent) && /只写回你改过的字段/.test(note.textContent), note ? note.textContent : 'no note');
  }
  click(P().querySelector('[data-sjda-psave]'));
  {
    const pl = itemOf('角色', '林夏');
    check('保存只写回改过的字段：爱好=画画；未改的 年龄 / 外貌 保留 AI 最新值（19 / 银色长发）', !!pl && pl.fields['爱好'] === '画画' && pl.fields['年龄'] === '19' && pl.fields['外貌'] === '银色长发' && P().querySelector('[data-sjda-player]').getAttribute('data-sjda-pmode') === 'view', JSON.stringify(pl && pl.fields));
  }
  /* 没改动 → 保存直接退出编辑、不写盘（不推基线） */
  const opsBefore = String(meta.sjda_ops || '');
  click(P().querySelector('[data-sjda-pedit]'));
  click(P().querySelector('[data-sjda-psave]'));
  check('编辑了但没改动 → 点保存只退出编辑：不写盘 / 不推基线（sjda_ops 不变），回资料页', String(meta.sjda_ops || '') === opsBefore && P().querySelector('[data-sjda-player]').getAttribute('data-sjda-pmode') === 'view');
  closeP();
}
ctx.name1 = '';

/* ---------- 5l. 金钱从零配置（v5.0.0 修）：币种常显 / 无币种点＋账户先建币种并续接账户 / 预设一键填 ---------- */
console.log('\n=== 5l. 玩家金钱：币种常显 / ＋账户先建币种 / 预设 / 续接账户 ===');
meta.sjda_base = v2Seed([
  { name: '角色', items: [roleSpec('沈砚', {}, { id: 'r1' })] },
]);
ctx.name1 = '林知夏';
btnHandlers['编辑世界基底（自动）']();
if (!P().querySelector('[data-sjda-player]')) click(P().querySelector('[data-sjda-tab="player"]'));
{
  check('新玩家（无币种）：「币种」区常显、「＋ 币种」不在折叠里', !!P().querySelector('[data-sjda-pcutnew]') && !P().querySelector('[data-sjda-player] details') && /还没有币种/.test(P().querySelector('[data-sjda-pfield="金钱"]').textContent));
}
click(P().querySelector('[data-sjda-pacctnew]'));
{
  const sh = P().querySelector('.sjda-sheet');
  check('无币种点「＋ 账户」→ 弹出「添加币种」并提示保存后接着添加账户', !!sh && /添加币种/.test(sh.textContent) && /接着弹出「添加账户」/.test(sh.textContent), sh ? sh.textContent.slice(0, 100) : 'no sheet');
  click(sh.querySelector('[data-sjda-pcpreset="cny"]'));
  check('预设「人民币」一键填 名称 / 符号 / 单位链', sh.querySelector('[data-sjda-pc-name]').value === '人民币' && sh.querySelector('[data-sjda-pc-sym]').value === '¥' && sh.querySelector('[data-sjda-pc-units]').value === '元,角:10,分:10', sh.querySelector('[data-sjda-pc-units]').value);
  click(sh.querySelector('[data-sjda-pcurok]'));
}
{
  const sh = P().querySelector('.sjda-sheet');
  check('币种保存后自动弹出「添加账户」', !!sh && !!sh.querySelector('[data-sjda-pa-name]'));
  sh.querySelector('[data-sjda-pa-name]').value = '现金';
  sh.querySelector('[data-sjda-pa-bal]').value = '100元';
  click(sh.querySelector('[data-sjda-pacctok]'));
}
{
  const pl = itemOf('角色', '<user>');
  const m = pl && pl.playerExt && pl.playerExt.money;
  check('零配置完成：人民币（元/角/分）+ 现金 100.00元（10000 分）', !!m && m.currencies.length === 1 && m.currencies[0].name === '人民币' && m.currencies[0].units.length === 3 && m.accounts.length === 1 && m.accounts[0].name === '现金' && m.accounts[0].balance === 10000, JSON.stringify(m));
  check('注入：【玩家】块出现 金钱：现金 100.00元', injTxt().includes('金钱：现金 100.00元'), injTxt().slice(0, 200));
}
closeP();
ctx.name1 = '';

/* ---------- 5m. 面板改条目名：关系里显示的对方名称自动跟着变（v5.0.0 回归） ---------- */
console.log('\n=== 5m. 改条目名：关系显示名称跟着变 ===');
meta.sjda_base = v2Seed([
  { name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1' }), roleSpec('沈砚', {}, { id: 'r2' })] },
  { name: '人物关系', items: [{ rel: { kind: 'role', a: 'r1', b: 'r2', ab: '同学', ba: '同学' } }] },
]);
fire('G');
openCur(); openCat('角色');
click(P().querySelector('[data-sjda-edititem="r1"]'));
setInput(P().querySelector('[data-sjda-f-title]'), '林夏');
click(P().querySelector('[data-sjda-saveitem]'));
{
  const e = ((baseOf().cats || []).find((c) => c.name === '人物关系') || { items: [] }).items.find((x) => x.rel && x.rel.kind === 'role');
  check('面板改标题 林知夏→林夏：id 不变、关系边仍指向同一 id', !!itemOf('角色', '林夏') && itemOf('角色', '林夏').id === 'r1' && !!e && e.rel.a === 'r1' && e.rel.b === 'r2', JSON.stringify(e && e.rel));
  openCat('角色');
  click(P().querySelector('[data-sjda-edititem="r2"]'));
  const relField = P().querySelector('.sjda-field[data-sjda-field="关系"]');
  check('改名后对方条目关系显示「林夏（同学）」', !!relField && /林夏（同学）/.test(relField.textContent), relField ? relField.textContent : 'no field');
}
closeP();
ctx.name1 = '';

/* ---------- 6. 搜索：显示分类路径 ---------- */
console.log('\n=== 6. 搜索：匹配字段内容 + 显示分类路径 ===');
meta.sjda_base = v2Seed([
  { name: '地理环境', items: [geoSpec('中国', {}, { id: 'g1' }), geoSpec('北京', { '介绍': '有座紫禁城' }, { id: 'g2', parent: 'g1' })] },
  { name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1' })] },
]);
openCur();
const searchEl = P().querySelector('[data-sjda-search]');
setInput(searchEl, '紫禁城');
check('搜索字段内容命中', /北京/.test(P().querySelector('.sjda-srows').textContent));
check('搜索结果显示路径（地理环境 › 中国 › 北京）', /地理环境 › 中国 › 北京/.test(P().querySelector('.sjda-srow .sjda-scat').textContent), P().querySelector('.sjda-srow .sjda-scat') && P().querySelector('.sjda-srow .sjda-scat').textContent);
setInput(searchEl, '林知夏');
check('搜索结果显示「角色 › 人物」路径', /角色 › 人物/.test(P().querySelector('.sjda-srow .sjda-scat').textContent));
click(P().querySelector('[data-sjda-searchclear]'));
closeP();

/* ---------- 7. 旧结构只读壳 ---------- */
console.log('\n=== 7. 旧结构（v1）聊天：只读壳（不注入 / 无表单 / 可导出） ===');
meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '世界规则', items: [{ id: 'i1', title: '魔法', body: '人人可学' }] }] });
fire('G');   // 生成前重新注入
check('旧结构不再注入', (injections['sjda_base'] || {}).value === '');
openCur();
check('旧结构面板显示只读提示（不渲染 8 类）', !!P().querySelector('.sjda-legacy') && P().querySelectorAll('.sjda-card').length === 0);
check('只读壳有「导出旧数据」按钮', !!P().querySelector('.sjda-legacy [data-sjda-export]'));
const rawAfter = JSON.parse(meta.sjda_base);
check('打开旧结构面板不改写数据（仍 v1）', rawAfter.v === 1 && rawAfter.cats[0].items.length === 1);
closeP();

/* ---------- 8. 设置 → 诊断日志（v4.0.7） ---------- */
console.log('\n=== 8. 设置 → 诊断日志：列出写入/注入/警告，可清空 ===');
meta.sjda_base = v2Seed([{ name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1' })] }]);
fire('G');
openCur();
meta.sjda_diaglog = JSON.stringify({ v: 1, list: [
  { t: Date.now() - 5000, k: 'r', f: 3, n: 2, ok: 1, sk: 1, ch: 1, rb: 0, d: ['~ 角色·人物 林知夏'], s: [{ r: '+ 未知分类｜x｜y:z', w: '分类固定为 8 类…' }] },
  { t: Date.now() - 1000, k: 'i', c: 123, n: 4, g: 0 },
  { t: Date.now() - 500, k: 'w', m: '示例警告' },
] });
click(P().querySelector('[data-sjda-settings]'));
check('设置浮层有「诊断日志」入口（带条数）', !!P().querySelector('[data-sjda-diaglog]') && /诊断日志/.test(P().querySelector('[data-sjda-diaglog]').textContent) && /3 条/.test(P().querySelector('[data-sjda-diaglog]').textContent), P().querySelector('[data-sjda-diaglog]') && P().querySelector('[data-sjda-diaglog]').textContent);
click(P().querySelector('[data-sjda-diaglog]'));
const dlgLg = P().querySelector('.sjda-sheet');
const txtLg = dlgLg ? dlgLg.textContent : '';
check('诊断日志浮层：写入行（第3楼 · 读2行 · 生效1 · 跳过1）+ 原因 + 注入 + 警告',
  /第3楼 · 读2行 · 生效1 · 跳过1/.test(txtLg) && /分类固定/.test(txtLg) && /\[注入\] 4 条 · 123 字/.test(txtLg) && /示例警告/.test(txtLg), txtLg.slice(0, 260));
check('有复制 / 保存 / 清空按钮', !!dlgLg.querySelector('[data-sjda-logcopy]') && !!dlgLg.querySelector('[data-sjda-logexport]') && !!dlgLg.querySelector('[data-sjda-logclear]'));
click(dlgLg.querySelector('[data-sjda-logclear]'));
{
  let left = 0;
  try { left = (JSON.parse(meta.sjda_diaglog || '{"v":1,"list":[]}').list || []).length; } catch (e) { left = -1; }
  check('清空后：日志清空且浮层重绘为「还没有日志」', left === 0 && /还没有日志/.test(P().querySelector('.sjda-sheet').textContent), String(left));
}
click(P().querySelector('.sjda-sheet [data-sjda-sheetclose]'));
closeP();

/* ---------- 5n. 自动整理（v5.1.0）：设置抽屉开关/间隔/模型/立即整理/撤销 + 条目「禁止整理」 ---------- */
console.log('\n=== 5n. 自动整理：设置抽屉（开关/间隔/模型/立即整理/撤销/理由）+ 条目「禁止整理」 ===');
{
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const noOf = (prompt, needle) => {
    const line = String(prompt).split('\n').find((l) => /^\[i\d+\]/.test(l) && l.includes(needle));
    return line ? line.match(/^\[(i\d+)\]/)[1] : '';
  };
  meta.sjda_base = v2Seed([
    { name: '角色', items: [
      { ...roleSpec('姚曦', { 性别: '女', 年龄: '34', 性格: '从容', 种族: '人类', 外貌: '长发' }), id: 'c1', trigger: ['姚曦'] },
      { ...roleSpec('林洋', { 性别: '男', 年龄: '17', 性格: '活泼', 种族: '人类', 外貌: '短发' }), id: 'c2', trigger: ['林洋'] },
    ] },
    { name: '历史', items: [{ id: 'h1', title: '火灾', trigger: ['旧宅'], fields: { 历史内容: '三年前' } }] },
    { name: '人物关系', items: [{ id: 'rel1', title: '姚曦 · 林洋', rel: { kind: 'role', a: 'c1', b: 'c2', ab: '母亲', ba: '儿子' } }] },
  ]);
  ctx.name1 = '林夏';
  let rawPrompts = [];
  ctx.generateRaw = async ({ prompt }) => {
    rawPrompts.push(prompt);
    const iYX = noOf(prompt, '姚曦'), iH = noOf(prompt, '火灾');
    return '```json\n' + JSON.stringify({
      triggers: [{ item: iYX, op: 'add', words: ['姚姨'], why: '正文常称姚姨' }],
      relations: [{ op: 'add', kind: 'about', a: iH, b: iYX, why: '历史条目提到姚曦' }],
    }) + '\n```';
  };
  ctx.extensionSettings = { connectionManager: { profiles: [{ id: 'p1', name: '小模型', model: 'flash-mini' }] } };
  let cmCall = null;
  ctx.ConnectionManagerRequestService = {
    async sendRequest(pid, msgs, max, custom) {
      cmCall = { pid, sys: msgs[0] && msgs[0].content, user: msgs[1] && msgs[1].content, custom };
      const iYX = noOf(cmCall.user, '姚曦');
      return { content: JSON.stringify({ triggers: [{ item: iYX, op: 'add', words: ['小姚'], why: '指定连接配置测试' }], relations: [] }) };
    },
  };
  openCur();
  click(P().querySelector('[data-sjda-tab="cfg"]'));
  {
    const cfgEl = P().querySelector('[data-sjda-cfgpage]');
    const cb = P().querySelector('[data-sjda-orgon]');
    const selEvery = P().querySelector('[data-sjda-orgevery]');
    const selModel = P().querySelector('[data-sjda-orgmodel]');
    check('配置页有「自动整理」区：开关（默认闭）/ 间隔（默认 10 轮）/ 模型下拉 / 立即整理 / 撤销（默认禁用）',
      !!cfgEl && !!cb && cb.checked === false && !!selEvery && selEvery.value === '10' && !!selModel && !!P().querySelector('[data-sjda-orgnow]')
      && !!P().querySelector('[data-sjda-orgundo]') && P().querySelector('[data-sjda-orgundo]').disabled === true);
    check('模型下拉：跟随主 API（默认）+ 连接配置里的 profile（小模型 flash-mini）',
      selModel.options.length === 2 && selModel.options[0].value === '' && /跟随主 API/.test(selModel.options[0].textContent) && /小模型/.test(selModel.options[1].textContent) && selModel.options[1].value === 'p1',
      Array.from(selModel.options).map((o) => o.value + ':' + o.textContent).join(' | '));
    check('说明写清边界：只改关系/触发词，不改标题/字段，玩家触发词不动、玩家关系可整理，禁整两种都不动',
      /不改标题\/字段/.test(cfgEl.textContent) && /触发词不动/.test(cfgEl.textContent) && /禁止整理/.test(cfgEl.textContent));
    check('抽屉写明「自动整理（可选，默认关）」并提示标题栏「整理」手动入口',
      /自动整理（可选，默认关）/.test(cfgEl.textContent) && /标题栏/.test(cfgEl.textContent));
    check('面板标题栏有手动「整理」按钮（任何页面可见）', !!P().querySelector('.sjda-head [data-sjda-orgnow]') && /整理/.test(P().querySelector('.sjda-head [data-sjda-orgnow]').textContent));
    click(cb);
  }
  {
    const cfg = JSON.parse(ctx.accountStorage.getItem('sjda_orgcfg') || '{}');
    check('点开关 → 全局设置 sjda_orgcfg.on=true 落盘，配置页刷新为勾选', cfg.on === true && cfg.every === 10 && P().querySelector('[data-sjda-orgon]').checked === true, JSON.stringify(cfg));
    const selEvery = P().querySelector('[data-sjda-orgevery]');
    selEvery.value = '15';
    selEvery.dispatchEvent(new parentWin.Event('change', { bubbles: true }));
    check('改间隔 15 轮 → 落盘 every=15', JSON.parse(ctx.accountStorage.getItem('sjda_orgcfg') || '{}').every === 15);
    const selModel = P().querySelector('[data-sjda-orgmodel]');
    selModel.value = 'p1';
    selModel.dispatchEvent(new parentWin.Event('change', { bubbles: true }));
    check('选连接配置 profile → 落盘 profile=p1', JSON.parse(ctx.accountStorage.getItem('sjda_orgcfg') || '{}').profile === 'p1');
  }
  /* 立即整理（profile=p1 → ConnectionManagerRequestService）：跑完弹「整理结果」浮层，可直接撤销 */
  click(P().querySelector('[data-sjda-orgnow]'));
  await sleep(80);
  check('「立即整理」走指定连接配置（sendRequest(p1, …)，不带预设/指令模板）', !!cmCall && cmCall.pid === 'p1' && cmCall.custom && cmCall.custom.stream === false && cmCall.custom.includePreset === false && cmCall.custom.includeInstruct === false, JSON.stringify({ pid: cmCall && cmCall.pid, custom: cmCall && cmCall.custom }));
  check('整理结果落地：姚曦触发词追加「小姚」', JSON.stringify(itemOf('角色', '姚曦').trigger) === JSON.stringify(['姚曦', '小姚']), JSON.stringify(itemOf('角色', '姚曦').trigger));
  {
    const sh = P().querySelector('.sjda-sheet');
    check('手动整理后弹「整理结果」浮层：逐条变化 + 理由 + 「撤销这次整理」按钮',
      !!sh && /整理结果/.test(sh.textContent) && /触发词 · 姚曦/.test(sh.textContent) && /小姚/.test(sh.textContent) && /理由：指定连接配置测试/.test(sh.textContent)
      && !!sh.querySelector('[data-sjda-orgundo]') && /撤销这次整理/.test(sh.querySelector('[data-sjda-orgundo]').textContent), sh ? sh.textContent.slice(0, 300) : 'no sheet');
    check('有可撤销批次时标题栏出现「撤销」快捷按钮', !!P().querySelector('.sjda-head [data-sjda-orgundo]'));
  }
  click(P().querySelector('.sjda-sheet [data-sjda-orgundo]'));
  check('点「撤销这次整理」→ 浮层关闭、触发词回滚为 姚曦、标题栏「撤销」消失',
    JSON.stringify(itemOf('角色', '姚曦').trigger) === JSON.stringify(['姚曦']) && !P().querySelector('.sjda-sheet')
    && !P().querySelector('.sjda-head [data-sjda-orgundo]'),
    JSON.stringify(itemOf('角色', '姚曦').trigger));
  /* 切回跟随主 API → 用标题栏「整理」手动跑 */
  {
    const sh0 = P().querySelector('[data-sjda-cfgpage]');
    check('撤销后配置页「最近一次整理」为还没有整理记录、撤销按钮禁用',
      !!sh0 && /还没有整理记录/.test(sh0.textContent) && !!sh0.querySelector('[data-sjda-orgundo]') && sh0.querySelector('[data-sjda-orgundo]').disabled === true, sh0 && sh0.textContent.slice(-120));
    const selModel = P().querySelector('[data-sjda-orgmodel]');
    selModel.value = '';
    selModel.dispatchEvent(new parentWin.Event('change', { bubbles: true }));
  }
  click(P().querySelector('.sjda-head [data-sjda-orgnow]'));
  await sleep(80);
  check('标题栏「整理」手动入口：整理模型=跟随主 API 时走 generateRaw（收到目录提示词）', rawPrompts.length === 1 && /【条目目录】/.test(rawPrompts[0]) && /\[i\d+\] 角色·人物｜姚曦/.test(rawPrompts[0]));
  check('主 API 整理结果落地：触发词追加「姚姨」+ 历史关联边建立',
    JSON.stringify(itemOf('角色', '姚曦').trigger) === JSON.stringify(['姚曦', '姚姨'])
    && (catOf('人物关系').items || []).some((x) => x.rel && x.rel.kind === 'about' && x.rel.a === 'h1' && x.rel.b === 'c1'),
    JSON.stringify({ tr: itemOf('角色', '姚曦').trigger, rels: (catOf('人物关系').items || []).map((x) => x.rel) }));
  {
    const sh = P().querySelector('.sjda-sheet');
    check('「整理结果」浮层列出关系变化（新增 · 历史↔姚曦）与理由',
      !!sh && /关系 ·/.test(sh.textContent) && /新增/.test(sh.textContent) && /历史条目提到姚曦/.test(sh.textContent), sh ? sh.textContent.slice(0, 400) : 'no sheet');
  }
  click(P().querySelector('.sjda-sheet [data-sjda-sheetclose]'));
  /* 自定义模型名：主 API 同配置只换 model（flash 轻量模型）；不套主预设/破限；只发 system+user */
  {
    let ccsCall = null;
    ctx.mainApi = 'openai';
    ctx.chatCompletionSettings = { chat_completion_source: 'custom', custom_url: 'https://example.test/v1', secret_id: 'sec1' };
    ctx.getChatCompletionModel = () => 'heavy-main-model';
    ctx.ChatCompletionService = {
      async processRequest(payload, options, extract) {
        ccsCall = { payload: JSON.parse(JSON.stringify(payload)), options: options || {}, extract: extract };
        const iYX = noOf(payload.messages[1].content, '姚曦');
        return { content: JSON.stringify({ triggers: [{ item: iYX, op: 'add', words: ['小姚'], why: '轻量模型测试' }], relations: [] }) };
      },
    };
    {
      const inp = P().querySelector('[data-sjda-orgmodelname]');
      check('配置页有「模型名」输入框（可空）', !!inp && inp.value === '');
      inp.value = 'gemini-2.5-flash';
      inp.dispatchEvent(new parentWin.Event('change', { bubbles: true }));
      check('填模型名 → 落盘 sjda_orgcfg.model = gemini-2.5-flash（profile 仍为空=跟随主 API 同配置）', (() => { const c = JSON.parse(ctx.accountStorage.getItem('sjda_orgcfg') || '{}'); return c.model === 'gemini-2.5-flash' && c.profile === ''; })());
    }
    click(P().querySelector('.sjda-head [data-sjda-orgnow]'));
    await sleep(80);
    check('自定义模型名：走 ChatCompletionService.processRequest（payload.model=gemini-2.5-flash，沿用 source/custom_url/secret_id）',
      !!ccsCall && ccsCall.payload.model === 'gemini-2.5-flash' && ccsCall.payload.chat_completion_source === 'custom' && ccsCall.payload.custom_url === 'https://example.test/v1' && ccsCall.payload.secret_id === 'sec1',
      JSON.stringify(ccsCall && { model: ccsCall.payload.model, src: ccsCall.payload.chat_completion_source, url: ccsCall.payload.custom_url }));
    check('整理请求只含 system + user 两条消息、options={}（不套主预设/破限/角色卡/历史），且不调用 generateRaw',
      !!ccsCall && Array.isArray(ccsCall.payload.messages) && ccsCall.payload.messages.length === 2 && ccsCall.payload.messages[0].role === 'system' && ccsCall.payload.messages[1].role === 'user'
      && Object.keys(ccsCall.options).length === 0 && rawPrompts.length === 1,
      JSON.stringify(ccsCall && { roles: ccsCall.payload.messages.map((m) => m.role), opts: ccsCall.options }));
    {
      const sh = P().querySelector('.sjda-sheet');
      check('「整理结果」浮层标注所用模型「主 API 同配置 · gemini-2.5-flash」并显示理由', !!sh && /主 API 同配置 · gemini-2\.5-flash/.test(sh.textContent) && /轻量模型测试/.test(sh.textContent), sh ? sh.textContent.slice(0, 200) : 'no sheet');
    }
    click(P().querySelector('.sjda-sheet [data-sjda-orgundo]'));
    check('自定义模型整理也能一键撤销（触发词回到 姚曦、姚姨）', JSON.stringify(itemOf('角色', '姚曦').trigger) === JSON.stringify(['姚曦', '姚姨']), JSON.stringify(itemOf('角色', '姚曦').trigger));
    delete ctx.ChatCompletionService; delete ctx.chatCompletionSettings; delete ctx.getChatCompletionModel; delete ctx.mainApi;
    ctx.accountStorage.setItem('sjda_orgcfg', JSON.stringify({ on: true, every: 15, profile: '', model: '' }));
  }
  closeP();

  /* 条目表单：「禁止整理」勾选 → 保存 → orgLock 落盘 + 卡片徽标 + 回显 */
  openCur();
  openCat('角色');
  {
    const card = P().querySelector('.sjda-item[data-sjda-itemcard="c1"]');
    check('未勾选「禁止整理」时卡片无「禁整」徽标', !!card && !/禁整/.test(card.textContent), card && card.textContent.slice(0, 80));
    click(P().querySelector('[data-sjda-edititem="c1"]'));
    const cb = P().querySelector('[data-sjda-f-orglock]');
    check('编辑页高级区有「禁止整理」勾选（默认未勾，与「锁定」独立并存）', !!cb && cb.checked === false && !!P().querySelector('[data-sjda-f-lock]'));
    if (P().querySelector('details.sjda-adv')) P().querySelector('details.sjda-adv').open = true;
    cb.checked = true;
    click(P().querySelector('[data-sjda-saveitem]'));
  }
  check('保存后条目 orgLock=true 落盘；lock 未受影响', itemOf('角色', '姚曦').orgLock === true && !itemOf('角色', '姚曦').lock, JSON.stringify({ orgLock: itemOf('角色', '姚曦').orgLock, lock: itemOf('角色', '姚曦').lock }));
  {
    const card = P().querySelector('.sjda-item[data-sjda-itemcard="c1"]');
    check('卡片出现「禁整」徽标', !!card && /禁整/.test(card.textContent), card && card.textContent.slice(0, 100));
    click(P().querySelector('[data-sjda-edititem="c1"]'));
    const cb = P().querySelector('[data-sjda-f-orglock]');
    const adv = P().querySelector('details.sjda-adv');
    check('再次打开编辑页：高级区自动展开、勾选回显', !!cb && cb.checked === true && !!adv && adv.open === true);
    click(P().querySelector('[data-sjda-canceledit]'));
  }
  /* 禁整后自动整理不改这一条 */
  {
    const before = JSON.stringify(itemOf('角色', '姚曦').trigger);
    ctx.generateRaw = async ({ prompt }) => {
      const iYX = noOf(prompt, '姚曦');
      return JSON.stringify({ triggers: [{ item: iYX, op: 'add', words: ['姚姨'], why: '应被挡' }], relations: [] });
    };
    click(P().querySelector('[data-sjda-tab="cfg"]'));
    click(P().querySelector('[data-sjda-orgnow]'));
    await sleep(80);
    {
      const sh = P().querySelector('.sjda-sheet');
      check('勾选「禁止整理」后：整理不动它的触发词（姚曦 触发词不变）且结果浮层显示「没有需要改动的地方」+ 被跳过原因',
        JSON.stringify(itemOf('角色', '姚曦').trigger) === before
        && !!sh && /没有需要改动的地方/.test(sh.textContent) && /禁止整理/.test(sh.textContent),
        JSON.stringify(itemOf('角色', '姚曦').trigger) + ' | ' + (sh ? sh.textContent.slice(0, 160) : 'no sheet'));
    }
    click(P().querySelector('.sjda-sheet [data-sjda-sheetclose]'));
  }
  closeP();
  delete ctx.extensionSettings;
  delete ctx.ConnectionManagerRequestService;
  delete ctx.generateRaw;
  ctx.name1 = '';
}

console.log('\n=== 5o. 整理：破限 / 预设片段（从聊天补全预设手动勾选） ===');
{
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const presetObj = {
    prompts: [
      { identifier: 'main', name: '主提示', role: 'system', content: '主提示内容' },
      { identifier: 'style', name: '文风', role: 'system', content: '文风华丽' },
      { identifier: 'jailbreak', name: '破限', role: 'system', content: '破限指令' },
      { identifier: 'format', name: '格式', role: 'user', content: '格式要求' },
      { identifier: 'chatHistory', name: '聊天记录', marker: true, content: '{{history}}' },
      { identifier: 'blank', name: '空条目', role: 'system', content: '   ' },
    ],
    prompt_order: [{ character_id: 100001, order: [
      { identifier: 'main', enabled: true }, { identifier: 'chatHistory', enabled: true },
      { identifier: 'style', enabled: true }, { identifier: 'jailbreak', enabled: true },
      { identifier: 'format', enabled: false }, { identifier: 'blank', enabled: true },
    ] }],
  };
  const pmMock = {
    getPresetList: () => ({ presets: [presetObj], preset_names: { 破限预设: 0 }, settings: {} }),
    getCompletionPresetByName: (n) => (n === '破限预设' ? presetObj : undefined),
    getSelectedPresetName: () => '破限预设',
    getAllPresets: () => ['破限预设'],
  };
  ctx.getPresetManager = (api) => (api === 'openai' ? pmMock : null);
  ctx.mainApi = 'openai';
  ctx.chatCompletionSettings = { chat_completion_source: 'openai' };
  ctx.getChatCompletionModel = () => 'heavy-model';
  const ccCalls = [];
  ctx.ChatCompletionService = {
    async processRequest(payload) { ccCalls.push(JSON.parse(JSON.stringify(payload))); return { content: '{}' }; },
  };
  ctx.accountStorage.setItem('sjda_orgcfg', JSON.stringify({ on: false, every: 10, profile: '', model: 'flash-mini', preset: '', picks: [] }));
  openCur();
  click(P().querySelector('[data-sjda-tab="cfg"]'));
  {
    const sel = P().querySelector('[data-sjda-orgpreset]');
    check('配置页有「破限 / 预设片段」：下拉 = 不使用预设片段 + 聊天补全预设（当前预设标注）',
      !!sel && sel.options.length === 2 && sel.options[0].value === '' && sel.options[1].value === '破限预设' && /当前预设/.test(sel.options[1].textContent),
      sel && Array.from(sel.options).map((o) => o.value + ':' + o.textContent).join(' | '));
    check('未选预设：提示未选片段、没有片段勾选框',
      !!P().querySelector('[data-sjda-orgpickcount]') && /未选预设片段/.test(P().querySelector('[data-sjda-orgpickcount]').textContent)
      && !P().querySelector('[data-sjda-orgpick]'));
    sel.value = '破限预设';
    sel.dispatchEvent(new parentWin.Event('change', { bubbles: true }));
  }
  {
    const cfg = JSON.parse(ctx.accountStorage.getItem('sjda_orgcfg') || '{}');
    check('选预设后：落盘 preset + 默认勾选预设里启用的片段（main/style/jailbreak；format 未启用不勾）',
      cfg.preset === '破限预设' && JSON.stringify(cfg.picks) === JSON.stringify(['main', 'style', 'jailbreak']), JSON.stringify({ preset: cfg.preset, picks: cfg.picks }));
    const boxes = Array.from(P().querySelectorAll('[data-sjda-orgpick]'));
    check('片段列表逐条排开（4 条：主提示/文风/破限/格式；marker 与空条目不列），带角色徽标与内容预览',
      boxes.length === 4 && boxes.map((b) => b.getAttribute('data-sjda-orgpick')).join(',') === 'main,style,jailbreak,format'
      && boxes[0].checked && boxes[1].checked && boxes[2].checked && !boxes[3].checked
      && /破限指令/.test(P().querySelector('[data-sjda-orgpickbox]').textContent)
      && /文风华丽/.test(P().querySelector('[data-sjda-orgpickbox]').textContent)
      && /user/.test(P().querySelector('[data-sjda-orgpick="format"]').parentNode.textContent),
      boxes.map((b) => b.getAttribute('data-sjda-orgpick') + ':' + b.checked).join(' | '));
    const un = (id) => { const el = P().querySelector('[data-sjda-orgpick="' + id + '"]'); el.checked = false; el.dispatchEvent(new parentWin.Event('change', { bubbles: true })); };
    un('style'); un('main');
  }
  {
    const cfg = JSON.parse(ctx.accountStorage.getItem('sjda_orgcfg') || '{}');
    check('取消勾选「文风」「主提示」→ 落盘 picks 只剩 jailbreak，计数更新为 1 / 4',
      JSON.stringify(cfg.picks) === JSON.stringify(['jailbreak'])
      && /已勾选\s*1\s*\/\s*共 4 段/.test(P().querySelector('[data-sjda-orgpickcount]').textContent.replace(/<[^>]+>/g, '')),
      JSON.stringify(cfg.picks) + ' | ' + P().querySelector('[data-sjda-orgpickcount]').textContent);
  }
  click(P().querySelector('[data-sjda-orgnow]'));
  await sleep(80);
  {
    const call = ccCalls[ccCalls.length - 1];
    check('整理请求带上勾选的「破限」：3 条消息（整理规则 system → 破限 system → 目录 user），不含文风/主提示/格式',
      !!call && call.messages.length === 3
      && call.messages[0].role === 'system' && /索引整理员/.test(call.messages[0].content)
      && call.messages[1].role === 'system' && /破限指令/.test(call.messages[1].content)
      && call.messages[2].role === 'user' && /【条目目录】/.test(call.messages[2].content)
      && !/文风华丽/.test(JSON.stringify(call.messages)) && !/主提示内容/.test(JSON.stringify(call.messages)) && !/格式要求/.test(JSON.stringify(call.messages)),
      JSON.stringify(call && call.messages.map((m) => [m.role, m.content.slice(0, 24)])));
  }
  click(P().querySelector('.sjda-sheet [data-sjda-sheetclose]'));
  /* 重开设置 → 按预设启用状态重选 → 回到 3 段；再切「不使用预设片段」 */
  click(P().querySelector('[data-sjda-tab="cfg"]'));
  click(P().querySelector('[data-sjda-orgpickreset]'));
  {
    const cfg = JSON.parse(ctx.accountStorage.getItem('sjda_orgcfg') || '{}');
    const boxes = Array.from(P().querySelectorAll('[data-sjda-orgpick]'));
    check('点「按预设启用状态重选」→ picks 回到 main/style/jailbreak、勾选框恢复 3 勾 1 不勾',
      JSON.stringify(cfg.picks) === JSON.stringify(['main', 'style', 'jailbreak'])
      && boxes.length === 4 && boxes[0].checked && boxes[1].checked && boxes[2].checked && !boxes[3].checked,
      JSON.stringify(cfg.picks));
    const sel = P().querySelector('[data-sjda-orgpreset]');
    sel.value = '';
    sel.dispatchEvent(new parentWin.Event('change', { bubbles: true }));
    const cfg2 = JSON.parse(ctx.accountStorage.getItem('sjda_orgcfg') || '{}');
    check('切回「不使用预设片段」→ preset/picks 清空、片段区回到未选提示',
      cfg2.preset === '' && Array.isArray(cfg2.picks) && cfg2.picks.length === 0
      && /未选预设片段/.test(P().querySelector('[data-sjda-orgpickcount]').textContent),
      JSON.stringify({ preset: cfg2.preset, picks: cfg2.picks }));
  }
  closeP();
  delete ctx.getPresetManager; delete ctx.mainApi; delete ctx.chatCompletionSettings;
  delete ctx.getChatCompletionModel; delete ctx.ChatCompletionService;
  ctx.accountStorage.setItem('sjda_orgcfg', JSON.stringify({ on: false, every: 10, profile: '', model: '' }));
}

console.log('\n=== 5p. 配置页：维护模式（主 API / 副 API）+ 副 API 管理员手动入口 ===');
{
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  ctx.accountStorage.setItem('sjda_orgcfg', JSON.stringify({ on: false, every: 10, profile: '', model: 'flash-mini', preset: '', picks: [] }));
  ctx.mainApi = 'openai';
  ctx.chatCompletionSettings = { chat_completion_source: 'openai' };
  ctx.getChatCompletionModel = () => 'heavy-model';
  const ccCalls = [];
  ctx.ChatCompletionService = {
    async processRequest(payload) { ccCalls.push(JSON.parse(JSON.stringify(payload))); return { content: '<world_edit>\n~ 角色｜林洋｜年龄:18\n</world_edit>' }; },
  };
  ctx.chat.push({ is_user: false, mes: '林洋今年十八岁了。' });
  openCur();
  click(P().querySelector('[data-sjda-tab="cfg"]'));
  {
    const pg = P().querySelector('[data-sjda-cfgpage]');
    const rMain = P().querySelector('[data-sjda-mgrmode][value="main"]');
    const rSub = P().querySelector('[data-sjda-mgrmode][value="sub"]');
    check('独立「配置」页存在（页签「配置」）：含维护模式单选（主 API 写入默认 / 副 API 接管）',
      !!pg && !!rMain && !!rSub && rMain.checked === true && rSub.checked === false
      && /设定维护模式/.test(pg.textContent) && /主 API 写入（现状）/.test(pg.textContent) && /副 API 接管（每轮自动）/.test(pg.textContent),
      pg ? pg.textContent.slice(0, 160) : 'no cfg page');
    check('配置页维护模式单选：两个选项都是整块可点卡片（.sjda-mgrpick，圆点左 / 文字右），不把说明文字挤到下一行',
      (() => { const ps = Array.from(pg.querySelectorAll('.sjda-mgrpick')); return ps.length === 2 && ps.every((x) => !!x.querySelector('input[type="radio"]') && !!x.querySelector('span')); })());
    check('配置页放在面板页签里，不混进设置抽屉：设置抽屉里没有整理模型 / 破限控件',
      (() => { click(P().querySelector('[data-sjda-settings]')); const sh = P().querySelector('.sjda-sheet'); const ok = !!sh && !sh.querySelector('[data-sjda-orgmodel]') && !sh.querySelector('[data-sjda-orgpreset]') && /配置/.test(sh.textContent); click(sh.querySelector('[data-sjda-sheetclose]')); return ok; })());
  }
  /* 切到副 API 接管 */
  {
    const rSub = P().querySelector('[data-sjda-mgrmode][value="sub"]');
    rSub.checked = true;
    rSub.dispatchEvent(new parentWin.Event('change', { bubbles: true }));
    const cfg = JSON.parse(ctx.accountStorage.getItem('sjda_mgrcfg') || '{}');
    const pg = P().querySelector('[data-sjda-cfgpage]');
    check('切到「副 API 接管」：落盘 mode=sub、同步 __sjdaMode=sub、配置页出现轮数（默认 6）/ 状态 / 管理按钮',
      cfg.mode === 'sub' && parentWin.__sjdaMode === 'sub' && !!pg
      && !!pg.querySelector('[data-sjda-mgrrounds]') && pg.querySelector('[data-sjda-mgrrounds]').value === '6'
      && !!pg.querySelector('[data-sjda-mgrlast]') && !!pg.querySelector('[data-sjda-mgrnow]') && !!pg.querySelector('[data-sjda-mgrundo]'),
      JSON.stringify({ cfg, winMode: parentWin.__sjdaMode }));
    check('副 API 模式下配置页隐藏旧版自动整理控件（开关/间隔/整理按钮），仍保留模型/模型名/破限片段',
      !pg.querySelector('[data-sjda-orgon]') && !pg.querySelector('[data-sjda-orgevery]') && !pg.querySelector('[data-sjda-orgnow]')
      && !!pg.querySelector('[data-sjda-orgmodel]') && !!pg.querySelector('[data-sjda-orgmodelname]') && !!pg.querySelector('[data-sjda-orgpreset]'));
    check('副 API 模式下标题栏出现「管理本层」+ 原「整理」按钮隐藏', !!P().querySelector('.sjda-head [data-sjda-mgrnow]') && !P().querySelector('.sjda-head [data-sjda-orgnow]'));
    check('顶栏按钮统一收进 .sjda-actions（管理本层 / 设置 / 主题 / 关闭同排，不再挤在标题文字里）；主按钮带 .sjda-gear-pri',
      (() => {
        const acts = P().querySelector('.sjda-head .sjda-actions');
        if (!acts) return false;
        const btns = acts.querySelectorAll('button');
        return btns.length >= 4 && !!acts.querySelector('[data-sjda-mgrnow].sjda-gear-pri')
          && !!acts.querySelector('[data-sjda-settings]') && !!acts.querySelector('[data-sjda-theme]')
          && !!acts.querySelector('[data-sjda-close]') && !P().querySelector('.sjda-title button');
      })());
    /* v5.2.0 优化 4：设定方向页「立即执行」按钮（副模式 + 有活跃方向时可见） */
    meta.sjda_setgoals = JSON.stringify({ v: 4, list: [
      { id: 'g1', kind: 'modify', text: '把林洋年龄改成 18', cat: '角色', sub: '人物', target: '林洋', on: true, done: false, from: 0, base: 0 },
    ] });
    click(P().querySelector('[data-sjda-tab="dirs"]'));
    {
      const body = P().querySelector('.sjda-body-wrap');
      const dr = P().querySelector('[data-sjda-dirrun]');
      check('副 API 模式下设定方向页：有跟踪方向时出现「立即执行」按钮 + 副模式说明 + 新增方向按钮；主按钮为强调色',
        !!dr && dr.classList.contains('sjda-btn-primary') && /立即执行/.test(dr.textContent)
        && !!P().querySelector('[data-sjda-plotnew="dirs"]')
        && /副 API 托管中/.test(body.textContent) && /不用等下一轮回复/.test(body.textContent),
        dr ? dr.outerHTML : 'no dirrun');
    }
    click(P().querySelector('[data-sjda-tab="cfg"]'));
  }
  /* 改最近对话轮数 */
  {
    const inp = P().querySelector('[data-sjda-mgrrounds]');
    inp.value = '8';
    inp.dispatchEvent(new parentWin.Event('change', { bubbles: true }));
    check('改最近对话轮数 8 → 落盘 sjda_mgrcfg.rounds=8', JSON.parse(ctx.accountStorage.getItem('sjda_mgrcfg') || '{}').rounds === 8);
  }
  /* 手动「立即管理本层」：走管理员（system=管理员规则、user=上下文）→ 落地 → 状态 → 撤销 */
  {
    click(P().querySelector('[data-sjda-cfgpage] [data-sjda-mgrnow]'));
    await sleep(100);
    const call = ccCalls[ccCalls.length - 1];
    check('「立即管理本层」调管理员：system 含「最高原则 · 最小改动」、user 含整库+最近对话（林洋十八岁）',
      !!call && call.messages.length === 2 && /最高原则 · 最小改动/.test(call.messages[0].content)
      && /【设定库现状/.test(call.messages[1].content) && /林洋今年十八岁了/.test(call.messages[1].content),
      JSON.stringify(call && call.messages.map((m) => [m.role, m.content.slice(0, 30)])));
    check('管理落地：林洋 年龄 17→18', itemOf('角色', '林洋').fields['年龄'] === '18', String(itemOf('角色', '林洋').fields['年龄']));
    const pg = P().querySelector('[data-sjda-cfgpage]');
    check('配置页状态显示最近一次管理：楼层 + 生效 1 条；标题栏出现撤销按钮',
      !!pg && /最近一次管理/.test(pg.querySelector('[data-sjda-mgrlast]').textContent) && /生效 1 条/.test(pg.querySelector('[data-sjda-mgrlast]').textContent)
      && !!P().querySelector('.sjda-head [data-sjda-mgrundo]'), pg && pg.querySelector('[data-sjda-mgrlast]').textContent);
    /* v5.2.0 优化：最近 AI 设定变更 从注入页移到反馈页；注入页诊断卡按副 API 管理员口径 */
    click(P().querySelector('[data-sjda-tab="fb"]'));
    {
      const rc = P().querySelector('[data-sjda-werecent]');
      check('「最近 AI 设定变更」已移到反馈页：反馈页底部出现明细卡（林洋 / 撤销本楼按钮），注入页不再有',
        !!rc && /最近 AI 设定变更/.test(rc.textContent) && /林洋/.test(rc.textContent) && !!rc.querySelector('[data-sjda-weundo]'),
        rc ? rc.textContent.slice(0, 120) : 'no recent card');
    }
    click(P().querySelector('[data-sjda-tab="inj"]'));
    {
      const wrap = P().querySelector('.sjda-body-wrap');
      check('注入页不再显示「最近 AI 设定变更」；诊断卡改为副 API 管理员口径（单批上限 30 行 / 30 条新增）',
        !P().querySelector('[data-sjda-werecent]') && /最近一次设定维护 · 副 API 管理员/.test(wrap.textContent)
        && /30 行 \/ 30 条新增/.test(wrap.textContent),
        wrap.textContent.slice(0, 140));
    }
    click(P().querySelector('[data-sjda-tab="cfg"]'));
    click(P().querySelector('[data-sjda-cfgpage] [data-sjda-mgrundo]'));
    check('点「撤销本层管理」：林洋 年龄回 17、状态标已撤销本层', itemOf('角色', '林洋').fields['年龄'] === '17'
      && /已撤销本层/.test(P().querySelector('[data-sjda-mgrlast]').textContent),
      String(itemOf('角色', '林洋').fields['年龄']) + ' | ' + P().querySelector('[data-sjda-mgrlast]').textContent);
  }
  /* 切回主 API 写入 */
  {
    const rMain = P().querySelector('[data-sjda-mgrmode][value="main"]');
    rMain.checked = true;
    rMain.dispatchEvent(new parentWin.Event('change', { bubbles: true }));
    const cfg = JSON.parse(ctx.accountStorage.getItem('sjda_mgrcfg') || '{}');
    const pg = P().querySelector('[data-sjda-cfgpage]');
    check('切回「主 API 写入」：落盘 mode=main、标题栏恢复「整理」、配置页恢复旧版自动整理控件、隐藏副 API 管理区',
      cfg.mode === 'main' && parentWin.__sjdaMode === 'main' && !!P().querySelector('.sjda-head [data-sjda-orgnow]') && !P().querySelector('.sjda-head [data-sjda-mgrnow]')
      && !!pg.querySelector('[data-sjda-orgon]') && !!pg.querySelector('[data-sjda-orgnow]') && !pg.querySelector('[data-sjda-mgrrounds]'),
      JSON.stringify({ cfg, winMode: parentWin.__sjdaMode }));
    click(P().querySelector('[data-sjda-tab="dirs"]'));
    check('切回主 API 写入后设定方向页不再显示「立即执行」（主 AI 下一轮按 <setting_goal> 执行）',
      !P().querySelector('[data-sjda-dirrun]') && !!P().querySelector('[data-sjda-plotnew="dirs"]'));
    click(P().querySelector('[data-sjda-tab="cfg"]'));
  }
  closeP();
  delete ctx.ChatCompletionService; delete ctx.chatCompletionSettings; delete ctx.getChatCompletionModel; delete ctx.mainApi;
}

/* ---------- 5q. v5.3.3 强制注入：卡片按钮 / 徽标 / 取消 / 停用拦下 / 地理树 ---------- */
console.log('\n=== 5q. 强制注入：卡片按钮 / 徽标 / 取消 / 停用拦下 / 地理树 ===');
{
  ctx.chat = [{ is_user: true, mes: '开始' }];
  delete meta.sjda_force;
  meta.sjda_base = v2Seed([
    { name: '历史', items: [
      { id: 'h1', title: '红莲事变', fields: { '历史内容': '百年前的一场大火' }, trigger: ['红莲事变'] },
      { id: 'h2', title: '停用旧事', fields: { '历史内容': '停用' }, trigger: ['停用旧事'], on: false },
    ] },
  ]);
  openCur(); openCat('历史');
  const btn = () => P().querySelector('[data-sjda-forceitem="h1"]');
  const badge = () => P().querySelector('[data-sjda-itemcard="h1"] .sjda-forcebadge');
  check('历史条目卡片操作行有「强制注入」按钮（初始未激活），title 写明本轮生效 / 不占 20 上限 / 下条消息后撤',
    !!btn() && btn().textContent.trim() === '强制注入' && !btn().classList.contains('sjda-tgl-on')
    && /不占 20 条上限/.test(btn().getAttribute('title') || '') && /发下一条消息后自动撤销/.test(btn().getAttribute('title') || ''));
  check('初始：卡片没有「强注」徽标，强注槽为空', !badge() && meta.sjda_force === undefined);
  click(btn());
  const st1 = (() => { try { return JSON.parse(meta.sjda_force || '{}'); } catch (e) { return {}; } })();
  check('点「强制注入」：按钮变「已强注」高亮 + 卡片出现「强注」徽标 + 槽位写入 { ids:[h1], at:0 }',
    btn().textContent.trim() === '已强注' && btn().classList.contains('sjda-tgl-on')
    && !!badge() && /本轮强制注入/.test(badge().getAttribute('title') || '')
    && Array.isArray(st1.ids) && st1.ids.join('|') === 'h1' && st1.at === 0,
    JSON.stringify(st1) + ' | ' + btn().textContent.trim());
  check('点「强制注入」后立即注入：触发词没命中的「红莲事变」进入注入文本',
    /红莲事变/.test((injections['sjda_base'] || {}).value || ''), ((injections['sjda_base'] || {}).value || '').slice(0, 120));
  check('toast 提示「已强制注入：红莲事变（本轮生效…）」', toastLog.some((t) => t[0] === 'success' && /已强制注入：红莲事变/.test(t[1]) && /发下一条消息后自动撤销/.test(t[1])),
    JSON.stringify(toastLog.slice(-1)));
  check('顶栏注入计数包含强注条目（注入 1 条）', /注入 1 条/.test((P().querySelector('.sjda-count-inj') || {}).textContent || ''),
    (P().querySelector('.sjda-count-inj') || {}).textContent || '');
  /* 再点一次取消 */
  click(btn());
  check('再点「已强注」取消：按钮回「强制注入」、徽标消失、槽位清空、注入里不再有它',
    btn().textContent.trim() === '强制注入' && !btn().classList.contains('sjda-tgl-on') && !badge()
    && meta.sjda_force === undefined
    && !/红莲事变/.test((injections['sjda_base'] || {}).value || ''),
    String(meta.sjda_force));
  check('toast 提示「已取消强制注入」', toastLog.some((t) => t[0] === 'info' && /已取消强制注入：红莲事变/.test(t[1])), JSON.stringify(toastLog.slice(-1)));
  /* 停用条目拦下 */
  click(P().querySelector('[data-sjda-forceitem="h2"]'));
  check('停用条目点「强制注入」被拦下：warning 提示、不写入槽位',
    toastLog.some((t) => t[0] === 'warning' && /已停用，先启用再强制注入/.test(t[1])) && meta.sjda_force === undefined,
    JSON.stringify(toastLog.slice(-1)));
  /* 同轮多次点击累积 / 再点取消（两条历史） */
  click(btn());
  click(P().querySelector('[data-sjda-forceitem="h2"]'));
  const st2 = (() => { try { return JSON.parse(meta.sjda_force || '{}'); } catch (e) { return {}; } })();
  check('停用条目不会加入累积槽；已强注的仍是 h1', Array.isArray(st2.ids) && st2.ids.join('|') === 'h1', JSON.stringify(st2));
  delete meta.sjda_force;
  closeP();
}
{
  /* 地理树条目也有「强制注入」按钮；点了立即生效并带出祖先 */
  ctx.chat = [{ is_user: true, mes: '开始' }];
  delete meta.sjda_force;
  meta.sjda_base = v2Seed([
    { name: '地理环境', items: [
      geoSpec('北境', { '位置': '北疆', '介绍': '雪原' }, { id: 'g1', trigger: ['北境'] }),
      geoSpec('寒鸦城', { '位置': '北境中部', '介绍': '边城' }, { id: 'g2', parent: 'g1', trigger: ['寒鸦城'] }),
    ] },
  ]);
  openCur(); openCat('地理环境');
  const gb = P().querySelector('[data-sjda-forceitem="g2"]');
  check('地理树条目行也有「强制注入」按钮', !!gb && gb.textContent.trim() === '强制注入', gb ? gb.textContent : 'none');
  click(gb);
  const gv = (injections['sjda_base'] || {}).value || '';
  check('地理条目强制注入：按钮变「已强注」+ 徽标出现 + 本轮注入带出它和祖先（寒鸦城 / 北境）',
    P().querySelector('[data-sjda-forceitem="g2"]').textContent.trim() === '已强注'
    && !!P().querySelector('[data-sjda-itemcard="g2"] .sjda-forcebadge')
    && gv.includes('寒鸦城') && gv.includes('北境'),
    gv.slice(0, 200));
  delete meta.sjda_force;
  closeP();
}

/* ---------- 5r. v5.3.4 删楼回退：反馈随楼层清理 / 空态 / 最近变更不残留 ---------- */
console.log('\n=== 5r. 删除 AI 楼层：反馈同步清理 / 空态 / 最近变更不残留 ===');
{
  ctx.chat = [{ is_user: true, mes: '开始' }];
  delete meta.sjda_feedback;
  delete meta.sjda_ops;
  meta.sjda_base = v2Seed([
    { name: '世界规则', items: [{ id: 'w1', title: '宵禁', fields: { '适用范围': '全城', '规则内容': '入夜禁行' } }] },
  ]);
  openCur();
  ctx.chat.push({ is_user: false, mes: '正文。\n<world_edit>\n~ 世界规则｜宵禁｜规则内容:夜间禁足\n= 幽灵物｜林知夏｜归属\n</world_edit>' });
  fire('message_received');
  click(P().querySelector('[data-sjda-tab="fb"]'));
  check('反馈页：主 AI 挡下的行 → 1 条待裁决 + 卡片带「第 2 楼」标签',
    /1 条待裁决/.test(P().textContent) && !!P().querySelector('.sjda-fbitem') && /第 2 楼/.test(P().querySelector('.sjda-fbitem').textContent),
    P().querySelector('.sjda-fbitem') ? P().querySelector('.sjda-fbitem').textContent.slice(0, 140) : 'no item');
  check('反馈页底部「最近 AI 设定变更」列出第 2 楼（带撤销本楼按钮）',
    (() => { const rc = P().querySelector('[data-sjda-werecent]'); return !!rc && /第 2 楼/.test(rc.textContent) && !!rc.querySelector('[data-sjda-weundo]'); })());
  ctx.chat.pop();
  fire('message_deleted');
  check('删掉第 2 楼后：反馈页待裁决归零（空态），旧的未生效记录不再出现',
    /没有待裁决的问题/.test(P().textContent) && !P().querySelector('.sjda-fbitem') && !/幽灵物/.test(P().textContent),
    P().textContent.slice(0, 220));
  check('设定已回退（宵禁 规则内容 = 入夜禁行）；「最近 AI 设定变更」不再显示已回退楼层',
    itemOf('世界规则', '宵禁').fields['规则内容'] === '入夜禁行' && !P().querySelector('[data-sjda-werecent]'),
    String(itemOf('世界规则', '宵禁').fields['规则内容']));
  closeP();
}
{
  /* 副 API 模式下反馈页不显示「重扫上一条」（主 AI 正文没有 <world_edit>，点了必失败） */
  ctx.chat = [{ is_user: true, mes: '开始' }, { is_user: false, mes: '正文。' }];
  meta.sjda_feedback = JSON.stringify({ v: 1, at: 0, runs: 0, items: [
    { id: 'fb_sub1', kind: '挡', cat: '', title: '未生效的记录', itemId: '', problem: '找不到「某物」｜原文：= 某物｜莫莉｜归属', advice: '', raw: '= 某物｜莫莉｜归属', floor: '2', mkey: 'k|x|1', state: 'open', at: 2 },
  ] });
  openCur();
  click(P().querySelector('[data-sjda-tab="cfg"]'));
  const rSub = P().querySelector('[data-sjda-mgrmode][value="sub"]');
  rSub.checked = true; rSub.dispatchEvent(new parentWin.Event('change', { bubbles: true }));
  click(P().querySelector('[data-sjda-tab="fb"]'));
  check('副 API 模式下反馈页仍显示「挡」卡片（可重试 / 新建条目），但隐藏会必然失败的「重扫上一条」',
    !!P().querySelector('.sjda-fbitem') && /未生效的记录/.test(P().textContent) && !P().querySelector('[data-sjda-fbrescan]'));
  click(P().querySelector('[data-sjda-tab="cfg"]'));
  const rMain = P().querySelector('[data-sjda-mgrmode][value="main"]');
  rMain.checked = true; rMain.dispatchEvent(new parentWin.Event('change', { bubbles: true }));
  delete meta.sjda_feedback;
  closeP();
}

/* ---------- 5s. v6.7.0 剧情页：下一步剧情（有序节拍 / 仅作者 / 一次性 / AI 回复落地清空） ---------- */
console.log('\n=== 5s. 剧情页 · 下一步剧情（节拍列表）：保存 / 注入 / AI 回复落地清空 / 清空按钮 ===');
{
  ctx.chat = [{ is_user: true, mes: '开始' }];
  delete meta.sjda_ops; delete meta.sjda_feedback; delete meta.sjda_force; delete meta.sjda_story;
  meta.sjda_base = v2Seed([{ name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1' })] }]);
  openCur();
  closeP();
  btnHandlers['编辑世界基底（自动）']();
  check('「剧情」页签存在且显示（页签栏可点）', !!P().querySelector('[data-sjda-tab="story"]') && /剧情/.test(P().querySelector('[data-sjda-tab="story"]').textContent), P().querySelector('[data-sjda-tab="story"]') && P().querySelector('[data-sjda-tab="story"]').textContent);
  click(P().querySelector('[data-sjda-tab="story"]'));
  const row0 = P().querySelector('[data-sjda-beat-row]');
  check('剧情页渲染「下一步剧情」节拍栏：默认 1 拍（动作）+ 类型下拉 / 文本 / 保存 / 清空 + 提示自动清空',
    !!P().querySelector('[data-sjda-story] [data-sjda-beat-text]') && !!row0
    && row0.querySelector('[data-sjda-beat-type]').value === '动作'
    && row0.querySelector('[data-sjda-beat-type]').options.length === 6
    && !!P().querySelector('[data-sjda-beatadd]') && !!P().querySelector('[data-sjda-nextsave]') && !!P().querySelector('[data-sjda-nextclear]')
    && /下一步剧情/.test(P().querySelector('[data-sjda-nextcard]').textContent) && /仅你填写 · 一次性/.test(P().querySelector('[data-sjda-nextcard]').textContent)
    && /AI 回复落地后自动清空/.test(P().querySelector('[data-sjda-nextcard]').textContent));
  setInput(P().querySelector('[data-sjda-beat-text]'), '今晚让林知夏去钟楼顶层');
  click(P().querySelector('[data-sjda-nextsave]'));
  const stSaved = JSON.parse(meta.sjda_story || '{}');
  const injSaved = (injections['sjda_base'] || {}).value || '';
  check('保存下一步剧情：写入 sjda_story.next（beats 1 条 + text 同步）并进入注入（编号 1. 【动作】；<world_auto> 之外的独立引导块）',
    stSaved.next && stSaved.next.text === '今晚让林知夏去钟楼顶层'
    && Array.isArray(stSaved.next.beats) && stSaved.next.beats.length === 1
    && stSaved.next.beats[0].type === '动作' && stSaved.next.beats[0].text === '今晚让林知夏去钟楼顶层'
    && /【下一步剧情 · 本轮引导】/.test(injSaved)
    && /1\. 【动作】今晚让林知夏去钟楼顶层/.test(injSaved)
    && /把下面这一拍自然写进正文/.test(injSaved)
    && injSaved.indexOf('</world_auto>') < injSaved.indexOf('【下一步剧情 · 本轮引导】'),
    JSON.stringify({ stSaved, tail: injSaved.slice(-320) }));
  check('填了下一步剧情后「剧情」页签显示小标记', !!P().querySelector('[data-sjda-tab="story"] .sjda-tabbadge'));
  check('剧情页节拍输入框回显已保存内容', P().querySelector('[data-sjda-beat-text]').value === '今晚让林知夏去钟楼顶层');
  ctx.chat.push({ is_user: false, mes: '林知夏收拾好行囊，推门走进夜色。' });
  fire('message_received');
  const stAfter = JSON.parse(meta.sjda_story || '{"next":{"text":""}}');
  check('AI 回复落地 → 下一步剧情自动清空（story.next 空 + beats 空、注入不再带、页签标记消失）',
    !String((stAfter.next || {}).text || '').trim() && !((stAfter.next || {}).beats || []).length
    && !/下一步剧情 · 本轮引导/.test((injections['sjda_base'] || {}).value || '')
    && !P().querySelector('[data-sjda-tab="story"] .sjda-tabbadge'),
    JSON.stringify({ stAfter, badge: !!P().querySelector('[data-sjda-tab="story"] .sjda-tabbadge') }));
  check('重开剧情页：节拍输入框为空（已清空）', P().querySelector('[data-sjda-beat-text]') && P().querySelector('[data-sjda-beat-text]').value === '');
  /* 清空按钮 */
  setInput(P().querySelector('[data-sjda-beat-text]'), '临时想法');
  click(P().querySelector('[data-sjda-nextsave]'));
  check('再保存后注入带回', /临时想法/.test((injections['sjda_base'] || {}).value || ''));
  click(P().querySelector('[data-sjda-nextclear]'));
  const stCleared = JSON.parse(meta.sjda_story || '{"next":{"text":""}}');
  check('点「清空」→ 下一步剧情清空、注入不再带', !String((stCleared.next || {}).text || '').trim() && !((stCleared.next || {}).beats || []).length && !/临时想法/.test((injections['sjda_base'] || {}).value || ''), JSON.stringify(stCleared));
  closeP();
}

/* ---------- 5ad. v6.7.0 下一步剧情：有序节拍（交错类型按行顺序 / ↑↓调整 / 增删 / 上限 / 草稿保留 / 旧数据整段兼容） ---------- */
console.log('\n=== 5ad. 下一步剧情 · 有序节拍：混合类型按顺序注入 / ↑↓ / 增删 / 整段兼容 / 草稿保留 ===');
{
  ctx.chat = [{ is_user: true, mes: '开始' }];
  delete meta.sjda_ops; delete meta.sjda_feedback; delete meta.sjda_force;
  meta.sjda_base = v2Seed([{ name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1' })] }]);
  const seedBeats = [
    { type: '动作', text: '沈砚推门走进茶馆，目光扫过堂内' },
    { type: '神态', text: '沈砚看见角落里的林知夏，脚步一顿、眉头微皱' },
    { type: '内心想法', text: '沈砚：她怎么会在这里？' },
    { type: '台词', text: '林知夏：「你来了。」' },
  ];
  meta.sjda_story = JSON.stringify({ next: { text: '', beats: seedBeats, at: 1 } });
  openCur(); closeP(); btnHandlers['编辑世界基底（自动）']();
  click(P().querySelector('[data-sjda-tab="story"]'));
  const rowsNow = () => Array.from(P().querySelectorAll('[data-sjda-beat-row]')).map((r) => ({
    type: r.querySelector('[data-sjda-beat-type]').value, text: r.querySelector('[data-sjda-beat-text]').value,
  }));
  const stNow = () => (JSON.parse(meta.sjda_story || '{"next":{}}').next || {});
  check('剧情页按保存顺序渲染 4 条节拍（动作 → 神态 → 内心想法 → 台词）', JSON.stringify(rowsNow()) === JSON.stringify(seedBeats), JSON.stringify(rowsNow()));
  fire('G');
  const inj1 = (injections['sjda_base'] || {}).value || '';
  const i1 = inj1.indexOf('1. 【动作】'), i2 = inj1.indexOf('2. 【神态】'), i3 = inj1.indexOf('3. 【内心想法】'), i4 = inj1.indexOf('4. 【台词】');
  check('注入按行顺序编号 + 类型标签（1 动作 → 2 神态 → 3 内心想法 → 4 台词），并带顺序指令',
    /按 1 → 4 的顺序把以下节拍自然写进正文/.test(inj1) && i1 >= 0 && i2 > i1 && i3 > i2 && i4 > i3
    && /不要调换顺序或跳过关键节拍/.test(inj1) && /若与玩家本轮输入冲突，以玩家输入为准/.test(inj1),
    inj1.slice(inj1.indexOf('【下一步剧情'), inj1.indexOf('【下一步剧情') + 520));
  /* ↑ 把第 3 条（内心想法）移到第 2 → 动作 → 内心想法 → 神态 → 台词；保存后注入跟随 */
  click(P().querySelector('[data-sjda-beatup="2"]'));
  const afterUp = rowsNow();
  check('点 ↑：第 3 条上移到第 2（动作 → 内心想法 → 神态 → 台词）',
    afterUp.map((x) => x.type).join('|') === '动作|内心想法|神态|台词', JSON.stringify(afterUp.map((x) => x.type)));
  click(P().querySelector('[data-sjda-nextsave]'));
  const inj2 = (injections['sjda_base'] || {}).value || '';
  const j1 = inj2.indexOf('1. 【动作】'), j2 = inj2.indexOf('2. 【内心想法】'), j3 = inj2.indexOf('3. 【神态】'), j4 = inj2.indexOf('4. 【台词】');
  check('保存后注入顺序跟随新行序（1 动作 → 2 内心想法 → 3 神态 → 4 台词）',
    j1 >= 0 && j2 > j1 && j3 > j2 && j4 > j3 && stNow().beats.map((b) => b.type).join('|') === '动作|内心想法|神态|台词',
    JSON.stringify(stNow().beats.map((b) => b.type)));
  /* 添加一拍：默认「动作」→ 改「环境」+ 文本 → 保存为第 5 拍；空行保存会被丢弃 */
  click(P().querySelector('[data-sjda-beatadd]'));
  check('点「＋ 添加一条节拍」→ 新增第 5 行（默认动作，空内容）', rowsNow().length === 5 && rowsNow()[4].type === '动作' && rowsNow()[4].text === '');
  const selNew = P().querySelector('[data-sjda-beat-type="4"]');
  const taNew = P().querySelector('[data-sjda-beat-text="4"]');
  selNew.value = '整段';
  selNew.dispatchEvent(new parentWin.Event('change', { bubbles: true }));
  const phWhole = taNew.placeholder;
  const sameNode = P().querySelector('[data-sjda-beat-text="4"]') === taNew;
  selNew.value = '环境';
  selNew.dispatchEvent(new parentWin.Event('change', { bubbles: true }));
  check('切换节拍类型：placeholder 即时切换且不重建输入框（整段 → 环境）',
    sameNode && /整段自由文本/.test(phWhole) && /这一拍写什么/.test(taNew.placeholder),
    JSON.stringify({ sameNode, phWhole, phEnv: taNew.placeholder }));
  setInput(taNew, '窗外下起细雨，檐角滴水');
  click(P().querySelector('[data-sjda-beatadd]'));
  check('再添加第 6 行留空不填 → 保存时丢弃空行（仍为 5 拍）', rowsNow().length === 6 && rowsNow()[5].text === '');
  click(P().querySelector('[data-sjda-nextsave]'));
  const st5 = stNow();
  check('保存：第 5 拍（环境）落库；空行被丢弃；注入含 5. 【环境】',
    st5.beats.length === 5 && st5.beats[4].type === '环境' && st5.beats[4].text === '窗外下起细雨，檐角滴水'
    && /5\. 【环境】窗外下起细雨，檐角滴水/.test((injections['sjda_base'] || {}).value || '')
    && /按 1 → 5 的顺序/.test((injections['sjda_base'] || {}).value || ''),
    JSON.stringify(st5.beats));
  /* ↓ 把第 1 条下移 → 内心想法 排到最前；删掉第 4 条（神态） */
  click(P().querySelector('[data-sjda-beatdown="0"]'));
  click(P().querySelector('[data-sjda-beatdel="2"]'));   // 下移后第 3 行是「神态」
  const afterMove = rowsNow();
  check('点 ↓ 第 1 条下移 + 删第 4 条（神态）：行顺序 = 内心想法 / 动作 / 台词 / 环境',
    afterMove.map((x) => x.type).join('|') === '内心想法|动作|台词|环境', JSON.stringify(afterMove.map((x) => x.type)));
  click(P().querySelector('[data-sjda-nextsave]'));
  check('保存后落库为 4 拍且注入 1. 【内心想法】在最前',
    stNow().beats.length === 4 && stNow().beats[0].type === '内心想法'
    && /1\. 【内心想法】沈砚：她怎么会在这里？/.test((injections['sjda_base'] || {}).value || ''),
    JSON.stringify(stNow().beats));
  /* 草稿保留：改了不保存 → 切页再回来还在（AI 重绘也不丢） */
  setInput(P().querySelector('[data-sjda-beat-text="0"]'), '只存在草稿里还没保存的改写');
  click(P().querySelector('[data-sjda-tab="cur"]'));
  click(P().querySelector('[data-sjda-tab="story"]'));
  check('草稿保留：未保存的节拍改写切页再回来还在（不丢字、未落盘）',
    rowsNow()[0].text === '只存在草稿里还没保存的改写'
    && stNow().beats[0].text === '沈砚：她怎么会在这里？',
    JSON.stringify({ dom: rowsNow()[0], saved: stNow().beats[0] }));
  /* 旧数据（只有 text）：显示为一条「整段」，注入保持原来的单块措辞、不编号；保存后写入 beats 单条整段 */
  meta.sjda_story = JSON.stringify({ next: { text: '旧的单段下一步剧情：下一幕去钟楼', at: 0 } });
  closeP();
  btnHandlers['编辑世界基底（自动）']();          // 重开面板 = 草稿清空，按落盘数据重新载入（模拟换聊天 / 重开）
  click(P().querySelector('[data-sjda-tab="story"]'));
  fire('G');                                     // 重新注入（旧数据文本走旧块）
  const legacyRows = rowsNow();
  const injLegacy = (injections['sjda_base'] || {}).value || '';
  check('旧数据兼容：只有 text 的聊天显示为 1 条「整段」节拍；注入保持旧单块措辞（不编号、无节拍指令）',
    legacyRows.length === 1 && legacyRows[0].type === '整段' && legacyRows[0].text === '旧的单段下一步剧情：下一幕去钟楼'
    && /【下一步剧情 · 本轮引导】/.test(injLegacy) && /旧的单段下一步剧情：下一幕去钟楼/.test(injLegacy)
    && !/1\. 【/.test(injLegacy) && /以上是作者为下一轮正文填写的剧情走向引导/.test(injLegacy),
    JSON.stringify({ legacyRows, tail: injLegacy.slice(-300) }));
  click(P().querySelector('[data-sjda-nextsave]'));
  check('旧数据不改直接保存：规范化为 1 条整段节拍（text 同步），注入仍是旧单块措辞',
    stNow().beats.length === 1 && stNow().beats[0].type === '整段'
    && stNow().text === '旧的单段下一步剧情：下一幕去钟楼'
    && !/1\. 【/.test((injections['sjda_base'] || {}).value || ''));
  /* 上限：12 条满后不再显示添加按钮 */
  const twelve = [];
  for (let i = 0; i < 12; i++) twelve.push({ type: '动作', text: '第 ' + (i + 1) + ' 拍' });
  meta.sjda_story = JSON.stringify({ next: { text: '', beats: twelve, at: 1 } });
  closeP();
  btnHandlers['编辑世界基底（自动）']();
  click(P().querySelector('[data-sjda-tab="story"]'));
  check('节拍上限 12 条：满 12 条时隐藏「添加一条节拍」并显示已达上限提示',
    rowsNow().length === 12 && !P().querySelector('[data-sjda-beatadd]') && /已达上限 12 拍/.test(P().querySelector('[data-sjda-nextcard]').textContent));
  closeP();
}

/* ---------- 5t. v6.0.0 设定页 · 分类提示词与停用 ---------- */
console.log('\n=== 5t. 设定页 · 分类：默认提示词 / 停用 / 自定义 / 恢复默认 / 徽标 ===');
{
  ctx.chat = [{ is_user: true, mes: '开始' }];
  delete meta.sjda_cats; delete meta.sjda_ops; delete meta.sjda_feedback; delete meta.sjda_story;
  meta.sjda_base = v2Seed([
    { name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1' })] },
    { name: '力量体系', items: [{ id: 'p1', title: '炼气', fields: { '体系内容': '引气入体', '适用范围': '修真界' } }] },
  ]);
  openCur();
  check('设定页工具栏有「分类」按钮', !!P().querySelector('[data-sjda-catcfg]') && /分类/.test(P().querySelector('[data-sjda-catcfg]').textContent));
  click(P().querySelector('[data-sjda-catcfg]'));
  let sh = P().querySelector('.sjda-sheet');
  const rows = sh ? Array.from(sh.querySelectorAll('[data-sjda-catcfgrow]')).map((r) => r.getAttribute('data-sjda-catcfgrow')) : [];
  check('分类浮层：8 个分类行（顺序同 CAT_DEFS）+ 每行开关 / 提示词框 / 恢复默认 / 字数',
    rows.join('|') === '世界规则|地理环境|律法制度|势力组织|角色|器物|历史|力量体系'
    && !!sh.querySelector('[data-sjda-catoff][data-sjda-catoff="角色"]') && !!sh.querySelector('[data-sjda-catprompt][data-sjda-catprompt="角色"]')
    && !!sh.querySelector('[data-sjda-catreset][data-sjda-catreset="角色"]') && !!sh.querySelector('[data-sjda-catcnt][data-sjda-catcnt="角色"]'), rows.join('|'));
  const roleTa = sh.querySelector('[data-sjda-catprompt][data-sjda-catprompt="角色"]');
  check('角色默认提示词 = 03 分类段（字段键 + 衣装 / 当前状态维护行）',
    !!roleTa && /角色（可写 类别:人物/.test(roleTa.value) && /衣装：此刻穿着/.test(roleTa.value) && /当前状态：当前动作/.test(roleTa.value));
  const pChk = sh.querySelector('[data-sjda-catoff][data-sjda-catoff="力量体系"]');
  pChk.checked = true;
  setInput(roleTa, '只写人物，不写动物');
  click(sh.querySelector('[data-sjda-catcfgok]'));
  const saved = JSON.parse(meta.sjda_cats || '{}');
  check('保存分类设置：停用力量体系 + 角色自定义提示词写入 sjda_cats（并关闭浮层）',
    saved.v === 1 && saved.cats && saved.cats['力量体系'] && saved.cats['力量体系'].off === true
    && saved.cats['角色'] && saved.cats['角色'].prompt === '只写人物，不写动物' && !P().querySelector('.sjda-sheet'), JSON.stringify(saved));
  check('停用分类在设定总览分类头显示「已停用」徽标', (() => {
    const row = Array.from(P().querySelectorAll('.sjda-catrow')).find((c) => c.querySelector('.sjda-cardname') && c.querySelector('.sjda-cardname').textContent === '力量体系');
    return !!row && /已停用/.test(row.querySelector('.sjda-cardhead').textContent);
  })());
  check('停用分类的条目仍在面板显示（作者仍可手动编辑）', !!P().querySelector('[data-sjda-itemcard="p1"]') || /炼气/.test(P().textContent), P().textContent.slice(0, 200));
  /* 重新打开：回显 */
  click(P().querySelector('[data-sjda-catcfg]'));
  sh = P().querySelector('.sjda-sheet');
  check('重开分类浮层回显：力量体系已勾选停用；角色提示词为自定义文本',
    !!sh.querySelector('[data-sjda-catoff][data-sjda-catoff="力量体系"]').checked
    && sh.querySelector('[data-sjda-catprompt][data-sjda-catprompt="角色"]').value === '只写人物，不写动物');
  click(sh.querySelector('[data-sjda-catreset][data-sjda-catreset="角色"]'));
  const roleTa2 = sh.querySelector('[data-sjda-catprompt][data-sjda-catprompt="角色"]');
  check('「恢复默认」把该分类提示词填回默认文本（含 衣装 / 当前状态）且字数同步',
    /角色（可写 类别:人物/.test(roleTa2.value) && /衣装：此刻穿着/.test(roleTa2.value)
    && sh.querySelector('[data-sjda-catcnt][data-sjda-catcnt="角色"]').textContent === String(roleTa2.value.trim().length));
  click(sh.querySelector('[data-sjda-catcfgok]'));
  const saved2 = JSON.parse(meta.sjda_cats || '{}');
  check('恢复默认保存：角色自定义被清除（与默认相同不存覆盖），力量体系仍停用',
    saved2.cats && !saved2.cats['角色'] && saved2.cats['力量体系'] && saved2.cats['力量体系'].off === true, JSON.stringify(saved2));
  /* 取消停用 → 配置全默认：sjda_cats 删除、徽标消失 */
  click(P().querySelector('[data-sjda-catcfg]'));
  sh = P().querySelector('.sjda-sheet');
  sh.querySelector('[data-sjda-catoff][data-sjda-catoff="力量体系"]').checked = false;
  click(sh.querySelector('[data-sjda-catcfgok]'));
  check('取消停用保存：sjda_cats 清空删除；设定页分类头不再有「已停用」徽标',
    meta.sjda_cats === undefined && !Array.from(P().querySelectorAll('.sjda-catrow')).some((c) => /已停用/.test((c.querySelector('.sjda-cardhead') || {}).textContent || '')),
    String(meta.sjda_cats));
  closeP();
}

/* ---------- 5u. v6.0.0 P4 剧情页：当前场景 / 事件流水 / 大总结 ---------- */
console.log('\n=== 5u. 剧情页 · 当前场景 / 事件流水 / 大总结（生成 / 编辑 / 旧版 / 自动开关 / stale / 已总结分组） ===');
{
  ctx.chat = [{ is_user: true, mes: '开始' }];
  delete meta.sjda_ops; delete meta.sjda_feedback; delete meta.sjda_cats; delete meta.sjda_story;
  meta.sjda_base = v2Seed([{ name: '角色', items: [
    roleSpec('林知夏', {}, { id: 'r1', trigger: ['林知夏'] }),
    roleSpec('沈砚', {}, { id: 'r2', trigger: ['沈砚'] }),
    animalSpec('旺财', {}, { id: 'a1', trigger: ['旺财'] }),
    { id: 'player', title: '<user>', sub: '人物', player: true, fields: { '性别': '女' }, playerExt: {} },
  ] }]);
  openCur();
  click(P().querySelector('[data-sjda-tab="story"]'));
  check('剧情页渲染四块卡片：下一步剧情 → 当前场景 → 大总结 → 事件流水', (() => {
    const cards = Array.from(P().querySelectorAll('[data-sjda-story] > .sjda-pfcard')).map((c) => c.getAttribute('data-sjda-nextcard') ? 'next' : (c.getAttribute('data-sjda-scenecard') ? 'scene' : (c.getAttribute('data-sjda-sumcard') ? 'sum' : (c.getAttribute('data-sjda-evcard') ? 'ev' : '?'))));
    return cards.join('|') === 'next|scene|sum|ev';
  })());
  check('空态：场景四栏「未填写」+ 大总结「还没有大总结」+ 事件空提示 + 自动大总结默认未勾选（每 20 轮）',
    Array.from(P().querySelectorAll('[data-sjda-scenecard] .sjda-pfempty')).length === 4
    && !!P().querySelector('[data-sjda-sumempty]') && !!P().querySelector('[data-sjda-evempty]')
    && P().querySelector('[data-sjda-sumauto]') && P().querySelector('[data-sjda-sumauto]').checked === false
    && /每 20 轮/.test(P().querySelector('[data-sjda-sumcard]').textContent));
  /* 场景浮层：只列 角色·人物（不含玩家 / 动物） */
  click(P().querySelector('[data-sjda-sceneedit]'));
  let sh = P().querySelector('.sjda-sheet');
  const pIds = sh ? Array.from(sh.querySelectorAll('[data-sjda-scenep]')).map((e) => e.getAttribute('data-sjda-scenep')) : [];
  check('场景浮层：在场角色多选只列 角色·人物（林知夏 / 沈砚；不含玩家、不含动物旺财）+ 时间 / 地点 / 备注输入',
    pIds.join('|') === 'r1|r2' && !!sh.querySelector('[data-sjda-scenetime]') && !!sh.querySelector('[data-sjda-sceneplace]') && !!sh.querySelector('[data-sjda-scenenote]'),
    pIds.join('|'));
  setInput(sh.querySelector('[data-sjda-scenetime]'), '第三天 傍晚 18:20');
  setInput(sh.querySelector('[data-sjda-sceneplace]'), '城南钟楼顶层');
  sh.querySelector('[data-sjda-scenep="r1"]').checked = true;
  sh.querySelector('[data-sjda-scenep="r2"]').checked = true;
  setInput(sh.querySelector('[data-sjda-scenenote]'), '暴雨夜，只有一盏油灯');
  click(sh.querySelector('[data-sjda-sceneok]'));
  const stS = JSON.parse(meta.sjda_story || '{}');
  check('保存场景：写入 sjda_story.scene（时间 / 地点 / 在场 r1,r2 / 备注）+ 注入出现【当前场景】+ 浮层关闭',
    stS.scene && stS.scene.time === '第三天 傍晚 18:20' && stS.scene.place === '城南钟楼顶层' && stS.scene.present.join(',') === 'r1,r2' && stS.scene.note === '暴雨夜，只有一盏油灯'
    && /【当前场景】时间：第三天 傍晚 18:20 ｜ 地点：城南钟楼顶层 ｜ 在场：林知夏、沈砚 ｜ 备注：暴雨夜，只有一盏油灯/.test((injections['sjda_base'] || {}).value || '')
    && !P().querySelector('.sjda-sheet'), JSON.stringify(stS.scene));
  check('场景卡片回显：时间 / 地点 / 在场 / 备注四行',
    /第三天 傍晚 18:20/.test(P().querySelector('[data-sjda-scenecard]').textContent)
    && /城南钟楼顶层/.test(P().querySelector('[data-sjda-scenecard]').textContent)
    && /林知夏、沈砚/.test(P().querySelector('[data-sjda-scenecard]').textContent)
    && /暴雨夜，只有一盏油灯/.test(P().querySelector('[data-sjda-scenecard]').textContent));
  /* 事件：＋记一条 → 保存 → 改 */
  click(P().querySelector('[data-sjda-evnew]'));
  sh = P().querySelector('.sjda-sheet');
  check('「＋ 记一条」浮层：时间 / 地点 / 事件输入框', !!sh && !!sh.querySelector('[data-sjda-evt]') && !!sh.querySelector('[data-sjda-evplace]') && !!sh.querySelector('[data-sjda-evtext]'));
  setInput(sh.querySelector('[data-sjda-evt]'), '第三天 傍晚');
  setInput(sh.querySelector('[data-sjda-evplace]'), '城南钟楼');
  setInput(sh.querySelector('[data-sjda-evtext]'), '林知夏拿到半张地图');
  click(sh.querySelector('[data-sjda-evok]'));
  let stE = JSON.parse(meta.sjda_story || '{}');
  const ev1 = (stE.events || [])[0];
  check('手动记事件：写入 sjda_story.events（floor / mkey 空、时间 / 地点 / 文本）+ 列表显示 + 注入【剧情纪事】',
    (stE.events || []).length === 1 && !!ev1 && ev1.text === '林知夏拿到半张地图' && ev1.floor === '' && ev1.mkey === ''
    && !!P().querySelector('[data-sjda-ev="' + ev1.id + '"]') && /林知夏拿到半张地图/.test(P().querySelector('[data-sjda-evcard]').textContent)
    && /【剧情纪事】\n最近事件：\n1\) \[第三天 傍晚 · 城南钟楼\] 林知夏拿到半张地图/.test((injections['sjda_base'] || {}).value || ''),
    JSON.stringify({ ev1, inj: (injections['sjda_base'] || {}).value || '' }));
  click(P().querySelector('[data-sjda-tab="inj"]'));
  {
    const sb = P().querySelector('[data-sjda-injstory]');
    check('注入页「剧情注入」块：列出 当前场景 + 【剧情纪事】原文 + 不占配额 / 不计入条目数说明（v6.1.1）',
      !!sb && /场景 \/ 纪事/.test(sb.textContent) && /【当前场景】/.test(sb.textContent)
      && /【剧情纪事】\n最近事件：\n1\) \[第三天 傍晚 · 城南钟楼\] 林知夏拿到半张地图/.test(sb.textContent)
      && /不占 20 触发 \/ 7 跟随配额/.test(sb.textContent), sb ? sb.textContent.slice(0, 260) : 'no block');
  }
  click(P().querySelector('[data-sjda-tab="story"]'));
  click(P().querySelector('[data-sjda-evedit="' + ev1.id + '"]'));
  sh = P().querySelector('.sjda-sheet');
  check('「改事件」浮层回显原内容', !!sh && sh.querySelector('[data-sjda-evtext]').value === '林知夏拿到半张地图' && sh.querySelector('[data-sjda-evt]').value === '第三天 傍晚');
  setInput(sh.querySelector('[data-sjda-evtext]'), '林知夏在钟楼拿到半张地图');
  click(sh.querySelector('[data-sjda-evok]'));
  stE = JSON.parse(meta.sjda_story || '{}');
  check('改事件：正文更新、id / 时间保留', stE.events[0].id === ev1.id && stE.events[0].text === '林知夏在钟楼拿到半张地图' && stE.events[0].time === '第三天 傍晚');
  /* 再记一条 + 大总结生成 */
  click(P().querySelector('[data-sjda-evnew]'));
  sh = P().querySelector('.sjda-sheet');
  setInput(sh.querySelector('[data-sjda-evt]'), '第三天 深夜');
  setInput(sh.querySelector('[data-sjda-evplace]'), '城外官道');
  setInput(sh.querySelector('[data-sjda-evtext]'), '沈砚决定连夜出城');
  click(sh.querySelector('[data-sjda-evok]'));
  const sumCalls = [];
  ctx.getChatCompletionModel = () => 'sum-model';
  ctx.chatCompletionSettings = { chat_completion_source: 'openai' };
  ctx.ChatCompletionService = { async processRequest(payload) { sumCalls.push(JSON.parse(JSON.stringify(payload.messages || []))); return { content: '两人在钟楼拿到地图，决定连夜出城。' }; } };
  check('大总结：未总结事件 2 条；有「生成大总结」按钮（无总结时无「重生成」/「看上一版」）',
    /未总结事件：2 条/.test(P().querySelector('[data-sjda-sumunsum]').textContent)
    && !!P().querySelector('[data-sjda-sumgen]') && !P().querySelector('[data-sjda-sumregen]') && !P().querySelector('[data-sjda-sumold]'));
  setInput(P().querySelector('[data-sjda-sumadd]'), '重点保留钟楼线索');
  click(P().querySelector('[data-sjda-sumgen]'));
  await new Promise((r) => setTimeout(r, 30));
  const stSum = JSON.parse(meta.sjda_story || '{}');
  const sum1 = (stSum.summaries || [])[0];
  check('点击「生成大总结」：调用副 API 模型（带追加要求）、存为新版本、卡片显示正文 + 覆盖 / 版本 / 模型信息 + 注入【剧情纪事】大总结',
    sumCalls.length === 1 && !!sum1 && sum1.text === '两人在钟楼拿到地图，决定连夜出城。'
    && /【作者追加要求】\n重点保留钟楼线索/.test(String((sumCalls[0][1] || {}).content || ''))
    && /两人在钟楼拿到地图/.test(P().querySelector('[data-sjda-sumview]').textContent)
    && /共 1 版/.test(P().querySelector('[data-sjda-summeta]').textContent)
    && /【剧情纪事】\n大总结：两人在钟楼拿到地图，决定连夜出城。/.test((injections['sjda_base'] || {}).value || '')
    && !/最近事件：/.test((injections['sjda_base'] || {}).value || ''),
    JSON.stringify({ sum: sum1, meta: P().querySelector('[data-sjda-summeta]') && P().querySelector('[data-sjda-summeta]').textContent, inj: (injections['sjda_base'] || {}).value || '' }));
  check('已总结事件分组：未总结空态 + 「已总结 2 条」折叠（默认收起，点展开可见）',
    !!P().querySelector('[data-sjda-evempty]') && /已总结 2 条/.test(P().querySelector('[data-sjda-evcard]').textContent)
    && !P().querySelector('[data-sjda-evdonelist]'));
  click(P().querySelector('[data-sjda-sumdone]'));
  check('展开已总结事件：列出 2 条、仍在列表里（不物理删除）', !!P().querySelector('[data-sjda-evdonelist]') && /林知夏在钟楼拿到半张地图/.test(P().querySelector('[data-sjda-evdonelist]').textContent));
  /* 编辑大总结 */
  click(P().querySelector('[data-sjda-sumedit]'));
  sh = P().querySelector('.sjda-sheet');
  check('「编辑大总结」浮层回显正文', !!sh && sh.querySelector('[data-sjda-sumedit-ta]').value === '两人在钟楼拿到地图，决定连夜出城。');
  setInput(sh.querySelector('[data-sjda-sumedit-ta]'), '手改版总结：两人拿到地图，连夜出城。');
  click(sh.querySelector('[data-sjda-sumeditok]'));
  check('编辑保存：最新版正文更新（模型标注 作者手改）、注入跟着变', (() => {
    const s = JSON.parse(meta.sjda_story || '{}');
    const last = s.summaries[s.summaries.length - 1];
    return last.text === '手改版总结：两人拿到地图，连夜出城。' && last.model === '作者手改'
      && /大总结：手改版总结：两人拿到地图，连夜出城。/.test((injections['sjda_base'] || {}).value || '');
  })());
  /* 新事件（手记）→ 再生成一版 → 看上一版 */
  click(P().querySelector('[data-sjda-evnew]'));
  sh = P().querySelector('.sjda-sheet');
  setInput(sh.querySelector('[data-sjda-evtext]'), '第四天清晨遇到追兵');
  click(sh.querySelector('[data-sjda-evok]'));
  ctx.ChatCompletionService = { async processRequest() { return { content: '第二版：两人拿到地图出城，途中遇到追兵。' }; } };
  click(P().querySelector('[data-sjda-sumgen]'));
  await new Promise((r) => setTimeout(r, 30));
  check('再生成一版：保留最近 2 版（共 2 版），出现「看上一版」按钮',
    (() => { const s = JSON.parse(meta.sjda_story || '{}'); return s.summaries.length === 2 && s.summaries[1].text.indexOf('第二版') === 0; })()
    && /共 2 版/.test(P().querySelector('[data-sjda-summeta]').textContent) && !!P().querySelector('[data-sjda-sumold]'));
  click(P().querySelector('[data-sjda-sumold]'));
  check('看上一版：显示上一版正文（手改版总结）', !!P().querySelector('[data-sjda-sumoldbox]') && /手改版总结：两人拿到地图，连夜出城。/.test(P().querySelector('[data-sjda-sumoldbox]').textContent));
  click(P().querySelector('[data-sjda-sumold]'));
  check('收起旧版：旧版框消失', !P().querySelector('[data-sjda-sumoldbox]'));
  /* 自动开关 */
  const autoEl = P().querySelector('[data-sjda-sumauto]');
  autoEl.checked = true; autoEl.dispatchEvent(new parentWin.Event('change', { bubbles: true }));
  check('勾选「每 20 轮自动生成大总结」→ 写入 sjda_story.autoSum = true',
    JSON.parse(meta.sjda_story || '{}').autoSum === true && toastLog.some((t) => /已开启：每 20 轮/.test(t[1])));
  const autoEl2 = P().querySelector('[data-sjda-sumauto]');
  autoEl2.checked = false; autoEl2.dispatchEvent(new parentWin.Event('change', { bubbles: true }));
  check('取消勾选 → autoSum = false', JSON.parse(meta.sjda_story || '{}').autoSum === false);
  /* stale 提示：总结引用了已不存在的事件（模拟删楼清事件） */
  {
    const s = JSON.parse(meta.sjda_story || '{}');
    s.summaries[s.summaries.length - 1].eventIds.push('ev-gone');
    meta.sjda_story = JSON.stringify(s);
    click(P().querySelector('[data-sjda-tab="cur"]'));
    click(P().querySelector('[data-sjda-tab="story"]'));
    check('大总结引用了已删除事件 → 显示「可能包含已删除的楼层 / 事件，可重生成」',
      !!P().querySelector('[data-sjda-sumstale]') && /已删除的楼层 \/ 事件/.test(P().querySelector('[data-sjda-sumstale]').textContent));
  }
  /* 清空大总结：事件保留并回到未总结 */
  click(P().querySelector('[data-sjda-sumclear]'));
  check('清空大总结：summaries 清空、事件保留（回到未总结 3 条）',
    (() => { const s = JSON.parse(meta.sjda_story || '{}'); return !(s.summaries || []).length && (s.events || []).length === 3; })()
    && !!P().querySelector('[data-sjda-sumempty]'));
  /* 删除事件 */
  const evsNow = JSON.parse(meta.sjda_story || '{}').events || [];
  click(P().querySelector('[data-sjda-evdel="' + evsNow[evsNow.length - 1].id + '"]'));
  check('删事件：从 sjda_story.events 移除并重绘', (JSON.parse(meta.sjda_story || '{}').events || []).length === 2);
  closeP();
  delete ctx.ChatCompletionService; delete ctx.getChatCompletionModel; delete ctx.chatCompletionSettings;
}

/* ---------- 5v. v6.0.0 P5 整库维护：入口 / 表单校验 / 预览 diff / 应用 / 记录 / 撤销 / 待删勾选 ---------- */
console.log('\n=== 5v. 整库维护：整理全流程（预览→应用→撤销）+ 重建待删勾选 + 表单校验 ===');
{
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const baseSeedMt = v2Seed([
    { name: '地理环境', items: [geoSpec('北京', {}, { id: 'g1', trigger: ['北京'] })] },
    { name: '角色', items: [
      roleSpec('林知夏', { '外貌': '短发' }, { id: 'r1', trigger: ['林知夏', '林知'] }),
      roleSpec('陆沉', {}, { id: 'r3', trigger: ['陆沉'] }),
    ] },
    { name: '器物', items: [
      { id: 'k1', title: '青锋剑', fields: { '介绍': '一柄剑' }, trigger: ['青锋剑', '剑'] },
      { id: 'k2', title: '旧符', fields: { '介绍': '一张旧符' }, trigger: ['旧符'] },
    ] },
    { name: '历史', items: [{ id: 'h1', title: '旧事', fields: { '历史内容': '很久以前的事' }, trigger: ['旧事'] }] },
  ]);
  const setMode = (mode) => { P().querySelectorAll('[data-sjda-maintmode]').forEach((r) => { r.checked = (r.value === mode); }); };
  const setCat = (name, on) => { const c = P().querySelector('[data-sjda-maintcat][value="' + name + '"]'); if (c) c.checked = !!on; };
  const calls = [];
  let replies = [];
  ctx.mainApi = 'openai';
  ctx.chatCompletionSettings = { chat_completion_source: 'openai' };
  ctx.getChatCompletionModel = () => 'maint-model';
  ctx.ChatCompletionService = { async processRequest(payload) { calls.push(payload); return { content: replies.shift() || '<world_edit>\n</world_edit>' }; } };
  ctx.chat = [{ is_user: true, mes: '开始' }];
  delete meta.sjda_ops; delete meta.sjda_feedback; delete meta.sjda_cats; delete meta.sjda_story; delete meta.sjda_maint_snap;
  meta.sjda_base = baseSeedMt;
  openCur();
  check('设定页工具栏有「维护」按钮', !!P().querySelector('[data-sjda-maint]') && /维护/.test(P().querySelector('[data-sjda-maint]').textContent));
  click(P().querySelector('[data-sjda-maint]'));
  let sh = P().querySelector('.sjda-sheet');
  check('维护浮层：4 个模式单选（整理/修复/简化/重建）+ 8 个分类复选 + 追加要求 + 风险说明（新起点 / 逐楼回退失效 / 只留 1 份快照）+ 开始预览',
    !!sh && Array.from(sh.querySelectorAll('[data-sjda-maintmode]')).map((e) => e.value).join('|') === '整理|修复|简化|重建'
    && sh.querySelectorAll('[data-sjda-maintcat]').length === 8 && !!sh.querySelector('[data-sjda-maintadd]')
    && /新起点/.test(sh.textContent) && /逐楼回退/.test(sh.textContent) && /只保留 1 份/.test(sh.textContent)
    && !!sh.querySelector('[data-sjda-maintprev]') && !sh.querySelector('[data-sjda-maintrec]'));
  /* 校验：重建必须选分类；不能一次全选 8 类 */
  setMode('重建');
  click(sh.querySelector('[data-sjda-maintprev]'));
  check('重建未选分类 → 拦下并提示（不调模型、不关浮层）', /至少一个分类/.test((sh.querySelector('[data-sjda-rlerr]') || {}).textContent || '') && calls.length === 0);
  Array.from(sh.querySelectorAll('[data-sjda-maintcat]')).forEach((c) => { c.checked = true; });
  click(sh.querySelector('[data-sjda-maintprev]'));
  check('重建全选 8 类 → 拦下并提示按分类进行', /不要一次选全部 8 类/.test((sh.querySelector('[data-sjda-rlerr]') || {}).textContent || '') && calls.length === 0);
  /* 整理全库（不选分类 = 全库）：4 个有内容分类分批调用 */
  setMode('整理');
  Array.from(sh.querySelectorAll('[data-sjda-maintcat]')).forEach((c) => { c.checked = false; });
  replies = [
    '<world_edit>\n</world_edit>',                                                                        // 地理环境
    '<world_edit>\n~ 角色｜林知夏｜触发:林知夏\n~ 角色｜林知夏｜外貌:长发\n= 陆沉｜林知夏｜甲称:同学｜乙称:同桌\n</world_edit>', // 角色
    '<world_edit>\n~ 器物｜青锋剑｜触发:青锋剑\n</world_edit>',                                              // 器物
    '<world_edit>\n</world_edit>',                                                                        // 历史
  ];
  click(sh.querySelector('[data-sjda-maintprev]'));
  check('点「开始预览」→ 浮层切到生成中提示', /正在按分类调用副 API 模型/.test((P().querySelector('.sjda-sheet') || {}).textContent || ''));
  await wait(60);
  sh = P().querySelector('.sjda-sheet');
  check('全库整理：4 次模型调用（地理/角色/器物/历史）；预览浮层标题「整库维护 · 预览（整理）」', calls.length === 4 && /整库维护 · 预览（整理）/.test((sh && sh.textContent) || ''), String(calls.length));
  check('预览分组：改（2）旧→新（触发 林知夏、林知 → 林知夏；青锋剑、剑 → 青锋剑）+ 关系变化（1 陆沉 ↔ 林知夏）+ 整理报告 + 跳过（1 内容字段被挡）',
    !!sh.querySelector('[data-sjda-maintgrp="chg"]') && /林知夏、林知/.test(sh.textContent) && /青锋剑、剑/.test(sh.textContent)
    && !!sh.querySelector('[data-sjda-maintgrp="rel"]') && /陆沉 ↔ 林知夏/.test(sh.textContent) && /甲称:同学/.test(sh.textContent)
    && !!sh.querySelector('[data-sjda-maintgrp="report"]') && /无任何关系的条目/.test(sh.textContent)
    && !!sh.querySelector('[data-sjda-maintgrp="skip"]') && /整理只改控制项/.test(sh.textContent)
    && /改（2）/.test(sh.textContent) && /关系变化（1）/.test(sh.textContent),
    (sh && sh.textContent || '').slice(0, 500));
  check('预览页警告：确认应用后此前各楼层逐楼回退失效 + 只保留 1 份快照；确认应用按钮可用',
    /此前各楼层的逐楼回退失效/.test(sh.textContent) && /只保留 1 份/.test(sh.textContent)
    && !!sh.querySelector('[data-sjda-maintapply]') && !sh.querySelector('[data-sjda-maintapply]').disabled);
  /* 应用 */
  click(sh.querySelector('[data-sjda-maintapply]'));
  sh = P().querySelector('.sjda-sheet');
  const oA = JSON.parse(meta.sjda_ops || '{}');
  check('确认应用：基础数据更新（触发词收敛、新关系）；ops.maint 记录 + 新基线清空补丁 + 快照保存',
    JSON.stringify(itemOf('角色', '林知夏').trigger) === JSON.stringify(['林知夏'])
    && JSON.stringify(itemOf('器物', '青锋剑').trigger) === JSON.stringify(['青锋剑'])
    && (catOf('人物关系').items || []).some((x) => x.rel && x.rel.kind === 'role' && x.rel.ab === '同学' && x.rel.ba === '同桌')
    && oA.maint && oA.maint.mode === '整理' && oA.maint.n === 3 && oA.maint.skipN === 1
    && oA.basis && Object.keys(oA.patches || {}).length === 0
    && !!meta.sjda_maint_snap && !!JSON.parse(meta.sjda_maint_snap || '{}').base,
    JSON.stringify({ tr: itemOf('角色', '林知夏').trigger, maint: oA.maint }));
  check('结果浮层：生效 3 条 · 跳过 1 条 · 条目 6 → 6 + 「撤销这次维护」按钮',
    !!sh && /生效 3 条/.test(sh.textContent) && /跳过 1 条/.test(sh.textContent) && /条目 6 → 6/.test(sh.textContent)
    && !!sh.querySelector('[data-sjda-maintundo]') && !!sh.querySelector('[data-sjda-maintresult]'),
    sh ? sh.textContent.slice(0, 200) : 'no sheet');
  /* 撤销 */
  click(sh.querySelector('[data-sjda-maintundo]'));
  check('撤销这次维护：恢复维护前设定（触发词回原值、新关系消失）+ 删快照与 maint 记录 + 重开维护浮层且无「上次维护」',
    JSON.stringify(itemOf('角色', '林知夏').trigger) === JSON.stringify(['林知夏', '林知'])
    && JSON.stringify(itemOf('器物', '青锋剑').trigger) === JSON.stringify(['青锋剑', '剑'])
    && !(catOf('人物关系').items || []).some((x) => x.rel && x.rel.kind === 'role')
    && meta.sjda_maint_snap === undefined && !JSON.parse(meta.sjda_ops || '{}').maint
    && !!P().querySelector('.sjda-sheet') && !P().querySelector('[data-sjda-maintrec]'),
    JSON.stringify({ tr: itemOf('角色', '林知夏').trigger, snap: meta.sjda_maint_snap }));
  /* 返回按钮：预览后回到表单并保留所选模式 / 分类 */
  setMode('修复'); setCat('角色', true);
  replies = ['<world_edit>\n</world_edit>'];
  click(P().querySelector('[data-sjda-maintprev]'));
  await wait(40);
  sh = P().querySelector('.sjda-sheet');
  check('按分类预览（修复·角色）：只调 1 次模型；无改动时显示提示且「确认应用」禁用',
    calls.length === 5 && /没有可应用的改动/.test(sh.textContent) && !!sh.querySelector('[data-sjda-maintapply]') && sh.querySelector('[data-sjda-maintapply]').disabled,
    (sh && sh.textContent || '').slice(0, 200));
  click(sh.querySelector('[data-sjda-maintback]'));
  sh = P().querySelector('.sjda-sheet');
  check('预览页「返回」：回到表单并保留上次选择（模式 修复 + 分类 角色 勾选）',
    !!sh && sh.querySelector('[data-sjda-maintmode][value="修复"]').checked && sh.querySelector('[data-sjda-maintcat][value="角色"]').checked
    && !sh.querySelector('[data-sjda-maintresult]'));
  click(sh.querySelector('[data-sjda-sheetclose]'));

  /* 重建 · 按分类 + 待删默认不删（勾选才删）+ 记录回显 */
  click(P().querySelector('[data-sjda-maint]'));
  setMode('重建'); setCat('角色', false); setCat('器物', true);
  replies = ['<world_edit>\n~ 器物｜青锋剑｜介绍:一柄寒铁长剑\n+ 器物｜铁尺｜介绍:一柄铁尺｜触发:铁尺\n- 器物｜旧符\n</world_edit>'];
  click(P().querySelector('[data-sjda-maintprev]'));
  await wait(40);
  sh = P().querySelector('.sjda-sheet');
  check('重建预览：有 ＋新增（铁尺）与 待删（旧符）+ 删除复选默认未勾选；改（青锋剑 介绍 旧→新）',
    !!sh.querySelector('[data-sjda-maintgrp="add"]') && /铁尺/.test(sh.textContent)
    && !!sh.querySelector('[data-sjda-maintdel]') && sh.querySelector('[data-sjda-maintdel]').checked === false
    && /待删（1）/.test(sh.textContent) && /－ 器物｜旧符/.test(sh.textContent)
    && /一柄寒铁长剑/.test(sh.textContent));
  click(sh.querySelector('[data-sjda-maintapply]'));
  sh = P().querySelector('.sjda-sheet');
  check('不勾选删除直接应用：青锋剑重写（id 不变）、铁尺新建、旧符仍在；结果含 跳过 1 条（未勾选待删）',
    itemOf('器物', '青锋剑') && itemOf('器物', '青锋剑').id === 'k1' && itemOf('器物', '青锋剑').fields['介绍'] === '一柄寒铁长剑'
    && !!itemOf('器物', '铁尺') && !!itemOf('器物', '旧符')
    && /生效 2 条/.test(sh.textContent) && /跳过 1 条/.test(sh.textContent),
    JSON.stringify({ k: itemOf('器物', '青锋剑') && itemOf('器物', '青锋剑').fields, old: !!itemOf('器物', '旧符'), sheet: sh.textContent.slice(0, 160) }));
  closeSheetForTest();
  function closeSheetForTest() { const c = P().querySelector('.sjda-sheet [data-sjda-sheetclose]'); if (c) click(c); }
  /* 重开维护浮层：显示上次维护记录 + 撤销按钮 */
  click(P().querySelector('[data-sjda-maint]'));
  sh = P().querySelector('.sjda-sheet');
  check('重开维护浮层显示上次维护记录（重建 · 范围 器物 · 生效 2 条 · 跳过 1 条 · 条目与字数 fromTo）+ 撤销按钮',
    !!sh.querySelector('[data-sjda-maintrec]') && /上次维护：重建/.test(sh.querySelector('[data-sjda-maintrec]').textContent)
    && /范围：器物/.test(sh.querySelector('[data-sjda-maintrec]').textContent)
    && /生效 2 条/.test(sh.querySelector('[data-sjda-maintrec]').textContent)
    && /条目 6 → 7/.test(sh.querySelector('[data-sjda-maintrec]').textContent)
    && !!sh.querySelector('[data-sjda-maintundo]'),
    sh.querySelector('[data-sjda-maintrec]') && sh.querySelector('[data-sjda-maintrec]').textContent);
  click(sh.querySelector('[data-sjda-maintundo]'));
  check('从维护浮层撤销：恢复设定并清掉记录与快照',
    !!itemOf('器物', '旧符') && itemOf('器物', '青锋剑').fields['介绍'] === '一柄剑' && !itemOf('器物', '铁尺')
    && meta.sjda_maint_snap === undefined && !JSON.parse(meta.sjda_ops || '{}').maint);
  /* 勾选删除后再应用 */
  setMode('重建'); setCat('角色', false); setCat('器物', true);
  replies = ['<world_edit>\n- 器物｜旧符\n</world_edit>'];
  click(P().querySelector('[data-sjda-maintprev]'));
  await wait(40);
  sh = P().querySelector('.sjda-sheet');
  sh.querySelector('[data-sjda-maintdel]').checked = true;
  click(sh.querySelector('[data-sjda-maintapply]'));
  sh = P().querySelector('.sjda-sheet');
  check('勾选「同时删除」后应用：旧符被删（待删不再计入跳过）',
    !itemOf('器物', '旧符') && /生效 1 条/.test(sh.textContent) && !/跳过/.test(sh.textContent),
    sh.textContent.slice(0, 160));
  closeSheetForTest();
  closeP();
  delete ctx.ChatCompletionService; delete ctx.getChatCompletionModel; delete ctx.chatCompletionSettings; delete ctx.mainApi;
}

console.log('\n=== 5z. v6.3.0 玩家页顶部「叙事视角」三模式 + 性格 / 内心想法 ===');
{
  delete meta.sjda_ops; delete meta.sjda_feedback; delete meta.sjda_cats; delete meta.sjda_story; delete meta.sjda_plot; delete meta.sjda_playmode;
  ctx.chat = [{ is_user: true, mes: '开始' }];
  meta.sjda_base = v2Seed([{ name: '角色', items: [
    { id: 'player', title: '<user>', sub: '人物', player: true, fields: { '性别': '女', '年龄': '17', '性格': '沉静', '种族': '人类', '外貌': '短发', '衣装': '校服', '爱好': '看书', '当前动作': '在教室等人' }, playerExt: {} },
    roleSpec('沈砚', {}, { id: 'r1', trigger: ['沈砚'] }),
  ] }]);
  btnHandlers['编辑世界基底（自动）']();
  if (!P().querySelector('[data-sjda-player]')) click(P().querySelector('[data-sjda-tab="player"]'));
  const rootZ = () => P().querySelector('[data-sjda-player]');
  const injZ = () => (injections['sjda_base'] || {}).value || '';
  check('玩家页最顶 = 叙事视角条（三选一：玩家模式 / 观察模式 / 上帝模式；默认玩家模式高亮）', (() => {
    const bar = rootZ() && rootZ().firstElementChild && rootZ().firstElementChild.getAttribute('data-sjda-playmodebar') === '1';
    const btns = Array.from(P().querySelectorAll('[data-sjda-playmode]')).map((b) => b.textContent.trim());
    const on = P().querySelector('[data-sjda-playmode].sjda-playmode-on');
    return !!bar && btns.join('|') === '玩家模式|观察模式|上帝模式' && !!on && on.getAttribute('data-sjda-playmode') === 'player';
  })());
  check('默认进入玩家模式：资料页含 性格 行（无 内心想法 行）',
    !!P().querySelector('[data-sjda-player] [data-sjda-pfview="性格"]')
    && !P().querySelector('[data-sjda-player] [data-sjda-pfview="内心想法"]'));
  click(P().querySelector('[data-sjda-playmode="observer"]'));
  check('点「观察模式」：写入 sjda_playmode="observer"、高亮切换、注入改为观察模式',
    JSON.parse(meta.sjda_playmode) === 'observer'
    && P().querySelector('[data-sjda-playmode].sjda-playmode-on').getAttribute('data-sjda-playmode') === 'observer'
    && /【叙事视角 · 观察模式】/.test(injZ()) && !/【叙事视角 · 玩家模式】/.test(injZ()));
  click(P().querySelector('[data-sjda-playmode="player"]'));
  check('切回「玩家模式」：注入带【叙事视角 · 玩家模式】（默认模式口径；不落盘 = 删键）',
    meta.sjda_playmode === undefined
    && /【叙事视角 · 玩家模式】/.test(injZ()) && !/【叙事视角 · 观察模式】/.test(injZ()));
  click(P().querySelector('[data-sjda-playmode="god"]'));
  check('点「上帝模式」：写入 sjda_playmode="god"、注入改为上帝模式且无【玩家】块',
    JSON.parse(meta.sjda_playmode) === 'god' && /【叙事视角 · 上帝模式】/.test(injZ()) && !/【玩家】/.test(injZ()));
  check('上帝模式资料页保留：性格行 + 内心想法行（未填写占位）可见',
    !!rootZ() && !!P().querySelector('[data-sjda-player] [data-sjda-pfview="性格"]')
    && !!P().querySelector('[data-sjda-player] [data-sjda-pfview="内心想法"]'));
  /* 上帝模式编辑表单：多出 内心想法；保存落库 */
  click(P().querySelector('[data-sjda-pedit]'));
  check('上帝模式编辑表单：有 性格 / 内心想法 输入框', !!P().querySelector('[data-sjda-pf="性格"]') && !!P().querySelector('[data-sjda-pf="内心想法"]'));
  setInput(P().querySelector('[data-sjda-pf="性格"]'), '活泼');
  setInput(P().querySelector('[data-sjda-pf="内心想法"]'), '有点困');
  click(P().querySelector('[data-sjda-psave]'));
  {
    const pl = itemOf('角色', '<user>');
    check('上帝模式保存资料：性格 / 内心想法 落库并回到资料页显示',
      !!pl && pl.fields['性格'] === '活泼' && pl.fields['内心想法'] === '有点困'
      && /有点困/.test(P().querySelector('[data-sjda-player] [data-sjda-pfview="内心想法"]').textContent)
      && /活泼/.test(P().querySelector('[data-sjda-player] [data-sjda-pfview="性格"]').textContent), JSON.stringify(pl && pl.fields));
  }
  /* 切回玩家模式：内心想法行消失、编辑表单不再有 内心想法；性格保留 */
  click(P().querySelector('[data-sjda-playmode="player"]'));
  check('切回玩家模式：资料页不再显示 内心想法 行（性格仍在）；注入回到玩家模式',
    !P().querySelector('[data-sjda-player] [data-sjda-pfview="内心想法"]')
    && !!P().querySelector('[data-sjda-player] [data-sjda-pfview="性格"]')
    && /【叙事视角 · 玩家模式】/.test(injZ()));
  click(P().querySelector('[data-sjda-pedit]'));
  check('玩家模式编辑表单：无 内心想法 输入框（有 性格）', !!P().querySelector('[data-sjda-pf="性格"]') && !P().querySelector('[data-sjda-pf="内心想法"]'));
  click(P().querySelector('[data-sjda-pcancel]'));
  closeP();
}

console.log('\n=== 5aa. v6.5.0-P0 UI 回归：大总结编辑弹窗 / 二级切换草稿 / 模板排除玩家 / 切聊天清浮层 ===');
{
  ctx.chat = [{ is_user: true, mes: '开始' }];
  delete meta.sjda_ops; delete meta.sjda_feedback; delete meta.sjda_cats; delete meta.sjda_plot;
  meta.sjda_story = JSON.stringify({
    scene: { time: '', place: '', present: [], note: '', at: 0 },
    next: { text: '', at: 0 },
    events: [],
    summaries: [{ id: 's1', text: '旧大总结原文', fromFloor: 1, toFloor: 2, at: Date.now(), model: 'm' }],
  });
  meta.sjda_base = v2Seed([{ name: '角色', items: [
    { id: 'player', title: '<user>', sub: '人物', player: true, fields: { '性别': '女' }, playerExt: {} },
    roleSpec('林知夏', { '性别': '女', '外貌': '长发' }, { id: 'r1', trigger: ['林知夏'] }),
  ] }]);
  openCur();
  click(P().querySelector('[data-sjda-tab="story"]'));
  click(P().querySelector('[data-sjda-sumedit="1"]'));
  const sumTa = P().querySelector('[data-sjda-sumedit-ta]');
  check('P0 大总结编辑弹窗：textarea 使用 data-sjda-sumedit-ta（不与按钮冲突）', !!sumTa && !P().querySelector('textarea[data-sjda-sumedit]'));
  sumTa.value = '改后的总结内容';
  click(sumTa);
  check('P0 大总结编辑弹窗：点击 textarea 不会重开弹窗丢内容', P().querySelector('[data-sjda-sumedit-ta]').value === '改后的总结内容');
  click(P().querySelector('[data-sjda-sumeditok="1"]'));
  check('P0 大总结编辑弹窗：保存生效', (JSON.parse(meta.sjda_story).summaries[0].text === '改后的总结内容'));

  /* 二级下拉切换：不立即写盘，保留共享字段（如外貌/标题） */
  click(P().querySelector('[data-sjda-tab="cur"]'));
  const roleCat = JSON.parse(meta.sjda_base).cats.find((c) => c.name === '角色');
  click(P().querySelector('[data-sjda-opencat="' + roleCat.id + '"]'));
  click(P().querySelector('[data-sjda-edititem="r1"]'));
  const baseBeforeSub = meta.sjda_base;
  const subSel = P().querySelector('[data-sjda-f-sub]');
  subSel.value = '动物';
  subSel.dispatchEvent(new parentWin.Event('change', { bubbles: true }));
  const r1AfterSwitch = JSON.parse(meta.sjda_base).cats.find((c) => c.name === '角色').items.find((x) => x.id === 'r1');
  check('P0 切换二级下拉：不立即写盘（原 sub/fields 未被清空）',
    meta.sjda_base === baseBeforeSub && r1AfterSwitch.sub === '人物' && r1AfterSwitch.fields['外貌'] === '长发');
  check('P0 切换二级下拉：暂存草稿保留共享字段（标题 / 外貌）',
    P().querySelector('[data-sjda-f-title]').value === '林知夏' && P().querySelector('[data-sjda-f="外貌"]').value === '长发');
  click(P().querySelector('[data-sjda-canceledit="1"]'));
  const r1AfterCancel = JSON.parse(meta.sjda_base).cats.find((c) => c.name === '角色').items.find((x) => x.id === 'r1');
  check('P0 切换二级下拉后点取消：原条目完好无损', r1AfterCancel.sub === '人物' && r1AfterCancel.fields['性别'] === '女');

  /* itplPickableGroups 排除玩家 */
  click(P().querySelector('[data-sjda-settings="1"]'));
  click(P().querySelector('[data-sjda-tpl="1"]'));
  click(P().querySelector('[data-sjda-itplnew="1"]'));
  const picks = Array.from(P().querySelectorAll('[data-sjda-itplpick]')).map((el) => el.getAttribute('data-sjda-itplpick'));
  check('P0 模板条目选择器：排除玩家条目（id=player 不在可勾列表）',
    picks.some((p) => p.endsWith('|r1')) && picks.every((p) => !p.endsWith('|player')), JSON.stringify(picks));
  /* CHAT_CHANGED 关闭浮层 */
  fire('chat_id_changed');
  check('P0 CHAT_CHANGED：自动关闭打开的浮层（避免把上一聊天的表单提交到新聊天）', !P().querySelector('.sjda-sheet'));
  /* v6.5.0 无障碍：role="button" tabindex="0" 支持 Enter / Space 触发点击 */
  click(P().querySelector('[data-sjda-tab="cur"]'));
  const closedRow = Array.from(P().querySelectorAll('.sjda-catrow')).find((r) => !r.classList.contains('sjda-catrow-open'));
  const catInfo = closedRow && closedRow.querySelector('[data-sjda-opencat]');
  let keyOpen = false, keyClose = false;
  if (catInfo) {
    const catId = catInfo.getAttribute('data-sjda-opencat');
    catInfo.dispatchEvent(new parentWin.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    const afterEnter = P().querySelector('[data-sjda-opencat="' + catId + '"]');
    keyOpen = !!(afterEnter && afterEnter.closest('.sjda-catrow').classList.contains('sjda-catrow-open'));
    if (afterEnter) {
      afterEnter.dispatchEvent(new parentWin.KeyboardEvent('keydown', { key: ' ', bubbles: true }));
      const afterSpace = P().querySelector('[data-sjda-opencat="' + catId + '"]');
      keyClose = !!(afterSpace && !afterSpace.closest('.sjda-catrow').classList.contains('sjda-catrow-open'));
    }
  }
  check('v6.5.0 无障碍：role=button tabindex=0 分类头支持 Enter 展开 / Space 收起（键盘委托）', keyOpen && keyClose, JSON.stringify({ keyOpen, keyClose }));
  closeP();
}



console.log('\n=== 5ac. v6.6.0 人物长期规划：人物表单 / 玩家资料与编辑 / 注入页展示 / 引擎页已移除 ===');
{
  ctx.chat = [{ is_user: true, mes: '开始' }];
  delete meta.sjda_ops; delete meta.sjda_feedback; delete meta.sjda_cats; delete meta.sjda_force; delete meta.sjda_playmode;
  ctx.name1 = '林知夏';
  const planSeed = v2Seed([
    { name: '角色', items: [
      { id: 'player', title: '<user>', sub: '人物', player: true, fields: { '性别': '女', '年龄': '17', '性格': '沉静', '种族': '人类', '外貌': '短发', '长期规划': '查清母亲失踪的真相', '规划进展': '已找到一张旧车票' }, playerExt: {} },
      roleSpec('沈砚', {}, { id: 'r1', trigger: ['沈砚'] }),
      roleSpec('顾青', {}, { id: 'r2', trigger: ['顾青'] }),
    ] },
  ]);
  meta.sjda_base = planSeed;
  meta.sjda_story = JSON.stringify({ scene: { time: '傍晚', place: '茶馆', present: ['r1'], note: '', at: 1 }, next: { text: '', at: 0 }, events: [], summaries: [], autoSum: false, autoSumAt: 0 });
  openCur();
  openCat('角色');
  const cardR1 = P().querySelector('[data-sjda-itemcard="r1"]');
  check('设定页人物卡：长期规划 / 规划进展 可展开查看（作者可见；不进入普通条目注入）', !!cardR1 && !!cardR1.querySelector('[data-sjda-itemexpand]'));
  click(cardR1.querySelector('[data-sjda-edititem]'));
  const taPlan = P().querySelector('[data-sjda-f="长期规划"]');
  const taProg = P().querySelector('[data-sjda-f="规划进展"]');
  check('人物编辑页：长期规划 / 规划进展 均为可空多行输入（无必填 *；排在关系字段之前）',
    !!taPlan && !!taProg && taPlan.tagName === 'TEXTAREA' && taProg.tagName === 'TEXTAREA'
    && !P().querySelector('.sjda-field[data-sjda-field="长期规划"] .sjda-freq')
    && !P().querySelector('.sjda-field[data-sjda-field="规划进展"] .sjda-freq'));
  setInput(taPlan, '攒钱赎回被典当的祖宅');
  setInput(taProg, '已在当铺问清赎期');
  click(P().querySelector('[data-sjda-saveitem]'));
  check('人物编辑页保存：长期规划 / 规划进展 写回 base',
    itemOf('角色', '沈砚').fields['长期规划'] === '攒钱赎回被典当的祖宅' && itemOf('角色', '沈砚').fields['规划进展'] === '已在当铺问清赎期',
    JSON.stringify(itemOf('角色', '沈砚') && itemOf('角色', '沈砚').fields));
  fire('G');
  const inj1 = (injections['sjda_base'] || {}).value || '';
  check('保存后注入：当前在场沈砚的规划与进展进入【人物长期规划 · 背景】（不在场顾青不注入）',
    /【人物长期规划 · 背景】/.test(inj1) && /沈砚｜长期规划：攒钱赎回被典当的祖宅｜已发生进展：已在当铺问清赎期/.test(inj1) && !/考取/.test(inj1));

  /* 注入页展示长期规划块 */
  click(P().querySelector('[data-sjda-tab="inj"]'));
  const planInjEl = P().querySelector('[data-sjda-injplan="1"]');
  check('注入页：显示「人物长期规划」块（仅在场；含沈砚与玩家规划）',
    !!planInjEl && /人物长期规划/.test(planInjEl.textContent) && /仅在场/.test(planInjEl.textContent)
    && /攒钱赎回被典当的祖宅/.test(planInjEl.textContent) && /查清母亲失踪的真相/.test(planInjEl.textContent)
    && /不是本轮任务/.test(planInjEl.textContent), planInjEl ? planInjEl.textContent.slice(0, 260) : 'no plan block');

  /* 玩家资料页 + 编辑模式 */
  click(P().querySelector('[data-sjda-tab="player"]'));
  const prof = P().querySelector('[data-sjda-player]');
  check('玩家资料页：新增「长期规划」卡（展示长期规划与规划进展）',
    !!prof && prof.getAttribute('data-sjda-pmode') === 'view' && !!prof.querySelector('[data-sjda-pfplan="1"]')
    && /查清母亲失踪的真相/.test(prof.querySelector('[data-sjda-pfplan="1"]').textContent)
    && /已找到一张旧车票/.test(prof.querySelector('[data-sjda-pfplan="1"]').textContent));
  click(P().querySelector('[data-sjda-pedit]'));
  const pfPlan = P().querySelector('[data-sjda-player] [data-sjda-pf="长期规划"]');
  const pfProg = P().querySelector('[data-sjda-player] [data-sjda-pf="规划进展"]');
  check('玩家编辑资料：出现长期规划 / 规划进展 输入框（多行）', !!pfPlan && !!pfProg && pfPlan.tagName === 'TEXTAREA' && pfProg.tagName === 'TEXTAREA');
  setInput(pfPlan, '成为出色的侦探');
  setInput(pfProg, '已接到第一桩委托');
  click(P().querySelector('[data-sjda-psave]'));
  const plNow = (catOf('角色').items || []).find((x) => x && x.player);
  check('玩家保存资料：长期规划 / 规划进展 写回 base（资料页同步显示）',
    !!plNow && plNow.fields['长期规划'] === '成为出色的侦探' && plNow.fields['规划进展'] === '已接到第一桩委托'
    && /成为出色的侦探/.test(P().querySelector('[data-sjda-pfplan="1"]').textContent),
    JSON.stringify(plNow && plNow.fields));

  /* 引擎页与旧入口彻底移除 */
  check('剧情引擎 UI 已移除：无「引擎」页签、无新建事件 / 快速关联器物 / 线索行入口',
    !P().querySelector('[data-sjda-tab="eng"]') && !P().querySelector('[data-sjda-drvnew]') && !P().querySelector('[data-sjda-cluequick]')
    && !P().querySelector('[data-sjda-drvedit]') && !P().querySelector('[data-sjda-clueadd]'));
  closeP();

  /* v6.7.1 回归：常驻大户不计入 长期规划 / 规划进展；空态文案不残留「剧情简报」 */
  meta.sjda_base = v2Seed([
    { name: '角色', items: [
      roleSpec('短常驻', { '性别': '女', '年龄': '20', '性格': '静', '种族': '人', '外貌': '短发', '长期规划': 'A'.repeat(100), '规划进展': 'B'.repeat(100) }, { id: 'r_short' }),
    ] },
  ]);
  delete meta.sjda_story;
  openCur();
  click(P().querySelector('[data-sjda-tab="inj"]'));
  check('v6.7.1 注入页：常驻大户不计入 长期规划 / 规划进展 字数',
    !/常驻大户：.*短常驻/.test(P().textContent || ''), (P().textContent || '').slice(0, 400));
  meta.sjda_base = v2Seed([]);
  click(P().querySelector('[data-sjda-tab="cur"]'));
  click(P().querySelector('[data-sjda-tab="inj"]'));
  const playInjEmpty = P().querySelector('[data-sjda-injplaymode="1"]');
  check('v6.7.1 注入页：空态文案不再残留「剧情简报」',
    !!playInjEmpty && !/剧情简报/.test(playInjEmpty.textContent || '') && /人物长期规划/.test(playInjEmpty.textContent || ''),
    playInjEmpty ? playInjEmpty.textContent : 'no playInjEmpty');
  closeP();

  /* 5ae. v6.8.0：副 API 摘要条（不破坏 4 张 .sjda-pfcard）/ 角色主体 / 行内插拍 / 恢复上次 / 持续保留 / 批量拆拍 / 预览注入 / 配置开关 */
  ctx.accountStorage.setItem('sjda_mgrcfg', JSON.stringify({ mode: 'sub', rounds: 4, tidyWithFloor: false, autoWriteWorld: true, autoWriteStory: true, retryOnBadFormat: true }));
  meta.sjda_base = v2Seed([
    { name: '角色', items: [
      roleSpec('林知夏', { '性别': '女', '年龄': '18', '性格': '静', '种族': '人', '外貌': '短发' }, { id: 'r1' }),
      roleSpec('沈砚', { '性别': '男', '年龄': '20', '性格': '冷', '种族': '人', '外貌': '黑衣' }, { id: 'r2' }),
    ] },
  ]);
  meta.sjda_ops = JSON.stringify({
    basis: null, patches: {}, dirPatches: {},
    mgrLast: { floor: 4, at: Date.now(), n: 3, worldN: 1, storyN: 2, skipN: 1, briefs: ['~ 角色「林知夏」', '@ 场景已更新'], skips: ['禁止整理'], err: '' },
  });
  meta.sjda_story = JSON.stringify({
    scene: { time: '夜', place: '茶馆', present: ['r1'], note: '', at: 1 },
    next: { text: '', beats: [], keep: false, at: 0 },
    nextLast: { text: '旧节拍', beats: [{ type: '动作', actor: '林知夏', text: '旧节拍' }], at: 1 },
    events: [], summaries: [],
  });
  openCur();
  click(P().querySelector('[data-sjda-tab="story"]'));
  const pfCards68 = P().querySelectorAll('[data-sjda-story] > .sjda-pfcard');
  const mgrBar68 = P().querySelector('[data-sjda-mgrbar="1"]');
  check('5ae 副 API 摘要条渲染且不破坏 4 张 .sjda-pfcard 顺序',
    !!mgrBar68 && /设定 1 · 场景\/事件 2（跳过 1）/.test(mgrBar68.textContent || '') && pfCards68.length === 4,
    JSON.stringify({ cards: pfCards68.length, bar: mgrBar68 && mgrBar68.textContent }));
  click(P().querySelector('[data-sjda-mgrdetail="1"]'));
  check('5ae 摘要条点「明细」展开生效与跳过详情',
    !!P().querySelector('[data-sjda-mgrdetailbox="1"]') && /禁止整理/.test(P().querySelector('[data-sjda-mgrdetailbox="1"]').textContent || ''));
  const actorSel68 = P().querySelector('[data-sjda-beat-actor="0"]');
  check('5ae 角色主体下拉优先列当前在场（林知夏 · 在场）',
    !!actorSel68 && /林知夏 · 在场/.test(actorSel68.textContent || ''));
  click(P().querySelector('[data-sjda-nextrestore="1"]'));
  check('5ae 「恢复上次」一键回填旧节拍（含 actor 林知夏）',
    P().querySelector('[data-sjda-beat-text="0"]').value === '旧节拍'
    && P().querySelector('[data-sjda-beat-actor="0"]').value === '林知夏');
  click(P().querySelector('[data-sjda-beatinsert="0"]'));
  check('5ae 行内「＋」插入新节拍（1 → 2 行）',
    P().querySelectorAll('[data-sjda-beat-row]').length === 2);
  click(P().querySelector('[data-sjda-nextprev="1"]'));
  check('5ae 「预览注入」折叠展示 nextStoryBlock 原文',
    !!P().querySelector('[data-sjda-nextprevbox="1"]') && /【林知夏 · 动作】旧节拍/.test(P().querySelector('[data-sjda-nextprevbox="1"]').textContent || ''));
  const keepCb68 = P().querySelector('[data-sjda-nextkeep="1"]');
  keepCb68.checked = true; keepCb68.dispatchEvent(new parentWin.Event('change', { bubbles: true }));
  check('5ae 勾选「保留直到手动清空」后卡片标签切为「持续保留」',
    /持续保留/.test(P().querySelector('[data-sjda-nextcard="1"]').textContent || ''));
  click(P().querySelector('[data-sjda-nextsplit="1"]'));
  const spTa = P().querySelector('[data-sjda-split-ta]');
  const spRep = P().querySelector('[data-sjda-split-rep]');
  spTa.value = '甲拍\n乙拍\n丙拍'; spRep.checked = true;
  click(P().querySelector('[data-sjda-nextsplitok="1"]'));
  check('5ae 批量拆拍替换草稿为 3 拍',
    P().querySelectorAll('[data-sjda-beat-row]').length === 3
    && P().querySelector('[data-sjda-beat-text="2"]').value === '丙拍');
  const taLive = P().querySelector('[data-sjda-beat-text="0"]');
  taLive.value = '实时预览修改';
  taLive.dispatchEvent(new parentWin.Event('input', { bubbles: true }));
  check('5ae 编辑草稿就地刷新预览与未保存徽标（不整页重绘、输入框节点未变）',
    P().querySelector('[data-sjda-beat-text="0"]') === taLive
    && /有未保存修改/.test((P().querySelector('[data-sjda-nbstatus="1"]') || {}).textContent || '')
    && /实时预览修改/.test((P().querySelector('[data-sjda-nextprevbox="1"]') || {}).textContent || ''));
  fire('chat_id_changed');
  check('5ae CHAT_CHANGED 清空 nextKeepDraft / nextPrev / mgrDetail（切聊天不串状态）',
    !P().querySelector('[data-sjda-nextprevbox="1"]')
    && !P().querySelector('[data-sjda-mgrdetailbox="1"]')
    && /一次性/.test((P().querySelector('[data-sjda-nextcard="1"]') || {}).textContent || ''));
  click(P().querySelector('[data-sjda-tab="cfg"]'));
  const tidyCb = P().querySelector('[data-sjda-mgrtidy="1"]');
  check('5ae 配置页新开关存在（默认 tidyWithFloor=false）',
    !!tidyCb && tidyCb.checked === false && !!P().querySelector('[data-sjda-mgrworld="1"]') && !!P().querySelector('[data-sjda-mgrstory="1"]') && !!P().querySelector('[data-sjda-mgrretry="1"]'));
  tidyCb.checked = true; tidyCb.dispatchEvent(new parentWin.Event('change', { bubbles: true }));
  check('5ae 配置页开关勾选后持久化到 sjda_mgrcfg',
    JSON.parse(ctx.accountStorage.getItem('sjda_mgrcfg') || '{}').tidyWithFloor === true);
  closeP();
}

/* ==================== v6.9.0 UI：开场白保护开关 + 提示 + 副 API 设定助手抽屉 ==================== */
{
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  openCur();
  click(P().querySelector('[data-sjda-tab="cfg"]'));
  const skip0Cb = P().querySelector('[data-sjda-mgrskip0="1"]');
  check('v6.9.0 配置页存在「跳过开场白（第 0 楼）」开关且默认勾选', !!skip0Cb && skip0Cb.checked === true);
  if (skip0Cb) {
    skip0Cb.checked = false;
    skip0Cb.dispatchEvent(new parentWin.Event('change', { bubbles: true }));
    check('v6.9.0 取消跳过开场白开关后持久化 skipOpeningFloor=false',
      JSON.parse(ctx.accountStorage.getItem('sjda_mgrcfg') || '{}').skipOpeningFloor === false);
    const skip0Cb2 = P().querySelector('[data-sjda-mgrskip0="1"]');
    if (skip0Cb2) {
      skip0Cb2.checked = true;
      skip0Cb2.dispatchEvent(new parentWin.Event('change', { bubbles: true }));
    }
  }

  /* 第 0 楼开场白等待提示 */
  const oldChat = ctx.chat.slice();
  const oldOps = ctx.chatMetadata.sjda_ops;
  ctx.chat.splice(0, ctx.chat.length, { is_user: false, mes: '这是开场白，还没开始第一轮对话。' });
  delete ctx.chatMetadata.sjda_ops;
  click(P().querySelector('[data-sjda-tab="story"]'));
  const barText = (P().querySelector('[data-sjda-mgrbar="1"]') || {}).textContent || '';
  check('v6.9.0 仅第 0 楼未开局时剧情页状态条提示等待开局', /等待开局/.test(barText), barText);
  click(P().querySelector('[data-sjda-tab="inj"]'));
  check('v6.9.0 仅第 0 楼未开局时注入页诊断卡提示等待开局', /等待开局/.test(P().textContent || ''));
  ctx.chat.splice(0, ctx.chat.length, ...oldChat);
  if (oldOps != null) ctx.chatMetadata.sjda_ops = oldOps;

  /* 顶栏「助手」入口与设定方向页「💬 聊需求共创」入口 */
  const hdrBtn = P().querySelector('.sjda-actions [data-sjda-assist="1"]');
  check('v6.9.0 标题栏存在「助手」按钮', !!hdrBtn);
  click(hdrBtn);
  check('v6.9.0 点击顶栏「助手」打开助手抽屉（含三档权限胶囊）',
    !!P().querySelector('.sjda-assistbox')
    && !!P().querySelector('[data-sjda-assistperm="read"]')
    && !!P().querySelector('[data-sjda-assistperm="create"]')
    && !!P().querySelector('[data-sjda-assistperm="edit"]'));
  click(P().querySelector('[data-sjda-assistperm="edit"]'));
  check('v6.9.0 点击权限胶囊切换为 edit 并高亮',
    P().querySelector('[data-sjda-assistperm="edit"]').classList.contains('is-on'));
  click(P().querySelector('[data-sjda-sheetclose="1"]'));

  click(P().querySelector('[data-sjda-tab="dirs"]'));
  const dirAssistBtn = P().querySelector('[data-sjda-assist="dir"]');
  check('v6.9.0 设定方向页存在「💬 聊需求共创」按钮', !!dirAssistBtn && /聊需求共创/.test(dirAssistBtn.textContent || ''));
  click(dirAssistBtn);
  check('v6.9.0 从设定方向页点击打开助手抽屉', !!P().querySelector('.sjda-assistbox'));

  /* 提案卡片渲染、勾选、应用与撤销交互 */
  ctx.ChatCompletionService = {
    async processRequest() {
      return {
        content: '为你生成海岛设定：\n<world_edit>\n+ 地理环境｜青螺岛｜位置:海面｜介绍:雾中孤岛｜触发:青螺岛\n</world_edit>',
      };
    },
  };
  await parentWin.__sjdaAssistSend('帮我加个青螺岛');
  await sleep(10);
  const card = P().querySelector('[data-sjda-assistcard]');
  const applyBtn = P().querySelector('[data-sjda-assistapply]');
  check('v6.9.0 助手回复后渲染待审核变更单卡片与确认应用按钮（含新增明细与 data-sig）',
    !!card && !!applyBtn
    && !!applyBtn.getAttribute('data-sig')
    && /变更明细预览/.test(card.textContent || '')
    && /青螺岛/.test(card.textContent || '')
    && /雾中孤岛/.test(card.textContent || ''));

  /* R2：模拟后台/手动改库后点击旧预览按钮 → 触发 stale 拦截不覆写 */
  const baseBeforeStale = meta.sjda_base;
  const bStale = JSON.parse(meta.sjda_base);
  bStale.cats.find((c) => c.name === '地理环境').items.push({ id: 'g_stale', title: '并发新增', fields: { '位置': '城外', '介绍': '手改' }, trigger: ['并发新增'] });
  meta.sjda_base = JSON.stringify(bStale);
  click(applyBtn);
  check('v6.9.0-R2 预览过期后点击应用被 data-sig/expectedRaw 拦截（未落盘青螺岛）',
    !/青螺岛/.test(meta.sjda_base) && !!P().querySelector('[data-sjda-assistapply]'));
  meta.sjda_base = baseBeforeStale;
  click(P().querySelector('[data-sjda-assistperm="create"]')); // 重绘刷新按钮 data-sig

  const freshApplyBtn = P().querySelector('[data-sjda-assistapply]');
  click(freshApplyBtn);
  const undoBtn = P().querySelector('[data-sjda-assistundo]');
  check('v6.9.0 点击确认应用后卡片显示撤销本次应用按钮', !!undoBtn);
  click(undoBtn);
  check('v6.9.0 点击撤销本次应用后回滚并恢复待审核状态',
    !!P().querySelector('[data-sjda-assistapply]') && !P().querySelector('[data-sjda-assistundo]'));
  closeP();
}

console.log('\n=== v7.0.0 长篇蓝图工作台与编剧共创 UI 回归 ===');
{
  ctx.chat.splice(0, ctx.chat.length,
    { is_user: true, mes: '我推开茶馆门，看见桌子上的残缺玉佩。' },
    { is_user: false, mes: '茶馆里灯火昏黄，沈砚正低头擦拭茶盏。' },
  );
  parentWin.__sjdaBpWrite({
    enabled: true,
    premise: { idea: '寻玉追凶', outline: '三幕探案', tone: '悬疑', secret: 'UI_SECRET_MASKED' },
    activeActId: 'act1',
    acts: [{
      id: 'act1', title: '第一幕 · 茶馆', goal: '查清线索', status: 'active',
      nodes: [{ id: 'n1', title: '玉佩暗纹', status: 'pending', trigger: ['玉佩'], onstage: '观察玉佩刻字', secret: 'UI_NODE_SECRET', pin: true }],
    }],
    foreshadows: [{ id: 'f1', title: '朱砂印', detail: '袖口痕迹', secret: 'UI_FS_SECRET', trigger: ['茶馆'], status: 'planted', pin: false }],
  });
  openCur();
  click(P().querySelector('[data-sjda-tab="story"]'));
  const storyCards = P().querySelectorAll('[data-sjda-story] > .sjda-pfcard');
  const bpBox = P().querySelector('[data-sjda-bpbox="1"]');
  check('v7.0.0 剧情页渲染 .sjda-bpbox 且保持 4 张 .sjda-pfcard 断言不被破坏',
    !!bpBox && storyCards.length === 4,
    'bpBox=' + !!bpBox + ' cards=' + storyCards.length);
  click(P().querySelector('[data-sjda-bptoggle="1"]'));
  check('v7.0.0 展开长篇蓝图后显示节点卡片且默认隐藏幕后真相',
    /玉佩暗纹/.test(P().textContent || '') && !/UI_NODE_SECRET/.test(P().textContent || ''));
  click(P().querySelector('[data-sjda-bpreveal="nd:n1"]'));
  check('v7.0.0 点击 👁 真相后展开幕后真相内容',
    /UI_NODE_SECRET/.test(P().textContent || ''));
  click(P().querySelector('[data-sjda-bpdrop="node:n1"]'));
  const stAfterDrop = JSON.parse(ctx.chatMetadata.sjda_story || '{}');
  check('v7.0.0 点击「直落节拍」零 API 将节点台前追加进下一步剧情',
    stAfterDrop.next && Array.isArray(stAfterDrop.next.beats) && stAfterDrop.next.beats.some((b) => b.text === '观察玉佩刻字'));
  click(P().querySelector('[data-sjda-tab="inj"]'));
  const injBp = P().querySelector('[data-sjda-injbp="1"]');
  check('v7.0.0 注入页渲染 data-sjda-injbp 且绝对不包含幕后真相',
    !!injBp && /玉佩暗纹/.test(injBp.textContent || '') && !/UI_NODE_SECRET/.test(injBp.textContent || '') && !/UI_SECRET_MASKED/.test(injBp.textContent || ''));
  click(P().querySelector('[data-sjda-tab="story"]'));
  click(P().querySelector('[data-sjda-bptab="premise"]'));
  const ideaTa = P().querySelector('[data-sjda-bppremise="idea"]');
  if (ideaTa) ideaTa.value = '少年误入雨夜茶馆发现旧案玉佩';
  click(P().querySelector('[data-sjda-bppremisedraft="1"]'));
  const inpPre = P().querySelector('[data-sjda-assistin="1"]');
  check('v7.0.0 总纲页填想法点「让编剧起草大纲」唤起编剧助手并预填想法',
    !!P().querySelector('[data-sjda-assistmode="story"].is-on') && !!inpPre && /雨夜茶馆发现旧案玉佩/.test(inpPre.value || ''));

  /* 切换模式胶囊后抽屉标题同步变化 */
  click(P().querySelector('[data-sjda-assistmode="world"]'));
  check('v7.0.0 切换模式胶囊为设定共创后抽屉标题同步更新',
    ((P().querySelector('.sjda-sheettitle') || {}).textContent || '') === '副 API 设定助手');
  click(P().querySelector('[data-sjda-assistmode="story"]'));
  check('v7.0.0 切换模式胶囊回编剧共创后抽屉标题同步更新',
    ((P().querySelector('.sjda-sheettitle') || {}).textContent || '') === '副 API 编剧共创助手');

  /* 编剧模式审单卡片展示蓝图变更明细预览 + 勾选应用 + 一键撤销 */
  parentWin.__sjdaAssistSetPerm('edit');
  ctx.ChatCompletionService = {
    async processRequest() {
      return {
        content: [
          '草案如下：',
          '<blueprint_edit>',
          '+ 节点｜第一幕 · 茶馆｜密道暗格｜触发:暗格｜台前:柜台后有松动木板｜真相:通向旧衙门',
          '</blueprint_edit>',
        ].join('\n'),
      };
    },
  };
  await parentWin.__sjdaAssistSend('加一个密道节点');
  const bpCards = P().querySelectorAll('[data-sjda-assistcard]');
  const bpCard = bpCards[bpCards.length - 1];
  check('v7.0.0 编剧审单卡片展示蓝图字段明细预览（含触发/台前/幕后真相标记）',
    !!bpCard && /变更明细预览/.test(bpCard.textContent || '') && /柜台后有松动木板/.test(bpCard.textContent || '') && /幕后真相/.test(bpCard.textContent || ''));
  click(bpCard && bpCard.querySelector('[data-sjda-assistapply]'));
  const bpCards2 = P().querySelectorAll('[data-sjda-assistcard]');
  const bpCard2 = bpCards2[bpCards2.length - 1];
  check('v7.0.0 点击确认应用后密道暗格节点写入蓝图并出现撤销按钮',
    parentWin.__sjdaBpRead().acts[0].nodes.some((n) => n.title === '密道暗格') && !!(bpCard2 && bpCard2.querySelector('[data-sjda-assistundo]')));
  click(bpCard2 && bpCard2.querySelector('[data-sjda-assistundo]'));
  check('v7.0.0 点击撤销本次应用后移除密道暗格节点',
    !parentWin.__sjdaBpRead().acts[0].nodes.some((n) => n.title === '密道暗格'));
  click(P().querySelector('[data-sjda-sheetclose="1"]'));

  /* 点击「收束本卷」弹窗归档 */
  click(P().querySelector('[data-sjda-bparchive="1"]'));
  const sumTa = P().querySelector('#sjda-bpv-sum');
  if (sumTa) sumTa.value = '第一卷完成茶馆探查。';
  click(P().querySelector('#sjda-bpv-save'));
  check('v7.0.0 点击「收束本卷」填写摘要确认后归档成功',
    parentWin.__sjdaBpRead().volumes.some((v) => v.summary === '第一卷完成茶馆探查。'));
  closeP();
}

console.log('\n----------------------------------------');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
