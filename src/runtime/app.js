/* ============================================================
 * 世界基底（自动）v4.0 · 运行时总控与 ST 原生扩展装配器
 * ------------------------------------------------------------
 * 统一串联：
 *   - Core (Store / EventSourcing / MigrateV3)
 *   - Director (oneShotAlive / God Mode / Scene Overrides)
 *   - Scheduler (Local Multi-Dim + Graph + LOD Budget + 4-Slot Inject)
 *   - Sub-API (2-Slot Client / Mode B Selector / Async Extractor / Workshop)
 *   - UI (Workbench Shell + Chat Micro-Capsules + Floating Ball + Wand Menu)
 * ============================================================ */
import { DOM, KEYS, USER_TOKEN, WB4_VERSION, getGenrePreset } from '../core/constants.js';
import {
  markManualBasis,
  rebuildFromChat,
  resolvePendingItem,
  rollbackToFloor,
  undoSingleOp,
} from '../core/event-sourcing.js';
import {
  autoMakeL0,
  autoMakeL1,
  createChronicleEvent,
  createEmptyState,
  createEntity,
  createRelation,
  createSettingGoal,
  createThread,
  deepClone,
  floorKeyOf,
  getEntityRole,
  inferCategoryRole,
  resolveCategoryByIdOrName,
  resolveEntityRef,
  resolvePendingTargetDisplay,
} from '../core/schema.js';
import { createHostAdapter, createStore } from '../core/store.js';
import {
  bindTemplateToPersona,
  checkPersonaTemplateNotice,
  createEmptyItemSnippetLib,
  createEmptyTemplateLib,
  createTemplateEntry,
  deleteTemplate as deleteTemplateFromLib,
  exportTemplatesBundle as buildTemplatesBundle,
  extractSubsetForTemplate,
  findTemplateById,
  getCurrentPersona,
  hasWorldContent,
  importTemplatesBundle as parseTemplatesBundle,
  listStPersonas,
  mergeItemSnippetIntoState,
  mergeWorldStates,
  normalizeItemSnippetLib,
  normalizeTemplateLib,
  renameTemplate as renameTemplateInLib,
  resolveAutoMountTemplate,
  sanitizeTemplateState,
  setDefaultTemplate as setDefaultTemplateInLib,
  unbindTemplatePersona as unbindTemplatePersonaInLib,
  upsertTemplate,
} from '../core/templates.js';
import {
  aiDepthOf,
  clearDirectorNote,
  pruneExpiredEntityOneShots,
  pruneExpiredOneShots,
  rebaseOneShotsForRegenerate,
  setDirectorNote,
  setGodMode,
  setSceneOverride,
  clearSceneOverrides,
} from '../director/director.js';
import {
  applyInjectionToHost,
  clearAllInjectionSlots,
  runSchedulePipeline,
} from '../scheduler/injector.js';
import { expandGraphScores } from '../scheduler/graph-expand.js';
import { scoreEntities, stripNonStoryBlocks } from '../scheduler/scorer.js';
import {
  createDefaultSubApiConfig,
  createSubApiClient,
  listStConnectionProfiles,
  normalizeSubApiConfig,
} from '../subapi/client.js';
import { countUnsyncedFloors, createExtractionManager } from '../subapi/extractor.js';
import { runPreTurnSelector } from '../subapi/selector.js';
import {
  archiveChronicleEvents,
  buildBatchQuestionResolutionInstruction,
  buildLocalAnswerFallbackPreview,
  buildQuestionResolutionInstruction,
  commitWorkshopPreview,
  runOnboardingDecompose,
  runWorkshopInstruction,
  shouldAutoArchiveChronicle,
} from '../subapi/workshop.js';
import {
  extractJailbreakFromStPreset,
  listStMainPresets,
  readStMainPreset,
  resolveMainPresetWrapperMessages,
} from '../subapi/wrapper-preset.js';
import { createDefaultUiPrefs, escapeHtml, hostDoc, hostWin, normalizeUiPrefs } from '../ui/dom.js';
import { createChatHud } from '../ui/hud.js';
import { createWorkbenchShell } from '../ui/shell.js';

const LEGACY_WE_OPEN_RE = /[<＜]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞]/i;
const LEGACY_WE_BLOCK_RE = /(^[ \t]*|<\/tableEdit>[ \t]*)[<＜]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞][\s\S]*?[<＜]\s*[\/／]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞][ \t]*$/gim;

export function stripLegacyWorldEdit(text) {
  const raw = String(text == null ? '' : text);
  if (!raw || !LEGACY_WE_OPEN_RE.test(raw)) return raw;
  const out = raw.replace(LEGACY_WE_BLOCK_RE, '$1');
  return out === raw ? raw : out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/[ \t\r\n]+$/, '');
}

