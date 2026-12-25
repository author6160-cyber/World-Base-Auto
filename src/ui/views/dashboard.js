/* ============================================================
 * 世界基底（自动）v4.1 · 视图①：总览与快捷控制中心
 * ------------------------------------------------------------
 * 移动端首页高频聚合：当前场景、快捷导演指令/上帝模式、在场角色状态、
 * 待确认提醒、活跃伏笔与设定方向。
 * ============================================================ */
import { getRiskLabel } from '../../core/constants.js';
import { getEntityRole, resolvePendingTargetDisplay } from '../../core/schema.js';
import { getGodModeCooldownRemaining, isDirectorUsed, isOneShotAlive } from '../../director/director.js';
import { escapeHtml, truncate } from '../dom.js';
import * as archiveView from './archive.js';

const DIR_SCOPE_META = [
  ['character', '角色'],
  ['faction', '势力'],
  ['item', '器物'],
];

function renderIntegratedDirector(state, chatMessages, uiState) {
  const ds = (state && state.director) || { enabled: true, note: null, godMode: { on: false }, sceneOverrides: {} };
  if (ds.enabled === false) {
    return `<div class="wb4-card" data-dash-dir style="padding:10px 14px;">
      <div class="wb4-row" style="justify-content:space-between;">
        <span class="wb4-sub">导演功能已暂停（不会向对话发送导演指令或上帝模式提示）</span>
        <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="dir:toggle_master">重新开启</button>
      </div>
    </div>`;
  }

  const expanded = !!(uiState && uiState.dashDirectorExpanded);
  const alive = ds.note && isOneShotAlive(ds.note.at, chatMessages);
  const used = ds.note && isDirectorUsed(ds, chatMessages);
  const godCooling = getGodModeCooldownRemaining(ds, chatMessages);
  const godLabel = ds.godMode && ds.godMode.on
    ? '上帝模式：开'
    : (godCooling > 0 ? `上帝模式：收尾(${godCooling}轮)` : '上帝模式');
  const statusText = !ds.note
    ? '未设置'
    : (alive ? (used ? '已生效 · 可重新生成重试' : '待生效（下一轮生效）') : '已过期');

  let extraHtml = '';
  if (expanded) {
    const scope = DIR_SCOPE_META.some(([k]) => k === (uiState && uiState.directorScope)) ? uiState.directorScope : 'character';
    const allEntities = Object.values((state && state.entities) || {});
    const counts = {
      character: allEntities.filter((e) => getEntityRole(state, e) === 'character').length,
      faction: allEntities.filter((e) => getEntityRole(state, e) === 'faction').length,
      item: allEntities.filter((e) => getEntityRole(state, e) === 'item').length,
    };
    const ov = ds.sceneOverrides || {};
    const fpSet = new Set(ov.forcePresentIds || []);
    const faSet = new Set(ov.forceAbsentIds || []);
    const presentSet = new Set((state && state.scene && state.scene.presentEntityIds) || []);
    const scopedEntities = allEntities
      .filter((e) => getEntityRole(state, e) === scope)
      .sort((a, b) => {
        const ao = (fpSet.has(a.id) || faSet.has(a.id)) ? 1 : 0;
        const bo = (fpSet.has(b.id) || faSet.has(b.id)) ? 1 : 0;
        if (ao !== bo) return bo - ao;
        const ap = presentSet.has(a.id) ? 1 : 0;
        const bp = presentSet.has(b.id) ? 1 : 0;
        if (ap !== bp) return bp - ap;
        return a.name.localeCompare(b.name, 'zh-CN');
      });
    const scopeLabel = DIR_SCOPE_META.find(([k]) => k === scope)?.[1] || '角色';
    const ovRows = scopedEntities.map((e) => `
      <div class="wb4-row" style="justify-content:space-between;padding:5px 0;border-bottom:1px solid var(--wb4-border);">
        <span>${escapeHtml(e.name)}${presentSet.has(e.id) ? ' <span class="wb4-badge wb4-badge-accent">在场</span>' : ''}</span>
        <div class="wb4-row" style="gap:4px;">
          <button type="button" class="wb4-btn wb4-btn-sm ${fpSet.has(e.id) ? 'active' : ''}" data-wb4-action="dir:toggle_ov" data-kind="forcePresentIds" data-id="${escapeHtml(e.id)}">必出场</button>
          <button type="button" class="wb4-btn wb4-btn-sm ${faSet.has(e.id) ? 'wb4-btn-danger' : ''}" data-wb4-action="dir:toggle_ov" data-kind="forceAbsentIds" data-id="${escapeHtml(e.id)}">暂离</button>
        </div>
      </div>`).join('');
    const hasOv = fpSet.size > 0 || faSet.size > 0;

    extraHtml = `
      <div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--wb4-border);">
        <div class="wb4-row" style="justify-content:space-between;margin-bottom:8px;gap:6px;">
          <div class="wb4-row" style="gap:6px;">
            <span class="wb4-badge ${alive ? 'wb4-badge-accent' : ''}">${escapeHtml(statusText)}</span>
            <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="dash:dir_chip" data-text="让对方主动开口推进关键对话并给出明确反应">对话推进</button>
            <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="dash:dir_chip" data-text="本轮发生一个意外转折并揭示新线索">意外转折</button>
            <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="dash:dir_chip" data-text="本轮适当加快节奏，推动冲突升级">节奏加快</button>
          </div>
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="dir:toggle_master">暂停导演功能</button>
        </div>
        <details class="wb4-details" ${hasOv ? 'open' : ''}>
          <summary>本轮强制出场 / 暂离（可选）</summary>
          <div style="margin-top:8px;">
            <div class="wb4-row" style="justify-content:space-between;margin-bottom:8px;">
              <div class="wb4-row" style="gap:4px;">
                ${DIR_SCOPE_META.map(([k, lbl]) => `<button type="button" class="wb4-btn wb4-btn-sm ${scope === k ? 'active' : ''}" data-wb4-action="dir:scope" data-val="${k}">${lbl} (${counts[k]})</button>`).join('')}
              </div>
              ${hasOv ? '<button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="dir:clear_ov">全部复位</button>' : ''}
            </div>
            ${ovRows || `<div class="wb4-empty-inline">当前暂无「${scopeLabel}」条目可调整。</div>`}
          </div>
        </details>
      </div>`;
  }

  return `<div class="wb4-card" data-dash-dir>
    <div class="wb4-card-head">
      <div class="wb4-card-info">
        <h3 class="wb4-card-title">导演指令</h3>
        <div class="wb4-sub">写一句本轮希望发生的剧情，发送后自动生效。</div>
      </div>
      <div class="wb4-card-acts">
        <button type="button" class="wb4-btn wb4-btn-sm ${ds.godMode && ds.godMode.on ? 'active' : ''}" data-wb4-action="dash:toggle_god">${godLabel}</button>
        <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="dash:toggle_dir_more">${expanded ? '收起' : '展开更多'}</button>
      </div>
    </div>
    <div class="wb4-row" style="flex-wrap:nowrap;">
      <input class="wb4-input" style="flex:1 1 auto;min-width:0;" data-dash="dir_note" value="${escapeHtml((ds.note && ds.note.text) || '')}" placeholder="例：让对方主动提起那封旧信…" />
      ${ds.note ? '<button type="button" class="wb4-btn wb4-btn-sm wb4-btn-danger" data-wb4-action="dir:clear">取消</button>' : ''}
      <button type="button" class="wb4-btn wb4-btn-primary" data-wb4-action="dash:save_dir">下轮生效</button>
    </div>
    ${extraHtml}
  </div>`;
}

