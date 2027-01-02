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
  const raw = stripMvuBlocks(String(text == null ? '' : text));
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

/* v6.22.0：MVU（MagVarUpdate）变量更新块剥离 —— 防止变量脚本污染副 API 语境与触发词扫描 */
export const MVU_BLOCK_RE = /<UpdateVariable\b[^>]*>[\s\S]*?<\/UpdateVariable>/gi;
export const MVU_TAIL_RE = /<UpdateVariable\b[^>]*>[\s\S]*$/i;

export function stripMvuBlocks(text) {
  const raw = String(text == null ? '' : text);
  if (!raw || !/<UpdateVariable\b/i.test(raw)) return raw;
  let out = raw.replace(MVU_BLOCK_RE, '');
  if (/<UpdateVariable\b/i.test(out)) out = out.replace(MVU_TAIL_RE, '');
  return out;
}

/* v6.22.0：结构化中文/阿拉伯数字与历法时间解析、生日与年龄联动纯函数 */
const CN_DIGIT_MAP = {
  '零': 0, '〇': 0, '洞': 0, '0': 0,
  '一': 1, '壹': 1, '元': 1, '1': 1,
  '二': 2, '贰': 2, '两': 2, '2': 2,
  '三': 3, '叁': 3, '3': 3,
  '四': 4, '肆': 4, '4': 4,
  '五': 5, '伍': 5, '5': 5,
  '六': 6, '陆': 6, '6': 6,
  '七': 7, '柒': 7, '7': 7,
  '八': 8, '捌': 8, '8': 8,
  '九': 9, '玖': 9, '9': 9,
};
const CN_UNIT_MAP = { '十': 10, '拾': 10, '百': 100, '佰': 100, '千': 1000, '仟': 1000 };

export function parseCnInt(str) {
  const s = String(str == null ? '' : str).trim();
  if (!s) return NaN;
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  if (s === '元') return 1;
  // 纯逐位数字（如 二〇二六 / 一九九八）
  let allDigits = true;
  for (let i = 0; i < s.length; i++) {
    if (CN_DIGIT_MAP[s[i]] === undefined) { allDigits = false; break; }
  }
  if (allDigits) {
    let n = 0;
    for (let i = 0; i < s.length; i++) n = n * 10 + CN_DIGIT_MAP[s[i]];
    return n;
  }
  // 含十/百/千的中文整数
  let total = 0;
  let num = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (CN_DIGIT_MAP[ch] !== undefined) {
      num = CN_DIGIT_MAP[ch];
    } else if (CN_UNIT_MAP[ch] !== undefined) {
      const unit = CN_UNIT_MAP[ch];
      if (num === 0) num = 1;
      total += num * unit;
      num = 0;
    } else {
      return NaN;
    }
  }
  return total + num;
}

const SEASON_DAY_MAP = {
  '春': { month: 3, day: 15 }, '初春': { month: 2, day: 15 }, '仲春': { month: 3, day: 15 }, '暮春': { month: 4, day: 15 }, '早春': { month: 2, day: 15 },
  '夏': { month: 6, day: 15 }, '初夏': { month: 5, day: 15 }, '仲夏': { month: 6, day: 15 }, '盛夏': { month: 7, day: 15 }, '暮夏': { month: 7, day: 25 },
  '秋': { month: 9, day: 15 }, '初秋': { month: 8, day: 15 }, '仲秋': { month: 9, day: 15 }, '深秋': { month: 10, day: 15 }, '晚秋': { month: 10, day: 20 },
  '冬': { month: 12, day: 15 }, '初冬': { month: 11, day: 15 }, '仲冬': { month: 12, day: 15 }, '深冬': { month: 1, day: 15 }, '隆冬': { month: 1, day: 15 }, '寒冬': { month: 1, day: 15 },
};

const DATE_NUM_RE = '(元(?![\\d零〇一二三四五六七八九十百千壹贰叁肆伍陆柒捌玖拾佰仟两])|[\\d零〇一二三四五六七八九十百千壹贰叁肆伍陆柒捌玖拾佰仟两]+)';
const SCENE_ISO_RE = /(?:([\u4e00-\u9fa5A-Za-z]{1,6}(?:历|纪元|年号)?)\s*)?(\d{3,5})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{1,2})(?!\d)/;
const SCENE_YM_RE = new RegExp('([\\u4e00-\\u9fa5]{1,6}?|公元|新历|星历|旧历|帝国历|联邦历)?\\s*' + DATE_NUM_RE + '\\s*年(?:\\s*' + DATE_NUM_RE + '\\s*月(?:\\s*' + DATE_NUM_RE + '\\s*[日号])?)?');
const SCENE_DI_YEAR_RE = new RegExp('第\\s*' + DATE_NUM_RE + '\\s*年(?:\\s*' + DATE_NUM_RE + '\\s*月(?:\\s*' + DATE_NUM_RE + '\\s*[日号])?)?');

