/* ============================================================
 * 世界基底（自动）v4.0 · 全自绘弹窗、Toast、速记与 Ctrl+K 命令搜索
 * ------------------------------------------------------------
 * 彻底淘汰原生 prompt() / confirm()，所有输入均经 escapeHtml() 转义。
 * ============================================================ */
import { escapeHtml, truncate } from './dom.js';

function resolveEventElement(ev) {
  const t = ev && ev.target;
  if (!t) return null;
  if (t.nodeType === 1 || typeof t.closest === 'function') return t;
  return t.parentElement || t.parentNode || null;
}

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
            if (ev && ev.stopPropagation) ev.stopPropagation();
            if (ev.target === bd) return done(false);
            const target = resolveEventElement(ev);
            const btn = target && target.closest ? target.closest('[data-wb4-modal]') : null;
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
          const okBtn = bd.querySelector('[data-wb4-modal="ok"]');
          const cancelBtn = bd.querySelector('[data-wb4-modal="cancel"]');
          const submit = (ev) => {
            if (ev && ev.preventDefault) ev.preventDefault();
            if (ev && ev.stopPropagation) ev.stopPropagation();
            done(inp ? inp.value : '');
          };
          const cancel = (ev) => {
            if (ev && ev.preventDefault) ev.preventDefault();
            if (ev && ev.stopPropagation) ev.stopPropagation();
            done(null);
          };
          if (inp && typeof inp.focus === 'function') inp.focus();
          if (inp && !multiline && typeof inp.addEventListener === 'function') {
            inp.addEventListener('keydown', (ev) => {
              if (ev.key === 'Enter') submit(ev);
            });
          }
          if (okBtn && typeof okBtn.addEventListener === 'function') okBtn.addEventListener('click', submit);
          if (cancelBtn && typeof cancelBtn.addEventListener === 'function') cancelBtn.addEventListener('click', cancel);
          bd.addEventListener('click', (ev) => {
            if (ev && ev.stopPropagation) ev.stopPropagation();
            if (ev.target === bd) return done(null);
            const target = resolveEventElement(ev);
            const btn = target && target.closest ? target.closest('[data-wb4-modal]') : null;
            if (!btn) return;
            if (btn.getAttribute('data-wb4-modal') === 'ok') submit(ev);
            else cancel(ev);
          });
        }
      );
    });
  }

  function promptNewEntity({ categories = [], defaultCatId = 'cat_char', editingTemplateName = '', canSave = true } = {}) {
    return new Promise((resolve) => {
      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        closeAll();
        resolve(val);
      };
      const catList = Array.isArray(categories) && categories.length
        ? categories
        : [{ id: 'cat_char', name: '角色' }];
      const selectedCatId = catList.some((c) => c.id === defaultCatId)
        ? defaultCatId
        : (catList[0].id || 'cat_char');
      const catOpts = catList
        .map((c) => `<option value="${escapeHtml(c.id)}" ${c.id === selectedCatId ? 'selected' : ''}>${escapeHtml(c.name)}</option>`)
        .join('');
      const subtitleHtml = editingTemplateName
        ? `<div class="wb4-sub" style="margin-bottom:10px;">将写入全局模板《${escapeHtml(editingTemplateName)}》，不会影响当前聊天。</div>`
        : (!canSave
          ? `<div class="wb4-sub" style="margin-bottom:10px;color:var(--wb4-warn);">当前未打开任何聊天，无法保存到聊天存档；请先进入聊天或前往「模板库」编辑模板。</div>`
          : '');

      mountModal(
        `<form data-wb4-ne-form>
           <h3 class="wb4-modal-title">新建世界条目</h3>
           ${subtitleHtml}
           <div class="wb4-field">
             <label>条目名称（必填）</label>
             <input type="text" class="wb4-input" data-wb4-ne="name" placeholder="例如：林晚 / 清风阁 / 旧怀表" />
           </div>
           <div class="wb4-field">
             <label>所属分类</label>
             <select class="wb4-select" data-wb4-ne="catId">${catOpts}</select>
           </div>
           <div class="wb4-field">
             <label>基础设定简述（选填）</label>
             <textarea class="wb4-textarea" data-wb4-ne="summary" placeholder="简要写下这个条目的背景设定，创建后可在右侧继续完善…"></textarea>
           </div>
           <div class="wb4-sub" data-wb4-ne-err style="color:var(--wb4-danger);display:none;margin-bottom:6px;"></div>
           <div class="wb4-modal-actions">
             <button type="button" class="wb4-btn" data-wb4-modal="cancel">取消</button>
             <button type="submit" class="wb4-btn wb4-btn-primary" data-wb4-modal="ok">确定创建</button>
           </div>
         </form>`,
        (bd) => {
          const form = bd.querySelector('[data-wb4-ne-form]');
          const nameInp = bd.querySelector('[data-wb4-ne="name"]');
          const catSel = bd.querySelector('[data-wb4-ne="catId"]');
          const summaryInp = bd.querySelector('[data-wb4-ne="summary"]');
          const errEl = bd.querySelector('[data-wb4-ne-err]');
          const okBtn = bd.querySelector('[data-wb4-modal="ok"]');
          const cancelBtn = bd.querySelector('[data-wb4-modal="cancel"]');

          const showErr = (msg) => {
            if (errEl) {
              errEl.textContent = msg;
              errEl.style.display = '';
            }
          };

          const trySubmit = (ev) => {
            if (ev && ev.preventDefault) ev.preventDefault();
            if (ev && ev.stopPropagation) ev.stopPropagation();
            if (!canSave) {
              showErr('当前未打开任何聊天，请先进入聊天或前往「模板库」编辑模板。');
              return;
            }
            const name = nameInp ? String(nameInp.value || '').trim() : '';
            if (!name) {
              showErr('请先输入条目名称');
              if (nameInp && typeof nameInp.focus === 'function') nameInp.focus();
              return;
            }
            const catId = (catSel && catSel.value) || selectedCatId;
            const summary = summaryInp ? String(summaryInp.value || '').trim() : '';
            done({ name, catId, summary });
          };

          const cancel = (ev) => {
            if (ev && ev.preventDefault) ev.preventDefault();
            if (ev && ev.stopPropagation) ev.stopPropagation();
            done(null);
          };

          if (nameInp && typeof nameInp.focus === 'function') nameInp.focus();
          if (nameInp && typeof nameInp.addEventListener === 'function') {
            nameInp.addEventListener('keydown', (ev) => {
              if (ev.key === 'Enter') trySubmit(ev);
            });
            nameInp.addEventListener('input', () => {
              if (errEl) errEl.style.display = 'none';
            });
          }
          if (form && typeof form.addEventListener === 'function') form.addEventListener('submit', trySubmit);
          if (okBtn && typeof okBtn.addEventListener === 'function') okBtn.addEventListener('click', trySubmit);
          if (cancelBtn && typeof cancelBtn.addEventListener === 'function') cancelBtn.addEventListener('click', cancel);
          bd.addEventListener('click', (ev) => {
            if (ev && ev.stopPropagation) ev.stopPropagation();
            if (ev.target === bd) return done(null);
            const target = resolveEventElement(ev);
            const btn = target && target.closest ? target.closest('[data-wb4-modal]') : null;
            if (!btn) return;
            if (btn.getAttribute('data-wb4-modal') === 'ok') trySubmit(ev);
            else cancel(ev);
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
          if (ev && ev.stopPropagation) ev.stopPropagation();
          if (ev.target === bd) return closeAll();
          const targetEl = resolveEventElement(ev);
          const btn = targetEl && targetEl.closest ? targetEl.closest('[data-qn-act]') : null;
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
      { kind: '视图', id: 'dashboard', title: '总览', sub: '当前场景、在场状态与快捷导演指令' },
      { kind: '视图', id: 'archive', title: '世界档案', sub: '角色、势力、器物与设定管理' },
      { kind: '视图', id: 'graph', title: '关系图谱', sub: '角色关系、势力归属与器物归属' },
      { kind: '视图', id: 'chronicle', title: '编年史', sub: '剧情时间线与伏笔任务看板' },
      { kind: '视图', id: 'templates', title: '模板库', sub: '提前搭建世界模板与人物自动挂载' },
      { kind: '视图', id: 'review', title: '待确认与回溯', sub: '变更确认、快照与历史回退' },
      { kind: '视图', id: 'xray', title: '调度预览', sub: '上下文占用与带入模拟试跑' },
      { kind: '视图', id: 'workshop', title: 'AI 工坊', sub: '一键生成、设定方向与开局拆解' },
      { kind: '视图', id: 'director', title: '导演干预', sub: '本轮指令、上帝模式与出场微调' },
      { kind: '视图', id: 'settings', title: '设置', sub: '后台模型、主题与备份' },
    ];
    for (const n of navItems) items.push({ ...n, haystack: `${n.title} ${n.sub}`.toLowerCase(), type: 'tab' });
    for (const e of Object.values((state && state.entities) || {})) {
      const sub = `${(e.aliases || []).join(' ')} ${(e.tags || []).join(' ')} ${truncate(e.canon && e.canon.summary, 42)}`;
      items.push({ kind: '条目', id: e.id, title: e.name, sub, haystack: `${e.name} ${sub}`.toLowerCase(), type: 'entity' });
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
      `<h3 class="wb4-modal-title">快速跳转与搜索</h3>
       <input class="wb4-input" data-cmd-input placeholder="输入角色名、别名、标签、事件、伏笔或页面名称…" />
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
          if (ev && ev.stopPropagation) ev.stopPropagation();
          const targetEl = resolveEventElement(ev);
          if (ev.target === bd || (targetEl && targetEl.closest && targetEl.closest('[data-cmd-close]'))) return closeAll();
          const btn = targetEl && targetEl.closest ? targetEl.closest('[data-cmd-id]') : null;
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
    promptNewEntity,
    openQuickNoteModal,
    openCommandSearch,
    closeAll,
    teardown,
  };
}
