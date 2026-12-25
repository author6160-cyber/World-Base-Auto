import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SLOTS, USER_TOKEN } from '../../src/core/constants.js';
import {
  createChronicleChapter,
  createChronicleEvent,
  createEmptyState,
  createEntity,
  createRelation,
  createThread,
  resolveEntityRef,
} from '../../src/core/schema.js';
import { createFactory1998State } from './fixture-factory1998.mjs';
import { pruneExpiredEntityOneShots, setDirectorNote, setSceneOverride } from '../../src/director/director.js';
import {
  DEFAULT_SCORER_CONFIG,
  matchTermInText,
  scoreEntities,
  stripHiddenTags,
  stripNonStoryBlocks,
} from '../../src/scheduler/scorer.js';
import { expandGraphScores } from '../../src/scheduler/graph-expand.js';
import {
  allocateLodBudget,
  estimateTokens,
  mergeSelectorOverrides,
} from '../../src/scheduler/budget-lod.js';
import {
  BUILTIN_CORE_RULE_PROMPT,
  collectSecretBoundaries,
} from '../../src/scheduler/renderer.js';
import { readMvuSnapshot } from '../../src/scheduler/mvu-bridge.js';
import {
  applyInjectionToHost,
  buildL0CandidateDirectory,
  clearAllInjectionSlots,
  runSchedulePipeline,
} from '../../src/scheduler/injector.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..', '..');

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log('=== [v4] test-scheduler.mjs ===');

test('1. stripHiddenTags prevents <world_edit> and <think> self-triggering', () => {
  const dirty = '<think>要提到秘密组织影阁</think>他喝了口茶。\n<world_edit>\n+ 人物｜老陈｜触发:老陈\n</world_edit>';
  assert.equal(stripHiddenTags(dirty), '他喝了口茶。');

  const unclosed = '夜色沉沉。<world_edit>+ 器物｜铜牌';
  assert.equal(stripHiddenTags(unclosed), '夜色沉沉。');

  const s = createEmptyState();
  const entA = createEntity({ id: 'e_chen', catId: 'cat_char', name: '老陈' });
  const entB = createEntity({ id: 'e_shadow', catId: 'cat_faction', name: '影阁' });
  s.entities[entA.id] = entA;
  s.entities[entB.id] = entB;

  const chat = [{ is_user: false, mes: dirty }];
  const res = scoreEntities(s, chat);
  assert.equal(res.scoresMap.get('e_chen').breakdown.mention, 0, 'world_edit must NOT self-trigger');
  assert.equal(res.scoresMap.get('e_shadow').breakdown.mention, 0, 'think must NOT self-trigger');
});

test('2. case-insensitive match, ASCII word-boundary guard, and CJK alias matching', () => {
  assert.equal(matchTermInText('they are living quietly', 'li').matched, false, '"li" must NOT match "living"');
  assert.equal(matchTermInText('meet li at the dock', 'Li').matched, true, '"Li" matches whole word "li"');
  assert.equal(matchTermInText('doctor-who arrived', 'doctor-who').matched, true);
  assert.equal(matchTermInText('我去找老陈借钱', '老陈').matched, true);
  assert.equal(matchTermInText('我喊了声爸', '爸').weight, 0.75);

  const s = createEmptyState();
  s.entities.e_li = createEntity({ id: 'e_li', catId: 'cat_char', name: 'Li', aliases: ['Agent_X'] });
  s.entities.e_chen = createEntity({ id: 'e_chen', catId: 'cat_char', name: '陈建国', aliases: ['老陈', '爸'] });

  const chat = [{ is_user: true, mes: 'They are living quietly. Call agent_x and 老陈.' }];
  const { scoresMap } = scoreEntities(s, chat);
  assert.ok(scoresMap.get('e_li').matchedTerms.includes('Agent_X'));
  assert.ok(!scoresMap.get('e_li').matchedTerms.includes('Li'));
  assert.ok(scoresMap.get('e_chen').matchedTerms.includes('老陈'));
});

