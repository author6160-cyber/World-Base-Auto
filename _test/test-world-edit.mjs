/* ============================================================
 * 世界基底（自动） · 主 API 写入（<world_edit>）回归测试
 * ------------------------------------------------------------
 * 覆盖：解析（六种符号 + 别名 + 全角）、应用（增删改/关系/分类/提问）、
 *       幂等（同消息不重复）、回滚（swipe 换内容）、上限、锁定、跳过原因进提问箱。
 * 跑法： node _test/test-world-edit.mjs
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
  } catch (e) { /* 推不出来就跳过 */ }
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
const check = (n, c, e) => c ? (pass++, console.log('  PASS  ' + n))
                             : (fail++, console.log('  FAIL  ' + n + (e ? ' >> ' + e : '')));

const parentWin = new JSDOM('<!doctype html><html><body></body></html>').window;
const iframeWin = new JSDOM('<!doctype html><html><body></body></html>').window;
Object.defineProperty(iframeWin, 'parent', { value: parentWin, configurable: true });

const meta = {};
const listeners = {};
const injections = {};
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
  saveMetadata() {},
};

const toastLog = [];
parentWin.toastr = {
  info(m) { toastLog.push(['info', m]); },
  success(m) { toastLog.push(['success', m]); },
  warning(m) { toastLog.push(['warning', m]); },
  error(m) { toastLog.push(['error', m]); },
};
parentWin.confirm = () => true;
parentWin.prompt = () => '';

const sandbox = {
  SillyTavern: { getContext: () => ctx },
  console,
  window: iframeWin,
  document: iframeWin.document,
  navigator: iframeWin.navigator,
  appendInexistentScriptButtons: () => {},
  eventOnButton: () => {},
};
sandbox.globalThis = sandbox;
sandbox.addEventListener = () => {};

const fn = new Function('globalThis', 'window', 'document', 'navigator', 'SillyTavern', 'console',
  'appendInexistentScriptButtons', 'eventOnButton', SRC);
fn(sandbox, iframeWin, iframeWin.document, iframeWin.navigator, sandbox.SillyTavern, console,
  sandbox.appendInexistentScriptButtons, sandbox.eventOnButton);

const fire = (ev) => (listeners[ev] || []).forEach((cb) => { try { cb(); } catch (e) { console.log('  (事件回抛: ' + e.message + ')'); } });
const base = () => { try { return JSON.parse(meta.sjda_base || '{"v":1,"cats":[]}'); } catch (e) { return { v: 1, cats: [] }; } };
const cat = (n) => (base().cats || []).find((c) => c.name === n) || null;
const item = (c, t) => { const x = cat(c); return x ? (x.items || []).find((i) => i.title === t) || null : null; };
const fbItems = () => { try { return JSON.parse(meta.sjda_feedback || '{"items":[]}').items || []; } catch (e) { return []; } };

/* 模拟一次 AI 回复落地：push 消息 → 触发 MESSAGE_RECEIVED。 */
function aiSay(text, swipe) {
  ctx.chat.push({ is_user: false, mes: text, swipe_id: swipe == null ? 0 : swipe });
  fire('message_received');
  fire('G');
}
/* 新增额度：有「设定方向」在跟踪 = 3 条/轮；没有 = 1 条/轮（2026-12-04 改语义）。
 * 不设它也能加 1 条，所以"挡下"类断言要把额度算进去。 */
function allowGrow(on) {
  if (on === false) { delete meta.sjda_setgoals; return; }
  meta.sjda_setgoals = JSON.stringify({ v: 4, list: [
    { id: 'd1', text: '搭出码头上的人物关系', cat: '', need: 0, on: true, done: false },
  ] });
}
function resetChat() {
  ctx.chat = [{ is_user: true, mes: '开始' }];
  delete meta.sjda_ops;
  delete meta.sjda_feedback;
}

console.log('\n=== 1. 基本六种操作 ===');
{
  resetChat();
  allowGrow();
  meta.sjda_base = JSON.stringify({ v: 1, cats: [
    { id: 'c1', name: '地理环境', items: [{ id: 'i1', title: '旧港', body: '早就不用了。' }] },
    { id: 'c2', name: '人物', items: [
      { id: 'i2', title: '老陈', body: '看夜的。' },
      { id: 'i3', title: '白鹭', body: '阁主。' },
    ] },
  ] });

  aiSay('正文正文。\n<world_edit>\n'
    + '+ 地理环境｜城南码头｜旧货运码头，夜里只有卸货的工人。｜触发:码头,卸货\n'
    + '~ 地理环境｜旧港｜正文:已经填平，盖了仓库。\n'
    + '- 人物｜白鹭\n'
    + '= 老陈｜城南码头｜甲称:看夜人\n'
    + '# + 势力组织\n'
    + '? 老陈｜他到底知不知道船被扣了？\n'
    + '</world_edit>');

  check('★★ + 新增条目（带触发词）',
    !!item('地理环境', '城南码头') && Array.isArray(item('地理环境', '城南码头').trigger)
    && item('地理环境', '城南码头').trigger.length === 2,
    JSON.stringify(item('地理环境', '城南码头')));
  check('★★ ~ 只改正文，其它字段原样（没被清空）',
    item('地理环境', '旧港').body === '已经填平，盖了仓库。' && !!item('地理环境', '旧港').title,
    JSON.stringify(item('地理环境', '旧港')));
  check('★★ - 删除条目', !item('人物', '白鹭'));
  check('★★ 删除进回收站（可恢复）', (() => {
    try { const o = JSON.parse(meta.sjda_trash || '{}'); const t = (o && o.list) || []; return t.some((x) => x.kind === 'item' && x.item && x.item.title === '白鹭'); } catch (e) { return false; }
  })());
  check('★★ = 建立关系（落在「人物关系」分类，带 rel）', (() => {
    const c = cat('人物关系'); const r = c && (c.items || []).find((x) => x.rel);
    return !!r && r.rel.ab === '看夜人' && r.title.indexOf('老陈') >= 0;
  })(), JSON.stringify(cat('人物关系')));
  check('★★ # + 新建分类', !!cat('势力组织'));
  check('★★ ? 进提问箱（不写进设定）', fbItems().some((x) => /船被扣/.test(x.problem)), JSON.stringify(fbItems()));
  check('★ 写入后重算注入（injections 已更新）', !!injections['sjda_base'] && /城南码头/.test(injections['sjda_base'].value));
}

