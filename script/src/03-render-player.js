  /* ---------- 2. 把设定渲染成注入文本（v2：字段模板 + 地理树 + 固定关系） ---------- */
  function countItems(base) {
    /* v5.0.0：玩家条目不占 8 类条目数（模板判空 / 导入计数 / 设定统计都不含它）
     * v6.5.0：关系条目（人物关系隐藏分类）也不计入条目数 */
    return (base.cats || []).reduce((n, c) => {
      if (String(c.name || '') === REL_CAT_NAME) return n;
      return n + (c.items ? c.items.filter((x) => x && !isPlayerItem(x) && !x.rel).length : 0);
    }, 0);
  }
  function titleOf(base, id) {
    const loc = findItemById(base, id);
    if (!loc || !loc.item) return null;
    return String(loc.item.title || '').trim() || '（未命名条目）';
  }
  function relEndMatches(def, loc) {
    if (!def || !loc) return false;
    if (Array.isArray(def.anyOf)) return def.anyOf.some((x) => relEndMatches(x, loc));
    if (def.cat !== loc.cat) return false;
    if (def.sub) {
      const sub = String(loc.item.sub || defaultSub(loc.cat));
      if (sub !== def.sub) return false;
    }
    return true;
  }
  function relEndsOk(kind, la, lb) {
    const d = REL_DEFS[kind];
    if (!d) return false;
    return relEndMatches(d.ends[0], la) && relEndMatches(d.ends[1], lb);
  }

  /* 一次遍历建关系索引（渲染 / 表单 / 连带注入共用）。
   * 悬空端点（条目被删）与端点类型不符的边**直接忽略**，但不删存储 —— 读时非破坏。
   * 端点若被停用（on=false）也视为不在场。 */
  /* v6.5.0：关系索引按 base 对象缓存（同一轮 inject / 面板渲染里 playerBlockText / renderText / sizeReport 共用）。 */
  let relIndexCache = new WeakMap();
  function relIndex(base) {
    if (base && typeof base === 'object') {
      const hit = relIndexCache.get(base);
      if (hit) return hit;
    }
    const R = { role: [], orgrel: [], addrBy: {}, ownerOf: {}, ownBy: {}, affilBy: {}, membersOf: {}, placeBy: {}, placesAt: {}, placeMerged: {}, masterOf: {}, petsOf: {}, aboutOf: {}, linkedBy: {} };
    const placeRaw = [];
    const loc = {};
    for (const c of ((base && base.cats) || [])) {
      if (c.name === REL_CAT_NAME) continue;
      for (const it of (c.items || [])) if (it && it.id) loc[it.id] = { cat: c.name, item: it };
    }
    const nameOf = (id) => {
      const l = loc[id];
      if (!l) return null;
      return String(l.item.title || '').trim() || '（未命名条目）';
    };
    R.nameMap = {};
    for (const id of Object.keys(loc)) if (isItemOn(loc[id].item)) R.nameMap[id] = nameOf(id);
    const relCat = ((base && base.cats) || []).find((c) => c.name === REL_CAT_NAME);
    for (const r of ((relCat && relCat.items) || [])) {
      if (!r || !r.rel || !isItemOn(r)) continue;
      const kind = String(r.rel.kind || '');
      const a = String(r.rel.a || ''), b = String(r.rel.b || '');
      const la = loc[a], lb = loc[b];
      if (!la || !lb) continue;
      if (!isItemOn(la.item) || !isItemOn(lb.item)) continue;
      if (!relEndsOk(kind, la, lb)) continue;
      const ab = String(r.rel.ab || '').trim();
      const ba = String(r.rel.ba || '').trim();
      const na = nameOf(a), nb = nameOf(b);
      if (kind === 'role') R.role.push({ id: r.id, a, b, ab, ba, na, nb });
      else if (kind === 'place') placeRaw.push({ edgeId: r.id, a: a, b: b, label: ab });
      else if (kind === 'orgrel') R.orgrel.push({ id: r.id, a, b, ab, ba, na, nb });
      else if (kind === 'addr') R.addrBy[a] = { id: b, name: nb };
      else if (kind === 'own') {
        R.ownerOf[a] = { id: b, name: nb };
        (R.ownBy[b] = R.ownBy[b] || []).push({ id: a, name: na });
      } else if (kind === 'affil') {
        (R.affilBy[a] = R.affilBy[a] || []).push({ id: b, name: nb, label: ab });
        (R.membersOf[b] = R.membersOf[b] || []).push({ id: a, name: na, label: ab });
      } else if (kind === 'master') {
        R.masterOf[a] = { id: b, name: nb };
        (R.petsOf[b] = R.petsOf[b] || []).push({ id: a, name: na });
      }       else if (kind === 'about') {
        (R.aboutOf[a] = R.aboutOf[a] || []).push({ id: b, name: nb, cat: lb.cat });
        (R.linkedBy[b] = R.linkedBy[b] || []).push({ id: a, name: na });
      }
    }
    /* v4.0.14：R8 位置按地理树折叠 —— 同一势力同一地理链只保留最具体的一处（规则见 foldPlaceEdges）。
     * 读时兜底：旧数据里已有的冗余边（学校同时挂 北京 + 海淀区）不再重复显示 / 注入。 */
    const placeByA = {};
    for (const p of placeRaw) (placeByA[p.a] = placeByA[p.a] || []).push(p);
    for (const a of Object.keys(placeByA)) {
      const f = foldPlaceEdges(base, placeByA[a].map((p) => ({ edgeId: p.edgeId, b: p.b, label: p.label })));
      const keepLabel = {};
      for (const k of (f.keep || [])) keepLabel[k.b] = k.label || '';
      for (const d of (f.dropped || [])) {
        (R.placeMerged[a] = R.placeMerged[a] || []).push({
          from: nameOf(d.b), to: nameOf(d.into), fromLabel: d.label || '', toLabel: keepLabel[d.into] || '',
        });
      }
      for (const k of (f.keep || [])) {
        (R.placeBy[a] = R.placeBy[a] || []).push({ id: k.b, name: nameOf(k.b), label: k.label || '' });
        (R.placesAt[k.b] = R.placesAt[k.b] || []).push({ id: a, name: nameOf(a), label: k.label || '' });
      }
    }
    if (base && typeof base === 'object') { try { relIndexCache.set(base, R); } catch (e) {} }
    return R;
  }
  /* 渲染上下文：关系索引只建一次（renderText / sizeReport / 面板共用）。 */
  function renderCtx(base) {
    const full = base || emptyBase();
    return { full, rel: relIndex(full) };
  }

  /* 关系型字段的汇总串（t:'rel' 的字段在注入里输出什么）。 */
  function relFieldValue(it, f, ctx) {
    const R = (ctx && ctx.rel) || {};
    const fm = FIELD_REL[f.rel];
    if (!fm || !it) return '';
    const withLabel = (x) => x.name + (x.label ? '（' + x.label + '）' : '');
    if (f.rel === 'affil') return (R.affilBy[it.id] || []).map(withLabel).join('、');
    if (f.rel === 'place') return (R.placeBy[it.id] || []).map(withLabel).join('、');
    if (f.rel === 'member') return (R.membersOf[it.id] || []).map(withLabel).join('、');
    if (f.rel === 'own') return (R.ownBy[it.id] || []).map((x) => x.name).join('、');
    if (f.rel === 'pet') return (R.petsOf[it.id] || []).map((x) => x.name).join('、');
    if (f.rel === 'master') { const b = R.masterOf[it.id]; return b ? b.name : ''; }
    if (f.rel === 'owner') { const b = R.ownerOf[it.id]; return b ? b.name : ''; }
    if (f.rel === 'aboutRole' || f.rel === 'aboutOrg' || f.rel === 'aboutGeo') {
      const want = fm.cat;
      return (R.aboutOf[it.id] || []).filter((x) => x.cat === want).map((x) => x.name).join('、');
    }
    return '';
  }

  /* R1 / R5 的单边挂聚合行 + R2 常住地址行（v2）。
   *   · 只认**本轮注入里**的端点；两端都在 → 挂到文档顺序靠前的一端（单边挂，可预测、不重复）；
   *   · 同 (host, other) 的多条关系聚合为一行 `关系：沈砚（同学、恋人）`；
   *   · R2 只挂角色端：`常住地址：北京`。 */
  function relHangLines(base, full, R) {
    const out = {};
    const pos = {};
    let n = 0;
    for (const c of ((base && base.cats) || [])) {
      if (c.name === REL_CAT_NAME) continue;
      for (const it of (c.items || [])) if (it && isItemOn(it)) pos[it.id] = n++;
    }
    const rows = {}, at = {};
    const push = (host, otherId, role) => {
      if (!Object.prototype.hasOwnProperty.call(pos, host)) return;
      const nm = (R && R.nameMap && R.nameMap[otherId]) || null;
      const key = host + '\u0001' + otherId;
      if (at[key] == null) {
        at[key] = (rows[host] = rows[host] || []).length;
        rows[host].push({ id: otherId, roles: [] });
      }
      const row = rows[host][at[key]];
      if (role && row.roles.indexOf(role) < 0) row.roles.push(role);
    };
    const edges = [].concat((R && R.role) || [], (R && R.orgrel) || []);
    for (const e of edges) {
      const aOn = Object.prototype.hasOwnProperty.call(pos, e.a);
      const bOn = Object.prototype.hasOwnProperty.call(pos, e.b);
      if (!aOn && !bOn) continue;
      /* v4.0.2：两端称谓都有 → 两端各挂本端方向的词（a 端用 ba、b 端用 ab），不再拿一个词冒充双向；
       * 只写了一个方向（AI 常只写甲称）→ 只挂在「说得通」的那一端（b 端：a（ab）），不反着说。 */
      const ab = e.ab || '', ba = e.ba || '';
      if (ab && ba) {
        if (aOn) push(e.a, e.b, ba);
        if (bOn) push(e.b, e.a, ab);
      } else if (ab) {
        if (bOn) push(e.b, e.a, ab);
      } else if (ba) {
        if (aOn) push(e.a, e.b, ba);
      }
    }
    for (const hid of Object.keys(rows)) {
      out[hid] = rows[hid].map((x) => '关系：' + ((R && R.nameMap && R.nameMap[x.id]) || '（未命名条目）')
        + (x.roles.length ? '（' + x.roles.join('、') + '）' : ''));
    }
    for (const aid of Object.keys((R && R.addrBy) || {})) {
      if (!Object.prototype.hasOwnProperty.call(pos, aid)) continue;
      const geo = R.addrBy[aid];
      if (!geo) continue;
      const nm = (R && R.nameMap && R.nameMap[geo.id]) || geo.name || '';
      out[aid] = ['常住地址：' + nm].concat(out[aid] || []);
    }
    /* R8 位置：地理端也挂一行（势力端由模板字段「位置」输出）。
     * v4.0.14：折叠后某势力的最具体地点不在本轮注入集合（pos）里时，挂到最近的在场的祖先下，
     * 标注具体地点：`势力：青藤中学（海淀区·主校区）` —— 海淀区、学校都不在场也不丢「北京有这所学校」。 */
    const geoHang = {};
    const seenHang = {};
    const addHang = (gid, aId, name, label) => {
      if (!Object.prototype.hasOwnProperty.call(pos, gid)) return;
      /* v6.5.0：去重键带上标签 —— 同一势力在同一地理下挂多个校区（不同甲称）时不能误合并。 */
      const key = gid + '\u0001' + aId + '\u0001' + (label || '');
      if (seenHang[key]) return;
      seenHang[key] = 1;
      (geoHang[gid] = geoHang[gid] || []).push({ name: name, label: label || '' });
    };
    for (const gid of Object.keys((R && R.placesAt) || {})) {
      for (const x of (R.placesAt[gid] || [])) addHang(gid, x.id, x.name, x.label);
    }
    const gTree = geoTreeIndex(full || base);
    for (const aId of Object.keys((R && R.placeBy) || {})) {
      const aName = (R && R.nameMap && R.nameMap[aId]) || titleOf(full || base, aId) || '（未命名条目）';
      for (const x of (R.placeBy[aId] || [])) {
        if (!x || !x.id) continue;
        if (Object.prototype.hasOwnProperty.call(pos, x.id)) continue;   // 地点本身在场 → 上面已挂
        const anc = geoAncestorIdsIn(gTree, x.id);
        let host = '';
        for (let i = anc.length - 1; i >= 0; i--) {
          if (Object.prototype.hasOwnProperty.call(pos, anc[i])) { host = anc[i]; break; }
        }
        if (!host) continue;
        const bIt = gTree.byId[x.id];
        const bTitle = bIt ? (String(bIt.title || '').trim() || '（未命名条目）') : '';
        addHang(host, aId, aName, bTitle + (x.label ? '·' + x.label : ''));
      }
    }
    for (const gid of Object.keys(geoHang)) {
      if (!geoHang[gid].length) continue;
      const line = '势力：' + geoHang[gid].map((x) => x.name + (x.label ? '（' + x.label + '）' : '')).join('、');
      out[gid] = (out[gid] || []).concat([line]);
    }
    return out;
  }

  /* v6.13.0：渲染条目秘密行（非破坏性忽略已删/停用或非人物的 knowIds）。 */
  function renderSecretLines(it, full, R, stat) {
    if (!it || !Array.isArray(it.secrets) || !it.secrets.length) return [];
    const secs = normSecrets(it.secrets, it.id);
    if (!secs.length) return [];
    const out = [];
    for (const s of secs) {
      const knowNames = [];
      for (const kid of (s.knowIds || [])) {
        if (!kid || kid === it.id) continue;
        const loc = findItemById(full, kid);
        if (!loc || !loc.item || !isItemOn(loc.item)) continue;
        if (loc.cat !== '角色') continue;
        if (!isPlayerItem(loc.item) && String(loc.item.sub || defaultSub('角色')) !== '人物') continue;
        const nm = (R && R.nameMap && R.nameMap[kid]) || String(loc.item.title || '').trim() || (isPlayerItem(loc.item) ? PLAYER_DEFAULT_NAME : '');
        if (nm && knowNames.indexOf(nm) < 0) knowNames.push(nm);
      }
      if (s.knowNote) {
        for (const p of String(s.knowNote).split(/[,，、;；]/)) {
          const pn = p.trim();
          if (pn && knowNames.indexOf(pn) < 0) knowNames.push(pn);
        }
      }
      const tail = knowNames.length
        ? ('（知晓人：本人、' + knowNames.join('、') + '；未列角色不知情）')
        : '（知晓人：仅本人；其余角色不知情）';
      out.push('秘密：' + s.text + tail);
      if (stat && typeof stat.secrets === 'number') stat.secrets++;
    }
    return out;
  }
  const INFO_BOUNDARY_LINE = '【信息边界】标有「知晓人」的秘密仅所列对象知情；未列在场角色严禁凭空识破、借机试探或脱口而出，除非正文自然发生揭露。';

  /* v6.19.0（1A）：零配置分级软预算（静默 LOD）。仅当 coreText 传入 opts.budget > 0 且超限时生效；
   * 常规中小库与副 API 管理员/导出路径零变化。关系行与秘密行永不裁减。 */
  const WORLD_BUDGET_SOFT = 5000;
  const LOD_DROP_L1 = ['补充', '习惯', '性癖', '爱好', '衣装', '特殊功能'];
  const LOD_CLIP_L2_KEYS = ['外貌', '介绍', '历史内容', '技能'];
  const LOD_CLIP_L2_LEN = 80;

  /* 单条的注入行（缩进由 depth 决定；地理树按层递归）。 */
  function itemRenderLines(it, cat, sub, full, R, hang, depth, stat, lodOpts) {
    if (!it || !isItemOn(it)) return [];
    const ind = '  '.repeat(depth || 0);
    const cont = ind + '  ';
    const title = String(it.title || '').trim() || '（未命名条目）';
    let head = '- ' + title;
    if (cat === '地理环境') {
      const anc = geoAncestors(full, it);
      if (anc.length) head += '（所在：' + anc.map((x) => String(x.title || '').trim()).join(' > ') + '）';
    }
    const lines = [ind + head];
    const isProtected = !!(lodOpts && lodOpts.protectedIds && lodOpts.protectedIds.has(it.id));
    const lodLevel = (!lodOpts || !lodOpts.level || isProtected) ? 0 : lodOpts.level;
    const fs = fieldsOf(cat, sub);
    for (const f of fs) {
      if (PLAN_FIELD_KEYS.indexOf(f.k) >= 0) continue;     // v6.6.0：长期规划 / 规划进展不进普通条目正文（只在【人物长期规划 · 背景】块里按在场注入）
      if (lodLevel >= 1 && f.t !== 'rel' && LOD_DROP_L1.indexOf(f.k) >= 0) continue;
      let val = f.t === 'rel' ? relFieldValue(it, f, { rel: R }) : String((it.fields || {})[f.k] == null ? '' : it.fields[f.k]);
      val = val.replace(/\r\n?/g, '\n').replace(/\s+$/, '');
      if (!val) continue;                  // 空字段（可空）整行省略
      if (lodLevel >= 2 && f.t !== 'rel' && LOD_CLIP_L2_KEYS.indexOf(f.k) >= 0) {
        const flat = val.replace(/\s+/g, ' ').trim();
        if (flat.length > LOD_CLIP_L2_LEN) val = flat.slice(0, LOD_CLIP_L2_LEN) + '…';
      }
      const parts = val.split('\n');
      lines.push(cont + f.k + '：' + parts[0]);
      for (let i = 1; i < parts.length; i++) lines.push(cont + '  ' + parts[i]);
    }
    for (const ln of ((hang && hang[it.id]) || [])) lines.push(cont + ln);
    if (cat === '角色' && (isPlayerItem(it) || String(sub || defaultSub('角色')) === '人物')) {
      for (const ln of renderSecretLines(it, full, R, stat)) lines.push(cont + ln);
    }
    if (isGodMode() && isPlayerItem(it) && it.playerExt) {
      const extG = normPlayerExt(it.playerExt);
      const curByIdG = {}; for (const cu of extG.money.currencies) curByIdG[cu.id] = cu;
      const acctParts = extG.money.accounts.map((a) => {
        const cu = curByIdG[a.cur];
        return cu ? (a.name + ' ' + fmtMoney(cu, a.balance)) : '';
      }).filter(Boolean);
      if (acctParts.length) lines.push(cont + '金钱：' + acctParts.join('、'));
      const debtParts = extG.money.debts.map((d) => {
        const cu = curByIdG[d.cur];
        return cu ? ('欠' + creditorName(full, d) + ' ' + fmtMoney(cu, d.amount) + (d.note ? '（' + d.note + '）' : '')) : '';
      }).filter(Boolean);
      if (debtParts.length) lines.push(cont + '负债：' + debtParts.join('、'));
      const carryParts = extG.items.filter((x) => !x.loc).map((x) => x.name + (x.qty > 1 ? '×' + x.qty : ''));
      if (carryParts.length) lines.push(cont + '随身物品：' + carryParts.join('、'));
    }
    return lines;
  }

  /* 地理环境：按父子关系缩进输出（祖先链由 activeBase 补齐，所以命中节点一定能在场）。 */
  function renderGeoLines(c, full, R, hang, stat, lodOpts) {
    const items = (c.items || []).filter(isItemOn);
    const byId = {};
    for (const it of items) byId[it.id] = it;
    const children = {};
    const roots = [];
    for (const it of items) {
      const p = (it.parent && byId[it.parent] && it.parent !== it.id) ? it.parent : null;
      if (p) (children[p] = children[p] || []).push(it);
      else roots.push(it);
    }
    const out = [];
    const seen = {};
    const walk = (it, depth) => {
      if (seen[it.id]) return;
      seen[it.id] = 1;
      out.push(...itemRenderLines(it, '地理环境', '', full, R, hang, Math.min(depth, 6), stat, lodOpts));
      for (const ch of (children[it.id] || [])) walk(ch, depth + 1);
    };
    for (const r of roots) walk(r, 0);
    for (const it of items) if (!seen[it.id]) walk(it, 0);
    return out;
  }

  /* =====================================================================
   * 玩家（v5.0.0）：单玩家 = 隐藏「角色·人物」条目（id=player）+ playerExt
   * 需求 / 方案见 _docs/需求-玩家页.md、_docs/优化方案-玩家页.md
   * ===================================================================== */
  const PLAYER_ID = 'player';
  /* v5.0.0 修正：默认名存 ST 宏 `<user>` —— 注入前由 ST 的 substituteParams 换成当前用户角色名
   *（桌面编辑器没有 persona，也统一存宏；导入旧数据 / 旧默认「玩家」读取时迁移成宏）。 */
  const PLAYER_DEFAULT_NAME = '<user>';
  const PLAYER_LEGACY_NAME = '玩家';       // 初版默认名：迁移用 + AI 写 `~ 角色｜玩家｜…` 的兼容别名
  const PLAYER_FIELDS = [
    { k: '性别', t: 'line' }, { k: '年龄', t: 'line' }, { k: '生日', t: 'line' }, { k: '性格', t: 'line' }, { k: '种族', t: 'line' },
    { k: '外貌', t: 'text' }, { k: '衣装', t: 'text' }, { k: '技能', t: 'text' }, { k: '爱好', t: 'line' }, { k: '习惯', t: 'line' }, { k: '性癖', t: 'line' }, { k: '补充', t: 'text' },
    /* v6.3.0：补 性格 / 内心想法；内心想法仅上帝模式（用户不扮演该角色时）可写、注入、显示 */
    { k: '当前动作', t: 'text' }, { k: '内心想法', t: 'text' },
    /* v6.6.0：长期规划（作者锁定）/ 规划进展（副 API 记已发生；只注入在场） */
    { k: '长期规划', t: 'text' }, { k: '规划进展', t: 'text' },
  ];
  const PLAYER_AI_FIELDS = ['年龄', '生日', '性格', '种族', '外貌', '衣装', '技能', '爱好', '习惯', '性癖', '补充', '当前动作', '规划进展'];   // AI 可写；名称 / 性别 / 长期规划 禁改（上帝模式放开常规字段，见 weUpdV2Player）
  const ROLE_STATE_FIELDS = ['当前动作', '内心想法'];
  const STATE_FIELD_LIMIT = { '当前动作': 30, '内心想法': 30 };
  const PLAYER_INJECT_KEY = 'sjda_pinject';                                  // 全局开关（默认开；'0' 关）

  /* ---------- v6.3.0 叙事视角（玩法模式：玩家 / 观察 / 上帝）· 按聊天存 ----------
   * player   = 玩家做决定；AI 充分演活用户输入并在互动中自然写出日常动作/神态/简短应答（默认）
   * observer = AI 按性格与处境让玩家角色自主行动、发起对话与日常取舍，仅避免不可逆重大抉择
   * god      = 用户不扮演该角色：玩家条目按普通「角色·人物」渲染与写入，AI 自然演绎 */
  const PLAY_MODE_KEY = 'sjda_playmode';
  const PLAY_MODES = ['player', 'observer', 'god'];
  const PLAY_MODE_LABEL = { player: '玩家模式', observer: '观察模式', god: '上帝模式' };
  const playModeSlot = kvSlot(PLAY_MODE_KEY,
    () => 'player',
    (o) => (PLAY_MODES.indexOf(String(o)) >= 0 ? String(o) : 'player'),
    (v) => !v || v === 'player');
  function readPlayMode() { try { return playModeSlot.read(); } catch (e) { return 'player'; } }
  function writePlayMode(m) { playModeSlot.write(PLAY_MODES.indexOf(String(m)) >= 0 ? String(m) : 'player'); }
  function isGodMode() { return readPlayMode() === 'god'; }
  /* v6.10.0 自然因果（允许行动受阻）小开关：按聊天存（sjda_playcausal，默认开），仅玩家/观察模式生效 */
  const PLAY_CAUSAL_KEY = 'sjda_playcausal';
  function readPlayCausal() {
    try {
      const raw = meta()[PLAY_CAUSAL_KEY];
      if (raw === undefined || raw === null || raw === '') return true;
      const o = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (o === false || o === 'false' || o === 0) return false;
      return true;
    } catch (e) { return true; }
  }
  function writePlayCausal(on) {
    const m = meta();
    if (on) delete m[PLAY_CAUSAL_KEY];
    else m[PLAY_CAUSAL_KEY] = JSON.stringify(false);
    schedulePersist();
  }
  /* v6.22.0 交易标价与自动扣款开关：按聊天存（sjda_playtrade，默认开；玩 MVU 卡可关） */
  const PLAY_TRADE_KEY = 'sjda_playtrade';
  function readPlayTrade() {
    try {
      const raw = meta()[PLAY_TRADE_KEY];
      if (raw === undefined || raw === null || raw === '') return true;
      const o = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (o === false || o === 'false' || o === 0) return false;
      return true;
    } catch (e) { return true; }
  }
  function writePlayTrade(on) {
    const m = meta();
    if (on) delete m[PLAY_TRADE_KEY];
    else m[PLAY_TRADE_KEY] = JSON.stringify(false);
    schedulePersist();
  }
  function hasPlayerAccount(base) {
    const pl = playerOf(base);
    if (!pl || !isItemOn(pl)) return false;
    const accts = (((pl.playerExt || {}).money || {}).accounts) || [];
    return accts.length > 0;
  }
  function resolveDefaultAccount(mny, cur) {
    const accts = (mny && Array.isArray(mny.accounts)) ? mny.accounts : [];
    if (!accts.length) return null;
    const defId = String((mny && mny.defAcct) || '').trim();
    if (cur && cur.id) {
      if (defId) {
        const hit = accts.find((a) => a.id === defId && a.cur === cur.id);
        if (hit) return hit;
      }
      return accts.find((a) => a.cur === cur.id) || null;
    }
    if (defId) {
      const hit = accts.find((a) => a.id === defId);
      if (hit) return hit;
    }
    if (accts.length === 1) return accts[0];
    const baseId = String((mny && mny.base) || '').trim();
    if (baseId) {
      const bh = accts.find((a) => a.cur === baseId);
      if (bh) return bh;
    }
    return accts[0];
  }
  function isTradeRuleActive(base) {
    return !!(readPlayTrade() && playerInjectOn() && hasPlayerAccount(base));
  }

  function isPlayerItem(it) { return !!(it && it.player === true); }
  function isUserMacroName(s) {
    const t = String(s == null ? '' : s).trim();
    return /^<\s*user\s*>$/i.test(t) || /^\{\{\s*user\s*\}\}$/i.test(t);
  }
  /* 名称命中（v5.0.0 修）：普通条目按标题全等；玩家条目标题为 <user> 宏时，额外认
   * <user> / {{user}} / 当前 persona 名 / 「玩家」——AI 在 prompt 里看到的是替换后的真名，
   * 写 ~ 或 = 时可能写真名；玩家改成自定义名字后只认自定义名（防与同名 persona 冲突）。 */
  function titleHitsItem(it, target) {
    if (!it) return false;
    const t = String(target == null ? '' : target).trim();
    if (!t) return false;
    if (String(it.title || '').trim() === t) return true;
    if (!isPlayerItem(it)) return false;
    const own = String(it.title || '').trim();
    if (!isUserMacroName(own)) return false;
    if (isUserMacroName(t) || t === PLAYER_LEGACY_NAME) return true;
    try { const w = curPersona(); const pn = String((w && w.name) || '').trim(); if (pn && pn === t) return true; } catch (e) {}
    return false;
  }
  function playerOf(base) {
    for (const c of ((base && base.cats) || [])) {
      if (!c || c.name !== '角色') continue;
      for (const it of (c.items || [])) if (isPlayerItem(it)) return it;
    }
    return null;
  }
  function playerCatOf(base) { return ((base && base.cats) || []).find((c) => c && c.name === '角色') || null; }
  function emptyPlayerExt() { return { money: { base: '', currencies: [], accounts: [], debts: [] }, items: [] }; }
  function playerExtOf(it) {
    if (!it) return emptyPlayerExt();
    if (!it.playerExt || typeof it.playerExt !== 'object') it.playerExt = emptyPlayerExt();
    if (!it.playerExt.money || typeof it.playerExt.money !== 'object') it.playerExt.money = emptyPlayerExt().money;
    for (const k of ['currencies', 'accounts', 'debts']) if (!Array.isArray(it.playerExt.money[k])) it.playerExt.money[k] = [];
    if (!Array.isArray(it.playerExt.items)) it.playerExt.items = [];
    return it.playerExt;
  }
  /* 玩家扩展数据归一：非破坏 + 确定性兜底 id（不发随机 id，保重放同构）。 */
  function normPlayerExt(ext) {
    const src = (ext && typeof ext === 'object') ? ext : {};
    const msrc = (src.money && typeof src.money === 'object') ? src.money : {};
    const money = { base: '', currencies: [], accounts: [], debts: [] };
    const curIds = {};
    (Array.isArray(msrc.currencies) ? msrc.currencies : []).forEach((c0, ci) => {
      if (!c0 || typeof c0 !== 'object') return;
      const name = String(c0.name == null ? '' : c0.name).trim();
      if (!name) return;
      let id = String(c0.id || '').trim() || ('c' + (ci + 1));
      if (curIds[id]) id = id + '_' + ci;
      const units = [];
      (Array.isArray(c0.units) ? c0.units : []).forEach((u0) => {
        const u = (u0 && typeof u0 === 'object') ? u0 : { name: String(u0 == null ? '' : u0) };
        const un = String(u.name == null ? '' : u.name).trim();
        if (!un) return;
        const step = units.length === 0 ? 1 : Math.max(2, Math.floor(Number(u.step) || 10));
        units.push({ name: un, step: step });
      });
      if (!units.length) units.push({ name: '元', step: 1 });
      const rateN = Number(c0.rate);
      const cur = { id, name, symbol: String(c0.symbol == null ? '' : c0.symbol).trim(), units, rate: (Number.isFinite(rateN) && rateN > 0) ? rateN : 1 };
      curIds[id] = cur;
      money.currencies.push(cur);
    });
    money.base = String(msrc.base || '').trim();
    if (!curIds[money.base]) money.base = money.currencies.length ? money.currencies[0].id : '';
    if (curIds[money.base]) curIds[money.base].rate = 1;
    (Array.isArray(msrc.accounts) ? msrc.accounts : []).forEach((a0, ai) => {
      if (!a0 || typeof a0 !== 'object') return;
      const name = String(a0.name == null ? '' : a0.name).trim();
      if (!name) return;
      const cur = curIds[String(a0.cur || '')] ? String(a0.cur) : money.base;
      if (!cur) return;
      money.accounts.push({ id: String(a0.id || '').trim() || ('a' + (ai + 1)), name, cur, balance: Math.max(0, Math.floor(Number(a0.balance) || 0)) });
    });
    const rawDefAcct = String(msrc.defAcct || '').trim();
    if (rawDefAcct && money.accounts.some((a) => a.id === rawDefAcct)) money.defAcct = rawDefAcct;
    (Array.isArray(msrc.debts) ? msrc.debts : []).forEach((d0, di) => {
      if (!d0 || typeof d0 !== 'object') return;
      const cred = String(d0.creditor == null ? '' : d0.creditor).trim();
      const amt = Math.max(0, Math.floor(Number(d0.amount) || 0));
      if (!cred || amt <= 0) return;
      const cur = curIds[String(d0.cur || '')] ? String(d0.cur) : money.base;
      if (!cur) return;
      const one = { id: String(d0.id || '').trim() || ('d' + (di + 1)), creditor: cred, cur, amount: amt };
      const ref = String(d0.ref || '').trim(); if (ref) one.ref = ref;
      const note = String(d0.note == null ? '' : d0.note).trim(); if (note) one.note = note;
      money.debts.push(one);
    });
    const items = [];
    (Array.isArray(src.items) ? src.items : []).forEach((i0, ii) => {
      if (!i0 || typeof i0 !== 'object') return;
      const name = String(i0.name == null ? '' : i0.name).trim();
      if (!name) return;
      const one = { id: String(i0.id || '').trim() || ('pi' + (ii + 1)), name, qty: Math.max(1, Math.floor(Number(i0.qty) || 1)), loc: String(i0.loc == null ? '' : i0.loc).trim() };
      const note = String(i0.note == null ? '' : i0.note).trim(); if (note) one.note = note;
      const relic = String(i0.relic || '').trim(); if (relic) one.relic = relic;
      items.push(one);
    });
    return { money, items };
  }
  function normPlayerItem(it) {
    let title = String(stripRefs(it && it.title)).trim();
    if (!title || title === PLAYER_LEGACY_NAME) title = PLAYER_DEFAULT_NAME;   // 旧默认「玩家」→ <user> 宏
    const src = (it && it.fields && typeof it.fields === 'object') ? it.fields : {};
    const fields = {};
    for (const f of PLAYER_FIELDS) {
      let v = src[f.k];
      /* v5.3.0 状态页：旧字段「当前状态」读归一为「当前动作」 */
      if ((v == null || v === '') && f.k === '当前动作') v = src['当前状态'];
      if (v == null || v === '') continue;
      fields[f.k] = stripRefs(v);
    }
    const out = { id: PLAYER_ID, title, sub: '人物', player: true, fields, playerExt: normPlayerExt(it && it.playerExt) };
    if (it && Array.isArray(it.trigger) && it.trigger.length) {
      const tr = it.trigger.map((x) => String(x == null ? '' : x).trim()).filter(Boolean).slice(0, 12);
      if (tr.length) out.trigger = tr;
    }
    if (it && it.sticky != null && Number.isFinite(Number(it.sticky))) out.sticky = Math.max(0, Math.min(9, Math.floor(Number(it.sticky))));
    if (it && it.follow === true) out.follow = true;
    if (it && it.lock === true) out.lock = true;
    if (it && it.orgLock === true) out.orgLock = true;
    if (it && it.on === false) out.on = false;
    const pSecs = normSecrets(it && it.secrets, out.id);
    if (pSecs.length) out.secrets = pSecs;
    return out;
  }
  /* 首次打开玩家页且本聊天无玩家 → 建条目。名称固定写 <user> 宏，注入时由 ST 换成当前用户角色名。读路径绝不调用。 */
  function ensurePlayer(base) {
    const pl = playerOf(base);
    if (pl) return { ok: true, item: pl, created: false };
    const c = playerCatOf(base);
    if (!c) return { ok: false, why: '缺少角色分类' };
    const it = { id: PLAYER_ID, title: PLAYER_DEFAULT_NAME, sub: '人物', player: true, fields: {}, playerExt: emptyPlayerExt() };
    c.items = c.items || [];
    c.items.push(it);
    return { ok: true, item: it, created: true };
  }
  /* ---------- 金钱换算（最小单位整数运算） ---------- */
  function curOf(ext, id) { const c = ((ext && ext.money && ext.money.currencies) || []).find((x) => x.id === id); return c || null; }
  function curFactor(cur) {
    let f = 1;
    for (let i = 1; i < ((cur && cur.units) || []).length; i++) f *= (cur.units[i].step || 1);
    return f;
  }
  /* 十进制币种返回小数位数（各级进位均为 10 的幂）；否则 -1（按逐级单位名显示）。 */
  function curDecimals(cur) {
    let digits = 0;
    const us = (cur && cur.units) || [];
    for (let i = 1; i < us.length; i++) {
      const s = us[i].step || 1;
      const lg = Math.log10(s);
      if (Math.abs(lg - Math.round(lg)) > 1e-9) return -1;
      digits += Math.round(lg);
    }
    return digits;
  }
  function fmtMoney(cur, minor) {
    if (!cur) return String(minor);
    const m = Math.max(0, Math.floor(Number(minor) || 0));
    const dig = curDecimals(cur);
    if (dig >= 0) {
      const v = m / curFactor(cur);
      return (dig > 0 ? v.toFixed(dig) : String(Math.round(v))) + cur.units[0].name;
    }
    const parts = [];
    let rem = m;
    for (let i = 0; i < cur.units.length; i++) {
      const uf = curFactor({ units: cur.units.slice(i) });
      const q = Math.floor(rem / uf);
      rem -= q * uf;
      if (q) parts.push(q + cur.units[i].name);
    }
    return parts.length ? parts.join(' ') : '0' + cur.units[0].name;
  }
  /* 金额表达式 → 最小单位整数（失败 null）：`320`、`10,000元`、`12.5`、`3银西可`、`2金加隆 3银西可`。 */
  function parseMoneyExpr(cur, expr) {
    if (!cur) return null;
    let s = String(expr == null ? '' : expr).trim();
    if (!s) return null;
    s = s.replace(/(\d),(?=\d{3}(?!\d))/g, '$1').replace(/(\d),(?=\d{3}(?!\d))/g, '$1');
    s = s.replace(/[，,]/g, ' ').replace(/＋/g, '+').replace(/－/g, '-');
    if (/^[+-]/.test(s)) s = s.slice(1).trim();
    if (!s) return null;
    const f = curFactor(cur);
    const unitFactor = (idx) => { let x = 1; for (let i = idx + 1; i < cur.units.length; i++) x *= cur.units[i].step; return x; };
    let total = 0, any = false, pos = 0, m;
    const re = /(\d+(?:\.\d+)?)\s*([^\d\s+\-]+)?/g;
    while ((m = re.exec(s))) {
      if (s.slice(pos, m.index).trim()) return null;
      pos = re.lastIndex;
      const num = Number(m[1]);
      if (!Number.isFinite(num)) return null;
      const un = m[2] ? String(m[2]).trim() : '';
      if (un) {
        const idx = cur.units.findIndex((u) => u.name === un);
        if (idx < 0) return null;
        total += Math.round(num * unitFactor(idx));
      } else {
        if (!Number.isInteger(num) && curDecimals(cur) < 0) return null;
        total += Math.round(num * f);
      }
      any = true;
    }
    if (!any || s.slice(pos).trim()) return null;
    return total;
  }
  function parseSignedMoney(cur, expr) {
    const s = String(expr == null ? '' : expr).trim().replace(/＋/g, '+').replace(/－/g, '-');
    const m = s.match(/^([+-])?\s*(.+)$/);
    if (!m) return null;
    const minor = parseMoneyExpr(cur, m[2]);
    if (minor == null) return null;
    return { sign: (m[1] === '-') ? -1 : 1, minor };
  }
  /* 按表达式里的单位名推断币种（用于 `$ 负债｜债主｜+500元` 这类没写币种的写法）。 */
  function currencyForExpr(money, expr) {
    const s = String(expr || '').replace(/＋/g, '+').replace(/－/g, '-').replace(/^[+-]\s*/, '');
    const names = (s.match(/[^\d\s+\-.,，]+/g) || []).map((x) => x.trim()).filter(Boolean);
    const curs = (money && money.currencies) || [];
    for (const c of curs) for (const u of (c.units || [])) if (names.indexOf(u.name) >= 0) return c;
    if (!names.length && curs.length === 1) return curs[0];
    return null;
  }
  /* 币种 token → 币种对象（v5.2.0 优化 3：新建账户用）：认币种名 / 符号 / 任一单位名（如 人民币 / 元 / 金加隆），
   * 容忍「人民币（元/角/分）」这种带括号说明的写法。 */
  function curByToken(money, token) {
    const raw = String(token == null ? '' : token).trim().replace(/^(?:币种|货币)\s*[:：]\s*/, '');
    if (!raw) return null;
    const cands = [raw];
    const t2 = raw.replace(/[（(].*$/, '').trim();
    if (t2 && t2 !== raw) cands.push(t2);
    const curs = (money && money.currencies) || [];
    for (const t of cands) {
      const hit = curs.find((c) => String(c.name || '').trim() === t || (String(c.symbol || '').trim() && String(c.symbol || '').trim() === t));
      if (hit) return hit;
      for (const c of curs) if ((c.units || []).some((u) => String(u.name || '').trim() === t)) return c;
    }
    return null;
  }
  function toBaseMinor(cur, baseCur, minor) {
    if (!cur || !baseCur) return 0;
    if (cur.id === baseCur.id) return Math.floor(Number(minor) || 0);
    const f = curFactor(cur), bf = curFactor(baseCur);
    const rate = Number(cur.rate) > 0 ? Number(cur.rate) : 1;
    return Math.round((Math.floor(Number(minor) || 0)) / f * rate * bf);
  }
  function totalInBase(mny, baseCur, which) {
    let t = 0;
    const curs = (mny && mny.currencies) || [];
    if (which === 'accounts') for (const a of ((mny && mny.accounts) || [])) t += toBaseMinor(curs.find((x) => x.id === a.cur), baseCur, a.balance);
    else for (const d of ((mny && mny.debts) || [])) t += toBaseMinor(curs.find((x) => x.id === d.cur), baseCur, d.amount);
    return t;
  }
  function creditorName(base, d) {
    if (d && d.ref) { const loc = findItemById(base, d.ref); if (loc && loc.item && String(loc.item.title || '').trim()) return String(loc.item.title).trim(); }
    return (d && d.creditor) || '';
  }
  /* 债主名 → 唯一对应的 角色·人物 / 势力组织 条目（`$ 负债` 新建或累加时自动挂 ref，改条目名时负债里的债主名跟着变；不唯一不挂）。 */
  function findCreditorRef(base, name) {
    const nm = String(name == null ? '' : name).trim();
    if (!nm) return null;
    const hits = [];
    for (const cn of ['角色', '势力组织']) {
      const c = (base.cats || []).find((x) => x.name === cn);
      for (const it of ((c && c.items) || [])) {
        if (!it || it.rel || isPlayerItem(it)) continue;
        if (String(it.title || '').trim() === nm) hits.push(it);
      }
    }
    return hits.length === 1 ? hits[0] : null;
  }
  /* 改条目名时：触发词里与旧标题完全相同的词跟着换成新标题（地理默认触发词=标题 同理；别名可手动保留）。 */
  function followTriggerRename(item, oldTitle, newTitle) {
    const oldT = String(oldTitle == null ? '' : oldTitle).trim();
    const newT = String(newTitle == null ? '' : newTitle).trim();
    if (!item || !oldT || !newT || oldT === newT) return;
    if (!Array.isArray(item.trigger) || !item.trigger.length) return;
    let hit = false;
    const out = [];
    for (const x of item.trigger) {
      const nx = (String(x).trim() === oldT) ? (hit = true, newT) : x;
      if (out.indexOf(nx) < 0) out.push(nx);
    }
    if (hit) item.trigger = out;
  }
  function playerInjectOn() {
    try { const gs = globalStore(); if (!gs) return true; return String(gs.get(PLAYER_INJECT_KEY)) !== '0'; } catch (e) { return true; }
  }
  /* 常驻 `【玩家】` 块（放在 <world_auto> 最前；无玩家 / 开关关 → ''）。
   * withHowto=false（副 API 接管模式给主 AI 的注入）：去掉尾行「【玩家维护】…」——
   * 主 AI 只写正文，维护语法只给管理员看（mgrUserPrompt 走默认 true）。 */
  function playerBlockText(full, withHowto, keepInGod, relCtx, stat) {
    if (!full || !playerInjectOn()) return '';
    if (isGodMode() && !keepInGod) return '';      // v6.3.0 上帝模式：玩家条目按普通角色渲染，不再走【玩家】块
    const pl = playerOf(full);
    if (!pl || !isItemOn(pl)) return '';
    const R = relCtx || relIndex(full);
    const F = pl.fields || {};
    const title = String(pl.title || '').trim() || PLAYER_DEFAULT_NAME;
    const lines = [];
    const headBits = [];
    for (const k of ['性别', '年龄', '种族']) { const v = String(F[k] || '').trim(); if (v) headBits.push(v); }
    lines.push(title + (headBits.length ? '（' + headBits.join('·') + '）' : '') + '｜玩家');
    const pushF = (k) => {
      const v = String(F[k] == null ? '' : F[k]).replace(/\s+$/, '');
      if (!v.trim()) return;
      const ps = v.replace(/\r\n?/g, '\n').split('\n');
      lines.push(k + '：' + ps[0]);
      for (let i = 1; i < ps.length; i++) lines.push('　' + ps[i]);
    };
    pushF('生日'); pushF('性格'); pushF('外貌'); pushF('衣装'); pushF('技能'); pushF('爱好'); pushF('习惯'); pushF('性癖'); pushF('补充'); pushF('当前动作');
    const withLabel = (x) => x.name + (x.label ? '（' + x.label + '）' : '');
    const aff = (R.affilBy[pl.id] || []).map(withLabel).join('、');
    if (aff) lines.push('所属：' + aff);
    const pets = (R.petsOf[pl.id] || []).map((x) => x.name).join('、');
    if (pets) lines.push('宠物：' + pets);
    const rels = [], at = {};
    for (const e of (R.role || [])) {
      let otherId = '', otherNm = '', role = '';
      if (e.a === pl.id) { otherId = e.b; otherNm = e.nb; role = e.ba || ''; }
      else if (e.b === pl.id) { otherId = e.a; otherNm = e.na; role = e.ab || ''; }
      else continue;
      if (at[otherId] == null) { at[otherId] = rels.length; rels.push({ nm: otherNm, roles: [] }); }
      if (role && rels[at[otherId]].roles.indexOf(role) < 0) rels[at[otherId]].roles.push(role);
    }
    if (rels.length) lines.push('关系：' + rels.map((x) => x.nm + (x.roles.length ? '（' + x.roles.join('、') + '）' : '')).join('、'));
    const addr = R.addrBy[pl.id];
    if (addr) lines.push('常住地址：' + (R.nameMap[addr.id] || addr.name || ''));
    const ext = normPlayerExt(pl.playerExt);
    const mny = ext.money;
    const curById = {}; for (const c of mny.currencies) curById[c.id] = c;
    const baseCur = curById[mny.base] || mny.currencies[0] || null;
    if (mny.accounts.length) {
      const parts = mny.accounts.map((a) => { const c = curById[a.cur]; return a.name + ' ' + (c ? fmtMoney(c, a.balance) : a.balance); });
      let line = '金钱：' + parts.join('、');
      if (baseCur && (mny.currencies.length > 1 || mny.accounts.length > 1)) line += '（资产合计 ' + fmtMoney(baseCur, totalInBase(mny, baseCur, 'accounts')) + '）';
      lines.push(line);
    }
    if (mny.debts.length) {
      const parts = mny.debts.map((d) => { const c = curById[d.cur]; return creditorName(full, d) + ' ' + (c ? fmtMoney(c, d.amount) : d.amount) + (d.note ? '（' + d.note + '）' : ''); });
      let line = '负债：' + parts.join('、');
      if (baseCur && mny.currencies.length > 1) line += '（负债合计 ' + fmtMoney(baseCur, totalInBase(mny, baseCur, 'debts')) + '）';
      lines.push(line);
    }
    const eq = ext.items.filter((x) => !x.loc);
    const oth = ext.items.filter((x) => x.loc);
    const fmtIt = (x) => x.name + (x.qty > 1 ? '×' + x.qty : '');
    if (eq.length) lines.push('物品：' + eq.map(fmtIt).join('、'));
    if (oth.length) lines.push('其他物品：' + oth.map((x) => fmtIt(x) + '（' + x.loc + '）').join('、'));
    for (const ln of renderSecretLines(pl, full, R, stat)) lines.push(ln);
    if (withHowto !== false) {
      lines.push('【玩家维护】改年龄/性格/种族/外貌/衣装/技能/爱好/习惯/性癖/补充/当前动作：~ 角色｜' + title + '｜字段:值（当前动作写此刻正在做的事 / 处境）；金钱：$ 金钱｜账户｜±金额；新建账户 $ 金钱｜+账户｜币种｜余额:金额（可省=0）；改名 $ 金钱｜~账户｜改名:新名；删除 $ 金钱｜-账户｜转入:另一同币种账户（余额不为 0 必须转入，不能虚空删）；负债：$ 负债｜债主｜±金额（须正文写明借贷）；物品：$ 物品｜+名｜随身｜数量:1（- 减 / ~ 改）；名称/性别不可改。');
    }
    return '【玩家】\n' + lines.join('\n');
  }
  /* 注入正文（核心）：【玩家】块置顶 + 设定正文（预览 / 统计 / 真正注入共用）。
   * withHowto=false：不带【玩家维护】尾行（副模式主 AI 注入用；管理员上下文保持 true）。 */
  function coreText(base, full, withHowto, withStory, keepPlayerInGod, opts) {
    const fb = full || base;
    const rctx = renderCtx(fb);                    // v6.5.0：relIndex 只建一次（玩家块 / 正文共用）
    const renderAt = (level) => {
      const stat = { secrets: 0 };
      const ptext = playerBlockText(fb, withHowto, keepPlayerInGod, rctx.rel, stat);
      /* v6.0.0 P4：注入布局 <world_auto> 内顺序 = 【玩家】 → 【当前场景】 → 【剧情纪事】 → 8 类条目。
       * withStory=false（管理员上下文）：场景 / 事件另用独立小节给出，不混进「设定正文」。 */
      const stext = (withStory === false) ? '' : storyInjectText(fb);
      const lodOpts = (level > 0 && opts) ? { level, protectedIds: opts.protectedIds } : null;
      const body = renderText(base, rctx, stat, lodOpts);
      const parts = [ptext, stext, body].filter(Boolean);
      if (stat.secrets > 0) parts.push(INFO_BOUNDARY_LINE);
      return parts.join('\n\n');
    };
    const fullOut = renderAt(0);
    const budget = (opts && Number(opts.budget) > 0) ? Number(opts.budget) : 0;
    if (!budget || fullOut.length <= budget) {
      if (opts && opts.statOut) {
        opts.statOut.level = 0; opts.statOut.rawLen = fullOut.length; opts.statOut.finalLen = fullOut.length; opts.statOut.saved = 0;
      }
      return fullOut;
    }
    const out1 = renderAt(1);
    let finalOut = out1.length <= fullOut.length ? out1 : fullOut;
    let usedLevel = out1.length < fullOut.length ? 1 : 0;
    if (finalOut.length > budget) {
      const out2 = renderAt(2);
      if (out2.length < finalOut.length) {
        finalOut = out2;
        usedLevel = 2;
      }
    }
    if (opts && opts.statOut) {
      opts.statOut.level = usedLevel;
      opts.statOut.rawLen = fullOut.length;
      opts.statOut.finalLen = finalOut.length;
      opts.statOut.saved = Math.max(0, fullOut.length - finalOut.length);
    }
    return finalOut;
  }

  /* 注入正文（v2）：按 CAT_DEFS 顺序；有二级的按「分类 · 二级」分组；每条必带标题名。 */
  function renderText(base, ctx, stat, lodOpts) {
    const full = (ctx && ctx.full) || base;
    const R = (ctx && ctx.rel) || relIndex(full);
    if (!R.nameMap) {
      R.nameMap = {};
      for (const c of (full.cats || [])) {
        if (c.name === REL_CAT_NAME) continue;
        for (const it of (c.items || [])) if (it && it.id) R.nameMap[it.id] = String(it.title || '').trim() || '（未命名条目）';
      }
    }
    const hang = relHangLines(base, full, R);
    const blocks = [];
    /* v6.3.0 上帝模式：玩家条目当普通角色渲染（仍受「注入玩家状态」总开关约束） */
    const godPlayer = isGodMode() && playerInjectOn();
    for (const def of CAT_DEFS) {
      const c = (base.cats || []).find((x) => x.name === def.name);
      if (!c || !c.items || !c.items.length) continue;
      if (def.tree) {
        const lines = renderGeoLines(c, full, R, hang, stat, lodOpts);
        if (lines.length) blocks.push('【' + def.name + '】\n' + lines.join('\n'));
        continue;
      }
      if (def.subs) {
        for (const sub of def.subs) {
          const lines = [];
          for (const it of c.items) {
            if (isPlayerItem(it) && !godPlayer) continue;          // 玩家单独走【玩家】块（上帝模式改为普通条目渲染）
            const isub = String(it.sub || def.defaultSub || def.subs[0]);
            if (isub !== sub) continue;
            lines.push(...itemRenderLines(it, def.name, sub, full, R, hang, 0, stat, lodOpts));
          }
          if (lines.length) blocks.push('【' + def.name + ' · ' + sub + '】\n' + lines.join('\n'));
        }
        continue;
      }
      const lines = [];
      for (const it of c.items) { if (isPlayerItem(it) && !godPlayer) continue; lines.push(...itemRenderLines(it, def.name, '', full, R, hang, 0, stat, lodOpts)); }
      if (lines.length) blocks.push('【' + def.name + '】\n' + lines.join('\n'));
    }
    return blocks.join('\n\n');
  }

