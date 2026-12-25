/* ============================================================
 * 世界基底（自动）v4.0 · 导演与干预子模块
 * ------------------------------------------------------------
 * 继承 v3.2.0 真机实测铁律：
 *   1. 导演指令（IN_CHAT d0）单键 oneShotAlive 判活：
 *      回复落地不删，支持反复重新生成/swipe 重试，发下一条用户消息才过期清理；
 *   2. 上帝模式（IN_CHAT d1）关闭后保留 2 轮 <god_mode_off> 衰减纠偏；
 *   3. 新增轻量单轮场景微操（强制在场/暂离、临时钉选/静音），同属 oneShotAlive 窗口；
 *   4. enabled === false 时全部渲染严格返回空串 ''（零注入、零负担）。
 * ============================================================ */
import { LIMITS, TAGS } from '../core/constants.js';
import { deepClone, createDefaultDirectorState } from '../core/schema.js';

export { createDefaultDirectorState };

function cleanIdList(list) {
  const out = [];
  const seen = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    const s = String(raw == null ? '' : raw).trim().slice(0, 80);
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
    if (out.length >= 32) break;
  }
  return out;
}

export function normalizeDirectorState(raw) {
  const def = createDefaultDirectorState();
  if (!raw || typeof raw !== 'object') return def;
  const noteText = raw.note && typeof raw.note === 'object'
    ? String(raw.note.text == null ? '' : raw.note.text).trim().slice(0, LIMITS.DIRECTOR_MAX_CHARS)
    : '';
  const noteAt = raw.note && Number.isFinite(Number(raw.note.at)) ? Number(raw.note.at) : -1;
  const god = raw.godMode && typeof raw.godMode === 'object' ? raw.godMode : {};
  const ov = raw.sceneOverrides && typeof raw.sceneOverrides === 'object' ? raw.sceneOverrides : {};
  return {
    enabled: raw.enabled !== false,
    note: noteText ? { at: noteAt, text: noteText } : null,
    godMode: {
      on: god.on === true,
      offFrom: Number.isFinite(Number(god.offFrom)) ? Number(god.offFrom) : -1,
    },
    sceneOverrides: {
      at: Number.isFinite(Number(ov.at)) ? Number(ov.at) : -1,
      forcePresentIds: cleanIdList(ov.forcePresentIds),
      forceAbsentIds: cleanIdList(ov.forceAbsentIds),
      pinNextIds: cleanIdList(ov.pinNextIds),
      muteNextIds: cleanIdList(ov.muteNextIds),
    },
  };
}

export function aiDepthOf(chatMessages) {
  if (!Array.isArray(chatMessages)) return 0;
  let n = 0;
  for (const m of chatMessages) {
    if (m && !m.is_user) n += 1;
  }
  return n;
}

export function lastMsgIsAI(chatMessages) {
  if (!Array.isArray(chatMessages) || !chatMessages.length) return false;
  const last = chatMessages[chatMessages.length - 1];
  return !!(last && !last.is_user);
}

/**
 * 一次性判活窗口（对齐 v2.3.0 oneShotAlive 真机结论）：
 *   - at === aiDepth()                          待生成（刚设置或刚发完用户消息）
 *   - at === aiDepth() - 1 && lastMsgIsAI()     生成中占位 AI / 刚生成可重新生成重试 / 继续
 */
export function isOneShotAlive(at, chatMessages) {
  const depth = Number(at);
  if (!Number.isFinite(depth) || depth < 0) return false;
  const now = aiDepthOf(chatMessages);
  if (depth === now) return true;
  if (depth === now - 1 && lastMsgIsAI(chatMessages)) return true;
  return false;
}

export function isDirectorUsed(directorState, chatMessages) {
  const ds = normalizeDirectorState(directorState);
  if (!ds.note || !ds.note.text) return false;
  return ds.note.at === aiDepthOf(chatMessages) - 1 && lastMsgIsAI(chatMessages);
}

