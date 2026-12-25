/* ============================================================
 * 世界基底（自动）v4.3 · 视图②：世界档案与动静双区编辑器
 * ------------------------------------------------------------
 * - 支持在新建与编辑条目时直接维护关系、势力归属与器物归属；
 * - 实时过滤列表（输入搜索词即刻刷新，不丢失光标）；
 * - 按分类角色精简状态字段，隐去未使用的秘密知情者与内部标识；
 * - 名片/别名折叠收纳，底部增加保存按钮方便移动端操作。
 * ============================================================ */
import { USER_TOKEN } from '../../core/constants.js';
import { getEntityRole } from '../../core/schema.js';
import {
  CHAR_REL_PRESETS,
  FACTION_REL_PRESETS,
  ITEM_OWNER_PRESETS,
  escapeHtml,
  formatKnownByList,
  formatParticipantName,
  formatRelationPerspective,
  parseKnownByInput,
  truncate,
} from '../dom.js';

function matchesFilter(ent, filter, query) {
  if (filter === 'locked' && !(ent.flags && ent.flags.locked)) return false;
  if (filter === 'secret' && ent.visibility !== 'secret') return false;
  if (filter === 'ai' && !(ent.meta && ent.meta.aiCreated)) return false;
  if (filter === 'alwaysOn' && !(ent.flags && ent.flags.alwaysOn)) return false;
  if (query) {
    const q = query.toLowerCase();
    const hay = `${ent.name} ${(ent.aliases || []).join(' ')} ${(ent.tags || []).join(' ')} ${(ent.canon && ent.canon.summary) || ''}`.toLowerCase();
    if (!hay.includes(q)) return false;
  }
  return true;
}

function splitCsv(s) {
  return String(s || '').split(/[,，、]/).map((x) => x.trim()).filter(Boolean);
}

function readEditorForm(panelEl, entityId = '') {
  if (!panelEl || typeof panelEl.querySelector !== 'function') return null;
  const form = entityId
    ? panelEl.querySelector(`[data-arch-editor="${entityId}"]`)
    : panelEl.querySelector('[data-arch-editor]');
  if (!form || typeof form.querySelector !== 'function') return null;
  const id = entityId || (typeof form.getAttribute === 'function' ? form.getAttribute('data-arch-editor') : '') || '';
  const q = (k) => form.querySelector(`[data-arch="${k}"]`);
  const nameEl = q('name');
  const nameVal = String((nameEl && nameEl.value) || '').trim();
  const payload = {};

  if (nameEl) payload.name = nameVal;
  const catEl = q('catId');
  if (catEl) payload.catId = catEl.value || 'cat_other';
  const sumEl = q('summary');
  if (sumEl) payload.summary = sumEl.value || '';
  const aliasEl = q('aliases');
  if (aliasEl) payload.aliases = splitCsv(aliasEl.value);
  const tagEl = q('tags');
  if (tagEl) payload.tags = splitCsv(tagEl.value);

  const visEl = q('visibility');
  const knowNodes = typeof form.querySelectorAll === 'function' ? form.querySelectorAll('[data-arch-know]') : [];
  const extraEl = q('knownByExtra');
  if (visEl) {
    const visibility = visEl.value === 'secret' ? 'secret' : 'public';
    payload.visibility = visibility;
    if (visibility === 'secret') {
      const checkedKnown = [];
      for (const chk of (knowNodes || [])) {
        if (chk.checked) checkedKnown.push(chk.getAttribute('data-arch-know'));
      }
      payload.knownBy = parseKnownByInput(checkedKnown, (extraEl && extraEl.value) || '');
    } else {
      payload.knownBy = [];
    }
  }

  const l0El = q('l0');
  const l1El = q('l1');
  if (l0El || l1El) {
    payload.lod = {};
    if (l0El) payload.lod.l0 = l0El.value || '';
    if (l1El) payload.lod.l1 = l1El.value || '';
  }

  const sfNodes = typeof form.querySelectorAll === 'function' ? form.querySelectorAll('[data-arch-sf]') : [];
  const statePatch = {};
  const locEl = q('locationText');
  const statusEl = q('statusText');
  const invEl = q('inventory');
  if (locEl) statePatch.locationText = locEl.value;
  if (statusEl) statePatch.statusText = statusEl.value;
  if (invEl) statePatch.inventory = splitCsv(invEl.value);
  if (sfNodes && sfNodes.length) {
    const fields = {};
    for (const inp of sfNodes) {
      fields[inp.getAttribute('data-arch-sf')] = String(inp.value || '').trim();
    }
    statePatch.fields = fields;
  }
  payload.state = statePatch;

  const enEl = q('enabled');
  const lkEl = q('locked');
  const aoEl = q('alwaysOn');
  const pmEl = q('pinMode');
  if (enEl || lkEl || aoEl || pmEl) {
    payload.flags = {};
    if (enEl) payload.flags.enabled = !!enEl.checked;
    if (lkEl) payload.flags.locked = !!lkEl.checked;
    if (aoEl) payload.flags.alwaysOn = !!aoEl.checked;
    if (pmEl) payload.flags.pinMode = pmEl.value || 'none';
  }

  return { id, nameEl, nameVal, payload };
}

