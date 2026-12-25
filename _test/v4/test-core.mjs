import assert from 'node:assert/strict';
import {
  WB4_VERSION,
  SCHEMA_VERSION,
  KEYS,
  SLOTS,
  DOM,
  DEFAULT_CATEGORIES,
  GENRE_PRESETS,
  BUDGET_PRESETS,
  OP_TYPES,
  HIGH_RISK_REASONS,
  getRiskLabel,
  getOpLabel,
} from '../../src/core/constants.js';
import {
  createEmptyOpsLog,
  createEmptyState,
  createEntity,
  createPendingChange,
  createRelation,
  deterministicId,
  floorKeyOf,
  normalizeState,
  resolveCategoryByIdOrName,
  resolveEntityRef,
  resolveSynonymCategoryId,
  stableHash,
} from '../../src/core/schema.js';
import {
  classifyOpGovernance,
  extractJsonPayload,
  looksLikeTruncatedJson,
  v,
  validateOp,
  validateSelectorResponse,
  validateSubApiExtraction,
} from '../../src/core/validator.js';
import { createHostAdapter, createStore } from '../../src/core/store.js';

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log('=== [v5] test-core.mjs ===');

await test('constants: eight-surface wb4_* isolation & 6 genre presets', () => {
  assert.equal(SCHEMA_VERSION, 4);
  assert.equal(WB4_VERSION, '5.0.2');
  for (const val of Object.values(KEYS)) {
    assert.ok(val.startsWith('wb4_') || val === 'world_base_v4', `unexpected key: ${val}`);
    assert.ok(!val.includes('sjda') && !val.includes('tsxt') && !val.includes('stat_data'));
  }
  for (const val of Object.values(SLOTS)) {
    assert.ok(val.startsWith('wb4_'));
  }
  assert.ok(DOM.PANEL_ID.startsWith('wb4-'));
  assert.equal(DEFAULT_CATEGORIES.length, 7);
  assert.equal(DEFAULT_CATEGORIES[0].isRuleCategory, true);
  assert.equal(GENRE_PRESETS.length, 6);
  assert.equal(BUDGET_PRESETS.compact.totalTokens, 2000);
  assert.equal(BUDGET_PRESETS.balanced.totalTokens, 4000);
  assert.equal(BUDGET_PRESETS.deep.totalTokens, 6000);
  assert.equal(Object.keys(OP_TYPES).length, 10);
});

await test('schema: deterministic IDs, index-free floorKeyOf, normalization immutability', () => {
  assert.equal(deterministicId('ent', 'cat_char|老周'), deterministicId('ent', 'cat_char|老周'));
  assert.notEqual(deterministicId('ent', 'cat_char|老周'), deterministicId('ent', 'cat_char|林晚'));

  const m1 = { mes: '你好世界', swipe_id: 0 };
  const m2 = { mes: '你好世界', swipe_id: 1 };
  const m3 = { mes: '你好世界！', swipe_id: 0 };
  assert.equal(floorKeyOf(m1), floorKeyOf({ mes: '你好世界', swipe_id: 0 }));
  assert.notEqual(floorKeyOf(m1), floorKeyOf(m2));
  assert.notEqual(floorKeyOf(m1), floorKeyOf(m3));

  const raw = {
    genrePreset: 'mystery',
    entities: {
      e1: {
        name: '老周',
        catId: 'cat_char',
        canon: { summary: '原港务局[[调度]]，左腿微跛。' },
        aliases: ['周瘸子', '周瘸子', '老周头'],
      },
    },
  };
  const snap = JSON.stringify(raw);
  const norm = normalizeState(raw);
  assert.equal(JSON.stringify(raw), snap, 'normalizeState must not mutate input');
  assert.equal(norm.genrePreset, 'mystery');
  assert.equal(norm.entities.e1.canon.summary, '原港务局调度，左腿微跛。');
  assert.deepEqual(norm.entities.e1.aliases, ['周瘸子', '老周头']);
  assert.ok(norm.entities.e1.lod.l0.includes('老周'));
  assert.ok(norm.entities.e1.lod.l1.includes('原港务局'));
  assert.equal(stableHash({ b: 2, a: 1 }), stableHash({ a: 1, b: 2 }));
});

