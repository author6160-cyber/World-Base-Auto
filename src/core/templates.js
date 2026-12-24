/* ============================================================
 * 世界基底（自动）v4.2 · 全局模板库、条目片段与人物（Persona）挂载引擎
 * ------------------------------------------------------------
 * 纯函数核心模块（零 DOM 强依赖）：
 *   1. 基础世界模板库（wb4_templates）：整套世界状态 + 1对1人物挂载 + 全局默认模板；
 *   2. 条目片段模板库（wb4_itemtpls）：局部条目与两端关系，非破坏性合并（不覆盖）；
 *   3. ST「用户设定管理（Persona）」发现与匹配：名字为主、头像兜底；
 *   4. 模板编辑态状态清洗与整库备份导出/导入。
 * ============================================================ */
import { USER_TOKEN } from './constants.js';
import {
  createDefaultDirectorState,
  createEmptyState,
  createEntity,
  createRelation,
  deepClone,
  normalizeState,
  randomId,
} from './schema.js';

function nowIso() {
  try {
    return new Date().toISOString();
  } catch (e) {
    return '';
  }
}

export function hasWorldContent(state) {
  if (!state || typeof state !== 'object') return false;
  if (state.entities && Object.keys(state.entities).length > 0) return true;
  if (state.relations && Object.keys(state.relations).length > 0) return true;
  if (state.chronicle) {
    if (Array.isArray(state.chronicle.events) && state.chronicle.events.length > 0) return true;
    if (Array.isArray(state.chronicle.chapters) && state.chronicle.chapters.length > 0) return true;
  }
  if (state.threads && Object.keys(state.threads).length > 0) return true;
  if (state.goals && Object.keys(state.goals).length > 0) return true;
  const sc = state.scene || {};
  if (String(sc.inWorldTime || '').trim()) return true;
  if (String(sc.locationName || '').trim()) return true;
  if (String(sc.atmosphere || '').trim()) return true;
  return false;
}

export function sanitizeTemplateState(rawState) {
  const s = normalizeState(rawState || createEmptyState());
  s.pendingQueue = [];
  s.director = createDefaultDirectorState();
  for (const ent of Object.values(s.entities || {})) {
    if (!ent || typeof ent !== 'object') continue;
    ent.heat = { lastMentionFloor: -1, lastSceneFloor: -1 };
    if (ent.state && typeof ent.state === 'object') {
      ent.state.updatedAtFloor = -1;
    }
  }
  return s;
}

export function createEmptyTemplateLib() {
  return { v: 4, defaultId: '', list: [] };
}

export function normalizePersonaRef(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = String(raw.name == null ? '' : raw.name).trim().slice(0, 120);
  const avatar = String(raw.avatar == null ? '' : raw.avatar).trim().slice(0, 240);
  if (!name && !avatar) return null;
  return { name, avatar };
}

export function createTemplateEntry(input = {}) {
  const raw = input && typeof input === 'object' ? input : {};
  const name = String(raw.name == null ? '' : raw.name).trim().slice(0, 80);
  const id = String(raw.id || randomId('tpl')).trim();
  const description = String(raw.description == null ? '' : raw.description).trim().slice(0, 300);
  const state = sanitizeTemplateState(raw.state || createEmptyState());
  const persona = normalizePersonaRef(raw.persona);
  const updatedAt = String(raw.updatedAt || nowIso());
  return { id, name, description, state, persona, updatedAt };
}

