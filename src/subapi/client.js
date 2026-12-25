/* ============================================================
 * 世界基底（自动）v4.0 · 副 API 双槽位统一客户端
 * ------------------------------------------------------------
 * 严格精简为双槽位（支持一键共用）：
 *   - primary  : 主力提取槽（回后异步提取 / 章节归档 / 设定工坊 / 开局拆解）
 *   - selector : 发前精筛槽（可选开关，默认 sharePrimary=true 复用主力槽）
 *
 * 支持双接入：
 *   1. st_profile    ：复用 SillyTavern Connection Manager Profile
 *   2. custom_openai ：独立 OpenAI 兼容端点（含模型 temperature 兼容与 Gemini BLOCK_NONE）
 * ============================================================ */
import { extractJsonPayload } from '../core/validator.js';
import { detectRefusal, isTruncatedFinishReason } from './refusal.js';
import {
  applyWrapperToMessages,
  createDefaultWrapperPreset,
  normalizeWrapperPreset,
  stitchPrefillContent,
} from './wrapper-preset.js';

export const GEMINI_SAFETY_BLOCK_NONE = Object.freeze([
  Object.freeze({ category: 'HARM_CATEGORY_HARASSMENT', threshold: 'OFF' }),
  Object.freeze({ category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'OFF' }),
  Object.freeze({ category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'OFF' }),
  Object.freeze({ category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'OFF' }),
  Object.freeze({ category: 'HARM_CATEGORY_CIVIC_INTEGRITY', threshold: 'BLOCK_NONE' }),
]);

const NO_TEMP_MODEL_RE = /(?:claude-(?:opus-4-[78]|fable-5|mythos-5)|(?:^|\/)o[134](?:-|$))/i;
const GEMINI_HINT_RE = /gemini|generativelanguage/i;
const REASONING_OR_HIGH_CAP_MODEL_RE = /(?:gemini-(?:2\.5|3|helium|thinking|pro)|deepseek-(?:r1|reasoner)|(?:^|\/)o[134](?:-|$)|qwq|thinking|reasoner)/i;

export const AUTO_PRIMARY_MAX_TOKENS = 8192;
export const AUTO_PRIMARY_REASONING_MAX_TOKENS = 16384;
export const AUTO_SELECTOR_MAX_TOKENS = 1024;
export const AUTO_SELECTOR_REASONING_MAX_TOKENS = 2048;
export const ADAPTIVE_MAX_TOKENS_CEILING = 32768;

export function isReasoningOrHighCapModel(modelName) {
  return REASONING_OR_HIGH_CAP_MODEL_RE.test(String(modelName || '').trim());
}

export function isMaxTokensHttp400Error(httpStatus, errorText) {
  if (Number(httpStatus) !== 400) return false;
  return /max[_\s-]?(?:output[_\s-]?)?(?:completion[_\s-]?)?tokens|token[_\s-]?limit|completion\s+tokens|range|too\s+large|exceed/i.test(String(errorText || ''));
}

export function parseMaxTokensCapFromError(errorText, attemptedMaxTokens) {
  const attempted = Math.floor(Number(attemptedMaxTokens) || 0);
  const text = String(errorText || '');
  const rangeMatch = text.match(/range[^\[]{0,24}\[\s*\d+\s*,\s*(\d{3,6})\s*\]/i);
  if (rangeMatch) {
    const parsed = Number(rangeMatch[1]);
    if (Number.isFinite(parsed) && parsed >= 256 && parsed < attempted) return Math.floor(parsed);
  }
  const numMatch = text.match(/(?:at\s+most|maximum(?:\s+allowed)?(?:\s+is)?|<=?|limit(?:\s+is|\s+of)?|supports?\s+up\s+to|max[_\s-]?(?:output|completion)?[_\s-]?tokens[^0-9]{0,20})(\d{3,6})/i);
  if (numMatch) {
    const parsed = Number(numMatch[1]);
    if (Number.isFinite(parsed) && parsed >= 256 && parsed < attempted) return Math.floor(parsed);
  }
  if (attempted > 16384) return 16384;
  if (attempted > 8192) return 8192;
  if (attempted > 4096) return 4096;
  if (attempted > 2048) return 2048;
  return 0;
}

export function computeInitialSlotMaxTokens(slot, slotName = 'primary', effectiveModel = '') {
  if (slot && Number(slot.maxTokens) > 0) return Math.floor(Number(slot.maxTokens));
  const highCap = isReasoningOrHighCapModel(effectiveModel);
  if (slotName === 'selector') {
    return highCap ? AUTO_SELECTOR_REASONING_MAX_TOKENS : AUTO_SELECTOR_MAX_TOKENS;
  }
  return highCap ? AUTO_PRIMARY_REASONING_MAX_TOKENS : AUTO_PRIMARY_MAX_TOKENS;
}

function nowMs() {
  try {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      return performance.now();
    }
  } catch (e) {}
  return Date.now();
}

