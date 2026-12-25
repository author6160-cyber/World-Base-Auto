/* ============================================================
 * 世界基底（自动）v4.0 · 指纹锚定事件溯源引擎
 * ------------------------------------------------------------
 * 核心保证：
 *   1. 每条 AI 消息的变更补丁按 floorKey (hash|swipe_id|len) 索引，不含楼层下标；
 *   2. 场景锚点、实体核心/状态、别名、关系、编年史、伏笔、设定方向进度、
 *      实体热度（lastMentionFloor / lastSceneFloor）全部纳入重放，
 *      删楼 / 切 swipe / 编辑消息 100% 同步回滚；
 *   3. compactOpsLog() 超窗口自动折叠进滚动 basis，保持 state 哈希严格等价。
 * ============================================================ */
import { HIGH_RISK_REASONS, LIMITS, OP_TYPES, USER_TOKEN } from './constants.js';
import {
  autoMakeL0,
  autoMakeL1,
  createChronicleEvent,
  createEmptyOpsLog,
  createEmptyState,
  createEntity,
  createPendingChange,
  createRelation,
  createThread,
  deepClone,
  deterministicId,
  floorKeyOf,
  inferCategoryRole,
  normalizeState,
  randomId,
  resolveCategoryByIdOrName,
  resolveEntityRef,
} from './schema.js';
import { classifyOpGovernance } from './validator.js';

function appendUnique(list, items, maxLen) {
  const out = Array.isArray(list) ? [...list] : [];
  const seen = new Set(out.map((x) => String(x).toLowerCase()));
  for (const raw of Array.isArray(items) ? items : []) {
    const s = String(raw == null ? '' : raw).trim();
    if (!s) continue;
    const k = s.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s);
    if (out.length >= maxLen) break;
  }
  return out;
}

function removeStrings(list, toRemove) {
  if (!Array.isArray(toRemove) || !toRemove.length) return Array.isArray(list) ? [...list] : [];
  const ban = new Set(toRemove.map((x) => String(x || '').trim().toLowerCase()).filter(Boolean));
  return (Array.isArray(list) ? list : []).filter((x) => !ban.has(String(x || '').trim().toLowerCase()));
}

function ensureCategory(state, catIdOrName, opts = {}) {
  const existing = resolveCategoryByIdOrName(state, catIdOrName || '其他');
  if (existing) return existing;
  const name = String(catIdOrName || '其他').trim().slice(0, 40) || '其他';
  const role = inferCategoryRole({ name });
  if (opts.allowNewCategory === true && state.categories.length < 16) {
    const cat = {
      id: deterministicId('cat', name),
      name,
      role,
      fixed: false,
      isRuleCategory: role === 'rule' || name === '世界规则',
      order: state.categories.length,
    };
    state.categories.push(cat);
    return cat;
  }
  // 默认禁止日常自动提取擅自新建分类：按语义角色静默归入已有固定分类或「其他」
  return (
    state.categories.find((c) => c.fixed && c.role === role) ||
    state.categories.find((c) => c.id === 'cat_other') ||
    state.categories[state.categories.length - 1]
  );
}

function cascadeDeleteEntityRelations(state, entityId) {
  for (const [relId, rel] of Object.entries(state.relations)) {
    if (rel.fromId === entityId || rel.toId === entityId) {
      delete state.relations[relId];
    }
  }
}

function touchMention(ent, floorIndex) {
  if (!ent || !Number.isFinite(Number(floorIndex)) || Number(floorIndex) < 0) return;
  ent.heat.lastMentionFloor = Math.max(ent.heat.lastMentionFloor, Number(floorIndex));
}

function touchScene(ent, floorIndex) {
  if (!ent || !Number.isFinite(Number(floorIndex)) || Number(floorIndex) < 0) return;
  ent.heat.lastSceneFloor = Math.max(ent.heat.lastSceneFloor, Number(floorIndex));
  ent.heat.lastMentionFloor = Math.max(ent.heat.lastMentionFloor, Number(floorIndex));
}

function applyScenePatchMut(state, scenePatch, meta = {}) {
  if (!scenePatch || typeof scenePatch !== 'object') return;
  const floorIndex = Number.isFinite(Number(meta.floorIndex)) ? Number(meta.floorIndex) : -1;
  if (scenePatch.inWorldTime !== undefined) state.scene.inWorldTime = String(scenePatch.inWorldTime || '').trim().slice(0, 64);
  if (scenePatch.atmosphere !== undefined) state.scene.atmosphere = String(scenePatch.atmosphere || '').trim().slice(0, 240);
  if (scenePatch.locationName !== undefined) {
    const locName = String(scenePatch.locationName || '').trim().slice(0, 80);
    state.scene.locationName = locName;
    if (locName) {
      const ref = resolveEntityRef(state, locName);
      if (ref.entity) {
        state.scene.locationId = ref.entity.id;
        touchScene(ref.entity, floorIndex);
      } else {
        state.scene.locationId = null;
      }
    } else {
      state.scene.locationId = null;
    }
  }
  if (Array.isArray(scenePatch.presentNames)) {
    const ids = [];
    const seen = new Set();
    for (const nm of scenePatch.presentNames) {
      const ref = resolveEntityRef(state, nm);
      if (ref.entity && !seen.has(ref.entity.id)) {
        seen.add(ref.entity.id);
        ids.push(ref.entity.id);
        touchScene(ref.entity, floorIndex);
      }
    }
    state.scene.presentEntityIds = ids;
  }
  if (Array.isArray(scenePatch.predictedNextIds)) {
    state.scene.predictedNextIds = scenePatch.predictedNextIds
      .map((raw) => {
        const ref = resolveEntityRef(state, raw);
        return ref.entity ? ref.entity.id : String(raw || '').trim();
      })
      .filter(Boolean)
      .slice(0, 24);
  }
  if (floorIndex >= 0) {
    state.scene.updatedAtFloor = Math.max(state.scene.updatedAtFloor, floorIndex);
  }
}

