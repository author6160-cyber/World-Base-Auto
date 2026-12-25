/* ============================================================
 * 世界基底（自动）v4.0 · 零依赖强 Schema 校验与动静分权治理
 * ------------------------------------------------------------
 * 吸收 MVU 生态「强类型校验 + 原子化 Patch」工程基因：
 *   1. 提供零依赖类 Zod 校验原语 v；
 *   2. extractJsonPayload() 容错提取（去 <think> / 代码围栏 / 尾逗号）；
 *   3. validateSubApiExtraction() 逐条局部容错（坏一条不炸整批）；
 *   4. classifyOpGovernance() 严格落实设计方案 6.1 动静分权拦截矩阵。
 * ============================================================ */
import { HIGH_RISK_REASONS, LIMITS, OP_TYPES, USER_TOKEN } from './constants.js';
import { deepClone, isRuleCategory, resolveCategoryByIdOrName, resolveEntityRef } from './schema.js';

const ALL_OPS = new Set(Object.values(OP_TYPES));

/* ---------- 1. 零依赖类 Zod 校验原语 ---------- */

function ok(value) {
  return { ok: true, value };
}

function fail(error) {
  return { ok: false, error };
}

export const v = {
  string(opts = {}) {
    const min = opts.min != null ? opts.min : 0;
    const max = opts.max != null ? opts.max : 4000;
    const trim = opts.trim !== false;
    const clamp = opts.clamp === true;
    return {
      parse(val, path = 'value') {
        if (typeof val !== 'string') return fail(`${path} 必须是字符串`);
        let s = trim ? val.trim() : val;
        if (s.length < min) return fail(`${path} 长度不能小于 ${min}`);
        if (s.length > max) {
          if (clamp) s = s.slice(0, max);
          else return fail(`${path} 长度不能超过 ${max}`);
        }
        return ok(s);
      },
    };
  },
  scalarString(opts = {}) {
    const inner = v.string(opts);
    return {
      parse(val, path = 'value') {
        if (typeof val === 'number' && Number.isFinite(val)) return inner.parse(String(val), path);
        if (typeof val === 'boolean') return inner.parse(String(val), path);
        return inner.parse(val, path);
      },
    };
  },
  number(opts = {}) {
    const min = opts.min != null ? opts.min : -Infinity;
    const max = opts.max != null ? opts.max : Infinity;
    return {
      parse(val, path = 'value') {
        const n = typeof val === 'number' ? val : Number(val);
        if (!Number.isFinite(n)) return fail(`${path} 必须是有效数字`);
        if (n < min || n > max) return fail(`${path} 超出范围 [${min}, ${max}]`);
        return ok(n);
      },
    };
  },
  boolean() {
    return {
      parse(val, path = 'value') {
        if (typeof val !== 'boolean') return fail(`${path} 必须是布尔值`);
        return ok(val);
      },
    };
  },
  enumOf(allowed) {
    const set = new Set(allowed);
    return {
      parse(val, path = 'value') {
        if (!set.has(val)) return fail(`${path} 必须是 [${allowed.join('|')}] 之一`);
        return ok(val);
      },
    };
  },
  array(itemSchema, opts = {}) {
    const max = opts.max != null ? opts.max : 64;
    return {
      parse(val, path = 'value') {
        if (!Array.isArray(val)) return fail(`${path} 必须是数组`);
        if (val.length > max) return fail(`${path} 元素数量超过上限 ${max}`);
        const out = [];
        for (let i = 0; i < val.length; i++) {
          const r = itemSchema.parse(val[i], `${path}[${i}]`);
          if (!r.ok) return r;
          out.push(r.value);
        }
        return ok(out);
      },
    };
  },
  record(valSchema, opts = {}) {
    const maxKeys = opts.maxKeys != null ? opts.maxKeys : 32;
    return {
      parse(val, path = 'value') {
        if (!val || typeof val !== 'object' || Array.isArray(val)) {
          return fail(`${path} 必须是对象`);
        }
        const keys = Object.keys(val);
        if (keys.length > maxKeys) return fail(`${path} 键数量超过上限 ${maxKeys}`);
        const out = {};
        for (const k of keys) {
          const cleanKey = String(k).trim();
          if (!cleanKey) continue;
          const r = valSchema.parse(val[k], `${path}.${cleanKey}`);
          if (!r.ok) return r;
          out[cleanKey] = r.value;
        }
        return ok(out);
      },
    };
  },
  optional(inner) {
    return {
      parse(val, path = 'value') {
        if (val === undefined || val === null) return ok(undefined);
        return inner.parse(val, path);
      },
    };
  },
  object(shape) {
    return {
      parse(val, path = 'value') {
        if (!val || typeof val !== 'object' || Array.isArray(val)) {
          return fail(`${path} 必须是对象`);
        }
        const out = {};
        for (const [k, schema] of Object.entries(shape)) {
          const r = schema.parse(val[k], `${path}.${k}`);
          if (!r.ok) return r;
          if (r.value !== undefined) out[k] = r.value;
        }
        return ok(out);
      },
    };
  },
};