function isEditorPayloadDirty(ent, payload) {
  if (!ent || !payload) return false;
  if ('name' in payload && String(payload.name || '').trim() !== String(ent.name || '').trim()) return true;
  if ('catId' in payload && (payload.catId || 'cat_other') !== (ent.catId || 'cat_other')) return true;
  if ('summary' in payload && String(payload.summary || '') !== String((ent.canon && ent.canon.summary) || '')) return true;
  if ('aliases' in payload && JSON.stringify(payload.aliases || []) !== JSON.stringify(Array.isArray(ent.aliases) ? ent.aliases : [])) return true;
  if ('tags' in payload && JSON.stringify(payload.tags || []) !== JSON.stringify(Array.isArray(ent.tags) ? ent.tags : [])) return true;
  if ('visibility' in payload) {
    const pVis = payload.visibility === 'secret' ? 'secret' : 'public';
    const eVis = ent.visibility === 'secret' ? 'secret' : 'public';
    if (pVis !== eVis) return true;
    if ('knownBy' in payload) {
      const pKnown = pVis === 'secret' ? [...new Set(payload.knownBy || [])].sort() : [];
      const eKnown = eVis === 'secret' ? [...new Set(Array.isArray(ent.knownBy) ? ent.knownBy : [])].sort() : [];
      if (JSON.stringify(pKnown) !== JSON.stringify(eKnown)) return true;
    }
  }
  if (payload.lod && typeof payload.lod === 'object') {
    const eLod = ent.lod || {};
    if ('l0' in payload.lod && String(payload.lod.l0 || '') !== String(eLod.l0 || '')) return true;
    if ('l1' in payload.lod && String(payload.lod.l1 || '') !== String(eLod.l1 || '')) return true;
  }
  if (payload.flags && typeof payload.flags === 'object') {
    const eFlags = ent.flags || {};
    if ('enabled' in payload.flags && Boolean(payload.flags.enabled) !== Boolean(eFlags.enabled)) return true;
    if ('locked' in payload.flags && Boolean(payload.flags.locked) !== Boolean(eFlags.locked)) return true;
    if ('alwaysOn' in payload.flags && Boolean(payload.flags.alwaysOn) !== Boolean(eFlags.alwaysOn)) return true;
    if ('pinMode' in payload.flags && (payload.flags.pinMode || 'none') !== (eFlags.pinMode || 'none')) return true;
  }
  const pState = payload.state || {};
  const eState = ent.state || {};
  if ('locationText' in pState && String(pState.locationText || '') !== String(eState.locationText || '')) return true;
  if ('statusText' in pState && String(pState.statusText || '') !== String(eState.statusText || '')) return true;
  if ('inventory' in pState && JSON.stringify(pState.inventory || []) !== JSON.stringify(Array.isArray(eState.inventory) ? eState.inventory : [])) return true;
  if (pState.fields && typeof pState.fields === 'object') {
    const eFields = (eState.fields && typeof eState.fields === 'object') ? eState.fields : {};
    for (const [k, v] of Object.entries(pState.fields)) {
      if (String(v || '') !== String(eFields[k] || '')) return true;
    }
  }
  return false;
}

function flushUnsavedEditorChanges(panelEl, state, actions, entityId = '') {
  const read = readEditorForm(panelEl, entityId);
  if (!read || !read.id || !state || !state.entities || !state.entities[read.id]) return false;
  if (!actions || typeof actions.saveEntityManual !== 'function') return false;
  const ent = state.entities[read.id];
  const patch = { ...read.payload };
  if ('name' in patch) patch.name = read.nameVal || ent.name;
  if (!isEditorPayloadDirty(ent, patch)) return false;
  actions.saveEntityManual(read.id, patch);
  return true;
}

function getFilteredEntities(viewCtx) {
  const { state, uiState } = viewCtx;
  const activeCatId = (uiState && uiState.archiveCatId) || 'all';
  const filter = (uiState && uiState.archiveFilter) || 'all';
  const query = (uiState && uiState.archiveQuery) || '';
  const allEntities = Object.values((state && state.entities) || {});
  return allEntities.filter((e) => {
    if (activeCatId !== 'all' && e.catId !== activeCatId) return false;
    return matchesFilter(e, filter, query);
  });
}

function renderEntityListHtml(viewCtx) {
  const { state, uiState } = viewCtx;
  const filtered = getFilteredEntities(viewCtx);
  const selected = (uiState && uiState.archiveSelectedId && state && state.entities && state.entities[uiState.archiveSelectedId])
    || filtered[0]
    || null;
  if (!filtered.length) return '<div class="wb4-empty">当前筛选下无匹配条目</div>';
  return filtered.map((e) => `
    <button type="button" class="wb4-list-item ${selected && selected.id === e.id ? 'active' : ''}" data-wb4-action="arch:select" data-id="${escapeHtml(e.id)}">
      <div class="wb4-row" style="justify-content:space-between;">
        <strong>${escapeHtml(e.name)}</strong>
        <span class="wb4-row" style="gap:3px;">
          ${e.flags && e.flags.locked ? '<span class="wb4-badge wb4-badge-warn">🔒</span>' : ''}
          ${e.visibility === 'secret' ? '<span class="wb4-badge wb4-badge-purple">🤫</span>' : ''}
          ${e.meta && e.meta.aiCreated ? '<span class="wb4-badge wb4-badge-info">AI新建</span>' : ''}
          ${e.flags && e.flags.alwaysOn ? '<span class="wb4-badge wb4-badge-accent">常驻</span>' : ''}
        </span>
      </div>
      <div class="wb4-sub">${escapeHtml(truncate((e.state && e.state.statusText) || (e.canon && e.canon.summary), 42))}</div>
    </button>`).join('');
}

export function refreshEntityList(panelEl, viewCtx) {
  if (!panelEl || typeof panelEl.querySelector !== 'function') return;
  const listEl = panelEl.querySelector('[data-arch-list]');
  if (!listEl) return;
  listEl.innerHTML = renderEntityListHtml(viewCtx);
}

