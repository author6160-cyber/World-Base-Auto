  /* ---------- 8.10 命名模板库（存在 ST 全局，跨聊天共享） ----------
   * 解决的事：设定本来存在**聊天**里（chatMetadata.sjda_base），所以每开一个新聊天都是空的，
   * 要手动导入一次。模板库把「一份基准设定」存到 **ST 全局**，新聊天自动带上。
   *
   * 三条硬语义（缺一条这个功能就是坑）：
   *   ① **复制**，不是共享：套用/自动带入写进本聊天的是一份**深拷贝**。
   *      本聊天怎么改都不会影响模板，也不会影响别的聊天。
   *   ② **只在「本聊天完全没有设定」时**自动带入；已有内容一律不动（绝不覆盖用户在写的东西）。
   *   ③ 带入的是**默认模板**（用户显式指定的那一个），**不是「上一个聊天用过的」** ——
   *      否则某个聊天的特化改动会顺着「上次」扩散到以后所有新聊天，正是要避免的。
   *      想把某个聊天的改动固化进模板，必须显式点「把本聊天存为模板」。
   *
   * 存储通道（两条都是 ST 官方暴露的，见 public/scripts/st-context.js）：
   *   首选 accountStorage（账号级 KV，setItem 内部自动 saveSettingsDebounced 落盘）；
   *   退路 extensionSettings + saveSettingsDebounced()。
   * 两条都不在 → 功能降级为「不支持」，并如实告诉用户，不影响本聊天原有能力。
   */
  const TPL_KEY = 'sjda_templates';
  const TPL_VER = 2;                   // v2：模板可绑定一个用户（persona）
  const TPL_SKIP = 'sjda_noauto';      // 本聊天标记：不要再自动套用（写在聊天元数据里）
  const TPL_USED = 'sjda_tpl_used';    // 本聊天「是由哪个模板起的」记录（只用于提示条，不参与注入、不进导出）

  function globalStore() {
    const c = ctx();
    const as = c.accountStorage;
    if (as && typeof as.getItem === 'function' && typeof as.setItem === 'function') {
      return {
        kind: 'accountStorage',
        get(k) { try { return as.getItem(k); } catch (e) { return null; } },
        set(k, v) { try { as.setItem(k, v); return true; } catch (e) { return false; } },
      };
    }
    const es = c.extensionSettings;
    const save = c.saveSettingsDebounced;
    if (es && typeof es === 'object' && typeof save === 'function') {
      return {
        kind: 'extensionSettings',
        get(k) { try { const v = es[k]; return v == null ? null : String(v); } catch (e) { return null; } },
        set(k, v) { try { es[k] = String(v); save(); return true; } catch (e) { return false; } },
      };
    }
    return null;
  }

  /* 模板绑定的用户（v2.1）。两个字段都留：
   *   name   = 显示名（**主键**：用户看的就是它，改了名字也还是同一个人）
   *   avatar = ST 里 persona 的头像文件名（**只做兜底**：改名后靠它认回来）。
   * ⚠️ getContext() **不暴露** user_avatar，只能由 powerUserSettings.personas 反查；
   *    取不到也照常工作 —— 名字本来就能做主键，失去的只是改名后自动认回这一条。
   *    UI 里对没有头像的绑定会标「仅按名字认」，只是提示，不是故障。 */
  function tplNormPersona(p) {
    if (!p || typeof p !== 'object') return null;
    /* 兼容备份文件里的中文键（绑定用户: {名字, 头像}）—— 手写的备份也能认。 */
    const name = String(p.name != null ? p.name : (p.名字 != null ? p.名字 : '')).trim();
    const avatar = String(p.avatar != null ? p.avatar : (p.头像 != null ? p.头像 : '')).trim();
    if (!name && !avatar) return null;
    return { name: name, avatar: avatar };
  }
  function tplEmptyLib() { return { v: TPL_VER, def: '', list: [] }; }
  function tplNormLib(o) {
    const src = (o && typeof o === 'object') ? o : {};
    const seen = new Set();      // 一个用户最多绑一个模板（v2.1）：先出现的那条留下，其余当没绑
    const list = (Array.isArray(src.list) ? src.list : []).map((t) => {
      if (!t || typeof t !== 'object') return null;
      const name = String(t.name == null ? '' : t.name).trim();
      if (!name) return null;
      const isV2 = !!(t.base && t.base.v === 2);
      let one;
      if (isV2) {
        one = { name: name, schema: 2, base: normBase(t.base), updatedAt: String(t.updatedAt == null ? '' : t.updatedAt) };
        const cm = normCatsMapE(t.cats);
        if (Object.keys(cm).length) one.cats = cm;
      } else {
        one = { name: name, base: t.base, updatedAt: String(t.updatedAt == null ? '' : t.updatedAt) };
      }
      const ps = tplNormPersona(t.persona);
      if (ps) {
        const keys = [];
        if (ps.avatar) keys.push('av:' + ps.avatar);
        if (ps.name) keys.push('nm:' + ps.name);
        if (!keys.some((k) => seen.has(k))) {
          keys.forEach((k) => seen.add(k));
          one.persona = ps;
        }
      }
      return one;
    }).filter(Boolean);
    // 默认模板必须真实存在，否则清掉 —— 免得指向一个不存在的名字，用户以为"设了默认却没生效"
    const def = list.some((t) => t.name === src.def) ? String(src.def) : '';
    return { v: TPL_VER, def: def, list: list };
  }
  /* 轻量读（v2.2.1）：只取「这个用户该用哪套」需要的东西（name / persona / def），
   * **不跑 normBase**。personaNotice 在每次 rerender 时都会判断一次 ——
   * 若每次把十几个模板的整套条目都归一化一遍，点一下面板就是几十毫秒白烧。
   * 拿不到（存储不可用 / JSON 坏）返回 null，调用方按"没有模板"处理。 */
  function tplPeekLib() {
    const st = globalStore();
    if (!st) return null;
    let raw = null;
    try { raw = st.get(TPL_KEY); } catch (e) { return null; }
    if (!raw) return { def: '', list: [] };
    try {
      const o = JSON.parse(String(raw));
      const list = (Array.isArray(o && o.list) ? o.list : []).map((t) => {
        const nm = String(t && t.name != null ? t.name : '').trim();
        return { name: nm, persona: tplNormPersona(t && t.persona), schema: (t && t.base && t.base.v === 2) ? 2 : 0 };
      }).filter((t) => t.name);
      const def = list.some((t) => t.name === (o && o.def)) ? String(o.def) : '';
      return { def: def, list: list };
    } catch (e) { return null; }
  }
  function tplFind(lib, name) {
    const want = String(name == null ? '' : name).trim();
    if (!want) return null;
    return ((lib && lib.list) || []).find((t) => t.name === want) || null;
  }
  // 同名即覆盖（用户点了确认之后才调用）
  function tplUpsert(lib, name, base, at, catsCfg) {
    const nm = String(name == null ? '' : name).trim();
    if (!nm) return null;
    const one = { name: nm, schema: 2, base: normBase(JSON.parse(JSON.stringify(base))), updatedAt: String(at == null ? '' : at) };
    const cm = normCatsMapE(catsCfg && catsCfg.cats ? catsCfg : {});
    if (Object.keys(cm).length) one.cats = cm;
    const hit = tplFind(lib, nm);
    if (hit) {
      hit.base = one.base; hit.updatedAt = one.updatedAt;
      if (one.cats) hit.cats = one.cats; else delete hit.cats;
      return hit;
    }
    lib.list.push(one);
    return one;
  }
  function tplRemove(lib, name) {
    const before = lib.list.length;
    lib.list = lib.list.filter((t) => t.name !== String(name == null ? '' : name).trim());
    if (lib.def === String(name == null ? '' : name).trim()) lib.def = '';
    return lib.list.length < before;
  }
  function tplLoadLib() {
    const st = globalStore();
    if (!st) return { lib: tplEmptyLib(), unavailable: true, kind: '' };
    let raw = null;
    try { raw = st.get(TPL_KEY); } catch (e) {}
    if (!raw) return { lib: tplEmptyLib(), unavailable: false, kind: st.kind };
    let o = null;
    try { o = JSON.parse(String(raw)); }
    catch (e) {
      // 只传消息不传 Error 对象：jsdom 之类的测试环境会把 Error 对象回显成"未捕获异常"堆栈，
      // 看起来像崩了（其实没有）。消息里已含出错位置，够定位。
      warn('模板库内容不是合法 JSON，已按空库处理（不影响本聊天的设定）：' + String((e && e.message) || e));
    }
    return { lib: tplNormLib(o), unavailable: false, kind: st.kind };
  }
  function tplSaveLib(lib) {
    const st = globalStore();
    if (!st) return false;
    return st.set(TPL_KEY, JSON.stringify(tplNormLib(lib)));
  }
  function tplNow() {
    const d = new Date();
    const p = (n) => (n < 10 ? '0' + n : '' + n);
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function tplSkipped() {
    try { return meta()[TPL_SKIP] === 1 || meta()[TPL_SKIP] === '1'; } catch (e) { return false; }
  }
  function tplSetSkip(v) {
    try { meta()[TPL_SKIP] = v ? 1 : 0; schedulePersist(); } catch (e) {}
  }

  /* ---------- 8.10.1 模板绑定用户（v2.1）----------
   * 目标：换 <user> 就换一套设定，于是 persona 里只留名字，主角的来历/关系全在模板条目里。
   *
   * 三条硬语义：
   *   ① **只在「本聊天一条设定都没有」时自动套用** —— 切 persona 是全局动作，
   *      不能据此断言"用户想换掉正在写的这份设定"。已有设定时只出提示条，点了才换。
   *   ② 匹配 **avatar 优先、名字兜底**；两样都没有 → 退回全局默认模板。
   *   ③ 一个用户最多绑一个模板；绑新的自动解绑旧的（不留两套互相打架的数据）。
   */
  function curPersona() {
    const c = ctx();
    const name = String(c.name1 == null ? '' : c.name1).trim();
    let avatar = '';
    try {
      const pu = c.powerUserSettings || c.power_user || {};
      const map = (pu && typeof pu === 'object') ? pu.personas : null;
      if (map && typeof map === 'object' && name) {
        /* ST 的结构是 { 头像文件名: 显示名 }，不是反过来 —— 见 power-user.js 的 fuzzySearchPersonas
         * （它用 power_user.personas[x] 当 name，x 是头像键）。 */
        for (const k of Object.keys(map)) {
          if (String(map[k] == null ? '' : map[k]).trim() === name) { avatar = String(k || ''); break; }
        }
      }
    } catch (e) {}
    return { name: name, avatar: avatar };
  }
  function personaHas(w) { return !!(w && (w.name || w.avatar)); }
  /* 找这个用户绑定的模板。**名字是主键、头像只做兜底**（2026-11-16 用户反馈后调整）。
   * 为什么不是头像优先：
   *   ① 用户看的是名字 —— 让他因为换了张图就失配，是反直觉的；
   *   ② ST 新建 persona 时会给每条生成唯一文件名（`<时间戳>-<名字>.png`，图 = 默认头像），
   *      所以不弄头像本来也不影响识别 —— 但那是实现细节，不该让用户为它负责；
   *   ③ 同名（两条模板绑了同名用户）在 tplNormLib 归一化时已被去重成一条，名字不会歧义。
   * 头像兜底保住的场景：用户把 persona **改名**了 → 名字失配，仍能靠头像认回来。 */
  function tplForPersona(lib, who) {
    const w = who || curPersona();
    /* v4.0.0：旧格式模板只读，不参与自动绑定 / 自动套用。 */
    const list = ((lib && lib.list) || []).filter((t) => t && t.schema === 2);
    if (w.name) {
      const hit = list.find((t) => t.persona && t.persona.name && t.persona.name === w.name);
      if (hit) return hit;
    }
    if (w.avatar) {
      const hit = list.find((t) => t.persona && t.persona.avatar && t.persona.avatar === w.avatar);
      if (hit) return hit;
    }
    return null;
  }
  /* 绑定 / 解绑。返回 { ok, msg } —— 文案由调用方拼（这里只管数据）。 */
  function tplBind(lib, name, who) {
    const w = who || curPersona();
    const t = tplFind(lib, name);
    if (!t) return { ok: false, msg: '找不到这个模板。' };
    if (t.schema !== 2) return { ok: false, msg: '旧格式模板只读（不可绑定）；请用桌面编辑器迁移。' };
    if (!personaHas(w)) return { ok: false, msg: '取不到当前用户（ST 没给 name1），无法绑定。' };
    let off = '';
    for (const x of lib.list) {
      if (x === t || !x.persona) continue;
      const same = (w.avatar && x.persona.avatar === w.avatar) || (w.name && x.persona.name === w.name);
      if (same) { off = x.name; delete x.persona; }
    }
    t.persona = { name: w.name, avatar: w.avatar };
    return { ok: true, msg: (off && off !== name) ? ('原《' + off + '》不再绑定这个用户。') : '' };
  }
  function tplUnbind(lib, name) {
    const t = tplFind(lib, name);
    if (!t || !t.persona) return false;
    delete t.persona;
    return true;
  }
  /* 本聊天"是由哪个模板起的"。**只给提示条用**：不参与注入、不进导出、不写进 base。
   * 没有这条记录也不会坏 —— 提示条会退化成"没记过用哪套，也照样提"。 */
  function tplUsedRead() {
    try {
      const raw = meta()[TPL_USED];
      const o = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : null;
      if (!o || typeof o !== 'object') return null;
      const name = String(o.name == null ? '' : o.name).trim();
      if (!name) return null;
      /* at 已删（v2.2.1）：没有任何地方读它，少存一个字段就少一份会过期的信息。 */
      return {
        name: name,
        persona: String(o.persona == null ? '' : o.persona),
        avatar: String(o.avatar == null ? '' : o.avatar),
      };
    } catch (e) { return null; }
  }
  function tplUsedWrite(o) {
    try {
      const m = meta();
      if (!o) delete m[TPL_USED];
      else m[TPL_USED] = JSON.stringify({ name: o.name, persona: o.persona || '', avatar: o.avatar || '' });
      schedulePersist();
    } catch (e) {}
  }
  /* 提示条该不该出现。返回 null = 什么都不用说。
   * 条件：本聊天**已有设定** + 当前用户**绑了模板** + 本聊天不是用那套起的。
   * 为什么不做成"每轮提醒"：常驻提醒会变成噪声，用户会把真的提醒一起忽略（v2.0 反馈页同理）。 */
  function personaNotice() {
    const base = readBase();
    if (!(base.cats || []).length && !countItems(base)) return null;   // 空聊天交给自动套用
    const who = curPersona();
    if (!personaHas(who)) return null;
    const lib = tplPeekLib();
    if (!lib) return null;
    const want = tplForPersona(lib, who);
    if (!want) return null;
    const used = tplUsedRead();
    if (used && used.name === want.name) return null;                  // 本来就是这套，不吵
    return { tpl: want, who: who, used: used };
  }
  function personaNoticeHtml() {
    const n = personaNotice();
    if (!n) return '';
    const t = n.tpl;
    return '<div class="sjda-pnotice">'
      + '<div class="sjda-pnoticetext">当前用户是 <b>' + esc(n.who.name || '（无名）') + '</b>，绑定了模板《' + esc(t.name) + '》'
      + (n.used ? '；本聊天是用《' + esc(n.used.name) + '》起的' : '；本聊天还没记过用的哪套')
      + '。<b>切用户不会自动覆盖</b>这里的设定。</div>'
      + '<div class="sjda-pnoticeops">'
      + '<button class="sjda-mini" data-sjda-papply="' + esc(t.name) + '">换成《' + esc(t.name) + '》</button>'
      + '</div></div>';
  }
  function tplBindTap(name) {
    const r = tplLoadLib();
    if (r.unavailable) { toast('error', '全局存储不可用，改不了绑定。'); return; }
    const res = tplBind(r.lib, name, curPersona());
    if (!res.ok) { toast('warning', res.msg); return; }
    if (!tplSaveLib(r.lib)) { toast('error', '保存失败（全局存储写入被拒绝）。'); return; }
    toast('success', '已把《' + name + '》绑定到当前用户。新聊天会自动用它。' + (res.msg ? ' ' + res.msg : ''));
    doTemplates();
  }
  function tplUnbindTap(name) {
    const r = tplLoadLib();
    if (r.unavailable) { toast('error', '全局存储不可用，改不了绑定。'); return; }
    if (!tplUnbind(r.lib, name)) { toast('warning', '这套模板没有绑定用户。'); return; }
    if (!tplSaveLib(r.lib)) { toast('error', '保存失败（全局存储写入被拒绝）。'); return; }
    toast('success', '已解除《' + name + '》的用户绑定（新聊天改回用默认模板）。');
    doTemplates();
  }

  // 新聊天自动套用模板。返回 true 表示「确实套用了」。
  // v2.1：先看**当前用户绑定的模板**，没有再退回全局默认模板。
  function applyTemplateIfEmpty() {
    if (tplSkipped()) return false;
    /* ⚠️ v2.2.1：chat 还没载入时**绝不写**（PERSONA_CHANGED 可能在启动阶段就触发，
     * 那一刻 chatMetadata 还是空的 → 写进去就是一份没人认领的孤儿设定）。 */
    if (!chatReady()) return false;
    if (isLegacyChat()) return false;      // v4.0.7：旧结构聊天只读，绝不拿模板覆盖
    /* ② 只在完全没有设定时才动 —— v4 修复：normBase/emptyBase 恒带 8 个空分类，
     * 不能再判 cats.length（那样永远为真 → 模板从不自动套用）；只看有没有条目。 */
    const existing = readBase();
    if (countItems(existing) || playerOf(existing)) return false;
    const r = tplLoadLib();
    if (r.unavailable) return false;
    const who = curPersona();
    let t = tplForPersona(r.lib, who);
    let why = t ? ('用户「' + (who.name || '无名') + '」绑定的') : '';
    if (!t && r.lib.def) { t = tplFind(r.lib, r.lib.def); why = '默认的'; }
    if (!t) return false;
    if (!(t.base && t.base.v === 2)) { log('跳过旧格式模板《' + t.name + '》：只读，不可套用（请用桌面编辑器迁移）'); return false; }
    writeBase(JSON.parse(JSON.stringify(t.base)));   // ① 深拷贝：本聊天拿到的是副本
    writeCatsCfg({ v: 1, cats: t.cats || {} });
    applyCatsRuntime();
    tplUsedWrite({ name: t.name, persona: who.name, avatar: who.avatar });   // 只给提示条用
    log('已按' + why + '设定模板《' + t.name + '》初始化本聊天（副本；本聊天的改动不会回写模板）');
    try { toast('info', '已按' + why + '设定模板《' + t.name + '》初始化本聊天。本聊天的修改不会影响模板。'); } catch (e) {}
    return true;
  }

  function doTemplates() {
    const r = tplLoadLib();
    if (r.unavailable) {
      openSheet({
        title: '设定模板',
        body: '<div>当前 ST 版本没有向扩展暴露全局存储（<b>accountStorage</b> 与 <b>extensionSettings</b> 都取不到），'
          + '所以模板库暂时用不了。设定本身不受影响，仍可用「导出 / 导入」在两个聊天之间搬。</div>',
        foot: '<button class="sjda-btn sjda-btn-close" data-sjda-sheetclose="1">关闭</button>',
      });
      return;
    }
    const ri = itplLoadLib();          // 条目模板库（同一通道；不可用时下面那块给一句说明）
    const lib = r.lib;
    const base = readBase();
    const who = curPersona();
    const rows = lib.list.map((t) => {
      if (t.schema !== 2) {
        return '<div class="sjda-tplrow sjda-tplold">'
          + '<div class="sjda-tplhead"><span class="sjda-tplname">' + esc(t.name) + '</span>'
          + '<span class="sjda-tplmeta">旧格式 · 不可修改</span></div>'
          + '<div class="sjda-tplmeta">版本 1 的模板：只读，不可套用 / 绑定 / 改名；请导出后用桌面编辑器迁移成版本 2。</div>'
          + '<div class="sjda-tplops">'
          + '<button class="sjda-mini" data-sjda-tploldexp="' + esc(t.name) + '">导出</button>'
          + '<button class="sjda-mini sjda-mini-danger" data-sjda-tpldel="' + esc(t.name) + '">删除</button>'
          + '</div></div>';
      }
      const isDef = t.name === lib.def;
      /* 绑定状态（v2.1）。三态必须分得清，否则用户不知道点下去会发生什么：
       *   未绑定 → 「绑定到当前用户」；绑的是当前用户 → 「解除绑定」；绑的是别人 → 「改绑到当前用户」。 */
      const mine = !!(t.persona && ((who.avatar && t.persona.avatar === who.avatar) || (who.name && t.persona.name === who.name)));
      const psTxt = t.persona
        ? ('用户：' + esc(t.persona.name || '（无名）') + (t.persona.avatar ? '' : '（仅按名字认）'))
        : '用户：未绑定';
      const bindAttr = mine ? ('data-sjda-tplunbind="' + esc(t.name) + '"') : ('data-sjda-tplbind="' + esc(t.name) + '"');
      const bindTxt = mine ? '解除绑定'
        : (t.persona ? '改绑到「' + (who.name || '当前用户') + '」' : '绑定到当前用户' + (who.name ? '「' + who.name + '」' : ''));
      return '<div class="sjda-tplrow">'
        + '<div class="sjda-tplhead"><span class="sjda-tplname">' + (isDef ? '★ ' : '') + esc(t.name) + '</span>'
        + '<span class="sjda-tplmeta">' + ((t.base.cats || []).length) + ' 类 · ' + countItems(t.base) + ' 条'
        + (t.updatedAt ? ' · ' + esc(t.updatedAt) : '') + '</span></div>'
        + '<div class="sjda-tplmeta">' + psTxt + '</div>'
        + '<div class="sjda-tplops">'
        + '<button class="sjda-mini" data-sjda-tpluse="' + esc(t.name) + '">套用到本聊天</button>'
        + '<button class="sjda-mini" data-sjda-tplreplace="' + esc(t.name) + '" title="把本聊天当前的设定整体写回这套模板（名称与用户绑定不变）">用本聊天替换</button>'
        + '<button class="sjda-mini sjda-mini-ai" data-sjda-tpldiff="' + esc(t.name) + '" title="对比本聊天与该模板，按需勾选增量回写（不删除模板既有条目）">增量同步…</button>'
        + '<button class="sjda-mini" ' + bindAttr + '>' + esc(bindTxt) + '</button>'
        + '<button class="sjda-mini" data-sjda-tpldef="' + esc(t.name) + '">' + (isDef ? '取消默认' : '设为新聊天默认') + '</button>'
        + '<button class="sjda-mini" data-sjda-tplren="' + esc(t.name) + '">改名</button>'
        + '<button class="sjda-mini sjda-mini-danger" data-sjda-tpldel="' + esc(t.name) + '">删除</button>'
        + '</div></div>';
    }).join('');
    /* 条目模板行（v2.2）：不显示"用户/默认"，因为它两样都不参与 —— 少两行比多两行好读。 */
    const irows = (ri.lib.list || []).map((t) => {
      if (t.schema !== 2) {
        return '<div class="sjda-tplrow sjda-tplold">'
          + '<div class="sjda-tplhead"><span class="sjda-tplname">' + esc(t.name) + '</span>'
          + '<span class="sjda-tplmeta">旧格式 · 不可修改</span></div>'
          + '<div class="sjda-tplops">'
          + '<button class="sjda-mini" data-sjda-itploldexp="' + esc(t.name) + '">导出</button>'
          + '<button class="sjda-mini sjda-mini-danger" data-sjda-itpldel="' + esc(t.name) + '">删除</button>'
          + '</div></div>';
      }
      const cats = ((t.base && t.base.cats) || []).map((c) => String(c.name || '').trim()).filter(Boolean);
      const catTxt = cats.length ? (cats.slice(0, 3).join('、') + (cats.length > 3 ? '…' : '')) : '';
      return '<div class="sjda-tplrow">'
        + '<div class="sjda-tplhead"><span class="sjda-tplname">' + esc(t.name) + '</span>'
        + '<span class="sjda-tplmeta">' + countItems(t.base) + ' 条'
        + (catTxt ? ' · ' + esc(catTxt) : '')
        + (t.updatedAt ? ' · ' + esc(t.updatedAt) : '') + '</span></div>'
        + '<div class="sjda-tplops">'
        + '<button class="sjda-mini" data-sjda-itpluse="' + esc(t.name) + '">导入…</button>'
        + '<button class="sjda-mini" data-sjda-itplren="' + esc(t.name) + '">改名</button>'
        + '<button class="sjda-mini sjda-mini-danger" data-sjda-itpldel="' + esc(t.name) + '">删除</button>'
        + '</div></div>';
    }).join('');
    const itplBlock = ri.unavailable
      ? '<div class="sjda-sheetnote">全局存储不可用，条目模板读不出来。</div>'
      : ('<div class="sjda-tplgroup">条目模板<span>片段 · 手动导入 · 只合并不覆盖</span></div>'
        + '<div class="sjda-tplbtns"><button class="sjda-btn" data-sjda-itplnew="1">从本聊天挑条目…</button></div>'
        + (irows || '<div class="sjda-sheetnote">还没有条目模板。用上面的按钮挑几条打包，之后可以在任何聊天里挑着导入。</div>'));
    openSheet({
      title: '设定模板',
      body: '<div>模板存在 <b>ST 全局</b>，分两种：</div>'
        + '<div><b>基础模板</b> = 整套设定。绑到某个<b>用户</b>后，<b>新聊天</b>自动带入（先看绑定、再看默认）；'
        + '套用时<b>整体替换</b>（套前自动存快照，可换回）。带入的永远是<b>副本</b> —— 本聊天里怎么改，都<b>不会</b>回写模板。</div>'
        + '<div><b>条目模板</b> = 若干条目的片段。<b>只合并、不覆盖</b>：同分类已有同名条目会跳过并报数，分类不存在就新建。'
        + '不绑用户、不参与自动带入。</div>'
        + '<div class="sjda-sheetnote">本聊天当前：' + ((base.cats || []).length) + ' 个分类 · ' + countItems(base) + ' 条'
        + ' ｜ 当前用户：' + (personaHas(who) ? esc(who.name || '（无名）') + (who.avatar ? '' : '（仅名字）') : '取不到')
        + ' ｜ 存储通道：' + esc(r.kind) + '</div>'
        + '<div class="sjda-tplgroup">基础模板<span>整套设定 · 绑用户 · 新聊天自动带入</span></div>'
        + '<div class="sjda-tplbtns">'
        + '<button class="sjda-btn sjda-btn-primary" data-sjda-tplsave="1">存为基础模板…</button>'
        + '<button class="sjda-btn" data-sjda-tplnew="1" title="只把勾中的条目存成基础模板（套用时仍是整体替换）">挑条目存…</button>'
        + '<button class="sjda-btn" data-sjda-tplskip="1">' + (tplSkipped() ? '恢复自动套用' : '本聊天别再自动套用') + '</button>'
        + '</div>'
        + (rows || '<div class="sjda-sheetnote">还没有基础模板。先在某个聊天里写好整套设定（或导入一份 .json），再点上面的按钮。</div>')
        + itplBlock,
      foot: '<button class="sjda-btn sjda-btn-close" data-sjda-sheetclose="1">关闭</button>',
    });
  }

  function tplStoreCurrent() {
    const w = hostWin();
    const base = readBase();
    /* v6.5.0：只有玩家条目也允许存为模板（仅玩家模板） */
    if (!countItems(base) && !playerOf(base)) { toast('warning', '本聊天还没有设定，没什么可存的。'); return; }
    const r = tplLoadLib();
    if (r.unavailable) { toast('error', '当前 ST 版本不支持全局存储，无法保存模板。'); return; }
    const guess = '模板 ' + tplNow();
    openPromptSheet({
      title: '存为模板',
      label: '模板名称',
      value: guess,
      okText: '保存',
      onOk: (name) => {
        const nm = String(name == null ? '' : name).trim();
        if (!nm) return '名称不能为空。';
        return () => {
          const w = hostWin();
          const r2 = tplLoadLib();
          if (r2.unavailable) { toast('error', '当前 ST 版本不支持全局存储，无法保存模板。'); return; }
          const lib = r2.lib;
          const base2 = readBase();
          const hit = tplFind(lib, nm);
          if (hit && w.confirm && !w.confirm('已有同名模板「' + nm + '」（' + countItems(hit.base) + ' 条）。用本聊天当前设定覆盖它？')) return;
          tplUpsert(lib, nm, base2, tplNow(), readCatsCfg());
          /* v2.1：**当前用户还没绑任何模板时**顺手绑上。
           * 为什么不问一句：这一步几乎总是用户想要的（他刚在这套设定里写完了自己的人设），
           * 多问一次就是一次打断。已经有绑定则绝不改 —— 覆盖绑定比不绑更糟。 */
          let autoBind = '';
          const who = curPersona();
          if (personaHas(who) && !tplForPersona(lib, who)) {
            const br = tplBind(lib, nm, who);
            if (br.ok) autoBind = ' 已顺带绑定到当前用户「' + (who.name || '无名') + '」（可在上面解除）。';
          }
          if (!tplSaveLib(lib)) { toast('error', '保存模板失败（全局存储写入被拒绝）。'); return; }
          toast('success', '已存为模板《' + nm + '》' + (hit ? '（覆盖了旧的）' : '') + '。' + autoBind);
          doTemplates();
        };
      },
    });
  }
  function tplUse(name) {
    const w = hostWin();
    const r = tplLoadLib();
    const t = tplFind(r.lib, name);
    if (!t) { toast('warning', '找不到这个模板。'); return; }
    if (t.schema !== 2) { toast('warning', '这是旧格式模板（只读，不可套用）。请用「模板备份」导出，再用桌面编辑器迁移成版本 2。'); return; }
    const cur = countItems(readBase());
    if (w.confirm && !w.confirm('把模板《' + name + '》（' + countItems(t.base) + ' 条）套用到本聊天？\n'
      + (cur ? '本聊天当前的 ' + cur + ' 条设定会被整体替换（模板本身不受影响）。\n'
        + '当前的设定会先存一份到「最近删除」，之后可以整体换回来。\n' : '')
      + '模板不会被改动。')) return;
    UI.catId = null; UI.itemId = null; UI.mode = 'read';
    const snapped = pushSnapshot('套用模板《' + name + '》前的设定');   // ← 必须在 writeBase 之前
    writeBase(JSON.parse(JSON.stringify(t.base)));    // 又一处深拷贝：套用 = 复制一份
    writeCatsCfg({ v: 1, cats: t.cats || {} });
    applyCatsRuntime();
    const who = curPersona();
    tplUsedWrite({ name: name, persona: who.name, avatar: who.avatar });   // 记下来，提示条才不会一直催
    inject(); closeSheet(); rerender();
    toast('success', '已套用模板《' + name + '》。之后在本聊天的修改不会影响模板。'
      + (snapped ? '原来的设定已存进「最近删除」，可以换回来。' : ''));
  }
  /* 用本聊天当前的设定整体替换模板内容（v2.4）。
   * 只换 base 与时间戳：**名称与 persona 绑定都保留** —— 换内容不该顺手把"这套是给谁用的"弄丢。
   * 这是模板侧唯一的"覆盖写入"，没有撤销；所以确认框把后果写全。 */
  function tplReplaceFromChat(name) {
    const w = hostWin();
    const r = tplLoadLib();
    const t = tplFind(r.lib, name);
    if (!t) { toast('warning', '找不到这个模板。'); return; }
    if (t.schema !== 2) { toast('warning', '旧格式模板只读（不可修改）；请用桌面编辑器迁移。'); return; }
    const base = readBase();
    const n = countItems(base);
    if (!n && !playerOf(base)) { toast('warning', '本聊天还没有设定，不能用空的去替换模板。'); return; }
    if (w.confirm && !w.confirm('把《' + name + '》的内容整体替换为本聊天当前的 ' + n + ' 条设定？\n'
      + '模板名称与它绑定的用户不变；本聊天不受影响。\n'
      + '⚠️ 模板里原来的 ' + countItems(t.base) + ' 条内容会被覆盖，且无法撤销。')) return;
    tplUpsert(r.lib, name, base, tplNow(), readCatsCfg());
    if (!tplSaveLib(r.lib)) { toast('error', '保存失败（全局存储写入被拒绝）。'); return; }
    toast('success', '已用本聊天替换《' + name + '》的内容（' + n + ' 条；名称与绑定不变）。');
    doTemplates();
  }
  function tplToggleDefault(name) {
    const r = tplLoadLib();
    const tt = tplFind(r.lib, name);
    if (!tt) return;
    if (tt.schema !== 2) { toast('warning', '旧格式模板只读（不可设为默认）；请用桌面编辑器迁移。'); return; }
    r.lib.def = (r.lib.def === name) ? '' : name;
    if (!tplSaveLib(r.lib)) { toast('error', '保存失败（全局存储写入被拒绝）。'); return; }
    toast('success', r.lib.def
      ? '已把《' + name + '》设为新聊天默认模板（只对没绑定模板的用户生效）。'
      : '已取消默认模板（没绑定模板的用户，新聊天会回到空骨架）。');
    doTemplates();
  }
  function tplRename(name) {
    const r = tplLoadLib();
    const t = tplFind(r.lib, name);
    if (!t) return;
    if (t.schema !== 2) { toast('warning', '旧格式模板只读（不可改名）；请用桌面编辑器迁移。'); return; }
    openPromptSheet({
      title: '模板改名',
      label: '新名称',
      value: name,
      okText: '改名',
      onOk: (to) => {
        const nm = String(to == null ? '' : to).trim();
        if (!nm || nm === name) return () => {};
        if (tplFind(tplLoadLib().lib, nm)) return '已有同名模板「' + nm + '」。';
        return () => {
          const r2 = tplLoadLib();
          const t2 = tplFind(r2.lib, name);
          if (!t2) return;
          t2.name = nm;
          if (r2.lib.def === name) r2.lib.def = nm;
          if (!tplSaveLib(r2.lib)) { toast('error', '保存失败（全局存储写入被拒绝）。'); return; }
          toast('success', '模板已改名为《' + nm + '》。');
          doTemplates();
        };
      },
    });
  }
  function tplDelete(name) {
    const w = hostWin();
    const r = tplLoadLib();
    const t = tplFind(r.lib, name);
    if (!t) return;
    if (w.confirm && !w.confirm('删除模板《' + name + '》？\n（只删模板，不影响任何聊天的设定；'
      + '若它绑着某个用户，那个用户之后的新聊天会改用默认模板）')) return;
    tplRemove(r.lib, name);
    if (!tplSaveLib(r.lib)) { toast('error', '保存失败（全局存储写入被拒绝）。'); return; }
    toast('success', '已删除模板《' + name + '》。');
    doTemplates();
  }
  function tplToggleSkip() {
    const on = tplSkipped();
    tplSetSkip(!on);
    toast('success', on ? '本聊天已恢复「自动套用模板」。' : '本聊天不会再自动套用模板了。');
    doTemplates();
  }

  /* ---------- v6.15.0 模板库「增量 Diff 回写」（绝不删除模板既有条目） ---------- */
  function tplNormSticky(v) {
    if (v == null || v === '') return undefined;
    const n = Number(v);
    return isFinite(n) ? n : undefined;
  }
  function tplCtrlSig(it) {
    const tr = Array.isArray(it && it.trigger) ? it.trigger.map((x) => String(x || '').trim()).filter(Boolean) : [];
    const st = tplNormSticky(it && it.sticky);
    return JSON.stringify({
      trigger: tr,
      sticky: st === undefined ? null : st,
      follow: !!(it && it.follow),
      lock: !!(it && it.lock),
      orgLock: !!(it && it.orgLock),
      on: !(it && it.on === false),
    });
  }
  function tplSecretsSemSig(base, it) {
    const list = normSecrets(it && it.secrets, it && it.id);
    if (!list.length) return '';
    return list.map((s) => {
      const kKeys = (s.knowIds || []).map((kid) => tplEndSemKey(base, kid) || String(kid)).filter(Boolean).sort();
      return normSecretTextKey(s.text) + ':' + kKeys.join(',') + ':' + String(s.knowNote || '').trim();
    }).sort().join('\u0004');
  }
  function tplFieldsOnlySig(it) {
    const f = (it && it.fields) || {};
    return Object.keys(f).sort().map((k) => k + '=' + String(f[k] == null ? '' : f[k])).join('\u0001');
  }
  function tplItemDiffSummary(chatBase, chatIt, tplBase, tplIt) {
    const diffs = [];
    const cf = (chatIt && chatIt.fields) || {};
    const tf = (tplIt && tplIt.fields) || {};
    const keys = Array.from(new Set(Object.keys(cf).concat(Object.keys(tf))));
    const fChanged = keys.filter((k) => String(cf[k] == null ? '' : cf[k]) !== String(tf[k] == null ? '' : tf[k]));
    if (fChanged.length) diffs.push('字段变化：' + fChanged.slice(0, 4).join('、') + (fChanged.length > 4 ? '等' : ''));
    const ctr = (a, b) => JSON.stringify((a || []).map((x) => String(x || '').trim()).filter(Boolean)) !== JSON.stringify((b || []).map((x) => String(x || '').trim()).filter(Boolean));
    if (ctr(chatIt.trigger, tplIt.trigger)) diffs.push('触发词变化');
    if (tplNormSticky(chatIt.sticky) !== tplNormSticky(tplIt.sticky)) diffs.push('粘性变化');
    if (!!(chatIt.on === false) !== !!(tplIt.on === false)) diffs.push('启停状态变化');
    if (!!chatIt.follow !== !!tplIt.follow) diffs.push('跟随变化');
    if (!!chatIt.lock !== !!tplIt.lock) diffs.push('锁定变化');
    if (!!chatIt.orgLock !== !!tplIt.orgLock) diffs.push('禁整变化');
    if (tplSecretsSemSig(chatBase, chatIt) !== tplSecretsSemSig(tplBase, tplIt)) diffs.push('秘密变化');
    if (isPlayerItem(chatIt) && JSON.stringify(normPlayerExt(chatIt.playerExt)) !== JSON.stringify(normPlayerExt(tplIt.playerExt))) {
      diffs.push('玩家状态变化');
    }
    return diffs.join('；') || '内容有差异';
  }
  function tplItemSemChanged(chatBase, chatIt, tplBase, tplIt) {
    if (tplFieldsOnlySig(chatIt) !== tplFieldsOnlySig(tplIt)) return true;
    if (tplCtrlSig(chatIt) !== tplCtrlSig(tplIt)) return true;
    if (tplSecretsSemSig(chatBase, chatIt) !== tplSecretsSemSig(tplBase, tplIt)) return true;
    if (isPlayerItem(chatIt) && JSON.stringify(normPlayerExt(chatIt.playerExt)) !== JSON.stringify(normPlayerExt(tplIt.playerExt))) return true;
    return false;
  }
  function tplEndSemKey(base, id) {
    const loc = findItemById(base, id);
    if (!loc || !loc.item) return '';
    if (isPlayerItem(loc.item)) return 'player';
    return itemMatchKey(base, loc.cat, loc.item);
  }
  function tplRelSemSig(base, relItem) {
    const r = relItem && relItem.rel;
    if (!r) return '';
    const ka = tplEndSemKey(base, r.a);
    const kb = tplEndSemKey(base, r.b);
    if (!ka || !kb) return '';
    const k = String(r.kind || '');
    const ab = String(r.ab || '').trim();
    const ba = String(r.ba || '').trim();
    const fwd = [k, ka, kb, ab, ba].join('\u0001');
    if (k === 'role' || k === 'orgrel') {
      const rev = [k, kb, ka, ba, ab].join('\u0001');
      return fwd <= rev ? fwd : rev;
    }
    return fwd;
  }
  function diffBaseToTemplate(chatBase, tplBase) {
    const cb = chatBase || { cats: [] };
    const tb = tplBase || { cats: [] };
    const tplByKey = {};
    for (const c of (tb.cats || [])) {
      if (!c || c.name === REL_CAT_NAME) continue;
      for (const it of (c.items || [])) {
        if (!it || it.rel) continue;
        tplByKey[itemMatchKey(tb, c.name, it)] = { cat: c.name, item: it };
      }
    }
    const addedItems = [];
    const changedItems = [];
    for (const c of (cb.cats || [])) {
      if (!c || c.name === REL_CAT_NAME) continue;
      for (const it of (c.items || [])) {
        if (!it || it.rel) continue;
        const key = itemMatchKey(cb, c.name, it);
        const hit = tplByKey[key];
        if (!hit) {
          addedItems.push({ id: it.id, cat: c.name, sub: String(it.sub || ''), title: String(it.title || ''), key, item: it });
        } else if (tplItemSemChanged(cb, it, tb, hit.item)) {
          changedItems.push({
            id: it.id,
            tplId: hit.item.id,
            cat: c.name,
            sub: String(it.sub || ''),
            title: String(it.title || ''),
            key,
            diffSummary: tplItemDiffSummary(cb, it, tb, hit.item),
            item: it,
          });
        }
      }
    }
    const tplRelSigs = new Set();
    const trc = relCatOf(tb);
    for (const r of ((trc && trc.items) || [])) {
      if (!r || !r.rel || !isItemOn(r)) continue;
      const sig = tplRelSemSig(tb, r);
      if (sig) tplRelSigs.add(sig);
    }
    const addedRels = [];
    const crc = relCatOf(cb);
    for (const r of ((crc && crc.items) || [])) {
      if (!r || !r.rel || !isItemOn(r)) continue;
      const sig = tplRelSemSig(cb, r);
      if (!sig || tplRelSigs.has(sig)) continue;
      const la = findItemById(cb, r.rel.a);
      const lb = findItemById(cb, r.rel.b);
      const label = ((la && la.item && la.item.title) || '?')
        + ' —[' + ((REL_DEFS[r.rel.kind] && REL_DEFS[r.rel.kind].label) || r.rel.kind)
        + (r.rel.ab ? ':' + r.rel.ab : '') + ']→ '
        + ((lb && lb.item && lb.item.title) || '?');
      addedRels.push({
        sig,
        kind: String(r.rel.kind || ''),
        aKey: tplEndSemKey(cb, r.rel.a),
        bKey: tplEndSemKey(cb, r.rel.b),
        ab: String(r.rel.ab || ''),
        ba: String(r.rel.ba || ''),
        label,
        edge: r,
      });
    }
    return { addedItems, changedItems, addedRels, total: addedItems.length + changedItems.length + addedRels.length };
  }

  function applyTemplateIncrementalSync(tplName, sel) {
    const r = tplLoadLib();
    if (r.unavailable) return { ok: false, error: '全局存储不可用' };
    const t = tplFind(r.lib, tplName);
    if (!t || t.schema !== 2) return { ok: false, error: '找不到 v2 基础模板：' + tplName };
    const chatBase = readBase();
    const diff = diffBaseToTemplate(chatBase, t.base);
    const addSet = new Set((sel && Array.isArray(sel.addIds)) ? sel.addIds : []);
    const updSet = new Set((sel && Array.isArray(sel.updIds)) ? sel.updIds : []);
    const relSet = new Set((sel && Array.isArray(sel.relSigs)) ? sel.relSigs : []);
    const next = JSON.parse(JSON.stringify(t.base || emptyBase()));

    const findOrCreateCat = (catName) => {
      let c = (next.cats || []).find((x) => x.name === catName);
      if (!c) { c = { id: newId(), name: catName, items: [] }; next.cats.push(c); }
      return c;
    };
    const buildIdByTitle = (b) => {
      const m = {};
      for (const c of (b.cats || [])) {
        if (!c || c.name === REL_CAT_NAME) continue;
        for (const it of (c.items || [])) {
          if (!it || it.rel) continue;
          const t0 = String(it.title || '').trim();
          if (t0 && !m[t0]) m[t0] = it.id;
        }
      }
      return m;
    };
    const buildIdBySemKey = (b) => {
      const m = {};
      for (const c of (b.cats || [])) {
        if (!c || c.name === REL_CAT_NAME) continue;
        for (const it of (c.items || [])) {
          if (!it || it.rel) continue;
          m[itemMatchKey(b, c.name, it)] = it.id;
          if (isPlayerItem(it)) m.player = it.id;
        }
      }
      return m;
    };
    const remapSecretsToTarget = (srcSecrets, targetItemId, srcBase, dstBase) => {
      if (!Array.isArray(srcSecrets) || !srcSecrets.length) return [];
      const dstByTitle = buildIdByTitle(dstBase);
      const dstByKey = buildIdBySemKey(dstBase);
      const mappedList = srcSecrets.map((s) => {
        const knowIds = [];
        for (const kid of (s.knowIds || [])) {
          const sl = findItemById(srcBase, kid);
          if (!sl || !sl.item) continue;
          const sk = isPlayerItem(sl.item) ? 'player' : itemMatchKey(srcBase, sl.cat, sl.item);
          const mapped = dstByKey[sk] || dstByTitle[String(sl.item.title || '').trim()];
          if (mapped && mapped !== targetItemId && knowIds.indexOf(mapped) < 0) knowIds.push(mapped);
        }
        return Object.assign({}, s, { id: s.id || newId(), knowIds });
      }).filter((x) => String(x.text || '').trim());
      return normSecrets(mappedList, targetItemId);
    };

    const geoAdded = [];
    let added = 0, updated = 0;
    const chatToNewId = {};

    /* 1. 新增条目（生成新 ID；地理条目待本批全部加入后补齐 parent） */
    for (const a of diff.addedItems) {
      if (!addSet.has(a.id)) continue;
      const cloned = JSON.parse(JSON.stringify(a.item));
      const freshId = newId();
      cloned.id = freshId;
      chatToNewId[a.id] = freshId;
      if (a.cat === '地理环境') {
        geoAdded.push({ cloned, origParent: String(a.item.parent || '') });
        cloned.parent = '';
      }
      findOrCreateCat(a.cat).items.push(cloned);
      added++;
    }
    /* 补齐新增地理条目 parent */
    const dstGeoByTitle = {};
    const dstGeoByKey = {};
    const dstGeoCat = (next.cats || []).find((x) => x.name === '地理环境');
    for (const g of ((dstGeoCat && dstGeoCat.items) || [])) {
      if (!g || g.rel) continue;
      dstGeoByTitle[String(g.title || '').trim()] = g.id;
      dstGeoByKey[itemMatchKey(next, '地理环境', g)] = g.id;
    }
    for (const ga of geoAdded) {
      if (!ga.origParent) continue;
      if (chatToNewId[ga.origParent]) { ga.cloned.parent = chatToNewId[ga.origParent]; continue; }
      const pl = findItemById(chatBase, ga.origParent);
      if (pl && pl.item) {
        const pKey = itemMatchKey(chatBase, '地理环境', pl.item);
        ga.cloned.parent = dstGeoByKey[pKey] || dstGeoByTitle[String(pl.item.title || '').trim()] || '';
      }
    }

    /* 2. 更新已有条目（保留模板原 id，不断开模板既有关系边） */
    const updatedPairs = [];
    for (const u of diff.changedItems) {
      if (!updSet.has(u.id)) continue;
      const loc = findItemById(next, u.tplId);
      if (!loc || !loc.item) continue;
      loc.item.fields = JSON.parse(JSON.stringify(u.item.fields || {}));
      loc.item.trigger = Array.isArray(u.item.trigger) ? u.item.trigger.slice() : [];
      const ns = tplNormSticky(u.item.sticky);
      if (ns === undefined) delete loc.item.sticky;
      else loc.item.sticky = ns;
      loc.item.follow = !!u.item.follow;
      loc.item.lock = !!u.item.lock;
      loc.item.orgLock = !!u.item.orgLock;
      loc.item.on = !(u.item.on === false);
      if (isPlayerItem(u.item)) {
        loc.item.playerExt = normPlayerExt(u.item.playerExt);
      }
      updatedPairs.push({ src: u.item, dst: loc.item });
      updated++;
    }
    /* 在全部新增/更新条目就绪后再重映射 secrets[].knowIds */
    for (const a of diff.addedItems) {
      if (!addSet.has(a.id) || !chatToNewId[a.id]) continue;
      const loc = findItemById(next, chatToNewId[a.id]);
      if (loc && loc.item) {
        const mapped = remapSecretsToTarget(a.item.secrets, loc.item.id, chatBase, next);
        if (mapped.length) loc.item.secrets = mapped;
        else delete loc.item.secrets;
      }
    }
    for (const p of updatedPairs) {
      const mapped = remapSecretsToTarget(p.src.secrets, p.dst.id, chatBase, next);
      if (mapped.length) p.dst.secrets = mapped;
      else delete p.dst.secrets;
    }

    /* 3. 新增关系边（按语义键对齐两端 ID） */
    const dstSem = buildIdBySemKey(next);
    let relsAdded = 0, relsSkipped = 0;
    for (const rel of diff.addedRels) {
      if (!relSet.has(rel.sig)) continue;
      const aId = dstSem[rel.aKey];
      const bId = dstSem[rel.bKey];
      if (!aId || !bId || aId === bId) { relsSkipped++; continue; }
      const up = relUpsert(next, rel.kind, aId, bId, rel.ab, rel.ba);
      if (up && up.ok) relsAdded++;
      else relsSkipped++;
    }

    t.base = normBase(next);
    t.updatedAt = tplNow();
    if (!tplSaveLib(r.lib)) return { ok: false, error: '保存失败（全局存储写入被拒绝）。' };
    return { ok: true, added, updated, relsAdded, relsSkipped };
  }

  function openTplDiffSheet(tplName) {
    const r = tplLoadLib();
    if (r.unavailable) { toast('error', '全局存储不可用。'); return; }
    const t = tplFind(r.lib, tplName);
    if (!t || t.schema !== 2) { toast('warning', '找不到 v2 基础模板：' + tplName); return; }
    const diff = diffBaseToTemplate(readBase(), t.base);
    if (!diff.total) {
      openSheet({
        title: '增量同步模板 · ' + tplName,
        body: '<div class="sjda-relempty">当前聊天与模板《' + esc(tplName) + '》在新增条目、字段差异与新增关系上完全一致，无需回写。</div>',
        foot: '<button class="sjda-btn sjda-btn-primary" data-sjda-sheetclose="1">关闭</button>',
      });
      return;
    }
    const secHtml = (title, items, render) => !items.length ? ''
      : ('<div class="sjda-tpldiff-sec"><div class="sjda-tpldiff-h">' + esc(title) + '（' + items.length + '）</div>' + items.map(render).join('') + '</div>');
    const body = '<div class="sjda-sheetnote" style="margin-top:0">对比当前聊天 → 模板《<b>' + esc(tplName) + '</b>》。<b>绝不删除</b>模板中已有条目，保留模板名称、默认状态与用户绑定。</div>'
      + '<div class="sjda-itemrelacts" style="margin:6px 0">'
      + '<button class="sjda-mini" data-sjda-tpldiffsel="all">全选</button>'
      + '<button class="sjda-mini" data-sjda-tpldiffsel="none">清空</button>'
      + '</div>'
      + secHtml('当前聊天新增条目', diff.addedItems, (x) =>
        '<label class="sjda-tpldiff-row"><input type="checkbox" data-sjda-td-add="' + esc(x.id) + '" checked>'
        + '<span><b>' + esc(x.title || '（未命名）') + '</b> <span class="sjda-tplmeta">' + esc(x.cat + (x.sub ? '·' + x.sub : '')) + '</span></span></label>'
      )
      + secHtml('有变更的条目', diff.changedItems, (x) =>
        '<label class="sjda-tpldiff-row"><input type="checkbox" data-sjda-td-upd="' + esc(x.id) + '" checked>'
        + '<span><b>' + esc(x.title || '（未命名）') + '</b> <span class="sjda-tplmeta">' + esc(x.cat + (x.sub ? '·' + x.sub : '')) + '</span>'
        + '<div class="sjda-tpldiff-sub">' + esc(x.diffSummary) + '</div></span></label>'
      )
      + secHtml('新增关系边', diff.addedRels, (x) =>
        '<label class="sjda-tpldiff-row"><input type="checkbox" data-sjda-td-rel="' + esc(x.sig) + '" checked>'
        + '<span>' + esc(x.label) + '</span></label>'
      );
    openSheet({
      title: '增量同步模板 · ' + tplName,
      body,
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button>'
        + '<button class="sjda-btn sjda-btn-primary" data-sjda-tpldiffok="' + esc(tplName) + '">回写勾选项到模板</button>',
    });
  }
  function tplDiffToggleAll(on) {
    const sh = sheetEl();
    if (!sh || !sh.querySelectorAll) return;
    Array.from(sh.querySelectorAll('[data-sjda-td-add],[data-sjda-td-upd],[data-sjda-td-rel]')).forEach((el) => { el.checked = !!on; });
  }
  function tplDiffCommit(tplName) {
    const sh = sheetEl();
    if (!sh || !sh.querySelectorAll) return;
    const addIds = Array.from(sh.querySelectorAll('[data-sjda-td-add]')).filter((el) => el.checked).map((el) => el.getAttribute('data-sjda-td-add'));
    const updIds = Array.from(sh.querySelectorAll('[data-sjda-td-upd]')).filter((el) => el.checked).map((el) => el.getAttribute('data-sjda-td-upd'));
    const relSigs = Array.from(sh.querySelectorAll('[data-sjda-td-rel]')).filter((el) => el.checked).map((el) => el.getAttribute('data-sjda-td-rel'));
    if (!addIds.length && !updIds.length && !relSigs.length) {
      toast('warning', '请至少勾选一项要回写的变更。');
      return;
    }
    const res = applyTemplateIncrementalSync(tplName, { addIds, updIds, relSigs });
    if (!res.ok) { toast('error', res.error || '增量同步失败'); return; }
    toast('success', '已增量同步《' + tplName + '》：新增 ' + res.added + ' 条、更新 ' + res.updated + ' 条、新增关系 ' + res.relsAdded + ' 条'
      + (res.relsSkipped ? '（跳过 ' + res.relsSkipped + ' 条端点缺失关系）' : '') + '。');
    doTemplates();
  }

  /* ---------- 8.10.2 条目模板（v2.2）----------
   * 与**基础模板**的分工（写死在这里，免得两个概念越用越混）：
   *   基础模板 = 整套设定 · 绑用户 · 新聊天自动带入 · 套用时**整体替换**（有快照可换回）
   *   条目模板 = 若干条目的**片段** · 不绑用户 · 不参与自动带入 · 只**合并**进当前设定
   *
   * 为什么另开一个库（ITPL_KEY）而不是给模板加 kind 字段：
   *   ① 基础模板要绑 persona / 有 def，片段两样都不该有 —— 混在一条 list 里，
   *      "一个用户最多一套"的归一逻辑就得同时理解两种东西；
   *   ② 两者**同名不该互相干扰**（《云港》既是基础模板、又有一份同名片段，很正常）；
   *   ③ 旧库不用迁移，回滚 v2.1 也不会撞结构。
   *
   * 三条硬语义：
   *   ① **只合并不覆盖**：同分类同标题已存在 → 跳过并报数，绝不改动已有条目（用户拍板）；
   *   ② 分类按**名字**认：没有就新建，同名分类直接用现成的；
   *   ③ 进来时**换新 id**、并**丢掉 rel** —— 关系指向的 id 只在本设定内有意义，
   *      原样搬过去就是"对方已删除"的孤儿（宁可少一条关系，不留坏数据）。
   */
  const ITPL_KEY = 'sjda_itemtpls';
  const ITPL_VER = 1;

  function itplEmptyLib() { return { v: ITPL_VER, list: [] }; }
  function itplNormLib(o) {
    const src = (o && typeof o === 'object') ? o : {};
    const seen = new Set();
    const list = [];
    for (const t of (Array.isArray(src.list) ? src.list : [])) {
      if (!t || typeof t !== 'object') continue;
      const name = String(t.name == null ? '' : t.name).trim();
      if (!name || seen.has(name)) continue;
      const isV2 = !!(t.base && t.base.v === 2);
      if (isV2) {
        const base = normBase(t.base);
        if (!countItems(base)) continue;      // 0 条的片段没有意义，读的时候就不留
        seen.add(name);
        list.push({ name: name, schema: 2, base: base, updatedAt: String(t.updatedAt == null ? '' : t.updatedAt) });
      } else {
        seen.add(name);
        list.push({ name: name, base: t.base, updatedAt: String(t.updatedAt == null ? '' : t.updatedAt) });   // 旧格式：只读保留
      }
    }
    return { v: ITPL_VER, list: list };
  }
  function itplLoadLib() {
    const st = globalStore();
    if (!st) return { lib: itplEmptyLib(), unavailable: true, kind: '' };
    let raw = null;
    try { raw = st.get(ITPL_KEY); } catch (e) {}
    if (!raw) return { lib: itplEmptyLib(), unavailable: false, kind: st.kind };
    let o = null;
    try { o = JSON.parse(String(raw)); }
    catch (e) { warn('条目模板库不是合法 JSON，已按空库处理（不影响设定）：' + String((e && e.message) || e)); }
    return { lib: itplNormLib(o), unavailable: false, kind: st.kind };
  }
  function itplSaveLib(lib) {
    const st = globalStore();
    if (!st) return false;
    return st.set(ITPL_KEY, JSON.stringify(itplNormLib(lib)));
  }

  /* ---------- 模板备份（v2.8）：两个库整体导出 / 导入 ----------
   * 为什么需要它：模板存在 ST 全局存储里，换设备 / 重装 / 清理浏览器数据就没了；
   * 而"重做一个角色的整套世界观"成本很高。
   *
   * 格式刻意做成**和「导出设定」同一套便携格式**（中文键、关系按名字写）：
   *   ① 用户能看懂、能手改；② 备份文件里的每套模板，内容本身就是一个合法的设定文件，
   *   想单独用哪套，把它的「设定」原样粘到「导入设定」里也能用。
   * 不含心气：心气存本聊天元数据，不属于世界观底色（模板只装"世界是什么样"）。
   *
   * 绑定用户会一起导出（名字 + 头像文件名）。导进别的环境后名字对不上，
   * 到模板列表里点「改绑」即可 —— 这也是用户说的"导入后重新绑定人物就行"。 */
  /* 模板里的「设定」也要写成便携格式（这样每套模板单独拿去「导入设定」也能用）。
   * 为什么不复用 exportText：它在 test-drift 的 SHARED 名单里、必须与桌面端逐字相同，
   * 给它加参数会牵动那条守卫；而这里只需要"结构相同、但更窄"的一套映射，单独写清楚更安全。 */
  function tplPortableOf(base) {
    const p = portableOfBase(normBase(JSON.parse(JSON.stringify(base || {}))));
    const out = { 版本: 2, 分类: p.分类, 关系: p.关系 };
    if (p.玩家) out.玩家 = p.玩家;      // v5.0.0：玩家随基础模板保存 / 复用
    return out;
  }
  /* 旧版（版本 1）便携格式 → 内部 v1 结构（旧模板只读保留 / 导出用） */
  function legacyBaseFromPortable(p) {
    const cats = [];
    for (const c of (Array.isArray(p && p.分类) ? p.分类 : [])) {
      const name = String((c && (c.名称 != null ? c.名称 : c.name)) || '').trim();
      if (!name) continue;
      const items = [];
      for (const it of (Array.isArray(c && c.条目) ? c.条目 : [])) {
        const title = String((it && (it.标题 != null ? it.标题 : it.title)) || '');
        const body = String((it && (it.内容 != null ? it.内容 : it.body)) || '');
        if (!title && !body) continue;
        const o = { id: newId(), title: title, body: body };
        if (it.停用 === true) o.on = false;
        if (it.触发词 != null) { const tr = normTriggerList(it.触发词); if (tr.length) o.trigger = tr; }
        if (it.粘性 != null && it.粘性 !== '') { const st = Math.floor(Number(it.粘性)); if (Number.isFinite(st) && st >= 0) o.sticky = Math.min(st, 9); }
        if (it.跟随 === true) o.follow = true;
        items.push(o);
      }
      cats.push({ id: newId(), name: name, items: items });
    }
    return { v: 1, cats: cats };
  }
  /* 导出单个旧模板（版本 1 便携格式）。
   * v4.0.10（用户反馈「旧模板只能复制？超过字数怎么办？必须能直接导出」）：
   *   点「导出」直接触发下载 .json 文件（长内容不受剪贴板 / 文本框限制）；
   *   同时保留浮层：显示字节数 + 全文，提供「保存为文件」「复制全文」「关闭」——
   *   个别 WebView 拦截下载时仍可重试保存或复制全文（textarea 全文不截断）。 */
  function tplOldExport(lib, name) {
    const t = tplFind(lib, name);
    if (!t) return;
    const text = exportTextLegacy(t.base);
    const safe = String(name == null ? '' : name).replace(/[\\/:*?"<>|\r\n\t]+/g, '_').trim().slice(0, 40) || '模板';
    const fname = '世界基底-自动-旧模板-' + safe + '-v1-' + stamp() + '.json';
    sheetSaveName = fname;
    const ok = saveTextFile(fname, text);
    toast(ok ? 'success' : 'warning', ok
      ? ('已触发下载：' + fname)
      : '浏览器没有触发下载 —— 请点「保存为文件」重试，或「复制全文」');
    openSheet({
      title: '导出旧模板（版本 1）',
      body: '<div class="sjda-sheetnote">旧格式模板的原始数据（版本 1，' + byteLen(text) + ' 字节，<b>' + esc(name) + '</b>）。'
        + (ok ? '已直接触发下载：<b>' + esc(fname) + '</b>；若浏览器没有弹出保存框，点下面「保存为文件」再试一次。'
              : '<span class="sjda-sheetbad">浏览器没有触发下载</span> —— 点下面「保存为文件」重试，或「复制全文」另存。')
        + '请用<b>桌面编辑器</b>迁移成版本 2 后再导入。</div>'
        + '<textarea class="sjda-sheetarea" data-sjda-exporttext="1" readonly>' + esc(text) + '</textarea>',
      foot: '<button class="sjda-btn" data-sjda-sheetcopy="1">复制全文</button>'
        + '<button class="sjda-btn sjda-btn-primary" data-sjda-sheetsave="1" title="部分设备不允许下载；失败就用复制全文">保存为文件</button>'
        + '<button class="sjda-btn" data-sjda-sheetclose="1">关闭</button>',
    });
  }
  function _OLD_TPL_PORTABLE_ANCHOR() {
    return {
      版本: 1,
      分类: (base.cats || []).map((c) => ({
        名称: c.name,
        条目: (c.items || []).map((it) => {
          const o = { 标题: it.title, 内容: it.body };
          if (it.on === false) o.停用 = true;
          if (Array.isArray(it.trigger) && it.trigger.length) o.触发词 = it.trigger.slice();
          if (it.sticky != null && it.sticky !== '') o.粘性 = it.sticky;
          if (it.follow === true) o.跟随 = true;
          if (it.rel) {
            const A = findItemById(base, it.rel.a), B = findItemById(base, it.rel.b);
            const na = A ? String(A.item.title || '').trim() : '';
            const nb = B ? String(B.item.title || '').trim() : '';
            if (na && nb) {
              o.关系 = { 甲: na, 甲分类: A.cat, 乙: nb, 乙分类: B.cat,
                甲称: String(it.rel.ab || ''), 乙称: String(it.rel.ba || '') };
            }
          }
          return o;
        }),
      })),
    };
  }

  const TPL_BK_FMT = '世界基底-自动-模板备份';
  /* only = 选中的键集合（'t:0' / 'i:1'）；不传 = 全部。
   * v2.10.0：支持「只导出单个/几套」—— 想把某一套给别人时，不必把整个库都带走。 */
  function tplBackupObj(only) {
    const t = tplLoadLib();
    const i = itplLoadLib();
    const one = (x, withPersona) => {
      const o = { 名称: x.name, 设定: tplPortableOf(x.base) };
      if (withPersona && x.persona) o.绑定用户 = { 名字: x.persona.name, 头像: x.persona.avatar };
      if (withPersona && x.cats && typeof x.cats === 'object' && Object.keys(x.cats).length) o.分类配置 = x.cats;
      o.更新时间 = x.updatedAt || '';
      return o;
    };
    const keep = (key) => (!only || only.has(key));
    const isV2 = (x) => !!(x && x.schema === 2);
    const oldOne = (x, kind) => ({ 类别: kind, 名称: x.name, 原对象: x.base, 更新时间: x.updatedAt || '' });
    const tl = (((t.lib && t.lib.list) || []));
    const il = (((i.lib && i.lib.list) || []));
    const pickT = tl.map((x, k) => ({ x: x, k: 't:' + k })).filter((r) => keep(r.k));
    const pickI = il.map((x, k) => ({ x: x, k: 'i:' + k })).filter((r) => keep(r.k));
    return {
      格式: TPL_BK_FMT,
      版本: 2,
      导出时间: stamp(),
      默认模板: keep('def') ? ((t.lib && t.lib.def) || '') : '',
      基础模板: pickT.filter((r) => isV2(r.x)).map((r) => one(r.x, true)),
      条目模板: pickI.filter((r) => isV2(r.x)).map((r) => one(r.x, false)),
      旧模板备份: pickT.filter((r) => !isV2(r.x)).map((r) => oldOne(r.x, '基础模板'))
        .concat(pickI.filter((r) => !isV2(r.x)).map((r) => oldOne(r.x, '条目模板'))),
    };
  }
  function tplBackupText(only) { return JSON.stringify(tplBackupObj(only), null, 2); }

  /* 解析备份文本。**只解析、不落盘** —— 先让用户看到"会导入什么"再决定。 */
  function tplBackupParse(text) {
    const src = String(text == null ? '' : text).trim();
    if (!src) return { ok: false, error: '内容为空。请粘贴模板备份的 JSON，或点「选择 .json 文件」。' };
    let raw = null;
    try { raw = JSON.parse(src); }
    catch (e) {
      return { ok: false, error: '不是合法的 JSON：' + String((e && e.message) || e) + '\n（常见原因：粘贴被截断、或混进了说明文字）' };
    }
    if (!raw || typeof raw !== 'object') return { ok: false, error: '顶层不是对象。' };
    if (raw.格式 !== TPL_BK_FMT && !Array.isArray(raw.基础模板) && !Array.isArray(raw.条目模板)) {
      return { ok: false, error: '这不像模板备份 —— 里面既没有「基础模板」也没有「条目模板」。\n（如果你拿的是某个聊天的设定导出，请到「当前设定 → 导入」里用）' };
    }
    const ver = (raw.版本 != null) ? Number(raw.版本) : 1;
    const pick = (arr, withPersona) => {
      const list = [], bad = [];
      for (const x of (Array.isArray(arr) ? arr : [])) {
        const nm = String((x && (x.名称 != null ? x.名称 : x.name)) || '').trim();
        if (!nm) continue;
        const set = (x && x.设定 != null) ? x.设定 : (x && x.base);
        let obj = set;
        if (typeof obj === 'string') { try { obj = JSON.parse(obj); } catch (e) { obj = null; } }
        if (!obj || typeof obj !== 'object') { bad.push(nm); continue; }
        const catsRaw = withPersona && x ? (x.分类配置 || x.cats || null) : null;
        const catsMap = (catsRaw && typeof catsRaw === 'object' && !Array.isArray(catsRaw)) ? normCatsMapE(catsRaw) : {};
        if (ver === 2) {
          /* 版本 2：内层「设定」可以没有 版本 键（桌面编辑器产物），补上再走同一套校验。 */
          const wrapped = (obj.版本 === 2 || obj.v === 2) ? obj : Object.assign({ 版本: 2 }, obj);
          const r = parseImportEx(JSON.stringify(wrapped));
          if (!r.ok) { bad.push(nm); continue; }
          const rec = {
            name: nm, schema: 2, base: r.base,
            updatedAt: String((x && (x.更新时间 || x.updatedAt)) || ''),
            persona: withPersona ? tplNormPersona(x && (x.绑定用户 || x.persona)) : null,
          };
          if (withPersona && Object.keys(catsMap).length) rec.cats = catsMap;
          list.push(rec);
        } else {
          /* 版本 1 / 无版本：旧格式模板原样收成只读（不自动迁移） */
          const base = (obj.v === 1 && Array.isArray(obj.cats)) ? obj : legacyBaseFromPortable(obj);
          list.push({
            name: nm, base: base,
            updatedAt: String((x && (x.更新时间 || x.updatedAt)) || ''),
            persona: withPersona ? tplNormPersona(x && (x.绑定用户 || x.persona)) : null,
          });
        }
      }
      return { list: list, bad: bad };
    };
    const old = [];
    for (const x of (Array.isArray(raw.旧模板备份) ? raw.旧模板备份 : [])) {
      const nm = String((x && x.名称) || '').trim();
      const base = x && x.原对象;
      if (!nm || !base || typeof base !== 'object') continue;
      old.push({ kind: String((x && x.类别) || '基础模板'), name: nm, base: base, updatedAt: String((x && x.更新时间) || '') });
    }
    return {
      ok: true,
      def: String(raw.默认模板 || ''),
      t: pick(raw.基础模板, true),
      i: pick(raw.条目模板, false),
      old: old,
    };
  }

  /* 落到两个库。mode 三选一（v2.10.0）：
   *   'skip'      = 合并·跳过同名（默认；绝不覆盖你现有的）
   *   'overwrite' = 合并·覆盖同名（一对一替换：备份里有的，同名那份用备份的盖掉）
   *   'replace'   = 替换全部（先清空两个库再导入）
   * 为什么把 'replace' 布尔改成字符串：原来的 true/false 只有两态，
   * 而"覆盖同名"既不是跳过也不是清空 —— 三态必须用枚举，布尔塞不下。 */
  function tplBackupApply(p, mode) {
    const replace = (mode === 'replace');
    const over = (mode === 'overwrite');
    const t = tplLoadLib();
    const i = itplLoadLib();
    if (t.unavailable || i.unavailable) {
      return { ok: false, error: '全局存储不可用 —— 模板存不进去（聊天里的设定不受影响）。' };
    }
    const libT = replace ? tplEmptyLib() : t.lib;
    const libI = replace ? itplEmptyLib() : i.lib;
    let addT = 0, skipT = 0, addI = 0, skipI = 0, bound = 0;
    /* 覆盖同名时把"跳过"改成"就地替换"；条目模板同理。替换后仍保留备份里的绑定用户。 */
    const putT = (x) => {
      const hit = tplFind(libT, x.name);
      const rec = Object.assign({ name: x.name, schema: 2, base: x.base, updatedAt: x.updatedAt },
        x.persona ? { persona: x.persona } : {},
        (x.cats && typeof x.cats === 'object' && Object.keys(x.cats).length) ? { cats: x.cats } : {});
      if (hit) {
        if (over) {
          const at = libT.list.indexOf(hit);
          libT.list[at] = rec;
          if (x.persona) bound++;
          return 'over';
        }
        return 'skip';
      }
      libT.list.push(rec);
      if (x.persona) bound++;
      return 'add';
    };
    const putI = (x) => {
      const hit = tplFind(libI, x.name);
      const rec = { name: x.name, schema: 2, base: x.base, updatedAt: x.updatedAt };
      if (hit) {
        if (over) {
          const at = libI.list.indexOf(hit);
          libI.list[at] = rec;
          return 'over';
        }
        return 'skip';
      }
      libI.list.push(rec);
      return 'add';
    };
    let overT = 0, overI = 0;
    for (const x of (p.t.list || [])) {
      const r = putT(x);
      if (r === 'add') addT++; else if (r === 'skip') skipT++; else overT++;
    }
    for (const x of (p.i.list || [])) {
      const r = putI(x);
      if (r === 'add') addI++; else if (r === 'skip') skipI++; else overI++;
    }
    /* 旧模板备份（只读保留）：同名按 skip / overwrite 规则；不进绑定。 */
    let addOld = 0;
    for (const o of (p.old || [])) {
      if (!o || !o.name || !o.base) continue;
      const isT = (o.kind === '基础模板');
      const lib2 = isT ? libT : libI;
      const hit = tplFind(lib2, o.name);
      if (hit) {
        if (!over) { if (isT) skipT++; else skipI++; continue; }
        const at = lib2.list.indexOf(hit);
        lib2.list[at] = { name: o.name, base: o.base, updatedAt: o.updatedAt || '' };
        if (isT) overT++; else overI++;
      } else {
        lib2.list.push({ name: o.name, base: o.base, updatedAt: o.updatedAt || '' });
        if (isT) addT++; else addI++;
        addOld++;
      }
    }
    /* 默认模板：只有原来没有、且备份里那套确实在库里时才设 —— 不抢你现在的默认 */
    if (!libT.def && p.def) { const dt = tplFind(libT, p.def); if (dt && dt.schema === 2) libT.def = p.def; }
    tplSaveLib(libT);
    itplSaveLib(libI);
    return { ok: true, addT: addT, skipT: skipT, overT: overT, addI: addI, skipI: skipI, overI: overI,
      old: addOld, bound: bound, bad: (p.t.bad || []).concat(p.i.bad || []) };
  }

  /* ---------- 模板备份的浮层 ---------- */
  let tplBkMode = 'out';       // out = 导出；in = 导入
  let tplBkMsg = '';
  /* v2.10.0：导出可以只挑几套。键 't:0'（基础第 0 套）/ 'i:1'（条目第 1 套）/ 'def'（默认模板跟随）。
   * null = 全选（默认）。用 Set 是因为"要几套"是集合语义，数组查重太啰嗦。 */
  let tplBkPicked = null;
  /* v2.10.0：导入方式三选一。默认 skip —— 老用户的行为一字不变。 */
  let tplBkImportMode = 'skip';
  function openTplBackupSheet() {
    tplBkMode = 'out';
    tplBkMsg = '';
    tplBkPicked = null;
    tplBkImportMode = 'skip';
    openSheet({ title: '模板备份', body: '', foot: '', onOpen: () => paintTplBackupSheet() });
  }
  function paintTplBackupSheet() {
    const root = panelRoot();
    const box = root && root.querySelector ? root.querySelector('.sjda-sheet .sjda-sheetbody') : null;
    const foot = root && root.querySelector ? root.querySelector('.sjda-sheet .sjda-sheetfoot') : null;
    if (!box) return;
    const t = tplLoadLib();
    const i = itplLoadLib();
    const nT = ((t.lib && t.lib.list) || []).length;
    const nI = ((i.lib && i.lib.list) || []).length;
    const seg = '<div class="sjda-mindseg">'
      + '<button class="sjda-mindsegbtn' + (tplBkMode === 'out' ? ' sjda-mindsegon' : '') + '" data-sjda-tplbkmode="out">导出备份</button>'
      + '<button class="sjda-mindsegbtn' + (tplBkMode === 'in' ? ' sjda-mindsegon' : '') + '" data-sjda-tplbkmode="in">导入备份</button>'
      + '</div>';
    const stat = '<div class="sjda-injtip" style="margin-top:8px">当前库：基础模板 <b>' + nT + '</b> 套 · 条目模板 <b>' + nI + '</b> 套。</div>';
    if (t.unavailable || i.unavailable) {
      box.innerHTML = seg
        + '<div class="sjda-sheetnote sjda-sheetbad">全局存储不可用 —— 模板本来就存不下来，备份也就无从谈起。'
        + '本聊天的设定不受影响。</div>';
      if (foot) foot.innerHTML = '<button class="sjda-btn" data-sjda-sheetclose="1">关闭</button>';
      return;
    }
    if (tplBkMode === 'out') {
      sheetSaveName = '世界基底-自动-模板备份-' + stamp() + '.json';
      /* 勾选列表（v2.10.0）：想只导出单个/几套时，取消其它的勾就行。 */
      const all = [];
      ((t.lib && t.lib.list) || []).forEach((x, k) => all.push({ key: 't:' + k, label: '基础 · ' + x.name,
        sub: countItems(x.base) + ' 条' + (x.persona && x.persona.name ? ' · 绑定 ' + x.persona.name : '') }));
      ((i.lib && i.lib.list) || []).forEach((x, k) => all.push({ key: 'i:' + k, label: '条目 · ' + x.name,
        sub: countItems(x.base) + ' 条' }));
      const on = (k) => (!tplBkPicked || tplBkPicked.has(k));
      const nOn = all.filter((r) => on(r.key)).length;
      const rows = all.map((r) => '<label class="sjda-tplbkrow">'
        + '<input type="checkbox" data-sjda-tplbkcheck="' + esc(r.key) + '"' + (on(r.key) ? ' checked' : '') + '>'
        + '<span class="sjda-tplbkmain"><b>' + esc(r.label) + '</b><span class="sjda-tplbksub">' + esc(r.sub) + '</span></span>'
        + '</label>').join('');
      const text = tplBackupText(tplBkPicked);
      box.innerHTML = seg + stat
        + '<div class="sjda-sheetnote" style="margin-top:8px">'
        + '默认把两个库<b>整份</b>导出。<b>只想要某几套就取消其它的勾</b> —— 勾 1 套就是"只导出这一个"。<br>'
        + '每套的内容是一份普通设定（标题 + 内容，关系按名字写），换设备、换环境都能导回来；'
        + '<b>绑定用户</b>的名字会一起带上。'
        + '</div>'
        + '<div class="sjda-tplbkacts">'
        + '<button class="sjda-mini" data-sjda-tplbkall="1">全选</button>'
        + '<button class="sjda-mini" data-sjda-tplbknone="1">全不选</button>'
        + '<span class="sjda-tplbkcount">已选 <b>' + nOn + '</b> / ' + all.length + ' 套</span>'
        + '</div>'
        + (rows || '<div class="sjda-sheetnote">库里还没有模板，没什么可导的。</div>')
        + '<textarea class="sjda-sheetarea" data-sjda-exporttext="1" readonly style="margin-top:8px">' + esc(text) + '</textarea>';
      if (foot) foot.innerHTML = '<button class="sjda-btn" data-sjda-sheetcopy="1">复制</button>'
        + '<button class="sjda-btn sjda-btn-primary" data-sjda-sheetsave="1" title="部分设备不允许下载；失败就用复制">保存为文件</button>'
        + '<button class="sjda-btn sjda-btn-close" data-sjda-sheetclose="1">关闭</button>';
    } else {
      const modes = [
        ['skip', '跳过同名', '合并：同名的保留你现有的，<b>绝不覆盖</b>'],
        ['overwrite', '覆盖同名', '合并：同名的<b>用备份里的替换</b>（一对一）'],
        ['replace', '替换全部', '先清空两个库，再导入备份里的'],
      ].map(([k, label, tip]) =>
        '<button class="sjda-mindsegbtn' + (tplBkImportMode === k ? ' sjda-mindsegon' : '')
        + '" data-sjda-tplbkmode2="' + k + '" title="' + esc(tip) + '">' + label + '</button>').join('');
      const modeTip = {
        skip: '同名的跳过，只加备份里多出来的 —— 最安全。',
        overwrite: '备份里有的，同名那份<b>整份换掉</b>；备份里没有的照旧留着。适合「更新某几套」。',
        replace: '先清空两个库再导入 —— <b>以备份为准</b>。模板删了不可恢复，建议先导出留底。',
      }[tplBkImportMode];
      box.innerHTML = seg + stat
        + '<div class="sjda-sheetnote" style="margin-top:8px">'
        + '粘贴备份 JSON，或点「选择 .json 文件」。备份里可以只有一套 —— 那就是"只导入这一个"。'
        + '</div>'
        + (tplBkMsg ? '<div class="sjda-sheetnote sjda-sheetok" style="margin-top:6px">' + esc(tplBkMsg) + '</div>' : '')
        + '<div class="sjda-formtitle" style="margin-top:10px">导入方式</div>'
        + '<div class="sjda-mindseg">' + modes + '</div>'
        + '<div class="sjda-injtip sjda-tplbktip" style="margin-top:6px">' + modeTip + '</div>'
        + '<div class="sjda-pickrow" style="margin-top:8px"><button class="sjda-btn" data-sjda-pickfile="tplbkp">选择 .json 文件…</button></div>'
        + '<textarea class="sjda-sheetarea" data-sjda-importtext="tplbkp" placeholder="把模板备份的 JSON 粘到这里"></textarea>'
        + '<div class="sjda-sheeterr"></div>';
      if (foot) foot.innerHTML = '<button class="sjda-btn" data-sjda-sheetclose="1">关闭</button>'
        + '<button class="sjda-btn sjda-btn-primary" data-sjda-tplbkrun="1">执行导入</button>';
    }
  }

  /* 只重算导出文本与勾选计数 —— **不重绘整个浮层**（重绘会把滚动位置清零、
   * textarea 里用户选中的文字也丢）。 */
  function refreshTplBkExport() {
    const root = panelRoot();
    const box = root && root.querySelector ? root.querySelector('.sjda-sheet .sjda-sheetbody') : null;
    if (!box) return;
    const t = tplLoadLib(), i = itplLoadLib();
    const nAll = (((t.lib && t.lib.list) || []).length) + (((i.lib && i.lib.list) || []).length);
    const on = (k) => (!tplBkPicked || tplBkPicked.has(k));
    let nOn = 0;
    ((t.lib && t.lib.list) || []).forEach((x, k) => { if (on('t:' + k)) nOn++; });
    ((i.lib && i.lib.list) || []).forEach((x, k) => { if (on('i:' + k)) nOn++; });
    const cnt = box.querySelector('.sjda-tplbkcount');
    if (cnt) cnt.innerHTML = '已选 <b>' + nOn + '</b> / ' + nAll + ' 套';
    const ta = box.querySelector('[data-sjda-exporttext]');
    if (ta) ta.value = tplBackupText(tplBkPicked);
  }

  function tplBackupDo() {
    const mode = tplBkImportMode;
    const s = sheetEl();
    const ta = (s && s.querySelector) ? s.querySelector('[data-sjda-importtext="tplbkp"]') : null;
    const p = tplBackupParse(ta ? ta.value : '');
    if (!p.ok) { sheetErr(p.error); return; }
    const nT = (p.t.list || []).length, nI = (p.i.list || []).length;
    if (!nT && !nI) { sheetErr('备份里没有任何可用的模板（也可能全部解析失败）。'); return; }
    if (mode === 'replace') {
      const t0 = tplLoadLib(), i0 = itplLoadLib();
      const had = (((t0.lib && t0.lib.list) || []).length) + (((i0.lib && i0.lib.list) || []).length);
      const ok = !hostWin().confirm || hostWin().confirm(
        '替换全部：先清空现有 ' + had + ' 套模板，再导入备份里的 ' + (nT + nI) + ' 套。\n'
        + '（聊天里的设定不受影响；模板删了不可恢复，建议先「导出备份」留一份）');
      if (!ok) return;
    }
    const r = tplBackupApply(p, mode);
    if (!r.ok) { sheetErr(r.error); return; }
    const parts = [];
    const tailT = r.skipT ? ('（跳过同名 ' + r.skipT + '）') : (r.overT ? ('（覆盖同名 ' + r.overT + '）') : '');
    const tailI = r.skipI ? ('（跳过同名 ' + r.skipI + '）') : (r.overI ? ('（覆盖同名 ' + r.overI + '）') : '');
    if (r.addT || r.skipT || r.overT) parts.push('基础 ' + r.addT + ' 套' + tailT);
    if (r.addI || r.skipI || r.overI) parts.push('条目 ' + r.addI + ' 套' + tailI);
    tplBkMsg = '导入完成：' + (parts.join(' · ') || '没有新增')
      + (r.bound ? '；其中 ' + r.bound + ' 套带着用户绑定' : '')
      + (r.bad.length ? '；' + r.bad.length + ' 套解析失败：' + r.bad.join('、') : '')
      + '。';
    toast('success', '模板导入完成。');
    paintTplBackupSheet();
  }
  function itplFind(lib, name) {
    const want = String(name == null ? '' : name).trim();
    return want ? (((lib && lib.list) || []).find((t) => t.name === want) || null) : null;
  }
  function itplUpsert(lib, name, base, at) {
    const nm = String(name == null ? '' : name).trim();
    if (!nm) return null;
    const one = { name: nm, base: normBase(JSON.parse(JSON.stringify(base))), updatedAt: String(at == null ? '' : at) };
    const hit = itplFind(lib, nm);
    if (hit) { hit.base = one.base; hit.updatedAt = one.updatedAt; return hit; }
    lib.list.push(one);
    return one;
  }
  /* 关系条目**不进片段**：它带的是本设定内的条目 id，换个聊天就是空的。 */
  function itplPickableGroups(base) {
    return (base.cats || [])
      .filter((c) => String(c.name || '') !== REL_CAT_NAME)
      .map((c) => ({
        id: String(c.id || ''),
        name: String(c.name || ''),
        items: (c.items || []).filter((x) => x && !x.rel && !isPlayerItem(x)),
      }))
      .filter((g) => g.items.length);
  }
  function itplPickRow(catId, it) {
    const cname = ((readBase().cats || []).find((x) => x.id === catId) || {}).name || '';
    const snip0 = fieldsText(it, cname, it.sub).replace(/\s+/g, ' ').slice(0, 24);
    return '<label class="sjda-itplrow">'
      + '<input type="checkbox" data-sjda-itplpick="' + esc(catId) + '|' + esc(String(it.id || '')) + '">'
      + '<span class="sjda-itpltitle">' + esc(String(it.title || '（无标题）')) + '</span>'
      + '<span class="sjda-itplsnip">' + esc(snip0) + '</span>'
      + '</label>';
  }
  function itplSyncCount() {
    const r = panelRoot();
    if (!r || !r.querySelector) return;
    const n = r.querySelectorAll('[data-sjda-itplpick]:checked').length;
    const el = r.querySelector('[data-sjda-itplcnt]');
    if (el) el.textContent = '已选 ' + n + ' 条';
  }
  /* 全选 / 清空。**只作用于当前浮层**（浮层是唯一会渲染勾选项的地方）。
   * v2.2.1 删掉了"按分类筛选"的分支：界面上从来没有分类级全选按钮，
   * 留着只是一段永远走不到的代码。 */
  function itplCheckAll(on) {
    const r = panelRoot();
    if (!r || !r.querySelectorAll) return;
    for (const el of r.querySelectorAll('[data-sjda-itplpick]')) el.checked = !!on;
    itplSyncCount();
  }
  /* 浮层 1：从本聊天挑条目。
   * v2.4 起同一个浮层服务两个目标（pickMode）：
   *   'itpl' → 存成条目模板（片段，导入时合并）
   *   'tpl'  → 存成基础模板（整套，套用时整体替换；关系按"两端都选中"自动带上）
   * 浮层是模态的、不会并发打开，所以用一个模块变量记住目标就够了。 */
  let pickMode = 'itpl';
  function itplPickSheet(mode) {
    pickMode = (mode === 'tpl') ? 'tpl' : 'itpl';
    const isTpl = (pickMode === 'tpl');
    const base = readBase();
    const groups = itplPickableGroups(base);
    if (!groups.length) { toast('warning', '本聊天还没有可存的条目。'); return; }
    const total = groups.reduce((a, g) => a + g.items.length, 0);
    const body = (isTpl
      ? '<div>勾选要放进这套<b>基础模板</b>的条目（可跨分类）。套用时是<b>整体替换</b>，所以没勾的条目不会出现在模板里。</div>'
        + '<div class="sjda-sheetnote">共 ' + total + ' 条可选 ｜ <b>两端都被勾中</b>的关系会自动带上</div>'
        + '<input class="sjda-input" data-sjda-itplname placeholder="模板名称，如：云港·白鹭线" maxlength="40">'
      : '<div>勾选要打包的条目（可跨分类）。存的是<b>副本</b> —— 之后在这条聊天里改它们，不会影响模板。</div>'
        + '<div class="sjda-sheetnote">共 ' + total + ' 条可选 ｜ 关系条目不在其中（它只在本设定内有意义）</div>'
        + '<input class="sjda-input" data-sjda-itplname placeholder="模板名称，如：宗门三件套" maxlength="40">')
      + '<div class="sjda-itplbar">'
      + '<button class="sjda-mini" data-sjda-itplall="1">全选</button>'
      + '<button class="sjda-mini" data-sjda-itplnone="1">清空</button>'
      + '<span class="sjda-grow"></span><span class="sjda-itplcount" data-sjda-itplcnt="1">已选 0 条</span>'
      + '</div>'
      + groups.map((g) => '<div class="sjda-itplcat">' + esc(g.name) + '<span class="sjda-itplcatn">' + g.items.length + '</span></div>'
        + g.items.map((it) => itplPickRow(g.id, it)).join('')).join('');
    openSheet({
      title: isTpl ? '挑条目存为基础模板' : '存为条目模板',
      body: body,
      foot: '<button class="sjda-btn sjda-btn-primary" data-sjda-itplsave="1">'
        + (isTpl ? '存为基础模板' : '保存为条目模板') + '</button>'
        + '<button class="sjda-btn sjda-btn-close" data-sjda-sheetclose="1">取消</button>',
    });
  }
  function itplSaveFromSheet() {
    const root = panelRoot();
    const w = hostWin();
    if (!root) return;
    const nameEl = root.querySelector('[data-sjda-itplname]');
    const nm = String(nameEl ? nameEl.value : '').trim();
    if (!nm) { toast('warning', '先给这份片段起个名字。'); if (nameEl && nameEl.focus) nameEl.focus(); return; }
    const picked = new Set(Array.from(root.querySelectorAll('[data-sjda-itplpick]:checked'))
      .map((el) => String(el.getAttribute('data-sjda-itplpick') || '')));
    if (!picked.size) { toast('warning', '一条都没勾，没什么可存的。'); return; }
    const base = readBase();
    const out = { v: 2, cats: [] };
    const pickedIds = new Set();
    for (const c of (base.cats || [])) {
      const cid = String(c.id || '');
      const items = (c.items || []).filter((x) => {
        const hitOne = !!(x && !x.rel && picked.has(cid + '|' + String(x.id || '')));
        if (hitOne) pickedIds.add(String(x.id || ''));
        return hitOne;
      });
      if (!items.length) continue;
      out.cats.push({
        id: newId(),
        name: String(c.name || ''),
        items: items.map((x) => JSON.parse(JSON.stringify(x))),
      });
    }
    /* v2.4：存基础模板时，把「两端都被勾中」的关系一并带上（只勾一端不带）。 */
    if (pickMode === 'tpl') {
      const rc = relsForPicked(base, pickedIds);
      if (rc) out.cats.push(rc);
      const rt = tplLoadLib();
      if (rt.unavailable) { toast('error', '全局存储不可用，存不了基础模板。'); return; }
      const hitT = tplFind(rt.lib, nm);
      if (hitT && w.confirm && !w.confirm('已有同名基础模板《' + nm + '》（' + countItems(hitT.base) + ' 条）。覆盖它？')) return;
      /* v6.5.0：存基础模板时保留当前聊天的分类配置（cats） */
      tplUpsert(rt.lib, nm, out, tplNow(), readCatsCfg());
      let autoBind = '';
      const who = curPersona();
      if (personaHas(who) && !tplForPersona(rt.lib, who)) {
        const br = tplBind(rt.lib, nm, who);
        if (br.ok) autoBind = ' 已顺带绑定到当前用户「' + (who.name || '无名') + '」。';
      }
      if (!tplSaveLib(rt.lib)) { toast('error', '保存失败（全局存储写入被拒绝）。'); return; }
      toast('success', '已存为基础模板《' + nm + '》（' + countItems(out) + ' 条）。' + autoBind);
      doTemplates();
      return;
    }
    const r = itplLoadLib();
    if (r.unavailable) { toast('error', '全局存储不可用，存不了条目模板。'); return; }
    const hit = itplFind(r.lib, nm);
    if (hit && w.confirm && !w.confirm('已有同名条目模板《' + nm + '》（' + countItems(hit.base) + ' 条）。覆盖它？')) return;
    itplUpsert(r.lib, nm, out, tplNow());
    if (!itplSaveLib(r.lib)) { toast('error', '保存失败（全局存储写入被拒绝）。'); return; }
    toast('success', '已存为条目模板《' + nm + '》（' + countItems(out) + ' 条）。');
    doTemplates();
  }
  /* 浮层 2：挑这个片段里的条目 → 合并进当前设定 */
  function itplUseSheet(name) {
    const r = itplLoadLib();
    if (r.unavailable) { toast('error', '全局存储不可用，读不了条目模板。'); return; }
    const t = itplFind(r.lib, name);
    if (!t) { toast('warning', '找不到这个条目模板。'); return; }
    const groups = (t.base.cats || []).map((c) => ({
      id: String(c.id || ''),
      name: String(c.name || ''),
      items: (c.items || []).filter((x) => x && !x.rel),
    })).filter((g) => g.items.length);
    const total = groups.reduce((a, g) => a + g.items.length, 0);
    const body = '<div><b>只合并不覆盖</b>：同分类下已有同名条目的会<b>跳过</b>并报数，不会改动你现有的任何一条。</div>'
      + '<div class="sjda-sheetnote">共 ' + total + ' 条 ｜ 分类不存在会自动新建</div>'
      + '<div class="sjda-itplbar">'
      + '<button class="sjda-mini" data-sjda-itplall="1">全选</button>'
      + '<button class="sjda-mini" data-sjda-itplnone="1">清空</button>'
      + '<span class="sjda-grow"></span><span class="sjda-itplcount" data-sjda-itplcnt="1">已选 ' + total + ' 条</span>'
      + '</div>'
      + groups.map((g) => '<div class="sjda-itplcat">' + esc(g.name) + '<span class="sjda-itplcatn">' + g.items.length + '</span></div>'
        + g.items.map((it) => itplPickRow(g.id, it)).join('')).join('');
    openSheet({
      title: '导入条目模板《' + name + '》',
      body: body,
      foot: '<button class="sjda-btn sjda-btn-primary" data-sjda-itplapply="' + esc(name) + '">导入所选项</button>'
        + '<button class="sjda-btn sjda-btn-close" data-sjda-sheetclose="1">取消</button>',
      /* 默认全选：多数场景就是"整个片段都想要"，逐个勾比逐个取消更累。 */
      onOpen: (sh) => { for (const el of sh.querySelectorAll('[data-sjda-itplpick]')) el.checked = true; itplSyncCount(); },
    });
  }
  function itplApply(name) {
    const root = panelRoot();
    if (!root) return;
    const r = itplLoadLib();
    const t = itplFind(r.lib, name);
    if (!t) { toast('warning', '找不到这个条目模板。'); return; }
    if (t.schema !== 2) { toast('warning', '这是旧格式（版本 1）的条目模板，只读不可套用。请用桌面编辑器迁移后再导入。'); return; }
    const picked = new Set(Array.from(root.querySelectorAll('[data-sjda-itplpick]:checked'))
      .map((el) => String(el.getAttribute('data-sjda-itplpick') || '')));
    if (!picked.size) { toast('warning', '一条都没勾。'); return; }
    /* 只取选中条目；两端都被选中的关系一并带上（v2：走 mergeBase 重绑 id / parent） */
    const srcBase = normBase(JSON.parse(JSON.stringify(t.base)));
    const pickedIds = new Set();
    const sub = { v: 2, cats: [] };
    for (const c of srcBase.cats) {
      if (c.name === REL_CAT_NAME) continue;
      const keep = (c.items || []).filter((it) => picked.has(String(c.id || '') + '|' + String(it.id || '')));
      for (const k of keep) pickedIds.add(String(k.id));
      if (keep.length) sub.cats.push({ name: c.name, items: JSON.parse(JSON.stringify(keep)) });
    }
    const rcats = srcBase.cats.find((c) => c.name === REL_CAT_NAME);
    if (rcats) {
      const rels = (rcats.items || []).filter((e) => e && e.rel && pickedIds.has(String(e.rel.a)) && pickedIds.has(String(e.rel.b)));
      if (rels.length) sub.cats.push({ name: REL_CAT_NAME, items: JSON.parse(JSON.stringify(rels)) });
    }
    const mg = mergeBase(readBase(), sub, { skipSameTitle: true });
    const rep = mg.report;
    if (!rep.addedItems && !rep.addedRels) {
      toast('warning', rep.conflicts.length
        ? '同名条目本聊天已经有了（字段不同，未改动现有条目）。'
        : '没有可导入的条目（本聊天都已经有了，同名跳过、未改动）。');
      return;
    }
    writeBase(mg.base); inject();
    closeSheet(); rerender();
    toast('success', '已导入 ' + rep.addedItems + ' 条' + (rep.addedRels ? '、' + rep.addedRels + ' 条关系' : '')
      + (rep.skipped.length ? '；跳过 ' + rep.skipped.length + ' 条重复' : '')
      + (rep.conflicts.length ? '；' + rep.conflicts.length + ' 条同名但字段不同（都保留了，请核对）' : '') + '。');
  }
  function itplRename(name) {
    const r = itplLoadLib();
    const t = itplFind(r.lib, name);
    if (!t) return;
    openPromptSheet({
      title: '条目模板改名',
      label: '新名称',
      value: name,
      okText: '改名',
      onOk: (to) => {
        const nm = String(to == null ? '' : to).trim();
        if (!nm || nm === name) return () => {};
        if (itplFind(itplLoadLib().lib, nm)) return '已有同名条目模板「' + nm + '」。';
        return () => {
          const r2 = itplLoadLib();
          const t2 = itplFind(r2.lib, name);
          if (!t2) return;
          t2.name = nm;
          if (!itplSaveLib(r2.lib)) { toast('error', '保存失败（全局存储写入被拒绝）。'); return; }
          toast('success', '条目模板已改名为《' + nm + '》。');
          doTemplates();
        };
      },
    });
  }
  function itplDelete(name) {
    const w = hostWin();
    const r = itplLoadLib();
    if (!itplFind(r.lib, name)) return;
    if (w.confirm && !w.confirm('删除条目模板《' + name + '》？\n（只删这份片段；任何聊天里已经导入的条目不受影响）')) return;
    const nm = String(name == null ? '' : name).trim();
    r.lib.list = r.lib.list.filter((t) => t.name !== nm);
    if (!itplSaveLib(r.lib)) { toast('error', '保存失败（全局存储写入被拒绝）。'); return; }
    toast('success', '已删除条目模板《' + nm + '》。');
    doTemplates();
  }

  /* ---------- 9. 入口：魔棒菜单项（主）+ 脚本按钮（兜底） ---------- */

  /* 把入口挂进 ST 输入框左侧的魔棒菜单（`#extensionsMenu`）。
   * 这是 ST 的扩展菜单，酒馆助手自己也把「变量管理器 / 提示词查看器 / 日志查看器」
   * 用同样的结构挂在这里（源码里是 Vue Teleport 到 `#extensionsMenu`）。
   *
   * 为什么用 DOM 注入而不是 API：酒馆助手没有"注册外部菜单项"的接口，
   * 魔棒菜单本身又是 ST 的公共容器（社区扩展一律往里 append），所以这是**唯一**的路。
   * 代价是要跟 ST 的 DOM 结构绑定 → 结构对不上时返回 false，由调用方退回顶栏按钮。
   * **失败方向：多一个入口，而不是没有入口。**
   *
   * ⚠️ v2.6.3：菜单和魔棒按钮都会被 Vue 重建，所以**点击一律走 document 委托**
   *（见 bindEntryEvents）；每次点魔棒还会补挂一次，不怕被别的插件清空。 */
  let extMenuMounted = false;
  function mountExtMenuItem() {
    const doc = hostDoc();
    const menu = (doc && doc.getElementById) ? doc.getElementById('extensionsMenu') : null;
    if (!menu) { extMenuMounted = false; return false; }
    /* v2.6.3：不能只看「这个 id 在不在 document 里」。
     * 菜单被别的插件/ST 重建后，节点可能成了游离节点或挂到别处 ——
     * 「我们以为挂好了、其实菜单里没有」正是"点不进"的一种形态。
     * 所以判据改成**它是否还在菜单里**；不在就删掉重建。 */
    const cur = doc.getElementById(EXT_ITEM_ID);
    if (cur && menu.contains(cur)) { extMenuMounted = true; return true; }
    if (cur) { try { cur.remove(); } catch (e) {} }
    try {
      /* ⚠️ 绝对不要 `menu.querySelector('.extension_container')` 去"复用别人的容器"（v2.6.5）。
       * 真机上踩到的：yuzuki-Memory 把**它自己的入口**做成了一个 `.extension_container`
       * 并插在 `#extensionsMenu` 最前面 —— 我们一 query 就选中了它，
       * 于是我们的按钮成了它那个「长按开关」条目的**子节点**。
       * 它的 pointerdown 会 `preventDefault()`（这会吞掉后续的 click），
       * 结果就是「按钮看得见、点不动」。这就是用户说的"占位冲突"。
       * 所以：**永远自己建一个容器**，只往里放我们自己的东西。 */
      let holder = doc.getElementById(EXT_WRAP_ID);
      if (holder && (holder.parentElement !== menu)) { try { holder.remove(); } catch (e) { holder = null; } }
      if (!holder) {
        holder = doc.createElement('div');
        holder.id = EXT_WRAP_ID;
        holder.className = 'extension_container';
        /* 插在最后：别人的入口爱插最前面就让它插，我们不抢位置、也不跟它同层。 */
        menu.appendChild(holder);
      }
      const item = doc.createElement('div');
      item.id = EXT_ITEM_ID;
      /* 结构与类名照抄酒馆助手自己那几项（list-group-item + interactable + 图标继承
       * `.extensionsMenuExtensionButton`），这样主题换色、手机端字号都自动跟随，
       * 不会出现"菜单里就我们这一项长得不一样"。 */
      item.className = 'list-group-item flex-container flexGap5 interactable';
      item.tabIndex = 0;
      item.setAttribute('role', 'listitem');
      item.title = '世界基底（自动）：编辑本聊天的设定（按聊天保存 · 每轮按触发分流注入）';
      item.innerHTML = '<div class="fa-fw fa-solid fa-book-atlas extensionsMenuExtensionButton"></div>'
        + '<span>编辑世界基底（自动）</span>';
      holder.appendChild(item);
      extMenuMounted = true;
      log('入口已挂进魔棒菜单（#extensionsMenu）');
      return true;
    } catch (e) {
      warn('注入魔棒菜单项失败', e);
      extMenuMounted = false;
      return false;
    }
  }

  /* 入口的全部交互都绑在这里：**window 级捕获委托，不往节点上挂**。
   *
   * 为什么这么绑（三次迭代才定下来，每次都是真机踩出来的）：
   *   ① 挂在**菜单项节点**上 → ST/Vue 一重建节点就静默失效（v2.6.3 前）；
   *   ② 挂在 document 上但用「已绑定」标记挡住重复绑定 → **脚本被重新执行时**，
   *      新实例不肯绑、旧实例的监听又随它的 iframe 一起消失 →
   *      页面还在、程序还在，但点了没反应，**只有整页刷新才恢复**（用户 11-17 二次报的）。
   *      ⚠️ 这就是"重启应用后大概率能进去"的真正原因：重启 = 换了一个干净的 window。
   *   所以现在：**绑在 window 上（捕获阶段最早，谁拦都拦不住），且每次都把上一个换掉**。
   *   旧监听找不到就找不到了（随 iframe 死了），removeEventListener 对死函数是空操作。
   *
   * 两件事：① 点魔棒 → 补挂菜单项；② 点我们那一项 → 开面板。 */
  function bindEntryEvents() {
    const win = hostWin();
    if (!win || !win.addEventListener) return;
    try {
      if (win.__sjdaEntryHandler) win.removeEventListener('click', win.__sjdaEntryHandler, true);
    } catch (e) { /* 旧监听属于已经死掉的 iframe，删不掉也无所谓 */ }
    const handler = (e) => {
      const t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('#' + EXT_ITEM_ID)) {
        log('魔棒菜单项被点击，开始打开面板…（v' + VERSION + '）');
        try { openPanel(); log('面板已挂载 =', !!hostDoc().getElementById(PANEL_ID)); }
        catch (err) { warn('打开面板抛错', err); toast('error', '打开面板失败：' + ((err && err.message) || err)); }
        return;
      }
      if (t.closest('#extensionsMenuButton')) {
        setTimeout(() => {
          try { mountExtMenuItem(); } catch (err) { warn('补挂魔棒项失败', err); }
        }, 0);
      }
    };
    win.__sjdaEntryHandler = handler;
    win.addEventListener('click', handler, true);
  }

  /* 把**我们自己**那颗顶栏脚本按钮摘掉（v2.6.7）。
   *
   * 背景：v2.6.3 之前版本用 appendInexistentScriptButtons 注册过一颗，它会被写进
   * 酒馆助手的设置里、**跨会话留存**；之后的版本不再注册，但那颗旧的不会自己消失。
   * 用户明确要求"只留魔棒里的按钮"，所以这里做一次性的清场。
   *
   * ⚠️ 三条纪律（缺一条就变回"跟别人互相清空"）：
   *   ① 列表里没有我们那一项 → **一次都不调用** replace（干净安装不碰别人的表）；
   *   ② 写回去的是整份列表**减掉我们这一项**，别人的项原样保留；
   *   ③ 只在魔棒可用时调用（菜单挂不上时它是唯一入口）。
   * 做完之后下一次加载「列表里没有我们」→ 自动不再写，属于自终止。 */
  function clearOwnScriptButton() {
    if (!TH.listButtons || !TH.replaceButtons) return;
    let cur = null;
    try { cur = TH.listButtons(); } catch (e) { return; }
    if (!Array.isArray(cur)) return;
    const mine = cur.filter((b) => b && b.name === BTN_NAME);
    if (!mine.length) return;                       // ← 没有残留：什么都不做
    const rest = cur.filter((b) => !(b && b.name === BTN_NAME));
    try {
      TH.replaceButtons(rest);
      log('已摘掉历史遗留的顶栏脚本按钮（保留其余 ' + rest.length + ' 项）');
    } catch (e) { warn('清理顶栏脚本按钮失败（不影响使用）', e); }
  }

  let btnBound = false;
  function refreshButton() {
    try {
      const inMenu = mountExtMenuItem();
      bindEntryEvents();
      /* v2.6.4：按用户要求**只留魔棒一个入口** —— 不再注册酒馆助手的脚本按钮。
       * v2.6.7：**并把历史版本注册过的那颗摘掉**（不是隐藏 —— 藏着也还是占了顶栏）。
       * 唯一例外：魔棒菜单整个找不到（老 ST / 结构变了）→ 才退回按钮，避免"一个入口都没有"。 */
      if (inMenu) clearOwnScriptButton();
      if (!inMenu && TH_OK && TH.appendButtons) {
        TH.appendButtons([{ name: BTN_NAME, visible: true }]);
        log('入口：顶栏脚本按钮（魔棒菜单挂不上，兜底）');
      } else {
        log(inMenu ? '入口：魔棒菜单' : '入口：找不到 #extensionsMenu，且没有酒馆助手可退；请确认 ST 的魔棒菜单可用');
      }
      if (inMenu || btnBound) return;

      const onHit = () => {
        log('按钮被点击，开始打开面板…');
        try { openPanel(); log('面板已挂载 =', !!hostDoc().getElementById(PANEL_ID)); }
        catch (e) { warn('打开面板抛错', e); }
      };
      // 两种官方写法都挂（不同版本酒馆助手走不同那条），失败的那条静默
      if (TH.onButton) { try { TH.onButton(BTN_NAME, onHit); log('按钮绑定：eventOnButton'); } catch (e) { warn('eventOnButton 绑定失败', e); } }
      if (TH.eventOn && TH.getButtonEvent) {
        try { TH.eventOn(TH.getButtonEvent(BTN_NAME), onHit); log('按钮绑定：eventOn(getButtonEvent)'); }
        catch (e) { warn('eventOn(getButtonEvent) 绑定失败', e); }
      }
      btnBound = true;
    } catch (e) { warn('注册入口失败', e); }
  }

  /* ---------- 10. 卸载清理 ---------- */
  let bootPollTimer = null;
  let bootToastTimer = null;
  let tornDown = false;
  const flushOnLeave = () => { try { if (autosavePending) flushPersist(); } catch (e) {} };
  const onVisChange = () => { if (typeof document !== 'undefined' && document.visibilityState === 'hidden') flushOnLeave(); };

  function teardown() {
    if (tornDown) return;
    tornDown = true;
    try {
      if (bootPollTimer) { clearInterval(bootPollTimer); bootPollTimer = null; }
      if (bootToastTimer) { clearTimeout(bootToastTimer); bootToastTimer = null; }
      if (orgSchedTimer) { clearTimeout(orgSchedTimer); orgSchedTimer = null; }
      if (typeof mgrTimer !== 'undefined' && mgrTimer) { clearTimeout(mgrTimer); mgrTimer = null; }
      if (typeof mgrClearQueue === 'function') mgrClearQueue();
      if (typeof assistAbortCtrl !== 'undefined' && assistAbortCtrl) { try { assistAbortCtrl.abort(); } catch (e2) {} assistAbortCtrl = null; }
      if (typeof assistBusy !== 'undefined') assistBusy = false;
      if (typeof maintAbortCtrl !== 'undefined' && maintAbortCtrl) { try { maintAbortCtrl.abort(); } catch (e2) {} maintAbortCtrl = null; }
      if (typeof maintBusy !== 'undefined') maintBusy = false;
      flushPersist();     // 卸载前把待写的一次性结清（先于清注入/关面板）
      const c = ctx();
      for (const [ev, cb] of hooked) {
        if (c.eventSource && typeof c.eventSource.removeListener === 'function') c.eventSource.removeListener(ev, cb);
        else if (c.eventSource && typeof c.eventSource.off === 'function') c.eventSource.off(ev, cb);
      }
      hooked.length = 0;
      if (typeof c.setExtensionPrompt === 'function') {
        const none = (PT.NONE != null ? PT.NONE : (PT.IN_NONE != null ? PT.IN_NONE : -1));
        c.setExtensionPrompt(TAG_INJECT, '', none, INJECT_DEPTH, false);
        /* v2.1.0：BEFORE_PROMPT 单槽 + 三个 legacy key，全部清掉，
         * 不清就会在卸载后继续注入（幽灵方向盘）。 */
        c.setExtensionPrompt(TAG_BEFORE, '', none, 0, false);
        for (const k of LEGACY_BEFORE_KEYS) {
          try { c.setExtensionPrompt(k, '', none, 0, false); } catch (e2) {}
        }
        /* 旧 key（12-04 之前叫 sjda_dir）：不清的话，卸载后老聊天里会留一条幽灵方向。 */
        try { c.setExtensionPrompt('sjda_dir', '', none, 0, false); } catch (e2) {}
        /* v1.9.0：请求通道已删，这里不再需要清 REQ_KEY。
         * 但**老版本残留**仍可能挂在提示词里（升级前登记过一条请求、之后没生成过）——
         * 用字面量清一次，避免"升级后还在被一条幽灵请求干扰"。 */
        try { c.setExtensionPrompt('sjda_req', '', none, 0, false); } catch (e2) {}
      }
      closePanel();
      /* 魔棒菜单项是我们注入到宿主页面的节点，卸载时得自己收走 ——
       * 否则脚本删了、菜单里还留一个点了没反应的死项。 */
      try {
        const wrap = hostDoc().getElementById(EXT_WRAP_ID);
        if (wrap && wrap.remove) wrap.remove();
        else {
          const mi = hostDoc().getElementById(EXT_ITEM_ID);
          if (mi && mi.remove) mi.remove();
        }
      } catch (e) {}
      /* 入口委托也要摘（v2.6.4）—— 否则卸载后点一下还会开出一个"幽灵面板" */
      try {
        const win = hostWin();
        if (win && win.__sjdaEntryHandler) {
          win.removeEventListener('click', win.__sjdaEntryHandler, true);
          win.__sjdaEntryHandler = null;
        }
        if (win && win.__sjdaOpen) win.__sjdaOpen = null;
        if (win && win.__sjdaOrgNow) win.__sjdaOrgNow = null;
        if (win && win.__sjdaOrgUndo) win.__sjdaOrgUndo = null;
        if (win && win.__sjdaMgrNow) win.__sjdaMgrNow = null;
        if (win && win.__sjdaMgrUndo) win.__sjdaMgrUndo = null;
        if (win && win.__sjdaDirRun) win.__sjdaDirRun = null;
        if (win && win.__sjdaStorySum) win.__sjdaStorySum = null;
        if (win && win.__sjdaStoryMergeL2) win.__sjdaStoryMergeL2 = null;
        if (win && win.__sjdaMaintPreview) win.__sjdaMaintPreview = null;
        if (win && win.__sjdaMaintApply) win.__sjdaMaintApply = null;
        if (win && win.__sjdaMaintUndo) win.__sjdaMaintUndo = null;
        if (win && win.__sjdaAssistSend) win.__sjdaAssistSend = null;
        if (win && win.__sjdaAssistApply) win.__sjdaAssistApply = null;
        if (win && win.__sjdaAssistUndo) win.__sjdaAssistUndo = null;
        if (win && win.__sjdaAssistSetPerm) win.__sjdaAssistSetPerm = null;
        if (win && win.__sjdaAssistState) win.__sjdaAssistState = null;
        if (win && win.__sjdaAssistOpen) win.__sjdaAssistOpen = null;
        if (win && win.__sjdaWeCompact) win.__sjdaWeCompact = null;
        if (win && win.__sjdaMgrQueueState) win.__sjdaMgrQueueState = null;
        if (win && win.__sjdaMgrCallModel) win.__sjdaMgrCallModel = null;
        if (win && win.__sjdaMgrRunFloor) win.__sjdaMgrRunFloor = null;
        if (win && win.__sjdaSyncFabErrBadge) win.__sjdaSyncFabErrBadge = null;
        if (win && win.__sjdaReadBaseStableSig) win.__sjdaReadBaseStableSig = null;
        if (win && win.__sjdaDiagReport) win.__sjdaDiagReport = null;
        if (win && win.__sjdaLastInjectLod) win.__sjdaLastInjectLod = null;
        if (win && win.__sjdaAuditToTrig) win.__sjdaAuditToTrig = null;
      } catch (e) {}
      try {
        if (globalThis.$ && typeof globalThis.$(window).off === 'function') globalThis.$(window).off('pagehide', teardown);
        else if (typeof window !== 'undefined' && window.removeEventListener) window.removeEventListener('pagehide', teardown);
        if (typeof document !== 'undefined' && document.removeEventListener) document.removeEventListener('visibilitychange', onVisChange);
        if (typeof window !== 'undefined' && window.removeEventListener) window.removeEventListener('beforeunload', flushOnLeave);
      } catch (e) {}
      extMenuMounted = false;
      log('已卸载清理。');
    } catch (e) { warn('清理失败', e); }
  }
  try {
    if (globalThis.$ && typeof globalThis.$(window).on === 'function') {
      globalThis.$(window).on('pagehide', teardown);
    } else {
      window.addEventListener('pagehide', teardown);
    }
  } catch (e) { warn('注册卸载钩子失败', e); }

  // 再补一层保险：切到后台/关标签页前，把待落的改动结清（不等防抖计时器）。
  try {
    if (typeof document !== 'undefined' && document.addEventListener) {
      document.addEventListener('visibilitychange', onVisChange);
    }
    window.addEventListener('beforeunload', flushOnLeave);
  } catch (e) { warn('注册落盘钩子失败', e); }

  /* ---------- 11. 启动 ---------- */
  log('已加载 v' + VERSION + '。存储键 =', KEY,
      '｜CHAT_CHANGED =', ET.CHAT_CHANGED ? 'OK' : '失败',
      '｜面板按钮 =', TH_OK ? 'OK' : '不可用（降级为纯注入）');
  // 诊断用：把"哪些事件真的挂上了"打出来 —— 没挂上就没有对应的功能，
  // 与其让用户报"没反应"，不如直接在这里说明白。
  /* v2.9.0：补注入挂在 MESSAGE_SENT（GENERATION_AFTER_COMMANDS 先于 chat.push()，
   * 扫不到刚发的那条消息，必须再补一次）。
   * 2026-12-02：**MESSAGE_RECEIVED 成了主 API 写入的唯一入口** —— 它挂不上，
   * AI 写的 <world_edit> 就永远不会被读，而症状只是"设定没变"（完全看不出原因）。
   * 所以这条自检必须单独列出来。 */
  log('已挂事件 =', hooked.length ? hooked.map((h) => h[0]).join(' / ') : '（无）',
      '｜MESSAGE_SENT 补注入 =', hooked.some((h) => h[0] === ET.MESSAGE_SENT) ? 'OK' : '未挂上（刚发的消息可能扫不到）',
      '｜MESSAGE_RECEIVED 主API写入 =', hooked.some((h) => h[0] === ET.MESSAGE_RECEIVED)
        ? 'OK' : '未挂上（AI 写的 <world_edit> 不会被读取 —— 当前 ST 的 event_types 里没有它）');
  log('隐藏正则 =', hideRegexState());

  /* 排查用的手动入口：控制台执行 __sjdaOpen() 能强制开一次面板。
   * 用途：万一点魔棒没反应，用它就能分清"是入口没绑上"还是"面板打不开"。 */
  try { hostWin().__sjdaOpen = () => openPanel(); } catch (e) {}
  /* v5.1.0 排查/测试入口：控制台执行 __sjdaOrgNow() 手动整理一次、__sjdaOrgUndo() 撤销最近一次。 */
  try { hostWin().__sjdaOrgNow = (mode) => orgRun(mode || 'manual'); } catch (e) {}
  try { hostWin().__sjdaOrgUndo = () => orgUndoLast(); } catch (e) {}
  /* v5.2.0 排查/测试入口：__sjdaMgrNow() 立即管理最后一条 AI 回复；__sjdaMgrUndo() 撤销本层管理；__sjdaDirRun() 立即执行设定方向。 */
  try { hostWin().__sjdaMgrNow = () => mgrRunFloor(null, { manual: true, force: true }); } catch (e) {}
  try { hostWin().__sjdaMgrUndo = () => mgrUndoFloor(); } catch (e) {}
  try { hostWin().__sjdaDirRun = () => mgrRunDirections(); } catch (e) {}
  /* v6.0.0 P4 / v6.12.0 排查/测试入口：__sjdaStorySum() 生成/重生成分卷；__sjdaStoryMergeL2() 合并为 L2 总览。 */
  try { hostWin().__sjdaStorySum = (opts) => storyGenSummary(opts || {}); } catch (e) {}
  try { hostWin().__sjdaStoryMergeL2 = (opts) => storyMergeL2(opts || {}); } catch (e) {}
  /* v6.0.0 P5 排查/测试入口：__sjdaMaintPreview(form) 生成维护预览；__sjdaMaintApply({del}) 应用预览；__sjdaMaintUndo() 撤销这次维护。 */
  try {
    hostWin().__sjdaMaintPreview = async (form) => {
      maintForm = Object.assign({ mode: '整理', cats: [], add: '' }, form || {});
      const pv = await maintBuildPreview(maintForm);
      maintPreview = pv;
      return pv;
    };
  } catch (e) {}
  try { hostWin().__sjdaMaintApply = (opts) => { maintApply(opts || {}); return readOps().maint || null; }; } catch (e) {}
  try { hostWin().__sjdaMaintUndo = () => { maintUndo(); return true; }; } catch (e) {}
  /* v6.9.0 排查/测试入口：副 API 设定共创助手 */
  try { hostWin().__sjdaAssistSend = (txt, opts) => assistSend(txt, opts || {}); } catch (e) {}
  try { hostWin().__sjdaAssistApply = (id, opts) => assistApplyProposal(id, opts || {}); } catch (e) {}
  try { hostWin().__sjdaAssistUndo = (id) => assistUndoLast(id); } catch (e) {}
  try { hostWin().__sjdaAssistSetPerm = (p) => assistSetPerm(p); } catch (e) {}
  try { hostWin().__sjdaAssistState = () => ({ chat: assistReadChat(), snap: assistReadSnap(), busy: assistBusy, err: assistLastErr, checks: assistChecks }); } catch (e) {}
  try { hostWin().__sjdaAssistOpen = (entry) => openAssistSheet(entry); } catch (e) {}
  /* v6.18.0 排查/测试入口：滚动压缩 / 副 API 队列与退避 / 红点同步 / 稳定签名缓存 */
  try { hostWin().__sjdaWeCompact = (opts) => { const o = readOps(); let arr = []; try { arr = ctx().chat || []; } catch (e) {} const res = weCompactOps(o, arr, opts || {}); if (res && res.compacted) writeOps(o); return res; }; } catch (e) {}
  try { hostWin().__sjdaMgrQueueState = () => ({ busy: mgrBusy, len: mgrQueue.length, keys: mgrQueue.map((x) => x.key), idxs: mgrQueue.map((x) => x.idx) }); } catch (e) {}
  try { hostWin().__sjdaMgrCallModel = (sys, user, opts) => orgCallModel(sys, user, opts || {}); } catch (e) {}
  try { hostWin().__sjdaMgrRunFloor = (idx, opts) => mgrRunFloor(idx, opts || {}); } catch (e) {}
  try { hostWin().__sjdaSyncFabErrBadge = () => syncFabErrBadge(); } catch (e) {}
  try { hostWin().__sjdaReadBaseStableSig = () => readBaseStableSig(); } catch (e) {}
  /* v6.19.0 排查/测试入口：脱敏报告 / 最近 LOD 档位 / 体检一键转标题触发 */
  try { hostWin().__sjdaDiagReport = () => diagSanitizedReport(); } catch (e) {}
  try { hostWin().__sjdaLastInjectLod = () => Object.assign({}, lastInjectLod); } catch (e) {}
  try { hostWin().__sjdaAuditToTrig = (id) => auditConvertToTitleTrigger(id); } catch (e) {}
  try { mgrSyncModeGlobal(); } catch (e) {}

  refreshButton();

  // ⚠️ 启动时机很关键：
  //   页面刚加载时，ST 可能**还没把聊天文件读进来**（chat_metadata 仍是空的 {}）。
  //   若此刻就 seedIfEmpty()，会写入一份空分类；随后 ST 载入真实聊天 → 我们的写入被覆盖，
  //   而且用户会看到「设定凭空丢了」。所以**首启不主动写**，只等一个「确认真有聊天上下文」的时机。
  //
  //   判定「聊天已就绪」的保守信号：当前聊天 id 存在（ctx().chatId 或 getCurrentChatId()）。
  function chatReady() {
    try {
      const c = ctx();
      if (typeof c.getCurrentChatId === 'function' && c.getCurrentChatId()) return true;
      if (c.chatId) return true;
    } catch (e) {}
    return false;
  }

  function bootAfterChatReady() {
    if (tornDown) return true;
    if (!chatReady()) return false;
    // 先看有没有「默认模板」可带入（只在完全没有设定时才动），没有才退回"预置默认分类"
    if (!applyTemplateIfEmpty()) seedIfEmpty();
    inject();
    try { syncFabErrBadge(); } catch (e) {}
    /* 旧版留下的 <mind_now> 隐藏正则：启动就清一次（幂等）。
     * 只在「打开面板」时清的话，没开过面板的那一局里它会一直躺在正则表里。 */
    try { cleanupMindNowRegex(); } catch (e) { /* 旧版遗留正则，清不掉也无妨 */ }
    return true;
  }

  // 先试一次（多数情况下加载顺序已经是就绪的）
  const booted = bootAfterChatReady();
  // 没就绪就等 CHAT_CHANGED（切聊天/首次载入完成都会触发），再补一次
  if (!booted) {
    let tries = 0;
    bootPollTimer = setInterval(() => {
      tries++;
      if (bootAfterChatReady() || tries > 40) { clearInterval(bootPollTimer); bootPollTimer = null; if (tries > 40) warn('等待聊天就绪超时，跳过一次预置（不影响已有设定）。'); }
    }, 250);
  }

  bootToastTimer = setTimeout(() => {
    bootToastTimer = null;
    if (tornDown) return;
    const n = countItems(readBase());
    // 存储自检：确认「读到的元数据对象」可用，并提示落盘能力
    let metaOk = false, saveOk = false;
    try { const c = ctx(); metaOk = !!c.chatMetadata; saveOk = typeof c.saveMetadata === 'function'; } catch (e) {}
    log('存储自检：元数据对象 =', metaOk ? '就绪' : '不可用', '｜落盘接口 =', saveOk ? 'saveMetadata' : '缺失');
    toast('success', `世界基底（自动）已加载${TH_OK ? '，点「' + BTN_NAME + '」编辑设定' : ''}（当前 ${n} 条设定）`);
  }, 300);
  if (typeof globalThis.$ === 'function') { try { globalThis.$(() => { if (!tornDown) inject(); }); } catch (e) {} }
})();