export function applyScenePatch(state, scenePatch, meta = {}) {
  const next = normalizeState(state);
  applyScenePatchMut(next, scenePatch, meta);
  return next;
}

function applyOpMut(state, op, meta = {}) {
  const floorKey = String(meta.floorKey || '');
  const floorIndex = Number.isFinite(Number(meta.floorIndex)) ? Number(meta.floorIndex) : -1;
  const catHint = op.catId || op.cat ? resolveCategoryByIdOrName(state, op.catId || op.cat) : null;
  const preferredCatId = catHint ? catHint.id : null;

  switch (op.op) {
    case OP_TYPES.ENTITY_CREATE: {
      const cat = ensureCategory(state, op.catId || op.cat || '其他', { allowNewCategory: meta.allowNewCategory === true });
      const existingRef = resolveEntityRef(state, op.name, cat.id);
      if (existingRef.entity) {
        const ent = existingRef.entity;
        if (op.summary) ent.canon.summary = String(op.summary).trim().slice(0, LIMITS.MAX_CANON_SUMMARY);
        if (op.aliases) ent.aliases = appendUnique(ent.aliases, op.aliases, LIMITS.MAX_ALIASES);
        if (op.tags) ent.tags = appendUnique(ent.tags, op.tags, LIMITS.MAX_TAGS);
        ent.lod.l0 = op.l0 || autoMakeL0(ent.name, cat.name, ent.canon.summary);
        ent.lod.l1 = op.l1 || autoMakeL1(ent.canon.summary);
        if (op.state) {
          if (op.state.locationText !== undefined) ent.state.locationText = String(op.state.locationText).trim().slice(0, 120);
          if (op.state.statusText !== undefined) ent.state.statusText = String(op.state.statusText).trim().slice(0, LIMITS.MAX_STATUS_TEXT);
          if (op.state.fields) Object.assign(ent.state.fields, op.state.fields);
          if (op.state.inventory) ent.state.inventory = appendUnique(ent.state.inventory, op.state.inventory, 64);
          if (floorIndex >= 0) ent.state.updatedAtFloor = floorIndex;
        }
        if (op.visibility) {
          ent.visibility = op.visibility;
          ent.knownBy = op.visibility === 'secret' ? appendUnique([], op.knownBy || [], 48) : [];
        }
        touchMention(ent, floorIndex);
        return { applied: true, targetId: ent.id, summary: `更新实体「${ent.name}」` };
      }

      const ent = createEntity({
        id: deterministicId('ent', `${cat.id}|${op.name}`),
        catId: cat.id,
        catName: cat.name,
        name: op.name,
        summary: op.summary || '',
        aliases: op.aliases || [],
        tags: op.tags || [],
        lod: { l0: op.l0 || '', l1: op.l1 || '' },
        state: {
          locationText: op.state && op.state.locationText || '',
          statusText: op.state && op.state.statusText || '',
          fields: op.state && op.state.fields || {},
          inventory: op.state && op.state.inventory || [],
          updatedAtFloor: floorIndex,
        },
        visibility: op.visibility || 'public',
        knownBy: op.knownBy || [],
        heat: { lastMentionFloor: floorIndex, lastSceneFloor: -1 },
        meta: { aiCreated: meta.aiCreated !== false },
      });
      state.entities[ent.id] = ent;
      return { applied: true, targetId: ent.id, summary: `新建${cat.name}「${ent.name}」` };
    }

    case OP_TYPES.ENTITY_PATCH_STATE: {
      const ref = resolveEntityRef(state, op.target, preferredCatId);
      let ent = ref.entity;
      if (!ent) {
        return { applied: false, targetId: null, summary: `未找到实体「${op.target}」` };
      }
      const p = op.patch || {};
      if (p.locationText !== undefined) {
        ent.state.locationText = String(p.locationText).trim().slice(0, 120);
        const locRef = resolveEntityRef(state, ent.state.locationText);
        ent.state.locationId = locRef.entity ? locRef.entity.id : null;
      }
      if (p.statusText !== undefined) ent.state.statusText = String(p.statusText).trim().slice(0, LIMITS.MAX_STATUS_TEXT);
      if (p.fields && typeof p.fields === 'object') {
        for (const [k, val] of Object.entries(p.fields)) {
          ent.state.fields[String(k).trim()] = String(val == null ? '' : val).trim().slice(0, 240);
        }
      }
      if (Array.isArray(p.inventorySet)) {
        ent.state.inventory = appendUnique([], p.inventorySet, 64);
      } else {
        if (Array.isArray(p.inventoryAdd)) {
          ent.state.inventory = appendUnique(ent.state.inventory, p.inventoryAdd, 64);
        }
        if (Array.isArray(p.inventoryRemove)) {
          ent.state.inventory = removeStrings(ent.state.inventory, p.inventoryRemove);
        }
      }
      if (floorIndex >= 0) ent.state.updatedAtFloor = floorIndex;
      touchMention(ent, floorIndex);
      return { applied: true, targetId: ent.id, summary: `状态更新「${ent.name}」` };
    }

    case OP_TYPES.ENTITY_PATCH_CANON: {
      const ref = resolveEntityRef(state, op.target, preferredCatId);
      const ent = ref.entity;
      if (!ent) return { applied: false, targetId: null, summary: `未找到实体「${op.target}」` };
      const oldName = ent.name;
      if (op.renameTo) {
        const nextName = String(op.renameTo).trim().slice(0, LIMITS.MAX_ENTITY_NAME);
        if (nextName && nextName !== ent.name) {
          const dup = Object.values(state.entities).find(
            (e) => e && e.id !== ent.id && e.catId === ent.catId && e.name.toLowerCase() === nextName.toLowerCase()
          );
          if (!dup) {
            ent.name = nextName;
            if (state.scene && state.scene.locationId === ent.id) {
              state.scene.locationName = nextName;
            }
          }
        }
      }
      if (op.canonSummary) {
        ent.canon.summary = String(op.canonSummary).trim().slice(0, LIMITS.MAX_CANON_SUMMARY);
      } else if (op.canonAppend) {
        const add = String(op.canonAppend).trim();
        ent.canon.summary = `${ent.canon.summary}${ent.canon.summary ? '\n' : ''}${add}`.slice(0, LIMITS.MAX_CANON_SUMMARY);
      }
      if (Array.isArray(op.aliases) && op.aliases.length) {
        ent.aliases = appendUnique(ent.aliases, op.aliases, LIMITS.MAX_ALIASES);
      }
      if (op.enabled !== undefined) {
        ent.flags.enabled = op.enabled !== false;
      }
      if (op.stickyHint !== undefined && Number.isFinite(Number(op.stickyHint))) {
        ent.meta.stickyHint = Math.max(0, Math.min(9, Math.floor(Number(op.stickyHint))));
      }
      const cat = state.categories.find((c) => c.id === ent.catId);
      ent.lod.l0 = op.l0 || autoMakeL0(ent.name, cat ? cat.name : '', ent.canon.summary);
      ent.lod.l1 = op.l1 || autoMakeL1(ent.canon.summary);
      if (op.visibility) {
        ent.visibility = op.visibility;
        ent.knownBy = op.visibility === 'secret' ? appendUnique([], op.knownBy || ent.knownBy, 48) : [];
      }
      touchMention(ent, floorIndex);
      const renameTag = ent.name !== oldName ? `（改名自「${oldName}」）` : '';
      return { applied: true, targetId: ent.id, summary: `更新设定「${ent.name}」${renameTag}` };
    }

    case OP_TYPES.ENTITY_DELETE: {
      const ref = resolveEntityRef(state, op.target, preferredCatId);
      const ent = ref.entity;
      if (!ent) return { applied: false, targetId: null, summary: `未找到实体「${op.target}」` };
      cascadeDeleteEntityRelations(state, ent.id);
      delete state.entities[ent.id];
      state.scene.presentEntityIds = state.scene.presentEntityIds.filter((id) => id !== ent.id);
      if (state.scene.locationId === ent.id) state.scene.locationId = null;
      return { applied: true, targetId: ent.id, summary: `删除实体「${ent.name}」` };
    }

    case OP_TYPES.RELATION_UPSERT: {
      const resolveRelEndpoint = (raw) => {
        const ref = String(raw || '').trim();
        if (ref === USER_TOKEN) {
          return { status: 'exact', entity: { id: USER_TOKEN, name: '主角' }, candidates: [USER_TOKEN] };
        }
        return resolveEntityRef(state, raw);
      };
      const fromRef = resolveRelEndpoint(op.from);
      const toRef = resolveRelEndpoint(op.to);
      if (!fromRef.entity || !toRef.entity || fromRef.entity.id === toRef.entity.id) {
        return { applied: false, targetId: null, summary: `关系端点不存在或相同：${op.from} ↔ ${op.to}` };
      }
      const fId = fromRef.entity.id;
      const tId = toRef.entity.id;
      const relId = deterministicId('rel', `${fId}|${tId}|${op.labelAB}|${op.labelBA || ''}`);
      const existing =
        state.relations[relId] ||
        Object.values(state.relations).find(
          (r) => (r.fromId === fId && r.toId === tId) || (r.fromId === tId && r.toId === fId)
        );
      if (existing) {
        if (existing.fromId === fId && existing.toId === tId) {
          existing.labelAB = op.labelAB;
          if (op.labelBA !== undefined) existing.labelBA = op.labelBA;
        } else {
          existing.labelBA = op.labelAB;
          if (op.labelBA !== undefined) existing.labelAB = op.labelBA;
        }
        if (op.group) existing.group = op.group;
        if (op.note !== undefined) existing.note = String(op.note).trim().slice(0, 300);
        if (op.visibility) {
          existing.visibility = op.visibility;
          existing.knownBy = op.visibility === 'secret' ? appendUnique([], op.knownBy || existing.knownBy, 48) : [];
        }
        if (floorIndex >= 0) existing.updatedAtFloor = floorIndex;
        return { applied: true, targetId: existing.id, summary: `更新关系「${fromRef.entity.name} ↔ ${toRef.entity.name}」` };
      }
      const rel = createRelation({
        id: relId,
        fromId: fId,
        toId: tId,
        labelAB: op.labelAB,
        labelBA: op.labelBA || '',
        group: op.group || '社会',
        note: op.note || '',
        visibility: op.visibility || 'public',
        knownBy: op.knownBy || [],
        updatedAtFloor: floorIndex,
      });
      state.relations[rel.id] = rel;
      return { applied: true, targetId: rel.id, summary: `建立关系「${fromRef.entity.name} ↔ ${toRef.entity.name}」` };
    }

    case OP_TYPES.RELATION_DELETE: {
      const resolveRelEndpoint = (raw) => {
        const ref = String(raw || '').trim();
        if (ref === USER_TOKEN) {
          return { status: 'exact', entity: { id: USER_TOKEN, name: '主角' }, candidates: [USER_TOKEN] };
        }
        return resolveEntityRef(state, raw);
      };
      let targetId = op.relId && state.relations[op.relId] ? op.relId : null;
      if (!targetId && op.from && op.to) {
        const fromRef = resolveRelEndpoint(op.from);
        const toRef = resolveRelEndpoint(op.to);
        if (fromRef.entity && toRef.entity) {
          const found = Object.values(state.relations).find(
            (r) =>
              (r.fromId === fromRef.entity.id && r.toId === toRef.entity.id) ||
              (r.fromId === toRef.entity.id && r.toId === fromRef.entity.id)
          );
          if (found) targetId = found.id;
        }
      }
      if (!targetId) return { applied: false, targetId: null, summary: '未找到目标关系' };
      delete state.relations[targetId];
      return { applied: true, targetId, summary: '删除关系' };
    }

    case OP_TYPES.CHRONICLE_APPEND: {
      const locRef = op.locationName ? resolveEntityRef(state, op.locationName) : { entity: null };
      const participantIds = (op.participants || [])
        .map((nm) => {
          const r = resolveEntityRef(state, nm);
          if (r.entity) touchMention(r.entity, floorIndex);
          return r.entity ? r.entity.id : nm;
        })
        .filter(Boolean);
      const ev = createChronicleEvent({
        id: deterministicId('evt', `${floorKey}|${op.title}|${op.detail}`),
        floorKey,
        floorIndex,
        inWorldTime: op.inWorldTime || state.scene.inWorldTime || '',
        locationId: locRef.entity ? locRef.entity.id : state.scene.locationId,
        participantIds,
        title: op.title,
        detail: op.detail,
        visibility: op.visibility || 'public',
        knownBy: op.knownBy || [],
      });
      if (!state.chronicle.events.some((e) => e.id === ev.id)) {
        state.chronicle.events.push(ev);
      }
      return { applied: true, targetId: ev.id, summary: `编年史「${ev.title}」` };
    }

    case OP_TYPES.THREAD_UPSERT: {
      const kind = op.kind || 'foreshadow';
      const id = op.id || deterministicId('th', `${kind}|${op.title}`);
      const relatedEntityIds = (op.relatedNames || [])
        .map((nm) => {
          const r = resolveEntityRef(state, nm);
          return r.entity ? r.entity.id : nm;
        })
        .filter(Boolean);
      const existing =
        state.threads[id] ||
        Object.values(state.threads).find((t) => t.title.toLowerCase() === op.title.toLowerCase());
      if (existing) {
        if (op.detail) existing.detail = op.detail;
        if (op.status) existing.status = op.status;
        if (relatedEntityIds.length) {
          existing.relatedEntityIds = appendUnique(existing.relatedEntityIds, relatedEntityIds, 32);
        }
        if (op.visibility) {
          existing.visibility = op.visibility;
          existing.knownBy = op.visibility === 'secret' ? appendUnique([], op.knownBy || existing.knownBy, 48) : [];
        }
        if (op.progressNote) {
          const dup = existing.progress.some((p) => p.floorKey === floorKey && p.note === op.progressNote);
          if (!dup) existing.progress.push({ floorKey, floorIndex, note: op.progressNote });
        }
        return { applied: true, targetId: existing.id, summary: `线索进展「${existing.title}」` };
      }
      const th = createThread({
        id,
        kind,
        title: op.title,
        detail: op.detail || '',
        status: op.status || 'active',
        relatedEntityIds,
        visibility: op.visibility || 'public',
        knownBy: op.knownBy || [],
        progress: op.progressNote ? [{ floorKey, floorIndex, note: op.progressNote }] : [],
      });
      state.threads[th.id] = th;
      return { applied: true, targetId: th.id, summary: `新增线索「${th.title}」` };
    }

    case OP_TYPES.GOAL_PROGRESS: {
      let goal = op.goalId && state.goals[op.goalId] ? state.goals[op.goalId] : null;
      if (!goal && op.goalText) {
        const needle = op.goalText.trim().toLowerCase();
        goal = Object.values(state.goals).find(
          (g) => g.on && (g.text.toLowerCase() === needle || (needle.length >= 3 && g.text.toLowerCase().includes(needle)))
        );
      }
      if (!goal) return { applied: false, targetId: null, summary: '未匹配到设定方向' };
      if (op.done !== undefined) goal.done = op.done === true;
      if (op.note) {
        const dup = goal.progressNotes.some((n) => n.floorKey === floorKey && n.note === op.note);
        if (!dup) goal.progressNotes.push({ floorKey, note: op.note });
      }
      return { applied: true, targetId: goal.id, summary: `设定方向进度「${goal.text.slice(0, 18)}」` };
    }

    case OP_TYPES.ALIAS_ADD: {
      const ref = resolveEntityRef(state, op.target, preferredCatId);
      const ent = ref.entity;
      if (!ent) return { applied: false, targetId: null, summary: `未找到实体「${op.target}」` };
      ent.aliases = appendUnique(ent.aliases, op.aliases || [], LIMITS.MAX_ALIASES);
      touchMention(ent, floorIndex);
      return { applied: true, targetId: ent.id, summary: `新增别名「${ent.name}」` };
    }

    default:
      return { applied: false, targetId: null, summary: `未知操作：${String(op.op)}` };
  }
}

