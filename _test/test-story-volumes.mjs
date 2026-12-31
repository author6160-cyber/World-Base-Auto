/* ============================================================
 * 世界基底（自动） · v6.12.0 剧情分卷大总结（L1/L2 森林）与事件流水专项回归
 * ------------------------------------------------------------
 * 覆盖：
 *   1. 不可变分卷不混压 + 不再 .slice(-2) 丢卷（4+ 卷全保留）
 *   2. 消除 8 条事件截断黑洞（18 条未归卷全注入）
 *   3. 自动留尾 3 条防断崖 + 默认 30 轮增量防重触发 + events=0 纯轮数模式
 *   4. 自动 L2 合卷（默认 4+2=6 卷触发）+ 手动 L2 合卷（连续性校验，保留原 L1）
 *   5. 删楼无痛局部降级（L1 降级为存活 L0；L2 拆回完好子 L1 与受损子 L1 的存活 L0）
 *   6. 单卷重生成（L1/L2 不波及其他卷）+ 删卷不删事件/子卷
 *   7. 旧版存档平滑兼容（无 level/childIds/eventIds 自动标 legacy:true，新事件入第 2 卷）
 *   8. 句末智能截断（不在句中拦腰切断）
 * 跑法： node _test/test-story-volumes.mjs
 * ============================================================ */
import { makeHarness, run, fire, autoOnly, makeChecker } from './_v2h.mjs';
import { v2Seed, roleSpec } from './_fixtures.mjs';

const { check, done } = makeChecker();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const storyOf = (h) => JSON.parse(h.meta.sjda_story || '{}');

function mkCC(replies) {
  const calls = [];
  let i = 0;
  return {
    calls,
    svc: {
      async processRequest(payload) {
        calls.push(JSON.parse(JSON.stringify(payload.messages || [])));
        const txt = i < replies.length ? replies[i++] : '默认回复';
        return { content: txt };
      },
    },
  };
}

