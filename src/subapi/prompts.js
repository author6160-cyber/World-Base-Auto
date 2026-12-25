/* ============================================================
 * 世界基底（自动）v4.0 · 副 API 提示词构建器
 * ------------------------------------------------------------
 * 第一层防拒答设计：
 *   统一采用「离线虚构文学状态元数据索引器」的中性客观框架，
 *   只传入本轮最新交互 + 轻量目录上下文，要求使用临床中性词
 *   提取客观状态变化，绝不复述感官细节、绝不输出道德评判。
 * ============================================================ */
import { USER_TOKEN, getGenrePreset } from '../core/constants.js';
import { isRuleCategory, resolveEntityRef } from '../core/schema.js';
import { formatEntityL0 } from '../scheduler/renderer.js';
import { matchTermInText, stripNonStoryBlocks } from '../scheduler/scorer.js';

const MAX_EXTRACT_USER_CHARS = 6000;
const MAX_EXTRACT_AI_CHARS = 16000;
const FALLBACK_NOISE_RE = /<!--[\s\S]*?-->|<style\b[^>]*>[\s\S]*?<\/style>|<script\b[^>]*>[\s\S]*?<\/script>|<svg\b[^>]*>[\s\S]*?<\/svg>/gi;

const CAT_ROLE_PRIORITY = {
  cat_rules: 0,
  cat_char: 1,
  cat_faction: 2,
  cat_item: 3,
  cat_geo: 4,
  cat_history: 5,
  cat_other: 6,
};

