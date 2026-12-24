/* ============================================================
 * 世界基底（自动）v4.0 · 语义 XML 渲染器与信息差红线收集器
 * ------------------------------------------------------------
 * 严格落实设计方案 4.2（动静分槽）与 4.6（排版与信息差防穿帮）：
 *   - wb4_rules_top   : IN_PROMPT d0  极低变动（利好 Prompt Cache），不含任何 <world_edit> 指令
 *   - wb4_canon_mid   : BEFORE_PROMPT d0  低频变化（归档章节 + 非在场 L1 + L0 名录）
 *   - wb4_scene_d1    : IN_CHAT d1  每轮动态（场景 + 在场 L2/L1 + 信息差红线 + 近期事件 + 线索 + 上帝模式）
 *   - wb4_director_d0 : IN_CHAT d0  一次性最高权重（导演指令）
 * ============================================================ */
import { SLOTS, TAGS, USER_TOKEN } from '../core/constants.js';
import { isRuleCategory } from '../core/schema.js';
import { renderDirectorBlock, renderGodBlock } from '../director/director.js';

export const BUILTIN_CORE_RULE_PROMPT = [
  '<world_base_rules>',
  '以下世界档案、实时状态、编年史与线索由系统维护并按需注入，是你演绎当前世界的唯一事实依据：',
  '1. 基底即事实：`<world_entities>` 与 `<world_laws>` 中的角色性格、身份、能力、外貌、背景、关系、势力、器物与规则都是一向如此的既有事实，必须严格照此演绎。',
  '2. 设定优先于既有剧情：作者新增或修改设定后立即成立并视为「一直如此」，不解释来历、不惊讶追问；与新设定相悖的旧表现按另有隐情或误会重新解释，绝不沿用旧状态。',
  '3. 严守场景与状态：严格遵循 `<scene_now>` 的时间、地点与在场名单，以及各实体的实时状态（位置、伤势、情绪、持物），不得凭空瞬移或重置状态。',
  '4. 读准关系与秘密边界：准确按双方称谓演绎关系，不可反读；若出现 `<secret_boundaries>`，必须严格遵守知情者范围，严禁让不知情角色说破、暗示或表现得提前知晓秘密（保密管嘴不管手）。',
  '5. 是底色不是结局：设定决定世界的本来面貌与人物基础，角色如何回应由其性格、立场与处境自然推出，不强行顺从。',
  '6. 名录与编年史由后台系统自动维护：`<world_index>` 表示世界内已存在的设定，避免起冲突新名；`<chronicle>` 中的往事默认已经发生。你只需专注高质量正文演绎，无需在正文末尾附加任何设定更新、摘要或元数据区块。',
  '</world_base_rules>',
].join('\n');

function defaultEstimateTokens(text) {
  const s = String(text || '');
  if (!s) return 0;
  let cjk = 0;
  let other = 0;
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if ((code >= 0x4e00 && code <= 0x9fff) || (code >= 0x3400 && code <= 0x4dbf) || (code >= 0x3000 && code <= 0x303f) || (code >= 0xff00 && code <= 0xffef)) {
      cjk += 1;
    } else {
      other += 1;
    }
  }
  return Math.ceil(cjk * 0.7 + other / 3.8);
}

function catNameOf(state, catId) {
  const cat = (state && Array.isArray(state.categories) ? state.categories : []).find((c) => c.id === catId);
  return cat ? cat.name : '其他';
}

function entityDisplayName(state, idOrName) {
  const s = String(idOrName || '').trim();
  if (!s) return '';
  if (s === USER_TOKEN) return '<user>';
  const ent = state && state.entities && state.entities[s];
  return ent ? ent.name : s;
}

function formatStateLine(state, ent) {
  if (!ent || !ent.state) return '';
  const parts = [];
  if (ent.state.locationText) parts.push(`位置=${ent.state.locationText}`);
  else if (ent.state.locationId && state.entities[ent.state.locationId]) {
    parts.push(`位置=${state.entities[ent.state.locationId].name}`);
  }
  if (ent.state.statusText) parts.push(`状态=${ent.state.statusText}`);
  const fieldLabels = {};
  for (const fd of (state && Array.isArray(state.stateFieldsSchema) ? state.stateFieldsSchema : [])) {
    if (fd && fd.key) fieldLabels[fd.key] = fd.label || fd.key;
  }
  for (const [k, v] of Object.entries(ent.state.fields || {})) {
    if (!v) continue;
    parts.push(`${fieldLabels[k] || k}=${v}`);
  }
  if (Array.isArray(ent.state.inventory) && ent.state.inventory.length) {
    parts.push(`持物=${ent.state.inventory.join('、')}`);
  }
  return parts.join(' | ');
}

