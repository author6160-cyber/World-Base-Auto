/* ============================================================
 * 世界基底（自动） · v4.0.0 核心引擎回归（v2 数据模型 / 渲染 / 写入协议 / 固定关系 / 地理树 / 旧结构门）
 * 跑法： node _test/test-v2.mjs
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { v2Seed, roleSpec, animalSpec, geoSpec, orgSpec } from './_fixtures.mjs';

const SRC = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'script', '编辑器.src.js'), 'utf8');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra ? '  >> ' + extra : '')); }
}

function makeHarness() {
  const listeners = {}, injections = {}, meta = {};
  const ctx = {
    chatMetadata: meta,
    chatId: 'fake-chat-id',
    getCurrentChatId: () => 'fake-chat-id',
    chat: [{ is_user: true, mes: '开始' }],
    name1: '',
    substituteParams(s) { return String(s == null ? '' : s).replace(/<\s*user\s*>/gi, () => String(ctx.name1 || '')).replace(/\{\{\s*user\s*\}\}/gi, () => String(ctx.name1 || '')); },
    event_types: {
      MESSAGE_RECEIVED: 'message_received', MESSAGE_DELETED: 'message_deleted', MESSAGE_EDITED: 'message_edited',
      MESSAGE_SWIPED: 'message_swiped', CHAT_CHANGED: 'chat_id_changed', CHAT_LOADED: 'chat_loaded',
      MESSAGE_SENT: 'message_sent',
      GENERATION_AFTER_COMMANDS: 'GENERATION_AFTER_COMMANDS',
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
  const fn = new Function('globalThis', 'window', 'document', 'navigator', 'SillyTavern', 'console', SRC);
  fn(sandbox, sandbox, undefined, undefined, sandbox.SillyTavern, console);
  h.win = sandbox;      // v5.1.0：可直接调 __sjdaOrgNow / __sjdaOrgUndo
}
const fire = (h, ev) => (h.listeners[ev] || []).forEach((cb) => { try { cb(); } catch (e) { console.log('   (事件回抛 ' + ev + ': ' + e.message + ')'); } });
const baseOf = (h) => { try { return JSON.parse(h.meta.sjda_base || '{"v":2,"cats":[]}'); } catch (e) { return { v: 2, cats: [] }; } };
const injBase = (h) => (h.injections['sjda_base'] || {}).value || '';
/* 只看 <world_auto> 设定正文（<world_edit_rule> 里的示例名不算设定内容） */
const autoOnly = (h) => { const v = injBase(h); const a = v.indexOf('<world_auto>'); const b = v.indexOf('</world_auto>'); return (a >= 0 && b > a) ? v.slice(a, b) : v; };
const catOf = (h, name) => (baseOf(h).cats || []).find((c) => c.name === name) || { items: [] };
const itemOf = (h, cat, title) => (catOf(h, cat).items || []).find((x) => x && x.title === title) || null;
const fbItems = (h) => { try { return (JSON.parse(h.meta.sjda_feedback || '{"items":[]}').items || []); } catch (e) { return []; } };
const openBlocks = (h) => fbItems(h).filter((x) => x && x.state === 'open' && x.kind === '挡');
function aiWrite(h, lines) {
  h.ctx.chat.push({ is_user: false, mes: '正文。\n<world_edit>\n' + lines.join('\n') + '\n</world_edit>' });
  fire(h, 'message_received');
}
function goalOn(h) {
  h.meta.sjda_setgoals = JSON.stringify({ v: 4, list: [{ id: 'g1', kind: 'build', text: '搭一套测试设定', cat: '', need: 9, on: true, done: false, from: 0, base: 0 }] });
}

console.log('\n=== 1. Schema / 渲染：字段行 + 标题必带 + 二级分组 + 律法两行 ===');
{
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([
    { name: '世界规则', items: [{ title: '宵禁', fields: { '适用范围': '全城', '规则内容': '入夜后不得上街。' }, id: 'w1' }] },
    { name: '律法制度', items: [{ title: '禁火令', fields: { '内容': '禁止在城内燃火。', '适用范围': '全城' }, id: 'l1' }] },
    { name: '角色', items: [roleSpec('林知夏', { '性格': '沉静' }, { id: 'r1' }), animalSpec('旺财', {}, { id: 'a1' })] },
  ]);
  run(h);
  const v = injBase(h);
  check('【世界规则】分类头', v.includes('【世界规则】'));
  check('条目行 - 宵禁', v.includes('- 宵禁'));
  check('字段行 适用范围：全城', v.includes('  适用范围：全城'));
  check('字段行 规则内容：…', v.includes('  规则内容：入夜后不得上街。'));
  const lawBlock = v.includes('【律法制度】') ? v.slice(v.indexOf('【律法制度】')) : '';
  check('【律法制度】两行模板（内容 在 适用范围 前）', lawBlock.includes('  内容：禁止在城内燃火。') && lawBlock.indexOf('  内容：') < lawBlock.indexOf('  适用范围：全城'), lawBlock);
  check('【角色 · 人物】分组', v.includes('【角色 · 人物】'));
  check('【角色 · 动物】分组', v.includes('【角色 · 动物】'));
  check('人物 9 栏字段按模板顺序逐行', /- 林知夏\n  性别：女\n  年龄：18\n  性格：沉静\n  种族：人类\n  外貌：黑发/.test(v), v);
  check('动物 5 栏（无 主人 时省略该行）', v.includes('- 旺财\n  性别：雄\n  年龄：2\n  性格：温顺\n  种族：犬'));
}

console.log('\n=== 2. 地理树：祖先链补齐 / 只带祖先 / 嵌套缩进 / 父条目不列子级 ===');
{
  const mk = () => v2Seed([
    { name: '地理环境', items: [
      geoSpec('中国', { '位置': '亚洲东部', '介绍': '东方大国' }, { id: 'g_cn', trigger: ['华夏'] }),
      geoSpec('北京', { '位置': '华北', '介绍': '首府' }, { id: 'g_bj', parent: 'g_cn', trigger: ['燕京'] }),
      geoSpec('海淀区', { '位置': '北京西北部', '介绍': '科教区' }, { id: 'g_hd', parent: 'g_bj', trigger: ['海淀'] }),
      geoSpec('上海', { '位置': '华东', '介绍': '港口' }, { id: 'g_sh', parent: 'g_cn', trigger: ['魔都'] }),
    ] },
  ]);
  const h = makeHarness();
  h.meta.sjda_base = mk();
  h.ctx.chat.push({ is_user: true, mes: '我们明天去海淀。' });
  run(h);
  fire(h, 'GENERATION_AFTER_COMMANDS');
  const v = injBase(h);
  check('命中子条目 海淀区 出现', v.includes('- 海淀区'));
  check('祖先 北京 出现（带 所在：中国）', v.includes('- 北京（所在：中国）'), v);
  check('祖先 中国 出现', v.includes('- 中国'));
  check('兄弟 上海 不出现', !v.includes('上海'));
  check('树形嵌套缩进（北京 2 空格 / 海淀区 4 空格）', v.includes('  - 北京（所在：中国）') && v.includes('    - 海淀区（所在：中国 > 北京）'), v);
  check('字段缩进随层（海淀区字段 6 空格）', v.includes('      位置：北京西北部'));

  const h2 = makeHarness();
  h2.meta.sjda_base = mk();
  h2.ctx.chat.push({ is_user: true, mes: '华夏的历史很久。' });
  run(h2); fire(h2, 'GENERATION_AFTER_COMMANDS');
  const v2 = injBase(h2);
  check('父条目命中（华夏）→ 中国 在', v2.includes('- 中国'));
  const a2 = autoOnly(h2);
  check('父条目命中不带出子级（无 北京 / 海淀区 / 上海）', !a2.includes('北京') && !a2.includes('海淀区') && !a2.includes('上海'), a2);
}

console.log('\n=== 3. 写入协议 v2：新增 / 同义词 / 字段扫描器 / 合并 / 挡下原因 ===');
{
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([]);
  run(h);
  aiWrite(h, ['+ 世界规则｜宵禁｜适用范围:全城｜规则内容:入夜后不得上街。']);
  const it = itemOf(h, '世界规则', '宵禁');
  check('+ 世界规则 新建成功（字段落库）', !!it && it.fields['规则内容'] === '入夜后不得上街。' && it.fields['适用范围'] === '全城', JSON.stringify(it));
  check('新建后注入即为字段两行', injBase(h).includes('- 宵禁\n  适用范围：全城\n  规则内容：入夜后不得上街。'));

  aiWrite(h, ['+ 世界规则｜夜禁｜适用范围:全城']);
  check('缺必填 → 挡下进反馈（写明缺 规则内容）', openBlocks(h).some((x) => /规则内容/.test(x.problem)), JSON.stringify(openBlocks(h).map((x) => x.problem)));
  check('缺必填的条目未落库', !itemOf(h, '世界规则', '夜禁'));
  check('反馈里带原文可重试', openBlocks(h).some((x) => /夜禁/.test(x.raw || '')));

  aiWrite(h, ['+ 人物｜林知夏｜性别:女｜年龄:17｜性格:沉静｜种族:人类｜外貌:短发']);
  const r = itemOf(h, '角色', '林知夏');
  check('分类同义词 人物 → 角色·人物', !!r && r.sub === '人物');
  check('角色条目渲染在【角色 · 人物】分组', injBase(h).includes('- 林知夏\n  性别：女'));

  aiWrite(h, ['+ 地理环境｜雾港｜位置:海边｜介绍:一座港口｜终年有雾｜多雾。']);
  const g = itemOf(h, '地理环境', '雾港');
  check('字段扫描器：值里的「｜」不被切坏', !!g && g.fields['介绍'] === '一座港口｜终年有雾｜多雾。', JSON.stringify(g && g.fields));

  aiWrite(h, ['+ 角色｜林知夏｜外貌:长发']);
  const r2 = itemOf(h, '角色', '林知夏');
  check('+ 撞同名 → 按字段合并（写出的覆盖、其余保留）', r2 && r2.fields['外貌'] === '长发' && r2.fields['年龄'] === '17' && r2.fields['性格'] === '沉静', JSON.stringify(r2 && r2.fields));
  check('合并保留同一 id', r2 && r && r2.id === r.id);

  goalOn(h);
  const nBefore = (catOf(h, '力量体系').items || []).length;
  aiWrite(h, ['+ 角色｜林知夏｜外貌:齐肩', '+ 力量体系｜炼气｜体系内容:引气入体｜适用范围:全境']);
  check('同块里「合并更新」不占新增额度（更新 + 1 条新增都成功）', itemOf(h, '角色', '林知夏').fields['外貌'] === '齐肩' && (catOf(h, '力量体系').items || []).length === nBefore + 1);

  const fbN0 = openBlocks(h).length;
  aiWrite(h, ['+ 角色｜林知夏｜称呼:小林']);
  check('未知字段 → 挡下并列出可用字段', openBlocks(h).length > fbN0 && /称呼/.test(openBlocks(h).slice(-1)[0].problem) && /可用字段/.test(openBlocks(h).slice(-1)[0].problem), openBlocks(h).slice(-1)[0] && openBlocks(h).slice(-1)[0].problem);

  aiWrite(h, ['+ 角色｜林知夏｜所属势力组织:某']);
  check('+ 里写关系型字段 → 挡下并提示用 = 行', /关系型字段/.test(openBlocks(h).slice(-1)[0].problem) && /甲称:学生/.test(openBlocks(h).slice(-1)[0].problem), openBlocks(h).slice(-1)[0].problem);

  aiWrite(h, ['+ 势力组织｜青龙会｜性质:秘密｜介绍:一个宗门']);
  check('未知字段（首段）→ 挡下并列出可用字段', /性质/.test(openBlocks(h).slice(-1)[0].problem) && /可用字段/.test(openBlocks(h).slice(-1)[0].problem), openBlocks(h).slice(-1)[0].problem);

  aiWrite(h, ['+ 角色｜林知夏｜关系:沈砚（同学）']);
  check('+ 里写「关系:」→ 挡下并给出 = 行示例', /= 林知夏｜青龙会｜甲称:学生|= /.test(openBlocks(h).slice(-1)[0].problem), openBlocks(h).slice(-1)[0].problem);

  aiWrite(h, ['+ 服装｜斗篷｜介绍:一件斗篷']);
  check('未知分类 → 挡下（不自动建类）', /分类固定为 8 类/.test(openBlocks(h).slice(-1)[0].problem), openBlocks(h).slice(-1)[0].problem);

  aiWrite(h, ['# + 新分类']);
  check('# 分类操作 → 拒绝（分类锁死）', /不能增删改分类/.test(openBlocks(h).slice(-1)[0].problem), openBlocks(h).slice(-1)[0].problem);

  aiWrite(h, ['~ 角色｜林知夏｜正文:整段重写']);
  check('~ 写「正文」→ 挡下（v2 无自由正文）', /没有自由正文/.test(openBlocks(h).slice(-1)[0].problem), openBlocks(h).slice(-1)[0].problem);

  aiWrite(h, ['~ 世界规则｜宵禁｜规则内容:']);
  check('~ 清空必填 → 挡下', /不能清空/.test(openBlocks(h).slice(-1)[0].problem), openBlocks(h).slice(-1)[0].problem);

  aiWrite(h, ['~ 角色｜林知夏｜性格:开朗']);
  check('~ 字段级：只改写出来的字段', itemOf(h, '角色', '林知夏').fields['性格'] === '开朗' && itemOf(h, '角色', '林知夏').fields['外貌'] === '齐肩' && itemOf(h, '角色', '林知夏').fields['年龄'] === '17');

  aiWrite(h, ['~ 角色｜林知夏｜性别:男']);
  check('~ 把性别改回…（合法字段）', itemOf(h, '角色', '林知夏').fields['性别'] === '男');
}

console.log('\n=== 3b. 补「不详」：正文给出已有条目新信息 → ~ 只改新写明的字段（v4.0.6） ===');
{
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([{ name: '角色', items: [roleSpec('刘老师', { '性别': '不详', '年龄': '不详', '性格': '不详', '外貌': '不详', '种族': '人类' }, { id: 't1', trigger: ['刘老师'] })] }]);
  run(h);
  aiWrite(h, ['~ 角色｜刘老师｜性别:女｜年龄:35']);
  const it = itemOf(h, '角色', '刘老师');
  check('~ 把「不详」补成正文写明的值（性别:女 / 年龄:35）', !!it && it.fields['性别'] === '女' && it.fields['年龄'] === '35', JSON.stringify(it && it.fields));
  check('~ 没写的字段不动（性格 / 外貌 仍是 不详）', !!it && it.fields['性格'] === '不详' && it.fields['外貌'] === '不详');
  aiWrite(h, ['+ 角色｜刘老师｜外貌:戴眼镜']);
  const it2 = itemOf(h, '角色', '刘老师');
  check('+ 撞同名按字段合并补外貌（仍只有 1 条，不重复建）', !!it2 && it2.fields['外貌'] === '戴眼镜' && (catOf(h, '角色').items || []).length === 1, JSON.stringify(it2 && it2.fields));
  h.ctx.chat.push({ is_user: true, mes: '刘老师来了。' });
  fire(h, 'GENERATION_AFTER_COMMANDS');
  const v = injBase(h);
  check('注入动态规则提到「把「不详」补成正文写明的值」+「改已有条目用 ~」', /把「不详」补成正文写明的值/.test(v) && /改已有条目用 ~/.test(v), v.slice(-600));
}

console.log('\n=== 4. 地理：上级 / 缺上级不进反馈 / 同轮乱序后置重挂 / 移动与成环 ===');
{
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([]);
  goalOn(h);
  run(h);
  aiWrite(h, ['+ 地理环境｜北京｜位置:华北｜介绍:首府']);
  aim: {
    aiWrite(h, ['+ 地理环境｜海淀区｜位置:北京西北部｜介绍:科教区｜上级:北京']);
    const bj = itemOf(h, '地理环境', '北京'), hd = itemOf(h, '地理环境', '海淀区');
    check('+ 地理 上级:北京 → parent 指向北京', !!bj && !!hd && hd.parent === bj.id, JSON.stringify(hd));
    check('地理子条目默认触发词 = 标题', !!hd && Array.isArray(hd.trigger) && hd.trigger.indexOf('海淀区') >= 0, JSON.stringify(hd && hd.trigger));

    const fb0 = openBlocks(h).length;
    aiWrite(h, ['+ 地理环境｜鼓楼区｜位置:宁城中部｜介绍:老城｜上级:不存在市']);
    const gl = itemOf(h, '地理环境', '鼓楼区');
    check('上级暂缺：条目不丢（先建为顶级），且不进反馈', !!gl && !gl.parent && openBlocks(h).length === fb0, JSON.stringify(gl) + ' fb=' + JSON.stringify(openBlocks(h).map((x) => x.problem)));

    aiWrite(h, ['~ 地理环境｜鼓楼区｜上级:北京']);
    const gl2 = itemOf(h, '地理环境', '鼓楼区');
    check('~ 地理 上级:北京 → 移入（子树随动，暂无子）', gl2 && gl2.parent === itemOf(h, '地理环境', '北京').id);

    const fb1 = openBlocks(h).length;
    aiWrite(h, ['~ 地理环境｜北京｜上级:海淀区']);
    check('移动到自己的下级 → 挡下（成环）', openBlocks(h).length === fb1 + 1 && /成环|下级/.test(openBlocks(h).slice(-1)[0].problem), openBlocks(h).slice(-1)[0] && openBlocks(h).slice(-1)[0].problem);

    aiWrite(h, ['~ 地理环境｜鼓楼区｜上级:']);
    check('~ 上级 留空 → 移回顶级', !itemOf(h, '地理环境', '鼓楼区').parent);
  }
  /* 同轮乱序：先子后父 → 后置重挂 */
  const h3 = makeHarness();
  h3.meta.sjda_base = v2Seed([]);
  goalOn(h3);
  run(h3);
  aiWrite(h3, ['+ 地理环境｜玄武区｜位置:南京北部｜介绍:城区｜上级:南京', '+ 地理环境｜南京｜位置:华东｜介绍:古都']);
  const nj = itemOf(h3, '地理环境', '南京'), xw = itemOf(h3, '地理环境', '玄武区');
  check('同轮乱序（先子后父）→ 后置重挂上', !!nj && !!xw && xw.parent === nj.id, JSON.stringify(xw));
  check('同轮乱序不写反馈', openBlocks(h3).filter((x) => x.state === 'open').length === 0, JSON.stringify(openBlocks(h3).map((x) => x.problem)));
  /* 路径写法：缺中间层 → 挂到最近的已存在祖先 */
  aiWrite(h3, ['+ 地理环境｜江苏/南京/鼓楼区｜位置:南京中部｜介绍:老城']);
  const gulou = itemOf(h3, '地理环境', '鼓楼区');
  check('路径写法：中间层缺 → 挂到最近的已存在祖先（南京）', !!gulou && gulou.parent === nj.id, JSON.stringify(gulou));
  check('路径写法：标题取末段', !!gulou && gulou.title === '鼓楼区');
}

console.log('\n=== 5. 固定关系 R1–R7：写入 / 校验 / 两端显示 / 解除 / 删端点清理 ===');
{
  const ID = { shen: 'r_shen', lin: 'r_lin', wang: 'a_wang', jian: 'k_jian', dao: 'k_dao', qing: 'o_qing', chi: 'o_chi', bj: 'g_bj', sh: 'g_sh', fire: 'h_fire' };
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([
    { name: '角色', items: [roleSpec('沈砚', {}, { id: ID.shen }), roleSpec('林知夏', {}, { id: ID.lin }), animalSpec('旺财', {}, { id: ID.wang })] },
    { name: '器物', items: [{ id: ID.jian, title: '青锋剑', fields: { '介绍': '一柄剑' } }, { id: ID.dao, title: '断水刀', fields: { '介绍': '一把刀' } }] },
    { name: '势力组织', items: [orgSpec('青龙会', '宗门帮派', {}, { id: ID.qing }), orgSpec('赤焰教', '教会', {}, { id: ID.chi })] },
    { name: '地理环境', items: [geoSpec('北京', {}, { id: ID.bj }), geoSpec('上海', {}, { id: ID.sh })] },
    { name: '历史', items: [{ id: ID.fire, title: '三年前的大火', fields: { '历史内容': '烧了半座城' } }] },
  ]);
  run(h);
  const relItems = () => ((baseOf(h).cats || []).find((c) => c.name === '人物关系') || { items: [] }).items || [];

  aiWrite(h, ['= 沈砚｜林知夏｜甲称:同学']);
  let e = relItems().find((x) => x.rel.kind === 'role');
  check('R1 = 沈砚｜林知夏｜甲称:同学 → 建角色关系边', !!e && e.rel.a === ID.shen && e.rel.b === ID.lin && e.rel.ab === '同学', JSON.stringify(e));
  let v = injBase(h);
  check('R1 只有甲称：林知夏端 关系：沈砚（同学）', v.includes('  关系：沈砚（同学）') && (v.match(/关系：沈砚（同学）/g) || []).length === 1, v);
  check('R1 只有甲称：沈砚端不反着写（无 关系：林知夏（同学））', !v.includes('关系：林知夏（同学）'), v);
  aiWrite(h, ['- = 沈砚｜林知夏｜甲称:同学']);
  aiWrite(h, ['= 沈砚｜林知夏｜甲称:同学｜乙称:同桌']);
  v = injBase(h);
  check('R1 双称谓：林知夏端 沈砚（同学）+ 沈砚端 林知夏（同桌）（各用本端方向）', v.includes('  关系：沈砚（同学）') && v.includes('  关系：林知夏（同桌）'), v);

  aiWrite(h, ['= 林知夏｜北京｜常住地址']);
  v = injBase(h);
  check('R2 常住地址挂角色端：常住地址：北京', v.includes('  常住地址：北京'));
  check('R2 地理端无居民字段（常住地址 只出现 1 次）', (v.match(/常住地址：/g) || []).length === 1);
  aiWrite(h, ['= 林知夏｜上海｜常住地址']);
  v = injBase(h);
  check('R2 每角色限 1 个 → 覆盖旧地址（变成上海）', v.includes('  常住地址：上海') && !v.includes('常住地址：北京'));

  aiWrite(h, ['= 青锋剑｜林知夏｜归属']);
  v = injBase(h);
  check('R3 器物端：属于：林知夏', v.includes('  属于：林知夏'));
  check('R3 角色端：器物：青锋剑（两端都显示）', v.includes('  器物：青锋剑'));

  aiWrite(h, ['= 林知夏｜青龙会｜甲称:学生']);
  v = injBase(h);
  check('R4 角色端：所属势力组织：青龙会（学生）', v.includes('  所属势力组织：青龙会（学生）'), v);
  check('R4 势力端：主要成员：林知夏（学生）', v.includes('  主要成员：林知夏（学生）'), v);
  const fb0 = openBlocks(h).length;
  aiWrite(h, ['= 林知夏｜青龙会｜隶属']);
  check('R4 缺身份/职位 → 挡下（明确写身份/职位必填）', openBlocks(h).length === fb0 + 1 && /身份\/职位必填/.test(openBlocks(h).slice(-1)[0].problem), openBlocks(h).slice(-1)[0].problem);

  aiWrite(h, ['= 青龙会｜赤焰教｜甲称:盟友']);
  v = injBase(h);
  check('R5 只有甲称：赤焰教端 关系：青龙会（盟友）', v.includes('  关系：青龙会（盟友）'), v);
  check('R5 只有甲称：青龙会端不反着写（无 关系：赤焰教（盟友））', !v.includes('  关系：赤焰教（盟友）'), v);

  aiWrite(h, ['- = 青龙会｜赤焰教｜甲称:盟友']);        // 删掉刚才只有甲称的旧边，只留双称谓边
  aiWrite(h, ['= 青龙会｜赤焰教｜甲称:盟友｜乙称:死敌']);
  v = injBase(h);
  check('R1/R5 双称谓各自用本端方向：赤焰教端 青龙会（盟友）+ 青龙会端 赤焰教（死敌）',
    v.includes('  关系：青龙会（盟友）') && v.includes('  关系：赤焰教（死敌）'), v);

  aiWrite(h, ['= 旺财｜林知夏｜主人']);
  v = injBase(h);
  check('R6 动物端：主人：林知夏', v.includes('  主人：林知夏'));
  check('R6 人物端：宠物：旺财', v.includes('  宠物：旺财'));

  aiWrite(h, ['= 三年前的大火｜林知夏,北京｜关联']);
  v = injBase(h);
  check('R7 历史端两个关联字段都输出', v.includes('  关联人物：林知夏') && v.includes('  关联地理环境：北京'), v);

  /* 非法组合 */
  const nEdge = relItems().length;
  aiWrite(h, ['= 青锋剑｜断水刀｜归属']);
  check('器物 ↔ 器物 → 挡下', relItems().length === nEdge && /不允许/.test(openBlocks(h).slice(-1)[0].problem), openBlocks(h).slice(-1)[0].problem);
  aiWrite(h, ['= 青锋剑｜林知夏｜主人']);
  check('器物 → 人物 用「主人」→ 挡下（组合不合法）', relItems().length === nEdge && /不允许/.test(openBlocks(h).slice(-1)[0].problem), openBlocks(h).slice(-1)[0].problem);
  aiWrite(h, ['= 林知夏｜北京｜老师']);
  check('不认的关系类型 → 挡下', relItems().length === nEdge && /不认的关系类型/.test(openBlocks(h).slice(-1)[0].problem), openBlocks(h).slice(-1)[0].problem);
  aiWrite(h, ['= 青龙会｜林知夏｜甲称:学生']);
  check('方向反了（势力在前）→ 挡下并提示把「甲」写前面', /方向反了/.test(openBlocks(h).slice(-1)[0].problem), openBlocks(h).slice(-1)[0].problem);

  /* 无向 + 自动换向 */
  aiWrite(h, ['= 上海｜林知夏｜常住地址']);
  v = injBase(h);
  check('R2 写反顺序自动换向（= 上海｜林知夏｜常住地址 仍生效）', v.includes('  常住地址：上海'));

  /* 解除 */
  aiWrite(h, ['- = 上海｜林知夏｜常住地址']);
  v = injBase(h);
  check('- = 解除 R2（无向匹配）', !v.includes('常住地址：'));
  const fb1 = openBlocks(h).length;
  aiWrite(h, ['- = 林知夏｜北京｜常住地址']);
  check('- = 未命中 → 挡下「没有这条关系」', openBlocks(h).length === fb1 + 1 && /没有这条关系/.test(openBlocks(h).slice(-1)[0].problem), openBlocks(h).slice(-1)[0].problem);
  aiWrite(h, ['- = 沈砚｜林知夏｜甲称:不存在']);
  check('- = R1 称谓对不上 → 未命中挡下', /没有这条关系/.test(openBlocks(h).slice(-1)[0].problem));
  aiWrite(h, ['- = 沈砚｜林知夏｜角色关系']);
  check('- = R1 省略称谓 → 删该对全部', !relItems().some((x) => x.rel.kind === 'role'));

  /* 删端点清理关系 */
  aiWrite(h, ['- 角色｜林知夏']);
  const remain = relItems().filter((x) => x.rel.a === ID.lin || x.rel.b === ID.lin);
  check('删除端点 → 关联关系一并清理', remain.length === 0 && !itemOf(h, '角色', '林知夏'));
  check('关系清理进了回收站', (JSON.parse(h.meta.sjda_trash || '{"list":[]}').list || []).length > 0);
}

console.log('\n=== 6. 地理删除级联 + 组记录 + 渲染去悬空 ===');
{
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([
    { name: '地理环境', items: [
      geoSpec('中国', {}, { id: 'g1' }),
      geoSpec('北京', {}, { id: 'g2', parent: 'g1' }),
      geoSpec('海淀区', {}, { id: 'g3', parent: 'g2' }),
      geoSpec('上海', {}, { id: 'g4', parent: 'g1' }),
    ] },
  ]);
  run(h);
  aiWrite(h, ['- 地理环境｜北京']);
  const left = (catOf(h, '地理环境').items || []).map((x) => x.title).sort();
  check('删父节点 → 整棵子树一起删（北京 + 海淀区），中国 / 上海保留', JSON.stringify(left) === JSON.stringify(['上海', '中国']), JSON.stringify(left));
  const trash = (JSON.parse(h.meta.sjda_trash || '{"list":[]}').list || []);
  const grp = trash.filter((x) => x.group);
  check('子树同批进回收站且共用 group（2 条同组）', grp.length === 2 && grp[0].group === grp[1].group, JSON.stringify(grp.map((x) => [x.item.title, x.group])));
  check('注入不再出现已删节点', !autoOnly(h).includes('北京') && !autoOnly(h).includes('海淀区'), autoOnly(h));
}

console.log('\n=== 7. 历史连带注入（只一跳 / 不占配额 / 目标为地理补祖先）===');
{
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([
    { name: '历史', items: [{ id: 'h1', title: '三年前的大火', fields: { '历史内容': '烧了半座城' }, trigger: ['大火'] }] },
    { name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1', trigger: ['林知夏'] }), roleSpec('沈砚', {}, { id: 'r2', trigger: ['沈砚'] })] },
    { name: '地理环境', items: [geoSpec('中国', {}, { id: 'g1', trigger: ['华夏'] }), geoSpec('北京', {}, { id: 'g2', parent: 'g1', trigger: ['燕京'] })] },
    { name: '人物关系', items: [
      { rel: { kind: 'about', a: 'h1', b: 'r1' } },
      { rel: { kind: 'about', a: 'h1', b: 'g2' } },
    ] },
  ]);
  h.ctx.chat.push({ is_user: true, mes: '你还记得那场大火吗' });
  run(h);
  const v = injBase(h);
  check('历史命中（触发词 大火）', v.includes('三年前的大火'));
  check('历史连带注入 关联人物 林知夏（没提名字也在场）', v.includes('- 林知夏'));
  check('历史连带注入 关联地理 北京 并补齐祖先 中国', v.includes('北京（所在：中国）') && v.includes('- 中国'));
  check('未关联的 沈砚 不被带出', !autoOnly(h).includes('沈砚'), autoOnly(h));
}

console.log('\n=== 8. 旧结构（v1）只读 + 不注入 + 不解析 ===');
{
  const h = makeHarness();
  h.meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '世界规则', items: [{ id: 'i1', title: '魔法', body: '人人可学' }] }] });
  run(h);
  check('旧结构：注入为空串', (h.injections['sjda_base'] || {}).value === '', JSON.stringify((h.injections['sjda_base'] || {}).value));
  h.ctx.chat.push({ is_user: false, mes: '正文<world_edit>\n+ 世界规则｜新规｜适用范围:全城｜规则内容:x\n</world_edit>' });
  fire(h, 'message_received');
  const raw = JSON.parse(h.meta.sjda_base);
  check('旧结构：不接受 AI 写入（原样保留 v1）', raw.v === 1 && raw.cats[0].items.length === 1, JSON.stringify(raw));
  check('旧结构：不写反馈', fbItems(h).length === 0);
  check('旧结构：不写回收站', !h.meta.sjda_trash);
}

console.log('\n=== 9. 重放幂等与外部写入守卫（写入 → 删楼回退 → 守卫不误判）===');
{
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([]);
  goalOn(h);
  run(h);
  const base0 = h.meta.sjda_base;
  aiWrite(h, ['+ 世界规则｜宵禁｜适用范围:全城｜规则内容:入夜后不得上街。']);
  check('写入后设定有 1 条', !!itemOf(h, '世界规则', '宵禁'));
  check('AI 写入不重置基线（basis 保留旧 base、patches 有 1 层）', (() => {
    const o = JSON.parse(h.meta.sjda_ops || '{}');
    return o.basis && Object.keys(o.patches || {}).length === 1;
  })(), h.meta.sjda_ops && h.meta.sjda_ops.slice(0, 200));
  /* 删掉最后一条 AI 消息 → 重放回基线（删楼回退） */
  h.ctx.chat.pop();
  fire(h, 'message_deleted');
  check('删楼 → 重放回基线（条目消失）', !itemOf(h, '世界规则', '宵禁'));
  check('重放后与基线同构（无外部改写误判）', (() => {
    const o = JSON.parse(h.meta.sjda_ops || '{}');
    return o.basis && Object.keys(o.patches || {}).length === 0;
  })());
  /* 再写一次同样内容 → id 稳定（layerKey 派生） */
  aiWrite(h, ['+ 世界规则｜宵禁｜适用范围:全城｜规则内容:入夜后不得上街。']);
  const id1 = itemOf(h, '世界规则', '宵禁').id;
  h.ctx.chat.pop();
  fire(h, 'message_deleted');
  h.ctx.chat.push({ is_user: true, mes: '重来' });
  fire(h, 'message_received'); // 无区块
  // 同一层内容再次写入（同消息文本 → 同 layerKey → 同 id）
  aiWrite(h, ['+ 世界规则｜宵禁｜适用范围:全城｜规则内容:入夜后不得上街。']);
  const id2 = itemOf(h, '世界规则', '宵禁').id;
  check('相同消息重放：新建 id 稳定不变', id1 === id2, id1 + ' vs ' + id2);
  check('重复重放不增长回收站', !h.meta.sjda_trash, h.meta.sjda_trash);
}

console.log('\n=== 10. 新增额度：无方向 3 条/轮，有方向 5 条/轮（v4.0.1） ===');
{
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([{ name: '世界规则', items: [{ id: 'w0', title: '旧规', fields: { '适用范围': '全城', '规则内容': 'x' } }] }]);
  run(h);
  check('注入动态规则：无方向「本轮最多 3 条新增」+「放宽到 5 条」', /本轮最多 3 条新增/.test(injBase(h)) && /放宽到 5 条/.test(injBase(h)), injBase(h).slice(-320));
  aiWrite(h, ['+ 世界规则｜规1｜适用范围:全城｜规则内容:x', '+ 世界规则｜规2｜适用范围:全城｜规则内容:x', '+ 世界规则｜规3｜适用范围:全城｜规则内容:x', '+ 世界规则｜规4｜适用范围:全城｜规则内容:x']);
  check('无方向：一轮 4 条新增 → 3 条进、1 条被挡（新增上限 3 条）', (catOf(h, '世界规则').items || []).length === 4 && fbItems(h).some((x) => /新增上限 3 条/.test(String(x.problem || ''))), JSON.stringify((catOf(h, '世界规则').items || []).map((x) => x.title)));
}
{
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([{ name: '世界规则', items: [{ id: 'w0', title: '旧规', fields: { '适用范围': '全城', '规则内容': 'x' } }] }]);
  goalOn(h);
  run(h);
  check('注入动态规则：有方向「本轮最多 5 条新增」', /本轮最多 5 条新增/.test(injBase(h)), injBase(h).slice(-320));
  aiWrite(h, ['+ 世界规则｜规1｜适用范围:全城｜规则内容:x', '+ 世界规则｜规2｜适用范围:全城｜规则内容:x', '+ 世界规则｜规3｜适用范围:全城｜规则内容:x', '+ 世界规则｜规4｜适用范围:全城｜规则内容:x', '+ 世界规则｜规5｜适用范围:全城｜规则内容:x', '+ 世界规则｜规6｜适用范围:全城｜规则内容:x']);
  check('有方向：一轮 6 条新增 → 5 条进、1 条被挡（新增上限 5 条）', (catOf(h, '世界规则').items || []).length === 6 && fbItems(h).some((x) => /新增上限 5 条/.test(String(x.problem || ''))), JSON.stringify((catOf(h, '世界规则').items || []).map((x) => x.title)));
}

console.log('\n=== 11. 跟随唤醒（v5.3.1：器物归属隐式跟随；手动跟随保留；玩家不算在场端点；一跳；最多 7 条、独立于触发上限 20） ===');
{
  /* A. 隐式跟随：器物有归属 + 有触发词（未勾跟随）→ 归属人物在场就跟着进；无关系边的不进；停用不进；手动勾的仍然进 */
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([
    { name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1', trigger: ['林知夏'], sticky: 0 })] },
    { name: '器物', items: [
      { id: 'k1', title: '青锋剑', fields: { '介绍': '一柄剑' }, trigger: ['青锋剑'] },          // 归属 r1（未勾 follow → 隐式跟随）
      { id: 'k3', title: '铁尺', fields: { '介绍': '一把尺' }, trigger: ['铁尺'], follow: true },   // 手动勾跟随（也归属 r1）
      { id: 'k2', title: '断水刀', fields: { '介绍': '一把刀' }, trigger: ['断水刀'] },            // 没有任何关系边 → 不跟
      { id: 'k4', title: '镇纸', fields: { '介绍': '一块镇纸' }, trigger: ['镇纸'], on: false },     // 归属 r1 但已停用 → 不跟
    ] },
    { name: '势力组织', items: [orgSpec('青龙会', '宗门帮派', {}, { id: 'o1', trigger: ['青龙会'], follow: true })] },
    { name: '历史', items: [{ id: 'h1', title: '三年前的大火', fields: { '历史内容': '烧了半座城' }, trigger: ['大火'], follow: true }] },
    { name: '人物关系', items: [
      { rel: { kind: 'own', a: 'k1', b: 'r1' } },
      { rel: { kind: 'own', a: 'k3', b: 'r1' } },
      { rel: { kind: 'own', a: 'k4', b: 'r1' } },
      { rel: { kind: 'affil', a: 'r1', b: 'o1', ab: '学生' } },
      { rel: { kind: 'about', a: 'h1', b: 'r1' } },
    ] },
  ]);
  h.ctx.chat = [{ is_user: false, mes: '林知夏走进来。' }];
  run(h);
  const v = injBase(h);
  check('★ 器物归属隐式跟随：角色触发 → 青锋剑（有归属 + 有触发词、没勾跟随）自动进入注入', v.includes('- 青锋剑'), v.slice(0, 400));
  check('手动勾跟随的器物仍被唤醒（铁尺）', v.includes('- 铁尺'), v.slice(0, 400));
  check('没关系边的器物不唤醒（断水刀）', !v.includes('- 断水刀'), v.slice(0, 400));
  check('停用的器物不跟随（镇纸）', !v.includes('- 镇纸'), v.slice(0, 400));
  check('势力条目被唤醒（角色所属，手动跟随）', v.includes('- 青龙会'));
  check('历史条目被唤醒（关联角色，手动跟随）', v.includes('- 三年前的大火'));
  check('被唤醒的器物仍带关系行（属于：林知夏）', v.includes('  属于：林知夏'));
  /* 归属人物不在场 → 不注入（不是常驻）：上一条 AI 是旧楼层（粘性 0，已过期），本轮没有出现「林知夏」 */
  h.ctx.chat = [{ is_user: false, mes: '林知夏走进来。' }, { is_user: true, mes: '街上一阵风吹过。' }];
  run(h);
  const vOut = injBase(h);
  check('归属人物不在场 → 隐式跟随的器物不注入（不是常驻）', !vOut.includes('- 青锋剑') && !vOut.includes('- 铁尺'), vOut.slice(0, 300));
}
{
  /* B. 玩家：归属玩家不自动跟随；玩家不作为任何跟随唤醒的在场端点（隐式 / 手动统一） */
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([
    { name: '角色', items: [
      { id: 'player', title: '<user>', sub: '人物', player: true, fields: { '性别': '女' }, playerExt: {} },
      roleSpec('沈砚', {}, { id: 'r2', trigger: ['沈砚'], follow: true }),
    ] },
    { name: '器物', items: [
      { id: 'kp', title: '手机', fields: { '介绍': '一部手机' }, trigger: ['手机'] },
    ] },
    { name: '人物关系', items: [
      { rel: { kind: 'own', a: 'kp', b: 'player' } },
      { rel: { kind: 'role', a: 'r2', b: 'player', ab: '同学' } },
    ] },
  ]);
  h.ctx.chat = [{ is_user: true, mes: '我看看四周。' }];
  run(h);
  const v0 = injBase(h);
  check('★ 玩家常驻在场：归属玩家的器物不自动跟随（手机）', !v0.includes('- 手机'), v0.slice(0, 400));
  check('★ 玩家不作为跟随唤醒端点：与玩家有关系的 follow 角色不被每轮唤醒（沈砚）', !v0.includes('- 沈砚'), v0.slice(0, 400));
  h.ctx.chat = [{ is_user: true, mes: '我掏出手机看了看。' }];
  run(h);
  const v1 = injBase(h);
  check('归属玩家的器物靠触发词唤醒（输入写了「手机」→ 注入）', v1.includes('- 手机'), v1.slice(0, 400));
}
{
  /* C. 谁都不在场 → 不注入；只跳一跳 */
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([
    { name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1', trigger: ['林知夏'] }),
      roleSpec('沈砚', {}, { id: 'r2', trigger: ['沈砚'], follow: true }),
      roleSpec('老陈', {}, { id: 'r3', trigger: ['老陈'], follow: true })] },
    { name: '器物', items: [
      { id: 'k1', title: '物一', fields: { '介绍': 'x' }, trigger: ['物一'], follow: true },
      { id: 'k2', title: '物二', fields: { '介绍': 'x' }, trigger: ['物二'], follow: true },
      { id: 'k3', title: '物三', fields: { '介绍': 'x' }, trigger: ['物三'], follow: true },
      { id: 'k4', title: '物四', fields: { '介绍': 'x' }, trigger: ['物四'], follow: true },
    ] },
    { name: '人物关系', items: [
      { rel: { kind: 'role', a: 'r1', b: 'r2', ab: '同学' } },
      { rel: { kind: 'role', a: 'r2', b: 'r3', ab: '老板' } },
      { rel: { kind: 'own', a: 'k1', b: 'r1' } },
      { rel: { kind: 'own', a: 'k2', b: 'r1' } },
      { rel: { kind: 'own', a: 'k3', b: 'r1' } },
      { rel: { kind: 'own', a: 'k4', b: 'r1' } },
    ] },
  ]);
  h.ctx.chat = [{ is_user: true, mes: '开始' }];
  run(h);
  const v0 = injBase(h);
  check('谁都不在场 → 勾跟随 / 隐式跟随的条目不注入（不是常驻）', !v0.includes('- 沈砚') && !v0.includes('- 物一'), v0.slice(0, 300));

  h.ctx.chat = [{ is_user: false, mes: '林知夏走进来。' }];
  run(h);
  const v1 = injBase(h);
  check('只跳一跳：林知夏 → 沈砚被唤醒；沈砚的关系人老陈不跟着来', v1.includes('- 沈砚') && !v1.includes('- 老陈'), v1.slice(0, 500));
}
{
  /* D. 最多 7 条（隐式 + 手动共享；按关系条目顺序先到先得；常驻器物不占名额） */
  const h = makeHarness();
  const toolItems = [{ id: 'k0', title: '常驻物', fields: { '介绍': '每轮都在' } }];   // 无触发词 = 常驻，不参与唤醒
  for (let i = 1; i <= 8; i++) toolItems.push({ id: 'k' + i, title: '物' + '一二三四五六七八'[i - 1], fields: { '介绍': 'x' }, trigger: ['物' + '一二三四五六七八'[i - 1]] });
  const toolRels = [];
  for (let i = 0; i <= 8; i++) toolRels.push({ rel: { kind: 'own', a: 'k' + i, b: 'r1' } });
  h.meta.sjda_base = v2Seed([
    { name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1', trigger: ['林知夏'] })] },
    { name: '器物', items: toolItems },
    { name: '人物关系', items: toolRels },
  ]);
  h.ctx.chat = [{ is_user: false, mes: '林知夏走进来。' }];
  run(h);
  const v = injBase(h);
  const got = ['物一', '物二', '物三', '物四', '物五', '物六', '物七', '物八'].filter((t) => v.includes('- ' + t + '\n'));
  check('★ 跟随唤醒每轮最多 7 条（8 件归属器物 → 前 7 件进、第 8 件不进，先到先得）', got.length === 7 && got.join('|') === '物一|物二|物三|物四|物五|物六|物七', got.join(','));
  check('常驻器物本来就在注入里、不占跟随名额（常驻物）', v.includes('- 常驻物\n'));
}
{
  /* E. 20 条触发 + 7 条跟随同轮共存（跟随独立配额、不占 20），第 21 条触发被截断 */
  const h = makeHarness();
  const items = [];
  for (let i = 1; i <= 21; i++) { const n = '触发' + (i < 10 ? '0' + i : String(i)); items.push({ id: 't' + i, title: n, fields: { '介绍': 'x' }, trigger: ['码头'] }); }
  const fol = [];
  for (let i = 1; i <= 7; i++) { const n = '跟随0' + i; fol.push({ id: 'f' + i, title: n, fields: { '介绍': 'x' }, trigger: [n] }); }
  const rels = [];
  for (let i = 1; i <= 7; i++) rels.push({ rel: { kind: 'own', a: 'f' + i, b: 'r1' } });
  h.meta.sjda_base = v2Seed([
    { name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1' })] },          // 无触发词 = 常驻在场
    { name: '器物', items: items.concat(fol) },
    { name: '人物关系', items: rels },
  ]);
  h.ctx.chat = [{ is_user: false, mes: '码头上很热闹，林知夏看着。' }];
  run(h);
  const v = injBase(h);
  const nTrig = (v.match(/- 触发\d\d/g) || []).length;
  const nFol = (v.match(/- 跟随\d\d/g) || []).length;
  check('★ 触发条目上限 20（12 → 20）：21 条命中只进 20 条（触发21 被截断）', nTrig === 20 && !v.includes('- 触发21') && v.includes('- 触发01') && v.includes('- 触发20'), '触发' + nTrig);
  check('★ 跟随唤醒独立配额（不占 20）：同轮 20 条触发 + 7 条隐式跟随全部注入（共 27 条）', nFol === 7, '跟随' + nFol);
}

console.log('\n=== 12. 诊断日志（sjda_diaglog）：每轮写入结果 / 注入体量 / 警告 ===');
{
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([{ name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1', trigger: ['林知夏'] })] }]);
  run(h);
  const diagOf = () => { try { return JSON.parse(h.meta.sjda_diaglog || '{"v":1,"list":[]}').list || []; } catch (e) { return []; } };
  aiWrite(h, ['~ 角色｜林知夏｜性格:开朗', '+ 未知分类｜x｜y:z']);
  const r = diagOf().filter((e) => e.k === 'r').pop();
  check('写入日志：读 2 行 · 生效 1 · 跳过 1 · 有改动', !!r && r.n === 2 && r.ok === 1 && r.sk === 1 && r.ch === 1, JSON.stringify(r));
  check('写入日志带生效简述（含 林知夏）', !!r && (r.d || []).some((x) => /林知夏/.test(x)), JSON.stringify(r && r.d));
  check('写入日志带被挡原因（分类固定）', !!r && (r.s || []).some((x) => /分类固定/.test(x.w)), JSON.stringify(r && r.s));
  h.ctx.chat.push({ is_user: true, mes: '林知夏来了。' });
  fire(h, 'GENERATION_AFTER_COMMANDS');
  const i = diagOf().filter((e) => e.k === 'i').pop();
  check('注入日志：记条数与字数（>0）', !!i && i.c > 0 && i.n >= 1, JSON.stringify(i));
}

console.log('\n=== 13. 角色「补充」字段（v4.0.12：标准模板以外的细节，可空） ===');
{
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([
    { name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1' }), animalSpec('旺财', {}, { id: 'a1' })] },
  ]);
  run(h);
  aiWrite(h, ['~ 角色｜林知夏｜补充:左眼角有颗泪痣，擅长短刀', '~ 角色｜旺财｜补充:爱追蝴蝶']);
  const lin = itemOf(h, '角色', '林知夏'), dog = itemOf(h, '角色', '旺财');
  check('人物可写 补充（~ 字段级，不动其它字段）', !!lin && lin.fields['补充'] === '左眼角有颗泪痣，擅长短刀' && lin.fields['性别'] === '女', JSON.stringify(lin && lin.fields));
  check('动物也可写 补充', !!dog && dog.fields['补充'] === '爱追蝴蝶', JSON.stringify(dog && dog.fields));
  const v = injBase(h);
  check('注入：补充按模板顺序排在 外貌 之后、关系行之前', v.includes('- 林知夏\n  性别：女\n  年龄：18\n  性格：沉稳\n  种族：人类\n  外貌：黑发\n  补充：左眼角有颗泪痣，擅长短刀'), v);
  aiWrite(h, ['+ 角色｜沈砚｜性别:男｜年龄:20｜性格:冷｜种族:人类｜外貌:高｜补充:旧伤未愈｜类别:人物']);
  const shen = itemOf(h, '角色', '沈砚');
  check('+ 新建人物可带 补充 字段', !!shen && shen.fields['补充'] === '旧伤未愈', JSON.stringify(shen && shen.fields));

  /* v6.0.0：状态页只留 当前动作 / 内心想法（下一步计划已取消 → 全局下一步剧情）；全非必填、@ 补充之后、变了才覆盖 */
  aiWrite(h, ['+ 角色｜周野｜性别:男｜年龄:22｜性格:急躁｜种族:人类｜外貌:寸头｜类别:人物']);
  check('新建人物不写状态两格也能过（非必填）', !!itemOf(h, '角色', '周野') && !itemOf(h, '角色', '周野').fields['当前动作'] && !itemOf(h, '角色', '周野').fields['内心想法']);
  aiWrite(h, ['~ 角色｜林知夏｜当前动作:在图书馆查档案｜内心想法:这些档案里一定有线索', '+ 角色｜顾岚｜性别:女｜年龄:26｜性格:冷静｜种族:人类｜外貌:高马尾｜补充:惯用左手｜当前动作:在码头等船｜类别:人物']);
  const linNow = itemOf(h, '角色', '林知夏');
  check('~ 可写 当前动作 / 内心想法（字段级，不动其它字段）', linNow.fields['当前动作'] === '在图书馆查档案' && linNow.fields['内心想法'] === '这些档案里一定有线索' && linNow.fields['性别'] === '女' && linNow.fields['补充'] === '左眼角有颗泪痣，擅长短刀', JSON.stringify(linNow.fields));
  check('+ 新建人物可带 当前动作（同时可带 补充）', itemOf(h, '角色', '顾岚').fields['当前动作'] === '在码头等船' && itemOf(h, '角色', '顾岚').fields['补充'] === '惯用左手', JSON.stringify(itemOf(h, '角色', '顾岚').fields));
  const vNow = injBase(h);
  check('注入：当前动作 / 内心想法按模板顺序排在 补充 之后、关系行之前', vNow.includes('  补充：左眼角有颗泪痣，擅长短刀\n  当前动作：在图书馆查档案\n  内心想法：这些档案里一定有线索'), vNow);
  aiWrite(h, ['~ 角色｜林知夏｜当前动作:已潜入钟楼，正在撬锁']);
  check('当前动作是覆盖更新（新值替换旧值，不追加）', itemOf(h, '角色', '林知夏').fields['当前动作'] === '已潜入钟楼，正在撬锁', JSON.stringify(itemOf(h, '角色', '林知夏').fields));
  aiWrite(h, ['~ 角色｜林知夏｜状态:躲在钟楼顶层，等人来接应']);
  check('字段别名：~ 角色｜名｜状态:… 归一为「当前动作」', itemOf(h, '角色', '林知夏').fields['当前动作'] === '躲在钟楼顶层，等人来接应' && !('当前状态' in itemOf(h, '角色', '林知夏').fields), JSON.stringify(itemOf(h, '角色', '林知夏').fields));
  aiWrite(h, ['~ 角色｜林知夏｜当前状态:旧键也落当前动作']);
  check('字段别名：旧键 ~ 角色｜名｜当前状态:… 归一为「当前动作」（不产生旧字段）', itemOf(h, '角色', '林知夏').fields['当前动作'] === '旧键也落当前动作' && !('当前状态' in itemOf(h, '角色', '林知夏').fields), JSON.stringify(itemOf(h, '角色', '林知夏').fields));
  aiWrite(h, ['~ 角色｜林知夏｜下一步计划:今晚潜入钟楼', '+ 角色｜陆沉｜下一步计划:去找林知夏']);
  check('★★ 「下一步计划」已从模板取消：AI 写它按未知字段挡下（~ 与 + 都挡）：字段不出现、条目未建、进反馈',
    !('下一步计划' in itemOf(h, '角色', '林知夏').fields) && !itemOf(h, '角色', '陆沉')
    && openBlocks(h).filter((x) => /字段「下一步计划」不在「角色·人物」的模板里/.test(String(x.problem || ''))).length >= 2,
    JSON.stringify(openBlocks(h).slice(-3).map((x) => x.problem)));
  check('主 AI 动态规则写明：当前动作 / 内心想法 变了才覆盖；不再出现「下一步计划」',
    /角色「当前动作」或「内心想法」变了用 ~ 角色｜名｜当前动作:…（或 内心想法:…）覆盖/.test(vNow)
    && !/下一步计划/.test(vNow), vNow.slice(-500));
  /* 旧补丁重放（v5.2.0 旧楼层 patch 存的是旧键文本 `当前状态:` / `状态:`）→ 删楼重放仍落「当前动作」，不丢不报错 */
  {
    h.ctx.chat.pop(); h.ctx.chat.pop();
    fire(h, 'message_deleted');
    const linLeg = itemOf(h, '角色', '林知夏');
    check('★ 旧键补丁（状态:… / 当前状态:…）删楼重放：回落到上一层「当前动作」，无旧字段残留',
      !!linLeg && linLeg.fields['当前动作'] === '躲在钟楼顶层，等人来接应' && !('当前状态' in linLeg.fields), JSON.stringify(linLeg && linLeg.fields));
  }

  /* v5.2.2 衣装：从玩家独有扩为所有角色（人物 / 动物）可空字段 */
  aiWrite(h, ['~ 角色｜林知夏｜衣装:黑色风衣', '~ 角色｜旺财｜衣装:红色小背心', '+ 角色｜莫莉·韦斯莱｜性别:女｜年龄:45｜性格:严厉｜种族:人类｜外貌:微胖｜衣装:碎花家居长裙｜类别:人物']);
  check('~ 可写普通人物 衣装（字段级，不动其它字段）', itemOf(h, '角色', '林知夏').fields['衣装'] === '黑色风衣' && itemOf(h, '角色', '林知夏').fields['性别'] === '女', JSON.stringify(itemOf(h, '角色', '林知夏').fields));
  check('动物也可写 衣装', itemOf(h, '角色', '旺财').fields['衣装'] === '红色小背心', JSON.stringify(itemOf(h, '角色', '旺财').fields));
  check('+ 新建人物可带 衣装（非必填，不写照样建）', itemOf(h, '角色', '莫莉·韦斯莱').fields['衣装'] === '碎花家居长裙', JSON.stringify(itemOf(h, '角色', '莫莉·韦斯莱').fields));
  aiWrite(h, ['~ 角色｜林知夏｜服装:灰色雨披']);
  check('字段别名：服装 / 穿着 → 衣装（仅角色，走 normFieldKey）', itemOf(h, '角色', '林知夏').fields['衣装'] === '灰色雨披', JSON.stringify(itemOf(h, '角色', '林知夏').fields));
  const vOutfit = injBase(h);
  check('注入：衣装按模板顺序排在 外貌 之后、补充 之前（爱好为空省略）',
    vOutfit.includes('  外貌：黑发\n  衣装：灰色雨披\n  补充：左眼角有颗泪痣，擅长短刀'), vOutfit);
  check('注入：动物 衣装 排在 补充 之前', /- 旺财\n[\s\S]*?  衣装：红色小背心\n  补充：爱追蝴蝶/.test(vOutfit), vOutfit.slice(0, 600));
}

console.log('\n=== 14. 势力组织：二级扩充 + 位置 R8（v4.0.13） ===');
{
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([
    { name: '地理环境', items: [geoSpec('北京', {}, { id: 'g1' }), geoSpec('上海', {}, { id: 'g2' })] },
  ]);
  run(h);
  aiWrite(h, ['+ 势力组织｜青藤中学｜类型:学校｜介绍:市重点中学', '+ 势力组织｜市一院｜类型:医院｜介绍:三甲医院', '+ 势力组织｜青藤俱乐部｜类型:社团｜介绍:击剑社']);
  const org = (t) => itemOf(h, '势力组织', t);
  check('新二级：类型:学校 / 类型:医院 可建', !!org('青藤中学') && org('青藤中学').sub === '学校' && !!org('市一院') && org('市一院').sub === '医院', JSON.stringify([org('青藤中学'), org('市一院')]));
  check('二级同义词：社团 → 俱乐部', !!org('青藤俱乐部') && org('青藤俱乐部').sub === '俱乐部', JSON.stringify(org('青藤俱乐部')));
  aiWrite(h, ['+ 势力组织｜黑市｜类型:秘密结社｜介绍:x']);
  check('未知二级被挡（列 13 项枚举）', !org('黑市') && fbItems(h).some((x) => /二级只能是/.test(String(x.problem || '')) && /学校/.test(String(x.problem || '')) && /俱乐部/.test(String(x.problem || ''))), JSON.stringify(fbItems(h).slice(-1)));

  aiWrite(h, ['= 青藤中学｜北京｜位置｜甲称:主校区', '= 青藤中学｜上海｜位置｜甲称:分校区', '= 市一院｜北京｜位置']);
  const placeEdges = () => ((baseOf(h).cats || []).find((c) => c.name === '人物关系') || { items: [] }).items.filter((x) => x.rel && x.rel.kind === 'place');
  check('位置：势力 → 地理，可多条（青藤中学 2 地点，市一院 1 地点）', placeEdges().length === 3 && placeEdges().some((e) => e.rel.ab === '主校区') && placeEdges().some((e) => e.rel.a === org('市一院').id && !e.rel.ab), JSON.stringify(placeEdges()));
  check('同一对（势力, 地理）限 1 条：perPair 更新标签而非重复', (() => {
    aiWrite(h, ['= 青藤中学｜北京｜位置｜甲称:总校']);
    const es = placeEdges().filter((e) => e.rel.a === org('青藤中学').id && e.rel.b === itemOf(h, '地理环境', '北京').id);
    return es.length === 1 && es[0].rel.ab === '总校';
  })());
  {
    const v = injBase(h);
    check('注入（势力端）：位置：北京（总校）、上海（分校区）', v.includes('- 青藤中学\n  介绍：市重点中学\n  位置：北京（总校）、上海（分校区）'), v);
    check('注入（地理端）：势力：青藤中学（总校）、市一院', v.includes('  势力：青藤中学（总校）、市一院'), v);
    check('注入（地理端上海）：势力：青藤中学（分校区）', v.includes('  势力：青藤中学（分校区）'), v);
  }
  aiWrite(h, ['= 上海｜市一院｜所在地｜甲称:分院']);
  check('类型别名 + 反写自动对调（= 上海｜市一院｜所在地 → 市一院 位置 上海）', placeEdges().some((e) => e.rel.a === org('市一院').id && e.rel.b === itemOf(h, '地理环境', '上海').id && e.rel.ab === '分院'), JSON.stringify(placeEdges()));
  aiWrite(h, ['= 青藤中学｜市一院｜位置']);
  check('位置两端类型不对（势力↔势力）→ 挡下', fbItems(h).some((x) => /不允许「位置」关系/.test(String(x.problem || ''))), JSON.stringify(fbItems(h).slice(-1)));
  aiWrite(h, ['- = 青藤中学｜上海｜位置']);
  check('解除：- = 青藤中学｜上海｜位置（删掉该地点，其余保留）', placeEdges().length === 3 && !placeEdges().some((e) => e.rel.a === org('青藤中学').id && e.rel.b === itemOf(h, '地理环境', '上海').id), JSON.stringify(placeEdges()));
  aiWrite(h, ['= 青藤中学｜林知夏｜位置']);
  check('位置乙端必须是地理环境（角色不行）→ 挡下', fbItems(h).some((x) => /不允许「位置」关系/.test(String(x.problem || ''))), JSON.stringify(fbItems(h).slice(-1)));
}

console.log('\n=== 15. 位置 R8 按地理树归并（v4.0.14） ===');
{
  const tree = () => [
    { name: '势力组织', items: [orgSpec('青藤中学', '学校', {}, { id: 'o1' }), orgSpec('市一院', '医院', {}, { id: 'o2' }), orgSpec('市二院', '医院', {}, { id: 'o3' })] },
    { name: '地理环境', items: [
      geoSpec('中国', {}, { id: 'g_cn' }),
      geoSpec('北京', {}, { id: 'g_bj', parent: 'g_cn' }),
      geoSpec('海淀区', {}, { id: 'g_hd', parent: 'g_bj' }),
      geoSpec('朝阳区', {}, { id: 'g_cy', parent: 'g_bj' }),
      geoSpec('上海', {}, { id: 'g_sh', parent: 'g_cn' }),
    ] },
  ];
  const h = makeHarness();
  h.meta.sjda_base = v2Seed(tree());
  run(h);
  const placeEdges = () => (((baseOf(h).cats || []).find((c) => c.name === '人物关系') || { items: [] }).items || []).filter((x) => x.rel && x.rel.kind === 'place');
  const mine = (a) => placeEdges().filter((e) => e.rel.a === a);
  const has = (a, b, label) => mine(a).some((e) => e.rel.b === b && String(e.rel.ab || '') === label);
  const trashN = () => { try { return (JSON.parse(h.meta.sjda_trash || '{}').list || []); } catch (e) { return []; } };
  const geoBlockOf = (hh) => { const m = autoOnly(hh).match(/【地理环境】\n([\s\S]*?)(?:\n\n【|$)/); return m ? m[1] : ''; };

  aiWrite(h, ['= 青藤中学｜北京｜位置｜甲称:主校区']);
  check('前置：先挂上级 北京（主校区）', has('o1', 'g_bj', '主校区') && mine('o1').length === 1, JSON.stringify(mine('o1')));
  aiWrite(h, ['= 青藤中学｜海淀区｜位置']);
  check('写时归一：后挂更具体 海淀区 → 吸收 北京，只剩 1 条且继承标签「主校区」', mine('o1').length === 1 && has('o1', 'g_hd', '主校区') && !has('o1', 'g_bj', '主校区'), JSON.stringify(mine('o1')));
  check('被吸收的祖先边进回收站（可恢复）', trashN().some((x) => x.kind === 'item' && x.catName === '人物关系' && x.item && x.item.rel && x.item.rel.kind === 'place' && x.item.rel.b === 'g_bj'), JSON.stringify(trashN().map((x) => x.catName)));
  {
    const v = autoOnly(h);
    check('注入（势力端）：位置：海淀区（主校区）', v.includes('  位置：海淀区（主校区）') && !v.includes('位置：北京'), v.slice(0, 400));
    const gb = geoBlockOf(h);
    check('注入（地理端 海淀区）：势力：青藤中学（主校区）', gb.includes('势力：青藤中学（主校区）'), gb);
    const a = gb.indexOf('- 北京（所在：'), c = gb.indexOf('- 海淀区（所在：');
    const bjSeg = (a >= 0 && c > a) ? gb.slice(a, c) : '';
    check('注入不重复：北京市条目下不再挂 青藤中学', bjSeg.length > 0 && bjSeg.indexOf('势力：') < 0, bjSeg);
  }

  aiWrite(h, ['= 市一院｜海淀区｜位置', '= 市一院｜北京｜位置']);
  check('反向（先具体后上级）：不新建祖先边，仍 1 条（海淀区）', mine('o2').length === 1 && has('o2', 'g_hd', '') && !has('o2', 'g_bj', ''), JSON.stringify(mine('o2')));

  aiWrite(h, ['= 青藤中学｜上海｜位置｜甲称:分校区']);
  check('多校区（无祖先关系）：海淀区（主校区）+ 上海（分校区）两条都留', mine('o1').length === 2 && has('o1', 'g_hd', '主校区') && has('o1', 'g_sh', '分校区'), JSON.stringify(mine('o1')));
  aiWrite(h, ['= 青藤中学｜朝阳区｜位置｜甲称:分校区']);
  check('同链标签不同（海淀区·主校区 vs 朝阳区·分校区）→ 视为两处、都保留', mine('o1').length === 3 && has('o1', 'g_hd', '主校区') && has('o1', 'g_cy', '分校区') && has('o1', 'g_sh', '分校区'), JSON.stringify(mine('o1')));

  const h2 = makeHarness();
  h2.meta.sjda_base = v2Seed(tree());
  run(h2);
  aiWrite(h2, ['= 市二院｜北京｜位置', '= 市二院｜朝阳区｜位置｜甲称:分院']);
  {
    const es = (((baseOf(h2).cats || []).find((c) => c.name === '人物关系') || { items: [] }).items || []).filter((x) => x.rel && x.rel.kind === 'place' && x.rel.a === 'o3');
    check('祖先无标签 + 后代有标签 → 两处都留（北京 + 朝阳区（分院））', es.length === 2 && es.some((e) => e.rel.b === 'g_bj' && !e.rel.ab) && es.some((e) => e.rel.b === 'g_cy' && e.rel.ab === '分院'), JSON.stringify(es));
  }

  /* 读时兜底：旧数据里已有 北京 + 海淀区 两条冗余边（未经写时归一）→ 注入 / 面板折叠为 海淀区（主校区） */
  const h3 = makeHarness();
  h3.meta.sjda_base = v2Seed([
    { name: '势力组织', items: [orgSpec('青藤中学', '学校', {}, { id: 'o1' })] },
    { name: '地理环境', items: [geoSpec('北京', {}, { id: 'g_bj' }), geoSpec('海淀区', {}, { id: 'g_hd', parent: 'g_bj' })] },
    { name: '人物关系', items: [
      { title: '青藤中学↔北京', rel: { kind: 'place', a: 'o1', b: 'g_bj', ab: '主校区' } },
      { title: '青藤中学↔海淀区', rel: { kind: 'place', a: 'o1', b: 'g_hd' } },
    ] },
  ]);
  run(h3);
  fire(h3, 'GENERATION_AFTER_COMMANDS');
  {
    const v = autoOnly(h3);
    check('旧数据读时折叠：势力端 位置：海淀区（主校区）（不出现 北京 并列）', v.includes('  位置：海淀区（主校区）') && !v.includes('位置：北京'), v.slice(0, 400));
    const gb = geoBlockOf(h3);
    const a = gb.indexOf('- 北京（所在：'), c = gb.indexOf('- 海淀区（所在：');
    const bjSeg = (a >= 0 && c > a) ? gb.slice(a, c) : '';
    check('旧数据读时折叠：地理端只在 海淀区 挂 势力：青藤中学（主校区），北京 不重复', gb.includes('势力：青藤中学（主校区）') && bjSeg.indexOf('势力：') < 0, gb);
    const n = (((baseOf(h3).cats || []).find((c) => c.name === '人物关系') || { items: [] }).items || []).filter((x) => x.rel && x.rel.kind === 'place').length;
    check('读操作非破坏：存储里仍保留 2 条边（等下次写时归一）', n === 2, String(n));
  }

  /* 补位：本轮只命中 北京（海淀区、学校都不在场）→ 北京市条目下补一行并标注具体地点 */
  const h4 = makeHarness();
  h4.meta.sjda_base = v2Seed([
    { name: '势力组织', items: [orgSpec('青藤中学', '学校', {}, { id: 'o1', trigger: ['青藤'] })] },
    { name: '地理环境', items: [
      geoSpec('北京', {}, { id: 'g_bj', trigger: ['北京'] }),
      geoSpec('海淀区', {}, { id: 'g_hd', parent: 'g_bj', trigger: ['海淀'] }),
    ] },
    { name: '人物关系', items: [{ title: '青藤中学↔海淀区', rel: { kind: 'place', a: 'o1', b: 'g_hd', ab: '主校区' } }] },
  ]);
  h4.ctx.chat.push({ is_user: true, mes: '前面是北京。' });
  run(h4);
  fire(h4, 'GENERATION_AFTER_COMMANDS');
  {
    const v = autoOnly(h4);
    check('补位：只命中北京（海淀区/学校不在场）→ 北京下挂 势力：青藤中学（海淀区·主校区）', v.includes('势力：青藤中学（海淀区·主校区）') && v.includes('- 北京') && !v.includes('- 海淀区') && !v.includes('- 青藤中学'), v);
    check('补位：势力端不在场，不产生「位置：」字段行', !v.includes('位置：海淀区'), v);
  }

  /* 地理树变更触发归一：先有 学校→北京 + 学校→海淀区（海淀区还是顶级）→ ~ 把海淀区挂到北京下 → 合并 */
  const h5 = makeHarness();
  h5.meta.sjda_base = v2Seed([
    { name: '势力组织', items: [orgSpec('青藤中学', '学校', {}, { id: 'o1' })] },
    { name: '地理环境', items: [geoSpec('北京', {}, { id: 'g_bj' }), geoSpec('海淀区', {}, { id: 'g_hd' })] },
    { name: '人物关系', items: [
      { title: '青藤中学↔北京', rel: { kind: 'place', a: 'o1', b: 'g_bj', ab: '主校区' } },
      { title: '青藤中学↔海淀区', rel: { kind: 'place', a: 'o1', b: 'g_hd', ab: '主校区' } },
    ] },
  ]);
  run(h5);
  aiWrite(h5, ['~ 地理环境｜海淀区｜上级:北京']);
  {
    const es = (((baseOf(h5).cats || []).find((c) => c.name === '人物关系') || { items: [] }).items || []).filter((x) => x.rel && x.rel.kind === 'place');
    check('地理改上级（~ 上级:北京）触发归一：两条同链同标签 → 只留 海淀区（主校区）', es.length === 1 && es[0].rel.b === 'g_hd' && es[0].rel.ab === '主校区', JSON.stringify(es));
  }
}

console.log('\n=== 16. 地理环境「位置」改可空（v4.0.15） ===');
{
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([
    { name: '地理环境', items: [geoSpec('北京', {}, { id: 'g_bj' })] },
  ]);
  run(h);
  aiWrite(h, ['+ 地理环境｜海淀区｜介绍:科教区｜上级:北京']);
  const hd = itemOf(h, '地理环境', '海淀区');
  check('只写 介绍（不写 位置）可建地理子条目', !!hd && hd.parent === itemOf(h, '地理环境', '北京').id && hd.fields['介绍'] === '科教区' && !hd.fields['位置'], JSON.stringify(hd));
  {
    const h2 = makeHarness();
    h2.meta.sjda_base = v2Seed([
      { name: '地理环境', items: [
        { title: '北京', fields: { '介绍': '首府' }, id: 'g_bj2' },
        { title: '海淀区', fields: { '介绍': '科教区' }, parent: 'g_bj2', id: 'g_hd2' },
      ] },
    ]);
    run(h2);
    fire(h2, 'GENERATION_AFTER_COMMANDS');
    const v = autoOnly(h2);
    check('注入：可空字段整行省略（海淀区条目下无「位置：」行，介绍照常）', /- 海淀区（所在：北京）\n\s+介绍：科教区/.test(v) && !/- 海淀区（所在：北京）\n\s+位置：/.test(v), v);
  }
  aiWrite(h, ['+ 地理环境｜东城区｜位置:北京中心']);
  check('缺「介绍」仍被挡（说明只缺 介绍、不要求 位置）', !itemOf(h, '地理环境', '东城区') && openBlocks(h).some((x) => /缺必填字段：介绍（/.test(String(x.problem || ''))), JSON.stringify(openBlocks(h).slice(-1)));
  aiWrite(h, ['+ 地理环境｜西城区｜位置:北京西部｜介绍:老城']);
  check('写了 位置 仍照常可用', !!itemOf(h, '地理环境', '西城区') && itemOf(h, '地理环境', '西城区').fields['位置'] === '北京西部', JSON.stringify(itemOf(h, '地理环境', '西城区')));
  aiWrite(h, ['+ 地理环境｜朝阳区｜介绍:城区']);
  check('无上级、无位置、只有介绍的顶级地理条目也可建', !!itemOf(h, '地理环境', '朝阳区') && itemOf(h, '地理环境', '朝阳区').fields['介绍'] === '城区', JSON.stringify(itemOf(h, '地理环境', '朝阳区')));
}

console.log('\n=== 17. 玩家页引擎：数据 / 注入 / AI 维护 / 回退（v5.0.0） ===');
{
  const mkPlayer = (fields, ext) => ({ title: '林知夏', player: true, fields: fields || {}, playerExt: ext || {} });
  const seed = () => v2Seed([
    { name: '角色', items: [
      mkPlayer({ '性别': '女', '年龄': '17', '种族': '人类', '外貌': '短发', '衣装': '校服', '爱好': '看书' }, {
        money: {
          base: 'c1',
          currencies: [
            { id: 'c1', name: '人民币', units: [{ name: '元', step: 1 }, { name: '角', step: 10 }, { name: '分', step: 10 }] },
            { id: 'c2', name: '金加隆', units: [{ name: '金加隆', step: 1 }, { name: '银西可', step: 17 }, { name: '铜纳特', step: 29 }] },
          ],
          accounts: [{ id: 'a1', name: '现金', cur: 'c1', balance: 32000 }, { id: 'a2', name: '钱包', cur: 'c2', balance: 1080 }],
          debts: [{ id: 'd1', creditor: '青龙会', cur: 'c1', amount: 50000, note: '赌债' }],
        },
        items: [{ id: 'pi1', name: '钥匙', qty: 2, loc: '' }, { id: 'pi2', name: '旧日记', qty: 1, loc: '家中' }],
      }),
      roleSpec('沈砚', {}, { id: 'r2' }),
      animalSpec('旺财', {}, { id: 'a_pet' }),
    ] },
    { name: '势力组织', items: [orgSpec('青龙会', '协会', {}, { id: 'o1' })] },
    { name: '地理环境', items: [geoSpec('北京', {}, { id: 'g1' })] },
    { name: '器物', items: [{ title: '青锋剑', fields: { '介绍': '一把剑' }, id: 'it1' }] },
    { name: '人物关系', items: [
      { rel: { kind: 'affil', a: 'player', b: 'o1', ab: '成员' } },
      { rel: { kind: 'role', a: 'player', b: 'r2', ab: '同学', ba: '同学' } },
      { rel: { kind: 'addr', a: 'player', b: 'g1' } },
      { rel: { kind: 'master', a: 'a_pet', b: 'player' } },
    ] },
  ]);
  const h = makeHarness();
  h.meta.sjda_base = seed();
  run(h);
  fire(h, 'GENERATION_AFTER_COMMANDS');
  const plOf = () => itemOf(h, '角色', '林知夏');
  const openProbs = () => fbItems(h).filter((x) => x.state === 'open').map((x) => String(x.problem || ''));
  {
    const v = autoOnly(h);
    check('注入：【玩家】块在 <world_auto> 最前（任何分类之前）', v.startsWith('<world_auto>\n【玩家】\n'), v.slice(0, 60));
    check('玩家头行：名称（性别·年龄·种族）｜玩家', v.includes('林知夏（女·17·人类）｜玩家'), v.slice(0, 120));
    check('玩家块含 衣装 / 所属 / 宠物 / 关系 / 常住地址', v.includes('衣装：校服') && v.includes('所属：青龙会（成员）') && v.includes('宠物：旺财') && v.includes('关系：沈砚（同学）') && v.includes('常住地址：北京'), v.slice(0, 400));
    check('金钱：元角分小数显示 + 非十进制逐级显示（2金加隆 3银西可 7铜纳特）', v.includes('现金 320.00元') && v.includes('钱包 2金加隆 3银西可 7铜纳特') && v.includes('资产合计'), v.slice(0, 500));
    check('负债单独一行（债主 + 金额 + 说明）', v.includes('负债：青龙会 500.00元（赌债）'), v.slice(0, 500));
    check('物品：随身（钥匙×2）+ 其他物品（旧日记（家中））', v.includes('物品：钥匙×2') && v.includes('其他物品：旧日记（家中）'), v.slice(0, 500));
    check('玩家维护指引在块内（~ / $ / 不可改）', v.includes('【玩家维护】') && v.includes('$ 金钱｜账户｜±金额') && v.includes('名称/性别不可改'));
    check('玩家不进【角色 · 人物】分组（不重复注入）', !/- 林知夏\n/.test(v) && v.includes('【角色 · 人物】\n- 沈砚'), v.slice(0, 600));
  }
  /* AI `~`：可改 年龄/种族/外貌/衣装/爱好/补充/当前动作；禁改 名称/性别/下一步计划；玩家无内心想法；+ / - 挡下 */
  aiWrite(h, ['~ 角色｜林知夏｜年龄:18｜衣装:风衣｜种族:精灵｜补充:左眼角有痣｜当前动作:刚换好风衣，准备出门']);
  check('~ 可改 年龄/衣装/种族/补充/当前动作（种族 v2 确认可改）', plOf().fields['年龄'] === '18' && plOf().fields['衣装'] === '风衣' && plOf().fields['种族'] === '精灵' && plOf().fields['补充'] === '左眼角有痣' && plOf().fields['当前动作'] === '刚换好风衣，准备出门', JSON.stringify(plOf().fields));
  check('【玩家】块注入 当前动作（补充之后）+ 【玩家维护】行列出当前动作（含技能/习惯/性癖，不含下一步计划）', /补充：左眼角有痣\n当前动作：刚换好风衣，准备出门/.test(autoOnly(h)) && /改年龄\/性格\/种族\/外貌\/衣装\/技能\/爱好\/习惯\/性癖\/补充\/当前动作/.test(autoOnly(h)) && !/下一步计划/.test(autoOnly(h)), autoOnly(h).slice(0, 500));
  aiWrite(h, ['~ 角色｜林知夏｜内心想法:不该被写']);
  check('★ 玩家没有「内心想法」：AI 写挡下（字段不出现、进反馈）', !('内心想法' in plOf().fields) && openProbs().some((x) => /玩家没有「内心想法」字段/.test(x)), JSON.stringify(openProbs().slice(-1)));
  aiWrite(h, ['~ 角色｜林知夏｜下一步计划:明天去钟楼']);
  check('★ 玩家写「下一步计划」同样被挡（已不是模板字段）', !('下一步计划' in plOf().fields) && openProbs().some((x) => /玩家可改：/.test(x)) && !('下一步计划' in plOf().fields), JSON.stringify(openProbs().slice(-1)));
  aiWrite(h, ['~ 角色｜林知夏｜性别:男']);
  check('~ 改「性别」被挡（进反馈，字段不变）', plOf().fields['性别'] === '女' && openProbs().some((x) => /玩家「性别」由玩家维护/.test(x)), JSON.stringify(openProbs().slice(-1)));
  aiWrite(h, ['~ 角色｜林知夏｜名称:别人']);
  check('~ 改玩家名称被挡', plOf().title === '林知夏' && openProbs().some((x) => /玩家名称由玩家自己维护/.test(x)), JSON.stringify(openProbs().slice(-1)));
  aiWrite(h, ['+ 角色｜林知夏｜年龄:20']);
  check('+ 撞玩家条目被挡（提示用 ~ / $）', openProbs().some((x) => /是玩家条目/.test(x) && /\$/.test(x)), JSON.stringify(openProbs().slice(-1)));
  aiWrite(h, ['- 角色｜林知夏']);
  check('- 删玩家条目被挡', !!plOf() && openProbs().some((x) => /玩家条目不能删除/.test(x)), JSON.stringify(openProbs().slice(-1)));
  /* `$ 金钱` */
  aiWrite(h, ['$ 金钱｜现金｜-30元']);
  check('$ 金钱：现金 -30元 → 290.00元', plOf().playerExt.money.accounts.find((a) => a.name === '现金').balance === 29000, JSON.stringify(plOf().playerExt.money.accounts));
  aiWrite(h, ['$ 金钱｜钱包｜-1银西可']);
  check('$ 金钱：非十进制扣款（1 银西可 = 29 铜纳特）→ 1080-29=1051', plOf().playerExt.money.accounts.find((a) => a.name === '钱包').balance === 1051, JSON.stringify(plOf().playerExt.money.accounts));
  aiWrite(h, ['$ 金钱｜现金｜-99999元']);
  check('$ 金钱：余额不足 → 挡下（不自动透支 / 不记负债）', plOf().playerExt.money.accounts.find((a) => a.name === '现金').balance === 29000 && openProbs().some((x) => /余额不足/.test(x)) && plOf().playerExt.money.debts.length === 1, JSON.stringify(openProbs().slice(-1)));
  aiWrite(h, ['$ 金钱｜零钱通｜+50元']);
  check('$ 金钱：账户不存在 → 挡下（不能新建账户）', openProbs().some((x) => /没有账户「零钱通」/.test(x)) && plOf().playerExt.money.accounts.length === 2, JSON.stringify(openProbs().slice(-1)));
  aiWrite(h, ['$ 金钱｜现金｜+2金加隆']);
  check('$ 金钱：单位不属于该账户币种 → 挡下', openProbs().some((x) => /金额写不对/.test(x)), JSON.stringify(openProbs().slice(-1)));
  /* `$ 负债` */
  aiWrite(h, ['$ 负债｜青龙会｜+200元｜说明:加注']);
  check('$ 负债：同债主累加（500+200=700元，说明更新）', (() => { const d = plOf().playerExt.money.debts.find((x) => x.creditor === '青龙会'); return d && d.amount === 70000 && d.note === '加注'; })(), JSON.stringify(plOf().playerExt.money.debts));
  aiWrite(h, ['$ 负债｜张三｜+100元']);
  check('$ 负债：新增债主（多债主分别记）', plOf().playerExt.money.debts.some((x) => x.creditor === '张三' && x.amount === 10000), JSON.stringify(plOf().playerExt.money.debts));
  aiWrite(h, ['$ 负债｜张三｜-100元']);
  check('$ 负债：还清后删除该条', !plOf().playerExt.money.debts.some((x) => x.creditor === '张三') && plOf().playerExt.money.debts.length === 1, JSON.stringify(plOf().playerExt.money.debts));
  aiWrite(h, ['$ 负债｜青龙会｜-800元']);
  check('$ 负债：还款超过欠款 → 挡下', plOf().playerExt.money.debts.find((x) => x.creditor === '青龙会').amount === 70000 && openProbs().some((x) => /还款超过欠款/.test(x)), JSON.stringify(openProbs().slice(-1)));
  aiWrite(h, ['$ 负债｜钱庄｜+5金加隆']);
  check('$ 负债：按金额单位推断币种（金加隆 5 = 2465 铜纳特）', (() => { const d = plOf().playerExt.money.debts.find((x) => x.creditor === '钱庄'); return d && d.cur === 'c2' && d.amount === 2465; })(), JSON.stringify(plOf().playerExt.money.debts));
  /* `$ 物品` */
  aiWrite(h, ['$ 物品｜+ 钥匙｜随身｜数量:1', '$ 物品｜+ 青锋剑｜随身｜器物:青锋剑']);
  check('$ 物品：同名同位置累加数量（钥匙×3）；新增并关联器物', (() => { const its = plOf().playerExt.items; const k = its.find((x) => x.name === '钥匙'); const s = its.find((x) => x.name === '青锋剑'); return k && k.qty === 3 && s && s.relic === 'it1' && !s.loc; })(), JSON.stringify(plOf().playerExt.items));
  aiWrite(h, ['$ 物品｜- 钥匙｜数量:2']);
  check('$ 物品：扣减数量（3-2=1）', plOf().playerExt.items.find((x) => x.name === '钥匙').qty === 1, JSON.stringify(plOf().playerExt.items));
  aiWrite(h, ['$ 物品｜~ 钥匙｜数量:2｜位置:储物戒']);
  {
    const k = plOf().playerExt.items.find((x) => x.name === '钥匙');
    check('$ 物品：~ 改数量与位置（移到「储物戒」）', k && k.qty === 2 && k.loc === '储物戒', JSON.stringify(plOf().playerExt.items));
  }
  aiWrite(h, ['$ 物品｜- 旧日记｜数量:1']);
  check('$ 物品：扣到 0 删除（旧日记）', !plOf().playerExt.items.some((x) => x.name === '旧日记'), JSON.stringify(plOf().playerExt.items));
  aiWrite(h, ['$ 物品｜+ 假剑｜随身｜器物:不存在']);
  check('$ 物品：关联器物不存在 → 挡下', openProbs().some((x) => /找不到器物「不存在」/.test(x)) && !plOf().playerExt.items.some((x) => x.name === '假剑'), JSON.stringify(openProbs().slice(-1)));
  aiWrite(h, ['$ 物品｜~ 不存在｜位置:家中']);
  check('$ 物品：改不存在的物品 → 挡下', openProbs().some((x) => /没有物品「不存在」/.test(x)), JSON.stringify(openProbs().slice(-1)));
  {
    const v = autoOnly(h);
    check('注入更新：年龄/衣装/种族 + 其他物品（钥匙×2 在储物戒）+ 负债两笔', v.includes('林知夏（女·18·精灵）｜玩家') && v.includes('衣装：风衣') && v.includes('钥匙×2（储物戒）') && v.includes('负债：青龙会 700.00元（加注）、钱庄 5金加隆'), v.slice(0, 800));
  }
  /* 重放同构：上面的多次 aiWrite 每次都「重放到本层之前」再应用，若 `$` / `~` 重放不一致，余额/数量会漂移 —— 断言汇总值 */
  check('重放同构（多轮 aiWrite 后余额/数量未漂移）', plOf().playerExt.money.accounts.find((a) => a.name === '现金').balance === 29000 && plOf().playerExt.items.find((x) => x.name === '钥匙').qty === 2, JSON.stringify({ a: plOf().playerExt.money.accounts, it: plOf().playerExt.items }));

  /* 多币种折算（美元汇率 7.2 → 基准人民币） */
  const h2 = makeHarness();
  h2.meta.sjda_base = v2Seed([
    { name: '角色', items: [mkPlayer({ '性别': '男', '年龄': '25', '种族': '人类', '外貌': '高' }, {
      money: {
        base: 'c1',
        currencies: [
          { id: 'c1', name: '人民币', units: [{ name: '元', step: 1 }, { name: '角', step: 10 }, { name: '分', step: 10 }] },
          { id: 'c2', name: '美元', symbol: '$', rate: 7.2, units: [{ name: '美元', step: 1 }, { name: '美分', step: 100 }] },
        ],
        accounts: [{ id: 'a1', name: '现金', cur: 'c1', balance: 32000 }, { id: 'a2', name: '银行卡', cur: 'c2', balance: 10000 }],
        debts: [{ id: 'd1', creditor: '房东', cur: 'c2', amount: 5000 }],
      },
      items: [],
    })] },
  ]);
  run(h2);
  fire(h2, 'GENERATION_AFTER_COMMANDS');
  {
    const v = autoOnly(h2);
    check('多币种：账户按各自币种显示（320.00元 / 100.00美元）+ 资产合计折算基准（1040.00元）', v.includes('现金 320.00元') && v.includes('银行卡 100.00美元') && v.includes('资产合计 1040.00元'), v.slice(0, 400));
    check('多币种：负债按原币种显示（50.00美元）+ 负债合计折算（360.00元）', v.includes('负债：房东 50.00美元（负债合计 360.00元）'), v.slice(0, 400));
  }
  h2.ctx.chat.push({ is_user: false, mes: '正文。\n<world_edit>\n$ 金钱｜银行卡｜-12.50美元\n</world_edit>' });
  fire(h2, 'message_received');
  check('十进制外币带小数扣款（100.00 - 12.50 = 87.50 美元）', itemOf(h2, '角色', '林知夏').playerExt.money.accounts.find((a) => a.name === '银行卡').balance === 8750 && autoOnly(h2).includes('银行卡 87.50美元'), JSON.stringify(itemOf(h2, '角色', '林知夏').playerExt.money.accounts));

  /* v5.0.0 修：玩家默认名存 <user> 宏 —— 注入时由 ST 换成当前用户角色名；AI 写真名 / 宏 / 「玩家」都认 */
  const h3 = makeHarness();
  h3.ctx.name1 = '林知夏';
  h3.meta.sjda_base = v2Seed([
    { name: '角色', items: [
      { title: '<user>', player: true, fields: { '性别': '女', '年龄': '17', '种族': '人类', '外貌': '短发' }, playerExt: {} },
      roleSpec('沈砚', {}, { id: 'r2' }),
    ] },
    { name: '地理环境', items: [geoSpec('北京', {}, { id: 'g1' })] },
  ]);
  run(h3);
  fire(h3, 'GENERATION_AFTER_COMMANDS');
  const relsOf = (hh) => ((baseOf(hh).cats || []).find((c) => c.name === '人物关系') || { items: [] }).items || [];
  {
    const v = autoOnly(h3);
    check('玩家名 <user>：注入时换成当前用户角色名（头行 + 维护指引示例名）', v.includes('林知夏（女·17·人类）｜玩家') && v.includes('~ 角色｜林知夏｜字段:值') && !v.includes('<user>'), v.slice(0, 300));
  }
  aiWrite(h3, ['~ 角色｜林知夏｜年龄:18']);
  check('AI 写解析后的真名（林知夏）能改到 <user> 玩家', itemOf(h3, '角色', '<user>').fields['年龄'] === '18', JSON.stringify(itemOf(h3, '角色', '<user>').fields));
  aiWrite(h3, ['~ 角色｜<user>｜衣装:风衣']);
  check('AI 照抄宏名（<user>）也能改', itemOf(h3, '角色', '<user>').fields['衣装'] === '风衣', JSON.stringify(itemOf(h3, '角色', '<user>').fields));
  aiWrite(h3, ['~ 角色｜玩家｜爱好:跑步']);
  check('AI 写「玩家」别名也能改', itemOf(h3, '角色', '<user>').fields['爱好'] === '跑步', JSON.stringify(itemOf(h3, '角色', '<user>').fields));
  aiWrite(h3, ['= 沈砚｜林知夏｜甲称:同学']);
  check('关系端点写解析后的真名 → 绑到玩家条目 id（player）', relsOf(h3).some((e) => e.rel && e.rel.kind === 'role' && ((e.rel.a === 'player' && e.rel.b === 'r2') || (e.rel.b === 'player' && e.rel.a === 'r2'))), JSON.stringify(relsOf(h3)));
  aiWrite(h3, ['= <user>｜北京｜常住地址']);
  check('关系端点写宏名 <user>（含 >）不被当地理路径 → 绑到玩家（常住地址 北京）', relsOf(h3).some((e) => e.rel && e.rel.kind === 'addr' && e.rel.a === 'player' && e.rel.b === 'g1'), JSON.stringify(relsOf(h3)));
  aiWrite(h3, ['+ 角色｜林知夏｜年龄:99']);
  check('+ 用真名撞玩家条目仍挡下', openBlocks(h3).some((x) => /是玩家条目/.test(String(x.problem || ''))), JSON.stringify(openBlocks(h3).slice(-1)));
  aiWrite(h3, ['- 角色｜林知夏']);
  check('- 用真名删玩家条目仍挡下', !!itemOf(h3, '角色', '<user>') && openBlocks(h3).some((x) => /玩家条目不能删除/.test(String(x.problem || ''))), JSON.stringify(openBlocks(h3).slice(-1)));
  /* 玩家改成自定义名后：只认自定义名（不再把 persona 名当别名） */
  const h5 = makeHarness();
  h5.ctx.name1 = '林知夏';
  h5.meta.sjda_base = v2Seed([{ name: '角色', items: [{ title: '林夏', player: true, fields: { '性别': '女' }, playerExt: {} }, roleSpec('林知夏', {}, { id: 'r9' })] }]);
  run(h5);
  fire(h5, 'GENERATION_AFTER_COMMANDS');
  aiWrite(h5, ['~ 角色｜林知夏｜年龄:30']);
  check('玩家自定义名后：AI 写 persona 同名改的是同名角色，不是玩家', itemOf(h5, '角色', '林夏').fields['年龄'] == null && itemOf(h5, '角色', '林知夏').fields['年龄'] === '30', JSON.stringify(itemOf(h5, '角色', '林知夏').fields));
  /* 旧默认名「玩家」读取时迁移成 <user> 宏 */
  const h4 = makeHarness();
  h4.ctx.name1 = '林知夏';
  h4.meta.sjda_base = JSON.stringify({ v: 2, cats: [{ id: 'c5', name: '角色', items: [{ id: 'player', title: '玩家', sub: '人物', player: true, fields: { '性别': '女' }, playerExt: {} }] }] });
  run(h4);
  fire(h4, 'GENERATION_AFTER_COMMANDS');
  check('旧默认名「玩家」→ 读取时迁移为 <user> 宏并按角色名注入', autoOnly(h4).includes('林知夏（女）｜玩家') && !autoOnly(h4).includes('<user>'), autoOnly(h4).slice(0, 120));
  aiWrite(h4, ['~ 角色｜林知夏｜年龄:18']);
  check('迁移后的 <user> 标题落盘（写一次后存储为 <user> 而非「玩家」）', !!itemOf(h4, '角色', '<user>') && itemOf(h4, '角色', '<user>').fields['年龄'] === '18', JSON.stringify(catOf(h4, '角色').items));

  /* 无玩家：注入与旧流程一致；`$` 被挡 */
  const h0 = makeHarness();
  h0.meta.sjda_base = v2Seed([{ name: '世界规则', items: [{ title: '宵禁', fields: { '适用范围': '全城', '规则内容': '入夜后不得上街。' }, id: 'w1' }] }]);
  run(h0);
  aiWrite(h0, ['$ 金钱｜现金｜-10元']);
  fire(h0, 'GENERATION_AFTER_COMMANDS');
  {
    const v = autoOnly(h0);
    check('无玩家：不注入【玩家】块，只有设定正文', !v.includes('【玩家】') && v.includes('【世界规则】'), v.slice(0, 200));
    check('无玩家：$ 行被挡（提示先创建玩家）', openProbs().some((x) => /还没有玩家/.test(x)) || fbItems(h0).filter((x) => x.state === 'open').some((x) => /还没有玩家/.test(String(x.problem || ''))), JSON.stringify(fbItems(h0).filter((x) => x.state === 'open').slice(-1)));
  }
}

console.log('\n=== 18. 改条目名：关系名称 / 关系型字段 / 玩家块 / 负债 / 触发词全链路跟着变（v5.0.0） ===');
{
  const h = makeHarness();
  h.ctx.name1 = '白鹭';
  h.meta.sjda_base = v2Seed([
    { name: '角色', items: [
      { title: '<user>', player: true, fields: { '性别': '女', '年龄': '17', '种族': '人类' }, playerExt: {
        money: {
          base: 'c1',
          currencies: [{ id: 'c1', name: '人民币', units: [{ name: '元', step: 1 }, { name: '角', step: 10 }, { name: '分', step: 10 }] }],
          accounts: [{ id: 'a1', name: '现金', cur: 'c1', balance: 10000 }],
          debts: [],
        },
        items: [],
      } },
      roleSpec('陈墨', { '性别': '女', '年龄': '18', '种族': '人类', '外貌': '黑发' }, { id: 'r1', trigger: ['陈墨', '墨哥'] }),
      roleSpec('沈砚', { '性别': '男', '年龄': '20', '种族': '人类', '外貌': '高' }, { id: 'r2' }),
      animalSpec('旺财', {}, { id: 'a1' }),
    ] },
    { name: '势力组织', items: [orgSpec('青龙会', '宗门帮派', { '介绍': '本地帮会' }, { id: 'o1' })] },
    { name: '地理环境', items: [geoSpec('北京', { '介绍': '一座古城' }, { id: 'g1', trigger: ['北京'] })] },
    { name: '器物', items: [{ title: '青锋剑', fields: { '介绍': '一把剑' }, id: 'it1' }] },
    { name: '历史', items: [{ title: '三年前的大火', fields: { '历史内容': '一场大火' }, id: 'hi1' }] },
    { name: '人物关系', items: [
      { rel: { kind: 'role', a: 'r1', b: 'r2', ab: '同学', ba: '朋友' } },
      { rel: { kind: 'affil', a: 'r1', b: 'o1', ab: '成员' } },
      { rel: { kind: 'own', a: 'it1', b: 'r1' } },
      { rel: { kind: 'master', a: 'a1', b: 'r1' } },
      { rel: { kind: 'addr', a: 'r1', b: 'g1' } },
      { rel: { kind: 'about', a: 'hi1', b: 'r1' } },
      { rel: { kind: 'about', a: 'hi1', b: 'g1' } },
      { rel: { kind: 'affil', a: 'player', b: 'o1', ab: '学生' } },
    ] },
  ]);
  run(h);
  fire(h, 'GENERATION_AFTER_COMMANDS');
  const pOf = () => itemOf(h, '角色', '<user>');
  aiWrite(h, ['$ 负债｜青龙会｜+500元｜说明:赌债']);
  check('$ 负债 新债主能对上条目 → 自动挂 ref（之后改条目名跟着变）', pOf().playerExt.money.debts[0].ref === 'o1', JSON.stringify(pOf().playerExt.money.debts));
  /* 改角色名（AI ~ 标题:） */
  aiWrite(h, ['~ 角色｜陈墨｜标题:陈默']);
  {
    const it = itemOf(h, '角色', '陈默');
    check('AI 改条目名：标题更新、id 不变、旧名不复存在', !!it && it.id === 'r1' && !itemOf(h, '角色', '陈墨'), JSON.stringify(catOf(h, '角色').items.map((x) => [x.id, x.title])));
    check('触发词里等于旧名的词跟着改（陈默 / 墨哥 保留）', JSON.stringify(it.trigger) === JSON.stringify(['陈默', '墨哥']), JSON.stringify(it.trigger));
    const v = autoOnly(h);
    check('注入：角色关系两端名称都替换（陈默（同学）/ 沈砚（朋友））', v.includes('陈默（同学）') && v.includes('沈砚（朋友）') && !v.includes('陈墨'), v.slice(0, 900));
    check('注入：势力端 主要成员：陈默（成员）', v.includes('主要成员：陈默（成员）'), v.slice(0, 900));
    check('注入：器物端 属于：陈默', v.includes('属于：陈默'), v.slice(0, 900));
    check('注入：动物端 主人：陈默', v.includes('主人：陈默'), v.slice(0, 900));
    check('注入：历史端 关联人物：陈默', v.includes('关联人物：陈默'), v.slice(0, 900));
  }
  /* 改地理名 */
  aiWrite(h, ['~ 地理环境｜北京｜标题:燕京']);
  {
    const v = autoOnly(h);
    check('地理改名 北京→燕京：常住地址 / 历史关联地理 跟着变，触发词跟着变', v.includes('常住地址：燕京') && v.includes('关联地理环境：燕京') && !v.includes('北京') && JSON.stringify(itemOf(h, '地理环境', '燕京').trigger) === JSON.stringify(['燕京']), v.slice(0, 900));
  }
  /* 改另一方角色名 */
  aiWrite(h, ['~ 角色｜沈砚｜标题:沈言']);
  check('角色改名 沈砚→沈言：陈默端关系显示 沈言（朋友）', autoOnly(h).includes('沈言（朋友）') && !autoOnly(h).includes('沈砚'), autoOnly(h).slice(0, 900));
  /* 改势力名 → 玩家块 所属 + 负债（ref）跟着变；$ 负债 用新名 / 旧名都能对上 */
  aiWrite(h, ['~ 势力组织｜青龙会｜标题:青藤会']);
  {
    const v = autoOnly(h);
    check('势力改名 青龙会→青藤会：玩家块 所属：青藤会（学生）+ 负债：青藤会 500.00元（赌债）', v.includes('所属：青藤会（学生）') && v.includes('负债：青藤会 500.00元（赌债）') && !v.includes('青龙会'), v.slice(0, 400));
  }
  aiWrite(h, ['$ 负债｜青藤会｜-100元']);
  check('$ 负债 用改名后的新名还款 → 对得上（挂 ref 的负债按条目现名匹配）', pOf().playerExt.money.debts[0].amount === 40000, JSON.stringify(pOf().playerExt.money.debts));
  aiWrite(h, ['$ 负债｜青龙会｜-50元']);
  check('$ 负债 用旧名也能对上同一笔（存储的 creditor 文本兜底）', pOf().playerExt.money.debts[0].amount === 35000, JSON.stringify(pOf().playerExt.money.debts));
  /* 旧名不再能定位条目；新名能 */
  aiWrite(h, ['~ 角色｜陈墨｜年龄:99']);
  check('改名后旧名定位不到条目（不会误改）', itemOf(h, '角色', '陈默').fields['年龄'] === '18' && openBlocks(h).some((x) => /找不到/.test(String(x.problem || ''))), JSON.stringify(openBlocks(h).slice(-1)));
}

console.log('\n=== 19. 占位值保护：AI 不能用「不详」覆盖已有明确值（v5.0.0 修） ===');
{
  const h = makeHarness();
  h.ctx.name1 = '白鹭';
  h.meta.sjda_base = v2Seed([
    { name: '角色', items: [
      { title: '<user>', player: true, fields: { '性别': '女', '年龄': '17', '种族': '人类' }, playerExt: {} },
      roleSpec('姚曦', { '性别': '女', '年龄': '34', '性格': '从容温和', '种族': '人类', '外貌': '深栗色长发' }, { id: 'y1' }),
      roleSpec('无名氏', { '性别': '男', '年龄': '不详', '性格': '不详', '种族': '人类', '外貌': '不详' }, { id: 'n1' }),
    ] },
  ]);
  run(h);
  fire(h, 'GENERATION_AFTER_COMMANDS');
  const yao = () => itemOf(h, '角色', '姚曦');
  const probs = () => openBlocks(h).map((x) => String(x.problem || ''));
  aiWrite(h, ['~ 角色｜姚曦｜年龄:不详']);
  check('~ 用「不详」覆盖明确年龄 34 → 挡下（年龄仍是 34，不进反馈之外不改数据）', yao().fields['年龄'] === '34' && probs().some((x) => /已有明确值「34」/.test(x) && /不能用「不详」覆盖/.test(x)), JSON.stringify({ f: yao().fields, p: probs().slice(-1) }));
  aiWrite(h, ['+ 角色｜姚曦｜性别:女｜年龄:不详｜性格:换一个｜种族:人类｜外貌:换一个']);
  check('+ 撞同名整条写回含「年龄:不详」→ 合并被挡（年龄 34 / 性格与原外貌都不动）', yao().fields['年龄'] === '34' && yao().fields['性格'] === '从容温和' && yao().fields['外貌'] === '深栗色长发' && probs().some((x) => /合并被挡/.test(x) && /已有明确值「34」/.test(x)), JSON.stringify({ f: yao().fields, p: probs().slice(-1) }));
  aiWrite(h, ['+ 角色｜姚曦｜性别:女｜年龄:34｜性格:更沉稳｜种族:人类｜外貌:新描写']);
  check('+ 撞同名写回的值与现值一致（年龄 34 相同）+ 其余明确值更新 → 允许并按字段合并', yao().fields['年龄'] === '34' && yao().fields['性格'] === '更沉稳' && yao().fields['外貌'] === '新描写' && (catOf(h, '角色').items || []).filter((x) => x && !x.rel && x.title === '姚曦').length === 1, JSON.stringify(yao().fields));
  aiWrite(h, ['~ 角色｜姚曦｜年龄:35']);
  check('~ 明确值 → 明确值（34→35）→ 允许', yao().fields['年龄'] === '35', JSON.stringify(yao().fields));
  aiWrite(h, ['~ 角色｜姚曦｜年龄:未知']);
  check('~ 用「未知」覆盖明确值同样挡下', yao().fields['年龄'] === '35' && probs().some((x) => /不能用「未知」覆盖/.test(x)), JSON.stringify(probs().slice(-1)));
  aiWrite(h, ['~ 角色｜无名氏｜年龄:不详']);
  check('原本就是「不详」的字段再写「不详」→ 不挡（无明确值可丢）', itemOf(h, '角色', '无名氏').fields['年龄'] === '不详');
  aiWrite(h, ['~ 角色｜<user>｜年龄:不详']);
  check('玩家字段：~ 用「不详」覆盖明确年龄 17 → 挡下（仍是 17）', itemOf(h, '角色', '<user>').fields['年龄'] === '17' && probs().some((x) => /已有明确值「17」/.test(x) && /不能用「不详」覆盖/.test(x)), JSON.stringify(probs().slice(-1)));
  const v = injBase(h);
  check('动态规则写明：正文写明的照抄 / 不许用「不详」盖掉已有值 / + 只新建、改已有用 ~', /正文写明的照抄/.test(v) && /不许用「不详」盖掉已有值/.test(v) && /\+ 只新建，改已有用 ~/.test(v), v.slice(-500));
}

console.log('\n=== 20. 自动整理（副 API）：只改关系与触发词 / 禁整 / 理由 / 撤销 / 重放 / 调度（v5.1.0） ===');
{
  const noOf = (prompt, needle) => {
    const line = String(prompt).split('\n').find((l) => /^\[i\d+\]/.test(l) && l.includes(needle));
    return line ? line.match(/^\[(i\d+)\]/)[1] : '';
  };
  const ridOf = (prompt, needle) => {
    const line = String(prompt).split('\n').find((l) => /^r\d+｜/.test(l) && l.includes(needle));
    return line ? line.match(/^(r\d+)｜/)[1] : '';
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const seedBase = () => v2Seed([
    { name: '角色', items: [
      { ...roleSpec('姚曦', { 性别: '女', 年龄: '34', 性格: '从容', 种族: '人类', 外貌: '长发' }), id: 'c1', trigger: ['姚曦'] },
      { ...roleSpec('林洋', { 性别: '男', 年龄: '17', 性格: '活泼', 种族: '人类', 外貌: '短发' }), id: 'c2', trigger: ['林洋'] },
      { ...roleSpec('<user>', { 性别: '女', 年龄: '17', 性格: '', 种族: '人类', 外貌: '短发' }), id: 'player', player: true, playerExt: {} },
    ] },
    { name: '历史', items: [{ id: 'h1', title: '火灾', trigger: ['旧宅'], fields: { 历史内容: '三年前的火灾' } }] },
    { name: '地理环境', items: [geoSpec('北京', { 位置: '北方', 介绍: '首都' }, { id: 'g1', trigger: ['北京'] })] },
    { name: '势力组织', items: [orgSpec('青龙会', '宗门帮派', { 介绍: '帮派' }, { id: 'o1', trigger: ['青龙会'], orgLock: true })] },
    { name: '人物关系', items: [
      { id: 'rel1', title: '姚曦 · 林洋', rel: { kind: 'role', a: 'c1', b: 'c2', ab: '母亲', ba: '儿子' } },
      { id: 'rel2', title: '林洋 · 北京', rel: { kind: 'addr', a: 'c2', b: 'g1' } },
    ] },
  ]);
  const mkOrg = () => {
    const h = makeHarness();
    run(h);
    h.ctx.chat = [{ is_user: true, mes: '开始' }, { is_user: false, mes: '第一轮正文。' }];
    h.meta.sjda_base = seedBase();
    fire(h, 'GENERATION_AFTER_COMMANDS');
    return h;
  };
  const relsNow = (h) => (catOf(h, '人物关系').items || []).map((x) => ({ id: x.id, k: x.rel.kind, a: x.rel.a, b: x.rel.b, ab: x.rel.ab || '', ba: x.rel.ba || '' }));
  const mockGood = (prompt) => {
    const iYX = noOf(prompt, '姚曦'), iPL = noOf(prompt, '<user>'), iQS = noOf(prompt, '青龙会'), iH = noOf(prompt, '火灾'), iBJ = noOf(prompt, '北京');
    const rRole = ridOf(prompt, '角色关系'), rAddr = ridOf(prompt, '常住地址');
    return '```json\n' + JSON.stringify({
      triggers: [
        { item: iYX, op: 'add', words: ['姚姨', '姚姨'], why: '正文常称姚姨' },
        { item: iQS, op: 'add', words: ['青帮'], why: '应被挡：禁整' },
        { item: iPL, op: 'add', words: ['阿明'], why: '应被挡：玩家' },
        { item: iH, op: 'add', words: ['姚曦'], why: '应被挡：别的条目标题' },
      ],
      relations: [
        { op: 'add', kind: 'about', a: iH, b: iYX, why: '历史条目提到姚曦' },
        { op: 'add', kind: 'about', a: iH, b: iPL, why: '历史条目提到玩家（关系可整理）' },
        { op: 'update', rid: rRole, ab: '妈妈', ba: '儿子', why: '按正文更正称谓' },
        { op: 'remove', rid: rAddr, why: '旧地址已不住那里' },
        { op: 'add', kind: 'about', a: iQS, b: iBJ, why: '应被拒：端点禁整' },
        { op: 'add', kind: 'about', a: iH, b: 'i99', why: '应被拒：编号不存在' },
      ],
    }) + '\n```';
  };

  /* A. 手动整理：合法改动落地 + 越界被挡 + 理由记录 */
  const h = mkOrg();
  let promptSeen = '';
  h.ctx.generateRaw = async ({ prompt }) => { promptSeen = prompt; return mockGood(prompt); };
  const r1 = await h.win.__sjdaOrgNow();
  check('手动整理：返回 ok 且已应用（触发器与关系都有改动）', r1 && r1.ok === true && r1.applied === true && r1.batch.triggers.length === 1 && r1.batch.rels.length === 4, JSON.stringify(r1 && r1.batch && r1.batch.summary));
  check('触发词追加成功：姚曦 → 姚曦、姚姨（去重）', JSON.stringify(itemOf(h, '角色', '姚曦').trigger) === JSON.stringify(['姚曦', '姚姨']), JSON.stringify(itemOf(h, '角色', '姚曦').trigger));
  check('禁整条目（青龙会 orgLock）触发词不动', JSON.stringify(itemOf(h, '势力组织', '青龙会').trigger) === JSON.stringify(['青龙会']) && itemOf(h, '势力组织', '青龙会').orgLock === true);
  check('玩家条目触发词不动（本身常驻）', itemOf(h, '角色', '<user>').trigger === undefined);
  check('触发词撞别的条目标题被挡（火灾 没加上「姚曦」）', JSON.stringify(itemOf(h, '历史', '火灾').trigger) === JSON.stringify(['旧宅']), JSON.stringify(itemOf(h, '历史', '火灾').trigger));
  {
    const rs = relsNow(h);
    check('关系新增：历史→姚曦 关联、历史→玩家 关联（玩家作端点的关系可整理）', rs.some((x) => x.k === 'about' && x.a === 'h1' && x.b === 'c1') && rs.some((x) => x.k === 'about' && x.a === 'h1' && x.b === 'player'), JSON.stringify(rs));
    check('关系修改：角色关系称谓 母亲/儿子 → 妈妈/儿子（id 不变）', rs.some((x) => x.id === 'rel1' && x.ab === '妈妈' && x.ba === '儿子'), JSON.stringify(rs));
    check('关系删除：常住地址 rel2 已删', !rs.some((x) => x.id === 'rel2'), JSON.stringify(rs));
    check('禁整端点 / 不存在编号的关系操作被挡（没有多出别的边）', rs.length === 3, JSON.stringify(rs));
  }
  check('越界操作被挡理由已记录（禁整 / 玩家 / 别的标题 / 端点禁整 / 编号不存在）',
    r1.batch.dropped.some((x) => /禁止整理/.test(x)) && r1.batch.dropped.some((x) => /玩家/.test(x))
    && r1.batch.dropped.some((x) => /别的条目标题/.test(x)) && r1.batch.dropped.some((x) => /端点编号不存在/.test(x)),
    JSON.stringify(r1.batch.dropped));
  check('每条改动带理由（why）并随批次保存', r1.batch.triggers[0].why === '正文常称姚姨' && r1.batch.rels.some((c) => c.why === '历史条目提到姚曦') && r1.batch.rels.some((c) => c.why === '旧地址已不住那里'));
  {
    const o = JSON.parse(h.meta.sjda_ops || '{}');
    check('sjda_ops.org 记了 1 批（可撤销）且 orgState 推进到当前楼层数', Array.isArray(o.org) && o.org.length === 1 && o.orgState && o.orgState.n === h.ctx.chat.length, JSON.stringify({ org: (o.org || []).length, st: o.orgState }));
    check('目录提示词：含条目编号 + 玩家标注 + 禁整标注 + 现有关联编号', /\[i\d+\] 角色·人物｜姚曦/.test(promptSeen) && /玩家（常驻，可改 年龄\/性格\/种族\/外貌\/衣装\/爱好\/习惯\/性癖\/补充\/当前动作；没有内心想法；触发词不动；关系可整理；金钱\/物品\/负债用 \$ 行）/.test(promptSeen) && /禁整/.test(promptSeen) && /^r\d+｜角色关系/m.test(promptSeen), promptSeen.slice(0, 300));
  }

  /* B. 撤销最近一次：触发词与关系都回到整理前 */
  {
    const u = h.win.__sjdaOrgUndo();
    const rs = relsNow(h);
    check('撤销成功：恢复 5 处、0 跳过', u && u.ok === true && u.undone === 5 && u.skipped === 0, JSON.stringify(u));
    check('撤销后触发词回滚（姚曦 → 姚曦）', JSON.stringify(itemOf(h, '角色', '姚曦').trigger) === JSON.stringify(['姚曦']));
    check('撤销后关系回滚（角色关系 母亲/儿子 复原、常住地址 rel2 回来、about 边消失）',
      rs.some((x) => x.id === 'rel1' && x.ab === '母亲' && x.ba === '儿子') && rs.some((x) => x.id === 'rel2') && rs.length === 2, JSON.stringify(rs));
    check('撤销后 sjda_ops.org 清空', (JSON.parse(h.meta.sjda_ops || '{}').org || []).length === 0);
  }

  /* C. 再整理一次 → AI 楼层写入 → 删楼回退：楼层可回退、整理结果仍在（重放 = 基线→补丁→整理） */
  {
    await h.win.__sjdaOrgNow();
    aiWrite(h, ['~ 角色｜姚曦｜年龄:35']);
    check('整理后再 AI 写楼层：年龄 34→35，整理结果（姚姨 / 3 条关系）仍在', itemOf(h, '角色', '姚曦').fields['年龄'] === '35' && JSON.stringify(itemOf(h, '角色', '姚曦').trigger) === JSON.stringify(['姚曦', '姚姨']) && relsNow(h).length === 3, JSON.stringify({ age: itemOf(h, '角色', '姚曦').fields['年龄'], tr: itemOf(h, '角色', '姚曦').trigger, n: relsNow(h).length }));
    h.ctx.chat.pop();
    fire(h, 'message_deleted');
    check('删楼回退：年龄回到 34，整理结果仍在（重放时套用 sjda_ops.org）', itemOf(h, '角色', '姚曦').fields['年龄'] === '34' && JSON.stringify(itemOf(h, '角色', '姚曦').trigger) === JSON.stringify(['姚曦', '姚姨']) && relsNow(h).length === 3, JSON.stringify({ age: itemOf(h, '角色', '姚曦').fields['年龄'], tr: itemOf(h, '角色', '姚曦').trigger, n: relsNow(h).length }));
  }

  /* D. 手动改动推进基线（weMarkBasis）→ 批次封存进 orgLog（只读），不再可撤销、也不再被重放覆盖 */
  {
    const h2 = mkOrg(); // 干净 harness：先整理，再走 MESSAGE_RECEIVED 触发 weAdoptExternal
    h2.ctx.generateRaw = async ({ prompt }) => mockGood(prompt);
    await h2.win.__sjdaOrgNow();
    const before = (JSON.parse(h2.meta.sjda_ops || '{}').org || []).length;
    const b = JSON.parse(h2.meta.sjda_base);
    b.cats.find((c) => c.name === '角色').items.find((x) => x.title === '姚曦').fields['外貌'] = '换了发型';
    h2.meta.sjda_base = JSON.stringify(b);
    h2.ctx.chat.push({ is_user: false, mes: '正文。' });
    fire(h2, 'message_received');
    const o2 = JSON.parse(h2.meta.sjda_ops || '{}');
    check('外部改写触发 weAdoptExternal → 以当前设定为新基线并封存活跃整理批次进 orgLog', before === 1 && (o2.org || []).length === 0 && (o2.orgLog || []).length === 1, JSON.stringify({ before, org: (o2.org || []).length, log: (o2.orgLog || []).length }));
    check('封存后重放不再二次套用整理（手改的「换了发型」与整理结果都保留正确）', itemOf(h2, '角色', '姚曦').fields['外貌'] === '换了发型' && JSON.stringify(itemOf(h2, '角色', '姚曦').trigger) === JSON.stringify(['姚曦', '姚姨']), JSON.stringify({ f: itemOf(h2, '角色', '姚曦').fields['外貌'], tr: itemOf(h2, '角色', '姚曦').trigger }));
    const u2 = h2.win.__sjdaOrgUndo();
    check('封存后不能再撤销（org 空 → 返回 ok:false）', u2 && u2.ok === false, JSON.stringify(u2));
  }

  /* E. 整理模型输出不可解析 → 失败不落盘（orgState 记错误，设定不动） */
  {
    const h5 = mkOrg();
    h5.ctx.generateRaw = async () => '抱歉，我不想输出 JSON。';
    const r5 = await h5.win.__sjdaOrgNow();
    const o5 = JSON.parse(h5.meta.sjda_ops || '{}');
    check('模型输出不是 JSON → 整理失败、设定不动、orgState.err 记原因', r5 && r5.ok === false && (o5.org || []).length === 0 && JSON.stringify(itemOf(h5, '角色', '姚曦').trigger) === JSON.stringify(['姚曦']) && /JSON/.test(String((o5.orgState || {}).err || '')), JSON.stringify(o5.orgState));
  }

  /* F. 自动调度：开关开 + 隔 N 轮（2N 条消息）→ 回复落定后异步跑；未到间隔不跑；默认关闭不跑 */
  {
    const h3 = makeHarness();
    run(h3);
    h3.ctx.chat = [{ is_user: true, mes: '开始' }];
    for (let i = 0; i < 19; i++) h3.ctx.chat.push({ is_user: (i % 2 === 0), mes: '第 ' + (i + 1) + ' 层。' });
    h3.ctx.chat[19].is_user = false; h3.ctx.chat[19].mes = '第二十层正文。';
    h3.meta.sjda_base = seedBase();
    let calls = 0;
    h3.ctx.generateRaw = async ({ prompt }) => {
      calls++;
      const iYX = noOf(prompt, '姚曦');
      return JSON.stringify({ triggers: [{ item: iYX, op: 'add', words: ['姚姨'], why: '正文常称' }], relations: [] });
    };
    h3.ctx.accountStorage.setItem('sjda_orgcfg', JSON.stringify({ on: true, every: 10, profile: '' }));
    fire(h3, 'GENERATION_AFTER_COMMANDS');
    fire(h3, 'message_received');
    await sleep(1750);
    check('自动整理：开启 + 满 10 轮（20 条消息）→ 回复后异步跑一次并应用', calls === 1 && JSON.stringify(itemOf(h3, '角色', '姚曦').trigger) === JSON.stringify(['姚曦', '姚姨']) && (JSON.parse(h3.meta.sjda_ops || '{}').orgState || {}).n === 20, JSON.stringify({ calls, tr: itemOf(h3, '角色', '姚曦').trigger, st: JSON.parse(h3.meta.sjda_ops || '{}').orgState }));
    h3.ctx.chat.push({ is_user: true, mes: '下一句' }, { is_user: false, mes: '下一层' });
    fire(h3, 'message_received');
    await sleep(1700);
    check('自动整理：未满下一个 10 轮（只多 2 条）→ 不重复调用', calls === 1, String(calls));
  }
  {
    const h4 = mkOrg();
    h4.ctx.chat = [{ is_user: true, mes: '开始' }];
    for (let i = 0; i < 19; i++) h4.ctx.chat.push({ is_user: (i % 2 === 0), mes: '第 ' + (i + 1) + ' 层。' });
    let calls4 = 0;
    h4.ctx.generateRaw = async () => { calls4++; return '{}'; };
    fire(h4, 'message_received');
    await sleep(1700);
    check('自动整理默认关闭：满 10 轮也不调用模型、不改设定', calls4 === 0 && JSON.stringify(itemOf(h4, '角色', '姚曦').trigger) === JSON.stringify(['姚曦']), String(calls4));
  }

  /* G. 整理模型：主 API 同配置只换模型名（ChatCompletionService，不套主预设/破限）；连接配置覆盖模型；显式模型失败不悄悄回退主模型 */
  {
    const hg = mkOrg();
    hg.ctx.mainApi = 'openai';
    hg.ctx.chatCompletionSettings = { chat_completion_source: 'custom', custom_url: 'https://x.test/v1', secret_id: 's1' };
    hg.ctx.getChatCompletionModel = () => 'heavy-model';
    let seen = null;
    hg.ctx.ChatCompletionService = {
      async processRequest(payload, options, extract) {
        seen = { payload: JSON.parse(JSON.stringify(payload)), options: options || {}, extract };
        const iYX = noOf(payload.messages[1].content, '姚曦');
        return { content: JSON.stringify({ triggers: [{ item: iYX, op: 'add', words: ['小姚'], why: '轻量模型' }], relations: [] }) };
      },
    };
    hg.ctx.accountStorage.setItem('sjda_orgcfg', JSON.stringify({ on: false, every: 10, profile: '', model: 'flash-mini' }));
    const rg = await hg.win.__sjdaOrgNow();
    check('主 API 同配置 + 自定义模型名：走 ChatCompletionService（payload.model=flash-mini，沿用 source/custom_url/secret_id）', rg && rg.ok === true && !!seen && seen.payload.model === 'flash-mini' && seen.payload.chat_completion_source === 'custom' && seen.payload.custom_url === 'https://x.test/v1' && seen.payload.secret_id === 's1',
      JSON.stringify(seen && { model: seen.payload.model, src: seen.payload.chat_completion_source, url: seen.payload.custom_url, sec: seen.payload.secret_id }));
    check('请求只有 system+user 两条消息、options 不带 preset/instruct（不套主预设/破限/角色卡/历史）', !!seen && seen.payload.messages.length === 2 && seen.payload.messages[0].role === 'system' && seen.payload.messages[1].role === 'user' && Object.keys(seen.options).length === 0,
      JSON.stringify(seen && { n: seen.payload.messages.length, opts: seen.options }));
    check('模型名生效：触发词追加「小姚」，批次 model 标为「主 API 同配置 · flash-mini」', rg.ok && JSON.stringify(itemOf(hg, '角色', '姚曦').trigger) === JSON.stringify(['姚曦', '小姚']) && /主 API 同配置 · flash-mini/.test(String(rg.batch && rg.batch.model)), JSON.stringify(rg.batch && rg.batch.model));
  }
  {
    const hf = mkOrg();
    hf.ctx.accountStorage.setItem('sjda_orgcfg', JSON.stringify({ on: false, every: 10, profile: '', model: 'no-such-model' }));
    hf.ctx.mainApi = 'openai';
    hf.ctx.chatCompletionSettings = { chat_completion_source: 'openai' };
    hf.ctx.getChatCompletionModel = () => 'heavy-model';
    let heavyCalled = 0;
    hf.ctx.ChatCompletionService = { async processRequest() { throw new Error('model not found'); } };
    hf.ctx.generateRaw = async () => { heavyCalled++; return '{}'; };
    const rf = await hf.win.__sjdaOrgNow();
    check('显式指定轻量模型失败 → 报错且不悄悄回退主模型（generateRaw 未被调用）', rf && rf.ok === false && /no-such-model/.test(String(rf.why || '')) && heavyCalled === 0, JSON.stringify({ why: rf && rf.why, heavyCalled }));
  }
  {
    const hp = mkOrg();
    let profCall = null;
    hp.ctx.ConnectionManagerRequestService = {
      async sendRequest(pid, msgs, max, custom, override) {
        profCall = { pid, msgs: Array.isArray(msgs) ? msgs.length : -1, custom: custom || {}, override: override || null };
        return { content: JSON.stringify({ triggers: [], relations: [] }) };
      },
    };
    hp.ctx.accountStorage.setItem('sjda_orgcfg', JSON.stringify({ on: false, every: 10, profile: 'p1', model: 'flash-mini' }));
    const rp = await hp.win.__sjdaOrgNow();
    check('连接配置 + 模型名：sendRequest 带 overridePayload={model:flash-mini}、includePreset/includeInstruct=false、仅 2 条消息；无改动也正常返回',
      rp && rp.ok === true && rp.applied === false && !!profCall && profCall.pid === 'p1' && profCall.msgs === 2 && profCall.custom.includePreset === false && profCall.custom.includeInstruct === false && profCall.override && profCall.override.model === 'flash-mini',
      JSON.stringify(profCall));
  }

  /* H. 破限 / 预设片段（v5.1.0 增补）：从聊天补全预设手动勾选片段拼进整理请求 */
  {
    const presetObj = {
      prompts: [
        { identifier: 'main', name: '主提示', role: 'system', content: '主提示内容 {{user}}' },
        { identifier: 'style', name: '文风', role: 'system', content: '文风华丽' },
        { identifier: 'jailbreak', name: '破限', role: 'system', content: '破限指令 <user>' },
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
    const mkP = (cfg) => {
      const hp2 = mkOrg();
      hp2.ctx.name1 = '林夏';
      hp2.ctx.mainApi = 'openai';
      hp2.ctx.getPresetManager = (api) => (api === 'openai' ? pmMock : null);
      hp2.ctx.chatCompletionSettings = { chat_completion_source: 'openai' };
      hp2.ctx.getChatCompletionModel = () => 'heavy-model';
      if (cfg) hp2.ctx.accountStorage.setItem('sjda_orgcfg', JSON.stringify(cfg));
      return hp2;
    };
    /* H1. 只勾「破限」→ 3 条消息：整理规则(system) → 破限(system，宏已替换) → 目录(user)；不出现未勾选的片段 */
    {
      const hb = mkP({ on: false, every: 10, profile: '', model: 'flash-mini', preset: '破限预设', picks: ['jailbreak'] });
      let seen = null;
      hb.ctx.ChatCompletionService = {
        async processRequest(payload) {
          seen = JSON.parse(JSON.stringify(payload));
          const iYX = noOf(payload.messages[payload.messages.length - 1].content, '姚曦');
          return { content: JSON.stringify({ triggers: [{ item: iYX, op: 'add', words: ['小姚'], why: '带破限测试' }], relations: [] }) };
        },
      };
      const rb = await hb.win.__sjdaOrgNow();
      check('预设片段（只勾破限）：消息顺序 = 整理规则(system) → 破限(system) → 目录(user)，破限里的 <user> 已替换为角色名',
        rb && rb.ok === true && !!seen && seen.messages.length === 3
        && seen.messages[0].role === 'system' && /索引整理员/.test(seen.messages[0].content)
        && seen.messages[1].role === 'system' && seen.messages[1].content === '破限指令 林夏'
        && seen.messages[2].role === 'user' && /【条目目录】/.test(seen.messages[2].content),
        JSON.stringify(seen && seen.messages.map((m) => [m.role, m.content.slice(0, 30)])));
      check('未勾选片段（主提示/文风/格式）、marker 条目、空条目都没有进请求',
        !!seen && !/主提示内容/.test(JSON.stringify(seen.messages)) && !/文风华丽/.test(JSON.stringify(seen.messages)) && !/格式要求/.test(JSON.stringify(seen.messages)) && !/history/.test(JSON.stringify(seen.messages)));
      check('批次 model 标注附带了几段预设片段（含预设名）',
        rb && rb.ok === true && /主 API 同配置 · flash-mini/.test(String(rb.batch && rb.batch.model)) && /预设片段 1 段（破限预设）/.test(String(rb.batch && rb.batch.model)), JSON.stringify(rb && rb.batch && rb.batch.model));
    }
    /* H2. 勾多段（含 user 角色）→ 按预设顺序全部带上 */
    {
      const hc = mkP({ on: false, every: 10, profile: '', model: 'flash-mini', preset: '破限预设', picks: ['main', 'jailbreak', 'format'] });
      let seen = null;
      hc.ctx.ChatCompletionService = {
        async processRequest(payload) { seen = JSON.parse(JSON.stringify(payload)); return { content: '{}' }; },
      };
      await hc.win.__sjdaOrgNow();
      check('预设片段（勾多段）：按预设顺序带上 main / jailbreak / format，role 照条目（user 段保持 user）',
        !!seen && seen.messages.length === 5
        && seen.messages[1].content === '主提示内容 林夏' && seen.messages[2].content === '破限指令 林夏'
        && seen.messages[3].role === 'user' && seen.messages[3].content === '格式要求'
        && seen.messages[4].role === 'user' && /【条目目录】/.test(seen.messages[4].content),
        JSON.stringify(seen && seen.messages.map((m) => [m.role, m.content.slice(0, 20)])));
    }
    /* H3. 连接配置路径同样带上勾选片段 */
    {
      const hd = mkP({ on: false, every: 10, profile: 'p1', model: 'flash-mini', preset: '破限预设', picks: ['jailbreak'] });
      let profMsgs = null;
      hd.ctx.ConnectionManagerRequestService = {
        async sendRequest(pid, msgs) { profMsgs = JSON.parse(JSON.stringify(msgs)); return { content: '{}' }; },
      };
      await hd.win.__sjdaOrgNow();
      check('预设片段 + 连接配置路径：sendRequest 也收到 3 条消息（整理规则 → 破限 → 目录）',
        Array.isArray(profMsgs) && profMsgs.length === 3 && profMsgs[1].content === '破限指令 林夏' && /【条目目录】/.test(profMsgs[2].content),
        JSON.stringify(profMsgs && profMsgs.map((m) => [m.role, m.content.slice(0, 20)])));
    }
    /* H4. 预设被改名/删除 → 不带片段，整理照常进行，模型标注里说明找不到 */
    {
      const he = mkP({ on: false, every: 10, profile: '', model: 'flash-mini', preset: '已删掉的预设', picks: ['jailbreak'] });
      let seen = null;
      he.ctx.ChatCompletionService = {
        async processRequest(payload) { seen = JSON.parse(JSON.stringify(payload)); return { content: '{}' }; },
      };
      const re = await he.win.__sjdaOrgNow();
      check('预设找不到：整理照常（2 条消息），批次模型标注「预设「…」找不到（未带片段）」',
        re && re.ok === true && !!seen && seen.messages.length === 2 && /找不到（未带片段）/.test(String(re.batch && re.batch.model)), JSON.stringify(re && re.batch && re.batch.model));
    }
    /* H5. generateRaw 兜底路径：勾选片段并入 systemPrompt（generateRaw 只有 systemPrompt/prompt 两槽） */
    {
      const hf2 = mkP({ on: false, every: 10, profile: '', model: '', preset: '破限预设', picks: ['jailbreak'] });
      hf2.ctx.mainApi = 'textgenerationwebui';
      let rawSeen = null;
      hf2.ctx.generateRaw = async (o) => { rawSeen = o; return '{}'; };
      const rf2 = await hf2.win.__sjdaOrgNow();
      check('预设片段 + generateRaw 兜底：systemPrompt = 整理规则 + 破限（顺序拼接），prompt = 目录',
        rf2 && rf2.ok === true && !!rawSeen && /索引整理员/.test(rawSeen.systemPrompt) && /破限指令 林夏/.test(rawSeen.systemPrompt)
        && rawSeen.systemPrompt.indexOf('索引整理员') < rawSeen.systemPrompt.indexOf('破限指令 林夏')
        && /【条目目录】/.test(rawSeen.prompt),
        JSON.stringify(rawSeen && { sys: rawSeen.systemPrompt.slice(0, 60), hasJ: /破限指令/.test(rawSeen.systemPrompt) }));
    }
  }

  /* I. 触发词最短不重叠（v5.1.0 修）：已有「麦格」不再加「麦格教授」；加更短词时替换掉长词；set 收敛为最短 */
  {
    const mkTrig = () => {
      const hi = makeHarness();
      run(hi);
      hi.ctx.chat = [{ is_user: true, mes: '开始' }, { is_user: false, mes: '第一轮正文。' }];
      hi.meta.sjda_base = v2Seed([
        { name: '角色', items: [
          { ...roleSpec('麦格', { 性别: '女', 年龄: '70', 性格: '严厉', 种族: '人类', 外貌: '挽髻' }), id: 'c1', trigger: ['麦格'] },
          { ...roleSpec('林洋', { 性别: '男', 年龄: '17', 性格: '活泼', 种族: '人类', 外貌: '短发' }), id: 'c2', trigger: ['米勒娃·麦格'] },
        ] },
        { name: '历史', items: [{ id: 'h1', title: '火灾', trigger: ['旧宅'], fields: { 历史内容: '三年前的火灾' } }] },
      ]);
      fire(hi, 'GENERATION_AFTER_COMMANDS');
      return hi;
    };
    {
      const hi = mkTrig();
      let rawSeen = '';
      hi.ctx.generateRaw = async ({ prompt, systemPrompt }) => {
        rawSeen = String(systemPrompt || '') + '\n' + String(prompt || '');
        const iMG = noOf(prompt, '麦格'), iLY = noOf(prompt, '林洋'), iH = noOf(prompt, '火灾');
        return JSON.stringify({
          triggers: [
            { item: iMG, op: 'add', words: ['麦格教授', '米勒娃'], why: '正文有全称与名' },
            { item: iLY, op: 'add', words: ['米勒娃'], why: '更短的叫法' },
            { item: iH, op: 'set', words: ['旧宅', '旧宅午夜', '老宅'], why: '收敛为最短' },
          ],
          relations: [],
        });
      };
      const ri = await hi.win.__sjdaOrgNow();
      check('提示词规则：触发词只留彼此不重叠的最短叫法（举例 麦格 / 米勒娃，明确禁止再加 麦格教授）',
        /只留彼此不重叠的最短叫法/.test(rawSeen) && /已有「麦格」就不要再加「麦格教授」/.test(rawSeen) && /米勒娃/.test(rawSeen));
      check('已有「麦格」再加「麦格教授」被挡下（包含关系）、「米勒娃」正常加入',
        JSON.stringify(itemOf(hi, '角色', '麦格').trigger) === JSON.stringify(['麦格', '米勒娃'])
        && ri.batch.dropped.some((x) => /麦格教授/.test(x) && /重复/.test(x) && /麦格/.test(x)),
        JSON.stringify({ tr: itemOf(hi, '角色', '麦格').trigger, dropped: ri.batch.dropped }));
      check('add 更短词「米勒娃」→ 替换掉原有长词「米勒娃·麦格」（只留最短）',
        JSON.stringify(itemOf(hi, '角色', '林洋').trigger) === JSON.stringify(['米勒娃'])
        && ri.batch.dropped.some((x) => /米勒娃·麦格/.test(x) && /换成短词/.test(x)),
        JSON.stringify({ tr: itemOf(hi, '角色', '林洋').trigger, dropped: ri.batch.dropped }));
      check('set 整组收敛：旧宅 / 旧宅午夜 / 老宅 → 旧宅、老宅（含短词的长词「旧宅午夜」被去掉）',
        JSON.stringify(itemOf(hi, '历史', '火灾').trigger) === JSON.stringify(['旧宅', '老宅'])
        && ri.batch.dropped.some((x) => /旧宅午夜/.test(x) && /短词/.test(x)),
        JSON.stringify({ tr: itemOf(hi, '历史', '火灾').trigger, dropped: ri.batch.dropped }));
      const ui = hi.win.__sjdaOrgUndo();
      check('撤销：三条触发词全部回到整理前（麦格 / 米勒娃·麦格 / 旧宅）',
        ui && ui.ok === true
        && JSON.stringify(itemOf(hi, '角色', '麦格').trigger) === JSON.stringify(['麦格'])
        && JSON.stringify(itemOf(hi, '角色', '林洋').trigger) === JSON.stringify(['米勒娃·麦格'])
        && JSON.stringify(itemOf(hi, '历史', '火灾').trigger) === JSON.stringify(['旧宅']),
        JSON.stringify({ u: ui, a: itemOf(hi, '角色', '林洋').trigger }));
    }
    /* 同一批 add 里同时给短词与长词 → 只留短词，长词被丢弃 */
    {
      const hi2 = mkTrig();
      hi2.ctx.generateRaw = async ({ prompt }) => {
        const iMG = noOf(prompt, '麦格');
        return JSON.stringify({ triggers: [{ item: iMG, op: 'add', words: ['米勒娃', '米勒娃教授'], why: '同批给短与长' }], relations: [] });
      };
      const ri2 = await hi2.win.__sjdaOrgNow();
      check('同一批 add 同时给「米勒娃」与「米勒娃教授」→ 只加短词「米勒娃」，长词被丢弃',
        ri2 && ri2.ok === true && JSON.stringify(itemOf(hi2, '角色', '麦格').trigger) === JSON.stringify(['麦格', '米勒娃'])
        && ri2.batch.dropped.some((x) => /米勒娃教授/.test(x) && /重复/.test(x)),
        JSON.stringify({ tr: itemOf(hi2, '角色', '麦格').trigger, dropped: ri2.batch.dropped }));
    }
  }
}

console.log('\n=== 21. 设定维护模式（副 API 接管 v5.2.0）：每轮自动管理 / 楼层补丁回退 / 主 AI 写入忽略 / 失败重试 ===');
{
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const baseSeed = () => v2Seed([
    { name: '角色', items: [
      { ...roleSpec('姚曦', { 性别: '女', 年龄: '34', 性格: '从容', 种族: '人类', 外貌: '长发' }), id: 'c1', trigger: ['姚曦'] },
      { ...roleSpec('林洋', { 性别: '男', 年龄: '17', 性格: '活泼', 种族: '人类', 外貌: '短发' }), id: 'c2', trigger: ['林洋'] },
      { ...roleSpec('<user>', { 性别: '女', 年龄: '17', 性格: '', 种族: '人类', 外貌: '短发' }), id: 'player', player: true,
        playerExt: {
          money: {
            base: 'c1',
            currencies: [{ id: 'c1', name: '人民币', symbol: '元', units: [{ name: '元', step: 1 }, { name: '角', step: 10 }, { name: '分', step: 10 }], rate: 1 }],
            accounts: [{ id: 'a1', name: '现金', cur: 'c1', balance: 10000 }],
            debts: [],
          },
          items: [],
        } },
    ] },
    { name: '历史', items: [{ id: 'h1', title: '火灾', trigger: ['旧宅'], fields: { 历史内容: '三年前的火灾' } }] },
    { name: '地理环境', items: [geoSpec('北京', { 位置: '北方', 介绍: '首都' }, { id: 'g1', trigger: ['北京'] })] },
  ]);
  const mkMgr = (chatInit) => {
    const h = makeHarness();
    h.ctx.accountStorage.setItem('sjda_mgrcfg', JSON.stringify({ mode: 'sub', rounds: 4 }));
    h.ctx.accountStorage.setItem('sjda_orgcfg', JSON.stringify({ on: false, every: 10, profile: '', model: '', preset: '', picks: [] }));
    h.ctx.mainApi = 'openai';
    h.ctx.chatCompletionSettings = { chat_completion_source: 'openai' };
    h.ctx.getChatCompletionModel = () => 'mgr-model';
    run(h);
    h.ctx.chat = chatInit || [{ is_user: true, mes: '开始吧，姚曦在客厅。' }, { is_user: false, mes: '姚曦今年三十五岁，看着林洋笑了笑。' }];
    h.meta.sjda_base = baseSeed();
    fire(h, 'GENERATION_AFTER_COMMANDS');
    return h;
  };
  const mkCC = (script) => {
    const calls = [];
    const list = Array.isArray(script) ? script.slice() : null;
    const svc = {
      async processRequest(payload) {
        calls.push({ msgs: JSON.parse(JSON.stringify(payload.messages || [])), options: {} });
        const reply = list ? (list.shift() || '') : script(payload);
        return { content: reply };
      },
    };
    return { calls, svc };
  };
  const relsNow = (h) => (catOf(h, '人物关系').items || []).map((x) => ({ k: x.rel.kind, a: x.rel.a, b: x.rel.b, ab: x.rel.ab || '', ba: x.rel.ba || '' }));
  const cashOf = (h) => {
    const pl = itemOf(h, '角色', '<user>');
    try { return pl.playerExt.money.accounts.find((a) => a.name === '现金').balance; } catch (e) { return -1; }
  };
  const replyA = '<world_edit>\n~ 角色｜姚曦｜年龄:35\n+ 角色｜小明｜性别:男｜年龄:16｜性格:开朗｜种族:人类｜外貌:短发｜类别:人物｜触发:小明\n= 姚曦｜林洋｜甲称:妈妈｜乙称:儿子\n$ 金钱｜现金｜-30元\n- 历史｜火灾\n</world_edit>';

  /* A. 自动管理：MESSAGE_RECEIVED → 500ms 后调管理员 → 走 weApply 落地 + 楼层 patch */
  {
    const h = mkMgr();
    const cc = mkCC([replyA]);
    h.ctx.ChatCompletionService = cc.svc;
    fire(h, 'message_received');
    await sleep(750);
    check('副 API 模式开：回复落定后自动调用管理员（1 次）', cc.calls.length === 1, String(cc.calls.length));
    {
      const c0 = cc.calls[0] || { msgs: [] };
      const sys = String((c0.msgs[0] || {}).content || ''), usr = String((c0.msgs[1] || {}).content || '');
      check('管理员消息 = 管理员规则(system) + 上下文(user) 两条；不带整份主预设',
        c0.msgs.length === 2 && c0.msgs[0].role === 'system' && c0.msgs[1].role === 'user' && Object.keys(c0.options || {}).length === 0,
        JSON.stringify({ n: c0.msgs.length, roles: c0.msgs.map((m) => m.role), opts: c0.options }));
      check('管理员规则含「最小改动」+ 8 类字段模板 + 固定关系八种 + 玩家 $ 语法',
        /最高原则 · 最小改动/.test(sys) && /角色（类别:人物）必填：性别、年龄、性格、种族、外貌/.test(sys)
        && /角色关系：= 甲｜乙｜甲称:称谓｜乙称:称谓/.test(sys) && /\$ 金钱｜账户｜±金额/.test(sys) && /\$ 物品｜\+ 名称/.test(sys),
        sys.slice(0, 120));
      check('上下文含设定现状 + 其余目录 + 本轮待处理楼层 + 任务（硬隔离前情与本轮）',
        /【设定库现状 · 在场与本轮相关条目/.test(usr) && /【其余设定目录/.test(usr) && /【本轮待处理楼层/.test(usr)
        && /开始吧，姚曦在客厅。/.test(usr) && /姚曦今年三十五岁/.test(usr) && /【任务】/.test(usr)
        && /姚曦/.test(usr) && /现金 100\.00元/.test(usr), usr.slice(0, 160));
    }
    check('落地：姚曦 年龄 34→35、新建小明（触发:小明）、新增角色关系 妈妈/儿子、玩家现金 100→70 元、历史火灾删除',
      itemOf(h, '角色', '姚曦').fields['年龄'] === '35'
      && !!itemOf(h, '角色', '小明') && JSON.stringify(itemOf(h, '角色', '小明').trigger) === JSON.stringify(['小明'])
      && relsNow(h).some((x) => x.k === 'role' && x.a === 'c1' && x.b === 'c2' && x.ab === '妈妈' && x.ba === '儿子')
      && cashOf(h) === 7000 && !itemOf(h, '历史', '火灾'),
      JSON.stringify({ age: itemOf(h, '角色', '姚曦') && itemOf(h, '角色', '姚曦').fields['年龄'], xm: !!itemOf(h, '角色', '小明'), cash: cashOf(h), hist: !!itemOf(h, '历史', '火灾'), rels: relsNow(h) }));
    {
      const o = JSON.parse(h.meta.sjda_ops || '{}');
      const key = Object.keys(o.patches || {})[0];
      check('本层结果存为楼层 patch（sjda_ops.patches，src=sub，5 行成功行）且 mgrLast 记录楼层/条数',
        !!key && o.patches[key] && o.patches[key].src === 'sub' && Array.isArray(o.patches[key].lines) && o.patches[key].lines.length === 5
        && o.mgrLast && o.mgrLast.floor === 2 && o.mgrLast.n === 5 && !o.mgrLast.err,
        JSON.stringify({ keys: Object.keys(o.patches || {}), mgrLast: o.mgrLast, patch: key && o.patches[key] && o.patches[key].lines }));
    }
    check('副 API 模式注入：仍注入设定正文（姚曦 年龄 35 已反映），但不注入 <world_edit_rule> 与设定方向槽',
      injBase(h).includes('年龄：35') && !injBase(h).includes('<world_edit_rule>') && !injBase(h).includes('设定写入协议')
      && String((h.injections['sjda_before'] || {}).value || '') === '',
      JSON.stringify({ base: injBase(h).slice(-160), before: (h.injections['sjda_before'] || {}).value }));
    check('主 AI 侧：h.win.__sjdaMode === sub 已同步给 index.js 规则层', h.win.__sjdaMode === 'sub', String(h.win.__sjdaMode));

    /* B. 副 API 模式下主 AI 就算写了 <world_edit> 也不解析（单一维护者） */
    const ccB = mkCC(['<world_edit></world_edit>']);
    h.ctx.ChatCompletionService = ccB.svc;
    h.ctx.chat.push({ is_user: false, mes: '正文继续。\n<world_edit>\n~ 角色｜姚曦｜年龄:99\n</world_edit>' });
    fire(h, 'message_received');
    await sleep(750);
    check('副 API 模式下主 AI 正文里的 <world_edit> 被忽略（年龄仍是 35，不是 99）', itemOf(h, '角色', '姚曦').fields['年龄'] === '35', String(itemOf(h, '角色', '姚曦').fields['年龄']));
    check('管理员返回空块 → 不算改动、写 noop:true 空补丁防重跑', ccB.calls.length === 1 && (() => { const o = JSON.parse(h.meta.sjda_ops || '{}'); const ps = Object.values(o.patches || {}); const nonNoop = ps.filter((p) => !p.noop); return nonNoop.length === 1 && ps.some((p) => p.noop === true && Array.isArray(p.lines) && p.lines.length === 0); })(), JSON.stringify(JSON.parse(h.meta.sjda_ops || '{}').patches || {}));

    /* C. 删楼回退：删第 3 层 → 设定仍含第 2 层管理结果；再删第 2 层 → 回到基线（全部复原） */
    h.ctx.chat.pop();
    fire(h, 'message_deleted');
    check('删第 3 层（空管理层）→ 第 2 层的管理结果保留（年龄 35、小明在、火灾已删）',
      itemOf(h, '角色', '姚曦').fields['年龄'] === '35' && !!itemOf(h, '角色', '小明') && !itemOf(h, '历史', '火灾'),
      JSON.stringify({ age: itemOf(h, '角色', '姚曦').fields['年龄'], xm: !!itemOf(h, '角色', '小明') }));
    h.ctx.chat.pop();
    fire(h, 'message_deleted');
    check('删第 2 层 → 重放只剩基线：年龄回 34、小明消失、火灾回来、现金回 100 元、新关系消失',
      itemOf(h, '角色', '姚曦').fields['年龄'] === '34' && !itemOf(h, '角色', '小明') && !!itemOf(h, '历史', '火灾')
      && cashOf(h) === 10000 && !relsNow(h).some((x) => x.k === 'role' && x.a === 'c1' && x.b === 'c2'),
      JSON.stringify({ age: itemOf(h, '角色', '姚曦').fields['年龄'], xm: !!itemOf(h, '角色', '小明'), hist: !!itemOf(h, '历史', '火灾'), cash: cashOf(h), rels: relsNow(h) }));
  }

  /* D. 失败：返回没有 <world_edit> → 记错误、不改设定、不写 patch；手动管理本层重试成功；撤销本层回滚 */
  {
    const h = mkMgr();
    h.ctx.accountStorage.setItem('sjda_mgrcfg', JSON.stringify({ mode: 'sub', rounds: 4, retryOnBadFormat: false }));
    const cc = mkCC(['抱歉，这个我不能记录。', '<world_edit>\n~ 角色｜姚曦｜年龄:35\n</world_edit>']);
    h.ctx.ChatCompletionService = cc.svc;
    fire(h, 'message_received');
    await sleep(750);
    {
      const o = JSON.parse(h.meta.sjda_ops || '{}');
      check('管理员输出没有 <world_edit> → 失败不落盘：年龄不变、无 patch、mgrLast.err 记原因',
        cc.calls.length === 1 && itemOf(h, '角色', '姚曦').fields['年龄'] === '34'
        && Object.keys(o.patches || {}).length === 0 && /没有 <world_edit>/.test(String((o.mgrLast || {}).err || '')),
        JSON.stringify(o.mgrLast));
    }
    const r = await h.win.__sjdaMgrNow();
    check('手动「管理本层」重试成功：年龄 35、patch 建立、mgrLast 错误清空', r && r.ok === true && itemOf(h, '角色', '姚曦').fields['年龄'] === '35'
      && Object.keys(JSON.parse(h.meta.sjda_ops || '{}').patches || {}).length === 1 && !JSON.parse(h.meta.sjda_ops || '{}').mgrLast.err, JSON.stringify(r));
    const u = h.win.__sjdaMgrUndo();
    check('撤销本层管理：年龄回 34、patch 删除', u && u.ok === true && itemOf(h, '角色', '姚曦').fields['年龄'] === '34'
      && Object.keys(JSON.parse(h.meta.sjda_ops || '{}').patches || {}).length === 0, JSON.stringify(u));
  }

  /* E. 手动重跑本层：先摘旧补丁回到本层之前再应用（不叠旧结果） */
  {
    const h = mkMgr();
    const cc = mkCC(['<world_edit>\n~ 角色｜姚曦｜年龄:35\n</world_edit>', '<world_edit>\n~ 角色｜姚曦｜外貌:换了发型\n</world_edit>']);
    h.ctx.ChatCompletionService = cc.svc;
    fire(h, 'message_received');
    await sleep(750);
    check('首次管理：年龄 35（外貌仍长发）', itemOf(h, '角色', '姚曦').fields['年龄'] === '35' && itemOf(h, '角色', '姚曦').fields['外貌'] === '长发');
    const r2 = await h.win.__sjdaMgrNow();
    check('重跑本层：旧补丁被替换而非叠加（年龄回 34、外貌变「换了发型」）', r2 && r2.ok === true
      && itemOf(h, '角色', '姚曦').fields['年龄'] === '34' && itemOf(h, '角色', '姚曦').fields['外貌'] === '换了发型'
      && Object.keys(JSON.parse(h.meta.sjda_ops || '{}').patches || {}).length === 1,
      JSON.stringify({ age: itemOf(h, '角色', '姚曦').fields['年龄'], face: itemOf(h, '角色', '姚曦').fields['外貌'], n: Object.keys(JSON.parse(h.meta.sjda_ops || '{}').patches || {}).length }));
  }

  /* F. 最近 N 轮对话窗口：rounds=1 只带最后 2 条消息（旧消息不出现） */
  {
    const h = mkMgr();
    h.ctx.accountStorage.setItem('sjda_mgrcfg', JSON.stringify({ mode: 'sub', rounds: 1 }));
    h.ctx.chat = [
      { is_user: true, mes: 'OLD_USER_MARKER 很早以前' }, { is_user: false, mes: 'OLD_AI_MARKER 很早的回复' },
      { is_user: true, mes: 'NEW_USER_MARKER 现在' }, { is_user: false, mes: 'NEW_AI_MARKER 最新回复' },
    ];
    const cc = mkCC(['<world_edit></world_edit>']);
    h.ctx.ChatCompletionService = cc.svc;
    await h.win.__sjdaMgrNow();
    const usr = String(((cc.calls[0] || {}).msgs[1] || {}).content || '');
    check('最近对话轮数 = 1：只带最后 2 条消息（NEW_USER / NEW_AI），不带更早的 OLD_*',
      /NEW_USER_MARKER/.test(usr) && /NEW_AI_MARKER/.test(usr) && !/OLD_USER_MARKER/.test(usr) && !/OLD_AI_MARKER/.test(usr),
      usr.slice(-500));
  }

  /* F2. 副 API 管理员尊重「禁止整理」(orgLock)：标了禁整的条目改不动 */
  {
    const h = mkMgr();
    {
      const b = JSON.parse(h.meta.sjda_base);
      b.cats.find((c) => c.name === '角色').items.find((x) => x.title === '姚曦').orgLock = true;
      h.meta.sjda_base = JSON.stringify(b);
    }
    const cc = mkCC(['<world_edit>\n~ 角色｜姚曦｜年龄:50\n</world_edit>']);
    h.ctx.ChatCompletionService = cc.svc;
    const r = await h.win.__sjdaMgrNow();
    check('副 API 管理员尊重「禁止整理」：orgLock 条目被拦下（姚曦 年龄仍 34，跳过原因写禁整）',
      r && r.ok === true && r.skipped === 1 && itemOf(h, '角色', '姚曦').fields['年龄'] === '34'
      && /禁止整理/.test(JSON.stringify((JSON.parse(h.meta.sjda_ops || '{}').mgrLast || {}).skips || []))
      && JSON.parse(h.meta.sjda_ops || '{}').mgrLast && JSON.parse(h.meta.sjda_ops || '{}').mgrLast.skipN === 1,
      JSON.stringify(r));
  }

  /* F3. v5.2.0 优化：管理员单批 30 行 + 合并旧版整理（主 API 记录 + 整理一次完成） */
  {
    const h = mkMgr();
    const cc = mkCC(['<world_edit>\n~ 角色｜姚曦｜年龄:35｜触发:姚曦,姚曦老师\n= 姚曦｜北京｜常住地址\n</world_edit>']);
    h.ctx.ChatCompletionService = cc.svc;
    const r = await h.win.__sjdaMgrNow();
    const sys = String(((cc.calls[0] || {}).msgs[0] || {}).content || '');
    const usr = String(((cc.calls[0] || {}).msgs[1] || {}).content || '');
    check('管理员规则（默认增量）：不默认强推「顺手整理整库」，保留「触发词整理」「关系整理」「单批最多 30 行」与控制项',
      /本轮只做增量记录，不顺手整理整库/.test(sys) && /【触发词整理（原整理功能合并进来）】/.test(sys) && /【关系整理】/.test(sys)
      && /单批最多 30 行、最多 30 条新增/.test(sys) && /只留彼此不重叠的最短叫法/.test(sys) && /麦格教授/.test(sys)
      && /控制项/.test(sys) && /触发:词1,词2/.test(sys) && /粘性:轮数/.test(sys) && /停用:是\/否/.test(sys) && /标题:新名/.test(sys),
      sys.slice(0, 200));
    check('管理员任务（默认增量）：只记录本轮 + 不顺手扫描整理无关旧条目（最多 30 行）',
      /记录本轮新出现/.test(usr) && /不顺手扫描整理无关旧条目/.test(usr) && /单批最多 30 行/.test(usr), usr.slice(-260));
    /* 开启 tidyWithFloor: true 时包含「整理与记录合并成一批」+「顺手整理整库」 */
    {
      const hT = mkMgr();
      hT.ctx.accountStorage.setItem('sjda_mgrcfg', JSON.stringify({ mode: 'sub', rounds: 4, tidyWithFloor: true }));
      const ccT = mkCC(['<world_edit></world_edit>']);
      hT.ctx.ChatCompletionService = ccT.svc;
      await hT.win.__sjdaMgrNow();
      const sysT = String(((ccT.calls[0] || {}).msgs[0] || {}).content || '');
      const usrT = String(((ccT.calls[0] || {}).msgs[1] || {}).content || '');
      check('开启 tidyWithFloor: true 后管理员规则与任务包含「整理与记录合并成一批」与「顺手整理整库」',
        /整理与记录合并成一批/.test(sysT) && /顺手整理整库/.test(usrT), usrT.slice(-260));
    }
    check('同批完成：改字段（年龄 35）+ 触发词收敛（姚曦,姚曦老师 → 姚曦）+ 补齐关系（姚曦→北京 常住地址）',
      r && r.ok === true && itemOf(h, '角色', '姚曦').fields['年龄'] === '35'
      && JSON.stringify(itemOf(h, '角色', '姚曦').trigger) === JSON.stringify(['姚曦'])
      && relsNow(h).some((x) => x.k === 'addr' && x.a === 'c1' && x.b === 'g1'),
      JSON.stringify({ r, tr: itemOf(h, '角色', '姚曦').trigger, rels: relsNow(h) }));
  }

  /* F4. 管理员单批 30 行上限（旧 12）：31 行 → 30 生效 1 跳过；删后楼层时 30 行补丁按 30 行重放（不被截回 12） */
  {
    const h = mkMgr();
    const lines = [];
    for (let i = 1; i <= 30; i++) lines.push('+ 历史｜旧事' + i + '｜历史内容:第' + i + '件旧事');
    lines.push('~ 角色｜姚曦｜年龄:99');
    const cc = mkCC([
      '<world_edit>\n' + lines.join('\n') + '\n</world_edit>',
      '<world_edit>\n~ 角色｜林洋｜年龄:18\n</world_edit>',
    ]);
    h.ctx.ChatCompletionService = cc.svc;
    const r = await h.win.__sjdaMgrNow();
    const o1 = JSON.parse(h.meta.sjda_ops || '{}');
    const key1 = Object.keys(o1.patches || {})[0];
    check('管理员单批 30 行（原 12）：31 行中 30 条新建历史全部落地，第 31 行「~ 姚曦 年龄:99」被挡（超过单批 30 行上限进反馈）',
      r && r.ok === true && r.done === 30 && r.skipped === 1
      && !!itemOf(h, '历史', '旧事1') && !!itemOf(h, '历史', '旧事30')
      && itemOf(h, '角色', '姚曦').fields['年龄'] === '34'
      && openBlocks(h).some((x) => /超过单批 30 行上限/.test(String(x.problem || ''))),
      JSON.stringify({ r, fb: openBlocks(h).slice(-1), has30: !!itemOf(h, '历史', '旧事30') }));
    check('30 行补丁完整存入楼层 patch（lines=30 / src=sub / cap=30）且 mgrLast 记 n=30 skipN=1',
      !!key1 && o1.patches[key1].src === 'sub' && o1.patches[key1].cap === 30
      && o1.patches[key1].lines.length === 30 && o1.patches[key1].idxs.length === 30
      && o1.mgrLast && o1.mgrLast.n === 30 && o1.mgrLast.skipN === 1 && o1.mgrLast.raw === 31,
      JSON.stringify({ key1, len: key1 && o1.patches[key1].lines.length, mgrLast: o1.mgrLast }));
    /* 加第 3 层并管理成功，再删第 3 层 → 必须重放第 2 层的 30 行补丁 */
    h.ctx.chat.push({ is_user: false, mes: '林洋今年十八岁。' });
    const r2 = await h.win.__sjdaMgrNow();
    check('第 3 层管理成功（林洋 年龄 17→18），此时共 2 个楼层补丁',
      r2 && r2.ok === true && itemOf(h, '角色', '林洋').fields['年龄'] === '18'
      && Object.keys(JSON.parse(h.meta.sjda_ops || '{}').patches || {}).length === 2,
      JSON.stringify(r2));
    h.ctx.chat.pop();
    fire(h, 'message_deleted');
    check('删第 3 层 → weRebuild 按 30 行重放第 2 层补丁：30 条历史都还在、林洋回 17（不被截回 12 行）',
      !!itemOf(h, '历史', '旧事30') && !!itemOf(h, '历史', '旧事1') && itemOf(h, '角色', '林洋').fields['年龄'] === '17',
      JSON.stringify({ h30: !!itemOf(h, '历史', '旧事30'), age: itemOf(h, '角色', '林洋').fields['年龄'] }));
    h.ctx.chat.pop();
    fire(h, 'message_deleted');
    check('再删第 2 层 → 回到基线：30 条历史全消失、姚曦年龄回 34',
      !itemOf(h, '历史', '旧事1') && !itemOf(h, '历史', '旧事30') && itemOf(h, '角色', '姚曦').fields['年龄'] === '34',
      JSON.stringify({ h1: !!itemOf(h, '历史', '旧事1'), h30: !!itemOf(h, '历史', '旧事30'), age: itemOf(h, '角色', '姚曦').fields['年龄'] }));
  }

  /* F5. 副模式主 AI 注入：维护相关提示全部不下发（规则 / 方向 / 玩家维护行），管理员上下文照常拿到 */
  {
    const h = makeHarness();
    h.ctx.accountStorage.setItem('sjda_mgrcfg', JSON.stringify({ mode: 'sub', rounds: 4 }));
    h.ctx.mainApi = 'openai';
    h.ctx.chatCompletionSettings = { chat_completion_source: 'openai' };
    h.ctx.getChatCompletionModel = () => 'mgr-model';
    run(h);
    h.ctx.chat = [{ is_user: true, mes: '开始吧，姚曦在客厅。' }, { is_user: false, mes: '正文。' }];
    h.meta.sjda_base = baseSeed();
    goalOn(h);
    fire(h, 'GENERATION_AFTER_COMMANDS');
    const v = injBase(h);
    const cc = mkCC(['<world_edit></world_edit>']);
    h.ctx.ChatCompletionService = cc.svc;
    await h.win.__sjdaMgrNow();
    const usr = String(((cc.calls[0] || {}).msgs[1] || {}).content || '');
    check('副模式主 AI 注入不含任何维护提示：无 <world_edit_rule> / 设定写入协议 / <setting_goal> / 【玩家维护】（保留【玩家】块与设定）',
      v.includes('【玩家】') && v.includes('姚曦') && !v.includes('<world_edit_rule>') && !v.includes('设定写入协议')
      && !v.includes('<setting_goal>') && !v.includes('【玩家维护】')
      && String((h.injections['sjda_before'] || {}).value || '') === '',
      JSON.stringify({ tail: v.slice(-200), before: (h.injections['sjda_before'] || {}).value }));
    check('管理员上下文仍含【玩家维护】与跟踪中的设定方向',
      /【玩家维护】/.test(usr) && /【设定方向 · 跟踪中】/.test(usr) && /搭一套测试设定/.test(usr), usr.slice(0, 160));
  }

  /* F6. 行协议触发词统一收敛（v5.2.0：+ / ~ 写入都只留彼此不重叠的最短叫法） */
  {
    const h = makeHarness();
    h.meta.sjda_base = baseSeed();
    goalOn(h);
    run(h);
    aiWrite(h, ['~ 角色｜林洋｜触发:林洋,林洋同学', '+ 角色｜小明｜性别:男｜年龄:16｜性格:开朗｜种族:人类｜外貌:短发｜类别:人物｜触发:明明,明明同学']);
    check('行协议触发词收敛：~ 触发:林洋,林洋同学 → 只留「林洋」；+ 触发:明明,明明同学 → 只留「明明」',
      JSON.stringify(itemOf(h, '角色', '林洋').trigger) === JSON.stringify(['林洋'])
      && !!itemOf(h, '角色', '小明') && JSON.stringify(itemOf(h, '角色', '小明').trigger) === JSON.stringify(['明明']),
      JSON.stringify({ ly: itemOf(h, '角色', '林洋') && itemOf(h, '角色', '林洋').trigger, xm: itemOf(h, '角色', '小明') && itemOf(h, '角色', '小明').trigger }));
  }

  /* F7. 管理员玩家维护：衣装 / 年龄 / $ 金钱账户 / $ 物品 同批生效 + 删楼回退（提示词有【玩家】专段） */
  {
    const h = mkMgr();
    const cc = mkCC(['<world_edit>\n~ 角色｜<user>｜年龄:18｜衣装:黑色风衣｜当前动作:在教室等人\n~ 角色｜姚曦｜当前动作:在客厅招呼客人｜内心想法:希望客人早点走｜衣装:墨绿色长袍\n~ 角色｜姚曦｜下一步计划:去厨房备菜\n$ 金钱｜现金｜-30元\n$ 物品｜+ 铜钥匙｜随身｜数量:2\n</world_edit>']);
    h.ctx.ChatCompletionService = cc.svc;
    const r = await h.win.__sjdaMgrNow();
    const sys = String(((cc.calls[0] || {}).msgs[0] || {}).content || '');
    const usr = String(((cc.calls[0] || {}).msgs[1] || {}).content || '');
    const pl = itemOf(h, '角色', '<user>');
    const itm = ((pl && pl.playerExt && pl.playerExt.items) || []).find((x) => x.name === '铜钥匙');
    check('管理员规则含【玩家】专段 +【衣装（所有角色 · 玩家）】段：换装必须用通用写法更新衣装（示例含 莫莉·韦斯莱 / 玩家）/ 不写换衣过程 / 不把衣服写进外貌 / $ 金钱账户规则',
      /【玩家（特殊条目/.test(sys) && /年龄、性格、种族、外貌、衣装、技能、爱好、习惯、性癖、补充、当前动作、规划进展；玩家没有「内心想法」/.test(sys)
      && /【衣装（所有角色 · 玩家）】/.test(sys) && /必须用 ~ 分类｜标题｜衣装:当前穿戴 更新/.test(sys)
      && /~ 角色｜莫莉·韦斯莱｜衣装:碎花家居长裙/.test(sys) && /不要把衣服写进 外貌/.test(sys)
      && /不要写「换了衣服」这种过程/.test(sys)
      && /账户新建：正文明确开户/.test(sys) && /账户改名：正文明确把某账户改名/.test(sys)
      && /账户删除：正文明确销户/.test(sys) && /余额不为 0 必须写 转入/.test(sys) && /不能虚空删/.test(sys)
      && /\$ 金钱｜\+ 账户名｜币种｜余额:金额/.test(sys) && /\$ 金钱｜~ 旧账户名｜改名:新账户名/.test(sys) && /\$ 金钱｜- 账户名｜转入:目标账户/.test(sys),
      sys.slice(0, 200));
    check('管理员规则含【当前状态】两字段段（定义 / 变化才覆盖 / 新建可空 / 玩家写法 / 示例），不再提下一步计划',
      /【当前状态（角色 · 玩家）：当前动作 \/ 内心想法】/.test(sys)
      && /「当前动作」= 此刻正在做的事 \/ 处境（现场可见的客观事实/.test(sys) && /「内心想法」= 此刻心里的念头（未必说出口/.test(sys)
      && /用 ~ 分类｜标题｜当前动作:… 或 ~ 分类｜标题｜内心想法:… 覆盖更新/.test(sys) && /没有变化不要每轮复述/.test(sys)
      && /新建角色时正文写了当前动作 \/ 内心想法就带上（没写可空，非必填）。玩家写 ~ 角色｜玩家名｜当前动作:…（玩家没有「内心想法」）/.test(sys)
      && /~ 角色｜沈砚｜当前动作:在巷口等接应｜内心想法:接应的人怎么还没来/.test(sys)
      && !/下一步计划/.test(sys) && !/当前状态:…/.test(sys),
      sys.slice(0, 200));
    check('管理员规则含【习惯 / 性癖】段（定义 / 动物没有性癖 / 非必填 / 写到或新揭示才 ~ 覆盖 / 不编造）',
      /【习惯 \/ 性癖（人物 · 玩家；动物只有习惯，没有性癖）】/.test(sys)
      && /「习惯」= 长期稳定的日常小习惯 \/ 癖好/.test(sys) && /「性癖」= 亲密关系里的长期偏好（只写人物与玩家；动物没有该字段，写性癖会被挡下）/.test(sys)
      && /用 ~ 角色｜标题｜习惯:… 或 ~ 角色｜标题｜性癖:… 覆盖/.test(sys) && /没有写到不编造、不复述/.test(sys),
      sys.slice(0, 200));
    check('管理员上下文（默认分层）：【玩家】块含账户余额 + 独立的【玩家 · 金钱账户与币种】节，任务行点名换装 / 当前动作 / 内心想法与账户操作',
      /【设定库现状 · 在场与本轮相关条目（含玩家块）】/.test(usr) && /【玩家】/.test(usr)
      && /金钱：现金 100\.00元/.test(usr) && /【玩家 · 金钱账户与币种（\$ 金钱 行用）】/.test(usr)
      && /币种：人民币（元\/角\/分）/.test(usr) && /账户：现金（人民币 100\.00元）/.test(usr)
      && /【任务】/.test(usr) && /有人换装写 ~ 分类｜标题｜衣装:当前穿戴/.test(usr) && /角色或玩家的「当前动作」\/ 角色的「内心想法」变了写 ~ 分类｜标题｜当前动作:…（或 内心想法:…）/.test(usr) && /开户写 \$ 金钱｜\+ 账户名｜币种｜余额:金额/.test(usr),
      usr.slice(0, 300));
    const yao1 = itemOf(h, '角色', '姚曦');
    check('管理员同批落地玩家 / 角色维护：玩家年龄 17→18、衣装「黑色风衣」、当前动作写入；姚曦当前动作「在客厅招呼客人」+ 内心想法「希望客人早点走」+ 衣装「墨绿色长袍」写入；管理员写「下一步计划」按未知字段挡下（不落库）；现金 100→70 元、物品 +铜钥匙×2（随身）',
      r && r.ok === true && pl.fields['年龄'] === '18' && pl.fields['衣装'] === '黑色风衣' && pl.fields['当前动作'] === '在教室等人'
      && !!yao1 && yao1.fields['当前动作'] === '在客厅招呼客人' && yao1.fields['内心想法'] === '希望客人早点走' && yao1.fields['衣装'] === '墨绿色长袍' && !('下一步计划' in yao1.fields)
      && cashOf(h) === 7000 && !!itm && itm.qty === 2 && itm.loc === ''
      && (Number(r.skipped) || 0) >= 1,
      JSON.stringify({ r, f: pl && pl.fields, yao: yao1 && yao1.fields, cash: cashOf(h), items: pl && pl.playerExt && pl.playerExt.items }));
    const o1 = JSON.parse(h.meta.sjda_ops || '{}');
    const key1 = Object.keys(o1.patches || {})[0];
    h.ctx.chat.pop();
    fire(h, 'message_deleted');
    const pl2 = itemOf(h, '角色', '<user>');
    const yao2 = itemOf(h, '角色', '姚曦');
    check('玩家 / 角色当前动作、内心想法、衣装与 $ 行同批入楼层 patch（4 行），删楼回退：衣装与两处当前动作 / 内心想法消失、年龄回 17、现金回 100 元、物品消失',
      !!key1 && o1.patches[key1].lines.length === 4
      && pl2.fields['年龄'] === '17' && !pl2.fields['衣装'] && !pl2.fields['当前动作'] && !(yao2 && yao2.fields['当前动作']) && !(yao2 && yao2.fields['内心想法']) && !(yao2 && yao2.fields['衣装']) && cashOf(h) === 10000
      && !((pl2.playerExt && pl2.playerExt.items) || []).some((x) => x.name === '铜钥匙'),
      JSON.stringify({ key1, lines: key1 && o1.patches[key1].lines.length, f: pl2.fields, yao: yao2 && yao2.fields, cash: cashOf(h) }));
  }

  /* F8. 账户生命周期（v5.2.0 优化 3）：新建（币种/初始余额）/ 改名 / 删除（余额必须转入同币种账户，不能虚空删） */
  {
    const h = mkMgr();
    const b0 = JSON.parse(h.meta.sjda_base);
    const plInit = b0.cats.find((c) => c.name === '角色').items.find((x) => x.player === true);
    plInit.playerExt.money.currencies.push({ id: 'c2', name: '美元', symbol: '美元', units: [{ name: '美元', step: 1 }, { name: '美分', step: 100 }], rate: 7.2 });
    plInit.playerExt.money.accounts.push({ id: 'a2', name: '美元现金', cur: 'c2', balance: 5000 });
    h.meta.sjda_base = JSON.stringify(b0);
    const cc = mkCC([
      '<world_edit>\n$ 金钱｜+ 银行卡｜人民币｜余额:100元\n$ 金钱｜现金｜-100元\n</world_edit>',
      '<world_edit>\n$ 金钱｜~ 银行卡｜改名:工资卡\n</world_edit>',
      '<world_edit>\n$ 金钱｜- 工资卡\n</world_edit>',
      '<world_edit>\n$ 金钱｜- 工资卡｜转入:美元现金\n</world_edit>',
      '<world_edit>\n$ 金钱｜- 工资卡｜转入:现金\n</world_edit>',
      '<world_edit>\n$ 金钱｜+ 零钱罐｜人民币\n</world_edit>',
      '<world_edit>\n$ 金钱｜- 零钱罐\n</world_edit>',
    ]);
    h.ctx.ChatCompletionService = cc.svc;
    const accts = () => (itemOf(h, '角色', '<user>').playerExt.money.accounts || []).map((a) => ({ name: a.name, cur: a.cur, balance: a.balance }));
    const step = async (lastMes) => { if (lastMes) h.ctx.chat.push({ is_user: false, mes: lastMes }); return await h.win.__sjdaMgrNow(); };
    const r1 = await step();
    check('账户新建：$ 金钱｜+ 银行卡｜人民币｜余额:100元 + 现金 -100元 → 新账户 100 元、现金 100→0（净额不变）',
      r1 && r1.ok === true && accts().some((a) => a.name === '银行卡' && a.cur === 'c1' && a.balance === 10000)
      && accts().some((a) => a.name === '现金' && a.balance === 0),
      JSON.stringify({ r1, accts: accts() }));
    const r2 = await step('工资卡到了。');
    check('账户改名：$ 金钱｜~ 银行卡｜改名:工资卡 → 账户名变工资卡、余额 100 元不变、无重名',
      r2 && r2.ok === true && accts().some((a) => a.name === '工资卡' && a.balance === 10000)
      && !accts().some((a) => a.name === '银行卡'),
      JSON.stringify({ r2, accts: accts() }));
    const r3 = await step('工资卡丢了。');
    check('删除有余额账户不写转入 → 挡下（不能虚空删）：账户仍在、余额 100 元仍在、跳过原因写明要 转入:',
      r3 && r3.ok === true && r3.skipped === 1 && accts().some((a) => a.name === '工资卡' && a.balance === 10000)
      && openBlocks(h).some((x) => /不能直接删除/.test(String(x.problem || '')) && /转入:/.test(String(x.problem || ''))),
      JSON.stringify({ r3, accts: accts(), fb: openBlocks(h).slice(-1) }));
    const r4 = await step('把工资卡的钱转到美元账户。');
    check('删除账户转入跨币种账户 → 挡下：账户仍在、美元账户余额不变、原因写币种不同',
      r4 && r4.ok === true && r4.skipped === 1 && accts().some((a) => a.name === '工资卡' && a.balance === 10000)
      && accts().some((a) => a.name === '美元现金' && a.balance === 5000)
      && openBlocks(h).some((x) => /币种不同/.test(String(x.problem || ''))),
      JSON.stringify({ r4, accts: accts(), fb: openBlocks(h).slice(-1) }));
    const r5 = await step('工资卡销户，钱转回现金。');
    check('删除账户转入同币种账户 → 余额 100 元全额转入现金后删除（现金 0→100 元，工资卡消失）',
      r5 && r5.ok === true && r5.done === 1 && !accts().some((a) => a.name === '工资卡')
      && accts().some((a) => a.name === '现金' && a.balance === 10000),
      JSON.stringify({ r5, accts: accts() }));
    const r6 = await step('开了个零钱罐。');
    const r7 = await step('零钱罐不用了。');
    check('新建账户省略余额 = 0（$ 金钱｜+ 零钱罐｜人民币）；余额为 0 的账户可省略 转入 直接删除',
      r6 && r6.ok === true && r7 && r7.ok === true && r7.done === 1 && !accts().some((a) => a.name === '零钱罐')
      && accts().some((a) => a.name === '现金' && a.balance === 10000) && accts().some((a) => a.name === '美元现金' && a.balance === 5000),
      JSON.stringify({ r6, r7, accts: accts() }));
  }

  /* F9. 设定方向 · 立即执行（v5.2.0 优化 4）：副 API 管理员只执行跟踪中的方向（不记录正文 / 不整理），立刻生效并可按楼层重放 */
  {
    const h = mkMgr();
    h.meta.sjda_setgoals = JSON.stringify({ v: 4, list: [
      { id: 'g1', kind: 'modify', text: '把姚曦的外貌改成银发', cat: '角色', sub: '人物', target: '姚曦', on: true, done: false, from: 0, base: 0 },
      { id: 'g2', kind: 'build', text: '建一个反派王五', cat: '角色', sub: '人物', need: 1, on: true, done: false, from: 0, base: 2 },
    ] });
    const cc = mkCC([
      '<world_edit>\n~ 角色｜姚曦｜外貌:银发\n+ 角色｜王五｜性别:男｜年龄:40｜性格:阴狠｜种族:人类｜外貌:刀疤｜类别:人物｜触发:王五\n</world_edit>',
      '<world_edit>\n~ 角色｜林洋｜年龄:18\n</world_edit>',
      '<world_edit>\n不对？\n</world_edit>',
    ]);
    h.ctx.ChatCompletionService = cc.svc;
    const r = await h.win.__sjdaDirRun();
    const sys = String(((cc.calls[0] || {}).msgs[0] || {}).content || '');
    const usr = String(((cc.calls[0] || {}).msgs[1] || {}).content || '');
    check('立即执行调副 API 管理员（方向专用提示词）：规则只执行方向 / 不处理正文其它新信息；任务=【任务 · 立即执行设定方向】，上下文含方向详情（修改目标 / 建设条数进度）',
      r && r.ok === true && r.done === 2 && /本次只负责\*\*立即执行【设定方向 · 跟踪中】列出的方向\*\*/.test(sys)
      && /不要处理最近对话里的其它新信息、不要顺手整理整库/.test(sys)
      && /【任务 · 立即执行设定方向】/.test(usr) && /目标条目「姚曦」/.test(usr) && /要新增 1 条（已新增 0 条，还差 1 条/.test(usr),
      JSON.stringify({ r, sys: sys.slice(0, 120), usr: usr.slice(-240) }));
    {
      const o = JSON.parse(h.meta.sjda_ops || '{}');
      const g = JSON.parse(h.meta.sjda_setgoals || '{}').list || [];
      const g1 = g.find((x) => x.id === 'g1');
      const dk = Object.keys(o.dirPatches || {})[0];
      check('立即生效（不用等下一轮）：姚曦外貌→银发、新建王五；修改方向自动 done=true；dirLast 生效 2 条；dirPatches 挂到最近 AI 楼层',
        itemOf(h, '角色', '姚曦').fields['外貌'] === '银发' && !!itemOf(h, '角色', '王五')
        && !!g1 && g1.done === true
        && o.dirLast && o.dirLast.n === 2 && o.dirLast.floor === 2 && !o.dirLast.err
        && !!dk && Array.isArray(o.dirPatches[dk]) && o.dirPatches[dk].length === 1 && o.dirPatches[dk][0].lines.length === 2,
        JSON.stringify({ g, dirLast: o.dirLast, dirKeys: Object.keys(o.dirPatches || {}) }));
    }
    const r0 = await h.win.__sjdaDirRun();
    check('两条方向都已达成后：再点立即执行不发请求（no_goals），不打扰模型',
      r0 && r0.ok === false && r0.why === 'no_goals' && cc.calls.length === 1,
      JSON.stringify({ r0, calls: cc.calls.length }));
    h.ctx.chat.push({ is_user: false, mes: '林洋今年十八岁了。' });
    const r2 = await h.win.__sjdaMgrNow();
    {
      const o = JSON.parse(h.meta.sjda_ops || '{}');
      check('下一轮管理员在方向结果之上正常管理（林洋 17→18），不触发外部改写重置（dirPatches 与楼层补丁共存）',
        r2 && r2.ok === true && itemOf(h, '角色', '林洋').fields['年龄'] === '18'
        && Object.keys(o.patches || {}).length === 1 && Object.keys(o.dirPatches || {}).length === 1,
        JSON.stringify({ r2, patches: Object.keys(o.patches || {}).length, dirs: Object.keys(o.dirPatches || {}).length }));
    }
    h.ctx.chat.pop();
    fire(h, 'message_deleted');
    check('删掉新楼层 → 重放：林洋回 17，但方向立即执行结果（姚曦银发 / 王五）保留（dirPatches 按锚点楼层重放）',
      itemOf(h, '角色', '林洋').fields['年龄'] === '17'
      && itemOf(h, '角色', '姚曦').fields['外貌'] === '银发' && !!itemOf(h, '角色', '王五'),
      JSON.stringify({ ly: itemOf(h, '角色', '林洋').fields['年龄'], yx: itemOf(h, '角色', '姚曦').fields['外貌'], ww: !!itemOf(h, '角色', '王五') }));
    h.meta.sjda_setgoals = JSON.stringify({ v: 4, list: [{ id: 'g3', kind: 'modify', text: '把林洋改成红发', cat: '角色', target: '林洋', on: true, done: false, from: 0, base: 0 }] });
    const cc2 = mkCC(['抱歉，我不能改。']);
    h.ctx.ChatCompletionService = cc2.svc;
    const rf = await h.win.__sjdaDirRun();
    {
      const o = JSON.parse(h.meta.sjda_ops || '{}');
      check('立即执行失败（无 <world_edit>）：dirLast.err 记原因、不改设定、不增加 dirPatches',
        rf && rf.ok === false && /没有 <world_edit>/.test(String(rf.why || ''))
        && itemOf(h, '角色', '林洋').fields['外貌'] === '短发'
        && /没有 <world_edit>/.test(String((o.dirLast || {}).err || ''))
        && Object.keys(o.dirPatches || {}).length === 1,
        JSON.stringify({ rf, dirLast: o.dirLast, dirs: Object.keys(o.dirPatches || {}).length }));
    }
  }

  /* F10. 方向立即执行 + 管理本层强制重跑同层（v5.2.0 优化 4 边界）：保留方向结果、补丁 dirsFirst 重放同构 */
  {
    const h = mkMgr();
    const cc = mkCC([
      '<world_edit>\n~ 角色｜姚曦｜年龄:35\n</world_edit>',
      '<world_edit>\n~ 角色｜姚曦｜外貌:银发\n</world_edit>',
      '<world_edit>\n~ 角色｜姚曦｜年龄:36\n</world_edit>',
    ]);
    h.ctx.ChatCompletionService = cc.svc;
    const a = await h.win.__sjdaMgrNow();
    h.meta.sjda_setgoals = JSON.stringify({ v: 4, list: [{ id: 'g1', kind: 'modify', text: '把姚曦改成银发', cat: '角色', target: '姚曦', on: true, done: false, from: 0, base: 0 }] });
    // mgrRunDirections 会用 cc 第 2 条回复；但 __sjdaDirRun 已定义，直接调用
    const d = await h.win.__sjdaDirRun();
    const f = await h.win.__sjdaMgrNow();   // 强制重跑同一楼（有补丁 + dirPatches）
    {
      const o = JSON.parse(h.meta.sjda_ops || '{}');
      const pk = Object.keys(o.patches || {})[0];
      check('本层已管理 + 方向立即执行后，再点「管理本层」强制重跑：方向结果保留（外貌银发）、本层新补丁生效（年龄 36）、补丁标 dirsFirst',
        a && a.ok === true && d && d.ok === true && f && f.ok === true
        && itemOf(h, '角色', '姚曦').fields['年龄'] === '36' && itemOf(h, '角色', '姚曦').fields['外貌'] === '银发'
        && !!pk && o.patches[pk].dirsFirst === true && Object.keys(o.dirPatches || {}).length === 1,
        JSON.stringify({ a, d, f, fields: itemOf(h, '角色', '姚曦').fields, patch: pk && o.patches[pk] }));
    }
    h.ctx.chat.pop();
    fire(h, 'message_deleted');
    check('删掉该楼 → 回到基线：年龄回 34、外貌回长发（本层补丁与挂在其上的方向批次一起回退）',
      itemOf(h, '角色', '姚曦').fields['年龄'] === '34' && itemOf(h, '角色', '姚曦').fields['外貌'] === '长发'
      && Object.keys(JSON.parse(h.meta.sjda_ops || '{}').dirPatches || {}).length === 0,
      JSON.stringify({ fields: itemOf(h, '角色', '姚曦').fields, dirs: JSON.parse(h.meta.sjda_ops || '{}').dirPatches }));
  }

  /* G. 主模式（默认）不走管理员：切回 main 后 MESSAGE_RECEIVED 不调用管理员，注入恢复 world_edit_rule */
  {
    const h = makeHarness();
    h.ctx.accountStorage.setItem('sjda_mgrcfg', JSON.stringify({ mode: 'main', rounds: 4 }));
    run(h);
    h.ctx.chat = [{ is_user: true, mes: '开始' }, { is_user: false, mes: '正文。' }];
    h.meta.sjda_base = baseSeed();
    fire(h, 'GENERATION_AFTER_COMMANDS');
    let called = 0;
    h.ctx.ChatCompletionService = { async processRequest() { called++; return { content: '<world_edit></world_edit>' }; } };
    fire(h, 'message_received');
    await sleep(700);
    check('主模式：不自动调用管理员（called=0），注入里重新出现 <world_edit_rule>', called === 0 && injBase(h).includes('<world_edit_rule>'), JSON.stringify({ called, hasRule: injBase(h).includes('<world_edit_rule>') }));
  }

  /* H. 反馈随楼层清理（v5.3.4）：删楼 / swipe / 重跑同一层 → 该楼层留下的「未生效的记录」一并清理 */
  {
    /* H1. 管理员挡住关系行 → 反馈带楼层 + mkey；删掉该楼层 → 反馈清掉（不再「1 条待裁决」） */
    const h = mkMgr();
    const cc = mkCC(['<world_edit>\n= 马尔福家来信｜姚曦｜归属\n</world_edit>']);
    h.ctx.ChatCompletionService = cc.svc;
    const r = await h.win.__sjdaMgrNow();
    const o1 = JSON.parse(h.meta.sjda_ops || '{}');
    const fb1 = fbItems(h);
    check('管理员挡住关系行 → 写「未生效的记录」反馈，带楼层号（第 2 楼）与楼层键 mkey（= 最近记录 key）',
      r && r.ok === true && r.skipped === 1 && fb1.length === 1 && fb1[0].kind === '挡'
      && String(fb1[0].floor) === '2' && !!fb1[0].mkey && !!o1.last && fb1[0].mkey === o1.last.key,
      JSON.stringify({ r, fb: fb1.map((x) => ({ kind: x.kind, floor: x.floor, mkey: x.mkey })), lastKey: o1.last && o1.last.key }));
    h.ctx.chat.pop();
    fire(h, 'message_deleted');
    check('删掉该 AI 楼层 → 这层的反馈一并清掉（待裁决归零；sjda_feedback 槽删除）',
      fbItems(h).length === 0 && h.meta.sjda_feedback === undefined,
      JSON.stringify({ fb: fbItems(h), slot: h.meta.sjda_feedback }));
  }
  {
    /* H2. 只删最新层：旧楼层反馈保留，被删楼层的反馈清掉 */
    const h = mkMgr();
    const cc = mkCC([
      '<world_edit>\n= 旧物｜姚曦｜归属\n</world_edit>',
      '<world_edit>\n= 新物｜姚曦｜归属\n</world_edit>',
    ]);
    h.ctx.ChatCompletionService = cc.svc;
    await h.win.__sjdaMgrNow();               // 第 2 楼（chat[1]）
    h.ctx.chat.push({ is_user: false, mes: '姚曦又看向窗外。' });
    await h.win.__sjdaMgrNow();               // 第 3 楼（chat[2]）
    const fb2 = fbItems(h);
    check('两层各一条反馈（第 2 楼 / 第 3 楼）', fb2.length === 2 && fb2.map((x) => String(x.floor)).sort().join(',') === '2,3', JSON.stringify(fb2.map((x) => x.floor)));
    h.ctx.chat.pop();
    fire(h, 'message_deleted');
    const fb3 = fbItems(h);
    check('删第 3 楼 → 只清第 3 楼的反馈，第 2 楼那条仍在', fb3.length === 1 && String(fb3[0].floor) === '2' && /旧物/.test(fb3[0].raw), JSON.stringify(fb3.map((x) => [x.floor, x.raw])));
  }
  {
    /* H3. swipe 换掉楼层内容 → 旧反馈清掉，新版本管理结果带新 mkey 重新记入 */
    const h = mkMgr();
    const cc = mkCC([
      '<world_edit>\n= 旧称呼｜姚曦｜归属\n</world_edit>',
      '<world_edit>\n= 新称呼｜姚曦｜归属\n</world_edit>',
    ]);
    h.ctx.ChatCompletionService = cc.svc;
    await h.win.__sjdaMgrNow();
    const oldKey = (fbItems(h)[0] || {}).mkey;
    h.ctx.chat[1] = { is_user: false, mes: '不同的正文（swipe 后的新版）。', swipe_id: 1 };
    fire(h, 'message_swiped');
    await sleep(1750);
    const fbx = fbItems(h);
    check('swipe 换掉楼层 → 旧反馈被清掉；新版本的管理结果带新 mkey 记入（不再残留旧「旧称呼」）',
      fbx.length === 1 && /新称呼/.test(fbx[0].raw) && !!fbx[0].mkey && fbx[0].mkey !== oldKey,
      JSON.stringify({ oldKey, fb: fbx.map((x) => ({ raw: x.raw, mkey: x.mkey })) }));
  }
  {
    /* H4. 手动重跑同一层：旧跳过项先清，避免与新结果叠在一起 */
    const h = mkMgr();
    const cc = mkCC([
      '<world_edit>\n= 幽灵物｜姚曦｜归属\n</world_edit>',
      '<world_edit>\n~ 角色｜姚曦｜年龄:35\n</world_edit>',
    ]);
    h.ctx.ChatCompletionService = cc.svc;
    const r1 = await h.win.__sjdaMgrNow();
    const n1 = fbItems(h).length;
    const r2 = await h.win.__sjdaMgrNow();
    check('重跑同一层（管理本层）：旧跳过反馈先清掉，不残留过期「未生效的记录」',
      r1 && r1.ok === true && n1 === 1 && r2 && r2.ok === true && itemOf(h, '角色', '姚曦').fields['年龄'] === '35' && fbItems(h).length === 0,
      JSON.stringify({ n1, r2, fb: fbItems(h).map((x) => x.raw) }));
  }
  {
    /* H5. 旧数据（无 mkey）不受清理影响（保守兼容） */
    const h = mkMgr();
    h.meta.sjda_feedback = JSON.stringify({ v: 1, at: 0, runs: 0, items: [
      { id: 'fb_old', kind: '挡', cat: '', title: '未生效的记录', itemId: '', problem: '旧记录', advice: '', raw: '= 老物｜姚曦｜归属', floor: '', state: 'open', at: 0 },
    ] });
    h.ctx.chat.pop();
    fire(h, 'message_deleted');
    check('旧数据没有 mkey → 删楼不会误清它（仍留作待处理）', fbItems(h).length === 1 && fbItems(h)[0].id === 'fb_old', JSON.stringify(fbItems(h)));
  }
}

console.log('\n=== 22. 强制注入（v5.3.3）：本轮点名必进 / 不占触发配额 / 生命周期（含 swipe）/ 连带 ===');
{
  /* A. 基本：触发词没命中的历史条目 → 强注进注入；没点名不进的仍不进；不写 hits */
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([
    { name: '历史', items: [
      { id: 'h1', title: '红莲事变', fields: { '历史内容': '百年前的一场大火' }, trigger: ['红莲事变'] },
      { id: 'h2', title: '寒潮之役', fields: { '历史内容': '北境旧战' }, trigger: ['寒潮之役'] },
    ] },
    { name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1', trigger: ['林知夏'] })] },
  ]);
  h.ctx.chat = [{ is_user: true, mes: '我推开门。' }];
  h.meta.sjda_force = JSON.stringify({ ids: ['h1'], at: 0 });
  run(h);
  let v = injBase(h);
  check('强注：触发词没命中的条目也进注入', v.includes('- 红莲事变'), v.slice(0, 300));
  check('强注：没被点名且没触发的条目仍不进注入', !v.includes('- 寒潮之役') && !v.includes('- 林知夏'));
  check('强注：不写命中记录（不产生粘性）', !h.meta.sjda_hits || !JSON.parse(h.meta.sjda_hits).h1, h.meta.sjda_hits || '');

  /* 生命周期：AI 回复后仍有效（同一轮）→ swipe 仍有效 → 发出下一条用户消息后失效并删槽 */
  h.ctx.chat.push({ is_user: false, mes: '她点点头。' });
  fire(h, 'message_received');
  v = injBase(h);
  check('强注：AI 回复落地后（同一轮）仍进注入', v.includes('- 红莲事变'), v.slice(0, 300));
  fire(h, 'message_swiped');
  v = injBase(h);
  check('强注：重新生成 / swipe 仍进注入', v.includes('- 红莲事变'), v.slice(0, 300));
  h.ctx.chat.push({ is_user: true, mes: '我转身离开。' });
  fire(h, 'message_sent');
  v = injBase(h);
  check('强注：发出下一条用户消息后自动失效（不再注入）并清掉槽位', !v.includes('- 红莲事变') && h.meta.sjda_force === undefined,
    JSON.stringify({ has: v.includes('- 红莲事变'), slot: h.meta.sjda_force }));
  /* 删掉刚才那条 AI 回复让 aiDepth 回退，也不应让旧强注复活（槽已删） */
  h.ctx.chat.pop();
  fire(h, 'message_deleted');
  check('强注：槽位已清 → 删楼不会让旧强注复活', !injBase(h).includes('- 红莲事变'));
}
{
  /* B. 不占 20 条触发配额：20 条触发命中 + 1 条强注 → 21 条全进 */
  const rules = Array.from({ length: 20 }, (_, i) => {
    const n = String(i + 1).padStart(2, '0');
    return { id: 'w' + n, title: '规则' + n, fields: { '适用范围': '全城', '规则内容': '内容' + n }, trigger: ['kw' + n] };
  });
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([
    { name: '世界规则', items: rules },
    { name: '历史', items: [{ id: 'h1', title: '红莲事变', fields: { '历史内容': '百年前的大火' }, trigger: ['红莲事变'] }] },
  ]);
  h.ctx.chat = [{ is_user: true, mes: Array.from({ length: 20 }, (_, i) => 'kw' + String(i + 1).padStart(2, '0')).join(' ') }];
  h.meta.sjda_force = JSON.stringify({ ids: ['h1'], at: 0 });
  run(h);
  const v = injBase(h);
  const gotRules = (v.match(/- 规则\d\d/g) || []).length;
  check('强注不占 20 条触发配额：20 条触发全进 + 强注历史也进（共 21 条）',
    gotRules === 20 && v.includes('- 红莲事变') && rules.every((r) => v.includes('- ' + r.title)),
    JSON.stringify({ gotRules, forced: v.includes('- 红莲事变') }));
}
{
  /* C. 强注条目本身也命中触发词 → 不占它的配额：21 条触发 + 强注第 1 条 → 21 条全进（不是截到 20） */
  const rules = Array.from({ length: 21 }, (_, i) => {
    const n = String(i + 1).padStart(2, '0');
    return { id: 'w' + n, title: '规则' + n, fields: { '适用范围': '全城', '规则内容': '内容' + n }, trigger: ['kw' + n] };
  });
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([{ name: '世界规则', items: rules }]);
  h.ctx.chat = [{ is_user: true, mes: Array.from({ length: 21 }, (_, i) => 'kw' + String(i + 1).padStart(2, '0')).join(' ') }];
  h.meta.sjda_force = JSON.stringify({ ids: ['w01'], at: 0 });
  run(h);
  const v = injBase(h);
  const gotRules = (v.match(/- 规则\d\d/g) || []).length;
  check('强注且同时命中触发词：它不扣 20 触发配额（21 条触发全进）', gotRules === 21, String(gotRules));
}
{
  /* D. 停止 / 不存在 / 过期 at 的强注都作废；多条强注可同轮累积 */
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([
    { name: '历史', items: [
      { id: 'h1', title: '红莲事变', fields: { '历史内容': '百年前的大火' }, trigger: ['红莲事变'] },
      { id: 'h2', title: '寒潮之役', fields: { '历史内容': '北境旧战' }, trigger: ['寒潮之役'] },
      { id: 'h3', title: '停用旧事', fields: { '历史内容': '停用' }, trigger: ['停用旧事'], on: false },
    ] },
  ]);
  h.ctx.chat = [{ is_user: true, mes: '我推开门。' }];
  h.meta.sjda_force = JSON.stringify({ ids: ['h1', 'h2', 'h3', 'nope'], at: 0 });
  run(h);
  const v = injBase(h);
  check('多条强注同轮累积（h1 + h2 都进）；停用条目 / 不存在 id 跳过', v.includes('- 红莲事变') && v.includes('- 寒潮之役') && !v.includes('- 停用旧事'), v.slice(0, 400));

  const h2 = makeHarness();
  h2.meta.sjda_base = v2Seed([{ name: '历史', items: [{ id: 'h1', title: '红莲事变', fields: { '历史内容': '大火' }, trigger: ['红莲事变'] }] }]);
  h2.ctx.chat = [{ is_user: true, mes: '开始' }];
  h2.meta.sjda_force = JSON.stringify({ ids: ['h1'], at: 7 });   // 过期 at
  run(h2);
  check('过期槽位（at 与当前轮次不符）自动作废并删除', !injBase(h2).includes('- 红莲事变') && h2.meta.sjda_force === undefined,
    JSON.stringify({ inj: injBase(h2).slice(0, 80), slot: h2.meta.sjda_force }));
}
{
  /* E. 强制条目按「在场」处理：历史→关联人物连带；地理→祖先补齐；角色→归属器物跟随 */
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([
    { name: '地理环境', items: [
      geoSpec('北境', { '位置': '北方', '介绍': '雪原' }, { id: 'g1', trigger: ['北境'] }),
      geoSpec('寒鸦城', { '位置': '北境中部', '介绍': '边城' }, { id: 'g2', parent: 'g1', trigger: ['寒鸦城'] }),
    ] },
    { name: '角色', items: [
      roleSpec('沈砚', {}, { id: 'r2', trigger: ['沈砚'] }),
    ] },
    { name: '器物', items: [{ id: 'k1', title: '青锋剑', fields: { '介绍': '剑' }, trigger: ['青锋剑'] }] },
    { name: '历史', items: [{ id: 'h1', title: '红莲事变', fields: { '历史内容': '大火' }, trigger: ['红莲事变'] }] },
    { name: '人物关系', items: [
      { rel: { kind: 'about', a: 'h1', b: 'r1' } },
      { rel: { kind: 'own', a: 'k1', b: 'r2' } },
    ] },
  ]);
  /* r1 补进角色分类（v2Seed 关系里引用的 id 需要存在） */
  const b = JSON.parse(h.meta.sjda_base);
  const roleCat = b.cats.find((c) => c.name === '角色');
  roleCat.items.unshift(roleSpec('林知夏', {}, { id: 'r1', trigger: ['林知夏'] }));
  h.meta.sjda_base = JSON.stringify(b);
  h.ctx.chat = [{ is_user: true, mes: '我推开门。' }];
  h.meta.sjda_force = JSON.stringify({ ids: ['h1', 'g2', 'r2'], at: 0 });
  run(h);
  const v = injBase(h);
  check('强注历史 → 关联人物连带进入（林知夏）', v.includes('- 林知夏'), v.slice(0, 400));
  check('强注地理 → 祖先补齐（北境）', v.includes('- 北境') && v.includes('- 寒鸦城'), v.slice(0, 500));
  check('强注角色 → 归属器物隐式跟随（青锋剑）', v.includes('- 青锋剑'), v.slice(0, 600));
}
{
  /* F. 主 AI 模式：被挡的行带楼层 + mkey；删楼后设定回退、反馈清掉、o.last 清掉（v5.3.4） */
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([
    { name: '世界规则', items: [{ id: 'w1', title: '宵禁', fields: { '适用范围': '全城', '规则内容': '入夜禁行' } }] },
  ]);
  h.ctx.chat = [{ is_user: true, mes: '开始' }];
  run(h);
  h.ctx.chat.push({ is_user: false, mes: '正文。\n<world_edit>\n~ 世界规则｜宵禁｜规则内容:夜间禁足\n</world_edit>' });
  fire(h, 'message_received');
  h.ctx.chat.push({ is_user: false, mes: '又一轮。\n<world_edit>\n~ 世界规则｜宵禁｜规则内容:彻底禁行\n= 幽灵物｜林知夏｜归属\n</world_edit>' });
  fire(h, 'message_received');
  const fbA = fbItems(h);
  const oA = JSON.parse(h.meta.sjda_ops || '{}');
  check('主 AI 写入：被挡的行记反馈带楼层（第 3 楼）与 mkey；o.last 带 key；生效行落库',
    fbA.length === 1 && fbA[0].kind === '挡' && String(fbA[0].floor) === '3' && !!fbA[0].mkey && !!oA.last && oA.last.key === fbA[0].mkey
    && itemOf(h, '世界规则', '宵禁').fields['规则内容'] === '彻底禁行',
    JSON.stringify({ fb: fbA.map((x) => [x.floor, x.kind, x.mkey]), last: oA.last && oA.last.key }));
  h.ctx.chat.pop();
  fire(h, 'message_deleted');
  const oB = JSON.parse(h.meta.sjda_ops || '{}');
  check('删掉第 3 楼 → 设定回退到上一层（夜间禁足）、该层反馈清掉、o.last 清掉（不显示已回退楼层的旧变更）',
    itemOf(h, '世界规则', '宵禁').fields['规则内容'] === '夜间禁足' && fbItems(h).length === 0 && !oB.last,
    JSON.stringify({ rule: itemOf(h, '世界规则', '宵禁').fields['规则内容'], fb: fbItems(h), last: oB.last }));
}

console.log('\n=== 23. 动物可写外貌（v5.3.5）+ 下一步计划一次性：AI 回复落地自动清空 ===');
{
  /* A. 动物加可选「外貌」：复现真机（猫头鹰 埃罗尔带外貌 + 同批主人关系） */
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([{ name: '角色', items: [roleSpec('莫莉·韦斯莱', {}, { id: 'm1' })] }]);
  h.ctx.chat = [{ is_user: true, mes: '开始' }];
  run(h);
  aiWrite(h, [
    '+ 角色｜埃罗尔｜类别:动物｜性别:不详｜种族:猫头鹰｜外貌:浑身灰白，羽毛蓬乱蓬松，体型较大的老灰林鸮｜补充:韦斯莱家的老猫头鹰｜当前动作:腿上是卡林和罗',
    '= 埃罗尔｜莫莉·韦斯莱｜主人',
  ]);
  const er = itemOf(h, '角色', '埃罗尔');
  const relM = (catOf(h, '人物关系').items || []).find((x) => x.rel && x.rel.kind === 'master');
  check('★ 动物可写「外貌」（v5.3.5）：+ 新建动物带外貌不再被挡，同批主人关系也成功（不再连带失败）',
    !!er && er.sub === '动物' && er.fields['外貌'] === '浑身灰白，羽毛蓬乱蓬松，体型较大的老灰林鸮'
    && !!relM && relM.rel.a === er.id && relM.rel.b === 'm1'
    && !openBlocks(h).some((x) => /外貌/.test(String(x.problem || ''))),
    JSON.stringify({ er: er && er.fields, rel: relM && relM.rel, blocks: openBlocks(h).map((x) => x.problem) }));
  const va = injBase(h);
  const iRace = va.indexOf('种族：猫头鹰'), iFace = va.indexOf('外貌：浑身灰白'), iSup = va.indexOf('补充：韦斯莱家');
  check('动物注入顺序：种族 → 外貌 → 补充（外貌在种族后、补充前）', iRace >= 0 && iFace > iRace && iSup > iFace, va.slice(0, 500));
  /* 动物改外貌也允许 */
  aiWrite(h, ['~ 角色｜埃罗尔｜外貌:羽毛更乱了一些']);
  check('动物 ~ 可改外貌（字段级）', itemOf(h, '角色', '埃罗尔').fields['外貌'] === '羽毛更乱了一些' && itemOf(h, '角色', '埃罗尔').fields['种族'] === '猫头鹰', JSON.stringify(itemOf(h, '角色', '埃罗尔').fields));
}
{
  /* B. 主模式：下一步剧情（全局、仅作者）一次性 —— 注入 / AI 回复落地清空 / 删楼不复活 */
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([{ name: '角色', items: [roleSpec('林知夏', { '年龄': '17' }, { id: 'r1' })] }]);
  h.meta.sjda_story = JSON.stringify({ next: { text: '下一幕让林知夏去钟楼顶层', at: 0 } });
  h.ctx.chat = [{ is_user: true, mes: '开始' }];
  run(h);
  const inj0 = injBase(h);
  check('下一步剧情（作者填写）注入主 AI：独立块，位于 <world_auto> 之外（不写进既定事实区）',
    inj0.includes('【下一步剧情 · 本轮引导】') && inj0.includes('下一幕让林知夏去钟楼顶层')
    && inj0.indexOf('</world_auto>') >= 0 && inj0.indexOf('【下一步剧情 · 本轮引导】') > inj0.indexOf('</world_auto>'),
    inj0.slice(-600));
  check('旧「下一步计划」已从角色模板移除：base 残留该键也会被归一丢掉、不注入',
    !('下一步计划' in itemOf(h, '角色', '林知夏').fields) && !/下一步计划/.test(inj0));
  h.ctx.chat.push({ is_user: false, mes: '正文。\n<world_edit>\n~ 角色｜林知夏｜年龄:18\n</world_edit>' });
  fire(h, 'message_received');
  const st1 = JSON.parse(h.meta.sjda_story || '{"next":{"text":""}}');
  check('AI 回复落地 → 下一步剧情自动清空（story.next 为空，注入不再带）',
    !String((st1.next || {}).text || '').trim() && !/下一步剧情 · 本轮引导/.test(injBase(h)),
    JSON.stringify(st1));
  const o1 = JSON.parse(h.meta.sjda_ops || '{}');
  const pk1 = Object.keys(o1.patches || {})[0];
  check('本轮 AI 设定改动仍生效（年龄 18）、patch 保留', itemOf(h, '角色', '林知夏').fields['年龄'] === '18' && !!pk1 && o1.patches[pk1].lines.length === 1, JSON.stringify({ pk1, fields: itemOf(h, '角色', '林知夏').fields }));
  h.ctx.chat.pop();
  fire(h, 'message_deleted');
  check('删掉该 AI 楼层：设定回退（年龄 17），下一步剧情保持已清空、不复活',
    itemOf(h, '角色', '林知夏').fields['年龄'] === '17' && !/下一步剧情 · 本轮引导/.test(injBase(h)),
    JSON.stringify(itemOf(h, '角色', '林知夏').fields));
}
{
  /* C. swipe / 重新生成落地同样清空 */
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([{ name: '角色', items: [roleSpec('沈砚', {}, { id: 'r2', trigger: ['沈砚'] })] }]);
  h.meta.sjda_story = JSON.stringify({ next: { text: '下一步去钟楼', at: 0 } });
  h.ctx.chat = [{ is_user: true, mes: '开始' }, { is_user: false, mes: '正文。' }];
  run(h);
  check('swipe 前：下一步剧情在注入里', /下一步去钟楼/.test(injBase(h)), injBase(h).slice(-300));
  fire(h, 'message_swiped');
  const stC = JSON.parse(h.meta.sjda_story || '{"next":{"text":""}}');
  check('swipe / 重新生成落地 → 下一步剧情同样自动清空', !String((stC.next || {}).text || '').trim() && !/下一步去钟楼/.test(injBase(h)), JSON.stringify(stC));
}
{
  /* D. 副 API 模式：回复落地清空下一步剧情，管理员照常管理；管理员写旧字段按未知字段挡下 */
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const h = makeHarness();
  h.ctx.accountStorage.setItem('sjda_mgrcfg', JSON.stringify({ mode: 'sub', rounds: 4 }));
  h.ctx.accountStorage.setItem('sjda_orgcfg', JSON.stringify({ on: false, every: 10, profile: '', model: '', preset: '', picks: [] }));
  h.ctx.mainApi = 'openai';
  h.ctx.chatCompletionSettings = { chat_completion_source: 'openai' };
  h.ctx.getChatCompletionModel = () => 'mgr-model';
  run(h);
  h.ctx.chat = [{ is_user: true, mes: '开始' }, { is_user: false, mes: '姚曦看着窗外。' }];
  h.meta.sjda_base = v2Seed([{ name: '角色', items: [roleSpec('姚曦', { '年龄': '18' }, { id: 'c1', trigger: ['姚曦'] })] }]);
  h.meta.sjda_story = JSON.stringify({ next: { text: '下一幕姚曦出门', at: 0 } });
  fire(h, 'GENERATION_AFTER_COMMANDS');
  check('副 API 模式：下一步剧情对主 AI 生效（副模式同样注入）', /下一幕姚曦出门/.test(injBase(h)), injBase(h).slice(-300));
  const beforeFb = fbItems(h).length;
  h.ctx.ChatCompletionService = { async processRequest() { return { content: '<world_edit>\n~ 角色｜姚曦｜年龄:35\n~ 角色｜姚曦｜下一步计划:去钟楼找林洋\n</world_edit>' }; } };
  fire(h, 'message_received');
  await sleep(60);
  const st0 = JSON.parse(h.meta.sjda_story || '{"next":{"text":""}}');
  check('副 API 模式：AI 回复落地即清空下一步剧情', !String((st0.next || {}).text || '').trim(), JSON.stringify(st0));
  await sleep(750);
  check('管理员同批：年龄 35 生效；尝试写「下一步计划」被挡下（不入库、记入未生效记录）',
    itemOf(h, '角色', '姚曦').fields['年龄'] === '35' && !('下一步计划' in itemOf(h, '角色', '姚曦').fields)
    && fbItems(h).length > beforeFb && fbItems(h).slice(beforeFb).some((x) => /下一步计划/.test(String(x.raw || '') + String(x.title || '') + String(x.problem || ''))),
    JSON.stringify({ f: itemOf(h, '角色', '姚曦').fields, fb: fbItems(h).slice(beforeFb).map((x) => [x.title, x.raw, String(x.problem || '').slice(0, 80)]) }));
  h.ctx.chat.pop();
  fire(h, 'message_deleted');
  check('副模式删楼回退仍正常：年龄回 18，下一步剧情保持已清空',
    itemOf(h, '角色', '姚曦').fields['年龄'] === '18' && !/下一幕姚曦出门/.test(injBase(h)),
    JSON.stringify(itemOf(h, '角色', '姚曦').fields));
}
console.log('\n=== 24. 剧情页（v6.0.0 P4）：@ 场景 / @ 事件 / 注入 / 删楼清理 / 重跑 / 大总结 ===');
{
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const mkP4 = (chatInit) => {
    const h = makeHarness();
    h.ctx.accountStorage.setItem('sjda_mgrcfg', JSON.stringify({ mode: 'sub', rounds: 4 }));
    h.ctx.accountStorage.setItem('sjda_orgcfg', JSON.stringify({ on: false, every: 10, profile: '', model: '', preset: '', picks: [] }));
    h.ctx.mainApi = 'openai';
    h.ctx.chatCompletionSettings = { chat_completion_source: 'openai' };
    h.ctx.getChatCompletionModel = () => 'mgr-model';
    run(h);
    h.ctx.chat = chatInit || [{ is_user: true, mes: '开始。' }, { is_user: false, mes: '傍晚，林知夏和沈砚走进城南钟楼，发现半张地图。' }];
    h.meta.sjda_base = v2Seed([{ name: '角色', items: [
      roleSpec('林知夏', {}, { id: 'r1', trigger: ['林知夏'] }),
      roleSpec('沈砚', {}, { id: 'r2', trigger: ['沈砚'] }),
      animalSpec('旺财', {}, { id: 'a1', trigger: ['旺财'] }),
      { id: 'player', title: '<user>', sub: '人物', player: true, fields: { '性别': '女' }, playerExt: {} },
    ] }]);
    fire(h, 'GENERATION_AFTER_COMMANDS');
    return h;
  };
  const mkCC = (script) => {
    const calls = [];
    const list = Array.isArray(script) ? script.slice() : null;
    const svc = {
      async processRequest(payload) {
        calls.push({ msgs: JSON.parse(JSON.stringify(payload.messages || [])) });
        return { content: list ? (list.shift() || '') : script(payload) };
      },
    };
    return { calls, svc };
  };
  const storyOf = (h) => { try { return JSON.parse(h.meta.sjda_story || '{}'); } catch (e) { return {}; } };
  const skipsOf = (h) => openBlocks(h).map((x) => String(x.raw || '') + ' || ' + String(x.problem || ''));

  /* A. 管理员 @ 场景 / @ 事件 + 注入顺序 + 跨字段保留 + 截断 + 未知在场名 */
  {
    const h = mkP4();
    const cc = mkCC([
      '<world_edit>\n@ 场景｜时间:第三天 傍晚 18:20｜地点:城南钟楼顶层｜在场:林知夏、沈砚、玩家名、不存在的人｜备注:暴雨夜，只有一盏油灯\n@ 事件｜第三天 傍晚｜城南钟楼｜林知夏拿到半张地图\n@ 事件｜第三天 傍晚｜城南钟楼｜沈砚决定连夜出城\n@ 事件｜第三天 傍晚｜城南钟楼｜第三条超出上限\n~ 角色｜林知夏｜年龄:19\n</world_edit>',
      '<world_edit>\n@ 场景｜地点:城外官道\n</world_edit>',
    ]);
    h.ctx.ChatCompletionService = cc.svc;
    const r = await h.win.__sjdaMgrNow();
    {
      const m0 = cc.calls[0] || { msgs: [] };
      const sysP = String((m0.msgs[0] || {}).content || ''), usrP = String((m0.msgs[1] || {}).content || '');
      check('管理员提示词：写入格式含 @ 场景 / @ 事件 行 + 【当前场景（@ 场景 行）】/【事件流水（@ 事件 行）】段（事件 ≠ 历史）；上下文含当前场景与最近事件小节',
        /@ 场景｜时间:…｜地点:…｜在场:…｜备注:…/.test(sysP) && /@ 事件｜时间｜地点｜事件内容/.test(sysP)
        && /【当前场景（@ 场景 行）】/.test(sysP) && /【事件流水（@ 事件 行）】/.test(sysP) && /事件 ≠「历史」条目/.test(sysP)
        && /【当前场景（@ 场景 行用/.test(usrP) && /【最近事件（已记录，不要重复记/.test(usrP) && /@ 场景｜…/.test(usrP),
        usrP.slice(0, 260));
    }
    const st = storyOf(h);
    const evs = st.events || [];
    check('管理员 @ 场景：时间/地点/在场/备注写入 sjda_story.scene（在场只认角色·人物：林知夏 + 沈砚 id）',
      r && r.ok === true && st.scene && st.scene.time === '第三天 傍晚 18:20' && st.scene.place === '城南钟楼顶层'
      && Array.isArray(st.scene.present) && st.scene.present.join(',') === 'r1,r2' && st.scene.note === '暴雨夜，只有一盏油灯',
      JSON.stringify(st.scene));
    check('@ 场景 的未知 / 玩家在场名不建条目、进 skip 反馈（玩家天然在场不写进在场）',
      skipsOf(h).some((x) => /玩家名/.test(x) && /不在「角色 · 人物」里/.test(x)) && skipsOf(h).some((x) => /不存在的人/.test(x))
      && !itemOf(h, '角色', '不存在的人') && !itemOf(h, '角色', '玩家名'),
      JSON.stringify(skipsOf(h).slice(0, 3)));
    check('管理员 @ 事件：每轮最多 2 条，绑定楼层 floor=2 与 mkey；同批 ~ 年龄 19 照常生效',
      evs.length === 2 && evs[0].floor === '2' && evs[1].floor === '2' && !!evs[0].mkey && evs[0].mkey === evs[1].mkey
      && evs[0].text === '林知夏拿到半张地图' && evs[1].text === '沈砚决定连夜出城'
      && itemOf(h, '角色', '林知夏').fields['年龄'] === '19'
      && skipsOf(h).some((x) => /每轮最多记 2 条 @ 事件/.test(x)),
      JSON.stringify({ evs, fb: skipsOf(h).slice(-2), age: itemOf(h, '角色', '林知夏').fields['年龄'] }));
    {
      const o = JSON.parse(h.meta.sjda_ops || '{}');
      const key = Object.keys(o.patches || {})[0];
      check('@ 场景 / @ 事件 不进楼层补丁（patch 只有 1 行 ~ 年龄）；mgrLast 生效数含场景/事件（4）',
        !!key && o.patches[key].lines.length === 1 && /年龄/.test(o.patches[key].lines[0])
        && o.mgrLast && o.mgrLast.n === 4 && r.story === 3,
        JSON.stringify({ lines: key && o.patches[key].lines, mgrLast: o.mgrLast, r }));
    }
    {
      const v = autoOnly(h);
      const iSc = v.indexOf('【当前场景】'), iCh = v.indexOf('【剧情纪事】'), iPlayer = v.indexOf('【玩家】'), iRole = v.indexOf('【角色 · 人物】');
      check('注入顺序：<world_auto> 内 【玩家】 → 【当前场景】 → 【剧情纪事】 → 分类条目',
        iPlayer >= 0 && iSc > iPlayer && iCh > iSc && iRole > iCh, JSON.stringify({ iPlayer, iSc, iCh, iRole, v: v.slice(0, 500) }));
      check('【当前场景】格式：时间 ｜ 地点 ｜ 在场（名字）｜ 备注',
        v.includes('【当前场景】时间：第三天 傍晚 18:20 ｜ 地点：城南钟楼顶层 ｜ 在场：林知夏、沈砚 ｜ 备注：暴雨夜，只有一盏油灯'),
        v.slice(iSc, iSc + 160));
      check('【剧情纪事】只列未总结事件：1) [时间 · 地点] 事件',
        v.includes('【剧情纪事】\n最近事件：\n1) [第三天 傍晚 · 城南钟楼] 林知夏拿到半张地图\n2) [第三天 傍晚 · 城南钟楼] 沈砚决定连夜出城'),
        v.slice(iCh, iCh + 200));
    }
    /* B. 下一轮：@ 场景 只写 地点 → 其它字段保留 */
    h.ctx.chat.push({ is_user: false, mes: '两人连夜出城，走上官道。' });
    const r2 = await h.win.__sjdaMgrNow();
    const st2 = storyOf(h);
    check('@ 场景 只写变化字段：地点换成城外官道，时间 / 在场 / 备注保留原值',
      r2 && r2.ok === true && st2.scene.place === '城外官道' && st2.scene.time === '第三天 傍晚 18:20'
      && st2.scene.present.join(',') === 'r1,r2' && st2.scene.note === '暴雨夜，只有一盏油灯',
      JSON.stringify(st2.scene));
    /* C. 删楼：清该层事件；场景保留（单例最新态）；同层重跑先清旧事件 */
    h.ctx.chat.pop();
    fire(h, 'message_deleted');
    const st3 = storyOf(h);
    check('删掉第 3 楼 → 该层事件清理（剩第 2 楼 2 条）；@ 场景 随 sceneLog 自动回退到第 2 楼的 城南钟楼顶层',
      (st3.events || []).length === 2 && (st3.events || []).every((e) => e.floor === '2') && st3.scene && st3.scene.place === '城南钟楼顶层',
      JSON.stringify({ evs: st3.events, sc: st3.scene }));
    /* D. 同层重跑：第 2 楼重跑先清该层事件再按新输出写入，不叠加 */
    const cc2 = mkCC([
      '<world_edit>\n@ 事件｜第三天 傍晚｜城南钟楼｜林知夏拿到半张地图\n</world_edit>',
    ]);
    h.ctx.ChatCompletionService = cc2.svc;
    h.meta.sjda_story = JSON.stringify({ scene: st3.scene, next: { text: '', at: 0 }, events: st3.events, summaries: [] });
    h.meta.sjda_base = v2Seed([{ name: '角色', items: [
      roleSpec('林知夏', {}, { id: 'r1', trigger: ['林知夏'] }),
      roleSpec('沈砚', {}, { id: 'r2', trigger: ['沈砚'] }),
      animalSpec('旺财', {}, { id: 'a1', trigger: ['旺财'] }),
      { id: 'player', title: '<user>', sub: '人物', player: true, fields: { '性别': '女' }, playerExt: {} },
    ] }]);
    fire(h, 'GENERATION_AFTER_COMMANDS');
    const r3 = await h.win.__sjdaMgrNow();
    const st4 = storyOf(h);
    check('同层重跑（管理本层）：先清该层旧事件再写入新输出，事件不叠加（1 条）',
      r3 && r3.ok === true && (st4.events || []).length === 1 && st4.events[0].text === '林知夏拿到半张地图',
      JSON.stringify(st4.events));
    /* E. 重复事件忽略 */
    const cc3 = mkCC(['<world_edit>\n@ 事件｜第三天 傍晚｜城南钟楼｜林知夏拿到半张地图\n</world_edit>']);
    h.ctx.ChatCompletionService = cc3.svc;
    h.ctx.chat.push({ is_user: false, mes: '她把地图收好。' });
    const r4 = await h.win.__sjdaMgrNow();
    const st5 = storyOf(h);
    check('模型复述同样事件 → 忽略并进 skip（事件仍 1 条）',
      r4 && r4.ok === true && (st5.events || []).length === 1 && skipsOf(h).some((x) => /最近已记过同样的事件/.test(x)),
      JSON.stringify({ n: (st5.events || []).length, fb: skipsOf(h).slice(-1) }));
  }

  /* F. 不可变分卷大总结（v6.12.0）：生成独立 L1 分卷 / 500 字上限 / 单卷重生成 / 不再 .slice(-2) 丢卷 */
  {
    const h = mkP4();
    const longTxt = '甲'.repeat(600);
    const cc = mkCC([
      '<world_edit>\n@ 场景｜时间:第三天 傍晚｜地点:钟楼\n@ 事件｜第三天 傍晚｜钟楼｜林知夏拿到半张地图\n@ 事件｜第三天 傍晚｜钟楼｜沈砚决定连夜出城\n</world_edit>',
      longTxt,
      '第2卷总结：两人遭遇追兵。',
      '重生成第2卷：两人绕路甩开追兵。',
    ]);
    h.ctx.ChatCompletionService = cc.svc;
    const r1 = await h.win.__sjdaMgrNow();
    const s0 = storyOf(h);
    check('场景 + 2 条事件已记（总结前）', r1 && r1.ok === true && (s0.events || []).length === 2 && s0.scene.place === '钟楼' && (s0.summaries || []).length === 0, JSON.stringify({ s0 }));

    const g1 = await h.win.__sjdaStorySum();
    const s1 = storyOf(h);
    const sum1 = (s1.summaries || [])[0];
    check('生成第 1 卷 L1：调副 API 模型（规则+上下文），独立分卷（≤500 字智能截断）、记录 level/seq/childIds/eventIds/楼层/模型',
      g1 && g1.ok === true && (s1.summaries || []).length === 1 && !!sum1 && sum1.level === 1 && sum1.seq === 1
      && sum1.text.length === 500 && sum1.childIds.length === 2 && sum1.eventIds.length === 2
      && sum1.fromFloor === '2' && sum1.toFloor === '2' && !!sum1.model,
      JSON.stringify({ g1: g1 && g1.ok, sum: sum1 && { lv: sum1.level, seq: sum1.seq, len: sum1.text.length, ids: sum1.eventIds, from: sum1.fromFloor, to: sum1.toFloor, model: sum1.model } }));
    {
      const m0 = cc.calls[1] || { msgs: [] };
      const sysS = String((m0.msgs[0] || {}).content || ''), usrS = String((m0.msgs[1] || {}).content || '');
      check('L1 分卷提示词：命题保真 / 时间锚点 / 与设定库去重 / ≤500 字 / 只输出正文',
        /剧情分卷纪要员/.test(sysS) && /命题保真/.test(sysS) && /与设定库分工去重/.test(sysS) && /500 字/.test(sysS) && /只输出总结正文/.test(sysS)
        && /【本卷待归档事件/.test(usrS) && /林知夏拿到半张地图/.test(usrS)
        && /【当前场景参考】/.test(usrS) && /【任务】/.test(usrS),
        usrS.slice(0, 260));
    }
    {
      const v = autoOnly(h);
      check('注入：全部事件已归卷 → 【剧情纪事】含 [第1卷 …] 且不再列最近事件',
        v.includes('【剧情纪事】\n[第1卷') && v.includes(sum1.text) && v.indexOf('最近事件：') < 0,
        v.slice(v.indexOf('【剧情纪事】'), v.indexOf('【剧情纪事】') + 80));
    }
    /* 新事件（第 3 楼）→ 注入变成 [第1卷] + 最近事件 1 条 */
    const ccNext = mkCC(['<world_edit>\n@ 事件｜第四天 清晨｜城外官道｜两人遇到追兵\n</world_edit>', '第2卷总结：两人遭遇追兵。', '重生成第2卷：两人绕路甩开追兵。']);
    h.ctx.ChatCompletionService = ccNext.svc;
    h.ctx.chat.push({ is_user: false, mes: '第四天清晨，两人在官道上遇到追兵。' });
    const r2 = await h.win.__sjdaMgrNow();
    const s2 = storyOf(h);
    check('新楼层记事件（第 3 楼）→ 注入保留第1卷 + 仅列未归卷事件（1 条）',
      r2 && r2.ok === true && (s2.events || []).length === 3
      && autoOnly(h).includes('[第1卷')
      && autoOnly(h).includes('最近事件：\n1) [第四天 清晨 · 城外官道] 两人遇到追兵'),
      autoOnly(h).slice(autoOnly(h).indexOf('【剧情纪事】'), autoOnly(h).indexOf('【剧情纪事】') + 260));
    /* 再生成：仅压缩新事件为第 2 卷（绝不把第 1 卷 eventIds 混进去） */
    const g2 = await h.win.__sjdaStorySum();
    const s3 = storyOf(h);
    check('再生成分卷：新增独立第 2 卷（不混压第 1 卷，eventIds 仅含第 3 楼 1 条）',
      g2 && g2.ok === true && (s3.summaries || []).length === 2
      && s3.summaries[0].seq === 1 && s3.summaries[0].text.length === 500
      && s3.summaries[1].seq === 2 && s3.summaries[1].text === '第2卷总结：两人遭遇追兵。'
      && s3.summaries[1].eventIds.length === 1 && s3.summaries[1].fromFloor === '3' && s3.summaries[1].toFloor === '3',
      JSON.stringify(s3.summaries.map((x) => ({ seq: x.seq, t: x.text.slice(0, 20), ids: x.eventIds, f: x.fromFloor, to: x.toFloor }))));
    check('两卷同时注入：[第1卷] + [第2卷] 且无最近事件',
      autoOnly(h).includes('[第1卷') && autoOnly(h).includes('[第2卷') && autoOnly(h).includes('第2卷总结：两人遭遇追兵。') && !autoOnly(h).includes('最近事件：'),
      autoOnly(h).slice(autoOnly(h).indexOf('【剧情纪事】')));
    /* 单卷重生成：原地替换第 2 卷，不动第 1 卷 */
    const g3 = await h.win.__sjdaStorySum({ regen: true, targetId: s3.summaries[1].id });
    const s4 = storyOf(h);
    check('单卷重生成：原地更新第 2 卷，第 1 卷完整不变',
      g3 && g3.ok === true && (s4.summaries || []).length === 2
      && s4.summaries[0].id === s3.summaries[0].id && s4.summaries[0].text === s3.summaries[0].text
      && s4.summaries[1].id === s3.summaries[1].id && s4.summaries[1].text === '重生成第2卷：两人绕路甩开追兵。',
      JSON.stringify(s4.summaries.map((x) => ({ id: x.id, seq: x.seq, t: x.text.slice(0, 20) }))));
    const g4 = await h.win.__sjdaStorySum();
    check('没有未归卷事件时点生成 → 不调用模型、提示无新事件（summaries 不变）',
      g4 && g4.ok === false && g4.why === 'no_events' && (storyOf(h).summaries || []).length === 2, JSON.stringify(g4));
    /* 再生成第 3 卷：永久保留全部 3 卷，不再 .slice(-2) 丢弃 */
    const ccMore = mkCC(['第3卷：' + '乙'.repeat(20)]);
    h.ctx.ChatCompletionService = ccMore.svc;
    {
      const stX = storyOf(h);
      stX.events.push({ id: 'evx', floor: '', mkey: '', time: '', place: '', text: '手记事件', at: 1 });
      h.meta.sjda_story = JSON.stringify(stX);
    }
    const g5 = await h.win.__sjdaStorySum();
    const s5 = storyOf(h);
    check('超过 2 卷 → 全部永久保留（共 3 卷，不丢弃第 1 卷）',
      g5 && g5.ok === true && (s5.summaries || []).length === 3 && s5.summaries[2].seq === 3 && s5.summaries[2].text.indexOf('第3卷') === 0,
      JSON.stringify(s5.summaries.map((x) => ({ seq: x.seq, t: x.text.slice(0, 10) }))));
  }

  /* G. 自动分卷大总结（默认 30 轮 · 默认关 · 副 API 管理员完成后触发） */
  {
    const mkAuto = (autoOn) => {
      const msgs = [{ is_user: true, mes: '开始。' }];
      for (let i = 0; i < 30; i++) msgs.push({ is_user: false, mes: '第' + (i + 1) + '轮正文。' });
      const h = mkP4(msgs);
      h.meta.sjda_story = JSON.stringify({
        scene: { time: '', place: '', present: [], note: '', at: 0 },
        next: { text: '', at: 0 },
        events: [{ id: 'ev_seed', floor: '1', mkey: '', time: '第1天', place: '茶馆', text: '开端事件', at: 1 }],
        summaries: [],
        autoSum: autoOn,
        autoSumAt: 0,
        sumCfg: { rounds: 30, events: 20, keepRecent: 0, autoL2: true, l2Batch: 4, l2KeepRecent: 2 },
      });
      return h;
    };
    const hOff = mkAuto(false);
    const ccOff = mkCC(['<world_edit>\n@ 事件｜第30轮｜钟楼｜拿到地图\n</world_edit>']);
    hOff.ctx.ChatCompletionService = ccOff.svc;
    await hOff.win.__sjdaMgrNow();
    await sleep(80);
    check('关闭自动大总结（autoSum=false）：第 30 轮管理员记了事件，不会自动生成总结（只调用 1 次模型）',
      (storyOf(hOff).summaries || []).length === 0 && (storyOf(hOff).events || []).length === 2 && ccOff.calls.length === 1,
      JSON.stringify({ sums: (storyOf(hOff).summaries || []).length, events: (storyOf(hOff).events || []).length, calls: ccOff.calls.length }));

    const hOn = mkAuto(true);
    const ccOn = mkCC(['<world_edit>\n@ 事件｜第30轮｜钟楼｜拿到地图\n</world_edit>', '自动总结：第 30 轮拿到地图。']);
    hOn.ctx.ChatCompletionService = ccOn.svc;
    await hOn.win.__sjdaMgrNow();
    await sleep(120);
    const stOn = storyOf(hOn);
    check('默认开启自动大总结：第 30 轮管理员完成后自动调用模型封卷（第 2 次调用），autoSumAt 记 30',
      (stOn.summaries || []).length === 1 && stOn.summaries[0].text === '自动总结：第 30 轮拿到地图。'
      && Number(stOn.autoSumAt) === 30 && ccOn.calls.length === 2,
      JSON.stringify({ sums: (stOn.summaries || []).map((x) => x.text), calls: ccOn.calls.length, at: stOn.autoSumAt }));
    check('自动总结注入：【剧情纪事】[第1卷 …] 生效',
      autoOnly(hOn).includes('【剧情纪事】\n[第1卷') && autoOnly(hOn).includes('自动总结：第 30 轮拿到地图。'),
      autoOnly(hOn).slice(autoOnly(hOn).indexOf('【剧情纪事】')));
    /* 同一轮再跑管理员：autoSumAt 已记 30 → 不再重复触发自动总结 */
    const ccAgain = mkCC(['<world_edit>\n~ 角色｜林知夏｜年龄:20\n</world_edit>']);
    hOn.ctx.ChatCompletionService = ccAgain.svc;
    await hOn.win.__sjdaMgrNow();
    await sleep(120);
    check('同一轮（aiN=30）再次管理 → 不重复触发自动总结（只调用 1 次模型）',
      ccAgain.calls.length === 1 && (storyOf(hOn).summaries || []).length === 1,
      JSON.stringify({ calls: ccAgain.calls.length, sums: (storyOf(hOn).summaries || []).length }));
  }
}

console.log('\n=== 25. 整库维护（v6.0.0 P5）：整理 / 修复 / 简化 / 按分类重建 / 预览 diff / 应用新基线 / 撤销 ===');
{
  const mkMt = (catsSpec) => {
    const h = makeHarness();
    h.ctx.accountStorage.setItem('sjda_mgrcfg', JSON.stringify({ mode: 'sub', rounds: 4 }));
    h.ctx.accountStorage.setItem('sjda_orgcfg', JSON.stringify({ on: false, every: 10, profile: '', model: '', preset: '', picks: [] }));
    h.ctx.mainApi = 'openai';
    h.ctx.chatCompletionSettings = { chat_completion_source: 'openai' };
    h.ctx.getChatCompletionModel = () => 'maint-model';
    run(h);
    h.ctx.chat = [{ is_user: true, mes: '开始。' }, { is_user: false, mes: '林知夏走进了钟楼。' }];
    h.meta.sjda_base = v2Seed(catsSpec || [
      { name: '地理环境', items: [geoSpec('北京', { 介绍: '北方都城' }, { id: 'g1', trigger: ['北京'] })] },
      { name: '角色', items: [
        roleSpec('林知夏', { '外貌': '短发', '种族': '人类' }, { id: 'r1', trigger: ['林知夏', '林知'] }),
        roleSpec('沈砚', { '外貌': '不详', '种族': '人类' }, { id: 'r2', trigger: ['沈砚'], lock: true }),
        roleSpec('陆沉', { '外貌': '高瘦', '种族': '人类' }, { id: 'r3', trigger: ['陆沉'] }),
        { id: 'player', title: '<user>', sub: '人物', player: true, fields: { '性别': '女', '年龄': '17', '种族': '人类', '外貌': '黑发', '性格': '温和' }, playerExt: {} },
      ] },
      { name: '器物', items: [
        { id: 'k1', title: '青锋剑', fields: { '介绍': '一柄很长的剑的介绍' }, trigger: ['青锋剑', '剑'] },
        { id: 'k2', title: '旧符', fields: { '介绍': '一张旧符' }, trigger: ['旧符'] },
      ] },
      { name: '历史', items: [
        { id: 'h1', title: '旧事', fields: { '历史内容': '很久以前的事' }, trigger: ['旧事'] },
        { id: 'h2', title: '旧事', fields: { '历史内容': '另一段旧事' }, trigger: ['旧事'] },
      ] },
      { name: '人物关系', items: [
        { rel: { kind: 'own', a: 'k1', b: 'r1' } },
      ] },
    ]);
    fire(h, 'GENERATION_AFTER_COMMANDS');
    return h;
  };
  const mkCC = (script) => {
    const calls = [];
    const list = Array.isArray(script) ? script.slice() : null;
    const svc = {
      async processRequest(payload) {
        calls.push({ msgs: JSON.parse(JSON.stringify(payload.messages || [])) });
        return { content: list ? (list.shift() || '<world_edit>\n</world_edit>') : script(payload) };
      },
    };
    return { calls, svc };
  };
  const storyOf = (h) => { try { return JSON.parse(h.meta.sjda_story || '{}'); } catch (e) { return {}; } };
  const trigOf = (h, title) => (itemOf(h, '器物', title) || itemOf(h, '角色', title) || {}).trigger || [];
  const relsOf = (h) => (catOf(h, '人物关系').items || []).map((x) => ({ k: x.rel.kind, a: x.rel.a, b: x.rel.b, ab: x.rel.ab || '', ba: x.rel.ba || '' }));

  /* A. 整理（全库）：按分类分批调模型 → 预览 diff（改/关系/跳过/报告）→ 应用（新基线 + 快照）→ 撤销 */
  {
    const h = mkMt();
    const cc = mkCC([
      '<world_edit>\n</world_edit>',                                                              // 地理环境
      '<world_edit>\n~ 角色｜林知夏｜触发:林知夏\n~ 角色｜林知夏｜外貌:长发\n~ 角色｜沈砚｜触发:沈砚1\n= 陆沉｜林知夏｜甲称:同学｜乙称:同桌\n$ 金钱｜现金｜-10元\n</world_edit>', // 角色
      '<world_edit>\n~ 器物｜青锋剑｜触发:青锋剑\n- 器物｜青锋剑\n+ 器物｜铁尺｜介绍:一柄铁尺\n</world_edit>', // 器物
      '<world_edit>\n</world_edit>',                                                              // 历史
    ]);
    h.ctx.ChatCompletionService = cc.svc;
    const pv = await h.win.__sjdaMaintPreview({ mode: '整理', cats: [], add: '' });
    check('整理·全库：按有内容的分类分批调用模型（地理环境/角色/器物/历史 = 4 次），规则与上下文含模式/范围/字段模板',
      cc.calls.length === 4 && pv && pv.mode === '整理' && pv.catsDone.join('|') === '地理环境|角色|器物|历史'
      && /维护模式 · 整理/.test(String((cc.calls[1].msgs[0] || {}).content || ''))
      && /本批分类：角色（第 2 \/ 4 批）/.test(String((cc.calls[1].msgs[1] || {}).content || ''))
      && /【设定库目录（全部条目与现有关系/.test(String((cc.calls[1].msgs[1] || {}).content || ''))
      && /【本批条目全文（分类：角色）】/.test(String((cc.calls[1].msgs[1] || {}).content || '')),
      JSON.stringify({ n: cc.calls.length, cats: pv && pv.catsDone }));
    check('预览 diff：林知夏 触发 收敛（林知夏、林知 → 林知夏）；青锋剑 触发（青锋剑、剑 → 青锋剑）；不改内容字段',
      pv.diff.changed.length === 2
      && pv.diff.changed.some((c) => c.title === '林知夏' && c.ctrls.some((x) => x.k === '触发' && x.old === '林知夏、林知' && x.new === '林知夏'))
      && pv.diff.changed.some((c) => c.title === '青锋剑' && c.ctrls.some((x) => x.k === '触发' && x.old === '青锋剑、剑' && x.new === '青锋剑')),
      JSON.stringify(pv.diff.changed));
    check('预览关系变化：新增 角色关系 陆沉 ↔ 林知夏（甲称 同学 / 乙称 同桌）',
      pv.diff.relsAdded.length === 1 && pv.diff.relsAdded[0].label === '角色关系' && pv.diff.relsAdded[0].a === '陆沉' && pv.diff.relsAdded[0].b === '林知夏'
      && pv.diff.relsAdded[0].ab === '同学' && pv.diff.relsAdded[0].ba === '同桌', JSON.stringify(pv.diff.relsAdded));
    check('整理闸门：~ 内容字段被挡（整理只改控制项）、+ 新建被挡、- 删除被挡、$ 行被挡；锁定条目改外貌被引擎挡下',
      pv.skips.some((x) => /整理只改控制项/.test(x.why) && /外貌/.test(x.why))
      && pv.skips.some((x) => /整理不改条目结构（不新建条目）/.test(x.why))
      && pv.skips.some((x) => /整理不删除条目/.test(x.why))
      && pv.skips.some((x) => /维护只接受 \+ ~ - = - = 行/.test(x.why))
      && pv.skips.some((x) => /已锁定，AI 不可修改/.test(x.why))
      && !pv.diff.changed.some((c) => c.title === '沈砚'),
      JSON.stringify(pv.skips));
    check('整理报告：重名（旧事 ×2）/ 触发词冗余（林知夏 ⊃ 林知）/ 无任何关系的条目（陆沉）',
      pv.report.some((x) => /重名：「历史」里「旧事」出现 2 次/.test(x))
      && pv.report.some((x) => /触发词.*「林知夏」.*「林知」/.test(x))
      && pv.report.some((x) => /无任何关系的条目.*陆沉/.test(x)),
      JSON.stringify(pv.report));
    /* 先制造一个楼层补丁，验证「应用 = 新基线」清空补丁 */
    h.meta.sjda_ops = JSON.stringify({ v: 1, basis: { base: JSON.parse(h.meta.sjda_base), at: 1, n: 2 }, patches: { 'k-old': { lines: ['~ 角色｜林知夏｜年龄:18'] } }, dirPatches: {} });
    const mt = h.win.__sjdaMaintApply({ del: false });
    check('确认应用：写入新设定（触发词收敛、新增角色关系 陆沉↔林知夏）',
      trigOf(h, '林知夏').join(',') === '林知夏' && trigOf(h, '青锋剑').join(',') === '青锋剑'
      && relsOf(h).some((x) => x.k === 'role' && x.a === 'r3' && x.b === 'r1' && x.ab === '同学' && x.ba === '同桌')
      && itemOf(h, '角色', '林知夏').fields['外貌'] === '短发',
      JSON.stringify({ tr: trigOf(h, '林知夏'), rels: relsOf(h) }));
    {
      const o = JSON.parse(h.meta.sjda_ops || '{}');
      check('应用 = 新基线：ops.basis.base = 新设定、清空楼层补丁 / 方向补丁；记录 o.maint（模式/范围/生效/跳过/模型/条目与字数 fromTo）',
        o.basis && o.basis.base && JSON.stringify(o.basis.base) !== '' && Object.keys(o.patches || {}).length === 0 && Object.keys(o.dirPatches || {}).length === 0
        && o.maint && o.maint.mode === '整理' && Array.isArray(o.maint.cats) && o.maint.cats.length === 0
        && o.maint.n === 3 && o.maint.skipN >= 5 && !!o.maint.model && o.maint.fromTo && Array.isArray(o.maint.fromTo.items) && o.maint.fromTo.items[0] === 8 && o.maint.fromTo.items[1] === 8
        && Array.isArray(o.maint.fromTo.chars),
        JSON.stringify({ basis: !!o.basis, patches: Object.keys(o.patches || {}).length, maint: o.maint }));
    }
    {
      const snap = JSON.parse(h.meta.sjda_maint_snap || '{}');
      check('维护前快照 sjda_maint_snap：保留维护前 base（林知夏 触发仍 林知夏、林知；无 陆沉↔林知夏 关系）',
        !!snap.base && snap.base.cats.some((c) => c.name === '角色' && (c.items || []).some((it) => it.title === '林知夏'))
        && JSON.stringify(snap.base.cats.find((c) => c.name === '角色').items.find((it) => it.title === '林知夏').trigger) === JSON.stringify(['林知夏', '林知'])
        && !(snap.base.cats.find((c) => c.name === '人物关系') || { items: [] }).items.some((x) => x.rel && x.rel.kind === 'role'),
        JSON.stringify(Object.keys(snap)));
    }
    /* 撤销这次维护 */
    h.win.__sjdaMaintUndo();
    const oU = JSON.parse(h.meta.sjda_ops || '{}');
    check('撤销这次维护：恢复维护前设定（触发词回原值、新关系消失）、新基线重新登记、删快照与 maint 记录',
      trigOf(h, '林知夏').join(',') === '林知夏,林知' && trigOf(h, '青锋剑').join(',') === '青锋剑,剑'
      && !relsOf(h).some((x) => x.k === 'role' && x.a === 'r3')
      && h.meta.sjda_maint_snap === undefined && !oU.maint
      && oU.basis && JSON.stringify(oU.basis.base.cats.find((c) => c.name === '角色').items.find((it) => it.title === '林知夏').trigger) === JSON.stringify(['林知夏', '林知']),
      JSON.stringify({ tr: trigOf(h, '林知夏'), snap: h.meta.sjda_maint_snap, maint: oU.maint }));
  }

  /* B. 修复：补必填 / 换占位值 / 错分类迁移（待删默认不删，勾选才删）/ 玩家保护 / 关系修正 */
  {
    const mkRep = () => mkMt([
      { name: '角色', items: [
        { id: 'r1', title: '林知夏', sub: '人物', fields: { '性别': '女', '年龄': '17', '性格': '温和', '种族': '人类', '外貌': '短发' }, trigger: ['林知夏'] },
        { id: 'r2', title: '沈砚', sub: '人物', fields: { '性别': '男', '年龄': '20', '种族': '人类', '外貌': '不详' }, trigger: ['沈砚'] },  // 缺 性格，外貌 占位
        { id: 'r3', title: '陆沉', sub: '人物', fields: { '性别': '男', '年龄': '30', '性格': '冷', '种族': '人类', '外貌': '高瘦' }, trigger: ['陆沉'] },
        { id: 'player', title: '<user>', sub: '人物', player: true, fields: { '性别': '女', '年龄': '17', '种族': '人类', '外貌': '黑发' }, playerExt: {} },
      ] },
    ]);
    const cc = mkCC([
      '<world_edit>\n~ 角色｜沈砚｜性格:冷静｜外貌:银发\n- 角色｜陆沉\n+ 器物｜陆沉｜介绍:一柄旧刀｜触发:陆沉\n- 角色｜<user>\n= 沈砚｜林知夏｜甲称:同学｜乙称:同桌\n</world_edit>',
    ]);
    const h = mkRep();
    h.ctx.ChatCompletionService = cc.svc;
    const pv = await h.win.__sjdaMaintPreview({ mode: '修复', cats: ['角色'], add: '不要编造' });
    check('修复·按分类：只调 1 次模型；追加要求进入上下文；~ 补缺失字段（性格 空→冷静）并替换占位值（外貌 不详→银发）',
      cc.calls.length === 1 && /本批分类：角色（第 1 \/ 1 批）/.test(String((cc.calls[0].msgs[1] || {}).content || ''))
      && /不要编造/.test(String((cc.calls[0].msgs[1] || {}).content || ''))
      && pv.diff.changed.length === 1 && pv.diff.changed[0].title === '沈砚'
      && pv.diff.changed[0].fields.some((f) => f.k === '性格' && f.old === '' && f.new === '冷静')
      && pv.diff.changed[0].fields.some((f) => f.k === '外貌' && f.old === '不详' && f.new === '银发'),
      JSON.stringify(pv.diff.changed));
    check('修复：错分类迁移 `- 角色｜陆沉` 进待删（默认不删）、`+ 器物｜陆沉` 进新增；玩家条目 `- 角色｜<user>` 被引擎挡下',
      pv.pendingDels.length === 1 && /- 角色｜陆沉/.test(pv.pendingDels[0].raw)
      && pv.diff.added.length === 1 && pv.diff.added[0].cat === '器物' && pv.diff.added[0].title === '陆沉'
      && pv.skips.some((x) => /玩家条目不能删除/.test(x.why)),
      JSON.stringify({ dels: pv.pendingDels.map((x) => x.raw), added: pv.diff.added, fb: pv.skips }));
    /* 应用但不勾选删除：旧 角色 陆沉 仍在，新 器物 陆沉 已建 */
    const mt1 = h.win.__sjdaMaintApply({ del: false });
    check('应用（不勾选删除）：沈砚 修好；器物 陆沉 新建；角色 陆沉 保留；maint.skipN 含未勾选待删',
      itemOf(h, '角色', '沈砚').fields['性格'] === '冷静' && itemOf(h, '角色', '沈砚').fields['外貌'] === '银发'
      && !!itemOf(h, '器物', '陆沉') && !!itemOf(h, '角色', '陆沉') && mt1 && mt1.skipN >= 1,
      JSON.stringify({ mt: mt1, r2: itemOf(h, '角色', '沈砚') && itemOf(h, '角色', '沈砚').fields }));
    /* 撤销后重新预览并勾选删除 */
    h.win.__sjdaMaintUndo();
    const cc2 = mkCC(['<world_edit>\n- 角色｜陆沉\n+ 器物｜陆沉｜介绍:一柄旧刀｜触发:陆沉\n</world_edit>']);
    h.ctx.ChatCompletionService = cc2.svc;
    const pv2 = await h.win.__sjdaMaintPreview({ mode: '修复', cats: ['角色'] });
    const mt2 = h.win.__sjdaMaintApply({ del: true });
    check('应用（勾选删除）：角色 陆沉 被删（其关系一并清）、器物 陆沉 新建；记录生效 2 条',
      !itemOf(h, '角色', '陆沉') && !!itemOf(h, '器物', '陆沉') && mt2 && mt2.n === 2,
      JSON.stringify({ mt: mt2, r3: !!itemOf(h, '角色', '陆沉'), k: !!itemOf(h, '器物', '陆沉') }));
  }

  /* C. 简化：只压缩内容字段；关系 / 新建 / 删除 / 控制项都被挡 */
  {
    const h = mkMt();
    const cc = mkCC(['<world_edit>\n~ 角色｜林知夏｜外貌:短发，穿校服\n= 陆沉｜林知夏｜甲称:同学｜乙称:同桌\n+ 器物｜铁尺｜介绍:x\n- 角色｜陆沉\n~ 角色｜林知夏｜触发:新名\n</world_edit>']);
    h.ctx.ChatCompletionService = cc.svc;
    const pv = await h.win.__sjdaMaintPreview({ mode: '简化', cats: ['角色'] });
    check('简化：只允许 ~ 压缩内容字段（外貌 旧→新）；关系 / 新建 / 删除 / 控制项全部进跳过',
      pv.diff.changed.length === 1 && pv.diff.changed[0].title === '林知夏' && pv.diff.changed[0].fields.some((f) => f.k === '外貌' && f.new === '短发，穿校服')
      && pv.diff.relsAdded.length === 0 && pv.diff.added.length === 0 && pv.pendingDels.length === 0
      && pv.skips.some((x) => /简化不改关系/.test(x.why))
      && pv.skips.some((x) => /简化不改条目结构（不新建条目）/.test(x.why))
      && pv.skips.some((x) => /简化不删除条目/.test(x.why))
      && pv.skips.some((x) => /简化只压缩内容字段，不改控制项「触发」/.test(x.why)),
      JSON.stringify({ chg: pv.diff.changed, sk: pv.skips }));
  }

  /* D. 重建（按分类）：重写内容 / 新增 / 待删默认不删；同标题条目保留原 id */
  {
    const h = mkMt();
    const cc = mkCC(['<world_edit>\n~ 器物｜青锋剑｜介绍:一柄寒铁长剑｜特殊功能:破甲\n+ 器物｜铁尺｜介绍:一柄铁尺｜触发:铁尺\n- 器物｜旧符\n</world_edit>']);
    h.ctx.ChatCompletionService = cc.svc;
    const pv = await h.win.__sjdaMaintPreview({ mode: '重建', cats: ['器物'] });
    check('重建·按分类：只处理所选分类（1 次调用）；~ 重写内容字段 + 补字段；+ 新增单列为 ＋新增；- 进待删',
      cc.calls.length === 1 && pv.catsDone.join('|') === '器物'
      && pv.diff.changed.length === 1 && pv.diff.changed[0].title === '青锋剑'
      && pv.diff.changed[0].fields.some((f) => f.k === '介绍' && f.new === '一柄寒铁长剑')
      && pv.diff.changed[0].fields.some((f) => f.k === '特殊功能' && f.old === '' && f.new === '破甲')
      && pv.diff.added.length === 1 && pv.diff.added[0].title === '铁尺'
      && pv.pendingDels.length === 1 && /- 器物｜旧符/.test(pv.pendingDels[0].raw),
      JSON.stringify({ chg: pv.diff.changed, add: pv.diff.added, del: pv.pendingDels }));
    const mt = h.win.__sjdaMaintApply({ del: false });
    check('重建应用（不勾选删除）：青锋剑 id 保持 k1、内容重写；铁尺新建并带触发词；旧符仍在',
      itemOf(h, '器物', '青锋剑') && itemOf(h, '器物', '青锋剑').id === 'k1'
      && itemOf(h, '器物', '青锋剑').fields['介绍'] === '一柄寒铁长剑' && itemOf(h, '器物', '青锋剑').fields['特殊功能'] === '破甲'
      && !!itemOf(h, '器物', '铁尺') && JSON.stringify(itemOf(h, '器物', '铁尺').trigger) === JSON.stringify(['铁尺'])
      && !!itemOf(h, '器物', '旧符') && mt && mt.mode === '重建' && mt.cats.join(',') === '器物',
      JSON.stringify({ k1: itemOf(h, '器物', '青锋剑') && { id: itemOf(h, '器物', '青锋剑').id, f: itemOf(h, '器物', '青锋剑').fields }, mt }));
    /* 重新预览并勾选删除 */
    h.win.__sjdaMaintUndo();
    const cc2 = mkCC(['<world_edit>\n- 器物｜旧符\n</world_edit>']);
    h.ctx.ChatCompletionService = cc2.svc;
    const pv2 = await h.win.__sjdaMaintPreview({ mode: '重建', cats: ['器物'] });
    const mt2 = h.win.__sjdaMaintApply({ del: true });
    check('重建应用（勾选删除）：旧符被删；待删未勾选时记录在 skipN',
      !itemOf(h, '器物', '旧符') && mt2 && mt2.n === 1,
      JSON.stringify({ mt: mt2, old: !!itemOf(h, '器物', '旧符') }));
  }

  /* E. 空范围 / 无改动 */
  {
    const h = mkMt();
    const cc = mkCC(['<world_edit>\n</world_edit>']);
    h.ctx.ChatCompletionService = cc.svc;
    let errMsg = '';
    try { await h.win.__sjdaMaintPreview({ mode: '修复', cats: ['世界规则'] }); } catch (e) { errMsg = String((e && e.message) || e); }
    check('所选分类无条目 → 抛错「所选范围内没有可维护的条目」（不调用模型）', /没有可维护的条目/.test(errMsg) && cc.calls.length === 0, errMsg);
    const pv0 = await h.win.__sjdaMaintPreview({ mode: '整理', cats: ['角色'] });
    check('模型返回空区块 → 预览无改动、canApply=false、跳过为空',
      pv0 && pv0.canApply === false && pv0.diff.changed.length === 0 && pv0.skips.length === 0 && cc.calls.length === 1,
      JSON.stringify({ can: pv0 && pv0.canApply, calls: cc.calls.length, sk: pv0 && pv0.skips }));
    const mtNone = h.win.__sjdaMaintApply({});
    check('无改动时应用被拒（不写基线、不存快照）', !mtNone && h.meta.sjda_maint_snap === undefined, JSON.stringify(mtNone));
  }
}

console.log('\n=== 26. v6.1.0：习惯 / 性癖字段（人物 + 玩家；动物有习惯、无性癖；非必填；爱好之后） ===');
{
  const mkPlayer = (fields) => ({ title: '林知夏', id: 'player', player: true, sub: '人物', fields: fields || {}, playerExt: {} });
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([
    { name: '角色', items: [
      roleSpec('沈砚', { '爱好': '看档案', '习惯': '思考时爱转笔', '性癖': '喜欢被摸头', '补充': '左眼角有颗泪痣' }, { id: 'r1', trigger: ['沈砚'] }),
      animalSpec('旺财', { '习惯': '爱追蝴蝶' }, { id: 'a1', trigger: ['旺财'] }),
      mkPlayer({ '性别': '女', '年龄': '17', '种族': '人类', '外貌': '短发', '衣装': '校服', '爱好': '看书' }),
    ] },
  ]);
  h.ctx.chat = [{ is_user: false, mes: '沈砚坐在窗边转笔。' }];
  run(h);
  const v0 = injBase(h);
  check('注入：人物 习惯 / 性癖 按模板顺序排在 爱好 之后、补充 之前（非必填，空则省略）',
    /- 沈砚\n[\s\S]*?  爱好：看档案\n  习惯：思考时爱转笔\n  性癖：喜欢被摸头\n  补充：左眼角有颗泪痣/.test(v0), v0.slice(0, 500));
  /* AI 写人物 习惯/性癖（~ 覆盖更新） */
  aiWrite(h, ['~ 角色｜沈砚｜习惯:紧张时爱咬笔帽｜性癖:喜欢被夸']);
  check('~ 可写人物 习惯 / 性癖（字段级覆盖，不动其它字段）',
    itemOf(h, '角色', '沈砚').fields['习惯'] === '紧张时爱咬笔帽' && itemOf(h, '角色', '沈砚').fields['性癖'] === '喜欢被夸'
    && itemOf(h, '角色', '沈砚').fields['爱好'] === '看档案' && itemOf(h, '角色', '沈砚').fields['补充'] === '左眼角有颗泪痣',
    JSON.stringify(itemOf(h, '角色', '沈砚').fields));
  /* 新建人物可带 / 不带 习惯、性癖（非必填） */
  aiWrite(h, [
    '+ 角色｜顾岚｜性别:女｜年龄:26｜性格:冷静｜种族:人类｜外貌:高马尾｜习惯:爱喝黑咖啡｜性癖:喜欢安静的环境｜类别:人物',
    '+ 角色｜周野｜性别:男｜年龄:22｜性格:急躁｜种族:人类｜外貌:寸头｜类别:人物',
  ]);
  check('+ 新建人物可带 习惯 / 性癖；不带也能建（都非必填）',
    !!itemOf(h, '角色', '顾岚') && itemOf(h, '角色', '顾岚').fields['习惯'] === '爱喝黑咖啡' && itemOf(h, '角色', '顾岚').fields['性癖'] === '喜欢安静的环境'
    && !!itemOf(h, '角色', '周野') && !('习惯' in itemOf(h, '角色', '周野').fields) && !('性癖' in itemOf(h, '角色', '周野').fields),
    JSON.stringify([itemOf(h, '角色', '顾岚') && itemOf(h, '角色', '顾岚').fields, itemOf(h, '角色', '周野') && itemOf(h, '角色', '周野').fields]));
  /* 动物：有 习惯，明确没有 性癖（~ / + 都挡） */
  aiWrite(h, ['~ 角色｜旺财｜习惯:喜欢晒太阳']);
  check('动物可写 习惯（字段级覆盖）', itemOf(h, '角色', '旺财').fields['习惯'] === '喜欢晒太阳', JSON.stringify(itemOf(h, '角色', '旺财').fields));
  aiWrite(h, ['~ 角色｜旺财｜性癖:不该存在', '+ 角色｜黑猫｜性别:雌｜种族:猫｜外貌:黑｜性癖:不该存在｜类别:动物']);
  check('★ 动物没有「性癖」：~ 与 + 都被挡下（字段不出现、条目未建、进反馈）',
    !('性癖' in itemOf(h, '角色', '旺财').fields) && !itemOf(h, '角色', '黑猫')
    && openBlocks(h).filter((x) => /字段「性癖」不在「角色·动物」的模板里/.test(String(x.problem || ''))).length >= 2,
    JSON.stringify(openBlocks(h).slice(-3).map((x) => x.problem)));
  /* 玩家：AI 可写 习惯/性癖 → 注入按顺序 + 【玩家维护】行列出 */
  aiWrite(h, ['~ 角色｜林知夏｜习惯:睡前爱听歌｜性癖:喜欢拥抱']);
  const pl1 = itemOf(h, '角色', '林知夏');
  const v1 = autoOnly(h);
  check('玩家 AI 可写 习惯 / 性癖（与人物同口径）',
    pl1.fields['习惯'] === '睡前爱听歌' && pl1.fields['性癖'] === '喜欢拥抱' && pl1.fields['爱好'] === '看书', JSON.stringify(pl1.fields));
  check('【玩家】块注入 习惯 / 性癖 排在 爱好 之后、补充 / 当前动作 之前 + 【玩家维护】行列出',
    /爱好：看书\n习惯：睡前爱听歌\n性癖：喜欢拥抱/.test(v1) && /改年龄\/性格\/种族\/外貌\/衣装\/技能\/爱好\/习惯\/性癖\/补充\/当前动作/.test(v1), v1.slice(0, 500));
  /* 管理员字段表：人物可写含 习惯、性癖；动物可写含 习惯、不含 性癖 */
  {
    const h2 = makeHarness();
    h2.ctx.accountStorage.setItem('sjda_mgrcfg', JSON.stringify({ mode: 'sub', rounds: 4 }));
    h2.ctx.accountStorage.setItem('sjda_orgcfg', JSON.stringify({ on: false, every: 10, profile: '', model: '', preset: '', picks: [] }));
    h2.ctx.mainApi = 'openai';
    h2.ctx.chatCompletionSettings = { chat_completion_source: 'openai' };
    h2.ctx.getChatCompletionModel = () => 'mgr-model';
    run(h2);
    h2.ctx.chat = [{ is_user: true, mes: '开始。' }, { is_user: false, mes: '林知夏抱起旺财。' }];
    h2.meta.sjda_base = v2Seed([
      { name: '角色', items: [
        roleSpec('林知夏', {}, { id: 'r1', trigger: ['林知夏'] }),
        animalSpec('旺财', {}, { id: 'a1' }),
      ] },
    ]);
    fire(h2, 'GENERATION_AFTER_COMMANDS');
    const calls2 = [];
    h2.ctx.ChatCompletionService = {
      async processRequest(payload) {
        calls2.push({ msgs: JSON.parse(JSON.stringify(payload.messages || [])) });
        return { content: '<world_edit>\n</world_edit>' };
      },
    };
    await h2.win.__sjdaMgrNow();
    const sys2 = String(((calls2[0] || {}).msgs[0] || {}).content || '');
    check('管理员字段表：人物可写含 习惯、性癖；动物可写含 习惯、不含 性癖',
      /角色（类别:人物）必填：.+；可写：.+爱好、习惯、性癖、补充、当前动作、内心想法/.test(sys2)
      && /角色（类别:动物）必填：.+；可写：.+衣装、习惯、补充、当前动作、内心想法/.test(sys2)
      && !/角色（类别:动物）[^\n]*性癖/.test(sys2), sys2.slice(0, 1600));
  }
}

console.log('\n=== 29. v6.3.0 叙事视角三模式（玩家 / 观察 / 上帝）+ 玩家 性格 / 内心想法 ===');
{
  const pSpec = (fields) => ({ id: 'player', title: '<user>', sub: '人物', player: true, fields: fields || {}, playerExt: {} });
  const plOf2 = (h) => (catOf(h, '角色').items || []).find((x) => x && x.player) || null;
  const mkEnv = (mode) => {
    const h = makeHarness();
    h.ctx.name1 = '林知夏';
    h.meta.sjda_base = v2Seed([{ name: '角色', items: [
      pSpec({ '性别': '女', '年龄': '17', '性格': '沉静', '种族': '人类', '外貌': '短发', '衣装': '校服', '当前动作': '在教室等人' }),
      roleSpec('沈砚', {}, { id: 'r1', trigger: ['沈砚'] }),
    ] }]);
    if (mode) h.meta.sjda_playmode = JSON.stringify(mode);
    run(h);
    return h;
  };
  /* A. 玩家模式（默认） */
  {
    const h = mkEnv();
    const v = injBase(h);
    check('默认玩家模式：注入末尾带【叙事视角 · 玩家模式】（充分展开 / 积极参与 / 不得替做实质后果决定 / 不写心理独白）',
      /【叙事视角 · 玩家模式】/.test(v) && /充分展开/.test(v) && /积极参与/.test(v) && /不得替 .* 做有实质后果的决定/.test(v) && /不写 .* 的心理独白/.test(v), v.slice(-400));
    check('玩家模式：【玩家】块照旧置顶 + 玩家 性格 字段注入（性格：沉静）',
      v.indexOf('<world_auto>\n【玩家】') === 0 && /【玩家】\n林知夏（女·17·人类）｜玩家/.test(v) && /性格：沉静/.test(v.slice(0, v.indexOf('【角色 · 人物】'))), v.slice(0, 300));
    aiWrite(h, ['~ 角色｜林知夏｜性格:外冷内热']);
    check('玩家模式：AI 可写玩家 性格（新字段放行，PLAYER_AI_FIELDS 含性格）', !!plOf2(h) && plOf2(h).fields['性格'] === '外冷内热', JSON.stringify(plOf2(h) && plOf2(h).fields));
    aiWrite(h, ['~ 角色｜林知夏｜内心想法:不该被写']);
    check('玩家模式：玩家「内心想法」仍被挡（非上帝模式）', !('内心想法' in plOf2(h).fields) && fbItems(h).some((x) => x.state === 'open' && /玩家没有「内心想法」字段/.test(String(x.problem || ''))));
  }
  /* B. 观察模式 */
  {
    const h = mkEnv('observer');
    const v = injBase(h);
    check('观察模式：注入【叙事视角 · 观察模式】+ 独立意志 / 自主发起对话 + 避免彻底不可逆重大人生抉择',
      /【叙事视角 · 观察模式】/.test(v) && /有独立意志的角色/.test(v) && /自主发起对话/.test(v) && /彻底不可逆的重大人生抉择/.test(v), v.slice(-400));
    aiWrite(h, ['~ 角色｜林知夏｜内心想法:x']);
    check('观察模式：玩家 内心想法 仍被挡（只有上帝模式放开）', !('内心想法' in plOf2(h).fields), JSON.stringify(plOf2(h).fields));
  }
  /* C. 上帝模式 */
  {
    const h = mkEnv('god');
    const v = injBase(h);
    const auto = autoOnly(h);
    check('上帝模式：注入【叙事视角 · 上帝模式】（用户不扮演 <user>；用户消息是作者指示，不是 <user> 台词）',
      /【叙事视角 · 上帝模式】/.test(v) && /用户不扮演 .+：/.test(v) && /作者 \/ 导演的指示或场景提示/.test(v), v.slice(-400));
    check('上帝模式：不带玩家标识（注入内无【玩家】块、无「｜玩家」、无【玩家维护】）',
      !auto.includes('【玩家】') && !auto.includes('｜玩家') && !auto.includes('【玩家维护】'), auto.slice(0, 200));
    check('上帝模式：玩家条目按普通「角色·人物」渲染（- 林知夏 + 性格/外貌/当前动作 字段行）',
      /【角色 · 人物】[\s\S]*- 林知夏\n  性别：女\n  年龄：17\n  性格：沉静\n  种族：人类[\s\S]*  当前动作：在教室等人/.test(auto), auto.slice(0, 500));
    aiWrite(h, ['- 角色｜林知夏']);
    check('上帝模式：仍不能删除该条目（数据保护保留）', !!plOf2(h) && fbItems(h).some((x) => x.state === 'open' && /玩家条目不能删除/.test(String(x.problem || ''))));
    aiWrite(h, ['~ 角色｜林知夏｜内心想法:这家伙到底想干什么｜性格:外冷内热｜外貌:黑色长发']);
    check('上帝模式：AI 可写 内心想法 / 性格 / 外貌（普通角色待遇）',
      plOf2(h).fields['内心想法'] === '这家伙到底想干什么' && plOf2(h).fields['性格'] === '外冷内热' && plOf2(h).fields['外貌'] === '黑色长发',
      JSON.stringify(plOf2(h) && plOf2(h).fields));
    aiWrite(h, ['~ 角色｜林知夏｜性别:男']);
    check('上帝模式：AI 可改 性别（普通化，非上帝模式禁改）', plOf2(h).fields['性别'] === '男', JSON.stringify(plOf2(h) && plOf2(h).fields));
    aiWrite(h, ['~ 角色｜林知夏｜名称:林夏']);
    check('上帝模式：AI 可改 名称（普通化）', (catOf(h, '角色').items || []).some((x) => x && x.player && x.title === '林夏'), JSON.stringify(catOf(h, '角色').items.map((x) => x.title)));
  }
  /* D. 模式槽：默认 player、写后读；新聊天（无槽）回到默认 */
  {
    const h = mkEnv('observer');
    check('模式按聊天存（sjda_playmode="observer"）读取正确', injBase(h).includes('【叙事视角 · 观察模式】'));
    delete h.meta.sjda_playmode;   // 模拟新聊天（无该键）
    fire(h, 'GENERATION_AFTER_COMMANDS');
    check('新聊天无该键 → 默认回到玩家模式', injBase(h).includes('【叙事视角 · 玩家模式】') && !injBase(h).includes('【叙事视角 · 观察模式】'));
  }
}

console.log('\n=== 31. v6.5.0-P0 核心回归（CSS 括号 / 提问不冲掉 / 重放不受实时开关干扰 / 单卡重生成回滚 / 跨聊天防误落盘） ===');
{
  /* A. PANEL_CSS @media 括号平衡 + v4.0 规则在桌面端生效且带作用域 */
  const cssTxt = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'script', 'src', '09-panel.css'), 'utf8');
  const openBr = (cssTxt.match(/\{/g) || []).length;
  const closeBr = (cssTxt.match(/\}/g) || []).length;
  const mediaPos = cssTxt.indexOf('@media (max-width:640px)');
  const v4Pos = cssTxt.indexOf('v4.0.0');
  const closeBeforeV4 = cssTxt.lastIndexOf('}', v4Pos);
  check('P0 PANEL_CSS：括号配对平衡、v4.0 规则位于 @media 块外且带 #${PANEL_ID} 作用域',
    openBr === closeBr && mediaPos >= 0 && closeBeforeV4 > mediaPos && /#\$\{PANEL_ID\} \.sjda-field\{/.test(cssTxt),
    'open=' + openBr + ' close=' + closeBr);

  /* B. 同轮两条 ? + 已有 挡 条目不互相冲掉 */
  {
    const h = makeHarness();
    h.meta.sjda_base = v2Seed([{ name: '角色', items: [roleSpec('沈砚', {}, { id: 'r1' })] }]);
    run(h);
    h.ctx.chat = [{ is_user: true, mes: 'hi' }];
    aiWrite(h, ['- 角色｜不存在', '? 物件甲｜这东西是谁的？', '? 物件乙｜从哪里来的？']);
    const opens = fbItems(h).filter((x) => x && x.state === 'open');
    check('P0 反馈箱：同轮两条 ? 提问与 挡 条目全部保留（不再被 fbMerge 清空）',
      opens.some((x) => x.kind === '挡')
      && opens.some((x) => x.kind === '问' && x.title === '物件甲')
      && opens.some((x) => x.kind === '问' && x.title === '物件乙'),
      JSON.stringify(opens.map((x) => x.kind + ':' + x.title)));
  }

  /* C. 重放不受实时 isCatOff / isGodMode 影响 */
  {
    const h = makeHarness();
    h.ctx.name1 = '林知夏';
    h.meta.sjda_playmode = JSON.stringify('god');
    h.meta.sjda_base = v2Seed([
      { name: '角色', items: [
        { id: 'player', title: '<user>', sub: '人物', player: true, fields: { '性别': '女' }, playerExt: {} },
        roleSpec('沈砚', {}, { id: 'r1' }),
      ] },
    ]);
    run(h);
    h.ctx.chat = [{ is_user: true, mes: '开场' }];
    h.ctx.chat.push({ is_user: false, mes: '<world_edit>\n+ 器物｜玉佩｜介绍:旧玉佩｜特殊功能:祖传\n~ 角色｜林知夏｜内心想法:有点紧张\n</world_edit>' });
    fire(h, 'message_received');
    h.ctx.chat.push({ is_user: false, mes: '<world_edit>\n~ 角色｜沈砚｜当前动作:喝茶\n</world_edit>' });
    fire(h, 'message_received');
    /* 现在停用「器物」并切回玩家模式，然后删掉最后一层触发重放 */
    h.meta.sjda_cats = JSON.stringify({ off: ['器物'] });
    delete h.meta.sjda_playmode;
    h.ctx.chat.pop();
    fire(h, 'message_deleted');
    const itemsW = ((JSON.parse(h.meta.sjda_base).cats || []).find((c) => c.name === '器物') || {}).items || [];
    const plNow = ((JSON.parse(h.meta.sjda_base).cats || []).find((c) => c.name === '角色') || {}).items.find((x) => x && x.player);
    check('P0 重放隔离：停用分类/退出上帝模式后删楼重放，历史楼层写入的器物与内心想法不被静默抹除',
      itemsW.some((x) => x.title === '玉佩') && plNow && plNow.fields['内心想法'] === '有点紧张',
      JSON.stringify({ itemsW: itemsW.map((x) => x.title), pl: plNow && plNow.fields }));
  }

  /* D. 单卡重新生成（不发 MESSAGE_SWIPED）：无区块 / 全失败均能回滚 */
  {
    const h = makeHarness();
    h.meta.sjda_base = v2Seed([{ name: '角色', items: [roleSpec('沈砚', { '当前动作': '站着' }, { id: 'r1' })] }]);
    run(h);
    h.ctx.chat = [{ is_user: true, mes: '开场' }, { is_user: false, mes: '第1版<world_edit>\n~ 角色｜沈砚｜当前动作:坐下\n</world_edit>' }];
    fire(h, 'message_received');
    check('P0 单卡重生成前提：第1版已把动作改为坐下',
      JSON.parse(h.meta.sjda_base).cats.find((c) => c.name === '角色').items[0].fields['当前动作'] === '坐下');
    /* 模拟单卡 Regenerate：直接替换最后一条 mes，不发 MESSAGE_SWIPED */
    h.ctx.chat[1].mes = '第2版（没有 world_edit 区块）';
    fire(h, 'message_received');
    check('P0 单卡重生成（无区块）：自动回滚到站着（未把废弃楼层 bake 进基线）',
      JSON.parse(h.meta.sjda_base).cats.find((c) => c.name === '角色').items[0].fields['当前动作'] === '站着');
    /* 再测一次：新版本全失败 */
    h.ctx.chat[1].mes = '第3版<world_edit>\n~ 角色｜沈砚｜当前动作:奔跑\n</world_edit>';
    fire(h, 'message_received');
    h.ctx.chat[1].mes = '第4版<world_edit>\n- 角色｜不存在的人\n</world_edit>';
    fire(h, 'message_received');
    check('P0 单卡重生成（新区块全失败）：仍回滚到站着',
      JSON.parse(h.meta.sjda_base).cats.find((c) => c.name === '角色').items[0].fields['当前动作'] === '站着');
  }

  /* F. 切换聊天不把上一个聊天的待落盘定时器冲到新聊天 */
  {
    const h = makeHarness();
    let saves = 0;
    const origMeta = h.ctx.chatMetadata;
    h.ctx.saveMetadata = () => { saves++; return Promise.resolve(); };
    h.meta.sjda_base = v2Seed([{ name: '角色', items: [roleSpec('沈砚', {}, { id: 'r1' })] }]);
    run(h);
    h.ctx.chat = [{ is_user: true, mes: 'hi' }];
    h.ctx.chat.push({ is_user: false, mes: '<world_edit>\n~ 角色｜沈砚｜当前动作:挥手\n</world_edit>' });
    fire(h, 'message_received');
    const savesBefore = saves;
    /* 立即换成全新的 chatMetadata 对象模拟切聊天，等待旧定时过期（确认旧定时不会误写新 chatMetadata） */
    h.ctx.chatMetadata = { sjda_base: v2Seed([{ name: '角色', items: [roleSpec('路人', {}, { id: 'p2' })] }]) };
    await new Promise((r) => setTimeout(r, 1700));
    h.ctx.chatMetadata = origMeta;
    check('P0 跨聊天防误落盘：待落盘期间切换聊天，旧定时不会对新 chatMetadata 调用 saveMetadata', saves === savesBefore, 'before=' + savesBefore + ' after=' + saves);
  }
}

console.log('\n=== 33. v6.5.0-P2 全插件 P1 关键回归（orgParseJson / OpenAI / 超时重试 customModel / 上帝模式闭环 / 千位逗号 / weExtract / 关系原子校验 / reparent 顺序 / index 预算与双模式） ===');
{
  /* ---------- 33A. 副 API 传输层：orgParseJson / choices / 超时 / 重试 / customModel ---------- */
  const mkOrgEnv = (baseSeed, cfg) => {
    const h = makeHarness();
    run(h);
    h.ctx.chat = [{ is_user: true, mes: '开始' }, { is_user: false, mes: '第一轮正文。' }];
    h.meta.sjda_base = baseSeed || v2Seed([{ name: '角色', items: [
      roleSpec('姚曦', {}, { id: 'c1', trigger: ['姚曦'] }),
      roleSpec('林洋', {}, { id: 'c2', trigger: ['林洋'] }),
    ] }]);
    h.ctx.mainApi = 'openai';
    h.ctx.chatCompletionSettings = { chat_completion_source: 'openai' };
    h.ctx.getChatCompletionModel = () => 'main-model';
    h.ctx.accountStorage.setItem('sjda_orgcfg', JSON.stringify(Object.assign({ on: false, every: 10, profile: '', model: '', preset: '', picks: [] }, cfg || {})));
    fire(h, 'GENERATION_AFTER_COMMANDS');
    return h;
  };
  const orgNoOf = (prompt, title) => {
    const m = String(prompt || '').match(new RegExp('\\[(i\\d+)\\][^\\n]*?｜' + title + '｜'));
    return m ? m[1] : '';
  };
  {
    const h = mkOrgEnv();
    h.ctx.ChatCompletionService = { async processRequest(p) {
      const usr = p.messages[p.messages.length - 1].content;
      const iYX = orgNoOf(usr, '姚曦');
      return { content: '<thought>先想一下 {坏掉的括号</thought>\n好的，结果：\n```json\n{"triggers":[{"item":"' + iYX + '","op":"add","words":["大括号{测试}"],"why":"围栏内带花括号的合法 JSON"}],"relations":[]}\n```\n<think>尾巴还没闭合……' };
    } };
    const r = await h.win.__sjdaOrgNow();
    check('P2 orgParseJson：剔除 <thought> 与未闭合 <think 尾 + 提取 ```json 围栏 + 含花括号字符串的 JSON 正常解析应用',
      r && r.ok === true && r.applied === true && JSON.stringify(itemOf(h, '角色', '姚曦').trigger) === JSON.stringify(['姚曦', '大括号{测试}']),
      JSON.stringify({ r: r && { ok: r.ok, why: r.why }, tr: itemOf(h, '角色', '姚曦').trigger }));
  }
  {
    const h = mkOrgEnv();
    h.ctx.ChatCompletionService = { async processRequest() { return { content: '<think>只有思考没有 JSON {坏的' }; } };
    const r = await h.win.__sjdaOrgNow();
    check('P2 orgParseJson：无有效 JSON → 报「不是可解析的 JSON」且不写盘',
      r && r.ok === false && /不是可解析的 JSON/.test(String(r.why || '')) && JSON.stringify(itemOf(h, '角色', '姚曦').trigger) === JSON.stringify(['姚曦']),
      JSON.stringify({ r: r && { ok: r.ok, why: r.why } }));
  }
  {
    const h = mkOrgEnv(null, { model: 'flash-mini', maxTokens: 2048, timeoutSec: 30 });
    let seenPayload = null;
    h.ctx.ChatCompletionService = { async processRequest(p) {
      seenPayload = JSON.parse(JSON.stringify(p));
      const iYX = orgNoOf(p.messages[p.messages.length - 1].content, '姚曦');
      return { choices: [{ message: { content: JSON.stringify({ triggers: [{ item: iYX, op: 'add', words: ['姚姨'], why: 'OpenAI 格式' }], relations: [] }) } }] };
    } };
    const r = await h.win.__sjdaOrgNow();
    check('P2 OpenAI choices[0].message.content 兼容 + maxTokens 透传 payload.max_tokens',
      r && r.ok === true && r.applied === true && JSON.stringify(itemOf(h, '角色', '姚曦').trigger) === JSON.stringify(['姚曦', '姚姨'])
      && !!seenPayload && seenPayload.max_tokens === 2048,
      JSON.stringify({ r: r && { ok: r.ok, why: r.why }, mt: seenPayload && seenPayload.max_tokens }));
  }
  {
    const h = mkOrgEnv(null, { model: 'flash-mini' });
    h.ctx.ChatCompletionService = { async processRequest(p) {
      const iYX = orgNoOf(p.messages[p.messages.length - 1].content, '姚曦');
      return { choices: [{ text: JSON.stringify({ triggers: [{ item: iYX, op: 'add', words: ['小姚'], why: 'choices.text' }], relations: [] }) }] };
    } };
    const r = await h.win.__sjdaOrgNow();
    check('P2 OpenAI choices[0].text 兼容',
      r && r.ok === true && r.applied === true && JSON.stringify(itemOf(h, '角色', '姚曦').trigger) === JSON.stringify(['姚曦', '小姚']),
      JSON.stringify({ r: r && { ok: r.ok, why: r.why }, tr: itemOf(h, '角色', '姚曦').trigger }));
  }
  {
    const h = mkOrgEnv(null, { model: 'flash-mini' });
    let n = 0;
    h.ctx.ChatCompletionService = { async processRequest(p) {
      n++;
      if (n === 1) { const e = new Error('rate limit'); e.status = 429; throw e; }
      const iYX = orgNoOf(p.messages[p.messages.length - 1].content, '姚曦');
      return { content: JSON.stringify({ triggers: [{ item: iYX, op: 'add', words: ['姚姨'], why: '重试成功' }], relations: [] }) };
    } };
    const r = await h.win.__sjdaOrgNow();
    check('P2 瞬时错误（429）重试 1 次后成功应用',
      n === 2 && r && r.ok === true && r.applied === true && JSON.stringify(itemOf(h, '角色', '姚曦').trigger) === JSON.stringify(['姚曦', '姚姨']),
      JSON.stringify({ n, r: r && { ok: r.ok, why: r.why } }));
  }
  {
    const h = mkOrgEnv(null, { model: 'flash-mini' });
    let n = 0;
    h.ctx.ChatCompletionService = { async processRequest() { n++; const e = new Error('bad request'); e.status = 400; throw e; } };
    const r = await h.win.__sjdaOrgNow();
    check('P2 非瞬时错误（400）不重试（只调用 1 次）',
      n === 1 && r && r.ok === false, JSON.stringify({ n, r: r && { ok: r.ok, why: r.why } }));
  }
  {
    const h = mkOrgEnv(null, { model: 'flash-mini', timeoutSec: 15 });
    let n = 0;
    h.ctx.ChatCompletionService = { processRequest() { n++; return new Promise(() => {}); } };
    const origST = globalThis.setTimeout;
    globalThis.setTimeout = (fn, ms, ...args) => origST(fn, Math.min(Number(ms) || 0, 20), ...args);
    let r = null;
    try { r = await h.win.__sjdaOrgNow(); } finally { globalThis.setTimeout = origST; }
    check('P2 超时：请求挂起触发超时错误（v6.18.0 指数退避重试 2 次共 3 次，失败原因含「超时」）',
      r && r.ok === false && /超时/.test(String(r.why || '')) && n === 3,
      JSON.stringify({ n, r: r && { ok: r.ok, why: r.why } }));
  }
  {
    const h = mkOrgEnv(null, { model: 'flash-mini' });
    delete h.ctx.ChatCompletionService;
    let gen = 0;
    h.ctx.generateRaw = async () => { gen++; return '{}'; };
    const r = await h.win.__sjdaOrgNow();
    check('P2 customModel 落到 generateRaw 通道 → 直接报错，不悄悄退回主模型',
      r && r.ok === false && /无法覆盖指定模型/.test(String(r.why || '')) && /flash-mini/.test(String(r.why || '')) && gen === 0,
      JSON.stringify({ gen, r: r && { ok: r.ok, why: r.why } }));
  }

  /* ---------- 33B. 上帝模式闭环：角色内金钱/物品渲染 + 管理员提示词 + weUpdV2Player + @场景在场 ---------- */
  const mkPlayerEnv = (god) => {
    const h = makeHarness();
    h.ctx.name1 = '林知夏';
    if (god) h.meta.sjda_playmode = JSON.stringify('god');
    h.meta.sjda_base = v2Seed([
      { name: '角色', items: [
        { id: 'player', title: '<user>', sub: '人物', player: true,
          fields: { '性别': '女', '年龄': '17', '性格': '沉静', '种族': '人类', '外貌': '短发', '衣装': '校服', '当前动作': '在茶馆' },
          playerExt: {
            money: {
              base: 'c1',
              currencies: [{ id: 'c1', name: '人民币', units: [{ name: '元', step: 1 }, { name: '角', step: 10 }, { name: '分', step: 10 }], rate: 1 }],
              accounts: [{ id: 'a1', name: '现金', cur: 'c1', balance: 30000 }],
              debts: [{ id: 'd1', creditor: '张三', cur: 'c1', amount: 700, note: '救急' }],
            },
            items: [{ id: 'i1', name: '钥匙', qty: 2 }, { id: 'i2', name: '铜匣', qty: 1, loc: '家中' }],
          } },
        roleSpec('沈砚', {}, { id: 'r1', trigger: ['沈砚'] }),
      ] },
    ]);
    run(h);
    fire(h, 'GENERATION_AFTER_COMMANDS');
    return h;
  };
  {
    const h = mkPlayerEnv(true);
    const auto = autoOnly(h);
    check('P2 上帝模式：角色条目内附带 金钱 / 负债 / 随身物品（随身为在身物品，不含存放家里的）且无玩家标识',
      auto.includes('金钱：现金 300.00元') && auto.includes('负债：欠张三 7.00元（救急）')
      && /随身物品：钥匙×2(\n|$)/.test(auto) && !/随身物品：[^\n]*铜匣/.test(auto)
      && !auto.includes('【玩家】') && !auto.includes('｜玩家') && !auto.includes('【玩家维护】'),
      auto.slice(0, 700));
  }
  {
    const h = makeHarness();
    h.ctx.name1 = '林知夏';
    h.meta.sjda_playmode = JSON.stringify('god');
    h.ctx.accountStorage.setItem('sjda_mgrcfg', JSON.stringify({ mode: 'sub', rounds: 4 }));
    h.ctx.accountStorage.setItem('sjda_orgcfg', JSON.stringify({ on: false, every: 10, profile: '', model: '', preset: '', picks: [] }));
    h.ctx.mainApi = 'openai';
    h.ctx.chatCompletionSettings = { chat_completion_source: 'openai' };
    h.ctx.getChatCompletionModel = () => 'mgr-model';
    run(h);
    h.ctx.chat = [{ is_user: true, mes: '开场。' }, { is_user: false, mes: '林知夏走进茶馆，坐下喝茶。' }];
    h.meta.sjda_base = v2Seed([
      { name: '角色', items: [
        { id: 'player', title: '林知夏', sub: '人物', player: true,
          fields: { '性别': '女', '年龄': '17', '性格': '沉静', '种族': '人类', '外貌': '短发', '衣装': '校服', '当前动作': '走进茶馆' },
          playerExt: {
            money: {
              base: 'c1',
              currencies: [{ id: 'c1', name: '人民币', units: [{ name: '元', step: 1 }, { name: '角', step: 10 }, { name: '分', step: 10 }], rate: 1 }],
              accounts: [{ id: 'a1', name: '现金', cur: 'c1', balance: 30000 }],
              debts: [],
            },
            items: [],
          } },
        roleSpec('沈砚', {}, { id: 'r1', trigger: ['沈砚'] }),
      ] },
    ]);
    fire(h, 'GENERATION_AFTER_COMMANDS');
    const plOf = () => (catOf(h, '角色').items || []).find((x) => x && x.player) || null;
    const pstate = () => { try { return JSON.parse(h.meta.sjda_story || '{}'); } catch (e) { return {}; } };
    let cap = null;
    h.ctx.ChatCompletionService = { async processRequest(p) {
      cap = JSON.parse(JSON.stringify(p.messages || []));
      return { content: '<world_edit>\n~ 角色｜林知夏｜触发:阿夏、林知夏｜粘性:3｜跟随:是｜服装:黑色风衣｜当前状态:在茶馆喝茶\n@ 场景｜时间:傍晚｜地点:茶馆｜在场:林知夏、沈砚\n</world_edit>' };
    } };
    const r1 = await h.win.__sjdaMgrNow();
    check('P2 上帝模式 weUpdV2Player：normFieldKey（服装→衣装 / 当前状态→当前动作）+ 触发词 / 粘性 / 跟随 放开并归一',
      r1 && r1.ok === true && plOf().fields['衣装'] === '黑色风衣' && plOf().fields['当前动作'] === '在茶馆喝茶'
      && plOf().sticky === 3 && plOf().follow === true && JSON.stringify(plOf().trigger) === JSON.stringify(['阿夏', '林知夏']),
      JSON.stringify({ r: r1 && { ok: r1.ok, why: r1.why }, pl: plOf() }));
    const sys1 = String((cap && cap[0] && cap[0].content) || '');
    const usr1 = String((cap && cap[1] && cap[1].content) || '');
    check('P2 上帝模式管理员提示词：无「玩家没有内心想法」矛盾 + 主角可写内心想法 + @场景注明主角可进在场',
      !/玩家没有「内心想法」/.test(sys1) && /主角（<user> 或角色名）也照此写/.test(sys1) && /上帝模式主角按普通角色可写进在场/.test(sys1),
      sys1.slice(0, 1200));
    check('P2 上帝模式管理员上下文：金钱账户标题改为「【主角 · 金钱账户与币种…】」',
      /【主角 · 金钱账户与币种（\$ 金钱 行用）】/.test(usr1) && !/【玩家 · 金钱账户与币种/.test(usr1),
      usr1.slice(0, 800));
    check('P2 上帝模式 storyResolvePresent：主角写进 @场景 在场 → 解析为玩家条目 id（与沈砚一起入 present）',
      (() => { const sc = (pstate().scene || {}); const pr = sc.present || []; return sc.time === '傍晚' && sc.place === '茶馆' && pr.includes('player') && pr.includes('r1'); })(),
      JSON.stringify(pstate().scene));
    /* 改名：重名拦截 → 合法改名并跟随触发词 */
    h.ctx.chat.push({ is_user: false, mes: '第二楼正文。' });
    h.ctx.ChatCompletionService = { async processRequest() { return { content: '<world_edit>\n~ 角色｜林知夏｜名称:沈砚\n</world_edit>' }; } };
    await h.win.__sjdaMgrNow();
    check('P2 上帝模式改名重名校验：改成已有角色名「沈砚」被挡，条目名不变',
      plOf() && plOf().title === '林知夏' && fbItems(h).some((x) => x && x.state === 'open' && /已有同名角色「沈砚」/.test(String(x.problem || ''))),
      JSON.stringify({ title: plOf() && plOf().title, fb: fbItems(h).slice(-2) }));
    h.ctx.chat.push({ is_user: false, mes: '第三楼正文。' });
    h.ctx.ChatCompletionService = { async processRequest() { return { content: '<world_edit>\n~ 角色｜林知夏｜名称:林夏\n</world_edit>' }; } };
    await h.win.__sjdaMgrNow();
    check('P2 上帝模式改名成功：标题变「林夏」且触发词旧名跟随',
      plOf() && plOf().title === '林夏' && JSON.stringify(plOf().trigger) === JSON.stringify(['阿夏', '林夏']),
      JSON.stringify({ title: plOf() && plOf().title, tr: plOf() && plOf().trigger }));
  }

  /* ---------- 33C. 千位逗号 ---------- */
  {
    const h = mkPlayerEnv(false);
    h.ctx.chat = [{ is_user: true, mes: '开始' }];
    h.meta.sjda_base = v2Seed([{ name: '角色', items: [
      { id: 'player', title: '<user>', sub: '人物', player: true, fields: { '性别': '女', '年龄': '17', '性格': '沉静', '种族': '人类', '外貌': '短发' },
        playerExt: {
          money: {
            base: 'c1',
            currencies: [{ id: 'c1', name: '人民币', units: [{ name: '元', step: 1 }, { name: '角', step: 10 }, { name: '分', step: 10 }], rate: 1 }],
            accounts: [{ id: 'a1', name: '现金', cur: 'c1', balance: 1500000 }],
            debts: [{ id: 'd1', creditor: '张三', cur: 'c1', amount: 700, note: '救急' }],
          },
          items: [],
        } },
    ] }]);
    const pl = () => (catOf(h, '角色').items || []).find((x) => x && x.player);
    aiWrite(h, ['$ 金钱｜现金｜-10,000元']);
    const bal0 = pl().playerExt.money.accounts.find((a) => a.name === '现金').balance;
    aiWrite(h, ['$ 金钱｜现金｜+1,234元']);
    const bal1 = pl().playerExt.money.accounts.find((a) => a.name === '现金').balance;
    aiWrite(h, ['$ 负债｜张三｜+1,000元']);
    const debt = pl().playerExt.money.debts.find((d) => d.creditor === '张三');
    check('P2 千位逗号：$ 金钱 -10,000元 / +1,234元 与 $ 负债 +1,000元 正确解析',
      bal0 === 500000 && bal1 === 623400 && !!debt && debt.amount === 100700,
      JSON.stringify({ bal0, bal1, debt }));
  }

  /* ---------- 33D. weExtract 多块 / 未闭合尾 / 行内反引号；未知中文键切分 ---------- */
  {
    const h = makeHarness();
    h.meta.sjda_base = v2Seed([{ name: '角色', items: [
      roleSpec('沈砚', { '当前动作': '站着' }, { id: 'r1', trigger: ['沈砚'] }),
      roleSpec('林知夏', { '当前动作': '坐着' }, { id: 'r2', trigger: ['林知夏'] }),
    ] }]);
    run(h);
    h.ctx.chat = [{ is_user: true, mes: '开始' }];
    h.ctx.chat.push({ is_user: false, mes: '正文里提到 `<world_edit>` 只是行内代码。\n<world_edit>\n~ 角色｜沈砚｜当前动作:坐下\n</world_edit>\n中间还有一段正文。\n<world_edit>\n~ 角色｜林知夏｜当前动作:起身\n</world_edit>' });
    fire(h, 'message_received');
    check('P2 weExtract：多 <world_edit> 块合并应用，行内反引号里的 `<world_edit>` 被忽略',
      itemOf(h, '角色', '沈砚').fields['当前动作'] === '坐下' && itemOf(h, '角色', '林知夏').fields['当前动作'] === '起身',
      JSON.stringify({ a: itemOf(h, '角色', '沈砚').fields, b: itemOf(h, '角色', '林知夏').fields }));
    h.ctx.chat.push({ is_user: false, mes: '正文。\n<world_edit>\n~ 角色｜沈砚｜当前动作:离开\n' });
    fire(h, 'message_received');
    check('P2 weExtract：未闭合尾兜底（只有开标签也生效）',
      itemOf(h, '角色', '沈砚').fields['当前动作'] === '离开', JSON.stringify(itemOf(h, '角色', '沈砚').fields));
    aiWrite(h, ['~ 角色｜沈砚｜出处:祖传']);
    check('P2 weScanKV：未知中文键「出处」被切成独立段并挡下（不再静默拼进上一字段值）',
      !('出处' in itemOf(h, '角色', '沈砚').fields) && fbItems(h).some((x) => x && x.state === 'open' && /字段「出处」不在/.test(String(x.problem || ''))),
      JSON.stringify(fbItems(h).slice(-1)));
  }

  /* ---------- 33E. 关系禁自环与多目标原子校验 ---------- */
  {
    const h = makeHarness();
    h.meta.sjda_base = v2Seed([
      { name: '角色', items: [roleSpec('沈砚', {}, { id: 'r1', trigger: ['沈砚'] }), roleSpec('林知夏', {}, { id: 'r2', trigger: ['林知夏'] })] },
      { name: '历史', items: [{ id: 'h1', title: '旧事', fields: { '历史内容': '很久以前的事' }, trigger: ['旧事'] }] },
    ]);
    run(h);
    h.ctx.chat = [{ is_user: true, mes: '开始' }];
    const rels = () => ((catOf(h, '人物关系').items) || []).filter((x) => x && x.rel);
    aiWrite(h, ['= 沈砚｜沈砚｜甲称:自己｜乙称:本尊']);
    check('P2 关系禁自环：a===b 被挡且不建边',
      rels().length === 0 && fbItems(h).some((x) => x && x.state === 'open' && /关系两端不能是同一条/.test(String(x.problem || ''))),
      JSON.stringify({ rels: rels(), fb: fbItems(h).slice(-1) }));
    aiWrite(h, ['= 旧事｜沈砚，不存在的人｜关联']);
    check('P2 多目标原子预校验：含不存在目标时整条被挡、合法目标也不落边',
      rels().length === 0 && fbItems(h).some((x) => x && x.state === 'open' && /找不到「不存在的人」/.test(String(x.problem || ''))),
      JSON.stringify({ rels: rels(), fb: fbItems(h).slice(-1) }));
    aiWrite(h, ['= 旧事｜沈砚，林知夏｜关联']);
    check('P2 多目标关联：全部合法时一次建两条边',
      rels().filter((x) => x.rel.kind === 'about').length === 2, JSON.stringify(rels()));
  }

  /* ---------- 33F. reparentPass 先于 relOps ---------- */
  {
    const h = makeHarness();
    h.meta.sjda_base = v2Seed([
      { name: '势力组织', items: [orgSpec('青龙会', '宗门帮派', { '介绍': '帮派' }, { id: 'o1', trigger: ['青龙会'] })] },
    ]);
    h.ctx.chat = [{ is_user: true, mes: '开始' }];
    goalOn(h);
    run(h);
    aiWrite(h, [
      '+ 地理环境｜鼓楼区｜介绍:老城区｜上级:南京',
      '+ 地理环境｜南京｜介绍:古都',
      '= 青龙会｜南京/鼓楼区｜位置｜甲称:鼓楼校区',
    ]);
    const geos = catOf(h, '地理环境').items || [];
    const nj = geos.find((x) => x.title === '南京');
    const gl = geos.find((x) => x.title === '鼓楼区');
    const placeRel = ((catOf(h, '人物关系').items) || []).find((x) => x && x.rel && x.rel.kind === 'place');
    check('P2 reparentPass 先于 relOps：同批先建子地理（上级后建）→ 补挂上级 + 默认触发词，随后路径关系命中新地理',
      !!nj && !!gl && gl.parent === nj.id && JSON.stringify(gl.trigger) === JSON.stringify(['鼓楼区'])
      && !!placeRel && placeRel.rel.a === 'o1' && placeRel.rel.b === gl.id && placeRel.rel.ab === '鼓楼校区',
      JSON.stringify({ nj, gl, placeRel, fb: fbItems(h).slice(-2) }));
  }

  /* ---------- 33G. index.js：RULES_TOKEN_BUDGET + 双模式 isUnmodifiedManagedWorldbook ---------- */
  {
    const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
    const extMod = await import(pathToFileURL(path.join(ROOT, 'index.js')).href);
    const rulesMod = await import(pathToFileURL(path.join(ROOT, 'ext', 'rules.js')).href);
    const wbMain = extMod.buildRulesWorldbookObject({ enableWorldBase: true }, 'main');
    const wbSub = extMod.buildRulesWorldbookObject({ enableWorldBase: true }, 'sub');
    check('P2 index.js：RULES_TOKEN_BUDGET=7200 统一用于 tokenBudget / extensions.budget（主 + 副模式）',
      rulesMod.RULES_TOKEN_BUDGET === 7200 && wbMain.tokenBudget === 7200 && wbMain.extensions.budget === 7200
      && wbSub.tokenBudget === 7200 && wbSub.extensions.budget === 7200,
      JSON.stringify({ bud: rulesMod.RULES_TOKEN_BUDGET, m: wbMain.tokenBudget, s: wbSub.tokenBudget }));
    const badWb = JSON.parse(JSON.stringify(wbMain));
    badWb.entries['2'].content = String(badWb.entries['2'].content || '') + '\n改动';
    check('P2 双模式 isUnmodifiedManagedWorldbook：主模式 / 副 API 模式构建均判未改动；内容被改则判已改动',
      extMod.isUnmodifiedManagedWorldbook(wbMain) === true
      && extMod.isUnmodifiedManagedWorldbook(wbSub) === true
      && extMod.isUnmodifiedManagedWorldbook(badWb) === false,
      JSON.stringify({ main: extMod.isUnmodifiedManagedWorldbook(wbMain), sub: extMod.isUnmodifiedManagedWorldbook(wbSub), bad: extMod.isUnmodifiedManagedWorldbook(badWb) }));
  }
}



console.log('\n=== 35. v6.6.0 人物长期规划：字段 / 只注入在场 / 软背景与时间线护栏 / 副 API 只记已发生 / 作者锁定 ===');
{
  const mkPlanEnv = (opts) => {
    const h = makeHarness();
    h.ctx.name1 = '林知夏';
    h.meta.sjda_base = v2Seed([
      { name: '角色', items: [
        { id: 'player', title: '<user>', sub: '人物', player: true,
          fields: { '性别': '女', '年龄': '17', '性格': '沉静', '种族': '人类', '外貌': '短发', '长期规划': '查清母亲失踪的真相', '规划进展': '已找到一张旧车票' }, playerExt: {} },
        roleSpec('沈砚', { '长期规划': '攒钱赎回被典当的祖宅', '规划进展': '已在当铺问清赎期' }, { id: 'r1', trigger: ['沈砚'] }),
        roleSpec('顾青', { '长期规划': '考取书院甲等' }, { id: 'r2', trigger: ['顾青'] }),
        animalSpec('旺财', { '习惯': '爱啃骨头' }, { id: 'a1', trigger: ['旺财'] }),
      ] },
    ]);
    if (opts && opts.mode) h.meta.sjda_playmode = JSON.stringify(opts.mode);
    if (opts && opts.present) h.meta.sjda_story = JSON.stringify({ scene: { time: '傍晚', place: '茶馆', present: opts.present, note: '', at: 1 }, next: { text: '', at: 0 }, events: [], summaries: [], autoSum: false, autoSumAt: 0 });
    if (opts && opts.sub) {
      h.ctx.accountStorage.setItem('sjda_mgrcfg', JSON.stringify({ mode: 'sub', rounds: 4 }));
      h.ctx.accountStorage.setItem('sjda_orgcfg', JSON.stringify({ on: false, every: 10, profile: '', model: '', preset: '', picks: [] }));
      h.ctx.mainApi = 'openai';
      h.ctx.chatCompletionSettings = { chat_completion_source: 'openai' };
      h.ctx.getChatCompletionModel = () => 'mgr-model';
    }
    run(h);
    h.ctx.chat = [{ is_user: true, mes: '开场。' }, { is_user: false, mes: '沈砚在茶馆里翻看旧信。' }];
    fire(h, 'GENERATION_AFTER_COMMANDS');
    return h;
  };
  const plItem = (h) => (catOf(h, '角色').items || []).find((x) => x && x.player);

  /* A. 字段 + 仅在场注入 + 软背景 / 护栏 */
  {
    const h = mkPlanEnv({ present: ['r1'] });
    const v = injBase(h);
    const auto = autoOnly(h);
    const blk = (v.match(/【人物长期规划 · 背景】[\s\S]*?(?=\n\n【|$)/) || [''])[0];
    check('v6.6.0 字段：人物与玩家保留「长期规划 / 规划进展」；动物没有这两个字段（AI 也写不进去）',
      itemOf(h, '角色', '沈砚').fields['长期规划'] === '攒钱赎回被典当的祖宅'
      && itemOf(h, '角色', '沈砚').fields['规划进展'] === '已在当铺问清赎期'
      && plItem(h).fields['长期规划'] === '查清母亲失踪的真相'
      && !('长期规划' in itemOf(h, '角色', '旺财').fields));
    aiWrite(h, ['~ 角色｜旺财｜长期规划:成为神犬｜规划进展:已学会握手']);
    check('v6.6.0 动物：写 长期规划 被挡为「字段不在模板里」', fbItems(h).some((x) => x.state === 'open' && /字段「长期规划」不在「角色·动物」的模板里/.test(String(x.problem || ''))));
    check('v6.6.0 仅在场：在场沈砚 + 非上帝模式天然在场的玩家进入【人物长期规划 · 背景】；不在场顾青不注入',
      blk.includes('- 沈砚｜长期规划：攒钱赎回被典当的祖宅｜已发生进展：已在当铺问清赎期')
      && blk.includes('- 林知夏｜长期规划：查清母亲失踪的真相｜已发生进展：已找到一张旧车票')
      && !v.includes('考取书院甲等'));
    check('v6.6.0 不重复：长期规划 / 规划进展 不进普通 <world_auto> 条目正文，只出现在长期规划块一次',
      !auto.includes('长期规划') && !auto.includes('规划进展')
      && (v.match(/长期规划：攒钱赎回被典当的祖宅/g) || []).length === 1);
    check('v6.6.0 软背景 + 时间线护栏：明示不是本轮任务 / 可忽略；禁止凭空出现、瞬移、切场、跳过时间、替玩家决定；没有「本轮请推进」',
      /不是本轮任务，可完全忽略/.test(blk) && /不得让角色凭空出现、瞬移、切场或快进 \/ 跳过时间/.test(blk)
      && /不得替玩家决定/.test(blk) && /时间只随玩家行动与场景自然流动/.test(blk)
      && !/本轮请.{0,10}推进/.test(blk) && !/事件主角/.test(v) && !/【剧情驱动/.test(v));
  }
  {
    const h = mkPlanEnv({ mode: 'god', present: [] });
    const v = injBase(h);
    check('v6.6.0 不在场不注入：上帝模式 present 为空 → 没有任何长期规划块（即使人物设置了规划 / 被触发词命中）',
      !v.includes('【人物长期规划 · 背景】') && !v.includes('攒钱赎回被典当的祖宅') && !v.includes('考取书院甲等'), v.slice(-300));
  }
  {
    const h = mkPlanEnv({ mode: 'god', present: ['r1'] });
    const v = injBase(h);
    check('v6.6.0 上帝模式仅在场：只注入在场沈砚；玩家不在 present 不注入、不在场顾青不注入',
      v.includes('【人物长期规划 · 背景】') && v.includes('攒钱赎回被典当的祖宅')
      && !v.includes('查清母亲失踪的真相') && !v.includes('考取书院甲等'));
  }
  {
    const h = mkPlanEnv({ mode: 'god', present: [] });
    h.meta.sjda_plot = JSON.stringify({ events: [{ id: 'e1', title: '旧事件', stage: '延展', seed: '旧种子' }], director: { injectLevel: '强', maxActive: 3 } });
    fire(h, 'GENERATION_AFTER_COMMANDS');
    const v = injBase(h);
    check('v6.6.0 旧引擎数据不读取：meta 里残留 sjda_plot 时注入不含旧事件 / 剧情简报 / 台前切口',
      !v.includes('旧事件') && !v.includes('【剧情驱动') && !v.includes('台前切口'), v.slice(-300));
  }

  /* B. 作者锁定：主 AI 不能改 长期规划；可写 规划进展 */
  {
    const h = mkPlanEnv({ present: ['r1'] });
    aiWrite(h, ['~ 角色｜沈砚｜长期规划:去京城当官', '~ 角色｜沈砚｜规划进展:已把祖宅赎回一半']);
    check('v6.6.0 主 AI 不能改 长期规划（挡下进反馈），可写 规划进展',
      itemOf(h, '角色', '沈砚').fields['长期规划'] === '攒钱赎回被典当的祖宅'
      && itemOf(h, '角色', '沈砚').fields['规划进展'] === '已把祖宅赎回一半'
      && fbItems(h).some((x) => x.state === 'open' && /「长期规划」由作者填写，AI 不能改/.test(String(x.problem || ''))));
    aiWrite(h, ['~ 角色｜林知夏｜长期规划:忘记母亲', '~ 角色｜林知夏｜规划进展:已问过邻居']);
    check('v6.6.0 玩家非上帝模式：长期规划同样作者锁定，规划进展可写',
      plItem(h).fields['长期规划'] === '查清母亲失踪的真相'
      && plItem(h).fields['规划进展'] === '已问过邻居'
      && fbItems(h).some((x) => x.state === 'open' && /「长期规划」由作者填写，AI 不能改/.test(String(x.problem || ''))));
  }

  /* C. 副 API 管理员：规则 / 上下文 / 只记已发生 / 不能改长期规划 / 删楼回退 */
  {
    const h = mkPlanEnv({ present: ['r1'], sub: true });
    let cap = null;
    h.ctx.ChatCompletionService = { async processRequest(p) {
      cap = JSON.parse(JSON.stringify(p.messages || []));
      return { content: '<world_edit>\n~ 角色｜沈砚｜规划进展:已凑齐第一笔赎金\n</world_edit>' };
    } };
    const r1 = await h.win.__sjdaMgrNow();
    const sys = String((cap && cap[0] && cap[0].content) || '');
    const usr = String((cap && cap[1] && cap[1].content) || '');
    check('v6.6.0 副 API 规则：长期规划作者锁定；规划进展只记正文已发生、不写打算 / 下一步、不凭空加戏',
      /长期规划：`长期规划` 由作者填写，不能改/.test(sys)
      && /`规划进展` 只在最后一条 AI 正文明确写到该角色在长期规划上有实际推进时/.test(sys)
      && /没有发生就不写，不写打算 \/ 下一步/.test(sys) && /不得让角色凭空出场/.test(sys));
    const planSec = (usr.match(/【人物长期规划（作者锁定；只记录已发生的进展）】[\s\S]*?(?=\n\n【|$)/) || [''])[0];
    check('v6.6.0 副 API 上下文：只列在场人物 / 玩家长期规划与当前进展（不在场顾青不列）；不进普通设定正文（不重复）',
      /【人物长期规划（作者锁定；只记录已发生的进展）】/.test(usr)
      && planSec.includes('- 沈砚｜长期规划：攒钱赎回被典当的祖宅｜当前规划进展：已在当铺问清赎期')
      && planSec.includes('- 林知夏（玩家）｜长期规划：查清母亲失踪的真相｜当前规划进展：已找到一张旧车票')
      && !planSec.includes('考取书院甲等') && !/\n  [^\n]*长期规划：/.test(usr), planSec.slice(0, 300));
    check('v6.6.0 副 API 只更新 规划进展（已凑齐第一笔赎金），长期规划保持原样',
      r1 && r1.ok && itemOf(h, '角色', '沈砚').fields['规划进展'] === '已凑齐第一笔赎金'
      && itemOf(h, '角色', '沈砚').fields['长期规划'] === '攒钱赎回被典当的祖宅');

    /* 副 API 整行改写 长期规划 → 整行挡下、规划进展也不动 */
    h.ctx.chat.push({ is_user: false, mes: '沈砚在当铺门口徘徊。' });
    h.ctx.ChatCompletionService = { async processRequest() { return { content: '<world_edit>\n~ 角色｜沈砚｜长期规划:放弃祖宅｜规划进展:已把祖宅买回\n</world_edit>' }; } };
    const r2 = await h.win.__sjdaMgrNow();
    check('v6.6.0 副 API 不能改 长期规划：含长期规划的整行被挡下、规划进展也不变',
      r2 && r2.ok && itemOf(h, '角色', '沈砚').fields['长期规划'] === '攒钱赎回被典当的祖宅'
      && itemOf(h, '角色', '沈砚').fields['规划进展'] === '已凑齐第一笔赎金'
      && fbItems(h).some((x) => x.state === 'open' && /「长期规划」由作者填写，AI 不能改/.test(String(x.problem || ''))));

    /* 正常更新 → 删掉该楼层回退 */
    h.ctx.chat.push({ is_user: false, mes: '沈砚终于凑够了全部赎金。' });
    h.ctx.ChatCompletionService = { async processRequest() { return { content: '<world_edit>\n~ 角色｜沈砚｜规划进展:已凑齐全部赎金\n</world_edit>' }; } };
    const r3 = await h.win.__sjdaMgrNow();
    const mid = itemOf(h, '角色', '沈砚').fields['规划进展'];
    h.ctx.chat.pop();
    fire(h, 'message_deleted');
    const back = itemOf(h, '角色', '沈砚').fields['规划进展'];
    check('v6.6.0 删楼回退：副 API 写入的 规划进展 随本层补丁回退（已凑齐全部赎金 → 先前进度）',
      r3 && r3.ok && mid === '已凑齐全部赎金' && back === '已凑齐第一笔赎金', JSON.stringify({ mid, back }));
  }

  /* D. v6.7.1 回归：注入玩家状态开关 / 本轮新入场人物副 API 同步 / 上帝模式措辞 / weFieldListHint 隐藏长期规划 */
  {
    const h = mkPlanEnv({ present: ['r1'] });
    h.ctx.accountStorage.setItem('sjda_pinject', '0');
    fire(h, 'GENERATION_AFTER_COMMANDS');
    const vOff = injBase(h);
    check('v6.7.1 开关尊重：玩家模式关闭「注入玩家状态」→ 玩家长期规划不注入，在场 NPC 沈砚照常注入',
      vOff.includes('攒钱赎回被典当的祖宅') && !vOff.includes('查清母亲失踪的真相'), vOff.slice(-300));
    h.meta.sjda_playmode = JSON.stringify('god');
    h.meta.sjda_story = JSON.stringify({ scene: { time: '傍晚', place: '茶馆', present: ['player', 'r1'], note: '', at: 1 }, next: { text: '', at: 0 }, events: [], summaries: [], autoSum: false, autoSumAt: 0 });
    fire(h, 'GENERATION_AFTER_COMMANDS');
    const vGodOff = injBase(h);
    check('v6.7.1 开关尊重：上帝模式关闭「注入玩家状态」→ 即使 player 在 present 也不注入其规划',
      vGodOff.includes('攒钱赎回被典当的祖宅') && !vGodOff.includes('查清母亲失踪的真相'), vGodOff.slice(-300));
  }
  {
    const h = mkPlanEnv({ present: ['r1'], sub: true });
    h.ctx.chat.push({ is_user: false, mes: '顾青推门走进茶馆，说自己已经通过书院初试。' });
    let cap = null;
    h.ctx.ChatCompletionService = { async processRequest(p) {
      cap = JSON.parse(JSON.stringify(p.messages || []));
      return { content: '<world_edit>\n~ 角色｜顾青｜规划进展:已通过书院初试\n</world_edit>' };
    } };
    const r = await h.win.__sjdaMgrNow();
    const usr = String((cap && cap[1] && cap[1].content) || '');
    const mainInj = injBase(h);
    check('v6.7.1 新入场当轮同步：顾青不在 scene.present 但在本轮 AI 正文被提及 → 副 API 上下文纳入顾青并可当轮更新规划进展，而主 AI 注入仍不泄漏不在场顾青',
      r && r.ok && usr.includes('顾青｜长期规划：考取书院甲等')
      && itemOf(h, '角色', '顾青').fields['规划进展'] === '已通过书院初试'
      && !mainInj.includes('考取书院甲等'),
      JSON.stringify({ ok: r && r.ok, prog: itemOf(h, '角色', '顾青') && itemOf(h, '角色', '顾青').fields['规划进展'] }));
  }
  {
    const h = mkPlanEnv({ mode: 'god', present: ['r1'], sub: true });
    const vGod = injBase(h);
    const blkGod = (vGod.match(/【人物长期规划 · 背景】[\s\S]*?(?=\n\n【|$)/) || [''])[0];
    let cap = null;
    h.ctx.ChatCompletionService = { async processRequest(p) {
      cap = JSON.parse(JSON.stringify(p.messages || []));
      return { content: '<world_edit></world_edit>' };
    } };
    await h.win.__sjdaMgrNow();
    const sysGod = String((cap && cap[0] && cap[0].content) || '');
    const usrGod = String((cap && cap[1] && cap[1].content) || '');
    check('v6.7.1 上帝模式措辞：主 AI 与副 API 长期规划提示不再出现「不得替玩家决定 / 玩家没有做过的事」',
      blkGod.includes('时间只随剧情与场景自然流动') && !blkGod.includes('不得替玩家决定')
      && !sysGod.includes('玩家没有做过的事') && !usrGod.includes('玩家没有做过的事'),
      JSON.stringify({ blkGod: blkGod.slice(0, 120) }));
  }
  {
    const h = mkPlanEnv({ present: ['r1'] });
    aiWrite(h, ['~ 角色｜沈砚｜不存在字段:测试']);
    const fb = fbItems(h).find((x) => x.state === 'open' && /字段「不存在字段」不在/.test(String(x.problem || '')));
    check('v6.7.1 weFieldListHint：AI 字段报错提示不再把「长期规划」列为可选字段（保留 规划进展）',
      !!fb && !/长期规划/.test(String(fb.problem || '')) && /规划进展/.test(String(fb.problem || '')),
      fb ? String(fb.problem) : 'no fb');
  }
}


console.log('\n=== 36. v6.7.0 下一步剧情 · 有序节拍（按行顺序编号注入 / 类型标签 / 规范归一 / 一次性清空 / 旧数据兼容 / 副 API 模式） ===');
{
  const mkStory = (next, opts) => {
    const h = makeHarness();
    h.meta.sjda_base = v2Seed([{ name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1' })] }]);
    h.meta.sjda_story = JSON.stringify({ next: next });
    if (opts && opts.sub) {
      h.ctx.accountStorage.setItem('sjda_mgrcfg', JSON.stringify({ mode: 'sub', rounds: 4 }));
      h.ctx.accountStorage.setItem('sjda_orgcfg', JSON.stringify({ on: false, every: 10, profile: '', model: '', preset: '', picks: [] }));
      h.ctx.mainApi = 'openai';
      h.ctx.chatCompletionSettings = { chat_completion_source: 'openai' };
      h.ctx.getChatCompletionModel = () => 'mgr-model';
    }
    h.ctx.chat = [{ is_user: true, mes: '开始' }];
    run(h);
    fire(h, 'GENERATION_AFTER_COMMANDS');
    return h;
  };

  /* A. 交错类型节拍：按行顺序编号，带类型标签；旧 text 过期时以 beats 为准 */
  {
    const beats = [
      { type: '动作', text: '沈砚推门走进茶馆，目光扫过堂内' },
      { type: '神态', text: '沈砚看见角落里的林知夏，脚步一顿、眉头微皱' },
      { type: '内心想法', text: '沈砚：她怎么会在这里？' },
      { type: '台词', text: '林知夏：「你来了。」' },
      { type: '环境', text: '窗外雨声渐大' },
    ];
    const h = mkStory({ text: '过期的旧文本不该出现', beats: beats, at: 1 });
    const v = injBase(h);
    const a = v.indexOf('【下一步剧情 · 本轮引导】');
    const blk = a >= 0 ? v.slice(a) : '';
    const p1 = blk.indexOf('1. 【动作】沈砚推门走进茶馆，目光扫过堂内');
    const p2 = blk.indexOf('2. 【神态】沈砚看见角落里的林知夏，脚步一顿、眉头微皱');
    const p3 = blk.indexOf('3. 【内心想法】沈砚：她怎么会在这里？');
    const p4 = blk.indexOf('4. 【台词】林知夏：「你来了。」');
    const p5 = blk.indexOf('5. 【环境】窗外雨声渐大');
    check('v6.7.0 节拍注入：5 拍按行顺序编号 + 类型标签（动作 / 神态 / 内心想法 / 台词 / 环境 交错顺序保持）',
      a >= 0 && v.indexOf('</world_auto>') >= 0 && a > v.indexOf('</world_auto>')
      && p1 >= 0 && p2 > p1 && p3 > p2 && p4 > p3 && p5 > p4,
      blk.slice(0, 420));
    check('v6.7.0 节拍注入：带顺序指令（按 1 → 5 / 上一拍发生后再写下一拍 / 不要调换顺序或跳过关键节拍 / 冲突以玩家输入为准）',
      /按 1 → 5 的顺序把以下节拍自然写进正文/.test(blk)
      && /上一拍发生后再写下一拍/.test(blk) && /不要调换顺序或跳过关键节拍/.test(blk)
      && /若与玩家本轮输入冲突，以玩家输入为准/.test(blk) && /不要照抄序号 \/ 类型标签/.test(blk),
      blk.slice(0, 520));
    check('v6.7.0 节拍规范源：beats 存在时忽略过期 text（旧文本不进注入）', !v.includes('过期的旧文本不该出现'));
  }

  /* B. 归一：未知类型 → 动作；空行丢弃；>12 拍截断；单拍 >200 字截断 */
  {
    const longText = '甲'.repeat(199) + '乙丙';
    const beats = [{ type: '奇怪类型', text: '第一条' }, { type: '动作', text: '   ' }, { type: '台词', text: longText }];
    for (let i = 0; i < 11; i++) beats.push({ type: '环境', text: '补充' + (i + 1) });
    const h = mkStory({ text: '', beats: beats, at: 1 });
    const v = injBase(h);
    const numbered = (v.match(/\n\d+\. 【/g) || []).length;
    check('v6.7.0 归一：未知类型归「动作」+ 空行丢弃 + 最多 12 拍（第 13 拍被截断不注入）',
      /1\. 【动作】第一条/.test(v) && numbered === 12 && !v.includes('补充11'), JSON.stringify({ numbered }));
    check('v6.7.0 归一：单拍超过 200 字被截断（甲乙截断在 200 字，不带丙）',
      v.includes('甲'.repeat(199) + '乙') && !v.includes('乙丙'), 'longText tail in injection? ' + v.includes('乙丙'));
  }

  /* C. 单拍 / 整段 / 旧 text 的措辞差异 */
  {
    const h1 = mkStory({ text: '', beats: [{ type: '整段', text: '一大段自由文本引导，不分拍' }], at: 1 });
    const v1 = injBase(h1);
    check('v6.7.0 单条「整段」= 旧的单块措辞（不编号、不带节拍指令、不出现 1. 【整段】）',
      /【下一步剧情 · 本轮引导】\n一大段自由文本引导，不分拍/.test(v1) && !/1\. 【/.test(v1)
      && /以上是作者为下一轮正文填写的剧情走向引导/.test(v1) && !/按 1 →/.test(v1));
    const h2 = mkStory({ text: '', beats: [{ type: '动作', text: '只有一拍动作' }], at: 1 });
    const v2 = injBase(h2);
    check('v6.7.0 单条非整段节拍：编号 1. 【动作】+ 单拍指令（把下面这一拍自然写进正文）',
      /把下面这一拍自然写进正文/.test(v2) && /1\. 【动作】只有一拍动作/.test(v2) && !/按 1 → 1/.test(v2));
    const h3 = mkStory({ text: '旧的只有 text 的单段引导', at: 0 });
    const v3 = injBase(h3);
    check('v6.7.0 旧数据（只有 text）：保持旧单块措辞，零回归',
      /【下一步剧情 · 本轮引导】\n旧的只有 text 的单段引导/.test(v3) && !/1\. 【/.test(v3) && /以上是作者为下一轮正文填写的剧情走向引导/.test(v3));
  }

  /* D. 一次性：AI 回复落地同时清空 beats 与 text；删楼不复活 */
  {
    const h = mkStory({ text: '', beats: [{ type: '动作', text: '推门' }, { type: '台词', text: '你来了' }], at: 1 });
    check('v6.7.0 清空前：节拍块在注入里', /1\. 【动作】推门/.test(injBase(h)) && /2\. 【台词】你来了/.test(injBase(h)));
    h.ctx.chat.push({ is_user: false, mes: '正文。' });
    fire(h, 'message_received');
    const st = JSON.parse(h.meta.sjda_story || '{"next":{}}').next || {};
    check('v6.7.0 AI 回复落地：beats 与 text 同时清空、注入不再带节拍块',
      !String(st.text || '').trim() && !(st.beats || []).length && !/下一步剧情 · 本轮引导/.test(injBase(h)), JSON.stringify(st));
    h.ctx.chat.pop();
    fire(h, 'message_deleted');
    check('v6.7.0 删掉该 AI 楼层：下一步剧情保持已清空、不复活', !/下一步剧情 · 本轮引导/.test(injBase(h)));
  }

  /* E. swipe / 重新生成落地同样清空节拍 */
  {
    const h = mkStory({ text: '', beats: [{ type: '动作', text: 'swipe 前的节拍' }], at: 1 });
    h.ctx.chat = [{ is_user: true, mes: '开始' }, { is_user: false, mes: '正文。' }];
    fire(h, 'message_swiped');
    const st = JSON.parse(h.meta.sjda_story || '{"next":{}}').next || {};
    check('v6.7.0 swipe 落地：节拍清空、注入不再带', !String(st.text || '').trim() && !(st.beats || []).length && !/swipe 前的节拍/.test(injBase(h)), JSON.stringify(st));
  }

  /* F. 副 API 接管模式：主 AI 同样拿到编号节拍块（与主模式一致） */
  {
    const h = mkStory({ text: '', beats: [{ type: '动作', text: '副模式节拍一' }, { type: '内心想法', text: '副模式节拍二' }], at: 1 }, { sub: true });
    const v = injBase(h);
    check('v6.7.0 副 API 模式：节拍块同样注入主 AI（1 动作 → 2 内心想法，编号 + 指令）',
      /按 1 → 2 的顺序把以下节拍自然写进正文/.test(v) && /1\. 【动作】副模式节拍一/.test(v) && /2\. 【内心想法】副模式节拍二/.test(v),
      v.slice(-400));
  }
}

/* ==================== §37. v6.8.0 下一步剧情与副 API 写入升级 ==================== */
console.log('\n=== §37. v6.8.0 下一步剧情与副 API 写入升级 ===');
{
  const mkH68 = (metaObj, chatArr, subCfg) => {
    const h = makeHarness();
    h.ctx.chat = chatArr || [{ is_user: true, mes: '开始' }];
    if (metaObj) Object.assign(h.meta, metaObj);
    if (subCfg) {
      h.ctx.accountStorage.setItem('sjda_mgrcfg', JSON.stringify(Object.assign({ mode: 'sub', rounds: 4 }, subCfg === true ? {} : subCfg)));
      h.ctx.accountStorage.setItem('sjda_orgcfg', JSON.stringify({ on: false, every: 10, profile: '', model: '', preset: '', picks: [] }));
      h.ctx.mainApi = 'openai';
      h.ctx.chatCompletionSettings = { chat_completion_source: 'openai' };
      h.ctx.getChatCompletionModel = () => 'mgr-model';
    }
    run(h);
    return h;
  };
  const mkMgr68 = (extraMeta, opts) => {
    opts = opts || {};
    return mkH68(
      Object.assign({
        sjda_base: v2Seed([
          { name: '角色', items: [
            roleSpec('林知夏', { '性别': '女', '年龄': '18', '性格': '沉静', '种族': '人类', '外貌': '短发' }, { id: 'r1', trigger: ['林知夏'] }),
            roleSpec('沈砚', { '性别': '男', '年龄': '20', '性格': '冷静', '种族': '人类', '外貌': '黑衣' }, { id: 'r2', trigger: ['沈砚'] }),
            roleSpec('远程甲', { '性别': '男', '年龄': '30', '性格': '寡言', '种族': '人类', '外貌': '高大' }, { id: 'r3', trigger: ['远程甲'] }),
          ] },
          { name: '地理环境', items: [
            geoSpec('茶馆', { '类型': '建筑', '介绍': '街角茶馆' }, { id: 'g1', trigger: ['茶馆'] }),
          ] },
        ]),
      }, extraMeta || {}),
      opts.chat || [
        { is_user: true, mes: '前情用户' },
        { is_user: false, mes: '前情AI回复，提到了旧事甲。' },
        { is_user: true, mes: '现在用户开口说话。' },
        { is_user: false, mes: '林知夏推门走进茶馆，与沈砚低声交谈。' },
      ],
      opts.cfg || true,
    );
  };
  const mkCC68 = (outs) => {
    let i = 0;
    const calls = [];
    return {
      calls,
      svc: {
        async processRequest(payload) {
          calls.push({ msgs: JSON.parse(JSON.stringify(payload.messages || [])) });
          const out = outs[Math.min(i++, outs.length - 1)];
          return { content: out };
        },
      },
    };
  };
  const storyOf68 = (h) => JSON.parse(h.meta.sjda_story || '{}');

  /* A. actor 格式化、篇幅锚定与视角冲突消解 */
  {
    const h = mkH68({
      sjda_base: v2Seed([]),
      sjda_story: JSON.stringify({
        scene: { time: '', place: '', present: [], note: '', at: 0 },
        next: { text: '', beats: [{ type: '内心想法', actor: '沈砚', text: '他怀疑有人跟踪' }, { type: '动作', text: '不动声色摸向袖中' }], at: 1 },
        events: [], summaries: [],
      }),
    });
    const v = injBase(h);
    check('v6.8.0 actor 格式化 + 多拍篇幅锚定 + 视角优先级说明',
      /1\. 【沈砚 · 内心想法】他怀疑有人跟踪/.test(v)
      && /2\. 【动作】不动声色摸向袖中/.test(v)
      && /确保全部 2 拍都在本轮正文落地/.test(v)
      && /优先于常规叙事视角限制/.test(v), v.slice(-500));
  }

  /* B. nextLast 快照恢复 + 删楼不复活 + keep: true 不清空 */
  {
    const h = mkH68({
      sjda_base: v2Seed([]),
      sjda_story: JSON.stringify({
        scene: { time: '', place: '', present: [], note: '', at: 0 },
        next: { text: '', beats: [{ type: '动作', actor: '林知夏', text: '推门进店' }], keep: false, at: 1 },
        events: [], summaries: [],
      }),
    });
    h.ctx.chat.push({ is_user: false, mes: 'AI 回复。' });
    fire(h, 'message_received');
    const st1 = storyOf68(h);
    check('v6.8.0 消耗后保存 nextLast 快照且 next 清空',
      !(st1.next && st1.next.beats && st1.next.beats.length)
      && st1.nextLast && Array.isArray(st1.nextLast.beats) && st1.nextLast.beats.length === 1
      && st1.nextLast.beats[0].actor === '林知夏', JSON.stringify(st1));
    h.ctx.chat.pop();
    fire(h, 'message_deleted');
    const st2 = storyOf68(h);
    check('v6.8.0 删楼不会自动复活 nextLast',
      !(st2.next && st2.next.beats && st2.next.beats.length)
      && !/推门进店/.test(injBase(h)), JSON.stringify(st2.next));
  }
  {
    const h = mkH68({
      sjda_base: v2Seed([]),
      sjda_story: JSON.stringify({
        scene: { time: '', place: '', present: [], note: '', at: 0 },
        next: { text: '', beats: [{ type: '环境', text: '全程暴雨' }], keep: true, at: 1 },
        events: [], summaries: [],
      }),
    });
    h.ctx.chat.push({ is_user: false, mes: 'AI 回复。' });
    fire(h, 'message_received');
    const st = storyOf68(h);
    check('v6.8.0 keep: true 时 AI 回复落地不自动清空',
      st.next && st.next.keep === true && st.next.beats.length === 1 && st.next.beats[0].text === '全程暴雨',
      JSON.stringify(st.next));
  }

  /* C. 双分区协议解析、硬隔离、分层设定、在场+/在场-、名称容错、mgrUndoFloor 回退场景、70字截断与相似度去重 */
  {
    const h = mkMgr68({
      sjda_story: JSON.stringify({
        scene: { time: '黄昏', place: '街口', present: ['r2'], note: '', at: 10 },
        next: { text: '', beats: [], at: 0 },
        events: [], summaries: [],
      }),
    });
    const longEv = '林知夏在茶馆二楼与沈砚秘密会面，商定明早携带密信前往城北码头汇合并避开巡逻队，确认了接头暗号与撤离路线后分头离开茶馆。';
    const cc = mkCC68([
      '<world_edit>\n~ 角色｜林知夏｜当前动作:走进茶馆\n</world_edit>\n<story_edit>\n@ 场景｜地点:茶馆｜在场+:角色·林知夏（主角）｜在场-:沈砚\n@ 事件｜夜晚｜茶馆｜' + longEv + '\n@ 事件｜夜晚｜茶馆｜' + longEv + '\n</story_edit>',
    ]);
    h.ctx.ChatCompletionService = cc.svc;
    const r = await h.win.__sjdaMgrNow();
    const usr = String(((cc.calls[0] || {}).msgs[1] || {}).content || '');
    const st = storyOf68(h);
    const inj = injBase(h);
    check('v6.8.0 双分区解析 + 硬隔离前情/本轮 + 分层索引（远程甲进其余目录）',
      r && r.ok === true && r.worldN === 1 && r.storyN === 2 && r.sceneCh === true && r.evN === 1
      && /【前情参考/.test(usr) && /前情AI回复/.test(usr)
      && /【本轮待处理楼层/.test(usr) && /林知夏推门走进茶馆/.test(usr)
      && /【其余设定目录/.test(usr) && /远程甲/.test(usr), JSON.stringify({ r, usrHead: usr.slice(0, 200) }));
    check('v6.8.0 @ 场景 在场+ / 在场- + 名称前后缀容错',
      st.scene && st.scene.place === '茶馆' && st.scene.present.join(',') === 'r1',
      JSON.stringify(st.scene));
    check('v6.8.0 @ 事件 70 字截断 + 高度相似去重（只存 1 条且注入超 40 字不被提前截断）',
      (st.events || []).length === 1 && inj.indexOf(longEv.slice(0, 60)) >= 0,
      JSON.stringify({ evN: (st.events || []).length, inj: inj.slice(0, 300) }));
    /* mgrUndoFloor 回退本层场景到 街口 / r2 */
    const u = h.win.__sjdaMgrUndo();
    const stU = storyOf68(h);
    check('v6.8.0 mgrUndoFloor 同步回退 @ 场景（地点回 街口、在场回 r2）',
      u && u.ok === true && stU.scene.place === '街口' && stU.scene.present.join(',') === 'r2',
      JSON.stringify({ u, sc: stU.scene }));
  }

  /* D. 格式失守自动纠偏重试 1 次 */
  {
    const h = mkMgr68();
    const cc = mkCC68([
      '抱歉我没按标签写',
      '<world_edit>\n~ 角色｜林知夏｜当前动作:喝茶\n</world_edit>\n<story_edit></story_edit>',
    ]);
    h.ctx.ChatCompletionService = cc.svc;
    const r = await h.win.__sjdaMgrNow();
    check('v6.8.0 格式失守自动纠偏重试 1 次并成功落地',
      cc.calls.length === 2 && r && r.ok === true && r.worldN === 1
      && itemOf(h, '角色', '林知夏').fields['当前动作'] === '喝茶',
      JSON.stringify({ calls: cc.calls.length, r }));
  }

  /* E. 等待期间手改场景 → 跳过 @ 场景 覆盖，保留 @ 事件 */
  {
    const h = mkMgr68({
      sjda_story: JSON.stringify({
        scene: { time: '黄昏', place: '街口', present: ['r1'], note: '', at: 10 },
        next: { text: '', beats: [], at: 0 }, events: [], summaries: [],
      }),
    });
    h.ctx.ChatCompletionService = {
      async processRequest() {
        const s = storyOf68(h);
        s.scene.place = '作者手改地点';
        s.scene.at = 9999;
        h.meta.sjda_story = JSON.stringify(s);
        return { content: '<world_edit></world_edit>\n<story_edit>\n@ 场景｜地点:模型旧地点\n@ 事件｜夜晚｜街口｜仍写入事件\n</story_edit>' };
      },
    };
    const r = await h.win.__sjdaMgrNow();
    const st = storyOf68(h);
    check('v6.8.0 等待期间手改场景：跳过 @ 场景 自动覆盖，@ 事件 照常写入',
      r && r.ok === true && st.scene.place === '作者手改地点' && (st.events || []).length === 1 && r.skipped >= 1,
      JSON.stringify({ r, st }));
  }

  /* F. weApply 跳过行不挤占合法关系配额（30 行满跳过 + 1 条合法 = 关系） */
  {
    const h = mkMgr68();
    const bads = Array.from({ length: 30 }, (_, i) => '~ 不存在｜鬼魂' + i + '｜年龄:99');
    bads.push('= 林知夏｜沈砚｜甲称:朋友｜乙称:伙伴');
    const cc = mkCC68(['<world_edit>\n' + bads.join('\n') + '\n</world_edit>']);
    h.ctx.ChatCompletionService = cc.svc;
    const r = await h.win.__sjdaMgrNow();
    const rels = (catOf(h, '人物关系').items || []).filter((x) => x && x.rel);
    check('v6.8.0 weApply 跳过行不挤占合法 = 关系配额（30 条跳过后关系仍生效）',
      r && r.ok === true && r.worldN === 1 && rels.some((x) => x.rel.a === 'r1' && x.rel.b === 'r2'),
      JSON.stringify({ r, rels }));
  }

  /* G. 未归卷事件满 20+3 条自动触发分卷大总结（默认留尾 3 条不压，即使非 30 轮） */
  {
    const evs = Array.from({ length: 23 }, (_, i) => ({
      id: 'ev_t' + i, floor: String(i + 1), mkey: '', time: '第1天', place: '茶馆', text: '大事编号' + i, at: i + 1,
    }));
    const h = mkMgr68({
      sjda_story: JSON.stringify({
        scene: { time: '第1天', place: '茶馆', present: ['r1'], note: '', at: 1 },
        next: { text: '', beats: [], at: 0 },
        events: evs, summaries: [], autoSum: true, autoSumAt: 0,
      }),
    });
    const cc = mkCC68([
      '<world_edit></world_edit>\n<story_edit></story_edit>',
      '这是自动触发的 20 条事件分卷大总结。',
    ]);
    h.ctx.ChatCompletionService = cc.svc;
    await h.win.__sjdaMgrNow();
    await new Promise((res) => setTimeout(res, 60));
    const st = storyOf68(h);
    check('v6.12.0 未归卷事件满 20+3 条自动触发封卷（封存最旧 20 条、留尾 3 条不压）',
      cc.calls.length === 2 && (st.summaries || []).length === 1
      && st.summaries[0].childIds.length === 20
      && /20 条事件分卷大总结/.test(st.summaries[0].text),
      JSON.stringify({ calls: cc.calls.length, sums: st.summaries }));
  }

  /* H. Review#1/#2：分层上下文读取 it.rel.a/b + 1 跳扩展 + 精简目录停用/锁定/禁整标签 */
  {
    const seed = JSON.parse(v2Seed([
      { name: '角色', items: [
        roleSpec('林知夏', { '性别': '女', '年龄': '18', '性格': '沉静', '种族': '人类', '外貌': '短发' }, { id: 'r1', trigger: ['林知夏'] }),
        roleSpec('关联人', { '性别': '男', '年龄': '28', '性格': '温厚', '种族': '人类', '外貌': '长袍' }, { id: 'r_hop', trigger: ['关联人'] }),
        roleSpec('休眠甲', { '性别': '男', '年龄': '40', '性格': '冷', '种族': '人类', '外貌': '疤痕' }, { id: 'r_off', on: false, trigger: ['休眠甲'] }),
        roleSpec('锁住乙', { '性别': '女', '年龄': '22', '性格': '稳', '种族': '人类', '外貌': '短剑' }, { id: 'r_lock', lock: true, trigger: ['锁住乙'] }),
        roleSpec('禁整丙', { '性别': '男', '年龄': '35', '性格': '谨', '种族': '人类', '外貌': '眼镜' }, { id: 'r_org', orgLock: true, trigger: ['禁整丙'] }),
      ] },
      { name: '人物关系', items: [
        { id: 'rel1', title: '林知夏-关联人', rel: { kind: 'role', a: 'r1', b: 'r_hop', ab: '徒弟', ba: '师父' } },
      ] },
    ]));
    const h = mkH68(
      {
        sjda_base: JSON.stringify(seed),
        sjda_story: JSON.stringify({
          scene: { time: '夜', place: '茶馆', present: ['r1'], note: '', at: 1 },
          next: { text: '', beats: [], at: 0 }, events: [], summaries: [],
        }),
      },
      [{ is_user: true, mes: '开始' }, { is_user: false, mes: '林知夏独自坐着。' }],
      true,
    );
    const cc = mkCC68(['<world_edit></world_edit>\n<story_edit></story_edit>']);
    h.ctx.ChatCompletionService = cc.svc;
    await h.win.__sjdaMgrNow();
    const usr = String(((cc.calls[0] || {}).msgs[1] || {}).content || '');
    const activePart = usr.split('【其余设定目录')[0] || '';
    const idxPart = (usr.split('【其余设定目录')[1] || '').split('【当前场景')[0] || '';
    check('v6.8.0-R2 分层上下文保留 it.rel.a/b 关系并通过 1 跳带入关联条目',
      /关联人/.test(activePart) && /师父/.test(activePart) && /徒弟/.test(activePart),
      activePart.slice(0, 400));
    check('v6.8.0-R2 精简目录正确标注 停用(on:false) / 锁定 / 禁整',
      /休眠甲.*停用/.test(idxPart) && /锁住乙.*锁定/.test(idxPart) && /禁整丙.*禁整/.test(idxPart),
      idxPart);
  }

  /* I. Review#3：删/编中间楼层不回退末楼当前场景；删末楼正确回退 */
  {
    const h = mkMgr68(
      {
        sjda_story: JSON.stringify({
          scene: { time: '夜', place: '地点4', present: ['r1'], note: '', at: 400 },
          sceneLog: [
            { mkey: 'MK_2', floor: '2', prev: { time: '晨', place: '地点1', present: [], note: '', at: 100 }, appliedAt: 200 },
            { mkey: 'MK_3', floor: '3', prev: { time: '午', place: '地点2', present: [], note: '', at: 200 }, appliedAt: 300 },
            { mkey: 'MK_4', floor: '4', prev: { time: '暮', place: '地点3', present: [], note: '', at: 300 }, appliedAt: 400 },
          ],
          next: { text: '', beats: [], at: 0 }, events: [], summaries: [],
        }),
      },
      {
        chat: [
          { is_user: true, mes: 'u1' },
          { is_user: false, mes: 'm2_old' },
          { is_user: false, mes: 'm3' },
          { is_user: false, mes: 'm4' },
        ],
      },
    );
    /* 用真实 weKey 写入 sceneLog */
    const bStr = (s) => {
      let hh = 0; for (let i = 0; i < s.length; i++) hh = ((hh * 31) + s.charCodeAt(i)) | 0;
      return hh + '|0|' + s.length;
    };
    const k2 = bStr('m2_old'), k3 = bStr('m3'), k4 = bStr('m4');
    const sInit = storyOf68(h);
    sInit.sceneLog[0].mkey = k2; sInit.sceneLog[1].mkey = k3; sInit.sceneLog[2].mkey = k4;
    h.meta.sjda_story = JSON.stringify(sInit);
    /* 编辑中间第 2 楼 → mkey 变化，但末楼仍存活 → 当前场景必须保留 地点4 */
    h.ctx.chat[1].mes = 'm2_edited_long_content';
    fire(h, 'message_edited');
    const sMid = storyOf68(h);
    check('v6.8.0-R2 编辑中间楼层只清死日志项，保留末楼当前场景（地点4）',
      sMid.scene.place === '地点4' && (sMid.sceneLog || []).length === 2,
      JSON.stringify({ place: sMid.scene.place, log: sMid.sceneLog }));
    /* 删除末楼第 4 楼 → 正确回退到地点3 */
    h.ctx.chat.pop();
    fire(h, 'message_deleted');
    const sEnd = storyOf68(h);
    check('v6.8.0-R2 删除末楼后当前场景正确回退至 地点3',
      sEnd.scene.place === '地点3' && (sEnd.sceneLog || []).length === 1,
      JSON.stringify({ place: sEnd.scene.place, log: sEnd.sceneLog }));
  }

  /* J. Review#4：纠偏重试期间楼层变化丢弃结果；强制重跑等待期间保护手改 */
  {
    const h = mkMgr68();
    let callN = 0;
    h.ctx.ChatCompletionService = {
      async processRequest() {
        callN++;
        if (callN === 1) return { content: '格式不对，没有标签' };
        h.ctx.chat[h.ctx.chat.length - 1].mes = '楼层在重试期间被替换了！';
        return { content: '<world_edit>\n~ 角色｜林知夏｜当前动作:不该写入\n</world_edit>' };
      },
    };
    const r = await h.win.__sjdaMgrNow();
    check('v6.8.0-R2 纠偏重试期间楼层变化返回 floor_changed 且不落盘',
      callN === 2 && r && r.ok === false && r.why === 'floor_changed'
      && itemOf(h, '角色', '林知夏').fields['当前动作'] !== '不该写入',
      JSON.stringify({ callN, r }));
  }
  {
    const h = mkMgr68();
    h.ctx.ChatCompletionService = {
      async processRequest() {
        const b = JSON.parse(h.meta.sjda_base);
        const r1 = b.cats.find((c) => c.name === '角色').items.find((x) => x.title === '林知夏');
        r1.fields['性格'] = '等待期间手改性格';
        h.meta.sjda_base = JSON.stringify(b);
        return { content: '<world_edit>\n~ 角色｜林知夏｜当前动作:喝茶\n</world_edit>' };
      },
    };
    const r = await h.win.__sjdaMgrNow();
    const lzx = itemOf(h, '角色', '林知夏');
    check('v6.8.0-R2 强制重跑等待期间手改设定不被覆盖（保留手改性格 + 合并当前动作）',
      r && r.ok === true && lzx.fields['性格'] === '等待期间手改性格' && lzx.fields['当前动作'] === '喝茶',
      JSON.stringify({ r, fields: lzx && lzx.fields }));
  }
}

/* ==================== §38 v6.9.0 开场白（第 0 楼）保护 + 副 API 设定共创助手 ==================== */
console.log('\n=== §38. v6.9.0 开场白（第 0 楼）自动整理门禁 / 首轮自动并入 / 副 API 设定共创助手 ===');
{
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitTurn = () => sleep(20);
  const mkH69 = (extraMeta, chatArr, mgrCfgOverride) => {
    const h = makeHarness();
    h.ctx.chat = chatArr || [{ is_user: false, mes: '开场白：雨夜里你推开了开场客栈的木门，掌柜说林知夏刚离开。' }];
    Object.assign(h.meta, {
      sjda_base: v2Seed([
        { name: '角色', items: [
          roleSpec('林知夏', { '性别': '女', '年龄': '18', '性格': '沉静', '种族': '人类', '外貌': '短发' }, { id: 'r1', trigger: ['林知夏'] }),
          roleSpec('锁角色', { '性别': '男', '年龄': '25', '性格': '刚烈', '种族': '人类', '外貌': '长发' }, { id: 'r2', trigger: ['锁角色'], lock: true }),
          roleSpec('禁整角色', { '性别': '女', '年龄': '30', '性格': '谨慎', '种族': '人类', '外貌': '素衣' }, { id: 'r3', trigger: ['禁整角色'], orgLock: true }),
          roleSpec('玩家甲', { '性别': '男', '年龄': '20', '性格': '开朗', '种族': '人类', '外貌': '黑发' }, { id: 'p1', trigger: ['玩家甲'], player: true }),
        ] },
        { name: '地理环境', items: [
          geoSpec('茶馆', { '类型': '建筑', '介绍': '街角茶馆' }, { id: 'g1', trigger: ['茶馆'] }),
          geoSpec('开场客栈', { '类型': '建筑', '介绍': '山脚客栈' }, { id: 'g2', trigger: ['开场客栈'] }),
        ] },
      ]),
    }, extraMeta || {});
    const cfg = Object.assign({ mode: 'sub', rounds: 6, autoWriteWorld: true, autoWriteStory: true, retryOnBadFormat: false }, mgrCfgOverride || {});
    h.ctx.accountStorage.setItem('sjda_mgrcfg', JSON.stringify(cfg));
    h.ctx.accountStorage.setItem('sjda_orgcfg', JSON.stringify({ on: false, every: 10, profile: '', model: '', preset: '', picks: [] }));
    h.ctx.getChatCompletionModel = () => 'test-sub-model';
    h.ctx.chatCompletionSettings = { chat_completion_source: 'openai' };
    h.ctx.mainApi = 'openai';
    run(h);
    return h;
  };

  /* 38.1 第 0 楼自动触发跳过（RECEIVED / SWIPED / EDITED），手动放行且写 openingDoneKey */
  {
    const h = mkH69();
    let calls = 0;
    h.ctx.ChatCompletionService = {
      async processRequest() {
        calls++;
        return { content: '<world_edit>\n</world_edit>\n<story_edit>\n</story_edit>' };
      },
    };
    fire(h, 'message_received');
    fire(h, 'message_swiped');
    fire(h, 'message_edited', 0);
    await sleep(1750);
    check('38.1 第 0 楼开场白自动触发（RECEIVED/SWIPED/EDITED）均跳过且 0 调用', calls === 0, 'calls=' + calls);

    const rm = await h.win.__sjdaMgrNow();
    const ops0 = JSON.parse(h.meta.sjda_ops || '{}');
    check('38.1b 手动「管理本层」放行第 0 楼并记录 openingDoneKey',
      rm && rm.ok === true && calls === 1 && !!ops0.openingDoneKey,
      JSON.stringify({ rm, calls, openingDoneKey: ops0.openingDoneKey }));
  }

  /* 38.2 关掉 skipOpeningFloor 后第 0 楼允许自动触发 */
  {
    const h = mkH69(null, null, { skipOpeningFloor: false });
    let calls = 0;
    h.ctx.ChatCompletionService = {
      async processRequest() {
        calls++;
        return { content: '<world_edit>\n</world_edit>' };
      },
    };
    fire(h, 'message_received');
    await sleep(650);
    check('38.2 关闭 skipOpeningFloor 后第 0 楼自动整理照常触发', calls === 1, 'calls=' + calls);
  }

  /* 38.3 首轮正式回复自动并入未入库的第 0 楼，不进前情参考，并展开开场白实体 */
  {
    const h = mkH69(null, [
      { is_user: false, mes: '开场白：你在开场客栈遇见了躲雨的客商。' },
      { is_user: true, mes: '我坐到炉火边。' },
      { is_user: false, mes: '林知夏端来热茶。' },
    ]);
    const seen = [];
    h.ctx.ChatCompletionService = {
      async processRequest(payload) {
        const u = (payload.messages || []).filter((m) => m.role === 'user').map((m) => m.content).join('\n');
        seen.push(u);
        return { content: '<world_edit>\n</world_edit>' };
      },
    };
    await h.win.__sjdaMgrNow();
    const p1 = seen[0] || '';
    const histIdx = p1.indexOf('【前情参考');
    const curIdx = p1.indexOf('【本轮待处理楼层');
    const curBlock = curIdx >= 0 ? p1.slice(curIdx) : p1;
    const histBlock = (histIdx >= 0 && curIdx > histIdx) ? p1.slice(histIdx, curIdx) : '';
    check('38.3 首轮正式回复自动并入第 0 楼（在【本轮】不在【前情】且展开开场客栈）',
      curBlock.includes('【开场白（第 0 楼') && curBlock.includes('开场客栈遇见了躲雨的客商')
      && !histBlock.includes('开场客栈遇见了躲雨的客商')
      && p1.includes('山脚客栈'),
      'len=' + p1.length);

    /* 若第 0 楼已被标记 openingDoneKey → 不再并入 */
    const ops1 = JSON.parse(h.meta.sjda_ops || '{}');
    const fp0 = h.ctx.chat[0].mes.slice(0, 60);
    // 手动先用 idx=0 方式验证：直接模拟 openingDoneKey = weKey 效果，换新聊天验证第 2 轮不并入
    void ops1; void fp0;
    h.ctx.chat.push({ is_user: true, mes: '第二轮提问' });
    h.ctx.chat.push({ is_user: false, mes: '第二轮AI回复。' });
    await h.win.__sjdaMgrNow();
    const p2 = seen[1] || '';
    check('38.3b 第 2 轮不再重复并入【开场白（第 0 楼】', !p2.includes('【开场白（第 0 楼'), 'seen2');
  }

  /* 38.4 手动跑过第 0 楼后，首轮正式回复不重复并入 */
  {
    const h = mkH69(null, [{ is_user: false, mes: '开场白：独特的旧码头雾气。' }]);
    const seen = [];
    h.ctx.ChatCompletionService = {
      async processRequest(payload) {
        const u = (payload.messages || []).filter((m) => m.role === 'user').map((m) => m.content).join('\n');
        seen.push(u);
        return { content: '<world_edit>\n</world_edit>' };
      },
    };
    await h.win.__sjdaMgrNow(); // 第 0 楼手动跑完，记 openingDoneKey
    h.ctx.chat.push({ is_user: true, mes: '我走上栈桥。' });
    h.ctx.chat.push({ is_user: false, mes: '汽笛响起。' });
    await h.win.__sjdaMgrNow();
    const p2 = seen[1] || '';
    check('38.4 第 0 楼已手动管理过，首轮正式回复不重复并入【开场白（第 0 楼】',
      !p2.includes('【开场白（第 0 楼'), 'should not merge opening again');
  }

  /* 38.5 MESSAGE_SWIPED 防抖（连续 swipe 合并为 1 次调用） */
  {
    const h = mkH69(null, [
      { is_user: true, mes: '你好' },
      { is_user: false, mes: '第一版回复' },
    ]);
    let calls = 0;
    h.ctx.ChatCompletionService = {
      async processRequest() {
        calls++;
        return { content: '<world_edit>\n</world_edit>' };
      },
    };
    fire(h, 'message_swiped');
    await sleep(300);
    fire(h, 'message_swiped');
    await sleep(300);
    fire(h, 'message_swiped');
    await sleep(400);
    check('38.5 MESSAGE_SWIPED 在 1600ms 防抖窗口内尚未提前触发', calls === 0, 'calls=' + calls);
    await sleep(1400);
    check('38.5b 连续 swipe 停止后合并为恰好 1 次调用', calls === 1, 'calls=' + calls);
  }

  /* 38.6 副 API 助手：多轮消息透传 + generateRaw 兜底 */
  {
    const h = mkH69();
    const got = [];
    h.ctx.ChatCompletionService = {
      async processRequest(payload) {
        got.push(payload.messages);
        return { content: '收到，我们继续讨论。' };
      },
    };
    await h.win.__sjdaAssistSend('想加一个港城势力');
    await h.win.__sjdaAssistSend('它的首领是谁？');
    const m2 = got[1] || [];
    check('38.6 助手多轮对话透传原生 user/assistant messages',
      m2.some((x) => x.role === 'user' && x.content.includes('港城势力'))
      && m2.some((x) => x.role === 'assistant' && x.content.includes('继续讨论'))
      && m2.some((x) => x.role === 'user' && x.content.includes('首领是谁')),
      JSON.stringify(m2.map((x) => x.role)));

    delete h.ctx.ChatCompletionService;
    let rawPrompt = '';
    h.ctx.generateRaw = async (opts) => { rawPrompt = opts.prompt; return '兜底回复 OK'; };
    const gr = await h.win.__sjdaAssistSend('再补一条历史');
    check('38.6b generateRaw 兜底扁平化多轮上下文',
      gr && gr.ok === true && rawPrompt.includes('【用户】') && rawPrompt.includes('【助手】'),
      rawPrompt.slice(0, 120));
  }

  /* 38.7 助手三档权限硬拦截（read / create / edit） */
  {
    const h = mkH69();
    const mixedReply = [
      '这是混合提案：',
      '<world_edit>',
      '+ 势力组织｜黑帆会｜类型:组织｜简介:港口帮派｜触发:黑帆会',
      '+ 角色｜周七｜性别:男｜年龄:35｜性格:狡猾｜种族:人类｜外貌:独眼｜触发:周七',
      '= 黑帆会｜周七｜首领',
      '~ 角色｜林知夏｜性格:暴躁',
      '- 角色｜林知夏',
      '- = 黑帆会｜周七｜首领',
      '$ 金钱｜+100',
      '@ 场景｜地点:码头',
      '~ 角色｜锁角色｜性格:改锁',
      '~ 角色｜禁整角色｜性格:改禁整',
      '~ 角色｜玩家甲｜名称:假名',
      '</world_edit>',
      '<dir_edit>',
      '+ 方向｜类型:建设｜分类:势力组织｜数量:1｜内容:扩充港口势力',
      '! 方向｜扩充港口',
      '</dir_edit>',
    ].join('\n');
    h.ctx.ChatCompletionService = { async processRequest() { return { content: mixedReply }; } };

    /* read 档：全拦 */
    h.win.__sjdaAssistSetPerm('read');
    const rRead = await h.win.__sjdaAssistSend('给我方案');
    check('38.7 read 档硬拦截全部 <world_edit> 与 <dir_edit> 提案',
      rRead && rRead.ok === true && rRead.proposal
      && rRead.proposal.worldLines.length === 0 && rRead.proposal.dirOps.length === 0 && rRead.proposal.blocked.length > 0,
      JSON.stringify(rRead && rRead.proposal));

    /* create 档：仅放行 + / =（非删） / + 方向 */
    h.win.__sjdaAssistSetPerm('create');
    const rCreate = await h.win.__sjdaAssistSend('按创作模式出变更单');
    const pCreate = rCreate && rCreate.proposal;
    check('38.7b create 档仅放行 + / = / +方向，拦截 ~/ - / - = / $ / @ / !方向',
      pCreate
      && pCreate.worldLines.length === 3
      && pCreate.dirOps.length === 1 && pCreate.dirOps[0].sym === '+'
      && pCreate.blocked.length >= 8,
      JSON.stringify({ w: pCreate && pCreate.worldLines.length, d: pCreate && pCreate.dirOps.length, b: pCreate && pCreate.blocked.length }));

    /* edit 档：放开 ~/ - = / !方向；仍硬拦 - / $ / @ / 锁定 / 禁整 / 玩家名称 */
    h.win.__sjdaAssistSetPerm('edit');
    const rEdit = await h.win.__sjdaAssistSend('按编辑模式出变更单');
    const pEdit = rEdit && rEdit.proposal;
    const blockedRaws = (pEdit && pEdit.blocked || []).map((x) => x.raw);
    check('38.7c edit 档放开 ~/ - = / !方向，仍硬拦 - / $ / @ / 锁定 / 禁整 / 玩家名称',
      pEdit
      && pEdit.worldLines.some((l) => l.startsWith('~ 角色｜林知夏'))
      && pEdit.worldLines.some((l) => l.startsWith('- = 黑帆会'))
      && pEdit.dirOps.some((d) => d.sym === '!')
      && blockedRaws.some((l) => l.startsWith('- 角色｜林知夏'))
      && blockedRaws.some((l) => l.startsWith('$ 金钱'))
      && blockedRaws.some((l) => l.startsWith('@ 场景'))
      && blockedRaws.some((l) => l.includes('锁角色'))
      && blockedRaws.some((l) => l.includes('禁整角色'))
      && blockedRaws.some((l) => l.includes('玩家甲')),
      JSON.stringify({ w: pEdit && pEdit.worldLines, b: blockedRaws }));
  }

  /* 38.8 局部勾选应用（设定 + 设定方向联动）+ 一键无损撤销 */
  {
    const h = mkH69();
    h.ctx.ChatCompletionService = {
      async processRequest() {
        return {
          content: [
            '提案如下',
            '<world_edit>',
            '+ 地理环境｜灯塔｜位置:海岸｜介绍:海边老灯塔｜触发:灯塔',
            '+ 地理环境｜礁石湾｜位置:海岸｜介绍:暗礁密布｜触发:礁石湾',
            '</world_edit>',
            '<dir_edit>',
            '+ 方向｜类型:建设｜分类:地理环境｜数量:2｜内容:完善海岸线设定',
            '</dir_edit>',
          ].join('\n'),
        };
      },
    };
    const sent = await h.win.__sjdaAssistSend('生成海岸线设定');
    const pid = sent.proposal.id;
    const baseBefore = h.meta.sjda_base;
    check('38.8 对话生成提案后绝不自动落盘',
      !itemOf(h, '地理环境', '灯塔') && !h.meta.sjda_setgoals, 'should not auto-write');

    // 只勾选第 0 项（灯塔）+ 方向，取消第 1 项（礁石湾）
    const ap = h.win.__sjdaAssistApply(pid, { checks: { w: { 0: true, 1: false }, d: { 0: true } } });
    await waitTurn();
    check('38.8b 局部勾选应用仅写入灯塔和设定方向，不写未勾选的礁石湾',
      ap && ap.ok === true
      && !!itemOf(h, '地理环境', '灯塔')
      && !itemOf(h, '地理环境', '礁石湾')
      && /完善海岸线设定/.test(String(h.meta.sjda_setgoals || '')),
      JSON.stringify({ ap, goals: h.meta.sjda_setgoals }));

    const un = h.win.__sjdaAssistUndo(pid);
    await waitTurn();
    check('38.8c 一键撤销同时无损回滚设定库与设定方向',
      un && un.ok === true
      && !itemOf(h, '地理环境', '灯塔')
      && !/完善海岸线设定/.test(String(h.meta.sjda_setgoals || ''))
      && !h.meta.sjda_assist_snap,
      JSON.stringify({ un, sameBase: h.meta.sjda_base === baseBefore, goals: h.meta.sjda_setgoals }));
  }

  /* 38.9 聊天切换隔离（assist 运行态重置，聊天记录按 chatMeta 隔离） */
  {
    const h = mkH69();
    h.ctx.ChatCompletionService = { async processRequest() { return { content: '聊天 A 的回复' }; } };
    await h.win.__sjdaAssistSend('聊天 A 的消息');
    const stA = h.win.__sjdaAssistState();
    check('38.9 聊天 A 保存独立助手会话', stA && stA.chat.msgs.length === 2, 'len=' + (stA && stA.chat.msgs.length));
    h.ctx.chatMetadata = { sjda_base: h.meta.sjda_base };
    fire(h, 'chat_id_changed');
    const stB = h.win.__sjdaAssistState();
    check('38.9b 切换到空聊天 B 后助手会话隔离为空', stB && stB.chat.msgs.length === 0, 'len=' + (stB && stB.chat.msgs.length));
  }

  /* 38.10 Round 2: create 档硬拦 + 同名覆写；edit 档 + 同名仍拦锁/玩家控制项 */
  {
    const h = mkH69();
    h.ctx.ChatCompletionService = {
      async processRequest() {
        return {
          content: [
            '<world_edit>',
            '+ 角色｜林知夏｜性格:被覆写',
            '+ 角色｜锁角色｜性格:改锁',
            '+ 角色｜玩家甲｜名称:假名',
            '+ 地理环境｜茶馆｜介绍:被覆写茶馆',
            '</world_edit>',
          ].join('\n'),
        };
      },
    };
    h.win.__sjdaAssistSetPerm('create');
    const rC = await h.win.__sjdaAssistSend('试试同名覆盖');
    const bC = (rC.proposal && rC.proposal.blocked || []).map((x) => x.raw);
    check('38.10 create 档硬拦截全部 + 撞同名覆盖（林知夏/锁角色/玩家甲/茶馆）',
      rC.proposal && rC.proposal.worldLines.length === 0 && bC.length === 4,
      JSON.stringify({ w: rC.proposal && rC.proposal.worldLines, b: bC }));

    h.win.__sjdaAssistSetPerm('edit');
    const rE = await h.win.__sjdaAssistSend('编辑档同名检查');
    const bE = (rE.proposal && rE.proposal.blocked || []).map((x) => x.raw);
    check('38.10b edit 档对 + 同名仍硬拦锁定角色与玩家控制项',
      rE.proposal
      && bE.some((x) => x.includes('锁角色'))
      && bE.some((x) => x.includes('玩家甲'))
      && rE.proposal.worldLines.some((x) => x.includes('林知夏')),
      JSON.stringify({ w: rE.proposal && rE.proposal.worldLines, b: bE }));
  }

  /* 38.11 Round 2: 首轮 systemPrompt 读取 v2 真实关系并展开本轮消息命中的条目 */
  {
    const h = mkH69();
    const b = JSON.parse(h.meta.sjda_base);
    b.cats.push({
      id: 'relcat',
      name: '人物关系',
      items: [{ id: 'rel1', title: '', rel: { kind: 'bond', a: 'r1', b: 'r2', ab: '师妹', ba: '师兄' } }],
    });
    h.meta.sjda_base = JSON.stringify(b);
    let capturedSys = '';
    h.ctx.ChatCompletionService = {
      async processRequest(payload) {
        capturedSys = (payload.messages || []).filter((m) => m.role === 'system').map((m) => m.content).join('\n');
        return { content: '明白。' };
      },
    };
    await h.win.__sjdaAssistSend('请帮我扩写林知夏和锁角色的故事');
    check('38.11 首轮 systemPrompt 展开本轮消息命中的条目正文并读取 v2 真实关系',
      capturedSys.includes('林知夏') && capturedSys.includes('短发')
      && capturedSys.includes('师妹') && capturedSys.includes('师兄')
      && !capturedSys.includes('（暂无关系）'),
      capturedSys.slice(0, 260));
  }

  /* 38.12 Round 2: 同批新建条目 + 建设方向使用工作副本基线（不含错算进度） */
  {
    const h = mkH69();
    h.ctx.ChatCompletionService = {
      async processRequest() {
        return {
          content: [
            '<world_edit>',
            '+ 地理环境｜新码头｜位置:海岸｜介绍:繁忙渔港｜触发:新码头',
            '</world_edit>',
            '<dir_edit>',
            '+ 方向｜类型:建设｜分类:地理环境｜数量:2｜内容:再补两个海岸地点',
            '</dir_edit>',
          ].join('\n'),
        };
      },
    };
    const sent = await h.win.__sjdaAssistSend('加新码头并建海岸线方向');
    const ap = h.win.__sjdaAssistApply(sent.proposal.id);
    const goalsAfter = JSON.parse(h.meta.sjda_setgoals || '{"list":[]}');
    const g0 = (goalsAfter.list || [])[0];
    check('38.12 同批新建 1 条地理环境 + 建设方向，方向 base=3（已含新码头）',
      ap && ap.ok === true && g0 && g0.base === 3,
      JSON.stringify({ ap, g0 }));
  }
}

/* ==================== §39 v6.10.0：剧情标记 / 自然因果 / P0 缺陷全量回归 ==================== */
console.log('\n=== 39. v6.10.0：剧情标记 / 自然因果 / P0 缺陷全量回归 ===');
{
  const mkH610 = (mode = 'player') => {
    const h = makeHarness();
    h.meta.sjda_playmode = JSON.stringify(mode);
    h.meta.sjda_base = JSON.stringify({
      v: 2,
      cats: [
        { id: 'c_world', name: '世界规则', items: [{ id: 'w1', title: '灵气法则', fields: { '适用范围': '全城', '规则内容': '常驻' } }] },
        { id: 'c_role', name: '角色', items: [
          { id: 'p_user', title: '<user>', sub: '人物', player: true, lock: true, fields: { '性别': '女', '年龄': '18', '性格': '冷静' } },
          { id: 'r1', title: '林知夏', sub: '人物', fields: { '性别': '女', '年龄': '20', '性格': '谨慎', '种族': '人', '外貌': '短发' }, trigger: ['林知夏'] },
          { id: 'r2', title: '停用甲', sub: '人物', on: false, fields: { '性别': '男', '年龄': '30', '性格': '沉默', '种族': '人', '外貌': '灰衣' } },
        ] },
        { id: 'c_geo', name: '地理环境', items: [{ id: 'g1', title: '青石镇', fields: { '位置': '城南', '介绍': '小镇' } }] },
        { id: 'c_rel', name: '人物关系', items: [
          { id: 'rel1', title: '林知夏 ↔ 停用甲', rel: { kind: 'role', a: 'r1', b: 'r2', ab: '同门', ba: '师兄' }, on: false },
        ] },
      ],
    });
    h.ctx.chat = [{ is_user: false, mes: '开场白。' }, { is_user: true, mes: '我推门' }, { is_user: false, mes: '门开了。' }];
    const patchedSrc = SRC.replace(/\}\)\(\);\s*$/, '\n;globalThis.__t610 = { inject, injectCore, readBase, writeBase, readPlayCausal, writePlayCausal, playPerspectiveText, portableOfBase, parseImportEx, storyAtParse, relUpsert, goalProgress, weApply, weParseLine, assistFilterWorldOp, assistParseDirLine, assistFilterDirOp, assistBaseSig, assistStateSig, assistPreviewProposal, assistParseReply, assistApplyProposal, assistUndoLast, assistSend, assistReadChat, assistReadSnap, mergeBase, tplBackupObj, tplBackupParse, tplBackupApply, readTrash, mgrSystemPrompt, mgrUserPrompt, mgrFloorDialogueParts, mgrRunFloor, readOps, writeOps, readStory, writeStory, writeGoals, readGoals };\n})();');
    const sandbox = { SillyTavern: { getContext: () => h.ctx }, console: { log() {}, warn() {}, error() {} } };
    sandbox.window = sandbox; sandbox.globalThis = sandbox; sandbox.addEventListener = () => {};
    const fn = new Function('globalThis', 'window', 'document', 'navigator', 'SillyTavern', 'console', patchedSrc);
    fn(sandbox, sandbox, undefined, undefined, sandbox.SillyTavern, sandbox.console);
    h.win = sandbox;
    h.api = sandbox.__t610;
    return h;
  };

  const h = mkH610('player');
  // 39.1 【剧情：…】注入 & 自然因果开关（默认开）
  const pDefault = h.api.playPerspectiveText();
  check('39.1 默认玩家模式含【剧情：…】与【设定：…】规则且默认开启自然因果',
    /【输入标记 · 【剧情：…】与【设定：…】/.test(pDefault) && /必/.test(pDefault) && /最高优先级既定事实/.test(pDefault)
    && /【行动结果 · 自然因果】/.test(pDefault) && /把 <user> 发起的言行与试探自然展开/.test(pDefault) && /充分展开/.test(pDefault));
  h.api.writePlayCausal(false);
  const pCausalOff = h.api.playPerspectiveText();
  check('39.2 关闭自然因果后不再注入双向护栏',
    !/【行动结果 · 自然因果】/.test(pCausalOff));
  h.api.writePlayCausal(true);
  const hGod = mkH610('god');
  hGod.api.writePlayCausal(true);
  const pGod = hGod.api.playPerspectiveText();
  check('39.3 上帝模式不注入自然因果但保留【剧情：…】与【设定：…】规则',
    !/【行动结果 · 自然因果】/.test(pGod) && /【输入标记 · 【剧情：…】与【设定：…】/.test(pGod));

  // 39.4 导出保留停用条目与停用关系
  const port = h.api.portableOfBase(h.api.readBase());
  check('39.4 portableOfBase 保留停用条目与停用关系（含 停用: true）',
    (port.关系 || []).some((r) => r.类型 === '角色关系' && r.甲 === '林知夏' && r.乙 === '停用甲' && r.停用 === true),
    JSON.stringify(port.关系));
  const reImp = h.api.parseImportEx(JSON.stringify(port));
  const reRel = reImp.ok && reImp.base.cats.find((c) => c.name === '人物关系');
  check('39.5 parseImportEx 还原停用关系边 on === false',
    !!(reRel && reRel.items && reRel.items.some((e) => e.on === false)),
    JSON.stringify(reImp.error || reRel));

  // 39.6 复合分类 角色·人物 无法穿透助手权限与锁定
  const opBypass = h.api.weParseLine('~ 角色·人物｜林知夏｜年龄:99');
  const whyBypass = h.api.assistFilterWorldOp(opBypass, 'create', h.api.readBase());
  check('39.6 复合分类 角色·人物 在 create 档仍被拦截', !!whyBypass, whyBypass);

  // 39.7 weUpdV2 锁定玩家不可改 + 禁 AI 自锁
  const rLockPl = h.api.weApply([h.api.weParseLine('~ 角色｜<user>｜年龄:99')], { allowAdd: true, manual: true, base: JSON.parse(JSON.stringify(h.api.readBase())), dry: true });
  check('39.7 weUpdV2 拦截修改已锁定的玩家条目', rLockPl.skip.length === 1 && /已锁定/.test(rLockPl.skip[0].why), JSON.stringify(rLockPl.skip));
  const rSelfLock = h.api.weApply([h.api.weParseLine('+ 角色｜新角色｜性别:男｜年龄:20｜性格:冷｜种族:人｜外貌:高｜锁定:是')], { allowAdd: true, manual: true, base: JSON.parse(JSON.stringify(h.api.readBase())), dry: true });
  check('39.8 weAddV2 禁止 AI 写入锁定控制项', rSelfLock.skip.length === 1 && /锁定/.test(rSelfLock.skip[0].why), JSON.stringify(rSelfLock.skip));

  // 39.9 @ 事件保留空时间/地点段
  const ev1 = h.api.storyAtParse('@ 事件｜｜青石镇｜突然下雨');
  const ev2 = h.api.storyAtParse('@ 事件｜｜｜突然下雨');
  check('39.9 storyAtParse 正确解析留空时间/地点的 @ 事件',
    ev1 && ev1.time === '' && ev1.place === '青石镇' && ev1.text === '突然下雨'
    && ev2 && ev2.time === '' && ev2.place === '' && ev2.text === '突然下雨',
    JSON.stringify({ ev1, ev2 }));

  // 39.10 relUpsert 反向更新不制造自环
  const bRel = JSON.parse(JSON.stringify(h.api.readBase()));
  h.api.relUpsert(bRel, 'role', 'r2', 'r1', '师兄', '师妹', { noFx: true });
  const edgeAfter = bRel.cats.find((c) => c.name === '人物关系').items.find((x) => x.id === 'rel1');
  check('39.10 relUpsert 反向更新不制造自环',
    edgeAfter && edgeAfter.rel.a === 'r1' && edgeAfter.rel.b === 'r2' && edgeAfter.rel.a !== edgeAfter.rel.b,
    JSON.stringify(edgeAfter));

  // 39.11 goalProgress 排除玩家条目
  const gp = h.api.goalProgress({ cat: '角色', sub: '人物', base: 0 });
  check('39.11 goalProgress 计数排除玩家条目', gp && gp.n === 2, JSON.stringify(gp));

  // 39.12 assistBaseSig / assistStateSig 轻量哈希
  const sig = h.api.assistBaseSig(h.api.readBase());
  const sSig = h.api.assistStateSig(h.api.readBase(), h.api.readGoals());
  check('39.12 assistBaseSig / assistStateSig 返回轻量哈希',
    /^\d+:[0-9a-z]+$/.test(sig) && sig.length < 32 && sSig.startsWith(sig + '|g'), sSig);

  // 39.13 Round 2: 玩家.触发词 + 玩家.粘性（0 与 2）导出→导入往返不抛错
  for (const stVal of [0, 2]) {
    const bPl = JSON.parse(JSON.stringify(h.api.readBase()));
    const pl = bPl.cats.find((c) => c.name === '角色').items.find((x) => x.player);
    pl.trigger = ['主角'];
    pl.sticky = stVal;
    const pPl = h.api.portableOfBase(bPl);
    const rPl = h.api.parseImportEx(JSON.stringify(pPl));
    const plBack = rPl.ok && rPl.base.cats.find((c) => c.name === '角色').items.find((x) => x.player);
    check('39.13 玩家触发词/粘性=' + stVal + ' 往返不抛错且数值一致',
      rPl.ok && pPl.玩家 && pPl.玩家.粘性 === stVal && plBack && plBack.sticky === stVal && Array.isArray(plBack.trigger) && plBack.trigger[0] === '主角',
      JSON.stringify({ err: rPl.error, out: pPl.玩家, back: plBack && { trigger: plBack.trigger, sticky: plBack.sticky } }));
  }

  // 39.14 Round 2: weRelDelV2 拦截删除锁定条目关系
  const bLkRel = JSON.parse(JSON.stringify(h.api.readBase()));
  bLkRel.cats.find((c) => c.name === '角色').items.find((x) => x.id === 'r1').lock = true;
  const rDelLk = h.api.weApply([h.api.weParseLine('- = 林知夏｜停用甲｜角色关系')], { allowAdd: true, manual: true, base: bLkRel, dry: true });
  check('39.14 weRelDelV2 拦截删除锁定条目关系',
    rDelLk.skip.length === 1 && /已锁定/.test(rDelLk.skip[0].why),
    JSON.stringify(rDelLk.skip));

  // 39.15 Round 2: portableOfBase 保留指向已停用地理的 位置 边
  const bDisGeo = JSON.parse(JSON.stringify(h.api.readBase()));
  bDisGeo.cats.push({ id: 'c_org', name: '势力组织', items: [{ id: 'o1', title: '青云宗', sub: '宗门帮派', fields: { '介绍': '剑派' } }] });
  bDisGeo.cats.find((c) => c.name === '地理环境').items.push({ id: 'g_off', title: '废墟谷', on: false, fields: { '位置': '北境', '介绍': '废弃山谷' } });
  bDisGeo.cats.find((c) => c.name === '人物关系').items.push({ id: 'rel_place_off', title: '青云宗 ↔ 废墟谷', rel: { kind: 'place', a: 'o1', b: 'g_off', ab: '旧址' } });
  const pDisGeo = h.api.portableOfBase(bDisGeo);
  check('39.15 portableOfBase 保留指向已停用地理的位置边',
    (pDisGeo.关系 || []).some((r) => r.类型 === '位置' && r.势力 === '青云宗' && r.地点 === '废墟谷' && r.称谓 === '旧址'),
    JSON.stringify(pDisGeo.关系));

  // 39.16 Round 2: mgrUserPrompt 支持 baseOverride 且标注用户输入以 AI 正文落地为准
  const bOv = JSON.parse(JSON.stringify(h.api.readBase()));
  bOv.cats.find((c) => c.name === '角色').items.push({ id: 'r_ov', title: '快照专属', sub: '人物', fields: { '性别': '男', '年龄': '40', '性格': '稳重', '种族': '人', '外貌': '长须' } });
  const uPrompt = h.api.mgrUserPrompt('floor', 2, bOv);
  check('39.16 mgrUserPrompt 使用 baseOverride 且标注用户输入以 AI 正文为准',
    uPrompt.includes('快照专属') && uPrompt.includes('【用户输入（普通意图 /【剧情】以 AI 正文为准；【设定】已单独置顶为最高权威）】'),
    uPrompt.slice(0, 200));

  // 39.17 Round 2: weDelV2 删除带 >=5 条关系条目时本体与关系同组防挤出回收站
  const hDel = mkH610('player');
  const bMany = JSON.parse(JSON.stringify(hDel.api.readBase()));
  const roleItems = bMany.cats.find((c) => c.name === '角色').items;
  const relItems = bMany.cats.find((c) => c.name === '人物关系').items;
  for (let i = 1; i <= 6; i++) {
    const rid = 'rn' + i;
    roleItems.push({ id: rid, title: '路人' + i, sub: '人物', fields: { '性别': '男', '年龄': '20', '性格': '平', '种族': '人', '外貌': '普' } });
    relItems.push({ id: 'rm' + i, title: '林知夏 ↔ 路人' + i, rel: { kind: 'role', a: 'r1', b: rid, ab: '友', ba: '友' } });
  }
  hDel.api.writeBase(bMany);
  hDel.api.weApply([hDel.api.weParseLine('- 角色｜林知夏')], { allowAdd: true, manual: true, layerKey: 'del_many' });
  const trash = hDel.api.readTrash();
  const mainRec = trash.find((x) => x && x.item && x.item.id === 'r1');
  const relRecs = trash.filter((x) => x && x.item && x.item.rel && x.group && mainRec && x.group === mainRec.group);
  check('39.17 weDelV2 删除带 >=5 条关系条目时本体仍在回收站且同组',
    !!mainRec && relRecs.length >= 6,
    JSON.stringify({ trashLen: trash.length, hasMain: !!mainRec, sameGroupRels: relRecs.length }));

  // 39.18 Round 2: assist 批量预演跨行依赖（先 = 后 +）与 assistParseDirLine/assistFilterDirOp 复合分类拦截
  const hAs = mkH610('player');
  hAs.meta.sjda_cats = JSON.stringify({ v: 1, cats: { '角色': { off: true } } });
  const dOp = hAs.api.assistParseDirLine('+ 方向｜分类:角色·人物｜内容:加一个角色');
  const dWhy = hAs.api.assistFilterDirOp(dOp, 'create');
  check('39.18 assistParseDirLine/assistFilterDirOp 拦截复合停用分类 角色·人物',
    !!dWhy && /角色/.test(dWhy), dWhy);
  delete hAs.meta.sjda_cats;
  const pBatch = hAs.api.assistParseReply('<world_edit>\n= 新剑｜林知夏｜归属\n+ 器物｜新剑｜介绍:古剑｜触发:新剑\n</world_edit>', 'create', hAs.api.readBase());
  const prevBatch = hAs.api.assistPreviewProposal(pBatch.proposal, null, hAs.api.readBase(), hAs.api.readGoals());
  check('39.19 assistPreviewProposal 批量预演支持先 = 后 + 跨行依赖',
    prevBatch.worldItems.every((x) => x.ok),
    JSON.stringify(prevBatch.worldItems));

  // 39.20 Round 2: assistSend 失败撤回孤儿 user 消息；纯方向提案撤销不覆盖 base
  const hAs2 = mkH610('player');
  hAs2.ctx.ChatCompletionService = { async processRequest() { throw new Error('模拟网络错误'); } };
  const failRes = await hAs2.api.assistSend('失败应该撤回');
  check('39.20 assistSend 失败后撤回孤儿 user 消息',
    !failRes.ok && hAs2.api.assistReadChat().msgs.length === 0,
    JSON.stringify({ failRes, msgs: hAs2.api.assistReadChat().msgs }));
  const hAs3 = mkH610('player');
  hAs3.ctx.getChatCompletionModel = () => 'test-sub-model';
  hAs3.ctx.chatCompletionSettings = { chat_completion_source: 'openai' };
  hAs3.ctx.mainApi = 'openai';
  hAs3.ctx.ChatCompletionService = { async processRequest() { return { content: '<dir_edit>\n+ 方向｜类型:自动｜内容:测试纯方向\n</dir_edit>' }; } };
  const dirSent = await hAs3.api.assistSend('仅加方向');
  check('39.21 纯方向提案发送成功并生成提案',
    !!(dirSent && dirSent.ok && dirSent.proposal && dirSent.proposal.id),
    JSON.stringify(dirSent));
  if (dirSent && dirSent.proposal) {
    hAs3.api.assistApplyProposal(dirSent.proposal.id);
    const snapDir = hAs3.api.assistReadSnap();
    const bMod = JSON.parse(JSON.stringify(hAs3.api.readBase()));
    bMod.cats.find((c) => c.name === '地理环境').items.push({ id: 'g_new', title: '外部新增', fields: { '位置': '东', '介绍': '新地' } });
    hAs3.api.writeBase(bMod);
    hAs3.api.assistUndoLast(dirSent.proposal.id);
    check('39.21b 纯方向提案撤销不覆盖期间对 base 的修改',
      snapDir && snapDir.worldChanged === false && hAs3.api.readBase().cats.find((c) => c.name === '地理环境').items.some((x) => x.title === '外部新增'));
  }

  // 39.22 Round 2: mergeBase 补入玩家空字段递增 addedItems
  const hMg = mkH610('player');
  const bDst = JSON.parse(JSON.stringify(hMg.api.readBase()));
  const bAdd = JSON.parse(JSON.stringify(hMg.api.readBase()));
  bAdd.cats.find((c) => c.name === '角色').items.find((x) => x.player).fields['爱好'] = '下棋';
  const mgRes = hMg.api.mergeBase(bDst, bAdd);
  check('39.22 mergeBase 补入玩家空字段时递增 addedItems',
    mgRes && mgRes.report && mgRes.report.addedItems >= 1
    && mgRes.base.cats.find((c) => c.name === '角色').items.find((x) => x.player).fields['爱好'] === '下棋',
    JSON.stringify(mgRes && mgRes.report));
}

console.log('\n=== 40. v6.16.0：【设定：…】主/副API权威直通与空设定冷启动 ===');
{
  const mkH616 = () => {
    const h = makeHarness();
    h.meta.sjda_base = JSON.stringify({ v: 2, cats: [{ id: 'c_role', name: '角色', items: [] }] });
    h.ctx.chat = [{ is_user: false, mes: '开场。' }, { is_user: true, mes: '普通发言' }, { is_user: false, mes: 'AI回复。' }];
    const patchedSrc = SRC.replace(/\}\)\(\);\s*$/, '\n;globalThis.__t616 = { injectCore, readBase, writeBase, playPerspectiveText, mgrSystemPrompt, mgrFloorDialogueParts, mgrUserPrompt, mgrRunFloor, mgrCfgSave, readOps };\n})();');
    const sandbox = { SillyTavern: { getContext: () => h.ctx }, console: { log() {}, warn() {}, error() {} } };
    sandbox.window = sandbox; sandbox.globalThis = sandbox; sandbox.addEventListener = () => {};
    new Function('globalThis', 'window', 'document', 'navigator', 'SillyTavern', 'console', patchedSrc)(
      sandbox, sandbox, undefined, {}, sandbox.SillyTavern, sandbox.console,
    );
    h.api = sandbox.__t616;
    return h;
  };

  const h = mkH616();
  const emptyNormal = h.api.injectCore({ base: h.api.readBase() }, '');
  check('40.1 空设定且无输入标签时 injectCore 返回空串', emptyNormal === '', emptyNormal);

  h.ctx.chat.push({ is_user: true, mes: '【设定：主角是青锋门少主\n隐瞒身份】' });
  const emptyWithSetting = h.api.injectCore({ base: h.api.readBase() }, '');
  check('40.2 空设定含【设定：…】时冷启动注入标签规则与 recordBlock',
    emptyWithSetting.includes('【设定：…】')
    && emptyWithSetting.includes('不要为了展示而强行在正文里抖出或提前剧透')
    && emptyWithSetting.includes('<world_edit_rule>'),
    emptyWithSetting.slice(0, 240));

  const sysP = h.api.mgrSystemPrompt('floor');
  check('40.3 副API mgrSystemPrompt 明确【本轮作者钦定设定】唯一例外与方案A忠实落库',
    sysP.includes('【本轮作者钦定设定】') && sysP.includes('方案 A：不擅自脑补未提细节'),
    sysP.slice(0, 300));

  const hSub = mkH616();
  hSub.ctx.chat = [
    { is_user: true, mes: '我推开客栈大门。\n【设定：掌柜叫老周【独眼】\n背地里卖情报】\n[设定:二楼有密道]' },
    { is_user: false, mes: '木门吱呀一声开了。' },
  ];
  const dParts = hSub.api.mgrFloorDialogueParts(3, 1);
  check('40.4 mgrFloorDialogueParts 提取多行/多块/嵌套括号 authorSettings',
    dParts.authorSettings.length === 2
    && dParts.authorSettings[0] === '掌柜叫老周【独眼】\n背地里卖情报'
    && dParts.authorSettings[1] === '二楼有密道',
    JSON.stringify(dParts.authorSettings));

  const uWithSetting = hSub.api.mgrUserPrompt('floor', 1);
  check('40.5 mgrUserPrompt 置顶输出【本轮作者钦定设定】权威区',
    uWithSetting.startsWith('【本轮作者钦定设定（来自用户输入【设定：…】· 最高权威 · 必须入库）】')
    && uWithSetting.includes('掌柜叫老周【独眼】')
    && uWithSetting.includes('二楼有密道'),
    uWithSetting.slice(0, 260));

  hSub.ctx.chat = [
    { is_user: true, mes: '我喝了口茶' },
    { is_user: false, mes: '茶很烫。' },
  ];
  const uNoSetting = hSub.api.mgrUserPrompt('floor', 1);
  check('40.6 不含【设定：…】时 mgrUserPrompt 不出现作者钦定设定区',
    !uNoSetting.includes('【本轮作者钦定设定'), uNoSetting.slice(0, 120));

  // autoWriteWorld: false 时不输出权威区且补丁标 worldOff: true
  hSub.api.mgrCfgSave({ mode: 'sub', autoWriteWorld: false, autoWriteStory: true });
  hSub.ctx.chat = [
    { is_user: true, mes: '【设定：禁区石碑是上古封印】' },
    { is_user: false, mes: '风吹过荒原。' },
  ];
  const uWorldOff = hSub.api.mgrUserPrompt('floor', 1);
  check('40.7 autoWriteWorld=false 时 mgrUserPrompt 不注入【本轮作者钦定设定】',
    !uWorldOff.includes('【本轮作者钦定设定'), uWorldOff.slice(0, 120));

  hSub.ctx.getChatCompletionModel = () => 'test-sub';
  hSub.ctx.chatCompletionSettings = { chat_completion_source: 'openai' };
  hSub.ctx.mainApi = 'openai';
  hSub.ctx.ChatCompletionService = { async processRequest() { return { content: '<story_edit></story_edit>' }; } };
  await hSub.api.mgrRunFloor(1, { manual: true });
  const patches = (hSub.api.readOps() && hSub.api.readOps().patches) || {};
  const patchVals = Object.values(patches);
  check('40.8 autoWriteWorld=false 时 mgrRunFloor 写回补丁标 worldOff: true',
    patchVals.length === 1 && patchVals[0].worldOff === true,
    JSON.stringify(patchVals));
}

console.log('\n=== 41. v6.17.0：机构vs地理防误建、报错标分类与一键无损迁移 ===');
{
  const mkH617 = () => {
    const h = makeHarness();
    h.meta.sjda_base = JSON.stringify({
      v: 2,
      cats: [
        { id: 'c_role', name: '角色', items: [
          { id: 'r_clark', title: '克拉克老师', sub: '人物', fields: { '性别': '男', '年龄': '35', '性格': '随和', '种族': '人类', '外貌': '小胡子' } },
        ] },
        { id: 'c_geo', name: '地理环境', items: [
          { id: 'g_town', title: '霍金斯镇', fields: { '介绍': '小镇' } },
          { id: 'g_school', title: '霍金斯中学', parent: 'g_town', fields: { '介绍': '镇上的公立中学', '位置': '镇东' }, trigger: ['霍金斯中学', '中学'], sticky: 2 },
          { id: 'g_lab', title: '科学教室', parent: 'g_school', fields: { '介绍': '二楼教室' } },
          { id: 'g_solo_org', title: '圣玛丽医院', fields: { '介绍': '综合医院', '位置': '城西大道' } },
          { id: 'g_lock_org', title: '锁定学院', lock: true, fields: { '介绍': '锁定' } },
          { id: 'g_dup_org', title: '同名公司', fields: { '介绍': '地理误建' } },
        ] },
        { id: 'c_org', name: '势力组织', items: [
          { id: 'o_dup', title: '同名公司', sub: '公司', fields: { '介绍': '已有组织' } },
        ] },
        { id: 'c_hist', name: '历史', items: [
          { id: 'h_fire', title: '十年前火灾', fields: { '历史内容': '火灾' } },
        ] },
        { id: 'c_rel', name: '人物关系', items: [
          { id: 'rel_addr', title: '克拉克老师 ↔ 霍金斯中学', rel: { kind: 'addr', a: 'r_clark', b: 'g_school' } },
          { id: 'rel_about', title: '十年前火灾 ↔ 霍金斯中学', rel: { kind: 'about', a: 'h_fire', b: 'g_school' } },
        ] },
      ],
    });
    const patchedSrc = SRC.replace(/\}\)\(\);\s*$/, '\n;globalThis.__t617 = { readBase, writeBase, readFb, writeFb, readTrash, mgrSchemaText, mgrSystemPrompt, recordBlock, weRelKindFor, relUpsert, guessOrgSubByTitle, migrateGeoToOrg, fbGeoToOrgTarget, fbGeoToOrgAndRetry, findItemById };\n})();');
    const sandbox = { SillyTavern: { getContext: () => h.ctx }, console: { log() {}, warn() {}, error() {} } };
    sandbox.window = sandbox; sandbox.globalThis = sandbox; sandbox.addEventListener = () => {};
    new Function('globalThis', 'window', 'document', 'navigator', 'SillyTavern', 'console', patchedSrc)(
      sandbox, sandbox, undefined, {}, sandbox.SillyTavern, sandbox.console,
    );
    h.api = sandbox.__t617;
    return h;
  };

  const h = mkH617();
  // 41.1 提示词防误建全通道覆盖
  check('41.1 mgrSchemaText / mgrSystemPrompt / recordBlock 含机构归类防误建提示',
    h.api.mgrSchemaText().includes('归类边界（防误建）')
    && h.api.mgrSystemPrompt('floor').includes('写入前自查：「隶属」的乙方必须是「势力组织」')
    && h.api.recordBlock(true).includes('机构归类：学校/医院/警局/公司'),
    h.api.mgrSchemaText().slice(-120));

  // 41.2 weRelKindFor 与 relUpsert 报错附带双方分类与特化提示
  const b0 = h.api.readBase();
  const lClark = h.api.findItemById(b0, 'r_clark');
  const lSchool = h.api.findItemById(b0, 'g_school');
  const lTown = h.api.findItemById(b0, 'g_town');
  const rkAffil = h.api.weRelKindFor(lClark, lSchool, '隶属');
  check('41.2a weRelKindFor 隶属撞地理环境附带双方分类与迁移指引',
    rkAffil.why.includes('（角色·人物）') && rkAffil.why.includes('（地理环境）')
    && rkAffil.why.includes('不允许「隶属」关系') && rkAffil.why.includes('移至势力组织并重试'),
    rkAffil.why);
  const rkPlace = h.api.weRelKindFor(lSchool, lTown, '位置');
  check('41.2b weRelKindFor 位置撞双地理环境提示改用上级',
    rkPlace.why.includes('两个条目都在「地理环境」') && rkPlace.why.includes('上级:父条目'),
    rkPlace.why);
  const ruAffil = h.api.relUpsert(b0, 'affil', 'r_clark', 'g_school', '科学老师', '', { dry: true, noFx: true });
  check('41.2c relUpsert 报错附带双方分类与机构提示',
    !ruAffil.ok && ruAffil.why.includes('（角色·人物）') && ruAffil.why.includes('（地理环境）') && ruAffil.why.includes('不允许「隶属」关系'),
    ruAffil.why);

  // 41.3 guessOrgSubByTitle
  check('41.3 guessOrgSubByTitle 精准识别学校/医院/警局/公司/默认其他',
    h.api.guessOrgSubByTitle('霍金斯中学') === '学校'
    && h.api.guessOrgSubByTitle('圣玛丽医院') === '医院'
    && h.api.guessOrgSubByTitle('市警局') === '政府机构'
    && h.api.guessOrgSubByTitle('星辉公司') === '公司'
    && h.api.guessOrgSubByTitle('无名据点') === '其他');

  // 41.4 migrateGeoToOrg 守卫（锁定 / 同名拒绝）
  const bGuard = JSON.parse(JSON.stringify(h.api.readBase()));
  check('41.4 migrateGeoToOrg 拒绝锁定与同名条目',
    !h.api.migrateGeoToOrg(bGuard, 'g_lock_org').ok
    && !h.api.migrateGeoToOrg(bGuard, 'g_dup_org').ok
    && h.api.migrateGeoToOrg(bGuard, 'g_dup_org').why.includes('同名条目'));

  // 41.5 migrateGeoToOrg 无上级条目保留位置信息到介绍
  const mSolo = h.api.migrateGeoToOrg(bGuard, 'g_solo_org');
  const soloMoved = h.api.findItemById(bGuard, 'g_solo_org');
  check('41.5 无上级条目迁移后将原位置文本保留进介绍',
    mSolo.ok && mSolo.sub === '医院' && soloMoved.cat === '势力组织'
    && soloMoved.item.fields['介绍'].includes('城西大道'),
    JSON.stringify({ mSolo, item: soloMoved && soloMoved.item }));

  // 41.6 真实复现闭环：克拉克老师 + 霍金斯中学 反馈卡一键迁移并重试
  const fb0 = h.api.readFb();
  fb0.items.push({
    id: 'fb_hawkins',
    kind: '挡',
    title: '未生效的记录',
    floor: 29,
    state: 'open',
    raw: '= 克拉克老师｜霍金斯中学｜隶属｜甲称:科学老师',
    problem: rkAffil.why,
  });
  h.api.writeFb(fb0);
  const tgt = h.api.fbGeoToOrgTarget(fb0.items[0], h.api.readBase());
  check('41.6a fbGeoToOrgTarget 命中霍金斯中学并猜中类型学校',
    !!tgt && tgt.itemId === 'g_school' && tgt.sub === '学校', JSON.stringify(tgt));
  const ret = h.api.fbGeoToOrgAndRetry('fb_hawkins');
  const bAfter = h.api.readBase();
  const movedSchool = h.api.findItemById(bAfter, 'g_school');
  const liftedLab = h.api.findItemById(bAfter, 'g_lab');
  const relItemsAfter = (bAfter.cats.find((c) => c.name === '人物关系') || {}).items || [];
  const hasPlaceEdge = relItemsAfter.some((e) => e && e.rel && e.rel.kind === 'place' && e.rel.a === 'g_school' && e.rel.b === 'g_town');
  const hasAffilEdge = relItemsAfter.some((e) => e && e.rel && e.rel.kind === 'affil' && e.rel.a === 'r_clark' && e.rel.b === 'g_school' && e.rel.ab === '科学老师');
  const hasAboutEdge = relItemsAfter.some((e) => e && e.rel && e.rel.kind === 'about' && e.rel.b === 'g_school');
  const hasOldAddrEdge = relItemsAfter.some((e) => e && e.rel && e.rel.kind === 'addr' && e.rel.b === 'g_school');
  const fbAfter = h.api.readFb().items.find((x) => x.id === 'fb_hawkins');
  const trashAfter = h.api.readTrash();
  check('41.6b fbGeoToOrgAndRetry 一键无损迁移 + 子节点上提 + 原上级升格位置 + 补建隶属 + 旧边入回收站 + 快照可撤销',
    ret.ok
    && movedSchool && movedSchool.cat === '势力组织' && movedSchool.item.sub === '学校'
    && movedSchool.item.sticky === 2 && !movedSchool.item.parent
    && liftedLab && liftedLab.item.parent === 'g_town'
    && hasPlaceEdge && hasAffilEdge && hasAboutEdge && !hasOldAddrEdge
    && fbAfter && fbAfter.state === 'done'
    && trashAfter.some((t) => t && t.kind === 'all')
    && trashAfter.some((t) => t && t.item && t.item.id === 'rel_addr'),
    JSON.stringify({ retOk: ret.ok, hasPlaceEdge, hasAffilEdge, hasAboutEdge, hasOldAddrEdge, fbState: fbAfter && fbAfter.state, trashN: trashAfter.length }));

  // 41.7 Round 2: base.cats 缺少「势力组织」分类时 migrateGeoToOrg 自动补建（newId 而非 uid）
  const bNoOrg = {
    v: 2,
    cats: [
      { id: 'c_geo', name: '地理环境', items: [{ id: 'g_only_school', title: '霍金斯中学', fields: { '介绍': '公立中学' } }] },
    ],
  };
  const mNoOrg = h.api.migrateGeoToOrg(bNoOrg, 'g_only_school', { dry: true });
  const createdOrgCat = bNoOrg.cats.find((c) => c && c.name === '势力组织');
  check('41.7 缺少「势力组织」分类时 migrateGeoToOrg 自动补建并迁移成功',
    mNoOrg.ok && !!createdOrgCat && typeof createdOrgCat.id === 'string' && createdOrgCat.id.length > 0
    && createdOrgCat.items.some((x) => x.id === 'g_only_school' && x.sub === '学校'),
    JSON.stringify({ mNoOrg, createdOrgCatId: createdOrgCat && createdOrgCat.id }));

  // 41.8 Round 2: 玩家改名后的 <user> 宏名 + 地理路径写法命中 fbGeoToOrgTarget
  const hPath = mkH617();
  const bPath = JSON.parse(JSON.stringify(hPath.api.readBase()));
  bPath.cats.find((c) => c.name === '角色').items.push({
    id: 'p_mike', title: '迈克', sub: '人物', player: true,
    fields: { '性别': '男', '年龄': '12', '性格': '热心', '种族': '人类', '外貌': '卷发' },
  });
  hPath.api.writeBase(bPath);
  const tgtPath = hPath.api.fbGeoToOrgTarget({
    id: 'fb_user_path',
    kind: '挡',
    title: '未生效的记录',
    state: 'open',
    raw: '= <user>｜霍金斯镇 > 霍金斯中学｜隶属｜甲称:学生',
  }, hPath.api.readBase());
  check('41.8 fbGeoToOrgTarget 支持 <user> 宏名与地理路径解析',
    !!tgtPath && tgtPath.itemId === 'g_school' && tgtPath.sub === '学校',
    JSON.stringify(tgtPath));
}

console.log('\n=== 42. v6.18.0：长局性能与稳定性治理（2A / 2B / 2C） ===');
{
  const mkH618 = (opts = {}) => {
    const h = makeHarness();
    const gs = new Map();
    if (opts.sub) gs.set('sjda_mgrcfg', JSON.stringify({ mode: 'sub', rounds: 6 }));
    h.ctx.extensionSettings = h.ctx.extensionSettings || {};
    const store = {
      get: (k) => (gs.has(k) ? gs.get(k) : null),
      set: (k, v) => { gs.set(k, v); },
    };
    h.ctx.accountStorage = { getItem: (k) => store.get(k), setItem: (k, v) => store.set(k, v) };
    const baseInit = opts.base || {
      v: 2,
      cats: [
        { id: 'c_role', name: '角色', items: [
          { id: 'r_alice', title: '爱丽丝', sub: '人物', fields: { '性别': '女', '年龄': '20', '性格': '冷静', '种族': '人类', '外貌': '长发' } },
        ] },
        { id: 'c_geo', name: '地理环境', items: [] },
        { id: 'c_org', name: '势力组织', items: [] },
        { id: 'c_item', name: '器物', items: [] },
        { id: 'c_hist', name: '历史', items: [] },
        { id: 'c_rel', name: '人物关系', items: [] },
      ],
    };
    h.meta.sjda_base = JSON.stringify(baseInit);
    const patchedSrc = SRC.replace(
      /\}\)\(\);\s*$/,
      '\n;globalThis.__t618 = { readBase, writeBase, readOps, writeOps, weKey, weRebuild, weStable, weCompactOps, readBaseStableSig, mgrRunFloor, mgrRunDirections, mgrAfterMessage, mgrEnqueueFloor, mgrClearQueue, mgrDrainQueue, mgrSetMode, orgCallModel, orgRun, syncFabErrBadge, activeBase, getQueueState: () => ({ busy: mgrBusy, len: mgrQueue.length, keys: mgrQueue.map((x) => x.key) }), setBusy: (v) => { mgrBusy = !!v; }, setOrgBusy: (v) => { orgBusy = !!v; } };\n})();',
    );
    const sandbox = {
      SillyTavern: { getContext: () => h.ctx },
      console: { log() {}, warn() {}, error() {} },
      localStorage: {
        getItem: (k) => store.get(k),
        setItem: (k, v) => store.set(k, v),
        removeItem: (k) => gs.delete(k),
      },
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      AbortController,
      Promise,
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    sandbox.addEventListener = () => {};
    sandbox.removeEventListener = () => {};
    sandbox.__sjdaSyncFabBadge = opts.onBadge || null;
    new Function('globalThis', 'window', 'document', 'navigator', 'localStorage', 'SillyTavern', 'console', 'setTimeout', 'clearTimeout', patchedSrc)(
      sandbox, sandbox, undefined, {}, sandbox.localStorage, sandbox.SillyTavern, sandbox.console, setTimeout, clearTimeout,
    );
    h.api = sandbox.__t618;
    h.sandbox = sandbox;
    return h;
  };

  // 42.1 ~ 42.2: weCompactOps 45 层自动折叠早期补丁 + 压缩前后状态严格一致 + 保留层删楼回退
  {
    const h = mkH618();
    const base0 = JSON.parse(JSON.stringify(h.api.readBase()));
    h.ctx.chat = [];
    const ops = { v: 1, basis: { base: base0, at: 1, n: 0 }, patches: {}, dirPatches: {}, org: [], orgLog: [] };
    for (let i = 1; i <= 45; i++) {
      const m = { is_user: false, mes: 'ai floor ' + i + ' unique_' + i };
      h.ctx.chat.push(m);
      const k = h.api.weKey(m);
      ops.patches[k] = { fp: 'fp_' + i, lines: ['~ 角色·人物｜爱丽丝｜年龄:' + (20 + i)], idxs: [0], at: i };
    }
    const deadKey = 'dead_floor_key_xyz';
    ops.patches[deadKey] = { fp: 'dead', lines: ['~ 爱丽丝｜性别:女｜年龄:99'], idxs: [0], at: 0 };
    const beforeSig = h.api.weStable(h.api.weRebuild(h.ctx.chat.length, ops).base);
    const res = h.api.weCompactOps(ops, h.ctx.chat);
    const afterSig = h.api.weStable(h.api.weRebuild(h.ctx.chat.length, ops).base);
    check('42.1 weCompactOps 超过 40 层自动折叠早期 25 层入 basis 且保留 20 层、死键清空、状态 100% 一致',
      res.compacted === true && res.folded === 25 && res.kept === 20
      && Object.keys(ops.patches).length === 20 && !ops.patches[deadKey]
      && beforeSig === afterSig,
      JSON.stringify({ res, patchCount: Object.keys(ops.patches).length, eq: beforeSig === afterSig }));

    // 删除最后一层（第 45 层），应精确回退到第 44 层（年龄 64）
    h.ctx.chat.pop();
    const rolled = h.api.weRebuild(h.ctx.chat.length, ops);
    const alice44 = rolled.base.cats.find((c) => c.name === '角色').items.find((x) => x.id === 'r_alice');
    check('42.2 压缩后删除最近 20 层中的末层可精确回退',
      alice44 && alice44.fields['年龄'] === '64',
      JSON.stringify(alice44 && alice44.fields));
  }

  // 42.3: 活跃 o.org 时安全跳过压缩
  {
    const h = mkH618();
    const base0 = JSON.parse(JSON.stringify(h.api.readBase()));
    h.ctx.chat = [];
    const ops = { v: 1, basis: { base: base0, at: 1, n: 0 }, patches: {}, dirPatches: {}, org: [{ id: 'org_1', changes: [] }], orgLog: [] };
    for (let i = 1; i <= 45; i++) {
      const m = { is_user: false, mes: 'org floor ' + i };
      h.ctx.chat.push(m);
      ops.patches[h.api.weKey(m)] = { fp: 'fp_' + i, lines: ['~ 爱丽丝｜年龄:' + (20 + i)], idxs: [0], at: i };
    }
    const res = h.api.weCompactOps(ops, h.ctx.chat);
    check('42.3 存在活跃 o.org 整理批次时 weCompactOps 安全跳过压缩',
      res.compacted === false && Object.keys(ops.patches).length === 45,
      JSON.stringify({ res, len: Object.keys(ops.patches).length }));
  }

  // 42.4: readBaseStableSig 命中缓存与外部改写失效
  {
    const h = mkH618();
    const sig1 = h.api.readBaseStableSig();
    const sig2 = h.api.readBaseStableSig();
    const b2 = JSON.parse(h.meta.sjda_base);
    b2.cats.find((c) => c.name === '角色').items[0].fields['年龄'] = '29';
    h.meta.sjda_base = JSON.stringify(b2);
    const sig3 = h.api.readBaseStableSig();
    check('42.4 readBaseStableSig 缓存一致且外部改写 meta[KEY] 自动失效',
      !!sig1 && sig1 === sig2 && sig3 !== sig1,
      JSON.stringify({ eq12: sig1 === sig2, diff13: sig3 !== sig1 }));
  }

  // 42.5: 副 API FIFO 队列去重、串行出队、删楼自动跳过与 CHAT_CHANGED 清空
  {
    const h = mkH618({ sub: true });
    h.ctx.chat = [
      { is_user: true, mes: 'hi' },
      { is_user: false, mes: 'floor 1' },
      { is_user: false, mes: 'floor 2' },
      { is_user: false, mes: 'floor 3' },
    ];
    const runOrder = [];
    h.ctx.ChatCompletionService = {
      async processRequest(payload) {
        const usr = (payload.messages || []).map((x) => x.content).join('\n');
        const m = usr.match(/floor (\d+)/);
        runOrder.push(m ? Number(m[1]) : -1);
        return { choices: [{ message: { content: '<world_edit></world_edit><story_edit></story_edit>' } }] };
      },
    };
    h.ctx.chatCompletionSettings = {};
    h.ctx.getChatCompletionModel = () => 'test-model';
    h.api.setBusy(true);
    await h.api.mgrRunFloor(1, { manual: false });
    await h.api.mgrRunFloor(1, { manual: false }); // 重复入队应去重
    await h.api.mgrRunFloor(2, { manual: false });
    await h.api.mgrRunFloor(3, { manual: false });
    const qState = h.api.getQueueState();
    check('42.5a mgrBusy 期间连续到达 3 层非用户消息按 FIFO 去重入队',
      qState.len === 3,
      JSON.stringify(qState));

    // 记录第 1/2/3 层指纹，删除第 2 层后 drain 应跳过第 2 层，按序只跑第 1 和第 3 层
    const key1 = h.api.weKey(h.ctx.chat[1]);
    const key2 = h.api.weKey(h.ctx.chat[2]);
    const key3 = h.api.weKey(h.ctx.chat[3]);
    h.ctx.chat.splice(2, 1);
    h.api.setBusy(false);
    const origST = globalThis.setTimeout;
    const drainWork = new Promise((resolve) => {
      h.api.mgrDrainQueue();
      origST(() => resolve(), 650);
    });
    await drainWork;
    const patchedKeys = Object.keys((h.api.readOps() || {}).patches || {});
    check('42.5b 删楼后队列按 weKey 定位自动跳过已删楼层并串行完成剩余楼层',
      runOrder.length === 2 && patchedKeys.includes(key1) && !patchedKeys.includes(key2) && patchedKeys.includes(key3) && h.api.getQueueState().len === 0,
      JSON.stringify({ runLen: runOrder.length, has1: patchedKeys.includes(key1), has2: patchedKeys.includes(key2), has3: patchedKeys.includes(key3), left: h.api.getQueueState().len }));

    // clearQueue 验证（模拟 CHAT_CHANGED / 切模式）
    h.api.setBusy(true);
    h.api.mgrEnqueueFloor(1);
    h.api.mgrClearQueue();
    check('42.5c mgrClearQueue 立即清空队列',
      h.api.getQueueState().len === 0,
      JSON.stringify(h.api.getQueueState()));

    // 42.5d: mgrBusy 期间连续调用两次 mgrAfterMessage({ idx }) → 两层立即入队不丢失
    h.ctx.chat = [
      { is_user: true, mes: 'start' },
      { is_user: false, mes: 'busy_msg_1' },
      { is_user: false, mes: 'busy_msg_2' },
    ];
    h.api.setBusy(true);
    h.api.mgrAfterMessage({ idx: 1, delayMs: 500 });
    h.api.mgrAfterMessage({ idx: 2, delayMs: 500 });
    const qBusy = h.api.getQueueState();
    check('42.5d mgrBusy 期间连续 mgrAfterMessage 立即入队不丢层',
      qBusy.len === 2 && qBusy.keys.includes(h.api.weKey(h.ctx.chat[1])) && qBusy.keys.includes(h.api.weKey(h.ctx.chat[2])),
      JSON.stringify(qBusy));
    h.api.mgrClearQueue();

    // 42.5e: 防抖窗口内连续到达两层 AI 回复（不等 500ms）→ 保持楼层 1 先跑、楼层 2 入队（严格 FIFO）
    h.api.setBusy(false);
    h.api.mgrAfterMessage({ idx: 1, delayMs: 500 });
    h.api.mgrAfterMessage({ idx: 2, delayMs: 500 });
    const qDeb = h.api.getQueueState();
    check('42.5e 防抖窗口内新楼层到达时新楼层入队且保留原更早楼层定时器（严格 FIFO）',
      qDeb.len === 1 && qDeb.keys.includes(h.api.weKey(h.ctx.chat[2])),
      JSON.stringify(qDeb));
    h.api.mgrClearQueue();

    // 42.5f: orgRun 结束释放 orgBusy 后自动出队
    const orgDrainH = mkH618({ sub: false });
    orgDrainH.ctx.chat = [{ is_user: true, mes: 'u' }, { is_user: false, mes: 'after_org_1' }];
    orgDrainH.ctx.accountStorage.setItem('sjda_mgrcfg', JSON.stringify({ mode: 'sub', rounds: 6 }));
    orgDrainH.api.setOrgBusy(true);
    orgDrainH.api.mgrAfterMessage({ idx: 1, delayMs: 500 });
    const beforeOrgEnd = orgDrainH.api.getQueueState().len;
    orgDrainH.ctx.ChatCompletionService = {
      async processRequest() { return { choices: [{ message: { content: '<world_edit></world_edit><story_edit></story_edit>' } }] }; },
    };
    orgDrainH.ctx.chatCompletionSettings = {};
    orgDrainH.ctx.getChatCompletionModel = () => 'test-model';
    // 切换主模式触发 orgRun 的 finally 路径不可行，这里直接验 orgBusy=true 入队 + orgRun() 在 sub_mode 返回时 finally 也触发出队
    await orgDrainH.api.orgRun('auto');
    const orgKey = orgDrainH.api.weKey(orgDrainH.ctx.chat[1]);
    orgDrainH.api.setOrgBusy(false);
    orgDrainH.api.mgrDrainQueue();
    await new Promise((r) => setTimeout(r, 260));
    const afterOrgDrain = orgDrainH.api.getQueueState().len;
    orgDrainH.api.mgrClearQueue();
    check('42.5f orgBusy 期间入队且释放后可正常出队',
      beforeOrgEnd === 1 && afterOrgDrain === 0 && !!orgDrainH.api.readOps().patches[orgKey],
      JSON.stringify({ beforeOrgEnd, afterOrgDrain }));
  }

  // 42.6: orgCallModel 指数退避重试 2 次（429/503）+ 4xx/AbortError 零重试
  {
    const h = mkH618({ sub: true });
    h.ctx.chatCompletionSettings = {};
    h.ctx.getChatCompletionModel = () => 'test-model';

    let tries429 = 0;
    h.ctx.ChatCompletionService = {
      async processRequest() {
        tries429++;
        if (tries429 === 1) { const e = new Error('Too Many Requests'); e.status = 429; throw e; }
        if (tries429 === 2) { const e = new Error('Service Unavailable'); e.status = 503; throw e; }
        return { choices: [{ message: { content: 'OK_AFTER_RETRY' } }] };
      },
    };
    const rOk = await h.api.orgCallModel('sys', 'usr', { model: 'test-model', retryDelays: [0, 0] });
    check('42.6a orgCallModel 对 429/503 退避重试 2 次后成功',
      tries429 === 3 && rOk === 'OK_AFTER_RETRY',
      JSON.stringify({ tries429, rOk }));

    let tries400 = 0;
    h.ctx.ChatCompletionService = {
      async processRequest() {
        tries400++;
        const e = new Error('Bad Request 400'); e.status = 400; throw e;
      },
    };
    let threw400 = false;
    try { await h.api.orgCallModel('sys', 'usr', { model: 'test-model', retryDelays: [0, 0] }); } catch (e) { threw400 = true; }
    check('42.6b orgCallModel 对 400 立即失败不重试',
      threw400 && tries400 === 1,
      JSON.stringify({ threw400, tries400 }));

    let triesAb = 0;
    const ac = new AbortController();
    ac.abort();
    h.ctx.ChatCompletionService = {
      async processRequest() { triesAb++; return { choices: [{ message: { content: 'NO' } }] }; },
    };
    let abName = '';
    try { await h.api.orgCallModel('sys', 'usr', { model: 'test-model', signal: ac.signal, retryDelays: [0, 0] }); } catch (e) { abName = e && e.name; }
    check('42.6c orgCallModel 对已取消 AbortSignal 立即中止不重试',
      abName === 'AbortError' && triesAb === 0,
      JSON.stringify({ abName, triesAb }));
  }

  // 42.7: mgrRunDirections 异常分支不再抛 metaRef0 ReferenceError
  {
    const h = mkH618({ sub: true });
    h.meta.sjda_goals = JSON.stringify({ v: 1, list: [{ id: 'g1', text: '新增一个港口', state: 'open', done: false }] });
    h.ctx.chat = [{ is_user: false, mes: 'scene' }];
    h.ctx.chatCompletionSettings = {};
    h.ctx.getChatCompletionModel = () => 'test-model';
    h.ctx.ChatCompletionService = {
      async processRequest() { const e = new Error('Bad Request 400'); e.status = 400; throw e; },
    };
    let dirRes = null;
    try { dirRes = await h.api.mgrRunDirections(); } catch (e) { dirRes = { threw: String(e) }; }
    check('42.7 mgrRunDirections 异常分支不再抛 metaRef0 ReferenceError',
      dirRes && !dirRes.threw && dirRes.ok === false && !/metaRef0/.test(String(dirRes.why || '')),
      JSON.stringify(dirRes));
  }

  // 42.8: syncFabErrBadge 失败亮红点、成功清红点、切主模式清红点
  {
    const badgeLog = [];
    const h = mkH618({ sub: true, onBadge: (hasErr, tip) => badgeLog.push({ hasErr, tip }) });
    const o = h.api.readOps();
    o.mgrLast = { floor: 2, at: 1, err: '网关超时 504' };
    h.api.writeOps(o);
    const b1 = h.api.syncFabErrBadge();
    o.mgrLast = { floor: 3, at: 2, err: '' };
    h.api.writeOps(o);
    const b2 = h.api.syncFabErrBadge();
    o.mgrLast = { floor: 4, at: 3, err: '再次失败' };
    h.api.writeOps(o);
    h.api.setBusy(false);
    h.api.mgrSetMode('main');
    const lastBadge = badgeLog[badgeLog.length - 1];
    check('42.8 syncFabErrBadge 在失败亮红点、成功清红点、切主模式清红点',
      b1 === true && b2 === false && lastBadge && lastBadge.hasErr === false,
      JSON.stringify({ b1, b2, badgeLog }));
  }

  // 42.9: activeBase 大库（60+ 条目）输出准确性（强注 + 跟随 + 地理祖先 + 历史 1-hop）
  {
    const geoItems = [{ id: 'g_root', title: '大陆', fields: { '介绍': 'root' }, trigger: ['大陆'], sticky: 1 }];
    for (let i = 1; i <= 55; i++) {
      geoItems.push({ id: 'g_' + i, title: '城镇' + i, parent: 'g_root', fields: { '介绍': 'town ' + i }, trigger: ['城镇' + i], sticky: 1 });
    }
    const baseLarge = {
      v: 2,
      cats: [
        { id: 'c_role', name: '角色', items: [
          { id: 'r_hero', title: '林远', sub: '人物', fields: { '性别': '男', '年龄': '22', '性格': '果断', '种族': '人类', '外貌': '黑发' }, trigger: ['林远'], sticky: 2 },
          { id: 'r_force', title: '强制角色', sub: '人物', fields: { '性别': '女', '年龄': '19', '性格': '敏锐', '种族': '人类', '外貌': '短发' }, trigger: ['强制角色'], sticky: 1 },
        ] },
        { id: 'c_geo', name: '地理环境', items: geoItems },
        { id: 'c_item', name: '器物', items: [
          { id: 'it_sword', title: '青霜剑', fields: { '作用': '佩剑' }, trigger: ['青霜剑'], sticky: 1 },
        ] },
        { id: 'c_hist', name: '历史', items: [
          { id: 'h_war', title: '北境之战', fields: { '历史内容': '旧战' }, trigger: ['北境之战'], sticky: 1 },
        ] },
        { id: 'c_rel', name: '人物关系', items: [
          { id: 'rel_own', title: '林远 ↔ 青霜剑', rel: { kind: 'own', a: 'r_hero', b: 'it_sword' } },
          { id: 'rel_about', title: '北境之战 ↔ 城镇50', rel: { kind: 'about', a: 'h_war', b: 'g_50' } },
        ] },
      ],
    };
    const h = mkH618({ base: baseLarge });
    h.meta.sjda_force = JSON.stringify({ ids: ['r_force'], at: 0 });
    h.ctx.chat = [{ is_user: true, mes: '林远提起了北境之战' }];
    const ab = h.api.activeBase();
    const ids = new Set();
    for (const c of ab.cats) for (const it of c.items) ids.add(it.id);
    check('42.9 activeBase 大库 O(N) 索引输出准确（触发+强注+隐式跟随+历史1-hop+地理祖先）',
      ids.has('r_hero') && ids.has('r_force') && ids.has('it_sword') && ids.has('h_war') && ids.has('g_50') && ids.has('g_root'),
      JSON.stringify(Array.from(ids)));
  }

  // 42.10: index.js & style.css 源码守卫 + 纯 Node 运行时验证 syncFloatingBallBadge
  {
    const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
    const idxSrc = fs.readFileSync(path.join(rootDir, 'index.js'), 'utf8');
    const cssSrc = fs.readFileSync(path.join(rootDir, 'style.css'), 'utf8');
    const subSrc = fs.readFileSync(path.join(rootDir, 'script', 'src', '10-subapi-org.js'), 'utf8');
    const bootSrc = fs.readFileSync(path.join(rootDir, 'script', 'src', '13-templates-boot.js'), 'utf8');
    const actPos = idxSrc.indexOf('export function activate()');
    const regPos = idxSrc.indexOf('globalThis.__sjdaSyncFabBadge = syncFloatingBallBadge;', actPos);
    const syncPos = idxSrc.indexOf('syncModules();', actPos);
    check('42.10a index.js 含流式快筛/80ms 节流/增量观察器/纯删跳过/提前挂载红点，style.css 含 .has-err::after',
      /STREAM_HIDE_THROTTLE_MS\s*=\s*80/.test(idxSrc)
      && /WE_OPEN_RE\.test\(probeText\)/.test(idxSrc)
      && /dirtyObsIds/.test(idxSrc)
      && /rec\.removedNodes\s*&&\s*rec\.removedNodes\.length/.test(idxSrc)
      && /if\s*\(!isStreamingNow\s*&&\s*!obsNeedFull\s*&&\s*!dirtyObsIds\.size\)\s*return;/.test(idxSrc)
      && !/if\s*\(needFull\s*\|\|\s*!ids\.length\)/.test(idxSrc)
      && regPos > 0 && syncPos > 0 && regPos < syncPos
      && /globalThis\.__sjdaSyncFabBadge\s*=\s*null/.test(idxSrc)
      && /let fabBadgeState\s*=/.test(idxSrc)
      && /orgBusy\s*=\s*false;\s*try\s*\{\s*mgrDrainQueue\(\)/.test(subSrc)
      && /syncFabErrBadge\(\)/.test(bootSrc.slice(bootSrc.indexOf('function bootAfterChatReady')))
      && /#sjda-fab\.has-err::after/.test(cssSrc),
      JSON.stringify({ regPos, syncPos }));

    const prevNoAuto = globalThis.__SJDA_EXT_NO_AUTOBOOT;
    const prevDoc = globalThis.document;
    try {
      globalThis.__SJDA_EXT_NO_AUTOBOOT = true;
      const cls = new Set();
      let titleVal = '';
      const fakeBtn = {
        classList: { toggle: (name, on) => (on ? cls.add(name) : cls.delete(name)), contains: (name) => cls.has(name) },
        setAttribute: (k, v) => { if (k === 'title') titleVal = String(v); },
        getAttribute: (k) => (k === 'title' ? titleVal : null),
      };
      let mounted = false;
      globalThis.document = { getElementById: (id) => (id === 'sjda-fab' && mounted ? fakeBtn : null) };
      const idxMod = await import('../index.js');
      const rMissing = idxMod.syncFloatingBallBadge(true, '网关 504');
      mounted = true;
      const rOn = idxMod.syncFloatingBallBadge(true, '网关 504');
      const hasErrOn = cls.has('has-err') && /504/.test(titleVal);
      const rOff = idxMod.syncFloatingBallBadge(false, '');
      const hasErrOff = !cls.has('has-err') && !/最近执行失败/.test(titleVal);
      check('42.10b 纯 Node 运行时验证 index.js syncFloatingBallBadge（未挂载安全返回、亮/灭红点与 title）',
        rMissing === false && rOn === true && hasErrOn && rOff === false && hasErrOff,
        JSON.stringify({ rMissing, rOn, hasErrOn, rOff, hasErrOff, titleVal }));
    } finally {
      globalThis.__SJDA_EXT_NO_AUTOBOOT = prevNoAuto;
      globalThis.document = prevDoc;
    }
  }
}

console.log('\n=== 43. v6.19.0：Token 预算分级压缩、动态规则瘦身与高频体验打磨 ===');
{
  const mkH619 = (baseInit, opts = {}) => {
    const h = makeHarness();
    h.meta.sjda_base = JSON.stringify(baseInit);
    const patchedSrc = SRC.replace(
      /\}\)\(\);\s*$/,
      '\n;globalThis.__t619 = { readBase, writeBase, readOps, writeOps, coreText, injectBody, recordBlock, searchResultsHtml, quickFilterCounts, diagSanitizedReport, diagPush, lastInjectLod: () => lastInjectLod, setGoal: (txt) => writeGoals({ list: txt ? [{ id: "g1", text: txt, state: "open", done: false }] : [] }), setCatOff: (cat, off) => { const cc = readCatsCfg(); cc.cats = cc.cats || {}; if (off) cc.cats[cat] = { off: true }; else delete cc.cats[cat]; writeCatsCfg(cc); }, readSnaps: () => readSnaps().list };\n})();',
    );
    const sandbox = {
      SillyTavern: { getContext: () => h.ctx },
      console: { log() {}, warn() {}, error() {} },
      setTimeout,
      clearTimeout,
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    sandbox.addEventListener = () => {};
    sandbox.removeEventListener = () => {};
    new Function('globalThis', 'window', 'document', 'navigator', 'SillyTavern', 'console', 'setTimeout', 'clearTimeout', patchedSrc)(
      sandbox, sandbox, undefined, {}, sandbox.SillyTavern, sandbox.console, setTimeout, clearTimeout,
    );
    h.api = sandbox.__t619;
    return h;
  };

  // 43.1 ~ 43.3: 1A 静默 LOD（低于软预算不变 / 超限 L1+L2 分级降级 / 保真集合 + 关系行 + 秘密边界完整保留 / 无 opts 时全量不受影响）
  {
    const longText = '这是一段用于测试二级静默截断的超长描写内容。'.repeat(12); // > 200 字
    const baseLod = {
      v: 2,
      cats: [
        { id: 'c_role', name: '角色', items: [
          { id: 'player', title: '玩家甲', sub: '人物', player: true, fields: { '性别': '男', '年龄': '20', '性格': '沉稳', '种族': '人类', '外貌': longText, '补充': '玩家补充细节不能删' } },
          { id: 'r_keep', title: '核心角色', sub: '人物', fields: { '性别': '女', '年龄': '22', '性格': '果决', '种族': '人类', '外貌': longText, '补充': '核心补充细节不能删', '爱好': '练剑' } },
          { id: 'r_drop', title: '次要角色', sub: '人物', fields: { '性别': '男', '年龄': '30', '性格': '普通', '种族': '人类', '外貌': longText, '补充': '次要补充细节应该被L1折掉', '习惯': '喝酒', '爱好': '下棋', '衣装': '灰袍' },
            secrets: [{ id: 's1', text: '他是前朝密探', knowers: ['r_keep'], show: true }] },
        ] },
        { id: 'c_law', name: '世界规则', items: [
          { id: 'w_rule', title: '魔力守恒', fields: { '规则内容': '一切施法必须付出等价代价', '补充': '世界规则补充必须保真' } },
        ] },
        { id: 'c_rel', name: '人物关系', items: [
          { id: 'rel_1', title: '核心角色 ↔ 次要角色', rel: { kind: 'role', a: 'r_keep', b: 'r_drop', ab: '旧识', ba: '眼线' } },
        ] },
      ],
    };
    const h = mkH619(baseLod);
    const fullB = h.api.readBase();
    const outNoBudget = h.api.coreText(fullB, fullB, true, true, false);
    const statBig = {};
    const outUnder = h.api.coreText(fullB, fullB, true, true, false, { budget: 99999, protectedIds: new Set(['player', 'r_keep', 'w_rule']), statOut: statBig });
    check('43.1a 低于软预算时输出与无 opts 100% 逐字一致且 lodLevel=0',
      outUnder === outNoBudget && statBig.level === 0 && statBig.saved === 0,
      JSON.stringify(statBig));

    const statL2 = {};
    const outOver = h.api.coreText(fullB, fullB, true, true, false, { budget: 400, protectedIds: new Set(['player', 'r_keep', 'w_rule']), statOut: statL2 });
    const l2Checks = {
      lv2: statL2.level === 2,
      saved: statL2.saved > 0,
      noDropSupp: !outOver.includes('次要补充细节应该被L1折掉'),
      noDropCoat: !outOver.includes('灰袍'),
      hasKeepSupp: outOver.includes('核心补充细节不能删'),
      hasRule: outOver.includes('魔力守恒'),
      hasSecret: outOver.includes('他是前朝密探'),
      hasRel: outOver.includes('旧识'),
      hasBoundary: outOver.includes('【信息边界】'),
      hasClip: outOver.includes('…'),
    };
    check('43.1b 超限时触发静默 LOD：折叠次要字段、截断次要长正文至80字，保真核心/玩家/规则/关系行/秘密边界',
      Object.values(l2Checks).every(Boolean),
      JSON.stringify({ statL2, l2Checks }));

    const outSubFull = h.api.coreText(fullB, fullB, true, false, false);
    check('43.1c 副 API 管理员路径（未传 opts）100% 全量不受 LOD 影响',
      outSubFull.includes('次要补充细节应该被L1折掉') && outSubFull.includes(longText.slice(0, 120)));
  }

  // 43.2: 1B recordBlock() 去重瘦身（常规无方向 <= 460，保留锚点，按需【设定：…】）
  {
    const h = mkH619({ v: 2, cats: [{ id: 'c1', name: '角色', items: [] }, { id: 'c2', name: '势力组织', items: [] }, { id: 'c3', name: '地理环境', items: [] }] });
    h.ctx.chat = [{ is_user: true, mes: '普通对话内容' }];
    const rbNormal = h.api.recordBlock(true);
    const rbWithTag = h.api.recordBlock(true, { hasUserSettingTag: true });
    h.api.setGoal('新增一个码头');
    const rbGoal = h.api.recordBlock(true);
    h.api.setGoal('');
    h.api.setCatOff('势力组织', true);
    const rbOrgOff = h.api.recordBlock(true);
    check('43.2a 常规无方向 recordBlock(true) 压降至 <= 460 字且不含【设定：…】提醒',
      rbNormal.length <= 460 && rbNormal.length < Math.floor(730 * 0.65)
      && rbNormal.includes('<world_edit_rule>') && rbNormal.includes('</world_edit_rule>')
      && rbNormal.includes('本轮最多 3 条新增') && rbNormal.includes('放宽到 5 条')
      && rbNormal.includes('机构归类：学校/医院/警局/公司')
      && !rbNormal.includes('【设定：…】'),
      'len=' + rbNormal.length);
    check('43.2b 含【设定】标签时按需注入提醒；有方向含本轮最多 5 条新增；停用势力时隐藏机构归类',
      rbWithTag.includes('【设定：…】')
      && rbGoal.includes('本轮最多 5 条新增')
      && !rbOrgOff.includes('机构归类'),
      JSON.stringify({ tagLen: rbWithTag.length, goalLen: rbGoal.length }));
  }

  // 43.3: 4C 快捷筛选胶囊（4 态 + 搜索词 AND 组合）
  {
    const baseFilter = {
      v: 2,
      cats: [
        { id: 'c_role', name: '角色', items: [
          { id: 'r_act', title: '在场甲', sub: '人物', fields: { '性别': '男', '年龄': '20', '性格': '好', '种族': '人', '外貌': '普通' } },
          { id: 'r_lck', title: '锁定乙', sub: '人物', lock: true, trigger: ['锁定乙'], fields: { '性别': '女', '年龄': '20', '性格': '好', '种族': '人', '外貌': '普通' } },
          { id: 'r_sec', title: '秘密丙', sub: '人物', trigger: ['秘密丙'], fields: { '性别': '男', '年龄': '20', '性格': '好', '种族': '人', '外貌': '普通' },
            secrets: [{ id: 'sc1', text: '绝密身份内容XYZ', knowers: [] }] },
          { id: 'r_off', title: '停用丁', sub: '人物', on: false, fields: { '性别': '女', '年龄': '20', '性格': '好', '种族': '人', '外貌': '普通' } },
        ] },
      ],
    };
    const h = mkH619(baseFilter);
    const b = h.api.readBase();
    const fc = h.api.quickFilterCounts(b);
    const htmlLock = h.api.searchResultsHtml(b, '', 'lock');
    const htmlSec = h.api.searchResultsHtml(b, '', 'secret');
    const htmlOff = h.api.searchResultsHtml(b, '', 'off');
    const htmlAnd = h.api.searchResultsHtml(b, '锁定', 'lock');
    const htmlMiss = h.api.searchResultsHtml(b, '秘密', 'lock');
    const htmlAndPlain = htmlAnd.replace(/<[^>]+>/g, '');
    const c433 = {
      counts: fc.lock === 1 && fc.secret === 1 && fc.off === 1 && fc.active >= 1,
      lockOk: htmlLock.includes('锁定乙') && !htmlLock.includes('秘密丙'),
      secOk: htmlSec.includes('秘密丙') && !htmlSec.includes('锁定乙'),
      offOk: htmlOff.includes('停用丁'),
      andOk: htmlAndPlain.includes('锁定乙'),
      missOk: htmlMiss.includes('没有'),
    };
    check('43.3 快捷筛选胶囊统计与 4 态/AND 组合筛选准确',
      Object.values(c433).every(Boolean),
      JSON.stringify({ fc, c433 }));

    // 43.4: 4C 脱敏排障报告严格零隐私泄漏
    const o = h.api.readOps();
    o.mgrLast = { floor: 3, n: 1, skipN: 0, err: '条目「绝密角色名ABC」解析失败' };
    h.api.writeOps(o);
    h.api.diagPush({ k: 'r', f: 3, n: 1, ok: 1, sk: 0, d: ['隐私明细不可出现DEF'], s: [{ r: '原始行GHI', w: '原因JKL' }] });
    h.api.diagPush({ k: 'i', t: Date.now(), c: 1234, n: 5, g: 1 });
    h.api.diagPush({ k: 'w', t: Date.now(), m: '条目「隐藏名ZZZ」异常' });
    const expectedVer = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'manifest.json'), 'utf8')).version;
    const rep = h.api.diagSanitizedReport();
    check('43.4 diagSanitizedReport 含版本/模式/统计/LOD/体检及准确 i/w 日志摘要，严禁泄漏标题/秘密/正文/原始日志明细',
      rep.includes('v' + expectedVer) && rep.includes('本地体检：') && rep.includes('最近注入 LOD：') && rep.includes('sjda_ops：')
      && rep.includes('chars=1234') && rep.includes('n=5') && rep.includes('goal=1') && !rep.includes('len=0')
      && !rep.includes('锁定乙') && !rep.includes('秘密丙') && !rep.includes('绝密身份内容XYZ')
      && !rep.includes('绝密角色名ABC') && !rep.includes('隐私明细不可出现DEF') && !rep.includes('原始行GHI')
      && !rep.includes('隐藏名ZZZ'),
      rep);
  }
}

console.log('\n----------------------------------------');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
