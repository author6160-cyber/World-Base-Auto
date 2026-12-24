/* ============================================================
 * 世界基底（自动）v4.0 · 全自绘弹窗、Toast、速记与 Ctrl+K 命令搜索
 * ------------------------------------------------------------
 * 彻底淘汰原生 prompt() / confirm()，所有输入均经 escapeHtml() 转义。
 * ============================================================ */
import { escapeHtml, truncate } from './dom.js';

export function createModalController(hostRoot, doc) {
  let activeOverlay = null;
  let toastHost = null;
  const timers = new Set();

  function ensureToastHost() {
    if (toastHost && toastHost.parentNode) return toastHost;
    if (!doc || !doc.body) return null;
    toastHost = doc.createElement('div');
    toastHost.className = 'wb4-toast-host';
    (hostRoot || doc.body).appendChild(toastHost);
    return toastHost;
  }

  function toast(message, kind = 'info', durationMs = 2800) {
    const host = ensureToastHost();
    if (!host) return;
    const el = doc.createElement('div');
    el.className = `wb4-toast wb4-toast-${kind}`;
    el.textContent = String(message == null ? '' : message);
    host.appendChild(el);
    const t = setTimeout(() => {
      timers.delete(t);
      if (el.parentNode) el.parentNode.removeChild(el);
    }, durationMs);
    timers.add(t);
  }

  function closeAll() {
    if (activeOverlay && activeOverlay.parentNode) {
      activeOverlay.parentNode.removeChild(activeOverlay);
    }
    activeOverlay = null;
  }

  function mountModal(html, onReady) {
    closeAll();
    if (!doc || !doc.body) return null;
    const backdrop = doc.createElement('div');
    backdrop.className = 'wb4-modal-backdrop';
    backdrop.innerHTML = `<div class="wb4-modal" role="dialog" aria-modal="true">${html}</div>`;
    (hostRoot || doc.body).appendChild(backdrop);
    activeOverlay = backdrop;
    if (typeof onReady === 'function') onReady(backdrop);
    return backdrop;
  }

  function confirm({ title = '请确认', message = '', confirmText = '确认', cancelText = '取消', danger = false } = {}) {
    return new Promise((resolve) => {
      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        closeAll();
        resolve(val);
      };
      mountModal(
        `<h3 class="wb4-modal-title">${escapeHtml(title)}</h3>
         <div class="wb4-sub">${escapeHtml(message)}</div>
         <div class="wb4-modal-actions">
           <button type="button" class="wb4-btn" data-wb4-modal="cancel">${escapeHtml(cancelText)}</button>
           <button type="button" class="wb4-btn ${danger ? 'wb4-btn-danger' : 'wb4-btn-primary'}" data-wb4-modal="ok">${escapeHtml(confirmText)}</button>
         </div>`,
        (bd) => {
          bd.addEventListener('click', (ev) => {
            if (ev.target === bd) return done(false);
            const btn = ev.target && ev.target.closest ? ev.target.closest('[data-wb4-modal]') : null;
            if (!btn) return;
            done(btn.getAttribute('data-wb4-modal') === 'ok');
          });
        }
      );
    });
  }

  function promptInput({ title = '输入', label = '', value = '', placeholder = '', multiline = false, confirmText = '确定' } = {}) {
    return new Promise((resolve) => {
      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        closeAll();
        resolve(val);
      };
      const fieldHtml = multiline
        ? `<textarea class="wb4-textarea" data-wb4-modal-input placeholder="${escapeHtml(placeholder)}">${escapeHtml(value)}</textarea>`
        : `<input type="text" class="wb4-input" data-wb4-modal-input value="${escapeHtml(value)}" placeholder="${escapeHtml(placeholder)}" />`;
      mountModal(
        `<h3 class="wb4-modal-title">${escapeHtml(title)}</h3>
         ${label ? `<div class="wb4-sub" style="margin-bottom:8px;">${escapeHtml(label)}</div>` : ''}
         ${fieldHtml}
         <div class="wb4-modal-actions">
           <button type="button" class="wb4-btn" data-wb4-modal="cancel">取消</button>
           <button type="button" class="wb4-btn wb4-btn-primary" data-wb4-modal="ok">${escapeHtml(confirmText)}</button>
         </div>`,
        (bd) => {
          const inp = bd.querySelector('[data-wb4-modal-input]');
          if (inp && typeof inp.focus === 'function') inp.focus();
          bd.addEventListener('click', (ev) => {
            if (ev.target === bd) return done(null);
            const btn = ev.target && ev.target.closest ? ev.target.closest('[data-wb4-modal]') : null;
            if (!btn) return;
            if (btn.getAttribute('data-wb4-modal') === 'ok') {
              done(inp ? inp.value : '');
            } else {
              done(null);
            }
          });
        }
      );
    });
  }

  function openQuickNoteModal({ state, floorKey = '', floorIndex = -1, onSubmit } = {}) {
    const entities = Object.values((state && state.entities) || {});
    const optionsHtml = entities
      .map((e) => `<option value="${escapeHtml(e.name)}">${escapeHtml(e.name)}</option>`)
      .join('');
    mountModal(
      `<h3 class="wb4-modal-title">10 秒速记补录（楼层 #${escapeHtml(floorIndex)}）</h3>
       <div class="wb4-sub" style="margin-bottom:10px;">当副 API 离线或拒答时，直接补记本轮核心变化。</div>
       <div class="wb4-field"><label>目标实体（可选）</label><select class="wb4-select" data-qn="target"><option value="">— 仅记录事件 —</option>${optionsHtml}</select></div>
       <div class="wb4-field"><label>状态更新（可选）</label><input class="wb4-input" data-qn="status" placeholder="如：右臂擦伤、心情紧绷" /></div>
       <div class="wb4-field"><label>当前位置（可选）</label><input class="wb4-input" data-qn="loc" value="${escapeHtml((state && state.scene && state.scene.locationName) || '')}" placeholder="如：城南旧码头" /></div>
       <div class="wb4-field"><label>编年史简记（可选）</label><textarea class="wb4-textarea" data-qn="event" placeholder="一句话记录本轮发生的关键事实"></textarea></div>
       <div class="wb4-modal-actions">
         <button type="button" class="wb4-btn" data-qn-act="cancel">取消</button>
         <button type="button" class="wb4-btn wb4-btn-primary" data-qn-act="save">写入本层</button>
       </div>`,
      (bd) => {
        bd.addEventListener('click', (ev) => {
          if (ev.target === bd) return closeAll();
          const btn = ev.target && ev.target.closest ? ev.target.closest('[data-qn-act]') : null;
          if (!btn) return;
          if (btn.getAttribute('data-qn-act') === 'cancel') return closeAll();
          const target = bd.querySelector('[data-qn="target"]')?.value || '';
          const status = (bd.querySelector('[data-qn="status"]')?.value || '').trim();
          const loc = (bd.querySelector('[data-qn="loc"]')?.value || '').trim();
          const eventText = (bd.querySelector('[data-qn="event"]')?.value || '').trim();
          const ops = [];
          if (target && (status || loc)) {
            ops.push({
              op: 'entity_patch_state',
              target,
              patch: {
                ...(status ? { statusText: status } : {}),
                ...(loc ? { locationText: loc } : {}),
              },
            });
          }
          if (eventText) {
            ops.push({
              op: 'chronicle_append',
              title: truncate(eventText, 18),
              detail: eventText,
              locationName: loc,
              participants: target ? [target] : [],
            });
          }
          const scenePatch = loc ? { locationName: loc } : null;
          if (typeof onSubmit === 'function') {
            onSubmit({ floorKey, floorIndex, scenePatch, ops });
          }
          closeAll();
        });
      }
    );
  }

  function buildSearchIndex(state) {
    const items = [];
    const navItems = [
      { kind: '视图', id: 'dashboard', title: '实时场景仪表盘', sub: '当前局面与在场状态' },
      { kind: '视图', id: 'archive', title: '世界档案', sub: '核心设定与实时状态编辑器' },
      { kind: '视图', id: 'graph', title: '关系图谱', sub: 'SVG 交互式人物势力网络' },
      { kind: '视图', id: 'chronicle', title: '编年史与追踪器', sub: '两级时间线与伏笔任务看板' },
      { kind: '视图', id: 'review', title: '待审队列 & 时光机', sub: 'Diff 裁决与逐楼层回溯' },
      { kind: '视图', id: 'xray', title: '注入透视镜 & 沙盒', sub: 'Token 预算与模拟调度试跑' },
      { kind: '视图', id: 'workshop', title: 'AI 设定工坊', sub: '自然语言构建与开局拆解' },
      { kind: '视图', id: 'director', title: '导演 / 干预', sub: '导演指令、上帝模式与微操' },
      { kind: '视图', id: 'settings', title: '设置', sub: '副 API 双槽、破限壳、预算与迁移' },
    ];
    for (const n of navItems) items.push({ ...n, haystack: `${n.title} ${n.sub}`.toLowerCase(), type: 'tab' });
    for (const e of Object.values((state && state.entities) || {})) {
      const sub = `${(e.aliases || []).join(' ')} ${(e.tags || []).join(' ')} ${truncate(e.canon && e.canon.summary, 42)}`;
      items.push({ kind: '实体', id: e.id, title: e.name, sub, haystack: `${e.name} ${sub}`.toLowerCase(), type: 'entity' });
    }
    for (const ev of (state && state.chronicle && state.chronicle.events) || []) {
      items.push({ kind: '事件', id: ev.id, title: ev.title, sub: truncate(ev.detail, 48), haystack: `${ev.title} ${ev.detail}`.toLowerCase(), type: 'event' });
    }
    for (const th of Object.values((state && state.threads) || {})) {
      items.push({ kind: '线索', id: th.id, title: th.title, sub: truncate(th.detail, 48), haystack: `${th.title} ${th.detail}`.toLowerCase(), type: 'thread' });
    }
    return items;
  }

  function openCommandSearch({ state, onSelect } = {}) {
    const index = buildSearchIndex(state);
    const renderRows = (q) => {
      const needle = String(q || '').trim().toLowerCase();
      const hits = needle ? index.filter((it) => it.haystack.includes(needle)) : index.slice(0, 12);
      if (!hits.length) return '<div class="wb4-empty">未找到匹配结果</div>';
      return hits
        .slice(0, 20)
        .map(
          (it) => `<button type="button" class="wb4-list-item" data-cmd-type="${escapeHtml(it.type)}" data-cmd-id="${escapeHtml(it.id)}">
            <div class="wb4-row" style="justify-content:space-between;"><strong>${escapeHtml(it.title)}</strong><span class="wb4-badge">${escapeHtml(it.kind)}</span></div>
            <div class="wb4-sub">${escapeHtml(it.sub)}</div>
          </button>`
        )
        .join('');
    };

    mountModal(
      `<h3 class="wb4-modal-title">快速跳转与全局搜索 (Ctrl+K)</h3>
       <input class="wb4-input" data-cmd-input placeholder="输入实体名、别名、标签、事件、伏笔或板块名称…" />
       <div data-cmd-results style="margin-top:10px;max-height:52vh;overflow-y:auto;">${renderRows('')}</div>
       <div class="wb4-modal-actions"><button type="button" class="wb4-btn" data-cmd-close>关闭</button></div>`,
      (bd) => {
        const inp = bd.querySelector('[data-cmd-input]');
        const listEl = bd.querySelector('[data-cmd-results]');
        if (inp && typeof inp.focus === 'function') inp.focus();
        if (inp) {
          inp.addEventListener('input', () => {
            if (listEl) listEl.innerHTML = renderRows(inp.value);
          });
        }
        bd.addEventListener('click', (ev) => {
          if (ev.target === bd || (ev.target.closest && ev.target.closest('[data-cmd-close]'))) return closeAll();
          const btn = ev.target && ev.target.closest ? ev.target.closest('[data-cmd-id]') : null;
          if (!btn) return;
          const type = btn.getAttribute('data-cmd-type');
          const id = btn.getAttribute('data-cmd-id');
          closeAll();
          if (typeof onSelect === 'function') onSelect({ type, id });
        });
      }
    );
  }

  function teardown() {
    closeAll();
    for (const t of timers) clearTimeout(t);
    timers.clear();
    if (toastHost && toastHost.parentNode) toastHost.parentNode.removeChild(toastHost);
    toastHost = null;
  }

  return {
    toast,
    confirm,
    promptInput,
    openQuickNoteModal,
    openCommandSearch,
    closeAll,
    teardown,
  };
}
