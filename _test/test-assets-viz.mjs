/* ============================================================
 * 世界基底（自动） · v6.15.0（T-009）可视化与资产化专项回归
 * （纯 Node + vm，零 jsdom 依赖，0 SKIP）
 * 覆盖：
 *   1. buildGraphData 4 视角隔离（role / org / relic / geo）、关键词过滤、确定性 SVG
 *   2. storyChronicleToMarkdown（L2 总览 + 子 L1 展开 + 未归卷事件 + 当前场景）
 *   3. baseToStLorebook（constant / key / sticky / disable / 默认跳停用与玩家 / 秘密信息边界 / 前情编年史）
 *   4. 续集继承全链路（exportChroniclePortable → 便携 JSON → parseImportEx → importChronicleAsPrequel
 *      → legacy: true + storyIsSumIntact() 恒 true + 删楼不失效 + 合并去重）
 *   5. 模板增量 Diff 回写（diffBaseToTemplate / applyTemplateIncrementalSync / 保留原条目与原 ID /
 *      重映射秘密 knowIds 与地理 parent / 保留模板名与用户绑定）
 * 跑法： node _test/test-assets-viz.mjs
 * ============================================================ */
import fs from 'node:fs';
import vm from 'node:vm';
import { makeHarness, SRC, makeChecker } from './_v2h.mjs';
import { v2Seed, roleSpec, geoSpec } from './_fixtures.mjs';

const { check, done } = makeChecker();

function bootApi(h) {
  const tail = '\n  globalThis.__t009 = { buildGraphData, renderGraphSvg, renderGeoTreeGraphHtml, storyChronicleToMarkdown, baseToStLorebook, exportChroniclePortable, importChronicleAsPrequel, buildExportText, exportInc, parseImportEx, readBase, writeBase, readStory, writeStory, storySumNorm, storyIsSumIntact, storyBuildIndex, storyChronicleInject, relUpsert, tplLoadLib, tplSaveLib, diffBaseToTemplate, applyTemplateIncrementalSync, findItemById, itemMatchKey };\n})();';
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
  vm.runInNewContext(patched, g, { filename: 'editor-t009.js' });
  return g.__t009;
}