await test('schema: resolveEntityRef exact / alias / case-insensitive / category disambig / ambiguous', () => {
  const s = createEmptyState();
  const a1 = createEntity({ id: 'e_zhou_1', catId: 'cat_char', name: '老周', aliases: ['Zhou', '周叔'] });
  const a2 = createEntity({ id: 'e_dup_1', catId: 'cat_char', name: '影子', aliases: ['Shadow'] });
  const a3 = createEntity({ id: 'e_dup_2', catId: 'cat_faction', name: '影子', aliases: ['Shadow'] });
  s.entities[a1.id] = a1;
  s.entities[a2.id] = a2;
  s.entities[a3.id] = a3;

  assert.equal(resolveEntityRef(s, 'e_zhou_1').status, 'exact');
  assert.equal(resolveEntityRef(s, '老周').entity.id, 'e_zhou_1');
  assert.equal(resolveEntityRef(s, 'zhou').status, 'alias');
  assert.equal(resolveEntityRef(s, '周叔').entity.id, 'e_zhou_1');
  assert.equal(resolveEntityRef(s, '影子').status, 'ambiguous');
  assert.equal(resolveEntityRef(s, '影子', 'cat_faction').entity.id, 'e_dup_2');
  assert.equal(resolveEntityRef(s, 'shadow').status, 'ambiguous');
  assert.equal(resolveEntityRef(s, '不存在').status, 'not_found');
});

await test('validator: Zod-style primitives & extractJsonPayload with <think>, fences, trailing commas', () => {
  assert.equal(v.string({ min: 2 }).parse('a').ok, false);
  assert.equal(v.number({ min: 0, max: 10 }).parse(12).ok, false);
  assert.equal(v.enumOf(['a', 'b']).parse('c').ok, false);

  const messy = `<think>先分析一下这一轮发生了什么 {伪JSON}</think>
  \`\`\`json
  {
    "scene": { "locationName": "旧码头", "presentNames": ["老周",], },
    "ops": [
      { "op": "entity_patch_state", "target": "老周", "patch": { "statusText": "右臂擦伤", }, },
    ],
  }
  \`\`\``;
  const ex = extractJsonPayload(messy);
  assert.equal(ex.ok, true, ex.error || '');
  assert.equal(ex.data.scene.locationName, '旧码头');
  assert.equal(ex.data.ops.length, 1);

  assert.equal(extractJsonPayload('抱歉，我无法处理该请求。').ok, false);
  assert.equal(extractJsonPayload('').ok, false);
});

await test('validator: partial fault isolation in validateSubApiExtraction & selector validation', () => {
  const res = validateSubApiExtraction({
    scene: { locationName: '茶楼', presentNames: ['陈浩'] },
    ops: [
      { op: 'entity_patch_state', target: '老周', patch: { statusText: '冷静' } },
      { op: 'unknown_hack', target: '老周' },
      { op: 'entity_patch_canon', target: '老周' }, // missing canon field
      { op: 'chronicle_append', title: '接头', detail: '双方交换暗号。' },
      { op: 'alias_add', target: '老周', aliases: [] },
    ],
    predictedNextIds: ['陈浩', 'old_dock'],
    conflicts: [{ target: '老周', desc: '伤势不一致', suggestion: '以最新楼层为准' }],
    questions: [{ target: '陈浩', question: '他是否已知底单下落？' }],
  });
  assert.equal(res.ok, true);
  assert.equal(res.ops.length, 2);
  assert.equal(res.rejectedOps.length, 3);
  assert.equal(res.conflicts.length, 1);
  assert.equal(res.questions.length, 1);

  const capped = validateSubApiExtraction({
    questions: [
      { target: '陈浩', question: '他是否已知底单下落？' },
      { target: '陈浩', question: '他是否已知底单下落？' },
      { target: '林场接应司机', question: '司机归属于哪一方势力？' },
    ],
  });
  assert.equal(capped.ok, true);
  assert.equal(capped.questions.length, 1, 'validateSubApiExtraction must cap questions per floor to MAX_QUESTIONS_PER_FLOOR (1)');
  assert.equal(capped.questions[0].target, '陈浩');

  assert.equal(validateOp({ op: 'relation_delete' }).ok, false);
  assert.equal(validateSelectorResponse({ l2: ['e1'], l1: ['e2'], drop: ['e3'] }).ok, true);
});

