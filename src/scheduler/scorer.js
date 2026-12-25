/* ============================================================
 * 世界基底（自动）v4.0 · 本地多维打分引擎
 * ------------------------------------------------------------
 * 零延迟（<15ms）计算所有实体、编年史与追踪器的综合相关性得分：
 *   S(e) = S_override + S_scene + S_mention + S_prewarm + S_graph + S_decay
 *
 * 根治 v3.2.0 缺陷：
 *   1. 扫描前彻底剔除 <world_edit> / <think> 等隐藏块，杜绝自触发；
 *   2. 大小写不敏感匹配 + ASCII 词边界保护 + 别名/标签多维召回；
 *   3. 轮次（round = AI 回复数）而非消息条数衰减，修复粘性过早过期。
 * ============================================================ */
import { getActiveSceneOverrides, isOneShotAlive } from '../director/director.js';
import { resolveEntityRef } from '../core/schema.js';

export const DEFAULT_SCORER_CONFIG = Object.freeze({
  scanRounds: 6,
  sceneScore: 85,
  userMentionScore: 75,
  protagonistScore: 72,
  aiMentionScore: 65,
  tagMentionWeight: 0.45,
  mentionDecay: 0.65,
  prewarmScore: 45,
  heatDecayBase: 28,
  heatDecayRate: 0.72,
  heatWindowRounds: 6,
  overridePinScore: 10000,
  forcePresentScore: 120,
  l2Threshold: 60,
  l1Threshold: 30,
});