test('3. multi-dimensional scoring hierarchy & round-based heat decay', () => {
  const s = createEmptyState();
  const mk = (id, name, extra = {}) => {
    const e = createEntity({ id, catId: 'cat_char', name, ...extra });
    s.entities[id] = e;
    return e;
  };
  mk('e_pin', '钉选项', { flags: { pinMode: 'always' } });
  mk('e_force', '强入场');
  mk('e_scene', '在场者');
  mk('e_user', '用户提');
  mk('e_ai', 'AI提');
  mk('e_prewarm', '预热项');
  mk('e_heat', '余温项', { heat: { lastMentionFloor: 3, lastSceneFloor: -1 } });

  s.scene.presentEntityIds = ['e_scene'];
  s.scene.predictedNextIds = ['e_prewarm'];

  const chat = [
    { is_user: true, mes: '开局' },
    { is_user: false, mes: '回应0' },
    { is_user: true, mes: '第1轮' },
    { is_user: false, mes: '提到 AI提' }, // idx 3, round 2
    { is_user: true, mes: '去找 用户提' }, // idx 4, latest user
  ];
  s.director = setSceneOverride(s.director, { forcePresentIds: ['e_force'] }, chat);

  const { scoresMap } = scoreEntities(s, chat);
  const sc = (id) => scoresMap.get(id).total;
  assert.ok(sc('e_pin') > sc('e_force'), 'pinned > forcePresent');
  assert.ok(sc('e_force') > sc('e_scene'), 'forcePresent > inScene');
  assert.ok(sc('e_scene') > sc('e_user'), 'inScene > latest user mention');
  assert.ok(sc('e_user') > sc('e_ai'), 'latest user mention > AI mention');
  assert.ok(sc('e_ai') > sc('e_prewarm'), 'AI mention > prewarm');
  assert.ok(sc('e_prewarm') > sc('e_heat'), 'prewarm > heat decay');

  // 轮次计数验证：同一回合内再追加一条 user 消息，deltaRounds 不变（不像 v3 按消息条数衰减）
  const chatSameRound = [
    { is_user: true, mes: 'u0' },
    { is_user: false, mes: 'a0' }, // idx 1, round 1
  ];
  const rA = scoreEntities(s, chatSameRound);
  s.entities.e_heat.heat.lastMentionFloor = 1;
  const d1 = scoreEntities(s, chatSameRound).scoresMap.get('e_heat').breakdown.decay;
  const d2 = scoreEntities(s, [...chatSameRound, { is_user: true, mes: 'u1_no_ai_yet' }]).scoresMap.get('e_heat').breakdown.decay;
  assert.equal(d1, d2, 'adding a user msg within same round must NOT decay heat');
  assert.equal(rA.scoresMap.get('e_heat').breakdown.decay, DEFAULT_SCORER_CONFIG.heatDecayBase);
});

test('4. 1-2 hop graph expansion, hub throttling (<=5 hop-1), and 2-hop L2 cap', () => {
  const s = createEmptyState();
  const hub = createEntity({ id: 'e_hub', catId: 'cat_char', name: '枢纽' });
  s.entities[hub.id] = hub;
  s.scene.presentEntityIds = [hub.id];

  for (let i = 1; i <= 15; i++) {
    const nb = createEntity({ id: `e_n${String(i).padStart(2, '0')}`, catId: 'cat_char', name: `邻居${i}` });
    s.entities[nb.id] = nb;
    const rel = createRelation({ fromId: hub.id, toId: nb.id, labelAB: '熟人', labelBA: '熟人' });
    s.relations[rel.id] = rel;
  }
  const hop2 = createEntity({ id: 'e_hop2', catId: 'cat_char', name: '二跳远亲' });
  s.entities[hop2.id] = hop2;
  s.relations.rel_hop2 = createRelation({ id: 'rel_hop2', fromId: 'e_n01', toId: 'e_hop2', labelAB: '表亲', labelBA: '表亲' });

  const baseScores = scoreEntities(s, []).scoresMap;
  const { scoresMap, edges } = expandGraphScores(s, baseScores);
  const hop1EdgesFromHub = edges.filter((e) => e.hop === 1 && e.fromId === 'e_hub');
  assert.equal(hop1EdgesFromHub.length, 5, 'hub expansion must cap at 5 hop-1 neighbors');

  const hop1Active = Object.keys(s.entities).filter((id) => id.startsWith('e_n') && scoresMap.get(id).breakdown.graph > 0);
  assert.equal(hop1Active.length, 5);
  assert.ok(scoresMap.get('e_hop2').breakdown.graph > 0, '2-hop neighbor receives weak boost');
  assert.ok(scoresMap.get('e_hop2').total <= 55, '2-hop alone must NOT exceed L2 cap');
  assert.notEqual(scoresMap.get('e_hop2').targetLod, 'L2');
});

