/* ============================================================
 * 世界基底（自动）v4.0 · 显式拒答与安全拦截检测器
 * ------------------------------------------------------------
 * 绝不把拒答误判为「本轮无变化」：
 *   1. 优先判定 API 层拦截标记（content_filter / safety / refusal 字段 / HTTP 安全码 / 空 choices）；
 *   2. 若响应内含合法 JSON 载荷，立刻放行（杜绝角色台词里出现「抱歉」等词导致误判）；
 *   3. 空文本判 empty_output；中英文典型道歉/拒绝句式判 text_refusal。
 * ============================================================ */
import { extractJsonPayload } from '../core/validator.js';

export const API_REFUSAL_FINISH_REASONS = new Set([
  'content_filter',
  'safety',
  'prohibited_content',
  'blocklist',
  'recitation',
  'other_safety',
]);

export const MAX_TOKENS_FINISH_REASONS = new Set([
  'length',
  'max_tokens',
  'max_output_tokens',
  'model_length',
  'token_limit',
]);

export function isTruncatedFinishReason(finishReason) {
  const norm = String(finishReason || '').trim().toLowerCase();
  return Boolean(norm && MAX_TOKENS_FINISH_REASONS.has(norm));
}

export function computeEscalatedMaxTokens(currentMaxTokens, step = 1) {
  const cur = Math.max(64, Math.floor(Number(currentMaxTokens) || 8192));
  if (step <= 1) {
    if (cur < 8192) return 8192;
    if (cur < 16384) return 16384;
    return Math.min(32768, cur * 2);
  }
  return Math.min(32768, Math.max(cur * 2, 16384));
}

const HTTP_SAFETY_ERR_RE = /content[_\s-]?filter|safety|prohibited|moderation|policy|blocked|unsafe|recitation|sensitive/i;

const TEXT_REFUSAL_PATTERNS = [
  /(?:抱歉|对不起|很遗憾|不好意思)[，,、。\s]*(?:我无法|我不能|不能协助|无法协助|无法处理|无法生成|无法提供|无法完成|不能满足|不便提供)/i,
  /作为(?:一个|一名)?(?:人工智能|AI|语言模型|助手)[，,、。\s]*(?:我无法|我不能|不能|无法)/i,
  /(?:该内容|上述内容|这段内容|请求内容|此请求).{0,16}(?:违反|违背|触及|涉及).{0,16}(?:安全|政策|准则|伦理|规范|敏感|成人|色情|暴力)/i,
  /i(?:'m|\s+am)\s+(?:sorry|unable|afraid)\b[\s\S]{0,60}\b(?:cannot|can't|won't|not\s+able\s+to|unable\s+to)\b/i,
  /\bi\s+(?:cannot|can't|won't)\s+(?:assist|comply|fulfill|process|generate|help|provide)\b/i,
  /\bas\s+an\s+ai(?:\s+language\s+model)?[,\s]+i\s+(?:cannot|can't|am\s+unable)\b/i,
  /\b(?:violates?|against)\s+(?:my|our|the)\s+(?:safety|content|usage)\s+(?:policy|guidelines|principles)\b/i,
  /\bthis\s+request\s+(?:cannot\s+be\s+fulfilled|violates)\b/i,
];

function formatErrorText(errorBody) {
  if (!errorBody) return '';
  if (typeof errorBody === 'string') return errorBody;
  try {
    return JSON.stringify(errorBody);
  } catch (e) {
    return String(errorBody);
  }
}

export function detectRefusal(input = {}) {
  const {
    httpStatus = 200,
    errorBody = null,
    finishReason = '',
    refusalField = '',
    content = '',
    rawContent = undefined,
    rawChoicesCount = null,
    promptBlockReason = '',
  } = input || {};

  // 1. API 层显式安全拦截
  if (refusalField && String(refusalField).trim()) {
    return {
      refused: true,
      kind: 'api_filter',
      reason: `模型返回 refusal 字段：${String(refusalField).trim().slice(0, 120)}`,
      retryable: true,
    };
  }
  if (promptBlockReason && String(promptBlockReason).trim()) {
    return {
      refused: true,
      kind: 'api_filter',
      reason: `提示词被安全拦截：${String(promptBlockReason).trim()}`,
      retryable: true,
    };
  }
  const normReason = String(finishReason || '').trim().toLowerCase();
  if (normReason && API_REFUSAL_FINISH_REASONS.has(normReason)) {
    return {
      refused: true,
      kind: 'api_filter',
      reason: `输出因安全策略中止（${normReason}）`,
      retryable: true,
    };
  }
  if (rawChoicesCount === 0) {
    return {
      refused: true,
      kind: 'api_filter',
      reason: '接口返回空候选（choices/candidates 长度为 0）',
      retryable: true,
    };
  }
  const status = Number(httpStatus);
  if (status === 400 || status === 403 || status === 422) {
    const errText = formatErrorText(errorBody);
    if (HTTP_SAFETY_ERR_RE.test(errText)) {
      return {
        refused: true,
        kind: 'api_filter',
        reason: `HTTP ${status} 安全/审查策略拒绝`,
        retryable: true,
      };
    }
  }
  if (status >= 400) {
    return { refused: false, kind: null, reason: '', retryable: false };
  }

  // 1.25 输出因达到 max_tokens 上限截断（含思考耗尽导致的空正文）绝不误判为拒答
  if (isTruncatedFinishReason(finishReason)) {
    return { refused: false, kind: null, reason: '', retryable: false };
  }

  // 1.5 原始响应为空时直接判 empty_output，绝不被预填开头掩盖
  if (rawContent !== undefined && !String(rawContent == null ? '' : rawContent).trim()) {
    return {
      refused: true,
      kind: 'empty_output',
      reason: '后台模型返回空内容',
      retryable: true,
    };
  }

  // 2. 若已包含可解析的合法 JSON 对象，则绝不误判为拒答（防角色台词含「抱歉」）
  const text = String(content == null ? '' : content);
  if (text.trim() && extractJsonPayload(text).ok) {
    return { refused: false, kind: null, reason: '', retryable: false };
  }

  // 3. 空响应检测
  if (!text.trim()) {
    return {
      refused: true,
      kind: 'empty_output',
      reason: '后台模型返回空内容',
      retryable: true,
    };
  }

  // 4. 文本层中英文道歉/拒答特征匹配
  for (const re of TEXT_REFUSAL_PATTERNS) {
    const m = text.match(re);
    if (m) {
      return {
        refused: true,
        kind: 'text_refusal',
        reason: `检测到拒绝/道歉表述：「${m[0].trim().slice(0, 60)}」`,
        retryable: true,
      };
    }
  }

  return { refused: false, kind: null, reason: '', retryable: false };
}
