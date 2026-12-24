/* ============================================================
 * 世界基底（自动）v4.0 · 视图③：原生 SVG 交互式关系图谱
 * ------------------------------------------------------------
 * 零外部重型库依赖：确定性分层环形 + 轻量斥力排版，支持按在场 / 秘密
 * 筛选、缩放、点击节点速览档案、以及增删改有向/秘密关系。
 * ============================================================ */
import { escapeHtml, truncate } from '../dom.js';

const GROUP_COLORS = {
  亲属: '#f59e0b',
  社会: '#10b981',
  组织: '#3b82f6',
};

export function computeGraphLayout(state, opts = {}) {
  const width = Number(opts.width) || 760;
  const height = Number(opts.height) || 440;
  const filter = opts.filter || 'all';
  const categoryId = opts.categoryId || 'all';

  const entities = Object.values((state && state.entities) || {});
  const relations = Object.values((state && state.relations) || {});
  const presentSet = new Set((state && state.scene && state.scene.presentEntityIds) || []);

  const visibleRels = relations.filter((r) => {
    if (!r || !state.entities[r.fromId] || !state.entities[r.toId]) return false;
    if (filter === 'secret' && r.visibility !== 'secret') return false;
    if (filter === 'present' && !presentSet.has(r.fromId) && !presentSet.has(r.toId)) return false;
    return true;
  });

  const relNodeIds = new Set();
  for (const r of visibleRels) {
    relNodeIds.add(r.fromId);
    relNodeIds.add(r.toId);
  }

  let visibleNodes = entities.filter((e) => {
    if (categoryId !== 'all' && e.catId !== categoryId && !relNodeIds.has(e.id)) return false;
    if (filter === 'present') return presentSet.has(e.id) || relNodeIds.has(e.id);
    if (filter === 'secret') return e.visibility === 'secret' || relNodeIds.has(e.id);
    return true;
  });
  // 控制单屏可读上限：优先保留在场与有连线节点
  visibleNodes.sort((a, b) => {
    const ap = presentSet.has(a.id) ? 1 : 0;
    const bp = presentSet.has(b.id) ? 1 : 0;
    if (ap !== bp) return bp - ap;
    const ar = relNodeIds.has(a.id) ? 1 : 0;
    const br = relNodeIds.has(b.id) ? 1 : 0;
    if (ar !== br) return br - ar;
    return a.id.localeCompare(b.id);
  });
  visibleNodes = visibleNodes.slice(0, 48);
  const nodeIdSet = new Set(visibleNodes.map((n) => n.id));
  const edges = visibleRels.filter((r) => nodeIdSet.has(r.fromId) && nodeIdSet.has(r.toId));

  const cx = width / 2;
  const cy = height / 2;
  const rx = Math.max(90, width * 0.36);
  const ry = Math.max(80, height * 0.36);

  const nodes = visibleNodes.map((ent, idx) => {
    if (visibleNodes.length === 1) {
      return { id: ent.id, name: ent.name, x: cx, y: cy, inScene: presentSet.has(ent.id), secret: ent.visibility === 'secret', catId: ent.catId };
    }
    const angle = (idx / visibleNodes.length) * Math.PI * 2 - Math.PI / 2;
    const ringScale = presentSet.has(ent.id) ? 0.52 : 1.0;
    return {
      id: ent.id,
      name: ent.name,
      x: cx + Math.cos(angle) * rx * ringScale,
      y: cy + Math.sin(angle) * ry * ringScale,
      inScene: presentSet.has(ent.id),
      secret: ent.visibility === 'secret',
      catId: ent.catId,
    };
  });

  // 轻量确定性斥力+弹簧迭代，减少节点重叠
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (let step = 0; step < 18; step++) {
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i];
        const b = nodes[j];
        const dx = b.x - a.x || 0.5;
        const dy = b.y - a.y || 0.5;
        const dist = Math.hypot(dx, dy) || 1;
        if (dist < 92) {
          const push = (92 - dist) * 0.14;
          const ux = dx / dist;
          const uy = dy / dist;
          a.x -= ux * push;
          a.y -= uy * push;
          b.x += ux * push;
          b.y += uy * push;
        }
      }
    }
    for (const e of edges) {
      const a = byId.get(e.fromId);
      const b = byId.get(e.toId);
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy) || 1;
      if (dist > 165) {
        const pull = (dist - 165) * 0.04;
        const ux = dx / dist;
        const uy = dy / dist;
        a.x += ux * pull;
        a.y += uy * pull;
        b.x -= ux * pull;
        b.y -= uy * pull;
      }
    }
    for (const n of nodes) {
      n.x = Math.max(54, Math.min(width - 54, Number.isFinite(n.x) ? n.x : cx));
      n.y = Math.max(36, Math.min(height - 36, Number.isFinite(n.y) ? n.y : cy));
    }
  }

  return { width, height, nodes, edges };
}