console.log('\n=== 2. 幂等：同一条消息只应用一次 ===');
{
  const before = JSON.stringify(base());
  aiSay('又一轮。\n<world_edit>\n+ 地理环境｜城南码头｜重复的一条\n</world_edit>');
  const after1 = JSON.stringify(base());
  fire('message_received');            // 再触发一次（模拟重渲染 / 切聊天回来）
  const after2 = JSON.stringify(base());
  check('★★ 重复触发不重复应用（同 mesId + 同内容）', after1 === after2, '第二次触发了改动');
  check('★ 同名条目不会被 + 重复插入', (cat('地理环境').items || []).filter((x) => x.title === '城南码头').length === 1);
}

console.log('\n=== 3. swipe / 重新生成：先回滚旧记录，再应用新的 ===');
{
  resetChat();
  allowGrow();
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [] }] });
  aiSay('第一版。\n<world_edit>\n+ 人物｜甲｜第一版的人物。\n</world_edit>');
  check('★ 第一版生效', !!item('人物', '甲'), JSON.stringify(base()));

  /* 同一条消息被重写（swipe）：内容换成"乙"。旧记录必须先被撤掉。 */
  ctx.chat[1] = { is_user: false, mes: '第二版。\n<world_edit>\n+ 人物｜乙｜第二版的人物。\n</world_edit>', swipe_id: 1 };
  fire('message_swiped');
  check('★★ 旧版本的新增被回滚（甲不在了）', !item('人物', '甲'), JSON.stringify(base()));
  check('★★ 新版本被应用（乙在了）', !!item('人物', '乙'), JSON.stringify(base()));
  check('★ 回滚后 base 没有残留空分类之外的垃圾', (cat('人物').items || []).length === 1,
    JSON.stringify(cat('人物').items));
}

console.log('\n=== 4. 上限：每轮 ≤6 行 / 新增 ≤3 条 ===');
{
  resetChat();
  allowGrow();
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [] }] });
  const lines = [];
  for (let i = 1; i <= 6; i++) lines.push('+ 人物｜人' + i + '｜正文' + i);
  aiSay('超限。\n<world_edit>\n' + lines.join('\n') + '\n</world_edit>');
  check('★★ 新增最多 3 条（其余跳过）', (cat('人物').items || []).length === 3,
    String((cat('人物').items || []).length));
  check('★★ 被跳过的写进提问箱（不是静默丢弃）',
    fbItems().some((x) => /上限/.test(x.problem)), JSON.stringify(fbItems().map((x) => x.problem).slice(0, 3)));
}

console.log('\n=== 5. 锁定：AI 不可改、不可删 ===');
{
  resetChat();
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [
    { id: 'i1', title: '老陈', body: '看夜的。', lock: true },
  ] }] });
  aiSay('改锁定。\n<world_edit>\n~ 人物｜老陈｜正文:改成别的。\n- 人物｜老陈\n</world_edit>');
  check('★★ 锁定条目正文不变', item('人物', '老陈').body === '看夜的。', JSON.stringify(item('人物', '老陈')));
  check('★★ 锁定条目没被删', !!item('人物', '老陈'));
  check('★ 两条都进了提问箱（原因可见）',
    fbItems().filter((x) => /锁定/.test(x.problem)).length === 2,
    JSON.stringify(fbItems().map((x) => x.problem)));
}

console.log('\n=== 6. 容错：分类不存在 / 找不到条目 / 别名标签 / 全角符号 ===');
{
  resetChat();
  allowGrow();
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [{ id: 'i1', title: '老陈', body: '看夜的。' }] }] });

  aiSay('分类不存在。\n<world_edit>\n+ 不存在的分类｜某某｜正文\n</world_edit>');
  /* 2026-12-04 改：分类不存在**自动建**。之前直接挡下，真机上整条设定就丢了。 */
  check('★★ 分类不存在 → 自动建分类，条目照样落盘',
    !!cat('不存在的分类') && !!item('不存在的分类', '某某'),
    JSON.stringify((JSON.parse(meta.sjda_base).cats || []).map((c) => c.name)));

  resetChat();
  allowGrow();
  meta.sjda_feedback = JSON.stringify({ v: 1, at: 0, runs: 0, items: [] });
  aiSay('别名标签。\n＜设定编辑＞\n＋ 人物｜阿七｜跑腿的。\n＜／设定编辑＞');
  check('★★ 别名标签（<设定编辑>）也能读', !!item('人物', '阿七'), JSON.stringify(cat('人物')));
  check('★★ 全角符号＋能识别', !!item('人物', '阿七'));
}

console.log('\n=== 7. 没有区块 / 用户消息：什么都不做 ===');
{
  resetChat();
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [] }] });
  const before = JSON.stringify(base());
  aiSay('普通回复，没有区块。');
  check('★★ 没有 <world_edit> → 一个字都不改', JSON.stringify(base()) === before);
  ctx.chat.push({ is_user: true, mes: '用户说话\n<world_edit>\n+ 人物｜假的｜不该生效\n</world_edit>' });
  fire('message_received');
  check('★★ 最后一条是用户消息 → 不消费', !item('人物', '假的'));
}

console.log('\n=== 8. 修改字段：标题 / 触发 / 停用 ===');
{
  resetChat();
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [
    { id: 'i1', title: '老陈', body: '看夜的。' },
  ] }] });
  aiSay('改字段。\n<world_edit>\n~ 人物｜老陈｜标题:老陈头｜触发:老陈,陈叔｜停用:是\n</world_edit>');
  const it = item('人物', '老陈头');
  check('★★ 标题能改（关系仍认 id，不受影响）', !!it, JSON.stringify(cat('人物').items));
  check('★★ 触发词能改', !!it && it.trigger.join(',') === '老陈,陈叔', JSON.stringify(it && it.trigger));
  check('★★ 停用能改（on=false）', !!it && it.on === false, JSON.stringify(it && it.on));
}