await test('validator: full governance matrix (auto vs pending)', () => {
  const s = createEmptyState();
  const zhou = createEntity({ id: 'e_zhou', catId: 'cat_char', name: '老周', summary: '港务局老调度' });
  const lin = createEntity({ id: 'e_lin', catId: 'cat_char', name: '林晚', summary: '记者', flags: { locked: true } });
  const rule = createEntity({ id: 'e_rule', catId: 'cat_rules', name: '午夜禁行', summary: '零点后不可出港' });
  const dup1 = createEntity({ id: 'e_d1', catId: 'cat_char', name: '阿明' });
  const dup2 = createEntity({ id: 'e_d2', catId: 'cat_char', name: '阿明' });
  s.entities[zhou.id] = zhou;
  s.entities[lin.id] = lin;
  s.entities[rule.id] = rule;
  s.entities[dup1.id] = dup1;
  s.entities[dup2.id] = dup2;
  const rel = createRelation({ fromId: zhou.id, toId: lin.id, labelAB: '旧识', labelBA: '旧识' });
  s.relations[rel.id] = rel;

  // Low risk -> auto
  assert.equal(classifyOpGovernance(s, { op: 'entity_patch_state', target: '老周', patch: { statusText: '警觉' } }).decision, 'auto');
  assert.equal(classifyOpGovernance(s, { op: 'entity_create', cat: '人物', name: '新配角', summary: '码头工人' }).decision, 'auto');
  assert.equal(classifyOpGovernance(s, { op: 'chronicle_append', title: '事件', detail: '发生冲突' }).decision, 'auto');
  assert.equal(classifyOpGovernance(s, { op: 'alias_add', target: '老周', aliases: ['周老头'] }).decision, 'auto');
  assert.equal(classifyOpGovernance(s, { op: 'relation_upsert', from: '老周', to: '新配角', labelAB: '同事' }).decision, 'auto');
  // Same label, note-only update -> auto
  assert.equal(classifyOpGovernance(s, { op: 'relation_upsert', from: '老周', to: '林晚', labelAB: '旧识', labelBA: '旧识', note: '重逢' }).decision, 'auto');

  // High risk -> pending
  const gDel = classifyOpGovernance(s, { op: 'entity_delete', target: '老周' });
  assert.equal(gDel.decision, 'pending');
  assert.equal(gDel.riskReason, HIGH_RISK_REASONS.DELETE);

  const gRelDel = classifyOpGovernance(s, { op: 'relation_delete', relId: rel.id });
  assert.equal(gRelDel.decision, 'pending');
  assert.equal(gRelDel.riskReason, HIGH_RISK_REASONS.DELETE);

  const gLock = classifyOpGovernance(s, { op: 'entity_patch_state', target: '林晚', patch: { statusText: '受伤' } });
  assert.equal(gLock.decision, 'pending');
  assert.equal(gLock.riskReason, HIGH_RISK_REASONS.LOCKED);

  const gRuleCreate = classifyOpGovernance(s, { op: 'entity_create', cat: '世界规则', name: '新铁律', summary: '禁言' });
  assert.equal(gRuleCreate.decision, 'pending');
  assert.equal(gRuleCreate.riskReason, HIGH_RISK_REASONS.WORLD_RULE);

  const gRuleEdit = classifyOpGovernance(s, { op: 'entity_patch_canon', target: '午夜禁行', canonAppend: '例外除外' });
  assert.equal(gRuleEdit.decision, 'pending');
  assert.equal(gRuleEdit.riskReason, HIGH_RISK_REASONS.WORLD_RULE);

  const gCanon = classifyOpGovernance(s, { op: 'entity_patch_canon', target: '老周', canonAppend: '曾为水手' });
  assert.equal(gCanon.decision, 'pending');
  assert.equal(gCanon.riskReason, HIGH_RISK_REASONS.CORE_CANON_REWRITE);
  assert.ok(gCanon.previewDiff.before.includes('港务局'));
  assert.ok(gCanon.previewDiff.after.includes('曾为水手'));

  const gRelMajor = classifyOpGovernance(s, { op: 'relation_upsert', from: '老周', to: '林晚', labelAB: '仇敌', labelBA: '仇敌' });
  assert.equal(gRelMajor.decision, 'pending');
  assert.equal(gRelMajor.riskReason, HIGH_RISK_REASONS.MAJOR_REL_CHANGE);

  const gAmb = classifyOpGovernance(s, { op: 'entity_patch_state', target: '阿明', patch: { statusText: '奔跑' } });
  assert.equal(gAmb.decision, 'pending');
  assert.equal(gAmb.riskReason, HIGH_RISK_REASONS.AMBIGUOUS_TARGET);
  assert.equal(gAmb.candidates.length, 2);
});