export function renderGraphSvg(state, layout, selectedNodeId = '', zoom = 1) {
  const { width, height, nodes, edges } = layout;
  if (!nodes.length) {
    return '<div class="wb4-empty" style="padding:100px 16px;">当前筛选下暂无节点或关系。</div>';
  }
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const z = Math.max(0.5, Math.min(2.2, Number(zoom) || 1));
  const vw = width / z;
  const vh = height / z;
  const vx = (width - vw) / 2;
  const vy = (height - vh) / 2;

  const edgeSvg = edges
    .map((r) => {
      const a = nodeMap.get(r.fromId);
      const b = nodeMap.get(r.toId);
      if (!a || !b) return '';
      const color = r.visibility === 'secret' ? '#a78bfa' : (GROUP_COLORS[r.group] || '#64748b');
      const dash = r.visibility === 'secret' ? ' stroke-dasharray="5,4"' : '';
      const mx = ((a.x + b.x) / 2).toFixed(1);
      const my = ((a.y + b.y) / 2 - 4).toFixed(1);
      const label = r.labelAB || r.labelBA || '';
      return `<g data-wb4-action="graph:edge" data-id="${escapeHtml(r.id)}" style="cursor:pointer;">
        <line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}" stroke="${color}" stroke-width="2" stroke-opacity="0.72"${dash} />
        ${label ? `<text x="${mx}" y="${my}" text-anchor="middle" font-size="10" fill="${color}">${escapeHtml(truncate(label, 12))}</text>` : ''}
      </g>`;
    })
    .join('');

  const nodeSvg = nodes
    .map((n) => {
      const isSel = n.id === selectedNodeId;
      const fill = n.inScene ? '#10b981' : (n.secret ? '#a78bfa' : '#334155');
      const stroke = isSel ? '#f59e0b' : (n.inScene ? '#6ee7b7' : 'rgba(255,255,255,0.28)');
      return `<g class="wb4-graph-node" data-wb4-action="graph:node" data-id="${escapeHtml(n.id)}" transform="translate(${n.x.toFixed(1)},${n.y.toFixed(1)})">
        <circle r="${n.inScene ? 20 : 16}" fill="${fill}" stroke="${stroke}" stroke-width="${isSel ? 3 : 1.5}" />
        <text y="${n.inScene ? 34 : 30}" text-anchor="middle">${escapeHtml(truncate(n.name, 10))}</text>
      </g>`;
    })
    .join('');

  return `<svg class="wb4-graph-svg" viewBox="${vx.toFixed(1)} ${vy.toFixed(1)} ${vw.toFixed(1)} ${vh.toFixed(1)}" xmlns="http://www.w3.org/2000/svg">${edgeSvg}${nodeSvg}</svg>`;
}