function cleanForExtraction(rawText) {
  const raw = String(rawText || '');
  let clean = stripNonStoryBlocks(raw);
  if (!clean && raw.trim()) {
    clean = raw.replace(FALLBACK_NOISE_RE, ' ').replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  return clean;
}

function prepareAndClipForExtraction(rawText, maxChars, opts = {}) {
  const clean = cleanForExtraction(rawText);
  const limit = Math.max(80, Number.isFinite(Number(maxChars)) ? Math.floor(Number(maxChars)) : MAX_EXTRACT_AI_CHARS);
  if (!clean || clean.length <= limit) return clean;

  const targetHead = Math.floor(limit * 0.58);
  let headEnd = targetHead;
  const headSearchStart = Math.max(0, targetHead - 200);
  for (let i = targetHead; i >= headSearchStart; i--) {
    const ch = clean[i];
    if (ch === '\n' || ch === '。' || ch === '！' || ch === '？' || ch === '!' || ch === '?') {
      headEnd = i + 1;
      break;
    }
  }

  const targetTailLen = Math.max(Math.min(200, Math.floor(limit * 0.35)), limit - headEnd);
  let tailStart = Math.max(headEnd, clean.length - targetTailLen);
  const tailSearchEnd = Math.min(clean.length, tailStart + 200);
  for (let i = tailStart; i < tailSearchEnd; i++) {
    const ch = clean[i];
    if (ch === '\n' || ch === '。' || ch === '！' || ch === '？' || ch === '!' || ch === '?') {
      if (i + 1 < clean.length) tailStart = i + 1;
      break;
    }
  }

  const omitted = Math.max(0, tailStart - headEnd);
  const head = clean.slice(0, headEnd).trimEnd();
  const tail = clean.slice(tailStart).trimStart();
  const marker = opts && opts.isHistory
    ? `……（历史参考中段省略约 ${omitted} 字）……`
    : `……（中段因单楼超长省略约 ${omitted} 字，以下为本轮后半段正文，并非AI生成截断）……`;
  return `${head}\n\n${marker}\n\n${tail}`;
}

export function buildHistoryContextBlock(historyMessages = [], maxHistoryChars = 6000) {
  if (!Array.isArray(historyMessages) || !historyMessages.length) {
    return { block: '', plainText: '' };
  }
  const budget = Math.max(200, Number.isFinite(Number(maxHistoryChars)) ? Math.floor(Number(maxHistoryChars)) : 6000);
  const cleanedItems = [];
  for (const item of historyMessages) {
    if (!item || typeof item.mes !== 'string') continue;
    const clean = cleanForExtraction(item.mes);
    if (!clean) continue;
    cleanedItems.push({
      floorIndex: Number.isFinite(Number(item.floorIndex)) ? Number(item.floorIndex) : -1,
      isUser: !!item.isUser,
      isOpening: !!item.isOpening,
      clean,
    });
  }
  if (!cleanedItems.length) return { block: '', plainText: '' };

  const opening = cleanedItems.find((it) => it.isOpening) || null;
  const recent = cleanedItems.filter((it) => !it.isOpening);

  let openingText = '';
  let remBudget = budget;
  if (opening) {
    const openingCap = recent.length
      ? Math.min(opening.clean.length, Math.max(400, Math.floor(budget * 0.35)))
      : budget;
    openingText = prepareAndClipForExtraction(opening.clean, openingCap, { isHistory: true });
    remBudget = Math.max(0, budget - Math.min(openingCap, opening.clean.length));
  }

  const recentTexts = new Array(recent.length).fill('');
  const totalRecentLen = recent.reduce((acc, it) => acc + it.clean.length, 0);
  if (recent.length) {
    if (totalRecentLen <= remBudget) {
      for (let i = 0; i < recent.length; i++) recentTexts[i] = recent[i].clean;
    } else {
      // Two-pass water-filling with recency weighting
      const caps = new Array(recent.length).fill(0);
      const weights = recent.map((_, idx) => 1 + idx * 0.35);
      let leftBudget = remBudget;
      const unmet = new Set(recent.map((_, i) => i));
      for (let pass = 0; pass < 4 && unmet.size > 0 && leftBudget > 0; pass++) {
        let weightSum = 0;
        for (const i of unmet) weightSum += weights[i];
        let satisfiedAny = false;
        for (const i of Array.from(unmet)) {
          const share = Math.max(80, Math.floor((leftBudget * weights[i]) / weightSum));
          if (recent[i].clean.length <= share) {
            caps[i] = recent[i].clean.length;
            leftBudget = Math.max(0, leftBudget - caps[i]);
            unmet.delete(i);
            satisfiedAny = true;
          }
        }
        if (!satisfiedAny) {
          for (const i of Array.from(unmet)) {
            const share = Math.max(80, Math.floor((leftBudget * weights[i]) / weightSum));
            caps[i] = share;
            leftBudget = Math.max(0, leftBudget - share);
            unmet.delete(i);
          }
        }
      }
      for (let i = 0; i < recent.length; i++) {
        const cap = caps[i] > 0 ? caps[i] : 80;
        recentTexts[i] = prepareAndClipForExtraction(recent[i].clean, cap, { isHistory: true });
      }
    }
  }

  const sections = [];
  const plainParts = [];
  if (opening && openingText) {
    sections.push(`### [开场白 #0]\n${openingText}`);
    plainParts.push(openingText);
  }
  for (let i = 0; i < recent.length; i++) {
    const it = recent[i];
    const txt = recentTexts[i];
    if (!txt) continue;
    const roleLabel = it.isUser ? '玩家' : 'AI';
    sections.push(`### [#${it.floorIndex} ${roleLabel}]\n${txt}`);
    plainParts.push(txt);
  }
  if (!sections.length) return { block: '', plainText: '' };
  return {
    block: `[历史参考（仅用于理解背景与消解指代，严禁从此区提取 ops）]\n${sections.join('\n\n')}`,
    plainText: plainParts.join('\n'),
  };
}

function catNameOf(state, catId) {
  const cat = (state && Array.isArray(state.categories) ? state.categories : []).find((c) => c.id === catId);
  return cat ? cat.name : '其他';
}

function displayActorName(state, idOrName) {
  const s = String(idOrName || '').trim();
  if (!s) return '';
  if (s === USER_TOKEN) return '主角(__USER__)';
  const ent = state && state.entities && state.entities[s];
  return ent ? ent.name : s;
}

function formatKnownActors(state, knownBy) {
  const list = Array.isArray(knownBy) ? knownBy.map((id) => displayActorName(state, id)).filter(Boolean) : [];
  return list.length ? list.join('、') : '无人';
}

function formatEntityStateFull(state, ent) {
  if (!ent || !ent.state) return '';
  const parts = [];
  if (ent.state.locationText) parts.push(`位置=${ent.state.locationText}`);
  else if (ent.state.locationId && state.entities && state.entities[ent.state.locationId]) {
    parts.push(`位置=${state.entities[ent.state.locationId].name}`);
  }
  if (ent.state.statusText) parts.push(`现况=${ent.state.statusText}`);
  const fieldLabels = {};
  for (const fd of (state && Array.isArray(state.stateFieldsSchema) ? state.stateFieldsSchema : [])) {
    if (fd && fd.key) fieldLabels[fd.key] = fd.label || fd.key;
  }
  for (const [k, v] of Object.entries(ent.state.fields || {})) {
    if (!v) continue;
    const lbl = fieldLabels[k];
    parts.push(lbl ? `${k}(${lbl})=${v}` : `${k}=${v}`);
  }
  if (Array.isArray(ent.state.inventory) && ent.state.inventory.length) {
    parts.push(`持物=${ent.state.inventory.join('、')}`);
  }
  return parts.join(' | ');
}

function buildCompactCatalog(state, maxEntities = 60) {
  const entities = Object.values((state && state.entities) || {}).slice(0, maxEntities);
  const entLines = entities.map((e) => {
    const lock = e.flags && e.flags.locked ? '[锁]' : '';
    const st = e.state && e.state.statusText ? ` | 现况:${e.state.statusText.slice(0, 40)}` : '';
    const al = Array.isArray(e.aliases) && e.aliases.length ? ` | 别名:${e.aliases.slice(0, 4).join('/')}` : '';
    return `- ${e.id}${lock} ${e.name}${al}${st}`;
  });

  const thLines = Object.values((state && state.threads) || {})
    .filter((t) => t && t.status === 'active')
    .slice(0, 20)
    .map((t) => `- ${t.id} [${t.kind}] ${t.title}`);

  const goalLines = Object.values((state && state.goals) || {})
    .filter((g) => g && g.on && !g.done)
    .slice(0, 12)
    .map((g) => `- ${g.id} [${g.kind}] ${g.text}`);

  const parts = [];
  const sc = state && state.scene;
  if (sc && (sc.inWorldTime || sc.locationName || (sc.presentEntityIds && sc.presentEntityIds.length))) {
    const names = (sc.presentEntityIds || [])
      .map((id) => (state.entities[id] ? state.entities[id].name : id))
      .join('、');
    parts.push(`当前场景: 时间=${sc.inWorldTime || '未知'} | 地点=${sc.locationName || '未知'} | 在场=${names || '未知'}`);
  }
  if (entLines.length) parts.push(`已有实体目录:\n${entLines.join('\n')}`);
  if (thLines.length) parts.push(`活跃伏笔/线索:\n${thLines.join('\n')}`);
  if (goalLines.length) parts.push(`渐进设定方向:\n${goalLines.join('\n')}`);
  return parts.join('\n\n') || '（当前为空白世界库）';
}

export function buildExtractionWorldContext(state, opts = {}) {
  const {
    userMessage = '',
    aiMessage = '',
    historyText = '',
    maxWorldChars = 8000,
    floorIndex = -1,
  } = opts || {};

  const budget = Math.max(1500, Number.isFinite(Number(maxWorldChars)) ? Math.floor(Number(maxWorldChars)) : 8000);
  const allEntities = Object.values((state && state.entities) || {});
  const allRelations = Object.values((state && state.relations) || {}).filter((r) => r && r.fromId && r.toId);
  const activeThreads = Object.values((state && state.threads) || {}).filter((t) => t && t.status === 'active').slice(0, 20);
  const activeGoals = Object.values((state && state.goals) || {}).filter((g) => g && g.on && !g.done).slice(0, 12);
  const sc = state && state.scene;
  const hasScene = !!(sc && (sc.inWorldTime || sc.locationName || (sc.presentEntityIds && sc.presentEntityIds.length) || sc.atmosphere));

  if (!hasScene && !allEntities.length && !allRelations.length && !activeThreads.length && !activeGoals.length) {
    return '（当前为空白世界库）';
  }

  const currentTurnLower = cleanForExtraction(`${userMessage || ''}\n${aiMessage || ''}`).toLowerCase();
  const historyLower = String(historyText || '').toLowerCase();
  const presentSet = new Set(sc && Array.isArray(sc.presentEntityIds) ? sc.presentEntityIds : []);
  const locationId = sc ? sc.locationId : null;

  const prewarmSet = new Set();
  for (const raw of (sc && Array.isArray(sc.predictedNextIds) ? sc.predictedNextIds : [])) {
    const key = String(raw || '').trim();
    if (!key) continue;
    prewarmSet.add(key);
    const ref = resolveEntityRef(state, key);
    if (ref.entity) prewarmSet.add(ref.entity.id);
  }

  const tier1Ids = new Set();
  const hitCurrentIds = new Set();
  const hitHistoryIds = new Set();

  for (const e of allEntities) {
    const inScene = presentSet.has(e.id) || e.id === locationId;
    const terms = [e.name, ...(Array.isArray(e.aliases) ? e.aliases : [])];
    const hitCur = !!(currentTurnLower && terms.some((t) => matchTermInText(currentTurnLower, t).matched));
    const hitHis = !!(historyLower && terms.some((t) => matchTermInText(historyLower, t).matched));
    if (hitCur) hitCurrentIds.add(e.id);
    if (hitHis) hitHistoryIds.add(e.id);
    if (inScene || hitCur) tier1Ids.add(e.id);
  }

  const tier1NeighborIds = new Set();
  for (const r of allRelations) {
    if (tier1Ids.has(r.fromId) && r.toId !== USER_TOKEN && state.entities && state.entities[r.toId]) {
      tier1NeighborIds.add(r.toId);
    }
    if (tier1Ids.has(r.toId) && r.fromId !== USER_TOKEN && state.entities && state.entities[r.fromId]) {
      tier1NeighborIds.add(r.fromId);
    }
  }

  const scored = allEntities.map((e) => {
    let score = 0;
    const inScene = presentSet.has(e.id) || e.id === locationId;
    if (inScene) score += 120;
    if (hitCurrentIds.has(e.id)) score += 110;
    if (isRuleCategory(state, e.catId)) score += 75;
    if (e.flags && e.flags.alwaysOn) score += 70;
    if (hitHistoryIds.has(e.id)) score += 65;
    if (tier1NeighborIds.has(e.id)) score += 60;
    if (prewarmSet.has(e.id)) score += 55;

    const lastFloor = Math.max(
      e.heat && Number.isFinite(Number(e.heat.lastSceneFloor)) ? Number(e.heat.lastSceneFloor) : -1,
      e.heat && Number.isFinite(Number(e.heat.lastMentionFloor)) ? Number(e.heat.lastMentionFloor) : -1,
      e.state && Number.isFinite(Number(e.state.updatedAtFloor)) ? Number(e.state.updatedAtFloor) : -1,
    );
    if (lastFloor >= 0) {
      const refFloor = floorIndex >= 0
        ? floorIndex
        : Math.max((sc && Number.isFinite(Number(sc.updatedAtFloor)) ? Number(sc.updatedAtFloor) : 0), lastFloor);
      const dist = Math.max(0, refFloor - lastFloor);
      if (dist <= 6) score += Math.max(15, 45 - dist * 5);
    }
    const catRank = CAT_ROLE_PRIORITY[e.catId] != null ? CAT_ROLE_PRIORITY[e.catId] : 6;
    return { entity: e, score, catRank, isTier1: tier1Ids.has(e.id) };
  });

  scored.sort((a, b) => (b.score - a.score) || (a.catRank - b.catRank) || String(a.entity.id).localeCompare(String(b.entity.id)));
  const entityScoreMap = new Map(scored.map((item) => [item.entity.id, item.score]));

  const parts = [];
  let usedChars = 0;
  const pushSection = (text) => {
    if (!text) return;
    const sep = parts.length ? 2 : 0;
    parts.push(text);
    usedChars += text.length + sep;
  };

  // 1. 当前场景
  if (hasScene) {
    const names = (sc.presentEntityIds || [])
      .map((id) => (state.entities && state.entities[id] ? state.entities[id].name : id))
      .join('、');
    const scParts = [
      `时间=${sc.inWorldTime || '未知'}`,
      `地点=${sc.locationName || '未知'}`,
      `在场=${names || '未知'}`,
    ];
    if (sc.atmosphere) scParts.push(`氛围=${sc.atmosphere}`);
    pushSection(`当前场景: ${scParts.join(' | ')}`);
  }

  // 2. 活跃伏笔/线索 & 渐进设定方向
  const metaCap = Math.min(1200, Math.floor(budget * 0.15));
  let metaUsed = 0;
  if (activeThreads.length) {
    const thLines = [];
    for (const t of activeThreads) {
      const latestProg = Array.isArray(t.progress) && t.progress.length
        ? t.progress[t.progress.length - 1].note
        : (t.detail || '');
      const noteText = latestProg ? ` — ${String(latestProg).replace(/\s+/g, ' ').slice(0, 60)}` : '';
      const line = `- ${t.id} [${t.kind}] ${t.title}${noteText}`;
      if (metaUsed + line.length + 1 > metaCap && thLines.length > 0) break;
      thLines.push(line);
      metaUsed += line.length + 1;
    }
    if (thLines.length) pushSection(`活跃伏笔/线索:\n${thLines.join('\n')}`);
  }
  if (activeGoals.length) {
    const goalLines = [];
    for (const g of activeGoals) {
      const line = `- ${g.id} [${g.kind}] ${g.text}`;
      if (metaUsed + line.length + 1 > metaCap && goalLines.length > 0) break;
      goalLines.push(line);
      metaUsed += line.length + 1;
    }
    if (goalLines.length) pushSection(`渐进设定方向:\n${goalLines.join('\n')}`);
  }

  const remainingAfterMeta = Math.max(0, budget - usedChars);

  // 3. 已有实体全量名录（打破 60 条硬截断）
  if (scored.length) {
    const dirHeader = '已有实体全量名录（ID | 名称 [分类] | 别名）：\n';
    const dirCap = Math.max(
      240,
      Math.floor(remainingAfterMeta * (scored.length > 80 ? 0.52 : 0.45))
    );
    const fullLines = scored.map(({ entity: e }) => {
      const lock = e.flags && e.flags.locked ? '[锁]' : '';
      const off = e.flags && e.flags.enabled === false ? '[停]' : '';
      const cat = catNameOf(state, e.catId);
      const al = Array.isArray(e.aliases) && e.aliases.length ? ` | 别名:${e.aliases.slice(0, 6).join('/')}` : '';
      return `- ${e.id}${lock}${off} ${e.name} [${cat}]${al}`;
    });
    const compactLines = scored.map(({ entity: e }) => {
      const lock = e.flags && e.flags.locked ? '[锁]' : '';
      const off = e.flags && e.flags.enabled === false ? '[停]' : '';
      const cat = catNameOf(state, e.catId);
      return `- ${e.id}${lock}${off} ${e.name} [${cat}]`;
    });

    const curLines = fullLines.slice();
    let totalDirLen = dirHeader.length + curLines.reduce((acc, l) => acc + l.length + 1, 0);
    // 先从尾部低优先级条目去掉别名，保留尽可能多的条目覆盖
    for (let i = curLines.length - 1; i >= 0 && totalDirLen > dirCap; i--) {
      const diff = curLines[i].length - compactLines[i].length;
      if (diff > 0) {
        curLines[i] = compactLines[i];
        totalDirLen -= diff;
      }
    }
    let keptLines = curLines;
    let omittedDir = 0;
    if (totalDirLen > dirCap) {
      keptLines = [];
      let len = dirHeader.length + 32;
      for (let i = 0; i < curLines.length; i++) {
        if (len + curLines[i].length + 1 > dirCap && keptLines.length > 0) {
          omittedDir = curLines.length - i;
          break;
        }
        keptLines.push(curLines[i]);
        len += curLines[i].length + 1;
      }
    }
    if (omittedDir > 0) {
      keptLines.push(`…（其余 ${omittedDir} 条低活跃实体已按预算省略）`);
    }
    pushSection(`${dirHeader}${keptLines.join('\n')}`);
  }

  // 4. 既有关系网
  const remainingAfterDir = Math.max(0, budget - usedChars);
  if (allRelations.length && remainingAfterDir > 120) {
    const relCap = Math.min(remainingAfterDir, Math.max(900, Math.floor(remainingAfterDir * 0.35)));
    const relHeader = '既有关系网（无实质变化勿重复输出 relation_upsert，注意 labelAB=from是to的什么 / labelBA=to是from的什么）：\n';
    const scoredRels = allRelations.map((r) => {
      const fT1 = tier1Ids.has(r.fromId);
      const tT1 = tier1Ids.has(r.toId);
      const fScore = entityScoreMap.get(r.fromId) || 0;
      const tScore = entityScoreMap.get(r.toId) || 0;
      let rScore = 20;
      if (fT1 && tT1) rScore = 200;
      else if (fT1 || tT1) rScore = 150;
      else if (fScore >= 50 || tScore >= 50) rScore = 80;
      return { r, rScore };
    });
    scoredRels.sort((a, b) => (b.rScore - a.rScore) || String(a.r.id).localeCompare(String(b.r.id)));

    const relLines = [];
    let relLen = relHeader.length + 30;
    let omittedRels = 0;
    for (let i = 0; i < scoredRels.length; i++) {
      const { r } = scoredRels[i];
      const fromName = displayActorName(state, r.fromId);
      const toName = displayActorName(state, r.toId);
      const groupLabel = r.group || '社会';
      const notePart = r.note ? `｜备注:${String(r.note).replace(/\s+/g, ' ').slice(0, 80)}` : '';
      const secretPart = r.visibility === 'secret' ? ` [秘密·知情:${formatKnownActors(state, r.knownBy)}]` : '';
      const lockPart = r.locked ? ' [锁]' : '';
      let relBody;
      if (r.labelAB && r.labelAB === r.labelBA) {
        relBody = `互为「${r.labelAB}」(labelAB=${r.labelAB}, labelBA=${r.labelBA})`;
      } else {
        const abDesc = r.labelAB ? `${fromName}是${toName}的「${r.labelAB}」(labelAB=${r.labelAB})` : 'labelAB=无';
        const baDesc = r.labelBA ? `${toName}是${fromName}的「${r.labelBA}」(labelBA=${r.labelBA})` : 'labelBA=无';
        relBody = `${abDesc} / ${baDesc}`;
      }
      const line = `- [${groupLabel}] ${fromName}(from) ↔ ${toName}(to)：${relBody}${notePart}${secretPart}${lockPart}`;
      if (relLen + line.length + 1 > relCap && relLines.length > 0) {
        omittedRels = scoredRels.length - i;
        break;
      }
      relLines.push(line);
      relLen += line.length + 1;
    }
    if (omittedRels > 0) {
      relLines.push(`…（另有 ${omittedRels} 条非当前相关关系已省略）`);
    }
    if (relLines.length) pushSection(`${relHeader}${relLines.join('\n')}`);
  }

  // 5. 相关实体详情区
  const remainingForDetails = Math.max(0, budget - usedChars - 40);
  if (scored.length && remainingForDetails > 120) {
    const relevantCount = scored.filter((it) => it.score > 0).length;
    const summaryCap = relevantCount <= 5 ? 900 : (relevantCount <= 12 ? 600 : 360);
    const detailHeader = '相关实体详情（供核对冲突与状态变更）：\n';
    const detailBlocks = [];
    let detailUsed = detailHeader.length;

    for (const item of scored) {
      if (item.score === 0 && scored.length > 30) continue;
      const e = item.entity;
      const cat = catNameOf(state, e.catId);
      const lock = e.flags && e.flags.locked ? '[锁]' : '';
      const head = `### ${e.id}${lock} ${e.name} [${cat}]`;
      const stLine = formatEntityStateFull(state, e);
      const visSecretTag = e.visibility === 'secret' ? `（条目秘密·知情:${formatKnownActors(state, e.knownBy)}）` : '';

      const fullLines = [`${head}${visSecretTag}`];
      const rawSummary = String((e.canon && e.canon.summary) || '').trim();
      if (rawSummary) {
        const clipped = rawSummary.length > summaryCap ? `${rawSummary.slice(0, summaryCap)}…` : rawSummary;
        fullLines.push(`基础设定: ${clipped}`);
      }
      const secrets = e.canon && Array.isArray(e.canon.secrets) ? e.canon.secrets : [];
      if (secrets.length) {
        const secTexts = secrets.slice(0, 4).map((s) => {
          const txt = String(s.text || '').replace(/\s+/g, ' ').slice(0, 150);
          return `${txt}(知情:${formatKnownActors(state, s.knownBy)})`;
        });
        fullLines.push(`秘密: ${secTexts.join('；')}`);
      }
      if (stLine) fullLines.push(`实时状态: ${stLine}`);
      const fullBlock = fullLines.join('\n');

      const compactLines = [`${head}${visSecretTag}`];
      const l1 = String((e.lod && e.lod.l1) || '').trim() || rawSummary.replace(/\s+/g, ' ').slice(0, 140);
      if (l1) compactLines.push(`设定概要: ${l1}`);
      if (secrets.length) compactLines.push(`秘密条数: ${secrets.length}（已省略全文）`);
      if (stLine) compactLines.push(`实时状态: ${stLine}`);
      const compactBlock = compactLines.join('\n');

      const sep = detailBlocks.length ? 2 : 0;
      if (detailUsed + sep + fullBlock.length <= remainingForDetails) {
        detailBlocks.push(fullBlock);
        detailUsed += sep + fullBlock.length;
      } else if (detailUsed + sep + compactBlock.length <= remainingForDetails) {
        detailBlocks.push(compactBlock);
        detailUsed += sep + compactBlock.length;
      } else if (remainingForDetails - detailUsed <= 120) {
        break;
      }
    }

    if (detailBlocks.length) {
      pushSection(`${detailHeader}${detailBlocks.join('\n\n')}`);
    }
  }

  return parts.join('\n\n') || '（当前为空白世界库）';
}

function buildPatchContractSpec(state) {
  const cats = (state && Array.isArray(state.categories) && state.categories.length)
    ? state.categories.map((c) => c.name).filter(Boolean)
    : ['世界规则', '地理环境', '势力组织', '角色', '器物', '历史', '其他'];
  const catList = cats.join('|');
  return [
    '输出必须是单个合法 JSON 对象（不要任何解释文字）：',
    '{',
    '  "scene": { "inWorldTime": "", "locationName": "", "presentNames": [], "atmosphere": "" },',
    '  "ops": [',
    '    // 允许的 op 枚举（仅记录确有变化的项，无变化可为空数组）：',
    `    // entity_create:      { "op":"entity_create", "cat":"${catList}", "name":"", "summary":"", "aliases":[], "tags":[], "l0":"", "l1":"", "state":{"locationText":"","statusText":"","fields":{},"inventory":[]}, "visibility":"public|secret", "knownBy":[] }`,
    '    // entity_patch_state: { "op":"entity_patch_state", "target":"名称或ID", "patch":{"locationText":"","statusText":"","fields":{},"inventoryAdd":[],"inventoryRemove":[]}, "reason":"" }',
    '    // entity_patch_canon: { "op":"entity_patch_canon", "target":"名称或ID", "canonAppend":"", "canonSummary":"", "reason":"" }',
    '    // entity_delete:      { "op":"entity_delete", "target":"名称或ID", "reason":"" }',
    '    // relation_upsert:    { "op":"relation_upsert", "from":"", "to":"", "labelAB":"", "labelBA":"", "group":"亲属|社会|组织|归属", "note":"", "visibility":"public|secret", "knownBy":[] }',
    '    //   （说明：labelAB=from是to的什么，labelBA=to是from的什么，如 from 是 to 的儿子则 labelAB="儿子"、labelBA="父亲"；角色归属势力或器物归属时 group 填「归属」）',
    '    // relation_delete:    { "op":"relation_delete", "from":"", "to":"", "reason":"" }',
    '    // chronicle_append:   { "op":"chronicle_append", "title":"", "detail":"", "inWorldTime":"", "locationName":"", "participants":[], "visibility":"public|secret", "knownBy":[] }',
    '    // thread_upsert:      { "op":"thread_upsert", "kind":"foreshadow|clue|quest|mystery", "title":"", "detail":"", "status":"active|resolved|dormant|abandoned", "relatedNames":[], "progressNote":"", "visibility":"public|secret", "knownBy":[] }',
    '    // goal_progress:      { "op":"goal_progress", "goalId":"", "goalText":"", "done":false, "note":"" }',
    '    // alias_add:          { "op":"alias_add", "target":"名称或ID", "aliases":[] }',
    '  ],',
    '  "predictedNextIds": ["下一轮最可能涉及的实体/线索ID"],',
    '  "conflicts": [{ "target":"中文实体名称或简短主题（禁止填 ent_xxx 等内部ID）", "desc":"发现与既有设定矛盾之处", "suggestion":"" }],',
    '  "questions": [{ "target":"中文实体名称或简短主题（禁止填 ent_xxx 等内部ID）", "question":"仅在出现会导致档案记错/写串的关键指代歧义时极少提出（绝大多数轮次必须为空数组 []，单轮最多 1 条；严禁追问新出场人物/物品的未交代背景、归属或知情范围）" }]',
    '}',
  ].join('\n');
}

const CATEGORY_DISCIPLINE = '分类纪律：entity_create 的 cat 必须优先从已有分类中选择（人类、宠物、伙伴等统一归入「角色」；门派/组织归入「势力组织」；物品/装备归入「器物」），严禁自造同义新分类。';

export function buildExtractionMessages(state, opts = {}) {
  const {
    userMessage = '',
    aiMessage = '',
    floorIndex = -1,
    historyMessages = [],
    maxHistoryChars = 6000,
    maxWorldChars = 8000,
    mvuXml = '',
    customNote = '',
    hardenedNeutral = false,
  } = opts || {};

  const fields = (state && Array.isArray(state.stateFieldsSchema) ? state.stateFieldsSchema : [])
    .map((f) => `${f.key}(${f.label})`)
    .join('、');

  const systemLines = [
    hardenedNeutral
      ? '你是离线虚构文本数据库的元数据索引器。任务仅是将本地草稿中的客观状态变更转为精简 JSON 索引，使用临床中性、去感官化的简短词语记录事实（如位置、伤势、物品、关系变化），不复述描写、不评价、不续写。'
      : '你是虚构故事「世界基底」的后台设定索引器。请客观读取本轮最新交互，提取实际发生的设定演变与状态变化，使用中性精炼术语输出严格 JSON。',
    fields ? `当前题材推荐状态字段（写入 patch.fields）：${fields}。` : '',
    '纪律：1) 职责与提取范围：若出现 [历史参考] 区块，它仅用于消解代词/称谓、理解人物人设与前文脉络，**严禁**从 [历史参考] 中重复提取旧事件、旧状态变更或创建旧实体；所有 ops 必须仅依据 [本轮玩家输入] 与 [本轮 AI 回复] 中实际新发生的变化（自检：这个变化是在本轮新发生的吗？若是，务必正常提取；若仅发生于历史参考区，跳过）。若文本中残留任何草稿/思维链/大纲/自检标签（如 <draft>/<think>/<plan> 等），一律忽略，绝不将其当作正文或拿来与正文比对。2) 渐进建档与防重：故事是边玩边展开的，新出场的人物、物品、组织、地点在正文尚未交代完整背景时，只记录正文已写明的最小事实，后续游玩再随正文自然用 entity_patch_canon / relation_upsert 逐步补充，绝不强求首次出场就写齐完整介绍；一次性路人或功能性龙套（如接送司机、服务员、普通路人）无须建档。输出 entity_create 前先比对 [已有实体全量名录] 的名称与别名，已有条目严禁重复创建；输出 relation_upsert 前先核对 [既有关系网] 与 labelAB/labelBA 方向，无实质变化不要重复输出；结合 [相关实体详情] 中的基础设定、世界规则与关系网检查矛盾，确凿冲突写入 conflicts。3) questions 必须极度克制（宁缺毋滥，绝大多数楼层返回 []，单轮最多 1 条）：严禁因为新出场角色/物品/组织在正文尚未交代来历、势力归属、外貌、动机、是否知情或完整履历而发问——未展开的细节应随后续正文自然补充，有剧情价值的悬念改记入 thread_upsert（mystery/clue）即可，不要打断用户；仅在出现不立刻澄清就会导致世界库把人物/核心关系记错或写串的关键指代歧义时才极少提出，且绝不在 questions 中质疑回复是否截断、草稿/导演指令是否执行或篇幅长短；conflicts/questions 的 target 一律填中文实体名或简短主题，禁止输出 ent_xxx 等内部 ID。4) 秘密信息务必设 visibility:"secret" 与 knownBy（玩家用 "__USER__"）。5) 同时在 predictedNextIds 预判下一轮最可能牵扯的实体/伏笔 ID（最多 8 个）。',
    CATEGORY_DISCIPLINE,
    customNote ? `作者补充记录规则：${customNote}` : '',
    buildPatchContractSpec(state),
  ].filter(Boolean);

  const cleanUser = prepareAndClipForExtraction(userMessage, MAX_EXTRACT_USER_CHARS);
  const cleanAi = prepareAndClipForExtraction(aiMessage, MAX_EXTRACT_AI_CHARS);
  const historyRes = buildHistoryContextBlock(historyMessages, maxHistoryChars);
  const worldContext = buildExtractionWorldContext(state, {
    userMessage: cleanUser,
    aiMessage: cleanAi,
    historyText: historyRes.plainText,
    maxWorldChars,
    floorIndex,
  });

  const userParts = [
    `[楼层 #${floorIndex}]`,
    worldContext,
  ];
  if (historyRes.block) userParts.push(historyRes.block);
  if (mvuXml) userParts.push(mvuXml);
  userParts.push(
    `[本轮玩家输入]\n${cleanUser || '（无）'}`,
    `[本轮 AI 回复]\n${cleanAi || '（无）'}`,
    '请仅返回符合规范的 JSON 对象。'
  );

  return [
    { role: 'system', content: systemLines.join('\n\n') },
    { role: 'user', content: userParts.join('\n\n') },
  ];
}

export function buildSelectorMessages(candidateDirectoryText, opts = {}) {
  const { userMessage = '', lastAiTail = '' } = opts || {};
  const cleanUser = stripNonStoryBlocks(String(userMessage || ''));
  const cleanTail = stripNonStoryBlocks(String(lastAiTail || ''));
  return [
    {
      role: 'system',
      content: [
        '你是极速设定调度路由器。根据玩家最新输入和上一轮结尾，从候选目录中挑出本轮真正需要的条目 ID。',
        '严格返回极简 JSON：{ "l2": ["需要完整详情的ID"], "l1": ["只需摘要与状态的ID"], "drop": ["明显无关的噪声ID"] }。不要解释。',
      ].join('\n'),
    },
    {
      role: 'user',
      content: [
        cleanTail ? `[上一轮结尾]\n${cleanTail.slice(-350)}` : '',
        `[本轮玩家输入]\n${cleanUser.slice(0, 800)}`,
        `[候选目录 id|名称|定位]\n${candidateDirectoryText || '（空）'}`,
      ].filter(Boolean).join('\n\n'),
    },
  ];
}

export function buildArchiveChapterMessages(state, eventsToArchive = []) {
  const listText = (eventsToArchive || []).map((ev) => {
    const names = (ev.participantIds || [])
      .map((id) => (state && state.entities && state.entities[id] ? state.entities[id].name : id))
      .join('、');
    return `- (#${ev.floorIndex}${ev.inWorldTime ? '·' + ev.inWorldTime : ''}) ${ev.title}: ${ev.detail}${names ? ` [参与:${names}]` : ''}`;
  }).join('\n');

  return [
    {
      role: 'system',
      content: [
        '你是编年史归档员。请将一组近期细粒度事件浓缩为一个阶段章节摘要，保留所有对后续剧情有持久影响的客观后果。',
        '严格输出 JSON：{ "title": "章节标题", "summary": "150-300字阶段摘要", "keyFacts": ["持久后果1","持久后果2"], "entityIds": ["关联实体ID"] }。',
      ].join('\n'),
    },
    {
      role: 'user',
      content: `请归档以下 ${eventsToArchive.length} 条事件：\n${listText}`,
    },
  ];
}

export function buildWorkshopMessages(state, instruction, scopeEntityIds = []) {
  const scoped = Array.isArray(scopeEntityIds) && scopeEntityIds.length
    ? scopeEntityIds.map((id) => state && state.entities && state.entities[id]).filter(Boolean)
    : [];
  const allEntities = Object.values((state && state.entities) || {}).slice(0, 50);
  const summaryLines = allEntities.map((e) => {
    const cat = (state && Array.isArray(state.categories) ? state.categories : []).find((c) => c.id === e.catId);
    const catLabel = cat ? cat.name : '其他';
    const sum = String((e.canon && e.canon.summary) || '').replace(/\s+/g, ' ').slice(0, 120);
    return `- ${e.id} [${catLabel}] ${e.name}${sum ? `：${sum}` : ''}`;
  });
  const scopeText = scoped.length
    ? `重点参考以下条目全文：\n${scoped.map((e) => `### ${e.id} ${e.name}\n核心: ${e.canon.summary}\n状态: ${e.state.statusText || '无'}`).join('\n\n')}`
    : (summaryLines.length ? `已有实体目录（含基础设定摘要）：\n${summaryLines.join('\n')}` : buildCompactCatalog(state, 50));

  return [
    {
      role: 'system',
      content: [
        '你是「世界基底 · AI 设定工坊」助理。请按作者指令直接生成结构化设定变更提案（ops），为新实体同时填写精炼的 aliases、tags、l0（15-25字名片）与 l1（50-90字摘要）。',
        [
          '工坊重要纪律：',
          '1) 给已有角色/势力/器物**增加**能力、技能、性格、经历、设定细节时，必须使用 entity_patch_canon 且**只填写 canonAppend**（严禁同时填 canonSummary，严禁覆盖或清空原有基础设定）；只有作者明确要求“重写/替换全部设定”时才填 canonSummary。',
          '2) 角色的个人能力、天赋、功法、特技属于该角色自身设定（追加到该角色 canonAppend），**不要**单独新建「世界规则」条目；只有作用于整个世界的普遍法则才归入「世界规则」。',
          '3) relation_upsert 的 from 和 to 必须是真实存在的实体名称或 ID（如角色、势力组织、器物、地理环境）或本批新建的实体，严禁把能力名/概念名当作关系端点。',
          '4) 对已有实体做修改时，target 尽量填实体名称（不要编造不存在的 ID）。',
          '5) 每个 op 的 reason 字段用简洁中文一句话说明这次修改做了什么，方便作者直接审阅。',
          '6) 角色的永久能力、天赋、性格、背景等设定必须写入 entity_patch_canon 的 canonAppend，不要写入 entity_patch_state，也不要自造英文 fields 键名（如 specialAbility）；entity_patch_state 仅用于位置、临时状态、情绪、伤势和随身物品。',
          '7) 「世界规则」和「历史」条目禁止作为 relation_upsert 的端点（from/to），关系连线只用于角色、势力组织、器物和地理环境。',
          '8) 输出紧凑精炼的合法 JSON，不要在 JSON 外附加解释；单条新建实体的 summary 控制在 80-200 字内聚焦核心设定，l0/l1 保持简短或省略由系统自动生成。',
        ].join('\n'),
        CATEGORY_DISCIPLINE,
        buildPatchContractSpec(state),
      ].join('\n\n'),
    },
    {
      role: 'user',
      content: [
        scopeText,
        `[作者工坊指令]\n${String(instruction || '').trim()}`,
        '请输出包含 ops 的 JSON 对象。',
      ].join('\n\n'),
    },
  ];
}

export function buildInitWorldMessages(rawSourceText, genrePreset = 'general') {
  const preset = getGenrePreset(genrePreset);
  const fields = preset.stateFields.map((f) => `${f.key}(${f.label})`).join('、');
  return [
    {
      role: 'system',
      content: [
        `你是「世界基底」开局构筑助理。请将用户提供的角色卡/世界观大纲拆解为结构化初始设定（题材模板：${preset.name}，推荐状态字段：${fields}）。`,
        '要求：1) 实体做到核心设定与实时状态分离；2) 除核心「世界规则」外都填写精准 aliases 与 tags；3) 为每个实体生成 l0 与 l1；4) 同时提取初始关系网（relation_upsert）与伏笔（thread_upsert）；5) 设定开局 scene；6) 输出保持紧凑精炼，单条 summary 控制在 80-180 字内，优先提取核心角色、关键势力、重要器物与主线伏笔，不要在 JSON 外输出解释文字。',
        CATEGORY_DISCIPLINE,
        buildPatchContractSpec(null),
      ].join('\n\n'),
    },
    {
      role: 'user',
      content: `[原始设定文本]\n${String(rawSourceText || '').slice(0, 14000)}\n\n请拆解并仅返回合法 JSON 对象。`,
    },
  ];
}

export function formatEntityPreviewForWorkshop(state, ent) {
  return `${ent.id} | ${formatEntityL0(state, ent)}`;
}
