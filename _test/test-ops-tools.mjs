/* ============================================================
 * 世界基底（自动） · v6.14.0（T-008）运维与冷启动工具包专项回归
 * （纯 Node + vm，零 jsdom 依赖，0 SKIP）
 * 覆盖：
 *   1. auditBaseLocal（精确重名/疑似重名/单字与高频过宽触发词/冗余/重词/缺必填/占位词/悬空关系/<%/在场异常/孤儿）
 *   2. validateMergePair / previewMergeItems / mergeItems（禁玩家/禁人物动物互合/禁自合、字段合并拼接、
 *      触发词含旧名、秘密合并、R1–R8 关系去重防自环、地理祖先合入后代防环与子重挂、全局 knowIds 替换、
 *      玩家 debts/items 引用替换、scene.present 替换、回收站归档）
 *   3. assistCollectImportSource（角色卡提取 + 内嵌/绑定世界书过滤跳过规则书 + 超长截断 + 原文模式）
 *      与 assistRunDecompose（走 create 审单流不自动写库）
 *   4. mgrScanMissingFloors（跳过未开局/已并入第 0 楼、识别漏层）与 mgrRunCatchup（升序、停止中止）
 * 跑法： node _test/test-ops-tools.mjs
 * ============================================================ */
import vm from 'node:vm';
import { makeHarness, SRC, makeChecker, trashList } from './_v2h.mjs';
import { v2Seed, roleSpec, geoSpec } from './_fixtures.mjs';

const { check, done } = makeChecker();

function bootApi(h) {
  const tail = '\n  globalThis.__t008 = { auditBaseLocal, auditMigrateGeoToOrg, auditConvertToTitleTrigger, validateMergePair, previewMergeItems, mergeItems, assistCollectImportSource, assistRunDecompose, assistReadChat, mgrScanMissingFloors, mgrRunCatchup, mgrStopCatchup, mgrCatchupState, readOps, writeOps, readStory, writeStory, readBase, writeBase, trashList: () => { const t = (typeof readTrash === "function" ? readTrash() : []); return Array.isArray(t) ? t : ((t && t.list) || []); } };\n})();';
  const closeIdx = SRC.lastIndexOf('})();');
  const patched = SRC.slice(0, closeIdx) + tail;
  const g = {
    SillyTavern: { getContext: () => h.ctx },
    console,
    setTimeout, clearTimeout,
    Date, Math, JSON, Object, Array, String, Number, Boolean, RegExp, Error, Map, Set, WeakMap,
    encodeURIComponent, decodeURIComponent,
    isFinite, parseInt, parseFloat,
    globalThis: null,
  };
  g.globalThis = g;
  vm.runInNewContext(patched, g, { filename: 'editor-t008.js' });
  return g.__t008;
}

// ============================================================
// 1. 零 LLM 本地体检 auditBaseLocal
// ============================================================
{
  const h = makeHarness();
  const api = bootApi(h);
  const b = JSON.parse(v2Seed([
    {
      name: '角色',
      items: [
        { id: 'player', title: '<user>', sub: '人物', player: true, fields: { 性别: '男' } },
        roleSpec('林知夏', { 性格: '不详', 补充: '包含 <%ejs%> 语法' }, { id: 'c1', trigger: ['林', '的', '林知夏', '林知夏妹妹'] }),
        roleSpec('林知夏', {}, { id: 'c2', trigger: ['林知夏'] }),
        roleSpec('小林知夏', { 性别: '' }, { id: 'c3' }),
        roleSpec('孤儿乙', {}, { id: 'c4' }),
      ],
    },
    {
      name: '人物关系',
      items: [
        { id: 'rel_bad', title: '悬空边', rel: { kind: 'role', a: 'c1', b: 'no_such_id', ab: '友', ba: '友' } },
      ],
    },
  ]));
  const story = { scene: { time: '', place: '不存在的地点', present: ['ghost_id'], note: '', at: 0 } };
  const res = api.auditBaseLocal(b, story);
  const codes = new Set(res.items.map((x) => x.code));
  check('体检检出精确重名 dup_exact', codes.has('dup_exact'));
  check('体检检出疑似重名 dup_near', codes.has('dup_near'));
  check('体检检出过宽触发词 trigger_broad', res.items.filter((x) => x.code === 'trigger_broad').length >= 2);
  check('体检检出同条冗余触发词 trigger_redundant', codes.has('trigger_redundant'));
  check('体检检出跨条重词 trigger_dup', codes.has('trigger_dup'));
  check('体检检出缺必填 req_missing', codes.has('req_missing'));
  check('体检检出占位词 req_placeholder', codes.has('req_placeholder'));
  check('体检检出悬空关系 rel_dangling', codes.has('rel_dangling'));
  check('体检检出 EJS 冲突 ejs_conflict', codes.has('ejs_conflict'));
  check('体检检出在场/地点未匹配 scene_unmapped', res.items.filter((x) => x.code === 'scene_unmapped').length >= 2);
  check('体检检出孤儿条目汇总 orphan_rel', codes.has('orphan_rel'));
}

