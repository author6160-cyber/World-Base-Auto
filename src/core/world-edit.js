/* ============================================================
 * 世界基底（自动）v5.0.0 · 主 API <world_edit> 行协议引擎与设定方向构建器
 * ------------------------------------------------------------
 * 完整融合 v3.2.0 经真机验证的容错行协议、设定方向三形态（建设/修改/自动判断）
 * 与 v4 固定核心分类同义词归一、事件溯源、待确认闸门。
 * 纯函数实现，零 DOM 依赖。
 * ============================================================ */
import { HIGH_RISK_REASONS, LIMITS, OP_TYPES, USER_TOKEN } from './constants.js';
import {
  normalizeState,
  resolveCategoryByIdOrName,
  resolveEntityRef,
} from './schema.js';
import { applyOpToState } from './event-sourcing.js';

export const WE_TAG_ALIASES = 'world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑';

const WE_OPEN_TAG = `[<＜]\\s*(?:${WE_TAG_ALIASES})(?:\\s+[^<>＞]{0,40})?\\s*[>＞]`;
const WE_CLOSE_TAG = `[<＜]\\s*[\\/／]\\s*(?:${WE_TAG_ALIASES})\\s*[>＞]`;

export const WE_OPEN_RE = new RegExp(WE_OPEN_TAG, 'i');
const WE_CLOSE_RE = new RegExp(WE_CLOSE_TAG, 'i');
const WE_BLOCK_GLOBAL_RE = new RegExp(`${WE_OPEN_TAG}([\\s\\S]*?)${WE_CLOSE_TAG}`, 'gi');
const WE_FENCE_STRIP_RE = new RegExp(
  `(?:^|\\n)[ \\t]*\\\`{3}[a-zA-Z0-9_-]*[ \\t]*\\n?[ \\t]*${WE_OPEN_TAG}[\\s\\S]*?${WE_CLOSE_TAG}[ \\t]*\\n?[ \\t]*\\\`{3}[ \\t]*`,
  'gi'
);
const WE_STRIP_BLOCK_RE = new RegExp(
  `(^[ \\t]*|<\\/tableEdit>[ \\t]*)${WE_OPEN_TAG}[\\s\\S]*?${WE_CLOSE_TAG}[ \\t]*`,
  'gim'
);
const WE_STRIP_INLINE_RE = new RegExp(`${WE_OPEN_TAG}[\\s\\S]*?${WE_CLOSE_TAG}`, 'gi');
const WE_STREAM_TAIL_RE = new RegExp(
  `(^[ \\t]*|\\n[ \\t]*|<\\/tableEdit>[ \\t]*)${WE_OPEN_TAG}[\\s\\S]*$`,
  'i'
);

const USER_REF_ALIASES = new Set(['<user>', 'user', '__user__', '主角', '玩家', '玩家本人', '我']);

// 注意：刻意不包含「历史」，保留给档案分类 cat_history
const CHRONICLE_PREFIXES = new Set(['编年史', '事件', '大事记', '时间线', 'chronicle', 'event', 'timeline']);

const THREAD_KIND_MAP = Object.freeze({
  '伏笔': 'foreshadow',
  foreshadow: 'foreshadow',
  '线索': 'clue',
  clue: 'clue',
  '任务': 'quest',
  quest: 'quest',
  '谜团': 'mystery',
  '悬念': 'mystery',
  mystery: 'mystery',
});

const THREAD_STATUS_MAP = Object.freeze({
  '活跃': 'active',
  '进行中': 'active',
  '未解': 'active',
  '开启': 'active',
  active: 'active',
  '休眠': 'dormant',
  '暂停': 'dormant',
  '搁置': 'dormant',
  dormant: 'dormant',
  '已解': 'resolved',
  '已解决': 'resolved',
  '完成': 'resolved',
  '已完成': 'resolved',
  '完结': 'resolved',
  resolved: 'resolved',
  '已弃': 'abandoned',
  '放弃': 'abandoned',
  '作废': 'abandoned',
  '取消': 'abandoned',
  abandoned: 'abandoned',
});

/**
 * 从展示文本或发给模型的历史文本中剥离 <world_edit> 区块（含全角、中文别名与代码围栏）。
 * streaming=true 时连同末尾尚未闭合的开标签一并隐去，防流式输出闪现。
 */
export function stripWorldEdit(text, opts = {}) {
  const raw = String(text == null ? '' : text);
  if (!raw || !WE_OPEN_RE.test(raw)) return raw;
  let out = raw.replace(WE_FENCE_STRIP_RE, '');
  out = out.replace(WE_STRIP_BLOCK_RE, '$1');
  if (WE_OPEN_RE.test(out) && WE_CLOSE_RE.test(out)) {
    out = out.replace(WE_STRIP_INLINE_RE, '');
  }
  if (opts && opts.streaming) {
    out = out.replace(WE_STREAM_TAIL_RE, '$1');
  }
  if (out !== raw) {
    out = out
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/[ \t\r\n]+$/, '');
  }
  return out;
}

/**
 * 提取 AI 回复中的 <world_edit> 内容，并识别未闭合的疑似截断区块。
 */
export function extractWorldEditBlock(text) {
  const s = String(text == null ? '' : text);
  if (!s || !WE_OPEN_RE.test(s)) {
    return { found: false, content: '', truncated: false };
  }
  const chunks = [];
  let lastEnd = 0;
  WE_BLOCK_GLOBAL_RE.lastIndex = 0;
  let m;
  while ((m = WE_BLOCK_GLOBAL_RE.exec(s)) !== null) {
    chunks.push(String(m[1] || '').trim());
    lastEnd = m.index + m[0].length;
  }
  const tail = s.slice(lastEnd);
  const tailTruncated = WE_OPEN_RE.test(tail) && !WE_CLOSE_RE.test(tail);
  if (!chunks.length) {
    return { found: false, content: '', truncated: true };
  }
  return {
    found: true,
    content: chunks.filter(Boolean).join('\n'),
    truncated: tailTruncated,
  };
}

function weNormCatField(parts) {
  const arr = parts.slice();
  if (!arr.length) return arr;
  const head = String(arr[0] || '').trim();
  if (!head) return arr;
  const m = head.match(/^[\[【（(]\s*([^\]】）)]+?)\s*[\]】）)]\s*([\s\S]*)$/);
  if (!m) return arr;
  const cat = String(m[1] || '').trim();
  const rest = String(m[2] || '').trim();
  if (!cat) return arr;
  const out = [cat];
  if (rest) out.push(rest);
  for (let i = 1; i < arr.length; i++) out.push(arr[i]);
  return out;
}

function weParseRelText(s) {
  const out = [];
  const t = String(s == null ? '' : s).trim();
  if (!t) return out;
  for (const seg of t.split(/[、,，;；]/)) {
    const one = String(seg || '').replace(/[。.]+$/, '').trim();
    if (!one) continue;
    const m = one.match(/^(.+?)\s*[（(]\s*([^）)]*?)\s*[）)]$/)
      || one.match(/^(.+?)\s*[:：]\s*(.+)$/);
    if (m) {
      const name = String(m[1] || '').trim();
      const ab = String(m[2] || '').trim();
      if (name) out.push({ name, ab });
    } else {
      out.push({ name: one, ab: '' });
    }
  }
  return out;
}

function weSplitTitleBody(s) {
  const t = String(s == null ? '' : s).trim();
  if (!t) return ['', ''];
  const i = t.search(/[：:]/);
  if (i > 0 && i <= 12 && !/[，。；、]/.test(t.slice(0, i))) {
    const a = t.slice(0, i).trim();
    const b = t.slice(i + 1).trim();
    if (a && b) return [a, b];
  }
  const m = t.match(/^(.{1,12}?)(?:\s+|[，。；、])([\s\S]+)$/);
  if (m) {
    const a = String(m[1] || '').trim();
    const b = String(m[2] || '').trim();
    if (a && b) return [a, b];
  }
  return [t, ''];
}

