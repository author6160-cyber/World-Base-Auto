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
import { detectRefusal } from './refusal.js';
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
    enabled: false,
    cadence: 'every_turn', // 'every_turn' | 'every_n_turns' | 'manual'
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
      maxTokens: 1800,
      temperature: 0.2,
      timeoutMs: 45000,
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
      maxTokens: 256,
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
  const maxTokens = Number.isFinite(Number(r.maxTokens)) ? Math.max(64, Math.min(16384, Math.floor(Number(r.maxTokens)))) : def.maxTokens;
  const temperature = r.temperature === null ? null : (Number.isFinite(Number(r.temperature)) ? Math.max(0, Math.min(2, Number(r.temperature))) : def.temperature);
  const timeoutMs = Number.isFinite(Number(r.timeoutMs)) ? Math.max(50, Math.min(180000, Math.floor(Number(r.timeoutMs)))) : def.timeoutMs;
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

  const primary = normalizeSlot(raw.primary, def.primary);
  const selectorBase = normalizeSlot(raw.selector, def.selector);
  const selector = {
    sharePrimary: raw.selector && typeof raw.selector.sharePrimary === 'boolean' ? raw.selector.sharePrimary : true,
    ...selectorBase,
  };

  return {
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
    return { rawContent: '', finishReason: '', refusalField: '', rawChoicesCount: null, promptBlockReason: '' };
  }
  const promptBlockReason = (data.promptFeedback && data.promptFeedback.blockReason) || '';
  if (Array.isArray(data.choices)) {
    const first = data.choices[0];
    const msg = first && first.message ? first.message : {};
    const content = typeof msg.content === 'string'
      ? msg.content
      : (typeof (first && first.text) === 'string' ? first.text : '');
    return {
      rawContent: content,
      finishReason: String((first && first.finish_reason) || ''),
      refusalField: String(msg.refusal || ''),
      rawChoicesCount: data.choices.length,
      promptBlockReason: String(promptBlockReason || ''),
    };
  }
  if (Array.isArray(data.candidates)) {
    const first = data.candidates[0];
    const parts = first && first.content && Array.isArray(first.content.parts) ? first.content.parts : [];
    const content = parts.map((p) => (p && typeof p.text === 'string' ? p.text : '')).join('');
    return {
      rawContent: content,
      finishReason: String((first && first.finishReason) || ''),
      refusalField: '',
      rawChoicesCount: data.candidates.length,
      promptBlockReason: String(promptBlockReason || ''),
    };
  }
  return {
    rawContent: typeof data.content === 'string' ? data.content : '',
    finishReason: String(data.finish_reason || ''),
    refusalField: String(data.refusal || ''),
    rawChoicesCount: null,
    promptBlockReason: String(promptBlockReason || ''),
  };
}

export function createSubApiClient(deps = {}) {
  const host = deps.host || null;
  const fetchFn = deps.fetchImpl || (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);

  async function sendSlotRequest(config, slotName, baseMessages, opts = {}) {
    const t0 = nowMs();
    const cfg = normalizeSubApiConfig(config);
    const slot = resolveSlotConfig(cfg, slotName);
    const isRetry = !!opts.isRetry;
    const applyPrefill = opts.applyPrefill !== false;
    const timeoutMs = Number.isFinite(Number(opts.timeoutMs)) ? Number(opts.timeoutMs) : slot.timeoutMs;

    const ctx = host && typeof host.getContext === 'function' ? host.getContext() : null;
    const { messages, usedWrapper, usedPrefill } = applyWrapperToMessages(
      baseMessages,
      cfg.wrapperPreset,
      { isRetry, applyPrefill, stContext: ctx }
    );

    const linked = createLinkedAbort(opts.signal, timeoutMs);
    const elapsed = () => Number(Math.max(0, nowMs() - t0).toFixed(2));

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
            error: '未选择酒馆连接配置',
            elapsedMs: elapsed(),
            usedWrapper,
            usedPrefill,
          };
        }

        const matchedProfile = listStConnectionProfiles(ctx).find((p) => p.id === slot.stProfileId) || null;
        const effectiveModel = slot.model || (matchedProfile && matchedProfile.model) || '';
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
          svc.sendRequest(slot.stProfileId, messages, slot.maxTokens, {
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
          ? { rawContent: rawResp, finishReason: '', refusalField: '', rawChoicesCount: null, promptBlockReason: '' }
          : extractOpenAiFields(rawResp);
        const content = (usedPrefill && String(fields.rawContent || '').trim())
          ? stitchPrefillContent(fields.rawContent, usedPrefill)
          : fields.rawContent;
        const refusal = detectRefusal({ ...fields, content, rawContent: fields.rawContent, httpStatus: 200 });
        return {
          ok: !refusal.refused,
          content,
          rawContent: fields.rawContent,
          finishReason: fields.finishReason,
          refusal,
          httpStatus: 200,
          aborted: false,
          timedOut: false,
          error: refusal.refused ? refusal.reason : null,
          elapsedMs: elapsed(),
          usedWrapper,
          usedPrefill,
        };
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
        max_tokens: slot.maxTokens,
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
        return {
          ok: false,
          content: '',
          rawContent: '',
          finishReason: '',
          refusal,
          httpStatus,
          aborted: false,
          timedOut: false,
          error: refusal.refused
            ? refusal.reason
            : `HTTP ${httpStatus || 'ERR'}: ${String((data && data.error && data.error.message) || rawText || '请求失败').slice(0, 180)}`,
          elapsedMs: elapsed(),
          usedWrapper,
          usedPrefill,
        };
      }

      const fields = extractOpenAiFields(data || { content: rawText });
      const content = (usedPrefill && String(fields.rawContent || '').trim())
        ? stitchPrefillContent(fields.rawContent, usedPrefill)
        : fields.rawContent;
      const refusal = detectRefusal({ ...fields, httpStatus, content, rawContent: fields.rawContent });
      return {
        ok: !refusal.refused,
        content,
        rawContent: fields.rawContent,
        finishReason: fields.finishReason,
        refusal,
        httpStatus,
        aborted: false,
        timedOut: false,
        error: refusal.refused ? refusal.reason : null,
        elapsedMs: elapsed(),
        usedWrapper,
        usedPrefill,
      };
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
        error: timedOut
          ? `请求超时（>${timeoutMs}ms）`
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
    const slot = resolveSlotConfig(config, slotName);
    const ctx = host && typeof host.getContext === 'function' ? host.getContext() : null;
    const matchedProfile = slot.backend === 'st_profile'
      ? listStConnectionProfiles(ctx).find((p) => p.id === slot.stProfileId) || null
      : null;
    const effectiveModel = slot.model || (matchedProfile && matchedProfile.model) || slot.stProfileId || '';
    const res = await sendSlotRequest(
      config,
      slotName,
      [
        { role: 'system', content: '你是连通性测试助手，只输出 JSON。' },
        { role: 'user', content: 'Reply with {"ok":true}' },
      ],
      { isRetry: false, applyPrefill: false, timeoutMs: Math.min(slot.timeoutMs || 10000, 15000) }
    );
    return {
      ok: res.ok,
      elapsedMs: res.elapsedMs,
      model: effectiveModel,
      error: res.error,
      refusal: res.refusal,
    };
  }

  return { sendSlotRequest, testSlotConnection };
}
