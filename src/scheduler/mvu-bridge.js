/* ============================================================
 * 世界基底（自动）v4.0 · 可选 MVU 只读共存桥接器
 * ------------------------------------------------------------
 * 绝对零写侵入：
 *   1. 默认关闭（enabled !== true）时立即返回，不读取 ctx 的任何属性；
 *   2. 开启时仅只读探测最新 AI 楼层 variables[swipe_id].stat_data 或
 *      chatMetadata.variables.stat_data，绝不修改原对象；
 *   3. 过滤 $meta / _私有键 / 函数，输出受控长度的 <external_mvu_readonly>。
 * ============================================================ */

function shouldSkipKey(key) {
  return !key || key === '$meta' || key.startsWith('$') || key.startsWith('_');
}

function flattenStatData(obj, prefix = '', out = [], depth = 0, visited = new Set()) {
  if (depth > 4 || out.length >= 80) return out;
  if (obj === null || obj === undefined) return out;
  const t = typeof obj;
  if (t === 'function' || t === 'symbol') return out;
  if (t !== 'object') {
    if (prefix) out.push(`${prefix}=${String(obj).trim().slice(0, 80)}`);
    return out;
  }
  if (visited.has(obj)) return out;
  visited.add(obj);

  if (Array.isArray(obj)) {
    const primitives = obj.filter((x) => x !== null && typeof x !== 'object' && typeof x !== 'function');
    if (primitives.length === obj.length) {
      if (prefix && primitives.length) {
        out.push(`${prefix}=[${primitives.slice(0, 8).map((x) => String(x)).join('、')}]`);
      }
      return out;
    }
    obj.slice(0, 8).forEach((item, idx) => {
      flattenStatData(item, `${prefix}[${idx}]`, out, depth + 1, visited);
    });
    return out;
  }

  for (const key of Object.keys(obj)) {
    if (shouldSkipKey(key)) continue;
    let val;
    try {
      val = obj[key];
    } catch (e) {
      continue;
    }
    if (typeof val === 'function' || typeof val === 'symbol' || val === undefined) continue;
    const nextPath = prefix ? `${prefix}.${key}` : key;
    flattenStatData(val, nextPath, out, depth + 1, visited);
    if (out.length >= 80) break;
  }
  return out;
}

function locateStatDataReadOnly(ctx) {
  try {
    const chat = ctx && ctx.chat;
    if (Array.isArray(chat)) {
      for (let i = chat.length - 1; i >= 0; i--) {
        const msg = chat[i];
        if (!msg || msg.is_user) continue;
        const vars = msg.variables;
        if (!Array.isArray(vars) || !vars.length) continue;
        const swipeIdx = Number.isInteger(msg.swipe_id) && msg.swipe_id >= 0 ? msg.swipe_id : 0;
        const slot = vars[swipeIdx] || vars[0];
        if (slot && typeof slot === 'object' && slot.stat_data && typeof slot.stat_data === 'object') {
          return { source: `message:${i}:swipe:${swipeIdx}`, statData: slot.stat_data };
        }
      }
    }
  } catch (e) {}

  try {
    const metaVars = ctx && ctx.chatMetadata && ctx.chatMetadata.variables;
    if (metaVars && typeof metaVars === 'object' && metaVars.stat_data && typeof metaVars.stat_data === 'object') {
      return { source: 'chatMetadata', statData: metaVars.stat_data };
    }
  } catch (e) {}

  return { source: null, statData: null };
}

export function readMvuSnapshot(ctx, opts = {}) {
  if (!opts || opts.enabled !== true) {
    return {
      enabled: false,
      detected: false,
      source: null,
      summaryText: '',
      xmlBlock: '',
      keys: [],
    };
  }

  const maxChars = Number.isFinite(Number(opts.maxChars)) ? Math.max(120, Math.floor(Number(opts.maxChars))) : 1200;
  const { source, statData } = locateStatDataReadOnly(ctx);
  if (!statData) {
    return {
      enabled: true,
      detected: false,
      source: null,
      summaryText: '',
      xmlBlock: '',
      keys: [],
    };
  }

  const keys = Object.keys(statData).filter((k) => !shouldSkipKey(k)).slice(0, 40);
  const lines = flattenStatData(statData);
  let summaryText = lines.join('\n');
  if (summaryText.length > maxChars) {
    summaryText = summaryText.slice(0, maxChars - 1) + '…';
  }
  const xmlBlock = summaryText
    ? `<external_mvu_readonly>\n${summaryText}\n</external_mvu_readonly>`
    : '';

  return {
    enabled: true,
    detected: true,
    source,
    summaryText,
    xmlBlock,
    keys,
  };
}