test('5. hard token budget, graceful L2->L1->L0 downgrade, and idle-bucket overflow borrowing', () => {
  const s = createEmptyState();
  const longText = '这是一段足够长的详细核心人物背景设定用来测试分级降级与硬预算控制。'.repeat(14);
  for (let i = 0; i < 6; i++) {
    const ent = createEntity({
      id: `e_${i}`,
      catId: 'cat_char',
      name: `角色${i}`,
      summary: longText,
      state: { statusText: `状态${i}` },
    });
    s.entities[ent.id] = ent;
  }
  s.scene.presentEntityIds = ['e_0', 'e_1', 'e_2', 'e_3', 'e_4', 'e_5'];

  const scores = scoreEntities(s, []).scoresMap;
  const tight = allocateLodBudget(s, scores, { events: [], chapters: [] }, [], { totalTokens: 600 });
  assert.ok(tight.stats.totalUsed <= 600, `must respect hard budget: ${tight.stats.totalUsed} <= 600`);
  assert.ok(tight.stats.downgradedCount > 0, 'tight budget must downgrade items gracefully instead of all-or-nothing');
  assert.ok(
    tight.selectedEntities.L1.length + tight.selectedEntities.L0.length > 0,
    'downgraded entities should land in L1/L0'
  );

  // 空闲分区借用测试：没有编年史/线索时，archive 可借用空闲预算装下更多高分实体
  const roomy = allocateLodBudget(s, scores, { events: [], chapters: [] }, [], {
    totalTokens: 1600,
    ratios: { archive: 0.2, chronicle: 0.5, threads: 0.2, index: 0.1 },
  });
  assert.ok(roomy.stats.totalUsed <= 1600);
  assert.ok(roomy.stats.byBucket.archive > roomy.stats.limits.archive, 'archive must borrow unused chronicle/threads quota');
});

test('6. Pre-Turn Selector merge promotes l2, drops noise, and NEVER drops pinned or inScene', () => {
  const s = createEmptyState();
  s.entities.e_pin = createEntity({ id: 'e_pin', catId: 'cat_char', name: '钉选', flags: { pinMode: 'next' } });
  s.entities.e_scene = createEntity({ id: 'e_scene', catId: 'cat_char', name: '在场' });
  s.entities.e_cold = createEntity({ id: 'e_cold', catId: 'cat_item', name: '旧信件' });
  s.entities.e_noise = createEntity({ id: 'e_noise', catId: 'cat_item', name: '无关路人' });
  s.scene.presentEntityIds = ['e_scene'];

  const base = scoreEntities(s, []).scoresMap;
  const merged = mergeSelectorOverrides(base, {
    l2: ['e_cold'],
    l1: [],
    drop: ['e_pin', 'e_scene', 'e_noise'],
  });
  assert.equal(merged.get('e_cold').targetLod, 'L2');
  assert.equal(merged.get('e_pin').droppedBySelector, undefined, 'pinned MUST survive selector drop');
  assert.equal(merged.get('e_scene').droppedBySelector, undefined, 'inScene MUST survive selector drop');
  assert.equal(merged.get('e_noise').droppedBySelector, true);
});

test('7. <secret_boundaries> epistemic rendering & omission when no secrets apply', () => {
  const s = createEmptyState();
  const zhou = createEntity({
    id: 'e_zhou',
    catId: 'cat_char',
    name: '老周',
    canon: {
      summary: '老调度',
      secrets: [{ text: '货箱夹层藏有走私底单', knownBy: [USER_TOKEN, 'e_zhou'] }],
    },
  });
  const lin = createEntity({ id: 'e_lin', catId: 'cat_char', name: '林晚' });
  s.entities[zhou.id] = zhou;
  s.entities[lin.id] = lin;
  s.scene.presentEntityIds = ['e_zhou', 'e_lin'];

  const res = runSchedulePipeline(s, []);
  const d1 = res.slots[SLOTS.SCENE_D1];
  assert.ok(d1.includes('<secret_boundaries>'));
  assert.ok(d1.includes('<user>、老周'));
  assert.ok(d1.includes('林晚不知情'));

  // 无秘密场景 -> 不注入 <secret_boundaries>
  const cleanState = createEmptyState();
  cleanState.entities.e_a = createEntity({ id: 'e_a', catId: 'cat_char', name: '阿明' });
  const cleanRes = runSchedulePipeline(cleanState, []);
  assert.ok(!cleanRes.slots[SLOTS.SCENE_D1].includes('<secret_boundaries>'));
  assert.deepEqual(collectSecretBoundaries(cleanState, cleanRes.allocation, ['e_a']), []);
});