console.log('\n=== 9. 「长设定」闸门：没有 grow 时额度 1 条（不是 0） ===');
{
  resetChat();
  allowGrow(false);
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [
    { id: 'i1', title: '老陈', body: '看夜的。' },
  ] }] });
  aiSay('无方向。\n<world_edit>\n+ 人物｜甲｜第一条。\n+ 人物｜乙｜第二条（超额）。\n~ 人物｜老陈｜正文:改过的。\n</world_edit>');
  /* ⚠️ 2026-12-04：这里原来断言"没有方向就一条都不能加"。
   * 真机结果相反 —— 模型看到"不能加"就连 ~ 都不写了。所以闸门改成软额度：默认 1 条。 */
  check('★★★ 没有 grow 也能记 1 条（额度 0 会让模型整块放弃）', !!item('人物', '甲'),
    JSON.stringify(cat('人物').items));
  check('★★ 超额度的那条被挡下（不是静默吞掉）', !item('人物', '乙'));
  check('★★ 同批的 ~ 仍然生效', item('人物', '老陈').body === '改过的。',
    JSON.stringify(item('人物', '老陈')));
  check('★★ 挡下的原因写进提问箱（说清是额度，不是格式）',
    fbItems().some((x) => /新增上限/.test(x.problem)),
    JSON.stringify(fbItems().map((x) => x.problem)));

  /* 开了 grow 之后额度放宽到 3 条 */
  allowGrow();
  aiSay('有方向。\n<world_edit>\n+ 人物｜丙｜一。\n+ 人物｜丁｜二。\n+ 人物｜戊｜三。\n</world_edit>');
  check('★★ 有设定方向在跟踪 → 额度放宽到 3 条',
    !!item('人物', '丙') && !!item('人物', '丁') && !!item('人物', '戊'));

  /* 勾了「已达成」的目标不算跟踪：它已经建完了，不该继续放宽额度。 */
  meta.sjda_setgoals = JSON.stringify({ v: 4, list: [
    { id: 'g1', text: '搭出城南医院的人员架构', cat: '', need: 0, on: true, done: true },
  ] });
  aiSay('达成之后。\n<world_edit>\n+ 人物｜己｜一。\n+ 人物｜庚｜二。\n</world_edit>');
  check('★★ 「已达成」的目标不再放宽额度（回到 1 条）',
    !!item('人物', '己') && !item('人物', '庚'), JSON.stringify(JSON.parse(meta.sjda_setgoals).list));
  check('★★ 「已达成」的目标也不再注入（建完就该退场）',
    injections['sjda_goal'] === undefined || injections['sjda_goal'].value === '',
    JSON.stringify(injections['sjda_goal'] && injections['sjda_goal'].value));
}

console.log('\n=== 10. 记录规则注入（2026-12-03：从世界书搬到 IN_CHAT 最后一块）===');
{
  resetChat();
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [{ id: 'i1', title: '老陈', body: '看夜的。' }] }] });
  allowGrow(false);
  fire('G');
  let inj = injections['sjda_base'].value;
  check('★★ 有设定 → 注入 <world_edit_rule>（贴在设定之后、离生成最近）',
    inj.indexOf('<world_edit_rule>') >= 0 && inj.indexOf('<world_edit_rule>') > inj.indexOf('</world_auto>'),
    inj.slice(-200));
  check('★★ 触发三问还在注入里（指令口吻：新名字 / 处境变了 / 对不上）',
    /新名字/.test(inj) && /处境变了/.test(inj) && /对不上/.test(inj));
  check('★★ 注入里带「可用分类」清单（不让它瞎编分类名无门）',
    /可用分类/.test(inj) && /人物/.test(inj) && /脚本会自动建/.test(inj), inj.slice(0, 700));
  /* v2.1.0 信封拆分：符号表 / 触发词用法 / 条例迁入世界书常驻「写入协议」条目，
   * 注入里只留动态行 —— 断言方向反过来：注入**不再**含符号表（省 ~400 字/轮），
   * 世界书条目**必须**含（格式教一次就够的前提是它每轮都在）。 */
  check('★ 注入里不再重复完整符号表（v2.1.0 迁世界书）',
    !/\+ 分类｜标题｜正文/.test(inj), inj.slice(-300));
  const { BUILTIN_RULES } = await import('../ext/rules.js');
  const skeletonJson = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'books', 'skeleton.json'), 'utf8'));
  const fmtEntry = BUILTIN_RULES
    .map((r) => ({ ...(skeletonJson.entries[String(r.uid)] || {}), ...r }))
    .find((x) => /写入协议/.test(String(x && x.comment || '')));
  check('★★ 内置规则有「写入协议」常驻条目（@D1 · 常驻 · ignoreBudget）',
    !!fmtEntry && fmtEntry.constant === true && fmtEntry.position === 4 && fmtEntry.depth === 1
    && fmtEntry.ignoreBudget === true && fmtEntry.extensions && fmtEntry.extensions.ignore_budget === true);
  const fmtBody = String((fmtEntry && fmtEntry.content) || '');
  check('★ 符号表进了世界书条目', /\+ 分类｜标题｜正文/.test(fmtBody) && /~ 分类｜标题｜正文:新正文/.test(fmtBody));
  check('★★★ 「触发:」字段与用法在世界书条目里（否则新增全是常驻，体量必爆）',
    /触发:名字/.test(fmtBody) && /能填就填/.test(fmtBody) && /只在相关时注入/.test(fmtBody));
  check('★★ 「已有就用 ~ 补」教在世界书条目里',
    /已经有这一条了，就用 ~ 补它/.test(fmtBody));
  check('★★ 世界书示例是中性描述（不写具体人名 —— 示例会被照抄）',
    !/刀疤刘|老陈|白鹭|林知夏|沈砚/.test(fmtBody), fmtBody.slice(0, 200));
  check('★★★ 规则里不再有「不允许新增 / 额度 0」这类劝退表述',
    !/不允许新增/.test(inj) && !/新增额度 0/.test(inj) && !/不要因为不能加/.test(inj),
    inj.slice(-360));
  check('★★ 无 grow 时明说额度是 1 条（不是 0）',
    /本轮最多 1 条新增/.test(inj) && /放宽到 3 条/.test(inj));

  allowGrow();
  fire('G');
  inj = injections['sjda_base'].value;
  check('★★ 有 grow → 额度写 3 条',
    /本轮最多 3 条新增/.test(inj) && !/放宽到 3 条/.test(inj));

  meta.sjda_base = JSON.stringify({ v: 1, cats: [] });
  fire('G');
  /* v3.1.1：设定方向在跟踪时，即便当前没有可注入的设定正文，也必须注入 <world_edit_rule>，
   * 否则 AI 拿不到「本轮必须按 <setting_goal> 写 +/~」的指令。 */
  check('★★ 有设定方向 + 空设定 → 仍注入 <world_edit_rule>（不让 AI 拿不到写入规则）',
    /<world_edit_rule>/.test(injections['sjda_base'].value)
    && /必须按它更新设定/.test(injections['sjda_base'].value)
    && /即使正文没有出现新名字 \/ 没有变化，也必须在正文最末写 <world_edit>/.test(injections['sjda_base'].value),
    injections['sjda_base'].value.slice(0, 300));
  allowGrow(false);
  fire('G');
  check('★★ 没有设定方向 + 空设定 → 不注入记录规则（保住「没写就一个字符都不多」）',
    injections['sjda_base'].value === '', JSON.stringify(injections['sjda_base'].value));

  /* 诊断：作弊页能说清「读没读到」 */
  resetChat();
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [] }] });
  aiSay('普通回复，没有区块。');
  const o1 = JSON.parse(meta.sjda_ops || '{}');
  check('★ 没写区块时 ops.last 不指向当前楼层（诊断据此报"没读到"）',
    !o1.last || Number(o1.last.mesId) !== ctx.chat.length - 1, JSON.stringify(o1.last && o1.last.mesId));
  allowGrow();
  aiSay('写了。\n<world_edit>\n+ 人物｜丙｜测试。\n</world_edit>');
  const o2 = JSON.parse(meta.sjda_ops || '{}');
  check('★★ 写了区块时记下「读到几行 / 生效几条」（作弊页诊断用）',
    o2.last && Number(o2.last.raw) === 1 && Number(o2.last.n) === 1,
    JSON.stringify(o2.last));
}