function cleanPlainObject(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    const key = String(k || '').trim();
    if (!key) continue;
    out[key] = v;
  }
  return out;
}

export function createDefaultSubApiConfig() {
  return {
    configVersion: 4,
    workshopMode: 'main_api', // 'main_api' | 'sub_api'
    enabled: false,
    cadence: 'every_turn',
    batchIntervalTurns: 3,
    enablePreTurnSelector: false,
    selectorTimeoutMs: 3000,
    mvuReadOnlyBridge: false,
    extractIncludeOpening: true,
    extractHistoryRounds: 2,
    extractHistoryMaxChars: 6000,
    extractWorldMaxChars: 8000,
    primary: {
      backend: 'custom_openai', // 'custom_openai' | 'st_profile'
      stProfileId: '',
      baseUrl: '',
      apiKey: '',
      model: '',
      maxTokens: 0, // 0 = 自动（常规 8192 / 推理 16384，支持自适应与 400 自动降档）
      temperature: 0.2,
      timeoutMs: 90000,
      geminiSafetyBlockNone: true,
      extraHeaders: {},
      extraBody: {},
    },
    selector: {
      sharePrimary: true,
      backend: 'custom_openai',
      stProfileId: '',
      baseUrl: '',
      apiKey: '',
      model: '',
      maxTokens: 0, // 0 = 自动（常规 1024 / 推理 2048）
      temperature: 0,
      timeoutMs: 3000,
      geminiSafetyBlockNone: true,
      extraHeaders: {},
      extraBody: {},
    },
    wrapperPreset: createDefaultWrapperPreset(),
    customExtractionNote: '',
  };
}

function normalizeSlot(raw, def) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const backend = r.backend === 'st_profile' ? 'st_profile' : 'custom_openai';
  let maxTokens = def.maxTokens;
  if (r.maxTokens === 0 || r.maxTokens === '0' || r.maxTokens === '' || r.maxTokens === null) {
    maxTokens = 0;
  } else if (r.maxTokens !== undefined) {
    const n = Number(r.maxTokens);
    maxTokens = Number.isFinite(n)
      ? (n <= 0 ? 0 : Math.max(64, Math.min(65536, Math.floor(n))))
      : def.maxTokens;
  }
  const temperature = r.temperature === null ? null : (Number.isFinite(Number(r.temperature)) ? Math.max(0, Math.min(2, Number(r.temperature))) : def.temperature);
  const timeoutMs = Number.isFinite(Number(r.timeoutMs)) ? Math.max(50, Math.min(240000, Math.floor(Number(r.timeoutMs)))) : def.timeoutMs;
  return {
    backend,
    stProfileId: String(r.stProfileId || '').trim(),
    baseUrl: String(r.baseUrl || '').trim(),
    apiKey: String(r.apiKey || '').trim(),
    model: String(r.model || '').trim(),
    maxTokens,
    temperature,
    timeoutMs,
    geminiSafetyBlockNone: r.geminiSafetyBlockNone !== false,
    extraHeaders: cleanPlainObject(r.extraHeaders),
    extraBody: cleanPlainObject(r.extraBody),
  };
}

