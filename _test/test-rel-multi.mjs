/* ============================================================
 * 世界基底（自动） · 「同一对多条关系 + 聚合显示」回归（v4.0.x 测试迁移）
 * ------------------------------------------------------------
 * 场景：沈砚既是林知夏的同学，也是恋人（旧 v2.6.2 的同类问题，换成 v4 固定关系 R1/R5）。
 *   ① 注入必须聚合成一行「关系：沈砚（同学、恋人）」——不拆成两行同名；
 *   ② 完全同义（a/b/甲称/乙称 全同）的关系不重复存；不同称谓必须允许；
 *   ③ 双称谓时两端各显示本端方向的词；
 *   ④ 解除其中一条后聚合结果同步更新。
 * 跑法： node _test/test-rel-multi.mjs
 * ============================================================ */
import { makeHarness, run, relItems, injBase, aiWrite, goalOn, makeChecker } from './_v2h.mjs';
import { v2Seed, roleSpec, orgSpec } from './_fixtures.mjs';

const { check, done } = makeChecker();

console.log('\n=== 1. 同一对多条关系（不同称谓）→ 单行聚合 ===');
{
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([
    { name: '角色', items: [roleSpec('沈砚', {}, { id: 'shen' }), roleSpec('林知夏', {}, { id: 'lin' })] },
  ]);
  goalOn(h);
  run(h);
  aiWrite(h, ['= 沈砚｜林知夏｜甲称:同学']);
  aiWrite(h, ['= 沈砚｜林知夏｜甲称:恋人']);
  const edges = relItems(h).filter((x) => x.rel && x.rel.kind === 'role');
  check('同一对两条不同称谓的 role 边都存下', edges.length === 2 && edges.some((x) => x.rel.ab === '同学') && edges.some((x) => x.rel.ab === '恋人'), JSON.stringify(edges));
  const v = injBase(h);
  check('林知夏端聚合成一行：关系：沈砚（同学、恋人）', v.includes('  关系：沈砚（同学、恋人）'), v);
  check('只有甲称（单向）时不反挂到沈砚端', !/关系：林知夏（/.test(v), v);

  /* 完全同义：不重复存 */
  aiWrite(h, ['= 沈砚｜林知夏｜甲称:同学']);
  const edges2 = relItems(h).filter((x) => x.rel && x.rel.kind === 'role');
  check('完全同义的关系不重复存（仍 2 条）', edges2.length === 2, String(edges2.length));
}

console.log('\n=== 2. 双称谓：两端各用本端方向的词（多条也聚合） ===');
{
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([
    { name: '角色', items: [roleSpec('沈砚', {}, { id: 'shen' }), roleSpec('白鹭', {}, { id: 'bai' })] },
  ]);
  goalOn(h);
  run(h);
  aiWrite(h, ['= 沈砚｜白鹭｜甲称:同学｜乙称:同桌']);
  aiWrite(h, ['= 沈砚｜白鹭｜甲称:恋人｜乙称:恋人']);
  const v = injBase(h);
  check('白鹭端：关系：沈砚（同学、恋人）', v.includes('  关系：沈砚（同学、恋人）'), v);
  check('沈砚端：关系：白鹭（同桌、恋人）', v.includes('  关系：白鹭（同桌、恋人）'), v);

  /* 解除其中一条（要带双称谓才精确命中） */
  aiWrite(h, ['- = 沈砚｜白鹭｜甲称:同学｜乙称:同桌']);
  const left = relItems(h).filter((x) => x.rel && x.rel.kind === 'role');
  check('解除一条 → 只剩 1 条 role 边', left.length === 1 && left[0].rel.ab === '恋人', JSON.stringify(left));
  const v2 = injBase(h);
  check('解除后聚合同步：白鹭端只剩 恋人', v2.includes('  关系：沈砚（恋人）') && !v2.includes('同学、恋人'), v2);
}

console.log('\n=== 3. 势力关系（R5）同对多条同理 ===');
{
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([
    { name: '势力组织', items: [orgSpec('青龙会', '宗门帮派', {}, { id: 'qing' }), orgSpec('赤焰教', '教会', {}, { id: 'chi' })] },
  ]);
  goalOn(h);
  run(h);
  aiWrite(h, ['= 青龙会｜赤焰教｜甲称:盟友']);
  aiWrite(h, ['= 青龙会｜赤焰教｜甲称:敌对']);
  const v = injBase(h);
  check('赤焰教端聚合：关系：青龙会（盟友、敌对）', v.includes('  关系：青龙会（盟友、敌对）'), v);
  const es = relItems(h).filter((x) => x.rel && x.rel.kind === 'orgrel');
  check('R5 同一对两条不同称谓都存下', es.length === 2, JSON.stringify(es));
}

done();