// ============================================================
// 2. 双条目无损合并 validateMergePair / previewMergeItems / mergeItems
// ============================================================
{
  const h = makeHarness();
  const api = bootApi(h);
  const b = JSON.parse(v2Seed([
    {
      name: '角色',
      items: [
        { id: 'player', title: '<user>', sub: '人物', player: true, fields: { 性别: '男' }, playerExt: { money: { base: 'c1', currencies: [{ id: 'c1', name: '元', symbol: '¥', units: [{ name: '元', step: 1 }], rate: 1 }], accounts: [], debts: [{ id: 'd1', creditor: '林', cur: 'c1', amount: 100, ref: 'src_c' }] }, items: [{ id: 'pi1', name: '剑', qty: 1, loc: '', relic: 'src_c' }] } },
        roleSpec('林小姐', { 技能: '剑法', 补充: '来自旧条' }, { id: 'src_c', trigger: ['小林'] }),
        roleSpec('林知夏', { 技能: '医术', 补充: '主条' }, { id: 'dst_c', trigger: ['知夏'] }),
        roleSpec('沈砚', {}, { id: 'other_c' }),
        { id: 'pet1', title: '小猫', sub: '动物', fields: { 性别: '雌', 种族: '猫' } },
      ],
    },
    {
      name: '地理环境',
      items: [
        geoSpec('大城', { 介绍: '父城' }, { id: 'g_src' }),
        geoSpec('小院', { 介绍: '子院' }, { id: 'g_dst', parent: 'g_src' }),
        geoSpec('南巷', { 介绍: '同级子' }, { id: 'g_kid', parent: 'g_src' }),
      ],
    },
    {
      name: '人物关系',
      items: [
        { id: 'r_self', title: '自环候选', rel: { kind: 'role', a: 'src_c', b: 'dst_c', ab: '同人', ba: '同人' } },
        { id: 'r_dup1', title: '林小姐—沈砚', rel: { kind: 'role', a: 'src_c', b: 'other_c', ab: '友', ba: '友' } },
        { id: 'r_dup2', title: '林知夏—沈砚', rel: { kind: 'role', a: 'dst_c', b: 'other_c', ab: '友', ba: '友' } },
      ],
    },
  ]));
  const rItems = b.cats.find((c) => c.name === '角色').items;
  rItems.find((x) => x.id === 'src_c').secrets = [{ id: 's_src', text: '旧秘密', knowIds: ['other_c'], knowNote: '' }];
  rItems.find((x) => x.id === 'other_c').secrets = [{ id: 's_oth', text: '沈的秘密', knowIds: ['src_c'], knowNote: '' }];
  h.meta.sjda_base = JSON.stringify(b);
  h.meta.sjda_story = JSON.stringify({
    scene: { time: '', place: '', present: ['src_c', 'other_c'], note: '', at: 0 },
    sceneLog: [], next: { text: '', beats: [], keep: false, at: 0 }, nextLast: { text: '', beats: [], at: 0 },
    events: [], summaries: [], autoSum: false, autoSumAt: 0, sumCfg: {},
  });

  check('禁合并玩家条目', !api.validateMergePair(b, 'player', 'dst_c').ok);
  check('禁人物与动物互合', !api.validateMergePair(b, 'pet1', 'dst_c').ok);
  check('禁自合', !api.validateMergePair(b, 'dst_c', 'dst_c').ok);

  const pv = api.previewMergeItems(b, 'src_c', 'dst_c');
  check('previewMergeItems 返回预期迁移统计', pv.ok && pv.droppedRels === 2 && pv.migratedSecretRefs === 1 && pv.migratedPlayerRefs === 2 && pv.migratedPresent === true, JSON.stringify(pv));

  const mres = api.mergeItems(b, 'src_c', 'dst_c');
  check('mergeItems 成功', mres.ok);
  const nb = api.readBase();
  const nRoles = nb.cats.find((c) => c.name === '角色').items;
  const dstC = nRoles.find((x) => x.id === 'dst_c');
  const othC = nRoles.find((x) => x.id === 'other_c');
  const plC = nRoles.find((x) => x.id === 'player');
  check('合并后源条目已移除', !nRoles.find((x) => x.id === 'src_c'));
  check('合并后技能与补充正确拼接', dstC.fields['技能'].includes('医术') && dstC.fields['技能'].includes('剑法') && dstC.fields['补充'].includes('来自旧条'), JSON.stringify(dstC.fields));
  check('合并后触发词含旧名且去重', dstC.trigger.includes('知夏') && dstC.trigger.includes('小林') && dstC.trigger.includes('林小姐'), JSON.stringify(dstC.trigger));
  check('合并后秘密合并且他条 knowIds 替换', dstC.secrets.some((s) => s.text === '旧秘密') && othC.secrets[0].knowIds.includes('dst_c') && !othC.secrets[0].knowIds.includes('src_c'), JSON.stringify({ dst: dstC.secrets, oth: othC.secrets }));
  check('合并后玩家负债 ref 与物品 relic 替换', plC.playerExt.money.debts[0].ref === 'dst_c' && plC.playerExt.items[0].relic === 'dst_c');
  check('合并后 scene.present 已替换 src_c → dst_c', api.readStory().scene.present.includes('dst_c') && !api.readStory().scene.present.includes('src_c'));

  // 地理祖先合入后代防环 + 子节点重挂
  const gm = api.mergeItems(nb, 'g_src', 'g_dst');
  check('地理祖先合入后代成功且无环', gm.ok);
  const geos = api.readBase().cats.find((c) => c.name === '地理环境').items;
  const gDst = geos.find((x) => x.id === 'g_dst');
  const gKid = geos.find((x) => x.id === 'g_kid');
  check('地理防环清空原环边并重挂兄弟子节点', !gDst.parent && gKid.parent === 'g_dst', JSON.stringify({ gDst, gKid }));
}

