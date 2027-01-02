  /* ---------- 5. 跨 document 工具（UI 必须挂宿主页面） ---------- */
  function hostDoc() {
    try {
      const p = window.parent;
      if (p && p !== window && p.document && p.document.body) return p.document;
    } catch (e) { /* 跨域等异常，退回本 document */ }
    return document;
  }
  function hostWin() {
    try {
      const p = window.parent;
      if (p && p !== window) return p;
    } catch (e) {}
    return window;
  }
  function toast(level, msg) {
    try {
      const t = hostWin().toastr;
      if (t && typeof t[level] === 'function') { t[level](msg); return true; }
    } catch (e) {}
    return false;
  }

  /* 纯 UI 主题偏好（只存 localStorage，不写 chatMetadata；默认自动适配酒馆页面明暗） */
  const THEME_KEY = 'wba_ui_theme';
  function detectHostDark() {
    try {
      const w = hostWin(), d = hostDoc();
      const targets = [d && d.body, d && d.documentElement];
      for (const el of targets) {
        if (!el || !w || typeof w.getComputedStyle !== 'function') continue;
        const bg = String(w.getComputedStyle(el).backgroundColor || '');
        const m = bg.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
        if (!m) continue;
        const a = (m[4] == null) ? 1 : parseFloat(m[4]);
        if (a <= 0.1) continue;
        const lum = 0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3]);
        return lum < 140;
      }
      if (w && typeof w.matchMedia === 'function' && w.matchMedia('(prefers-color-scheme: dark)').matches) return true;
    } catch (e) {}
    return false;
  }
  let themeMem = '';
  function isDarkTheme() {
    try {
      const attr = hostDoc() && hostDoc().documentElement && hostDoc().documentElement.getAttribute('data-wba-theme');
      if (attr === 'dark') return true;
      if (attr === 'light') return false;
      const v = hostWin().localStorage && hostWin().localStorage.getItem(THEME_KEY);
      if (v === 'dark') return true;
      if (v === 'light') return false;
    } catch (e) {}
    if (themeMem === 'dark') return true;
    if (themeMem === 'light') return false;
    return detectHostDark();
  }
  function toggleTheme() {
    const nextDark = !isDarkTheme();
    themeMem = nextDark ? 'dark' : 'light';
    try {
      const de = hostDoc() && hostDoc().documentElement;
      if (de && de.setAttribute) de.setAttribute('data-wba-theme', themeMem);
    } catch (e) {}
    try {
      const ls = hostWin().localStorage;
      if (ls) ls.setItem(THEME_KEY, themeMem);
    } catch (e) {}
    const root = panelRoot();
    if (root) {
      if (root.classList) root.classList.toggle('sjda-dark', nextDark);
      const btn = root.querySelector && root.querySelector('[data-sjda-theme]');
      if (btn) {
        btn.textContent = nextDark ? '☀' : '☾';
        btn.setAttribute('title', nextDark ? '切换为浅色主题' : '切换为深色主题');
      }
    }
  }

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  /* ---------- 5.5 手机端：软键盘不再由我们处理（v1.7.5 彻底改向）----------
   * 这一段记录了两版失败，别再走回去：
   *
   * 第一版：监听宿主 `visualViewport` 算键盘高度，再用 CSS 变量把面板抬起来。
   *   真机完全无效 ——「酒馆自己的聊天输入框上浮了，我们的面板纹丝不动」。
   *   原因：面板是 `position:fixed; inset:0`，属于**另一个定位上下文**；酒馆的
   *   "上浮"是它自己的 JS 在收窄 #sheld，fixed 层收不到。
   *
   * 第二版：干脆把面板钉到屏幕上半部（进编辑页 → 55vh），后来改成"聚焦时才切 55vh"。
   *   仍然错：聚焦瞬间高度从 92vh 骤减到 55vh，叠加键盘弹起动画的双重布局突变，
   *   真机报「点编辑、正要弹输入法时闪退」。
   *
   * 现在（正解）：**别跟键盘较劲，跟酒馆的容器走。**
   *   窄屏把面板 append 进 #sheld，root 用 `position:absolute;inset:0`。
   *   酒馆怎么收窄容器，面板就如影随形 —— 这就是别的应用"整体上移、中间没有缝隙"的观感，
   *   因为它们本来就是同一个布局。**零测量、零高度突变。**
   *
   * 由此，本脚本对软键盘**不有任何 JS 依赖**：没有 visualViewport、没有打字视图类、
   * 没有高度切换。搜索框/文本框/浮层输入框全部自动可见。
   * 唯一保留的是一个"滚进可视区"的兜底（个别 WebView 不自动滚）。
   *
   * 挂载点见 openPanel()；CSS 见 PANEL_CSS 顶部与窄屏媒体查询。 */

  /* 这个元素会不会弹键盘？只看标签与 type，不用类名 ——
   * 搜索框（.sjda-searchinput）也是文本框，聚焦时同样需要滚进可视区。 */
  function isTextFieldEl(el) {
    if (!el) return false;
    const tag = String(el.tagName || '').toLowerCase();
    if (tag === 'textarea') return true;
    if (tag !== 'input') return false;
    const t = String((el.getAttribute && el.getAttribute('type')) || 'text').toLowerCase();
    return t === 'text' || t === 'search' || t === 'number' || t === 'tel' || t === 'url' || t === 'email' || t === '';
  }
  /* 视图类（v1.7.0）：把"当前是哪一屏"写进根节点，交给 CSS 决定哪些外壳收起。
   * 目的很具体：编辑页要让出高度给键盘，如果还顶着「搜索框 + 勾选栏 + 说明段 + 注入原文」，
   * 输入区就只剩 150px —— 那等于把"半屏"搬进了编辑页。 */
  function syncViewClass() {
    const doc = hostDoc();
    const root = (doc && doc.getElementById) ? doc.getElementById(PANEL_ID) : null;
    if (!root || !root.classList) return;
    const v = viewOf();
    try {
      root.classList.toggle('sjda-view-item', v === 'item');
      root.classList.toggle('sjda-view-read', v === 'read');
      root.classList.toggle('sjda-view-edit', v === 'edit');
      root.classList.toggle('sjda-view-overview', v === 'overview' || v === 'search');
    } catch (e) {}
  }
  /* 把正在编辑的输入框滚进**它自己的**滚动容器的可视区。
   * 只滚面板内部，不碰 visualViewport / innerHeight，也不滚宿主页面。
   * 为什么 v1.7.5 还留着它：面板现在跟着酒馆容器收缩，多数环境里浏览器会自动把
   * 聚焦元素滚进来；但个别 WebView 不会（尤其绝对定位层里的滚动容器），留一手兜底。
   * 浮层（模板 / 导入）里的输入框，滚动容器是 .sjda-sheetbody 而不是 body-wrap。
   * ⚠️ 所有入参都要先验证：el 可能已经被整块重绘换掉（isConnected=false），
   *    那时 getBoundingClientRect 全是 0，硬算会把面板滚到一个莫名其妙的位置。 */
  function scrollFieldIntoView(el) {
    if (!el || !el.isConnected || typeof el.getBoundingClientRect !== 'function') return false;
    const doc = hostDoc();
    const root = (doc && doc.getElementById) ? doc.getElementById(PANEL_ID) : null;
    if (!root || !root.contains || !root.contains(el)) return false;
    const wrap = (el.closest && el.closest('.sjda-sheetbody')) || (root.querySelector ? root.querySelector('.sjda-body-wrap') : null);
    if (!wrap || typeof wrap.getBoundingClientRect !== 'function') return false;
    const vb = wrap.getBoundingClientRect();     // 滚动容器的可视矩形
    if (!vb.height) return false;                // 还没布局完 → 别乱滚
    const r = el.getBoundingClientRect();
    if (!r.height && !r.width) return false;     // 元素不可见 → 同上
    const M = 14;                                // 留点余量，别贴边
    if (r.bottom + M > vb.bottom) { wrap.scrollTop += (r.bottom + M - vb.bottom); return true; }
    if (r.top - M < vb.top) { wrap.scrollTop -= (vb.top + M - r.top); return true; }
    return false;
  }


  /* ---------- 6. 面板状态（每次打开重新从元数据读） ---------- */
  /* 视图状态（v1.7.0）。以前是 `editCatId` / `editingItemId` 两个变量 + "有没有表单"
   * 共同决定看到什么 —— 于是「进入分类」被迫等于「能编辑」，一进分类就得套打字视图
   * （怕键盘盖住表单），结果**只是看一眼也被压掉半屏**。
   * 现在把"看"和"改"显式分开：
   *   UI.mode   'read' | 'edit'   —— 只在分类页有意义
   *   UI.catId  null = 总览
   *   UI.itemId null = 不在编辑页；'' = 新建；其它 = 正在改这一条
   * 三者都**不落盘**：临时视图态，关面板即回到默认（总览 → 阅读）。
   */
  /* 页签白名单。顺序即 UI 顺序（v3.0.0 删剩四页）：
   *   设定 → 设定方向 → 反馈 → 注入
   * ⚠️ 注入放最后是用户明确要求。 */
  const TAB_IDS = ['player', 'cur', 'story', 'dirs', 'fb', 'inj', 'cfg'];   // v5.0.0：玩家页最前；v5.2.0：配置页；v6.0.0：剧情页

  const UI = {
    tab: 'player',             // 见 TAB_IDS（v5.0.0：默认打开玩家页）
    mode: 'read',
    catId: null,
    itemId: null,
    expanded: {},              // 阅读模式下展开了全文的条目 id
    catOpen: {},               // 总览里展开了「全部标题 / 排序 / 删除」的分类 id
    fbMore: false,             // 反馈页：已处理 / 已忽略是否展开（临时视图态）
    prefill: null,             // 从反馈「新建条目」进来时带的一次性预填 { title, advice }
    playerEdit: false,         // v5.3.2 玩家页：false = 资料页（查看态）｜true = 编辑模式（配合 playerDraft）
    nextDraft: null,           // v6.7.0 剧情页：下一步剧情节拍草稿（行数组；临时视图态，不落盘）
    sumOld: false,             // v6.0.0 P4 剧情页：大总结「看上一版」是否展开（临时视图态）
    sumDone: false,            // v6.0.0 P4 剧情页：已归卷事件分组是否展开（临时视图态）
    sumSel: [],                // v6.12.0 剧情页：手动合卷勾选的 L1 分卷 id（临时视图态）
    subDraft: '',
    parentDraft: '',
    formDraft: null,           // v6.5.0：切换二级下拉时暂存未保存表单字段，避免直接写盘丢字段
  };
  /* 当前该渲染哪一屏。**唯一的分派依据**（render 与 typing-view 都读它）。 */
  function viewOf() {
    if (searchQuery.trim() || quickFilter) return 'search';
    /* v1.9.0：没有"分类页"了 —— 分类在总览里展开，所以只剩 总览 / 单条编辑 / 搜索 三种屏。 */
    return (UI.itemId !== null) ? 'item' : 'overview';
  }
  /* 搜索词（v1.6.3）与快捷筛选胶囊（v6.19.0）。**刻意只是模块级状态**，不写 chatMetadata：
   * 它是"我现在想找点什么"的临时意图，不是数据；写进聊天会留下看不见的残留。
   * 关面板/切 tab/切聊天即清空。 */
  let searchQuery = '';
  let quickFilter = '';
  const QUICK_FILTERS = [
    { k: 'active', label: '本轮注入' },
    { k: 'lock', label: '已锁定' },
    { k: 'secret', label: '有秘密' },
    { k: 'off', label: '已停用' },
  ];
  function quickFilterLabel(k) {
    const f = QUICK_FILTERS.find((x) => x.k === k);
    return f ? f.label : '';
  }
  function quickFilterActiveIdSet() {
    const set = new Set();
    try {
      const ab = activeBase();
      for (const c of ((ab && ab.cats) || [])) {
        for (const it of (c.items || [])) {
          if (it && !it.rel && !it.player && it.id != null) set.add(it.id);
        }
      }
    } catch (e) {}
    return set;
  }
  function matchQuickFilter(it, filterKey, activeSet) {
    if (!filterKey) return true;
    if (filterKey === 'active') return !!(activeSet && activeSet.has(it.id));
    if (filterKey === 'lock') return it.lock === true;
    if (filterKey === 'secret') return Array.isArray(it.secrets) && it.secrets.length > 0;
    if (filterKey === 'off') return it.on === false;
    return true;
  }
  function quickFilterCounts(base) {
    const counts = { total: 0, active: 0, lock: 0, secret: 0, off: 0 };
    const activeSet = quickFilterActiveIdSet();
    for (const c of ((base && base.cats) || [])) {
      if (!c || c.name === REL_CAT_NAME) continue;
      for (const it of (c.items || [])) {
        if (!it || it.rel || it.player) continue;
        counts.total++;
        if (activeSet.has(it.id)) counts.active++;
        if (it.lock === true) counts.lock++;
        if (Array.isArray(it.secrets) && it.secrets.length > 0) counts.secret++;
        if (it.on === false) counts.off++;
      }
    }
    return counts;
  }
  /* 分类行的「展开详情」（全部标题 + 排序 / 删分类）。默认收起 —— 总览要一眼看全 7 个分类。
   * 与条目的 UI.expanded 同构：临时视图态，不落盘。 */
  let pickInputEl = null;    // 「选择文件」用的 <input type=file>（挂在宿主 document 上，用完即弃）

  function findCat(base, id) { return (base.cats || []).find((c) => c.id === id) || null; }

  /* ---------- 7. 面板 HTML（v4.0.0：固定 8 类 + 字段模板 + 地理树 + 固定关系）---------- */
  const SEARCH_MAX = 100;

  function searchBarHtml() {
    const q = searchQuery;
    const base = readBase();
    const fc = quickFilterCounts(base);
    const chips = fc.total > 0
      ? `<div class="sjda-qfilters">${QUICK_FILTERS.map((f) => `<button class="sjda-qchip${quickFilter === f.k ? ' on' : ''}" data-sjda-qfilter="${f.k}">${f.label} <span class="sjda-qcnt">${fc[f.k]}</span></button>`).join('')}</div>`
      : '';
    return `
      <div class="sjda-search">
        <input class="sjda-searchinput" data-sjda-search="1" type="search" autocomplete="off" enterkeyhint="search"
               placeholder="搜索设定（标题 / 字段 / 触发词 / 分类）" value="${esc(q)}">
        <button class="sjda-mini" data-sjda-searchclear="1"${(q || quickFilter) ? '' : ' hidden'}>清除</button>
      </div>${chips}`;
  }

  /* 把命中的片段包成 <mark>：先按原文切片、再逐段 esc。 */
  function hlText(text, q) {
    const s = String(text == null ? '' : text);
    const needle = String(q == null ? '' : q);
    if (!needle) return esc(s);
    const lower = s.toLowerCase(), nl = needle.toLowerCase();
    let out = '', i = 0, j;
    while ((j = lower.indexOf(nl, i)) >= 0) {
      out += esc(s.slice(i, j)) + '<mark class="sjda-mark">' + esc(s.slice(j, j + needle.length)) + '</mark>';
      i = j + needle.length;
    }
    return out + esc(s.slice(i));
  }

  function snippet(text, q, radius) {
    const s = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    const r = radius || 46;
    if (s.length <= r * 2) return { text: s, cutHead: false, cutTail: false };
    const at = q ? s.toLowerCase().indexOf(String(q).toLowerCase()) : -1;
    let start = at < 0 ? 0 : Math.max(0, at - r);
    if (start > 0) {
      const sp = s.lastIndexOf(' ', start);
      if (sp > 0 && start - sp < 12) start = sp + 1;
    }
    const end = Math.min(s.length, start + r * 2);
    return { text: s.slice(start, end), cutHead: start > 0, cutTail: end < s.length };
  }

  /* ---------- 条目文本工具（v2；不再读 it.body）---------- */
  function itemFieldLines(cat, it) {
    const out = [];
    for (const f of fieldsOf(cat, it && it.sub)) {
      if (f.t === 'rel') continue;
      const v = String(((it && it.fields) || {})[f.k] == null ? '' : it.fields[f.k]);
      if (v.trim() !== '') out.push({ k: f.k, v: v });
    }
    return out;
  }
  function fieldsText(it, cat, sub, skipKeys) {
    const out = [];
    for (const f of fieldsOf(cat, sub || (it && it.sub))) {
      if (f.t === 'rel') continue;
      if (skipKeys && skipKeys.indexOf(f.k) >= 0) continue;
      const v = String(((it && it.fields) || {})[f.k] == null ? '' : it.fields[f.k]);
      if (v.trim() !== '') out.push(v.trim());
    }
    return out.join('；');
  }
  function itemSummaryV2(cat, it) {
    const s = fieldsText(it, cat, it && it.sub);
    return s || '（还没填字段）';
  }
  function itemCharCount(cat, it) {
    let n = String((it && it.title) || '').length;
    for (const f of fieldsOf(cat, it && it.sub)) {
      if (f.t === 'rel') continue;
      n += String(((it && it.fields) || {})[f.k] || '').length;
    }
    return n;
  }
  function itemSearchText(cat, it) {
    const parts = [String(it.title || '')];
    for (const f of fieldsOf(cat, it.sub)) {
      if (f.t === 'rel') continue;
      const v = (it.fields || {})[f.k];
      if (v != null && String(v) !== '') parts.push(String(v));
    }
    if (Array.isArray(it.trigger)) parts.push(it.trigger.join(' '));
    return parts.join(' ');
  }
  function catPathLabel(base, cat, it) {
    if (cat === '地理环境') {
      const p = geoAncestors(base, it).map((x) => String(x.title || '').trim());
      return '地理环境 › ' + p.concat([String(it.title || '').trim()]).join(' › ');
    }
    const def = catDef(cat);
    return cat + (def && def.subs ? ' › ' + String(it.sub || def.defaultSub || '') : '');
  }
  function geoDescendants(cat, rootId) {
    const out = [];
    const items = (cat && cat.items) || [];
    const queue = [rootId];
    const seen = {};
    seen[rootId] = 1;
    while (queue.length) {
      const cur = queue.shift();
      for (const x of items) {
        if (x && x.parent === cur && !seen[x.id]) { seen[x.id] = 1; out.push(x); queue.push(x.id); }
      }
    }
    return out;
  }

  function searchResultsHtml(base, rawQ, filterKey) {
    const q = String(rawQ == null ? '' : rawQ).trim();
    const ql = q.toLowerCase();
    const fk = (filterKey == null ? quickFilter : String(filterKey || ''));
    const activeSet = fk === 'active' ? quickFilterActiveIdSet() : null;
    const rows = [];
    let total = 0;
    for (const c of (base.cats || [])) {
      if (c.name === REL_CAT_NAME) continue;
      const catHit = !!ql && String(c.name || '').toLowerCase().indexOf(ql) >= 0;
      for (const it of (c.items || [])) {
        if (!it || it.rel || it.player) continue;
        if (fk && !matchQuickFilter(it, fk, activeSet)) continue;
        if (!ql) {
          total++;
          rows.push({ catId: c.id, catName: c.name, path: catPathLabel(base, c.name, it), item: it, hitTitle: false, hitBody: false, hitTrig: false, catHit: false });
          continue;
        }
        const title = String(it.title == null ? '' : it.title);
        const body = fieldsText(it, c.name, it.sub);
        const trig = Array.isArray(it.trigger) ? it.trigger.join(' ') : '';
        const hitTitle = title.toLowerCase().indexOf(ql) >= 0;
        const hitBody = body.toLowerCase().indexOf(ql) >= 0;
        const hitTrig = trig.toLowerCase().indexOf(ql) >= 0;
        if (!catHit && !hitTitle && !hitBody && !hitTrig) continue;
        total++;
        rows.push({ catId: c.id, catName: c.name, path: catPathLabel(base, c.name, it), item: it, hitTitle, hitBody, hitTrig, catHit });
      }
    }
    rows.sort((a, b) => (b.hitTitle ? 1 : 0) - (a.hitTitle ? 1 : 0));
    const fl = quickFilterLabel(fk);
    if (!total) {
      const desc = (fk && q) ? `「<b>${esc(fl)}</b>」且匹配「<b>${esc(q)}</b>」`
        : (fk ? `「<b>${esc(fl)}</b>」` : `匹配「<b>${esc(q)}</b>」`);
      return `
      <div class="sjda-empty">没有${desc}的条目。<br>
      <button class="sjda-mini" data-sjda-searchclear="1" style="margin-top:6px">清除筛选</button></div>`;
    }
    const shown = rows.slice(0, SEARCH_MAX);
    const list = shown.map((r) => {
      const t = String(r.item.title == null ? '' : r.item.title);
      const sn = snippet(fieldsText(r.item, r.catName, r.item.sub), r.hitBody ? q : '', 46);
      const why = r.hitTrig ? '触发词命中' : ((r.catHit && !r.hitTitle && !r.hitBody) ? '分类命中' : '');
      return `
      <div class="sjda-srow" data-sjda-sopen="${esc(r.catId)}|${esc(r.item.id)}" title="点一下：进入该分类并编辑这一条">
        <div class="sjda-srowhead">
          <span class="sjda-scat">${esc(r.path)}</span>
          <span class="sjda-stitle">${t ? hlText(t, q) : '（无标题）'}</span>
          ${r.item.on === false ? '<span class="sjda-offbadge">已停用</span>' : ''}
          ${why ? `<span class="sjda-swhy">${why}</span>` : ''}
        </div>
        ${sn.text ? `<div class="sjda-sbody">${sn.cutHead ? '…' : ''}${hlText(sn.text, r.hitBody ? q : '')}${sn.cutTail ? '…' : ''}</div>` : ''}
      </div>`;
    }).join('');
    const tagHint = fl ? ` · 筛选：<b>${esc(fl)}</b>` : '';
    return `
    <div class="sjda-searchsum">找到 <b>${total}</b> 条${tagHint}${total > shown.length
      ? '（只显示前 ' + shown.length + ' 条，请把词写具体些）' : ''}
      <button class="sjda-mini" data-sjda-searchclear="1">${q && fk ? '清除筛选' : (fk ? '清除筛选' : '清除搜索')}</button></div>
    <div class="sjda-srows">${list}</div>`;
  }

  function hitBadge(it, hits, len) {
    const tr = (it && Array.isArray(it.trigger)) ? it.trigger : [];
    if (!tr.length) return '';
    const kw = '触发词：' + tr.join('、') + '｜';
    const at = (hits && typeof hits[it.id] === 'number') ? hits[it.id] : null;
    if (at == null) {
      return `<span class="sjda-hit sjda-hit-no" title="${esc(kw)}最近 ${SCAN_DEPTH} 条消息里没有出现 → 这一条目前不注入">未命中</span>`;
    }
    const ago = Math.max(0, len - 1 - at);
    const st = (it.sticky != null) ? it.sticky : 1;
    return isEntryActive(it, hits, len)
      ? `<span class="sjda-hit sjda-hit-on" title="${esc(kw)}上次命中在 ${ago} 条消息前（粘性 ${st} 轮）→ 本轮会注入">本轮注入</span>`
      : `<span class="sjda-hit sjda-hit-off" title="${esc(kw)}上次命中在 ${ago} 条消息前，已超出粘性 ${st} 轮 → 本轮不注入">已失效</span>`;
  }

  /* 条目卡（非地理分类）：标题 + 摘要（展开看全部字段）+ 操作。 */
  /* ---------- v6.13.0：秘密（含知晓人）UI 辅助 ---------- */
  function secretCandidates(base, selfId) {
    const out = [];
    const pl = playerOf(base);
    if (pl && pl.id !== selfId && isItemOn(pl)) {
      out.push({ id: pl.id || PLAYER_ID, label: (String(pl.title || '').trim() || PLAYER_DEFAULT_NAME) + '（玩家）' });
    }
    const c = (base && base.cats || []).find((x) => x && x.name === '角色');
    for (const it of ((c && c.items) || [])) {
      if (!it || it.rel || isPlayerItem(it) || it.id === selfId || !isItemOn(it)) continue;
      if (String(it.sub || defaultSub('角色')) !== '人物') continue;
      out.push({ id: it.id, label: String(it.title || '').trim() || '（未命名）' });
    }
    return out;
  }
  function secretsViewHtml(base, it) {
    if (!it || !Array.isArray(it.secrets) || !it.secrets.length) return '';
    const secs = normSecrets(it.secrets, it.id);
    if (!secs.length) return '';
    const rows = secs.map((s) => {
      const names = [];
      for (const kid of (s.knowIds || [])) {
        if (!kid || kid === it.id) continue;
        const loc = findItemById(base, kid);
        if (!loc || !loc.item || !isItemOn(loc.item)) continue;
        if (loc.cat !== '角色') continue;
        if (!isPlayerItem(loc.item) && String(loc.item.sub || defaultSub('角色')) !== '人物') continue;
        const nm = String(loc.item.title || '').trim() || (isPlayerItem(loc.item) ? PLAYER_DEFAULT_NAME : '');
        if (nm && names.indexOf(nm) < 0) names.push(nm);
      }
      if (s.knowNote) {
        for (const p of String(s.knowNote).split(/[,，、;；]/)) {
          const pn = p.trim();
          if (pn && names.indexOf(pn) < 0) names.push(pn);
        }
      }
      const pills = names.length
        ? '<span class="sjda-secchip">本人</span>' + names.map((n) => '<span class="sjda-secchip">' + esc(n) + '</span>').join('')
        : '<span class="sjda-secchip">仅本人</span>';
      return '<div class="sjda-secview-row"><div class="sjda-secview-t">' + esc(s.text) + '</div><div class="sjda-secview-k">知晓：' + pills + '</div></div>';
    }).join('');
    return '<div class="sjda-secview" data-sjda-secview="1"><div class="sjda-secview-h">秘密（防透视边界）</div>' + rows + '</div>';
  }
  function secretsEditorHtml(base, selfId, rawSecrets, scope) {
    const secs = Array.isArray(rawSecrets) ? rawSecrets : [];
    const cands = secretCandidates(base, selfId);
    const rows = secs.map((s, idx) => {
      const kids = Array.isArray(s && s.knowIds) ? s.knowIds : [];
      const chips = cands.map((cd) =>
        '<label class="sjda-secknow"><input type="checkbox" data-sjda-seckid="' + idx + '|' + esc(cd.id) + '"'
        + (kids.indexOf(cd.id) >= 0 ? ' checked' : '') + '><span>' + esc(cd.label) + '</span></label>'
      ).join('');
      return '<div class="sjda-secitem" data-sjda-secidx="' + idx + '" data-sjda-secid="' + esc((s && s.id) || '') + '">'
        + '<div class="sjda-secrow-head"><span class="sjda-formnote">秘密 #' + (idx + 1) + '</span><span class="sjda-grow"></span>'
        + '<button type="button" class="sjda-mini sjda-mini-danger" data-sjda-secdel="' + esc(scope + '|' + idx) + '">删</button></div>'
        + '<textarea class="sjda-textarea sjda-sectext" rows="2" data-sjda-sectext="' + idx + '" placeholder="客观隐藏事实（≤200字，不写阶段/倒计时）">' + esc((s && s.text) || '') + '</textarea>'
        + (cands.length ? '<div class="sjda-secknows"><span class="sjda-formnote">知晓人：</span>' + chips + '</div>' : '')
        + '<input class="sjda-input sjda-secnote" data-sjda-secnote="' + idx + '" placeholder="未建档知晓方备注（可选，如：黑鸦高层）" value="' + esc((s && s.knowNote) || '') + '">'
        + '</div>';
    }).join('');
    return '<div class="sjda-field" data-sjda-field="秘密" data-sjda-secscope="' + esc(scope) + '">'
      + '<label class="sjda-flabel">秘密（含知晓人）<span class="sjda-formnote">仅用于防不知情角色全知透视；不勾知晓人 = 仅本人知情</span></label>'
      + '<div class="sjda-seclist">' + (rows || '<div class="sjda-formhint">暂无秘密。</div>') + '</div>'
      + '<div class="sjda-itemrelacts"><button type="button" class="sjda-mini sjda-mini-ai" data-sjda-secadd="' + esc(scope) + '">＋ 添加一条秘密</button></div>'
      + '</div>';
  }
  function readSecretsFromDom(root, selfId, keepEmpty) {
    if (!root) return [];
    const nodes = Array.from(root.querySelectorAll('.sjda-secitem[data-sjda-secidx]'));
    const out = [];
    for (const node of nodes) {
      const idx = node.getAttribute('data-sjda-secidx');
      const sid = String(node.getAttribute('data-sjda-secid') || '').trim();
      const tEl = node.querySelector('[data-sjda-sectext="' + idx + '"]');
      const nEl = node.querySelector('[data-sjda-secnote="' + idx + '"]');
      const text = tEl ? String(tEl.value || '').trim() : '';
      const knowNote = nEl ? String(nEl.value || '').trim() : '';
      const knowIds = Array.from(node.querySelectorAll('[data-sjda-seckid]:checked')).map((el) => {
        const v = String(el.getAttribute('data-sjda-seckid') || '');
        const bar = v.indexOf('|');
        return bar >= 0 ? v.slice(bar + 1) : '';
      }).filter((id) => id && id !== selfId);
      if (!keepEmpty && !text) continue;
      out.push({ id: sid, text, knowIds, knowNote });
    }
    return keepEmpty ? out.slice(0, SECRET_MAX_PER_ITEM) : normSecrets(out, selfId);
  }

  function itemCardHtml(c, it, arr, hits, len, forceSet, base) {
    const on = isItemOn(it);
    const open = !!UI.expanded[it.id];
    const hasTrig = Array.isArray(it.trigger) && it.trigger.length;
    const forcedNow = !!(forceSet && forceSet[it.id]);
    const live = on && (forcedNow || !hasTrig || isEntryActive(it, hits, len));
    const itChars = itemCharCount(c.name, it);
    const ii = arr.indexOf(it);
    const fl = open ? itemFieldLines(c.name, it).map((x) => `<div class="sjda-fv"><span class="sjda-fk">${esc(x.k)}：</span>${bodyHtml(x.v)}</div>`).join('') : '';
    const secHtml = (open && c.name === '角色' && !isPlayerItem(it) && String(it.sub || defaultSub('角色')) === '人物')
      ? secretsViewHtml(base || readBase(), it) : '';
    return `
      <div class="sjda-item${on ? (live ? ' sjda-item-live' : ' sjda-item-idle') : ' sjda-item-off'}${open ? ' sjda-item-open' : ''}" data-sjda-itemcard="${esc(it.id)}" data-sjda-incat="${esc(c.id)}">
        <div class="sjda-itemhead">
          <span class="sjda-itemtitle">${it.title ? bodyHtml(it.title) : '（无标题）'}</span>
          ${it.lock === true ? '<span class="sjda-lockbadge" title="已锁定：AI 不能改或删这一条">🔒</span>' : ''}
          ${it.orgLock === true ? '<span class="sjda-kind" title="禁止整理：副 API 管理员不改/不删这一条，也不动它的关系与触发词">禁整</span>' : ''}
          ${on ? '' : '<span class="sjda-offbadge">已停用</span>'}
          ${(on && hasTrig) ? '<span class="sjda-kind">触发</span>' : ''}
          ${(on && forcedNow) ? '<span class="sjda-kind sjda-forcebadge" title="本轮强制注入：这一轮一定注入（不占 20 条上限）；重新生成 / swipe 仍有效；发下一条消息后自动撤销">强注</span>' : ''}
          ${(on && it.follow === true && canRelCat(c.name)) ? '<span class="sjda-kind" title="跟随关系：与它有关系的人在场时也注入">跟随</span>'
            : (on && c.name === '器物' && implicitFollowOwnerId(base || readBase(), it)) ? '<span class="sjda-kind" title="器物归属自动跟随：归属的人物在场时自动注入（不用勾「跟随关系」）">跟随</span>' : ''}
          ${on ? hitBadge(it, hits, len) : ''}
          <button class="sjda-mini sjda-more" data-sjda-itemexpand="${esc(it.id)}" aria-expanded="${open ? 'true' : 'false'}" title="${open ? '收起：只留标题与摘要' : '看全部字段与操作'}">${open ? '收起' : '⋯'}</button>
        </div>
        ${open && (fl || secHtml) ? `<div class="sjda-itemfields">${fl}${secHtml}</div>` : `<div class="sjda-itembody sjda-itemsum">${bodyHtml(itemSummaryV2(c.name, it))}</div>`}
        <div class="sjda-itemmeta"><span class="sjda-len" title="标题 + 字段共 ${itChars} 字（注入时还会加上分类标题与格式）">${itChars} 字</span>${on ? (hasTrig ? ' · 触发：' + esc(it.trigger.join('、')) : ' · 常驻（每轮都注入）') : ' · 停用（不注入）'}</div>
        <div class="sjda-itemacts">
          <button class="sjda-mini${on ? ' sjda-tgl-on' : ''}" data-sjda-itemtoggle="${esc(it.id)}" title="${on ? '这一条会注入给 AI。点一下停用（内容保留，随时开回来）' : '已停用：不注入给 AI。点一下启用'}">${on ? '开' : '关'}</button>
          <button class="sjda-mini" data-sjda-itemup="${esc(it.id)}"${ii === 0 ? ' disabled' : ''} title="上移">↑</button>
          <button class="sjda-mini" data-sjda-itemdown="${esc(it.id)}"${ii === arr.length - 1 ? ' disabled' : ''} title="下移">↓</button>
          <button class="sjda-mini${forcedNow ? ' sjda-tgl-on' : ''}" data-sjda-forceitem="${esc(it.id)}" title="强制注入本轮：这一轮 AI 生成一定带上它，不占 20 条上限；重新生成 / swipe 仍有效；发下一条消息后自动撤销${forcedNow ? '（点一下取消）' : ''}">${forcedNow ? '已强注' : '强制注入'}</button>
          ${(c.name === '角色' && !isPlayerItem(it)) ? `<button class="sjda-mini" data-sjda-itemstate="${esc(it.id)}" title="当前状态：当前动作 / 内心想法">状态</button>` : ''}
          <button class="sjda-mini" data-sjda-edititem="${esc(it.id)}">改</button>
          <button class="sjda-mini sjda-mini-danger" data-sjda-delitem="${esc(it.id)}">删</button>
        </div>
      </div>`;
  }

  /* 地理树：全部节点以缩进树形展示（按需展开 = 字段点开才渲染）。 */
  function geoTreeHtml(base, c, hits, len, forceSet) {
    const items = (c.items || []).filter((x) => x && !x.rel);
    if (!items.length) return `<div class="sjda-empty">这个分类还没有条目。<br>点上面的「<b>＋</b>」建一条。</div>`;
    const byId = {};
    for (const it of items) byId[it.id] = it;
    const children = {}, roots = [];
    for (const it of items) {
      const p = (it.parent && byId[it.parent] && it.parent !== it.id) ? it.parent : null;
      if (p) (children[p] = children[p] || []).push(it); else roots.push(it);
    }
    const seen = {};
    const row = (it, depth) => {
      if (seen[it.id]) return '';
      seen[it.id] = 1;
      const on = isItemOn(it);
      const open = !!UI.expanded[it.id];
      const hasTrig = Array.isArray(it.trigger) && it.trigger.length;
      const forcedNow = !!(forceSet && forceSet[it.id]);
      const live = on && (forcedNow || !hasTrig || isEntryActive(it, hits, len));
      const ind = Math.min(depth, 5) * 14;
      const fl = open ? itemFieldLines('地理环境', it).map((x) => `<div class="sjda-fv"><span class="sjda-fk">${esc(x.k)}：</span>${bodyHtml(x.v)}</div>`).join('') : '';
      return `<div class="sjda-georow${depth > 0 ? ' sjda-georow-sub' : ''}${on ? '' : ' sjda-item-off'}" data-sjda-itemcard="${esc(it.id)}" data-sjda-incat="${esc(c.id)}" style="padding-left:${ind}px">
        <div class="sjda-geohead">
          <span class="sjda-geotitle">${esc(it.title || '（无标题）')}</span>
          ${it.lock === true ? '<span class="sjda-lockbadge" title="已锁定：AI 不能改或删这一条">🔒</span>' : ''}
          ${it.orgLock === true ? '<span class="sjda-kind" title="禁止整理：副 API 管理员不改/不删这一条，也不动它的关系与触发词">禁整</span>' : ''}
          ${on ? '' : '<span class="sjda-offbadge">已停用</span>'}
          ${(on && hasTrig) ? '<span class="sjda-kind">触发</span>' : ''}
          ${(on && forcedNow) ? '<span class="sjda-kind sjda-forcebadge" title="本轮强制注入：这一轮一定注入（不占 20 条上限）；重新生成 / swipe 仍有效；发下一条消息后自动撤销">强注</span>' : ''}
          ${on ? hitBadge(it, hits, len) : ''}
          <span class="sjda-grow"></span>
          <button class="sjda-mini${on ? ' sjda-tgl-on' : ''}" data-sjda-itemtoggle="${esc(it.id)}" title="${on ? '这一条会注入给 AI。点一下停用（内容保留，随时开回来）' : '已停用：不注入给 AI。点一下启用'}">${on ? '开' : '关'}</button>
          <button class="sjda-mini" data-sjda-itemexpand="${esc(it.id)}" aria-expanded="${open ? 'true' : 'false'}" title="${open ? '收起' : '看位置 / 介绍'}">${open ? '收起' : '⋯'}</button>
          <button class="sjda-mini" data-sjda-addchild="${esc(it.id)}" title="在「${esc(it.title || '')}」下面新建子条目">＋子</button>
          <button class="sjda-mini${forcedNow ? ' sjda-tgl-on' : ''}" data-sjda-forceitem="${esc(it.id)}" title="强制注入本轮：这一轮 AI 生成一定带上它，不占 20 条上限；重新生成 / swipe 仍有效；发下一条消息后自动撤销${forcedNow ? '（点一下取消）' : ''}">${forcedNow ? '已强注' : '强制注入'}</button>
          <button class="sjda-mini" data-sjda-edititem="${esc(it.id)}">改</button>
          <button class="sjda-mini sjda-mini-danger" data-sjda-delitem="${esc(it.id)}">删</button>
        </div>
        ${fl ? `<div class="sjda-geofields">${fl}</div>` : ''}
      </div>` + (children[it.id] || []).map((ch) => row(ch, depth + 1)).join('');
    };
    let html = '';
    for (const r of roots) html += row(r, 0);
    for (const it of items) if (!seen[it.id]) html += row(it, 0);
    return `<div class="sjda-geotree">${html}</div>`;
  }

  function catItemsHtml(base, c) {
    const def = catDef(c.name);
    const arr = (c.items || []).filter((x) => x && !x.rel && !x.player);   // v5.0.0：玩家不在设定页列出
    if (!arr.length) return `<div class="sjda-empty">这个分类还没有条目。<br>点上面的「<b>＋</b>」建一条。</div>`;
    const hits = readHits();
    const len = chatLen();
    const forceSet = forceSetNow(base);
    if (def && def.tree) return geoTreeHtml(base, c, hits, len, forceSet);
    if (def && def.subs) {
      let html = '';
      for (const sub of def.subs) {
        const list = arr.filter((it) => String(it.sub || def.defaultSub || '') === sub);
        if (!list.length) continue;
        html += `<div class="sjda-subhead">${esc(sub)}<span class="sjda-subn">${list.length}</span></div>`
          + `<div class="sjda-items">${list.map((it) => itemCardHtml(c, it, arr, hits, len, forceSet, base)).join('')}</div>`;
      }
      return html;
    }
    return `<div class="sjda-items">${arr.map((it) => itemCardHtml(c, it, arr, hits, len, forceSet, base)).join('')}</div>`;
  }

  /* 分类总览：固定 8 行（CAT_DEFS 顺序）；不可增删改名。 */
  function catsOverviewHtml(base) {
    const all = base.cats || [];
    const rows = CAT_DEFS.map((def) => {
      const c = all.find((x) => x.name === def.name) || { id: newId('cat|' + def.name), name: def.name, items: [] };
      const arr = (c.items || []).filter((x) => x && !x.rel && !x.player);
      const n = arr.length;
      const open = !!UI.catOpen[c.id];
      const nOff = arr.filter((it) => it.on === false).length;
      let prevTxt = '（空分类）';
      if (n) {
        if (def.subs) prevTxt = def.subs.map((s) => s + ' ' + arr.filter((it) => String(it.sub || def.defaultSub || '') === s).length).join(' · ');
        else prevTxt = arr.slice(0, 3).map((it) => String(it.title || '').trim()).filter(Boolean).join(' · ') + (n > 3 ? ' …' : '');
      }
      return `
      <div class="sjda-card sjda-catrow${open ? ' sjda-catrow-open' : ''}" data-sjda-card="${esc(c.id)}">
        <div class="sjda-cardhead">
          <span class="sjda-cardinfo" data-sjda-opencat="${esc(c.id)}" role="button" tabindex="0" aria-expanded="${open ? 'true' : 'false'}" title="${open ? '收起' : '展开'}「${esc(c.name)}」">
            <span class="sjda-catcaret">${open ? '▾' : '▸'}</span>
            <b class="sjda-cardname">${esc(c.name)}</b>
            ${isCatOff(c.name) ? '<span class="sjda-offbadge" title="该分类已停用：提示词不注入、AI 不能写（已有条目仍注入，作者仍可手动编辑）">已停用</span>' : ''}
            ${open ? '' : `<em class="sjda-catprev">${esc(prevTxt)}</em>`}
          </span>
          <span class="sjda-badge" title="${n} 条${nOff ? '，其中 ' + nOff + ' 条停用' : ''}">${n}</span>
          <button class="sjda-mini sjda-additem" data-sjda-additem="${esc(c.id)}" title="在「${esc(c.name)}」里新建一条">＋</button>
        </div>
        <div class="sjda-cardbody"${open ? '' : ' style="display:none"'}>${open ? catItemsHtml(base, c) : ''}</div>
      </div>`;
    }).join('');
    return `<div class="sjda-cards">${rows}</div>`;
  }

  /* ---------- 表单（v4.0.0：Schema 驱动；字段标签在输入框上方，禁止把字段名当占位）---------- */
  function relFieldHtml(base, cat, sub, f, itOrNull) {
    const itId = itOrNull ? itOrNull.id : '';      // 新建页 = ''：按钮照样有；点击时先落盘拿 id（panelRelAdd）
    const R = relIndex(base);
    const delAttr = (kind, a, b, ab, ba) => esc([kind, a, b, encodeURIComponent(ab || ''), encodeURIComponent(ba || '')].join('|'));
    const delBtn = (kind, a, b, ab, ba) => '<button class="sjda-mini sjda-mini-danger" data-sjda-reldelr="' + delAttr(kind, a, b, ab, ba) + '">删</button>';
    const addBtn = (key, label) => '<button class="sjda-mini sjda-mini-ai" data-sjda-reladdk="' + esc(key + '|' + itId) + '">＋ ' + label + '</button>';
    /* v4.0.4：每一行关系都要能「改」——称谓类改称谓，无称谓类换对象（选条目框预选当前）。 */
    const editBtn = (key, selfId, otherId) => '<button class="sjda-mini" data-sjda-reledge="' + esc([key, selfId, otherId].join('|')) + '">改</button>';
    const rowOf = (txt, acts) => '<div class="sjda-relrow"><span>' + txt + '</span><span class="sjda-grow"></span>' + acts + '</div>';
    const L = (label) => '<div class="sjda-formhint">' + label + '</div>';
    if (f.rel === 'affil') {
      const list = R.affilBy[itId] || [];
      return (list.length ? list.map((x) => rowOf(esc(playerTagged(base, x.id, x.name)) + '（' + esc(x.label || '') + '）',
          '<button class="sjda-mini" data-sjda-reledge="' + esc('affil|' + itId + '|' + x.id) + '">改</button>' + delBtn('affil', itId, x.id))).join('')
        : L('还没有所属势力。')) + '<div class="sjda-itemrelacts">' + addBtn('affil', '添加势力') + '</div>';
    }
    if (f.rel === 'place') {
      const list = R.placeBy[itId] || [];
      const merged = (R.placeMerged && R.placeMerged[itId]) || [];
      /* v4.0.14：旧数据里同链冗余的位置（北京 + 海淀区）读时已折叠，这里明说并到了哪（保存任一位置/地理后落盘归一）。 */
      const mgHtml = merged.length
        ? '<div class="sjda-formhint">已按地理层级合并：' + merged.map((m) => esc(m.from) + ' → ' + esc(m.to) + (m.toLabel ? '（' + esc(m.toLabel) + '）' : '')).join('；') + '</div>'
        : '';
      return (list.length ? list.map((x) => rowOf(esc(playerTagged(base, x.id, x.name)) + (x.label ? '（' + esc(x.label) + '）' : ''),
          editBtn('place', itId, x.id) + delBtn('place', itId, x.id))).join('') : L('还没设位置（所在地 / 校区）。'))
        + mgHtml + '<div class="sjda-itemrelacts">' + addBtn('place', '添加位置') + '</div>';
    }
    if (f.rel === 'own') {
      const list = R.ownBy[itId] || [];
      return (list.length ? list.map((x) => rowOf(esc(playerTagged(base, x.id, x.name)), editBtn('own', itId, x.id) + delBtn('own', x.id, itId))).join('') : L('还没有器物。'))
        + '<div class="sjda-itemrelacts">' + addBtn('own', '添加器物') + '</div>';
    }
    if (f.rel === 'addr') {
      const x = R.addrBy[itId];
      return (x ? rowOf(esc(playerTagged(base, x.id, x.name)), editBtn('addr', itId, x.id) + delBtn('addr', itId, x.id)) : L('还没设常住地址。'))
        + (x ? '' : '<div class="sjda-itemrelacts">' + addBtn('addr', '选择常住地址') + '</div>');
    }
    if (f.rel === 'owner') {
      const x = R.ownerOf[itId];
      return (x ? rowOf(esc(playerTagged(base, x.id, x.name)), editBtn('owner', itId, x.id) + delBtn('own', itId, x.id)) : L('还没有主人。'))
        + (x ? '' : '<div class="sjda-itemrelacts">' + addBtn('owner', '选择角色') + '</div>');
    }
    if (f.rel === 'master') {
      const x = R.masterOf[itId];
      return (x ? rowOf(esc(playerTagged(base, x.id, x.name)), editBtn('master', itId, x.id) + delBtn('master', itId, x.id)) : L('还没有主人。'))
        + (x ? '' : '<div class="sjda-itemrelacts">' + addBtn('master', '选择主人') + '</div>');
    }
    if (f.rel === 'pet') {
      const list = R.petsOf[itId] || [];
      return (list.length ? list.map((x) => rowOf(esc(playerTagged(base, x.id, x.name)), editBtn('pet', itId, x.id) + delBtn('master', x.id, itId))).join('') : L('没有宠物就空着。'))
        + '<div class="sjda-itemrelacts">' + addBtn('pet', '添加宠物') + '</div>';
    }
    if (f.rel === 'member') {
      const list = R.membersOf[itId] || [];
      return (list.length ? list.map((x) => rowOf(esc(playerTagged(base, x.id, x.name)) + '（' + esc(x.label || '') + '）', editBtn('affil', x.id, itId) + delBtn('affil', x.id, itId))).join('') : L('还没有主要成员。'))
        + '<div class="sjda-itemrelacts">' + addBtn('member', '添加成员') + '</div>';
    }
    if (f.rel === 'aboutRole' || f.rel === 'aboutOrg' || f.rel === 'aboutGeo') {
      const want = FIELD_REL[f.rel].cat;
      const list = (R.aboutOf[itId] || []).filter((x) => x.cat === want);
      return (list.length ? list.map((x) => rowOf(esc(playerTagged(base, x.id, x.name)), editBtn(f.rel, itId, x.id) + delBtn('about', itId, x.id))).join('') : L('空着也行。'))
        + '<div class="sjda-itemrelacts">' + addBtn(f.rel, '添加') + '</div>';
    }
    return '';
  }

  function itemRelEdges(base, selfId, kind) {
    const rc = relCatOf(base);
    return ((rc && rc.items) || []).filter((e) => e && e.rel && e.rel.kind === kind && isItemOn(e)
      && (e.rel.a === selfId || e.rel.b === selfId));
  }

  function itemFormHtml(base) {
    const c = findCat(base, UI.catId);
    if (!c) { UI.catId = null; UI.itemId = null; return catsOverviewHtml(base); }
    const def = catDef(c.name);
    if (!def) { UI.catId = null; UI.itemId = null; return catsOverviewHtml(base); }
    const arr = c.items || [];
    const editing = UI.itemId ? arr.find((i) => i.id === UI.itemId) : null;
    if (UI.itemId && !editing) { UI.itemId = null; return catsOverviewHtml(base); }
    const pre = (!editing && UI.prefill) ? UI.prefill : null;
    const preBanner = pre
      ? ('<div class="sjda-fbprefill"><b>来自反馈</b><div>' + esc(pre.advice || '（没有给出建议）') + '</div></div>')
      : '';
    const fdDraft = (UI.formDraft && UI.formDraft.catId === UI.catId && String(UI.formDraft.itemId || '') === String(UI.itemId || '')) ? UI.formDraft : null;
    let sub = '';
    if (def.subs) {
      sub = (UI.subDraft && def.subs.indexOf(UI.subDraft) >= 0) ? UI.subDraft
        : (editing ? String(editing.sub || def.defaultSub || def.subs[0]) : (def.defaultSub || def.subs[0]));
    }
    const fields = fieldsOf(c.name, sub);
    const fval = (k) => {
      if (fdDraft && fdDraft.fields && Object.prototype.hasOwnProperty.call(fdDraft.fields, k)) return String(fdDraft.fields[k]);
      return (editing && editing.fields && editing.fields[k] != null) ? String(editing.fields[k]) : '';
    };
    const subSel = def.subs ? `
        <div class="sjda-field" data-sjda-field="二级">
          <label class="sjda-flabel">${c.name === '角色' ? '类别' : '类型'}<span class="sjda-freq">*</span></label>
          <select class="sjda-input sjda-finput" data-sjda-f-sub>
            ${def.subs.map((s) => `<option value="${esc(s)}"${s === sub ? ' selected' : ''}>${esc(s)}</option>`).join('')}
          </select>
        </div>` : '';
    let parentSel = '';
    if (def.tree) {
      const banned = {};
      if (editing) { banned[editing.id] = 1; for (const ch of geoDescendants(c, editing.id)) banned[ch.id] = 1; }
      const byId = {};
      for (const it of arr) if (it && !it.rel) byId[it.id] = it;
      const kids = {}, roots = [];
      for (const it of arr) {
        if (!it || it.rel) continue;
        const p = (it.parent && byId[it.parent]) ? it.parent : null;
        if (p) (kids[p] = kids[p] || []).push(it); else roots.push(it);
      }
      const curParent = (fdDraft && fdDraft.parent != null) ? String(fdDraft.parent) : (editing ? String(editing.parent || '') : String(UI.parentDraft || ''));
      const opts = ['<option value="">（顶级）</option>'];
      const seen = {};
      const walk = (it, depth) => {
        if (banned[it.id] || seen[it.id]) return;
        seen[it.id] = 1;
        opts.push(`<option value="${esc(it.id)}"${it.id === curParent ? ' selected' : ''}>${'　'.repeat(Math.min(depth + 1, 6))}${esc(it.title || '（无标题）')}</option>`);
        for (const ch of (kids[it.id] || [])) walk(ch, depth + 1);
      };
      for (const r of roots) walk(r, 0);
      for (const it of arr) if (it && !it.rel && !seen[it.id]) walk(it, 0);
      parentSel = `
        <div class="sjda-field" data-sjda-field="上级">
          <label class="sjda-flabel">上级<span class="sjda-formnote">「位置」写相对上级的位置；不选 = 顶级</span></label>
          <select class="sjda-input sjda-finput" data-sjda-f-parent>${opts.join('')}</select>
        </div>`;
    }
    /* v4.0.12：编辑页分区——直接填写的字段在上，关系类（选条目）字段统一放到下方，方便先填完本条目再连关系。 */
    const fieldOne = (f) => {
      const req = f.req ? '<span class="sjda-freq">*</span>' : '';
      if (f.t === 'rel') {
        return `<div class="sjda-field" data-sjda-field="${esc(f.k)}"><label class="sjda-flabel">${esc(f.k)}</label>${relFieldHtml(base, c.name, sub, f, editing)}</div>`;
      }
      const val = fval(f.k);
      const input = f.t === 'text'
        ? `<textarea class="sjda-textarea sjda-finput" data-sjda-f="${esc(f.k)}" placeholder="">${esc(val)}</textarea>`
        : `<input class="sjda-input sjda-finput" data-sjda-f="${esc(f.k)}" placeholder="" value="${esc(val)}">`;
      return `
        <div class="sjda-field" data-sjda-field="${esc(f.k)}">
          <label class="sjda-flabel">${esc(f.k)}${req}</label>
          ${input}
        </div>`;
    };
    const plainFieldsHtml = fields.filter((f) => f.t !== 'rel').map(fieldOne).join('');
    const relFieldsHtml = fields.filter((f) => f.t === 'rel').map(fieldOne).join('');
    /* R1 角色关系 / R2 常住地址 / R5 势力关系：不是模板字段，以「关系」区追加在字段后 */
    let extraRel = '';
    if (c.name === '角色' && sub === '人物') {
      extraRel += `
        <div class="sjda-field" data-sjda-field="常住地址">
          <label class="sjda-flabel">常住地址<span class="sjda-formnote">角色的常住地点（可不设）</span></label>
          ${relFieldHtml(base, c.name, sub, { k: '常住地址', rel: 'addr' }, editing)}
        </div>`;
    }
    if ((c.name === '角色' && sub === '人物') || c.name === '势力组织') {
      const kind = c.name === '角色' ? 'role' : 'orgrel';
      const asked = c.name === '角色' ? '关系' : '势力关系';
      const edges = editing ? itemRelEdges(base, editing.id, kind) : [];
      const rows = edges.map((e) => {
        const isA = e.rel.a === editing.id;
        const otherId = isA ? e.rel.b : e.rel.a;
        const other = playerTagged(base, otherId, titleOf(base, otherId) || '（已删除）');
        /* v4.0.2：只显示本方向的称谓（关系不是同词，不拿另一方向的词冒充）；空了就明说「未写称谓」。 */
        const myRole = isA ? (e.rel.ba || '') : (e.rel.ab || '');
        const role = myRole || '未写称谓';
        const edgeAttr = esc([kind, e.rel.a, e.rel.b, encodeURIComponent(e.rel.ab || ''), encodeURIComponent(e.rel.ba || ''), editing.id].join('|'));
        return '<div class="sjda-relrow"><span>' + esc(other) + '（' + esc(role) + '）</span><span class="sjda-grow"></span>'
          + '<button class="sjda-mini" data-sjda-reledge="' + edgeAttr + '">改</button>'
          + '<button class="sjda-mini sjda-mini-danger" data-sjda-reldelr="' + edgeAttr + '">删</button></div>';
      }).join('');
      extraRel += `
        <div class="sjda-field" data-sjda-field="${asked}">
          <label class="sjda-flabel">${asked}<span class="sjda-formnote">对方是此人的什么（可不设）</span></label>
          ${rows || '<div class="sjda-formhint">还没有' + asked + '。</div>'}
          <div class="sjda-itemrelacts"><button class="sjda-mini sjda-mini-ai" data-sjda-reladdk="${esc(kind + '|' + (editing ? editing.id : ''))}">＋ 添加${asked}</button></div>
        </div>`;
    }
    const canFollow = canRelCat(c.name);
    const relFollowNote = (canFollow && c.name !== '地理环境')
      ? '<div class="sjda-formhint sjda-relfollowhint">想让它跟着关系里的对方出现（成员在场 → 势力也来；相关人物在场 → 旧事也来）？展开下面「高级」勾<b>跟随关系</b>并填<b>触发词</b>。（<b>器物</b>有归属人物关系时会<b>自动跟随</b>，不用勾。）</div>'
      : '';
    const advOpen = editing && (editing.sticky != null || (Array.isArray(editing.trigger) && editing.trigger.length) || (canFollow && editing.follow === true) || editing.orgLock === true);
    const followVal = fdDraft ? !!fdDraft.follow : !!(editing && editing.follow === true);
    const lockVal = fdDraft ? !!fdDraft.lock : !!(editing && editing.lock === true);
    const orgLockVal = fdDraft ? !!fdDraft.orgLock : !!(editing && editing.orgLock === true);
    const titleVal = fdDraft ? String(fdDraft.title || '') : (editing ? String(editing.title || '') : (pre ? String(pre.title || '') : ''));
    const trigVal = fdDraft ? String(fdDraft.trigger || '') : (editing && Array.isArray(editing.trigger) ? editing.trigger.join('，') : '');
    const stickyVal = fdDraft ? String(fdDraft.sticky || '') : (editing && editing.sticky != null ? String(editing.sticky) : '');
    const followRow = canFollow
      ? `<label class="sjda-secrow" style="margin-top:8px"><input type="checkbox" data-sjda-f-follow${followVal ? ' checked' : ''}> 跟随关系
            <span>勾上后：<b>与它有关系的条目在场时（主人 / 所属势力 / 关联人物 / 关联地点…），这条没被点名也会一起注入</b>（只拉一跳、每轮最多 7 条，与器物自动跟随共用）。<b>必须先填触发词</b>，否则本来就常驻，勾了没用。器物与普通人物有「归属」关系时会自动跟随，不用勾（归属玩家不自动跟随）。</span></label>`
      : '';
    const advHintGeo = c.name === '地理环境' ? '地理子条目新建时默认用标题作触发词。' : '';
    return `
      <div class="sjda-detailhead sjda-detailhead-edit">
        <button class="sjda-mini" data-sjda-canceledit="1">‹ 返回</button>
        <span class="sjda-detailname">${editing ? esc(editing.title || '（无标题）') : '新建条目'}</span>
        <span class="sjda-grow"></span>
        <button class="sjda-btn sjda-btn-primary" data-sjda-saveitem="1">${editing ? '保存' : '添加'}</button>
      </div>
      <div class="sjda-form sjda-formpage">
        ${preBanner}
        ${subSel}
        <div class="sjda-field" data-sjda-field="标题">
          <label class="sjda-flabel">标题<span class="sjda-freq">*</span><span class="sjda-formnote">条目名，会原样注入给 AI</span></label>
          <input class="sjda-input sjda-finput" data-sjda-f-title placeholder="" value="${esc(titleVal)}">
        </div>
        ${parentSel}
        ${plainFieldsHtml}
        ${(c.name === '角色' && sub === '人物') ? secretsEditorHtml(base, editing ? editing.id : '', (fdDraft && Array.isArray(fdDraft.secrets)) ? fdDraft.secrets : (editing ? editing.secrets : []), 'item') : ''}
        ${relFieldsHtml}
        ${extraRel}
        ${relFollowNote}
        <details class="sjda-adv"${advOpen ? ' open' : ''}>
          <summary>高级：触发词 / 粘性${canFollow ? ' / 跟随关系' : ''} / 锁定 / 禁止整理</summary>
          <div class="sjda-frow">
            <input class="sjda-input sjda-f-trigger" data-sjda-f-trigger placeholder="触发词（留空 = 常驻）" value="${esc(trigVal)}">
            <input class="sjda-input sjda-f-sticky" data-sjda-f-sticky type="number" min="0" max="9" inputmode="numeric" placeholder="粘性轮数" value="${esc(stickyVal)}">
          </div>
          <div class="sjda-formhint"><b>留空 = 常驻</b>（每轮都注入）。填了<b>触发词</b>（逗号分隔）→ 这条只在最近几条消息里出现该词、或还在<b>粘性轮数</b>内时才注入。${advHintGeo}</div>
          ${followRow}
          <label class="sjda-secrow" style="margin-top:8px"><input type="checkbox" data-sjda-f-lock${lockVal ? ' checked' : ''}> 锁定
            <span><b>AI 不能改、不能删这一条。</b>你自己仍可随时改。</span></label>
          <label class="sjda-secrow" style="margin-top:6px"><input type="checkbox" data-sjda-f-orglock${orgLockVal ? ' checked' : ''}> 禁止整理
            <span><b>副 API 接管时管理员不改 / 不删这一条，也不动它的关系与触发词</b>（主 API 写入模式只约束旧版整理；和「锁定」相互独立）。</span></label>
        </details>
        ${editing ? `<button class="sjda-btn sjda-formdel" data-sjda-delitem="${esc(editing.id)}">删除这一条</button>` : ''}
      </div>`;
  }

  /* 体量分布（v2：共用 renderCtx；单条按 itemRenderLines 计）。 */
  function sizeReport(base, full) {
    const fullBase = full || base;
    const ctx = renderCtx(fullBase);
    const hang = relHangLines(base, fullBase, ctx.rel);
    const cats = [];
    let sumCats = 0;
    for (const c of (base.cats || [])) {
      if (c.name === REL_CAT_NAME) continue;
      const chars = renderText({ v: 2, cats: [c] }, ctx).length;
      if (!chars) continue;
      cats.push({ name: String(c.name || ''), chars });
      sumCats += chars;
    }
    cats.sort((a, b) => b.chars - a.chars);
    const items = [];
    for (const c of (base.cats || [])) {
      if (c.name === REL_CAT_NAME) continue;
      const def = catDef(c.name);
      for (const it of (c.items || [])) {
        if ((isPlayerItem(it) && !(isGodMode() && playerInjectOn())) || !isItemOn(it)) continue;
        const sub = def && def.subs ? String(it.sub || def.defaultSub || '') : '';
        const chars = itemRenderLines(it, c.name, sub, fullBase, ctx.rel, hang, 0).join('\n').length;
        if (!chars) continue;
        const label = c.name === '地理环境'
          ? (geoAncestors(fullBase, it).map((x) => String(x.title || '').trim()).concat([String(it.title || '')]).join(' > '))
          : String(it.title || '（无标题）');
        items.push({ title: label, chars });
      }
    }
    items.sort((a, b) => b.chars - a.chars);
    const withHowto = !mgrIsSub();
    const ptext = macroResolve(playerBlockText(fullBase, withHowto, undefined, ctx.rel));    // 玩家名含 <user> 时按解析后长度计
    return { cats, items, player: ptext.length, total: macroResolve(coreText(base, fullBase, withHowto)).length, sumCats };
  }

  /* 旧结构只读壳（legacy）：不渲染表单 / 树 / 不调 activeBase。 */
  function legacyNoticeHtml() {
    return `<div class="sjda-legacy">
      <div class="sjda-legacytitle">这是旧结构（版本 1）的聊天设定</div>
      <div class="sjda-legacytext">旧结构<b>只读</b>：不会注入给 AI、不接受 AI 写入，也不能在这里编辑。<br>
      请点下面「导出旧数据」，用离线<b>桌面编辑器</b>迁移成新格式（版本 2），再用「导入」替换成新设定。</div>
      <div class="sjda-legacyacts"><button class="sjda-btn" data-sjda-export="1">导出旧数据（版本 1）</button></div>
    </div>`;
  }

  function bodyInnerHtml() {
    if (isLegacyChat()) {
      if (UI.tab === 'cur' || UI.tab === 'dirs' || UI.tab === 'inj' || UI.tab === 'player' || UI.tab === 'cfg' || UI.tab === 'story') return legacyNoticeHtml();
    }
    if (UI.tab === 'cfg') return cfgPageHtml();
    const base = readBase();
    if (UI.tab === 'player') return playerPageHtml(base);
    if (UI.tab === 'story') return storyPageHtml();
    if (UI.tab === 'fb') return fbPageHtml();
    if (UI.tab === 'inj') return injPageHtml();
    if (UI.tab === 'dirs') return dirsPageHtml();
    const v = viewOf();
    if (v === 'search') return searchResultsHtml(base, searchQuery, quickFilter);
    if (v === 'item') return itemFormHtml(base);
    return personaNoticeHtml() + curToolbarHtml() + curHeadHtml(base) + catsOverviewHtml(base);
  }

  /* =====================================================================
   * 玩家页（v5.0.0）：面板第一页签 —— 身份 / 关系（复用 relFieldHtml）/ 金钱 / 物品
   * 方案见 _docs/优化方案-玩家页.md §7
   * ===================================================================== */
  function ensurePlayerForPanel() {
    if (isLegacyChat()) return;
    try {
      const base = readBase();
      const r = ensurePlayer(base);
      if (r.ok && r.created) { writeBase(base); inject(); }
    } catch (e) { warn('创建玩家失败', e); }
  }
  function playerMutate(fn, okMsg) {
    const base = readBase();
    const pl = playerOf(base);
    if (!pl) { toast('warning', '还没有玩家。'); return false; }
    const ext = normPlayerExt(pl.playerExt);
    const r = fn(base, pl, ext);
    if (!r || !r.ok) { toast('warning', (r && r.why) || '没保存成功'); return false; }
    pl.playerExt = ext;
    writeBase(base); inject(); rerender();
    if (okMsg) toast('success', okMsg);
    return true;
  }
  /* v5.3.2 玩家资料：编辑模式「保存资料」——只写回你改过的字段（未改字段保留 base 最新值，AI 期间更新不会被覆盖）；
   * 没改动就直接退出编辑、不写盘（不推基线）。当前动作已并入表单字段（PLAYER_EDIT_FIELDS）。 */
  function playerSaveIdentity() {
    const root = panelRoot(); if (!root || !playerDraft) return false;
    const base = readBase(); const pl = playerOf(base);
    if (!pl) { toast('warning', '还没有玩家。'); return false; }
    const val = (k) => { const el = root.querySelector('[data-sjda-pf="' + k + '"]'); return el ? String(el.value || '').trim() : ''; };
    const name = val('名称');
    if (!name) { toast('warning', '玩家名称不能为空。'); return false; }
    const c = playerCatOf(base);
    const dup = c && (c.items || []).find((x) => x && !x.rel && !isPlayerItem(x) && String(x.title || '').trim() === name);
    if (dup) { toast('warning', '已有同名角色「' + name + '」—— 玩家名不能与角色重名（关系按名字认人）。'); return false; }
    const snap = playerDraft.base;
    const F = Object.assign({}, pl.fields || {});   // 以 base 最新值为底（保留 AI 更新的值）
    let changed = false;
    if (name !== String(snap.title || '').trim()) { pl.title = name; changed = true; }
    for (const k of playerEditFields()) {
      const nv = val(k);
      const ov = String(snap.f[k] == null ? '' : snap.f[k]).trim();
      if (nv === ov) continue;                       // 没改过 → 保留 base 最新值
      if (nv) F[k] = nv; else delete F[k];
      changed = true;
    }
    if (isGodMode()) {
      const trigRaw = val('触发词');
      if (trigRaw !== String(snap.trigger || '')) {
        const trig = normTriggerList(trigRaw);
        if (trig.length) pl.trigger = trig; else delete pl.trigger;
        changed = true;
      }
      const stickyRaw = val('粘性');
      if (stickyRaw !== String(snap.sticky || '')) {
        const n = Math.floor(Number(stickyRaw));
        if (stickyRaw !== '' && Number.isFinite(n) && n >= 0) pl.sticky = Math.min(n, 9); else delete pl.sticky;
        changed = true;
      }
    }
    if (!changed) {
      const pSecDom = root.querySelector('[data-sjda-secscope="player"]') ? readSecretsFromDom(root, pl.id) : null;
      if (pSecDom && JSON.stringify(pSecDom) !== JSON.stringify(normSecrets(snap.secrets, pl.id))) {
        if (pSecDom.length) pl.secrets = pSecDom; else delete pl.secrets;
        changed = true;
      }
    } else {
      const pSecDom = root.querySelector('[data-sjda-secscope="player"]') ? readSecretsFromDom(root, pl.id) : null;
      if (pSecDom) {
        if (pSecDom.length) pl.secrets = pSecDom; else delete pl.secrets;
      }
    }
    if (!changed) { playerEditExit(); rerender({ top: true }); return true; }
    pl.fields = F;
    writeBase(base); inject();
    playerEditExit(); rerender({ top: true });
    toast('success', '玩家资料已保存。');
    return true;
  }
  function parseUnitsText(s) {
    const out = [];
    for (const raw of String(s || '').split(/[,，、]/)) {
      const seg = raw.trim(); if (!seg) continue;
      const m = seg.split(/[:：]/);
      const nm = String(m[0] || '').trim(); if (!nm) return null;
      if (out.length === 0) out.push({ name: nm, step: 1 });
      else {
        const st = Math.floor(Number(m[1]));
        if (!Number.isFinite(st) || st < 2) return null;
        out.push({ name: nm, step: st });
      }
    }
    return out.length ? out : null;
  }
  function playerSheetVal(sh, attr) { const el = sh.querySelector('[' + attr + ']'); return el ? String(el.value || '').trim() : ''; }
  /* v5.0.0 修：无币种时点「＋ 账户 / ＋ 负债」→ 先弹添加币种（`after` 记住下一步），保存后自动接着弹对应浮层 */
  let playerCurAfter = '';
  function openPlayerCurSheet(id, after) {
    const base = readBase(); const pl = playerOf(base);
    if (!pl) { toast('warning', '还没有玩家。'); return; }
    const ext = normPlayerExt(pl.playerExt);
    const cur = id ? ext.money.currencies.find((c) => c.id === id) : null;
    if (id && !cur) { toast('warning', '找不到这个币种。'); return; }
    playerCurAfter = after || '';
    const isNew = !cur;
    const isBase = !!cur && ext.money.base === cur.id;
    const unitsTxt = cur ? cur.units.map((u, i) => (i === 0 ? u.name : (u.name + ':' + u.step))).join(',') : '元,角:10,分:10';
    const chainNote = (playerCurAfter === 'acct') ? '<div class="sjda-formhint"><b>保存这个币种后会接着弹出「添加账户」。</b></div>'
      : (playerCurAfter === 'debt') ? '<div class="sjda-formhint"><b>保存这个币种后会接着弹出「添加负债」。</b></div>' : '';
    const presetRow = isNew
      ? '<div class="sjda-itemrelacts" style="margin:8px 0 0"><span class="sjda-formnote">快捷预设：</span>'
        + '<button type="button" class="sjda-mini" data-sjda-pcpreset="cny">人民币（元/角/分）</button>'
        + '<button type="button" class="sjda-mini" data-sjda-pcpreset="usd">美元（美元/美分）</button>'
        + '<button type="button" class="sjda-mini" data-sjda-pcpreset="hp">金加隆（金加隆/银西可/铜纳特）</button></div>'
      : '';
    openSheet({
      title: isNew ? '添加币种' : '修改币种',
      body: '<div class="sjda-sheetnote" style="margin-top:0">单位链：第 1 个是主单位，后面写「名称:进位」（多少个该单位 = 1 个上一级）。例：<b>元,角:10,分:10</b> 或 <b>金加隆,银西可:17,铜纳特:29</b>。十进制（各级进位是 10 的幂）按小数显示，其余按逐级单位名显示。</div>'
        + chainNote + presetRow
        + '<div class="sjda-field"><label class="sjda-flabel">名称<span class="sjda-freq">*</span></label><input class="sjda-input sjda-finput" data-sjda-pc-name value="' + esc(cur ? cur.name : '') + '"></div>'
        + '<div class="sjda-field"><label class="sjda-flabel">符号<span class="sjda-formnote">可空，如 ￥ / $</span></label><input class="sjda-input sjda-finput" data-sjda-pc-sym value="' + esc(cur ? cur.symbol : '') + '"></div>'
        + '<div class="sjda-field"><label class="sjda-flabel">单位链<span class="sjda-freq">*</span></label><input class="sjda-input sjda-finput" data-sjda-pc-units value="' + esc(unitsTxt) + '"></div>'
        + '<div class="sjda-field"><label class="sjda-flabel">汇率<span class="sjda-formnote">1 该币种主单位 = ? 基准币种主单位（基准币种固定 1）</span></label><input class="sjda-input sjda-finput" data-sjda-pc-rate value="' + esc(isBase ? '1' : String(cur ? cur.rate : 1)) + '"></div>'
        + '<div class="sjda-sheeterr" data-sjda-rlerr="1"></div>',
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button><button class="sjda-btn sjda-btn-primary" data-sjda-pcurok="' + esc(id || '') + '">' + (isNew ? '添加' : '保存') + '</button>',
    });
  }
  function playerCurPreset(kind) {
    const sh = sheetEl(); if (!sh) return;
    const P = {
      cny: { name: '人民币', sym: '¥', units: '元,角:10,分:10' },
      usd: { name: '美元', sym: '$', units: '美元,美分:100' },
      hp: { name: '金加隆', sym: '', units: '金加隆,银西可:17,铜纳特:29' },
    }[kind];
    if (!P) return;
    const set = (attr, val) => { const el = sh.querySelector('[' + attr + ']'); if (el) el.value = val; };
    set('data-sjda-pc-name', P.name); set('data-sjda-pc-sym', P.sym); set('data-sjda-pc-units', P.units);
  }
  function playerCurOk(id) {
    const sh = sheetEl(); if (!sh) return;
    const name = playerSheetVal(sh, 'data-sjda-pc-name');
    if (!name) { relLabelErr('币种名称必填。'); return; }
    const units = parseUnitsText(playerSheetVal(sh, 'data-sjda-pc-units'));
    if (!units) { relLabelErr('单位链写不对：如 元,角:10,分:10（第 1 个是主单位，后面每个写「名称:进位」，进位是 ≥2 的整数）。'); return; }
    const base = readBase(); const pl = playerOf(base); if (!pl) { relLabelErr('还没有玩家。'); return; }
    const ext = normPlayerExt(pl.playerExt);
    const cur0 = id ? ext.money.currencies.find((c) => c.id === id) : null;
    if (id && !cur0) { relLabelErr('找不到这个币种。'); return; }
    if (ext.money.currencies.some((c) => c.id !== id && c.name === name)) { relLabelErr('已有同名币种「' + name + '」。'); return; }
    const isBase = !!cur0 && ext.money.base === cur0.id;
    const rateN = Number(playerSheetVal(sh, 'data-sjda-pc-rate'));
    const rate = (isBase || (!cur0 && !ext.money.currencies.length)) ? 1 : rateN;
    if (!(rate > 0)) { relLabelErr('汇率要写正数（1 该币种 = ? 基准币种）。'); return; }
    if (cur0) { cur0.name = name; cur0.symbol = playerSheetVal(sh, 'data-sjda-pc-sym'); cur0.units = units; cur0.rate = rate; }
    else {
      const nc = { id: nextListId(ext.money.currencies, 'c'), name, symbol: playerSheetVal(sh, 'data-sjda-pc-sym'), units, rate: ext.money.currencies.length ? rate : 1 };
      ext.money.currencies.push(nc);
      if (!ext.money.base) ext.money.base = nc.id;
    }
    pl.playerExt = ext;
    const after = playerCurAfter; playerCurAfter = '';
    closeSheet(); writeBase(base); inject(); rerender();
    toast('success', cur0 ? '已保存币种。' : '已添加币种。');
    if (after === 'acct') openPlayerAcctSheet('');
    else if (after === 'debt') openPlayerDebtSheet('');
  }
  function playerCurDel(id) {
    const base0 = readBase(); const pl0 = playerOf(base0);
    if (!pl0) { toast('warning', '还没有玩家。'); return; }
    const ext0 = normPlayerExt(pl0.playerExt);
    if (ext0.money.currencies.length <= 1) { toast('warning', '至少保留 1 个币种。'); return; }
    if (!ext0.money.currencies.some((c) => c.id === id)) { toast('warning', '找不到这个币种。'); return; }
    const w = hostWin();
    if (w && typeof w.confirm === 'function' && !w.confirm('删除这个币种？（用它记的账户 / 负债会一起删除）')) return;
    playerMutate((base, pl, ext) => {
      const cur = ext.money.currencies.find((c) => c.id === id);
      if (!cur) return { ok: false, why: '找不到这个币种。' };
      if (ext.money.currencies.length <= 1) return { ok: false, why: '至少保留 1 个币种。' };
      ext.money.currencies = ext.money.currencies.filter((c) => c.id !== id);
      ext.money.accounts = ext.money.accounts.filter((a) => a.cur !== id);
      ext.money.debts = ext.money.debts.filter((d) => d.cur !== id);
      if (ext.money.base === id) {
        const nb = ext.money.currencies[0];
        const oldRate = Number(nb.rate) > 0 ? Number(nb.rate) : 1;
        if (oldRate !== 1) {
          for (const c of ext.money.currencies) {
            if (c.id === nb.id) continue;
            const r = Number(c.rate) > 0 ? Number(c.rate) : 1;
            c.rate = Math.round((r / oldRate) * 1e6) / 1e6;
          }
        }
        ext.money.base = nb.id; nb.rate = 1;
      }
      return { ok: true };
    }, '已删除币种。');
  }
  function playerCurSetBase(id) {
    const base0 = readBase(); const pl0 = playerOf(base0);
    if (!pl0) { toast('warning', '还没有玩家。'); return; }
    const ext0 = normPlayerExt(pl0.playerExt);
    if (ext0.money.currencies.length <= 1) { toast('warning', '至少保留 1 个币种。'); return; }
    const cur0 = ext0.money.currencies.find((c) => c.id === id);
    if (!cur0) { toast('warning', '找不到这个币种。'); return; }
    if (ext0.money.base === id) { toast('info', '这已经是基准币种。'); return; }
    const w = hostWin();
    if (w && typeof w.confirm === 'function' && !w.confirm('把「' + cur0.name + '」设为基准币种？其余币种的汇率会按比例重算。')) return;
    playerMutate((base, pl, ext) => {
      const cur = ext.money.currencies.find((c) => c.id === id);
      if (!cur) return { ok: false, why: '找不到这个币种。' };
      if (ext.money.currencies.length <= 1) return { ok: false, why: '至少保留 1 个币种。' };
      const oldRate = Number(cur.rate) > 0 ? Number(cur.rate) : 1;
      for (const c of ext.money.currencies) {
        if (c.id === id) continue;
        const r = Number(c.rate) > 0 ? Number(c.rate) : 1;
        c.rate = Math.round((r / oldRate) * 1e6) / 1e6;
      }
      ext.money.base = id; cur.rate = 1;
      return { ok: true };
    }, '已设为基准币种。');
  }
  function openPlayerAcctSheet(id) {
    const base = readBase(); const pl = playerOf(base);
    if (!pl) { toast('warning', '还没有玩家。'); return; }
    const ext = normPlayerExt(pl.playerExt);
    if (!ext.money.currencies.length) { openPlayerCurSheet('', 'acct'); return; }   // 先建币种，保存后自动接着建账户
    const acct = id ? ext.money.accounts.find((a) => a.id === id) : null;
    if (id && !acct) { toast('warning', '找不到这个账户。'); return; }
    const cur = acct ? curOf(ext, acct.cur) : null;
    const curOpts = ext.money.currencies.map((c) => '<option value="' + esc(c.id) + '"' + ((acct ? acct.cur : ext.money.base) === c.id ? ' selected' : '') + '>' + esc(c.name + '（' + c.units.map((u) => u.name).join('/') + '）') + '</option>').join('');
    openSheet({
      title: acct ? '修改账户' : '添加账户',
      body: '<div class="sjda-sheetnote" style="margin-top:0">账户是资产（余额不能为负）；欠钱请记在「负债」里。金额可写纯数字（按主单位）或带单位（如 2金加隆 3银西可）。</div>'
        + '<div class="sjda-field"><label class="sjda-flabel">名称<span class="sjda-freq">*</span></label><input class="sjda-input sjda-finput" data-sjda-pa-name value="' + esc(acct ? acct.name : '') + '"></div>'
        + '<div class="sjda-field"><label class="sjda-flabel">币种<span class="sjda-freq">*</span></label><select class="sjda-input sjda-finput" data-sjda-pa-cur>' + curOpts + '</select></div>'
        + '<div class="sjda-field"><label class="sjda-flabel">余额<span class="sjda-freq">*</span></label><input class="sjda-input sjda-finput" data-sjda-pa-bal value="' + esc(acct && cur ? fmtMoney(cur, acct.balance) : '0') + '"></div>'
        + '<div class="sjda-sheeterr" data-sjda-rlerr="1"></div>',
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button><button class="sjda-btn sjda-btn-primary" data-sjda-pacctok="' + esc(id || '') + '">' + (acct ? '保存' : '添加') + '</button>',
    });
  }
  function playerAcctOk(id) {
    const sh = sheetEl(); if (!sh) return;
    const name = playerSheetVal(sh, 'data-sjda-pa-name');
    if (!name) { relLabelErr('账户名称必填。'); return; }
    const base = readBase(); const pl = playerOf(base); if (!pl) { relLabelErr('还没有玩家。'); return; }
    const ext = normPlayerExt(pl.playerExt);
    const curId = playerSheetVal(sh, 'data-sjda-pa-cur');
    const cur = curOf(ext, curId);
    if (!cur) { relLabelErr('先选一个币种。'); return; }
    if (ext.money.accounts.some((a) => a.id !== id && a.name === name)) { relLabelErr('已有同名账户「' + name + '」。'); return; }
    const bal = parseMoneyExpr(cur, playerSheetVal(sh, 'data-sjda-pa-bal'));
    if (bal == null || bal < 0) { relLabelErr('余额写不对：如 320元 / 2金加隆 3银西可 / 12.50（按主单位）；余额不能为负（欠钱记「负债」）。'); return; }
    const acct = id ? ext.money.accounts.find((a) => a.id === id) : null;
    if (id && !acct) { relLabelErr('找不到这个账户。'); return; }
    if (acct) { acct.name = name; acct.cur = cur.id; acct.balance = bal; }
    else ext.money.accounts.push({ id: nextListId(ext.money.accounts, 'a'), name, cur: cur.id, balance: bal });
    pl.playerExt = ext;
    closeSheet(); writeBase(base); inject(); rerender();
    toast('success', acct ? '已保存账户。' : '已添加账户。');
  }
  function playerAcctDel(id) {
    const w = hostWin();
    const base0 = readBase(); const pl0 = playerOf(base0);
    if (!pl0) { toast('warning', '还没有玩家。'); return; }
    const ext0 = normPlayerExt(pl0.playerExt);
    const acct0 = ext0.money.accounts.find((a) => a.id === id);
    if (!acct0) { toast('warning', '找不到这个账户。'); return; }
    const cur0 = curOf(ext0, acct0.cur);
    const doDel = (targetName) => {
      let okMsg = '已删除账户。';
      const ok = playerMutate((base, pl, ext) => {
        const a = ext.money.accounts.find((x) => x.id === id);
        if (!a) return { ok: false, why: '找不到这个账户。' };
        if (a.balance > 0) {
          const t = ext.money.accounts.find((x) => x.id !== id && x.name === targetName && x.cur === a.cur);
          if (!t) return { ok: false, why: '找不到可用于转入的同币种账户「' + targetName + '」。' };
          t.balance += a.balance;
          const c = curOf(ext, a.cur);
          okMsg = '已删除账户，余额 ' + (c ? fmtMoney(c, a.balance) : String(a.balance)) + ' 已转入「' + t.name + '」。';
        }
        ext.money.accounts = ext.money.accounts.filter((x) => x.id !== id);
        return { ok: true };
      }, null);
      if (ok) toast('success', okMsg);
    };
    /* v5.2.0 优化 3：删除账户不能虚空删 —— 有余额时必须选一个同币种账户接收全部余额（与 AI `$ 金钱｜- 账户｜转入:…` 同规则）。 */
    if (acct0.balance > 0) {
      const cands = ext0.money.accounts.filter((a) => a.id !== acct0.id && a.cur === acct0.cur);
      const balTxt = cur0 ? fmtMoney(cur0, acct0.balance) : String(acct0.balance);
      if (!cands.length) {
        toast('warning', '账户「' + acct0.name + '」还有 ' + balTxt + '，没有其他同币种账户可接收余额；先添加一个同币种账户，或把余额清零后再删（不能虚空删）。');
        return;
      }
      openPromptSheet({
        title: '删除账户 · 转入余额',
        note: '账户「' + esc(acct0.name) + '」还有 ' + esc(balTxt) + '。删除前把余额全额转入一个同币种账户。可用：'
          + esc(cands.map((a) => a.name + '（' + (cur0 ? fmtMoney(cur0, a.balance) : String(a.balance)) + '）').join('、')),
        label: '转入账户名',
        value: cands[0].name,
        okText: '转入并删除',
        onOk: (ans) => {
          const targetName = String(ans || '').trim();
          if (!targetName) return '请填写转入账户名。';
          if (targetName === acct0.name) return '不能转入被删除的账户本身。';
          if (!cands.some((a) => a.name === targetName)) return '找不到可用于转入的同币种账户「' + targetName + '」。';
          return () => doDel(targetName);
        },
      });
      return;
    }
    if (w && typeof w.confirm === 'function' && !w.confirm('删除这个账户？')) return;
    doDel('');
  }
  function openPlayerDebtSheet(id) {
    const base = readBase(); const pl = playerOf(base);
    if (!pl) { toast('warning', '还没有玩家。'); return; }
    const ext = normPlayerExt(pl.playerExt);
    if (!ext.money.currencies.length) { openPlayerCurSheet('', 'debt'); return; }   // 先建币种，保存后自动接着建负债
    const dbt = id ? ext.money.debts.find((d) => d.id === id) : null;
    if (id && !dbt) { toast('warning', '找不到这笔负债。'); return; }
    const cur = dbt ? curOf(ext, dbt.cur) : null;
    const curOpts = ext.money.currencies.map((c) => '<option value="' + esc(c.id) + '"' + ((dbt ? dbt.cur : ext.money.base) === c.id ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('');
    const refs = [];
    for (const cn of ['角色', '势力组织']) {
      const c = (base.cats || []).find((x) => x.name === cn);
      for (const it of ((c && c.items) || [])) if (it && !it.rel && !isPlayerItem(it) && String(it.title || '').trim()) refs.push({ id: it.id, txt: String(it.title).trim() + '（' + cn + '）' });
    }
    const refOpts = '<option value="">（不关联条目，只写名字）</option>' + refs.map((r) => '<option value="' + esc(r.id) + '"' + (dbt && dbt.ref === r.id ? ' selected' : '') + '>' + esc(r.txt) + '</option>').join('');
    openSheet({
      title: dbt ? '修改负债' : '添加负债',
      body: '<div class="sjda-sheetnote" style="margin-top:0">负债单独记（和手上现金/存款分开）：可以欠多个个人或组织。金额写带单位，如 500元 / 2金加隆；日常增减由 AI 按正文借贷写 $ 行。</div>'
        + '<div class="sjda-field"><label class="sjda-flabel">债主<span class="sjda-freq">*</span></label><input class="sjda-input sjda-finput" data-sjda-pd-cred value="' + esc(dbt ? creditorName(base, dbt) : '') + '"></div>'
        + '<div class="sjda-field"><label class="sjda-flabel">关联条目<span class="sjda-formnote">可空（角色 / 势力组织）</span></label><select class="sjda-input sjda-finput" data-sjda-pd-ref>' + refOpts + '</select></div>'
        + '<div class="sjda-field"><label class="sjda-flabel">金额<span class="sjda-freq">*</span></label><input class="sjda-input sjda-finput" data-sjda-pd-amt value="' + esc(dbt && cur ? fmtMoney(cur, dbt.amount) : '') + '"></div>'
        + '<div class="sjda-field"><label class="sjda-flabel">币种<span class="sjda-freq">*</span></label><select class="sjda-input sjda-finput" data-sjda-pd-cur>' + curOpts + '</select></div>'
        + '<div class="sjda-field"><label class="sjda-flabel">说明<span class="sjda-formnote">可空，如 赌债</span></label><input class="sjda-input sjda-finput" data-sjda-pd-note value="' + esc(dbt && dbt.note ? dbt.note : '') + '"></div>'
        + '<div class="sjda-sheeterr" data-sjda-rlerr="1"></div>',
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button><button class="sjda-btn sjda-btn-primary" data-sjda-pdbtok="' + esc(id || '') + '">' + (dbt ? '保存' : '添加') + '</button>',
    });
  }
  function playerDebtOk(id) {
    const sh = sheetEl(); if (!sh) return;
    const base = readBase(); const pl = playerOf(base); if (!pl) { relLabelErr('还没有玩家。'); return; }
    const ext = normPlayerExt(pl.playerExt);
    const refId = playerSheetVal(sh, 'data-sjda-pd-ref');
    let cred = playerSheetVal(sh, 'data-sjda-pd-cred');
    /* 选了关联条目 → 债主名以条目当前标题为准（改条目名后这里也始终是现行名字） */
    if (refId) { const loc = findItemById(base, refId); if (loc && loc.item) cred = String(loc.item.title || '').trim(); }
    if (!cred) { relLabelErr('债主必填（写名字，或选一个关联条目）。'); return; }
    const cur = curOf(ext, playerSheetVal(sh, 'data-sjda-pd-cur'));
    if (!cur) { relLabelErr('先选一个币种。'); return; }
    const amt = parseMoneyExpr(cur, playerSheetVal(sh, 'data-sjda-pd-amt'));
    if (amt == null || amt <= 0) { relLabelErr('金额写不对：如 500元 / 2金加隆；金额要大于 0。'); return; }
    const dbt = id ? ext.money.debts.find((d) => d.id === id) : null;
    if (id && !dbt) { relLabelErr('找不到这笔负债。'); return; }
    const note = playerSheetVal(sh, 'data-sjda-pd-note');
    if (dbt) { dbt.creditor = cred; dbt.cur = cur.id; dbt.amount = amt; if (note) dbt.note = note; else delete dbt.note; if (refId) dbt.ref = refId; else delete dbt.ref; }
    else { const one = { id: nextListId(ext.money.debts, 'd'), creditor: cred, cur: cur.id, amount: amt }; if (note) one.note = note; if (refId) one.ref = refId; ext.money.debts.push(one); }
    pl.playerExt = ext;
    closeSheet(); writeBase(base); inject(); rerender();
    toast('success', dbt ? '已保存负债。' : '已添加负债。');
  }
  function playerDebtDel(id) {
    const w = hostWin();
    if (w && typeof w.confirm === 'function' && !w.confirm('删除这笔负债？')) return;
    playerMutate((base, pl, ext) => {
      if (!ext.money.debts.some((d) => d.id === id)) return { ok: false, why: '找不到这笔负债。' };
      ext.money.debts = ext.money.debts.filter((d) => d.id !== id);
      return { ok: true };
    }, '已删除负债。');
  }
  function openPlayerItemSheet(id) {
    const base = readBase(); const pl = playerOf(base);
    if (!pl) { toast('warning', '还没有玩家。'); return; }
    const ext = normPlayerExt(pl.playerExt);
    const item = id ? ext.items.find((x) => x.id === id) : null;
    if (id && !item) { toast('warning', '找不到这个物品。'); return; }
    const rcat = (base.cats || []).find((c) => c.name === '器物');
    const relicOpts = '<option value="">（不关联）</option>' + ((rcat && rcat.items) || []).filter((x) => x && !x.rel).map((x) => '<option value="' + esc(x.id) + '"' + (item && item.relic === x.id ? ' selected' : '') + '>' + esc(String(x.title || '')) + '</option>').join('');
    openSheet({
      title: item ? '修改物品' : '添加物品',
      body: '<div class="sjda-sheetnote" style="margin-top:0">「位置」留空 = 随身物品；填了（如 家中 / 储物戒）就归到「其他物品」。同名同位置的物品会自动累加数量。</div>'
        + '<div class="sjda-field"><label class="sjda-flabel">名称<span class="sjda-freq">*</span></label><input class="sjda-input sjda-finput" data-sjda-pi-name value="' + esc(item ? item.name : '') + '"></div>'
        + '<div class="sjda-field"><label class="sjda-flabel">数量<span class="sjda-freq">*</span></label><input class="sjda-input sjda-finput" data-sjda-pi-qty type="number" min="1" step="1" value="' + esc(item ? String(item.qty) : '1') + '"></div>'
        + '<div class="sjda-field"><label class="sjda-flabel">位置<span class="sjda-formnote">留空 = 随身；其他物品填自由文本</span></label><input class="sjda-input sjda-finput" data-sjda-pi-loc value="' + esc(item ? item.loc : '') + '"></div>'
        + '<div class="sjda-field"><label class="sjda-flabel">关联器物<span class="sjda-formnote">可空（设定页 · 器物）</span></label><select class="sjda-input sjda-finput" data-sjda-pi-relic>' + relicOpts + '</select></div>'
        + '<div class="sjda-field"><label class="sjda-flabel">说明<span class="sjda-formnote">可空</span></label><input class="sjda-input sjda-finput" data-sjda-pi-note value="' + esc(item && item.note ? item.note : '') + '"></div>'
        + '<div class="sjda-sheeterr" data-sjda-rlerr="1"></div>',
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button><button class="sjda-btn sjda-btn-primary" data-sjda-pitemok="' + esc(id || '') + '">' + (item ? '保存' : '添加') + '</button>',
    });
  }
  function playerItemOk(id) {
    const sh = sheetEl(); if (!sh) return;
    const name = playerSheetVal(sh, 'data-sjda-pi-name');
    if (!name) { relLabelErr('物品名称必填。'); return; }
    const qty = Math.floor(Number(playerSheetVal(sh, 'data-sjda-pi-qty')));
    if (!Number.isFinite(qty) || qty < 1) { relLabelErr('数量要是正整数。'); return; }
    const locRaw = playerSheetVal(sh, 'data-sjda-pi-loc');
    const loc = (locRaw === '随身') ? '' : locRaw;
    const relic = playerSheetVal(sh, 'data-sjda-pi-relic');
    const note = playerSheetVal(sh, 'data-sjda-pi-note');
    const base = readBase(); const pl = playerOf(base); if (!pl) { relLabelErr('还没有玩家。'); return; }
    const ext = normPlayerExt(pl.playerExt);
    const item = id ? ext.items.find((x) => x.id === id) : null;
    if (id && !item) { relLabelErr('找不到这个物品。'); return; }
    if (item) {
      const dup = ext.items.find((x) => x.id !== item.id && x.name === name && (x.loc || '') === loc);
      if (dup) { relLabelErr('已有同名同位置的物品「' + name + '」；改数量或换个位置再保存。'); return; }
      item.name = name; item.qty = qty; item.loc = loc;
      if (note) item.note = note; else delete item.note;
      if (relic) item.relic = relic; else delete item.relic;
    } else {
      const same = ext.items.find((x) => x.name === name && (x.loc || '') === loc);
      if (same) { same.qty += qty; if (note) same.note = note; if (relic) same.relic = relic; }
      else {
        const one = { id: nextListId(ext.items, 'pi'), name, qty, loc };
        if (note) one.note = note; if (relic) one.relic = relic;
        ext.items.push(one);
      }
    }
    pl.playerExt = ext;
    closeSheet(); writeBase(base); inject(); rerender();
    toast('success', item ? '已保存物品。' : '已添加物品。');
  }
  function playerItemDel(id) {
    const w = hostWin();
    if (w && typeof w.confirm === 'function' && !w.confirm('删除这个物品？')) return;
    playerMutate((base, pl, ext) => {
      if (!ext.items.some((x) => x.id === id)) return { ok: false, why: '找不到这个物品。' };
      ext.items = ext.items.filter((x) => x.id !== id);
      return { ok: true };
    }, '已删除物品。');
  }
  function playerRow(txt, acts) {
    return '<div class="sjda-relrow"><span>' + txt + '</span><span class="sjda-grow"></span>' + acts + '</div>';
  }
  /* ---------- v5.3.2 玩家资料页（默认查看态）/ 编辑模式（按钮进入）----------
   * · 资料页 playerProfileHtml：只读、按内容排版（卡片高度随内容；不出现常驻输入框 / 固定 132px 多行框）；
   * · 编辑模式 playerEditHtml：点「编辑资料」进入（UI.playerEdit + playerDraft 草稿，临时态不落盘）；
   *   「保存资料」只写回你改过的字段（未改字段保留 base 最新值，AI 期间更新不被覆盖）；「取消」丢弃；没改动直接退出不写盘。
   * · AI 修改玩家资料：直接写 base 并自动重绘（自动保存，不需要点保存资料）；
   *   编辑期间 AI 更新 → 草稿保留你正在输入的内容 + 顶部提示「设定已被 AI 更新」，保存时只写回改过的字段。
   * · 关系 / 金钱 / 物品：在资料页上仍为行内「改 / 删 / ＋」按钮，弹层即改即存。
   * · v6.0.0：玩家状态页浮层取消；「当前动作」并入编辑资料表单（资料页只读展示；保存仍按字段级 diff）。 */
  /* v6.3.0：玩家资料编辑字段（含 性格；上帝模式再加 内心想法） */
  function playerEditFields() {
    const list = ['性别', '年龄', '性格', '种族', '外貌', '衣装', '技能', '爱好', '习惯', '性癖', '补充', '当前动作'];
    if (isGodMode()) list.push('内心想法');
    list.push('长期规划', '规划进展');
    return list;
  }
  let playerDraft = null;   // { base: { title, f }, cur: { title, f } } 进入编辑时的基线快照 + 当前草稿
  function playerEditSnapshot(pl) {
    const F = (pl && pl.fields) || {};
    const f = {};
    for (const k of playerEditFields()) f[k] = String(F[k] == null ? '' : F[k]);
    const trig = Array.isArray(pl && pl.trigger) ? pl.trigger.join(',') : '';
    const sticky = (pl && pl.sticky != null) ? String(pl.sticky) : '';
    const secrets = normSecrets(pl && pl.secrets, pl && pl.id);
    return { title: String((pl && pl.title) || ''), f: f, trigger: trig, sticky: sticky, secrets: secrets };
  }
  function playerEditStart() {
    const base = readBase(); const pl = playerOf(base);
    if (!pl) return;
    const snap = playerEditSnapshot(pl);
    playerDraft = { base: snap, cur: JSON.parse(JSON.stringify(snap)) };
    UI.playerEdit = true;
    rerender({ top: true });
  }
  function playerEditExit() { UI.playerEdit = false; playerDraft = null; }
  function playerEditCancel() { playerEditExit(); rerender({ top: true }); }
  function playerAcctSetDefault(id) {
    const base0 = readBase(); const pl0 = playerOf(base0);
    if (!pl0) { toast('warning', '还没有玩家。'); return; }
    const ext0 = normPlayerExt(pl0.playerExt);
    const a0 = ext0.money.accounts.find((a) => a.id === id);
    if (!a0) { toast('warning', '找不到这个账户。'); return; }
    if (ext0.money.defAcct === id) { toast('info', '这已经是默认账户。'); return; }
    playerMutate((base, pl, ext) => {
      const a = ext.money.accounts.find((x) => x.id === id);
      if (!a) return { ok: false, why: '找不到这个账户。' };
      ext.money.defAcct = a.id;
      return { ok: true };
    }, '已将「' + a0.name + '」设为默认消费账户。');
  }
  /* v6.3.0：叙事视角（玩法模式）三选一 —— 放玩家页最顶 */
  function playModeBarHtml() {
    const cur = readPlayMode();
    const desc = {
      player: '玩家做决定；AI 会充分演活你的输入并在场景互动中自然写出你的动作、神态与简短应答，不替你做有后果的决定。适合自己主导剧情（预设里旧的玩家主导权条目请停用）。',
      observer: 'AI 按性格与处境让玩家角色自主行动、发起对话与日常取舍（不再只是被动跟随）；仅避免替你做不可逆重大抉择，随时可插手。',
      god: '用户不扮演该角色：它按普通角色由 AI 自然演绎（无触发词则常驻）；玩家页仍可编辑资料、金钱与物品。',
    };
    const btn = (m) => '<button class="sjda-playmode-btn' + (cur === m ? ' sjda-playmode-on' : '') + '" data-sjda-playmode="' + m + '"' + (cur === m ? ' aria-pressed="true"' : '') + '>' + PLAY_MODE_LABEL[m] + '</button>';
    const causalOn = readPlayCausal();
    const causalHtml = cur === 'god' ? '' : (
      '<label class="sjda-playcausal">'
      + '<input type="checkbox" data-sjda-playcausal="1"' + (causalOn ? ' checked' : '') + '>'
      + '<span>允许行动受阻（自然因果）</span>'
      + '</label>'
    );
    const tradeOn = readPlayTrade();
    const tradeHtml = '<label class="sjda-playcausal">'
      + '<input type="checkbox" data-sjda-playtrade="1"' + (tradeOn ? ' checked' : '') + '>'
      + '<span>交易标价与自动扣款（有账户时生效；玩 MVU 卡可关）</span>'
      + '</label>';
    return '<div class="sjda-pfcard sjda-playmodecard" data-sjda-playmodebar="1">'
      + '<div class="sjda-pfcard-h"><span class="sjda-pfcard-t">叙事视角</span><span class="sjda-pftag">每局独立 · 当前：' + esc(PLAY_MODE_LABEL[cur]) + '</span></div>'
      + '<div class="sjda-playmode-row">' + btn('player') + btn('observer') + btn('god') + '</div>'
      + causalHtml
      + tradeHtml
      + '<div class="sjda-formhint" data-sjda-playmodehint="1">' + esc(desc[cur] || desc.player) + '</div>'
      + '<div class="sjda-formhint sjda-plothint" data-sjda-plottag-hint="1">输入框混写提示（均支持多行/多块与嵌套括号）：<code>【剧情：…】</code>（兼容 <code>[剧情：…]</code>）标出必落地走向裁定；<code>【设定：…】</code>（兼容 <code>[设定：…]</code>）标出最高权威既定事实并直通副 API 忠实落库。</div>'
      + '</div>';
  }
  function setPlayMode(m) {
    const mode = PLAY_MODES.indexOf(String(m)) >= 0 ? String(m) : 'player';
    if (readPlayMode() === mode) return;
    if (UI.playerEdit && playerDraft && playerDraft.base && playerDraft.cur) {
      const b = playerDraft.base, c = playerDraft.cur;
      const dirty = (String(c.title || '') !== String(b.title || ''))
        || Object.keys(b.f || {}).some((k) => String((c.f || {})[k] || '') !== String(b.f[k] || ''))
        || (isGodMode() && (String(c.trigger || '') !== String(b.trigger || '') || String(c.sticky || '') !== String(b.sticky || '')));
      if (dirty) {
        const w = hostWin();
        if (w && typeof w.confirm === 'function' && !w.confirm('玩家资料有未保存的修改，切换叙事视角会丢弃这些修改。继续切换？')) return;
      }
    }
    writePlayMode(mode);
    try { playerEditExit(); } catch (e) {}
    inject(); rerender({ top: true });
    toast('success', '已切换为「' + PLAY_MODE_LABEL[mode] + '」。');
  }

  function playerProfileHtml(base) {
    const pl = playerOf(base);
    if (!pl) return '<div class="sjda-empty">还没有玩家。<br>重新打开面板会自动创建。</div>';
    const F = pl.fields || {};
    const ext = normPlayerExt(pl.playerExt);
    const name = String(pl.title || '').trim() || PLAYER_DEFAULT_NAME;
    const val = (k) => String(F[k] == null ? '' : F[k]).replace(/\r\n?/g, '\n').replace(/\s+$/, '');
    const tags = ['性别', '年龄', '种族'].map((k) => val(k)).filter(Boolean);
    const kv = (k, label) => {
      const v = val(k);
      return '<div class="sjda-pfkv" data-sjda-pfview="' + esc(k) + '"><span class="sjda-pfkv-k">' + esc(label || k) + '</span>'
        + (v ? '<span class="sjda-pfkv-v">' + bodyHtml(v) + '</span>' : '<span class="sjda-pfempty">未填写</span>') + '</div>';
    };
    const para = (k, label) => {
      const v = val(k);
      return '<div class="sjda-pfpara-w" data-sjda-pfview="' + esc(k) + '"><div class="sjda-pfsec-t">' + esc(label || k) + '</div>'
        + (v ? '<div class="sjda-pfpara">' + bodyHtml(v) + '</div>' : '<div class="sjda-pfempty">未填写</div>') + '</div>';
    };
    const head = '<div class="sjda-pfhead">'
      + '<div class="sjda-pfavatar" aria-hidden="true">' + esc(Array.from(name)[0] || '?') + '</div>'
      + '<div class="sjda-pfwho"><div class="sjda-pfname" data-sjda-pfview="名称">' + esc(name) + '</div>'
      + '<div class="sjda-pftags">' + (tags.length ? tags.map((t) => '<span class="sjda-pftag2">' + esc(t) + '</span>').join('') : '<span class="sjda-pfempty">未填写基本资料</span>') + '</div></div>'
      + '<div class="sjda-pfacts"><button class="sjda-btn sjda-btn-primary" data-sjda-pedit="1" title="进入编辑模式修改玩家资料">编辑资料</button></div></div>';
    const act = val('当前动作');
    const innerRow = isGodMode()
      ? '<div class="sjda-pfkv" data-sjda-pfview="内心想法"><span class="sjda-pfkv-k">内心想法</span>'
        + (val('内心想法') ? '<span class="sjda-pfkv-v">' + bodyHtml(val('内心想法')) + '</span>' : '<span class="sjda-pfempty">未填写</span>') + '</div>'
      : '';
    const stateCard = '<div class="sjda-pfcard sjda-pfstate" data-sjda-pfview="状态">'
      + '<div class="sjda-pfcard-h"><span class="sjda-pfcard-t">当前状态</span></div>'
      + '<div class="sjda-pfkv" data-sjda-pfview="当前动作"><span class="sjda-pfkv-k">当前动作</span>' + (act ? '<span class="sjda-pfkv-v">' + bodyHtml(act) + '</span>' : '<span class="sjda-pfempty">未填写</span>') + '</div>'
      + innerRow + '</div>';
    const lookCard = '<div class="sjda-pfcard"><div class="sjda-pfcard-h"><span class="sjda-pfcard-t">外在</span></div>'
      + kv('性格')
      + '<div class="sjda-pfgrid">' + para('外貌') + para('衣装') + '</div>'
      + kv('技能') + kv('爱好') + kv('习惯') + kv('性癖') + para('补充') + '</div>';
    const planCard = '<div class="sjda-pfcard" data-sjda-pfplan="1"><div class="sjda-pfcard-h"><span class="sjda-pfcard-t">长期规划</span><span class="sjda-pftag">仅在场时作为背景注入</span></div>'
      + kv('长期规划') + kv('规划进展') + '</div>';
    const secretView = secretsViewHtml(base, pl);
    /* 关系（复用设定页组件；角色关系单独一组用于标注玩家） */
    const relBlk = (label, f, note) => '<div class="sjda-field" data-sjda-pfield="' + esc(label) + '"><label class="sjda-flabel">' + esc(label) + (note ? '<span class="sjda-formnote">' + esc(note) + '</span>' : '') + '</label>' + relFieldHtml(base, '角色', '人物', f, pl) + '</div>';
    const roleEdges = itemRelEdges(base, pl.id, 'role');
    const roleRows = roleEdges.map((e) => {
      const isA = e.rel.a === pl.id;
      const otherId = isA ? e.rel.b : e.rel.a;
      const other = playerTagged(base, otherId, titleOf(base, otherId) || '（已删除）');
      const myRole = isA ? (e.rel.ba || '') : (e.rel.ab || '');
      const edgeAttr = esc(['role', e.rel.a, e.rel.b, encodeURIComponent(e.rel.ab || ''), encodeURIComponent(e.rel.ba || ''), pl.id].join('|'));
      return playerRow(esc(other) + '（' + esc(myRole || '未写称谓') + '）',
        '<button class="sjda-mini" data-sjda-reledge="' + edgeAttr + '">改</button>'
        + '<button class="sjda-mini sjda-mini-danger" data-sjda-reldelr="' + edgeAttr + '">删</button>');
    }).join('');
    const roleBlk = '<div class="sjda-field" data-sjda-pfield="角色关系"><label class="sjda-flabel">关系<span class="sjda-formnote">对方是此人的什么（可不设）</span></label>'
      + (roleRows || '<div class="sjda-formhint">还没有关系。</div>')
      + '<div class="sjda-itemrelacts"><button class="sjda-mini sjda-mini-ai" data-sjda-reladdk="role|' + esc(pl.id) + '">＋ 添加关系</button></div></div>';
    /* 金钱 */
    const mny = ext.money;
    const curById = {}; for (const c of mny.currencies) curById[c.id] = c;
    const baseCur = curById[mny.base] || mny.currencies[0] || null;
    const moneySummary = baseCur
      ? (() => {
          const asset = totalInBase(mny, baseCur, 'accounts');
          const debt = totalInBase(mny, baseCur, 'debts');
          const net = asset - debt;
          const netTxt = net < 0 ? '-' + fmtMoney(baseCur, -net) : fmtMoney(baseCur, net);
          return '<div class="sjda-kpi-grid">'
            + '<div class="sjda-kpi"><span class="sjda-kpi-k">资产合计</span> <b class="sjda-kpi-v">' + esc(fmtMoney(baseCur, asset)) + '</b></div>'
            + '<div class="sjda-kpi"><span class="sjda-kpi-k">负债合计</span> <b class="sjda-kpi-v">' + esc(fmtMoney(baseCur, debt)) + '</b></div>'
            + '<div class="sjda-kpi"><span class="sjda-kpi-k">净资产</span> <b class="sjda-kpi-v' + (net < 0 ? ' is-neg' : '') + '">' + esc(netTxt) + '</b></div>'
            + '</div>'
            + '<div class="sjda-kpi-sub">按 ' + esc(baseCur.name) + ' 折算</div>';
        })()
      : '<div class="sjda-formhint">还没有币种。点下面「＋ 币种」添加（如 人民币：元,角:10,分:10）。</div>';
    const curRows = mny.currencies.map((c) => {
      const isBase = c.id === mny.base;
      const txt = esc(c.name) + (c.symbol ? '（' + esc(c.symbol) + '）' : '') + ' · 单位链：' + esc(c.units.map((u, i) => (i === 0 ? u.name : ('1 ' + c.units[i - 1].name + ' = ' + u.step + ' ' + u.name))).join('、')) + (isBase ? ' · 基准' : (' · 汇率 1:' + c.rate));
      return playerRow(txt,
        (isBase ? '' : '<button class="sjda-mini" data-sjda-pcurbase="' + esc(c.id) + '">设为基准</button>')
        + '<button class="sjda-mini" data-sjda-pcutedit="' + esc(c.id) + '">改</button>'
        + '<button class="sjda-mini sjda-mini-danger" data-sjda-pcutdel="' + esc(c.id) + '">删</button>');
    }).join('');
    const acctRows = mny.accounts.map((a) => {
      const c = curById[a.cur];
      const isDef = mny.defAcct === a.id || (!mny.defAcct && mny.accounts.length === 1);
      return playerRow(esc(a.name) + (isDef ? '（默认）' : '') + ' · ' + esc(c ? fmtMoney(c, a.balance) : String(a.balance)),
        (isDef ? '' : '<button class="sjda-mini" data-sjda-mdefacct="' + esc(a.id) + '">设为默认</button>')
        + '<button class="sjda-mini" data-sjda-pacctedit="' + esc(a.id) + '">改</button>'
        + '<button class="sjda-mini sjda-mini-danger" data-sjda-pacctdel="' + esc(a.id) + '">删</button>');
    }).join('');
    const debtRows = mny.debts.map((d) => {
      const c = curById[d.cur];
      return playerRow('欠 ' + esc(creditorName(base, d)) + ' · ' + esc(c ? fmtMoney(c, d.amount) : String(d.amount)) + (d.note ? '（' + esc(d.note) + '）' : ''),
        '<button class="sjda-mini" data-sjda-pdbtedit="' + esc(d.id) + '">改</button>'
        + '<button class="sjda-mini sjda-mini-danger" data-sjda-pdbtdel="' + esc(d.id) + '">删</button>');
    }).join('');
    /* v5.0.0 修：币种设置不再折在 <details> 里（默认看不见 → 用户以为货币没法用）；与账户 / 负债并列常显 */
    const moneySec = '<div class="sjda-field" data-sjda-pfield="金钱"><label class="sjda-flabel">金钱</label>' + moneySummary
      + '<div class="sjda-subhead">币种<span class="sjda-subn">' + mny.currencies.length + '</span></div>'
      + (curRows || '<div class="sjda-formhint">还没有币种。</div>')
      + '<div class="sjda-itemrelacts"><button class="sjda-mini sjda-mini-ai" data-sjda-pcutnew="1">＋ 币种</button></div>'
      + '<div class="sjda-formhint">基准币种用于资产 / 负债汇总折算；汇率填「1 该币种主单位 = ? 基准币种主单位」（单位链例：元,角:10,分:10 或 金加隆,银西可:17,铜纳特:29）。玩家页随设定模板保存。</div>'
      + '<div class="sjda-subhead">账户<span class="sjda-subn">' + mny.accounts.length + '</span></div>'
      + (acctRows || '<div class="sjda-formhint">还没有账户（如 现金 / 银行卡）。</div>')
      + '<div class="sjda-itemrelacts"><button class="sjda-mini sjda-mini-ai" data-sjda-pacctnew="1">＋ 账户</button></div>'
      + '<div class="sjda-subhead">负债<span class="sjda-subn">' + mny.debts.length + '</span></div>'
      + (debtRows || '<div class="sjda-formhint">没有负债。</div>')
      + '<div class="sjda-itemrelacts"><button class="sjda-mini sjda-mini-ai" data-sjda-pdbtnew="1">＋ 负债</button></div>'
      + '</div>';
    /* 物品 */
    const eq = ext.items.filter((x) => !x.loc);
    const oth = ext.items.filter((x) => x.loc);
    const itemRow = (x) => playerRow(esc(x.name) + (x.qty > 1 ? ' ×' + x.qty : '') + (x.loc ? ' · 位置：' + esc(x.loc) : '') + (x.relic ? ' · 关联器物：' + esc((() => { const loc = findItemById(base, x.relic); return loc && loc.item ? String(loc.item.title || '') : ''; })()) : '') + (x.note ? '（' + esc(x.note) + '）' : ''),
      '<button class="sjda-mini" data-sjda-pitemedit="' + esc(x.id) + '">改</button>'
      + '<button class="sjda-mini sjda-mini-danger" data-sjda-pitemdel="' + esc(x.id) + '">删</button>');
    const itemSec = '<div class="sjda-field" data-sjda-pfield="物品"><label class="sjda-flabel">物品</label>'
      + '<div class="sjda-subhead">随身物品<span class="sjda-subn">' + eq.length + '</span></div>'
      + (eq.length ? eq.map(itemRow).join('') : '<div class="sjda-formhint">身上没带东西。</div>')
      + '<div class="sjda-subhead">其他物品（带位置）<span class="sjda-subn">' + oth.length + '</span></div>'
      + (oth.length ? oth.map(itemRow).join('') : '<div class="sjda-formhint">没有放在别处的物品。</div>')
      + '<div class="sjda-itemrelacts"><button class="sjda-mini sjda-mini-ai" data-sjda-pitemnew="1">＋ 物品</button></div>'
      + '</div>';
    return '<div class="sjda-profile sjda-formpage sjda-playerpage" data-sjda-player="1" data-sjda-pmode="view">'
      + playModeBarHtml()
      + head + stateCard + lookCard + planCard + secretView
      + relBlk('所属势力', { k: '所属势力组织', rel: 'affil' }, '身份 / 职位必填') + relBlk('宠物', { k: '宠物', rel: 'pet' }) + roleBlk + relBlk('常住地址', { k: '常住地址', rel: 'addr' })
      + moneySec + itemSec
      + '</div>';
  }
  function playerEditHtml(base) {
    const pl = playerOf(base);
    if (!pl) return '<div class="sjda-empty">还没有玩家。<br>重新打开面板会自动创建。</div>';
    const cur = (playerDraft && playerDraft.cur) || playerEditSnapshot(pl);
    const fld = (k) => {
      const fd = PLAYER_FIELDS.find((x) => x.k === k) || { k, t: 'line' };
      const v = String(cur.f[k] == null ? '' : cur.f[k]);
      const inp = fd.t === 'text'
        ? '<textarea class="sjda-textarea sjda-pinput" data-sjda-pf="' + esc(k) + '">' + esc(v) + '</textarea>'
        : '<input class="sjda-input sjda-pinput" data-sjda-pf="' + esc(k) + '" value="' + esc(v) + '">';
      return '<div class="sjda-field" data-sjda-pfield="' + esc(k) + '"><label class="sjda-flabel">' + esc(k) + '</label>' + inp + '</div>';
    };
    const nameField = '<div class="sjda-field" data-sjda-pfield="名称"><label class="sjda-flabel">名称<span class="sjda-freq">*</span><span class="sjda-formnote">&lt;user&gt; 注入时自动换成用户角色名；也可改成固定名字</span></label><input class="sjda-input sjda-pinput" data-sjda-pf="名称" value="' + esc(cur.title) + '"></div>';
    /* AI 在编辑期间更新了资料 → 顶部提示（草稿保留；保存只写回你改过的字段） */
    let aiNote = '';
    if (playerDraft) {
      const now = playerEditSnapshot(pl);
      const chg = [];
      if (now.title !== playerDraft.base.title) chg.push('名称 ' + (playerDraft.base.title || '（空）') + ' → ' + (now.title || '（空）'));
      for (const k of playerEditFields()) {
        if (String(now.f[k] || '') !== String(playerDraft.base.f[k] || '')) chg.push(k + '：' + (playerDraft.base.f[k] || '（空）') + ' → ' + (now.f[k] || '（空）'));
      }
      if (isGodMode()) {
        if (String(now.trigger || '') !== String(playerDraft.base.trigger || '')) chg.push('触发词：' + (playerDraft.base.trigger || '（空）') + ' → ' + (now.trigger || '（空）'));
        if (String(now.sticky || '') !== String(playerDraft.base.sticky || '')) chg.push('粘性：' + (playerDraft.base.sticky || '（空）') + ' → ' + (now.sticky || '（空）'));
      }
      if (chg.length) aiNote = '<div class="sjda-formhint sjda-pfainote">设定已被 AI 更新（' + esc(chg.join('；')) + '）；保存时只写回你改过的字段，其余保留 AI 的最新值。</div>';
    }
    return '<div class="sjda-form sjda-formpage sjda-playerpage sjda-playeredit" data-sjda-player="1" data-sjda-pmode="edit">'
      + playModeBarHtml()
      + '<div class="sjda-detailhead sjda-detailhead-edit"><span class="sjda-detailname">编辑玩家资料</span><span class="sjda-grow"></span>'
      + '<button class="sjda-btn" data-sjda-pcancel="1">取消</button>'
      + '<button class="sjda-btn sjda-btn-primary" data-sjda-psave="1">保存资料</button></div>'
      + aiNote
      + nameField + fld('性别') + fld('年龄') + fld('性格') + fld('种族') + fld('外貌') + fld('衣装') + fld('技能') + fld('爱好') + fld('习惯') + fld('性癖') + fld('补充') + fld('当前动作')
      + (isGodMode() ? fld('内心想法') : '')
      + fld('长期规划') + fld('规划进展')
      + secretsEditorHtml(base, pl.id, Array.isArray(cur.secrets) ? cur.secrets : [], 'player')
      + (isGodMode()
        ? '<div class="sjda-field" data-sjda-pfield="触发词"><label class="sjda-flabel">触发词<span class="sjda-formnote">逗号分隔；留空 = 常驻</span></label><input class="sjda-input sjda-pinput" data-sjda-pf="触发词" value="' + esc(cur.trigger || '') + '"></div>'
          + '<div class="sjda-field" data-sjda-pfield="粘性"><label class="sjda-flabel">粘性<span class="sjda-formnote">触发后继续注入的轮数（0–9，可空）</span></label><input class="sjda-input sjda-pinput" data-sjda-pf="粘性" value="' + esc(cur.sticky || '') + '"></div>'
        : '')
      + '<div class="sjda-formhint">只写回你改过的字段（含当前动作）；AI 修改的资料会自动保存，不需要点这里。</div>'
      + '</div>';
  }
  function playerPageHtml(base) {
    if (UI.playerEdit && playerDraft && !isLegacyChat()) return playerEditHtml(base);
    return playerProfileHtml(base);
  }

  /* ---------- v6.0.0「剧情」页 ----------
   * 自上而下：① 下一步剧情栏（仅作者 · 一次性）→ ② 当前场景卡（副 API 自动 / 手动改）
   *          → ③ 大总结卡（手动生成 + 可选每 20 轮自动）→ ④ 事件流水（绑楼层，最新在上）。 */
  /* v6.7.0：下一步剧情 = 有序节拍（类型 + 内容；渲染/编辑都按行顺序）。
   * 草稿 UI.nextDraft = 行数组（不落盘）；旧聊天只有 text 时显示为一条「整段」。 */
  function nextBeatActors(base) {
    const out = [];
    const seen = {};
    const st = readStory();
    const presentIds = new Set(((st.scene && st.scene.present) || []).map((x) => String(x || '')));
    const roleCat = ((base && base.cats) || []).find((c) => c && c.name === '角色');
    const people = ((roleCat && roleCat.items) || []).filter((it) => it && !it.rel && String(it.sub || '') === '人物' && isItemOn(it));
    const nameOf = (it) => {
      let nm = String(it.title || '').trim() || (it.player ? PLAYER_DEFAULT_NAME : '');
      if (it.player && (isUserMacroName(nm) || nm === PLAYER_LEGACY_NAME)) {
        let pn = '';
        try { const w = curPersona(); pn = String((w && w.name) || '').trim(); } catch (e) {}
        if (!pn) { try { pn = String(ctx().name1 || '').trim(); } catch (e) {} }
        if (pn) nm = pn;
      }
      return nm;
    };
    const pushItem = (it, tag) => {
      const nm = nameOf(it);
      if (!nm || seen[nm]) return;
      seen[nm] = 1;
      out.push({ value: nm, label: nm + (tag ? (' · ' + tag) : '') });
    };
    for (const it of people) if (presentIds.has(String(it.id))) pushItem(it, '在场');
    for (const it of people) if (it.player) pushItem(it, isGodMode() ? '主角' : '玩家');
    for (const it of people) pushItem(it, '');
    return out;
  }
  function nextBeatRowsFromStory() {
    const st = readStory();
    const b = (st.next && Array.isArray(st.next.beats)) ? st.next.beats : [];
    if (b.length) {
      return b.map((x) => {
        const o = { type: x.type, text: x.text };
        if (x.actor) o.actor = x.actor;
        return o;
      });
    }
    const t = String((st.next && st.next.text) || '').trim();
    if (t) return [{ type: '整段', text: t }];
    return [{ type: '动作', text: '' }];
  }
  function nextBeatRowsRender() {
    if (Array.isArray(UI.nextDraft)) return UI.nextDraft;
    return nextBeatRowsFromStory();
  }
  /* 把当前 DOM 里的行同步回草稿（输入 / 改类型 / 改角色 / 增删移 / 保存前都走这里，避免漏事件丢字） */
  function syncNextDraftFromDom() {
    const root = panelRoot();
    if (!root) return Array.isArray(UI.nextDraft) ? UI.nextDraft : [];
    const keepEl = root.querySelector('[data-sjda-nextkeep]');
    if (keepEl && typeof keepEl.checked === 'boolean') UI.nextKeepDraft = !!keepEl.checked;
    const rows = Array.from(root.querySelectorAll('[data-sjda-beat-row]'));
    if (!rows.length) return Array.isArray(UI.nextDraft) ? UI.nextDraft : [];
    UI.nextDraft = rows.map((row) => {
      const sel = row.querySelector('[data-sjda-beat-type]');
      const act = row.querySelector('[data-sjda-beat-actor]');
      const ta = row.querySelector('[data-sjda-beat-text]');
      const o = { type: String((sel && sel.value) || '动作'), text: String((ta && ta.value) || '') };
      const av = String((act && act.value) || '').trim();
      if (av) o.actor = av;
      return o;
    });
    return UI.nextDraft;
  }
  function nextKeepRender() {
    if (typeof UI.nextKeepDraft === 'boolean') return UI.nextKeepDraft;
    return !!(readStory().next && readStory().next.keep === true);
  }
  function nextDraftDirty(rows, keepVal) {
    const stNx = readStory().next || {};
    const savedNorm = storyNextBeatsNorm(Array.isArray(stNx.beats) && stNx.beats.length
      ? stNx.beats
      : (String(stNx.text || '').trim() ? [{ type: '整段', text: String(stNx.text).trim() }] : []));
    const curNorm = storyNextBeatsNorm(rows);
    return JSON.stringify(savedNorm) !== JSON.stringify(curNorm) || (stNx.keep === true) !== !!keepVal;
  }
  function refreshNextDraftUi() {
    const root = panelRoot();
    if (!root) return;
    const card = root.querySelector('[data-sjda-nextcard]');
    if (!card) return;
    const rows = nextBeatRowsRender();
    const keepVal = nextKeepRender();
    const dirty = nextDraftDirty(rows, keepVal);
    const savedNorm = storyNextBeatsNorm(rows);
    const statusText = dirty ? '有未保存修改' : (savedNorm.length ? ('待生效 · ' + savedNorm.length + ' 拍') : '');
    let badge = card.querySelector('[data-sjda-nbstatus]');
    if (statusText) {
      if (!badge) {
        const hdr = card.querySelector('.sjda-pfcard-h');
        if (hdr) {
          badge = root.ownerDocument.createElement('span');
          badge.className = 'sjda-nbstatus';
          badge.setAttribute('data-sjda-nbstatus', '1');
          hdr.appendChild(badge);
        }
      }
      if (badge) {
        badge.textContent = statusText;
        if (badge.classList) badge.classList.toggle('is-dirty', !!dirty);
      }
    } else if (badge && badge.parentNode) {
      badge.parentNode.removeChild(badge);
    }
    const prevBox = card.querySelector('[data-sjda-nextprevbox]');
    if (prevBox) prevBox.textContent = nextStoryBlock(rows) || '（当前草稿为空，不会注入）';
  }
  function nextBeatPlaceholder(type) {
    return (type === '整段')
      ? '整段自由文本（不编号，按原来的单块方式引导）'
      : '这一拍写什么（如：沈砚推门走进茶馆，目光扫过堂内……）';
  }
  function nextBeatRowHtml(b, i, n, actors) {
    const typeOpts = NEXT_BEAT_TYPES.map((t) => '<option value="' + esc(t) + '"' + (b.type === t ? ' selected' : '') + '>' + esc(t) + '</option>').join('');
    const curAct = String(b.actor || '').trim();
    const actorOpts = ['<option value="">（不限角色）</option>']
      .concat((actors || []).map((a) => '<option value="' + esc(a.value) + '"' + (curAct === a.value ? ' selected' : '') + '>' + esc(a.label) + '</option>'));
    if (curAct && !(actors || []).some((a) => a.value === curAct)) {
      actorOpts.push('<option value="' + esc(curAct) + '" selected>' + esc(curAct) + '</option>');
    }
    const ph = nextBeatPlaceholder(b.type);
    return '<div class="sjda-nextbeat" data-sjda-beat-row="' + i + '">'
      + '<div class="sjda-nbhead"><span class="sjda-nbnum" title="正文顺序">' + (i + 1) + '</span>'
      + '<select class="sjda-input sjda-nbtype" data-sjda-beat-type="' + i + '" title="这一拍的类型（只作标记；顺序按行位置）">' + typeOpts + '</select>'
      + '<select class="sjda-input sjda-nbactor" data-sjda-beat-actor="' + i + '" title="可选：绑定这一拍的主体角色">' + actorOpts.join('') + '</select>'
      + '<button class="sjda-mini" data-sjda-beatinsert="' + i + '" title="在下方插入一拍"' + (n >= NEXT_BEAT_MAX ? ' disabled' : '') + '>＋</button>'
      + '<button class="sjda-mini" data-sjda-beatup="' + i + '" title="上移"' + (i === 0 ? ' disabled' : '') + '>↑</button>'
      + '<button class="sjda-mini" data-sjda-beatdown="' + i + '" title="下移"' + (i >= n - 1 ? ' disabled' : '') + '>↓</button>'
      + '<button class="sjda-mini" data-sjda-beatdel="' + i + '" title="删除这一拍">删</button>'
      + '</div>'
      + '<textarea class="sjda-textarea sjda-nbtext" data-sjda-beat-text="' + i + '" rows="2" maxlength="' + NEXT_BEAT_TEXT_MAX + '" placeholder="' + esc(ph) + '">' + esc(b.text || '') + '</textarea>'
      + '</div>';
  }
  function storyMgrBarHtml() {
    if (!mgrIsSub()) return '';
    const ml = (readOps().mgrLast) || null;
    let text = '';
    let stateCls = 'is-idle';
    if (mgrRunning && mgrRunning.floor) {
      text = '副 API：正在处理第 ' + mgrRunning.floor + ' 楼…';
      stateCls = 'is-running';
    } else if (ml && ml.err) {
      text = '副 API · 第 ' + (ml.floor || '?') + ' 楼失败：' + String(ml.err).slice(0, 60);
      stateCls = 'is-err';
    } else if (ml) {
      const wn = ml.worldN != null ? ml.worldN : (ml.n || 0);
      const sn = ml.storyN != null ? ml.storyN : 0;
      const sk = ml.skipN || 0;
      text = '副 API · 第 ' + (ml.floor || '?') + ' 楼：设定 ' + wn + ' · 场景/事件 ' + sn + (sk ? ('（跳过 ' + sk + '）') : '') + (ml.undo ? ' · 已撤销' : '');
      stateCls = 'is-ok';
    } else if (mgrOpeningOnlyNow() && mgrCfg().skipOpeningFloor !== false) {
      text = '等待开局（第 0 楼未自动整理；选好开场白后可点「管理本层」或发首条消息后一并整理）';
      stateCls = 'is-idle';
    } else {
      text = '副 API：尚未处理过楼层';
      stateCls = 'is-idle';
    }
    const briefs = (ml && Array.isArray(ml.briefs)) ? ml.briefs : [];
    const skips = (ml && Array.isArray(ml.skips)) ? ml.skips : [];
    const detailHtml = (UI.mgrDetail && ml)
      ? '<div class="sjda-mgrdetail" data-sjda-mgrdetailbox="1">'
        + (briefs.length ? ('<div><b>生效：</b>' + briefs.map(esc).join('；') + '</div>') : '<div>无生效变更</div>')
        + (skips.length ? ('<div><b>跳过：</b>' + skips.map(esc).join('；') + '</div>') : '')
        + '</div>'
      : '';
    const missInfo = (typeof mgrScanMissingFloors === 'function') ? mgrScanMissingFloors() : { missing: [] };
    const missN = (missInfo && Array.isArray(missInfo.missing)) ? missInfo.missing.length : 0;
    return '<div class="sjda-mgrbar ' + stateCls + '" data-sjda-mgrbar="1">'
      + '<div class="sjda-mgrbar-h"><span class="sjda-mgrbar-t">' + esc(text) + '</span>'
      + '<span class="sjda-grow"></span>'
      + (ml ? '<button class="sjda-mini" data-sjda-mgrdetail="1">' + (UI.mgrDetail ? '收起' : '明细') + '</button>' : '')
      + '<button class="sjda-mini" data-sjda-mgrcatchup="1" title="检查并按需补录未同步的 AI 楼层">' + (missN > 0 ? ('补录(' + missN + ')') : '补录') + '</button>'
      + '<button class="sjda-mini" data-sjda-mgrnow="1">重跑</button>'
      + '<button class="sjda-mini" data-sjda-mgrundo="1">撤销</button>'
      + '</div>'
      + detailHtml
      + '</div>';
  }
  function storyPageHtml() {
    const base = readBase();
    const st = readStory();
    const rows = nextBeatRowsRender();
    const actors = nextBeatActors(base);
    const keepVal = nextKeepRender();
    const dirty = nextDraftDirty(rows, keepVal);
    const savedNorm = storyNextBeatsNorm(rows);
    const n = rows.length;
    const lastNx = st.nextLast || {};
    const lastBeatsN = (Array.isArray(lastNx.beats) && lastNx.beats.length) ? lastNx.beats.length : (String(lastNx.text || '').trim() ? 1 : 0);
    const listHtml = n
      ? '<div class="sjda-nblist" data-sjda-beatlist="1">' + rows.map((b, i) => nextBeatRowHtml(b, i, n, actors)).join('') + '</div>'
      : '<div class="sjda-nbempty">还没有节拍：点下面「＋ 添加一条节拍」添加第一拍。</div>';
    const addHtml = (n < NEXT_BEAT_MAX)
      ? '<div class="sjda-itemrelacts"><button class="sjda-btn" data-sjda-beatadd="1">＋ 添加一条节拍</button><button class="sjda-btn" data-sjda-nextsplit="1">批量拆拍</button></div>'
      : '<div class="sjda-formhint">已达上限 ' + NEXT_BEAT_MAX + ' 拍（可删除后再添加）。</div>';
    const tip = n
      ? '共 ' + n + ' 拍（最多 ' + NEXT_BEAT_MAX + ' 拍 · 每拍 ' + NEXT_BEAT_TEXT_MAX + ' 字以内）；从上到下就是正文顺序；类型（动作 / 神态 / 台词 / 内心想法 / 环境 / 整段）只作标记，可交错、不必连续同类。'
      : '一条一拍；类型只作标记，顺序按行位置。也可以只写一条并选「整段」当自由文本用（不编号）。';
    const statusText = dirty ? '有未保存修改' : (savedNorm.length ? ('待生效 · ' + savedNorm.length + ' 拍') : '');
    const previewHtml = UI.nextPrev
      ? '<pre class="sjda-nbprev" data-sjda-nextprevbox="1">' + esc(nextStoryBlock(rows) || '（当前草稿为空，不会注入）') + '</pre>'
      : '';
    return '<div class="sjda-form sjda-formpage sjda-storypage" data-sjda-story="1">'
      + storyMgrBarHtml()
      + '<div class="sjda-pfcard sjda-storynextcard" data-sjda-nextcard="1">'
      + '<div class="sjda-pfcard-h"><span class="sjda-pfcard-t">下一步剧情</span><span class="sjda-pftag">' + (keepVal ? '仅你填写 · 持续保留' : '仅你填写 · 一次性') + '</span>'
      + (statusText ? '<span class="sjda-nbstatus' + (dirty ? ' is-dirty' : '') + '" data-sjda-nbstatus="1">' + esc(statusText) + '</span>' : '')
      + '</div>'
      + '<div class="sjda-formhint">按顺序给下一轮正文列节拍（动作 / 神态 / 台词 / 内心想法 / 环境 …）：一条一拍，<b>从上到下就是正文顺序</b>，需要交错就把某条移到对应位置。填了之后下一轮 AI 生成一定带上它；<b>' + (keepVal ? '已开启持续保留，直到你手动清空' : 'AI 回复落地后自动清空') + '</b>（删掉该回复也不会复活）。</div>'
      + listHtml
      + addHtml
      + '<label class="sjda-mgrpick"><input type="checkbox" data-sjda-nextkeep="1"' + (keepVal ? ' checked' : '') + '><span>保留直到手动清空（不勾 = 本轮 AI 回复落地后自动清空）</span></label>'
      + '<div class="sjda-formhint">' + tip + '</div>'
      + '<div class="sjda-itemrelacts">'
      + '<button class="sjda-btn sjda-btn-primary" data-sjda-nextsave="1">保存</button>'
      + '<button class="sjda-btn" data-sjda-nextclear="1">清空</button>'
      + (lastBeatsN ? '<button class="sjda-btn" data-sjda-nextrestore="1">恢复上次（' + lastBeatsN + ' 拍）</button>' : '')
      + '<button class="sjda-btn" data-sjda-nextprev="1">' + (UI.nextPrev ? '收起预览' : '预览注入') + '</button>'
      + '</div>'
      + previewHtml
      + '</div>'
      + storySceneCardHtml(base)
      + storySummaryCardHtml()
      + storyEventsCardHtml()
      + '</div>';
  }
  function storySaveNext() {
    const rows = syncNextDraftFromDom();
    const keepVal = nextKeepRender();
    const beats = setStoryNextBeats(rows, { keep: keepVal });
    UI.nextDraft = null;
    UI.nextKeepDraft = null;
    inject(); rerender({ top: true });
    if (beats.length) toast('success', '下一步剧情已保存（共 ' + beats.length + ' 拍，' + (keepVal ? '持续保留直到手动清空' : 'AI 回复落地后自动清空') + '）。');
    else toast('info', '下一步剧情已清空。');
  }
  function storyClearNext() {
    setStoryNextBeats([], { keep: false });
    UI.nextDraft = null;
    UI.nextKeepDraft = null;
    inject(); rerender({ top: true });
    toast('info', '下一步剧情已清空。');
  }
  function storyRestoreNext() {
    const beats = restoreLastNextStory();
    UI.nextDraft = null;
    UI.nextKeepDraft = null;
    inject(); rerender({ top: true });
    if (beats.length) toast('success', '已恢复上次的 ' + beats.length + ' 拍节拍。');
    else toast('info', '没有可恢复的上次节拍。');
  }
  function nextBeatAdd() {
    const rows = syncNextDraftFromDom().slice();
    if (rows.length >= NEXT_BEAT_MAX) { toast('info', '最多 ' + NEXT_BEAT_MAX + ' 条节拍。'); return; }
    rows.push({ type: '动作', text: '' });
    UI.nextDraft = rows;
    rerender();
  }
  function nextBeatInsert(i) {
    const rows = syncNextDraftFromDom().slice();
    if (rows.length >= NEXT_BEAT_MAX) { toast('info', '最多 ' + NEXT_BEAT_MAX + ' 条节拍。'); return; }
    const at = (i >= 0 && i < rows.length) ? i + 1 : rows.length;
    rows.splice(at, 0, { type: '动作', text: '' });
    UI.nextDraft = rows;
    rerender();
  }
  function nextBeatDel(i) {
    const rows = syncNextDraftFromDom().slice();
    if (!(i >= 0 && i < rows.length)) return;
    rows.splice(i, 1);
    UI.nextDraft = rows;
    rerender();
  }
  function nextBeatMove(i, dir) {
    const rows = syncNextDraftFromDom().slice();
    const j = i + dir;
    if (!(i >= 0 && i < rows.length) || !(j >= 0 && j < rows.length)) return;
    const tmp = rows[i]; rows[i] = rows[j]; rows[j] = tmp;
    UI.nextDraft = rows;
    rerender();
  }
  function openNextSplitSheet() {
    syncNextDraftFromDom();
    openSheet({
      title: '批量拆拍',
      body: '<div class="sjda-sheetnote" style="margin-top:0">粘贴多行文本，每一非空行自动拆成一拍（最多 ' + NEXT_BEAT_MAX + ' 拍，每拍 ' + NEXT_BEAT_TEXT_MAX + ' 字内）。</div>'
        + '<div class="sjda-field"><label class="sjda-flabel">多行内容</label>'
        + '<textarea class="sjda-textarea" data-sjda-split-ta="1" rows="7" placeholder="第一行：推门走进茶馆&#10;第二行：低声询问掌柜&#10;第三行：注意到角落里的陌生人"></textarea></div>'
        + '<label class="sjda-mgrpick"><input type="checkbox" data-sjda-split-rep="1"><span>替换当前草稿（不勾 = 追加到末尾）</span></label>',
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button><button class="sjda-btn sjda-btn-primary" data-sjda-nextsplitok="1">拆拍填入</button>',
    });
  }
  function nextSplitOk() {
    const sh = sheetEl();
    const ta = sh && sh.querySelector('[data-sjda-split-ta]');
    const rep = sh && sh.querySelector('[data-sjda-split-rep]');
    const lines = String((ta && ta.value) || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    if (!lines.length) { toast('info', '请输入至少一行内容。'); return; }
    const add = lines.map((tx) => ({ type: '动作', text: tx.slice(0, NEXT_BEAT_TEXT_MAX) }));
    const cur = (rep && rep.checked) ? [] : syncNextDraftFromDom().filter((r) => String((r && r.text) || '').trim());
    UI.nextDraft = cur.concat(add).slice(0, NEXT_BEAT_MAX);
    closeSheet();
    rerender();
    toast('success', '已拆入 ' + Math.min(add.length, NEXT_BEAT_MAX) + ' 拍（请点「保存」生效）。');
  }
  function storyMgrDetailToggle() { UI.mgrDetail = !UI.mgrDetail; rerender(); }
  function storyNextPrevToggle() { syncNextDraftFromDom(); UI.nextPrev = !UI.nextPrev; rerender(); }

  /* ---- 场景卡 ---- */
  function storySceneCardHtml(base) {
    const st = readStory();
    const sc = st.scene || storySceneNorm(null);
    const names = storySceneNames(base, sc.present);
    const kv = (label, v) => '<div class="sjda-pfkv" data-sjda-sceneview="' + esc(label) + '"><span class="sjda-pfkv-k">' + esc(label) + '</span>'
      + (v ? '<span class="sjda-pfkv-v">' + esc(v) + '</span>' : '<span class="sjda-pfempty">未填写</span>') + '</div>';
    const sub = mgrIsSub() ? '副 API 自动维护 · 也可手改' : '主模式 · 仅作者手填';
    return '<div class="sjda-pfcard" data-sjda-scenecard="1">'
      + '<div class="sjda-pfcard-h"><span class="sjda-pfcard-t">当前场景</span><span class="sjda-pftag">' + esc(sub) + '</span>'
      + '<span class="sjda-grow"></span><button class="sjda-mini" data-sjda-sceneedit="1" title="手动修改当前场景：时间 / 地点 / 在场角色 / 备注">改</button></div>'
      + kv('时间', sc.time) + kv('地点', sc.place) + kv('在场', names.join('、')) + kv('备注', sc.note)
      + '<label class="sjda-secrow" style="margin:6px 0 0"><input type="checkbox" data-sjda-scenewake="1"' + (st.sceneWake !== false ? ' checked' : '') + '> 在场人物与地点自动注入<span>（不占 20 条触发配额）</span></label>'
      + '<label class="sjda-secrow" style="margin:4px 0 0"><input type="checkbox" data-sjda-autoage="1"' + (readAutoAge() ? ' checked' : '') + '> 场景时间跨年/过生日时自动上调年龄<span>（玩自带时间系统的 MVU 卡可关）</span></label>'
      + '</div>';
  }
  function openSceneSheet() {
    const base = readBase();
    const sc = readStory().scene || storySceneNorm(null);
    const c = (base.cats || []).find((x) => x.name === '角色');
    const godSc = isGodMode();
    const people = ((c && c.items) || []).filter((it) => it && !it.rel && String(it.sub || '') === '人物' && (godSc || !isPlayerItem(it)));
    const onIds = sc.present || [];
    const plist = people.length
      ? people.map((it) => '<label class="sjda-mgrpick" style="margin:2px 0"><input type="checkbox" data-sjda-scenep="' + esc(it.id) + '"' + (onIds.indexOf(it.id) >= 0 ? ' checked' : '') + '><span>' + esc(String(it.title || '').trim() || '（未命名）') + '</span></label>').join('')
      : '<div class="sjda-formhint">还没有「角色 · 人物」条目。</div>';
    const body = '<div class="sjda-sheetnote" style="margin-top:0">'
      + (mgrIsSub()
        ? '副 API 模式：管理员每轮按正文变化自动更新（<code>@ 场景</code>）；你也可以在这里手动改，保存直写。'
        : '主模式（未配副 API）：场景只能手动填；<code>@ 场景</code> 自动维护需副 API 模式。')
      + '</div>'
      + '<div class="sjda-field"><label class="sjda-flabel">当前时间<span class="sjda-formnote">如 第三天 傍晚 18:20（建议 ≤40 字）</span></label>'
      + '<input class="sjda-input" data-sjda-scenetime="1" value="' + esc(sc.time) + '" placeholder="如 第三天 傍晚 18:20"></div>'
      + '<div class="sjda-field"><label class="sjda-flabel">当前地点<span class="sjda-formnote">建议 ≤40 字（可填地理环境条目名）</span></label>'
      + '<input class="sjda-input" data-sjda-sceneplace="1" value="' + esc(sc.place) + '" placeholder="如 城南钟楼顶层"></div>'
      + '<div class="sjda-field"><label class="sjda-flabel">在场角色<span class="sjda-formnote">角色·人物（可多选；' + (godSc ? '上帝模式主角按普通角色列' : '玩家天然在场，不列') + '；动物不列）</span></label>'
      + '<div class="sjda-scenelist">' + plist + '</div></div>'
      + '<div class="sjda-field"><label class="sjda-flabel">场景备注<span class="sjda-formnote">氛围 / 天气 / 特殊状况，可选（建议 ≤60 字）</span></label>'
      + '<input class="sjda-input" data-sjda-scenenote="1" value="' + esc(sc.note) + '" placeholder="如 暴雨夜，钟楼顶层只有一盏油灯"></div>'
      + '<div class="sjda-sheeterr" data-sjda-rlerr="1"></div>';
    openSheet({
      title: '当前场景',
      body: body,
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button><button class="sjda-btn sjda-btn-primary" data-sjda-sceneok="1">保存</button>',
    });
  }
  function sceneSheetOk() {
    const sh = sheetEl(); if (!sh) return;
    const val = (attr) => { const el = sh.querySelector('[' + attr + ']'); return el ? String(el.value || '').trim() : ''; };
    const present = Array.from(sh.querySelectorAll('[data-sjda-scenep]')).filter((el) => el.checked)
      .map((el) => String(el.getAttribute('data-sjda-scenep') || '')).filter(Boolean);
    const st = readStory();
    const oldTime = String((st.scene && st.scene.time) || '');
    const newTime = val('data-sjda-scenetime');
    st.scene = storySceneNorm({ time: newTime, place: val('data-sjda-sceneplace'), present, note: val('data-sjda-scenenote'), at: Date.now() });
    writeStory(st);
    let ageMsg = '';
    if (newTime && newTime !== oldTime && readAutoAge()) {
      try {
        const base = normBase(readBase());
        const autoAge = buildAutoAgeOps(base, oldTime, newTime);
        if (autoAge.ops.length) {
          const ar = weApply(autoAge.ops, { allowAdd: false, manual: true, base, dry: true, maxOps: 100, maxNew: 0 });
          if (ar && ar.changed && ar.done && ar.done.length) {
            writeBase(base);
            try { weMarkBasis(base); } catch (e) {}
            const sample = autoAge.changes.slice(0, 3).map((c) => c.title + ' ' + c.from + '→' + c.to).join('、');
            ageMsg = '；已自动上调 ' + ar.done.length + ' 位角色年龄（' + sample + (autoAge.changes.length > 3 ? '…' : '') + '）';
          }
        }
      } catch (e) { warn('手动改场景时间触发自动年龄异常', e); }
    }
    closeSheet();
    inject(); rerender();
    toast('success', '当前场景已保存' + ageMsg + '。');
  }

  /* ---- 事件流水 ---- */
  function openEventSheet(id) {
    const st = readStory();
    const ev = id ? (st.events || []).find((e) => e && e.id === String(id)) : null;
    const body = '<div class="sjda-field"><label class="sjda-flabel">时间<span class="sjda-formnote">如 第三天 傍晚（可留空）</span></label>'
      + '<input class="sjda-input" data-sjda-evt="1" value="' + esc(ev ? ev.time : '') + '"></div>'
      + '<div class="sjda-field"><label class="sjda-flabel">地点<span class="sjda-formnote">可留空</span></label>'
      + '<input class="sjda-input" data-sjda-evplace="1" value="' + esc(ev ? ev.place : '') + '"></div>'
      + '<div class="sjda-field"><label class="sjda-flabel">事件<span class="sjda-freq">*</span><span class="sjda-formnote">一句写清发生了什么（建议 ≤80 字，上限 140 字）</span></label>'
      + '<textarea class="sjda-textarea" data-sjda-evtext="1" rows="3" placeholder="如 林知夏在钟楼顶层拿到半张地图">' + esc(ev ? ev.text : '') + '</textarea></div>'
      + '<div class="sjda-sheeterr" data-sjda-rlerr="1"></div>';
    openSheet({
      title: ev ? '改事件' : '记一条事件',
      body: body,
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button><button class="sjda-btn sjda-btn-primary" data-sjda-evok="' + esc(id ? String(id) : '') + '">保存</button>',
    });
  }
  function eventSheetOk(id) {
    const sh = sheetEl(); if (!sh) return;
    const get = (attr) => { const el = sh.querySelector('[' + attr + ']'); return el ? String(el.value == null ? '' : el.value) : ''; };
    const text = get('data-sjda-evtext').replace(/\r\n?/g, '\n').trim();
    if (!text) { relLabelErr('事件内容不能为空。'); return; }
    const st = readStory();
    const time = get('data-sjda-evt').trim().slice(0, 40);
    const place = get('data-sjda-evplace').trim().slice(0, 40);
    if (id) {
      const ev = (st.events || []).find((e) => e && e.id === String(id));
      if (!ev) { relLabelErr('找不到这条事件（可能已被删除）。'); return; }
      const next = storyEventNorm(Object.assign({}, ev, { time, place, text, at: Date.now() }));
      st.events = (st.events || []).map((e) => (e && e.id === next.id) ? next : e);
    } else {
      st.events = (st.events || []).concat([storyEventNorm({ id: storyNewId('ev'), floor: '', mkey: '', time, place, text, at: Date.now() })]);
    }
    writeStory(st);
    closeSheet();
    inject(); rerender();
    toast('success', id ? '事件已更新。' : '已记一条事件。');
  }
  function eventDel(id) {
    const w = hostWin();
    const st0 = readStory();
    const ev0 = (st0.events || []).find((e) => e && e.id === String(id));
    if (w && typeof w.confirm === 'function') {
      if (!w.confirm('删除这条事件流水？' + (ev0 && ev0.text ? ('\n「' + String(ev0.text).slice(0, 60) + '」') : ''))) return;
    }
    const st = readStory();
    const before = (st.events || []).length;
    st.events = (st.events || []).filter((e) => !(e && e.id === String(id)));
    if (st.events.length === before) return;
    writeStory(st);
    inject(); rerender();
    toast('info', '事件已删除。');
  }
  function storyEventsCardHtml() {
    const st = readStory();
    const evs = st.events || [];
    const cfg = storySumCfgNorm(st.sumCfg);
    const cov = storyCoveredEventIds(st);
    const volMap = storyEventVolumeMap(st);
    const openList = storyUnsummarizedEvents(st);
    const doneList = evs.filter((e) => e && e.id && cov.has(e.id));
    const tailIds = new Set();
    if (st.autoSum && cfg.keepRecent > 0 && openList.length) {
      for (const e of openList.slice(-cfg.keepRecent)) if (e && e.id) tailIds.add(e.id);
    }
    const row = (e, isDone) => {
      const tm = [e.time, e.place].filter(Boolean).join(' · ');
      const fl = e.floor ? '<span class="sjda-pfempty">第 ' + esc(e.floor) + ' 楼</span>' : '';
      const badge = isDone
        ? (volMap[e.id] ? '<span class="sjda-pftag">第' + esc(volMap[e.id]) + '卷</span>' : '')
        : (tailIds.has(e.id) ? '<span class="sjda-pftag">留尾</span>' : '');
      return '<div class="sjda-storyev" data-sjda-ev="' + esc(e.id) + '">'
        + '<div class="sjda-storyevmain"><span class="sjda-storyevtx">' + (tm ? '[' + esc(tm) + '] ' : '') + esc(e.text) + '</span> ' + fl + (badge ? ' ' + badge : '') + '</div>'
        + '<div class="sjda-diracts"><button class="sjda-mini" data-sjda-evedit="' + esc(e.id) + '">改</button>'
        + '<button class="sjda-mini sjda-mini-danger" data-sjda-evdel="' + esc(e.id) + '">删</button></div>'
        + '</div>';
    };
    const openHtml = openList.length
      ? openList.slice().reverse().map((e) => row(e, false)).join('')
      : '<div class="sjda-formhint" data-sjda-evempty="1">还没有未归卷的事件。' + (mgrIsSub() ? '副 API 模式会自动记录；' : '主模式不自动记录，可手动记一条；') + '</div>';
    const doneHtml = doneList.length
      ? '<div class="sjda-subhead" style="margin-top:8px"><span class="sjda-formhint">已归卷 ' + doneList.length + ' 条</span>'
        + '<span class="sjda-grow"></span><button class="sjda-mini" data-sjda-sumdone="1">' + (UI.sumDone ? '收起' : '展开') + '</button></div>'
        + (UI.sumDone ? '<div class="sjda-storyevlist sjda-storyevdone" data-sjda-evdonelist="1">' + doneList.slice().reverse().map((e) => row(e, true)).join('') + '</div>' : '')
      : '';
    return '<div class="sjda-pfcard" data-sjda-evcard="1">'
      + '<div class="sjda-pfcard-h"><span class="sjda-pfcard-t">事件流水</span><span class="sjda-pftag">最新在上 · 绑楼层</span><span class="sjda-grow"></span>'
      + '<button class="sjda-mini" data-sjda-evnew="1">＋ 记一条</button></div>'
      + '<div class="sjda-formhint">只记「正文已演、会影响后续」的事件（每轮 0–2 条）；事件 ≠「历史」条目（历史只记正文没演的旧背景 / 旧事）。删楼 / 编辑 / swipe 自动清该层事件。</div>'
      + '<div class="sjda-storyevlist" data-sjda-evlist="1">' + openHtml + '</div>'
      + doneHtml
      + '</div>';
  }


