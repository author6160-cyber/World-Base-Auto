/* ============================================================
 * 世界基底（自动）v5.0.2 · 语义 XML 渲染器与信息差红线收集器
 * ------------------------------------------------------------
 * 严格落实 v5.0.2 动静分槽与信息差防穿帮：
 *   - wb4_rules_top   : IN_PROMPT d0  极低变动（利好 Prompt Cache）：核心规则 + 静态 <world_edit> 协议 + 常驻规则
 *   - wb4_canon_mid   : BEFORE_PROMPT d0  低频变化（归档章节 + 后台参考 L1 + 伏笔 + <setting_goal> + L0 名录）
 *   - wb4_scene_d1    : IN_CHAT d1  紧贴对话末尾（前台 L2/L1 + 信息差红线 + 上帝模式；不注入 <scene_now>）
 *   - wb4_director_d0 : IN_CHAT d0  最高权重贴身尾部（导演指令 + <world_edit_rule> 写入提醒/示例/方向行动清单）
 * ============================================================ */
import { SLOTS, TAGS, USER_TOKEN } from '../core/constants.js';
import { isRuleCategory } from '../core/schema.js';
import {
  buildSettingGoalBlock,
  buildWorldEditRuleBlock,
  buildWorldEditStaticProtocol,
  listAliveGoals,
} from '../core/world-edit.js';
import { renderDirectorBlock, renderGodBlock } from '../director/director.js';

