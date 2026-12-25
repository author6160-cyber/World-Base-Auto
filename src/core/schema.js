/* ============================================================
 * 世界基底（自动）v4.0 · 核心数据结构与规范化工厂
 * ------------------------------------------------------------
 * 负责四大核心区（世界档案 / 关系图谱 / 两级编年史 / 追踪器）
 * 与场景锚点、设定方向、待裁决队列、事件日志、回收站的创建与规范化。
 * 所有规范化函数均为纯函数，绝不修改传入的原始对象。
 * ============================================================ */
import {
  CATEGORY_ROLES,
  CATEGORY_SYNONYM_MAP,
  DEFAULT_CATEGORIES,
  LIMITS,
  SCHEMA_VERSION,
  USER_TOKEN,
  getGenrePreset,
} from './constants.js';

let randSeq = 0;

export function hashString(str) {
  const s = String(str == null ? '' : str);
  let h = 5381;
  for (let i = 0; i < s.length; i++) {
    h = ((h << 5) + h + s.charCodeAt(i)) & 0x7fffffff;
  }
  return h.toString(36);
}

export function deterministicId(prefix, seed) {
  const p = String(prefix || 'id');
  const s = String(seed == null ? '' : seed);
  return `${p}_${hashString(s)}x${s.length}`;
}