test('8. 4-slot Prompt Cache stability & zero-output on empty state', () => {
  const empty = createEmptyState();
  const emptyRes = runSchedulePipeline(empty, []);
  for (const key of Object.values(SLOTS)) {
    assert.equal(emptyRes.slots[key], '', `empty state slot ${key} must be empty`);
  }

  const s = createEmptyState();
  s.entities.e_law = createEntity({
    id: 'e_law',
    catId: 'cat_rules',
    name: '厂里说了算',
    summary: '所有指标由厂办决定。',
    flags: { alwaysOn: true },
  });
  s.entities.e_a = createEntity({ id: 'e_a', catId: 'cat_char', name: '陈建国', summary: '老工人' });
  s.entities.e_b = createEntity({ id: 'e_b', catId: 'cat_char', name: '赵卫东', summary: '厂长' });
  s.chronicle.chapters.push(createChronicleChapter({ id: 'ch1', title: '第一章', summary: '风波初起' }));
  s.chronicle.events.push(createChronicleEvent({ id: 'ev1', floorIndex: 1, title: '夜谈', detail: '谈及名单' }));
  s.threads.th1 = createThread({ id: 'th1', title: '名单去向', detail: '在抽屉里' });

  const turn1 = runSchedulePipeline(s, [{ is_user: true, mes: '我想见陈建国' }]);
  s.entities.e_a.state.statusText = '剧烈咳嗽';
  s.scene.locationName = '细纱车间';
  s.scene.presentEntityIds = ['e_a'];
  const turn2 = runSchedulePipeline(s, [{ is_user: true, mes: '赵卫东来了吗' }]);

  assert.equal(turn1.slots[SLOTS.RULES_TOP], turn2.slots[SLOTS.RULES_TOP], 'wb4_rules_top MUST stay identical across turns');
  assert.ok(turn1.slots[SLOTS.RULES_TOP].includes(BUILTIN_CORE_RULE_PROMPT));
  assert.ok(!turn1.slots[SLOTS.RULES_TOP].includes('<world_edit>'));
  assert.notEqual(turn1.slots[SLOTS.SCENE_D1], turn2.slots[SLOTS.SCENE_D1], 'dynamic d1 slot must reflect state changes');
});

test('9. applyInjectionToHost & clearAllInjectionSlots verify exact pos/depth and scan=false', () => {
  const injected = {};
  const host = {
    getContext: () => ({
      extension_prompt_types: { NONE: -1, IN_PROMPT: 0, IN_CHAT: 1, BEFORE_PROMPT: 2 },
      setExtensionPrompt(key, val, pos, depth, scan) {
        injected[key] = { val, pos, depth, scan };
      },
    }),
  };

  const s = createEmptyState();
  s.entities.e_a = createEntity({ id: 'e_a', catId: 'cat_char', name: '林晚', summary: '记者' });
  s.scene.presentEntityIds = ['e_a'];
  s.director = setDirectorNote(s.director, '让林晚敲门', [{ is_user: true, mes: '我在屋里' }]);
  applyInjectionToHost(host, s, [{ is_user: true, mes: '我在屋里' }]);

  assert.equal(injected[SLOTS.RULES_TOP].pos, 0);
  assert.equal(injected[SLOTS.RULES_TOP].depth, 0);
  assert.equal(injected[SLOTS.RULES_TOP].scan, false);
  assert.equal(injected[SLOTS.CANON_MID].pos, -1);
  assert.equal(injected[SLOTS.CANON_MID].scan, false);
  assert.equal(injected[SLOTS.SCENE_D1].pos, 1);
  assert.equal(injected[SLOTS.SCENE_D1].depth, 1);
  assert.equal(injected[SLOTS.SCENE_D1].scan, false);
  assert.equal(injected[SLOTS.DIRECTOR_D0].pos, 1);
  assert.equal(injected[SLOTS.DIRECTOR_D0].depth, 0);
  assert.equal(injected[SLOTS.DIRECTOR_D0].scan, false);

  clearAllInjectionSlots(host);
  for (const key of Object.values(SLOTS)) {
    assert.equal(injected[key].val, '');
    assert.equal(injected[key].pos, -1);
    assert.equal(injected[key].scan, false);
  }
});

