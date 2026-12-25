/* ============================================================
 * 世界基底（自动）v4.0 · 主聊天区非侵入 HUD（楼层微胶囊 + 悬浮状态球）
 * ------------------------------------------------------------
 * 严守安全红线：
 *   - 微胶囊仅作为 .mes_text 同级兄弟节点挂载，绝不改动 chat[i].mes 或 .mes_text；
 *   - 悬浮球可拖拽并夹取到视口内，关闭/卸载时 100% 移除监听与 DOM 节点。
 * ============================================================ */
import { DOM } from '../core/constants.js';
import { floorKeyOf } from '../core/schema.js';
import { escapeHtml, resolveEffectiveTheme } from './dom.js';

const STATUS_META = {
  idle: { icon: '○', label: '未同步' },
  queued: { icon: '⋯', label: '排队中' },
  syncing: { icon: '⏳', label: '同步中' },
  ok: { icon: '✓', label: '已同步' },
  pending_review: { icon: '⚠', label: '待确认' },
  refused: { icon: '🛡', label: '后台模型拒答' },
  error: { icon: '✕', label: '同步失败' },
  skipped: { icon: '⤳', label: '已跳过' },
};

export function renderFloorCapsuleHtml(floorKey, floorIndex, statusRec = null, opts = {}) {
  const rec = statusRec || { status: 'idle', appliedCount: 0, pendingCount: 0, summaries: [], refusalReason: '', error: '' };
  const st = STATUS_META[rec.status] ? rec.status : 'idle';
  const meta = STATUS_META[st];
  const expanded = !!opts.expanded;
  const theme = opts.theme === 'light' ? 'light' : 'dark';

  const parts = [`${meta.icon} ${meta.label}`];
  if (rec.appliedCount > 0) parts.push(`+${rec.appliedCount}变更`);
  if (rec.pendingCount > 0) parts.push(`${rec.pendingCount}待确认`);
  if (rec.usedWrapperRetry) parts.push('已重试');
  if (st === 'refused' && rec.refusalReason) parts.push(rec.refusalReason.slice(0, 26));
  if (st === 'error' && rec.error) parts.push(rec.error.slice(0, 26));

  let detailHtml = '';
  if (expanded) {
    const emptyHint = (st === 'idle' && Number(floorIndex) === 0)
      ? '一楼开场白默认不自动分析；准备好模板或设定后可点「分析本楼」手动提取，或直接开始对话。'
      : '本楼层暂无记录明细。';
    const sumHtml = Array.isArray(rec.summaries) && rec.summaries.length
      ? `<ul style="margin:0 0 8px 16px;padding:0;">${rec.summaries.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ul>`
      : `<div style="margin-bottom:8px;opacity:.8;">${escapeHtml(rec.refusalReason || rec.error || emptyHint)}</div>`;
    const acts = [];
    acts.push(`<button type="button" class="wb4-btn wb4-btn-sm" data-wb4-hud-act="retry" data-fk="${escapeHtml(floorKey)}" data-fi="${escapeHtml(floorIndex)}">${st === 'idle' ? '分析本楼' : '重新整理'}</button>`);
    if (st === 'refused' || st === 'error' || st === 'idle') {
      acts.push(`<button type="button" class="wb4-btn wb4-btn-sm" data-wb4-hud-act="quick_note" data-fk="${escapeHtml(floorKey)}" data-fi="${escapeHtml(floorIndex)}">快速补记</button>`);
      acts.push(`<button type="button" class="wb4-btn wb4-btn-sm" data-wb4-hud-act="skip" data-fk="${escapeHtml(floorKey)}" data-fi="${escapeHtml(floorIndex)}">跳过</button>`);
    }
    if (rec.pendingCount > 0) {
      acts.push(`<button type="button" class="wb4-btn wb4-btn-sm" data-wb4-hud-act="open_review" data-fk="${escapeHtml(floorKey)}" data-fi="${escapeHtml(floorIndex)}">去确认</button>`);
    }
    if (rec.appliedCount > 0) {
      acts.push(`<button type="button" class="wb4-btn wb4-btn-sm" data-wb4-hud-act="undo_floor" data-fk="${escapeHtml(floorKey)}" data-fi="${escapeHtml(floorIndex)}">撤销本层</button>`);
    }
    detailHtml = `<div class="wb4-capsule-detail">${sumHtml}<div class="wb4-row">${acts.join('')}</div></div>`;
  }

  return `<div class="wb4-capsule wb4-capsule-${escapeHtml(st)}" data-wb4-theme="${theme}" data-wb4-fk="${escapeHtml(floorKey)}" data-wb4-fi="${escapeHtml(floorIndex)}">
    <button type="button" class="wb4-capsule-bar" data-wb4-hud-toggle="${escapeHtml(floorKey)}">${escapeHtml(parts.join(' · '))}</button>
    ${detailHtml}
  </div>`;
}

