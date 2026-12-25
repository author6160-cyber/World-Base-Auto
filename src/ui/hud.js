/* ============================================================
 * 世界基底（自动）v5.0.0 · 精简悬浮状态球 HUD
 * ------------------------------------------------------------
 * 移除每楼层异步同步微胶囊，阅读区零干扰；仅保留可拖拽悬浮球，
 * 在有待确认项或上一轮 <world_edit> 疑似截断时显示轻巧角标。
 * ============================================================ */
import { DOM } from '../core/constants.js';
import { escapeHtml, resolveEffectiveTheme } from './dom.js';

export function createChatHud({ doc, win, getUiPrefs, onCommand } = {}) {
  let ballEl = null;
  let lastPendingCount = 0;
  let lastSyncing = false;
  let lastTruncatedAlert = false;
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

  function removeLegacyCapsules() {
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

    const badgeText = lastPendingCount > 0
      ? (lastPendingCount > 99 ? '99+' : String(lastPendingCount))
      : (lastTruncatedAlert ? '!' : '');
    const icon = lastSyncing ? '⏳' : (lastTruncatedAlert ? '⚠' : '🌐');
    const title = lastTruncatedAlert
      ? '打开世界基底（上一轮设定更新块疑似被截断）'
      : (lastPendingCount > 0 ? `打开世界基底（${lastPendingCount} 项待确认）` : '打开世界基底');
    ballEl.setAttribute('title', title);
    ballEl.innerHTML = `<span>${icon}</span>${badgeText ? `<span class="wb4-hud-badge">${escapeHtml(badgeText)}</span>` : ''}`;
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

  function syncFloorCapsules(_chatMessages = [], _statusesMap = {}, meta = {}) {
    lastPendingCount = Number(meta && meta.pendingCount) || 0;
    lastSyncing = Boolean(meta && meta.syncing);
    lastTruncatedAlert = Boolean(meta && meta.truncatedAlert);
    removeLegacyCapsules();
    mountBallIfNeeded();
  }

  function teardown() {
    for (const fn of cleanups) {
      try {
        fn();
      } catch (e) {}
    }
    cleanups = [];
    removeLegacyCapsules();
    removeBall();
  }

  return {
    syncFloorCapsules,
    teardown,
  };
}