function renderRelationSection(state, selected, role) {
  if (role !== 'character' && role !== 'faction' && role !== 'item') return '';
  const allEntities = Object.values((state && state.entities) || {});
  const chars = allEntities.filter((e) => e.id !== selected.id && getEntityRole(state, e) === 'character');
  const factions = allEntities.filter((e) => e.id !== selected.id && getEntityRole(state, e) === 'faction');
  const optList = (list, selId = '') => list
    .map((e) => `<option value="${escapeHtml(e.id)}" ${e.id === selId ? 'selected' : ''}>${escapeHtml(e.name)}</option>`)
    .join('');

  const rels = Object.values((state && state.relations) || {}).filter(
    (r) => r && (r.fromId === selected.id || r.toId === selected.id)
  );
  const relRowsHtml = rels.map((r) => {
    const { otherId, summary: lbl } = formatRelationPerspective(r, selected.id);
    const otherName = formatParticipantName(state, otherId);
    const targetNode = otherId !== USER_TOKEN && state.entities && state.entities[otherId]
      ? `<button type="button" class="wb4-rel-link" data-wb4-action="arch:select" data-id="${escapeHtml(otherId)}">${escapeHtml(otherName)}</button>`
      : `<span class="wb4-badge wb4-badge-info">${escapeHtml(otherName)}</span>`;
    return `<div class="wb4-rel-row">
      <span class="wb4-row" style="gap:6px;min-width:0;">
        ${r.visibility === 'secret' ? '<span>🤫</span>' : ''}
        ${targetNode}
        <span class="wb4-sub" style="margin-top:0;">（${escapeHtml(lbl)}${r.note ? ` · ${escapeHtml(r.note)}` : ''}）</span>
      </span>
      <span class="wb4-row" style="gap:4px;flex:0 0 auto;">
        <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="arch:edit_rel" data-id="${escapeHtml(r.id)}" data-self="${escapeHtml(selected.id)}">编辑</button>
        <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-danger" data-wb4-action="arch:del_rel" data-id="${escapeHtml(r.id)}">删</button>
      </span>
    </div>`;
  }).join('');

  const title = role === 'character'
    ? '角色关系与势力归属'
    : (role === 'faction' ? '势力成员与往来' : '器物归属');

  let formHtml = '';
  if (role === 'item') {
    const ownerRel = rels.find((r) => {
      const otherId = r.fromId === selected.id ? r.toId : r.fromId;
      if (otherId === USER_TOKEN) return true;
      const otherEnt = state.entities && state.entities[otherId];
      const otherRole = otherEnt ? getEntityRole(state, otherEnt) : '';
      return otherRole === 'character' || otherRole === 'faction';
    }) || null;
    const curOwnerId = ownerRel ? (ownerRel.fromId === selected.id ? ownerRel.toId : ownerRel.fromId) : '';
    const curOwnerLabel = curOwnerId ? formatParticipantName(state, curOwnerId) : '无主';
    const curNote = ownerRel ? (ownerRel.fromId === selected.id ? (ownerRel.labelAB || '') : (ownerRel.labelBA || ownerRel.labelAB || '')) : '';
    const ownerOpts = [
      `<option value="__UNOWNED__" ${!curOwnerId ? 'selected' : ''}>设为无主</option>`,
      chars.length ? `<optgroup label="角色">${optList(chars, curOwnerId)}</optgroup>` : '',
      factions.length ? `<optgroup label="势力组织">${optList(factions, curOwnerId)}</optgroup>` : '',
    ].join('');
    const chipsHtml = ITEM_OWNER_PRESETS
      .map((lbl) => `<button type="button" class="wb4-chip" data-wb4-action="arch:rel_preset" data-ab="${escapeHtml(lbl)}" data-ba="${escapeHtml(lbl)}" data-group="归属">${escapeHtml(lbl)}</button>`)
      .join('');
    formHtml = `
      <div class="wb4-sub" style="margin-bottom:6px;">当前归属：<span class="wb4-badge ${curOwnerId ? 'wb4-badge-accent' : ''}">${escapeHtml(curOwnerLabel)}</span></div>
      <div class="wb4-grid-2">
        <div class="wb4-field" style="margin-bottom:6px;">
          <label>归属对象</label>
          <select class="wb4-select" data-arch-rel="target">${ownerOpts}</select>
        </div>
        <div class="wb4-field" style="margin-bottom:6px;">
          <label>归属说明（选填）</label>
          <input class="wb4-input" data-arch-rel="ab" value="${escapeHtml(curNote)}" placeholder="如 持有 / 佩剑" />
        </div>
      </div>
      <div class="wb4-chip-row" style="margin-bottom:6px;">${chipsHtml}</div>
      <div class="wb4-row" style="justify-content:space-between;">
        <label class="wb4-row" style="gap:6px;font-size:12px;"><input type="checkbox" data-arch-rel="secret" ${ownerRel && ownerRel.visibility === 'secret' ? 'checked' : ''} />🤫 秘密持有</label>
        <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="arch:set_item_owner" data-id="${escapeHtml(selected.id)}">更新归属</button>
      </div>`;
  } else if (role === 'character') {
    const targetOpts = [
      `<option value="">— 选择关系对象或势力 —</option>`,
      chars.length ? `<optgroup label="角色">${optList(chars)}</optgroup>` : '',
      factions.length ? `<optgroup label="势力组织">${optList(factions)}</optgroup>` : '',
    ].join('');
    const presets = [...CHAR_REL_PRESETS, { label: '所属势力', ab: '成员', ba: '所属势力', group: '归属' }];
    const chipsHtml = presets
      .map((p) => `<button type="button" class="wb4-chip" data-wb4-action="arch:rel_preset" data-ab="${escapeHtml(p.ab)}" data-ba="${escapeHtml(p.ba)}" data-group="${escapeHtml(p.group)}">${escapeHtml(p.label)}</button>`)
      .join('');
    formHtml = `
      <div class="wb4-field" style="margin-bottom:6px;">
        <select class="wb4-select" data-arch-rel="target">${targetOpts}</select>
      </div>
      <div class="wb4-chip-row" style="margin-bottom:6px;">${chipsHtml}</div>
      <div class="wb4-grid-2">
        <div class="wb4-field" style="margin-bottom:6px;"><label>本角色是TA的</label><input class="wb4-input" data-arch-rel="ab" placeholder="如 朋友 / 徒弟 / 成员" /></div>
        <div class="wb4-field" style="margin-bottom:6px;"><label>TA是本角色的</label><input class="wb4-input" data-arch-rel="ba" placeholder="如 朋友 / 师父 / 所属势力" /></div>
      </div>
      <div class="wb4-row" style="justify-content:space-between;">
        <label class="wb4-row" style="gap:6px;font-size:12px;"><input type="checkbox" data-arch-rel="secret" />🤫 仅部分人知晓</label>
        <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="arch:add_rel" data-id="${escapeHtml(selected.id)}">+ 添加关系</button>
      </div>`;
  } else {
    const targetOpts = [
      `<option value="">— 选择角色或势力 —</option>`,
      chars.length ? `<optgroup label="角色">${optList(chars)}</optgroup>` : '',
      factions.length ? `<optgroup label="势力组织">${optList(factions)}</optgroup>` : '',
    ].join('');
    const chipsHtml = FACTION_REL_PRESETS
      .map((p) => `<button type="button" class="wb4-chip" data-wb4-action="arch:rel_preset" data-ab="${escapeHtml(p.ab)}" data-ba="${escapeHtml(p.ba)}" data-group="${escapeHtml(p.group)}">${escapeHtml(p.label)}</button>`)
      .join('');
    formHtml = `
      <div class="wb4-field" style="margin-bottom:6px;">
        <select class="wb4-select" data-arch-rel="target">${targetOpts}</select>
      </div>
      <div class="wb4-chip-row" style="margin-bottom:6px;">${chipsHtml}</div>
      <div class="wb4-grid-2">
        <div class="wb4-field" style="margin-bottom:6px;"><label>身份 / 立场</label><input class="wb4-input" data-arch-rel="ab" placeholder="如 成员 / 盟友 / 敌对" /></div>
        <div class="wb4-field" style="margin-bottom:6px;"><label>反向称谓（选填）</label><input class="wb4-input" data-arch-rel="ba" placeholder="如 所属势力 / 盟友" /></div>
      </div>
      <div class="wb4-row" style="justify-content:space-between;">
        <label class="wb4-row" style="gap:6px;font-size:12px;"><input type="checkbox" data-arch-rel="secret" />🤫 秘密隶属/往来</label>
        <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="arch:add_rel" data-id="${escapeHtml(selected.id)}">+ 添加关联</button>
      </div>`;
  }

  return `
    <hr style="border:0;border-top:1px solid var(--wb4-border);margin:12px 0;" />
    <div class="wb4-ne-rel-box" data-arch-rel-box data-rel-group="${role === 'faction' ? '归属' : (role === 'item' ? '归属' : '社会')}">
      <div class="wb4-row" style="justify-content:space-between;margin-bottom:6px;">
        <h4 class="wb4-card-title" style="font-size:13px;">${escapeHtml(title)} (${rels.length})</h4>
        <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="arch:open_graph" data-id="${escapeHtml(selected.id)}" data-role="${escapeHtml(role)}">在图谱中查看</button>
      </div>
      ${relRowsHtml || '<div class="wb4-empty-inline" style="padding:6px 0;">暂无已绑定关系</div>'}
      <div style="margin-top:8px;">${formHtml}</div>
    </div>`;
}