export function createChatHud({ doc, win, getUiPrefs, onCommand } = {}) {
  const expandedKeys = new Set();
  let ballEl = null;
  let lastChat = [];
  let lastStatuses = {};
  let lastPendingCount = 0;
  let lastSyncing = false;
  let cleanups = [];
  let dragging = false;
  let dragMoved = false;
  let startX = 0;
  let startY = 0;
  let startRight = 18;
  let startBottom = 88;

  function themeNow() {
    const prefs = typeof getUiPrefs === 'function' ? getUiPrefs() : { theme: 'dark' };
    return resolveEffectiveTheme(prefs && prefs.theme, win);
  }

  function removeCapsules() {
    if (!doc || typeof doc.querySelectorAll !== 'function') return;
    for (const el of doc.querySelectorAll('.wb4-capsule')) {
      if (el.parentNode) el.parentNode.removeChild(el);
    }
  }

  function removeBall() {
    if (ballEl && ballEl.parentNode) ballEl.parentNode.removeChild(ballEl);
    ballEl = null;
  }

  function mountBallIfNeeded() {
    const prefs = typeof getUiPrefs === 'function' ? getUiPrefs() : { showHudBall: true, hudBallPos: { right: 18, bottom: 88 } };
    if (!prefs || prefs.showHudBall === false || !doc || !doc.body) {
      removeBall();
      return;
    }
    if (!ballEl || !ballEl.parentNode) {
      ballEl = doc.createElement('div');
      ballEl.id = DOM.HUD_BALL_ID;
      ballEl.setAttribute('role', 'button');
      ballEl.setAttribute('title', '打开世界基底');
      doc.body.appendChild(ballEl);
      bindBallDrag(ballEl);
    }
    const pos = prefs.hudBallPos || { right: 18, bottom: 88 };
    ballEl.setAttribute('data-wb4-theme', themeNow());
    ballEl.style.right = `${pos.right}px`;
    ballEl.style.bottom = `${pos.bottom}px`;
    ballEl.innerHTML = `<span>${lastSyncing ? '⏳' : '🌐'}</span>${lastPendingCount > 0 ? `<span class="wb4-hud-badge">${escapeHtml(lastPendingCount > 99 ? '99+' : lastPendingCount)}</span>` : ''}`;
  }

  function bindBallDrag(el) {
    const onDown = (ev) => {
      dragging = true;
      dragMoved = false;
      startX = ev.clientX || 0;
      startY = ev.clientY || 0;
      const prefs = typeof getUiPrefs === 'function' ? getUiPrefs() : { hudBallPos: { right: 18, bottom: 88 } };
      startRight = (prefs.hudBallPos && prefs.hudBallPos.right) || 18;
      startBottom = (prefs.hudBallPos && prefs.hudBallPos.bottom) || 88;
    };
    const onMove = (ev) => {
      if (!dragging || !ballEl) return;
      const dx = (ev.clientX || 0) - startX;
      const dy = (ev.clientY || 0) - startY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) dragMoved = true;
      const vw = (win && win.innerWidth) || 1200;
      const vh = (win && win.innerHeight) || 800;
      const nextRight = Math.max(8, Math.min(vw - 54, startRight - dx));
      const nextBottom = Math.max(12, Math.min(vh - 54, startBottom - dy));
      ballEl.style.right = `${Math.round(nextRight)}px`;
      ballEl.style.bottom = `${Math.round(nextBottom)}px`;
    };
    const onUp = () => {
      if (!dragging) return;
      dragging = false;
      if (dragMoved && ballEl && typeof onCommand === 'function') {
        const right = parseInt(ballEl.style.right, 10) || 18;
        const bottom = parseInt(ballEl.style.bottom, 10) || 88;
        onCommand('hud_ball_move', { right, bottom });
      }
    };
    const onClick = () => {
      if (dragMoved) return;
      if (typeof onCommand === 'function') onCommand('open_workbench', {});
    };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('click', onClick);
    if (win && typeof win.addEventListener === 'function') {
      win.addEventListener('pointermove', onMove);
      win.addEventListener('pointerup', onUp);
      cleanups.push(() => {
        win.removeEventListener('pointermove', onMove);
        win.removeEventListener('pointerup', onUp);
      });
    }
    cleanups.push(() => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('click', onClick);
    });
  }

  function bindCapsuleDelegation() {
    if (!doc || typeof doc.addEventListener !== 'function') return;
    const onClick = (ev) => {
      const target = ev.target;
      if (!target || typeof target.closest !== 'function') return;
      const toggle = target.closest('[data-wb4-hud-toggle]');
      if (toggle) {
        const fk = toggle.getAttribute('data-wb4-hud-toggle');
        if (expandedKeys.has(fk)) expandedKeys.delete(fk);
        else expandedKeys.add(fk);
        syncFloorCapsules(lastChat, lastStatuses, { pendingCount: lastPendingCount, syncing: lastSyncing });
        return;
      }
      const actBtn = target.closest('[data-wb4-hud-act]');
      if (actBtn && typeof onCommand === 'function') {
        onCommand(actBtn.getAttribute('data-wb4-hud-act'), {
          floorKey: actBtn.getAttribute('data-fk') || '',
          floorIndex: Number(actBtn.getAttribute('data-fi')),
        });
      }
    };
    doc.addEventListener('click', onClick);
    cleanups.push(() => doc.removeEventListener('click', onClick));
  }

  function syncFloorCapsules(chatMessages = [], statusesMap = {}, meta = {}) {
    lastChat = Array.isArray(chatMessages) ? chatMessages : [];
    lastStatuses = statusesMap && typeof statusesMap === 'object' ? statusesMap : {};
    lastPendingCount = Number(meta.pendingCount) || 0;
    lastSyncing = !!meta.syncing;

    mountBallIfNeeded();

    const prefs = typeof getUiPrefs === 'function' ? getUiPrefs() : { showFloorCapsules: true, floorCapsuleMode: 'issues' };
    const capsuleMode = ['issues', 'all', 'off'].includes(prefs && prefs.floorCapsuleMode)
      ? prefs.floorCapsuleMode
      : (prefs && prefs.showFloorCapsules === false ? 'off' : 'issues');
    if (capsuleMode === 'off') {
      removeCapsules();
      return;
    }
    if (!doc || typeof doc.querySelector !== 'function') return;

    const ISSUE_STATUSES = new Set(['syncing', 'queued', 'pending_review', 'refused', 'error']);
    const theme = themeNow();
    for (let i = 0; i < lastChat.length; i++) {
      const msg = lastChat[i];
      if (!msg || msg.is_user) continue;
      const mesEl = doc.querySelector(`#chat .mes[mesid="${i}"]`);
      if (!mesEl) continue;
      const fk = floorKeyOf(msg);
      const rec = lastStatuses[fk] || null;
      const existing = mesEl.querySelector('.wb4-capsule');
      const shouldShow = capsuleMode === 'all' || !!(rec && ISSUE_STATUSES.has(rec.status));
      if (!shouldShow) {
        if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
        continue;
      }
      const html = renderFloorCapsuleHtml(fk, i, rec, { expanded: expandedKeys.has(fk), theme });
      if (existing) {
        if (existing.outerHTML !== html) existing.outerHTML = html;
      } else {
        const wrapper = doc.createElement('div');
        wrapper.innerHTML = html;
        const node = wrapper.firstElementChild;
        if (node) mesEl.appendChild(node);
      }
    }
  }

  bindCapsuleDelegation();

  function teardown() {
    for (const fn of cleanups) {
      try { fn(); } catch (e) {}
    }
    cleanups = [];
    removeCapsules();
    removeBall();
    expandedKeys.clear();
  }

  return {
    syncFloorCapsules,
    refreshBall: mountBallIfNeeded,
    teardown,
  };
}
