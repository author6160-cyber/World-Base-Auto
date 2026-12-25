/* ============================================================
 * 世界基底（自动）v4.0 · Mode B 发前极速精筛调用器与熔断降级
 * ------------------------------------------------------------
 * 绝不抛出异常、绝不阻塞游玩：
 *   - 关闭时零网络调用，返回 mode: 'local'；
 *   - 超时 / 取消 / 拒答 / 格式错 -> 无缝退回 mode: 'selector_fallback'。
 * ============================================================ */
import { extractJsonPayload, validateSelectorResponse } from '../core/validator.js';
import { buildL0CandidateDirectory } from '../scheduler/injector.js';
import { stripNonStoryBlocks } from '../scheduler/scorer.js';
import { normalizeSubApiConfig } from './client.js';
import { buildSelectorMessages } from './prompts.js';

function nowMs() {
  try {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      return performance.now();
    }
  } catch (e) {}
  return Date.now();
}

function getLatestTurnSnippets(chatMessages) {
  const arr = Array.isArray(chatMessages) ? chatMessages : [];
  let userMessage = '';
  let lastAiTail = '';
  for (let i = arr.length - 1; i >= 0; i--) {
    const m = arr[i];
    if (!m || typeof m.mes !== 'string') continue;
    if (!userMessage && m.is_user) userMessage = stripNonStoryBlocks(m.mes);
    else if (!lastAiTail && !m.is_user) lastAiTail = stripNonStoryBlocks(m.mes).slice(-350);
    if (userMessage && lastAiTail) break;
  }
  return { userMessage, lastAiTail };
}

export async function runPreTurnSelector({
  client,
  config,
  state,
  chatMessages = [],
  scoresMap = null,
  signal = null,
} = {}) {
  const cfg = normalizeSubApiConfig(config);
  if (!cfg.enablePreTurnSelector || !client || typeof client.sendSlotRequest !== 'function') {
    return {
      mode: 'local',
      selectorResult: null,
      fallback: false,
      fallbackReason: '',
      elapsedMs: 0,
    };
  }

  const t0 = nowMs();
  const elapsed = () => Number(Math.max(0, nowMs() - t0).toFixed(2));

  try {
    const dir = buildL0CandidateDirectory(state, scoresMap, 1200);
    if (!dir.items.length) {
      return {
        mode: 'local',
        selectorResult: null,
        fallback: false,
        fallbackReason: '',
        elapsedMs: elapsed(),
      };
    }

    const { userMessage, lastAiTail } = getLatestTurnSnippets(chatMessages);
    const messages = buildSelectorMessages(dir.text, { userMessage, lastAiTail });
    const timeoutMs = cfg.selectorTimeoutMs || 3000;

    const resp = await client.sendSlotRequest(cfg, 'selector', messages, {
      timeoutMs,
      signal,
      isRetry: false,
      applyPrefill: false,
    });

    if (!resp || !resp.ok) {
      const reason = (resp && resp.truncated)
        ? '精筛输出超出长度上限，已自动回退本地挑选'
        : ((resp && (resp.error || (resp.refusal && resp.refusal.reason))) || '精筛请求失败');
      return {
        mode: 'selector_fallback',
        selectorResult: null,
        fallback: true,
        fallbackReason: reason,
        elapsedMs: elapsed(),
      };
    }

    const extracted = extractJsonPayload(resp.content);
    if (!extracted.ok) {
      return {
        mode: 'selector_fallback',
        selectorResult: null,
        fallback: true,
        fallbackReason: `精筛 JSON 解析失败：${extracted.error}`,
        elapsedMs: elapsed(),
      };
    }

    const validated = validateSelectorResponse(extracted.data);
    if (!validated.ok) {
      return {
        mode: 'selector_fallback',
        selectorResult: null,
        fallback: true,
        fallbackReason: `精筛结构校验失败：${validated.error}`,
        elapsedMs: elapsed(),
      };
    }

    return {
      mode: 'selector',
      selectorResult: {
        l2: validated.l2,
        l1: validated.l1,
        drop: validated.drop,
        reason: validated.reason,
      },
      fallback: false,
      fallbackReason: '',
      elapsedMs: elapsed(),
    };
  } catch (err) {
    return {
      mode: 'selector_fallback',
      selectorResult: null,
      fallback: true,
      fallbackReason: String((err && err.message) || err || '精筛异常'),
      elapsedMs: elapsed(),
    };
  }
}