function renderStateSection(state, selected, role) {
  const stObj = selected.state || {};
  const schemaFields = (state && Array.isArray(state.stateFieldsSchema) ? state.stateFieldsSchema : []);
  const hasLoc = Boolean(stObj.locationText);
  const hasInv = Array.isArray(stObj.inventory) && stObj.inventory.length > 0;
  const hasStatus = Boolean(stObj.statusText);
  const hasAnyField = schemaFields.some((fd) => Boolean(stObj.fields && stObj.fields[fd.key]));
  const hasAnyState = hasLoc || hasInv || hasStatus || hasAnyField;

  const fieldInputs = schemaFields.map((fd) => {
    const val = (stObj.fields && stObj.fields[fd.key]) || '';
    return `<div class="wb4-field"><label>${escapeHtml(fd.label)}</label><input class="wb4-input" data-arch-sf="${escapeHtml(fd.key)}" value="${escapeHtml(val)}" placeholder="${escapeHtml(fd.placeholder || '')}" /></div>`;
  }).join('');

  if (role === 'character') {
    const visibleCharFields = schemaFields.filter((fd) => {
      if (!fd || !fd.key) return false;
      const val = stObj.fields && stObj.fields[fd.key];
      if ((fd.key === 'location' || fd.key === 'holding') && !val) return false;
      return true;
    });
    const charFieldInputs = visibleCharFields.map((fd) => {
      const val = (stObj.fields && stObj.fields[fd.key]) || '';
      return `<div class="wb4-field"><label>${escapeHtml(fd.label)}</label><input class="wb4-input" data-arch-sf="${escapeHtml(fd.key)}" value="${escapeHtml(val)}" placeholder="${escapeHtml(fd.placeholder || '')}" /></div>`;
    }).join('');
    return `
      <hr style="border:0;border-top:1px solid var(--wb4-border);margin:12px 0;" />
      <h4 class="wb4-card-title" style="font-size:13px;margin-bottom:6px;">当前状态（随剧情变化）</h4>
      <div class="wb4-grid-2">
        <div class="wb4-field"><label>所在位置</label><input class="wb4-input" data-arch="locationText" value="${escapeHtml(stObj.locationText || '')}" /></div>
        <div class="wb4-field"><label>随身携带（逗号分隔）</label><input class="wb4-input" data-arch="inventory" value="${escapeHtml((stObj.inventory || []).join(', '))}" /></div>
      </div>
      <div class="wb4-field"><label>当前状态简述</label><input class="wb4-input" data-arch="statusText" value="${escapeHtml(stObj.statusText || '')}" /></div>
      ${charFieldInputs ? `<div class="wb4-grid-2">${charFieldInputs}</div>` : ''}`;
  }

  if (role === 'item') {
    return `
      <hr style="border:0;border-top:1px solid var(--wb4-border);margin:12px 0;" />
      <h4 class="wb4-card-title" style="font-size:13px;margin-bottom:6px;">当前状态（随剧情变化）</h4>
      <div class="wb4-grid-2">
        <div class="wb4-field"><label>所在位置</label><input class="wb4-input" data-arch="locationText" value="${escapeHtml(stObj.locationText || '')}" /></div>
        <div class="wb4-field"><label>当前状态简述</label><input class="wb4-input" data-arch="statusText" value="${escapeHtml(stObj.statusText || '')}" placeholder="如：完好 / 略有裂纹" /></div>
      </div>
      ${hasInv ? `<div class="wb4-field"><label>附加随身项（逗号分隔）</label><input class="wb4-input" data-arch="inventory" value="${escapeHtml((stObj.inventory || []).join(', '))}" /></div>` : ''}
      ${hasAnyField ? `<div class="wb4-grid-2">${fieldInputs}</div>` : ''}`;
  }

  if (role === 'faction' || role === 'location') {
    return `
      <hr style="border:0;border-top:1px solid var(--wb4-border);margin:12px 0;" />
      <h4 class="wb4-card-title" style="font-size:13px;margin-bottom:6px;">当前状态（随剧情变化）</h4>
      <div class="wb4-field"><label>当前状态简述</label><input class="wb4-input" data-arch="statusText" value="${escapeHtml(stObj.statusText || '')}" placeholder="如：戒备森严 / 暂歇整顿" /></div>
      ${hasLoc ? `<div class="wb4-field"><label>所在位置</label><input class="wb4-input" data-arch="locationText" value="${escapeHtml(stObj.locationText || '')}" /></div>` : ''}
      ${hasInv ? `<div class="wb4-field"><label>随身携带（逗号分隔）</label><input class="wb4-input" data-arch="inventory" value="${escapeHtml((stObj.inventory || []).join(', '))}" /></div>` : ''}
      ${hasAnyField ? `<div class="wb4-grid-2">${fieldInputs}</div>` : ''}`;
  }

  return `
    <hr style="border:0;border-top:1px solid var(--wb4-border);margin:12px 0;" />
    <details class="wb4-details" ${hasAnyState ? 'open' : ''}>
      <summary>动态状态（一般无需填写）</summary>
      <div style="margin-top:8px;">
        <div class="wb4-field"><label>当前状态简述</label><input class="wb4-input" data-arch="statusText" value="${escapeHtml(stObj.statusText || '')}" /></div>
        ${hasLoc ? `<div class="wb4-field"><label>所在位置</label><input class="wb4-input" data-arch="locationText" value="${escapeHtml(stObj.locationText || '')}" /></div>` : ''}
        ${hasInv ? `<div class="wb4-field"><label>随身携带（逗号分隔）</label><input class="wb4-input" data-arch="inventory" value="${escapeHtml((stObj.inventory || []).join(', '))}" /></div>` : ''}
        ${hasAnyField ? `<div class="wb4-grid-2">${fieldInputs}</div>` : ''}
      </div>
    </details>`;
}