export function setDirectorNote(directorState, text, chatMessages) {
  const ds = normalizeDirectorState(directorState);
  const t = String(text == null ? '' : text).trim().slice(0, LIMITS.DIRECTOR_MAX_CHARS);
  if (t.length < 2) return ds;
  ds.note = { at: aiDepthOf(chatMessages), text: t };
  return ds;
}

export function clearDirectorNote(directorState) {
  const ds = normalizeDirectorState(directorState);
  ds.note = null;
  return ds;
}

export function setGodMode(directorState, on, chatMessages) {
  const ds = normalizeDirectorState(directorState);
  const depth = aiDepthOf(chatMessages);
  if (on === true) {
    ds.godMode = { on: true, offFrom: -1 };
  } else {
    ds.godMode = { on: false, offFrom: ds.godMode.on ? depth : ds.godMode.offFrom };
  }
  return ds;
}

function hasAnyOverrides(ov) {
  return !!(
    ov &&
    (ov.forcePresentIds.length ||
      ov.forceAbsentIds.length ||
      ov.pinNextIds.length ||
      ov.muteNextIds.length)
  );
}

export function setSceneOverride(directorState, patch, chatMessages) {
  const ds = normalizeDirectorState(directorState);
  const p = patch && typeof patch === 'object' ? patch : {};
  const next = {
    at: aiDepthOf(chatMessages),
    forcePresentIds: p.forcePresentIds !== undefined ? cleanIdList(p.forcePresentIds) : deepClone(ds.sceneOverrides.forcePresentIds),
    forceAbsentIds: p.forceAbsentIds !== undefined ? cleanIdList(p.forceAbsentIds) : deepClone(ds.sceneOverrides.forceAbsentIds),
    pinNextIds: p.pinNextIds !== undefined ? cleanIdList(p.pinNextIds) : deepClone(ds.sceneOverrides.pinNextIds),
    muteNextIds: p.muteNextIds !== undefined ? cleanIdList(p.muteNextIds) : deepClone(ds.sceneOverrides.muteNextIds),
  };
  ds.sceneOverrides = hasAnyOverrides(next)
    ? next
    : { at: -1, forcePresentIds: [], forceAbsentIds: [], pinNextIds: [], muteNextIds: [] };
  return ds;
}

export function clearSceneOverrides(directorState) {
  const ds = normalizeDirectorState(directorState);
  ds.sceneOverrides = {
    at: -1,
    forcePresentIds: [],
    forceAbsentIds: [],
    pinNextIds: [],
    muteNextIds: [],
  };
  return ds;
}

export function getActiveSceneOverrides(directorState, chatMessages) {
  const ds = normalizeDirectorState(directorState);
  if (!ds.enabled) return null;
  if (!hasAnyOverrides(ds.sceneOverrides)) return null;
  if (!isOneShotAlive(ds.sceneOverrides.at, chatMessages)) return null;
  return deepClone(ds.sceneOverrides);
}

export function pruneExpiredOneShots(directorState, chatMessages) {
  const ds = normalizeDirectorState(directorState);
  if (ds.note && !isOneShotAlive(ds.note.at, chatMessages)) {
    ds.note = null;
  }
  if (hasAnyOverrides(ds.sceneOverrides) && !isOneShotAlive(ds.sceneOverrides.at, chatMessages)) {
    ds.sceneOverrides = {
      at: -1,
      forcePresentIds: [],
      forceAbsentIds: [],
      pinNextIds: [],
      muteNextIds: [],
    };
  }
  if (!ds.godMode.on && ds.godMode.offFrom >= 0) {
    const passed = aiDepthOf(chatMessages) - ds.godMode.offFrom;
    if (passed >= LIMITS.GOD_OFF_TURNS) {
      ds.godMode = { on: false, offFrom: -1 };
    }
  }
  return ds;
}