/* ---------- 2. 容错 JSON 提取 ---------- */

function findBalancedJsonObject(str) {
  let start = -1;
  let depth = 0;
  let inStr = false;
  let escaped = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (inStr) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      continue;
    }
    if (ch === '{') {
      if (depth === 0) start = i;
      depth += 1;
    } else if (ch === '}' && depth > 0) {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        return str.slice(start, i + 1);
      }
    }
  }
  return null;
}

function stripTrailingCommas(jsonText) {
  let out = '';
  let inStr = false;
  let escaped = false;
  for (let i = 0; i < jsonText.length; i++) {
    const ch = jsonText[i];
    if (inStr) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      out += ch;
      continue;
    }
    if (ch === ',') {
      let j = i + 1;
      while (j < jsonText.length && /\s/.test(jsonText[j])) j++;
      if (jsonText[j] === '}' || jsonText[j] === ']') continue;
    }
    out += ch;
  }
  return out;
}

export function looksLikeTruncatedJson(rawText) {
  if (typeof rawText !== 'string') return false;
  let text = rawText.replace(/^\uFEFF/, '');
  text = text.replace(/<think>[\s\S]*?<\/think>/gi, '');
  text = text.replace(/<thinking>[\s\S]*?<\/thinking>/gi, '');
  text = text.trim();
  if (!text) return false;
  if (/<think(?:ing)?>/i.test(text)) return true;
  const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch
    ? fenceMatch[1].trim()
    : text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  if (candidate.includes('{') && !findBalancedJsonObject(candidate)) return true;
  if (text.includes('{') && !findBalancedJsonObject(text)) return true;
  return false;
}

export function extractJsonPayload(rawText) {
  if (typeof rawText !== 'string') {
    return { ok: false, data: null, error: '响应不是字符串', cleaned: '' };
  }
  let text = rawText.replace(/^\uFEFF/, '');
  // 剥离推理模型的思考链标签
  text = text.replace(/<think>[\s\S]*?<\/think>/gi, '');
  text = text.replace(/<thinking>[\s\S]*?<\/thinking>/gi, '');
  text = text.trim();
  if (!text) {
    return { ok: false, data: null, error: '响应内容为空', cleaned: '' };
  }
  if (/<think(?:ing)?>/i.test(text)) {
    return { ok: false, data: null, error: '模型思考过程未结束即被截断', cleaned: '', truncatedHint: true };
  }

  const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch
    ? fenceMatch[1].trim()
    : text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();

  const tryParse = (s) => {
    try {
      return { ok: true, data: JSON.parse(s), cleaned: s };
    } catch (err) {
      const noTrailing = stripTrailingCommas(s);
      try {
        return { ok: true, data: JSON.parse(noTrailing), cleaned: noTrailing };
      } catch (err2) {
        return { ok: false, error: err2.message || 'JSON 解析失败', cleaned: noTrailing };
      }
    }
  };

  let attempt = tryParse(candidate);
  if (attempt.ok && attempt.data && typeof attempt.data === 'object' && !Array.isArray(attempt.data)) {
    return { ok: true, data: attempt.data, error: null, cleaned: attempt.cleaned };
  }

  const balanced = findBalancedJsonObject(candidate) || findBalancedJsonObject(text);
  if (!balanced) {
    const truncatedHint = candidate.includes('{') || text.includes('{');
    return {
      ok: false,
      data: null,
      error: attempt.error || '未找到合法 JSON 对象',
      cleaned: candidate,
      ...(truncatedHint ? { truncatedHint: true } : {}),
    };
  }
  attempt = tryParse(balanced);
  if (attempt.ok && attempt.data && typeof attempt.data === 'object' && !Array.isArray(attempt.data)) {
    return { ok: true, data: attempt.data, error: null, cleaned: attempt.cleaned };
  }
  return { ok: false, data: null, error: attempt.error || 'JSON 对象解析失败', cleaned: balanced };
}