// ============================================================
// 3. 开局冷启动拆解：角色卡/世界书过滤跳过插件书/截断/create 审单
// ============================================================
await (async () => {
  const h = makeHarness();
  h.ctx.characterId = 0;
  h.ctx.characters = [{
    name: '青云剑主',
    data: {
      description: '隐居云顶峰的剑修',
      personality: '清冷',
      scenario: '山门大开',
      first_mes: '风起云涌。',
      character_book: {
        entries: [
          { comment: '云顶峰', content: '海拔三千丈的雪峰', enabled: true },
          { comment: '禁用条目', content: '不应被读取', enabled: false },
        ],
      },
      extensions: { world: '【世界基底（自动）】' },
    },
  }];
  let calledSys = '';
  h.ctx.mainApi = 'openai';
  h.ctx.getChatCompletionModel = () => 't008-model';
  h.ctx.chatCompletionSettings = { chat_completion_source: 'openai' };
  h.ctx.ChatCompletionService = {
    async processRequest(payload) {
      const msgs = payload.messages || [];
      calledSys = String((msgs[0] && msgs[0].content) || '');
      return { content: '提案如下：\n<world_edit>\n+ 地理环境｜云顶峰｜介绍:雪峰｜触发:云顶峰\n</world_edit>' };
    },
  };
  const api = bootApi(h);
  const srcCard = await api.assistCollectImportSource({ mode: 'card', includeWorldbook: true });
  check('角色卡采集含描述/开场白/内嵌启用条目且跳过禁用条目与插件规则书',
    srcCard.ok && srcCard.text.includes('青云剑主') && srcCard.text.includes('云顶峰') && !srcCard.text.includes('不应被读取') && srcCard.wbCount === 1,
    JSON.stringify(srcCard));

  const longText = 'A'.repeat(17000);
  const srcText = await api.assistCollectImportSource({ mode: 'text', rawText: longText });
  check('粘贴原文超长自动截断并标 truncated=true', srcText.ok && srcText.truncated === true && srcText.charCount === 16000);

  const beforeBase = JSON.stringify(api.readBase());
  const dRes = await api.assistRunDecompose({ mode: 'card', includeWorldbook: true });
  check('assistRunDecompose 强制 create 审单不自动写库',
    dRes && dRes.ok && calledSys.includes('设定创作（create）') && JSON.stringify(api.readBase()) === beforeBase,
    JSON.stringify({ dRes: dRes && dRes.ok, chatLen: api.assistReadChat().msgs.length }));
})();