export const BUILTIN_CORE_RULE_PROMPT = [
  '<world_base_rules>',
  '以下世界档案、编年史与线索由系统维护并按需注入，是你演绎当前世界的事实基底：',
  '1. 基底即事实：`<world_entities>` 与 `<world_laws>` 中的客观事实（身份、能力、外貌、背景、关系、势力、器物与世界规则）都是一向如此的既有事实；角色性格描述则是其常态底色与习惯倾向（见第 6 条，绝非情绪封死）。',
  '2. 是本来如此，不是刚刚变动：这些设定不是「最近才出现的变化」——正文不演它「怎么变成这样」，不为它解释由来，不借角色之口点评设定，也不惊讶追问；作者新增或修改设定后立即成立并视为「一直如此」（设定优先于既有剧情），仅与新设定相悖的旧表现按另有隐情或误会重新解释，绝不沿用旧状态。本条只管「设定本身是什么样」，管不着「角色面对当下言行、冒犯或变故时如何真实反应」。',
  '3. 静默底色，绝非本轮必提清单（严禁强行提一嘴）：注入设定是供你避免穿帮的背景参考，**不是**要求你每轮都展示或报菜名的任务。禁止顺嘴提一嘴、禁止借角色莫名想起或内心念叨、禁止旁白强行科普、禁止借他人之口报设定、禁止把不在场的人事物生拉硬拽进当前场景；连续多轮完全不提某条注入设定是完全正常且应当的。本条只管「不主动硬塞无关设定」，管不着「当前戏份自然涉及时的真实演绎」——一旦剧情自然触及，客观事实、关系、能力与伤势须以基底为准，人物情绪与应对则随情境真实流露。',
  '4. 实时状态分轻重：条目中记录的位置、伤势与随身物品属于客观现况，正文须保持连贯，不得凭空瞬移、骤然痊愈或无故消失；而情绪与神态仅代表**本轮起手状态**，必须随当下对话、冲突、挑衅或变故自然起伏转变，绝不可死锁在原有情绪标签上。',
  '5. 读准关系与秘密边界：准确按双方称谓演绎关系，不可反读（如「与 角色B（对方是女儿，本方是父亲）」表示对方是女儿、本方是父亲）；若出现 `<secret_boundaries>`，必须严格遵守知情者范围，严禁让不知情角色说破、暗示或表现得提前知晓秘密（保密管嘴不管手，亦禁写「似乎藏着什么」「眼里闪过难以言说」等露钩子描写）。',
  '6. 性格是活人底色，不是标签木头人（严禁性格矫枉过正）：性格标签（如「冷静」「温柔」「理性」「高冷」「怯懦」）只代表角色在常态下的倾向、情绪阈值与表达习惯，**绝不是**任何情境下都不得打破的死命令。角色首先是会痛、会怒、有自尊与底线的活人——当遭到当面侮辱、羞辱、背叛、威胁或触及逆鳞时，即使设定为「冷静」「温柔」，也必须产生真实的情绪波动、反感、冷怒、难堪、反唇相讥、动摇、翻脸或反击，绝不可像机器人一样面无波澜、一味克制或顺从；性格决定的是**「动怒/破防的阈值与表现方式」**（例如冷静者发火可能语调骤冷、眸色沉下、一针见血反击或忍到临界点失态爆发），而非取消人的正常反应。设定只定底色，不预写互动结局。',
  '7. 作者与写入区块可改，正文不可改：设定由 `<user>` 在面板维护；AI 仅可通过正文最末的 `<world_edit>` 区块记录新增或变更（格式见下方写入协议与回复末尾的 `<world_edit_rule>`）。正文、对白、旁白都不承担记录职责——不在区块里写的，一律不算设定。`<world_index>` 仅防起冲突新名，`<chronicle>` 与 `<active_threads>` 为静默后台备忘，未自然涉及时保持静默。',
  '8. 特殊干预优先：若本轮同时注入了 `<director_note>` 或 `<special_system>`（含 `<god_mode>` / `<god_mode_off>`），它们属于作者级强制干预，优先级高于一切世界设定、角色性格与前文；发生冲突时以特殊干预为准并自然重新解释旧表现，严禁点破外部指令、解释来源或质疑合理性，两者同现时同时生效。',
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
  let locDisplay = '';
  if (ent.state.locationText) {
    locDisplay = String(ent.state.locationText).trim();
    parts.push(`位置=${ent.state.locationText}`);
  } else if (ent.state.locationId && state.entities[ent.state.locationId]) {
    locDisplay = String(state.entities[ent.state.locationId].name || '').trim();
    parts.push(`位置=${state.entities[ent.state.locationId].name}`);
  }
  if (ent.state.statusText) parts.push(`状态=${ent.state.statusText}`);
  const fieldLabels = {};
  for (const fd of (state && Array.isArray(state.stateFieldsSchema) ? state.stateFieldsSchema : [])) {
    if (fd && fd.key) fieldLabels[fd.key] = fd.label || fd.key;
  }
  const invList = Array.isArray(ent.state.inventory) ? ent.state.inventory.filter(Boolean) : [];
  const invSet = new Set(invList.map((x) => String(x).trim().toLowerCase()));
  for (const [k, v] of Object.entries(ent.state.fields || {})) {
    if (!v) continue;
    const valStr = String(v).trim();
    if (!valStr) continue;
    if (k === 'location' && locDisplay && valStr === locDisplay) continue;
    if (k === 'holding' && invList.length > 0) {
      const tokens = valStr.split(/[,，、;；]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
      if (tokens.length > 0 && tokens.every((t) => invSet.has(t))) continue;
    }
    parts.push(`${fieldLabels[k] || k}=${v}`);
  }
  if (invList.length) {
    parts.push(`持物=${invList.join('、')}`);
  }
  return parts.join(' | ');
}

function formatEntityRelations(state, ent, limit = 6, opts = {}) {
  const rels = Object.values((state && state.relations) || {}).filter(
    (r) => r && (r.fromId === ent.id || r.toId === ent.id)
  );
  if (!rels.length) return '';
  const emittedPairs = opts && opts.emittedRelPairs instanceof Set ? opts.emittedRelPairs : null;
  const entities = (state && state.entities) || {};
  const groups = new Map();

  for (const r of rels) {
    const isFrom = r.fromId === ent.id;
    const otherId = isFrom ? r.toId : r.fromId;
    if (!otherId || otherId === ent.id) continue;
    if (otherId !== USER_TOKEN && !entities[otherId]) continue;
    const pairKey = ent.id < otherId ? `${ent.id}|${otherId}` : `${otherId}|${ent.id}`;
    if (emittedPairs && emittedPairs.has(pairKey)) continue;

    let group = groups.get(otherId);
    if (!group) {
      if (groups.size >= limit) continue;
      group = {
        pairKey,
        otherName: entityDisplayName(state, otherId),
        parts: [],
        seen: new Set(),
      };
      groups.set(otherId, group);
    }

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
    const part = `${label}${notePart}${secretMark}`;
    if (part && !group.seen.has(part)) {
      group.seen.add(part);
      group.parts.push(part);
    }
  }

  const chunks = [];
  for (const group of groups.values()) {
    if (!group.parts.length) continue;
    if (emittedPairs) emittedPairs.add(group.pairKey);
    chunks.push(`与 ${group.otherName}（${group.parts.join('、')}）`);
  }
  return chunks.join('；');
}

export function formatEntityL2(state, ent, opts = {}) {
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
  const relLine = formatEntityRelations(state, ent, 24, opts);
  if (relLine) lines.push(`  关系: ${relLine}`);
  return lines.join('\n');
}

export function formatEntityL1(state, ent, opts = {}) {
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
  const relLine = formatEntityRelations(state, ent, 8, opts);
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

export function collectSecretBoundaries(state, allocation, presentEntityIds = [], extraEntities = [], opts = {}) {
  const lines = [];
  const seen = new Set();
  const pushUnique = (line) => {
    if (!line || seen.has(line)) return;
    seen.add(line);
    lines.push(line);
  };

  const activeSet = (opts && opts.activeEntityIds instanceof Set) ? opts.activeEntityIds : null;
  const presentSet = new Set(presentEntityIds || []);
  const scopedSet = activeSet ? new Set([...activeSet, ...presentSet]) : null;

  const selEntities = [
    ...((allocation && allocation.selectedEntities && allocation.selectedEntities.L2) || []),
    ...((allocation && allocation.selectedEntities && allocation.selectedEntities.L1) || []),
    ...(Array.isArray(extraEntities) ? extraEntities : []),
  ].filter((e) => e && (!scopedSet || scopedSet.has(e.id)));
  const selEntitySet = new Set(selEntities.map((e) => e && e.id).filter(Boolean));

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

  // 2. 涉及在场或当前前台实体的秘密关系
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
    if (!ev || ev.visibility !== 'secret') continue;
    if (scopedSet && !(ev.participantIds || []).some((id) => scopedSet.has(id))) continue;
    pushUnique(formatKnownLine(state, ev.knownBy, `事件「${ev.title}」：${ev.detail}`, presentEntityIds));
  }

  // 4. 选中的秘密伏笔/线索
  for (const th of (allocation && allocation.selectedThreads) || []) {
    if (!th || th.visibility !== 'secret') continue;
    if (scopedSet && !(th.relatedEntityIds || []).some((id) => scopedSet.has(id))) continue;
    pushUnique(formatKnownLine(state, th.knownBy, `秘密线索「${th.title}」`, presentEntityIds));
  }

  return lines;
}

export function renderRulesTopSlot(state, alwaysOnEntities = [], opts = {}) {
  const mainApiAutoEdit = opts.mainApiAutoEdit !== false;
  const hasAnyEntities = state && state.entities && Object.keys(state.entities).length > 0;
  const hasChronicle = !!(state && state.chronicle && ((state.chronicle.events && state.chronicle.events.length) || (state.chronicle.chapters && state.chronicle.chapters.length)));
  const hasThreads = !!(state && state.threads && Object.keys(state.threads).length);
  const hasGoals = listAliveGoals(state).length > 0;

  if (!mainApiAutoEdit && !alwaysOnEntities.length && !hasAnyEntities && !hasChronicle && !hasThreads && !hasGoals) {
    return '';
  }

  const parts = [BUILTIN_CORE_RULE_PROMPT];
  if (mainApiAutoEdit) {
    parts.push(buildWorldEditStaticProtocol());
  }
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
  const mainApiAutoEdit = opts.mainApiAutoEdit !== false;
  const useLegacyScene = opts.useLegacyScene === true;
  const alwaysOnEntities = Array.isArray(opts.alwaysOnEntities)
    ? opts.alwaysOnEntities
    : Object.values((state && state.entities) || {}).filter((e) => e.flags && e.flags.enabled && e.flags.alwaysOn && e.flags.muteMode === 'none');
  const alwaysOnRules = alwaysOnEntities.filter((e) => e && isRuleCategory(state, e.catId));
  const alwaysOnChars = alwaysOnEntities.filter((e) => e && !isRuleCategory(state, e.catId));

  const presentIds = useLegacyScene && state && state.scene && Array.isArray(state.scene.presentEntityIds)
    ? state.scene.presentEntityIds
    : [];
  const presentSet = new Set(presentIds);
  const locationId = useLegacyScene && state && state.scene ? state.scene.locationId : null;
  const decisionById = new Map(((allocation && allocation.decisions) || []).map((d) => [d.entityId, d]));

  const isForegroundD1 = (ent) => {
    if (!ent) return false;
    if (useLegacyScene && (presentSet.has(ent.id) || ent.id === locationId)) return true;
    const d = decisionById.get(ent.id);
    if (!d) return false;
    if (d.reason === 'pinned' || d.reason === 'in_scene' || d.reason === 'protagonist') return true;
    if ((Number(d.selectorBoost) || 0) >= 200) return true;
    const bd = d.breakdown || {};
    return (Number(bd.override) || 0) > 0
      || (Number(bd.protagonist) || 0) > 0
      || (Number(bd.mention) || 0) >= 60;
  };

  // 1. wb4_rules_top（高度稳定，利好 Prompt Cache；核心规则 + 静态 <world_edit> 协议 + 常驻世界规则）
  const rulesTop = renderRulesTopSlot(state, alwaysOnRules, { mainApiAutoEdit });

  // 2. wb4_scene_d1 前台实体筛选与 wb4_canon_mid 后台实体分流（单边关系去重：前台先输出，后台跳过已输出对）
  const emittedRelPairs = new Set();
  const relOpts = { emittedRelPairs };
  const d1EntityIds = new Set();
  const activeEntities = [];
  const backgroundEntities = [];
  const bgSeenIds = new Set();
  const pushBackground = (e) => {
    if (!e || d1EntityIds.has(e.id) || bgSeenIds.has(e.id)) return;
    bgSeenIds.add(e.id);
    backgroundEntities.push(e);
  };

  for (const e of alwaysOnChars) {
    if (!e || d1EntityIds.has(e.id)) continue;
    d1EntityIds.add(e.id);
    activeEntities.push(formatEntityL2(state, e, relOpts));
  }
  for (const e of ((allocation && allocation.selectedEntities && allocation.selectedEntities.L2) || [])) {
    if (!e || d1EntityIds.has(e.id)) continue;
    if (isForegroundD1(e)) {
      d1EntityIds.add(e.id);
      activeEntities.push(formatEntityL2(state, e, relOpts));
    } else {
      pushBackground(e);
    }
  }
  for (const e of ((allocation && allocation.selectedEntities && allocation.selectedEntities.L1) || [])) {
    if (!e || d1EntityIds.has(e.id)) continue;
    if (useLegacyScene && (presentSet.has(e.id) || e.id === locationId)) {
      d1EntityIds.add(e.id);
      activeEntities.push(formatEntityL1(state, e, relOpts));
    } else {
      pushBackground(e);
    }
  }

  // 3. wb4_canon_mid（BEFORE_PROMPT d0：低权重后台背景与完整三形态 <setting_goal>）
  const midParts = [];
  const chapters = (allocation && allocation.selectedChapters) || [];
  if (chapters.length) {
    midParts.push(`<${TAGS.CHRONICLE}_archive>\n${chapters.map((ch) => formatChronicleChapter(ch)).join('\n')}\n</${TAGS.CHRONICLE}_archive>`);
  }
  const recentEvents = (allocation && allocation.selectedEvents) || [];
  if (recentEvents.length) {
    midParts.push(`<${TAGS.CHRONICLE}>\n（已发生往事背景，仅作记忆连贯参考；当前对话未谈及时不必重提）\n[近期事件]\n${recentEvents.map((ev) => formatChronicleEvent(state, ev)).join('\n')}\n</${TAGS.CHRONICLE}>`);
  }
  if (backgroundEntities.length) {
    midParts.push(`<background_entities>\n（后台参考档案：以下为非当前在场对象，仅在剧情自然谈及或后续登场时保持设定一致；未涉及时直接留白，严禁顺嘴提一嘴或强行拉出场）\n${backgroundEntities.map((e) => formatEntityL1(state, e, relOpts)).join('\n\n')}\n</background_entities>`);
  }
  const threads = (allocation && allocation.selectedThreads) || [];
  if (threads.length) {
    midParts.push(`<${TAGS.THREADS}>\n（后台未解伏笔与线索备忘：仅在当前剧情自然触发时呼应，未涉及时保持静默，切勿生硬点破、强行推进或顺嘴提起）\n${threads.map((th) => formatThreadLine(state, th)).join('\n')}\n</${TAGS.THREADS}>`);
  }
  const settingGoalBlock = buildSettingGoalBlock(state);
  if (settingGoalBlock) {
    midParts.push(settingGoalBlock);
  }
  const l0List = (allocation && allocation.selectedEntities && allocation.selectedEntities.L0) || [];
  if (l0List.length) {
    midParts.push(`<${TAGS.INDEX}>\n（仅防起冲突新名，以下条目与当前戏份无关时严禁在正文提及或带出）\n已知存在：${l0List.map((e) => formatEntityL0(state, e)).join(' | ')}\n</${TAGS.INDEX}>`);
  }
  const canonMid = midParts.join('\n\n');

  // 4. wb4_scene_d1（IN_CHAT d1：前台活跃实体、相关秘密红线、上帝模式）
  const d1Parts = [];
  if (activeEntities.filter(Boolean).length) {
    const closeAnchor = '【最高铁律】（静默底色，非必提清单）以下档案中的身份、能力、关系、位置与伤势等客观事实优先于此前聊天惯性（改动后视为一直如此），未自然涉及的设定一律留白不提，严禁顺嘴提一嘴、借回忆/旁白科普或强行拉出场。角色性格与情绪状态只是活人的常态底色与本轮起手状态，严禁演成标签木头人：遭遇侮辱、挑衅、背叛或触及底线时，即便性格冷静/温柔也须按真实人性动怒、刺痛、难堪、反击或破防，性格只决定反应门槛与表达方式。';
    d1Parts.push(`<${TAGS.ENTITIES}>\n${closeAnchor}\n\n${activeEntities.filter(Boolean).join('\n\n')}\n</${TAGS.ENTITIES}>`);
  }

  const secretLines = collectSecretBoundaries(state, allocation, presentIds, alwaysOnChars, { activeEntityIds: d1EntityIds });
  if (secretLines.length) {
    d1Parts.push(`<${TAGS.SECRETS}>\n信息差红线（严禁向不知情角色泄露或暗示以下秘密；保密管嘴不管手，亦禁写「似乎藏着什么」等露钩子暗示）：\n${secretLines.join('\n')}\n</${TAGS.SECRETS}>`);
  }

  const godBlock = state && state.director ? renderGodBlock(state.director, chatMessages) : '';
  if (godBlock) d1Parts.push(godBlock);

  const sceneD1 = d1Parts.join('\n\n');

  // 5. wb4_director_d0（IN_CHAT d0：一次性最高权重导演指令 + 贴身 <world_edit_rule> 提醒与示例）
  const d0Parts = [];
  const directorBlock = state && state.director ? renderDirectorBlock(state.director, chatMessages) : '';
  if (directorBlock) d0Parts.push(directorBlock);
  if (mainApiAutoEdit) {
    d0Parts.push(buildWorldEditRuleBlock(state));
  }
  const directorD0 = d0Parts.join('\n\n');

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
    rulesTop && `=== 【基础规则、写入协议与世界法则（顶部常驻）】 ===\n${rulesTop}`,
    canonMid && `=== 【后台参考档案、设定方向、往事备忘与名录（低权重背景）】 ===\n${canonMid}`,
    sceneD1 && `=== 【前台核心档案与秘密边界（紧贴对话末尾）】 ===\n${sceneD1}`,
    directorD0 && `=== 【本轮指令与末尾写入提醒（最高优先级）】 ===\n${directorD0}`,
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