test('10. mvu-bridge: zero reads when disabled, safe read-only access on frozen stat_data when enabled', () => {
  let touchCount = 0;
  const proxyCtx = new Proxy({}, {
    get() {
      touchCount += 1;
      throw new Error('must NOT read ctx when disabled');
    },
  });
  const off = readMvuSnapshot(proxyCtx, { enabled: false });
  assert.equal(off.enabled, false);
  assert.equal(off.detected, false);
  assert.equal(touchCount, 0);

  const frozenStat = Object.freeze({
    $meta: { hidden: true },
    _internal: 'skip',
    HP: 80,
    角色: Object.freeze({ 林晚: Object.freeze({ 好感: 45, 状态: '警惕' }) }),
    fn: () => 1,
  });
  const ctx = {
    chat: [
      { is_user: true, mes: 'hi' },
      { is_user: false, mes: 'hello', swipe_id: 0, variables: [{ stat_data: frozenStat }] },
    ],
  };
  const on = readMvuSnapshot(ctx, { enabled: true });
  assert.equal(on.detected, true);
  assert.equal(on.source, 'message:1:swipe:0');
  assert.ok(on.xmlBlock.includes('<external_mvu_readonly>'));
  assert.ok(on.xmlBlock.includes('HP=80'));
  assert.ok(on.xmlBlock.includes('角色.林晚.好感=45'));
  assert.ok(!on.xmlBlock.includes('hidden'));
  assert.ok(!on.xmlBlock.includes('_internal'));
});

test('11. end-to-end 东北纺织厂1998 + X-Ray simulatedUserInput + L0 directory', () => {
  const state = createFactory1998State();
  const chat = [
    { is_user: true, mes: '下班了，去澡堂冲一把。' },
    { is_user: false, mes: '蒸汽弥漫，你看到门口摆着一排竹牌。' },
  ];

  const normal = runSchedulePipeline(state, chat, { budget: { preset: 'balanced' } });
  const sim = runSchedulePipeline(state, chat, {
    budget: { preset: 'balanced' },
    simulatedUserInput: '老陈的尘肺药费怎么报，找孙秘书问名单吧',
  });

  const chenId = resolveEntityRef(state, '陈建国').entity.id;
  const sunId = resolveEntityRef(state, '孙玉梅').entity.id;
  const normalSun = normal.trace.decisions.find((d) => d.entityId === sunId);
  const simSun = sim.trace.decisions.find((d) => d.entityId === sunId);
  assert.ok(simSun.score > normalSun.score, 'simulatedUserInput must boost 孙玉梅 without mutating chat');
  assert.equal(chat.length, 2, 'chat array must remain untouched');
  assert.ok(sim.trace.decisions.find((d) => d.entityId === chenId).score > 0);
  assert.ok(sim.stats.budget.totalUsed <= 4000);

  const dir = buildL0CandidateDirectory(state, scoreEntities(state, chat).scoresMap, 800);
  assert.ok(dir.items.length > 0);
  assert.ok(dir.tokens <= 800);
  assert.ok(estimateTokens(dir.text) <= 800);
});

