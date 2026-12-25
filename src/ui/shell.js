/* ============================================================
 * 世界基底（自动）v4.1 · 双端自适应工作台主壳（方案 A）
 * ------------------------------------------------------------
 * 移动端优先导航架构（方案 A）：
 *   - 移动端（<=960px）：底部固定 5 格高频入口（总览 / 档案 / 图谱 / 编年史 / 更多 ≡）
 *     零横向滚动条；低频与控制功能收纳于「更多」弹出抽屉，并保留待确认角标。
 *   - 桌面端（>960px）：常驻分组左侧边栏（常用浏览 / 游玩控制 / 进阶与系统）。
 *
 * 交互与稳定性保证：
 *   - 外壳 DOM 仅挂载一次，切页不重建导航栏、不冲掉弹窗/Toast；
 *   - 第 3 代 #sheld.getBoundingClientRect().bottom -> --wb4-h 高度跟随（零焦点高度骤缩）；
 *   - 关系图谱 SVG 支持单指/鼠标拖拽平移、双指捏合缩放与桌面滚轮缩放，
 *     全部监听注册在 openCleanups，关闭/卸载时 100% 清理（零泄漏）。
 * ============================================================ */
import { DOM, WB4_VERSION } from '../core/constants.js';
import { escapeHtml, hostDoc, hostWin, resolveEffectiveTheme } from './dom.js';
import { createModalController } from './modal.js';
import * as dashboardView from './views/dashboard.js';
import * as archiveView from './views/archive.js';
import * as graphView from './views/graph.js';
import * as chronicleView from './views/chronicle.js';
import * as reviewView from './views/review-timeline.js';
import * as xrayView from './views/xray-sandbox.js';
import * as workshopView from './views/workshop.js';
import * as directorView from './views/director-view.js';
import * as settingsView from './views/settings.js';
import * as templatesView from './views/templates.js';

const VIEWS = {
  dashboard: { id: 'dashboard', icon: '📊', label: '总览', shortLabel: '总览', desc: '当前场景、状态与快捷指令', mod: dashboardView },
  archive: { id: 'archive', icon: '🗂', label: '世界档案', shortLabel: '档案', desc: '角色、势力、器物与设定管理', mod: archiveView },
  graph: { id: 'graph', icon: '🕸', label: '关系图谱', shortLabel: '图谱', desc: '角色关系 / 势力与器物归属', mod: graphView },
  chronicle: { id: 'chronicle', icon: '📜', label: '编年史', shortLabel: '编年史', desc: '剧情时间线与伏笔任务看板', mod: chronicleView },
  templates: { id: 'templates', icon: '📦', label: '模板库', shortLabel: '模板', desc: '提前搭建世界模板与人物自动挂载', mod: templatesView },
  director: { id: 'director', icon: '🎬', label: '导演干预', shortLabel: '导演', desc: '本轮指令、上帝模式与出场微调', mod: directorView },
  review: { id: 'review', icon: '⚖', label: '待确认与回溯', shortLabel: '待确认', desc: '变更确认、快照与历史回退', mod: reviewView },
  workshop: { id: 'workshop', icon: '🛠', label: 'AI 工坊', shortLabel: '工坊', desc: '一键生成、设定方向与开局拆解', mod: workshopView },
  xray: { id: 'xray', icon: '🔬', label: '调度预览', shortLabel: '预览', desc: '上下文占用与带入模拟试跑', mod: xrayView },
  settings: { id: 'settings', icon: '⚙', label: '设置', shortLabel: '设置', desc: '后台模型、主题与备份', mod: settingsView },
};

const PRIMARY_NAV_IDS = ['dashboard', 'archive', 'graph', 'chronicle', 'review', 'workshop', 'templates', 'settings'];
const PRIMARY_MOBILE_TABS = ['dashboard', 'archive', 'graph', 'chronicle'];
const SECONDARY_MOBILE_TABS = ['review', 'workshop', 'templates', 'settings'];

const NAV_GROUPS = [
  { title: '世界浏览', ids: ['dashboard', 'archive', 'graph', 'chronicle'] },
  { title: '辅助工具', ids: ['review', 'workshop', 'templates', 'settings'] },
];