const WE_ALIAS = 'world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑';
const WE_BLOCK_RE = new RegExp(
  `[<＜]\\s*(?:${WE_ALIAS})\\s*[>＞][\\s\\S]*?[<＜]\\s*[\\/／]\\s*(?:${WE_ALIAS})\\s*[>＞]`,
  'gi'
);
const WE_OPEN_TAIL_RE = new RegExp(`[<＜]\\s*(?:${WE_ALIAS})\\s*[>＞][\\s\\S]*$`, 'gi');
const THINK_TAIL_RE = /<(?:think|thinking)>[\s\S]*$/gi;
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g;
const STYLE_BLOCK_RE = /<style\b[^>]*>[\s\S]*?<\/style>/gi;
const SCRIPT_BLOCK_RE = /<script\b[^>]*>[\s\S]*?<\/script>/gi;
const SVG_BLOCK_RE = /<svg\b[^>]*>[\s\S]*?<\/svg>/gi;
const BASE64_IMG_RE = /data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=]{64,}/gi;
const COT_TAG_LIST = [
  'think', 'thinking', 'thought', 'thoughts', 'reasoning', 'cot', 'scratchpad',
  'draft', 'plot_draft', 'story_draft', 'draft_plan', 'plan', 'planning',
  'story_plan', 'scene_plan', 'outline', 'plot_outline', 'analysis',
  'reflection', 'checklist', 'self_check', 'director_check', 'inner_check',
  'thinking_process', 'thought_process', 'cot_process', 'antthinking',
  'seed:think', 'disclaimer', 'meta', 'ooc', 'preface', 'writer_note',
  'author_note', '思考', '思维链', '思维过程', '草稿', '剧情草稿', '构思',
  '剧情构思', '推演', '大纲', '剧情大纲', '规划', '剧情规划', '自检',
  '校验', '备忘', '幕后',
].join('|');
const COT_BLOCK_RE = new RegExp(
  `[<＜]\\s*(${COT_TAG_LIST})(?:\\s[^<>＜＞]*)?[>＞][\\s\\S]*?[<＜]\\s*[\\/／]\\s*\\1\\s*[>＞]`,
  'gi'
);
const COT_CLOSE_TAG_RE = new RegExp(
  `[<＜]\\s*[\\/／]\\s*(?:${COT_TAG_LIST})\\s*[>＞]`,
  'gi'
);
const COT_OPEN_TAG_RE = new RegExp(
  `[<＜]\\s*(?:${COT_TAG_LIST})(?:\\s[^<>＜＞]*)?[>＞]`,
  'gi'
);
const DETAILS_BLOCK_RE = /<details\b[^>]*>\s*<summary\b[^>]*>([\s\S]*?)<\/summary>[\s\S]*?<\/details>/gi;
const COT_SUMMARY_RE = /think|thought|draft|cot|plan|reason|scratch|analysis|outline|check|meta|思考|思维|草稿|构思|推演|大纲|规划|自检|分析|草拟|幕后|校验/i;
const PURE_ASCII_RE = /^[a-z0-9_-]+$/;

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function stripNonStoryBlocks(text, opts = {}) {
  if (typeof text !== 'string' || !text) return '';
  const { collapseWhitespace = false, strictThinkTail = false } = opts || {};

  let out = text
    .replace(HTML_COMMENT_RE, ' ')
    .replace(STYLE_BLOCK_RE, ' ')
    .replace(SCRIPT_BLOCK_RE, ' ')
    .replace(SVG_BLOCK_RE, ' ')
    .replace(BASE64_IMG_RE, ' ')
    .replace(WE_BLOCK_RE, ' ')
    .replace(WE_OPEN_TAIL_RE, ' ');

  for (let pass = 0; pass < 4; pass++) {
    const prev = out;
    out = out.replace(COT_BLOCK_RE, '\n');
    out = out.replace(DETAILS_BLOCK_RE, (full, summary) => (
      COT_SUMMARY_RE.test(String(summary || '')) ? '\n' : full
    ));
    if (out === prev) break;
  }

  // Prefill 场景：预设把 <draft>/<think> 放在 Assistant Prefill，消息开头无开标签只有 </draft>
  COT_CLOSE_TAG_RE.lastIndex = 0;
  let lastCloseEnd = -1;
  let closeMatch;
  while ((closeMatch = COT_CLOSE_TAG_RE.exec(out)) !== null) {
    lastCloseEnd = closeMatch.index + closeMatch[0].length;
  }
  if (lastCloseEnd >= 0 && out.slice(lastCloseEnd).trim().length >= 20) {
    out = out.slice(lastCloseEnd);
  }

  if (strictThinkTail) {
    out = out.replace(THINK_TAIL_RE, ' ');
  }

  COT_OPEN_TAG_RE.lastIndex = 0;
  const openMatch = COT_OPEN_TAG_RE.exec(out);
  if (openMatch) {
    if (out.slice(0, openMatch.index).trim().length >= 20) {
      out = out.slice(0, openMatch.index);
    } else {
      out = out.replace(COT_OPEN_TAG_RE, ' ');
    }
  }

  if (collapseWhitespace) {
    return out.replace(/\s+/g, ' ').trim();
  }
  return out
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function stripHiddenTags(text) {
  return stripNonStoryBlocks(text, { collapseWhitespace: true, strictThinkTail: true });
}

export function matchTermInText(textLower, term) {
  const hay = String(textLower || '');
  const raw = String(term == null ? '' : term).trim();
  if (!hay || !raw) return { matched: false, weight: 0 };
  const needle = raw.toLowerCase();
  if (needle === '<user>') return { matched: false, weight: 0 };

  if (PURE_ASCII_RE.test(needle)) {
    const re = new RegExp(`(?<![a-z0-9_])${escapeRegExp(needle)}(?![a-z0-9_])`, 'i');
    return re.test(hay) ? { matched: true, weight: 1.0 } : { matched: false, weight: 0 };
  }

  if (hay.includes(needle)) {
    return { matched: true, weight: needle.length === 1 ? 0.75 : 1.0 };
  }
  return { matched: false, weight: 0 };
}

export function currentRoundOf(chatMessages) {
  if (!Array.isArray(chatMessages)) return 0;
  let r = 0;
  for (const m of chatMessages) {
    if (m && !m.is_user) r += 1;
  }
  return r;
}

export function roundIndexOfMessage(chatMessages, msgIdx) {
  if (!Array.isArray(chatMessages) || msgIdx < 0) return 0;
  const end = Math.min(msgIdx, chatMessages.length - 1);
  let r = 0;
  for (let i = 0; i <= end; i++) {
    const m = chatMessages[i];
    if (m && !m.is_user) r += 1;
  }
  return r;
}

export function classifyTargetLod(score, cfg = DEFAULT_SCORER_CONFIG, opts = {}) {
  if (opts.pinned || opts.inScene) return 'L2';
  if (score >= cfg.l2Threshold) return 'L2';
  if (score >= cfg.l1Threshold) return 'L1';
  return 'L0';
}

function buildScanMessages(chatMessages, simulatedUserInput, scanRounds) {
  const base = Array.isArray(chatMessages) ? chatMessages.slice() : [];
  const sim = typeof simulatedUserInput === 'string' ? simulatedUserInput.trim() : '';
  if (sim) {
    base.push({ is_user: true, mes: sim, __simulated: true });
  }
  if (!base.length) return { messages: [], curRound: 0, latestUserIdx: -1, latestAiIdx: -1 };

  const curRound = currentRoundOf(base);
  const maxMsgs = Math.max(2, scanRounds * 2 + 2);
  const startIdx = Math.max(0, base.length - maxMsgs);

  let latestUserIdx = -1;
  let latestAiIdx = -1;
  const messages = [];
  for (let i = startIdx; i < base.length; i++) {
    const m = base[i];
    if (!m || typeof m.mes !== 'string') continue;
    const cleanLower = stripHiddenTags(m.mes).toLowerCase();
    if (!cleanLower) continue;
    const isUser = !!m.is_user;
    if (isUser) latestUserIdx = i;
    else latestAiIdx = i;
    const msgRound = roundIndexOfMessage(base, i);
    messages.push({
      idx: i,
      isUser,
      textLower: cleanLower,
      roundDelta: Math.max(0, curRound - msgRound),
    });
  }
  return { messages, curRound, latestUserIdx, latestAiIdx };
}

function bestTermMention(messages, terms, latestUserIdx, latestAiIdx, cfg) {
  let bestScore = 0;
  const matchedTerms = [];
  const seen = new Set();

  for (const term of terms) {
    const t = String(term || '').trim();
    if (!t || t.toLowerCase() === '<user>') continue;
    for (const msg of messages) {
      const hit = matchTermInText(msg.textLower, t);
      if (!hit.matched) continue;
      let rawScore;
      if (msg.idx === latestUserIdx && msg.isUser) {
        rawScore = cfg.userMentionScore * hit.weight;
      } else if (msg.idx === latestAiIdx && !msg.isUser) {
        rawScore = cfg.aiMentionScore * hit.weight;
      } else {
        const exp = msg.isUser ? Math.max(1, msg.roundDelta + 1) : Math.max(1, msg.roundDelta);
        rawScore = cfg.aiMentionScore * Math.pow(cfg.mentionDecay, exp) * hit.weight;
      }
      if (rawScore > bestScore) bestScore = rawScore;
      const key = t.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        matchedTerms.push(t);
      }
    }
  }
  return { score: Number(bestScore.toFixed(2)), matchedTerms };
}

