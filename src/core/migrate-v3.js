/* ============================================================
 * 世界基底（自动）v4.0 · v3.2.0 无损迁移器
 * ------------------------------------------------------------
 * 绝不修改或删除任何旧版 sjda_* / tsxt_* 键：
 *   1. detectLegacyV3() 检测当前聊天与全局存储中的旧版数据；
 *   2. migrateV3PortableJson() 转换 v3 便携中文 JSON（如 东北纺织厂1998）；
 *   3. migrateV3ChatMetadata() 转换聊天内 sjda_base / sjda_setgoals /
 *      tsxt_director / tsxt_god；
 *   4. migrateV3TemplateBackup() 转换 v3 模板库备份 JSON。
 * ============================================================ */
import { LEGACY_KEYS, REL_CAT_NAME } from './constants.js';
import {
  autoMakeL0,
  autoMakeL1,
  createEmptyState,
  createEntity,
  createRelation,
  createSettingGoal,
  deterministicId,
  inferCategoryRole,
  resolveCategoryByIdOrName,
  resolveEntityRef,
} from './schema.js';

function safeParse(raw) {
  if (raw == null) return null;
  if (typeof raw === 'object') return raw;
  if (typeof raw !== 'string') return null;
  try {
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

export function detectLegacyV3(chatMetadata, globalStorage) {
  const cm = chatMetadata && typeof chatMetadata === 'object' ? chatMetadata : {};
  const gs = globalStorage && typeof globalStorage === 'object' ? globalStorage : {};
  const chatKeys = [];
  for (const key of [LEGACY_KEYS.BASE, LEGACY_KEYS.GOALS, LEGACY_KEYS.DIRECTOR, LEGACY_KEYS.GOD]) {
    if (cm[key] != null && cm[key] !== '') chatKeys.push(key);
  }
  const globalKeys = [];
  for (const key of [LEGACY_KEYS.TEMPLATES, LEGACY_KEYS.ITEM_TPLS, LEGACY_KEYS.REL_TYPES]) {
    if (gs[key] != null && gs[key] !== '') globalKeys.push(key);
  }
  return {
    found: chatKeys.length > 0 || globalKeys.length > 0,
    chatKeys,
    globalKeys,
  };
}

function ensureCat(state, name) {
  const cleanName = String(name || '其他').trim() || '其他';
  const found = resolveCategoryByIdOrName(state, cleanName);
  if (found) return found;
  const role = inferCategoryRole({ name: cleanName });
  const cat = {
    id: deterministicId('cat', cleanName),
    name: cleanName,
    role,
    fixed: false,
    isRuleCategory: role === 'rule' || cleanName === '世界规则',
    order: state.categories.length,
  };
  state.categories.push(cat);
  return cat;
}

function addMigratedItem(state, cat, item, opts, report) {
  const title = String(item && (item.标题 != null ? item.标题 : item.title) || '').trim();
  const body = String(item && (item.内容 != null ? item.内容 : item.body) || '').trim();
  if (!title && !body) {
    report.skippedItems += 1;
    return null;
  }
  const name = title || body.slice(0, 24);
  const rawTriggers = item.触发词 || item.trigger || [];
  const aliases = Array.isArray(rawTriggers)
    ? rawTriggers.map((t) => String(t || '').trim()).filter(Boolean)
    : [];
  const isRule = cat.isRuleCategory === true;
  const noTriggers = aliases.length === 0;
  const alwaysOn = isRule ? noTriggers : !!(opts.preserveNonRuleAlwaysOn && noTriggers);
  const disabled = item.停用 === true || item.on === false;
  const locked = item.锁定 === true || item.lock === true;
  const sticky = Number.isFinite(Number(item.粘性 != null ? item.粘性 : item.sticky))
    ? Number(item.粘性 != null ? item.粘性 : item.sticky)
    : 0;
  const follow = item.跟随 === true || item.follow === true;
  const id = item.id ? String(item.id) : deterministicId('ent', `${cat.id}|${name}`);

  const ent = createEntity({
    id,
    catId: cat.id,
    catName: cat.name,
    name,
    summary: body,
    aliases,
    lod: {
      l0: autoMakeL0(name, cat.name, body),
      l1: autoMakeL1(body),
    },
    flags: {
      enabled: !disabled,
      locked,
      alwaysOn,
      pinMode: 'none',
      muteMode: 'none',
    },
    meta: {
      aiCreated: false,
      stickyHint: sticky,
      followHint: follow,
    },
  });
  state.entities[ent.id] = ent;
  report.entities += 1;
  return ent;
}

/**
 * 迁移 v3 便携中文 JSON（{ 版本: 1, 分类: [{ 名称, 条目 }] }）。
 * 忽略已废弃的顶层「心气」及条目内草稿字段「来源」。
 */
export function migrateV3PortableJson(portableJson, opts = {}) {
  const data = safeParse(portableJson);
  const state = createEmptyState({ genrePreset: opts.genrePreset || 'general' });
  const report = {
    entities: 0,
    relations: 0,
    goals: 0,
    skippedRelations: 0,
    skippedItems: 0,
    ignoredLegacyFields: [],
  };
  if (!data || typeof data !== 'object') return { state, report };

  if (Array.isArray(data.心气) && data.心气.length) {
    report.ignoredLegacyFields.push('心气');
  }

  const pendingRels = [];
  const cats = Array.isArray(data.分类) ? data.分类 : [];
  for (const catRaw of cats) {
    if (!catRaw || typeof catRaw !== 'object') continue;
    const catName = String(catRaw.名称 || '').trim();
    const items = Array.isArray(catRaw.条目) ? catRaw.条目 : [];
    if (catName === REL_CAT_NAME) {
      for (const it of items) pendingRels.push(it);
      continue;
    }
    const cat = ensureCat(state, catName || '其他');
    for (const it of items) {
      if (it && it.关系 && typeof it.关系 === 'object') {
        pendingRels.push(it);
        continue;
      }
      addMigratedItem(state, cat, it, opts, report);
    }
  }

  for (const rawRelItem of pendingRels) {
    const r = rawRelItem && rawRelItem.关系;
    if (!r || typeof r !== 'object') {
      report.skippedRelations += 1;
      continue;
    }
    const fromCat = r.甲分类 ? resolveCategoryByIdOrName(state, r.甲分类) : null;
    const toCat = r.乙分类 ? resolveCategoryByIdOrName(state, r.乙分类) : null;
    const fromRef = resolveEntityRef(state, r.甲, fromCat ? fromCat.id : null);
    const toRef = resolveEntityRef(state, r.乙, toCat ? toCat.id : null);
    if (!fromRef.entity || !toRef.entity || fromRef.entity.id === toRef.entity.id) {
      report.skippedRelations += 1;
      continue;
    }
    const labelAB = String(r.甲称 || '').trim();
    const labelBA = String(r.乙称 || '').trim();
    if (!labelAB && !labelBA) {
      report.skippedRelations += 1;
      continue;
    }
    const rel = createRelation({
      fromId: fromRef.entity.id,
      toId: toRef.entity.id,
      labelAB,
      labelBA,
      group: String(r.分组 || '社会').trim() || '社会',
    });
    state.relations[rel.id] = rel;
    report.relations += 1;
  }

  return { state, report };
}

function migrateV3InternalBase(rawBase, opts, report) {
  const state = createEmptyState({ genrePreset: opts.genrePreset || 'general' });
  const pendingRels = [];
  const oldIdToNewId = {};

  for (const catRaw of Array.isArray(rawBase.cats) ? rawBase.cats : []) {
    if (!catRaw || typeof catRaw !== 'object') continue;
    const catName = String(catRaw.name || '').trim();
    const items = Array.isArray(catRaw.items) ? catRaw.items : [];
    if (catName === REL_CAT_NAME) {
      for (const it of items) pendingRels.push(it);
      continue;
    }
    const cat = ensureCat(state, catName || '其他');
    for (const it of items) {
      if (it && it.rel && typeof it.rel === 'object') {
        pendingRels.push(it);
        continue;
      }
      const ent = addMigratedItem(state, cat, it, opts, report);
      if (ent && it && it.id) {
        oldIdToNewId[String(it.id)] = ent.id;
      }
    }
  }

  for (const rawItem of pendingRels) {
    const r = rawItem && rawItem.rel;
    if (!r || typeof r !== 'object') {
      report.skippedRelations += 1;
      continue;
    }
    const fromId = oldIdToNewId[String(r.a)] || (state.entities[String(r.a)] ? String(r.a) : null);
    const toId = oldIdToNewId[String(r.b)] || (state.entities[String(r.b)] ? String(r.b) : null);
    if (!fromId || !toId || fromId === toId) {
      report.skippedRelations += 1;
      continue;
    }
    const labelAB = String(r.ab || '').trim();
    const labelBA = String(r.ba || '').trim();
    if (!labelAB && !labelBA) {
      report.skippedRelations += 1;
      continue;
    }
    const rel = createRelation({
      fromId,
      toId,
      labelAB,
      labelBA,
      group: '社会',
      locked: rawItem.lock === true,
    });
    state.relations[rel.id] = rel;
    report.relations += 1;
  }

  return state;
}

/**
 * 无损迁移聊天 metadata 中的旧版 sjda_* / tsxt_* 键，绝不修改传入对象。
 */
export function migrateV3ChatMetadata(legacyMeta, opts = {}) {
  const lm = legacyMeta && typeof legacyMeta === 'object' ? legacyMeta : {};
  const baseRaw = safeParse(lm[LEGACY_KEYS.BASE]);
  let result;
  if (baseRaw && Array.isArray(baseRaw.分类)) {
    result = migrateV3PortableJson(baseRaw, opts);
  } else {
    const report = {
      entities: 0,
      relations: 0,
      goals: 0,
      skippedRelations: 0,
      skippedItems: 0,
      ignoredLegacyFields: [],
      directorMigrated: false,
      godMigrated: false,
    };
    const state = baseRaw && Array.isArray(baseRaw.cats)
      ? migrateV3InternalBase(baseRaw, opts, report)
      : createEmptyState({ genrePreset: opts.genrePreset || 'general' });
    result = { state, report };
  }

  const { state, report } = result;
  if (report.directorMigrated === undefined) report.directorMigrated = false;
  if (report.godMigrated === undefined) report.godMigrated = false;

  const goalsRaw = safeParse(lm[LEGACY_KEYS.GOALS]);
  if (goalsRaw && Array.isArray(goalsRaw.list)) {
    for (const gRaw of goalsRaw.list) {
      if (!gRaw || !String(gRaw.text || '').trim()) continue;
      const g = createSettingGoal({
        id: gRaw.id ? String(gRaw.id) : undefined,
        kind: gRaw.kind || 'build',
        text: gRaw.text,
        cat: gRaw.cat || '',
        need: gRaw.need || 0,
        target: gRaw.target || '',
        on: gRaw.on !== false,
        done: gRaw.done === true,
        from: Number(gRaw.from) || 0,
        base: Number.isFinite(Number(gRaw.base)) && Number(gRaw.base) >= 0 ? Number(gRaw.base) : 0,
      });
      state.goals[g.id] = g;
      report.goals += 1;
    }
  }

  const dirRaw = safeParse(lm[LEGACY_KEYS.DIRECTOR]);
  if (dirRaw && typeof dirRaw === 'object' && String(dirRaw.text || '').trim()) {
    state.director.note = {
      at: Number.isFinite(Number(dirRaw.at)) ? Number(dirRaw.at) : -1,
      text: String(dirRaw.text).trim(),
    };
    report.directorMigrated = true;
  }

  const godRaw = safeParse(lm[LEGACY_KEYS.GOD]);
  if (godRaw && typeof godRaw === 'object') {
    state.director.godMode = {
      on: godRaw.on === true,
      offFrom: Number.isFinite(Number(godRaw.offFrom)) ? Number(godRaw.offFrom) : -1,
    };
    report.godMigrated = true;
  }

  return { state, report };
}

/**
 * 迁移 v3 模板库备份 JSON（格式：'世界基底-自动-模板备份'）。
 */
export function migrateV3TemplateBackup(backupJson, opts = {}) {
  const data = safeParse(backupJson);
  if (!data || typeof data !== 'object') {
    return {
      defaultTemplateName: '',
      baseTemplates: [],
      itemTemplates: [],
      reports: [],
    };
  }
  const baseTemplates = [];
  const itemTemplates = [];
  const reports = [];

  for (const tRaw of Array.isArray(data.基础模板) ? data.基础模板 : []) {
    if (!tRaw || typeof tRaw !== 'object') continue;
    const name = String(tRaw.名称 || '').trim();
    if (!name) continue;
    const { state, report } = migrateV3PortableJson(tRaw.设定, opts);
    baseTemplates.push({
      name,
      state,
      updatedAt: String(tRaw.更新时间 || ''),
      persona: tRaw.人设 && typeof tRaw.人设 === 'object'
        ? { name: String(tRaw.人设.名称 || ''), avatar: String(tRaw.人设.头像 || '') }
        : null,
    });
    reports.push({ scope: 'base', name, ...report });
  }

  for (const tRaw of Array.isArray(data.条目模板) ? data.条目模板 : []) {
    if (!tRaw || typeof tRaw !== 'object') continue;
    const name = String(tRaw.名称 || '').trim();
    if (!name) continue;
    const { state, report } = migrateV3PortableJson(tRaw.设定, opts);
    itemTemplates.push({
      name,
      state,
      updatedAt: String(tRaw.更新时间 || ''),
    });
    reports.push({ scope: 'item', name, ...report });
  }

  return {
    defaultTemplateName: String(data.默认模板 || '').trim(),
    baseTemplates,
    itemTemplates,
    reports,
  };
}