export function applyOpToState(state, op, meta = {}) {
  const next = normalizeState(state);
  applyOpMut(next, op, meta);
  return next;
}

function normalizeOpsLog(opsLog) {
  if (!opsLog || typeof opsLog !== 'object') return createEmptyOpsLog();
  return {
    v: Number(opsLog.v) || 4,
    basis: opsLog.basis ? normalizeState(opsLog.basis) : null,
    basisFloorIndex: Number.isFinite(Number(opsLog.basisFloorIndex)) ? Math.floor(Number(opsLog.basisFloorIndex)) : -1,
    basisFloorKey: String(opsLog.basisFloorKey || ''),
    patches: opsLog.patches && typeof opsLog.patches === 'object' ? deepClone(opsLog.patches) : {},
    patchOrder: Array.isArray(opsLog.patchOrder) ? opsLog.patchOrder.map(String) : [],
    audit: Array.isArray(opsLog.audit) ? deepClone(opsLog.audit) : [],
    lastTurnReport: opsLog.lastTurnReport && typeof opsLog.lastTurnReport === 'object' ? deepClone(opsLog.lastTurnReport) : null,
  };
}

function pushAudit(opsLog, entry) {
  opsLog.audit.push({
    id: randomId('aud'),
    at: Date.now(),
    ...entry,
  });
  if (opsLog.audit.length > LIMITS.MAX_AUDIT_LOG) {
    opsLog.audit = opsLog.audit.slice(-LIMITS.MAX_AUDIT_LOG);
  }
}