function buildPrewarmIdSet(state) {
  const set = new Set();
  const list = state && state.scene && Array.isArray(state.scene.predictedNextIds)
    ? state.scene.predictedNextIds
    : [];
  for (const raw of list) {
    const key = String(raw || '').trim();
    if (!key) continue;
    set.add(key);
    const ref = resolveEntityRef(state, key);
    if (ref.entity) set.add(ref.entity.id);
  }
  return set;
}

function roundHeatDecay(chatMessages, curRound, lastFloor, cfg) {
  const floor = Number(lastFloor);
  if (!Number.isFinite(floor) || floor < 0) return 0;
  const delta = floor >= (Array.isArray(chatMessages) ? chatMessages.length : 0)
    ? 0
    : Math.max(0, curRound - roundIndexOfMessage(chatMessages, floor));
  if (delta > cfg.heatWindowRounds) return 0;
  return Number((cfg.heatDecayBase * Math.pow(cfg.heatDecayRate, delta)).toFixed(2));
}

export function scoreEntities(state, chatMessages = [], opts = {}) {
  const cfg = { ...DEFAULT_SCORER_CONFIG, ...(opts.config || {}) };
  const directorOverrides = opts.directorOverrides !== undefined
    ? opts.directorOverrides
    : getActiveSceneOverrides(state && state.director, chatMessages);

  const forcePresentSet = new Set(directorOverrides ? directorOverrides.forcePresentIds : []);
  const forceAbsentSet = new Set(directorOverrides ? directorOverrides.forceAbsentIds : []);
  const pinNextSet = new Set(directorOverrides ? directorOverrides.pinNextIds : []);
  const muteNextSet = new Set(directorOverrides ? directorOverrides.muteNextIds : []);

  const useLegacyScene = opts.useLegacyScene === true;
  const presentSet = useLegacyScene
    ? new Set(state && state.scene && Array.isArray(state.scene.presentEntityIds) ? state.scene.presentEntityIds : [])
    : new Set();
  const locationId = useLegacyScene && state && state.scene ? state.scene.locationId : null;
  const prewarmSet = useLegacyScene ? buildPrewarmIdSet(state) : new Set();
  const activeSpeakerSet = new Set(
    (Array.isArray(opts.activeSpeakerNames) ? opts.activeSpeakerNames : [])
      .map((s) => String(s || '').trim().toLowerCase())
      .filter(Boolean)
  );

  const { messages, curRound, latestUserIdx, latestAiIdx } = buildScanMessages(
    chatMessages,
    opts.simulatedUserInput,
    cfg.scanRounds
  );

  const scoresMap = new Map();
  const alwaysOnIds = [];
  const excluded = [];

  for (const ent of Object.values((state && state.entities) || {})) {
    if (!ent.flags || !ent.flags.enabled) {
      excluded.push({ entityId: ent.id, name: ent.name, reason: 'disabled' });
      continue;
    }
    const muteNextActive = ent.flags.muteMode === 'next'
      && (ent.flags.muteNextAt == null || ent.flags.muteNextAt < 0 || isOneShotAlive(ent.flags.muteNextAt, chatMessages));
    const isMuted = ent.flags.muteMode === 'always' || muteNextActive || muteNextSet.has(ent.id);
    if (isMuted) {
      excluded.push({ entityId: ent.id, name: ent.name, reason: 'muted' });
      continue;
    }
    if (ent.flags.alwaysOn) {
      alwaysOnIds.push(ent.id);
      continue;
    }

    const pinNextActive = ent.flags.pinMode === 'next'
      && (ent.flags.pinNextAt == null || ent.flags.pinNextAt < 0 || isOneShotAlive(ent.flags.pinNextAt, chatMessages));
    const isPinned = ent.flags.pinMode === 'always' || pinNextActive || pinNextSet.has(ent.id);
    const isForcePresent = forcePresentSet.has(ent.id);
    const isForceAbsent = forceAbsentSet.has(ent.id);
    const inScene = !isForceAbsent && (isForcePresent || ent.id === locationId || presentSet.has(ent.id));

    let override = 0;
    if (isPinned) override = cfg.overridePinScore;
    else if (isForcePresent) override = cfg.forcePresentScore;

    const scene = (!isForceAbsent && (ent.id === locationId || presentSet.has(ent.id)))
      ? cfg.sceneScore
      : 0;

    const isProtagonist = !isForceAbsent && activeSpeakerSet.size > 0 && ent.catId === 'cat_char'
      && [ent.name, ...(ent.aliases || [])].some((n) => activeSpeakerSet.has(String(n || '').trim().toLowerCase()));
    const protagonist = isProtagonist ? (cfg.protagonistScore || 0) : 0;

    const primaryTerms = [ent.name, ...(ent.aliases || [])]
      .map((t) => String(t || '').trim())
      .filter(Boolean);
    const primaryLowerSet = new Set(primaryTerms.map((t) => t.toLowerCase()));
    const tagTerms = (ent.tags || [])
      .map((t) => String(t || '').trim())
      .filter((t) => t && !primaryLowerSet.has(t.toLowerCase()));

    const primaryRes = bestTermMention(messages, primaryTerms, latestUserIdx, latestAiIdx, cfg);
    const tagWeight = Number.isFinite(Number(cfg.tagMentionWeight)) ? Math.max(0, Number(cfg.tagMentionWeight)) : 0.45;
    const tagRes = tagTerms.length
      ? bestTermMention(messages, tagTerms, latestUserIdx, latestAiIdx, cfg)
      : { score: 0, matchedTerms: [] };
    const weightedTagScore = Number((tagRes.score * tagWeight).toFixed(2));
    const mentionScore = Math.max(primaryRes.score, weightedTagScore);
    const mergedTerms = [];
    const seenMatched = new Set();
    for (const term of [...primaryRes.matchedTerms, ...tagRes.matchedTerms]) {
      const k = term.toLowerCase();
      if (seenMatched.has(k)) continue;
      seenMatched.add(k);
      mergedTerms.push(term);
    }
    const mentionRes = { score: mentionScore, matchedTerms: mergedTerms };
    const prewarm = prewarmSet.has(ent.id) ? cfg.prewarmScore : 0;

    const lastHeatFloor = Math.max(
      ent.heat ? ent.heat.lastMentionFloor : -1,
      ent.heat ? ent.heat.lastSceneFloor : -1
    );
    const decay = roundHeatDecay(chatMessages, curRound, lastHeatFloor, cfg);

    const total = Number((override + scene + protagonist + mentionRes.score + prewarm + decay).toFixed(2));
    const breakdown = {
      override,
      scene,
      protagonist,
      mention: mentionRes.score,
      prewarm,
      graph: 0,
      decay,
    };

    scoresMap.set(ent.id, {
      entityId: ent.id,
      name: ent.name,
      total,
      breakdown,
      matchedTerms: mentionRes.matchedTerms,
      targetLod: classifyTargetLod(total, cfg, { pinned: isPinned, inScene }),
      pinned: isPinned,
      inScene,
    });
  }

  return {
    scoresMap,
    alwaysOnIds,
    excluded,
    curRound,
  };
}

