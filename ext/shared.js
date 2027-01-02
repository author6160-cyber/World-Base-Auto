/* ============================================================
 * 世界基底（自动） · 单源共享纯函数模块（零依赖浏览器 ESM）
 * ------------------------------------------------------------
 * 书写约束（供 ext/build-ext.mjs 自动内联注入编辑器 IIFE）：
 *   1. 禁止任何 import 语句（纯零依赖自包含）；
 *   2. 所有导出统一使用顶层 `export const ` / `export function ` 声明
 *      （禁止 export default 或末尾 export { ... }）。
 * ============================================================ */

export const WE_TAG_NAME = '(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)';
export const WE_OPEN_RE = /[<＜]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞]/i;
/* 开/闭标签字面（含 </world_edit>）——hide 的就地清理/泄漏判定要连闭标签字面一起认。 */
export const WE_ANY_RE = /[<＜]\s*[\/／]?\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞]/i;
export const WE_FENCED_BLOCK_RE = /(?:^|\n)[ \t]*```[a-zA-Z0-9_-]*[ \t]*\n(?:[ \t]*\n)*[ \t]*[<＜]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞][\s\S]*?[<＜]\s*[\/／]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞][ \t]*\n(?:[ \t]*\n)*[ \t]*```[ \t]*(?=\n|$)/gi;
export const WE_BLOCK_RE = /(`[^`\n]*`)|[ \t]*[<＜]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞][\s\S]*?[<＜]\s*[\/／]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞][ \t]*/gi;
/* v6.5.0：未闭合尾支持行内（前缀可空）—— 「正文<world_edit>…」也能剥掉，保留前面的正文 */
export const WE_STREAM_TAIL_RE = /(^[ \t]*|\n[ \t]*|<\/[A-Za-z0-9_-]+>[ \t]*)?[<＜]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞][\s\S]*$/i;

/* 3A-1：触发词扫描前先剥离 <world_edit> 区块（只改临时扫描副本，绝不改动 chat[i].mes 原文），
 * 避免 AI 后台静默建/改未出场条目时把名字留在原始 mes 里导致下一轮自触发。 */
export const WE_SCAN_FENCE_RE = /(?:^|\n)[ \t]*```[a-zA-Z0-9_-]*[ \t]*\n[ \t]*[<＜]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞][\s\S]*?[<＜]\s*[\/／]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞][ \t]*\n[ \t]*```[ \t]*(?=\n|$)/gi;
export const WE_SCAN_BLOCK_RE = /(`[^`\n]*`)|[<＜]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞][\s\S]*?[<＜]\s*[\/／]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞]/gi;
export const WE_SCAN_TAIL_RE = /(`[^`\n]*`)|[<＜]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞][\s\S]*$/i;

export function stripWorldEdit(text, opts = {}) {
  const raw = String(text == null ? '' : text);
  if (!raw || !WE_OPEN_RE.test(raw)) return raw;
  let out = raw.replace(WE_FENCED_BLOCK_RE, '');
  out = out.replace(WE_BLOCK_RE, (m, inlineCode) => (inlineCode ? m : ''));
  if (opts && opts.streaming) {
    out = out.replace(WE_STREAM_TAIL_RE, '$1');
  }
  if (out !== raw) {
    out = out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/[ \t\r\n]+$/, '');
  }
  return out;
}

export function stripWorldEditForScan(text) {
  const raw = String(text == null ? '' : text);
  if (!raw || !WE_OPEN_RE.test(raw)) return raw;
  let out = raw.replace(WE_SCAN_FENCE_RE, '\n').replace(WE_SCAN_BLOCK_RE, (m, code) => (code ? m : ''));
  /* v6.5.0：未闭合 <world_edit> 尾兜底（保留行内代码片段不被误剥） */
  out = out.replace(WE_SCAN_TAIL_RE, (m, code) => (code ? m : ''));
  return out;
}

export const INPUT_TAG_OPEN_RE = /^(?:【|\[)\s*(剧情|设定)\s*[:：]/;

export function scanInputTags(text) {
  const raw = String(text == null ? '' : text);
  if (!raw || (raw.indexOf('剧情') < 0 && raw.indexOf('设定') < 0)) return [];
  const tags = [];
  const len = raw.length;
  let i = 0;
  let atLineStart = true;
  while (i < len) {
    const ch = raw[i];
    // Skip fenced code blocks (``` or more at line start)
    if (atLineStart && ch === '`') {
      let tickEnd = i;
      while (tickEnd < len && raw[tickEnd] === '`') tickEnd++;
      const tickCount = tickEnd - i;
      if (tickCount >= 3) {
        let j = tickEnd;
        let closePos = -1;
        let lineStart = false;
        while (j < len) {
          if (raw[j] === '\n' || raw[j] === '\r') {
            lineStart = true;
            j++;
            continue;
          }
          if (lineStart && raw[j] === '`') {
            let k = j;
            while (k < len && raw[k] === '`') k++;
            if (k - j >= tickCount) {
              closePos = k;
              break;
            }
            j = k;
            lineStart = false;
            continue;
          }
          if (lineStart && raw[j] !== ' ' && raw[j] !== '\t') {
            lineStart = false;
          }
          j++;
        }
        i = closePos >= 0 ? closePos : len;
        atLineStart = false;
        continue;
      }
    }
    // Skip inline code spans (`...` within a single line)
    if (ch === '`') {
      let j = i + 1;
      while (j < len && raw[j] !== '`' && raw[j] !== '\n' && raw[j] !== '\r') j++;
      if (j < len && raw[j] === '`') {
        i = j + 1;
        atLineStart = false;
        continue;
      }
    }
    if (ch === '【' || ch === '[') {
      const m = INPUT_TAG_OPEN_RE.exec(raw.slice(i));
      if (m) {
        const openChar = ch;
        const closeChar = ch === '【' ? '】' : ']';
        const kind = m[1] === '设定' ? 'setting' : 'plot';
        const contentStart = i + m[0].length;
        let depth = 1;
        let j = contentStart;
        while (j < len && depth > 0) {
          if (raw[j] === openChar) depth++;
          else if (raw[j] === closeChar) depth--;
          j++;
        }
        if (depth === 0) {
          const contentEnd = j - 1;
          tags.push({
            kind,
            start: i,
            end: j,
            contentStart,
            contentEnd,
            content: raw.slice(contentStart, contentEnd).trim(),
          });
          i = j;
          atLineStart = false;
          continue;
        }
        // Unclosed tag: ignore without swallowing remaining text
      }
    }
    atLineStart = (ch === '\n' || ch === '\r');
    i++;
  }
  return tags;
}

