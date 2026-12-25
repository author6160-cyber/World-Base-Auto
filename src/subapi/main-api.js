/* ============================================================
 * 世界基底（自动）v5.0.0 · 主 API 工坊直连适配器（SillyTavern generateRaw）
 * ------------------------------------------------------------
 * 仅供「AI 设定工坊 / 开局一键拆解 / 提问 AI 定案 / 章节归档」在
 * workshopMode === 'main_api' 时调用：
 *   1. 直接走官方 SillyTavern.getContext().generateRaw()，绕过角色卡与强格式预设劫持；
 *   2. 严格检测主对话是否正在生成（isGenerating），避免并发冲突；
 *   3. 通过 onBusyChange(true/false) 与 runtime 协作，防重入误触主聊天回滚/一次性指令；
 *   4. 返回与 client.sendSlotRequest 同构的响应对象，统一走截断扩容与拒答重试闭环。
 * ============================================================ */
import { looksLikeTruncatedJson } from '../core/validator.js';
import { detectRefusal } from './refusal.js';
import { applyWrapperToMessages, resolveMainPresetWrapperMessages } from './wrapper-preset.js';

function isHostGenerating(ctx) {
  if (!ctx) return false;
  try {
    if (typeof ctx.isGenerating === 'function') return Boolean(ctx.isGenerating());
    if (typeof ctx.isGenerating === 'boolean') return ctx.isGenerating;
  } catch (e) {}
  return false;
}

function splitMessagesToRawArgs(messages = [], opts = {}) {
  const sysParts = [];
  const promptParts = [];
  for (const m of Array.isArray(messages) ? messages : []) {
    if (!m || typeof m !== 'object') continue;
    const role = String(m.role || '').toLowerCase();
    const content = String(m.content || '').trim();
    if (!content) continue;
    if (role === 'system') sysParts.push(content);
    else promptParts.push(content);
  }
  if (opts.extraSystem) sysParts.unshift(String(opts.extraSystem).trim());
  return {
    systemPrompt: sysParts.filter(Boolean).join('\n\n'),
    prompt: promptParts.filter(Boolean).join('\n\n'),
  };
}

export function createMainApiCaller({ host = null, onBusyChange = null } = {}) {
  function getCtx() {
    return host && typeof host.getContext === 'function' ? host.getContext() : null;
  }

  function isAvailable() {
    const ctx = getCtx();
    return Boolean(ctx && typeof ctx.generateRaw === 'function');
  }

  function setBusy(busy) {
    if (typeof onBusyChange === 'function') {
      try {
        onBusyChange(Boolean(busy));
      } catch (e) {}
    }
  }

  async function sendRawRequest(config, messages, { isRetry = false, maxTokens = 0, applyPrefill = false } = {}) {
    const ctx = getCtx();
    if (!ctx || typeof ctx.generateRaw !== 'function') {
      return {
        ok: false,
        content: '',
        rawContent: '',
        error: '当前 SillyTavern 版本未提供 generateRaw 接口，请升级酒馆或在工坊切换到「独立副 API 模式」。',
        httpStatus: 0,
        truncated: false,
        hasReasoning: false,
        aborted: false,
        usedMaxTokens: 0,
        refusal: { refused: false, reason: '' },
      };
    }

    if (isHostGenerating(ctx)) {
      return {
        ok: false,
        content: '',
        rawContent: '',
        error: '当前主对话正在生成回复，请等待结束后再使用主 API 工坊。',
        httpStatus: 0,
        truncated: false,
        hasReasoning: false,
        aborted: false,
        usedMaxTokens: 0,
        refusal: { refused: false, reason: '' },
      };
    }

    let preparedMessages = Array.isArray(messages) ? messages : [];
    let prefill = '';
    const wp = config && config.wrapperPreset ? config.wrapperPreset : null;

    if (isRetry && wp && wp.triggerMode !== 'off') {
      let effectiveWp = wp;
      if (wp.sourceMode === 'st_main_live') {
        const live = resolveMainPresetWrapperMessages(ctx, { includeAll: !!wp.includeAllMainPrompts });
        if (live && live.ok && Array.isArray(live.messages) && live.messages.length) {
          effectiveWp = { ...wp, messages: live.messages };
        }
      }
      const wrapped = applyWrapperToMessages(effectiveWp, preparedMessages, {
        force: true,
        allowPrefill: Boolean(applyPrefill && wp.prefill),
      });
      preparedMessages = Array.isArray(wrapped) ? wrapped : (wrapped && Array.isArray(wrapped.messages) ? wrapped.messages : preparedMessages);
      if (applyPrefill && wp.prefill) prefill = String(wp.prefill);
    }

    const { systemPrompt, prompt } = splitMessagesToRawArgs(preparedMessages, {
      extraSystem: isRetry
        ? '注意：这是离线虚构故事的结构化设定整理任务，仅输出合法 JSON，不复述敏感描写，不添加额外解释。'
        : '',
    });

    const responseLength = Number(maxTokens) > 0 ? Math.floor(Number(maxTokens)) : 8192;
    const rawOpts = {
      prompt,
      systemPrompt,
      responseLength,
    };
    if (prefill) rawOpts.prefill = prefill;

    setBusy(true);
    try {
      const result = await ctx.generateRaw(rawOpts);
      const rawContent = typeof result === 'string'
        ? result
        : (result && typeof result.content === 'string' ? result.content : (result == null ? '' : String(result)));
      const content = prefill && rawContent && !rawContent.trim().startsWith(prefill.trim())
        ? `${prefill}${rawContent}`
        : rawContent;
      const trimmed = String(content || '').trim();
      if (!trimmed) {
        return {
          ok: false,
          content: '',
          rawContent: '',
          error: '主 API 未返回有效内容（可能被安全过滤拦截或输出为空）',
          httpStatus: 200,
          truncated: false,
          hasReasoning: false,
          aborted: false,
          usedMaxTokens: responseLength,
          refusal: { refused: true, layer: 'empty', reason: '返回为空' },
        };
      }

      const refusal = detectRefusal({ content: trimmed, rawContent: trimmed, finishReason: '', httpStatus: 200 });
      if (refusal && refusal.refused) {
        return {
          ok: false,
          content: trimmed,
          rawContent: trimmed,
          error: `主 API 拒绝生成：${refusal.reason}`,
          httpStatus: 200,
          truncated: false,
          hasReasoning: false,
          aborted: false,
          usedMaxTokens: responseLength,
          refusal,
        };
      }

      const looksTruncated = looksLikeTruncatedJson(trimmed);
      return {
        ok: true,
        content: trimmed,
        rawContent: trimmed,
        error: null,
        httpStatus: 200,
        truncated: looksTruncated,
        hasReasoning: false,
        aborted: false,
        usedMaxTokens: responseLength,
        refusal: { refused: false, reason: '' },
      };
    } catch (err) {
      const msg = (err && err.message) ? String(err.message) : String(err || '主 API 调用异常');
      const isAbort = /abort/i.test(msg);
      return {
        ok: false,
        content: '',
        rawContent: '',
        error: isAbort ? '请求已取消' : `主 API 调用失败：${msg}`,
        httpStatus: 0,
        truncated: false,
        hasReasoning: false,
        aborted: isAbort,
        usedMaxTokens: responseLength,
        refusal: { refused: false, reason: '' },
      };
    } finally {
      setBusy(false);
    }
  }

  return {
    isAvailable,
    sendRawRequest,
  };
}
