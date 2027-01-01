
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

  /* ============================================================
   * v5.1.0 自动整理（副 API）：只动「关系边」与「触发词」，不改任何内容
   * ------------------------------------------------------------
   * 用户 2026-12-27 拍板：
   *   · 整理模型：默认跟随主 API（generateRaw，零配置）；也可在设置里指定 ST「连接配置」里的
   *     profile（ConnectionManagerRequestService.sendRequest），用便宜/快的小模型专门整理。
   *   · 范围：所有固定关系（R1–R8）可增删改；所有条目（玩家除外——玩家本身常驻、没有触发词字段）
   *     的触发词可增删改。玩家条目作为关系端点**允许**整理（用户明确「关系可以整理」）。
   *   · 每个条目一个「禁止整理」开关（orgLock，和 lock 一样是条目字段，互相独立）：勾了之后，
   *     自动整理不能改它的触发词，也不能加/改/删以它为端点的任何关系。
   *   · 自动应用 + 可撤销；每条改动都带理由（why）。
   *   · 每 N 轮（默认 10，可调 5/10/15/20）在 AI 回复落定后异步跑一次；默认开关关闭，不擅自动 API。
   *   · 不破坏删楼回退：整理批次记在 sjda_ops.org（不推进 basis、不清 patches），
   *     重放顺序 = 基线 → 楼层补丁 → 整理批次；手动改设定/导入等推进基线时批次封存进 orgLog（只读）。
   * ============================================================ */
  const ORG_CFG_KEY = 'sjda_orgcfg';
  const ORG_MAX_BATCH = 20;        // org 里最多保留多少批（可撤销；超出时最老的封存进基线）
  const ORG_MAX_LOG = 12;          // orgLog 只读记录上限
  const ORG_MAX_TRIG = 12;         // 单批触发词操作上限
  const ORG_MAX_REL = 12;          // 单批关系操作上限
  const ORG_WORD_MIN = 2;
  const ORG_WORD_MAX = 20;
  const ORG_EVERY_OPTS = [5, 10, 15, 20];
  const ORG_STOP = new Set(['的', '了', '和', '与', '及', '或', '在', '是', '有', '我', '你', '他', '她', '它', '我们', '你们', '他们', '她们', '它们', '这个', '那个', '这些', '那些', '一个', '一些', '什么', '怎么', '为什么', '没有', '不是', '可以', '已经', '但是', '因为', '所以', '然后', '如果', '就是', '还是', '只是', '自己', '这里', '那里', '现在', '可能', '时候', '东西', '事情', '地方', '起来', '出来', '一下', '一起']);
  let orgBusy = false;
  let orgSchedTimer = null;

  function orgCfg() {
    const def = { on: false, every: 10, profile: '', model: '', preset: '', picks: [], maxTokens: 8192, timeoutSec: 60 };
    try {
      const gs = globalStore();
      if (!gs) return def;
      const raw = gs.get(ORG_CFG_KEY);
      if (!raw) return def;
      const o = typeof raw === 'string' ? JSON.parse(raw) : raw;
      const every = Math.floor(Number(o && o.every));
      const mtRaw = Math.floor(Number(o && o.maxTokens));
      const toRaw = Math.floor(Number(o && o.timeoutSec));
      return {
        on: !!(o && o.on === true),
        every: ORG_EVERY_OPTS.indexOf(every) >= 0 ? every : 10,
        profile: String((o && o.profile) || ''),
        /* v5.1.0：模型名覆盖（可空）。非空时：选了连接配置 → 覆盖该 profile 的模型（同配置换模型）；
         * 未选 profile → 主 API 同配置只换 model（不换 API 源/密钥/端点）。 */
        model: String((o && o.model) || '').trim().slice(0, 120),
        /* v5.1.0 增补：破限 / 预设片段。preset = 聊天补全预设名（空 = 不带片段）；
         * picks = 手动勾选的 prompt 条目 identifier（只取非标记、有内容的条目）。 */
        preset: String((o && o.preset) || '').trim().slice(0, 120),
        picks: Array.isArray(o && o.picks) ? o.picks.map((x) => String(x == null ? '' : x).trim().slice(0, 80)).filter(Boolean).slice(0, 120) : [],
        maxTokens: (Number.isFinite(mtRaw) && mtRaw >= 512) ? Math.min(32768, mtRaw) : 8192,
        timeoutSec: (Number.isFinite(toRaw) && toRaw >= 15) ? Math.min(300, toRaw) : 60,
      };
    } catch (e) { return def; }
  }
  function orgCfgSave(patch) {
    const cur = orgCfg();
    const mtPatch = (patch && Object.prototype.hasOwnProperty.call(patch, 'maxTokens')) ? Math.floor(Number(patch.maxTokens)) : cur.maxTokens;
    const toPatch = (patch && Object.prototype.hasOwnProperty.call(patch, 'timeoutSec')) ? Math.floor(Number(patch.timeoutSec)) : cur.timeoutSec;
    const next = {
      on: (patch && Object.prototype.hasOwnProperty.call(patch, 'on')) ? !!patch.on : cur.on,
      every: (patch && Object.prototype.hasOwnProperty.call(patch, 'every')) ? (ORG_EVERY_OPTS.indexOf(Math.floor(Number(patch.every))) >= 0 ? Math.floor(Number(patch.every)) : cur.every) : cur.every,
      profile: (patch && Object.prototype.hasOwnProperty.call(patch, 'profile')) ? String(patch.profile || '') : cur.profile,
      model: (patch && Object.prototype.hasOwnProperty.call(patch, 'model')) ? String(patch.model || '').trim().slice(0, 120) : cur.model,
      preset: (patch && Object.prototype.hasOwnProperty.call(patch, 'preset')) ? String(patch.preset || '').trim().slice(0, 120) : cur.preset,
      picks: (patch && Object.prototype.hasOwnProperty.call(patch, 'picks'))
        ? (Array.isArray(patch.picks) ? patch.picks.map((x) => String(x == null ? '' : x).trim().slice(0, 80)).filter(Boolean).slice(0, 120) : [])
        : cur.picks,
      maxTokens: (Number.isFinite(mtPatch) && mtPatch >= 512) ? Math.min(32768, mtPatch) : cur.maxTokens,
      timeoutSec: (Number.isFinite(toPatch) && toPatch >= 15) ? Math.min(300, toPatch) : cur.timeoutSec,
    };
    try { const gs = globalStore(); if (gs) gs.set(ORG_CFG_KEY, JSON.stringify(next)); } catch (e) {}
    return next;
  }
  /* ST「连接配置（Connection Manager）」里已保存的 profile 列表（没有就空数组）。 */
  function orgProfiles() {
    try {
      const c = ctx();
      const es = c && c.extensionSettings;
      const cm = es && es.connectionManager;
      const arr = (cm && Array.isArray(cm.profiles)) ? cm.profiles : [];
      return arr.filter((p) => p && p.id).map((p) => ({
        id: String(p.id), name: String(p.name || p.id), model: String(p.model || ''),
      }));
    } catch (e) { return []; }
  }
  /* ---------- v5.1.0 增补：破限 / 预设片段（从 ST 聊天补全预设里手动挑要带的条目） ----------
   * 背景：整理请求默认只发【整理规则】+【条目目录】两条消息（不套主预设）。某些模型/供应方会因安全策略
   * 拒答整理任务，需要带破限；但整份主预设又会把文风、格式、角色卡式指令全带进来。
   * 做法：读 ST「聊天补全」预设（ctx().getPresetManager('openai')），把它里面**非标记、有内容**的片段
   * 逐条列出来（默认勾选预设里启用的那些），用户手动取消文风/格式，只留破限 —— 勾选结果存进 orgCfg.picks，
   * 发整理请求时把这些片段按预设顺序插在【整理规则】与【条目目录】之间（role 照条目：system/user/assistant）。
   * 不走 ST 的 presetName 机制：不触发 CHAT_COMPLETION_PROMPT_READY 等事件，也不会带聊天历史/世界书。 */
  function orgPresetManager() {
    try {
      const c = ctx();
      const pm = (typeof c.getPresetManager === 'function') ? c.getPresetManager('openai') : null;
      return pm || null;
    } catch (e) { return null; }
  }
  function orgChatPresetNames() {
    const pm = orgPresetManager();
    if (!pm) return [];
    try {
      const list = typeof pm.getPresetList === 'function' ? pm.getPresetList() : null;
      const names = list && list.preset_names;
      if (Array.isArray(names)) return names.map(String);
      if (names && typeof names === 'object') return Object.keys(names).sort((a, b) => Number(names[a]) - Number(names[b]));
    } catch (e) {}
    try { return (typeof pm.getAllPresets === 'function' ? (pm.getAllPresets() || []) : []).map(String); } catch (e) { return []; }
  }
  function orgChatPresetCurrent() {
    const pm = orgPresetManager();
    try { return pm && typeof pm.getSelectedPresetName === 'function' ? String(pm.getSelectedPresetName() || '') : ''; } catch (e) { return ''; }
  }
  function orgChatPresetGet(name) {
    const pm = orgPresetManager();
    if (!pm || !name) return null;
    try {
      if (typeof pm.getCompletionPresetByName === 'function') {
        const p = pm.getCompletionPresetByName(name);
        if (p && typeof p === 'object') return p;
      }
    } catch (e) {}
    try {
      const list = typeof pm.getPresetList === 'function' ? pm.getPresetList() : null;
      const names = list && list.preset_names;
      let idx = -1;
      if (Array.isArray(names)) idx = names.indexOf(name);
      else if (names && typeof names === 'object') idx = Number(names[name]);
      if (Number.isInteger(idx) && idx >= 0 && list.presets && list.presets[idx]) return list.presets[idx];
    } catch (e) {}
    return null;
  }
  function orgChatPresetEntries(preset) {
    const prompts = Array.isArray(preset && preset.prompts) ? preset.prompts : [];
    const lists = Array.isArray(preset && preset.prompt_order) ? preset.prompt_order : [];
    let order = null;
    for (const l of lists) if (l && String(l.character_id) === '100001' && Array.isArray(l.order)) { order = l.order; break; }
    if (!order) for (const l of lists) if (l && Array.isArray(l.order)) { order = l.order; break; }
    const enabledMap = {};
    const seq = [];
    for (const o of (order || [])) {
      if (!o || !o.identifier) continue;
      const id = String(o.identifier);
      if (!(id in enabledMap)) seq.push(id);
      enabledMap[id] = o.enabled !== false;
    }
    const byId = {};
    for (const p of prompts) if (p && p.identifier != null) byId[String(p.identifier)] = p;
    const out = [];
    const seen = {};
    const push = (id) => {
      if (seen[id]) return;
      seen[id] = 1;
      const p = byId[id];
      if (!p || p.marker === true) return;
      const content = String(p.content == null ? '' : p.content);
      if (!content.trim()) return;
      const role = (p.role === 'user' || p.role === 'assistant') ? p.role : 'system';
      out.push({ identifier: id, name: String(p.name || id), role, content, enabled: enabledMap[id] !== false });
    };
    for (const id of seq) push(id);
    for (const p of prompts) if (p && p.identifier != null) push(String(p.identifier));
    return out;
  }
  /* 所选片段的最终消息列表（按预设顺序；内容过 substituteParams 做 {{user}}/<user> 等宏替换）。
   * 未配置 preset / 没勾选 / 找不到预设 → []（整理请求退回只有 system+user 两条）。 */
  function orgPresetFragments() {
    const cfg = orgCfg();
    if (!cfg.preset || !cfg.picks.length) return [];
    const ps = orgChatPresetGet(cfg.preset);
    if (!ps) return [];
    const pickSet = {};
    for (const id of cfg.picks) pickSet[id] = 1;
    const c = ctx();
    const out = [];
    for (const e of orgChatPresetEntries(ps)) {
      if (!pickSet[e.identifier]) continue;
      let txt = e.content;
      try { if (typeof c.substituteParams === 'function') txt = String(c.substituteParams(txt)); } catch (err) {}
      if (!String(txt).trim()) continue;
      out.push({ role: e.role, content: String(txt), name: e.name });
    }
    return out;
  }
  function orgPresetLabelSuffix() {
    const cfg = orgCfg();
    if (!cfg.preset) return '';
    const ps = orgChatPresetGet(cfg.preset);
    if (!ps) return ' · 预设「' + cfg.preset + '」找不到（未带片段）';
    const n = orgPresetFragments().length;
    return n ? (' · 预设片段 ' + n + ' 段（' + cfg.preset + '）') : '';
  }
  function orgLockOf(it) { return !!(it && it.orgLock === true); }
  /* 新基线已包含整理结果时调用：把还在参与重放的批次移入 orgLog（只读记录），不再二次套用。 */
  function orgSealOps(o) {
    if (!o) return;
    const pend = Array.isArray(o.org) ? o.org.slice() : [];
    if (!pend.length) return;
    o.orgLog = (Array.isArray(o.orgLog) ? o.orgLog : []).concat(pend).slice(-ORG_MAX_LOG);
    o.org = [];
  }
  function orgClip(s, n) {
    const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    return t.length > n ? (t.slice(0, n) + '…') : t;
  }

  /* 只读目录：条目（编号 i1…）+ 现有关系边（编号 r1…）+ 编号↔真实 id 映射。
   * 编号是临时的——模型只输出编号，引擎自己映射回 id，避免抄错长 id。 */
  function orgCatalog(base) {
    const items = [];
    const itemByNo = {}, noByItem = {};
    const rels = [];
    const relByNo = {}, noByRel = {};
    const itemLines = [], relLines = [];
    for (const c of ((base && base.cats) || [])) {
      if (c.name === REL_CAT_NAME) continue;
      const def = catDef(c.name);
      for (const it of (c.items || [])) {
        if (!it || it.rel) continue;
        const no = 'i' + (items.length + 1);
        const sub = (def && def.subs) ? String(it.sub || def.defaultSub || '') : '';
        const pl = isPlayerItem(it);
        const tr = Array.isArray(it.trigger) ? it.trigger.slice() : [];
        const fl = [];
        for (const fd of fieldsOf(c.name, it.sub)) {
          if (fd.t === 'rel' || PLAN_FIELD_KEYS.indexOf(fd.k) >= 0) continue;   // v6.6.0：长期规划 / 规划进展 只在【人物长期规划】节列出，不在条目目录重复
          const v = (it.fields || {})[fd.k];
          if (v == null || String(v) === '') continue;
          fl.push(fd.k + ':' + orgClip(String(v), 48));
        }
        let path = '';
        if (def && def.tree) {
          const anc = geoAncestors(base, it).map((x) => String(x.title || '').trim()).filter(Boolean);
          if (anc.length) path = '（上级：' + anc.join('/') + '）';
        }
        const tags = [];
        if (pl) tags.push(isGodMode()
          ? '主角条目（上帝模式：用户不扮演它，按普通角色对待；可改 性别/年龄/性格/种族/外貌/衣装/爱好/习惯/性癖/补充/当前动作/内心想法；触发词不动；关系可整理；金钱/物品/负债用 $ 行）'
          : '玩家（常驻，可改 年龄/性格/种族/外貌/衣装/爱好/习惯/性癖/补充/当前动作；没有内心想法；触发词不动；关系可整理；金钱/物品/负债用 $ 行）');
        if (isCatOff(c.name)) tags.push('分类已停用（提示词关闭，AI 不要写这类）');
        if (orgLockOf(it)) tags.push('禁整（管理员不改/不删，也不动关系与触发词）');
        if (it.lock === true) tags.push('锁定');
        if (it.on === false) tags.push('停用');
        const ent = { no, id: String(it.id), cat: c.name, sub, title: String(it.title || ''), player: pl, orgLock: orgLockOf(it), on: it.on !== false, trigger: tr };
        items.push(ent);
        itemByNo[no] = ent;
        noByItem[String(it.id)] = no;
        itemLines.push('[' + no + '] ' + c.name + (sub ? '·' + sub : '') + '｜' + (ent.title || '（无标题）') + path
          + '｜触发：' + (tr.length ? tr.join('、') : '（常驻）')
          + '｜字段：' + (fl.length ? fl.join('；') : '—')
          + (tags.length ? '｜' + tags.join('｜') : ''));
      }
    }
    const rc = relCatOf(base);
    for (const e of ((rc && rc.items) || [])) {
      if (!e || !e.rel) continue;
      const k = String(e.rel.kind || '');
      const def = REL_DEFS[k];
      const aId = String(e.rel.a || ''), bId = String(e.rel.b || '');
      const la = findItemById(base, aId), lb = findItemById(base, bId);
      if (!def || !la || !lb) continue;
      const no = 'r' + (rels.length + 1);
      const ent = { no, id: String(e.id), kind: k, a: aId, b: bId, aTitle: String(la.item.title || ''), bTitle: String(lb.item.title || '') };
      rels.push(ent);
      relByNo[no] = ent;
      noByRel[String(e.id)] = no;
      let lab = '';
      if (e.rel.ab || e.rel.ba) lab = '｜' + (e.rel.ab ? ('ab(甲称)=' + e.rel.ab) : '') + (e.rel.ab && e.rel.ba ? '；' : '') + (e.rel.ba ? ('ba(乙称)=' + e.rel.ba) : '');
      relLines.push(no + '｜' + def.label + '（kind=' + k + '）｜a=' + ent.aTitle + '（' + (noByItem[aId] || '?') + '） b=' + ent.bTitle + '（' + (noByItem[bId] || '?') + '）' + lab);
    }
    return {
      items, itemByNo, noByItem, rels, relByNo, noByRel,
      text: '【条目目录】\n' + (itemLines.join('\n') || '（空）') + '\n\n【现有关系】\n' + (relLines.join('\n') || '（无）'),
    };
  }

  function orgSystemPrompt() {
    return [
      '你是「世界基底」设定库的索引整理员：只整理「关系边」与「触发词」，绝不改内容。',
      '你只会看到一份只读目录（条目编号 iN、现有关系编号 rN）。只输出一个 JSON 对象，不要输出解释或其它文字：',
      '{"triggers":[...],"relations":[...]}',
      'triggers 每条：{"item":"i2","op":"add|remove|set","words":["词"],"why":"理由"}',
      'relations 每条：{"op":"add","kind":"about","a":"i2","b":"i5","ab":"","ba":"","why":"理由"} 或 {"op":"remove","rid":"r4","why":"理由"} 或 {"op":"update","rid":"r7","ab":"新称谓","ba":"新称谓","why":"理由"}',
      '规则：',
      '1. 只做两件事：① 条目触发词（add 追加 / remove 删词 / set 整组替换）；② 关系边增删改（add 新增，remove 按 rid 删，update 按 rid 改称谓）。不能改标题/字段/分类/上级/启停/锁定——那些不输出，写了也无效。',
      '2. 用编号指代：条目 iN、关系 rN。条目标了「禁整」→ 它的触发词与以它为端点的关系都不能动；标了「玩家」→ 触发词不能动（玩家条目本身常驻），但它作为端点的关系可以整理。',
      '3. relations.kind 只能是（a=甲，b=乙，方向错了引擎会拒绝；update 只改称谓，要换端点或类型就 remove+add）：',
      '   role 角色关系（a、b 都为 角色·人物；ab=甲称、ba=乙称，都要写）',
      '   addr 常住地址（a=人物，b=地理环境；无称谓）',
      '   own 归属（a=器物，b=人物；无称谓）',
      '   affil 隶属（a=人物，b=势力组织；ab=人物在该势力的身份/职位，必填）',
      '   place 位置（a=势力组织，b=地理环境；ab=方位/称呼，可空）',
      '   orgrel 势力关系（a、b 都为 势力组织；ab、ba 都要写）',
      '   master 主人（a=角色·动物，b=人物；无称谓）',
      '   about 关联（a=历史，b=人物/势力组织/地理环境；无称谓）',
      '4. 触发词是正文里真会出现的叫法/别名：每个 2–20 字，不能是虚词/代词（的、他、这个…），不能与其他条目的标题完全相同。**只留彼此不重叠的最短叫法**：正文里出现短词就会触发，包含短词的长词永远多余——已有「麦格」就不要再加「麦格教授」（包含已有词的长词一律不加）；已有「麦格教授」而「麦格」更常用，可用 remove 删长词或 set 换成「麦格」。不同称呼（全名/姓氏/名字/昵称，如「麦格」「米勒娃」）互不包含，才各留一个。给「（常驻）」条目 add/set 非空触发词会把它变成「提到才注入」；把触发词 set 成 []（或删光）会把它变成常驻（每轮都注入）——除非确实该这样，否则别动。',
      '5. 每条操作都要有 why（≤60 字，写依据：目录里的哪些事实支撑这条改动）。',
      '6. 宁缺勿滥：单批最多 12 条触发词操作、12 条关系操作；拿不准的不要写。不存在的编号会被丢弃。',
    ].join('\n');
  }
  function orgUserPrompt(cat) {
    return cat.text + '\n\n请输出 JSON：{"triggers":[...],"relations":[...]}（只输出 JSON）。';
  }

  function orgStripThink(s) {
    let t = String(s == null ? '' : s);
    t = t.replace(/<(think(?:ing)?|thought)>[\s\S]*?<\/\1>/gi, '');
    t = t.replace(/<(think(?:ing)?|thought)>[\s\S]*$/gi, '');
    return t.trim();
  }
  function orgExtractBalancedJson(str) {
    const s = String(str || '');
    for (let start = s.indexOf('{'); start >= 0; start = s.indexOf('{', start + 1)) {
      let depth = 0, inStr = false, escNext = false;
      for (let i = start; i < s.length; i++) {
        const ch = s[i];
        if (inStr) {
          if (escNext) escNext = false;
          else if (ch === '\\') escNext = true;
          else if (ch === '"') inStr = false;
          continue;
        }
        if (ch === '"') { inStr = true; continue; }
        if (ch === '{') depth++;
        else if (ch === '}') {
          depth--;
          if (depth === 0) {
            try {
              const o = JSON.parse(s.slice(start, i + 1));
              if (o && typeof o === 'object' && !Array.isArray(o)) return o;
            } catch (e) { break; }
          }
        }
      }
    }
    return null;
  }
  /* 从模型文本里抠出第一个合法 JSON 对象（容忍 ```json 围栏 / 前后废话 / 思考块与未闭合思考块）。 */
  function orgParseJson(text) {
    let s = orgStripThink(text).trim();
    if (!s) return null;
    const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence && fence[1]) {
      const fObj = orgExtractBalancedJson(fence[1]);
      if (fObj) return fObj;
    }
    return orgExtractBalancedJson(s);
  }

  function orgCleanWord(w) {
    let t = String(w == null ? '' : w).trim();
    t = t.replace(/^["'“”‘’「」『』\s]+|["'“”‘’「」『』\s]+$/g, '');
    if (t.length < ORG_WORD_MIN || t.length > ORG_WORD_MAX) return '';
    if (ORG_STOP.has(t)) return '';
    return t;
  }
  /* v5.1.0 修：触发词包含关系判定 —— 正文里出现短词就会命中（indexOf 子串匹配），
   * 包含短词的长词永远轮不到它触发（「麦格教授」⊃「麦格」）。触发词只保留彼此不重叠的最短词。 */
  function orgWordContains(longer, shorter) {
    const a = String(longer || ''), b = String(shorter || '');
    return !!a && !!b && a.length > b.length && a.indexOf(b) >= 0;
  }
  function orgTitlesExcept(base, selfId) {
    const s = new Set();
    for (const c of ((base && base.cats) || [])) {
      for (const it of (c.items || [])) {
        if (!it || it.rel) continue;
        if (String(it.id) === String(selfId)) continue;
        const t = String(it.title || '').trim();
        if (t) s.add(t);
      }
    }
    return s;
  }
  /* 关系分类全部条目的快照（id → JSON 字符串），用于按操作前后 diff。 */
  function orgRelSnap(base) {
    const rc = relCatOf(base);
    const m = {};
    if (rc && Array.isArray(rc.items)) for (const e of rc.items) if (e && e.rel) m[String(e.id)] = JSON.stringify(e);
    return m;
  }
  function orgCollectRelDiff(beforeMap, base, why, out) {
    const rc = relCatOf(base);
    const ids = new Set(Object.keys(beforeMap));
    if (rc && Array.isArray(rc.items)) for (const e of rc.items) if (e && e.rel) ids.add(String(e.id));
    for (const id of ids) {
      const b = beforeMap[id] ? JSON.parse(beforeMap[id]) : null;
      const cur = (rc && Array.isArray(rc.items)) ? rc.items.find((x) => x && String(x.id) === id) : null;
      const a = cur ? JSON.parse(JSON.stringify(cur)) : null;
      if (weStable(b) === weStable(a)) continue;
      out.push({ id, before: b, after: a, why });
    }
  }

  /* 校验 + 在 workBase 副本上应用，产出可重放/可撤销的批次：
   *   batch = { id, at, triggers:[{itemId,title,from,to,why}], rels:[{id,before,after,why}], dropped:[…] } */
  function orgBuildBatch(base, raw, cat) {
    const batch = { id: 'og' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), at: Date.now(), triggers: [], rels: [], dropped: [], summary: '' };
    const dropped = (why) => { if (batch.dropped.length < 24) batch.dropped.push(String(why).slice(0, 120)); };
    const whyOf = (o) => String((o && o.why) || '').trim().slice(0, 80);
    const findEnt = (no) => cat.itemByNo[String(no == null ? '' : no).trim()] || null;

    /* ---- 触发词增删改 ---- */
    const rawT = Array.isArray(raw && raw.triggers) ? raw.triggers : [];
    if (rawT.length > ORG_MAX_TRIG) dropped('触发词操作 ' + rawT.length + ' 条超出上限 ' + ORG_MAX_TRIG + '，多余的已忽略');
    for (const op of rawT.slice(0, ORG_MAX_TRIG)) {
      if (!op || typeof op !== 'object') continue;
      const ent = findEnt(op.item);
      if (!ent) { dropped('触发词：找不到条目编号「' + String(op.item == null ? '' : op.item).slice(0, 12) + '」'); continue; }
      const why = whyOf(op);
      if (!why) { dropped('触发词：' + ent.title + ' 的操作没写理由，已忽略'); continue; }
      if (ent.player) { dropped('触发词：' + ent.title + ' 是玩家条目（本身常驻），不改触发词'); continue; }
      if (ent.orgLock) { dropped('触发词：' + ent.title + ' 标了「禁止整理」'); continue; }
      const loc = findItemById(base, ent.id);
      if (!loc || !loc.item || isPlayerItem(loc.item)) { dropped('触发词：条目已不存在（' + ent.title + '）'); continue; }
      if (loc.item.lock === true) { dropped('触发词：' + ent.title + ' 已锁定'); continue; }
      const it = loc.item;
      const cur = Array.isArray(it.trigger) ? it.trigger.slice() : [];
      const kind = String((op && op.op) || 'add').trim().toLowerCase();
      let next = cur.slice();
      if (kind === 'add' || kind === 'set') {
        const words = Array.isArray(op.words) ? op.words : (op.words != null ? [op.words] : []);
        const titles = orgTitlesExcept(base, ent.id);
        const clean = [];
        for (const w of words) {
          const cw = orgCleanWord(w);
          if (!cw) { dropped('触发词「' + String(w == null ? '' : w).slice(0, 16) + '」不合规（2–20 字、非虚词）'); continue; }
          if (titles.has(cw)) { dropped('触发词「' + cw + '」是别的条目标题，跳过'); continue; }
          if (clean.indexOf(cw) < 0) clean.push(cw);
        }
        if (kind === 'add' && clean.length === 0) { dropped('触发词：' + ent.title + ' 没有可加的新词'); continue; }
        if (kind === 'set') {
          /* set：整组替换前先把组内互相包含的词收敛为最短（保留原顺序） */
          const kept = [];
          for (const cw of clean) {
            let skip = false;
            for (let i = 0; i < kept.length; i++) {
              const k = kept[i];
              if (k === cw) { skip = true; break; }
              if (orgWordContains(k, cw)) {
                dropped('触发词：set 里的「' + k + '」包含更短的「' + cw + '」，只留短词');
                kept.splice(i, 1); i--; continue;
              }
              if (orgWordContains(cw, k)) {
                dropped('触发词：set 里的「' + cw + '」与「' + k + '」重复（包含关系），只留短词');
                skip = true; break;
              }
            }
            if (!skip) kept.push(cw);
          }
          next = kept;
        } else {
          /* add：逐个与现有触发词（及本次已收词）比较包含关系：
           *   · 新词更长且包含已有短词 → 冗余，丢弃（有短词就会触发）；
           *   · 新词更短（被已有长词包含）→ 用短词替换掉长词（保持最短）。 */
          const workList = cur.slice();
          for (const cw of clean) {
            if (workList.indexOf(cw) >= 0) continue;
            let skip = false;
            for (let i = 0; i < workList.length; i++) {
              const k = workList[i];
              if (orgWordContains(cw, k)) {
                dropped('触发词「' + cw + '」与已有触发词「' + k + '」重复（包含关系，有「' + k + '」就会触发），已跳过');
                skip = true; break;
              }
              if (orgWordContains(k, cw)) {
                dropped('触发词：「' + k + '」被更短的「' + cw + '」覆盖，已换成短词');
                workList.splice(i, 1); i--; continue;
              }
            }
            if (!skip) workList.push(cw);
          }
          next = normTriggerList(workList);
          if (weStable(next) === weStable(cur)) continue;
        }
      } else if (kind === 'remove') {
        const words = (Array.isArray(op.words) ? op.words : (op.words != null ? [op.words] : [])).map((x) => String(x == null ? '' : x).trim()).filter(Boolean);
        const hit = words.filter((w) => cur.indexOf(w) >= 0);
        if (!hit.length) { dropped('触发词：' + ent.title + ' 的现有触发词里没有要删的词'); continue; }
        next = cur.filter((w) => hit.indexOf(w) < 0);
      } else { dropped('触发词：不认识的 op「' + kind.slice(0, 10) + '」'); continue; }
      if (weStable(next) === weStable(cur)) continue;
      if (next.length) it.trigger = next.slice(); else delete it.trigger;
      batch.triggers.push({ itemId: ent.id, title: ent.title, from: cur, to: next.slice(), why });
    }

    /* ---- 关系增删改 ---- */
    const rawR = Array.isArray(raw && raw.relations) ? raw.relations : [];
    if (rawR.length > ORG_MAX_REL) dropped('关系操作 ' + rawR.length + ' 条超出上限 ' + ORG_MAX_REL + '，多余的已忽略');
    for (const op of rawR.slice(0, ORG_MAX_REL)) {
      if (!op || typeof op !== 'object') continue;
      const why = whyOf(op);
      if (!why) { dropped('关系：有操作没写理由，已忽略'); continue; }
      const kind = String((op && op.op) || '').trim().toLowerCase();
      const before = orgRelSnap(base);
      const n0 = batch.rels.length;
      const rc = relCatOf(base);
      if (kind === 'add') {
        const ea = findEnt(op.a), eb = findEnt(op.b);
        if (!ea || !eb) { dropped('关系：端点编号不存在（a=' + String(op.a == null ? '' : op.a).slice(0, 10) + ' b=' + String(op.b == null ? '' : op.b).slice(0, 10) + '）'); continue; }
        if (ea.orgLock || eb.orgLock) { dropped('关系：端点标了「禁止整理」（' + (ea.orgLock ? ea.title : eb.title) + '）'); continue; }
        const la0 = findItemById(base, ea.id), lb0 = findItemById(base, eb.id);
        if ((la0 && la0.item && la0.item.lock === true) || (lb0 && lb0.item && lb0.item.lock === true)) {
          dropped('关系：端点已锁定（' + ((la0 && la0.item && la0.item.lock) ? ea.title : eb.title) + '）');
          continue;
        }
        const k = String(op.kind || '').trim();
        if (!REL_DEFS[k]) { dropped('关系：未知类型「' + k.slice(0, 12) + '」'); continue; }
        const r = relUpsert(base, k, ea.id, eb.id, op.ab, op.ba, { noFx: true });
        if (!r || r.ok === false) { dropped('关系：' + String((r && r.why) || '建立失败').slice(0, 90) + '（' + ea.title + ' → ' + eb.title + '）'); continue; }
        orgCollectRelDiff(before, base, why, batch.rels);
        if (batch.rels.length === n0) dropped('关系：' + ea.title + ' 与 ' + eb.title + ' 的这条关系已存在，没变化');
      } else if (kind === 'remove') {
        const ridRaw = String(op.rid == null ? '' : op.rid).trim();
        const ent = cat.relByNo[ridRaw] || null;
        const realId = ent ? ent.id : ridRaw;
        const e = rc ? (rc.items || []).find((x) => x && x.rel && String(x.id) === realId) : null;
        if (!e) { dropped('关系：找不到关系编号「' + ridRaw.slice(0, 14) + '」'); continue; }
        const la = findItemById(base, String(e.rel.a || '')), lb = findItemById(base, String(e.rel.b || ''));
        if ((la && orgLockOf(la.item)) || (lb && orgLockOf(lb.item))) {
          dropped('关系：这条边的端点标了「禁止整理」（' + (la && orgLockOf(la.item) ? la.item.title : (lb && lb.item ? lb.item.title : '')) + '）');
          continue;
        }
        if ((la && la.item && la.item.lock === true) || (lb && lb.item && lb.item.lock === true)) {
          dropped('关系：这条边的端点已锁定（' + ((la && la.item && la.item.lock) ? la.item.title : (lb && lb.item ? lb.item.title : '')) + '）');
          continue;
        }
        rc.items = (rc.items || []).filter((x) => x !== e);
        orgCollectRelDiff(before, base, why, batch.rels);
        if (batch.rels.length === n0) dropped('关系：删除未生效');
      } else if (kind === 'update') {
        const ridRaw = String(op.rid == null ? '' : op.rid).trim();
        const ent = cat.relByNo[ridRaw] || null;
        const realId = ent ? ent.id : ridRaw;
        const e = rc ? (rc.items || []).find((x) => x && x.rel && String(x.id) === realId) : null;
        if (!e) { dropped('关系：找不到关系编号「' + ridRaw.slice(0, 14) + '」'); continue; }
        const la = findItemById(base, String(e.rel.a || '')), lb = findItemById(base, String(e.rel.b || ''));
        if ((la && orgLockOf(la.item)) || (lb && orgLockOf(lb.item))) { dropped('关系：这条边的端点标了「禁止整理」'); continue; }
        if ((la && la.item && la.item.lock === true) || (lb && lb.item && lb.item.lock === true)) { dropped('关系：这条边的端点已锁定'); continue; }
        const def = REL_DEFS[String(e.rel.kind || '')];
        if (!def) { dropped('关系：这条边的类型不认识'); continue; }
        if (def.labelMode === 'none') { dropped('关系：' + def.label + ' 没有称谓可改'); continue; }
        let x = (op.ab != null) ? String(op.ab).trim() : String(e.rel.ab || '');
        let y = (op.ba != null) ? String(op.ba).trim() : String(e.rel.ba || '');
        if (def.labelMode === 'a' || def.labelMode === 'a?') y = '';
        if (def.labelMode === 'a' && !x) { dropped('关系：' + def.label + ' 的身份/职位（ab）必填'); continue; }
        if (def.labelMode === 'ab/ba' && !x && !y) { dropped('关系：'+ def.label + ' 的称谓不能全空'); continue; }
        if (['role', 'orgrel'].indexOf(String(e.rel.kind)) >= 0 && (!x || !y)) { dropped('关系：' + def.label + ' 的 ab、ba 两个称谓都要有'); continue; }
        if (x) e.rel.ab = x; else delete e.rel.ab;
        if (y) e.rel.ba = y; else delete e.rel.ba;
        e.title = relTitle(titleOf(base, String(e.rel.a || '')), titleOf(base, String(e.rel.b || '')), e.rel.ab || '', e.rel.ba || '');
        orgCollectRelDiff(before, base, why, batch.rels);
        if (batch.rels.length === n0) dropped('关系：称谓没有变化');
      } else {
        dropped('关系：不认识的 op「' + kind.slice(0, 10) + '」');
      }
    }
    const parts = [];
    if (batch.triggers.length) parts.push('触发词 ' + batch.triggers.length + ' 处');
    if (batch.rels.length) parts.push('关系 ' + batch.rels.length + ' 处');
    batch.summary = parts.join('、') || '无改动';
    return batch;
  }

  /* 把一批整理改动应用到 base（落地 / 重放 / 撤销共用）。
   * after=null 表示删边；triggers 的 to 为空数组表示删光触发词（该条变常驻）。 */
  function orgApplyBatch(base, batch) {
    if (!base || !batch) return;
    for (const t of (Array.isArray(batch.triggers) ? batch.triggers : [])) {
      if (!t) continue;
      const loc = findItemById(base, t.itemId);
      if (!loc || !loc.item || isPlayerItem(loc.item)) continue;
      if (Array.isArray(t.to) && t.to.length) loc.item.trigger = t.to.slice();
      else delete loc.item.trigger;
    }
    for (const c of (Array.isArray(batch.rels) ? batch.rels : [])) {
      if (!c) continue;
      let rc = relCatOf(base);
      if (c.after && c.after.rel) rc = ensureRelCat(base);
      if (!rc) continue;
      rc.items = rc.items || [];
      const idx = rc.items.findIndex((x) => x && String(x.id) === String(c.id));
      if (!c.after || !c.after.rel) {
        if (idx >= 0) rc.items.splice(idx, 1);
      } else {
        const copy = JSON.parse(JSON.stringify(c.after));
        if (idx >= 0) rc.items[idx] = copy; else rc.items.push(copy);
      }
    }
  }

  function orgBatchSummary(batch) {
    if (!batch) return '无改动';
    const parts = [];
    if (batch.triggers && batch.triggers.length) parts.push('触发词 ' + batch.triggers.length + ' 处');
    if (batch.rels && batch.rels.length) parts.push('关系 ' + batch.rels.length + ' 处');
    return parts.join('、') || '无改动';
  }
  /* 最近一次整理（活跃 org 与封存 orgLog 里取较新的一批）+ 是否还能撤销。 */
  function orgLastBatchInfo(o) {
    const org = (o && Array.isArray(o.org)) ? o.org : [];
    const logArr = (o && Array.isArray(o.orgLog)) ? o.orgLog : [];
    const a = org.length ? org[org.length - 1] : null;
    const b = logArr.length ? logArr[logArr.length - 1] : null;
    if (a && b) return (Number(a.at) || 0) >= (Number(b.at) || 0) ? { b: a, undoable: true } : { b: b, undoable: false };
    if (a) return { b: a, undoable: true };
    if (b) return { b: b, undoable: false };
    return null;
  }
  /* 撤销最近一批（只对还在 org 里的批次有效；之后的改动若碰过同一字段则跳过不覆盖）。 */
  function orgUndoLast() {
    const o = readOps();
    const org = Array.isArray(o.org) ? o.org.slice() : [];
    if (!org.length) {
      const hasLog = Array.isArray(o.orgLog) && o.orgLog.length;
      toast('warning', hasLog ? '最近一次整理之后你手动改过设定（或导入/套模板），那批整理已封存，不能再撤销。' : '还没有可撤销的整理。');
      return { ok: false, why: 'none' };
    }
    const b = org[org.length - 1];
    const base = normBase(readBase());
    let undone = 0, skipped = 0;
    const skip = [];
    const trs = (Array.isArray(b.triggers) ? b.triggers : []).slice().reverse();
    for (const t of trs) {
      const loc = findItemById(base, t.itemId);
      if (!loc || !loc.item || isPlayerItem(loc.item)) { skipped++; continue; }
      const cur = Array.isArray(loc.item.trigger) ? loc.item.trigger : [];
      if (weStable(cur) !== weStable(Array.isArray(t.to) ? t.to : [])) { skipped++; skip.push('触发词：' + t.title); continue; }
      if (Array.isArray(t.from) && t.from.length) loc.item.trigger = t.from.slice(); else delete loc.item.trigger;
      undone++;
    }
    const rcs = (Array.isArray(b.rels) ? b.rels : []).slice().reverse();
    for (const c of rcs) {
      const rc = relCatOf(base);
      const cur = rc ? (rc.items || []).find((x) => x && String(x.id) === String(c.id)) : null;
      if (weStable(cur ? JSON.parse(JSON.stringify(cur)) : null) !== weStable(c.after ? c.after : null)) {
        skipped++; skip.push('关系：' + String((c.after || c.before) && (c.after || c.before).title || c.id)); continue;
      }
      if (!c.before || !c.before.rel) {
        if (rc && cur) rc.items = rc.items.filter((x) => x !== cur);
      } else {
        const copy = JSON.parse(JSON.stringify(c.before));
        const rcx = ensureRelCat(base);
        rcx.items = rcx.items || [];
        const idx = rcx.items.findIndex((x) => x && String(x.id) === String(c.id));
        if (idx >= 0) rcx.items[idx] = copy; else rcx.items.push(copy);
      }
      undone++;
    }
    o.org = org.slice(0, -1);
    o.orgState = { n: chatLen(), at: Date.now(), err: '' };
    writeOps(o);
    WE_ORG_WRITING = true;
    try { writeBase(base); } finally { WE_ORG_WRITING = false; }
    try { inject(); } catch (e) {}
    try { rerender(); } catch (e) {}
    try {
      /* 从设置抽屉点撤销 → 重开设置刷新；从「整理结果」浮层或标题栏点撤销 → 关掉浮层回到面板 */
      const sh = sheetEl();
      if (sh && sh.querySelector && sh.querySelector('[data-sjda-orgon]')) openSettingsSheet();
      else if (sh) closeSheet();
    } catch (e) {}
    const msg = '已撤销最近一次整理：恢复 ' + undone + ' 处'
      + (skipped ? ('，' + skipped + ' 处因之后被改过而跳过（' + skip.slice(0, 2).join('、') + '）') : '');
    toast(skipped ? 'warning' : 'success', msg);
    log('[自动整理] ' + msg);
    return { ok: true, undone, skipped };
  }

  function orgChatKey() {
    try {
      const c = ctx();
      return String(c.chatId || (typeof c.getCurrentChatId === 'function' ? c.getCurrentChatId() : '') || '');
    } catch (e) { return ''; }
  }
  function orgExtractText(res) {
    if (res == null) return '';
    if (typeof res === 'string') return res;
    if (Array.isArray(res)) return res.map(orgExtractText).filter(Boolean).join('\n');
    if (typeof res === 'object') {
      if (Array.isArray(res.choices) && res.choices[0]) {
        const ch0 = res.choices[0];
        if (ch0.message && typeof ch0.message.content === 'string') return ch0.message.content;
        if (typeof ch0.text === 'string') return ch0.text;
      }
      if (typeof res.content === 'string') return res.content;
      if (typeof res.text === 'string') return res.text;
      if (typeof res.message === 'string') return res.message;
      if (res.content && typeof res.content === 'object') return orgExtractText(res.content);
    }
    return '';
  }
  function orgModelLabel() {
    const cfg = orgCfg();
    const mdl = String(cfg.model || '').trim();
    const suf = orgPresetLabelSuffix();
    if (cfg.profile) {
      const p = orgProfiles().find((x) => x.id === cfg.profile);
      const base = p ? (p.name + (p.model ? '（' + p.model + '）' : '')) : ('连接配置 ' + cfg.profile);
      return base + (mdl ? (' → 模型 ' + mdl) : '') + suf;
    }
    return (mdl ? ('主 API 同配置 · ' + mdl) : '主 API（当前模型）') + suf;
  }
  function mgrSameChat(chatKey0, metaRef0) {
    if (chatKey0) return orgChatKey() === chatKey0;
    return meta() === metaRef0;
  }
  function orgIsTransientErr(e) {
    if (!e || e.name === 'AbortError') return false;
    if (e.name === 'TimeoutError') return true;
    const st = Number(e.status || e.statusCode || (e.response && e.response.status) || 0);
    if (st === 429 || (st >= 500 && st < 600)) return true;
    if (st >= 400 && st < 500) return false;
    const m = String((e && e.message) || e || '');
    if (/\b(400|401|403|404|422)\b/.test(m)) return false;
    return /\b(429|500|502|503|504)\b|timeout|timed out|超时|network|fetch failed|ECONNRESET|rate.?limit/i.test(m);
  }
  async function orgWithTimeout(fn, timeoutMs, extSignal) {
    if (extSignal && extSignal.aborted) {
      const ae = new Error('请求已取消'); ae.name = 'AbortError'; throw ae;
    }
    let timer = null;
    let onExtAbort = null;
    const ctrl = (typeof AbortController === 'function') ? new AbortController() : null;
    if (ctrl && extSignal && typeof extSignal.addEventListener === 'function') {
      onExtAbort = () => { try { ctrl.abort(); } catch (e) {} };
      extSignal.addEventListener('abort', onExtAbort, { once: true });
    }
    const ms = Math.max(1000, Number(timeoutMs) || 60000);
    try {
      const racePromise = new Promise((_, reject) => {
        timer = setTimeout(() => {
          if (ctrl) { try { ctrl.abort(); } catch (e) {} }
          const te = new Error('副 API 请求超时（' + Math.round(ms / 1000) + ' 秒）');
          te.name = 'TimeoutError';
          reject(te);
        }, ms);
        if (extSignal && typeof extSignal.addEventListener === 'function') {
          extSignal.addEventListener('abort', () => {
            const ae = new Error('请求已取消'); ae.name = 'AbortError'; reject(ae);
          }, { once: true });
        }
      });
      return await Promise.race([Promise.resolve().then(() => fn(ctrl ? ctrl.signal : undefined)), racePromise]);
    } finally {
      if (timer) clearTimeout(timer);
      if (ctrl && extSignal && onExtAbort && typeof extSignal.removeEventListener === 'function') {
        try { extSignal.removeEventListener('abort', onExtAbort); } catch (e) {}
      }
    }
  }
  /* 用当前主 API 连接配置组装请求体（只换 model / messages）：沿用 chat_completion_source、代理、
   * 自定义端点、secret_id 等；**不套整份主预设、不带角色卡/聊天历史/世界书**，也不触发
   * CHAT_COMPLETION_PROMPT_READY 等事件（Prompt Template / 记忆表格等扩展插不上手）。
   * 唯一会附带的预设内容是用户自己在「破限 / 预设片段」里手动勾选的条目（orgPresetFragments）。 */
  function orgMainPayload(messages, model, maxTok) {
    const c = ctx();
    const st = c.chatCompletionSettings || {};
    const src = String(st.chat_completion_source || '');
    const p = {
      type: 'quiet', stream: false, messages,
      model: String(model),
      chat_completion_source: src,
      max_tokens: Number(maxTok) || 8192, temperature: 0.2,
      use_sysprompt: true,
    };
    if (st.custom_prompt_post_processing) p.custom_prompt_post_processing = st.custom_prompt_post_processing;
    const keys = ['secret_id', 'reverse_proxy', 'proxy_password', 'custom_url', 'custom_api_format',
      'custom_include_body', 'custom_exclude_body', 'custom_include_headers',
      'vertexai_region', 'vertexai_auth_mode', 'vertexai_express_project_id',
      'zai_endpoint', 'siliconflow_endpoint', 'opencode_endpoint', 'opencode_api_format',
      'moonshot_endpoint', 'minimax_endpoint', 'pollinations_endpoint',
      'azure_base_url', 'azure_deployment_name', 'azure_api_version'];
    for (const k of keys) {
      if (st[k] != null && st[k] !== '') p[k] = st[k];
    }
    return p;
  }
  /* 调整理模型：
   *   ① 选了连接配置（profile）：ConnectionManagerRequestService.sendRequest（includePreset/includeInstruct=false）；
   *   ② 没选 profile：走当前主 API 同配置 —— ChatCompletionService.processRequest；
   *   ③ 兜底：ChatCompletionService 不可用/非 chat 主 API → generateRaw（指定 customModel 时直接报错，不悄悄烧主模型）。 */
  async function orgCallModel(sys, user, opts) {
    opts = opts || {};
    const c = ctx();
    const cfg = orgCfg();
    const extras = orgPresetFragments();
    const turnMsgs = (Array.isArray(opts.messages) && opts.messages.length)
      ? opts.messages.map((m) => ({
          role: (m && m.role === 'assistant') ? 'assistant' : 'user',
          content: String((m && m.content) || ''),
        })).filter((m) => m.content.trim())
      : [];
    const msgs = [{ role: 'system', content: sys }]
      .concat(extras.map((e) => ({ role: (e.role === 'user' || e.role === 'assistant') ? e.role : 'system', content: e.content })))
      .concat(turnMsgs.length ? turnMsgs : [{ role: 'user', content: user }]);
    const useProfile = (opts.profile != null && String(opts.profile).trim() !== '') ? String(opts.profile).trim() : String(cfg.profile || '').trim();
    const customModel = (opts.model != null && String(opts.model).trim() !== '') ? String(opts.model).trim() : String(cfg.model || '').trim();
    const maxTok = Number.isFinite(Number(opts.maxTokens)) ? Math.max(256, Math.floor(Number(opts.maxTokens))) : (Number(cfg.maxTokens) || 8192);
    const timeoutMs = (Number(opts.timeoutSec) || Number(cfg.timeoutSec) || 60) * 1000;
    const extSignal = opts.signal || null;

    const callOnce = async (sig) => {
      if (useProfile) {
        const svc = c.ConnectionManagerRequestService;
        if (!svc || typeof svc.sendRequest !== 'function') throw new Error('当前酒馆没有连接配置服务（Connection Manager）');
        const override = customModel ? { model: customModel } : undefined;
        let res;
        try {
          res = await svc.sendRequest(useProfile, msgs, maxTok,
            { stream: false, includePreset: false, includeInstruct: false, ...(sig ? { signal: sig } : {}) }, override);
        } catch (e) {
          if (e && e.name === 'AbortError') throw e;
          const err = new Error('连接配置「' + String(useProfile) + '」调用失败：' + String((e && e.message) || e).slice(0, 120));
          err.status = e && (e.status || e.statusCode);
          throw err;
        }
        const txt = orgExtractText(res);
        if (!txt || !txt.trim()) throw new Error('连接配置「' + String(useProfile) + '」没有返回内容');
        return txt;
      }
      const ccs = c.ChatCompletionService;
      const isChatApi = (!c.mainApi || c.mainApi === 'openai');
      if (ccs && typeof ccs.processRequest === 'function' && isChatApi) {
        let modelNow = '';
        try { modelNow = (typeof c.getChatCompletionModel === 'function') ? String(c.getChatCompletionModel(c.chatCompletionSettings || null) || '') : ''; } catch (e) { modelNow = ''; }
        const model = customModel || modelNow;
        if (model) {
          try {
            const payload = orgMainPayload(msgs, model, maxTok);
            if (sig) payload.signal = sig;
            const res = await ccs.processRequest(payload, {}, true);
            const txt = orgExtractText(res);
            if (txt && txt.trim()) return txt;
            throw new Error('没有返回内容');
          } catch (e) {
            if (e && e.name === 'AbortError') throw e;
            if (customModel) {
              const err = new Error('模型「' + model + '」调用失败：' + String((e && e.message) || e).slice(0, 140));
              err.status = e && (e.status || e.statusCode);
              throw err;
            }
            warn('整理：主 API 同配置调用失败（' + String((e && e.message) || e).slice(0, 80) + '），回退 generateRaw');
          }
        } else if (customModel) {
          throw new Error('拿不到主 API 当前模型名，无法定位要替换的模型');
        }
      }
      if (typeof c.generateRaw === 'function') {
        if (customModel) {
          throw new Error('当前通道仅支持 generateRaw，无法覆盖指定模型「' + customModel + '」（请改用聊天补全 API 或配置连接配置 profile）');
        }
        /* generateRaw 只有 systemPrompt + prompt 两个槽：勾选的预设片段按顺序并在 systemPrompt 末尾 */
        const rawSys = extras.length ? [sys].concat(extras.map((e) => e.content)).join('\n\n') : sys;
        const rawPrompt = turnMsgs.length
          ? turnMsgs.map((m) => (m.role === 'assistant' ? '【助手】\n' : '【用户】\n') + m.content).join('\n\n')
          : user;
        const r = await c.generateRaw({ systemPrompt: rawSys, prompt: rawPrompt, responseLength: maxTok });
        return String(r == null ? '' : r);
      }
      throw new Error('当前酒馆没有可用的对话接口（ChatCompletionService / generateRaw 均不可用）');
    };

    const ORG_RETRY_DELAYS = [1000, 2500];
    const delays = Array.isArray(opts.retryDelays)
      ? opts.retryDelays.map((d) => Math.max(0, Number(d) || 0))
      : ORG_RETRY_DELAYS;
    const waitAbortable = (ms) => new Promise((resolve, reject) => {
      if (extSignal && extSignal.aborted) {
        const ae = new Error('请求已取消'); ae.name = 'AbortError'; reject(ae); return;
      }
      if (!(ms > 0)) { resolve(); return; }
      let t = null;
      const onAb = () => {
        if (t != null) { clearTimeout(t); t = null; }
        const ae = new Error('请求已取消'); ae.name = 'AbortError'; reject(ae);
      };
      if (extSignal && typeof extSignal.addEventListener === 'function') {
        extSignal.addEventListener('abort', onAb, { once: true });
      }
      t = setTimeout(() => {
        t = null;
        if (extSignal && typeof extSignal.removeEventListener === 'function') {
          try { extSignal.removeEventListener('abort', onAb); } catch (e) {}
        }
        resolve();
      }, ms);
    });
    let lastErr = null;
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      try {
        return await orgWithTimeout(callOnce, timeoutMs, extSignal);
      } catch (e) {
        lastErr = e;
        if (extSignal && extSignal.aborted) throw e;
        if (!orgIsTransientErr(e)) throw e;
        if (attempt >= delays.length) throw e;
        await waitAbortable(delays[attempt]);
      }
    }
    throw lastErr;
  }

  /* 跑一次整理。mode='manual' 忽略开关/轮数；自动模式由 orgAfterMessage 调度。 */
  async function orgRun(mode) {
    const manual = (mode === 'manual');
    if (mgrIsSub()) { if (manual) toast('info', '当前是「副 API 接管」模式：请用「管理本层」或配置页里的入口。'); return { ok: false, why: 'sub_mode' }; }
    if (orgBusy || (typeof mgrBusy !== 'undefined' && mgrBusy) || (typeof maintBusy !== 'undefined' && maintBusy)) {
      if (manual) toast('info', '副 API 任务正在运行，稍等…');
      return { ok: false, why: 'busy' };
    }
    if (isLegacyChat()) { if (manual) toast('warning', '旧结构（只读）不参与自动整理。'); return { ok: false, why: 'legacy' }; }
    orgBusy = true;
    const chatKey0 = orgChatKey();
    const metaRef0 = meta();
    try {
      const curBase = normBase(readBase());
      const cat = orgCatalog(curBase);
      if (!cat.items.length) { if (manual) toast('info', '还没有任何条目，没什么可整理的。'); return { ok: false, why: 'empty' }; }
      const rawTxt = await orgCallModel(orgSystemPrompt(), orgUserPrompt(cat));
      if (!mgrSameChat(chatKey0, metaRef0)) { log('[自动整理] 聊天已切换，丢弃本次结果'); return { ok: false, why: 'chat_changed' }; }
      const latestBase = normBase(readBase());
      if (weStable(latestBase) !== weStable(curBase)) {
        const msgStale = '整理期间设定已发生变化，已放弃应用以防覆盖（可重新整理）。';
        log('[自动整理] ' + msgStale);
        if (manual) toast('warning', msgStale);
        return { ok: false, why: 'stale_base' };
      }
      const parsed = orgParseJson(rawTxt);
      if (!parsed) throw new Error('整理模型输出不是可解析的 JSON');
      const work = normBase(JSON.parse(JSON.stringify(curBase)));
      const batch = orgBuildBatch(work, parsed, cat);
      batch.at = Date.now();
      batch.mode = manual ? 'manual' : 'auto';
      batch.model = orgModelLabel();
      if (!batch.triggers.length && !batch.rels.length) {
        const o = readOps();
        o.orgState = { n: chatLen(), at: Date.now(), err: batch.dropped.length ? ('没有可用改动（跳过 ' + batch.dropped.length + ' 条）') : '' };
        writeOps(o);
        const whyTxt = batch.dropped.length ? ('（跳过 ' + batch.dropped.length + ' 条：' + batch.dropped.slice(0, 3).join('；') + '）') : '';
        log('[自动整理] 本次没有应用改动' + whyTxt);
        if (manual) {
          toast('info', '整理完成：没有需要改动的地方。' + whyTxt);
          try { openOrgResultSheet(batch); } catch (e) {}
        }
        return { ok: true, batch, applied: false };
      }
      /* 回退基线对齐：当前 base 必须 = 重放（basis + 补丁 + 旧 org）；不一致就以当前 base 为新基线 */
      const o = readOps();
      let st = null;
      try { st = weRebuild(chatLen(), o); } catch (e) { st = null; }
      if (!o.basis || !st || weStable(st.base) !== weStable(curBase)) {
        o.basis = { base: JSON.parse(JSON.stringify(curBase)), at: Date.now(), n: chatLen() };
        o.patches = {};
        o.dirPatches = {};
        log('[自动整理] 基线与当前设定不一致 → 以当前设定为新基线');
      }
      let orgNext = (Array.isArray(o.org) ? o.org : []).concat([batch]);
      if (orgNext.length > ORG_MAX_BATCH) {
        orgNext = orgNext.slice(-ORG_MAX_BATCH);
        o.basis = { base: JSON.parse(JSON.stringify(curBase)), at: Date.now(), n: chatLen() };
        o.patches = {};
        o.dirPatches = {};
      }
      o.org = orgNext;
      o.orgState = { n: chatLen(), at: Date.now(), err: '' };
      writeOps(o);
      WE_ORG_WRITING = true;
      try { writeBase(work); } finally { WE_ORG_WRITING = false; }
      try { inject(); } catch (e) {}
      try { rerender(); } catch (e) {}
      if (manual) { try { openOrgResultSheet(batch); } catch (e) {} }
      const sm = orgBatchSummary(batch);
      toast('success', (manual ? '整理完成：' : '自动整理：') + sm + (batch.dropped.length ? ('，跳过 ' + batch.dropped.length + ' 条' ) : '') + (manual ? '（结果里可立即撤销）' : '（设置里可撤销）'));
      log('[自动整理] 完成：' + sm + (batch.dropped.length ? ('；跳过：' + batch.dropped.slice(0, 4).join('；')) : ''));
      return { ok: true, batch, applied: true };
    } catch (e) {
      if (!mgrSameChat(chatKey0, metaRef0)) return { ok: false, why: 'chat_changed' };
      const m = String((e && e.message) || e).slice(0, 160);
      try {
        const o = readOps();
        const prevN = (o.orgState && Number.isFinite(Number(o.orgState.n))) ? Number(o.orgState.n) : 0;
        o.orgState = { n: prevN, at: Date.now(), err: m };
        writeOps(o);
      } catch (e2) {}
      warn('[自动整理] 失败：' + m);
      if (manual) toast('warning', '自动整理失败：' + m);
      return { ok: false, why: m };
    } finally {
      orgBusy = false;
      try { mgrDrainQueue(); } catch (e) {}
    }
  }

  /* 每条 AI 回复落定后检查：开着自动整理、且距上次整理已过 N 轮（2N 条消息）→ 延迟一点异步跑。 */
  function orgAfterMessage() {
    try {
      if (mgrIsSub()) return;
      if (!orgCfg().on) return;
      if (isLegacyChat()) return;
      if (orgBusy || orgSchedTimer) return;
      const o = readOps();
      const lastN = (o.orgState && Number(o.orgState.n)) || 0;
      const every = orgCfg().every || 10;
      if (chatLen() - lastN < every * 2) return;
      const key0 = orgChatKey();
      orgSchedTimer = setTimeout(() => {
        orgSchedTimer = null;
        try { if ((!key0 || orgChatKey() === key0) && orgCfg().on) orgRun('auto'); } catch (e) {}
      }, 1500);
    } catch (e) {}
  }

  /* 一批整理的逐条变化 + 理由（设置「最近一次整理」与手动「整理结果」浮层共用）。 */
  function orgBatchRowsHtml(batch, maxRows) {
    const b = batch || {};
    const baseNow = normBase(readBase());
    const rows = [];
    for (const t of (b.triggers || [])) {
      const f = (t.from && t.from.length) ? t.from.join('、') : '常驻';
      const to = (t.to && t.to.length) ? t.to.join('、') : '常驻';
      rows.push('<div class="sjda-formhint" style="margin-top:4px">触发词 · <b>' + esc(t.title) + '</b>：' + esc(f) + ' → ' + esc(to)
        + (t.why ? '<br>理由：' + esc(t.why) : '') + '</div>');
    }
    for (const c of (b.rels || [])) {
      const rec = c.after || c.before || {};
      const what = !c.before ? '新增' : (!c.after ? '删除' : '修改');
      let detail = '';
      if (c.after && c.after.rel) {
        const d = REL_DEFS[String(c.after.rel.kind || '')];
        detail = (d ? d.label : '') + '：' + String(titleOf(baseNow, String(c.after.rel.a || '')) || '') + ' — ' + String(titleOf(baseNow, String(c.after.rel.b || '')) || '');
        if (c.after.rel.ab || c.after.rel.ba) detail += '（' + (c.after.rel.ab ? '甲称:' + c.after.rel.ab : '') + (c.after.rel.ab && c.after.rel.ba ? '；' : '') + (c.after.rel.ba ? '乙称:' + c.after.rel.ba : '') + '）';
      } else if (c.before && c.before.rel) {
        const d = REL_DEFS[String(c.before.rel.kind || '')];
        const ta = String(titleOf(baseNow, String(c.before.rel.a || '')) || c.before.rel.a || '');
        const tb = String(titleOf(baseNow, String(c.before.rel.b || '')) || c.before.rel.b || '');
        detail = (d ? d.label : '') + '：' + ta + ' — ' + tb + '（已删）';
      }
      rows.push('<div class="sjda-formhint" style="margin-top:4px">关系 · <b>' + esc(String(rec.title || c.id)) + '</b>：' + what + (detail ? (' · ' + esc(detail)) : '')
        + (c.why ? '<br>理由：' + esc(c.why) : '') + '</div>');
    }
    const lim = Number(maxRows) > 0 ? Number(maxRows) : 0;
    let html = lim ? rows.slice(0, lim).join('') : rows.join('');
    if (lim && rows.length > lim) html += '<div class="sjda-formhint">… 还有 ' + (rows.length - lim) + ' 条</div>';
    if (b.dropped && b.dropped.length) {
      const dl = lim ? 3 : 8;
      html += '<div class="sjda-formhint" style="margin-top:4px">被跳过：' + esc(b.dropped.slice(0, dl).join('；')) + (b.dropped.length > dl ? '…' : '') + '</div>';
    }
    return html;
  }

  /* 手动整理后的「整理结果」浮层：逐条变化 + 理由 + 「撤销这次整理」（出问题立即回退）。 */
  function openOrgResultSheet(batch) {
    const b = batch || {};
    const hasChanges = !!((b.triggers && b.triggers.length) || (b.rels && b.rels.length));
    const sum = orgBatchSummary(b);
    const rows = orgBatchRowsHtml(b, 0);
    openSheet({
      title: '整理结果',
      body: '<div class="sjda-sheetnote" style="margin-top:0">整理模型：' + esc(String(b.model || orgModelLabel())) + ' · ' + esc(agoText(b.at || Date.now())) + ' · <b>' + esc(sum) + '</b></div>'
        + '<div class="sjda-formhint">只改了关系与触发词；不改标题/字段/分类/上级/启停/锁定。玩家触发词不动；标了「禁止整理」的条目与相关关系不动。</div>'
        + (hasChanges ? rows : ('<div class="sjda-formhint">没有需要改动的地方。</div>' + rows))
        + (hasChanges ? '<div class="sjda-formhint" style="margin-top:8px">不满意就点下面「撤销这次整理」——按整理前的快照原样恢复这次的全部改动。</div>' : ''),
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">关闭</button>'
        + (hasChanges && b.id ? '<button class="sjda-btn sjda-btn-primary" data-sjda-orgundo="1">撤销这次整理</button>' : ''),
    });
  }

  /* ---------- v5.1.0 增补：破限 / 预设片段 UI（设置抽屉内） ---------- */
  function orgPresetOptionsHtml(cur) {
    const names = orgChatPresetNames();
    const curName = orgChatPresetCurrent();
    let opts = '<option value="">不使用预设片段</option>';
    const seen = {};
    for (const n of names) {
      seen[n] = 1;
      opts += '<option value="' + esc(n) + '"' + (cur === n ? ' selected' : '') + '>' + esc(n + (n === curName ? '（当前预设）' : '')) + '</option>';
    }
    if (cur && !seen[cur]) opts += '<option value="' + esc(cur) + '" selected>' + esc(cur + '（找不到）') + '</option>';
    return opts;
  }
  function orgPresetCountLine(n, total, subMode) {
    return '已勾选 <b>' + n + '</b> / 共 ' + total + ' 段。通常只留破限（Jailbreak / 越狱），把文风、格式、角色、世界书等取消勾选；片段按下面顺序插在'
      + (subMode ? '【管理员规则】与【上下文】' : '【整理规则】与【条目目录】') + '之间。';
  }
  function orgPickBoxEl() {
    const sh = sheetEl();
    if (sh && sh.querySelector) { const b = sh.querySelector('[data-sjda-orgpickbox]'); if (b) return b; }
    const r = panelRoot();
    return (r && r.querySelector) ? r.querySelector('[data-sjda-orgpickbox]') : null;
  }
  function orgPresetPicksHtml(presetName, picks) {
    const name = String(presetName || '');
    const subMode = mgrIsSub();
    if (!name) {
      return '<div class="sjda-formhint" data-sjda-orgpickcount="1" style="margin-top:6px">未选预设片段：'
        + (subMode ? '管理员请求只发【管理员规则】+【上下文】。' : '整理请求只发【整理规则】+【条目目录】。') + '</div>';
    }
    const ps = orgChatPresetGet(name);
    if (!ps) {
      return '<div class="sjda-formhint" data-sjda-orgpickcount="1" style="margin-top:6px">找不到预设「' + esc(name) + '」（可能已改名或删除）：换一个，或选「不使用预设片段」。</div>';
    }
    const entries = orgChatPresetEntries(ps);
    if (!entries.length) {
      return '<div class="sjda-formhint" data-sjda-orgpickcount="1" style="margin-top:6px">这个预设里没有可挑的文字片段（只有标记或空内容）。</div>';
    }
    const pickSet = {};
    for (const id of (Array.isArray(picks) ? picks : [])) pickSet[String(id)] = 1;
    const picked = entries.filter((e) => pickSet[e.identifier]).length;
    let html = '<div class="sjda-formhint" data-sjda-orgpickcount="1" style="margin-top:6px">' + orgPresetCountLine(picked, entries.length, subMode) + '</div>'
      + '<div class="sjda-itemrelacts" style="margin-top:4px"><button class="sjda-mini" data-sjda-orgpickreset="1">按预设启用状态重选</button></div>';
    for (const e of entries) {
      const on = !!pickSet[e.identifier];
      html += '<label class="sjda-secrow" style="align-items:flex-start;flex-wrap:nowrap;gap:7px;margin-top:6px;cursor:pointer">'
        + '<input type="checkbox" data-sjda-orgpick="' + esc(e.identifier) + '"' + (on ? ' checked' : '') + ' style="flex:0 0 auto;margin-top:3px">'
        + '<span style="flex:1 1 auto;min-width:0;display:block;font-size:12px;color:var(--sjda-text-2)">'
        + '<b style="color:var(--sjda-text);font-size:12.5px">' + esc(e.name) + '</b>'
        + ' <span class="sjda-kind">' + esc(e.role) + '</span>'
        + (e.enabled ? '' : ' <span class="sjda-kind">预设里未启用</span>')
        + '<div class="sjda-formhint" style="margin-top:2px;white-space:pre-wrap;word-break:break-word;color:var(--sjda-muted)">' + esc(orgClip(e.content, 100)) + '</div>'
        + '</span></label>';
    }
    return html;
  }

  /* 设置抽屉里的「自动整理」区（HTML 片段，插入 openSettingsSheet）。 */
  function orgSheetHtml() {
    const cfg = orgCfg();
    const o = readOps();
    const profs = orgProfiles();
    const subMode = mgrIsSub();
    const everyOpts = ORG_EVERY_OPTS.map((n) => '<option value="' + n + '"' + (cfg.every === n ? ' selected' : '') + '>' + n + ' 轮</option>').join('');
    const profOpts = '<option value="">跟随主 API（当前连接）</option>'
      + profs.map((p) => '<option value="' + esc(p.id) + '"' + (cfg.profile === p.id ? ' selected' : '') + '>' + esc(p.name + (p.model ? '（' + p.model + '）' : '')) + '</option>').join('');
    const lb = orgLastBatchInfo(o);
    let lastHtml = '';
    if (!subMode) {
      if (lb) {
        const b = lb.b;
        lastHtml = '<div class="sjda-formhint" style="margin-top:8px"><b>最近一次整理</b> · ' + esc(agoText(b.at)) + (b.model ? (' · ' + esc(String(b.model))) : '') + (lb.undoable ? '' : ' · 已封存不可撤销') + '</div>'
          + (orgBatchRowsHtml(b, 8) || '<div class="sjda-formhint" style="margin-top:4px">（没有具体改动）</div>');
      } else if (o.orgState && o.orgState.err) {
        lastHtml = '<div class="sjda-formhint" style="margin-top:8px">上次整理：' + esc(String(o.orgState.err).slice(0, 120)) + '</div>';
      } else {
        lastHtml = '<div class="sjda-formhint" style="margin-top:8px">还没有整理记录。</div>';
      }
    }
    const orgTop = subMode ? '' :
      '<label class="sjda-setrow" style="cursor:pointer;margin-top:6px"><span class="sjda-setmain">自动整理（可选，默认关）<span class="sjda-setsub"> · 开启后每 N 轮自动跑一次；推荐先点面板标题栏「整理」手动来一次</span></span>'
      + '<input type="checkbox" data-sjda-orgon="1"' + (cfg.on ? ' checked' : '') + ' style="flex:0 0 auto"></label>'
      + '<div class="sjda-frow" style="align-items:center;gap:8px;flex-wrap:wrap;margin-top:6px">'
      + '<span class="sjda-formhint">每隔</span><select class="sjda-input" data-sjda-orgevery="1" style="width:auto;flex:0 0 auto">' + everyOpts + '</select>'
      + '<span class="sjda-formhint">整理模型</span><select class="sjda-input" data-sjda-orgmodel="1" style="flex:1 1 140px;min-width:120px">' + profOpts + '</select>'
      + '</div>';
    const orgModelRow = subMode
      ? '<div class="sjda-frow" style="align-items:center;gap:8px;flex-wrap:wrap;margin-top:6px">'
        + '<span class="sjda-formhint">管理员模型</span><select class="sjda-input" data-sjda-orgmodel="1" style="flex:1 1 140px;min-width:120px">' + profOpts + '</select>'
        + '</div>'
      : '';
    const orgBtns = subMode ? '' :
      '<div class="sjda-itemrelacts" style="margin-top:6px"><button class="sjda-btn" data-sjda-orgnow="1">立即整理</button>'
      + '<button class="sjda-btn" data-sjda-orgundo="1"' + (lb && lb.undoable ? '' : ' disabled') + '>撤销最近一次</button></div>'
      + '<div class="sjda-formhint" style="margin-top:4px">手动入口：面板标题栏的「整理」按钮——跑完直接显示「整理结果」，不满意可立即「撤销这次整理」。整理只会：增删改关系边 + 触发词（每条都带理由）。不改标题/字段/分类/上级/启停/锁定。玩家条目的触发词不动（它本身常驻），涉及玩家的<b>关系</b>可以整理。标了「禁止整理」的条目两种都不动。该设置是全局的，不随设定导出。</div>';
    return orgTop + orgModelRow
      + '<div class="sjda-frow" style="align-items:center;gap:8px;flex-wrap:wrap;margin-top:6px">'
      + '<span class="sjda-formhint">模型名</span><input class="sjda-input" data-sjda-orgmodelname="1" style="flex:1 1 160px;min-width:140px" placeholder="可空；如 gemini-2.5-flash / gpt-4o-mini" value="' + esc(cfg.model || '') + '">'
      + '</div>'
      + '<div class="sjda-frow" style="align-items:center;gap:8px;flex-wrap:wrap;margin-top:6px">'
      + '<span class="sjda-formhint">最大输出 tokens</span><input class="sjda-input" type="number" min="512" max="32768" step="256" data-sjda-orgmaxtok="1" style="flex:0 0 110px;width:110px" value="' + esc(String(cfg.maxTokens)) + '">'
      + '<span class="sjda-formhint">超时（秒）</span><input class="sjda-input" type="number" min="15" max="300" step="5" data-sjda-orgtimeout="1" style="flex:0 0 90px;width:90px" value="' + esc(String(cfg.timeoutSec)) + '">'
      + '</div>'
      + '<div class="sjda-formhint">填了「模型名」就用它替换所选连接的模型（<b>同 API 配置只换模型</b>：选「跟随主 API」时沿用主 API 的源/密钥/端点，只把模型名换成轻量模型；选了连接配置则覆盖该配置的模型）。不填 = 用所选连接自己的模型。' + (subMode ? '管理员请求' : '整理请求') + '默认只发 system + user 两条消息：<b>不带整份主预设 / 角色卡 / 聊天历史</b>；需要破限就在下面「破限 / 预设片段」里勾选。</div>'
      + '<div class="sjda-field" style="margin-top:8px" data-sjda-orgpresetbox="1">'
      + '<label class="sjda-flabel">破限 / 预设片段<span class="sjda-formnote">从 ST 聊天补全预设里挑片段拼进' + (subMode ? '管理员请求' : '整理请求') + '；不选 = 不带</span></label>'
      + '<select class="sjda-input" data-sjda-orgpreset="1">' + orgPresetOptionsHtml(cfg.preset) + '</select>'
      + '<div data-sjda-orgpickbox="1">' + orgPresetPicksHtml(cfg.preset, cfg.picks) + '</div>'
      + '</div>'
      + orgBtns
      + lastHtml;
  }

  /* ============================================================
   * v5.2.0 设定维护模式：主 API 写入（现状）/ 副 API 接管
   * ------------------------------------------------------------
   * 用户 2026-12-27 22:25 拍板：1A 每轮 AI 回复后自动；2A 全部权限（新建/修改/删除/关系/触发词/
   * 玩家金钱物品/设定方向，删除进回收站）；3B 两模式直接切换 + 独立配置页；4A 整库正文+目录+最近 N 轮。
   * 副 API 模式：主 AI 只写正文（世界书 01/02/03 换 books/sub 文本、不注入 world_edit_rule / goal /
   * 玩家维护提示），每轮回复落定后管理员模型读整库+最近对话 → 输出 <world_edit> 行协议 → 走与主 AI 完全
   * 相同的 weParseLine / weApply（占位保护、lock、玩家权限、回收站）→ 成功行作为该楼层 patch 存进
   * sjda_ops.patches（src:'sub'）→ 删楼 / 编辑 / swipe 由 weRebuild 重放自动回退。
   * v5.2.0 优化：管理员单批上限放宽到 MGR_MAX_OPS=30（记录 + 原「整理」合并为同一批一次完成；
   * 重放同样按 30 行/30 条新增）；触发词写入统一走 weNormTriggers（只留最短不重叠）。
   * ============================================================ */
  const MGR_CFG_KEY = 'sjda_mgrcfg';
  const MGR_DEFAULT_ROUNDS = 6;
  const MGR_MAX_ROUNDS = 20;
  const MGR_DELAY_MS = 500;
  const MGR_SWIPE_DELAY_MS = 1600;
  const MGR_QUEUE_MAX = 12;
  let mgrBusy = false;
  let mgrQueue = [];
  let mgrDrainTimer = null;
  let mgrTimer = null;
  let mgrTimerFloorIdx = -1;
  let mgrTimerFloorKey = '';
  let mgrModeEpoch = 0;
  let mgrRunning = null;

  /* v6.18.0（2B）：复用悬浮球极简红点反馈副 API 失败（严守废案 §12，不增额外 UI 控件） */
  function syncFabErrBadge() {
    try {
      const fn = (typeof globalThis !== 'undefined' && typeof globalThis.__sjdaSyncFabBadge === 'function')
        ? globalThis.__sjdaSyncFabBadge
        : (hostWin() && typeof hostWin().__sjdaSyncFabBadge === 'function' ? hostWin().__sjdaSyncFabBadge : null);
      if (!fn) return false;
      if (!mgrIsSub()) { fn(false, ''); return false; }
      const last = readOps().mgrLast;
      const err = (last && last.err) ? String(last.err).trim() : '';
      fn(!!err, err);
      return !!err;
    } catch (e) { return false; }
  }
  function mgrClearQueue() {
    mgrQueue.length = 0;
    mgrTimerFloorIdx = -1;
    mgrTimerFloorKey = '';
    if (mgrDrainTimer) { clearTimeout(mgrDrainTimer); mgrDrainTimer = null; }
  }
  function mgrScheduleMaintRecheck() {
    if (mgrDrainTimer || !mgrQueue.length) return;
    if (typeof maintBusy === 'undefined' || !maintBusy) return;
    mgrDrainTimer = setTimeout(() => {
      mgrDrainTimer = null;
      try { mgrDrainQueue(); } catch (e) {}
    }, 1000);
  }
  function mgrEnqueueFloor(idx) {
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    if (!Array.isArray(arr) || !arr.length) return false;
    const id = (idx == null) ? mgrLastAiIdx() : Number(idx);
    if (!(id >= 0 && id < arr.length) || !arr[id] || arr[id].is_user) return false;
    const key = weKey(arr[id]);
    try { const o = readOps(); if (o && o.patches && o.patches[key]) return false; } catch (e) {}
    if (mgrQueue.some((it) => it.key === key)) { mgrScheduleMaintRecheck(); return false; }
    while (mgrQueue.length >= MGR_QUEUE_MAX) mgrQueue.shift();
    mgrQueue.push({ key, idx: id, chatKey: orgChatKey(), metaRef: meta() });
    mgrScheduleMaintRecheck();
    return true;
  }
  function mgrDrainQueue() {
    if (mgrDrainTimer) return;
    if (!mgrIsSub() || mgrBusy || orgBusy || !mgrQueue.length) return;
    if (typeof maintBusy !== 'undefined' && maintBusy) {
      mgrScheduleMaintRecheck();
      return;
    }
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    let nextIdx = -1;
    while (mgrQueue.length) {
      const it = mgrQueue.shift();
      if (!mgrSameChat(it.chatKey, it.metaRef)) continue;
      let liveIdx = -1;
      for (let i = 0; i < arr.length; i++) {
        if (arr[i] && !arr[i].is_user && weKey(arr[i]) === it.key) { liveIdx = i; break; }
      }
      if (liveIdx < 0) continue; // 楼层已删或已编辑，自动跳过
      try { const o = readOps(); if (o && o.patches && o.patches[it.key]) continue; } catch (e) {}
      nextIdx = liveIdx;
      break;
    }
    if (nextIdx < 0) return;
    mgrDrainTimer = setTimeout(() => {
      mgrDrainTimer = null;
      try { mgrRunFloor(nextIdx, { manual: false }); } catch (e) {}
    }, 200);
  }

  function mgrIsOpeningOnly(arr, id) {
    return Number(id) === 0 && Array.isArray(arr) && !!(arr[0] && !arr[0].is_user) && !arr.some((m) => m && m.is_user);
  }
  function mgrOpeningOnlyNow() {
    try {
      const arr = ctx().chat || [];
      return arr.length > 0 && mgrIsOpeningOnly(arr, 0);
    } catch (e) { return false; }
  }
  function mgrCfg() {
    const def = { mode: 'main', rounds: MGR_DEFAULT_ROUNDS, tidyWithFloor: false, autoWriteWorld: true, autoWriteStory: true, retryOnBadFormat: true, skipOpeningFloor: true };
    try {
      const gs = globalStore();
      if (!gs) return def;
      const raw = gs.get(MGR_CFG_KEY);
      if (!raw) return def;
      const o = typeof raw === 'string' ? JSON.parse(raw) : raw;
      const r = Math.floor(Number(o && o.rounds));
      return {
        mode: (o && o.mode === 'sub') ? 'sub' : 'main',
        rounds: (r >= 1 && r <= MGR_MAX_ROUNDS) ? r : MGR_DEFAULT_ROUNDS,
        tidyWithFloor: !!(o && o.tidyWithFloor === true),
        autoWriteWorld: (o && typeof o.autoWriteWorld === 'boolean') ? o.autoWriteWorld : true,
        autoWriteStory: (o && typeof o.autoWriteStory === 'boolean') ? o.autoWriteStory : true,
        retryOnBadFormat: (o && typeof o.retryOnBadFormat === 'boolean') ? o.retryOnBadFormat : true,
        skipOpeningFloor: (o && typeof o.skipOpeningFloor === 'boolean') ? o.skipOpeningFloor : true,
      };
    } catch (e) { return def; }
  }
  function mgrCfgSave(patch) {
    const cur = mgrCfg();
    const has = (k) => patch && Object.prototype.hasOwnProperty.call(patch, k);
    const next = {
      mode: has('mode') ? (patch.mode === 'sub' ? 'sub' : 'main') : cur.mode,
      rounds: has('rounds')
        ? (Math.min(MGR_MAX_ROUNDS, Math.max(1, Math.floor(Number(patch.rounds)) || MGR_DEFAULT_ROUNDS)))
        : cur.rounds,
      tidyWithFloor: has('tidyWithFloor') ? !!patch.tidyWithFloor : cur.tidyWithFloor,
      autoWriteWorld: has('autoWriteWorld') ? !!patch.autoWriteWorld : cur.autoWriteWorld,
      autoWriteStory: has('autoWriteStory') ? !!patch.autoWriteStory : cur.autoWriteStory,
      retryOnBadFormat: has('retryOnBadFormat') ? !!patch.retryOnBadFormat : cur.retryOnBadFormat,
      skipOpeningFloor: has('skipOpeningFloor') ? !!patch.skipOpeningFloor : cur.skipOpeningFloor,
    };
    try { const gs = globalStore(); if (gs) gs.set(MGR_CFG_KEY, JSON.stringify(next)); } catch (e) {}
    return next;
  }
  function mgrIsSub() { return mgrCfg().mode === 'sub'; }
  /* 把当前模式同步到宿主/页面全局（index.js 读 globalThis.__sjdaMode 决定用主规则还是 books/sub 规则） */
  function mgrSyncModeGlobal() {
    const mode = mgrCfg().mode;
    try { hostWin().__sjdaMode = mode; } catch (e) {}
    try { window.__sjdaMode = mode; } catch (e) {}
    try { globalThis.__sjdaMode = mode; } catch (e) {}
    return mode;
  }
  function mgrSetMode(next) {
    const mode = next === 'sub' ? 'sub' : 'main';
    const prev = mgrCfg().mode;
    if (prev === mode) return mode;
    mgrModeEpoch++;
    mgrClearQueue();
    mgrCfgSave({ mode });
    mgrSyncModeGlobal();
    syncFabErrBadge();
    /* 切模式就「以当前设定为新基线」：旧模式留下的楼层补丁 / 整理批次不再参与重放，避免两套维护者混在一起 */
    try {
      const o = readOps();
      orgSealOps(o);
      o.basis = { base: normBase(readBase()), at: Date.now(), n: chatLen() };
      o.patches = {};
      o.dirPatches = {};
      writeOps(o);
    } catch (e) {}
    try { if (typeof hostWin().__sjdaExtApplyMode === 'function') hostWin().__sjdaExtApplyMode(); } catch (e) {}
    try { inject(); } catch (e) {}
    try { rerender(); } catch (e) {}
    return mode;
  }

  /* 固定分类/字段（从 CAT_DEFS 生成，避免与 Schema 漂移） */
  function mgrSchemaText() {
    const out = [];
    const promptLines = (name) => {
      const p = catPromptOverride(name);
      if (!p) return [];
      const ls = p.split('\n').map((x) => x.trim()).filter(Boolean);
      if (!ls.length) return [];
      const r = ['  【' + name + ' · 作者补充写法】'];
      ls.forEach((x) => r.push('    ' + x));
      return r;
    };
    for (const d of CAT_DEFS) {
      if (isCatOff(d.name)) continue;      // v6.0.0：停用分类不进管理员字段表（写了也会被引擎挡下）
      if (d.subFields) {
        for (const sub of (d.subs || [])) {
          const fs = d.subFields[sub] || [];
          const req = fs.filter((f) => f.req).map((f) => f.k);
          const opt = fs.filter((f) => !f.req && f.t !== 'rel' && f.k !== '长期规划').map((f) => f.k);
          out.push('  ' + d.name + '（类别:' + sub + '）必填：' + (req.join('、') || '无') + (opt.length ? '；可写：' + opt.join('、') : ''));
        }
      } else {
        const fs = d.fields || [];
        const req = fs.filter((f) => f.req).map((f) => f.k);
        const opt = fs.filter((f) => !f.req && f.t !== 'rel' && f.k !== '长期规划').map((f) => f.k);
        const bits = [];
        if (d.subs && d.subs.length) bits.push('类型:' + d.subs.join('/'));
        if (req.length) bits.push('必填：' + req.join('、'));
        if (opt.length) bits.push('可写：' + opt.join('、'));
        out.push('  ' + d.name + (bits.length ? '（' + bits.join('；') + '）' : ''));
      }
      for (const ln of promptLines(d.name)) out.push(ln);
    }
    if (!isCatOff('势力组织') && !isCatOff('地理环境')) {
      out.push('  归类边界（防误建）：学校 / 医院 / 警局 / 公司 / 教会 / 宗门等有师生、职员或成员编制的机构一律建入「势力组织」，需要地理归属时再用 = 机构｜地点｜位置 挂到「地理环境」；不要只建进「地理环境」，否则无法挂「隶属」关系。');
    }
    return out.join('\n');
  }
  function mgrSystemPrompt(task) {
    const dirOnly = task === 'dir';
    const cfg = mgrCfg();
    const tidy = !dirOnly && cfg.tidyWithFloor === true;
    const writeWorld = dirOnly || cfg.autoWriteWorld !== false;
    const writeStory = !dirOnly && cfg.autoWriteStory !== false;
    const god = readPlayMode() === 'god';
    const outSpec = dirOnly
      ? '只输出一个 <world_edit>…</world_edit> 区块（不要解释、不要输出区块外的其它文字）。没有可执行的方向改动就输出 <world_edit></world_edit>。'
      : (writeWorld && writeStory
        ? '按双分区格式依次输出 <world_edit>…</world_edit>（仅设定变更：+ / ~ / - / = / $ / ! / ?）与 <story_edit>…</story_edit>（仅剧情变更：@ 场景 / @ 事件）；空则留空块，不要解释、不要输出区块外文字。'
        : (writeWorld
          ? '只输出一个 <world_edit>…</world_edit> 区块（不要解释、不要输出区块外的其它文字）。没有值得记录的变化就输出 <world_edit></world_edit>。'
          : '只输出一个 <story_edit>…</story_edit> 区块（仅 @ 场景 / @ 事件；不要解释、不要输出区块外的其它文字）。没有剧情变化就输出 <story_edit></story_edit>。'));
    return [
      dirOnly
        ? '你是「世界基底」设定库的后台管理员；本次只负责**立即执行【设定方向 · 跟踪中】列出的方向**：按作者预先写好的方向把设定真的建出来 / 改到位。你只维护设定，不写剧情。'
        : (tidy
          ? '你是「世界基底」设定库的后台管理员，全权负责设定维护：主 AI 只写正文；每轮正文落定后，你把正文里新出现 / 新变化 / 新揭示的设定记进设定库，并在同一批里顺手整理整个设定库（触发词、关系）。你只维护设定，不写剧情。'
          : '你是「世界基底」设定库的后台管理员，负责增量维护设定与剧情记录：主 AI 只写正文；每轮正文落定后，你只把【本轮待处理楼层】新出现 / 新变化 / 新揭示的设定与剧情记下来，不扫描整理无关旧条目。你只维护记录，不写剧情。'),
      '',
      '【最高原则 · 最小改动】',
      dirOnly
        ? '1. 只处理【设定方向 · 跟踪中】列出的方向：按每条方向的要求把设定真的建出来 / 改到位（缺的用 + 新建、不符的用 ~ 改写）；不要处理最近对话里的其它新信息、不要顺手整理整库、不要预测或编造方向之外的内容。'
        : '1. 记录只认「【本轮待处理楼层】明确写到的事实 / 变化 / 新名字 / 新揭示」；普通意图或【剧情：…】下的设定 / 金钱 / 物品 / 事件一律以 **【AI 正文】最终实际落地结果** 为准（若用户输入中的计划或【剧情：…】与正文落地不同或未写出，以正文实际发生为准）。**唯一例外**：若出现置顶的 **【本轮作者钦定设定】**（来自用户本楼 `【设定：…】`），无论 AI 正文是否写透或提及，均须作为最高权威事实忠实结构化写入 `<world_edit>`（方案 A：不擅自脑补未提细节，缺必填写「不详」，除非作者明示“其余自补”；仍须遵守锁定 / 禁整 / 停用分类红线）。【前情参考】仅供理解上下文，严禁从中重复提取设定 / 事件 / 金钱变动；已存在且本轮没有新信息的条目不要重写、不要复述；不要预测剧情走向、不要脑补设定、不要为了填表编造。正文没写（且不在【本轮作者钦定设定】内）的一律不写。',
      '2. 正文写明的照原文写；不许用「不详 / 未知 / 不明 / 未知晓」覆盖已有明确值；仅新建时正文完全没提的必填才写「不详」。',
      dirOnly
        ? '3. 只做方向要求的事：建设类按条数与分类用 + 新建（已有能补全的可用 ~ 补全，原有条目不算进度）；修改类用 ~ 改写目标条目（只写要改的字段，其余保留）；自动判断类自己看现有条目决定 + 新建或 ~ 改写；需要的关系用 = / - = 补上；达成后写 ! 设定方向｜方向原文｜达成。不要记录最近对话里的其它新信息、不要顺手整理整库。'
        : (tidy
          ? '3. 整理与记录合并成一批（原「整理」功能已并入）：先记录本轮正文的新事实；再顺手整理整库——① 触发词：补齐该有的叫法、把冗余收敛为彼此不重叠的最短叫法；② 关系：补齐设定里已经明确写出但还缺的关系边、修正写反或写错的称谓、去掉重复边。整理只依据【设定库现状】/【条目目录】里能明确找到的依据，拿不准就不动；不要借整理改写已有条目的内容字段（内容只按本轮正文的新事实改）。'
          : '3. 本轮只做增量记录，不顺手整理整库：仅对本轮新建或修改的条目补全最短不重叠触发词与明确关系；不要扫描或改写本轮未涉及的旧条目（整库整理交给「整库维护」）。'),
      '4. 改已有条目只用 ~，只写本轮有新信息的字段（或要整理的 触发 / 粘性 / 停用 / 标题 / 上级 等控制项）；+ 只用于新建；删除用 -；关系用 = 行；解除关系用 - = …；玩家金钱/物品/负债用 $ 行；设定方向达成用 ! 行；拿不准用 ? 行。',
      '5. 标了「锁定」或「禁整」的条目不能改、不能删、关系也不能动；标了「停用」的当它不在场（不要改）。玩家条目的触发词不动；玩家条目不能删；玩家的名称、性别不能改。',
      '  长期规划：`长期规划` 由作者填写，不能改、不能删；`规划进展` 只在最后一条 AI 正文明确写到该角色在长期规划上有实际推进时，才用 ~ 分类｜标题｜规划进展:已发生的事实 更新（一句完整的事实，只写正文已经发生的事）；没有发生就不写，不写打算 / 下一步 / 计划要做；不得改 长期规划；不得让角色凭空出场或新增正文没有写的行动、地点、事件、结果；' + (god ? '正文没有写出的事不能写成进展。' : '玩家没有做过的事不能写成进展。'),
      '6. 单批最多 ' + MGR_MAX_OPS + ' 行、最多 ' + MGR_MAX_OPS + ' 条新增；宁缺勿滥：' + outSpec,
      '',
      '【写入格式】一行一条，全角｜分隔，字段写成 字段名:值（符号照抄，不认识的会被挡下）：',
      '+ 分类｜标题｜字段:值…              （新建条目；可加 类别/类型:…、触发:词1,词2、粘性:N、跟随:是）',
      '~ 分类｜标题｜字段:新值…            （修改已有条目，只写有变化的字段 / 控制项）',
      '  控制项（写在 + 或 ~ 行的字段位置）：触发:词1,词2（留空 = 清空触发词变常驻）；粘性:轮数(0-9)；停用:是/否；跟随:是/否；标题:新名（改名；触发词里的旧名自动跟随）；地理专用 上级:地名',
      '- 分类｜标题                        （删除条目；进回收站）',
      '= 甲｜乙｜甲称:称谓｜乙称:称谓       （关系；按下方八种写）',
      '- = 甲｜乙｜关系类型                 （解除关系）',
      '% 角色名｜秘密内容｜知晓:人1,人2      （新增/合并人物或玩家秘密；省略或「仅本人」= 仅本人；追加知晓人用 知晓+:人名；禁删秘密、动物无秘密）',
      '$ 金钱｜账户｜±金额                 （改已有账户余额，例：$ 金钱｜现金｜-30元；余额不足会被挡下）',
      '$ 金钱｜+ 账户名｜币种｜余额:金额     （新建账户；币种照【玩家 · 金钱账户与币种】写；余额可省=0；若这笔钱来自已有账户，同批再写一行 $ 金钱｜原账户｜-金额 扣掉来源）',
      '$ 金钱｜~ 旧账户名｜改名:新账户名     （账户改名；余额与币种不变）',
      '$ 金钱｜- 账户名｜转入:目标账户       （删除账户；余额不为 0 必须写 转入:同币种另一已有账户，引擎把余额全额转入后删除；不写会被挡下，不能虚空删）',
      '$ 负债｜债主｜±金额｜说明:…          （正数=借入/增加，负数=还款；只在正文明确发生借贷/还款时写）',
      '$ 物品｜+ 名称｜随身｜数量:1｜说明:…  （+ 加 / - 减 / ~ 改；位置写 位置:地点 或 随身；可选 器物:器物名；改位置另有 原位置:…）',
      '! 设定方向｜方向原文｜达成            （只有正文/设定确实达成该方向时才写）',
      '? 对象｜问题                         （拿不准要不要记时提问，不改设定）',
      '@ 场景｜时间:…｜地点:…｜在场:…｜备注:…（更新当前场景：只写有变化的字段，未写的字段保留；也可用 在场+:新入场人 / 在场-:离场人 增量调整）',
      '@ 事件｜时间｜地点｜事件内容          （记本轮正文已演、会影响后续的 1–2 条大事；没有就不写）',
      '（除以上符号外不要写别的行，也不要写 # 行。）',
      '',
      '【分类与字段】（固定 8 类，不能增删改名；类别 / 类型 写在字段里）',
      mgrSchemaText(),
      (catsOffList().length
        ? '  已停用分类：' + catsOffList().join('、') + '（这些分类的提示词已关闭：不要用 + / ~ / - 写它们，也不要写涉及它们的关系；已有条目保留不动）'
        : '  所有分类均已启用。'),
      '  地理环境额外可写 上级:地名（地理是树：子条目挂上级下；位置只挂最具体一处，有下级就别再挂上级）',
      '',
      '【固定关系八种（方向错了会被挡下）】',
      '  角色关系：= 甲｜乙｜甲称:称谓｜乙称:称谓  （甲、乙都是 角色·人物；甲称=甲是乙的什么，乙称=乙是甲的什么；两个都要写）',
      '  常住地址：= 人物｜地理环境｜常住地址',
      '  归属：= 器物｜人物｜归属',
      '  隶属：= 人物｜势力组织｜甲称:身份/职位  （甲称必填）',
      '  位置：= 势力组织｜地理环境｜位置｜甲称:校区/方位  （甲称可空）',
      '  势力关系：= 势力组织｜势力组织｜甲称:称谓｜乙称:称谓  （两个都要写）',
      '  主人：= 角色·动物｜人物｜主人',
      '  关联：= 历史｜人物/势力组织/地理环境｜关联  （多个目标用英文逗号隔开）',
      '  解除：- = 甲｜乙｜关系类型',
      '  器物不能与器物连；世界规则 / 律法制度 / 力量体系不参与关系。',
      '  写入前自查：「隶属」的乙方必须是「势力组织」；若目标机构在「地理环境」，请先改建/提醒迁入「势力组织」再用「位置」挂地理。',
      '',
      '【触发词整理（原整理功能合并进来）】',
      '  - 触发词是正文里真会出现的叫法 / 别名（2–20 字，不用虚词 / 代词，不要与其他条目的标题完全相同）。',
      '  - 只留彼此不重叠的最短叫法：正文出现短词就会触发，包含短词的长词永远多余。已有「麦格」就不要再加「麦格教授」；已有长词而短词更常用，用 ~ …｜触发:麦格 收敛（同批也只留最短）。不同称呼（全名 / 姓氏 / 名字 / 昵称，如「麦格」「米勒娃」）互不包含才各留一个。',
      '  - 常驻 ↔ 触发要克制：给常驻条目加非空触发词会把它变成「提到才注入」；清空触发词会变常驻。除非设定明显只该在特定情境出现（或明显该常驻），否则别动。玩家条目常驻、没有触发词字段，不要写。',
      '  - ~ 行里不写 触发:… = 不动触发词；要清空写 触发:（冒号后留空）。',
      '',
      '【关系整理】',
      '  - 补齐：设定正文 / 条目目录里明确写了关系（如 归属 / 隶属 / 常住地址 / 主人 / 关联 / 位置），但关系里还没有 → 用 = 补上；同一对同类的边不重复加。',
      '  - 修正：称谓写反 / 明显笔误 → 先 - = 甲｜乙｜关系类型 删旧边，再用 = 重写（同批内可完成）；解除关系才用 - =；拿不准不删不改。',
      '  - 两端分类不符合 / 器物连器物 / 世界规则·律法制度·力量体系参与关系都会被挡下。',
      '',
      ...(god ? [
        '【主角条目（上帝模式：用户不扮演它，把它当普通角色；标题是 <user> 或角色名）】',
        '  - 可改字段（用 ~ 角色｜名字｜字段:新值）：性别、年龄、性格、种族、外貌、衣装、技能、爱好、习惯、性癖、补充、当前动作、内心想法、规划进展；名称可改但别随意动；触发词 / 控制项不要写；长期规划由作者填写，不能改。',
      ] : [
        '【玩家（特殊条目：角色·人物；标题是 <user> 或玩家名，面板「玩家」页的隐藏条目）】',
        '  - 可改字段（用 ~ 角色｜玩家名｜字段:新值；玩家名照【玩家】块标题或正文里的名字写）：年龄、性格、种族、外貌、衣装、技能、爱好、习惯、性癖、补充、当前动作、规划进展；玩家没有「内心想法」；玩家的名称、性别不可改；玩家条目的触发词不动；长期规划由作者填写，不能改。',
      ]),
      '  - 金钱（账户）：正文明确发生花钱 / 收钱 / 转账 / 付款时，用 $ 金钱｜账户名｜±金额 更新已有账户余额；账户名与金额单位必须照【玩家】块「金钱：账户 余额」或【玩家 · 金钱账户与币种】原样写（例：$ 金钱｜现金｜-30元）；余额不足会被挡下。',
      '  - 账户新建：正文明确开户 / 办银行卡 / 开新钱包时，用 $ 金钱｜+ 账户名｜币种｜余额:金额 新建（如 $ 金钱｜+ 银行卡｜人民币｜余额:0元；余额可省=0；币种必须是已有币种；若开户存入的钱来自某个已有账户，同批再写一行 $ 金钱｜原账户｜-金额 扣掉来源，引擎不会自动扣）。',
      '  - 账户改名：正文明确把某账户改名 / 换称呼时，用 $ 金钱｜~ 旧账户名｜改名:新账户名（余额与币种不变，不能与已有账户重名）。',
      '  - 账户删除：正文明确销户 / 注销银行卡 / 弃用账户时，用 $ 金钱｜- 账户名｜转入:另一已有同币种账户；余额不为 0 必须写 转入（引擎把余额全额转入后删除，不能虚空删）；余额为 0 可省略 转入；跨币种不能直接转入。',
      '  - 没有钱款变化 / 没有开户销户就不写；不能编造账户。',
      '  - 负债：只在正文明确出现借贷 / 还款时写 $ 负债｜债主｜±金额｜说明:…（正数=借入/增加，负数=还款）。',
      '  - 物品：正文明确获得 / 消耗 / 移动 / 改变物品时写 $ 物品｜+ 名称｜随身｜数量:1（+ 加 / - 减 / ~ 改；位置写 随身 或 位置:地点；改位置另有 原位置:…；可选 器物:器物名）。',
      '  - 玩家条目的关系照常用 = / - = 写（如常住地址 / 归属 / 隶属 / 角色关系）。',
      '',
      '【衣装（所有角色 · 玩家）】',
      '  - 衣装 = 某人此刻的穿着（如 碎花家居长裙、黑色风衣、校服）；新建角色时正文写了穿着可带上 衣装，没写可空（非必填）。',
      '  - 正文明确写到某人的衣着 / 换装变化（穿上、换上、披上、脱下、弄脏、破损、改扮、换回等）时，必须用 ~ 分类｜标题｜衣装:当前穿戴 更新（例：~ 角色｜莫莉·韦斯莱｜衣装:碎花家居长裙、~ 角色｜玩家名｜衣装:黑色风衣）；写当前这一身，不要写「换了衣服」这种过程；没有衣着变化不写；不要把衣服写进 外貌。',
      '【技能与秘密（仅限角色·人物与玩家；动物无此两项）】',
      '  - 技能 = 事实能力 / 专长 / 境界（纯文字无数值等级），正文明确展示/习得/变动时用 ~ 角色｜名｜技能:… 补写，没写不编造。',
      '  - 秘密 = 客观隐藏事实；仅在正文明确交代新秘密或有人明确得知秘密时写 % 角色名｜秘密内容｜知晓:人1,人2（追加知晓人优先用 % 角色名｜关键词｜知晓+:新知晓人，参考【活跃条目】已有秘密避免重复建条）；严禁编造或删除秘密。',
      '',
      '【习惯 / 性癖（人物 · 玩家；动物只有习惯，没有性癖）】',
      '  - 「习惯」= 长期稳定的日常小习惯 / 癖好（例：思考时爱转笔、睡前一定要喝茶、走路靠墙走）；「性癖」= 亲密关系里的长期偏好（只写人物与玩家；动物没有该字段，写性癖会被挡下）。',
      '  - 都非必填：新建角色 / 玩家时正文写到就带上（习惯 / 性癖）；正文明确揭示、改口或发生变化时用 ~ 角色｜标题｜习惯:… 或 ~ 角色｜标题｜性癖:… 覆盖（写稳定的倾向，不要写一次性的当下动作——那是当前动作）；没有写到不编造、不复述。',
      '',
      '【当前状态（' + (god ? '角色（含主角）' : '角色 · 玩家') + '）：当前动作 / 内心想法】',
      '  - 「当前动作」= 此刻正在做的事 / 处境（现场可见的客观事实；例：在图书馆查档案、重伤昏迷被关在医务室）；「内心想法」= 此刻心里的念头（未必说出口；写当下念头，不要复述性格）；两者都简短（二三十字以内），只写当下，不写过去经历、不写旁白。',
      '  - 正文明确写到某人的动作 / 处境 / 念头发生变化（出发、受伤、被俘、约定、改变主意、任务变更等）时，用 ~ 分类｜标题｜当前动作:… 或 ~ 分类｜标题｜内心想法:… 覆盖更新（写新的值，不是追加）；同批多人有变化就都写；没有变化不要每轮复述。',
      '  - 新建角色时正文写了当前动作 / 内心想法就带上（没写可空，非必填）。' + (god ? '主角（<user> 或角色名）也照此写。' : '玩家写 ~ 角色｜玩家名｜当前动作:…（玩家没有「内心想法」）。'),
      '',
      '【当前场景（@ 场景 行）】',
      '  - 当前场景 = 此刻的时间 / 地点 / 在场角色（角色·人物' + (god ? '；上帝模式主角按普通角色可写进在场' : '，不含玩家：玩家天然在场') + '）/ 备注（氛围、天气、特殊状况）。',
      '  - 正文明确写到时间推进、换地点、有人加入 / 离场等变化时，用 @ 场景｜… 更新（只写变化的字段，未写的字段保留原值；有人新入场优先用 在场+:角色名，离场优先用 在场-:角色名，换场全量替换才用 在场:…；要清空某字段写 字段:）。没有变化不要每轮复述。',
      '  - 「在场」只写「角色 · 人物」条目的标题（多个用 、 隔开）；' + (god ? '上帝模式主角也可写进在场；' : '不要写玩家名字、') + '不要写动物；名字不在条目里的会被忽略并记进反馈；不要为它新建条目。',
      '',
      '【事件流水（@ 事件 行）】',
      '  - 只记「本轮正文已演出来、且会影响后续剧情」的大事（每轮 0–2 条）：重要相遇 / 约定 / 冲突、获得或失去关键物品 / 线索、离开或到达某地、目标或关系发生转折等；日常寒暄、琐事、复述不记，已记过的不重复记，不把角色猜测或臆想写成已发生事实。',
      '  - 写法：@ 事件｜时间｜地点｜事件内容（一句话写清已演出结果或明确立下的未了约定；时间栏尽量写明确故事内锚点，正文避免无锚“昨天/明天”；建议 ≤80 字，上限 140 字）。',
      '  - **事件 ≠「历史」条目**：「历史」只记正文没演出来的旧背景 / 旧事；事件记的是正文正在推进的剧情流水。',
      '',
      '【例（只示范格式，不要照抄里面的名字）】',
      '<world_edit>',
      '+ 角色｜林知夏｜性别:女｜年龄:17｜性格:沉静｜种族:人类｜外貌:短发｜类别:人物｜触发:林知夏',
      '~ 角色｜沈砚｜年龄:20｜衣装:黑色风衣｜习惯:思考时爱转笔｜触发:沈砚',
      '~ 角色｜沈砚｜当前动作:在巷口等接应｜内心想法:接应的人怎么还没来',
      '= 沈砚｜林知夏｜甲称:同学｜乙称:同桌',
      '= 林知夏｜北京｜常住地址',
      '$ 金钱｜现金｜-30元',
      '</world_edit>',
      '<story_edit>',
      '@ 场景｜地点:茶馆二楼｜在场+:林知夏',
      '@ 事件｜夜晚｜茶馆二楼｜林知夏与沈砚约定明早汇合',
      '</story_edit>',
    ].join('\n');
  }

  function mgrStripEdit(s) {
    const raw = String(s == null ? '' : s);
    if (!raw) return '';
    try {
      return raw.replace(WE_SCAN_FENCE_RE, '\n').replace(WE_SCAN_BLOCK_RE, (m, code) => (code ? m : ''));
    } catch (e) { return raw; }
  }
  function mgrRecentDialogue(rounds) {
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    const take = arr.slice(-Math.max(2, rounds * 2));
    const out = [];
    for (const m of take) {
      if (!m) continue;
      const txt = mgrStripEdit(m.mes).trim();
      if (!txt) continue;
      out.push((m.is_user ? '【用户】\n' : '【AI 正文】\n') + txt);
    }
    return out.join('\n\n');
  }
  /* v6.6.0：管理员上下文里只列「当前在场」且写了长期规划的人物 / 玩家（与主 AI 注入同一在场口径；
   * 只在正文明确发生推进时更新「规划进展」，不改「长期规划」）。 */
  function mgrPlanContextText(base, lastAiText) {
    const lines = [];
    const st = readStory();
    const god = isGodMode();
    const pInj = playerInjectOn();
    const ids = ((st.scene && st.scene.present) || []).slice();
    const pl = playerOf(base);
    if (!god && pInj && pl && pl.id && ids.indexOf(pl.id) < 0) ids.push(pl.id);
    if (lastAiText) {
      const roleCat = ((base && base.cats) || []).find((c) => c && c.name === '角色');
      for (const it of ((roleCat && roleCat.items) || [])) {
        if (!it || it.rel || String(it.sub || '') !== '人物' || !isItemOn(it)) continue;
        if (it.player && !pInj) continue;
        if (ids.indexOf(it.id) >= 0) continue;
        const f = it.fields || {};
        const plan = String(f['长期规划'] == null ? '' : f['长期规划']).replace(/\s+/g, ' ').trim();
        const prog = String(f['规划进展'] == null ? '' : f['规划进展']).replace(/\s+/g, ' ').trim();
        if (!plan && !prog) continue;
        const toks = [];
        const t = String(it.title || '').trim();
        if (it.player && (isUserMacroName(t) || t === PLAYER_LEGACY_NAME)) {
          let pn = '';
          try { const w = curPersona(); pn = String((w && w.name) || '').trim(); } catch (e) {}
          if (!pn) { try { pn = String(ctx().name1 || '').trim(); } catch (e) {} }
          if (pn) toks.push(pn);
          if (god && Array.isArray(it.trigger)) {
            for (const tr of it.trigger) { const ts = String(tr || '').trim(); if (ts) toks.push(ts); }
          }
        } else {
          if (t) toks.push(t);
          if (Array.isArray(it.trigger)) {
            for (const tr of it.trigger) { const ts = String(tr || '').trim(); if (ts) toks.push(ts); }
          }
        }
        if (toks.some((tok) => tok && lastAiText.indexOf(tok) >= 0)) ids.push(it.id);
      }
    }
    const seen = {};
    for (const id of ids) {
      if (!id || seen[id]) continue;
      seen[id] = 1;
      const loc = findItemById(base, id);
      const it = loc && loc.item;
      if (!it || it.rel || loc.cat !== '角色' || String(it.sub || '') !== '人物' || !isItemOn(it)) continue;
      if (it.player && !pInj) continue;
      const f = it.fields || {};
      const plan = String(f['长期规划'] == null ? '' : f['长期规划']).replace(/\s+/g, ' ').trim();
      const prog = String(f['规划进展'] == null ? '' : f['规划进展']).replace(/\s+/g, ' ').trim();
      if (!plan && !prog) continue;
      let nm = String(it.title || '').trim() || (it.player ? PLAYER_DEFAULT_NAME : '（未命名人物）');
      if (it.player && (isUserMacroName(nm) || nm === PLAYER_LEGACY_NAME)) {
        let pn = '';
        try { const w = curPersona(); pn = String((w && w.name) || '').trim(); } catch (e) {}
        if (!pn) { try { pn = String(ctx().name1 || '').trim(); } catch (e) {} }
        if (pn) nm = pn;
      }
      const tag = it.player ? (god ? '主角' : '玩家') : '';
      lines.push('- ' + nm + (tag ? ('（' + tag + '）') : '') + '｜长期规划：' + (plan || '（未填）') + '｜当前规划进展：' + (prog || '（空）'));
    }
    if (!lines.length) return '';
    return '【人物长期规划（作者锁定；只记录已发生的进展）】\n'
      + '（只列当前在场及本轮正文出场人物。只有最后一条 AI 正文明确写到某个角色在长期规划上有实际推进 / 变化时，才写 ~ 分类｜标题｜规划进展:已发生的事实；没有发生就不写；不写「打算 / 下一步 / 准备去做」；不得改 长期规划；不得让角色凭空出场或新增正文没有写的行动、地点、事件、结果；'
      + (god ? '正文没有写出的事不能写成进展。' : '玩家没有做过的事不能写成进展。') + '）\n'
      + lines.join('\n');
  }
  function mgrFloorDialogueParts(rounds, floorIdx) {
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    const targetIdx = (floorIdx != null && arr[floorIdx]) ? Number(floorIdx) : mgrLastAiIdx();
    if (!(targetIdx >= 0 && targetIdx < arr.length) || !arr[targetIdx]) {
      return { historyText: mgrRecentDialogue(rounds), targetText: '', floorNum: 0, lastAiText: '', prevUserText: '', authorSettings: [], openingIncluded: false, openingText: '' };
    }
    const startTarget = (targetIdx > 0 && arr[targetIdx - 1] && arr[targetIdx - 1].is_user) ? targetIdx - 1 : targetIdx;
    const histTake = Math.max(0, (Math.max(1, Number(rounds) || MGR_DEFAULT_ROUNDS) - 1) * 2);
    let openingIncluded = false;
    let openingText = '';
    if (mgrCfg().skipOpeningFloor !== false && targetIdx > 0 && arr[0] && !arr[0].is_user) {
      const noEarlierAi = !arr.slice(1, targetIdx).some((m) => m && !m.is_user);
      if (noEarlierAi) {
        const key0 = weKey(arr[0]);
        let done0 = false;
        try {
          const o0 = readOps();
          done0 = !!((o0.patches && o0.patches[key0]) || o0.openingDoneKey === key0);
        } catch (e) {}
        const txt0 = mgrStripEdit(arr[0].mes).trim();
        if (!done0 && txt0) {
          openingIncluded = true;
          openingText = txt0;
        }
      }
    }
    const rawHistStart = Math.max(0, startTarget - histTake);
    const histSlice = histTake > 0
      ? arr.slice(rawHistStart, startTarget).filter((m, off) => !(openingIncluded && (rawHistStart + off) === 0))
      : [];
    const fmt = (m, isTarget) => {
      if (!m) return '';
      const txt = mgrStripEdit(m.mes).trim();
      if (!txt) return '';
      const userHdr = isTarget ? '【用户输入（普通意图 /【剧情】以 AI 正文为准；【设定】已单独置顶为最高权威）】\n' : '【用户】\n';
      return (m.is_user ? userHdr : '【AI 正文】\n') + txt;
    };
    const historyText = histSlice.map((m) => fmt(m, false)).filter(Boolean).join('\n\n');
    const coreTargetText = arr.slice(startTarget, targetIdx + 1).map((m) => fmt(m, true)).filter(Boolean).join('\n\n');
    const targetText = openingIncluded
      ? ('【开场白（第 0 楼 · 已定稿且尚未入库，请与本轮一并整理）】\n' + openingText + (coreTargetText ? ('\n\n' + coreTargetText) : ''))
      : coreTargetText;
    const lastAiText = (!arr[targetIdx].is_user) ? mgrStripEdit(arr[targetIdx].mes || '').trim() : '';
    const prevUserText = (startTarget < targetIdx && arr[startTarget]) ? mgrStripEdit(arr[startTarget].mes || '').trim() : '';
    const authorSettings = prevUserText ? extractInputTags(prevUserText, 'setting') : [];
    return { historyText, targetText, floorNum: targetIdx + 1, lastAiText, prevUserText, authorSettings, openingIncluded, openingText };
  }
  function mgrTieredBaseContext(base, lastAiText, prevUserText) {
    const hay = String(lastAiText || '') + '\n' + String(prevUserText || '');
    const activeIds = new Set();
    const pl = playerOf(base);
    if (pl && pl.id) activeIds.add(pl.id);
    try {
      const sc = readStory().scene || {};
      for (const id of (sc.present || [])) if (id) activeIds.add(String(id));
    } catch (e) {}
    const byId = {};
    const allItems = [];
    for (const c of (base.cats || [])) {
      for (const it of (c.items || [])) {
        if (!it || !it.id) continue;
        byId[it.id] = { cat: c.name, item: it };
        if (it.rel) continue;
        allItems.push({ cat: c.name, item: it });
        if (!isItemOn(it)) continue;
        const t = String(it.title || '').trim();
        const hitTitle = t && t !== PLAYER_DEFAULT_NAME && t !== PLAYER_LEGACY_NAME && hay.indexOf(t) >= 0;
        const hitTr = Array.isArray(it.trigger) && it.trigger.some((tr) => { const s = String(tr || '').trim(); return s && hay.indexOf(s) >= 0; });
        if (hitTitle || hitTr) activeIds.add(it.id);
      }
    }
    const seedIds = new Set(activeIds);
    for (const c of (base.cats || [])) {
      for (const it of (c.items || [])) {
        if (!it || !it.rel) continue;
        const a = String((it.rel && it.rel.a) || ''), b = String((it.rel && it.rel.b) || '');
        if (!a || !b) continue;
        const oa = byId[a], ob = byId[b];
        if (seedIds.has(a) && ob && ob.item && !ob.item.rel && !ob.item.lock && isItemOn(ob.item)) activeIds.add(b);
        if (seedIds.has(b) && oa && oa.item && !oa.item.rel && !oa.item.lock && isItemOn(oa.item)) activeIds.add(a);
      }
    }
    const subBase = {
      cats: (base.cats || []).map((c) => ({
        name: c.name,
        items: (c.items || []).filter((it) => {
          if (!it) return false;
          if (!it.rel) return activeIds.has(it.id);
          const ra = String((it.rel && it.rel.a) || ''), rb = String((it.rel && it.rel.b) || '');
          return activeIds.has(ra) && activeIds.has(rb);
        }),
      })),
      rels: Array.isArray(base.rels)
        ? base.rels.filter((r) => r && activeIds.has(String(r.a || '')) && activeIds.has(String(r.b || '')))
        : [],
    };
    const activeText = coreText(subBase, base, undefined, false, true);
    const idxLines = [];
    for (const x of allItems) {
      if (activeIds.has(x.item.id)) continue;
      if (isPlayerItem(x.item)) continue;
      const sub = String(x.item.sub || '').trim();
      const title = String(x.item.title || '').trim();
      if (!title) continue;
      const tr = Array.isArray(x.item.trigger) && x.item.trigger.length ? x.item.trigger.join(',') : '常驻';
      const tags = [];
      if (isCatOff(x.cat)) tags.push('分类已停用（提示词关闭，AI 不要写这类）');
      if (orgLockOf(x.item)) tags.push('禁整');
      if (x.item.lock === true) tags.push('锁定');
      if (x.item.on === false) tags.push('停用');
      const tagTxt = tags.length ? ('｜' + tags.join('｜')) : '';
      idxLines.push('- ' + x.cat + (sub ? ('·' + sub) : '') + '｜' + title + '｜' + tr + tagTxt);
    }
    return {
      activeText: activeText || '（本轮无在场/命中条目）',
      indexText: idxLines.length ? idxLines.join('\n') : '（无其他条目）',
    };
  }
  function mgrUserPrompt(task, floorIdx, baseOverride) {
    const dirOnly = task === 'dir';
    const cfg = mgrCfg();
    const tidy = !dirOnly && cfg.tidyWithFloor === true;
    const writeWorld = dirOnly || cfg.autoWriteWorld !== false;
    const writeStory = !dirOnly && cfg.autoWriteStory !== false;
    const base = baseOverride ? normBase(baseOverride) : normBase(readBase());
    const goals = (readGoals().list || []).filter(goalAlive);
    const dParts = dirOnly ? null : mgrFloorDialogueParts(cfg.rounds, floorIdx);
    const secs = [];
    if (!dirOnly && writeWorld && dParts && dParts.authorSettings && dParts.authorSettings.length) {
      const settingLines = dParts.authorSettings.map((txt, idx) => (idx + 1) + '. ' + txt);
      secs.push(
        '【本轮作者钦定设定（来自用户输入【设定：…】· 最高权威 · 必须入库）】\n'
        + '以下设定无论【AI 正文】是否写透或提及，均须忠实结构化写入 `<world_edit>`（方案 A：不擅自脑补未提细节，缺必填写「不详」，除非作者明示“其余自补”；已有条目用 ~ 只改写明字段，仍须遵守锁定 / 禁整 / 停用分类红线）：\n'
        + settingLines.join('\n')
      );
    }
    if (!dirOnly && !tidy) {
      const matchAi = dParts.lastAiText + (dParts.openingText ? ('\n' + dParts.openingText) : '');
      const tier = mgrTieredBaseContext(base, matchAi, dParts.prevUserText);
      secs.push('【设定库现状 · 在场与本轮相关条目（含玩家块）】\n' + tier.activeText);
      secs.push('【其余设定目录（精简索引；如本轮提及仍可用 ~ 修改）】\n' + tier.indexText);
    } else {
      const cat = orgCatalog(base);
      const fullText = coreText(base, base, undefined, false, true);   // keepPlayerInGod：管理员上下文在上帝模式下也要看到【玩家】块（金钱 / 物品）
      secs.push('【设定库现状 · 全部设定正文（含玩家块）】\n' + (fullText || '（设定库为空）'));
      secs.push(cat.text);
    }
    /* v6.0.0 P4：当前场景 + 最近事件（管理员写 @ 场景 / @ 事件 时要对照，避免漏改 / 重复记） */
    {
      const stM = readStory();
      const scM = stM.scene || {};
      const pNames = storySceneNames(base, scM.present);
      const scBits = [];
      if (scM.time) scBits.push('时间：' + scM.time);
      if (scM.place) scBits.push('地点：' + scM.place);
      if (pNames.length) scBits.push('在场：' + pNames.join('、'));
      if (scM.note) scBits.push('备注：' + scM.note);
      secs.push('【当前场景（@ 场景 行用；只有变化才写，未写的字段保留原值）】\n' + (scBits.length ? scBits.join(' ｜ ') : '（尚未记录）'));
      const idxM = storyBuildIndex(stM);
      const rootsM = storyRootSummaries(stM);
      let lastIntactM = null;
      for (let i = rootsM.length - 1; i >= 0; i--) {
        if (storyIsSumIntact(stM, rootsM[i], idxM)) { lastIntactM = rootsM[i]; break; }
      }
      if (lastIntactM && lastIntactM.text) {
        const lblM = lastIntactM.level === 2 ? ('前情总览' + (lastIntactM.seq || 1)) : ('第' + (lastIntactM.seq || 1) + '卷');
        const rngM = storySumRangeText(lastIntactM);
        const tailM = storySmartClip(String(lastIntactM.text || '').slice(-100), 100);
        secs.push('【上一卷衔接（仅作时间线参考，勿重复记录）】\n[' + lblM + (rngM ? ' · ' + rngM : '') + '] ' + tailM);
      }
      const evsM = (stM.events || []).slice(-12);
      const evTxt = evsM.length
        ? evsM.map((e) => '- ' + (e.floor ? ('第' + e.floor + '楼 ') : '') + '[' + [e.time, e.place].filter(Boolean).join(' · ') + '] ' + String(e.text || '').replace(/\s+/g, ' ')).join('\n')
        : '（尚未记录事件）';
      secs.push('【最近事件（已记录，不要重复记；@ 事件 行用）】\n' + evTxt);
    }
    if (!dirOnly) {
      const planCtx = mgrPlanContextText(base, dParts.lastAiText);
      if (planCtx) secs.push(planCtx);
    }
    /* v5.2.0 优化 3：把玩家币种与账户单独列清楚（新建 / 删除账户要照这里的币种名、账户名写） */
    {
      const plM = playerOf(base);
      if (plM) {
        const extM = normPlayerExt(plM.playerExt || {});
        const mnyM = extM.money;
        const curByIdM = {}; for (const c of mnyM.currencies) curByIdM[c.id] = c;
        const curTxt = mnyM.currencies.map((c) => c.name + '（' + (c.units || []).map((u) => u.name).join('/') + '）').join('、') || '（无）';
        const acctTxt = mnyM.accounts.map((a) => {
          const c = curByIdM[a.cur];
          return a.name + '（' + (c ? c.name + ' ' + fmtMoney(c, a.balance) : '币种缺失') + '）';
        }).join('、') || '（无）';
        secs.push('【' + (readPlayMode() === 'god' ? '主角' : '玩家') + ' · 金钱账户与币种（$ 金钱 行用）】\n币种：' + curTxt + '\n账户：' + acctTxt);
      }
    }
    if (goals.length) {
      const goalLine = (g) => {
        const label = g.cat ? ('分类「' + g.cat + (g.sub ? '·' + g.sub : '') + '」') : '';
        if (g.kind === 'build') {
          const pr = g.cat ? goalProgress(g) : null;
          const bits = ['建设'];
          if (label) bits.push(label);
          if (g.need) bits.push('要新增 ' + g.need + ' 条' + (pr ? ('（已新增 ' + pr.added + ' 条，还差 ' + Math.max(0, g.need - pr.added) + ' 条；原有条目不算进度）') : ''));
          else bits.push('条数不限');
          return '- ' + String(g.text || '') + '（' + bits.join('；') + '）';
        }
        if (g.kind === 'modify') {
          return '- ' + String(g.text || '') + '（修改' + (g.target ? ('：目标条目「' + g.target + '」') : '') + (label ? ('；' + label) : '') + '；改到位后写 ! 或由成功 ~ 自动标记）';
        }
        return '- ' + String(g.text || '') + '（自动判断' + (g.target ? ('：目标条目「' + g.target + '」') : '') + (label ? ('；' + label) : '') + '；自己决定 + 新建或 ~ 改写，满足后写 ! 设定方向｜方向原文｜达成）';
      };
      secs.push('【设定方向 · 跟踪中】\n' + goals.map(goalLine).join('\n'));
    }
    if (dirOnly) {
      secs.push('【最近对话（最近 ' + cfg.rounds + ' 轮）】\n' + (mgrRecentDialogue(cfg.rounds) || '（没有对话）'));
      secs.push('【任务 · 立即执行设定方向】\n只处理【设定方向 · 跟踪中】列出的方向（不要处理最近对话里的其它新信息、不要顺手整理整库）：① 建设类用 + 新建 / ~ 补全，达到目标条数（原有条目不算进度）；② 修改类用 ~ 改写目标条目（只写要改的字段）；③ 自动判断类自己决定 + 新建或 ~ 改写；④ 达成后写 ! 设定方向｜方向原文｜达成。单批最多 ' + MGR_MAX_OPS + ' 行 / ' + MGR_MAX_OPS + ' 条新增；没有可做的就输出空的 <world_edit></world_edit>。只输出一个 <world_edit>…</world_edit> 区块。');
    } else {
      if (dParts.historyText) {
        secs.push('【前情参考（只读 · 仅供理解上下文，严禁从此区重复提取设定/事件/金钱变动）】\n' + dParts.historyText);
      }
      secs.push('【本轮待处理楼层（第 ' + (dParts.floorNum || '?') + ' 楼 · 唯一写入依据）】\n' + (dParts.targetText || '（没有对话）'));
      const tasks = [];
      if (writeWorld) {
        tasks.push('① 按「最高原则 · 最小改动」在 <world_edit>…</world_edit> 里记录本轮新出现 / 新变化 / 新揭示的设定（改已有只用 ~，只写有新信息的字段；有人换装写 ~ 分类｜标题｜衣装:当前穿戴，新揭示 / 变化的习惯或性癖写 ~ 分类｜标题｜习惯:…（或 性癖:…，动物没有性癖），角色或玩家的「当前动作」/ 角色的「内心想法」变了写 ~ 分类｜标题｜当前动作:…（或 内心想法:…）；角色的长期规划有实际推进写 ~ 分类｜标题｜规划进展:已发生的事实（只写正文已发生的事；没发生不写；不得改 长期规划）；玩家正文明确的花钱 / 收钱写 $ 金钱｜已有账户名｜±金额、开户写 $ 金钱｜+ 账户名｜币种｜余额:金额、改名写 $ 金钱｜~ 旧账户名｜改名:新名、销户写 $ 金钱｜- 账户名｜转入:另一同币种账户（余额不为 0 必须转入），物品用 $ 物品）');
        if (tidy) tasks.push('② 顺手整理整库（触发词只留彼此不重叠的最短叫法、补齐明确缺失或错误的关系），没有可整理的就不写');
        else tasks.push('② 本轮只记录本轮新出现 / 新变化 / 新揭示的设定与剧情，不顺手扫描整理无关旧条目（仅对本轮新建或修改的条目补全最短不重叠触发词与明确关系）');
      }
      if (writeStory) {
        tasks.push('③ 在 <story_edit>…</story_edit> 里写剧情变更：场景有变化（时间推进 / 换地点 / 有人加入离场）写 @ 场景｜…（只写变化字段，加入用 在场+:角色名，离场用 在场-:角色名）；本轮正文有影响后续的大事写 @ 事件｜时间｜地点｜事件内容（0–2 条）；没有就不写');
      }
      const fmtHint = (writeWorld && writeStory)
        ? '依次输出 <world_edit>…</world_edit> 和 <story_edit>…</story_edit> 两个区块（空则留空块，不要解释）。'
        : (writeWorld ? '只输出一个 <world_edit>…</world_edit> 区块（空则留空块）。' : '只输出一个 <story_edit>…</story_edit> 区块（空则留空块）。');
      tasks.push('④ 单批最多 ' + MGR_MAX_OPS + ' 行 / ' + MGR_MAX_OPS + ' 条新增，宁缺勿滥；' + fmtHint);
      secs.push('【任务】\n只处理【本轮待处理楼层】：' + tasks.join('；'));
    }
    return secs.join('\n\n');
  }
  function mgrStripFences(raw) {
    let txt = String(raw == null ? '' : raw)
      .replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '')
      .trim();
    const fenceM = txt.match(/^```[a-zA-Z0-9_-]*\s*\n([\s\S]*?)\n```$/);
    if (fenceM) txt = String(fenceM[1] || '').trim();
    return txt;
  }
  function mgrExtractSections(raw) {
    const txt = mgrStripFences(raw);
    if (!txt) return null;
    const wm = txt.match(/<world_edit\b[^>]*>([\s\S]*?)<\/world_edit>/i);
    const sm = txt.match(/<(?:story_edit|剧情编辑)\b[^>]*>([\s\S]*?)<\/(?:story_edit|剧情编辑)>/i);
    let worldBody = wm ? String(wm[1] || '') : null;
    let storyBody = sm ? String(sm[1] || '') : null;
    if (worldBody == null && storyBody == null) {
      const we = weExtract(txt);
      if (we != null) worldBody = we;
    }
    if (worldBody != null) {
      /* 向下兼容：若模型把 @ 行写进了 <world_edit> 内，照常分流进 storyBody */
      const wKeep = [];
      const sExtra = [];
      for (const ln of worldBody.split(/\r?\n/)) {
        if (isAtLine(ln)) sExtra.push(ln);
        else wKeep.push(ln);
      }
      if (sExtra.length) {
        worldBody = wKeep.join('\n');
        storyBody = [storyBody || '', sExtra.join('\n')].filter(Boolean).join('\n');
      }
    }
    if (worldBody == null && storyBody == null) {
      /* 兜底：模型没写标签，但整段就是若干行协议 */
      const lines = txt.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (lines.length && lines.every((l) => /^[+\-~＝=＃#？?！!＋－～$＄@＠]/.test(l))) {
        const wLines = [], sLines = [];
        for (const l of lines) { if (isAtLine(l)) sLines.push(l); else wLines.push(l); }
        worldBody = wLines.join('\n');
        storyBody = sLines.join('\n');
      } else {
        return null;
      }
    }
    return { worldBody: worldBody == null ? '' : worldBody, storyBody: storyBody == null ? '' : storyBody };
  }
  function mgrExtractBody(raw) {
    const sec = mgrExtractSections(raw);
    if (!sec) return null;
    return [sec.worldBody, sec.storyBody].map((x) => String(x || '').trim()).filter(Boolean).join('\n');
  }
  function mgrLastAiIdx() {
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    for (let i = arr.length - 1; i >= 0; i--) if (arr[i] && !arr[i].is_user) return i;
    return -1;
  }
  function mgrRecordSkips(r, msg, idx) {
    const tag = msg ? fbFloorTag(msg, idx) : { floor: '', mkey: '' };
    for (const s of (r && r.skip ? r.skip : [])) {
      try {
        const fb = readFb();
        const dup = fb.items.some((x) => x && x.state === 'open' && x.title === '未生效的记录' && String(x.raw || '') === String(s.raw || ''));
        if (dup) continue;
        fb.items.push(fbNewItem({
          kind: '挡', cat: '', title: '未生效的记录', raw: String(s.raw || ''),
          problem: String(s.why || '') + ' ｜ 原文：' + String(s.raw || '').slice(0, 120), at: chatLen(),
          floor: tag.floor, mkey: tag.mkey,
        }));
        writeFb({ v: 1, at: fb.at, runs: fb.runs, items: fb.items });
      } catch (e) {}
    }
  }
  /* 副 API 管理员同样要尊重「禁止整理」(orgLock)：勾了禁整的条目不能改 / 删 / 加同名，
   * 关系端点含禁整的也不能加删（返回原因即拦下；找不到条目则放行给 weApply 自己报错）。 */
  function mgrOrgLockBlock(base, op) {
    if (!op) return '';
    const sym = op.sym;
    const p = op.parts || [];
    try {
      if (sym === '~' || sym === '-' || sym === '+') {
        const rc = weResolveCat(p[0]);
        if (!rc || !rc.cat) return '';
        const t = String(p[1] || '').trim();
        if (!t) return '';
        const sub = weCatExplicitSub(p[0]) ? rc.sub : '';
        const loc = weLocateItem(base, rc.cat, t, sub);
        if (loc && loc.ok && loc.item) {
          if (loc.item.orgLock === true) {
            return '「' + String(loc.item.title || t) + '」标了「禁止整理」（禁整），副 API 管理员不改它';
          }
          if (sym === '-' && rc.cat === '地理环境') {
            const cObj = (base.cats || []).find((x) => x.name === '地理环境');
            const queue = [loc.item];
            const seen = new Set([loc.item.id]);
            while (queue.length) {
              const cur = queue.shift();
              for (const x of ((cObj && cObj.items) || [])) {
                if (x && x.parent === cur.id && !seen.has(x.id)) {
                  if (x.orgLock === true) {
                    return '子地理「' + String(x.title || '') + '」标了「禁止整理」（禁整），副 API 管理员不可连带删除';
                  }
                  seen.add(x.id);
                  queue.push(x);
                }
              }
            }
          }
        }
      } else if (sym === '=') {
        const aTok = String(p[0] || '').trim();
        const bTok = String(p[1] || '').trim();
        const bToks = /[,，、]/.test(bTok) ? bTok.split(/[,，、]/).map((x) => x.trim()).filter(Boolean) : [bTok];
        for (const tok of [aTok].concat(bToks)) {
          if (!tok) continue;
          const h = weRelResolve(base, tok);
          if (h && h.ok && h.item && (h.item.orgLock === true || h.item.lock === true)) {
            return '「' + String(h.item.title || tok) + '」标了「' + (h.item.orgLock === true ? '禁止整理' : '锁定') + '」，副 API 管理员不动与它相关的关系';
          }
        }
      }
    } catch (e) {}
    return '';
  }

  /* 对某条 AI 楼层跑一次副 API 管理。manual=true 忽略「已管理过」（强制重跑本层）。 */
  async function mgrRunFloor(idx, opts) {
    opts = opts || {};
    const manual = !!opts.manual;
    if (!mgrIsSub()) { if (manual) toast('warning', '当前是「主 API 写入」模式；切到副 API 接管后才用管理员。'); return { ok: false, why: 'not_sub' }; }
    if (orgBusy) { if (manual) toast('info', '正在整理，稍等…'); else mgrEnqueueFloor(idx); return { ok: false, why: 'busy' }; }
    if (typeof maintBusy !== 'undefined' && maintBusy) { if (manual) toast('info', '正在整库维护，稍等…'); else mgrEnqueueFloor(idx); return { ok: false, why: 'busy' }; }
    if (mgrBusy) { if (manual) toast('info', '正在管理，稍等…'); else mgrEnqueueFloor(idx); return { ok: false, why: 'busy' }; }
    if (isLegacyChat()) { if (manual) toast('warning', '旧结构（只读）不参与副 API 管理。'); return { ok: false, why: 'legacy' }; }
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    if (!Array.isArray(arr) || !arr.length) return { ok: false, why: 'empty_chat' };
    const id = (idx == null) ? mgrLastAiIdx() : Number(idx);
    if (!(id >= 0 && id < arr.length) || !arr[id] || arr[id].is_user) {
      if (manual) toast('info', '还没有可管理的 AI 回复。');
      return { ok: false, why: 'no_ai' };
    }
    const msg = arr[id];
    const key = weKey(msg);
    mgrBusy = true;
    mgrRunning = { floor: id + 1, at: Date.now() };
    try { if (panelRoot()) rerender(); } catch (e) {}
    const chatKey0 = orgChatKey();
    const metaRef0 = meta();
    const modeEpoch0 = mgrModeEpoch;
    try {
      const cfgRun = mgrCfg();
      if (!manual && cfgRun.skipOpeningFloor !== false && mgrIsOpeningOnly(arr, id)) {
        log('[副API管理] 第 0 楼为开场白且尚未开局，跳过自动整理');
        return { ok: true, skipped: true, why: 'opening_floor' };
      }
      const writeWorld = cfgRun.autoWriteWorld !== false;
      const writeStory = cfgRun.autoWriteStory !== false;
      if (!writeWorld && !writeStory) {
        if (manual) toast('info', '自动写设定与自动写剧情均已关闭。');
        return { ok: true, skipped: true, why: 'both_off' };
      }
      const o0 = readOps();
      if (!o0.basis) { o0.basis = { base: normBase(readBase()), at: Date.now(), n: chatLen() }; o0.patches = {}; o0.dirPatches = {}; writeOps(o0); }
      let forcedBase = null;
      if (o0.patches[key] && !opts.force) return { ok: true, skipped: true, why: 'already' };
      if (o0.patches[key] && opts.force) {
        const oSim = JSON.parse(JSON.stringify(o0));
        delete oSim.patches[key];
        const stPre = weRebuild(id, oSim) || { base: normBase(JSON.parse(JSON.stringify(readBase()))) };
        let baseNext = stPre.base;
        const dBatches0 = (oSim.dirPatches && Array.isArray(oSim.dirPatches[key])) ? oSim.dirPatches[key] : [];
        if (dBatches0.length) {
          baseNext = normBase(JSON.parse(JSON.stringify(baseNext)));
          weApplyDirBatches(baseNext, dBatches0);
        }
        forcedBase = baseNext;
      }
      if (o0.basis && !forcedBase) weAdoptExternal(o0, id);
      const baseSig0 = readBaseStableSig();
      const sceneAt0 = Number((readStory().scene || {}).at) || 0;
      let rawTxt = await orgCallModel(mgrSystemPrompt(), mgrUserPrompt('floor', id, forcedBase || null));
      if (!mgrIsSub() || mgrModeEpoch !== modeEpoch0) { log('[副API管理] 模式已切换，丢弃本次结果'); return { ok: false, why: 'mode_changed' }; }
      if (!mgrSameChat(chatKey0, metaRef0)) { log('[副API管理] 聊天已切换，丢弃本次结果'); return { ok: false, why: 'chat_changed' }; }
      arr = []; try { arr = ctx().chat || []; } catch (e) { arr = []; }
      if (!arr[id] || weKey(arr[id]) !== key) { log('[副API管理] 楼层内容已变，丢弃本次结果'); return { ok: false, why: 'floor_changed' }; }
      let sections = mgrExtractSections(rawTxt);
      if (!sections && cfgRun.retryOnBadFormat !== false && String(rawTxt || '').trim()) {
        try {
          const retrySys = '你是格式修正助手。只把输入内容整理为 <world_edit>…</world_edit> 和 <story_edit>…</story_edit> 两个区块（不要解释、不要输出区块外文字；没有则留空块）。';
          const retryUsr = '请严格按 <world_edit>…</world_edit>（设定变更）与 <story_edit>…</story_edit>（@ 场景 / @ 事件）格式重新输出以下内容：\n' + String(rawTxt).slice(0, 1200);
          rawTxt = await orgCallModel(retrySys, retryUsr);
          if (!mgrIsSub() || mgrModeEpoch !== modeEpoch0) return { ok: false, why: 'mode_changed' };
          if (!mgrSameChat(chatKey0, metaRef0)) return { ok: false, why: 'chat_changed' };
          arr = []; try { arr = ctx().chat || []; } catch (e) { arr = []; }
          if (!arr[id] || weKey(arr[id]) !== key) { log('[副API管理] 重试期间楼层内容已变，丢弃本次结果'); return { ok: false, why: 'floor_changed' }; }
          sections = mgrExtractSections(rawTxt);
        } catch (e) {}
      }
      const o = readOps();
      if (!o.basis) { o.basis = { base: normBase(readBase()), at: Date.now(), n: chatLen() }; o.patches = {}; o.dirPatches = {}; }
      if (!sections) {
        const err = '返回里没有 <world_edit> / <story_edit> 区块（' + String(rawTxt || '').slice(0, 80).replace(/\s+/g, ' ') + '）';
        o.mgrLast = { floor: id + 1, at: Date.now(), n: 0, worldN: 0, storyN: 0, sceneCh: false, evN: 0, skipN: 0, raw: 0, model: orgModelLabel(), err, briefs: [], skips: [] };
        writeOps(o);
        syncFabErrBadge();
        log('[副API管理] 失败：' + err);
        if (manual) toast('warning', '副 API 管理失败：' + err);
        return { ok: false, why: err };
      }
      const curBaseNow = normBase(readBase());
      const baseEditedWhileWaiting = readBaseStableSig() !== baseSig0;
      const sceneEditedWhileWaiting = (Number((readStory().scene || {}).at) || 0) !== sceneAt0;
      const st = forcedBase ? { base: forcedBase } : (weRebuild(id, o) || { base: normBase(JSON.parse(JSON.stringify(curBaseNow))) });
      /* v5.3.4：同一层重跑 → 先清掉这层上次留下的反馈 */
      fbDropFloorKeys([key]);
      /* v6.0.0 P4 / v6.10.0：同层重跑在拿到有效返回后才清掉上次记的事件与场景日志（失败无损） */
      if (!sceneEditedWhileWaiting) {
        try { storyDropFloorKeys([key]); } catch (e) {}
      }
      const ops = [];
      const atLines = [];
      if (writeWorld) {
        for (const ln of String(sections.worldBody || '').split(/\r?\n/)) {
          const one = weParseLine(ln);
          if (one) ops.push(one);
          else if (writeStory && isAtLine(ln)) atLines.push(ln);
        }
      }
      if (writeStory) {
        for (const ln of String(sections.storyBody || '').split(/\r?\n/)) {
          if (isAtLine(ln)) atLines.push(ln);
        }
      }
      const work = baseEditedWhileWaiting
        ? normBase(JSON.parse(JSON.stringify(curBaseNow)))
        : normBase(JSON.parse(JSON.stringify(forcedBase || st.base)));
      if (baseEditedWhileWaiting) log('[副API管理] 等待期间检测到手动编辑，基于最新设定增量合并');
      const preSkip = [];
      const allowedOps = [];
      for (const op of ops) {
        const why = mgrOrgLockBlock(work, op);
        if (why) { preSkip.push({ raw: op.raw, why }); continue; }
        allowedOps.push(op);
      }
      const r = allowedOps.length
        ? weApply(allowedOps, { allowAdd: true, manual: true, base: work, dry: true, layerKey: key, floor: id + 1, fbMkey: key, maxOps: MGR_MAX_OPS, maxNew: MGR_MAX_OPS })
        : { done: [], skip: [], changed: false };
      /* v6.0.0 P4 / v6.8.0：@ 场景 / @ 事件（存在 sjda_story，不进 base / 不进 patches） */
      const storySkips = [];
      let storyN = 0;
      let evN = 0;
      let sceneCh = false;
      {
        for (const ln of atLines) {
          const pp = storyAtParse(ln);
          if (!pp) {
            storySkips.push({ raw: ln, why: '不认识的 @ 行（只认 @ 场景 / @ 事件）' });
            continue;
          }
          if (pp.kind === 'scene' && sceneEditedWhileWaiting) {
            storySkips.push({ raw: ln, why: '等待期间已手动修改当前场景，跳过自动覆盖' });
            continue;
          }
          if (pp.kind === 'event' && evN >= 2) { storySkips.push({ raw: ln, why: '每轮最多记 2 条 @ 事件（超出已忽略）' }); continue; }
          let res;
          try { res = storyApplyAt(work, ln, { floor: String(id + 1), mkey: key }); } catch (e) { res = { applied: false, why: String((e && e.message) || e) }; }
          if (!res.applied) { storySkips.push({ raw: ln, why: res.why || '未应用' }); continue; }
          storyN++;
          if (pp.kind === 'scene') sceneCh = true;
          if (pp.kind === 'event') {
            evN++;
            try {
              const stTmp = readStory();
              const evLast = stTmp.events[stTmp.events.length - 1];
              let ch = false;
              if (evLast && !evLast.time && stTmp.scene.time) { evLast.time = stTmp.scene.time; ch = true; }
              if (evLast && !evLast.place && stTmp.scene.place) { evLast.place = stTmp.scene.place; ch = true; }
              if (ch) writeStory(stTmp);
            } catch (e) {}
          }
          for (const w of (res.warns || [])) storySkips.push({ raw: ln, why: w });
        }
      }
      for (const s of preSkip) r.skip.push(s);
      for (const s of storySkips) r.skip.push(s);
      const worldN = r.done.length;
      const nDone = worldN + storyN, nSkip = r.skip.length;
      const lines = r.done.map((x) => x.raw).filter(Boolean);
      const idxs = r.done.map((x) => x.idx);
      if (r.changed || forcedBase) weCommit({ base: work });
      if ((ops.length && lines.length) || storyN) {
        o.patches[key] = { fp: weFp(msg, id), lines, idxs, at: Date.now(), src: 'sub', cap: MGR_MAX_OPS, model: orgModelLabel(), ...(forcedBase ? { dirsFirst: true } : {}), ...(!writeWorld ? { worldOff: true } : {}) };
      } else {
        o.patches[key] = { fp: weFp(msg, id), lines: [], idxs: [], at: Date.now(), src: 'sub', noop: true, cap: MGR_MAX_OPS, model: orgModelLabel(), ...(!writeWorld ? { worldOff: true } : {}) };
      }
      const briefs = [];
      for (const x of r.done) { const b = weFormatOpLabel(x.raw, x.title, x.updated).brief; if (b && briefs.indexOf(b) < 0) briefs.push(String(b).slice(0, 80)); }
      if (sceneCh) briefs.push('@ 场景已更新');
      if (evN) briefs.push('@ 事件 ' + evN + ' 条');
      const skipBriefs = r.skip.slice(0, 6).map((x) => String(x.why || x.raw || '').slice(0, 120));
      o.last = { mesId: id, key: key, fp: weFp(msg, id), snap: '', at: Date.now(), n: nDone, skipN: nSkip, raw: ops.length, patched: lines.length, lines, src: 'sub' };
      if (id === 0) o.openingDoneKey = key;
      o.mgrLast = {
        floor: id + 1, at: Date.now(), n: nDone, worldN, storyN, sceneCh, evN, skipN: nSkip,
        raw: ops.length, model: orgModelLabel(), err: '',
        briefs: briefs.slice(0, 8), skips: skipBriefs,
      };
      try { weCompactOps(o, arr); } catch (e) {}
      writeOps(o);
      syncFabErrBadge();
      mgrRecordSkips(r, msg, id);
      try {
        if (ops.length || r.changed || storyN || nSkip) {
          diagPush({ k: 'r', f: id + 1, n: ops.length, ok: nDone, sk: nSkip, ch: (r.changed || storyN) ? 1 : 0, rb: (st && st.used) ? 1 : 0,
            d: briefs.slice(0, 6),
            s: r.skip.slice(0, 6).map((x) => ({ r: String(x.raw || '').slice(0, 90), w: String(x.why || '').slice(0, 140) })) });
        }
      } catch (e2) {}
      if (r.changed || storyN) {
        try { inject(); } catch (e) {}
        try { rerender(); } catch (e) {}
        log('[副API管理] 第 ' + (id + 1) + ' 楼：生效 ' + nDone + ' 条（设定 ' + worldN + ' · 剧情 ' + storyN + '）· 跳过 ' + nSkip + ' 条');
        if (manual) toast('success', '副 API 管理完成：生效 ' + nDone + ' 条' + (nSkip ? ('，跳过 ' + nSkip + ' 条（反馈页可查）') : ''));
      } else {
        log('[副API管理] 第 ' + (id + 1) + ' 楼：没有改动' + (nSkip ? ('（跳过 ' + nSkip + ' 条）') : ''));
        if (manual) toast('info', '副 API 管理完成：没有需要改动的地方' + (nSkip ? ('（跳过 ' + nSkip + ' 条）') : '') + '。');
      }
      try { storyMaybeAutoSummary(); } catch (e) {}
      return { ok: true, applied: !!(r.changed || storyN), done: nDone, worldN, storyN, sceneCh, evN, skipped: nSkip, story: storyN, lines };
    } catch (e) {
      if (!mgrSameChat(chatKey0, metaRef0)) return { ok: false, why: 'chat_changed' };
      const msgErr = String((e && e.message) || e).slice(0, 180);
      try {
        const oe = readOps();
        oe.mgrLast = { floor: id + 1, at: Date.now(), n: 0, worldN: 0, storyN: 0, sceneCh: false, evN: 0, skipN: 0, raw: 0, model: orgModelLabel(), err: msgErr, briefs: [], skips: [] };
        writeOps(oe);
        syncFabErrBadge();
      } catch (e2) {}
      warn('[副API管理] 失败：' + msgErr);
      if (manual) toast('warning', '副 API 管理失败：' + msgErr);
      return { ok: false, why: msgErr };
    } finally {
      mgrBusy = false;
      mgrRunning = null;
      try { if (panelRoot()) rerender(); } catch (e) {}
      mgrDrainQueue();
    }
  }
  /* v5.2.0 优化 4：「设定方向 · 立即执行」—— 用户拍板（设定方向走副 API 会晚一轮）。
   * 副模式下手动让管理员只执行跟踪中的方向（不记录最近对话 / 不顺手整理整库），立刻建/改设定。
   * 结果挂到锚点（最近一条 AI 楼层）的 dirPatches[key] 批次里，重放时紧跟该楼层补丁之后；
   * 推进基线 / 撤销 / 重跑本层时按同构规则一起处理（见 weRebuild / mgrRunFloor / weMarkBasis）。 */
  async function mgrRunDirections() {
    if (!mgrIsSub()) { toast('warning', '当前是「主 API 写入」模式：设定方向由主 AI 在下一轮按 <setting_goal> 执行；切到副 API 接管后可立即执行。'); return { ok: false, why: 'not_sub' }; }
    if (orgBusy) { toast('info', '正在整理，稍等…'); return { ok: false, why: 'busy' }; }
    if (typeof maintBusy !== 'undefined' && maintBusy) { toast('info', '正在整库维护，稍等…'); return { ok: false, why: 'busy' }; }
    if (mgrBusy) { toast('info', '管理员正在忙，稍等…'); return { ok: false, why: 'busy' }; }
    if (isLegacyChat()) { toast('warning', '旧结构（只读）不参与副 API 管理。'); return { ok: false, why: 'legacy' }; }
    const goals0 = readGoals().list.filter(goalAlive);
    if (!goals0.length) { toast('info', '没有跟踪中的设定方向。'); return { ok: false, why: 'no_goals' }; }
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    const anchorIdx = mgrLastAiIdx();
    const anchorMsg = (anchorIdx >= 0 && arr[anchorIdx]) ? arr[anchorIdx] : null;
    const anchorKey = anchorMsg ? weKey(anchorMsg) : '';
    mgrBusy = true;
    const chatKey0 = orgChatKey();
    const metaRef0 = meta();
    const modeEpoch0 = mgrModeEpoch;
    try {
      const o0 = readOps();
      if (!o0.basis) { o0.basis = { base: normBase(readBase()), at: Date.now(), n: chatLen() }; o0.patches = {}; o0.dirPatches = {}; writeOps(o0); }
      if (o0.basis) weAdoptExternal(o0, chatLen());   // 整库重放（含已有 dirPatches）对齐；不一致就以当前设定为新基线
      const rawTxt = await orgCallModel(mgrSystemPrompt('dir'), mgrUserPrompt('dir'));
      if (!mgrIsSub() || mgrModeEpoch !== modeEpoch0) { log('[副API管理·方向] 模式已切换，丢弃本次结果'); return { ok: false, why: 'mode_changed' }; }
      if (chatKey0 && orgChatKey() !== chatKey0) { log('[副API管理·方向] 聊天已切换，丢弃本次结果'); return { ok: false, why: 'chat_changed' }; }
      arr = []; try { arr = ctx().chat || []; } catch (e) { arr = []; }
      if (anchorKey) {
        const curAnchor = (anchorIdx >= 0 && arr[anchorIdx]) ? arr[anchorIdx] : null;
        if (!curAnchor || weKey(curAnchor) !== anchorKey) { log('[副API管理·方向] 锚点楼层内容已变，丢弃本次结果'); return { ok: false, why: 'floor_changed' }; }
      }
      const o = readOps();
      /* 等待期间若设定被手动改动（基线与当前不一致）→ 丢弃结果，避免覆盖用户手改 */
      if (o.basis) {
        const stChk = weRebuild(chatLen(), o);
        let curBaseSig = ''; try { curBaseSig = readBaseStableSig(); } catch (e) { curBaseSig = ''; }
        if (!stChk || !curBaseSig || weStable(stChk.base) !== curBaseSig) {
          const err0 = '设定在等待期间被修改，已丢弃本次方向执行结果';
          o.dirLast = { at: Date.now(), n: 0, skipN: 0, raw: 0, model: orgModelLabel(), err: err0 };
          writeOps(o);
          log('[副API管理·方向] ' + err0);
          try { rerender(); } catch (e) {}
          toast('warning', err0);
          return { ok: false, why: 'changed' };
        }
      }
      const body = mgrExtractBody(rawTxt);
      if (body == null) {
        const err = '返回里没有 <world_edit> 区块（' + String(rawTxt || '').slice(0, 80).replace(/\s+/g, ' ') + '）';
        o.dirLast = { at: Date.now(), n: 0, skipN: 0, raw: 0, model: orgModelLabel(), err };
        writeOps(o);
        log('[副API管理·方向] 失败：' + err);
        toast('warning', '设定方向执行失败：' + err);
        try { rerender(); } catch (e) {}
        return { ok: false, why: err };
      }
      const ops = [];
      for (const ln of String(body || '').split(/\r?\n/)) { const one = weParseLine(ln); if (one) ops.push(one); }
      const work = normBase(JSON.parse(JSON.stringify(readBase())));
      const preSkip = [];
      const allowedOps = [];
      for (const op of ops) {
        const why = mgrOrgLockBlock(work, op);
        if (why) { preSkip.push({ raw: op.raw, why }); continue; }
        allowedOps.push(op);
      }
      const seq = anchorKey ? (((o.dirPatches && Array.isArray(o.dirPatches[anchorKey])) ? o.dirPatches[anchorKey].length : 0) + 1) : 0;
      const layerKey = anchorKey ? ('dir|' + anchorKey + '|' + seq) : 'dir';
      const r = allowedOps.length
        ? weApply(allowedOps, { allowAdd: true, manual: true, base: work, dry: true, layerKey: layerKey, floor: anchorIdx >= 0 ? anchorIdx + 1 : '', fbMkey: anchorKey, maxOps: MGR_MAX_OPS, maxNew: MGR_MAX_OPS })
        : { done: [], skip: [], changed: false };
      for (const s of preSkip) r.skip.push(s);
      const nDone = r.done.length, nSkip = r.skip.length;
      const lines = r.done.map((x) => x.raw).filter(Boolean);
      const idxs = r.done.map((x) => x.idx);
      const modelLbl = orgModelLabel();
      if (r.changed) {
        weCommit({ base: work });
        if (anchorKey && lines.length) {
          const batch = { lines, idxs, layerKey, at: Date.now(), src: 'sub', cap: MGR_MAX_OPS, model: modelLbl };
          o.dirPatches = o.dirPatches || {};
          o.dirPatches[anchorKey] = (Array.isArray(o.dirPatches[anchorKey]) ? o.dirPatches[anchorKey] : []).concat([batch]);
        } else if (!anchorKey) {
          /* 没有任何 AI 楼层可挂载：直接把结果定为新基线（从下一楼起按它重放） */
          o.basis = { base: normBase(JSON.parse(JSON.stringify(work))), at: Date.now(), n: chatLen() };
          o.patches = {};
          o.dirPatches = {};
        }
      }
      o.dirLast = { at: Date.now(), floor: anchorIdx >= 0 ? anchorIdx + 1 : 0, n: nDone, skipN: nSkip, raw: ops.length, model: modelLbl, err: '' };
      writeOps(o);
      mgrRecordSkips(r, anchorMsg, anchorIdx);
      try {
        if (ops.length || r.changed || nSkip) {
          const briefs = [];
          for (const x of r.done) { const b = weFormatOpLabel(x.raw, x.title, x.updated).brief; if (b && briefs.indexOf(b) < 0) briefs.push(b); }
          diagPush({ k: 'r', f: anchorIdx >= 0 ? anchorIdx + 1 : 0, n: ops.length, ok: nDone, sk: nSkip, ch: r.changed ? 1 : 0, rb: 0,
            d: briefs.slice(0, 6).map((x) => String(x).slice(0, 80)),
            s: r.skip.slice(0, 6).map((x) => ({ r: String(x.raw || '').slice(0, 90), w: String(x.why || '').slice(0, 140) })) });
        }
      } catch (e2) {}
      try { inject(); } catch (e) {}
      try { rerender(); } catch (e) {}
      if (r.changed) {
        log('[副API管理·方向] 立即执行：生效 ' + nDone + ' 条 · 跳过 ' + nSkip + ' 条');
        toast('success', '设定方向执行完成：生效 ' + nDone + ' 条' + (nSkip ? ('，跳过 ' + nSkip + ' 条（反馈页可查）') : ''));
      } else {
        log('[副API管理·方向] 立即执行：没有可执行的改动' + (nSkip ? ('（跳过 ' + nSkip + ' 条）') : ''));
        toast('info', '设定方向执行完成：没有可执行的改动' + (nSkip ? ('（跳过 ' + nSkip + ' 条）') : '') + '。');
      }
      return { ok: true, applied: !!r.changed, done: nDone, skipped: nSkip, lines };
    } catch (e) {
      if (!mgrSameChat(chatKey0, metaRef0)) return { ok: false, why: 'chat_changed' };
      const msgErr = String((e && e.message) || e).slice(0, 180);
      try {
        const oe = readOps();
        oe.dirLast = { at: Date.now(), n: 0, skipN: 0, raw: 0, model: orgModelLabel(), err: msgErr };
        writeOps(oe);
        try { rerender(); } catch (e2) {}
      } catch (e2) {}
      warn('[副API管理·方向] 失败：' + msgErr);
      toast('warning', '设定方向执行失败：' + msgErr);
      return { ok: false, why: msgErr };
    } finally {
      mgrBusy = false;
      mgrDrainQueue();
    }
  }
  function mgrAfterMessage(opts) {
    if (!mgrIsSub()) return;
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    const id = (opts && opts.idx != null) ? Number(opts.idx) : mgrLastAiIdx();
    const valid = (id >= 0 && id < arr.length && arr[id] && !arr[id].is_user);
    const curKey = valid ? weKey(arr[id]) : '';
    const isBusy = mgrBusy || orgBusy || (typeof maintBusy !== 'undefined' && maintBusy);
    if (isBusy) {
      if (valid) mgrEnqueueFloor(id);
      return;
    }
    if (mgrTimer) {
      if (mgrTimerFloorKey && curKey && mgrTimerFloorKey !== curKey && mgrTimerFloorIdx >= 0) {
        if (valid) mgrEnqueueFloor(id);
        return;
      }
      clearTimeout(mgrTimer);
      mgrTimer = null;
    }
    mgrTimerFloorIdx = valid ? id : -1;
    mgrTimerFloorKey = curKey;
    const waitMs = (opts && Number.isFinite(Number(opts.delayMs)) && Number(opts.delayMs) >= 0) ? Number(opts.delayMs) : MGR_DELAY_MS;
    const chatKey0 = orgChatKey();
    mgrTimer = setTimeout(() => {
      const targetIdx = mgrTimerFloorIdx;
      mgrTimer = null;
      mgrTimerFloorIdx = -1;
      mgrTimerFloorKey = '';
      try {
        if (!mgrIsSub()) return;
        if (chatKey0 && orgChatKey() !== chatKey0) return;
        mgrRunFloor(targetIdx >= 0 ? targetIdx : null, { manual: false });
      } catch (e) {}
    }, waitMs);
  }
  function mgrUndoFloor(idx) {
    const id = (idx == null) ? mgrLastAiIdx() : Number(idx);
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    if (!(id >= 0 && id < arr.length) || !arr[id]) return { ok: false, why: 'no_ai' };
    const o = readOps();
    const key = weKey(arr[id]);
    const hasStory = (() => {
      try {
        const stU = readStory();
        return (stU.events || []).some((e) => e && String(e.mkey || '') === key)
          || (stU.sceneLog || []).some((x) => x && String(x.mkey || '') === key);
      } catch (e) { return false; }
    })();
    if (!o.patches[key] && !hasStory && !(id === 0 && o.openingDoneKey === key)) return { ok: false, why: 'no_patch' };
    const w = hostWin();
    if (w && typeof w.confirm === 'function' && !w.confirm('撤销第 ' + (id + 1) + ' 楼的副 API 管理结果？（回到本层之前的设定）')) return { ok: false, why: 'cancelled' };
    if (o.patches[key]) delete o.patches[key];
    if (o.dirPatches && o.dirPatches[key]) delete o.dirPatches[key];
    if (id === 0 && o.openingDoneKey === key) delete o.openingDoneKey;
    const st = weRebuild(chatLen(), o);
    if (st) { WE_AI_WRITING = true; try { writeBase(st.base); } finally { WE_AI_WRITING = false; } }
    try { fbDropFloorKeys([key]); } catch (e) {}
    try { storyDropFloorKeys([key]); } catch (e) {}
    if (o.mgrLast && Number(o.mgrLast.floor) === id + 1) o.mgrLast = Object.assign({}, o.mgrLast, { n: 0, worldN: 0, storyN: 0, sceneCh: false, evN: 0, skipN: 0, undo: true, at: Date.now() });
    writeOps(o);
    try { inject(); } catch (e) {}
    try { rerender(); } catch (e) {}
    return { ok: true };
  }

  /* 独立「配置」页（用户 22:25 拍板：不与设置抽屉混在一起）：
   *   设定维护模式（主 API 写入 / 副 API 接管）+ 副 API 模型 / 破限 / 旧版自动整理 / 最近记录。 */
  function cfgPageHtml() {
    const cfg = mgrCfg();
    const sub = cfg.mode === 'sub';
    const o = readOps();
    const ml = o.mgrLast || null;
    let statusHtml = '';
    if (sub) {
      statusHtml = ml
        ? '<div class="sjda-formhint sjda-mgrlast" data-sjda-mgrlast="1">最近一次管理：' + (ml.floor ? ('第 ' + ml.floor + ' 楼 · ') : '') + esc(agoText(ml.at))
          + (ml.err ? (' · <b class="sjda-direrr">失败：' + esc(String(ml.err).slice(0, 100)) + '</b>') : (' · 生效 ' + (ml.n || 0) + ' 条' + (ml.skipN ? (' · 跳过 ' + ml.skipN + ' 条（反馈页可查）') : '') + (ml.undo ? ' · 已撤销本层' : '')))
          + (ml.model ? (' · ' + esc(String(ml.model))) : '') + '</div>'
        : '<div class="sjda-formhint sjda-mgrlast" data-sjda-mgrlast="1">还没有管理记录。</div>';
    }
    return '<div class="sjda-cfgpage" data-sjda-cfgpage="1">'
      + '<div class="sjda-cfgcard">'
      + '<div class="sjda-sheetnote sjda-cfgnote">设定维护方式（全局设置，不随设定导出）。'
      + '<b>主 API 写入</b> = 沿用现状：主 AI 在正文末尾输出 &lt;world_edit&gt;。'
      + '<b>副 API 接管</b> = 主 AI 只写正文，每轮回复落定后由副 API 管理员按双分区协议（&lt;world_edit&gt; + &lt;story_edit&gt;）自动记录设定变更与剧情场景 / 事件（单批最多 ' + MGR_MAX_OPS + ' 行，默认只做增量记录，整库整理交给「整库维护」，也可在下方开启每轮顺手整理）；人物的「长期规划」由你填写，管理员只在正文明确发生推进时更新「规划进展」（只记已发生，不改长期规划）。</div>'
      + '<div class="sjda-field" data-sjda-mgrbox="1"><label class="sjda-flabel">设定维护模式</label>'
      + '<label class="sjda-mgrpick"><input type="radio" name="sjda-mgrmode" data-sjda-mgrmode="1" value="main"' + (!sub ? ' checked' : '') + '><span><b>主 API 写入（现状）</b>：主 AI 在正文末尾写 &lt;world_edit&gt;；规则 01/02/03 为写入协议版。</span></label>'
      + '<label class="sjda-mgrpick"><input type="radio" name="sjda-mgrmode" data-sjda-mgrmode="1" value="sub"' + (sub ? ' checked' : '') + '><span><b>副 API 接管（每轮自动）</b>：主 AI 只写正文（不注入 &lt;world_edit_rule&gt; / 设定方向 / 玩家维护提示）；每轮 AI 回复落定后管理员自动增量记录设定与剧情；删楼 / 编辑 / swipe 自动回退本层改动与场景。</span></label>'
      + (sub
        ? (() => {
            return '<div class="sjda-frow">'
              + '<span class="sjda-formhint">最近对话轮数</span><input class="sjda-input" type="number" min="1" max="' + MGR_MAX_ROUNDS + '" data-sjda-mgrrounds="1" value="' + cfg.rounds + '" style="width:84px;flex:0 0 auto;margin-bottom:0">'
              + '<span class="sjda-formhint">（前情参考与本轮待处理楼层硬隔离）</span></div>'
              + '<div class="sjda-mgrchecks">'
              + '<label class="sjda-mgrpick"><input type="checkbox" data-sjda-mgrworld="1"' + (cfg.autoWriteWorld !== false ? ' checked' : '') + '><span>自动写设定（&lt;world_edit&gt;）</span></label>'
              + '<label class="sjda-mgrpick"><input type="checkbox" data-sjda-mgrstory="1"' + (cfg.autoWriteStory !== false ? ' checked' : '') + '><span>自动写剧情场景 / 事件（&lt;story_edit&gt;）</span></label>'
              + '<label class="sjda-mgrpick"><input type="checkbox" data-sjda-mgrtidy="1"' + (cfg.tidyWithFloor ? ' checked' : '') + '><span>每轮顺手整理整库（默认关；关时仅增量记录，整库整理交给「整库维护」）</span></label>'
              + '<label class="sjda-mgrpick"><input type="checkbox" data-sjda-mgrretry="1"' + (cfg.retryOnBadFormat !== false ? ' checked' : '') + '><span>格式失守时自动纠偏重试 1 次</span></label>'
              + '<label class="sjda-mgrpick"><input type="checkbox" data-sjda-mgrskip0="1"' + (cfg.skipOpeningFloor !== false ? ' checked' : '') + '><span>跳过开场白（第 0 楼）自动整理（默认开；选好开场白发出首条消息后自动并入首轮一并整理，也可点「管理本层」提前整理）</span></label>'
              + '</div>'
              + statusHtml
              + '<div class="sjda-itemrelacts"><button class="sjda-btn" data-sjda-mgrnow="1">立即管理本层</button><button class="sjda-btn" data-sjda-mgrundo="1">撤销本层管理</button><button class="sjda-btn" data-sjda-mgrcatchup="1">检查漏同步楼层</button></div>'
              + '<div class="sjda-formhint">切换模式会把当前设定定为新基线（之前的楼层补丁 / 整理批次不再回退）。删楼回退按楼层生效（含场景日志）；删除条目进「最近删除」回收站。单批最多 ' + MGR_MAX_OPS + ' 行 / ' + MGR_MAX_OPS + ' 条新增。</div>';
          })()
        : '')
      + '</div></div>'
      + '<div class="sjda-cfgcard">'
      + '<div class="sjda-secthead"><span class="sjda-secttitle">' + (sub ? '副 API 管理员 · 模型 / 破限' : '整理模型 / 破限（旧版整理）') + '</span></div>'
      + orgSheetHtml()
      + '</div></div>';
  }

  /* ---------- v6.14.0：副 API 漏层检测与按需区间补录（严禁向聊天楼层挂微胶囊） ---------- */
  const mgrCatchupState = { running: false, stopReq: false, total: 0, done: 0, curFloor: 0, ok: 0, fail: 0, errs: [] };
  function mgrScanMissingFloors() {
    const arr = ctx().chat;
    const chat = Array.isArray(arr) ? arr : [];
    const o = readOps();
    const patches = (o && o.patches && typeof o.patches === 'object') ? o.patches : {};
    const cfg = mgrCfg();
    const hasUser = chat.some((m) => m && m.is_user && !m.is_system);
    const aiIndices = [];
    for (let i = 0; i < chat.length; i++) {
      const m = chat[i];
      if (!m || m.is_user || m.is_system) continue;
      const body = stripWorldEditForScan(String(m.mes == null ? '' : m.mes)).trim();
      if (!body) continue;
      aiIndices.push(i);
    }
    const firstNonZeroAi = aiIndices.find((idx) => idx > 0);
    const firstNonZeroKey = (firstNonZeroAi != null && chat[firstNonZeroAi]) ? weKey(chat[firstNonZeroAi]) : '';
    const firstNonZeroPatched = !!(firstNonZeroKey && patches[firstNonZeroKey]);

    const missing = [];
    let synced = 0;
    for (const i of aiIndices) {
      const m = chat[i];
      const key = weKey(m);
      if (!key) continue;
      if (patches[key]) { synced++; continue; }
      if (i === 0 && cfg.skipOpeningFloor !== false) {
        if (!hasUser || o.openingDoneKey === key || firstNonZeroPatched) continue;
      }
      const raw = stripWorldEditForScan(String(m.mes == null ? '' : m.mes)).replace(/\s+/g, ' ').trim();
      missing.push({ idx: i, floor: i + 1, key, preview: raw.slice(0, 60) });
    }
    return { missing, synced, totalAi: aiIndices.length };
  }
  function mgrStopCatchup() {
    if (!mgrCatchupState.running) return;
    mgrCatchupState.stopReq = true;
    try { paintCatchupSheet(); } catch (e) {}
  }
  function catchupBodyHtml() {
    const scan = mgrScanMissingFloors();
    const st = mgrCatchupState;
    const prog = st.running
      ? '<div class="sjda-catchupprog">正在补录第 <b>' + (st.curFloor || '?') + '</b> 楼（' + st.done + ' / ' + st.total + '）· 成功 ' + st.ok + ' · 失败 ' + st.fail + (st.stopReq ? '（正在停止…）' : '') + '</div>'
      : (st.total > 0 && st.done > 0
        ? '<div class="sjda-catchupprog">上次补录：完成 ' + st.done + '/' + st.total + ' · 成功 ' + st.ok + ' · 失败 ' + st.fail + '</div>'
        : '');
    const listHtml = scan.missing.length
      ? scan.missing.map((it) =>
          '<label class="sjda-mgrpick" style="margin:4px 0"><input type="checkbox" data-sjda-catchidx="' + it.idx + '" checked>'
          + '<span><b>第 ' + it.floor + ' 楼</b>：' + esc(it.preview || '（空）') + '</span></label>'
        ).join('')
      : '<div class="sjda-relempty">✅ 未发现漏同步楼层（已同步 ' + scan.synced + ' / ' + scan.totalAi + ' 层）。</div>';
    return '<div class="sjda-sheetnote" style="margin-top:0">按楼层升序逐层调用 <code>mgrRunFloor</code> 补录（不会向聊天区挂载任何微胶囊）。已跳过未开局/已并入第 0 楼。已同步 <b>' + scan.synced + '</b> 层 · 漏同步 <b>' + scan.missing.length + '</b> 层。</div>'
      + prog
      + (scan.missing.length
        ? '<div class="sjda-itemrelacts" style="margin-bottom:6px">'
          + '<button type="button" class="sjda-mini" data-sjda-catchsel="all">全选</button>'
          + '<button type="button" class="sjda-mini" data-sjda-catchsel="5">最近 5 楼</button>'
          + '<button type="button" class="sjda-mini" data-sjda-catchsel="10">最近 10 楼</button>'
          + '<button type="button" class="sjda-mini" data-sjda-catchsel="none">清空</button>'
          + '</div>'
        : '')
      + '<div class="sjda-catchuplist">' + listHtml + '</div>';
  }
  function catchupFootBtnHtml() {
    return mgrCatchupState.running
      ? '<button class="sjda-btn sjda-mini-danger" data-sjda-catchstop="1">停止补录</button>'
      : '<button class="sjda-btn sjda-btn-primary" data-sjda-catchrun="1">开始按序补录</button>';
  }
  function paintCatchupSheet() {
    const sh = sheetEl();
    if (!sh) return;
    const body = sh.querySelector('[data-sjda-catchupwrap="1"]');
    if (body) body.innerHTML = catchupBodyHtml();
    const foot = sh.querySelector('[data-sjda-catchupfoot="1"]');
    if (foot) foot.innerHTML = catchupFootBtnHtml();
  }
  function openCatchupSheet() {
    openSheet({
      title: '副 API 漏层检测与补录',
      body: '<div data-sjda-catchupwrap="1">' + catchupBodyHtml() + '</div>',
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">关闭</button>'
        + '<span data-sjda-catchupfoot="1">' + catchupFootBtnHtml() + '</span>',
    });
  }
  async function mgrRunCatchup(indices) {
    if (mgrCatchupState.running) { toast('info', '正在补录中，请等待或点停止。'); return { ok: false, why: 'running' }; }
    if (typeof maintBusy !== 'undefined' && maintBusy) { toast('warning', '整库维护正在运行，请稍后。'); return { ok: false, why: 'maint_busy' }; }
    if (mgrRunning) { toast('warning', '副 API 正在处理楼层，请稍后。'); return { ok: false, why: 'mgr_busy' }; }
    const uniq = Array.from(new Set((Array.isArray(indices) ? indices : []).map((x) => Math.floor(Number(x))).filter((x) => Number.isFinite(x) && x >= 0))).sort((a, b) => a - b);
    if (!uniq.length) { toast('info', '请先勾选要补录的楼层。'); return { ok: false, why: 'empty' }; }
    const chatKey0 = orgChatKey();
    const metaRef0 = meta();
    mgrCatchupState.running = true;
    mgrCatchupState.stopReq = false;
    mgrCatchupState.total = uniq.length;
    mgrCatchupState.done = 0;
    mgrCatchupState.curFloor = 0;
    mgrCatchupState.ok = 0;
    mgrCatchupState.fail = 0;
    mgrCatchupState.errs = [];
    try { paintCatchupSheet(); } catch (e) {}
    try {
      for (const idx of uniq) {
        if (mgrCatchupState.stopReq || !mgrSameChat(chatKey0, metaRef0)) break;
        mgrCatchupState.curFloor = idx + 1;
        try { paintCatchupSheet(); } catch (e) {}
        let r = null;
        try {
          r = await mgrRunFloor(idx, { manual: true, force: false });
        } catch (err) {
          r = { ok: false, why: (err && err.message) || String(err) };
        }
        if (!mgrSameChat(chatKey0, metaRef0)) break;
        mgrCatchupState.done++;
        if (r && r.ok !== false) mgrCatchupState.ok++;
        else {
          mgrCatchupState.fail++;
          mgrCatchupState.errs.push('第 ' + (idx + 1) + ' 楼：' + String((r && r.why) || '失败'));
        }
        try { paintCatchupSheet(); } catch (e) {}
      }
    } finally {
      mgrCatchupState.running = false;
      mgrCatchupState.curFloor = 0;
      try { paintCatchupSheet(); } catch (e) {}
      try { rerender(); } catch (e) {}
    }
    const stopped = mgrCatchupState.stopReq;
    toast(mgrCatchupState.fail ? 'warning' : 'success',
      (stopped ? '已停止补录：' : '补录完成：') + '成功 ' + mgrCatchupState.ok + ' 层' + (mgrCatchupState.fail ? (' · 失败 ' + mgrCatchupState.fail + ' 层') : ''));
    return { ok: true, done: mgrCatchupState.done, succeeded: mgrCatchupState.ok, failed: mgrCatchupState.fail, stopped };
  }