test('12. v4.3.3: alwaysOn character injects full L2 + all relations + secrets in IN_CHAT d1; idle budget upgrades unmentioned characters', () => {
  const s = createEmptyState();
  const lin = createEntity({
    id: 'ent_lin',
    catId: 'cat_char',
    name: '林洋',
    summary: '冷静敏锐的私家侦探，擅长心理分析。',
    state: { statusText: '警觉', locationText: '事务所' },
    canon: {
      summary: '冷静敏锐的私家侦探，擅长心理分析。',
      secrets: [{ text: '暗中保存着失踪案底片', knownBy: ['ent_lin'] }],
    },
    flags: { alwaysOn: true },
  });
  s.entities[lin.id] = lin;
  // 创建 10 条关系，确认 L2 不再在 8 条处截断
  for (let i = 1; i <= 10; i++) {
    const npc = createEntity({ id: `ent_npc_${i}`, catId: 'cat_char', name: `联系人${i}`, summary: `角色${i}背景设定` });
    s.entities[npc.id] = npc;
    const rel = createRelation({ fromId: lin.id, toId: npc.id, labelAB: '熟人', labelBA: '委托人' });
    s.relations[rel.id] = rel;
  }

  const res = runSchedulePipeline(s, [], { budget: { preset: 'balanced' } });
  const rulesTop = res.slots[SLOTS.RULES_TOP];
  const sceneD1 = res.slots[SLOTS.SCENE_D1];

  // 非规则类的常驻角色不得被剥离到 wb4_rules_top（会丢失状态、关系和秘密）
  assert.ok(!rulesTop.includes('林洋'), 'alwaysOn character must NOT be stripped into <world_laws>');
  assert.ok(sceneD1.includes('冷静敏锐的私家侦探'), 'alwaysOn character persona must be in IN_CHAT d1');
  assert.ok(sceneD1.includes('警觉'), 'alwaysOn character state must be in IN_CHAT d1');
  assert.ok(sceneD1.includes('联系人10'), 'L2 relations must not truncate at 8');
  assert.ok(sceneD1.includes('<secret_boundaries>') && sceneD1.includes('失踪案底片'), 'alwaysOn character secrets must be in <secret_boundaries>');

  // 普通未提及角色在预算富余时应自动升档为 L2，而不是只剩 L0 裸名
  const s2 = createEmptyState();
  s2.entities.e_a = createEntity({ id: 'e_a', catId: 'cat_char', name: '苏晚', summary: '性格外冷内热的法医，对旧案十分执着。' });
  s2.entities.e_b = createEntity({ id: 'e_b', catId: 'cat_char', name: '周明', summary: '老刑警，苏晚的师父。' });
  const r = createRelation({ fromId: 'e_a', toId: 'e_b', labelAB: '徒弟', labelBA: '师父' });
  s2.relations[r.id] = r;

  const res2 = runSchedulePipeline(s2, [], { budget: { preset: 'balanced' } });
  const suDec = res2.trace.decisions.find((d) => d.entityId === 'e_a');
  assert.equal(suDec.finalLod, 'L2', 'unmentioned character should auto-upgrade to L2 when budget is ample');
  assert.ok(res2.slots[SLOTS.SCENE_D1].includes('性格外冷内热的法医'));
  assert.ok(res2.slots[SLOTS.SCENE_D1].includes('师父'));
});

test('13. v4.3.3: protagonist speaker retention, AI mention L2 threshold, v3.2 adherence laws & clean preview text', () => {
  const s = createEmptyState();
  s.entities.e_lin = createEntity({
    id: 'e_lin',
    catId: 'cat_char',
    name: '林洋',
    summary: '主角设定：冷静沉着的调查员。'.repeat(6),
  });
  for (let i = 1; i <= 12; i++) {
    s.entities[`e_npc_${i}`] = createEntity({
      id: `e_npc_${i}`,
      catId: 'cat_char',
      name: `路人${i}`,
      summary: `无关路人${i}的冗长背景描述。`.repeat(10),
    });
  }
  s.entities.e_ai_ref = createEntity({
    id: 'e_ai_ref',
    catId: 'cat_char',
    name: '沈砚',
    summary: '神秘的古书修复师，掌握关键线索。',
  });

  const chat = [
    { is_user: false, mes: '沈砚在电话里留下一句暗号。' },
    { is_user: true, mes: '我推门走进房间。' },
  ];
  const scored = scoreEntities(s, chat, { activeSpeakerNames: ['林洋'] }).scoresMap;
  assert.equal(scored.get('e_lin').breakdown.protagonist, DEFAULT_SCORER_CONFIG.protagonistScore);
  assert.equal(scored.get('e_lin').targetLod, 'L2');
  assert.equal(scored.get('e_ai_ref').breakdown.mention, DEFAULT_SCORER_CONFIG.aiMentionScore);
  assert.equal(scored.get('e_ai_ref').targetLod, 'L2', 'AI-only mention must hit L2 threshold');

  const res = runSchedulePipeline(s, chat, {
    activeSpeakerNames: ['林洋'],
    budget: { totalTokens: 1200 },
  });
  const linDec = res.trace.decisions.find((d) => d.entityId === 'e_lin');
  assert.equal(linDec.finalLod, 'L2', 'protagonist must keep L2 even under tight budget with large cast');
  assert.equal(linDec.reason, 'protagonist');
  assert.ok(BUILTIN_CORE_RULE_PROMPT.includes('基底即事实'));
  assert.ok(BUILTIN_CORE_RULE_PROMPT.includes('设定优先于既有剧情'));
  assert.ok(res.slots[SLOTS.SCENE_D1].includes('【最高铁律】'));
  for (const jargon of ['IN_CHAT d1', 'IN_CHAT d0', 'IN_PROMPT', 'BEFORE_PROMPT', '[L2 完整]', '[L1 摘要]', '[L0 已知存在]']) {
    assert.ok(!res.trace.fullPreviewText.includes(jargon), `fullPreviewText must NOT leak jargon: ${jargon}`);
  }
});

