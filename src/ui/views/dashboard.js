/* ============================================================
 * 世界基底（自动）v5.0 · 视图①：总览与快捷控制中心
 * ------------------------------------------------------------
 * 聚焦主 API 自动维护状态、世界规模、快捷导演指令/上帝模式、
 * 待确认提醒、活跃伏笔与设定方向进度。
 * ============================================================ */
import { getRiskLabel } from '../../core/constants.js';
import { floorKeyOf, getEntityRole, resolvePendingTargetDisplay } from '../../core/schema.js';
import { WE_OPEN_RE, getGoalProgress, isGoalAlive } from '../../core/world-edit.js';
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
    const scopedEntities = allEntities
      .filter((e) => getEntityRole(state, e) === scope)
      .sort((a, b) => {
        const ao = (fpSet.has(a.id) || faSet.has(a.id)) ? 1 : 0;
        const bo = (fpSet.has(b.id) || faSet.has(b.id)) ? 1 : 0;
        if (ao !== bo) return bo - ao;
        return a.name.localeCompare(b.name, 'zh-CN');
      });
    const scopeLabel = DIR_SCOPE_META.find(([k]) => k === scope)?.[1] || '角色';
    const ovRows = scopedEntities.map((e) => `
      <div class="wb4-row" style="justify-content:space-between;padding:5px 0;border-bottom:1px solid var(--wb4-border);">
        <span>${escapeHtml(e.name)}</span>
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

function findLatestNonOpeningAi(chatMessages) {
  if (!Array.isArray(chatMessages)) return null;
  for (let i = chatMessages.length - 1; i >= 1; i--) {
    const m = chatMessages[i];
    if (!m || m.is_user || typeof m.mes !== 'string') continue;
    let hasPrevUser = false;
    for (let j = 0; j < i; j++) {
      if (chatMessages[j] && chatMessages[j].is_user) {
        hasPrevUser = true;
        break;
      }
    }
    if (hasPrevUser) return { index: i, msg: m };
  }
  return null;
}

function formatLastTurnStatus(report, mainApiAutoEdit, chatMessages, hasGoals, opsLog) {
  if (mainApiAutoEdit === false) {
    return { text: '主 API 自动维护已暂停', tone: 'muted', canReparse: false };
  }
  const latestAi = findLatestNonOpeningAi(chatMessages);
  if (latestAi && WE_OPEN_RE.test(latestAi.msg.mes)) {
    const fk = floorKeyOf(latestAi.msg);
    const patched = Boolean(opsLog && opsLog.patches && opsLog.patches[fk]);
    const basisIdx = opsLog && Number.isFinite(Number(opsLog.basisFloorIndex)) ? Number(opsLog.basisFloorIndex) : -1;
    const basisKey = String((opsLog && opsLog.basisFloorKey) || '');
    const bakedInBasis = latestAi.index < basisIdx
      || (latestAi.index === basisIdx && (!basisKey || basisKey === fk));
    const scannedThisFloor = Boolean(
      report
      && report.floorKey === fk
      && (Number(report.pendingCount || 0) > 0 || Number(report.blockedCount || 0) > 0 || report.truncated)
    );
    if (!patched && !bakedInBasis && !scannedThisFloor) {
      return {
        text: `⚠ 检测到最新回复（楼层 #${latestAi.index}）含未读取的 <world_edit> 区块`,
        tone: 'warn',
        canReparse: true,
      };
    }
  }
  if (!report) {
    return { text: '等待主 API 回复后自动记录变更（零额外调用）', tone: 'muted', canReparse: false };
  }
  const floorTag = Number.isInteger(Number(report.floorIndex)) && Number(report.floorIndex) >= 0
    ? `（楼层 #${Number(report.floorIndex)}）`
    : '';
  if (report.truncated) {
    return { text: `⚠ 上一轮${floorTag}<world_edit> 疑似被截断，建议重新生成或编辑该楼层补全`, tone: 'warn', canReparse: false };
  }
  const applied = Number(report.appliedCount || 0);
  const pend = Number(report.pendingCount || 0);
  const blk = Number(report.blockedCount || 0);
  if (applied > 0) {
    const sums = Array.isArray(report.summaries) && report.summaries.length
      ? report.summaries.slice(0, 4).join('；')
      : `${applied} 项更新`;
    const extra = [
      pend > 0 ? `${pend} 项待确认` : '',
      blk > 0 ? `${blk} 行被拦截` : '',
    ].filter(Boolean).join(' · ');
    return { text: `上一轮已自动写入：${sums}${extra ? `（${extra}）` : ''}`, tone: 'ok', canReparse: false };
  }
  if (pend > 0 || blk > 0) {
    const parts = [];
    if (pend > 0) parts.push(`${pend} 项待确认`);
    if (blk > 0) parts.push(`${blk} 行被拦截`);
    return { text: `上一轮${floorTag}无自动写入（${parts.join(' · ')}）`, tone: 'warn', canReparse: false };
  }
  if (report.foundBlock === false) {
    if (hasGoals) {
      return {
        text: `⚠ 上一轮${floorTag}主 API 未输出 <world_edit> 区块（仍有设定方向待落实，可重新生成或检查预设结尾格式）`,
        tone: 'warn',
        canReparse: false,
      };
    }
    return {
      text: `上一轮${floorTag}主 API 未输出 <world_edit> 区块（若本轮确有重要变化，可重新生成或在楼层末尾补写）`,
      tone: 'muted',
      canReparse: false,
    };
  }
  return { text: '上一轮无变更', tone: 'muted', canReparse: false };
}