export function createWorldBaseV4Runtime(opts = {}) {
  const getST = opts.getST || (() => globalThis.SillyTavern);
  const W = hostWin(opts.win);
  const D = opts.doc || hostDoc(opts.win);

  const host = createHostAdapter(getST);
  const store = createStore(host, { autosaveDelay: opts.autosaveDelay || 1200 });
  const client = createSubApiClient({ host, fetchImpl: opts.fetchImpl });

  let active = false;
  let latestSchedule = null;
  let eventBindings = [];
  let wandCleanup = null;
  let lifecycleCleanup = null;
  let settingsDrawerEl = null;
  let editingTemplateId = null;
  let lastPersonaAvatar = '';
  let dismissedPersonaNoticeKey = '';

  function loadSubApiConfig() {
    return normalizeSubApiConfig(host.readGlobalKey(KEYS.GLOBAL_SUBAPI) || createDefaultSubApiConfig());
  }

  function saveSubApiConfig(cfg) {
    return host.writeGlobalKey(KEYS.GLOBAL_SUBAPI, normalizeSubApiConfig(cfg));
  }

  function loadUiPrefs() {
    return normalizeUiPrefs(host.readGlobalKey(KEYS.GLOBAL_SETTINGS) || createDefaultUiPrefs());
  }

  function saveUiPrefs(prefs) {
    return host.writeGlobalKey(KEYS.GLOBAL_SETTINGS, normalizeUiPrefs(prefs));
  }

  function loadTemplateLib() {
    return normalizeTemplateLib(host.readGlobalKey(KEYS.GLOBAL_TEMPLATES) || createEmptyTemplateLib());
  }

  function saveTemplateLib(lib) {
    return host.writeGlobalKey(KEYS.GLOBAL_TEMPLATES, normalizeTemplateLib(lib));
  }

  function loadItemSnippetLib() {
    return normalizeItemSnippetLib(host.readGlobalKey(KEYS.GLOBAL_ITEM_TPLS) || createEmptyItemSnippetLib());
  }

  function saveItemSnippetLib(lib) {
    return host.writeGlobalKey(KEYS.GLOBAL_ITEM_TPLS, normalizeItemSnippetLib(lib));
  }

  function readTplUsed() {
    const raw = host.readChatKey(KEYS.CHAT_TPL_USED);
    return raw && typeof raw === 'object' ? raw : null;
  }

  function writeTplUsed(val) {
    if (!host.isChatReady()) return false;
    const ok = host.writeChatKey(KEYS.CHAT_TPL_USED, val ? {
      id: String(val.id || ''),
      name: String(val.name || ''),
      persona: String(val.persona || ''),
      avatar: String(val.avatar || ''),
    } : null);
    if (ok) host.saveChatMetadata();
    return ok;
  }

  function isChatNoAutoTpl() {
    return !!host.readChatKey(KEYS.CHAT_NO_AUTO_TPL);
  }

  function getCurrentPersonaNow() {
    return getCurrentPersona(host.getContext(), { lastAvatar: lastPersonaAvatar, doc: D });
  }

  function getEditingTemplate() {
    if (!editingTemplateId) return null;
    const tpl = findTemplateById(loadTemplateLib(), editingTemplateId);
    if (!tpl) {
      editingTemplateId = null;
      return null;
    }
    return tpl;
  }

  function getActiveState() {
    const tpl = getEditingTemplate();
    if (tpl) return sanitizeTemplateState(deepClone(tpl.state));
    return store.loadState();
  }

  function budgetOptsFromPrefs(prefs) {
    const p = normalizeUiPrefs(prefs || loadUiPrefs());
    return {
      preset: p.budgetPreset === 'custom' ? 'balanced' : p.budgetPreset,
      totalTokens: p.budgetCustomTokens,
      ratios: p.budgetRatios,
    };
  }

  function chatArray() {
    const c = host.getContext();
    return c && Array.isArray(c.chat) ? c.chat : [];
  }

  const extractor = createExtractionManager({
    client,
    store,
    host,
    onStatusChange() {
      refreshHud();
      if (shell.isOpen()) shell.rerender();
    },
  });

  function refreshHud() {
    const state = store.loadState();
    hud.syncFloorCapsules(chatArray(), extractor.getAllStatuses(), {
      pendingCount: (state.pendingQueue || []).length,
      syncing: extractor.isBusy(),
    });
  }

  function reinjectCurrent(extraOpts = {}) {
    const chat = extraOpts.chat || chatArray();
    const state = extraOpts.state || store.loadState();
    const res = applyInjectionToHost(host, state, chat, {
      budget: budgetOptsFromPrefs(),
      selectorResult: extraOpts.selectorResult || null,
      selectorFallback: !!extraOpts.selectorFallback,
    });
    latestSchedule = res;
    return res;
  }

  function commitManualState(nextState, reason = '手动编辑') {
    if (!host.isChatReady()) {
      toast('当前尚未打开聊天；如需提前搭建设定，请前往「模板库」新建或选择模板编辑', 'warn', 4200);
      return null;
    }
    const ops = store.loadOps();
    const marked = markManualBasis(nextState, ops, reason);
    const saved = store.saveState(marked.state, { immediate: true });
    if (!saved) {
      toast('保存失败：未能写入当前聊天存档', 'error');
      return null;
    }
    store.saveOps(marked.opsLog, { immediate: true });
    reinjectCurrent({ state: marked.state });
    refreshHud();
    if (shell.isOpen()) shell.rerender();
    return marked.state;
  }

  function commitActiveState(nextState, reason = '手动编辑') {
    const tpl = getEditingTemplate();
    if (tpl) {
      const cleaned = sanitizeTemplateState(nextState);
      const res = upsertTemplate(loadTemplateLib(), {
        ...tpl,
        state: cleaned,
      });
      if (!res.ok || !saveTemplateLib(res.lib)) {
        toast((res && res.error) || '保存模板失败', 'error');
        return null;
      }
      if (shell.isOpen()) shell.rerender();
      return cleaned;
    }
    return commitManualState(nextState, reason);
  }

  /**
   * 仅更新导演/上帝模式/本轮微操等瞬态控制字段，绝不推进 wb4_ops.basis 或清空 patches，
   * 确保随后点「重新生成 / swipe / 删楼」仍能精确回滚被替换 AI 楼层的状态补丁。
   */
  function commitDirectorState(nextState) {
    if (!host.isChatReady()) {
      toast('当前尚未打开聊天；如需提前搭建设定，请前往「模板库」新建或选择模板编辑', 'warn', 4200);
      return null;
    }
    const saved = store.saveState(nextState, { immediate: true });
    if (!saved) {
      toast('保存失败：未能写入当前聊天存档', 'error');
      return null;
    }
    reinjectCurrent({ state: nextState });
    refreshHud();
    if (shell.isOpen()) shell.rerender();
    return nextState;
  }

  function maybeAutoMountTemplate() {
    if (!host.isChatReady() || !host.hasGlobalStorage()) return false;
    if (isChatNoAutoTpl()) return false;
    const curState = store.loadState();
    if (hasWorldContent(curState)) return false;
    if (readTplUsed()) return false;
    const who = getCurrentPersonaNow();
    const match = resolveAutoMountTemplate(loadTemplateLib(), who);
    if (!match || !match.template) return false;
    const cloned = sanitizeTemplateState(deepClone(match.template.state));
    const reason = match.reason === 'persona'
      ? `按人物「${who.name || who.avatar}」自动挂载模板《${match.template.name}》`
      : `按默认模板《${match.template.name}》初始化`;
    const marked = markManualBasis(cloned, store.loadOps(), reason);
    store.saveState(marked.state, { immediate: true });
    store.saveOps(marked.opsLog, { immediate: true });
    writeTplUsed({
      id: match.template.id,
      name: match.template.name,
      persona: who.name,
      avatar: who.avatar,
    });
    reinjectCurrent({ state: marked.state });
    toast(`已自动带入${match.reason === 'persona' ? '人物专属' : '默认'}模板《${match.template.name}》`, 'info');
    return true;
  }

  function toast(msg, kind = 'info', durationMs = null) {
    if (shell && typeof shell.showToast === 'function') {
      shell.showToast(msg, kind, durationMs);
      return;
    }
    const m = shell.getModal();
    if (m) m.toast(msg, kind, durationMs);
  }

  const actions = {
    updateScene(patch) {
      const s = getActiveState();
      if (patch.locationName !== undefined) s.scene.locationName = String(patch.locationName).trim();
      if (patch.atmosphere !== undefined) s.scene.atmosphere = String(patch.atmosphere).trim();
      if (patch.inWorldTime !== undefined) s.scene.inWorldTime = String(patch.inWorldTime).trim();
      if (Array.isArray(patch.presentEntityIds)) {
        const seen = new Set();
        const validIds = [];
        for (const id of patch.presentEntityIds) {
          const cleanId = String(id || '').trim();
          if (!cleanId || seen.has(cleanId) || !s.entities[cleanId]) continue;
          seen.add(cleanId);
          validIds.push(cleanId);
        }
        s.scene.presentEntityIds = validIds;
      }
      commitActiveState(s, '手动编辑场景');
    },
    updateEntityStatus(id, statusText) {
      const s = getActiveState();
      if (!s.entities[id]) return;
      s.entities[id].state.statusText = String(statusText || '').trim();
      commitActiveState(s, '手动更新条目状态');
    },
    addCategory(name) {
      const s = getActiveState();
      const clean = String(name || '').trim();
      if (!clean) return;
      const existing = resolveCategoryByIdOrName(s, clean);
      if (existing) {
        toast(`分类「${existing.name}」已覆盖「${clean}」，无需重复创建`, 'warn');
        return;
      }
      const id = `cat_${Date.now().toString(36)}`;
      s.categories.push({ id, name: clean, role: inferCategoryRole({ name: clean }), fixed: false, isRuleCategory: false, order: s.categories.length });
      commitActiveState(s, `新建分类「${clean}」`);
    },
    deleteCategoryManual(catId) {
      const s = getActiveState();
      const cat = s.categories.find((c) => c.id === catId);
      if (!cat) return;
      if (cat.fixed) {
        toast(`核心分类「${cat.name}」已锁定保护，不可删除`, 'warn');
        return;
      }
      for (const ent of Object.values(s.entities)) {
        if (ent && ent.catId === catId) ent.catId = 'cat_other';
      }
      s.categories = s.categories.filter((c) => c.id !== catId);
      commitActiveState(s, `删除分类「${cat.name}」`);
    },
    createEntityManual({ name, catId, summary = '', relations = [] }) {
      const s = getActiveState();
      const targetCatId = catId || 'cat_other';
      const cat = (s.categories || []).find((c) => c.id === targetCatId);
      const catName = cat ? cat.name : '';
      const ent = createEntity({ name, catId: targetCatId, catName, summary });
      s.entities[ent.id] = ent;
      let addedRels = 0;
      for (const rawRel of (Array.isArray(relations) ? relations : [])) {
        if (!rawRel || typeof rawRel !== 'object') continue;
        const fromId = rawRel.fromId === '__SELF__' ? ent.id : String(rawRel.fromId || '').trim();
        const toId = rawRel.toId === '__SELF__' ? ent.id : String(rawRel.toId || '').trim();
        const labelAB = String(rawRel.labelAB || '').trim();
        const labelBA = String(rawRel.labelBA || '').trim();
        if (!fromId || !toId || fromId === toId || (!labelAB && !labelBA)) continue;
        const rel = createRelation({
          fromId,
          toId,
          labelAB,
          labelBA,
          group: rawRel.group || '社会',
          note: rawRel.note || '',
          visibility: rawRel.visibility === 'secret' ? 'secret' : 'public',
          knownBy: Array.isArray(rawRel.knownBy) ? rawRel.knownBy : [],
        });
        s.relations[rel.id] = rel;
        addedRels += 1;
      }
      const saved = commitActiveState(s, `新建${catName || '条目'}「${ent.name}」${addedRels > 0 ? `（含 ${addedRels} 条关系）` : ''}`);
      if (!saved) return null;
      toast(`已新建${catName || '条目'}「${ent.name}」${addedRels > 0 ? `（含 ${addedRels} 条关系）` : ''}`, 'info');
      return ent;
    },
    saveEntityManual(id, patch) {
      const s = getActiveState();
      const ent = s.entities[id];
      if (!ent) return;
      const oldCat = (s.categories || []).find((c) => c.id === ent.catId);
      const oldCatName = oldCat ? oldCat.name : '';
      const oldAutoL0 = autoMakeL0(ent.name, oldCatName, ent.canon.summary);
      const oldAutoL1 = autoMakeL1(ent.canon.summary);

      ent.name = String(patch.name || ent.name).trim() || ent.name;
      if (s.scene && s.scene.locationId === id) {
        s.scene.locationName = ent.name;
      }
      ent.catId = patch.catId || ent.catId;
      ent.canon.summary = patch.summary != null ? String(patch.summary) : ent.canon.summary;
      if (patch.aliases) ent.aliases = patch.aliases;
      if (patch.tags) ent.tags = patch.tags;
      if (patch.visibility) ent.visibility = patch.visibility;
      if (patch.knownBy !== undefined) ent.knownBy = ent.visibility === 'secret' ? patch.knownBy : [];
      else if (ent.visibility !== 'secret') ent.knownBy = [];

      const newCat = (s.categories || []).find((c) => c.id === ent.catId);
      const newCatName = newCat ? newCat.name : '';
      const rawL0 = patch.lod && patch.lod.l0 !== undefined ? String(patch.lod.l0 || '').trim() : ent.lod.l0;
      const rawL1 = patch.lod && patch.lod.l1 !== undefined ? String(patch.lod.l1 || '').trim() : ent.lod.l1;
      ent.lod = {
        ...ent.lod,
        l0: (!rawL0 || rawL0 === oldAutoL0) ? autoMakeL0(ent.name, newCatName, ent.canon.summary) : rawL0,
        l1: (!rawL1 || rawL1 === oldAutoL1) ? autoMakeL1(ent.canon.summary) : rawL1,
      };
      if (patch.state && typeof patch.state === 'object') {
        const nextState = { ...ent.state };
        if (patch.state.locationText !== undefined) nextState.locationText = patch.state.locationText;
        if (patch.state.statusText !== undefined) nextState.statusText = patch.state.statusText;
        if (patch.state.inventory !== undefined) nextState.inventory = patch.state.inventory;
        if (patch.state.fields !== undefined) nextState.fields = patch.state.fields;
        ent.state = nextState;
      }
      if (patch.flags) {
        const prevPinMode = ent.flags && ent.flags.pinMode;
        const prevMuteMode = ent.flags && ent.flags.muteMode;
        ent.flags = { ...ent.flags, ...patch.flags };
        const nowDepth = editingTemplateId ? -1 : aiDepthOf(chatArray());
        if (ent.flags.pinMode === 'next') {
          if (ent.flags.pinNextAt == null || ent.flags.pinNextAt < 0 || prevPinMode !== 'next') {
            ent.flags.pinNextAt = nowDepth;
          }
        } else {
          ent.flags.pinNextAt = -1;
        }
        if (ent.flags.muteMode === 'next') {
          if (ent.flags.muteNextAt == null || ent.flags.muteNextAt < 0 || prevMuteMode !== 'next') {
            ent.flags.muteNextAt = nowDepth;
          }
        } else {
          ent.flags.muteNextAt = -1;
        }
      }
      commitActiveState(s, `编辑条目「${ent.name}」`);
    },
    deleteEntityManual(id) {
      const s = getActiveState();
      const ent = s.entities[id];
      if (!ent) return;
      const deletedRelations = Object.values(s.relations).filter((r) => r && (r.fromId === id || r.toId === id));
      if (!editingTemplateId) {
        store.pushTrashItem('entity', { entity: ent, relations: deletedRelations }, { immediate: true });
      }
      for (const rel of deletedRelations) {
        delete s.relations[rel.id];
      }
      delete s.entities[id];
      s.scene.presentEntityIds = s.scene.presentEntityIds.filter((x) => x !== id);
      if (s.scene && s.scene.locationId === id) {
        s.scene.locationId = null;
      }
      commitActiveState(s, `删除条目「${ent.name}」`);
    },
    restoreTrashItem(trashId) {
      const res = store.restoreTrashItem(trashId, store.loadState());
      if (!res.ok) {
        toast('找不到该回收站条目', 'warn');
        return false;
      }
      commitManualState(res.state, `恢复已删除条目「${res.entity.name}」`);
      toast(`已恢复「${res.entity.name}」${res.restoredRelations ? `（含 ${res.restoredRelations} 条关系）` : ''}`, 'info');
      return true;
    },
    addEntitySecret(id, text, knownBy) {
      const s = getActiveState();
      const ent = s.entities[id];
      if (!ent) return;
      ent.canon.secrets.push({ id: `sec_${Date.now().toString(36)}`, text, knownBy });
      commitActiveState(s, `添加秘密「${ent.name}」`);
    },
    updateEntitySecret(id, idx, text, knownBy) {
      const s = getActiveState();
      const ent = s.entities[id];
      if (!ent || !ent.canon || !Array.isArray(ent.canon.secrets)) return;
      if (!Number.isInteger(idx) || idx < 0 || idx >= ent.canon.secrets.length) return;
      const cleanText = String(text == null ? '' : text).trim();
      if (!cleanText) return;
      const prev = ent.canon.secrets[idx] || {};
      ent.canon.secrets[idx] = {
        ...prev,
        text: cleanText,
        knownBy: Array.isArray(knownBy) ? knownBy : [],
      };
      commitActiveState(s, `编辑秘密「${ent.name}」`);
    },
    deleteEntitySecret(id, idx) {
      const s = getActiveState();
      const ent = s.entities[id];
      if (!ent) return;
      ent.canon.secrets.splice(idx, 1);
      commitActiveState(s, `删除秘密「${ent.name}」`);
    },
    addRelationManual(input) {
      const s = getActiveState();
      const rel = createRelation(input);
      s.relations[rel.id] = rel;
      commitActiveState(s, '手动添加关系');
    },
    updateRelationManual(relId, patch = {}) {
      const s = getActiveState();
      const rel = s.relations[relId];
      if (!rel || !patch || typeof patch !== 'object') return;
      const labelAB = patch.labelAB !== undefined ? String(patch.labelAB || '').trim() : rel.labelAB;
      const labelBA = patch.labelBA !== undefined ? String(patch.labelBA || '').trim() : rel.labelBA;
      if (!labelAB && !labelBA) return;
      rel.labelAB = labelAB;
      rel.labelBA = labelBA;
      if (patch.group !== undefined) rel.group = String(patch.group || '').trim() || rel.group || '社会';
      if (patch.note !== undefined) rel.note = String(patch.note || '').trim();
      if (patch.visibility !== undefined) {
        rel.visibility = patch.visibility === 'secret' ? 'secret' : 'public';
      }
      if (rel.visibility === 'secret') {
        if (patch.knownBy !== undefined) {
          rel.knownBy = Array.isArray(patch.knownBy) ? patch.knownBy : [];
        }
      } else {
        rel.knownBy = [];
      }
      commitActiveState(s, '编辑关系');
    },
    clearItemOwner(itemId) {
      const s = getActiveState();
      let removed = 0;
      for (const [rid, rel] of Object.entries(s.relations)) {
        if (!rel) continue;
        const otherId = rel.fromId === itemId ? rel.toId : (rel.toId === itemId ? rel.fromId : null);
        if (!otherId) continue;
        const otherEnt = s.entities[otherId];
        const role = otherEnt ? getEntityRole(s, otherEnt) : '';
        const isOwner = otherId === USER_TOKEN || role === 'character' || role === 'faction';
        if (isOwner) {
          delete s.relations[rid];
          removed += 1;
        }
      }
      if (removed > 0) commitActiveState(s, '清除器物归属');
    },
    setItemOwnerManual({ itemId, ownerId, labelAB = '归属', labelBA = '持有', visibility = 'public' }) {
      const s = getActiveState();
      if (!s.entities[itemId]) return;
      for (const [rid, rel] of Object.entries(s.relations)) {
        if (!rel) continue;
        const otherId = rel.fromId === itemId ? rel.toId : (rel.toId === itemId ? rel.fromId : null);
        if (!otherId) continue;
        const otherEnt = s.entities[otherId];
        const role = otherEnt ? getEntityRole(s, otherEnt) : '';
        const isOwner = otherId === USER_TOKEN || role === 'character' || role === 'faction';
        if (isOwner) delete s.relations[rid];
      }
      if (ownerId && ownerId !== '__UNOWNED__') {
        const rel = createRelation({
          fromId: itemId,
          toId: ownerId,
          labelAB: String(labelAB || '').trim() || '归属',
          labelBA: String(labelBA || '').trim() || '持有',
          group: '归属',
          visibility: visibility === 'secret' ? 'secret' : 'public',
        });
        s.relations[rel.id] = rel;
      }
      commitActiveState(s, '更新器物归属');
    },
    deleteRelationManual(relId) {
      const s = getActiveState();
      if (!s.relations[relId]) return;
      delete s.relations[relId];
      commitActiveState(s, '手动删除关系');
    },
    addChronicleEventManual({ title, detail, inWorldTime, visibility = 'public' }) {
      const s = getActiveState();
      const ev = createChronicleEvent({
        floorIndex: editingTemplateId ? -1 : chatArray().length - 1,
        inWorldTime: inWorldTime !== undefined ? String(inWorldTime).trim() : s.scene.inWorldTime,
        locationId: s.scene.locationId,
        title,
        detail,
        visibility: visibility === 'secret' ? 'secret' : 'public',
      });
      s.chronicle.events.push(ev);
      commitActiveState(s, `手动记事「${title}」`);
    },
    deleteChronicleEventManual(eventId) {
      const s = getActiveState();
      const before = s.chronicle.events.length;
      s.chronicle.events = s.chronicle.events.filter((e) => e.id !== eventId);
      if (s.chronicle.events.length !== before) {
        commitActiveState(s, '删除编年史事件');
      }
    },
    addThreadManual({ kind, title, detail, visibility = 'public' }) {
      const s = getActiveState();
      const th = createThread({
        kind,
        title,
        detail,
        visibility: visibility === 'secret' ? 'secret' : 'public',
      });
      s.threads[th.id] = th;
      commitActiveState(s, `手动新建线索「${title}」`);
    },
    deleteThreadManual(threadId) {
      const s = getActiveState();
      if (!s.threads[threadId]) return;
      delete s.threads[threadId];
      commitActiveState(s, '删除伏笔线索');
    },
    setThreadStatus(id, status) {
      const s = getActiveState();
      if (!s.threads[id]) return;
      s.threads[id].status = status;
      commitActiveState(s, '更新线索状态');
    },
    async archiveChronicleNow() {
      const res = await archiveChronicleEvents({
        client,
        config: loadSubApiConfig(),
        state: store.loadState(),
        keepRecent: 5,
      });
      if (!res.ok) {
        toast(res.error || '归档失败', 'error');
        return res;
      }
      commitManualState(res.state, `编年史归档「${res.chapter.title}」`);
      toast(`已归档 ${res.archivedCount} 条事件至「${res.chapter.title}」`, 'info');
      return res;
    },
    resolvePending(pendingId, action, editedOp = null) {
      const s = store.loadState();
      const ops = store.loadOps();
      const res = resolvePendingItem(s, ops, pendingId, action, editedOp);
      if (!res.ok) return;
      store.saveState(res.state, { immediate: true });
      store.saveOps(res.opsLog, { immediate: true });
      reinjectCurrent({ state: res.state });
      refreshHud();
      if (shell.isOpen()) shell.rerender();
    },
    resolveAllPending(action) {
      const mode = action === 'reject' ? 'reject' : 'accept';
      let s = store.loadState();
      let ops = store.loadOps();
      const queue = Array.isArray(s.pendingQueue) ? s.pendingQueue : [];
      const ids = (mode === 'accept' ? queue.filter((p) => p && p.op) : queue).map((p) => p.id);
      let count = 0;
      for (const id of ids) {
        const res = resolvePendingItem(s, ops, id, mode, null);
        if (res.ok) {
          s = res.state;
          ops = res.opsLog;
          count += 1;
        }
      }
      if (count > 0) {
        store.saveState(s, { immediate: true });
        store.saveOps(ops, { immediate: true });
        reinjectCurrent({ state: s });
        refreshHud();
        if (shell.isOpen()) shell.rerender();
        toast(mode === 'accept' ? `已采纳 ${count} 项待确认变更` : `已驳回 ${count} 项待确认变更`, 'info');
      }
      return count;
    },
    async proposeQuestionResolution(pendingId, { mode = 'ai_decide', answerText = '' } = {}) {
      const s = store.loadState();
      const item = (Array.isArray(s.pendingQueue) ? s.pendingQueue : []).find((p) => p && p.id === pendingId);
      if (!item) return { ok: false, ops: [], rejectedOps: [], previews: [], error: '未找到该待确认项' };
      const cleanAnswer = String(answerText || '').trim();
      let floorExcerpt = '';
      if (item.floorIndex >= 0) {
        const msg = chatArray()[item.floorIndex];
        if (msg && typeof msg.mes === 'string') {
          floorExcerpt = stripNonStoryBlocks(msg.mes).slice(0, 1200);
        }
      }
      const cfg = loadSubApiConfig();
      const slot = (cfg && cfg.primary) || {};
      const hasPrimary = (slot.backend === 'st_profile' && !!slot.stProfileId) || !!String(slot.baseUrl || '').trim();
      if (mode === 'answer' && !hasPrimary) {
        return buildLocalAnswerFallbackPreview(s, item, cleanAnswer);
      }
      const instruction = buildQuestionResolutionInstruction(s, item, {
        mode,
        answerText: cleanAnswer,
        floorExcerpt,
      });
      const res = await runWorkshopInstruction({
        client,
        config: cfg,
        state: s,
        instruction,
        scopeEntityIds: [],
      });
      if (!res.ok) {
        toast(res.error || '生成补全方案失败', 'error');
      } else if (!Array.isArray(res.previews) || !res.previews.length) {
        toast('后台模型未生成有效补充项，可重试或改用「记为待解伏笔」', 'warn');
      }
      return res;
    },
    async proposeQuestionResolutionBatch(pendingIds = []) {
      const s = store.loadState();
      const requested = Array.isArray(pendingIds) ? pendingIds : [];
      const reqSet = new Set(requested.map((x) => String(x || '').trim()).filter(Boolean));
      const queue = Array.isArray(s.pendingQueue) ? s.pendingQueue : [];
      const items = queue.filter((p) => p && !p.op && reqSet.has(p.id));
      if (!items.length) {
        return { ok: false, ops: [], rejectedOps: [], previews: [], pendingIds: [], error: '未找到可合并处理的待确认提问' };
      }
      if (items.length === 1) {
        const single = await actions.proposeQuestionResolution(items[0].id, { mode: 'ai_decide' });
        return { ...single, pendingIds: [items[0].id] };
      }
      const chat = chatArray();
      const excerptsByFloor = {};
      let floorCount = 0;
      for (const item of items) {
        if (floorCount >= 4) break;
        const fi = Number(item.floorIndex);
        if (!Number.isFinite(fi) || fi < 0 || excerptsByFloor[fi] !== undefined) continue;
        const msg = chat[fi];
        if (msg && typeof msg.mes === 'string') {
          excerptsByFloor[fi] = stripNonStoryBlocks(msg.mes).slice(0, 600);
          floorCount += 1;
        }
      }
      const instruction = buildBatchQuestionResolutionInstruction(s, items, { excerptsByFloor });
      const res = await runWorkshopInstruction({
        client,
        config: loadSubApiConfig(),
        state: s,
        instruction,
        scopeEntityIds: [],
      });
      if (!res.ok) {
        toast(res.error || '合并生成补全方案失败', 'error');
      } else if (!Array.isArray(res.previews) || !res.previews.length) {
        toast('后台模型未生成有效补充项，可重试或改用「记为待解伏笔」', 'warn');
      }
      return { ...res, pendingIds: items.map((x) => x.id) };
    },
    commitQuestionResolution(pendingIdOrIds, approvedOps = []) {
      if (!host.isChatReady()) {
        toast('当前尚未打开聊天，无法写入设定', 'warn');
        return false;
      }
      if (!Array.isArray(approvedOps) || !approvedOps.length) {
        toast('请至少勾选 1 项补充提案', 'warn');
        return false;
      }
      const rawIds = Array.isArray(pendingIdOrIds)
        ? pendingIdOrIds
        : (pendingIdOrIds ? [pendingIdOrIds] : []);
      const idSet = new Set(rawIds.map((x) => String(x || '').trim()).filter(Boolean));
      const curState = store.loadState();
      const curOps = store.loadOps();
      const curQueue = Array.isArray(curState.pendingQueue) ? curState.pendingQueue : [];
      const nextQueue = curQueue.filter((p) => !p || !idSet.has(p.id));
      const closedCount = Math.max(0, curQueue.length - nextQueue.length);
      const cleanedState = {
        ...curState,
        pendingQueue: nextQueue,
      };
      const reason = closedCount > 1 ? '批量采纳提问补全方案' : '采纳提问补全方案';
      const res = commitWorkshopPreview(cleanedState, curOps, approvedOps, reason);
      store.saveState(res.state, { immediate: true });
      store.saveOps(res.opsLog, { immediate: true });
      reinjectCurrent({ state: res.state });
      toast(
        closedCount > 1
          ? `已写入 ${approvedOps.length} 项设定并关闭 ${closedCount} 条提问`
          : `已写入 ${approvedOps.length} 项设定并关闭该提问`,
        'info'
      );
      refreshHud();
      if (shell.isOpen()) shell.rerender();
      return true;
    },
    convertPendingQuestionToThread(pendingId) {
      const s = store.loadState();
      const queue = Array.isArray(s.pendingQueue) ? s.pendingQueue : [];
      const idx = queue.findIndex((p) => p && p.id === pendingId);
      if (idx < 0) return false;
      const item = queue[idx];
      queue.splice(idx, 1);
      const targetLabel = resolvePendingTargetDisplay(s, item);
      const entRef = resolveEntityRef(s, item.targetId || item.targetName);
      const rawNote = String(item.note || '').replace(/^正文提及\s*/, '').trim();
      const shortNote = rawNote.length > 24 ? `${rawNote.slice(0, 24)}…` : rawNote;
      const title = (targetLabel && targetLabel !== '待确认项' && !shortNote.startsWith(targetLabel))
        ? `${targetLabel} · ${shortNote || '待解疑问'}`
        : (shortNote || `${targetLabel || '待解'}疑问`);
      const th = createThread({
        kind: 'mystery',
        title,
        detail: String(item.note || '').trim(),
        status: 'active',
        relatedEntityIds: entRef && entRef.entity ? [entRef.entity.id] : [],
        progress: item.floorIndex >= 0
          ? [{ floorKey: item.floorKey || '', floorIndex: item.floorIndex, note: '由待确认提问转为待解伏笔' }]
          : [],
      });
      s.threads[th.id] = th;
      const saved = commitManualState(s, '提问转为待解谜团');
      if (!saved) return false;
      toast('已记为待解伏笔/谜团，后续剧情中可自然揭晓', 'info');
      return true;
    },
    undoOp(floorKey, opIndex) {
      const ops = store.loadOps();
      const res = undoSingleOp(ops, chatArray(), floorKey, opIndex);
      if (!res.ok) return;
      store.saveState(res.state, { immediate: true });
      store.saveOps(res.opsLog, { immediate: true });
      reinjectCurrent({ state: res.state });
      refreshHud();
      if (shell.isOpen()) shell.rerender();
      toast('已撤销单条变更并重放状态', 'info');
    },
    rollbackFloor(floorIndex) {
      const curState = store.loadState();
      store.pushSnapshot(`回溯至楼层 #${floorIndex} 前备份`, curState, { immediate: true });
      const res = rollbackToFloor(store.loadOps(), chatArray(), floorIndex);
      store.saveState(res.state, { immediate: true });
      store.saveOps(res.opsLog, { immediate: true });
      reinjectCurrent({ state: res.state });
      refreshHud();
      if (shell.isOpen()) shell.rerender();
      toast(`已回溯至楼层 #${floorIndex}`, 'info');
    },
    async retryFloor(floorIndex) {
      const res = await extractor.extractFloor({
        config: loadSubApiConfig(),
        chatMessages: chatArray(),
        floorIndex,
        force: true,
      });
      if (res.ok) {
        reinjectCurrent();
        toast(`楼层 #${floorIndex} 同步完成`, 'info');
      } else if (!res.aborted) {
        toast(res.error || (res.refusal && res.refusal.reason) || '同步失败', 'error');
      }
      refreshHud();
      if (shell.isOpen()) shell.rerender();
      return res;
    },
    async catchUpUnsynced() {
      const res = await extractor.catchUpUnsyncedFloors({
        config: loadSubApiConfig(),
        chatMessages: chatArray(),
      });
      reinjectCurrent();
      refreshHud();
      if (shell.isOpen()) shell.rerender();
      if (!res.results.length) {
        toast('当前没有未整理的正式对话楼层', 'info');
        return { ...res, okCount: 0, failCount: 0, firstError: '' };
      }
      const okCount = res.results.filter((r) => r && r.ok).length;
      const failedList = res.results.filter((r) => !r || !r.ok);
      const failCount = failedList.length;
      const firstFailed = failedList[0] || null;
      const firstError = firstFailed ? (firstFailed.error || (firstFailed.refusal && firstFailed.refusal.reason) || '') : '';
      if (failCount > 0) {
        toast(
          `补扫完成：成功 ${okCount} 层，失败 ${failCount} 层${firstError ? `（${firstError}）` : '（可在对应楼层点击重新整理）'}`,
          'error',
          6500
        );
      } else {
        toast(`补扫完成（已整理 ${okCount} 层）`, 'info');
      }
      return { ...res, okCount, failCount, firstError };
    },
    createSnapshot(reason) {
      store.pushSnapshot(reason, store.loadState(), { immediate: true });
      toast('安全快照已保存', 'info');
      if (shell.isOpen()) shell.rerender();
    },
    restoreSnapshot(snapId) {
      const res = store.restoreSnapshot(snapId, store.loadState());
      if (!res.ok) return;
      writeTplUsed(null);
      commitManualState(res.state, '还原安全快照');
      toast('快照已还原（原状态已自动备份）', 'info');
    },
    async runSandbox(simulatedUserInput, useSelector) {
      const state = getActiveState();
      const chat = chatArray();
      let selectorResult = null;
      let selectorFallback = false;
      if (useSelector) {
        const base = expandGraphScores(state, scoreEntities(state, chat, { simulatedUserInput }).scoresMap);
        const sel = await runPreTurnSelector({
          client,
          config: { ...loadSubApiConfig(), enablePreTurnSelector: true },
          state,
          chatMessages: simulatedUserInput ? [...chat, { is_user: true, mes: simulatedUserInput }] : chat,
          scoresMap: base.scoresMap,
        });
        selectorResult = sel.selectorResult;
        selectorFallback = sel.fallback;
      }
      const c = host.getContext() || {};
      const activeSpeakerNames = [c.name1, c.name2].filter(Boolean);
      return runSchedulePipeline(state, chat, {
        simulatedUserInput,
        budget: budgetOptsFromPrefs(),
        selectorResult,
        selectorFallback,
        activeSpeakerNames,
      });
    },
    toggleEntityPin(id) {
      const s = getActiveState();
      const ent = s.entities[id];
      if (!ent) return;
      ent.flags.pinMode = ent.flags.pinMode === 'none' ? 'always' : 'none';
      if (ent.flags.pinMode !== 'none') ent.flags.muteMode = 'none';
      commitActiveState(s, '切换始终详细带入');
    },
    toggleEntityMute(id) {
      const s = getActiveState();
      const ent = s.entities[id];
      if (!ent) return;
      ent.flags.muteMode = ent.flags.muteMode === 'none' ? 'always' : 'none';
      if (ent.flags.muteMode !== 'none') ent.flags.pinMode = 'none';
      commitActiveState(s, '切换屏蔽带入');
    },
    async runWorkshop(instruction) {
      const res = await runWorkshopInstruction({
        client,
        config: loadSubApiConfig(),
        state: getActiveState(),
        instruction,
      });
      if (!res.ok) toast(res.error || '工坊生成失败', 'error');
      return res;
    },
    commitWorkshop(approvedOps) {
      if (editingTemplateId) {
        const res = commitWorkshopPreview(getActiveState(), { v: 4, patches: {}, patchOrder: [], audit: [] }, approvedOps);
        const saved = commitActiveState(res.state, `工坊写入 ${approvedOps.length} 项提案`);
        if (!saved) return false;
        toast(`已写入模板（${approvedOps.length} 项提案）`, 'info');
        return true;
      }
      if (!host.isChatReady()) {
        toast('当前尚未打开聊天；如需提前搭建设定，请前往「模板库」进入模板编辑模式', 'warn', 4200);
        return false;
      }
      const res = commitWorkshopPreview(store.loadState(), store.loadOps(), approvedOps);
      store.saveState(res.state, { immediate: true });
      store.saveOps(res.opsLog, { immediate: true });
      reinjectCurrent({ state: res.state });
      toast(`已采纳 ${approvedOps.length} 项提案`, 'info');
      refreshHud();
      return true;
    },
    addGoal({ kind, text }) {
      const s = getActiveState();
      const g = createSettingGoal({ kind, text });
      s.goals[g.id] = g;
      commitActiveState(s, '新增设定方向');
    },
    toggleGoal(id) {
      const s = getActiveState();
      if (!s.goals[id]) return;
      s.goals[id].on = !s.goals[id].on;
      commitActiveState(s, '切换设定方向');
    },
    toggleGoalDone(id) {
      const s = getActiveState();
      if (!s.goals[id]) return;
      s.goals[id].done = !s.goals[id].done;
      commitActiveState(s, '切换方向完成态');
    },
    deleteGoal(id) {
      const s = getActiveState();
      delete s.goals[id];
      commitActiveState(s, '删除设定方向');
    },
    readCurrentCardLore() {
      const c = host.getContext() || {};
      const ch = Array.isArray(c.characters) ? c.characters[c.characterId] : null;
      if (!ch) return '';
      return [ch.name, ch.description, ch.personality, ch.scenario].filter(Boolean).join('\n\n');
    },
    async runOnboarding(rawSourceText, genrePreset) {
      const res = await runOnboardingDecompose({
        client,
        config: loadSubApiConfig(),
        rawSourceText,
        genrePreset,
      });
      if (!res.ok) toast(res.error || '拆解失败', 'error');
      return res;
    },
    commitOnboarding(preview) {
      if (editingTemplateId) {
        const cur = getActiveState();
        const res = commitWorkshopPreview(cur, { v: 4, patches: {}, patchOrder: [], audit: [] }, preview.ops || [], '开局 AI 建库');
        if (preview.scene) {
          res.state = applyScenePatch(res.state, preview.scene, { floorIndex: -1 });
        }
        commitActiveState(res.state, '开局 AI 建库写入模板');
        toast('已写入当前编辑模板', 'info');
        return;
      }
      const cur = store.loadState();
      store.pushSnapshot('开局 AI 建库前备份', cur, { immediate: true });
      const res = commitWorkshopPreview(cur, store.loadOps(), preview.ops || [], '开局 AI 建库');
      if (preview.scene) {
        res.state = applyScenePatch(res.state, preview.scene, { floorIndex: -1 });
      }
      writeTplUsed(null);
      commitManualState(res.state, '开局 AI 建库完成');
      toast('初始世界已建库', 'info');
    },
    toggleDirectorEnabled() {
      const s = store.loadState();
      s.director.enabled = !s.director.enabled;
      commitDirectorState(s);
    },
    setDirectorNote(text) {
      const s = store.loadState();
      const trimmed = String(text || '').trim();
      s.director = setDirectorNote(s.director, trimmed, chatArray());
      commitDirectorState(s);
      toast(trimmed ? '导演指令已就绪（下一轮生效）' : '已清空导演指令', 'info');
    },
    clearDirectorNote() {
      const s = store.loadState();
      s.director = clearDirectorNote(s.director);
      commitDirectorState(s);
    },
    toggleGodMode() {
      const s = store.loadState();
      s.director = setGodMode(s.director, !(s.director.godMode && s.director.godMode.on), chatArray());
      commitDirectorState(s);
    },
    toggleSceneOverride(kind, entityId) {
      const s = store.loadState();
      const cur = Array.isArray(s.director.sceneOverrides && s.director.sceneOverrides[kind])
        ? [...s.director.sceneOverrides[kind]]
        : [];
      const next = cur.includes(entityId) ? cur.filter((x) => x !== entityId) : [...cur, entityId];
      s.director = setSceneOverride(s.director, { [kind]: next }, chatArray());
      commitDirectorState(s);
    },
    clearSceneOverrides() {
      const s = store.loadState();
      s.director = clearSceneOverrides(s.director);
      commitDirectorState(s);
    },
    saveSettings(nextSubApi, nextUiPrefs) {
      saveSubApiConfig(nextSubApi);
      if (typeof client.resetAdaptiveCache === 'function') client.resetAdaptiveCache();
      saveUiPrefs(nextUiPrefs);
      reinjectCurrent();
      refreshHud();
      if (shell.isOpen()) shell.rerender();
    },
    async testSubApiSlot(slotName) {
      const label = slotName === 'selector' ? '辅助挑选模型' : '主力整理模型';
      const res = await client.testSlotConnection(loadSubApiConfig(), slotName);
      if (res.ok) toast(`${label}连通成功（${res.elapsedMs}ms）`, 'info');
      else toast(`${label}失败：${res.error || (res.refusal && res.refusal.reason)}`, 'error');
      return res;
    },
    applyGenrePreset(presetId) {
      const s = getActiveState();
      const p = getGenrePreset(presetId);
      s.genrePreset = p.id;
      s.stateFieldsSchema = deepClone(p.stateFields);
      commitActiveState(s, `切换题材预设「${p.name}」`);
    },
    cycleTheme() {
      const p = loadUiPrefs();
      const nextTheme = p.theme === 'dark' ? 'light' : 'dark';
      saveUiPrefs({ ...p, theme: nextTheme });
      refreshHud();
    },
    parseStPresetJson(raw) {
      try {
        return extractJailbreakFromStPreset(raw);
      } catch (e) {
        toast(`解析酒馆预设失败：${e.message}`, 'error');
        return null;
      }
    },
    loadStMainPresetForExtract(presetName = '') {
      const read = readStMainPreset(host.getContext(), presetName);
      if (!read.ok || !read.presetData) {
        toast(read.error || '未检测到可用的酒馆主预设', 'warn');
        return null;
      }
      try {
        return extractJailbreakFromStPreset(read.presetData, { presetName: read.presetName });
      } catch (e) {
        toast(`解析酒馆主预设失败：${e.message}`, 'error');
        return null;
      }
    },
    exportWorldJson() {
      const text = JSON.stringify(getActiveState(), null, 2);
      try {
        if (W && W.navigator && W.navigator.clipboard && typeof W.navigator.clipboard.writeText === 'function') {
          W.navigator.clipboard.writeText(text);
        }
      } catch (e) {}
      toast(editingTemplateId ? '已将当前编辑模板 JSON 复制到剪贴板' : '已将当前世界备份 JSON 复制到剪贴板', 'info');
      return text;
    },
    importWorldJson(raw, opts = {}) {
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') {
          toast('导入失败：内容必须是有效的 JSON 对象', 'error');
          return null;
        }
        if (Array.isArray(parsed['分类'])) {
          toast('已不再支持 4.0 之前的旧版格式导入，请使用新版备份 JSON', 'error');
          return null;
        }
        const mode = opts && opts.mode === 'merge' ? 'merge' : 'replace';
        if (mode === 'merge') {
          const curActive = getActiveState();
          if (!editingTemplateId && hasWorldContent(curActive)) {
            store.pushSnapshot('合并导入 JSON 前备份', curActive, { immediate: true });
          }
          const merged = mergeWorldStates(curActive, parsed);
          commitActiveState(merged.state, editingTemplateId ? '合并导入 JSON 到模板' : '合并导入 JSON');
          const parts = [`新增 ${merged.addedEntities} 条目`];
          if (merged.addedRelations > 0) parts.push(`${merged.addedRelations} 关系`);
          const skipped = merged.skippedIdentical + merged.skippedDupBody;
          if (skipped > 0) parts.push(`跳过重复 ${skipped} 条`);
          if (merged.keptNameConflicts > 0) parts.push(`保留同名异义 ${merged.keptNameConflicts} 条`);
          toast(`合并导入完成：${parts.join(' / ')}`, 'info');
          return merged;
        }
        if (editingTemplateId) {
          commitActiveState(parsed, '导入 JSON 到模板');
          toast('已导入至当前编辑模板', 'info');
          return { mode: 'replace' };
        }
        const cur = store.loadState();
        store.pushSnapshot('导入 JSON 前备份', cur, { immediate: true });
        writeTplUsed(null);
        commitManualState(parsed, '导入 JSON');
        toast('世界数据导入成功', 'info');
        return { mode: 'replace' };
      } catch (e) {
        toast(`导入失败：${e.message}`, 'error');
        return null;
      }
    },
    /* ---------- 全局模板库与人物自动挂载 ---------- */
    createBlankTemplate({ name, description = '' } = {}) {
      if (!host.hasGlobalStorage()) {
        toast('当前环境未开放全局存储，无法新建模板', 'error');
        return null;
      }
      const entry = createTemplateEntry({
        name,
        description,
        state: createEmptyState(),
      });
      const res = upsertTemplate(loadTemplateLib(), entry);
      if (!res.ok) {
        toast(res.error || '新建模板失败', 'warn');
        return null;
      }
      if (!saveTemplateLib(res.lib)) {
        toast('保存模板库失败', 'error');
        return null;
      }
      editingTemplateId = res.template.id;
      toast(`已新建模板《${res.template.name}》并进入编辑模式`, 'info');
      if (shell.isOpen()) shell.rerender();
      return res.template;
    },
    enterTemplateEditMode(templateId) {
      const tpl = findTemplateById(loadTemplateLib(), templateId);
      if (!tpl) {
        toast('找不到该模板', 'warn');
        return false;
      }
      editingTemplateId = tpl.id;
      toast(`已进入模板《${tpl.name}》编辑模式（不影响当前聊天）`, 'info');
      if (shell.isOpen()) shell.rerender();
      return true;
    },
    exitTemplateEditMode({ silent = false } = {}) {
      if (!editingTemplateId) return false;
      editingTemplateId = null;
      if (!silent) toast('已返回当前聊天', 'info');
      if (shell.isOpen()) shell.rerender();
      return true;
    },
    saveCurrentAsTemplate({ name, description = '', entityIds = null } = {}) {
      if (!host.hasGlobalStorage()) {
        toast('当前环境未开放全局存储，无法保存模板', 'error');
        return false;
      }
      const baseState = getActiveState();
      const targetState = Array.isArray(entityIds) && entityIds.length > 0
        ? extractSubsetForTemplate(baseState, entityIds).state
        : sanitizeTemplateState(baseState);
      const entry = createTemplateEntry({ name, description, state: targetState });
      const res = upsertTemplate(loadTemplateLib(), entry);
      if (!res.ok) {
        toast(res.error || '保存模板失败', 'warn');
        return false;
      }
      if (!saveTemplateLib(res.lib)) {
        toast('保存模板库失败', 'error');
        return false;
      }
      toast(`已保存模板《${res.template.name}》`, 'info');
      if (shell.isOpen()) shell.rerender();
      return true;
    },
    updateTemplateFromCurrent(templateId) {
      const tpl = findTemplateById(loadTemplateLib(), templateId);
      if (!tpl) {
        toast('找不到该模板', 'warn');
        return false;
      }
      const srcState = store.loadState();
      if (!hasWorldContent(srcState)) {
        toast('当前聊天尚无世界设定，已取消覆盖模板', 'warn');
        return false;
      }
      const res = upsertTemplate(loadTemplateLib(), {
        ...tpl,
        state: sanitizeTemplateState(srcState),
      });
      if (!res.ok || !saveTemplateLib(res.lib)) {
        toast(res.error || '更新模板失败', 'error');
        return false;
      }
      toast(`已用当前世界更新《${tpl.name}》（名称与人物绑定保留）`, 'info');
      if (shell.isOpen()) shell.rerender();
      return true;
    },
    applyTemplateToChat(templateId) {
      if (!host.isChatReady()) {
        toast('当前尚未打开聊天，请先进入一个聊天再套用', 'warn');
        return false;
      }
      const tpl = findTemplateById(loadTemplateLib(), templateId);
      if (!tpl) {
        toast('找不到该模板', 'warn');
        return false;
      }
      const cur = store.loadState();
      if (hasWorldContent(cur)) {
        store.pushSnapshot(`套用模板《${tpl.name}》前备份`, cur, { immediate: true });
      }
      editingTemplateId = null;
      dismissedPersonaNoticeKey = '';
      const who = getCurrentPersonaNow();
      writeTplUsed({ id: tpl.id, name: tpl.name, persona: who.name, avatar: who.avatar });
      commitManualState(sanitizeTemplateState(deepClone(tpl.state)), `套用模板《${tpl.name}》`);
      toast(`已套用模板《${tpl.name}》`, 'info');
      return true;
    },
    bindTemplatePersona(templateId, personaRef) {
      const res = bindTemplateToPersona(loadTemplateLib(), templateId, personaRef);
      if (!res.ok) {
        toast(res.error || '绑定人物失败', 'warn');
        return false;
      }
      if (!saveTemplateLib(res.lib)) {
        toast('保存模板库失败', 'error');
        return false;
      }
      const extra = res.unboundName ? `（已自动解除原《${res.unboundName}》的绑定）` : '';
      toast(`已将《${res.template.name}》挂载到「${res.template.persona.name || res.template.persona.avatar}」${extra}`, 'info');
      if (shell.isOpen()) shell.rerender();
      return true;
    },
    unbindTemplatePersona(templateId) {
      const res = unbindTemplatePersonaInLib(loadTemplateLib(), templateId);
      if (!res.ok || !saveTemplateLib(res.lib)) return false;
      toast(`已解除《${res.template.name}》的人物挂载`, 'info');
      if (shell.isOpen()) shell.rerender();
      return true;
    },
    setDefaultTemplate(templateId) {
      const res = setDefaultTemplateInLib(loadTemplateLib(), templateId);
      if (!res.ok || !saveTemplateLib(res.lib)) return false;
      toast(res.defaultId ? '已设为新聊天默认模板' : '已取消全局默认模板', 'info');
      if (shell.isOpen()) shell.rerender();
      return true;
    },
    renameTemplate(templateId, newName) {
      const res = renameTemplateInLib(loadTemplateLib(), templateId, newName);
      if (!res.ok) {
        toast(res.error || '改名失败', 'warn');
        return false;
      }
      if (!saveTemplateLib(res.lib)) return false;
      toast(`模板已改名为《${res.template.name}》`, 'info');
      if (shell.isOpen()) shell.rerender();
      return true;
    },
    deleteTemplate(templateId) {
      const res = deleteTemplateFromLib(loadTemplateLib(), templateId);
      if (!res.ok || !saveTemplateLib(res.lib)) return false;
      if (editingTemplateId === templateId) editingTemplateId = null;
      toast('已删除模板', 'info');
      if (shell.isOpen()) shell.rerender();
      return true;
    },
    toggleChatNoAutoTemplate() {
      if (!host.isChatReady()) {
        toast('当前尚未打开聊天', 'warn');
        return false;
      }
      const next = !isChatNoAutoTpl();
      host.writeChatKey(KEYS.CHAT_NO_AUTO_TPL, next ? 1 : null);
      host.saveChatMetadata();
      toast(next ? '本聊天已关闭自动挂载模板' : '本聊天已恢复自动挂载模板', 'info');
      if (shell.isOpen()) shell.rerender();
      return true;
    },
    saveItemSnippet({ name, entityIds = [] } = {}) {
      if (!host.hasGlobalStorage()) {
        toast('当前环境未开放全局存储，无法保存片段', 'error');
        return false;
      }
      const cleanName = String(name || '').trim().slice(0, 80);
      if (!cleanName) {
        toast('片段名称不能为空', 'warn');
        return false;
      }
      const subset = extractSubsetForTemplate(getActiveState(), entityIds);
      if (!subset.entities.length) {
        toast('请至少选择一条有效设定', 'warn');
        return false;
      }
      const lib = loadItemSnippetLib();
      if (lib.list.some((x) => x.name.toLowerCase() === cleanName.toLowerCase())) {
        toast(`已存在同名片段「${cleanName}」`, 'warn');
        return false;
      }
      lib.list.push({
        id: `snip_${Date.now().toString(36)}`,
        name: cleanName,
        categories: subset.categories,
        entities: subset.entities,
        relations: subset.relations,
        updatedAt: new Date().toISOString(),
      });
      if (!saveItemSnippetLib(lib)) return false;
      toast(`已保存片段《${cleanName}》（${subset.entities.length} 条目 / ${subset.relations.length} 关系）`, 'info');
      if (shell.isOpen()) shell.rerender();
      return true;
    },
    applyItemSnippetToActive(snippetId) {
      const lib = loadItemSnippetLib();
      const sn = lib.list.find((x) => x.id === snippetId);
      if (!sn) return false;
      const merged = mergeItemSnippetIntoState(getActiveState(), sn);
      commitActiveState(merged.state, `合并片段《${sn.name}》`);
      toast(`已合并 ${merged.addedEntities} 条目 / ${merged.addedRelations} 关系（跳过同名 ${merged.skippedCount} 条）`, 'info');
      return true;
    },
    renameItemSnippet(snippetId, newName) {
      const cleanName = String(newName || '').trim().slice(0, 80);
      if (!cleanName) return false;
      const lib = loadItemSnippetLib();
      const target = lib.list.find((x) => x.id === snippetId);
      if (!target) return false;
      if (lib.list.some((x) => x.id !== snippetId && x.name.toLowerCase() === cleanName.toLowerCase())) {
        toast(`已存在同名片段「${cleanName}」`, 'warn');
        return false;
      }
      target.name = cleanName;
      target.updatedAt = new Date().toISOString();
      if (!saveItemSnippetLib(lib)) return false;
      toast(`片段已改名为《${cleanName}》`, 'info');
      if (shell.isOpen()) shell.rerender();
      return true;
    },
    deleteItemSnippet(snippetId) {
      const lib = loadItemSnippetLib();
      const before = lib.list.length;
      lib.list = lib.list.filter((x) => x.id !== snippetId);
      if (lib.list.length === before || !saveItemSnippetLib(lib)) return false;
      toast('已删除条目片段', 'info');
      if (shell.isOpen()) shell.rerender();
      return true;
    },
    exportTemplatesBundle() {
      const text = JSON.stringify(buildTemplatesBundle(loadTemplateLib(), loadItemSnippetLib()), null, 2);
      try {
        if (W && W.navigator && W.navigator.clipboard && typeof W.navigator.clipboard.writeText === 'function') {
          W.navigator.clipboard.writeText(text);
        }
      } catch (e) {}
      toast('已将完整模板库备份 JSON 复制到剪贴板', 'info');
      return text;
    },
    importTemplatesBundle(raw) {
      const res = parseTemplatesBundle(raw, loadTemplateLib(), loadItemSnippetLib());
      if (!res.ok) {
        toast(res.error || '导入模板库失败', 'error');
        return false;
      }
      saveTemplateLib(res.templates);
      saveItemSnippetLib(res.snippets);
      toast(`导入完成：新增模板 ${res.addedTemplates} 套（跳过同名 ${res.skippedTemplates}）、片段 ${res.addedSnippets} 个（跳过同名 ${res.skippedSnippets}）`, 'info');
      if (shell.isOpen()) shell.rerender();
      return true;
    },
    dismissPersonaNotice(key) {
      dismissedPersonaNoticeKey = String(key || '');
    },
  };

  const shell = createWorkbenchShell({
    doc: D,
    win: W,
    getContextData: () => {
      const chatState = store.loadState();
      const editingTemplate = getEditingTemplate();
      const activeState = editingTemplate ? sanitizeTemplateState(deepClone(editingTemplate.state)) : chatState;
      const templateLib = loadTemplateLib();
      const itemSnippetLib = loadItemSnippetLib();
      const currentPersona = getCurrentPersonaNow();
      const stPersonas = listStPersonas(host.getContext(), { lastAvatar: lastPersonaAvatar, doc: D });
      const tplUsed = readTplUsed();
      const chatNoAutoTpl = isChatNoAutoTpl();
      const personaNotice = editingTemplate
        ? null
        : checkPersonaTemplateNotice({
          state: chatState,
          lib: templateLib,
          who: currentPersona,
          tplUsed,
          dismissedKey: dismissedPersonaNoticeKey,
        });
      const hostCtx = host.getContext();
      const stPresetList = listStMainPresets(hostCtx);
      const stMainPresetInfo = {
        ...stPresetList,
        liveSummary: resolveMainPresetWrapperMessages(hostCtx),
      };
      const chatList = chatArray();
      const opsNow = store.loadOps();
      const allStatuses = extractor.getAllStatuses();
      const unsyncedCount = countUnsyncedFloors(chatList, opsNow, allStatuses);
      const failedFloors = Object.values(allStatuses)
        .filter((rec) => rec && (rec.status === 'error' || rec.status === 'refused') && Number(rec.floorIndex) >= 0)
        .sort((a, b) => (Number(b.floorIndex) || 0) - (Number(a.floorIndex) || 0))
        .slice(0, 3);
      return {
        state: activeState,
        opsLog: opsNow,
        trash: store.loadTrash(),
        subApiConfig: loadSubApiConfig(),
        uiPrefs: loadUiPrefs(),
        stProfiles: listStConnectionProfiles(hostCtx),
        stMainPresetInfo,
        unsyncedCount,
        failedFloors,
        editingTemplate,
        templateLib,
        itemSnippetLib,
        hasGlobalStorage: host.hasGlobalStorage(),
        chatReady: host.isChatReady(),
        currentPersona,
        stPersonas,
        tplUsed,
        chatNoAutoTpl,
        personaNotice,
        chatMessages: chatList,
        scheduleResult: latestSchedule,
        directorActive: !!(chatState.director && chatState.director.enabled && ((chatState.director.note && chatState.director.note.text) || (chatState.director.godMode && chatState.director.godMode.on))),
        syncing: extractor.isBusy(),
      };
    },
    actions,
  });

  const hud = createChatHud({
    doc: D,
    win: W,
    getUiPrefs: loadUiPrefs,
    onCommand: async (cmd, payload = {}) => {
      if (cmd === 'open_workbench') {
        shell.open();
      } else if (cmd === 'hud_ball_move') {
        saveUiPrefs({ ...loadUiPrefs(), hudBallPos: { right: payload.right, bottom: payload.bottom } });
      } else if (cmd === 'retry') {
        await actions.retryFloor(payload.floorIndex);
      } else if (cmd === 'skip') {
        extractor.skipFloor(payload.floorKey);
        refreshHud();
      } else if (cmd === 'quick_note') {
        shell.open();
        const m = shell.getModal();
        if (m) {
          m.openQuickNoteModal({
            state: store.loadState(),
            floorKey: payload.floorKey,
            floorIndex: payload.floorIndex,
            onSubmit: (data) => {
              extractor.applyQuickNote(data);
              reinjectCurrent();
              refreshHud();
              if (shell.isOpen()) shell.rerender();
            },
          });
        }
      } else if (cmd === 'open_review') {
        shell.getUiState().reviewSubTab = 'pending';
        shell.open('review');
      } else if (cmd === 'undo_floor') {
        actions.rollbackFloor(Math.max(0, payload.floorIndex - 1));
      }
    },
  });

  function mountWandMenu() {
    if (!D || !D.getElementById) return;
    const menu = D.getElementById('extensionsMenu');
    if (menu && !D.getElementById(DOM.MENU_WRAP_ID)) {
      const wrap = D.createElement('div');
      wrap.id = DOM.MENU_WRAP_ID;
      wrap.className = 'list-group-item flex-container flexGap5 interactable';
      wrap.innerHTML = `<div class="fa-solid fa-globe"></div><span>打开世界基底</span>`;
      menu.appendChild(wrap);
    }
    if (W && typeof W.addEventListener === 'function') {
      if (wandCleanup) wandCleanup();
      const onCapture = (ev) => {
        const t = ev.target;
        if (!t || typeof t.closest !== 'function') return;
        if (t.closest(`#${DOM.MENU_WRAP_ID}`)) {
          ev.stopPropagation();
          shell.open();
        } else if (t.closest('#extensionsMenuButton')) {
          setTimeout(() => mountWandMenu(), 0);
        }
      };
      W.addEventListener('click', onCapture, true);
      wandCleanup = () => W.removeEventListener('click', onCapture, true);
    }
  }

  function detectLegacyV3Worldbooks() {
    const legacyNames = ['【世界基底（自动）】', '【特殊系统】', '世界基底-自动-世界书'];
    const found = [];
    try {
      const c = host.getContext();
      const wiSelected = c && c.extensionSettings && c.extensionSettings.world_info && Array.isArray(c.extensionSettings.world_info.selected_world_info)
        ? c.extensionSettings.world_info.selected_world_info
        : (W && Array.isArray(W.selected_world_info) ? W.selected_world_info : []);
      for (const nm of wiSelected) {
        const s = String(nm || '').trim();
        if (legacyNames.includes(s) && !found.includes(s)) found.push(s);
      }
    } catch (e) {}
    return found;
  }

  function mountSettingsDrawer() {
    if (!D || !D.getElementById) return;
    const hostEl = D.getElementById('extensions_settings2') || D.getElementById('extensions_settings');
    if (!hostEl || D.getElementById(DOM.SETTINGS_ID)) return;
    const legacyBooks = detectLegacyV3Worldbooks();
    const legacyWarnHtml = legacyBooks.length
      ? `<div class="wb4-exts-warn" data-wb4-legacy-warn>提示：检测到旧版世界书「${escapeHtml(legacyBooks.join('、'))}」仍处于启用状态，建议取消勾选以免与内置规则重复冲突。</div>`
      : '';
    const el = D.createElement('div');
    el.id = DOM.SETTINGS_ID;
    el.className = 'extension_container';
    el.innerHTML = `<div class="inline-drawer">
      <div class="inline-drawer-toggle inline-drawer-header"><b>世界基底（自动）v${escapeHtml(WB4_VERSION)}</b><div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div></div>
      <div class="inline-drawer-content">
        <div class="wb4-exts-meta">后台自动整理设定 · 按需带入上下文 · 拒答自动重试</div>
        <div class="wb4-exts-actions">
          <button type="button" class="menu_button" data-wb4-drawer-open="dashboard">打开工作台</button>
          <button type="button" class="menu_button" data-wb4-drawer-open="settings">模型与设置</button>
        </div>
        ${legacyWarnHtml}
      </div>
    </div>`;
    el.addEventListener('click', (ev) => {
      const btn = ev.target && ev.target.closest ? ev.target.closest('[data-wb4-drawer-open]') : null;
      if (btn) shell.open(btn.getAttribute('data-wb4-drawer-open'));
    });
    hostEl.appendChild(el);
    settingsDrawerEl = el;
  }

  function onHostEvent(eventName, cb) {
    const c = host.getContext();
    const ET = (c && (c.event_types || c.eventTypes)) || {};
    const es = c && c.eventSource;
    if (es && ET[eventName]) {
      es.on(ET[eventName], cb);
      eventBindings.push([ET[eventName], cb]);
    }
  }

  function unbindHostEvents() {
    const c = host.getContext();
    const es = c && c.eventSource;
    for (const [ev, cb] of eventBindings) {
      try {
        if (es && typeof es.removeListener === 'function') es.removeListener(ev, cb);
        else if (es && typeof es.off === 'function') es.off(ev, cb);
      } catch (e) {}
    }
    eventBindings = [];
  }

  function syncRollbackIfStale(chatMessages, opts = {}) {
    const msgs = Array.isArray(chatMessages) ? chatMessages : chatArray();
    const surviving = new Set();
    for (const m of msgs) {
      if (m && !m.is_user) surviving.add(floorKeyOf(m));
    }
    const ops = store.loadOps();
    const curState = opts.state || store.loadState();
    const hasStalePatch = Object.keys((ops && ops.patches) || {}).some((k) => !surviving.has(k));
    const hasStalePending = Array.isArray(curState.pendingQueue)
      && curState.pendingQueue.some((p) => p && p.floorKey && !surviving.has(p.floorKey));
    if (!hasStalePatch && !hasStalePending) {
      return { rolledBack: false, state: curState, opsLog: ops, prunedKeys: [] };
    }
    const rebuilt = rebuildFromChat(ops, msgs, curState);
    if (opts.persist !== false) {
      store.saveState(rebuilt.state, { immediate: true });
      store.saveOps(rebuilt.opsLog, { immediate: true });
    }
    return {
      rolledBack: true,
      state: rebuilt.state,
      opsLog: rebuilt.opsLog,
      prunedKeys: rebuilt.prunedKeys,
    };
  }

  function pruneOneShotsAndSave(state, chat, opts = {}) {
    const s = state || store.loadState();
    const msgs = Array.isArray(chat) ? chat : chatArray();
    const beforeDir = JSON.stringify(s.director || null);
    s.director = pruneExpiredOneShots(s.director, msgs);
    const dirChanged = JSON.stringify(s.director || null) !== beforeDir;
    const entChanged = pruneExpiredEntityOneShots(s, msgs);
    if (opts.persist !== false && (dirChanged || entChanged)) {
      store.saveState(s);
    }
    return s;
  }

  function prepareGenerationContext(rawChat, genType) {
    const evType = String(genType || '').toLowerCase();
    if (evType === 'quiet') return { skip: true };
    let effectiveMsgs = Array.isArray(rawChat) ? rawChat : chatArray();
    const isRegen = evType === 'regenerate' || evType === 'swipe';
    if (
      isRegen
      && effectiveMsgs.length > 0
      && effectiveMsgs[effectiveMsgs.length - 1]
      && !effectiveMsgs[effectiveMsgs.length - 1].is_user
    ) {
      effectiveMsgs = effectiveMsgs.slice(0, -1);
    }
    const survivingKeys = new Set(
      effectiveMsgs.filter((m) => m && !m.is_user).map((m) => floorKeyOf(m))
    );
    extractor.cancelStaleFloors(survivingKeys);
    const shouldPersist = evType !== 'swipe';
    const rb = syncRollbackIfStale(effectiveMsgs, { persist: shouldPersist });
    let state = shouldPersist ? rb.state : deepClone(rb.state);
    if (isRegen) {
      const rebased = rebaseOneShotsForRegenerate(state, effectiveMsgs);
      if (rebased && shouldPersist) {
        store.saveState(state, { immediate: true });
      }
    }
    if (evType !== 'impersonate') {
      state = pruneOneShotsAndSave(state, effectiveMsgs, { persist: shouldPersist });
    }
    return {
      skip: false,
      effectiveMsgs,
      state,
      rolledBack: rb.rolledBack,
    };
  }

  function handleRollbackEvent() {
    extractor.cancelAll();
    const chat = chatArray();
    const res = rebuildFromChat(store.loadOps(), chat, store.loadState());
    res.state.director = pruneExpiredOneShots(res.state.director, chat);
    pruneExpiredEntityOneShots(res.state, chat);
    store.saveState(res.state, { immediate: true });
    store.saveOps(res.opsLog, { immediate: true });
    reinjectCurrent({ chat, state: res.state });
    refreshHud();
    if (shell.isOpen()) shell.rerender();
  }

  function handleChatChanged() {
    editingTemplateId = null;
    dismissedPersonaNoticeKey = '';
    extractor.cancelAll();
    store.flushPersist();
    if (!maybeAutoMountTemplate()) reinjectCurrent();
    refreshHud();
    if (shell.isOpen()) shell.rerender();
  }

  function handlePersonaChanged(avatarId) {
    if (typeof avatarId === 'string' && avatarId.trim()) {
      lastPersonaAvatar = avatarId.trim();
    }
    dismissedPersonaNoticeKey = '';
    if (!editingTemplateId) {
      maybeAutoMountTemplate();
    }
    refreshHud();
    if (shell.isOpen()) shell.rerender();
  }

  async function interceptor(chat, contextSize, abort, type) {
    if (!active) return;
    // 1. 浅克隆移除历史中的旧版 <world_edit>（绝不原地改动原始 ctx.chat[i].mes）
    if (Array.isArray(chat)) {
      for (let i = 0; i < chat.length; i++) {
        const m = chat[i];
        if (!m || m.is_user || typeof m.mes !== 'string') continue;
        if (!LEGACY_WE_OPEN_RE.test(m.mes)) continue;
        const cleaned = stripLegacyWorldEdit(m.mes);
        if (cleaned !== m.mes) {
          chat[i] = { ...m, mes: cleaned };
        }
      }
    }

    const prep = prepareGenerationContext(chat, type);
    if (prep.skip) return;

    const msgs = prep.effectiveMsgs;
    const state = prep.state;
    const cfg = loadSubApiConfig();
    let selectorResult = null;
    let selectorFallback = false;

    if (cfg.enablePreTurnSelector) {
      const c = host.getContext();
      const activeSpeakerNames = c ? [c.name1, c.name2].filter(Boolean) : [];
      const base = expandGraphScores(state, scoreEntities(state, msgs, { activeSpeakerNames }).scoresMap);
      const sel = await runPreTurnSelector({
        client,
        config: cfg,
        state,
        chatMessages: msgs,
        scoresMap: base.scoresMap,
      });
      selectorResult = sel.selectorResult;
      selectorFallback = sel.fallback;
    }

    reinjectCurrent({ chat: msgs, state, selectorResult, selectorFallback });
    if (prep.rolledBack) {
      refreshHud();
      if (shell.isOpen()) shell.rerender();
    }
  }

  function activate() {
    if (active) return;
    active = true;
    lifecycleCleanup = store.bindLifecycleFlush(W);
    unbindHostEvents();

    onHostEvent('GENERATION_AFTER_COMMANDS', (type, params, dryRun) => {
      if (dryRun === true) return;
      const prep = prepareGenerationContext(chatArray(), type);
      if (prep.skip) return;
      reinjectCurrent({ state: prep.state, chat: prep.effectiveMsgs });
      if (prep.rolledBack) {
        refreshHud();
        if (shell.isOpen()) shell.rerender();
      }
    });
    onHostEvent('MESSAGE_SENT', () => {
      const chat = chatArray();
      const s = pruneOneShotsAndSave(store.loadState(), chat);
      reinjectCurrent({ state: s, chat });
    });
    onHostEvent('MESSAGE_RECEIVED', async (mesId, eventType) => {
      const chat = chatArray();
      const idx = Number.isInteger(Number(mesId)) ? Number(mesId) : chat.length - 1;
      const survivingKeys = new Set(
        chat.filter((m) => m && !m.is_user).map((m) => floorKeyOf(m))
      );
      extractor.cancelStaleFloors(survivingKeys);
      syncRollbackIfStale(chat, { persist: true });
      const sNow = pruneOneShotsAndSave(store.loadState(), chat);
      reinjectCurrent({ state: sNow, chat });
      refreshHud();
      if (shell.isOpen()) shell.rerender();

      const cfg = loadSubApiConfig();
      if (extractor.shouldAutoExtractOnTurn(cfg, chat, { floorIndex: idx, eventType })) {
        await extractor.extractFloor({ config: cfg, chatMessages: chat, floorIndex: idx });
        reinjectCurrent();
        if (shouldAutoArchiveChronicle(store.loadState())) {
          await actions.archiveChronicleNow();
        }
        refreshHud();
        if (shell.isOpen()) shell.rerender();
      }
    });
    onHostEvent('MESSAGE_SWIPED', handleRollbackEvent);
    onHostEvent('MESSAGE_EDITED', handleRollbackEvent);
    onHostEvent('MESSAGE_DELETED', handleRollbackEvent);
    onHostEvent('CHAT_CHANGED', handleChatChanged);
    onHostEvent('CHAT_LOADED', handleChatChanged);
    onHostEvent('CHAT_CREATED', handleChatChanged);
    onHostEvent('PERSONA_CHANGED', handlePersonaChanged);
    onHostEvent('CHARACTER_MESSAGE_RENDERED', () => refreshHud());
    onHostEvent('GENERATION_ENDED', () => {
      const chat = chatArray();
      const survivingKeys = new Set(
        chat.filter((m) => m && !m.is_user).map((m) => floorKeyOf(m))
      );
      extractor.cancelStaleFloors(survivingKeys);
      const rb = syncRollbackIfStale(chat, { persist: true });
      const s = pruneOneShotsAndSave(rb.state, chat);
      reinjectCurrent({ state: s, chat });
      refreshHud();
      if (shell.isOpen()) shell.rerender();
    });

    mountWandMenu();
    mountSettingsDrawer();
    if (!maybeAutoMountTemplate()) reinjectCurrent();
    refreshHud();
  }

  function teardown() {
    if (!active) return;
    active = false;
    editingTemplateId = null;
    extractor.cancelAll();
    store.teardown();
    if (lifecycleCleanup) {
      lifecycleCleanup();
      lifecycleCleanup = null;
    }
    unbindHostEvents();
    if (wandCleanup) {
      wandCleanup();
      wandCleanup = null;
    }
    const wrap = D && D.getElementById && D.getElementById(DOM.MENU_WRAP_ID);
    if (wrap && wrap.parentNode) wrap.parentNode.removeChild(wrap);
    if (settingsDrawerEl && settingsDrawerEl.parentNode) {
      settingsDrawerEl.parentNode.removeChild(settingsDrawerEl);
      settingsDrawerEl = null;
    }
    hud.teardown();
    shell.teardown();
    clearAllInjectionSlots(host);
  }

  return {
    version: WB4_VERSION,
    activate,
    interceptor,
    openWorkbench: (tab = null) => shell.open(tab),
    closeWorkbench: () => shell.close(),
    getLatestSchedule: () => latestSchedule,
    getState: () => store.loadState(),
    getActiveState,
    getEditingTemplate,
    getTemplateLib: loadTemplateLib,
    getFloorStatuses: () => extractor.getAllStatuses(),
    actions,
    teardown,
  };
}
