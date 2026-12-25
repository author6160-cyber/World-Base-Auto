/* ============================================================
 * 世界基底（自动）v4.2 · 视图：全局模板库与人物（Persona）自动挂载
 * ------------------------------------------------------------
 * - 基础世界模板：整套世界设定，支持提前新建/进入独立「模板编辑模式」、
 *   挂载到酒馆「用户设定管理」中的任意人物（新聊天/空聊天自动带入）、
 *   设为全局默认、套用到当前聊天（自动先存快照）、用当前聊天更新、改名、删除。
 * - 条目片段库：若干条目及两端关系的局部片段，只合并追加、不覆盖已有条目。
 * - 整库导出/导入 JSON（仅支持 v4 格式）。
 * ============================================================ */
import { escapeHtml, truncate } from '../dom.js';

function countEntities(st) {
  return st && st.entities ? Object.keys(st.entities).length : 0;
}

function countRelations(st) {
  return st && st.relations ? Object.keys(st.relations).length : 0;
}

function encodePersonaValue(p) {
  if (!p) return '';
  return `${encodeURIComponent(p.avatar || '')}|${encodeURIComponent(p.name || '')}`;
}

function decodePersonaValue(raw) {
  const s = String(raw || '');
  if (!s) return null;
  const idx = s.indexOf('|');
  if (idx < 0) return { avatar: '', name: s };
  try {
    return {
      avatar: decodeURIComponent(s.slice(0, idx)),
      name: decodeURIComponent(s.slice(idx + 1)),
    };
  } catch (e) {
    return null;
  }
}

function personaMatches(a, b) {
  if (!a || !b) return false;
  if (a.name && b.name && a.name === b.name) return true;
  if (a.avatar && b.avatar && a.avatar === b.avatar) return true;
  return false;
}

function formatUpdatedAt(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 16);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function renderPickerCard(state, uiState) {
  if (!uiState || !uiState.tplPickerOpen) return '';
  const kind = uiState.tplPickerKind === 'snippet' ? 'snippet' : 'full';
  const draftName = String(uiState.tplPickerName || '');
  const checkedSet = new Set(Array.isArray(uiState.tplPickerChecked) ? uiState.tplPickerChecked : []);
  const cats = (state && Array.isArray(state.categories)) ? state.categories : [];
  const allEntities = Object.values((state && state.entities) || {});

  const groupsHtml = cats.map((cat) => {
    const items = allEntities.filter((e) => e.catId === cat.id);
    if (!items.length) return '';
    return `<div class="wb4-tpl-pick-group">
      <div class="wb4-tpl-pick-cat">${escapeHtml(cat.name)} (${items.length})</div>
      <div class="wb4-tpl-pick-grid">
        ${items.map((e) => `
          <label class="wb4-tpl-pick-item">
            <input type="checkbox" data-tpl-pick="${escapeHtml(e.id)}" ${checkedSet.has(e.id) ? 'checked' : ''} />
            <span>${escapeHtml(e.name)}</span>
          </label>`).join('')}
      </div>
    </div>`;
  }).filter(Boolean).join('');

  return `
    <div class="wb4-card wb4-tpl-picker-card" data-tpl-picker>
      <div class="wb4-card-head">
        <div class="wb4-card-info">
          <h3 class="wb4-card-title">勾选条目保存为${kind === 'snippet' ? '条目片段' : '世界模板'}</h3>
          <div class="wb4-sub">两端都被勾中的关系（含与你本人的关系）会自动带上；不会影响当前聊天的设定。</div>
        </div>
        <div class="wb4-card-acts">
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="tpl:picker_close">取消</button>
        </div>
      </div>
      <div class="wb4-grid-2">
        <div class="wb4-field">
          <label>名称</label>
          <input class="wb4-input" data-tpl-pick-name value="${escapeHtml(draftName)}" placeholder="例如：校园日常开局 / 药铺伙计三人组" />
        </div>
        <div class="wb4-field">
          <label>保存类型</label>
          <select class="wb4-select" data-tpl-pick-kind data-wb4-change="tpl:picker_kind">
            <option value="full" ${kind === 'full' ? 'selected' : ''}>保存为世界模板（开局整套带入）</option>
            <option value="snippet" ${kind === 'snippet' ? 'selected' : ''}>保存为条目片段（随时合并追加）</option>
          </select>
        </div>
      </div>
      <div class="wb4-row" style="margin-bottom:8px;">
        <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="tpl:pick_all">全选</button>
        <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="tpl:pick_none">全不选</button>
      </div>
      <div class="wb4-tpl-pick-list" data-wb4-scroll-key="tpl-pick-list">
        ${groupsHtml || '<div class="wb4-empty-inline">当前暂无可勾选的条目，请先在「世界档案」中添加或直接新建空白模板。</div>'}
      </div>
      <div class="wb4-row" style="margin-top:10px;justify-content:flex-end;">
        <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="tpl:picker_close">取消</button>
        <button type="button" class="wb4-btn wb4-btn-primary" data-wb4-action="tpl:picker_save">确认保存</button>
      </div>
    </div>`;
}

