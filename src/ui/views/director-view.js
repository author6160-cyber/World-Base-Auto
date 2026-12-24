/* ============================================================
 * 世界基底（自动）v4.1 · 视图⑧：导演干预面板
 * ------------------------------------------------------------
 * 去除 IN_CHAT d0/d1 / LOD / 钉选 L2 等开发术语；
 * 出场微调严格按固定分类角色过滤，默认仅列角色，排除地点/规则/历史。
 * ============================================================ */
import { getEntityRole } from '../../core/schema.js';
import { isDirectorUsed, isOneShotAlive } from '../../director/director.js';
import { escapeHtml } from '../dom.js';

const SCOPE_META = [
  ['character', '角色'],
  ['faction', '势力'],
  ['item', '器物'],
];

export function render(viewCtx) {
  const { state, chatMessages, uiState } = viewCtx;
  const ds = (state && state.director) || { enabled: true, note: null, godMode: { on: false, offFrom: -1 }, sceneOverrides: {} };
  const alive = ds.note && isOneShotAlive(ds.note.at, chatMessages);
  const used = ds.note && isDirectorUsed(ds, chatMessages);
  const statusText = !ds.note
    ? '未设置'
    : (alive ? (used ? '已生效 · 可重新生成重试' : '待生效（下一轮生效）') : '已过期');

  const scope = SCOPE_META.some(([k]) => k === (uiState && uiState.directorScope)) ? uiState.directorScope : 'character';
  const allEntities = Object.values((state && state.entities) || {});
  const counts = {
    character: allEntities.filter((e) => getEntityRole(state, e) === 'character').length,
    faction: allEntities.filter((e) => getEntityRole(state, e) === 'faction').length,
    item: allEntities.filter((e) => getEntityRole(state, e) === 'item').length,
  };

  const ov = ds.sceneOverrides || {};
  const fpSet = new Set(ov.forcePresentIds || []);
  const faSet = new Set(ov.forceAbsentIds || []);
  const pinSet = new Set(ov.pinNextIds || []);
  const muteSet = new Set(ov.muteNextIds || []);
  const presentSet = new Set((state && state.scene && state.scene.presentEntityIds) || []);

  const hasAnyOverride = (id) => fpSet.has(id) || faSet.has(id) || pinSet.has(id) || muteSet.has(id);
  const scopedEntities = allEntities
    .filter((e) => getEntityRole(state, e) === scope)
    .sort((a, b) => {
      const ao = hasAnyOverride(a.id) ? 1 : 0;
      const bo = hasAnyOverride(b.id) ? 1 : 0;
      if (ao !== bo) return bo - ao;
      const ap = presentSet.has(a.id) ? 1 : 0;
      const bp = presentSet.has(b.id) ? 1 : 0;
      if (ap !== bp) return bp - ap;
      return a.name.localeCompare(b.name, 'zh-CN');
    });

  const scopeLabel = SCOPE_META.find(([k]) => k === scope)?.[1] || '角色';
  const microRows = scopedEntities.map((e) => `
    <div class="wb4-row" style="justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--wb4-border);">
      <span>${escapeHtml(e.name)}${presentSet.has(e.id) ? ' <span class="wb4-badge wb4-badge-accent">在场</span>' : ''}</span>
      <div class="wb4-row" style="gap:4px;">
        <button type="button" class="wb4-btn wb4-btn-sm ${fpSet.has(e.id) ? 'active' : ''}" data-wb4-action="dir:toggle_ov" data-kind="forcePresentIds" data-id="${escapeHtml(e.id)}">必出场</button>
        <button type="button" class="wb4-btn wb4-btn-sm ${faSet.has(e.id) ? 'wb4-btn-danger' : ''}" data-wb4-action="dir:toggle_ov" data-kind="forceAbsentIds" data-id="${escapeHtml(e.id)}">暂离</button>
        <button type="button" class="wb4-btn wb4-btn-sm ${pinSet.has(e.id) ? 'active' : ''}" data-wb4-action="dir:toggle_ov" data-kind="pinNextIds" data-id="${escapeHtml(e.id)}">详细提醒</button>
        <button type="button" class="wb4-btn wb4-btn-sm ${muteSet.has(e.id) ? 'wb4-btn-danger' : ''}" data-wb4-action="dir:toggle_ov" data-kind="muteNextIds" data-id="${escapeHtml(e.id)}">本轮不带入</button>
      </div>
    </div>`).join('');

  return `
    <div class="wb4-card">
      <div class="wb4-row" style="justify-content:space-between;">
        <div>
          <h3 class="wb4-card-title">导演干预总开关</h3>
          <div class="wb4-sub">关闭后不会向对话中添加任何导演指令或上帝模式提示，可随时重新开启。</div>
        </div>
        <button type="button" class="wb4-btn ${ds.enabled ? 'wb4-btn-primary' : ''}" data-wb4-action="dir:toggle_master">${ds.enabled ? '已启用' : '已关闭'}</button>
      </div>
    </div>

    <div class="wb4-card" data-dir-form>
      <div class="wb4-card-head">
        <div class="wb4-card-info">
          <h3 class="wb4-card-title">导演指令（仅本轮生效）</h3>
          <div class="wb4-sub">状态：<span class="wb4-badge ${alive ? 'wb4-badge-accent' : ''}">${escapeHtml(statusText)}</span> · 回复完成后会保留以便重试，发送下一条消息后自动清除。</div>
        </div>
      </div>
      <textarea class="wb4-textarea" data-dir="note" placeholder="写下本轮希望发生的核心剧情（只安排方向，不会替你代写台词）…">${escapeHtml((ds.note && ds.note.text) || '')}</textarea>
      <div class="wb4-row" style="margin-top:8px;justify-content:space-between;">
        <div class="wb4-row">
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="dir:chip" data-text="让对方主动开口推进关键对话并给出明确反应">对话推进</button>
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="dir:chip" data-text="本轮发生一个意外转折并揭示新线索">意外转折</button>
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="dir:chip" data-text="本轮适当加快节奏，推动冲突升级">节奏加快</button>
        </div>
        <div class="wb4-row">
          ${ds.note ? '<button type="button" class="wb4-btn wb4-btn-danger" data-wb4-action="dir:clear">取消指令</button>' : ''}
          <button type="button" class="wb4-btn wb4-btn-primary" data-wb4-action="dir:save">设定导演指令</button>
        </div>
      </div>
    </div>

    <div class="wb4-card">
      <div class="wb4-row" style="justify-content:space-between;">
        <div>
          <h3 class="wb4-card-title">上帝模式</h3>
          <div class="wb4-sub">开启时，你想要的结果会顺利达成且无负面反噬；关闭后会自动平滑过渡两轮。</div>
        </div>
        <button type="button" class="wb4-btn ${ds.godMode && ds.godMode.on ? 'wb4-btn-primary' : ''}" data-wb4-action="dir:toggle_god">${ds.godMode && ds.godMode.on ? '已开启' : '未开启'}</button>
      </div>
    </div>

    <div class="wb4-card">
      <div class="wb4-card-head">
        <div class="wb4-card-info">
          <h3 class="wb4-card-title">本轮出场与提醒微调</h3>
          <div class="wb4-sub">只列出可参与剧情的角色、势力与器物（已自动排除地点、世界规则和历史）；发下一条消息后自动复位。</div>
        </div>
        <div class="wb4-card-acts"><button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="dir:clear_ov">全部复位</button></div>
      </div>
      <div class="wb4-row" style="margin-bottom:8px;">
        ${SCOPE_META.map(([k, lbl]) => `<button type="button" class="wb4-btn wb4-btn-sm ${scope === k ? 'active' : ''}" data-wb4-action="dir:scope" data-val="${k}">${lbl} (${counts[k]})</button>`).join('')}
      </div>
      ${microRows || `<div class="wb4-empty-inline">当前暂无「${scopeLabel}」条目可调整。</div>`}
    </div>`;
}