/* ---------- 3. Typed Patch Schema 定义 ---------- */

const strList = (max = 24, itemMax = 80) => v.optional(v.array(v.string({ min: 1, max: itemMax }), { max }));
const visibilitySchema = v.optional(v.enumOf(['public', 'secret']));

const OP_SCHEMAS = {
  [OP_TYPES.ENTITY_CREATE]: v.object({
    op: v.enumOf([OP_TYPES.ENTITY_CREATE]),
    cat: v.optional(v.string({ min: 1, max: 40 })),
    catId: v.optional(v.string({ min: 1, max: 64 })),
    name: v.string({ min: 1, max: LIMITS.MAX_ENTITY_NAME }),
    summary: v.optional(v.string({ min: 0, max: LIMITS.MAX_CANON_SUMMARY, clamp: true })),
    aliases: strList(LIMITS.MAX_ALIASES, 48),
    tags: strList(LIMITS.MAX_TAGS, 32),
    l0: v.optional(v.string({ min: 1, max: LIMITS.MAX_L0, clamp: true })),
    l1: v.optional(v.string({ min: 1, max: LIMITS.MAX_L1, clamp: true })),
    state: v.optional(
      v.object({
        locationText: v.optional(v.string({ max: 120, clamp: true })),
        statusText: v.optional(v.string({ max: LIMITS.MAX_STATUS_TEXT, clamp: true })),
        fields: v.optional(v.record(v.scalarString({ max: 240, clamp: true }), { maxKeys: 24 })),
        inventory: strList(32, 80),
      })
    ),
    visibility: visibilitySchema,
    knownBy: strList(32, 80),
    reason: v.optional(v.string({ max: 240, clamp: true })),
  }),

  [OP_TYPES.ENTITY_PATCH_STATE]: v.object({
    op: v.enumOf([OP_TYPES.ENTITY_PATCH_STATE]),
    target: v.string({ min: 1, max: LIMITS.MAX_ENTITY_NAME }),
    cat: v.optional(v.string({ min: 1, max: 40 })),
    patch: v.object({
      locationText: v.optional(v.string({ max: 120, clamp: true })),
      statusText: v.optional(v.string({ max: LIMITS.MAX_STATUS_TEXT, clamp: true })),
      fields: v.optional(v.record(v.scalarString({ max: 240, clamp: true }), { maxKeys: 24 })),
      inventorySet: strList(32, 80),
      inventoryAdd: strList(24, 80),
      inventoryRemove: strList(24, 80),
    }),
    reason: v.optional(v.string({ max: 240, clamp: true })),
  }),

  [OP_TYPES.ENTITY_PATCH_CANON]: v.object({
    op: v.enumOf([OP_TYPES.ENTITY_PATCH_CANON]),
    target: v.string({ min: 1, max: LIMITS.MAX_ENTITY_NAME }),
    catId: v.optional(v.string({ min: 1, max: 64 })),
    cat: v.optional(v.string({ min: 1, max: 40 })),
    canonSummary: v.optional(v.string({ min: 1, max: LIMITS.MAX_CANON_SUMMARY, clamp: true })),
    canonAppend: v.optional(v.string({ min: 1, max: 1200, clamp: true })),
    renameTo: v.optional(v.string({ min: 1, max: LIMITS.MAX_ENTITY_NAME, clamp: true })),
    aliases: strList(LIMITS.MAX_ALIASES, 48),
    enabled: v.optional(v.boolean()),
    stickyHint: v.optional(v.number({ min: 0, max: 9 })),
    l0: v.optional(v.string({ min: 1, max: LIMITS.MAX_L0, clamp: true })),
    l1: v.optional(v.string({ min: 1, max: LIMITS.MAX_L1, clamp: true })),
    visibility: visibilitySchema,
    knownBy: strList(32, 80),
    riskHint: v.optional(v.string({ max: 64 })),
    reason: v.optional(v.string({ max: 240, clamp: true })),
  }),

  [OP_TYPES.ENTITY_DELETE]: v.object({
    op: v.enumOf([OP_TYPES.ENTITY_DELETE]),
    target: v.string({ min: 1, max: LIMITS.MAX_ENTITY_NAME }),
    cat: v.optional(v.string({ min: 1, max: 40 })),
    reason: v.optional(v.string({ max: 240, clamp: true })),
  }),

  [OP_TYPES.RELATION_UPSERT]: v.object({
    op: v.enumOf([OP_TYPES.RELATION_UPSERT]),
    from: v.string({ min: 1, max: LIMITS.MAX_ENTITY_NAME }),
    to: v.string({ min: 1, max: LIMITS.MAX_ENTITY_NAME }),
    labelAB: v.string({ min: 1, max: 48 }),
    labelBA: v.optional(v.string({ max: 48 })),
    group: v.optional(v.string({ min: 1, max: 24 })),
    note: v.optional(v.string({ max: 300, clamp: true })),
    visibility: visibilitySchema,
    knownBy: strList(32, 80),
    reason: v.optional(v.string({ max: 240, clamp: true })),
  }),

  [OP_TYPES.RELATION_DELETE]: v.object({
    op: v.enumOf([OP_TYPES.RELATION_DELETE]),
    from: v.optional(v.string({ min: 1, max: LIMITS.MAX_ENTITY_NAME })),
    to: v.optional(v.string({ min: 1, max: LIMITS.MAX_ENTITY_NAME })),
    labelAB: v.optional(v.string({ max: 48 })),
    relId: v.optional(v.string({ min: 1, max: 80 })),
    reason: v.optional(v.string({ max: 240, clamp: true })),
  }),

  [OP_TYPES.CHRONICLE_APPEND]: v.object({
    op: v.enumOf([OP_TYPES.CHRONICLE_APPEND]),
    title: v.string({ min: 1, max: 120 }),
    detail: v.string({ min: 1, max: 800, clamp: true }),
    inWorldTime: v.optional(v.string({ max: 64 })),
    locationName: v.optional(v.string({ max: 80, clamp: true })),
    participants: strList(24, 80),
    visibility: visibilitySchema,
    knownBy: strList(32, 80),
  }),

  [OP_TYPES.THREAD_UPSERT]: v.object({
    op: v.enumOf([OP_TYPES.THREAD_UPSERT]),
    id: v.optional(v.string({ min: 1, max: 80 })),
    kind: v.optional(v.enumOf(['foreshadow', 'clue', 'quest', 'mystery'])),
    title: v.string({ min: 1, max: 120 }),
    detail: v.optional(v.string({ max: 800, clamp: true })),
    status: v.optional(v.enumOf(['active', 'resolved', 'dormant', 'abandoned'])),
    relatedNames: strList(24, 80),
    progressNote: v.optional(v.string({ max: 300, clamp: true })),
    visibility: visibilitySchema,
    knownBy: strList(32, 80),
  }),

  [OP_TYPES.GOAL_PROGRESS]: v.object({
    op: v.enumOf([OP_TYPES.GOAL_PROGRESS]),
    goalId: v.optional(v.string({ min: 1, max: 80 })),
    goalText: v.optional(v.string({ min: 1, max: 240 })),
    done: v.optional(v.boolean()),
    note: v.optional(v.string({ max: 200, clamp: true })),
  }),

  [OP_TYPES.ALIAS_ADD]: v.object({
    op: v.enumOf([OP_TYPES.ALIAS_ADD]),
    target: v.string({ min: 1, max: LIMITS.MAX_ENTITY_NAME }),
    cat: v.optional(v.string({ min: 1, max: 40 })),
    aliases: v.array(v.string({ min: 1, max: 48 }), { max: LIMITS.MAX_ALIASES }),
  }),
};