// ============================================================
// 1. 分视角关系图谱（严格隔离 role / org / relic / geo）
// ============================================================
{
  const h = makeHarness();
  const api = bootApi(h);
  const b = JSON.parse(v2Seed([
    {
      name: '角色',
      items: [
        { id: 'player', title: '玩家', sub: '人物', player: true, fields: { 性别: '女' } },
        roleSpec('林知夏', { 性格: '冷静' }, { id: 'c1', trigger: ['林知夏'] }),
        roleSpec('沈砚', { 性格: '沉稳' }, { id: 'c2', trigger: ['沈砚'] }),
        { id: 'pet1', title: '雪球', sub: '动物', fields: { 物种: '猫' } },
        { id: 'pet2', title: '野猫', sub: '动物', fields: { 物种: '猫' } },
      ],
    },
    {
      name: '势力组织',
      items: [
        { id: 'o1', title: '北境学宫', fields: { 类型: '学宫' } },
        { id: 'o2', title: '银帆商会', fields: { 类型: '商会' } },
      ],
    },
    {
      name: '器物',
      items: [
        { id: 'it1', title: '星盘', fields: { 简介: '古旧铜器' } },
      ],
    },
    {
      name: '地理环境',
      items: [
        { id: 'g1', title: '云港', fields: { 说明: '港口城市' } },
        { id: 'g2', title: '内城', parent: 'g1', fields: { 说明: '学宫所在' } },
        { id: 'g3', title: '废塔', parent: 'g2', on: false, fields: { 说明: '废弃高塔' } },
      ],
    },
    {
      name: '规则',
      items: [
        { id: 'rule1', title: '严禁飞行', fields: { 规则内容: '城内禁飞' } },
      ],
    },
  ]));
  api.writeBase(b);
  const base = api.readBase();
  api.relUpsert(base, 'role', 'c1', 'c2', '同门', '师妹');
  api.relUpsert(base, 'master', 'pet1', 'c1', '', '');
  api.relUpsert(base, 'orgrel', 'o1', 'o2', '盟友', '盟友');
  api.relUpsert(base, 'affil', 'c1', 'o1', '执事', '');
  api.relUpsert(base, 'place', 'o1', 'g2', '本部', '');
  api.relUpsert(base, 'own', 'it1', 'c2', '', '');
  api.relUpsert(base, 'addr', 'c1', 'g2', '', '');
  api.writeBase(base);
  const B = api.readBase();

  const gRole = api.buildGraphData(B, 'role', '');
  check('图谱 role 视角不含地理/规则/势力/器物', gRole.nodes.every((n) => n.cat === '角色'));
  check('图谱 role 视角包含有主人的动物', gRole.nodes.some((n) => n.id === 'pet1'));
  check('图谱 role 视角不含无主人的动物', !gRole.nodes.some((n) => n.id === 'pet2'));
  check('图谱 role 视角包含 role 与 master 边', gRole.edges.some((e) => e.kind === 'role') && gRole.edges.some((e) => e.kind === 'master'));

  const gOrg = api.buildGraphData(B, 'org', '');
  check('图谱 org 视角含势力与关联成员/驻地', gOrg.nodes.some((n) => n.id === 'o1') && gOrg.nodes.some((n) => n.id === 'c1') && gOrg.nodes.some((n) => n.id === 'g2'));
  check('图谱 org 视角含 orgrel/affil/place 边', ['orgrel', 'affil', 'place'].every((k) => gOrg.edges.some((e) => e.kind === k)));

  const gRelic = api.buildGraphData(B, 'relic', '');
  check('图谱 relic 视角含器物与持有者', gRelic.nodes.some((n) => n.id === 'it1') && gRelic.nodes.some((n) => n.id === 'c2') && gRelic.edges.length === 1);

  const gGeo = api.buildGraphData(B, 'geo', '');
  check('图谱 geo 视角按树层级排序且统计常住/势力', gGeo.nodes.length === 3 && gGeo.nodes[1].depth === 1 && gGeo.nodes[1].addrCount === 1 && gGeo.nodes[1].placeCount === 1 && gGeo.nodes[2].disabled === true);

  const gRoleFiltered = api.buildGraphData(B, 'role', '林知夏');
  check('图谱关键词筛选命中数准确', gRoleFiltered.hitCount === 1 && gRoleFiltered.nodes.find((n) => n.id === 'c1').hit === true);

  const svg1 = api.renderGraphSvg(gRole, 'c1');
  const svg2 = api.renderGraphSvg(gRole, 'c1');
  check('确定性 SVG 渲染非空且两次一致', svg1.includes('<svg') && svg1.includes('data-sjda-gnode="c1"') && svg1 === svg2);
  const geoHtml = api.renderGeoTreeGraphHtml(B, '', 'g2');
  check('地理树 HTML 含节点与徽标', geoHtml.includes('内城') && geoHtml.includes('常住 1') && geoHtml.includes('势力 1'));
}

// ============================================================
// 2. 编年史阅读 & 导出 Markdown
// ============================================================
{
  const h = makeHarness();
  const api = bootApi(h);
  const b = JSON.parse(v2Seed([{ name: '角色', items: [roleSpec('林知夏', {}, { id: 'c1' })] }]));
  api.writeBase(b);
  const st = {
    scene: { time: '深秋夜', place: '钟楼', present: ['c1'], note: '微雨' },
    events: [
      { id: 'e1', floor: 2, time: '初春', place: '码头', text: '抵达云港。', at: 1 },
      { id: 'e2', floor: 4, time: '盛夏', place: '学宫', text: '取得通行证。', at: 2 },
      { id: 'e3', floor: 6, time: '深秋夜', place: '钟楼', text: '发现暗门。', at: 3 },
    ],
    summaries: [
      api.storySumNorm({ id: 'l1_1', level: 1, seq: 1, text: '主角抵达云港并安顿。', childIds: ['e1'], eventIds: ['e1'], fromFloor: '2', toFloor: '2', timeStart: '初春', timeEnd: '初春' }),
      api.storySumNorm({ id: 'l1_2', level: 1, seq: 2, text: '在学宫取得通行证。', childIds: ['e2'], eventIds: ['e2'], fromFloor: '4', toFloor: '4', timeStart: '盛夏', timeEnd: '盛夏' }),
      api.storySumNorm({ id: 'l2_1', level: 2, seq: 1, text: '第一季总览：入港与求学。', childIds: ['l1_1', 'l1_2'], eventIds: ['e1', 'e2'], fromFloor: '2', toFloor: '4', timeStart: '初春', timeEnd: '盛夏' }),
    ],
  };
  const md = api.storyChronicleToMarkdown(st, api.readBase(), { includeScene: true, expandL2: true });
  check('编年史 MD 包含标题、当前场景与在场人物', md.includes('# 剧情编年史') && md.includes('## 当前场景') && md.includes('林知夏'));
  check('编年史 MD 包含 L2 总览并展开子 L1', md.includes('### 总览 1') && md.includes('第一季总览：入港与求学。') && md.includes('**第 1 卷') && md.includes('**第 2 卷'));
  check('编年史 MD 包含未归卷事件', md.includes('## 最新未归卷事件') && md.includes('发现暗门。'));
}