/**
 * 将单轮变更批次（主 API <world_edit> 或外部提案）经治理闸门后写入状态与事件日志。
 */
export function applyFloorBatch(state, opsLog, batch = {}) {
  const nextState = normalizeState(state);
  const nextOps = normalizeOpsLog(opsLog);
  if (!nextOps.basis) {
    nextOps.basis = normalizeState(state);
  }

  const floorKey = String(batch.floorKey || '');
  const floorIndex = Number.isFinite(Number(batch.floorIndex)) ? Number(batch.floorIndex) : -1;
  const autoGovernance = batch.autoGovernance !== false;
  const governanceMode = batch.governanceMode || (batch.source === 'workshop' ? 'workshop' : 'main_api');
  const appliedOps = [];
  const pendingAdded = [];
  const summaries = [];
  let blockedCount = 0;
  const meta = { floorKey, floorIndex, aiCreated: batch.aiCreated !== false };

  // 先处理实体创建/更新等操作，最后应用 scenePatch 以便新实体能解析到在场 ID
  for (const rawOp of Array.isArray(batch.ops) ? batch.ops : []) {
    const gov = autoGovernance ? classifyOpGovernance(nextState, rawOp, { mode: governanceMode }) : { decision: 'auto' };
    if (gov.decision === 'pending') {
      const pend = createPendingChange({
        seed: `${floorKey}|${gov.riskReason}|${JSON.stringify(rawOp)}`,
        floorKey,
        floorIndex,
        riskReason: gov.riskReason,
        op: rawOp,
        targetId: gov.targetId || null,
        targetName: gov.targetName || '',
        previewDiff: gov.previewDiff || null,
        candidates: gov.candidates || [],
        note: gov.note || '',
        rawLine: rawOp && rawOp.rawLine ? String(rawOp.rawLine) : '',
      });
      if (!nextState.pendingQueue.some((p) => p.id === pend.id)) {
        nextState.pendingQueue.push(pend);
        pendingAdded.push(pend);
      }
      continue;
    }
    const res = applyOpMut(nextState, rawOp, meta);
    if (res.applied) {
      appliedOps.push(deepClone(rawOp));
      summaries.push(res.summary);
    }
  }

  // 处理被编译阶段拦截的原始行（超新增上限 / 找不到目标 / 歧义 / 语法错误）
  for (const blk of Array.isArray(batch.blockedItems) ? batch.blockedItems : []) {
    if (!blk || typeof blk !== 'object') continue;
    const reason = blk.riskReason || HIGH_RISK_REASONS.BLOCKED_LINE;
    const pend = createPendingChange({
      seed: `${floorKey}|BLK|${reason}|${blk.rawLine || ''}|${blk.note || ''}`,
      floorKey,
      floorIndex,
      riskReason: reason,
      op: blk.op ? deepClone(blk.op) : null,
      targetId: blk.targetId || null,
      targetName: blk.targetName || '',
      previewDiff: blk.previewDiff || null,
      candidates: Array.isArray(blk.candidates) ? blk.candidates : [],
      note: blk.note || '写入行未生效，请检查后重试',
      rawLine: blk.rawLine || '',
    });
    if (!nextState.pendingQueue.some((p) => p.id === pend.id)) {
      nextState.pendingQueue.push(pend);
      pendingAdded.push(pend);
      blockedCount += 1;
    }
  }

  const scenePatch = batch.scene ? deepClone(batch.scene) : null;
  if (scenePatch || (Array.isArray(batch.predictedNextIds) && batch.predictedNextIds.length)) {
    const mergedScene = {
      ...(scenePatch || {}),
      ...(Array.isArray(batch.predictedNextIds) ? { predictedNextIds: batch.predictedNextIds } : {}),
    };
    applyScenePatchMut(nextState, mergedScene, meta);
  }

  const INTERNAL_ID_RE = /^(?:ent|th|rel|cat|ev|ch|goal|pend)_[a-z0-9_]+$/i;
  const resolvePendingTargetName = (rawTarget) => {
    const ref = String(rawTarget || '').trim();
    if (!ref) return '';
    if (ref === USER_TOKEN) return '主角';
    const entRes = resolveEntityRef(nextState, ref);
    if (entRes.entity && entRes.entity.name) return entRes.entity.name;
    if (nextState.threads && nextState.threads[ref] && nextState.threads[ref].title) {
      return nextState.threads[ref].title;
    }
    if (INTERNAL_ID_RE.test(ref)) return '';
    return ref;
  };

  for (const conflict of Array.isArray(batch.conflicts) ? batch.conflicts : []) {
    const pend = createPendingChange({
      seed: `${floorKey}|CONFLICT|${conflict.target || ''}|${conflict.desc}`,
      floorKey,
      floorIndex,
      riskReason: HIGH_RISK_REASONS.CONFLICT,
      targetName: resolvePendingTargetName(conflict.target),
      note: conflict.desc + (conflict.suggestion ? `（建议：${conflict.suggestion}）` : ''),
      previewDiff: conflict.suggestion ? { suggestion: conflict.suggestion } : null,
    });
    if (!nextState.pendingQueue.some((p) => p.id === pend.id)) {
      nextState.pendingQueue.push(pend);
      pendingAdded.push(pend);
    }
  }

  for (const q of Array.isArray(batch.questions) ? batch.questions : []) {
    const pend = createPendingChange({
      seed: `${floorKey}|Q|${q.target || ''}|${q.question}`,
      floorKey,
      floorIndex,
      riskReason: HIGH_RISK_REASONS.AI_QUESTION,
      targetId: null,
      targetName: resolvePendingTargetName(q.target),
      note: q.question,
      rawLine: q.rawLine || '',
    });
    if (!nextState.pendingQueue.some((p) => p.id === pend.id)) {
      nextState.pendingQueue.push(pend);
      pendingAdded.push(pend);
    }
  }

  if (floorKey) {
    const prevPatch = nextOps.patches[floorKey];
    const mergedOps = prevPatch ? [...prevPatch.ops, ...appliedOps] : appliedOps;
    const mergedScenePatch = (scenePatch || (Array.isArray(batch.predictedNextIds) && batch.predictedNextIds.length))
      ? {
          ...(prevPatch && prevPatch.scenePatch ? prevPatch.scenePatch : {}),
          ...(scenePatch || {}),
          ...(Array.isArray(batch.predictedNextIds) ? { predictedNextIds: deepClone(batch.predictedNextIds) } : {}),
        }
      : (prevPatch ? prevPatch.scenePatch : null);

    nextOps.patches[floorKey] = {
      floorKey,
      floorIndex,
      at: Date.now(),
      source: batch.source || 'main_api',
      rawLineCount: Number(batch.rawLineCount) || (prevPatch && prevPatch.rawLineCount) || 0,
      truncated: Boolean(batch.truncated),
      ops: mergedOps,
      scenePatch: mergedScenePatch,
      summaries: prevPatch ? [...(prevPatch.summaries || []), ...summaries] : summaries,
    };
    if (!nextOps.patchOrder.includes(floorKey)) {
      nextOps.patchOrder.push(floorKey);
    }
  }

  const foundBlock = batch.foundBlock !== undefined ? Boolean(batch.foundBlock) : (appliedOps.length > 0 || pendingAdded.length > 0);
  nextOps.lastTurnReport = {
    floorKey,
    floorIndex,
    at: Date.now(),
    foundBlock,
    truncated: Boolean(batch.truncated),
    appliedCount: appliedOps.length,
    pendingCount: pendingAdded.length,
    blockedCount,
    summaries: summaries.slice(0, 8),
  };

  const auditEntry = {
    floorKey,
    floorIndex,
    kind: 'floor_batch',
    appliedCount: appliedOps.length,
    pendingCount: pendingAdded.length,
    blockedCount,
    summaries,
  };
  pushAudit(nextOps, auditEntry);

  return {
    state: nextState,
    opsLog: nextOps,
    appliedOps,
    pendingAdded,
    auditEntry,
  };
}