export function render(viewCtx) {
  const { state, opsLog, uiState } = viewCtx;
  const cats = (state && state.categories) || [];
  const activeCatId = uiState.archiveCatId || 'all';
  const filter = uiState.archiveFilter || 'all';
  const query = uiState.archiveQuery || '';
  const allEntities = Object.values((state && state.entities) || {});

  const filtered = getFilteredEntities(viewCtx);
  const selected = (uiState.archiveSelectedId && state.entities[uiState.archiveSelectedId])
    || filtered[0]
    || null;

  const catListHtml = [
    `<button type="button" class="wb4-list-item ${activeCatId === 'all' ? 'active' : ''}" data-wb4-action="arch:cat" data-id="all">全部 (${allEntities.length})</button>`,
    ...cats.map((c) => {
      const cnt = allEntities.filter((e) => e.catId === c.id).length;
      const canDel = !c.fixed;
      if (!canDel) {
        return `<button type="button" class="wb4-list-item ${activeCatId === c.id ? 'active' : ''}" data-wb4-action="arch:cat" data-id="${escapeHtml(c.id)}">${escapeHtml(c.name)} (${cnt})</button>`;
      }
      return `<div class="wb4-cat-custom-wrap">
        <button type="button" class="wb4-list-item ${activeCatId === c.id ? 'active' : ''}" data-wb4-action="arch:cat" data-id="${escapeHtml(c.id)}">${escapeHtml(c.name)} (${cnt})</button>
        <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-danger wb4-cat-del-btn" data-wb4-action="arch:del_cat" data-id="${escapeHtml(c.id)}" title="删除自定义分类">删</button>
      </div>`;
    }),
    `<button type="button" class="wb4-btn wb4-btn-sm" style="width:100%;margin-top:6px;" data-wb4-action="arch:new_cat">+ 新建分类</button>`,
  ].join('');

  const listHtml = renderEntityListHtml(viewCtx);

  let editorHtml = '<div class="wb4-card"><div class="wb4-empty">请选择或新建一个条目进行编辑。</div></div>';
  if (selected) {
    const role = getEntityRole(state, selected);
    const catOpts = cats
      .map((c) => `<option value="${escapeHtml(c.id)}" ${selected.catId === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`)
      .join('');
    const historyList = ((opsLog && opsLog.audit) || [])
      .filter((a) => Array.isArray(a.summaries) && a.summaries.some((s) => s.includes(selected.name)))
      .slice(-6)
      .reverse();
    const historyRows = historyList
      .map((a) => `<div class="wb4-sub">· #${escapeHtml(a.floorIndex)} ${escapeHtml(a.summaries.join('；'))}</div>`)
      .join('');

    const secretsHtml = (selected.canon && Array.isArray(selected.canon.secrets) ? selected.canon.secrets : [])
      .map((sec, idx) => `<div class="wb4-row" style="justify-content:space-between;padding:4px 0;border-bottom:1px solid var(--wb4-border);">
        <span class="wb4-sub" style="min-width:0;flex:1 1 auto;">🤫 ${escapeHtml(sec.text)} <span class="wb4-badge">知情: ${escapeHtml(formatKnownByList(state, sec.knownBy).join('、') || '无人')}</span></span>
        <span class="wb4-row" style="gap:4px;flex:0 0 auto;">
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="arch:edit_secret" data-id="${escapeHtml(selected.id)}" data-idx="${idx}">编辑</button>
          <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-danger" data-wb4-action="arch:del_secret" data-id="${escapeHtml(selected.id)}" data-idx="${idx}">删</button>
        </span>
      </div>`)
      .join('');

    const knownSet = new Set(Array.isArray(selected.knownBy) ? selected.knownBy : []);
    const selfChar = role === 'character' ? selected : null;
    const otherChars = allEntities.filter((e) => e.id !== selected.id && getEntityRole(state, e) === 'character');
    const knownOptionIds = new Set([...(selfChar ? [selfChar.id] : []), ...otherChars.map((c) => c.id)]);
    const extraKnownRaw = (Array.isArray(selected.knownBy) ? selected.knownBy : []).filter((k) => !knownOptionIds.has(k));
    const extraKnown = formatKnownByList(state, extraKnownRaw);
    const knownChecksHtml = [
      ...(selfChar
        ? [`<label class="wb4-check-item"><input type="checkbox" data-arch-know="${escapeHtml(selfChar.id)}" ${knownSet.has(selfChar.id) ? 'checked' : ''} /><span>${escapeHtml(selfChar.name)}（本人）</span></label>`]
        : []),
      ...otherChars.map((c) => `<label class="wb4-check-item"><input type="checkbox" data-arch-know="${escapeHtml(c.id)}" ${knownSet.has(c.id) ? 'checked' : ''} /><span>${escapeHtml(c.name)}</span></label>`),
    ].join('');

    const statusBadges = [
      selected.flags && selected.flags.enabled === false ? '<span class="wb4-badge wb4-badge-danger">已停用</span>' : '',
      selected.flags && selected.flags.alwaysOn ? '<span class="wb4-badge wb4-badge-info">始终常驻</span>' : '',
    ].filter(Boolean).join(' ');

    editorHtml = `
      <div class="wb4-card" data-arch-editor="${escapeHtml(selected.id)}">
        <div class="wb4-card-head">
          <div class="wb4-card-info">
            <div class="wb4-row">
              <h3 class="wb4-card-title">${escapeHtml(selected.name)}</h3>
              ${statusBadges}
            </div>
            <div class="wb4-sub">一句话名片：${escapeHtml((selected.lod && selected.lod.l0) || '自动生成')}</div>
          </div>
          <div class="wb4-card-acts">
            <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="arch:save" data-id="${escapeHtml(selected.id)}">保存条目</button>
            <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-danger" data-wb4-action="arch:delete" data-id="${escapeHtml(selected.id)}">删除</button>
          </div>
        </div>
        <div class="wb4-grid-2">
          <div class="wb4-field"><label>名称</label><input class="wb4-input" data-arch="name" value="${escapeHtml(selected.name)}" /></div>
          <div class="wb4-field"><label>所属分类</label><select class="wb4-select" data-arch="catId">${catOpts}</select></div>
        </div>
        <div class="wb4-row" style="margin-bottom:10px;">
          <label class="wb4-row" style="gap:6px;font-size:12px;"><input type="checkbox" data-arch="locked" ${selected.flags.locked ? 'checked' : ''} />🔒 锁定（防自动改写）</label>
          <select class="wb4-select wb4-select-inline" data-arch="visibility" data-wb4-change="arch:vis_toggle">
            <option value="public" ${selected.visibility === 'public' ? 'selected' : ''}>公开</option>
            <option value="secret" ${selected.visibility === 'secret' ? 'selected' : ''}>🤫 秘密</option>
          </select>
        </div>
        <div class="wb4-field" data-arch-known-wrap style="${selected.visibility === 'secret' ? '' : 'display:none;'}">
          <label>秘密知情者</label>
          <div class="wb4-sub" style="margin-bottom:4px;">勾选知晓该秘密的角色；若本人未勾选，表示连本人也不知情。</div>
          <div class="wb4-check-grid">${knownChecksHtml}</div>
          <input class="wb4-input" style="margin-top:6px;" data-arch="knownByExtra" value="${escapeHtml(extraKnown.join(', '))}" placeholder="其他知情者（选填，逗号分隔）" />
        </div>
        <hr style="border:0;border-top:1px solid var(--wb4-border);margin:10px 0;" />
        <h4 class="wb4-card-title" style="font-size:13px;margin-bottom:6px;">基础设定（长期稳定）</h4>
        <div class="wb4-field"><textarea class="wb4-textarea" data-arch="summary">${escapeHtml((selected.canon && selected.canon.summary) || '')}</textarea></div>
        <div class="wb4-row" style="justify-content:space-between;margin-bottom:6px;"><span class="wb4-sub">隐秘设定条目</span><button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="arch:add_secret" data-id="${escapeHtml(selected.id)}">+ 添加秘密</button></div>
        ${secretsHtml || '<div class="wb4-empty-inline">无独立秘密条目</div>'}
        ${renderRelationSection(state, selected, role)}
        ${renderStateSection(state, selected, role)}
        <hr style="border:0;border-top:1px solid var(--wb4-border);margin:12px 0;" />
        <details class="wb4-details">
          <summary>高级选项（别名、标签、常驻与停用）</summary>
          <div style="margin-top:8px;">
            <div class="wb4-row" style="margin-bottom:8px;">
              <label class="wb4-row" style="gap:6px;font-size:12px;"><input type="checkbox" data-arch="enabled" ${selected.flags.enabled ? 'checked' : ''} />启用此条目</label>
              <label class="wb4-row" style="gap:6px;font-size:12px;"><input type="checkbox" data-arch="alwaysOn" ${selected.flags.alwaysOn ? 'checked' : ''} />每轮始终带入</label>
            </div>
            <div class="wb4-grid-2">
              <div class="wb4-field"><label>别名（逗号分隔）</label><input class="wb4-input" data-arch="aliases" value="${escapeHtml((selected.aliases || []).join(', '))}" /></div>
              <div class="wb4-field"><label>标签（逗号分隔）</label><input class="wb4-input" data-arch="tags" value="${escapeHtml((selected.tags || []).join(', '))}" /></div>
            </div>
          </div>
        </details>
        ${historyRows ? `<hr style="border:0;border-top:1px solid var(--wb4-border);margin:10px 0;" /><details class="wb4-details"><summary>最近变更记录 (${historyList.length})</summary><div style="margin-top:6px;">${historyRows}</div></details>` : ''}
        <div class="wb4-editor-foot">
          <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-danger" data-wb4-action="arch:delete" data-id="${escapeHtml(selected.id)}">删除</button>
          <button type="button" class="wb4-btn wb4-btn-primary" data-wb4-action="arch:save" data-id="${escapeHtml(selected.id)}">保存条目</button>
        </div>
      </div>`;
  }

  return `
    <div class="wb4-card" style="padding:10px 12px;">
      <div class="wb4-row" style="justify-content:space-between;">
        <div class="wb4-row" style="flex:1 1 240px;">
          <input class="wb4-input wb4-search-input" data-wb4-input="arch:query" value="${escapeHtml(query)}" placeholder="搜索名称 / 别名 / 标签 / 正文…" />
          ${[['all', '全部'], ['secret', '秘密'], ['locked', '锁定']]
            .map(([k, label]) => `<button type="button" class="wb4-btn wb4-btn-sm ${filter === k ? 'active' : ''}" data-wb4-action="arch:filter" data-val="${k}">${label}</button>`)
            .join('')}
        </div>
        <div class="wb4-row">
          <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="arch:new_entity">+ 新建条目</button>
        </div>
      </div>
    </div>
    <div class="wb4-archive-layout">
      <div class="wb4-card wb4-cat-rail" data-wb4-scroll-key="arch-cat-rail" style="padding:8px;">${catListHtml}</div>
      <div class="wb4-card wb4-entity-list" data-arch-list data-wb4-scroll-key="arch-entity-list:${escapeHtml(activeCatId)}" style="padding:8px;">${listHtml}</div>
      <div>${editorHtml}</div>
    </div>`;
}

