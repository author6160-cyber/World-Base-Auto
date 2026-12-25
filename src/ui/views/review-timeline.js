/* ============================================================
 * 世界基底（自动）v4.0 · 视图⑤：待审队列 Diff & 逐楼层时光机
 * ============================================================ */
import { getOpLabel, getRiskLabel } from '../../core/constants.js';
import { resolvePendingTargetDisplay } from '../../core/schema.js';
import { formatWorkshopOpPreview } from '../../subapi/workshop.js';
import { escapeHtml, formatTimeShort, renderDiffHtml, truncate } from '../dom.js';

function formatDiffObject(val) {
  if (val == null) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'object' && !Array.isArray(val)) {
    const parts = [];
    if (val.cat) parts.push(`分类：${val.cat}`);
    if (val.name) parts.push(`名称：${val.name}`);
    if (val.summary) parts.push(`设定：${val.summary}`);
    if (val.statusText) parts.push(`状态：${val.statusText}`);
    if (val.locationText) parts.push(`位置：${val.locationText}`);
    if (val.labelAB || val.labelBA) parts.push(`关系：${val.labelAB || ''}${val.labelBA && val.labelBA !== val.labelAB ? ` / ${val.labelBA}` : ''}`);
    if (parts.length) return parts.join('\n');
  }
  return JSON.stringify(val, null, 2);
}

function diffPreviewForPending(p) {
  if (!p.previewDiff) return '';
  if (typeof p.previewDiff.before === 'string' || typeof p.previewDiff.after === 'string') {
    return renderDiffHtml(p.previewDiff.before || '', p.previewDiff.after || '');
  }
  const before = formatDiffObject(p.previewDiff.before);
  const after = formatDiffObject(p.previewDiff.after);
  if (before || after) return renderDiffHtml(before, after);
  return '';
}