// ============================================================
// 3. 标准 SillyTavern 世界书导出
// ============================================================
{
  const h = makeHarness();
  const api = bootApi(h);
  const b = JSON.parse(v2Seed([
    {
      name: '角色',
      items: [
        { id: 'player', title: '主角', sub: '人物', player: true, fields: { 性别: '男' } },
        roleSpec('林知夏', { 性格: '冷静' }, { id: 'c1', trigger: ['林知夏', '知夏'], sticky: 3 }),
        roleSpec('路人甲', { 性格: '普通' }, { id: 'c2', on: false }),
        roleSpec('常驻导师', { 性格: '温和' }, { id: 'c3', trigger: [] }),
      ],
    },
  ]));
  const c1s3 = b.cats.find((c) => c.name === '角色').items.find((it) => it.id === 'c1');
  c1s3.secrets = [{ id: 's1', text: '其实是王族遗孤', knowIds: ['c1'], knowNote: '' }];
  api.writeBase(b);
  const st = api.readStory();
  st.summaries = [api.storySumNorm({ id: 'p1', level: 1, seq: 1, text: '前传：古国覆灭。', childIds: [], eventIds: [], legacy: true })];
  api.writeStory(st);

  const bookDef = api.baseToStLorebook(api.readBase(), { bookName: '测试导出' });
  const arrDef = Object.values(bookDef.entries);
  check('ST 世界书默认跳过停用与玩家条目', !arrDef.some((e) => e.comment.includes('路人甲')) && !arrDef.some((e) => e.comment.includes('主角')));
  const eLin = arrDef.find((e) => e.comment.includes('林知夏'));
  const eMen = arrDef.find((e) => e.comment.includes('常驻导师'));
  check('有触发词条目映射 constant=false, key=trigger, sticky=3', eLin && eLin.constant === false && eLin.key.includes('林知夏') && eLin.sticky === 3);
  check('无触发词条目映射 constant=true, key=[]', eMen && eMen.constant === true && eMen.key.length === 0);
  check('勾选秘密（默认开）时追加常驻【信息边界】', arrDef.some((e) => e.comment === '【信息边界】' && e.constant === true));
  check('默认不附带【前情编年史】', !arrDef.some((e) => e.comment === '【前情编年史】'));

  const bookAll = api.baseToStLorebook(api.readBase(), {
    includeDisabled: true,
    includePlayer: true,
    includeSecrets: false,
    includeChronicle: true,
  });
  const arrAll = Object.values(bookAll.entries);
  check('全选导出包含停用(disable=true)与玩家', arrAll.some((e) => e.comment.includes('路人甲') && e.disable === true) && arrAll.some((e) => e.comment.includes('主角')));
  check('关闭秘密时不追加【信息边界】且不含秘密正文', !arrAll.some((e) => e.comment === '【信息边界】') && !arrAll.find((e) => e.comment.includes('林知夏')).content.includes('王族遗孤'));
  check('勾选编年史时追加常驻【前情编年史】', arrAll.some((e) => e.comment === '【前情编年史】' && e.constant === true && e.content.includes('古国覆灭')));
}

