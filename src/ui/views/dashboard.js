/* ============================================================
 * 世界基底（自动）v4.0 · 视图①：实时场景总览仪表盘
 * ============================================================ */
import { escapeHtml, truncate } from '../dom.js';

export function render(viewCtx) {
  const { state, opsLog, directorActive } = viewCtx;
  const sc = (state && state.scene) || {};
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

  const sceneHtml = `
    <div class="wb4-card">
      <div class="wb4-card-head">
        <div class="wb4-card-info">
          <h3 class="wb4-card-title">当前场景锚点</h3>
          <div class="wb4-sub">调度引擎最高优先级基准 · 已同步 ${patchCount} 个楼层补丁</div>
        </div>
        <div class="wb4-card-acts">
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="dash:edit_scene">编辑场景</button>
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="nav:xray">透视镜</button>
        </div>
      </div>
      <div class="wb4-grid-3">
        <div><div class="wb4-sub">故事时间</div><strong>${escapeHtml(sc.inWorldTime || '未设定')}</strong></div>
        <div><div class="wb4-sub">所在地点</div><strong>${escapeHtml(sc.locationName || '未设定')}</strong></div>
        <div><div class="wb4-sub">世界规模</div><strong>${totalEntities} 实体 · ${totalRels} 关系 · ${totalChapters} 章/${totalEvents} 事</strong></div>
      </div>
      ${sc.atmosphere ? `<div class="wb4-sub" style="margin-top:8px;">当前局面：${escapeHtml(sc.atmosphere)}</div>` : ''}
    </div>`;

  const presentCards = presentEntities.length
    ? `<div class="wb4-grid-2">${presentEntities.map((ent) => {
        const fields = Object.entries((ent.state && ent.state.fields) || {})
          .filter(([, v]) => v)
          .slice(0, 4)
          .map(([k, v]) => `<span class="wb4-badge">${escapeHtml(k)}: ${escapeHtml(truncate(v, 18))}</span>`)
          .join(' ');
        const inv = ent.state && Array.isArray(ent.state.inventory) && ent.state.inventory.length
          ? `<div class="wb4-sub">持物：${escapeHtml(ent.state.inventory.slice(0, 6).join('、'))}</div>`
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
    : '<div class="wb4-empty">当前尚无登记在场角色。可点击右上角「编辑场景」或等待副 API 自动更新。</div>';

  const pendingHtml = pending.length
    ? pending.map((p) => `
      <div class="wb4-list-item" style="cursor:default;">
        <div class="wb4-card-head" style="margin-bottom:4px;">
          <div class="wb4-card-info">
            <div class="wb4-row">
              <span class="wb4-badge wb4-badge-danger">${escapeHtml(p.riskReason)}</span>
              <strong>${escapeHtml(p.targetName || '待确认项')}</strong>
            </div>
            <div class="wb4-sub">${escapeHtml(truncate(p.note, 90))}</div>
          </div>
          <div class="wb4-card-acts">
            <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="review:accept" data-id="${escapeHtml(p.id)}">采纳</button>
            <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-danger" data-wb4-action="review:reject" data-id="${escapeHtml(p.id)}">驳回</button>
          </div>
        </div>
      </div>`).join('')
    : '<div class="wb4-empty">暂无待裁决项，所有自动记录运行平稳。</div>';

  const threadHtml = activeThreads.length
    ? activeThreads.map((t) => `<div class="wb4-row" style="justify-content:space-between;padding:4px 0;border-bottom:1px solid var(--wb4-border);">
        <span>${t.visibility === 'secret' ? '🤫 ' : ''}${escapeHtml(t.title)}</span>
        <span class="wb4-badge wb4-badge-info">${escapeHtml(t.kind)}</span>
      </div>`).join('')
    : '<div class="wb4-empty-inline">暂无活跃伏笔/任务</div>';

  const goalHtml = activeGoals.length
    ? activeGoals.map((g) => `<div class="wb4-row" style="justify-content:space-between;padding:4px 0;border-bottom:1px solid var(--wb4-border);">
        <span>${escapeHtml(truncate(g.text, 44))}</span>
        <span class="wb4-badge">${escapeHtml(g.kind)}</span>
      </div>`).join('')
    : '<div class="wb4-empty-inline">暂无进行中的设定方向</div>';

  return `
    ${sceneHtml}
    <div class="wb4-card">
      <div class="wb4-card-head">
        <div class="wb4-card-info"><h3 class="wb4-card-title">在场角色实时状态 (${presentEntities.length})</h3></div>
        <div class="wb4-card-acts">
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="nav:director">${directorActive ? '🎬 导演干预中' : '导演微操'}</button>
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="nav:graph">关系图谱</button>
        </div>
      </div>
      ${presentCards}
    </div>
    <div class="wb4-grid-2">
      <div class="wb4-card">
        <div class="wb4-card-head">
          <div class="wb4-card-info"><h3 class="wb4-card-title">待裁决提醒 (${(state.pendingQueue || []).length})</h3></div>
          <div class="wb4-card-acts"><button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="nav:review">全部待审</button></div>
        </div>
        ${pendingHtml}
      </div>
      <div class="wb4-card">
        <div class="wb4-card-head">
          <div class="wb4-card-info"><h3 class="wb4-card-title">活跃伏笔 & 设定方向</h3></div>
          <div class="wb4-card-acts"><button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="nav:chronicle">看板</button></div>
        </div>
        ${threadHtml}
        <div style="margin-top:8px;">${goalHtml}</div>
      </div>
    </div>`;
}

export async function handleAction(action, el, viewCtx) {
  const { state, actions, modal, uiState } = viewCtx;
  if (action === 'dash:open_entity') {
    uiState.archiveSelectedId = el.getAttribute('data-id') || '';
    uiState.tab = 'archive';
    viewCtx.rerender();
    return true;
  }
  if (action === 'dash:quick_status') {
    const id = el.getAttribute('data-id');
    const ent = state.entities[id];
    if (!ent) return true;
    const next = await modal.promptInput({
      title: `更新「${ent.name}」实时状态`,
      value: (ent.state && ent.state.statusText) || '',
      placeholder: '如：右臂擦伤、神情紧绷',
    });
    if (next !== null) actions.updateEntityStatus(id, next);
    return true;
  }
  if (action === 'dash:edit_scene') {
    const loc = await modal.promptInput({
      title: '修改当前场景地点',
      value: (state.scene && state.scene.locationName) || '',
      placeholder: '如：城南旧码头仓库',
    });
    if (loc === null) return true;
    const atm = await modal.promptInput({
      title: '修改当前局面描述（可选）',
      value: (state.scene && state.scene.atmosphere) || '',
      placeholder: '如：仓库外响起警笛声',
    });
    actions.updateScene({ locationName: loc, ...(atm !== null ? { atmosphere: atm } : {}) });
    return true;
  }
  return false;
}
