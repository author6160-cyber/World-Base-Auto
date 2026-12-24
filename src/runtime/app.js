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
import { DOM, KEYS, WB4_VERSION, getGenrePreset } from '../core/constants.js';
import {
  markManualBasis,
  rebuildFromChat,
  resolvePendingItem,
  rollbackToFloor,
  undoSingleOp,
} from '../core/event-sourcing.js';
import { detectLegacyV3, migrateV3ChatMetadata, migrateV3PortableJson } from '../core/migrate-v3.js';
import {
  createChronicleEvent,
  createEntity,
  createRelation,
  createSettingGoal,
  createThread,
  deepClone,
  floorKeyOf,
  getEntityRole,
  inferCategoryRole,
  resolveCategoryByIdOrName,
} from '../core/schema.js';
import { createHostAdapter, createStore } from '../core/store.js';
import {
  clearDirectorNote,
  pruneExpiredOneShots,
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
import { scoreEntities } from '../scheduler/scorer.js';
import {
  createDefaultSubApiConfig,
  createSubApiClient,
  listStConnectionProfiles,
  normalizeSubApiConfig,
} from '../subapi/client.js';
import { createExtractionManager } from '../subapi/extractor.js';
import { runPreTurnSelector } from '../subapi/selector.js';
import {
  archiveChronicleEvents,
  commitWorkshopPreview,
  runOnboardingDecompose,
  runWorkshopInstruction,
  shouldAutoArchiveChronicle,
} from '../subapi/workshop.js';
import { extractJailbreakFromStPreset } from '../subapi/wrapper-preset.js';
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

  function getLegacyInfo() {
    const c = host.getContext() || {};
    const gs = {
      sjda_templates: host.readGlobalKey('sjda_templates'),
      sjda_itemtpls: host.readGlobalKey('sjda_itemtpls'),
      sjda_reltypes: host.readGlobalKey('sjda_reltypes'),
    };
    return detectLegacyV3(c.chatMetadata || {}, gs);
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
    const ops = store.loadOps();
    const marked = markManualBasis(nextState, ops, reason);
    store.saveState(marked.state, { immediate: true });
    store.saveOps(marked.opsLog, { immediate: true });
    reinjectCurrent({ state: marked.state });
    refreshHud();
    if (shell.isOpen()) shell.rerender();
    return marked.state;
  }

  function toast(msg, kind = 'info') {
    const m = shell.getModal();
    if (m) m.toast(msg, kind);
  }

  const actions = {
    updateScene(patch) {
      const s = store.loadState();
      if (patch.locationName !== undefined) s.scene.locationName = String(patch.locationName).trim();
      if (patch.atmosphere !== undefined) s.scene.atmosphere = String(patch.atmosphere).trim();
      if (patch.inWorldTime !== undefined) s.scene.inWorldTime = String(patch.inWorldTime).trim();
      commitManualState(s, '手动编辑场景');
    },
    updateEntityStatus(id, statusText) {
      const s = store.loadState();
      if (!s.entities[id]) return;
      s.entities[id].state.statusText = String(statusText || '').trim();
      commitManualState(s, '手动更新实体状态');
    },
    addCategory(name) {
      const s = store.loadState();
      const clean = String(name || '').trim();
      if (!clean) return;
      const existing = resolveCategoryByIdOrName(s, clean);
      if (existing) {
        toast(`分类「${existing.name}」已覆盖「${clean}」，无需重复创建`, 'warn');
        return;
      }
      const id = `cat_${Date.now().toString(36)}`;
      s.categories.push({ id, name: clean, role: inferCategoryRole({ name: clean }), fixed: false, isRuleCategory: false, order: s.categories.length });
      commitManualState(s, `新建分类「${clean}」`);
    },
    deleteCategoryManual(catId) {
      const s = store.loadState();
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
      commitManualState(s, `删除分类「${cat.name}」`);
    },
    createEntityManual({ name, catId }) {
      const s = store.loadState();
      const ent = createEntity({ name, catId: catId || 'cat_other' });
      s.entities[ent.id] = ent;
      commitManualState(s, `新建条目「${ent.name}」`);
      return ent;
    },
    saveEntityManual(id, patch) {
      const s = store.loadState();
      const ent = s.entities[id];
      if (!ent) return;
      ent.name = String(patch.name || ent.name).trim() || ent.name;
      ent.catId = patch.catId || ent.catId;
      ent.canon.summary = patch.summary != null ? String(patch.summary) : ent.canon.summary;
      if (patch.aliases) ent.aliases = patch.aliases;
      if (patch.tags) ent.tags = patch.tags;
      if (patch.visibility) ent.visibility = patch.visibility;
      if (patch.knownBy) ent.knownBy = ent.visibility === 'secret' ? patch.knownBy : [];
      if (patch.lod) ent.lod = { ...ent.lod, ...patch.lod };
      if (patch.state) ent.state = { ...ent.state, ...patch.state };
      if (patch.flags) ent.flags = { ...ent.flags, ...patch.flags };
      commitManualState(s, `编辑条目「${ent.name}」`);
    },
    deleteEntityManual(id) {
      const s = store.loadState();
      const ent = s.entities[id];
      if (!ent) return;
      store.pushTrashItem('entity', ent, { immediate: true });
      for (const [rid, rel] of Object.entries(s.relations)) {
        if (rel.fromId === id || rel.toId === id) delete s.relations[rid];
      }
      delete s.entities[id];
      s.scene.presentEntityIds = s.scene.presentEntityIds.filter((x) => x !== id);
      commitManualState(s, `删除条目「${ent.name}」`);
    },
    addEntitySecret(id, text, knownBy) {
      const s = store.loadState();
      const ent = s.entities[id];
      if (!ent) return;
      ent.canon.secrets.push({ id: `sec_${Date.now().toString(36)}`, text, knownBy });
      commitManualState(s, `添加秘密「${ent.name}」`);
    },
    deleteEntitySecret(id, idx) {
      const s = store.loadState();
      const ent = s.entities[id];
      if (!ent) return;
      ent.canon.secrets.splice(idx, 1);
      commitManualState(s, `删除秘密「${ent.name}」`);
    },
    addRelationManual(input) {
      const s = store.loadState();
      const rel = createRelation(input);
      s.relations[rel.id] = rel;
      commitManualState(s, '手动添加关系');
    },
    clearItemOwner(itemId) {
      const s = store.loadState();
      let removed = 0;
      for (const [rid, rel] of Object.entries(s.relations)) {
        if (!rel) continue;
        const otherId = rel.fromId === itemId ? rel.toId : (rel.toId === itemId ? rel.fromId : null);
        if (!otherId) continue;
        const otherEnt = s.entities[otherId];
        const role = otherEnt ? getEntityRole(s, otherEnt) : '';
        if (role === 'character' || role === 'faction') {
          delete s.relations[rid];
          removed += 1;
        }
      }
      if (removed > 0) commitManualState(s, '清除器物归属');
    },
    deleteRelationManual(relId) {
      const s = store.loadState();
      if (!s.relations[relId]) return;
      delete s.relations[relId];
      commitManualState(s, '手动删除关系');
    },
    addChronicleEventManual({ title, detail }) {
      const s = store.loadState();
      const ev = createChronicleEvent({
        floorIndex: chatArray().length - 1,
        inWorldTime: s.scene.inWorldTime,
        locationId: s.scene.locationId,
        title,
        detail,
      });
      s.chronicle.events.push(ev);
      commitManualState(s, `手动记事「${title}」`);
    },
    addThreadManual({ kind, title, detail }) {
      const s = store.loadState();
      const th = createThread({ kind, title, detail });
      s.threads[th.id] = th;
      commitManualState(s, `手动新建线索「${title}」`);
    },
    setThreadStatus(id, status) {
      const s = store.loadState();
      if (!s.threads[id]) return;
      s.threads[id].status = status;
      commitManualState(s, '更新线索状态');
    },
    async archiveChronicleNow() {
      const res = await archiveChronicleEvents({
        client,
        config: loadSubApiConfig(),
        state: store.loadState(),
        keepRecent: 5,
      });
      if (!res.ok) {
        toast(res.error || '归档失败', 'warn');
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
        toast(res.error || (res.refusal && res.refusal.reason) || '同步失败', 'warn');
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
      toast(`补扫完成（处理 ${res.results.length} 层）`, 'info');
    },
    createSnapshot(reason) {
      store.pushSnapshot(reason, store.loadState(), { immediate: true });
      toast('安全快照已保存', 'info');
      if (shell.isOpen()) shell.rerender();
    },
    restoreSnapshot(snapId) {
      const res = store.restoreSnapshot(snapId, store.loadState());
      if (!res.ok) return;
      commitManualState(res.state, '还原安全快照');
      toast('快照已还原（原状态已自动备份）', 'info');
    },
    async runSandbox(simulatedUserInput, useSelector) {
      const state = store.loadState();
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
      return runSchedulePipeline(state, chat, {
        simulatedUserInput,
        budget: budgetOptsFromPrefs(),
        selectorResult,
        selectorFallback,
      });
    },
    toggleEntityPin(id) {
      const s = store.loadState();
      const ent = s.entities[id];
      if (!ent) return;
      ent.flags.pinMode = ent.flags.pinMode === 'none' ? 'always' : 'none';
      if (ent.flags.pinMode !== 'none') ent.flags.muteMode = 'none';
      commitManualState(s, '切换实体钉选');
    },
    toggleEntityMute(id) {
      const s = store.loadState();
      const ent = s.entities[id];
      if (!ent) return;
      ent.flags.muteMode = ent.flags.muteMode === 'none' ? 'always' : 'none';
      if (ent.flags.muteMode !== 'none') ent.flags.pinMode = 'none';
      commitManualState(s, '切换实体屏蔽');
    },
    async runWorkshop(instruction) {
      const res = await runWorkshopInstruction({
        client,
        config: loadSubApiConfig(),
        state: store.loadState(),
        instruction,
      });
      if (!res.ok) toast(res.error || '工坊生成失败', 'warn');
      return res;
    },
    commitWorkshop(approvedOps) {
      const res = commitWorkshopPreview(store.loadState(), store.loadOps(), approvedOps);
      store.saveState(res.state, { immediate: true });
      store.saveOps(res.opsLog, { immediate: true });
      reinjectCurrent({ state: res.state });
      toast(`已采纳 ${approvedOps.length} 项提案`, 'info');
      refreshHud();
    },
    addGoal({ kind, text }) {
      const s = store.loadState();
      const g = createSettingGoal({ kind, text });
      s.goals[g.id] = g;
      commitManualState(s, '新增设定方向');
    },
    toggleGoal(id) {
      const s = store.loadState();
      if (!s.goals[id]) return;
      s.goals[id].on = !s.goals[id].on;
      commitManualState(s, '切换设定方向');
    },
    toggleGoalDone(id) {
      const s = store.loadState();
      if (!s.goals[id]) return;
      s.goals[id].done = !s.goals[id].done;
      commitManualState(s, '切换方向完成态');
    },
    deleteGoal(id) {
      const s = store.loadState();
      delete s.goals[id];
      commitManualState(s, '删除设定方向');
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
      if (!res.ok) toast(res.error || '拆解失败', 'warn');
      return res;
    },
    commitOnboarding(preview) {
      const cur = store.loadState();
      store.pushSnapshot('开局 AI 建库前备份', cur, { immediate: true });
      const res = commitWorkshopPreview(cur, store.loadOps(), preview.ops || [], '开局 AI 建库');
      if (preview.scene) {
        res.state.scene = { ...res.state.scene, ...preview.scene };
      }
      commitManualState(res.state, '开局 AI 建库完成');
      toast('初始世界已建库', 'info');
    },
    toggleDirectorEnabled() {
      const s = store.loadState();
      s.director.enabled = !s.director.enabled;
      commitManualState(s, '切换导演子模块开关');
    },
    setDirectorNote(text) {
      const s = store.loadState();
      s.director = setDirectorNote(s.director, text, chatArray());
      commitManualState(s, '设定导演指令');
      toast('导演指令已就绪（下一轮生效）', 'info');
    },
    clearDirectorNote() {
      const s = store.loadState();
      s.director = clearDirectorNote(s.director);
      commitManualState(s, '取消导演指令');
    },
    toggleGodMode() {
      const s = store.loadState();
      s.director = setGodMode(s.director, !(s.director.godMode && s.director.godMode.on), chatArray());
      commitManualState(s, '切换上帝模式');
    },
    toggleSceneOverride(kind, entityId) {
      const s = store.loadState();
      const cur = Array.isArray(s.director.sceneOverrides && s.director.sceneOverrides[kind])
        ? [...s.director.sceneOverrides[kind]]
        : [];
      const next = cur.includes(entityId) ? cur.filter((x) => x !== entityId) : [...cur, entityId];
      s.director = setSceneOverride(s.director, { [kind]: next }, chatArray());
      commitManualState(s, '调整本轮出场微调');
    },
    clearSceneOverrides() {
      const s = store.loadState();
      s.director = clearSceneOverrides(s.director);
      commitManualState(s, '复位本轮出场微调');
    },
    saveSettings(nextSubApi, nextUiPrefs) {
      saveSubApiConfig(nextSubApi);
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
      const s = store.loadState();
      const p = getGenrePreset(presetId);
      s.genrePreset = p.id;
      s.stateFieldsSchema = deepClone(p.stateFields);
      commitManualState(s, `切换题材预设「${p.name}」`);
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
    async runLegacyMigration() {
      const c = host.getContext() || {};
      const cur = store.loadState();
      store.pushSnapshot('迁移旧版数据前备份', cur, { immediate: true });
      const { state, report } = migrateV3ChatMetadata(c.chatMetadata || {});
      commitManualState(state, '从旧版无损迁移');
      toast(`已迁移 ${report.entities} 条目 / ${report.relations} 关系 / ${report.goals} 方向（旧数据保留）`, 'info');
    },
    exportWorldJson() {
      const text = JSON.stringify(store.loadState(), null, 2);
      try {
        if (W && W.navigator && W.navigator.clipboard && typeof W.navigator.clipboard.writeText === 'function') {
          W.navigator.clipboard.writeText(text);
        }
      } catch (e) {}
      toast('已将当前世界备份 JSON 复制到剪贴板', 'info');
      return text;
    },
    importWorldJson(raw) {
      try {
        const parsed = JSON.parse(raw);
        const cur = store.loadState();
        store.pushSnapshot('导入 JSON 前备份', cur, { immediate: true });
        const nextState = parsed && Array.isArray(parsed.分类)
          ? migrateV3PortableJson(parsed).state
          : parsed;
        commitManualState(nextState, '导入 JSON');
        toast('世界数据导入成功', 'info');
      } catch (e) {
        toast(`导入失败：${e.message}`, 'error');
      }
    },
  };

  const shell = createWorkbenchShell({
    doc: D,
    win: W,
    getContextData: () => {
      const state = store.loadState();
      return {
        state,
        opsLog: store.loadOps(),
        trash: store.loadTrash(),
        subApiConfig: loadSubApiConfig(),
        uiPrefs: loadUiPrefs(),
        stProfiles: listStConnectionProfiles(host.getContext()),
        legacyInfo: getLegacyInfo(),
        chatMessages: chatArray(),
        scheduleResult: latestSchedule,
        directorActive: !!(state.director && state.director.enabled && ((state.director.note && state.director.note.text) || (state.director.godMode && state.director.godMode.on))),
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

  function mountSettingsDrawer() {
    if (!D || !D.getElementById) return;
    const hostEl = D.getElementById('extensions_settings2') || D.getElementById('extensions_settings');
    if (!hostEl || D.getElementById(DOM.SETTINGS_ID)) return;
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

  function handleRollbackEvent() {
    extractor.cancelAll();
    const chat = chatArray();
    const res = rebuildFromChat(store.loadOps(), chat, store.loadState());
    res.state.director = pruneExpiredOneShots(res.state.director, chat);
    store.saveState(res.state, { immediate: true });
    store.saveOps(res.opsLog, { immediate: true });
    reinjectCurrent({ chat, state: res.state });
    refreshHud();
    if (shell.isOpen()) shell.rerender();
  }

  function handleChatChanged() {
    extractor.cancelAll();
    store.flushPersist();
    reinjectCurrent();
    refreshHud();
    if (shell.isOpen()) shell.rerender();
  }

  async function interceptor(chat) {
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

    const state = store.loadState();
    const msgs = Array.isArray(chat) ? chat : chatArray();
    const cfg = loadSubApiConfig();
    let selectorResult = null;
    let selectorFallback = false;

    if (cfg.enablePreTurnSelector) {
      const base = expandGraphScores(state, scoreEntities(state, msgs).scoresMap);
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
  }

  function activate() {
    if (active) return;
    active = true;
    lifecycleCleanup = store.bindLifecycleFlush(W);
    unbindHostEvents();

    onHostEvent('MESSAGE_SENT', () => {
      const s = store.loadState();
      s.director = pruneExpiredOneShots(s.director, chatArray());
      store.saveState(s);
      reinjectCurrent({ state: s });
    });
    onHostEvent('MESSAGE_RECEIVED', async (mesId) => {
      const chat = chatArray();
      const idx = Number.isInteger(Number(mesId)) ? Number(mesId) : chat.length - 1;
      const cfg = loadSubApiConfig();
      if (extractor.shouldAutoExtractOnTurn(cfg, chat)) {
        await extractor.extractFloor({ config: cfg, chatMessages: chat, floorIndex: idx });
        reinjectCurrent();
        if (shouldAutoArchiveChronicle(store.loadState())) {
          await actions.archiveChronicleNow();
        }
      }
      refreshHud();
      if (shell.isOpen()) shell.rerender();
    });
    onHostEvent('MESSAGE_SWIPED', handleRollbackEvent);
    onHostEvent('MESSAGE_EDITED', handleRollbackEvent);
    onHostEvent('MESSAGE_DELETED', handleRollbackEvent);
    onHostEvent('CHAT_CHANGED', handleChatChanged);
    onHostEvent('CHAT_LOADED', handleChatChanged);
    onHostEvent('CHARACTER_MESSAGE_RENDERED', () => refreshHud());
    onHostEvent('GENERATION_ENDED', () => refreshHud());

    mountWandMenu();
    mountSettingsDrawer();
    reinjectCurrent();
    refreshHud();
  }

  function teardown() {
    if (!active) return;
    active = false;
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
    getFloorStatuses: () => extractor.getAllStatuses(),
    teardown,
  };
}