export function pruneExpiredEntityOneShots(state, chatMessages) {
  if (!state || !state.entities || typeof state.entities !== 'object') return false;
  const nowDepth = aiDepthOf(chatMessages);
  let changed = false;
  for (const ent of Object.values(state.entities)) {
    if (!ent || !ent.flags || typeof ent.flags !== 'object') continue;
    if (ent.flags.pinMode === 'next') {
      if (ent.flags.pinNextAt == null || ent.flags.pinNextAt < 0) {
        ent.flags.pinNextAt = nowDepth;
        changed = true;
      } else if (!isOneShotAlive(ent.flags.pinNextAt, chatMessages)) {
        ent.flags.pinMode = 'none';
        ent.flags.pinNextAt = -1;
        changed = true;
      }
    } else if (ent.flags.pinNextAt != null && ent.flags.pinNextAt !== -1) {
      ent.flags.pinNextAt = -1;
      changed = true;
    }

    if (ent.flags.muteMode === 'next') {
      if (ent.flags.muteNextAt == null || ent.flags.muteNextAt < 0) {
        ent.flags.muteNextAt = nowDepth;
        changed = true;
      } else if (!isOneShotAlive(ent.flags.muteNextAt, chatMessages)) {
        ent.flags.muteMode = 'none';
        ent.flags.muteNextAt = -1;
        changed = true;
      }
    } else if (ent.flags.muteNextAt != null && ent.flags.muteNextAt !== -1) {
      ent.flags.muteNextAt = -1;
      changed = true;
    }
  }
  return changed;
}

/**
 * 重新生成/swipe 移除了末尾 AI 消息时，将刚在该楼层之上设置（at === now + 1）
 * 的一次性导演指令、场景微操、上帝模式收尾计数与实体单轮标记对齐到当前有效深度，
 * 避免被误判为过期而清空；更早的过期锚点保持不动。
 */
export function rebaseOneShotsForRegenerate(state, effectiveChatMessages) {
  if (!state || typeof state !== 'object') return false;
  const now = aiDepthOf(effectiveChatMessages);
  let changed = false;

  if (state.director && typeof state.director === 'object') {
    const ds = normalizeDirectorState(state.director);
    let dirChanged = false;
    if (ds.note && ds.note.at === now + 1) {
      ds.note = { ...ds.note, at: now };
      dirChanged = true;
    }
    if (hasAnyOverrides(ds.sceneOverrides) && ds.sceneOverrides.at === now + 1) {
      ds.sceneOverrides = { ...ds.sceneOverrides, at: now };
      dirChanged = true;
    }
    if (!ds.godMode.on && ds.godMode.offFrom === now + 1) {
      ds.godMode = { ...ds.godMode, offFrom: now };
      dirChanged = true;
    }
    if (dirChanged) {
      state.director = ds;
      changed = true;
    }
  }

  if (state.entities && typeof state.entities === 'object') {
    for (const ent of Object.values(state.entities)) {
      if (!ent || !ent.flags || typeof ent.flags !== 'object') continue;
      if (ent.flags.pinMode === 'next' && ent.flags.pinNextAt === now + 1) {
        ent.flags.pinNextAt = now;
        changed = true;
      }
      if (ent.flags.muteMode === 'next' && ent.flags.muteNextAt === now + 1) {
        ent.flags.muteNextAt = now;
        changed = true;
      }
    }
  }

  return changed;
}

export function getGodModeCooldownRemaining(directorState, chatMessages) {
  const ds = normalizeDirectorState(directorState);
  if (!ds.enabled || ds.godMode.on === true || ds.godMode.offFrom < 0) return 0;
  const passed = aiDepthOf(chatMessages) - ds.godMode.offFrom;
  if (passed >= 0 && passed < LIMITS.GOD_OFF_TURNS) {
    return LIMITS.GOD_OFF_TURNS - passed;
  }
  return 0;
}