export async function handleAction(action, el, viewCtx) {
  const { state, actions, modal, uiState, panelEl } = viewCtx;
  if (action === 'arch:cat') {
    const nextCatId = el.getAttribute('data-id') || 'all';
    flushUnsavedEditorChanges(panelEl, state, actions);
    uiState.archiveCatId = nextCatId;
    viewCtx.rerender();
    return true;
  }
  if (action === 'arch:filter') {
    const nextFilter = el.getAttribute('data-val') || 'all';
    flushUnsavedEditorChanges(panelEl, state, actions);
    uiState.archiveFilter = nextFilter;
    viewCtx.rerender();
    return true;
  }
  if (action === 'arch:select') {
    const nextId = el.getAttribute('data-id') || '';
    flushUnsavedEditorChanges(panelEl, state, actions);
    uiState.archiveSelectedId = nextId;
    viewCtx.rerender();
    try {
      const ed = panelEl && typeof panelEl.querySelector === 'function' ? panelEl.querySelector('[data-arch-editor]') : null;
      const winObj = typeof window !== 'undefined' ? window : null;
      if (ed && typeof ed.scrollIntoView === 'function' && winObj && Number(winObj.innerWidth) <= 960) {
        ed.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    } catch (e) {}
    return true;
  }
  if (action === 'arch:vis_toggle') {
    const editor = panelEl && typeof panelEl.querySelector === 'function' ? panelEl.querySelector('[data-arch-editor]') : null;
    const wrap = editor && typeof editor.querySelector === 'function' ? editor.querySelector('[data-arch-known-wrap]') : null;
    if (wrap && wrap.style) {
      wrap.style.display = el.value === 'secret' ? '' : 'none';
      if (el.value === 'secret' && typeof wrap.querySelectorAll === 'function') {
        const chks = Array.from(wrap.querySelectorAll('[data-arch-know]'));
        const anyChecked = chks.some((chk) => chk && chk.checked);
        const selfId = editor && typeof editor.getAttribute === 'function' ? editor.getAttribute('data-arch-editor') : '';
        if (!anyChecked && selfId) {
          const selfChk = chks.find((chk) => chk && typeof chk.getAttribute === 'function' && chk.getAttribute('data-arch-know') === selfId);
          if (selfChk) selfChk.checked = true;
        }
      }
    }
    return true;
  }
  if (action === 'arch:rel_preset') {
    const box = panelEl && typeof panelEl.querySelector === 'function' ? panelEl.querySelector('[data-arch-rel-box]') : null;
    if (!box) return true;
    const abInp = box.querySelector('[data-arch-rel="ab"]');
    const baInp = box.querySelector('[data-arch-rel="ba"]');
    if (abInp) abInp.value = el.getAttribute('data-ab') || '';
    if (baInp) baInp.value = el.getAttribute('data-ba') || '';
    const grp = el.getAttribute('data-group');
    if (grp && typeof box.setAttribute === 'function') box.setAttribute('data-rel-group', grp);
    return true;
  }
  if (action === 'arch:add_rel') {
    const id = el.getAttribute('data-id');
    const ent = state && state.entities && state.entities[id];
    const box = panelEl && typeof panelEl.querySelector === 'function' ? panelEl.querySelector('[data-arch-rel-box]') : null;
    if (!ent || !box) return true;
    const role = getEntityRole(state, ent);
    const targetId = String(box.querySelector('[data-arch-rel="target"]')?.value || '').trim();
    const ab = String(box.querySelector('[data-arch-rel="ab"]')?.value || '').trim();
    const ba = String(box.querySelector('[data-arch-rel="ba"]')?.value || '').trim();
    const isSecret = !!box.querySelector('[data-arch-rel="secret"]')?.checked;
    const groupAttr = (typeof box.getAttribute === 'function' && box.getAttribute('data-rel-group')) || '';
    if (!targetId || targetId === id) {
      modal.toast('请先选择一个有效的关系对象', 'warn');
      return true;
    }
    const targetEnt = state.entities && state.entities[targetId];
    const targetRole = targetId === USER_TOKEN ? 'character' : (targetEnt ? getEntityRole(state, targetEnt) : '');
    let relInput = null;
    if (role === 'faction') {
      if (targetRole === 'faction') {
        relInput = {
          fromId: id,
          toId: targetId,
          labelAB: (ab || ba) ? ab : '盟友',
          labelBA: (ab || ba) ? ba : '盟友',
          group: groupAttr || '组织',
          visibility: isSecret ? 'secret' : 'public',
        };
      } else {
        relInput = {
          fromId: targetId,
          toId: id,
          labelAB: ab || '成员',
          labelBA: ba || '所属势力',
          group: groupAttr || '归属',
          visibility: isSecret ? 'secret' : 'public',
        };
      }
    } else {
      const isFacTarget = targetRole === 'faction';
      const finalAB = isFacTarget ? (ab || '成员') : ab;
      const finalBA = isFacTarget ? (ba || '所属势力') : ba;
      if (!finalAB && !finalBA) {
        modal.toast('请填写关系称谓或点击快捷标签', 'warn');
        return true;
      }
      relInput = {
        fromId: id,
        toId: targetId,
        labelAB: finalAB,
        labelBA: finalBA,
        group: groupAttr || (isFacTarget ? '归属' : '社会'),
        visibility: isSecret ? 'secret' : 'public',
      };
    }
    const flushed = flushUnsavedEditorChanges(panelEl, state, actions, id);
    actions.addRelationManual(relInput);
    modal.toast(flushed ? '关系已添加（条目修改已自动保存）' : '关系已添加', 'info');
    return true;
  }
  if (action === 'arch:set_item_owner') {
    const id = el.getAttribute('data-id');
    const box = panelEl && typeof panelEl.querySelector === 'function' ? panelEl.querySelector('[data-arch-rel-box]') : null;
    if (!id || !box) return true;
    const ownerId = String(box.querySelector('[data-arch-rel="target"]')?.value || '').trim();
    const note = String(box.querySelector('[data-arch-rel="ab"]')?.value || '').trim();
    const isSecret = !!box.querySelector('[data-arch-rel="secret"]')?.checked;
    const flushed = flushUnsavedEditorChanges(panelEl, state, actions, id);
    if (!ownerId || ownerId === '__UNOWNED__') {
      if (typeof actions.clearItemOwner === 'function') actions.clearItemOwner(id);
      modal.toast(flushed ? '已设为无主（条目修改已自动保存）' : '已设为无主', 'info');
      return true;
    }
    if (typeof actions.setItemOwnerManual === 'function') {
      actions.setItemOwnerManual({
        itemId: id,
        ownerId,
        labelAB: note || '归属',
        labelBA: '持有',
        visibility: isSecret ? 'secret' : 'public',
      });
    } else {
      actions.addRelationManual({
        fromId: id,
        toId: ownerId,
        labelAB: note || '归属',
        labelBA: '持有',
        group: '归属',
        visibility: isSecret ? 'secret' : 'public',
      });
    }
    modal.toast(flushed ? '归属已更新（条目修改已自动保存）' : '归属已更新', 'info');
    return true;
  }
  if (action === 'arch:edit_rel') {
    const relId = el.getAttribute('data-id');
    const selfId = el.getAttribute('data-self') || '';
    const rel = relId && state && state.relations && state.relations[relId];
    if (!rel) return true;
    if (typeof modal.promptEditRelation === 'function') {
      const res = await modal.promptEditRelation({ state, relation: rel, selfId });
      if (res && typeof actions.updateRelationManual === 'function') {
        const flushed = flushUnsavedEditorChanges(panelEl, state, actions, selfId);
        const ok = actions.updateRelationManual(relId, res);
        if (ok !== false) modal.toast(flushed ? '关系已更新（条目修改已自动保存）' : '关系已更新', 'info');
      }
    }
    return true;
  }
  if (action === 'arch:del_rel') {
    const relId = el.getAttribute('data-id');
    if (relId) {
      flushUnsavedEditorChanges(panelEl, state, actions);
      actions.deleteRelationManual(relId);
      modal.toast('已移除关系', 'info');
    }
    return true;
  }
  if (action === 'arch:open_graph') {
    const nextRole = el.getAttribute('data-role') || 'character';
    const nextId = el.getAttribute('data-id') || '';
    flushUnsavedEditorChanges(panelEl, state, actions, nextId);
    uiState.graphMode = nextRole;
    uiState.graphSelectedId = nextId;
    uiState.graphZoom = 1;
    uiState.graphPanX = 0;
    uiState.graphPanY = 0;
    uiState.tab = 'graph';
    viewCtx.rerender();
    return true;
  }
  if (action === 'arch:new_cat') {
    if (!viewCtx.editingTemplate && viewCtx.chatReady === false) {
      modal.toast('当前尚未打开聊天；如需提前搭建设定，请前往「模板库」新建或选择模板编辑', 'warn', 4200);
      return true;
    }
    const name = await modal.promptInput({ title: '新建自定义分类', placeholder: '如：功法秘籍 / 特殊事件' });
    if (name && name.trim()) actions.addCategory(name.trim());
    return true;
  }
  if (action === 'arch:del_cat') {
    const id = el.getAttribute('data-id');
    const cat = (state.categories || []).find((c) => c.id === id);
    if (!cat || cat.fixed) return true;
    const ok = await modal.confirm({
      title: `删除分类「${cat.name}」`,
      message: '该分类下的已有条目会自动移至「其他」，不会丢失。',
      confirmText: '确认删除',
      danger: true,
    });
    if (ok && typeof actions.deleteCategoryManual === 'function') {
      actions.deleteCategoryManual(id);
      if (uiState.archiveCatId === id) uiState.archiveCatId = 'all';
      viewCtx.rerender();
    }
    return true;
  }
  if (action === 'arch:new_entity') {
    const editingTemplate = viewCtx.editingTemplate || null;
    const canSave = Boolean(editingTemplate || viewCtx.chatReady !== false);
    if (!canSave) {
      modal.toast('当前尚未打开聊天；如需提前搭建设定，请前往「模板库」新建或选择模板编辑', 'warn', 4200);
      return true;
    }
    const defaultCatId = uiState.archiveCatId && uiState.archiveCatId !== 'all' ? uiState.archiveCatId : 'cat_char';
    const result = await modal.promptNewEntity({
      categories: (state && state.categories) || [],
      defaultCatId,
      state,
      editingTemplateName: editingTemplate ? editingTemplate.name : '',
      canSave,
    });
    if (!result || !result.name) return true;
    flushUnsavedEditorChanges(panelEl, state, actions);
    const payload = {
      name: result.name,
      catId: result.catId || defaultCatId,
      summary: result.summary || '',
    };
    if (Array.isArray(result.relations) && result.relations.length > 0) {
      payload.relations = result.relations;
    }
    const created = actions.createEntityManual(payload);
    if (created) {
      if (uiState.archiveCatId && uiState.archiveCatId !== 'all' && uiState.archiveCatId !== created.catId) {
        uiState.archiveCatId = created.catId;
      }
      uiState.archiveFilter = 'all';
      uiState.archiveQuery = '';
      uiState.archiveSelectedId = created.id;
      viewCtx.rerender();
    }
    return true;
  }
  if (action === 'arch:save') {
    const id = el.getAttribute('data-id');
    const read = readEditorForm(panelEl, id);
    if (!read) return true;
    if (!read.nameVal) {
      modal.toast('条目名称不能为空', 'warn');
      if (read.nameEl && typeof read.nameEl.focus === 'function') read.nameEl.focus();
      return true;
    }
    actions.saveEntityManual(id, read.payload);
    modal.toast('已保存', 'info');
    return true;
  }
  if (action === 'arch:delete') {
    const id = el.getAttribute('data-id');
    const ent = state.entities[id];
    if (!ent) return true;
    const ok = await modal.confirm({
      title: `删除「${ent.name}」`,
      message: '将移入回收站并清除相关连线，随时可在历史回溯的快照中恢复。',
      confirmText: '移入回收站',
      danger: true,
    });
    if (ok) {
      actions.deleteEntityManual(id);
      uiState.archiveSelectedId = '';
      viewCtx.rerender();
    }
    return true;
  }
  if (action === 'arch:add_secret') {
    const id = el.getAttribute('data-id');
    if (typeof modal.promptSecret === 'function') {
      const res = await modal.promptSecret({ state, ownerEntityId: id });
      if (res && res.text) {
        const flushed = flushUnsavedEditorChanges(panelEl, state, actions, id);
        actions.addEntitySecret(id, res.text, res.knownBy || []);
        if (flushed) modal.toast('秘密已添加（条目修改已自动保存）', 'info');
      }
    } else {
      const text = await modal.promptInput({ title: '添加隐秘设定', placeholder: '秘密内容', multiline: true });
      if (!text || !text.trim()) return true;
      const flushed = flushUnsavedEditorChanges(panelEl, state, actions, id);
      actions.addEntitySecret(id, text.trim(), []);
      if (flushed) modal.toast('秘密已添加（条目修改已自动保存）', 'info');
    }
    return true;
  }
  if (action === 'arch:edit_secret') {
    const id = el.getAttribute('data-id');
    const idx = Number(el.getAttribute('data-idx'));
    const ent = state && state.entities && state.entities[id];
    const sec = ent && ent.canon && Array.isArray(ent.canon.secrets) ? ent.canon.secrets[idx] : null;
    if (!sec) return true;
    if (typeof modal.promptSecret === 'function') {
      const res = await modal.promptSecret({ state, ownerEntityId: id, initial: sec });
      if (res && res.text && typeof actions.updateEntitySecret === 'function') {
        const flushed = flushUnsavedEditorChanges(panelEl, state, actions, id);
        actions.updateEntitySecret(id, idx, res.text, res.knownBy || []);
        modal.toast(flushed ? '秘密已更新（条目修改已自动保存）' : '秘密已更新', 'info');
      }
    }
    return true;
  }
  if (action === 'arch:del_secret') {
    const id = el.getAttribute('data-id');
    const idx = Number(el.getAttribute('data-idx'));
    flushUnsavedEditorChanges(panelEl, state, actions, id);
    actions.deleteEntitySecret(id, idx);
    return true;
  }
  return false;
}
