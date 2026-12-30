/* ============================================================
 * 世界基底（自动） · v6.0.0 分类提示词 + 分类停用
 * ------------------------------------------------------------
 * 覆盖：写入协议 03 分段拼装（默认零回归 / 停用 / 自定义提示词）
 *       引擎闸门（停用分类 +/~- 挡下；涉及停用的关系挡下；启用类照常；已有条目仍注入）
 *       管理员提示词（停用类不进字段表 + 自定义写法追加 + 停用分类说明 + 管理员写入被挡）
 * 跑法： node _test/test-cats.mjs
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { v2Seed, roleSpec, geoSpec } from './_fixtures.mjs';
import { BUILTIN_RULES, PROTOCOL_TEMPLATE, CAT_DEFAULT_PROMPTS } from '../ext/rules.js';
import { buildProtocolText, normCatsMap, ruleContentForMode } from '../index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC = fs.readFileSync(path.join(__dirname, '..', 'script', '编辑器.src.js'), 'utf8');

let pass = 0, fail = 0;
const check = (name, cond, extra) => {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra ? '  >> ' + extra : '')); }
};

function makeHarness() {
  const listeners = {}, injections = {}, meta = {};
  const ctx = {
    chatMetadata: meta,
    chatId: 'fake-chat-id',
    getCurrentChatId: () => 'fake-chat-id',
    chat: [{ is_user: true, mes: '开始' }],
    name1: '',
    substituteParams(s) { return String(s == null ? '' : s); },
    event_types: {
      MESSAGE_RECEIVED: 'message_received', MESSAGE_DELETED: 'message_deleted', MESSAGE_EDITED: 'message_edited',
      MESSAGE_SWIPED: 'message_swiped', CHAT_CHANGED: 'chat_id_changed', CHAT_LOADED: 'chat_loaded',
      MESSAGE_SENT: 'message_sent', GENERATION_AFTER_COMMANDS: 'GENERATION_AFTER_COMMANDS',
    },
    extension_prompt_types: { NONE: -1, IN_PROMPT: 0, IN_CHAT: 1, BEFORE_PROMPT: 2 },
    eventSource: {
      on(ev, cb) { (listeners[ev] = listeners[ev] || []).push(cb); },
      removeListener(ev, cb) { if (listeners[ev]) listeners[ev] = listeners[ev].filter((x) => x !== cb); },
    },
    setExtensionPrompt(key, value, pos, depth, scan) { injections[key] = { value, pos, depth, scan }; },
    saveMetadata() {},
    accountStorage: (() => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); } }; })(),
  };
  return { ctx, listeners, injections, meta };
}
function run(h) {
  const sandbox = { SillyTavern: { getContext: () => h.ctx }, console };
  sandbox.window = sandbox; sandbox.globalThis = sandbox; sandbox.addEventListener = () => {};
  new Function('globalThis', 'window', 'document', 'navigator', 'SillyTavern', 'console', SRC)(sandbox, sandbox, undefined, undefined, sandbox.SillyTavern, console);
  h.win = sandbox;
}
const fire = (h, ev) => (h.listeners[ev] || []).forEach((cb) => { try { cb(); } catch (e) { console.log('   (事件回抛 ' + ev + ': ' + e.message + ')'); } });
const baseOf = (h) => { try { return JSON.parse(h.meta.sjda_base || '{"v":2,"cats":[]}'); } catch (e) { return { v: 2, cats: [] }; } };
const catOf = (h, name) => (baseOf(h).cats || []).find((c) => c.name === name) || { items: [] };
const itemOf = (h, cat, title) => (catOf(h, cat).items || []).find((x) => x && x.title === title) || null;
const fbItems = (h) => { try { return (JSON.parse(h.meta.sjda_feedback || '{"items":[]}').items || []); } catch (e) { return []; } };
const relsOf = (h) => (catOf(h, '人物关系').items || []).filter((x) => x && x.rel).map((x) => x.rel);
function aiWrite(h, lines) {
  h.ctx.chat.push({ is_user: false, mes: '正文。\n<world_edit>\n' + lines.join('\n') + '\n</world_edit>' });
  fire(h, 'message_received');
}
function seedBase() {
  return v2Seed([
    { name: '角色', items: [roleSpec('林知夏', { '年龄': '17' }, { id: 'r1' })] },
    { name: '力量体系', items: [{ id: 'p1', title: '炼气', fields: { '体系内容': '引气入体', '适用范围': '修真界' } }] },
    { name: '历史', items: [{ id: 'h1', title: '旧宅大火', fields: { '历史内容': '三年前的一场火' } }] },
    { name: '地理环境', items: [geoSpec('北京', { '位置': '北方', '介绍': '首府' }, { id: 'g1', trigger: ['北京'] })] },
  ]);
}

console.log('\n=== 1. 写入协议 03 分段拼装（纯函数） ===');
{
  const p03 = BUILTIN_RULES.find((r) => r.file === '03-写入格式.md');
  check('PROTOCOL_TEMPLATE.text 逐字等于规则 03 正文', !!p03 && PROTOCOL_TEMPLATE.text === p03.content);
  check('8 个分类默认提示词齐全；角色含衣装/当前状态写法、地理/历史含写法行',
    Object.keys(CAT_DEFAULT_PROMPTS).join('|') === '世界规则|地理环境|律法制度|势力组织|角色|器物|历史|力量体系'
    && /角色（可写 类别:人物/.test(CAT_DEFAULT_PROMPTS['角色']) && /衣装：此刻穿着/.test(CAT_DEFAULT_PROMPTS['角色']) && /当前状态：当前动作/.test(CAT_DEFAULT_PROMPTS['角色'])
    && /地理：需要上级时才建上级/.test(CAT_DEFAULT_PROMPTS['地理环境']) && /「历史」只记正文没演出来/.test(CAT_DEFAULT_PROMPTS['历史']));
  const base = p03.content;
  check('全启用且无改写：buildProtocolText 原样返回 03（逐字一致，零回归）',
    buildProtocolText(base, {}) === base && buildProtocolText(base, { v: 1, cats: {} }) === base);
  const offRole = buildProtocolText(base, { cats: { '角色': { off: true } } });
  check('停用 角色：键行 + 衣装 / 当前状态写法行全部去掉；其它分类与通用规则（关系八种等）保留',
    !offRole.includes('  角色（可写 类别:人物') && !offRole.includes('- 衣装：') && !offRole.includes('- 当前状态：')
    && offRole.includes('  世界规则（必填：适用范围、规则内容）') && offRole.includes('  器物（必填：介绍。可选：特殊功能）')
    && offRole.includes('- 关系不写进字段') && offRole.includes('  解除：- = 青龙会｜赤焰教｜势力关系')
    && offRole.includes('  关联：= 三年前的大火｜青龙会,北京｜关联') && offRole.length < base.length, offRole);
  const offGeo = buildProtocolText(base, { cats: { '地理环境': { off: true } } });
  check('停用 地理环境：键行 + 地理写法行去掉；历史写法仍保留；解除 / 关联语法仍保留',
    !offGeo.includes('  地理环境（必填：介绍') && !offGeo.includes('- 地理：需要上级时才建上级') && offGeo.includes('- 「历史」只记正文没演出来')
    && offGeo.includes('  解除：- = 沈砚｜林知夏｜角色关系') && offGeo.includes('  关联：= 三年前的大火｜林知夏,青龙会｜关联'), offGeo);
  const offAllRel = buildProtocolText(base, { cats: { '角色': { off: true }, '势力组织': { off: true }, '历史': { off: true } } });
  check('停用 角色 + 势力组织 + 历史：解除 / 关联行同时去掉',
    !offAllRel.includes('  解除：') && !offAllRel.includes('  关联：'), offAllRel);
  const offHist = buildProtocolText(base, { cats: { '历史': { off: true } } });
  check('停用 历史：键行 + 「历史」只记… 写法行去掉；地理写法仍保留',
    !offHist.includes('  历史（必填：历史内容）') && !offHist.includes('- 「历史」只记正文没演出来') && offHist.includes('- 地理：需要上级时才建上级'));
  const custom = buildProtocolText(base, { cats: { '力量体系': { prompt: '科技体系：只写科技等级与适用范围' } } });
  check('自定义提示词替换该类整段（旧键行不再出现；新文本注入在分类位置；其它类照旧）',
    !custom.includes('  力量体系（必填：体系内容、适用范围）') && custom.includes('  科技体系：只写科技等级与适用范围')
    && custom.indexOf('  科技体系：只写科技等级与适用范围') > custom.indexOf('  历史（必填：历史内容）')
    && custom.includes('  器物（必填：介绍。可选：特殊功能）'));
  const mix = buildProtocolText(base, { cats: { '角色': { off: true }, '器物': { prompt: '器物只写外观与用途' } } });
  check('停用与自定义可同时生效，互不影响其它分类',
    !mix.includes('  角色（可写 类别:人物') && !mix.includes('- 衣装：') && mix.includes('  器物只写外观与用途')
    && !mix.includes('  器物（必填：介绍') && mix.includes('  历史（必填：历史内容）'));
  const nm = normCatsMap({ v: 1, cats: { '不存在': { off: true }, '力量体系': { prompt: CAT_DEFAULT_PROMPTS['力量体系'] }, '历史': { off: true, prompt: ' 只记旧事 ' } } });
  {
    const oldST = globalThis.SillyTavern;
    try {
      globalThis.SillyTavern = { getContext: () => ({ chatMetadata: { sjda_cats: JSON.stringify({ v: 1, cats: { '角色': { off: true } } }) } }) };
      const r03 = BUILTIN_RULES.find((r) => r.file === '03-写入格式.md');
      const got = ruleContentForMode(r03, 'main');
      check('ruleContentForMode（主模式）：读取当前聊天 sjda_cats 动态拼装 03（停用 角色 生效）',
        !got.includes('  角色（可写 类别:人物') && !got.includes('- 衣装：') && got.includes('  历史（必填：历史内容）') && got !== r03.content);
      check('ruleContentForMode（副模式）：仍是 books/sub 短规则，不受分类配置影响', /设定维护方式（副 API 模式）/.test(ruleContentForMode(r03, 'sub')));
    } finally {
      if (oldST === undefined) { try { delete globalThis.SillyTavern; } catch (e) {} } else globalThis.SillyTavern = oldST;
    }
  }
  check('normCatsMap：忽略未知分类；与默认相同的提示词不存；其余归一保留',
    !('不存在' in nm) && !('力量体系' in nm) && nm['历史'] && nm['历史'].off === true && nm['历史'].prompt === '只记旧事', JSON.stringify(nm));
}

console.log('\n=== 2. 引擎闸门：停用分类 AI 不能写 + 已有条目仍注入 + 关系拦截 ===');
{
  const h = makeHarness();
  h.meta.sjda_base = seedBase();
  h.meta.sjda_cats = JSON.stringify({ v: 1, cats: { '力量体系': { off: true }, '历史': { off: true }, '地理环境': { off: true } } });
  run(h);
  const v = h.injections['sjda_base'].value || '';
  check('停用分类的已有条目仍照常注入（注入正文不受停用影响）',
    v.includes('- 炼气') && v.includes('- 旧宅大火'), v.slice(0, 500));
  aiWrite(h, [
    '+ 力量体系｜筑基｜体系内容:筑基｜适用范围:修真界',
    '~ 力量体系｜炼气｜适用范围:全界',
    '- 力量体系｜炼气',
  ]);
  const probs = fbItems(h).filter((x) => x && x.kind === '挡').map((x) => String(x.problem || ''));
  check('AI 对停用分类的 + / ~ / - 全部被挡下（3 条都进反馈「分类已停用」）',
    probs.filter((p) => /分类「力量体系」已停用/.test(p)).length >= 3, JSON.stringify(probs.slice(-3)));
  check('停用分类数据不变：没有新建 筑基，炼气 仍在且适用范围未被改、未被删',
    !itemOf(h, '力量体系', '筑基') && !!itemOf(h, '力量体系', '炼气') && itemOf(h, '力量体系', '炼气').fields['适用范围'] === '修真界');
  aiWrite(h, ['= 旧宅大火｜林知夏｜关联']);
  const rels1 = relsOf(h);
  check('关系涉及停用分类（历史 → 角色 关联）被挡下、关系未建立，反馈写明「历史」已停用',
    !rels1.some((r) => r.kind === 'about') && fbItems(h).some((x) => /分类「历史」已停用/.test(String(x.problem || ''))),
    JSON.stringify({ rels: rels1, fb: fbItems(h).slice(-2).map((x) => x.problem) }));
  aiWrite(h, ['= 林知夏｜北京｜常住地址']);
  const rels2 = relsOf(h);
  check('关系涉及停用分类（角色 → 地理环境 常住地址）被挡下、关系未建立',
    !rels2.some((r) => r.kind === 'addr') && fbItems(h).some((x) => /分类「地理环境」已停用/.test(String(x.problem || ''))),
    JSON.stringify(rels2));
  aiWrite(h, ['~ 角色｜林知夏｜年龄:19']);
  check('启用分类（角色）的 AI 写入照常成功（年龄 19）', itemOf(h, '角色', '林知夏').fields['年龄'] === '19', JSON.stringify(itemOf(h, '角色', '林知夏').fields));
  check('涉及停用分类的解除关系（- =）同样被挡下',
    (() => {
      aiWrite(h, ['- = 旧宅大火｜林知夏｜关联']);
      return fbItems(h).some((x) => /分类「旧宅大火」|分类「历史」已停用/.test(String(x.problem || '')));
    })(), JSON.stringify(fbItems(h).slice(-1)));
}

console.log('\n=== 3. 管理员（副 API）：字段表跳过停用类 + 自定义写法追加 + 管理员写停用类被挡 ===');
{
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const h = makeHarness();
  h.ctx.accountStorage.setItem('sjda_mgrcfg', JSON.stringify({ mode: 'sub', rounds: 4 }));
  h.ctx.accountStorage.setItem('sjda_orgcfg', JSON.stringify({ on: false, every: 10, profile: '', model: '', preset: '', picks: [] }));
  h.ctx.mainApi = 'openai';
  h.ctx.chatCompletionSettings = { chat_completion_source: 'openai' };
  h.ctx.getChatCompletionModel = () => 'mgr-model';
  run(h);
  h.ctx.chat = [{ is_user: true, mes: '开始' }, { is_user: false, mes: '林知夏今年十九岁，在学堂读书。' }];
  h.meta.sjda_base = seedBase();
  h.meta.sjda_cats = JSON.stringify({ v: 1, cats: {
    '力量体系': { off: true },
    '角色': { prompt: '只写正文明确写出的人物，不要编造' },
  } });
  fire(h, 'GENERATION_AFTER_COMMANDS');
  let call = null;
  const beforeFb = fbItems(h).length;
  h.ctx.ChatCompletionService = {
    async processRequest(payload) {
      call = { msgs: JSON.parse(JSON.stringify(payload.messages || [])) };
      return { content: '<world_edit>\n~ 角色｜林知夏｜年龄:19\n+ 力量体系｜筑基｜体系内容:筑基｜适用范围:修真界\n</world_edit>' };
    },
  };
  fire(h, 'message_received');
  await sleep(750);
  const sys = String(((call && call.msgs[0]) || {}).content || '');
  const usr = String(((call && call.msgs[1]) || {}).content || '');
  check('管理员规则：字段表不列停用分类（无「力量体系（必填：体系内容、适用范围）」）+ 写明已停用分类',
    !sys.includes('力量体系（必填：体系内容、适用范围）') && /已停用分类：力量体系/.test(sys) && /所有分类均已启用/.test(sys) === false,
    sys.slice(0, 300));
  check('管理员规则：自定义分类提示词追加在字段表后（角色 · 作者补充写法）',
    /【角色 · 作者补充写法】/.test(sys) && /只写正文明确写出的人物，不要编造/.test(sys), sys.slice(0, 300));
  check('管理员上下文目录：停用分类的条目标注「分类已停用（提示词关闭，AI 不要写这类）」',
    /分类已停用（提示词关闭，AI 不要写这类）/.test(usr), usr.slice(0, 400));
  check('管理员同批：启用分类（角色）年龄 19 生效；写停用分类（力量体系）被挡下，筑基未建立且进入未生效记录',
    itemOf(h, '角色', '林知夏').fields['年龄'] === '19' && !itemOf(h, '力量体系', '筑基')
    && fbItems(h).length > beforeFb && fbItems(h).slice(beforeFb).some((x) => /分类「力量体系」已停用/.test(String(x.problem || ''))),
    JSON.stringify({ f: itemOf(h, '角色', '林知夏').fields, fb: fbItems(h).slice(beforeFb).map((x) => x.problem) }));
  // 全部启用时：管理员规则写「所有分类均已启用」、无停用分类列表
  h.meta.sjda_cats = JSON.stringify({ v: 1, cats: {} });
  call = null;
  h.ctx.ChatCompletionService = { async processRequest(payload) { call = { msgs: JSON.parse(JSON.stringify(payload.messages || [])) }; return { content: '<world_edit></world_edit>' }; } };
  fire(h, 'GENERATION_AFTER_COMMANDS');
  await h.win.__sjdaMgrNow();
  const sys2 = String(((call && call.msgs[0]) || {}).content || '');
  check('全启用时管理员规则：列全部 8 类字段表 + 「所有分类均已启用」+ 无「已停用分类：」',
    /力量体系（必填：体系内容、适用范围）/.test(sys2) && /所有分类均已启用。/.test(sys2) && !/已停用分类：/.test(sys2), sys2.slice(0, 300));
}

console.log('\n----------------------------------------');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
