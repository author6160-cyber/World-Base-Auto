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

