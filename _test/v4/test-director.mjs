import assert from 'node:assert/strict';
import {
  createDefaultDirectorState,
  getActiveSceneOverrides,
  getGodModeCooldownRemaining,
  isDirectorUsed,
  isOneShotAlive,
  pruneExpiredOneShots,
  rebaseOneShotsForRegenerate,
  renderDirectorBlock,
  renderGodBlock,
  setDirectorNote,
  setGodMode,
  setSceneOverride,
} from '../../src/director/director.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log('=== [v4] test-director.mjs ===');

test('oneShotAlive lifecycle: pre-gen, placeholder AI, landed reply retry, swipe/regen, next user expiration', () => {
  // 当前 2 条 AI 回复（aiDepth=2），用户刚设置导演指令并发送新消息（末尾 user）
  const chatPreGen = [
    { is_user: false, mes: 'ai0' },
    { is_user: true, mes: 'u1' },
    { is_user: false, mes: 'ai1' },
    { is_user: true, mes: 'u2' },
  ];
  let ds = setDirectorNote(createDefaultDirectorState(), '老周当面说出钥匙下落', chatPreGen);
  assert.equal(ds.note.at, 2);
  assert.equal(isOneShotAlive(ds.note.at, chatPreGen), true);
  assert.equal(isDirectorUsed(ds, chatPreGen), false);
  const block = renderDirectorBlock(ds, chatPreGen);
  assert.ok(block.includes('<director_note>'));
  assert.ok(block.includes('双方都有来有往'));
  assert.ok(block.includes('老周当面说出钥匙下落'));

  // 生成中占位 AI / 回复落地（aiDepth=3，末尾是 AI） -> 仍然存活！不删！
  const chatLanded = [...chatPreGen, { is_user: false, mes: 'ai2' }];
  assert.equal(isOneShotAlive(ds.note.at, chatLanded), true);
  assert.equal(isDirectorUsed(ds, chatLanded), true);
  assert.ok(renderDirectorBlock(ds, chatLanded).includes('老周当面说出钥匙下落'));
  ds = pruneExpiredOneShots(ds, chatLanded);
  assert.ok(ds.note, 'must NOT prune landed reply while regen window is open');

  // 用户发出下一条新消息（aiDepth=3，末尾变 user） -> 彻底过期并清理
  const chatNextUser = [...chatLanded, { is_user: true, mes: 'u3' }];
  assert.equal(isOneShotAlive(ds.note.at, chatNextUser), false);
  assert.equal(renderDirectorBlock(ds, chatNextUser), '');
  ds = pruneExpiredOneShots(ds, chatNextUser);
  assert.equal(ds.note, null);
});

test('god mode & exact 2-turn <god_mode_off> decay', () => {
  const c0 = [{ is_user: true, mes: 'u0' }];
  let ds = setGodMode(createDefaultDirectorState(), true, c0);
  assert.ok(renderGodBlock(ds, c0).includes('<god_mode>'));

  // 第 2 条 AI 后关闭上帝模式（offFrom = 2）
  const c2 = [
    { is_user: false, mes: 'a0' },
    { is_user: false, mes: 'a1' },
  ];
  ds = setGodMode(ds, false, c2);
  assert.equal(ds.godMode.offFrom, 2);
  assert.ok(renderGodBlock(ds, c2).includes('<god_mode_off>')); // passed=0

  const c3 = [...c2, { is_user: false, mes: 'a2' }];
  assert.ok(renderGodBlock(ds, c3).includes('<god_mode_off>')); // passed=1

  const c4 = [...c3, { is_user: false, mes: 'a3' }];
  assert.equal(renderGodBlock(ds, c4), '', 'god_mode_off must expire after 2 turns'); // passed=2
  ds = pruneExpiredOneShots(ds, c4);
  assert.equal(ds.godMode.offFrom, -1);
});

test('one-shot scene overrides & master enabled=false zero output', () => {
  const c1 = [{ is_user: false, mes: 'a0' }, { is_user: true, mes: 'u1' }];
  let ds = setSceneOverride(createDefaultDirectorState(), {
    forcePresentIds: ['ent_lin'],
    pinNextIds: ['ent_key'],
    muteNextIds: ['ent_noise'],
  }, c1);
  ds = setDirectorNote(ds, '让林晚推门进来', c1);
  ds = setGodMode(ds, true, c1);

  const ov = getActiveSceneOverrides(ds, c1);
  assert.deepEqual(ov.forcePresentIds, ['ent_lin']);
  assert.deepEqual(ov.pinNextIds, ['ent_key']);
  assert.deepEqual(ov.muteNextIds, ['ent_noise']);

  // 总开关关闭时必须 0 输出
  ds.enabled = false;
  assert.equal(renderDirectorBlock(ds, c1), '');
  assert.equal(renderGodBlock(ds, c1), '');
  assert.equal(getActiveSceneOverrides(ds, c1), null);

  // 开启后到下一轮用户发言自动过期
  ds.enabled = true;
  const cNext = [...c1, { is_user: false, mes: 'a1' }, { is_user: true, mes: 'u2' }];
  assert.equal(getActiveSceneOverrides(ds, cNext), null);
  ds = pruneExpiredOneShots(ds, cNext);
  assert.deepEqual(ds.sceneOverrides.forcePresentIds, []);
});

