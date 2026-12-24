/* ============================================================
 * 世界基底（自动）v4.0 · 调度管线编排与四槽位注入器
 * ------------------------------------------------------------
 * 统一串联：
 *   scoreEntities -> expandGraphScores -> (可选 mergeSelectorOverrides)
 *   -> scoreChronicleAndThreads -> allocateLodBudget -> renderSlotsPayload
 * 所有 setExtensionPrompt 严格传 scan=false，杜绝世界书递归干扰。
 * ============================================================ */
import { SLOTS } from '../core/constants.js';
import { isRuleCategory } from '../core/schema.js';
import { allocateLodBudget, estimateTokens, mergeSelectorOverrides } from './budget-lod.js';
import { expandGraphScores } from './graph-expand.js';
import {
  formatEntityL0,
  formatEntityL2,
  formatSceneNow,
  renderRulesTopSlot,
  renderSlotsPayload,
} from './renderer.js';
import { scoreChronicleAndThreads, scoreEntities } from './scorer.js';

function nowMs() {
  try {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      return performance.now();
    }
  } catch (e) {}
  return Date.now();
}

function resolvePromptTypes(ctx) {
  const pt = (ctx && (ctx.extension_prompt_types || ctx.extensionPromptTypes)) || {};
  return {
    NONE: pt.NONE != null ? pt.NONE : -1,
    IN_PROMPT: pt.IN_PROMPT != null ? pt.IN_PROMPT : 0,
    IN_CHAT: pt.IN_CHAT != null ? pt.IN_CHAT : 1,
    BEFORE_PROMPT: pt.BEFORE_PROMPT != null ? pt.BEFORE_PROMPT : 2,
  };
}

/**
 * 构建供 Mode B 发前精筛槽使用的极轻量 L0 候选名片目录（id|名|15字定位）。
 */
export function buildL0CandidateDirectory(state, scoredEntitiesMap, maxTokens = 1200) {
  const limit = Math.max(100, Number(maxTokens) || 1200);
  const rows = [];
  if (scoredEntitiesMap && typeof scoredEntitiesMap.entries === 'function') {
    for (const entry of scoredEntitiesMap.values()) {
      const ent = state && state.entities && state.entities[entry.entityId];
      if (!ent) continue;
      rows.push({ ent, score: entry.total || 0 });
    }
  } else {
    for (const ent of Object.values((state && state.entities) || {})) {
      if (!ent || !ent.flags || !ent.flags.enabled || ent.flags.alwaysOn) continue;
      rows.push({ ent, score: 0 });
    }
  }

  rows.sort((a, b) => (b.score - a.score) || a.ent.id.localeCompare(b.ent.id));

  const lines = [];
  const items = [];
  let tokens = 0;
  for (const { ent } of rows) {
    const l0 = formatEntityL0(state, ent).replace(/\s+/g, ' ').trim();
    const line = `${ent.id}|${ent.name}|${l0}`;
    const cost = estimateTokens(line + '\n');
    if (tokens + cost > limit) break;
    lines.push(line);
    items.push({ id: ent.id, name: ent.name, l0 });
    tokens += cost;
  }

  return {
    text: lines.join('\n'),
    items,
    tokens,
  };
}

export function runSchedulePipeline(state, chatMessages = [], opts = {}) {
  const t0 = nowMs();

  const scoreRes = scoreEntities(state, chatMessages, {
    config: opts.scorerConfig,
    simulatedUserInput: opts.simulatedUserInput,
    directorOverrides: opts.directorOverrides,
    activeSpeakerNames: opts.activeSpeakerNames,
  });

  const graphRes = expandGraphScores(state, scoreRes.scoresMap, {
    ...(opts.graphConfig || {}),
    scorerConfig: opts.scorerConfig,
  });

  let finalScoresMap = graphRes.scoresMap;
  let selectorMode = 'local';
  if (opts.selectorFallback) {
    selectorMode = 'selector_fallback';
  } else if (opts.selectorResult && typeof opts.selectorResult === 'object') {
    finalScoresMap = mergeSelectorOverrides(graphRes.scoresMap, opts.selectorResult);
    selectorMode = 'selector';
  }

  const ctScores = scoreChronicleAndThreads(state, finalScoresMap, chatMessages, {
    config: opts.scorerConfig,
    simulatedUserInput: opts.simulatedUserInput,
  });

  const alwaysOnEntities = scoreRes.alwaysOnIds
    .map((id) => state && state.entities && state.entities[id])
    .filter(Boolean);
  const alwaysOnRules = alwaysOnEntities.filter((e) => isRuleCategory(state, e.catId));
  const alwaysOnChars = alwaysOnEntities.filter((e) => !isRuleCategory(state, e.catId));

  const rulesTokens = estimateTokens(renderRulesTopSlot(state, alwaysOnRules));
  const alwaysOnCharTokens = alwaysOnChars.reduce((sum, e) => sum + estimateTokens(formatEntityL2(state, e)), 0);
  const sceneTokens = estimateTokens(formatSceneNow(state)) + alwaysOnCharTokens;

  const allocation = allocateLodBudget(
    state,
    finalScoresMap,
    { events: ctScores.events, chapters: ctScores.chapters },
    ctScores.threads,
    opts.budget || {},
    { rulesTokens, sceneTokens }
  );

  const rendered = renderSlotsPayload(state, allocation, chatMessages, {
    alwaysOnEntities,
    tokenEstimator: estimateTokens,
  });

  const elapsedMs = Number(Math.max(0, nowMs() - t0).toFixed(2));

  return {
    slots: rendered.slots,
    stats: {
      ...rendered.stats,
      budget: allocation.stats,
    },
    allocation,
    trace: {
      selectorMode,
      elapsedMs,
      curRound: scoreRes.curRound,
      decisions: allocation.decisions,
      excluded: scoreRes.excluded,
      graphEdges: graphRes.edges,
      alwaysOnIds: scoreRes.alwaysOnIds,
      fullPreviewText: rendered.fullPreviewText,
    },
  };
}

export function applyInjectionToHost(host, state, chatMessages = [], opts = {}) {
  const c = host && typeof host.getContext === 'function' ? host.getContext() : null;
  const activeSpeakerNames = opts.activeSpeakerNames !== undefined
    ? opts.activeSpeakerNames
    : (c ? [c.name1, c.name2].filter(Boolean) : []);
  const result = runSchedulePipeline(state, chatMessages, { ...opts, activeSpeakerNames });
  if (!c || typeof c.setExtensionPrompt !== 'function') {
    return { ...result, injected: false };
  }

  const PT = resolvePromptTypes(c);
  const spec = [
    [SLOTS.RULES_TOP, PT.IN_PROMPT, 0],
    [SLOTS.CANON_MID, PT.BEFORE_PROMPT, 0],
    [SLOTS.SCENE_D1, PT.IN_CHAT, 1],
    [SLOTS.DIRECTOR_D0, PT.IN_CHAT, 0],
  ];

  for (const [key, pos, depth] of spec) {
    const val = result.slots[key] || '';
    c.setExtensionPrompt(key, val, val ? pos : PT.NONE, depth, false);
  }
  return { ...result, injected: true };
}

export function clearAllInjectionSlots(host) {
  const c = host && typeof host.getContext === 'function' ? host.getContext() : null;
  if (!c || typeof c.setExtensionPrompt !== 'function') return false;
  const PT = resolvePromptTypes(c);
  for (const key of Object.values(SLOTS)) {
    c.setExtensionPrompt(key, '', PT.NONE, 0, false);
  }
  return true;
}
