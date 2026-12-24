/* ============================================================
 * 世界基底（自动）v4.0 · 双端自适应工作台主壳
 * ------------------------------------------------------------
 * 稳定性与防泄漏铁律：
 *   1. 第 3 代 #sheld.getBoundingClientRect().bottom -> --wb4-h 高度跟随；
 *   2. 面板每次 close() / teardown() 时 100% 解除所有 window/doc/visualViewport
 *      监听、定时器和 ResizeObserver（彻底根治 v3.2.0 泄漏）；
 *   3. 严格区分遮罩自身点击（close）与子按钮点击（action）；
 *   4. 全部用户输入与动态文本经由各视图 escapeHtml() 转义渲染。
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

const VIEWS = {
  dashboard: { id: 'dashboard', icon: '📊', label: '仪表盘', mod: dashboardView },
  archive: { id: 'archive', icon: '🗂', label: '世界档案', mod: archiveView },
  graph: { id: 'graph', icon: '🕸', label: '关系图谱', mod: graphView },
  chronicle: { id: 'chronicle', icon: '📜', label: '编年史', mod: chronicleView },
  review: { id: 'review', icon: '⚖', label: '待审/时光', mod: reviewView },
  xray: { id: 'xray', icon: '🔬', label: '透视镜', mod: xrayView },
  workshop: { id: 'workshop', icon: '🛠', label: '工坊/方向', mod: workshopView },
  director: { id: 'director', icon: '🎬', label: '导演干预', mod: directorView },
  settings: { id: 'settings', icon: '⚙', label: '设置', mod: settingsView },
};

const NAV_ORDER = ['dashboard', 'archive', 'graph', 'chronicle', 'review', 'xray', 'workshop', 'director', 'settings'];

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
  let navButtons = new Map();
  let reviewBadgeEl = null;
  let lastNavIdsKey = '';
  let lastRenderedTab = '';
  let styleLinkEl = null;
  let modal = null;
  let isOpen = false;
  let openCleanups = [];
  let pendingTimers = new Set();

  const uiState = {
    tab: 'dashboard',
    archiveCatId: 'all',
    archiveFilter: 'all',
    archiveQuery: '',
    archiveSelectedId: '',
    graphFilter: 'all',
    graphZoom: 1,
    graphSelectedId: '',
    expandedChapters: {},
    reviewSubTab: 'pending',
    sandboxInput: '',
    sandboxResult: null,
    workshopInstruction: '',
    workshopPreview: null,
    onboardingRaw: '',
    onboardingPreview: null,
    presetExtract: null,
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

  function bindPanelDelegation(el) {
    el.addEventListener('click', async (ev) => {
      // 仅点击遮罩本体时关闭，避免祖先容器误拦截子按钮
      if (ev.target === el) {
        close();
        return;
      }
      const target = ev.target;
      if (!target || typeof target.closest !== 'function') return;
      const btn = target.closest('[data-wb4-action]');
      if (!btn || btn === el) return;
      const action = btn.getAttribute('data-wb4-action') || '';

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
      if (action.startsWith('nav:')) {
        const nextTab = action.slice(4);
        if (VIEWS[nextTab]) {
          uiState.tab = nextTab;
          rerender();
        }
        return;
      }
      if (action === 'shell:migrate_banner') {
        await actions.runLegacyMigration();
        rerender();
        return;
      }

      const activeView = VIEWS[uiState.tab] || VIEWS.dashboard;
      const viewCtx = makeViewCtx();
      // 允许仪表盘内快捷调用 review:accept / review:reject
      if (action.startsWith('review:')) {
        await reviewView.handleAction(action, btn, viewCtx);
        return;
      }
      if (action.startsWith('dash:') && uiState.tab !== 'dashboard') {
        await dashboardView.handleAction(action, btn, viewCtx);
        return;
      }
      if (activeView.mod && typeof activeView.mod.handleAction === 'function') {
        await activeView.mod.handleAction(action, btn, viewCtx);
      }
    });

    el.addEventListener('change', async (ev) => {
      const target = ev.target;
      if (!target || !target.getAttribute) return;
      const chAct = target.getAttribute('data-wb4-change');
      if (!chAct) return;
      const activeView = VIEWS[uiState.tab] || VIEWS.dashboard;
      if (activeView.mod && typeof activeView.mod.handleAction === 'function') {
        await activeView.mod.handleAction(chAct, target, makeViewCtx());
      }
    });

    el.addEventListener('input', (ev) => {
      const target = ev.target;
      if (!target || !target.getAttribute) return;
      const inpAct = target.getAttribute('data-wb4-input');
      if (inpAct === 'arch:query') {
        uiState.archiveQuery = target.value;
      } else if (inpAct === 'xray:sim') {
        uiState.sandboxInput = target.value;
      }
    });
  }

  function ensureNavButtonVisible(nav, btn) {
    if (!nav || !btn) return;
    const curLeft = Number(nav.scrollLeft) || 0;
    const pad = 12;
    const navRect = typeof nav.getBoundingClientRect === 'function' ? nav.getBoundingClientRect() : null;
    const btnRect = typeof btn.getBoundingClientRect === 'function' ? btn.getBoundingClientRect() : null;
    if (navRect && btnRect && navRect.width > 0 && btnRect.width > 0) {
      const viewW = Number(nav.clientWidth) || navRect.width;
      const relLeft = btnRect.left - navRect.left;
      const relRight = btnRect.right - navRect.left;
      if (relLeft < pad) {
        nav.scrollLeft = Math.max(0, curLeft + relLeft - pad);
      } else if (relRight > viewW - pad) {
        nav.scrollLeft = Math.max(0, curLeft + (relRight - viewW) + pad);
      }
      return;
    }
    const viewW = Number(nav.clientWidth) || 0;
    const scrollW = Number(nav.scrollWidth) || 0;
    const itemLeft = Number(btn.offsetLeft) || 0;
    const itemW = Number(btn.offsetWidth) || 0;
    if (viewW > 0 && scrollW > viewW && itemW > 0) {
      if (itemLeft < curLeft + pad) {
        nav.scrollLeft = Math.max(0, itemLeft - pad);
      } else if (itemLeft + itemW > curLeft + viewW - pad) {
        nav.scrollLeft = Math.max(0, itemLeft + itemW - viewW + pad);
      }
    }
  }

  function syncNav(visibleIds, pendingCount, ensureVisible) {
    if (!navEl || !D) return;
    const idsKey = visibleIds.join(',');
    if (idsKey !== lastNavIdsKey) {
      const prevLeft = Number(navEl.scrollLeft) || 0;
      const prevTop = Number(navEl.scrollTop) || 0;
      while (navEl.children && navEl.children.length) {
        navEl.removeChild(navEl.children[0]);
      }
      navButtons.clear();
      reviewBadgeEl = null;

      for (const id of visibleIds) {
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

      navEl.scrollLeft = prevLeft;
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

    if (ensureVisible) {
      ensureNavButtonVisible(navEl, navButtons.get(uiState.tab));
    }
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

      workspaceEl.appendChild(navEl);
      workspaceEl.appendChild(mainEl);
      shellEl.appendChild(topbarEl);
      shellEl.appendChild(bannerSlotEl);
      shellEl.appendChild(workspaceEl);
      panelEl.appendChild(shellEl);

      D.body.appendChild(panelEl);
      modal = createModalController(panelEl, D);
      bindPanelDelegation(panelEl);
      lastNavIdsKey = '';
      lastRenderedTab = '';
    }
    return panelEl;
  }

  function rerender(opts = {}) {
    if (!panelEl || !isOpen) return;
    const viewCtx = makeViewCtx();
    const { uiPrefs, state, legacyInfo, syncing } = viewCtx;
    const effectiveTheme = resolveEffectiveTheme(uiPrefs && uiPrefs.theme, W);
    panelEl.setAttribute('data-wb4-theme', effectiveTheme);

    const tabChanged = uiState.tab !== lastRenderedTab;
    const prevMainScroll = mainEl ? (Number(mainEl.scrollTop) || 0) : 0;

    const pendingCount = (state && Array.isArray(state.pendingQueue)) ? state.pendingQueue.length : 0;
    const dirEnabled = !(state && state.director && state.director.enabled === false);
    const visibleIds = NAV_ORDER.filter((id) => id !== 'director' || dirEnabled);

    const bannerHtml = legacyInfo && legacyInfo.found && !Object.keys((state && state.entities) || {}).length
      ? `<div class="wb4-banner"><span>检测到旧版世界基底 v3.2 存档数据（${escapeHtml(legacyInfo.chatKeys.concat(legacyInfo.globalKeys).join('、'))}），可一键无损迁移（保留旧键）。</span><button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="shell:migrate_banner">一键迁移</button></div>`
      : '';

    const activeView = VIEWS[uiState.tab] || VIEWS.dashboard;
    const bodyHtml = activeView.mod.render(viewCtx);

    if (topbarEl) {
      topbarEl.innerHTML = `
        <div class="wb4-brand">
          <span class="wb4-brand-dot"></span>
          <span class="wb4-brand-title">世界基底（自动）v${escapeHtml(WB4_VERSION)}</span>
          ${syncing ? '<span class="wb4-badge wb4-badge-info">⏳ 同步中</span>' : ''}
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

    syncNav(visibleIds, pendingCount, tabChanged || !!opts.ensureNavVisible);

    if (mainEl) {
      mainEl.innerHTML = bodyHtml;
      mainEl.scrollTop = tabChanged ? 0 : prevMainScroll;
    }

    lastRenderedTab = uiState.tab;
    syncPanelH();
  }

  function open(tab = null) {
    const el = ensurePanelMounted();
    if (!el) return;
    if (tab && VIEWS[tab]) uiState.tab = tab;
    isOpen = true;
    el.classList.remove('wb4-hidden');
    bindOpenListeners();
    rerender();
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    unbindOpenListeners();
    if (modal) modal.closeAll();
    if (panelEl) panelEl.classList.add('wb4-hidden');
  }

  function teardown() {
    close();
    if (modal) modal.teardown();
    modal = null;
    if (panelEl && panelEl.parentNode) panelEl.parentNode.removeChild(panelEl);
    panelEl = null;
    shellEl = null;
    topbarEl = null;
    bannerSlotEl = null;
    workspaceEl = null;
    navEl = null;
    mainEl = null;
    reviewBadgeEl = null;
    navButtons.clear();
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
    syncPanelH,
  };
}
