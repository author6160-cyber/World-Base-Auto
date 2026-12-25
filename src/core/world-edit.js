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

export const WE_OPEN_RE = new RegExp(`[<＜]\\s*(?:${WE_TAG_ALIASES})\\s*[>＞]`, 'i');
const WE_CLOSE_RE = new RegExp(`[<＜]\\s*[\\/／]\\s*(?:${WE_TAG_ALIASES})\\s*[>＞]`, 'i');
const WE_BLOCK_GLOBAL_RE = new RegExp(
  `[<＜]\\s*(?:${WE_TAG_ALIASES})\\s*[>＞]([\\s\\S]*?)[<＜]\\s*[\\/／]\\s*(?:${WE_TAG_ALIASES})\\s*[>＞]`,
  'gi'
);
const WE_STRIP_BLOCK_RE = new RegExp(
  `(^[ \\t]*|<\\/tableEdit>[ \\t]*)[<＜]\\s*(?:${WE_TAG_ALIASES})\\s*[>＞][\\s\\S]*?[<＜]\\s*[\\/／]\\s*(?:${WE_TAG_ALIASES})\\s*[>＞][ \\t]*`,
  'gim'
);
const WE_STRIP_INLINE_RE = new RegExp(
  `[<＜]\\s*(?:${WE_TAG_ALIASES})\\s*[>＞][\\s\\S]*?[<＜]\\s*[\\/／]\\s*(?:${WE_TAG_ALIASES})\\s*[>＞]`,
  'gi'
);
const WE_STREAM_TAIL_RE = new RegExp(
  `(^[ \\t]*|\\n[ \\t]*|<\\/tableEdit>[ \\t]*)[<＜]\\s*(?:${WE_TAG_ALIASES})\\s*[>＞][\\s\\S]*$`,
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
 * 从展示文本或发给模型的历史文本中剥离 <world_edit> 区块（含全角与中文别名）。
 * streaming=true 时连同末尾尚未闭合的开标签一并隐去，防流式输出闪现。
 */
export function stripWorldEdit(text, opts = {}) {
  const raw = String(text == null ? '' : text);
  if (!raw || !WE_OPEN_RE.test(raw)) return raw;
  let out = raw.replace(WE_STRIP_BLOCK_RE, '$1');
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
    const line = rawLine.trim();
    if (!line) continue;
    if (/^(?:\/\/|<!--|-->|```)/.test(line)) continue;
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
      const k = parts[1].search(/(?:正文|追加|补充|状态|位置|别名|标题|名称|触发|触发词|粘性|跟随|停用|进展|进度|说明|详情|关联|人物|参与|时间|地点|秘密|隐秘|知情)\s*[:：]/);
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
      let statusText;
      let locationText;
      let stickyHint;
      for (let i = 3; i < parts.length; i++) {
        const kv = weKV(parts[i]);
        if (!kv) continue;
        const k = kv.k.replace(/\s+/g, '');
        if (k === '别名' || k === '触发' || k === '触发词') {
          for (const a of splitAliasesCsv(kv.v)) {
            if (a !== title && !aliases.includes(a)) aliases.push(a);
          }
        } else if (k === '状态') {
          statusText = kv.v;
        } else if (k === '位置') {
          locationText = kv.v;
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
        if (statusText !== undefined || locationText !== undefined) {
          const patchState = {
            op: OP_TYPES.ENTITY_PATCH_STATE,
            catId: catObj.id,
            target: existingSameCat.id,
            patch: {
              ...(statusText !== undefined ? { statusText } : {}),
              ...(locationText !== undefined ? { locationText } : {}),
            },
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

      const createOp = {
        op: OP_TYPES.ENTITY_CREATE,
        catId: catObj.id,
        cat: catObj.name,
        name: title,
        summary: body,
        aliases,
        ...(statusText !== undefined || locationText !== undefined
          ? {
              state: {
                ...(statusText !== undefined ? { statusText } : {}),
                ...(locationText !== undefined ? { locationText } : {}),
              },
            }
          : {}),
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
      const title = String(parts[1] || '').trim();
      const catObj = catRaw ? resolveCategoryByIdOrName(simState, catRaw) : null;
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
      for (let i = 2; i < parts.length; i++) {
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
        } else if (k === '状态') {
          statePatch.statusText = kv.v;
          hasState = true;
        } else if (k === '位置') {
          statePatch.locationText = kv.v;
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
          note: '未识别到可更新字段（支持 正文: / 追加: / 状态: / 位置: / 别名: / 名称: / 停用:）',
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
      const catRaw = String(parts[0] || '').trim();
      const title = String(parts[1] || '').trim();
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
    '■ 设定写入协议（<world_edit> 区块；前台自动隐藏，脚本读取）',
    '- 格式（一行一条，全角｜分隔，放在正文最末）：',
    '+ 分类｜标题｜正文[｜别名:a,b][｜状态:当前状态][｜位置:当前位置][｜关系:某人（称谓）]',
    '~ 分类｜标题｜追加:补充内容（或 正文:完整新正文 / 状态:新状态 / 位置:新位置 / 别名:a,b / 停用:是）',
    '+ 编年史｜事件标题｜简明经过[｜时间:当前时间][｜地点:地点][｜人物:甲,乙]',
    '+ 伏笔｜标题｜说明[｜关联:甲,乙]（分类也可用 线索 / 任务 / 谜团）',
    '~ 伏笔｜标题｜进展:最新进展[｜状态:活跃/休眠/已解/已弃]',
    '- 分类｜标题',
    '= 甲｜乙｜甲称:称谓[｜乙称:称谓]',
    '? 对象｜问题',
    '! 设定方向｜方向原文｜达成',
    '- 例：',
    '<world_edit>',
    '+ 角色｜掌柜｜收货的中间人，抽两成。｜别名:老周',
    '</world_edit>',
    '- 已有条目优先用 ~ 补全（局部追加用「追加:」，状态变化用「状态:」）；若用 + 撞上同分类同名，脚本会自动转为更新且不重复建条、不占新增额度。',
    '- 关系两端可用「主角」或「<user>」代指玩家；若出现未明确但会影响后续一致性的关键歧义，可用 ? 行提问。',
    '- 编年史仅记录改变局势、关系或人物处境的重要剧情节点（每轮最多 1 条，日常闲聊不记）；伏笔/线索用于追踪未解悬念或任务，解决后用 ~ 标「状态:已解」；编年史与伏笔均不占实体新增额度。',
    '- 有 <setting_goal> 设定方向时：即使正文无新名字或无变化，也必须按方向写 + / ~；「自动判断」类满足后须写 ! 行报达成。',
  ].join('\n');
}

export function buildWorldEditRuleBlock(state) {
  const allowAdd = hasActiveGoals(state);
  const cap = allowAdd ? LIMITS.WE_MAX_NEW_WITH_GOAL : LIMITS.WE_MAX_NEW_DEFAULT;
  const catNames = (state && Array.isArray(state.categories) ? state.categories : [])
    .map((c) => String((c && c.name) || '').trim())
    .filter(Boolean);
  const catLine = catNames.length
    ? `可用分类：${catNames.join('、')}（写同义词也会自动归类）。`
    : '可用分类：世界规则、地理环境、势力组织、角色、器物、历史、其他。';

  const firstLine = allowAdd
    ? `【这轮写完后，最后一步】本轮有「设定方向」在跟踪（见 <setting_goal>）—— **必须**按它更新设定后再收尾 <world_edit>：缺的用 + 新建（本轮最多 ${cap} 条），要改的用 ~ 改写；**即使正文没有新名字或没有变化，也必须在正文最末写 <world_edit>**。若正文另有重要新设定或状态变化，一并记录。`
    : '【这轮写完后，最后一步】仅当本轮出现值得长期记住的新重要角色/器物/势力/地点、已有条目状态或设定发生实质变化、重要剧情转折（记入编年史）、新伏笔/线索推进、或需纠正偏差时，在正文最末写 <world_edit> 区块（初登场对象只记正文已露事实，一次性龙套与日常闲聊不记；**没有变化就不写**）。';

  return [
    '<world_edit_rule>',
    firstLine,
    catLine,
    `· 本轮最多 ${cap} 条新增${allowAdd ? '；修改（~）、关系（=）、编年史、伏笔线索与方向达成（!）均不占实体新增额度' : '（有「设定方向」时自动放宽到 3 条；修改（~）、关系（=）、编年史、伏笔线索均不占实体新增额度）'}；写错或超额的行会被脚本拦进「待确认」，不会弄坏已有设定。`,
    '</world_edit_rule>',
  ].join('\n');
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