export function normalizeSubApiConfig(raw) {
  const def = createDefaultSubApiConfig();
  if (!raw || typeof raw !== 'object') return def;
  const workshopMode = raw.workshopMode === 'sub_api' ? 'sub_api' : 'main_api';
  const cadence = ['every_turn', 'every_n_turns', 'manual'].includes(raw.cadence) ? raw.cadence : def.cadence;
  const batchIntervalTurns = Number.isFinite(Number(raw.batchIntervalTurns))
    ? Math.max(2, Math.min(20, Math.floor(Number(raw.batchIntervalTurns))))
    : def.batchIntervalTurns;
  const selectorTimeoutMs = Number.isFinite(Number(raw.selectorTimeoutMs))
    ? Math.max(50, Math.min(15000, Math.floor(Number(raw.selectorTimeoutMs))))
    : def.selectorTimeoutMs;
  const extractIncludeOpening = raw.extractIncludeOpening !== false;
  const extractHistoryRounds = Number.isFinite(Number(raw.extractHistoryRounds))
    ? Math.max(0, Math.min(6, Math.floor(Number(raw.extractHistoryRounds))))
    : def.extractHistoryRounds;
  const extractHistoryMaxChars = Number.isFinite(Number(raw.extractHistoryMaxChars))
    ? Math.max(500, Math.min(24000, Math.floor(Number(raw.extractHistoryMaxChars))))
    : def.extractHistoryMaxChars;
  const extractWorldMaxChars = Number.isFinite(Number(raw.extractWorldMaxChars))
    ? Math.max(1500, Math.min(32000, Math.floor(Number(raw.extractWorldMaxChars))))
    : def.extractWorldMaxChars;

  const isLegacyV2 = !(Number(raw.configVersion) >= 3);
  const rawPrimary = raw.primary && typeof raw.primary === 'object' ? { ...raw.primary } : {};
  const rawSelector = raw.selector && typeof raw.selector === 'object' ? { ...raw.selector } : {};
  if (isLegacyV2) {
    if (Number(rawPrimary.maxTokens) === 1800 || Number(rawPrimary.maxTokens) === 4096) rawPrimary.maxTokens = 0;
    if (Number(rawPrimary.timeoutMs) === 45000 || Number(rawPrimary.timeoutMs) === 60000) rawPrimary.timeoutMs = 90000;
    if (Number(rawSelector.maxTokens) === 256 || Number(rawSelector.maxTokens) === 512) rawSelector.maxTokens = 0;
  }

  const primary = normalizeSlot(rawPrimary, def.primary);
  const selectorBase = normalizeSlot(rawSelector, def.selector);
  const selector = {
    sharePrimary: raw.selector && typeof raw.selector.sharePrimary === 'boolean' ? raw.selector.sharePrimary : true,
    ...selectorBase,
  };

  return {
    configVersion: 4,
    workshopMode,
    enabled: raw.enabled === true,
    cadence,
    batchIntervalTurns,
    enablePreTurnSelector: raw.enablePreTurnSelector === true,
    selectorTimeoutMs,
    mvuReadOnlyBridge: raw.mvuReadOnlyBridge === true,
    extractIncludeOpening,
    extractHistoryRounds,
    extractHistoryMaxChars,
    extractWorldMaxChars,
    primary,
    selector,
    wrapperPreset: normalizeWrapperPreset(raw.wrapperPreset),
    customExtractionNote: String(raw.customExtractionNote || '').trim().slice(0, 1200),
  };
}

export function resolveSlotConfig(config, slotName = 'primary') {
  const cfg = normalizeSubApiConfig(config);
  if (slotName !== 'selector') return { ...cfg.primary };
  if (!cfg.selector.sharePrimary) return { ...cfg.selector };
  return {
    ...cfg.primary,
    maxTokens: cfg.selector.maxTokens,
    temperature: cfg.selector.temperature,
    timeoutMs: cfg.selectorTimeoutMs || cfg.selector.timeoutMs,
  };
}

export function listStConnectionProfiles(ctx) {
  const out = [];
  try {
    const profiles = ctx && ctx.extensionSettings && ctx.extensionSettings.connectionManager && ctx.extensionSettings.connectionManager.profiles;
    if (!Array.isArray(profiles)) return out;
    for (const p of profiles) {
      if (!p || typeof p !== 'object' || !p.id) continue;
      const api = String(p.api || p.type || '');
      out.push({
        id: String(p.id),
        name: String(p.name || p.id),
        api,
        source: String(p.api || p.source || p.type || ''),
        model: String(p.model || ''),
      });
    }
  } catch (e) {}
  return out;
}

