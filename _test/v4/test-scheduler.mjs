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
import { migrateV3PortableJson } from '../../src/core/migrate-v3.js';
import { setDirectorNote, setSceneOverride } from '../../src/director/director.js';
import {
  DEFAULT_SCORER_CONFIG,
  matchTermInText,
  scoreEntities,
  stripHiddenTags,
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

test('11. end-to-end migrated 东北纺织厂1998 + X-Ray simulatedUserInput + L0 directory', () => {
  const raw = JSON.parse(fs.readFileSync(path.join(ROOT, '_docs/样例-东北纺织厂1998.json'), 'utf8'));
  const { state } = migrateV3PortableJson(raw);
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

console.log(`ALL PASSED (${passed} tests)`);