export function render(viewCtx) {
  const { state, opsLog, chatMessages, uiState } = viewCtx;
  const sc = (state && state.scene) || {};
  const entities = (state && state.entities) || {};
  const presentIds = Array.isArray(sc.presentEntityIds) ? sc.presentEntityIds : [];
  const presentEntities = presentIds.map((id) => entities[id]).filter(Boolean);
  const activeThreads = Object.values((state && state.threads) || {}).filter((t) => t && t.status === 'active').slice(0, 6);
  const activeGoals = Object.values((state && state.goals) || {}).filter((g) => g && g.on && !g.done).slice(0, 5);
  const allPending = (state && Array.isArray(state.pendingQueue) ? state.pendingQueue : []);
  const pending = allPending.slice(0, 4);
  const totalEntities = Object.keys(entities).length;
  const totalRels = Object.keys((state && state.relations) || {}).length;
  const totalEvents = (state && state.chronicle && state.chronicle.events ? state.chronicle.events.length : 0);
  const totalChapters = (state && state.chronicle && state.chronicle.chapters ? state.chronicle.chapters.length : 0);
  const patchCount = opsLog && opsLog.patchOrder ? opsLog.patchOrder.length : 0;
  const unsyncedCount = Number((viewCtx && viewCtx.unsyncedCount) || 0);
  const catchupBusy = !!(uiState && uiState.dashCatchupBusy);
  const unsyncedBadge = unsyncedCount > 0
    ? ` <span class="wb4-badge wb4-badge-warn" style="margin-left:6px;">${unsyncedCount} 层未整理</span>`
    : '';
  const statusSuffix = (allPending.length === 0 && unsyncedCount === 0) ? ' · 运行正常' : '';

  const fieldLabelMap = {};
  for (const fd of (state && Array.isArray(state.stateFieldsSchema) ? state.stateFieldsSchema : [])) {
    if (fd && fd.key) fieldLabelMap[fd.key] = fd.label || fd.key;
  }

  const failedFloors = Array.isArray(viewCtx && viewCtx.failedFloors) ? viewCtx.failedFloors : [];
  const dashErrHtml = (uiState && uiState.dashCatchupError)
    ? `<div class="wb4-inline-alert wb4-inline-alert-error" data-dash-error role="alert">
        <div class="wb4-inline-alert-text"><strong>整理失败：</strong>${escapeHtml(uiState.dashCatchupError)}</div>
        <div class="wb4-inline-alert-acts">
          ${unsyncedCount > 0 ? `<button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="dash:catchup" ${catchupBusy ? 'disabled' : ''}>重试</button>` : ''}
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="dash:clear_error">关闭</button>
        </div>
      </div>`
    : '';
  const failedFloorsHtml = failedFloors.length
    ? `<div class="wb4-inline-alert wb4-inline-alert-error" data-dash-floor-errors role="alert">
        <div class="wb4-inline-alert-text">
          <strong>最近有楼层整理失败：</strong>
          ${failedFloors.map((f) => `<div class="wb4-sub" style="margin-top:2px;">楼层 #${escapeHtml(f.floorIndex)}：${escapeHtml(truncate(f.error || f.refusalReason || '整理失败', 120))} <button type="button" class="wb4-btn wb4-btn-sm" style="margin-left:4px;padding:1px 6px;" data-wb4-action="review:retry_floor" data-fi="${escapeHtml(f.floorIndex)}">重试</button></div>`).join('')}
        </div>
      </div>`
    : '';

  const sceneHtml = `
    <div class="wb4-card">
      <div class="wb4-card-head">
        <div class="wb4-card-info">
          <h3 class="wb4-card-title">当前场景</h3>
          <div class="wb4-sub">已记录 ${patchCount} 轮剧情变更${statusSuffix}${unsyncedBadge}</div>
        </div>
        <div class="wb4-card-acts">
          ${unsyncedCount > 0 ? `<button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="dash:catchup" ${catchupBusy ? 'disabled' : ''}>${catchupBusy ? '补扫中…' : '补扫未整理楼层'}</button>` : ''}
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="dash:edit_scene">编辑场景</button>
        </div>
      </div>
      <div class="wb4-grid-3">
        <div><div class="wb4-sub">故事时间</div><strong>${escapeHtml(sc.inWorldTime || '未设定')}</strong></div>
        <div><div class="wb4-sub">所在地点</div><strong>${escapeHtml(sc.locationName || '未设定')}</strong></div>
        <div><div class="wb4-sub">世界规模</div><strong>${totalEntities} 条目 · ${totalRels} 关系 · ${totalChapters} 章/${totalEvents} 事</strong></div>
      </div>
      ${sc.atmosphere ? `<div class="wb4-sub" style="margin-top:8px;">当前局面：${escapeHtml(sc.atmosphere)}</div>` : ''}
      ${dashErrHtml}
      ${failedFloorsHtml}
    </div>`;

  const quickDirHtml = renderIntegratedDirector(state, chatMessages, uiState);

  const presentCards = presentEntities.length
    ? `<div class="wb4-grid-2">${presentEntities.map((ent) => {
        const fields = Object.entries((ent.state && ent.state.fields) || {})
          .filter(([, v]) => v)
          .slice(0, 4)
          .map(([k, v]) => `<span class="wb4-badge">${escapeHtml(fieldLabelMap[k] || k)}: ${escapeHtml(truncate(v, 18))}</span>`)
          .join(' ');
        const inv = ent.state && Array.isArray(ent.state.inventory) && ent.state.inventory.length
          ? `<div class="wb4-sub">携带：${escapeHtml(ent.state.inventory.slice(0, 6).join('、'))}</div>`
          : '';
        return `<div class="wb4-card" style="margin-bottom:0;background:var(--wb4-bg);">
          <div class="wb4-card-head">
            <div class="wb4-card-info">
              <div class="wb4-row">
                <strong>${escapeHtml(ent.name)}</strong>
                ${ent.flags && ent.flags.locked ? '<span class="wb4-badge wb4-badge-warn">🔒 锁定</span>' : ''}
                ${ent.visibility === 'secret' ? '<span class="wb4-badge wb4-badge-purple">🤫 秘密</span>' : ''}
              </div>
              <div class="wb4-sub">${escapeHtml((ent.state && ent.state.statusText) || '暂无实时状态')}</div>
            </div>
            <div class="wb4-card-acts">
              <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="dash:quick_status" data-id="${escapeHtml(ent.id)}">改状态</button>
              <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="dash:open_entity" data-id="${escapeHtml(ent.id)}">档案</button>
            </div>
          </div>
          ${fields ? `<div class="wb4-row">${fields}</div>` : ''}
          ${inv}
        </div>`;
      }).join('')}</div>`
    : '<div class="wb4-empty">当前尚无登记在场角色。可点击右上角「编辑场景」或等待后台自动记录。</div>';

  const pendingCardHtml = allPending.length
    ? `<div class="wb4-card">
        <div class="wb4-card-head">
          <div class="wb4-card-info"><h3 class="wb4-card-title">待确认提醒 (${allPending.length})</h3></div>
          <div class="wb4-card-acts"><button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="nav:review">全部待确认</button></div>
        </div>
        ${pending.map((p) => `
          <div class="wb4-list-item" style="cursor:default;">
            <div class="wb4-card-head" style="margin-bottom:4px;">
              <div class="wb4-card-info">
                <div class="wb4-row">
                  <span class="wb4-badge wb4-badge-danger">${escapeHtml(getRiskLabel(p.riskReason))}</span>
                  <strong>${escapeHtml(resolvePendingTargetDisplay(state, p))}</strong>
                </div>
                <div class="wb4-sub">${escapeHtml(truncate(p.note, 90))}</div>
              </div>
              <div class="wb4-card-acts">
                ${p.op
                  ? `<button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="review:accept" data-id="${escapeHtml(p.id)}">采纳</button>
                     <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-danger" data-wb4-action="review:reject" data-id="${escapeHtml(p.id)}">驳回</button>`
                  : `<button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="nav:review">去处理</button>
                     <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="review:reject" data-id="${escapeHtml(p.id)}">先不管</button>`}
              </div>
            </div>
          </div>`).join('')}
      </div>`
    : '';

  const threadHtml = activeThreads.length
    ? activeThreads.map((t) => `<div class="wb4-row" style="justify-content:space-between;padding:4px 0;border-bottom:1px solid var(--wb4-border);">
        <span>${t.visibility === 'secret' ? '🤫 ' : ''}${escapeHtml(t.title)}</span>
        <span class="wb4-badge wb4-badge-info">${escapeHtml(t.kind === 'foreshadow' ? '伏笔' : (t.kind === 'clue' ? '线索' : (t.kind === 'quest' ? '任务' : '谜团')))}</span>
      </div>`).join('')
    : '<div class="wb4-empty-inline">暂无活跃伏笔/任务</div>';

  const goalHtml = activeGoals.length
    ? `<div style="margin-top:8px;">${activeGoals.map((g) => `<div class="wb4-row" style="justify-content:space-between;padding:4px 0;border-bottom:1px solid var(--wb4-border);">
        <span>${escapeHtml(truncate(g.text, 44))}</span>
        <span class="wb4-badge">方向</span>
      </div>`).join('')}</div>`
    : '';

  const onboardingHtml = (totalEntities === 0 && !(viewCtx && viewCtx.editingTemplate))
    ? `<div class="wb4-card wb4-banner-soft">
        <div class="wb4-card-head" style="margin-bottom:0;">
          <div class="wb4-card-info">
            <h3 class="wb4-card-title">还没准备好开局设定？</h3>
            <div class="wb4-sub">可以先去「模板库」提前搭建世界并挂载到人物（新建空聊天自动带入），或用「AI 工坊」一键拆解角色卡。</div>
          </div>
          <div class="wb4-card-acts">
            <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="dash:new_entity">+ 新建条目</button>
            <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="nav:templates">打开模板库</button>
            <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="nav:workshop">开局一键拆解</button>
          </div>
        </div>
      </div>`
    : '';

  const threadsCard = `<div class="wb4-card">
      <div class="wb4-card-head">
        <div class="wb4-card-info"><h3 class="wb4-card-title">${activeGoals.length ? '活跃伏笔与设定方向' : '活跃伏笔与线索'}</h3></div>
        <div class="wb4-card-acts"><button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="nav:chronicle">查看全部</button></div>
      </div>
      ${threadHtml}
      ${goalHtml}
    </div>`;

  return `
    ${sceneHtml}
    ${onboardingHtml}
    ${quickDirHtml}
    <div class="wb4-card">
      <div class="wb4-card-head">
        <div class="wb4-card-info"><h3 class="wb4-card-title">在场角色状态 (${presentEntities.length})</h3></div>
        <div class="wb4-card-acts">
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="nav:graph">关系图谱</button>
        </div>
      </div>
      ${presentCards}
    </div>
    ${pendingCardHtml ? `<div class="wb4-grid-2">${pendingCardHtml}${threadsCard}</div>` : threadsCard}`;
}

export async function handleAction(action, el, viewCtx) {
  const { state, actions, modal, uiState, panelEl } = viewCtx;
  if (action === 'dash:toggle_dir_more') {
    uiState.dashDirectorExpanded = !uiState.dashDirectorExpanded;
    viewCtx.rerender();
    return true;
  }
  if (action === 'dash:dir_chip') {
    const inp = panelEl && panelEl.querySelector('[data-dash="dir_note"]');
    const chipText = String(el.getAttribute('data-text') || '').trim();
    if (inp && chipText) {
      const cur = String(inp.value || '').trim();
      if (!cur) inp.value = chipText;
      else if (!cur.includes(chipText)) inp.value = `${cur}；${chipText}`;
      if (modal && typeof modal.toast === 'function') {
        modal.toast('已填入草稿，点击「下轮生效」生效', 'info');
      }
    }
    return true;
  }
  if (action === 'dash:clear_error') {
    uiState.dashCatchupError = '';
    viewCtx.rerender();
    return true;
  }
  if (action === 'dash:catchup') {
    if (uiState.dashCatchupBusy) return true;
    uiState.dashCatchupBusy = true;
    uiState.dashCatchupError = '';
    viewCtx.rerender();
    try {
      if (actions && typeof actions.catchUpUnsynced === 'function') {
        const res = await actions.catchUpUnsynced();
        if (res && Number(res.failCount || 0) > 0) {
          uiState.dashCatchupError = res.firstError
            ? `有 ${res.failCount} 层整理失败：${res.firstError}`
            : `有 ${res.failCount} 层整理失败，可在下方重试。`;
        }
      }
    } catch (err) {
      uiState.dashCatchupError = `补扫异常：${(err && err.message) || err}`;
      if (modal && typeof modal.toast === 'function') modal.toast(uiState.dashCatchupError, 'error');
    } finally {
      uiState.dashCatchupBusy = false;
      viewCtx.rerender();
    }
    return true;
  }
  if (action === 'dash:open_entity') {
    uiState.archiveSelectedId = el.getAttribute('data-id') || '';
    uiState.tab = 'archive';
    viewCtx.rerender();
    return true;
  }
  if (action === 'dash:new_entity') {
    const nextCtx = {
      ...viewCtx,
      rerender: () => {
        if (uiState.archiveSelectedId) uiState.tab = 'archive';
        viewCtx.rerender();
      },
    };
    await archiveView.handleAction('arch:new_entity', el, nextCtx);
    return true;
  }
  if (action === 'dash:save_dir') {
    const inp = panelEl && panelEl.querySelector('[data-dash="dir_note"]');
    const text = inp ? inp.value.trim() : '';
    if (!text) {
      actions.clearDirectorNote();
      modal.toast('已清空导演指令', 'info');
    } else {
      actions.setDirectorNote(text);
    }
    return true;
  }
  if (action === 'dash:toggle_god') {
    actions.toggleGodMode();
    return true;
  }
  if (action === 'dash:quick_status') {
    const id = el.getAttribute('data-id');
    const ent = state.entities[id];
    if (!ent) return true;
    const next = await modal.promptInput({
      title: `更新「${ent.name}」当前状态`,
      value: (ent.state && ent.state.statusText) || '',
      placeholder: '如：右臂擦伤、神情紧绷',
    });
    if (next !== null) actions.updateEntityStatus(id, next);
    return true;
  }
  if (action === 'dash:edit_scene') {
    if (typeof modal.promptSceneEditor === 'function') {
      const res = await modal.promptSceneEditor({ scene: state.scene || {}, state });
      if (res) actions.updateScene(res);
    } else {
      const loc = await modal.promptInput({
        title: '修改当前场景地点',
        value: (state.scene && state.scene.locationName) || '',
        placeholder: '如：城南旧码头仓库',
      });
      if (loc === null) return true;
      actions.updateScene({ locationName: loc });
    }
    return true;
  }
  return false;
}
