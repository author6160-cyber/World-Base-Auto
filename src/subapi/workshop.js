/* ============================================================
 * 世界基底（自动）v4.0 · AI 设定工坊、编年史自动归档与开局拆解
 * ------------------------------------------------------------
 * 全部复用 primary 主力槽，支持拒答自动重试 1 次。
 * 预览函数绝不修改传入 state，经人工确认后由 commit 函数落库。
 * ============================================================ */
import { LIMITS } from '../core/constants.js';
import { applyOpToState, markManualBasis } from '../core/event-sourcing.js';
import { createChronicleChapter, deterministicId, normalizeState } from '../core/schema.js';
import { classifyOpGovernance, extractJsonPayload, validateSubApiExtraction } from '../core/validator.js';
import { normalizeSubApiConfig } from './client.js';
import {
  buildArchiveChapterMessages,
  buildInitWorldMessages,
  buildWorkshopMessages,
} from './prompts.js';

async function callPrimaryWithRetry(client, config, messages, { signal = null } = {}) {
  const cfg = normalizeSubApiConfig(config);
  let resp = await client.sendSlotRequest(cfg, 'primary', messages, {
    signal,
    isRetry: false,
    applyPrefill: true,
  });
  if (resp.refusal && resp.refusal.refused && !resp.aborted) {
    resp = await client.sendSlotRequest(cfg, 'primary', messages, {
      signal,
      isRetry: true,
      applyPrefill: true,
    });
  }
  return resp;
}

export async function runWorkshopInstruction({
  client,
  config,
  state,
  instruction,
  scopeEntityIds = [],
  signal = null,
} = {}) {
  const text = String(instruction || '').trim();
  if (!text) return { ok: false, ops: [], rejectedOps: [], previews: [], refusal: null, error: '指令不能为空' };
  const messages = buildWorkshopMessages(state, text, scopeEntityIds);
  const resp = await callPrimaryWithRetry(client, config, messages, { signal });
  if (!resp.ok) {
    return {
      ok: false,
      ops: [],
      rejectedOps: [],
      previews: [],
      refusal: resp.refusal,
      error: resp.error || '工坊请求失败',
    };
  }
  const ex = extractJsonPayload(resp.content);
  if (!ex.ok) {
    return { ok: false, ops: [], rejectedOps: [], previews: [], refusal: null, error: `JSON 解析失败：${ex.error}` };
  }
  const val = validateSubApiExtraction(ex.data);
  const previews = val.ops.map((op) => ({
    op,
    governance: classifyOpGovernance(state, op),
  }));
  return {
    ok: true,
    ops: val.ops,
    rejectedOps: val.rejectedOps,
    previews,
    refusal: null,
    error: null,
  };
}

export function commitWorkshopPreview(state, opsLog, approvedOps = [], reason = 'AI 设定工坊采纳') {
  let nextState = normalizeState(state);
  for (const op of Array.isArray(approvedOps) ? approvedOps : []) {
    nextState = applyOpToState(nextState, op, { floorKey: '', floorIndex: -1, aiCreated: false });
  }
  return markManualBasis(nextState, opsLog, reason);
}

export function shouldAutoArchiveChronicle(state, threshold = LIMITS.CHRONICLE_ARCHIVE_THRESHOLD) {
  const events = (state && state.chronicle && Array.isArray(state.chronicle.events))
    ? state.chronicle.events
    : [];
  const unarchivedCount = events.filter((e) => e && !e.chapterId).length;
  return unarchivedCount >= Math.max(2, Number(threshold) || LIMITS.CHRONICLE_ARCHIVE_THRESHOLD);
}

export async function archiveChronicleEvents({
  client,
  config,
  state,
  eventIds = null,
  keepRecent = 5,
  signal = null,
} = {}) {
  const nextState = normalizeState(state);
  const unarchived = nextState.chronicle.events.filter((e) => e && !e.chapterId);
  let targets;
  if (Array.isArray(eventIds) && eventIds.length) {
    const pick = new Set(eventIds.map(String));
    targets = unarchived.filter((e) => pick.has(e.id));
  } else {
    const cut = Math.max(0, unarchived.length - Math.max(0, Number(keepRecent) || 0));
    targets = unarchived.slice(0, cut);
  }
  if (!targets.length) {
    return { ok: false, state: nextState, chapter: null, archivedCount: 0, refusal: null, error: '没有可归档的事件' };
  }

  const messages = buildArchiveChapterMessages(nextState, targets);
  const resp = await callPrimaryWithRetry(client, config, messages, { signal });
  if (!resp.ok) {
    return {
      ok: false,
      state: normalizeState(state),
      chapter: null,
      archivedCount: 0,
      refusal: resp.refusal,
      error: resp.error || '章节归档请求失败',
    };
  }
  const ex = extractJsonPayload(resp.content);
  if (!ex.ok) {
    return { ok: false, state: normalizeState(state), chapter: null, archivedCount: 0, refusal: null, error: `JSON 解析失败：${ex.error}` };
  }

  const floors = targets.map((e) => e.floorIndex).filter((n) => Number.isFinite(n) && n >= 0);
  const floorRange = floors.length ? [Math.min(...floors), Math.max(...floors)] : [0, 0];
  const entityIds = Array.isArray(ex.data.entityIds) && ex.data.entityIds.length
    ? ex.data.entityIds
    : Array.from(new Set(targets.flatMap((e) => e.participantIds || [])));
  const chapter = createChronicleChapter({
    id: deterministicId('chap', `${floorRange[0]}-${floorRange[1]}|${ex.data.title || targets.length}`),
    title: String(ex.data.title || `阶段归档 #${floorRange[0]}-${floorRange[1]}`).trim(),
    floorRange,
    summary: String(ex.data.summary || '').trim(),
    keyFacts: Array.isArray(ex.data.keyFacts) ? ex.data.keyFacts : [],
    entityIds,
    eventIds: targets.map((e) => e.id),
  });

  nextState.chronicle.chapters.push(chapter);
  const targetIdSet = new Set(targets.map((e) => e.id));
  for (const ev of nextState.chronicle.events) {
    if (targetIdSet.has(ev.id)) {
      ev.chapterId = chapter.id;
    }
  }

  return {
    ok: true,
    state: nextState,
    chapter,
    archivedCount: targets.length,
    refusal: null,
    error: null,
  };
}

export async function runOnboardingDecompose({
  client,
  config,
  rawSourceText,
  genrePreset = 'general',
  signal = null,
} = {}) {
  const src = String(rawSourceText || '').trim();
  if (!src) return { ok: false, scene: null, ops: [], rejectedOps: [], refusal: null, error: '设定文本不能为空' };
  const messages = buildInitWorldMessages(src, genrePreset);
  const resp = await callPrimaryWithRetry(client, config, messages, { signal });
  if (!resp.ok) {
    return { ok: false, scene: null, ops: [], rejectedOps: [], refusal: resp.refusal, error: resp.error || '开局拆解失败' };
  }
  const ex = extractJsonPayload(resp.content);
  if (!ex.ok) {
    return { ok: false, scene: null, ops: [], rejectedOps: [], refusal: null, error: `JSON 解析失败：${ex.error}` };
  }
  const val = validateSubApiExtraction(ex.data);
  return {
    ok: true,
    scene: val.scene,
    ops: val.ops,
    rejectedOps: val.rejectedOps,
    refusal: null,
    error: null,
  };
}