// ============================================================
// 4. 副 API 漏层检测 mgrScanMissingFloors + 顺序补录 mgrRunCatchup
// ============================================================
await (async () => {
  const h = makeHarness();
  h.ctx.accountStorage.setItem('sjda_mgrcfg', JSON.stringify({ mode: 'sub', rounds: 4, skipOpeningFloor: true }));
  h.ctx.mainApi = 'openai';
  h.ctx.getChatCompletionModel = () => 't008-model';
  h.ctx.chatCompletionSettings = { chat_completion_source: 'openai' };
  const orderLog = [];
  h.ctx.ChatCompletionService = {
    async processRequest(payload) {
      const userMsgs = (payload.messages || []).filter((m) => m && m.role === 'user');
      const last = String((userMsgs[userMsgs.length - 1] && userMsgs[userMsgs.length - 1].content) || '');
      const m = last.match(/待处理楼层[\s\S]*?FLOOR_(\d+)/);
      if (m) orderLog.push(Number(m[1]));
      return { content: '<world_edit></world_edit>\n<story_edit></story_edit>' };
    },
  };
  const api = bootApi(h);
  // 场景 A：仅第 0 楼未开局 → 漏层为 0
  h.ctx.chat = [{ is_user: false, mes: '开场白 FLOOR_0' }];
  check('未开局仅第 0 楼时不计漏层', api.mgrScanMissingFloors().missing.length === 0);

  // 场景 B：第 2、4 楼漏同步（第 0 楼已标 openingDoneKey）
  h.ctx.chat = [
    { is_user: false, mes: '开场白 FLOOR_0' },
    { is_user: true, mes: '你好' },
    { is_user: false, mes: '回复 FLOOR_2' },
    { is_user: true, mes: '继续' },
    { is_user: false, mes: '回复 FLOOR_4' },
  ];
  const ops0 = api.readOps();
  const sAll = api.mgrScanMissingFloors();
  ops0.openingDoneKey = sAll.missing[0].key;
  api.writeOps(ops0);
  const scan = api.mgrScanMissingFloors();
  check('准确识别漏同步 AI 楼层（idx 2 与 4）', scan.missing.length === 2 && scan.missing[0].idx === 2 && scan.missing[1].idx === 4, JSON.stringify(scan));

  // 测试传入乱序数组 [4, 2] → 仍按升序补录
  const cr = await api.mgrRunCatchup([4, 2]);
  check('mgrRunCatchup 按升序执行且无报错', cr.ok && cr.done === 2 && cr.succeeded === 2 && orderLog[0] === 2 && orderLog[1] === 4, JSON.stringify({ cr, orderLog }));
})();

