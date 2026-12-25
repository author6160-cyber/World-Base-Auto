/* ============================================================
 * 世界基底（自动）v4.1 · 视图⑥：上下文调度预览与试跑
 * ============================================================ */
import { escapeHtml } from '../dom.js';

const LOD_LABELS = {
  L2: '完整详情',
  L1: '简短摘要',
  L0: '简要名片',
  dropped: '未带入',
};

const MODE_LABELS = {
  local: '本地智能挑选',
  selector: 'AI 辅助挑选',
  selector_fallback: '超时回退本地',
};

function explainReason(reason) {
  const r = String(reason || '');
  if (!r) return '';
  if (r.includes('in_scene')) return '当前在场';
  if (r.includes('pinned')) return '已设为始终详细';
  if (r.includes('protagonist')) return '当前聊天主角';
  if (r.includes('idle_budget_upgrade_L2')) return '篇幅充裕自动带入详情';
  if (r.includes('idle_budget_upgrade_L1')) return '篇幅充裕自动带入摘要';
  if (r.includes('always')) return '设为始终带入';
  if (r.includes('downgraded')) return '受篇幅上限自动精简';
  if (r.includes('budget_fit')) return '按关联度入选';
  if (r.includes('budget')) return '超出篇幅上限未带入';
  if (r.includes('selector_drop')) return 'AI 判定本轮无关';
  if (r.includes('selector_promote')) return 'AI 推荐详细带入';
  if (r.includes('overflow')) return '利用剩余篇幅补入';
  if (r.includes('score_fit') || r.includes('index_fit')) return '按关联度入选';
  return r;
}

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
        const targetLbl = LOD_LABELS[d.targetLod] || d.targetLod;
        const finalLbl = LOD_LABELS[d.finalLod] || d.finalLod;
        const lodBadge = d.finalLod === 'dropped'
          ? '<span class="wb4-badge wb4-badge-danger">未带入</span>'
          : `<span class="wb4-badge ${downgraded ? 'wb4-badge-warn' : 'wb4-badge-accent'}">${downgraded ? `${escapeHtml(targetLbl)} → ${escapeHtml(finalLbl)}` : escapeHtml(finalLbl)}</span>`;
        return `<tr>
          <td><strong>${escapeHtml(d.name)}</strong><div class="wb4-sub">${escapeHtml((d.matchedTerms || []).join('、'))}</div></td>
          <td>${escapeHtml(d.score)}</td>
          <td>
            <span class="wb4-badge">场:${escapeHtml(bd.scene || 0)}</span>
            ${bd.protagonist > 0 ? `<span class="wb4-badge">主:${escapeHtml(bd.protagonist)}</span>` : ''}
            <span class="wb4-badge">提:${escapeHtml(bd.mention || 0)}</span>
            <span class="wb4-badge">图:${escapeHtml(bd.graph || 0)}</span>
            <span class="wb4-badge">预:${escapeHtml(bd.prewarm || 0)}</span>
            <span class="wb4-badge">近:${escapeHtml(bd.decay || 0)}</span>
          </td>
          <td>${lodBadge}<div class="wb4-sub">${escapeHtml(explainReason(d.reason))}</div></td>
          <td>${escapeHtml(d.tokens)}</td>
          <td>
            <button type="button" class="wb4-btn wb4-btn-sm ${isPinned ? 'active' : ''}" data-wb4-action="xray:toggle_pin" data-id="${escapeHtml(d.entityId)}">${isPinned ? '取消固定' : '始终详细'}</button>
            <button type="button" class="wb4-btn wb4-btn-sm ${isMuted ? 'wb4-btn-danger' : ''}" data-wb4-action="xray:toggle_mute" data-id="${escapeHtml(d.entityId)}">${isMuted ? '解除屏蔽' : '屏蔽'}</button>
          </td>
        </tr>`;
      }).join('')
    : '<tr><td colspan="6" class="wb4-empty">暂无调度数据，可点击「试跑一次」。</td></tr>';

  return `
    <div class="wb4-card">
      <div class="wb4-card-head">
        <div class="wb4-card-info">
          <h3 class="wb4-card-title">上下文占用与带入预览</h3>
          <div class="wb4-sub">挑选方式：<strong>${escapeHtml(MODE_LABELS[trace.selectorMode] || trace.selectorMode)}</strong> · 耗时 ${escapeHtml(trace.elapsedMs)}ms · 稳定缓存占比 <strong>${escapeHtml(Math.round((stats.cacheFriendlyRatio || 0) * 100))}%</strong></div>
        </div>
        <div class="wb4-card-acts">
          <span class="wb4-badge wb4-badge-accent">占用 ${escapeHtml(budget.totalUsed)} / ${escapeHtml(budget.totalBudget)}</span>
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="nav:settings">← 返回设置</button>
        </div>
      </div>
      <div class="wb4-stacked-bar">
        <div class="wb4-bar-seg wb4-seg-reserved" style="width:${pct(bb.reserved)}" title="规则与当前场景 ${escapeHtml(bb.reserved || 0)}"></div>
        <div class="wb4-bar-seg wb4-seg-archive" style="width:${pct(bb.archive)}" title="档案与状态 ${escapeHtml(bb.archive || 0)}"></div>
        <div class="wb4-bar-seg wb4-seg-chronicle" style="width:${pct(bb.chronicle)}" title="编年史 ${escapeHtml(bb.chronicle || 0)}"></div>
        <div class="wb4-bar-seg wb4-seg-threads" style="width:${pct(bb.threads)}" title="伏笔与方向 ${escapeHtml(bb.threads || 0)}"></div>
        <div class="wb4-bar-seg wb4-seg-index" style="width:${pct(bb.index)}" title="简要名片目录 ${escapeHtml(bb.index || 0)}"></div>
      </div>
      <div class="wb4-row">
        <span class="wb4-badge">■ 基础规则与场景: ${escapeHtml(bb.reserved || 0)}</span>
        <span class="wb4-badge wb4-badge-accent">■ 档案与状态: ${escapeHtml(bb.archive || 0)}</span>
        <span class="wb4-badge wb4-badge-info">■ 编年史: ${escapeHtml(bb.chronicle || 0)}</span>
        <span class="wb4-badge wb4-badge-warn">■ 线索与方向: ${escapeHtml(bb.threads || 0)}</span>
        <span class="wb4-badge wb4-badge-purple">■ 简要名片目录: ${escapeHtml(bb.index || 0)}</span>
      </div>
    </div>

    <div class="wb4-card">
      <div class="wb4-card-head">
        <div class="wb4-card-info"><h3 class="wb4-card-title">模拟下一轮试跑</h3></div>
        <div class="wb4-card-acts">
          <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="xray:run_local">本地试跑</button>
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="xray:run_selector">含 AI 辅助试跑</button>
          ${uiState.sandboxResult ? '<button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="xray:clear">恢复当前</button>' : ''}
        </div>
      </div>
      <textarea class="wb4-textarea" style="min-height:60px;" data-wb4-input="xray:sim" placeholder="输入一段假设的下一轮消息，预览哪些设定会被带入…">${escapeHtml(simInput)}</textarea>
    </div>

    <div class="wb4-card">
      <h3 class="wb4-card-title" style="margin-bottom:8px;">选中明细与精简原因 (${decisions.length})</h3>
      <div class="wb4-table-wrap">
        <table class="wb4-table">
          <thead><tr><th>条目 / 命中词</th><th>关联分</th><th>得分构成</th><th>带入程度</th><th>长度</th><th>快捷调整</th></tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    </div>

    <div class="wb4-card">
      <h3 class="wb4-card-title" style="margin-bottom:8px;">最终发送给对话的设定预览</h3>
      <pre class="wb4-pre">${escapeHtml(trace.fullPreviewText || '（当前为空，不会向对话附加任何设定文本）')}</pre>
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