test('14. v4.3.5: stripNonStoryBlocks removes <draft>/CoT/style/prefill-orphan tags without harming prose or status <details>', () => {
  const sample = [
    '<Draft>三个小公子发来消息</Draft>',
    '<think>推理老陈在这里</think>',
    '<cot>分析剧情节奏</cot>',
    '<plan>第一步开门</plan>',
    '<草稿>中文草稿影阁</草稿>',
    '<思考>中文思考</思考>',
    '<details><summary>剧情草稿与自检</summary>这里写着未发生的安排</details>',
    '<details><summary>当前状态栏</summary>体力：80</details>',
    '<style>.card{color:red}</style>',
    '<script>alert(1)</script>',
    '<svg><circle r="5"/></svg>',
    '<!-- hidden comment -->',
    '她打开《旧书店档案》，轻轻推门走入。',
  ].join('\n');
  const cleaned = stripNonStoryBlocks(sample);
  for (const bad of ['三个小公子', '推理老陈', '分析剧情', '第一步开门', '中文草稿', '中文思考', '未发生的安排', '.card{color:red}', 'alert(1)', '<circle', 'hidden comment']) {
    assert.ok(!cleaned.includes(bad), `should strip ${bad}, got: ${cleaned}`);
  }
  assert.ok(cleaned.includes('《旧书店档案》'), 'must preserve Chinese book title marks');
  assert.ok(cleaned.includes('当前状态栏') && cleaned.includes('体力：80'), 'must preserve non-CoT <details>');
  assert.ok(cleaned.includes('轻轻推门走入。'), 'must preserve prose');

  // Prefill 孤立闭合标签：开头只有草稿内容 + </draft> + 足够长正文
  const prefillOrphan = '这是预设预填里留下的草稿内容\n</draft>\n午后的阳光透过玻璃洒在书桌上，姚曦合上笔记本起身下楼。';
  const orphanClean = stripNonStoryBlocks(prefillOrphan);
  assert.ok(!orphanClean.includes('预填里留下的草稿'), 'must strip prefill orphan draft');
  assert.ok(orphanClean.includes('午后的阳光透过玻璃洒在书桌上'), 'must keep prose after orphan closing tag');

  // 未闭合开标签在消息开头且后接正文时，只剔除孤立标签本身，不清空整段正文
  const unclosedLead = '<draft>姚曦走进地下车库，见到了等候多时的司机。';
  assert.ok(stripNonStoryBlocks(unclosedLead).includes('姚曦走进地下车库'), 'unclosed leading <draft> must not wipe prose');

  // scoreEntities 不得被 <draft> 内的角色名误触发
  const s = createEmptyState();
  s.entities.e_ghost = createEntity({ id: 'e_ghost', catId: 'cat_char', name: '影阁杀手' });
  const sc = scoreEntities(s, [{ is_user: false, mes: '<draft>考虑要不要让影阁杀手出场</draft>她只是安静地喝茶。' }]).scoresMap;
  assert.equal(sc.get('e_ghost').breakdown.mention, 0, '<draft> mention must not trigger entity scoring');
});

