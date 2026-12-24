/* ============================================================
 * 世界基底（自动）v4.0 · 视图②：世界档案与动静双区编辑器
 * ============================================================ */
import { escapeHtml, truncate } from '../dom.js';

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

export function render(viewCtx) {
  const { state, opsLog, uiState } = viewCtx;
  const cats = (state && state.categories) || [];
  const activeCatId = uiState.archiveCatId || 'all';
  const filter = uiState.archiveFilter || 'all';
  const query = uiState.archiveQuery || '';
  const allEntities = Object.values((state && state.entities) || {});

  const filtered = allEntities.filter((e) => {
    if (activeCatId !== 'all' && e.catId !== activeCatId) return false;
    return matchesFilter(e, filter, query);
  });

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
  ].join('');

  const listHtml = filtered.length
    ? filtered.map((e) => `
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
      </button>`).join('')
    : '<div class="wb4-empty">当前筛选下无匹配条目</div>';

  let editorHtml = '<div class="wb4-card"><div class="wb4-empty">请选择或新建一个条目进行编辑。</div></div>';
  if (selected) {
    const schemaFields = (state && Array.isArray(state.stateFieldsSchema) ? state.stateFieldsSchema : []);
    const fieldInputs = schemaFields.map((fd) => {
      const val = (selected.state && selected.state.fields && selected.state.fields[fd.key]) || '';
      return `<div class="wb4-field"><label>${escapeHtml(fd.label)}</label><input class="wb4-input" data-arch-sf="${escapeHtml(fd.key)}" value="${escapeHtml(val)}" placeholder="${escapeHtml(fd.placeholder || '')}" /></div>`;
    }).join('');
    const catOpts = cats
      .map((c) => `<option value="${escapeHtml(c.id)}" ${selected.catId === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`)
      .join('');
    const historyRows = ((opsLog && opsLog.audit) || [])
      .filter((a) => Array.isArray(a.summaries) && a.summaries.some((s) => s.includes(selected.name)))
      .slice(-6)
      .reverse()
      .map((a) => `<div class="wb4-sub">· #${escapeHtml(a.floorIndex)} ${escapeHtml(a.summaries.join('；'))}</div>`)
      .join('');

    const secretsHtml = (selected.canon && Array.isArray(selected.canon.secrets) ? selected.canon.secrets : [])
      .map((sec, idx) => `<div class="wb4-row" style="justify-content:space-between;padding:4px 0;border-bottom:1px solid var(--wb4-border);">
        <span class="wb4-sub">🤫 ${escapeHtml(sec.text)} <span class="wb4-badge">知情: ${escapeHtml((sec.knownBy || []).join(', ') || '无人')}</span></span>
        <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-danger" data-wb4-action="arch:del_secret" data-id="${escapeHtml(selected.id)}" data-idx="${idx}">删</button>
      </div>`)
      .join('');

    editorHtml = `
      <div class="wb4-card" data-arch-editor="${escapeHtml(selected.id)}">
        <div class="wb4-card-head">
          <div class="wb4-card-info">
            <h3 class="wb4-card-title">${escapeHtml(selected.name)}</h3>
            <div class="wb4-sub">一句话名片：${escapeHtml((selected.lod && selected.lod.l0) || '未填写')}</div>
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
          <label class="wb4-row" style="gap:6px;font-size:12px;"><input type="checkbox" data-arch="enabled" ${selected.flags.enabled ? 'checked' : ''} />启用</label>
          <label class="wb4-row" style="gap:6px;font-size:12px;"><input type="checkbox" data-arch="locked" ${selected.flags.locked ? 'checked' : ''} />🔒锁定</label>
          <label class="wb4-row" style="gap:6px;font-size:12px;"><input type="checkbox" data-arch="alwaysOn" ${selected.flags.alwaysOn ? 'checked' : ''} />始终带入</label>
          <select class="wb4-select wb4-select-inline" data-arch="visibility">
            <option value="public" ${selected.visibility === 'public' ? 'selected' : ''}>公开</option>
            <option value="secret" ${selected.visibility === 'secret' ? 'selected' : ''}>🤫 秘密</option>
          </select>
          <select class="wb4-select wb4-select-inline" data-arch="pinMode">
            <option value="none" ${selected.flags.pinMode === 'none' ? 'selected' : ''}>自动按需带入</option>
            <option value="next" ${selected.flags.pinMode === 'next' ? 'selected' : ''}>下轮详细带入</option>
            <option value="always" ${selected.flags.pinMode === 'always' ? 'selected' : ''}>始终详细带入</option>
          </select>
        </div>
        <div class="wb4-field"><label>秘密知情者（逗号分隔名字或编号，玩家填 __USER__）</label><input class="wb4-input" data-arch="knownBy" value="${escapeHtml((selected.knownBy || []).join(', '))}" /></div>
        <hr style="border:0;border-top:1px solid var(--wb4-border);margin:10px 0;" />
        <h4 class="wb4-card-title" style="font-size:13px;margin-bottom:6px;">基础设定（长期稳定）</h4>
        <div class="wb4-field"><textarea class="wb4-textarea" data-arch="summary">${escapeHtml((selected.canon && selected.canon.summary) || '')}</textarea></div>
        <div class="wb4-row" style="justify-content:space-between;margin-bottom:6px;"><span class="wb4-sub">隐秘设定条目</span><button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="arch:add_secret" data-id="${escapeHtml(selected.id)}">+ 添加秘密</button></div>
        ${secretsHtml || '<div class="wb4-empty-inline">无独立秘密条目</div>'}
        <hr style="border:0;border-top:1px solid var(--wb4-border);margin:10px 0;" />
        <h4 class="wb4-card-title" style="font-size:13px;margin-bottom:6px;">当前状态（随剧情变化）</h4>
        <div class="wb4-grid-2">
          <div class="wb4-field"><label>所在位置</label><input class="wb4-input" data-arch="locationText" value="${escapeHtml((selected.state && selected.state.locationText) || '')}" /></div>
          <div class="wb4-field"><label>随身携带（逗号分隔）</label><input class="wb4-input" data-arch="inventory" value="${escapeHtml(((selected.state && selected.state.inventory) || []).join(', '))}" /></div>
        </div>
        <div class="wb4-field"><label>当前状态简述</label><input class="wb4-input" data-arch="statusText" value="${escapeHtml((selected.state && selected.state.statusText) || '')}" /></div>
        <div class="wb4-grid-2">${fieldInputs}</div>
        <hr style="border:0;border-top:1px solid var(--wb4-border);margin:10px 0;" />
        <h4 class="wb4-card-title" style="font-size:13px;margin-bottom:6px;">检索词与简略展示</h4>
        <div class="wb4-grid-2">
          <div class="wb4-field"><label>别名（逗号分隔）</label><input class="wb4-input" data-arch="aliases" value="${escapeHtml((selected.aliases || []).join(', '))}" /></div>
          <div class="wb4-field"><label>标签（逗号分隔）</label><input class="wb4-input" data-arch="tags" value="${escapeHtml((selected.tags || []).join(', '))}" /></div>
        </div>
        <div class="wb4-grid-2">
          <div class="wb4-field"><label>一句话名片</label><input class="wb4-input" data-arch="l0" value="${escapeHtml((selected.lod && selected.lod.l0) || '')}" /></div>
          <div class="wb4-field"><label>简短摘要</label><input class="wb4-input" data-arch="l1" value="${escapeHtml((selected.lod && selected.lod.l1) || '')}" /></div>
        </div>
        ${historyRows ? `<hr style="border:0;border-top:1px solid var(--wb4-border);margin:10px 0;" /><div class="wb4-card-title" style="font-size:12px;">最近变更记录</div>${historyRows}` : ''}
      </div>`;
  }

  return `
    <div class="wb4-card" style="padding:10px 12px;">
      <div class="wb4-row" style="justify-content:space-between;">
        <div class="wb4-row" style="flex:1 1 240px;">
          <input class="wb4-input wb4-search-input" data-wb4-input="arch:query" value="${escapeHtml(query)}" placeholder="搜索名称 / 别名 / 标签 / 正文…" />
          ${[['all', '全部'], ['locked', '锁定'], ['secret', '秘密'], ['ai', 'AI新建'], ['alwaysOn', '常驻']]
            .map(([k, label]) => `<button type="button" class="wb4-btn wb4-btn-sm ${filter === k ? 'active' : ''}" data-wb4-action="arch:filter" data-val="${k}">${label}</button>`)
            .join('')}
        </div>
        <div class="wb4-row">
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="nav:templates">📦 模板</button>
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="arch:new_cat">+ 分类</button>
          <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="arch:new_entity">+ 新建条目</button>
        </div>
      </div>
    </div>
    <div class="wb4-archive-layout">
      <div class="wb4-card wb4-cat-rail" style="padding:8px;">${catListHtml}</div>
      <div class="wb4-card wb4-entity-list" style="padding:8px;">${listHtml}</div>
      <div>${editorHtml}</div>
    </div>`;
}

