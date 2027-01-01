  /* ---------- 面板关系操作（v4.0.0：固定关系；prompt 选对象 + 自由称谓）---------- */
  /* ---------- v4.0.2 关系双向称谓对话框（角色关系 / 势力关系） ----------
   * 两个方向各填一个称谓（都必填）；第二栏旁「同词」把第一栏一键抄过去。
   * 上下文记在 rlDlg：{ kind, a, b, isA, edit, oab, oba }。 */
  let rlDlg = null;
  function openRelLabelSheet(ctx) {
    if (!ctx) return;
    relAddDlg = null;
    rlDlg = ctx;
    const isEdit = !!ctx.edit;
    const body = ''
      + '<div class="sjda-sheetnote" style="margin-top:0">' + esc(ctx.hint || '') + '</div>'
      + '<div class="sjda-field">'
      + '<label class="sjda-flabel">对方是此人的什么<span class="sjda-freq">*</span><span class="sjda-formnote">如 同学 / 盟友</span></label>'
      + '<input class="sjda-input sjda-finput" data-sjda-rl-my placeholder="" value="' + esc(ctx.myLabel || '') + '">'
      + '</div>'
      + '<div class="sjda-field">'
      + '<label class="sjda-flabel">此人是对方的什么<span class="sjda-freq">*</span><span class="sjda-formnote">如 同桌 / 盟友；相同就点「同词」</span></label>'
      + '<div class="sjda-frow"><input class="sjda-input sjda-finput" data-sjda-rl-back placeholder="" value="' + esc(ctx.backLabel || '') + '">'
      + '<button class="sjda-btn" data-sjda-rlsame="1">同词</button></div>'
      + '</div>'
      + '<div class="sjda-sheeterr" data-sjda-rlerr="1"></div>';
    openSheet({
      title: (isEdit ? '改' : '添加') + (ctx.kind === 'role' ? '角色关系' : '势力关系'),
      body: body,
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button>'
        + '<button class="sjda-btn sjda-btn-primary" data-sjda-rlok="1">' + (isEdit ? '保存' : '添加') + '</button>',
    });
  }
  function relLabelSame() {
    const sh = sheetEl();
    if (!sh) return;
    const a = sh.querySelector('[data-sjda-rl-my]'), b = sh.querySelector('[data-sjda-rl-back]');
    if (!a || !b) return;
    const v = String(a.value || '').trim();
    if (!v) { toast('warning', '先填上面那栏（对方是此人的什么）。'); return; }
    b.value = v;
  }
  function relLabelErr(msg) {
    const sh = sheetEl();
    const e = sh ? sh.querySelector('[data-sjda-rlerr]') : null;
    if (!e) return;
    e.textContent = msg || '';
    e.style.display = msg ? 'block' : 'none';
  }
  function relLabelOk() {
    const sh = sheetEl();
    if (!sh || !rlDlg) return;
    const ia = sh.querySelector('[data-sjda-rl-my]'), ib = sh.querySelector('[data-sjda-rl-back]');
    const my = String((ia && ia.value) || '').trim();
    const back = String((ib && ib.value) || '').trim();
    if (!my) { relLabelErr('第一栏必填：对方是此人的什么（如 同学 / 盟友）'); return; }
    if (!back) { relLabelErr('第二栏也要填：此人是对方的什么（相同就点「同词」）'); return; }
    const d = rlDlg;
    const base = readBase();
    let r = null;
    if (d.edit) {
      const rc = relCatOf(base);
      const e = rc && (rc.items || []).find((x) => x && x.rel && x.rel.kind === d.kind
        && ((x.rel.a === d.a && x.rel.b === d.b) || (x.rel.a === d.b && x.rel.b === d.a))
        && String(x.rel.ab || '') === d.oab && String(x.rel.ba || '') === d.oba);
      if (!e) { relLabelErr('没找到这条关系（可能已被删除）。'); return; }
      const nAb = d.isA ? back : my, nBa = d.isA ? my : back;
      e.rel.ab = nAb; e.rel.ba = nBa;
      e.title = relTitle(titleOf(base, e.rel.a), titleOf(base, e.rel.b), nAb, nBa);
      r = { ok: true };
    } else {
      /* a=对方 b=此人：甲称(ab)=a 是 b 的 X=第一栏；乙称(ba)=b 是 a 的 Y=第二栏 */
      r = relUpsert(base, d.kind, d.a, d.b, my, back);
    }
    if (!r || !r.ok) { relLabelErr((r && r.why) || '关系没保存成功'); return; }
    rlDlg = null;
    closeSheet();
    writeBase(base); inject(); rerender();
    toast('success', r.existed ? '这条关系已经有了。' : (d.edit ? '已更新关系称谓。' : '关系已保存。'));
  }
  /* ---------- v4.0.3 加关系「选条目」对话框（不再打名字；只能从对应分类里选） ----------
   * 每个关系字段一枚规格：目标分类 / 二级 / 谁当 a（关系里的「甲」）/ 要填几栏称谓。
   * first:'target' = a 端是选中的条目；first:'self' = a 端是当前条目。 */
  const REL_PICK_SPEC = {
    affil:     { kind: 'affil',  cat: '势力组织', sub: '',     first: 'self',   labels: 1, title: '添加所属势力', lab: '身份 / 职位', labHint: '必填，如 学生 / 成员' },
    place:     { kind: 'place',  cat: '地理环境', sub: '',     first: 'self',   labels: 1, labOptional: true, title: '添加位置', editTitle: '更改位置', lab: '地点标签', labHint: '可留空，如 主校区 / 分校区 / 总部' },
    member:    { kind: 'affil',  cat: '角色',     sub: '人物', first: 'target', labels: 1, title: '添加主要成员', lab: '身份 / 职位', labHint: '必填，如 学生 / 成员' },
    own:       { kind: 'own',    cat: '器物',     sub: '',     first: 'target', labels: 0, title: '添加器物',     editTitle: '更换器物' },
    owner:     { kind: 'own',    cat: '角色',     sub: '人物', first: 'self',   labels: 0, title: '选择归属角色', editTitle: '更换归属角色' },
    master:    { kind: 'master', cat: '角色',     sub: '人物', first: 'self',   labels: 0, title: '选择主人',     editTitle: '更换主人' },
    pet:       { kind: 'master', cat: '角色',     sub: '动物', first: 'target', labels: 0, title: '添加宠物',     editTitle: '更换宠物' },
    aboutRole: { kind: 'about',  cat: '角色',     sub: '人物', first: 'self',   labels: 0, title: '关联人物',     editTitle: '更改关联人物' },
    aboutOrg:  { kind: 'about',  cat: '势力组织', sub: '',     first: 'self',   labels: 0, title: '关联势力',     editTitle: '更改关联势力' },
    aboutGeo:  { kind: 'about',  cat: '地理环境', sub: '',     first: 'self',   labels: 0, title: '关联地理环境', editTitle: '更改关联地理环境' },
    role:      { kind: 'role',   cat: '角色',     sub: '人物', first: 'target', labels: 2, title: '添加角色关系' },
    addr:      { kind: 'addr',   cat: '地理环境', sub: '',     first: 'self',   labels: 0, title: '选择常住地址', editTitle: '更换常住地址' },
    orgrel:    { kind: 'orgrel', cat: '势力组织', sub: '',     first: 'target', labels: 2, title: '添加势力关系' },
  };
  let relAddDlg = null;

  function relGeoPath(base, it) {
    return geoAncestors(base, it).map((x) => String(x.title || '').trim()).filter(Boolean)
      .concat([String(it.title || '').trim()]).join(' > ');
  }
  /* 关系里给玩家条目加标注（候选 / 关系行显示用；注入文本里不加，免 AI 把「（玩家）」当名字一部分）。 */
  function playerTagged(base, id, txt) {
    const loc = findItemById(base, id);
    return String(txt == null ? '' : txt) + ((loc && isPlayerItem(loc.item)) ? '（玩家）' : '');
  }
  function relPickCands(base, spec, selfId) {
    const c = (base.cats || []).find((x) => x.name === spec.cat);
    const def = catDef(spec.cat);
    const dsub = (def && def.defaultSub) || '';
    return ((c && c.items) || []).filter((x) => x && !x.rel && x.id !== selfId
      && (!spec.sub || String(x.sub || dsub) === spec.sub));
  }
  function openRelAddSheet(key, base, selfItem, cands, extra) {
    const spec = REL_PICK_SPEC[key];
    const oldT = (extra && extra.oldTargetId) || '';
    const oldLb = (extra && extra.oldLabel) || '';
    rlDlg = null;
    relAddDlg = { key: key, spec: spec, selfId: selfItem.id, oldTargetId: oldT, oldLabel: oldLb };
    const selfName = titleOf(base, selfItem.id) || '';
    const opts = '<option value="">（从下面选一个）</option>' + cands.map((it) => {
      const txt = spec.cat === '地理环境' ? relGeoPath(base, it) : (String(it.title || '') + (isPlayerItem(it) ? '（玩家）' : ''));
      return '<option value="' + esc(it.id) + '"' + (it.id === oldT ? ' selected' : '') + '>' + esc(txt) + '</option>';
    }).join('');
    let labHtml = '';
    if (spec.labels === 1) {
      labHtml = '<div class="sjda-field">'
        + '<label class="sjda-flabel">' + esc(spec.lab) + (spec.labOptional ? '' : '<span class="sjda-freq">*</span>') + '<span class="sjda-formnote">' + esc(spec.labHint || '') + '</span></label>'
        + '<input class="sjda-input sjda-finput" data-sjda-rl-one placeholder="" value="' + esc(oldLb) + '">'
        + '</div>';
    } else if (spec.labels === 2) {
      labHtml = '<div class="sjda-field">'
        + '<label class="sjda-flabel">对方是此人的什么<span class="sjda-freq">*</span><span class="sjda-formnote">如 同学 / 盟友</span></label>'
        + '<input class="sjda-input sjda-finput" data-sjda-rl-my placeholder="">'
        + '</div>'
        + '<div class="sjda-field">'
        + '<label class="sjda-flabel">此人是对方的什么<span class="sjda-freq">*</span><span class="sjda-formnote">如 同桌 / 盟友；相同就点「同词」</span></label>'
        + '<div class="sjda-frow"><input class="sjda-input sjda-finput" data-sjda-rl-back placeholder="">'
        + '<button class="sjda-btn" data-sjda-rlsame="1">同词</button></div>'
        + '</div>';
    }
    const subTxt = spec.cat + (spec.sub ? ' · ' + spec.sub : '');
    openSheet({
      title: oldT ? (spec.editTitle || ('改' + spec.title)) : spec.title,
      body: '<div class="sjda-sheetnote" style="margin-top:0">' + (oldT ? '改「' : '给「') + esc(selfName) + '」' + (oldT ? '的这条关系' : '添加关系') + '：只列出「' + esc(subTxt) + '」里已有的条目（要去别处先建）。</div>'
        + '<div class="sjda-field">'
        + '<label class="sjda-flabel">选择条目<span class="sjda-freq">*</span></label>'
        + '<select class="sjda-input sjda-finput" data-sjda-rl-target>' + opts + '</select>'
        + '</div>'
        + labHtml
        + '<div class="sjda-sheeterr" data-sjda-rlerr="1"></div>',
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button>'
        + '<button class="sjda-btn sjda-btn-primary" data-sjda-rladdok="1">' + (oldT ? '保存' : '添加') + '</button>',
    });
  }
  function relAddOk() {
    const sh = sheetEl();
    if (!sh || !relAddDlg) return;
    const d = relAddDlg, spec = d.spec;
    const sel = sh.querySelector('[data-sjda-rl-target]');
    const targetId = sel ? String(sel.value || '') : '';
    if (!targetId) { relLabelErr('先从列表里选一个条目。'); return; }
    const base = readBase();
    const locT = findItemById(base, targetId);
    if (!locT) { relLabelErr('选中的条目不存在了（可能刚被删）。'); return; }
    const one = sh.querySelector('[data-sjda-rl-one]');
    const myEl = sh.querySelector('[data-sjda-rl-my]');
    const bkEl = sh.querySelector('[data-sjda-rl-back]');
    const oneV = String((one && one.value) || '').trim();
    const my = String((myEl && myEl.value) || '').trim();
    const back = String((bkEl && bkEl.value) || '').trim();
    if (spec.labels === 1 && !spec.labOptional && !oneV) { relLabelErr('「' + spec.lab + '」必填，如 学生 / 成员'); return; }
    if (spec.labels === 2) {
      if (!my) { relLabelErr('第一栏必填：对方是此人的什么（如 同学 / 盟友）'); return; }
      if (!back) { relLabelErr('第二栏也要填：此人是对方的什么（相同就点「同词」）'); return; }
    }
    const oldT = d.oldTargetId || '';
    const sameTarget = !!oldT && targetId === oldT;
    if (sameTarget && spec.kind !== 'place') { relLabelErr('选的还是原来那一个；要删请点「删」。'); return; }
    const selfId = d.selfId;
    const aId = spec.first === 'target' ? targetId : selfId;
    const bId = spec.first === 'target' ? selfId : targetId;
    const ab = spec.labels === 1 ? oneV : (spec.labels === 2 ? my : '');
    const ba = spec.labels === 2 ? back : '';
    /* 先校验新端点合法（免得删了旧的却建不上新的）。 */
    const locA = findItemById(base, aId), locB = findItemById(base, bId);
    if (!locA || !locB || !relEndsOk(spec.kind, locA, locB)) {
      relLabelErr('这两个条目之间不允许「' + ((REL_DEFS[spec.kind] && REL_DEFS[spec.kind].label) || spec.kind) + '」关系。');
      return;
    }
    if (oldT && !sameTarget) {
      const oldA = spec.first === 'target' ? oldT : selfId;
      const oldB = spec.first === 'target' ? selfId : oldT;
      const rd = relDelete(base, spec.kind, oldA, oldB, '', '', { noFx: true });
      if (!rd || !rd.ok) { relLabelErr('原来的关系找不到了（可能已被删）。'); return; }
    }
    const r = relUpsert(base, spec.kind, aId, bId, ab, ba);
    if (!r || !r.ok) { relLabelErr((r && r.why) || '关系没保存成功'); return; }
    relAddDlg = null;
    closeSheet();
    writeBase(base); inject(); rerender();
    if (spec.kind === 'place') {
      const mg = (r.names || []).map((x) => x.from + ' → ' + x.to);
      if (mg.length) { toast('success', '位置已保存，并按地理层级合并：' + mg.join('；')); return; }
      if (r.absorbed) {
        const t = ((r.names || [])[0] || {}).to || '';
        toast('success', t ? '已有更具体的地点（' + t + '），这条位置已并入。' : '已有更具体的地点，这条位置已并入。');
        return;
      }
    }
    toast('success', oldT ? '已更改关系。' : (r.existed ? '这条关系已经有了。' : '关系已保存。'));
  }
  function panelRelAdd(key, itemId) {
    /* v4.0.1（方案 A）：新建页直接点「＋ 添加xx」→ 先按「添加」同一套校验落盘（拿 id），再选关系。 */
    if (!itemId) {
      const nid0 = saveItemV2({ keepEdit: true });
      if (!nid0 || typeof nid0 !== 'string') return;
      itemId = nid0;
    }
    const spec = REL_PICK_SPEC[key];
    if (!spec) { toast('warning', '不认的关系类型。'); return; }
    const base = readBase();
    const loc = findItemById(base, itemId);
    if (!loc) { toast('warning', '找不到这一条设定（可能已被删除）。'); return; }
    const cands = relPickCands(base, spec, loc.item.id);
    if (!cands.length) {
      toast('warning', '还没有可选的「' + spec.cat + (spec.sub ? ' · ' + spec.sub : '') + '」条目 —— 先去建一个，再回来加关系。');
      return;
    }
    openRelAddSheet(key, base, loc.item, cands);
  }
  function panelRelDel(attrVal) {
    const parts = String(attrVal || '').split('|');
    const kind = parts[0] || '';
    const a = parts[1] || '', b = parts[2] || '';
    const ab = decodeURIComponent(parts[3] || '');
    const ba = decodeURIComponent(parts[4] || '');
    const base = readBase();
    const r = relDelete(base, kind, a, b, ab, ba);
    if (!r.ok) { toast('warning', r.why || '没找到这条关系'); return; }
    writeBase(base); inject(); rerender();
    toast('success', '已删除关系（可在「最近删除」里恢复）。');
  }
  function panelRelEdit(attrVal) {
    const parts = String(attrVal || '').split('|');
    const kind = parts[0] || '';
    if (kind === 'role' || kind === 'orgrel') {
      /* v4.0.2：改名走同一个双向称谓对话框（预填当前两栏）。attr = kind|a|b|enc(ab)|enc(ba)。 */
      const a = parts[1] || '', b = parts[2] || '';
      const oab = decodeURIComponent(parts[3] || '');
      const oba = decodeURIComponent(parts[4] || '');
      const base = readBase();
      const selfId0 = parts[5] || UI.itemId || a;
      const isA0 = selfId0 === a;
      const otherId0 = isA0 ? b : a;
      const selfName0 = titleOf(base, selfId0) || '';
      const otherName0 = titleOf(base, otherId0) || '';
      openRelLabelSheet({
        kind: kind, a: a, b: b, isA: isA0, edit: true, oab: oab, oba: oba,
        myLabel: isA0 ? oba : oab, backLabel: isA0 ? oab : oba,
        hint: '改「' + selfName0 + '」与「' + otherName0 + '」的关系：两个方向各填一个称谓（可以不同）。',
      });
      return;
    }
    if (REL_PICK_SPEC[kind] && kind !== 'affil') {
      /* v4.0.4：own / owner / master / pet / about* 的「改」= 换对象（选条目框预选当前）。 */
      const selfId = parts[1] || '', otherId = parts[2] || '';
      const base = readBase();
      const locS = findItemById(base, selfId), locT = findItemById(base, otherId);
      if (!locS || !locT) { toast('warning', '这条关系已失效（条目可能被删了）。'); return; }
      const spec = REL_PICK_SPEC[kind];
      const cands = relPickCands(base, spec, selfId);
      if (!cands.length) { toast('warning', '还没有可选的「' + spec.cat + (spec.sub ? ' · ' + spec.sub : '') + '」条目。'); return; }
      const extra = { oldTargetId: otherId };
      if (kind === 'place') {
        const row0 = (relIndex(base).placeBy[selfId] || []).find((x) => x.id === otherId);
        extra.oldLabel = row0 ? (row0.label || '') : '';
      }
      openRelAddSheet(kind, base, locS.item, cands, extra);
      return;
    }
    const selfId = parts[1] || '', otherId = parts[2] || '';
    if (kind !== 'affil') { toast('info', '这一种关系请删掉后重加（称谓是双向的）。'); return; }
    const base = readBase();
    const cur = relIndex(base).affilBy[selfId] || [];
    const row = cur.find((x) => x.id === otherId);
    openPromptSheet({
      title: '身份 / 职位',
      label: '身份 / 职位',
      value: row ? (row.label || '') : '',
      placeholder: '如 学生 / 成员',
      okText: '保存',
      onOk: (v) => {
        const label = String(v || '').trim();
        if (!label) return '身份/职位必填，如 学生';
        return () => {
          const b2 = readBase();
          const r = relUpsert(b2, 'affil', selfId, otherId, label, '');
          if (!r.ok) { toast('warning', r.why || '没保存成功'); return; }
          writeBase(b2); inject(); rerender();
          toast('success', '已更新身份 / 职位。');
        };
      },
    });
  }


  /* 设定方向（2026-12-04 由「剧情方向」改造）。
   * 语义换了，键也换：旧 sjda_plot_dirs 存的是"这几轮往哪走"，
   * 搬进新语义会读成"要做的事"，全是错的 —— 所以**不复用、不迁移**。
   *
   * 一条 = 一句话 + 可选分类 + 可选条数：
   *   text  想建成什么（「城南医院需要外科医生，要求女性」）
   *   cat   落到哪个分类（空 = 由 AI 判断）
   *   need  要几条（0 = 不限）
   *   done  作者手动勾「已达成」—— 脚本没有语义判断力，不猜
   */
  /* v2.33.1：**稳定 id**（同一文本永远同一 id）—— 设定方向条目录入时缺 id 用它兜底。 */
  function prefIdOf(text) {
    let h = 5381;
    const s = String(text);
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) & 0x7fffffff;
    return 'p' + h.toString(36);
  }
  const GOAL_KEY = 'sjda_setgoals';
  const GOAL_TEXT_MAX = 120;           // 一条方向的文本上限（一句话的规划，不写成设定）

  /* 第几条 AI 回复（从 0 起）。纯函数，只读 chat。 */
  function aiDepth() {
    const arr = ctx().chat;
    if (!Array.isArray(arr)) return 0;
    let n = 0;
    for (const m of arr) if (m && !m.is_user) n++;
    return n;
  }

  /* 一条目标是否还在跟踪：没关掉、没手动勾达成、也没被自动判定达成。
   * ⚠️ 用 done 而不是删掉 —— 建完的目标留着能查"当初要的是什么"。 */
  function goalAlive(g) {
    if (!g) return false;
    if (g.on === false) return false;
    if (g.done === true) return false;
    if (goalAutoDone(g)) return false;
    return true;
  }

  function normGoals(o) {
    const src = (o && typeof o === 'object') ? o : {};
    const list = [];
    for (const x of (Array.isArray(src.list) ? src.list : [])) {
      if (!x || typeof x !== 'object') continue;
      const text = String(x.text == null ? '' : x.text).trim().slice(0, GOAL_TEXT_MAX);
      if (!text) continue;
      /* v2.2.0 / v3.2.0：方向分三类 —— build 建条目 / modify 改条目 / auto 自动判断（AI 自己决定新建还是修改）。
       * 老数据没有 kind → build，一字不改。modify 用 target（条目标题）锁定要改哪条；
       * auto 的 target 可选（填了优先改它，留空由 AI 找）。同一目标只留一个修改方向（后加的丢弃）。 */
      const kindRaw = String(x.kind || '');
      const kind = (kindRaw === 'modify') ? 'modify' : (kindRaw === 'auto' ? 'auto' : 'build');
      const cat = String(x.cat == null ? '' : x.cat).trim().slice(0, 24);
      const sub = String(x.sub == null ? '' : x.sub).trim().slice(0, 24);
      const target = (kind !== 'build')
        ? String(x.target == null ? '' : x.target).trim().slice(0, 24) : '';
      const dupKey = (kind === 'modify') ? ('M|' + cat + '|' + (target || text))
        : (kind === 'auto') ? ('A|' + cat + '|' + (sub ? sub + '|' : '') + text) : ('B|' + cat + '|' + sub + '|' + text);
      if (list.some((y) => y._dup === dupKey)) continue;
      const item = {
        /* id 只在"改 / 删 / 启停 / 勾完成"时需要。老数据没有 → 用文本派生的稳定 id
         *（不能用 newId()：每次读都换一个，按钮点了就对不上目标）。 */
        id: String(x.id == null ? '' : x.id).trim() || prefIdOf(dupKey),
        kind: kind,
        text: text,
        cat: cat,
        /* modify / auto 不受「要几条」约束（改写或自动判断不是纯新建），归一化时清零。 */
        need: (kind !== 'build') ? 0 : Math.max(0, Math.min(99, parseInt(x.need, 10) || 0)),
        on: x.on !== false,
        done: x.done === true,
        from: Math.max(0, parseInt(x.from, 10) || 0),
        /* 建设类计数基线（v3.1.1）：need 是「这个方向要新增几条」——原有条目不算进度。
         * -1 = 老数据（首次读取时用当前分类条数补作基线，见 readGoals）。 */
        base: (kind !== 'build') ? 0
          : ((x.base == null || x.base === '') ? -1 : Math.max(0, parseInt(x.base, 10) || 0)),
        _dup: dupKey,
      };
      /* 稀疏存储：target 只服务修改 / 自动判断类（老文件格式不变，build 条目不长这个字段）。 */
      if (kind !== 'build' && target) item.target = target;
      /* v4.0.0：二级（角色·人物 / 势力组织·宗门帮派…）；稀疏存储，空不写。 */
      if (sub) item.sub = sub;
      list.push(item);
    }
    /* _dup 只活在归一化内部（去重键），落盘前剥掉 —— 老数据归一化后再写回不会多个字段。 */
    for (const y of list) delete y._dup;
    return { v: 4, list: list };
  }
  function readGoals() {
    let out;
    try {
      const raw = meta()[GOAL_KEY];
      if (typeof raw !== 'string' || !raw) return normGoals(null);
      const parsed = JSON.parse(raw);
      /* v3.1.1 迁移：老数据的建设类方向没有 base（计数基线）→ 用当前分类条数补上。
       * 只把 base 写回原始结构（不重排 / 不补 kind 字段），老文件其余原样不动。
       * 这样「原分类已有 1 条 + 选择新增 1 条」不会再被当成已够而什么都不建。 */
      let dirty = false;
      if (parsed && Array.isArray(parsed.list)) {
        for (const src of parsed.list) {
          if (!src || typeof src !== 'object') continue;
          if (src.kind === 'modify' || src.kind === 'auto') continue;
          if (src.base == null || src.base === '') {
            const t = String(src.text == null ? '' : src.text).trim();
            if (!t) continue;
            src.base = goalCatCount(String(src.cat == null ? '' : src.cat).trim().slice(0, 24), String(src.sub == null ? '' : src.sub).trim().slice(0, 24));
            dirty = true;
          }
        }
      }
      out = normGoals(parsed);
      if (dirty) {
        try {
          meta()[GOAL_KEY] = JSON.stringify(parsed);
          schedulePersist();
        } catch (e) { /* 迁移写回失败不影响本次读取 */ }
      }
    } catch (e) { warn('解析设定方向失败（按空处理，不覆盖原文）', e); return normGoals(null); }
    return out;
  }
  function writeGoals(d) {
    try { meta()[GOAL_KEY] = JSON.stringify(normGoals(d)); schedulePersist(); }
    catch (e) { warn('写设定方向失败', e); }
  }

  /* 某分类下的非关系条目数（建设方向的进度基线用）。 */
  function goalCatCount(catName, subName) {
    const nm = String(catName || '').trim();
    if (!nm) return 0;
    const c = ((readBase().cats) || []).find((x) => String(x.name || '').trim() === nm);
    if (!c) return 0;
    let items = (c.items || []).filter((it) => it && !it.rel && !isPlayerItem(it));
    const sn = String(subName || '').trim();
    /* 地理环境按整类（含各级子条目）计；其余按 (分类, 二级)。 */
    if (sn && nm !== '地理环境') items = items.filter((it) => String(it.sub || '') === sn);
    return items.length;
  }
  /* 目标在某分类下的新增进度（v3.1.1：need 是「这个方向要新增几条」——
   * 原有条目不算进度，避免「原分类已有 1 条 + 选择生成 1 条」被误判已够而什么都不建）。 */
  function goalProgress(g) {
    if (!g.cat) return null;
    const c = ((readBase().cats) || []).find((x) => String(x.name || '').trim() === String(g.cat).trim());
    if (!c) return { n: 0, base: 0, added: 0, exists: false };
    let items = (c.items || []).filter((it) => it && !it.rel && !isPlayerItem(it));
    const sn = String(g.sub || '').trim();
    if (sn && String(g.cat).trim() !== '地理环境') items = items.filter((it) => String(it.sub || '') === sn);
    const n = items.length;
    const b = Number(g.base);
    const base = Math.max(0, Math.min(n, Number.isFinite(b) && b >= 0 ? b : 0));
    return { n: n, base: base, added: Math.max(0, n - base), exists: true };
  }
  /* 建设类方向是否已自动达成：该分类里「新建出来的条数」够了。
   * 用「衍生」而不是写死 done：删条目 / 回滚让条数掉回去时，方向会自动恢复跟踪。 */
  function goalAutoDone(g) {
    if (!g || g.kind !== 'build') return false;
    if (!g.cat || !g.need) return false;
    const pr = goalProgress(g);
    return !!(pr && pr.added >= g.need);
  }
  /* 修改类方向的当前条目（帮 AI 定位分类 / 现有正文；目标不在设定里时返回 null）。 */
  function goalTargetInfo(g) {
    const t = String(g && g.target != null ? g.target : '').trim();
    if (!t) return null;
    for (const c of (readBase().cats || [])) {
      if (g.cat && String(c.name || '').trim() !== String(g.cat).trim()) continue;
      for (const it of (c.items || [])) {
        if (!it || it.rel) continue;
        if (g.sub && String(it.sub || '') !== String(g.sub)) continue;
        if (String(it.title || '').trim() === t) return { cat: String(c.name || ''), item: it };
      }
    }
    return null;
  }

  /* v3.2.1：设定方向需要的「相关现有条目全文」。
   * 为什么要单独注入：<world_auto> 只注入命中触发词的条目 —— 目标条目未必在其中，
   * AI 看不到全文时写 `~ 分类｜标题｜正文:新正文` 只能凭残影整段覆盖（把原设定写丢）。
   * 取哪些：修改类 / 自动判断（填了目标）→ 目标条目全文；建设类 / 自动判断 → 目标分类下全部条目全文；
   * 自动判断没填分类 / 目标找不到 → 全部条目。去重 + 总量上限（超了截断并写明还有几条没列）。 */
  function goalContextText() {
    const goals = readGoals().list.filter(goalAlive);
    if (!goals.length) return '';
    const base = readBase();
    const picked = [];
    const seen = new Set();
    const addItem = (catName, it) => {
      if (!it || it.rel || !isItemOn(it)) return;
      const key = String(catName) + '|' + String(it.id || it.title || '');
      if (seen.has(key)) return;
      seen.add(key);
      picked.push({ cat: String(catName || ''), item: it });
    };
    const addCat = (catName) => {
      for (const c of (base.cats || [])) {
        if (catName && String(c.name || '').trim() !== String(catName).trim()) continue;
        for (const it of (c.items || [])) addItem(c.name, it);
      }
    };
    for (const g of goals) {
      if (g.kind === 'modify' || (g.kind === 'auto' && g.target)) {
        const info = goalTargetInfo(g);
        if (info) addItem(info.cat, info.item);
        else addCat(g.cat);                 // 目标没找到：把该分类（或全部）给它看
      } else if (g.cat) {
        addCat(g.cat);
      } else if (g.kind === 'auto' || g.kind === 'build') {
        addCat('');
      }
    }
    if (!picked.length) return '';
    const CAP = 6000;
    const out = ['【相关现有条目（改 ~ 只改写出来的字段；保留仍成立的内容，别拿残缺印象把整条写丢）】'];
    let used = 0, cut = 0;
    for (const x of picked) {
      const title = String(x.item.title || '');
      const fl = itemFieldLines(x.cat, x.item);
      const block = '· 分类「' + x.cat + (x.item.sub ? '·' + x.item.sub : '') + '」｜标题「' + title + '」\n'
        + (fl.length ? fl.map((f) => '  ' + f.k + '：' + String(f.v).replace(/\n/g, '\n      ')).join('\n') : '  （还没填字段）');
      if (used + block.length > CAP && out.length > 1) { cut++; continue; }
      out.push(block);
      used += block.length;
    }
    if (cut) out.push('（还有 ' + cut + ' 条未列出 —— 本次先只处理已列出的）');
    return out.join('\n');
  }

  /* 生效中的目标（每行写清要做什么）。
   * ⚠️ 刻意**不写"还剩几轮""本轮走一小段"** —— 那是剧情的写法。
   * 设定方向是前瞻性的：它要求的是"把这些东西建出来"，
   * 不要求正文这一轮用它、更不要求剧情围着它转。 */
  function goalCatLabel(g) {
    const c = String((g && g.cat) || '').trim();
    const sb = String((g && g.sub) || '').trim();
    return c ? (c + (sb ? '·' + sb : '')) : '';
  }
  function goalLines() {
    const lines = [];
    for (const g of readGoals().list) {
      if (!goalAlive(g)) continue;
      /* ⚠️ 不要写成 `[分类]`：模型会把这个前缀照抄进 `+` 行（真机上已经这么干了），
       * 于是分类和标题粘成一个字段，整条被挡。用「分类「X」：」这种不像操作行的写法。 */
      if (g.kind === 'auto') {
        /* 自动判断类（v3.2.0）：作者只写要求，AI 自己看 <world_auto> 决定新建还是修改；
         * 做完写 ! 行报达成，脚本自动标记（完成判定归 AI 报告 + 脚本落 done）。 */
        const info = (g.target ? goalTargetInfo(g) : null);
        const gLabel0 = goalCatLabel(g);
        let line = '· 自动判断' + (gLabel0 ? ('「' + gLabel0 + '」') : '') + '：' + g.text;
        if (g.target) {
          line += '（目标条目「' + g.target + '」'
            + (info ? ('在分类「' + info.cat + '」——全文见下方相关现有条目') : '在设定里还没找到') + '）';
        } else {
          line += '（现有条目全文见下方相关现有条目）';
        }
        line += ' —— 先看相关现有条目：有能直接满足它的就用 ~ 改写它，没有就用 + 新建'
          + '（自己判断该新建还是修改）；~ 只改写出来的字段（先看全文，其余字段保留）；'
          + '满足后在 <world_edit> 里写一行 `! 设定方向｜' + g.text.replace(/[｜|]/g, ' ') + '｜达成`（脚本自动标记已达成）。';
        lines.push(line);
        continue;
      }
      if (g.kind === 'modify') {
        /* 修改类：锁定一个已有条目 + 改成什么样。AI 用 ~ 行执行（不占新增额度）；
         * 成功改写目标条目后由脚本自动标记达成（v3.1.1）。 */
        const info = goalTargetInfo(g);
        const catNow = goalCatLabel(g) || (info ? info.cat : '');
        const cur = info
          ? ('（分类「' + info.cat + '」；该条目全文见下方相关现有条目）')
          : '（设定里还没找到叫「' + (g.target || '?') + '」的条目 —— 找不到就先用 + 新建它，再改）';
        lines.push('· 改' + (catNow ? ('「' + catNow + '」') : '') + '「' + (g.target || '未填目标')
          + '」：' + g.text + '。' + cur
          + ' —— 用 ~ 改写这一条目（~ ' + (catNow || '分类') + '｜' + (g.target || '标题')
          + '｜字段:新值），只改写出来的字段（先读全文，其余字段保留不要写丢）；不占新增额度；改到位后自动标记已达成。');
        continue;
      }
      const gLabel = goalCatLabel(g);
      let line = '· ' + (gLabel ? ('分类「' + gLabel + '」：') : '') + g.text;
      if (g.need) {
        const pr = goalProgress(g);
        line += '（要新增 ' + g.need + ' 条' + (pr
          ? ('；已新增 ' + pr.added + ' 条' + (pr.added >= g.need ? '' : ('，还差 ' + (g.need - pr.added) + ' 条'))
            + '；该分类原有条目不算进度')
          : '') + '）';
      }
      lines.push(line);
    }
    return lines;
  }

  /* 本轮是否有设定方向在跟踪 —— 主 API 新增额度的闸门。
   * 有目标 = 作者明确要建新条目，额度放宽到 WE_MAX_NEW（5 条）；没有 = WE_BASE_NEW（3 条，不是 0，见 v1.6.1）。 */
  function goalActive() {
    return readGoals().list.some(goalAlive);
  }

  /* 设定方向块。独立槽位（key sjda_goal）。
   *
   * 与剧情层的分工：
   *   <plot>          作者口味 —— 影响"怎么写"
   *   <setting_goal>  作者要的设定 —— 影响"建什么"
   * 两者都不要求 AI 在正文里"演出来"。区别是前者影响每一句的写法，
   * 后者只影响记录时补哪些条目。
   *
   * ⚠️ 文案要害：必须让模型分清"建设定"与"写剧情"。
   *   写成"本轮要推进这个目标"→ 它会在正文里硬塞情节（v1.4 的方向就是这么用的）；
   *   写成"这是设定，正文不必用"→ 它可能根本不建。
   * 所以主句是**建**（真的建出来），副句才是**不必演**（别为它硬加戏）。 */
  function goalBlock() {
    const lines = goalLines();
    if (!lines.length) return '';
    const ctxText = goalContextText();
    return ['<setting_goal>',
      '（作者要**预先建好 / 改好**的设定（标「改」的是要改好的条目；标「自动判断」的是要 AI 自己决定新建还是修改）。'
      + '正文照常自然推进 —— 不必为了它们让谁特意出场、也不必特意提起；'
      + '但设定要**真的建出来 / 改到位**：这是**每轮必做**，写完正文前先逐条核对下面的方向与 <world_auto> 里的现有条目，'
      + '缺的用 + 新建、不符的用 ~ 改写；**即使正文没有出现新名字 / 没有变化，也不能跳过。**）',
      '做法：每轮顺手补 1~3 条，直到够数（一轮至少交付一条进度）。先看 <world_auto> 与下面的「相关现有条目全文」里有没有 —— '
      + '已有的用 ~ 补全或修正，没有的用 + 新建；标明条数的按「要新增」的条数补（原有条目不算进度）；'
      + '没标条数 / 没分类的按目标含义建到满足为止。标「改」的方向：用 ~ 改写对应条目（不受新增额度限制），改到位为止。'
      + '标「自动判断」的方向：自己看相关现有条目 —— 已有能直接满足它的就 ~ 改写它，没有就 + 新建；满足后**必须**写 ! 行报达成。'
      + '⚠️ `~` 只改写出来的字段（其余字段保留）；改写前先读下方相关现有条目，别把整条压成一句。',
      '完成：条数够 / 目标条目已被改写的方向由脚本**自动标记「已达成」**并停止出现；'
      + '「自动判断」类做完请写 `! 设定方向｜方向原文｜达成`（脚本据此自动标记，不用作者手动勾）；'
      + '若你认为其它方向已满足但没被自动识别，也写这一行。',
      '目标：',
      lines.join('\n'),
      ctxText,
      '</setting_goal>'].filter(Boolean).join('\n');
  }

  /* 挑条目存**基础模板**时，把「两端都在选中集合里」的关系一起带上（v2.4）。
   * 只选了一端就不带：另一半不在模板里，带过去就是"对方已删除"。 */
  function relsForPicked(base, ids) {
    if (!ids || !ids.size) return null;
    const rc = (base.cats || []).find((c) => String(c.name || '') === REL_CAT_NAME);
    if (!rc) return null;
    const items = (rc.items || []).filter((it) => it && it.rel
      && ids.has(String(it.rel.a || '')) && ids.has(String(it.rel.b || '')));
    if (!items.length) return null;
    return { id: newId(), name: REL_CAT_NAME, items: items.map((x) => JSON.parse(JSON.stringify(x))) };
  }

  function delItem(catId, itemId) {
    const base = readBase();
    const c = findCat(base, catId);
    if (!c) return;
    const item = (c.items || []).find((x) => x && x.id === itemId);
    if (!item) return;
    const r = deleteItemCascade(base, c.name, item, {});
    if (UI.itemId === itemId) { UI.itemId = null; }
    writeBase(base); inject(); rerender();
    toast('success', '已删除' + (r.removed.length > 1 ? '整棵子树共 ' + r.removed.length + ' 条' : '条目')
      + '（可在「最近删除」里恢复）' + (r.rels ? ' 连带删除 ' + r.rels + ' 条关联关系。' : ''));
  }

  /* --- 排序：同层相邻交换 --- */
  function moveInArray(arr, from, to) {
    if (from < 0 || to < 0 || from >= arr.length || to >= arr.length) return false;
    const [x] = arr.splice(from, 1);
    arr.splice(to, 0, x);
    return true;
  }

  function moveItem(catId, itemId, dir) {
    const base = readBase();
    const c = findCat(base, catId);
    if (!c) return;
    const arr = c.items || [];
    const it = arr.find((x) => x && x.id === itemId);
    if (!it || isPlayerItem(it)) return;
    const def = catDef(c.name);
    /* v6.5.0：同 sub 组内移动，并跳过玩家条目（玩家条目固定不动） */
    const groupKey = (x) => (def && def.subs ? String(x.sub || '') : '');
    const peers = arr.filter((x) => x && !x.rel && !isPlayerItem(x) && groupKey(x) === groupKey(it));
    const pi = peers.indexOf(it);
    const pj = pi + dir;
    if (pi < 0 || pj < 0 || pj >= peers.length) return;
    const other = peers[pj];
    const i = arr.indexOf(it), j = arr.indexOf(other);
    if (i < 0 || j < 0) return;
    arr[i] = other; arr[j] = it;
    writeBase(base); inject(); rerender();
  }

  /* --- 导出 / 导入（v2 便携格式）---
   * 导出：{ 版本:2, 分类:[{名称, 条目:[{标题, 二级?, 上级?, 字段{…}, 触发词?, 粘性?, 跟随?, 停用?, 锁定?}]}], 关系:[…] }
   * 导入：只收 版本 2（v1 → 报错并指路桌面编辑器）；全有或全无（任一错误拒收并列出全部错误）。 */
  /* v6.13.0：秘密导出（知晓人 ID → 标题/宏）与导入原始规整 */
  function secretsToPortable(base, it) {
    if (!it || !Array.isArray(it.secrets) || !it.secrets.length) return [];
    const secs = normSecrets(it.secrets, it.id);
    const out = [];
    for (const s of secs) {
      const knowNames = [];
      for (const kid of (s.knowIds || [])) {
        if (!kid || kid === it.id) continue;
        const loc = findItemById(base, kid);
        if (!loc || !loc.item || loc.cat !== '角色') continue;
        if (!isPlayerItem(loc.item) && String(loc.item.sub || defaultSub('角色')) !== '人物') continue;
        const nm = String(loc.item.title || '').trim() || (isPlayerItem(loc.item) ? PLAYER_DEFAULT_NAME : '');
        if (nm && knowNames.indexOf(nm) < 0) knowNames.push(nm);
      }
      const one = { 内容: s.text };
      if (knowNames.length) one.知晓人 = knowNames;
      if (s.knowNote) one.知晓备注 = s.knowNote;
      out.push(one);
    }
    return out;
  }
  function bindImportedSecrets(base, pendingList) {
    if (!Array.isArray(pendingList) || !pendingList.length) return;
    const pl = playerOf(base);
    const roleCat = (base.cats || []).find((c) => c && c.name === '角色');
    const humans = ((roleCat && roleCat.items) || []).filter((x) =>
      x && !x.rel && !isPlayerItem(x) && String(x.sub || defaultSub('角色')) === '人物');
    for (const ent of pendingList) {
      const target = ent && ent.item;
      const raw = ent && ent.raw;
      if (!target || !Array.isArray(raw) || !raw.length) continue;
      const built = [];
      for (const s0 of raw) {
        if (!s0 || typeof s0 !== 'object') continue;
        const text = stripRefs(s0.内容 != null ? s0.内容 : s0.text).replace(/\r\n?/g, ' ').replace(/\n+/g, ' ').trim().slice(0, SECRET_TEXT_MAX);
        if (!text) continue;
        const knowIds = [];
        const notes = [];
        const rawNote = s0.知晓备注 != null ? s0.知晓备注 : s0.knowNote;
        if (rawNote) {
          for (const p of String(rawNote).split(/[,，、;；]/)) {
            const pn = p.trim();
            if (pn && notes.indexOf(pn) < 0) notes.push(pn);
          }
        }
        const rawKnow = Array.isArray(s0.知晓人) ? s0.知晓人 : [];
        for (const nm0 of rawKnow) {
          const nm = String(nm0 == null ? '' : nm0).trim();
          if (!nm || /^(仅本人|本人|自己|无|无人)$/.test(nm)) continue;
          let hitId = '';
          if (pl && titleHitsItem(pl, nm)) hitId = pl.id || PLAYER_ID;
          else {
            const hits = humans.filter((x) => String(x.title || '').trim() === nm);
            if (hits.length === 1) hitId = hits[0].id;
          }
          if (hitId) {
            if (hitId !== target.id && knowIds.indexOf(hitId) < 0) knowIds.push(hitId);
          } else if (notes.indexOf(nm) < 0) {
            notes.push(nm);
          }
        }
        built.push({ id: s0.id || newId('sec|' + target.id + '|' + normSecretTextKey(text)), text, knowIds, knowNote: normSecretNote(notes.join('、')) });
      }
      const secs = normSecrets(built, target.id);
      if (secs.length) target.secrets = secs;
    }
  }

  /* 玩家 → 便携 `玩家` 对象（v5.0.0）：身份字段 + 金钱（币种/账户/负债，金额用可读表达式）+ 物品；关系仍在 关系 数组里按名称引用 */
  function playerToPortable(base, pl) {
    const ext = normPlayerExt(pl.playerExt);
    const o = { 名称: String(pl.title || '').trim() || PLAYER_DEFAULT_NAME };
    const F = pl.fields || {};
    for (const fd of PLAYER_FIELDS) {
      const k = fd.k;
      const v = String(F[k] == null ? '' : F[k]);
      if (v.trim()) o[k] = v;
    }
    if (Array.isArray(pl.trigger) && pl.trigger.length) o.触发词 = pl.trigger.slice();
    if (pl.sticky != null && pl.sticky !== '') o.粘性 = pl.sticky;
    const pSecs = secretsToPortable(base, pl);
    if (pSecs.length) o.秘密 = pSecs;
    const m = ext.money;
    const curById = {}; for (const c of m.currencies) curById[c.id] = c;
    const baseCur = curById[m.base] || m.currencies[0] || null;
    if (m.currencies.length) {
      const mo = { 币种: m.currencies.map((c) => {
        const co = { 名称: c.name, 单位: c.units.map((u) => ({ 名称: u.name, 进位: u.step })) };
        if (c.symbol) co.符号 = c.symbol;
        if (!baseCur || c.id !== baseCur.id) co.汇率 = c.rate;
        return co;
      }) };
      if (baseCur) mo.基准币种 = baseCur.name;
      if (m.accounts.length) mo.账户 = m.accounts.map((a) => { const c = curById[a.cur]; return { 名称: a.name, 币种: c ? c.name : '', 余额: c ? fmtMoney(c, a.balance) : String(a.balance) }; });
      if (m.debts.length) mo.负债 = m.debts.map((d) => {
        const c = curById[d.cur]; const one = { 债主: d.creditor, 金额: c ? fmtMoney(c, d.amount) : String(d.amount) };
        if (c) one.币种 = c.name;
        if (d.ref) { const loc = findItemById(base, d.ref); if (loc && loc.item) one.债主条目 = String(loc.item.title || ''); }
        if (d.note) one.说明 = d.note;
        return one;
      });
      o.金钱 = mo;
    }
    if (ext.items.length) o.物品 = ext.items.map((x) => {
      const io = { 名称: x.name, 数量: x.qty };
      if (x.loc) io.位置 = x.loc;
      if (x.note) io.说明 = x.note;
      if (x.relic) { const loc = findItemById(base, x.relic); if (loc && loc.item) io.器物 = String(loc.item.title || ''); }
      return io;
    });
    return o;
  }
  /* 便携 `玩家` 对象 → 玩家条目（塞进 base 角色分类；先于关系解析；出错记入 errors） */
  function playerFromPortable(base, obj, errors) {
    const W = '玩家';
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) { errors.push('[' + W + '] 必须是对象'); return null; }
    let name = String(obj.名称 != null ? obj.名称 : '').trim();
    if (!name) { errors.push('[' + W + '] 缺必填「名称」'); return null; }
    if (name === PLAYER_LEGACY_NAME) name = PLAYER_DEFAULT_NAME;   // 旧默认「玩家」→ <user> 宏
    const fields = {};
    for (const fd of PLAYER_FIELDS) {
      const k = fd.k;
      if (obj[k] != null && String(obj[k]) !== '') fields[k] = String(obj[k]);
    }
    /* v6.5.0：兼容旧便携键「当前状态」→ 归一到「当前动作」 */
    if (obj.当前状态 != null && String(obj.当前状态) !== '' && !fields['当前动作']) fields['当前动作'] = String(obj.当前状态);
    const ext = emptyPlayerExt();
    const moneyIn = (obj.金钱 && typeof obj.金钱 === 'object') ? obj.金钱 : null;
    const curByName = {};
    if (moneyIn && Array.isArray(moneyIn.币种)) {
      moneyIn.币种.forEach((c, ci) => {
        if (!c || typeof c !== 'object') return;
        const nm = String(c.名称 == null ? '' : c.名称).trim();
        if (!nm) { errors.push('[' + W + '·金钱] 币种缺「名称」'); return; }
        const units = [];
        (Array.isArray(c.单位) ? c.单位 : []).forEach((u) => {
          const un = String(u && u.名称 != null ? u.名称 : (u == null ? '' : u)).trim();
          if (!un) return;
          const st = units.length === 0 ? 1 : Math.max(2, Math.floor(Number(u && u.进位) || 10));
          units.push({ name: un, step: st });
        });
        if (!units.length) units.push({ name: '元', step: 1 });
        const rateN = Number(c.汇率);
        const cur = { id: 'c' + (ci + 1), name: nm, symbol: String(c.符号 == null ? '' : c.符号).trim(), units, rate: (Number.isFinite(rateN) && rateN > 0) ? rateN : 1 };
        curByName[nm] = cur;
        ext.money.currencies.push(cur);
      });
      const baseName = String(moneyIn.基准币种 == null ? '' : moneyIn.基准币种).trim();
      ext.money.base = (curByName[baseName] && curByName[baseName].id) || (ext.money.currencies[0] ? ext.money.currencies[0].id : '');
      if (curByName[baseName]) curByName[baseName].rate = 1;
      const curOfName = (nm2, where) => { const c = curByName[String(nm2 == null ? '' : nm2).trim()]; if (!c) errors.push('[' + where + '] 币种「' + (nm2 || '(空)') + '」未定义'); return c || null; };
      (Array.isArray(moneyIn.账户) ? moneyIn.账户 : []).forEach((a, ai) => {
        if (!a || typeof a !== 'object') return;
        const an = String(a.名称 == null ? '' : a.名称).trim();
        if (!an) { errors.push('[' + W + '·金钱] 账户缺「名称」'); return; }
        const c = curOfName(a.币种, W + '·金钱 › ' + an);
        if (!c) return;
        const bal = parseMoneyExpr(c, a.余额 == null ? '0' : a.余额);
        if (bal == null || bal < 0) { errors.push('[' + W + '·金钱 › ' + an + '] 余额「' + a.余额 + '」解析失败'); return; }
        ext.money.accounts.push({ id: 'a' + (ai + 1), name: an, cur: c.id, balance: bal });
      });
      (Array.isArray(moneyIn.负债) ? moneyIn.负债 : []).forEach((d, di) => {
        if (!d || typeof d !== 'object') return;
        const cred = String(d.债主 == null ? '' : d.债主).trim();
        if (!cred) { errors.push('[' + W + '·金钱] 负债缺「债主」'); return; }
        const amtStr = d.金额 == null ? '' : String(d.金额);
        const c = (d.币种 != null && String(d.币种).trim()) ? curOfName(d.币种, W + '·金钱 › 负债 ' + cred) : currencyForExpr(ext.money, amtStr);
        if (!c) { errors.push('[' + W + '·金钱 › 负债 ' + cred + '] 看不出币种（金额要带单位或写「币种」）'); return; }
        const amt = parseMoneyExpr(c, amtStr);
        if (amt == null || amt <= 0) { errors.push('[' + W + '·金钱 › 负债 ' + cred + '] 金额「' + amtStr + '」解析失败'); return; }
        const one = { id: 'd' + (di + 1), creditor: cred, cur: c.id, amount: amt };
        const refName = String(d.债主条目 == null ? '' : d.债主条目).trim();
        if (refName) {
          for (const c2 of (base.cats || [])) {
            if (c2.name !== '角色' && c2.name !== '势力组织') continue;
            const hit = (c2.items || []).find((x) => x && !x.rel && String(x.title || '').trim() === refName);
            if (hit) { one.ref = hit.id; break; }
          }
          if (!one.ref) errors.push('[' + W + '·金钱 › 负债 ' + cred + '] 找不到债主条目「' + refName + '」');
        }
        if (d.说明 != null && String(d.说明).trim()) one.note = String(d.说明).trim();
        ext.money.debts.push(one);
      });
    }
    (Array.isArray(obj.物品) ? obj.物品 : []).forEach((x, ii) => {
      if (!x || typeof x !== 'object') return;
      const nm = String(x.名称 == null ? '' : x.名称).trim();
      if (!nm) { errors.push('[' + W + '·物品] 有物品缺「名称」'); return; }
      const qty = Math.floor(Number(x.数量 == null ? 1 : x.数量));
      if (!Number.isFinite(qty) || qty < 1) { errors.push('[' + W + '·物品 › ' + nm + '] 数量要是正整数'); return; }
      const one = { id: 'pi' + (ii + 1), name: nm, qty, loc: String(x.位置 == null ? '' : x.位置).trim() };
      if (x.说明 != null && String(x.说明).trim()) one.note = String(x.说明).trim();
      const relicName = String(x.器物 == null ? '' : x.器物).trim();
      if (relicName) {
        const rcat = (base.cats || []).find((c) => c.name === '器物');
        const hit = rcat && (rcat.items || []).find((y) => y && !y.rel && String(y.title || '').trim() === relicName);
        if (hit) one.relic = hit.id; else errors.push('[' + W + '·物品 › ' + nm + '] 找不到器物「' + relicName + '」');
      }
      ext.items.push(one);
    });
    const c = playerCatOf(base);
    if (!c) { errors.push('[' + W + '] 缺少角色分类'); return null; }
    c.items = c.items || [];
    const pi = { id: PLAYER_ID, title: name, sub: '人物', player: true, fields, playerExt: ext };
    if (obj.触发词 != null) {
      const tr = normTriggerList(obj.触发词);
      if (tr.length) pi.trigger = tr;
    }
    if (obj.粘性 != null && obj.粘性 !== '') {
      const st = Math.floor(Number(obj.粘性));
      if (Number.isFinite(st) && st >= 0) pi.sticky = Math.min(st, 9);
    }
    c.items.push(pi);
    return pi;
  }
  function portableOfBase(base) {
    const cats = (base.cats || []).filter((c) => c.name !== REL_CAT_NAME).map((c) => {
      const def = catDef(c.name);
      return {
        名称: c.name,
        条目: (c.items || []).filter((it) => it && !isPlayerItem(it)).map((it) => {
          const o = { 标题: it.title };
          if (def && def.subs) o.二级 = String(it.sub || def.defaultSub || '');
          if (def && def.tree) {
            const anc = geoAncestors(base, it);
            if (it.parent && anc.length) o.上级 = anc.map((x) => String(x.title || '').trim()).join('/');
            /* v6.5.0：导出完整地理路径（含自身），导入按路径消歧 */
            const gp = geoPathTitles(base, it).join('/');
            if (gp) o.路径 = gp;
          }
          const f = {};
          for (const fd of fieldsOf(c.name, it.sub)) {
            if (fd.t === 'rel') continue;
            const v = (it.fields || {})[fd.k];
            if (v != null && String(v) !== '') f[fd.k] = String(v);
          }
          if (Object.keys(f).length) o.字段 = f;
          if (it.on === false) o.停用 = true;
          if (Array.isArray(it.trigger) && it.trigger.length) o.触发词 = it.trigger.slice();
          if (it.sticky != null && it.sticky !== '') o.粘性 = it.sticky;
          if (it.follow === true) o.跟随 = true;
          if (it.lock === true) o.锁定 = true;
          if (it.orgLock === true) o.禁整 = true;      // v5.1.0：禁止自动整理
          if (c.name === '角色' && String(it.sub || defaultSub('角色')) === '人物') {
            const pSecs = secretsToPortable(base, it);
            if (pSecs.length) o.秘密 = pSecs;
          }
          return o;
        }),
      };
    });
    const nm = (id) => titleOf(base, id) || '';
    /* v6.5.0：地理端点导出完整路径（同名地理可消歧） */
    const nmRel = (id) => {
      const loc = findItemById(base, id);
      if (loc && loc.cat === '地理环境' && loc.item) return geoPathTitles(base, loc.item).join('/');
      return nm(id);
    };
    const rels = [];
    const relCat = relCatOf(base);
    const placeGroups = {};
    for (const it of ((relCat && relCat.items) || [])) {
      if (!it || !it.rel) continue;
      const r = it.rel;
      const la = findItemById(base, r.a), lb = findItemById(base, r.b);
      if (!la || !lb || !relEndsOk(r.kind, la, lb)) continue;
      const isOff = it.on === false;
      let o = null;
      if (r.kind === 'role') {
        o = { 类型: '角色关系', 甲: nm(r.a), 乙: nm(r.b) };
        if (r.ab) o.甲称 = r.ab;
        if (r.ba) o.乙称 = r.ba;
      } else if (r.kind === 'addr') {
        o = { 类型: '常住地址', 角色: nm(r.a), 地点: nmRel(r.b) };
      } else if (r.kind === 'own') {
        o = { 类型: '归属', 角色: nm(r.b), 器物: nm(r.a) };
      } else if (r.kind === 'affil') {
        o = { 类型: '隶属', 角色: nm(r.a), 势力: nm(r.b), 称谓: r.ab || '' };
      } else if (r.kind === 'orgrel') {
        o = { 类型: '势力关系', 甲: nm(r.a), 乙: nm(r.b) };
        if (r.ab) o.甲称 = r.ab;
        if (r.ba) o.乙称 = r.ba;
      } else if (r.kind === 'place') {
        if (!placeGroups[r.a]) placeGroups[r.a] = [];
        placeGroups[r.a].push({ edgeId: it.id, b: String(r.b), label: String(r.ab || ''), off: isOff });
        continue;
      } else if (r.kind === 'master') {
        o = { 类型: '主人', 角色: nm(r.b), 动物: nm(r.a) };
      } else if (r.kind === 'about') {
        o = { 类型: '关联', 历史: nm(r.a), 对象: nmRel(r.b) };
      }
      if (!o) continue;
      if (isOff) o.停用 = true;
      rels.push(o);
    }
    for (const aId of Object.keys(placeGroups)) {
      const group = placeGroups[aId];
      const activeOnly = group.filter((g) => !g.off);
      const offOnly = group.filter((g) => g.off);
      const activeGeoOn = [];
      const activeGeoOff = [];
      for (const g of activeOnly) {
        const tLoc = findItemById(base, g.b);
        if (tLoc && tLoc.item && isItemOn(tLoc.item)) activeGeoOn.push(g);
        else activeGeoOff.push(g);
      }
      const fold = activeGeoOn.length ? foldPlaceEdges(base, activeGeoOn) : { keep: [] };
      for (const k of (fold.keep || [])) {
        const o = { 类型: '位置', 势力: nm(aId), 地点: nmRel(k.b) };
        if (k.label) o.称谓 = k.label;
        rels.push(o);
      }
      for (const g of activeGeoOff) {
        const o = { 类型: '位置', 势力: nm(aId), 地点: nmRel(g.b) };
        if (g.label) o.称谓 = g.label;
        rels.push(o);
      }
      for (const g of offOnly) {
        const o = { 类型: '位置', 势力: nm(aId), 地点: nmRel(g.b), 停用: true };
        if (g.label) o.称谓 = g.label;
        rels.push(o);
      }
    }
    const out = { 版本: 2, 分类: cats, 关系: rels };
    const pl = playerOf(base);
    if (pl) out.玩家 = playerToPortable(base, pl);
    return out;
  }
  function exportText() {
    return JSON.stringify(portableOfBase(readBase()), null, 2);
  }
  /* 旧结构（v1）原文导出（版本 1）—— 给桌面编辑器迁移用；绝不改写旧数据。 */
  function exportTextLegacy(raw) {
    const o = raw || readRawLegacy() || { v: 1, cats: [] };
    const cats = Array.isArray(o.cats) ? o.cats : [];
    const find = (id) => {
      for (const cc of cats) for (const x of (cc.items || [])) if (x && x.id === id) return { cat: cc.name, title: x.title };
      return null;
    };
    const portable = {
      版本: 1,
      分类: cats.map((c) => ({
        名称: c.name,
        条目: (c.items || []).map((it) => {
          const out = { 标题: it.title, 内容: it.body };
          if (it.on === false) out.停用 = true;
          if (Array.isArray(it.trigger) && it.trigger.length) out.触发词 = it.trigger.slice();
          if (it.sticky != null && it.sticky !== '') out.粘性 = it.sticky;
          if (it.follow === true) out.跟随 = true;
          if (it.rel && (String(it.rel.ab || '') || String(it.rel.ba || ''))) {
            const A = find(it.rel.a), B = find(it.rel.b);
            if (A && B) out.关系 = { 甲: A.title, 甲分类: A.cat, 乙: B.title, 乙分类: B.cat, 甲称: String(it.rel.ab || ''), 乙称: String(it.rel.ba || '') };
          }
          return out;
        }),
      })),
    };
    return JSON.stringify(portable, null, 2);
  }

  /* 带人话报错的解析（只收版本 2）。返回 {ok:true, base, report} 或 {ok:false, error}。 */
  const FMT_VER = 2;
  function parseImportEx(text) {
    const s = String(text == null ? '' : text).trim();
    if (!s) return { ok: false, error: '内容为空。先把导出的 JSON 粘贴进来。' };
    let raw;
    try { raw = JSON.parse(s); }
    catch (e) {
      const m = String(e && e.message || e);
      return { ok: false, error: '不是合法的 JSON：' + m + '\n（常见原因：粘贴时被截断、或混进了说明文字。请完整复制导出的全部内容）' };
    }
    if (Array.isArray(raw)) return { ok: false, error: '这是旧格式（纯数组，版本 1）：不能直接导入。\n旧数据请用桌面编辑器迁移成版本 2 后再导入。' };
    if (!raw || typeof raw !== 'object') {
      return { ok: false, error: '顶层既不是对象也不是数组（拿到的是 ' + (raw === null ? 'null' : typeof raw) + '）。' };
    }
    if (Array.isArray(raw.基础模板) || Array.isArray(raw.条目模板)) {
      return { ok: false, error: '这是一份**模板备份**（里面有「基础模板 / 条目模板」），不是单份设定。\n请到「设置 → 模板备份」里导入它。' };
    }
    const rawVer = (raw.版本 != null) ? raw.版本 : ((raw.v != null) ? raw.v : null);
    if (rawVer == null) {
      return { ok: false, error: '缺少版本号：导入只收「版本: 2」的设定文件。\n旧版（版本 1）请先在插件里导出旧数据，用桌面编辑器迁移成版本 2 后再导入。' };
    }
    if (Number(rawVer) !== FMT_VER) {
      return { ok: false, error: '这个文件是版本 ' + rawVer + '，不能直接导入（本版本只收版本 2）。\n请用桌面编辑器把旧数据迁移成版本 2 后再导入。' };
    }
    let port = raw;
    if (Array.isArray(raw.cats) && !Array.isArray(raw.分类)) {
      try { port = portableOfBase(normBase(raw)); } catch (e) { return { ok: false, error: '内部结构解析失败：' + e.message }; }
    }
    if (!Array.isArray(port.分类)) {
      return { ok: false, error: '结构不对：缺少「分类」数组。\n期望形如 {"版本":2,"分类":[{"名称":"…","条目":[{"标题":"…","字段":{…}}]}],"关系":[…]}' };
    }
    const errors = [];
    const base = emptyBase();
    const seenCat = {};
    const geoPending = [];
    const secretPending = [];
    const geoItems = [];
    for (const c of port.分类) {
      const cname = String(c && c.名称 != null ? c.名称 : '').trim();
      if (!catDef(cname)) { errors.push('分类「' + (cname || '(空)') + '」不在固定 8 类里（' + CAT_NAMES.join(' / ') + '）'); continue; }
      if (seenCat[cname]) { errors.push('分类「' + cname + '」出现多次'); continue; }
      seenCat[cname] = 1;
      const def = catDef(cname);
      const target = base.cats.find((x) => x.name === cname);
      const items = Array.isArray(c && c.条目) ? c.条目 : [];
      for (const it of items) {
        const title = String(it && it.标题 != null ? it.标题 : '').trim();
        const where = cname + ' › ' + (title || '(无标题)');
        if (!title) { errors.push('[' + cname + '] 有条目缺「标题」'); continue; }
        let sub = def.subs ? (def.defaultSub || def.subs[0]) : '';
        if (def.subs && it.二级 != null && String(it.二级).trim() !== '') {
          const cand = SUB_ALIAS[String(it.二级).trim()] || String(it.二级).trim();
          if (def.subs.indexOf(cand) < 0) { errors.push('[' + where + '] 二级「' + it.二级 + '」不合法（只能是：' + def.subs.join(' / ') + '）'); continue; }
          sub = cand;
        }
        const fieldsIn = (it.字段 && typeof it.字段 === 'object') ? it.字段 : {};
        const fields = {};
        let badField = false;
        for (const k of Object.keys(fieldsIn)) {
          const fk = normFieldKey(cname, sub, k);
          if (!fk) { errors.push('[' + where + '] 字段「' + k + '」不在模板里（' + weFieldListHint(cname, sub, { includeAuthorOnly: true }) + '）'); badField = true; continue; }
          const fd = fieldsOf(cname, sub).find((f) => f.k === fk);
          if (fd && fd.t === 'rel') { errors.push('[' + where + '] 「' + fk + '」是关系型字段，请写在「关系」数组里'); badField = true; continue; }
          const v = fieldsIn[k];
          if (v != null && String(v) !== '') fields[fk] = String(v);
        }
        if (badField) continue;
        const miss = weCheckRequired(cname, sub, fields);
        if (miss.length) { errors.push('[' + where + '] 缺必填字段：' + miss.join('、')); continue; }
        const item = { id: newId(), title: title, fields: fields };
        if (def.subs) item.sub = sub;
        if (it.触发词 != null) { const tr = normTriggerList(it.触发词); if (tr.length) item.trigger = tr; }
        if (it.粘性 != null && it.粘性 !== '') { const st = Math.floor(Number(it.粘性)); if (Number.isFinite(st) && st >= 0) item.sticky = Math.min(st, 9); }
        if (it.跟随 === true) item.follow = true;
        if (it.锁定 === true) item.lock = true;
        if (it.禁整 === true) item.orgLock = true;     // v5.1.0：禁止自动整理
        if (it.停用 === true) item.on = false;
        if (def.tree) {
          geoItems.push(item);
          if (it.上级 != null && String(it.上级).trim() !== '') {
            const pp = String(it.上级).trim();
            if (weGeoPathSegs(pp).some((x) => !x)) { errors.push('[' + where + '] 上级路径有空段：' + pp); continue; }
            geoPending.push({ item: item, parentPath: pp, where: where });
          }
        }
        if (cname === '角色' && sub === '人物' && Array.isArray(it.秘密) && it.秘密.length) {
          secretPending.push({ item: item, raw: it.秘密 });
        }
        target.items.push(item);
      }
    }
    /* 上级解析：多轮扫描（条目顺序任意）→ 剩下的报错 */
    let guard = 0, pending = geoPending.slice();
    while (pending.length && guard++ <= geoItems.length + 1) {
      const next = [];
      for (const gp of pending) {
        const h = weFindGeoByPath(base, weGeoPathSegs(gp.parentPath));
        if (h.ok) gp.item.parent = h.item.id;
        else next.push(gp);
      }
      if (next.length === pending.length) break;
      pending = next;
    }
    for (const gp of pending) errors.push('[' + gp.where + '] 上级「' + gp.parentPath + '」不存在（或同级重名，请写全路径）');
    /* 环检测 */
    {
      const gcat = base.cats.find((x) => x.name === '地理环境');
      const byId = {};
      for (const it of (gcat ? gcat.items : [])) byId[it.id] = it;
      for (const it of geoItems) {
        let cur = it, n = 0, bad = false;
        while (cur && cur.parent && n++ <= geoItems.length) {
          if (cur.parent === it.id) { bad = true; break; }
          cur = byId[cur.parent];
        }
        if (bad || n > geoItems.length) errors.push('[地理环境 › ' + it.title + '] 上级成环');
      }
    }
    /* v5.0.0：玩家（可选，顶层 `玩家` 对象）——先建玩家条目，关系数组里按玩家名可绑定；重名检测一并覆盖 */
    if (port.玩家 != null) {
      playerFromPortable(base, port.玩家, errors);
      const impPl = playerOf(base);
      if (impPl && Array.isArray(port.玩家.秘密) && port.玩家.秘密.length) {
        secretPending.push({ item: impPl, raw: port.玩家.秘密 });
      }
    }
    bindImportedSecrets(base, secretPending);
    /* 重名检测（按判重键） */
    for (const c of base.cats) {
      if (c.name === REL_CAT_NAME) continue;
      const def = catDef(c.name);
      const see = {};
      for (const it of (c.items || [])) {
        const key = def.tree
          ? String(it.parent || '') + '\u0001' + String(it.title || '').trim()
          : (def.subs ? String(it.sub || '') : '') + '\u0001' + String(it.title || '').trim();
        if (see[key]) errors.push('[' + c.name + ' › ' + it.title + '] 同名条目重复（同一级 / 同一二级下标题只能有一个；地理不同上级下可同名）');
        see[key] = 1;
      }
    }
    /* 关系：按名字解析两端；组合 / 数目 / 必填称谓全部走 relUpsert 校验 */
    const rels = Array.isArray(port.关系) ? port.关系 : [];
    const findOne = (name, where, wantCat) => {
      let n0 = String(name == null ? '' : name).trim();
      if (!n0) { errors.push('[' + where + '] 缺条目名'); return null; }
      /* v6.5.0：支持「类型｜路径/标题」写法，并可按期望分类（wantCat）过滤查找 */
      let onlyCat = wantCat ? String(wantCat).trim() : '';
      const bar = n0.match(/^([^｜|]{1,12})\s*[｜|]\s*(.+)$/);
      if (bar) {
        const rc = weResolveCat(bar[1].trim());
        if (rc && rc.cat) { onlyCat = rc.cat; n0 = String(bar[2] || '').trim(); }
      }
      /* v5.0.0 修：玩家名可能是 `<user>` 宏（带 `>`，别当地理路径）—— 宏名不走地理路径分支，按标题 / 玩家别名找 */
      if (/[\/／>＞›]/.test(n0) && !isUserMacroName(n0) && (!onlyCat || onlyCat === '地理环境')) {
        const h = weFindGeoByPath(base, weGeoPathSegs(n0));
        if (h.ok) return { cat: '地理环境', item: h.item };
        errors.push('[' + where + '] 找不到地理路径「' + n0 + '」');
        return null;
      }
      const hits = [];
      for (const c of base.cats) {
        if (c.name === REL_CAT_NAME) continue;
        if (onlyCat && c.name !== onlyCat) continue;
        for (const it of (c.items || [])) if (!it.rel && titleHitsItem(it, n0)) hits.push({ cat: c.name, item: it });
      }
      if (hits.length === 1) return hits[0];
      if (!hits.length) errors.push('[' + where + '] 找不到「' + n0 + '」' + (onlyCat ? ('（限定分类：' + onlyCat + '）') : ''));
      else errors.push('[' + where + '] 「' + n0 + '」重名（' + hits.map((x) => x.cat + (x.item.sub ? '·' + x.item.sub : '')).join('、') + '），无法按名字绑定');
      return null;
    };
    for (let ri = 0; ri < rels.length; ri++) {
      const r = rels[ri];
      const where = '关系#' + (ri + 1);
      if (!r || typeof r !== 'object') { errors.push('[' + where + '] 不是对象'); continue; }
      const tw = String(r.类型 || r.type || '').trim();
      const kindMap = { '角色关系': 'role', '常住地址': 'addr', '归属': 'own', '属于': 'own', '隶属': 'affil', '位置': 'place', '所在地': 'place', '势力关系': 'orgrel', '主人': 'master', '关联': 'about', '有关': 'about' };
      const kind = kindMap[tw];
      if (!kind) { errors.push('[' + where + '] 不认的关系类型「' + (tw || '(空)') + '」（可用：角色关系 / 常住地址 / 归属 / 隶属 / 位置 / 势力关系 / 主人 / 关联）'); continue; }
      let aName = '', bName = '', ab = '', ba = '';
      if (kind === 'role' || kind === 'orgrel') { aName = r.甲; bName = r.乙; ab = String(r.甲称 || '').trim(); ba = String(r.乙称 || '').trim(); }
      else if (kind === 'addr') { aName = r.角色; bName = (r.地点 != null ? r.地点 : r.目标); }
      else if (kind === 'own') { aName = r.器物; bName = r.角色; }
      else if (kind === 'affil') { aName = r.角色; bName = r.势力; ab = String(r.称谓 != null ? r.称谓 : (r.甲称 || '')).trim(); }
      else if (kind === 'place') { aName = r.势力; bName = r.地点; ab = String(r.称谓 != null ? r.称谓 : (r.甲称 || '')).trim(); }
      else if (kind === 'master') { aName = r.动物; bName = r.角色; }
      else if (kind === 'about') { aName = r.历史; }
      const wantA = (kind === 'addr' || kind === 'affil' || kind === 'role' || kind === 'master') ? '角色'
        : (kind === 'own') ? '器物' : (kind === 'place' || kind === 'orgrel') ? '势力组织' : (kind === 'about') ? '历史' : '';
      const wantB = (kind === 'addr' || kind === 'place') ? '地理环境'
        : (kind === 'own' || kind === 'master') ? '角色' : (kind === 'affil' || kind === 'orgrel') ? '势力组织' : (kind === 'role') ? '角色' : '';
      const A = findOne(aName, where, wantA);
      if (!A) continue;
      let targets = [];
      if (kind === 'about') {
        targets = Array.isArray(r.对象) ? r.对象 : (r.对象 != null ? [r.对象] : (r.目标 != null ? [r.目标] : []));
        if (!targets.length) { errors.push('[' + where + '] 关联缺「对象」'); continue; }
      } else targets = [bName];
      for (const t of targets) {
        const B = findOne(t, where, wantB);
        if (!B) continue;
        if (A.item.id === B.item.id) { errors.push('[' + where + '] 关系两端不能是同一条'); continue; }
        const up = relUpsert(base, kind, A.item.id, B.item.id, ab, ba);
        if (!up.ok) errors.push('[' + where + '] ' + up.why);
        else if (r.停用 === true && up.id) {
          const rc = relCatOf(base);
          const edge = rc && (rc.items || []).find((x) => x && x.id === up.id);
          if (edge) edge.on = false;
        }
      }
    }
    if (errors.length) {
      const head = '导入校验未通过（' + errors.length + ' 处）：\n';
      return { ok: false, error: head + errors.slice(0, 30).map((x, i) => (i + 1) + '. ' + x).join('\n') + (errors.length > 30 ? '\n…还有 ' + (errors.length - 30) + ' 处' : '') };
    }
    /* v6.5.0：可选附带项（分类配置 / 叙事视角）—— 只解析不落盘，由 doImportCommit 应用 */
    const extra = {};
    if (port.分类配置 && typeof port.分类配置 === 'object' && !Array.isArray(port.分类配置)) {
      const cm = normCatsMapE(port.分类配置);
      if (Object.keys(cm).length) extra.catsCfg = { v: 1, cats: cm };
    }
    if (typeof port.叙事视角 === 'string' && PLAY_MODES.indexOf(port.叙事视角) >= 0) extra.playMode = port.叙事视角;
    if (Array.isArray(port.前传编年史) && port.前传编年史.length) {
      const pq = port.前传编年史.filter((x) => x && typeof x === 'object' && String(x.内容 != null ? x.内容 : (x.text != null ? x.text : '')).trim());
      if (pq.length) extra.prequel = pq;
    }
    /* v4.0.14：导入 / 合并后按地理树归一位置关系（只留最具体的一处；不写回收站）。 */
    try { placeNormalize(base, { noFx: true }); } catch (e) {}
    return { ok: true, base: normBase(base), report: { addedItems: countItems(base), addedCats: [], skipped: [], conflicts: [], errors: [] }, extra: extra };
  }

  // UTF-8 字节数（用于导出体积显示）
  function byteLen(s) {
    const str = String(s == null ? '' : s);
    try { if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str).length; } catch (e) {}
    let n = 0;
    for (const ch of str) {
      const c = ch.codePointAt(0);
      n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
    }
    return n;
  }
  function stamp() {
    const d = new Date();
    const p = (n) => (n < 10 ? '0' + n : '' + n);
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes());
  }

  /* 尽力把文本存成文件。
   * ⚠️ 微信/QQ 内置浏览器、部分 Android WebView 没实现下载回调 → 会静默失败。
   *    所以这只是"尽力而为"，复制到剪贴板始终保留作为兜底。 */
  function saveTextFile(filename, text) {
    try {
      const doc = hostDoc();
      const w = hostWin();
      const B = w.Blob || (typeof Blob !== 'undefined' ? Blob : null);
      const U = w.URL || (typeof URL !== 'undefined' ? URL : null);
      if (!doc || !doc.createElement || !doc.body || !B || !U || typeof U.createObjectURL !== 'function') return false;
      const url = U.createObjectURL(new B([text], { type: 'application/json;charset=utf-8' }));
      const a = doc.createElement('a');
      a.href = url;
      a.download = filename;
      a.style.display = 'none';
      doc.body.appendChild(a);
      a.click();
      setTimeout(() => { try { U.revokeObjectURL(url); } catch (e) {} if (a.remove) a.remove(); }, 2000);
      return true;
    } catch (e) { warn('保存文件失败', e); return false; }
  }

  // 复制到剪贴板（跨 document：优先宿主页面的能力）
  function copyText(text) {
    try {
      const w = hostWin();
      if (w.navigator && w.navigator.clipboard && typeof w.navigator.clipboard.writeText === 'function') {
        const p = w.navigator.clipboard.writeText(text);
        if (p && typeof p.catch === 'function') p.catch(() => {});
        return true;
      }
      const D = hostDoc();
      if (D && D.createElement && D.body) {           // 兜底：临时 textarea + execCommand
        const ta = D.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed'; ta.style.left = '-9999px';
        D.body.appendChild(ta); ta.select();
        const ok = D.execCommand ? D.execCommand('copy') : false;
        ta.remove();
        return !!ok;
      }
    } catch (e) { warn('复制失败', e); }
    return false;
  }

  /* ---------- 8.7 浮层：导入 / 导出共用 ----------
   * 挂在面板根节点下、与 .sjda-holder 平级 → rerender() 不会把它冲掉。
   * 点背景只关浮层（不关整个面板）；面板关闭时随根节点一起消失。 */
  function panelRoot() {
    const doc = hostDoc();
    return (doc && doc.getElementById) ? doc.getElementById(PANEL_ID) : null;
  }
  function sheetEl() {
    const root = panelRoot();
    return (root && root.querySelector) ? root.querySelector('.sjda-sheet') : null;
  }
  function closeSheet() {
    const s = sheetEl();
    if (s && s.querySelector && s.querySelector('[data-sjda-maintloading]')) {
      try {
        if (typeof maintAbortCtrl !== 'undefined' && maintAbortCtrl) { maintAbortCtrl.abort(); maintAbortCtrl = null; }
        if (typeof maintBusy !== 'undefined') maintBusy = false;
      } catch (e) {}
    }
    if (s && s.remove) s.remove();
    removePickInput();   // 浮层关了就顺手把临时 file input 收掉
  }
  /* v1.9.0：「⋯」菜单整块删除。
   * 里面的六项各有归处 —— 模板/导入/导出/补齐分类 → 「当前设定」页的工具行；
   * 新建分类 → 「当前设定」页的头部按钮；副 API → 标题栏胶囊；立即保存 → 自动保存已足够
   *（关面板时还会 flush 一次）。剩下两个按钮的"菜单"只是一层多余的点按。 */

  /* 最近一次打开的「可导出浮层」的默认文件名（由 doExport / 模板备份 / 旧模板导出设置；sheetsave 按钮读取）。 */
  let sheetSaveName = '';
  function openSheet(opts) {
    const doc = hostDoc();
    const root = panelRoot();
    if (!root || !doc) return null;
    closeSheet();
    const s = doc.createElement('div');
    s.className = 'sjda-sheet';
    s.innerHTML = '<div class="sjda-sheetbox" role="dialog" aria-label="' + esc(opts.title || '') + '">'
      + '<div class="sjda-sheettitle">' + esc(opts.title || '') + '</div>'
      + '<div class="sjda-sheetbody">' + (opts.body || '') + '</div>'
      + '<div class="sjda-sheetfoot">' + (opts.foot || '') + '</div>'
      + '</div>';
    root.appendChild(s);
    if (typeof opts.onOpen === 'function') { try { opts.onOpen(s); } catch (e) { warn('浮层初始化失败', e); } }
    return s;
  }

  /* v6.5.0：面板内浮层输入对话框（替代 window.prompt —— 手机 WebView / 部分 ST 容器里 prompt 不可用或被拦）。
   * opts: { title, label, value, placeholder, note, hint, okText, onOk(v) }
   * onOk 返回 string = 校验错误（浮层不关，错误显示在浮层内）；返回函数 = 关闭浮层后执行；返回其它 = 直接关闭。 */
  let promptSheetCb = null;
  function openPromptSheet(opts) {
    opts = opts || {};
    promptSheetCb = (typeof opts.onOk === 'function') ? opts.onOk : null;
    openSheet({
      title: opts.title || '输入',
      body: (opts.note ? '<div class="sjda-sheetnote" style="margin-top:0">' + opts.note + '</div>' : '')
        + '<div class="sjda-field"><label class="sjda-flabel">' + esc(opts.label || '') + '<span class="sjda-freq">*</span></label>'
        + '<input class="sjda-input" data-sjda-ps-input="1" value="' + esc(opts.value == null ? '' : String(opts.value)) + '" placeholder="' + esc(opts.placeholder || '') + '"></div>'
        + (opts.hint ? '<div class="sjda-formhint">' + opts.hint + '</div>' : '')
        + '<div class="sjda-sheeterr" data-sjda-rlerr="1"></div>',
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button><button class="sjda-btn sjda-btn-primary" data-sjda-psok="1">' + esc(opts.okText || '确定') + '</button>',
    });
    const sh = sheetEl();
    const inp = sh && sh.querySelector('[data-sjda-ps-input]');
    if (inp && inp.focus) { try { inp.focus(); } catch (e) {} }
  }
  function promptSheetOk() {
    const sh = sheetEl(); if (!sh) return;
    const inp = sh.querySelector('[data-sjda-ps-input]');
    const v = inp ? String(inp.value == null ? '' : inp.value) : '';
    const cb = promptSheetCb;
    if (!cb) { closeSheet(); return; }
    const r = cb(v);
    if (typeof r === 'string') { relLabelErr(r); return; }
    promptSheetCb = null;
    closeSheet();
    if (typeof r === 'function') { try { r(); } catch (e) { warn('输入确认后执行失败', e); } }
  }

  /* ---------- 8.7 人物关系配置器（v1.12）----------
   * 形态：浮层里列关系 → 「＋ 新建」→ 选 A / B（可搜索、可按分类筛）→ 选「关系类型」
   * （可搜索；类型库全局可扩）→ 保存成普通条目（带 rel:{a,b,ab,ba}，落在保留分类「人物关系」里）。
   * 这个浮层只做三件事：把"选人 + 选称谓"变成几下点击、集中看一眼、处理失效端点。 */
  function openSettingsSheet() {
    const nTrash = readTrash().length;
    const nLog = readDiag().list.length;
    const bk = tplLoadLib(), bi = itplLoadLib();
    const nTpl = (((bk.lib && bk.lib.list) || []).length) + (((bi.lib && bi.lib.list) || []).length);
    openSheet({
      title: '设置',
      body: '<div class="sjda-sheetnote sjda-cfgnote">下面这些不属于「这一份设定」，所以放在这里。</div>'
        + '<div class="sjda-setcard">'
        + '<div class="sjda-setrow" data-sjda-tplbkp="1">'
        + '<span class="sjda-setmain"><span class="sjda-settitle">模板备份 · ' + nTpl + ' 套</span><span class="sjda-setsub">把基础模板 + 条目模板整体导出成一个文件；换设备 / 重装后导回来就行。</span></span>'
        + '<span class="sjda-setarr">›</span></div>'
        + '<div class="sjda-setrow" data-sjda-trash="1">'
        + '<span class="sjda-setmain"><span class="sjda-settitle">最近删除 · ' + nTrash + ' 条</span><span class="sjda-setsub">整体替换、删条目（含地理子树）、删关系都会留一份，可以恢复。</span></span>'
        + '<span class="sjda-setarr">›</span></div>'
        + '<div class="sjda-setrow" data-sjda-diaglog="1">'
        + '<span class="sjda-setmain"><span class="sjda-settitle">诊断日志 · ' + nLog + ' 条</span><span class="sjda-setsub">最近几十轮的 AI 写入结果、注入字数与警告。出问题时进来复制即可。</span></span>'
        + '<span class="sjda-setarr">›</span></div>'
        + '<div class="sjda-setrow" data-sjda-explorebook="1">'
        + '<span class="sjda-setmain"><span class="sjda-settitle">导出标准 ST 世界书</span><span class="sjda-setsub">无损转为原生 SillyTavern 世界书 JSON（脱离本插件可用）。</span></span>'
        + '<span class="sjda-setarr">›</span></div>'
        + '<label class="sjda-setrow"><span class="sjda-setmain"><span class="sjda-settitle">注入玩家状态</span><span class="sjda-setsub">把【玩家】块放在注入最前（常驻）；关闭后不注入（全局设置，不随导出）。</span></span>'
        + '<input type="checkbox" data-sjda-pswitch="1"' + (playerInjectOn() ? ' checked' : '') + '></label>'
        + '</div>'
        + '<div class="sjda-sheetnote">副 API（整理模型 / 破限片段）与「设定维护模式（主 API / 副 API）」已移到面板顶部「配置」页。</div>',
      foot: '<button class="sjda-btn sjda-btn-primary" data-sjda-sheetclose="1">关闭</button>',
    });
  }

  /* ---------- 最近删除（v4.0.0：v2 记录 + 按组恢复）---------- */
  function trashSheetBodyHtml() {
    const list = readTrash();
    if (!list.length) {
      return '<div class="sjda-relempty">'
        + '还没有任何删除记录。<br>'
        + '删除的条目（含地理子树 / 连带关系）会先暂存在这里（最近 ' + MAX_TRASH + ' 组），随时可以恢复。<br>'
        + '「导入并替换」「套用模板」这种<b>整体覆盖</b>也会在动手前存一份完整快照（最近 ' + MAX_TRASH_ALL + ' 份）。<br>'
        + '这里的内容<b>不会</b>注入给 AI，也<b>不参与导出</b>。'
        + '</div>';
    }
    const rows = list.map((r, i) => {
      let what = '', label = '恢复', tip = '放回原来的位置（不影响你之后的其他改动）', kind = '';
      if (r.kind === 'all') {
        const b = r.base || {};
        const nc = Array.isArray(b.cats) ? b.cats.length : 0;
        const kb = Math.max(1, Math.round(byteLen(JSON.stringify(b)) / 1024));
        const old = !!(r.legacy || b.v !== 2);
        what = '<b>' + esc(String(r.reason || '整体覆盖前')) + '</b>' + (old ? ' <span class="sjda-trashmeta">旧结构原始快照</span>' : '')
          + '<span class="sjda-trashmeta">' + (old ? 'v1 原始数据' : '完整设定 ' + nc + ' 个分类') + ' · 约 ' + kb + ' KB</span>';
        label = old ? '仅备份' : '换回';
        if (!old) kind = ' sjda-trashrow-all';
        tip = '把当前设定整体换成这一份（换之前这一份会自动留一份，可以再换回来）';
      } else if (r.kind === 'cat') {
        what = '<b>分类：' + esc(String((r.cat && r.cat.name) || r.catName || '（未知分类）')) + '</b>'
          + '<span class="sjda-trashmeta">旧结构分类记录</span>';
        label = '不可恢复'; tip = '旧结构（v1）的分类记录，不恢复到新结构';
      } else if (r.group) {
        const n = list.filter((x) => x && x.group === r.group).length;
        const it = r.item || {};
        what = '<b>' + esc(String(it.title || '（无标题）')) + '</b>'
          + '<span class="sjda-trashmeta">' + esc(String(r.catName || '')) + ' · 同组共 ' + n + ' 条（一次恢复整组）</span>';
        label = '恢复整组';
        tip = '把这一组一起放回原处（地理子树 / 连带关系）';
        kind = ' sjda-trashrow-all';
      } else {
        const it = r.item || {};
        what = '<b>' + esc(String(it.title || '（无标题）')) + '</b>'
          + '<span class="sjda-trashmeta">' + esc(String(r.catName || '')) + '</span>';
      }
      const canRestore = !isV1TrashRec(r);
      return '<div class="sjda-trashrow' + kind + '">'
        + '<div class="sjda-trashmain">' + what
        + '<span class="sjda-trashmeta">' + agoText(r.at) + '</span></div>'
        + '<button class="sjda-mini" data-sjda-restoretrash="' + i + '"' + (canRestore ? ' title="' + esc(tip) + '"' : ' disabled title="' + esc(tip) + '"') + '>' + label + '</button>'
        + '</div>';
    }).join('');
    return '<div class="sjda-trashlist">' + rows + '</div>';
  }
  function openTrashSheet() {
    openSheet({
      title: '最近删除',
      body: trashSheetBodyHtml(),
      foot: '<button class="sjda-btn" data-sjda-cleartrash="1" style="color:var(--sjda-danger)">清空记录</button>'
        + '<button class="sjda-btn" data-sjda-sheetclose="1">关闭</button>',
    });
  }
  function paintTrashSheet() {
    const root = panelRoot();
    const box = root && root.querySelector ? root.querySelector('.sjda-sheet .sjda-sheetbody') : null;
    if (box) box.innerHTML = trashSheetBodyHtml();
  }

  /* ---------- 诊断日志浮层（v4.0.7）---------- */
  function diagTime(t) {
    const d = new Date(t || Date.now());
    const p = (n) => (n < 10 ? '0' + n : '' + n);
    return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }
  function diagEntryLines(e) {
    if (!e) return [];
    if (e.k === 'i') return ['[' + diagTime(e.t) + '] [注入] ' + Number(e.n || 0) + ' 条 · ' + Number(e.c || 0) + ' 字' + (e.g ? ' · 有设定方向' : '')];
    if (e.k === 'w') return ['[' + diagTime(e.t) + '] [警告] ' + String(e.m || '')];
    const head = '[' + diagTime(e.t) + '] [写入] 第' + Number(e.f || 0) + '楼 · 读' + Number(e.n || 0) + '行 · 生效' + Number(e.ok || 0) + ' · 跳过' + Number(e.sk || 0)
      + (e.rb === 2 ? ' · 没写区块（已退回上一层）' : (e.rb ? ' · 已重放到本层之前' : ''));
    const out = [head];
    for (const x of (e.d || [])) out.push('  ✓ ' + String(x));
    for (const x of (e.s || [])) out.push('  ✗ ' + String(x.r || '') + ' ← ' + String(x.w || ''));
    return out;
  }
  function diagPlainText() {
    const d = readDiag();
    const lines = [];
    lines.push('世界基底（自动）· 诊断日志');
    lines.push('版本 ' + VERSION + ' ｜ 结构 ' + (isLegacyChat() ? 'v1（旧结构只读）' : 'v2') + ' ｜ 条目 ' + countItems(readBase()) + ' ｜ 记录 ' + d.list.length + ' 条');
    lines.push('导出时间 ' + new Date().toLocaleString());
    lines.push('────────────────────');
    for (const e of d.list) for (const ln of diagEntryLines(e)) lines.push(ln);
    if (!d.list.length) lines.push('（还没有日志）');
    return lines.join('\n');
  }
  function diagSheetBodyHtml() {
    const d = readDiag();
    const head = '<div class="sjda-sheetnote" style="margin-top:0">'
      + '版本 v' + VERSION + ' · ' + (isLegacyChat() ? '旧结构只读' : 'v2') + ' · 条目 ' + countItems(readBase()) + ' 条 · 日志 ' + d.list.length + ' 条（只存在本聊天，不注入、不随设定导出）</div>';
    if (!d.list.length) {
      return head + '<div class="sjda-relempty">还没有日志。<br>AI 在正文末尾写了 &lt;world_edit&gt; 并被执行后，这里会记下每轮生效 / 被挡的行与原因、注入字数、脚本警告。</div>';
    }
    const rows = d.list.slice().reverse().map((e) => {
      const ls = diagEntryLines(e);
      const cls = e.k === 'w' ? ' sjda-logbad' : '';
      return '<div class="sjda-logrow' + cls + '">' + esc(ls[0])
        + (ls.length > 1 ? '<div class="sjda-logsub">' + esc(ls.slice(1).join('\n')) + '</div>' : '') + '</div>';
    }).join('');
    return head + '<div class="sjda-loglist">' + rows + '</div>';
  }
  /* v6.19.0（4C）：一键脱敏排障报告 —— 仅输出版本/模式/统计/LOD/ops概览/体检分级/脱敏日志摘要，
   * 严禁包含任何条目标题、字段正文、秘密正文、玩家名/资料或原始 e.d / e.s。 */
  function diagSanitizeErrText(s) {
    return String(s || '')
      .replace(/[「“"][^」”"]*[」”"]/g, '「*」')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 100);
  }
  function diagSanitizedReport() {
    const base = readBase();
    const o = readOps();
    const lines = [
      '=== 世界基底（自动）脱敏排障报告 ===',
      '版本：v' + VERSION + ' ｜ Schema：v' + SCHEMA_VER,
      '维护模式：' + (mgrIsSub() ? '副 API 接管' : '主 API 写入') + ' ｜ 叙事视角：' + readPlayMode(),
      '聊天楼层数：' + chatLen(),
    ];
    let permCnt = 0, trigCnt = 0, lockCnt = 0, secretCnt = 0, relCnt = 0;
    const catParts = [];
    for (const c of ((base && base.cats) || [])) {
      if (!c) continue;
      if (c.name === REL_CAT_NAME) {
        relCnt += (c.items || []).filter((x) => x && x.rel).length;
        continue;
      }
      let onN = 0, offN = 0;
      for (const it of (c.items || [])) {
        if (!it || it.rel || it.player) continue;
        if (it.on === false) offN++; else onN++;
        const tr = Array.isArray(it.trigger) ? it.trigger.filter((x) => String(x || '').trim()) : [];
        if (tr.length) trigCnt++; else permCnt++;
        if (it.lock === true) lockCnt++;
        if (Array.isArray(it.secrets)) secretCnt += it.secrets.length;
      }
      catParts.push(String(c.name || '?') + ':' + onN + (offN ? '/' + offN + '停' : ''));
    }
    lines.push('分类计数（启用/停用）：' + (catParts.join(' ｜ ') || '空'));
    lines.push('汇总：常驻=' + permCnt + ' ｜ 触发=' + trigCnt + ' ｜ 关系=' + relCnt + ' ｜ 锁定=' + lockCnt + ' ｜ 秘密=' + secretCnt);
    const lod = (typeof lastInjectLod !== 'undefined' && lastInjectLod) ? lastInjectLod : { level: 0, rawLen: 0, finalLen: 0, saved: 0 };
    lines.push('最近注入 LOD：L' + (lod.level || 0) + '（原始 ' + (lod.rawLen || 0) + ' 字 → 最终 ' + (lod.finalLen || 0) + ' 字，节省 ' + (lod.saved || 0) + ' 字）');
    const qLen = (typeof mgrQueue !== 'undefined' && Array.isArray(mgrQueue)) ? mgrQueue.length : 0;
    const ml = o && o.mgrLast;
    lines.push('sjda_ops：basis=' + (o && o.basis ? '有' : '无')
      + ' ｜ patches=' + Object.keys((o && o.patches) || {}).length
      + ' ｜ dirPatches=' + Object.keys((o && o.dirPatches) || {}).length
      + ' ｜ org=' + (Array.isArray(o && o.org) ? o.org.length : 0)
      + ' ｜ mgrQueue=' + qLen);
    if (ml) {
      lines.push('最近副 API：楼层=' + (ml.floor || 0) + ' ｜ 生效=' + (ml.n || 0) + ' ｜ 跳过=' + (ml.skipN || 0)
        + (ml.err ? (' ｜ 错误=' + diagSanitizeErrText(ml.err)) : ' ｜ 错误=无'));
    }
    try {
      const aud = auditBaseLocal(base, readStory());
      lines.push('本地体检：严重=' + aud.counts.error + ' ｜ 警告=' + aud.counts.warn + ' ｜ 提示=' + aud.counts.info);
    } catch (e) {}
    const dObj = readDiag();
    const logs = (Array.isArray(dObj) ? dObj : ((dObj && Array.isArray(dObj.list)) ? dObj.list : [])).slice(-10);
    lines.push('最近日志摘要（' + logs.length + ' 条，已脱敏）：');
    for (const e of logs) {
      const dt = new Date(Number(e && e.t) || 0);
      const ts = isNaN(dt.getTime()) ? '--:--' : (String(dt.getHours()).padStart(2, '0') + ':' + String(dt.getMinutes()).padStart(2, '0'));
      const k = String((e && e.k) || '?');
      const brief = k === 'r'
        ? ('f=' + (e.f || 0) + ' n=' + (e.n || 0) + ' ok=' + (e.ok || 0) + ' sk=' + (e.sk || 0))
        : (k === 'i'
          ? ('n=' + (e.n || 0) + ' chars=' + (e.c || 0) + (e.g ? ' goal=1' : ''))
          : (k === 'w'
            ? ('warn=' + diagSanitizeErrText(e.m || ''))
            : ''));
      lines.push('- [' + ts + '] [' + k + ']' + (brief ? ' ' + brief : ''));
    }
    return lines.join('\n');
  }
  function diagCopySanitized() {
    const ok = copyText(diagSanitizedReport());
    toast(ok ? 'success' : 'warning', ok ? '脱敏排障报告已复制，不含正文与隐私。' : '复制失败：当前环境不支持剪贴板。');
  }

  function openDiagLogSheet() {
    openSheet({
      title: '诊断日志',
      body: diagSheetBodyHtml(),
      foot: '<button class="sjda-btn sjda-btn-ai" data-sjda-logreport="1">复制脱敏报告</button>'
        + '<button class="sjda-btn" data-sjda-logcopy="1">复制日志</button>'
        + '<button class="sjda-btn" data-sjda-logexport="1">保存为文件</button>'
        + '<button class="sjda-btn" data-sjda-logclear="1" style="color:var(--sjda-danger)">清空</button>'
        + '<button class="sjda-btn sjda-btn-primary" data-sjda-sheetclose="1">关闭</button>',
    });
  }
  function paintDiagSheet() {
    const root = panelRoot();
    const box = root && root.querySelector ? root.querySelector('.sjda-sheet .sjda-sheetbody') : null;
    if (box) box.innerHTML = diagSheetBodyHtml();
  }
  function diagCopy() {
    const ok = copyText(diagPlainText());
    toast(ok ? 'success' : 'warning', ok ? '诊断日志已复制，可直接粘给我。' : '复制失败：请点日志区手动全选复制（或「保存为文件」）。');
  }
  function diagExport() {
    const ok = saveTextFile('世界基底-诊断日志-' + stamp() + '.txt', diagPlainText());
    toast(ok ? 'success' : 'warning', ok ? '已触发下载。' : '当前环境不支持下载文件，请用「复制日志」。');
  }

  function sheetErr(msg) {
    const s = sheetEl();
    const box = (s && s.querySelector) ? s.querySelector('.sjda-sheeterr') : null;
    if (!box) return;
    if (msg) { box.textContent = msg; box.style.display = 'block'; }
    else { box.textContent = ''; box.style.display = 'none'; }
  }

  /* v6.5.0：导出可选附带项（分类配置 / 叙事视角）；v6.15.0：前传编年史（续集继承） */
  const exportInc = { cats: false, play: false, chronicle: false };
  function buildExportText(base) {
    const port = portableOfBase(base);
    if (exportInc.cats) {
      try { const cc = readCatsCfg(); if (Object.keys(cc.cats || {}).length) port.分类配置 = cc; } catch (e) {}
    }
    if (exportInc.play) { try { port.叙事视角 = readPlayMode(); } catch (e) {} }
    if (exportInc.chronicle) {
      try { const pq = exportChroniclePortable(readStory()); if (pq.length) port.前传编年史 = pq; } catch (e) {}
    }
    return JSON.stringify(port, null, 2);
  }
  function doExport() {
    const info = readBaseInfo();
    let text = '', n = 0, cats = 0, legacy = false;
    if (info.legacy) {
      legacy = true;
      text = exportTextLegacy(info.raw || readRawLegacy());
      try {
        const o = JSON.parse(text);
        cats = (o.分类 || []).length;
        n = (o.分类 || []).reduce((a, c) => a + ((c.条目 || []).length), 0);
      } catch (e) {}
    } else {
      const base = readBase();
      n = countItems(base);
      /* v6.5.0：只有玩家条目也允许导出（仅玩家导出） */
      if (!n && !playerOf(base)) { toast('warning', '还没有任何设定，无需导出。'); return exportText(); }
      text = buildExportText(base);
      cats = (base.cats || []).filter((c) => c.name !== REL_CAT_NAME).length;
    }
    const bytes = byteLen(text);
    sheetSaveName = legacy ? ('世界基底-自动-旧结构-v1-' + stamp() + '.json') : ('世界基底-自动-设定-v2-' + stamp() + '.json');
    const copied = copyText(text);          // 仍先自动复制一次（老习惯，最省事）
    const incRow = legacy ? '' :
      '<div class="sjda-sheetnote" style="margin-top:4px">可选附带（勾选后重新生成导出内容）：</div>'
      + '<div class="sjda-itemrelacts" style="margin-top:2px;flex-wrap:wrap">'
      + '<label class="sjda-secrow" style="margin:0"><input type="checkbox" data-sjda-expinc="cats"' + (exportInc.cats ? ' checked' : '') + '> 分类配置</label>'
      + '<label class="sjda-secrow" style="margin:0"><input type="checkbox" data-sjda-expinc="play"' + (exportInc.play ? ' checked' : '') + '> 叙事视角</label>'
      + '<label class="sjda-secrow" style="margin:0"><input type="checkbox" data-sjda-expinc="chronicle"' + (exportInc.chronicle ? ' checked' : '') + '> 前传编年史（续集继承）</label>'
      + '</div>';
    openSheet({
      title: legacy ? '导出旧结构（版本 1）' : '导出设定（版本 2）',
      body: (legacy ? '<div class="sjda-sheetnote">当前是旧结构（只读）。请导出后用<b>桌面编辑器</b>迁移成版本 2，再导入新结构。</div>' : '')
        + '<div class="sjda-stat"><span>分类 <b>' + cats + '</b></span><span>条目 <b>' + n + '</b></span><span>体积 <b>' + bytes + '</b> 字节</span></div>'
        + incRow
        + '<div class="sjda-sheetnote ' + (copied ? 'sjda-sheetok">✓ 已复制到剪贴板，可直接去目标聊天粘贴' : 'sjda-sheetbad">✗ 复制到剪贴板失败 —— 请点下面的文本框全选后手动复制') + '</div>'
        + '<textarea class="sjda-sheetarea" data-sjda-exporttext="1" readonly>' + esc(text) + '</textarea>',
      foot: '<button class="sjda-btn" data-sjda-sheetcopy="1">再复制一次</button>'
        + (!legacy ? '<button class="sjda-btn" data-sjda-explorebook="1" title="转为标准 SillyTavern 世界书 JSON">导出 ST 世界书</button>' : '')
        + '<button class="sjda-btn sjda-btn-primary" data-sjda-sheetsave="1" title="部分设备的浏览器不允许下载；失败就用复制">保存为文件</button>'
        + '<button class="sjda-btn sjda-btn-close" data-sjda-sheetclose="1">关闭</button>',
    });
    return text;
  }

  function removePickInput() {
    if (!pickInputEl) return;
    try { if (pickInputEl.remove) pickInputEl.remove(); } catch (e) {}
    pickInputEl = null;
  }

  function pickImportFile(sel) {
    /* ⚠️ 动作表传进来的是**属性值**，不是选择器：
     *   data-sjda-pickfile="1"      → 默认导入框
     *   data-sjda-pickfile="tplbkp" → 模板备份那个导入框
     * 必须拼成 [data-sjda-importtext="…"]，直接拿去 querySelector 会当**标签名**找（找不到 → 静默无反应）。
     * v2.10.1：这就是「选完文件但什么都没发生」的原因。仍兼容直接传选择器（以 [ 开头）。 */
    const target = (!sel || sel === '1') ? '[data-sjda-importtext]'
      : (String(sel).charAt(0) === '[') ? String(sel)
      : '[data-sjda-importtext="' + String(sel) + '"]';
    const doc = hostDoc();
    if (!doc || !doc.createElement || !doc.body) { sheetErr('当前环境不支持「选择文件」，请改用粘贴。'); return; }
    removePickInput();
    try {
      const inp = doc.createElement('input');
      inp.type = 'file';
      inp.accept = '.json,application/json,text/plain';
      inp.style.position = 'fixed';
      inp.style.left = '-9999px';
      inp.style.width = '1px';
      inp.style.height = '1px';
      inp.setAttribute('aria-hidden', 'true');
      inp.addEventListener('change', () => {
        const f = inp.files && inp.files[0];
        removePickInput();          // 先把 input 收掉，再读文件
        if (f) readIntoImportBox(f, target);
      });
      doc.body.appendChild(inp);
      pickInputEl = inp;
      inp.click();
    } catch (e) {
      warn('打开文件选择失败', e);
      removePickInput();
      sheetErr('打不开文件选择器，请改用粘贴。');
    }
  }

  // 把一个 File 读成文本，填进导入框（不提交）。sel 可指定别的框（模板备份用 tplbkp）
  function readIntoImportBox(file, sel) {
    if (!file) return;
    const s = sheetEl();
    const ta = (s && s.querySelector) ? s.querySelector(sel || '[data-sjda-importtext]') : null;
    /* v2.10.1：找不到目标框**一定要出声** —— 以前静默 return，用户看到的就是「选完文件没反应」。 */
    if (!ta) {
      warn('readIntoImportBox 找不到导入框', sel);
      sheetErr('找不到导入框（面板可能已切走）。关掉浮层重开一次，再选文件；或改用粘贴。');
      return;
    }
    const done = (text) => {
      ta.value = String(text == null ? '' : text);
      sheetErr('');
      log('已读入文件：' + (file.name || '(无名)') + '｜' + byteLen(ta.value) + ' 字节');
      toast('info', '已读入「' + (file.name || '文件') + '」（' + byteLen(ta.value) + ' 字节）。核对后点「导入并替换」。');
    };
    const fail = (e) => {
      const m = (e && e.message) ? e.message : e;
      sheetErr('读取文件失败：' + m + '\n（也可以改用粘贴）');
    };
    try {
      if (typeof file.text === 'function') {
        const p = file.text();
        if (p && typeof p.then === 'function') { p.then(done).catch(fail); return; }
      }
    } catch (e) { /* 退回 FileReader */ }
    try {
      const w = hostWin();
      const FR = w.FileReader || (typeof FileReader !== 'undefined' ? FileReader : null);
      if (!FR) { sheetErr('当前环境不支持读取文件，请改用粘贴。'); return; }
      const fr = new FR();
      fr.onload = () => done(fr.result);
      fr.onerror = () => fail(fr.error || '读取出错');
      fr.readAsText(file);
    } catch (e) { fail(e); }
  }

  // 把 .json 直接拖进导入浮层也能读（桌面端本来就有拖拽，手机端保持一致的直觉）
  function attachDropToSheet(s) {
    if (!s || !s.addEventListener) return;
    const hasFiles = (e) => {
      const dt = e && e.dataTransfer;
      if (!dt || !dt.types) return false;
      try { return Array.prototype.indexOf.call(dt.types, 'Files') >= 0 || String(dt.types).indexOf('Files') >= 0; }
      catch (err) { return false; }
    };
    s.addEventListener('dragenter', (e) => { if (hasFiles(e)) s.classList.add('sjda-drop'); });
    s.addEventListener('dragover', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      try { e.dataTransfer.dropEffect = 'copy'; } catch (err) {}
      s.classList.add('sjda-drop');
    });
    s.addEventListener('dragleave', () => s.classList.remove('sjda-drop'));
    s.addEventListener('drop', (e) => {
      const dt = e && e.dataTransfer;
      if (!dt) return;
      e.preventDefault();
      s.classList.remove('sjda-drop');
      const f = dt.files && dt.files[0];
      if (f) readIntoImportBox(f);
    });
  }

  function doImport() {
    openSheet({
      title: '导入设定（版本 2）',
      body: '<div>点「选择文件」选一个 <b>.json</b>，或把 JSON 粘到下面 / 拖进来；核对后再选一种导入方式：</div>'
        + '<div class="sjda-modepick">'
        +   '<div><b>合并导入</b><span>并进当前设定：同分类 / 二级 / 地理路径 / 标题且字段完全一样的跳过；同名但字段不同的，两条都留并提醒你核对。</span></div>'
        +   '<div><b>导入并替换</b><span>整体换掉当前聊天的全部设定（原来的会没有，建议先「导出」留一份）。旧结构聊天只能用这个方式迁移。</span></div>'
        + '</div>'
        + '<div class="sjda-pickrow">'
        +   '<button class="sjda-btn" data-sjda-pickfile="1">选择 .json 文件…</button>'
        +   '<span class="sjda-pickhint">也可以把文件直接拖进来。只收「版本: 2」的文件；旧版请用桌面编辑器迁移。</span>'
        + '</div>'
        + '<textarea class="sjda-sheetarea" data-sjda-importtext="1" placeholder="{&quot;版本&quot;:2,&quot;分类&quot;:[…],&quot;关系&quot;:[…]}"></textarea>'
        + '<div class="sjda-sheeterr"></div>',
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button>'
        + '<button class="sjda-btn" data-sjda-sheetmerge="1">合并导入</button>'
        + '<button class="sjda-btn sjda-btn-primary" data-sjda-sheetok="1">导入并替换</button>',
      onOpen: (s) => {
        attachDropToSheet(s);
        const ta = s.querySelector('[data-sjda-importtext]');
        if (ta && ta.focus) setTimeout(() => { try { ta.focus(); } catch (e) {} }, 60);
      },
    });
  }

  /* v1.9.0：名词库 / 「转为引用」/ 正文纯文字扫描 一并删除（[[ ]] 机制整体下线）。 */

  /* v1.9.0：名词库 / 「转为引用」/ 正文纯文字扫描 一并删除（[[ ]] 机制整体下线）。 */

  /* v6.5.0：应用导入文件里的可选附带项（分类配置 / 叙事视角）；v6.15.0：前传编年史（替换与合并均支持） */
  function applyImportExtra(extra, merge) {
    if (!extra || typeof extra !== 'object') return;
    if (Array.isArray(extra.prequel) && extra.prequel.length) {
      try { importChronicleAsPrequel(extra.prequel, !!merge); } catch (e) {}
    }
    if (merge) return;
    if (extra.catsCfg) {
      try { writeCatsCfg(extra.catsCfg); applyCatsRuntime(); } catch (e) {}
    }
    if (extra.playMode) { try { writePlayMode(extra.playMode); } catch (e) {} }
  }

  /* 提交导入（v2）。merge=true → 合并（同键且字段全同才跳过；同名不同字段两条都留）；
   * merge=false → 整体替换（原来的全没，先存快照）。旧结构聊天只能用替换方式迁移。 */
  function doImportCommit(merge) {
    const s = sheetEl();
    const ta = (s && s.querySelector) ? s.querySelector('[data-sjda-importtext]') : null;
    if (!ta) return;
    sheetErr('');
    const r = parseImportEx(ta.value);
    if (!r.ok) { sheetErr(r.error); return; }        // 不清空输入，方便改
    const w = hostWin();
    const n = countItems(r.base);
    const pqCount = (r.extra && Array.isArray(r.extra.prequel)) ? r.extra.prequel.length : 0;
    const legacy = isLegacyChat();

    if (merge && legacy) {
      sheetErr('当前聊天是旧结构（只读）：不能合并导入。\n请用「导入并替换」—— 旧数据会先存进回收站快照，再换成这份新结构。');
      return;
    }

    if (!merge) {
      const curB = readBase();
      const willSnap = legacy ? true : countItems(curB) > 0;
      if (w.confirm && !w.confirm('将替换为 ' + n + ' 条设定（版本 2）'
        + (pqCount ? '，并继承 ' + pqCount + ' 卷前传编年史' : '')
        + '。\n'
        + (willSnap ? '当前的设定会先存一份到「最近删除」，之后可以换回来。\n' : '')
        + '继续？')) return;
      UI.catId = null; UI.itemId = null; UI.mode = 'read';
      const snapped = pushSnapshot(legacy ? '迁移导入替换前的旧结构' : '导入替换前的设定');   // ← 必须在 writeBase 之前
      writeBase(r.base, { replaceLegacy: true });
      /* 导入即新基线：旧楼层回退历史不延续（basis 重置、补丁清空）。 */
      try { weMarkBasis(); } catch (e) {}
      try { applyImportExtra(r.extra, false); } catch (e) {}
      tplUsedWrite(null);
      inject(); closeSheet(); rerender();
      toast('success', '已导入 ' + n + ' 条设定（版本 2）'
        + (pqCount ? '，并继承 ' + pqCount + ' 卷前传编年史' : '')
        + '。'
        + (snapped ? '原来的设定已存进「最近删除」，可以换回来。' : ''));
      return;
    }

    // ---- 合并 ----
    const mg = mergeBase(readBase(), r.base);
    const rep = mg.report;
    if (!rep.addedItems && !rep.addedRels && !pqCount) {
      toast('info', '没有新内容 —— 文件里的条目当前都已经有了（' + rep.skipped.length + ' 条重复被跳过）。');
      log('合并导入：无新增', JSON.stringify(rep));
      return;                                        // 浮层不关，让用户看清提示
    }
    const preview = '合并预览：\n'
      + '· 新增 ' + rep.addedItems + ' 条设定' + (rep.addedRels ? '、' + rep.addedRels + ' 条关系' : '')
      + (pqCount ? '\n· 含 ' + pqCount + ' 卷前传编年史（去重追加，标记为不可变前传）' : '')
      + '\n· 跳过 ' + rep.skipped.filter((x) => x.kind !== 'rel').length + ' 条重复（字段完全一样）'
      + (rep.conflicts.length ? '\n· ' + rep.conflicts.length + ' 条同名但字段不同 → 两条都会保留，稍后请自己核对' : '')
      + '\n\n现有设定的 id / 顺序 / 内容不会被动。继续？';
    if (w.confirm && !w.confirm(preview)) return;

    UI.catId = null; UI.itemId = null; UI.mode = 'read';
    writeBase(mg.base);
    try { applyImportExtra(r.extra, true); } catch (e) {}
    inject(); closeSheet(); rerender();
    toast('success', '已合并：新增 ' + rep.addedItems + ' 条设定'
      + (rep.addedRels ? '、' + rep.addedRels + ' 条关系' : '')
      + (pqCount ? '、前传编年史 ' + pqCount + ' 卷' : '')
      + ' / 跳过 ' + rep.skipped.length + ' 条重复。');
    if (rep.conflicts.length) {
      toast('warning', '同名但字段不同、两条都保留了：' + rep.conflicts.slice(0, 3)
        .map((x) => '「' + (x.title || '(无标题)') + '」')
        .join('、') + (rep.conflicts.length > 3 ? ' 等 ' + rep.conflicts.length + ' 条' : '') + ' —— 请自己核对哪条要删。');
    }
    log('合并导入完成', JSON.stringify(rep));
  }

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
      /* v6.0.0 P4 / v6.12.0：自动分卷总结开关（按聊天存 sjda_story.autoSum；默认关） */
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

