import assert from 'node:assert/strict';
import {
  createEmptyOpsLog,
  createEmptyState,
  createEntity,
  createSettingGoal,
  floorKeyOf,
  stableHash,
} from '../../src/core/schema.js';
import {
  applyFloorBatch,
  compactOpsLog,
  markManualBasis,
  rebuildFromChat,
  resolvePendingItem,
  rollbackToFloor,
  undoSingleOp,
} from '../../src/core/event-sourcing.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log('=== [v4] test-event-sourcing.mjs ===');

test('replay, high-risk interception, and pending resolution (accept / edited / reject / reject_and_lock)', () => {
  const init = createEmptyState();
  const zhou = createEntity({ id: 'ent_zhou', catId: 'cat_char', name: '老周', summary: '港务局老调度' });
  const lin = createEntity({ id: 'ent_lin', catId: 'cat_char', name: '林晚', summary: '记者' });
  init.entities[zhou.id] = zhou;
  init.entities[lin.id] = lin;
  const g1 = createSettingGoal({ id: 'g1', kind: 'auto', text: '揭露走私底单下落' });
  init.goals[g1.id] = g1;

  const chat = [
    { is_user: true, mes: '我去码头找老周', swipe_id: 0 },
    { is_user: false, mes: '老周在仓库里受伤，塞给你一把撬棍。', swipe_id: 0 },
  ];
  const fk1 = floorKeyOf(chat[1]);

  let ops = createEmptyOpsLog();
  let r1 = applyFloorBatch(init, ops, {
    floorKey: fk1,
    floorIndex: 1,
    governanceMode: 'workshop',
    scene: { inWorldTime: '1998年冬', locationName: '城南仓库', presentNames: ['老周'], atmosphere: '紧张' },
    ops: [
      { op: 'entity_patch_state', target: '老周', patch: { statusText: '右臂擦伤', inventoryAdd: ['铁撬棍'] } },
      { op: 'chronicle_append', title: '码头夜会', detail: '老周交给主角撬棍。', participants: ['老周'] },
      { op: 'thread_upsert', kind: 'clue', title: '旧底单', detail: '藏在夹层', relatedNames: ['老周'], progressNote: '首次提及' },
      { op: 'goal_progress', goalId: 'g1', done: true, note: '线索确认' },
      // high-risk core canon rewrite -> intercepted in workshop mode
      { op: 'entity_patch_canon', target: '老周', canonAppend: '曾为海军水手' },
      // high-risk delete -> intercepted
      { op: 'entity_delete', target: '林晚' },
    ],
    predictedNextIds: ['林晚'],
    conflicts: [{ target: '老周', desc: '腿伤位置前后不一' }],
    questions: [{ target: '林晚', question: '她是否认识老周？' }],
  });

  assert.equal(r1.appliedOps.length, 4);
  assert.equal(r1.pendingAdded.length, 4); // canon rewrite + delete + conflict + question
  assert.equal(r1.state.entities.ent_zhou.state.statusText, '右臂擦伤');
  assert.deepEqual(r1.state.entities.ent_zhou.state.inventory, ['铁撬棍']);
  assert.equal(r1.state.chronicle.events.length, 1);
  assert.equal(Object.keys(r1.state.threads).length, 1);
  assert.equal(r1.state.goals.g1.done, true);
  assert.equal(r1.state.entities.ent_zhou.canon.summary, '港务局老调度', 'canon must stay unchanged before approval');
  assert.ok(r1.state.entities.ent_lin, 'delete must be intercepted');

  // accept_edited on canon rewrite
  const canonPend = r1.state.pendingQueue.find((p) => p.riskReason === 'CORE_CANON_REWRITE');
  const acc = resolvePendingItem(r1.state, r1.opsLog, canonPend.id, 'accept_edited', {
    op: 'entity_patch_canon',
    target: '老周',
    canonAppend: '年轻时做过远洋船员',
  });
  assert.equal(acc.ok, true);
  assert.ok(acc.state.entities.ent_zhou.canon.summary.includes('年轻时做过远洋船员'));

  // reject_and_lock on delete 林晚
  const delPend = acc.state.pendingQueue.find((p) => p.riskReason === 'DELETE');
  const rejLock = resolvePendingItem(acc.state, acc.opsLog, delPend.id, 'reject_and_lock');
  assert.equal(rejLock.ok, true);
  assert.ok(rejLock.state.entities.ent_lin);
  assert.equal(rejLock.state.entities.ent_lin.flags.locked, true);

  // reject conflict
  const confPend = rejLock.state.pendingQueue.find((p) => p.riskReason === 'CONFLICT');
  const rej = resolvePendingItem(rejLock.state, rejLock.opsLog, confPend.id, 'reject');
  assert.equal(rej.ok, true);
  assert.equal(rej.state.pendingQueue.length, 1); // only AI_QUESTION left
});

