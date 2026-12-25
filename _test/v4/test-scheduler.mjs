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
  createSettingGoal,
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

console.log('=== [v5] test-scheduler.mjs ===');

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

  const { scoresMap } = scoreEntities(s, chat, { useLegacyScene: true });
  const sc = (id) => scoresMap.get(id).total;
  assert.ok(sc('e_pin') > sc('e_force'), 'pinned > forcePresent');
  assert.ok(sc('e_force') > sc('e_scene'), 'forcePresent > inScene');
  assert.ok(sc('e_scene') > sc('e_user'), 'inScene > latest user mention');
  assert.ok(sc('e_user') > sc('e_ai'), 'latest user mention > AI mention');
  assert.ok(sc('e_ai') > sc('e_prewarm'), 'AI mention > prewarm');
  assert.ok(sc('e_prewarm') > sc('e_heat'), 'prewarm > heat decay');

  // 默认 v5.0.0 不再依赖废弃的 scene.presentEntityIds / predictedNextIds
  const defaultScores = scoreEntities(s, chat).scoresMap;
  assert.equal(defaultScores.get('e_scene').inScene, false, 'useLegacyScene=false must ignore legacy scene.presentEntityIds');

  // 轮次计数验证：同一回合内再追加一条 user 消息，deltaRounds 不变（不像 v3 按消息条数衰减）
  const chatSameRound = [
    { is_user: true, mes: 'u0' },
    { is_user: false, mes: 'a0' }, // idx 1, round 1
  ];
  const rA = scoreEntities(s, chatSameRound, { useLegacyScene: true });
  s.entities.e_heat.heat.lastMentionFloor = 1;
  const d1 = scoreEntities(s, chatSameRound, { useLegacyScene: true }).scoresMap.get('e_heat').breakdown.decay;
  const d2 = scoreEntities(s, [...chatSameRound, { is_user: true, mes: 'u1_no_ai_yet' }], { useLegacyScene: true }).scoresMap.get('e_heat').breakdown.decay;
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

  const baseScores = scoreEntities(s, [], { useLegacyScene: true }).scoresMap;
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

  const scores = scoreEntities(s, [], { useLegacyScene: true }).scoresMap;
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

