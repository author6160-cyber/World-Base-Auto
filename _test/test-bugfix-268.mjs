/* ============================================================
 * 世界基底（自动） · 「多关系不被配额砍掉」回归（v4.0.x 测试迁移）
 * ------------------------------------------------------------
 * 旧 v2.6.9 记过三件真机 bug：
 *   ① 页头计数不更新（想法那一套已删，v4 计数改为整页重绘后总览/胶囊同步）；
 *   ② 同一人物的多个关系"只注入了一个"（旧版全局关系配额按命中截断）；
 *   ③ "设定注入了，但关系设定没注入"。
 * v4 里关系（R1–R7）是**随条目行内渲染**的字段/关系行，不再走独立配额：
 * 一个人身上再多关系、外面再多触发条目，也一条都不该丢。
 * 跑法： node _test/test-bugfix-268.mjs
 * ============================================================ */
import { makeHarness, run, fire, aiWrite, goalOn, itemOf, injBase, autoOnly, makeChecker } from './_v2h.mjs';
import { v2Seed, roleSpec, orgSpec } from './_fixtures.mjs';

const { check, done } = makeChecker();

console.log('\n=== 1. 一人身上 8 条关系（R1×4 / R4×2 / R3×2）全部出现在注入里 ===');
{
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([
    { name: '角色', items: [
      roleSpec('林知夏', {}, { id: 'lin', trigger: ['林知夏'] }),
      roleSpec('沈砚', {}, { id: 'shen' }), roleSpec('白鹭', {}, { id: 'bai' }),
      roleSpec('老陈', {}, { id: 'chen' }), roleSpec('阿七', {}, { id: 'qi' }),
    ] },
    { name: '势力组织', items: [orgSpec('青龙会', '宗门帮派', {}, { id: 'qing' }), orgSpec('白鹤楼', '宗门帮派', {}, { id: 'he' })] },
    { name: '器物', items: [
      { id: 'k1', title: '青锋剑', fields: { '介绍': '一柄剑' } },
      { id: 'k2', title: '断水刀', fields: { '介绍': '一把刀' } },
    ] },
  ]);
  goalOn(h);
  run(h);
  aiWrite(h, [
    '= 沈砚｜林知夏｜甲称:同学｜乙称:同学',
    '= 白鹭｜林知夏｜甲称:好友｜乙称:好友',
    '= 老陈｜林知夏｜甲称:师徒｜乙称:师徒',
    '= 阿七｜林知夏｜甲称:主仆｜乙称:主仆',
  ]);
  aiWrite(h, [
    '= 林知夏｜青龙会｜甲称:学生',
    '= 林知夏｜白鹤楼｜甲称:成员',
    '= 青锋剑｜林知夏｜归属',
    '= 断水刀｜林知夏｜归属',
  ]);
  h.ctx.chat.push({ is_user: true, mes: '林知夏走了进来。' });
  fire(h, 'GENERATION_AFTER_COMMANDS');
  const v = injBase(h);
  check('R1 ×4 全在：沈砚/白鹭/老陈/阿七 的称谓行都在林知夏条目下',
    v.includes('  关系：沈砚（同学）') && v.includes('  关系：白鹭（好友）')
    && v.includes('  关系：老陈（师徒）') && v.includes('  关系：阿七（主仆）'), v.slice(0, 500));
  check('R4 ×2 全在：所属势力组织 两条都在', v.includes('青龙会（学生）') && v.includes('白鹤楼（成员）'), v.slice(0, 500));
  check('R3 ×2 全在：器物 青锋剑 + 断水刀 都在', v.includes('青锋剑') && v.includes('断水刀'), v.slice(0, 500));
}

console.log('\n=== 2. 别处有 10 条触发条目时，关系也不被挤掉 ===');
{
  const h = makeHarness();
  const others = Array.from({ length: 10 }, (_, i) => ({
    id: 't' + i, title: '杂物' + (i + 1), fields: { '介绍': '无关条目' + (i + 1) }, trigger: ['码头'],
  }));
  h.meta.sjda_base = v2Seed([
    { name: '角色', items: [
      roleSpec('林知夏', {}, { id: 'lin', trigger: ['林知夏'] }),
      roleSpec('沈砚', {}, { id: 'shen' }),
    ] },
    { name: '器物', items: others },
  ]);
  goalOn(h);
  run(h);
  aiWrite(h, ['= 沈砚｜林知夏｜甲称:同学｜乙称:同学']);
  h.ctx.chat.push({ is_user: true, mes: '林知夏在码头上站着。' });
  fire(h, 'GENERATION_AFTER_COMMANDS');
  const v = injBase(h);
  check('10 条「码头」触发条目在场，林知夏的关系行仍完整（关系不占触发配额）',
    v.includes('- 林知夏') && v.includes('  关系：沈砚（同学）'), v.slice(0, 600));
  check('触发条目受 12 条上限约束（10 个杂物都在，没有爆量）',
    (v.match(/- 杂物\d+/g) || []).length === 10, String((v.match(/- 杂物\d+/g) || []).length));
}

void itemOf; void autoOnly;
done();