// ============================================================
// 5. Round 2 回归：src 边排在 dst 原边前优先保留 dst + perPair(affil) 去重 + catchup 停止与切聊中止
// ============================================================
await (async () => {
  // 5a. 双条目合并：src 的 addr / affil 边排在 dst 前 → 必须保留 dst 原地址与原职位，冲突边进回收站
  const h = makeHarness();
  const api = bootApi(h);
  const b = JSON.parse(v2Seed([
    { name: '角色', items: [roleSpec('旧林', {}, { id: 'src1' }), roleSpec('新林', {}, { id: 'dst1' })] },
    { name: '地理环境', items: [geoSpec('旧城', { 介绍: '旧' }, { id: 'geo_old' }), geoSpec('新城', { 介绍: '新' }, { id: 'geo_new' })] },
    { name: '势力组织', items: [{ id: 'org1', title: '青云宗', sub: '宗门帮派', fields: { 介绍: '宗门' } }] },
    {
      name: '人物关系',
      items: [
        { id: 'e_src_addr', title: '旧林—旧城', rel: { kind: 'addr', a: 'src1', b: 'geo_old' } },
        { id: 'e_dst_addr', title: '新林—新城', rel: { kind: 'addr', a: 'dst1', b: 'geo_new' } },
        { id: 'e_src_affil', title: '旧林—青云宗', rel: { kind: 'affil', a: 'src1', b: 'org1', ab: '外门弟子' } },
        { id: 'e_dst_affil', title: '新林—青云宗', rel: { kind: 'affil', a: 'dst1', b: 'org1', ab: '内门长老' } },
      ],
    },
  ]));
  h.meta.sjda_base = JSON.stringify(b);
  const mr = api.mergeItems(b, 'src1', 'dst1');
  check('Round2 mergeItems src在前时合并成功', mr.ok && mr.summary.droppedRels === 2, JSON.stringify(mr.summary));
  const rels = ((api.readBase().cats.find((c) => c.name === '人物关系') || {}).items) || [];
  const addrEdges = rels.filter((e) => e.rel.kind === 'addr');
  const affilEdges = rels.filter((e) => e.rel.kind === 'affil');
  check('Round2 保留 dst 原 addr 且不留双边', addrEdges.length === 1 && addrEdges[0].rel.b === 'geo_new', JSON.stringify(addrEdges));
  check('Round2 保留 dst 原 affil(perPair) 职位且不留双边', affilEdges.length === 1 && affilEdges[0].rel.ab === '内门长老', JSON.stringify(affilEdges));
  check('Round2 被丢弃冲突边已进回收站', trashList(h).some((r) => r.item && r.item.id === 'e_src_addr') && trashList(h).some((r) => r.item && r.item.id === 'e_src_affil'));

  // 5b. mgrStopCatchup：执行第 1 层回调内调用 stop → 不再执行第 2 层
  const h2 = makeHarness();
  h2.ctx.accountStorage.setItem('sjda_mgrcfg', JSON.stringify({ mode: 'sub', rounds: 4, skipOpeningFloor: true }));
  h2.ctx.mainApi = 'openai';
  h2.ctx.getChatCompletionModel = () => 't008-model';
  h2.ctx.chatCompletionSettings = { chat_completion_source: 'openai' };
  let callsStop = 0;
  let api2 = null;
  h2.ctx.ChatCompletionService = {
    async processRequest() {
      callsStop++;
      if (callsStop === 1 && api2) api2.mgrStopCatchup();
      return { content: '<world_edit></world_edit>\n<story_edit></story_edit>' };
    },
  };
  api2 = bootApi(h2);
  h2.ctx.chat = [
    { is_user: true, mes: '开始' },
    { is_user: false, mes: '第一层' },
    { is_user: true, mes: '继续' },
    { is_user: false, mes: '第二层' },
  ];
  const rStop = await api2.mgrRunCatchup([1, 3]);
  check('Round2 mgrStopCatchup 中止后续楼层', rStop.stopped === true && rStop.done === 1 && callsStop === 1, JSON.stringify({ rStop, callsStop }));

  // 5c. CHAT_CHANGED：执行第 1 层时切聊 → 不再执行第 2 层
  const h3 = makeHarness();
  h3.ctx.accountStorage.setItem('sjda_mgrcfg', JSON.stringify({ mode: 'sub', rounds: 4, skipOpeningFloor: true }));
  h3.ctx.mainApi = 'openai';
  h3.ctx.getChatCompletionModel = () => 't008-model';
  h3.ctx.chatCompletionSettings = { chat_completion_source: 'openai' };
  let callsChat = 0;
  h3.ctx.ChatCompletionService = {
    async processRequest() {
      callsChat++;
      if (callsChat === 1) {
        h3.ctx.chatId = 'other-chat';
        h3.ctx.chatMetadata = {};
        (h3.listeners['chat_id_changed'] || []).forEach((cb) => cb());
      }
      return { content: '<world_edit></world_edit>\n<story_edit></story_edit>' };
    },
  };
  const api3 = bootApi(h3);
  h3.ctx.chat = [
    { is_user: true, mes: '开始' },
    { is_user: false, mes: '第一层' },
    { is_user: true, mes: '继续' },
    { is_user: false, mes: '第二层' },
  ];
  const rChat = await api3.mgrRunCatchup([1, 3]);
  check('Round2 CHAT_CHANGED 中止后续楼层不跨聊', callsChat === 1 && rChat.done === 0 && !api3.mgrCatchupState.running, JSON.stringify({ rChat, callsChat }));
})();

