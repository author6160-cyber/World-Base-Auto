  /* ---------- v6.15.0 分视角关系图谱 + 编年史阅读/导出 MD + 标准 ST 世界书导出 + 前传序列化 ---------- */
  const GRAPH_VIEWS = [
    { id: 'role', label: '角色' },
    { id: 'org', label: '势力' },
    { id: 'relic', label: '器物' },
    { id: 'geo', label: '地理树' },
  ];
  const GRAPH_MAX_NODES = 48;
  const graphSheetState = { view: 'role', query: '', selId: '' };
  const chronicleSheetState = { mode: 'read', includeScene: true, expandL2: true };
  const loreExpOpts = { includeDisabled: false, includePlayer: false, includeSecrets: true, includeChronicle: false };

  function graphShortLabel(s, max) {
    const t = String(s || '').trim().replace(/\s+/g, ' ');
    const lim = max || 10;
    return t.length > lim ? (t.slice(0, lim - 1) + '…') : t;
  }
  function graphEdgeLabel(kind, ab, ba) {
    const a = String(ab || '').trim();
    const b = String(ba || '').trim();
    if (kind === 'master') return '主人';
    if (kind === 'own') return '持有';
    if (kind === 'place') return a ? graphShortLabel(a, 10) : '驻地';
    if (kind === 'affil') return a ? graphShortLabel(a, 10) : '隶属';
    if (a && b && a !== b) return graphShortLabel(a + '/' + b, 10);
    return graphShortLabel(a || b || ((REL_DEFS[kind] && REL_DEFS[kind].label) || kind), 10);
  }
  function graphItemSubtitle(cat, it) {
    if (isPlayerItem(it)) return '玩家';
    const def = catDef(cat);
    return (def && def.subs && it.sub) ? String(it.sub) : String(cat || '');
  }
  function graphItemSummary(cat, it) {
    const f = (it && it.fields) || {};
    const keys = ['介绍', '性格', '外貌', '规则内容', '内容', '历史内容', '体系内容', '技能', '补充'];
    for (const k of keys) {
      const v = String(f[k] || '').trim().replace(/\s+/g, ' ');
      if (v) return graphShortLabel(v, 72);
    }
    for (const k of Object.keys(f)) {
      const v = String(f[k] || '').trim().replace(/\s+/g, ' ');
      if (v) return graphShortLabel(k + '：' + v, 72);
    }
    return graphItemSubtitle(cat, it);
  }

  function buildGeoTreeNodes(base, query) {
    const geoCat = ((base && base.cats) || []).find((c) => c.name === '地理环境');
    const items = ((geoCat && geoCat.items) || []).filter((it) => it && !it.rel);
    const R = relIndex(base);
    const byId = {};
    const children = {};
    const roots = [];
    for (const it of items) {
      byId[it.id] = it;
      children[it.id] = [];
    }
    const addrCount = {};
    const relCat = relCatOf(base);
    for (const r of ((relCat && relCat.items) || [])) {
      if (!r || !r.rel || !isItemOn(r)) continue;
      if (r.rel.kind === 'addr' && byId[r.rel.b]) addrCount[r.rel.b] = (addrCount[r.rel.b] || 0) + 1;
    }
    for (const it of items) {
      const pid = String(it.parent || '');
      if (pid && byId[pid] && pid !== it.id) children[pid].push(it);
      else roots.push(it);
    }
    const q = String(query || '').trim().toLowerCase();
    const out = [];
    const seen = new Set();
    function walk(it, depth) {
      if (!it || seen.has(it.id)) return;
      seen.add(it.id);
      const title = String(it.title || '').trim() || '（未命名）';
      const placeList = (R.placesAt && R.placesAt[it.id]) || [];
      const sum = graphItemSummary('地理环境', it);
      const hit = !q || title.toLowerCase().indexOf(q) >= 0 || sum.toLowerCase().indexOf(q) >= 0;
      out.push({
        id: it.id,
        title,
        cat: '地理环境',
        sub: String(it.sub || ''),
        depth,
        parent: String(it.parent || ''),
        addrCount: addrCount[it.id] || 0,
        placeCount: placeList.length,
        disabled: !isItemOn(it),
        isPlayer: false,
        hit,
        degree: (addrCount[it.id] || 0) + placeList.length + children[it.id].length,
        summary: sum,
      });
      for (const ch of children[it.id]) walk(ch, depth + 1);
    }
    for (const r of roots) walk(r, 0);
    for (const it of items) if (!seen.has(it.id)) walk(it, 0);
    return out;
  }

  /* 分视角图谱数据构建：严格按 role / org / relic / geo 隔离，严禁 8 类全混画 */
  function buildGraphData(base, view, query) {
    const b = base || { cats: [] };
    const v = (GRAPH_VIEWS.some((x) => x.id === view)) ? view : 'role';
    const q = String(query || '').trim().toLowerCase();
    if (v === 'geo') {
      const nodes = buildGeoTreeNodes(b, q);
      const hitCount = nodes.filter((n) => n.hit).length;
      return { view: 'geo', query: q, nodes, edges: [], totalNodes: nodes.length, truncated: false, hitCount };
    }
    const loc = {};
    for (const c of (b.cats || [])) {
      if (c.name === REL_CAT_NAME) continue;
      for (const it of (c.items || [])) if (it && it.id && !it.rel) loc[it.id] = { cat: c.name, item: it };
    }
    const nodeMap = {};
    const rawEdges = [];
    const addNode = (id) => {
      const l = loc[id];
      if (!l || !isItemOn(l.item)) return false;
      if (!nodeMap[id]) {
        const title = String(l.item.title || '').trim() || '（未命名）';
        const sub = graphItemSubtitle(l.cat, l.item);
        const sum = graphItemSummary(l.cat, l.item);
        const hit = !q || title.toLowerCase().indexOf(q) >= 0 || sub.toLowerCase().indexOf(q) >= 0 || sum.toLowerCase().indexOf(q) >= 0;
        nodeMap[id] = {
          id,
          title,
          cat: l.cat,
          sub,
          isPlayer: isPlayerItem(l.item),
          disabled: false,
          degree: 0,
          hit,
          ring: 1,
          x: 320,
          y: 240,
          summary: sum,
        };
      }
      return true;
    };
    const relCat = relCatOf(b);
    const allRels = ((relCat && relCat.items) || []).filter((r) => r && r.rel && isItemOn(r));

    if (v === 'role') {
      for (const id of Object.keys(loc)) {
        const l = loc[id];
        if (!isItemOn(l.item)) continue;
        if (l.cat === '角色' && (isPlayerItem(l.item) || String(l.item.sub || defaultSub('角色')) === '人物')) addNode(id);
      }
      for (const r of allRels) {
        const k = String(r.rel.kind || '');
        if (k !== 'role' && k !== 'master') continue;
        const la = loc[r.rel.a], lb = loc[r.rel.b];
        if (!la || !lb || !isItemOn(la.item) || !isItemOn(lb.item)) continue;
        if (!relEndsOk(k, la, lb)) continue;
        if (addNode(r.rel.a) && addNode(r.rel.b)) {
          rawEdges.push({ id: r.id, kind: k, a: r.rel.a, b: r.rel.b, ab: String(r.rel.ab || ''), ba: String(r.rel.ba || ''), label: graphEdgeLabel(k, r.rel.ab, r.rel.ba) });
        }
      }
    } else if (v === 'org') {
      for (const id of Object.keys(loc)) {
        const l = loc[id];
        if (isItemOn(l.item) && l.cat === '势力组织') addNode(id);
      }
      for (const r of allRels) {
        const k = String(r.rel.kind || '');
        if (k !== 'orgrel' && k !== 'affil' && k !== 'place') continue;
        const la = loc[r.rel.a], lb = loc[r.rel.b];
        if (!la || !lb || !isItemOn(la.item) || !isItemOn(lb.item)) continue;
        if (!relEndsOk(k, la, lb)) continue;
        if (addNode(r.rel.a) && addNode(r.rel.b)) {
          rawEdges.push({ id: r.id, kind: k, a: r.rel.a, b: r.rel.b, ab: String(r.rel.ab || ''), ba: String(r.rel.ba || ''), label: graphEdgeLabel(k, r.rel.ab, r.rel.ba) });
        }
      }
    } else if (v === 'relic') {
      for (const id of Object.keys(loc)) {
        const l = loc[id];
        if (isItemOn(l.item) && l.cat === '器物') addNode(id);
      }
      for (const r of allRels) {
        const k = String(r.rel.kind || '');
        if (k !== 'own') continue;
        const la = loc[r.rel.a], lb = loc[r.rel.b];
        if (!la || !lb || !isItemOn(la.item) || !isItemOn(lb.item)) continue;
        if (!relEndsOk(k, la, lb)) continue;
        if (addNode(r.rel.a) && addNode(r.rel.b)) {
          rawEdges.push({ id: r.id, kind: k, a: r.rel.a, b: r.rel.b, ab: String(r.rel.ab || ''), ba: String(r.rel.ba || ''), label: graphEdgeLabel(k, r.rel.ab, r.rel.ba) });
        }
      }
    }

    for (const e of rawEdges) {
      if (nodeMap[e.a]) nodeMap[e.a].degree++;
      if (nodeMap[e.b]) nodeMap[e.b].degree++;
    }
    const allNodes = Object.keys(nodeMap).map((id) => nodeMap[id]);
    allNodes.sort((a, b) => {
      if (q && a.hit !== b.hit) return a.hit ? -1 : 1;
      if (b.degree !== a.degree) return b.degree - a.degree;
      return a.title.localeCompare(b.title, 'zh-CN');
    });
    const totalNodes = allNodes.length;
    const truncated = totalNodes > GRAPH_MAX_NODES;
    const nodes = truncated ? allNodes.slice(0, GRAPH_MAX_NODES) : allNodes;
    const keepIds = new Set(nodes.map((n) => n.id));
    const edges = rawEdges
      .filter((e) => keepIds.has(e.a) && keepIds.has(e.b))
      .map((e) => Object.assign({}, e, { hit: !q || (nodeMap[e.a].hit || nodeMap[e.b].hit) }));

    /* 确定性布局：单圈（≤12 节点）或双同心圆（高连接度主节点内环 r=112，其余外环 r=210） */
    const cx = 320, cy = 240;
    if (nodes.length === 1) {
      nodes[0].x = cx;
      nodes[0].y = cy;
      nodes[0].ring = 0;
    } else if (nodes.length <= 12) {
      const r = 165;
      for (let i = 0; i < nodes.length; i++) {
        const ang = (Math.PI * 2 * i) / nodes.length - Math.PI / 2;
        nodes[i].x = Math.round((cx + r * Math.cos(ang)) * 10) / 10;
        nodes[i].y = Math.round((cy + r * Math.sin(ang)) * 10) / 10;
        nodes[i].ring = 0;
      }
    } else {
      const innerN = Math.min(12, Math.max(4, Math.floor(nodes.length / 3)));
      const outerN = nodes.length - innerN;
      for (let i = 0; i < innerN; i++) {
        const ang = (Math.PI * 2 * i) / innerN - Math.PI / 2;
        nodes[i].x = Math.round((cx + 112 * Math.cos(ang)) * 10) / 10;
        nodes[i].y = Math.round((cy + 112 * Math.sin(ang)) * 10) / 10;
        nodes[i].ring = 0;
      }
      for (let i = 0; i < outerN; i++) {
        const ang = (Math.PI * 2 * i) / outerN - Math.PI / 2 + Math.PI / Math.max(outerN, 6);
        nodes[innerN + i].x = Math.round((cx + 206 * Math.cos(ang)) * 10) / 10;
        nodes[innerN + i].y = Math.round((cy + 206 * Math.sin(ang)) * 10) / 10;
        nodes[innerN + i].ring = 1;
      }
    }
    const hitCount = nodes.filter((n) => n.hit).length;
    return { view: v, query: q, nodes, edges, totalNodes, truncated, hitCount };
  }

  function graphNodeColor(n) {
    if (n.isPlayer) return '#b45309';
    if (n.cat === '角色') return '#2563eb';
    if (n.cat === '势力组织') return '#7c3aed';
    if (n.cat === '器物') return '#0d9488';
    if (n.cat === '地理环境') return '#15803d';
    return '#64748b';
  }

  function renderGraphSvg(data, selId) {
    if (!data || !Array.isArray(data.nodes) || !data.nodes.length) {
      return '<div class="sjda-relempty">当前视角还没有可展示的启用条目。</div>';
    }
    if (data.query && !data.hitCount) {
      return '<div class="sjda-relempty">没有匹配「' + esc(data.query) + '」的节点。</div>';
    }
    const byId = {};
    for (const n of data.nodes) byId[n.id] = n;
    const edgeParts = [];
    for (const e of (data.edges || [])) {
      const a = byId[e.a], b = byId[e.b];
      if (!a || !b) continue;
      const mx = Math.round(((a.x + b.x) / 2) * 10) / 10;
      const my = Math.round(((a.y + b.y) / 2) * 10) / 10;
      const active = selId && (e.a === selId || e.b === selId);
      const dim = (data.query && !e.hit) || (selId && !active);
      const cls = 'sjda-gedge' + (active ? ' sjda-gedge-on' : (dim ? ' sjda-gedge-dim' : ''));
      edgeParts.push(
        '<g class="' + cls + '">'
        + '<line x1="' + a.x + '" y1="' + a.y + '" x2="' + b.x + '" y2="' + b.y + '"></line>'
        + (e.label ? '<text x="' + mx + '" y="' + (my - 3) + '" text-anchor="middle">' + esc(e.label) + '</text>' : '')
        + '</g>'
      );
    }
    const nodeParts = [];
    for (const n of data.nodes) {
      const isSel = selId === n.id;
      const r = isSel ? 24 : (n.ring === 0 ? 20 : 16);
      const dim = data.query && !n.hit && !isSel;
      const cls = 'sjda-gnode' + (isSel ? ' sjda-gnode-sel' : '') + (dim ? ' sjda-gnode-dim' : '');
      const col = graphNodeColor(n);
      const lbl = graphShortLabel(n.title, 8);
      nodeParts.push(
        '<g class="' + cls + '" data-sjda-gnode="' + esc(n.id) + '" style="cursor:pointer">'
        + '<circle cx="' + n.x + '" cy="' + n.y + '" r="' + r + '" fill="' + col + '" fill-opacity="0.16" stroke="' + col + '" stroke-width="' + (isSel ? 3 : 2) + '"></circle>'
        + '<text x="' + n.x + '" y="' + (n.y + r + 13) + '" text-anchor="middle">' + esc(lbl) + '</text>'
        + '</g>'
      );
    }
    return '<svg class="sjda-gsvg" viewBox="0 0 640 480" role="img" aria-label="分视角关系图谱">'
      + '<g class="sjda-gedges">' + edgeParts.join('') + '</g>'
      + '<g class="sjda-gnodes">' + nodeParts.join('') + '</g>'
      + '</svg>';
  }

  function renderGeoTreeGraphHtml(base, query, selId) {
    const data = buildGraphData(base, 'geo', query);
    if (!data.nodes.length) return '<div class="sjda-relempty">还没有地理环境条目。</div>';
    if (data.query && !data.hitCount) return '<div class="sjda-relempty">没有匹配「' + esc(data.query) + '」的地理节点。</div>';
    return '<div class="sjda-geotree">' + data.nodes.map((n) => {
      const isSel = selId === n.id;
      const dim = data.query && !n.hit && !isSel;
      const pad = Math.min(n.depth, 6) * 16;
      return '<div class="sjda-geotnode' + (isSel ? ' sjda-geotnode-sel' : '') + (dim ? ' sjda-geotnode-dim' : '') + (n.disabled ? ' sjda-geotnode-off' : '') + '" '
        + 'style="margin-left:' + pad + 'px" data-sjda-gnode="' + esc(n.id) + '">'
        + '<span class="sjda-geotitle">' + (n.depth ? '└ ' : '') + esc(n.title) + '</span>'
        + (n.disabled ? '<span class="sjda-pftag">停用</span>' : '')
        + '<span class="sjda-grow"></span>'
        + (n.addrCount ? '<span class="sjda-geobadge">常住 ' + n.addrCount + '</span>' : '')
        + (n.placeCount ? '<span class="sjda-geobadge">势力 ' + n.placeCount + '</span>' : '')
        + '</div>';
    }).join('') + '</div>';
  }

  function graphDetailHtml(base, data, selId) {
    if (!selId) return '<div class="sjda-sheetnote">点击上方任意节点，查看摘要与关系，并支持一键定位编辑或切换本轮强制注入。</div>';
    const loc = findItemById(base, selId);
    if (!loc || !loc.item) return '<div class="sjda-sheetnote">所选节点已不存在。</div>';
    const it = loc.item;
    const isP = isPlayerItem(it);
    const forced = forceSetNow(base)[it.id] === 1;
    const rels = (data.edges || []).filter((e) => e.a === it.id || e.b === it.id);
    const relLines = rels.map((e) => {
      const otherId = e.a === it.id ? e.b : e.a;
      const ol = findItemById(base, otherId);
      const otherName = (ol && ol.item) ? String(ol.item.title || '（未命名）') : otherId;
      return '<span class="sjda-grelchip">' + esc(otherName) + (e.label ? '（' + esc(e.label) + '）' : '') + '</span>';
    }).join('');
    return '<div class="sjda-gdetail">'
      + '<div class="sjda-gdetail-h"><b>' + esc(String(it.title || '（未命名）')) + '</b>'
      + '<span class="sjda-pftag">' + esc(graphItemSubtitle(loc.cat, it)) + '</span>'
      + (!isItemOn(it) ? '<span class="sjda-pftag">停用</span>' : '')
      + '</div>'
      + '<div class="sjda-gdetail-sum">' + esc(graphItemSummary(loc.cat, it)) + '</div>'
      + (relLines ? '<div class="sjda-gdetail-rels">' + relLines + '</div>' : '')
      + '<div class="sjda-itemrelacts" style="margin-top:8px">'
      + '<button class="sjda-btn sjda-btn-primary" data-sjda-gotoitem="' + esc(it.id) + '">定位编辑</button>'
      + (!isP && isItemOn(it) ? '<button class="sjda-btn" data-sjda-gforce="' + esc(it.id) + '">' + (forced ? '取消强注' : '本轮强注') + '</button>' : '')
      + '</div></div>';
  }

  function graphBodyInnerHtml(base) {
    const data = buildGraphData(base, graphSheetState.view, graphSheetState.query);
    const canvas = graphSheetState.view === 'geo'
      ? renderGeoTreeGraphHtml(base, graphSheetState.query, graphSheetState.selId)
      : renderGraphSvg(data, graphSheetState.selId);
    const stat = '<div class="sjda-stat"><span>视角 <b>' + esc((GRAPH_VIEWS.find((x) => x.id === data.view) || {}).label || data.view) + '</b></span>'
      + '<span>节点 <b>' + data.nodes.length + (data.truncated ? '/' + data.totalNodes : '') + '</b></span>'
      + (data.view !== 'geo' ? '<span>关系 <b>' + data.edges.length + '</b></span>' : '')
      + '</div>';
    const truncNote = data.truncated
      ? '<div class="sjda-pfainote">当前节点超过 ' + GRAPH_MAX_NODES + ' 个，仅渲染核心节点；请输入关键词筛选定位。</div>'
      : '';
    return stat + truncNote + '<div class="sjda-gcanvas">' + canvas + '</div>' + graphDetailHtml(base, data, graphSheetState.selId);
  }

  function paintGraphSheet() {
    const sh = sheetEl();
    if (!sh) return;
    const base = readBase();
    const body = sh.querySelector('[data-sjda-graphbody]');
    if (body) body.innerHTML = graphBodyInnerHtml(base);
    Array.from(sh.querySelectorAll('[data-sjda-graphview]')).forEach((el) => {
      if (el.classList) el.classList.toggle('sjda-mindsegon', el.getAttribute('data-sjda-graphview') === graphSheetState.view);
    });
  }

  function openGraphSheet(view) {
    if (view && GRAPH_VIEWS.some((x) => x.id === view)) graphSheetState.view = view;
    const base = readBase();
    const tabs = '<div class="sjda-mindseg">' + GRAPH_VIEWS.map((x) =>
      '<button type="button" class="' + (graphSheetState.view === x.id ? 'sjda-mindsegon' : '') + '" data-sjda-graphview="' + x.id + '">' + x.label + '</button>'
    ).join('') + '</div>';
    const search = '<input class="sjda-input" data-sjda-graphq="1" placeholder="关键词筛选高亮节点…" value="' + esc(graphSheetState.query) + '">';
    openSheet({
      title: '分视角关系图谱',
      body: '<div class="sjda-sheetnote" style="margin-top:0">按 <b>角色 / 势力 / 器物 / 地理树</b> 严格分视角展示（不混画 8 类）；点击节点查看关系、定位编辑或切换本轮强注。</div>'
        + tabs
        + '<div class="sjda-field" style="margin-top:6px">' + search + '</div>'
        + '<div data-sjda-graphbody="1">' + graphBodyInnerHtml(base) + '</div>',
      foot: '<button class="sjda-btn sjda-btn-close" data-sjda-sheetclose="1">关闭</button>',
    });
  }

  /* ---------- 编年史时间轴阅读 & 导出 Markdown ---------- */
  function storyChronicleToMarkdown(story, base, opts) {
    const st = story || readStory();
    const b = base || readBase();
    const o = Object.assign({ includeScene: true, expandL2: true }, opts || {});
    const idx = storyBuildIndex(st);
    const sel = storySelectChronicle(st);
    const lines = ['# 剧情编年史', '', '> 导出时间：' + stamp(), ''];
    const sc = st && st.scene;
    if (o.includeScene && sc && (sc.time || sc.place || (sc.present && sc.present.length) || sc.note)) {
      lines.push('## 当前场景', '');
      if (sc.time) lines.push('- **时间**：' + sc.time);
      if (sc.place) lines.push('- **地点**：' + sc.place);
      if (sc.present && sc.present.length) {
        const names = storySceneNames(b, sc.present);
        if (names.length) lines.push('- **在场人物**：' + names.join('、'));
      }
      if (sc.note) lines.push('- **备注**：' + sc.note);
      lines.push('');
    }
    lines.push('## 剧情卷宗', '');
    const roots = sel.sums || [];
    if (!roots.length) {
      lines.push('_（暂无已封存的剧情卷宗）_', '');
    } else {
      for (const s of roots) {
        const span = [
          s.legacy ? '前传' : (s.fromFloor || s.toFloor ? ('楼层 ' + (s.fromFloor || '?') + '–' + (s.toFloor || '?')) : ''),
          (s.timeStart || s.timeEnd) ? ((s.timeStart || '?') + (s.timeEnd && s.timeEnd !== s.timeStart ? (' → ' + s.timeEnd) : '')) : '',
        ].filter(Boolean).join(' · ');
        const head = s.level === 2
          ? ('### 总览 ' + (s.seq || 1) + (span ? '（' + span + '）' : ''))
          : ('### 第 ' + (s.seq || 1) + ' 卷' + (span ? '（' + span + '）' : ''));
        lines.push(head, '', String(s.text || '').trim(), '');
        if (s.level === 2 && o.expandL2 && Array.isArray(s.childIds) && s.childIds.length) {
          const children = s.childIds.map((cid) => idx.sumById.get(cid)).filter(Boolean);
          if (children.length) {
            for (const ch of children) {
              const cspan = (ch.timeStart || ch.timeEnd) ? (' · ' + (ch.timeStart || '?') + (ch.timeEnd && ch.timeEnd !== ch.timeStart ? ('→' + ch.timeEnd) : '')) : '';
              lines.push('  - **第 ' + (ch.seq || 1) + ' 卷' + cspan + '**：' + String(ch.text || '').replace(/\r?\n/g, ' ').trim());
            }
            lines.push('');
          }
        }
      }
    }
    const unsum = storyUnsummarizedEvents(st);
    lines.push('## 最新未归卷事件', '');
    if (!unsum.length) {
      lines.push('_（无未归卷事件）_', '');
    } else {
      for (const ev of unsum) {
        const meta = [
          ev.floor != null ? ('第' + ev.floor + '楼') : '',
          ev.time || '',
          ev.place || '',
        ].filter(Boolean).join(' · ');
        lines.push('- ' + (meta ? '[' + meta + '] ' : '') + String(ev.text || '').replace(/\r?\n/g, ' ').trim());
      }
      lines.push('');
    }
    return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
  }

  function chronicleReadHtml(story, base) {
    const st = story || readStory();
    const sel = storySelectChronicle(st);
    const roots = sel.sums || [];
    const unsum = storyUnsummarizedEvents(st);
    const parts = [];
    const sc = st && st.scene;
    if (chronicleSheetState.includeScene && sc && (sc.time || sc.place || (sc.present && sc.present.length) || sc.note)) {
      const names = storySceneNames(base, sc.present || []);
      parts.push(
        '<div class="sjda-chrncard">'
        + '<div class="sjda-chrnh">当前场景</div>'
        + '<div class="sjda-chrnmeta">'
        + [sc.time && ('时间：' + sc.time), sc.place && ('地点：' + sc.place), names.length && ('在场：' + names.join('、'))].filter(Boolean).map(esc).join(' · ')
        + '</div>'
        + (sc.note ? '<div class="sjda-chrnbody">' + esc(sc.note) + '</div>' : '')
        + '</div>'
      );
    }
    for (const s of roots) {
      const lbl = s.level === 2 ? ('总览 ' + (s.seq || 1)) : ('第 ' + (s.seq || 1) + ' 卷');
      const meta = [s.legacy ? '前传' : (s.toFloor || s.fromFloor), (s.timeStart || s.timeEnd) ? ((s.timeStart || '?') + (s.timeEnd && s.timeEnd !== s.timeStart ? ' → ' + s.timeEnd : '')) : ''].filter(Boolean).join(' · ');
      parts.push(
        '<div class="sjda-chrncard">'
        + '<div class="sjda-chrnh">' + esc(lbl) + (s.legacy ? ' <span class="sjda-pftag">前传继承</span>' : '') + '</div>'
        + (meta ? '<div class="sjda-chrnmeta">' + esc(meta) + '</div>' : '')
        + '<div class="sjda-chrnbody">' + esc(String(s.text || '')).replace(/\n/g, '<br>') + '</div>'
        + '</div>'
      );
    }
    if (unsum.length) {
      parts.push(
        '<div class="sjda-chrncard">'
        + '<div class="sjda-chrnh">未归卷事件（' + unsum.length + ' 条）</div>'
        + '<ul class="sjda-chrnlist">' + unsum.map((ev) => {
          const m = [ev.floor != null ? ('第' + ev.floor + '楼') : '', ev.time, ev.place].filter(Boolean).join(' · ');
          return '<li>' + (m ? '<span class="sjda-chrnmeta">[' + esc(m) + ']</span> ' : '') + esc(String(ev.text || '')) + '</li>';
        }).join('') + '</ul></div>'
      );
    }
    if (!parts.length) return '<div class="sjda-relempty">还没有可阅读的剧情卷宗或事件。</div>';
    return '<div class="sjda-chrnwrap">' + parts.join('') + '</div>';
  }

  function paintChronicleSheet() {
    const sh = sheetEl();
    if (!sh) return;
    const st = readStory();
    const base = readBase();
    const md = storyChronicleToMarkdown(st, base, chronicleSheetState);
    const body = sh.querySelector('[data-sjda-chrnbody]');
    if (body) {
      body.innerHTML = chronicleSheetState.mode === 'md'
        ? '<textarea class="sjda-sheetarea" data-sjda-chrntext="1" readonly>' + esc(md) + '</textarea>'
        : chronicleReadHtml(st, base);
    }
    Array.from(sh.querySelectorAll('[data-sjda-chrnmode]')).forEach((el) => {
      if (el.classList) el.classList.toggle('sjda-mindsegon', el.getAttribute('data-sjda-chrnmode') === chronicleSheetState.mode);
    });
  }

  function openChronicleSheet() {
    const st = readStory();
    const base = readBase();
    const md = storyChronicleToMarkdown(st, base, chronicleSheetState);
    sheetSaveName = '世界基底-编年史-' + stamp() + '.md';
    openSheet({
      title: '编年史阅读 & 导出 Markdown',
      body: '<div class="sjda-mindseg">'
        + '<button type="button" class="' + (chronicleSheetState.mode === 'read' ? 'sjda-mindsegon' : '') + '" data-sjda-chrnmode="read">阅读视图</button>'
        + '<button type="button" class="' + (chronicleSheetState.mode === 'md' ? 'sjda-mindsegon' : '') + '" data-sjda-chrnmode="md">Markdown 原文</button>'
        + '</div>'
        + '<div class="sjda-itemrelacts" style="margin-top:6px;flex-wrap:wrap">'
        + '<label class="sjda-secrow" style="margin:0"><input type="checkbox" data-sjda-chrnopt="includeScene"' + (chronicleSheetState.includeScene ? ' checked' : '') + '> 附带当前场景</label>'
        + '<label class="sjda-secrow" style="margin:0"><input type="checkbox" data-sjda-chrnopt="expandL2"' + (chronicleSheetState.expandL2 ? ' checked' : '') + '> 展开总览子卷</label>'
        + '</div>'
        + '<div data-sjda-chrnbody="1">'
        + (chronicleSheetState.mode === 'md'
          ? '<textarea class="sjda-sheetarea" data-sjda-chrntext="1" readonly>' + esc(md) + '</textarea>'
          : chronicleReadHtml(st, base))
        + '</div>',
      foot: '<button class="sjda-btn" data-sjda-chrncopy="1">复制 Markdown</button>'
        + '<button class="sjda-btn sjda-btn-primary" data-sjda-chrnsave="1">保存为 .md</button>'
        + '<button class="sjda-btn sjda-btn-close" data-sjda-sheetclose="1">关闭</button>',
    });
  }

  /* ---------- 导出标准 SillyTavern 世界书（Lorebook JSON） ---------- */
  function makeStLoreEntry(uid, opt) {
    const trigger = Array.isArray(opt.key) ? opt.key.map((x) => String(x || '').trim()).filter(Boolean) : [];
    const isConst = opt.constant === true || !trigger.length;
    return {
      uid,
      key: isConst ? [] : trigger,
      keysecondary: [],
      comment: String(opt.comment || ''),
      content: String(opt.content || ''),
      constant: isConst,
      selective: false,
      selectiveLogic: 0,
      addMemo: true,
      order: Number(opt.order) || 100,
      position: 0,
      disable: !!opt.disable,
      excludeRecursion: false,
      preventRecursion: false,
      delayUntilRecursion: false,
      probability: 100,
      useProbability: true,
      depth: 4,
      group: '',
      groupOverride: false,
      groupWeight: 100,
      scanDepth: null,
      caseSensitive: null,
      matchWholeWords: null,
      useGroupScoring: null,
      automationId: '',
      role: 0,
      vectorized: false,
      displayIndex: uid,
      cooldown: 0,
      delay: 0,
      ignoreBudget: false,
      sticky: Number(opt.sticky) || 0,
      triggers: [],
    };
  }

  function baseToStLorebook(base, opts) {
    const b = base || { cats: [] };
    const o = Object.assign({
      bookName: '世界基底导出-' + stamp(),
      includeDisabled: false,
      includePlayer: false,
      includeSecrets: true,
      includeChronicle: false,
    }, opts || {});
    const R = relIndex(b);
    const hang = relHangLines(b, b, R);
    const stat = { secrets: 0 };
    const entries = {};
    let uid = 0;

    for (const c of (b.cats || [])) {
      if (!c || c.name === REL_CAT_NAME) continue;
      for (const it of (c.items || [])) {
        if (!it || it.rel) continue;
        if (!o.includeDisabled && !isItemOn(it)) continue;
        if (!o.includePlayer && isPlayerItem(it)) continue;
        const itemForRender = o.includeSecrets === false
          ? Object.assign({}, it, { secrets: [] })
          : it;
        const renderItem = isItemOn(itemForRender)
          ? itemForRender
          : Object.assign({}, itemForRender, { on: true });
        const sub = String(it.sub || (catDef(c.name) && catDef(c.name).subs ? defaultSub(c.name) : ''));
        const content = itemRenderLines(renderItem, c.name, sub, b, R, hang, 0, stat).join('\n');
        const trig = Array.isArray(it.trigger) ? it.trigger.map((x) => String(x || '').trim()).filter(Boolean) : [];
        const comment = '[' + c.name + (sub ? '·' + sub : '') + '] ' + (String(it.title || '').trim() || '（未命名）');
        entries[String(uid)] = makeStLoreEntry(uid, {
          key: trig,
          comment,
          content,
          constant: !trig.length,
          order: 100 + uid,
          disable: !isItemOn(it),
          sticky: Number(it.sticky) || 0,
        });
        uid++;
      }
    }

    if (o.includeSecrets !== false && stat.secrets > 0) {
      entries[String(uid)] = makeStLoreEntry(uid, {
        key: [],
        comment: '【信息边界】',
        content: INFO_BOUNDARY_LINE,
        constant: true,
        order: 50,
        disable: false,
        sticky: 0,
      });
      uid++;
    }

    if (o.includeChronicle === true) {
      let chr = '';
      try { chr = String(storyChronicleInject(readStory()) || '').trim(); } catch (e) {}
      if (chr) {
        entries[String(uid)] = makeStLoreEntry(uid, {
          key: [],
          comment: '【前情编年史】',
          content: chr,
          constant: true,
          order: 60,
          disable: false,
          sticky: 0,
        });
        uid++;
      }
    }

    return {
      name: String(o.bookName || ('世界基底导出-' + stamp())),
      description: '由世界基底（自动）v' + VERSION + ' 导出的标准 SillyTavern 世界书，脱离本插件可直接使用。',
      scanDepth: 4,
      tokenBudget: 2048,
      recursiveScanning: true,
      extensions: { type: 'asset', depth: 4, budget: 2048, partial_match: false },
      entries,
    };
  }

  function paintLorebookExportSheet() {
    const sh = sheetEl();
    if (!sh) return;
    const book = baseToStLorebook(readBase(), loreExpOpts);
    const text = JSON.stringify(book, null, 2);
    const count = Object.keys(book.entries || {}).length;
    const bytes = byteLen(text);
    const statEl = sh.querySelector('[data-sjda-lorestat]');
    if (statEl) statEl.innerHTML = '<span>条目 <b>' + count + '</b></span><span>体积 <b>' + bytes + '</b> 字节</span>';
    const ta = sh.querySelector('[data-sjda-loretext]');
    if (ta) ta.value = text;
  }

  function openLorebookExportSheet() {
    const book = baseToStLorebook(readBase(), loreExpOpts);
    const text = JSON.stringify(book, null, 2);
    const count = Object.keys(book.entries || {}).length;
    const bytes = byteLen(text);
    sheetSaveName = '世界基底-ST世界书-' + stamp() + '.json';
    openSheet({
      title: '导出标准 SillyTavern 世界书',
      body: '<div class="sjda-sheetnote" style="margin-top:0">生成兼容原生酒馆导入的世界书 JSON（脱离本插件可用）。</div>'
        + '<div class="sjda-stat" data-sjda-lorestat="1"><span>条目 <b>' + count + '</b></span><span>体积 <b>' + bytes + '</b> 字节</span></div>'
        + '<div class="sjda-itemrelacts" style="margin-top:4px;flex-wrap:wrap">'
        + '<label class="sjda-secrow" style="margin:0"><input type="checkbox" data-sjda-loreopt="includeDisabled"' + (loreExpOpts.includeDisabled ? ' checked' : '') + '> 包含停用条目</label>'
        + '<label class="sjda-secrow" style="margin:0"><input type="checkbox" data-sjda-loreopt="includePlayer"' + (loreExpOpts.includePlayer ? ' checked' : '') + '> 包含玩家</label>'
        + '<label class="sjda-secrow" style="margin:0"><input type="checkbox" data-sjda-loreopt="includeSecrets"' + (loreExpOpts.includeSecrets ? ' checked' : '') + '> 包含秘密与信息边界</label>'
        + '<label class="sjda-secrow" style="margin:0"><input type="checkbox" data-sjda-loreopt="includeChronicle"' + (loreExpOpts.includeChronicle ? ' checked' : '') + '> 附带前情编年史</label>'
        + '</div>'
        + '<textarea class="sjda-sheetarea" data-sjda-loretext="1" readonly>' + esc(text) + '</textarea>',
      foot: '<button class="sjda-btn" data-sjda-lorecopy="1">复制 JSON</button>'
        + '<button class="sjda-btn sjda-btn-primary" data-sjda-loresave="1">保存为 .json</button>'
        + '<button class="sjda-btn sjda-btn-close" data-sjda-sheetclose="1">关闭</button>',
    });
  }

  /* ---------- 前传编年史序列化与续集无损导入 ---------- */
  function exportChroniclePortable(story) {
    const st = story || readStory();
    const sel = storySelectChronicle(st);
    const roots = sel.sums || [];
    const out = [];
    for (const s of roots) {
      const txt = String(s && s.text || '').trim();
      if (!txt) continue;
      out.push({
        级别: s.level === 2 ? 2 : 1,
        卷号: Number(s.seq) || (out.length + 1),
        范围: String(s.toFloor || s.fromFloor || '前传'),
        起始时间: String(s.timeStart || ''),
        结束时间: String(s.timeEnd || ''),
        内容: txt,
      });
    }
    return out;
  }

  function importChronicleAsPrequel(rawList, merge) {
    if (!Array.isArray(rawList) || !rawList.length) return { added: 0, skipped: 0 };
    const st = readStory();
    const existing = Array.isArray(st.summaries) ? st.summaries : [];
    const normTxt = (t) => String(t || '').replace(/\s+/g, ' ').trim();
    const seen = new Set(merge ? existing.map((s) => normTxt(s && s.text)).filter(Boolean) : []);
    const incoming = [];
    let skipped = 0;
    let seq1 = 1, seq2 = 1;
    const usedSeq1 = new Set();
    const usedSeq2 = new Set();
    if (merge) {
      for (const s of existing) {
        if (!s) continue;
        const sq = Math.round(Number(s.seq) || 0);
        if (s.level === 2) {
          if (sq > 0) usedSeq2.add(sq);
          seq2 = Math.max(seq2, sq + 1);
        } else {
          if (sq > 0) usedSeq1.add(sq);
          seq1 = Math.max(seq1, sq + 1);
        }
      }
    }
    const allocSeq = (level, rawSeq) => {
      const used = level === 2 ? usedSeq2 : usedSeq1;
      if (rawSeq > 0 && !used.has(rawSeq)) {
        used.add(rawSeq);
        if (level === 2) seq2 = Math.max(seq2, rawSeq + 1);
        else seq1 = Math.max(seq1, rawSeq + 1);
        return rawSeq;
      }
      let next = level === 2 ? seq2 : seq1;
      while (used.has(next)) next++;
      used.add(next);
      if (level === 2) seq2 = next + 1;
      else seq1 = next + 1;
      return next;
    };
    for (const r of rawList) {
      if (!r || typeof r !== 'object') { skipped++; continue; }
      const text = String(r.内容 != null ? r.内容 : (r.text != null ? r.text : '')).trim();
      if (!text) { skipped++; continue; }
      const key = normTxt(text);
      if (merge && seen.has(key)) { skipped++; continue; }
      seen.add(key);
      const level = Number(r.级别 != null ? r.级别 : r.level) === 2 ? 2 : 1;
      const rawSeq = Math.round(Number(r.卷号 != null ? r.卷号 : r.seq) || 0);
      const seq = allocSeq(level, rawSeq);
      incoming.push(storySumNorm({
        id: storyNewId('pre_'),
        level,
        seq,
        text,
        childIds: [],
        eventIds: [],
        fromFloor: '前传',
        toFloor: String(r.范围 || r.toFloor || '前传'),
        timeStart: String(r.起始时间 || r.timeStart || ''),
        timeEnd: String(r.结束时间 || r.timeEnd || ''),
        legacy: true,
        at: Date.now(),
        model: '前传继承',
      }));
    }
    if (!incoming.length) return { added: 0, skipped };
    if (merge) {
      st.summaries = existing.concat(incoming);
    } else {
      st.summaries = incoming;
    }
    writeStory(st);
    return { added: incoming.length, skipped };
  }