// ============================================================
// 4. 跨聊天续集继承全链路（导出 → 解析 → 导入 legacy:true）
// ============================================================
{
  const h1 = makeHarness();
  const a1 = bootApi(h1);
  a1.writeBase(JSON.parse(v2Seed([{ name: '角色', items: [roleSpec('林知夏', {}, { id: 'c1' })] }])));
  const st1 = a1.readStory();
  st1.summaries = [
    a1.storySumNorm({ id: 'old_l2', level: 2, seq: 1, text: '第一部终局：封印裂隙。', childIds: [], eventIds: [], fromFloor: '1', toFloor: '100', timeStart: '春', timeEnd: '冬', legacy: true }),
  ];
  a1.writeStory(st1);

  const pqArr = a1.exportChroniclePortable(a1.readStory());
  check('exportChroniclePortable 导出有效根卷', pqArr.length === 1 && pqArr[0].级别 === 2 && pqArr[0].内容.includes('封印裂隙'));

  const prevFlag = a1.exportInc.chronicle;
  a1.exportInc.chronicle = true;
  const exportedJson = a1.buildExportText(a1.readBase());
  a1.exportInc.chronicle = prevFlag;
  const parsedObj = JSON.parse(exportedJson);
  check('导出 JSON 顶层带前传编年史数组', Array.isArray(parsedObj.前传编年史) && parsedObj.前传编年史.length === 1);

  // 新聊天导入
  const h2 = makeHarness();
  const a2 = bootApi(h2);
  const imp = a2.parseImportEx(exportedJson);
  check('parseImportEx 正确提取 extra.prequel', imp.ok && imp.extra && Array.isArray(imp.extra.prequel) && imp.extra.prequel.length === 1);

  const r1 = a2.importChronicleAsPrequel(imp.extra.prequel, false);
  const st2 = a2.readStory();
  check('前传导入写入 legacy=true 且无损通过 storyIsSumIntact()', r1.added === 1 && st2.summaries.length === 1 && st2.summaries[0].legacy === true && a2.storyIsSumIntact(st2, st2.summaries[0], a2.storyBuildIndex(st2)) === true);
  check('空楼层/新聊天仍正常注入前传编年史', a2.storyChronicleInject(st2).includes('封印裂隙'));

  // 合并模式去重
  const r2 = a2.importChronicleAsPrequel(imp.extra.prequel, true);
  check('合并模式对重复前传卷自动去重', r2.added === 0 && r2.skipped === 1 && a2.readStory().summaries.length === 1);
}

