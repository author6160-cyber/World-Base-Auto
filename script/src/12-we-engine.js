  /* ============================================================
   * 9. 主 API 写入：<world_edit>（2026-12-02）
   * ------------------------------------------------------------
   * 授权变更：从「AI 绝不改设定」改为「AI 只能在 <world_edit> 里改」。
   * 边界由世界书写，代码只做机械校验：
   *   · 每轮最多 WE_MAX_OPS 行、最多 WE_MAX_NEW（有方向）/ WE_BASE_NEW（无方向）条新增；
   *   · 带 lock 的条目不可改 / 不可删；
   *   · 删除一律进回收站，可原位恢复；
   *   · 分类必须已存在（否则跳过并说明）—— 自动建分类迟早造出一堆同义分类。
   *
   * 为什么用行协议而不是 JSON：
   *   正文里必然出现引号、括号、换行；JSON 转义错一处整块报废。
   *   行协议坏一行只丢一条，其余照常落盘，而且正则好锚定。
   *
   * 为什么快照只留**最后一条**：
   *   回滚的唯一真实场景是「重新生成 / 编辑上一条」——再往前的消息已经定型，
   *   把历史快照都塞进 chatMetadata 只会让聊天文件无限膨胀。
   * ============================================================ */
  const WE_MAX_OPS = 12;              // 每块最多行数（v4.0.1：8 → 12，配 5 条新增 + 若干修改）
  const MGR_MAX_OPS = 30;             // v5.2.0 副 API 管理员单批上限（12 → 30：专职维护设定，同时完成记录 + 整理）
  const WE_MAX_NEW = 5;               // 有「设定方向」跟踪时的每轮新增额度（v4.0.1：3 → 5）
  const WE_BASE_NEW = 3;              // 无方向时的每轮新增额度（v4.0.1：1 → 3；1 条太少）
  const OPS_KEY = 'sjda_ops';

  /* v1.9.0：从「只留最后一条快照」改成「基线 + 每层补丁」。
   *
   * 旧设计（v1.8.0）只有 o.last 一个槽：回滚的前提是"被重写的就是最后一条"。
   * 实测两个场景直接失守：
   *   ① 重新生成后 AI 没写 <world_edit> → consumeWorldEdit 在读区块那步就 return，
   *      回滚分支根本走不到，上一轮的改动留在设定里；
   *   ② 删除楼层（甚至删掉几轮）没有任何事件监听 → 设定停在删除前的状态。
   *
   * 新设计把状态拆成两半：
   *   basis   —— 一份**全量**状态（用户手动编辑 / 套模板 / 导入这类"事实性"写入时登记）；
   *   patches —— 每层 AI 消息一份**成功行原文**（几行文本，不是全量快照）。
   * 当前状态 = basis 按序重放现存楼层的 patches。删楼 / 滑动 / 编辑都不需要"撤销"，
   * 因为重放只看得见还活着的楼层 —— 这正是记忆增强表格插件在用的模型。
   *
   * patch 的键是**内容指纹**而不是楼层下标：删掉中间一层会让后面每个下标前移，
   * 用下标作键会在删除后全部错位，重放出一份错的设定。
   */
  const opsSlot = kvSlot(OPS_KEY,
    () => ({ v: 2, last: null, basis: null, patches: {}, dirPatches: {} }),
    (o) => (o && typeof o === 'object') ? o : null,
    (v) => !v || (!v.last && !v.basis && !Object.keys(v.patches || {}).length && !Object.keys(v.dirPatches || {}).length
      && !v.mgrLast && !(Array.isArray(v.org) && v.org.length) && !v.orgState && !v.dirLast && !v.maint));
  WE_BASIS_READY = true;
  function readOps() {
    const o = opsSlot.read();
    const patches = (o && o.patches && typeof o.patches === 'object' && !Array.isArray(o.patches))
      ? o.patches : {};
    /* v5.2.0 优化 4：「设定方向 · 立即执行」结果 —— 按锚点 AI 楼层 key 存的批次数组，
     * 重放时紧跟该楼层补丁之后应用；推进基线 / 清 patches 时必须一起清空（否则会重放二次套用）。 */
    const dirPatches = (o && o.dirPatches && typeof o.dirPatches === 'object' && !Array.isArray(o.dirPatches))
      ? o.dirPatches : {};
    return {
      v: 2,
      last: (o && o.last && typeof o.last === 'object') ? o.last : null,
      basis: (o && o.basis && typeof o.basis === 'object' && o.basis.base) ? o.basis : null,
      patches: patches,
      /* v5.1.0 自动整理：org = 还在生效的批次（重放时追加应用、可撤销）；orgLog = 已封存只读记录
       * （手动改设定/导入等推进基线时移入，不再参与重放）；orgState = 轮数计数与上次错误 */
      org: (o && Array.isArray(o.org)) ? o.org : [],
      orgLog: (o && Array.isArray(o.orgLog)) ? o.orgLog : [],
      orgState: (o && o.orgState && typeof o.orgState === 'object') ? o.orgState : null,
      /* v5.2.0：副 API 管理员最近一次状态（配置页显示；readOps 必须带出来，否则 writeOps 时会被丢） */
      mgrLast: (o && o.mgrLast && typeof o.mgrLast === 'object') ? o.mgrLast : null,
      /* v6.9.0：第 0 楼开场白已完成标记（避免首轮正式回复重复并入） */
      openingDoneKey: (o && typeof o.openingDoneKey === 'string') ? o.openingDoneKey : '',
      dirPatches: dirPatches,
      dirLast: (o && o.dirLast && typeof o.dirLast === 'object') ? o.dirLast : null,
      /* v6.0.0 P5：最近一次整库维护记录（必须带出，否则 writeOps 时会被丢） */
      maint: (o && o.maint && typeof o.maint === 'object') ? o.maint : null,
    };
  }
  function writeOps(o) { opsSlot.write(o); }

  /* 隐藏正则的运行时状态（2026-12-02）。
   *
   * 为什么要在启动时查一次：这条正则配错**不会有任何报错**，只会表现为
   *   · 两个 only 都没勾 → ST 在「生成后写入」那步就把区块从 mes 里删了（script.js 6478），
   *     脚本从此读不到 —— 症状是"AI 明明说了要记，设定就是不变"；
   *   · 只勾一个 → 要么聊天里露出整块，要么历史里残留（模型会照着模仿）。
   * 两者都极难从现象反推，所以把状态摆进启动日志。 */
  const HIDE_RX_LIST = [
    { id: 'sjda-world-edit-hide',  name: '【世界基底（自动）】隐藏 <world_edit>',  label: '设定' },
  ];
  function hideRegexState() {
    try {
      if (globalThis.__sjdaExtBuiltinHide) return 'OK（插件内置隐藏，无需全局正则）';
      const es = ctx().extensionSettings;
      const arr = es && Array.isArray(es.regex) ? es.regex : null;
      if (!arr) return '查不到（当前 ST 没暴露 extensionSettings.regex）';
      const one = (it) => {
        const r = arr.find((x) => x && (x.id === it.id || String(x.scriptName || '') === it.name));
        if (!r) return '未导入';
        if (r.disabled) return '已停用';
        if (!r.markdownOnly || !r.promptOnly) return '未勾全';
        if (!r.runOnEdit) return 'runOnEdit 未开';
        return 'OK';
      };
      const rows = HIDE_RX_LIST.map((it) => ({ it: it, st: one(it) }));
      if (rows.every((x) => x.st === 'OK')) return 'OK';
      return rows.map((x) => x.it.label + ' ' + x.st).join(' ｜ ');
    } catch (e) { return '查不到（' + ((e && e.message) || e) + '）'; }
  }

  /* 提取区块。别名兜底：模型会把语义化标签**翻译**成中文（这个坑踩过多次），
   * 只认字面 <world_edit> 的话会整轮读不到 —— 而"读不到"和"没写"长得一样。 */
  function weExtract(text) {
    let s = String(text == null ? '' : text);
    if (!s) return null;
    /* v6.5.0：忽略行内反引号片段（正文里写 `<world_edit>` 不该被当成区块） */
    s = s.replace(/`[^`\n]*`/g, ' ');
    const OPEN = '[<＜]\\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\\s*[>＞]';
    const CLOSE = '[<＜]\\s*[\\/／]\\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\\s*[>＞]';
    const re = new RegExp(OPEN + '([\\s\\S]*?)' + CLOSE, 'gi');
    const blocks = [];
    let m;
    while ((m = re.exec(s))) blocks.push(String(m[1] || ''));
    if (blocks.length) return blocks.join('\n');     // v6.5.0：多块合并
    /* v6.5.0：无闭合块时的未闭合尾兜底（只有开标签没有闭标签 → 取开标签之后到文末） */
    const om = new RegExp(OPEN, 'i').exec(s);
    if (om) return s.slice(om.index + om[0].length);
    return null;
  }

  /* 一行拆成 { sym, parts }。全角符号一起收 —— 手机上中文输入法打出来就是全角。 */
  /* 首字段归一（2026-12-04）。
   * 真机上模型会写 `+ [人物] 林知夏｜17 岁…` —— 分类用方括号包着、标题紧跟其后。
   * 处理三种写法：
   *   `[人物] 林知夏｜正文`   → ['人物', '林知夏', '正文']
   *   `[人物]｜林知夏｜正文`  → ['人物', '林知夏', '正文']
   *   `【人物】林知夏｜正文`  → ['人物', '林知夏', '正文']
   */
  function weNormCatField(parts) {
    const arr = parts.slice();
    if (!arr.length) return arr;
    const head = String(arr[0] || '').trim();
    if (!head) return arr;
    const m = head.match(/^[\[【（(]\s*([^\]】）)]+?)\s*[\]】）)]\s*([\s\S]*)$/);
    if (!m) return arr;
    const cat = String(m[1] || '').trim();
    const rest = String(m[2] || '').trim();
    if (!cat) return arr;
    const out = [cat];
    if (rest) out.push(rest);
    for (let i = 1; i < arr.length; i++) out.push(arr[i]);
    return out;
  }

  /* 没有竖线时的回退切分：从「标题 + 描述」里切出标题（2026-12-04）。
   * 判据：标题短、不含句读。按「第一个冒号」→「第一个空格或句读」切；切不出来就原样返回。 */
  function weSplitTitleBody(s) {
    const t = String(s == null ? '' : s).trim();
    if (!t) return ['', ''];
    /* v6.5.0：先处理「标题 字段:值」—— 空格后紧跟 字段: 时按空格切（避免把「林知夏 性别:女」切成标题「林知夏 性别」） */
    const km = t.match(/^(.{1,20}?)\s+([\u4e00-\u9fa5A-Za-z0-9_]{1,12}\s*[:：][\s\S]*)$/);
    if (km) {
      const a = String(km[1] || '').trim();
      const b = String(km[2] || '').trim();
      if (a && b) return [a, b];
    }
    const i = t.search(/[：:]/);
    if (i > 0 && i <= 12 && !/[，。；、\s]/.test(t.slice(0, i))) {
      const a = t.slice(0, i).trim();
      const b = t.slice(i + 1).trim();
      if (a && b) return [a, b];
    }
    const m = t.match(/^(.{1,12}?)(?:\s+|[，。；、])([\s\S]+)$/);
    if (m) {
      const a = String(m[1] || '').trim();
      const b = String(m[2] || '').trim();
      if (a && b) return [a, b];
    }
    return [t, ''];
  }

  /* 解析一行操作（v2）。
   * 新增：`- = 甲｜乙｜…` 识别为关系删除（sym 仍为 '='，带 del:true）。 */
  function weParseLine(raw) {
    const line = String(raw == null ? '' : raw).trim();
    if (!line) return null;
    const m = line.match(/^([+\-~＝=＃#？?！!＋－～$＄%％])\s*(.*)$/);
    if (!m) return null;
    const sym = m[1].replace(/[＋]/g, '+').replace(/[－]/g, '-').replace(/[～]/g, '~')
      .replace(/[＝]/g, '=').replace(/[＃]/g, '#').replace(/[？]/g, '?').replace(/[！]/g, '!').replace(/[＄]/g, '$').replace(/[％]/g, '%');
    /* 竖线家族全认：`｜`(全角) `|` `丨`(竖笔画) `∣` `¦` `│` `‖`。空格分隔不认。 */
    let parts = String(m[2] || '').split(/\s*[｜|丨∣¦│‖]\s*/).map((x) => String(x || '').trim());
    parts = parts.filter((x) => x !== '');       // v6.5.0：空段全部过滤（含尾随分隔符）
    /* 关系删除：`- = 甲｜乙｜类型` → 归成 `= 甲｜乙｜类型` + del:true */
    if (sym === '-' && parts.length && /^[=＝]\s*/.test(parts[0])) {
      parts[0] = parts[0].replace(/^[=＝]\s*/, '').trim();
      if (!parts[0]) parts.shift();
      return { sym: '=', del: true, parts: parts, raw: line };
    }
    /* 只有"首字段是分类"的三种符号需要归一；# 的首字段是子符号，动它会拆坏。 */
    if (sym === '+' || sym === '~' || sym === '-') parts = weNormCatField(parts);

    /* 回退：模型省掉分隔符时，整块会挤在第二个字段里。只在两段时动手。 */
    if (sym === '+' && parts.length === 2) {
      const sp = weSplitTitleBody(parts[1]);
      if (sp[0] && sp[1]) parts = [parts[0], sp[0], sp[1]];
    }
    /* 修改行同理：`~ 人物｜林知夏 性别:女` 要在字段名之前断开（v6.5.0：正则由字段表动态生成）。 */
    if (sym === '~' && parts.length === 2) {
      const k = parts[1].search(WE_KV_SPLIT_RE);
      if (k > 0) {
        const a = parts[1].slice(0, k).trim();
        const b = parts[1].slice(k).trim();
        if (a && b) parts = [parts[0], a, b];
      }
    }
    return { sym: sym, parts: parts, raw: line };
  }

  /* `字段:xxx` —— 中英文冒号都收。没有冒号/冒号在开头 → null。 */
  function weKV(s) {
    const t = String(s == null ? '' : s).trim();
    const i = t.search(/[:：]/);
    if (i <= 0) return null;
    return { k: t.slice(0, i).trim(), v: t.slice(i + 1).trim() };
  }

  /* 控制键（不是模板字段）：触发/粘性/跟随/锁定/停用/二级/上级/标题/关系/正文 */
  const WE_CTRL_KEYS = /^(触发|触发词|粘性|跟随|跟随关系|锁定|停用|类型|类别|二级|上级|标题|名称|关系|正文)$/;
  /* 全部模板字段键 + 别名（用于字段扫描器判定"这一段是不是新字段"） */
  const WE_ALL_FIELD_KEYS = (() => {
    const s = new Set(['关系', '正文']);
    for (const d of CAT_DEFS) {
      for (const f of (d.fields || [])) s.add(f.k);
      for (const sub of Object.keys(d.subFields || {})) for (const f of d.subFields[sub]) s.add(f.k);
    }
    for (const k of Object.keys(FIELD_ALIAS)) s.add(k);
    for (const k of Object.values(FIELD_ALIAS)) s.add(k);
    for (const f of PLAYER_FIELDS) s.add(f.k);     // v5.0.0：玩家独有字段（衣装）也要能被字段扫描器认成新段
    return s;
  })();
  /* v6.5.0：`~ 标题 字段:值` 兜底切分用 —— 由字段表 + 控制键动态生成（长键优先，避免前缀误切） */
  const WE_KV_SPLIT_RE = (() => {
    const keys = new Set(WE_ALL_FIELD_KEYS);
    for (const k of ['触发', '触发词', '粘性', '跟随', '跟随关系', '锁定', '停用', '类型', '类别', '二级', '上级', '标题', '名称']) keys.add(k);
    const alt = Array.from(keys).filter(Boolean).sort((a, b) => b.length - a.length)
      .map((x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    return new RegExp('(?:' + alt + ')\\s*[:：]');
  })();

  /* 字段扫描器（v2）：先按 `｜` 切成段，从第 3 段起只认「已知字段键 / 控制键 + 冒号」为新段；
   * 其它段一律用 `｜` 拼回上一字段的值（字段值里带 `｜` 不会被切坏）。不按 `；` 拆字段。
   * v6.5.0：未知的中文「键:值」段也切成独立段（交给调用方报「字段不在模板里」，不再静默拼进上一字段值）。 */
  function weScanKV(parts, startIdx) {
    const segs = [];
    for (let i = startIdx; i < parts.length; i++) {
      const raw = String(parts[i] == null ? '' : parts[i]).trim();
      const kv = weKV(raw);
      let isNew = false;
      if (kv) {
        const k0 = kv.k.replace(/\s+/g, '');
        if (WE_CTRL_KEYS.test(k0) || WE_ALL_FIELD_KEYS.has(k0)) isNew = true;
        else if (/^[\u4e00-\u9fa5][\u4e00-\u9fa5A-Za-z0-9_]{0,11}$/.test(k0)) isNew = true;
      }
      if (isNew) segs.push({ k: kv.k.replace(/\s+/g, ''), v: kv.v });
      else if (segs.length) segs[segs.length - 1].v = segs[segs.length - 1].v + '｜' + raw;
      else segs.push({ k: '', v: raw });
    }
    return segs;
  }

  /* 分类归一：`[分类]` 括号、`分类/二级`、`分类·二级`、同义词表；对不上 → null。 */
  function weResolveCat(raw) {
    let s = String(raw == null ? '' : raw).trim();
    if (!s) return null;
    s = s.replace(/^[\[【（(]+/g, '').replace(/[\]】）)]+$/g, '').trim();
    let catTok = s, subTok = '';
    const m = s.match(/^(.+?)\s*[\/／·•]\s*(.+)$/);
    if (m) { catTok = m[1].trim(); subTok = m[2].trim(); }
    let cat = '';
    if (catDef(catTok)) cat = catTok;
    else if (CAT_ALIAS[catTok]) { cat = CAT_ALIAS[catTok][0]; if (!subTok) subTok = CAT_ALIAS[catTok][1] || ''; }
    if (!cat) return null;
    const def = catDef(cat);
    if (def.subs) {
      if (subTok) {
        const cand = SUB_ALIAS[subTok] || subTok;
        if (def.subs.indexOf(cand) < 0) return { cat, sub: def.defaultSub || def.subs[0], badSub: subTok };
        return { cat, sub: cand };
      }
      return { cat, sub: def.defaultSub || def.subs[0] };
    }
    return { cat, sub: '' };
  }

  function weFieldListHint(cat, sub, opts) {
    const fs = fieldsOf(cat, sub);
    const includeAuthorOnly = !!(opts && opts.includeAuthorOnly);
    const plain = fs.filter((f) => f.t !== 'rel' && (includeAuthorOnly || f.k !== '长期规划'));
    const req = plain.filter((f) => f.req).map((f) => f.k);
    const opt = plain.filter((f) => !f.req).map((f) => f.k);
    const rels = fs.filter((f) => f.t === 'rel').map((f) => f.k);
    let s = '';
    if (req.length) s += '必填：' + req.join('、');
    if (opt.length) s += (s ? '；' : '') + '可选：' + opt.join('、');
    if (rels.length) s += (s ? '；' : '') + '关系型（走 = 行）：' + rels.join('、');
    return s || '无字段';
  }
  function weRelSampleHint(cat, sub, fd) {
    if (!fd) return '请改用 = 行：= 甲｜乙｜关系类型';
    switch (fd.rel) {
      case 'affil': return '请用 = 行：= 角色名｜势力名｜甲称:学生';
      case 'own': case 'owner': return '请用 = 行：= 器物名｜角色名｜归属';
      case 'pet': case 'master': return '请用 = 行：= 动物名｜角色名｜主人';
      case 'member': return '请用 = 行：= 角色名｜势力名｜甲称:学生';
      case 'place': return '请用 = 行：= 势力名｜地名｜位置（可加 甲称:主校区）';
      case 'aboutRole': case 'aboutOrg': case 'aboutGeo': return '请用 = 行：= 历史名｜目标名｜关联';
      default: return '请改用 = 行：= 甲｜乙｜关系类型';
    }
  }
  function weCheckRequired(cat, sub, fields) {
    const miss = [];
    for (const k of requiredOf(cat, sub)) {
      const v = fields && fields[k];
      if (v == null || String(v).trim() === '') miss.push(k);
    }
    return miss;
  }
  /* v5.0.0 修：占位值（不详 / 未知 / 不明 / 未知晓）—— 只能填进空字段或原本就是占位的字段。
   * AI 写入时若用占位值覆盖已有的明确值（如把「年龄:34」写成「年龄:不详」）一律挡下，
   * 防模型在 + 合并 / ~ 更新时把正文已写明或以前记下的值洗掉。 */
  function weIsPlaceholderVal(v) {
    const t = String(v == null ? '' : v).trim().replace(/[。.！!？?\s]+$/g, '');
    return t === '不详' || t === '未知' || t === '不明' || t === '未知晓';
  }
  function wePlaceholderOverwriteWhy(k, oldV, newV) {
    return '「' + k + '」已有明确值「' + String(oldV).trim() + '」，不能用「' + String(newV).trim() + '」覆盖（正文没写就保留原值，不要改）';
  }

  /* 地理路径切段（`/ ／ > ＞ ›`）；单段返回 [title]。 */
  function weGeoPathSegs(s) {
    const raw = String(s == null ? '' : s).trim();
    if (!raw) return [];
    return raw.split(/\s*[\/／>＞›]\s*/).map((x) => String(x || '').trim());
  }
  /* 按路径从根往下找地理条目（精确匹配、每层唯一）。 */
  function weFindGeoByPath(base, segs) {
    const c = (base.cats || []).find((x) => x.name === '地理环境');
    const items = (c && c.items) || [];
    let cur = null;
    for (let i = 0; i < segs.length; i++) {
      if (!segs[i]) return { ok: false, at: i };
      const cand = items.filter((x) => x && !x.rel && String(x.title || '').trim() === segs[i]
        && (i === 0 ? !x.parent : (cur && x.parent === cur.id)));
      if (!cand.length) return { ok: false, at: i };
      if (cand.length > 1) return { ok: false, at: i, dup: true };
      cur = cand[0];
    }
    return { ok: true, item: cur };
  }
  /* 按名字 / 路径找地理条目（`上级:` 的值）：唯一命中才返回。 */
  function weFindGeoRef(base, token) {
    const segs = weGeoPathSegs(token);
    if (!segs.length || segs.some((x) => !x)) return { ok: false };
    if (segs.length > 1) return weFindGeoByPath(base, segs);
    const c = (base.cats || []).find((x) => x.name === '地理环境');
    const cand = ((c && c.items) || []).filter((x) => x && !x.rel && String(x.title || '').trim() === segs[0]);
    if (cand.length === 1) return { ok: true, item: cand[0] };
    return { ok: false, dup: cand.length > 1 };
  }

  /* 分类 token 是否显式写了二级（`角色·动物` / `角色/动物` / 别名 `动物` / `宠物`）；只写 `角色` 不算 ——
   * 新建时仍用默认子，但 `~` / `-` 定位不按默认子过滤（否则不写类别就改不到动物等非默认子条目）。 */
  function weCatExplicitSub(raw) {
    const s0 = String(raw == null ? '' : raw).trim().replace(/^[\[【（(]+/g, '').replace(/[\]】）)]+$/g, '').trim();
    if (/[\/／·•]/.test(s0)) return true;
    return !!(CAT_ALIAS[s0] && CAT_ALIAS[s0][1]);
  }
  /* 条目定位（v2）：地理按路径 / 唯一标题；其余按标题（`二级:标题` / `分类:标题` 消歧）。 */
  function weLocateItem(base, cat, token, subHint) {
    const c = (base.cats || []).find((x) => x.name === cat);
    if (!c) return { ok: false, why: '分类「' + cat + '」不存在' };
    const raw = String(token == null ? '' : token).trim();
    if (!raw) return { ok: false, why: '要写条目名' };
    const items = (c.items || []).filter((x) => x && !x.rel);
    const def = catDef(cat);
    if (def && def.tree) {
      const segs = weGeoPathSegs(raw);
      if (segs.some((x) => !x)) return { ok: false, why: '地理路径有空段：' + raw };
      if (segs.length > 1) {
        const h = weFindGeoByPath(base, segs);
        if (!h.ok) return { ok: false, why: '找不到地理路径「' + segs.join('/') + '」（第 ' + ((h.at || 0) + 1) + ' 段「' + String(segs[h.at || 0] || '') + '」对不上' + (h.dup ? '：仍有多条同名，请写全路径' : '') + '）' };
        return { ok: true, item: h.item };
      }
      const hit = items.filter((x) => String(x.title || '').trim() === raw);
      if (!hit.length) return { ok: false, why: '「地理环境」里找不到「' + raw + '」' };
      if (hit.length > 1) return { ok: false, why: '有多个同名地理条目「' + raw + '」，请写路径（如 中国/' + raw + '）' };
      return { ok: true, item: hit[0] };
    }
    let subFilter = subHint || '';
    let title = raw;
    const mm = raw.match(/^([^:：]{1,10})[:：]\s*(.+)$/);
    if (mm) {
      const p1 = mm[1].trim();
      let cand = '';
      if (def && def.subs && def.subs.indexOf(p1) >= 0) cand = p1;
      else if (def && def.subs && SUB_ALIAS[p1] && def.subs.indexOf(SUB_ALIAS[p1]) >= 0) cand = SUB_ALIAS[p1];
      if (cand) { subFilter = cand; title = mm[2].trim(); }
    }
    const hit = items.filter((x) => titleHitsItem(x, title)
      && (!subFilter || !def || !def.subs || String(x.sub || def.defaultSub || '') === subFilter));
    if (!hit.length) return { ok: false, why: '「' + cat + (subFilter ? '·' + subFilter : '') + '」里找不到「' + title + '」' };
    if (hit.length > 1) {
      const desc = hit.map((x) => (x.sub || '') || '?').join('、');
      return { ok: false, why: '「' + cat + '」里有多个同名「' + title + '」（' + desc + '），请写 二级:标题（如 人物:' + title + '）' };
    }
    return { ok: true, item: hit[0] };
  }

  /* 关系端点解析（`=` 行）：全分类按标题找；支持 `二级:标题` / `分类:标题` / 地理路径；不唯一 → 报歧义。 */
  function weRelResolve(base, token) {
    const raw = String(token == null ? '' : token).trim();
    if (!raw) return { ok: false, why: '缺条目名' };
    /* v5.0.0 修：`<user>` 含 `>`，不能当地理路径（宏名 / 「玩家」别名走标题 / 玩家别名解析） */
    if (/[\/／>＞›]/.test(raw) && !isUserMacroName(raw)) {
      const h = weFindGeoByPath(base, weGeoPathSegs(raw));
      if (h.ok) return { ok: true, item: h.item, cat: '地理环境' };
      return { ok: false, why: '找不到地理路径「' + raw + '」' };
    }
    let catFilter = '', subFilter = '', title = raw;
    const mm = raw.match(/^([^:：]{1,10})[:：]\s*(.+)$/);
    if (mm) {
      const p1 = mm[1].trim();
      if (catDef(p1)) catFilter = p1;
      else if (CAT_ALIAS[p1]) { catFilter = CAT_ALIAS[p1][0]; subFilter = CAT_ALIAS[p1][1] || ''; }
      else {
        const ss = SUB_ALIAS[p1] || p1;
        if (CAT_DEFS.some((d) => (d.subs || []).indexOf(ss) >= 0)) subFilter = ss;
      }
      if (catFilter || subFilter) title = mm[2].trim();
    }
    const hits = [];
    for (const c of (base.cats || [])) {
      if (c.name === REL_CAT_NAME) continue;
      if (catFilter && c.name !== catFilter) continue;
      for (const it of (c.items || [])) {
        if (!it || it.rel) continue;
        if (!titleHitsItem(it, title)) continue;
        if (subFilter && String(it.sub || '') !== subFilter) continue;
        hits.push({ cat: c.name, item: it });
      }
    }
    if (!hits.length) return { ok: false, why: '找不到「' + raw + '」这条设定（关系两端必须是已有条目）' };
    if (hits.length > 1) {
      const desc = hits.slice(0, 4).map((x) => (x.cat + (x.item.sub ? '·' + x.item.sub : ''))).join('、');
      return { ok: false, why: '「' + raw + '」有多条同名（' + desc + '），请写 二级:标题 或 地理路径' };
    }
    return { ok: true, item: hits[0].item, cat: hits[0].cat };
  }

  /* 新增（v2）：`+ 分类｜标题｜字段:值…｜控制键:值…`
   * 先合并同名（写出的字段覆盖、其余保留）→ 合并后整条校验必填；新条目直接校验必填。 */
  /* v5.2.0：触发词只留彼此不重叠的最短叫法（与旧整理引擎同一口径，覆盖所有行协议写入）。
   * 正文按 indexOf 子串匹配：包含短词的长词永远轮不到它触发（「麦格教授」⊃「麦格」）。
   * 保留原顺序里存活的词；同批短长并存只留短词。 */
  function weNormTriggers(arr) {
    const raw = [];
    for (const x of (Array.isArray(arr) ? arr : [])) {
      const w = String(x == null ? '' : x).trim();
      if (w && raw.indexOf(w) < 0) raw.push(w);
    }
    return raw.filter((w) => !raw.some((k) => k.length < w.length && w.indexOf(k) >= 0));
  }

  function weAddV2(base, parts, ctx) {
    ctx = ctx || {};
    const rc = weResolveCat(parts[0]);
    if (!rc) return { ok: false, why: '分类固定为 8 类（' + CAT_NAMES.join(' / ') + '），不认「' + String(parts[0] || '') + '」' };
    if (rc.badSub) return { ok: false, why: '「' + rc.cat + '」的二级只能是：' + subsOf(rc.cat).join(' / ') + '（你写的是「' + rc.badSub + '」）' };
    const cat = rc.cat;
    const def = catDef(cat);
    const rawTitle = String(parts[1] == null ? '' : parts[1]).trim();
    if (!rawTitle) return { ok: false, why: '新增必须带标题：+ 分类｜标题｜字段:值…' };
    let title = rawTitle, parentPath = null;
    if (def.tree) {
      const ps = weGeoPathSegs(rawTitle);
      if (ps.some((x) => !x)) return { ok: false, why: '地理路径有空段：' + rawTitle };
      if (ps.length > 1) { title = ps[ps.length - 1]; parentPath = ps.slice(0, -1); }
    }
    const segs = weScanKV(parts, 2);
    let sub = rc.sub || (def.subs ? (def.defaultSub || def.subs[0]) : '');
    for (const s of segs) {
      if (!s.k || !/^(类型|类别|二级)$/.test(s.k)) continue;
      if (!def.subs) return { ok: false, why: '「' + cat + '」没有二级（不能写「' + s.k + '」）' };
      const cand = SUB_ALIAS[s.v.trim()] || s.v.trim();
      if (def.subs.indexOf(cand) < 0) return { ok: false, why: '「' + cat + '」的二级只能是：' + def.subs.join(' / ') + '（你写的是「' + s.v + '」）' };
      sub = cand;
    }
    const fields = {};
    let trigger = null, sticky = null, follow = null, lock = null, off = null, parentTok = null, hasTriggerCtrl = false;
    for (const s of segs) {
      if (!s.k) {
        if (s.v) {
          const kv0 = weKV(s.v);
          if (kv0 && /^[\u4e00-\u9fa5A-Za-z0-9_]{1,12}$/.test(kv0.k)) {
            return { ok: false, why: '字段「' + kv0.k + '」不在「' + cat + (def.subs ? '·' + sub : '') + '」的模板里；可用字段：' + weFieldListHint(cat, sub) };
          }
          return { ok: false, why: '字段要写成「字段名:值」（如 介绍:…）。本类可用字段：' + weFieldListHint(cat, sub) };
        }
        continue;
      }
      const k = s.k, v = s.v;
      if (k === '触发' || k === '触发词') { hasTriggerCtrl = true; trigger = weNormTriggers(v.split(/[,，、\s]+/).map((x) => x.trim()).filter(Boolean)); continue; }
      if (k === '粘性') { const n = parseInt(v, 10); if (Number.isFinite(n) && n >= 0) sticky = Math.min(n, 9); continue; }
      if (k === '跟随' || k === '跟随关系') { follow = /^(是|true|1|y|yes)$/i.test(v); continue; }
      if (k === '锁定') {
        if (!ctx.replay) return { ok: false, why: 'AI 不能写入「锁定」控制项（只能由作者手动锁定）' };
        lock = /^(是|true|1|y|yes)$/i.test(v); continue;
      }
      if (k === '停用') { off = /^(是|true|1|y|yes)$/i.test(v); continue; }
      if (k === '类型' || k === '类别' || k === '二级') continue;
      if (k === '上级') { if (!def.tree) return { ok: false, why: '只有地理环境能写「上级」' }; parentTok = v.trim(); continue; }
      if (k === '标题' || k === '名称') continue;
      if (k === '关系') return { ok: false, why: '关系不写在 + 行：请改用 = 行，例如 = 林知夏｜青龙会｜甲称:学生' };
      if (k === '正文') return { ok: false, why: '此分类没有自由正文；可用字段：' + weFieldListHint(cat, sub) };
      const fk = normFieldKey(cat, sub, k);
      if (!fk) return { ok: false, why: '字段「' + k + '」不在「' + cat + (def.subs ? '·' + sub : '') + '」的模板里；可用字段：' + weFieldListHint(cat, sub) };
      if (fk === '长期规划') return { ok: false, why: '「长期规划」由作者填写，AI 不能改或在新建时写入' };
      const fd = fieldsOf(cat, sub).find((f) => f.k === fk);
      if (fd && fd.t === 'rel') return { ok: false, why: '「' + fk + '」是关系型字段，不写在 + 行：' + weRelSampleHint(cat, sub, fd) };
      fields[fk] = String(v == null ? '' : v);
    }
    /* 地理上级：`上级:` 优先；否则路径里找最深的已存在前缀；缺层不进反馈、不挡。 */
    let parentId = '';
    let wantParent = '';
    if (def.tree) {
      if (parentTok) {
        const h = weFindGeoRef(base, parentTok);
        if (h.ok) parentId = h.item.id; else wantParent = parentTok;
      } else if (parentPath && parentPath.length) {
        /* 缺层容错：从最靠近标题的祖先往前找（江苏/南京/鼓楼区 而 江苏 还没建 → 挂到 南京）。 */
        for (let i = 0; i < parentPath.length; i++) {
          const h = weFindGeoByPath(base, parentPath.slice(i));
          if (h.ok) { parentId = h.item.id; break; }
        }
      }
    }
    const c = (base.cats || []).find((x) => x.name === cat);
    if (!c) return { ok: false, why: '分类「' + cat + '」不存在' };
    const items = c.items || (c.items = []);
    let hit = null;
    if (def.tree) {
      hit = items.find((x) => x && !x.rel && String(x.title || '').trim() === title && String(x.parent || '') === String(parentId || '')) || null;
    } else {
      hit = items.find((x) => x && !x.rel && titleHitsItem(x, title)
        && String(x.sub || def.defaultSub || '') === String(def.subs ? sub : '')) || null;
      if (!hit) {
        const other = items.find((x) => x && !x.rel && titleHitsItem(x, title));
        if (other && def.subs) {
          return { ok: false, why: '同名条目「' + title + '」在另一二级（' + String(other.sub || '') + '）；要改二级请用 ~ 改类别，或换个标题' };
        }
      }
    }
    if (hit) {
      if (isPlayerItem(hit)) return { ok: false, why: '「' + title + '」是玩家条目：改 ' + PLAYER_AI_FIELDS.join('/') + ' 用 ~ 角色｜玩家名｜字段:值；金钱物品用 $ 行（不要用 +）' };
      if (hit.lock === true) return { ok: false, why: '「' + title + '」已锁定，AI 不可修改' };
      /* v5.0.0 修：+ 撞同名走字段合并时，不许用「不详」等占位值盖掉已有明确值 */
      const overwriteBad = [];
      for (const k of Object.keys(fields)) {
        const ov = String((hit.fields && hit.fields[k]) == null ? '' : hit.fields[k]);
        if (weIsPlaceholderVal(fields[k]) && ov.trim() && !weIsPlaceholderVal(ov)) overwriteBad.push(k);
      }
      if (overwriteBad.length) {
        return { ok: false, why: '合并被挡：' + overwriteBad.map((k) => wePlaceholderOverwriteWhy(k, hit.fields[k], fields[k])).join('；') + '（改已有条目请用 ~ 只写变化的字段；+ 只用于新建条目）' };
      }
      const draft = JSON.parse(JSON.stringify(hit));
      draft.fields = Object.assign({}, draft.fields || {}, fields);
      if (def.subs) draft.sub = sub;
      if (def.tree) { if (parentId) draft.parent = parentId; else if (parentTok === '') delete draft.parent; }
      if (trigger !== null) { if (trigger.length) draft.trigger = trigger; else delete draft.trigger; }
      if (sticky != null) draft.sticky = sticky;
      if (follow === true) draft.follow = true; else if (follow === false) delete draft.follow;
      if (lock === true) draft.lock = true;
      if (off === true) draft.on = false; else if (off === false) delete draft.on;
      const miss = weCheckRequired(cat, draft.sub || sub, draft.fields);
      if (miss.length) return { ok: false, why: '合并后仍缺必填字段：' + miss.join('、') + '（正文没提的必填才写「不详」）' };
      for (const k of Object.keys(hit)) delete hit[k];
      Object.assign(hit, draft);
      return { ok: true, title: title, cat: cat, id: hit.id, updated: true, wantParent: wantParent };
    }
    const miss = weCheckRequired(cat, sub, fields);
    if (miss.length) return { ok: false, why: '缺必填字段：' + miss.join('、') + '（正文没提的必填才写「不详」）' };
    if (items.filter((x) => x && !x.rel && !x.player).length >= MAX_ITEMS) return { ok: false, why: '「' + cat + '」条目已达上限 ' + MAX_ITEMS + ' 条' };
    if (ctx.canAdd === false) {
      return { ok: false, quota: true, why: '超过本轮新增上限 ' + (ctx.maxNew || WE_BASE_NEW) + ' 条' + (ctx.allowAdd ? '' : '（加一条「设定方向」可放宽到 ' + WE_MAX_NEW + ' 条）') };
    }
    const seed = ['item', ctx.layerKey || 'x', String(ctx.opIdx == null ? 0 : ctx.opIdx), cat, sub || '', title].join('|');
    const it = { id: newId(seed), title: title };
    if (def.subs) it.sub = sub;
    if (def.tree && parentId) it.parent = parentId;
    it.fields = fields;
    if (trigger !== null) { if (trigger.length) it.trigger = trigger; }
    else if (def.tree && parentId) it.trigger = [title];     // 地理子条目默认触发词 = 地名（G2）
    if (sticky != null) it.sticky = sticky;
    if (follow === true) it.follow = true;
    if (lock === true) it.lock = true;
    if (off === true) it.on = false;
    items.push(it);
    return { ok: true, title: title, cat: cat, id: it.id, newItem: true, wantParent: wantParent };
  }

  /* 修改（v2）：只改写出来的字段 / 控制键，其余保留；先在副本上改，全部校验通过才落回。 */
  function weUpdV2(base, parts, ctx) {
    const rc = weResolveCat(parts[0]);
    if (!rc) return { ok: false, why: '分类固定为 8 类（' + CAT_NAMES.join(' / ') + '），不认「' + String(parts[0] || '') + '」' };
    if (rc.badSub) return { ok: false, why: '「' + rc.cat + '」的二级只能是：' + subsOf(rc.cat).join(' / ') + '（你写的是「' + rc.badSub + '」）' };
    const cat = rc.cat;
    const def = catDef(cat);
    const loc = weLocateItem(base, cat, parts[1], weCatExplicitSub(parts[0]) ? rc.sub : '');
    if (!loc.ok) return loc;
    const it = loc.item;
    if (it.lock === true) return { ok: false, why: '「' + it.title + '」已锁定，AI 不可修改' };
    if (isPlayerItem(it)) return weUpdV2Player(base, it, parts, ctx);
    const oldTitleW = String(it.title || '').trim();
    const segs = weScanKV(parts, 2);
    const oldSub = def.subs ? String(it.sub || def.defaultSub || '') : '';
    let sub = oldSub, subChanged = false;
    for (const s of segs) {
      if (!s.k || !/^(类型|类别|二级)$/.test(s.k)) continue;
      if (!def.subs) return { ok: false, why: '「' + cat + '」没有二级（不能写「' + s.k + '」）' };
      const cand = SUB_ALIAS[s.v.trim()] || s.v.trim();
      if (def.subs.indexOf(cand) < 0) return { ok: false, why: '「' + cat + '」的二级只能是：' + def.subs.join(' / ') };
      if (cand !== oldSub) { sub = cand; subChanged = true; }
    }
    const draft = JSON.parse(JSON.stringify(it));
    draft.fields = draft.fields || {};
    if (def.subs) draft.sub = sub;
    if (subChanged) {
      /* 切换二级 → 按新模板归一（非新模板字段丢弃） */
      const nf = {};
      for (const k of Object.keys(draft.fields)) {
        const nk = normFieldKey(cat, sub, k);
        if (nk) nf[nk] = draft.fields[k];
      }
      draft.fields = nf;
    }
    let touched = subChanged ? 1 : 0;
    const pending = [];
    for (const s of segs) {
      if (!s.k) {
        if (s.v) {
          const kv0 = weKV(s.v);
          if (kv0 && /^[\u4e00-\u9fa5A-Za-z0-9_]{1,12}$/.test(kv0.k)) {
            return { ok: false, why: '字段「' + kv0.k + '」不在「' + cat + (def.subs ? '·' + sub : '') + '」的模板里；可用字段：' + weFieldListHint(cat, sub) };
          }
          return { ok: false, why: '字段要写成「字段名:值」（如 上级:北京 / 性格:沉静）' };
        }
        continue;
      }
      const k = s.k, v = s.v;
      if (/^(类型|类别|二级)$/.test(k)) continue;
      if (k === '标题' || k === '名称') {
        const nt = v.trim();
        if (!nt) return { ok: false, why: '标题不能为空' };
        draft.title = nt; touched++; continue;
      }
      if (k === '上级') {
        if (!def.tree) return { ok: false, why: '只有地理环境能写「上级」' };
        pending.push(v.trim()); continue;
      }
      if (k === '触发' || k === '触发词') { const arr = weNormTriggers(v.split(/[,，、\s]+/).map((x) => x.trim()).filter(Boolean)); if (arr.length) draft.trigger = arr; else delete draft.trigger; touched++; continue; }
      if (k === '粘性') { const n = parseInt(v, 10); if (Number.isFinite(n) && n >= 0) draft.sticky = Math.min(n, 9); else delete draft.sticky; touched++; continue; }
      if (k === '跟随' || k === '跟随关系') { if (/^(是|true|1|y|yes)$/i.test(v)) draft.follow = true; else delete draft.follow; touched++; continue; }
      if (k === '锁定') {
        if (!ctx.replay) return { ok: false, why: 'AI 不能写入「锁定」控制项（只能由作者手动锁定）' };
        if (/^(是|true|1|y|yes)$/i.test(v)) draft.lock = true; else delete draft.lock; touched++; continue;
      }
      if (k === '停用') { if (/^(是|true|1|y|yes)$/i.test(v)) draft.on = false; else delete draft.on; touched++; continue; }
      if (k === '关系') return { ok: false, why: '关系不写在 ~ 行：建用 = 行，删用 - = 行' };
      if (k === '正文') return { ok: false, why: '此分类没有自由正文；可用字段：' + weFieldListHint(cat, sub) };
      const fk = normFieldKey(cat, sub, k);
      if (!fk) return { ok: false, why: '字段「' + k + '」不在「' + cat + (def.subs ? '·' + sub : '') + '」的模板里；可用字段：' + weFieldListHint(cat, sub) };
      if (fk === '长期规划') return { ok: false, why: '「长期规划」由作者填写，AI 不能改' };
      const fd = fieldsOf(cat, sub).find((f) => f.k === fk);
      if (fd && fd.t === 'rel') return { ok: false, why: '「' + fk + '」是关系型字段，不能手填：' + weRelSampleHint(cat, sub, fd) };
      if (v === '') {
        if (fd && fd.req) return { ok: false, why: '必填字段「' + fk + '」不能清空' };
        delete draft.fields[fk]; touched++;
      } else {
        const nv = String(v);
        const ov = String((draft.fields && draft.fields[fk]) == null ? '' : draft.fields[fk]);
        if (weIsPlaceholderVal(nv) && ov.trim() && !weIsPlaceholderVal(ov)) return { ok: false, why: wePlaceholderOverwriteWhy(fk, ov, nv) };
        draft.fields[fk] = nv; touched++;
      }
    }
    if (pending.length) {
      for (const tok of pending) {
        if (!tok) { delete draft.parent; touched++; continue; }
        const h = weFindGeoRef(base, tok);
        if (!h.ok) return { ok: false, why: h.dup ? '「' + tok + '」有多条同名地理条目，请写路径' : '找不到上级「' + tok + '」（先建上级，或用路径/唯一标题）' };
        if (h.item.id === it.id) return { ok: false, why: '不能把条目挂到自己下面' };
        /* 成环检查：目标不能是当前条目的后代 */
        let cur = h.item, guard = 0, cyc = false;
        while (cur && guard++ < 64) {
          if (cur.id === it.id) { cyc = true; break; }
          cur = cur.parent ? (categoryOf(base, '地理环境').items || []).find((x) => x && x.id === cur.parent) : null;
        }
        if (cyc) return { ok: false, why: '不能移到自己的下级「' + tok + '」下面（会成环）' };
        draft.parent = h.item.id; touched++;
      }
    }
    if (!touched) return { ok: false, why: '没有可识别的字段（写成 字段:新值 / 上级:… / 触发:…）' };
    const titleChanged = draft.title !== it.title;
    const subMoved = !!def.subs && String(draft.sub || '') !== String(oldSub || '');
    const parentMoved = !!def.tree && String(draft.parent || '') !== String(it.parent || '');
    if (titleChanged || subMoved || parentMoved) {
      const c = (base.cats || []).find((x) => x.name === cat);
      const dup = (c.items || []).some((x) => x && x.id !== it.id && !x.rel
        && String(x.title || '').trim() === String(draft.title || '').trim()
        && (def.tree ? String(x.parent || '') === String(draft.parent || '') : String(x.sub || '') === String(draft.sub || '')));
      if (dup) {
        return { ok: false, why: (!titleChanged && (subMoved || parentMoved))
          ? ('目标' + (def.tree ? '上级' : '类别') + '下已有同名「' + draft.title + '」')
          : ('同层已有同名「' + draft.title + '」') };
      }
    }
    const miss = weCheckRequired(cat, def.subs ? sub : '', draft.fields);
    if (miss.length) return { ok: false, why: '缺必填字段：' + miss.join('、') };
    for (const k of Object.keys(it)) delete it[k];
    Object.assign(it, draft);
    if (subChanged && cat === '角色') {
      /* v6.5.0：人物 ↔ 动物 切换 → 清理不再合法的关系边（进回收站） */
      try { dropInvalidRelsForSub(base, it, { dry: !!(ctx && ctx.dry) }); } catch (e) {}
    }
    if (oldTitleW && oldTitleW !== String(it.title || '').trim()) followTriggerRename(it, oldTitleW, it.title);
    return { ok: true, title: draft.title, cat: cat, updated: true, oldTitle: oldTitleW };
  }

  /* 条目二级切换（人物 ↔ 动物）后，清理与该条目相连且不再满足端点类型的关系边（进回收站，可恢复）。 */
  function dropInvalidRelsForSub(base, item, opts) {
    if (!item || !item.id) return 0;
    const rc = relCatOf(base);
    if (!rc || !(rc.items || []).length) return 0;
    const dry = !!(opts && opts.dry);
    const keep = [];
    let n = 0, idx = 0;
    for (const e of rc.items) {
      if (!e || !e.rel) { keep.push(e); continue; }
      const touches = String(e.rel.a || '') === item.id || String(e.rel.b || '') === item.id;
      if (touches) {
        const la = findItemById(base, e.rel.a);
        const lb = findItemById(base, e.rel.b);
        const okEnds = la && lb && relEndsOk(e.rel.kind, { cat: la.cat, item: la.item }, { cat: lb.cat, item: lb.item });
        if (!okEnds) {
          if (!dry) pushTrash({ at: Date.now(), kind: 'item', catId: rc.id, catName: rc.name, idx: idx, item: JSON.parse(JSON.stringify(e)) });
          idx++; n++; continue;
        }
      }
      keep.push(e);
    }
    if (!n) return 0;
    rc.items = keep;
    if (!keep.length) base.cats = base.cats.filter((c) => c !== rc);
    return n;
  }

  function categoryOf(base, name) {
    return (base.cats || []).find((x) => x.name === name) || { items: [] };
  }

  /* 删除（v2）：地理连带整棵子树；全部先查锁定；同批进回收站（group 组恢复）。 */
  function weDelV2(base, parts, deadIds, ctx) {
    ctx = ctx || {};
    const rc = weResolveCat(parts[0]);
    if (!rc || rc.badSub) return { ok: false, why: '分类固定为 8 类（' + CAT_NAMES.join(' / ') + '），不认「' + String(parts[0] || '') + '」' };
    const cat = rc.cat;
    const loc = weLocateItem(base, cat, parts[1], weCatExplicitSub(parts[0]) ? rc.sub : '');
    if (!loc.ok) return loc;
    const it = loc.item;
    if (isPlayerItem(it)) return { ok: false, why: '玩家条目不能删除（可在玩家页修改）' };
    const c = (base.cats || []).find((x) => x.name === cat);
    const kill = [it];
    if (cat === '地理环境') {
      const queue = [it];
      while (queue.length) {
        const cur = queue.shift();
        for (const x of (c.items || [])) if (x && x.parent === cur.id && kill.indexOf(x) < 0) { kill.push(x); queue.push(x); }
      }
    }
    for (const k of kill) if (k.lock === true) return { ok: false, why: '「' + k.title + '」已锁定，AI 不可删除' };
    const dry = !!ctx.dry;
    const gid = 'g' + Date.now().toString(36) + '_' + String(ctx.opIdx == null ? 0 : ctx.opIdx) + '_' + (ctx.layerKey || 'x').replace(/[^a-z0-9]/gi, '').slice(0, 8);
    for (const k of kill) {
      const idx = (c.items || []).findIndex((x) => x && x.id === k.id);
      if (idx < 0) continue;
      if (!dry) {
        pushTrash({ at: Date.now(), kind: 'item', catId: c.id, catName: c.name, idx: idx,
          item: JSON.parse(JSON.stringify(k)), group: gid, gsize: kill.length });
      }
      c.items.splice(idx, 1);
      deadIds.add(String(k.id));
    }
    return { ok: true, title: it.title, cat: cat, removed: kill.length, group: dry ? '' : gid };
  }

  /* 玩家条目（v6.3.0）：非上帝模式 → AI 只能改 PLAYER_AI_FIELDS（性格已加入），名称 / 性别 / 内心想法 / 控制项挡下；
   * 上帝模式（用户不扮演该角色）→ 按普通「角色·人物」演绎：可改名称与任一常规字段（含性别 / 内心想法），控制项与关系仍走专门写法。 */
  function weUpdV2Player(base, it, parts, ctx) {
    const god = isGodMode() || !!(ctx && ctx.replay);
    const segs = weScanKV(parts, 2);
    const oldTitleP = String(it.title || '').trim();
    const draft = JSON.parse(JSON.stringify(it));
    draft.fields = draft.fields || {};
    let touched = 0;
    for (const s of segs) {
      if (!s.k) {
        if (s.v) return { ok: false, why: '字段要写成「字段名:值」（' + (god ? ('可改：' + weFieldListHint('角色', '人物')) : ('玩家可改：' + PLAYER_AI_FIELDS.join('、'))) + '）' };
        continue;
      }
      const v = s.v;
      let k = s.k;
      /* 旧键「当前状态」归一为「当前动作」；下一步计划已取消（v6.0.0） */
      if (k === '当前状态' || k === '状态' || k === '当前状况' || k === '近况') k = '当前动作';
      const fkNorm = normFieldKey('角色', '人物', k);
      if (fkNorm) k = fkNorm;
      if (k === '长期规划') return { ok: false, why: '「长期规划」由作者填写，AI 不能改' };
      if (k === '标题' || k === '名称') {
        if (!god) return { ok: false, why: '玩家名称由玩家自己维护，AI 不能改' };
        const nt = String(v || '').trim();
        if (!nt) return { ok: false, why: '名称不能为空' };
        const c0 = (base && base.cats ? base.cats : []).find((x) => x.name === '角色');
        const dup0 = c0 && (c0.items || []).find((x) => x && !x.rel && x.id !== it.id && String(x.title || '').trim() === nt);
        if (dup0) return { ok: false, why: '已有同名角色「' + nt + '」—— 主角名不能与角色重名（关系按名字认人）' };
        draft.title = nt; touched++; continue;
      }
      if (k === '性别' && !god) return { ok: false, why: '玩家「性别」由玩家维护，AI 不能改' };
      if (k === '内心想法' && !god) return { ok: false, why: '玩家没有「内心想法」字段；AI 可改：' + PLAYER_AI_FIELDS.join('、') };
      if (/^(类型|类别|二级|上级|触发|触发词|粘性|跟随|跟随关系|锁定|停用)$/.test(k)) {
        if (!(god && /^(触发|触发词|粘性|跟随|跟随关系)$/.test(k))) return { ok: false, why: '玩家条目不支持「' + k + '」' };
        if (k === '触发' || k === '触发词') { const arr = weNormTriggers(v.split(/[,，、\s]+/).map((x) => x.trim()).filter(Boolean)); if (arr.length) draft.trigger = arr; else delete draft.trigger; touched++; continue; }
        if (k === '粘性') { const n = parseInt(v, 10); if (Number.isFinite(n) && n >= 0) draft.sticky = Math.min(n, 9); else delete draft.sticky; touched++; continue; }
        if (k === '跟随' || k === '跟随关系') { if (/^(是|true|1|y|yes)$/i.test(v)) draft.follow = true; else delete draft.follow; touched++; continue; }
      }
      if (k === '关系') return { ok: false, why: '关系不写在 ~ 行：建用 = 行，删用 - = 行' };
      if (k === '正文') return { ok: false, why: '玩家条目没有自由正文；AI 可改：' + (god ? weFieldListHint('角色', '人物') : PLAYER_AI_FIELDS.join('、')) };
      if (god) {
        const fd = fieldsOf('角色', '人物').find((f) => f.k === k);
        if (!fd) return { ok: false, why: '角色没有字段「' + k + '」；可用字段：' + weFieldListHint('角色', '人物') };
        if (fd.t === 'rel') return { ok: false, why: '「' + k + '」是关系型字段，不能手填：' + weRelSampleHint('角色', '人物', fd) };
      } else if (PLAYER_AI_FIELDS.indexOf(k) < 0) {
        return { ok: false, why: '玩家不能改「' + k + '」；玩家可改：' + PLAYER_AI_FIELDS.join('、') + '（名称 / 性别 不可改）' };
      }
      if (v === '') { delete draft.fields[k]; touched++; }
      else {
        const nv = String(v);
        const ov = String((draft.fields && draft.fields[k]) == null ? '' : draft.fields[k]);
        if (weIsPlaceholderVal(nv) && ov.trim() && !weIsPlaceholderVal(ov)) return { ok: false, why: wePlaceholderOverwriteWhy(k, ov, nv) };
        draft.fields[k] = nv; touched++;
      }
    }
    if (!touched) return { ok: false, why: '没有可识别的字段（' + (god ? ('可改：' + weFieldListHint('角色', '人物')) : ('玩家可改：' + PLAYER_AI_FIELDS.join('、'))) + '）' };
    for (const k of Object.keys(it)) delete it[k];
    Object.assign(it, draft);
    if (oldTitleP && oldTitleP !== String(it.title || '').trim()) followTriggerRename(it, oldTitleP, it.title);
    return { ok: true, title: draft.title, cat: '角色', updated: true };
  }
  function nextListId(list, prefix) {
    const has = {};
    for (const x of (list || [])) if (x && x.id) has[x.id] = 1;
    let n = (list || []).length + 1, id = prefix + n;
    while (has[id]) { n++; id = prefix + n; }
    return id;
  }
  /* `$` 行：玩家动态项（金钱 / 负债 / 物品）—— 见 _docs/优化方案-玩家页.md §4.2。 */
  function wePlayerOp(base, parts, ctx) {
    const pl = playerOf(base);
    if (!pl) return { ok: false, why: '还没有玩家（先在面板「玩家」页创建）' };
    const kind = String(parts[0] || '').trim();
    const ext = normPlayerExt(pl.playerExt);
    const mny = ext.money;
    const curById = {}; for (const c of mny.currencies) curById[c.id] = c;
    const save = () => { pl.playerExt = ext; };
    if (kind === '金钱') {
      const first = String(parts[1] || '').trim();
      const mo = first.match(/^([+\-~＋－～])\s*(.+)$/);
      const acctOp = mo ? mo[1].replace('＋', '+').replace('－', '-').replace('～', '~') : '';
      const acctName = mo ? mo[2].trim() : first;
      const other = parts.slice(2).map((x) => String(x == null ? '' : x).trim()).filter(Boolean);
      const acctHint = '金钱行写法：$ 金钱｜账户名｜±金额（例：$ 金钱｜现金｜-30元）；新建 $ 金钱｜+ 账户名｜币种｜余额:金额（余额可省=0）；改名 $ 金钱｜~ 账户名｜改名:新名；删除 $ 金钱｜- 账户名｜转入:另一同币种账户';
      if (!acctName) return { ok: false, why: acctHint };
      /* ---- 2 段简写（v6.22.0）：$ 金钱｜-30元 / $ 金钱｜+50元（不匹配已有账户名且含数字） ---- */
      if (other.length === 0 && (acctOp === '-' || acctOp === '+') && /\d/.test(acctName)) {
        const isExisting = mny.accounts.some((a) => a.name === acctName);
        if (!isExisting && (acctOp === '-' || /^[+＋]\s*\d/.test(first))) {
          const shortCur = currencyForExpr(mny, first);
          const shortPs = shortCur ? parseSignedMoney(shortCur, first) : null;
          if (shortCur && shortPs) {
            const defAcct = resolveDefaultAccount(mny, shortCur);
            if (!defAcct) return { ok: false, why: '找不到币种「' + shortCur.name + '」对应的默认账户（请先新建该币种账户或写明账户名）' };
            const nb = defAcct.balance + shortPs.sign * shortPs.minor;
            if (nb < 0) return { ok: false, why: '余额不足：' + defAcct.name + ' 只有 ' + fmtMoney(shortCur, defAcct.balance) + '，不能支付 ' + fmtMoney(shortCur, shortPs.minor) };
            defAcct.balance = nb;
            save();
            return { ok: true, title: '金钱 ' + defAcct.name + ' ' + (shortPs.sign > 0 ? '+' : '-') + fmtMoney(shortCur, shortPs.minor) + ' → ' + fmtMoney(shortCur, nb) + '（默认账户）', player: true };
          }
        }
      }
      /* ---- 新建账户（v5.2.0 优化 3）：如剧情里开户 / 办银行卡 / 新钱包 ---- */
      if (acctOp === '+') {
        if (!mny.currencies.length) return { ok: false, why: '还没有币种：先在面板「玩家」页 · 金钱 → ＋ 币种 添加币种，再新建账户' };
        let curTok = '', balTok = '';
        for (const seg of other) {
          const kv = weKV(seg);
          if (kv) {
            if (/^(币种|货币)$/.test(kv.k)) { curTok = kv.v; continue; }
            if (/^(余额|金额|初始|初始余额)$/.test(kv.k)) { balTok = kv.v; continue; }
            return { ok: false, why: '新建账户不认识「' + seg + '」；写成 $ 金钱｜+ 账户名｜币种｜余额:金额（余额可省 = 0）' };
          }
          if (/\d/.test(seg)) { if (!balTok) balTok = seg; else return { ok: false, why: '新建账户金额重复：' + seg }; }
          else { if (!curTok) curTok = seg; else return { ok: false, why: '新建账户币种重复：' + seg }; }
        }
        let cur = null;
        if (curTok) {
          cur = curByToken(mny, curTok);
          if (!cur) return { ok: false, why: '没有币种「' + curTok + '」（现有：' + mny.currencies.map((c) => c.name + '：' + c.units.map((u) => u.name).join('/')).join('、') + '）' };
        } else if (balTok) {
          cur = currencyForExpr(mny, balTok);
        }
        if (!cur) {
          if (mny.currencies.length === 1) cur = mny.currencies[0];
          else return { ok: false, why: '新建账户要写币种（现有：' + mny.currencies.map((c) => c.name).join('、') + '；例：$ 金钱｜+ 银行卡｜人民币｜余额:0元）' };
        }
        let bal = 0;
        if (balTok) {
          const ps = parseSignedMoney(cur, balTok);
          if (!ps) return { ok: false, why: '初始余额写不对：「' + balTok + '」（币种「' + cur.name + '」可用单位：' + cur.units.map((u) => u.name).join('/') + '；也可只写数字按主单位）' };
          if (ps.sign < 0) return { ok: false, why: '初始余额不能为负（欠钱请记「负债」）' };
          bal = ps.minor;
        }
        if (mny.accounts.some((a) => a.name === acctName)) return { ok: false, why: '已有同名账户「' + acctName + '」；要改名请用 $ 金钱｜~ ' + acctName + '｜改名:新名' };
        mny.accounts.push({ id: nextListId(mny.accounts, 'a'), name: acctName, cur: cur.id, balance: bal });
        save();
        return { ok: true, title: '金钱 + 账户 ' + acctName + '（' + cur.name + ' ' + fmtMoney(cur, bal) + '）', player: true };
      }
      /* ---- 账户改名 ---- */
      if (acctOp === '~') {
        const acct = mny.accounts.find((a) => a.name === acctName);
        if (!acct) return { ok: false, why: '没有账户「' + acctName + '」（现有：' + (mny.accounts.map((a) => a.name).join('、') || '无') + '）' };
        let newName = '';
        for (const seg of other) {
          const kv = weKV(seg);
          if (kv && /^(改名|改名为|新名|名称|标题)$/.test(kv.k)) { newName = kv.v.trim(); continue; }
          return { ok: false, why: '账户只能改名：$ 金钱｜~ 旧账户名｜改名:新账户名（不认「' + seg + '」）' };
        }
        if (!newName) return { ok: false, why: '账户改名要写新名：$ 金钱｜~ ' + acctName + '｜改名:新账户名' };
        if (newName === acct.name) return { ok: true, title: '金钱 ~ 账户 ' + acct.name + '（未改名）', player: true };
        if (mny.accounts.some((a) => a !== acct && a.name === newName)) return { ok: false, why: '已有同名账户「' + newName + '」，不能改成这个名' };
        const oldName = acct.name;
        acct.name = newName;
        save();
        return { ok: true, title: '金钱 ~ 账户 ' + oldName + ' → ' + newName, player: true };
      }
      /* ---- 删除账户：余额必须有去处（转入同币种另一已有账户），不能虚空删 ---- */
      if (acctOp === '-') {
        const acct = mny.accounts.find((a) => a.name === acctName);
        if (!acct) return { ok: false, why: '没有账户「' + acctName + '」（现有：' + (mny.accounts.map((a) => a.name).join('、') || '无') + '）' };
        let toTok = '';
        for (const seg of other) {
          const kv = weKV(seg);
          if (kv && /^(转入|转到|转入账户|收款账户|目标|去向)$/.test(kv.k)) { toTok = kv.v.trim(); continue; }
          return { ok: false, why: '删除账户不认识「' + seg + '」；写成 $ 金钱｜- 账户名｜转入:另一已有同币种账户' };
        }
        const cur = curById[acct.cur];
        if (!cur) return { ok: false, why: '账户「' + acctName + '」的币种不存在' };
        if (toTok) {
          if (toTok === acct.name) return { ok: false, why: '「转入」不能是同一个账户' };
          const to = mny.accounts.find((a) => a.name === toTok);
          if (!to) return { ok: false, why: '找不到转入账户「' + toTok + '」（现有：' + mny.accounts.map((a) => a.name).join('、') + '）' };
          if (to.cur !== acct.cur) {
            const tc = curById[to.cur];
            return { ok: false, why: '「转入」账户币种不同（' + cur.name + ' → ' + (tc ? tc.name : '?') + '），不能直接转入；请转到同币种账户' };
          }
          const moved = acct.balance;
          to.balance += moved;
          mny.accounts = mny.accounts.filter((a) => a !== acct);
          if (mny.defAcct === acct.id) delete mny.defAcct;
          save();
          return { ok: true, title: '金钱 - 账户 ' + acct.name + (moved > 0 ? ('（余额 ' + fmtMoney(cur, moved) + ' 转入「' + to.name + '」）') : ''), player: true };
        }
        if (acct.balance > 0) {
          return { ok: false, why: '账户「' + acct.name + '」还有 ' + fmtMoney(cur, acct.balance) + '，不能直接删除（钱不能虚空消失）；写 转入:另一同币种账户 把余额转过去，或先把余额转走' };
        }
        mny.accounts = mny.accounts.filter((a) => a !== acct);
        if (mny.defAcct === acct.id) delete mny.defAcct;
        save();
        return { ok: true, title: '金钱 - 账户 ' + acct.name + '（余额 0）', player: true };
      }
      /* ---- 普通 ±金额：改已有账户余额（v6.22.0 支持泛称别名兜底到默认账户） ---- */
      const expr = String(parts[2] || '').trim();
      let acct = mny.accounts.find((a) => a.name === acctName);
      let usedFallback = false;
      if (!acct && expr && /^(默认|默认账户|钱包|账户|余额|现金|支付|付款|消费|主账户|随身现金)$/.test(acctName)) {
        const fbCur = currencyForExpr(mny, expr);
        const fbAcct = resolveDefaultAccount(mny, fbCur);
        if (fbAcct) { acct = fbAcct; usedFallback = true; }
      }
      if (!acct) {
        const have = mny.accounts.map((a) => a.name).join('、') || '无';
        return { ok: false, why: '没有账户「' + acctName + '」（现有：' + have + '）；新建写 $ 金钱｜+ ' + acctName + '｜币种｜余额:金额' + (mny.currencies.length ? '' : '（先在面板「玩家」页 · 金钱 → ＋ 币种 加币种）') };
      }
      if (!expr) return { ok: false, why: acctHint };
      const cur = curById[acct.cur];
      if (!cur) return { ok: false, why: '账户「' + acct.name + '」的币种不存在' };
      const ps = parseSignedMoney(cur, expr);
      if (!ps) return { ok: false, why: '金额写不对：「' + expr + '」（如 -30元 / +2金加隆 3银西可 / +500）' };
      const nb = acct.balance + ps.sign * ps.minor;
      if (nb < 0) return { ok: false, why: '余额不足：' + acct.name + ' 只有 ' + fmtMoney(cur, acct.balance) + '，不能支付 ' + fmtMoney(cur, ps.minor) };
      acct.balance = nb;
      if (usedFallback) {
        save();
        return { ok: true, title: '金钱 ' + acct.name + ' ' + (ps.sign > 0 ? '+' : '-') + fmtMoney(cur, ps.minor) + ' → ' + fmtMoney(cur, nb) + '（兜底自「' + acctName + '」）', player: true };
      }
      save();
      return { ok: true, title: '金钱 ' + acctName + ' ' + expr, player: true };
    }
    if (kind === '负债') {
      const cred = String(parts[1] || '').trim();
      const expr = String(parts[2] || '').trim();
      let note = '';
      for (let i = 3; i < parts.length; i++) {
        const seg = String(parts[i] || '').trim();
        if (!seg) continue;
        const kv = weKV(seg);
        if (kv && /^(说明|备注|原因)$/.test(kv.k)) { note = kv.v; continue; }
        return { ok: false, why: '负债行不认识「' + seg + '」；写成 $ 负债｜债主｜±金额｜说明:…' };
      }
      if (!cred || !expr) return { ok: false, why: '负债行写成：$ 负债｜债主｜±金额（可加 ｜说明:…）' };
      const cur = currencyForExpr(mny, expr);
      if (!cur) return { ok: false, why: '看不出用哪种币种：请在金额里带单位（现有：' + (mny.currencies.map((c) => c.name).join('、') || '无') + '）' + (mny.currencies.length ? '' : '—— 先在面板「玩家」页 · 金钱 → ＋ 币种 里添加币种') };
      const ps = parseSignedMoney(cur, expr);
      if (!ps) return { ok: false, why: '金额写不对：「' + expr + '」' };
      /* v5.0.0：挂了自己条目（ref）的负债，债主名以条目当前标题为准 —— AI 写新名也能对上；
       * 新债主能唯一对上条目时自动挂 ref（改条目名时负债里的债主名跟着变）。 */
      const refHit = findCreditorRef(base, cred);
      const debtMatches = (x) => x.cur === cur.id && (x.creditor === cred || creditorName(base, x) === cred);
      if (ps.sign > 0) {
        const d = mny.debts.find(debtMatches);
        if (d) { d.amount += ps.minor; if (note) d.note = note; if (!d.ref && refHit) d.ref = refHit.id; }
        else {
          const one = { id: nextListId(mny.debts, 'd'), creditor: cred, cur: cur.id, amount: ps.minor };
          if (note) one.note = note;
          if (refHit) one.ref = refHit.id;
          mny.debts.push(one);
        }
      } else {
        const mine = mny.debts.filter(debtMatches);
        if (!mine.length) return { ok: false, why: '没有欠「' + cred + '」的「' + cur.name + '」负债' };
        const total = mine.reduce((n, x) => n + x.amount, 0);
        if (ps.minor > total) return { ok: false, why: '还款超过欠款：' + cred + ' 共欠 ' + fmtMoney(cur, total) };
        let left = ps.minor;
        for (const x of mine) { if (left <= 0) break; const cut = Math.min(x.amount, left); x.amount -= cut; left -= cut; }
        mny.debts = mny.debts.filter((x) => x.amount > 0);
      }
      save();
      return { ok: true, title: '负债 ' + cred + ' ' + expr, player: true };
    }
    if (kind === '物品') {
      const m = String(parts[1] || '').trim().match(/^([+\-~＋－～])\s*(.+)$/);
      if (!m) return { ok: false, why: '物品行写成：$ 物品｜+ 名称｜随身｜数量:1（- 扣减 / ~ 修改）' };
      const op = m[1].replace('＋', '+').replace('－', '-').replace('～', '~');
      const name = m[2].trim();
      if (!name) return { ok: false, why: '物品名称不能为空' };
      const kv = {};
      let locTok = null;
      const ITEM_KEYS = ['数量', '位置', '说明', '器物', '原位置', '随身'];
      for (let i = 2; i < parts.length; i++) {
        const seg = String(parts[i] || '').trim();
        if (!seg) continue;
        if (seg === '随身') { locTok = ''; continue; }
        const p = weKV(seg);
        if (!p) return { ok: false, why: '物品行不认识「' + seg + '」；可用：随身 / 位置:… / 数量:… / 说明:… / 器物:… / 原位置:…' };
        if (ITEM_KEYS.indexOf(p.k) < 0) return { ok: false, why: '物品行不认识「' + p.k + '」；可用：数量 / 位置 / 说明 / 器物 / 原位置' };
        kv[p.k] = p.v;
      }
      const has = (k) => Object.prototype.hasOwnProperty.call(kv, k);
      const locGiven = (locTok !== null) || has('位置') || has('随身');
      let locVal = '';
      if (has('位置')) { const s = String(kv['位置'] || '').trim(); locVal = (s === '随身') ? '' : s; }
      let relicId = null;
      if (has('器物')) {
        const t = String(kv['器物'] || '').trim();
        if (t) {
          const c = ((base.cats || []).find((x) => x.name === '器物') || { items: [] });
          const hit = (c.items || []).find((x) => x && !x.rel && String(x.title || '').trim() === t);
          if (!hit) return { ok: false, why: '找不到器物「' + t + '」（设定页 · 器物里没有这一条）' };
          relicId = hit.id;
        } else relicId = '';
      }
      const items = ext.items;
      if (op === '+' || op === '-') {
        let qty = 1;
        if (has('数量')) { qty = Math.floor(Number(kv['数量'])); if (!Number.isFinite(qty) || qty < 1) return { ok: false, why: '数量要是正整数' }; }
        if (op === '+') {
          const loc = locGiven ? locVal : '';
          const hit = items.find((x) => x.name === name && (x.loc || '') === loc);
          if (hit) {
            hit.qty += qty;
            /* v6.5.0：+ 合并保留并补全 note / relic（不拿空值覆盖已有值） */
            if (has('说明') && String(kv['说明'] || '').trim()) hit.note = String(kv['说明']).trim();
            if (relicId) hit.relic = relicId;
          }
          else {
            const one = { id: nextListId(items, 'pi'), name, qty, loc };
            if (relicId) one.relic = relicId;
            if (has('说明') && String(kv['说明'] || '').trim()) one.note = String(kv['说明']).trim();
            items.push(one);
          }
          save();
          return { ok: true, title: '物品 + ' + name + '×' + qty, player: true };
        }
        let cands = items.filter((x) => x.name === name);
        if (locGiven) cands = cands.filter((x) => (x.loc || '') === locVal);
        if (!cands.length) return { ok: false, why: '没有物品「' + name + '」' + (locGiven ? '（位置：' + (locVal || '随身') + '）' : '') };
        if (cands.length > 1) return { ok: false, why: '有 ' + cands.length + ' 件同名物品「' + name + '」，请写 位置:… 指定哪一件（随身 / 位置文本）' };
        const it0 = cands[0];
        if (qty >= it0.qty) ext.items = items.filter((x) => x !== it0); else it0.qty -= qty;
        save();
        return { ok: true, title: '物品 - ' + name + '×' + qty, player: true };
      }
      let cands = items.filter((x) => x.name === name);
      if (has('原位置')) { const s = String(kv['原位置'] || '').trim(); const ol = (s === '随身') ? '' : s; cands = cands.filter((x) => (x.loc || '') === ol); }
      if (!cands.length) return { ok: false, why: '没有物品「' + name + '」' };
      if (cands.length > 1) return { ok: false, why: '有 ' + cands.length + ' 件同名物品「' + name + '」，请写 原位置:… 指定哪一件' };
      const it0 = cands[0];
      const oldLoc0 = it0.loc || '';
      let changed = 0;
      if (has('数量')) { const q = Math.floor(Number(kv['数量'])); if (!Number.isFinite(q) || q < 1) return { ok: false, why: '数量要是正整数（删物品用 -）' }; it0.qty = q; changed++; }
      if (locGiven) { it0.loc = locVal; changed++; }
      if (has('说明')) { const s = String(kv['说明'] || '').trim(); if (s) it0.note = s; else delete it0.note; changed++; }
      if (has('器物')) { if (relicId) it0.relic = relicId; else delete it0.relic; changed++; }
      if (!changed) return { ok: false, why: '没有要改的内容（可用 数量 / 位置 / 说明 / 器物 / 原位置）' };
      /* v6.5.0：移动到新位置时，若目标位置已有同名同位置物品 → 合并数量（并保留缺失的说明/器物） */
      if (locGiven && locVal !== oldLoc0) {
        const same = items.find((x) => x !== it0 && x.name === name && (x.loc || '') === locVal);
        if (same) {
          same.qty += it0.qty;
          if (!same.note && it0.note) same.note = it0.note;
          if (!same.relic && it0.relic) same.relic = it0.relic;
          ext.items = items.filter((x) => x !== it0);
          save();
          return { ok: true, title: '物品 ~ ' + name + '（并入同位置 ' + same.qty + ' 件）', player: true };
        }
      }
      save();
      return { ok: true, title: '物品 ~ ' + name, player: true };
    }
    return { ok: false, why: '不认的玩家行「' + kind + '」（可用：金钱 / 负债 / 物品，如 $ 金钱｜现金｜-30元）' };
  }

  /* 关系类型词判定：返回 { kind, swap? } 或 { why }。 */
  function weRelKindFor(locA, locB, typeWord) {
    const tw = String(typeWord || '').trim();
    const na = String(locA.item.title || ''), nb = String(locB.item.title || '');
    const both = function () { return '「' + na + '」与「' + nb + '」'; };
    if (!tw) {
      if (relEndsOk('role', locA, locB)) return { kind: 'role' };
      if (relEndsOk('orgrel', locA, locB)) return { kind: 'orgrel' };
      if (relEndsOk('affil', locA, locB)) return { kind: 'affil' };
      if (relEndsOk('affil', locB, locA)) return { why: both() + '之间方向反了：甲称:X 表示甲是乙的X（如 = 林知夏｜青龙会｜甲称:学生）' };
      return { why: '要写关系类型：常住地址 / 归属 / 隶属 / 位置 / 主人 / 关联（如 = 林知夏｜北京｜常住地址）' };
    }
    const map = { '角色关系': 'role', '角色': 'role', '常住地址': 'addr', '地址': 'addr', '归属': 'own', '属于': 'own', '隶属': 'affil', '位置': 'place', '所在地': 'place', '驻地': 'place', '校区': 'place', '势力关系': 'orgrel', '势力': 'orgrel', '主人': 'master', '关联': 'about', '有关': 'about' };
    const kind = map[tw] || '';
    if (!kind) return { why: '不认的关系类型「' + tw + '」；可用：' + REL_KINDS.map((k) => REL_DEFS[k].label).join(' / ') };
    if (relEndsOk(kind, locA, locB)) return { kind: kind };
    if (kind === 'own' && relEndsOk('affil', locA, locB)) return { kind: 'affil' };
    if (kind === 'affil' && relEndsOk('own', locA, locB)) return { kind: 'own' };
    if ((kind === 'addr' || kind === 'own' || kind === 'master' || kind === 'about' || kind === 'place') && relEndsOk(kind, locB, locA)) return { kind: kind, swap: true };
    if (relEndsOk(kind, locB, locA)) {
      return { why: both() + '之间「' + tw + '」方向反了：把「甲」写在前面（甲称:X 表示甲是乙的X；如 = 角色｜势力｜甲称:学生）' };
    }
    const catA = relEndLabel(locA), catB = relEndLabel(locB);
    let extra = '';
    if (kind === 'affil' && ((locA.cat === '角色' && locB.cat === '地理环境') || (locB.cat === '角色' && locA.cat === '地理环境'))) {
      extra = '；目标在「地理环境」，学校/医院/公司等机构需放「势力组织」才可挂「隶属」（可点反馈卡「移至势力组织并重试」）';
    } else if (kind === 'place' && locA.cat === '地理环境' && locB.cat === '地理环境') {
      extra = '；两个条目都在「地理环境」，纯上下级请改用 ~ 地理环境｜子条目｜上级:父条目，机构则先移至「势力组织」';
    }
    return { why: '「' + na + '」（' + catA + '）与「' + nb + '」（' + catB + '）之间不允许「' + tw + '」关系；可用：' + relAllowedHint(locA, locB) + extra };
  }

  /* `=` 行：建固定关系（多目标仅「关联」支持逗号分隔）。 */
  function weRelV2(base, parts, ctx) {
    ctx = ctx || {};
    const aTok = String(parts[0] || '').trim();
    const bTok = String(parts[1] || '').trim();
    if (!aTok || !bTok) return { ok: false, why: '关系要写「= 甲｜乙｜关系类型」（如 = 林知夏｜北京｜常住地址）' };
    const rest = parts.slice(2).map((x) => String(x == null ? '' : x).trim()).filter(Boolean);
    let typeWord = '', ab = '', ba = '';
    for (const seg of rest) {
      const kv = weKV(seg);
      if (kv && /^(甲称|乙称|称谓)$/.test(kv.k)) { if (kv.k === '乙称') ba = kv.v; else ab = kv.v; continue; }
      if (kv && /^(类型|关系)$/.test(kv.k)) { typeWord = kv.v; continue; }
      if (!typeWord) typeWord = seg;
      else if (kv) { if (kv.k === '甲称') ab = kv.v; else if (kv.k === '乙称') ba = kv.v; }
    }
    const A = weRelResolve(base, aTok);
    if (!A.ok) return A;
    const la0 = { cat: A.cat, item: A.item };
    const bToks = /[,，、]/.test(bTok) ? bTok.split(/[,，、]/).map((x) => x.trim()).filter(Boolean) : [bTok];
    if (!bToks.length) return { ok: false, why: '关系要写「= 甲｜乙｜关系类型」（如 = 林知夏｜北京｜常住地址）' };
    const multi = bToks.length > 1;
    /* v6.5.0：多目标逗号分隔原子预校验 —— 全部目标先解析 / 校验通过，再统一写入（不半途而废） */
    const plan = [];
    for (const bt of bToks) {
      const B = weRelResolve(base, bt);
      if (!B.ok) return B;
      if (!ctx.replay && (isCatOff(A.cat) || isCatOff(B.cat))) return { ok: false, why: '分类「' + (isCatOff(A.cat) ? A.cat : B.cat) + '」已停用：AI 不能写涉及它的关系' };
      if (!ctx.replay && (A.item.lock === true || B.item.lock === true)) return { ok: false, why: '「' + (A.item.lock === true ? A.item.title : B.item.title) + '」已锁定，AI 不可增删关系' };
      if (A.item.id === B.item.id) return { ok: false, why: '关系两端不能是同一条' };
      const kd = weRelKindFor(la0, { cat: B.cat, item: B.item }, multi ? (typeWord || '关联') : typeWord);
      if (!kd.kind) return { ok: false, why: kd.why };
      if (multi && kd.kind !== 'about') return { ok: false, why: '只有「关联」（历史 → 目标）可以在第二段写多个目标（逗号分隔）' };
      plan.push({ B: B, kd: kd });
    }
    let created = 0, updated = 0, existed = 0, lastId = '';
    for (const p of plan) {
      const B = p.B, kd = p.kd;
      let aId = A.item.id, bId = B.item.id;
      if (kd.swap) { aId = B.item.id; bId = A.item.id; }
      const seed = ['rel', ctx.layerKey || 'x', String(ctx.opIdx == null ? 0 : ctx.opIdx), kd.kind, aId, bId, ab + '|' + ba].join('|');
      const r = relUpsert(base, kd.kind, aId, bId, ab, ba, { dry: !!ctx.dry, id: newId(seed) });
      if (!r.ok) return r;
      if (r.created) created++; else if (r.updated) updated++; else existed++;
      lastId = r.id || lastId;
    }
    return { ok: true, title: A.item.title + ' ↔ ' + (bToks.length > 1 ? bToks.join('、') : bToks[0]).slice(0, 30), created: created, updated: updated, existed: existed, id: lastId };
  }

  /* `- =` 行：解除固定关系（无向匹配；R1/R5 省略称谓删该对全部）。 */
  function weRelDelV2(base, parts, ctx) {
    ctx = ctx || {};
    const aTok = String(parts[0] || '').trim();
    const bTok = String(parts[1] || '').trim();
    if (!aTok || !bTok) return { ok: false, why: '解除关系要写「- = 甲｜乙｜关系类型」' };
    const rest = parts.slice(2).map((x) => String(x == null ? '' : x).trim()).filter(Boolean);
    let typeWord = '', ab = '', ba = '';
    for (const seg of rest) {
      const kv = weKV(seg);
      if (kv && /^(甲称|乙称|称谓)$/.test(kv.k)) { if (kv.k === '乙称') ba = kv.v; else ab = kv.v; continue; }
      if (kv && /^(类型|关系)$/.test(kv.k)) { typeWord = kv.v; continue; }
      if (!typeWord) typeWord = seg;
    }
    const A = weRelResolve(base, aTok);
    if (!A.ok) return A;
    const bToks = /[,，、]/.test(bTok) ? bTok.split(/[,，、]/).map((x) => x.trim()).filter(Boolean) : [bTok];
    if (!bToks.length) return { ok: false, why: '解除关系要写「- = 甲｜乙｜关系类型」' };
    /* v6.5.0：多目标原子预校验（先全部解析 / 校验，再统一删除） */
    const plan = [];
    for (const bt of bToks) {
      const B = weRelResolve(base, bt);
      if (!B.ok) return B;
      if (!ctx.replay && (isCatOff(A.cat) || isCatOff(B.cat))) return { ok: false, why: '分类「' + (isCatOff(A.cat) ? A.cat : B.cat) + '」已停用：AI 不能写涉及它的关系' };
      if (!ctx.replay && (A.item.lock === true || B.item.lock === true)) return { ok: false, why: '「' + (A.item.lock === true ? A.item.title : B.item.title) + '」已锁定，AI 不可增删关系' };
      if (A.item.id === B.item.id) return { ok: false, why: '关系两端不能是同一条' };
      const kd = weRelKindFor({ cat: A.cat, item: A.item }, { cat: B.cat, item: B.item }, typeWord);
      if (!kd.kind) return { ok: false, why: kd.why };
      plan.push({ B: B, kd: kd });
    }
    let count = 0;
    for (const p of plan) {
      const B = p.B, kd = p.kd;
      let aId = A.item.id, bId = B.item.id;
      if (kd.swap) { aId = B.item.id; bId = A.item.id; }
      const r = relDelete(base, kd.kind, aId, bId, ab, ba, { dry: !!ctx.dry });
      if (!r.ok) return r;
      count += r.count || 1;
    }
    return { ok: true, title: '解除关系 ' + A.item.title + ' ↔ ' + bTok, count: count };
  }

  /* `#` 分类操作：v2 起分类固定 8 类 —— 一律拒绝并给出原因。 */
  function weCat() {
    return { ok: false, why: '分类固定为 8 类（' + CAT_NAMES.join(' / ') + '），不能增删改分类' };
  }

  /* v3.1.1：`! 设定方向｜方向原文｜达成` —— AI 报某条设定方向已满足（没被自动判定时兜底）。 */
  function weGoalDone(parts, opts) {
    const clean = (parts || []).map((p) => String(p == null ? '' : p).trim()).filter(Boolean);
    if (!clean.length) return { ok: false, why: '方向达成行写「! 设定方向｜方向原文｜达成」' };
    if (opts && (opts.noFx || opts.silent)) return { ok: true, title: '设定方向' };
    const statusRe = /^(达成|完成|已达成|done|ok)$/i;
    const head = clean[0];
    const labelHead = /^(设定方向|方向|目标|完成)$/.test(head);
    const cands = (labelHead ? clean.slice(1) : clean.slice()).filter((x) => !statusRe.test(x));
    const norm = (s) => String(s == null ? '' : s)
      .replace(/[\s，。；、：:,.;!?！？"'“”‘’「」『』（）()【】\[\]…—\-~·*<>|]/g, '').toLowerCase();
    const cs = cands.map(norm).filter((x) => x.length >= 2);
    if (!cs.length) return { ok: false, why: '方向达成行缺方向原文（写「! 设定方向｜方向原文｜达成」）' };
    const d = readGoals();
    const alive = d.list.filter((g) => g && goalAlive(g));
    const namesOf = (g) => {
      const arr = [norm(g.text)];
      if (g.kind !== 'build' && g.target) arr.push(norm(g.target));
      return arr.filter(Boolean);
    };
    let hit = alive.find((g) => cs.some((c) => namesOf(g).some((t) => t === c)));
    if (!hit) {
      hit = alive.find((g) => cs.some((c) => namesOf(g).some((t) =>
        t.length >= 3 && c.length >= 3 && (t.indexOf(c) >= 0 || c.indexOf(t) >= 0))));
    }
    if (!hit) return { ok: false, why: '没找到对应的设定方向（原文：' + clean.join('｜').slice(0, 60) + '）' };
    hit.done = true;
    writeGoals(d);
    try { log('设定方向已达成（AI 报 !）：' + String(hit.text || hit.target || '').slice(0, 40)); } catch (e) {}
    return { ok: true, title: String(hit.text || hit.target || '设定方向').slice(0, 40) };
  }
  /* v3.1.1：修改类方向 —— AI 成功 `~` 改写（或 `+` 更新）了目标条目 → 自动标记达成。
   * v4.0.0：catName 用归一后的分类名（角色 / 势力组织…），sub 用归一后的二级。 */
  function goalMarkModifyDone(catName, title, sub) {
    const ct = String(catName || '').trim();
    const tt = String(title || '').trim();
    if (!tt) return false;
    const d = readGoals();
    let hit = false;
    for (const g of d.list) {
      if (!g || g.kind === 'build' || g.on === false || g.done === true) continue;
      if (String(g.target || '').trim() !== tt) continue;
      const gc = String(g.cat || '').trim();
      if (gc && gc !== ct && gc !== (ct + (sub ? '·' + sub : ''))) continue;
      g.done = true;
      hit = true;
    }
    if (hit) {
      writeGoals(d);
      try { log('设定方向自动达成（已改写目标条目）：' + tt); } catch (e) {}
    }
    return hit;
  }

  /* 应用一批操作（v2）。返回 { done, skip, changed }。
   * allowAdd：本轮是否有「设定方向」在跟踪 —— 有 = 新增额度 3 条；没有 = 1 条。
   * manual：手动重试 / 重扫不受「本轮额度」限制。
   * dry：重放中间态（只改传入的 base，不落盘）；noFx：不写回收站 / 不写反馈箱；
   * layerKey + opIdx：新建 id 的确定性种子（与标题 / 路径无关，重放稳定）。 */
  /* v6.13.0：% 秘密行解析与执行（新增/合并秘密，或 知晓+: 追加知晓人；走楼层补丁可回退；禁 AI 删除）。 */
  function weResolveSecretKnowers(base, rawVal, selfId) {
    const knowIds = [];
    const knowNotes = [];
    const pl = playerOf(base);
    const roleCat = (base.cats || []).find((c) => c && c.name === '角色');
    const humans = ((roleCat && roleCat.items) || []).filter((x) =>
      x && !x.rel && !isPlayerItem(x) && isItemOn(x) && String(x.sub || defaultSub('角色')) === '人物');
    const toks = String(rawVal == null ? '' : rawVal).split(/[,，、;；]/).map((x) => x.trim()).filter(Boolean);
    for (const tok of toks) {
      if (/^(仅本人|本人|自己|无|无人|none)$/i.test(tok)) continue;
      let hitId = '';
      if (pl && isItemOn(pl) && titleHitsItem(pl, tok)) {
        hitId = pl.id || PLAYER_ID;
      } else {
        const byTitle = humans.filter((x) => String(x.title || '').trim() === tok);
        if (byTitle.length === 1) {
          hitId = byTitle[0].id;
        } else {
          const byTr = humans.filter((x) => Array.isArray(x.trigger) && x.trigger.some((t) => String(t || '').trim() === tok));
          if (byTr.length === 1) hitId = byTr[0].id;
        }
      }
      if (hitId) {
        if (hitId !== selfId && knowIds.indexOf(hitId) < 0) knowIds.push(hitId);
      } else if (knowNotes.indexOf(tok) < 0) {
        knowNotes.push(tok);
      }
    }
    return { knowIds, knowNote: normSecretNote(knowNotes.join('、')) };
  }
  function weSecretOp(base, parts, ctx) {
    if (!ctx.replay && isCatOff('角色')) {
      return { ok: false, why: '分类「角色」已停用，AI 不能写入秘密' };
    }
    const name = String((parts && parts[0]) || '').trim();
    const rawBody = String((parts && parts[1]) || '').trim();
    if (!name || !rawBody) return { ok: false, why: '秘密行格式：% 角色名｜秘密内容｜知晓:人1,人2' };
    const pl = playerOf(base);
    let target = (pl && titleHitsItem(pl, name)) ? pl : null;
    if (!target) {
      const loc = weLocateItem(base, '角色', name, '');
      if (!loc || !loc.ok || !loc.item) return { ok: false, why: (loc && loc.why) || ('找不到角色「' + name + '」') };
      target = loc.item;
    }
    if (!isItemOn(target)) return { ok: false, why: '「' + String(target.title || name) + '」已停用，先启用再写秘密' };
    if (!isPlayerItem(target) && String(target.sub || defaultSub('角色')) !== '人物') {
      return { ok: false, why: '「' + String(target.title || name) + '」是动物，动物不支持秘密' };
    }
    if (target.lock === true) return { ok: false, why: '「' + String(target.title || name) + '」已锁定，AI 不能改' };

    let appendMode = false;
    let knowerRaw = '';
    for (const seg of (parts || []).slice(2)) {
      const s = String(seg || '').trim();
      if (!s) continue;
      if (/^(删除|删|移除)\s*[:：]?/.test(s) || /^知晓\s*[-－]\s*[:：]/.test(s)) {
        return { ok: false, why: 'AI 不能删除秘密或移除知晓人（仅限作者在面板操作）' };
      }
      const mAdd = s.match(/^知晓\s*[+＋]\s*[:：]\s*(.*)$/);
      if (mAdd) { appendMode = true; knowerRaw = (knowerRaw ? knowerRaw + ',' : '') + mAdd[1]; continue; }
      const mSet = s.match(/^(?:知晓|知晓人)\s*[:：]\s*(.*)$/);
      if (mSet) { knowerRaw = (knowerRaw ? knowerRaw + ',' : '') + mSet[1]; continue; }
      return { ok: false, why: '秘密行含不认识的段：' + s };
    }
    const { knowIds, knowNote } = weResolveSecretKnowers(base, knowerRaw, target.id);
    const cur = normSecrets(target.secrets, target.id);
    const titleLabel = String(target.title || name);

    if (appendMode) {
      if (!knowIds.length && !knowNote) return { ok: false, why: '知晓+: 后面缺少有效知晓人' };
      const kwKey = normSecretTextKey(rawBody);
      let hits = cur.filter((s) => normSecretTextKey(s.text) === kwKey);
      if (!hits.length) hits = cur.filter((s) => normSecretTextKey(s.text).indexOf(kwKey) >= 0);
      if (!hits.length) return { ok: false, why: '「' + titleLabel + '」没有匹配「' + rawBody.slice(0, 20) + '」的已有秘密' };
      if (hits.length > 1) return { ok: false, why: '关键词命中「' + titleLabel + '」的多条秘密，请写更长或原文' };
      const hit = hits[0];
      let changed = false;
      for (const kid of knowIds) if (hit.knowIds.indexOf(kid) < 0) { hit.knowIds.push(kid); changed = true; }
      if (knowNote) {
        const nextNote = normSecretNote((hit.knowNote ? hit.knowNote + '、' : '') + knowNote);
        if (nextNote !== hit.knowNote) { hit.knowNote = nextNote; changed = true; }
      }
      if (!changed) return { ok: true, updated: false, title: '秘密知晓（已存在）：' + titleLabel };
      target.secrets = cur;
      return { ok: true, updated: true, title: '秘密知晓+：' + titleLabel };
    }

    const text = stripRefs(rawBody).replace(/\r\n?/g, ' ').replace(/\n+/g, ' ').trim().slice(0, SECRET_TEXT_MAX);
    if (!text) return { ok: false, why: '秘密内容为空' };
    const key = normSecretTextKey(text);
    const existing = cur.find((s) => normSecretTextKey(s.text) === key);
    if (existing) {
      let changed = false;
      for (const kid of knowIds) if (existing.knowIds.indexOf(kid) < 0) { existing.knowIds.push(kid); changed = true; }
      if (knowNote) {
        const nextNote = normSecretNote((existing.knowNote ? existing.knowNote + '、' : '') + knowNote);
        if (nextNote !== existing.knowNote) { existing.knowNote = nextNote; changed = true; }
      }
      if (!changed) return { ok: true, updated: false, title: '秘密（已存在）：' + titleLabel };
      target.secrets = cur;
      return { ok: true, updated: true, title: '秘密合并：' + titleLabel };
    }
    if (cur.length >= SECRET_MAX_PER_ITEM) {
      return { ok: false, why: '「' + titleLabel + '」秘密已达上限（' + SECRET_MAX_PER_ITEM + ' 条）' };
    }
    const secId = newId('sec|' + String(ctx.layerKey || 'x') + '|' + String(ctx.opIdx || 0) + '|' + key);
    cur.push({ id: secId, text, knowIds, knowNote });
    target.secrets = cur;
    return { ok: true, updated: true, title: '秘密：' + titleLabel };
  }

  function weApply(ops, opts) {
    opts = opts || {};
    const allowAdd = !!opts.allowAdd;
    const manual = !!opts.manual;
    /* v5.2.0：行数 / 新增上限可由调用方覆盖（副 API 管理员 maxOps=maxNew=30）；
     * 不传时保持原口径（主 AI 每轮 12 行、新增 3/5 条；手动重试 12 行 12 条新增）。 */
    const capOverridden = (opts.maxOps != null && Number.isFinite(Number(opts.maxOps)));
    const maxOps = capOverridden ? Math.max(1, Math.floor(Number(opts.maxOps))) : WE_MAX_OPS;
    const maxNew = (opts.maxNew != null && Number.isFinite(Number(opts.maxNew)))
      ? Math.max(0, Math.floor(Number(opts.maxNew)))
      : (manual ? WE_MAX_OPS : (allowAdd ? WE_MAX_NEW : WE_BASE_NEW));
    const capTag = capOverridden ? '单批' : '每轮';
    const dry = !!opts.dry;
    const noFx = !!opts.noFx;
    const silent = !!opts.silent;
    const replay = !!opts.replay;
    const base = opts.base ? opts.base : JSON.parse(JSON.stringify(readBase()));
    const layerKey = opts.layerKey || 'x';
    const done = [], skip = [];
    const deadIds = new Set();
    let lastDelGroup = '';
    const pendingGeos = [];
    const relOps = [];
    let newCount = 0;
    let opIdx = 0;
    for (const op of ops) {
      /* 重放带原 opIdx（patch.idxs）：新条目/新关系的确定性 id 依赖 opIdx，若不还原，
       * 重放会生成不同的 id（如关系 `=` 被后置处理后顺序变了）→ 被误判为外部改写。 */
      if (op.sym === '=') {
        const ri = (op.idx != null) ? op.idx : opIdx++;
        if (op.idx != null && op.idx >= opIdx) opIdx = op.idx + 1;
        relOps.push({ op: op, opIdx: ri });
        continue;
      }
      if (done.length >= maxOps || done.length + skip.length >= maxOps * 3) { skip.push({ raw: op.raw, why: '超过' + capTag + ' ' + maxOps + ' 行上限' }); continue; }
      let r;
      const usedIdx = (op.idx != null) ? op.idx : opIdx++;
      if (op.idx != null && op.idx >= opIdx) opIdx = op.idx + 1;
      const ctx = { layerKey: layerKey, opIdx: usedIdx, dry: noFx, replay: replay, canAdd: newCount < maxNew, maxNew: maxNew, allowAdd: allowAdd };
      try {
        const gateRc = (op.sym === '+' || op.sym === '~' || op.sym === '-') ? weResolveCat(op.parts && op.parts[0]) : null;
        if (!replay && gateRc && gateRc.cat && isCatOff(gateRc.cat)) {
          r = { ok: false, why: '分类「' + gateRc.cat + '」已停用：提示词已关闭，AI 不能写入这类条目（作者可在「分类」里重新启用）' };
        } else if (op.sym === '+') {
          r = weAddV2(base, op.parts, ctx);
          if (r && r.ok && r.newItem) newCount++;
        } else if (op.sym === '~') r = weUpdV2(base, op.parts, ctx);
        else if (op.sym === '-') {
          r = weDelV2(base, op.parts, deadIds, ctx);
          if (r && r.ok && r.group) lastDelGroup = r.group;
        }
        else if (op.sym === '#') r = weCat();
        else if (op.sym === '?') {
          const obj = String(op.parts[0] || '').trim();
          const q = String(op.parts[1] || '').trim();
          if (!q) { skip.push({ raw: op.raw, why: '提问要写「【对象】｜问题」' }); continue; }
          if (noFx || silent) { r = { ok: true, title: '提问：' + (obj || '（未指明）') }; }
          else {
            const fb = readFb();
            const qTitle = obj || '（未指明）';
            const qMkey = opts.fbMkey != null ? String(opts.fbMkey) : '';
            const dup = (fb.items || []).some((x) => x && x.state === 'open' && x.kind === '问' && x.title === qTitle && x.problem === q && String(x.mkey || '') === qMkey);
            if (!dup) {
              fb.items = (fb.items || []).concat([fbNewItem({ kind: '问', cat: '', title: qTitle, problem: q, at: chatLen(),
                floor: opts.floor, mkey: qMkey })]);
              writeFb({ v: 1, at: fb.at, runs: fb.runs, items: fb.items });
            }
            r = { ok: true, title: '提问：' + qTitle };
          }
        }
        else if (op.sym === '!') r = weGoalDone(op.parts, { noFx: noFx, silent: silent });
        else if (op.sym === '$') r = wePlayerOp(base, op.parts, ctx);
        else if (op.sym === '%') r = weSecretOp(base, op.parts, ctx);
        else r = { ok: false, why: '不认识的符号' };
      } catch (e) {
        r = { ok: false, why: '应用出错：' + ((e && e.message) || e) };
      }
      if (r && r.ok && r.wantParent && r.id) pendingGeos.push({ itemId: r.id, token: r.wantParent });
      if (r && r.ok && !noFx && !silent && (op.sym === '~' || (op.sym === '+' && r.updated))) {
        try { goalMarkModifyDone(r.cat || (op.parts && op.parts[0]), r.oldTitle || r.title || (op.parts && op.parts[1])); } catch (e) {}
      }
      if (r && r.ok) done.push({ raw: op.raw, title: r.title || '', dup: false, updated: !!r.updated, idx: usedIdx });
      else skip.push({ raw: op.raw, why: (r && r.why) || '未执行' });
    }
    /* 后置重挂（v6.5.0：先于 `=` 关系行 —— 本轮新建地理条目的上级先补好，位置关系才能按地理树正确折叠/校验）。 */
    if (pendingGeos.length) reparentPass(base, pendingGeos);
    /* `=` 关系行后置：同一块里 `+` 新建的条目可能先被 `=` 引用（顺序写反也能成）。 */
    for (const it0 of relOps) {
      const op = it0.op;
      if (done.length >= maxOps || done.length + skip.length >= maxOps * 3) { skip.push({ raw: op.raw, why: '超过' + capTag + ' ' + maxOps + ' 行上限' }); continue; }
      let r = null;
      try {
        r = op.del ? weRelDelV2(base, op.parts, { dry: noFx, replay: replay, layerKey: layerKey, opIdx: it0.opIdx })
                   : weRelV2(base, op.parts, { dry: noFx, replay: replay, layerKey: layerKey, opIdx: it0.opIdx });
      } catch (e) { r = { ok: false, why: '应用出错：' + ((e && e.message) || e) }; }
      if (r && r.ok) done.push({ raw: op.raw, title: r.title || '', dup: false, updated: false, idx: it0.opIdx });
      else skip.push({ raw: op.raw, why: (r && r.why) || '未执行' });
    }
    /* 后置重挂兜底（pendingGeos 已在 `=` 之前处理；此处只保留原注释位置避免重复调用）。 */
    if (done.length) {
      if (deadIds.size) {
        try { dropRelsFor(base, deadIds, { dry: noFx, group: noFx ? '' : lastDelGroup }); } catch (e) {}
      }
      /* v4.0.14：本轮新建 / 改上级（含 reparentPass 补挂）可能让地理树出现新的祖先链 →
       * 把位置关系里同链的上层地点归一掉（重放 / 中间态 noFx 时不写回收站）。 */
      try { placeNormalize(base, { dry: noFx }); } catch (e) {}
      if (!dry) {
        WE_AI_WRITING = true;
        try { writeBase(base); } finally { WE_AI_WRITING = false; }
      }
    }
    return { done: done, skip: skip, changed: done.length > 0, newCats: [] };
  }

  /* 后置重挂：给本轮新建 / 改写的地理条目补上级（只认唯一命中，绝不猜）。 */
  function reparentPass(base, pending) {
    if (!pending || !pending.length) return 0;
    const c = (base.cats || []).find((x) => x.name === '地理环境');
    if (!c || !(c.items || []).length) return 0;
    let n = 0;
    for (const p of pending) {
      const item = (c.items || []).find((x) => x && x.id === p.itemId);
      if (!item || item.parent) continue;
      const segs = weGeoPathSegs(p.token);
      if (!segs.length || segs.some((x) => !x)) continue;
      let hit = null;
      if (segs.length > 1) {
        const h = weFindGeoByPath(base, segs);
        if (h.ok) hit = h.item;
      } else {
        const cands = (c.items || []).filter((x) => x && String(x.title || '').trim() === segs[0] && x.id !== item.id);
        if (cands.length === 1) hit = cands[0];
      }
      if (!hit || hit.id === item.id) continue;
      let cur = hit, guard = 0, bad = false;
      while (cur && guard++ < 64) {
        if (cur.id === item.id) { bad = true; break; }
        cur = cur.parent ? (c.items || []).find((x) => x && x.id === cur.parent) : null;
      }
      if (bad) continue;
      item.parent = hit.id;
      /* v6.5.0：新建子地理默认触发词 = 标题（补挂上级成功后同样生效） */
      if (!Array.isArray(item.trigger) || !item.trigger.length) {
        const tt = String(item.title || '').trim();
        if (tt) item.trigger = [tt];
      }
      n++;
    }
    return n;
  }

  function weSnapshot() {
    try {
      return JSON.stringify({ base: readBase() });
    } catch (e) { return ''; }
  }
  function weRestore(snap) {
    if (!snap) return false;
    try {
      const o = JSON.parse(snap);
      if (o && o.base) writeBase(normBase(o.base));
      return true;
    } catch (e) { warn('回滚失败', e); return false; }
  }

  /* 消息指纹：位置 + swipe + 长度 + 简单哈希。
   * 只比内容不够 —— 重新生成可能生成一模一样的文本，那次也要算"新应用"。 */
  function weFp(m, idx) {
    const s = String((m && m.mes) || '');
    let h = 0;
    for (let i = 0; i < s.length; i++) h = ((h * 31) + s.charCodeAt(i)) | 0;
    return [idx, (m && m.swipe_id != null) ? m.swipe_id : 0, s.length, h].join(':');
  }

  /* patch 的键（v1.9.0）：内容哈希 + swipe + 长度，**不带楼层下标**。
   * 删掉中间一层会让后面每个下标前移 —— 用下标作键，重放时全部错位。
   * swipe 与内容都进指纹：重新生成换了版本 → 旧 patch 自然不再匹配。 */
  function weKey(m) {
    const s = String((m && m.mes) || '');
    let h = 0;
    for (let i = 0; i < s.length; i++) h = ((h * 31) + s.charCodeAt(i)) | 0;
    /* v6.5.0：存在 send_date 时纳入指纹（同一内容不同发送时间视为不同楼层）；无 send_date 的测试夹具保持原口径 */
    const sd = (m && m.send_date != null && String(m.send_date) !== '') ? String(m.send_date) : '';
    return String(h) + '|' + String((m && m.swipe_id != null) ? m.swipe_id : 0) + '|' + s.length + (sd ? ('|' + sd) : '');
  }
  function weLastKey() {
    try {
      const arr = ctx().chat || [];
      for (let i = arr.length - 1; i >= 0; i--) if (arr[i] && !arr[i].is_user) return weKey(arr[i]);
    } catch (e) {}
    return '';
  }

  /* 基线登记：任何**非 AI** 的写入（面板改条目 / 套模板 / 导入 / 补默认分类）都会走到这里。
   * 语义：用户手动定下的事实成为新起点，之前的补丁作废（那些楼层的自动改动不再参与重放）。
   * 这样"手动改过的内容"不会在删楼时被冲掉 —— 冲掉用户手写的东西比不回退更严重。 */
  let WE_BASIS_LOCK = false;
  function weMarkBasis() {
    if (WE_BASIS_LOCK) return;
    WE_BASIS_LOCK = true;
    try {
      const o = readOps();
      orgSealOps(o);     // v5.1.0：新基线已含整理结果 → 活跃整理批次封存进 orgLog（不再重放）
      o.basis = { base: normBase(readBase()), at: Date.now(), n: chatLen() };
      o.patches = {};
      o.dirPatches = {};
      writeOps(o);
    } catch (e) { /* 基线登记失败不影响主流程：大不了这一轮不可回退 */ }
    finally { WE_BASIS_LOCK = false; }
  }

  /* v5.2.0 优化 4：「设定方向 · 立即执行」批次重放。每个批次 = 某次立即执行成功的行原文 + 原始 opIdx +
   * 自己的 layerKey（新条目 / 新关系的确定性 id 依赖 layerKey + opIdx，必须原样重放才能同构）。 */
  function weApplyDirBatches(base, batches) {
    for (const b of (Array.isArray(batches) ? batches : [])) {
      if (!b || !Array.isArray(b.lines) || !b.lines.length) continue;
      const list = b.lines.map((raw, i) => {
        const op = weParseLine(raw);
        if (op && Array.isArray(b.idxs) && b.idxs[i] != null) op.idx = b.idxs[i];
        return op;
      }).filter(Boolean);
      if (!list.length) continue;
      weApply(list, {
        manual: true, base: base, dry: true, noFx: true, silent: true, replay: true,
        layerKey: String(b.layerKey || 'dir'), maxOps: MGR_MAX_OPS, maxNew: MGR_MAX_OPS,
      });
    }
  }

  /* 重放：从基线出发，按**现存楼层顺序**应用各层 patch，得到"到 upto（不含）为止"的状态。
   * 关键：只遍历当前 chat 数组 —— 被删掉的楼层根本不存在，自然就不参与重放，
   * 于是"删楼即回退"不需要任何撤销逻辑。
   * v5.2.0 优化 4：楼层补丁旁可挂 dirPatches[key]（设定方向立即执行批次）；默认在本层补丁之后重放，
   * 若本层补丁标了 dirsFirst（强制重跑本层时方向结果先被保留进 base），则先重放方向批次再重放本层补丁。 */
  function weRebuild(upto, o) {
    const ops = o || readOps();
    if (!ops.basis || !ops.basis.base) return null;
    let base;
    try { base = normBase(JSON.parse(JSON.stringify(ops.basis.base))); } catch (e) { return null; }
    let arr;
    try { arr = ctx().chat; } catch (e) { arr = null; }
    if (!Array.isArray(arr)) arr = [];
    const end = Math.max(0, Math.min(upto == null ? arr.length : upto, arr.length));
    let used = 0;
    for (let i = 0; i < end; i++) {
      const msg = arr[i];
      if (!msg || msg.is_user) continue;
      const mk = weKey(msg);
      const p = ops.patches[mk];
      const dBatches = (ops.dirPatches && Array.isArray(ops.dirPatches[mk])) ? ops.dirPatches[mk] : [];
      if (!p && !dBatches.length) continue;
      let layerUsed = false;
      const runLines = () => {
        if (!p || !Array.isArray(p.lines) || !p.lines.length) return;
        const list = p.lines.map((raw, j) => {
          const op = weParseLine(raw);
          if (op && Array.isArray(p.idxs) && p.idxs[j] != null) op.idx = p.idxs[j];
          return op;
        }).filter(Boolean);
        if (!list.length) return;
        /* 走与当初完全相同的解析与校验；manual 让它不受"本轮额度"影响（重放不是新生效），
         * dry 拦住落盘/回收站/反馈箱这些副作用。
         * v5.2.0：副 API 管理员楼层补丁必须按 MGR_MAX_OPS（30 行/30 条新增）重放 ——
         * 否则超过 12 行的部分会在重放时被截掉 → 重放结果与当前设定不一致（删后楼层补丁/外部改写守卫全乱）。 */
        const ro = { manual: true, base: base, dry: true, noFx: true, silent: true, replay: true, layerKey: mk };
        if (p.src === 'sub') { ro.maxOps = MGR_MAX_OPS; ro.maxNew = MGR_MAX_OPS; }
        weApply(list, ro);
        layerUsed = true;
      };
      const runDirs = () => {
        if (!dBatches.length) return;
        weApplyDirBatches(base, dBatches);
        layerUsed = true;
      };
      if (p && p.dirsFirst) { runDirs(); runLines(); } else { runLines(); runDirs(); }
      if (layerUsed) used++;
    }
    /* v5.1.0：重放顺序 = 基线 → 楼层补丁 → 自动整理批次（只改关系边与触发词）。
     * 整理批次存的是 before/after 快照，按序套用即可；条目/边对不上就跳过（不抛错）。 */
    try {
      for (const b of (Array.isArray(ops.org) ? ops.org : [])) orgApplyBatch(base, b);
    } catch (e) {}
    return { base: normBase(base), used: used };
  }

  /* 键序无关的序列化：只用来比较两份设定是否**语义相同**。
   * 直接 JSON.stringify 会因对象键的插入顺序不同而误判"内容变了"。 */
  function weStable(v) {
    const walk = (x) => {
      if (Array.isArray(x)) return x.map(walk);
      if (x && typeof x === 'object') {
        const o = {};
        for (const k of Object.keys(x).sort()) o[k] = walk(x[k]);
        return o;
      }
      return x;
    };
    try { return JSON.stringify(walk(v)); } catch (e) { return ''; }
  }

  /* v6.18.0（2A）：事件溯源滚动基线压缩（Rolling Compaction）。
   * 存活有补丁的非用户楼层数超过 trigger（默认 40）时，将早期补丁折叠进 o.basis，
   * 仅保留最后 keep（默认 20）个有补丁楼层的 patches/dirPatches 供删楼/swipe 回退。
   * 存在活跃 o.org（自动整理批次）时跳过，以免破坏撤销链。 */
  const WE_COMPACT_TRIGGER = 40;
  const WE_COMPACT_KEEP = 20;
  function weCompactOps(o, arr, opts) {
    if (!o || !o.basis || !o.basis.base) return { compacted: false, folded: 0 };
    if (Array.isArray(o.org) && o.org.length > 0) return { compacted: false, folded: 0 };
    if (!Array.isArray(arr) || !arr.length) return { compacted: false, folded: 0 };
    const rawTrig = opts && Number(opts.trigger);
    const rawKeep = opts && Number(opts.keep);
    const trigger = (Number.isFinite(rawTrig) && rawTrig >= 1) ? Math.floor(rawTrig) : WE_COMPACT_TRIGGER;
    const keep = (Number.isFinite(rawKeep) && rawKeep >= 1) ? Math.floor(rawKeep) : WE_COMPACT_KEEP;
    const patches = (o.patches && typeof o.patches === 'object') ? o.patches : (o.patches = {});
    const dirPatches = (o.dirPatches && typeof o.dirPatches === 'object') ? o.dirPatches : (o.dirPatches = {});
    const aliveKeys = Object.create(null);
    const patchedFloors = [];
    for (let i = 0; i < arr.length; i++) {
      const msg = arr[i];
      if (!msg || msg.is_user) continue;
      const mk = weKey(msg);
      aliveKeys[mk] = 1;
      const hasP = !!patches[mk];
      const hasD = Array.isArray(dirPatches[mk]) && dirPatches[mk].length > 0;
      if (hasP || hasD) patchedFloors.push({ idx: i, key: mk });
    }
    const pruneDead = () => {
      for (const k of Object.keys(patches)) { if (!aliveKeys[k]) delete patches[k]; }
      for (const k of Object.keys(dirPatches)) { if (!aliveKeys[k]) delete dirPatches[k]; }
    };
    if (patchedFloors.length <= trigger || patchedFloors.length <= keep) {
      pruneDead();
      return { compacted: false, folded: 0 };
    }
    const keepFrom = patchedFloors.length - keep;
    const cutoffIdx = patchedFloors[keepFrom].idx;
    const foldedSt = weRebuild(cutoffIdx, o);
    if (!foldedSt || !foldedSt.base) return { compacted: false, folded: 0 };
    o.basis = { base: foldedSt.base, at: Date.now(), n: cutoffIdx };
    for (let j = 0; j < keepFrom; j++) {
      const dk = patchedFloors[j].key;
      if (dk in patches) delete patches[dk];
      if (dk in dirPatches) delete dirPatches[dk];
    }
    pruneDead();
    return { compacted: true, folded: keepFrom, kept: keep, cutoffIdx: cutoffIdx };
  }

  /* 外部写入守卫（v1.9.0）。
   * 重放的前提是"元数据里的设定 = 基线与补丁算出来的结果"。一旦有人绕过 writeBase
   * 直接改 chatMetadata（别的脚本、手动改聊天文件、桌面编辑器的导入），这个前提就破了 ——
   * 继续重放会把外面刚写进来的内容冲掉。
   * 所以先比一次：不一致 → 以**元数据当前内容**为新基线。代价是这份设定的历史楼层不可回退，
   * 但那比"把用户刚改的东西抹掉"轻得多。 */
  function weAdoptExternal(o, idx) {
    if (!o || !o.basis) return false;
    const st = weRebuild(idx, o);
    if (!st) return false;
    let cur = null;
    let curSig = '';
    try { cur = normBase(readBase()); curSig = readBaseStableSig(); } catch (e) { return false; }
    if (weStable(st.base) === curSig) return false;
    orgSealOps(o);     // v5.1.0：当前内容成新基线（已含整理结果）→ 封存活跃整理批次，别再重放二次套用
    o.basis = { base: cur, at: Date.now(), n: chatLen() };
    o.patches = {};
    o.dirPatches = {};
    /* v5.1.0：以前这里只改内存里的 o 就返回 —— 本轮 `body == null` 时 consumeWorldEdit 直接 return，
     * 新基线（与封存的 orgLog）没落盘，下次读到的还是旧基线。这里当场写回。 */
    try { writeOps(o); } catch (e) {}
    log('检测到元数据被外部改写 → 以当前内容为新基线（更早楼层不再可回退）');
    return true;
  }

  function weCommit(st) {
    if (!st) return false;
    WE_AI_WRITING = true;
    try { writeBase(st.base); } finally { WE_AI_WRITING = false; }
    return true;
  }

  /* 删楼 / 编辑消息之后把设定同步回去（v1.9.0）。
   * 做法只有一件事：按**现存楼层**重放。
   *   · 删掉一层 → 该层的 patch 键已经不在 chat 里 → 自然跳过 → 状态退回上一层；
   *   · 删掉几轮 → 同上，一次重放到新的最后一层；
   *   · 编辑一层 → 内容哈希变了 → 旧 patch 失效、新内容若带区块由 consumeWorldEdit 重新记录。
   * 顺手清掉失效 patch，免得聊天文件里长期躺着一堆用不上的键。 */
  function rebuildFromChat() {
    try {
      if (isLegacyChat()) return false;      // 旧结构只读：不重放、不写
      fbPruneDeadFloors();                   // v5.3.4：楼层被删 / 编辑 / swipe → 清掉该楼层留下的全部/提问反馈
      try { storyPruneDeadEvents(); } catch (e) {}   // v6.0.0 P4：同样按楼层 mkey 清掉该层记的事件流水
      const o = readOps();
      if (!o.basis) return false;
      let arr = [];
      try { arr = ctx().chat || []; } catch (e) { arr = []; }
      const alive = {};
      for (const msg of arr) { if (msg && !msg.is_user) alive[weKey(msg)] = 1; }
      let dropped = 0;
      for (const k of Object.keys(o.patches)) {
        if (!alive[k]) { delete o.patches[k]; dropped++; }
      }
      for (const k of Object.keys(o.dirPatches || {})) {
        if (!alive[k]) { delete o.dirPatches[k]; dropped++; }
      }
      /* v5.3.4：最近一次变更记录指向的楼层已不在（被删 / 编辑 / swipe 换掉）→ 清掉，
       * 否则「最近 AI 设定变更」在没有存活补丁时会退回显示这层已被回退的旧变化。 */
      let lastDead = false;
      if (o.last && Array.isArray(o.last.lines) && o.last.lines.length) {
        if (o.last.key) { if (!alive[String(o.last.key)]) lastDead = true; }
        else if (o.last.fp) {
          const ok = arr.some((msg, i) => msg && !msg.is_user && weFp(msg, i) === String(o.last.fp));
          if (!ok) lastDead = true;
        }
        if (lastDead) o.last = null;
      }
      const st = weRebuild(arr.length, o);
      if (!st) return false;
      if (st.used || dropped || lastDead) { weCommit(st); writeOps(o); }
      return true;
    } catch (e) { warn('按楼层重建设定失败', e); return false; }
  }

  /* v6.5.0：非末楼被编辑 → 重扫该楼 <world_edit> 生成补丁（无区块 / 全被挡则旧补丁保持清除态）。 */
  function rescanFloorEdit(idx) {
    try {
      const arr = ctx().chat || [];
      const m = arr[idx];
      if (!m || m.is_user || isLegacyChat() || mgrIsSub()) return false;
      const o = readOps();
      if (!o.basis) return false;
      const key = weKey(m);
      if (o.patches[key]) return false;
      const body = weExtract(m.mes);
      if (body == null) return false;
      const st = weRebuild(idx, o);
      if (!st) return false;
      const work = normBase(JSON.parse(JSON.stringify(st.base)));
      const ops = [];
      let opIdx = 0;
      for (const ln of String(body || '').split(/\r?\n/)) {
        const one = weParseLine(ln);
        if (!one) continue;
        one.idx = opIdx++;
        ops.push(one);
      }
      if (!ops.length) return false;
      const r = weApply(ops, { allowAdd: goalActive(), manual: true, base: work, dry: true, noFx: true, silent: true, layerKey: key, floor: idx + 1, fbMkey: key });
      const lines = r.done.map((x) => x.raw).filter(Boolean);
      const idxs = r.done.map((x) => x.idx);
      if (!lines.length) return false;
      o.patches[key] = { fp: weFp(m, idx), lines: lines, idxs: idxs, at: Date.now() };
      writeOps(o);
      log('非末楼被编辑：已重扫该楼 <world_edit>（' + lines.length + ' 条）');
      return true;
    } catch (e) { return false; }
  }

  /* 入口：读最后一条 AI 消息里的区块并应用。
   * ⚠️ 只在**最后一条是 AI** 时动作：用户刚发完话、AI 还没回时不该动任何东西。 */
  function consumeWorldEdit() {
    let arr;
    try { arr = ctx().chat; } catch (e) { return; }
    if (!Array.isArray(arr) || !arr.length) return;
    const idx = arr.length - 1;
    const m = arr[idx];
    if (!m || m.is_user) return;
    if (isLegacyChat()) return;             // 旧结构只读：不解析、不反馈、不改数据
    if (mgrIsSub()) return;                 // v5.2.0 副 API 接管：主 AI 正文里的 <world_edit> 不解析（单一维护者）

    const body = weExtract(m.mes);
    const o = readOps();
    const key = weKey(m);
    if (o.basis && o.patches[key]) return;          // 这条消息已经处理过 → 幂等（先于外部写入守卫，免把本层误判为外部改写）
    /* 老聊天（v1 的单快照 / 从来没写过）→ 以**当前状态**为基线，从这一层起才可回退。
     * 不把历史改动补进来：v1 只存了一个 total 快照，还原不出逐层差异；
     * 强行重建会把已有设定算错 —— 宁可"从今往后可回退"。 */
    if (!o.basis) {
      o.basis = { base: normBase(readBase()), at: Date.now(), n: chatLen() };
      o.patches = {};
      o.dirPatches = {};
    } else {
      let handledRegen = false;
      const prevLastKey = (o.last && Number(o.last.mesId) === idx && o.last.key && String(o.last.key) !== key) ? String(o.last.key) : '';
      if (prevLastKey && o.patches && o.patches[prevLastKey]) {
        const alive = {};
        for (const mm of arr) if (mm && !mm.is_user) alive[weKey(mm)] = 1;
        if (!alive[prevLastKey]) {
          const stPre = weRebuild(idx, o);
          let curSigNow = '';
          try { curSigNow = readBaseStableSig(); } catch (e) {}
          if (stPre && curSigNow && weStable(stPre.base) !== curSigNow) {
            const stPrevBase = normBase(JSON.parse(JSON.stringify(stPre.base)));
            const pp = o.patches[prevLastKey];
            if (pp && Array.isArray(pp.lines) && pp.lines.length) {
              const pList = pp.lines.map((raw, j) => {
                const op = weParseLine(raw);
                if (op && Array.isArray(pp.idxs) && pp.idxs[j] != null) op.idx = pp.idxs[j];
                return op;
              }).filter(Boolean);
              if (pList.length) {
                const ro = { manual: true, base: stPrevBase, dry: true, noFx: true, silent: true, replay: true, layerKey: prevLastKey };
                if (pp.src === 'sub') { ro.maxOps = MGR_MAX_OPS; ro.maxNew = MGR_MAX_OPS; }
                weApply(pList, ro);
              }
            }
            const dp = (o.dirPatches && Array.isArray(o.dirPatches[prevLastKey])) ? o.dirPatches[prevLastKey] : [];
            if (dp.length) weApplyDirBatches(stPrevBase, dp);
            try { for (const b of (Array.isArray(o.org) ? o.org : [])) orgApplyBatch(stPrevBase, b); } catch (e) {}
            if (weStable(normBase(stPrevBase)) === curSigNow) {
              delete o.patches[prevLastKey];
              if (o.dirPatches && o.dirPatches[prevLastKey]) delete o.dirPatches[prevLastKey];
              try { fbDropFloorKeys([prevLastKey]); } catch (e) {}
              try { storyDropFloorKeys([prevLastKey]); } catch (e) {}
              try { writeOps(o); } catch (e) {}
              handledRegen = true;
              log('检测到单卡重新生成（无 MESSAGE_SWIPED），已清除旧版补丁准备回滚');
            }
          }
        }
      }
      if (!handledRegen) weAdoptExternal(o, idx);
    }

    if (body == null) {
      /* 没有任何区块。**这里不能直接 return** —— 重新生成后 AI 没写区块是常见情形，
       * 此时必须把设定退回"上一层"的状态，否则上一轮的改动就永久留下了（v1.8.0 的缺陷）。 */
      const st = weRebuild(idx, o);
      let curSigNow = '';
      try { curSigNow = readBaseStableSig(); } catch (e) {}
      if (st && curSigNow && weStable(st.base) !== curSigNow) {
        weCommit(st);
        o.last = { mesId: idx, key: key, fp: weFp(m, idx), snap: '', at: Date.now(), n: 0, skipN: 0, raw: 0, patched: 0, lines: [] };
        writeOps(o);
        /* v6.5.0：不在引擎内 inject/rerender（钩子统一做一次），只返回是否有变更 */
        try { diagPush({ k: 'r', f: idx + 1, n: 0, ok: 0, sk: 0, ch: 1, rb: 2, d: [], s: [] }); } catch (e2) {}
        return true;
      }
      return false;
    }

    /* 先把状态重放到"本层之前"，再应用本层的新记录 —— 相当于旧的"先回滚再应用"，但不依赖快照。 */
    const st = weRebuild(idx, o) || { base: normBase(readBase()) };
    let sigBeforeApply = '';
    try { sigBeforeApply = readBaseStableSig(); } catch (e) {}
    const ops = [];
    for (const ln of String(body == null ? '' : body).split(/\r?\n/)) {
      const one = weParseLine(ln);
      if (one) ops.push(one);
    }
    const r = ops.length
      ? weApply(ops, { allowAdd: goalActive(), base: st.base, dry: true, layerKey: key, floor: idx + 1, fbMkey: key })
      : { done: [], skip: [], changed: false };
    const nDone = r.done.length;
    /* v6.22.0：交易漏扣审计（主 API 路径；须在 nSkip 计算前 push） */
    try {
      if (isTradeRuleActive(st.base)) {
        const plT = playerOf(st.base);
        const mnyT = plT && plT.playerExt && plT.playerExt.money;
        const daT = mnyT ? resolveDefaultAccount(mnyT) : null;
        const cleanBodyT = stripWorldEditForScan(m.mes);
        const tradeWarn = detectUnpaidTrade(cleanBodyT, r.done.map((x) => x.raw), daT ? daT.name : '');
        if (tradeWarn && tradeWarn.suspect) {
          r.skip.push({ raw: tradeWarn.suggestRaw, why: tradeWarn.why });
        }
      }
    } catch (e) {}
    const nSkip = r.skip.length;

    /* patch 只存**成功行原文**：
     *   · 存整块会把当初被挡下的行也带进去，重放时额度/分类状态变了可能"莫名其妙生效"；
     *   · 存全量快照则是一层十几 KB，删楼时还要逐层回滚 —— 那是 v1.8.0 的老路。
     * 成功行按原名重放是幂等的，体积也只有一个区块的量级。 */
    const lines = r.done.map((x) => x.raw).filter(Boolean);
    const idxs = r.done.map((x) => x.idx);
    if (lines.length) {
      o.patches[key] = { fp: weFp(m, idx), lines: lines, idxs: idxs, at: Date.now() };
      try { weCompactOps(o, arr); } catch (e) {}
    }
    const rolledBackDiff = !!(sigBeforeApply && weStable(normBase(st.base)) !== sigBeforeApply);
    if (r.changed || rolledBackDiff) weCommit(st);

    o.last = {
      mesId: idx, key: key, fp: weFp(m, idx), snap: '', at: Date.now(),
      n: nDone, skipN: nSkip, raw: ops.length, patched: lines.length,
      lines: lines,
    };
    writeOps(o);

    /* v4.0.7：写诊断日志（本轮读过什么、哪几行生效、哪几行被挡及原因） */
    try {
      if (ops.length || r.changed || rolledBackDiff || nSkip || (st && st.used)) {
        const briefs = [];
        for (const x of r.done) {
          const b = weFormatOpLabel(x.raw, x.title, x.updated).brief;
          if (b && briefs.indexOf(b) < 0) briefs.push(b);
        }
        diagPush({
          k: 'r', f: idx + 1, n: ops.length, ok: nDone, sk: nSkip, ch: (r.changed || rolledBackDiff) ? 1 : 0,
          rb: (st && st.used) ? 1 : (rolledBackDiff ? 2 : 0),
          d: briefs.slice(0, 6).map((x) => String(x).slice(0, 80)),
          s: r.skip.slice(0, 6).map((x) => ({ r: String(x.raw || '').slice(0, 90), w: String(x.why || '').slice(0, 140) })),
        });
      }
    } catch (e2) {}

    const didChange = !!(r.changed || rolledBackDiff);
    if (didChange) { /* v6.5.0：由调用钩子统一 inject/rerender */ }
    if (r.changed) {
      log('主 API 写入：设定 ' + r.done.length + ' 条 · 跳过 ' + nSkip
        + (st.used ? '（已重放到本层之前）' : ''));
      if (r.done.length) {
        const seenBrief = new Set();
        const briefs = [];
        for (const x of r.done) {
          const b = weFormatOpLabel(x.raw, x.title, x.updated).brief;
          if (b && !seenBrief.has(b)) { seenBrief.add(b); briefs.push(b); }
        }
        const summary = briefs.slice(0, 3).join('、') + (briefs.length > 3 ? ' 等' : '');
        toast('success', 'AI 已更新设定（' + r.done.length + ' 条）'
          + (summary ? ('：' + summary) : '')
          + (r.newCats && r.newCats.length ? ('（新建分类：' + r.newCats.join('、') + '）') : '')
          + (nSkip ? ('，' + nSkip + ' 条没生效（面板「反馈」页可查）') : ''));
      }
    } else if (nSkip) {
      log('主 API 写入全部未生效：' + r.skip.map((x) => x.why).join('；'));
      /* 全失败时**更要**说清楚：用户看到的只是「设定没变」，
       * 没有这一条就完全查不出是"AI 没写"还是"写了没通过校验"。 */
      toast('warning', 'AI 想记录 ' + nSkip + ' 条变化，但都被挡下了（原因见「反馈」页）');
    }
    /* 跳过的原因不能只活在 toast 里 —— 三秒后用户就只剩"怎么没生效"。
     * 无论本轮有没有生效项，逐条写进提问箱。 */
    for (const s of r.skip) {
      try {
        const fb = readFb();
        /* ⚠️ 直接 push，不能用 fbMerge：后者的语义是「本轮结果替换掉旧的 open 项」，
         * 用它逐条写会把上一条刚写进去的跳过原因冲掉（2026-12-02 踩过一次）。 */
        /* 同一行原文已经有一条 open 的失败记录 → 不重复堆（swipe 回滚再应用会撞上）。 */
        const dup = fb.items.some((x) => x && x.state === 'open'
          && x.title === '未生效的记录' && String(x.raw || '') === String(s.raw || ''));
        if (dup) continue;
        fb.items.push(fbNewItem({
          /* kind 用「挡」而不是「问」：它跟 AI 主动提问是两件事，
           * 混在一起会让人以为"AI 在问我这条要不要建"（2026-12-04 用户截图里就是这样）。 */
          kind: '挡', cat: '', title: '未生效的记录', raw: String(s.raw || ''),
          problem: s.why + ' ｜ 原文：' + String(s.raw || '').slice(0, 120), at: chatLen(),
          floor: idx + 1, mkey: key,
        }));
        writeFb({ v: 1, at: fb.at, runs: fb.runs, items: fb.items });
      } catch (e) {}
    }
    return didChange;
  }

