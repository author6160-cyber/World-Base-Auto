/* ============================================================
 * 世界基底（自动）v4.0 · 无缓存安全持久化与回收站存储层
 * ------------------------------------------------------------
 * 遵循 ST 实测持久化纪律：
 *   1. 绝不缓存 SillyTavern.getContext() 或 chatMetadata 引用；
 *   2. 写入前检查 chatReady()（防止空 chatId 时覆盖误写）；
 *   3. 优先调用 saveMetadata()（兼容单聊与群聊），再兜底 saveMetadataDebounced / saveChat；
 *   4. 防抖合并高频写入 + 页面隐藏/卸载强制 flushPersist() + teardown() 零泄漏。
 * ============================================================ */
import { KEYS, LIMITS, USER_TOKEN } from './constants.js';
import {
  createEmptyOpsLog,
  createEmptyState,
  createEmptyTrash,
  createEntity,
  createRelation,
  deepClone,
  normalizeState,
  randomId,
} from './schema.js';

function safeParseJson(raw) {
  if (raw == null) return null;
  if (typeof raw === 'object') return raw;
  if (typeof raw === 'boolean' || typeof raw === 'number') return raw;
  if (typeof raw !== 'string') return null;
  try {
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

export function createHostAdapter(getST) {
  const resolveContext = () => {
    try {
      const st = typeof getST === 'function' ? getST() : null;
      if (st && typeof st.getContext === 'function') return st.getContext() || null;
      if (st && typeof st === 'object' && ('chatMetadata' in st || 'chat' in st || 'extensionSettings' in st)) {
        return st;
      }
    } catch (e) {}
    return null;
  };

  function isChatReady() {
    const c = resolveContext();
    if (!c) return false;
    let id = null;
    try {
      if (typeof c.getCurrentChatId === 'function') id = c.getCurrentChatId();
    } catch (e) {}
    if (!id) id = c.chatId || null;
    if (id && String(id).trim()) return true;
    const hasActiveTarget = (c.characterId != null && c.characterId !== '')
      || (c.groupId != null && c.groupId !== '');
    if (hasActiveTarget && Array.isArray(c.chat) && c.chat.length > 0 && c.chatMetadata && typeof c.chatMetadata === 'object') {
      return true;
    }
    return false;
  }

  function readChatKey(key) {
    const c = resolveContext();
    if (!c || !c.chatMetadata || typeof c.chatMetadata !== 'object') return null;
    const raw = c.chatMetadata[key];
    const parsed = safeParseJson(raw);
    return parsed == null ? null : deepClone(parsed);
  }

  function writeChatKey(key, value) {
    if (!isChatReady()) return false;
    const c = resolveContext();
    if (!c || !c.chatMetadata || typeof c.chatMetadata !== 'object') return false;
    if (value == null) {
      delete c.chatMetadata[key];
    } else {
      c.chatMetadata[key] = deepClone(value);
    }
    return true;
  }

  function saveChatMetadata() {
    const c = resolveContext();
    if (!c) return false;
    try {
      if (typeof c.saveMetadata === 'function') {
        c.saveMetadata();
        return true;
      }
      if (typeof c.saveMetadataDebounced === 'function') {
        c.saveMetadataDebounced();
        return true;
      }
      if (typeof c.saveChat === 'function') {
        c.saveChat();
        return true;
      }
    } catch (e) {}
    return false;
  }

  function readGlobalKey(key) {
    const c = resolveContext();
    if (!c) return null;
    try {
      if (c.accountStorage && typeof c.accountStorage.getItem === 'function') {
        const raw = c.accountStorage.getItem(key);
        if (raw != null && raw !== '') {
          const parsed = safeParseJson(raw);
          return parsed == null ? raw : deepClone(parsed);
        }
      }
    } catch (e) {}
    try {
      if (c.extensionSettings && typeof c.extensionSettings === 'object' && key in c.extensionSettings) {
        const parsed = safeParseJson(c.extensionSettings[key]);
        return parsed == null ? null : deepClone(parsed);
      }
    } catch (e) {}
    return null;
  }

  function writeGlobalKey(key, value) {
    const c = resolveContext();
    if (!c) return false;
    let wrote = false;
    try {
      if (c.accountStorage && typeof c.accountStorage.setItem === 'function') {
        c.accountStorage.setItem(key, JSON.stringify(value));
        wrote = true;
      }
    } catch (e) {}
    if (!wrote) {
      try {
        if (c.extensionSettings && typeof c.extensionSettings === 'object') {
          c.extensionSettings[key] = deepClone(value);
          wrote = true;
        }
      } catch (e) {}
    }
    if (wrote) {
      try {
        if (typeof c.saveSettingsDebounced === 'function') c.saveSettingsDebounced();
        else if (typeof c.saveSettings === 'function') c.saveSettings();
      } catch (e) {}
    }
    return wrote;
  }

  function hasGlobalStorage() {
    const c = resolveContext();
    if (!c) return false;
    const hasAcct = !!(c.accountStorage && typeof c.accountStorage.getItem === 'function' && typeof c.accountStorage.setItem === 'function');
    const hasExt = !!(c.extensionSettings && typeof c.extensionSettings === 'object');
    return hasAcct || hasExt;
  }

  return {
    getContext: resolveContext,
    isChatReady,
    hasGlobalStorage,
    readChatKey,
    writeChatKey,
    saveChatMetadata,
    readGlobalKey,
    writeGlobalKey,
  };
}

export function createStore(host, opts = {}) {
  const autosaveDelay = Number.isFinite(Number(opts.autosaveDelay)) ? Number(opts.autosaveDelay) : 1200;
  let dirty = false;
  let timer = null;
  let lifecycleCleanup = null;

  function scheduleSave(immediate = false) {
    if (immediate) {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (!host.isChatReady()) {
        dirty = true;
        return false;
      }
      dirty = false;
      return host.saveChatMetadata();
    }
    dirty = true;
    if (timer) return true;
    timer = setTimeout(() => {
      timer = null;
      flushPersist();
    }, autosaveDelay);
    return true;
  }

  function flushPersist() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (!dirty) return false;
    if (!host.isChatReady()) return false;
    dirty = false;
    return host.saveChatMetadata();
  }

  function loadState() {
    const raw = host.readChatKey(KEYS.CHAT_STATE);
    return raw ? normalizeState(raw) : createEmptyState();
  }

  function saveState(state, saveOpts = {}) {
    if (!host.isChatReady()) return false;
    const ok = host.writeChatKey(KEYS.CHAT_STATE, normalizeState(state));
    if (!ok) return false;
    scheduleSave(!!saveOpts.immediate);
    return true;
  }

  function loadOps() {
    const raw = host.readChatKey(KEYS.CHAT_OPS);
    if (!raw || typeof raw !== 'object') return createEmptyOpsLog();
    return {
      v: Number(raw.v) || 4,
      basis: raw.basis ? deepClone(raw.basis) : null,
      basisFloorIndex: Number.isFinite(Number(raw.basisFloorIndex)) ? Math.floor(Number(raw.basisFloorIndex)) : -1,
      basisFloorKey: String(raw.basisFloorKey || ''),
      patches: raw.patches && typeof raw.patches === 'object' ? deepClone(raw.patches) : {},
      patchOrder: Array.isArray(raw.patchOrder) ? raw.patchOrder.map(String) : [],
      audit: Array.isArray(raw.audit) ? deepClone(raw.audit) : [],
      lastTurnReport: raw.lastTurnReport && typeof raw.lastTurnReport === 'object' ? deepClone(raw.lastTurnReport) : null,
    };
  }

  function saveOps(ops, saveOpts = {}) {
    if (!host.isChatReady()) return false;
    const payload = {
      v: Number(ops && ops.v) || 4,
      basis: ops && ops.basis ? deepClone(ops.basis) : null,
      basisFloorIndex: Number.isFinite(Number(ops && ops.basisFloorIndex)) ? Math.floor(Number(ops.basisFloorIndex)) : -1,
      basisFloorKey: String((ops && ops.basisFloorKey) || ''),
      patches: ops && ops.patches ? deepClone(ops.patches) : {},
      patchOrder: ops && Array.isArray(ops.patchOrder) ? ops.patchOrder.map(String) : [],
      audit: ops && Array.isArray(ops.audit) ? deepClone(ops.audit).slice(-LIMITS.MAX_AUDIT_LOG) : [],
      lastTurnReport: ops && ops.lastTurnReport && typeof ops.lastTurnReport === 'object' ? deepClone(ops.lastTurnReport) : null,
    };
    const ok = host.writeChatKey(KEYS.CHAT_OPS, payload);
    if (!ok) return false;
    scheduleSave(!!saveOpts.immediate);
    return true;
  }

  function loadTrash() {
    const raw = host.readChatKey(KEYS.CHAT_TRASH);
    if (!raw || typeof raw !== 'object') return createEmptyTrash();
    return {
      v: Number(raw.v) || 4,
      items: Array.isArray(raw.items) ? deepClone(raw.items) : [],
      snapshots: Array.isArray(raw.snapshots) ? deepClone(raw.snapshots) : [],
    };
  }

  function saveTrash(trash, saveOpts = {}) {
    if (!host.isChatReady()) return false;
    const ok = host.writeChatKey(KEYS.CHAT_TRASH, {
      v: 4,
      items: Array.isArray(trash && trash.items) ? trash.items.slice(0, LIMITS.MAX_TRASH_PARTIAL) : [],
      snapshots: Array.isArray(trash && trash.snapshots) ? trash.snapshots.slice(0, LIMITS.MAX_TRASH_SNAPSHOT) : [],
    });
    if (!ok) return false;
    scheduleSave(!!saveOpts.immediate);
    return true;
  }

  function pushTrashItem(kind, payload, saveOpts = {}) {
    const trash = loadTrash();
    const rec = {
      id: randomId('tr'),
      at: Date.now(),
      kind: String(kind || 'entity'),
      payload: deepClone(payload),
    };
    trash.items.unshift(rec);
    trash.items = trash.items.slice(0, LIMITS.MAX_TRASH_PARTIAL);
    saveTrash(trash, saveOpts);
    return rec;
  }

  function pushSnapshot(reason, state, saveOpts = {}) {
    const trash = loadTrash();
    const rec = {
      id: randomId('snap'),
      at: Date.now(),
      reason: String(reason || '手动快照'),
      state: normalizeState(state),
    };
    trash.snapshots.unshift(rec);
    trash.snapshots = trash.snapshots.slice(0, LIMITS.MAX_TRASH_SNAPSHOT);
    saveTrash(trash, saveOpts);
    return rec;
  }

  /**
   * 还原快照前先为当前状态打一份安全快照，保证还原操作自身可逆。
   */
  function restoreSnapshot(snapshotId, currentState) {
    const trash = loadTrash();
    const target = trash.snapshots.find((s) => s.id === snapshotId);
    if (!target) return { ok: false, state: null, backupSnapshot: null };
    const backupSnapshot = {
      id: randomId('snap'),
      at: Date.now(),
      reason: `还原「${target.reason}」前自动备份`,
      state: normalizeState(currentState || loadState()),
    };
    const nextState = normalizeState(target.state);
    trash.snapshots.unshift(backupSnapshot);
    trash.snapshots = trash.snapshots.slice(0, LIMITS.MAX_TRASH_SNAPSHOT);
    saveTrash(trash, { immediate: true });
    saveState(nextState, { immediate: true });
    return { ok: true, state: nextState, backupSnapshot };
  }

  /**
   * 还原单条已删除条目（兼容旧版纯实体与新版 { entity, relations } 载荷）。
   */
  function restoreTrashItem(trashId, currentState) {
    const trash = loadTrash();
    const idx = trash.items.findIndex((x) => x && x.id === trashId);
    if (idx < 0) return { ok: false, state: null, entity: null, restoredRelations: 0 };
    const rec = trash.items[idx];
    const payload = rec && rec.payload && typeof rec.payload === 'object' ? rec.payload : null;
    const rawEnt = payload ? (payload.entity && typeof payload.entity === 'object' ? payload.entity : payload) : null;
    if (!rawEnt || !rawEnt.name) {
      return { ok: false, state: null, entity: null, restoredRelations: 0 };
    }
    const rawRels = payload && Array.isArray(payload.relations) ? payload.relations : [];
    const nextState = normalizeState(currentState || loadState());
    const catId = nextState.categories.some((c) => c.id === rawEnt.catId) ? rawEnt.catId : 'cat_other';
    const cat = nextState.categories.find((c) => c.id === catId);
    const oldId = rawEnt.id ? String(rawEnt.id) : '';
    const entId = (!oldId || nextState.entities[oldId]) ? randomId('ent') : oldId;
    const entity = createEntity({
      ...deepClone(rawEnt),
      id: entId,
      catId,
      catName: cat ? cat.name : '',
    });
    nextState.entities[entId] = entity;

    const existingRelKeys = new Set();
    for (const r of Object.values(nextState.relations || {})) {
      if (!r) continue;
      existingRelKeys.add(`${r.fromId}|${r.toId}|${r.labelAB || ''}|${r.labelBA || ''}`);
      existingRelKeys.add(`${r.toId}|${r.fromId}|${r.labelBA || ''}|${r.labelAB || ''}`);
    }

    let restoredRelations = 0;
    for (const rr of rawRels) {
      if (!rr || typeof rr !== 'object') continue;
      const fromId = rr.fromId === oldId ? entId : String(rr.fromId || '').trim();
      const toId = rr.toId === oldId ? entId : String(rr.toId || '').trim();
      if (!fromId || !toId || fromId === toId) continue;
      const fromOk = fromId === USER_TOKEN || !!nextState.entities[fromId];
      const toOk = toId === USER_TOKEN || !!nextState.entities[toId];
      if (!fromOk || !toOk) continue;
      const fKey = `${fromId}|${toId}|${rr.labelAB || ''}|${rr.labelBA || ''}`;
      const rKey = `${toId}|${fromId}|${rr.labelBA || ''}|${rr.labelAB || ''}`;
      if (existingRelKeys.has(fKey) || existingRelKeys.has(rKey)) continue;
      const relId = rr.id && !nextState.relations[rr.id] ? String(rr.id) : randomId('rel');
      const rel = createRelation({ ...deepClone(rr), id: relId, fromId, toId });
      if (!rel.labelAB && !rel.labelBA) continue;
      nextState.relations[rel.id] = rel;
      existingRelKeys.add(fKey);
      existingRelKeys.add(rKey);
      restoredRelations += 1;
    }

    trash.items.splice(idx, 1);
    saveTrash(trash, { immediate: true });
    return {
      ok: true,
      state: normalizeState(nextState),
      entity: nextState.entities[entId],
      restoredRelations,
    };
  }

  function bindLifecycleFlush(win) {
    if (lifecycleCleanup) {
      lifecycleCleanup();
      lifecycleCleanup = null;
    }
    if (!win || typeof win.addEventListener !== 'function') {
      return () => {};
    }
    const onHide = () => {
      flushPersist();
    };
    const doc = win.document;
    const onVisibility = () => {
      if (!doc || doc.visibilityState === 'hidden') flushPersist();
    };
    win.addEventListener('beforeunload', onHide);
    win.addEventListener('pagehide', onHide);
    if (doc && typeof doc.addEventListener === 'function') {
      doc.addEventListener('visibilitychange', onVisibility);
    }
    const teardown = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (typeof win.removeEventListener === 'function') {
        win.removeEventListener('beforeunload', onHide);
        win.removeEventListener('pagehide', onHide);
      }
      if (doc && typeof doc.removeEventListener === 'function') {
        doc.removeEventListener('visibilitychange', onVisibility);
      }
      if (lifecycleCleanup === teardown) lifecycleCleanup = null;
    };
    lifecycleCleanup = teardown;
    return teardown;
  }

  return {
    loadState,
    saveState,
    loadOps,
    saveOps,
    loadTrash,
    saveTrash,
    pushTrashItem,
    pushSnapshot,
    restoreSnapshot,
    restoreTrashItem,
    flushPersist,
    bindLifecycleFlush,
    isDirty: () => dirty,
    teardown() {
      flushPersist();
      if (lifecycleCleanup) lifecycleCleanup();
    },
  };
}