console.log('\n=== 11. 解析容错：分类带括号 / 竖线变体（2026-12-04）===');
{
  resetChat();
  allowGrow();
  meta.sjda_base = JSON.stringify({ v: 1, cats: [
    { id: 'c1', name: '人物', items: [] },
    { id: 'c2', name: '地点', items: [] },
  ] });
  aiSay('三种写法。\n<world_edit>\n'
    + '+ [人物] 林知夏｜17 岁，高二（3）班。\n'
    + '+ 【地点】城南医院丨旧楼改的，三层。\n'
    + '+ [人物]｜周语桐｜16 岁，班上一员。\n'
    + '</world_edit>');
  check('★★★ `+ [人物] 标题｜正文` 能建（分类去括号、标题归位）',
    !!item('人物', '林知夏') && /高二/.test(item('人物', '林知夏').body),
    JSON.stringify(item('人物', '林知夏')));
  check('★★ `+ 【地点】标题丨正文` 也认（书名号 + 竖笔画分隔）',
    !!item('地点', '城南医院'), JSON.stringify(cat('地点').items));
  check('★★ `+ [人物]｜标题｜正文` 也认（括号与标题之间带分隔符）',
    !!item('人物', '周语桐'), JSON.stringify(cat('人物').items));
  check('★★ 没有建出空标题或怪分类', cat('人物').items.length === 2,
    JSON.stringify(cat('人物').items.map((x) => x.title)));
  check('★★ 也没把「[人物] 林知夏」当成分类名', !cat('[人物] 林知夏'));

  /* ~ 与 - 同样吃这套归一：模型改正/删除时也会照抄括号写法 */
  aiSay('改与删。\n<world_edit>\n~ [人物] 林知夏｜正文:高二（3）班，班长。\n- 【地点】城南医院\n</world_edit>');
  check('★★ `~ [人物] 标题｜正文:…` 能改', /班长/.test(item('人物', '林知夏').body),
    JSON.stringify(item('人物', '林知夏')));
  check('★★ `- 【地点】标题` 能删', !item('地点', '城南医院'));
}

console.log('\n=== 12. 无竖线回退 + 关系抽取（2026-12-04）===');
{
  const allRels = () => {
    const b = JSON.parse(meta.sjda_base);
    const out = [];
    for (const c of (b.cats || [])) for (const it of (c.items || [])) if (it && it.rel) out.push(it);
    return out;
  };
  resetChat();
  allowGrow();
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [] }] });
  aiSay('三条人物，没写分隔符，关系写在正文里。\n<world_edit>\n'
    + '+ [人物] 林知夏 17 岁，高二（3）班学习委员。性格自律严谨。\n'
    + '+ [人物] 周语桐 17 岁，同班。性格活泼。关系：林知夏（同班好友）。\n'
    + '+ [人物] 沈清澜 17 岁，高二（1）班。关系：林知夏（学生会搭档）、周语桐（同班）。\n'
    + '</world_edit>');

  check('★★★ 无竖线也能切出短标题（不是整段塞进标题）',
    !!item('人物', '林知夏') && String(item('人物', '林知夏').title).length <= 6
    && !!item('人物', '周语桐') && !!item('人物', '沈清澜'),
    JSON.stringify(cat('人物').items.map((x) => x.title)));
  check('★★ 正文进了 body，不在 title 里',
    /学习委员/.test(String(item('人物', '林知夏').body))
    && !/学习委员/.test(String(item('人物', '林知夏').title)),
    JSON.stringify(item('人物', '林知夏')));
  check('★★★ 「关系：…」从正文里抽走（不再留在设定正文）',
    !/关系\s*[:：]/.test(String(item('人物', '周语桐').body)),
    JSON.stringify(item('人物', '周语桐').body));
  check('★★★ 关系真的建成了关系条目（不再只是一句文本）',
    allRels().length === 3, JSON.stringify(allRels().map((x) => x.rel)));
  check('★★ 关系称谓解析正确（同班好友 / 学生会搭档 / 同班）',
    allRels().some((x) => x.rel.ab === '同班好友')
    && allRels().some((x) => x.rel.ab === '学生会搭档')
    && allRels().some((x) => x.rel.ab === '同班'),
    JSON.stringify(allRels().map((x) => x.rel.ab)));

  /* 已经建错的（标题=整段、正文空）在重扫时就地修正，而不是再建一条 */
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [
    { id: 'x1', title: '林知夏 17 岁，清华附中高二（3）班学习委员性格自律', body: '' },
  ] }] });
  aiSay('修正事故。\n<world_edit>\n+ 人物｜林知夏｜17 岁，高二。\n</world_edit>');
  check('★★★ 长标题空正文的错条目被**就地修正**（不新建重复）',
    cat('人物').items.length === 1
    && !!item('人物', '林知夏')
    && /高二/.test(String(item('人物', '林知夏').body)),
    JSON.stringify(cat('人物').items));
}

console.log('\n=== 13. 分类自动建 + 修改行容错（2026-12-04）===');
{
  resetChat();
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [
    { id: 'i1', title: '楚林', body: '（任务系统的持有者，待补充）' },
    { id: 'i2', title: '老陈', body: '看夜的，左腿有旧伤。' },
  ] }] });

  aiSay('建规则。\n<world_edit>\n'
    + '+ 规则｜楚林专属极致女性吸引力｜只有楚林一人拥有，其他男性没有。\n</world_edit>');
  check('★★★ 分类不存在 → 自动建分类（不再丢条目）', !!cat('规则'),
    JSON.stringify((JSON.parse(meta.sjda_base).cats || []).map((c) => c.name)));
  check('★★ 条目落在新分类里', !!item('规则', '楚林专属极致女性吸引力'));

  aiSay('重写楚林。\n<world_edit>\n'
    + '~ 人物｜楚林｜性别: 男；年龄: 26；性格: 自我、温和；外貌: 黑色短发，身材高瘦。\n</world_edit>');
  check('★★★ `~ …｜性别: 男；年龄: 26；…` 不再报错，按正文重写',
    /性别：男/.test(String(item('人物', '楚林').body))
    && /年龄：26/.test(String(item('人物', '楚林').body)),
    JSON.stringify(item('人物', '楚林').body));
  check('★★ 原来的占位正文被替换（不是无限追加）',
    !/待补充/.test(String(item('人物', '楚林').body)), JSON.stringify(item('人物', '楚林').body));

  aiSay('补一句。\n<world_edit>\n~ 人物｜老陈｜性格: 沉默寡言\n</world_edit>');
  check('★★ 单个不认识的字段 → 追加，不冲掉原正文',
    /看夜的/.test(String(item('人物', '老陈').body))
    && /沉默寡言/.test(String(item('人物', '老陈').body)),
    JSON.stringify(item('人物', '老陈').body));
}

