  function openPanel() {
    const doc = hostDoc();
    if (!doc || !doc.body) { warn('拿不到宿主 document，无法打开面板。'); return; }
    closePanel();
    /* v2.1.0（U4）：Esc 关闭 —— 面板存活期内挂，closePanel 摘除。 */
    try { const w = hostWin(); if (w) w.addEventListener('keydown', escCloseHandler, true); } catch (e) {}
    /* 每次打开都回到「设定共建」页（v1.9.0）：它是最常用的入口，
     * 而且副 API 是唯一通道 —— 开面板就该看见那个按钮。
     * 分类/条目的浏览位置也不保留：那是临时视图态，关面板即丢（与 v1.7 的约定一致）。 */
    /* 关系条目的标题/触发词是自动生成的，跟着两端条目的当前名字走。
     * 放在**打开面板**这一刻做一次（改名是低频事件；放渲染路径里会变成每轮都可能写盘）。 */
    if (!isLegacyChat()) { try { syncRels(readBase()); } catch (e) { warn('同步关系失败', e); } }
    /* 旧版自动建的 <mind_now> 隐藏正则：留在设置里是"幽灵配置"，顺手清掉。幂等。 */
    try { cleanupMindNowRegex(); } catch (e) { /* 清不掉也无妨 */ }
    UI.catId = null; UI.itemId = null; UI.mode = 'read'; UI.expanded = {}; UI.prefill = null; UI.subDraft = ''; UI.parentDraft = ''; UI.formDraft = null;
    UI.playerEdit = false; playerDraft = null;   // v5.3.2：每次打开面板回到玩家资料页（编辑态草稿不跨开合保留）
    UI.nextDraft = null;                         // v6.7.0：下一步剧情节拍草稿不跨开合保留
    UI.sumOld = false; UI.sumDone = false; UI.sumSel = []; // v6.0.0 P4 / v6.12.0：剧情页展开/勾选态不跨开合保留
    maintPreview = null; maintFormErr = '';      // v6.0.0 P5：维护预览不跨开合保留
    /* v5.0.0：默认停在玩家页；本聊天还没有玩家 → 首次自动建（名称取 <user> 名；之后不再自动同步） */
    if (!isLegacyChat() && UI.tab === 'player') ensurePlayerForPanel();

    const D = doc;
    const root = D.createElement('div');
    root.id = PANEL_ID;
    if (isDarkTheme() && root.classList) root.classList.add('sjda-dark');
    const style = D.createElement('style');
    style.textContent = PANEL_CSS;
    root.appendChild(style);
    const holder = D.createElement('div');
    holder.className = 'sjda-holder';
    holder.innerHTML = buildPanelHtml();
    root.appendChild(holder);
    /* ---------- 挂载点（v1.7.5 的关键）----------
     * 窄屏挂进酒馆自己的 `#sheld`：软键盘弹出时，**酒馆是靠收窄 #sheld 让界面整体上移的**
     * （这正是用户看到的"很自然地整体上移、中间没有缝隙"）。我们的面板只要成为它的子节点、
     * 用 position:absolute 铺满它，就会跟着一起动 —— 不用测量、不用猜键盘高度、
     * 也不用在聚焦瞬间改高度（那正是上一版闪退的原因）。
     * 桌面没有软键盘，且 #sheld 有侧栏宽度限制，所以仍挂 body（fixed 铺满窗口）。
     * 找不到 #sheld（别的 ST 版本 / 主题）时退回 body，行为等价于旧版但不会崩。 */
    const W = hostWin();
    D.body.appendChild(root);

    /* ---------- v1.12：全屏覆盖，但高度跟着酒馆 ----------
     * 盖住顶栏的做法是"挂到 body + fixed"（和社区脚本一样）；
     * 但 fixed 层本身收不到键盘变化 —— 所以**面板底边**改为读 `#sheld` 的底边：
     * 酒馆的 JS 在键盘弹出时会收窄 #sheld，我们只是把它的 bottom 抄过来。
     * 这样既不像旧版那样自己算键盘高度，也不会像纯 fixed 那样被键盘盖住下半。
     * 兜底：取不到 #sheld（别的 ST 版本 / 主题）就用窗口高度。 */
    const sheld = D.querySelector ? D.querySelector('#sheld') : null;
    const syncPanelH = () => {
      try {
        const vh = (W && W.innerHeight) || 0;
        let h = vh;
        if (sheld && typeof sheld.getBoundingClientRect === 'function') {
          const b = sheld.getBoundingClientRect().bottom;
          if (b > 0 && (!vh || b <= vh + 1)) h = b;
        }
        root.style.setProperty('--sjda-h', Math.max(200, Math.round(h)) + 'px');
      } catch (e) { /* 读不到就沿用 CSS 的 100% */ }
    };
    syncPanelH();
    const syncTimers = [];
    const laterSync = () => {
      syncPanelH();
      syncTimers.push(setTimeout(syncPanelH, 80), setTimeout(syncPanelH, 320));
    };
    panelCleanupFns.push(() => { while (syncTimers.length) clearTimeout(syncTimers.pop()); });
    try {
      if (W && W.addEventListener) {
        W.addEventListener('resize', laterSync);
        W.addEventListener('orientationchange', laterSync);
        panelCleanupFns.push(() => {
          W.removeEventListener('resize', laterSync);
          W.removeEventListener('orientationchange', laterSync);
        });
      }
      const vv = W && W.visualViewport;
      if (vv && vv.addEventListener) {
        vv.addEventListener('resize', laterSync);
        vv.addEventListener('scroll', laterSync);
        panelCleanupFns.push(() => {
          vv.removeEventListener('resize', laterSync);
          vv.removeEventListener('scroll', laterSync);
        });
      }
      if (W && W.ResizeObserver && sheld) {
        const ro = new W.ResizeObserver(laterSync);
        ro.observe(sheld);
        panelCleanupFns.push(() => ro.disconnect());
      }
    } catch (e) { /* 观察器不可用不算错：resize 仍会兜底 */ }
    laterSync();

    /* 聚焦输入框 → 只做一次"滚进可视区"的兜底，**不改任何高度、不切任何类**。
     * 容器（#sheld）已经被酒馆收窄了，面板的分支高度由 CSS 的 max-height:100% 自动跟。 */
    root.addEventListener('focusin', (e) => {
      const el = e.target;
      if (!isTextFieldEl(el)) return;
      // 键盘弹出动画期间布局还在变，等它稳下来再滚一次（只滚面板内部）
      setTimeout(() => scrollFieldIntoView(el), 300);
    });

    /* 搜索输入（v1.6.3）：**只重绘 body**，搜索框节点本身不动 ——
     * 所以打字不失焦、光标不跳、手机键盘不收回（整块重绘会同时触发这三件事）。
     * 用 data 属性判定（铁律 4）；顺带同步「清除」按钮的显隐（它也在 body 外，不会被重绘）。 */
    root.addEventListener('input', (e) => {
      const t = e.target;
      if (!t || !t.getAttribute) return;
      /* v5.3.2 玩家编辑草稿：输入即记进 playerDraft（AI 更新触发重绘时据此保留未保存的输入；草稿不落盘） */
      const pfk = t.getAttribute('data-sjda-pf');
      if (pfk != null && playerDraft && playerDraft.cur) {
        if (pfk === '名称') playerDraft.cur.title = String(t.value || '');
        else if (pfk === '触发词') playerDraft.cur.trigger = String(t.value || '');
        else if (pfk === '粘性') playerDraft.cur.sticky = String(t.value || '');
        else if (Object.prototype.hasOwnProperty.call(playerDraft.cur.f, pfk)) playerDraft.cur.f[pfk] = String(t.value || '');
        return;
      }
      /* v6.7.0 剧情页：下一步剧情节拍文本草稿（AI 重绘不丢字；保存才落盘） */
      if (t.getAttribute('data-sjda-beat-text') != null) { syncNextDraftFromDom(); refreshNextDraftUi(); return; }
      /* v6.9.0 助手抽屉草稿 */
      if (t.getAttribute('data-sjda-assistin') != null) { assistDraftInput = String(t.value || ''); return; }
      /* v6.15.0 图谱关键词过滤 */
      if (t.getAttribute('data-sjda-graphq') != null) { graphSheetState.query = String(t.value || ''); paintGraphSheet(); return; }
      /* v6.0.0 分类浮层：提示词字数实时更新 */
      if (t.getAttribute('data-sjda-catprompt') != null) {
        const row = t.closest ? t.closest('[data-sjda-catcfgrow]') : null;
        catCfgCountRow(row, t.getAttribute('data-sjda-catprompt'));
        return;
      }
      /* v6.13.0 秘密文本/备注实时同步草稿（防止 AI 重绘或点关系丢输入） */
      if (t.getAttribute('data-sjda-sectext') != null || t.getAttribute('data-sjda-secnote') != null) {
        const box = t.closest ? t.closest('[data-sjda-secscope]') : null;
        const scope = box ? String(box.getAttribute('data-sjda-secscope') || '') : '';
        if (scope === 'player' && playerDraft && playerDraft.cur) {
          const pl = playerOf(readBase());
          playerDraft.cur.secrets = readSecretsFromDom(root, (pl && pl.id) || PLAYER_ID, true);
        } else {
          syncItemFormDraft(root);
        }
        return;
      }
      /* v6.10.0 条目表单草稿实时同步（重绘 / 点关系不丢字） */
      if (t.getAttribute('data-sjda-f') != null
        || t.getAttribute('data-sjda-f-title') != null
        || t.getAttribute('data-sjda-f-parent') != null
        || t.getAttribute('data-sjda-f-trigger') != null
        || t.getAttribute('data-sjda-f-sticky') != null) {
        syncItemFormDraft(root);
        return;
      }
      /* 搜索框：随打随记（重绘不丢字；这里只影响筛选，不写盘） */
      if (t.getAttribute('data-sjda-search') == null) return;
      const v = String(t.value || '');
      if (v === searchQuery) return;
      searchQuery = v;
      const clr = root.querySelector('[data-sjda-searchclear]');
      if (clr) { if (searchQuery || quickFilter) clr.removeAttribute('hidden'); else clr.setAttribute('hidden', 'hidden'); }
      /* 选择栏在 body 之外、不会被重绘，所以用**类**控制显隐（不删节点）：
       * 删了它，refreshSelBar 会找不到容器；而搜索时本来也不该显示"勾选"这条栏。 */
      if (root.classList) root.classList.toggle('sjda-searching', !!(searchQuery || quickFilter));
      rerenderBody();
    });

    function syncItemFormDraft(curRoot) {
      if (!curRoot || !UI.catId) return;
      const prevFields = (UI.formDraft && UI.formDraft.catId === UI.catId && String(UI.formDraft.itemId || '') === String(UI.itemId || '') && UI.formDraft.fields) ? Object.assign({}, UI.formDraft.fields) : {};
      if (curRoot.querySelectorAll) {
        Array.from(curRoot.querySelectorAll('[data-sjda-f]')).forEach((el) => {
          const k = el.getAttribute('data-sjda-f');
          if (k) prevFields[k] = String(el.value == null ? '' : el.value);
        });
      }
      const qv = (sel) => { const el = curRoot.querySelector ? curRoot.querySelector(sel) : null; return el ? String(el.value == null ? '' : el.value) : null; };
      const qc = (sel) => { const el = curRoot.querySelector ? curRoot.querySelector(sel) : null; return el ? !!el.checked : null; };
      const base = readBase();
      const c = findCat(base, UI.catId);
      const editing = (UI.itemId && c) ? (c.items || []).find((x) => x && x.id === UI.itemId) : null;
      if (editing && editing.fields) {
        for (const ek of Object.keys(editing.fields)) {
          if (!Object.prototype.hasOwnProperty.call(prevFields, ek)) prevFields[ek] = String(editing.fields[ek] == null ? '' : editing.fields[ek]);
        }
      }
      const titleV = qv('[data-sjda-f-title]');
      const parentV = qv('[data-sjda-f-parent]');
      const trigV = qv('[data-sjda-f-trigger]');
      const stickyV = qv('[data-sjda-f-sticky]');
      UI.formDraft = {
        catId: UI.catId, itemId: UI.itemId || '',
        title: titleV != null ? titleV : (editing ? String(editing.title || '') : ''),
        parent: parentV != null ? parentV : (editing ? String(editing.parent || '') : ''),
        trigger: trigV != null ? trigV : (editing && Array.isArray(editing.trigger) ? editing.trigger.join('，') : ''),
        sticky: stickyV != null ? stickyV : (editing && editing.sticky != null ? String(editing.sticky) : ''),
        follow: qc('[data-sjda-f-follow]') != null ? qc('[data-sjda-f-follow]') : !!(editing && editing.follow === true),
        lock: qc('[data-sjda-f-lock]') != null ? qc('[data-sjda-f-lock]') : !!(editing && editing.lock === true),
        orgLock: qc('[data-sjda-f-orglock]') != null ? qc('[data-sjda-f-orglock]') : !!(editing && editing.orgLock === true),
        fields: prevFields,
        secrets: curRoot.querySelector && curRoot.querySelector('[data-sjda-secscope="item"]')
          ? readSecretsFromDom(curRoot, editing ? editing.id : '', true)
          : (UI.formDraft && Array.isArray(UI.formDraft.secrets) ? UI.formDraft.secrets : (editing && Array.isArray(editing.secrets) ? JSON.parse(JSON.stringify(editing.secrets)) : [])),
      };
    }

    /* 勾选/取消「目标分类」→ 立刻进草稿（v1.9.0）。
     * 不存的话，切一次页回来勾选就全丢了 —— 而这是"我这次想让它写哪几类"的意图。 */
    root.addEventListener('change', (e) => {
      const t = e.target;
      if (!t || !t.getAttribute) return;
      /* v6.13.0 剧情页「当前场景 · 在场人物与地点自动注入」开关 */
      if (t.getAttribute('data-sjda-scenewake') != null) {
        const st = readStory();
        st.sceneWake = !!t.checked;
        writeStory(st);
        try { inject(); } catch (err) {}
        rerender();
        return;
      }
      /* v6.10.0 玩家页「允许行动受阻（自然因果）」小开关 */
      if (t.getAttribute('data-sjda-playcausal') != null) {
        writePlayCausal(!!t.checked);
        try { inject(); } catch (err) {}
        rerender();
        return;
      }
      /* v6.22.0 玩家页「交易标价与自动扣款」开关 */
      if (t.getAttribute('data-sjda-playtrade') != null) {
        writePlayTrade(!!t.checked);
        try { inject(); } catch (err) {}
        rerender();
        return;
      }
      /* v6.22.0 剧情页「场景时间推进自动上调年龄」开关 */
      if (t.getAttribute('data-sjda-autoage') != null) {
        writeAutoAge(!!t.checked);
        rerender();
        return;
      }
      /* v6.14.0：双条目合并弹窗下拉实时刷新预览 */
      if (t.getAttribute('data-sjda-mrgcat') != null) {
        mergeSheetState.cat = String(t.value || '角色');
        mergeSheetState.srcId = ''; mergeSheetState.dstId = '';
        openMergeSheet('', '');
        return;
      }
      if (t.getAttribute('data-sjda-mrgsrc') != null || t.getAttribute('data-sjda-mrgdst') != null) {
        const sh = sheetEl();
        const sEl = sh && sh.querySelector('[data-sjda-mrgsrc]');
        const dEl = sh && sh.querySelector('[data-sjda-mrgdst]');
        mergeSheetState.srcId = sEl ? String(sEl.value || '') : mergeSheetState.srcId;
        mergeSheetState.dstId = dEl ? String(dEl.value || '') : mergeSheetState.dstId;
        const pvBox = sh && sh.querySelector('[data-sjda-mrgpreview]');
        if (pvBox) pvBox.innerHTML = renderMergePreviewHtml(readBase(), mergeSheetState.srcId, mergeSheetState.dstId);
        return;
      }
      /* v6.13.0 秘密知晓人勾选实时同步草稿 */
      if (t.getAttribute('data-sjda-seckid') != null) {
        const box = t.closest ? t.closest('[data-sjda-secscope]') : null;
        const scope = box ? String(box.getAttribute('data-sjda-secscope') || '') : '';
        if (scope === 'player' && playerDraft && playerDraft.cur) {
          const pl = playerOf(readBase());
          playerDraft.cur.secrets = readSecretsFromDom(root, (pl && pl.id) || PLAYER_ID, true);
        } else {
          syncItemFormDraft(root);
        }
        return;
      }
      /* v6.10.0 条目表单复选框/下拉实时同步草稿 */
      if (t.getAttribute('data-sjda-f-follow') != null
        || t.getAttribute('data-sjda-f-lock') != null
        || t.getAttribute('data-sjda-f-orglock') != null
        || t.getAttribute('data-sjda-f-parent') != null) {
        syncItemFormDraft(root);
        return;
      }
      /* v6.7.0 剧情页：下一步剧情节拍类型（只记进草稿，不重绘免失焦；行顺序仍由 ↑ ↓ 决定） */
      if (t.getAttribute('data-sjda-beat-type') != null) {
        syncNextDraftFromDom();
        const row = t.closest ? t.closest('[data-sjda-beat-row]') : null;
        const ta = row && row.querySelector ? row.querySelector('[data-sjda-beat-text]') : null;
        if (ta) ta.placeholder = nextBeatPlaceholder(t.value);
        refreshNextDraftUi();
        return;
      }
      if (t.getAttribute('data-sjda-beat-actor') != null) { syncNextDraftFromDom(); refreshNextDraftUi(); return; }
      if (t.getAttribute('data-sjda-nextkeep') != null) {
        syncNextDraftFromDom();
        UI.nextKeepDraft = !!t.checked;
        rerender();
        return;
      }
      /* v5.1.0 自动整理：间隔 / 整理模型（全局设置，改完存盘即可，不重绘浮层免丢焦点） */
      if (t.getAttribute('data-sjda-orgevery') != null) {
        const n = Math.floor(Number(t.value));
        if (ORG_EVERY_OPTS.indexOf(n) >= 0) orgCfgSave({ every: n });
        return;
      }
      if (t.getAttribute('data-sjda-orgmodel') != null) {
        orgCfgSave({ profile: String(t.value || '') });
        return;
      }
      if (t.getAttribute('data-sjda-orgmodelname') != null) {
        orgCfgSave({ model: String(t.value || '') });
        return;
      }
      if (t.getAttribute('data-sjda-orgmaxtok') != null) {
        orgCfgSave({ maxTokens: Number(t.value) });
        return;
      }
      if (t.getAttribute('data-sjda-orgtimeout') != null) {
        orgCfgSave({ timeoutSec: Number(t.value) });
        return;
      }
      /* v6.5.0：导出可选附带项（分类配置 / 叙事视角）→ 切换后重开导出浮层刷新文本 */
      if (t.getAttribute('data-sjda-expinc') != null) {
        const k = String(t.getAttribute('data-sjda-expinc') || '');
        if (Object.prototype.hasOwnProperty.call(exportInc, k)) exportInc[k] = !!t.checked;
        try { doExport(); } catch (e) {}
        return;
      }
      /* v6.15.0：编年史导出选项 / ST 世界书导出选项 */
      if (t.getAttribute('data-sjda-chrnopt') != null) {
        const k = String(t.getAttribute('data-sjda-chrnopt') || '');
        if (Object.prototype.hasOwnProperty.call(chronicleSheetState, k)) chronicleSheetState[k] = !!t.checked;
        paintChronicleSheet();
        return;
      }
      if (t.getAttribute('data-sjda-loreopt') != null) {
        const k = String(t.getAttribute('data-sjda-loreopt') || '');
        if (Object.prototype.hasOwnProperty.call(loreExpOpts, k)) loreExpOpts[k] = !!t.checked;
        paintLorebookExportSheet();
        return;
      }
      /* v5.2.0：设定维护模式（主 API / 副 API）+ 最近对话轮数 */
      if (t.getAttribute('data-sjda-mgrmode') != null) {
        if (!t.checked) return;
        const v = (String(t.value || '') === 'sub') ? 'sub' : 'main';
        if (mgrCfg().mode === v) return;
        mgrSetMode(v);
        toast('info', v === 'sub'
          ? '已切换为「副 API 接管」：主 AI 只写正文，每轮回复落定后由副 API 管理员维护设定。'
          : '已切换为「主 API 写入」（现状）：主 AI 在正文末尾写 <world_edit>。');
        try { rerender(); } catch (e) {}
        return;
      }
      if (t.getAttribute('data-sjda-mgrrounds') != null) {
        mgrCfgSave({ rounds: Number(t.value) });
        return;
      }
      if (t.getAttribute('data-sjda-mgrtidy') != null) { mgrCfgSave({ tidyWithFloor: !!t.checked }); return; }
      if (t.getAttribute('data-sjda-mgrworld') != null) { mgrCfgSave({ autoWriteWorld: !!t.checked }); return; }
      if (t.getAttribute('data-sjda-mgrstory') != null) { mgrCfgSave({ autoWriteStory: !!t.checked }); return; }
      if (t.getAttribute('data-sjda-mgrretry') != null) { mgrCfgSave({ retryOnBadFormat: !!t.checked }); return; }
      if (t.getAttribute('data-sjda-mgrskip0') != null) { mgrCfgSave({ skipOpeningFloor: !!t.checked }); try { rerender(); } catch (e) {} return; }
      const achk = t.getAttribute('data-sjda-assistchk');
      if (achk) {
        const parts = String(achk).split(':');
        if (parts.length === 3) {
          const kind = parts[0] === 'd' ? 'd' : 'w';
          const pid = parts[1];
          const idx = Number(parts[2]);
          const found = assistFindProposal(pid);
          if (found) {
            const cobj = assistGetChecks(found.proposal);
            cobj[kind][idx] = !!t.checked;
            try { paintAssistSheet(); } catch (e) {}
          }
        }
        return;
      }
      /* v6.0.0 P4 / v6.12.0：自动分卷总结开关（按聊天存 sjda_story.autoSum；默认开） */
      if (t.getAttribute('data-sjda-sumauto') != null) {
        const stS = readStory();
        const cfgS = storySumCfgNorm(stS.sumCfg);
        stS.autoSum = !!t.checked;
        writeStory(stS);
        const msgOn = '已开启：每 ' + cfgS.rounds + ' 轮'
          + (cfgS.events > 0 ? ('或未归卷满 ' + (cfgS.events + cfgS.keepRecent) + ' 条') : '')
          + '自动封卷'
          + (cfgS.keepRecent > 0 ? ('（留尾 ' + cfgS.keepRecent + ' 条不压）') : '')
          + (cfgS.autoL2 ? ('，满 ' + (cfgS.l2Batch + cfgS.l2KeepRecent) + ' 卷自动合总览') : '')
          + '。';
        toast('info', stS.autoSum ? msgOn : '已关闭自动分卷总结。');
        rerender();
        return;
      }
      /* v6.12.0：勾选待合并的 L1 分卷 */
      if (t.getAttribute('data-sjda-sumsel') != null) {
        const id = String(t.getAttribute('data-sjda-sumsel') || '');
        if (!id) return;
        const cur = Array.isArray(UI.sumSel) ? UI.sumSel.slice() : [];
        const idx = cur.indexOf(id);
        if (t.checked) { if (idx < 0) cur.push(id); }
        else { if (idx >= 0) cur.splice(idx, 1); }
        UI.sumSel = cur;
        rerender();
        return;
      }
      /* v6.12.0：分卷与合卷参数变更 */
      if (t.getAttribute('data-sjda-sumcfg') != null) {
        const key = String(t.getAttribute('data-sjda-sumcfg') || '');
        const stS = readStory();
        const nextCfg = Object.assign({}, storySumCfgNorm(stS.sumCfg));
        if (key === 'autoL2') nextCfg.autoL2 = !!t.checked;
        else if (['rounds', 'events', 'keepRecent', 'l2Batch', 'l2KeepRecent'].indexOf(key) >= 0) nextCfg[key] = t.value;
        stS.sumCfg = storySumCfgNorm(nextCfg);
        writeStory(stS);
        rerender();
        return;
      }
      /* v5.1.0 增补：破限 / 预设片段 —— 换预设（默认勾选该预设启用的片段）或单个片段勾选 */
      if (t.getAttribute('data-sjda-orgpreset') != null) {
        const name = String(t.value || '');
        let picks = [];
        if (name) {
          const ps = orgChatPresetGet(name);
          picks = ps ? orgChatPresetEntries(ps).filter((e) => e.enabled).map((e) => e.identifier) : [];
        }
        orgCfgSave({ preset: name, picks });
        const box = orgPickBoxEl();
        if (box) box.innerHTML = orgPresetPicksHtml(name, picks);
        return;
      }
      if (t.getAttribute('data-sjda-orgpick') != null) {
        const id = String(t.getAttribute('data-sjda-orgpick') || '');
        if (!id) return;
        const c0 = orgCfg();
        const set = {};
        for (const x of c0.picks) set[x] = 1;
        if (t.checked) set[id] = 1; else delete set[id];
        const picks = Object.keys(set);
        orgCfgSave({ picks });
        const box = orgPickBoxEl();
        const cnt = box && box.querySelector('[data-sjda-orgpickcount]');
        if (cnt) {
          const ps = orgChatPresetGet(c0.preset);
          const ents = ps ? orgChatPresetEntries(ps) : [];
          const n = ents.filter((e) => set[e.identifier]).length;
          cnt.innerHTML = orgPresetCountLine(n, ents.length, mgrIsSub());
        }
        return;
      }
      /* 设定方向：落到分类改了 → 只重绘「二级」下拉容器（不动已输入的文本） */
      if (t.getAttribute('data-sjda-goalcat') != null) {
        const def = catDef(String(t.value || ''));
        const form = t.closest ? t.closest('.sjda-form') : null;
        const box = form && form.querySelector('[data-sjda-goalsubbox]');
        if (box) {
          if (def && def.subs) {
            box.innerHTML = '<div class="sjda-formtitle" style="margin-top:12px">二级<span class="sjda-formnote">可留空</span></div>'
              + '<select class="sjda-input" data-sjda-goalsub><option value="">（不限）</option>'
              + def.subs.map((sv) => '<option value="' + sv + '">' + sv + '</option>').join('') + '</select>';
          } else box.innerHTML = '';
        }
        return;
      }
      /* 二级下拉（角色 / 势力组织）：切换后只暂存草稿并按新模板重绘，点「保存」才落盘（不丢字段） */
      if (t.getAttribute('data-sjda-f-sub') != null) {
        const v = String(t.value || '');
        const curRoot = panelRoot();
        const prevFields = (UI.formDraft && UI.formDraft.catId === UI.catId && String(UI.formDraft.itemId || '') === String(UI.itemId || '') && UI.formDraft.fields) ? Object.assign({}, UI.formDraft.fields) : {};
        if (curRoot && curRoot.querySelectorAll) {
          Array.from(curRoot.querySelectorAll('[data-sjda-f]')).forEach((el) => {
            const k = el.getAttribute('data-sjda-f');
            if (k) prevFields[k] = String(el.value == null ? '' : el.value);
          });
        }
        const qv = (sel) => { const el = curRoot && curRoot.querySelector ? curRoot.querySelector(sel) : null; return el ? String(el.value == null ? '' : el.value) : null; };
        const qc = (sel) => { const el = curRoot && curRoot.querySelector ? curRoot.querySelector(sel) : null; return el ? !!el.checked : null; };
        const titleV = qv('[data-sjda-f-title]');
        const parentV = qv('[data-sjda-f-parent]');
        const trigV = qv('[data-sjda-f-trigger]');
        const stickyV = qv('[data-sjda-f-sticky]');
        const base = readBase();
        const c = findCat(base, UI.catId);
        const editing = (UI.itemId && c) ? (c.items || []).find((x) => x && x.id === UI.itemId) : null;
        if (editing && editing.fields) {
          for (const ek of Object.keys(editing.fields)) {
            if (!Object.prototype.hasOwnProperty.call(prevFields, ek)) prevFields[ek] = String(editing.fields[ek] == null ? '' : editing.fields[ek]);
          }
        }
        UI.subDraft = v;
        UI.formDraft = {
          catId: UI.catId, itemId: UI.itemId || '',
          title: titleV != null ? titleV : (editing ? String(editing.title || '') : ''),
          parent: parentV != null ? parentV : (editing ? String(editing.parent || '') : ''),
          trigger: trigV != null ? trigV : (editing && Array.isArray(editing.trigger) ? editing.trigger.join('，') : ''),
          sticky: stickyV != null ? stickyV : (editing && editing.sticky != null ? String(editing.sticky) : ''),
          follow: qc('[data-sjda-f-follow]') != null ? qc('[data-sjda-f-follow]') : !!(editing && editing.follow === true),
          lock: qc('[data-sjda-f-lock]') != null ? qc('[data-sjda-f-lock]') : !!(editing && editing.lock === true),
          orgLock: qc('[data-sjda-f-orglock]') != null ? qc('[data-sjda-f-orglock]') : !!(editing && editing.orgLock === true),
          fields: prevFields,
          secrets: curRoot && curRoot.querySelector && curRoot.querySelector('[data-sjda-secscope="item"]')
            ? readSecretsFromDom(curRoot, editing ? editing.id : '', true)
            : (UI.formDraft && Array.isArray(UI.formDraft.secrets) ? UI.formDraft.secrets : (editing && Array.isArray(editing.secrets) ? JSON.parse(JSON.stringify(editing.secrets)) : [])),
        };
        rerender();
        return;
      }
      /* v2.29：方向的时效下拉 —— 选「自定义…」才露出数字框。
       * 只切显隐、不重绘：重绘会把用户刚输入的文本清掉。 */
      if (t.getAttribute('data-sjda-dirrounds') != null) {
        const form = t.closest ? t.closest('.sjda-form') : null;
        const box = form && form.querySelector('[data-sjda-dirrounds-custom]');
        if (box) box.style.display = (t.value === 'custom') ? 'flex' : 'none';
        return;
      }
      /* v2.2.0：方向类型切换（建设 / 修改）—— 只切两类字段的显隐，不重绘
       *（重绘会清掉刚输入的要求文本）。「要几条」只服务建设类；「目标条目」只服务修改类。 */
      if (t.getAttribute('data-sjda-goalkind') != null) {
        const form = t.closest ? t.closest('.sjda-form') : null;
        if (!form) return;
        const kk = t.getAttribute('data-sjda-goalkind');
        const isM = kk === 'modify';
        const isA = kk === 'auto';
        const om = form.querySelector('[data-sjda-onlymodify]');
        const ob = form.querySelector('[data-sjda-onlybuild]');
        if (om) om.style.display = (isM || isA) ? '' : 'none';   // 修改必填目标；自动判断可选目标
        if (ob) ob.style.display = isM || isA ? 'none' : '';
        if (form.querySelectorAll) {
          Array.from(form.querySelectorAll('.sjda-goalkind')).forEach((lb) => {
            const inp = lb.querySelector('[data-sjda-goalkind]');
            if (lb.classList) lb.classList.toggle('sjda-goalkind-on', !!(inp && inp.getAttribute('data-sjda-goalkind') === kk));
          });
        }
        return;
      }
      /* v2.2：条目模板的勾选列表 —— 只更新计数，不重绘（重绘会丢滚动位置与刚勾的状态）。
       * 走 change 而不是 click：点 label 文字也会切换勾选，那时 target 是 span 不是 input。 */
      if (t.getAttribute('data-sjda-itplpick') != null) { itplSyncCount(); return; }
      /* v2.10：模板备份的勾选 —— 只重算导出文本与计数，不重绘（重绘会丢滚动位置与勾选状态）。 */
      if (t.getAttribute('data-sjda-tplbkcheck') != null) {
        const key = t.getAttribute('data-sjda-tplbkcheck');
        if (!tplBkPicked) {
          /* 第一次改动：把「默认全选」落成显式集合，再按这次点击增删。 */
          tplBkPicked = new Set();
          const root2 = panelRoot();
          if (root2 && root2.querySelectorAll) {
            Array.from(root2.querySelectorAll('[data-sjda-tplbkcheck]')).forEach((el) => {
              if (el.checked) tplBkPicked.add(el.getAttribute('data-sjda-tplbkcheck'));
            });
          }
        }
        if (t.checked) tplBkPicked.add(key); else tplBkPicked.delete(key);
        refreshTplBkExport();
        return;
      }
    });

    root.addEventListener('click', (e) => {
      const rawT = e.target;
      const t = (rawT && rawT.nodeType === 3) ? rawT.parentElement : rawT;
      if (!t || !t.closest) return;
      // 事件委托判定：必须区分「按钮自身」与「遮罩本体」。
      // 遮罩是按钮的祖先，裸 closest 会把所有点击都误判成「关闭」（乐享/silly tavern 踩坑 #2）。
      const hitBtn = (n) => { const el = t.closest('[' + n + ']'); return !!(el && !el.classList.contains('sjda-mask')); };
      const hitMask = () => !!(t.classList && t.classList.contains('sjda-mask'));
      const val = (n) => { const el = t.closest('[' + n + ']'); return el ? el.getAttribute(n) : null; };

      /* ---------- 单行转发动作表（v1.6.4 整理）----------
       * 判据很窄：**只需要"按钮自己的 data 值"（或完全无参）**的才进表。
       * 需要 prompt / confirm / 读表单字段 / 多步状态的分支仍留在下面的 if 链 ——
       * 表驱动只吃样板（每条 `if (hitBtn(..)) { f(val(..)); return; }` 三行），不吃逻辑，
       * 所以这张表不会长成一张难读的大表。新增一个"点一下就调用某函数"的按钮，只需加一行。
       * ⚠️ 分成两张表是因为**顺序有意义**：浮层动作必须早于「点遮罩关面板」的判定，
       *    否则点浮层里的按钮会连带把整个面板关掉。 */
      const SHEET_ACTIONS = {
        'data-sjda-sheetclose': () => closeSheet(),
        'data-sjda-psok':       () => promptSheetOk(),
        'data-sjda-assist':     (v) => openAssistSheet(v === 'dir' ? 'dir' : ''),
        'data-sjda-assistperm': (v) => assistSetPerm(v),
        'data-sjda-assistclear': () => assistClear(),
        'data-sjda-assiststop': () => assistStop(),
        'data-sjda-assistapply': (v) => {
          const btn = t.closest('[data-sjda-assistapply]');
          const sig = btn ? String(btn.getAttribute('data-sig') || '') : '';
          assistApplyProposal(v, sig ? { expectedRaw: sig } : {});
        },
        'data-sjda-assistundo': (v) => assistUndoLast(v),
        'data-sjda-assistquick': (v) => { if (v) assistSend(v); },
        'data-sjda-assistsend': () => {
          const sh = sheetEl();
          const inp = sh && sh.querySelector('[data-sjda-assistin]');
          const txt = inp ? inp.value : assistDraftInput;
          if (txt && String(txt).trim()) assistSend(txt);
        },
        'data-sjda-assistall': (v) => {
          const btn = t.closest('[data-sjda-assistall]');
          const on = !(btn && btn.getAttribute('data-v') === '0');
          const found = assistFindProposal(v);
          if (!found) return;
          const cobj = assistGetChecks(found.proposal);
          (found.proposal.worldLines || []).forEach((_, i) => { cobj.w[i] = on; });
          (found.proposal.dirOps || []).forEach((_, i) => { cobj.d[i] = on; });
          try { paintAssistSheet(); } catch (e) {}
        },
        'data-sjda-tploldexp':  (v) => tplOldExport(tplLoadLib().lib, v),
        'data-sjda-itploldexp': (v) => tplOldExport(itplLoadLib().lib, v),
        'data-sjda-trash':      () => { closeSheet(); openTrashSheet(); },
        'data-sjda-sheetok':    () => doImportCommit(false),
        'data-sjda-sheetmerge': () => doImportCommit(true),
        'data-sjda-diaglog':    () => openDiagLogSheet(),
        'data-sjda-logreport':  () => diagCopySanitized(),
        'data-sjda-logcopy':    () => diagCopy(),
        'data-sjda-logexport':  () => diagExport(),
        'data-sjda-logclear':   () => {
          if (hostWin().confirm && !hostWin().confirm('清空本聊天的诊断日志？（不影响设定）')) return;
          clearDiag(); paintDiagSheet(); toast('info', '已清空诊断日志。');
        },
        'data-sjda-rlsame':     () => relLabelSame(),
        'data-sjda-rlok':       () => relLabelOk(),
        'data-sjda-rladdok':    () => relAddOk(),
        /* ---- v5.0.0 玩家页浮层 ---- */
        'data-sjda-stateok':    (v) => { const s = String(v || ''); const i = s.indexOf('|'); stateSheetOk(s.slice(0, i), s.slice(i + 1)); },
        'data-sjda-pcurok':     (v) => playerCurOk(v),
        'data-sjda-pcpreset':   (v) => playerCurPreset(v),
        'data-sjda-pacctok':    (v) => playerAcctOk(v),
        'data-sjda-pdbtok':     (v) => playerDebtOk(v),
        'data-sjda-pitemok':    (v) => playerItemOk(v),
        'data-sjda-pswitch':    () => {
          const gs = globalStore();
          const next = !playerInjectOn();
          if (gs) gs.set(PLAYER_INJECT_KEY, next ? '1' : '0');
          inject();
          try { rerender(); } catch (e) {}
          try { if (sheetEl()) openSettingsSheet(); } catch (e) {}
          toast('info', next ? '已开启：注入【玩家】块。' : '已关闭：不注入【玩家】块（玩家页照常可用）。');
        },
        /* ---- v5.1.0 自动整理（每 N 轮副 API 调关系/触发词） ---- */
        'data-sjda-orgon':      () => {
          const next = !orgCfg().on;
          const cur = orgCfgSave({ on: next });
          try { if (sheetEl()) openSettingsSheet(); else rerender(); } catch (e) {}
          toast('info', next ? ('已开启自动整理：每 ' + cur.every + ' 轮一次（消息落定后异步跑）。') : '已关闭自动整理。');
        },
        'data-sjda-orgnow':     () => { toast('info', '开始整理…'); try { orgRun('manual'); } catch (e) {} },
        'data-sjda-mgrnow':     () => {
          if (!mgrIsSub()) return;
          toast('info', '开始管理本层…');
          try { mgrRunFloor(null, { manual: true, force: true }); } catch (e) {}
        },
        'data-sjda-dirrun':     () => {
          toast('info', '开始执行设定方向…');
          try { mgrRunDirections(); } catch (e) {}
        },
        'data-sjda-mgrundo':    () => {
          try {
            const r = mgrUndoFloor();
            toast(r && r.ok ? 'success' : 'warning', r && r.ok ? '已撤销本层管理。' : '本层没有可撤销的管理记录。');
            try { rerender(); } catch (e) {}
          } catch (e) {}
        },
        'data-sjda-orgundo':    () => { try { orgUndoLast(); } catch (e) {} },
        'data-sjda-orgpickreset': () => {
          const cfg = orgCfg();
          if (!cfg.preset) return;
          const ps = orgChatPresetGet(cfg.preset);
          const picks = ps ? orgChatPresetEntries(ps).filter((e) => e.enabled).map((e) => e.identifier) : [];
          orgCfgSave({ picks });
          try { if (sheetEl()) openSettingsSheet(); else rerender(); } catch (e) {}
        },
        'data-sjda-pickfile':   (v) => pickImportFile(v),
        'data-sjda-tpl':        () => doTemplates(),
        'data-sjda-tplsave':    () => tplStoreCurrent(),
        'data-sjda-tpluse':     (v) => tplUse(v),
        'data-sjda-tplreplace': (v) => tplReplaceFromChat(v),
        'data-sjda-tplnew':     () => itplPickSheet('tpl'),
        'data-sjda-tplbind':    (v) => tplBindTap(v),
        'data-sjda-tplunbind':  (v) => tplUnbindTap(v),
        'data-sjda-tpldef':     (v) => tplToggleDefault(v),
        'data-sjda-tplren':     (v) => tplRename(v),
        'data-sjda-tpldel':     (v) => tplDelete(v),
        'data-sjda-tplskip':    () => tplToggleSkip(),
        /* 条目模板（v2.2） */
        'data-sjda-itplnew':    () => itplPickSheet(),
        'data-sjda-itplsave':   () => itplSaveFromSheet(),
        'data-sjda-itpluse':    (v) => itplUseSheet(v),
        'data-sjda-itplapply':  (v) => itplApply(v),
        'data-sjda-itplren':    (v) => itplRename(v),
        'data-sjda-itpldel':    (v) => itplDelete(v),
        'data-sjda-itplall':    () => itplCheckAll(true),
        'data-sjda-itplnone':   () => itplCheckAll(false),
        /* 模板备份（v2.8；v2.10 加导出范围与三模式导入） */
        'data-sjda-tplbkp':     () => openTplBackupSheet(),
        'data-sjda-tplbkmode':  (v) => { tplBkMode = (v === 'in') ? 'in' : 'out'; tplBkMsg = ''; paintTplBackupSheet(); },
        'data-sjda-tplbkall':   () => { tplBkPicked = null; paintTplBackupSheet(); },
        'data-sjda-tplbknone':  () => {
          tplBkPicked = new Set();
          const r0 = panelRoot();
          if (r0 && r0.querySelectorAll) {
            Array.from(r0.querySelectorAll('[data-sjda-tplbkcheck]')).forEach((el) => { el.checked = false; });
          }
          refreshTplBkExport();
        },
        /* 导入方式三选一：**不重绘**（用户可能已经粘了 JSON）——只换按钮选中态与那句说明。 */
        'data-sjda-tplbkmode2': (v) => {
          tplBkImportMode = (v === 'overwrite' || v === 'replace') ? v : 'skip';
          const r = panelRoot();
          if (r && r.querySelectorAll) {
            Array.from(r.querySelectorAll('[data-sjda-tplbkmode2]')).forEach((el) => {
              if (el.classList) el.classList.toggle('sjda-mindsegon', el.getAttribute('data-sjda-tplbkmode2') === tplBkImportMode);
            });
            const map = {
              skip: '同名的跳过，只加备份里多出来的 —— 最安全。',
              overwrite: '备份里有的，同名那份<b>整份换掉</b>；备份里没有的照旧留着。适合「更新某几套」。',
              replace: '先清空两个库再导入 —— <b>以备份为准</b>。模板删了不可恢复，建议先导出留底。',
            };
            const tip = r.querySelector('.sjda-sheet .sjda-tplbktip');
            if (tip) tip.innerHTML = map[tplBkImportMode] || '';
          }
        },
        'data-sjda-tplbkrun':   () => tplBackupDo(),
        /* v6.15.0：分视角图谱 / 编年史阅读导出 / ST 世界书导出 / 模板增量同步 */
        'data-sjda-graphview':  (v) => { graphSheetState.view = v; paintGraphSheet(); },
        'data-sjda-gnode':      (v) => { graphSheetState.selId = (graphSheetState.selId === v) ? '' : v; paintGraphSheet(); },
        'data-sjda-gforce':     (v) => { toggleForce(v); paintGraphSheet(); },
        'data-sjda-chrnmode':   (v) => { chronicleSheetState.mode = (v === 'md') ? 'md' : 'read'; paintChronicleSheet(); },
        'data-sjda-chrncopy':   () => {
          const md = storyChronicleToMarkdown(readStory(), readBase(), chronicleSheetState);
          const ok = copyText(md);
          toast(ok ? 'success' : 'error', ok ? '已复制编年史 Markdown。' : '复制失败，请切换到 Markdown 原文手动复制。');
        },
        'data-sjda-chrnsave':   () => {
          const md = storyChronicleToMarkdown(readStory(), readBase(), chronicleSheetState);
          const ok = saveTextFile('世界基底-编年史-' + stamp() + '.md', md);
          toast(ok ? 'success' : 'error', ok ? '已触发下载：编年史 .md。' : '当前浏览器不允许下载，请点「复制 Markdown」手动保存。');
        },
        'data-sjda-explorebook': () => openLorebookExportSheet(),
        'data-sjda-lorecopy':   () => {
          const sh = sheetEl();
          const ta = sh && sh.querySelector('[data-sjda-loretext]');
          const txt = ta ? ta.value : JSON.stringify(baseToStLorebook(readBase(), loreExpOpts), null, 2);
          const ok = copyText(txt);
          toast(ok ? 'success' : 'error', ok ? '已复制 ST 世界书 JSON。' : '复制失败，请全选文本框手动复制。');
        },
        'data-sjda-loresave':   () => {
          const sh = sheetEl();
          const ta = sh && sh.querySelector('[data-sjda-loretext]');
          const txt = ta ? ta.value : JSON.stringify(baseToStLorebook(readBase(), loreExpOpts), null, 2);
          const ok = saveTextFile('世界基底-ST世界书-' + stamp() + '.json', txt);
          toast(ok ? 'success' : 'error', ok ? '已触发下载：ST 世界书 .json。' : '当前浏览器不允许下载，请点「复制 JSON」手动保存。');
        },
        'data-sjda-tpldiff':    (v) => openTplDiffSheet(v),
        'data-sjda-tpldiffsel': (v) => tplDiffToggleAll(v === 'all'),
        'data-sjda-tpldiffok':  (v) => tplDiffCommit(v),
      };
      const PANEL_ACTIONS = {
        /* 点分类 = 展开 / 收起（v1.9.0）。原来是"进入该分类的另一个页面"，
         * 现在条目直接铺在下面，所以同一个手势变成了折叠开关。 */
        'data-sjda-opencat':    (v) => { if (UI.catOpen[v]) delete UI.catOpen[v]; else UI.catOpen[v] = 1; rerender(); },
        /* 分类旁边的「＋」：直接在这个分类里新建（进编辑页，分类已选好） */
        'data-sjda-additem':    (v) => { UI.catId = v; UI.itemId = ''; UI.mode = 'edit'; UI.parentDraft = ''; UI.subDraft = ''; UI.formDraft = null; rerender({ top: true }); },
        /* 全部展开 / 全部收起：分类多、想通读一遍时比一个个点快得多 */
        'data-sjda-toggleall':  () => {
          const cats = (readBase().cats || []).filter((c) => c.name !== REL_CAT_NAME);
          const allOpen = cats.length > 0 && cats.every((c) => !!UI.catOpen[c.id]);
          if (allOpen) UI.catOpen = {};
          else { for (const c of cats) UI.catOpen[c.id] = 1; }
          rerender();
        },
        /* 条目卡现在渲染在总览里，所属分类由卡上的 data-sjda-incat 带过来（UI.catId 是编辑页状态） */
        'data-sjda-itemup':     (v) => moveItem(catOfEl(v) || UI.catId, v, -1),
        'data-sjda-itemdown':   (v) => moveItem(catOfEl(v) || UI.catId, v, 1),
        'data-sjda-addchild':   (v) => { UI.catId = catOfEl(v) || UI.catId; UI.itemId = ''; UI.mode = 'edit'; UI.parentDraft = v; UI.subDraft = ''; UI.formDraft = null; rerender({ top: true }); },
        'data-sjda-reladdk':    (v) => { const k = String(v || '').split('|'); panelRelAdd(k[0], k.slice(1).join('|')); },
        'data-sjda-reldelr':    (v) => panelRelDel(v),
        'data-sjda-reledge':    (v) => panelRelEdit(v),
        /* v2.1 提示条上的那一个动作：走的是现成的「套用模板」（有确认 + 套前快照） */
        'data-sjda-papply':     (v) => tplUse(v),
        'data-sjda-fbgoto':     (v) => fbGoto(v),
        'data-sjda-gotoitem':   (v) => { try { if (sheetEl()) closeSheet(); } catch (e) {} gotoItem(v); },
        'data-sjda-weundo':     (v) => weUndoFloor(v),
        'data-sjda-welock':     (v) => weToggleLock(v),
        'data-sjda-fbnew':      (v) => fbNewFrom(v),
        'data-sjda-fbgeo2org':  (v) => fbGeoToOrgAndRetry(v),
        'data-sjda-auditgeo2org': (v) => auditMigrateGeoToOrg(v),
        'data-sjda-audittotrig':  (v) => auditConvertToTitleTrigger(v),
        'data-sjda-qfilter': (v) => {
          const fk = String(v || '');
          quickFilter = (quickFilter === fk) ? '' : fk;
          const root = panelRoot();
          if (root) {
            if (root.querySelectorAll) {
              Array.from(root.querySelectorAll('[data-sjda-qfilter]')).forEach((el) => {
                if (el.classList) el.classList.toggle('on', el.getAttribute('data-sjda-qfilter') === quickFilter);
              });
            }
            const clr = root.querySelector('[data-sjda-searchclear]');
            if (clr) { if (searchQuery || quickFilter) clr.removeAttribute('hidden'); else clr.setAttribute('hidden', 'hidden'); }
            if (root.classList) root.classList.toggle('sjda-searching', !!(searchQuery || quickFilter));
          }
          rerenderBody();
        },
        'data-sjda-fbretry':    (v) => fbRetry(v),
        'data-sjda-fbrescan':   () => fbRescanLast(),
        'data-sjda-fbdone':     (v) => fbMark(v, 'done'),
        'data-sjda-fbignore':   (v) => fbMark(v, 'ignored'),
        'data-sjda-fbmore':     () => { UI.fbMore = !UI.fbMore; rerender(); },
        'data-sjda-theme':      () => toggleTheme(),
        'data-sjda-settings':   () => openSettingsSheet(),
        'data-sjda-graphopen':  () => openGraphSheet(),
        'data-sjda-chronicle':  () => openChronicleSheet(),
        'data-sjda-restorecats': () => restoreCats(),
        'data-sjda-export':     () => doExport(),
        'data-sjda-import':     () => doImport(),
        'data-sjda-save':       () => saveNow(),
        'data-sjda-toggle':     (v) => { if (UI.catOpen[v]) delete UI.catOpen[v]; else UI.catOpen[v] = 1; rerender(); },
        // ⚠️ 不自动聚焦：手机上自动聚焦＝立刻弹键盘＝面板立刻压成上半屏，
        //    正是"点一下改就只剩一半"的来源。让用户自己点输入框。
        'data-sjda-itemexpand': (v) => { if (UI.expanded[v]) delete UI.expanded[v]; else UI.expanded[v] = 1; rerender(); },
        'data-sjda-tab':        (v) => {
          const nx = (TAB_IDS.indexOf(v) >= 0) ? v : 'cur';
          if (nx === UI.tab) return;
          UI.tab = nx;
          UI.itemId = null;
          UI.prefill = null;
          searchQuery = '';             // 搜索是「当前设定」页的临时状态，切走就清
          quickFilter = '';             // v6.19.0：快捷筛选同步清空
          plotEdit = null;              // 切页时退出方向的编辑态，避免下次进来停在半截表单
          UI.subDraft = ''; UI.parentDraft = ''; UI.formDraft = null;
          if (nx === 'player') ensurePlayerForPanel();   // v5.0.0：首次进玩家页自动建
          rerender({ top: true });      // 换页 = 换内容 → 回到顶部（而不是沿用上页的滚动位置）
          /* 导航栏横向滚动：当前项要自动滚进可视区，否则点完末尾的页它可能还在屏幕外。 */
          try {
            const root = panelRoot();
            const cur = root && root.querySelector('.sjda-tab.sjda-tabon');
            if (cur && cur.scrollIntoView) cur.scrollIntoView({ inline: 'center', block: 'nearest' });
          } catch (e) { /* 滚动失败不影响切页 */ }
        },
        'data-sjda-plotnew':    () => { plotEdit = { cat: 'dirs', id: '' }; rerender({ top: true }); },
        'data-sjda-plotedit':   (v) => { const k = plotKey(v); if (!k) return; plotEdit = k; rerender({ top: true }); },
        'data-sjda-plottoggle': (v) => { const k = plotKey(v); if (k) plotToggleItem(k.cat, k.id); },
        'data-sjda-plotback':   () => { plotEdit = null; rerender({ top: true }); },
        'data-sjda-plotsave':   () => plotSaveForm(),
        'data-sjda-plotdel':    (v) => { const k = plotKey(v); if (k) plotDelItem(k.cat, k.id); },
        'data-sjda-itemtoggle': (v) => toggleItem(v),
        'data-sjda-forceitem':  (v) => toggleForce(v),   // v5.3.3：本轮强制注入（再点取消）
        'data-sjda-canceledit': () => { UI.itemId = null; UI.prefill = null; UI.parentDraft = ''; UI.subDraft = ''; UI.formDraft = null; rerender({ top: true }); },
        'data-sjda-searchclear': () => { searchQuery = ''; quickFilter = ''; rerender({ top: true }); },
        'data-sjda-restoretrash': (v) => {
          const r = restoreTrash(parseInt(v, 10));
          paintTrashSheet();          // v1.12：记录在浮层里，恢复后要重绘浮层（面板同步 rerender）
          toast(r.ok ? 'success' : 'warning', r.msg);
        },
        /* ---- v5.0.0 玩家页 ---- */
        'data-sjda-psave':      () => playerSaveIdentity(),
        'data-sjda-pedit':      () => playerEditStart(),
        'data-sjda-pcancel':    () => playerEditCancel(),
        'data-sjda-playmode':   (v) => setPlayMode(v),
        'data-sjda-itemstate':  (v) => openStateSheet('role', v),
        'data-sjda-nextsave':   () => storySaveNext(),
        'data-sjda-nextclear':  () => storyClearNext(),
        'data-sjda-nextrestore':() => storyRestoreNext(),
        'data-sjda-nextsplit':  () => openNextSplitSheet(),
        'data-sjda-nextsplitok':() => nextSplitOk(),
        'data-sjda-nextprev':   () => storyNextPrevToggle(),
        'data-sjda-mgrdetail':  () => storyMgrDetailToggle(),
        /* v6.7.0 / v6.8.0 下一步剧情：有序节拍（添加 / 插入 / 删除 / 上移 / 下移） */
        'data-sjda-beatadd':    () => nextBeatAdd(),
        'data-sjda-beatinsert': (v) => nextBeatInsert(parseInt(v, 10)),
        'data-sjda-beatdel':    (v) => nextBeatDel(parseInt(v, 10)),
        'data-sjda-beatup':     (v) => nextBeatMove(parseInt(v, 10), -1),
        'data-sjda-beatdown':   (v) => nextBeatMove(parseInt(v, 10), 1),
        /* ---- v6.0.0 P4 剧情页：场景 / 事件 / 大总结 ---- */
        'data-sjda-sceneedit':  () => openSceneSheet(),
        'data-sjda-sceneok':    () => sceneSheetOk(),
        /* ---- v6.14.0：零 LLM 本地体检 / 双条目无损合并 / 开局拆解 / 副 API 漏层补录 ---- */
        'data-sjda-localaudit': () => openLocalAuditSheet(),
        'data-sjda-mergeopen':  () => openMergeSheet('', ''),
        'data-sjda-mergepair':  (v) => {
          const bar = String(v || '').indexOf('|');
          if (bar > 0) openMergeSheet(v.slice(0, bar), v.slice(bar + 1));
          else openMergeSheet('', '');
        },
        'data-sjda-mergeok':    () => {
          const sh = sheetEl();
          const sEl = sh && sh.querySelector('[data-sjda-mrgsrc]');
          const dEl = sh && sh.querySelector('[data-sjda-mrgdst]');
          const srcId = sEl ? String(sEl.value || '') : mergeSheetState.srcId;
          const dstId = dEl ? String(dEl.value || '') : mergeSheetState.dstId;
          const res = mergeItems(null, srcId, dstId);
          if (!res.ok) { toast('warning', res.why || '无法合并'); return; }
          mergeSheetState.srcId = ''; mergeSheetState.dstId = '';
          closeSheet();
          rerender();
          toast('success', '合并完成：' + res.summary.src.title + ' → ' + res.summary.dst.title + '（源条目已进回收站）');
        },
        'data-sjda-assistdecomp': () => openDecomposeSheet(),
        'data-sjda-decompmode': (v) => {
          const sh = sheetEl();
          if (sh) {
            const ta = sh.querySelector('[data-sjda-decomptext]');
            const ex = sh.querySelector('[data-sjda-decompextra]');
            const wb = sh.querySelector('[data-sjda-decompwb]');
            if (ta) decompSheetState.rawText = String(ta.value || '');
            if (ex) decompSheetState.extraReq = String(ex.value || '');
            if (wb) decompSheetState.includeWb = !!wb.checked;
          }
          decompSheetState.mode = (v === 'text') ? 'text' : 'card';
          openDecomposeSheet();
        },
        'data-sjda-decompgo': () => {
          const sh = sheetEl();
          const ta = sh && sh.querySelector('[data-sjda-decomptext]');
          const ex = sh && sh.querySelector('[data-sjda-decompextra]');
          const wb = sh && sh.querySelector('[data-sjda-decompwb]');
          if (ta) decompSheetState.rawText = String(ta.value || '');
          if (ex) decompSheetState.extraReq = String(ex.value || '');
          if (wb) decompSheetState.includeWb = !!wb.checked;
          assistRunDecompose({
            mode: decompSheetState.mode,
            includeWorldbook: decompSheetState.includeWb,
            rawText: decompSheetState.rawText,
            extraReq: decompSheetState.extraReq,
          });
        },
        'data-sjda-mgrcatchup': () => openCatchupSheet(),
        'data-sjda-catchsel': (v) => {
          const sh = sheetEl(); if (!sh) return;
          const boxes = Array.from(sh.querySelectorAll('[data-sjda-catchidx]'));
          if (v === 'all') boxes.forEach((b) => { b.checked = true; });
          else if (v === 'none') boxes.forEach((b) => { b.checked = false; });
          else {
            const n = parseInt(v, 10) || 5;
            boxes.forEach((b, i) => { b.checked = i >= Math.max(0, boxes.length - n); });
          }
        },
        'data-sjda-catchrun': () => {
          const sh = sheetEl(); if (!sh) return;
          const idxs = Array.from(sh.querySelectorAll('[data-sjda-catchidx]:checked'))
            .map((b) => parseInt(b.getAttribute('data-sjda-catchidx'), 10))
            .filter((n) => Number.isFinite(n) && n >= 0);
          mgrRunCatchup(idxs);
        },
        'data-sjda-catchstop': () => mgrStopCatchup(),
        'data-sjda-secadd':     (scope) => {
          const curRoot = panelRoot();
          if (scope === 'player' && playerDraft) {
            const pl = playerOf(readBase());
            const list = readSecretsFromDom(curRoot, pl ? pl.id : PLAYER_ID, true);
            if (list.length >= SECRET_MAX_PER_ITEM) { toast('warning', '每人最多 ' + SECRET_MAX_PER_ITEM + ' 条秘密。'); return; }
            list.push({ id: newId(), text: '', knowIds: [], knowNote: '' });
            playerDraft.cur.secrets = list;
            rerender();
          } else {
            syncItemFormDraft(curRoot);
            if (!UI.formDraft) return;
            const list = Array.isArray(UI.formDraft.secrets) ? UI.formDraft.secrets.slice() : [];
            if (list.length >= SECRET_MAX_PER_ITEM) { toast('warning', '每人最多 ' + SECRET_MAX_PER_ITEM + ' 条秘密。'); return; }
            list.push({ id: newId(), text: '', knowIds: [], knowNote: '' });
            UI.formDraft.secrets = list;
            rerender();
          }
        },
        'data-sjda-secdel':     (v) => {
          const bar = String(v || '').indexOf('|');
          const scope = bar >= 0 ? v.slice(0, bar) : 'item';
          const idx = parseInt(bar >= 0 ? v.slice(bar + 1) : v, 10);
          const curRoot = panelRoot();
          if (scope === 'player' && playerDraft) {
            const pl = playerOf(readBase());
            const list = readSecretsFromDom(curRoot, pl ? pl.id : PLAYER_ID, true);
            if (Number.isInteger(idx) && idx >= 0 && idx < list.length) list.splice(idx, 1);
            playerDraft.cur.secrets = list;
            rerender();
          } else {
            syncItemFormDraft(curRoot);
            if (!UI.formDraft) return;
            const list = Array.isArray(UI.formDraft.secrets) ? UI.formDraft.secrets.slice() : [];
            if (Number.isInteger(idx) && idx >= 0 && idx < list.length) list.splice(idx, 1);
            UI.formDraft.secrets = list;
            rerender();
          }
        },
        'data-sjda-evnew':      () => openEventSheet(''),
        'data-sjda-evedit':     (v) => openEventSheet(v),
        'data-sjda-evdel':      (v) => eventDel(v),
        'data-sjda-evok':       (v) => eventSheetOk(v),
        'data-sjda-sumgen':     () => storyGenSummary({}),
        'data-sjda-sumregen':   (v) => storyGenSummary({ regen: true, targetId: (v && v !== '1') ? v : '' }),
        'data-sjda-sumedit':    (v) => summaryEditSheet(v),
        'data-sjda-sumeditok':  (v) => summaryEditOk(v),
        'data-sjda-sumdel':     (v) => summaryDelete(v),
        'data-sjda-summerge':   () => storyMergeL2({ ids: Array.isArray(UI.sumSel) ? UI.sumSel.slice() : [] }),
        'data-sjda-sumclear':   () => summaryClear(),
        'data-sjda-sumold':     () => { UI.sumOld = !UI.sumOld; rerender(); },
        'data-sjda-sumdone':    () => { UI.sumDone = !UI.sumDone; rerender(); },
        'data-sjda-catcfg':     () => openCatCfgSheet(),
        'data-sjda-catcfgok':   () => catCfgSave(),
        /* ---- v6.0.0 P5 整库维护 ---- */
        'data-sjda-maint':      () => openMaintSheet(),
        'data-sjda-maintprev':  () => maintPreviewRun(),
        'data-sjda-maintcancel': () => maintCancelPreview(),
        'data-sjda-maintback':  () => openMaintSheet(),
        'data-sjda-maintapply': () => maintApply(),
        'data-sjda-maintundo':  () => maintUndo(),
        'data-sjda-catreset':   (v) => {
          const sh = sheetEl(); if (!sh) return;
          const rows = Array.from(sh.querySelectorAll('[data-sjda-catcfgrow]'));
          const row = rows.find((r) => String(r.getAttribute('data-sjda-catcfgrow') || '') === String(v || ''));
          if (!row) return;
          const ta = row.querySelector('[data-sjda-catprompt]');
          if (ta) ta.value = String(CAT_DEFAULT_PROMPTS[v] || '');
          catCfgCountRow(row, v);
        },
        'data-sjda-pcutnew':    () => openPlayerCurSheet(''),
        'data-sjda-pcutedit':   (v) => openPlayerCurSheet(v),
        'data-sjda-pcutdel':    (v) => playerCurDel(v),
        'data-sjda-pcurbase':   (v) => playerCurSetBase(v),
        'data-sjda-mdefacct':   (v) => playerAcctSetDefault(v),
        'data-sjda-pacctnew':   () => openPlayerAcctSheet(''),
        'data-sjda-pacctedit':  (v) => openPlayerAcctSheet(v),
        'data-sjda-pacctdel':   (v) => playerAcctDel(v),
        'data-sjda-pdbtnew':    () => openPlayerDebtSheet(''),
        'data-sjda-pdbtedit':   (v) => openPlayerDebtSheet(v),
        'data-sjda-pdbtdel':    (v) => playerDebtDel(v),
        'data-sjda-pitemnew':   () => openPlayerItemSheet(''),
        'data-sjda-pitemedit':  (v) => openPlayerItemSheet(v),
        'data-sjda-pitemdel':   (v) => playerItemDel(v),
      };
      // 命中即执行并返回 true；没命中返回 false（让后面的 if 链继续）
      const runActions = (table) => {
        for (const attr of Object.keys(table)) {
          if (!hitBtn(attr)) continue;
          table[attr](val(attr));
          return true;
        }
        return false;
      };

      // 浮层优先：点浮层背景 = 只关浮层（不能落到下面的「关整个面板」分支）
      if (t.classList && t.classList.contains('sjda-sheet')) { closeSheet(); return; }
      if (runActions(SHEET_ACTIONS)) return;
      if (hitBtn('data-sjda-sheetcopy')) {
        const ta = sheetEl() ? sheetEl().querySelector('[data-sjda-exporttext]') : null;
        const ok = copyText(ta ? ta.value : '');
        if (ta) { try { ta.select(); } catch (e) {} }
        toast(ok ? 'success' : 'warning', ok ? '已复制到剪贴板。' : '复制失败，请手动全选文本框内容。');
        return;
      }
      if (hitBtn('data-sjda-sheetsave')) {
        const ta = sheetEl() ? sheetEl().querySelector('[data-sjda-exporttext]') : null;
        const fname = sheetSaveName || ('世界基底-自动-' + stamp() + '.json');
        const ok = saveTextFile(fname, ta ? ta.value : exportText());
        toast(ok ? 'success' : 'warning', ok
          ? ('已触发下载：' + fname + '（若没出现保存提示，说明当前环境拦截了下载 —— 请改用「复制」）')
          : '当前环境不支持下载文件，请改用「复制」再粘贴到别处保存。');
        return;
      }

      if (hitMask() || hitBtn('data-sjda-close')) { closePanel(); return; }

      if (runActions(PANEL_ACTIONS)) return;

      if (hitBtn('data-sjda-edititem')) {
        const id = val('data-sjda-edititem');
        UI.catId = catOfEl(id) || UI.catId;   // 条目卡带着所属分类
        UI.itemId = id; UI.formDraft = null; UI.subDraft = ''; UI.parentDraft = ''; rerender({ top: true });
        return;
      }
      if (hitBtn('data-sjda-delitem')) {
        const id = val('data-sjda-delitem');
        const ok = !hostWin().confirm || hostWin().confirm('删除该条目？');
        if (ok) { UI.formDraft = null; UI.subDraft = ''; UI.parentDraft = ''; delItem(catOfEl(id) || UI.catId, id); }
        return;
      }
      /* 「最近删除」的两条动作（v1.6.0）：恢复 / 清空记录。
       * 恢复成功/失败用不同 toast 级别 —— 失败（记录损坏、条目已存在）必须让人看见，
       * 不能和"已恢复"混在一起。 */
      if (hitBtn('data-sjda-cleartrash')) {
        const ok = !hostWin().confirm || hostWin().confirm('清空「最近删除」的全部记录？（只丢掉恢复的机会，现有设定不受影响）');
        if (ok) { clearTrash(); paintTrashSheet(); rerender(); toast('info', '已清空删除记录。'); }
        return;
      }
      /* 点搜索结果 → 进入该分类详情 + 直接进编辑态（v1.6.3）。
       * 用 `catId|itemId` 两个 id 一起带（id 是 base36，不含 `|`），避免"先找分类再找条目"的歧义。 */
      if (hitBtn('data-sjda-sopen')) {
        const v = String(val('data-sjda-sopen') || '');
        const k = v.indexOf('|');
        if (k <= 0) return;
        searchQuery = '';
        UI.catId = v.slice(0, k);
        UI.itemId = v.slice(k + 1) || null;   // 有 item 部 → 直接打开编辑页
        UI.formDraft = null; UI.subDraft = ''; UI.parentDraft = '';
        rerender({ top: true });
        /* v6.5.0：不再强制 autofocus（移动端会立刻弹键盘把面板压成半屏） */
        return;
      }
      if (hitBtn('data-sjda-saveitem')) {
        saveItemV2();
        return;
      }
      /* 副 API（v1.8.0）已于 2026-12-02 整体下线：主 API 直接在 <world_edit> 里改设定，
       * 不再有"另一个模型跑评价/改写"这条通道。相关选择器一并删除。 */
    });

    /* v6.5.0 无障碍：非 <button> 的 role="button" tabindex="0"（分类头等）支持 Enter / Space 触发点击 */
    root.addEventListener('keydown', (e) => {
      const key = String((e && e.key) || '');
      const rawT = e.target;
      const t = (rawT && rawT.nodeType === 3) ? rawT.parentElement : rawT;
      if (t && t.getAttribute && t.getAttribute('data-sjda-assistin') != null && key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        const txt = String(t.value || '');
        if (txt.trim()) assistSend(txt);
        return;
      }
      if (key !== 'Enter' && key !== ' ' && key !== 'Spacebar') return;
      if (!t || !t.closest) return;
      const el = t.closest('[role="button"][tabindex="0"]');
      if (!el) return;
      if (typeof e.preventDefault === 'function') e.preventDefault();
      try { if (typeof el.click === 'function') el.click(); } catch (e2) {}
    });
  }