export function normalizeTemplateLib(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rawList = Array.isArray(src.list) ? src.list : [];
  const seenIds = new Set();
  const seenNames = new Set();
  const boundNames = new Set();
  const boundAvatars = new Set();
  const list = [];

  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const name = String(item.name == null ? '' : item.name).trim().slice(0, 80);
    if (!name) continue;
    const nameKey = name.toLowerCase();
    if (seenNames.has(nameKey)) continue;
    let id = String(item.id || randomId('tpl')).trim();
    if (seenIds.has(id)) id = randomId('tpl');
    seenIds.add(id);
    seenNames.add(nameKey);

    let persona = normalizePersonaRef(item.persona);
    if (persona) {
      const nKey = persona.name ? persona.name.toLowerCase() : '';
      const aKey = persona.avatar ? persona.avatar.toLowerCase() : '';
      const conflict = (nKey && boundNames.has(nKey)) || (aKey && boundAvatars.has(aKey));
      if (conflict) {
        persona = null;
      } else {
        if (nKey) boundNames.add(nKey);
        if (aKey) boundAvatars.add(aKey);
      }
    }

    list.push({
      id,
      name,
      description: String(item.description == null ? '' : item.description).trim().slice(0, 300),
      state: sanitizeTemplateState(item.state || createEmptyState()),
      persona,
      updatedAt: String(item.updatedAt || nowIso()),
    });
  }

  const rawDefaultId = String(src.defaultId || '').trim();
  const defaultId = list.some((t) => t.id === rawDefaultId) ? rawDefaultId : '';
  return { v: 4, defaultId, list };
}

export function findTemplateById(lib, templateId) {
  const norm = normalizeTemplateLib(lib);
  return norm.list.find((t) => t.id === templateId) || null;
}

export function upsertTemplate(lib, entry) {
  const next = normalizeTemplateLib(lib);
  const item = createTemplateEntry(entry);
  if (!item.name) return { ok: false, error: '模板名称不能为空', lib: next, template: null };

  const idxById = next.list.findIndex((t) => t.id === item.id);
  const conflictName = next.list.find((t) => t.name.toLowerCase() === item.name.toLowerCase() && t.id !== item.id);
  if (conflictName) {
    return { ok: false, error: `已存在同名模板「${item.name}」`, lib: next, template: null };
  }

  if (idxById >= 0) {
    const prev = next.list[idxById];
    next.list[idxById] = {
      ...item,
      persona: entry && 'persona' in entry ? item.persona : prev.persona,
      description: entry && 'description' in entry ? item.description : prev.description,
      updatedAt: nowIso(),
    };
    return { ok: true, lib: normalizeTemplateLib(next), template: next.list[idxById] };
  }

  next.list.push(item);
  return { ok: true, lib: normalizeTemplateLib(next), template: item };
}

export function renameTemplate(lib, templateId, newName) {
  const next = normalizeTemplateLib(lib);
  const nm = String(newName == null ? '' : newName).trim().slice(0, 80);
  if (!nm) return { ok: false, error: '新名称不能为空', lib: next };
  const target = next.list.find((t) => t.id === templateId);
  if (!target) return { ok: false, error: '找不到该模板', lib: next };
  const dup = next.list.find((t) => t.id !== templateId && t.name.toLowerCase() === nm.toLowerCase());
  if (dup) return { ok: false, error: `已存在同名模板「${nm}」`, lib: next };
  target.name = nm;
  target.updatedAt = nowIso();
  return { ok: true, lib: next, template: target };
}

export function deleteTemplate(lib, templateId) {
  const next = normalizeTemplateLib(lib);
  const before = next.list.length;
  next.list = next.list.filter((t) => t.id !== templateId);
  if (next.defaultId === templateId) next.defaultId = '';
  return { ok: next.list.length < before, lib: next };
}

export function setDefaultTemplate(lib, templateId) {
  const next = normalizeTemplateLib(lib);
  if (!templateId) {
    next.defaultId = '';
    return { ok: true, lib: next, defaultId: '' };
  }
  const exists = next.list.some((t) => t.id === templateId);
  if (!exists) return { ok: false, error: '找不到该模板', lib: next, defaultId: next.defaultId };
  next.defaultId = next.defaultId === templateId ? '' : templateId;
  return { ok: true, lib: next, defaultId: next.defaultId };
}

/* ============================================================
 * SillyTavern「用户设定管理（Persona）」发现与匹配
 * ============================================================ */

