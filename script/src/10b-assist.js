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
  const ASSIST_PERM_META = {
    read:   { label: '仅讨论',   hint: '只问答与构思，硬拦截全部写入提案' },
    create: { label: '设定创作', hint: '仅允许新增条目 / 关系 / 设定方向，不改旧设定' },
    edit:   { label: '设定编辑', hint: '可新建、修改、删关系、标达成（硬拦删条目/禁整/锁定/剧情/账目）' },
  };

  function assistNormPerm(p) {
    return ASSIST_PERMS.indexOf(p) >= 0 ? p : 'create';
  }
  function assistNormChat(o) {
    const src = (o && typeof o === 'object') ? o : {};
    const perm = assistNormPerm(src.perm);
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
    return { v: 1, perm, msgs };
  }
  const assistChatSlot = kvSlot(
    ASSIST_CHAT_KEY,
    () => ({ v: 1, perm: 'create', msgs: [] }),
    (o) => assistNormChat(o),
    (o) => !o || ((o.perm == null || o.perm === 'create') && (!Array.isArray(o.msgs) || o.msgs.length === 0))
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
  let assistChecks = {};        // { [proposalId]: { w: { [idx]: bool }, d: { [idx]: bool } } }
  let assistEntryCtx = '';      // 'dir' | ''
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
  function assistBaseSig(base) {
    const s = String(weStable(normBase(base)) || '');
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
    return s.length + ':' + h.toString(36);
  }
  function assistStateSig(base, goals) {
    const gStr = JSON.stringify(normGoals(goals || { v: 4, list: [] }));
    let gh = 5381;
    for (let i = 0; i < gStr.length; i++) gh = ((gh << 5) + gh + gStr.charCodeAt(i)) >>> 0;
    return assistBaseSig(base) + '|g' + gStr.length + ':' + gh.toString(36);
  }
  function assistSetPerm(perm) {
    const nextPerm = assistNormPerm(perm);
    const ch = assistReadChat();
    ch.perm = nextPerm;
    assistWriteChat(ch);
    try { paintAssistSheet(); } catch (e) {}
    return nextPerm;
  }
  function assistClear() {
    if (assistBusy) assistStop();
    assistChecks = {};
    assistLastErr = '';
    assistWriteSnap(null);
    const ch = assistReadChat();
    assistWriteChat({ v: 1, perm: ch.perm, msgs: [] });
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
        ? '【当前权限：设定创作（create）】需要给出可落盘提案时，输出 <world_edit>（仅限 `+` 新增条目、`=` 新增关系 与 `%` 新增/合并人物或玩家秘密）和/或 <dir_edit>（仅限 `+ 方向｜...`）。严禁输出 `~`、`-`、`- =`、`$`、`@`。尽量一次配套齐全：关联地理/势力/人物/器物/历史 + 相互 `=` 关系 + 精简触发词。'
        : '【当前权限：设定编辑（edit）】需要给出可落盘提案时，可输出 <world_edit>（`+` / `~` / `=` / `- =` / `%`）和/或 <dir_edit>（`+ 方向｜...` / `! 方向｜关键字`）。严禁输出 `-` 删条目、`$`、`@`，不得修改已锁定/禁整条目，不得删除秘密，不得修改玩家的名称/性别/触发词。');
    const catsInfo = assistCatsInfoText();
    return [
      '你是「世界基底（自动）」的设定共创助手。你只帮助作者讨论设定、成套构思世界观与整理「待审核变更单」；所有变更都会由作者人工勾选审单后再落盘。',
      permRule,
      '【输出协议】',
      '- 先用简短自然的中文解释你的思路或提案摘要；',
      '- 只有当用户明确要求创建/修改/整理成变更单时，才在回复末尾输出 <world_edit>…</world_edit> 和/或 <dir_edit>…</dir_edit>；纯讨论不要硬吐区块；',
      '- <world_edit> 每行一条（与插件协议一致），最多 ' + ASSIST_MAX_OPS + ' 行：',
      '  + 分类｜标题｜字段:值｜…（新建）；~ 分类｜标题｜字段:值（局部修改）；= 甲｜乙｜关系类型（或 甲称:X｜乙称:Y）；- = 甲｜乙｜关系类型（解除关系）',
      '  % 角色名｜秘密内容｜知晓:人1,人2（追加知晓人用 知晓+:人名；仅人物与玩家，禁删）',
      '  控制项：二级:… / 上级:…（仅地理） / 触发:词1,词2 / 粘性:数字 / 跟随:是 / 停用:是（严禁写 锁定 / 长期规划 / - / $ / @）',
      '  8 种固定关系：角色关系(人-人,甲称/乙称) / 常住地址(人→地) / 归属(器物→人) / 隶属(人→势力,甲称) / 势力关系(势力-势力,甲称/乙称) / 位置(势力→地,甲称可选) / 主人(动物→人) / 关联(历史→目标)',
      '  示例：\n  + 势力组织｜青云宗｜类型:宗门帮派｜介绍:隐世剑派｜触发:青云宗\n  = 青云宗｜云顶峰｜位置｜甲称:山门',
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
    if (cat) {
      const origCat = cat;
      const rc = weResolveCat(origCat);
      if (rc && rc.cat) { cat = rc.cat; if (!sub && weCatExplicitSub(origCat) && rc.sub) sub = rc.sub; }
      else if (!catDef(cat) && CAT_ALIAS[cat]) cat = CAT_ALIAS[cat][0];
    }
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
      if (sym !== '+' && sym !== '%' && !(sym === '=' && !op.del)) {
        return '当前处于「设定创作」模式，仅允许新增条目与关系，已拦截修改/删除';
      }
    }
    if (sym === '%') {
      if (isCatOff('角色')) return '分类「角色」已停用，助手不能写入秘密';
      const p0 = op.parts || [];
      const nm = String(p0[0] || '').trim();
      if (!nm) return '秘密行缺少角色名';
      const pl = playerOf(base);
      let target = (pl && titleHitsItem(pl, nm)) ? pl : null;
      if (!target) {
        const loc = weLocateItem(base, '角色', nm, '');
        if (loc && loc.ok && loc.item) target = loc.item;
      }
      if (target) {
        if (!isPlayerItem(target) && String(target.sub || defaultSub('角色')) !== '人物') {
          return '「' + String(target.title || nm) + '」是动物，不支持秘密';
        }
        if (target.lock === true) {
          return '「' + String(target.title || nm) + '」已锁定，助手不改它';
        }
      }
      return '';
    }
    if (sym === '+') {
      const p0 = op.parts || [];
      const rc = weResolveCat(p0[0]);
      const c = (rc && rc.cat) ? rc.cat : '';
      const sub = (rc && weCatExplicitSub(p0[0])) ? rc.sub : '';
      const t = String(p0[1] || '').trim();
      if (c && isCatOff(c)) return '分类「' + c + '」已停用，助手不向已停用分类新增条目';
      const lockWhy = mgrOrgLockBlock(base, op);
      if (lockWhy) return lockWhy;
      for (const seg of (p0.slice(2) || [])) {
        const kv = weKV(seg);
        if (kv && kv.k.replace(/\s+/g, '') === '锁定') return '助手不能写入「锁定」控制项';
      }
      if (c && t) {
        let hit = null;
        const loc = weLocateItem(base, c, t, sub);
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
            for (const seg of (p0.slice(2) || [])) {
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
        const p0 = op.parts || [];
        const rc = weResolveCat(p0[0]);
        const c = (rc && rc.cat) ? rc.cat : '';
        const sub = (rc && weCatExplicitSub(p0[0])) ? rc.sub : '';
        const t = String(p0[1] || '').trim();
        if (c && isCatOff(c)) return '分类「' + c + '」已停用，助手不修改已停用分类条目';
        for (const seg of (p0.slice(2) || [])) {
          const kv = weKV(seg);
          if (kv && kv.k.replace(/\s+/g, '') === '锁定') return '助手不能写入「锁定」控制项';
        }
        if (c && t) {
          const loc = weLocateItem(base, c, t, sub);
          if (loc && loc.ok && loc.item) {
            if (loc.item.lock === true) return '「' + String(loc.item.title || t) + '」已锁定，助手不改它';
            if (isPlayerItem(loc.item)) {
              for (const seg of (p0.slice(2) || [])) {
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
    if (op.sym === '+' && op.cat) {
      const rc = weResolveCat(op.cat);
      const cName = (rc && rc.cat) ? rc.cat : op.cat;
      if (isCatOff(cName)) return '分类「' + cName + '」已停用，已拦截新增方向';
    }
    return '';
  }
  function assistParseReply(raw, perm, base) {
    const cleaned = assistStripThink(raw);
    const weMatches = [];
    const deMatches = [];
    let text = cleaned.replace(/<world_edit>([\s\S]*?)<\/world_edit>/gi, (_, b) => {
      weMatches.push(String(b || ''));
      return '';
    });
    text = text.replace(/<dir_edit>([\s\S]*?)<\/dir_edit>/gi, (_, b) => {
      deMatches.push(String(b || ''));
      return '';
    });
    text = text.replace(/\n{3,}/g, '\n\n').trim();
    const worldLines = [];
    const blocked = [];
    const dirOps = [];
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
    const hasProposal = worldLines.length > 0 || dirOps.length > 0 || blocked.length > 0;
    const proposal = hasProposal ? {
      id: assistNewId('ap'),
      perm,
      baseSig: assistBaseSig(base),
      worldLines,
      dirOps,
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
    if (!proposal) return { w: {}, d: {} };
    if (!assistChecks[proposal.id]) {
      const w = {}, d = {};
      (proposal.worldLines || []).forEach((_, i) => { w[i] = true; });
      (proposal.dirOps || []).forEach((_, i) => { d[i] = true; });
      assistChecks[proposal.id] = { w, d };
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
  function assistPreviewProposal(proposal, checks, base, goals) {
    const baseNow = normBase(base);
    const work = normBase(JSON.parse(JSON.stringify(baseNow)));
    const perm = assistNormPerm(proposal && proposal.perm);
    const chk = checks || assistGetChecks(proposal);
    const curSig = assistBaseSig(baseNow);
    const curRaw = weStable(baseNow);
    const stale = !!(proposal && proposal.baseSig && proposal.baseSig !== curSig && proposal.baseSig !== curRaw);
    const worldItems = [];
    const batchOps = [];
    const batchIdxMap = [];
    (proposal.worldLines || []).forEach((raw, idx) => {
      const checked = chk.w[idx] !== false;
      const op = weParseLine(raw);
      const filterWhy = assistFilterWorldOp(op, perm, baseNow);
      const item = { idx, raw, checked, ok: true, skipWhy: '', label: raw };
      if (!checked) {
        item.ok = false;
        item.skipWhy = '未勾选';
      } else if (filterWhy) {
        item.ok = false;
        item.skipWhy = filterWhy;
      } else if (op) {
        op.idx = idx;
        batchOps.push(op);
        batchIdxMap.push(idx);
      } else {
        item.ok = false;
        item.skipWhy = '无法解析';
      }
      worldItems.push(item);
    });
    if (batchOps.length) {
      const rAll = weApply(batchOps, {
        allowAdd: true, manual: true, base: work, dry: true, noFx: true, silent: true,
        maxOps: ASSIST_MAX_OPS, maxNew: ASSIST_MAX_OPS,
      });
      const doneByRaw = {};
      for (const d0 of (rAll.done || [])) {
        if (!doneByRaw[d0.raw]) doneByRaw[d0.raw] = [];
        doneByRaw[d0.raw].push(d0);
      }
      const skipByRaw = {};
      for (const s0 of (rAll.skip || [])) {
        if (!skipByRaw[s0.raw]) skipByRaw[s0.raw] = [];
        skipByRaw[s0.raw].push(s0);
      }
      for (const idx of batchIdxMap) {
        const item = worldItems[idx];
        const dList = doneByRaw[item.raw];
        if (dList && dList.length) {
          const d0 = dList.shift();
          const fmt = weFormatOpLabel(item.raw, d0.title, d0.updated);
          item.label = fmt.brief || item.raw;
          item.body = fmt.body || '';
        } else {
          const sList = skipByRaw[item.raw];
          const s0 = sList && sList.length ? sList.shift() : null;
          item.ok = false;
          item.skipWhy = (s0 && s0.why) || '无改动或前置条目未勾选';
        }
      }
    }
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
    const worldChanged = weStable(baseNow) !== weStable(work);
    return {
      stale,
      work,
      nextGoals: dirRes.nextGoals,
      diff,
      worldItems,
      dirItems,
      worldChanged,
      dirChanged: dirRes.changed,
      canApply: (worldChanged || dirRes.changed) && !proposal.applied,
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
    if (opts.expectedRaw) {
      const curStateSig = assistStateSig(baseNow, goalsNow);
      const curSig = assistBaseSig(baseNow);
      const curRaw = weStable(baseNow);
      if (opts.expectedRaw !== curStateSig && opts.expectedRaw !== curSig && opts.expectedRaw !== curRaw) {
        toast('warning', '设定库刚发生变化，请重新确认变更单后再应用。');
        try { paintAssistSheet(); } catch (e) {}
        return { ok: false, why: 'stale' };
      }
    }
    const checks = opts.checks || assistGetChecks(proposal);
    const prev = assistPreviewProposal(proposal, checks, baseNow, goalsNow);
    if (!prev.worldChanged && !prev.dirChanged) {
      toast('info', '当前勾选的条目没有可应用的变更。');
      return { ok: false, why: 'no_changes' };
    }
    const worldDoneN = prev.worldItems.filter((x) => x.checked && x.ok).length;
    const dirDoneN = prev.dirItems.filter((x) => x.checked && x.ok).length;
    const summary = [
      worldDoneN ? ('设定 ' + worldDoneN + ' 项') : '',
      dirDoneN ? ('方向 ' + dirDoneN + ' 项') : '',
    ].filter(Boolean).join(' · ') || '无变更';
    assistWriteSnap({
      proposalId: proposal.id,
      base: JSON.parse(JSON.stringify(baseNow)),
      goals: JSON.parse(JSON.stringify(goalsNow)),
      worldChanged: !!prev.worldChanged,
      dirChanged: !!prev.dirChanged,
      afterSig: assistBaseSig(prev.worldChanged ? prev.work : baseNow),
      at: Date.now(),
      summary,
    });
    if (prev.worldChanged) {
      writeBase(prev.work);
    }
    if (prev.dirChanged) {
      writeGoals(prev.nextGoals);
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
    return { ok: true, summary, worldChanged: prev.worldChanged, dirChanged: prev.dirChanged };
  }
  function assistUndoLast(proposalId) {
    const snap = assistReadSnap();
    if (!snap) { toast('info', '没有可撤销的助手应用记录。'); return { ok: false, why: 'no_snap' }; }
    if (proposalId && snap.proposalId !== proposalId) {
      toast('warning', '只能撤销最近一次助手应用。');
      return { ok: false, why: 'mismatch' };
    }
    const restoreBase = snap.worldChanged !== false;
    if (restoreBase && snap.afterSig && assistBaseSig(normBase(readBase())) !== snap.afterSig) {
      const ok = !hostWin().confirm || hostWin().confirm('撤销助手应用后发现设定库有新的修改，仍要还原吗？');
      if (!ok) return { ok: false, why: 'cancelled' };
    }
    if (restoreBase) writeBase(normBase(snap.base));
    if (snap.dirChanged !== false) writeGoals(normGoals(snap.goals));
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
    toast('success', '已撤销助手应用：' + (snap.summary || '设定与设定方向已还原'));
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
    const metaRef0 = meta();
    const ch = assistReadChat();
    const perm = opts.forceCreate ? 'create' : (opts.perm ? assistNormPerm(opts.perm) : ch.perm);
    const displayTxt = opts.displayText ? String(opts.displayText).trim() : msgText;
    ch.perm = perm;
    const baseNow = normBase(readBase());
    const goalsNow = readGoals();
    const turnMsgs = ch.msgs.slice(-20).map((m) => {
      let c = m.content || '';
      if (m.role === 'assistant' && m.proposal) {
        const p = m.proposal;
        const wN = (p.worldLines || []).length;
        const dN = (p.dirOps || []).length;
        const stateTxt = p.applied ? ('已应用：' + (p.appliedSummary || '')) : (p.undone ? '已撤销' : '待审核');
        c += '\n[提案摘要：设定 ' + wN + ' 条 · 方向 ' + dN + ' 条 · ' + stateTxt + ']';
      }
      return { role: m.role, content: c };
    }).concat([{ role: 'user', content: msgText }]);
    const sys = assistSystemPrompt(perm, baseNow, goalsNow, turnMsgs);

    assistBusy = true;
    assistLastErr = '';
    const ctrl = (typeof AbortController === 'function') ? new AbortController() : null;
    assistAbortCtrl = ctrl;
    const userMsgId = assistNewId('am');
    ch.msgs.push({ id: userMsgId, role: 'user', content: displayTxt, at: Date.now() });
    assistWriteChat(ch);
    assistDraftInput = '';
    try { paintAssistSheet(); } catch (e) {}

    const rollbackUserMsg = () => {
      if (!mgrSameChat(chatKey0, metaRef0)) return;
      const chErr = assistReadChat();
      const idxU = chErr.msgs.findIndex((m) => m && m.id === userMsgId);
      if (idxU >= 0) {
        chErr.msgs.splice(idxU, 1);
        assistWriteChat(chErr);
      }
      if (!assistDraftInput && !opts.displayText) assistDraftInput = msgText;
    };

    try {
      const rawTxt = await orgCallModel(sys, msgText, {
        messages: turnMsgs,
        ...(ctrl ? { signal: ctrl.signal } : {}),
      });
      if (!mgrSameChat(chatKey0, metaRef0)) return { ok: false, why: 'chat_changed' };
      if (ctrl && ctrl.signal.aborted) {
        rollbackUserMsg();
        return { ok: false, why: 'aborted' };
      }
      const parsed = assistParseReply(rawTxt, perm, normBase(readBase()));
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
      rollbackUserMsg();
      if (e && e.name === 'AbortError') {
        if (assistAbortCtrl === ctrl) assistLastErr = '已停止生成';
        return { ok: false, why: 'aborted' };
      }
      const errMsg = String((e && e.message) || e).slice(0, 180);
      if (assistAbortCtrl === ctrl) {
        assistLastErr = errMsg;
        toast('warning', '助手调用失败：' + errMsg);
      }
      return { ok: false, why: errMsg };
    } finally {
      if (assistAbortCtrl === ctrl) {
        assistAbortCtrl = null;
        assistBusy = false;
      }
      try { paintAssistSheet(); } catch (e) {}
    }
  }

  /* ---- 抽屉 UI ---- */
  function assistProposalCardHtml(proposal, snap) {
    const baseNow = normBase(readBase());
    const goalsNow = readGoals();
    const checks = assistGetChecks(proposal);
    const prev = proposal.applied
      ? {
          stale: false,
          worldItems: (proposal.worldLines || []).map((raw, idx) => ({ idx, raw, checked: checks.w[idx] !== false, ok: true, skipWhy: '', label: raw })),
          dirItems: (proposal.dirOps || []).map((op, idx) => ({ idx, op, checked: checks.d[idx] !== false, ok: true, skipWhy: '' })),
          diff: null,
          canApply: false,
        }
      : assistPreviewProposal(proposal, checks, baseNow, goalsNow);
    const canUndo = !!(snap && snap.proposalId === proposal.id);
    const pid = esc(proposal.id);
    const headState = proposal.applied
      ? ('已应用（' + esc(proposal.appliedSummary || '') + '）')
      : (proposal.undone ? '已撤销（可重新勾选应用）' : ('待审核变更单 · ' + esc((ASSIST_PERM_META[proposal.perm] || {}).label || proposal.perm)));
    let h = '<div class="sjda-assistcard' + (proposal.applied ? ' is-applied' : '') + '" data-sjda-assistcard="' + pid + '">';
    h += '<div class="sjda-assistcard-h"><b>' + headState + '</b>';
    if (!proposal.applied && ((proposal.worldLines && proposal.worldLines.length) || (proposal.dirOps && proposal.dirOps.length))) {
      h += '<span class="sjda-grow"></span>'
        + '<button class="sjda-mini" data-sjda-assistall="' + pid + '" data-v="1">全选</button>'
        + '<button class="sjda-mini" data-sjda-assistall="' + pid + '" data-v="0">全不选</button>';
    }
    h += '</div>';
    if (prev.stale && !proposal.applied) {
      h += '<div class="sjda-assiststale">库已变化，以下预览已按最新设定重算。</div>';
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
    const dTotal = dAdded.length + dChanged.length + dRelAdd.length + dRelRem.length;
    if (!proposal.applied && dTotal > 0) {
      h += '<details class="sjda-assistdet"><summary>变更明细预览（' + dTotal + ' 项）</summary>';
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
    h += '<div class="sjda-assistcard-f">';
    if (!proposal.applied) {
      h += '<button class="sjda-btn sjda-btn-primary" data-sjda-assistapply="' + pid + '" data-sig="' + esc(assistStateSig(baseNow, goalsNow)) + '"' + (prev.canApply ? '' : ' disabled') + '>确认应用</button>';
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
    const permMeta = ASSIST_PERM_META[ch.perm] || ASSIST_PERM_META.create;
    const modelLbl = orgModelLabel() || '当前主模型';
    let h = '<div class="sjda-assisttop">'
      + '<div class="sjda-assistperms">'
      + ASSIST_PERMS.map((p) => {
          const m = ASSIST_PERM_META[p];
          return '<button class="sjda-assistpill' + (ch.perm === p ? ' is-on' : '') + '" data-sjda-assistperm="' + p + '">' + esc(m.label) + '</button>';
        }).join('')
      + '</div>'
      + '<span class="sjda-grow"></span>'
      + '<button class="sjda-mini sjda-mini-ai" data-sjda-assistdecomp="1" title="读取当前角色卡/世界书或粘贴原文，拆解为待审核变更单">📥 开局拆解</button>'
      + '<button class="sjda-mini" data-sjda-assistclear="1">清空</button>'
      + '</div>'
      + '<div class="sjda-assistmeta">' + esc(permMeta.hint) + ' · 模型：' + esc(modelLbl) + '</div>'
      + '<div class="sjda-assistmsgs" data-sjda-assistmsgs="1">';
    if (!ch.msgs.length) {
      const q1 = '帮我设计一个门派或组织，配套首领、驻地、代表器物和相互关系';
      const q2 = '根据我目前的设定库，推荐 2 个可以补充的冲突点和设定方向';
      h += '<div class="sjda-assistempty">和副 API 多轮聊需求，满意后再整理成「待审核变更单」勾选落盘（不会自动改库）。'
        + '<div class="sjda-assistquicks">'
        + '<button class="sjda-mini sjda-mini-ai" data-sjda-assistdecomp="1">📥 开局拆解（角色卡 / 原文）</button>'
        + '<button class="sjda-mini" data-sjda-assistquick="' + esc(q1) + '">示例：成套设计组织</button>'
        + '<button class="sjda-mini" data-sjda-assistquick="' + esc(q2) + '">示例：推荐补充方向</button>'
        + '</div></div>';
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
    h += '</div>'
      + '<div class="sjda-assistfoot">'
      + '<div class="sjda-assistquicks">'
      + '<button class="sjda-mini" data-sjda-assistquick="请把刚才讨论的方案整理成可审核的变更单（<world_edit>）。">📋 整理成变更单</button>'
      + '<button class="sjda-mini" data-sjda-assistquick="请把刚才讨论的方案转为设定方向（<dir_edit>）。">🧭 转为设定方向</button>'
      + '</div>'
      + '<div class="sjda-assistcomposer">'
      + '<textarea class="sjda-textarea sjda-assistin" data-sjda-assistin="1" rows="2" placeholder="说说想创什么设定或想怎么改…（Ctrl+Enter 发送）">' + esc(assistDraftInput) + '</textarea>'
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
    const msgsBefore = sh.querySelector('[data-sjda-assistmsgs="1"]');
    const prevTop = msgsBefore ? msgsBefore.scrollTop : 0;
    const prevCount = (msgsBefore && msgsBefore.querySelectorAll) ? msgsBefore.querySelectorAll('.sjda-assistmsg').length : 0;
    const inpBefore = sh.querySelector('[data-sjda-assistin="1"]');
    if (inpBefore) assistDraftInput = inpBefore.value;
    body.innerHTML = assistBodyHtml();
    const msgsAfter = sh.querySelector('[data-sjda-assistmsgs="1"]');
    if (msgsAfter) {
      const nextCount = msgsAfter.querySelectorAll ? msgsAfter.querySelectorAll('.sjda-assistmsg').length : 0;
      try { msgsAfter.scrollTop = (nextCount > prevCount) ? msgsAfter.scrollHeight : prevTop; } catch (e) {}
    }
  }
  function openAssistSheet(entry) {
    assistEntryCtx = entry || '';
    if (entry === 'dir') {
      const ch = assistReadChat();
      if (ch.perm === 'read') { ch.perm = 'create'; assistWriteChat(ch); }
    }
    const sh = openSheet({
      title: '副 API 设定助手',
      body: '<div class="sjda-assistwrap" data-sjda-assistwrap="1">' + assistBodyHtml() + '</div>',
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">关闭</button>',
      onOpen: (el) => {
        const box = el.querySelector('.sjda-sheetbox');
        if (box) box.classList.add('sjda-assistbox');
        const msgs = el.querySelector('[data-sjda-assistmsgs="1"]');
        if (msgs) { try { msgs.scrollTop = msgs.scrollHeight; } catch (e) {} }
      },
    });
    return sh;
  }

  /* ---------- v6.14.0：开局冷启动拆解（复用 10b-assist create 审单流） ---------- */
  const ASSIST_DECOMP_CARD_MAX = 14000;
  const ASSIST_DECOMP_TEXT_MAX = 16000;
  const ASSIST_PLUGIN_BOOK_NAME = '【世界基底（自动）】';
  let decompSheetState = { mode: 'card', includeWb: true, rawText: '', extraReq: '' };

  function assistCollectWbEntries(rawEntries, outArr) {
    const arr = Array.isArray(rawEntries) ? rawEntries : (rawEntries && typeof rawEntries === 'object' ? Object.values(rawEntries) : []);
    let added = 0;
    for (const e of arr) {
      if (!e || typeof e !== 'object') continue;
      if (e.enabled === false || e.disable === true) continue;
      const content = String(e.content == null ? '' : e.content).trim();
      if (!content) continue;
      const title = String(e.comment || (Array.isArray(e.keys) ? e.keys.join(',') : (Array.isArray(e.key) ? e.key.join(',') : '')) || '未命名词条').trim();
      outArr.push('【词条：' + title + '】\n' + content);
      added++;
    }
    return added;
  }
  async function assistCollectImportSource(opts) {
    opts = opts || {};
    const mode = opts.mode === 'text' ? 'text' : 'card';
    if (mode === 'text') {
      const raw = String(opts.rawText == null ? '' : opts.rawText).trim();
      if (!raw) return { ok: false, why: '请先粘贴世界观 / 角色设定原文' };
      const truncated = raw.length > ASSIST_DECOMP_TEXT_MAX;
      const text = truncated ? raw.slice(0, ASSIST_DECOMP_TEXT_MAX) : raw;
      return { ok: true, mode: 'text', label: '粘贴原文（' + text.length + ' 字）', text, charCount: text.length, wbCount: 0, truncated };
    }
    const c = ctx();
    const chars = Array.isArray(c.characters) ? c.characters : [];
    const ch = (c.characterId != null && chars[c.characterId]) ? chars[c.characterId] : null;
    if (!ch) return { ok: false, why: '当前没有打开角色卡，请改用「粘贴设定原文」' };
    const data = (ch.data && typeof ch.data === 'object') ? ch.data : {};
    const parts = [];
    const name = String(ch.name || data.name || '').trim();
    if (name) parts.push('角色名：' + name);
    const desc = String(data.description != null ? data.description : (ch.description || '')).trim();
    if (desc) parts.push('角色描述：\n' + desc);
    const pers = String(data.personality != null ? data.personality : (ch.personality || '')).trim();
    if (pers) parts.push('性格：\n' + pers);
    const scen = String(data.scenario != null ? data.scenario : (ch.scenario || '')).trim();
    if (scen) parts.push('场景：\n' + scen);
    const chat0 = (Array.isArray(c.chat) && c.chat[0] && c.chat[0].mes) ? String(c.chat[0].mes).trim() : '';
    const first = String(data.first_mes != null ? data.first_mes : (ch.first_mes || '')).trim() || chat0;
    if (first) parts.push('开场白：\n' + first);
    let wbCount = 0;
    if (opts.includeWorldbook !== false) {
      const wbParts = [];
      if (data.character_book && data.character_book.entries) {
        wbCount += assistCollectWbEntries(data.character_book.entries, wbParts);
      }
      const extWorld = String((data.extensions && data.extensions.world) || '').trim();
      if (extWorld && extWorld !== ASSIST_PLUGIN_BOOK_NAME && typeof c.loadWorldInfo === 'function') {
        try {
          const wi = await c.loadWorldInfo(extWorld);
          if (wi && wi.entries) wbCount += assistCollectWbEntries(wi.entries, wbParts);
        } catch (e) {}
      }
      if (wbParts.length) parts.push('绑定/内嵌世界书：\n' + wbParts.join('\n\n'));
    }
    const raw = parts.join('\n\n').trim();
    if (!raw) return { ok: false, why: '当前角色卡内容为空' };
    const truncated = raw.length > ASSIST_DECOMP_CARD_MAX;
    const text = truncated ? raw.slice(0, ASSIST_DECOMP_CARD_MAX) : raw;
    return {
      ok: true,
      mode: 'card',
      label: '角色卡「' + (name || '当前角色') + '」' + (wbCount ? (' + 世界书 ' + wbCount + ' 条') : ''),
      text,
      charCount: text.length,
      wbCount,
      truncated,
    };
  }
  async function assistRunDecompose(opts) {
    opts = opts || {};
    const src = await assistCollectImportSource(opts);
    if (!src.ok) { toast('warning', src.why || '采集原文失败'); return src; }
    const extra = String(opts.extraReq || '').trim();
    const prompt = [
      '请把下面的设定原文拆解为「世界基底（自动）」的 8 类结构化条目（<world_edit> 区块，供作者勾选审单后落盘）：',
      '- 对照现有目录，不要重复新建已有条目；',
      '- 仅使用 `+` 新建条目、`=` 新建关系 与 `%` 记录原文明确写到的人物/玩家秘密（禁改删已有条目）；',
      '- 人物/玩家原文写明的能力专长写入 `技能`；每个条目配最短不重叠触发词；',
      extra ? ('- 额外要求：' + extra) : '',
      src.truncated ? '- （注意：原文过长已截断至上限，请只拆解下方可见内容，不要脑补。）' : '',
      '',
      '【来源】' + src.label,
      '【设定原文】',
      src.text,
    ].filter(Boolean).join('\n');
    try { openAssistSheet('decomp'); } catch (e) {}
    return assistSend(prompt, {
      forceCreate: true,
      displayText: '【开局拆解】' + src.label + (extra ? ('｜' + extra) : '') + (src.truncated ? '（已截断）' : ''),
    });
  }
  function openDecomposeSheet() {
    const mode = decompSheetState.mode === 'text' ? 'text' : 'card';
    const body = '<div class="sjda-sheetnote" style="margin-top:0">强制使用助手「设定创作（create）」权限生成待审核变更单：<b>不会自动写库</b>，需你逐项勾选后确认应用，并支持一键撤销。读取绑定世界书时会自动跳过插件自身规则书 <code>' + esc(ASSIST_PLUGIN_BOOK_NAME) + '</code>。</div>'
      + '<div class="sjda-decompmodes">'
      + '<button type="button" class="sjda-assistpill' + (mode === 'card' ? ' is-on' : '') + '" data-sjda-decompmode="card">当前角色卡</button>'
      + '<button type="button" class="sjda-assistpill' + (mode === 'text' ? ' is-on' : '') + '" data-sjda-decompmode="text">粘贴设定原文</button>'
      + '</div>'
      + (mode === 'card'
        ? '<label class="sjda-secrow" style="margin-top:8px"><input type="checkbox" data-sjda-decompwb="1"' + (decompSheetState.includeWb ? ' checked' : '') + '> 同时读取角色内嵌 / 绑定世界书<span>（上限 14000 字，自动跳过插件规则书）</span></label>'
        : '<div class="sjda-field" style="margin-top:8px"><label class="sjda-flabel">设定原文<span class="sjda-formnote">上限 16000 字</span></label>'
          + '<textarea class="sjda-textarea" rows="7" data-sjda-decomptext="1" placeholder="粘贴小说设定集、大纲、角色卡介绍或世界观文本…">' + esc(decompSheetState.rawText) + '</textarea></div>')
      + '<div class="sjda-field"><label class="sjda-flabel">额外要求<span class="sjda-formnote">可选</span></label>'
      + '<input class="sjda-input" data-sjda-decompextra="1" value="' + esc(decompSheetState.extraReq) + '" placeholder="如：优先拆出主要人物、势力、地理与技能"></div>';
    openSheet({
      title: '开局冷启动拆解',
      body,
      foot: '<button class="sjda-btn" data-sjda-assistopen="1">返回助手</button><button class="sjda-btn sjda-btn-primary" data-sjda-decompgo="1">生成审单提案</button>',
    });
  }