export function render(viewCtx) {
  const { state, opsLog, trash, uiState } = viewCtx;
  const sub = uiState.reviewSubTab || 'pending';
  const pending = (state && Array.isArray(state.pendingQueue) ? state.pendingQueue : []);
  const actionablePendingCount = pending.filter((p) => p && p.op).length;
  const showAcceptAll = actionablePendingCount >= 2 || (actionablePendingCount >= 1 && pending.length >= 2);
  const patchOrder = (opsLog && Array.isArray(opsLog.patchOrder)) ? opsLog.patchOrder : [];
  const patches = (opsLog && opsLog.patches) || {};
  const snapshots = (trash && Array.isArray(trash.snapshots)) ? trash.snapshots : [];

  const catchupBusy = !!(uiState && uiState.reviewCatchupBusy);
  const busyFloor = (uiState && uiState.reviewBusyFloor !== undefined) ? uiState.reviewBusyFloor : null;
  const reviewErrHtml = uiState && uiState.reviewActionError
    ? `<div class="wb4-inline-alert wb4-inline-alert-error" data-review-error role="alert">
        <div class="wb4-inline-alert-text"><strong>操作失败：</strong>${escapeHtml(uiState.reviewActionError)}</div>
        <div class="wb4-inline-alert-acts">
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="review:clear_error">关闭</button>
        </div>
      </div>`
    : '';

  const switcher = `
    <div class="wb4-card" style="padding:10px 12px;">
      <div class="wb4-row" style="justify-content:space-between;">
        <div class="wb4-row">
          <button type="button" class="wb4-btn wb4-btn-sm ${sub === 'pending' ? 'active' : ''}" data-wb4-action="review:sub" data-val="pending">待确认变更 (${pending.length})</button>
          <button type="button" class="wb4-btn wb4-btn-sm ${sub === 'timeline' ? 'active' : ''}" data-wb4-action="review:sub" data-val="timeline">历史回溯 (${patchOrder.length})</button>
        </div>
        <div class="wb4-row">
          ${sub === 'pending' && showAcceptAll ? `<button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="review:accept_all">全部采纳</button>` : ''}
          ${sub === 'pending' && pending.length >= 2 ? `<button type="button" class="wb4-btn wb4-btn-sm wb4-btn-danger" data-wb4-action="review:reject_all">全部驳回</button>` : ''}
          ${(sub === 'timeline' || Number(viewCtx.unsyncedCount || 0) > 0) ? `<button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="review:catchup" ${catchupBusy ? 'disabled' : ''}>${catchupBusy ? '补扫中…' : '补扫未整理楼层'}</button>` : ''}
          ${sub === 'timeline' ? '<button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="review:snapshot">+ 创建快照</button>' : ''}
        </div>
      </div>
      ${reviewErrHtml}
    </div>`;

  if (sub === 'pending') {
    const draft = uiState && uiState.pendingResolveDraft ? uiState.pendingResolveDraft : null;
    const busyId = uiState && uiState.pendingResolveBusyId ? uiState.pendingResolveBusyId : '';
    const prErr = uiState && uiState.pendingResolveError ? uiState.pendingResolveError : null;
    const questionPending = pending.filter((p) => p && !p.op);
    const questionById = new Map(questionPending.map((p) => [p.id, p]));
    const selectedQIds = (uiState && Array.isArray(uiState.selectedQuestionIds) ? uiState.selectedQuestionIds : [])
      .filter((id) => questionById.has(id));
    const selectedQSet = new Set(selectedQIds);
    const showQuestionBatch = questionPending.length >= 2;
    const isBatchBusy = busyId === '__batch__';
    const allQSelected = showQuestionBatch && selectedQIds.length === questionPending.length;
    const liveBatchIds = (draft && draft.isBatch && Array.isArray(draft.pendingIds))
      ? draft.pendingIds.filter((id) => questionById.has(id))
      : [];
    const hasBatchDraft = !!(draft && draft.isBatch && liveBatchIds.length > 0 && draft.preview && Array.isArray(draft.preview.previews));
    const hasBatchError = !!(prErr && prErr.pendingId === '__batch__' && prErr.message);

    let batchBarHtml = '';
    if (showQuestionBatch || hasBatchDraft || hasBatchError) {
      const targetCount = selectedQIds.length > 0 ? selectedQIds.length : questionPending.length;
      const runLabel = isBatchBusy
        ? '合并构思中…'
        : (selectedQIds.length > 0
            ? `合并让 AI 定 (${targetCount} 条)`
            : `合并让 AI 定 (全部 ${targetCount} 条)`);
      const statusText = selectedQIds.length > 0
        ? `已勾选 ${selectedQIds.length} / ${questionPending.length} 条待确认提问，可一次让 AI 合并定案`
        : `共有 ${questionPending.length} 条待确认提问，可勾选部分或直接一次让 AI 全部合并定案`;
      const batchErrHtml = hasBatchError
        ? `<div class="wb4-inline-alert wb4-inline-alert-error" data-pr-error="__batch__" role="alert">
            <div class="wb4-inline-alert-text"><strong>合并生成失败：</strong>${escapeHtml(prErr.message)}</div>
            <div class="wb4-inline-alert-acts">
              <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="review:ai_decide_batch" ${isBatchBusy ? 'disabled' : ''}>重试</button>
              <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="review:clear_pr_error">关闭</button>
            </div>
          </div>`
        : '';
      const batchDraftHtml = hasBatchDraft
        ? (() => {
          const coveredNames = liveBatchIds
            .map((qid) => resolvePendingTargetDisplay(state, questionById.get(qid)))
            .filter(Boolean);
          const escBadge = draft.preview.retriedForMaxTokens && draft.preview.usedMaxTokens
            ? ` <span class="wb4-badge wb4-badge-info">已自动扩容至 ${escapeHtml(draft.preview.usedMaxTokens)}</span>`
            : '';
          return `<div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--wb4-border);" data-pr-box="__batch__">
            <div class="wb4-row" style="justify-content:space-between;margin-bottom:6px;gap:6px;">
              <div>
                <strong>合并补全方案预览（覆盖 ${liveBatchIds.length} 条提问 · ${draft.preview.previews.length} 项变更）</strong>${escBadge}
                ${coveredNames.length ? `<div class="wb4-sub" style="margin-top:2px;">将关闭：${escapeHtml(coveredNames.join('、'))}</div>` : ''}
              </div>
              <div class="wb4-row" style="gap:6px;">
                <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="review:ai_decide_batch" data-rerun-batch="1" ${isBatchBusy ? 'disabled' : ''}>${isBatchBusy ? '构思中…' : '换一批'}</button>
                <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="review:cancel_question_resolution">取消</button>
                <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="review:commit_question_batch">采纳勾选并关闭这 ${liveBatchIds.length} 条提问</button>
              </div>
            </div>
            ${draft.preview.previews.map((pr, idx) => {
              const disp = pr.display || formatWorkshopOpPreview(state, pr.op, pr.governance);
              const badgeText = pr.governance && pr.governance.decision === 'pending'
                ? (pr.op.op === 'entity_patch_canon' && !disp.isOverwrite ? '追加设定' : getRiskLabel(pr.governance.riskReason))
                : '安全';
              const badgeCls = pr.governance && pr.governance.decision === 'pending' ? 'wb4-badge-info' : 'wb4-badge-accent';
              const checkedAttr = disp.defaultChecked !== false ? 'checked' : '';
              return `
                <label class="wb4-list-item wb4-row" style="align-items:flex-start;gap:8px;">
                  <input type="checkbox" data-pr-pick="${idx}" ${checkedAttr} />
                  <div style="flex:1 1 auto;min-width:0;">
                    <div class="wb4-row"><span class="wb4-badge">${escapeHtml(getOpLabel(pr.op.op))}</span> <strong>${escapeHtml(disp.title || '')}</strong> <span class="wb4-badge ${badgeCls}">${escapeHtml(badgeText)}</span></div>
                    ${disp.detail ? `<div class="wb4-sub">${escapeHtml(truncate(disp.detail, 180))}</div>` : ''}
                  </div>
                </label>`;
            }).join('')}
          </div>`;
        })()
        : '';

      batchBarHtml = `
        <div class="wb4-card" style="padding:10px 12px;" data-q-batch-bar>
          <div class="wb4-row" style="justify-content:space-between;gap:8px;">
            <span class="wb4-sub" style="flex:1 1 auto;min-width:0;">${escapeHtml(statusText)}</span>
            ${showQuestionBatch ? `<div class="wb4-row" style="gap:6px;">
              <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="review:toggle_q_select_all" ${isBatchBusy ? 'disabled' : ''}>${allQSelected ? '取消全选' : '全选'}</button>
              <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="review:ai_decide_batch" ${isBatchBusy ? 'disabled' : ''}>${escapeHtml(runLabel)}</button>
            </div>` : ''}
          </div>
          ${batchErrHtml}
          ${batchDraftHtml}
        </div>`;
    }

    const body = pending.length
      ? pending.map((p) => {
        const isBusy = busyId === p.id;
        const disableQActs = isBusy || isBatchBusy;
        const actsHtml = p.op
          ? `${`<button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="review:accept" data-id="${escapeHtml(p.id)}">采纳</button>`}
              ${`<button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="review:accept_edit" data-id="${escapeHtml(p.id)}">修改后采纳</button>`}
              <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-danger" data-wb4-action="review:reject" data-id="${escapeHtml(p.id)}">驳回</button>
              ${p.targetId ? `<button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="review:reject_lock" data-id="${escapeHtml(p.id)}">驳回并锁定</button>` : ''}`
          : `<button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="review:answer_question" data-id="${escapeHtml(p.id)}" ${disableQActs ? 'disabled' : ''}>回答并入库</button>
              <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="review:ai_decide_question" data-id="${escapeHtml(p.id)}" ${disableQActs ? 'disabled' : ''}>${isBusy ? '构思中…' : '让 AI 帮我定'}</button>
              <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="review:question_to_thread" data-id="${escapeHtml(p.id)}" ${disableQActs ? 'disabled' : ''}>记为待解伏笔</button>
              <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="review:reject" data-id="${escapeHtml(p.id)}" ${disableQActs ? 'disabled' : ''}>先不管</button>`;

        const qCheckHtml = (!p.op && showQuestionBatch)
          ? `<input type="checkbox" class="wb4-q-pick" data-wb4-change="review:toggle_q_select" data-id="${escapeHtml(p.id)}" ${selectedQSet.has(p.id) ? 'checked' : ''} aria-label="勾选加入合并定案" style="flex:0 0 auto;margin:0;" />`
          : '';

        const prErrHtml = (!p.op && prErr && prErr.pendingId === p.id && prErr.message)
          ? `<div class="wb4-inline-alert wb4-inline-alert-error" data-pr-error="${escapeHtml(p.id)}" role="alert">
              <div class="wb4-inline-alert-text"><strong>生成失败：</strong>${escapeHtml(prErr.message)}</div>
              <div class="wb4-inline-alert-acts">
                <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="review:clear_pr_error">关闭</button>
              </div>
            </div>`
          : '';

        const hasDraft = !p.op && draft && !draft.isBatch && draft.pendingId === p.id && draft.preview && Array.isArray(draft.preview.previews);
        const draftHtml = hasDraft
          ? `<div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--wb4-border);" data-pr-box="${escapeHtml(p.id)}">
              <div class="wb4-row" style="justify-content:space-between;margin-bottom:6px;gap:6px;">
                <strong>补全方案预览（${draft.preview.previews.length} 项）${draft.preview.localFallback ? ' <span class="wb4-badge">本地直填</span>' : ''}</strong>
                <div class="wb4-row" style="gap:6px;">
                  ${draft.mode === 'ai_decide' ? `<button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="review:ai_decide_question" data-id="${escapeHtml(p.id)}" ${disableQActs ? 'disabled' : ''}>${isBusy ? '构思中…' : '换一个'}</button>` : ''}
                  <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="review:cancel_question_resolution">取消</button>
                  <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="review:commit_question_resolution" data-id="${escapeHtml(p.id)}">采纳勾选并关闭提问</button>
                </div>
              </div>
              ${draft.preview.previews.map((pr, idx) => {
                const disp = pr.display || formatWorkshopOpPreview(state, pr.op, pr.governance);
                const badgeText = pr.governance && pr.governance.decision === 'pending'
                  ? (pr.op.op === 'entity_patch_canon' && !disp.isOverwrite ? '追加设定' : getRiskLabel(pr.governance.riskReason))
                  : '安全';
                const badgeCls = pr.governance && pr.governance.decision === 'pending' ? 'wb4-badge-info' : 'wb4-badge-accent';
                const checkedAttr = disp.defaultChecked !== false ? 'checked' : '';
                return `
                  <label class="wb4-list-item wb4-row" style="align-items:flex-start;gap:8px;">
                    <input type="checkbox" data-pr-pick="${idx}" ${checkedAttr} />
                    <div style="flex:1 1 auto;min-width:0;">
                      <div class="wb4-row"><span class="wb4-badge">${escapeHtml(getOpLabel(pr.op.op))}</span> <strong>${escapeHtml(disp.title || '')}</strong> <span class="wb4-badge ${badgeCls}">${escapeHtml(badgeText)}</span></div>
                      ${disp.detail ? `<div class="wb4-sub">${escapeHtml(truncate(disp.detail, 180))}</div>` : ''}
                    </div>
                  </label>`;
              }).join('')}
            </div>`
          : '';

        return `
        <div class="wb4-card">
          <div class="wb4-card-head">
            <div class="wb4-card-info">
              <div class="wb4-row">
                ${qCheckHtml}
                <span class="wb4-badge wb4-badge-danger">${escapeHtml(getRiskLabel(p.riskReason))}</span>
                <strong>${escapeHtml(resolvePendingTargetDisplay(state, p))}</strong>
                ${p.floorIndex >= 0 ? `<span class="wb4-badge">楼层 #${escapeHtml(p.floorIndex)}</span>` : ''}
              </div>
              <div class="wb4-sub" style="margin-top:4px;">${escapeHtml(p.note)}</div>
            </div>
            <div class="wb4-card-acts">${actsHtml}</div>
          </div>
          ${diffPreviewForPending(p)}
          ${prErrHtml}
          ${draftHtml}
        </div>`;
      }).join('')
      : '<div class="wb4-card"><div class="wb4-empty">当前没有待确认变更。涉及删除、锁定条目、世界规则或改写基础设定的改动会自动停在这里等你确认。</div></div>';
    return switcher + batchBarHtml + body;
  }

  // 历史回溯视图
  const timelineHtml = patchOrder.length
    ? patchOrder.slice().reverse().map((fk) => {
        const patch = patches[fk];
        if (!patch) return '';
        const ops = Array.isArray(patch.ops) ? patch.ops : [];
        const isFloorBusy = busyFloor === Number(patch.floorIndex);
        const opRows = ops.map((op, idx) => {
          const disp = formatWorkshopOpPreview(state, op, null);
          return `
          <div class="wb4-row" style="justify-content:space-between;padding:4px 0;border-bottom:1px solid var(--wb4-border);">
            <span class="wb4-sub"><span class="wb4-badge">${escapeHtml(getOpLabel(op.op))}</span> <strong>${escapeHtml(disp.title || '')}</strong>${disp.detail ? ` — ${escapeHtml(truncate(disp.detail, 80))}` : ''}</span>
            <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-danger" data-wb4-action="review:undo_op" data-fk="${escapeHtml(fk)}" data-idx="${idx}">撤销</button>
          </div>`;
        }).join('');
        return `<div class="wb4-card">
          <div class="wb4-card-head">
            <div class="wb4-card-info">
              <div class="wb4-row">
                <span class="wb4-badge wb4-badge-info">楼层 #${escapeHtml(patch.floorIndex)}</span>
                <span class="wb4-sub">${escapeHtml(formatTimeShort(patch.at))} · ${ops.length} 项变更记录</span>
              </div>
              <div class="wb4-sub">${escapeHtml((patch.summaries || []).join('；') || '仅场景更新')}</div>
            </div>
            <div class="wb4-card-acts">
              <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="review:retry_floor" data-fi="${escapeHtml(patch.floorIndex)}" ${isFloorBusy ? 'disabled' : ''}>${isFloorBusy ? '整理中…' : '重新整理本层'}</button>
              <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-danger" data-wb4-action="review:rollback_floor" data-fi="${escapeHtml(patch.floorIndex)}">回退至此</button>
            </div>
          </div>
          ${opRows || '<div class="wb4-empty-inline">无明细变更</div>'}
        </div>`;
      }).join('')
    : '<div class="wb4-card"><div class="wb4-empty">尚无楼层变更记录。</div></div>';

  const snapHtml = snapshots.length
    ? `<div class="wb4-card">
        <h3 class="wb4-card-title" style="margin-bottom:8px;">安全快照 (${snapshots.length})</h3>
        ${snapshots.map((sn) => `<div class="wb4-row" style="justify-content:space-between;padding:5px 0;border-bottom:1px solid var(--wb4-border);">
          <span class="wb4-sub"><strong>${escapeHtml(sn.reason)}</strong> · ${escapeHtml(formatTimeShort(sn.at))}</span>
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="review:restore_snap" data-id="${escapeHtml(sn.id)}">恢复（可逆）</button>
        </div>`).join('')}
      </div>`
    : '';

  const trashItems = (trash && Array.isArray(trash.items)) ? trash.items : [];
  const catNameMap = new Map(((state && Array.isArray(state.categories)) ? state.categories : []).map((c) => [c.id, c.name]));
  const trashItemsHtml = trashItems.length
    ? `<div class="wb4-card">
        <details class="wb4-details" data-wb4-trash-box>
          <summary>已删除条目回收站 (${trashItems.length})</summary>
          <div style="margin-top:8px;">
            ${trashItems.map((rec) => {
              const payload = (rec && rec.payload && typeof rec.payload === 'object') ? rec.payload : {};
              const ent = payload.entity && typeof payload.entity === 'object' ? payload.entity : payload;
              const name = ent && ent.name ? String(ent.name) : '未命名条目';
              const catName = (ent && catNameMap.get(ent.catId)) || '其他';
              const relCount = Array.isArray(payload.relations) ? payload.relations.length : 0;
              const meta = `${catName}${relCount > 0 ? ` · 含 ${relCount} 条关系` : ''} · ${formatTimeShort(rec.at)}`;
              return `<div class="wb4-row" style="justify-content:space-between;padding:5px 0;border-bottom:1px solid var(--wb4-border);">
                <span class="wb4-sub"><strong>${escapeHtml(name)}</strong> · ${escapeHtml(meta)}</span>
                <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="review:restore_trash" data-id="${escapeHtml(rec.id)}">恢复</button>
              </div>`;
            }).join('')}
          </div>
        </details>
      </div>`
    : '';

  return switcher + snapHtml + trashItemsHtml + timelineHtml;
}

export async function handleAction(action, el, viewCtx) {
  const { state, actions, modal, uiState, panelEl } = viewCtx;
  if (action === 'review:sub') {
    uiState.reviewSubTab = el.getAttribute('data-val') || 'pending';
    viewCtx.rerender();
    return true;
  }
  if (action === 'review:accept') {
    actions.resolvePending(el.getAttribute('data-id'), 'accept');
    return true;
  }
  if (action === 'review:accept_all') {
    const count = (state && Array.isArray(state.pendingQueue) ? state.pendingQueue : []).filter((p) => p && p.op).length;
    if (!count) return true;
    const ok = await modal.confirm({
      title: `全部采纳 (${count} 项)`,
      message: '将依次采纳当前全部待确认变更，随时可在历史回溯中撤销或通过快照恢复。',
      confirmText: '确认全部采纳',
    });
    if (ok && typeof actions.resolveAllPending === 'function') actions.resolveAllPending('accept');
    return true;
  }
  if (action === 'review:clear_error') {
    uiState.reviewActionError = '';
    viewCtx.rerender();
    return true;
  }
  if (action === 'review:clear_pr_error') {
    uiState.pendingResolveError = null;
    viewCtx.rerender();
    return true;
  }
  const pruneQuestionUi = (targetId) => {
    if (!targetId) return;
    if (Array.isArray(uiState.selectedQuestionIds)) {
      uiState.selectedQuestionIds = uiState.selectedQuestionIds.filter((qid) => qid !== targetId);
    }
    const d = uiState.pendingResolveDraft;
    if (d && d.isBatch && Array.isArray(d.pendingIds) && d.pendingIds.includes(targetId)) {
      const nextIds = d.pendingIds.filter((qid) => qid !== targetId);
      uiState.pendingResolveDraft = nextIds.length ? { ...d, pendingIds: nextIds } : null;
    } else if (d && !d.isBatch && d.pendingId === targetId) {
      uiState.pendingResolveDraft = null;
    }
    if (uiState.pendingResolveError && uiState.pendingResolveError.pendingId === targetId) {
      uiState.pendingResolveError = null;
    }
  };

  if (action === 'review:toggle_q_select') {
    const id = el && el.getAttribute ? el.getAttribute('data-id') : '';
    if (!id) return true;
    const cur = Array.isArray(uiState.selectedQuestionIds) ? uiState.selectedQuestionIds.slice() : [];
    const checked = Boolean(el && el.checked);
    const next = checked
      ? (cur.includes(id) ? cur : [...cur, id])
      : cur.filter((qid) => qid !== id);
    uiState.selectedQuestionIds = next;
    viewCtx.rerender();
    return true;
  }
  if (action === 'review:toggle_q_select_all') {
    const qIds = (state && Array.isArray(state.pendingQueue) ? state.pendingQueue : [])
      .filter((p) => p && !p.op)
      .map((p) => p.id);
    const curSet = new Set(Array.isArray(uiState.selectedQuestionIds) ? uiState.selectedQuestionIds : []);
    const allSelected = qIds.length > 0 && qIds.every((qid) => curSet.has(qid));
    uiState.selectedQuestionIds = allSelected ? [] : qIds;
    viewCtx.rerender();
    return true;
  }
  if (action === 'review:ai_decide_batch') {
    if (typeof actions.proposeQuestionResolutionBatch !== 'function') return true;
    if (uiState.pendingResolveBusyId) return true;
    const qIds = (state && Array.isArray(state.pendingQueue) ? state.pendingQueue : [])
      .filter((p) => p && !p.op)
      .map((p) => p.id);
    const qSet = new Set(qIds);
    const rerun = Boolean(el && el.getAttribute && el.getAttribute('data-rerun-batch') === '1');
    const curDraft = uiState.pendingResolveDraft;
    const rerunIds = (rerun && curDraft && curDraft.isBatch && Array.isArray(curDraft.pendingIds))
      ? curDraft.pendingIds.filter((qid) => qSet.has(qid))
      : [];
    const selectedIds = (Array.isArray(uiState.selectedQuestionIds) ? uiState.selectedQuestionIds : [])
      .filter((qid) => qSet.has(qid));
    const targetIds = rerunIds.length ? rerunIds : (selectedIds.length ? selectedIds : qIds);
    if (!targetIds.length) return true;

    uiState.pendingResolveBusyId = '__batch__';
    uiState.pendingResolveError = null;
    viewCtx.rerender();
    try {
      const res = await actions.proposeQuestionResolutionBatch(targetIds);
      if (res && res.ok && Array.isArray(res.previews) && res.previews.length) {
        const coveredIds = Array.isArray(res.pendingIds) && res.pendingIds.length ? res.pendingIds : targetIds;
        uiState.pendingResolveDraft = { isBatch: true, pendingIds: coveredIds, mode: 'ai_decide', preview: res };
        uiState.pendingResolveError = null;
      } else {
        if (uiState.pendingResolveDraft && uiState.pendingResolveDraft.isBatch) {
          uiState.pendingResolveDraft = null;
        }
        uiState.pendingResolveError = {
          pendingId: '__batch__',
          message: (res && res.error) || '后台模型未生成有效补充项，可重试或改用「记为待解伏笔」。',
        };
      }
    } catch (err) {
      if (uiState.pendingResolveDraft && uiState.pendingResolveDraft.isBatch) {
        uiState.pendingResolveDraft = null;
      }
      const message = `合并生成补全方案异常：${(err && err.message) || err}`;
      uiState.pendingResolveError = { pendingId: '__batch__', message };
      if (modal && typeof modal.toast === 'function') modal.toast(message, 'error');
    } finally {
      uiState.pendingResolveBusyId = '';
      viewCtx.rerender();
    }
    return true;
  }
  if (action === 'review:commit_question_batch') {
    const draft = uiState && uiState.pendingResolveDraft;
    if (!draft || !draft.isBatch || !draft.preview || !Array.isArray(draft.preview.previews)) return true;
    const qSet = new Set((state && Array.isArray(state.pendingQueue) ? state.pendingQueue : [])
      .filter((p) => p && !p.op)
      .map((p) => p.id));
    const liveBatchIds = (Array.isArray(draft.pendingIds) ? draft.pendingIds : []).filter((qid) => qSet.has(qid));
    if (!liveBatchIds.length) {
      uiState.pendingResolveDraft = null;
      viewCtx.rerender();
      return true;
    }
    const scope = (panelEl && panelEl.querySelector('[data-pr-box="__batch__"]')) || panelEl;
    const approved = [];
    if (scope && typeof scope.querySelectorAll === 'function') {
      for (const chk of scope.querySelectorAll('[data-pr-pick]')) {
        if (chk.checked) {
          const idx = Number(chk.getAttribute('data-pr-pick'));
          if (draft.preview.previews[idx]) approved.push(draft.preview.previews[idx].op);
        }
      }
    }
    if (!approved.length) {
      if (modal && typeof modal.toast === 'function') modal.toast('请至少勾选 1 项补充提案', 'warn');
      return true;
    }
    if (typeof actions.commitQuestionResolution === 'function') {
      const ok = actions.commitQuestionResolution(liveBatchIds, approved);
      if (ok !== false) {
        const closedSet = new Set(liveBatchIds);
        uiState.selectedQuestionIds = (Array.isArray(uiState.selectedQuestionIds) ? uiState.selectedQuestionIds : [])
          .filter((qid) => !closedSet.has(qid));
        uiState.pendingResolveDraft = null;
        uiState.pendingResolveError = null;
      }
    }
    viewCtx.rerender();
    return true;
  }
  if (action === 'review:reject_all') {
    const count = (state && Array.isArray(state.pendingQueue)) ? state.pendingQueue.length : 0;
    if (!count) return true;
    const ok = await modal.confirm({
      title: `全部驳回 (${count} 项)`,
      message: '将驳回并清空当前全部待确认变更。',
      confirmText: '确认全部驳回',
      danger: true,
    });
    if (ok && typeof actions.resolveAllPending === 'function') {
      uiState.selectedQuestionIds = [];
      uiState.pendingResolveDraft = null;
      uiState.pendingResolveError = null;
      actions.resolveAllPending('reject');
    }
    return true;
  }
  if (action === 'review:answer_question') {
    const id = el.getAttribute('data-id');
    if (uiState.pendingResolveBusyId) return true;
    const item = (state && Array.isArray(state.pendingQueue) ? state.pendingQueue : []).find((p) => p && p.id === id);
    if (!item || typeof actions.proposeQuestionResolution !== 'function') return true;
    const raw = await modal.promptInput({
      title: '回答并入库',
      label: item.note || '',
      placeholder: '例如：是姚家请的住家保姆王姨，平时负责做饭',
      multiline: true,
      confirmText: '生成设定预览',
    });
    const answerText = String(raw == null ? '' : raw).trim();
    if (!answerText) return true;
    if (uiState.pendingResolveBusyId) return true;
    uiState.pendingResolveBusyId = id;
    uiState.pendingResolveError = null;
    viewCtx.rerender();
    try {
      const res = await actions.proposeQuestionResolution(id, { mode: 'answer', answerText });
      if (res && res.ok && Array.isArray(res.previews) && res.previews.length) {
        uiState.pendingResolveDraft = { pendingId: id, mode: 'answer', answerText, preview: res };
        uiState.pendingResolveError = null;
      } else {
        if (uiState.pendingResolveDraft && !uiState.pendingResolveDraft.isBatch && uiState.pendingResolveDraft.pendingId === id) {
          uiState.pendingResolveDraft = null;
        }
        uiState.pendingResolveError = {
          pendingId: id,
          message: (res && res.error) || '后台模型未生成有效补充项，可重试或改用「记为待解伏笔」。',
        };
      }
    } catch (err) {
      if (uiState.pendingResolveDraft && !uiState.pendingResolveDraft.isBatch && uiState.pendingResolveDraft.pendingId === id) {
        uiState.pendingResolveDraft = null;
      }
      const message = `生成补全方案异常：${(err && err.message) || err}`;
      uiState.pendingResolveError = { pendingId: id, message };
      if (modal && typeof modal.toast === 'function') modal.toast(message, 'error');
    } finally {
      uiState.pendingResolveBusyId = '';
      viewCtx.rerender();
    }
    return true;
  }
  if (action === 'review:ai_decide_question') {
    const id = el.getAttribute('data-id');
    if (!id || typeof actions.proposeQuestionResolution !== 'function') return true;
    if (uiState.pendingResolveBusyId) return true;
    uiState.pendingResolveBusyId = id;
    uiState.pendingResolveError = null;
    viewCtx.rerender();
    try {
      const res = await actions.proposeQuestionResolution(id, { mode: 'ai_decide' });
      if (res && res.ok && Array.isArray(res.previews) && res.previews.length) {
        uiState.pendingResolveDraft = { pendingId: id, mode: 'ai_decide', answerText: '', preview: res };
        uiState.pendingResolveError = null;
      } else {
        if (uiState.pendingResolveDraft && !uiState.pendingResolveDraft.isBatch && uiState.pendingResolveDraft.pendingId === id) {
          uiState.pendingResolveDraft = null;
        }
        uiState.pendingResolveError = {
          pendingId: id,
          message: (res && res.error) || '后台模型未生成有效补充项，可重试或改用「记为待解伏笔」。',
        };
      }
    } catch (err) {
      if (uiState.pendingResolveDraft && !uiState.pendingResolveDraft.isBatch && uiState.pendingResolveDraft.pendingId === id) {
        uiState.pendingResolveDraft = null;
      }
      const message = `生成补全方案异常：${(err && err.message) || err}`;
      uiState.pendingResolveError = { pendingId: id, message };
      if (modal && typeof modal.toast === 'function') modal.toast(message, 'error');
    } finally {
      uiState.pendingResolveBusyId = '';
      viewCtx.rerender();
    }
    return true;
  }
  if (action === 'review:commit_question_resolution') {
    const id = el.getAttribute('data-id');
    const draft = uiState && uiState.pendingResolveDraft;
    if (!draft || draft.isBatch || draft.pendingId !== id || !draft.preview || !Array.isArray(draft.preview.previews)) return true;
    const scope = (panelEl && panelEl.querySelector(`[data-pr-box="${id}"]`)) || panelEl;
    const approved = [];
    if (scope && typeof scope.querySelectorAll === 'function') {
      for (const chk of scope.querySelectorAll('[data-pr-pick]')) {
        if (chk.checked) {
          const idx = Number(chk.getAttribute('data-pr-pick'));
          if (draft.preview.previews[idx]) approved.push(draft.preview.previews[idx].op);
        }
      }
    }
    if (!approved.length) {
      if (modal && typeof modal.toast === 'function') modal.toast('请至少勾选 1 项补充提案', 'warn');
      return true;
    }
    if (typeof actions.commitQuestionResolution === 'function') {
      const ok = actions.commitQuestionResolution(id, approved);
      if (ok !== false) {
        pruneQuestionUi(id);
      }
    }
    viewCtx.rerender();
    return true;
  }
  if (action === 'review:cancel_question_resolution') {
    uiState.pendingResolveDraft = null;
    uiState.pendingResolveError = null;
    viewCtx.rerender();
    return true;
  }
  if (action === 'review:question_to_thread') {
    const id = el.getAttribute('data-id');
    if (typeof actions.convertPendingQuestionToThread === 'function') {
      const ok = actions.convertPendingQuestionToThread(id);
      if (ok !== false) {
        pruneQuestionUi(id);
      }
    }
    viewCtx.rerender();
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
    const id = el.getAttribute('data-id');
    pruneQuestionUi(id);
    actions.resolvePending(id, 'reject');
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
    const fi = Number(el.getAttribute('data-fi'));
    if (uiState.reviewBusyFloor === fi) return true;
    uiState.reviewBusyFloor = fi;
    uiState.reviewActionError = '';
    viewCtx.rerender();
    try {
      const res = await actions.retryFloor(fi);
      if (res && !res.ok && !res.aborted) {
        uiState.reviewActionError = `楼层 #${fi} 整理失败：${res.error || (res.refusal && res.refusal.reason) || '未知错误'}`;
      }
    } catch (err) {
      uiState.reviewActionError = `楼层 #${fi} 整理异常：${(err && err.message) || err}`;
      if (modal && typeof modal.toast === 'function') modal.toast(uiState.reviewActionError, 'error');
    } finally {
      uiState.reviewBusyFloor = null;
      viewCtx.rerender();
    }
    return true;
  }
  if (action === 'review:catchup') {
    if (uiState.reviewCatchupBusy) return true;
    uiState.reviewCatchupBusy = true;
    uiState.reviewActionError = '';
    viewCtx.rerender();
    try {
      const res = await actions.catchUpUnsynced();
      if (res && Number(res.failCount || 0) > 0) {
        uiState.reviewActionError = res.firstError
          ? `补扫有 ${res.failCount} 层失败：${res.firstError}`
          : `补扫有 ${res.failCount} 层失败，可在下方单层重试。`;
      }
    } catch (err) {
      uiState.reviewActionError = `补扫异常：${(err && err.message) || err}`;
      if (modal && typeof modal.toast === 'function') modal.toast(uiState.reviewActionError, 'error');
    } finally {
      uiState.reviewCatchupBusy = false;
      viewCtx.rerender();
    }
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
  if (action === 'review:restore_trash') {
    if (typeof actions.restoreTrashItem === 'function') {
      actions.restoreTrashItem(el.getAttribute('data-id'));
    }
    return true;
  }
  return false;
}