function weKV(s) {
  const t = String(s == null ? '' : s).trim();
  const i = t.search(/[:：]/);
  if (i <= 0) return null;
  return { k: t.slice(0, i).trim(), v: t.slice(i + 1).trim() };
}

function normalizeUserToken(name) {
  const s = String(name || '').trim();
  if (!s) return '';
  if (USER_REF_ALIASES.has(s.toLowerCase())) return USER_TOKEN;
  return s;
}

/**
 * 容错解析 <world_edit> 内部文本行（兼容全角符号、全部竖线家族、括号分类与无竖线回退切分）。
 */
export function parseWorldEditLines(blockText) {
  const ops = [];
  const invalidLines = [];
  const rawLines = String(blockText == null ? '' : blockText).replace(/\r\n?/g, '\n').split('\n');

  for (const rawLine of rawLines) {
    let line = rawLine.trim();
    if (!line) continue;
    if (/^(?:\/\/|<!--|-->|```)/.test(line)) continue;
    if (line.length >= 2 && line.startsWith('`') && line.endsWith('`') && !line.slice(1, -1).includes('`')) {
      line = line.slice(1, -1).trim();
    }
    line = line
      .replace(/^(?:[*•·▪▸►]|\d+[.)、])\s*(?=[+\-~＝=＃#？?！!＋－～])/, '')
      .replace(/^[-－]\s+(?=[+~＝=？?！!＋－～])/, '');
    if (!line) continue;
    const m = line.match(/^([+\-~＝=＃#？?！!＋－～])\s*(.*)$/);
    if (!m) {
      invalidLines.push({ raw: line, why: '未能识别行首操作符号（支持 + / ~ / - / = / ? / !）' });
      continue;
    }
    const sym = m[1]
      .replace(/[＋]/g, '+')
      .replace(/[－]/g, '-')
      .replace(/[～]/g, '~')
      .replace(/[＝]/g, '=')
      .replace(/[＃]/g, '#')
      .replace(/[？]/g, '?')
      .replace(/[！]/g, '!');
    if (sym === '#') {
      invalidLines.push({
        raw: line,
        why: '分类已固定为 7 个核心分类，无需新建分类；请直接写 + 分类｜标题｜正文（系统自动归类）',
      });
      continue;
    }

    let parts = String(m[2] || '')
      .split(/\s*[｜|丨∣¦│‖]\s*/)
      .map((x) => String(x || '').trim());
    parts = parts.filter((x, i) => i === 0 || x !== '');

    if (sym === '+' || sym === '~' || sym === '-') {
      parts = weNormCatField(parts);
    }
    if (sym === '+' && parts.length === 2) {
      const sp = weSplitTitleBody(parts[1]);
      if (sp[0] && sp[1]) parts = [parts[0], sp[0], sp[1]];
    }
    if (sym === '~' && parts.length === 2) {
      const k = parts[1].search(/(?:正文|追加|补充|状态|位置|所在位置|所在处所|当前位置|当前状态|情绪|心情|神态|伤势|状态\/?伤势|身体状况|装束|穿着|衣着|服饰|持物|随身物品|随身携带|携带|获得|失去|境界|修为|官职|爵位|财务|义体|证物|别名|标题|名称|触发|触发词|粘性|跟随|停用|进展|进度|说明|详情|关联|人物|参与|时间|地点|秘密|隐秘|知情)\s*[:：]/);
      if (k > 0) {
        const a = parts[1].slice(0, k).trim();
        const b = parts[1].slice(k).trim();
        if (a && b) parts = [parts[0], a, b];
      }
    }

    ops.push({ sym, parts, raw: line });
  }

  return { ops, invalidLines };
}

/* ---------- 设定方向（三形态）进度与生命周期助手 ---------- */

export function countCategoryEntities(state, catNameOrId) {
  if (!state || !state.entities) return 0;
  const cat = resolveCategoryByIdOrName(state, catNameOrId);
  if (!cat) return 0;
  return Object.values(state.entities).filter((e) => e && e.catId === cat.id).length;
}

export function getGoalProgress(state, goal) {
  if (!goal || goal.kind !== 'build' || !(Number(goal.need) > 0)) {
    return null;
  }
  const cur = countCategoryEntities(state, goal.cat || '');
  const base = Number.isFinite(Number(goal.base)) ? Number(goal.base) : 0;
  const added = Math.max(0, cur - base);
  const need = Number(goal.need);
  return { cur, base, added, need, met: added >= need };
}

export function isGoalAlive(state, goal) {
  if (!goal || goal.on === false || goal.done === true) return false;
  if (goal.kind === 'build' && Number(goal.need) > 0) {
    const pr = getGoalProgress(state, goal);
    if (pr && pr.met) return false;
  }
  return true;
}

export function listAliveGoals(state) {
  return Object.values((state && state.goals) || {}).filter((g) => isGoalAlive(state, g));
}

export function hasActiveGoals(state) {
  return listAliveGoals(state).length > 0;
}

function normGoalToken(s) {
  return String(s == null ? '' : s)
    .replace(/[\s，。；、：:,.;!?！？"'“”‘’「」『』（）()【】\[\]…—\-~·*<>|｜]/g, '')
    .toLowerCase();
}

function splitAliasesCsv(val) {
  return String(val || '')
    .split(/[,，、\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

function parseBoolYes(val) {
  return /^(是|true|1|y|yes)$/i.test(String(val || '').trim());
}

function splitNameList(val) {
  const out = [];
  const seen = new Set();
  for (const raw of String(val || '').split(/[,，、]+/)) {
    const tok = normalizeUserToken(raw);
    if (!tok || seen.has(tok)) continue;
    seen.add(tok);
    out.push(tok);
  }
  return out;
}

function splitItemList(val) {
  const out = [];
  const seen = new Set();
  for (const raw of String(val || '').split(/[,，、;；]+/)) {
    const tok = raw.trim();
    const key = tok.toLowerCase();
    if (!tok || seen.has(key)) continue;
    seen.add(key);
    out.push(tok);
  }
  return out;
}

const STATIC_STATE_LOCATION_KEYS = new Set(['位置', '所在位置', '所在处所', '当前位置']);
const STATIC_STATE_STATUS_KEYS = new Set(['状态', '当前状态', '状态简述', '当前状态简述']);
const STATIC_STATE_INV_SET_KEYS = new Set(['持物', '随身物品', '随身携带', '携带', '随身']);
const STATIC_STATE_INV_ADD_KEYS = new Set(['获得', '拾取', '新增物品', '新增持物']);
const STATIC_STATE_INV_REM_KEYS = new Set(['失去', '丢弃', '消耗', '移出持物']);
const STATIC_STATE_MOOD_KEYS = new Set(['情绪', '心情', '神态']);
const STATIC_STATE_OUTFIT_KEYS = new Set(['装束', '穿着', '衣着', '服饰', '衣着装束']);
const STATIC_STATE_CONDITION_KEYS = new Set(['伤势', '状态/伤势', '状态伤势', '身体状况', '伤情', '健康']);

function applyStateKvToPatch(simState, rawKey, rawVal, statePatch) {
  const k = String(rawKey || '').replace(/\s+/g, '');
  const kLower = k.toLowerCase();
  const kNoSlash = k.replace(/\//g, '');
  const v = String(rawVal == null ? '' : rawVal).trim();

  if (STATIC_STATE_LOCATION_KEYS.has(k)) {
    statePatch.locationText = v;
    return true;
  }
  if (STATIC_STATE_STATUS_KEYS.has(k)) {
    statePatch.statusText = v;
    return true;
  }
  if (STATIC_STATE_INV_SET_KEYS.has(k)) {
    statePatch.inventorySet = splitItemList(v);
    return true;
  }
  if (STATIC_STATE_INV_ADD_KEYS.has(k)) {
    const items = splitItemList(v);
    if (items.length) {
      const prev = Array.isArray(statePatch.inventoryAdd) ? statePatch.inventoryAdd : [];
      statePatch.inventoryAdd = splitItemList([...prev, ...items].join('、'));
    }
    return true;
  }
  if (STATIC_STATE_INV_REM_KEYS.has(k)) {
    const items = splitItemList(v);
    if (items.length) {
      const prev = Array.isArray(statePatch.inventoryRemove) ? statePatch.inventoryRemove : [];
      statePatch.inventoryRemove = splitItemList([...prev, ...items].join('、'));
    }
    return true;
  }
  if (STATIC_STATE_MOOD_KEYS.has(k)) {
    statePatch.fields = statePatch.fields || {};
    statePatch.fields.mood = v;
    return true;
  }
  if (STATIC_STATE_OUTFIT_KEYS.has(k)) {
    statePatch.fields = statePatch.fields || {};
    statePatch.fields.outfit = v;
    return true;
  }
  if (STATIC_STATE_CONDITION_KEYS.has(k)) {
    statePatch.fields = statePatch.fields || {};
    statePatch.fields.condition = v;
    return true;
  }

  const schemaFields = (simState && Array.isArray(simState.stateFieldsSchema)) ? simState.stateFieldsSchema : [];
  for (const fd of schemaFields) {
    if (!fd || !fd.key) continue;
    const fdKeyLower = String(fd.key).trim().toLowerCase();
    const labelClean = String(fd.label || '').replace(/\s+/g, '');
    const labelNoSlash = labelClean.replace(/\//g, '');
    const labelSegs = labelClean.split('/').map((s) => s.trim()).filter(Boolean);
    if (
      kLower === fdKeyLower
      || (labelClean && k === labelClean)
      || (labelNoSlash && kNoSlash === labelNoSlash)
      || labelSegs.includes(k)
    ) {
      if (fd.key === 'location') {
        statePatch.locationText = v;
      } else if (fd.key === 'holding') {
        statePatch.inventorySet = splitItemList(v);
      } else {
        statePatch.fields = statePatch.fields || {};
        statePatch.fields[fd.key] = v;
      }
      return true;
    }
  }
  return false;
}

function toCreateState(statePatch) {
  const out = {};
  if (statePatch.locationText !== undefined) out.locationText = statePatch.locationText;
  if (statePatch.statusText !== undefined) out.statusText = statePatch.statusText;
  if (statePatch.fields && Object.keys(statePatch.fields).length > 0) {
    out.fields = { ...statePatch.fields };
  }
  const hasInvTouch = Array.isArray(statePatch.inventorySet)
    || Array.isArray(statePatch.inventoryAdd)
    || Array.isArray(statePatch.inventoryRemove);
  if (hasInvTouch) {
    let list = Array.isArray(statePatch.inventorySet) ? [...statePatch.inventorySet] : [];
    if (Array.isArray(statePatch.inventoryAdd)) {
      list = splitItemList([...list, ...statePatch.inventoryAdd].join('、'));
    }
    if (Array.isArray(statePatch.inventoryRemove) && statePatch.inventoryRemove.length) {
      const ban = new Set(statePatch.inventoryRemove.map((x) => x.toLowerCase()));
      list = list.filter((x) => !ban.has(x.toLowerCase()));
    }
    out.inventory = list;
  }
  return Object.keys(out).length ? out : null;
}

function normalizeThreadStatus(val) {
  const key = String(val || '').trim().toLowerCase();
  return THREAD_STATUS_MAP[key] || '';
}

function resolveKnownByList(simState, val) {
  const out = [];
  const seen = new Set();
  for (const tok of splitNameList(val)) {
    const id = tok === USER_TOKEN ? USER_TOKEN : ((findEntityInSim(simState, tok).entity || {}).id || tok);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function findExactSameCatEntity(simState, catId, title) {
  const needle = String(title || '').trim().toLowerCase();
  if (!needle) return null;
  return Object.values((simState && simState.entities) || {}).find(
    (e) => e && e.catId === catId && e.name.toLowerCase() === needle
  ) || null;
}

function findEntityInSim(simState, title, preferredCatId = null) {
  const ref = resolveEntityRef(simState, title, preferredCatId);
  if (ref.status === 'ambiguous') return ref;
  if (ref.entity) return ref;
  return { status: 'not_found', entity: null, candidates: [] };
}

function checkModifyGoalHits(simState, entName, catObj, goalDoneSet, outOps, rawLine) {
  const nameLower = String(entName || '').trim().toLowerCase();
  if (!nameLower) return;
  for (const g of listAliveGoals(simState)) {
    if (g.kind !== 'modify') continue;
    if (goalDoneSet.has(g.id)) continue;
    const t = String(g.target || '').trim().toLowerCase();
    if (!t || t !== nameLower) continue;
    if (g.cat) {
      const gCat = resolveCategoryByIdOrName(simState, g.cat);
      if (gCat && catObj && gCat.id !== catObj.id) continue;
    }
    goalDoneSet.add(g.id);
    g.done = true;
    outOps.push({
      op: OP_TYPES.GOAL_PROGRESS,
      goalId: g.id,
      goalText: g.text,
      done: true,
      note: `已改写目标条目「${entName}」`,
      rawLine,
    });
  }
}

/**
 * 将 <world_edit> 文本块编译为 v4 标准变更批次（含模拟校验、同义词分类归一与额度闸门）。
 */
export function compileWorldEditToBatch(state, blockText, opts = {}) {
  const floorKey = String(opts.floorKey || '');
  const floorIndex = Number.isFinite(Number(opts.floorIndex)) ? Number(opts.floorIndex) : -1;
  const manual = Boolean(opts.manual);
  const truncated = Boolean(opts.truncated);
  const foundBlock = opts.foundBlock !== false;

  const simState = normalizeState(state);
  const allowAdd = hasActiveGoals(simState);
  const maxNew = manual
    ? LIMITS.WE_MAX_OPS
    : (allowAdd ? LIMITS.WE_MAX_NEW_WITH_GOAL : LIMITS.WE_MAX_NEW_DEFAULT);
  const maxOps = manual ? 32 : LIMITS.WE_MAX_OPS;

  const parsed = parseWorldEditLines(blockText);
  const ops = [];
  const questions = [];
  const blockedItems = [];
  const pendingRels = [];
  const renameMap = new Map();
  const goalDoneSet = new Set();
  let newCount = 0;
  let chronicleCount = 0;
  let threadCount = 0;
  let processedLines = 0;

  const maxChronPerTurn = LIMITS.WE_MAX_CHRONICLE_PER_TURN || 2;
  const maxThreadPerTurn = LIMITS.WE_MAX_THREAD_PER_TURN || 2;

  const splitMetaSegments = (parts) => {
    const segs = [];
    for (let i = 2; i < parts.length; i++) {
      for (const one of String(parts[i] || '').split(/[；;]\s*(?=[^；;:：]{1,14}[:：])/)) {
        const t = String(one || '').trim();
        if (t) segs.push(t);
      }
    }
    return segs;
  };

  const compileChronicleLine = (parts, raw) => {
    const title = String(parts[1] || '').trim();
    if (!title) {
      blockedItems.push({
        riskReason: HIGH_RISK_REASONS.BLOCKED_LINE,
        rawLine: raw,
        note: '编年史行至少需要「+ 编年史｜事件标题｜简明经过」',
      });
      return;
    }
    if (!manual && chronicleCount >= maxChronPerTurn) {
      blockedItems.push({
        riskReason: HIGH_RISK_REASONS.BLOCKED_LINE,
        targetName: title,
        rawLine: raw,
        note: `超过本轮编年史记录上限（每轮最多 ${maxChronPerTurn} 条）`,
      });
      return;
    }
    const segs = splitMetaSegments(parts);
    let detail = '';
    let inWorldTime = '';
    let locationName = '';
    let participants = [];
    let visibility = '';
    let knownBy = [];
    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i];
      const kv = weKV(seg);
      if (!kv) {
        if (i === 0 && seg) detail = seg;
        continue;
      }
      const k = kv.k.replace(/\s+/g, '');
      if (k === '经过' || k === '详情' || k === '正文' || k === '说明') {
        detail = kv.v;
      } else if (k === '时间' || k === '时刻') {
        inWorldTime = kv.v;
      } else if (k === '地点' || k === '位置') {
        locationName = kv.v;
      } else if (k === '人物' || k === '参与' || k === '参与者' || k === '角色' || k === '关联') {
        participants = splitNameList(kv.v);
      } else if (k === '秘密' || k === '隐秘') {
        visibility = parseBoolYes(kv.v) ? 'secret' : 'public';
      } else if (k === '知情' || k === '知情者') {
        knownBy = resolveKnownByList(simState, kv.v);
      } else if (i === 0 && !detail) {
        detail = seg;
      }
    }
    const chronOp = {
      op: OP_TYPES.CHRONICLE_APPEND,
      title,
      detail: detail || title,
      ...(inWorldTime ? { inWorldTime } : {}),
      ...(locationName ? { locationName } : {}),
      ...(participants.length ? { participants } : {}),
      ...(visibility ? { visibility } : {}),
      ...(knownBy.length ? { knownBy } : {}),
      rawLine: raw,
    };
    chronicleCount += 1;
    ops.push(chronOp);
    Object.assign(simState, applyOpToState(simState, chronOp, { floorKey, floorIndex, aiCreated: true }));
  };

  const compileThreadLine = (sym, kindFromPrefix, parts, raw) => {
    const title = String(parts[1] || '').trim();
    if (!title) {
      blockedItems.push({
        riskReason: HIGH_RISK_REASONS.BLOCKED_LINE,
        rawLine: raw,
        note: '伏笔/线索行至少需要「+ 伏笔｜标题｜说明」',
      });
      return;
    }
    if (!manual && threadCount >= maxThreadPerTurn) {
      blockedItems.push({
        riskReason: HIGH_RISK_REASONS.BLOCKED_LINE,
        targetName: title,
        rawLine: raw,
        note: `超过本轮伏笔/线索记录上限（每轮最多 ${maxThreadPerTurn} 条）`,
      });
      return;
    }
    const existing = Object.values((simState && simState.threads) || {}).find(
      (t) => t && String(t.title || '').toLowerCase() === title.toLowerCase()
    ) || null;
    const segs = splitMetaSegments(parts);
    let detail = '';
    let progressNote = '';
    let status = '';
    let relatedNames = [];
    let visibility = '';
    let knownBy = [];
    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i];
      const kv = weKV(seg);
      if (!kv) {
        if (i === 0 && seg) {
          if (sym === '~') progressNote = seg;
          else detail = seg;
        }
        continue;
      }
      const k = kv.k.replace(/\s+/g, '');
      if (k === '说明' || k === '正文' || k === '详情') {
        detail = kv.v;
      } else if (k === '进展' || k === '进度' || k === '追加' || k === '补充') {
        progressNote = progressNote ? `${progressNote}；${kv.v}` : kv.v;
      } else if (k === '状态') {
        status = normalizeThreadStatus(kv.v);
      } else if (k === '关联' || k === '人物' || k === '角色') {
        relatedNames = splitNameList(kv.v);
      } else if (k === '秘密' || k === '隐秘') {
        visibility = parseBoolYes(kv.v) ? 'secret' : 'public';
      } else if (k === '知情' || k === '知情者') {
        knownBy = resolveKnownByList(simState, kv.v);
      } else if (i === 0 && !detail && !progressNote) {
        if (sym === '~') progressNote = seg;
        else detail = seg;
      }
    }
    if (sym === '~') {
      if (!detail && !progressNote && !status && !relatedNames.length && !visibility && !knownBy.length) {
        blockedItems.push({
          riskReason: HIGH_RISK_REASONS.BLOCKED_LINE,
          targetName: title,
          rawLine: raw,
          note: '未识别到伏笔/线索可更新字段（支持 进展: / 说明: / 状态: / 关联:）',
        });
        return;
      }
      if (!existing && !detail && !progressNote) {
        blockedItems.push({
          riskReason: HIGH_RISK_REASONS.BLOCKED_LINE,
          targetName: title,
          rawLine: raw,
          note: `未找到要更新的伏笔/线索「${title}」（如为新线索请改用 +）`,
        });
        return;
      }
    }
    const threadOp = {
      op: OP_TYPES.THREAD_UPSERT,
      ...(existing ? { id: existing.id } : {}),
      kind: existing ? existing.kind : kindFromPrefix,
      title: existing ? existing.title : title,
      ...(detail ? { detail } : (!existing && progressNote ? { detail: progressNote } : {})),
      ...(status ? { status } : (!existing ? { status: 'active' } : {})),
      ...(relatedNames.length ? { relatedNames } : {}),
      ...(progressNote ? { progressNote } : {}),
      ...(visibility ? { visibility } : {}),
      ...(knownBy.length ? { knownBy } : {}),
      rawLine: raw,
    };
    threadCount += 1;
    ops.push(threadOp);
    Object.assign(simState, applyOpToState(simState, threadOp, { floorKey, floorIndex, aiCreated: true }));
  };

  for (const inv of parsed.invalidLines) {
    blockedItems.push({
      riskReason: HIGH_RISK_REASONS.BLOCKED_LINE,
      rawLine: inv.raw,
      note: inv.why,
    });
  }

  for (const item of parsed.ops) {
    if (processedLines >= maxOps) {
      blockedItems.push({
        riskReason: HIGH_RISK_REASONS.BLOCKED_LINE,
        rawLine: item.raw,
        note: `超过每轮 ${maxOps} 行处理上限`,
      });
      continue;
    }
    processedLines += 1;
    const { sym, parts, raw } = item;

    if (sym === '+') {
      const catRaw = String(parts[0] || '').trim();
      const catKey = catRaw.toLowerCase();
      if (CHRONICLE_PREFIXES.has(catKey)) {
        compileChronicleLine(parts, raw);
        continue;
      }
      if (THREAD_KIND_MAP[catKey]) {
        compileThreadLine('+', THREAD_KIND_MAP[catKey], parts, raw);
        continue;
      }
      const title = String(parts[1] || '').trim();
      let body = String(parts[2] || '').trim();
      if (!catRaw || !title) {
        blockedItems.push({
          riskReason: HIGH_RISK_REASONS.BLOCKED_LINE,
          rawLine: raw,
          note: '新增行至少需要「+ 分类｜标题｜正文」',
        });
        continue;
      }

      const inlineRels = [];
      body = body
        .replace(/(?:^|[。；;]\s*)关系\s*[:：]\s*([^。\n]+)/g, (_all, g1) => {
          for (const r of weParseRelText(g1)) inlineRels.push(r);
          return '';
        })
        .replace(/^[。；;\s]+/, '')
        .trim();

      const catObj = resolveCategoryByIdOrName(simState, catRaw)
        || simState.categories.find((c) => c.id === 'cat_other')
        || simState.categories[0];

      const aliases = [];
      const statePatch = {};
      let hasState = false;
      let stickyHint;
      const createMetaSegs = [];
      for (let i = 3; i < parts.length; i++) {
        for (const one of String(parts[i] || '').split(/[；;]\s*(?=[^；;:：]{1,14}[:：])/)) {
          const t = String(one || '').trim();
          if (t) createMetaSegs.push(t);
        }
      }
      for (const seg of createMetaSegs) {
        const kv = weKV(seg);
        if (!kv) continue;
        const k = kv.k.replace(/\s+/g, '');
        if (k === '别名' || k === '触发' || k === '触发词') {
          for (const a of splitAliasesCsv(kv.v)) {
            if (a !== title && !aliases.includes(a)) aliases.push(a);
          }
        } else if (applyStateKvToPatch(simState, kv.k, kv.v, statePatch)) {
          hasState = true;
        } else if (k === '粘性') {
          const n = parseInt(kv.v, 10);
          if (Number.isFinite(n) && n >= 0) stickyHint = Math.min(9, n);
        } else if (k === '关系') {
          for (const r of weParseRelText(kv.v)) inlineRels.push(r);
        }
      }

      const existingSameCat = findExactSameCatEntity(simState, catObj.id, title);
      if (existingSameCat) {
        const patchCanon = {
          op: OP_TYPES.ENTITY_PATCH_CANON,
          catId: catObj.id,
          target: existingSameCat.id,
          ...(body ? { canonSummary: body } : {}),
          ...(aliases.length ? { aliases } : {}),
          ...(stickyHint !== undefined ? { stickyHint } : {}),
          rawLine: raw,
        };
        if (body || aliases.length || stickyHint !== undefined) {
          ops.push(patchCanon);
          if (!existingSameCat.flags.locked && !catObj.isRuleCategory) {
            Object.assign(simState, applyOpToState(simState, patchCanon, { floorKey, floorIndex, aiCreated: true }));
          }
        }
        if (hasState) {
          const patchState = {
            op: OP_TYPES.ENTITY_PATCH_STATE,
            catId: catObj.id,
            target: existingSameCat.id,
            patch: statePatch,
            rawLine: raw,
          };
          ops.push(patchState);
          if (!existingSameCat.flags.locked && !catObj.isRuleCategory) {
            Object.assign(simState, applyOpToState(simState, patchState, { floorKey, floorIndex, aiCreated: true }));
          }
        }
        for (const r of inlineRels) {
          pendingRels.push({ a: existingSameCat.name, b: r.name, ab: r.ab, raw });
        }
        if (!existingSameCat.flags.locked && !catObj.isRuleCategory) {
          checkModifyGoalHits(simState, existingSameCat.name, catObj, goalDoneSet, ops, raw);
        }
        continue;
      }

      const createState = hasState ? toCreateState(statePatch) : null;
      const createOp = {
        op: OP_TYPES.ENTITY_CREATE,
        catId: catObj.id,
        cat: catObj.name,
        name: title,
        summary: body,
        aliases,
        ...(createState ? { state: createState } : {}),
        rawLine: raw,
      };

      if (newCount >= maxNew) {
        blockedItems.push({
          riskReason: HIGH_RISK_REASONS.QUOTA_EXCEEDED,
          op: createOp,
          targetName: title,
          rawLine: raw,
          previewDiff: { before: null, after: { cat: catObj.name, name: title, summary: body } },
          note: `超过本轮新增上限 ${maxNew} 条${allowAdd ? '' : '（新增「设定方向」可放宽到 3 条）'}；如需保留请直接点「采纳」`,
        });
        continue;
      }

      ops.push(createOp);
      if (!catObj.isRuleCategory) {
        Object.assign(simState, applyOpToState(simState, createOp, { floorKey, floorIndex, aiCreated: true }));
        newCount += 1;
      }
      for (const r of inlineRels) {
        pendingRels.push({ a: title, b: r.name, ab: r.ab, raw });
      }
      continue;
    }

    if (sym === '~') {
      const catRaw = String(parts[0] || '').trim();
      const catKey = catRaw.toLowerCase();
      if (CHRONICLE_PREFIXES.has(catKey)) {
        compileChronicleLine(parts, raw);
        continue;
      }
      if (THREAD_KIND_MAP[catKey]) {
        compileThreadLine('~', THREAD_KIND_MAP[catKey], parts, raw);
        continue;
      }
      let title = String(parts[1] || '').trim();
      const catObj = catRaw ? resolveCategoryByIdOrName(simState, catRaw) : null;
      let metaStartIdx = 2;
      if (!catObj && parts.length >= 2 && weKV(parts[1])) {
        const directRef = findEntityInSim(simState, catRaw, null);
        if (directRef.entity || directRef.status === 'ambiguous') {
          title = catRaw;
          metaStartIdx = 1;
        }
      }
      if (!title) {
        blockedItems.push({
          riskReason: HIGH_RISK_REASONS.BLOCKED_LINE,
          rawLine: raw,
          note: '修改行至少需要「~ 分类｜标题｜字段:值」',
        });
        continue;
      }
      const ref = findEntityInSim(simState, title, catObj ? catObj.id : null);
      if (ref.status === 'ambiguous') {
        blockedItems.push({
          riskReason: HIGH_RISK_REASONS.AMBIGUOUS_TARGET,
          targetName: title,
          candidates: ref.candidates,
          rawLine: raw,
          note: `存在多个同名条目「${title}」，请补充准确分类后重试`,
        });
        continue;
      }
      if (!ref.entity) {
        blockedItems.push({
          riskReason: HIGH_RISK_REASONS.BLOCKED_LINE,
          targetName: title,
          rawLine: raw,
          note: `未找到要修改的条目「${title}」（如为新条目请改用 +）`,
        });
        continue;
      }
      const ent = ref.entity;
      const entCat = simState.categories.find((c) => c.id === ent.catId) || catObj;

      // 按「；后跟 字段名:」拆开多字段
      const segs = [];
      for (let i = metaStartIdx; i < parts.length; i++) {
        for (const one of String(parts[i] || '').split(/[；;]\s*(?=[^；;:：]{1,14}[:：])/)) {
          const t = String(one || '').trim();
          if (t) segs.push(t);
        }
      }

      let canonSummary;
      let canonAppend;
      let renameTo;
      let enabled;
      let stickyHint;
      const aliases = [];
      const statePatch = {};
      let hasState = false;
      const extraKv = [];
      const inlineRels = [];

      for (let i = 0; i < segs.length; i++) {
        const seg = segs[i];
        const kv = weKV(seg);
        if (!kv) {
          if (i === 0 && seg) canonSummary = seg;
          continue;
        }
        const k = kv.k.replace(/\s+/g, '');
        if (k === '正文') {
          canonSummary = kv.v;
        } else if (k === '追加' || k === '补充') {
          canonAppend = canonAppend ? `${canonAppend}\n${kv.v}` : kv.v;
        } else if (k === '标题' || k === '名称') {
          if (kv.v.trim()) renameTo = kv.v.trim();
        } else if (k === '别名' || k === '触发' || k === '触发词') {
          for (const a of splitAliasesCsv(kv.v)) {
            if (a !== ent.name && !aliases.includes(a)) aliases.push(a);
          }
        } else if (applyStateKvToPatch(simState, kv.k, kv.v, statePatch)) {
          hasState = true;
        } else if (k === '粘性') {
          const n = parseInt(kv.v, 10);
          if (Number.isFinite(n) && n >= 0) stickyHint = Math.min(9, n);
        } else if (k === '停用') {
          enabled = !parseBoolYes(kv.v);
        } else if (k === '关系') {
          for (const r of weParseRelText(kv.v)) inlineRels.push(r);
        } else {
          extraKv.push(`${kv.k}：${kv.v}`);
        }
      }

      if (canonSummary === undefined && canonAppend === undefined && extraKv.length) {
        const joined = extraKv.join('；');
        if (extraKv.length >= 2 || !String((ent.canon && ent.canon.summary) || '').trim()) {
          canonSummary = joined;
        } else {
          canonAppend = joined;
        }
      }

      const hasCanon = (
        canonSummary !== undefined
        || canonAppend !== undefined
        || renameTo !== undefined
        || enabled !== undefined
        || stickyHint !== undefined
        || aliases.length > 0
      );

      if (!hasCanon && !hasState && !inlineRels.length) {
        blockedItems.push({
          riskReason: HIGH_RISK_REASONS.BLOCKED_LINE,
          targetName: ent.name,
          rawLine: raw,
          note: '未识别到可更新字段（支持 正文: / 追加: / 状态: / 位置: / 伤势: / 情绪: / 装束: / 持物: / 获得: / 失去: / 别名: / 名称: / 停用:）',
        });
        continue;
      }

      if (renameTo) renameMap.set(ent.name, renameTo);
      if (hasCanon) {
        const patchCanon = {
          op: OP_TYPES.ENTITY_PATCH_CANON,
          catId: ent.catId,
          target: ent.id,
          ...(canonSummary !== undefined ? { canonSummary } : {}),
          ...(canonAppend !== undefined ? { canonAppend } : {}),
          ...(renameTo !== undefined ? { renameTo } : {}),
          ...(enabled !== undefined ? { enabled } : {}),
          ...(stickyHint !== undefined ? { stickyHint } : {}),
          ...(aliases.length ? { aliases } : {}),
          rawLine: raw,
        };
        ops.push(patchCanon);
        if (!ent.flags.locked && !(entCat && entCat.isRuleCategory)) {
          Object.assign(simState, applyOpToState(simState, patchCanon, { floorKey, floorIndex, aiCreated: true }));
        }
      }
      if (hasState) {
        const patchState = {
          op: OP_TYPES.ENTITY_PATCH_STATE,
          catId: ent.catId,
          target: ent.id,
          patch: statePatch,
          rawLine: raw,
        };
        ops.push(patchState);
        if (!ent.flags.locked && !(entCat && entCat.isRuleCategory)) {
          Object.assign(simState, applyOpToState(simState, patchState, { floorKey, floorIndex, aiCreated: true }));
        }
      }
      for (const r of inlineRels) {
        pendingRels.push({ a: renameTo || ent.name, b: r.name, ab: r.ab, raw });
      }
      if (!ent.flags.locked && !(entCat && entCat.isRuleCategory)) {
        checkModifyGoalHits(simState, ent.name, entCat, goalDoneSet, ops, raw);
      }
      continue;
    }

    if (sym === '-') {
      let catRaw = String(parts[0] || '').trim();
      let title = String(parts[1] || '').trim();
      if (!title && parts.length === 1 && catRaw) {
        title = catRaw;
        catRaw = '';
      }
      const catObj = catRaw ? resolveCategoryByIdOrName(simState, catRaw) : null;
      if (!title) {
        blockedItems.push({
          riskReason: HIGH_RISK_REASONS.BLOCKED_LINE,
          rawLine: raw,
          note: '删除行需要写成「- 分类｜标题」',
        });
        continue;
      }
      const ref = findEntityInSim(simState, title, catObj ? catObj.id : null);
      if (ref.status === 'ambiguous') {
        blockedItems.push({
          riskReason: HIGH_RISK_REASONS.AMBIGUOUS_TARGET,
          targetName: title,
          candidates: ref.candidates,
          rawLine: raw,
          note: `存在多个同名条目「${title}」，无法自动确定要删除哪一条`,
        });
        continue;
      }
      if (!ref.entity) {
        blockedItems.push({
          riskReason: HIGH_RISK_REASONS.BLOCKED_LINE,
          targetName: title,
          rawLine: raw,
          note: `未找到要删除的条目「${title}」`,
        });
        continue;
      }
      ops.push({
        op: OP_TYPES.ENTITY_DELETE,
        catId: ref.entity.catId,
        target: ref.entity.id,
        rawLine: raw,
      });
      continue;
    }

    if (sym === '=') {
      const rawA = String(parts[0] || '').trim();
      const rawB = String(parts[1] || '').trim();
      if (!rawA || !rawB) {
        blockedItems.push({
          riskReason: HIGH_RISK_REASONS.BLOCKED_LINE,
          rawLine: raw,
          note: '关系行需要写成「= 甲｜乙｜甲称:称谓」',
        });
        continue;
      }
      const kvAb = weKV(parts[2] || '');
      const kvBa = weKV(parts[3] || '');
      let ab = kvAb ? kvAb.v : String(parts[2] || '').trim();
      let ba = kvBa ? kvBa.v : String(parts[3] || '').trim();
      if (kvAb && (kvAb.k === '乙称' || kvAb.k === '对方称')) {
        ba = kvAb.v;
        ab = kvBa ? kvBa.v : '';
      }
      if (!ab && !ba) {
        blockedItems.push({
          riskReason: HIGH_RISK_REASONS.BLOCKED_LINE,
          rawLine: raw,
          note: '关系行缺少称谓（如 甲称:债主 或 甲称:师傅｜乙称:徒弟）',
        });
        continue;
      }
      pendingRels.push({ a: rawA, b: rawB, ab: ab || ba, ba: ba || '', raw, explicit: true });
      continue;
    }

    if (sym === '?') {
      const obj = String(parts[0] || '').trim();
      const q = String(parts[1] || '').trim();
      if (!q) {
        blockedItems.push({
          riskReason: HIGH_RISK_REASONS.BLOCKED_LINE,
          rawLine: raw,
          note: '提问行需要写成「? 对象｜问题」',
        });
        continue;
      }
      if (questions.length < 3) {
        questions.push({ target: obj || '待定细节', question: q, rawLine: raw });
      }
      continue;
    }

    if (sym === '!') {
      const clean = parts.filter((x) => x && x !== '设定方向' && x !== '达成' && x !== '完成' && x !== '已完成');
      const cands = clean.length ? clean : parts;
      const cs = cands.map(normGoalToken).filter((x) => x.length >= 2);
      if (!cs.length) {
        blockedItems.push({
          riskReason: HIGH_RISK_REASONS.BLOCKED_LINE,
          rawLine: raw,
          note: '方向达成行需写成「! 设定方向｜方向原文｜达成」',
        });
        continue;
      }
      const alive = listAliveGoals(simState);
      const namesOf = (g) => {
        const arr = [normGoalToken(g.text)];
        if (g.kind !== 'build' && g.target) arr.push(normGoalToken(g.target));
        return arr.filter(Boolean);
      };
      let hit = alive.find((g) => cs.some((c) => namesOf(g).some((t) => t === c)));
      if (!hit) {
        hit = alive.find((g) => cs.some((c) => namesOf(g).some(
          (t) => t.length >= 3 && c.length >= 3 && (t.includes(c) || c.includes(t))
        )));
      }
      if (!hit) {
        blockedItems.push({
          riskReason: HIGH_RISK_REASONS.BLOCKED_LINE,
          rawLine: raw,
          note: `未匹配到进行中的设定方向（原文：${clean.join('｜').slice(0, 60)}）`,
        });
        continue;
      }
      if (!goalDoneSet.has(hit.id)) {
        goalDoneSet.add(hit.id);
        hit.done = true;
        ops.push({
          op: OP_TYPES.GOAL_PROGRESS,
          goalId: hit.id,
          goalText: hit.text,
          done: true,
          note: 'AI 报告已达成',
          rawLine: raw,
        });
      }
    }
  }

  // 所有实体创建/改名完成后，再统一编译关系行
  for (const pr of pendingRels) {
    if (!pr.ab && !pr.ba) {
      blockedItems.push({
        riskReason: HIGH_RISK_REASONS.BLOCKED_LINE,
        rawLine: pr.raw,
        note: `关系「${pr.b}」缺少称谓（请写成 关系：名字（称谓））`,
      });
      continue;
    }
    const tokA = normalizeUserToken(pr.a);
    const tokB = normalizeUserToken(pr.b);
    const lookupRel = (tok) => {
      if (tok === USER_TOKEN) return { status: 'exact', entity: { id: USER_TOKEN, name: '<user>' } };
      const first = findEntityInSim(simState, tok);
      if (first.entity || first.status === 'ambiguous') return first;
      // 本轮内改名后，旧名称仍可作为关系端点
      return renameMap.has(tok) ? findEntityInSim(simState, renameMap.get(tok)) : first;
    };
    const refA = lookupRel(tokA);
    const refB = lookupRel(tokB);
    if (!refA.entity || refA.status === 'ambiguous') {
      blockedItems.push({
        riskReason: refA.status === 'ambiguous' ? HIGH_RISK_REASONS.AMBIGUOUS_TARGET : HIGH_RISK_REASONS.BLOCKED_LINE,
        candidates: refA.candidates || [],
        rawLine: pr.raw,
        note: `未找到关系端点「${pr.a}」（关系两端需为已有条目或本轮新建条目）`,
      });
      continue;
    }
    if (!refB.entity || refB.status === 'ambiguous') {
      blockedItems.push({
        riskReason: refB.status === 'ambiguous' ? HIGH_RISK_REASONS.AMBIGUOUS_TARGET : HIGH_RISK_REASONS.BLOCKED_LINE,
        candidates: refB.candidates || [],
        rawLine: pr.raw,
        note: `未找到关系端点「${pr.b}」（关系两端需为已有条目或本轮新建条目）`,
      });
      continue;
    }
    if (refA.entity.id === refB.entity.id) {
      blockedItems.push({
        riskReason: HIGH_RISK_REASONS.BLOCKED_LINE,
        rawLine: pr.raw,
        note: '关系两端不能是同一条目',
      });
      continue;
    }
    const relOp = {
      op: OP_TYPES.RELATION_UPSERT,
      from: refA.entity.id,
      to: refB.entity.id,
      labelAB: pr.ab || pr.ba,
      ...(pr.ba ? { labelBA: pr.ba } : {}),
      rawLine: pr.raw,
    };
    ops.push(relOp);
    Object.assign(simState, applyOpToState(simState, relOp, { floorKey, floorIndex, aiCreated: true }));
  }

  // 自动结算达到新增条数要求的 build 类设定方向
  for (const g of Object.values((simState && simState.goals) || {})) {
    if (!g || g.on === false || g.done === true || g.kind !== 'build' || !(Number(g.need) > 0)) continue;
    if (goalDoneSet.has(g.id)) continue;
    const pr = getGoalProgress(simState, g);
    if (pr && pr.met) {
      goalDoneSet.add(g.id);
      ops.push({
        op: OP_TYPES.GOAL_PROGRESS,
        goalId: g.id,
        goalText: g.text,
        done: true,
        note: `已新增 ${pr.added}/${pr.need} 条，自动达成`,
      });
    }
  }

  return {
    floorKey,
    floorIndex,
    ops,
    questions,
    blockedItems,
    rawLineCount: parsed.ops.length + parsed.invalidLines.length,
    truncated,
    foundBlock,
    source: 'main_api',
    governanceMode: 'main_api',
  };
}

/* ---------- 提示词协议、动态写入规则与设定方向块（v3.2 实战移植） ---------- */

export function buildWorldEditStaticProtocol() {
  return [
    '■ 设定写入协议（<world_edit> 区块；放在整条回复绝对最末，前台自动隐藏，脚本读取）',
    '- 格式（一行一条，全角｜分隔，置于正文及预设状态栏/折叠块之后）：',
    '+ 分类｜标题｜正文[｜别名:a,b][｜位置:当前位置][｜状态:当前状态][｜伤势:伤势][｜情绪:情绪][｜装束:装束][｜持物:甲,乙][｜关系:某人（称谓）]',
    '~ 分类｜标题｜追加:补充内容（或 正文:完整新正文 / 位置:新位置 / 状态:新状态 / 伤势:伤势 / 情绪:情绪 / 装束:装束 / 持物:甲,乙 / 获得:丙 / 失去:甲 / 别名:a,b / 停用:是）',
    '+ 编年史｜事件标题｜简明经过[｜时间:当前时间][｜地点:地点][｜人物:甲,乙]',
    '+ 伏笔｜标题｜说明[｜关联:甲,乙]（分类也可用 线索 / 任务 / 谜团）',
    '~ 伏笔｜标题｜进展:最新进展[｜状态:活跃/休眠/已解/已弃]',
    '- 分类｜标题',
    '= 甲｜乙｜甲称:称谓[｜乙称:称谓]',
    '? 对象｜问题',
    '! 设定方向｜方向原文｜达成',
    '- 例：',
    '<world_edit>',
    '+ 角色｜王掌柜｜收货的中间人，抽两成。｜别名:老王｜位置:旧茶棚｜情绪:警惕',
    '~ 角色｜王掌柜｜伤势:左腕擦伤；获得:铜怀表',
    '+ 编年史｜茶棚密谈｜双方约定明晚在码头交货。｜地点:旧茶棚',
    '+ 伏笔｜铜怀表来历｜表盖内刻着陌生编号。',
    '</world_edit>',
    '- 已有条目优先用 ~ 补全（局部追加用「追加:」，状态变化用「位置:/状态:/伤势:/情绪:/装束:/持物:/获得:/失去:」）；若用 + 撞上同分类同名，脚本会自动转为更新且不重复建条、不占新增额度。',
    '- 关系两端可用「主角」或「<user>」代指玩家；若出现未明确但会影响后续一致性的关键歧义，可用 ? 行提问。',
    '- 编年史仅记录改变局势、关系或人物处境的重要剧情节点（每轮最多 1 条，日常闲聊不记）；伏笔/线索用于追踪未解悬念或任务，解决后用 ~ 标「状态:已解」；编年史与伏笔均不占实体新增额度。',
    '- 正文、对白、旁白都不承担记录职责——只写在正文里不算写入设定。有 <setting_goal> 设定方向时：即使正文无新名字或无变化，也必须按方向写 + / ~；「自动判断」类满足后须写 ! 行报达成。',
  ].join('\n');
}

function listPromptStateFieldLabels(state) {
  const out = ['位置', '状态'];
  const seen = new Set(out);
  const schemaFields = (state && Array.isArray(state.stateFieldsSchema)) ? state.stateFieldsSchema : [];
  for (const fd of schemaFields) {
    if (!fd || !fd.key || fd.key === 'location' || fd.key === 'holding') continue;
    const lbl = (fd.key === 'condition' && fd.label === '状态/伤势')
      ? '伤势'
      : String(fd.label || fd.key).trim();
    if (!lbl || seen.has(lbl)) continue;
    seen.add(lbl);
    out.push(lbl);
  }
  if (!seen.has('持物')) out.push('持物');
  return out;
}

export function buildWorldEditRuleBlock(state) {
  const aliveGoals = listAliveGoals(state);
  const allowAdd = aliveGoals.length > 0;
  const cap = allowAdd ? LIMITS.WE_MAX_NEW_WITH_GOAL : LIMITS.WE_MAX_NEW_DEFAULT;
  const catNames = (state && Array.isArray(state.categories) ? state.categories : [])
    .map((c) => String((c && c.name) || '').trim())
    .filter(Boolean);
  const catLine = catNames.length
    ? `可用分类：${catNames.join('、')}（写同义词也会自动归类）。`
    : '可用分类：世界规则、地理环境、势力组织、角色、器物、历史、其他。';
  const stateLabels = listPromptStateFieldLabels(state).join('、');

  const lines = [
    '<world_edit_rule>',
    '【本轮回复的最后一步 · 世界库同步（前台自动隐藏，绝不影响正文观感）】',
    allowAdd
      ? '写完正文以及预设要求的状态栏/折叠块后，必须在整条回复的绝对最末输出 `<world_edit>...</world_edit>` 区块（只写在正文里不算入库；即使正文没有新名字或变化，也必须落实下方设定方向）。'
      : '写完正文以及预设要求的状态栏/折叠块后，在整条回复的绝对最末输出 `<world_edit>...</world_edit>` 区块（只写在正文里不算入库；仅当本轮纯属过渡闲聊且无任何状态变动、新信息、重要节点与伏笔推进时才可省略）。',
    '逐项对照本轮情况记录（符号照抄示例，勿自造标签）：',
    `1. 角色/对象状态变动（${stateLabels}；物品增减可用 获得:/失去:）→ 用 ~ 更新；`,
    `2. 新出场重要角色/地点/势力/器物（初登场只记正文已露事实，一次性龙套不记）→ 用 + 新建（本轮最多 ${cap} 条新增）；`,
    '3. 改变局势、关系或人物处境的重要剧情节点 → 用 + 编年史（每轮最多 1 条，不占实体新增额度）；',
    '4. 新埋下、推进或解开的伏笔/线索/任务/谜团 → 用 + 伏笔 / ~ 伏笔（不占实体新增额度）。',
  ];

  let hasAutoGoal = false;
  if (allowAdd) {
    lines.push('5. 【必做 · 设定方向行动清单】（正文照常自然推进，不必硬塞进剧情；但设定必须真的写入——只写在正文里不算落实设定，即使本轮正文无新名字也必须在最末 <world_edit> 写出对应 + / ~ / ! 行！）：');
    const shown = aliveGoals.slice(0, 6);
    for (const g of shown) {
      if (g.kind === 'build') {
        const pr = getGoalProgress(state, g);
        const remText = pr ? `还差 ${Math.max(0, pr.need - pr.added)} 条，` : '';
        const catLabel = g.cat ? `「${g.cat}」` : '';
        lines.push(`   · [建设${catLabel}] ${g.text}（${remText}请用 + ${g.cat || '分类'}｜标题｜正文 写入）`);
      } else if (g.kind === 'modify') {
        const catLabel = g.cat ? `「${g.cat}」` : '';
        const target = g.target || '目标条目';
        lines.push(`   · [改写${catLabel}「${target}」] ${g.text}（请用 ~ ${g.cat || '分类'}｜${target}｜追加:... 或 正文:... 写入，原全文见上方 <setting_goal>）`);
      } else {
        hasAutoGoal = true;
        const catLabel = g.cat ? `「${g.cat}」` : '';
        const cleanText = String(g.text || '').replace(/[｜|]/g, ' ').trim();
        lines.push(`   · [自动判断${catLabel}] ${g.text}（用 + 或 ~ 落实，完成后加 ! 设定方向｜${cleanText}｜达成）`);
      }
    }
    if (aliveGoals.length > shown.length) {
      lines.push(`   · （其余 ${aliveGoals.length - shown.length} 条设定方向见上方 <setting_goal>）`);
    }
  }

  lines.push(catLine);
  lines.push(`· 本轮最多 ${cap} 条新增${allowAdd ? '；修改（~）、关系（=）、编年史、伏笔线索与方向达成（!）均不占实体新增额度' : '（有「设定方向」时自动放宽到 3 条；修改（~）、关系（=）、编年史、伏笔线索均不占实体新增额度）'}；写错或超额的行会被脚本拦进「待确认」，不会弄坏已有设定。`);
  lines.push('格式示例（以下仅为格式示例，请按本轮真实剧情填写，切勿照抄示例名）：');
  lines.push('<world_edit>');
  lines.push('~ 角色｜王掌柜｜位置:旧茶棚；情绪:警惕；伤势:左腕擦伤；获得:铜怀表');
  lines.push('+ 编年史｜茶棚夜谈｜双方约定明晚码头交货。｜地点:旧茶棚');
  lines.push('+ 伏笔｜铜怀表来历｜表盖内刻着陌生编号。');
  if (hasAutoGoal) {
    lines.push('! 设定方向｜方向原文｜达成');
  }
  lines.push('</world_edit>');
  lines.push('</world_edit_rule>');
  return lines.join('\n');
}

function buildGoalContextText(state, aliveGoals) {
  const entities = Object.values((state && state.entities) || {});
  if (!entities.length) return '';

  const picked = [];
  const seenIds = new Set();
  const catNameById = new Map(((state && state.categories) || []).map((c) => [c.id, c.name]));

  const pushEnt = (ent) => {
    if (!ent || seenIds.has(ent.id)) return;
    seenIds.add(ent.id);
    picked.push({ ent, catName: catNameById.get(ent.catId) || '其他' });
  };

  const addCat = (catName) => {
    if (!catName) {
      for (const e of entities) pushEnt(e);
      return;
    }
    const targetCat = resolveCategoryByIdOrName(state, catName);
    if (!targetCat) return;
    for (const e of entities) {
      if (e.catId === targetCat.id) pushEnt(e);
    }
  };

  for (const g of aliveGoals) {
    if (g.target) {
      const ref = resolveEntityRef(state, g.target);
      if (ref.entity) pushEnt(ref.entity);
      else addCat(g.cat || '');
    } else if (g.cat) {
      addCat(g.cat);
    } else if (g.kind === 'auto' || g.kind === 'build') {
      addCat('');
    }
  }

  if (!picked.length) return '';
  const CAP = LIMITS.WE_GOAL_CONTEXT_MAX_CHARS || 6000;
  const out = ['【相关现有条目全文（使用 ~ 正文: 整段替换时请保留仍成立的内容；局部补充可用 追加:）】'];
  let used = 0;
  let cut = 0;
  for (const x of picked) {
    const body = String((x.ent.canon && x.ent.canon.summary) || '').replace(/\r\n?/g, '\n').trim();
    const block = `· 分类「${x.catName}」｜标题「${x.ent.name}」\n  正文：${body ? body.replace(/\n/g, '\n        ') : '（空）'}`;
    if (used + block.length > CAP && out.length > 1) {
      cut += 1;
      continue;
    }
    out.push(block);
    used += block.length;
  }
  if (cut > 0) out.push(`（还有 ${cut} 条未列出 —— 本次先只处理已列出的条目）`);
  return out.join('\n');
}

export function buildSettingGoalBlock(state) {
  const alive = listAliveGoals(state);
  if (!alive.length) return '';

  const lines = alive.map((g) => {
    if (g.kind === 'auto') {
      const ref = g.target ? resolveEntityRef(state, g.target) : null;
      const hitCat = ref && ref.entity ? ((state.categories || []).find((c) => c.id === ref.entity.catId)?.name || '') : '';
      let line = `· 自动判断${g.cat ? `「${g.cat}」` : ''}：${g.text}`;
      if (g.target) {
        line += ref && ref.entity
          ? `（目标条目「${ref.entity.name}」在分类「${hitCat}」—— 全文见下方相关现有条目）`
          : `（目标条目「${g.target}」尚未找到）`;
      } else {
        line += '（现有条目全文见下方相关现有条目）';
      }
      line += ` —— 已有能直接满足它的就用 ~ 改写，没有就用 + 新建；满足后在 <world_edit> 写 \`! 设定方向｜${g.text.replace(/[｜|]/g, ' ')}｜达成\`。`;
      return line;
    }
    if (g.kind === 'modify') {
      const ref = g.target ? resolveEntityRef(state, g.target) : null;
      const hitCat = (ref && ref.entity && (state.categories || []).find((c) => c.id === ref.entity.catId)?.name) || g.cat || '';
      const curNote = ref && ref.entity
        ? `（分类「${hitCat}」；全文见下方相关现有条目）`
        : `（尚未找到叫「${g.target || '?'}」的条目 —— 可先用 + 新建它）`;
      return `· 改${hitCat ? `「${hitCat}」` : ''}「${g.target || '未填目标'}」：${g.text}。${curNote} —— 用 ~ ${hitCat || '分类'}｜${g.target || '标题'}｜正文:改后的完整内容（或 追加:补充内容）；不占新增额度；改到位后自动达成。`;
    }
    let line = `· ${g.cat ? `分类「${g.cat}」：` : ''}${g.text}`;
    const pr = getGoalProgress(state, g);
    if (pr) {
      line += `（要新增 ${pr.need} 条；已新增 ${pr.added} 条${pr.added < pr.need ? `，还差 ${pr.need - pr.added} 条` : ''}；原有条目不算进度）`;
    }
    return line;
  });

  const ctxText = buildGoalContextText(state, alive);
  return [
    '<setting_goal>',
    '（作者希望预先建好 / 改好的设定。正文照常自然推进 —— 不必为了它们让谁特意出场、也不必特意提起；但设定要真的建出来 / 改到位：写完正文前逐条核对下面方向与现有条目，缺的用 + 新建、需改的用 ~ 改写；即使正文无新名字或无变化也不能跳过。）',
    '做法：每轮顺手推进 1~3 条直到够数。标「改」的用 ~ 改写对应条目（不占新增额度）；标「自动判断」的自行决定新建或修改，完成后写 ! 行报达成。',
    '目标：',
    lines.join('\n'),
    ctxText,
    '</setting_goal>',
  ].filter(Boolean).join('\n');
}