function formatEntityRelations(state, ent, limit = 6) {
  const rels = Object.values((state && state.relations) || {}).filter(
    (r) => r && (r.fromId === ent.id || r.toId === ent.id)
  );
  if (!rels.length) return '';
  const chunks = [];
  for (const r of rels.slice(0, limit)) {
    const isFrom = r.fromId === ent.id;
    const otherId = isFrom ? r.toId : r.fromId;
    const otherName = entityDisplayName(state, otherId);
    const selfRole = String(isFrom ? (r.labelAB || '') : (r.labelBA || '')).trim();
    const otherRole = String(isFrom ? (r.labelBA || '') : (r.labelAB || '')).trim();
    let label = '';
    if (otherRole && selfRole && otherRole !== selfRole) {
      label = `对方是${otherRole}，本方是${selfRole}`;
    } else if (otherRole) {
      label = otherRole;
    } else if (selfRole) {
      label = `本方是其${selfRole}`;
    }
    const secretMark = r.visibility === 'secret' ? '·秘密' : '';
    const notePart = r.note ? `/${r.note}` : '';
    chunks.push(`与 ${otherName}（${label}${notePart}${secretMark}）`);
  }
  return chunks.join('；');
}

export function formatEntityL2(state, ent) {
  if (!ent) return '';
  const cat = catNameOf(state, ent.catId);
  const aliasPart = Array.isArray(ent.aliases) && ent.aliases.length
    ? `（别名: ${ent.aliases.filter((a) => a !== ent.name).slice(0, 8).join('、')}）`
    : '';
  const cleanAlias = aliasPart === '（别名: ）' ? '' : aliasPart;
  const lines = [`【${cat}】${ent.name}${cleanAlias}`];
  if (ent.canon && ent.canon.summary) {
    lines.push(`  核心: ${ent.canon.summary}`);
  }
  const stLine = formatStateLine(state, ent);
  if (stLine) lines.push(`  状态: ${stLine}`);
  const relLine = formatEntityRelations(state, ent, 24);
  if (relLine) lines.push(`  关系: ${relLine}`);
  return lines.join('\n');
}

export function formatEntityL1(state, ent) {
  if (!ent) return '';
  const cat = catNameOf(state, ent.catId);
  const lines = [`【${cat}·概要】${ent.name}`];
  if (ent.lod && ent.lod.l1) {
    lines.push(`  概要: ${ent.lod.l1}`);
  } else if (ent.canon && ent.canon.summary) {
    lines.push(`  概要: ${ent.canon.summary.slice(0, 180)}`);
  }
  const stLine = formatStateLine(state, ent);
  if (stLine) lines.push(`  状态: ${stLine}`);
  const relLine = formatEntityRelations(state, ent, 8);
  if (relLine) lines.push(`  关系: ${relLine}`);
  return lines.join('\n');
}

export function formatEntityL0(state, ent) {
  if (!ent) return '';
  if (ent.lod && ent.lod.l0) return ent.lod.l0;
  return `${ent.name}(${catNameOf(state, ent.catId)})`;
}

export function formatChronicleChapter(ch) {
  if (!ch) return '';
  const facts = Array.isArray(ch.keyFacts) && ch.keyFacts.length
    ? `｜要点: ${ch.keyFacts.join('；')}`
    : '';
  return `[章节归档] ${ch.title}: ${ch.summary}${facts}`;
}

export function formatChronicleEvent(state, ev) {
  if (!ev) return '';
  const tags = [];
  if (ev.floorIndex >= 0) tags.push(`#${ev.floorIndex}`);
  if (ev.inWorldTime) tags.push(ev.inWorldTime);
  if (ev.locationId && state.entities[ev.locationId]) tags.push(state.entities[ev.locationId].name);
  const prefix = tags.length ? `(${tags.join('·')}) ` : '';
  return `- ${prefix}${ev.title}：${ev.detail}`;
}

export function formatThreadLine(state, th) {
  if (!th) return '';
  const kindMap = { foreshadow: '伏笔', clue: '线索', quest: '任务', mystery: '谜团' };
  const statusMap = { active: '活跃', dormant: '休眠', resolved: '已解', abandoned: '已弃' };
  const rels = (th.relatedEntityIds || [])
    .map((id) => entityDisplayName(state, id))
    .filter(Boolean);
  const relText = rels.length ? `（关联: ${rels.join('、')}）` : '';
  const latestProg = Array.isArray(th.progress) && th.progress.length
    ? ` — ${th.progress[th.progress.length - 1].note}`
    : (th.detail ? ` — ${th.detail}` : '');
  return `- [${kindMap[th.kind] || '线索'}·${statusMap[th.status] || th.status}] ${th.title}${relText}${latestProg}`;
}