test('floor delete and swipe rollback revert entity, state, chronicle, thread, goal done, heat, and orphaned pending', () => {
  const init = createEmptyState();
  const zhou = createEntity({ id: 'ent_zhou', catId: 'cat_char', name: '老周', summary: '调度员' });
  init.entities[zhou.id] = zhou;
  init.goals.g1 = createSettingGoal({ id: 'g1', kind: 'auto', text: '找出底单' });

  const chat = [
    { is_user: true, mes: '第一句', swipe_id: 0 },
    { is_user: false, mes: '第一轮回复', swipe_id: 0 },
    { is_user: true, mes: '第二句', swipe_id: 0 },
    { is_user: false, mes: '第二轮回复', swipe_id: 0 },
  ];
  const fk1 = floorKeyOf(chat[1]);
  const fk2 = floorKeyOf(chat[3]);

  let s = init;
  let ops = createEmptyOpsLog();
  ({ state: s, opsLog: ops } = applyFloorBatch(s, ops, {
    floorKey: fk1,
    floorIndex: 1,
    scene: { locationName: '茶楼', presentNames: ['老周'] },
    ops: [
      { op: 'entity_patch_state', target: '老周', patch: { statusText: '喝茶' } },
      { op: 'chronicle_append', title: '喝茶', detail: '老周在茶楼歇脚。', participants: ['老周'] },
    ],
  }));
  ({ state: s, opsLog: ops } = applyFloorBatch(s, ops, {
    floorKey: fk2,
    floorIndex: 3,
    governanceMode: 'workshop',
    scene: { locationName: '码头', presentNames: ['老周'] },
    ops: [
      { op: 'entity_create', cat: '器物', name: '锈钥匙', summary: '打开货箱的钥匙' },
      { op: 'entity_patch_state', target: '老周', patch: { statusText: '重伤', inventoryAdd: ['锈钥匙'] } },
      { op: 'chronicle_append', title: '遇袭', detail: '仓库遇袭。', participants: ['老周'] },
      { op: 'goal_progress', goalId: 'g1', done: true, note: '已达成' },
      { op: 'entity_patch_canon', target: '老周', canonAppend: '隐退' }, // pending attached to fk2
    ],
    predictedNextIds: ['锈钥匙'],
  }));

  assert.equal(s.entities.ent_zhou.state.statusText, '重伤');
  assert.equal(s.entities.ent_zhou.heat.lastMentionFloor, 3);
  assert.equal(s.goals.g1.done, true);
  assert.equal(s.pendingQueue.length, 1);

  // 删除第二轮 AI 消息 -> 一切应精准回退到第一轮状态
  const chatAfterDel = chat.slice(0, 2);
  const rebuilt = rebuildFromChat(ops, chatAfterDel, s);
  assert.deepEqual(rebuilt.prunedKeys, [fk2]);
  assert.equal(rebuilt.state.entities.ent_zhou.state.statusText, '喝茶');
  assert.deepEqual(rebuilt.state.entities.ent_zhou.state.inventory, []);
  assert.equal(rebuilt.state.entities.ent_zhou.heat.lastMentionFloor, 1);
  assert.equal(rebuilt.state.chronicle.events.length, 1);
  assert.equal(rebuilt.state.goals.g1.done, false, 'goal completion MUST roll back');
  assert.equal(rebuilt.state.pendingQueue.length, 0, 'orphaned pending item MUST be pruned');
  assert.equal(Object.values(rebuilt.state.entities).some((e) => e.name === '锈钥匙'), false);

  // Swipe 场景：同楼层 swipe_id 0 -> 1
  const chatSwiped = [
    chat[0],
    { is_user: false, mes: '第一轮回复', swipe_id: 1 },
  ];
  const rebuiltSwipe = rebuildFromChat(ops, chatSwiped, rebuilt.state);
  assert.equal(rebuiltSwipe.replayedCount, 0);
  assert.equal(rebuiltSwipe.state.entities.ent_zhou.state.statusText, '');
  assert.equal(rebuiltSwipe.state.entities.ent_zhou.heat.lastMentionFloor, -1);
});