export function scoreChronicleAndThreads(state, entityScoresMap, chatMessages = [], opts = {}) {
  const cfg = { ...DEFAULT_SCORER_CONFIG, ...(opts.config || {}) };
  const prewarmSet = buildPrewarmIdSet(state);
  const { messages, curRound, latestUserIdx, latestAiIdx } = buildScanMessages(
    chatMessages,
    opts.simulatedUserInput,
    cfg.scanRounds
  );

  const highScoreEntitySet = new Set();
  if (entityScoresMap && typeof entityScoresMap.entries === 'function') {
    for (const [id, entry] of entityScoresMap.entries()) {
      if (entry.inScene || entry.pinned || entry.total >= cfg.l1Threshold) {
        highScoreEntitySet.add(id);
      }
    }
  }

  const events = [];
  const rawEvents = (state && state.chronicle && Array.isArray(state.chronicle.events))
    ? state.chronicle.events
    : [];
  for (const ev of rawEvents) {
    if (ev.chapterId) continue; // 已折叠进章节的明细不单独占注入配额
    const floorDelta = ev.floorIndex >= 0
      ? Math.max(0, curRound - roundIndexOfMessage(chatMessages, ev.floorIndex))
      : 0;
    const recency = Number((45 * Math.pow(0.8, floorDelta)).toFixed(2));
    const overlap = (ev.participantIds || []).filter((id) => highScoreEntitySet.has(id)).length;
    const mentionRes = bestTermMention(messages, [ev.title], latestUserIdx, latestAiIdx, cfg);
    const prewarm = prewarmSet.has(ev.id) ? cfg.prewarmScore : 0;
    const total = Number((recency + Math.min(40, overlap * 16) + mentionRes.score * 0.6 + prewarm).toFixed(2));
    events.push({ id: ev.id, total, floorIndex: ev.floorIndex, overlap, matchedTerms: mentionRes.matchedTerms });
  }
  events.sort((a, b) => (b.total - a.total) || (b.floorIndex - a.floorIndex) || a.id.localeCompare(b.id));

  const chapters = [];
  const rawChapters = (state && state.chronicle && Array.isArray(state.chronicle.chapters))
    ? state.chronicle.chapters
    : [];
  for (const ch of rawChapters) {
    const overlap = (ch.entityIds || []).filter((id) => highScoreEntitySet.has(id)).length;
    const mentionRes = bestTermMention(messages, [ch.title, ...(ch.keyFacts || []).slice(0, 3)], latestUserIdx, latestAiIdx, cfg);
    const prewarm = prewarmSet.has(ch.id) ? cfg.prewarmScore : 0;
    const total = Number((20 + Math.min(45, overlap * 15) + mentionRes.score * 0.7 + prewarm).toFixed(2));
    chapters.push({ id: ch.id, total, overlap, matchedTerms: mentionRes.matchedTerms });
  }
  chapters.sort((a, b) => (b.total - a.total) || a.id.localeCompare(b.id));

  const threads = [];
  for (const th of Object.values((state && state.threads) || {})) {
    const mentionRes = bestTermMention(messages, [th.title], latestUserIdx, latestAiIdx, cfg);
    const prewarm = prewarmSet.has(th.id) ? cfg.prewarmScore : 0;
    if ((th.status === 'abandoned' || th.status === 'resolved') && mentionRes.score === 0 && prewarm === 0) continue;
    const statusBonus = th.status === 'active' ? 40 : (th.status === 'dormant' ? 12 : 4);
    const overlap = (th.relatedEntityIds || []).filter((id) => highScoreEntitySet.has(id)).length;
    const total = Number((statusBonus + Math.min(45, overlap * 15) + mentionRes.score * 0.8 + prewarm).toFixed(2));
    threads.push({ id: th.id, status: th.status, total, overlap, matchedTerms: mentionRes.matchedTerms });
  }
  threads.sort((a, b) => (b.total - a.total) || a.id.localeCompare(b.id));

  return { events, chapters, threads };
}
