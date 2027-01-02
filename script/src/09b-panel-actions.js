
  /* v2.1.0（U4）：Esc 关闭面板。**只在面板打开期间挂监听，closePanel 里摘除** —— 不留幽灵监听。
   * 焦点在输入控件里时不抢：那些元素自己的 Esc 行为（如清空输入）优先。 */
  function escCloseHandler(e) {
    const k = String(e.key || (e.keyCode === 27 ? 'Escape' : ''));
    if (k !== 'Escape') return;
    const doc = hostDoc();
    if (!doc || !doc.getElementById(PANEL_ID)) return;
    const a = doc.activeElement;
    if (a && typeof a.closest === 'function'
      && a.closest('input,textarea,select,[contenteditable="true"]')) return;
    try { e.stopPropagation(); } catch (e2) {}
    closePanel();
  }

  let panelCleanupFns = [];
  function closePanel() {
    while (panelCleanupFns.length) {
      const fn = panelCleanupFns.pop();
      try { fn(); } catch (e) {}
    }
    const win = hostWin();
    try { if (win) win.removeEventListener('keydown', escCloseHandler, true); } catch (e) {}
    const doc = hostDoc();
    const el = (doc && doc.getElementById) ? doc.getElementById(PANEL_ID) : null;
    if (el && el.remove) el.remove();
    removePickInput();  // 别把临时 file input 留在宿主页面上
    searchQuery = '';   // 搜索词同理：临时意图，关面板就丢（重开不该还停在上次的搜索结果里）
    if (typeof quickFilter !== 'undefined') quickFilter = '';
    flushPersist();   // 关面板 = 一次自然的"我改完了"节点 → 把待写的一次性结清
  }

  /* ---------- 8. 面板动作 ---------- */
  function rerender(opts) {
    const doc = hostDoc();
    const root = (doc && doc.getElementById) ? doc.getElementById(PANEL_ID) : null;
    if (!root) return;
    /* 滚动位置（v1.9.1）：holder.innerHTML = ... 会把 .sjda-body-wrap 换成**新节点**，
     * 新节点的 scrollTop 是 0 —— 真机表现就是「点条目旁的 ⋯ / 点分类展开 / 点收起，
     * 整页直接弹回顶部」。所以重建前记下、重建后写回。
     *
     * 默认**保持**：绝大多数 rerender 都是就近更新（展开、收起、开关、排序、采纳…），
     * 用户视线不该被挪走。只有"换了一屏"的动作才该回到顶部，那些显式传 { top: true }
     *（切 tab、进编辑页、返回总览、清搜索）。 */
    const toTop = !!(opts && opts.top);
    const oldWrap = root.querySelector('.sjda-body-wrap');
    const keep = (!toTop && oldWrap && typeof oldWrap.scrollTop === 'number') ? oldWrap.scrollTop : 0;
    const holder = root.querySelector('.sjda-holder');
    if (holder) holder.innerHTML = buildPanelHtml();
    // 视图可能变了（总览 ↔ 详情）→ 同步视图类（决定哪些外壳收起）
    syncViewClass();
    // 整块重建后 root 的类还在 → 必须按当前 searchQuery / quickFilter 重新同步（否则清除搜索后选择栏仍被藏，或仅点胶囊时类丢失）
    if (root.classList) root.classList.toggle('sjda-searching', !!(searchQuery || (typeof quickFilter !== 'undefined' && quickFilter)));
    if (keep > 0) {
      const newWrap = root.querySelector('.sjda-body-wrap');
      if (newWrap) {
        newWrap.scrollTop = keep;
        /* 再补一帧（加固，不是必需）：
         * 桌面 Edge 实测「换节点后同步写回」当场生效（scrollTop 写多少读多少），
         * 所以正常路径一次赋值就够。但真机 WebView 的布局时机未必一致 ——
         * 若当帧还没量到最终内容高度，赋值会被当成"超出上限"夹成 0。
         * 第二帧时布局已定，能落到正确位置；多这一行的成本几乎为零。
         * 目标位置超出新内容高度时浏览器自己 clamp（列表变短就是这样），不用管。 */
        const w = hostWin();
        if (w && typeof w.requestAnimationFrame === 'function') {
          w.requestAnimationFrame(() => {
            try { if (newWrap.isConnected !== false) newWrap.scrollTop = keep; } catch (e) {}
          });
        }
      }
    }
  }

  /* 只刷 body（搜索输入专用，v1.6.3）。
   * 搜索框、头部、选择栏的 DOM 节点**保持不动** —— 所以打字不会失焦、光标不跳、
   * 手机键盘不会被"整块重绘"顶回去。这是本项目在移动端踩过多次的同一类坑
   * （勾选时只刷 selBar、不整块 rerender，理由相同）。 */
  function rerenderBody() {
    const doc = hostDoc();
    const root = (doc && doc.getElementById) ? doc.getElementById(PANEL_ID) : null;
    if (!root) return;
    const wrap = root.querySelector('[data-sjda-body]');
    if (!wrap) { rerender(); return; }     // 结构兜底：万一没有 body 容器就整块刷
    wrap.innerHTML = bodyInnerHtml();
    syncViewClass();
  }

  // 手动补齐缺失的固定分类（与 seedIfEmpty 同一套逻辑，但给用户显式触发 + 反馈）
  function restoreCats() {
    const base = readBase();
    const missing = missingDefaultCats(base);
    if (!missing.length) { toast('info', '固定 8 类一个不缺，无需补齐。'); return; }
    for (const name of missing) base.cats.push({ id: newId('cat|' + name), name, items: [] });
    writeBase(base); inject(); rerender();
    toast('success', '已补齐 ' + missing.length + ' 个固定分类：' + missing.join('、'));
  }
  function toggleItem(id) {
    const base = readBase();
    let hit = null;
    for (const c of (base.cats || [])) {
      const it = (c.items || []).find((x) => x.id === id);
      if (it) { hit = it; break; }
    }
    if (!hit) return;
    if (isItemOn(hit)) hit.on = false; else delete hit.on;   // 启用时删掉字段（保持数据干净）
    writeBase(base); inject(); rerender();
    toast('success', isItemOn(hit) ? '已启用：这一条会注入给 AI。' : '已停用：这一条不再注入（内容还在，随时开回来）。');
  }

  /* 保存/编辑条目字段时检测 `<%`（Prompt Template 开启时可能被当模板执行）：只提示，不静默改原文。 */
  function hasEjsRisk(it) {
    if (!it) return false;
    if (String(it.title || '').includes('<%')) return true;
    const f = it.fields || {};
    for (const k of Object.keys(f)) if (String(f[k] == null ? '' : f[k]).includes('<%')) return true;
    return false;
  }

  /* 读 v2 表单：{ title, sub, fields, parent, trigger, sticky, follow, lock } */
  function readFormV2(root, c, def, editing) {
    const val = (sel) => { const el = root.querySelector(sel); return el ? String(el.value || '') : ''; };
    const title = String(val('[data-sjda-f-title]') || '').trim();
    let sub = '';
    if (def.subs) {
      const sel = root.querySelector('[data-sjda-f-sub]');
      sub = sel ? String(sel.value || '') : (editing && editing.sub ? String(editing.sub) : (def.defaultSub || def.subs[0]));
    }
    const fields = {};
    for (const f of fieldsOf(c.name, sub)) {
      if (f.t === 'rel') continue;
      const el = root.querySelector('[data-sjda-f="' + f.k + '"]');
      if (!el) continue;
      const v = String(el.value == null ? '' : el.value);
      if (v.trim() !== '') fields[f.k] = v;
    }
    let parent = '';
    if (def.tree) {
      const ps = root.querySelector('[data-sjda-f-parent]');
      parent = ps ? String(ps.value || '') : (editing ? String(editing.parent || '') : '');
    }
    return {
      title: title, sub: sub, fields: fields, parent: parent,
      trigger: val('[data-sjda-f-trigger]'), sticky: val('[data-sjda-f-sticky]'),
      follow: !!(root.querySelector('[data-sjda-f-follow]') || {}).checked,
      lock: !!(root.querySelector('[data-sjda-f-lock]') || {}).checked,
      orgLock: !!(root.querySelector('[data-sjda-f-orglock]') || {}).checked,
      secrets: (c.name === '角色' && sub === '人物' && root.querySelector('[data-sjda-secscope="item"]'))
        ? readSecretsFromDom(root, editing ? editing.id : '') : null,
    };
  }

  /* 保存条目（v2）：表单必填拦截 + 结构校验 + `<%` 提示；新建地理子条目默认触发词 = 标题。 */
  function saveItemV2(opts) {
    const root = panelRoot();
    if (!root) return false;
    const base = readBase();
    const c = findCat(base, UI.catId);
    if (!c) { toast('warning', '找不到所属分类。'); return false; }
    const def = catDef(c.name);
    if (!def) { toast('warning', '分类固定为 8 类：这个分类不认识了。'); return false; }
    const editing = UI.itemId ? (c.items || []).find((x) => x.id === UI.itemId) : null;
    const vals = readFormV2(root, c, def, editing);
    if (!vals.title) { toast('warning', '标题不能为空 —— 每个条目都要有名字（注入必带标题）。'); return false; }
    let sub = '';
    if (def.subs) {
      if (def.subs.indexOf(vals.sub) < 0) { toast('warning', '二级只能是：' + def.subs.join(' / ')); return false; }
      sub = vals.sub;
    }
    const miss = weCheckRequired(c.name, sub, vals.fields);
    if (miss.length) {
      for (const k of miss) {
        const el = root.querySelector('.sjda-field[data-sjda-field="' + k + '"]');
        if (el && el.classList) el.classList.add('sjda-field-miss');
      }
      toast('warning', '缺必填字段：' + miss.join('、') + '（拿不准写「不详」）');
      return false;
    }
    let parent = '';
    if (def.tree) {
      parent = String(vals.parent || '');
      if (parent) {
        const hit = (c.items || []).find((x) => x && !x.rel && x.id === parent);
        if (!hit) { toast('warning', '上级不存在（可能刚被删了）。'); return false; }
        if (editing && (parent === editing.id || geoDescendants(c, editing.id).some((x) => x.id === parent))) {
          toast('warning', '不能把条目挂到自己或自己的下级下面。'); return false;
        }
      }
      const dup = (c.items || []).find((x) => x && !x.rel && x.id !== (editing && editing.id)
        && String(x.title || '').trim() === vals.title && String(x.parent || '') === parent);
      if (dup) { toast('warning', '同一上级下已有同名「' + vals.title + '」（重名请改标题，或用桌面编辑器/导入维护）'); return false; }
    } else {
      const dup = (c.items || []).find((x) => x && !x.rel && x.id !== (editing && editing.id)
        && String(x.title || '').trim() === vals.title && String(x.sub || '') === sub);
      if (dup) { toast('warning', '「' + c.name + (def.subs ? '·' + sub : '') + '」里已有同名「' + vals.title + '」'); return false; }
    }
    const trig = normTriggerList(vals.trigger);
    let stickyNum = null;
    { const n = Math.floor(Number(vals.sticky)); if (vals.sticky !== '' && Number.isFinite(n) && n >= 0) stickyNum = Math.min(n, 9); }
    let target = editing;
    const oldParent = editing ? String(editing.parent || '') : '';
    const oldTitle = editing ? String(editing.title || '') : '';
    if (editing) {
      editing.title = vals.title;
      if (def.subs) editing.sub = sub;
      editing.fields = vals.fields;
      if (def.tree) { if (parent) editing.parent = parent; else delete editing.parent; }
      if (trig.length) editing.trigger = trig; else delete editing.trigger;
      if (oldTitle && oldTitle !== vals.title) followTriggerRename(editing, oldTitle, vals.title);
      if (stickyNum != null) editing.sticky = stickyNum; else delete editing.sticky;
      if (vals.follow) editing.follow = true; else delete editing.follow;
      if (vals.lock) editing.lock = true; else delete editing.lock;
      if (vals.orgLock) editing.orgLock = true; else delete editing.orgLock;
      if (c.name === '角色' && sub === '人物') {
        if (vals.secrets && vals.secrets.length) editing.secrets = normSecrets(vals.secrets, editing.id);
        else delete editing.secrets;
      } else {
        delete editing.secrets;
      }
    } else {
      if ((c.items || []).filter((x) => x && !x.rel).length >= MAX_ITEMS) { toast('warning', '该分类已达上限 ' + MAX_ITEMS + ' 条。'); return false; }
      const ni = { id: newId(), title: vals.title, fields: vals.fields };
      if (def.subs) ni.sub = sub;
      if (def.tree && parent) ni.parent = parent;
      if (trig.length) ni.trigger = trig;
      else if (def.tree && parent) ni.trigger = [vals.title];     // G2：新建地理子条目默认触发词 = 标题
      if (stickyNum != null) ni.sticky = stickyNum;
      if (vals.follow) ni.follow = true;
      if (vals.lock) ni.lock = true;
      if (vals.orgLock) ni.orgLock = true;
      if (c.name === '角色' && sub === '人物' && vals.secrets && vals.secrets.length) {
        ni.secrets = normSecrets(vals.secrets, ni.id);
      }
      c.items = c.items || [];
      c.items.push(ni);
      target = ni;
    }
    /* v4.0.14：地理条目改了上级（或新建子条目）→ 地理树变了，把同一个势力挂在「祖先 + 后代」上的
     * 位置关系合并成最具体的一处（进回收站，可恢复）。 */
    if (c.name === '地理环境' && (!editing || oldParent !== parent)) {
      try { placeNormalize(base, {}); } catch (e) {}
    }
    if (hasEjsRisk(target)) {
      toast('warning', '这一条含「<%」：装 Prompt Template 插件时可能被当成模板执行。原文没有改，请自行确认。');
    }
    const keep = !!(opts && opts.keepEdit);
    const savedId = target && target.id ? String(target.id) : '';
    UI.itemId = keep ? (savedId || null) : null;
    UI.prefill = null; UI.parentDraft = ''; UI.subDraft = ''; UI.formDraft = null;
    writeBase(base); inject(); rerender({ top: !keep });
    toast('success', editing ? '已保存修改。' : '已添加设定。');
    return savedId || true;
  }

  /* 删除条目（v2）：地理子树级联进回收站（同组可整体恢复），连带清理关系。 */
  function deleteItemCascade(base, catName, item, opts) {
    opts = opts || {};
    const c = (base.cats || []).find((x) => x.name === catName);
    if (!c) return { ok: false, removed: [], rels: 0, group: '' };
    const kill = [item];
    if (catName === '地理环境') for (const d of geoDescendants(c, item.id)) kill.push(d);
    const dry = !!opts.dry;
    const gid = 'g' + Date.now().toString(36) + '_p';
    const dead = new Set(kill.map((x) => String(x.id)));
    /* v6.5.0：单条且无连带关系的删除不加 group；级联删除（子树 / 连带关系）聚合为同组 */
    let willDropRel = 0;
    try {
      const rc = relCatOf(base);
      if (rc) for (const e of (rc.items || [])) if (e && e.rel && (dead.has(String(e.rel.a || '')) || dead.has(String(e.rel.b || '')))) willDropRel++;
    } catch (e) { willDropRel = 0; }
    const useGroup = (kill.length > 1 || willDropRel > 0);
    for (const k of kill) {
      const idx = (c.items || []).findIndex((x) => x && x.id === k.id);
      if (idx < 0) continue;
      if (!dry) {
        const rec = { at: Date.now(), kind: 'item', catId: c.id, catName: c.name, idx: idx, item: JSON.parse(JSON.stringify(k)) };
        if (useGroup) { rec.group = gid; rec.gsize = kill.length + willDropRel; }
        pushTrash(rec);
      }
      c.items.splice(idx, 1);
    }
    const nRel = dropRelsFor(base, dead, { dry: dry, group: useGroup ? gid : '' });
    return { ok: true, removed: kill.map((x) => x.id), rels: nRel, group: (dry || !useGroup) ? '' : gid };
  }

