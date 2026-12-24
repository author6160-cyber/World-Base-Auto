/* ============================================================
 * 世界基底（自动）v4.0 · 视图⑦：AI 设定工坊、渐进设定方向与开局拆解
 * ============================================================ */
import { GENRE_PRESETS } from '../../core/constants.js';
import { escapeHtml, truncate } from '../dom.js';

export function render(viewCtx) {
  const { state, uiState } = viewCtx;
  const wsPreview = uiState.workshopPreview || null;
  const onbPreview = uiState.onboardingPreview || null;
  const goals = Object.values((state && state.goals) || {});

  const wsPreviewHtml = wsPreview && Array.isArray(wsPreview.previews)
    ? `<div style="margin-top:10px;">
        <div class="wb4-row" style="justify-content:space-between;margin-bottom:6px;">
          <strong>预览变更提案（${wsPreview.previews.length} 项）</strong>
          <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="ws:commit">采纳勾选提案</button>
        </div>
        ${wsPreview.previews.map((p, idx) => `
          <label class="wb4-list-item wb4-row" style="align-items:flex-start;gap:8px;">
            <input type="checkbox" data-ws-pick="${idx}" checked />
            <div style="flex:1 1 auto;">
              <div class="wb4-row"><code>${escapeHtml(p.op.op)}</code> <strong>${escapeHtml(p.op.name || p.op.target || p.op.title || '')}</strong> <span class="wb4-badge ${p.governance.decision === 'pending' ? 'wb4-badge-warn' : 'wb4-badge-accent'}">${p.governance.decision === 'pending' ? escapeHtml(p.governance.riskReason) : '安全'}</span></div>
              <div class="wb4-sub">${escapeHtml(truncate(JSON.stringify(p.op), 140))}</div>
            </div>
          </label>`).join('')}
      </div>`
    : '';

  const onbHtml = onbPreview && Array.isArray(onbPreview.ops)
    ? `<div style="margin-top:10px;">
        <div class="wb4-row" style="justify-content:space-between;margin-bottom:6px;">
          <strong>拆解结果（${onbPreview.ops.length} 项）</strong>
          <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="ws:onb_commit">一键建库开玩</button>
        </div>
        ${onbPreview.ops.slice(0, 20).map((op) => `<div class="wb4-sub">· <code>${escapeHtml(op.op)}</code> ${escapeHtml(op.name || op.title || op.from || '')}</div>`).join('')}
      </div>`
    : '';

  const goalsHtml = goals.length
    ? goals.map((g) => `<div class="wb4-list-item" style="cursor:default;">
        <div class="wb4-card-head" style="margin-bottom:0;">
          <div class="wb4-card-info">
            <div class="wb4-row">
              <span class="wb4-badge ${g.done ? 'wb4-badge-accent' : 'wb4-badge-info'}">${g.done ? '已达成' : escapeHtml(g.kind)}</span>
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
    : '<div class="wb4-empty-inline">暂无渐进设定方向。</div>';

  const genreOpts = GENRE_PRESETS
    .map((p) => `<option value="${escapeHtml(p.id)}" ${(state.genrePreset || 'general') === p.id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`)
    .join('');

  return `
    <div class="wb4-card" data-ws-panel>
      <div class="wb4-card-head">
        <div class="wb4-card-info"><h3 class="wb4-card-title">即时轨道 · AI 设定工坊</h3><div class="wb4-sub">直接向副 API 下达构建/改写指令，生成预览 Diff 后落库，0 主对话消耗。</div></div>
      </div>
      <textarea class="wb4-textarea" data-ws="instruction" placeholder="例：给城南医院补 2 名风格鲜明的外科医生，接入现有势力关系网并生成别名与摘要…">${escapeHtml(uiState.workshopInstruction || '')}</textarea>
      <div class="wb4-row" style="margin-top:8px;justify-content:flex-end;">
        <button type="button" class="wb4-btn wb4-btn-primary" data-wb4-action="ws:run">生成变更预览</button>
      </div>
      ${wsPreviewHtml}
    </div>

    <div class="wb4-grid-2">
      <div class="wb4-card">
        <div class="wb4-card-head">
          <div class="wb4-card-info"><h3 class="wb4-card-title">渐进轨道 · 设定方向</h3><div class="wb4-sub">只给主 AI 轻量埋点提示，由副 API 自动跟踪达成进度。</div></div>
          <div class="wb4-card-acts"><button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="ws:goal_add">+ 新增方向</button></div>
        </div>
        ${goalsHtml}
      </div>

      <div class="wb4-card" data-ws-onb>
        <h3 class="wb4-card-title" style="margin-bottom:6px;">开局 AI 初始化向导</h3>
        <div class="wb4-sub" style="margin-bottom:8px;">粘贴角色卡设定 / 世界观大纲，自动拆解为动静分离实体、关系网与伏笔。</div>
        <div class="wb4-field"><label>题材预设</label><select class="wb4-select" data-onb="genre">${genreOpts}</select></div>
        <textarea class="wb4-textarea" data-onb="raw" placeholder="粘贴大段设定文本，或点击下方读取当前角色卡描述…">${escapeHtml(uiState.onboardingRaw || '')}</textarea>
        <div class="wb4-row" style="margin-top:8px;justify-content:space-between;">
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="ws:onb_pull_card">读取当前角色卡</button>
          <button type="button" class="wb4-btn wb4-btn-primary" data-wb4-action="ws:onb_run">自动拆解预览</button>
        </div>
        ${onbHtml}
      </div>
    </div>`;
}

export async function handleAction(action, el, viewCtx) {
  const { actions, modal, uiState, panelEl } = viewCtx;
  if (action === 'ws:run') {
    const inp = panelEl && panelEl.querySelector('[data-ws="instruction"]');
    const instruction = inp ? inp.value.trim() : '';
    uiState.workshopInstruction = instruction;
    const res = await actions.runWorkshop(instruction);
    if (res && res.ok) uiState.workshopPreview = res;
    viewCtx.rerender();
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
    actions.commitWorkshop(approved);
    uiState.workshopPreview = null;
    uiState.workshopInstruction = '';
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
    const rawEl = panelEl && panelEl.querySelector('[data-onb="raw"]');
    const genreEl = panelEl && panelEl.querySelector('[data-onb="genre"]');
    const raw = rawEl ? rawEl.value.trim() : '';
    uiState.onboardingRaw = raw;
    const res = await actions.runOnboarding(raw, genreEl ? genreEl.value : 'general');
    if (res && res.ok) uiState.onboardingPreview = res;
    viewCtx.rerender();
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