export function render(viewCtx) {
  const {
    state,
    templateLib,
    itemSnippetLib,
    hasGlobalStorage = true,
    currentPersona = null,
    stPersonas = [],
    tplUsed = null,
    chatNoAutoTpl = false,
    editingTemplate = null,
    uiState = {},
  } = viewCtx;

  if (!hasGlobalStorage) {
    return `
      <div class="wb4-card">
        <h3 class="wb4-card-title" style="margin-bottom:6px;">全局模板库暂不可用</h3>
        <div class="wb4-sub">当前宿主环境未开放全局扩展存储（accountStorage / extensionSettings 均不可用），暂时无法保存跨聊天模板与人物挂载。当前聊天内的设定不受影响，仍可在「设置」中使用导出 / 导入 JSON 备份。</div>
      </div>`;
  }

  const curP = currentPersona || { name: '', avatar: '', hasRegistry: false };
  const tpls = (templateLib && Array.isArray(templateLib.list)) ? templateLib.list : [];
  const defaultId = (templateLib && templateLib.defaultId) || '';
  const snips = (itemSnippetLib && Array.isArray(itemSnippetLib.list)) ? itemSnippetLib.list : [];
  const curEntitiesCount = countEntities(state);

  const curPersonaLabel = curP.name
    ? `${escapeHtml(curP.name)}${curP.hasRegistry ? '' : ' <span class="wb4-badge">仅按名字匹配</span>'}`
    : '未获取到当前人物';

  const statusHtml = `
    <div class="wb4-card">
      <div class="wb4-card-head">
        <div class="wb4-card-info">
          <h3 class="wb4-card-title">模板库与人物自动挂载</h3>
          <div class="wb4-sub">当前使用人物：<strong>${curPersonaLabel}</strong> · 当前聊天来源：${tplUsed && tplUsed.name ? `<strong>《${escapeHtml(tplUsed.name)}》</strong>` : '尚未套用模板'}</div>
        </div>
      </div>
      <div class="wb4-sub" style="margin-bottom:10px;">提前搭建好世界模板后，可在下方直接挂载到酒馆「用户设定管理」里的任意人物。新建或打开空聊天时自动带入副本（对话里的改动不会回写模板）。</div>
      <div class="wb4-row" style="margin-bottom:8px;">
        <button type="button" class="wb4-btn wb4-btn-primary" data-wb4-action="tpl:new_blank">+ 新建空白模板</button>
        <button type="button" class="wb4-btn" data-wb4-action="tpl:save_current">将当前世界存为模板 (${curEntitiesCount})</button>
        <button type="button" class="wb4-btn" data-wb4-action="tpl:open_picker">勾选条目保存</button>
      </div>
      <details class="wb4-details">
        <summary>导入导出与自动挂载设置</summary>
        <div class="wb4-row" style="margin-top:8px;">
          <button type="button" class="wb4-btn wb4-btn-sm ${chatNoAutoTpl ? 'wb4-btn-danger' : ''}" data-wb4-action="tpl:toggle_noauto">${chatNoAutoTpl ? '本聊天自动挂载：关' : '本聊天自动挂载：开'}</button>
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="tpl:export_all">导出模板库</button>
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="tpl:import_all">导入模板库</button>
        </div>
      </details>
    </div>`;

  const pickerHtml = renderPickerCard(state, uiState);

  const tplCardsHtml = tpls.length
    ? tpls.map((t) => {
      const isEditing = !!(editingTemplate && editingTemplate.id === t.id);
      const isDefault = defaultId === t.id;
      const entN = countEntities(t.state);
      const relN = countRelations(t.state);
      const boundCur = !!(t.persona && curP.name && personaMatches(t.persona, curP));

      const hasBoundInList = t.persona && stPersonas.some((p) => personaMatches(p, t.persona));
      const personaOpts = [
        `<option value="" ${!t.persona ? 'selected' : ''}>— 不挂载人物 —</option>`,
        ...stPersonas.map((p) => {
          const sel = personaMatches(p, t.persona) ? 'selected' : '';
          const suffix = p.isCurrent ? '（当前使用）' : (p.title ? ` · ${p.title}` : '');
          return `<option value="${escapeHtml(encodePersonaValue(p))}" ${sel}>${escapeHtml(p.name)}${escapeHtml(suffix)}</option>`;
        }),
        ...(t.persona && !hasBoundInList
          ? [`<option value="${escapeHtml(encodePersonaValue(t.persona))}" selected>${escapeHtml(t.persona.name || t.persona.avatar)}（未在当前列表中）</option>`]
          : []),
      ].join('');

      return `
        <div class="wb4-card wb4-tpl-card ${isEditing ? 'wb4-tpl-card-editing' : ''}">
          <div class="wb4-card-head">
            <div class="wb4-card-info">
              <div class="wb4-row">
                <strong style="font-size:15px;">${escapeHtml(t.name)}</strong>
                ${isEditing ? '<span class="wb4-badge wb4-badge-accent">正在编辑</span>' : ''}
                ${isDefault ? '<span class="wb4-badge wb4-badge-info">默认模板</span>' : ''}
                ${t.persona ? `<span class="wb4-badge wb4-badge-purple">已挂载：${escapeHtml(t.persona.name || t.persona.avatar)}</span>` : ''}
              </div>
              <div class="wb4-sub">${entN} 条目 · ${relN} 关系${t.updatedAt ? ` · 更新于 ${escapeHtml(formatUpdatedAt(t.updatedAt))}` : ''}</div>
              ${t.description ? `<div class="wb4-sub" style="margin-top:4px;">${escapeHtml(truncate(t.description, 120))}</div>` : ''}
            </div>
            <div class="wb4-card-acts">
              <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="tpl:edit" data-id="${escapeHtml(t.id)}">${isEditing ? '继续编辑' : '编辑内容'}</button>
              <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="tpl:apply" data-id="${escapeHtml(t.id)}">套用到当前聊天</button>
            </div>
          </div>

          <div class="wb4-tpl-bind-row">
            <label class="wb4-sub" style="white-space:nowrap;">挂载到人物</label>
            <select class="wb4-select wb4-tpl-bind-select" data-id="${escapeHtml(t.id)}" data-wb4-change="tpl:bind_select">${personaOpts}</select>
            ${curP.name
              ? (boundCur
                ? `<button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="tpl:unbind" data-id="${escapeHtml(t.id)}">解绑</button>`
                : `<button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="tpl:bind_current" data-id="${escapeHtml(t.id)}">绑定当前人物</button>`)
              : (t.persona ? `<button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="tpl:unbind" data-id="${escapeHtml(t.id)}">解绑</button>` : '')}
          </div>

          <details class="wb4-details" style="margin-top:8px;">
            <summary>更多操作</summary>
            <div class="wb4-row" style="margin-top:8px;">
              <button type="button" class="wb4-btn wb4-btn-sm ${isDefault ? 'active' : ''}" data-wb4-action="tpl:toggle_default" data-id="${escapeHtml(t.id)}">${isDefault ? '取消默认' : '设为默认'}</button>
              <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="tpl:update_from_current" data-id="${escapeHtml(t.id)}">用当前世界更新</button>
              <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="tpl:rename" data-id="${escapeHtml(t.id)}">改名</button>
              <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-danger" data-wb4-action="tpl:delete" data-id="${escapeHtml(t.id)}">删除</button>
            </div>
          </details>
        </div>`;
    }).join('')
    : '<div class="wb4-card"><div class="wb4-empty">还没有世界模板。点击上方「+ 新建空白模板」即可提前搭建世界设定，或把已有的聊天世界存为模板。</div></div>';

  const snipCardsHtml = snips.length
    ? snips.map((sn) => `
      <div class="wb4-list-item" style="cursor:default;">
        <div class="wb4-card-head" style="margin-bottom:0;">
          <div class="wb4-card-info">
            <div class="wb4-row">
              <strong>${escapeHtml(sn.name)}</strong>
              <span class="wb4-badge">${(sn.entities || []).length} 条目</span>
              ${(sn.relations || []).length ? `<span class="wb4-badge">${sn.relations.length} 关系</span>` : ''}
            </div>
            <div class="wb4-sub">包含：${escapeHtml(truncate((sn.entities || []).map((e) => e.name).join('、'), 80))}</div>
          </div>
          <div class="wb4-card-acts">
            <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="snip:apply" data-id="${escapeHtml(sn.id)}">合并到当前世界</button>
            <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="snip:rename" data-id="${escapeHtml(sn.id)}">改名</button>
            <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-danger" data-wb4-action="snip:delete" data-id="${escapeHtml(sn.id)}">删除</button>
          </div>
        </div>
      </div>`).join('')
    : '<div class="wb4-empty-inline">暂无条目片段。可通过上方「勾选条目保存」将常用角色、势力或器物存为可复用的片段。</div>';

  return `
    ${statusHtml}
    ${pickerHtml}
    <div style="margin-bottom:6px;">
      <h3 class="wb4-card-title" style="margin:6px 2px 8px;">世界模板库 (${tpls.length})</h3>
      ${tplCardsHtml}
    </div>
    <div class="wb4-card">
      <div class="wb4-card-head">
        <div class="wb4-card-info">
          <h3 class="wb4-card-title">条目片段库 (${snips.length})</h3>
          <div class="wb4-sub">局部追加进当前世界，同分类同名条目会自动跳过，不会覆盖已有设定。</div>
        </div>
      </div>
      ${snipCardsHtml}
    </div>`;
}