export function formatGoalHint(goal) {
  if (!goal) return '';
  const kindLabel = goal.kind === 'modify' ? '修改' : (goal.kind === 'auto' ? '自动判断' : '建设');
  const catPart = goal.cat ? ` [${goal.cat}]` : '';
  const needPart = goal.kind === 'build' && goal.need > 0 ? `（计划新增 ${goal.need} 条）` : '';
  return `- [${kindLabel}]${catPart} ${goal.text}${needPart}`;
}

export function formatSceneNow(state) {
  const sc = state && state.scene;
  if (!sc) return '';
  const hasAny = sc.inWorldTime || sc.locationName || (sc.presentEntityIds && sc.presentEntityIds.length) || sc.atmosphere;
  if (!hasAny) return '';
  const lines = [];
  const head = [];
  if (sc.inWorldTime) head.push(`时间: ${sc.inWorldTime}`);
  if (sc.locationName) head.push(`地点: ${sc.locationName}`);
  if (head.length) lines.push(head.join(' | '));
  if (Array.isArray(sc.presentEntityIds) && sc.presentEntityIds.length) {
    const names = sc.presentEntityIds.map((id) => entityDisplayName(state, id)).filter(Boolean);
    if (names.length) lines.push(`在场角色: ${names.join(', ')}`);
  }
  if (sc.atmosphere) lines.push(`当前局面: ${sc.atmosphere}`);
  return lines.length ? `<${TAGS.SCENE}>\n${lines.join('\n')}\n</${TAGS.SCENE}>` : '';
}

function formatKnownLine(state, knownBy, labelText, presentEntityIds) {
  const knownIds = new Set(knownBy || []);
  const knownNames = (knownBy || []).map((id) => entityDisplayName(state, id)).filter(Boolean);
  const unaware = (presentEntityIds || [])
    .filter((pid) => pid !== USER_TOKEN && !knownIds.has(pid))
    .map((pid) => entityDisplayName(state, pid))
    .filter(Boolean);
  const knownLabel = knownNames.length ? knownNames.join('、') : '无人';
  const unawarePart = unaware.length ? `（${unaware.join('、')}不知情）` : '（其余在场者均不知情）';
  return `- [仅知情: ${knownLabel}] ${labelText}${unawarePart}`;
}

export function collectSecretBoundaries(state, allocation, presentEntityIds = [], extraEntities = []) {
  const lines = [];
  const seen = new Set();
  const pushUnique = (line) => {
    if (!line || seen.has(line)) return;
    seen.add(line);
    lines.push(line);
  };

  const selEntities = [
    ...((allocation && allocation.selectedEntities && allocation.selectedEntities.L2) || []),
    ...((allocation && allocation.selectedEntities && allocation.selectedEntities.L1) || []),
    ...(Array.isArray(extraEntities) ? extraEntities : []),
  ];
  const selEntitySet = new Set(selEntities.map((e) => e && e.id).filter(Boolean));
  const presentSet = new Set(presentEntityIds || []);

  // 1. 实体自身秘密与 canon.secrets
  for (const ent of selEntities) {
    if (!ent) continue;
    if (ent.visibility === 'secret') {
      pushUnique(formatKnownLine(state, ent.knownBy, `${ent.name} 的存在/核心身份`, presentEntityIds));
    }
    for (const sec of (ent.canon && Array.isArray(ent.canon.secrets) ? ent.canon.secrets : [])) {
      pushUnique(formatKnownLine(state, sec.knownBy, `${ent.name}：${sec.text}`, presentEntityIds));
    }
  }

  // 2. 涉及在场或选中实体的秘密关系
  for (const rel of Object.values((state && state.relations) || {})) {
    if (!rel || rel.visibility !== 'secret') continue;
    if (selEntitySet.has(rel.fromId) || selEntitySet.has(rel.toId) || presentSet.has(rel.fromId) || presentSet.has(rel.toId)) {
      const aName = entityDisplayName(state, rel.fromId);
      const bName = entityDisplayName(state, rel.toId);
      const label = rel.labelAB || rel.labelBA || '秘密关系';
      pushUnique(formatKnownLine(state, rel.knownBy, `${aName}与${bName}的秘密关系（${label}）`, presentEntityIds));
    }
  }

  // 3. 选中的秘密编年史事件
  for (const ev of (allocation && allocation.selectedEvents) || []) {
    if (ev && ev.visibility === 'secret') {
      pushUnique(formatKnownLine(state, ev.knownBy, `事件「${ev.title}」：${ev.detail}`, presentEntityIds));
    }
  }

  // 4. 选中的秘密伏笔/线索
  for (const th of (allocation && allocation.selectedThreads) || []) {
    if (th && th.visibility === 'secret') {
      pushUnique(formatKnownLine(state, th.knownBy, `秘密线索「${th.title}」`, presentEntityIds));
    }
  }

  return lines;
}