console.log('\n=== 14. 删楼 / 重新生成 / 编辑：设定跟着楼层回退（v1.9.0） ===');
{
  /* 这三条是用户实测报的缺陷：删掉几轮之后设定停在删除前的状态。
   * 旧实现只留"最后一条快照"，且没监听删除事件 —— 这里逐条钉住。 */
  resetChat();
  allowGrow();
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [] }] });

  aiSay('第一轮。\n<world_edit>\n+ 人物｜甲｜第一轮的人。\n</world_edit>');
  aiSay('第二轮。\n<world_edit>\n+ 人物｜乙｜第二轮的人。\n</world_edit>');
  check('★★ 两轮都记下了（前置条件）', !!item('人物', '甲') && !!item('人物', '乙'));

  ctx.chat.pop();
  fire('message_deleted');
  check('★★★ 删掉最后一楼 → 那一楼新增的条目自动撤掉',
    !item('人物', '乙') && !!item('人物', '甲'),
    JSON.stringify((cat('人物') || { items: [] }).items.map((x) => x.title)));

  ctx.chat.pop();
  fire('message_deleted');
  check('★★★ 连删两楼 → 回到基线，甲也没了',
    !item('人物', '甲'),
    JSON.stringify((cat('人物') || { items: [] }).items.map((x) => x.title)));

  /* 重新生成，但新版本**没写区块**：旧版的改动必须被撤掉。 */
  resetChat();
  allowGrow();
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [] }] });
  aiSay('带区块的那一版。\n<world_edit>\n+ 人物｜丙｜第三个人。\n</world_edit>');
  check('★★ 丙先建出来了（前置条件）', !!item('人物', '丙'));
  ctx.chat[ctx.chat.length - 1] = { is_user: false, mes: '重新生成，这次没写区块。', swipe_id: 1 };
  fire('message_swiped');
  check('★★★ 重新生成后没写区块 → 旧改动撤掉（不是留着）',
    !item('人物', '丙'),
    JSON.stringify((cat('人物') || { items: [] }).items.map((x) => x.title)));

  /* 编辑消息：内容换成另一条记录 → 旧的撤销、新的生效。 */
  resetChat();
  allowGrow();
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [] }] });
  aiSay('原始版本。\n<world_edit>\n+ 人物｜丁｜原来的人。\n</world_edit>');
  ctx.chat[ctx.chat.length - 1].mes = '改过的版本。\n<world_edit>\n+ 人物｜戊｜改后的人。\n</world_edit>';
  fire('message_edited');
  check('★★★ 编辑消息 → 旧记录的条目撤掉、新记录的条目生效',
    !item('人物', '丁') && !!item('人物', '戊'),
    JSON.stringify((cat('人物') || { items: [] }).items.map((x) => x.title)));

  /* 幂等：同一条消息重复触发不重复应用。 */
  fire('message_received');
  const n1 = (cat('人物') || { items: [] }).items.length;
  fire('message_received');
  const n2 = (cat('人物') || { items: [] }).items.length;
  check('★★ 同一条消息重复触发不重复加条目（幂等）', n1 === n2 && n1 === 1, n1 + ' → ' + n2);
}

console.log('\n=== 16. 内置隐藏 stripWorldEdit：紧贴上一个区块也能藏住 ===');
{
  /* 真机现象：记忆表格插件的 </tableEdit> 与 <world_edit> 写在同一行，
   * 旧正则要求 <world_edit> 在行首 → 匹配失败 → 整块露在聊天里。
   * 这里直接调用原生扩展 index.js 的 stripWorldEdit 实测。 */
  const prevNoBoot = globalThis.__SJDA_EXT_NO_AUTOBOOT;
  globalThis.__SJDA_EXT_NO_AUTOBOOT = true;
  const { stripWorldEdit } = await import('../index.js');
  if (prevNoBoot === undefined) delete globalThis.__SJDA_EXT_NO_AUTOBOOT;
  else globalThis.__SJDA_EXT_NO_AUTOBOOT = prevNoBoot;

  const src = '正文在上一行。\n-->\n</tableEdit><world_edit>\n~ 人物｜德拉科｜正文:马尔福家族独子。\n</world_edit>\n后面还有正文。';
  const out = stripWorldEdit(src);
  check('★★★ 紧贴 </tableEdit> 的 <world_edit> 也能被隐藏',
    !/<world_edit>/.test(out) && !/马尔福家族独子/.test(out), JSON.stringify(out));
  check('★★ 紧贴时不能把 </tableEdit> 一起删掉（否则表格插件的隐藏也会失效）',
    /<\/tableEdit>/.test(out), JSON.stringify(out));
  check('★★ 前后正文保留', /正文在上一行/.test(out) && /后面还有正文/.test(out), JSON.stringify(out));

  /* 正常情况（行首、带缩进）仍然要能藏住。 */
  const src2 = '正文。\n  <world_edit>\n+ 人物｜甲｜乙\n</world_edit>\n结束。';
  const out2 = stripWorldEdit(src2);
  check('★★ 行首/带缩进的老写法仍然生效', !/world_edit/.test(out2) && /结束/.test(out2), JSON.stringify(out2));

  check('★ index.js 导出 stripWorldEdit 且只处理 <world_edit> 别名族', typeof stripWorldEdit === 'function');
}