const SCENE_SCHEMA = v.object({
  inWorldTime: v.optional(v.string({ max: 64 })),
  locationName: v.optional(v.string({ max: 80, clamp: true })),
  presentNames: strList(24, 80),
  atmosphere: v.optional(v.string({ max: 240, clamp: true })),
});

const CONFLICT_SCHEMA = v.object({
  target: v.optional(v.string({ max: LIMITS.MAX_ENTITY_NAME })),
  desc: v.string({ min: 1, max: 500, clamp: true }),
  suggestion: v.optional(v.string({ max: 300, clamp: true })),
});

const QUESTION_SCHEMA = v.object({
  target: v.optional(v.string({ max: LIMITS.MAX_ENTITY_NAME })),
  question: v.string({ min: 1, max: 500, clamp: true }),
});

const SELECTOR_SCHEMA = v.object({
  l2: strList(40, 80),
  l1: strList(60, 80),
  drop: strList(80, 80),
  reason: v.optional(v.string({ max: 240 })),
});

export function validateOp(rawOp, idx = 0) {
  if (!rawOp || typeof rawOp !== 'object' || Array.isArray(rawOp)) {
    return fail(`ops[${idx}] 必须是对象`);
  }
  const opName = rawOp.op;
  if (!ALL_OPS.has(opName)) {
    return fail(`ops[${idx}].op 不受支持：${String(opName)}`);
  }
  const res = OP_SCHEMAS[opName].parse(rawOp, `ops[${idx}]`);
  if (!res.ok) return res;
  const val = res.value;
  if (opName === OP_TYPES.ENTITY_CREATE && val.summary === undefined) {
    val.summary = val.l1 || '';
  }
  if (
    opName === OP_TYPES.ENTITY_PATCH_CANON
    && !val.canonSummary
    && !val.canonAppend
    && !val.renameTo
    && !(Array.isArray(val.aliases) && val.aliases.length)
    && val.enabled === undefined
    && val.stickyHint === undefined
    && !val.l0
    && !val.l1
    && !val.visibility
  ) {
    return fail(`ops[${idx}] (${opName}) 缺少可更新的核心字段`);
  }
  if (opName === OP_TYPES.RELATION_DELETE && !val.relId && !(val.from && val.to)) {
    return fail(`ops[${idx}] (${opName}) 必须提供 relId 或 from+to`);
  }
  if (opName === OP_TYPES.GOAL_PROGRESS && !val.goalId && !val.goalText) {
    return fail(`ops[${idx}] (${opName}) 必须提供 goalId 或 goalText`);
  }
  if (opName === OP_TYPES.ALIAS_ADD && (!val.aliases || !val.aliases.length)) {
    return fail(`ops[${idx}] (${opName}) aliases 不能为空`);
  }
  return ok(val);
}

