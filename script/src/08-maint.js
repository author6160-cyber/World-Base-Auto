  /* ---------- v6.0.0 P5 整库维护（整理 / 修复 / 简化 / 按分类重建） ----------
   * 入口：设定页工具栏「维护」→ 浮层选模式 / 范围 / 追加要求 → 调副 API 模型（按分类分批）
   *      → 预览 diff（改 / ＋新增 / 待删 / 关系变化 / 整理报告 / 跳过）→ 确认应用。
   * 应用 = 以新库为新基线（清空楼层补丁与活跃整理批次）+ 维护前快照 sjda_maint_snap（只留 1 份）
   *      + ops.maint 记录；「撤销这次维护」= 恢复快照 → 重新 mark 基线 → 删快照与记录。
   * 如实代价：应用后此前各楼层的逐楼回退失效（只能整次维护回滚）。 */
  const MAINT_MODES = ['整理', '修复', '简化', '重建'];
  const MAINT_MODE_DESC = {
    '整理': '触发词收敛 / 关系补齐与修正 / 重复·冲突·孤儿出报告；不改内容字段、不建不删',
    '修复': '补缺失必填 / 替换占位值 / 错分类迁移 / 补关系；不编造新设定',
    '简化': '压缩过长内容 / 去重复表述；保留全部事实、不删条目',
    '重建': '按所选分类重写内容并补关系；保留同标题 id / 标题；删除需勾选',
  };
  const MAINT_SNAP_KEY = 'sjda_maint_snap';
  const maintSnapSlot = kvSlot(MAINT_SNAP_KEY, () => null,
    (o) => (o && typeof o === 'object' && o.base && typeof o.base === 'object')
      ? { base: o.base, at: Number(o.at) || 0, n: Number(o.n) || 0 } : null,
    (v) => !v || !v.base);
  let maintBusy = false;
  let maintPreview = null;     // 当前预览（临时视图态，不落盘；开面板 / 应用 / 取消即清）
  let maintForm = { mode: '整理', cats: [], add: '' };
  let maintFormErr = '';
  function readMaintSnap() { return maintSnapSlot.read(); }
  function writeMaintSnap(v) { maintSnapSlot.write(v); }
  function maintItemCount(base) {
    let n = 0;
    for (const c of (base && base.cats ? base.cats : [])) {
      if (c.name === REL_CAT_NAME) continue;
      for (const it of (c.items || [])) if (it && !it.rel && !isPlayerItem(it)) n++;
    }
    return n;
  }
  function maintCharCount(base) {
    try { return renderText(base, renderCtx(base)).length; } catch (e) { return 0; }
  }
  function maintFindTitle(base, id) {
    const loc = findItemById(base, id);
    return (loc && loc.item) ? String(loc.item.title || '') : String(id || '');
  }
  function maintCatText(base, catName) {
    const c = (base.cats || []).find((x) => x.name === catName);
    const def = catDef(catName);
    const lines = [];
    for (const it of ((c && c.items) || [])) {
      if (!it || it.rel) continue;
      const tags = [];
      if (isPlayerItem(it)) tags.push('玩家');
      if (it.sub && def && def.subs) tags.push('类别:' + it.sub);
      const tr = Array.isArray(it.trigger) ? it.trigger : [];
      tags.push(tr.length ? ('触发:' + tr.join('、')) : '常驻');
      if (it.on === false) tags.push('停用');
      if (it.follow === true) tags.push('跟随');
      if (it.lock === true) tags.push('锁定');
      if (it.orgLock === true) tags.push('禁整');
      if (it.parent) tags.push('上级:' + maintFindTitle(base, it.parent) + '（id=' + it.parent + '）');
      lines.push('- ' + String(it.title || '（未命名）') + '｜' + tags.join('｜'));
      for (const fd of fieldsOf(catName, it.sub)) {
        if (fd.t === 'rel') continue;
        const v = (it.fields || {})[fd.k];
        if (v == null || String(v) === '') continue;
        lines.push('  ' + fd.k + '：' + String(v).replace(/\r?\n/g, '\n    '));
      }
    }
    return lines.join('\n');
  }
  function maintModeBlock(mode, op) {
    if (!op) return '';
    const sym = op.sym;
    const parts = op.parts || [];
    const ctrl = ['触发', '触发词', '粘性', '停用', '跟随', '跟随关系', '标题', '名称', '上级', '锁定'];
    if (sym === '~') {
      if (mode === '整理') {
        for (let i = 2; i < parts.length; i++) {
          const kv = weKV(parts[i]);
          if (!kv) continue;
          const k = String(kv.k || '').trim();
          if (k === '锁定') return '整理不能修改「锁定」状态';
          if (ctrl.indexOf(k) < 0) return '整理只改控制项（触发 / 粘性 / 停用 / 跟随 / 标题 / 上级），不改内容字段「' + k + '」';
        }
      } else if (mode === '简化') {
        for (let i = 2; i < parts.length; i++) {
          const kv = weKV(parts[i]);
          if (!kv) continue;
          const k = String(kv.k || '').trim();
          if (ctrl.indexOf(k) >= 0) return '简化只压缩内容字段，不改控制项「' + k + '」';
        }
      }
      return '';
    }
    if (sym === '=') {
      if (mode === '简化') return '简化不改关系（只压缩内容字段）';
      return '';
    }
    if (sym === '+') {
      if (mode === '整理' || mode === '简化') return mode + '不改条目结构（不新建条目）';
      return '';
    }
    if (sym === '-') {
      if (mode === '整理' || mode === '简化') return mode + '不删除条目';
      return '';
    }
    return '维护只接受 + ~ - = - = 行';
  }
  function maintSystemPrompt(mode) {
    const rules = {
      '整理': [
        '  - 允许：`~` 只改控制项（触发 / 粘性 / 停用 / 跟随 / 标题 / 上级）；`=` 补齐明确缺失的关系；`- =` 删掉写反 / 重复 / 明显错误的关系（同批可再 `=` 重写）。',
        '  - 禁止：修改任何内容字段（外貌 / 介绍 / 规则内容 / 历史内容 …）；新建 / 删除 / 合并条目。发现重复、冲突、疑似错分类、孤儿条目时不要动它们（系统会单独出报告）。',
        '  - 触发词只留彼此不重叠的最短叫法；不同称呼（全名 / 姓氏 / 名字 / 昵称）互不包含才各留一个。',
      ],
      '修复': [
        '  - 允许：`~` 修内容字段与必填缺失（以库内已有信息为准，不编造；确实无从得知才写「不详」；用明确信息替换「不详 / 未知 / 不明 / 暂无」等占位值）；`=` 补明确缺失的关系；`- =` 纠正明显写错的关系。',
        '  - 错分类迁移：只有确认条目放错了分类，才用 `- 旧分类｜标题` + `+ 新分类｜标题｜（保留全部字段）` 成对迁移；其它情况不要新建 / 删除条目。',
        '  - 不新增原文里没有依据的设定；不改玩家名称 / 性别。',
      ],
      '简化': [
        '  - 允许：`~` 压缩过长内容字段、去掉重复表述（保留全部事实、专有名词、数字与称谓，不要删减信息）。',
        '  - 禁止：新建 / 删除 / 合并条目；改关系、触发词、控制项；不要改标题。',
        '  - 字段本来就简洁的条目不要动；只写被压缩的字段。',
      ],
      '重建': [
        '  - 允许：`~` 重写本分类现有条目的内容字段并补齐缺失字段（按设定库现有信息与追加要求，不发明无关设定）；`=` / `- =` 修正关系；`+` 新增确实缺失的条目（会单独列出）；`-` 删除明显冗余 / 矛盾的条目（默认不删，需作者在预览勾选）。',
        '  - 已有条目一律用 `~` 按原标题引用（保留 id 与标题，不要改标题、不要用 `+` 重建同名条目）；`+` 只用于新增标题不存在的条目。',
        '  - 只处理本批分类，不跨分类合并 / 重建。',
      ],
    };
    return [
      '你是「世界基底」设定库的维护员。本次任务：对指定范围做一次「' + mode + '」维护。只输出设定改动，不写剧情、不改无关内容。',
      '',
      '【维护模式 · ' + mode + '】',
      ...(rules[mode] || []),
      '',
      '【通用规则】',
      '1. 只依据给定的设定库内容与「追加要求」；不编造未出现的设定、不预测剧情。',
      '2. 标了「锁定」「禁整」的条目不能改 / 删，涉及它们的关系也不能动；玩家条目的触发词不动、名称 / 性别不能改、玩家条目不能删；已停用分类不要写。',
      '3. 只输出以下行（写在 <world_edit>…</world_edit> 区块里；不要输出 @ / $ / ! / ? / # 行，也不要输出区块外文字）：',
      '   + 分类｜标题｜字段:值…（新建条目；仅 重建 / 修复 可用）',
      '   ~ 分类｜标题｜字段:新值…（改已有条目，只写要改的字段；字段留空 = 清空该非必填字段）',
      '   - 分类｜标题（删除条目；仅 重建 / 修复，且默认不删，需作者勾选）',
      '   = 甲｜乙｜甲称:称谓｜乙称:称谓（新增关系；八种见下）',
      '   - = 甲｜乙｜关系类型（解除关系）',
      '   控制项写在 + 或 ~ 行的字段位置：触发:词1,词2（留空 = 清空变常驻）；粘性:轮数(0-9)；停用:是/否；跟随:是/否；标题:新名；地理专用 上级:地名',
      '4. 单批最多 ' + MGR_MAX_OPS + ' 行 / ' + MGR_MAX_OPS + ' 条新增；宁缺勿滥，拿不准就不写。没有要改的就输出 <world_edit></world_edit>。',
      '',
      '【固定关系八种（方向错了会被挡下）】',
      '  角色关系：= 甲｜乙｜甲称:称谓｜乙称:称谓（甲、乙都是 角色·人物；两个都要写）',
      '  常住地址：= 人物｜地理环境｜常住地址',
      '  归属：= 器物｜人物｜归属',
      '  隶属：= 人物｜势力组织｜甲称:身份/职位（甲称必填）',
      '  位置：= 势力组织｜地理环境｜位置｜甲称:校区/方位（甲称可空）',
      '  势力关系：= 势力组织｜势力组织｜甲称:称谓｜乙称:称谓（两个都要写）',
      '  主人：= 角色·动物｜人物｜主人',
      '  关联：= 历史｜人物/势力组织/地理环境｜关联',
      '  解除：- = 甲｜乙｜关系类型',
      '',
      '【分类与字段】（固定 8 类，不能增删改名）',
      mgrSchemaText(),
    ].join('\n');
  }
  function maintUserPrompt(mode, base, catName, addendum, batchNo, batchTotal) {
    const cat = orgCatalog(base);
    const secs = [];
    secs.push('【维护任务】模式：' + mode + ' · 本批分类：' + catName + '（第 ' + batchNo + ' / ' + batchTotal + ' 批）');
    secs.push('【设定库目录（全部条目与现有关系，只读参考）】\n' + cat.text);
    secs.push('【本批条目全文（分类：' + catName + '）】\n' + (maintCatText(base, catName) || '（本分类没有条目）'));
    secs.push('【追加要求】\n' + (addendum || '（无）'));
    secs.push('【输出】\n只输出一个 <world_edit>…</world_edit> 区块；按「' + mode + '」维护本批分类；没有要改的就输出空的 <world_edit></world_edit>。');
    return secs.join('\n\n');
  }
  /* 维护前本地报告（整理模式）：重名 / 触发词包含 / 悬空关系 / 无任何关系的条目 */
  function maintReportTidy(base) {
    const lines = [];
    const items = [];
    for (const c of (base.cats || [])) {
      if (c.name === REL_CAT_NAME) continue;
      for (const it of (c.items || [])) if (it && !it.rel) items.push({ cat: c.name, title: String(it.title || '').trim(), it });
    }
    const byTitle = {};
    for (const x of items) { if (!x.title) continue; const k = x.cat + '\u0000' + x.title; (byTitle[k] = byTitle[k] || []).push(x); }
    for (const k of Object.keys(byTitle)) {
      const arr = byTitle[k];
      if (arr.length > 1) lines.push('重名：「' + arr[0].cat + '」里「' + arr[0].title + '」出现 ' + arr.length + ' 次');
    }
    const trItems = items.filter((x) => Array.isArray(x.it.trigger) && x.it.trigger.length);
    const pairs = [];
    for (let i = 0; i < trItems.length; i++) {
      for (let j = 0; j < trItems.length; j++) {
        for (const w1 of trItems[i].it.trigger) for (const w2 of trItems[j].it.trigger) {
          if (i === j) {
            if (String(w1) !== String(w2) && orgWordContains(String(w1), String(w2))) {
              pairs.push('触发词冗余：「' + trItems[i].title + '」的「' + w1 + '」包含「' + w2 + '」（短词会先触发，长词多余）');
            }
          } else if (i < j && String(w1) === String(w2)) {
            pairs.push('触发词重词：「' + trItems[i].title + '」与「' + trItems[j].title + '」共享触发词「' + w1 + '」');
          }
        }
      }
    }
    for (const p of Array.from(new Set(pairs)).slice(0, 8)) lines.push(p);
    const rc = relCatOf(base);
    const relIds = new Set();
    for (const e of ((rc && rc.items) || [])) {
      if (!e || !e.rel) continue;
      const a = findItemById(base, e.rel.a), b = findItemById(base, e.rel.b);
      if (!a || !b) {
        lines.push('悬空关系：' + String(REL_DEFS[e.rel.kind] ? REL_DEFS[e.rel.kind].label : e.rel.kind || '?')
          + '（端点已不存在：' + [a ? null : maintFindTitle(base, e.rel.a), b ? null : maintFindTitle(base, e.rel.b)].filter(Boolean).join('、') + '）');
        continue;
      }
      relIds.add(String(e.rel.a)); relIds.add(String(e.rel.b));
    }
    const orphans = items.filter((x) => canRelCat(x.cat) && !relIds.has(String(x.it.id))).map((x) => x.cat + '｜' + x.title);
    if (orphans.length) lines.push('无任何关系的条目（' + orphans.length + ' 条）：' + orphans.slice(0, 6).join('、') + (orphans.length > 6 ? ' 等' : ''));
    return lines;
  }
  function maintItemIndex(base) {
    const map = {};
    for (const c of (base.cats || [])) {
      if (c.name === REL_CAT_NAME) continue;
      for (const it of (c.items || [])) {
        if (!it || it.rel || !it.id) continue;
        map[String(it.id)] = { cat: c.name, item: it };
      }
    }
    return map;
  }
  function maintDiff(before, after) {
    const mb = maintItemIndex(before), ma = maintItemIndex(after);
    const changed = [], added = [], removed = [];
    const ctrlVal = (it, base, key) => {
      if (key === '触发') { const tr = Array.isArray(it.trigger) ? it.trigger : []; return tr.length ? tr.join('、') : '（常驻）'; }
      if (key === '粘性') return (it.sticky == null) ? '默认' : String(it.sticky);
      if (key === '启用') return it.on === false ? '停用' : '启用';
      if (key === '跟随') return it.follow === true ? '是' : '否';
      if (key === '专属') return it.orgLock === true ? '禁整' : '否';
      if (key === '锁定') return it.lock === true ? '是' : '否';
      if (key === '二级') return String(it.sub || '');
      if (key === '上级') return it.parent ? maintFindTitle(base, it.parent) : '（顶级）';
      return '';
    };
    for (const id of Object.keys(mb)) {
      if (!ma[id]) { removed.push({ cat: mb[id].cat, title: String(mb[id].item.title || '') }); continue; }
      const bi = mb[id].item, ai = ma[id].item;
      const fields = [];
      const fb = bi.fields || {}, fa = ai.fields || {};
      const keys = Array.from(new Set(Object.keys(fb).concat(Object.keys(fa))));
      for (const k of keys) {
        const v0 = String(fb[k] == null ? '' : fb[k]);
        const v1 = String(fa[k] == null ? '' : fa[k]);
        if (v0 !== v1) fields.push({ k: k, old: v0, new: v1 });
      }
      const ctrls = [];
      for (const key of ['触发', '粘性', '启用', '跟随', '专属', '锁定', '二级', '上级']) {
        if (key === '二级' && !(bi.sub || ai.sub)) continue;
        if ((key === '粘性') && bi.sticky == null && ai.sticky == null) continue;
        const v0 = ctrlVal(bi, before, key), v1 = ctrlVal(ai, after, key);
        if (v0 !== v1) ctrls.push({ k: key, old: v0, new: v1 });
      }
      const t0 = String(bi.title || ''), t1 = String(ai.title || '');
      if (t0 !== t1) ctrls.unshift({ k: '标题', old: t0, new: t1 });
      if (fields.length || ctrls.length) changed.push({ cat: mb[id].cat, title: t1 || t0, fields: fields, ctrls: ctrls });
    }
    const fieldSummary = (it) => {
      const out = [];
      for (const k of Object.keys(it.fields || {})) {
        const v = String(it.fields[k] == null ? '' : it.fields[k]);
        if (v) out.push(k + '：' + v);
      }
      return out.join('；');
    };
    for (const id of Object.keys(ma)) {
      if (mb[id]) continue;
      const it = ma[id].item;
      added.push({ cat: ma[id].cat, sub: String(it.sub || ''), title: String(it.title || ''), fields: fieldSummary(it) });
    }
    const relMap = (base) => {
      const m = new Map();
      const rc = relCatOf(base);
      for (const e of ((rc && rc.items) || [])) {
        if (!e || !e.rel) continue;
        const r = e.rel;
        const key = [r.kind, r.a, r.b, r.ab || '', r.ba || ''].join('|');
        const def = REL_DEFS[r.kind];
        m.set(key, {
          label: (def && def.label) || String(r.kind || ''),
          a: maintFindTitle(base, r.a), b: maintFindTitle(base, r.b),
          ab: String(r.ab || ''), ba: String(r.ba || ''),
        });
      }
      return m;
    };
    const rb = relMap(before), ra = relMap(after);
    const relsAdded = [], relsRemoved = [];
    for (const [k, v] of ra) if (!rb.has(k)) relsAdded.push(v);
    for (const [k, v] of rb) if (!ra.has(k)) relsRemoved.push(v);
    return { changed, added, removed, relsAdded, relsRemoved };
  }
  let maintAbortCtrl = null;
  function maintCancelPreview() {
    if (maintAbortCtrl) {
      try { maintAbortCtrl.abort(); } catch (e) {}
    }
    maintBusy = false;
    maintPreview = null;
    toast('info', '已取消整库维护预览。');
    try { openMaintSheet(); } catch (e) {}
  }
  function maintAbortErr() {
    const err = new Error('维护预览已取消');
    err.name = 'AbortError';
    return err;
  }
  async function maintBuildPreview(form, opts) {
    opts = opts || {};
    const signal = opts.signal || null;
    const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
    const mode = form.mode;
    const base0 = normBase(readBase());
    const chatKey0 = (typeof orgChatKey === 'function') ? orgChatKey() : '';
    const catsWant = (Array.isArray(form.cats) && form.cats.length) ? form.cats : CAT_NAMES.slice();
    const targetCats = CAT_NAMES.filter((n) => catsWant.indexOf(n) >= 0).filter((n) => {
      const c = (base0.cats || []).find((x) => x.name === n);
      return c && (c.items || []).some((it) => it && !it.rel);
    });
    if (!targetCats.length) throw new Error('所选范围内没有可维护的条目。');
    const work = normBase(JSON.parse(JSON.stringify(base0)));
    const batches = [];
    const skips = [];
    const pendingDels = [];
    const sys = maintSystemPrompt(mode);
    const modelLbl = orgModelLabel();
    for (let bi = 0; bi < targetCats.length; bi++) {
      if (signal && signal.aborted) throw maintAbortErr();
      if (chatKey0 && typeof orgChatKey === 'function' && orgChatKey() !== chatKey0) throw new Error('聊天已切换，已中止维护预览。');
      const cat = targetCats[bi];
      if (onProgress) onProgress(bi + 1, targetCats.length, cat);
      const usr = maintUserPrompt(mode, work, cat, form.add || '', bi + 1, targetCats.length);
      let rawTxt = '';
      try {
        rawTxt = await orgCallModel(sys, usr, signal ? { signal } : undefined);
      } catch (e) {
        if ((signal && signal.aborted) || (e && e.name === 'AbortError')) throw maintAbortErr();
        skips.push({ raw: '', why: '分类「' + cat + '」调用失败：' + String((e && e.message) || e).slice(0, 120) });
        batches.push({ cat: cat, layerKey: 'maint|' + mode + '|' + cat + '|' + bi, ops: [] });
        continue;
      }
      if (signal && signal.aborted) throw maintAbortErr();
      if (chatKey0 && typeof orgChatKey === 'function' && orgChatKey() !== chatKey0) throw new Error('聊天已切换，已中止维护预览。');
      const body = mgrExtractBody(rawTxt);
      const layerKey = 'maint|' + mode + '|' + cat + '|' + bi;
      if (body == null) {
        skips.push({ raw: '', why: '分类「' + cat + '」：模型返回里没有 <world_edit> 区块（' + String(rawTxt || '').slice(0, 60).replace(/\s+/g, ' ') + '）' });
        batches.push({ cat: cat, layerKey: layerKey, ops: [] });
        continue;
      }
      const lines = [];
      const ops = [];
      const delOpsThisBatch = [];
      for (const ln of String(body || '').split(/\r?\n/)) {
        const s = String(ln || '').trim();
        if (!s) continue;
        const op = weParseLine(s);
        if (!op) {
          if (isAtLine(s)) skips.push({ raw: s, why: '维护只接受 + ~ - = - = 行（@ 行不适用）' });
          continue;
        }
        if (['+', '~', '-', '='].indexOf(op.sym) < 0) { skips.push({ raw: s, why: '维护只接受 + ~ - = - = 行' }); continue; }
        const modeWhy = maintModeBlock(mode, op);
        if (modeWhy) { skips.push({ raw: s, why: modeWhy }); continue; }
        const lockWhy = mgrOrgLockBlock(work, op);
        if (lockWhy) { skips.push({ raw: s, why: lockWhy }); continue; }
        if (op.sym === '-') {
          /* 删除不直接应用：先干跑校验（存在 / 锁定 / 禁整 / 玩家保护 / 分类停用），通过才进「待删（默认不删）」 */
          let probeR = null;
          try {
            const probe = normBase(JSON.parse(JSON.stringify(work)));
            probeR = weApply([op], { allowAdd: false, manual: true, base: probe, dry: true, noFx: true, silent: true, layerKey: 'maint-del-probe', maxOps: MGR_MAX_OPS, maxNew: 0 });
          } catch (e) { probeR = null; }
          if (!probeR || !probeR.done.length) {
            const why = (probeR && probeR.skip && probeR.skip[0] && probeR.skip[0].why) || '无法删除该条目';
            skips.push({ raw: s, why: why });
          } else {
            pendingDels.push({ raw: s, cat: cat });
            delOpsThisBatch.push(op);
          }
          continue;
        }
        lines.push(s);
        ops.push(op);
      }
      let doneLines = [];
      if (ops.length) {
        const r = weApply(ops, {
          allowAdd: (mode === '重建' || mode === '修复'), manual: true, base: work, dry: true, noFx: true, silent: true,
          layerKey: layerKey, maxOps: MGR_MAX_OPS, maxNew: MGR_MAX_OPS,
        });
        doneLines = r.done.map((x) => x.raw).filter(Boolean);
        for (const s of r.skip) skips.push({ raw: s.raw, why: s.why });
        /* 修复模式：检测到成对 `- 旧分类｜标题` + `+ 新分类｜标题` 迁移时，自动生成关系迁移预览行（仅合法关系） */
        let batchMigRels = [];
        if (mode === '修复' && delOpsThisBatch.length) {
          const rc = relCatOf(work);
          for (const dop of delOpsThisBatch) {
            const oldCat = String((dop.parts || [])[0] || '').trim();
            const migTitle = String((dop.parts || [])[1] || '').trim();
            if (!oldCat || !migTitle) continue;
            const addedMatch = ops.find((aop) => aop.sym === '+' && String((aop.parts || [])[1] || '').trim() === migTitle && String((aop.parts || [])[0] || '').trim() !== oldCat);
            if (!addedMatch) continue;
            const newCat = String((addedMatch.parts || [])[0] || '').trim();
            const oldLoc = weLocateItem(work, oldCat, migTitle);
            const newLoc = weLocateItem(work, newCat, migTitle);
            if (!oldLoc || !oldLoc.ok || !newLoc || !newLoc.ok || !rc) continue;
            for (const e of (rc.items || [])) {
              if (!e || !e.rel) continue;
              const isA = String(e.rel.a) === String(oldLoc.item.id);
              const isB = String(e.rel.b) === String(oldLoc.item.id);
              if (!isA && !isB) continue;
              const na = isA ? newLoc.item.id : e.rel.a;
              const nb = isB ? newLoc.item.id : e.rel.b;
              const resRel = relUpsert(work, e.rel.kind, na, nb, e.rel.ab, e.rel.ba, { dry: true, noFx: true });
              if (resRel && resRel.ok) {
                const locA = findItemById(work, na), locB = findItemById(work, nb);
                const ta = (locA ? (locA.cat + '｜') : '') + maintFindTitle(work, na);
                const tb = (locB ? (locB.cat + '｜') : '') + maintFindTitle(work, nb);
                const def = REL_DEFS[e.rel.kind];
                const needType = (def && def.labelMode === 'none') || (e.rel.kind === 'place' && !e.rel.ab);
                const relLine = '= ' + ta + '｜' + tb + (e.rel.ab ? ('｜甲称:' + e.rel.ab) : '') + (e.rel.ba ? ('｜乙称:' + e.rel.ba) : '') + (needType ? ('｜' + (def ? def.label : '位置')) : '');
                batchMigRels.push(relLine);
              }
            }
          }
        }
      batches.push({ cat: cat, layerKey: layerKey, ops: doneLines, migRels: batchMigRels });
      } else {
        batches.push({ cat: cat, layerKey: layerKey, ops: doneLines, migRels: [] });
      }
    }
    const diff = maintDiff(base0, work);
    const report = (mode === '整理') ? maintReportTidy(base0) : [];
    const remainReport = (mode === '整理') ? maintReportTidy(work) : [];
    const allMigRels = batches.reduce((acc, b) => acc.concat(b.migRels || []), []);
    const canApply = (diff.changed.length + diff.added.length + diff.relsAdded.length + diff.relsRemoved.length + pendingDels.length + allMigRels.length) > 0;
    return {
      mode: mode, cats: form.cats || [], add: form.add || '', model: modelLbl, migRels: allMigRels,
      catsDone: targetCats, batches: batches, pendingDels: pendingDels, skips: skips,
      diff: diff, report: report, remainReport: remainReport, canApply: canApply, beforeSnap: base0, beforeRaw: String(meta()[KEY] || ''),
    };
  }
  function openMaintSheet(errMsg) {
    maintFormErr = errMsg || '';
    const o = readOps();
    const mt = o.maint || null;
    const hasSnap = !!readMaintSnap();
    const f = maintForm || { mode: '整理', cats: [], add: '' };
    const modeRows = MAINT_MODES.map((m) => '<label class="sjda-mgrpick"><input type="radio" name="sjda-maintmode" data-sjda-maintmode="1" value="' + esc(m) + '"' + (f.mode === m ? ' checked' : '') + '><span><b>' + esc(m) + '</b>：' + esc(MAINT_MODE_DESC[m] || '') + '</span></label>').join('');
    const catRows = CAT_NAMES.map((n) => '<label class="sjda-maintcat"><input type="checkbox" data-sjda-maintcat="1" value="' + esc(n) + '"' + ((f.cats || []).indexOf(n) >= 0 ? ' checked' : '') + '><span>' + esc(n) + '</span></label>').join('');
    const recHtml = mt
      ? '<div class="sjda-formhint" data-sjda-maintrec="1" style="margin-top:8px">上次维护：<b>' + esc(String(mt.mode || '')) + '</b> · 范围：' + esc((mt.cats && mt.cats.length) ? mt.cats.join('、') : '全库')
        + ' · 生效 ' + (mt.n || 0) + ' 条' + (mt.skipN ? (' · 跳过 ' + mt.skipN + ' 条') : '')
        + ((mt.fromTo && mt.fromTo.items) ? (' · 条目 ' + mt.fromTo.items[0] + ' → ' + mt.fromTo.items[1]) : '')
        + (mt.at ? (' · ' + agoText(mt.at)) : '') + (mt.model ? (' · ' + esc(String(mt.model))) : '')
        + (hasSnap ? ' <button class="sjda-mini sjda-mini-danger" data-sjda-maintundo="1">撤销这次维护</button>' : '') + '</div>'
      : '';
    openSheet({
      title: '整库维护',
      body: '<div class="sjda-sheetnote" style="margin-top:0">按所选模式让副 API 模型对设定库做一次整体维护（复用「配置」页的模型 / 破限片段）。先出预览、确认后才写入；锁定 / 禁整 / 玩家条目 / 已停用分类照常受保护。</div>'
        + '<div class="sjda-pfainote" style="margin-top:8px"><b>应用后 = 新起点：</b>此前各楼层的逐楼回退（删楼 / 编辑 / swipe 自动回退）会失效，只能靠「撤销这次维护」整体回滚。应用前会存一份维护前快照（<b>只保留 1 份</b>，再次维护会覆盖）。</div>'
        + '<div class="sjda-field"><label class="sjda-flabel">模式</label>' + modeRows + '</div>'
        + '<div class="sjda-field"><label class="sjda-flabel">范围<span class="sjda-formnote">整理 / 修复 / 简化：不选 = 全库；重建：必选分类（可多选，按分类逐个重建，不要一次全选）</span></label>'
        + '<div class="sjda-maintcats">' + catRows + '</div></div>'
        + '<div class="sjda-field"><label class="sjda-flabel">追加要求<span class="sjda-formnote">可选，如「保留所有专有名词」「统一压缩到 120 字内」</span></label>'
        + '<textarea class="sjda-textarea" data-sjda-maintadd="1" rows="3" placeholder="例如：保留所有专有名词；外貌压缩到 80 字内">' + esc(f.add || '') + '</textarea></div>'
        + recHtml
        + '<div class="sjda-sheeterr" data-sjda-rlerr="1"' + (maintFormErr ? ' style="display:block"' : '') + '>' + esc(maintFormErr) + '</div>',
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button><button class="sjda-btn sjda-btn-primary" data-sjda-maintprev="1">开始预览</button>',
    });
  }
  async function maintPreviewRun() {
    if (maintBusy) { toast('info', '维护正在生成预览，稍等…'); return; }
    if ((typeof orgBusy !== 'undefined' && orgBusy) || (typeof mgrBusy !== 'undefined' && mgrBusy)) {
      toast('info', '副 API 任务正在运行中，请稍候再试。');
      return;
    }
    if (isLegacyChat()) { toast('warning', '旧结构（只读）不参与整库维护。'); return; }
    const sh = sheetEl(); if (!sh) return;
    const modeEl = sh.querySelector('[data-sjda-maintmode]:checked');
    const mode = modeEl ? String(modeEl.value || '') : '';
    if (MAINT_MODES.indexOf(mode) < 0) { relLabelErr('请选择维护模式。'); return; }
    const cats = Array.from(sh.querySelectorAll('[data-sjda-maintcat]')).filter((e) => e.checked)
      .map((e) => String(e.value || '')).filter((x) => CAT_NAMES.indexOf(x) >= 0);
    const addEl = sh.querySelector('[data-sjda-maintadd]');
    const add = String(addEl ? addEl.value : '').replace(/\r\n?/g, '\n').trim().slice(0, 400);
    if (mode === '重建' && !cats.length) { relLabelErr('「重建」必须选择至少一个分类（不做全库一次性重建）。'); return; }
    if (mode === '重建' && cats.length >= CAT_NAMES.length) { relLabelErr('「重建」请按分类进行（不要一次选全部 8 类），可分次重建。'); return; }
    maintForm = { mode: mode, cats: cats, add: add };
    maintBusy = true;
    const ctrl = (typeof AbortController === 'function') ? new AbortController() : null;
    maintAbortCtrl = ctrl;
    openSheet({
      title: '整库维护 · 生成预览…',
      body: '<div class="sjda-formhint" data-sjda-maintloading="1">正在按分类调用副 API 模型（' + esc(mode) + '，' + (cats.length ? esc(cats.join('、')) : '全库') + '）…</div>',
      foot: '<button class="sjda-btn" data-sjda-maintcancel="1">取消生成</button>',
    });
    try {
      const pv = await maintBuildPreview({ mode: mode, cats: cats, add: add }, {
        signal: ctrl ? ctrl.signal : null,
        onProgress(cur, total, cat) {
          const sNow = sheetEl();
          const ld = sNow && sNow.querySelector ? sNow.querySelector('[data-sjda-maintloading]') : null;
          if (ld) ld.textContent = '正在按分类调用副 API 模型（' + mode + '，' + (cats.length ? cats.join('、') : '全库') + '）… 正在处理第 ' + cur + ' / ' + total + ' 批：' + cat;
        },
      });
      if (maintAbortCtrl === ctrl) { maintBusy = false; maintAbortCtrl = null; }
      if (!sheetEl()) { maintPreview = null; return; }
      maintPreview = pv;
      openMaintPreviewSheet();
    } catch (e) {
      const aborted = (e && e.name === 'AbortError');
      if (maintAbortCtrl === ctrl) { maintBusy = false; maintAbortCtrl = null; }
      if (aborted) return;
      const msg = String((e && e.message) || e).slice(0, 180);
      try { if (sheetEl()) openMaintSheet(msg); } catch (e2) {}
      toast('warning', '生成维护预览失败：' + msg);
    }
  }
  function openMaintPreviewSheet() {
    const pv = maintPreview; if (!pv) return;
    const d = pv.diff || { changed: [], added: [], removed: [], relsAdded: [], relsRemoved: [] };
    const clip = (s, n) => { const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return t.length > n ? (t.slice(0, n) + '…') : t; };
    const val = (s) => { const t = clip(s, 50); return t ? esc(t) : '<span class="sjda-pfempty">（空）</span>'; };
    const diffLine = (k, oldV, newV) => {
      const oS = String(oldV == null ? '' : oldV), nS = String(newV == null ? '' : newV);
      if (oS.length > 50 || nS.length > 50) {
        return '<details class="sjda-fold" style="margin:2px 0"><summary><span class="sjda-k">' + esc(k) + '</span> <span class="sjda-maintold">' + val(oS) + '</span> → <span class="sjda-maintnew">' + val(nS) + '</span></summary>'
          + '<div class="sjda-maintline" style="white-space:pre-wrap"><b>旧：</b>' + (oS ? esc(oS) : '（空）') + '\n<b>新：</b>' + (nS ? esc(nS) : '（空）') + '</div></details>';
      }
      return '<div class="sjda-maintline"><span class="sjda-k">' + esc(k) + '</span> <span class="sjda-maintold">' + val(oS) + '</span> → <span class="sjda-maintnew">' + val(nS) + '</span></div>';
    };
    const sec = (key, title, inner) => '<div class="sjda-maintgrp" data-sjda-maintgrp="' + key + '"><div class="sjda-subhead"><span>' + esc(title) + '</span></div>' + inner + '</div>';
    let html = '<div class="sjda-sheetnote" style="margin-top:0">模式：<b>' + esc(pv.mode) + '</b> · 范围：' + esc((pv.cats && pv.cats.length) ? pv.cats.join('、') : '全库')
      + (pv.catsDone && pv.catsDone.length ? ('（实际处理分类：' + esc(pv.catsDone.join('、')) + '）') : '')
      + ' · 模型：' + esc(pv.model || '') + '</div>';
    if (!pv.canApply) html += '<div class="sjda-formhint" data-sjda-maintnochg="1" style="margin-top:6px">预览里没有可应用的改动（模型没有提出有效修改）。</div>';
    if (d.changed.length) {
      const rows = d.changed.map((c) => '<div class="sjda-maintitem" data-sjda-maintchg="1"><div class="sjda-maintname">' + esc(c.cat) + '｜' + esc(c.title) + '</div>'
        + c.ctrls.map((x) => diffLine(x.k, x.old, x.new)).join('')
        + c.fields.map((f) => diffLine(f.k, f.old, f.new)).join('')
        + '</div>').join('');
      html += sec('chg', '改（' + d.changed.length + '）', rows);
    }
    if (d.added.length) {
      const rows = d.added.map((x) => '<div class="sjda-maintline" data-sjda-maintaddrow="1">＋ ' + esc(x.cat) + (x.sub ? ('·' + esc(x.sub)) : '') + '｜' + esc(x.title) + (x.fields ? ('｜' + esc(clip(x.fields, 100))) : '') + '</div>').join('');
      html += sec('add', '＋新增（' + d.added.length + '）', rows);
    }
    if (pv.pendingDels.length) {
      html += sec('del', '待删（' + pv.pendingDels.length + '）',
        '<label class="sjda-mgrpick"><input type="checkbox" data-sjda-maintdel="1"><span><b>同时删除这些条目</b>（默认不删；勾选才会删，删后可用「撤销这次维护」回滚）</span></label>'
        + pv.pendingDels.map((x) => '<div class="sjda-maintline" data-sjda-maintdelrow="1">－ ' + esc(String(x.raw || '').replace(/^-\s*/, '')) + '</div>').join(''));
    }
    {
      const relLine = (r, sign) => '<div class="sjda-maintline" data-sjda-maintrel="1">' + (sign === '+' ? '＋' : '－') + ' ' + esc(r.label) + '：' + esc(r.a) + ' ↔ ' + esc(r.b)
        + (r.ab ? ('（甲称:' + esc(r.ab) + '）') : '') + (r.ba ? ('（乙称:' + esc(r.ba) + '）') : '') + '</div>';
      const rows = d.relsAdded.map((r) => relLine(r, '+')).join('') + d.relsRemoved.map((r) => relLine(r, '-')).join('');
      if (rows) html += sec('rel', '关系变化（' + (d.relsAdded.length + d.relsRemoved.length) + '）', rows);
    }
    if (pv.report && pv.report.length) {
      html += sec('report', '整理报告（' + pv.report.length + '）', pv.report.map((x) => '<div class="sjda-maintline">· ' + esc(x) + '</div>').join(''));
    }
    if (pv.remainReport && pv.remainReport.length) {
      html += sec('remain', '应用后仍需关注（' + pv.remainReport.length + '）', pv.remainReport.map((x) => '<div class="sjda-maintline">· ' + esc(x) + '</div>').join(''));
    }
    if (pv.skips && pv.skips.length) {
      html += sec('skip', '跳过（' + pv.skips.length + '）', pv.skips.map((x) => '<div class="sjda-maintline" data-sjda-maintskip="1">' + (x.raw ? (esc(clip(x.raw, 80)) + ' — ') : '') + esc(String(x.why || '').slice(0, 160)) + '</div>').join(''));
    }
    html += '<div class="sjda-pfainote" style="margin-top:10px">确认应用后：以当前设定为新基线（清空楼层补丁与活跃整理批次），<b>此前各楼层的逐楼回退失效</b>；会先存一份维护前快照（只保留 1 份），可点「撤销这次维护」整次回滚。</div>';
    openSheet({
      title: '整库维护 · 预览（' + pv.mode + '）',
      body: html,
      foot: '<button class="sjda-btn" data-sjda-maintback="1">返回</button><button class="sjda-btn" data-sjda-sheetclose="1">取消</button>'
        + '<button class="sjda-btn sjda-btn-primary" data-sjda-maintapply="1"' + (pv.canApply ? '' : ' disabled') + '>确认应用</button>',
    });
  }
  function openMaintResultSheet(mt) {
    if (!mt) return;
    const hasSnap = !!readMaintSnap();
    openSheet({
      title: '整库维护 · 已应用',
      body: '<div class="sjda-sheetnote" style="margin-top:0">模式：<b>' + esc(String(mt.mode || '')) + '</b> · 范围：' + esc((mt.cats && mt.cats.length) ? mt.cats.join('、') : '全库') + '</div>'
        + '<div class="sjda-pfkv" data-sjda-maintresult="1"><span class="sjda-pfkv-v">生效 ' + (mt.n || 0) + ' 条' + (mt.skipN ? (' · 跳过 ' + mt.skipN + ' 条') : '')
        + ((mt.fromTo && mt.fromTo.items) ? (' · 条目 ' + mt.fromTo.items[0] + ' → ' + mt.fromTo.items[1]) : '')
        + ((mt.fromTo && mt.fromTo.chars) ? (' · 设定字数 ' + mt.fromTo.chars[0] + ' → ' + mt.fromTo.chars[1]) : '') + '</span></div>'
        + '<div class="sjda-pfainote" style="margin-top:8px">已以当前设定为新基线：此前各楼层的逐楼回退失效；维护前快照已保存（<b>只留 1 份</b>，下次维护会覆盖）。</div>',
      foot: (hasSnap ? '<button class="sjda-btn" data-sjda-maintundo="1">撤销这次维护</button>' : '')
        + '<button class="sjda-btn sjda-btn-primary" data-sjda-sheetclose="1">关闭</button>',
    });
  }
  function maintApply(opts) {
    opts = opts || {};
    const pv = maintPreview; if (!pv || !pv.canApply) return;
    const sh = sheetEl();
    let delOn = false;
    if (typeof opts.del === 'boolean') delOn = opts.del;
    else if (sh) { const el = sh.querySelector('[data-sjda-maintdel]'); delOn = !!(el && el.checked); }
    const beforeBase = normBase(JSON.parse(JSON.stringify(pv.beforeSnap)));
    const stale = (typeof pv.beforeRaw === 'string')
      ? (String(meta()[KEY] || '') !== pv.beforeRaw)
      : (weStable(normBase(JSON.parse(JSON.stringify(readBase())))) !== weStable(beforeBase));
    if (stale) {
      maintPreview = null;
      toast('warning', '预览期间设定已发生变化，已取消应用以防覆盖（请重新生成预览）。');
      closeSheet();
      return;
    }
    const finalBase = normBase(JSON.parse(JSON.stringify(pv.beforeSnap)));
    let nDone = 0, skipped = pv.skips.length;
    for (const b of (pv.batches || [])) {
      const ops = (b.ops || []).map((raw) => weParseLine(raw)).filter(Boolean);
      if (!ops.length) continue;
      const r = weApply(ops, {
        allowAdd: (pv.mode === '重建' || pv.mode === '修复'), manual: true, base: finalBase, dry: true, noFx: true, silent: true,
        layerKey: b.layerKey, maxOps: MGR_MAX_OPS, maxNew: MGR_MAX_OPS,
      });
      nDone += r.done.length; skipped += r.skip.length;
    }
    const delOps = (pv.pendingDels || []).map((x) => weParseLine(x.raw)).filter(Boolean);
    if (delOps.length) {
      if (delOn) {
        const r = weApply(delOps, { allowAdd: false, manual: true, base: finalBase, dry: true, noFx: true, silent: true, layerKey: 'maint-del', maxOps: MGR_MAX_OPS, maxNew: 0 });
        nDone += r.done.length; skipped += r.skip.length;
      } else skipped += delOps.length;
    }
    const migRelOps = (Array.isArray(pv.migRels) ? pv.migRels : []).map((raw) => weParseLine(raw)).filter(Boolean);
    if (migRelOps.length && delOn) {
      const rm = weApply(migRelOps, { allowAdd: false, manual: true, base: finalBase, dry: true, noFx: true, silent: true, layerKey: 'maint-migrel', maxOps: MGR_MAX_OPS, maxNew: 0 });
      nDone += rm.done.length; skipped += rm.skip.length;
    }
    if (weStable(finalBase) === weStable(beforeBase)) {
      maintPreview = null;
      toast('info', '没有实际改动，未应用（不建新基线、不存快照）。');
      closeSheet();
      return;
    }
    writeMaintSnap({ base: beforeBase, at: Date.now(), n: chatLen() });
    writeBase(finalBase);      // 触发 weMarkBasis：新基线（清楼层补丁、封存活跃整理批次）
    const after = normBase(readBase());
    const o = readOps();
    o.maint = {
      mode: pv.mode, cats: pv.cats, at: Date.now(), n: nDone, skipN: skipped, model: pv.model || '',
      fromTo: { items: [maintItemCount(beforeBase), maintItemCount(after)], chars: [maintCharCount(beforeBase), maintCharCount(after)] },
    };
    writeOps(o);
    maintPreview = null;
    inject(); rerender();
    openMaintResultSheet(o.maint);
    toast('success', '整库维护已应用：生效 ' + nDone + ' 条' + (skipped ? ('，跳过 ' + skipped + ' 条') : '') + '。');
  }
  function maintUndo() {
    const snap = readMaintSnap();
    if (!snap) { toast('info', '没有可撤销的维护。'); return; }
    const restored = normBase(JSON.parse(JSON.stringify(snap.base)));
    writeMaintSnap(null);
    writeBase(restored);       // 触发 weMarkBasis：恢复到维护前设定并作为新基线
    const o = readOps();
    delete o.maint;
    writeOps(o);
    maintPreview = null;
    inject(); rerender();
    toast('success', '已撤销这次维护（恢复到维护前的设定）。');
    try { if (sheetEl() || panelRoot()) openMaintSheet(); } catch (e) {}
  }

  /* ---------- v6.14.0：零 LLM 本地体检与双条目无损合并浮层 ---------- */
  const AUDIT_BROAD_WORDS = new Set([
    '的', '了', '是', '在', '我', '你', '他', '她', '它', '这', '那',
    '人', '说', '看', '去', '来', '好', '不', '有', '没有', '一个',
    '什么', '怎么', '知道', '觉得', '因为', '所以', '但是', '如果',
  ]);
  function auditStripHonorific(s) {
    return String(s || '').trim()
      .replace(/^(?:老|小|阿)/, '')
      .replace(/(?:先生|小姐|女士|医生|教授|师兄|师姐|大人|掌门)$/, '')
      .trim();
  }
  function auditBaseLocal(base, story) {
    const b = base || readBase();
    const st = story || (typeof readStory === 'function' ? readStory() : {});
    const items = [];
    const push = (level, code, title, detail, extra) => {
      items.push(Object.assign({ level, code, title, detail }, extra || {}));
    };
    const relCat = (b.cats || []).find((c) => c && c.name === REL_CAT_NAME);
    const relList = ((relCat && relCat.items) || []).filter((e) => e && e.rel);
    const linkedIds = new Set();
    for (const e of relList) {
      const a = String(e.rel.a || ''), bId = String(e.rel.b || '');
      const la = findItemById(b, a), lb = findItemById(b, bId);
      if (!la || !lb || !la.item || !lb.item) {
        push('error', 'rel_dangling', '悬空关系：' + String(e.title || e.id), '端点条目已不存在（' + (!la ? a : bId) + '）');
        continue;
      }
      linkedIds.add(a); linkedIds.add(bId);
    }

    const trigOwners = new Map();
    const orphans = [];
    for (const c of (b.cats || [])) {
      if (!c || c.name === REL_CAT_NAME) continue;
      const def = catDef(c.name);
      const list = (c.items || []).filter((x) => x && !x.rel && !isPlayerItem(x));
      const seenExact = new Map();
      const seenNear = [];
      for (const it of list) {
        const title = String(it.title || '').trim();
        const sub = def && def.subs ? String(it.sub || def.defaultSub || '') : '';
        const groupKey = c.name + '|' + sub + '|' + title;
        // 1. 精确重名
        if (title) {
          if (seenExact.has(groupKey)) {
            const first = seenExact.get(groupKey);
            push('error', 'dup_exact', '精确重名：' + c.name + ' › ' + title,
              '同分类下存在两条同名条目，建议合并', { itemId: it.id, mergePair: [it.id, first.id] });
          } else {
            seenExact.set(groupKey, it);
          }
          // 2. 疑似近义重复（真子串或去敬称后相同）
          if (title.length >= 2) {
            const norm = auditStripHonorific(title);
            for (const prev of seenNear) {
              if (prev.sub !== sub || prev.title === title) continue;
              const isSub = prev.title.length >= 2 && (title.indexOf(prev.title) >= 0 || prev.title.indexOf(title) >= 0);
              const isHon = norm.length >= 2 && norm === prev.norm;
              if (isSub || isHon) {
                push('warn', 'dup_near', '疑似重名：' + title + ' ↔ ' + prev.title,
                  '位于「' + c.name + (sub ? '·' + sub : '') + '」，可能是同一对象',
                  { itemId: it.id, mergePair: [it.id, prev.id] });
                break;
              }
            }
            seenNear.push({ id: it.id, sub, title, norm });
          }
        }
        // 3. 必填缺失与占位值
        const fs = fieldsOf(c.name, sub);
        const fobj = it.fields || {};
        for (const f of fs) {
          if (f.t === 'rel') continue;
          const v = String(fobj[f.k] == null ? '' : fobj[f.k]).trim();
          if (f.req && !v) {
            push('error', 'req_missing', '缺必填：' + title + ' › ' + f.k, c.name + ' 条目缺少必填字段', { itemId: it.id });
          } else if (f.req && /^(不详|未知|不明|待补)$/.test(v)) {
            push('info', 'req_placeholder', '待补字段：' + title + ' › ' + f.k, '当前为占位词「' + v + '」', { itemId: it.id });
          }
          // 7. EJS 冲突
          if (v && v.indexOf('<%') >= 0) {
            push('warn', 'ejs_conflict', '模板语法冲突：' + title + ' › ' + f.k, '字段含 `<%`，可能被 ST EJS 插件误解析', { itemId: it.id });
          }
        }
        // 4–5. 触发词过宽 / 同条冗余 / 跨条重词
        const trs = normTriggerList(it.trigger);
        for (let i = 0; i < trs.length; i++) {
          const kw = trs[i];
          if (kw.length === 1 || AUDIT_BROAD_WORDS.has(kw)) {
            push('warn', 'trigger_broad', '过宽触发词：' + title + '（' + kw + '）', '单字或高频虚词会导致误触发与浪费 Token', { itemId: it.id });
          }
          for (let j = 0; j < trs.length; j++) {
            if (i === j || kw.length <= trs[j].length) continue;
            if (kw.indexOf(trs[j]) >= 0) {
              push('warn', 'trigger_redundant', '冗余触发词：' + title + '（' + kw + '）', '已包含更短触发词「' + trs[j] + '」', { itemId: it.id });
              break;
            }
          }
          const arr = trigOwners.get(kw) || [];
          arr.push({ id: it.id, title });
          trigOwners.set(kw, arr);
        }
        // 9. 孤儿关系汇总
        if (canRelCat(c.name) && isItemOn(it) && !linkedIds.has(it.id)) {
          orphans.push(title);
        }
      }
    }
    for (const [kw, arr] of trigOwners.entries()) {
      if (arr.length >= 2) {
        push('warn', 'trigger_dup', '跨条重词触发：' + kw,
          '同时出现在：' + arr.map((x) => x.title).slice(0, 5).join('、'), { itemId: arr[0].id });
      }
    }
    // 8. 当前场景在场 / 地点未建档或已停用
    const sc = (st && st.scene) || {};
    for (const pid of (Array.isArray(sc.present) ? sc.present : [])) {
      const oi = findItemById(b, pid);
      if (!oi || !oi.item || !isItemOn(oi.item)) {
        push('info', 'scene_unmapped', '在场引用异常：' + pid, !oi ? '当前场景在场 ID 已删除' : '在场条目「' + oi.item.title + '」已停用');
      }
    }
    if (String(sc.place || '').trim() && typeof resolveScenePlaceItem === 'function') {
      if (!resolveScenePlaceItem(b, sc.place)) {
        push('info', 'scene_unmapped', '当前地点未匹配地理条目：' + sc.place, '不会自动唤醒地理祖先链，可按需建档或改名');
      }
    }
    if (orphans.length) {
      push('info', 'orphan_rel', '无关系孤儿条目（' + orphans.length + ' 条）',
        orphans.slice(0, 8).join('、') + (orphans.length > 8 ? ' 等' : ''));
    }
    // 9. 地理条目疑似机构误建（学校/医院/警局/公司等）
    const GEO_ORG_RE = /(中学|小学|高中|初中|大学|学院|学校|学堂|书院|医院|诊所|卫生院|警局|警察局|派出所|公安局|消防局|消防队|法院|检察院|公司|集团|工厂|银行|教会|教堂|宗门|帮派|门派|协会|俱乐部|基金会|电视台|报社|图书馆|博物馆|实验室|研究所|研究院)$/;
    const GEO_SPACE_EXCLUDE_RE = /(教室|操场|宿舍|食堂|走廊|门口|大门|广场|街|路|巷|桥|公园|山|河|湖|海|镇|村|城|区|楼道|楼顶|天台|停车场|球场|礼堂|体育馆|病房|急诊室|办公室|大厅|校门|院门|分校区|校区)$/;
    if (!isCatOff('势力组织') && !isCatOff('地理环境')) {
      const geoCatAudit = (b.cats || []).find((c) => c && c.name === '地理环境');
      const orgCatAudit = (b.cats || []).find((c) => c && c.name === '势力组织');
      const orgNames = new Set(((orgCatAudit && orgCatAudit.items) || []).filter((x) => x && !x.rel).map((x) => String(x.title || '').trim()));
      for (const it of ((geoCatAudit && geoCatAudit.items) || [])) {
        if (!it || it.rel || it.player || it.lock === true || !isItemOn(it)) continue;
        const t = String(it.title || '').trim();
        if (!t || orgNames.has(t)) continue;
        if (GEO_SPACE_EXCLUDE_RE.test(t)) continue;
        if (GEO_ORG_RE.test(t)) {
          const guessSub = (typeof guessOrgSubByTitle === 'function') ? guessOrgSubByTitle(t) : '其他';
          push('warn', 'geo_looks_like_org', '疑似机构误建在地理：' + t,
            '学校/医院/警局/公司等机构宜归入「势力组织·' + guessSub + '」，才可挂「隶属」关系（迁移后原上级自动转为位置关系）',
            { itemId: it.id, geoToOrg: true });
        }
      }
    }
    /* v6.19.0（1A）：常驻大户巡检（排除世界规则/律法制度/力量体系/关系/停用/玩家/已有触发词） */
    const LAW_SKIP = ['世界规则', '律法制度', '力量体系'];
    const permCandidates = [];
    let permTotal = 0;
    for (const c of ((base && base.cats) || [])) {
      if (!c || c.name === REL_CAT_NAME || LAW_SKIP.indexOf(String(c.name || '')) >= 0) continue;
      for (const it of (c.items || [])) {
        if (!it || it.rel || isPlayerItem(it) || !isItemOn(it)) continue;
        const tr = Array.isArray(it.trigger) ? it.trigger.filter((x) => String(x || '').trim()) : [];
        if (tr.length) continue;
        const chars = itemCharCount(c.name, it);
        permTotal += chars;
        permCandidates.push({ id: it.id, title: String(it.title || '（未命名）').trim(), cat: c.name, chars, locked: it.lock === true });
      }
    }
    const maxPerm = permCandidates.reduce((m, x) => Math.max(m, x.chars), 0);
    if (permTotal >= 800 || maxPerm >= 220) {
      permCandidates.sort((a, b) => b.chars - a.chars);
      for (const p of permCandidates.slice(0, 5)) {
        if (p.chars < 180) break;
        push('info', 'perm_heavy',
          '常驻大户：' + p.title + '（约 ' + p.chars + ' 字）',
          '未填触发词导致每轮固定注入；若无需每轮在场，可一键转为按标题触发以省 Token',
          { itemId: p.id, toTitleTrig: !p.locked });
      }
    }
    const counts = { error: 0, warn: 0, info: 0 };
    for (const x of items) if (counts[x.level] != null) counts[x.level]++;
    return { items, counts };
  }

  function auditConvertToTitleTrigger(itemId) {
    const base = JSON.parse(JSON.stringify(readBase()));
    const loc = findItemById(base, itemId);
    if (!loc || !loc.item || loc.cat === REL_CAT_NAME || loc.item.rel) {
      toast('warning', '条目已不存在');
      return { ok: false, why: '条目不存在' };
    }
    const it = loc.item;
    if (isPlayerItem(it)) { toast('warning', '玩家条目不支持转标题触发'); return { ok: false, why: '玩家条目' }; }
    if (it.lock === true) { toast('warning', '已锁定条目请先解锁再操作'); return { ok: false, why: '已锁定' }; }
    const title = String(it.title || '').trim();
    if (!title) { toast('warning', '条目标题为空，无法转为标题触发'); return { ok: false, why: '标题为空' }; }
    const tr = Array.isArray(it.trigger) ? it.trigger.filter((x) => String(x || '').trim()) : [];
    if (tr.length) { toast('info', '「' + title + '」已有触发词，无需转换'); return { ok: false, why: '已有触发词' }; }
    pushSnapshot('体检：常驻转标题触发前');
    it.trigger = [title];
    if (it.sticky == null) it.sticky = 2;
    writeBase(base);
    try { inject(); } catch (e) {}
    try { openLocalAuditSheet(); } catch (e) {}
    try { rerender(); } catch (e) {}
    toast('success', '已将「' + title + '」转为按标题触发（粘性 ' + it.sticky + '）');
    return { ok: true, title, trigger: it.trigger, sticky: it.sticky };
  }

  function auditMigrateGeoToOrg(itemId) {
    const base = JSON.parse(JSON.stringify(readBase()));
    const loc = findItemById(base, itemId);
    if (!loc || !loc.item) { toast('warning', '条目已不存在'); return { ok: false, why: '条目不存在' }; }
    pushSnapshot('体检：移至势力组织前');
    const res = migrateGeoToOrg(base, itemId);
    if (!res.ok) {
      toast('warning', res.why || '迁移失败');
      return res;
    }
    writeBase(base);
    try { inject(); } catch (e) {}
    try { openLocalAuditSheet(); } catch (e) {}
    try { rerender(); } catch (e) {}
    toast('success', '已将「' + res.title + '」移至势力组织·' + res.sub + (res.promotedPlace ? '（原上级已转为位置关系）' : ''));
    return res;
  }

  function openLocalAuditSheet() {
    const res = auditBaseLocal(readBase(), readStory());
    const order = { error: 0, warn: 1, info: 2 };
    const sorted = res.items.slice().sort((a, b) => (order[a.level] - order[b.level]));
    const lvlLabel = { error: '严重', warn: '警告', info: '提示' };
    const rows = sorted.map((x) => {
      const acts = [];
      if (x.toTitleTrig && x.itemId) {
        acts.push('<button class="sjda-mini sjda-mini-ai" data-sjda-audittotrig="' + esc(x.itemId) + '">转标题触发</button>');
      }
      if (x.geoToOrg && x.itemId) {
        acts.push('<button class="sjda-mini sjda-mini-ai" data-sjda-auditgeo2org="' + esc(x.itemId) + '">移至势力组织</button>');
      }
      if (x.mergePair && x.mergePair.length === 2) {
        acts.push('<button class="sjda-mini sjda-mini-ai" data-sjda-mergepair="' + esc(x.mergePair[0] + '|' + x.mergePair[1]) + '">去合并</button>');
      }
      if (x.itemId) {
        acts.push('<button class="sjda-mini" data-sjda-gotoitem="' + esc(x.itemId) + '">定位</button>');
      }
      return '<div class="sjda-auditrow sjda-audit-' + x.level + '">'
        + '<div class="sjda-auditmain"><span class="sjda-auditbadge sjda-auditbadge-' + x.level + '">' + lvlLabel[x.level] + '</span> '
        + '<b>' + esc(x.title) + '</b><div class="sjda-formnote">' + esc(x.detail) + '</div></div>'
        + (acts.length ? '<div class="sjda-auditacts">' + acts.join('') + '</div>' : '')
        + '</div>';
    }).join('');
    openSheet({
      title: '零 LLM 本地体检',
      body: '<div class="sjda-sheetnote" style="margin-top:0">不调用任何 API，实时扫描当前设定库。严重 <b>' + res.counts.error + '</b> · 警告 <b>' + res.counts.warn + '</b> · 提示 <b>' + res.counts.info + '</b></div>'
        + (rows || '<div class="sjda-relempty">✅ 未发现异常，当前设定库非常整洁。</div>'),
      foot: '<button class="sjda-btn" data-sjda-mergeopen="1">打开合并</button><button class="sjda-btn sjda-btn-primary" data-sjda-sheetclose="1">关闭</button>',
    });
  }

  let mergeSheetState = { cat: '', srcId: '', dstId: '' };
  function renderMergePreviewHtml(base, srcId, dstId) {
    if (!srcId || !dstId) return '<div class="sjda-formhint">请选择源条目（并入后进回收站）与目标条目（保留）。</div>';
    const pv = previewMergeItems(base, srcId, dstId);
    if (!pv.ok) return '<div class="sjda-sheeterr">' + esc(pv.why || '无法合并') + '</div>';
    return '<div class="sjda-mergecard">'
      + '<div><b>' + esc(pv.src.title) + '</b> → <b>' + esc(pv.dst.title) + '</b></div>'
      + '<div class="sjda-formnote">补入空字段：' + (pv.filledFields.length ? esc(pv.filledFields.join('、')) : '无')
      + '｜拼接字段：' + (pv.appendedFields.length ? esc(pv.appendedFields.join('、')) : '无') + '</div>'
      + '<div class="sjda-formnote">合并后触发词：' + (pv.mergedTriggers.length ? esc(pv.mergedTriggers.join('、')) : '（常驻）') + '</div>'
      + '<div class="sjda-formnote">迁移关系边 ' + pv.migratedRels + ' 条（去重/防自环丢弃 ' + pv.droppedRels + ' 条）'
      + ' · 地理子节点 ' + pv.migratedChildren + ' 个 · 秘密知晓引用 ' + pv.migratedSecretRefs + ' 处 · 玩家引用 ' + pv.migratedPlayerRefs + ' 处'
      + (pv.migratedPresent ? ' · 同步更新当前场景在场' : '') + '</div>'
      + '</div>';
  }
  function openMergeSheet(preSrcId, preDstId) {
    const base = readBase();
    if (preSrcId) {
      const ls = findItemById(base, preSrcId);
      if (ls && ls.cat !== REL_CAT_NAME) mergeSheetState.cat = ls.cat;
      mergeSheetState.srcId = preSrcId;
    }
    if (preDstId) mergeSheetState.dstId = preDstId;
    const catList = CAT_NAMES.slice();
    if (!mergeSheetState.cat || catList.indexOf(mergeSheetState.cat) < 0) mergeSheetState.cat = '角色';
    const cObj = (base.cats || []).find((c) => c && c.name === mergeSheetState.cat);
    const items = ((cObj && cObj.items) || []).filter((x) => x && !x.rel && !isPlayerItem(x));
    const optsHtml = (selId) => '<option value="">（请选择）</option>' + items.map((x) =>
      '<option value="' + esc(x.id) + '"' + (x.id === selId ? ' selected' : '') + '>'
      + esc(String(x.title || '（无标题）') + (x.sub ? ' [' + x.sub + ']' : '')) + '</option>').join('');
    openSheet({
      title: '双条目无损合并',
      body: '<div class="sjda-sheetnote" style="margin-top:0">将<b>源条目</b>并入<b>目标条目</b>：自动迁移 R1–R8 关系、地理子节点、秘密知晓人、玩家负债/器物引用与场景在场；源条目与冲突边移入回收站，可随时还原。禁止合并玩家条目及人物↔动物互合。</div>'
        + '<div class="sjda-field"><label class="sjda-flabel">分类</label>'
        + '<select class="sjda-input" data-sjda-mrgcat="1">' + catList.map((cn) => '<option value="' + esc(cn) + '"' + (cn === mergeSheetState.cat ? ' selected' : '') + '>' + esc(cn) + '</option>').join('') + '</select></div>'
        + '<div class="sjda-field"><label class="sjda-flabel">源条目（并入后进回收站）</label>'
        + '<select class="sjda-input" data-sjda-mrgsrc="1">' + optsHtml(mergeSheetState.srcId) + '</select></div>'
        + '<div class="sjda-field"><label class="sjda-flabel">目标条目（保留为主）</label>'
        + '<select class="sjda-input" data-sjda-mrgdst="1">' + optsHtml(mergeSheetState.dstId) + '</select></div>'
        + '<div data-sjda-mrgpreview="1">' + renderMergePreviewHtml(base, mergeSheetState.srcId, mergeSheetState.dstId) + '</div>',
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button><button class="sjda-btn sjda-btn-primary" data-sjda-mergeok="1">确认无损合并</button>',
    });
  }

  /* v4.0.0：不再有旧关系按钮（关系改为条目内编辑）—— 保留空实现，避免旧调用点报错。 */
  function syncHeadCounts() {}

  function curHeadHtml(base) {
    const cats = (base.cats || []).filter((c) => c.name !== REL_CAT_NAME);
    const n = cats.reduce((acc, c) => acc + ((c.items || []).filter((x) => x && !x.rel).length), 0);
    const nOff = cats.reduce((acc, c) => acc + countDisabled({ cats: [c] }), 0);
    const nRel = relItems(base).length;
    const allOpen = cats.length > 0 && cats.every((c) => !!UI.catOpen[c.id]);
    return `<div class="sjda-secthead">
      <span class="sjda-secttitle">固定 8 类 · ${n} 条设定 · ${nRel} 条关系${nOff ? ' · ' + nOff + ' 条停用（不注入）' : ''}</span>
      <span class="sjda-grow"></span>
      <button class="sjda-mini" data-sjda-localaudit="1" title="零 LLM 本地体检：重名、过宽触发词、缺必填、悬空关系、在场未建档">体检</button>
      <button class="sjda-mini" data-sjda-mergeopen="1" title="将同分类两条条目无损合并（全量迁移关系/地理/秘密知晓人）">合并</button>
      <button class="sjda-mini" data-sjda-graphopen="1" title="分视角关系图谱（角色 / 势力 / 器物 / 地理树）">图谱</button>
      ${cats.length ? `<button class="sjda-mini" data-sjda-toggleall="1" title="${allOpen ? '把所有分类收起' : '把所有分类展开（条目全文一次看完）'}">${allOpen ? '全部收起' : '全部展开'}</button>` : ''}
    </div>`;
  }