export function shouldOmitTemperature(modelName) {
  return NO_TEMP_MODEL_RE.test(String(modelName || '').trim());
}

export function buildChatCompletionsUrl(baseUrl) {
  const raw = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!raw) return '';
  if (/\/chat\/completions$/i.test(raw)) return raw;
  return `${raw}/chat/completions`;
}

function createLinkedAbort(parentSignal, timeoutMs) {
  const controller = new AbortController();
  let timedOut = false;
  let timer = null;

  const onParentAbort = () => {
    try { controller.abort(parentSignal.reason); } catch (e) { controller.abort(); }
  };

  if (parentSignal) {
    if (parentSignal.aborted) {
      onParentAbort();
    } else if (typeof parentSignal.addEventListener === 'function') {
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }
  }

  if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
    timer = setTimeout(() => {
      timedOut = true;
      try { controller.abort(new Error('SUBAPI_TIMEOUT')); } catch (e) { controller.abort(); }
    }, timeoutMs);
  }

  return {
    signal: controller.signal,
    wasTimedOut: () => timedOut,
    cleanup() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (parentSignal && typeof parentSignal.removeEventListener === 'function') {
        parentSignal.removeEventListener('abort', onParentAbort);
      }
    },
  };
}

function extractOpenAiFields(data) {
  if (!data || typeof data !== 'object') {
    return { rawContent: '', finishReason: '', refusalField: '', rawChoicesCount: null, promptBlockReason: '', hasReasoning: false, envelopeError: '', envelopeErrorCode: '' };
  }
  const promptBlockReason = (data.promptFeedback && data.promptFeedback.blockReason) || '';
  if (data.error && !Array.isArray(data.choices) && !Array.isArray(data.candidates)) {
    const errCode = String((data.error && (data.error.code || data.error.status || data.error.type)) || '');
    const errMsg = String(
      (data.error && data.error.message)
      || (typeof data.error === 'string' ? data.error : JSON.stringify(data.error))
    ).slice(0, 220);
    return {
      rawContent: '',
      finishReason: isTruncatedFinishReason(errCode) ? errCode : '',
      refusalField: '',
      rawChoicesCount: null,
      promptBlockReason: String(promptBlockReason || ''),
      hasReasoning: false,
      envelopeError: errMsg,
      envelopeErrorCode: errCode,
    };
  }
  if (Array.isArray(data.choices)) {
    const first = data.choices[0];
    const msg = first && first.message ? first.message : {};
    let content = '';
    let hasThinkingPart = false;
    if (typeof msg.content === 'string') {
      content = msg.content;
    } else if (Array.isArray(msg.content)) {
      const textParts = [];
      for (const p of msg.content) {
        if (!p || typeof p !== 'object') {
          if (typeof p === 'string') textParts.push(p);
          continue;
        }
        if (p.type === 'thinking' || p.type === 'reasoning') {
          hasThinkingPart = true;
          continue;
        }
        if (typeof p.text === 'string') textParts.push(p.text);
      }
      content = textParts.join('');
    } else if (typeof (first && first.text) === 'string') {
      content = first.text;
    }
    const hasReasoning = Boolean(msg.reasoning_content || msg.reasoning || hasThinkingPart);
    return {
      rawContent: content,
      finishReason: String((first && (first.finish_reason || first.finishReason)) || ''),
      refusalField: String(msg.refusal || ''),
      rawChoicesCount: data.choices.length,
      promptBlockReason: String(promptBlockReason || ''),
      hasReasoning,
      envelopeError: '',
      envelopeErrorCode: '',
    };
  }
  if (Array.isArray(data.candidates)) {
    const first = data.candidates[0];
    const parts = first && first.content && Array.isArray(first.content.parts) ? first.content.parts : [];
    const hasReasoning = parts.some((p) => p && p.thought === true);
    const content = parts
      .filter((p) => p && p.thought !== true && typeof p.text === 'string')
      .map((p) => p.text)
      .join('');
    return {
      rawContent: content,
      finishReason: String((first && first.finishReason) || ''),
      refusalField: '',
      rawChoicesCount: data.candidates.length,
      promptBlockReason: String(promptBlockReason || ''),
      hasReasoning,
      envelopeError: '',
      envelopeErrorCode: '',
    };
  }
  return {
    rawContent: typeof data.content === 'string' ? data.content : '',
    finishReason: String(data.finish_reason || data.finishReason || ''),
    refusalField: String(data.refusal || ''),
    rawChoicesCount: null,
    promptBlockReason: String(promptBlockReason || ''),
    hasReasoning: Boolean(data.reasoning || data.reasoning_content),
    envelopeError: '',
    envelopeErrorCode: '',
  };
}