export function extractInputTags(text, kind) {
  const tags = scanInputTags(text);
  const out = [];
  for (const t of tags) {
    if (kind && t.kind !== kind) continue;
    if (t.content) out.push(t.content);
  }
  return out;
}

export function stripInputTags(text, opts = {}) {
  const raw = String(text == null ? '' : text);
  if (!raw) return raw;
  const stripPlot = !opts || opts.plot !== false;
  const stripSetting = !opts || opts.setting !== false;
  if (!stripPlot && !stripSetting) return raw;
  const tags = scanInputTags(raw).filter((t) => (t.kind === 'plot' ? stripPlot : stripSetting));
  if (!tags.length) return raw;
  let out = '';
  let cursor = 0;
  for (const t of tags) {
    let s = t.start;
    let e = t.end;
    while (s > cursor && (raw[s - 1] === ' ' || raw[s - 1] === '\t')) s--;
    while (e < raw.length && (raw[e] === ' ' || raw[e] === '\t')) e++;
    out += raw.slice(cursor, s);
    cursor = e;
  }
  out += raw.slice(cursor);
  if (out !== raw) {
    out = out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  return out;
}

export function stripPlotDirectives(text) {
  return stripInputTags(text, { plot: true, setting: false });
}

export function insertInputTagAtSelection(value, selStart, selEnd, label = '剧情') {
  const str = String(value == null ? '' : value);
  const len = str.length;
  const rawStart = (typeof selStart === 'number' && Number.isFinite(selStart)) ? selStart : len;
  const rawEnd = (typeof selEnd === 'number' && Number.isFinite(selEnd)) ? selEnd : rawStart;
  const s = Math.max(0, Math.min(len, Math.min(rawStart, rawEnd)));
  const e = Math.max(0, Math.min(len, Math.max(rawStart, rawEnd)));
  const selected = str.slice(s, e);
  const tagLabel = (label === '设定' || label === 'setting') ? '设定' : '剧情';
  const prefix = '【' + tagLabel + '：';
  const suffix = '】';
  const inserted = prefix + selected + suffix;
  const nextValue = str.slice(0, s) + inserted + str.slice(e);
  const caret = selected.length > 0 ? (s + inserted.length) : (s + prefix.length);
  return { value: nextValue, start: caret, end: caret };
}

export function insertPlotTagAtSelection(value, selStart, selEnd) {
  return insertInputTagAtSelection(value, selStart, selEnd, '剧情');
}

/* 归一分类配置（存 chatMetadata.sjda_cats = { v:1, cats: { 分类: { off?:true, prompt?:string } } }） */
export function normCatsMapWith(raw, catNames, defaultPrompts) {
  let o = raw;
  if (typeof o === 'string') { try { o = JSON.parse(o); } catch (e) { o = null; } }
  const src = (o && typeof o === 'object')
    ? ((o.cats && typeof o.cats === 'object' && !Array.isArray(o.cats)) ? o.cats : (Array.isArray(o) ? {} : o))
    : {};
  const out = {};
  for (const cat of catNames) {
    const one = src[cat];
    if (!one || typeof one !== 'object') continue;
    const off = one.off === true || one.off === 'true' || one.off === 1;
    let prompt = String(one.prompt == null ? '' : one.prompt).replace(/\r\n?/g, '\n').trim();
    if (prompt && prompt === String(defaultPrompts[cat] || '').trim()) prompt = '';
    if (!off && !prompt) continue;
    const it = {};
    if (off) it.off = true;
    if (prompt) it.prompt = prompt;
    out[cat] = it;
  }
  return out;
}