console.log('\n=== 17. + 撞上同名 = 自动按修改处理（v3.0.1 · 2026-12-21 真机反馈「修改条目失败」） ===');
{
  /* 真机现场：AI 对已有条目「李宸」写了 +（整段重写），旧逻辑一律挡下 → 改不生效。
   * 现在同分类同名 → 走更新：正文整段换成新正文，不新增同名条目、不占新增额度。 */
  resetChat();
  allowGrow(false);                 // 无设定方向：新增上限 1 条/轮 —— 用来验证更新不占额度
  meta.sjda_feedback = JSON.stringify({ v: 1, at: 0, runs: 0, items: [] });
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [
    { id: 'i1', title: '李宸', body: '北京市第五中学高一学生，林洋的同学。', trigger: ['李宸'] },
    { id: 'i2', title: '林洋', body: '另一个同学。' },
  ] }] });

  aiSay('改李宸。\n<world_edit>\n'
    + '+ 人物｜李宸｜北京市第五中学高一学生，林洋的同学兼四人小团体老大。喜欢姚曦。｜触发:李宸\n'
    + '</world_edit>');
  const li = item('人物', '李宸');
  check('★★★ + 撞上同名 → 不再被挡：正文整段更新为新内容',
    !!li && /四人小团体老大/.test(li.body) && /喜欢姚曦/.test(li.body), JSON.stringify(li));
  check('★★ 同名条目仍只有一条（没有重复插入）',
    (cat('人物').items || []).filter((x) => x.title === '李宸').length === 1,
    JSON.stringify((cat('人物').items || []).map((x) => x.title)));
  check('★ + 同行带的 触发:李宸 照常生效',
    !!li && Array.isArray(li.trigger) && li.trigger.length === 1 && li.trigger[0] === '李宸',
    JSON.stringify(li && li.trigger));
  check('★★ 这次不再进反馈箱（没有「未生效的记录」）',
    !fbItems().some((x) => /未生效的记录/.test(String(x.title || ''))),
    JSON.stringify(fbItems().map((x) => x.title)));

  /* 额度：无设定方向时新增上限 1 条/轮 —— 更新不占额度，「1 新增 + 1 同名更新」都该过。 */
  resetChat();
  allowGrow(false);
  meta.sjda_feedback = JSON.stringify({ v: 1, at: 0, runs: 0, items: [] });
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [
    { id: 'i1', title: '李宸', body: '旧正文。' },
  ] }] });
  aiSay('新增+更新。\n<world_edit>\n'
    + '+ 人物｜新来的｜新人的正文。\n'
    + '+ 人物｜李宸｜改了之后的正文。\n'
    + '</world_edit>');
  check('★★ 更新不占新增额度：1 条新增 + 1 条同名更新都生效',
    !!item('人物', '新来的') && item('人物', '李宸').body === '改了之后的正文。',
    JSON.stringify(cat('人物')));
  check('★ 没有被误报成「超过本轮新增上限」',
    !fbItems().some((x) => /新增上限/.test(String(x.problem || ''))),
    JSON.stringify(fbItems().map((x) => x.problem)));

  /* 锁定条目：+ 撞名同样不能改。 */
  resetChat();
  meta.sjda_feedback = JSON.stringify({ v: 1, at: 0, runs: 0, items: [] });
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [
    { id: 'i1', title: '老陈', body: '看夜的。', lock: true },
  ] }] });
  aiSay('改锁定的。\n<world_edit>\n+ 人物｜老陈｜改成别的。\n</world_edit>');
  check('★★ 锁定条目：+ 撞名也挡住，正文不变',
    item('人物', '老陈').body === '看夜的。', JSON.stringify(item('人物', '老陈')));
  check('★ 原因写进反馈箱（说清是锁定）',
    fbItems().some((x) => /锁定/.test(String(x.problem || ''))),
    JSON.stringify(fbItems().map((x) => x.problem)));

  /* + 同行带关系：更新时关系照建，正文里不留「关系：…」原文。 */
  resetChat();
  allowGrow(true);
  meta.sjda_feedback = JSON.stringify({ v: 1, at: 0, runs: 0, items: [] });
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [
    { id: 'i1', title: '李宸', body: '旧。' },
    { id: 'i2', title: '林洋', body: '同学。' },
  ] }] });
  aiSay('补关系。\n<world_edit>\n+ 人物｜李宸｜新正文。关系：林洋（同学）。\n</world_edit>');
  const rl = (cat('人物关系') && cat('人物关系').items) || [];
  check('★★ + 同行带的「关系：…」在更新时也照建，且正文里不留那句关系原文',
    rl.some((x) => x.rel && /李宸/.test(x.title) && /林洋/.test(x.title))
    && !/关系\s*[:：]/.test(item('人物', '李宸').body),
    JSON.stringify({ rel: rl.map((x) => x.title), body: item('人物', '李宸').body }));

  /* 回退：同名更新被 swipe 重新生成滚掉 → 正文回到更新前。 */
  resetChat();
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [
    { id: 'i1', title: '李宸', body: '更新前正文。' },
  ] }] });
  aiSay('更新。\n<world_edit>\n+ 人物｜李宸｜更新后正文。\n</world_edit>');
  const applied = item('人物', '李宸').body === '更新后正文。';
  ctx.chat[1] = { is_user: false, mes: '重新生成（没写区块）。', swipe_id: 1 };
  fire('message_swiped');
  check('★★ 同名更新的回滚：swipe 重新生成后正文回到更新前',
    applied && item('人物', '李宸').body === '更新前正文。',
    JSON.stringify(item('人物', '李宸')));
}

