/* ============================================================
 * 世界基底（自动） · 注入体量审计（v4.0.x 测试迁移；人工排查用，不是断言测试）
 * ------------------------------------------------------------
 * 打印「空设定 / 1 条 / 多分类多条目」三种情况下的注入原文与字数，核对：
 *   · 空设定不注入；· 每条必带标题；· 外壳只有 <world_auto> 开关标签；
 *   · 每轮重复的固定成本（写入规则）是否还在预期量级。
 * 跑法： node _test/audit-injection.mjs
 * ============================================================ */
import { makeHarness, run, fire, injBase, aiWrite, goalOn } from './_v2h.mjs';
import { v2Seed, roleSpec, geoSpec, orgSpec } from './_fixtures.mjs';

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
  void geoSpec;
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
  console.log('10 轮重复的规则块 ≈', ruleLen * 10, '字符（5 条常驻世界书规则另计、由 ST 世界书引擎注入）');
  void h; void aiWrite;
}
