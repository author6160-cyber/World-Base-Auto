/* ============================================================
 * 世界基底（自动）v4.0 · 全自绘弹窗、Toast、速记与 Ctrl+K 命令搜索
 * ------------------------------------------------------------
 * 彻底淘汰原生 prompt() / confirm()，所有输入均经 escapeHtml() 转义。
 * ============================================================ */
import { getEntityRole, inferCategoryRole } from '../core/schema.js';
import {
  CHAR_REL_PRESETS,
  FACTION_REL_PRESETS,
  ITEM_OWNER_PRESETS,
  escapeHtml,
  formatKnownByList,
  formatParticipantName,
  formatRelationPerspective,
  parseKnownByInput,
  truncate,
} from './dom.js';

function resolveEventElement(ev) {
  const t = ev && ev.target;
  if (!t) return null;
  if (t.nodeType === 1 || typeof t.closest === 'function') return t;
  return t.parentElement || t.parentNode || null;
}

export function createModalController(hostRoot, doc) {
  let activeOverlay = null;
  let activeDismiss = null;
  let toastHost = null;
  const timers = new Set();

  function ensureToastHost() {
    if (!doc || (!doc.body && !hostRoot)) return null;
    if (!toastHost || !toastHost.parentNode) {
      toastHost = doc.createElement('div');
      toastHost.className = 'wb4-toast-host';
      (doc.body || hostRoot).appendChild(toastHost);
    }
    const theme = (hostRoot && typeof hostRoot.getAttribute === 'function' && hostRoot.getAttribute('data-wb4-theme')) || 'dark';
    toastHost.setAttribute('data-wb4-theme', theme === 'light' ? 'light' : 'dark');
    return toastHost;
  }

  function toast(message, kind = 'info', durationMs = null) {
    const host = ensureToastHost();
    if (!host) return;
    const ms = durationMs == null
      ? (kind === 'error' ? 7000 : (kind === 'warn' ? 5500 : 3000))
      : durationMs;
    const el = doc.createElement('div');
    el.className = `wb4-toast wb4-toast-${kind}`;
    el.textContent = String(message == null ? '' : message);
    let t = null;
    const removeNow = () => {
      if (t) {
        clearTimeout(t);
        timers.delete(t);
        t = null;
      }
      if (el.parentNode) el.parentNode.removeChild(el);
    };
    if (typeof el.addEventListener === 'function') {
      el.addEventListener('click', removeNow);
    }
    host.appendChild(el);
    t = setTimeout(removeNow, ms);
    timers.add(t);
  }

  function closeAll() {
    activeDismiss = null;
    if (activeOverlay && activeOverlay.parentNode) {
      activeOverlay.parentNode.removeChild(activeOverlay);
    }
    activeOverlay = null;
  }

  function hasActiveModal() {
    return Boolean(activeOverlay);
  }

  function dismissActive() {
    if (typeof activeDismiss === 'function') activeDismiss();
    else closeAll();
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
          activeDismiss = () => done(false);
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
          activeDismiss = () => done(null);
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

  function promptNewEntity({ categories = [], defaultCatId = 'cat_char', state = null, editingTemplateName = '', canSave = true } = {}) {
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
        : [{ id: 'cat_char', name: '角色', role: 'character' }];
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

      const allEntities = Object.values((state && state.entities) || {});
      const chars = allEntities.filter((e) => getEntityRole(state, e) === 'character');
      const factions = allEntities.filter((e) => getEntityRole(state, e) === 'faction');
      const optList = (list) => list.map((e) => `<option value="${escapeHtml(e.id)}">${escapeHtml(e.name)}</option>`).join('');

      let currentRole = 'other';
      let currentRelGroup = '社会';
      let draftRelations = [];

      const getRoleForCat = (catId) => {
        const catObj = catList.find((c) => c.id === catId) || { id: catId, name: '' };
        return inferCategoryRole(catObj);
      };

      const buildFactionDraftRel = (targetId, ab, ba, group, secret) => {
        const isFac = factions.some((f) => f.id === targetId);
        if (isFac) {
          return {
            fromId: '__SELF__',
            toId: targetId,
            labelAB: (ab || ba) ? ab : '盟友',
            labelBA: (ab || ba) ? ba : '盟友',
            group: group || '组织',
            visibility: secret ? 'secret' : 'public',
          };
        }
        return {
          fromId: targetId,
          toId: '__SELF__',
          labelAB: ab || '成员',
          labelBA: ba || '所属势力',
          group: group || '归属',
          visibility: secret ? 'secret' : 'public',
        };
      };

      const renderDraftPills = (listEl) => {
        if (!listEl) return;
        if (!draftRelations.length) {
          listEl.innerHTML = '';
          return;
        }
        listEl.innerHTML = draftRelations.map((r, idx) => {
          const { otherId, summary: lbl } = formatRelationPerspective(r, '__SELF__');
          const otherName = formatParticipantName(state, otherId);
          const sec = r.visibility === 'secret' ? '🤫 ' : '';
          return `<span class="wb4-ne-rel-pill">
            <span>${sec}${escapeHtml(otherName)}（${escapeHtml(lbl)}）</span>
            <button type="button" class="wb4-ne-rel-del" data-wb4-ne-del-rel="${idx}" aria-label="移除关系">×</button>
          </span>`;
        }).join('');
      };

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
           <div class="wb4-ne-rel-box" data-wb4-ne-rel-section style="display:none;"></div>
           <div class="wb4-sub" data-wb4-ne-err style="color:var(--wb4-danger);display:none;margin-bottom:6px;"></div>
           <div class="wb4-modal-actions">
             <button type="button" class="wb4-btn" data-wb4-modal="cancel">取消</button>
             <button type="submit" class="wb4-btn wb4-btn-primary" data-wb4-modal="ok">确定创建</button>
           </div>
         </form>`,
        (bd) => {
          activeDismiss = () => done(null);
          const form = bd.querySelector('[data-wb4-ne-form]');
          const nameInp = bd.querySelector('[data-wb4-ne="name"]');
          const catSel = bd.querySelector('[data-wb4-ne="catId"]');
          const summaryInp = bd.querySelector('[data-wb4-ne="summary"]');
          const relSection = bd.querySelector('[data-wb4-ne-rel-section]');
          const errEl = bd.querySelector('[data-wb4-ne-err]');
          const okBtn = bd.querySelector('[data-wb4-modal="ok"]');
          const cancelBtn = bd.querySelector('[data-wb4-modal="cancel"]');

          const showErr = (msg) => {
            if (errEl) {
              errEl.textContent = msg;
              errEl.style.display = '';
            }
          };

          const renderRelSection = (catId) => {
            currentRole = getRoleForCat(catId);
            currentRelGroup = currentRole === 'faction' ? '归属' : '社会';
            if (!relSection) return;
            if (currentRole === 'character') {
              const factionBlock = factions.length
                ? `<div class="wb4-field">
                     <label>所属势力（选填）</label>
                     <div class="wb4-grid-2">
                       <select class="wb4-select" data-wb4-ne="factionId">
                         <option value="">— 暂不归属势力 —</option>
                         ${optList(factions)}
                       </select>
                       <input type="text" class="wb4-input" data-wb4-ne="factionRole" placeholder="身份（选填，默认成员）" />
                     </div>
                   </div>`
                : `<div class="wb4-sub" style="margin-bottom:8px;">暂无势力条目，可先创建势力或稍后在档案中补充所属势力。</div>`;
              const chipsHtml = CHAR_REL_PRESETS
                .map((p, idx) => `<button type="button" class="wb4-chip" data-wb4-ne-preset="${idx}">${escapeHtml(p.label)}</button>`)
                .join('');
              relSection.innerHTML = `
                <div class="wb4-ne-rel-title">关系与归属（选填，创建时一并绑定）</div>
                ${factionBlock}
                <div class="wb4-field" style="margin-bottom:6px;">
                  <label>初始关系（可加多条）</label>
                  <div class="wb4-ne-rel-pills" data-wb4-ne-rel-list></div>
                  <select class="wb4-select" data-wb4-ne="relTarget" style="margin-bottom:6px;">
                    <option value="">${chars.length ? '— 选择关系对象 —' : '— 暂无其他角色（创建后再互相连线）—'}</option>
                    ${optList(chars)}
                  </select>
                  <div class="wb4-chip-row">${chipsHtml}</div>
                  <div class="wb4-grid-2" style="margin-top:6px;">
                    <div class="wb4-field" style="margin-bottom:0;">
                      <label>新角色是TA的</label>
                      <input type="text" class="wb4-input" data-wb4-ne="relAb" placeholder="如 儿子 / 朋友 / 徒弟" />
                    </div>
                    <div class="wb4-field" style="margin-bottom:0;">
                      <label>TA是新角色的</label>
                      <input type="text" class="wb4-input" data-wb4-ne="relBa" placeholder="如 父亲 / 朋友 / 师父" />
                    </div>
                  </div>
                  <div class="wb4-row" style="justify-content:space-between;margin-top:6px;">
                    <label class="wb4-row" style="gap:6px;font-size:12px;"><input type="checkbox" data-wb4-ne="relSecret" />🤫 仅部分人知晓</label>
                    <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-ne-add-rel>+ 加入</button>
                  </div>
                </div>`;
              relSection.style.display = '';
              renderDraftPills(relSection.querySelector('[data-wb4-ne-rel-list]'));
            } else if (currentRole === 'faction') {
              const chipsHtml = FACTION_REL_PRESETS
                .map((p, idx) => `<button type="button" class="wb4-chip" data-wb4-ne-preset="${idx}">${escapeHtml(p.label)}</button>`)
                .join('');
              const targetOpts = [
                `<option value="">— 选择角色或势力 —</option>`,
                chars.length ? `<optgroup label="角色">${optList(chars)}</optgroup>` : '',
                factions.length ? `<optgroup label="势力组织">${optList(factions)}</optgroup>` : '',
              ].join('');
              relSection.innerHTML = `
                <div class="wb4-ne-rel-title">初始成员与往来势力（选填，可加多条）</div>
                <div class="wb4-ne-rel-pills" data-wb4-ne-rel-list></div>
                <select class="wb4-select" data-wb4-ne="relTarget" style="margin-bottom:6px;">${targetOpts}</select>
                <div class="wb4-chip-row">${chipsHtml}</div>
                <div class="wb4-grid-2" style="margin-top:6px;">
                  <input type="text" class="wb4-input" data-wb4-ne="relAb" placeholder="身份/立场（如 成员 / 盟友 / 敌对）" />
                  <input type="text" class="wb4-input" data-wb4-ne="relBa" placeholder="反向称谓（选填）" />
                </div>
                <div class="wb4-row" style="justify-content:space-between;margin-top:6px;">
                  <label class="wb4-row" style="gap:6px;font-size:12px;"><input type="checkbox" data-wb4-ne="relSecret" />🤫 秘密隶属/往来</label>
                  <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-ne-add-rel>+ 加入</button>
                </div>`;
              relSection.style.display = '';
              renderDraftPills(relSection.querySelector('[data-wb4-ne-rel-list]'));
            } else if (currentRole === 'item') {
              const ownerOpts = [
                `<option value="">无主（暂不归属）</option>`,
                chars.length ? `<optgroup label="角色">${optList(chars)}</optgroup>` : '',
                factions.length ? `<optgroup label="势力组织">${optList(factions)}</optgroup>` : '',
              ].join('');
              const chipsHtml = ITEM_OWNER_PRESETS
                .map((lbl) => `<button type="button" class="wb4-chip" data-wb4-ne-owner-preset="${escapeHtml(lbl)}">${escapeHtml(lbl)}</button>`)
                .join('');
              relSection.innerHTML = `
                <div class="wb4-ne-rel-title">当前归属（选填）</div>
                <div class="wb4-field" style="margin-bottom:6px;">
                  <select class="wb4-select" data-wb4-ne="itemOwner">${ownerOpts}</select>
                </div>
                <div class="wb4-chip-row" style="margin-bottom:6px;">${chipsHtml}</div>
                <div class="wb4-field" style="margin-bottom:6px;">
                  <input type="text" class="wb4-input" data-wb4-ne="itemOwnerNote" placeholder="归属说明，如 持有 / 佩剑（默认持有）" />
                </div>
                <label class="wb4-row" style="gap:6px;font-size:12px;"><input type="checkbox" data-wb4-ne="itemOwnerSecret" />🤫 秘密持有</label>`;
              relSection.style.display = '';
            } else {
              relSection.innerHTML = '';
              relSection.style.display = 'none';
            }
          };

          renderRelSection((catSel && catSel.value) || selectedCatId);

          if (relSection && typeof relSection.addEventListener === 'function') {
            relSection.addEventListener('click', (ev) => {
              const t = resolveEventElement(ev);
              if (!t || !t.closest) return;

              const presetBtn = t.closest('[data-wb4-ne-preset]');
              if (presetBtn) {
                if (ev.preventDefault) ev.preventDefault();
                if (ev.stopPropagation) ev.stopPropagation();
                const idx = Number(presetBtn.getAttribute('data-wb4-ne-preset'));
                const list = currentRole === 'faction' ? FACTION_REL_PRESETS : CHAR_REL_PRESETS;
                const p = list[idx];
                if (p) {
                  const abInp = relSection.querySelector('[data-wb4-ne="relAb"]');
                  const baInp = relSection.querySelector('[data-wb4-ne="relBa"]');
                  if (abInp) abInp.value = p.ab;
                  if (baInp) baInp.value = p.ba;
                  currentRelGroup = p.group;
                }
                return;
              }

              const ownerPresetBtn = t.closest('[data-wb4-ne-owner-preset]');
              if (ownerPresetBtn) {
                if (ev.preventDefault) ev.preventDefault();
                if (ev.stopPropagation) ev.stopPropagation();
                const noteInp = relSection.querySelector('[data-wb4-ne="itemOwnerNote"]');
                if (noteInp) noteInp.value = ownerPresetBtn.getAttribute('data-wb4-ne-owner-preset') || '';
                return;
              }

              const delBtn = t.closest('[data-wb4-ne-del-rel]');
              if (delBtn) {
                if (ev.preventDefault) ev.preventDefault();
                if (ev.stopPropagation) ev.stopPropagation();
                const idx = Number(delBtn.getAttribute('data-wb4-ne-del-rel'));
                if (Number.isInteger(idx) && idx >= 0 && idx < draftRelations.length) {
                  draftRelations.splice(idx, 1);
                  renderDraftPills(relSection.querySelector('[data-wb4-ne-rel-list]'));
                }
                return;
              }

              const addBtn = t.closest('[data-wb4-ne-add-rel]');
              if (addBtn) {
                if (ev.preventDefault) ev.preventDefault();
                if (ev.stopPropagation) ev.stopPropagation();
                const targetSel = relSection.querySelector('[data-wb4-ne="relTarget"]');
                const abInp = relSection.querySelector('[data-wb4-ne="relAb"]');
                const baInp = relSection.querySelector('[data-wb4-ne="relBa"]');
                const secChk = relSection.querySelector('[data-wb4-ne="relSecret"]');
                const targetId = targetSel ? String(targetSel.value || '').trim() : '';
                const ab = abInp ? String(abInp.value || '').trim() : '';
                const ba = baInp ? String(baInp.value || '').trim() : '';
                const isSecret = !!(secChk && secChk.checked);
                if (!targetId) {
                  showErr('请先选择关系对象');
                  return;
                }
                if (!ab && !ba) {
                  showErr('请填写关系称谓或点击快捷标签');
                  return;
                }
                if (errEl) errEl.style.display = 'none';
                if (currentRole === 'faction') {
                  draftRelations.push(buildFactionDraftRel(targetId, ab, ba, currentRelGroup, isSecret));
                } else {
                  draftRelations.push({
                    fromId: '__SELF__',
                    toId: targetId,
                    labelAB: ab,
                    labelBA: ba,
                    group: currentRelGroup || '社会',
                    visibility: isSecret ? 'secret' : 'public',
                  });
                }
                if (targetSel) targetSel.value = '';
                if (abInp) abInp.value = '';
                if (baInp) baInp.value = '';
                if (secChk) secChk.checked = false;
                currentRelGroup = currentRole === 'faction' ? '归属' : '社会';
                renderDraftPills(relSection.querySelector('[data-wb4-ne-rel-list]'));
              }
            });
          }

          if (catSel && typeof catSel.addEventListener === 'function') {
            catSel.addEventListener('change', () => {
              draftRelations = [];
              if (errEl) errEl.style.display = 'none';
              renderRelSection(catSel.value);
            });
          }

          const collectRelations = () => {
            const rels = [...draftRelations];
            if (!relSection || typeof relSection.querySelector !== 'function') return rels;
            if (currentRole === 'character') {
              const facSel = relSection.querySelector('[data-wb4-ne="factionId"]');
              const facRoleInp = relSection.querySelector('[data-wb4-ne="factionRole"]');
              const facId = facSel ? String(facSel.value || '').trim() : '';
              if (facId) {
                const fRole = (facRoleInp ? String(facRoleInp.value || '').trim() : '') || '成员';
                rels.push({
                  fromId: '__SELF__',
                  toId: facId,
                  labelAB: fRole,
                  labelBA: '所属势力',
                  group: '归属',
                  visibility: 'public',
                });
              }
              const targetSel = relSection.querySelector('[data-wb4-ne="relTarget"]');
              const abInp = relSection.querySelector('[data-wb4-ne="relAb"]');
              const baInp = relSection.querySelector('[data-wb4-ne="relBa"]');
              const secChk = relSection.querySelector('[data-wb4-ne="relSecret"]');
              const targetId = targetSel ? String(targetSel.value || '').trim() : '';
              const ab = abInp ? String(abInp.value || '').trim() : '';
              const ba = baInp ? String(baInp.value || '').trim() : '';
              if (targetId && (ab || ba)) {
                rels.push({
                  fromId: '__SELF__',
                  toId: targetId,
                  labelAB: ab,
                  labelBA: ba,
                  group: currentRelGroup || '社会',
                  visibility: secChk && secChk.checked ? 'secret' : 'public',
                });
              }
            } else if (currentRole === 'faction') {
              const targetSel = relSection.querySelector('[data-wb4-ne="relTarget"]');
              const abInp = relSection.querySelector('[data-wb4-ne="relAb"]');
              const baInp = relSection.querySelector('[data-wb4-ne="relBa"]');
              const secChk = relSection.querySelector('[data-wb4-ne="relSecret"]');
              const targetId = targetSel ? String(targetSel.value || '').trim() : '';
              const ab = abInp ? String(abInp.value || '').trim() : '';
              const ba = baInp ? String(baInp.value || '').trim() : '';
              if (targetId && (ab || ba)) {
                rels.push(buildFactionDraftRel(targetId, ab, ba, currentRelGroup, !!(secChk && secChk.checked)));
              }
            } else if (currentRole === 'item') {
              const ownerSel = relSection.querySelector('[data-wb4-ne="itemOwner"]');
              const noteInp = relSection.querySelector('[data-wb4-ne="itemOwnerNote"]');
              const secChk = relSection.querySelector('[data-wb4-ne="itemOwnerSecret"]');
              const ownerId = ownerSel ? String(ownerSel.value || '').trim() : '';
              const note = noteInp ? String(noteInp.value || '').trim() : '';
              if (ownerId) {
                rels.push({
                  fromId: '__SELF__',
                  toId: ownerId,
                  labelAB: note || '归属',
                  labelBA: '持有',
                  group: '归属',
                  visibility: secChk && secChk.checked ? 'secret' : 'public',
                });
              }
            }
            return rels;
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
            const relations = collectRelations();
            done({ name, catId, summary, relations });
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

  function promptSceneEditor({ scene = {}, state = null } = {}) {
    return new Promise((resolve) => {
      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        closeAll();
        resolve(val);
      };
      const sc = scene && typeof scene === 'object' ? scene : {};
      const presentSet = new Set(Array.isArray(sc.presentEntityIds) ? sc.presentEntityIds : []);
      const chars = Object.values((state && state.entities) || {}).filter((e) => getEntityRole(state, e) === 'character');
      const charChecksHtml = chars.length
        ? `<div class="wb4-check-grid">${chars.map((c) => `
            <label class="wb4-check-item">
              <input type="checkbox" data-wb4-sc-present="${escapeHtml(c.id)}" ${presentSet.has(c.id) ? 'checked' : ''} />
              <span>${escapeHtml(c.name)}</span>
            </label>`).join('')}</div>`
        : '<div class="wb4-empty-inline">暂无角色条目，可先前往「世界档案」新建角色。</div>';

      mountModal(
        `<form data-wb4-sc-form>
           <h3 class="wb4-modal-title">编辑当前场景</h3>
           <div class="wb4-grid-2">
             <div class="wb4-field">
               <label>故事时间</label>
               <input type="text" class="wb4-input" data-wb4-sc="inWorldTime" value="${escapeHtml(sc.inWorldTime || '')}" placeholder="如：深秋傍晚 / 第三日辰时" />
             </div>
             <div class="wb4-field">
               <label>所在地点</label>
               <input type="text" class="wb4-input" data-wb4-sc="locationName" value="${escapeHtml(sc.locationName || '')}" placeholder="如：城南旧码头仓库" />
             </div>
           </div>
           <div class="wb4-field">
             <label>当前局面 / 氛围</label>
             <textarea class="wb4-textarea" data-wb4-sc="atmosphere" placeholder="如：仓库外响起警笛声，众人气氛紧张">${escapeHtml(sc.atmosphere || '')}</textarea>
           </div>
           <div class="wb4-field">
             <label>当前在场角色</label>
             ${charChecksHtml}
           </div>
           <div class="wb4-modal-actions">
             <button type="button" class="wb4-btn" data-wb4-modal="cancel">取消</button>
             <button type="submit" class="wb4-btn wb4-btn-primary" data-wb4-modal="ok">保存场景</button>
           </div>
         </form>`,
        (bd) => {
          activeDismiss = () => done(null);
          const form = bd.querySelector('[data-wb4-sc-form]');
          const timeInp = bd.querySelector('[data-wb4-sc="inWorldTime"]');
          const locInp = bd.querySelector('[data-wb4-sc="locationName"]');
          const atmInp = bd.querySelector('[data-wb4-sc="atmosphere"]');
          const okBtn = bd.querySelector('[data-wb4-modal="ok"]');
          const cancelBtn = bd.querySelector('[data-wb4-modal="cancel"]');

          const submit = (ev) => {
            if (ev && ev.preventDefault) ev.preventDefault();
            if (ev && ev.stopPropagation) ev.stopPropagation();
            const presentEntityIds = [];
            if (typeof bd.querySelectorAll === 'function') {
              for (const chk of bd.querySelectorAll('[data-wb4-sc-present]')) {
                if (chk.checked) presentEntityIds.push(chk.getAttribute('data-wb4-sc-present'));
              }
            }
            done({
              inWorldTime: timeInp ? String(timeInp.value || '').trim() : '',
              locationName: locInp ? String(locInp.value || '').trim() : '',
              atmosphere: atmInp ? String(atmInp.value || '').trim() : '',
              presentEntityIds,
            });
          };
          const cancel = (ev) => {
            if (ev && ev.preventDefault) ev.preventDefault();
            if (ev && ev.stopPropagation) ev.stopPropagation();
            done(null);
          };

          if (locInp && typeof locInp.focus === 'function') locInp.focus();
          for (const inp of [timeInp, locInp]) {
            if (inp && typeof inp.addEventListener === 'function') {
              inp.addEventListener('keydown', (ev) => {
                if (ev.key === 'Enter') submit(ev);
              });
            }
          }
          if (form && typeof form.addEventListener === 'function') form.addEventListener('submit', submit);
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

  function promptChronicleEvent({ defaultTime = '' } = {}) {
    return new Promise((resolve) => {
      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        closeAll();
        resolve(val);
      };
      mountModal(
        `<form data-wb4-ev-form>
           <h3 class="wb4-modal-title">新增编年史事件</h3>
           <div class="wb4-field">
             <label>事件标题（必填）</label>
             <input type="text" class="wb4-input" data-wb4-ev="title" placeholder="如：码头仓库起火" />
           </div>
           <div class="wb4-field">
             <label>故事时间（选填）</label>
             <input type="text" class="wb4-input" data-wb4-ev="inWorldTime" value="${escapeHtml(defaultTime || '')}" placeholder="如：1998年冬 夜" />
           </div>
           <div class="wb4-field">
             <label>事件经过与结果（选填）</label>
             <textarea class="wb4-textarea" data-wb4-ev="detail" placeholder="记录客观事实与后续影响…"></textarea>
           </div>
           <label class="wb4-row" style="gap:6px;font-size:12px;margin-bottom:6px;"><input type="checkbox" data-wb4-ev="secret" />🤫 仅部分人知晓</label>
           <div class="wb4-sub" data-wb4-ev-err style="color:var(--wb4-danger);display:none;margin-bottom:6px;"></div>
           <div class="wb4-modal-actions">
             <button type="button" class="wb4-btn" data-wb4-modal="cancel">取消</button>
             <button type="submit" class="wb4-btn wb4-btn-primary" data-wb4-modal="ok">记录事件</button>
           </div>
         </form>`,
        (bd) => {
          activeDismiss = () => done(null);
          const form = bd.querySelector('[data-wb4-ev-form]');
          const titleInp = bd.querySelector('[data-wb4-ev="title"]');
          const timeInp = bd.querySelector('[data-wb4-ev="inWorldTime"]');
          const detailInp = bd.querySelector('[data-wb4-ev="detail"]');
          const secChk = bd.querySelector('[data-wb4-ev="secret"]');
          const errEl = bd.querySelector('[data-wb4-ev-err]');
          const okBtn = bd.querySelector('[data-wb4-modal="ok"]');
          const cancelBtn = bd.querySelector('[data-wb4-modal="cancel"]');

          const submit = (ev) => {
            if (ev && ev.preventDefault) ev.preventDefault();
            if (ev && ev.stopPropagation) ev.stopPropagation();
            const title = titleInp ? String(titleInp.value || '').trim() : '';
            if (!title) {
              if (errEl) {
                errEl.textContent = '请先输入事件标题';
                errEl.style.display = '';
              }
              if (titleInp && typeof titleInp.focus === 'function') titleInp.focus();
              return;
            }
            const detail = detailInp ? String(detailInp.value || '').trim() : '';
            done({
              title,
              detail: detail || title,
              inWorldTime: timeInp ? String(timeInp.value || '').trim() : '',
              visibility: secChk && secChk.checked ? 'secret' : 'public',
            });
          };
          const cancel = (ev) => {
            if (ev && ev.preventDefault) ev.preventDefault();
            if (ev && ev.stopPropagation) ev.stopPropagation();
            done(null);
          };

          if (titleInp && typeof titleInp.focus === 'function') titleInp.focus();
          if (titleInp && typeof titleInp.addEventListener === 'function') {
            titleInp.addEventListener('keydown', (ev) => {
              if (ev.key === 'Enter') submit(ev);
            });
            titleInp.addEventListener('input', () => {
              if (errEl) errEl.style.display = 'none';
            });
          }
          if (form && typeof form.addEventListener === 'function') form.addEventListener('submit', submit);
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

  function promptThread() {
    return new Promise((resolve) => {
      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        closeAll();
        resolve(val);
      };
      mountModal(
        `<form data-wb4-th-form>
           <h3 class="wb4-modal-title">新建伏笔 / 线索 / 任务</h3>
           <div class="wb4-field">
             <label>类型</label>
             <select class="wb4-select" data-wb4-th="kind">
               <option value="foreshadow">伏笔</option>
               <option value="clue">线索</option>
               <option value="quest">任务</option>
               <option value="mystery">谜团</option>
             </select>
           </div>
           <div class="wb4-field">
             <label>标题（必填）</label>
             <input type="text" class="wb4-input" data-wb4-th="title" placeholder="如：失踪的1995年底单" />
           </div>
           <div class="wb4-field">
             <label>详情说明（选填）</label>
             <textarea class="wb4-textarea" data-wb4-th="detail" placeholder="补充来源、怀疑方向或触发条件…"></textarea>
           </div>
           <label class="wb4-row" style="gap:6px;font-size:12px;margin-bottom:6px;"><input type="checkbox" data-wb4-th="secret" />🤫 仅部分人知晓</label>
           <div class="wb4-sub" data-wb4-th-err style="color:var(--wb4-danger);display:none;margin-bottom:6px;"></div>
           <div class="wb4-modal-actions">
             <button type="button" class="wb4-btn" data-wb4-modal="cancel">取消</button>
             <button type="submit" class="wb4-btn wb4-btn-primary" data-wb4-modal="ok">创建线索</button>
           </div>
         </form>`,
        (bd) => {
          activeDismiss = () => done(null);
          const form = bd.querySelector('[data-wb4-th-form]');
          const kindSel = bd.querySelector('[data-wb4-th="kind"]');
          const titleInp = bd.querySelector('[data-wb4-th="title"]');
          const detailInp = bd.querySelector('[data-wb4-th="detail"]');
          const secChk = bd.querySelector('[data-wb4-th="secret"]');
          const errEl = bd.querySelector('[data-wb4-th-err]');
          const okBtn = bd.querySelector('[data-wb4-modal="ok"]');
          const cancelBtn = bd.querySelector('[data-wb4-modal="cancel"]');

          const submit = (ev) => {
            if (ev && ev.preventDefault) ev.preventDefault();
            if (ev && ev.stopPropagation) ev.stopPropagation();
            const title = titleInp ? String(titleInp.value || '').trim() : '';
            if (!title) {
              if (errEl) {
                errEl.textContent = '请先输入标题';
                errEl.style.display = '';
              }
              if (titleInp && typeof titleInp.focus === 'function') titleInp.focus();
              return;
            }
            done({
              kind: (kindSel && kindSel.value) || 'foreshadow',
              title,
              detail: detailInp ? String(detailInp.value || '').trim() : '',
              visibility: secChk && secChk.checked ? 'secret' : 'public',
            });
          };
          const cancel = (ev) => {
            if (ev && ev.preventDefault) ev.preventDefault();
            if (ev && ev.stopPropagation) ev.stopPropagation();
            done(null);
          };

          if (titleInp && typeof titleInp.focus === 'function') titleInp.focus();
          if (titleInp && typeof titleInp.addEventListener === 'function') {
            titleInp.addEventListener('keydown', (ev) => {
              if (ev.key === 'Enter') submit(ev);
            });
            titleInp.addEventListener('input', () => {
              if (errEl) errEl.style.display = 'none';
            });
          }
          if (form && typeof form.addEventListener === 'function') form.addEventListener('submit', submit);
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

  function promptSecret({ state = null, ownerEntityId = '', initial = null } = {}) {
    return new Promise((resolve) => {
      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        closeAll();
        resolve(val);
      };
      const isEdit = Boolean(initial && typeof initial === 'object');
      const allEntities = Object.values((state && state.entities) || {});
      const allChars = allEntities.filter((e) => getEntityRole(state, e) === 'character');
      const ownerEnt = ownerEntityId && state && state.entities ? state.entities[ownerEntityId] : null;
      const ownerIsChar = Boolean(ownerEnt && getEntityRole(state, ownerEnt) === 'character');
      const orderedChars = ownerIsChar
        ? [ownerEnt, ...allChars.filter((c) => c.id !== ownerEnt.id)]
        : allChars;
      const charIdSet = new Set(orderedChars.map((c) => c.id));
      const initialKnown = isEdit && Array.isArray(initial.knownBy) ? initial.knownBy : [];
      const checkedSet = isEdit
        ? new Set(initialKnown)
        : new Set(ownerIsChar ? [ownerEnt.id] : []);
      const extraKnown = isEdit
        ? formatKnownByList(state, initialKnown.filter((k) => !charIdSet.has(k))).join(', ')
        : '';

      const knowChecksHtml = orderedChars.length
        ? orderedChars.map((c) => {
            const label = ownerIsChar && c.id === ownerEnt.id ? `${c.name}（本人）` : c.name;
            return `<label class="wb4-check-item">
              <input type="checkbox" data-wb4-sec-know="${escapeHtml(c.id)}" ${checkedSet.has(c.id) ? 'checked' : ''} />
              <span>${escapeHtml(label)}</span>
            </label>`;
          }).join('')
        : '<div class="wb4-empty-inline">暂无角色条目，可在下方手动填写知情者或留空。</div>';
      const hintText = ownerIsChar
        ? '默认勾选本人；取消勾选表示连本人也不知情（如身世之谜、暗中被下毒等）。'
        : '勾选知晓此秘密的角色；全部不选表示目前无人知情。';

      mountModal(
        `<form data-wb4-sec-form>
           <h3 class="wb4-modal-title">${isEdit ? '编辑隐秘设定' : '添加隐秘设定'}</h3>
           <div class="wb4-field">
             <label>秘密内容（必填）</label>
             <textarea class="wb4-textarea" data-wb4-sec="text" placeholder="写下只有部分人知道的真相…">${escapeHtml((initial && initial.text) || '')}</textarea>
           </div>
           <div class="wb4-field">
             <label>知情者</label>
             <div class="wb4-sub" style="margin-bottom:4px;">${hintText}</div>
             <div class="wb4-check-grid">${knowChecksHtml}</div>
           </div>
           <div class="wb4-field">
             <label>其他知情者（选填，逗号分隔）</label>
             <input type="text" class="wb4-input" data-wb4-sec="extra" value="${escapeHtml(extraKnown)}" placeholder="如尚未建档的角色名" />
           </div>
           <div class="wb4-sub" data-wb4-sec-err style="color:var(--wb4-danger);display:none;margin-bottom:6px;"></div>
           <div class="wb4-modal-actions">
             <button type="button" class="wb4-btn" data-wb4-modal="cancel">取消</button>
             <button type="submit" class="wb4-btn wb4-btn-primary" data-wb4-modal="ok">${isEdit ? '保存修改' : '添加秘密'}</button>
           </div>
         </form>`,
        (bd) => {
          activeDismiss = () => done(null);
          const form = bd.querySelector('[data-wb4-sec-form]');
          const textInp = bd.querySelector('[data-wb4-sec="text"]');
          const extraInp = bd.querySelector('[data-wb4-sec="extra"]');
          const errEl = bd.querySelector('[data-wb4-sec-err]');
          const okBtn = bd.querySelector('[data-wb4-modal="ok"]');
          const cancelBtn = bd.querySelector('[data-wb4-modal="cancel"]');

          const submit = (ev) => {
            if (ev && ev.preventDefault) ev.preventDefault();
            if (ev && ev.stopPropagation) ev.stopPropagation();
            const text = textInp ? String(textInp.value || '').trim() : '';
            if (!text) {
              if (errEl) {
                errEl.textContent = '请先输入秘密内容';
                errEl.style.display = '';
              }
              if (textInp && typeof textInp.focus === 'function') textInp.focus();
              return;
            }
            const checkedIds = [];
            if (typeof bd.querySelectorAll === 'function') {
              for (const chk of bd.querySelectorAll('[data-wb4-sec-know]')) {
                if (chk.checked) checkedIds.push(chk.getAttribute('data-wb4-sec-know'));
              }
            }
            const extra = extraInp ? String(extraInp.value || '') : '';
            done({ text, knownBy: parseKnownByInput(checkedIds, extra) });
          };
          const cancel = (ev) => {
            if (ev && ev.preventDefault) ev.preventDefault();
            if (ev && ev.stopPropagation) ev.stopPropagation();
            done(null);
          };

          if (textInp && typeof textInp.focus === 'function') textInp.focus();
          if (textInp && typeof textInp.addEventListener === 'function') {
            textInp.addEventListener('input', () => {
              if (errEl) errEl.style.display = 'none';
            });
          }
          if (form && typeof form.addEventListener === 'function') form.addEventListener('submit', submit);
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

  function promptEditRelation({ state = null, relation = null, selfId = '' } = {}) {
    if (!relation || typeof relation !== 'object') return Promise.resolve(null);
    return new Promise((resolve) => {
      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        closeAll();
        resolve(val);
      };
      const anchorId = selfId && (relation.fromId === selfId || relation.toId === selfId)
        ? selfId
        : relation.fromId;
      const isFrom = relation.fromId === anchorId;
      const otherId = isFrom ? relation.toId : relation.fromId;
      const selfName = formatParticipantName(state, anchorId);
      const otherName = formatParticipantName(state, otherId);
      const initSelfRole = isFrom ? (relation.labelAB || '') : (relation.labelBA || '');
      const initOtherRole = isFrom ? (relation.labelBA || '') : (relation.labelAB || '');
      const initGroup = String(relation.group || '社会');
      const initNote = String(relation.note || '');
      const isSecretInit = relation.visibility === 'secret';

      const anchorEnt = state && state.entities ? state.entities[anchorId] : null;
      const otherEnt = state && state.entities ? state.entities[otherId] : null;
      const anchorRole = anchorEnt ? getEntityRole(state, anchorEnt) : '';
      const otherRole = otherEnt ? getEntityRole(state, otherEnt) : '';
      let presets = CHAR_REL_PRESETS;
      if (anchorRole === 'item' || otherRole === 'item') {
        presets = ITEM_OWNER_PRESETS.map((lbl) => ({
          label: lbl,
          ab: anchorRole === 'item' ? lbl : '持有',
          ba: anchorRole === 'item' ? '持有' : lbl,
          group: '归属',
        }));
      } else if (anchorRole === 'faction' || otherRole === 'faction') {
        presets = (anchorRole === 'faction' && otherRole !== 'faction')
          ? FACTION_REL_PRESETS.map((p) => ({ ...p, ab: p.ba, ba: p.ab }))
          : FACTION_REL_PRESETS;
      }
      const chipsHtml = presets
        .map((p, idx) => `<button type="button" class="wb4-chip" data-wb4-er-preset="${idx}">${escapeHtml(p.label)}</button>`)
        .join('');

      const allChars = Object.values((state && state.entities) || {}).filter((e) => getEntityRole(state, e) === 'character');
      const charIdSet = new Set(allChars.map((c) => c.id));
      const existingKnown = Array.isArray(relation.knownBy) ? relation.knownBy : [];
      const defaultKnown = (!isSecretInit && !existingKnown.length)
        ? [anchorId, otherId].filter((id) => charIdSet.has(id))
        : existingKnown;
      const knownSet = new Set(defaultKnown);
      const extraKnown = formatKnownByList(state, existingKnown.filter((k) => !charIdSet.has(k))).join(', ');
      const knowChecksHtml = allChars.length
        ? allChars.map((c) => `<label class="wb4-check-item">
            <input type="checkbox" data-wb4-er-know="${escapeHtml(c.id)}" ${knownSet.has(c.id) ? 'checked' : ''} />
            <span>${escapeHtml(c.name)}</span>
          </label>`).join('')
        : '<div class="wb4-empty-inline">暂无角色条目</div>';

      const groupList = ['亲属', '社会', '组织', '归属'];
      if (initGroup && !groupList.includes(initGroup)) groupList.unshift(initGroup);
      const groupOpts = groupList
        .map((g) => `<option value="${escapeHtml(g)}" ${initGroup === g ? 'selected' : ''}>${escapeHtml(g)}</option>`)
        .join('');

      mountModal(
        `<form data-wb4-er-form>
           <h3 class="wb4-modal-title">编辑关系</h3>
           <div class="wb4-sub" style="margin-bottom:8px;">${escapeHtml(selfName)} ↔ ${escapeHtml(otherName)}</div>
           <div class="wb4-chip-row" style="margin-bottom:8px;">${chipsHtml}</div>
           <div class="wb4-grid-2">
             <div class="wb4-field">
               <label>${escapeHtml(selfName)} 是 ${escapeHtml(otherName)} 的</label>
               <input type="text" class="wb4-input" data-wb4-er="selfRole" value="${escapeHtml(initSelfRole)}" placeholder="如 儿子 / 朋友 / 成员" />
             </div>
             <div class="wb4-field">
               <label>${escapeHtml(otherName)} 是 ${escapeHtml(selfName)} 的</label>
               <input type="text" class="wb4-input" data-wb4-er="otherRole" value="${escapeHtml(initOtherRole)}" placeholder="如 父亲 / 朋友 / 所属势力" />
             </div>
           </div>
           <div class="wb4-grid-2">
             <div class="wb4-field">
               <label>关系分组</label>
               <select class="wb4-select" data-wb4-er="group">${groupOpts}</select>
             </div>
             <div class="wb4-field">
               <label>备注说明（选填）</label>
               <input type="text" class="wb4-input" data-wb4-er="note" value="${escapeHtml(initNote)}" placeholder="补充关系细节…" />
             </div>
           </div>
           <label class="wb4-row" style="gap:6px;font-size:12px;margin-bottom:6px;">
             <input type="checkbox" data-wb4-er="secret" ${isSecretInit ? 'checked' : ''} />🤫 仅部分人知晓
           </label>
           <div class="wb4-field" data-wb4-er-known-wrap style="${isSecretInit ? '' : 'display:none;'}">
             <label>关系知情者</label>
             <div class="wb4-check-grid">${knowChecksHtml}</div>
             <input type="text" class="wb4-input" style="margin-top:6px;" data-wb4-er="knownByExtra" value="${escapeHtml(extraKnown)}" placeholder="其他知情者（选填，逗号分隔）" />
           </div>
           <div class="wb4-sub" data-wb4-er-err style="color:var(--wb4-danger);display:none;margin-bottom:6px;"></div>
           <div class="wb4-modal-actions">
             <button type="button" class="wb4-btn" data-wb4-modal="cancel">取消</button>
             <button type="submit" class="wb4-btn wb4-btn-primary" data-wb4-modal="ok">保存修改</button>
           </div>
         </form>`,
        (bd) => {
          activeDismiss = () => done(null);
          const form = bd.querySelector('[data-wb4-er-form]');
          const selfInp = bd.querySelector('[data-wb4-er="selfRole"]');
          const otherInp = bd.querySelector('[data-wb4-er="otherRole"]');
          const grpSel = bd.querySelector('[data-wb4-er="group"]');
          const noteInp = bd.querySelector('[data-wb4-er="note"]');
          const secChk = bd.querySelector('[data-wb4-er="secret"]');
          const knownWrap = bd.querySelector('[data-wb4-er-known-wrap]');
          const extraInp = bd.querySelector('[data-wb4-er="knownByExtra"]');
          const errEl = bd.querySelector('[data-wb4-er-err]');
          const okBtn = bd.querySelector('[data-wb4-modal="ok"]');
          const cancelBtn = bd.querySelector('[data-wb4-modal="cancel"]');

          const submit = (ev) => {
            if (ev && ev.preventDefault) ev.preventDefault();
            if (ev && ev.stopPropagation) ev.stopPropagation();
            const selfRole = selfInp ? String(selfInp.value || '').trim() : '';
            const otherRoleVal = otherInp ? String(otherInp.value || '').trim() : '';
            if (!selfRole && !otherRoleVal) {
              if (errEl) {
                errEl.textContent = '请至少填写一侧关系称谓';
                errEl.style.display = '';
              }
              if (selfInp && typeof selfInp.focus === 'function') selfInp.focus();
              return;
            }
            const isSecret = !!(secChk && secChk.checked);
            const checkedIds = [];
            if (isSecret && typeof bd.querySelectorAll === 'function') {
              for (const chk of bd.querySelectorAll('[data-wb4-er-know]')) {
                if (chk.checked) checkedIds.push(chk.getAttribute('data-wb4-er-know'));
              }
            }
            const extra = extraInp ? String(extraInp.value || '') : '';
            done({
              labelAB: isFrom ? selfRole : otherRoleVal,
              labelBA: isFrom ? otherRoleVal : selfRole,
              group: (grpSel && grpSel.value) || initGroup,
              note: noteInp ? String(noteInp.value || '').trim() : '',
              visibility: isSecret ? 'secret' : 'public',
              knownBy: isSecret ? parseKnownByInput(checkedIds, extra) : [],
            });
          };
          const cancel = (ev) => {
            if (ev && ev.preventDefault) ev.preventDefault();
            if (ev && ev.stopPropagation) ev.stopPropagation();
            done(null);
          };

          if (secChk && typeof secChk.addEventListener === 'function') {
            secChk.addEventListener('change', () => {
              if (knownWrap && knownWrap.style) {
                knownWrap.style.display = secChk.checked ? '' : 'none';
              }
            });
          }
          for (const inp of [selfInp, otherInp]) {
            if (inp && typeof inp.addEventListener === 'function') {
              inp.addEventListener('input', () => {
                if (errEl) errEl.style.display = 'none';
              });
              inp.addEventListener('keydown', (ev) => {
                if (ev.key === 'Enter') submit(ev);
              });
            }
          }
          if (form && typeof form.addEventListener === 'function') form.addEventListener('submit', submit);
          if (okBtn && typeof okBtn.addEventListener === 'function') okBtn.addEventListener('click', submit);
          if (cancelBtn && typeof cancelBtn.addEventListener === 'function') cancelBtn.addEventListener('click', cancel);
          bd.addEventListener('click', (ev) => {
            if (ev && ev.stopPropagation) ev.stopPropagation();
            if (ev.target === bd) return done(null);
            const target = resolveEventElement(ev);
            const presetBtn = target && target.closest ? target.closest('[data-wb4-er-preset]') : null;
            if (presetBtn) {
              if (ev.preventDefault) ev.preventDefault();
              const idx = Number(presetBtn.getAttribute('data-wb4-er-preset'));
              const p = presets[idx];
              if (p) {
                if (selfInp) selfInp.value = p.ab;
                if (otherInp) otherInp.value = p.ba;
                if (grpSel && p.group) grpSel.value = p.group;
                if (errEl) errEl.style.display = 'none';
              }
              return;
            }
            const btn = target && target.closest ? target.closest('[data-wb4-modal]') : null;
            if (!btn) return;
            if (btn.getAttribute('data-wb4-modal') === 'ok') submit(ev);
            else cancel(ev);
          });
        }
      );
    });
  }

  function promptSettingGoal({ state = null } = {}) {
    return new Promise((resolve) => {
      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        closeAll();
        resolve(val);
      };
      const rawCats = state && Array.isArray(state.categories) && state.categories.length
        ? state.categories
        : [{ id: 'cat_char', name: '角色' }, { id: 'cat_loc', name: '地点' }, { id: 'cat_fac', name: '势力' }, { id: 'cat_item', name: '物品' }];
      const catOpts = rawCats
        .map((c) => `<option value="${escapeHtml(c.name)}">${escapeHtml(c.name)}</option>`)
        .join('');
      const allEntities = Object.values((state && state.entities) || {})
        .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN'));
      const entityOpts = allEntities
        .map((e) => `<option value="${escapeHtml(e.name)}">${escapeHtml(e.name)}</option>`)
        .join('');

      mountModal(
        `<form data-wb4-sg-form>
           <h3 class="wb4-modal-title">新增长期设定方向</h3>
           <div class="wb4-sub" style="margin-bottom:10px;">会作为 &lt;setting_goal&gt; 随对话提醒主 API 逐步落实，完成后自动停止注入。</div>
           <div class="wb4-field">
             <label>方向类型</label>
             <select class="wb4-select" data-wb4-sg="kind">
               <option value="auto">自动判断（自行决定新建或修改）</option>
               <option value="build">建设新条目（可放宽单轮新增上限至 3 条）</option>
               <option value="modify">修改指定已有条目（不占新增额度）</option>
             </select>
           </div>
           <div class="wb4-grid-2" data-wb4-sg-build style="display:none;">
             <div class="wb4-field">
               <label>目标分类</label>
               <select class="wb4-select" data-wb4-sg="cat">${catOpts}</select>
             </div>
             <div class="wb4-field">
               <label>目标新增数量</label>
               <input type="number" min="1" max="50" class="wb4-input" data-wb4-sg="need" value="3" placeholder="例如：3" />
             </div>
           </div>
           <div class="wb4-field" data-wb4-sg-target>
             <label data-wb4-sg-target-lbl>关联条目（选填）</label>
             <select class="wb4-select" data-wb4-sg="target">
               <option value="">— 不指定具体条目 —</option>
               ${entityOpts}
             </select>
           </div>
           <div class="wb4-field">
             <label>设定方向内容（必填）</label>
             <textarea class="wb4-textarea" data-wb4-sg="text" placeholder="例：为城南医院补充 3 名风格各异的医生，各自拥有不同的秘密与动机"></textarea>
           </div>
           <div class="wb4-sub" data-wb4-sg-err style="color:var(--wb4-danger);display:none;margin-bottom:6px;"></div>
           <div class="wb4-modal-actions">
             <button type="button" class="wb4-btn" data-wb4-modal="cancel">取消</button>
             <button type="submit" class="wb4-btn wb4-btn-primary" data-wb4-modal="ok">添加方向</button>
           </div>
         </form>`,
        (bd) => {
          activeDismiss = () => done(null);
          const form = bd.querySelector('[data-wb4-sg-form]');
          const kindSel = bd.querySelector('[data-wb4-sg="kind"]');
          const buildBox = bd.querySelector('[data-wb4-sg-build]');
          const catSel = bd.querySelector('[data-wb4-sg="cat"]');
          const needInp = bd.querySelector('[data-wb4-sg="need"]');
          const targetBox = bd.querySelector('[data-wb4-sg-target]');
          const targetLbl = bd.querySelector('[data-wb4-sg-target-lbl]');
          const targetSel = bd.querySelector('[data-wb4-sg="target"]');
          const textInp = bd.querySelector('[data-wb4-sg="text"]');
          const errEl = bd.querySelector('[data-wb4-sg-err]');
          const okBtn = bd.querySelector('[data-wb4-modal="ok"]');
          const cancelBtn = bd.querySelector('[data-wb4-modal="cancel"]');

          const syncFields = () => {
            const k = (kindSel && kindSel.value) || 'auto';
            if (buildBox && buildBox.style) buildBox.style.display = k === 'build' ? '' : 'none';
            if (targetBox && targetBox.style) targetBox.style.display = k === 'build' ? 'none' : '';
            if (targetLbl) targetLbl.textContent = k === 'modify' ? '要修改的目标条目（必填）' : '关联条目（选填）';
            if (errEl) errEl.style.display = 'none';
          };
          syncFields();

          if (kindSel && typeof kindSel.addEventListener === 'function') {
            kindSel.addEventListener('change', syncFields);
          }

          const showErr = (msg) => {
            if (errEl) {
              errEl.textContent = msg;
              errEl.style.display = '';
            }
          };

          const submit = (ev) => {
            if (ev && ev.preventDefault) ev.preventDefault();
            if (ev && ev.stopPropagation) ev.stopPropagation();
            const kind = (kindSel && kindSel.value) || 'auto';
            const text = textInp ? String(textInp.value || '').trim() : '';
            if (!text) {
              showErr('请先填写设定方向内容');
              if (textInp && typeof textInp.focus === 'function') textInp.focus();
              return;
            }
            const cat = kind === 'build' ? ((catSel && catSel.value) || '') : '';
            const needRaw = kind === 'build' && needInp ? Number(needInp.value) : 0;
            const need = kind === 'build' ? Math.max(1, Math.min(50, Math.floor(Number.isFinite(needRaw) && needRaw > 0 ? needRaw : 1))) : 0;
            const target = kind === 'build' ? '' : ((targetSel && targetSel.value) || '').trim();
            if (kind === 'modify' && !target) {
              showErr(allEntities.length ? '请选择要修改的目标条目' : '当前尚无已有条目，请改用「建设新条目」或「自动判断」');
              return;
            }
            done({ kind, text, cat, need, target });
          };
          const cancel = (ev) => {
            if (ev && ev.preventDefault) ev.preventDefault();
            if (ev && ev.stopPropagation) ev.stopPropagation();
            done(null);
          };

          if (textInp && typeof textInp.focus === 'function') textInp.focus();
          if (textInp && typeof textInp.addEventListener === 'function') {
            textInp.addEventListener('input', () => {
              if (errEl) errEl.style.display = 'none';
            });
          }
          if (form && typeof form.addEventListener === 'function') form.addEventListener('submit', submit);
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

  function buildSearchIndex(state) {
    const items = [];
    const navItems = [
      { kind: '视图', id: 'dashboard', title: '总览', sub: '世界概览、维护状态与导演指令' },
      { kind: '视图', id: 'archive', title: '世界档案', sub: '角色、势力、器物与设定管理' },
      { kind: '视图', id: 'graph', title: '关系图谱', sub: '角色关系、势力归属与器物归属' },
      { kind: '视图', id: 'chronicle', title: '编年史', sub: '剧情时间线与伏笔任务看板' },
      { kind: '视图', id: 'review', title: '待确认与回溯', sub: '变更确认、快照与历史回退' },
      { kind: '视图', id: 'workshop', title: 'AI 工坊', sub: '双模式生成、设定方向与开局拆解' },
      { kind: '视图', id: 'templates', title: '模板库', sub: '提前搭建世界模板与人物自动挂载' },
      { kind: '视图', id: 'settings', title: '设置', sub: '主 API 开关、工坊模式、主题与备份' },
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
        activeDismiss = () => closeAll();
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
    promptSceneEditor,
    promptChronicleEvent,
    promptThread,
    promptSecret,
    promptEditRelation,
    promptSettingGoal,
    openCommandSearch,
    hasActiveModal,
    dismissActive,
    closeAll,
    teardown,
  };
}