export function render(viewCtx) {
  const { state, uiState } = viewCtx;
  const filter = uiState.graphFilter || 'all';
  const zoom = Number(uiState.graphZoom) || 1;
  const selectedId = uiState.graphSelectedId || '';
  const layout = computeGraphLayout(state, { filter, width: 760, height: 440 });
  const svgHtml = renderGraphSvg(state, layout, selectedId, zoom);

  const entityOpts = Object.values((state && state.entities) || {})
    .map((e) => `<option value="${escapeHtml(e.id)}">${escapeHtml(e.name)}</option>`)
    .join('');

  const selEnt = selectedId && state.entities[selectedId];
  const selRels = selEnt
    ? Object.values(state.relations || {}).filter((r) => r.fromId === selEnt.id || r.toId === selEnt.id)
    : [];

  const detailHtml = selEnt
    ? `<div class="wb4-card">
        <div class="wb4-card-head">
          <div class="wb4-card-info"><h3 class="wb4-card-title">${escapeHtml(selEnt.name)}</h3><div class="wb4-sub">${escapeHtml(truncate((selEnt.canon && selEnt.canon.summary) || '暂无核心设定', 90))}</div></div>
          <div class="wb4-card-acts"><button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="dash:open_entity" data-id="${escapeHtml(selEnt.id)}">编辑档案</button></div>
        </div>
        <div class="wb4-sub" style="margin-bottom:6px;">关联关系 (${selRels.length})</div>
        ${selRels.map((r) => {
          const otherId = r.fromId === selEnt.id ? r.toId : r.fromId;
          const otherName = (state.entities[otherId] && state.entities[otherId].name) || otherId;
          const lbl = r.fromId === selEnt.id ? r.labelAB : (r.labelBA || r.labelAB);
          return `<div class="wb4-row" style="justify-content:space-between;padding:4px 0;border-bottom:1px solid var(--wb4-border);">
            <span class="wb4-sub">${r.visibility === 'secret' ? '🤫 ' : ''}${escapeHtml(otherName)}（${escapeHtml(lbl)}）</span>
            <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-danger" data-wb4-action="graph:del_rel" data-id="${escapeHtml(r.id)}">删</button>
          </div>`;
        }).join('') || '<div class="wb4-empty-inline">暂无连线</div>'}
      </div>`
    : '<div class="wb4-card"><div class="wb4-empty">点击图谱中的节点查看档案与关联关系。</div></div>';

  return `
    <div class="wb4-card" style="padding:10px 12px;">
      <div class="wb4-row" style="justify-content:space-between;">
        <div class="wb4-row">
          ${[['all', '全部网络'], ['present', '当前在场'], ['secret', '仅秘密关系']]
            .map(([k, lbl]) => `<button type="button" class="wb4-btn wb4-btn-sm ${filter === k ? 'active' : ''}" data-wb4-action="graph:filter" data-val="${k}">${lbl}</button>`)
            .join('')}
          <span class="wb4-sub">节点 ${layout.nodes.length} · 连线 ${layout.edges.length}</span>
        </div>
        <div class="wb4-row">
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="graph:zoom" data-val="-0.2">−</button>
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="graph:zoom" data-val="reset">适配</button>
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="graph:zoom" data-val="0.2">＋</button>
        </div>
      </div>
    </div>
    <div class="wb4-split" style="grid-template-columns:minmax(0,1fr) minmax(240px,300px);">
      <div class="wb4-graph-wrap">${svgHtml}</div>
      <div>
        ${detailHtml}
        <div class="wb4-card" data-graph-rel-form>
          <h3 class="wb4-card-title" style="margin-bottom:8px;">新建关系连线</h3>
          <div class="wb4-field"><label>甲</label><select class="wb4-select" data-gr="from">${entityOpts}</select></div>
          <div class="wb4-field"><label>乙</label><select class="wb4-select" data-gr="to">${entityOpts}</select></div>
          <div class="wb4-grid-2">
            <div class="wb4-field"><label>甲是乙的</label><input class="wb4-input" data-gr="ab" placeholder="如 师兄/债主" /></div>
            <div class="wb4-field"><label>乙是甲的</label><input class="wb4-input" data-gr="ba" placeholder="如 师弟/债务人" /></div>
          </div>
          <div class="wb4-row" style="justify-content:space-between;margin-bottom:8px;">
            <select class="wb4-select" style="width:auto;" data-gr="group"><option value="亲属">亲属</option><option value="社会" selected>社会</option><option value="组织">组织</option></select>
            <label class="wb4-row" style="gap:4px;font-size:12px;"><input type="checkbox" data-gr="secret" />🤫秘密</label>
          </div>
          <button type="button" class="wb4-btn wb4-btn-primary" style="width:100%;" data-wb4-action="graph:add_rel">添加关系</button>
        </div>
      </div>
    </div>`;
}

export async function handleAction(action, el, viewCtx) {
  const { actions, modal, uiState, panelEl } = viewCtx;
  if (action === 'graph:filter') {
    uiState.graphFilter = el.getAttribute('data-val') || 'all';
    viewCtx.rerender();
    return true;
  }
  if (action === 'graph:zoom') {
    const val = el.getAttribute('data-val');
    if (val === 'reset') uiState.graphZoom = 1;
    else uiState.graphZoom = Math.max(0.5, Math.min(2.2, (Number(uiState.graphZoom) || 1) + Number(val)));
    viewCtx.rerender();
    return true;
  }
  if (action === 'graph:node') {
    uiState.graphSelectedId = el.getAttribute('data-id') || '';
    viewCtx.rerender();
    return true;
  }
  if (action === 'graph:edge') {
    modal.toast('可点击端点节点后删除或新建关系', 'info');
    return true;
  }
  if (action === 'graph:add_rel') {
    const form = panelEl && panelEl.querySelector('[data-graph-rel-form]');
    if (!form) return true;
    const fromId = form.querySelector('[data-gr="from"]')?.value;
    const toId = form.querySelector('[data-gr="to"]')?.value;
    const labelAB = (form.querySelector('[data-gr="ab"]')?.value || '').trim();
    const labelBA = (form.querySelector('[data-gr="ba"]')?.value || '').trim();
    const group = form.querySelector('[data-gr="group"]')?.value || '社会';
    const isSecret = !!form.querySelector('[data-gr="secret"]')?.checked;
    if (!fromId || !toId || fromId === toId || (!labelAB && !labelBA)) {
      modal.toast('请选择两个不同实体并填写称谓', 'warn');
      return true;
    }
    actions.addRelationManual({ fromId, toId, labelAB, labelBA, group, visibility: isSecret ? 'secret' : 'public' });
    modal.toast('关系已添加', 'info');
    return true;
  }
  if (action === 'graph:del_rel') {
    const id = el.getAttribute('data-id');
    const ok = await modal.confirm({ title: '删除关系', message: '确认移除该条关系连线？', danger: true });
    if (ok) actions.deleteRelationManual(id);
    return true;
  }
  return false;
}