test('6. mergeSelectorOverrides helper remains backward-compatible and never drops pinned or inScene', () => {
  const s = createEmptyState();
  s.entities.e_pin = createEntity({ id: 'e_pin', catId: 'cat_char', name: '钉选', flags: { pinMode: 'next' } });
  s.entities.e_scene = createEntity({ id: 'e_scene', catId: 'cat_char', name: '在场' });
  s.entities.e_cold = createEntity({ id: 'e_cold', catId: 'cat_item', name: '旧信件' });
  s.entities.e_noise = createEntity({ id: 'e_noise', catId: 'cat_item', name: '无关路人' });
  s.scene.presentEntityIds = ['e_scene'];

  const base = scoreEntities(s, [], { useLegacyScene: true }).scoresMap;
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

  const res = runSchedulePipeline(s, [], { useLegacyScene: true });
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

test('8. v5.0.2: Option A empty start, Prompt Cache stability, no <scene_now>, and <world_edit_rule> at IN_CHAT d0', () => {
  const empty = createEmptyState();
  // Option A: mainApiAutoEdit=true (default) injects core rules + static <world_edit> protocol + d0 <world_edit_rule>
  const emptyOn = runSchedulePipeline(empty, [], { mainApiAutoEdit: true });
  assert.ok(emptyOn.slots[SLOTS.RULES_TOP].includes(BUILTIN_CORE_RULE_PROMPT));
  assert.ok(emptyOn.slots[SLOTS.RULES_TOP].includes('<world_edit>'));
  assert.equal(emptyOn.slots[SLOTS.CANON_MID], '');
  assert.equal(emptyOn.slots[SLOTS.SCENE_D1], '');
  assert.ok(emptyOn.slots[SLOTS.DIRECTOR_D0].includes('<world_edit_rule>'));
  assert.ok(emptyOn.slots[SLOTS.DIRECTOR_D0].includes('<world_edit>'));

  // Option A off: 0-char injection on empty state
  const emptyOff = runSchedulePipeline(empty, [], { mainApiAutoEdit: false });
  for (const key of Object.values(SLOTS)) {
    assert.equal(emptyOff.slots[key], '', `empty state slot ${key} must be empty when mainApiAutoEdit=false`);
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
  assert.ok(turn1.slots[SLOTS.RULES_TOP].includes('<world_edit>'), 'static <world_edit> protocol must live in wb4_rules_top');
  assert.ok(!turn2.slots[SLOTS.SCENE_D1].includes('<scene_now>'), '<scene_now> must NOT be injected in v5.0.2');
  assert.ok(!turn1.slots[SLOTS.SCENE_D1].includes('<world_edit_rule>'), '<world_edit_rule> moved to wb4_director_d0');
  assert.ok(turn1.slots[SLOTS.DIRECTOR_D0].includes('<world_edit_rule>'));
  assert.notEqual(turn1.slots[SLOTS.SCENE_D1], turn2.slots[SLOTS.SCENE_D1], 'dynamic d1 slot must reflect changes');
});

test('9. applyInjectionToHost & clearAllInjectionSlots verify exact pos/depth, d0 coexistence, and scan=false', () => {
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
  s.entities.e_a = createEntity({
    id: 'e_a',
    catId: 'cat_char',
    name: '林晚',
    summary: '记者',
    state: {
      locationText: '旧书店',
      inventory: ['怀表', '钢笔'],
      fields: { location: '旧书店', holding: '怀表, 钢笔', mood: '冷静' },
    },
  });
  s.scene.presentEntityIds = ['e_a'];
  s.director = setDirectorNote(s.director, '让林晚敲门', [{ is_user: true, mes: '我在屋里' }]);
  applyInjectionToHost(host, s, [{ is_user: true, mes: '我在屋里' }], { useLegacyScene: true });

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
  const d0Val = injected[SLOTS.DIRECTOR_D0].val;
  assert.ok(d0Val.includes('<director_note>') && d0Val.includes('<world_edit_rule>'));
  assert.ok(d0Val.indexOf('<director_note>') < d0Val.indexOf('<world_edit_rule>'), '<director_note> must precede <world_edit_rule>');
  // formatStateLine must deduplicate fields.location and fields.holding when matching locationText / inventory
  const d1Val = injected[SLOTS.SCENE_D1].val;
  assert.equal((d1Val.match(/位置=旧书店/g) || []).length, 1, 'duplicate fields.location must be omitted');
  assert.ok(!d1Val.includes('随身物品='), 'duplicate fields.holding must be omitted when covered by inventory');
  assert.ok(d1Val.includes('情绪=冷静'), 'distinct mood field must still render');

  clearAllInjectionSlots(host);
  for (const key of Object.values(SLOTS)) {
    assert.equal(injected[key].val, '');
    assert.equal(injected[key].pos, -1);
    assert.equal(injected[key].scan, false);
  }
});

test('10. end-to-end 东北纺织厂1998 + X-Ray simulatedUserInput + L0 directory', () => {
  const state = createFactory1998State();
  const chat = [
    { is_user: true, mes: '下班了，去澡堂冲一把。' },
    { is_user: false, mes: '蒸汽弥漫，你看到门口摆着一排竹牌。' },
  ];

  const normal = runSchedulePipeline(state, chat, { budget: { preset: 'balanced' }, useLegacyScene: true });
  const sim = runSchedulePipeline(state, chat, {
    budget: { preset: 'balanced' },
    simulatedUserInput: '老陈的尘肺药费怎么报，找孙秘书问名单吧',
    useLegacyScene: true,
  });

  const chenId = resolveEntityRef(state, '陈建国').entity.id;
  const sunId = resolveEntityRef(state, '孙玉梅').entity.id;
  const normalSun = normal.trace.decisions.find((d) => d.entityId === sunId);
  const simSun = sim.trace.decisions.find((d) => d.entityId === sunId);
  assert.ok(simSun.score > normalSun.score, 'simulatedUserInput must boost 孙玉梅 without mutating chat');
  assert.equal(chat.length, 2, 'chat array must remain untouched');
  assert.ok(sim.trace.decisions.find((d) => d.entityId === chenId).score > 0);
  assert.ok(sim.stats.budget.totalUsed <= 4000);
  assert.equal(sim.trace.selectorMode, 'local');

  const dir = buildL0CandidateDirectory(state, scoreEntities(state, chat, { useLegacyScene: true }).scoresMap, 800);
  assert.ok(dir.items.length > 0);
  assert.ok(dir.tokens <= 800);
  assert.ok(estimateTokens(dir.text) <= 800);
});

test('11. alwaysOn character injects full L2 + all relations + secrets in IN_CHAT d1; idle budget upgrades unmentioned characters to L1', () => {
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
  for (let i = 1; i <= 10; i++) {
    const npc = createEntity({ id: `ent_npc_${i}`, catId: 'cat_char', name: `联系人${i}`, summary: `角色${i}背景设定` });
    s.entities[npc.id] = npc;
    const rel = createRelation({ fromId: lin.id, toId: npc.id, labelAB: '熟人', labelBA: '委托人' });
    s.relations[rel.id] = rel;
  }

  const res = runSchedulePipeline(s, [], { budget: { preset: 'balanced' } });
  const rulesTop = res.slots[SLOTS.RULES_TOP];
  const sceneD1 = res.slots[SLOTS.SCENE_D1];

  assert.ok(!rulesTop.includes('林洋'), 'alwaysOn character must NOT be stripped into <world_laws>');
  assert.ok(sceneD1.includes('冷静敏锐的私家侦探'), 'alwaysOn character persona must be in IN_CHAT d1');
  assert.ok(sceneD1.includes('警觉'), 'alwaysOn character state must be in IN_CHAT d1');
  assert.ok(sceneD1.includes('联系人10'), 'L2 relations must not truncate at 8');
  assert.ok(sceneD1.includes('<secret_boundaries>') && sceneD1.includes('失踪案底片'), 'alwaysOn character secrets must be in <secret_boundaries>');

  const s2 = createEmptyState();
  s2.entities.e_a = createEntity({ id: 'e_a', catId: 'cat_char', name: '苏晚', summary: '性格外冷内热的法医，对旧案十分执着。' });
  s2.entities.e_b = createEntity({ id: 'e_b', catId: 'cat_char', name: '周明', summary: '老刑警，苏晚的师父。' });
  const r = createRelation({ fromId: 'e_a', toId: 'e_b', labelAB: '徒弟', labelBA: '师父' });
  s2.relations[r.id] = r;

  const res2 = runSchedulePipeline(s2, [], { budget: { preset: 'balanced' } });
  const suDec = res2.trace.decisions.find((d) => d.entityId === 'e_a');
  assert.equal(suDec.finalLod, 'L1', 'unmentioned character on empty scene should gently land in L1 background, NOT L2');
  assert.ok(res2.slots[SLOTS.CANON_MID].includes('性格外冷内热的法医'), 'L1 background persona should be in CANON_MID');
  assert.ok(res2.slots[SLOTS.CANON_MID].includes('师父'), 'L1 background relation should be in CANON_MID');
  assert.ok(!res2.slots[SLOTS.SCENE_D1].includes('性格外冷内热的法医'), 'unmentioned off-scene character must NOT be forced into IN_CHAT d1');
});

test('12. protagonist speaker retention, AI mention L2 threshold, v3.2 adherence laws & clean preview text', () => {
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

test('13. stripNonStoryBlocks removes <draft>/CoT/style/prefill-orphan tags without harming prose or status <details>', () => {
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

  const prefillOrphan = '这是预设预填里留下的草稿内容\n</draft>\n午后的阳光透过玻璃洒在书桌上，姚曦合上笔记本起身下楼。';
  const orphanClean = stripNonStoryBlocks(prefillOrphan);
  assert.ok(!orphanClean.includes('预填里留下的草稿'), 'must strip prefill orphan draft');
  assert.ok(orphanClean.includes('午后的阳光透过玻璃洒在书桌上'), 'must keep prose after orphan closing tag');

  const unclosedLead = '<draft>姚曦走进地下车库，见到了等候多时的司机。';
  assert.ok(stripNonStoryBlocks(unclosedLead).includes('姚曦走进地下车库'), 'unclosed leading <draft> must not wipe prose');

  const s = createEmptyState();
  s.entities.e_ghost = createEntity({ id: 'e_ghost', catId: 'cat_char', name: '影阁杀手' });
  const sc = scoreEntities(s, [{ is_user: false, mes: '<draft>考虑要不要让影阁杀手出场</draft>她只是安静地喝茶。' }]).scoresMap;
  assert.equal(sc.get('e_ghost').breakdown.mention, 0, '<draft> mention must not trigger entity scoring');
});

test('14. entity pinMode/muteMode next auto-expires via isOneShotAlive and pruneExpiredEntityOneShots', () => {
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
    flags: { pinMode: 'next' },
  });

  const sc1 = scoreEntities(s, chatPre);
  assert.equal(sc1.scoresMap.get('e_pin').pinned, true);
  assert.ok(sc1.excluded.some((x) => x.entityId === 'e_mute' && x.reason === 'muted'));
  assert.equal(sc1.scoresMap.get('e_legacy').pinned, true);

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

  const chatTurn3 = [...chatNextUser, { is_user: false, mes: 'AI 回复 2' }, { is_user: true, mes: '第三轮' }];
  assert.equal(pruneExpiredEntityOneShots(s, chatTurn3), true);
  assert.equal(s.entities.e_legacy.flags.pinMode, 'none');
  assert.equal(s.entities.e_legacy.flags.pinNextAt, -1);
});

test('15. anti-shoehorning rules, IN_CHAT d1 vs BEFORE_PROMPT separation, 1-hop L1 cap, tag weight cap, <setting_goal> & off-scene secret isolation', () => {
  for (const phrase of ['是本来如此，不是刚刚变动', '静默底色', '禁止顺嘴提一嘴', '只管「不主动硬塞无关设定」，管不着', '露钩子']) {
    assert.ok(BUILTIN_CORE_RULE_PROMPT.includes(phrase), `BUILTIN_CORE_RULE_PROMPT missing phrase: ${phrase}`);
  }

  const factory = createFactory1998State();
  const facChat = [
    { is_user: true, mes: '下班了，去澡堂冲一把。' },
    { is_user: false, mes: '蒸汽弥漫，你看到门口摆着一排竹牌。' },
  ];
  const facRes = runSchedulePipeline(factory, facChat, { budget: { preset: 'balanced' }, useLegacyScene: true });
  const d1 = facRes.slots[SLOTS.SCENE_D1];
  const mid = facRes.slots[SLOTS.CANON_MID];
  assert.ok(d1.includes('【最高铁律】') && d1.includes('静默底色，非必提清单') && d1.includes('留白不提'));
  assert.ok(d1.includes('老机修工，患尘肺多年'), 'in-scene 陈建国 must stay in d1');
  for (const offName of ['孙玉梅', '林晚', '机修班']) {
    const dec = facRes.trace.decisions.find((d) => d.name === offName);
    assert.equal(dec.finalLod, 'L1', `1-hop off-scene neighbor ${offName} must stay at L1, got ${dec.finalLod}`);
    assert.ok(mid.includes(offName), `${offName} must render in BEFORE_PROMPT canon_mid`);
  }
  assert.ok(!d1.includes('手里攥着下岗名单'), 'off-scene 孙玉梅 persona must NOT be in d1');
  assert.ok(!d1.includes('年轻纺织女工'), 'off-scene 林晚 persona must NOT be in d1');
  for (const coldName of ['旧仓库钥匙', '1995年原料仓火情']) {
    const dec = facRes.trace.decisions.find((d) => d.name === coldName);
    assert.equal(dec.finalLod, 'L0', `cold score=0 entity ${coldName} must stay at L0`);
    assert.ok(mid.includes('<world_index>') && mid.includes(coldName));
    assert.ok(!d1.includes(coldName), `cold entity ${coldName} must NOT enter d1`);
  }

  const hubState = createEmptyState();
  hubState.entities.e_hub = createEntity({ id: 'e_hub', catId: 'cat_char', name: '主角甲', summary: '在场核心。' });
  hubState.entities.e_nb = createEntity({ id: 'e_nb', catId: 'cat_char', name: '老友乙', summary: '远在省城的旧友。' });
  hubState.relations.r1 = createRelation({ fromId: 'e_hub', toId: 'e_nb', labelAB: '好友', labelBA: '好友' });
  hubState.scene.presentEntityIds = ['e_hub'];
  const hubChat = [{ is_user: true, mes: '主角甲走进院子。' }];
  const expanded = expandGraphScores(hubState, scoreEntities(hubState, hubChat, { useLegacyScene: true }).scoresMap).scoresMap;
  assert.ok(expanded.get('e_nb').total <= 58, `1-hop graph-only score must cap <= 58, got ${expanded.get('e_nb').total}`);
  assert.equal(expanded.get('e_nb').targetLod, 'L1');
  const hubRes = runSchedulePipeline(hubState, hubChat, { budget: { preset: 'balanced' }, useLegacyScene: true });
  assert.ok(!hubRes.slots[SLOTS.SCENE_D1].includes('远在省城的旧友'));
  assert.ok(hubRes.slots[SLOTS.CANON_MID].includes('远在省城的旧友'));

  const tagState = createEmptyState();
  tagState.entities.e_tag = createEntity({ id: 'e_tag', catId: 'cat_char', name: '周医生', tags: ['医生'], summary: '城南医院内科大夫。' });
  tagState.entities.e_direct = createEntity({ id: 'e_direct', catId: 'cat_char', name: '林晚', aliases: ['阿晚'], summary: '直接点名的调查记者。' });
  const tagChat = [{ is_user: true, mes: '我想先找医生看看，顺便联系阿晚。' }];
  const tagScores = scoreEntities(tagState, tagChat).scoresMap;
  assert.ok(tagScores.get('e_tag').total < 60 && tagScores.get('e_tag').total >= 30, `tag-only score should land in L1, got ${tagScores.get('e_tag').total}`);
  assert.equal(tagScores.get('e_tag').targetLod, 'L1');
  assert.equal(tagScores.get('e_direct').targetLod, 'L2');
  const tagRes = runSchedulePipeline(tagState, tagChat, { budget: { preset: 'balanced' } });
  assert.ok(tagRes.slots[SLOTS.SCENE_D1].includes('直接点名的调查记者'));
  assert.ok(!tagRes.slots[SLOTS.SCENE_D1].includes('城南医院内科大夫'));
  assert.ok(tagRes.slots[SLOTS.CANON_MID].includes('城南医院内科大夫'));

  // chronicle / active_threads / <setting_goal> 均落在 CANON_MID；已解决线索不主动注入；不在场角色秘密不进 d1
  const bgState = createEmptyState();
  bgState.entities.e_on = createEntity({
    id: 'e_on', catId: 'cat_char', name: '沈砚',
    canon: { summary: '在场掌柜。', secrets: [{ text: '柜台下有暗门', knownBy: ['e_on'] }] },
  });
  bgState.entities.e_off = createEntity({
    id: 'e_off', catId: 'cat_char', name: '陆远舟',
    canon: { summary: '不在场航运商。', secrets: [{ text: '藏有海外账户', knownBy: ['e_off'] }] },
  });
  bgState.relations.r_on_off = createRelation({ fromId: 'e_on', toId: 'e_off', labelAB: '熟人', labelBA: '熟人' });
  bgState.scene.presentEntityIds = ['e_on'];
  bgState.chronicle.events.push(createChronicleEvent({
    id: 'ev_1', floorIndex: 1, title: '旧案复查', detail: '翻出陈年档案。', participantIds: ['e_off'],
  }));
  bgState.threads.th_act = createThread({ id: 'th_act', kind: 'mystery', title: '失踪的船票', detail: '去向不明', status: 'active', relatedEntityIds: ['e_off'] });
  bgState.threads.th_res = createThread({ id: 'th_res', kind: 'clue', title: '早已查清的旧账', detail: '已结案', status: 'resolved', relatedEntityIds: ['e_off'] });
  bgState.goals.g1 = createSettingGoal({ id: 'g1', kind: 'auto', text: '逐步拓展城北商帮', on: true, done: false });

  const bgRes = runSchedulePipeline(bgState, [{ is_user: true, mes: '沈砚，给我泡壶茶。' }], { budget: { preset: 'balanced' }, useLegacyScene: true });
  const bgD1 = bgRes.slots[SLOTS.SCENE_D1];
  const bgD0 = bgRes.slots[SLOTS.DIRECTOR_D0];
  const bgMid = bgRes.slots[SLOTS.CANON_MID];
  assert.ok(bgMid.includes('<chronicle>') && bgMid.includes('旧案复查'));
  assert.ok(bgMid.includes('<active_threads>') && bgMid.includes('失踪的船票'));
  assert.ok(!bgMid.includes('早已查清的旧账'), 'unmentioned resolved thread must be skipped');
  assert.ok(bgMid.includes('<setting_goal>') && bgMid.includes('逐步拓展城北商帮'));
  assert.ok(!bgD1.includes('<chronicle>') && !bgD1.includes('<active_threads>') && !bgD1.includes('逐步拓展城北商帮'), 'goal text and chronicle must stay out of d1');
  assert.ok(!bgD1.includes('<world_edit_rule>'), '<world_edit_rule> must live in DIRECTOR_D0');
  assert.ok(bgD0.includes('<world_edit_rule>') && bgD0.includes('最多 3 条新增'));
  assert.ok(bgD0.includes('<world_edit>') && bgD0.includes('逐步拓展城北商帮'), 'DIRECTOR_D0 must include copyable example and active goal checklist');
  assert.ok(bgD1.includes('柜台下有暗门'), 'in-scene character secret must stay in d1');
  assert.ok(!bgD1.includes('藏有海外账户'), 'off-scene character secret must NOT enter d1');
});

test('16. rule 5 example & rule 8 special-system yield, multi-relation aggregation, single-side dedup & dangling filter', () => {
  assert.ok(BUILTIN_CORE_RULE_PROMPT.includes('对方是女儿，本方是父亲'));
  assert.ok(BUILTIN_CORE_RULE_PROMPT.includes('特殊干预优先') && BUILTIN_CORE_RULE_PROMPT.includes('<special_system>'));

  const s = createEmptyState();
  s.entities.e_a = createEntity({ id: 'e_a', catId: 'cat_char', name: '沈砚', summary: '在场核心A。' });
  s.entities.e_b = createEntity({ id: 'e_b', catId: 'cat_char', name: '林晚', summary: '在场核心B。' });
  s.entities.e_c = createEntity({ id: 'e_c', catId: 'cat_char', name: '陆远舟', summary: '后台一跳邻居C。' });
  s.relations.r_ab1 = createRelation({ id: 'r_ab1', fromId: 'e_a', toId: 'e_b', labelAB: '同学', labelBA: '同学' });
  s.relations.r_ab2 = createRelation({ id: 'r_ab2', fromId: 'e_a', toId: 'e_b', labelAB: '恋人', labelBA: '恋人' });
  s.relations.r_ac = createRelation({ id: 'r_ac', fromId: 'e_a', toId: 'e_c', labelAB: '旧友', labelBA: '旧友' });
  s.relations.r_dead = createRelation({ id: 'r_dead', fromId: 'e_a', toId: 'ent_deleted_ghost', labelAB: '仇人', labelBA: '仇人' });
  s.scene.presentEntityIds = ['e_a', 'e_b'];

  const res = runSchedulePipeline(s, [{ is_user: true, mes: '沈砚和林晚对坐喝茶。' }], { budget: { preset: 'balanced' }, useLegacyScene: true });
  const d1 = res.slots[SLOTS.SCENE_D1];
  const mid = res.slots[SLOTS.CANON_MID];

  assert.ok(d1.includes('与 林晚（同学、恋人）'), `expected aggregated relation in d1, got:\n${d1}`);
  const relOccurrencesAB = (d1.match(/与 林晚（/g) || []).length + (d1.match(/与 沈砚（/g) || []).length;
  assert.equal(relOccurrencesAB, 1, 'reciprocal relation between two d1 entities must emit only once');
  assert.ok(d1.includes('与 陆远舟（旧友）'), 'd1 entity should carry relation to background neighbor');
  assert.ok(!mid.includes('与 沈砚（旧友）'), 'background entity must NOT duplicate relation already emitted in d1');
  assert.ok(!d1.includes('ent_deleted_ghost') && !mid.includes('ent_deleted_ghost'), 'dangling relation must be skipped');
});

test('17. v5.0.0: anti-personality-rigidity rules separate objective canon from personality baseline and starting mood', () => {
  for (const phrase of ['客观事实', '只管「设定本身是什么样」，管不着', '本轮起手状态', '严禁性格矫枉过正', '动怒/破防的阈值与表现方式']) {
    assert.ok(BUILTIN_CORE_RULE_PROMPT.includes(phrase), `BUILTIN_CORE_RULE_PROMPT missing phrase: ${phrase}`);
  }
  const s = createEmptyState();
  s.entities.e_calm = createEntity({
    id: 'e_calm',
    catId: 'cat_char',
    name: '顾沉',
    summary: '冷静理性的刑警。',
    state: { statusText: '平静' },
  });
  const res = runSchedulePipeline(s, [{ is_user: true, mes: '你刚才的话真让人恶心，顾沉。' }], { budget: { preset: 'balanced' } });
  const d1 = res.slots[SLOTS.SCENE_D1];
  for (const phrase of ['【最高铁律】', '静默底色，非必提清单', '留白不提', '常态底色与本轮起手状态', '严禁演成标签木头人', '动怒、刺痛、难堪、反击或破防']) {
    assert.ok(d1.includes(phrase), `IN_CHAT d1 missing phrase: ${phrase}`);
  }
});

console.log(`ALL PASSED (${passed} tests)`);
