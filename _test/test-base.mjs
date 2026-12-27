/* ============================================================
 * 世界基底（自动） · 基础层回归（v4.0.x 测试迁移）
 * ------------------------------------------------------------
 * v1 版的「默认 7 类 / 正文:整段 / 搜索 / 关系唤醒」等语义已被 v4 取代；基础层现在守这些：
 *   ① 空设定不注入；② 注入位置与深度（IN_CHAT / depth 1）与 <world_auto> 包裹；
 *   ③ 渲染格式（分类头 / - 标题 / 字段行 / 二级分组 / 空分类不出）；
 *   ④ 坏元数据容错；⑤ 首启 8 类骨架；⑥ 常驻 vs 触发；
 *   ⑦ 旧结构（v1）只读不注入。
 * 更细的协议/关系/地理用例见 test-v2.mjs；触发跨轮（粘性/swipe）见 test-trigger.mjs。
 * 跑法： node _test/test-base.mjs
 * ============================================================ */
import { makeHarness, run, fire, baseOf, itemOf, injBase, autoOnly, makeChecker } from './_v2h.mjs';
import { v2Seed, roleSpec, animalSpec } from './_fixtures.mjs';

const { check, done } = makeChecker();

console.log('\n=== 1. 空设定：不注入任何内容 ===');
{
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([]);
  run(h);
  fire(h, 'GENERATION_AFTER_COMMANDS');
  check('空设定 → 注入为空串', (injBase(h) || '') === '', JSON.stringify(injBase(h)));
}

console.log('\n=== 2. 注入位置与深度：IN_CHAT / depth 1 ===');
{
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([{ name: '世界规则', items: [{ id: 'w1', title: '宵禁', fields: { '适用范围': '全城', '规则内容': '入夜后不得上街。' } }] }]);
  run(h);
  fire(h, 'GENERATION_AFTER_COMMANDS');
  const inj = h.injections['sjda_base'] || {};
  check('注入位置 = IN_CHAT(1)', inj.pos === 1, String(inj.pos));
  check('注入深度 = 1（紧贴生成）', inj.depth === 1, String(inj.depth));
  const v = injBase(h);
  check('带 <world_auto> 开闭标签', v.includes('<world_auto>') && v.includes('</world_auto>'));
  check('注入含分类名 / 条目标题 / 字段值', v.includes('【世界规则】') && v.includes('- 宵禁') && v.includes('  适用范围：全城') && v.includes('  规则内容：入夜后不得上街。'), v);
  check('标题必带（每个条目行以 "- 标题" 开头）', /^- 宵禁$/m.test(v));
}

console.log('\n=== 3. 渲染格式：多分类 / 二级分组 / 空分类跳过 ===');
{
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([
    { name: '地理环境', items: [{ id: 'g1', title: '北京', fields: { '位置': '华北', '介绍': '首府' } }] },
    { name: '角色', items: [roleSpec('林知夏', { '性格': '沉静' }, { id: 'r1' }), animalSpec('旺财', {}, { id: 'a1' })] },
  ]);
  run(h);
  fire(h, 'GENERATION_AFTER_COMMANDS');
  const v = autoOnly(h);
  check('分类头按固定顺序出现（地理环境 在 角色 前）', v.indexOf('【地理环境】') >= 0 && v.indexOf('【地理环境】') < v.indexOf('【角色 · 人物】'), v.slice(0, 300));
  check('角色按二级分组：人物 / 动物', v.includes('【角色 · 人物】') && v.includes('【角色 · 动物】') && v.includes('- 林知夏') && v.includes('- 旺财'));
  check('空分类不出现在注入里（无 力量体系 / 律法制度）', !v.includes('【力量体系】') && !v.includes('【律法制度】'));
  check('人物字段按模板顺序逐行', /- 林知夏\n  性别：女\n  年龄：18\n  性格：沉静\n  种族：人类\n  外貌：黑发/.test(v), v);
}

console.log('\n=== 4. 损坏的元数据不抛异常、且不污染 ===');
{
  for (const bad of ['{not json', '12345', '"字符串"', '{"v":1,"cats":"不是数组"}', 'null']) {
    const h = makeHarness();
    h.meta.sjda_base = bad;
    let threw = false;
    try { run(h); fire(h, 'GENERATION_AFTER_COMMANDS'); } catch (e) { threw = true; }
    check('异常输入 ' + bad.slice(0, 20) + ' 不抛错且注入为空', !threw && (injBase(h) || '') === '', threw ? 'threw' : JSON.stringify(injBase(h)));
  }
}

console.log('\n=== 5. 首启预置 8 类骨架（v2） ===');
{
  const h = makeHarness();
  run(h);                       // 空 meta + chatId 就绪 → 预置骨架
  h.meta.sjda_base = h.meta.sjda_base; // no-op（保持可读）
  const b = baseOf(h);
  // run() 内 activate 不写；CHAT_CHANGED 才 seedIfEmpty
  fire(h, 'chat_id_changed');
  const b2 = baseOf(h);
  check('CHAT_CHANGED（空设定）→ 写入 v2 骨架 8 类', b2.v === 2 && (b2.cats || []).length === 8 && b2.cats.every((c) => (c.items || []).length === 0), JSON.stringify((b2.cats || []).map((c) => c.name)));
  check('8 类顺序 = 固定顺序', (b2.cats || []).map((c) => c.name).join('|') === '世界规则|地理环境|律法制度|势力组织|角色|器物|历史|力量体系');
  void b;
}

console.log('\n=== 6. 常驻 vs 触发（未命中不注入） ===');
{
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([
    { name: '世界规则', items: [{ id: 'w1', title: '底色', fields: { '适用范围': '全境', '规则内容': '这个世界没有手机。' } }] },
    { name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1', trigger: ['林知夏'] })] },
  ]);
  h.ctx.chat = [{ is_user: true, mes: '开始' }];
  run(h);
  fire(h, 'GENERATION_AFTER_COMMANDS');
  const v1 = autoOnly(h);
  check('常驻条目始终在（底色）', v1.includes('- 底色') && v1.includes('规则内容：这个世界没有手机。'));
  check('未命中的触发条目不在（林知夏）', !v1.includes('- 林知夏'), v1);

  h.ctx.chat.push({ is_user: false, mes: '林知夏走进来。' });
  fire(h, 'GENERATION_AFTER_COMMANDS');
  const v2 = autoOnly(h);
  check('触发词命中 → 条目注入', v2.includes('- 林知夏'));
}

console.log('\n=== 7. 旧结构（v1）只读：不注入 ===');
{
  const h = makeHarness();
  h.meta.sjda_base = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '人物', items: [{ id: 'i1', title: '老陈', body: '书店老板' }] }] });
  run(h);
  fire(h, 'GENERATION_AFTER_COMMANDS');
  check('旧结构 → 注入为空串', (injBase(h) || '') === '', JSON.stringify(injBase(h)));
  check('旧结构数据原样保留（不迁移、不改写）', JSON.parse(h.meta.sjda_base).v === 1);
  void itemOf;
}

done();