console.log('\n=== 18. 设定方向修复（v3.1.1）：新增计数基线 / 自动达成 / 修改类自动达成 / ! 达成行 ===');
{
  /* 18a：原分类已有 1 条 + 目标「要新增 1 条」→ 仍必须要求新增（旧逻辑会误判已够而什么都不建） */
  resetChat();
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [
    { id: 'i1', title: '老陈', body: '看夜的。' },
  ] }] });
  meta.sjda_setgoals = JSON.stringify({ v: 4, list: [
    { id: 'g1', kind: 'build', text: '再招一个跑腿的', cat: '人物', need: 1, on: true, done: false },
  ] });
  fire('G');
  const b0 = injections['sjda_before'].value;
  check('★★★ 原分类已有 1 条 + 要新增 1 条 → 仍要求新增（已新增 0 条、还差 1 条），不再出现「已够，不要再加」',
    b0.indexOf('<setting_goal>') >= 0 && /要新增 1 条/.test(b0) && /已新增 0 条/.test(b0)
    && /还差 1 条/.test(b0) && /原有条目不算进度/.test(b0) && !/已够，不要再加/.test(b0),
    b0.slice(-320));
  check('★★ 老数据迁移：缺 base 的方向读一次即补 base=当前分类条数并写回（其余字段原样）',
    JSON.parse(meta.sjda_setgoals).list[0].base === 1
    && JSON.parse(meta.sjda_setgoals).list[0].kind === 'build', meta.sjda_setgoals);
  check('★★★ 有设定方向时 <world_edit_rule> 明说「本轮必须按 <setting_goal> 更新设定、正文没变化也要写」',
    /本轮有「设定方向」在跟踪/.test(injections['sjda_base'].value)
    && /必须按它更新设定/.test(injections['sjda_base'].value)
    && /即使正文没有出现新名字 \/ 没有变化，也必须在正文最末写 <world_edit>/.test(injections['sjda_base'].value)
    && !/没有变化就不写/.test(injections['sjda_base'].value),
    injections['sjda_base'].value.slice(0, 340));

  /* AI 写 + 1 条 → 已新增 1/1 → 自动达成（不用手动勾） */
  aiSay('正文。\n<world_edit>\n+ 人物｜阿七｜新来的跑腿的。\n</world_edit>');
  check('★★★ 新增够数（1/1）→ 自动标记达成：目标不再注入（不用手动勾）',
    !!item('人物', '阿七') && !/<setting_goal>/.test(injections['sjda_before'].value),
    injections['sjda_before'].value.slice(-180));

  /* 18b：修改类 —— 注入带目标定位；AI 用 ~ 改写后自动达成 */
  resetChat();
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [
    { id: 'i1', title: '老陈', body: '看夜的，嘴碎。' },
  ] }] });
  meta.sjda_setgoals = JSON.stringify({ v: 4, list: [
    { id: 'gm', kind: 'modify', target: '老陈', cat: '人物',
      text: '其实是码头帮的暗桩，对主角有所保留', need: 0, on: true, done: false },
  ] });
  fire('G');
  const bm = injections['sjda_before'].value;
  check('★★ 修改类注入：目标定位 + 相关条目全文注入 + ~ 改写指引 + 自动达成说明',
    /改「人物」「老陈」/.test(bm)
    && /该条目全文见下方相关现有条目/.test(bm)
    && /相关现有条目全文/.test(bm) && /正文：看夜的，嘴碎。/.test(bm)
    && /用 ~ 改写这一条目/.test(bm) && /整段替换/.test(bm) && /改到位后自动标记已达成/.test(bm), bm.slice(-420));
  aiSay('老陈压低声音。\n<world_edit>\n~ 人物｜老陈｜正文:其实是码头帮插在码头的暗桩，对主角有所保留。\n</world_edit>');
  check('★★★ AI 用 ~ 改写目标条目 → 修改类方向自动标记 done=true',
    item('人物', '老陈').body.indexOf('暗桩') >= 0
    && JSON.parse(meta.sjda_setgoals).list[0].done === true, meta.sjda_setgoals);
  fire('G');
  check('★ 达成后不再注入该方向', !/改「人物」「老陈」/.test(injections['sjda_before'].value),
    injections['sjda_before'].value.slice(-200));

  /* 修改类：没填分类时自动解析目标所在分类（让 ~ 行的分类可照抄） */
  resetChat();
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [
    { id: 'i1', title: '老陈', body: '看夜的。' },
  ] }] });
  meta.sjda_setgoals = JSON.stringify({ v: 4, list: [
    { id: 'gm2', kind: 'modify', target: '老陈', cat: '', text: '其实是暗桩', need: 0, on: true, done: false },
  ] });
  fire('G');
  const bm2 = injections['sjda_before'].value;
  check('★★ 修改类没填分类 → 自动从设定里找到目标分类（改「人物」「老陈」+ ~ 人物｜老陈）',
    /改「人物」「老陈」/.test(bm2) && /~ 人物｜老陈｜正文:/.test(bm2), bm2.slice(-320));

  /* 18c：无条数 / 无分类的建设类 —— AI 用 ! 行报达成 */
  resetChat();
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [
    { id: 'i1', title: '老陈', body: '看夜的。' },
  ] }] });
  meta.sjda_setgoals = JSON.stringify({ v: 4, list: [
    { id: 'gb', kind: 'build', text: '搭出码头的势力架构', cat: '', need: 0, on: true, done: false },
  ] });
  fire('G');
  check('★★ 无条数方向注入带「! 设定方向｜方向原文｜达成」报达成格式',
    /! 设定方向｜方向原文｜达成/.test(injections['sjda_before'].value),
    injections['sjda_before'].value.slice(-240));
  aiSay('正文。\n<world_edit>\n! 设定方向｜搭出码头的势力架构｜达成\n</world_edit>');
  check('★★★ ! 行 → 方向 done=true 并停止注入；不改设定本体',
    JSON.parse(meta.sjda_setgoals).list[0].done === true
    && !/<setting_goal>/.test(injections['sjda_before'].value)
    && !!item('人物', '老陈'), meta.sjda_setgoals);

  /* 不匹配的 ! 行 → 被挡进反馈箱（原因说清），不会误标别的方向 */
  resetChat();
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [
    { id: 'i1', title: '老陈', body: '看夜的。' },
  ] }] });
  meta.sjda_setgoals = JSON.stringify({ v: 4, list: [
    { id: 'gb2', kind: 'build', text: '搭出码头的势力架构', cat: '', need: 0, on: true, done: false },
  ] });
  aiSay('正文。\n<world_edit>\n! 设定方向｜完全无关的方向｜达成\n</world_edit>');
  check('★★ 不匹配的 ! 行 → 不误标方向；进反馈箱说明找不到对应方向',
    JSON.parse(meta.sjda_setgoals).list[0].done === false
    && fbItems().some((x) => /没找到对应的设定方向/.test(x.problem)),
    JSON.stringify(fbItems().map((x) => x.problem)));

  /* 自动达成用衍生判定：删掉新增条目后恢复跟踪 */
  resetChat();
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [
    { id: 'i1', title: '老陈', body: '看夜的。' },
  ] }] });
  meta.sjda_setgoals = JSON.stringify({ v: 4, list: [
    { id: 'g3', kind: 'build', text: '再招一个跑腿的', cat: '人物', base: 1, need: 1, on: true, done: false },
  ] });
  aiSay('正文。\n<world_edit>\n+ 人物｜阿八｜另一个跑腿的。\n</world_edit>');
  const doneAuto = !/<setting_goal>/.test(injections['sjda_before'].value);
  /* 手动把新增条目删掉（模拟回滚 / 删条目）→ 条数回到基线 → 自动恢复跟踪 */
  const b3 = base(); b3.cats[0].items = b3.cats[0].items.filter((x) => x.title !== '阿八');
  meta.sjda_base = JSON.stringify(b3);
  fire('G');
  check('★★ 自动达成是衍生判定：删掉新增条目后恢复跟踪（未写死 done=true）',
    doneAuto && /<setting_goal>/.test(injections['sjda_before'].value)
    && /已新增 0 条/.test(injections['sjda_before'].value),
    injections['sjda_before'].value.slice(-220));
}