export async function handleAction(action, el, viewCtx) {
  const { actions, panelEl, uiState } = viewCtx;
  if (action === 'dir:scope') {
    const val = el.getAttribute('data-val');
    if (SCOPE_META.some(([k]) => k === val)) {
      uiState.directorScope = val;
      viewCtx.rerender();
    }
    return true;
  }
  if (action === 'dir:toggle_master') {
    actions.toggleDirectorEnabled();
    return true;
  }
  if (action === 'dir:chip') {
    const ta = panelEl && panelEl.querySelector('[data-dir="note"]');
    const chipText = String(el.getAttribute('data-text') || '').trim();
    if (ta && chipText) {
      const cur = String(ta.value || '').trim();
      if (!cur) ta.value = chipText;
      else if (!cur.includes(chipText)) ta.value = `${cur}；${chipText}`;
      if (viewCtx.modal && typeof viewCtx.modal.toast === 'function') {
        viewCtx.modal.toast('已填入草稿，点击「设定导演指令」生效', 'info');
      }
    }
    return true;
  }
  if (action === 'dir:save') {
    const ta = panelEl && panelEl.querySelector('[data-dir="note"]');
    if (ta) actions.setDirectorNote(ta.value);
    return true;
  }
  if (action === 'dir:clear') {
    actions.clearDirectorNote();
    return true;
  }
  if (action === 'dir:toggle_god') {
    actions.toggleGodMode();
    return true;
  }
  if (action === 'dir:toggle_ov') {
    actions.toggleSceneOverride(el.getAttribute('data-kind'), el.getAttribute('data-id'));
    return true;
  }
  if (action === 'dir:clear_ov') {
    actions.clearSceneOverrides();
    return true;
  }
  return false;
}