export function renderRulesTopSlot(state, alwaysOnEntities = []) {
  const hasAnyEntities = state && state.entities && Object.keys(state.entities).length > 0;
  const hasScene = !!(state && state.scene && (state.scene.locationName || state.scene.inWorldTime || (state.scene.presentEntityIds && state.scene.presentEntityIds.length)));
  const hasChronicle = !!(state && state.chronicle && ((state.chronicle.events && state.chronicle.events.length) || (state.chronicle.chapters && state.chronicle.chapters.length)));
  const hasThreads = !!(state && state.threads && Object.keys(state.threads).length);
  const hasGoals = !!(state && state.goals && Object.values(state.goals).some((g) => g.on && !g.done));

  if (!alwaysOnEntities.length && !hasAnyEntities && !hasScene && !hasChronicle && !hasThreads && !hasGoals) {
    return '';
  }

  const parts = [BUILTIN_CORE_RULE_PROMPT];
  const ruleLines = alwaysOnEntities
    .filter((ent) => ent && isRuleCategory(state, ent.catId) && ent.canon && ent.canon.summary)
    .map((ent) => `- [${ent.name}] ${ent.canon.summary}`);
  if (ruleLines.length) {
    parts.push(`<world_laws>\n${ruleLines.join('\n')}\n</world_laws>`);
  }
  return parts.join('\n\n');
}