function splitCsv(s) {
  return String(s || '').split(/[,，、]/).map((x) => x.trim()).filter(Boolean);
}

export async function handleAction(action, el, viewCtx) {
  const { state, actions, modal, uiState, panelEl } = viewCtx;
  if (action === 'arch:cat') {
    uiState.archiveCatId = el.getAttribute('data-id') || 'all';
    viewCtx.rerender();
    return true;
  }
  if (action === 'arch:filter') {
    uiState.archiveFilter = el.getAttribute('data-val') || 'all';
    viewCtx.rerender();
    return true;
  }
  if (action === 'arch:select') {
    uiState.archiveSelectedId = el.getAttribute('data-id') || '';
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
      editingTemplateName: editingTemplate ? editingTemplate.name : '',
      canSave,
    });
    if (!result || !result.name) return true;
    const created = actions.createEntityManual({
      name: result.name,
      catId: result.catId || defaultCatId,
      summary: result.summary || '',
    });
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
    const form = panelEl && panelEl.querySelector(`[data-arch-editor="${id}"]`);
    if (!form) return true;
    const q = (k) => form.querySelector(`[data-arch="${k}"]`);
    const fields = {};
    for (const inp of form.querySelectorAll('[data-arch-sf]')) {
      fields[inp.getAttribute('data-arch-sf')] = inp.value.trim();
    }
    actions.saveEntityManual(id, {
      name: q('name')?.value || '',
      catId: q('catId')?.value || 'cat_other',
      summary: q('summary')?.value || '',
      aliases: splitCsv(q('aliases')?.value),
      tags: splitCsv(q('tags')?.value),
      visibility: q('visibility')?.value === 'secret' ? 'secret' : 'public',
      knownBy: splitCsv(q('knownBy')?.value),
      lod: { l0: q('l0')?.value || '', l1: q('l1')?.value || '' },
      state: {
        locationText: q('locationText')?.value || '',
        statusText: q('statusText')?.value || '',
        inventory: splitCsv(q('inventory')?.value),
        fields,
      },
      flags: {
        enabled: !!q('enabled')?.checked,
        locked: !!q('locked')?.checked,
        alwaysOn: !!q('alwaysOn')?.checked,
        pinMode: q('pinMode')?.value || 'none',
      },
    });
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
    const text = await modal.promptInput({ title: '添加隐秘设定', placeholder: '秘密内容', multiline: true });
    if (!text || !text.trim()) return true;
    const knownRaw = await modal.promptInput({ title: '知情者（逗号分隔名字或编号，玩家填 __USER__）', value: '__USER__' });
    actions.addEntitySecret(id, text.trim(), splitCsv(knownRaw));
    return true;
  }
  if (action === 'arch:del_secret') {
    const id = el.getAttribute('data-id');
    const idx = Number(el.getAttribute('data-idx'));
    actions.deleteEntitySecret(id, idx);
    return true;
  }
  return false;
}