// ============================================================
// 5. 模板库「增量 Diff 回写」
// ============================================================
{
  const h = makeHarness();
  const api = bootApi(h);
  const tplBase = JSON.parse(v2Seed([
    {
      name: '角色',
      items: [
        roleSpec('林知夏', { 性格: '冷淡' }, { id: 't_c1', trigger: ['林知夏'] }),
        roleSpec('旧NPC', { 性格: '保守' }, { id: 't_old' }),
      ],
    },
    {
      name: '地理环境',
      items: [
        { id: 't_g1', title: '云港', fields: { 说明: '港口' } },
      ],
    },
  ]));
  const lib = {
    v: 1,
    def: '主模板',
    list: [{
      name: '主模板',
      schema: 2,
      persona: { name: 'Tester', avatar: 'tester.png' },
      updatedAt: '2026-01-01',
      base: tplBase,
    }],
  };
  api.tplSaveLib(lib);

  const chatBase = JSON.parse(v2Seed([
    {
      name: '角色',
      items: [
        roleSpec('林知夏', { 性格: '外冷内热' }, { id: 'c_c1', trigger: ['林知夏', '知夏'] }),
        roleSpec('沈砚', { 性格: '温和' }, { id: 'c_c2' }),
      ],
    },
    {
      name: '地理环境',
      items: [
        { id: 'c_g1', title: '云港', fields: { 说明: '港口' } },
        { id: 'c_g2', title: '外港', parent: 'c_g1', fields: { 说明: '外围码头' } },
      ],
    },
  ]));
  const c1s5 = chatBase.cats.find((c) => c.name === '角色').items.find((it) => it.id === 'c_c1');
  c1s5.secrets = [{ id: 'cs1', text: '隐藏身份', knowIds: ['c_c2'], knowNote: '' }];
  api.relUpsert(chatBase, 'role', 'c_c1', 'c_c2', '同僚', '同僚');
  api.writeBase(chatBase);

  const diff = api.diffBaseToTemplate(api.readBase(), api.tplLoadLib().lib.list[0].base);
  check('diff 检出新增条目（沈砚、外港）', diff.addedItems.length === 2);
  check('diff 检出变更条目（林知夏）', diff.changedItems.length === 1 && diff.changedItems[0].title === '林知夏' && diff.changedItems[0].diffSummary.includes('字段变化'));
  check('diff 检出新增关系（林知夏-沈砚）', diff.addedRels.length === 1);

  const res = api.applyTemplateIncrementalSync('主模板', {
    addIds: diff.addedItems.map((x) => x.id),
    updIds: diff.changedItems.map((x) => x.id),
    relSigs: diff.addedRels.map((x) => x.sig),
  });
  check('增量同步返回成功且统计准确', res.ok && res.added === 2 && res.updated === 1 && res.relsAdded === 1);

  const afterLib = api.tplLoadLib().lib;
  const afterTpl = afterLib.list.find((x) => x.name === '主模板');
  check('保留模板名、默认标记与用户绑定', afterLib.def === '主模板' && afterTpl.persona && afterTpl.persona.name === 'Tester');
  check('绝不删除模板既有未改动条目（旧NPC 仍在）', !!api.findItemById(afterTpl.base, 't_old'));
  const linAfter = api.findItemById(afterTpl.base, 't_c1');
  check('更新已有条目保留模板原 ID (t_c1)', !!linAfter && linAfter.item.fields.性格 === '外冷内热');
  const shenAfter = (afterTpl.base.cats.find((c) => c.name === '角色').items || []).find((it) => it.title === '沈砚');
  check('秘密 knowIds 正确重映射到模板内新 ID', !!shenAfter && linAfter.item.secrets[0].knowIds.includes(shenAfter.id));
  const outerGeo = (afterTpl.base.cats.find((c) => c.name === '地理环境').items || []).find((it) => it.title === '外港');
  check('新增地理条目 parent 正确重映射到模板内云港 ID (t_g1)', !!outerGeo && outerGeo.parent === 't_g1');
  check('未设 sticky 的条目回写后 sticky 保持 undefined（不污染为 0）', linAfter.item.sticky === undefined);

  // Round 2: 同步后再次 diff 不应因内部 ID 不同误报秘密变化，且无向 role 端点互换不误判新增
  const swappedChat = api.readBase();
  const rc = swappedChat.cats.find((c) => c.name === '人物关系');
  if (rc && rc.items && rc.items.length) {
    const e = rc.items[0];
    const tmpA = e.rel.a, tmpAb = e.rel.ab;
    e.rel.a = e.rel.b; e.rel.b = tmpA;
    e.rel.ab = e.rel.ba; e.rel.ba = tmpAb;
  }
  const diffAfter = api.diffBaseToTemplate(swappedChat, afterTpl.base);
  check('同秘密同知晓人（内部 ID 不同）不误报变更', diffAfter.changedItems.length === 0);
  check('无向 role 关系端点互换不误判为新增关系', diffAfter.addedRels.length === 0);
}

// ============================================================
// 6. Round 2 专项回归：前传合并卷号防碰撞 + saveTextAsFile 源码守卫
// ============================================================
{
  const h = makeHarness();
  const api = bootApi(h);
  const st0 = api.readStory();
  st0.summaries = [api.storySumNorm({ id: 'ex_1', level: 1, seq: 1, text: '已有第一卷。', childIds: [], eventIds: [], legacy: true })];
  api.writeStory(st0);
  const r = api.importChronicleAsPrequel([{ 级别: 1, 卷号: 1, 内容: '新导入的前传卷。' }], true);
  const sums = api.readStory().summaries;
  check('合并导入前传时卷号 1 冲突自动顺延为 2', r.added === 1 && sums.length === 2 && sums[1].seq === 2);

  const f11 = fs.readFileSync('script/src/11-sheets-export.js', 'utf8');
  const f11b = fs.readFileSync('script/src/11b-panel-events.js', 'utf8');
  const f08b = fs.readFileSync('script/src/08b-graph-export.js', 'utf8');
  check('源码守卫：11-sheets-export.js / 11b-panel-events.js 与 08b-graph-export.js 不含 saveTextAsFile', !f11.includes('saveTextAsFile') && !f11b.includes('saveTextAsFile') && !f08b.includes('saveTextAsFile'));
}

done();