function mkBase(aiCount = 1, extraMeta = {}) {
  const msgs = [{ is_user: true, mes: '开场。' }];
  for (let i = 0; i < aiCount; i++) msgs.push({ is_user: false, mes: '第' + (i + 1) + '轮正文。' });
  const h = makeHarness();
  h.ctx.accountStorage.setItem('sjda_mgrcfg', JSON.stringify({ mode: 'sub', rounds: 4 }));
  h.ctx.accountStorage.setItem('sjda_orgcfg', JSON.stringify({ on: false, every: 10, profile: '', model: '', preset: '', picks: [] }));
  h.ctx.mainApi = 'openai';
  h.ctx.getChatCompletionModel = () => 'vol-model';
  h.ctx.chatCompletionSettings = { chat_completion_source: 'openai' };
  run(h);
  h.meta.sjda_base = v2Seed([{ name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1', trigger: ['林知夏'] })] }]);
  h.ctx.chat = msgs;
  Object.assign(h.meta, extraMeta);
  return h;
}

function mkEvs(n, startIdx = 1, prefix = 'ev_') {
  return Array.from({ length: n }, (_, k) => ({
    id: prefix + (startIdx + k),
    floor: String(startIdx + k),
    mkey: '',
    time: '第' + (startIdx + k) + '天',
    place: '茶馆',
    text: '事件内容编号' + (startIdx + k) + '发生了重要转折。',
    at: startIdx + k,
  }));
}

console.log('\n=== 1. 消除 8 条事件截断黑洞（18 条未归卷全注入） ===');
{
  const h = mkBase(1, {
    sjda_story: JSON.stringify({
      scene: { time: '第18天', place: '茶馆', present: ['r1'], note: '', at: 1 },
      next: { text: '', beats: [], at: 0 },
      events: mkEvs(18),
      summaries: [],
      autoSum: false,
      autoSumAt: 0,
    }),
  });
  fire(h, 'GENERATION_AFTER_COMMANDS');
  const inj = autoOnly(h);
  const allPresent = Array.from({ length: 18 }, (_, i) => inj.includes('事件内容编号' + (i + 1))).every(Boolean);
  check('18 条未归卷事件全部注入，消除原 8 条截断黑洞', allPresent, inj.slice(inj.indexOf('【剧情纪事】')));
}

console.log('\n=== 2. 不可变 L1 分卷 + 超过 2 卷永久保留 + 句末智能截断 ===');
{
  const longWithPeriod = '甲'.repeat(420) + '。' + '乙'.repeat(120);
  const h = mkBase(4, {
    sjda_story: JSON.stringify({
      scene: { time: '第1天', place: '茶馆', present: ['r1'], note: '', at: 1 },
      next: { text: '', beats: [], at: 0 },
      events: mkEvs(2, 1),
      summaries: [],
      autoSum: false,
      autoSumAt: 0,
    }),
  });
  const cc = mkCC([longWithPeriod, '第二卷正文。', '第三卷正文。', '第四卷正文。']);
  h.ctx.ChatCompletionService = cc.svc;
  const g1 = await h.win.__sjdaStorySum();
  const s1 = storyOf(h).summaries[0];
  check('L1 智能截断：超过 500 字优先在句末标点「。」处收尾且 ≤500 字',
    g1.ok && s1.text.length === 421 && s1.text.endsWith('。'),
    JSON.stringify({ len: s1.text.length, tail: s1.text.slice(-5) }));

  for (let v = 2; v <= 4; v++) {
    const st = storyOf(h);
    st.events.push(...mkEvs(1, v + 1));
    h.meta.sjda_story = JSON.stringify(st);
    const gv = await h.win.__sjdaStorySum();
    if (!gv.ok) throw new Error('volume ' + v + ' failed: ' + JSON.stringify(gv));
  }
  const stAll = storyOf(h);
  const v2Ids = stAll.summaries[1].childIds;
  const v1Ids = stAll.summaries[0].childIds;
  check('4 卷 L1 全部保留（无 .slice(-2) 丢卷），且各卷 childIds 互不重叠',
    stAll.summaries.length === 4
    && stAll.summaries.map((s) => s.seq).join(',') === '1,2,3,4'
    && v2Ids.every((id) => !v1Ids.includes(id)),
    JSON.stringify(stAll.summaries.map((s) => ({ seq: s.seq, c: s.childIds }))));
}

console.log('\n=== 3. 自动 L2 合卷（默认 4+2=6 卷触发）+ 原 L1 完整保留 + 手动合卷连续性校验 ===');
{
  const l1s = Array.from({ length: 5 }, (_, k) => ({
    id: 'sm_l1_' + (k + 1),
    level: 1,
    seq: k + 1,
    text: '第' + (k + 1) + '卷剧情。',
    childIds: ['ev_' + (k + 1)],
    eventIds: ['ev_' + (k + 1)],
    fromFloor: String(k + 1),
    toFloor: String(k + 1),
    at: k + 1,
    model: 'm',
  }));
  const h = mkBase(30, {
    sjda_story: JSON.stringify({
      scene: { time: '第30天', place: '钟楼', present: ['r1'], note: '', at: 1 },
      next: { text: '', beats: [], at: 0 },
      events: mkEvs(9, 1), // ev_1..ev_5 已归卷，ev_6..ev_9 未归卷（含留尾 3 条）
      summaries: l1s,
      autoSum: true,
      autoSumAt: 0,
    }),
  });
  const cc = mkCC([
    '<world_edit></world_edit>\n<story_edit></story_edit>',
    '第6卷剧情。',
    '前情总览1：合并了第1至4卷。',
  ]);
  h.ctx.ChatCompletionService = cc.svc;
  await h.win.__sjdaMgrNow();
  await sleep(100);
  const st = storyOf(h);
  const l2 = st.summaries.find((s) => s.level === 2);
  const keptL1 = st.summaries.filter((s) => s.level === 1);
  check('自动触发 L1 封卷后留尾 3 条不压，且满 6 卷自动合出 L2（原 6 卷 L1 完整保留）',
    keptL1.length === 6 && !!l2 && l2.seq === 1
    && l2.childIds.join(',') === 'sm_l1_1,sm_l1_2,sm_l1_3,sm_l1_4'
    && keptL1[5].childIds.join(',') === 'ev_6',
    JSON.stringify({ l1N: keptL1.length, l2, v6: keptL1[5] && keptL1[5].childIds }));

  fire(h, 'GENERATION_AFTER_COMMANDS');
  const inj = autoOnly(h);
  check('注入：显示 [前情总览1]、[第5卷]、[第6卷] + 留尾 3 条最近事件（ev_7..ev_9）',
    inj.includes('[前情总览1') && inj.includes('[第5卷') && inj.includes('[第6卷')
    && inj.includes('事件内容编号7') && inj.includes('事件内容编号8') && inj.includes('事件内容编号9')
    && !inj.includes('事件内容编号6'),
    inj.slice(inj.indexOf('【剧情纪事】')));

  /* 手动合卷：非连续卷拒绝 */
  const hMan = mkBase(5, {
    sjda_story: JSON.stringify({
      scene: { time: '第5天', place: '钟楼', present: ['r1'], note: '', at: 1 },
      next: { text: '', beats: [], at: 0 },
      events: mkEvs(3, 1),
      summaries: [
        { id: 'v1', level: 1, seq: 1, text: '卷1', childIds: ['ev_1'], eventIds: ['ev_1'], fromFloor: '1', toFloor: '1', at: 1, model: 'm' },
        { id: 'v2', level: 1, seq: 2, text: '卷2', childIds: ['ev_2'], eventIds: ['ev_2'], fromFloor: '2', toFloor: '2', at: 2, model: 'm' },
        { id: 'v3', level: 1, seq: 3, text: '卷3', childIds: ['ev_3'], eventIds: ['ev_3'], fromFloor: '3', toFloor: '3', at: 3, model: 'm' },
      ],
      autoSum: false,
      autoSumAt: 0,
    }),
  });
  hMan.ctx.ChatCompletionService = mkCC(['手动总览']).svc;
  const badMerge = await hMan.win.__sjdaStoryMergeL2({ ids: ['v1', 'v3'] });
  const okMerge = await hMan.win.__sjdaStoryMergeL2({ ids: ['v1', 'v2'] });
  check('手动合卷：非连续 L1 被拒绝，连续 L1 合并成功且保留原 L1',
    badMerge.ok === false && badMerge.why === 'not_contiguous'
    && okMerge.ok === true && storyOf(hMan).summaries.filter((s) => s.level === 1).length === 3,
    JSON.stringify({ badMerge, okMerge }));
}

console.log('\n=== 4. 删楼无痛局部降级（L2 拆回完好子 L1 + 受损子 L1 降级为存活 L0） ===');
{
  const h = mkBase(4, {
    sjda_story: JSON.stringify({
      scene: { time: '第4天', place: '钟楼', present: ['r1'], note: '', at: 1 },
      next: { text: '', beats: [], at: 0 },
      events: [
        { id: 'e1', floor: '1', mkey: '', time: '第1天', place: '茶馆', text: '卷1事件一（存活）', at: 1 },
        // e2 已删除，令 v1 受损
        { id: 'e3', floor: '2', mkey: '', time: '第2天', place: '茶馆', text: '卷2事件（完好）', at: 2 },
        { id: 'e4', floor: '3', mkey: '', time: '第3天', place: '茶馆', text: '卷3事件（完好）', at: 3 },
      ],
      summaries: [
        { id: 'v1', level: 1, seq: 1, text: '受损卷1散文', childIds: ['e1', 'e2'], eventIds: ['e1', 'e2'], fromFloor: '1', toFloor: '1', at: 1, model: 'm' },
        { id: 'v2', level: 1, seq: 2, text: '完好卷2散文', childIds: ['e3'], eventIds: ['e3'], fromFloor: '2', toFloor: '2', at: 2, model: 'm' },
        { id: 'l2', level: 2, seq: 1, text: '受损L2总览散文', childIds: ['v1', 'v2'], eventIds: ['e1', 'e2', 'e3'], fromFloor: '1', toFloor: '2', at: 3, model: 'm' },
        { id: 'v3', level: 1, seq: 3, text: '完好卷3散文', childIds: ['e4'], eventIds: ['e4'], fromFloor: '3', toFloor: '3', at: 4, model: 'm' },
      ],
      autoSum: false,
      autoSumAt: 0,
    }),
  });
  fire(h, 'GENERATION_AFTER_COMMANDS');
  const inj = autoOnly(h);
  check('L2 受损时：不注入受损 L2 与受损卷1散文，自动拆回完好卷2 + 卷1存活事件 e1 + 旁支完好卷3',
    !inj.includes('受损L2总览散文') && !inj.includes('受损卷1散文')
    && inj.includes('完好卷2散文') && inj.includes('完好卷3散文')
    && inj.includes('卷1事件一（存活）'),
    inj.slice(inj.indexOf('【剧情纪事】')));

  /* 含受损子卷 v1 时直接重生成 L2 → 被拦截（broken_children），绝不喂入受损旧散文 */
  const ccBlock = mkCC(['不应被调用']);
  h.ctx.ChatCompletionService = ccBlock.svc;
  const rgL2Blocked = await h.win.__sjdaStorySum({ regen: true, targetId: 'l2' });
  check('含受损子卷时直接重生成 L2 → 返回 broken_children 且不调用模型',
    rgL2Blocked.ok === false && rgL2Blocked.why === 'broken_children' && ccBlock.calls.length === 0,
    JSON.stringify({ rgL2Blocked, calls: ccBlock.calls.length }));

  /* 单卷重生成受损卷1：l2 因子卷更新时间 newer / 事件集合变化继续保持降级，不复活旧散文 */
  h.ctx.ChatCompletionService = mkCC(['重生成修复后的卷1散文。']).svc;
  const rg = await h.win.__sjdaStorySum({ regen: true, targetId: 'v1' });
  fire(h, 'GENERATION_AFTER_COMMANDS');
  const injAfterV1 = autoOnly(h);
  check('重生成受损卷1后：l2 仍判过时降级，注入新卷1 + 完好卷2 + 完好卷3（不复活旧受损L2）',
    rg.ok && !injAfterV1.includes('受损L2总览散文')
    && injAfterV1.includes('重生成修复后的卷1散文。')
    && injAfterV1.includes('完好卷2散文')
    && injAfterV1.includes('完好卷3散文'),
    injAfterV1.slice(injAfterV1.indexOf('【剧情纪事】')));

  /* 再重生成 L2 → L2 恢复完好并注入新生成的总览正文 */
  h.ctx.ChatCompletionService = mkCC(['修复重生成后的L2总览正文。']).svc;
  const rgL2 = await h.win.__sjdaStorySum({ regen: true, targetId: 'l2' });
  fire(h, 'GENERATION_AFTER_COMMANDS');
  const injAfterL2 = autoOnly(h);
  check('先修子卷再重生成 L2 → 恢复完好并以新 [前情总览1] 正文注入',
    rgL2.ok && injAfterL2.includes('[前情总览1') && injAfterL2.includes('修复重生成后的L2总览正文。') && injAfterL2.includes('完好卷3散文'),
    injAfterL2.slice(injAfterL2.indexOf('【剧情纪事】')));
}

console.log('\n=== 5. 旧版存档平滑兼容 + events=0 纯轮数模式 + 失败不推进 autoSumAt ===');
{
  const hLeg = mkBase(2, {
    sjda_story: JSON.stringify({
      scene: { time: '', place: '', present: [], note: '', at: 0 },
      next: { text: '', at: 0 },
      events: [{ id: 'ev_new', floor: '2', mkey: '', time: '第2天', place: '城门', text: '新阶段开始', at: 2 }],
      summaries: [{ id: 'old1', text: '这是旧版滚雪球总结正文。', fromFloor: '1', toFloor: '1', eventIds: [], at: 1, model: 'old' }],
    }),
  });
  fire(hLeg, 'GENERATION_AFTER_COMMANDS');
  const injLeg = autoOnly(hLeg);
  check('旧版存档（无 level/childIds/eventIds）：平滑兼容为 legacy 第1卷并正常注入 + 新事件独立列为最近事件',
    injLeg.includes('[第1卷') && injLeg.includes('这是旧版滚雪球总结正文。') && injLeg.includes('新阶段开始'),
    injLeg.slice(injLeg.indexOf('【剧情纪事】')));

  /* events=0 纯轮数模式：25 条未归卷事件在 deltaRounds < 30 时不触发 */
  const hPure = mkBase(10, {
    sjda_story: JSON.stringify({
      scene: { time: '', place: '', present: [], note: '', at: 0 },
      next: { text: '', at: 0 },
      events: mkEvs(25, 1),
      summaries: [],
      autoSum: true,
      autoSumAt: 0,
      sumCfg: { rounds: 30, events: 0, keepRecent: 3, autoL2: true, l2Batch: 4, l2KeepRecent: 2 },
    }),
  });
  const ccPure = mkCC(['<world_edit></world_edit>\n<story_edit></story_edit>', '不应触发']);
  hPure.ctx.ChatCompletionService = ccPure.svc;
  await hPure.win.__sjdaMgrNow();
  await sleep(60);
  check('events=0 纯轮数模式：即使 25 条未归卷事件，未满 30 轮也不触发封卷',
    ccPure.calls.length === 1 && storyOf(hPure).summaries.length === 0,
    JSON.stringify({ calls: ccPure.calls.length, sums: storyOf(hPure).summaries.length }));

  /* 自动封卷失败时不提前推进 autoSumAt，第 31 轮自动重试成功 */
  const hRetry = mkBase(30, {
    sjda_story: JSON.stringify({
      scene: { time: '第30天', place: '茶馆', present: ['r1'], note: '', at: 0 },
      next: { text: '', at: 0 },
      events: mkEvs(5, 1),
      summaries: [],
      autoSum: true,
      autoSumAt: 0,
    }),
  });
  let callIdx = 0;
  hRetry.ctx.ChatCompletionService = {
    async processRequest() {
      callIdx++;
      if (callIdx === 1) return { content: '<world_edit></world_edit>\n<story_edit></story_edit>' };
      throw new Error('模拟网络超时');
    },
  };
  await hRetry.win.__sjdaMgrNow();
  await sleep(80);
  const stAfterFail = storyOf(hRetry);
  const okAfterFail = Number(stAfterFail.autoSumAt) === 0 && (stAfterFail.summaries || []).length === 0;
  hRetry.ctx.chat.push({ is_user: false, mes: '第31轮正文。' });
  hRetry.ctx.ChatCompletionService = mkCC([
    '<world_edit></world_edit>\n<story_edit></story_edit>',
    '第31轮补触发成功封卷。',
  ]).svc;
  await hRetry.win.__sjdaMgrNow();
  await sleep(80);
  const stAfterRetry = storyOf(hRetry);
  check('自动封卷失败不推进 autoSumAt（保持 0），第 31 轮自动补触发并成功封卷',
    okAfterFail && Number(stAfterRetry.autoSumAt) === 31 && (stAfterRetry.summaries || []).length === 1
    && /第31轮补触发成功封卷/.test(stAfterRetry.summaries[0].text),
    JSON.stringify({ failAt: stAfterFail.autoSumAt, retryAt: stAfterRetry.autoSumAt, sums: stAfterRetry.summaries }));
}

done();
