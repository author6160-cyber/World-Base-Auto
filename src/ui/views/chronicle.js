/* ============================================================
 * 世界基底（自动）v4.0 · 视图④：两级编年史时间线与伏笔/线索/任务看板
 * ============================================================ */
import { escapeHtml, truncate } from '../dom.js';

const KIND_LABELS = { foreshadow: '伏笔', clue: '线索', quest: '任务', mystery: '谜团' };
const STATUS_LABELS = { active: '活跃', dormant: '休眠', resolved: '已解', abandoned: '已弃' };

export function render(viewCtx) {
  const { state, uiState } = viewCtx;
  const events = (state && state.chronicle && Array.isArray(state.chronicle.events)) ? state.chronicle.events : [];
  const chapters = (state && state.chronicle && Array.isArray(state.chronicle.chapters)) ? state.chronicle.chapters : [];
  const expanded = uiState.expandedChapters || {};
  const unarchived = events.filter((e) => !e.chapterId);

  const chapterHtml = chapters.length
    ? chapters.map((ch) => {
        const isOpen = !!expanded[ch.id];
        const innerEvents = events.filter((e) => e.chapterId === ch.id);
        return `<div class="wb4-card" style="background:var(--wb4-bg);">
          <div class="wb4-card-head">
            <div class="wb4-card-info">
              <div class="wb4-row"><span class="wb4-badge wb4-badge-info">归档章节</span><strong>${escapeHtml(ch.title)}</strong></div>
              <div class="wb4-sub">楼层 #${escapeHtml(ch.floorRange[0])}–#${escapeHtml(ch.floorRange[1])} · 含 ${innerEvents.length} 条明细</div>
            </div>
            <div class="wb4-card-acts">
              <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="chron:toggle_chap" data-id="${escapeHtml(ch.id)}">${isOpen ? '收起明细' : '展开明细'}</button>
            </div>
          </div>
          <div class="wb4-sub" style="color:var(--wb4-text);">${escapeHtml(ch.summary)}</div>
          ${Array.isArray(ch.keyFacts) && ch.keyFacts.length ? `<div class="wb4-row" style="margin-top:6px;">${ch.keyFacts.map((f) => `<span class="wb4-badge">${escapeHtml(f)}</span>`).join('')}</div>` : ''}
          ${isOpen ? `<div style="margin-top:8px;border-top:1px solid var(--wb4-border);padding-top:6px;">${innerEvents.map((ev) => `<div class="wb4-sub" style="padding:3px 0;">· #${escapeHtml(ev.floorIndex)} <strong>${escapeHtml(ev.title)}</strong>：${escapeHtml(ev.detail)}</div>`).join('')}</div>` : ''}
        </div>`;
      }).join('')
    : '<div class="wb4-empty-inline">尚无归档章节（未归档事件达阈值后可自动/手动折叠）。</div>';

  const eventHtml = unarchived.length
    ? unarchived.slice().reverse().map((ev) => `
      <div class="wb4-list-item" style="cursor:default;">
        <div class="wb4-row" style="justify-content:space-between;">
          <span><strong>${escapeHtml(ev.title)}</strong> ${ev.visibility === 'secret' ? '<span class="wb4-badge wb4-badge-purple">🤫秘密</span>' : ''}</span>
          <span class="wb4-badge">#${escapeHtml(ev.floorIndex)}${ev.inWorldTime ? ' · ' + escapeHtml(ev.inWorldTime) : ''}</span>
        </div>
        <div class="wb4-sub" style="margin-top:3px;">${escapeHtml(ev.detail)}</div>
      </div>`).join('')
    : '<div class="wb4-empty">暂无活跃编年史事件。</div>';

  const threads = Object.values((state && state.threads) || {});
  const threadBoardHtml = ['active', 'dormant', 'resolved', 'abandoned'].map((st) => {
    const group = threads.filter((t) => t.status === st);
    if (!group.length && st !== 'active') return '';
    return `<div style="margin-bottom:10px;">
      <div class="wb4-sub" style="margin-bottom:4px;font-weight:600;">${STATUS_LABELS[st]} (${group.length})</div>
      ${group.map((t) => `
        <div class="wb4-list-item" style="cursor:default;">
          <div class="wb4-card-head" style="margin-bottom:3px;">
            <div class="wb4-card-info">
              <div class="wb4-row">
                <span class="wb4-badge wb4-badge-info">${escapeHtml(KIND_LABELS[t.kind] || t.kind)}</span>
                <strong>${escapeHtml(t.title)}</strong>
                ${t.visibility === 'secret' ? '<span class="wb4-badge wb4-badge-purple">🤫秘密</span>' : ''}
              </div>
              <div class="wb4-sub">${escapeHtml(truncate(t.detail, 80))}</div>
            </div>
            <div class="wb4-card-acts">
              <select class="wb4-select wb4-btn-sm" style="width:auto;" data-wb4-change="chron:thread_status" data-id="${escapeHtml(t.id)}">
                ${Object.entries(STATUS_LABELS).map(([k, lbl]) => `<option value="${k}" ${t.status === k ? 'selected' : ''}>${lbl}</option>`).join('')}
              </select>
            </div>
          </div>
          ${Array.isArray(t.progress) && t.progress.length ? `<div class="wb4-sub">最新进展：${escapeHtml(t.progress[t.progress.length - 1].note)}</div>` : ''}
        </div>`).join('') || '<div class="wb4-empty-inline">暂无活跃线索</div>'}
    </div>`;
  }).join('');

  return `
    <div class="wb4-split" style="grid-template-columns:minmax(0,1.2fr) minmax(280px,0.9fr);">
      <div>
        <div class="wb4-card">
          <div class="wb4-card-head">
            <div class="wb4-card-info"><h3 class="wb4-card-title">两级编年史时间线</h3><div class="wb4-sub">未归档 ${unarchived.length} 条 · 已归档 ${chapters.length} 章</div></div>
            <div class="wb4-card-acts">
              <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="chron:archive_now">一键归档早期</button>
              <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="chron:add_event">+ 手动记事</button>
            </div>
          </div>
          ${chapterHtml}
          <div style="margin-top:10px;">${eventHtml}</div>
        </div>
      </div>
      <div class="wb4-card">
        <div class="wb4-card-head">
          <div class="wb4-card-info"><h3 class="wb4-card-title">伏笔 / 线索 / 任务看板</h3></div>
          <div class="wb4-card-acts">
            <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="chron:add_thread">+ 新建线索</button>
          </div>
        </div>
        ${threadBoardHtml}
      </div>
    </div>`;
}