function survivingFloorMap(chatMessages) {
  const map = new Map();
  if (!Array.isArray(chatMessages)) return map;
  chatMessages.forEach((msg, idx) => {
    if (!msg || msg.is_user) return;
    map.set(floorKeyOf(msg), idx);
  });
  return map;
}

/**
 * 依据当前聊天消息数组重放幸存补丁，精准回滚已删除 / 已编辑 / 已切换 swipe 的楼层。
 */
export function rebuildFromChat(opsLog, chatMessages, currentState = null) {
  const nextOps = normalizeOpsLog(opsLog);
  const surviving = survivingFloorMap(chatMessages);
  const prunedKeys = [];

  for (const key of Object.keys(nextOps.patches)) {
    if (!surviving.has(key)) {
      prunedKeys.push(key);
      delete nextOps.patches[key];
    }
  }

  const orderedSurviving = nextOps.patchOrder.filter((k) => surviving.has(k) && nextOps.patches[k]);
  // 补齐按消息顺序排序但不在 patchOrder 里的幸存补丁
  const orderedSet = new Set(orderedSurviving);
  for (const [key] of surviving.entries()) {
    if (!orderedSet.has(key) && nextOps.patches[key]) {
      orderedSurviving.push(key);
      orderedSet.add(key);
    }
  }
  orderedSurviving.sort((a, b) => (surviving.get(a) ?? 0) - (surviving.get(b) ?? 0));
  nextOps.patchOrder = orderedSurviving;

  const base = nextOps.basis
    ? normalizeState(nextOps.basis)
    : (currentState ? normalizeState(currentState) : createEmptyState());

  // 保留未被删楼影响的 director 状态
  if (currentState && currentState.director) {
    base.director = deepClone(currentState.director);
  }

  // 保留尚存楼层及无 floorKey 手动项的 pendingQueue
  const survivingPending = (currentState && Array.isArray(currentState.pendingQueue) ? currentState.pendingQueue : [])
    .filter((p) => !p.floorKey || surviving.has(p.floorKey));
  base.pendingQueue = deepClone(survivingPending);

  let replayedCount = 0;
  for (const key of orderedSurviving) {
    const patch = nextOps.patches[key];
    const floorIndex = surviving.get(key);
    patch.floorIndex = floorIndex;
    for (const op of Array.isArray(patch.ops) ? patch.ops : []) {
      applyOpMut(base, op, { floorKey: key, floorIndex, aiCreated: true });
    }
    if (patch.scenePatch) {
      applyScenePatchMut(base, patch.scenePatch, { floorKey: key, floorIndex });
    }
    replayedCount += 1;
  }

  if (nextOps.lastTurnReport && nextOps.lastTurnReport.floorKey && !surviving.has(nextOps.lastTurnReport.floorKey)) {
    const lastKey = orderedSurviving.length ? orderedSurviving[orderedSurviving.length - 1] : '';
    const lastPatch = lastKey ? nextOps.patches[lastKey] : null;
    nextOps.lastTurnReport = lastPatch
      ? {
          floorKey: lastKey,
          floorIndex: lastPatch.floorIndex,
          at: lastPatch.at || Date.now(),
          foundBlock: true,
          truncated: Boolean(lastPatch.truncated),
          appliedCount: Array.isArray(lastPatch.ops) ? lastPatch.ops.length : 0,
          pendingCount: 0,
          blockedCount: 0,
          summaries: Array.isArray(lastPatch.summaries) ? lastPatch.summaries.slice(0, 8) : [],
        }
      : null;
  }

  return {
    state: base,
    opsLog: nextOps,
    prunedKeys,
    replayedCount,
  };
}