await test('store: live chatMetadata ref swap, unready guard, group chat saveMetadata-only', () => {
  let chat_metadata = {};
  let chatId = '';
  const saved = [];
  const fakeST = {
    getContext: () => ({
      chatMetadata: chat_metadata,
      chatId,
      getCurrentChatId: () => chatId,
      selected_group: 'group_alpha',
      // 故意不提供 saveChat（模拟群聊场景，必须走 saveMetadata）
      saveMetadata() {
        saved.push(JSON.parse(JSON.stringify(chat_metadata)));
      },
      updateChatMetadata(next) {
        chat_metadata = next;
      },
    }),
  };
  const host = createHostAdapter(() => fakeST);
  const store = createStore(host, { autosaveDelay: 40 });

  // chatId 未就绪 -> 拒绝写入
  const s0 = createEmptyState();
  assert.equal(store.saveState(s0, { immediate: true }), false);
  assert.equal(saved.length, 0);

  // 就绪后写入并模拟 ST 换对象引用
  chatId = 'chat_01';
  s0.scene.locationName = '初始茶楼';
  assert.equal(store.saveState(s0, { immediate: true }), true);
  assert.equal(saved.length, 1);

  const newMetaRef = {
    [KEYS.CHAT_STATE]: JSON.stringify({ ...store.loadState(), scene: { locationName: '替换后码头' } }),
  };
  fakeST.getContext().updateChatMetadata(newMetaRef);
  assert.equal(store.loadState().scene.locationName, '替换后码头');

  // 反证：如果缓存了旧引用，读到的必然是旧茶楼
  const staleCached = (() => {
    const frozen = fakeST.getContext();
    return () => frozen;
  })();
  fakeST.getContext().updateChatMetadata({
    [KEYS.CHAT_STATE]: JSON.stringify({ ...store.loadState(), scene: { locationName: '第三次切换' } }),
  });
  assert.equal(store.loadState().scene.locationName, '第三次切换');
  assert.notEqual(
    JSON.parse(staleCached().chatMetadata[KEYS.CHAT_STATE]).scene.locationName,
    '第三次切换',
    'counter-evidence: cached context stays stale'
  );

  store.teardown();
});

await test('store: debounced coalescing, pagehide flush, teardown listener cleanup, reversible snapshot', async () => {
  const chat_metadata = {};
  const saved = [];
  const winListeners = new Map();
  const docListeners = new Map();
  const fakeWin = {
    addEventListener(ev, cb) { winListeners.set(ev, [...(winListeners.get(ev) || []), cb]); },
    removeEventListener(ev, cb) { winListeners.set(ev, (winListeners.get(ev) || []).filter((x) => x !== cb)); },
    document: {
      visibilityState: 'hidden',
      addEventListener(ev, cb) { docListeners.set(ev, [...(docListeners.get(ev) || []), cb]); },
      removeEventListener(ev, cb) { docListeners.set(ev, (docListeners.get(ev) || []).filter((x) => x !== cb)); },
    },
  };
  const fakeST = {
    getContext: () => ({
      chatMetadata: chat_metadata,
      chatId: 'c1',
      getCurrentChatId: () => 'c1',
      saveMetadata() { saved.push(JSON.parse(JSON.stringify(chat_metadata))); },
    }),
  };

  const store = createStore(createHostAdapter(() => fakeST), { autosaveDelay: 60 });
  const unbind = store.bindLifecycleFlush(fakeWin);

  // 高频连写 5 次应合并为 1 次落盘
  const st = createEmptyState();
  for (let i = 0; i < 5; i++) {
    st.scene.atmosphere = `局面${i}`;
    store.saveState(st);
  }
  assert.equal(saved.length, 0, 'should queue before debounce fires');
  await new Promise((r) => setTimeout(r, 95));
  assert.equal(saved.length, 1, '5 writes should coalesce into 1 save');

  // pagehide 立即结清
  st.scene.atmosphere = '离开前';
  store.saveState(st);
  assert.equal(saved.length, 1);
  for (const cb of winListeners.get('pagehide') || []) cb();
  assert.equal(saved.length, 2, 'pagehide must flush immediately');

  // 快照还原可逆
  const sA = createEmptyState();
  sA.scene.locationName = '状态A';
  const snapA = store.pushSnapshot('备份A', sA, { immediate: true });
  const sB = createEmptyState();
  sB.scene.locationName = '状态B';
  store.saveState(sB, { immediate: true });
  const restored = store.restoreSnapshot(snapA.id, sB);
  assert.equal(restored.ok, true);
  assert.equal(restored.state.scene.locationName, '状态A');
  assert.equal(restored.backupSnapshot.state.scene.locationName, '状态B');
  const reverted = store.restoreSnapshot(restored.backupSnapshot.id, restored.state);
  assert.equal(reverted.state.scene.locationName, '状态B');

  // teardown 清理全部监听
  unbind();
  assert.equal((winListeners.get('beforeunload') || []).length, 0);
  assert.equal((winListeners.get('pagehide') || []).length, 0);
  assert.equal((docListeners.get('visibilitychange') || []).length, 0);
});

