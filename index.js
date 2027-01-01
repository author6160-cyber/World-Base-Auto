/* ============================================================
 * 世界基底（自动） · SillyTavern 原生扩展入口
 * ------------------------------------------------------------
 * 纯安装壳原生扩展，不依赖酒馆助手（Tavern Helper）：
 *   1. 3 条常驻规则走原生世界书引擎（彻底退出 setExtensionPrompt）：
 *      · ST 1.14+：通过 WORLDINFO_ENTRIES_LOADED 纯内存注入 data.globalLore
 *        （零世界书文件、不占下拉框；01 进 Before Char，02/03 进 customDepthWI_1_0）
 *      · ST <1.14：自动回退创建/同步并勾选真实全局世界书【世界基底（自动）】
 *   2. 内置 <world_edit> 双层隐藏（方案 A，无需手动挂载全局正则）：
 *      · 提示词层：通过 manifest.generate_interceptor 浅克隆消息去块（绝不修改原始 chat[i].mes）
 *      · 显示层：监听渲染/编辑/滑动/流式事件，用 messageFormatting 重绘干净视图
 *   3. 内置零耦合原版面板模块（注入与存放 100% 沿用原版面板模块）：
 *      · 世界基底（自动）编辑器（魔棒菜单 + 扩展设置抽屉入口）
 *   4. 在 ST「扩展」面板提供三个独立开关与一键打开/导出入口
 * ============================================================ */
import { BUILTIN_RULES, SUB_RULES, RULES_BOOK_NAME, RULES_TOTAL_CHARS, RULES_TOKEN_BUDGET, PROTOCOL_FILE, PROTOCOL_TEMPLATE, CAT_DEFAULT_PROMPTS } from './ext/rules.js';
import { bootEditor, EDITOR_VERSION } from './ext/editor.js';

const EXT_TAG = '[世界基底（自动）·扩展]';
const SETTINGS_KEY = 'world_base_auto';
const SETTINGS_DOM_ID = 'sjda-ext-settings';
const CONFLICT_WORLDBOOKS = ['世界基底-自动-世界书'];

/* 仅用于启动/切换/拦截/停用时清空旧版插件遗留的规则注入槽 */
export const RULE_SLOTS = {
  wbTop: 'sjda_rule_top',
  wbD1: 'sjda_rule_d1',
  /* 已移除的特殊系统旧注入槽（仅用于启动/切换/停用时清掉上一版遗留） */
  spTop: 'tsxt_rule_top',
  spD1: 'tsxt_rule_d1',
  spState: 'tsxt_state',
  spDir: 'tsxt_dir',
};

export const DEFAULT_SETTINGS = Object.freeze({
  enableWorldBase: true,
  builtinWorldInfo: true,
  builtinHide: true,
  plotQuickBtn: true,
  stripOldPlotTags: true,
  floatingBall: true,
});