export function undoSingleOp(opsLog, chatMessages, floorKey, opIndex) {
  const nextOps = normalizeOpsLog(opsLog);
  const patch = nextOps.patches[floorKey];
  if (!patch || !Array.isArray(patch.ops) || opIndex < 0 || opIndex >= patch.ops.length) {
    return { ok: false, state: null, opsLog: nextOps };
  }
  const removed = patch.ops.splice(opIndex, 1)[0];
  if (Array.isArray(patch.summaries) && opIndex < patch.summaries.length) {
    patch.summaries.splice(opIndex, 1);
  }
  pushAudit(nextOps, {
    floorKey,
    floorIndex: patch.floorIndex,
    kind: 'undo_op',
    summaries: [`撤销操作：${removed.op}`],
  });
  const rebuilt = rebuildFromChat(nextOps, chatMessages);
  return { ok: true, removed, state: rebuilt.state, opsLog: rebuilt.opsLog };
}

export function rollbackToFloor(opsLog, chatMessages, targetFloorIndex) {
  const nextOps = normalizeOpsLog(opsLog);
  const surviving = survivingFloorMap(chatMessages);
  const cutoff = Number(targetFloorIndex);
  const dropped = [];
  for (const key of Object.keys(nextOps.patches)) {
    const idx = surviving.has(key) ? surviving.get(key) : nextOps.patches[key].floorIndex;
    if (idx > cutoff) {
      dropped.push(key);
      delete nextOps.patches[key];
    }
  }
  nextOps.patchOrder = nextOps.patchOrder.filter((k) => !dropped.includes(k));
  pushAudit(nextOps, {
    floorKey: '',
    floorIndex: cutoff,
    kind: 'rollback_to_floor',
    summaries: [`回溯至楼层 #${cutoff}，移除 ${dropped.length} 个后续补丁`],
  });
  const rebuilt = rebuildFromChat(nextOps, chatMessages);
  return { ok: true, droppedKeys: dropped, state: rebuilt.state, opsLog: rebuilt.opsLog };
}