export function render(viewCtx) {
  const { state, opsLog, chatMessages, uiState, uiPrefs } = viewCtx;
  const entities = (state && state.entities) || {};
  const activeThreads = Object.values((state && state.threads) || {}).filter((t) => t && t.status === 'active').slice(0, 6);
  const activeGoals = Object.values((state && state.goals) || {}).filter((g) => isGoalAlive(state, g));
  const allPending = (state && Array.isArray(state.pendingQueue) ? state.pendingQueue : []);
  const pending = allPending.slice(0, 4);
  const totalEntities = Object.keys(entities).length;
  const totalRels = Object.keys((state && state.relations) || {}).length;
  const report = (viewCtx && viewCtx.lastTurnReport) || (opsLog && opsLog.lastTurnReport) || null;
  const mainApiAutoEdit = !(uiPrefs && uiPrefs.mainApiAutoEdit === false);
  const statusInfo = formatLastTurnStatus(report, mainApiAutoEdit, chatMessages, activeGoals.length > 0, opsLog);

  const statusColor = statusInfo.tone === 'warn'
    ? 'var(--wb4-warn)'
    : (statusInfo.tone === 'ok' ? 'var(--wb4-accent)' : 'var(--wb4-muted)');

  const overviewHtml = `
    <div class="wb4-card" data-dash-overview>
      <div class="wb4-card-head">
        <div class="wb4-card-info">
          <h3 class="wb4-card-title">世界概览与主 API 维护状态</h3>
          <div class="wb4-sub" data-dash-last-report style="color:${statusColor};margin-top:2px;">${escapeHtml(statusInfo.text)}</div>
        </div>
        <div class="wb4-card-acts">
          ${statusInfo.canReparse ? '<button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="dash:reparse_latest">读取本楼写入</button>' : ''}
          <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="dash:new_entity">+ 新建条目</button>
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="nav:workshop">打开工坊</button>
        </div>
      </div>
      <div class="wb4-grid-3">
        <div><div class="wb4-sub">总条目</div><strong>${totalEntities}</strong></div>
        <div><div class="wb4-sub">总关系</div><strong>${totalRels}</strong></div>
        <div><div class="wb4-sub">进行中设定方向</div><strong>${activeGoals.length}</strong></div>
      </div>
    </div>`;

  const quickDirHtml = renderIntegratedDirector(state, chatMessages, uiState);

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
                     <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="review:reject" data-id="${escapeHtml(p.id)}">${p.riskReason === 'BLOCKED_LINE' ? '忽略' : '先不管'}</button>`}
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
    : '<div class="wb4-empty-inline">暂无活跃伏笔/线索</div>';

  const goalHtml = activeGoals.length
    ? `<div style="margin-top:8px;">${activeGoals.slice(0, 5).map((g) => {
        const pr = getGoalProgress(state, g);
        const kindLabel = g.kind === 'build' ? '建设' : (g.kind === 'modify' ? '修改' : '方向');
        const badgeText = pr ? `已新增 ${pr.added}/${pr.need} 条` : kindLabel;
        return `<div class="wb4-row" style="justify-content:space-between;padding:4px 0;border-bottom:1px solid var(--wb4-border);gap:6px;">
          <span>${escapeHtml(truncate(g.text, 44))}</span>
          <span class="wb4-badge ${pr ? 'wb4-badge-info' : ''}">${escapeHtml(badgeText)}</span>
        </div>`;
      }).join('')}</div>`
    : '';

  const onboardingHtml = (totalEntities === 0 && !(viewCtx && viewCtx.editingTemplate))
    ? `<div class="wb4-card wb4-banner-soft">
        <div class="wb4-card-head" style="margin-bottom:0;">
          <div class="wb4-card-info">
            <h3 class="wb4-card-title">还没准备好开局设定？</h3>
            <div class="wb4-sub">直接开始对话也会由主 API 在回复末尾通过 &lt;world_edit&gt; 自动建库；你也可以去「模板库」提前挂载模板，或用「AI 工坊」一键拆解角色卡。</div>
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
        <div class="wb4-card-info"><h3 class="wb4-card-title">${activeGoals.length ? '设定方向与活跃伏笔' : '活跃伏笔与线索'}</h3></div>
        <div class="wb4-card-acts">
          ${activeGoals.length ? '<button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="nav:workshop">管理方向</button>' : ''}
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="nav:chronicle">编年史</button>
        </div>
      </div>
      ${goalHtml}
      ${threadHtml}
    </div>`;

  return `
    ${overviewHtml}
    ${onboardingHtml}
    ${quickDirHtml}
    ${pendingCardHtml ? `<div class="wb4-grid-2">${pendingCardHtml}${threadsCard}</div>` : threadsCard}`;
}

export async function handleAction(action, el, viewCtx) {
  const { actions, modal, uiState, panelEl } = viewCtx;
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
  if (action === 'dash:reparse_latest') {
    if (typeof actions.reparseLatestFloor === 'function') actions.reparseLatestFloor();
    return true;
  }
  return false;
}
