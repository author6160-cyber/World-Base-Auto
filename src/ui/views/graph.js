/* ============================================================
 * 世界基底（自动）v4.3 · 视图③：分视角可拖拽关系图谱（原生 SVG）
 * ------------------------------------------------------------
 * 彻底拆分三个独立视角，绝不混在一张图上，且排除地点/世界规则/历史等无关项：
 *   - character : 角色关系（仅角色 ↔ 角色，含玩家本人虚拟节点）
 *   - faction   : 势力归属（角色/玩家 ↔ 势力、势力 ↔ 势力）
 *   - item      : 器物归属（器物 ↔ 角色/势力/玩家，清晰区分已归属与无主器物）
 * 放大后支持单指拖动平移 / 桌面鼠标拖拽平移 / 双指捏合缩放 / 滚轮缩放。
 * ============================================================ */
import { USER_TOKEN } from '../../core/constants.js';
import { getEntityRole } from '../../core/schema.js';
import {
  CHAR_REL_PRESETS,
  FACTION_REL_PRESETS,
  USER_LABEL,
  escapeHtml,
  formatParticipantName,
  formatRelationPerspective,
  truncate,
} from '../dom.js';

const GROUP_COLORS = {
  亲属: '#f59e0b',
  社会: '#10b981',
  组织: '#3b82f6',
  归属: '#38bdf8',
};

const MODE_META = {
  character: { id: 'character', label: '角色关系', hint: '仅展示角色与角色之间的关系（含人物、宠物、伙伴）' },
  faction: { id: 'faction', label: '势力归属', hint: '仅展示角色与势力、以及势力之间的隶属与往来' },
  item: { id: 'item', label: '器物归属', hint: '仅展示器物与角色/势力的归属，并单独标出无主器物' },
};

function isItemOwnedByInventory(state, itemEnt) {
  if (!itemEnt || !state || !state.entities) return false;
  const itemName = String(itemEnt.name || '').trim().toLowerCase();
  if (!itemName) return false;
  for (const ent of Object.values(state.entities)) {
    if (!ent || ent.id === itemEnt.id) continue;
    const role = getEntityRole(state, ent);
    if (role !== 'character' && role !== 'faction') continue;
    const inv = ent.state && Array.isArray(ent.state.inventory) ? ent.state.inventory : [];
    if (inv.some((x) => String(x || '').trim().toLowerCase() === itemName)) return true;
  }
  return false;
}

