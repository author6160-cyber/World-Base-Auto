/* ============================================================
 * 世界基底（自动）v4.0 · 视图⑦：AI 设定工坊、渐进设定方向与开局拆解
 * ============================================================ */
import { GENRE_PRESETS, getOpLabel, getRiskLabel } from '../../core/constants.js';
import { formatWorkshopOpPreview } from '../../subapi/workshop.js';
import { escapeHtml, truncate } from '../dom.js';

export function render(viewCtx) {
  const { state, uiState } = viewCtx;
  const wsPreview = uiState.workshopPreview || null;
  const onbPreview = uiState.onboardingPreview || null;
  const goals = Object.values((state && state.goals) || {});

  const rejectedCount = wsPreview && Array.isArray(wsPreview.rejectedOps) ? wsPreview.rejectedOps.length : 0;
  const rejectedHint = rejectedCount > 0
    ? `<div class="wb4-sub" style="margin-bottom:6px;color:var(--wb4-warn);">已自动过滤 ${rejectedCount} 项无效提案（如目标条目或关系端点不存在）。</div>`
    : '';

  const wsPreviewHtml = wsPreview && Array.isArray(wsPreview.previews)
    ? `<div style="margin-top:10px;">
        <div class="wb4-row" style="justify-content:space-between;margin-bottom:6px;">
          <strong>预览变更提案（${wsPreview.previews.length} 项）</strong>
          <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="ws:commit">采纳勾选提案</button>
        </div>
        ${rejectedHint}
        ${wsPreview.previews.map((p, idx) => {
          const disp = p.display || formatWorkshopOpPreview(state, p.op, p.governance);
          const isWarn = p.governance && p.governance.decision === 'pending' && disp.isOverwrite;
          const badgeText = p.governance && p.governance.decision === 'pending'
            ? (p.op.op === 'entity_patch_canon' && !disp.isOverwrite ? '追加设定' : getRiskLabel(p.governance.riskReason))
            : '安全';
          const badgeCls = isWarn ? 'wb4-badge-warn' : (p.governance && p.governance.decision === 'pending' ? 'wb4-badge-info' : 'wb4-badge-accent');
          const checkedAttr = disp.defaultChecked !== false ? 'checked' : '';
          return `
          <label class="wb4-list-item wb4-row" style="align-items:flex-start;gap:8px;">
            <input type="checkbox" data-ws-pick="${idx}" ${checkedAttr} />
            <div style="flex:1 1 auto;">
              <div class="wb4-row"><span class="wb4-badge">${escapeHtml(getOpLabel(p.op.op))}</span> <strong>${escapeHtml(disp.title)}</strong> <span class="wb4-badge ${badgeCls}">${escapeHtml(badgeText)}</span></div>
              <div class="wb4-sub">${escapeHtml(truncate(disp.detail, 180))}</div>
            </div>
          </label>`;
        }).join('')}
      </div>`
    : '';

  const onbHtml = onbPreview && Array.isArray(onbPreview.ops)
    ? `<div style="margin-top:10px;">
        <div class="wb4-row" style="justify-content:space-between;margin-bottom:6px;">
          <strong>拆解结果（${onbPreview.ops.length} 项）</strong>
          <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="ws:onb_commit">一键建库开玩</button>
        </div>
        ${onbPreview.ops.slice(0, 20).map((op) => {
          const disp = formatWorkshopOpPreview(state, op, null);
          return `<div class="wb4-sub">· ${escapeHtml(getOpLabel(op.op))}：${escapeHtml(disp.title)}${disp.detail ? ` — ${escapeHtml(truncate(disp.detail, 60))}` : ''}</div>`;
        }).join('')}
      </div>`
    : '';

  const goalsHtml = goals.length
    ? goals.map((g) => `<div class="wb4-list-item" style="cursor:default;">
        <div class="wb4-card-head" style="margin-bottom:0;">
          <div class="wb4-card-info">
            <div class="wb4-row">
              <span class="wb4-badge ${g.done ? 'wb4-badge-accent' : 'wb4-badge-info'}">${g.done ? '已达成' : '进行中'}</span>
              ${g.cat ? `<span class="wb4-badge">${escapeHtml(g.cat)}</span>` : ''}
              <strong>${escapeHtml(g.text)}</strong>
            </div>
          </div>
          <div class="wb4-card-acts">
            <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="ws:goal_toggle" data-id="${escapeHtml(g.id)}">${g.on ? '暂停' : '启用'}</button>
            <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="ws:goal_done" data-id="${escapeHtml(g.id)}">${g.done ? '重开' : '标完成'}</button>
            <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-danger" data-wb4-action="ws:goal_del" data-id="${escapeHtml(g.id)}">删</button>
          </div>
        </div>
      </div>`).join('')
    : '<div class="wb4-empty-inline">暂无长期设定方向。</div>';

  const genreOpts = GENRE_PRESETS
    .map((p) => `<option value="${escapeHtml(p.id)}" ${(state.genrePreset || 'general') === p.id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`)
    .join('');

  const hasEntities = Object.keys((state && state.entities) || {}).length > 0;
  const collapseOnb = hasEntities && !onbPreview && !String(uiState.onboardingRaw || '').trim();
  const onbBodyHtml = `
      <div class="wb4-sub" style="margin-bottom:8px;">粘贴角色卡设定或世界观大纲，自动拆分为角色、势力、器物、关系网与伏笔。</div>
      <div class="wb4-field"><label>题材模板</label><select class="wb4-select" data-onb="genre">${genreOpts}</select></div>
      <textarea class="wb4-textarea" data-onb="raw" placeholder="粘贴大段设定文本，或点击下方读取当前角色卡描述…">${escapeHtml(uiState.onboardingRaw || '')}</textarea>
      <div class="wb4-row" style="margin-top:8px;justify-content:space-between;">
        <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="ws:onb_pull_card">读取当前角色卡</button>
        <button type="button" class="wb4-btn wb4-btn-primary" data-wb4-action="ws:onb_run" ${uiState.onboardingBusy ? 'disabled' : ''}>${uiState.onboardingBusy ? '拆解中…' : '自动拆解预览'}</button>
      </div>
      ${onbHtml}`;

  const onbCardHtml = collapseOnb
    ? `<div class="wb4-card" data-ws-onb>
        <details class="wb4-details">
          <summary>开局一键拆解（从角色卡或大纲批量建库）</summary>
          <div style="margin-top:10px;">${onbBodyHtml}</div>
        </details>
      </div>`
    : `<div class="wb4-card" data-ws-onb>
        <h3 class="wb4-card-title" style="margin-bottom:6px;">开局一键拆解</h3>
        ${onbBodyHtml}
      </div>`;

  return `
    <div class="wb4-card" data-ws-panel>
      <div class="wb4-card-head">
        <div class="wb4-card-info"><h3 class="wb4-card-title">AI 设定工坊（立即生成）</h3><div class="wb4-sub">直接让后台模型帮忙新增或修改设定，先预览确认再写入，不打断当前对话。</div></div>
      </div>
      <textarea class="wb4-textarea" data-ws="instruction" placeholder="例：给城南医院补 2 名风格鲜明的外科医生，接入现有势力关系并生成简介…">${escapeHtml(uiState.workshopInstruction || '')}</textarea>
      <div class="wb4-row" style="margin-top:8px;justify-content:flex-end;">
        <button type="button" class="wb4-btn wb4-btn-primary" data-wb4-action="ws:run" ${uiState.workshopBusy ? 'disabled' : ''}>${uiState.workshopBusy ? '生成中…' : '生成变更预览'}</button>
      </div>
      ${wsPreviewHtml}
    </div>

    <div class="wb4-card">
      <div class="wb4-card-head">
        <div class="wb4-card-info"><h3 class="wb4-card-title">长期设定方向</h3><div class="wb4-sub">写下希望逐步推进的方向，后台模型会自动留意并跟进进度。</div></div>
        <div class="wb4-card-acts"><button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="ws:goal_add">+ 新增方向</button></div>
      </div>
      ${goalsHtml}
    </div>

    ${onbCardHtml}`;
}

