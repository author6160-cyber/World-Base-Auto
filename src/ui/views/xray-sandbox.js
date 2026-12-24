/* ============================================================
 * 世界基底（自动）v4.0 · 视图⑥：注入透视镜 & 调度沙盒
 * ============================================================ */
import { escapeHtml } from '../dom.js';

export function render(viewCtx) {
  const { scheduleResult, uiState, state } = viewCtx;
  const simInput = uiState.sandboxInput || '';
  const res = uiState.sandboxResult || scheduleResult || null;
  const stats = (res && res.stats) || { totalTokens: 0, cacheFriendlyRatio: 0, budget: { totalBudget: 4000, totalUsed: 0, byBucket: {} } };
  const budget = stats.budget || { totalBudget: 4000, totalUsed: 0, byBucket: {} };
  const bb = budget.byBucket || {};
  const totalCap = Math.max(1, Number(budget.totalBudget) || 4000);
  const pct = (n) => `${Math.min(100, ((Number(n) || 0) / totalCap) * 100).toFixed(1)}%`;

  const trace = (res && res.trace) || { selectorMode: 'local', elapsedMs: 0, decisions: [], excluded: [], graphEdges: [], fullPreviewText: '' };
  const decisions = Array.isArray(trace.decisions) ? trace.decisions : [];

  const rowsHtml = decisions.length
    ? decisions.map((d) => {
        const ent = state && state.entities && state.entities[d.entityId];
        const isPinned = !!(ent && ent.flags && ent.flags.pinMode !== 'none');
        const isMuted = !!(ent && ent.flags && ent.flags.muteMode !== 'none');
        const bd = d.breakdown || {};
        const downgraded = d.finalLod !== 'dropped' && d.finalLod !== d.targetLod;
        const lodBadge = d.finalLod === 'dropped'
          ? '<span class="wb4-badge wb4-badge-danger">dropped</span>'
          : `<span class="wb4-badge ${downgraded ? 'wb4-badge-warn' : 'wb4-badge-accent'}">${escapeHtml(d.targetLod)} → ${escapeHtml(d.finalLod)}</span>`;
        return `<tr>
          <td><strong>${escapeHtml(d.name)}</strong><div class="wb4-sub">${escapeHtml((d.matchedTerms || []).join('、'))}</div></td>
          <td>${escapeHtml(d.score)}</td>
          <td>
            <span class="wb4-badge">场:${escapeHtml(bd.scene || 0)}</span>
            <span class="wb4-badge">提:${escapeHtml(bd.mention || 0)}</span>
            <span class="wb4-badge">图:${escapeHtml(bd.graph || 0)}</span>
            <span class="wb4-badge">预:${escapeHtml(bd.prewarm || 0)}</span>
            <span class="wb4-badge">温:${escapeHtml(bd.decay || 0)}</span>
          </td>
          <td>${lodBadge}<div class="wb4-sub">${escapeHtml(d.reason)}</div></td>
          <td>${escapeHtml(d.tokens)}</td>
          <td>
            <button type="button" class="wb4-btn wb4-btn-sm ${isPinned ? 'active' : ''}" data-wb4-action="xray:toggle_pin" data-id="${escapeHtml(d.entityId)}">${isPinned ? '取消钉选' : '钉选L2'}</button>
            <button type="button" class="wb4-btn wb4-btn-sm ${isMuted ? 'wb4-btn-danger' : ''}" data-wb4-action="xray:toggle_mute" data-id="${escapeHtml(d.entityId)}">${isMuted ? '解除屏蔽' : '屏蔽'}</button>
          </td>
        </tr>`;
      }).join('')
    : '<tr><td colspan="6" class="wb4-empty">暂无调度数据，可点击「试跑调度」。</td></tr>';

  return `
    <div class="wb4-card">
      <div class="wb4-card-head">
        <div class="wb4-card-info">
          <h3 class="wb4-card-title">Token 预算分布 & Prompt Cache 透视</h3>
          <div class="wb4-sub">模式：<strong>${escapeHtml(trace.selectorMode)}</strong> · 耗时 ${escapeHtml(trace.elapsedMs)}ms · 缓存稳定区占比 <strong>${escapeHtml(Math.round((stats.cacheFriendlyRatio || 0) * 100))}%</strong></div>
        </div>
        <div class="wb4-card-acts">
          <span class="wb4-badge wb4-badge-accent">总预算 ${escapeHtml(budget.totalUsed)} / ${escapeHtml(budget.totalBudget)} tok</span>
        </div>
      </div>
      <div class="wb4-stacked-bar">
        <div class="wb4-bar-seg wb4-seg-reserved" style="width:${pct(bb.reserved)}" title="基础规则与场景 ${escapeHtml(bb.reserved || 0)}"></div>
        <div class="wb4-bar-seg wb4-seg-archive" style="width:${pct(bb.archive)}" title="档案/状态 ${escapeHtml(bb.archive || 0)}"></div>
        <div class="wb4-bar-seg wb4-seg-chronicle" style="width:${pct(bb.chronicle)}" title="编年史 ${escapeHtml(bb.chronicle || 0)}"></div>
        <div class="wb4-bar-seg wb4-seg-threads" style="width:${pct(bb.threads)}" title="伏笔/方向 ${escapeHtml(bb.threads || 0)}"></div>
        <div class="wb4-bar-seg wb4-seg-index" style="width:${pct(bb.index)}" title="L0 目录 ${escapeHtml(bb.index || 0)}"></div>
      </div>
      <div class="wb4-row">
        <span class="wb4-badge">■ 预留(规则/场景): ${escapeHtml(bb.reserved || 0)}</span>
        <span class="wb4-badge wb4-badge-accent">■ 档案状态: ${escapeHtml(bb.archive || 0)}</span>
        <span class="wb4-badge wb4-badge-info">■ 编年史: ${escapeHtml(bb.chronicle || 0)}</span>
        <span class="wb4-badge wb4-badge-warn">■ 线索方向: ${escapeHtml(bb.threads || 0)}</span>
        <span class="wb4-badge wb4-badge-purple">■ L0 目录: ${escapeHtml(bb.index || 0)}</span>
      </div>
    </div>

    <div class="wb4-card">
      <div class="wb4-card-head">
        <div class="wb4-card-info"><h3 class="wb4-card-title">调度沙盒（模拟下一轮输入）</h3></div>
        <div class="wb4-card-acts">
          <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="xray:run_local">本地试跑</button>
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="xray:run_selector">含发前精筛试跑</button>
          ${uiState.sandboxResult ? '<button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="xray:clear">恢复实况</button>' : ''}
        </div>
      </div>
      <textarea class="wb4-textarea" style="min-height:60px;" data-wb4-input="xray:sim" placeholder="输入一段假设的下一轮玩家消息，实时查看选条打分与最终注入原文…">${escapeHtml(simInput)}</textarea>
    </div>

    <div class="wb4-card">
      <h3 class="wb4-card-title" style="margin-bottom:8px;">命中打分明细与升降级原因 (${decisions.length})</h3>
      <div class="wb4-table-wrap">
        <table class="wb4-table">
          <thead><tr><th>实体 / 命中词</th><th>总分</th><th>得分构成</th><th>粒度决策</th><th>Token</th><th>即时微操</th></tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    </div>

    <div class="wb4-card">
      <h3 class="wb4-card-title" style="margin-bottom:8px;">四槽位注入原文预览</h3>
      <pre class="wb4-pre">${escapeHtml(trace.fullPreviewText || '（当前四槽位均为空，不会向主 API 注入任何字符）')}</pre>
    </div>`;
}

export async function handleAction(action, el, viewCtx) {
  const { actions, uiState } = viewCtx;
  if (action === 'xray:run_local') {
    uiState.sandboxResult = await actions.runSandbox(uiState.sandboxInput || '', false);
    viewCtx.rerender();
    return true;
  }
  if (action === 'xray:run_selector') {
    uiState.sandboxResult = await actions.runSandbox(uiState.sandboxInput || '', true);
    viewCtx.rerender();
    return true;
  }
  if (action === 'xray:clear') {
    uiState.sandboxResult = null;
    viewCtx.rerender();
    return true;
  }
  if (action === 'xray:toggle_pin') {
    actions.toggleEntityPin(el.getAttribute('data-id'));
    return true;
  }
  if (action === 'xray:toggle_mute') {
    actions.toggleEntityMute(el.getAttribute('data-id'));
    return true;
  }
  return false;
}
