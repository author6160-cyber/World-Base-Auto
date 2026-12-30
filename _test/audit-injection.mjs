/* ============================================================
 * 世界基底（自动） · 注入体量审计（v4.0.x 测试迁移；人工排查用，不是断言测试）
 * ------------------------------------------------------------
 * 打印「空设定 / 1 条 / 多分类多条目」三种情况下的注入原文与字数，核对：
 *   · 空设定不注入；· 每条必带标题；· 外壳只有 <world_auto> 开关标签；
 *   · 每轮重复的固定成本（写入规则）是否还在预期量级。
 * 跑法： node _test/audit-injection.mjs
 * ============================================================ */
import { makeHarness, run, fire, injBase, autoOnly, goalOn } from './_v2h.mjs';
import { v2Seed, roleSpec, orgSpec } from './_fixtures.mjs';

function boot(seed, withGoal) {
  const h = makeHarness();
  h.meta.sjda_base = seed;
  if (withGoal) goalOn(h);
  run(h);
  fire(h, 'GENERATION_AFTER_COMMANDS');
  return h;
}

console.log('=== A. 首次进入（空设定）===');
{
  const h = boot(v2Seed([]), false);
  const v = injBase(h) || '';
  console.log('注入值   =', JSON.stringify(v));
  console.log('注入长度 =', v.length, '字符');
  console.log('→ 完全不进 prompt（空设定不注入）');
}

console.log('\n=== B. 1 条设定 ===');
{
  const h = boot(v2Seed([{ name: '地理环境', items: [{ id: 'a', title: '雾港', fields: { '位置': '海滨', '介绍': '终年有雾' } }] }]), false);
  const v = injBase(h) || '';
  const a = v.indexOf('<world_auto>'), b = v.indexOf('</world_auto>');
  const content = (a >= 0 && b > a) ? v.slice(a + '<world_auto>'.length, b) : v;
  console.log('总长     =', v.length, '字符');
  console.log('设定正文 =', content.trim().length, '字符：' + JSON.stringify(content.trim()));
  console.log('其余     =', v.length - content.trim().length, '字符（<world_auto> 壳 + 规则块）');
}

console.log('\n=== C. 多分类 8 条 ===');
{
  const h = boot(v2Seed([
    { name: '世界规则', items: Array.from({ length: 4 }, (_, i) => ({ id: 'a' + i, title: '规则' + (i + 1), fields: { '适用范围': '全境', '规则内容': '内容' + (i + 1) } })) },
    { name: '地理环境', items: Array.from({ length: 3 }, (_, i) => ({ id: 'b' + i, title: '地点' + (i + 1), fields: { '位置': '城中', '介绍': '描述' + (i + 1) } })) },
    { name: '角色', items: [roleSpec('某人', {}, { id: 'd1' })] },
    { name: '势力组织', items: [orgSpec('某会', '宗门帮派', {}, { id: 'e1' })] },
  ]), false);
  const v = injBase(h) || '';
  const a = v.indexOf('<world_auto>'), b = v.indexOf('</world_auto>');
  const content = (a >= 0 && b > a) ? v.slice(a, b + '</world_auto>'.length) : v;
  console.log('总长     =', v.length, '字符');
  console.log('设定区   =', content.length, '字符');
  console.log('示例节选 =', JSON.stringify(content.slice(0, 180)));
}

console.log('\n=== D. 每轮重复量（固定成本粗估）===');
{
  const h = boot(v2Seed([]), false);
  const h2 = makeHarness();
  h2.meta.sjda_base = v2Seed([{ name: '世界规则', items: [{ id: 'w1', title: '宵禁', fields: { '适用范围': '全城', '规则内容': '入夜后不得上街。' } }] }]);
  run(h2);
  fire(h2, 'GENERATION_AFTER_COMMANDS');
  const v = injBase(h2) || '';
  const m = v.match(/<world_edit_rule>[\s\S]*?<\/world_edit_rule>/);
  const ruleLen = m ? m[0].length : 0;
  console.log('有设定时总注入 =', v.length, '字符；其中每轮动态规则 =', ruleLen, '字符');
  console.log('10 轮重复的规则块 ≈', ruleLen * 10, '字符（3 条常驻世界书规则另计、由 ST 世界书引擎注入）');
  void h;
}