export async function handleAction(action, el, viewCtx) {
  const { actions, modal, uiState, panelEl, templateLib, itemSnippetLib, currentPersona } = viewCtx;
  const tplList = (templateLib && Array.isArray(templateLib.list)) ? templateLib.list : [];
  const snipList = (itemSnippetLib && Array.isArray(itemSnippetLib.list)) ? itemSnippetLib.list : [];

  if (action === 'tpl:toggle_noauto') {
    actions.toggleChatNoAutoTemplate();
    return true;
  }
  if (action === 'tpl:new_blank') {
    const name = await modal.promptInput({
      title: '新建空白世界模板',
      placeholder: '输入模板名称，例如：古代江湖 / 现代都市',
      confirmText: '创建并开始编辑',
    });
    if (!name || !name.trim()) return true;
    const created = actions.createBlankTemplate({ name: name.trim() });
    if (created) {
      uiState.tab = 'archive';
      uiState.archiveCatId = 'all';
      uiState.archiveSelectedId = '';
      viewCtx.rerender();
    }
    return true;
  }
  if (action === 'tpl:save_current') {
    const name = await modal.promptInput({
      title: '将当前世界存为模板',
      placeholder: '输入模板名称',
      confirmText: '保存模板',
    });
    if (!name || !name.trim()) return true;
    actions.saveCurrentAsTemplate({ name: name.trim() });
    return true;
  }
  if (action === 'tpl:open_picker') {
    uiState.tplPickerOpen = true;
    uiState.tplPickerKind = uiState.tplPickerKind || 'full';
    uiState.tplPickerName = '';
    uiState.tplPickerChecked = [];
    viewCtx.rerender();
    return true;
  }
  if (action === 'tpl:picker_close') {
    uiState.tplPickerOpen = false;
    uiState.tplPickerName = '';
    uiState.tplPickerChecked = [];
    viewCtx.rerender();
    return true;
  }
  if (action === 'tpl:picker_kind') {
    const root = panelEl && typeof panelEl.querySelector === 'function' ? panelEl.querySelector('[data-tpl-picker]') : null;
    if (root) {
      const nameInp = root.querySelector('[data-tpl-pick-name]');
      if (nameInp) uiState.tplPickerName = nameInp.value || '';
      const ids = [];
      if (typeof root.querySelectorAll === 'function') {
        for (const chk of root.querySelectorAll('[data-tpl-pick]')) {
          if (chk.checked) ids.push(chk.getAttribute('data-tpl-pick'));
        }
      }
      uiState.tplPickerChecked = ids;
    }
    uiState.tplPickerKind = el.value === 'snippet' ? 'snippet' : 'full';
    viewCtx.rerender();
    return true;
  }
  if (action === 'tpl:pick_all' || action === 'tpl:pick_none') {
    const on = action === 'tpl:pick_all';
    const root = panelEl && panelEl.querySelector('[data-tpl-picker]');
    if (root) {
      for (const chk of root.querySelectorAll('[data-tpl-pick]')) chk.checked = on;
    }
    return true;
  }
  if (action === 'tpl:picker_save') {
    const root = panelEl && panelEl.querySelector('[data-tpl-picker]');
    if (!root) return true;
    const nameInp = root.querySelector('[data-tpl-pick-name]');
    const kindSel = root.querySelector('[data-tpl-pick-kind]');
    const name = nameInp ? nameInp.value.trim() : '';
    if (!name) {
      modal.toast('请先填写名称', 'warn');
      return true;
    }
    const ids = [];
    for (const chk of root.querySelectorAll('[data-tpl-pick]')) {
      if (chk.checked) ids.push(chk.getAttribute('data-tpl-pick'));
    }
    if (!ids.length) {
      modal.toast('请至少勾选一条设定', 'warn');
      return true;
    }
    const kind = kindSel && kindSel.value === 'snippet' ? 'snippet' : 'full';
    const ok = kind === 'snippet'
      ? actions.saveItemSnippet({ name, entityIds: ids })
      : actions.saveCurrentAsTemplate({ name, entityIds: ids });
    if (ok) {
      uiState.tplPickerOpen = false;
      uiState.tplPickerName = '';
      uiState.tplPickerChecked = [];
      viewCtx.rerender();
    }
    return true;
  }
  if (action === 'tpl:edit') {
    const id = el.getAttribute('data-id');
    if (actions.enterTemplateEditMode(id)) {
      uiState.tab = 'archive';
      uiState.archiveCatId = 'all';
      uiState.archiveSelectedId = '';
      viewCtx.rerender();
    }
    return true;
  }
  if (action === 'tpl:apply') {
    const id = el.getAttribute('data-id');
    const tpl = tplList.find((t) => t.id === id);
    if (!tpl) return true;
    const ok = await modal.confirm({
      title: `套用模板《${tpl.name}》`,
      message: '会用这套模板的副本替换当前聊天的世界设定（原有设定会自动保存为安全快照，可随时在「待确认与回溯」中还原）。',
      confirmText: '确认套用',
    });
    if (ok) actions.applyTemplateToChat(id);
    return true;
  }
  if (action === 'tpl:bind_select') {
    const id = el.getAttribute('data-id');
    const ref = decodePersonaValue(el.value);
    if (!ref) actions.unbindTemplatePersona(id);
    else actions.bindTemplatePersona(id, ref);
    return true;
  }
  if (action === 'tpl:bind_current') {
    const id = el.getAttribute('data-id');
    if (currentPersona && currentPersona.name) {
      actions.bindTemplatePersona(id, { name: currentPersona.name, avatar: currentPersona.avatar || '' });
    } else {
      modal.toast('未获取到当前人物名称', 'warn');
    }
    return true;
  }
  if (action === 'tpl:unbind') {
    actions.unbindTemplatePersona(el.getAttribute('data-id'));
    return true;
  }
  if (action === 'tpl:toggle_default') {
    actions.setDefaultTemplate(el.getAttribute('data-id'));
    return true;
  }
  if (action === 'tpl:update_from_current') {
    const id = el.getAttribute('data-id');
    const tpl = tplList.find((t) => t.id === id);
    if (!tpl) return true;
    const ok = await modal.confirm({
      title: `更新模板《${tpl.name}》`,
      message: '会用当前聊天里的设定替换模板内容（模板名称和已挂载的人物保持不变）。',
      confirmText: '确认更新',
      danger: true,
    });
    if (ok) actions.updateTemplateFromCurrent(id);
    return true;
  }
  if (action === 'tpl:rename') {
    const id = el.getAttribute('data-id');
    const tpl = tplList.find((t) => t.id === id);
    if (!tpl) return true;
    const next = await modal.promptInput({ title: '重命名模板', value: tpl.name, confirmText: '保存' });
    if (next && next.trim()) actions.renameTemplate(id, next.trim());
    return true;
  }
  if (action === 'tpl:delete') {
    const id = el.getAttribute('data-id');
    const tpl = tplList.find((t) => t.id === id);
    if (!tpl) return true;
    const ok = await modal.confirm({
      title: `删除模板《${tpl.name}》`,
      message: '只删除全局模板，不会影响已经套用过它的聊天设定。',
      confirmText: '确认删除',
      danger: true,
    });
    if (ok) actions.deleteTemplate(id);
    return true;
  }
  if (action === 'tpl:export_all') {
    actions.exportTemplatesBundle();
    return true;
  }
  if (action === 'tpl:import_all') {
    const raw = await modal.promptInput({
      title: '导入模板库备份 JSON（或单个新版世界 JSON）',
      placeholder: '{"wb4TemplatesBundle":true,...}',
      multiline: true,
      confirmText: '导入并合并',
    });
    if (raw) actions.importTemplatesBundle(raw);
    return true;
  }
  if (action === 'snip:apply') {
    actions.applyItemSnippetToActive(el.getAttribute('data-id'));
    return true;
  }
  if (action === 'snip:rename') {
    const id = el.getAttribute('data-id');
    const sn = snipList.find((x) => x.id === id);
    if (!sn) return true;
    const next = await modal.promptInput({ title: '重命名条目片段', value: sn.name, confirmText: '保存' });
    if (next && next.trim()) actions.renameItemSnippet(id, next.trim());
    return true;
  }
  if (action === 'snip:delete') {
    const id = el.getAttribute('data-id');
    const sn = snipList.find((x) => x.id === id);
    if (!sn) return true;
    const ok = await modal.confirm({
      title: `删除片段《${sn.name}》`,
      message: '仅删除该条目片段，不会影响任何聊天设定。',
      confirmText: '确认删除',
      danger: true,
    });
    if (ok) actions.deleteItemSnippet(id);
    return true;
  }
  return false;
}