export function markManualBasis(state, opsLog, reason = '手动编辑推进基线', opts = {}) {
  const nextState = normalizeState(state);
  const nextOps = normalizeOpsLog(opsLog);
  nextOps.basis = deepClone(nextState);
  if (opts && Array.isArray(opts.chatMessages)) {
    let maxAiIdx = -1;
    for (let i = 0; i < opts.chatMessages.length; i++) {
      const m = opts.chatMessages[i];
      if (m && !m.is_user) maxAiIdx = i;
    }
    nextOps.basisFloorIndex = maxAiIdx;
    nextOps.basisFloorKey = maxAiIdx >= 0 ? floorKeyOf(opts.chatMessages[maxAiIdx]) : '';
  }
  nextOps.patches = {};
  nextOps.patchOrder = [];
  pushAudit(nextOps, {
    floorKey: '',
    floorIndex: -1,
    kind: 'manual_basis',
    summaries: [reason],
  });
  return { state: nextState, opsLog: nextOps };
}

/**
 * 滚动压缩事件日志：仅保留最近 maxWindow 个补丁，更早补丁折叠推进 basis。
 * 保证重放结果与压缩前状态哈希完全一致。
 */
export function compactOpsLog(opsLog, chatMessages, maxWindow = LIMITS.MAX_OPS_WINDOW) {
  const nextOps = normalizeOpsLog(opsLog);
  const winSize = Math.max(1, Number(maxWindow) || LIMITS.MAX_OPS_WINDOW);
  const surviving = survivingFloorMap(chatMessages);

  const ordered = nextOps.patchOrder.filter((k) => nextOps.patches[k]);
  ordered.sort((a, b) => {
    const ia = surviving.has(a) ? surviving.get(a) : (nextOps.patches[a].floorIndex ?? 0);
    const ib = surviving.has(b) ? surviving.get(b) : (nextOps.patches[b].floorIndex ?? 0);
    return ia - ib;
  });

  if (ordered.length <= winSize) {
    nextOps.patchOrder = ordered;
    return { opsLog: nextOps, foldedCount: 0 };
  }

  const foldCount = ordered.length - winSize;
  const toFold = ordered.slice(0, foldCount);
  const keep = ordered.slice(foldCount);
  const base = nextOps.basis ? normalizeState(nextOps.basis) : createEmptyState();
  let maxFoldedIdx = nextOps.basisFloorIndex;
  let maxFoldedKey = String(nextOps.basisFloorKey || '');

  for (const key of toFold) {
    const patch = nextOps.patches[key];
    const floorIndex = surviving.has(key) ? surviving.get(key) : (patch.floorIndex ?? -1);
    if (floorIndex > maxFoldedIdx) {
      maxFoldedIdx = floorIndex;
      maxFoldedKey = key;
    } else if (floorIndex === maxFoldedIdx && !maxFoldedKey) {
      maxFoldedKey = key;
    }
    for (const op of Array.isArray(patch.ops) ? patch.ops : []) {
      applyOpMut(base, op, { floorKey: key, floorIndex, aiCreated: true });
    }
    if (patch.scenePatch) {
      applyScenePatchMut(base, patch.scenePatch, { floorKey: key, floorIndex });
    }
    delete nextOps.patches[key];
  }

  nextOps.basis = base;
  nextOps.basisFloorIndex = maxFoldedIdx;
  nextOps.basisFloorKey = maxFoldedKey;
  nextOps.patchOrder = keep;
  pushAudit(nextOps, {
    floorKey: '',
    floorIndex: -1,
    kind: 'compact',
    summaries: [`折叠归档 ${foldCount} 条早期楼层补丁至基线`],
  });
  return { opsLog: nextOps, foldedCount: foldCount };
}