console.log('\n=== E. 玩法模式字符账单（玩家 / 观察 / 上帝 / 副 API 接管）===');
{
  const mkModeSeed = () => v2Seed([
    { name: '角色', items: [
      { id: 'player', title: '<user>', sub: '人物', player: true,
        fields: { '性别': '女', '年龄': '17', '性格': '沉静', '种族': '人类', '外貌': '短发', '衣装': '校服', '当前动作': '在教室等人' },
        playerExt: {
          money: { base: 'c1', currencies: [{ id: 'c1', name: '人民币', units: [{ name: '元', step: 1 }, { name: '角', step: 10 }, { name: '分', step: 10 }], rate: 1 }], accounts: [{ id: 'a1', name: '现金', cur: 'c1', balance: 30000 }], debts: [] },
          items: [{ id: 'i1', name: '钥匙', qty: 2 }],
        } },
      roleSpec('沈砚', {}, { id: 'r1', trigger: ['沈砚'] }),
    ] },
    { name: '地理环境', items: [{ id: 'g1', title: '北京', fields: { '位置': '北方', '介绍': '首都' }, trigger: ['北京'] }] },
    { name: '人物关系', items: [{ id: 'rel1', title: '沈砚 · 北京', rel: { kind: 'addr', a: 'r1', b: 'g1' } }] },
  ]);
  const mkMode = (mode, sub) => {
    const h = makeHarness();
    h.ctx.name1 = '林知夏';
    h.ctx.chat = [{ is_user: true, mes: '开场。' }, { is_user: false, mes: '沈砚在北京的街头散步。' }];
    if (mode && mode !== 'player') h.meta.sjda_playmode = JSON.stringify(mode);
    if (sub) {
      h.ctx.accountStorage.setItem('sjda_mgrcfg', JSON.stringify({ mode: 'sub', rounds: 4 }));
      h.ctx.accountStorage.setItem('sjda_orgcfg', JSON.stringify({ on: false, every: 10, profile: '', model: '', preset: '', picks: [] }));
    }
    h.meta.sjda_base = mkModeSeed();
    run(h);
    fire(h, 'GENERATION_AFTER_COMMANDS');
    return h;
  };
  const bill = (label, h) => {
    const v = injBase(h) || '';
    const a = v.indexOf('<world_auto>'), b = v.indexOf('</world_auto>');
    const content = (a >= 0 && b > a) ? v.slice(a, b + '</world_auto>'.length) : '';
    const rule = v.match(/<world_edit_rule>[\s\S]*?<\/world_edit_rule>/);
    const play = v.match(/【叙事视角 · [^】]+】[\s\S]*$/);
    console.log(label + '：总长 = ' + v.length + ' 字符 ｜ <world_auto> = ' + content.length + ' 字符 ｜ 动态规则 = ' + (rule ? rule[0].length : 0) + ' 字符 ｜ 视角块 = ' + (play ? play[0].length : 0) + ' 字符'
      + ' ｜ 含【玩家】=' + (content.includes('【玩家】') ? '是' : '否'));
  };
  bill('玩家模式', mkMode('player', false));
  bill('观察模式', mkMode('observer', false));
  bill('上帝模式', mkMode('god', false));
  bill('副 API 接管（主 AI 只写正文）', mkMode('player', true));
}

console.log('\n=== F. story 字符账单（当前场景 / 事件流水 / 大总结 / 下一步剧情）===');
{
  const h = boot(v2Seed([
    { name: '角色', items: [roleSpec('沈砚', {}, { id: 'r1', trigger: ['沈砚'] }), roleSpec('林知夏', {}, { id: 'r2', trigger: ['林知夏'] })] },
    { name: '器物', items: [{ id: 'it1', title: '铜匣', fields: { '介绍': '旧铜匣' }, trigger: ['铜匣'] }] },
  ]), false);
  h.ctx.chat = [{ is_user: true, mes: '开场。' }, { is_user: false, mes: '沈砚收到密信。' }];
  h.meta.sjda_story = JSON.stringify({
    scene: { time: '傍晚', place: '茶馆', present: ['r1'], note: '雨声', at: Date.now() },
    next: { text: '让沈砚去查密信的来源', at: Date.now() },
    events: [{ id: 'ev1', floor: '2', mkey: 'm1', time: '傍晚', place: '茶馆', text: '沈砚收到密信', at: Date.now() }],
    summaries: [{ id: 'sm1', text: '此前沈砚在茶馆收到密信。', fromFloor: '1', toFloor: '2', eventIds: ['ev1'], at: Date.now(), model: 'm' }],
  });
  fire(h, 'GENERATION_AFTER_COMMANDS');
  const v = injBase(h) || '';
  const storyTxt = (v.match(/【当前场景】[\s\S]*?(?=\n\n【|\n\n【角色|$)/) || [''])[0];
  const sumTxt = (v.match(/【剧情纪事】[\s\S]*?(?=\n\n【|$)/) || [''])[0];
  const nextTxt = (v.match(/【下一步剧情 · 本轮引导】[\s\S]*?(?=\n\n|\n【叙事视角|$)/) || [''])[0];
  console.log('总注入 = ' + v.length + ' 字符');
  console.log('  · 当前场景块 ≈ ' + storyTxt.length + ' 字符');
  console.log('  · 剧情纪事 / 大总结块 ≈ ' + sumTxt.length + ' 字符');
  console.log('  · 下一步剧情块 ≈ ' + nextTxt.length + ' 字符');
}

