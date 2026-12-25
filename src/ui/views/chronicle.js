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
    : '';

  const eventHtml = unarchived.length
    ? unarchived.slice().reverse().map((ev) => `
      <div class="wb4-list-item" style="cursor:default;">
        <div class="wb4-row" style="justify-content:space-between;">
          <span><strong>${escapeHtml(ev.title)}</strong> ${ev.visibility === 'secret' ? '<span class="wb4-badge wb4-badge-purple">🤫秘密</span>' : ''}</span>
          <span class="wb4-row" style="gap:6px;">
            <span class="wb4-badge">#${escapeHtml(ev.floorIndex)}${ev.inWorldTime ? ' · ' + escapeHtml(ev.inWorldTime) : ''}</span>
            <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-danger" data-wb4-action="chron:del_event" data-id="${escapeHtml(ev.id)}">删</button>
          </span>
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
              <select class="wb4-select wb4-btn-sm wb4-select-inline" data-wb4-change="chron:thread_status" data-id="${escapeHtml(t.id)}">
                ${Object.entries(STATUS_LABELS).map(([k, lbl]) => `<option value="${k}" ${t.status === k ? 'selected' : ''}>${lbl}</option>`).join('')}
              </select>
              <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-danger" data-wb4-action="chron:del_thread" data-id="${escapeHtml(t.id)}">删</button>
            </div>
          </div>
          ${Array.isArray(t.progress) && t.progress.length ? `<div class="wb4-sub">最新进展：${escapeHtml(t.progress[t.progress.length - 1].note)}</div>` : ''}
        </div>`).join('') || '<div class="wb4-empty-inline">暂无活跃线索</div>'}
    </div>`;
  }).join('');

  const archiveBusy = !!uiState.chronicleArchiveBusy;
  const archiveErrHtml = uiState.chronicleArchiveError
    ? `<div class="wb4-inline-alert wb4-inline-alert-error" data-chron-error role="alert">
        <div class="wb4-inline-alert-text"><strong>归档失败：</strong>${escapeHtml(uiState.chronicleArchiveError)}</div>
        <div class="wb4-inline-alert-acts">
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="chron:archive_now" ${archiveBusy ? 'disabled' : ''}>重试</button>
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="chron:clear_error">关闭</button>
        </div>
      </div>`
    : '';

  return `
    <div class="wb4-split wb4-split-chronicle">
      <div>
        <div class="wb4-card">
          <div class="wb4-card-head">
            <div class="wb4-card-info"><h3 class="wb4-card-title">编年史时间线</h3><div class="wb4-sub">${chapters.length ? `未归档 ${unarchived.length} 条 · 已归档 ${chapters.length} 章` : `共 ${unarchived.length} 条记录`}</div></div>
            <div class="wb4-card-acts">
              ${unarchived.length >= 8 ? `<button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="chron:archive_now" ${archiveBusy ? 'disabled' : ''}>${archiveBusy ? '归档中…' : '归档早期'}</button>` : ''}
              <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="chron:add_event">+ 手动记事</button>
            </div>
          </div>
          ${archiveErrHtml}
          ${chapterHtml}
          <div style="${chapterHtml || archiveErrHtml ? 'margin-top:10px;' : ''}">${eventHtml}</div>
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
  const { state, actions, modal, uiState } = viewCtx;
  if (action === 'chron:clear_error') {
    uiState.chronicleArchiveError = '';
    viewCtx.rerender();
    return true;
  }
  if (action === 'chron:toggle_chap') {
    const id = el.getAttribute('data-id');
    uiState.expandedChapters = uiState.expandedChapters || {};
    uiState.expandedChapters[id] = !uiState.expandedChapters[id];
    viewCtx.rerender();
    return true;
  }
  if (action === 'chron:archive_now') {
    if (uiState.chronicleArchiveBusy) return true;
    uiState.chronicleArchiveBusy = true;
    uiState.chronicleArchiveError = '';
    viewCtx.rerender();
    try {
      const res = await actions.archiveChronicleNow();
      if (!res || !res.ok) {
        uiState.chronicleArchiveError = (res && res.error) || '章节归档失败，请检查模型设置后重试。';
      }
    } catch (err) {
      uiState.chronicleArchiveError = `章节归档异常：${(err && err.message) || err}`;
      if (modal && typeof modal.toast === 'function') modal.toast(uiState.chronicleArchiveError, 'error');
    } finally {
      uiState.chronicleArchiveBusy = false;
      viewCtx.rerender();
    }
    return true;
  }
  if (action === 'chron:add_event') {
    if (typeof modal.promptChronicleEvent === 'function') {
      const res = await modal.promptChronicleEvent({ defaultTime: (state && state.scene && state.scene.inWorldTime) || '' });
      if (res && res.title) actions.addChronicleEventManual(res);
    } else {
      const title = await modal.promptInput({ title: '新增编年史事件标题', placeholder: '如：码头仓库起火' });
      if (!title || !title.trim()) return true;
      actions.addChronicleEventManual({ title: title.trim(), detail: title.trim() });
    }
    return true;
  }
  if (action === 'chron:del_event') {
    const id = el.getAttribute('data-id');
    const ev = (state && state.chronicle && state.chronicle.events || []).find((e) => e.id === id);
    if (!ev) return true;
    const ok = await modal.confirm({ title: `删除事件「${ev.title}」`, message: '确认从编年史中删除这条事件？', danger: true });
    if (ok && typeof actions.deleteChronicleEventManual === 'function') {
      actions.deleteChronicleEventManual(id);
      modal.toast('已删除事件', 'info');
    }
    return true;
  }
  if (action === 'chron:add_thread') {
    if (typeof modal.promptThread === 'function') {
      const res = await modal.promptThread();
      if (res && res.title) actions.addThreadManual(res);
    } else {
      const title = await modal.promptInput({ title: '新建伏笔/线索/任务', placeholder: '如：失踪的1995年底单' });
      if (!title || !title.trim()) return true;
      actions.addThreadManual({ kind: 'foreshadow', title: title.trim(), detail: '' });
    }
    return true;
  }
  if (action === 'chron:del_thread') {
    const id = el.getAttribute('data-id');
    const th = state && state.threads && state.threads[id];
    if (!th) return true;
    const ok = await modal.confirm({ title: `删除「${th.title}」`, message: '确认删除这条伏笔/线索/任务？', danger: true });
    if (ok && typeof actions.deleteThreadManual === 'function') {
      actions.deleteThreadManual(id);
      modal.toast('已删除线索', 'info');
    }
    return true;
  }
  if (action === 'chron:thread_status') {
    actions.setThreadStatus(el.getAttribute('data-id'), el.value);
    return true;
  }
  return false;
}