export function getCurrentPersona(ctx, opts = {}) {
  const name = String(ctx && ctx.name1 != null ? ctx.name1 : '').trim();
  const personasMap = (ctx && ctx.powerUserSettings && ctx.powerUserSettings.personas && typeof ctx.powerUserSettings.personas === 'object')
    ? ctx.powerUserSettings.personas
    : null;
  const hasRegistry = !!(personasMap && Object.keys(personasMap).length > 0);
  let avatar = '';

  const matchesName = (key) => {
    if (!key || !personasMap || !(key in personasMap)) return false;
    return String(personasMap[key] == null ? '' : personasMap[key]).trim() === name;
  };

  if (opts && opts.lastAvatar && (!hasRegistry || matchesName(opts.lastAvatar))) {
    avatar = String(opts.lastAvatar).trim();
  } else if (ctx && ctx.user_avatar && matchesName(ctx.user_avatar)) {
    avatar = String(ctx.user_avatar).trim();
  } else if (opts && opts.doc && typeof opts.doc.querySelector === 'function') {
    try {
      const sel = opts.doc.querySelector('#user_avatar_block .avatar-container.selected[data-avatar-id]');
      const domAvatar = sel && typeof sel.getAttribute === 'function' ? String(sel.getAttribute('data-avatar-id') || '').trim() : '';
      if (domAvatar && matchesName(domAvatar)) avatar = domAvatar;
    } catch (e) {}
  }

  if (!avatar && hasRegistry && name) {
    for (const k of Object.keys(personasMap)) {
      if (String(personasMap[k] == null ? '' : personasMap[k]).trim() === name) {
        avatar = String(k).trim();
        break;
      }
    }
  }

  return { name, avatar, hasRegistry };
}

export function listStPersonas(ctx, opts = {}) {
  const cur = getCurrentPersona(ctx, opts);
  const personasMap = (ctx && ctx.powerUserSettings && ctx.powerUserSettings.personas && typeof ctx.powerUserSettings.personas === 'object')
    ? ctx.powerUserSettings.personas
    : {};
  const descMap = (ctx && ctx.powerUserSettings && ctx.powerUserSettings.persona_descriptions && typeof ctx.powerUserSettings.persona_descriptions === 'object')
    ? ctx.powerUserSettings.persona_descriptions
    : {};

  const out = [];
  let currentMatched = false;

  for (const avatar of Object.keys(personasMap)) {
    const name = String(personasMap[avatar] == null ? '' : personasMap[avatar]).trim();
    if (!name && !avatar) continue;
    const desc = descMap[avatar] && typeof descMap[avatar] === 'object' ? descMap[avatar] : {};
    const title = String(desc.title || '').trim();
    const isCurrent = (cur.avatar && avatar === cur.avatar) || (!cur.avatar && cur.name && name === cur.name);
    if (isCurrent) currentMatched = true;
    out.push({ avatar, name: name || avatar, title, isCurrent: !!isCurrent });
  }

  if (!currentMatched && cur.name) {
    out.push({ avatar: cur.avatar || '', name: cur.name, title: '', isCurrent: true });
  }

  out.sort((a, b) => {
    if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
    return a.name.localeCompare(b.name, 'zh-CN');
  });
  return out;
}

/**
 * 名字优先、头像兜底：
 *   - 名字与头像指向不同模板时必须听名字；
 *   - 改名导致名字失配时，可依靠头像文件标识兜底找回。
 */
export function findTemplateForPersona(lib, who) {
  const w = normalizePersonaRef(who);
  if (!w) return null;
  const list = (lib && Array.isArray(lib.list)) ? lib.list : [];
  if (w.name) {
    const byName = list.find((t) => t && t.persona && t.persona.name && t.persona.name === w.name);
    if (byName) return byName;
  }
  if (w.avatar) {
    const byAvatar = list.find((t) => t && t.persona && t.persona.avatar && t.persona.avatar === w.avatar);
    if (byAvatar) return byAvatar;
  }
  return null;
}

