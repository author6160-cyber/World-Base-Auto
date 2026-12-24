/* ============================================================
 * 世界基底（自动）v4.0 · 视图⑤：待审队列 Diff & 逐楼层时光机
 * ============================================================ */
import { escapeHtml, formatTimeShort, renderDiffHtml } from '../dom.js';

function diffPreviewForPending(p) {
  if (!p.previewDiff) return '';
  if (typeof p.previewDiff.before === 'string' || typeof p.previewDiff.after === 'string') {
    return renderDiffHtml(p.previewDiff.before || '', p.previewDiff.after || '');
  }
  const before = p.previewDiff.before != null ? JSON.stringify(p.previewDiff.before, null, 2) : '';
  const after = p.previewDiff.after != null ? JSON.stringify(p.previewDiff.after, null, 2) : '';
  if (before || after) return renderDiffHtml(before, after);
  return '';
}

export function render(viewCtx) {
  const { state, opsLog, trash, uiState } = viewCtx;
  const sub = uiState.reviewSubTab || 'pending';
  const pending = (state && Array.isArray(state.pendingQueue) ? state.pendingQueue : []);
  const patchOrder = (opsLog && Array.isArray(opsLog.patchOrder)) ? opsLog.patchOrder : [];
  const patches = (opsLog && opsLog.patches) || {};
  const snapshots = (trash && Array.isArray(trash.snapshots)) ? trash.snapshots : [];

  const switcher = `
    <div class="wb4-card" style="padding:10px 12px;">
      <div class="wb4-row" style="justify-content:space-between;">
        <div class="wb4-row">
          <button type="button" class="wb4-btn wb4-btn-sm ${sub === 'pending' ? 'active' : ''}" data-wb4-action="review:sub" data-val="pending">待裁决队列 (${pending.length})</button>
          <button type="button" class="wb4-btn wb4-btn-sm ${sub === 'timeline' ? 'active' : ''}" data-wb4-action="review:sub" data-val="timeline">逐楼层时光机 (${patchOrder.length})</button>
        </div>
        <div class="wb4-row">
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="review:catchup">批量补扫未同步楼层</button>
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="review:snapshot">+ 手动快照</button>
        </div>
      </div>
    </div>`;

  if (sub === 'pending') {
    const body = pending.length
      ? pending.map((p) => `
        <div class="wb4-card">
          <div class="wb4-card-head">
            <div class="wb4-card-info">
              <div class="wb4-row">
                <span class="wb4-badge wb4-badge-danger">${escapeHtml(p.riskReason)}</span>
                <strong>${escapeHtml(p.targetName || '待确认项')}</strong>
                ${p.floorIndex >= 0 ? `<span class="wb4-badge">楼层 #${escapeHtml(p.floorIndex)}</span>` : ''}
              </div>
              <div class="wb4-sub" style="margin-top:4px;">${escapeHtml(p.note)}</div>
            </div>
            <div class="wb4-card-acts">
              ${p.op ? `<button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="review:accept" data-id="${escapeHtml(p.id)}">采纳</button>` : ''}
              ${p.op ? `<button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="review:accept_edit" data-id="${escapeHtml(p.id)}">改后采纳</button>` : ''}
              <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-danger" data-wb4-action="review:reject" data-id="${escapeHtml(p.id)}">驳回</button>
              ${p.targetId ? `<button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="review:reject_lock" data-id="${escapeHtml(p.id)}">驳回并锁定</button>` : ''}
            </div>
          </div>
          ${diffPreviewForPending(p)}
        </div>`).join('')
      : '<div class="wb4-card"><div class="wb4-empty">当前待裁决队列为空。删除、锁定条目、世界规则与核心设定改写会自动进入这里。</div></div>';
    return switcher + body;
  }

  // 时光机视图
  const timelineHtml = patchOrder.length
    ? patchOrder.slice().reverse().map((fk) => {
        const patch = patches[fk];
        if (!patch) return '';
        const ops = Array.isArray(patch.ops) ? patch.ops : [];
        const opRows = ops.map((op, idx) => `
          <div class="wb4-row" style="justify-content:space-between;padding:4px 0;border-bottom:1px solid var(--wb4-border);">
            <span class="wb4-sub"><code>${escapeHtml(op.op)}</code> ${escapeHtml(op.target || op.title || op.name || op.from || '')}</span>
            <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-danger" data-wb4-action="review:undo_op" data-fk="${escapeHtml(fk)}" data-idx="${idx}">撤销</button>
          </div>`).join('');
        return `<div class="wb4-card">
          <div class="wb4-card-head">
            <div class="wb4-card-info">
              <div class="wb4-row">
                <span class="wb4-badge wb4-badge-info">楼层 #${escapeHtml(patch.floorIndex)}</span>
                <span class="wb4-sub">${escapeHtml(formatTimeShort(patch.at))} · ${ops.length} 项原子操作</span>
              </div>
              <div class="wb4-sub">${escapeHtml((patch.summaries || []).join('；') || '仅场景/预热更新')}</div>
            </div>
            <div class="wb4-card-acts">
              <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="review:retry_floor" data-fi="${escapeHtml(patch.floorIndex)}">重提本层</button>
              <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-danger" data-wb4-action="review:rollback_floor" data-fi="${escapeHtml(patch.floorIndex)}">回溯至此</button>
            </div>
          </div>
          ${opRows || '<div class="wb4-empty-inline">无独立 op</div>'}
        </div>`;
      }).join('')
    : '<div class="wb4-card"><div class="wb4-empty">尚无楼层提交补丁。</div></div>';

  const snapHtml = snapshots.length
    ? `<div class="wb4-card">
        <h3 class="wb4-card-title" style="margin-bottom:8px;">安全快照 (${snapshots.length})</h3>
        ${snapshots.map((sn) => `<div class="wb4-row" style="justify-content:space-between;padding:5px 0;border-bottom:1px solid var(--wb4-border);">
          <span class="wb4-sub"><strong>${escapeHtml(sn.reason)}</strong> · ${escapeHtml(formatTimeShort(sn.at))}</span>
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="review:restore_snap" data-id="${escapeHtml(sn.id)}">还原（可逆）</button>
        </div>`).join('')}
      </div>`
    : '';

  return switcher + snapHtml + timelineHtml;
}

export async function handleAction(action, el, viewCtx) {
  const { state, actions, modal, uiState } = viewCtx;
  if (action === 'review:sub') {
    uiState.reviewSubTab = el.getAttribute('data-val') || 'pending';
    viewCtx.rerender();
    return true;
  }
  if (action === 'review:accept') {
    actions.resolvePending(el.getAttribute('data-id'), 'accept');
    return true;
  }
  if (action === 'review:accept_edit') {
    const id = el.getAttribute('data-id');
    const item = (state.pendingQueue || []).find((p) => p.id === id);
    if (!item || !item.op) return true;
    const raw = await modal.promptInput({
      title: '修改变更 JSON 后采纳',
      value: JSON.stringify(item.op, null, 2),
      multiline: true,
      confirmText: '采纳修订',
    });
    if (raw === null) return true;
    try {
      const edited = JSON.parse(raw);
      actions.resolvePending(id, 'accept_edited', edited);
    } catch (e) {
      modal.toast(`JSON 格式有误：${e.message}`, 'error');
    }
    return true;
  }
  if (action === 'review:reject') {
    actions.resolvePending(el.getAttribute('data-id'), 'reject');
    return true;
  }
  if (action === 'review:reject_lock') {
    actions.resolvePending(el.getAttribute('data-id'), 'reject_and_lock');
    return true;
  }
  if (action === 'review:undo_op') {
    actions.undoOp(el.getAttribute('data-fk'), Number(el.getAttribute('data-idx')));
    return true;
  }
  if (action === 'review:rollback_floor') {
    const fi = Number(el.getAttribute('data-fi'));
    const ok = await modal.confirm({
      title: `回溯至楼层 #${fi}`,
      message: '将自动备份当前快照，然后移除该楼层之后的所有世界状态补丁。',
      confirmText: '确认回溯',
      danger: true,
    });
    if (ok) actions.rollbackFloor(fi);
    return true;
  }
  if (action === 'review:retry_floor') {
    await actions.retryFloor(Number(el.getAttribute('data-fi')));
    return true;
  }
  if (action === 'review:catchup') {
    await actions.catchUpUnsynced();
    return true;
  }
  if (action === 'review:snapshot') {
    const reason = await modal.promptInput({ title: '创建安全快照', value: '手动备份' });
    if (reason !== null) actions.createSnapshot(reason.trim() || '手动备份');
    return true;
  }
  if (action === 'review:restore_snap') {
    const ok = await modal.confirm({
      title: '还原安全快照',
      message: '还原前会自动备份当前状态，随时可以反悔。',
      confirmText: '还原快照',
    });
    if (ok) actions.restoreSnapshot(el.getAttribute('data-id'));
    return true;
  }
  return false;
}