export function validateSubApiExtraction(rawPayload) {
  if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
    return {
      ok: false,
      error: '提取载荷必须是 JSON 对象',
      scene: null,
      ops: [],
      rejectedOps: [],
      predictedNextIds: [],
      conflicts: [],
      questions: [],
    };
  }

  let scene = null;
  if (rawPayload.scene !== undefined && rawPayload.scene !== null) {
    const sr = SCENE_SCHEMA.parse(rawPayload.scene, 'scene');
    if (sr.ok && Object.keys(sr.value).length) scene = sr.value;
  }

  const ops = [];
  const rejectedOps = [];
  if (Array.isArray(rawPayload.ops)) {
    for (let i = 0; i < rawPayload.ops.length; i++) {
      const r = validateOp(rawPayload.ops[i], i);
      if (r.ok) ops.push(r.value);
      else rejectedOps.push({ index: i, raw: rawPayload.ops[i], error: r.error });
    }
  } else if (rawPayload.ops !== undefined && rawPayload.ops !== null) {
    rejectedOps.push({ index: -1, raw: rawPayload.ops, error: 'ops 必须是数组' });
  }

  const predRes = strList(24, 80).parse(rawPayload.predictedNextIds, 'predictedNextIds');
  const predictedNextIds = predRes.ok && predRes.value ? predRes.value : [];

  const conflicts = [];
  if (Array.isArray(rawPayload.conflicts)) {
    for (let i = 0; i < rawPayload.conflicts.length; i++) {
      const cr = CONFLICT_SCHEMA.parse(rawPayload.conflicts[i], `conflicts[${i}]`);
      if (cr.ok) conflicts.push(cr.value);
    }
  }

  const questions = [];
  const seenQuestions = new Set();
  const maxQuestions = Math.max(0, Number(LIMITS.MAX_QUESTIONS_PER_FLOOR) || 1);
  if (Array.isArray(rawPayload.questions)) {
    for (let i = 0; i < rawPayload.questions.length; i++) {
      if (questions.length >= maxQuestions) break;
      const qr = QUESTION_SCHEMA.parse(rawPayload.questions[i], `questions[${i}]`);
      if (!qr.ok) continue;
      const dedupKey = `${String(qr.value.target || '').trim().toLowerCase()}|${String(qr.value.question || '').trim().toLowerCase()}`;
      if (seenQuestions.has(dedupKey)) continue;
      seenQuestions.add(dedupKey);
      questions.push(qr.value);
    }
  }

  return {
    ok: true,
    error: null,
    scene,
    ops,
    rejectedOps,
    predictedNextIds,
    conflicts,
    questions,
  };
}