export function bindTemplateToPersona(lib, templateId, personaRef) {
  const next = normalizeTemplateLib(lib);
  const w = normalizePersonaRef(personaRef);
  if (!w) return { ok: false, error: '未选择有效的人物设定', lib: next, unboundName: '' };
  const target = next.list.find((t) => t.id === templateId);
  if (!target) return { ok: false, error: '找不到该模板', lib: next, unboundName: '' };

  let unboundName = '';
  for (const item of next.list) {
    if (item === target || !item.persona) continue;
    const same = (w.name && item.persona.name && item.persona.name === w.name)
      || (w.avatar && item.persona.avatar && item.persona.avatar === w.avatar);
    if (same) {
      unboundName = item.name;
      item.persona = null;
    }
  }
  target.persona = { name: w.name, avatar: w.avatar };
  target.updatedAt = nowIso();
  return { ok: true, lib: next, unboundName, template: target };
}

export function unbindTemplatePersona(lib, templateId) {
  const next = normalizeTemplateLib(lib);
  const target = next.list.find((t) => t.id === templateId);
  if (!target) return { ok: false, error: '找不到该模板', lib: next };
  target.persona = null;
  target.updatedAt = nowIso();
  return { ok: true, lib: next, template: target };
}

export function resolveAutoMountTemplate(lib, who) {
  const norm = normalizeTemplateLib(lib);
  const byPersona = findTemplateForPersona(norm, who);
  if (byPersona) return { template: byPersona, reason: 'persona' };
  if (norm.defaultId) {
    const def = norm.list.find((t) => t.id === norm.defaultId);
    if (def) return { template: def, reason: 'default' };
  }
  return null;
}

export function checkPersonaTemplateNotice({ state, lib, who, tplUsed, dismissedKey = '' } = {}) {
  if (!hasWorldContent(state)) return null;
  const w = normalizePersonaRef(who);
  if (!w) return null;
  const want = findTemplateForPersona(lib, w);
  if (!want) return null;
  if (tplUsed && ((tplUsed.id && tplUsed.id === want.id) || (tplUsed.name && tplUsed.name === want.name))) {
    return null;
  }
  const key = `${want.id}|${w.name}|${w.avatar}`;
  if (dismissedKey && dismissedKey === key) return null;
  return { template: want, who: w, used: tplUsed || null, key };
}

/* ============================================================
 * 条目片段库（wb4_itemtpls）与勾选子集提取
 * ============================================================ */

export function createEmptyItemSnippetLib() {
  return { v: 4, list: [] };
}

export function normalizeItemSnippetLib(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rawList = Array.isArray(src.list) ? src.list : [];
  const seenIds = new Set();
  const seenNames = new Set();
  const list = [];

  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const name = String(item.name == null ? '' : item.name).trim().slice(0, 80);
    if (!name) continue;
    const nameKey = name.toLowerCase();
    if (seenNames.has(nameKey)) continue;
    let id = String(item.id || randomId('snip')).trim();
    if (seenIds.has(id)) id = randomId('snip');
    const entities = Array.isArray(item.entities) ? item.entities.map((e) => deepClone(e)).filter((e) => e && e.name) : [];
    const relations = Array.isArray(item.relations) ? item.relations.map((r) => deepClone(r)).filter(Boolean) : [];
    const categories = Array.isArray(item.categories) ? item.categories.map((c) => deepClone(c)).filter((c) => c && c.name) : [];
    if (!entities.length) continue;
    seenIds.add(id);
    seenNames.add(nameKey);
    list.push({
      id,
      name,
      categories,
      entities,
      relations,
      updatedAt: String(item.updatedAt || nowIso()),
    });
  }

  return { v: 4, list };
}

export function extractSubsetForTemplate(state, selectedEntityIds = []) {
  const norm = sanitizeTemplateState(state || createEmptyState());
  const idSet = new Set((Array.isArray(selectedEntityIds) ? selectedEntityIds : []).map(String));
  const entities = Object.values(norm.entities || {}).filter((e) => idSet.has(e.id));
  const keptCatIds = new Set(entities.map((e) => e.catId));
  const categories = (norm.categories || []).filter((c) => keptCatIds.has(c.id) && !c.fixed);

  const isEndpointKept = (ep) => ep === USER_TOKEN || idSet.has(ep);
  const relations = Object.values(norm.relations || {}).filter(
    (r) => r && isEndpointKept(r.fromId) && isEndpointKept(r.toId),
  );

  const subsetState = createEmptyState({
    genrePreset: norm.genrePreset,
    stateFieldsSchema: norm.stateFieldsSchema,
  });
  for (const cat of categories) {
    if (!subsetState.categories.some((c) => c.id === cat.id || c.name === cat.name)) {
      subsetState.categories.push(deepClone(cat));
    }
  }
  for (const ent of entities) {
    subsetState.entities[ent.id] = deepClone(ent);
  }
  for (const rel of relations) {
    subsetState.relations[rel.id] = deepClone(rel);
  }

  return {
    state: sanitizeTemplateState(subsetState),
    categories: deepClone(categories),
    entities: deepClone(entities),
    relations: deepClone(relations),
  };
}