export async function handleAction(action, el, viewCtx) {
  const { actions, modal, uiState } = viewCtx;
  if (action === 'chron:toggle_chap') {
    const id = el.getAttribute('data-id');
    uiState.expandedChapters = uiState.expandedChapters || {};
    uiState.expandedChapters[id] = !uiState.expandedChapters[id];
    viewCtx.rerender();
    return true;
  }
  if (action === 'chron:archive_now') {
    await actions.archiveChronicleNow();
    return true;
  }
  if (action === 'chron:add_event') {
    const title = await modal.promptInput({ title: '新增编年史事件标题', placeholder: '如：码头仓库起火' });
    if (!title || !title.trim()) return true;
    const detail = await modal.promptInput({ title: '事件客观经过与结果', multiline: true });
    if (detail === null) return true;
    actions.addChronicleEventManual({ title: title.trim(), detail: detail.trim() || title.trim() });
    return true;
  }
  if (action === 'chron:add_thread') {
    const title = await modal.promptInput({ title: '新建伏笔/线索/任务', placeholder: '如：失踪的1995年底单' });
    if (!title || !title.trim()) return true;
    const detail = await modal.promptInput({ title: '详情说明（可选）', multiline: true });
    actions.addThreadManual({ kind: 'foreshadow', title: title.trim(), detail: (detail || '').trim() });
    return true;
  }
  if (action === 'chron:thread_status') {
    actions.setThreadStatus(el.getAttribute('data-id'), el.value);
    return true;
  }
  return false;
}