export function computeGraphLayout(state, opts = {}) {
  const width = Number(opts.width) || 760;
  const height = Number(opts.height) || 440;
  const filter = opts.filter || 'all';
  const mode = MODE_META[opts.mode] ? opts.mode : 'character';

  const entities = Object.values((state && state.entities) || {});
  const relations = Object.values((state && state.relations) || {});
  const presentSet = new Set((state && state.scene && state.scene.presentEntityIds) || []);

  const roleMap = new Map();
  for (const e of entities) roleMap.set(e.id, getEntityRole(state, e));
  roleMap.set(USER_TOKEN, 'character');

  const hasNode = (id) => id === USER_TOKEN || Boolean(state && state.entities && state.entities[id]);
  const roleOfId = (id) => (id === USER_TOKEN ? 'character' : roleMap.get(id));

  const visibleRels = relations.filter((r) => {
    if (!r || !hasNode(r.fromId) || !hasNode(r.toId)) return false;
    const rf = roleOfId(r.fromId);
    const rt = roleOfId(r.toId);
    if (mode === 'character') {
      if (rf !== 'character' || rt !== 'character') return false;
    } else if (mode === 'faction') {
      const okPair = (rf === 'faction' && (rt === 'character' || rt === 'faction'))
        || (rt === 'faction' && (rf === 'character' || rf === 'faction'));
      if (!okPair) return false;
    } else if (mode === 'item') {
      const okPair = (rf === 'item' && (rt === 'character' || rt === 'faction'))
        || (rt === 'item' && (rf === 'character' || rf === 'faction'));
      if (!okPair) return false;
    }
    if (filter === 'secret' && r.visibility !== 'secret') return false;
    if (filter === 'present' && r.fromId !== USER_TOKEN && r.toId !== USER_TOKEN && !presentSet.has(r.fromId) && !presentSet.has(r.toId)) return false;
    return true;
  });

  const relNodeIds = new Set();
  for (const r of visibleRels) {
    relNodeIds.add(r.fromId);
    relNodeIds.add(r.toId);
  }

  const ownedItemIds = new Set();
  if (mode === 'item') {
    for (const r of visibleRels) {
      if (roleOfId(r.fromId) === 'item') ownedItemIds.add(r.fromId);
      if (roleOfId(r.toId) === 'item') ownedItemIds.add(r.toId);
    }
    for (const e of entities) {
      if (roleMap.get(e.id) === 'item' && isItemOwnedByInventory(state, e)) {
        ownedItemIds.add(e.id);
      }
    }
  }

  let visibleNodes = entities.filter((e) => {
    const role = roleMap.get(e.id);
    if (mode === 'character') {
      if (role !== 'character') return false;
    } else if (mode === 'faction') {
      if (role !== 'faction' && !(role === 'character' && (relNodeIds.has(e.id) || presentSet.has(e.id)))) {
        return false;
      }
    } else if (mode === 'item') {
      if (role !== 'item' && !((role === 'character' || role === 'faction') && relNodeIds.has(e.id))) {
        return false;
      }
    }
    if (filter === 'present') return presentSet.has(e.id) || relNodeIds.has(e.id);
    if (filter === 'secret') return e.visibility === 'secret' || relNodeIds.has(e.id);
    return true;
  });

  if (relNodeIds.has(USER_TOKEN)) {
    visibleNodes.push({
      id: USER_TOKEN,
      name: USER_LABEL,
      catId: 'cat_char',
      visibility: 'public',
      _isUser: true,
    });
  }

  visibleNodes.sort((a, b) => {
    const ap = (presentSet.has(a.id) || a._isUser) ? 1 : 0;
    const bp = (presentSet.has(b.id) || b._isUser) ? 1 : 0;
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
    const isUser = ent._isUser === true;
    const role = isUser ? 'character' : roleMap.get(ent.id);
    const inScene = isUser || presentSet.has(ent.id);
    const unowned = mode === 'item' && role === 'item' && !ownedItemIds.has(ent.id);
    if (visibleNodes.length === 1) {
      return { id: ent.id, name: ent.name, role, isUser, unowned, x: cx, y: cy, inScene, secret: ent.visibility === 'secret', catId: ent.catId };
    }
    const angle = (idx / visibleNodes.length) * Math.PI * 2 - Math.PI / 2;
    const ringScale = role === 'faction' ? 0.58 : (inScene ? 0.55 : 1.0);
    return {
      id: ent.id,
      name: ent.name,
      role,
      isUser,
      unowned,
      x: cx + Math.cos(angle) * rx * ringScale,
      y: cy + Math.sin(angle) * ry * ringScale,
      inScene,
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

  const unownedItems = mode === 'item'
    ? entities.filter((e) => roleMap.get(e.id) === 'item' && !ownedItemIds.has(e.id))
    : [];

  return { mode, width, height, nodes, edges, unownedItems };
}

export function renderGraphSvg(state, layout, selectedNodeId = '', zoom = 1, pan = { x: 0, y: 0 }) {
  const { width, height, nodes, edges, mode } = layout;
  if (!nodes.length) {
    const emptyTip = mode === 'faction'
      ? '当前暂无势力条目，请先在「世界档案 → 势力组织」中添加。'
      : (mode === 'item' ? '当前暂无器物条目，请先在「世界档案 → 器物」中添加。' : '当前筛选下暂无角色或关系。');
    return `<div class="wb4-empty" style="padding:84px 16px;">${emptyTip}</div>`;
  }
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const z = Math.max(0.5, Math.min(3.0, Number(zoom) || 1));
  const vw = width / z;
  const vh = height / z;
  const maxPanX = width * 0.85;
  const maxPanY = height * 0.85;
  const px = Math.max(-maxPanX, Math.min(maxPanX, Number(pan && pan.x) || 0));
  const py = Math.max(-maxPanY, Math.min(maxPanY, Number(pan && pan.y) || 0));
  const vx = (width - vw) / 2 - px;
  const vy = (height - vh) / 2 - py;

  const edgeSvg = edges
    .map((r) => {
      const a = nodeMap.get(r.fromId);
      const b = nodeMap.get(r.toId);
      if (!a || !b) return '';
      const color = r.visibility === 'secret' ? '#a78bfa' : (GROUP_COLORS[r.group] || '#64748b');
      const dash = r.visibility === 'secret' ? ' stroke-dasharray="5,4"' : '';
      const mx = ((a.x + b.x) / 2).toFixed(1);
      const my = ((a.y + b.y) / 2 - 4).toFixed(1);
      const label = r.labelAB && r.labelBA && r.labelAB !== r.labelBA
        ? `${r.labelAB}/${r.labelBA}`
        : (r.labelAB || r.labelBA || '');
      return `<g data-wb4-action="graph:edge" data-id="${escapeHtml(r.id)}" style="cursor:pointer;">
        <line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}" stroke="${color}" stroke-width="2" stroke-opacity="0.72"${dash} />
        ${label ? `<text x="${mx}" y="${my}" text-anchor="middle" font-size="10" fill="${color}">${escapeHtml(truncate(label, 12))}</text>` : ''}
      </g>`;
    })
    .join('');

  const nodeSvg = nodes
    .map((n) => {
      const isSel = n.id === selectedNodeId;
      let shapeSvg = '';
      if (n.isUser) {
        const stroke = isSel ? '#fde047' : '#7dd3fc';
        shapeSvg = `<circle r="19" fill="#0ea5e9" stroke="${stroke}" stroke-width="${isSel ? 3 : 2}" />`;
      } else if (n.role === 'faction') {
        const fill = n.secret ? '#6d28d9' : '#2563eb';
        const stroke = isSel ? '#f59e0b' : '#93c5fd';
        shapeSvg = `<rect x="-24" y="-14" width="48" height="28" rx="8" fill="${fill}" stroke="${stroke}" stroke-width="${isSel ? 3 : 1.5}" />`;
      } else if (n.role === 'item') {
        const fill = n.unowned ? '#475569' : '#d97706';
        const stroke = isSel ? '#facc15' : (n.unowned ? '#94a3b8' : '#fde68a');
        const dash = n.unowned ? ' stroke-dasharray="4,3"' : '';
        shapeSvg = `<polygon points="0,-18 18,0 0,18 -18,0" fill="${fill}" stroke="${stroke}" stroke-width="${isSel ? 3 : 1.5}"${dash} />`;
      } else {
        const fill = n.inScene ? '#10b981' : (n.secret ? '#a78bfa' : '#334155');
        const stroke = isSel ? '#f59e0b' : (n.inScene ? '#6ee7b7' : 'rgba(255,255,255,0.28)');
        shapeSvg = `<circle r="${n.inScene ? 20 : 16}" fill="${fill}" stroke="${stroke}" stroke-width="${isSel ? 3 : 1.5}" />`;
      }
      const displayName = n.unowned ? `${truncate(n.name, 8)}(无主)` : truncate(n.name, 10);
      return `<g class="wb4-graph-node" data-wb4-action="graph:node" data-id="${escapeHtml(n.id)}" transform="translate(${n.x.toFixed(1)},${n.y.toFixed(1)})">
        ${shapeSvg}
        <text y="${n.inScene ? 34 : 30}" text-anchor="middle">${escapeHtml(displayName)}</text>
      </g>`;
    })
    .join('');

  return `<svg class="wb4-graph-svg" data-wb4-graph-svg="1" data-base-w="${width}" data-base-h="${height}" viewBox="${vx.toFixed(1)} ${vy.toFixed(1)} ${vw.toFixed(1)} ${vh.toFixed(1)}" xmlns="http://www.w3.org/2000/svg">${edgeSvg}${nodeSvg}</svg>`;
}

export function render(viewCtx) {
  const { state, uiState } = viewCtx;
  const mode = MODE_META[uiState.graphMode] ? uiState.graphMode : 'character';
  const filter = uiState.graphFilter || 'all';
  const zoom = Number(uiState.graphZoom) || 1;
  const pan = { x: Number(uiState.graphPanX) || 0, y: Number(uiState.graphPanY) || 0 };
  const selectedId = uiState.graphSelectedId || '';
  const layout = computeGraphLayout(state, { mode, filter, width: 760, height: 440 });
  const svgHtml = renderGraphSvg(state, layout, selectedId, zoom, pan);

  const allEntities = Object.values((state && state.entities) || {});
  const chars = allEntities.filter((e) => getEntityRole(state, e) === 'character');
  const factions = allEntities.filter((e) => getEntityRole(state, e) === 'faction');
  const items = allEntities.filter((e) => getEntityRole(state, e) === 'item');
  const optList = (list, selId = '') => list
    .map((e) => `<option value="${escapeHtml(e.id)}" ${e.id === selId ? 'selected' : ''}>${escapeHtml(e.name)}</option>`)
    .join('');

  const isUserSelected = selectedId === USER_TOKEN;
  const selEnt = !isUserSelected && selectedId && state.entities[selectedId];
  const selRels = (isUserSelected || selEnt)
    ? Object.values(state.relations || {}).filter((r) => r.fromId === selectedId || r.toId === selectedId)
    : [];

  let detailHtml = '<div class="wb4-card"><div class="wb4-empty">点击节点查看详情与关联；也可直接在「世界档案」编辑条目时增删关系。</div></div>';
  if (isUserSelected) {
    detailHtml = `<div class="wb4-card">
      <div class="wb4-card-head">
        <div class="wb4-card-info"><h3 class="wb4-card-title">${escapeHtml(USER_LABEL)}</h3><div class="wb4-sub">旧版记录中的玩家节点（可继续编辑或移除关联）。</div></div>
      </div>
      <div class="wb4-sub" style="margin-bottom:6px;">关联关系 (${selRels.length})</div>
      ${selRels.map((r) => {
        const { otherId, summary: lbl } = formatRelationPerspective(r, USER_TOKEN);
        const otherName = formatParticipantName(state, otherId);
        return `<div class="wb4-row" style="justify-content:space-between;padding:4px 0;border-bottom:1px solid var(--wb4-border);">
          <span class="wb4-sub">${r.visibility === 'secret' ? '🤫 ' : ''}${escapeHtml(otherName)}（${escapeHtml(lbl)}）</span>
          <span class="wb4-row" style="gap:4px;flex:0 0 auto;">
            <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="graph:edit_rel" data-id="${escapeHtml(r.id)}" data-self="${escapeHtml(selectedId)}">编辑</button>
            <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-danger" data-wb4-action="graph:del_rel" data-id="${escapeHtml(r.id)}">删</button>
          </span>
        </div>`;
      }).join('') || '<div class="wb4-empty-inline">暂无连线</div>'}
    </div>`;
  } else if (selEnt) {
    detailHtml = `<div class="wb4-card">
      <div class="wb4-card-head">
        <div class="wb4-card-info"><h3 class="wb4-card-title">${escapeHtml(selEnt.name)}</h3><div class="wb4-sub">${escapeHtml(truncate((selEnt.canon && selEnt.canon.summary) || '暂无基础设定', 90))}</div></div>
        <div class="wb4-card-acts"><button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="dash:open_entity" data-id="${escapeHtml(selEnt.id)}">编辑档案</button></div>
      </div>
      <div class="wb4-sub" style="margin-bottom:6px;">关联关系 (${selRels.length})</div>
      ${selRels.map((r) => {
        const { otherId, summary: lbl } = formatRelationPerspective(r, selEnt.id);
        const otherName = formatParticipantName(state, otherId);
        return `<div class="wb4-row" style="justify-content:space-between;padding:4px 0;border-bottom:1px solid var(--wb4-border);">
          <span class="wb4-sub">${r.visibility === 'secret' ? '🤫 ' : ''}${escapeHtml(otherName)}（${escapeHtml(lbl)}）</span>
          <span class="wb4-row" style="gap:4px;flex:0 0 auto;">
            <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="graph:edit_rel" data-id="${escapeHtml(r.id)}" data-self="${escapeHtml(selectedId)}">编辑</button>
            <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-danger" data-wb4-action="graph:del_rel" data-id="${escapeHtml(r.id)}">删</button>
          </span>
        </div>`;
      }).join('') || '<div class="wb4-empty-inline">暂无连线</div>'}
    </div>`;
  }

  const unownedCardHtml = mode === 'item'
    ? `<div class="wb4-card">
        <h3 class="wb4-card-title" style="margin-bottom:6px;">无主器物 (${layout.unownedItems.length})</h3>
        ${layout.unownedItems.length
          ? `<div class="wb4-row">${layout.unownedItems.map((it) => `<button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="graph:node" data-id="${escapeHtml(it.id)}">${escapeHtml(it.name)}</button>`).join('')}</div>`
          : '<div class="wb4-empty-inline">当前所有器物均已有归属。</div>'}
      </div>`
    : '';

  let formHtml = '';
  if (mode === 'character') {
    const charPool = [...chars];
    const defaultFrom = charPool.some((c) => c.id === selectedId) ? selectedId : (charPool[0] ? charPool[0].id : '');
    const defaultToObj = charPool.find((c) => c.id !== defaultFrom) || null;
    const defaultTo = defaultToObj ? defaultToObj.id : '';
    const chipsHtml = CHAR_REL_PRESETS
      .map((p) => `<button type="button" class="wb4-chip" data-wb4-action="graph:rel_preset" data-ab="${escapeHtml(p.ab)}" data-ba="${escapeHtml(p.ba)}" data-group="${escapeHtml(p.group)}">${escapeHtml(p.label)}</button>`)
      .join('');
    formHtml = `
      <div class="wb4-card" data-graph-rel-form>
        <h3 class="wb4-card-title" style="margin-bottom:8px;">新建角色关系</h3>
        <div class="wb4-field"><label>甲</label><select class="wb4-select" data-gr="from">${optList(charPool, defaultFrom)}</select></div>
        <div class="wb4-field"><label>乙</label><select class="wb4-select" data-gr="to">${optList(charPool, defaultTo)}</select></div>
        <div class="wb4-chip-row" style="margin-bottom:6px;">${chipsHtml}</div>
        <div class="wb4-grid-2">
          <div class="wb4-field"><label>甲是乙的</label><input class="wb4-input" data-gr="ab" placeholder="如 师兄 / 伙伴" /></div>
          <div class="wb4-field"><label>乙是甲的</label><input class="wb4-input" data-gr="ba" placeholder="如 师弟 / 主人" /></div>
        </div>
        <div class="wb4-row" style="justify-content:space-between;margin-bottom:8px;">
          <select class="wb4-select wb4-select-inline" data-gr="group"><option value="亲属">亲属</option><option value="社会" selected>社会</option><option value="组织">组织</option></select>
          <label class="wb4-row" style="gap:6px;font-size:12px;"><input type="checkbox" data-gr="secret" />🤫仅部分人知晓</label>
        </div>
        <button type="button" class="wb4-btn wb4-btn-primary" style="width:100%;" data-wb4-action="graph:add_rel">添加关系</button>
      </div>`;
  } else if (mode === 'faction') {
    const memberPool = [...chars, ...factions];
    const targetPool = factions.length ? factions : memberPool;
    const defaultFrom = memberPool.some((c) => c.id === selectedId) ? selectedId : (memberPool[0] ? memberPool[0].id : '');
    const defaultToObj = targetPool.find((c) => c.id !== defaultFrom) || targetPool[0] || null;
    const defaultTo = defaultToObj ? defaultToObj.id : '';
    const chipsHtml = FACTION_REL_PRESETS
      .map((p) => `<button type="button" class="wb4-chip" data-wb4-action="graph:rel_preset" data-ab="${escapeHtml(p.ab)}" data-ba="${escapeHtml(p.ba)}" data-group="${escapeHtml(p.group)}">${escapeHtml(p.label)}</button>`)
      .join('');
    formHtml = `
      <div class="wb4-card" data-graph-rel-form>
        <h3 class="wb4-card-title" style="margin-bottom:8px;">设置势力归属或往来</h3>
        <div class="wb4-field"><label>角色或势力</label><select class="wb4-select" data-gr="from">${optList(memberPool, defaultFrom)}</select></div>
        <div class="wb4-field"><label>目标势力</label><select class="wb4-select" data-gr="to">${optList(targetPool, defaultTo)}</select></div>
        <div class="wb4-chip-row" style="margin-bottom:6px;">${chipsHtml}</div>
        <div class="wb4-grid-2">
          <div class="wb4-field"><label>身份 / 立场</label><input class="wb4-input" data-gr="ab" placeholder="如 成员 / 盟友 / 敌对" /></div>
          <div class="wb4-field"><label>反向称谓（选填）</label><input class="wb4-input" data-gr="ba" placeholder="如 所属 / 盟友" /></div>
        </div>
        <div class="wb4-row" style="justify-content:space-between;margin-bottom:8px;">
          <select class="wb4-select wb4-select-inline" data-gr="group"><option value="归属" selected>归属</option><option value="组织">组织</option><option value="社会">社会</option></select>
          <label class="wb4-row" style="gap:6px;font-size:12px;"><input type="checkbox" data-gr="secret" />🤫秘密隶属</label>
        </div>
        <button type="button" class="wb4-btn wb4-btn-primary" style="width:100%;" data-wb4-action="graph:add_rel">保存归属</button>
      </div>`;
  } else {
    const ownerPool = [...chars, ...factions];
    const defaultFrom = items.some((i) => i.id === selectedId) ? selectedId : (items[0] ? items[0].id : '');
    formHtml = `
      <div class="wb4-card" data-graph-rel-form>
        <h3 class="wb4-card-title" style="margin-bottom:8px;">设置器物归属</h3>
        <div class="wb4-field"><label>器物</label><select class="wb4-select" data-gr="from">${optList(items, defaultFrom)}</select></div>
        <div class="wb4-field"><label>归属对象</label><select class="wb4-select" data-gr="to"><option value="__UNOWNED__">设为无主</option>${optList(ownerPool)}</select></div>
        <div class="wb4-field"><label>归属说明（选填）</label><input class="wb4-input" data-gr="ab" placeholder="如 持有 / 佩剑 / 镇派之宝" /></div>
        <div class="wb4-row" style="justify-content:space-between;margin-bottom:8px;">
          <span class="wb4-sub">选「设为无主」将清空该器物现有归属</span>
          <label class="wb4-row" style="gap:6px;font-size:12px;"><input type="checkbox" data-gr="secret" />🤫秘密持有</label>
        </div>
        <button type="button" class="wb4-btn wb4-btn-primary" style="width:100%;" data-wb4-action="graph:add_rel">更新归属</button>
      </div>`;
  }

  return `
    <div class="wb4-card" style="padding:10px 12px;">
      <div class="wb4-row" style="justify-content:space-between;margin-bottom:8px;">
        <div class="wb4-row">
          ${Object.values(MODE_META)
            .map((m) => `<button type="button" class="wb4-btn wb4-btn-sm ${mode === m.id ? 'active' : ''}" data-wb4-action="graph:mode" data-val="${m.id}">${m.label}</button>`)
            .join('')}
        </div>
        <span class="wb4-sub">节点 ${layout.nodes.length} · 连线 ${layout.edges.length}</span>
      </div>
      <div class="wb4-sub" style="margin-bottom:8px;">${MODE_META[mode].hint}</div>
      <div class="wb4-row" style="justify-content:space-between;">
        <div class="wb4-row">
          ${[['all', '全部'], ['present', '当前在场'], ['secret', '仅秘密']]
            .map(([k, lbl]) => `<button type="button" class="wb4-btn wb4-btn-sm ${filter === k ? 'active' : ''}" data-wb4-action="graph:filter" data-val="${k}">${lbl}</button>`)
            .join('')}
        </div>
        <div class="wb4-row">
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="graph:zoom" data-val="-0.25">−</button>
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="graph:zoom" data-val="reset">适配</button>
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="graph:zoom" data-val="0.25">＋</button>
        </div>
      </div>
    </div>
    <div class="wb4-split wb4-split-graph">
      <div class="wb4-graph-wrap">${svgHtml}</div>
      <div>
        ${unownedCardHtml}
        ${detailHtml}
        ${formHtml}
      </div>
    </div>`;
}

export async function handleAction(action, el, viewCtx) {
  const { state, actions, modal, uiState, panelEl } = viewCtx;
  if (action === 'graph:mode') {
    const nextMode = el.getAttribute('data-val');
    if (MODE_META[nextMode]) {
      uiState.graphMode = nextMode;
      uiState.graphSelectedId = '';
      uiState.graphZoom = 1;
      uiState.graphPanX = 0;
      uiState.graphPanY = 0;
      viewCtx.rerender();
    }
    return true;
  }
  if (action === 'graph:filter') {
    uiState.graphFilter = el.getAttribute('data-val') || 'all';
    viewCtx.rerender();
    return true;
  }
  if (action === 'graph:zoom') {
    const val = el.getAttribute('data-val');
    if (val === 'reset') {
      uiState.graphZoom = 1;
      uiState.graphPanX = 0;
      uiState.graphPanY = 0;
    } else {
      uiState.graphZoom = Math.max(0.5, Math.min(3.0, (Number(uiState.graphZoom) || 1) + Number(val)));
    }
    viewCtx.rerender();
    return true;
  }
  if (action === 'graph:node') {
    uiState.graphSelectedId = el.getAttribute('data-id') || '';
    viewCtx.rerender();
    return true;
  }
  if (action === 'graph:edge') {
    const relId = el.getAttribute('data-id');
    const rel = state && state.relations && state.relations[relId];
    if (rel) {
      uiState.graphSelectedId = uiState.graphSelectedId === rel.fromId ? rel.toId : rel.fromId;
      viewCtx.rerender();
    }
    return true;
  }
  if (action === 'graph:rel_preset') {
    const form = panelEl && typeof panelEl.querySelector === 'function' ? panelEl.querySelector('[data-graph-rel-form]') : null;
    if (!form) return true;
    const abInp = form.querySelector('[data-gr="ab"]');
    const baInp = form.querySelector('[data-gr="ba"]');
    const grpSel = form.querySelector('[data-gr="group"]');
    if (abInp) abInp.value = el.getAttribute('data-ab') || '';
    if (baInp) baInp.value = el.getAttribute('data-ba') || '';
    const grp = el.getAttribute('data-group');
    if (grpSel && grp) grpSel.value = grp;
    return true;
  }
  if (action === 'graph:add_rel') {
    const form = panelEl && panelEl.querySelector('[data-graph-rel-form]');
    if (!form) return true;
    const mode = MODE_META[uiState.graphMode] ? uiState.graphMode : 'character';
    const fromId = form.querySelector('[data-gr="from"]')?.value;
    const toId = form.querySelector('[data-gr="to"]')?.value;
    const labelAB = (form.querySelector('[data-gr="ab"]')?.value || '').trim();
    const labelBA = (form.querySelector('[data-gr="ba"]')?.value || '').trim();
    const group = form.querySelector('[data-gr="group"]')?.value || (mode === 'character' ? '社会' : '归属');
    const isSecret = !!form.querySelector('[data-gr="secret"]')?.checked;

    if (mode === 'item') {
      if (!fromId) {
        modal.toast('请先选择一件器物', 'warn');
        return true;
      }
      if (toId === '__UNOWNED__') {
        if (typeof actions.clearItemOwner === 'function') actions.clearItemOwner(fromId);
        modal.toast('已将该器物设为无主', 'info');
        return true;
      }
      if (!toId || fromId === toId) {
        modal.toast('请选择有效的归属对象', 'warn');
        return true;
      }
      const finalAB = labelAB || '归属';
      const finalBA = labelBA || '持有';
      if (typeof actions.setItemOwnerManual === 'function') {
        actions.setItemOwnerManual({
          itemId: fromId,
          ownerId: toId,
          labelAB: finalAB,
          labelBA: finalBA,
          visibility: isSecret ? 'secret' : 'public',
        });
      } else {
        actions.addRelationManual({ fromId, toId, labelAB: finalAB, labelBA: finalBA, group: '归属', visibility: isSecret ? 'secret' : 'public' });
      }
      modal.toast('归属已更新', 'info');
      return true;
    }

    const finalAB = labelAB || (mode === 'faction' ? '隶属' : '');
    const finalBA = labelBA || '';
    if (!fromId || !toId || fromId === toId || (!finalAB && !finalBA)) {
      modal.toast('请选择两个不同对象并填写关系说明', 'warn');
      return true;
    }
    actions.addRelationManual({ fromId, toId, labelAB: finalAB, labelBA: finalBA, group, visibility: isSecret ? 'secret' : 'public' });
    modal.toast(mode === 'character' ? '关系已添加' : '归属已更新', 'info');
    return true;
  }
  if (action === 'graph:edit_rel') {
    const relId = el.getAttribute('data-id');
    const selfId = el.getAttribute('data-self') || '';
    const rel = relId && state && state.relations && state.relations[relId];
    if (!rel) return true;
    if (typeof modal.promptEditRelation === 'function') {
      const res = await modal.promptEditRelation({ state, relation: rel, selfId });
      if (res && typeof actions.updateRelationManual === 'function') {
        const ok = actions.updateRelationManual(relId, res);
        if (ok !== false) modal.toast('关系已更新', 'info');
      }
    }
    return true;
  }
  if (action === 'graph:del_rel') {
    const id = el.getAttribute('data-id');
    const ok = await modal.confirm({ title: '移除关系', message: '确认移除这条连线？', danger: true });
    if (ok) actions.deleteRelationManual(id);
    return true;
  }
  return false;
}