console.log('\n=== G. 人物长期规划字符账单（仅在场 · 软背景 · 含时间线护栏）===');
{
  const h = boot(v2Seed([
    { name: '角色', items: [
      roleSpec('沈砚', { '长期规划': '攒钱赎回被典当的祖宅', '规划进展': '已在当铺问清赎期' }, { id: 'r1', trigger: ['沈砚'] }),
      roleSpec('顾青', { '长期规划': '考取书院甲等' }, { id: 'r2', trigger: ['顾青'] }),
    ] },
  ]), false);
  h.ctx.chat = [{ is_user: true, mes: '开场。' }, { is_user: false, mes: '沈砚在茶馆里翻看旧信。' }];
  h.meta.sjda_story = JSON.stringify({ scene: { time: '傍晚', place: '茶馆', present: ['r1'], note: '', at: Date.now() }, next: { text: '', at: 0 }, events: [], summaries: [], autoSum: false, autoSumAt: 0 });
  fire(h, 'GENERATION_AFTER_COMMANDS');
  const v = injBase(h) || '';
  const m = v.match(/【人物长期规划 · 背景】[\s\S]*?(?=\n<world_edit_rule>|\n\n<world_edit_rule>|\n\n【叙事视角|$)/);
  console.log('总注入 = ' + v.length + ' 字符');
  console.log('  · 人物长期规划块 ≈ ' + (m ? m[0].length : 0) + ' 字符（在场沈砚；不在场顾青是否泄漏 = ' + (v.includes('考取书院甲等') ? '是（异常！）' : '否') + '）');
  console.log('  · 普通设定正文是否夹带长期规划字段 = ' + (autoOnly(h).includes('长期规划') ? '是（异常！）' : '否'));
}

console.log('\n=== H. 长篇蓝图与伏笔字符账单（按需唤醒 · 真相物理隔离）===');
{
  const h = boot(v2Seed([
    { name: '角色', items: [
      roleSpec('沈砚', { '性格': '冷静' }, { id: 'r1', trigger: ['沈砚'] }),
    ] },
  ]), false);
  h.ctx.chat = [{ is_user: true, mes: '我们在茶馆发现了玉佩。' }, { is_user: false, mes: '沈砚沉默片刻。' }];
  h.meta.sjda_blueprint = JSON.stringify({
    v: 1, enabled: true,
    premise: { idea: '寻玉追凶', outline: '三幕探案', tone: '克制悬疑', secret: '绝不泄漏真相' },
    activeActId: 'act1',
    acts: [{ id: 'act1', title: '第一幕 · 玉佩', goal: '查清茶馆线索', status: 'active', nodes: [
      { id: 'n1', title: '玉佩暗纹', status: 'pending', trigger: ['玉佩'], onstage: '背面有旧印', secret: 'NODE_SECRET', pin: false },
    ] }],
    foreshadows: [
      { id: 'f1', title: '朱砂印', detail: '掌柜袖口痕迹', secret: 'FS_SECRET', trigger: ['茶馆'], status: 'planted', pin: false },
    ],
    volumes: [
      { id: 'v1', title: '序卷', fromFloor: '1', toFloor: '10', summary: '初遇沈砚于雨夜茶馆。', keywords: ['茶馆'], pin: false },
    ],
    floorLog: [],
  });
  fire(h, 'GENERATION_AFTER_COMMANDS');
  const v = injBase(h) || '';
  const m = v.match(/【长篇蓝图 · 软背景】[\s\S]*?(?=\n\n【人物长期规划|\n<world_edit_rule>|\n\n<world_edit_rule>|\n\n【叙事视角|$)/);
  const leaked = v.includes('绝不泄漏真相') || v.includes('NODE_SECRET') || v.includes('FS_SECRET');
  console.log('总注入 = ' + v.length + ' 字符');
  console.log('  · 长篇蓝图块 ≈ ' + (m ? m[0].length : 0) + ' 字符（幕后真相是否泄漏 = ' + (leaked ? '是（异常！）' : '否') + '）');
}