test('undoSingleOp & rollbackToFloor & markManualBasis', () => {
  const init = createEmptyState();
  init.entities.e_z = createEntity({ id: 'e_z', catId: 'cat_char', name: '老周' });
  const chat = [
    { is_user: true, mes: 'u1', swipe_id: 0 },
    { is_user: false, mes: 'a1', swipe_id: 0 },
    { is_user: true, mes: 'u2', swipe_id: 0 },
    { is_user: false, mes: 'a2', swipe_id: 0 },
  ];
  let s = init;
  let ops = createEmptyOpsLog();
  ({ state: s, opsLog: ops } = applyFloorBatch(s, ops, {
    floorKey: floorKeyOf(chat[1]),
    floorIndex: 1,
    ops: [
      { op: 'entity_patch_state', target: '老周', patch: { statusText: '冷静' } },
      { op: 'alias_add', target: '老周', aliases: ['老瘸子'] },
    ],
  }));
  ({ state: s, opsLog: ops } = applyFloorBatch(s, ops, {
    floorKey: floorKeyOf(chat[3]),
    floorIndex: 3,
    ops: [{ op: 'entity_patch_state', target: '老周', patch: { statusText: '暴怒' } }],
  }));

  // 单条撤销 a1 里的 alias_add（index 1）
  const undone = undoSingleOp(ops, chat, floorKeyOf(chat[1]), 1);
  assert.equal(undone.ok, true);
  assert.deepEqual(undone.state.entities.e_z.aliases, []);
  assert.equal(undone.state.entities.e_z.state.statusText, '暴怒');

  // 回溯至楼层 #1
  const rolled = rollbackToFloor(undone.opsLog, chat, 1);
  assert.equal(rolled.ok, true);
  assert.equal(rolled.droppedKeys.length, 1);
  assert.equal(rolled.state.entities.e_z.state.statusText, '冷静');

  // 手动推进基线清空 patches
  const manual = markManualBasis(rolled.state, rolled.opsLog, '手动修订');
  assert.equal(manual.opsLog.patchOrder.length, 0);
  assert.equal(Object.keys(manual.opsLog.patches).length, 0);
  assert.equal(manual.opsLog.basis.entities.e_z.state.statusText, '冷静');
});

test('compactOpsLog: 80-turn compaction preserves exact stableHash state equivalence', () => {
  const init = createEmptyState();
  init.entities.e_z = createEntity({ id: 'e_z', catId: 'cat_char', name: '老周' });
  const chat = [];
  let s = init;
  let ops = createEmptyOpsLog();

  for (let i = 0; i < 80; i++) {
    chat.push({ is_user: true, mes: `user_${i}`, swipe_id: 0 });
    const aiMsg = { is_user: false, mes: `ai_${i}`, swipe_id: 0 };
    chat.push(aiMsg);
    ({ state: s, opsLog: ops } = applyFloorBatch(s, ops, {
      floorKey: floorKeyOf(aiMsg),
      floorIndex: chat.length - 1,
      ops: [
        { op: 'entity_patch_state', target: '老周', patch: { statusText: `第${i}轮状态`, inventoryAdd: i % 10 === 0 ? [`道具${i}`] : [] } },
        { op: 'chronicle_append', title: `事件${i}`, detail: `发生第${i}件事`, participants: ['老周'] },
      ],
    }));
  }

  const hashBefore = stableHash(rebuildFromChat(ops, chat).state);
  const { opsLog: compacted, foldedCount } = compactOpsLog(ops, chat, 60);
  assert.equal(foldedCount, 20);
  assert.equal(compacted.patchOrder.length, 60);
  assert.equal(Object.keys(compacted.patches).length, 60);
  assert.ok(compacted.basisFloorIndex >= 39, 'compactOpsLog must advance basisFloorIndex to folded max floorIndex');
  const hashAfter = stableHash(rebuildFromChat(compacted, chat).state);
  assert.equal(hashAfter, hashBefore, 'compacted replay state must match uncompacted state identically');
});

test('category governance: synonyms merge into fixed categories and auto-extraction blocks new categories', () => {
  const init = createEmptyState();
  const baseCatCount = init.categories.length;
  const aiMsg = { is_user: false, mes: '新来了橘猫和帮派护法', swipe_id: 0 };
  const chat = [{ is_user: true, mes: '打听消息', swipe_id: 0 }, aiMsg];
  const { state } = applyFloorBatch(init, createEmptyOpsLog(), {
    floorKey: floorKeyOf(aiMsg),
    floorIndex: 1,
    ops: [
      { op: 'entity_create', cat: '人物', name: '林晚', summary: '记者' },
      { op: 'entity_create', cat: '宠物', name: '煤球', summary: '黑猫伙伴' },
      { op: 'entity_create', cat: '门派', name: '青云宗', summary: '修真宗门' },
      { op: 'entity_create', cat: '物品', name: '玄铁令牌', summary: '旧信物' },
      { op: 'entity_create', cat: '玄幻自造奇怪分类', name: '奇怪碎片', summary: '测试兜底' },
    ],
  });

  assert.equal(state.categories.length, baseCatCount, 'auto-extraction MUST NOT create new categories');
  assert.equal(state.entities[Object.keys(state.entities).find((k) => state.entities[k].name === '林晚')].catId, 'cat_char');
  assert.equal(state.entities[Object.keys(state.entities).find((k) => state.entities[k].name === '煤球')].catId, 'cat_char');
  assert.equal(state.entities[Object.keys(state.entities).find((k) => state.entities[k].name === '青云宗')].catId, 'cat_faction');
  assert.equal(state.entities[Object.keys(state.entities).find((k) => state.entities[k].name === '玄铁令牌')].catId, 'cat_item');
  assert.equal(state.entities[Object.keys(state.entities).find((k) => state.entities[k].name === '奇怪碎片')].catId, 'cat_other');
});

