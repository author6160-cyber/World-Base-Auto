/* ============================================================
 * 世界基底（自动）v4.1 · 视图①：总览与快捷控制中心
 * ------------------------------------------------------------
 * 移动端首页高频聚合：当前场景、快捷导演指令/上帝模式、在场角色状态、
 * 待确认提醒、活跃伏笔与设定方向。
 * ============================================================ */
import { getRiskLabel } from '../../core/constants.js';
import { resolvePendingTargetDisplay } from '../../core/schema.js';
import { escapeHtml, truncate } from '../dom.js';
import * as archiveView from './archive.js';

export function render(viewCtx) {
  const { state, opsLog, directorActive } = viewCtx;
  const sc = (state && state.scene) || {};
  const ds = (state && state.director) || { enabled: true, note: null, godMode: { on: false } };
  const entities = (state && state.entities) || {};
  const presentIds = Array.isArray(sc.presentEntityIds) ? sc.presentEntityIds : [];
  const presentEntities = presentIds.map((id) => entities[id]).filter(Boolean);
  const activeThreads = Object.values((state && state.threads) || {}).filter((t) => t && t.status === 'active').slice(0, 6);
  const activeGoals = Object.values((state && state.goals) || {}).filter((g) => g && g.on && !g.done).slice(0, 5);
  const pending = (state && Array.isArray(state.pendingQueue) ? state.pendingQueue : []).slice(0, 4);
  const totalEntities = Object.keys(entities).length;
  const totalRels = Object.keys((state && state.relations) || {}).length;
  const totalEvents = (state && state.chronicle && state.chronicle.events ? state.chronicle.events.length : 0);
  const totalChapters = (state && state.chronicle && state.chronicle.chapters ? state.chronicle.chapters.length : 0);
  const patchCount = opsLog && opsLog.patchOrder ? opsLog.patchOrder.length : 0;
  const unsyncedCount = Number((viewCtx && viewCtx.unsyncedCount) || 0);
  const catchupBusy = !!(viewCtx && viewCtx.uiState && viewCtx.uiState.dashCatchupBusy);
  const unsyncedBadge = unsyncedCount > 0
    ? ` <span class="wb4-badge wb4-badge-warn" style="margin-left:6px;">${unsyncedCount} 层未整理</span>`
    : '';

  const sceneHtml = `
    <div class="wb4-card">
      <div class="wb4-card-head">
        <div class="wb4-card-info">
          <h3 class="wb4-card-title">当前场景</h3>
          <div class="wb4-sub">已记录 ${patchCount} 轮剧情变更${unsyncedBadge}</div>
        </div>
        <div class="wb4-card-acts">
          <button type="button" class="wb4-btn wb4-btn-sm ${unsyncedCount > 0 ? 'wb4-btn-primary' : ''}" data-wb4-action="dash:catchup" ${catchupBusy ? 'disabled' : ''}>${catchupBusy ? '补扫中…' : '补扫未整理楼层'}</button>
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="dash:edit_scene">编辑场景</button>
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="nav:xray">调度预览</button>
        </div>
      </div>
      <div class="wb4-grid-3">
        <div><div class="wb4-sub">故事时间</div><strong>${escapeHtml(sc.inWorldTime || '未设定')}</strong></div>
        <div><div class="wb4-sub">所在地点</div><strong>${escapeHtml(sc.locationName || '未设定')}</strong></div>
        <div><div class="wb4-sub">世界规模</div><strong>${totalEntities} 条目 · ${totalRels} 关系 · ${totalChapters} 章/${totalEvents} 事</strong></div>
      </div>
      ${sc.atmosphere ? `<div class="wb4-sub" style="margin-top:8px;">当前局面：${escapeHtml(sc.atmosphere)}</div>` : ''}
    </div>`;

  const quickDirHtml = ds.enabled !== false
    ? `<div class="wb4-card" data-dash-dir>
        <div class="wb4-card-head">
          <div class="wb4-card-info">
            <h3 class="wb4-card-title">快捷导演指令</h3>
            <div class="wb4-sub">写一句本轮希望发生的剧情，发送后自动生效。</div>
          </div>
          <div class="wb4-card-acts">
            <button type="button" class="wb4-btn wb4-btn-sm ${ds.godMode && ds.godMode.on ? 'active' : ''}" data-wb4-action="dash:toggle_god">${ds.godMode && ds.godMode.on ? '上帝模式：开' : '上帝模式'}</button>
            <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="nav:director">更多设置</button>
          </div>
        </div>
        <div class="wb4-row" style="flex-wrap:nowrap;">
          <input class="wb4-input" style="flex:1 1 auto;min-width:0;" data-dash="dir_note" value="${escapeHtml((ds.note && ds.note.text) || '')}" placeholder="例：让对方主动提起那封旧信…" />
          <button type="button" class="wb4-btn wb4-btn-primary" data-wb4-action="dash:save_dir">下轮生效</button>
        </div>
      </div>`
    : '';

  const presentCards = presentEntities.length
    ? `<div class="wb4-grid-2">${presentEntities.map((ent) => {
        const fields = Object.entries((ent.state && ent.state.fields) || {})
          .filter(([, v]) => v)
          .slice(0, 4)
          .map(([k, v]) => `<span class="wb4-badge">${escapeHtml(k)}: ${escapeHtml(truncate(v, 18))}</span>`)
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

  const pendingHtml = pending.length
    ? pending.map((p) => `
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
      </div>`).join('')
    : '<div class="wb4-empty">暂无待确认项，所有自动记录运行平稳。</div>';

  const threadHtml = activeThreads.length
    ? activeThreads.map((t) => `<div class="wb4-row" style="justify-content:space-between;padding:4px 0;border-bottom:1px solid var(--wb4-border);">
        <span>${t.visibility === 'secret' ? '🤫 ' : ''}${escapeHtml(t.title)}</span>
        <span class="wb4-badge wb4-badge-info">${escapeHtml(t.kind === 'foreshadow' ? '伏笔' : (t.kind === 'clue' ? '线索' : (t.kind === 'quest' ? '任务' : '谜团')))}</span>
      </div>`).join('')
    : '<div class="wb4-empty-inline">暂无活跃伏笔/任务</div>';

  const goalHtml = activeGoals.length
    ? activeGoals.map((g) => `<div class="wb4-row" style="justify-content:space-between;padding:4px 0;border-bottom:1px solid var(--wb4-border);">
        <span>${escapeHtml(truncate(g.text, 44))}</span>
        <span class="wb4-badge">方向</span>
      </div>`).join('')
    : '<div class="wb4-empty-inline">暂无进行中的设定方向</div>';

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

  return `
    ${sceneHtml}
    ${onboardingHtml}
    ${quickDirHtml}
    <div class="wb4-card">
      <div class="wb4-card-head">
        <div class="wb4-card-info"><h3 class="wb4-card-title">在场角色状态 (${presentEntities.length})</h3></div>
        <div class="wb4-card-acts">
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="nav:director">${directorActive ? '🎬 导演干预中' : '导演干预'}</button>
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="nav:graph">关系图谱</button>
        </div>
      </div>
      ${presentCards}
    </div>
    <div class="wb4-grid-2">
      <div class="wb4-card">
        <div class="wb4-card-head">
          <div class="wb4-card-info"><h3 class="wb4-card-title">待确认提醒 (${(state.pendingQueue || []).length})</h3></div>
          <div class="wb4-card-acts"><button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="nav:review">全部待确认</button></div>
        </div>
        ${pendingHtml}
      </div>
      <div class="wb4-card">
        <div class="wb4-card-head">
          <div class="wb4-card-info"><h3 class="wb4-card-title">活跃伏笔与设定方向</h3></div>
          <div class="wb4-card-acts"><button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="nav:chronicle">查看全部</button></div>
        </div>
        ${threadHtml}
        <div style="margin-top:8px;">${goalHtml}</div>
      </div>
    </div>`;
}

export async function handleAction(action, el, viewCtx) {
  const { state, actions, modal, uiState, panelEl } = viewCtx;
  if (action === 'dash:catchup') {
    if (uiState.dashCatchupBusy) return true;
    uiState.dashCatchupBusy = true;
    viewCtx.rerender();
    try {
      if (actions && typeof actions.catchUpUnsynced === 'function') {
        await actions.catchUpUnsynced();
      }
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