export function validateSelectorResponse(rawPayload) {
  const res = SELECTOR_SCHEMA.parse(rawPayload, 'selector');
  if (!res.ok) return { ok: false, error: res.error, l2: [], l1: [], drop: [], reason: '' };
  return {
    ok: true,
    error: null,
    l2: res.value.l2 || [],
    l1: res.value.l1 || [],
    drop: res.value.drop || [],
    reason: res.value.reason || '',
  };
}

/* ---------- 4. 动静分权治理分类器（设计方案 6.1） ---------- */

function findMatchingRelation(state, op) {
  if (op.relId && state.relations && state.relations[op.relId]) {
    return { status: 'exact', rel: state.relations[op.relId] };
  }
  if (!op.from || !op.to) return { status: 'not_found', rel: null };
  const fromRes = resolveEntityRef(state, op.from);
  const toRes = resolveEntityRef(state, op.to);
  if (fromRes.status === 'ambiguous' || toRes.status === 'ambiguous') {
    return {
      status: 'ambiguous',
      rel: null,
      candidates: [...(fromRes.candidates || []), ...(toRes.candidates || [])],
    };
  }
  if (!fromRes.entity || !toRes.entity) return { status: 'not_found', rel: null };
  const fId = fromRes.entity.id;
  const tId = toRes.entity.id;
  const rels = Object.values(state.relations || {});
  const hit = rels.find((r) => {
    const sameDir = r.fromId === fId && r.toId === tId;
    const revDir = r.fromId === tId && r.toId === fId;
    if (!sameDir && !revDir) return false;
    if (op.labelAB && sameDir && r.labelAB !== op.labelAB) return false;
    if (op.labelAB && revDir && r.labelBA !== op.labelAB && r.labelAB !== op.labelAB) return false;
    return true;
  }) || rels.find((r) => (r.fromId === fId && r.toId === tId) || (r.fromId === tId && r.toId === fId));
  return hit ? { status: 'exact', rel: hit } : { status: 'not_found', rel: null };
}

/**
 * 判定单条原子变更应该自动落地还是拦截进待裁决队列。
 */