const ERA_PROSE_PREFIX_RE = /(?:时间|到了|来到|已到|已是|已经|转眼|如今|现在|此时|目前|今年|明年|去年|前年|后年|次年|当年|那年|这一年|那一年|直到|直至|进入|迈入|约莫|大概|大约|正值|适逢|值此|正是|时值|于|在|是|到|至|约|已)+$/g;
const ERA_SUFFIX_RE = /(?:历|纪|纪元|元)$/;

function normEraLabel(raw, year) {
  let e = String(raw || '').trim().replace(/^第$/, '');
  if (!e || e === '公元' || e === '公历' || e === '西历' || e === '现代') return 'AD';
  // 去掉常见叙事前置语（如「时间到了」「今年」「转眼」）
  e = e.replace(ERA_PROSE_PREFIX_RE, '').trim();
  if (!e || e === '公元' || e === '公历' || e === '西历' || e === '现代') return 'AD';
  // 4 位公历年（1000..2999）除非前缀明确带纪年尾字（历/纪/纪元/元），一律归为 AD
  if (year >= 1000 && year <= 2999 && !ERA_SUFFIX_RE.test(e)) return 'AD';
  return e;
}

export function parseSceneDate(timeStr) {
  const s = String(timeStr == null ? '' : timeStr).trim();
  if (!s) return null;

  // 1) ISO / 斜杠 / 点号格式：1998-05-12 / 1998/5/12 / 1998.5.12
  const iso = SCENE_ISO_RE.exec(s);
  if (iso) {
    const year = parseInt(iso[2], 10);
    const month = parseInt(iso[3], 10);
    const day = parseInt(iso[4], 10);
    if (year >= 1 && year <= 99999 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { era: normEraLabel(iso[1], year), year, month, day };
    }
  }

  // 2) 第X年Y月Z日
  const di = SCENE_DI_YEAR_RE.exec(s);
  if (di) {
    const year = parseCnInt(di[1]);
    if (Number.isFinite(year) && year >= 1 && year <= 99999) {
      let month = di[2] ? parseCnInt(di[2]) : null;
      let day = di[3] ? parseCnInt(di[3]) : null;
      if (month !== null && (!Number.isFinite(month) || month < 1 || month > 12)) month = null;
      if (day !== null && (!Number.isFinite(day) || day < 1 || day > 31)) day = null;
      return { era: '第', year, month, day };
    }
  }

  // 3) [纪年]X年[Y月[Z日]]，如 1998年5月12日 / 公元2025年 / 庆历三年五月十二日 / 天元12年3月 / 1998年春
  const ym = SCENE_YM_RE.exec(s);
  if (ym) {
    // 排除纯相对词如 "去年"、"今年"、"明年"、"前年"、"那年"、"当年"、"几年"、"多年"
    const rawEra = String(ym[1] || '').trim();
    const rawYear = String(ym[2] || '').trim();
    if (/^(去|今|明|前|后|那|当|这|每|某|少|多|半|全|整|跨|过|近|数|几)$/.test(rawYear)) {
      return null;
    }
    const year = parseCnInt(rawYear);
    if (!Number.isFinite(year) || year < 1 || year > 99999) return null;
    let month = ym[3] ? parseCnInt(ym[3]) : null;
    let day = ym[4] ? parseCnInt(ym[4]) : null;
    if (month !== null && (!Number.isFinite(month) || month < 1 || month > 12)) month = null;
    if (day !== null && (!Number.isFinite(day) || day < 1 || day > 31)) day = null;
    // 无月日时尝试识别紧跟的季节词（如 1998年春）
    if (month === null) {
      const tail = s.slice(ym.index + ym[0].length).trim();
      const sm = /^(初春|仲春|暮春|早春|初夏|仲夏|盛夏|暮夏|初秋|仲秋|深秋|晚秋|初冬|仲冬|深冬|隆冬|寒冬|春|夏|秋|冬)/.exec(tail);
      if (sm && SEASON_DAY_MAP[sm[1]]) {
        month = SEASON_DAY_MAP[sm[1]].month;
        day = SEASON_DAY_MAP[sm[1]].day;
      }
    }
    return { era: normEraLabel(rawEra, year), year, month, day };
  }

  return null;
}

const BDAY_FULL_RE = new RegExp('(?:\\d{3,4}\\s*[-/.年]\\s*)?' + DATE_NUM_RE + '\\s*[月\\-/.]\\s*' + DATE_NUM_RE + '\\s*[日号]?');