export function renderSlotsPayload(state, allocation, chatMessages = [], opts = {}) {
  const est = typeof opts.tokenEstimator === 'function' ? opts.tokenEstimator : defaultEstimateTokens;
  const alwaysOnEntities = Array.isArray(opts.alwaysOnEntities)
    ? opts.alwaysOnEntities
    : Object.values((state && state.entities) || {}).filter((e) => e.flags && e.flags.enabled && e.flags.alwaysOn && e.flags.muteMode === 'none');
  const alwaysOnRules = alwaysOnEntities.filter((e) => e && isRuleCategory(state, e.catId));
  const alwaysOnChars = alwaysOnEntities.filter((e) => e && !isRuleCategory(state, e.catId));

  const presentIds = (state && state.scene && Array.isArray(state.scene.presentEntityIds))
    ? state.scene.presentEntityIds
    : [];
  const presentSet = new Set(presentIds);

  // 1. wb4_rules_top（高度稳定，利好 Prompt Cache；仅放常驻规则）
  const rulesTop = renderRulesTopSlot(state, alwaysOnRules);

  // 2. wb4_canon_mid（低频变化：章节归档 + 非在场 L1 + L0 名录）
  const midParts = [];
  const chapters = (allocation && allocation.selectedChapters) || [];
  if (chapters.length) {
    midParts.push(`<${TAGS.CHRONICLE}_archive>\n${chapters.map((ch) => formatChronicleChapter(ch)).join('\n')}\n</${TAGS.CHRONICLE}_archive>`);
  }
  const bgL1 = ((allocation && allocation.selectedEntities && allocation.selectedEntities.L1) || [])
    .filter((e) => !presentSet.has(e.id));
  if (bgL1.length) {
    midParts.push(`<background_entities>\n${bgL1.map((e) => formatEntityL1(state, e)).join('\n\n')}\n</background_entities>`);
  }
  const l0List = (allocation && allocation.selectedEntities && allocation.selectedEntities.L0) || [];
  if (l0List.length) {
    midParts.push(`<${TAGS.INDEX}>\n已知存在：${l0List.map((e) => formatEntityL0(state, e)).join(' | ')}\n</${TAGS.INDEX}>`);
  }
  const canonMid = midParts.join('\n\n');

  // 3. wb4_scene_d1（每轮动态：贴近对话末尾，常驻非规则条目在此带完整人设、状态与全部关系）
  const d1Parts = [];
  const sceneBlock = formatSceneNow(state);
  if (sceneBlock) d1Parts.push(sceneBlock);

  const l2Ids = new Set();
  const activeEntities = [];
  for (const e of alwaysOnChars) {
    if (!e || l2Ids.has(e.id)) continue;
    l2Ids.add(e.id);
    activeEntities.push(formatEntityL2(state, e));
  }
  for (const e of ((allocation && allocation.selectedEntities && allocation.selectedEntities.L2) || [])) {
    if (!e || l2Ids.has(e.id)) continue;
    l2Ids.add(e.id);
    activeEntities.push(formatEntityL2(state, e));
  }
  for (const e of ((allocation && allocation.selectedEntities && allocation.selectedEntities.L1) || [])) {
    if (!e || !presentSet.has(e.id) || l2Ids.has(e.id)) continue;
    activeEntities.push(formatEntityL1(state, e));
  }
  if (activeEntities.filter(Boolean).length) {
    const closeAnchor = '【最高铁律】以下档案中的角色人设、能力、实时状态与关系均为既成事实，优先于此前聊天惯性；如有新增或修改，立即按新设定自然演绎。';
    d1Parts.push(`<${TAGS.ENTITIES}>\n${closeAnchor}\n\n${activeEntities.filter(Boolean).join('\n\n')}\n</${TAGS.ENTITIES}>`);
  }

  const secretLines = collectSecretBoundaries(state, allocation, presentIds, alwaysOnChars);
  if (secretLines.length) {
    d1Parts.push(`<${TAGS.SECRETS}>\n信息差红线（严禁向不知情角色泄露或暗示以下秘密）：\n${secretLines.join('\n')}\n</${TAGS.SECRETS}>`);
  }

  const recentEvents = (allocation && allocation.selectedEvents) || [];
  if (recentEvents.length) {
    d1Parts.push(`<${TAGS.CHRONICLE}>\n[近期事件]\n${recentEvents.map((ev) => formatChronicleEvent(state, ev)).join('\n')}\n</${TAGS.CHRONICLE}>`);
  }

  const threads = (allocation && allocation.selectedThreads) || [];
  if (threads.length) {
    d1Parts.push(`<${TAGS.THREADS}>\n${threads.map((th) => formatThreadLine(state, th)).join('\n')}\n</${TAGS.THREADS}>`);
  }

  const goals = (allocation && allocation.selectedGoals) || [];
  if (goals.length) {
    d1Parts.push(`<setting_goals>\n（渐进设定方向：自然铺陈，不强行打断当前剧情）\n${goals.map((g) => formatGoalHint(g)).join('\n')}\n</setting_goals>`);
  }

  const godBlock = state && state.director ? renderGodBlock(state.director, chatMessages) : '';
  if (godBlock) d1Parts.push(godBlock);

  const sceneD1 = d1Parts.join('\n\n');

  // 4. wb4_director_d0（一次性最高权重）
  const directorD0 = state && state.director ? renderDirectorBlock(state.director, chatMessages) : '';

  const slots = {
    [SLOTS.RULES_TOP]: rulesTop,
    [SLOTS.CANON_MID]: canonMid,
    [SLOTS.SCENE_D1]: sceneD1,
    [SLOTS.DIRECTOR_D0]: directorD0,
  };

  const bySlot = {
    [SLOTS.RULES_TOP]: est(rulesTop),
    [SLOTS.CANON_MID]: est(canonMid),
    [SLOTS.SCENE_D1]: est(sceneD1),
    [SLOTS.DIRECTOR_D0]: est(directorD0),
  };
  const cacheStableTokens = bySlot[SLOTS.RULES_TOP] + bySlot[SLOTS.CANON_MID];
  const dynamicTokens = bySlot[SLOTS.SCENE_D1] + bySlot[SLOTS.DIRECTOR_D0];
  const totalTokens = cacheStableTokens + dynamicTokens;
  const cacheFriendlyRatio = totalTokens > 0 ? Number((cacheStableTokens / totalTokens).toFixed(3)) : 0;

  const fullPreviewText = [
    rulesTop && `=== 【基础遵守规则与世界法则（顶部常驻）】 ===\n${rulesTop}`,
    canonMid && `=== 【背景档案与名录（前段背景）】 ===\n${canonMid}`,
    sceneD1 && `=== 【当前场景、核心档案与关系（紧贴对话末尾）】 ===\n${sceneD1}`,
    directorD0 && `=== 【导演单轮指令（最高优先级）】 ===\n${directorD0}`,
  ].filter(Boolean).join('\n\n');

  return {
    slots,
    stats: {
      totalTokens,
      bySlot,
      cacheStableTokens,
      dynamicTokens,
      cacheFriendlyRatio,
    },
    fullPreviewText,
  };
}
