/* ============================================================
 * 世界基底（自动）v4.0 · 视图⑧：导演 / 干预子模块面板
 * ============================================================ */
import { isDirectorUsed, isOneShotAlive } from '../../director/director.js';
import { escapeHtml } from '../dom.js';

export function render(viewCtx) {
  const { state, chatMessages } = viewCtx;
  const ds = (state && state.director) || { enabled: true, note: null, godMode: { on: false, offFrom: -1 }, sceneOverrides: {} };
  const alive = ds.note && isOneShotAlive(ds.note.at, chatMessages);
  const used = ds.note && isDirectorUsed(ds, chatMessages);
  const statusText = !ds.note
    ? '未设置'
    : (alive ? (used ? '已生效 · 可重新生成重试' : '待生效（下一轮注入 IN_CHAT d0）') : '已过期');

  const entities = Object.values((state && state.entities) || {});
  const ov = ds.sceneOverrides || {};
  const fpSet = new Set(ov.forcePresentIds || []);
  const faSet = new Set(ov.forceAbsentIds || []);
  const pinSet = new Set(ov.pinNextIds || []);
  const muteSet = new Set(ov.muteNextIds || []);

  const microRows = entities.slice(0, 24).map((e) => `
    <div class="wb4-row" style="justify-content:space-between;padding:4px 0;border-bottom:1px solid var(--wb4-border);">
      <span>${escapeHtml(e.name)}</span>
      <div class="wb4-row" style="gap:4px;">
        <button type="button" class="wb4-btn wb4-btn-sm ${fpSet.has(e.id) ? 'active' : ''}" data-wb4-action="dir:toggle_ov" data-kind="forcePresentIds" data-id="${escapeHtml(e.id)}">强在场</button>
        <button type="button" class="wb4-btn wb4-btn-sm ${faSet.has(e.id) ? 'wb4-btn-danger' : ''}" data-wb4-action="dir:toggle_ov" data-kind="forceAbsentIds" data-id="${escapeHtml(e.id)}">暂离</button>
        <button type="button" class="wb4-btn wb4-btn-sm ${pinSet.has(e.id) ? 'active' : ''}" data-wb4-action="dir:toggle_ov" data-kind="pinNextIds" data-id="${escapeHtml(e.id)}">钉选L2</button>
        <button type="button" class="wb4-btn wb4-btn-sm ${muteSet.has(e.id) ? 'wb4-btn-danger' : ''}" data-wb4-action="dir:toggle_ov" data-kind="muteNextIds" data-id="${escapeHtml(e.id)}">静音</button>
      </div>
    </div>`).join('');

  return `
    <div class="wb4-card">
      <div class="wb4-row" style="justify-content:space-between;">
        <div>
          <h3 class="wb4-card-title">导演 / 干预子模块总开关</h3>
          <div class="wb4-sub">关闭后零提示词注入、零上下文开销，可随时重新开启。</div>
        </div>
        <button type="button" class="wb4-btn ${ds.enabled ? 'wb4-btn-primary' : ''}" data-wb4-action="dir:toggle_master">${ds.enabled ? '已启用' : '已关闭'}</button>
      </div>
    </div>

    <div class="wb4-card" data-dir-form>
      <div class="wb4-card-head">
        <div class="wb4-card-info">
          <h3 class="wb4-card-title">导演指令（IN_CHAT d0 · 一次性）</h3>
          <div class="wb4-sub">状态：<span class="wb4-badge ${alive ? 'wb4-badge-accent' : ''}">${escapeHtml(statusText)}</span> · 回复落地后保留以便重新生成重试，发下一条消息后自动清理。</div>
        </div>
      </div>
      <textarea class="wb4-textarea" data-dir="note" placeholder="输入本轮必须发生的剧情锚点（双方有来有往完整演出，不替 <user> 写台词）…">${escapeHtml((ds.note && ds.note.text) || '')}</textarea>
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
          <h3 class="wb4-card-title">上帝模式（IN_CHAT d1）</h3>
          <div class="wb4-sub">开启时 &lt;user&gt; 想要的结果必然达成且无反噬；关闭后自动维持 2 轮纠偏衰减。</div>
        </div>
        <button type="button" class="wb4-btn ${ds.godMode && ds.godMode.on ? 'wb4-btn-primary' : ''}" data-wb4-action="dir:toggle_god">${ds.godMode && ds.godMode.on ? '已开启' : '未开启'}</button>
      </div>
    </div>

    <div class="wb4-card">
      <div class="wb4-card-head">
        <div class="wb4-card-info"><h3 class="wb4-card-title">本轮调度微操（单轮生效）</h3><div class="wb4-sub">与 LOD 调度引擎实时联动，发下一条用户消息后自动复位。</div></div>
        <div class="wb4-card-acts"><button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="dir:clear_ov">全部复位</button></div>
      </div>
      ${microRows || '<div class="wb4-empty-inline">暂无实体可微操</div>'}
    </div>`;
}

export async function handleAction(action, el, viewCtx) {
  const { actions, panelEl } = viewCtx;
  if (action === 'dir:toggle_master') {
    actions.toggleDirectorEnabled();
    return true;
  }
  if (action === 'dir:chip') {
    const ta = panelEl && panelEl.querySelector('[data-dir="note"]');
    if (ta) ta.value = el.getAttribute('data-text') || '';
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
