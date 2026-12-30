  /* ============================================================
   * v6.9.0：副 API 设定共创助手（受控审单流 · 独立模块）
   * ------------------------------------------------------------
   * - 主/副模式均可用（按需手动对话，不依赖每轮自动接管开关）。
   * - 对话记录存在 sjda_assist_chat（按聊天隔离，上限 32 条，不注入、不随导出）。
   * - 撤销快照存在 sjda_assist_snap（{ proposalId, base, goals, at, summary }，与 sjda_maint_snap 隔离）。
   * - 三档权限均为 JS 代码级硬拦截：
   *     read   仅讨论：拦截全部提案写入
   *     create 设定创作（默认）：仅允许 + 新增条目 / = 新增关系 / + 方向
   *     edit   设定编辑：放开 ~ 修改 / - = 删关系 / ! 方向达成；
   *            硬拦截 - 删条目 / $ / @ / 锁定 / 禁整 / 玩家身份控制项 / 已停用分类新增
   * - 所有提案禁止自动落盘：必须先经内存 dry-run 预演渲染「待审核变更单」→ 逐项勾选 → 「确认应用」。
   * ============================================================ */
  const ASSIST_CHAT_KEY = 'sjda_assist_chat';
  const ASSIST_SNAP_KEY = 'sjda_assist_snap';
  const ASSIST_MAX_MSGS = 32;
  const ASSIST_MAX_OPS = 40;
  const ASSIST_PERMS = ['read', 'create', 'edit'];
  const ASSIST_MODES = ['world', 'story'];
  const ASSIST_PERM_META = {
    read:   { label: '仅讨论',   hint: '只问答与构思，硬拦截全部写入提案' },
    create: { label: '设定创作', hint: '仅允许新增条目 / 关系 / 设定方向，不改旧设定' },
    edit:   { label: '设定编辑', hint: '可新建、修改、删关系、标达成（硬拦删条目/禁整/锁定/剧情/账目）' },
  };
  const ASSIST_STORY_PERM_META = {
    read:   { label: '仅讨论',   hint: '只做剧情头脑风暴与结构诊断，硬拦截全部提案' },
    create: { label: '创作草案', hint: '可起草新幕/节点/伏笔/归档、下一步节拍及配套新设定（不改旧条目）' },
    edit:   { label: '编辑修订', hint: '可修订/删改蓝图、更新下一步节拍、审单确认后改人物长期规划' },
  };

  function assistNormPerm(p) {
    return ASSIST_PERMS.indexOf(p) >= 0 ? p : 'create';
  }
  function assistNormMode(m) {
    return m === 'story' ? 'story' : 'world';
  }
  function assistNormChat(o) {
    const src = (o && typeof o === 'object') ? o : {};
    const perm = assistNormPerm(src.perm);
    const mode = assistNormMode(src.mode);
    const rawMsgs = Array.isArray(src.msgs) ? src.msgs : [];
    const msgs = [];
    for (const m of rawMsgs.slice(-ASSIST_MAX_MSGS)) {
      if (!m || typeof m !== 'object') continue;
      const role = m.role === 'assistant' ? 'assistant' : 'user';
      const content = String(m.content == null ? '' : m.content).slice(0, 12000);
      if (!content.trim() && !(m.proposal && typeof m.proposal === 'object')) continue;
      const out = {
        id: String(m.id || ('am_' + Date.now().toString(36) + '_' + msgs.length)),
        role,
        content,
        at: Number(m.at) || Date.now(),
      };
      if (m.proposal && typeof m.proposal === 'object') out.proposal = m.proposal;
      msgs.push(out);
    }
    return { v: 1, perm, mode, msgs };
  }
  const assistChatSlot = kvSlot(
    ASSIST_CHAT_KEY,
    () => ({ v: 1, perm: 'create', mode: 'world', msgs: [] }),
    (o) => assistNormChat(o),
    (o) => !o || ((o.perm == null || o.perm === 'create') && (o.mode == null || o.mode === 'world') && (!Array.isArray(o.msgs) || o.msgs.length === 0))
  );
  const assistSnapSlot = kvSlot(
    ASSIST_SNAP_KEY,
    () => null,
    (o) => (o && typeof o === 'object' && o.base && o.goals) ? o : null,
    (o) => !o
  );

  let assistBusy = false;
  let assistAbortCtrl = null;
  let assistDraftInput = '';
  let assistChecks = {};        // { [proposalId]: { w: {}, d: {}, b: {}, n: {} } }
  let assistEntryCtx = '';      // 'dir' | 'story' | ''
  let assistLastErr = '';

  function assistResetRuntime() {
    if (assistAbortCtrl) {
      try { assistAbortCtrl.abort(); } catch (e) {}
      assistAbortCtrl = null;
    }
    assistBusy = false;
    assistDraftInput = '';
    assistChecks = {};
    assistEntryCtx = '';
    assistLastErr = '';
  }

  function assistReadChat() { return assistNormChat(assistChatSlot.read()); }
  function assistWriteChat(d) { assistChatSlot.write(assistNormChat(d)); }
  function assistReadSnap() { return assistSnapSlot.read(); }
  function assistWriteSnap(s) {
    if (!s) {
      try { delete meta()[ASSIST_SNAP_KEY]; schedulePersist(); } catch (e) {}
      return;
    }
    assistSnapSlot.write(s);
  }
  function assistNewId(prefix) {
    return (prefix || 'ap') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
  }
  function assistSetPerm(perm) {
    const nextPerm = assistNormPerm(perm);
    const ch = assistReadChat();
    ch.perm = nextPerm;
    assistWriteChat(ch);
    try { paintAssistSheet(); } catch (e) {}
    return nextPerm;
  }
  function assistSetMode(mode) {
    const nextMode = assistNormMode(mode);
    const ch = assistReadChat();
    ch.mode = nextMode;
    assistWriteChat(ch);
    try { paintAssistSheet(); } catch (e) {}
    return nextMode;
  }
  function assistClear() {
    if (assistBusy) assistStop();
    assistChecks = {};
    assistLastErr = '';
    const ch = assistReadChat();
    assistWriteChat({ v: 1, perm: ch.perm, mode: ch.mode, msgs: [] });
    try { paintAssistSheet(); } catch (e) {}
    return { ok: true };
  }
  function assistStop() {
    if (assistAbortCtrl) {
      try { assistAbortCtrl.abort(); } catch (e) {}
      assistAbortCtrl = null;
    }
    assistBusy = false;
    try { paintAssistSheet(); } catch (e) {}
    return { ok: true };
  }

  /* ---- 动态上下文与系统提示词 ---- */
  function assistHitItemsText(base, hay) {
    const hits = [];
    for (const c of (base.cats || [])) {
      for (const it of (c.items || [])) {
        if (!it || !it.id || it.rel) continue;
        if (isPlayerItem(it)) { hits.push({ cat: c.name, item: it }); continue; }
        const t = String(it.title || '').trim();
        const hitT = t && t !== PLAYER_DEFAULT_NAME && t !== PLAYER_LEGACY_NAME && hay.indexOf(t) >= 0;
        const hitTr = Array.isArray(it.trigger) && it.trigger.some((tr) => {
          const s = String(tr || '').trim();
          return s && hay.indexOf(s) >= 0;
        });
        if (hitT || hitTr) hits.push({ cat: c.name, item: it });
        if (hits.length >= 15) break;
      }
      if (hits.length >= 15) break;
    }
    if (!hits.length) return '（最近对话未命中具体条目）';
    const ids = new Set(hits.map((x) => x.item.id));
    const subBase = {
      cats: (base.cats || []).map((c) => ({
        name: c.name,
        items: (c.items || []).filter((it) => {
          if (!it) return false;
          if (!it.rel) return ids.has(it.id);
          const ra = String((it.rel && it.rel.a) || ''), rb = String((it.rel && it.rel.b) || '');
          return ids.has(ra) && ids.has(rb);
        }),
      })),
    };
    return coreText(subBase, base, undefined, false, true) || '（无）';
  }
  function assistCatalogText(base) {
    const lines = [];
    for (const c of (base.cats || [])) {
      for (const it of (c.items || [])) {
        if (!it || it.rel || isPlayerItem(it)) continue;
        const title = String(it.title || '').trim();
        if (!title) continue;
        const sub = String(it.sub || '').trim();
        const tr = Array.isArray(it.trigger) && it.trigger.length ? it.trigger.join(',') : '常驻';
        const tags = [];
        if (isCatOff(c.name)) tags.push('分类已停用');
        if (orgLockOf(it)) tags.push('禁整');
        if (it.lock === true) tags.push('锁定');
        if (it.on === false) tags.push('停用');
        lines.push('- ' + c.name + (sub ? ('·' + sub) : '') + '｜' + title + '｜' + tr + (tags.length ? ('｜' + tags.join('｜')) : ''));
      }
    }
    return lines.length ? lines.join('\n') : '（设定库为空）';
  }
  function assistRelsText(base) {
    const byId = {};
    for (const c of (base.cats || [])) {
      for (const it of (c.items || [])) {
        if (it && it.id && !it.rel) byId[it.id] = it.title || '';
      }
    }
    const out = [];
    const list = (typeof relItems === 'function') ? relItems(base) : [];
    for (const e of list) {
      const r = e && (e.rel || (e.item && e.item.rel));
      if (!r) continue;
      const a = byId[r.a] || '', b = byId[r.b] || '';
      if (!a || !b) continue;
      const def = (typeof REL_DEFS !== 'undefined' && REL_DEFS) ? REL_DEFS[r.kind] : null;
      const lbl = (def && def.label) || String(r.kind || '');
      const roleTxt = [r.ab ? (a + ':' + r.ab) : '', r.ba ? (b + ':' + r.ba) : ''].filter(Boolean).join(' / ');
      out.push('- ' + a + ' ↔ ' + b + (lbl ? (' [' + lbl + ']') : '') + (roleTxt ? ('（' + roleTxt + '）') : ''));
      if (out.length >= 40) break;
    }
    return out.length ? out.join('\n') : '（暂无关系）';
  }
  function assistCatsInfoText() {
    const off = [];
    const custom = [];
    for (const d of CAT_DEFS) {
      if (isCatOff(d.name)) off.push(d.name);
      const ov = catPromptOverride(d.name);
      if (ov && String(ov).trim()) custom.push('- ' + d.name + '：' + String(ov).trim().slice(0, 120));
    }
    const parts = [];
    if (off.length) parts.push('已停用分类（不要向这些分类新增条目）：' + off.join('、'));
    if (custom.length) parts.push('分类自定义提示词：\n' + custom.join('\n'));
    return parts.join('\n');
  }
  function assistGoalsText(goals) {
    const alive = ((goals && goals.list) || []).filter(goalAlive);
    if (!alive.length) return '（当前没有跟踪中的设定方向）';
    return alive.map((g) => {
      const k = g.kind === 'modify' ? '修改' : (g.kind === 'auto' ? '自动' : '建设');
      return '- [' + k + ']'
        + (g.cat ? (' ' + g.cat + (g.sub ? ('·' + g.sub) : '')) : '')
        + (g.target ? (' → ' + g.target) : '')
        + (g.need ? (' ×' + g.need) : '')
        + '｜' + g.text;
    }).join('\n');
  }
  function assistSystemPrompt(perm, base, goals, history) {
    const recentHay = (Array.isArray(history) ? history.slice(-4) : []).map((m) => String(m.content || '')).join('\n');
    const permRule = perm === 'read'
      ? '【当前权限：仅讨论（read）】只做设定构思、分析与问答。禁止输出任何 <world_edit> 或 <dir_edit> 区块。'
      : (perm === 'create'
        ? '【当前权限：设定创作（create）】需要给出可落盘提案时，输出 <world_edit>（仅限 `+` 新增条目 与 `=` 新增关系）和/或 <dir_edit>（仅限 `+ 方向｜...`）。严禁输出 `~`、`-`、`- =`、`$`、`@`。尽量一次配套齐全：关联地理/势力/人物/器物/历史 + 相互 `=` 关系 + 精简触发词。'
        : '【当前权限：设定编辑（edit）】需要给出可落盘提案时，可输出 <world_edit>（`+` / `~` / `=` / `- =`）和/或 <dir_edit>（`+ 方向｜...` / `! 方向｜关键字`）。严禁输出 `-` 删条目、`$`、`@`，不得修改已锁定/禁整条目，不得修改玩家的名称/性别/触发词。');
    const catsInfo = assistCatsInfoText();
    return [
      '你是「世界基底（自动）」的设定共创助手。你只帮助作者讨论设定、成套构思世界观与整理「待审核变更单」；所有变更都会由作者人工勾选审单后再落盘。',
      permRule,
      '【输出协议】',
      '- 先用简短自然的中文解释你的思路或提案摘要；',
      '- 只有当用户明确要求创建/修改/整理成变更单时，才在回复末尾输出 <world_edit>…</world_edit> 和/或 <dir_edit>…</dir_edit>；纯讨论不要硬吐区块；',
      '- <world_edit> 每行一条（与插件协议一致），最多 ' + ASSIST_MAX_OPS + ' 行；',
      '- <dir_edit> 每行一条：',
      '  + 方向｜类型:自动|建设|修改｜分类:分类名｜二级:可选｜目标:可选｜数量:可选数字｜内容:目标说明（可简写：+ 方向｜目标说明）',
      '  ! 方向｜关键字（标记匹配到的活跃方向为已达成，仅 edit 模式可用）',
      '【模板字段键表】\n' + mgrSchemaText(),
      catsInfo ? ('【分类配置】\n' + catsInfo) : '',
      '【设定库目录索引】\n' + assistCatalogText(base),
      '【最近对话命中的条目正文】\n' + assistHitItemsText(base, recentHay),
      '【现有关系】\n' + assistRelsText(base),
      '【当前跟踪中的设定方向】\n' + assistGoalsText(goals),
    ].filter(Boolean).join('\n\n');
  }
  function assistBlueprintFullText(bp) {
    const b = (typeof bpNorm === 'function') ? bpNorm(bp) : (bp || {});
    const p = b.premise || {};
    const lines = [];
    if (p.idea || p.outline || p.tone || p.secret) {
      lines.push('总纲：');
      if (p.idea) lines.push('- 想法：' + p.idea);
      if (p.outline) lines.push('- 大纲：' + p.outline);
      if (p.tone) lines.push('- 基调：' + p.tone);
      if (p.secret) lines.push('- 全局幕后真相（仅编剧与作者可见，绝不剧透给主 AI）：' + p.secret);
    }
    if (Array.isArray(b.acts) && b.acts.length) {
      lines.push('分幕与里程碑节点：');
      for (const a of b.acts) {
        const curMark = (b.activeActId === a.id) ? '·当前' : '';
        lines.push('- [幕] ' + a.title + '（' + (typeof BP_ACT_LABEL !== 'undefined' ? (BP_ACT_LABEL[a.status] || a.status) : a.status) + curMark + '）' + (a.goal ? ('｜目标:' + a.goal) : ''));
        for (const n of (a.nodes || [])) {
          lines.push('  · [节点] ' + n.title + '（' + (typeof BP_NODE_LABEL !== 'undefined' ? (BP_NODE_LABEL[n.status] || n.status) : n.status) + (n.pin ? '·钉选' : '') + '）'
            + (n.trigger && n.trigger.length ? ('｜触发:' + n.trigger.join(',')) : '')
            + (n.onstage ? ('｜台前:' + n.onstage) : '')
            + (n.secret ? ('｜真相:' + n.secret) : '')
            + (n.progress ? ('｜进展:' + n.progress) : ''));
        }
      }
    }
    if (Array.isArray(b.foreshadows) && b.foreshadows.length) {
      lines.push('伏笔台账：');
      for (const f of b.foreshadows) {
        lines.push('- [伏笔] ' + f.title + '（' + (typeof BP_FS_LABEL !== 'undefined' ? (BP_FS_LABEL[f.status] || f.status) : f.status) + (f.pin ? '·钉选' : '') + '）'
          + (f.trigger && f.trigger.length ? ('｜触发:' + f.trigger.join(',')) : '')
          + (f.detail ? ('｜说明:' + f.detail) : '')
          + (f.secret ? ('｜真相:' + f.secret) : ''));
      }
    }
    if (Array.isArray(b.volumes) && b.volumes.length) {
      lines.push('历史归档卷：');
      for (const v of b.volumes) {
        lines.push('- [归档] ' + v.title + (v.keywords && v.keywords.length ? ('｜关键词:' + v.keywords.join(',')) : '') + '｜' + v.summary);
      }
    }
    return lines.length ? lines.join('\n') : '（长篇蓝图为空）';
  }
  function assistCharPlansText(base) {
    const out = [];
    for (const c of (base.cats || [])) {
      if (c.name !== '角色') continue;
      for (const it of (c.items || [])) {
        if (!it || it.rel || it.on === false) continue;
        const f = it.fields || {};
        const lp = String(f['长期规划'] || '').trim();
        const pp = String(f['规划进展'] || '').trim();
        if (lp || pp) {
          out.push('- ' + it.title + (lp ? ('｜长期规划:' + lp) : '') + (pp ? ('｜规划进展:' + pp) : ''));
        }
      }
    }
    return out.length ? out.join('\n') : '（暂无人物长期规划）';
  }
  function assistRecentChatText(limit) {
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    const slice = arr.slice(-(limit || 6));
    const lines = [];
    for (const m of slice) {
      if (!m) continue;
      const who = m.is_user ? '玩家' : (m.name || '正文');
      let body = String(m.mes || '').trim();
      try { if (typeof mgrStripEdit === 'function') body = mgrStripEdit(body); } catch (e) {}
      if (body) lines.push('[' + who + '] ' + body.slice(0, 360));
    }
    return lines.length ? lines.join('\n') : '（暂无聊天正文）';
  }
  function assistStoryContextText(base, story) {
    const st = story || readStory();
    const sc = st && st.scene ? st.scene : {};
    const names = (typeof storySceneNames === 'function') ? storySceneNames(base, sc.present || []) : [];
    const lines = [];
    const scLine = [sc.time ? ('时间:' + sc.time) : '', sc.place ? ('地点:' + sc.place) : '', names.length ? ('在场:' + names.join('、')) : '', sc.note ? ('备注:' + sc.note) : ''].filter(Boolean).join('｜');
    lines.push('当前场景：' + (scLine || '（未记录）'));
    const sums = Array.isArray(st.summaries) ? st.summaries : [];
    const latest = sums.length ? sums[sums.length - 1] : null;
    if (latest && latest.text) lines.push('最新大总结：' + String(latest.text).trim());
    const evs = Array.isArray(st.events) ? st.events.slice(-8) : [];
    if (evs.length) {
      lines.push('最近事件：\n' + evs.map((e) => '- ' + [e.time, e.place, e.text].filter(Boolean).join('｜')).join('\n'));
    }
    const nx = (st.next && st.next.text) ? String(st.next.text).trim() : '';
    lines.push('当前下一步剧情：' + (nx || '（空）'));
    return lines.join('\n');
  }
  function assistStorySystemPrompt(perm, base, goals, bp, story, history) {
    const recentHay = (Array.isArray(history) ? history.slice(-4) : []).map((m) => String(m.content || '')).join('\n');
    const mode = (typeof readPlayMode === 'function') ? readPlayMode() : 'player';
    const modeGuide = mode === 'observer'
      ? '【叙事视角：观察模式】可让角色按性格与处境主动互动流露线索，但仍不得快进时间或替玩家做重大抉择。'
      : (mode === 'god'
        ? '【叙事视角：上帝模式】可从群像与多线视角编排铺陈，仍须保证时间线自然连续。'
        : '【叙事视角：玩家模式（首要基准）】严守玩家主导权：设计留给玩家探索的钩子与选择空间，绝不强行代演玩家决定、绝不跳时间或瞬移不在场角色。');
    const permRule = perm === 'read'
      ? '【当前权限：仅讨论（read）】只做剧情讨论、结构诊断与建议。禁止输出任何 <blueprint_edit>、<next_edit>、<world_edit> 或 <dir_edit> 区块。'
      : (perm === 'create'
        ? '【当前权限：创作草案（create）】需要给出可落盘草案时，输出 <blueprint_edit>（仅限 `+` 新增幕/节点/伏笔/归档，以及总纲中当前为空的字段）、<next_edit>（下一步剧情节拍草案），并可配套 <world_edit>（仅限 `+` / `=`）和/或 <dir_edit>（仅限 `+ 方向`）。严禁修改或删除已有蓝图/设定。'
        : '【当前权限：编辑修订（edit）】需要给出可落盘草案时，可输出 <blueprint_edit>（`+` / `~` / `-` 全部支持）、<next_edit>、<world_edit>（`+` / `~` / `=` / `- =`，可含人物 `长期规划` 经作者审单确认后写入）和/或 <dir_edit>（`+` / `!`）。');
    return [
      '你是「世界基底（自动）」的副 API 编剧共创助手。你协助作者把简单想法打磨为长篇剧情蓝图、伏笔台账、历史卷归档与下一步剧情节拍；所有提案必须经作者人工勾选审单后才落盘。',
      modeGuide,
      permRule,
      '【输出协议】',
      '- 先用简短自然的中文解释你的编剧思路、节奏设计与修改理由；',
      '- 只有需要给出可落盘提案时才在末尾输出对应区块（可按需组合）：',
      '  <blueprint_edit>',
      '  ~ 总纲｜想法:…｜大纲:…｜基调:…｜真相:…',
      '  + 幕｜幕标题｜目标:…｜状态:进行中|筹备｜当前:是',
      '  + 节点｜幕标题｜节点标题｜触发:词1,词2｜台前:软提示｜真相:幕后真相｜状态:待触发｜钉选:否',
      '  + 伏笔｜伏笔标题｜内容:台前说明｜真相:预定回收真相｜触发:词1,词2｜状态:未埋设',
      '  + 归档｜卷标题｜范围:1-20｜关键词:词1,词2｜摘要:卷摘要',
      '  （edit 模式下可用 ~ 修改、- 删除对应条目）',
      '  </blueprint_edit>',
      '  <next_edit>',
      '  模式:替换（或 追加）',
      '  + 节拍｜类型:动作|神态|台词|内心想法|环境|整段｜角色:可选｜内容:本拍具体内容',
      '  </next_edit>',
      '- 可选配套输出 <world_edit>…</world_edit>（新建人物/器物/关系，edit 模式可在审单中修订人物 `长期规划`）与 <dir_edit>…</dir_edit>。',
      '【长篇蓝图全量（含幕后真相）】\n' + assistBlueprintFullText(bp),
      '【剧情现场】\n' + assistStoryContextText(base, story),
      '【最近聊天正文摘录】\n' + assistRecentChatText(6),
      '【人物长期规划】\n' + assistCharPlansText(base),
      '【设定库目录索引】\n' + assistCatalogText(base),
      '【最近对话命中的条目正文】\n' + assistHitItemsText(base, recentHay),
      '【现有关系】\n' + assistRelsText(base),
      '【当前跟踪中的设定方向】\n' + assistGoalsText(goals),
    ].filter(Boolean).join('\n\n');
  }
  function assistStateSig(base, bp, story) {
    const b = weStable(normBase(base));
    const p = (typeof bpStable === 'function') ? bpStable(bp) : '';
    const nx = JSON.stringify((story && story.next) || {});
    return b + '||' + p + '||' + nx;
  }

  /* ---- 解析与代码级硬权限过滤 ---- */
  function assistStripThink(raw) {
    return String(raw == null ? '' : raw)
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .replace(/```(?:xml|markdown|md|text)?\s*/gi, '')
      .replace(/```/g, '')
      .trim();
  }
  function assistParseDirLine(ln) {
    const line = String(ln == null ? '' : ln).trim();
    if (!line) return null;
    const m = line.match(/^([+!＋！])\s*方向\s*[｜|丨∣¦│‖]\s*(.+)$/);
    if (!m) return null;
    const sym = (m[1] === '!' || m[1] === '！') ? '!' : '+';
    const rest = String(m[2] || '').trim();
    if (!rest) return null;
    if (sym === '!') {
      return { sym: '!', raw: line, text: rest };
    }
    const parts = rest.split(/\s*[｜|丨∣¦│‖]\s*/).map((x) => String(x || '').trim()).filter(Boolean);
    let kind = 'auto', cat = '', sub = '', target = '', need = 0, text = '';
    const free = [];
    for (const p of parts) {
      const kv = weKV(p);
      if (kv) {
        const k = kv.k.replace(/\s+/g, '');
        if (k === '类型' || k === '类别' || k === 'kind') {
          const v = kv.v;
          if (/建|新增|build/i.test(v)) kind = 'build';
          else if (/改|修改|modify/i.test(v)) kind = 'modify';
          else kind = 'auto';
        } else if (k === '分类' || k === 'cat') cat = kv.v.slice(0, 24);
        else if (k === '二级' || k === 'sub') sub = kv.v.slice(0, 24);
        else if (k === '目标' || k === 'target') target = kv.v.slice(0, 24);
        else if (k === '数量' || k === 'need') need = Math.max(0, Math.min(99, parseInt(kv.v, 10) || 0));
        else if (k === '内容' || k === '说明' || k === 'text') text = kv.v.slice(0, GOAL_TEXT_MAX);
        else free.push(p);
      } else {
        free.push(p);
      }
    }
    if (!text && free.length) text = free.join(' ').slice(0, GOAL_TEXT_MAX);
    if (!text) return null;
    if (cat && !catDef(cat) && CAT_ALIAS[cat]) cat = CAT_ALIAS[cat][0];
    return { sym: '+', raw: line, kind, cat, sub, target, need: kind === 'build' ? need : 0, text };
  }
  function assistFilterWorldOp(op, perm, base) {
    if (!op) return '无法解析该操作行';
    if (perm === 'read') return '当前处于「仅讨论」模式，已拦截写入提案';
    const sym = op.sym;
    if (sym === '$' || sym === '@' || sym === '!' || sym === '?' || sym === '#') {
      return '当前助手仅操作设定条目与设定方向，不改剧情/玩家账目';
    }
    if (sym === '-') return '当前助手不直接删除条目，请在设定页或整库维护操作';
    if (perm === 'create') {
      if (sym !== '+' && !(sym === '=' && !op.del)) {
        return '当前处于「设定创作」模式，仅允许新增条目与关系，已拦截修改/删除';
      }
    }
    if (sym === '+') {
      const np = weNormCatField(op.parts || []);
      let c = String(np[0] || '').trim();
      const t = String(np[1] || '').trim();
      if (c && !catDef(c) && CAT_ALIAS[c]) c = CAT_ALIAS[c][0];
      if (c && isCatOff(c)) return '分类「' + c + '」已停用，助手不向已停用分类新增条目';
      const lockWhy = mgrOrgLockBlock(base, op);
      if (lockWhy) return lockWhy;
      if (c && t) {
        let hit = null;
        const loc = weLocateItem(base, c, t);
        if (loc && loc.ok && loc.item) hit = loc.item;
        else if (c === '地理环境' && typeof weFindGeoByPath === 'function') {
          const segs = t.split(/\s*[>＞\/／]\s*/).map((x) => x.trim()).filter(Boolean);
          if (segs.length) {
            const g = weFindGeoByPath(base, segs);
            if (g && g.item) hit = g.item;
          }
        }
        if (hit) {
          if (perm === 'create') {
            return '当前处于「设定创作」模式，条目「' + String(hit.title || t) + '」已存在，禁止用 + 覆盖修改';
          }
          if (hit.lock === true) {
            return '「' + String(hit.title || t) + '」已锁定，助手不改它';
          }
          if (isPlayerItem(hit)) {
            for (const seg of (np.slice(2) || [])) {
              const kv = weKV(seg);
              if (!kv) continue;
              const kk = kv.k.replace(/\s+/g, '');
              if (/^(名称|标题|性别|触发|触发词)$/.test(kk)) {
                return '助手不修改玩家的「' + kk + '」控制项';
              }
            }
          }
        }
      }
      return '';
    }
    if (sym === '~' || sym === '=') {
      const lockWhy = mgrOrgLockBlock(base, op);
      if (lockWhy) return lockWhy;
      if (sym === '~') {
        const np = weNormCatField(op.parts || []);
        let c = String(np[0] || '').trim();
        const t = String(np[1] || '').trim();
        if (c && !catDef(c) && CAT_ALIAS[c]) c = CAT_ALIAS[c][0];
        if (c && t) {
          const loc = weLocateItem(base, c, t);
          if (loc && loc.ok && loc.item) {
            if (loc.item.lock === true) return '「' + String(loc.item.title || t) + '」已锁定，助手不改它';
            if (isPlayerItem(loc.item)) {
              for (const seg of (np.slice(2) || [])) {
                const kv = weKV(seg);
                if (!kv) continue;
                const kk = kv.k.replace(/\s+/g, '');
                if (/^(名称|标题|性别|触发|触发词)$/.test(kk)) {
                  return '助手不修改玩家的「' + kk + '」控制项';
                }
              }
            }
          }
        }
      } else if (sym === '=') {
        const p = op.parts || [];
        const aTok = String(p[0] || '').trim();
        const bTok = String(p[1] || '').trim();
        const bToks = /[,，、]/.test(bTok) ? bTok.split(/[,，、]/).map((x) => x.trim()).filter(Boolean) : [bTok];
        for (const tok of [aTok].concat(bToks)) {
          if (!tok) continue;
          const h = weRelResolve(base, tok);
          if (h && h.ok && h.item && h.item.lock === true) {
            return '「' + String(h.item.title || tok) + '」已锁定，助手不动与它相关的关系';
          }
        }
      }
      return '';
    }
    return '不支持的操作符号：' + sym;
  }
  function assistFilterDirOp(op, perm) {
    if (!op) return '无法解析方向行';
    if (perm === 'read') return '当前处于「仅讨论」模式，已拦截设定方向提案';
    if (op.sym === '!' && perm !== 'edit') return '当前处于「设定创作」模式，仅允许新增设定方向（标记达成需切至「设定编辑」）';
    if (op.sym === '+' && op.cat && isCatOff(op.cat)) return '分类「' + op.cat + '」已停用，已拦截新增方向';
    return '';
  }
  function assistParseReply(raw, perm, base, mode, bp) {
    const useMode = assistNormMode(mode);
    const cleaned = assistStripThink(raw);
    const weMatches = [];
    const deMatches = [];
    const bpMatches = [];
    const nxMatches = [];
    let text = cleaned.replace(/<world_edit>([\s\S]*?)<\/world_edit>/gi, (_, b) => {
      weMatches.push(String(b || ''));
      return '';
    });
    text = text.replace(/<dir_edit>([\s\S]*?)<\/dir_edit>/gi, (_, b) => {
      deMatches.push(String(b || ''));
      return '';
    });
    if (useMode === 'story') {
      text = text.replace(/<blueprint_edit>([\s\S]*?)<\/blueprint_edit>/gi, (_, b) => {
        bpMatches.push(String(b || ''));
        return '';
      });
      text = text.replace(/<next_edit>([\s\S]*?)<\/next_edit>/gi, (_, b) => {
        nxMatches.push(String(b || ''));
        return '';
      });
    }
    text = text.replace(/\n{3,}/g, '\n\n').trim();
    const worldLines = [];
    const blocked = [];
    const dirOps = [];
    const bpOps = [];
    let nextPatch = null;
    for (const block of weMatches) {
      for (const ln of block.split(/\r?\n/)) {
        const s = String(ln || '').trim();
        if (!s) continue;
        if (worldLines.length >= ASSIST_MAX_OPS) {
          blocked.push({ raw: s, why: '超出单次上限 ' + ASSIST_MAX_OPS + ' 行' });
          continue;
        }
        if (typeof isAtLine === 'function' && isAtLine(s)) {
          blocked.push({ raw: s, why: '当前助手仅操作设定条目与设定方向，不改剧情/玩家账目' });
          continue;
        }
        const op = weParseLine(s);
        if (!op) continue;
        const why = assistFilterWorldOp(op, perm, base);
        if (why) blocked.push({ raw: s, why });
        else worldLines.push(s);
      }
    }
    for (const block of deMatches) {
      for (const ln of block.split(/\r?\n/)) {
        const s = String(ln || '').trim();
        if (!s) continue;
        if (dirOps.length >= ASSIST_MAX_OPS) {
          blocked.push({ raw: s, why: '方向提案超出单次上限' });
          continue;
        }
        const op = assistParseDirLine(s);
        if (!op) continue;
        const why = assistFilterDirOp(op, perm);
        if (why) blocked.push({ raw: s, why });
        else dirOps.push(op);
      }
    }
    if (useMode === 'story') {
      const bpCur = bp || ((typeof readBlueprint === 'function') ? readBlueprint() : null);
      for (const block of bpMatches) {
        for (const ln of block.split(/\r?\n/)) {
          const s = String(ln || '').trim();
          if (!s) continue;
          if (bpOps.length >= ASSIST_MAX_OPS) {
            blocked.push({ raw: s, why: '蓝图提案超出单次上限' });
            continue;
          }
          const op = (typeof bpParseEditLine === 'function') ? bpParseEditLine(s) : null;
          if (!op) continue;
          const why = (typeof bpFilterEditOp === 'function') ? bpFilterEditOp(op, perm, bpCur) : '';
          if (why) blocked.push({ raw: s, why });
          else bpOps.push(op);
        }
      }
      for (const block of nxMatches) {
        const np = (typeof bpParseNextBlock === 'function') ? bpParseNextBlock(block) : null;
        if (!np) continue;
        if (perm === 'read') {
          blocked.push({ raw: '<next_edit>（' + np.beats.length + ' 拍）', why: '当前处于「仅讨论」模式，已拦截下一步剧情节拍提案' });
        } else {
          if (!nextPatch) nextPatch = { mode: np.mode, beats: np.beats.slice(0, NEXT_BEAT_MAX) };
          else nextPatch.beats = nextPatch.beats.concat(np.beats).slice(0, NEXT_BEAT_MAX);
        }
      }
    }
    const hasProposal = worldLines.length > 0 || dirOps.length > 0 || bpOps.length > 0 || !!nextPatch || blocked.length > 0;
    const storyNow = (typeof readStory === 'function') ? readStory() : null;
    const bpNow = bp || ((typeof readBlueprint === 'function') ? readBlueprint() : null);
    const proposal = hasProposal ? {
      id: assistNewId('ap'),
      perm,
      mode: useMode,
      baseSig: useMode === 'story' ? assistStateSig(base, bpNow, storyNow) : weStable(normBase(base)),
      worldLines,
      dirOps,
      bpOps,
      nextPatch,
      blocked,
      applied: false,
      undone: false,
      appliedAt: 0,
      appliedSummary: '',
    } : null;
    return { text: text || (proposal ? '已为你整理好以下待审核变更单，请核对勾选后应用：' : ''), proposal };
  }

  /* ---- 沙盒预演、勾选应用与一键撤销 ---- */
  function assistGetChecks(proposal) {
    if (!proposal) return { w: {}, d: {}, b: {}, n: {} };
    if (!assistChecks[proposal.id]) {
      const w = {}, d = {}, b = {}, n = {};
      (proposal.worldLines || []).forEach((_, i) => { w[i] = true; });
      (proposal.dirOps || []).forEach((_, i) => { d[i] = true; });
      (proposal.bpOps || []).forEach((_, i) => { b[i] = true; });
      ((proposal.nextPatch && proposal.nextPatch.beats) || []).forEach((_, i) => { n[i] = true; });
      assistChecks[proposal.id] = { w, d, b, n };
    } else {
      if (!assistChecks[proposal.id].b) {
        assistChecks[proposal.id].b = {};
        (proposal.bpOps || []).forEach((_, i) => { assistChecks[proposal.id].b[i] = true; });
      }
      if (!assistChecks[proposal.id].n) {
        assistChecks[proposal.id].n = {};
        ((proposal.nextPatch && proposal.nextPatch.beats) || []).forEach((_, i) => { assistChecks[proposal.id].n[i] = true; });
      }
    }
    return assistChecks[proposal.id];
  }
  function assistCatCount(base, catName, subName) {
    const nm = String(catName || '').trim();
    if (!nm || !base) return 0;
    const c = (base.cats || []).find((x) => String(x.name || '').trim() === nm);
    if (!c) return 0;
    let items = (c.items || []).filter((it) => it && !it.rel && !isPlayerItem(it));
    const sn = String(subName || '').trim();
    if (sn && nm !== '地理环境') items = items.filter((it) => String(it.sub || '') === sn);
    return items.length;
  }
  function assistApplyDirOpsToList(goals, dirOps, base) {
    const next = normGoals(JSON.parse(JSON.stringify(goals || { v: 4, list: [] })));
    const statuses = [];
    let changed = false;
    for (const op of (dirOps || [])) {
      if (op.sym === '+') {
        const item = {
          id: newId(),
          kind: op.kind || 'auto',
          text: op.text,
          cat: op.cat || '',
          sub: op.sub || '',
          need: op.kind === 'build' ? (op.need || 0) : 0,
          target: op.kind !== 'build' ? (op.target || '') : '',
          on: true,
          done: false,
          from: 0,
          base: op.kind === 'build' ? assistCatCount(base, op.cat || '', op.sub || '') : 0,
        };
        const beforeLen = next.list.length;
        next.list.push(item);
        const normed = normGoals(next);
        if (normed.list.length === beforeLen) {
          statuses.push({ op, ok: false, why: '已有相同设定方向，跳过重复' });
        } else {
          next.list = normed.list;
          changed = true;
          statuses.push({ op, ok: true, label: '新增方向：' + op.text });
        }
      } else if (op.sym === '!') {
        const kw = String(op.text || '').trim();
        const hit = next.list.find((g) => goalAlive(g) && (String(g.text || '').indexOf(kw) >= 0 || (g.target && g.target.indexOf(kw) >= 0)));
        if (!hit) {
          statuses.push({ op, ok: false, why: '未找到匹配的活跃设定方向' });
        } else {
          hit.done = true;
          changed = true;
          statuses.push({ op, ok: true, label: '标记达成：' + hit.text });
        }
      }
    }
    return { nextGoals: next, statuses, changed };
  }
  function assistPreviewProposal(proposal, checks, base, goals, bp, story) {
    const baseNow = normBase(base);
    const work = normBase(JSON.parse(JSON.stringify(baseNow)));
    const perm = assistNormPerm(proposal && proposal.perm);
    const isStory = !!(proposal && proposal.mode === 'story');
    const bpNow = bp || ((typeof readBlueprint === 'function') ? readBlueprint() : null);
    const storyNow = story || ((typeof readStory === 'function') ? readStory() : null);
    const chk = checks || assistGetChecks(proposal);
    const curSig = isStory ? assistStateSig(baseNow, bpNow, storyNow) : weStable(baseNow);
    const stale = !!(proposal && proposal.baseSig && curSig !== proposal.baseSig && weStable(baseNow) !== proposal.baseSig);
    const worldItems = [];
    const selectedOps = [];
    (proposal.worldLines || []).forEach((raw, idx) => {
      const checked = chk.w[idx] !== false;
      const op = weParseLine(raw);
      const filterWhy = assistFilterWorldOp(op, perm, work);
      const item = { idx, raw, checked, ok: true, skipWhy: '', label: raw };
      if (!checked) {
        item.ok = false;
        item.skipWhy = '未勾选';
      } else if (filterWhy) {
        item.ok = false;
        item.skipWhy = filterWhy;
      } else if (op) {
        const rOne = weApply([op], {
          allowAdd: true, manual: true, base: work, dry: true, noFx: true, silent: true,
          maxOps: ASSIST_MAX_OPS, maxNew: ASSIST_MAX_OPS,
          allowAuthorPlan: isStory,
        });
        if (rOne.done && rOne.done.length) {
          const d0 = rOne.done[0];
          const fmt = weFormatOpLabel(raw, d0.title, d0.updated);
          item.label = fmt.brief || raw;
          item.body = fmt.body || '';
          selectedOps.push(op);
        } else {
          item.ok = false;
          item.skipWhy = (rOne.skip && rOne.skip[0] && rOne.skip[0].why) || '无改动或前置条目未勾选';
        }
      }
      worldItems.push(item);
    });
    const diff = maintDiff(baseNow, work);
    const selDirOps = [];
    const dirItems = [];
    (proposal.dirOps || []).forEach((op, idx) => {
      const checked = chk.d[idx] !== false;
      const fWhy = assistFilterDirOp(op, perm);
      if (!checked) {
        dirItems.push({ idx, op, checked: false, ok: false, skipWhy: '未勾选' });
      } else if (fWhy) {
        dirItems.push({ idx, op, checked: true, ok: false, skipWhy: fWhy });
      } else {
        selDirOps.push(op);
        dirItems.push({ idx, op, checked: true, ok: true, skipWhy: '' });
      }
    });
    const dirRes = assistApplyDirOpsToList(goals, selDirOps, work);
    let dPtr = 0;
    for (const di of dirItems) {
      if (di.checked && di.ok) {
        const st = dirRes.statuses[dPtr++];
        if (st && !st.ok) { di.ok = false; di.skipWhy = st.why; }
      }
    }

    const bpItems = [];
    const selBpOps = [];
    (proposal.bpOps || []).forEach((op, idx) => {
      const checked = (!chk.b || chk.b[idx] !== false);
      const fWhy = (typeof bpFilterEditOp === 'function') ? bpFilterEditOp(op, perm, bpNow) : '';
      if (!checked) {
        bpItems.push({ idx, op, checked: false, ok: false, skipWhy: '未勾选', label: op.raw || '' });
      } else if (fWhy) {
        bpItems.push({ idx, op, checked: true, ok: false, skipWhy: fWhy, label: op.raw || '' });
      } else {
        selBpOps.push(op);
        bpItems.push({ idx, op, checked: true, ok: true, skipWhy: '', label: op.raw || '' });
      }
    });
    const bpRes = (selBpOps.length && typeof bpApplyEditOps === 'function')
      ? bpApplyEditOps(bpNow, selBpOps, perm)
      : { nextBp: bpNow, statuses: [], changed: false, diffSummary: [] };
    let bPtr = 0;
    for (const bi of bpItems) {
      if (bi.checked && bi.ok) {
        const st = bpRes.statuses[bPtr++];
        if (st) {
          if (st.label) bi.label = st.label;
          if (Array.isArray(st.details) && st.details.length) bi.details = st.details;
          if (!st.ok) { bi.ok = false; bi.skipWhy = st.why || '无改动'; }
        }
      }
    }

    const nextItems = [];
    const selBeats = [];
    const np = proposal.nextPatch || null;
    if (np && Array.isArray(np.beats)) {
      np.beats.forEach((beat, idx) => {
        const checked = (!chk.n || chk.n[idx] !== false);
        const ok = checked && perm !== 'read';
        const actor = String(beat.actor != null ? beat.actor : (beat.who || '')).trim().slice(0, 30);
        nextItems.push({
          idx,
          beat,
          checked,
          ok,
          skipWhy: !checked ? '未勾选' : (perm === 'read' ? '仅讨论模式拦截' : ''),
          label: '[' + (actor ? (actor + ' · ') : '') + beat.type + '] ' + beat.text,
        });
        if (ok) selBeats.push({ id: beat.id || newId(), type: beat.type, actor, text: beat.text });
      });
    }
    const nextChanged = selBeats.length > 0;
    const worldChanged = weStable(baseNow) !== weStable(work);
    const bpChanged = !!bpRes.changed;
    return {
      stale,
      work,
      nextGoals: dirRes.nextGoals,
      nextBp: bpRes.nextBp,
      nextBeatPatch: nextChanged ? { mode: (np && np.mode === 'append') ? 'append' : 'replace', beats: selBeats } : null,
      diff,
      bpDiff: bpRes.diffSummary || [],
      worldItems,
      dirItems,
      bpItems,
      nextItems,
      worldChanged,
      dirChanged: dirRes.changed,
      bpChanged,
      nextChanged,
      canApply: (worldChanged || dirRes.changed || bpChanged || nextChanged) && !proposal.applied,
    };
  }
  function assistFindProposal(proposalId) {
    const ch = assistReadChat();
    for (const m of ch.msgs) {
      if (m.proposal && m.proposal.id === proposalId) return { chat: ch, msg: m, proposal: m.proposal };
    }
    return null;
  }
  function assistApplyProposal(proposalId, opts) {
    opts = opts || {};
    const found = assistFindProposal(proposalId);
    if (!found) return { ok: false, why: 'not_found' };
    const { chat, proposal } = found;
    if (proposal.applied) return { ok: false, why: 'already_applied' };
    const baseNow = normBase(readBase());
    const goalsNow = readGoals();
    const bpNow = (typeof readBlueprint === 'function') ? readBlueprint() : null;
    const storyNow = (typeof readStory === 'function') ? readStory() : null;
    if (opts.expectedRaw) {
      const matchLegacy = weStable(baseNow) === opts.expectedRaw;
      const matchFull = assistStateSig(baseNow, bpNow, storyNow) === opts.expectedRaw;
      if (!matchLegacy && !matchFull) {
        toast('warning', '数据刚发生变化，请重新确认变更单后再应用。');
        try { paintAssistSheet(); } catch (e) {}
        return { ok: false, why: 'stale' };
      }
    }
    const checks = opts.checks || assistGetChecks(proposal);
    const prev = assistPreviewProposal(proposal, checks, baseNow, goalsNow, bpNow, storyNow);
    if (!prev.worldChanged && !prev.dirChanged && !prev.bpChanged && !prev.nextChanged) {
      toast('info', '当前勾选的条目没有可应用的变更。');
      return { ok: false, why: 'no_changes' };
    }
    const worldDoneN = prev.worldItems.filter((x) => x.checked && x.ok).length;
    const dirDoneN = prev.dirItems.filter((x) => x.checked && x.ok).length;
    const bpDoneN = prev.bpItems.filter((x) => x.checked && x.ok).length;
    const nxDoneN = prev.nextItems.filter((x) => x.checked && x.ok).length;
    const summary = [
      bpDoneN ? ('蓝图 ' + bpDoneN + ' 项') : '',
      nxDoneN ? ('节拍 ' + nxDoneN + ' 拍') : '',
      worldDoneN ? ('设定 ' + worldDoneN + ' 项') : '',
      dirDoneN ? ('方向 ' + dirDoneN + ' 项') : '',
    ].filter(Boolean).join(' · ') || '无变更';
    assistWriteSnap({
      proposalId: proposal.id,
      base: JSON.parse(JSON.stringify(baseNow)),
      goals: JSON.parse(JSON.stringify(goalsNow)),
      blueprint: bpNow ? JSON.parse(JSON.stringify(bpNow)) : null,
      storyNext: (storyNow && storyNow.next) ? JSON.parse(JSON.stringify(storyNow.next)) : null,
      at: Date.now(),
      summary,
    });
    if (prev.worldChanged) {
      writeBase(prev.work);
    }
    if (prev.dirChanged) {
      writeGoals(prev.nextGoals);
    }
    if (prev.bpChanged && typeof writeBlueprint === 'function' && prev.nextBp) {
      writeBlueprint(prev.nextBp);
    }
    if (prev.nextChanged && prev.nextBeatPatch && typeof writeStory === 'function' && storyNow) {
      const st = readStory();
      const baseBeats = (prev.nextBeatPatch.mode === 'append' && Array.isArray(st.next.beats)) ? st.next.beats.slice() : [];
      const mergedRaw = baseBeats.concat(prev.nextBeatPatch.beats).slice(0, NEXT_BEAT_MAX);
      const merged = (typeof storyNextBeatsNorm === 'function') ? storyNextBeatsNorm(mergedRaw) : mergedRaw;
      st.next = { text: storyNextTextOf(merged), beats: merged, keep: !!st.next.keep, at: Date.now() };
      writeStory(st);
      UI.nextDraft = null;
    }
    proposal.applied = true;
    proposal.undone = false;
    proposal.appliedAt = Date.now();
    proposal.appliedSummary = summary;
    assistWriteChat(chat);
    try { inject(); } catch (e) {}
    try { rerender(); } catch (e) {}
    try { paintAssistSheet(); } catch (e) {}
    toast('success', '已应用助手变更单：' + summary);
    return { ok: true, summary, worldChanged: prev.worldChanged, dirChanged: prev.dirChanged, bpChanged: prev.bpChanged, nextChanged: prev.nextChanged };
  }
  function assistUndoLast(proposalId) {
    const snap = assistReadSnap();
    if (!snap) { toast('info', '没有可撤销的助手应用记录。'); return { ok: false, why: 'no_snap' }; }
    if (proposalId && snap.proposalId !== proposalId) {
      toast('warning', '只能撤销最近一次助手应用。');
      return { ok: false, why: 'mismatch' };
    }
    writeBase(normBase(snap.base));
    writeGoals(normGoals(snap.goals));
    if (snap.blueprint && typeof writeBlueprint === 'function') {
      writeBlueprint(bpNorm(snap.blueprint));
    }
    if (snap.storyNext && typeof writeStory === 'function') {
      const st = readStory();
      st.next = snap.storyNext;
      writeStory(st);
      UI.nextDraft = null;
    }
    const found = assistFindProposal(snap.proposalId);
    if (found) {
      found.proposal.applied = false;
      found.proposal.undone = true;
      found.proposal.appliedAt = 0;
      assistWriteChat(found.chat);
    }
    assistWriteSnap(null);
    try { inject(); } catch (e) {}
    try { rerender(); } catch (e) {}
    try { paintAssistSheet(); } catch (e) {}
    toast('success', '已撤销助手应用：' + (snap.summary || '数据已原子还原'));
    return { ok: true };
  }

  /* ---- 发送对话 ---- */
  async function assistSend(text, opts) {
    opts = opts || {};
    const msgText = String(text == null ? '' : text).trim();
    if (!msgText) return { ok: false, why: 'empty' };
    if (assistBusy) { toast('info', '助手正在回复，请稍等…'); return { ok: false, why: 'busy' }; }
    if (isLegacyChat()) { toast('warning', '旧结构（只读）不支持设定助手。'); return { ok: false, why: 'legacy' }; }
    const chatKey0 = orgChatKey();
    const ch = assistReadChat();
    const perm = opts.perm ? assistNormPerm(opts.perm) : ch.perm;
    const mode = opts.mode ? assistNormMode(opts.mode) : ch.mode;
    ch.perm = perm;
    ch.mode = mode;
    const baseNow = normBase(readBase());
    const goalsNow = readGoals();
    const bpNow = (typeof readBlueprint === 'function') ? readBlueprint() : null;
    const storyNow = (typeof readStory === 'function') ? readStory() : null;
    const turnMsgs = ch.msgs.slice(-20).map((m) => ({
      role: m.role,
      content: m.content,
    })).concat([{ role: 'user', content: msgText }]);
    const sys = mode === 'story'
      ? assistStorySystemPrompt(perm, baseNow, goalsNow, bpNow, storyNow, turnMsgs)
      : assistSystemPrompt(perm, baseNow, goalsNow, turnMsgs);

    assistBusy = true;
    assistLastErr = '';
    const ctrl = (typeof AbortController === 'function') ? new AbortController() : null;
    assistAbortCtrl = ctrl;
    ch.msgs.push({ id: assistNewId('am'), role: 'user', content: msgText, at: Date.now() });
    assistWriteChat(ch);
    assistDraftInput = '';
    try { paintAssistSheet(); } catch (e) {}

    try {
      const rawTxt = await orgCallModel(sys, msgText, {
        messages: turnMsgs,
        ...(ctrl ? { signal: ctrl.signal } : {}),
      });
      if (chatKey0 && orgChatKey() !== chatKey0) return { ok: false, why: 'chat_changed' };
      if (ctrl && ctrl.signal.aborted) return { ok: false, why: 'aborted' };
      const parsed = assistParseReply(rawTxt, perm, normBase(readBase()), mode, (typeof readBlueprint === 'function') ? readBlueprint() : null);
      const ch2 = assistReadChat();
      ch2.msgs.push({
        id: assistNewId('am'),
        role: 'assistant',
        content: parsed.text,
        at: Date.now(),
        ...(parsed.proposal ? { proposal: parsed.proposal } : {}),
      });
      assistWriteChat(ch2);
      if (parsed.proposal) assistGetChecks(parsed.proposal);
      return { ok: true, proposal: parsed.proposal, text: parsed.text };
    } catch (e) {
      if (e && e.name === 'AbortError') {
        assistLastErr = '已停止生成';
        return { ok: false, why: 'aborted' };
      }
      const errMsg = String((e && e.message) || e).slice(0, 180);
      assistLastErr = errMsg;
      toast('warning', '助手调用失败：' + errMsg);
      return { ok: false, why: errMsg };
    } finally {
      if (assistAbortCtrl === ctrl) assistAbortCtrl = null;
      assistBusy = false;
      try { paintAssistSheet(); } catch (e) {}
    }
  }

  /* ---- 抽屉 UI ---- */
  function assistProposalCardHtml(proposal, snap) {
    const baseNow = normBase(readBase());
    const goalsNow = readGoals();
    const bpNow = (typeof readBlueprint === 'function') ? readBlueprint() : null;
    const storyNow = (typeof readStory === 'function') ? readStory() : null;
    const checks = assistGetChecks(proposal);
    const prev = assistPreviewProposal(proposal, checks, baseNow, goalsNow, bpNow, storyNow);
    const canUndo = !!(snap && snap.proposalId === proposal.id);
    const pid = esc(proposal.id);
    const isStory = proposal.mode === 'story';
    const permMetaMap = isStory ? ASSIST_STORY_PERM_META : ASSIST_PERM_META;
    const modeTag = isStory ? '编剧共创 · ' : '';
    const headState = proposal.applied
      ? ('已应用（' + esc(proposal.appliedSummary || '') + '）')
      : (proposal.undone ? '已撤销（可重新勾选应用）' : ('待审核变更单 · ' + modeTag + esc((permMetaMap[proposal.perm] || {}).label || proposal.perm)));
    const hasAnyRow = !!((proposal.worldLines && proposal.worldLines.length)
      || (proposal.dirOps && proposal.dirOps.length)
      || (proposal.bpOps && proposal.bpOps.length)
      || (proposal.nextPatch && proposal.nextPatch.beats && proposal.nextPatch.beats.length));
    let h = '<div class="sjda-assistcard' + (proposal.applied ? ' is-applied' : '') + '" data-sjda-assistcard="' + pid + '">';
    h += '<div class="sjda-assistcard-h"><b>' + headState + '</b>';
    if (!proposal.applied && hasAnyRow) {
      h += '<span class="sjda-grow"></span>'
        + '<button class="sjda-mini" data-sjda-assistall="' + pid + '" data-v="1">全选</button>'
        + '<button class="sjda-mini" data-sjda-assistall="' + pid + '" data-v="0">全不选</button>';
    }
    h += '</div>';
    if (prev.stale && !proposal.applied) {
      h += '<div class="sjda-assiststale">数据已变化，以下预览已按最新状态重算。</div>';
    }
    if (prev.bpItems && prev.bpItems.length) {
      h += '<div class="sjda-assistsec"><div class="sjda-assistsect">长篇蓝图（' + prev.bpItems.length + '）</div>';
      for (const bi of prev.bpItems) {
        h += '<label class="sjda-assistrow' + (bi.ok ? '' : ' is-skip') + '">'
          + '<input type="checkbox" data-sjda-assistchk="b:' + pid + ':' + bi.idx + '"' + (bi.checked ? ' checked' : '') + (proposal.applied ? ' disabled' : '') + '>'
          + '<span class="sjda-assistrow-t">' + esc(bi.label || bi.op.raw) + (bi.skipWhy ? (' <em class="sjda-assistwhy">（' + esc(bi.skipWhy) + '）</em>') : '') + '</span>'
          + '</label>';
      }
      h += '</div>';
    }
    if (prev.nextItems && prev.nextItems.length) {
      const mLbl = (proposal.nextPatch && proposal.nextPatch.mode === 'append') ? '追加' : '替换';
      h += '<div class="sjda-assistsec"><div class="sjda-assistsect">下一步剧情节拍 · ' + mLbl + '（' + prev.nextItems.length + '）</div>';
      for (const ni of prev.nextItems) {
        h += '<label class="sjda-assistrow' + (ni.ok ? '' : ' is-skip') + '">'
          + '<input type="checkbox" data-sjda-assistchk="n:' + pid + ':' + ni.idx + '"' + (ni.checked ? ' checked' : '') + (proposal.applied ? ' disabled' : '') + '>'
          + '<span class="sjda-assistrow-t">' + esc(ni.label) + (ni.skipWhy ? (' <em class="sjda-assistwhy">（' + esc(ni.skipWhy) + '）</em>') : '') + '</span>'
          + '</label>';
      }
      h += '</div>';
    }
    if (prev.worldItems.length) {
      h += '<div class="sjda-assistsec"><div class="sjda-assistsect">设定条目 / 关系（' + prev.worldItems.length + '）</div>';
      for (const it of prev.worldItems) {
        const bodyBit = (!it.skipWhy && it.body) ? (' <em class="sjda-assistwhy">· ' + esc(String(it.body).slice(0, 72)) + '</em>') : '';
        h += '<label class="sjda-assistrow' + (it.ok ? '' : ' is-skip') + '">'
          + '<input type="checkbox" data-sjda-assistchk="w:' + pid + ':' + it.idx + '"' + (it.checked ? ' checked' : '') + (proposal.applied ? ' disabled' : '') + '>'
          + '<span class="sjda-assistrow-t">' + esc(it.label || it.raw) + bodyBit + (it.skipWhy ? (' <em class="sjda-assistwhy">（' + esc(it.skipWhy) + '）</em>') : '') + '</span>'
          + '</label>';
      }
      h += '</div>';
    }
    if (prev.dirItems.length) {
      h += '<div class="sjda-assistsec"><div class="sjda-assistsect">设定方向（' + prev.dirItems.length + '）</div>';
      for (const di of prev.dirItems) {
        const lbl = (di.op.sym === '!' ? '标记达成：' : '新增方向：') + di.op.text + (di.op.cat ? ('（' + di.op.cat + (di.op.sub ? ('·' + di.op.sub) : '') + '）') : '');
        h += '<label class="sjda-assistrow' + (di.ok ? '' : ' is-skip') + '">'
          + '<input type="checkbox" data-sjda-assistchk="d:' + pid + ':' + di.idx + '"' + (di.checked ? ' checked' : '') + (proposal.applied ? ' disabled' : '') + '>'
          + '<span class="sjda-assistrow-t">' + esc(lbl) + (di.skipWhy ? (' <em class="sjda-assistwhy">（' + esc(di.skipWhy) + '）</em>') : '') + '</span>'
          + '</label>';
      }
      h += '</div>';
    }
    const df = prev.diff || {};
    const dAdded = Array.isArray(df.added) ? df.added : [];
    const dChanged = Array.isArray(df.changed) ? df.changed : [];
    const dRelAdd = Array.isArray(df.relsAdded) ? df.relsAdded : [];
    const dRelRem = Array.isArray(df.relsRemoved) ? df.relsRemoved : [];
    const bpDetItems = (prev.bpItems || []).filter((bi) => bi.checked && bi.ok && Array.isArray(bi.details) && bi.details.length);
    const dTotal = dAdded.length + dChanged.length + dRelAdd.length + dRelRem.length + bpDetItems.length;
    if (!proposal.applied && dTotal > 0) {
      h += '<details class="sjda-assistdet"><summary>变更明细预览（' + dTotal + ' 项）</summary>';
      for (const bi of bpDetItems) {
        h += '<div class="sjda-assistdiff"><b>' + esc(bi.label || bi.op.raw) + '</b>';
        for (const dl of bi.details) {
          h += '<div>' + esc(String(dl).slice(0, 180)) + '</div>';
        }
        h += '</div>';
      }
      for (const ad of dAdded) {
        h += '<div class="sjda-assistdiff"><b>＋ ' + esc(ad.cat + (ad.sub ? ('·' + ad.sub) : '') + ' · ' + ad.title) + '</b>'
          + (ad.fields ? ('<div>' + esc(String(ad.fields).slice(0, 140)) + '</div>') : '') + '</div>';
      }
      for (const ch of dChanged) {
        h += '<div class="sjda-assistdiff"><b>～ ' + esc(ch.cat + ' · ' + ch.title) + '</b>';
        for (const f of (ch.fields || []).concat(ch.ctrls || [])) {
          h += '<div>' + esc(f.k) + '：' + esc(String(f.old || '空').slice(0, 60)) + ' → <b>' + esc(String(f.new || '空').slice(0, 60)) + '</b></div>';
        }
        h += '</div>';
      }
      for (const ra of dRelAdd) {
        const roles = [ra.ab ? (ra.a + ':' + ra.ab) : '', ra.ba ? (ra.b + ':' + ra.ba) : ''].filter(Boolean).join(' / ');
        h += '<div class="sjda-assistdiff"><b>＋ 关系 · ' + esc(ra.a + ' ↔ ' + ra.b + (ra.label ? (' [' + ra.label + ']') : '')) + '</b>'
          + (roles ? ('<div>' + esc(roles) + '</div>') : '') + '</div>';
      }
      for (const rr of dRelRem) {
        const roles = [rr.ab ? (rr.a + ':' + rr.ab) : '', rr.ba ? (rr.b + ':' + rr.ba) : ''].filter(Boolean).join(' / ');
        h += '<div class="sjda-assistdiff"><b>－ 关系 · ' + esc(rr.a + ' ↔ ' + rr.b + (rr.label ? (' [' + rr.label + ']') : '')) + '</b>'
          + (roles ? ('<div>' + esc(roles) + '</div>') : '') + '</div>';
      }
      h += '</details>';
    }
    if (proposal.blocked && proposal.blocked.length) {
      h += '<details class="sjda-assistdet is-warn"><summary>已按权限拦截 ' + proposal.blocked.length + ' 条</summary>';
      for (const b of proposal.blocked) {
        h += '<div class="sjda-assistdiff">' + esc(b.raw) + ' — <span class="sjda-assistwhy">' + esc(b.why) + '</span></div>';
      }
      h += '</details>';
    }
    const applySig = isStory ? assistStateSig(baseNow, bpNow, storyNow) : weStable(baseNow);
    h += '<div class="sjda-assistcard-f">';
    if (!proposal.applied) {
      h += '<button class="sjda-btn sjda-btn-primary" data-sjda-assistapply="' + pid + '" data-sig="' + esc(applySig) + '"' + (prev.canApply ? '' : ' disabled') + '>确认应用</button>';
    }
    if (canUndo) {
      h += '<button class="sjda-btn" data-sjda-assistundo="' + pid + '">撤销本次应用</button>';
    }
    h += '</div></div>';
    return h;
  }
  function assistBodyHtml() {
    const ch = assistReadChat();
    const snap = assistReadSnap();
    const isStory = ch.mode === 'story';
    const permMetaMap = isStory ? ASSIST_STORY_PERM_META : ASSIST_PERM_META;
    const permMeta = permMetaMap[ch.perm] || permMetaMap.create;
    const modelLbl = orgModelLabel() || '当前主模型';
    let h = '<div class="sjda-assisttop">'
      + '<div class="sjda-assistmodes">'
      + '<button class="sjda-assistpill' + (!isStory ? ' is-on' : '') + '" data-sjda-assistmode="world">设定共创</button>'
      + '<button class="sjda-assistpill' + (isStory ? ' is-on' : '') + '" data-sjda-assistmode="story">编剧共创</button>'
      + '</div>'
      + '<span class="sjda-grow"></span>'
      + '<button class="sjda-mini" data-sjda-assistclear="1">清空</button>'
      + '</div>'
      + '<div class="sjda-assisttop" style="padding-top:0">'
      + '<div class="sjda-assistperms">'
      + ASSIST_PERMS.map((p) => {
          const m = permMetaMap[p];
          return '<button class="sjda-assistpill' + (ch.perm === p ? ' is-on' : '') + '" data-sjda-assistperm="' + p + '">' + esc(m.label) + '</button>';
        }).join('')
      + '</div></div>'
      + '<div class="sjda-assistmeta">' + esc(permMeta.hint) + ' · 模型：' + esc(modelLbl) + '</div>'
      + '<div class="sjda-assistmsgs" data-sjda-assistmsgs="1">';
    if (!ch.msgs.length) {
      if (isStory) {
        const sq1 = '我有以下故事想法，请帮我起草总纲、第一幕节点和 2 条伏笔（<blueprint_edit>）：';
        const sq2 = '结合当前场景和最近剧情，帮我设计 3 条下一步剧情节拍草案（<next_edit>，模式:替换）';
        h += '<div class="sjda-assistempty">编剧共创模式会读取你的<b>完整长篇蓝图（含幕后真相）</b>、当前场景、最近正文与人物长期规划；所有变更先审单勾选再落盘。'
          + '<div class="sjda-assistquicks">'
          + '<button class="sjda-mini" data-sjda-assistquick="' + esc(sq1) + '">示例：起草蓝图</button>'
          + '<button class="sjda-mini" data-sjda-assistquick="' + esc(sq2) + '">示例：拆下一步节拍</button>'
          + '</div></div>';
      } else {
        const q1 = '帮我设计一个门派或组织，配套首领、驻地、代表器物和相互关系';
        const q2 = '根据我目前的设定库，推荐 2 个可以补充的冲突点和设定方向';
        h += '<div class="sjda-assistempty">和副 API 多轮聊需求，满意后再整理成「待审核变更单」勾选落盘（不会自动改库）。'
          + '<div class="sjda-assistquicks">'
          + '<button class="sjda-mini" data-sjda-assistquick="' + esc(q1) + '">示例：成套设计组织</button>'
          + '<button class="sjda-mini" data-sjda-assistquick="' + esc(q2) + '">示例：推荐补充方向</button>'
          + '</div></div>';
      }
    } else {
      for (const m of ch.msgs) {
        h += '<div class="sjda-assistmsg is-' + m.role + '">'
          + (m.content ? ('<div class="sjda-assistbubble">' + esc(m.content).replace(/\n/g, '<br>') + '</div>') : '')
          + (m.proposal ? assistProposalCardHtml(m.proposal, snap) : '')
          + '</div>';
      }
    }
    if (assistBusy) {
      h += '<div class="sjda-assistmsg is-assistant"><div class="sjda-assistbubble is-busy">正在思考与生成提案…</div></div>';
    }
    if (assistLastErr) {
      h += '<div class="sjda-assiststale">' + esc(assistLastErr) + '</div>';
    }
    const quicksHtml = isStory
      ? '<button class="sjda-mini" data-sjda-assistquick="请把刚才讨论的剧情方案整理成可审核的蓝图变更单（<blueprint_edit>）。">整理蓝图变更单</button>'
        + '<button class="sjda-mini" data-sjda-assistquick="玩家最近的行动有些跑偏，请结合当前场景与最近正文顺势调整后续大纲或节点（<blueprint_edit>）。">玩家跑偏顺势改纲</button>'
        + '<button class="sjda-mini" data-sjda-assistquick="请把刚才敲定的桥段拆成 2–4 条下一步剧情节拍草案（<next_edit>，模式:追加）。">拆成下一步节拍</button>'
        + '<button class="sjda-mini" data-sjda-assistquick="请为本段剧情配套补充相关新设定或修订人物长期规划（<world_edit>）。">配套建设定与规划</button>'
      : '<button class="sjda-mini" data-sjda-assistquick="请把刚才讨论的方案整理成可审核的变更单（<world_edit>）。">📋 整理成变更单</button>'
        + '<button class="sjda-mini" data-sjda-assistquick="请把刚才讨论的方案转为设定方向（<dir_edit>）。">🧭 转为设定方向</button>';
    const ph = isStory ? '说说你的故事想法、想怎么调整大纲或拆节拍…（Ctrl+Enter 发送）' : '说说想创什么设定或想怎么改…（Ctrl+Enter 发送）';
    h += '</div>'
      + '<div class="sjda-assistfoot">'
      + '<div class="sjda-assistquicks">' + quicksHtml + '</div>'
      + '<div class="sjda-assistcomposer">'
      + '<textarea class="sjda-textarea sjda-assistin" data-sjda-assistin="1" rows="2" placeholder="' + ph + '">' + esc(assistDraftInput) + '</textarea>'
      + (assistBusy
        ? '<button class="sjda-btn" data-sjda-assiststop="1">停止</button>'
        : '<button class="sjda-btn sjda-btn-primary" data-sjda-assistsend="1">发送</button>')
      + '</div></div>';
    return h;
  }
  function paintAssistSheet() {
    const sh = sheetEl();
    if (!sh) return;
    const body = sh.querySelector('[data-sjda-assistwrap="1"]');
    if (!body) return;
    const titleEl = sh.querySelector('.sjda-sheettitle');
    if (titleEl) {
      titleEl.textContent = assistReadChat().mode === 'story' ? '副 API 编剧共创助手' : '副 API 设定助手';
    }
    const msgsBefore = sh.querySelector('[data-sjda-assistmsgs="1"]');
    const inpBefore = sh.querySelector('[data-sjda-assistin="1"]');
    if (inpBefore) assistDraftInput = inpBefore.value;
    body.innerHTML = assistBodyHtml();
    const msgsAfter = sh.querySelector('[data-sjda-assistmsgs="1"]');
    if (msgsAfter) { try { msgsAfter.scrollTop = msgsAfter.scrollHeight; } catch (e) {} }
    void msgsBefore;
  }
  function openAssistSheet(entry, opts) {
    opts = opts || {};
    assistEntryCtx = entry || '';
    const ch = assistReadChat();
    let dirty = false;
    if (entry === 'story' || entry === 'blueprint') {
      if (ch.mode !== 'story') { ch.mode = 'story'; dirty = true; }
      if (ch.perm === 'read') { ch.perm = 'create'; dirty = true; }
    } else if (entry === 'dir') {
      if (ch.mode !== 'world') { ch.mode = 'world'; dirty = true; }
      if (ch.perm === 'read') { ch.perm = 'create'; dirty = true; }
    }
    if (dirty) assistWriteChat(ch);
    if (opts.prefill != null) assistDraftInput = String(opts.prefill);
    const sh = openSheet({
      title: assistReadChat().mode === 'story' ? '副 API 编剧共创助手' : '副 API 设定助手',
      body: '<div class="sjda-assistwrap" data-sjda-assistwrap="1">' + assistBodyHtml() + '</div>',
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">关闭</button>',
      onOpen: (el) => {
        const box = el.querySelector('.sjda-sheetbox');
        if (box) box.classList.add('sjda-assistbox');
        const msgs = el.querySelector('[data-sjda-assistmsgs="1"]');
        if (msgs) { try { msgs.scrollTop = msgs.scrollHeight; } catch (e) {} }
      },
    });
    if (opts.autoSend && opts.prefill && String(opts.prefill).trim()) {
      setTimeout(() => { try { assistSend(opts.prefill); } catch (e) {} }, 0);
    }
    return sh;
  }