export function randomId(prefix) {
  randSeq += 1;
  const p = String(prefix || 'id');
  return `${p}_${Date.now().toString(36)}${randSeq.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function deepClone(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => deepClone(item));
  const out = {};
  for (const key of Object.keys(value)) {
    const v = value[key];
    if (v !== undefined) out[key] = deepClone(v);
  }
  return out;
}

function canonicalize(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => canonicalize(item));
  const out = {};
  for (const key of Object.keys(value).sort()) {
    const v = value[key];
    if (v !== undefined) out[key] = canonicalize(v);
  }
  return out;
}

export function stableHash(obj) {
  return hashString(JSON.stringify(canonicalize(obj)));
}

/**
 * 计算不含楼层下标的消息指纹：内容哈希 | swipe_id | 长度。
 * 删除前面楼层时指纹不变，编辑或切换 swipe 时指纹必然变化。
 */
export function floorKeyOf(msg) {
  const mes = String(msg && typeof msg.mes === 'string' ? msg.mes : '');
  const swipeId = Number.isFinite(Number(msg && msg.swipe_id)) ? Number(msg.swipe_id) : 0;
  return `${hashString(mes)}|${swipeId}|${mes.length}`;
}

export function stripLegacyRefs(text) {
  return String(text == null ? '' : text).replace(/\[\[([^\]\n]+)\]\]/g, '$1');
}

function clampText(val, maxLen) {
  const s = stripLegacyRefs(val).replace(/\r\n/g, '\n').trim();
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function uniqueStringList(list, maxItems, maxItemLen = 64) {
  const out = [];
  const seen = new Set();
  const arr = Array.isArray(list) ? list : [];
  for (const raw of arr) {
    const s = String(raw == null ? '' : raw).trim().slice(0, maxItemLen);
    if (!s) continue;
    const k = s.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s);
    if (out.length >= maxItems) break;
  }
  return out;
}

export function autoMakeL0(name, catName, canonSummary) {
  const n = String(name || '').trim();
  const firstLine = String(canonSummary || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .find(Boolean) || '';
  const compact = firstLine.replace(/[。；;].*$/, '').trim();
  const prefix = catName ? `${n}(${catName})` : n;
  const raw = compact ? `${prefix}: ${compact}` : prefix;
  return raw.length > LIMITS.MAX_L0 ? raw.slice(0, LIMITS.MAX_L0 - 1) + '…' : raw;
}

export function autoMakeL1(canonSummary) {
  const clean = stripLegacyRefs(canonSummary)
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join('；');
  if (!clean) return '';
  return clean.length > 180 ? clean.slice(0, 179) + '…' : clean;
}

export function createDefaultDirectorState() {
  return {
    enabled: true,
    note: null,
    godMode: { on: false, offFrom: -1 },
    sceneOverrides: {
      at: -1,
      forcePresentIds: [],
      forceAbsentIds: [],
      pinNextIds: [],
      muteNextIds: [],
    },
  };
}

export function createDefaultCategories() {
  return DEFAULT_CATEGORIES.map((c) => ({
    id: c.id,
    name: c.name,
    role: c.role || CATEGORY_ROLES.OTHER,
    fixed: c.fixed === true,
    isRuleCategory: !!c.isRuleCategory,
    order: c.order,
  }));
}

export function createDefaultScene() {
  return {
    inWorldTime: '',
    locationId: null,
    locationName: '',
    presentEntityIds: [],
    atmosphere: '',
    predictedNextIds: [],
    updatedAtFloor: -1,
  };
}

export function createEmptyState(opts = {}) {
  const preset = getGenrePreset(opts.genrePreset || 'general');
  return {
    schemaVersion: SCHEMA_VERSION,
    genrePreset: preset.id,
    stateFieldsSchema: deepClone(preset.stateFields),
    scene: createDefaultScene(),
    categories: createDefaultCategories(),
    entities: {},
    relations: {},
    chronicle: {
      events: [],
      chapters: [],
    },
    threads: {},
    goals: {},
    pendingQueue: [],
    director: createDefaultDirectorState(),
  };
}

export function normalizeSecretNote(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const text = clampText(raw.text, 1000);
  if (!text) return null;
  return {
    id: String(raw.id || deterministicId('sec', text)),
    text,
    knownBy: uniqueStringList(raw.knownBy, 32, 80),
  };
}

export function createEntity(input = {}) {
  const raw = input && typeof input === 'object' ? input : {};
  const catId = String(raw.catId || 'cat_other').trim() || 'cat_other';
  const name = clampText(raw.name, LIMITS.MAX_ENTITY_NAME);
  const id = String(raw.id || (raw.seed ? deterministicId('ent', raw.seed) : randomId('ent')));
  const summary = clampText(raw.canon && raw.canon.summary != null ? raw.canon.summary : (raw.summary || ''), LIMITS.MAX_CANON_SUMMARY);
  const rawSecrets = raw.canon && Array.isArray(raw.canon.secrets) ? raw.canon.secrets : [];
  const secrets = rawSecrets.map((s) => normalizeSecretNote(s)).filter(Boolean);
  const catName = String(raw.catName || '').trim();
  const stateIn = raw.state && typeof raw.state === 'object' ? raw.state : {};
  const fieldsIn = stateIn.fields && typeof stateIn.fields === 'object' ? stateIn.fields : {};
  const fields = {};
  for (const [k, v] of Object.entries(fieldsIn)) {
    const key = String(k || '').trim().slice(0, 48);
    if (!key) continue;
    fields[key] = clampText(v, 240);
  }
  const lodIn = raw.lod && typeof raw.lod === 'object' ? raw.lod : {};
  const l0 = clampText(lodIn.l0, LIMITS.MAX_L0) || autoMakeL0(name, catName, summary);
  const l1 = clampText(lodIn.l1, LIMITS.MAX_L1) || autoMakeL1(summary);
  const flagsIn = raw.flags && typeof raw.flags === 'object' ? raw.flags : {};
  const heatIn = raw.heat && typeof raw.heat === 'object' ? raw.heat : {};
  const pinMode = ['none', 'next', 'always'].includes(flagsIn.pinMode) ? flagsIn.pinMode : 'none';
  const muteMode = ['none', 'next', 'always'].includes(flagsIn.muteMode) ? flagsIn.muteMode : 'none';
  const pinNextAt = pinMode === 'next' && Number.isFinite(Number(flagsIn.pinNextAt)) && Number(flagsIn.pinNextAt) >= 0
    ? Math.floor(Number(flagsIn.pinNextAt))
    : -1;
  const muteNextAt = muteMode === 'next' && Number.isFinite(Number(flagsIn.muteNextAt)) && Number(flagsIn.muteNextAt) >= 0
    ? Math.floor(Number(flagsIn.muteNextAt))
    : -1;
  const visibility = raw.visibility === 'secret' ? 'secret' : 'public';

  return {
    id,
    catId,
    name,
    aliases: uniqueStringList(raw.aliases, LIMITS.MAX_ALIASES, 48),
    tags: uniqueStringList(raw.tags, LIMITS.MAX_TAGS, 32),
    canon: {
      summary,
      secrets,
    },
    state: {
      locationId: stateIn.locationId ? String(stateIn.locationId) : null,
      locationText: clampText(stateIn.locationText, 120),
      statusText: clampText(stateIn.statusText, LIMITS.MAX_STATUS_TEXT),
      fields,
      inventory: uniqueStringList(stateIn.inventory, 64, 80),
      updatedAtFloor: Number.isFinite(Number(stateIn.updatedAtFloor)) ? Number(stateIn.updatedAtFloor) : -1,
    },
    lod: { l0, l1 },
    visibility,
    knownBy: visibility === 'secret' ? uniqueStringList(raw.knownBy, 48, 80) : [],
    flags: {
      enabled: flagsIn.enabled !== false,
      locked: flagsIn.locked === true,
      alwaysOn: flagsIn.alwaysOn === true,
      pinMode,
      muteMode,
      pinNextAt,
      muteNextAt,
    },
    heat: {
      lastMentionFloor: Number.isFinite(Number(heatIn.lastMentionFloor)) ? Number(heatIn.lastMentionFloor) : -1,
      lastSceneFloor: Number.isFinite(Number(heatIn.lastSceneFloor)) ? Number(heatIn.lastSceneFloor) : -1,
    },
    meta: {
      aiCreated: !!(raw.meta && raw.meta.aiCreated),
      stickyHint: Number.isFinite(Number(raw.meta && raw.meta.stickyHint)) ? Number(raw.meta.stickyHint) : 0,
      followHint: !!(raw.meta && raw.meta.followHint),
    },
  };
}

export function normalizeEntity(raw, catMap = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const name = clampText(raw.name, LIMITS.MAX_ENTITY_NAME);
  if (!name) return null;
  const catId = raw.catId && catMap[raw.catId] ? raw.catId : (raw.catId || 'cat_other');
  const catName = (catMap[catId] && catMap[catId].name) || raw.catName || '';
  return createEntity({ ...raw, catId, catName, name });
}

export function createRelation(input = {}) {
  const raw = input && typeof input === 'object' ? input : {};
  const fromId = String(raw.fromId || '').trim();
  const toId = String(raw.toId || '').trim();
  const labelAB = clampText(raw.labelAB, 48);
  const labelBA = clampText(raw.labelBA, 48);
  const visibility = raw.visibility === 'secret' ? 'secret' : 'public';
  const id = String(
    raw.id ||
    (raw.seed ? deterministicId('rel', raw.seed) : deterministicId('rel', `${fromId}|${toId}|${labelAB}|${labelBA}`))
  );
  return {
    id,
    fromId,
    toId,
    labelAB,
    labelBA,
    group: clampText(raw.group || '社会', 24) || '社会',
    note: clampText(raw.note, 300),
    visibility,
    knownBy: visibility === 'secret' ? uniqueStringList(raw.knownBy, 48, 80) : [],
    locked: raw.locked === true,
    updatedAtFloor: Number.isFinite(Number(raw.updatedAtFloor)) ? Number(raw.updatedAtFloor) : -1,
  };
}

export function normalizeRelation(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const rel = createRelation(raw);
  if (!rel.fromId || !rel.toId || rel.fromId === rel.toId) return null;
  if (!rel.labelAB && !rel.labelBA) return null;
  return rel;
}

export function createChronicleEvent(input = {}) {
  const raw = input && typeof input === 'object' ? input : {};
  const title = clampText(raw.title, 120);
  const detail = clampText(raw.detail, 800);
  const visibility = raw.visibility === 'secret' ? 'secret' : 'public';
  const floorKey = String(raw.floorKey || '');
  const id = String(raw.id || (raw.seed ? deterministicId('evt', raw.seed) : deterministicId('evt', `${floorKey}|${title}|${detail}`)));
  return {
    id,
    floorKey,
    floorIndex: Number.isFinite(Number(raw.floorIndex)) ? Number(raw.floorIndex) : -1,
    inWorldTime: clampText(raw.inWorldTime, 64),
    locationId: raw.locationId ? String(raw.locationId) : null,
    participantIds: uniqueStringList(raw.participantIds, 32, 80),
    title,
    detail,
    visibility,
    knownBy: visibility === 'secret' ? uniqueStringList(raw.knownBy, 48, 80) : [],
    chapterId: raw.chapterId ? String(raw.chapterId) : null,
  };
}

export function normalizeChronicleEvent(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const ev = createChronicleEvent(raw);
  if (!ev.title && !ev.detail) return null;
  return ev;
}

export function createChronicleChapter(input = {}) {
  const raw = input && typeof input === 'object' ? input : {};
  const title = clampText(raw.title, 120);
  const floorRange = Array.isArray(raw.floorRange) && raw.floorRange.length === 2
    ? [Number(raw.floorRange[0]) || 0, Number(raw.floorRange[1]) || 0]
    : [0, 0];
  const id = String(raw.id || (raw.seed ? deterministicId('chap', raw.seed) : randomId('chap')));
  return {
    id,
    title,
    floorRange,
    summary: clampText(raw.summary, 1200),
    keyFacts: uniqueStringList(raw.keyFacts, 20, 200),
    entityIds: uniqueStringList(raw.entityIds, 40, 80),
    eventIds: uniqueStringList(raw.eventIds, 100, 80),
  };
}

export function normalizeChronicleChapter(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const ch = createChronicleChapter(raw);
  if (!ch.title && !ch.summary) return null;
  return ch;
}

export function createThread(input = {}) {
  const raw = input && typeof input === 'object' ? input : {};
  const kind = ['foreshadow', 'clue', 'quest', 'mystery'].includes(raw.kind) ? raw.kind : 'foreshadow';
  const status = ['active', 'resolved', 'dormant', 'abandoned'].includes(raw.status) ? raw.status : 'active';
  const title = clampText(raw.title, 120);
  const visibility = raw.visibility === 'secret' ? 'secret' : 'public';
  const id = String(raw.id || (raw.seed ? deterministicId('th', raw.seed) : deterministicId('th', `${kind}|${title}`)));
  const progress = Array.isArray(raw.progress)
    ? raw.progress
        .filter((p) => p && typeof p === 'object' && String(p.note || '').trim())
        .map((p) => ({
          floorKey: String(p.floorKey || ''),
          floorIndex: Number.isFinite(Number(p.floorIndex)) ? Number(p.floorIndex) : -1,
          note: clampText(p.note, 300),
        }))
    : [];
  return {
    id,
    kind,
    title,
    detail: clampText(raw.detail, 800),
    status,
    relatedEntityIds: uniqueStringList(raw.relatedEntityIds, 32, 80),
    visibility,
    knownBy: visibility === 'secret' ? uniqueStringList(raw.knownBy, 48, 80) : [],
    progress,
  };
}

export function normalizeThread(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const th = createThread(raw);
  if (!th.title) return null;
  return th;
}

export function createSettingGoal(input = {}) {
  const raw = input && typeof input === 'object' ? input : {};
  const kind = ['build', 'modify', 'auto'].includes(raw.kind) ? raw.kind : 'build';
  const text = clampText(raw.text, 240);
  const id = String(raw.id || (raw.seed ? deterministicId('goal', raw.seed) : randomId('goal')));
  return {
    id,
    kind,
    text,
    cat: clampText(raw.cat, 48),
    need: kind === 'build' ? Math.max(0, Math.min(99, Number(raw.need) || 0)) : 0,
    target: kind === 'build' ? '' : clampText(raw.target, 80),
    on: raw.on !== false,
    done: raw.done === true,
    from: Number.isFinite(Number(raw.from)) ? Number(raw.from) : 0,
    base: Number.isFinite(Number(raw.base)) ? Number(raw.base) : 0,
    progressNotes: Array.isArray(raw.progressNotes)
      ? raw.progressNotes
          .filter((n) => n && typeof n === 'object')
          .map((n) => ({
            floorKey: String(n.floorKey || ''),
            note: clampText(n.note, 200),
          }))
      : [],
  };
}

export function normalizeSettingGoal(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const g = createSettingGoal(raw);
  if (!g.text) return null;
  return g;
}

export function createPendingChange(input = {}) {
  const raw = input && typeof input === 'object' ? input : {};
  const id = String(raw.id || (raw.seed ? deterministicId('pend', raw.seed) : randomId('pend')));
  return {
    id,
    floorKey: String(raw.floorKey || ''),
    floorIndex: Number.isFinite(Number(raw.floorIndex)) ? Number(raw.floorIndex) : -1,
    riskReason: String(raw.riskReason || 'CONFLICT'),
    status: ['pending', 'accepted', 'rejected'].includes(raw.status) ? raw.status : 'pending',
    op: raw.op ? deepClone(raw.op) : null,
    targetId: raw.targetId ? String(raw.targetId) : null,
    targetName: clampText(raw.targetName, LIMITS.MAX_ENTITY_NAME),
    previewDiff: raw.previewDiff ? deepClone(raw.previewDiff) : null,
    candidates: uniqueStringList(raw.candidates, 16, 80),
    note: clampText(raw.note, 500),
    rawLine: clampText(raw.rawLine, 1200),
    createdAt: Number.isFinite(Number(raw.createdAt)) ? Number(raw.createdAt) : Date.now(),
  };
}

export function normalizePendingChange(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return createPendingChange(raw);
}

export function createEmptyOpsLog() {
  return {
    v: SCHEMA_VERSION,
    basis: null,
    basisFloorIndex: -1,
    basisFloorKey: '',
    patches: {},
    patchOrder: [],
    audit: [],
    lastTurnReport: null,
  };
}

export function createEmptyTrash() {
  return {
    v: SCHEMA_VERSION,
    items: [],
    snapshots: [],
  };
}

function normalizeDirectorInline(raw) {
  const def = createDefaultDirectorState();
  if (!raw || typeof raw !== 'object') return def;
  const noteRaw = raw.note && typeof raw.note === 'object' ? raw.note : null;
  const noteText = noteRaw ? clampText(noteRaw.text, LIMITS.DIRECTOR_MAX_CHARS) : '';
  const noteAt = noteRaw && Number.isFinite(Number(noteRaw.at)) ? Number(noteRaw.at) : -1;
  const godRaw = raw.godMode && typeof raw.godMode === 'object' ? raw.godMode : {};
  const ovRaw = raw.sceneOverrides && typeof raw.sceneOverrides === 'object' ? raw.sceneOverrides : {};
  return {
    enabled: raw.enabled !== false,
    note: noteText ? { at: noteAt, text: noteText } : null,
    godMode: {
      on: godRaw.on === true,
      offFrom: Number.isFinite(Number(godRaw.offFrom)) ? Number(godRaw.offFrom) : -1,
    },
    sceneOverrides: {
      at: Number.isFinite(Number(ovRaw.at)) ? Number(ovRaw.at) : -1,
      forcePresentIds: uniqueStringList(ovRaw.forcePresentIds, 32, 80),
      forceAbsentIds: uniqueStringList(ovRaw.forceAbsentIds, 32, 80),
      pinNextIds: uniqueStringList(ovRaw.pinNextIds, 32, 80),
      muteNextIds: uniqueStringList(ovRaw.muteNextIds, 32, 80),
    },
  };
}

export function normalizeState(raw) {
  if (!raw || typeof raw !== 'object') return createEmptyState();
  const preset = getGenrePreset(raw.genrePreset || 'general');
  const fixedById = new Map(DEFAULT_CATEGORIES.map((c) => [c.id, c]));
  const categories = [];
  const catMap = {};
  const rawCats = Array.isArray(raw.categories) && raw.categories.length
    ? raw.categories
    : DEFAULT_CATEGORIES;
  rawCats.forEach((c, idx) => {
    if (!c || typeof c !== 'object') return;
    let name = clampText(c.name, 40);
    if (!name) return;
    const id = String(c.id || deterministicId('cat', name));
    if (catMap[id]) return;
    const fixedDef = fixedById.get(id) || null;
    // 旧版 v4.0 的 cat_char 若仍显示「人物」，自动无损升级为「角色」
    if (id === 'cat_char' && name === '人物') {
      name = '角色';
    }
    const role = fixedDef ? fixedDef.role : inferCategoryRole({ ...c, id, name });
    const normCat = {
      id,
      name,
      role,
      fixed: Boolean(fixedDef),
      isRuleCategory: fixedDef ? !!fixedDef.isRuleCategory : (c.isRuleCategory === true || role === CATEGORY_ROLES.RULE || name === '世界规则'),
      order: Number.isFinite(Number(c.order)) ? Number(c.order) : idx,
    };
    categories.push(normCat);
    catMap[id] = normCat;
  });
  // 确保 7 个核心固定分类始终齐全（ID 稳定、不丢失）
  for (const def of DEFAULT_CATEGORIES) {
    if (!catMap[def.id]) {
      const fixedCat = {
        id: def.id,
        name: def.name,
        role: def.role,
        fixed: true,
        isRuleCategory: !!def.isRuleCategory,
        order: def.order,
      };
      categories.push(fixedCat);
      catMap[def.id] = fixedCat;
    }
  }
  categories.sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));

  const stateFieldsSchema = Array.isArray(raw.stateFieldsSchema) && raw.stateFieldsSchema.length
    ? raw.stateFieldsSchema
        .filter((f) => f && typeof f === 'object' && String(f.key || '').trim())
        .map((f) => ({
          key: String(f.key).trim().slice(0, 48),
          label: clampText(f.label || f.key, 32),
          placeholder: clampText(f.placeholder || '', 64),
        }))
    : deepClone(preset.stateFields);

  const entities = {};
  if (raw.entities && typeof raw.entities === 'object') {
    for (const [k, entRaw] of Object.entries(raw.entities)) {
      const ent = normalizeEntity(entRaw && entRaw.id ? entRaw : { ...entRaw, id: k }, catMap);
      if (ent) entities[ent.id] = ent;
    }
  }

  const relations = {};
  if (raw.relations && typeof raw.relations === 'object') {
    for (const [k, relRaw] of Object.entries(raw.relations)) {
      const rel = normalizeRelation(relRaw && relRaw.id ? relRaw : { ...relRaw, id: k });
      if (rel) relations[rel.id] = rel;
    }
  }

  const chronRaw = raw.chronicle && typeof raw.chronicle === 'object' ? raw.chronicle : {};
  const events = Array.isArray(chronRaw.events)
    ? chronRaw.events.map((e) => normalizeChronicleEvent(e)).filter(Boolean)
    : [];
  const chapters = Array.isArray(chronRaw.chapters)
    ? chronRaw.chapters.map((c) => normalizeChronicleChapter(c)).filter(Boolean)
    : [];

  const threads = {};
  if (raw.threads && typeof raw.threads === 'object') {
    for (const [k, thRaw] of Object.entries(raw.threads)) {
      const th = normalizeThread(thRaw && thRaw.id ? thRaw : { ...thRaw, id: k });
      if (th) threads[th.id] = th;
    }
  }

  const goals = {};
  if (raw.goals && typeof raw.goals === 'object') {
    for (const [k, gRaw] of Object.entries(raw.goals)) {
      const g = normalizeSettingGoal(gRaw && gRaw.id ? gRaw : { ...gRaw, id: k });
      if (g) goals[g.id] = g;
    }
  }

  const pendingQueue = Array.isArray(raw.pendingQueue)
    ? raw.pendingQueue.map((p) => normalizePendingChange(p)).filter(Boolean)
    : [];

  const scRaw = raw.scene && typeof raw.scene === 'object' ? raw.scene : {};
  const scene = {
    inWorldTime: clampText(scRaw.inWorldTime, 64),
    locationId: scRaw.locationId ? String(scRaw.locationId) : null,
    locationName: clampText(scRaw.locationName, 80),
    presentEntityIds: uniqueStringList(scRaw.presentEntityIds, 32, 80),
    atmosphere: clampText(scRaw.atmosphere, 240),
    predictedNextIds: uniqueStringList(scRaw.predictedNextIds, 24, 80),
    updatedAtFloor: Number.isFinite(Number(scRaw.updatedAtFloor)) ? Number(scRaw.updatedAtFloor) : -1,
  };

  return {
    schemaVersion: SCHEMA_VERSION,
    genrePreset: preset.id,
    stateFieldsSchema,
    scene,
    categories,
    entities,
    relations,
    chronicle: { events, chapters },
    threads,
    goals,
    pendingQueue,
    director: normalizeDirectorInline(raw.director),
  };
}

const VALID_ROLES = new Set(Object.values(CATEGORY_ROLES));

export function resolveSynonymCategoryId(catIdOrName) {
  const key = String(catIdOrName || '').trim();
  if (!key) return null;
  if (DEFAULT_CATEGORIES.some((c) => c.id === key)) return key;
  const lower = key.toLowerCase();
  return CATEGORY_SYNONYM_MAP[lower] || null;
}

export function inferCategoryRole(cat) {
  if (!cat || typeof cat !== 'object') return CATEGORY_ROLES.OTHER;
  if (cat.role && VALID_ROLES.has(cat.role)) return cat.role;
  const synId = resolveSynonymCategoryId(cat.id) || resolveSynonymCategoryId(cat.name);
  if (synId) {
    const def = DEFAULT_CATEGORIES.find((c) => c.id === synId);
    if (def && def.role) return def.role;
  }
  const name = String(cat.name || '').trim().toLowerCase();
  if (/角色|人物|宠物|灵宠|伙伴|生物|随从|npc|character|person|pet/.test(name)) return CATEGORY_ROLES.CHARACTER;
  if (/势力|组织|宗门|门派|帮派|阵营|家族|机构|公司|部门|faction|org|guild|clan/.test(name)) return CATEGORY_ROLES.FACTION;
  if (/器物|物品|道具|装备|法宝|武器|宝物|载具|信物|典籍|item|artifact|weapon|equip/.test(name)) return CATEGORY_ROLES.ITEM;
  if (/地理|地点|场景|建筑|区域|城市|场所|location|place|geo|region/.test(name)) return CATEGORY_ROLES.LOCATION;
  if (/规则|法则|铁律|世界观|rule/.test(name)) return CATEGORY_ROLES.RULE;
  if (/历史|大事|往事|传说|history|timeline/.test(name)) return CATEGORY_ROLES.HISTORY;
  return CATEGORY_ROLES.OTHER;
}

export function getEntityRole(state, ent) {
  if (!state || !ent) return CATEGORY_ROLES.OTHER;
  const cat = (state.categories || []).find((c) => c.id === ent.catId);
  if (cat) return inferCategoryRole(cat);
  return inferCategoryRole({ id: ent.catId, name: '' });
}

export function isRuleCategory(state, catId) {
  if (!state || !catId) return false;
  const cat = (state.categories || []).find((c) => c.id === catId || c.name === catId);
  return !!(cat && (cat.isRuleCategory === true || cat.role === CATEGORY_ROLES.RULE || cat.name === '世界规则'));
}

export function resolveCategoryByIdOrName(state, catIdOrName) {
  const key = String(catIdOrName || '').trim();
  if (!key || !state || !Array.isArray(state.categories)) return null;
  const lower = key.toLowerCase();
  const direct = state.categories.find((c) => c.id === key)
    || state.categories.find((c) => c.name.toLowerCase() === lower);
  if (direct) return direct;
  const synId = resolveSynonymCategoryId(key);
  if (synId) {
    return state.categories.find((c) => c.id === synId) || null;
  }
  return null;
}

/**
 * 解析实体引用（精确 ID → 大小写不敏感精确名 → 大小写不敏感别名）。
 * 同名歧义时尝试以 preferredCatId 消歧；仍无法唯一确定时返回 status: 'ambiguous'。
 */
export function resolveEntityRef(state, nameOrId, preferredCatId = null) {
  const ref = String(nameOrId || '').trim();
  if (!ref || !state || !state.entities) {
    return { status: 'not_found', entity: null, candidates: [] };
  }
  if (state.entities[ref]) {
    return { status: 'exact', entity: state.entities[ref], candidates: [state.entities[ref].id] };
  }

  const all = Object.values(state.entities);
  const lower = ref.toLowerCase();
  const pickByCat = (list) => {
    if (list.length <= 1 || !preferredCatId) return list;
    const narrowed = list.filter((e) => e.catId === preferredCatId);
    return narrowed.length ? narrowed : list;
  };

  const nameMatches = pickByCat(all.filter((e) => e.name.toLowerCase() === lower));
  if (nameMatches.length === 1) {
    return { status: 'exact', entity: nameMatches[0], candidates: [nameMatches[0].id] };
  }
  if (nameMatches.length > 1) {
    return { status: 'ambiguous', entity: null, candidates: nameMatches.map((e) => e.id) };
  }

  const aliasMatches = pickByCat(
    all.filter((e) => Array.isArray(e.aliases) && e.aliases.some((a) => a.toLowerCase() === lower))
  );
  if (aliasMatches.length === 1) {
    return { status: 'alias', entity: aliasMatches[0], candidates: [aliasMatches[0].id] };
  }
  if (aliasMatches.length > 1) {
    return { status: 'ambiguous', entity: null, candidates: aliasMatches.map((e) => e.id) };
  }

  return { status: 'not_found', entity: null, candidates: [] };
}

const INTERNAL_ID_RE = /^(?:ent|th|rel|cat|ev|ch|goal|pend)_[a-z0-9_]+$/i;

/**
 * 将待确认条目的目标对象解析为可读中文名称，避免把 ent_xxx 等内部 ID 暴露给玩家。
 */
export function resolvePendingTargetDisplay(state, pendingItem) {
  if (!pendingItem || typeof pendingItem !== 'object') return '待确认项';
  const lookup = (raw) => {
    const ref = String(raw || '').trim();
    if (!ref) return '';
    if (ref === USER_TOKEN) return '主角';
    if (state && state.entities && state.entities[ref] && state.entities[ref].name) {
      return state.entities[ref].name;
    }
    if (state && state.threads && state.threads[ref] && state.threads[ref].title) {
      return state.threads[ref].title;
    }
    const entRes = resolveEntityRef(state, ref);
    if (entRes.entity && entRes.entity.name) return entRes.entity.name;
    if (INTERNAL_ID_RE.test(ref)) return '';
    return ref;
  };
  return lookup(pendingItem.targetId) || lookup(pendingItem.targetName) || '待确认项';
}