/**
 * 非破坏性合并条目片段到目标世界：
 *   - 缺失的自定义分类按名补回；
 *   - 同分类同名实体直接跳过，绝不覆盖已有内容；
 *   - 新实体生成新 ID，两端关系按 ID 映射表自动重连并去重。
 */
export function mergeItemSnippetIntoState(targetState, snippet) {
  const s = normalizeState(targetState || createEmptyState());
  const snip = snippet && typeof snippet === 'object' ? snippet : {};
  const srcCats = Array.isArray(snip.categories) ? snip.categories : [];
  const srcEntities = Array.isArray(snip.entities) ? snip.entities : [];
  const srcRelations = Array.isArray(snip.relations) ? snip.relations : [];

  const catIdMap = new Map();
  for (const c of srcCats) {
    if (!c || !c.name) continue;
    const exist = s.categories.find((x) => x.id === c.id || x.name.toLowerCase() === String(c.name).trim().toLowerCase());
    if (exist) {
      catIdMap.set(c.id, exist.id);
    } else {
      const newCat = {
        id: c.id && !s.categories.some((x) => x.id === c.id) ? c.id : randomId('cat'),
        name: String(c.name).trim().slice(0, 32),
        role: c.role || 'other',
        fixed: false,
        isRuleCategory: !!c.isRuleCategory,
        order: s.categories.length,
      };
      s.categories.push(newCat);
      catIdMap.set(c.id, newCat.id);
    }
  }

  const existingByCatAndName = new Map();
  for (const ent of Object.values(s.entities || {})) {
    existingByCatAndName.set(`${ent.catId}|${ent.name.trim().toLowerCase()}`, ent.id);
  }

  const idMap = new Map();
  let addedEntities = 0;
  let skippedCount = 0;

  for (const rawEnt of srcEntities) {
    if (!rawEnt || !rawEnt.name) continue;
    const mappedCatId = catIdMap.get(rawEnt.catId)
      || (s.categories.some((c) => c.id === rawEnt.catId) ? rawEnt.catId : 'cat_other');
    const key = `${mappedCatId}|${String(rawEnt.name).trim().toLowerCase()}`;
    if (existingByCatAndName.has(key)) {
      idMap.set(rawEnt.id, existingByCatAndName.get(key));
      skippedCount += 1;
      continue;
    }
    const newId = randomId('ent');
    const cat = s.categories.find((c) => c.id === mappedCatId);
    const ent = createEntity({
      ...deepClone(rawEnt),
      id: newId,
      catId: mappedCatId,
      catName: cat ? cat.name : '',
    });
    ent.heat = { lastMentionFloor: -1, lastSceneFloor: -1 };
    ent.state.updatedAtFloor = -1;
    s.entities[newId] = ent;
    existingByCatAndName.set(key, newId);
    idMap.set(rawEnt.id, newId);
    addedEntities += 1;
  }

  const existingRelKeys = new Set(
    Object.values(s.relations || {}).map((r) => `${r.fromId}|${r.toId}|${r.labelAB}|${r.labelBA}`),
  );
  let addedRelations = 0;
  for (const rawRel of srcRelations) {
    if (!rawRel) continue;
    const fromId = rawRel.fromId === USER_TOKEN ? USER_TOKEN : idMap.get(rawRel.fromId);
    const toId = rawRel.toId === USER_TOKEN ? USER_TOKEN : idMap.get(rawRel.toId);
    if (!fromId || !toId) continue;
    const relKey = `${fromId}|${toId}|${rawRel.labelAB || ''}|${rawRel.labelBA || ''}`;
    if (existingRelKeys.has(relKey)) continue;
    const newRel = createRelation({
      ...deepClone(rawRel),
      id: randomId('rel'),
      fromId,
      toId,
    });
    s.relations[newRel.id] = newRel;
    existingRelKeys.add(relKey);
    addedRelations += 1;
  }

  return { state: normalizeState(s), addedEntities, addedRelations, skippedCount };
}