export function classifyOpGovernance(state, op, opts = {}) {
  const mode = (opts && opts.mode) || 'workshop';
  const isMainApi = mode === 'main_api';
  const catHint = op.catId || op.cat ? resolveCategoryByIdOrName(state, op.catId || op.cat) : null;
  const preferredCatId = catHint ? catHint.id : null;

  if (op.op === OP_TYPES.ENTITY_DELETE) {
    const ref = resolveEntityRef(state, op.target, preferredCatId);
    if (ref.status === 'ambiguous') {
      return {
        decision: 'pending',
        riskReason: HIGH_RISK_REASONS.AMBIGUOUS_TARGET,
        targetName: op.target,
        candidates: ref.candidates,
        note: `存在多个同名/同别名候选，需人工确认要删除的实体：「${op.target}」`,
      };
    }
    const ent = ref.entity;
    return {
      decision: 'pending',
      riskReason: ent && ent.flags.locked ? HIGH_RISK_REASONS.LOCKED : (ent && isRuleCategory(state, ent.catId) ? HIGH_RISK_REASONS.WORLD_RULE : HIGH_RISK_REASONS.DELETE),
      targetId: ent ? ent.id : null,
      targetName: ent ? ent.name : op.target,
      previewDiff: ent ? { before: deepClone(ent), after: null } : null,
      note: ent && ent.flags.locked ? `实体「${ent.name}」已锁定，删除请求已拦截` : `删除实体需要人工批准：「${ent ? ent.name : op.target}」`,
    };
  }

  if (op.op === OP_TYPES.RELATION_DELETE) {
    const mr = findMatchingRelation(state, op);
    if (mr.status === 'ambiguous') {
      return {
        decision: 'pending',
        riskReason: HIGH_RISK_REASONS.AMBIGUOUS_TARGET,
        candidates: mr.candidates,
        note: '关系端点存在重名歧义，删除请求已拦截',
      };
    }
    const rel = mr.rel;
    return {
      decision: 'pending',
      riskReason: rel && rel.locked ? HIGH_RISK_REASONS.LOCKED : HIGH_RISK_REASONS.DELETE,
      targetId: rel ? rel.id : null,
      targetName: rel ? `${rel.labelAB}/${rel.labelBA}` : `${op.from || ''}↔${op.to || ''}`,
      previewDiff: rel ? { before: deepClone(rel), after: null } : null,
      note: rel && rel.locked ? '关系已锁定，删除请求已拦截' : '删除关系需要人工批准',
    };
  }

  if (op.op === OP_TYPES.ENTITY_CREATE) {
    const targetCat = catHint || resolveCategoryByIdOrName(state, '其他');
    if (targetCat && isRuleCategory(state, targetCat.id)) {
      return {
        decision: 'pending',
        riskReason: HIGH_RISK_REASONS.WORLD_RULE,
        targetName: op.name,
        previewDiff: { before: null, after: { name: op.name, summary: op.summary, cat: targetCat.name } },
        note: `新增「世界规则」条目需要人工审核：「${op.name}」`,
      };
    }
    // 同名已存在且被锁定/规则类时保护
    const existing = resolveEntityRef(state, op.name, targetCat ? targetCat.id : null);
    if (existing.status === 'ambiguous') {
      return {
        decision: 'pending',
        riskReason: HIGH_RISK_REASONS.AMBIGUOUS_TARGET,
        targetName: op.name,
        candidates: existing.candidates,
        note: `已存在多个同名实体，新建「${op.name}」需人工确认`,
      };
    }
    if (existing.entity && existing.entity.flags.locked) {
      return {
        decision: 'pending',
        riskReason: HIGH_RISK_REASONS.LOCKED,
        targetId: existing.entity.id,
        targetName: existing.entity.name,
        note: `实体「${existing.entity.name}」已锁定，新建/覆写请求已拦截`,
      };
    }
    return { decision: 'auto', targetId: existing.entity ? existing.entity.id : null };
  }

  if (op.op === OP_TYPES.ENTITY_PATCH_STATE || op.op === OP_TYPES.ALIAS_ADD || op.op === OP_TYPES.ENTITY_PATCH_CANON) {
    const ref = resolveEntityRef(state, op.target, preferredCatId);
    if (ref.status === 'ambiguous') {
      return {
        decision: 'pending',
        riskReason: HIGH_RISK_REASONS.AMBIGUOUS_TARGET,
        targetName: op.target,
        candidates: ref.candidates,
        note: `目标「${op.target}」匹配到多个实体，已拦截待人工确认`,
      };
    }
    const ent = ref.entity;
    if (!ent) {
      if (op.op === OP_TYPES.ENTITY_PATCH_CANON && catHint && isRuleCategory(state, catHint.id)) {
        return {
          decision: 'pending',
          riskReason: HIGH_RISK_REASONS.WORLD_RULE,
          targetName: op.target,
          note: `涉及「世界规则」变更，已拦截待审核：「${op.target}」`,
        };
      }
      return { decision: 'auto', targetId: null };
    }
    if (ent.flags.locked) {
      return {
        decision: 'pending',
        riskReason: HIGH_RISK_REASONS.LOCKED,
        targetId: ent.id,
        targetName: ent.name,
        previewDiff: op.op === OP_TYPES.ENTITY_PATCH_CANON
          ? { before: ent.canon.summary, after: op.canonSummary || `${ent.canon.summary}\n${op.canonAppend || ''}`.trim() }
          : { before: deepClone(ent.state), after: op.patch ? deepClone(op.patch) : deepClone(op.aliases) },
        note: `实体「${ent.name}」已锁定，自动修改已拦截`,
      };
    }
    if (isRuleCategory(state, ent.catId)) {
      return {
        decision: 'pending',
        riskReason: HIGH_RISK_REASONS.WORLD_RULE,
        targetId: ent.id,
        targetName: ent.name,
        previewDiff: op.op === OP_TYPES.ENTITY_PATCH_CANON
          ? { before: ent.canon.summary, after: op.canonSummary || `${ent.canon.summary}\n${op.canonAppend || ''}`.trim() }
          : { before: ent.state.statusText, after: op.patch && op.patch.statusText || '' },
        note: `修改「世界规则」条目需要人工审核：「${ent.name}」`,
      };
    }
    if (op.op === OP_TYPES.ENTITY_PATCH_CANON) {
      if (isMainApi) {
        return { decision: 'auto', targetId: ent.id };
      }
      const nextSummary = op.canonSummary
        ? op.canonSummary
        : (op.canonAppend ? `${ent.canon.summary}${ent.canon.summary ? '\n' : ''}${op.canonAppend}` : ent.canon.summary);
      return {
        decision: 'pending',
        riskReason: HIGH_RISK_REASONS.CORE_CANON_REWRITE,
        targetId: ent.id,
        targetName: ent.name,
        previewDiff: {
          before: ent.canon.summary,
          after: nextSummary,
          visibilityBefore: ent.visibility,
          visibilityAfter: op.visibility || ent.visibility,
        },
        note: op.reason || `修改已有实体「${ent.name}」的静态核心设定`,
      };
    }
    return { decision: 'auto', targetId: ent.id };
  }

  if (op.op === OP_TYPES.RELATION_UPSERT) {
    const resolveRelEndpoint = (raw) => {
      const ref = String(raw || '').trim();
      if (ref === USER_TOKEN) {
        return { status: 'exact', entity: { id: USER_TOKEN, name: '主角' }, candidates: [USER_TOKEN] };
      }
      return resolveEntityRef(state, raw);
    };
    const fromRes = resolveRelEndpoint(op.from);
    const toRes = resolveRelEndpoint(op.to);
    if (fromRes.status === 'ambiguous' || toRes.status === 'ambiguous') {
      return {
        decision: 'pending',
        riskReason: HIGH_RISK_REASONS.AMBIGUOUS_TARGET,
        targetName: `${op.from}↔${op.to}`,
        candidates: [...(fromRes.candidates || []), ...(toRes.candidates || [])],
        note: `关系两端存在重名歧义：${op.from} ↔ ${op.to}`,
      };
    }
    if (fromRes.entity && toRes.entity) {
      const rels = Object.values(state.relations || {});
      const exactSame = rels.find(
        (r) =>
          r.fromId === fromRes.entity.id &&
          r.toId === toRes.entity.id &&
          r.labelAB === op.labelAB &&
          (!op.labelBA || r.labelBA === op.labelBA)
      );
      if (exactSame) {
        if (exactSame.locked) {
          return {
            decision: 'pending',
            riskReason: HIGH_RISK_REASONS.LOCKED,
            targetId: exactSame.id,
            targetName: `${op.from}↔${op.to}`,
            note: `关系「${op.from} ↔ ${op.to}」已锁定`,
          };
        }
        return { decision: 'auto', targetId: exactSame.id };
      }
      const pairExisting = rels.find(
        (r) =>
          (r.fromId === fromRes.entity.id && r.toId === toRes.entity.id) ||
          (r.fromId === toRes.entity.id && r.toId === fromRes.entity.id)
      );
      if (pairExisting) {
        if (pairExisting.locked) {
          return {
            decision: 'pending',
            riskReason: HIGH_RISK_REASONS.LOCKED,
            targetId: pairExisting.id,
            targetName: `${op.from}↔${op.to}`,
            note: `关系「${op.from} ↔ ${op.to}」已锁定`,
          };
        }
        const isSameDir = pairExisting.fromId === fromRes.entity.id && pairExisting.toId === toRes.entity.id;
        const curAB = isSameDir ? pairExisting.labelAB : pairExisting.labelBA;
        const curBA = isSameDir ? pairExisting.labelBA : pairExisting.labelAB;
        const isEquivalent = op.labelAB === curAB && (!op.labelBA || op.labelBA === curBA);
        if (isEquivalent) {
          return { decision: 'auto', targetId: pairExisting.id };
        }
        const changedAB = op.labelAB && op.labelAB !== curAB;
        const changedBA = op.labelBA !== undefined && op.labelBA !== curBA;
        if (changedAB || changedBA) {
          if (isMainApi) {
            return { decision: 'auto', targetId: pairExisting.id };
          }
          return {
            decision: 'pending',
            riskReason: HIGH_RISK_REASONS.MAJOR_REL_CHANGE,
            targetId: pairExisting.id,
            targetName: `${op.from}↔${op.to}`,
            previewDiff: {
              before: { labelAB: curAB, labelBA: curBA, group: pairExisting.group },
              after: { labelAB: op.labelAB, labelBA: op.labelBA || curBA, group: op.group || pairExisting.group },
            },
            note: `既有关系「${op.from} ↔ ${op.to}」称谓/性质发生实质变动`,
          };
        }
      }
    }
    return { decision: 'auto', targetId: null };
  }

  return { decision: 'auto', targetId: null };
}