export async function handleAction(action, el, viewCtx) {
  const { actions, modal, uiState, panelEl } = viewCtx;
  if (action === 'ws:run') {
    if (uiState.workshopBusy) return true;
    const inp = panelEl && panelEl.querySelector('[data-ws="instruction"]');
    const instruction = inp ? inp.value.trim() : '';
    uiState.workshopInstruction = instruction;
    if (!instruction) {
      if (modal && typeof modal.toast === 'function') modal.toast('请先输入要生成的设定指令', 'warn');
      return true;
    }
    uiState.workshopBusy = true;
    viewCtx.rerender();
    try {
      const res = await actions.runWorkshop(instruction);
      if (res && res.ok) uiState.workshopPreview = res;
    } finally {
      uiState.workshopBusy = false;
      viewCtx.rerender();
    }
    return true;
  }
  if (action === 'ws:commit') {
    const pv = uiState.workshopPreview;
    if (!pv || !Array.isArray(pv.previews)) return true;
    const approved = [];
    for (const chk of panelEl.querySelectorAll('[data-ws-pick]')) {
      if (chk.checked) {
        const idx = Number(chk.getAttribute('data-ws-pick'));
        if (pv.previews[idx]) approved.push(pv.previews[idx].op);
      }
    }
    if (!approved.length) {
      if (modal && typeof modal.toast === 'function') modal.toast('请至少勾选 1 项提案', 'warn');
      return true;
    }
    const ok = actions.commitWorkshop(approved);
    if (ok !== false) {
      uiState.workshopPreview = null;
      uiState.workshopInstruction = '';
    }
    viewCtx.rerender();
    return true;
  }
  if (action === 'ws:goal_add') {
    const text = await modal.promptInput({ title: '新增渐进设定方向', placeholder: '例：让城南医院的院长逐渐暴露暗中收贿线索', multiline: true });
    if (text && text.trim()) actions.addGoal({ kind: 'auto', text: text.trim() });
    return true;
  }
  if (action === 'ws:goal_toggle') {
    actions.toggleGoal(el.getAttribute('data-id'));
    return true;
  }
  if (action === 'ws:goal_done') {
    actions.toggleGoalDone(el.getAttribute('data-id'));
    return true;
  }
  if (action === 'ws:goal_del') {
    actions.deleteGoal(el.getAttribute('data-id'));
    return true;
  }
  if (action === 'ws:onb_pull_card') {
    const text = actions.readCurrentCardLore();
    if (!text) modal.toast('当前未检测到角色卡描述', 'warn');
    else {
      uiState.onboardingRaw = text;
      viewCtx.rerender();
    }
    return true;
  }
  if (action === 'ws:onb_run') {
    if (uiState.onboardingBusy) return true;
    const rawEl = panelEl && panelEl.querySelector('[data-onb="raw"]');
    const genreEl = panelEl && panelEl.querySelector('[data-onb="genre"]');
    const raw = rawEl ? rawEl.value.trim() : '';
    uiState.onboardingRaw = raw;
    if (!raw) {
      if (modal && typeof modal.toast === 'function') modal.toast('请先粘贴设定文本或读取当前角色卡', 'warn');
      return true;
    }
    uiState.onboardingBusy = true;
    viewCtx.rerender();
    try {
      const res = await actions.runOnboarding(raw, genreEl ? genreEl.value : 'general');
      if (res && res.ok) uiState.onboardingPreview = res;
    } finally {
      uiState.onboardingBusy = false;
      viewCtx.rerender();
    }
    return true;
  }
  if (action === 'ws:onb_commit') {
    const pv = uiState.onboardingPreview;
    if (!pv) return true;
    actions.commitOnboarding(pv);
    uiState.onboardingPreview = null;
    viewCtx.rerender();
    return true;
  }
  return false;
}