// ============================================================
// 6. v6.17.0：geo_looks_like_org 巡检与 auditMigrateGeoToOrg 一键清理
// ============================================================
(() => {
  const h = makeHarness();
  const api = bootApi(h);
  const b = JSON.parse(v2Seed([
    { name: '地理环境', items: [
      geoSpec('霍金斯镇', { 介绍: '小镇' }, { id: 'g_t' }),
      geoSpec('霍金斯中学', { 介绍: '公立中学' }, { id: 'g_s', parent: 'g_t' }),
      geoSpec('圣玛丽医院', { 介绍: '综合医院' }, { id: 'g_h' }),
      geoSpec('科学教室', { 介绍: '教室' }, { id: 'g_room', parent: 'g_s' }),
      geoSpec('中学操场', { 介绍: '操场' }, { id: 'g_field', parent: 'g_s' }),
    ] },
    { name: '势力组织', items: [] },
  ]));
  api.writeBase(b);
  const res = api.auditBaseLocal(api.readBase(), api.readStory());
  const flagged = res.items.filter((x) => x.code === 'geo_looks_like_org').map((x) => x.itemId);
  check('geo_looks_like_org 精准命中霍金斯中学与圣玛丽医院，不误报城镇/教室/操场',
    flagged.length === 2 && flagged.includes('g_s') && flagged.includes('g_h'),
    JSON.stringify(flagged));
  const mig = api.auditMigrateGeoToOrg('g_s');
  const bAfter = api.readBase();
  const orgItems = (bAfter.cats.find((c) => c.name === '势力组织') || {}).items || [];
  const geoItems = (bAfter.cats.find((c) => c.name === '地理环境') || {}).items || [];
  check('auditMigrateGeoToOrg 一键迁移至势力组织并上提子节点',
    mig.ok && mig.sub === '学校'
    && orgItems.some((x) => x.id === 'g_s')
    && !geoItems.some((x) => x.id === 'g_s')
    && geoItems.find((x) => x.id === 'g_room').parent === 'g_t',
    JSON.stringify({ mig, orgLen: orgItems.length }));
})();

// 7. v6.19.0：perm_heavy 常驻大户巡检与 auditConvertToTitleTrigger 一键转标题触发
(() => {
  const h = makeHarness();
  const api = bootApi(h);
  const longDesc = '常驻大户详细描述文本内容。'.repeat(22);
  const b = JSON.parse(v2Seed([
    { name: '地理环境', items: [
      geoSpec('巨型常驻城', { 介绍: longDesc }, { id: 'g_big' }),
      geoSpec('锁定常驻城', { 介绍: longDesc }, { id: 'g_big_lock', lock: true }),
      geoSpec('已设触发城', { 介绍: longDesc }, { id: 'g_trig', trigger: ['已设触发城'], sticky: 2 }),
    ] },
    { name: '世界规则', items: [
      { id: 'w_law', title: '世界总法则', fields: { 规则内容: longDesc } },
    ] },
  ]));
  api.writeBase(b);
  const res = api.auditBaseLocal(api.readBase(), api.readStory());
  const heavy = res.items.filter((x) => x.code === 'perm_heavy');
  const hBig = heavy.find((x) => x.itemId === 'g_big');
  const hLock = heavy.find((x) => x.itemId === 'g_big_lock');
  check('perm_heavy 命中非规则常驻大户且不误报世界规则/已有触发词，锁定条目不给转触发按钮',
    !!hBig && hBig.toTitleTrig === true
    && !!hLock && hLock.toTitleTrig === false
    && !heavy.some((x) => x.itemId === 'g_trig' || x.itemId === 'w_law'),
    JSON.stringify(heavy));
  const resNoArg = api.auditBaseLocal();
  check('无参调用 auditBaseLocal() 同样命中 perm_heavy（使用兜底变量 b）',
    resNoArg.items.some((x) => x.code === 'perm_heavy' && x.itemId === 'g_big'),
    JSON.stringify(resNoArg.items.filter((x) => x.code === 'perm_heavy')));
  const convLock = api.auditConvertToTitleTrigger('g_big_lock');
  check('auditConvertToTitleTrigger 拒绝锁定条目', convLock.ok === false, JSON.stringify(convLock));
  const snapBefore = api.trashList().filter((x) => x && x.kind === 'all').length;
  const conv = api.auditConvertToTitleTrigger('g_big');
  const gAfter = api.readBase().cats.find((c) => c.name === '地理环境').items.find((x) => x.id === 'g_big');
  check('auditConvertToTitleTrigger 一键转为按标题触发且默认粘性=2 并存快照',
    conv.ok === true
    && Array.isArray(gAfter.trigger) && gAfter.trigger[0] === '巨型常驻城'
    && gAfter.sticky === 2
    && api.trashList().filter((x) => x && x.kind === 'all').length === snapBefore + 1,
    JSON.stringify({ conv, trigger: gAfter && gAfter.trigger, sticky: gAfter && gAfter.sticky }));
})();

done();