await test('v4.1: fixed core categories, 人物->角色 upgrade, synonym map & plain-language labels', () => {
  // 1) 7 个固定核心分类，cat_char 已改名为「角色」，全部带 role 和 fixed: true
  assert.equal(DEFAULT_CATEGORIES.length, 7);
  const charCat = DEFAULT_CATEGORIES.find((c) => c.id === 'cat_char');
  assert.ok(charCat);
  assert.equal(charCat.name, '角色');
  assert.equal(charCat.role, 'character');
  for (const cat of DEFAULT_CATEGORIES) {
    assert.equal(cat.fixed, true, `core category ${cat.id} must be fixed`);
    assert.ok(cat.role, `core category ${cat.id} must declare role`);
  }

  // 2) 同义词静默映射
  assert.equal(resolveSynonymCategoryId('人物'), 'cat_char');
  assert.equal(resolveSynonymCategoryId('宠物'), 'cat_char');
  assert.equal(resolveSynonymCategoryId('门派'), 'cat_faction');
  assert.equal(resolveSynonymCategoryId('物品'), 'cat_item');
  assert.equal(resolveSynonymCategoryId('地点'), 'cat_geo');
  assert.equal(resolveSynonymCategoryId('完全陌生的自定义分类'), null);

  // 3) 旧版存档「人物」自动升级为「角色」，缺失核心分类自动补齐
  const legacyState = createEmptyState();
  legacyState.categories = [
    { id: 'cat_char', name: '人物', order: 1, icon: '👤' },
    { id: 'cat_custom', name: '异象', order: 99, icon: '✨' },
  ];
  const upgraded = normalizeState(legacyState);
  const upChar = upgraded.categories.find((c) => c.id === 'cat_char');
  assert.equal(upChar.name, '角色');
  assert.equal(upChar.role, 'character');
  assert.equal(upChar.fixed, true);
  assert.equal(upgraded.categories.filter((c) => c.name === '人物').length, 0);
  for (const core of DEFAULT_CATEGORIES) {
    assert.ok(upgraded.categories.some((c) => c.id === core.id), `missing core category ${core.id} restored`);
  }
  assert.ok(upgraded.categories.some((c) => c.id === 'cat_custom' && c.fixed === false));

  // 4) resolveCategoryByIdOrName 识别同义词
  assert.equal(resolveCategoryByIdOrName(upgraded, '宠物')?.id, 'cat_char');
  assert.equal(resolveCategoryByIdOrName(upgraded, '人物')?.id, 'cat_char');

  // 5) 人话标签映射
  assert.ok(getRiskLabel('CORE_CANON_REWRITE'));
  assert.ok(!getRiskLabel('CORE_CANON_REWRITE').includes('CORE_CANON'));
  assert.ok(getOpLabel('entity_create'));
  assert.ok(!getOpLabel('entity_create').includes('entity_create'));
});