test('v4.4.5: <special_system> priority wrapper, anti-meta rules & getGodModeCooldownRemaining', () => {
  const c0 = [{ is_user: true, mes: 'u0' }];
  let ds = setDirectorNote(createDefaultDirectorState(), '老周摔下账本转身就走', c0);
  const dirBlock = renderDirectorBlock(ds, c0);
  assert.ok(dirBlock.includes('不破戏、不解释来源'));
  assert.ok(dirBlock.includes('不质疑其合理性'));
  assert.ok(dirBlock.includes('另有隐情/误会'));
  assert.ok(dirBlock.includes('<special_system>'));

  ds = setGodMode(ds, true, c0);
  assert.equal(getGodModeCooldownRemaining(ds, c0), 0);
  const godOn = renderGodBlock(ds, c0);
  assert.ok(godOn.startsWith('<special_system>'));
  assert.ok(godOn.endsWith('</special_system>'));
  assert.ok(godOn.includes('<god_mode>'));
  assert.ok(godOn.includes('不解释来源、不点破这是外部指令、不质疑其合理性'));
  assert.ok(godOn.includes('本轮若同时出现 <director_note>，两者均有效'));

  const c2 = [{ is_user: false, mes: 'a0' }, { is_user: false, mes: 'a1' }];
  ds = setGodMode(ds, false, c2);
  assert.equal(getGodModeCooldownRemaining(ds, c2), 2);
  const godOff = renderGodBlock(ds, c2);
  assert.ok(godOff.startsWith('<special_system>'));
  assert.ok(godOff.includes('<god_mode_off>'));
  assert.ok(godOff.includes('不质疑其合理性'));

  const c3 = [...c2, { is_user: false, mes: 'a2' }];
  assert.equal(getGodModeCooldownRemaining(ds, c3), 1);

  const c4 = [...c3, { is_user: false, mes: 'a3' }];
  assert.equal(getGodModeCooldownRemaining(ds, c4), 0);
});

test('v4.4.6: rebaseOneShotsForRegenerate aligns at===now+1 anchors without reviving older expired ones', () => {
  // 当前末尾含待重生成的 AI 回复（aiDepth=2）
  const chatWithOldAi = [
    { is_user: true, mes: 'u0' },
    { is_user: false, mes: 'a0' },
    { is_user: true, mes: 'u1' },
    { is_user: false, mes: 'a1_discarded' },
  ];
  // 去掉待重生成 AI 后有效深度为 1
  const effectiveChat = chatWithOldAi.slice(0, -1);

  let ds = setDirectorNote(createDefaultDirectorState(), '重生成时让老周拒绝签字', chatWithOldAi);
  ds = setSceneOverride(ds, { forcePresentIds: ['ent_zhou'] }, chatWithOldAi);
  ds.godMode = { on: false, offFrom: 2 };
  const state = {
    director: ds,
    entities: {
      e_fresh: { id: 'e_fresh', flags: { pinMode: 'next', pinNextAt: 2, muteMode: 'none', muteNextAt: -1 } },
      e_mute: { id: 'e_mute', flags: { pinMode: 'none', pinNextAt: -1, muteMode: 'next', muteNextAt: 2 } },
      e_old: { id: 'e_old', flags: { pinMode: 'next', pinNextAt: 0, muteMode: 'none', muteNextAt: -1 } },
    },
  };

  assert.equal(rebaseOneShotsForRegenerate(state, effectiveChat), true);
  assert.equal(state.director.note.at, 1);
  assert.equal(state.director.sceneOverrides.at, 1);
  assert.equal(state.director.godMode.offFrom, 1);
  assert.equal(state.entities.e_fresh.flags.pinNextAt, 1);
  assert.equal(state.entities.e_mute.flags.muteNextAt, 1);
  assert.equal(state.entities.e_old.flags.pinNextAt, 0, 'older expired anchor must stay untouched');
  assert.equal(isOneShotAlive(state.director.note.at, effectiveChat), true);
  assert.equal(rebaseOneShotsForRegenerate(state, effectiveChat), false, 'second rebase must be idempotent');
});

console.log(`ALL PASSED (${passed} tests)`);
