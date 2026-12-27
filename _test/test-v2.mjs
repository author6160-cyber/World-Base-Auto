/* ============================================================
 * 世界基底（自动） · v4.0.0 核心引擎回归（v2 数据模型 / 渲染 / 写入协议 / 固定关系 / 地理树 / 旧结构门）
 * 跑法： node _test/test-v2.mjs
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
    event_types: {
      MESSAGE_RECEIVED: 'message_received', MESSAGE_DELETED: 'message_deleted', MESSAGE_EDITED: 'message_edited',
      MESSAGE_SWIPED: 'message_swiped', CHAT_CHANGED: 'chat_id_changed', CHAT_LOADED: 'chat_loaded',
      GENERATION_AFTER_COMMANDS: 'GENERATION_AFTER_COMMANDS',
    },
    extension_prompt_types: { NONE: -1, IN_PROMPT: 0, IN_CHAT: 1, BEFORE_PROMPT: 2 },
    eventSource: {
      on(ev, cb) { (listeners[ev] = listeners[ev] || []).push(cb); },
      removeListener(ev, cb) { if (listeners[ev]) listeners[ev] = listeners[ev].filter((x) => x !== cb); },
    },
    setExtensionPrompt(key, value, pos, depth, scan) { injections[key] = { value, pos, depth, scan }; },
    saveMetadata() {},
  };
  return { ctx, listeners, injections, meta };
}
function run(h) {
  const sandbox = { SillyTavern: { getContext: () => h.ctx }, console };
  sandbox.window = sandbox; sandbox.globalThis = sandbox; sandbox.addEventListener = () => {};
  const fn = new Function('globalThis', 'window', 'document', 'navigator', 'SillyTavern', 'console', SRC);
  fn(sandbox, sandbox, undefined, undefined, sandbox.SillyTavern, console);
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

console.log('\n=== 11. 跟随关系唤醒（v4 回归：器物/势力/历史随关联条目进入；不勾不唤醒；一跳；最多 3 条） ===');
{
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([
    { name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1', trigger: ['林知夏'] })] },
    { name: '器物', items: [
      { id: 'k1', title: '青锋剑', fields: { '介绍': '一柄剑' }, trigger: ['青锋剑'], follow: true },
      { id: 'k2', title: '断水刀', fields: { '介绍': '一把刀' }, trigger: ['断水刀'] },
    ] },
    { name: '势力组织', items: [orgSpec('青龙会', '宗门帮派', {}, { id: 'o1', trigger: ['青龙会'], follow: true })] },
    { name: '历史', items: [{ id: 'h1', title: '三年前的大火', fields: { '历史内容': '烧了半座城' }, trigger: ['大火'], follow: true }] },
    { name: '人物关系', items: [
      { rel: { kind: 'own', a: 'k1', b: 'r1' } },
      { rel: { kind: 'own', a: 'k2', b: 'r1' } },
      { rel: { kind: 'affil', a: 'r1', b: 'o1', ab: '学生' } },
      { rel: { kind: 'about', a: 'h1', b: 'r1' } },
    ] },
  ]);
  h.ctx.chat = [{ is_user: false, mes: '林知夏走进来。' }];
  run(h);
  const v = injBase(h);
  check('角色触发 → 器物（勾跟随+有关系边）被唤醒', v.includes('- 青锋剑'), v.slice(0, 400));
  check('没勾跟随的器物不唤醒（断水刀）', !v.includes('- 断水刀'), v.slice(0, 400));
  check('势力条目被唤醒（角色所属）', v.includes('- 青龙会'));
  check('历史条目被唤醒（关联角色）', v.includes('- 三年前的大火'));
  check('被唤醒的器物仍带关系行（属于：林知夏）', v.includes('  属于：林知夏'));
}
{
  /* 谁都不在场 → 不注入；只跳一跳 */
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
  check('谁都不在场 → 勾跟随的条目不注入（不是常驻）', !v0.includes('- 沈砚') && !v0.includes('- 物一'), v0.slice(0, 300));

  h.ctx.chat = [{ is_user: false, mes: '林知夏走进来。' }];
  run(h);
  const v1 = injBase(h);
  check('只跳一跳：林知夏 → 沈砚被唤醒；沈砚的关系人老陈不跟着来', v1.includes('- 沈砚') && !v1.includes('- 老陈'), v1.slice(0, 500));
}
{
  /* 最多 3 条 */
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([
    { name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1', trigger: ['林知夏'] })] },
    { name: '器物', items: [
      { id: 'k1', title: '物一', fields: { '介绍': 'x' }, trigger: ['物一'], follow: true },
      { id: 'k2', title: '物二', fields: { '介绍': 'x' }, trigger: ['物二'], follow: true },
      { id: 'k3', title: '物三', fields: { '介绍': 'x' }, trigger: ['物三'], follow: true },
      { id: 'k4', title: '物四', fields: { '介绍': 'x' }, trigger: ['物四'], follow: true },
    ] },
    { name: '人物关系', items: [
      { rel: { kind: 'own', a: 'k1', b: 'r1' } },
      { rel: { kind: 'own', a: 'k2', b: 'r1' } },
      { rel: { kind: 'own', a: 'k3', b: 'r1' } },
      { rel: { kind: 'own', a: 'k4', b: 'r1' } },
    ] },
  ]);
  h.ctx.chat = [{ is_user: false, mes: '林知夏走进来。' }];
  run(h);
  const v = injBase(h);
  const got = ['物一', '物二', '物三', '物四'].filter((t) => v.includes('- ' + t));
  check('跟随唤醒每轮最多 3 条', got.length === 3, got.join(','));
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

console.log('\n----------------------------------------');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