await test('v4.4: reversed-direction equivalent relation_upsert is auto, genuine change triggers MAJOR_REL_CHANGE', () => {
  const s = createEmptyState();
  s.entities.ent_dad = createEntity({ id: 'ent_dad', catId: 'cat_char', name: '陈建国' });
  s.entities.ent_son = createEntity({ id: 'ent_son', catId: 'cat_char', name: '陈小雨' });
  s.relations.rel_fs = createRelation({
    id: 'rel_fs',
    fromId: 'ent_dad',
    toId: 'ent_son',
    labelAB: '父亲',
    labelBA: '儿子',
    group: '亲属',
  });

  // 反向端点但语义完全等价（from=陈小雨, to=陈建国, labelAB=儿子, labelBA=父亲）
  const revSame = classifyOpGovernance(s, {
    op: 'relation_upsert',
    from: '陈小雨',
    to: '陈建国',
    labelAB: '儿子',
    labelBA: '父亲',
    group: '亲属',
  });
  assert.equal(revSame.decision, 'auto', 'reversed equivalent relation must NOT falsely trigger MAJOR_REL_CHANGE');
  assert.equal(revSame.targetId, 'rel_fs');

  // 仅给反向单侧称谓（labelAB=儿子，未传 labelBA）也等价
  const revHalf = classifyOpGovernance(s, {
    op: 'relation_upsert',
    from: '陈小雨',
    to: '陈建国',
    labelAB: '儿子',
    group: '亲属',
  });
  assert.equal(revHalf.decision, 'auto', 'reversed half-label matching curAB must be auto');

  // 反向且称谓发生实质变动 -> 仍必须拦截为 MAJOR_REL_CHANGE，且 previewDiff.before 按当前请求方向对齐
  const revChanged = classifyOpGovernance(s, {
    op: 'relation_upsert',
    from: '陈小雨',
    to: '陈建国',
    labelAB: '仇敌',
    labelBA: '仇敌',
    group: '社会',
  });
  assert.equal(revChanged.decision, 'pending');
  assert.equal(revChanged.riskReason, HIGH_RISK_REASONS.MAJOR_REL_CHANGE);
  assert.equal(revChanged.previewDiff.before.labelAB, '儿子', 'before.labelAB must align to reversed request direction');
  assert.equal(revChanged.previewDiff.before.labelBA, '父亲', 'before.labelBA must align to reversed request direction');

  // 已锁定的反向等价关系 -> 仍须触发 LOCKED 保护
  s.relations.rel_fs.locked = true;
  const revLocked = classifyOpGovernance(s, {
    op: 'relation_upsert',
    from: '陈小雨',
    to: '陈建国',
    labelAB: '儿子',
    labelBA: '父亲',
  });
  assert.equal(revLocked.decision, 'pending');
  assert.equal(revLocked.riskReason, HIGH_RISK_REASONS.LOCKED);
});

await test('v4.4.1: looksLikeTruncatedJson, unclosed <think>, clamp, scalarString & optional ENTITY_CREATE.summary', () => {
  assert.equal(looksLikeTruncatedJson('<think>一直思考没有结束'), true);
  assert.equal(looksLikeTruncatedJson('{"ops":[{"op":"entity_create","name":"张'), true);
  assert.equal(looksLikeTruncatedJson('```json\n{"scene":{"locationName":"医院"}'), true);
  assert.equal(looksLikeTruncatedJson('{"ops":[]}'), false);
  assert.equal(looksLikeTruncatedJson('这里没有 JSON 对象'), false);

  const unclosedThink = extractJsonPayload('<think>分析半天没闭合');
  assert.equal(unclosedThink.ok, false);
  assert.equal(unclosedThink.truncatedHint, true);

  const unclosedJson = extractJsonPayload('{"ops":[{"op":"entity_create"');
  assert.equal(unclosedJson.ok, false);
  assert.equal(unclosedJson.truncatedHint, true);

  // clamp: false remains strict; clamp: true slices safely
  assert.equal(v.string({ max: 3 }).parse('abcdef').ok, false);
  assert.deepEqual(v.string({ max: 3, clamp: true }).parse('abcdef'), { ok: true, value: 'abc' });
  assert.deepEqual(v.scalarString({ max: 10, clamp: true }).parse(42), { ok: true, value: '42' });
  assert.deepEqual(v.scalarString({ max: 10, clamp: true }).parse(true), { ok: true, value: 'true' });

  // ENTITY_CREATE without summary falls back to l1; numeric/boolean state fields coerce cleanly; long detail clamps
  const val = validateSubApiExtraction({
    ops: [
      {
        op: 'entity_create',
        cat: '角色',
        name: '周医生',
        l1: '城南医院主刀医生，沉稳克制。',
        state: { fields: { age: 38, onDuty: true } },
      },
      {
        op: 'chronicle_append',
        title: '长事件',
        detail: '甲'.repeat(1200),
      },
    ],
  });
  assert.equal(val.ok, true);
  assert.equal(val.rejectedOps.length, 0, JSON.stringify(val.rejectedOps));
  assert.equal(val.ops[0].summary, '城南医院主刀医生，沉稳克制。');
  assert.equal(val.ops[0].state.fields.age, '38');
  assert.equal(val.ops[0].state.fields.onDuty, 'true');
  assert.equal(val.ops[1].detail.length, 800);
});