console.log('\n=== 19. 设定方向·自动判断 + 相关条目全文注入（v3.2.0） ===');
{
  resetChat();
  const longBody = '老陈是码头看夜的，五十来岁，左腿有旧伤。' + '甲'.repeat(80) + '【尾部标记：当年替人顶过罪】';
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [
    { id: 'i1', title: '老陈', body: longBody },
    { id: 'i2', title: '林晚', body: '账房先生的女儿，会算账。' },
  ] }] });
  meta.sjda_setgoals = JSON.stringify({ v: 4, list: [
    { id: 'ga1', kind: 'auto', target: '', text: '街坊间流传老陈其实有个隐藏身份', cat: '人物', need: 0, on: true, done: false },
    { id: 'gm1', kind: 'modify', target: '老陈', cat: '人物', text: '其实是码头帮的暗桩', need: 0, on: true, done: false },
  ] });
  fire('G');
  const ba = injections['sjda_before'].value;
  check('★★★ 自动判断类注入：AI 自己判断 ~ 改写或 + 新建 + 必须写 ! 行报达成',
    /自动判断「人物」：街坊间流传老陈其实有个隐藏身份/.test(ba)
    && /有能直接满足它的就用 ~ 改写它，没有就用 \+ 新建/.test(ba)
    && /! 设定方向｜街坊间流传老陈其实有个隐藏身份｜达成/.test(ba), ba.slice(-560));
  check('★★★ 相关现有条目全文注入：完整正文（超过 70 字也不截断，含尾部标记）',
    /相关现有条目全文/.test(ba) && ba.indexOf(longBody) >= 0 && /账房先生的女儿，会算账/.test(ba),
    ba.slice(-640));
  check('★★ 修改类也指向全文（不再只有 70 字残影）',
    /该条目全文见下方相关现有条目/.test(ba) && !/正文：.{0,12}…/.test(ba));
  check('★★ ~ 整段替换提示（保留仍成立的内容）', /整段替换/.test(ba) && /保留原有内容里仍成立的部分/.test(ba));

  /* 自动判断类：AI 写 ! 行 → 自动标记达成 */
  aiSay('正文。\n<world_edit>\n! 设定方向｜街坊间流传老陈其实有个隐藏身份｜达成\n</world_edit>');
  check('★★★ 自动判断类 AI 写 ! 行 → 自动标记 done=true 并停止注入',
    JSON.parse(meta.sjda_setgoals).list[0].done === true
    && !/自动判断「人物」：街坊间流传老陈/.test(injections['sjda_before'].value),
    meta.sjda_setgoals);

  /* 自动判断类（填目标）：AI 用 ~ 改目标条目 → 自动达成 */
  resetChat();
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [{ id: 'i1', title: '老陈', body: '看夜的。' }] }] });
  meta.sjda_setgoals = JSON.stringify({ v: 4, list: [
    { id: 'ga2', kind: 'auto', target: '老陈', cat: '人物', text: '老陈其实是叔叔', need: 0, on: true, done: false },
  ] });
  aiSay('正文。\n<world_edit>\n~ 人物｜老陈｜正文:其实是主角失散多年的叔叔。\n</world_edit>');
  check('★★ 自动判断类填了目标：目标被 ~ 改写 → 自动达成',
    JSON.parse(meta.sjda_setgoals).list[0].done === true
    && item('人物', '老陈').body.indexOf('叔叔') >= 0, meta.sjda_setgoals);

  /* 自动判断类（没填目标 / 没填分类）：也给出全部条目全文（按上限截断并写明） */
  resetChat();
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [{ id: 'i1', title: '老陈', body: '看夜的。' }] }] });
  meta.sjda_setgoals = JSON.stringify({ v: 4, list: [
    { id: 'ga3', kind: 'auto', target: '', text: '补全主角的隐藏身份', cat: '', need: 0, on: true, done: false },
  ] });
  fire('G');
  check('★★ 自动判断没填分类/目标 → 仍注入全部现有条目全文供 AI 判断',
    /自动判断：补全主角的隐藏身份/.test(injections['sjda_before'].value)
    && /正文：看夜的。/.test(injections['sjda_before'].value),
    injections['sjda_before'].value.slice(-280));
}

console.log('\n=== 20. 3B：AI 变更具体摘要 toast + o.last.lines 落盘 ===');
{
  resetChat();
  allowGrow(true);
  meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [
    { id: 'i1', title: '老陈', body: '看夜的。' },
  ] }] });
  toastLog.length = 0;
  aiSay('正文。\n<world_edit>\n+ 人物｜掌柜｜茶馆老板。\n~ 人物｜老陈｜正文:看夜的，左手有伤。\n</world_edit>');
  const lastToast = toastLog.filter((t) => t[0] === 'success').map((t) => t[1]).pop() || '';
  check('★★ 成功 toast 说出具体变更项（不再只是模糊数字）',
    /AI 已更新设定（2 条）/.test(lastToast) && /\+ 人物「掌柜」/.test(lastToast) && /~ 人物「老陈」/.test(lastToast),
    lastToast);
  const ops = JSON.parse(meta.sjda_ops || '{}');
  check('★★ o.last.lines 记录本轮成功行（供手动改基线后仍可查看明细）',
    ops.last && Array.isArray(ops.last.lines) && ops.last.lines.length === 2,
    JSON.stringify(ops.last));

  /* 重复触发 MESSAGE_RECEIVED 不清空 o.patches（不误判本层改动为外部改写） */
  const patchKeysBefore = Object.keys((JSON.parse(meta.sjda_ops || '{}').patches) || {});
  fire('message_received');
  const patchKeysAfter = Object.keys((JSON.parse(meta.sjda_ops || '{}').patches) || {});
  check('★★ 重复触发 MESSAGE_RECEIVED 保留 o.patches（不误清撤销记录）',
    patchKeysBefore.length === 1 && patchKeysAfter.length === 1 && patchKeysBefore[0] === patchKeysAfter[0],
    JSON.stringify({ patchKeysBefore, patchKeysAfter }));

  /* o.patches 为空但 o.basis.base 滞后于 sjda_base → 新一轮写入绝不能把当前设定回退冲掉 */
  const curOps = JSON.parse(meta.sjda_ops || '{}');
  curOps.basis = { base: { v: 1, cats: [{ id: 'c1', name: '人物', items: [] }] }, at: Date.now(), n: 1 };
  curOps.patches = {};
  meta.sjda_ops = JSON.stringify(curOps);
  ctx.chat.push({ is_user: true, mes: '继续' });
  aiSay('正文。\n<world_edit>\n+ 人物｜阿八｜跑腿伙计。\n</world_edit>');
  check('★★★ o.patches 为空且基线滞后时，先采纳当前设定再写入（绝不误删既有设定）',
    !!item('人物', '老陈') && !!item('人物', '掌柜') && !!item('人物', '阿八'),
    JSON.stringify((cat('人物') || { items: [] }).items.map((x) => x.title)));
  allowGrow(false);
}

console.log('\n────────────────────────────────────────');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