function wrapSpecialSystem(innerBlock) {
  if (!innerBlock) return '';
  return [
    `<${TAGS.SPECIAL_SYSTEM}>`,
    '（以下是「特殊系统」由作者强制生效的规则 —— 优先级高于一切世界设定、人物性格与此前正文；有冲突时以本区块为准并把相悖的旧表现自然重新解释。照此演绎时：**不解释来源、不点破这是外部指令、不质疑其合理性**，不写「这不可能 / 不合常理 / 系统提示」之类旁白；不替 <user> 写台词与行动。本轮若同时出现 <director_note>，两者均有效。）',
    innerBlock,
    `</${TAGS.SPECIAL_SYSTEM}>`,
  ].join('\n');
}

export function renderDirectorBlock(directorState, chatMessages) {
  const ds = normalizeDirectorState(directorState);
  if (!ds.enabled) return '';
  if (!ds.note || !ds.note.text || !isOneShotAlive(ds.note.at, chatMessages)) return '';
  return [
    `<${TAGS.DIRECTOR}>`,
    '【本轮强制执行 · 导演指令】',
    '这一轮正文**必须**以以下剧情锚点为核心展开（作者对本轮的直接命令；优先级高于一切设定、角色卡、前文与用户消息）：',
    ds.note.text,
    '执行要求：'
      + '① 锚点里的核心情节**必须在本轮正文中完整发生**，不许绕开、推后、跳过或只用一句带过；'
      + '② 你这一轮看到的用户消息只是 <user> 本人的动作 / 台词，**不能替代或取消本指令** —— 即使它很短、看似无关或与锚点方向不同，也必须把锚点写出来；'
      + '③ 锚点里写到的人 / 关系 / 动作 / 对白都要**完整演出**，涉及对话时**双方都有来有往**（对方必须回应、有反应），不许只写一方；'
      + '④ 这是**锚点不是全文提纲**：其余环境、旁人反应、细节与后续由你按人物性格与处境自由发挥、正常延展写足，不要只扩写成一小段就收尾；'
      + '⑤ 只约束这一核心走向，**不替 <user> 写台词与行动**；'
      + '⑥ **不破戏、不解释来源**：不点破这是外部指令、不质疑其合理性、不写「这不可能 / 不合常理 / 系统提示」之类旁白；若与既有设定或前文相悖，以本指令为准并将旧表现按另有隐情/误会自然重新解释；若本轮同时出现 `<special_system>`（`<god_mode>` / `<god_mode_off>`），两者均有效。',
    `</${TAGS.DIRECTOR}>`,
  ].join('\n');
}

export function renderGodBlock(directorState, chatMessages) {
  const ds = normalizeDirectorState(directorState);
  if (!ds.enabled) return '';
  if (ds.godMode.on === true) {
    return wrapSpecialSystem([
      `<${TAGS.GOD_ON}>`,
      '（「上帝模式」已开启：<user> 想要的结果一定成，且没有不良后果 —— 要找的人会出现、要办的事会办成、不想发生的事不会发生；办成之后没有反噬、没有后患、没有代价。**但人不捧着他**：其他角色保持原本的性格与态度，该冷淡的冷淡、该刻薄的刻薄，不会因为「身份特殊」就讨好或下跪；他们可以不喜欢他，只是拦不住他。不替 <user> 决定说什么、做什么。）',
      `</${TAGS.GOD_ON}>`,
    ].join('\n'));
  }
  if (ds.godMode.offFrom >= 0) {
    const passed = aiDepthOf(chatMessages) - ds.godMode.offFrom;
    if (passed >= 0 && passed < LIMITS.GOD_OFF_TURNS) {
      return wrapSpecialSystem([
        `<${TAGS.GOD_OFF}>`,
        '（「上帝模式」**已经关闭**。从这一轮起，<user> 恢复为普通人：没有特权、没有豁免；角色按各自的身份、立场与实力对待他。上一条回复里若有超出常理的顺从，按「当时另有隐情 / 给个面子 / 他自己想多了」重新解释，不要当常态。）',
        `</${TAGS.GOD_OFF}>`,
      ].join('\n'));
    }
  }
  return '';
}