const WE_OPEN_RE = /[<＜]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞]/i;
/* 开/闭标签字面（含 </world_edit>）——hide 的就地清理/泄漏判定要连闭标签字面一起认。 */
const WE_ANY_RE = /[<＜]\s*[\/／]?\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞]/i;
const WE_FENCED_BLOCK_RE = /(?:^|\n)[ \t]*```[a-zA-Z0-9_-]*[ \t]*\n(?:[ \t]*\n)*[ \t]*[<＜]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞][\s\S]*?[<＜]\s*[\/／]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞][ \t]*\n(?:[ \t]*\n)*[ \t]*```[ \t]*(?=\n|$)/gi;
const WE_BLOCK_RE = /(`[^`\n]*`)|[ \t]*[<＜]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞][\s\S]*?[<＜]\s*[\/／]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞][ \t]*/gi;
/* v6.5.0：未闭合尾支持行内（前缀可空）—— 「正文<world_edit>…」也能剥掉，保留前面的正文 */
const WE_STREAM_TAIL_RE = /(^[ \t]*|\n[ \t]*|<\/[A-Za-z0-9_-]+>[ \t]*)?[<＜]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞][\s\S]*$/i;
const WE_INNER_CAPTURE_RE = /[<＜]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞]([\s\S]*?)[<＜]\s*[\/／]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞]/gi;

const log = (...a) => { try { console.log(EXT_TAG, ...a); } catch (e) {} };
const warn = (...a) => { try { console.warn(EXT_TAG, ...a); } catch (e) {} };

function getCtx() {
  try {
    if (globalThis.SillyTavern && typeof globalThis.SillyTavern.getContext === 'function') {
      return globalThis.SillyTavern.getContext();
    }
  } catch (e) {}
  return null;
}
const ctx = () => getCtx() || {};

function getToastr() {
  try {
    if (typeof window !== 'undefined' && window.toastr) return window.toastr;
    if (globalThis.toastr) return globalThis.toastr;
  } catch (e) {}
  return null;
}

/* ---------- 1. 纯函数：<world_edit> 隐藏与规则世界书构建/比对 ---------- */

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

const INPUT_TAG_OPEN_RE = /^(?:【|\[)\s*(剧情|设定)\s*[:：]/;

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

function normalizeProbeText(s) {
  return String(s == null ? '' : s)
    .replace(/^[\s`>*#\-+~=!?.·•]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractWorldEditLeakProbes(sourceMes, streaming = false) {
  const raw = String(sourceMes == null ? '' : sourceMes);
  if (!raw || !WE_OPEN_RE.test(raw)) return [];
  const chunks = [];
  for (const m of raw.matchAll(WE_INNER_CAPTURE_RE)) {
    if (m && m[1]) chunks.push(m[1]);
  }
  if (streaming) {
    const withoutClosed = raw.replace(WE_BLOCK_RE, (m, inlineCode) => (inlineCode ? m : ''));
    const tail = WE_STREAM_TAIL_RE.exec(withoutClosed);
    if (tail && tail[0]) {
      const openMatch = WE_OPEN_RE.exec(tail[0]);
      if (openMatch) chunks.push(tail[0].slice(openMatch.index + openMatch[0].length));
    }
  }
  const probes = [];
  const seen = new Set();
  for (const chunk of chunks) {
    const lines = chunk.split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || /^```/.test(trimmed)) continue;
      /* v6.5.0：探针收窄 —— 只收协议行（+ ~ - = $ @ ! ? # 等开头），块内混入的说明文字不生成探针，防误删正文 */
      if (!/^[+\-~＝=＃#？?！!＋－～$＄@＠]/.test(trimmed)) continue;
      const norm = normalizeProbeText(trimmed);
      if (norm.length < 4 || seen.has(norm)) continue;
      seen.add(norm);
      probes.push(norm);
    }
  }
  return probes;
}

/* v5.2.0：设定维护模式（main = 主 API 写 <world_edit>；sub = 副 API 管理员接管，主 AI 只写正文）。
 * 模式存在 accountStorage 键 sjda_mgrcfg（编辑器写入）；编辑器同时同步 globalThis.__sjdaMode，
 * 这里优先读 globalThis，未加载时回退读 accountStorage。 */
export function readMaintainMode() {
  try {
    if (globalThis.__sjdaMode === 'sub' || globalThis.__sjdaMode === 'main') return globalThis.__sjdaMode;
  } catch (e) {}
  try {
    const as = ctx().accountStorage;
    if (as && typeof as.getItem === 'function') {
      const raw = as.getItem('sjda_mgrcfg');
      if (raw) {
        const o = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (o && o.mode === 'sub') return 'sub';
      }
    }
  } catch (e) {}
  return 'main';
}
/* v6.0.0：按聊天「分类提示词 + 停用」—— 写入协议 03 的分类段在主模式下运行时拼装。
 * cats 配置存 chatMetadata.sjda_cats = { v:1, cats: { 分类名: { off?:true, prompt?:string } } }；
 * 全启用且无改写 → 原样返回 03（逐字一致）；停用类删掉其键行与归属写法行；自定义提示词替换整段（键行 + 写法行）。 */
const CATS_KEY = 'sjda_cats';
const CAT_NAMES_PROTO = Object.keys(PROTOCOL_TEMPLATE.cats);

export function normCatsMap(raw) {
  let o = raw;
  if (typeof o === 'string') { try { o = JSON.parse(o); } catch (e) { o = null; } }
  const src = (o && typeof o === 'object')
    ? ((o.cats && typeof o.cats === 'object' && !Array.isArray(o.cats)) ? o.cats : (Array.isArray(o) ? {} : o))
    : {};
  const out = {};
  for (const cat of CAT_NAMES_PROTO) {
    const one = src[cat];
    if (!one || typeof one !== 'object') continue;
    const off = one.off === true || one.off === 'true' || one.off === 1;
    let prompt = String(one.prompt == null ? '' : one.prompt).replace(/\r\n?/g, '\n').trim();
    if (prompt && prompt === String(CAT_DEFAULT_PROMPTS[cat] || '').trim()) prompt = '';
    if (!off && !prompt) continue;
    const it = {};
    if (off) it.off = true;
    if (prompt) it.prompt = prompt;
    out[cat] = it;
  }
  return out;
}

function readChatCatsMap() {
  try {
    const m = ctx().chatMetadata;
    const raw = m && m[CATS_KEY];
    if (!raw) return {};
    const o = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return normCatsMap(o);
  } catch (e) { return {}; }
}

export function buildProtocolText(text, catsRaw) {
  const base = String(text == null ? '' : text);
  const cats = normCatsMap(catsRaw);
  const changed = CAT_NAMES_PROTO.filter((c) => cats[c] && (cats[c].off || cats[c].prompt));
  if (!changed.length) return base;
  const keyOf = {}, extraOf = {};
  for (const c of CAT_NAMES_PROTO) {
    const t = PROTOCOL_TEMPLATE.cats[c];
    if (!t) continue;
    keyOf[t.key] = c;
    for (const e of (t.extras || [])) extraOf[e] = c;
  }
  /* v6.5.0：停用分类时隐去其独占示例 / 关系行（全启用时不会走到这里 → 逐字等于 03） */
  const offSet = {};
  for (const c of changed) if (cats[c] && cats[c].off) offSet[c] = 1;
  const lineNeeds = (line) => {
    if (/^\+ 角色｜/.test(line)) return ['角色'];
    if (/^\+ 地理环境｜/.test(line)) return ['地理环境'];
    if (/^  角色关系：/.test(line)) return ['角色'];
    if (/^  常住地址：/.test(line)) return ['角色', '地理环境'];
    if (/^  归属：/.test(line)) return ['器物', '角色'];
    if (/^  隶属：/.test(line)) return ['角色', '势力组织'];
    if (/^  势力关系：/.test(line)) return ['势力组织'];
    if (/^  位置：/.test(line)) return ['势力组织', '地理环境'];
    if (/^  主人：/.test(line)) return ['角色'];
    return null;
  };
  const out = [];
  for (const line of base.split('\n')) {
    const ck = keyOf[line];
    if (ck) {
      const cf = cats[ck];
      if (cf && cf.off) continue;
      if (cf && cf.prompt) {
        for (const pl of String(cf.prompt).split('\n')) {
          const t = pl.trim();
          out.push(t ? '  ' + t : '  ');
        }
        continue;
      }
      out.push(line);
      continue;
    }
    const ce = extraOf[line];
    if (ce && cats[ce] && (cats[ce].off || cats[ce].prompt)) continue;
    if (/^  关联：/.test(line)) {
      const targets = [!offSet['角色'] ? '林知夏' : '', !offSet['势力组织'] ? '青龙会' : '', !offSet['地理环境'] ? '北京' : ''].filter(Boolean);
      if (offSet['历史'] || !targets.length) continue;
      if (!offSet['角色'] && !offSet['地理环境']) out.push(line);
      else out.push('  关联：= 三年前的大火｜' + targets.join(',') + '｜关联');
      continue;
    }
    if (/^  解除：/.test(line)) {
      const hasAnyRel = !offSet['角色'] || !offSet['势力组织'] || (!offSet['历史'] && !offSet['地理环境']);
      if (!hasAnyRel) continue;
      if (!offSet['角色'] && !offSet['地理环境']) out.push(line);
      else if (!offSet['角色']) out.push('  解除：- = 沈砚｜林知夏｜角色关系');
      else if (!offSet['势力组织']) out.push('  解除：- = 青龙会｜赤焰教｜势力关系');
      else out.push('  解除：- = 三年前的大火｜北京｜关联');
      continue;
    }
    const need = lineNeeds(line);
    if (need && need.some((c) => offSet[c])) continue;
    out.push(line);
  }
  return out.join('\n');
}

/* 副 API 模式：01/02/03 三条规则换成 books/sub 下同名片段（主 AI 不再需要输出 <world_edit>）；
 * 位置 / 深度 / 顺序完全沿用主规则（同一 uid）。主模式下 03 按当前聊天的分类配置拼装。 */
export function ruleContentForMode(r, mode, catsOverride) {
  if (mode === 'sub' && r && SUB_RULES && SUB_RULES[r.file]) return String(SUB_RULES[r.file]);
  const content = r && r.content != null ? String(r.content) : '';
  if (r && r.file === PROTOCOL_FILE) {
    const cats = catsOverride !== undefined ? catsOverride : readChatCatsMap();
    return buildProtocolText(content, cats);
  }
  return content;
}

export function buildRulesWorldbookObject(settings, modeOverride, catsOverride) {
  const s = settings
    ? { ...DEFAULT_SETTINGS, ...settings }
    : { ...DEFAULT_SETTINGS, enableWorldBase: true };
  const mode = modeOverride || readMaintainMode();
  const entries = {};
  const sorted = BUILTIN_RULES.slice().sort((a, b) => Number(a.uid) - Number(b.uid));
  sorted.forEach((r, i) => {
    const disabled = !s.enableWorldBase;
    entries[String(i)] = {
      uid: i,
      key: [],
      keysecondary: [],
      comment: String(r.comment || ''),
      content: ruleContentForMode(r, mode, catsOverride),
      constant: true,
      selective: false,
      selectiveLogic: 0,
      addMemo: true,
      order: Number(r.order),
      position: Number(r.position),
      disable: disabled,
      excludeRecursion: true,
      preventRecursion: true,
      delayUntilRecursion: false,
      probability: 100,
      useProbability: true,
      depth: Number(r.depth),
      group: '',
      groupOverride: false,
      groupWeight: 100,
      scanDepth: null,
      caseSensitive: null,
      matchWholeWords: null,
      useGroupScoring: null,
      automationId: '',
      role: 0,
      vectorized: false,
      displayIndex: i,
      cooldown: 0,
      delay: 0,
      ignoreBudget: true,
      matchCharacterDepthPrompt: false,
      matchCharacterDescription: false,
      matchCharacterPersonality: false,
      matchCreatorNotes: false,
      matchPersonaDescription: false,
      matchScenario: false,
      outletName: '',
      sticky: 0,
      triggers: [],
      characterFilter: { isExclude: false, names: [], tags: [] },
      extensions: { ignore_budget: true },
    };
  });
  return {
    name: RULES_BOOK_NAME,
    description: '世界基底（自动）：世界设定即事实（遵守法则 / 最高铁律 / 写入协议）。3 条常驻。',
    scanDepth: 4,
    tokenBudget: RULES_TOKEN_BUDGET,
    recursiveScanning: true,
    extensions: {
      type: 'asset',
      depth: 4,
      budget: RULES_TOKEN_BUDGET,
      partial_match: false,
    },
    entries,
  };
}

export function buildRulesWorldbookJson(settings) {
  return JSON.stringify(buildRulesWorldbookObject(settings), null, 2) + '\n';
}

export function supportsMemoryWorldInfo(c) {
  const ctxObj = c || ctx();
  const ET = (ctxObj && (ctxObj.event_types || ctxObj.eventTypes)) || {};
  return Boolean(ctxObj && ctxObj.eventSource && ET.WORLDINFO_ENTRIES_LOADED);
}

export function buildMemoryWorldInfoEntries(settings) {
  const s = settings ? { ...DEFAULT_SETTINGS, ...settings } : { ...DEFAULT_SETTINGS };
  if (!s.builtinWorldInfo) return [];
  const book = buildRulesWorldbookObject(s);
  return Object.keys(book.entries)
    .sort((a, b) => Number(a) - Number(b))
    .map((k) => book.entries[k])
    .filter((entry) => !entry.disable)
    .map((entry) => ({ ...entry, world: RULES_BOOK_NAME }));
}

function matchesManagedEntries(existing, desired, ignoreDisable) {
  if (!existing || typeof existing !== 'object' || !existing.entries || typeof existing.entries !== 'object') {
    return false;
  }
  if (!desired || typeof desired !== 'object' || !desired.entries || typeof desired.entries !== 'object') {
    return false;
  }
  const wantKeys = Object.keys(desired.entries).sort();
  const curKeys = Object.keys(existing.entries).sort();
  if (wantKeys.length !== curKeys.length) return false;
  for (let i = 0; i < wantKeys.length; i++) {
    if (wantKeys[i] !== curKeys[i]) return false;
  }
  for (const k of wantKeys) {
    const cur = existing.entries[k];
    const want = desired.entries[k];
    if (!cur || typeof cur !== 'object') return false;
    if (cur.content !== want.content) return false;
    if (cur.comment !== want.comment) return false;
    if (Boolean(cur.constant) !== Boolean(want.constant)) return false;
    if (Boolean(cur.selective) !== Boolean(want.selective)) return false;
    if (Number(cur.position) !== Number(want.position)) return false;
    if (Number(cur.depth) !== Number(want.depth)) return false;
    if (Number(cur.order) !== Number(want.order)) return false;
    if (!ignoreDisable && Boolean(cur.disable) !== Boolean(want.disable)) return false;
    if (Boolean(cur.excludeRecursion) !== Boolean(want.excludeRecursion)) return false;
    if (Boolean(cur.preventRecursion) !== Boolean(want.preventRecursion)) return false;
    if ((cur.probability ?? 100) !== want.probability) return false;
    if ((cur.useProbability ?? true) !== want.useProbability) return false;
    if ((cur.role ?? 0) !== want.role) return false;
    if (!(Boolean(cur.ignoreBudget) && Boolean(cur.extensions && cur.extensions.ignore_budget))) return false;
  }
  return true;
}

export function isManagedWorldbookUpToDate(existing, desired) {
  return matchesManagedEntries(existing, desired, false);
}

export function isUnmodifiedManagedWorldbook(existing) {
  /* v6.5.0：同时比对主模式与副 API 模式的规则构建（任一逐条一致 = 未改动） */
  /* v6.10.0：传空分类配置 {} 比对，避免当前聊天 sjda_cats 干扰未改动判定 */
  try {
    if (matchesManagedEntries(existing, buildRulesWorldbookObject({ enableWorldBase: true }, 'main', {}), true)) return true;
    return matchesManagedEntries(existing, buildRulesWorldbookObject({ enableWorldBase: true }, 'sub', {}), true);
  } catch (e) {
    const standard = buildRulesWorldbookObject({ enableWorldBase: true }, undefined, {});
    return matchesManagedEntries(existing, standard, true);
  }
}

function textHash(s) {
  let h = 5381;
  const str = String(s || '');
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) & 0x7fffffff;
  return str.length + ':' + h.toString(36);
}

/* ---------- 2. 扩展设置持久化 ---------- */

function readSettings() {
  const c = ctx();
  const es = c.extensionSettings;
  if (!es || typeof es !== 'object') return { ...DEFAULT_SETTINGS };
  const raw = es[SETTINGS_KEY];
  if (!raw || typeof raw !== 'object') {
    es[SETTINGS_KEY] = { ...DEFAULT_SETTINGS };
    return es[SETTINGS_KEY];
  }
  if ('autoSyncWorldbook' in raw) {
    if (typeof raw.builtinWorldInfo !== 'boolean' && typeof raw.autoSyncWorldbook === 'boolean') {
      raw.builtinWorldInfo = raw.autoSyncWorldbook;
    }
    delete raw.autoSyncWorldbook;
  }
  if ('builtinRules' in raw) {
    delete raw.builtinRules;
  }
  if ('enableSpecial' in raw) {
    delete raw.enableSpecial;
  }
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    if (typeof raw[k] !== 'boolean') raw[k] = v;
  }
  return raw;
}

function saveSettings() {
  try {
    const c = ctx();
    if (typeof c.saveSettingsDebounced === 'function') { c.saveSettingsDebounced(); return; }
    if (typeof c.saveSettings === 'function') { c.saveSettings(); }
  } catch (e) { warn('保存扩展设置失败', e); }
}

/* ---------- 3. 清空旧版规则槽 + 纯内存内置世界书 / 旧版全局世界书回退 ---------- */

let rulesMode = 'idle'; // 'memory' | 'worldbook_fallback'
let memRulesState = { activeCount: 0, skippedDuplicate: false, autoUncheckedLegacy: false };
/* v5.2.0：本次注入到 data.globalLore 的规则条目对象引用（切模式时就地更新 content，不重推一遍） */
let memInjectedEntries = [];
let wbSyncState = { status: 'idle', selected: false, written: false, message: '' };
let wbSyncChain = Promise.resolve();
let wbSyncEpoch = 0;
let warnedApiUnavailable = false;

function clearLegacyRuleSlots() {
  const c = ctx();
  if (typeof c.setExtensionPrompt !== 'function') return;
  const PT = c.extension_prompt_types || c.extensionPromptTypes || {};
  const posNone = (PT.NONE != null) ? PT.NONE : -1;
  for (const key of Object.values(RULE_SLOTS)) {
    try { c.setExtensionPrompt(key, '', posNone, 0, false); } catch (e) {}
  }
}

function getWorldInfoSelectEl() {
  const doc = getChatDocument();
  return doc ? doc.getElementById('world_info') : null;
}

function getOptionValueAttr(opt) {
  if (!opt) return '';
  if (typeof opt.getAttribute === 'function') {
    const attr = opt.getAttribute('value');
    if (attr !== null) return String(attr);
  }
  return opt.value == null ? '' : String(opt.value);
}

function getRealWorldInfoOptions(selectEl) {
  if (!selectEl || !selectEl.options) return [];
  const out = [];
  for (let i = 0; i < selectEl.options.length; i++) {
    const opt = selectEl.options[i];
    if (!opt) continue;
    const text = String(opt.textContent || '').trim();
    if (!text) continue;
    if (getOptionValueAttr(opt) === '') continue;
    out.push(opt);
  }
  return out;
}

function findWorldInfoOption(selectEl, bookName) {
  if (!selectEl || !selectEl.options) return null;
  for (let i = 0; i < selectEl.options.length; i++) {
    const opt = selectEl.options[i];
    if (opt && String(opt.textContent || '').trim() === bookName) return opt;
  }
  return null;
}

function getKnownWorldNames(c) {
  if (c && typeof c.getWorldInfoNames === 'function') {
    try {
      const list = c.getWorldInfoNames();
      if (Array.isArray(list) && list.length > 0) return list.map((x) => String(x || ''));
    } catch (e) {}
  }
  const selectEl = getWorldInfoSelectEl();
  const opts = getRealWorldInfoOptions(selectEl);
  if (opts.length > 0) return opts.map((opt) => String(opt.textContent || '').trim());
  if (c && Array.isArray(c.worldNames)) return c.worldNames.map((x) => String(x || ''));
  return [];
}

function getFallbackSelectedWorldbooks(c) {
  const esList = c && c.extensionSettings && c.extensionSettings.world_info && Array.isArray(c.extensionSettings.world_info.selected_world_info)
    ? c.extensionSettings.world_info.selected_world_info
    : null;
  if (esList) return esList.map((x) => String(x || ''));
  if (Array.isArray(globalThis.selected_world_info)) return globalThis.selected_world_info.map((x) => String(x || ''));
  return [];
}

function getSelectedWorldbookNames() {
  const selectEl = getWorldInfoSelectEl();
  const opts = getRealWorldInfoOptions(selectEl);
  if (opts.length > 0) {
    return opts.filter((opt) => Boolean(opt.selected)).map((opt) => String(opt.textContent || '').trim());
  }
  return getFallbackSelectedWorldbooks(ctx());
}

function isGlobalWorldbookSelected(bookName) {
  const selectEl = getWorldInfoSelectEl();
  const opts = getRealWorldInfoOptions(selectEl);
  if (opts.length > 0) {
    const opt = findWorldInfoOption(selectEl, bookName);
    return Boolean(opt && opt.selected);
  }
  return getFallbackSelectedWorldbooks(ctx()).includes(bookName);
}

function detectConflictingWorldbooks() {
  const found = [];
  try {
    const selected = getSelectedWorldbookNames();
    for (const name of selected) {
      if (CONFLICT_WORLDBOOKS.includes(name) && !found.includes(name)) found.push(name);
    }
  } catch (e) {}
  return found;
}

async function setGlobalWorldbookSelected(bookName, shouldSelect) {
  const target = !!shouldSelect;
  const c = ctx();
  let selectEl = getWorldInfoSelectEl();

  if (target && selectEl && !findWorldInfoOption(selectEl, bookName) && typeof c.updateWorldInfoList === 'function') {
    try { await c.updateWorldInfoList(); } catch (e) { warn('刷新世界书列表失败', e); }
    selectEl = getWorldInfoSelectEl();
  }

  if (isGlobalWorldbookSelected(bookName) === target) return true;

  /* 路径 1：ST 1.12–1.18+ 官方 /world 斜杠命令（注意 silent 必须传字符串 'true'，否则 isTrueBoolean 抛 TypeError） */
  const worldCmd = c.SlashCommandParser && c.SlashCommandParser.commands && c.SlashCommandParser.commands.world;
  const hasDomOpt = !!(selectEl && findWorldInfoOption(selectEl, bookName));
  if (worldCmd && typeof worldCmd.callback === 'function' && (!selectEl || hasDomOpt)) {
    try {
      await worldCmd.callback({ state: target ? 'on' : 'off', silent: 'true' }, bookName);
      if (isGlobalWorldbookSelected(bookName) === target) return true;
    } catch (e) {
      warn('通过 /world 命令切换全局世界书失败，尝试 DOM 兜底', e);
    }
  }

  /* 路径 2：直接操作 #world_info <select> 并派发 change */
  selectEl = getWorldInfoSelectEl();
  const opt = selectEl ? findWorldInfoOption(selectEl, bookName) : null;
  if (opt) {
    opt.selected = target;
    let triggered = false;
    if (typeof globalThis.$ === 'function') {
      try {
        globalThis.$('#world_info').trigger('change');
        triggered = true;
      } catch (e) {}
    }
    if (!triggered && typeof selectEl.dispatchEvent === 'function') {
      const Ev = (typeof Event === 'function')
        ? Event
        : (typeof window !== 'undefined' && window.Event ? window.Event : null);
      if (Ev) {
        try { selectEl.dispatchEvent(new Ev('change', { bubbles: true })); } catch (e) {}
      }
    }
    return Boolean(opt.selected) === target;
  }

  /* 路径 3：纯无 DOM 环境兜底 */
  if (!selectEl && c.extensionSettings && c.extensionSettings.world_info && Array.isArray(c.extensionSettings.world_info.selected_world_info)) {
    const arr = c.extensionSettings.world_info.selected_world_info;
    const idx = arr.indexOf(bookName);
    if (target && idx === -1) arr.push(bookName);
    else if (!target && idx !== -1) arr.splice(idx, 1);
    saveSettings();
    return true;
  }

  return false;
}

export function handleWorldInfoEntriesLoaded(data) {
  if (!extActive || !data || typeof data !== 'object') return 0;
  const s = readSettings();
  if (!s.builtinWorldInfo) {
    const changed = memRulesState.activeCount !== 0 || memRulesState.skippedDuplicate;
    memRulesState = { ...memRulesState, activeCount: 0, skippedDuplicate: false };
    if (changed) refreshSettingsDrawer();
    return 0;
  }
  const entries = buildMemoryWorldInfoEntries(s);
  if (!entries.length) {
    const changed = memRulesState.activeCount !== 0 || memRulesState.skippedDuplicate;
    memRulesState = { ...memRulesState, activeCount: 0, skippedDuplicate: false };
    if (changed) refreshSettingsDrawer();
    return 0;
  }

  const buckets = [data.globalLore, data.characterLore, data.chatLore, data.personaLore];
  const hasSameBook = buckets.some(
    (arr) => Array.isArray(arr) && arr.some((e) => e && e.world === RULES_BOOK_NAME),
  );
  if (hasSameBook) {
    /* v5.2.0：如果是我们自己上次注入的那批条目还在（模式切换后 ST 重新触发事件），
     * 就地更新 content/comment（主模式 ↔ 副 API 模式的规则文本），不算重复注入。 */
    if (memInjectedEntries.length && Array.isArray(data.globalLore)
      && memInjectedEntries.every((e) => data.globalLore.includes(e))) {
      const byUid = {};
      for (const e of entries) byUid[Number(e.uid)] = e;
      for (const e of memInjectedEntries) {
        const d = byUid[Number(e.uid)];
        if (!d) continue;
        if (e.content !== d.content) e.content = d.content;
        if (e.comment !== d.comment) e.comment = d.comment;
      }
      const changed = memRulesState.activeCount !== entries.length || memRulesState.skippedDuplicate;
      memRulesState = { ...memRulesState, activeCount: entries.length, skippedDuplicate: false };
      if (changed) refreshSettingsDrawer();
      return 0;
    }
    const changed = memRulesState.activeCount !== 0 || !memRulesState.skippedDuplicate;
    memRulesState = { ...memRulesState, activeCount: 0, skippedDuplicate: true };
    if (changed) refreshSettingsDrawer();
    return 0;
  }

  if (!Array.isArray(data.globalLore)) data.globalLore = [];
  for (const entry of entries) {
    data.globalLore.push(entry);
  }
  memInjectedEntries = entries.slice();
  const changed = memRulesState.activeCount !== entries.length || memRulesState.skippedDuplicate;
  memRulesState = { ...memRulesState, activeCount: entries.length, skippedDuplicate: false };
  if (changed) refreshSettingsDrawer();
  return entries.length;
}

/* v5.2.0：维护模式切换时刷新规则文本（内存模式就地改 content；回退模式同步真实世界书）。 */
export function applyMaintainModeRuntime() {
  let updated = 0;
  if (memInjectedEntries.length) {
    const entries = buildMemoryWorldInfoEntries(readSettings());
    const byUid = {};
    for (const e of entries) byUid[Number(e.uid)] = e;
    for (const e of memInjectedEntries) {
      const d = byUid[Number(e.uid)];
      if (!d) continue;
      if (e.content !== d.content) { e.content = d.content; updated++; }
      if (e.comment !== d.comment) e.comment = d.comment;
    }
  }
  if (supportsMemoryWorldInfo(ctx())) {
    refreshSettingsDrawer();
  } else {
    try { syncManagedWorldbook({ force: false }); } catch (e) {}
  }
  return updated;
}

function maybeUncheckUnmodifiedGlobalBook() {
  const myEpoch = wbSyncEpoch;
  const run = async () => {
    if (!extActive || myEpoch !== wbSyncEpoch || !readSettings().builtinWorldInfo) {
      return { ...memRulesState };
    }
    if (!isGlobalWorldbookSelected(RULES_BOOK_NAME)) {
      return { ...memRulesState };
    }
    const c = ctx();
    let existing = null;
    if (typeof c.loadWorldInfo === 'function') {
      try { existing = await c.loadWorldInfo(RULES_BOOK_NAME); }
      catch (e) { warn('读取同名旧世界书失败，保留原勾选并跳过内存重复注入', e); }
    }
    if (!extActive || myEpoch !== wbSyncEpoch) return { ...memRulesState };

    if (isUnmodifiedManagedWorldbook(existing)) {
      const ok = await setGlobalWorldbookSelected(RULES_BOOK_NAME, false);
      if (!extActive || myEpoch !== wbSyncEpoch) return { ...memRulesState };
      if (ok) {
        memRulesState = {
          ...memRulesState,
          activeCount: buildMemoryWorldInfoEntries(readSettings()).length,
          autoUncheckedLegacy: true,
          skippedDuplicate: false,
        };
      } else {
        memRulesState = { ...memRulesState, activeCount: 0, skippedDuplicate: true };
      }
    } else {
      memRulesState = { ...memRulesState, activeCount: 0, skippedDuplicate: true };
    }
    refreshSettingsDrawer();
    return { ...memRulesState };
  };

  const next = wbSyncChain.catch(() => {}).then(run);
  wbSyncChain = next;
  return next;
}

function syncRulesRuntime(opts = {}) {
  clearLegacyRuleSlots();
  if (supportsMemoryWorldInfo(ctx())) {
    rulesMode = 'memory';
    const s = readSettings();
    const expected = buildMemoryWorldInfoEntries(s).length;
    const selected = isGlobalWorldbookSelected(RULES_BOOK_NAME);
    const shouldCheckLegacy = Boolean(s.builtinWorldInfo && expected > 0 && selected);
    memRulesState = {
      ...memRulesState,
      activeCount: shouldCheckLegacy ? 0 : expected,
      skippedDuplicate: shouldCheckLegacy,
    };
    refreshSettingsDrawer();
    if (shouldCheckLegacy) return maybeUncheckUnmodifiedGlobalBook();
    return wbSyncChain;
  }
  rulesMode = 'worldbook_fallback';
  return syncManagedWorldbook(opts);
}

export function syncManagedWorldbook(opts = {}) {
  const myEpoch = wbSyncEpoch;
  const run = async () => {
    clearLegacyRuleSlots();
    if (!extActive || myEpoch !== wbSyncEpoch) return { ...wbSyncState };

    const c = ctx();
    const s = readSettings();
    if (!s.builtinWorldInfo && !(opts && opts.force)) {
      wbSyncState = {
        status: 'manual',
        selected: isGlobalWorldbookSelected(RULES_BOOK_NAME),
        written: false,
        message: '',
      };
      refreshSettingsDrawer();
      return { ...wbSyncState };
    }

    if (typeof c.saveWorldInfo !== 'function') {
      const msg = '当前 SillyTavern 版本未暴露 saveWorldInfo 接口，请点击「导出规则世界书 JSON」手动导入并勾选。';
      wbSyncState = {
        status: 'api_unavailable',
        selected: isGlobalWorldbookSelected(RULES_BOOK_NAME),
        written: false,
        message: msg,
      };
      if (!warnedApiUnavailable) {
        warnedApiUnavailable = true;
        warn(msg);
        const t = getToastr();
        try { if (t && typeof t.warning === 'function') t.warning(msg); } catch (e) {}
      }
      refreshSettingsDrawer();
      return { ...wbSyncState };
    }

    try {
      const shouldSelect = !!s.enableWorldBase;
      const desired = buildRulesWorldbookObject(s);
      const knownNames = getKnownWorldNames(c);
      const exists = knownNames.includes(RULES_BOOK_NAME);
      let existing = null;
      if (exists && typeof c.loadWorldInfo === 'function') {
        existing = await c.loadWorldInfo(RULES_BOOK_NAME);
      }
      if (!extActive || myEpoch !== wbSyncEpoch) return { ...wbSyncState };

      let written = false;
      if (!exists || !isManagedWorldbookUpToDate(existing, desired)) {
        /* ST saveWorldInfo 会直接缓存传入对象，这里每次都传全新的 desired 且后续不再修改 */
        await c.saveWorldInfo(RULES_BOOK_NAME, desired, true);
        written = true;
        if (!extActive || myEpoch !== wbSyncEpoch) return { ...wbSyncState };
        if (!exists && typeof c.updateWorldInfoList === 'function') {
          await c.updateWorldInfoList();
        }
        if (typeof c.reloadWorldInfoEditor === 'function') {
          try { c.reloadWorldInfoEditor(RULES_BOOK_NAME, false); } catch (e) {}
        }
      }
      if (!extActive || myEpoch !== wbSyncEpoch) return { ...wbSyncState };

      const selectOk = await setGlobalWorldbookSelected(RULES_BOOK_NAME, shouldSelect);
      if (!extActive || myEpoch !== wbSyncEpoch) return { ...wbSyncState };

      const selectedNow = isGlobalWorldbookSelected(RULES_BOOK_NAME);
      if (selectOk) {
        wbSyncState = {
          status: shouldSelect ? 'synced' : 'disabled_both',
          selected: selectedNow,
          written,
          message: '',
        };
      } else {
        wbSyncState = {
          status: 'select_failed',
          selected: false,
          written,
          message: '已写入世界书「' + RULES_BOOK_NAME + '」，但未能自动勾选；请在酒馆世界书下拉框中手动勾选一次。',
        };
      }
    } catch (e) {
      warn('同步规则世界书失败', e);
      wbSyncState = {
        status: 'error',
        selected: isGlobalWorldbookSelected(RULES_BOOK_NAME),
        written: false,
        message: '同步规则世界书失败：' + ((e && e.message) || String(e)),
      };
    }

    refreshSettingsDrawer();
    return { ...wbSyncState };
  };

  const next = wbSyncChain.catch(() => {}).then(run);
  wbSyncChain = next;
  return next;
}



/* ---------- 4. 内置 <world_edit> 三层隐藏（零全局正则） ---------- */

let formatterHookedObj = null;
let isStreamingNow = false;
const pendingHideTimers = new Set();
/* 隐藏诊断（2026-12-27）：真机排查「有设定方向就不美化」时无法开控制台，把关键状态写进
 * 扩展设置抽屉的一行（钩子是否挂上/命中次数/是否 TauriTavern 托管/最近一次处理的楼层）。 */
const hideDiag = { hookReg: false, hookHits: 0, last: null };

function isManagedChatRuntime() {
  try {
    const api = globalThis.__TAURITAVERN__ && globalThis.__TAURITAVERN__.api && globalThis.__TAURITAVERN__.api.chatSurface;
    if (!api || typeof api.isManagedOwnershipRequired !== 'function') return false;
    return api.isManagedOwnershipRequired() === true;
  } catch (e) { return false; }
}

function updateDiagLine() {
  try {
    const doc = getChatDocument();
    if (!doc) return;
    const el = doc.querySelector('#' + SETTINGS_DOM_ID + ' [data-sjda-exts-diag]');
    if (!el) return;
    const last = hideDiag.last;
    let s = '隐藏诊断：钩子' + (hideDiag.hookReg ? '已挂' : '未挂') + '（命中' + hideDiag.hookHits + '）｜TauriTavern托管：' + (isManagedChatRuntime() ? '是' : '否');
    if (last) s += '｜最近 #' + last.id + (last.leaked ? ' 泄漏' : ' 无泄漏') + (last.act ? '·' + last.act : '');
    el.textContent = s;
  } catch (e) {}
}

function isBuiltinHideOn() {
  const s = readSettings();
  return !!(s.enableWorldBase && s.builtinHide);
}

function syncHideFlag() {
  globalThis.__sjdaExtBuiltinHide = isBuiltinHideOn();
}

/* 一次性清理（v5.0.0）：`dd87ff6` 曾自动创建 Global「隐藏 <world_edit>」正则，真机出现老楼层
 * 美化闪烁 / 不停加载 → 已撤回。这里在启动时把残留的那条从 `extensionSettings.regex` 删掉
 * （只认我们自己的 id/名称，绝不碰用户自己的正则脚本），免得回滚后旧脚本还留在用户设置里。 */
function cleanupLegacyHideRegex() {
  try {
    const es = ctx().extensionSettings;
    const arr = es && Array.isArray(es.regex) ? es.regex : null;
    if (!arr || !arr.length) return false;
    const idx = arr.findIndex((x) => x && (x.id === 'sjda-world-edit-hide'
      || String(x.scriptName || '') === '【世界基底（自动）】隐藏 <world_edit>'));
    if (idx < 0) return false;
    arr.splice(idx, 1);
    try {
      const c = ctx();
      if (typeof c.saveSettingsDebounced === 'function') c.saveSettingsDebounced();
      else if (typeof c.saveSettings === 'function') c.saveSettings();
    } catch (e) {}
    log('已清理残留的 Global 隐藏正则（旧方案撤回，不触碰用户自有正则）');
    return true;
  } catch (e) { return false; }
}

function getChatDocument() {
  return (typeof document !== 'undefined') ? document : null;
}

function clearPendingHideTimers() {
  for (const tid of pendingHideTimers) {
    try { clearTimeout(tid); } catch (e) {}
  }
  pendingHideTimers.clear();
  if (streamHideTimer) {
    try { clearTimeout(streamHideTimer); } catch (e) {}
    streamHideTimer = null;
  }
  streamHidePending = null;
}

function scheduleHidePass(mesId, delays = [60, 250]) {
  if (!extActive || !isBuiltinHideOn()) return;
  for (const ms of delays) {
    const tid = setTimeout(() => {
      pendingHideTimers.delete(tid);
      if (!extActive || !isBuiltinHideOn()) return;
      if (mesId != null) hideOneMessageDisplay(mesId, { streaming: isStreamingNow });
      else hideAllRenderedMessages();
    }, ms);
    pendingHideTimers.add(tid);
  }
}

/* 层 1：ST 1.15+/1.18+ 官方同步格式化钩子（在 Showdown / DOMPurify / applyStreamFadeIn 之前去块，零闪烁零竞态）
 * v5.0.0 修：① 注册失败不再把 formatterHookedObj 置成半成品（可重试）；② 一律按「流式尾部」规则删块
 * —— 完整块照删，AI 漏写 </world_edit> 时连尾部一起删，绝不把块漏给后续正则/美化/运行时。 */
function ensureMessageFormatterHook() {
  try {
    const mf = ctx().messageFormatter;
    if (!mf || typeof mf.addHook !== 'function') { hideDiag.hookReg = false; return false; }
    if (formatterHookedObj === mf) { hideDiag.hookReg = true; return true; }
    const stage = (mf.stage && mf.stage.BEFORE_REGEX) ? mf.stage.BEFORE_REGEX : 'beforeRegex';
    const order = (mf.order && mf.order.EARLIEST != null) ? mf.order.EARLIEST : 0;
    mf.addHook((mes, fmtCtx) => {
      if (!extActive || !isBuiltinHideOn()) return mes;
      if (!fmtCtx || fmtCtx.isUser || fmtCtx.isReasoning) return mes;
      if (typeof mes !== 'string' || !WE_OPEN_RE.test(mes)) return mes;
      const out = stripWorldEdit(mes, { streaming: true });
      if (out !== mes) hideDiag.hookHits++;
      return out;
    }, { stage, order });
    formatterHookedObj = mf;
    hideDiag.hookReg = true;
    log('messageFormatter 钩子已注册（BEFORE_REGEX，展示前先去 <world_edit>）');
    return true;
  } catch (e) {
    hideDiag.hookReg = false;
    warn('注册 messageFormatter 钩子失败', e);
    return false;
  }
}

function hasLeakedWorldEditInDom(el, sourceMes, streaming, cleanMes) {
  const domText = String((el && el.textContent) || '');
  const domHtml = String((el && el.innerHTML) || '');
  if (!WE_OPEN_RE.test(cleanMes || '') && (WE_ANY_RE.test(domText) || WE_ANY_RE.test(domHtml))) {
    return true;
  }
  const probes = extractWorldEditLeakProbes(sourceMes, streaming);
  if (!probes.length) return false;
  const normDom = normalizeProbeText(domText);
  if (!normDom) return false;
  for (const probe of probes) {
    if (normDom.includes(probe)) return true;
    if (probe.length > 24 && normDom.includes(probe.slice(0, 24))) return true;
  }
  return false;
}

/* v5.0.0 修（真机：TauriTavern 里「有设定方向 → AI 必写 <world_edit> → 正文美化失效、显示成 HTML 代码」）：
 * 渲染后重绘 el.innerHTML = messageFormatting(cleanMes) 会冲掉第三方在渲染后做的 DOM 后处理
 * （如正文美化把 ```html 代码块变 iframe）→ 消息回退成原始 HTML 代码块。
 * 改为**就地清理**：只删 DOM 里属于 <world_edit> 的节点（块内行文本 / 残留标签），其余 DOM
 * （美化 iframe 等）原样保留；只有就地清不干净时才回退整条重绘。 */
function cleanLeakedWorldEditInDom(el, sourceMes, streaming) {
  if (!el || !el.ownerDocument || typeof el.ownerDocument.createTreeWalker !== 'function') return false;
  let changed = false;
  try {
    /* v6.5.0：兼容 <world-edit> / <custom-world-edit> 等自定义标签；空块标签同样移除 */
    const nodes = el.querySelectorAll('world_edit, world-edit, custom-world_edit, custom-world-edit');
    nodes.forEach((n) => { if (n.parentNode) { n.parentNode.removeChild(n); changed = true; } });
  } catch (e) {}
  const probes = extractWorldEditLeakProbes(sourceMes, streaming);
  const TAG_RE = /[<＜]\s*\/?\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞]/gi;
  const TAG_ONE_RE = /[<＜]\s*\/?\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞]/i;
  /* 协议行（+ ~ - = $ @ ! ? # 等开头）—— 只有这类行才参与探针剥离，避免误删正文 */
  const isProtoLine = (s) => /^[\s`>*#\-+~=!?.·•]*[+\-~＝=＃#？?！!＋－～$＄@＠]/.test(String(s || ''));
  const stripProbes = (s) => {
    let t = String(s || '');
    for (const p of probes) {
      if (!p) continue;
      if (t.includes(p)) t = t.split(p).join('');
      if (p.length > 24) { const head = p.slice(0, 24); if (t.includes(head)) t = t.split(head).join(''); }
    }
    return t;
  };
  /* 去掉块标记（标签字面 + 块内协议行探针 + 空白标点）后还剩什么：为空 = 这段 DOM 只属于 <world_edit> 块 */
  const stripMarkers = (s) => {
    let t = String(s || '').replace(TAG_RE, '');
    const lines = String(t).split(/\r?\n/);
    const kept = [];
    for (const ln of lines) {
      const hit = probes.some((p) => p && ln.includes(p));
      if (hit && (isProtoLine(ln) || /｜|\|/.test(ln))) kept.push(stripProbes(ln));
      else kept.push(ln);
    }
    t = kept.join('\n');
    return t.replace(/[\s~!+＝=＃#?？：:｜|\-—·、，,。.；;…"'“”‘’（）()\[\]【】<>＜＞]/g, '');
  };
  const hasProbe = (s) => {
    const t = normalizeProbeText(String(s || ''));
    if (!t) return false;
    for (const p of probes) {
      if (!p) continue;
      if (t.includes(p)) return true;
      if (p.length > 24 && t.includes(p.slice(0, 24))) return true;
    }
    return false;
  };
  const BLOCK_SEL = 'p, div, li, blockquote, pre, code, td, th, h1, h2, h3, h4, h5, h6, details, summary, section, article';
  const skipped = new Set();
  for (let guard = 0; guard < 300; guard++) {
    let target = null;
    try {
      const walker = el.ownerDocument.createTreeWalker(el, 4); // SHOW_TEXT
      let n = null;
      while ((n = walker.nextNode())) {
        if (skipped.has(n)) continue;
        const txt = String(n.nodeValue || '');
        if (!txt.trim()) continue;
        /* 空块 / 仅有标签字面：即使 probes 为空也要处理 */
        if (TAG_ONE_RE.test(txt) || hasProbe(txt)) { target = n; break; }
      }
    } catch (e) { break; }
    if (!target) break;
    let box = null;
    let cur = target.parentNode;
    while (cur && cur !== el) {
      if (cur.nodeType === 1 && typeof cur.matches === 'function' && cur.matches(BLOCK_SEL)) { box = cur; break; }
      cur = cur.parentNode;
    }
    /* 块级容器只含块内容 → 整块删（否则只删命中的文本节点；再不行标记跳过，交给整条重绘兜底） */
    if (box && box !== el && stripMarkers(box.textContent) === '') {
      if (box.parentNode) { box.parentNode.removeChild(box); changed = true; continue; }
    }
    if (stripMarkers(target.nodeValue) === '') {
      if (target.parentNode) { target.parentNode.removeChild(target); changed = true; continue; }
    }
    /* 混排节点（同一段里既有正文又有块行）：只把命中的块行 / 标签字面从文本里剪掉，
     * 不再依赖整条重绘（整条重绘会拆掉正文美化 iframe 等第三方后处理）。
     * v6.5.0：按行剪 —— 仅处理含标签字面 / 协议行 / 含 ｜ 的块行，普通正文行原样保留。 */
    const raw2 = String(target.nodeValue || '');
    const lines2 = raw2.split(/\r?\n/);
    let touched = false;
    const out2 = [];
    for (const ln of lines2) {
      const hitTag = TAG_ONE_RE.test(ln);
      const hitProbe = probes.some((p) => p && (ln.includes(p) || (p.length > 24 && ln.includes(p.slice(0, 24)))));
      if (hitTag || (hitProbe && (isProtoLine(ln) || /｜|\|/.test(ln) || raw2.trim() === ln.trim()))) {
        let t = ln.replace(TAG_RE, '');
        t = stripProbes(t);
        t = t.replace(/^[ \t]*[~!+＋＝=＃#?？$＄@＠][ \t]*$/gm, '').replace(/[ \t]{2,}/g, ' ').trim();
        if (t !== ln) touched = true;
        if (t) out2.push(t);
      } else out2.push(ln);
    }
    if (touched) {
      const txt2 = out2.join('\n').replace(/^\s*\n+/, '').replace(/\n+\s*$/, '').trim();
      if (!txt2) {
        if (target.parentNode) { target.parentNode.removeChild(target); changed = true; continue; }
      }
      target.nodeValue = txt2;
      changed = true;
      continue;
    }
    skipped.add(target);
  }
  return changed;
}

/* 层 2：双指纹（源指纹 + DOM 指纹）+ DOMPurify 脱标签行探测，防流式/覆写漏隐且不破坏第三方卡片
 * v5.0.0 修（真机：TauriTavern「有设定方向 → 不美化、显示 HTML 代码」）：
 *   ① 即使渲染期钩子已删块（DOM 干净）也只记指纹，绝不整条重绘；
 *   ② 有泄漏先就地清理（含混排文本节点剪探针），保住正文美化 iframe；
 *   ③ **含 iframe / .TH-render 等前端卡片时绝不整条重绘**（重绘会把卡片拆成裸 HTML 代码块，且 TauriTavern
 *      的 ChatSurface 运行时一旦发现被替换的 source 失联会 fault 整个 epoch，后续楼层也不再渲染）。 */
function hideOneMessageDisplay(mesId, opts = {}) {
  if (!isBuiltinHideOn()) return false;
  if (!hideDiag.hookReg) ensureMessageFormatterHook();
  const doc = getChatDocument();
  if (!doc) return false;
  const c = ctx();
  const chat = c.chat;
  const id = Number(mesId);
  if (!Array.isArray(chat) || !Number.isInteger(id) || id < 0 || id >= chat.length) return false;
  const msg = chat[id];
  if (!msg || msg.is_user) return false;
  const sourceMes = (opts && typeof opts.overrideMes === 'string' && opts.overrideMes)
    ? opts.overrideMes
    : (typeof msg.mes === 'string' ? msg.mes : '');
  if (!sourceMes || !WE_OPEN_RE.test(sourceMes)) return false;

  const el = doc.querySelector('#chat .mes[mesid="' + id + '"] .mes_text');
  if (!el) return false;

  const streaming = !!(opts && opts.streaming);
  /* v6.5.0：指纹缓存前置 —— 源与 DOM 都没变直接返回（不再每轮扫 DOM 探针 / 重跑正则） */
  const fp = textHash((streaming ? 'S|' : 'F|') + sourceMes);
  let curDomFp = null;
  const domFpNow = () => (curDomFp == null ? (curDomFp = textHash(el.innerHTML || '')) : curDomFp);
  if (el.dataset && el.dataset.sjdaHideFp === fp && el.dataset.sjdaDomFp === domFpNow()) {
    return false;
  }
  let usedStreaming = streaming;
  let cleanMes = stripWorldEdit(sourceMes, { streaming });
  if (cleanMes === sourceMes && !streaming) {
    /* AI 漏写 </world_edit> 等残缺块：用流式尾部规则兜底再试一次 */
    cleanMes = stripWorldEdit(sourceMes, { streaming: true });
    if (cleanMes !== sourceMes) usedStreaming = true;
  }
  if (cleanMes === sourceMes) return false;

  const noteDiag = (leaked, act) => {
    hideDiag.last = { id, leaked, act };
    updateDiagLine();
  };

  const leaked = hasLeakedWorldEditInDom(el, sourceMes, usedStreaming, cleanMes);

  if (el.dataset && el.dataset.sjdaHideFp === fp) {
    if (!leaked) {
      el.dataset.sjdaDomFp = domFpNow();
      noteDiag(false, '未改动');
      return false;
    }
  } else if (!leaked) {
    /* DOM 里已无块（渲染期钩子/正则已删）→ 只记指纹，**绝不再整条重绘**。 */
    if (el.dataset) {
      el.dataset.sjdaHideFp = fp;
      el.dataset.sjdaDomFp = domFpNow();
    }
    noteDiag(false, '未改动');
    return false;
  }

  /* 有泄漏：先就地清理（保住美化 iframe 等后处理）；清不干净时——有前端卡片就保卡片，绝不重绘。 */
  const cleaned = cleanLeakedWorldEditInDom(el, sourceMes, usedStreaming);
  let stillLeaked = hasLeakedWorldEditInDom(el, sourceMes, usedStreaming, cleanMes);
  let act = cleaned ? '就地清理' : '无改动';
  if (stillLeaked) {
    const hasRuntime = typeof el.querySelector === 'function'
      && !!el.querySelector('iframe, .TH-render, .xiaobaix-iframe-wrapper');
    if (hasRuntime) {
      act = '残留保留(保前端卡片)';
      log('楼层 #' + id + ' 的 <world_edit> 文本未清干净，但含前端卡片（iframe），跳过整条重绘以免拆掉卡片');
    } else if (typeof c.messageFormatting === 'function') {
      try {
        const html = c.messageFormatting(cleanMes, msg.name, msg.is_system, msg.is_user, id);
        if (typeof html === 'string' && el.innerHTML !== html) el.innerHTML = html;
        act = '整条重绘';
      } catch (e) {
        warn('重绘隐藏区块失败', e);
      }
    } else {
      try {
        const nodes = el.querySelectorAll('world_edit, custom-world_edit');
        nodes.forEach((n) => n.remove());
        const cur = el.innerHTML;
        const next = stripWorldEdit(cur, { streaming: usedStreaming });
        if (next !== cur) el.innerHTML = next;
        act = '整条重绘(兜底)';
      } catch (e) {}
    }
    stillLeaked = hasLeakedWorldEditInDom(el, sourceMes, usedStreaming, cleanMes);
  }

  if (el.dataset) {
    el.dataset.sjdaHideFp = fp;
    el.dataset.sjdaDomFp = textHash(el.innerHTML || '');
  }
  noteDiag(stillLeaked, act);
  return true;
}

function hideAllRenderedMessages() {
  if (!isBuiltinHideOn()) return;
  const doc = getChatDocument();
  if (!doc) return;
  const nodes = doc.querySelectorAll('#chat .mes[mesid]');
  for (const node of nodes) {
    const mid = node.getAttribute('mesid');
    if (mid != null && mid !== '') hideOneMessageDisplay(Number(mid), { streaming: false });
  }
}

function restoreRenderedMessages() {
  const doc = getChatDocument();
  if (!doc) return;
  const c = ctx();
  const chat = c.chat;
  if (!Array.isArray(chat)) return;
  const nodes = doc.querySelectorAll('#chat .mes[mesid]');
  for (const node of nodes) {
    const mid = Number(node.getAttribute('mesid'));
    const el = node.querySelector('.mes_text');
    if (!el || !el.dataset || (!el.dataset.sjdaHideFp && !el.dataset.sjdaDomFp)) continue;
    delete el.dataset.sjdaHideFp;
    delete el.dataset.sjdaDomFp;
    const msg = chat[mid];
    if (msg && typeof c.messageFormatting === 'function') {
      try {
        el.innerHTML = c.messageFormatting(msg.mes, msg.name, msg.is_system, msg.is_user, mid);
      } catch (e) {}
    }
  }
}

/* 提示词层拦截器（由 manifest.json generate_interceptor 注册）
 * ⚠️ 官方文档硬规则：chat 数组里的消息对象是可变的，绝不可原地改 m.mes；
 *    必须浅克隆替换 chat[i] = { ...m, mes: cleaned }，保证 ctx().chat 原文完整供脚本消费与重放。 */
function floorWeKey(m) {
  const s = String((m && m.mes) || '');
  let h = 0;
  for (let i = 0; i < s.length; i++) h = ((h * 31) + s.charCodeAt(i)) | 0;
  const sd = (m && m.send_date != null && String(m.send_date) !== '') ? String(m.send_date) : '';
  return String(h) + '|' + String((m && m.swipe_id != null) ? m.swipe_id : 0) + '|' + s.length + (sd ? ('|' + sd) : '');
}

export async function worldBaseAutoInterceptor(chat, contextSize, abort, type) {
  if (!extActive) return;
  clearLegacyRuleSlots();
  try { await wbSyncChain; } catch (e) {}
  if (!Array.isArray(chat)) return;
  const origChat = chat.slice();
  const s = readSettings();
  if (isBuiltinHideOn()) {
    for (let i = 0; i < chat.length; i++) {
      const m = chat[i];
      if (!m || m.is_user || typeof m.mes !== 'string') continue;
      if (!WE_OPEN_RE.test(m.mes)) continue;
      const cleaned = stripWorldEdit(m.mes, { streaming: true });
      if (cleaned !== m.mes) {
        chat[i] = { ...m, mes: cleaned };
      }
    }
  }
  if (s.enableWorldBase && s.stripOldPlotTags) {
    let lastUserIdx = -1;
    for (let i = chat.length - 1; i >= 0; i--) {
      if (chat[i] && chat[i].is_user) { lastUserIdx = i; break; }
    }
    let patches = {};
    let basisN = -1;
    let maxRecIdx = -1;
    try {
      const c = getCtx();
      const rawOps = c && c.chatMetadata && c.chatMetadata.sjda_ops;
      const ops = typeof rawOps === 'string' ? JSON.parse(rawOps) : rawOps;
      if (ops && ops.patches && typeof ops.patches === 'object') patches = ops.patches;
      if (ops && ops.basis && Number.isFinite(Number(ops.basis.n))) basisN = Number(ops.basis.n);
      const lastMesId = (ops && ops.last && ops.last.mesId != null && Number.isFinite(Number(ops.last.mesId))) ? Number(ops.last.mesId) : -1;
      const mgrLastIdx = (ops && ops.mgrLast && ops.mgrLast.floor != null && Number.isFinite(Number(ops.mgrLast.floor))) ? (Number(ops.mgrLast.floor) - 1) : -1;
      maxRecIdx = Math.max(lastMesId, mgrLastIdx);
    } catch (e) {}
    if (lastUserIdx > 0) {
      for (let i = 0; i < lastUserIdx; i++) {
        const m = chat[i];
        if (!m || !m.is_user || typeof m.mes !== 'string') continue;
        let stripSetting = false;
        for (let j = i + 1; j < origChat.length; j++) {
          const nxt = origChat[j];
          if (!nxt) continue;
          if (nxt.is_user) break;
          const p = patches[floorWeKey(nxt)];
          if (p) stripSetting = !p.worldOff;
          else if (j < basisN && j <= maxRecIdx) stripSetting = true;
          else stripSetting = false;
          break;
        }
        const cleaned = stripInputTags(m.mes, { plot: true, setting: stripSetting });
        if (cleaned !== m.mes && cleaned.trim() !== '') {
          chat[i] = { ...m, mes: cleaned };
        }
      }
    }
  }
}
globalThis.worldBaseAutoInterceptor = worldBaseAutoInterceptor;

/* TauriTavern（ChatSurface 托管模式）内容处理器（v5.0.0，2026-12-27）：
 * 在宿主把消息 HTML 交给运行时（酒馆助手 iframe / 小白盒等）**之前**，从显示 HTML 里剪掉残留的
 * <world_edit> 块。为什么不靠事后改 DOM：ChatSurface 的 DOM 归宿主所有，事后整条重绘会把已渲染的
 * 正文美化 iframe 卡片拆掉，还可能让运行时 source 失联、fault 整个 epoch（真机症状：有设定方向 →
 * 不美化、显示 HTML 代码）。在 HTML 字符串阶段清理则运行时根本看不到块。
 * 上游 SillyTavern 不会调用 manifest.hooks.chatSurface；本函数**绝不抛错**（TauriTavern 启动时该 hook
 * 抛错会拒绝 ChatSurface）。 */
export function cleanDisplayHtml(html, sourceMes) {
  if (typeof html !== 'string' || !html) return html;
  if (!extActive) return html;   // v6.5.0：扩展未激活时不处理（纯函数测试 / 停用态）
  if (typeof sourceMes !== 'string' || !WE_OPEN_RE.test(sourceMes)) return html;
  try { if (!isBuiltinHideOn()) return html; } catch (e) {}
  const doc = getChatDocument();
  if (!doc) return html;
  try {
    const box = doc.createElement('div');
    box.innerHTML = html;
    const changed = cleanLeakedWorldEditInDom(box, sourceMes, true);
    return changed ? box.innerHTML : html;
  } catch (e) { return html; }
}

let chatSurfaceRegistered = false;
export function registerChatSurface() {
  try {
    if (chatSurfaceRegistered) return;
    const api = globalThis.__TAURITAVERN__ && globalThis.__TAURITAVERN__.api && globalThis.__TAURITAVERN__.api.chatSurface;
    if (!api || typeof api.registerContentProcessor !== 'function') return;
    api.registerContentProcessor({
      id: 'world-base-auto/world-edit-hide',
      async prepare(ctx, renderBase) {
        const html = await renderBase();
        const src = (ctx && ctx.message && typeof ctx.message.mes === 'string') ? ctx.message.mes : '';
        return cleanDisplayHtml(html, src);
      },
    });
    chatSurfaceRegistered = true;
    log('已注册 TauriTavern ChatSurface 内容处理器（world-base-auto/world-edit-hide）');
  } catch (e) {
    warn('注册 ChatSurface 内容处理器失败（忽略，显示层兜底）', e);
  }
}

/* ---------- 5. 扩展事件与 DOM 观察器 ---------- */

let extActive = false;
let editorHandle = null;
const extHooked = [];
let chatObserver = null;
let obsScheduled = false;
const STREAM_HIDE_THROTTLE_MS = 80;
let streamHideTimer = null;
let streamHidePending = null;
const dirtyObsIds = new Set();
let obsNeedFull = false;

function hookExt(eventName, cb, opts = {}) {
  try {
    const c = ctx();
    const ET = c.event_types || c.eventTypes || {};
    const es = c.eventSource;
    if (es && ET[eventName]) {
      if (opts && opts.makeLast && typeof es.makeLast === 'function') {
        es.makeLast(ET[eventName], cb);
      } else {
        es.on(ET[eventName], cb);
      }
      extHooked.push([ET[eventName], cb]);
    }
  } catch (e) {}
}

function unhookExtAll() {
  const c = ctx();
  const es = c.eventSource;
  for (const [ev, cb] of extHooked) {
    try {
      if (es && typeof es.removeListener === 'function') es.removeListener(ev, cb);
      else if (es && typeof es.off === 'function') es.off(ev, cb);
    } catch (e) {}
  }
  extHooked.length = 0;
}

/* 层 3：强化事件时序（makeLast + GENERATION_STOPPED + 延迟复核覆盖节流与淡入帧） */
function bindDisplayHooks() {
  unhookExtAll();

  const onMsg = (mesId) => {
    if (mesId != null) hideOneMessageDisplay(mesId, { streaming: false });
    else hideAllRenderedMessages();
  };
  const clearStreamThrottle = () => {
    if (streamHideTimer) {
      try { clearTimeout(streamHideTimer); } catch (e) {}
      streamHideTimer = null;
    }
    streamHidePending = null;
  };
  const onFinalMsg = (mesId) => {
    isStreamingNow = false;
    clearStreamThrottle();
    onMsg(mesId);
    scheduleHidePass(mesId, [60, 250]);
  };
  const onGenEnd = () => {
    isStreamingNow = false;
    clearStreamThrottle();
    hideAllRenderedMessages();
    scheduleHidePass(null, [60, 250]);
  };
  const onChat = () => {
    isStreamingNow = false;
    clearStreamThrottle();
    try { syncFloatingBallBadge(false, ''); } catch (e) {}
    ensureMessageFormatterHook();
    clearLegacyRuleSlots();
    hideAllRenderedMessages();
    try { syncPlotQuickBar(); } catch (e) {}
    refreshSettingsDrawer();
  };
  const onStream = (streamedText) => {
    isStreamingNow = true;
    const c = ctx();
    const arr = (c && Array.isArray(c.chat)) ? c.chat : [];
    if (!arr.length) return;
    const mid = arr.length - 1;
    const hasStr = (typeof streamedText === 'string' && streamedText);
    const probeText = hasStr ? streamedText : String((arr[mid] && arr[mid].mes) || '');
    if (!WE_OPEN_RE.test(probeText)) return;
    streamHidePending = { mid, overrideMes: hasStr ? streamedText : null };
    if (streamHideTimer) return;
    streamHideTimer = setTimeout(() => {
      streamHideTimer = null;
      const p = streamHidePending;
      streamHidePending = null;
      if (!p || !extActive || !isBuiltinHideOn()) return;
      hideOneMessageDisplay(p.mid, { streaming: true, overrideMes: p.overrideMes });
    }, STREAM_HIDE_THROTTLE_MS);
  };

  hookExt('CHARACTER_MESSAGE_RENDERED', onFinalMsg, { makeLast: true });
  hookExt('MESSAGE_UPDATED', onMsg, { makeLast: true });
  hookExt('MESSAGE_EDITED', onMsg);
  hookExt('MESSAGE_SWIPED', onMsg);
  hookExt('MESSAGE_RECEIVED', onFinalMsg);
  hookExt('GENERATION_ENDED', onGenEnd);
  hookExt('GENERATION_STOPPED', onGenEnd);
  hookExt('CHAT_CHANGED', onChat);
  hookExt('CHAT_LOADED', onChat);
  hookExt('MORE_MESSAGES_LOADED', () => hideAllRenderedMessages());
  hookExt('STREAM_TOKEN_RECEIVED', onStream);
  hookExt('WORLDINFO_ENTRIES_LOADED', handleWorldInfoEntriesLoaded);
  hookExt('APP_READY', () => {
    ensureMessageFormatterHook();
    if (extActive && readSettings().builtinWorldInfo) syncRulesRuntime({ reason: 'app_ready' });
    /* v6.5.0：APP_READY 时抽屉/观察器可能因 DOM 未就绪挂不上 → 延迟重试（最多 5 次，间隔 300ms） */
    let retries = 5;
    const retryMount = () => {
      if (!extActive) return;
      try { mountSettingsDrawer(); } catch (e) {}
      try { syncPlotQuickBar(); } catch (e) {}
      try { syncFloatingBall(); } catch (e) {}
      try { startChatObserver(); } catch (e) {}
      if (retries-- > 0) setTimeout(retryMount, 300);
    };
    setTimeout(retryMount, 300);
  });
  hookExt('WORLDINFO_SETTINGS_UPDATED', () => {
    if (extActive) refreshSettingsDrawer();
  });
  hookExt('WORLDINFO_UPDATED', (name) => {
    if (extActive && name === RULES_BOOK_NAME) refreshSettingsDrawer();
  });

  startChatObserver();
}

function stopChatObserver() {
  if (chatObserver) {
    try { chatObserver.disconnect(); } catch (e) {}
    chatObserver = null;
  }
  obsScheduled = false;
  dirtyObsIds.clear();
  obsNeedFull = false;
}

function collectMesIdFromNode(node, chatEl) {
  if (!node) return null;
  const el = (node.nodeType === 1) ? node : node.parentElement;
  if (!el || el === chatEl) return null;
  if (typeof el.getAttribute === 'function') {
    const own = el.getAttribute('mesid');
    if (own != null && own !== '') return own;
  }
  if (typeof el.closest === 'function') {
    const mes = el.closest('.mes[mesid]');
    if (mes && typeof mes.getAttribute === 'function') {
      const id = mes.getAttribute('mesid');
      if (id != null && id !== '') return id;
    }
  }
  return null;
}

function startChatObserver() {
  stopChatObserver();
  const doc = getChatDocument();
  const MO = (typeof MutationObserver === 'function') ? MutationObserver : null;
  if (!doc || !MO) return;
  const chatEl = doc.getElementById('chat');
  if (!chatEl) return;

  chatObserver = new MO((records) => {
    if (!isBuiltinHideOn()) return;
    if (!isStreamingNow && Array.isArray(records) && records.length) {
      for (const rec of records) {
        if (!rec) continue;
        if (rec.type === 'childList' && rec.target === chatEl
          && (!rec.addedNodes || !rec.addedNodes.length)
          && rec.removedNodes && rec.removedNodes.length) {
          continue;
        }
        let matched = false;
        const tid = collectMesIdFromNode(rec.target, chatEl);
        if (tid != null) { dirtyObsIds.add(String(tid)); matched = true; }
        if (rec.addedNodes && rec.addedNodes.length) {
          for (const an of rec.addedNodes) {
            const aid = collectMesIdFromNode(an, chatEl);
            if (aid != null) { dirtyObsIds.add(String(aid)); matched = true; }
            else if (an && an.nodeType === 1 && typeof an.querySelectorAll === 'function') {
              const nested = an.querySelectorAll('.mes[mesid]');
              if (nested && nested.length) {
                for (const mEl of nested) {
                  const nid = mEl.getAttribute && mEl.getAttribute('mesid');
                  if (nid != null && nid !== '') { dirtyObsIds.add(String(nid)); matched = true; }
                }
              }
            }
          }
        }
        if (!matched) obsNeedFull = true;
      }
    } else if (!isStreamingNow) {
      obsNeedFull = true;
    }
    if (!isStreamingNow && !obsNeedFull && !dirtyObsIds.size) return;
    if (obsScheduled) return;
    obsScheduled = true;
    setTimeout(() => {
      obsScheduled = false;
      const needFull = obsNeedFull;
      const ids = Array.from(dirtyObsIds);
      dirtyObsIds.clear();
      obsNeedFull = false;
      if (!extActive || !isBuiltinHideOn()) return;
      /* v6.5.0：流式生成时只节流处理末条消息（避免每个 token 都全量扫全部楼层 DOM） */
      const c = ctx();
      const arr = (c && Array.isArray(c.chat)) ? c.chat : [];
      if (isStreamingNow && arr.length) {
        hideOneMessageDisplay(arr.length - 1, { streaming: true });
        return;
      }
      if (needFull) {
        hideAllRenderedMessages();
        return;
      }
      if (!ids.length) return;
      for (const id of ids) {
        const num = Number(id);
        hideOneMessageDisplay(Number.isFinite(num) ? num : id, { streaming: false });
      }
    }, 30);
  });
  try {
    chatObserver.observe(chatEl, { childList: true, subtree: true });
  } catch (e) { stopChatObserver(); }
}

/* ---------- 6. 模块热启停 ---------- */

function syncModules() {
  const s = readSettings();
  syncHideFlag();

  if (s.enableWorldBase && !editorHandle) {
    try { editorHandle = bootEditor() || null; }
    catch (e) { warn('启动世界基底编辑器失败', e); }
  } else if (!s.enableWorldBase && editorHandle) {
    try { editorHandle.teardown(); } catch (e) {}
    editorHandle = null;
  }

  syncRulesRuntime({ reason: 'sync_modules' });
  syncPlotQuickBar();
  syncFloatingBall();
  if (isBuiltinHideOn()) hideAllRenderedMessages();
  else restoreRenderedMessages();
  refreshSettingsDrawer();
}

const PLOT_QR_BAR_ID = 'sjda-plot-qr-bar';
const INPUT_QR_GROUP_ID = 'sjda-input-qr-group';
let qrObserver = null;
let qrObserverHost = null;
let qrSyncTimer = null;
let qrSyncBusy = false;

function isElVisibleForQr(el) {
  if (!el) return false;
  if (el.hidden) return false;
  if (typeof el.getAttribute === 'function') {
    if (el.getAttribute('hidden') !== null) return false;
    if (el.getAttribute('aria-hidden') === 'true') return false;
  }
  if (el.classList && typeof el.classList.contains === 'function') {
    if (el.classList.contains('displayNone') || el.classList.contains('hidden')) return false;
  }
  if (el.style) {
    if (el.style.display === 'none' || el.style.visibility === 'hidden') return false;
  }
  try {
    const view = (el.ownerDocument && el.ownerDocument.defaultView) || (typeof window !== 'undefined' ? window : null);
    if (view && typeof view.getComputedStyle === 'function') {
      const cs = view.getComputedStyle(el);
      if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return false;
    }
  } catch (e) {}
  return true;
}

function findQrMountTarget(doc) {
  const qrBar = doc.getElementById('qr--bar');
  if (!qrBar || !isElVisibleForQr(qrBar)) return null;
  if (typeof qrBar.querySelectorAll === 'function') {
    const lists = qrBar.querySelectorAll('.qr--buttons');
    for (let i = lists.length - 1; i >= 0; i--) {
      if (isElVisibleForQr(lists[i])) return lists[i];
    }
  }
  return qrBar;
}

function tagButtonsHtml() {
  return '<button type="button" class="qr--button menu_button interactable sjda-plot-qr-btn" data-sjda-insert-tag="plot" data-sjda-insert-plot="1" title="插入【剧情：…】走向标记（支持多行，有选区时一键包裹）">【剧情】</button>'
    + '<button type="button" class="qr--button menu_button interactable sjda-plot-qr-btn" data-sjda-insert-tag="setting" title="插入【设定：…】作者钦定设定（支持多行，直通副 API 入库，有选区时一键包裹）">【设定】</button>';
}

function bindTagGroupClick(container, doc) {
  container.addEventListener('click', (ev) => {
    const btn = ev.target && ev.target.closest ? ev.target.closest('[data-sjda-insert-tag]') : null;
    if (!btn) return;
    if (typeof ev.preventDefault === 'function') ev.preventDefault();
    const ta = doc.getElementById('send_textarea');
    if (!ta) return;
    const kind = btn.getAttribute('data-sjda-insert-tag');
    const label = kind === 'setting' ? '设定' : '剧情';
    const res = insertInputTagAtSelection(ta.value, ta.selectionStart, ta.selectionEnd, label);
    ta.value = res.value;
    if (typeof ta.focus === 'function') {
      try { ta.focus(); } catch (e) {}
    }
    if (typeof ta.setSelectionRange === 'function') {
      try { ta.setSelectionRange(res.start, res.end); } catch (e) {}
    }
    if (typeof ta.dispatchEvent === 'function') {
      const Ev = (doc.defaultView && doc.defaultView.Event)
        ? doc.defaultView.Event
        : ((typeof window !== 'undefined' && window.Event)
          ? window.Event
          : (typeof Event === 'function' ? Event : null));
      if (Ev) {
        try { ta.dispatchEvent(new Ev('input', { bubbles: true })); } catch (e) {}
      }
    }
  });
}

function stopQrObserver() {
  if (qrSyncTimer != null) {
    try { clearTimeout(qrSyncTimer); } catch (e) {}
    qrSyncTimer = null;
  }
  if (qrObserver) {
    try { qrObserver.disconnect(); } catch (e) {}
    qrObserver = null;
  }
  qrObserverHost = null;
}

function scheduleQrResync() {
  if (qrSyncTimer != null || !extActive) return;
  qrSyncTimer = setTimeout(() => {
    qrSyncTimer = null;
    if (!extActive || qrSyncBusy) return;
    const s = readSettings();
    if (!s.enableWorldBase || !s.plotQuickBtn) {
      removePlotQuickBar();
      return;
    }
    mountPlotQuickBar();
  }, 0);
}

function ensureQrObserver(doc) {
  const host = doc.getElementById('form_sheld') || doc.body;
  if (!host) return;
  if (qrObserver && qrObserverHost === host) return;
  stopQrObserver();
  const MO = (doc.defaultView && doc.defaultView.MutationObserver)
    || (typeof MutationObserver === 'function' ? MutationObserver : null);
  if (!MO) return;
  try {
    qrObserver = new MO((records) => {
      if (!extActive || qrSyncBusy) return;
      const nonQr = doc.getElementById('nonQRFormItems');
      if (nonQr && Array.isArray(records) && records.length > 0) {
        const allInsideNonQr = records.every((rec) => {
          const t = rec && rec.target;
          return t && (t === nonQr || (typeof nonQr.contains === 'function' && nonQr.contains(t)));
        });
        if (allInsideNonQr) return;
      }
      scheduleQrResync();
    });
    qrObserver.observe(host, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style', 'class', 'hidden', 'aria-hidden'],
    });
    qrObserverHost = host;
  } catch (e) {
    qrObserver = null;
    qrObserverHost = null;
  }
}

function mountPlotQuickBar() {
  const doc = getChatDocument();
  if (!doc) return false;
  if (qrSyncBusy) return false;
  qrSyncBusy = true;
  try {
    const inlineTarget = findQrMountTarget(doc);
    if (inlineTarget) {
      const oldFallback = doc.getElementById(PLOT_QR_BAR_ID);
      if (oldFallback && typeof oldFallback.remove === 'function') oldFallback.remove();
      const existing = doc.getElementById(INPUT_QR_GROUP_ID);
      if (existing && existing.parentNode === inlineTarget) {
        ensureQrObserver(doc);
        return true;
      }
      if (existing && typeof existing.remove === 'function') existing.remove();
      const group = doc.createElement('div');
      group.id = INPUT_QR_GROUP_ID;
      group.className = 'sjda-input-qr-group';
      group.innerHTML = tagButtonsHtml();
      bindTagGroupClick(group, doc);
      inlineTarget.appendChild(group);
      ensureQrObserver(doc);
      return true;
    }

    const oldGroup = doc.getElementById(INPUT_QR_GROUP_ID);
    if (oldGroup && typeof oldGroup.remove === 'function') oldGroup.remove();
    if (doc.getElementById(PLOT_QR_BAR_ID)) {
      ensureQrObserver(doc);
      return true;
    }
    const formSheld = doc.getElementById('form_sheld');
    const nonQr = doc.getElementById('nonQRFormItems');
    const sendForm = doc.getElementById('send_form');
    let host = null;
    let before = null;
    if (formSheld && nonQr && nonQr.parentNode === formSheld) {
      host = formSheld;
      before = nonQr;
    } else if (sendForm && sendForm.parentNode) {
      host = sendForm.parentNode;
      before = sendForm;
    } else if (formSheld) {
      host = formSheld;
      before = null;
    }
    if (!host) return false;

    const bar = doc.createElement('div');
    bar.id = PLOT_QR_BAR_ID;
    bar.className = 'flex-container';
    bar.innerHTML = tagButtonsHtml();
    bindTagGroupClick(bar, doc);
    if (before && typeof host.insertBefore === 'function') host.insertBefore(bar, before);
    else host.appendChild(bar);
    ensureQrObserver(doc);
    return true;
  } finally {
    qrSyncBusy = false;
  }
}

function removePlotQuickBar() {
  stopQrObserver();
  const doc = getChatDocument();
  if (!doc) return;
  const group = doc.getElementById(INPUT_QR_GROUP_ID);
  if (group && typeof group.remove === 'function') group.remove();
  const bar = doc.getElementById(PLOT_QR_BAR_ID);
  if (bar && typeof bar.remove === 'function') bar.remove();
}

function syncPlotQuickBar() {
  if (!extActive) { removePlotQuickBar(); return false; }
  const s = readSettings();
  if (s.enableWorldBase && s.plotQuickBtn) return mountPlotQuickBar();
  removePlotQuickBar();
  return false;
}

/* ---------- 6b. 可拖拽贴边悬浮球入口（v6.11.0）---------- */

const FLOATING_BALL_ID = 'sjda-fab';
const FAB_POS_KEY = 'sjda_fab_pos';
const FAB_DEFAULT_POS = Object.freeze({ side: 'right', yRatio: 0.72 });
let fabCleanup = null;

function fabBounds(vh, size) {
  const safeH = Math.max(size + 16, Number(vh) || 0);
  const topMin = safeH <= 160 ? 8 : 56;
  const bottomPad = safeH <= 160 ? 8 : 76;
  const maxY = Math.max(topMin, safeH - size - bottomPad);
  return { topMin, maxY };
}

export function clampFloatingBallPos(x, y, vw, vh, size = 44) {
  const s = (typeof size === 'number' && Number.isFinite(size) && size > 0) ? size : 44;
  const W = (typeof vw === 'number' && Number.isFinite(vw) && vw > 0) ? vw : 1280;
  const H = (typeof vh === 'number' && Number.isFinite(vh) && vh > 0) ? vh : 720;
  const edge = 10;
  const rawX = Number.isFinite(x) ? x : (W - s - edge);
  const rawY = Number.isFinite(y) ? y : (H * FAB_DEFAULT_POS.yRatio);
  const side = (rawX + s / 2 < W / 2) ? 'left' : 'right';
  const snapX = side === 'left' ? edge : Math.max(edge, W - s - edge);
  const { topMin, maxY } = fabBounds(H, s);
  const clampedY = Math.max(topMin, Math.min(maxY, Math.round(rawY)));
  const span = Math.max(1, maxY - topMin);
  const yRatio = Math.max(0, Math.min(1, (clampedY - topMin) / span));
  return { x: snapX, y: clampedY, side, yRatio };
}

function readFabPos() {
  try {
    const ls = typeof localStorage !== 'undefined' ? localStorage : null;
    if (!ls || typeof ls.getItem !== 'function') return { ...FAB_DEFAULT_POS };
    const raw = ls.getItem(FAB_POS_KEY);
    if (!raw) return { ...FAB_DEFAULT_POS };
    const o = JSON.parse(raw);
    if (!o || typeof o !== 'object') return { ...FAB_DEFAULT_POS };
    const side = o.side === 'left' ? 'left' : 'right';
    const r = Number(o.yRatio);
    const yRatio = Number.isFinite(r) ? Math.max(0, Math.min(1, r)) : FAB_DEFAULT_POS.yRatio;
    return { side, yRatio };
  } catch (e) { return { ...FAB_DEFAULT_POS }; }
}

function writeFabPos(pos) {
  try {
    const ls = typeof localStorage !== 'undefined' ? localStorage : null;
    if (!ls || typeof ls.setItem !== 'function') return;
    ls.setItem(FAB_POS_KEY, JSON.stringify({ side: pos.side, yRatio: pos.yRatio }));
  } catch (e) {}
}

function fabHostWin() {
  const doc = getChatDocument();
  if (doc && doc.defaultView) return doc.defaultView;
  return typeof window !== 'undefined' ? window : globalThis;
}

function fabViewport() {
  const w = fabHostWin();
  const vw = (w && typeof w.innerWidth === 'number' && w.innerWidth > 0) ? w.innerWidth : 1280;
  const vh = (w && typeof w.innerHeight === 'number' && w.innerHeight > 0) ? w.innerHeight : 720;
  return { vw, vh, size: vw <= 640 ? 42 : 44 };
}

function applyFabPosFromSaved(btn, saved) {
  const { vw, vh, size } = fabViewport();
  const { topMin, maxY } = fabBounds(vh, size);
  const y = topMin + (maxY - topMin) * (Number.isFinite(saved.yRatio) ? saved.yRatio : FAB_DEFAULT_POS.yRatio);
  const x = saved.side === 'left' ? 10 : Math.max(10, vw - size - 10);
  const pos = clampFloatingBallPos(x, y, vw, vh, size);
  if (btn.style) {
    btn.style.left = pos.x + 'px';
    btn.style.top = pos.y + 'px';
    btn.style.right = 'auto';
    btn.style.bottom = 'auto';
  }
  return pos;
}

function mountFloatingBall() {
  const doc = getChatDocument();
  if (!doc || !doc.body) return false;
  if (doc.getElementById(FLOATING_BALL_ID)) return true;
  if (typeof fabCleanup === 'function') {
    try { fabCleanup(); } catch (e) {}
    fabCleanup = null;
  }

  const btn = doc.createElement('button');
  btn.id = FLOATING_BALL_ID;
  btn.type = 'button';
  btn.className = 'sjda-fab';
  btn.setAttribute('data-sjda-fab', '1');
  btn.setAttribute('aria-label', '打开世界基底面板');
  btn.setAttribute('title', '打开世界基底（自动）面板（可拖拽贴边）');
  btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<circle cx="12" cy="12" r="9"></circle>'
    + '<path d="M3.6 9h16.8"></path><path d="M3.6 15h16.8"></path>'
    + '<path d="M12 3a13.5 13.5 0 0 1 0 18"></path><path d="M12 3a13.5 13.5 0 0 0 0 18"></path>'
    + '</svg>';

  let curSaved = readFabPos();
  applyFabPosFromSaved(btn, curSaved);

  let drag = null;
  let suppressClickUntil = 0;
  let resizeTimer = null;

  const onPointerDown = (ev) => {
    if (ev && ev.button != null && ev.button !== 0 && ev.pointerType === 'mouse') return;
    const { vw, vh, size } = fabViewport();
    const curLeft = parseFloat(btn.style && btn.style.left) || (vw - size - 10);
    const curTop = parseFloat(btn.style && btn.style.top) || Math.round(vh * FAB_DEFAULT_POS.yRatio);
    drag = {
      id: ev && ev.pointerId != null ? ev.pointerId : null,
      startX: ev ? Number(ev.clientX) || 0 : 0,
      startY: ev ? Number(ev.clientY) || 0 : 0,
      origX: curLeft,
      origY: curTop,
      moved: false,
    };
    if (drag.id != null && typeof btn.setPointerCapture === 'function') {
      try { btn.setPointerCapture(drag.id); } catch (e) {}
    }
  };

  const onPointerMove = (ev) => {
    if (!drag) return;
    if (drag.id != null && ev && ev.pointerId != null && ev.pointerId !== drag.id) return;
    const dx = (Number(ev && ev.clientX) || 0) - drag.startX;
    const dy = (Number(ev && ev.clientY) || 0) - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    drag.moved = true;
    if (btn.classList && typeof btn.classList.add === 'function') btn.classList.add('is-dragging');
    const { vw, vh, size } = fabViewport();
    const nx = Math.max(4, Math.min(vw - size - 4, drag.origX + dx));
    const ny = Math.max(4, Math.min(vh - size - 4, drag.origY + dy));
    if (btn.style) {
      btn.style.left = Math.round(nx) + 'px';
      btn.style.top = Math.round(ny) + 'px';
    }
  };

  const onPointerUp = (ev) => {
    if (!drag) return;
    if (drag.id != null && ev && ev.pointerId != null && ev.pointerId !== drag.id) return;
    const wasMoved = drag.moved;
    const pid = drag.id;
    drag = null;
    if (pid != null && typeof btn.releasePointerCapture === 'function') {
      try { btn.releasePointerCapture(pid); } catch (e) {}
    }
    if (btn.classList && typeof btn.classList.remove === 'function') btn.classList.remove('is-dragging');
    if (wasMoved) {
      const { vw, vh, size } = fabViewport();
      const curLeft = parseFloat(btn.style && btn.style.left) || 0;
      const curTop = parseFloat(btn.style && btn.style.top) || 0;
      const snapped = clampFloatingBallPos(curLeft, curTop, vw, vh, size);
      if (btn.style) {
        btn.style.left = snapped.x + 'px';
        btn.style.top = snapped.y + 'px';
      }
      curSaved = { side: snapped.side, yRatio: snapped.yRatio };
      writeFabPos(curSaved);
      suppressClickUntil = Date.now() + 400;
    }
  };

  const onClick = (ev) => {
    if (Date.now() < suppressClickUntil) {
      if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
      return;
    }
    if (!editorHandle) {
      const s = readSettings();
      s.enableWorldBase = true;
      saveSettings();
      syncModules();
    }
    if (editorHandle && typeof editorHandle.openPanel === 'function') {
      editorHandle.openPanel();
    }
  };

  const w = fabHostWin();
  const onResize = () => {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resizeTimer = null;
      if (btn.parentNode) applyFabPosFromSaved(btn, curSaved);
    }, 120);
  };

  if (typeof btn.addEventListener === 'function') {
    btn.addEventListener('pointerdown', onPointerDown);
    btn.addEventListener('click', onClick);
  }
  if (w && typeof w.addEventListener === 'function') {
    w.addEventListener('pointermove', onPointerMove);
    w.addEventListener('pointerup', onPointerUp);
    w.addEventListener('pointercancel', onPointerUp);
    w.addEventListener('resize', onResize);
  }

  fabCleanup = () => {
    if (resizeTimer) { clearTimeout(resizeTimer); resizeTimer = null; }
    if (typeof btn.removeEventListener === 'function') {
      btn.removeEventListener('pointerdown', onPointerDown);
      btn.removeEventListener('click', onClick);
    }
    if (w && typeof w.removeEventListener === 'function') {
      w.removeEventListener('pointermove', onPointerMove);
      w.removeEventListener('pointerup', onPointerUp);
      w.removeEventListener('pointercancel', onPointerUp);
      w.removeEventListener('resize', onResize);
    }
    if (typeof btn.remove === 'function') btn.remove();
  };

  doc.body.appendChild(btn);
  try { syncFloatingBallBadge(fabBadgeState.hasErr, fabBadgeState.tip); } catch (e) {}
  return true;
}

const FAB_DEFAULT_TITLE = '打开世界基底（自动）面板（可拖拽贴边）';
let fabBadgeState = { hasErr: false, tip: '' };
export function syncFloatingBallBadge(hasErr, tip) {
  const err = !!hasErr;
  const rawTip = err ? String(tip || '').replace(/\s+/g, ' ').trim().slice(0, 80) : '';
  fabBadgeState = { hasErr: err, tip: rawTip };
  const doc = getChatDocument();
  if (!doc || typeof doc.getElementById !== 'function') return false;
  const btn = doc.getElementById(FLOATING_BALL_ID);
  if (!btn) return false;
  if (btn.classList && typeof btn.classList.toggle === 'function') {
    btn.classList.toggle('has-err', err);
  }
  const nextTitle = err
    ? (FAB_DEFAULT_TITLE + '｜副 API 最近执行失败' + (rawTip ? '：' + rawTip : ''))
    : FAB_DEFAULT_TITLE;
  if (typeof btn.setAttribute === 'function') btn.setAttribute('title', nextTitle);
  else btn.title = nextTitle;
  return err;
}

function removeFloatingBall() {
  if (typeof fabCleanup === 'function') {
    try { fabCleanup(); } catch (e) {}
    fabCleanup = null;
  }
  const doc = getChatDocument();
  if (!doc) return;
  const btn = doc.getElementById(FLOATING_BALL_ID);
  if (btn && typeof btn.remove === 'function') btn.remove();
}

function syncFloatingBall() {
  if (!extActive) { removeFloatingBall(); return false; }
  const s = readSettings();
  if (s.enableWorldBase && s.floatingBall) return mountFloatingBall();
  removeFloatingBall();
  return false;
}

/* ---------- 7. ST 原生扩展设置抽屉 ---------- */

function downloadRulesWorldbook() {
  const json = buildRulesWorldbookJson();
  const filename = '世界基底-自动-世界书.json';
  const doc = getChatDocument();
  const win = typeof window !== 'undefined' ? window : globalThis;
  const URLApi = (win && win.URL) || (typeof URL !== 'undefined' ? URL : null);
  if (doc && typeof Blob === 'function' && URLApi && typeof URLApi.createObjectURL === 'function') {
    try {
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URLApi.createObjectURL(blob);
      const a = doc.createElement('a');
      a.href = url;
      a.download = filename;
      a.style.display = 'none';
      doc.body.appendChild(a);
      a.click();
      setTimeout(() => {
        try { a.remove(); } catch (e) {}
        try { URLApi.revokeObjectURL(url); } catch (e) {}
      }, 200);
      const t = getToastr();
      try { if (t && typeof t.success === 'function') t.success('已导出「' + filename + '」，导入酒馆世界书并勾选启用即可（建议同时取消勾选「内置 3 条常驻规则」以免重复）。'); } catch (e) {}
      return true;
    } catch (e) {
      warn('下载世界书 JSON 失败，尝试复制剪贴板', e);
    }
  }
  try {
    if (win && win.navigator && win.navigator.clipboard && typeof win.navigator.clipboard.writeText === 'function') {
      win.navigator.clipboard.writeText(json);
      const t = getToastr();
      try { if (t && typeof t.info === 'function') t.info('已将规则世界书 JSON 复制到剪贴板。'); } catch (e) {}
      return true;
    }
  } catch (e) {}
  warn('当前环境不支持下载或复制剪贴板，请直接导入仓库内的 books/世界基底-自动-世界书.json');
  return false;
}

function mountSettingsDrawer() {
  const doc = getChatDocument();
  if (!doc) return;
  const host = doc.getElementById('extensions_settings2') || doc.getElementById('extensions_settings');
  if (!host) return;

  let root = doc.getElementById(SETTINGS_DOM_ID);
  if (!root) {
    root = doc.createElement('div');
    root.id = SETTINGS_DOM_ID;
    root.className = 'extension_container';
    root.innerHTML = [
      '<div class="inline-drawer">',
      '  <div class="inline-drawer-toggle inline-drawer-header">',
      '    <b>世界基底（自动）</b>',
      '    <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>',
      '  </div>',
      '  <div class="inline-drawer-content">',
      '    <div class="sjda-exts-meta" data-sjda-exts-status></div>',
      '    <div class="sjda-exts-meta" data-sjda-exts-diag></div>',
      '    <div class="sjda-exts-actions">',
      '      <button type="button" class="menu_button" data-sjda-exts-open="editor">打开世界基底面板</button>',
      '      <button type="button" class="menu_button" data-sjda-exts-sync-wb="1" style="display:none">立即同步规则世界书</button>',
      '      <button type="button" class="menu_button" data-sjda-exts-export-wb="1">导出规则世界书 JSON</button>',
      '    </div>',
      '    <label class="sjda-exts-row"><input type="checkbox" data-sjda-exts-opt="enableWorldBase">',
      '      <span><b>启用世界基底（自动）</b><span class="sjda-exts-sub">设定面板、触发分流注入、设定方向与 &lt;world_edit&gt; 自动维护</span></span></label>',
      '    <label class="sjda-exts-row"><input type="checkbox" data-sjda-exts-opt="builtinWorldInfo">',
      '      <span><b>内置 ' + BUILTIN_RULES.length + ' 条常驻规则（原生世界书引擎注入）</b><span class="sjda-exts-sub">ST 1.14+ 通过 WORLDINFO_ENTRIES_LOADED 纯内存注入（Before Char + @D depth 1，零文件不占下拉框，共 ' + RULES_TOTAL_CHARS + ' 字）；旧版 ST 自动回退同步全局世界书</span></span></label>',
      '    <label class="sjda-exts-row"><input type="checkbox" data-sjda-exts-opt="builtinHide">',
      '      <span><b>内置隐藏 &lt;world_edit&gt;</b><span class="sjda-exts-sub">聊天显示与历史提示词双隐藏，无需手动挂载全局正则</span></span></label>',
      '    <label class="sjda-exts-row"><input type="checkbox" data-sjda-exts-opt="plotQuickBtn">',
      '      <span><b>显示输入框【剧情】【设定】快捷按钮</b><span class="sjda-exts-sub">优先融入原生快速回复栏（#qr--bar）同排；隐藏或缺失时降级为独立条。无选区插入对应标记，有选区一键包裹</span></span></label>',
      '    <label class="sjda-exts-row"><input type="checkbox" data-sjda-exts-opt="stripOldPlotTags">',
      '      <span><b>自动剥离历史用户楼层的【剧情/设定】标记</b><span class="sjda-exts-sub">发请求时浅克隆去掉更早用户楼层的旧标记（【设定：…】仅在对应 AI 楼层已成功入库后才剥离防丢），绝不改原聊天记录</span></span></label>',
      '    <label class="sjda-exts-row"><input type="checkbox" data-sjda-exts-opt="floatingBall">',
      '      <span><b>显示页面入口悬浮球</b><span class="sjda-exts-sub">在页面边缘显示可拖拽贴边的悬浮球，一键打开世界基底面板（保留魔棒菜单入口）</span></span></label>',
      '    <div class="sjda-exts-warn" data-sjda-exts-warn style="display:none"></div>',
      '  </div>',
      '</div>',
    ].join('\n');

    root.addEventListener('click', (ev) => {
      const syncBtn = ev.target && ev.target.closest ? ev.target.closest('[data-sjda-exts-sync-wb]') : null;
      if (syncBtn) {
        syncManagedWorldbook({ force: true, reason: 'manual_button' }).then((st) => {
          const t = getToastr();
          if (!t) return;
          if (st && (st.status === 'synced' || st.status === 'disabled_both')) {
            if (typeof t.success === 'function') {
              t.success(st.status === 'synced'
                ? '已同步并启用规则世界书「' + RULES_BOOK_NAME + '」。'
                : '已同步规则世界书「' + RULES_BOOK_NAME + '」（规则开关已停用，已取消勾选）。');
            }
          } else if (st && st.message && typeof t.warning === 'function') {
            t.warning(st.message);
          }
        });
        return;
      }
      const exportBtn = ev.target && ev.target.closest ? ev.target.closest('[data-sjda-exts-export-wb]') : null;
      if (exportBtn) {
        downloadRulesWorldbook();
        return;
      }
      const btn = ev.target && ev.target.closest ? ev.target.closest('[data-sjda-exts-open]') : null;
      if (!btn) return;
      const which = btn.getAttribute('data-sjda-exts-open');
      if (which === 'editor') {
        if (!editorHandle) {
          const s = readSettings();
          s.enableWorldBase = true;
          saveSettings();
          syncModules();
        }
        if (editorHandle && typeof editorHandle.openPanel === 'function') editorHandle.openPanel();
      }
    });

    root.addEventListener('change', (ev) => {
      const inp = ev.target && ev.target.closest ? ev.target.closest('[data-sjda-exts-opt]') : null;
      if (!inp) return;
      const key = inp.getAttribute('data-sjda-exts-opt');
      if (!(key in DEFAULT_SETTINGS)) return;
      const s = readSettings();
      s[key] = !!inp.checked;
      saveSettings();
      syncModules();
    });

    host.appendChild(root);
  }
  refreshSettingsDrawer();
}

function refreshSettingsDrawer() {
  const doc = getChatDocument();
  if (!doc) return;
  const root = doc.getElementById(SETTINGS_DOM_ID);
  if (!root) return;
  const s = readSettings();
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    const inp = root.querySelector('[data-sjda-exts-opt="' + key + '"]');
    if (inp) inp.checked = !!s[key];
  }
  const syncBtn = root.querySelector('[data-sjda-exts-sync-wb]');
  if (syncBtn && syncBtn.style) {
    syncBtn.style.display = (rulesMode === 'worldbook_fallback') ? '' : 'none';
  }
  const selected = isGlobalWorldbookSelected(RULES_BOOK_NAME);
  const statusEl = root.querySelector('[data-sjda-exts-status]');
  if (statusEl) {
    const ev = editorHandle ? ('v' + editorHandle.version) : '已停用';
    if (rulesMode === 'memory') {
      let label;
      if (!s.builtinWorldInfo) label = '已关闭（手动管理）';
      else if (!(s.enableWorldBase)) label = '已按开关停用';
      else if (memRulesState.skippedDuplicate || selected) label = '检测到同名世界书（已避重）';
      else label = '内存内置 ' + buildMemoryWorldInfoEntries(s).length + ' 条（零文件）';
      statusEl.textContent = '原生扩展（纯内存世界书）｜编辑器 ' + ev + ' ｜规则：' + label;
    } else {
      let wbLabel;
      if (wbSyncState.status === 'api_unavailable') wbLabel = '需手动导入';
      else if (wbSyncState.status === 'select_failed') wbLabel = '已写入但未勾选';
      else if (wbSyncState.status === 'error') wbLabel = '同步失败';
      else if (!(s.enableWorldBase)) wbLabel = '已按开关停用';
      else if (selected) wbLabel = '已启用';
      else wbLabel = '未勾选';
      statusEl.textContent = '原生扩展（兼容回退·全局世界书）｜编辑器 ' + ev + ' ｜规则世界书：' + wbLabel;
    }
  }
  const warnEl = root.querySelector('[data-sjda-exts-warn]');
  if (warnEl) {
    const conflicts = detectConflictingWorldbooks();
    if (rulesMode === 'memory') {
      if (conflicts.length) {
        warnEl.style.display = '';
        warnEl.textContent = '提示：检测到旧世界书「' + conflicts.join('、') + '」仍处于勾选状态；建议取消勾选旧世界书以免重复注入。';
      } else if (s.builtinWorldInfo && (s.enableWorldBase) && selected) {
        warnEl.style.display = '';
        warnEl.textContent = '检测到全局世界书仍勾选了「' + RULES_BOOK_NAME + '」，当前已自动跳过内存重复注入；如需切回纯内存内置请取消勾选该世界书。';
      } else {
        warnEl.style.display = 'none';
        warnEl.textContent = '';
      }
    } else {
      if ((wbSyncState.status === 'api_unavailable' || wbSyncState.status === 'select_failed' || wbSyncState.status === 'error') && wbSyncState.message) {
        warnEl.style.display = '';
        warnEl.textContent = wbSyncState.message;
      } else if (conflicts.length) {
        warnEl.style.display = '';
        warnEl.textContent = '提示：检测到旧世界书「' + conflicts.join('、') + '」仍处于勾选状态；当前已改用统一的「' + RULES_BOOK_NAME + '」，建议取消勾选旧世界书以免重复注入。';
      } else if ((s.enableWorldBase) && !selected) {
        warnEl.style.display = '';
        warnEl.textContent = '提示：规则世界书「' + RULES_BOOK_NAME + '」当前未在酒馆世界书中勾选；可点「立即同步规则世界书」或手动勾选启用。';
      } else {
        warnEl.style.display = 'none';
        warnEl.textContent = '';
      }
    }
  }
  updateDiagLine();
}

function removeSettingsDrawer() {
  const doc = getChatDocument();
  if (!doc) return;
  const root = doc.getElementById(SETTINGS_DOM_ID);
  if (root && root.remove) root.remove();
}

/* ---------- 8. 生命周期钩子与启动 ---------- */

export function activate() {
  if (extActive) return;
  if (!getCtx()) {
    warn('拿不到 SillyTavern 上下文，跳过启动。');
    return;
  }
  extActive = true;
  syncHideFlag();
  cleanupLegacyHideRegex();
  ensureMessageFormatterHook();
  registerChatSurface();
  bindDisplayHooks();
  globalThis.__sjdaSyncFabBadge = syncFloatingBallBadge;
  syncModules();
  mountSettingsDrawer();
  globalThis.__sjdaExtApplyMode = applyMaintainModeRuntime;
  globalThis.__worldBaseAutoExt = {
    version: editorHandle ? editorHandle.version : EDITOR_VERSION,
    rulesMode: () => rulesMode,
    openEditor: () => editorHandle && editorHandle.openPanel(),
    applyMode: () => applyMaintainModeRuntime(),
    maintainMode: () => readMaintainMode(),
    syncWorldbook: () => syncManagedWorldbook({ force: true }),
    worldbookState: () => ({
      mode: rulesMode,
      ...wbSyncState,
      ...memRulesState,
      selected: isGlobalWorldbookSelected(RULES_BOOK_NAME),
    }),
    settings: () => ({ ...readSettings() }),
    teardown: teardownExtension,
  };
  log(rulesMode === 'memory'
    ? '原生扩展已就绪（纯内存世界书规则 + 内置隐藏 + 编辑器面板）。'
    : '原生扩展已就绪（兼容回退·全局世界书规则 + 内置隐藏 + 编辑器面板）。');
}

export function teardownExtension() {
  if (!extActive && !editorHandle) return Promise.resolve();
  const shouldUnselectFallback = rulesMode === 'worldbook_fallback' && !!readSettings().builtinWorldInfo;
  extActive = false;
  isStreamingNow = false;
  clearPendingHideTimers();
  wbSyncEpoch++;
  rulesMode = 'idle';
  memRulesState = { activeCount: 0, skippedDuplicate: false, autoUncheckedLegacy: false };
  /* v6.5.0：teardown 重置内部模块状态（内存注入条目 / 同步状态 / 钩子缓存 / 观察器 / 标志） */
  memInjectedEntries = [];
  wbSyncState = { status: 'idle', selected: false, written: false, message: '' };
  warnedApiUnavailable = false;
  hideDiag.hookHits = 0; hideDiag.last = null;
  stopChatObserver();
  globalThis.__sjdaExtBuiltinHide = false;
  fabBadgeState = { hasErr: false, tip: '' };
  try { syncFloatingBallBadge(false, ''); } catch (e) {}
  globalThis.__sjdaSyncFabBadge = null;
  unhookExtAll();
  clearLegacyRuleSlots();
  if (editorHandle) {
    try { editorHandle.teardown(); } catch (e) {}
    editorHandle = null;
  }
  restoreRenderedMessages();
  removePlotQuickBar();
  removeFloatingBall();
  removeSettingsDrawer();
  if (shouldUnselectFallback) {
    const unselectEpoch = wbSyncEpoch;
    const next = wbSyncChain.catch(() => {}).then(async () => {
      if (unselectEpoch !== wbSyncEpoch || extActive) return;
      try {
        await setGlobalWorldbookSelected(RULES_BOOK_NAME, false);
        wbSyncState = { ...wbSyncState, selected: isGlobalWorldbookSelected(RULES_BOOK_NAME) };
      } catch (e) {
        warn('停用时取消勾选规则世界书失败', e);
      }
    });
    wbSyncChain = next;
    log('原生扩展已卸载清理。');
    return next;
  }
  log('原生扩展已卸载清理。');
  return wbSyncChain;
}

export function onEnable() { activate(); }
export function onDisable() { return teardownExtension(); }
export function onDelete() { return teardownExtension(); }

/* 兼容未自动调用 hooks.activate 的 ST 版本：DOM 就绪后幂等启动 */
function autoBoot() {
  if (globalThis.__SJDA_EXT_NO_AUTOBOOT) return;
  if (typeof globalThis.$ === 'function') {
    globalThis.$(() => {
      if (!extActive && getCtx()) activate();
    });
  } else if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => { if (!extActive && getCtx()) activate(); }, { once: true });
    } else if (getCtx()) {
      activate();
    }
  }
}

autoBoot();