test('15. v4.4: entity pinMode/muteMode next auto-expires via isOneShotAlive and pruneExpiredEntityOneShots', () => {
  // 设在 1 条 AI 消息（开场白）之后，玩家即将发送第 1 轮消息
  const chatPre = [
    { is_user: false, mes: '开场白' },
    { is_user: true, mes: '你好' },
  ];
  const s = createEmptyState();
  s.entities.e_pin = createEntity({
    id: 'e_pin',
    catId: 'cat_char',
    name: '临时钉选角色',
    flags: { pinMode: 'next', pinNextAt: 1 },
  });
  s.entities.e_mute = createEntity({
    id: 'e_mute',
    catId: 'cat_char',
    name: '临时静音角色',
    flags: { muteMode: 'next', muteNextAt: 1 },
  });
  s.entities.e_legacy = createEntity({
    id: 'e_legacy',
    catId: 'cat_char',
    name: '旧存档钉选',
    flags: { pinMode: 'next' }, // pinNextAt = -1
  });

  // 1) 待生成（depth=1）：均生效
  const sc1 = scoreEntities(s, chatPre);
  assert.equal(sc1.scoresMap.get('e_pin').pinned, true);
  assert.ok(sc1.excluded.some((x) => x.entityId === 'e_mute' && x.reason === 'muted'));
  assert.equal(sc1.scoresMap.get('e_legacy').pinned, true);

  // 2) AI 回复落地（depth=2, lastMsgIsAI=true）：支持 swipe / 重生成期间继续保活
  const chatAfterAi = [
    ...chatPre,
    { is_user: false, mes: 'AI 回复 1' },
  ];
  const sc2 = scoreEntities(s, chatAfterAi);
  assert.equal(sc2.scoresMap.get('e_pin').pinned, true, 'pinMode=next must stay alive after AI reply for swipe/regen');
  assert.ok(sc2.excluded.some((x) => x.entityId === 'e_mute' && x.reason === 'muted'));
  assert.equal(pruneExpiredEntityOneShots(s, chatAfterAi), true, 'legacy pinNextAt=-1 should anchor to depth 2');
  assert.equal(s.entities.e_legacy.flags.pinNextAt, 2);
  assert.equal(s.entities.e_pin.flags.pinMode, 'next', 'anchored pinMode=next must remain alive during AI reply window');

  // 3) 玩家发出下一条消息（depth=2, lastMsgIsAI=false）：pinNextAt=1 已过期，自动回退为 none！
  const chatNextUser = [
    ...chatAfterAi,
    { is_user: true, mes: '下一轮发言' },
  ];
  const sc3 = scoreEntities(s, chatNextUser);
  assert.equal(sc3.scoresMap.get('e_pin').pinned, false, 'expired pinMode=next must stop pinning in scorer');
  assert.ok(!sc3.excluded.some((x) => x.entityId === 'e_mute'), 'expired muteMode=next must stop muting in scorer');
  assert.equal(sc3.scoresMap.get('e_legacy').pinned, true, 'legacy anchored at depth=2 stays active for this turn');

  assert.equal(pruneExpiredEntityOneShots(s, chatNextUser), true);
  assert.equal(s.entities.e_pin.flags.pinMode, 'none');
  assert.equal(s.entities.e_pin.flags.pinNextAt, -1);
  assert.equal(s.entities.e_mute.flags.muteMode, 'none');
  assert.equal(s.entities.e_mute.flags.muteNextAt, -1);
  assert.equal(s.entities.e_legacy.flags.pinMode, 'next');

  // 再过一轮 AI 回复 + 用户发言，legacy 同样回退
  const chatTurn3 = [...chatNextUser, { is_user: false, mes: 'AI 回复 2' }, { is_user: true, mes: '第三轮' }];
  assert.equal(pruneExpiredEntityOneShots(s, chatTurn3), true);
  assert.equal(s.entities.e_legacy.flags.pinMode, 'none');
  assert.equal(s.entities.e_legacy.flags.pinNextAt, -1);
});

console.log(`ALL PASSED (${passed} tests)`);