await test('v4.4.5: store.restoreTrashItem recovers entity+relations, filters orphans, supports legacy payload & ID collision', () => {
  const meta = {};
  const fakeST = {
    getContext: () => ({
      chatMetadata: meta,
      chatId: 'trash_test_chat',
      getCurrentChatId: () => 'trash_test_chat',
      saveMetadata() {},
    }),
  };
  const store = createStore(createHostAdapter(() => fakeST));
  const cur = createEmptyState();
  cur.entities.e_keep = createEntity({ id: 'e_keep', catId: 'cat_char', name: '沈砚', summary: '留守角色' });

  const deletedEnt = createEntity({ id: 'e_del', catId: 'cat_char', name: '林晚', summary: '被删角色' });
  const relAlive = createRelation({ id: 'r_alive', fromId: 'e_del', toId: 'e_keep', labelAB: '同事', labelBA: '同事' });
  const relOrphan = createRelation({ id: 'r_orphan', fromId: 'e_del', toId: 'e_gone', labelAB: '旧友', labelBA: '旧友' });
  const tr1 = store.pushTrashItem('entity', { entity: deletedEnt, relations: [relAlive, relOrphan] }, { immediate: true });

  const r1 = store.restoreTrashItem(tr1.id, cur);
  assert.equal(r1.ok, true);
  assert.equal(r1.entity.id, 'e_del');
  assert.equal(r1.restoredRelations, 1, 'should restore surviving relation and drop orphan');
  assert.ok(r1.state.entities.e_del);
  assert.ok(r1.state.relations.r_alive);
  assert.equal(r1.state.relations.r_orphan, undefined);
  assert.equal(store.loadTrash().items.length, 0);

  // 旧版纯实体载荷 + ID 冲突 -> 自动分配新 ID 且不覆盖已有条目
  const collidingLegacy = createEntity({ id: 'e_keep', catId: 'cat_missing', name: '同名旧档', summary: '旧回收站纯实体' });
  const tr2 = store.pushTrashItem('entity', collidingLegacy, { immediate: true });
  const r2 = store.restoreTrashItem(tr2.id, r1.state);
  assert.equal(r2.ok, true);
  assert.notEqual(r2.entity.id, 'e_keep', 'ID collision must allocate fresh id');
  assert.equal(r2.entity.catId, 'cat_other', 'missing category must fall back to cat_other');
  assert.equal(r2.state.entities.e_keep.name, '沈砚', 'existing entity must not be overwritten');
  assert.equal(r2.state.entities[r2.entity.id].name, '同名旧档');

  assert.equal(store.restoreTrashItem('non_existent', r2.state).ok, false);
});