/**
 * 人工裁决待审项：accept | accept_edited | reject | reject_and_lock。
 */
export function resolvePendingItem(state, opsLog, pendingId, action, editedOp = null) {
  const nextState = normalizeState(state);
  const nextOps = normalizeOpsLog(opsLog);
  const idx = nextState.pendingQueue.findIndex((p) => p.id === pendingId);
  if (idx < 0) return { ok: false, state: nextState, opsLog: nextOps, item: null };

  const item = nextState.pendingQueue[idx];
  nextState.pendingQueue.splice(idx, 1);

  if (action === 'reject') {
    item.status = 'rejected';
    pushAudit(nextOps, {
      floorKey: item.floorKey,
      floorIndex: item.floorIndex,
      kind: 'pending_reject',
      summaries: [`驳回待审项：${item.targetName || item.note.slice(0, 24)}`],
    });
    return { ok: true, state: nextState, opsLog: nextOps, item };
  }

  if (action === 'reject_and_lock') {
    item.status = 'rejected';
    if (item.targetId && nextState.entities[item.targetId]) {
      nextState.entities[item.targetId].flags.locked = true;
    } else if (item.targetId && nextState.relations[item.targetId]) {
      nextState.relations[item.targetId].locked = true;
    }
    if (nextOps.basis) {
      if (item.targetId && nextOps.basis.entities[item.targetId]) {
        nextOps.basis.entities[item.targetId].flags.locked = true;
      } else if (item.targetId && nextOps.basis.relations[item.targetId]) {
        nextOps.basis.relations[item.targetId].locked = true;
      }
    }
    pushAudit(nextOps, {
      floorKey: item.floorKey,
      floorIndex: item.floorIndex,
      kind: 'pending_reject_lock',
      summaries: [`驳回并锁定：${item.targetName || item.targetId || ''}`],
    });
    return { ok: true, state: nextState, opsLog: nextOps, item };
  }

  if (action === 'accept' || action === 'accept_edited') {
    const opToApply = action === 'accept_edited' && editedOp ? deepClone(editedOp) : deepClone(item.op);
    item.status = 'accepted';
    if (opToApply) {
      const meta = { floorKey: item.floorKey, floorIndex: item.floorIndex, aiCreated: true };
      const res = applyOpMut(nextState, opToApply, meta);
      if (item.floorKey && nextOps.patches[item.floorKey]) {
        nextOps.patches[item.floorKey].ops.push(opToApply);
        nextOps.patches[item.floorKey].summaries.push(`人工采纳：${res.summary}`);
      } else if (nextOps.basis) {
        applyOpMut(nextOps.basis, opToApply, meta);
      }
      pushAudit(nextOps, {
        floorKey: item.floorKey,
        floorIndex: item.floorIndex,
        kind: 'pending_accept',
        summaries: [`人工采纳：${res.summary}`],
      });
    }
    return { ok: true, state: nextState, opsLog: nextOps, item };
  }

  return { ok: false, state: normalizeState(state), opsLog: normalizeOpsLog(opsLog), item: null };
}