/* ============================================================
 * 整库备份导出与导入
 * ============================================================ */

export function exportTemplatesBundle(tplLib, snippetLib) {
  return {
    wb4TemplatesBundle: true,
    v: 4,
    exportedAt: nowIso(),
    templates: normalizeTemplateLib(tplLib),
    snippets: normalizeItemSnippetLib(snippetLib),
  };
}

export function importTemplatesBundle(rawJson, currentTplLib, currentSnippetLib, opts = {}) {
  const tplNext = normalizeTemplateLib(currentTplLib);
  const snipNext = normalizeItemSnippetLib(currentSnippetLib);
  let parsed = rawJson;
  if (typeof rawJson === 'string') {
    try {
      parsed = JSON.parse(rawJson);
    } catch (e) {
      return { ok: false, error: `JSON 解析失败：${e.message}` };
    }
  }
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: '导入内容必须是有效的 JSON 对象' };
  }
  if (Array.isArray(parsed['分类'])) {
    return { ok: false, error: '已不再支持 4.0 之前的旧版格式导入，请使用新版备份 JSON' };
  }

  let addedTemplates = 0;
  let skippedTemplates = 0;
  let addedSnippets = 0;
  let skippedSnippets = 0;

  if (parsed.wb4TemplatesBundle === true || (parsed.templates && Array.isArray(parsed.templates.list))) {
    const incomingTpls = normalizeTemplateLib(parsed.templates).list;
    for (const t of incomingTpls) {
      if (tplNext.list.some((x) => x.name.toLowerCase() === t.name.toLowerCase())) {
        skippedTemplates += 1;
        continue;
      }
      const id = tplNext.list.some((x) => x.id === t.id) ? randomId('tpl') : t.id;
      tplNext.list.push({ ...t, id });
      addedTemplates += 1;
    }
    const incomingSnips = normalizeItemSnippetLib(parsed.snippets).list;
    for (const sn of incomingSnips) {
      if (snipNext.list.some((x) => x.name.toLowerCase() === sn.name.toLowerCase())) {
        skippedSnippets += 1;
        continue;
      }
      const id = snipNext.list.some((x) => x.id === sn.id) ? randomId('snip') : sn.id;
      snipNext.list.push({ ...sn, id });
      addedSnippets += 1;
    }
    return {
      ok: true,
      templates: normalizeTemplateLib(tplNext),
      snippets: normalizeItemSnippetLib(snipNext),
      addedTemplates,
      skippedTemplates,
      addedSnippets,
      skippedSnippets,
    };
  }

  // 单个 v4 世界状态 JSON 也可直接作为新模板导入
  if (parsed.entities && typeof parsed.entities === 'object') {
    const baseName = String(opts.fallbackName || (parsed.scene && parsed.scene.locationName) || '导入模板').trim().slice(0, 60);
    let candidate = baseName;
    let seq = 2;
    while (tplNext.list.some((x) => x.name.toLowerCase() === candidate.toLowerCase())) {
      candidate = `${baseName} (${seq})`;
      seq += 1;
    }
    tplNext.list.push(createTemplateEntry({ name: candidate, state: parsed }));
    addedTemplates = 1;
    return {
      ok: true,
      templates: normalizeTemplateLib(tplNext),
      snippets: snipNext,
      addedTemplates,
      skippedTemplates,
      addedSnippets,
      skippedSnippets,
    };
  }

  return { ok: false, error: '无法识别的模板备份格式，请确认导自 v4 版本' };
}