export function parseBirthday(bdayStr) {
  const s = String(bdayStr == null ? '' : bdayStr).trim();
  if (!s) return null;
  const m = BDAY_FULL_RE.exec(s);
  if (!m) return null;
  const month = parseCnInt(m[1]);
  const day = parseCnInt(m[2]);
  if (!Number.isFinite(month) || !Number.isFinite(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { month, day };
}

function cmpDateTuple(aY, aM, aD, bY, bM, bD) {
  if (aY !== bY) return aY - bY;
  if (aM !== bM) return aM - bM;
  return aD - bD;
}

export function calcAgeDelta(oldDate, newDate, birthday) {
  if (!oldDate || !newDate) return 0;
  if (oldDate.era !== newDate.era) return 0;
  const yearDiff = newDate.year - oldDate.year;
  if (yearDiff < 0 || yearDiff > 100) return 0;

  const hasFull =
    birthday && birthday.month >= 1 && birthday.day >= 1 &&
    oldDate.month != null && oldDate.day != null &&
    newDate.month != null && newDate.day != null;

  if (hasFull) {
    if (cmpDateTuple(newDate.year, newDate.month, newDate.day, oldDate.year, oldDate.month, oldDate.day) <= 0) {
      return 0;
    }
    let delta = 0;
    for (let y = oldDate.year; y <= newDate.year; y++) {
      const afterOld = cmpDateTuple(y, birthday.month, birthday.day, oldDate.year, oldDate.month, oldDate.day) > 0;
      const notAfterNew = cmpDateTuple(y, birthday.month, birthday.day, newDate.year, newDate.month, newDate.day) <= 0;
      if (afterOld && notAfterNew) delta++;
    }
    return delta;
  }

  // 无生日或日期缺月/日时，回退到跨年差值（同一年不误加，避免仅推进月份反复加岁）
  if (yearDiff === 0) return 0;
  return yearDiff;
}

const EXACT_AGE_RE = /^(\d{1,4})(\s*(?:周岁|虚岁|岁|年))?$/;

export function advanceAgeText(rawAge, delta) {
  if (!delta || delta <= 0) return null;
  const s = String(rawAge == null ? '' : rawAge).trim();
  if (!s) return null;
  const m = EXACT_AGE_RE.exec(s);
  if (!m) return null;
  const baseAge = parseInt(m[1], 10);
  if (!Number.isFinite(baseAge) || baseAge < 0 || baseAge > 9999) return null;
  return String(baseAge + delta) + (m[2] || '');
}

/* v6.22.0：交易漏扣审计 —— 新增物品但未伴随金钱/负债变化且正文命中消费/标价关键词时提醒 */
const TRADE_ITEM_ADD_RE = /^\s*\$\s*物品\s*[｜|]\s*[+＋]\s*(.+)$/;
const TRADE_MONEY_LINE_RE = /^\s*\$\s*(?:金钱|负债)\s*[｜|]/;
const TRADE_KEYWORD_RE = /(买下|购买|购得|买了|买单|结账|付款|付了|付钱|支付|花了|花费|售价|单价|标价|找零|掏钱|刷卡|转账|点餐|点单|点了.{0,8}(?:份|杯|碗|盘|个|套)|住店|开房|打车|乘车|车费|门票|缴费|雇佣|租下|赊账|欠款|(?:\d+(?:\.\d+)?|[一二三四五六七八九十百千万两]+)\s*(?:元|块钱|块大洋|角|毛|分|金币|银币|铜币|铜板|银子|文钱|金加隆|西可|纳特|美元|日元|欧元|信用点))/;

export function detectUnpaidTrade(cleanAiText, appliedLines, defAcctName) {
  const lines = Array.isArray(appliedLines) ? appliedLines : [];
  const items = [];
  let hasMoneyOp = false;
  for (let i = 0; i < lines.length; i++) {
    const ln = String(lines[i] || '').trim();
    if (!ln) continue;
    if (TRADE_MONEY_LINE_RE.test(ln)) {
      hasMoneyOp = true;
      continue;
    }
    const im = TRADE_ITEM_ADD_RE.exec(ln);
    if (im) items.push(im[1].split(/[｜|]/)[0].trim());
  }
  if (!items.length || hasMoneyOp) return null;
  const body = String(cleanAiText == null ? '' : cleanAiText);
  if (!body || !TRADE_KEYWORD_RE.test(body)) return null;
  const acct = String(defAcctName || '').trim() || '现金';
  return {
    suspect: true,
    items,
    suggestRaw: '$ 金钱｜' + acct + '｜-金额',
    why: '本轮新增物品（' + items.slice(0, 3).join('、') + '）且正文含消费/标价描述，但未见 `$ 金钱` 或 `$ 负债` 变动',
  };
}