export function createWorkbenchShell({ doc: customDoc = null, win: customWin = null, getContextData, actions } = {}) {
  const W = hostWin(customWin);
  const D = customDoc || hostDoc(customWin);

  let panelEl = null;
  let shellEl = null;
  let topbarEl = null;
  let bannerSlotEl = null;
  let workspaceEl = null;
  let navEl = null;
  let mainEl = null;
  let mobileTabbarEl = null;
  let moreDrawerEl = null;
  let navButtons = new Map();
  let mobileTabButtons = new Map();
  let reviewBadgeEl = null;
  let mobileMoreBadgeEl = null;
  let mobileMoreBtnEl = null;
  let lastNavIdsKey = '';
  let lastRenderedTab = '';
  let styleLinkEl = null;
  let modal = null;
  let fallbackToastHost = null;
  const fallbackToastTimers = new Set();
  let isOpen = false;
  let openCleanups = [];
  let pendingTimers = new Set();
  let suppressGraphClickUntil = 0;

  const uiState = {
    tab: 'dashboard',
    archiveCatId: 'all',
    archiveFilter: 'all',
    archiveQuery: '',
    archiveSelectedId: '',
    graphMode: 'character',
    graphFilter: 'all',
    graphZoom: 1,
    graphPanX: 0,
    graphPanY: 0,
    graphSelectedId: '',
    directorScope: 'character',
    dashDirectorExpanded: false,
    dashCatchupError: '',
    settingsAdvOpen: false,
    testingSlot: '',
    slotTestResult: null,
    expandedChapters: {},
    chronicleArchiveBusy: false,
    chronicleArchiveError: '',
    reviewSubTab: 'pending',
    pendingResolveError: null,
    reviewActionError: '',
    reviewCatchupBusy: false,
    reviewBusyFloor: null,
    sandboxInput: '',
    sandboxResult: null,
    workshopInstruction: '',
    workshopPreview: null,
    workshopError: '',
    workshopNotice: '',
    onboardingRaw: '',
    onboardingPreview: null,
    onboardingError: '',
    onboardingNotice: '',
    presetExtract: null,
    tplPickerOpen: false,
    tplPickerKind: 'full',
    moreDrawerOpen: false,
  };

  function ensureStylesheet() {
    if (!D || !D.head || (styleLinkEl && styleLinkEl.parentNode)) return;
    const id = 'wb4-theme-css';
    if (D.getElementById && D.getElementById(id)) {
      styleLinkEl = D.getElementById(id);
      return;
    }
    try {
      const link = D.createElement('link');
      link.id = id;
      link.rel = 'stylesheet';
      link.href = new URL(`./theme.css?v=${WB4_VERSION}`, import.meta.url).href;
      D.head.appendChild(link);
      styleLinkEl = link;
    } catch (e) {}
  }

  function makeViewCtx() {
    const data = typeof getContextData === 'function' ? getContextData() : {};
    return {
      ...data,
      uiState,
      actions,
      modal,
      panelEl,
      rerender,
    };
  }

  function syncPanelH() {
    if (!panelEl || !D) return;
    try {
      const vh = (W && W.innerHeight) || 0;
      let h = vh || 800;
      const sheld = typeof D.querySelector === 'function' ? D.querySelector('#sheld') : null;
      if (sheld && typeof sheld.getBoundingClientRect === 'function') {
        const b = sheld.getBoundingClientRect().bottom;
        if (b > 0 && (!vh || b <= vh + 1)) h = b;
      }
      panelEl.style.setProperty('--wb4-h', `${Math.max(200, Math.round(h))}px`);
    } catch (e) {}
  }

  function scheduleSync() {
    syncPanelH();
    for (const delay of [80, 320]) {
      const t = setTimeout(() => {
        pendingTimers.delete(t);
        if (isOpen) syncPanelH();
      }, delay);
      pendingTimers.add(t);
    }
  }

  function updateGraphViewBox(svgEl) {
    if (!svgEl || typeof svgEl.setAttribute !== 'function') return;
    const width = Number(svgEl.getAttribute('data-base-w')) || 760;
    const height = Number(svgEl.getAttribute('data-base-h')) || 440;
    const z = Math.max(0.5, Math.min(3.0, Number(uiState.graphZoom) || 1));
    const vw = width / z;
    const vh = height / z;
    const maxPanX = width * 0.85;
    const maxPanY = height * 0.85;
    const px = Math.max(-maxPanX, Math.min(maxPanX, Number(uiState.graphPanX) || 0));
    const py = Math.max(-maxPanY, Math.min(maxPanY, Number(uiState.graphPanY) || 0));
    uiState.graphPanX = px;
    uiState.graphPanY = py;
    const vx = (width - vw) / 2 - px;
    const vy = (height - vh) / 2 - py;
    svgEl.setAttribute('viewBox', `${vx.toFixed(1)} ${vy.toFixed(1)} ${vw.toFixed(1)} ${vh.toFixed(1)}`);
  }

  function bindGraphInteractions() {
    if (!panelEl || typeof panelEl.addEventListener !== 'function') return;
    const activePointers = new Map();
    let dragSvg = null;
    let dragWrap = null;
    let dragMoved = false;
    let startX = 0;
    let startY = 0;
    let startPanX = 0;
    let startPanY = 0;
    let pinchStartDist = 0;
    let pinchStartZoom = 1;

    const getSvgFromEvent = (ev) => {
      const t = ev.target;
      if (!t || typeof t.closest !== 'function') return null;
      return t.closest('[data-wb4-graph-svg]');
    };

    const stopDragging = () => {
      if (dragWrap && dragWrap.classList) dragWrap.classList.remove('wb4-dragging');
      if (dragMoved) suppressGraphClickUntil = Date.now() + 260;
      dragSvg = null;
      dragWrap = null;
      dragMoved = false;
      pinchStartDist = 0;
    };

    const onPointerDown = (ev) => {
      const svg = getSvgFromEvent(ev);
      if (!svg) return;
      activePointers.set(ev.pointerId, { x: ev.clientX || 0, y: ev.clientY || 0 });
      if (activePointers.size === 1) {
        dragSvg = svg;
        dragWrap = svg.parentNode && svg.parentNode.classList ? svg.parentNode : null;
        dragMoved = false;
        startX = ev.clientX || 0;
        startY = ev.clientY || 0;
        startPanX = Number(uiState.graphPanX) || 0;
        startPanY = Number(uiState.graphPanY) || 0;
      } else if (activePointers.size === 2) {
        const pts = Array.from(activePointers.values());
        pinchStartDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
        pinchStartZoom = Number(uiState.graphZoom) || 1;
        dragMoved = true;
      }
    };

    const onPointerMove = (ev) => {
      if (!activePointers.has(ev.pointerId) || !dragSvg) return;
      activePointers.set(ev.pointerId, { x: ev.clientX || 0, y: ev.clientY || 0 });

      if (activePointers.size >= 2 && pinchStartDist > 0) {
        if (ev.preventDefault) ev.preventDefault();
        const pts = Array.from(activePointers.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
        uiState.graphZoom = Math.max(0.5, Math.min(3.0, pinchStartZoom * (dist / pinchStartDist)));
        updateGraphViewBox(dragSvg);
        return;
      }

      const dx = (ev.clientX || 0) - startX;
      const dy = (ev.clientY || 0) - startY;
      if (!dragMoved && (Math.abs(dx) > 6 || Math.abs(dy) > 6)) {
        dragMoved = true;
        if (dragWrap && dragWrap.classList) dragWrap.classList.add('wb4-dragging');
      }
      if (!dragMoved) return;
      if (ev.preventDefault) ev.preventDefault();
      const rect = typeof dragSvg.getBoundingClientRect === 'function' ? dragSvg.getBoundingClientRect() : { width: 760, height: 440 };
      const baseW = Number(dragSvg.getAttribute('data-base-w')) || 760;
      const baseH = Number(dragSvg.getAttribute('data-base-h')) || 440;
      const z = Math.max(0.5, Math.min(3.0, Number(uiState.graphZoom) || 1));
      const scaleX = (baseW / z) / Math.max(1, rect.width || baseW);
      const scaleY = (baseH / z) / Math.max(1, rect.height || baseH);
      uiState.graphPanX = startPanX + dx * scaleX;
      uiState.graphPanY = startPanY + dy * scaleY;
      updateGraphViewBox(dragSvg);
    };

    const onPointerEnd = (ev) => {
      activePointers.delete(ev.pointerId);
      if (activePointers.size === 0) {
        stopDragging();
      } else if (activePointers.size === 1) {
        const pt = Array.from(activePointers.values())[0];
        startX = pt.x;
        startY = pt.y;
        startPanX = Number(uiState.graphPanX) || 0;
        startPanY = Number(uiState.graphPanY) || 0;
        pinchStartDist = 0;
      }
    };

    const onWheel = (ev) => {
      const svg = getSvgFromEvent(ev);
      if (!svg) return;
      if (ev.preventDefault) ev.preventDefault();
      const delta = (ev.deltaY || 0) < 0 ? 0.15 : -0.15;
      uiState.graphZoom = Math.max(0.5, Math.min(3.0, (Number(uiState.graphZoom) || 1) + delta));
      updateGraphViewBox(svg);
    };

    panelEl.addEventListener('pointerdown', onPointerDown);
    panelEl.addEventListener('wheel', onWheel, { passive: false });
    openCleanups.push(() => {
      panelEl.removeEventListener('pointerdown', onPointerDown);
      panelEl.removeEventListener('wheel', onWheel);
    });
    if (W && typeof W.addEventListener === 'function') {
      W.addEventListener('pointermove', onPointerMove);
      W.addEventListener('pointerup', onPointerEnd);
      W.addEventListener('pointercancel', onPointerEnd);
      openCleanups.push(() => {
        W.removeEventListener('pointermove', onPointerMove);
        W.removeEventListener('pointerup', onPointerEnd);
        W.removeEventListener('pointercancel', onPointerEnd);
      });
    }
  }

  function bindOpenListeners() {
    unbindOpenListeners();
    if (!W) return;

    const onResize = () => scheduleSync();
    const onKeyDown = (ev) => {
      if (!isOpen) return;
      if ((ev.ctrlKey || ev.metaKey) && String(ev.key || '').toLowerCase() === 'k') {
        if (ev.preventDefault) ev.preventDefault();
        openCommandSearch();
        return;
      }
      if (ev.key === 'Escape') {
        if (modal && modal.hasActiveModal && modal.hasActiveModal()) {
          modal.dismissActive();
          return;
        }
        if (uiState.moreDrawerOpen) {
          uiState.moreDrawerOpen = false;
          syncMoreDrawer(null, 0);
          return;
        }
        if (modal) modal.closeAll();
        close();
      }
    };

    if (typeof W.addEventListener === 'function') {
      W.addEventListener('resize', onResize);
      W.addEventListener('orientationchange', onResize);
      W.addEventListener('keydown', onKeyDown);
      openCleanups.push(() => {
        W.removeEventListener('resize', onResize);
        W.removeEventListener('orientationchange', onResize);
        W.removeEventListener('keydown', onKeyDown);
      });
    }

    const vv = W.visualViewport;
    if (vv && typeof vv.addEventListener === 'function') {
      vv.addEventListener('resize', onResize);
      vv.addEventListener('scroll', onResize);
      openCleanups.push(() => {
        vv.removeEventListener('resize', onResize);
        vv.removeEventListener('scroll', onResize);
      });
    }

    const sheld = D && typeof D.querySelector === 'function' ? D.querySelector('#sheld') : null;
    if (W.ResizeObserver && sheld) {
      const ro = new W.ResizeObserver(onResize);
      ro.observe(sheld);
      openCleanups.push(() => {
        try { ro.disconnect(); } catch (e) {}
      });
    }

    bindGraphInteractions();
  }

  function unbindOpenListeners() {
    for (const t of pendingTimers) clearTimeout(t);
    pendingTimers.clear();
    for (const fn of openCleanups) {
      try { fn(); } catch (e) {}
    }
    openCleanups = [];
  }

  function openCommandSearch() {
    const viewCtx = makeViewCtx();
    modal.openCommandSearch({
      state: viewCtx.state,
      onSelect({ type, id }) {
        uiState.moreDrawerOpen = false;
        if (type === 'tab' && VIEWS[id]) {
          uiState.tab = id;
        } else if (type === 'entity') {
          uiState.tab = 'archive';
          uiState.archiveSelectedId = id;
        } else if (type === 'event' || type === 'thread') {
          uiState.tab = 'chronicle';
        }
        rerender();
      },
    });
  }

  function syncMoreDrawer(visibleIds, pendingCount) {
    if (!moreDrawerEl) return;
    if (!uiState.moreDrawerOpen) {
      moreDrawerEl.classList.add('wb4-hidden');
      return;
    }
    const visSet = new Set(Array.isArray(visibleIds) ? visibleIds : Object.keys(VIEWS));
    const secondary = SECONDARY_MOBILE_TABS.filter((id) => visSet.has(id) && VIEWS[id]);
    const tilesHtml = secondary.map((id) => {
      const v = VIEWS[id];
      const badge = id === 'review' && pendingCount > 0 ? `<span class="wb4-nav-badge">${pendingCount}</span>` : '';
      return `<button type="button" class="wb4-more-tile ${uiState.tab === id ? 'active' : ''}" data-wb4-action="nav:${id}">
        <div class="wb4-row" style="justify-content:space-between;width:100%;">
          <span class="wb4-more-tile-title">${v.icon} ${escapeHtml(v.label)}</span>
          ${badge}
        </div>
        <div class="wb4-sub">${escapeHtml(v.desc)}</div>
      </button>`;
    }).join('');
    moreDrawerEl.innerHTML = `
      <div class="wb4-more-backdrop" data-wb4-action="shell:close_more"></div>
      <div class="wb4-more-sheet" role="dialog" aria-label="更多功能">
        <div class="wb4-row" style="justify-content:space-between;margin-bottom:10px;">
          <strong style="font-size:14px;">更多功能</strong>
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="shell:close_more">收起</button>
        </div>
        <div class="wb4-more-grid">${tilesHtml}</div>
      </div>`;
    moreDrawerEl.classList.remove('wb4-hidden');
  }

  function bindPanelDelegation(el) {
    el.addEventListener('click', async (ev) => {
      // 仅点击遮罩本体时关闭，避免祖先容器误拦截子按钮
      if (ev.target === el) {
        close();
        return;
      }
      const rawTarget = ev.target;
      const target = rawTarget && (rawTarget.nodeType === 1 || typeof rawTarget.closest === 'function')
        ? rawTarget
        : (rawTarget && (rawTarget.parentElement || rawTarget.parentNode));
      if (!target || typeof target.closest !== 'function') return;
      const btn = target.closest('[data-wb4-action]');
      if (!btn || btn === el) return;
      const action = btn.getAttribute('data-wb4-action') || '';

      if ((action === 'graph:node' || action === 'graph:edge') && Date.now() < suppressGraphClickUntil) {
        return;
      }

      if (action === 'shell:close') {
        close();
        return;
      }
      if (action === 'shell:search') {
        openCommandSearch();
        return;
      }
      if (action === 'shell:theme') {
        actions.cycleTheme();
        rerender();
        return;
      }
      if (action === 'shell:toggle_more') {
        uiState.moreDrawerOpen = !uiState.moreDrawerOpen;
        const viewCtx = makeViewCtx();
        const state = viewCtx.state;
        const pendingCount = (state && Array.isArray(state.pendingQueue)) ? state.pendingQueue.length : 0;
        syncMoreDrawer(PRIMARY_NAV_IDS, pendingCount);
        return;
      }
      if (action === 'shell:close_more') {
        uiState.moreDrawerOpen = false;
        syncMoreDrawer(null, 0);
        return;
      }
      if (action.startsWith('nav:')) {
        const nextTab = action.slice(4);
        if (nextTab === 'director') {
          uiState.tab = 'dashboard';
          uiState.dashDirectorExpanded = true;
          uiState.moreDrawerOpen = false;
          rerender();
          return;
        }
        if (VIEWS[nextTab]) {
          uiState.tab = nextTab;
          uiState.moreDrawerOpen = false;
          rerender();
        }
        return;
      }
      if (action === 'shell:exit_tpl_edit') {
        if (actions.exitTemplateEditMode) actions.exitTemplateEditMode();
        rerender();
        return;
      }
      if (action === 'shell:apply_persona_tpl') {
        const viewCtx = makeViewCtx();
        const notice = viewCtx.personaNotice;
        if (notice && notice.template) {
          const ok = await modal.confirm({
            title: `换成模板《${notice.template.name}》`,
            message: '会用该模板的副本替换当前聊天的世界设定（原有设定会自动存为安全快照，可随时还原）。',
            confirmText: '确认替换',
          });
          if (ok && actions.applyTemplateToChat) actions.applyTemplateToChat(notice.template.id);
        }
        return;
      }
      if (action === 'shell:dismiss_persona_notice') {
        const viewCtx = makeViewCtx();
        const notice = viewCtx.personaNotice;
        if (notice && actions.dismissPersonaNotice) actions.dismissPersonaNotice(notice.key);
        rerender();
        return;
      }

      const activeView = VIEWS[uiState.tab] || VIEWS.dashboard;
      const viewCtx = makeViewCtx();
      try {
        // 允许总览内快捷调用待确认与导演动作
        if (action.startsWith('review:')) {
          await reviewView.handleAction(action, btn, viewCtx);
          return;
        }
        if (action.startsWith('dir:') && uiState.tab !== 'director') {
          await directorView.handleAction(action, btn, viewCtx);
          return;
        }
        if (action.startsWith('dash:') && uiState.tab !== 'dashboard') {
          await dashboardView.handleAction(action, btn, viewCtx);
          return;
        }
        if (activeView.mod && typeof activeView.mod.handleAction === 'function') {
          await activeView.mod.handleAction(action, btn, viewCtx);
        }
      } catch (err) {
        try { console.error('[wb4]', err); } catch (e) {}
        if (modal) modal.toast(`操作失败：${(err && err.message) || err}`, 'error');
      }
    });

    el.addEventListener('change', async (ev) => {
      const target = ev.target;
      if (!target || !target.getAttribute) return;
      const chAct = target.getAttribute('data-wb4-change');
      if (!chAct) return;
      const activeView = VIEWS[uiState.tab] || VIEWS.dashboard;
      try {
        if (chAct.startsWith('dir:') && uiState.tab !== 'director') {
          await directorView.handleAction(chAct, target, makeViewCtx());
          return;
        }
        if (activeView.mod && typeof activeView.mod.handleAction === 'function') {
          await activeView.mod.handleAction(chAct, target, makeViewCtx());
        }
      } catch (err) {
        try { console.error('[wb4]', err); } catch (e) {}
        if (modal) modal.toast(`操作失败：${(err && err.message) || err}`, 'error');
      }
    });

    el.addEventListener('input', (ev) => {
      const target = ev.target;
      if (!target || !target.getAttribute) return;
      const inpAct = target.getAttribute('data-wb4-input');
      if (inpAct === 'arch:query') {
        uiState.archiveQuery = target.value;
        archiveView.refreshEntityList(panelEl, makeViewCtx());
      } else if (inpAct === 'xray:sim') {
        uiState.sandboxInput = target.value;
      }
    });
  }

  function syncNav(visibleIds, pendingCount) {
    if (!navEl || !D) return;
    const visSet = new Set(visibleIds);
    const idsKey = visibleIds.join(',');
    if (idsKey !== lastNavIdsKey) {
      const prevTop = Number(navEl.scrollTop) || 0;
      while (navEl.children && navEl.children.length) {
        navEl.removeChild(navEl.children[0]);
      }
      navButtons.clear();
      reviewBadgeEl = null;

      for (const group of NAV_GROUPS) {
        const gIds = group.ids.filter((id) => visSet.has(id) && VIEWS[id]);
        if (!gIds.length) continue;
        const gLabel = D.createElement('div');
        gLabel.className = 'wb4-nav-group-title';
        gLabel.textContent = group.title;
        navEl.appendChild(gLabel);

        for (const id of gIds) {
          const v = VIEWS[id];
          const btn = D.createElement('button');
          btn.type = 'button';
          btn.className = 'wb4-nav-item';
          btn.setAttribute('data-wb4-action', `nav:${id}`);
          btn.setAttribute('data-wb4-nav-id', id);

          const iconSpan = D.createElement('span');
          iconSpan.textContent = v.icon;
          btn.appendChild(iconSpan);

          const labelSpan = D.createElement('span');
          labelSpan.textContent = v.label;
          btn.appendChild(labelSpan);

          if (id === 'review') {
            reviewBadgeEl = D.createElement('span');
            reviewBadgeEl.className = 'wb4-nav-badge';
            reviewBadgeEl.style.display = 'none';
            btn.appendChild(reviewBadgeEl);
          }

          navEl.appendChild(btn);
          navButtons.set(id, btn);
        }
      }

      navEl.scrollTop = prevTop;
      lastNavIdsKey = idsKey;
    }

    for (const [id, btn] of navButtons.entries()) {
      if (id === uiState.tab) btn.classList.add('active');
      else btn.classList.remove('active');
    }

    if (reviewBadgeEl) {
      if (pendingCount > 0) {
        reviewBadgeEl.textContent = String(pendingCount);
        reviewBadgeEl.style.display = '';
      } else {
        reviewBadgeEl.style.display = 'none';
      }
    }

    // 移动端固定 5 格底栏
    const inSecondary = SECONDARY_MOBILE_TABS.includes(uiState.tab);
    for (const [id, btn] of mobileTabButtons.entries()) {
      if (id === uiState.tab) btn.classList.add('active');
      else btn.classList.remove('active');
    }
    if (mobileMoreBtnEl) {
      if (inSecondary || uiState.moreDrawerOpen) mobileMoreBtnEl.classList.add('active');
      else mobileMoreBtnEl.classList.remove('active');
    }
    if (mobileMoreBadgeEl) {
      if (pendingCount > 0) {
        mobileMoreBadgeEl.textContent = String(pendingCount > 99 ? '99+' : pendingCount);
        mobileMoreBadgeEl.style.display = '';
      } else {
        mobileMoreBadgeEl.style.display = 'none';
      }
    }
  }

  function buildMobileTabbar() {
    const bar = D.createElement('nav');
    bar.className = 'wb4-mobile-tabbar';
    bar.setAttribute('aria-label', '主导航');
    mobileTabButtons.clear();

    for (const id of PRIMARY_MOBILE_TABS) {
      const v = VIEWS[id];
      const btn = D.createElement('button');
      btn.type = 'button';
      btn.className = 'wb4-mobile-tab';
      btn.setAttribute('data-wb4-action', `nav:${id}`);
      btn.setAttribute('data-wb4-tab-id', id);

      const icon = D.createElement('span');
      icon.className = 'wb4-mobile-tab-icon';
      icon.textContent = v.icon;
      btn.appendChild(icon);

      const lbl = D.createElement('span');
      lbl.className = 'wb4-mobile-tab-label';
      lbl.textContent = v.shortLabel;
      btn.appendChild(lbl);

      bar.appendChild(btn);
      mobileTabButtons.set(id, btn);
    }

    mobileMoreBtnEl = D.createElement('button');
    mobileMoreBtnEl.type = 'button';
    mobileMoreBtnEl.className = 'wb4-mobile-tab';
    mobileMoreBtnEl.setAttribute('data-wb4-action', 'shell:toggle_more');
    mobileMoreBtnEl.setAttribute('data-wb4-tab-id', 'more');

    const moreIcon = D.createElement('span');
    moreIcon.className = 'wb4-mobile-tab-icon';
    moreIcon.textContent = '≡';
    mobileMoreBtnEl.appendChild(moreIcon);

    const moreLbl = D.createElement('span');
    moreLbl.className = 'wb4-mobile-tab-label';
    moreLbl.textContent = '更多';
    mobileMoreBtnEl.appendChild(moreLbl);

    mobileMoreBadgeEl = D.createElement('span');
    mobileMoreBadgeEl.className = 'wb4-mobile-tab-badge';
    mobileMoreBadgeEl.style.display = 'none';
    mobileMoreBtnEl.appendChild(mobileMoreBadgeEl);

    bar.appendChild(mobileMoreBtnEl);
    return bar;
  }

  function ensurePanelMounted() {
    if (!D || !D.body) return null;
    ensureStylesheet();
    if (!panelEl || !panelEl.parentNode) {
      panelEl = D.createElement('div');
      panelEl.id = DOM.PANEL_ID;
      panelEl.className = 'wb4-hidden';

      shellEl = D.createElement('div');
      shellEl.className = 'wb4-shell';

      topbarEl = D.createElement('header');
      topbarEl.className = 'wb4-topbar';

      bannerSlotEl = D.createElement('div');
      bannerSlotEl.className = 'wb4-banner-slot';

      workspaceEl = D.createElement('div');
      workspaceEl.className = 'wb4-workspace';

      navEl = D.createElement('nav');
      navEl.className = 'wb4-nav';

      mainEl = D.createElement('main');
      mainEl.className = 'wb4-main';

      mobileTabbarEl = buildMobileTabbar();

      moreDrawerEl = D.createElement('div');
      moreDrawerEl.className = 'wb4-more-drawer wb4-hidden';

      workspaceEl.appendChild(navEl);
      workspaceEl.appendChild(mainEl);
      shellEl.appendChild(topbarEl);
      shellEl.appendChild(bannerSlotEl);
      shellEl.appendChild(workspaceEl);
      shellEl.appendChild(mobileTabbarEl);
      shellEl.appendChild(moreDrawerEl);
      panelEl.appendChild(shellEl);

      D.body.appendChild(panelEl);
      modal = createModalController(panelEl, D);
      bindPanelDelegation(panelEl);
      lastNavIdsKey = '';
      lastRenderedTab = '';
    }
    return panelEl;
  }

  function rerender() {
    if (!panelEl || !isOpen) return;
    const viewCtx = makeViewCtx();
    const { uiPrefs, state, editingTemplate, personaNotice, syncing } = viewCtx;
    const effectiveTheme = resolveEffectiveTheme(uiPrefs && uiPrefs.theme, W);
    panelEl.setAttribute('data-wb4-theme', effectiveTheme);

    const tabChanged = uiState.tab !== lastRenderedTab;
    const prevMainScroll = mainEl ? (Number(mainEl.scrollTop) || 0) : 0;
    const savedScrolls = new Map();
    if (!tabChanged && mainEl && typeof mainEl.querySelectorAll === 'function') {
      for (const node of mainEl.querySelectorAll('[data-wb4-scroll-key]')) {
        const key = typeof node.getAttribute === 'function' ? node.getAttribute('data-wb4-scroll-key') : '';
        if (!key) continue;
        savedScrolls.set(key, {
          left: Number(node.scrollLeft) || 0,
          top: Number(node.scrollTop) || 0,
        });
      }
    }

    const pendingCount = (state && Array.isArray(state.pendingQueue)) ? state.pendingQueue.length : 0;
    const visibleIds = PRIMARY_NAV_IDS;

    let bannerHtml = '';
    if (editingTemplate && editingTemplate.name) {
      bannerHtml = `<div class="wb4-banner wb4-banner-edit">
        <span>📝 正在编辑全局模板《${escapeHtml(editingTemplate.name)}》（独立于当前聊天，修改实时保存至模板库）</span>
        <div class="wb4-row" style="gap:6px;">
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="nav:templates">回到模板库</button>
          <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="shell:exit_tpl_edit">完成并返回当前聊天</button>
        </div>
      </div>`;
    } else if (personaNotice && personaNotice.template) {
      const pName = (personaNotice.who && personaNotice.who.name) || '当前人物';
      const tName = personaNotice.template.name;
      bannerHtml = `<div class="wb4-banner">
        <span>当前人物「${escapeHtml(pName)}」绑定了模板《${escapeHtml(tName)}》（切人物不会自动覆盖本聊天设定）。</span>
        <div class="wb4-row" style="gap:6px;">
          <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="shell:apply_persona_tpl">换成《${escapeHtml(tName)}》</button>
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="shell:dismiss_persona_notice">忽略</button>
        </div>
      </div>`;
    }

    const activeView = VIEWS[uiState.tab] || VIEWS.dashboard;
    const bodyHtml = activeView.mod.render(viewCtx);

    if (topbarEl) {
      topbarEl.innerHTML = `
        <div class="wb4-brand">
          <span class="wb4-brand-dot"></span>
          <span class="wb4-brand-title">世界基底 v${escapeHtml(WB4_VERSION)}</span>
          ${syncing ? '<span class="wb4-badge wb4-badge-info">⏳ 整理中</span>' : ''}
        </div>
        <div class="wb4-topbar-actions">
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="shell:search">搜索<span class="wb4-hide-mobile"> Ctrl+K</span></button>
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="shell:theme">${effectiveTheme === 'dark' ? '☀ 浅色' : '🌙 暗色'}</button>
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="shell:close">关闭</button>
        </div>`;
    }

    if (bannerSlotEl) {
      bannerSlotEl.innerHTML = bannerHtml;
    }

    syncNav(visibleIds, pendingCount);
    syncMoreDrawer(visibleIds, pendingCount);

    const restoredNodes = [];
    if (mainEl) {
      mainEl.innerHTML = bodyHtml;
      mainEl.scrollTop = tabChanged ? 0 : prevMainScroll;
      if (!tabChanged && savedScrolls.size && typeof mainEl.querySelectorAll === 'function') {
        for (const node of mainEl.querySelectorAll('[data-wb4-scroll-key]')) {
          const key = typeof node.getAttribute === 'function' ? node.getAttribute('data-wb4-scroll-key') : '';
          const pos = key ? savedScrolls.get(key) : null;
          if (!pos) continue;
          if (pos.left > 0) node.scrollLeft = pos.left;
          if (pos.top > 0) node.scrollTop = pos.top;
          restoredNodes.push({ node, pos });
        }
      }
    }

    lastRenderedTab = uiState.tab;
    syncPanelH();

    if (restoredNodes.length) {
      const reapply = () => {
        for (const { node, pos } of restoredNodes) {
          if (!node || node.isConnected === false) continue;
          if (pos.left > 0 && (Number(node.scrollLeft) || 0) === 0) node.scrollLeft = pos.left;
          if (pos.top > 0 && (Number(node.scrollTop) || 0) === 0) node.scrollTop = pos.top;
        }
      };
      reapply();
      if (W && typeof W.requestAnimationFrame === 'function') {
        W.requestAnimationFrame(reapply);
      }
    }
  }

  function open(tab = null) {
    const el = ensurePanelMounted();
    if (!el) return;
    if (tab && VIEWS[tab]) {
      uiState.tab = tab;
      uiState.moreDrawerOpen = false;
    }
    isOpen = true;
    el.classList.remove('wb4-hidden');
    bindOpenListeners();
    rerender();
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    uiState.moreDrawerOpen = false;
    uiState.tplPickerOpen = false;
    uiState.tplPickerName = '';
    uiState.tplPickerChecked = [];
    if (actions && typeof actions.exitTemplateEditMode === 'function') {
      actions.exitTemplateEditMode({ silent: true });
    }
    unbindOpenListeners();
    if (modal) modal.closeAll();
    if (moreDrawerEl) moreDrawerEl.classList.add('wb4-hidden');
    if (panelEl) panelEl.classList.add('wb4-hidden');
  }

  function showFallbackToast(message, kind = 'info', durationMs = null) {
    if (!D || !D.body || typeof D.createElement !== 'function') return;
    if (!fallbackToastHost || !fallbackToastHost.parentNode) {
      fallbackToastHost = D.createElement('div');
      fallbackToastHost.className = 'wb4-toast-host';
      D.body.appendChild(fallbackToastHost);
    }
    const theme = (panelEl && typeof panelEl.getAttribute === 'function' && panelEl.getAttribute('data-wb4-theme')) || 'dark';
    fallbackToastHost.setAttribute('data-wb4-theme', theme === 'light' ? 'light' : 'dark');
    const ms = durationMs == null
      ? (kind === 'error' ? 7000 : (kind === 'warn' ? 5500 : 3000))
      : durationMs;
    const el = D.createElement('div');
    el.className = `wb4-toast wb4-toast-${kind}`;
    el.textContent = String(message == null ? '' : message);
    let t = null;
    const removeNow = () => {
      if (t) {
        clearTimeout(t);
        fallbackToastTimers.delete(t);
        t = null;
      }
      if (el.parentNode) el.parentNode.removeChild(el);
    };
    if (typeof el.addEventListener === 'function') el.addEventListener('click', removeNow);
    fallbackToastHost.appendChild(el);
    t = setTimeout(removeNow, ms);
    fallbackToastTimers.add(t);
  }

  function showToast(message, kind = 'info', durationMs = null) {
    if (modal && typeof modal.toast === 'function') {
      modal.toast(message, kind, durationMs);
      return;
    }
    showFallbackToast(message, kind, durationMs);
  }

  function teardown() {
    close();
    if (modal) modal.teardown();
    modal = null;
    for (const t of fallbackToastTimers) clearTimeout(t);
    fallbackToastTimers.clear();
    if (fallbackToastHost && fallbackToastHost.parentNode) fallbackToastHost.parentNode.removeChild(fallbackToastHost);
    fallbackToastHost = null;
    if (panelEl && panelEl.parentNode) panelEl.parentNode.removeChild(panelEl);
    panelEl = null;
    shellEl = null;
    topbarEl = null;
    bannerSlotEl = null;
    workspaceEl = null;
    navEl = null;
    mainEl = null;
    mobileTabbarEl = null;
    moreDrawerEl = null;
    reviewBadgeEl = null;
    mobileMoreBadgeEl = null;
    mobileMoreBtnEl = null;
    navButtons.clear();
    mobileTabButtons.clear();
    lastNavIdsKey = '';
    lastRenderedTab = '';
    if (styleLinkEl && styleLinkEl.parentNode) styleLinkEl.parentNode.removeChild(styleLinkEl);
    styleLinkEl = null;
  }

  return {
    open,
    close,
    rerender,
    teardown,
    isOpen: () => isOpen,
    getUiState: () => uiState,
    getModal: () => modal,
    showToast,
    syncPanelH,
  };
}