function buildTruncatedError(rawContent, hasReasoning, effectiveMaxTokens) {
  if (!String(rawContent || '').trim()) {
    return hasReasoning
      ? `输出达到长度上限（${effectiveMaxTokens}），思考过程占满了全部长度，未能生成正文`
      : `输出达到长度上限（${effectiveMaxTokens}），未能返回内容`;
  }
  return `输出达到长度上限（${effectiveMaxTokens}），内容中途被截断`;
}

function formatTimeoutError(timeoutMs) {
  const sec = Math.max(1, Math.round((Number(timeoutMs) || 60000) / 1000));
  return `请求超时（超过 ${sec} 秒未返回）`;
}

export function createSubApiClient(deps = {}) {
  const host = deps.host || null;
  const fetchFn = deps.fetchImpl || (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);
  const adaptiveCache = new Map();

  function getSlotMeta(config, slotName = 'primary') {
    const cfg = normalizeSubApiConfig(config);
    const slot = resolveSlotConfig(cfg, slotName);
    const ctx = host && typeof host.getContext === 'function' ? host.getContext() : null;
    const matchedProfile = slot.backend === 'st_profile'
      ? listStConnectionProfiles(ctx).find((p) => p.id === slot.stProfileId) || null
      : null;
    const effectiveModel = slot.model || (matchedProfile && matchedProfile.model) || '';
    const endpointKey = slot.backend === 'st_profile'
      ? slot.stProfileId
      : buildChatCompletionsUrl(slot.baseUrl);
    const cacheKey = `${slot.backend}|${endpointKey}|${effectiveModel}|${slotName}`;
    return { cfg, slot, ctx, effectiveModel, cacheKey };
  }

  function resolveEffectiveMaxTokens(config, slotName = 'primary', opts = {}) {
    const { slot, effectiveModel, cacheKey } = getSlotMeta(config, slotName);
    const base = computeInitialSlotMaxTokens(slot, slotName, effectiveModel);
    const cached = adaptiveCache.get(cacheKey) || { floorTokens: 0, capTokens: 0 };
    const minMaxTokens = Number(opts && opts.minMaxTokens) || 0;
    let val = Math.max(base, minMaxTokens, cached.floorTokens || 0);
    if (cached.capTokens > 0) val = Math.min(val, cached.capTokens);
    return Math.max(64, Math.min(65536, Math.floor(val)));
  }

  function noteAdaptiveFloor(config, slotName = 'primary', tokens = 0) {
    const t = Math.floor(Number(tokens) || 0);
    if (t <= 0) return;
    const { cacheKey } = getSlotMeta(config, slotName);
    const prev = adaptiveCache.get(cacheKey) || { floorTokens: 0, capTokens: 0 };
    let nextFloor = Math.min(ADAPTIVE_MAX_TOKENS_CEILING, Math.max(prev.floorTokens || 0, t));
    if (prev.capTokens > 0) nextFloor = Math.min(nextFloor, prev.capTokens);
    adaptiveCache.set(cacheKey, { ...prev, floorTokens: nextFloor });
  }

  function resetAdaptiveCache() {
    adaptiveCache.clear();
  }

  async function sendSlotRequest(config, slotName, baseMessages, opts = {}) {
    const t0 = nowMs();
    const { cfg, slot, ctx, effectiveModel, cacheKey } = getSlotMeta(config, slotName);
    const isRetry = !!opts.isRetry;
    const applyPrefill = opts.applyPrefill !== false;
    const timeoutMs = Number.isFinite(Number(opts.timeoutMs)) ? Number(opts.timeoutMs) : slot.timeoutMs;
    const cached = adaptiveCache.get(cacheKey) || { floorTokens: 0, capTokens: 0 };
    let effectiveMaxTokens = (Number.isFinite(Number(opts.maxTokens)) && Number(opts.maxTokens) > 0)
      ? Math.max(64, Math.min(65536, Math.floor(Number(opts.maxTokens))))
      : resolveEffectiveMaxTokens(cfg, slotName);
    if (cached.capTokens > 0 && !opts._downshifted) {
      effectiveMaxTokens = Math.min(effectiveMaxTokens, cached.capTokens);
    }

    const { messages, usedWrapper, usedPrefill } = applyWrapperToMessages(
      baseMessages,
      cfg.wrapperPreset,
      { isRetry, applyPrefill, stContext: ctx }
    );

    const linked = createLinkedAbort(opts.signal, timeoutMs);
    const elapsed = () => Number(Math.max(0, nowMs() - t0).toFixed(2));

    const finalizeSuccessFields = (fields, httpStatus) => {
      if (fields.envelopeError && !isTruncatedFinishReason(fields.finishReason)) {
        return {
          ok: false,
          content: '',
          rawContent: fields.rawContent,
          finishReason: fields.finishReason,
          refusal: { refused: false, kind: null, reason: '', retryable: false },
          httpStatus,
          aborted: false,
          timedOut: false,
          truncated: false,
          hasReasoning: !!fields.hasReasoning,
          usedMaxTokens: effectiveMaxTokens,
          error: fields.envelopeError,
          elapsedMs: elapsed(),
          usedWrapper,
          usedPrefill,
        };
      }
      const content = (usedPrefill && String(fields.rawContent || '').trim())
        ? stitchPrefillContent(fields.rawContent, usedPrefill)
        : fields.rawContent;
      const refusal = detectRefusal({ ...fields, content, rawContent: fields.rawContent, httpStatus });
      const truncated = isTruncatedFinishReason(fields.finishReason);
      const parsedOk = Boolean(String(content || '').trim() && extractJsonPayload(content).ok);
      const truncatedIncomplete = truncated && !parsedOk;
      return {
        ok: !refusal.refused && !truncatedIncomplete,
        content,
        rawContent: fields.rawContent,
        finishReason: fields.finishReason,
        refusal,
        httpStatus,
        aborted: false,
        timedOut: false,
        truncated,
        hasReasoning: !!fields.hasReasoning,
        usedMaxTokens: effectiveMaxTokens,
        error: refusal.refused
          ? refusal.reason
          : (truncatedIncomplete ? buildTruncatedError(fields.rawContent, fields.hasReasoning, effectiveMaxTokens) : null),
        elapsedMs: elapsed(),
        usedWrapper,
        usedPrefill,
      };
    };

    try {
      if (slot.backend === 'st_profile') {
        const svc = ctx && ctx.ConnectionManagerRequestService;
        if (!svc || typeof svc.sendRequest !== 'function') {
          return {
            ok: false,
            content: '',
            rawContent: '',
            finishReason: '',
            refusal: { refused: false, kind: null, reason: '', retryable: false },
            httpStatus: 0,
            aborted: false,
            timedOut: false,
            truncated: false,
            hasReasoning: false,
            usedMaxTokens: effectiveMaxTokens,
            error: '当前酒馆环境未开放连接配置调用服务',
            elapsedMs: elapsed(),
            usedWrapper,
            usedPrefill,
          };
        }
        if (!slot.stProfileId) {
          return {
            ok: false,
            content: '',
            rawContent: '',
            finishReason: '',
            refusal: { refused: false, kind: null, reason: '', retryable: false },
            httpStatus: 0,
            aborted: false,
            timedOut: false,
            truncated: false,
            hasReasoning: false,
            usedMaxTokens: effectiveMaxTokens,
            error: '未选择酒馆连接配置',
            elapsedMs: elapsed(),
            usedWrapper,
            usedPrefill,
          };
        }

        const customParams = {};
        if (slot.model) {
          customParams.model = slot.model;
        }
        if (!shouldOmitTemperature(effectiveModel) && slot.temperature !== null) {
          customParams.temperature = slot.temperature;
        }
        if (slot.geminiSafetyBlockNone && GEMINI_HINT_RE.test(effectiveModel)) {
          customParams.safetySettings = GEMINI_SAFETY_BLOCK_NONE;
        }

        const rawResp = await Promise.race([
          svc.sendRequest(slot.stProfileId, messages, effectiveMaxTokens, {
            stream: false,
            signal: linked.signal,
            extractData: true,
            includePreset: false,
            includeInstruct: false,
          }, customParams),
          new Promise((_, reject) => {
            if (linked.signal.aborted) {
              reject(new Error(linked.wasTimedOut() ? 'SUBAPI_TIMEOUT' : 'SUBAPI_ABORTED'));
              return;
            }
            linked.signal.addEventListener('abort', () => {
              reject(new Error(linked.wasTimedOut() ? 'SUBAPI_TIMEOUT' : 'SUBAPI_ABORTED'));
            }, { once: true });
          }),
        ]);

        const fields = typeof rawResp === 'string'
          ? { rawContent: rawResp, finishReason: '', refusalField: '', rawChoicesCount: null, promptBlockReason: '', hasReasoning: false, envelopeError: '', envelopeErrorCode: '' }
          : extractOpenAiFields(rawResp);
        return finalizeSuccessFields(fields, 200);
      }

      // custom_openai 路径
      if (!fetchFn) {
        return {
          ok: false,
          content: '',
          rawContent: '',
          finishReason: '',
          refusal: { refused: false, kind: null, reason: '', retryable: false },
          httpStatus: 0,
          aborted: false,
          timedOut: false,
          truncated: false,
          hasReasoning: false,
          usedMaxTokens: effectiveMaxTokens,
          error: '当前运行环境缺少 fetch 实现',
          elapsedMs: elapsed(),
          usedWrapper,
          usedPrefill,
        };
      }
      const url = buildChatCompletionsUrl(slot.baseUrl);
      if (!url) {
        return {
          ok: false,
          content: '',
          rawContent: '',
          finishReason: '',
          refusal: { refused: false, kind: null, reason: '', retryable: false },
          httpStatus: 0,
          aborted: false,
          timedOut: false,
          truncated: false,
          hasReasoning: false,
          usedMaxTokens: effectiveMaxTokens,
          error: '未配置后台模型接口地址',
          elapsedMs: elapsed(),
          usedWrapper,
          usedPrefill,
        };
      }

      const body = {
        ...slot.extraBody,
        model: slot.model,
        messages,
        max_tokens: effectiveMaxTokens,
        stream: false,
      };
      if (!shouldOmitTemperature(slot.model) && slot.temperature !== null) {
        body.temperature = slot.temperature;
      }
      if (slot.geminiSafetyBlockNone && GEMINI_HINT_RE.test(`${slot.baseUrl} ${slot.model}`)) {
        body.safetySettings = GEMINI_SAFETY_BLOCK_NONE;
      }

      const headers = {
        'Content-Type': 'application/json',
        ...slot.extraHeaders,
      };
      if (slot.apiKey) {
        headers.Authorization = `Bearer ${slot.apiKey}`;
      }

      const resp = await fetchFn(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: linked.signal,
      });

      const httpStatus = Number(resp && resp.status) || 0;
      let data = null;
      let rawText = '';
      if (resp && typeof resp.text === 'function') {
        rawText = await resp.text();
        try { data = JSON.parse(rawText); } catch (e) { data = null; }
      } else if (resp && typeof resp.json === 'function') {
        data = await resp.json();
      }

      if (!resp || !resp.ok) {
        const refusal = detectRefusal({
          httpStatus,
          errorBody: data || rawText,
          content: '',
        });
        const errMsg = refusal.refused
          ? refusal.reason
          : `HTTP ${httpStatus || 'ERR'}: ${String((data && data.error && data.error.message) || rawText || '请求失败').slice(0, 180)}`;
        if (!refusal.refused && !opts._downshifted && isMaxTokensHttp400Error(httpStatus, errMsg)) {
          const nextCap = parseMaxTokensCapFromError(errMsg, effectiveMaxTokens);
          if (nextCap >= 256 && nextCap < effectiveMaxTokens) {
            const prevEntry = adaptiveCache.get(cacheKey) || { floorTokens: 0, capTokens: 0 };
            const nextFloor = prevEntry.floorTokens > 0 ? Math.min(prevEntry.floorTokens, nextCap) : 0;
            adaptiveCache.set(cacheKey, { floorTokens: nextFloor, capTokens: nextCap });
            if (nextCap > (Number(opts.minUsefulMaxTokens) || 0)) {
              linked.cleanup();
              return await sendSlotRequest(cfg, slotName, baseMessages, {
                ...opts,
                maxTokens: nextCap,
                _downshifted: true,
              });
            }
          }
        }
        return {
          ok: false,
          content: '',
          rawContent: '',
          finishReason: '',
          refusal,
          httpStatus,
          aborted: false,
          timedOut: false,
          truncated: false,
          hasReasoning: false,
          usedMaxTokens: effectiveMaxTokens,
          error: errMsg,
          elapsedMs: elapsed(),
          usedWrapper,
          usedPrefill,
        };
      }

      const fields = extractOpenAiFields(data || { content: rawText });
      return finalizeSuccessFields(fields, httpStatus);
    } catch (err) {
      const timedOut = linked.wasTimedOut() || (err && err.message === 'SUBAPI_TIMEOUT');
      const aborted = timedOut || linked.signal.aborted || (err && (err.name === 'AbortError' || err.message === 'SUBAPI_ABORTED'));
      return {
        ok: false,
        content: '',
        rawContent: '',
        finishReason: '',
        refusal: { refused: false, kind: null, reason: '', retryable: false },
        httpStatus: 0,
        aborted: !!aborted,
        timedOut: !!timedOut,
        truncated: false,
        hasReasoning: false,
        usedMaxTokens: effectiveMaxTokens,
        error: timedOut
          ? formatTimeoutError(timeoutMs)
          : (aborted ? '请求已取消' : String((err && err.message) || err || '网络异常')),
        elapsedMs: elapsed(),
        usedWrapper,
        usedPrefill,
      };
    } finally {
      linked.cleanup();
    }
  }

  async function testSlotConnection(config, slotName = 'primary') {
    const { slot, effectiveModel } = getSlotMeta(config, slotName);
    const displayModel = effectiveModel || slot.stProfileId || '';
    const testMessages = [
      { role: 'system', content: '你是连通性测试助手，只输出 JSON。' },
      { role: 'user', content: 'Reply with {"ok":true}' },
    ];
    const testTimeout = Math.min(Math.max(slot.timeoutMs || 20000, 20000), 30000);
    let res = await sendSlotRequest(
      config,
      slotName,
      testMessages,
      { isRetry: false, applyPrefill: false, timeoutMs: testTimeout }
    );
    if (res.truncated && !res.ok && !res.aborted) {
      const prevMax = res.usedMaxTokens || 1024;
      const bumped = Math.min(ADAPTIVE_MAX_TOKENS_CEILING, Math.max(prevMax * 2, 2048));
      if (bumped > prevMax) {
        res = await sendSlotRequest(
          config,
          slotName,
          testMessages,
          { isRetry: false, applyPrefill: false, maxTokens: bumped, minUsefulMaxTokens: prevMax, timeoutMs: testTimeout }
        );
      }
    }
    return {
      ok: res.ok,
      elapsedMs: res.elapsedMs,
      model: displayModel,
      error: res.error,
      refusal: res.refusal,
      truncated: !!res.truncated,
    };
  }

  return {
    sendSlotRequest,
    testSlotConnection,
    resolveEffectiveMaxTokens,
    noteAdaptiveFloor,
    resetAdaptiveCache,
  };
}