await test('v5.0.0: main_api governance mode, pending rawLine, opsLog basisFloorIndex/lastTurnReport, and validateOp canon fields', () => {
  const s = createEmptyState();
  s.entities.e_z = createEntity({ id: 'e_z', catId: 'cat_char', name: '老周', summary: '调度员' });
  s.entities.e_l = createEntity({ id: 'e_l', catId: 'cat_char', name: '林晚', summary: '记者' });
  s.entities.e_lock = createEntity({ id: 'e_lock', catId: 'cat_char', name: '顾总', summary: '锁定', flags: { locked: true } });
  s.entities.e_rule = createEntity({ id: 'e_rule', catId: 'cat_rules', name: '禁行令', summary: '夜禁' });
  s.relations.r1 = createRelation({ id: 'r1', fromId: 'e_z', toId: 'e_l', labelAB: '旧识', labelBA: '旧识' });

  // main_api: unlocked non-rule canon patch & relation change auto-apply
  assert.equal(classifyOpGovernance(s, { op: 'entity_patch_canon', target: '老周', canonAppend: '曾任船长' }, { mode: 'main_api' }).decision, 'auto');
  assert.equal(classifyOpGovernance(s, { op: 'relation_upsert', from: '老周', to: '林晚', labelAB: '仇敌', labelBA: '仇敌' }, { mode: 'main_api' }).decision, 'auto');
  // main_api: delete / locked / world rule remain pending
  assert.equal(classifyOpGovernance(s, { op: 'entity_delete', target: '老周' }, { mode: 'main_api' }).decision, 'pending');
  assert.equal(classifyOpGovernance(s, { op: 'entity_patch_canon', target: '顾总', canonAppend: 'x' }, { mode: 'main_api' }).riskReason, HIGH_RISK_REASONS.LOCKED);
  assert.equal(classifyOpGovernance(s, { op: 'entity_patch_canon', target: '禁行令', canonAppend: 'x' }, { mode: 'main_api' }).riskReason, HIGH_RISK_REASONS.WORLD_RULE);
  // workshop: canon patch & major relation change remain pending
  assert.equal(classifyOpGovernance(s, { op: 'entity_patch_canon', target: '老周', canonAppend: '曾任船长' }, { mode: 'workshop' }).riskReason, HIGH_RISK_REASONS.CORE_CANON_REWRITE);
  assert.equal(classifyOpGovernance(s, { op: 'relation_upsert', from: '老周', to: '林晚', labelAB: '仇敌', labelBA: '仇敌' }, { mode: 'workshop' }).riskReason, HIGH_RISK_REASONS.MAJOR_REL_CHANGE);

  // Pending rawLine preservation & empty opsLog fields
  const p = createPendingChange({ riskReason: HIGH_RISK_REASONS.BLOCKED_LINE, note: '格式错误', rawLine: '~ 角色｜未知｜状态:无' });
  assert.equal(p.rawLine, '~ 角色｜未知｜状态:无');
  const ops = createEmptyOpsLog();
  assert.equal(ops.basisFloorIndex, -1);
  assert.equal(ops.basisFloorKey, '');
  assert.equal(ops.lastTurnReport, null);

  // store.saveOps -> loadOps round-trips basisFloorIndex, basisFloorKey and lastTurnReport
  const meta = {};
  const fakeST = {
    getContext: () => ({
      chatMetadata: meta,
      chatId: 'v5_ops_roundtrip',
      getCurrentChatId: () => 'v5_ops_roundtrip',
      saveMetadata() {},
    }),
  };
  const store = createStore(createHostAdapter(() => fakeST));
  const savedOps = {
    ...ops,
    basisFloorIndex: 5,
    basisFloorKey: 'fk_5',
    lastTurnReport: {
      floorKey: 'fk_5',
      floorIndex: 5,
      at: 123456,
      foundBlock: true,
      truncated: true,
      appliedCount: 1,
      pendingCount: 0,
      blockedCount: 0,
      summaries: ['新增 角色「阿福」'],
    },
  };
  assert.equal(store.saveOps(savedOps, { immediate: true }), true);
  const loadedOps = store.loadOps();
  assert.equal(loadedOps.basisFloorIndex, 5);
  assert.equal(loadedOps.basisFloorKey, 'fk_5');
  assert.deepEqual(loadedOps.lastTurnReport, savedOps.lastTurnReport);

  // validateOp accepts renameTo / aliases / enabled / stickyHint on ENTITY_PATCH_CANON
  assert.equal(validateOp({ op: 'entity_patch_canon', target: '老周', renameTo: '周伯' }).ok, true);
  assert.equal(validateOp({ op: 'entity_patch_canon', target: '老周', aliases: ['周老'] }).ok, true);
  assert.equal(validateOp({ op: 'entity_patch_canon', target: '老周', enabled: false }).ok, true);
  assert.equal(validateOp({ op: 'entity_patch_canon', target: '老周', stickyHint: 6 }).ok, true);
  assert.equal(validateOp({ op: 'entity_patch_canon', target: '老周' }).ok, false);
});

console.log(`ALL PASSED (${passed} tests)`);