test('v5.0.0: main_api auto-apply, renameTo/aliases/enabled/stickyHint, USER_TOKEN relations, blockedItems, lastTurnReport & manual basisFloorIndex', () => {
  const init = createEmptyState();
  init.entities.e_dock = createEntity({ id: 'e_dock', catId: 'cat_geo', name: '旧码头', summary: '老港区' });
  init.scene.locationId = 'e_dock';
  init.scene.locationName = '旧码头';
  init.entities.e_z = createEntity({ id: 'e_z', catId: 'cat_char', name: '老周', summary: '调度员' });

  const chat = [
    { is_user: true, mes: 'u1', swipe_id: 0 },
    { is_user: false, mes: 'a1', swipe_id: 0 },
    { is_user: true, mes: 'u2', swipe_id: 0 },
    { is_user: false, mes: 'a2', swipe_id: 0 },
  ];
  const fk1 = floorKeyOf(chat[1]);
  const fk2 = floorKeyOf(chat[3]);

  const r1 = applyFloorBatch(init, createEmptyOpsLog(), {
    floorKey: fk1,
    floorIndex: 1,
    governanceMode: 'main_api',
    source: 'main_api',
    rawLineCount: 4,
    truncated: true,
    ops: [
      { op: 'entity_patch_canon', target: '旧码头', renameTo: '新港区', aliases: ['南码头'], enabled: false, stickyHint: 4 },
      { op: 'relation_upsert', from: 'e_z', to: '__USER__', labelAB: '引路人', labelBA: '访客' },
    ],
    blockedItems: [{ riskReason: 'BLOCKED_LINE', rawLine: '~ 角色｜甲｜坏', note: '未找到目标' }],
  });

  assert.equal(r1.appliedOps.length, 2);
  assert.equal(r1.state.entities.e_dock.name, '新港区');
  assert.equal(r1.state.scene.locationName, '新港区', 'renameTo should sync scene.locationName');
  assert.deepEqual(r1.state.entities.e_dock.aliases, ['南码头']);
  assert.equal(r1.state.entities.e_dock.flags.enabled, false);
  assert.equal(r1.state.entities.e_dock.meta.stickyHint, 4);
  assert.equal(Object.keys(r1.state.relations).length, 1, 'USER_TOKEN relation must apply cleanly');
  assert.equal(r1.state.pendingQueue[0].rawLine, '~ 角色｜甲｜坏');
  assert.equal(r1.opsLog.lastTurnReport.floorKey, fk1);
  assert.equal(r1.opsLog.lastTurnReport.truncated, true);
  assert.equal(r1.opsLog.lastTurnReport.blockedCount, 1);

  // USER_TOKEN relation delete works
  const r2 = applyFloorBatch(r1.state, r1.opsLog, {
    floorKey: fk2,
    floorIndex: 3,
    autoGovernance: false,
    ops: [{ op: 'relation_delete', from: 'e_z', to: '__USER__' }],
  });
  assert.equal(Object.keys(r2.state.relations).length, 0);
  assert.equal(r2.opsLog.lastTurnReport.floorKey, fk2);

  // rebuildFromChat resets stale lastTurnReport to surviving patch
  const rb = rebuildFromChat(r2.opsLog, chat.slice(0, 2), r2.state);
  assert.equal(rb.opsLog.lastTurnReport.floorKey, fk1);

  // markManualBasis({ chatMessages }) sets basisFloorIndex & basisFloorKey to max AI message
  const mb = markManualBasis(rb.state, rb.opsLog, '工坊写入', { chatMessages: chat });
  assert.equal(mb.opsLog.basisFloorIndex, 3);
  assert.equal(mb.opsLog.basisFloorKey, fk2);
});

console.log(`ALL PASSED (${passed} tests)`);
