  /* ============================================================
   * v5.2.0 设定维护模式：主 API 写入（现状）/ 副 API 接管
   * ------------------------------------------------------------
   * 用户 2026-12-27 22:25 拍板：1A 每轮 AI 回复后自动；2A 全部权限（新建/修改/删除/关系/触发词/
   * 玩家金钱物品/设定方向，删除进回收站）；3B 两模式直接切换 + 独立配置页；4A 整库正文+目录+最近 N 轮。
   * 副 API 模式：主 AI 只写正文（世界书 01/02/03 换 books/sub 文本、不注入 world_edit_rule / goal /
   * 玩家维护提示），每轮回复落定后管理员模型读整库+最近对话 → 输出 <world_edit> 行协议 → 走与主 AI 完全
   * 相同的 weParseLine / weApply（占位保护、lock、玩家权限、回收站）→ 成功行作为该楼层 patch 存进
   * sjda_ops.patches（src:'sub'）→ 删楼 / 编辑 / swipe 由 weRebuild 重放自动回退。
   * v5.2.0 优化：管理员单批上限放宽到 MGR_MAX_OPS=30（记录 + 原「整理」合并为同一批一次完成；
   * 重放同样按 30 行/30 条新增）；触发词写入统一走 weNormTriggers（只留最短不重叠）。
   * ============================================================ */
  const MGR_CFG_KEY = 'sjda_mgrcfg';
  const MGR_DEFAULT_ROUNDS = 6;
  const MGR_MAX_ROUNDS = 20;
  const MGR_DELAY_MS = 500;
  const MGR_SWIPE_DELAY_MS = 1600;
  const MGR_QUEUE_MAX = 12;
  let mgrBusy = false;
  let mgrQueue = [];
  let mgrDrainTimer = null;
  let mgrTimer = null;
  let mgrTimerFloorIdx = -1;
  let mgrTimerFloorKey = '';
  let mgrModeEpoch = 0;
  let mgrRunning = null;

  /* v6.18.0（2B）：复用悬浮球极简红点反馈副 API 失败（严守废案 §12，不增额外 UI 控件） */
  function syncFabErrBadge() {
    try {
      const fn = (typeof globalThis !== 'undefined' && typeof globalThis.__sjdaSyncFabBadge === 'function')
        ? globalThis.__sjdaSyncFabBadge
        : (hostWin() && typeof hostWin().__sjdaSyncFabBadge === 'function' ? hostWin().__sjdaSyncFabBadge : null);
      if (!fn) return false;
      if (!mgrIsSub()) { fn(false, ''); return false; }
      const last = readOps().mgrLast;
      const err = (last && last.err) ? String(last.err).trim() : '';
      fn(!!err, err);
      return !!err;
    } catch (e) { return false; }
  }
  function mgrClearQueue() {
    mgrQueue.length = 0;
    mgrTimerFloorIdx = -1;
    mgrTimerFloorKey = '';
    if (mgrDrainTimer) { clearTimeout(mgrDrainTimer); mgrDrainTimer = null; }
  }
  function mgrScheduleMaintRecheck() {
    if (mgrDrainTimer || !mgrQueue.length) return;
    if (typeof maintBusy === 'undefined' || !maintBusy) return;
    mgrDrainTimer = setTimeout(() => {
      mgrDrainTimer = null;
      try { mgrDrainQueue(); } catch (e) {}
    }, 1000);
  }
  function mgrEnqueueFloor(idx) {
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    if (!Array.isArray(arr) || !arr.length) return false;
    const id = (idx == null) ? mgrLastAiIdx() : Number(idx);
    if (!(id >= 0 && id < arr.length) || !arr[id] || arr[id].is_user) return false;
    const key = weKey(arr[id]);
    try { const o = readOps(); if (o && o.patches && o.patches[key]) return false; } catch (e) {}
    if (mgrQueue.some((it) => it.key === key)) { mgrScheduleMaintRecheck(); return false; }
    while (mgrQueue.length >= MGR_QUEUE_MAX) mgrQueue.shift();
    mgrQueue.push({ key, idx: id, chatKey: orgChatKey(), metaRef: meta() });
    mgrScheduleMaintRecheck();
    return true;
  }
  function mgrDrainQueue() {
    if (mgrDrainTimer) return;
    if (!mgrIsSub() || mgrBusy || orgBusy || !mgrQueue.length) return;
    if (typeof maintBusy !== 'undefined' && maintBusy) {
      mgrScheduleMaintRecheck();
      return;
    }
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    let nextIdx = -1;
    while (mgrQueue.length) {
      const it = mgrQueue.shift();
      if (!mgrSameChat(it.chatKey, it.metaRef)) continue;
      let liveIdx = -1;
      for (let i = 0; i < arr.length; i++) {
        if (arr[i] && !arr[i].is_user && weKey(arr[i]) === it.key) { liveIdx = i; break; }
      }
      if (liveIdx < 0) continue; // 楼层已删或已编辑，自动跳过
      try { const o = readOps(); if (o && o.patches && o.patches[it.key]) continue; } catch (e) {}
      nextIdx = liveIdx;
      break;
    }
    if (nextIdx < 0) return;
    mgrDrainTimer = setTimeout(() => {
      mgrDrainTimer = null;
      try { mgrRunFloor(nextIdx, { manual: false }); } catch (e) {}
    }, 200);
  }

  function mgrIsOpeningOnly(arr, id) {
    return Number(id) === 0 && Array.isArray(arr) && !!(arr[0] && !arr[0].is_user) && !arr.some((m) => m && m.is_user);
  }
  function mgrOpeningOnlyNow() {
    try {
      const arr = ctx().chat || [];
      return arr.length > 0 && mgrIsOpeningOnly(arr, 0);
    } catch (e) { return false; }
  }
  function mgrCfg() {
    const def = { mode: 'main', rounds: MGR_DEFAULT_ROUNDS, tidyWithFloor: false, autoWriteWorld: true, autoWriteStory: true, retryOnBadFormat: true, skipOpeningFloor: true };
    try {
      const gs = globalStore();
      if (!gs) return def;
      const raw = gs.get(MGR_CFG_KEY);
      if (!raw) return def;
      const o = typeof raw === 'string' ? JSON.parse(raw) : raw;
      const r = Math.floor(Number(o && o.rounds));
      return {
        mode: (o && o.mode === 'sub') ? 'sub' : 'main',
        rounds: (r >= 1 && r <= MGR_MAX_ROUNDS) ? r : MGR_DEFAULT_ROUNDS,
        tidyWithFloor: !!(o && o.tidyWithFloor === true),
        autoWriteWorld: (o && typeof o.autoWriteWorld === 'boolean') ? o.autoWriteWorld : true,
        autoWriteStory: (o && typeof o.autoWriteStory === 'boolean') ? o.autoWriteStory : true,
        retryOnBadFormat: (o && typeof o.retryOnBadFormat === 'boolean') ? o.retryOnBadFormat : true,
        skipOpeningFloor: (o && typeof o.skipOpeningFloor === 'boolean') ? o.skipOpeningFloor : true,
      };
    } catch (e) { return def; }
  }
  function mgrCfgSave(patch) {
    const cur = mgrCfg();
    const has = (k) => patch && Object.prototype.hasOwnProperty.call(patch, k);
    const next = {
      mode: has('mode') ? (patch.mode === 'sub' ? 'sub' : 'main') : cur.mode,
      rounds: has('rounds')
        ? (Math.min(MGR_MAX_ROUNDS, Math.max(1, Math.floor(Number(patch.rounds)) || MGR_DEFAULT_ROUNDS)))
        : cur.rounds,
      tidyWithFloor: has('tidyWithFloor') ? !!patch.tidyWithFloor : cur.tidyWithFloor,
      autoWriteWorld: has('autoWriteWorld') ? !!patch.autoWriteWorld : cur.autoWriteWorld,
      autoWriteStory: has('autoWriteStory') ? !!patch.autoWriteStory : cur.autoWriteStory,
      retryOnBadFormat: has('retryOnBadFormat') ? !!patch.retryOnBadFormat : cur.retryOnBadFormat,
      skipOpeningFloor: has('skipOpeningFloor') ? !!patch.skipOpeningFloor : cur.skipOpeningFloor,
    };
    try { const gs = globalStore(); if (gs) gs.set(MGR_CFG_KEY, JSON.stringify(next)); } catch (e) {}
    return next;
  }
  function mgrIsSub() { return mgrCfg().mode === 'sub'; }
  /* 把当前模式同步到宿主/页面全局（index.js 读 globalThis.__sjdaMode 决定用主规则还是 books/sub 规则） */
  function mgrSyncModeGlobal() {
    const mode = mgrCfg().mode;
    try { hostWin().__sjdaMode = mode; } catch (e) {}
    try { window.__sjdaMode = mode; } catch (e) {}
    try { globalThis.__sjdaMode = mode; } catch (e) {}
    return mode;
  }
  function mgrSetMode(next) {
    const mode = next === 'sub' ? 'sub' : 'main';
    const prev = mgrCfg().mode;
    if (prev === mode) return mode;
    mgrModeEpoch++;
    mgrClearQueue();
    mgrCfgSave({ mode });
    mgrSyncModeGlobal();
    syncFabErrBadge();
    /* 切模式就「以当前设定为新基线」：旧模式留下的楼层补丁 / 整理批次不再参与重放，避免两套维护者混在一起 */
    try {
      const o = readOps();
      orgSealOps(o);
      o.basis = { base: normBase(readBase()), at: Date.now(), n: chatLen() };
      o.patches = {};
      o.dirPatches = {};
      writeOps(o);
    } catch (e) {}
    try { if (typeof hostWin().__sjdaExtApplyMode === 'function') hostWin().__sjdaExtApplyMode(); } catch (e) {}
    try { inject(); } catch (e) {}
    try { rerender(); } catch (e) {}
    return mode;
  }

  /* 固定分类/字段（从 CAT_DEFS 生成，避免与 Schema 漂移） */
  function mgrSchemaText() {
    const out = [];
    const promptLines = (name) => {
      const p = catPromptOverride(name);
      if (!p) return [];
      const ls = p.split('\n').map((x) => x.trim()).filter(Boolean);
      if (!ls.length) return [];
      const r = ['  【' + name + ' · 作者补充写法】'];
      ls.forEach((x) => r.push('    ' + x));
      return r;
    };
    for (const d of CAT_DEFS) {
      if (isCatOff(d.name)) continue;      // v6.0.0：停用分类不进管理员字段表（写了也会被引擎挡下）
      if (d.subFields) {
        for (const sub of (d.subs || [])) {
          const fs = d.subFields[sub] || [];
          const req = fs.filter((f) => f.req).map((f) => f.k);
          const opt = fs.filter((f) => !f.req && f.t !== 'rel' && f.k !== '长期规划').map((f) => f.k);
          out.push('  ' + d.name + '（类别:' + sub + '）必填：' + (req.join('、') || '无') + (opt.length ? '；可写：' + opt.join('、') : ''));
        }
      } else {
        const fs = d.fields || [];
        const req = fs.filter((f) => f.req).map((f) => f.k);
        const opt = fs.filter((f) => !f.req && f.t !== 'rel' && f.k !== '长期规划').map((f) => f.k);
        const bits = [];
        if (d.subs && d.subs.length) bits.push('类型:' + d.subs.join('/'));
        if (req.length) bits.push('必填：' + req.join('、'));
        if (opt.length) bits.push('可写：' + opt.join('、'));
        out.push('  ' + d.name + (bits.length ? '（' + bits.join('；') + '）' : ''));
      }
      for (const ln of promptLines(d.name)) out.push(ln);
    }
    if (!isCatOff('势力组织') && !isCatOff('地理环境')) {
      out.push('  归类边界（防误建）：学校 / 医院 / 警局 / 公司 / 教会 / 宗门等有师生、职员或成员编制的机构一律建入「势力组织」，需要地理归属时再用 = 机构｜地点｜位置 挂到「地理环境」；不要只建进「地理环境」，否则无法挂「隶属」关系。');
    }
    return out.join('\n');
  }
  function mgrSystemPrompt(task) {
    const dirOnly = task === 'dir';
    const cfg = mgrCfg();
    const tidy = !dirOnly && cfg.tidyWithFloor === true;
    const writeWorld = dirOnly || cfg.autoWriteWorld !== false;
    const writeStory = !dirOnly && cfg.autoWriteStory !== false;
    const god = readPlayMode() === 'god';
    const outSpec = dirOnly
      ? '只输出一个 <world_edit>…</world_edit> 区块（不要解释、不要输出区块外的其它文字）。没有可执行的方向改动就输出 <world_edit></world_edit>。'
      : (writeWorld && writeStory
        ? '按双分区格式依次输出 <world_edit>…</world_edit>（仅设定变更：+ / ~ / - / = / $ / ! / ?）与 <story_edit>…</story_edit>（仅剧情变更：@ 场景 / @ 事件）；空则留空块，不要解释、不要输出区块外文字。'
        : (writeWorld
          ? '只输出一个 <world_edit>…</world_edit> 区块（不要解释、不要输出区块外的其它文字）。没有值得记录的变化就输出 <world_edit></world_edit>。'
          : '只输出一个 <story_edit>…</story_edit> 区块（仅 @ 场景 / @ 事件；不要解释、不要输出区块外的其它文字）。没有剧情变化就输出 <story_edit></story_edit>。'));
    return [
      dirOnly
        ? '你是「世界基底」设定库的后台管理员；本次只负责**立即执行【设定方向 · 跟踪中】列出的方向**：按作者预先写好的方向把设定真的建出来 / 改到位。你只维护设定，不写剧情。'
        : (tidy
          ? '你是「世界基底」设定库的后台管理员，全权负责设定维护：主 AI 只写正文；每轮正文落定后，你把正文里新出现 / 新变化 / 新揭示的设定记进设定库，并在同一批里顺手整理整个设定库（触发词、关系）。你只维护设定，不写剧情。'
          : '你是「世界基底」设定库的后台管理员，负责增量维护设定与剧情记录：主 AI 只写正文；每轮正文落定后，你只把【本轮待处理楼层】新出现 / 新变化 / 新揭示的设定与剧情记下来，不扫描整理无关旧条目。你只维护记录，不写剧情。'),
      '',
      '【最高原则 · 最小改动】',
      dirOnly
        ? '1. 只处理【设定方向 · 跟踪中】列出的方向：按每条方向的要求把设定真的建出来 / 改到位（缺的用 + 新建、不符的用 ~ 改写）；不要处理最近对话里的其它新信息、不要顺手整理整库、不要预测或编造方向之外的内容。'
        : '1. 记录只认「【本轮待处理楼层】明确写到的事实 / 变化 / 新名字 / 新揭示」；普通意图或【剧情：…】下的设定 / 金钱 / 物品 / 事件一律以 **【AI 正文】最终实际落地结果** 为准（若用户输入中的计划或【剧情：…】与正文落地不同或未写出，以正文实际发生为准）。**唯一例外**：若出现置顶的 **【本轮作者钦定设定】**（来自用户本楼 `【设定：…】`），无论 AI 正文是否写透或提及，均须作为最高权威事实忠实结构化写入 `<world_edit>`（方案 A：不擅自脑补未提细节，缺必填写「不详」，除非作者明示“其余自补”；仍须遵守锁定 / 禁整 / 停用分类红线）。【前情参考】仅供理解上下文，严禁从中重复提取设定 / 事件 / 金钱变动；已存在且本轮没有新信息的条目不要重写、不要复述；不要预测剧情走向、不要脑补设定、不要为了填表编造。正文没写（且不在【本轮作者钦定设定】内）的一律不写。',
      '2. 正文写明的照原文写；不许用「不详 / 未知 / 不明 / 未知晓」覆盖已有明确值；仅新建时正文完全没提的必填才写「不详」。',
      dirOnly
        ? '3. 只做方向要求的事：建设类按条数与分类用 + 新建（已有能补全的可用 ~ 补全，原有条目不算进度）；修改类用 ~ 改写目标条目（只写要改的字段，其余保留）；自动判断类自己看现有条目决定 + 新建或 ~ 改写；需要的关系用 = / - = 补上；达成后写 ! 设定方向｜方向原文｜达成。不要记录最近对话里的其它新信息、不要顺手整理整库。'
        : (tidy
          ? '3. 整理与记录合并成一批（原「整理」功能已并入）：先记录本轮正文的新事实；再顺手整理整库——① 触发词：补齐该有的叫法、把冗余收敛为彼此不重叠的最短叫法；② 关系：补齐设定里已经明确写出但还缺的关系边、修正写反或写错的称谓、去掉重复边。整理只依据【设定库现状】/【条目目录】里能明确找到的依据，拿不准就不动；不要借整理改写已有条目的内容字段（内容只按本轮正文的新事实改）。'
          : '3. 本轮只做增量记录，不顺手整理整库：仅对本轮新建或修改的条目补全最短不重叠触发词与明确关系；不要扫描或改写本轮未涉及的旧条目（整库整理交给「整库维护」）。'),
      '4. 改已有条目只用 ~，只写本轮有新信息的字段（或要整理的 触发 / 粘性 / 停用 / 标题 / 上级 等控制项）；+ 只用于新建；删除用 -；关系用 = 行；解除关系用 - = …；玩家金钱/物品/负债用 $ 行；设定方向达成用 ! 行；拿不准用 ? 行。',
      '5. 标了「锁定」或「禁整」的条目不能改、不能删、关系也不能动；标了「停用」的当它不在场（不要改）。玩家条目的触发词不动；玩家条目不能删；玩家的名称、性别不能改。',
      '  长期规划：`长期规划` 由作者填写，不能改、不能删；`规划进展` 只在最后一条 AI 正文明确写到该角色在长期规划上有实际推进时，才用 ~ 分类｜标题｜规划进展:已发生的事实 更新（一句完整的事实，只写正文已经发生的事）；没有发生就不写，不写打算 / 下一步 / 计划要做；不得改 长期规划；不得让角色凭空出场或新增正文没有写的行动、地点、事件、结果；' + (god ? '正文没有写出的事不能写成进展。' : '玩家没有做过的事不能写成进展。'),
      '6. 单批最多 ' + MGR_MAX_OPS + ' 行、最多 ' + MGR_MAX_OPS + ' 条新增；宁缺勿滥：' + outSpec,
      '',
      '【写入格式】一行一条，全角｜分隔，字段写成 字段名:值（符号照抄，不认识的会被挡下）：',
      '+ 分类｜标题｜字段:值…              （新建条目；可加 类别/类型:…、触发:词1,词2、粘性:N、跟随:是）',
      '~ 分类｜标题｜字段:新值…            （修改已有条目，只写有变化的字段 / 控制项）',
      '  控制项（写在 + 或 ~ 行的字段位置）：触发:词1,词2（留空 = 清空触发词变常驻）；粘性:轮数(0-9)；停用:是/否；跟随:是/否；标题:新名（改名；触发词里的旧名自动跟随）；地理专用 上级:地名',
      '- 分类｜标题                        （删除条目；进回收站）',
      '= 甲｜乙｜甲称:称谓｜乙称:称谓       （关系；按下方八种写）',
      '- = 甲｜乙｜关系类型                 （解除关系）',
      '% 角色名｜秘密内容｜知晓:人1,人2      （新增/合并人物或玩家秘密；省略或「仅本人」= 仅本人；追加知晓人用 知晓+:人名；禁删秘密、动物无秘密）',
      '$ 金钱｜账户｜±金额                 （改已有账户余额，例：$ 金钱｜现金｜-30元；交易自检：买东西/点餐/缴费/打车/住店等消费或收款写出金额时，须与 $ 物品｜+ 成对输出，未点明具体账户可省写账户名用 $ 金钱｜-金额 走默认账户；余额不足会被挡下）',
      '$ 金钱｜+ 账户名｜币种｜余额:金额     （新建账户；币种照【玩家 · 金钱账户与币种】写；余额可省=0；若这笔钱来自已有账户，同批再写一行 $ 金钱｜原账户｜-金额 扣掉来源）',
      '$ 金钱｜~ 旧账户名｜改名:新账户名     （账户改名；余额与币种不变）',
      '$ 金钱｜- 账户名｜转入:目标账户       （删除账户；余额不为 0 必须写 转入:同币种另一已有账户，引擎把余额全额转入后删除；不写会被挡下，不能虚空删）',
      '$ 负债｜债主｜±金额｜说明:…          （正数=借入/增加，负数=还款；余额不足且正文演出赊账/欠款时写此行；只在正文明确发生借贷/还款/赊账时写）',
      '$ 物品｜+ 名称｜随身｜数量:1｜说明:…  （+ 加 / - 减 / ~ 改；位置写 位置:地点 或 随身；可选 器物:器物名；改位置另有 原位置:…）',
      '! 设定方向｜方向原文｜达成            （只有正文/设定确实达成该方向时才写）',
      '? 对象｜问题                         （拿不准要不要记时提问，不改设定）',
      '@ 场景｜时间:…｜地点:…｜在场:…｜备注:…（更新当前场景：只写有变化的字段，未写的字段保留；也可用 在场+:新入场人 / 在场-:离场人 增量调整；若发生跨年或日期跳跃，须把新纪年/日期写入 时间:…；角色「生日」仅正文明确交代时填写）',
      '@ 事件｜时间｜地点｜事件内容          （记本轮正文已演、会影响后续的 1–2 条大事；没有就不写）',
      '（除以上符号外不要写别的行，也不要写 # 行。）',
      '',
      '【分类与字段】（固定 8 类，不能增删改名；类别 / 类型 写在字段里）',
      mgrSchemaText(),
      (catsOffList().length
        ? '  已停用分类：' + catsOffList().join('、') + '（这些分类的提示词已关闭：不要用 + / ~ / - 写它们，也不要写涉及它们的关系；已有条目保留不动）'
        : '  所有分类均已启用。'),
      '  地理环境额外可写 上级:地名（地理是树：子条目挂上级下；位置只挂最具体一处，有下级就别再挂上级）',
      '',
      '【固定关系八种（方向错了会被挡下）】',
      '  角色关系：= 甲｜乙｜甲称:称谓｜乙称:称谓  （甲、乙都是 角色·人物；甲称=甲是乙的什么，乙称=乙是甲的什么；两个都要写）',
      '  常住地址：= 人物｜地理环境｜常住地址',
      '  归属：= 器物｜人物｜归属',
      '  隶属：= 人物｜势力组织｜甲称:身份/职位  （甲称必填）',
      '  位置：= 势力组织｜地理环境｜位置｜甲称:校区/方位  （甲称可空）',
      '  势力关系：= 势力组织｜势力组织｜甲称:称谓｜乙称:称谓  （两个都要写）',
      '  主人：= 角色·动物｜人物｜主人',
      '  关联：= 历史｜人物/势力组织/地理环境｜关联  （多个目标用英文逗号隔开）',
      '  解除：- = 甲｜乙｜关系类型',
      '  器物不能与器物连；世界规则 / 律法制度 / 力量体系不参与关系。',
      '  写入前自查：「隶属」的乙方必须是「势力组织」；若目标机构在「地理环境」，请先改建/提醒迁入「势力组织」再用「位置」挂地理。',
      '',
      '【触发词整理（原整理功能合并进来）】',
      '  - 触发词是正文里真会出现的叫法 / 别名（2–20 字，不用虚词 / 代词，不要与其他条目的标题完全相同）。',
      '  - 只留彼此不重叠的最短叫法：正文出现短词就会触发，包含短词的长词永远多余。已有「麦格」就不要再加「麦格教授」；已有长词而短词更常用，用 ~ …｜触发:麦格 收敛（同批也只留最短）。不同称呼（全名 / 姓氏 / 名字 / 昵称，如「麦格」「米勒娃」）互不包含才各留一个。',
      '  - 常驻 ↔ 触发要克制：给常驻条目加非空触发词会把它变成「提到才注入」；清空触发词会变常驻。除非设定明显只该在特定情境出现（或明显该常驻），否则别动。玩家条目常驻、没有触发词字段，不要写。',
      '  - ~ 行里不写 触发:… = 不动触发词；要清空写 触发:（冒号后留空）。',
      '',
      '【关系整理】',
      '  - 补齐：设定正文 / 条目目录里明确写了关系（如 归属 / 隶属 / 常住地址 / 主人 / 关联 / 位置），但关系里还没有 → 用 = 补上；同一对同类的边不重复加。',
      '  - 修正：称谓写反 / 明显笔误 → 先 - = 甲｜乙｜关系类型 删旧边，再用 = 重写（同批内可完成）；解除关系才用 - =；拿不准不删不改。',
      '  - 两端分类不符合 / 器物连器物 / 世界规则·律法制度·力量体系参与关系都会被挡下。',
      '',
      ...(god ? [
        '【主角条目（上帝模式：用户不扮演它，把它当普通角色；标题是 <user> 或角色名）】',
        '  - 可改字段（用 ~ 角色｜名字｜字段:新值）：性别、年龄、性格、种族、外貌、衣装、技能、爱好、习惯、性癖、补充、当前动作、内心想法、规划进展；名称可改但别随意动；触发词 / 控制项不要写；长期规划由作者填写，不能改。',
      ] : [
        '【玩家（特殊条目：角色·人物；标题是 <user> 或玩家名，面板「玩家」页的隐藏条目）】',
        '  - 可改字段（用 ~ 角色｜玩家名｜字段:新值；玩家名照【玩家】块标题或正文里的名字写）：年龄、性格、种族、外貌、衣装、技能、爱好、习惯、性癖、补充、当前动作、规划进展；玩家没有「内心想法」；玩家的名称、性别不可改；玩家条目的触发词不动；长期规划由作者填写，不能改。',
      ]),
      '  - 金钱（账户）：正文明确发生花钱 / 收钱 / 转账 / 付款时，用 $ 金钱｜账户名｜±金额 更新已有账户余额；账户名与金额单位必须照【玩家】块「金钱：账户 余额」或【玩家 · 金钱账户与币种】原样写（例：$ 金钱｜现金｜-30元）；余额不足会被挡下。',
      '  - 账户新建：正文明确开户 / 办银行卡 / 开新钱包时，用 $ 金钱｜+ 账户名｜币种｜余额:金额 新建（如 $ 金钱｜+ 银行卡｜人民币｜余额:0元；余额可省=0；币种必须是已有币种；若开户存入的钱来自某个已有账户，同批再写一行 $ 金钱｜原账户｜-金额 扣掉来源，引擎不会自动扣）。',
      '  - 账户改名：正文明确把某账户改名 / 换称呼时，用 $ 金钱｜~ 旧账户名｜改名:新账户名（余额与币种不变，不能与已有账户重名）。',
      '  - 账户删除：正文明确销户 / 注销银行卡 / 弃用账户时，用 $ 金钱｜- 账户名｜转入:另一已有同币种账户；余额不为 0 必须写 转入（引擎把余额全额转入后删除，不能虚空删）；余额为 0 可省略 转入；跨币种不能直接转入。',
      '  - 没有钱款变化 / 没有开户销户就不写；不能编造账户。',
      '  - 负债：只在正文明确出现借贷 / 还款时写 $ 负债｜债主｜±金额｜说明:…（正数=借入/增加，负数=还款）。',
      '  - 物品：正文明确获得 / 消耗 / 移动 / 改变物品时写 $ 物品｜+ 名称｜随身｜数量:1（+ 加 / - 减 / ~ 改；位置写 随身 或 位置:地点；改位置另有 原位置:…；可选 器物:器物名）。',
      '  - 玩家条目的关系照常用 = / - = 写（如常住地址 / 归属 / 隶属 / 角色关系）。',
      '',
      '【衣装（所有角色 · 玩家）】',
      '  - 衣装 = 某人此刻的穿着（如 碎花家居长裙、黑色风衣、校服）；新建角色时正文写了穿着可带上 衣装，没写可空（非必填）。',
      '  - 正文明确写到某人的衣着 / 换装变化（穿上、换上、披上、脱下、弄脏、破损、改扮、换回等）时，必须用 ~ 分类｜标题｜衣装:当前穿戴 更新（例：~ 角色｜莫莉·韦斯莱｜衣装:碎花家居长裙、~ 角色｜玩家名｜衣装:黑色风衣）；写当前这一身，不要写「换了衣服」这种过程；没有衣着变化不写；不要把衣服写进 外貌。',
      '【技能与秘密（仅限角色·人物与玩家；动物无此两项）】',
      '  - 技能 = 事实能力 / 专长 / 境界（纯文字无数值等级），正文明确展示/习得/变动时用 ~ 角色｜名｜技能:… 补写，没写不编造。',
      '  - 秘密 = 客观隐藏事实；仅在正文明确交代新秘密或有人明确得知秘密时写 % 角色名｜秘密内容｜知晓:人1,人2（追加知晓人优先用 % 角色名｜关键词｜知晓+:新知晓人，参考【活跃条目】已有秘密避免重复建条）；严禁编造或删除秘密。',
      '',
      '【习惯 / 性癖（人物 · 玩家；动物只有习惯，没有性癖）】',
      '  - 「习惯」= 长期稳定的日常小习惯 / 癖好（例：思考时爱转笔、睡前一定要喝茶、走路靠墙走）；「性癖」= 亲密关系里的长期偏好（只写人物与玩家；动物没有该字段，写性癖会被挡下）。',
      '  - 都非必填：新建角色 / 玩家时正文写到就带上（习惯 / 性癖）；正文明确揭示、改口或发生变化时用 ~ 角色｜标题｜习惯:… 或 ~ 角色｜标题｜性癖:… 覆盖（写稳定的倾向，不要写一次性的当下动作——那是当前动作）；没有写到不编造、不复述。',
      '',
      '【当前状态（' + (god ? '角色（含主角）' : '角色 · 玩家') + '）：当前动作 / 内心想法】',
      '  - 「当前动作」= 此刻正在做的事 / 处境（现场可见的客观事实；例：在图书馆查档案、重伤昏迷被关在医务室）；「内心想法」= 此刻心里的念头（未必说出口；写当下念头，不要复述性格）；两者都简短（二三十字以内），只写当下，不写过去经历、不写旁白。',
      '  - 正文明确写到某人的动作 / 处境 / 念头发生变化（出发、受伤、被俘、约定、改变主意、任务变更等）时，用 ~ 分类｜标题｜当前动作:… 或 ~ 分类｜标题｜内心想法:… 覆盖更新（写新的值，不是追加）；同批多人有变化就都写；没有变化不要每轮复述。',
      '  - 新建角色时正文写了当前动作 / 内心想法就带上（没写可空，非必填）。' + (god ? '主角（<user> 或角色名）也照此写。' : '玩家写 ~ 角色｜玩家名｜当前动作:…（玩家没有「内心想法」）。'),
      '',
      '【当前场景（@ 场景 行）】',
      '  - 当前场景 = 此刻的时间 / 地点 / 在场角色（角色·人物' + (god ? '；上帝模式主角按普通角色可写进在场' : '，不含玩家：玩家天然在场') + '）/ 备注（氛围、天气、特殊状况）。',
      '  - 正文明确写到时间推进、换地点、有人加入 / 离场等变化时，用 @ 场景｜… 更新（只写变化的字段，未写的字段保留原值；有人新入场优先用 在场+:角色名，离场优先用 在场-:角色名，换场全量替换才用 在场:…；要清空某字段写 字段:）。没有变化不要每轮复述。',
      '  - 「在场」只写「角色 · 人物」条目的标题（多个用 、 隔开）；' + (god ? '上帝模式主角也可写进在场；' : '不要写玩家名字、') + '不要写动物；名字不在条目里的会被忽略并记进反馈；不要为它新建条目。',
      '',
      '【事件流水（@ 事件 行）】',
      '  - 只记「本轮正文已演出来、且会影响后续剧情」的大事（每轮 0–2 条）：重要相遇 / 约定 / 冲突、获得或失去关键物品 / 线索、离开或到达某地、目标或关系发生转折等；日常寒暄、琐事、复述不记，已记过的不重复记，不把角色猜测或臆想写成已发生事实。',
      '  - 写法：@ 事件｜时间｜地点｜事件内容（一句话写清已演出结果或明确立下的未了约定；时间栏尽量写明确故事内锚点，正文避免无锚“昨天/明天”；建议 ≤80 字，上限 140 字）。',
      '  - **事件 ≠「历史」条目**：「历史」只记正文没演出来的旧背景 / 旧事；事件记的是正文正在推进的剧情流水。',
      '',
      '【例（只示范格式，不要照抄里面的名字）】',
      '<world_edit>',
      '+ 角色｜林知夏｜性别:女｜年龄:17｜性格:沉静｜种族:人类｜外貌:短发｜类别:人物｜触发:林知夏',
      '~ 角色｜沈砚｜年龄:20｜衣装:黑色风衣｜习惯:思考时爱转笔｜触发:沈砚',
      '~ 角色｜沈砚｜当前动作:在巷口等接应｜内心想法:接应的人怎么还没来',
      '= 沈砚｜林知夏｜甲称:同学｜乙称:同桌',
      '= 林知夏｜北京｜常住地址',
      '$ 金钱｜现金｜-30元',
      '</world_edit>',
      '<story_edit>',
      '@ 场景｜地点:茶馆二楼｜在场+:林知夏',
      '@ 事件｜夜晚｜茶馆二楼｜林知夏与沈砚约定明早汇合',
      '</story_edit>',
    ].join('\n');
  }

  function mgrStripEdit(s) {
    const raw = stripMvuBlocks(String(s == null ? '' : s));
    if (!raw) return '';
    try {
      return raw.replace(WE_SCAN_FENCE_RE, '\n').replace(WE_SCAN_BLOCK_RE, (m, code) => (code ? m : ''));
    } catch (e) { return raw; }
  }
  function mgrRecentDialogue(rounds) {
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    const take = arr.slice(-Math.max(2, rounds * 2));
    const out = [];
    for (const m of take) {
      if (!m) continue;
      const txt = mgrStripEdit(m.mes).trim();
      if (!txt) continue;
      out.push((m.is_user ? '【用户】\n' : '【AI 正文】\n') + txt);
    }
    return out.join('\n\n');
  }
  /* v6.6.0：管理员上下文里只列「当前在场」且写了长期规划的人物 / 玩家（与主 AI 注入同一在场口径；
   * 只在正文明确发生推进时更新「规划进展」，不改「长期规划」）。 */
  function mgrPlanContextText(base, lastAiText) {
    const lines = [];
    const st = readStory();
    const god = isGodMode();
    const pInj = playerInjectOn();
    const ids = ((st.scene && st.scene.present) || []).slice();
    const pl = playerOf(base);
    if (!god && pInj && pl && pl.id && ids.indexOf(pl.id) < 0) ids.push(pl.id);
    if (lastAiText) {
      const roleCat = ((base && base.cats) || []).find((c) => c && c.name === '角色');
      for (const it of ((roleCat && roleCat.items) || [])) {
        if (!it || it.rel || String(it.sub || '') !== '人物' || !isItemOn(it)) continue;
        if (it.player && !pInj) continue;
        if (ids.indexOf(it.id) >= 0) continue;
        const f = it.fields || {};
        const plan = String(f['长期规划'] == null ? '' : f['长期规划']).replace(/\s+/g, ' ').trim();
        const prog = String(f['规划进展'] == null ? '' : f['规划进展']).replace(/\s+/g, ' ').trim();
        if (!plan && !prog) continue;
        const toks = [];
        const t = String(it.title || '').trim();
        if (it.player && (isUserMacroName(t) || t === PLAYER_LEGACY_NAME)) {
          let pn = '';
          try { const w = curPersona(); pn = String((w && w.name) || '').trim(); } catch (e) {}
          if (!pn) { try { pn = String(ctx().name1 || '').trim(); } catch (e) {} }
          if (pn) toks.push(pn);
          if (god && Array.isArray(it.trigger)) {
            for (const tr of it.trigger) { const ts = String(tr || '').trim(); if (ts) toks.push(ts); }
          }
        } else {
          if (t) toks.push(t);
          if (Array.isArray(it.trigger)) {
            for (const tr of it.trigger) { const ts = String(tr || '').trim(); if (ts) toks.push(ts); }
          }
        }
        if (toks.some((tok) => tok && lastAiText.indexOf(tok) >= 0)) ids.push(it.id);
      }
    }
    const seen = {};
    for (const id of ids) {
      if (!id || seen[id]) continue;
      seen[id] = 1;
      const loc = findItemById(base, id);
      const it = loc && loc.item;
      if (!it || it.rel || loc.cat !== '角色' || String(it.sub || '') !== '人物' || !isItemOn(it)) continue;
      if (it.player && !pInj) continue;
      const f = it.fields || {};
      const plan = String(f['长期规划'] == null ? '' : f['长期规划']).replace(/\s+/g, ' ').trim();
      const prog = String(f['规划进展'] == null ? '' : f['规划进展']).replace(/\s+/g, ' ').trim();
      if (!plan && !prog) continue;
      let nm = String(it.title || '').trim() || (it.player ? PLAYER_DEFAULT_NAME : '（未命名人物）');
      if (it.player && (isUserMacroName(nm) || nm === PLAYER_LEGACY_NAME)) {
        let pn = '';
        try { const w = curPersona(); pn = String((w && w.name) || '').trim(); } catch (e) {}
        if (!pn) { try { pn = String(ctx().name1 || '').trim(); } catch (e) {} }
        if (pn) nm = pn;
      }
      const tag = it.player ? (god ? '主角' : '玩家') : '';
      lines.push('- ' + nm + (tag ? ('（' + tag + '）') : '') + '｜长期规划：' + (plan || '（未填）') + '｜当前规划进展：' + (prog || '（空）'));
    }
    if (!lines.length) return '';
    return '【人物长期规划（作者锁定；只记录已发生的进展）】\n'
      + '（只列当前在场及本轮正文出场人物。只有最后一条 AI 正文明确写到某个角色在长期规划上有实际推进 / 变化时，才写 ~ 分类｜标题｜规划进展:已发生的事实；没有发生就不写；不写「打算 / 下一步 / 准备去做」；不得改 长期规划；不得让角色凭空出场或新增正文没有写的行动、地点、事件、结果；'
      + (god ? '正文没有写出的事不能写成进展。' : '玩家没有做过的事不能写成进展。') + '）\n'
      + lines.join('\n');
  }
  function mgrFloorDialogueParts(rounds, floorIdx) {
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    const targetIdx = (floorIdx != null && arr[floorIdx]) ? Number(floorIdx) : mgrLastAiIdx();
    if (!(targetIdx >= 0 && targetIdx < arr.length) || !arr[targetIdx]) {
      return { historyText: mgrRecentDialogue(rounds), targetText: '', floorNum: 0, lastAiText: '', prevUserText: '', authorSettings: [], openingIncluded: false, openingText: '' };
    }
    const startTarget = (targetIdx > 0 && arr[targetIdx - 1] && arr[targetIdx - 1].is_user) ? targetIdx - 1 : targetIdx;
    const histTake = Math.max(0, (Math.max(1, Number(rounds) || MGR_DEFAULT_ROUNDS) - 1) * 2);
    let openingIncluded = false;
    let openingText = '';
    if (mgrCfg().skipOpeningFloor !== false && targetIdx > 0 && arr[0] && !arr[0].is_user) {
      const noEarlierAi = !arr.slice(1, targetIdx).some((m) => m && !m.is_user);
      if (noEarlierAi) {
        const key0 = weKey(arr[0]);
        let done0 = false;
        try {
          const o0 = readOps();
          done0 = !!((o0.patches && o0.patches[key0]) || o0.openingDoneKey === key0);
        } catch (e) {}
        const txt0 = mgrStripEdit(arr[0].mes).trim();
        if (!done0 && txt0) {
          openingIncluded = true;
          openingText = txt0;
        }
      }
    }
    const rawHistStart = Math.max(0, startTarget - histTake);
    const histSlice = histTake > 0
      ? arr.slice(rawHistStart, startTarget).filter((m, off) => !(openingIncluded && (rawHistStart + off) === 0))
      : [];
    const fmt = (m, isTarget) => {
      if (!m) return '';
      const txt = mgrStripEdit(m.mes).trim();
      if (!txt) return '';
      const userHdr = isTarget ? '【用户输入（普通意图 /【剧情】以 AI 正文为准；【设定】已单独置顶为最高权威）】\n' : '【用户】\n';
      return (m.is_user ? userHdr : '【AI 正文】\n') + txt;
    };
    const historyText = histSlice.map((m) => fmt(m, false)).filter(Boolean).join('\n\n');
    const coreTargetText = arr.slice(startTarget, targetIdx + 1).map((m) => fmt(m, true)).filter(Boolean).join('\n\n');
    const targetText = openingIncluded
      ? ('【开场白（第 0 楼 · 已定稿且尚未入库，请与本轮一并整理）】\n' + openingText + (coreTargetText ? ('\n\n' + coreTargetText) : ''))
      : coreTargetText;
    const lastAiText = (!arr[targetIdx].is_user) ? mgrStripEdit(arr[targetIdx].mes || '').trim() : '';
    const prevUserText = (startTarget < targetIdx && arr[startTarget]) ? mgrStripEdit(arr[startTarget].mes || '').trim() : '';
    const authorSettings = prevUserText ? extractInputTags(prevUserText, 'setting') : [];
    return { historyText, targetText, floorNum: targetIdx + 1, lastAiText, prevUserText, authorSettings, openingIncluded, openingText };
  }
  function mgrTieredBaseContext(base, lastAiText, prevUserText) {
    const hay = String(lastAiText || '') + '\n' + String(prevUserText || '');
    const activeIds = new Set();
    const pl = playerOf(base);
    if (pl && pl.id) activeIds.add(pl.id);
    try {
      const sc = readStory().scene || {};
      for (const id of (sc.present || [])) if (id) activeIds.add(String(id));
    } catch (e) {}
    const byId = {};
    const allItems = [];
    for (const c of (base.cats || [])) {
      for (const it of (c.items || [])) {
        if (!it || !it.id) continue;
        byId[it.id] = { cat: c.name, item: it };
        if (it.rel) continue;
        allItems.push({ cat: c.name, item: it });
        if (!isItemOn(it)) continue;
        const t = String(it.title || '').trim();
        const hitTitle = t && t !== PLAYER_DEFAULT_NAME && t !== PLAYER_LEGACY_NAME && hay.indexOf(t) >= 0;
        const hitTr = Array.isArray(it.trigger) && it.trigger.some((tr) => { const s = String(tr || '').trim(); return s && hay.indexOf(s) >= 0; });
        if (hitTitle || hitTr) activeIds.add(it.id);
      }
    }
    const seedIds = new Set(activeIds);
    for (const c of (base.cats || [])) {
      for (const it of (c.items || [])) {
        if (!it || !it.rel) continue;
        const a = String((it.rel && it.rel.a) || ''), b = String((it.rel && it.rel.b) || '');
        if (!a || !b) continue;
        const oa = byId[a], ob = byId[b];
        if (seedIds.has(a) && ob && ob.item && !ob.item.rel && !ob.item.lock && isItemOn(ob.item)) activeIds.add(b);
        if (seedIds.has(b) && oa && oa.item && !oa.item.rel && !oa.item.lock && isItemOn(oa.item)) activeIds.add(a);
      }
    }
    const subBase = {
      cats: (base.cats || []).map((c) => ({
        name: c.name,
        items: (c.items || []).filter((it) => {
          if (!it) return false;
          if (!it.rel) return activeIds.has(it.id);
          const ra = String((it.rel && it.rel.a) || ''), rb = String((it.rel && it.rel.b) || '');
          return activeIds.has(ra) && activeIds.has(rb);
        }),
      })),
      rels: Array.isArray(base.rels)
        ? base.rels.filter((r) => r && activeIds.has(String(r.a || '')) && activeIds.has(String(r.b || '')))
        : [],
    };
    const activeText = coreText(subBase, base, undefined, false, true);
    const idxLines = [];
    for (const x of allItems) {
      if (activeIds.has(x.item.id)) continue;
      if (isPlayerItem(x.item)) continue;
      const sub = String(x.item.sub || '').trim();
      const title = String(x.item.title || '').trim();
      if (!title) continue;
      const tr = Array.isArray(x.item.trigger) && x.item.trigger.length ? x.item.trigger.join(',') : '常驻';
      const tags = [];
      if (isCatOff(x.cat)) tags.push('分类已停用（提示词关闭，AI 不要写这类）');
      if (orgLockOf(x.item)) tags.push('禁整');
      if (x.item.lock === true) tags.push('锁定');
      if (x.item.on === false) tags.push('停用');
      const tagTxt = tags.length ? ('｜' + tags.join('｜')) : '';
      idxLines.push('- ' + x.cat + (sub ? ('·' + sub) : '') + '｜' + title + '｜' + tr + tagTxt);
    }
    return {
      activeText: activeText || '（本轮无在场/命中条目）',
      indexText: idxLines.length ? idxLines.join('\n') : '（无其他条目）',
    };
  }
  function mgrUserPrompt(task, floorIdx, baseOverride) {
    const dirOnly = task === 'dir';
    const cfg = mgrCfg();
    const tidy = !dirOnly && cfg.tidyWithFloor === true;
    const writeWorld = dirOnly || cfg.autoWriteWorld !== false;
    const writeStory = !dirOnly && cfg.autoWriteStory !== false;
    const base = baseOverride ? normBase(baseOverride) : normBase(readBase());
    const goals = (readGoals().list || []).filter(goalAlive);
    const dParts = dirOnly ? null : mgrFloorDialogueParts(cfg.rounds, floorIdx);
    const secs = [];
    if (!dirOnly && writeWorld && dParts && dParts.authorSettings && dParts.authorSettings.length) {
      const settingLines = dParts.authorSettings.map((txt, idx) => (idx + 1) + '. ' + txt);
      secs.push(
        '【本轮作者钦定设定（来自用户输入【设定：…】· 最高权威 · 必须入库）】\n'
        + '以下设定无论【AI 正文】是否写透或提及，均须忠实结构化写入 `<world_edit>`（方案 A：不擅自脑补未提细节，缺必填写「不详」，除非作者明示“其余自补”；已有条目用 ~ 只改写明字段，仍须遵守锁定 / 禁整 / 停用分类红线）：\n'
        + settingLines.join('\n')
      );
    }
    if (!dirOnly && !tidy) {
      const matchAi = dParts.lastAiText + (dParts.openingText ? ('\n' + dParts.openingText) : '');
      const tier = mgrTieredBaseContext(base, matchAi, dParts.prevUserText);
      secs.push('【设定库现状 · 在场与本轮相关条目（含玩家块）】\n' + tier.activeText);
      secs.push('【其余设定目录（精简索引；如本轮提及仍可用 ~ 修改）】\n' + tier.indexText);
    } else {
      const cat = orgCatalog(base);
      const fullText = coreText(base, base, undefined, false, true);   // keepPlayerInGod：管理员上下文在上帝模式下也要看到【玩家】块（金钱 / 物品）
      secs.push('【设定库现状 · 全部设定正文（含玩家块）】\n' + (fullText || '（设定库为空）'));
      secs.push(cat.text);
    }
    /* v6.0.0 P4：当前场景 + 最近事件（管理员写 @ 场景 / @ 事件 时要对照，避免漏改 / 重复记） */
    {
      const stM = readStory();
      const scM = stM.scene || {};
      const pNames = storySceneNames(base, scM.present);
      const scBits = [];
      if (scM.time) scBits.push('时间：' + scM.time);
      if (scM.place) scBits.push('地点：' + scM.place);
      if (pNames.length) scBits.push('在场：' + pNames.join('、'));
      if (scM.note) scBits.push('备注：' + scM.note);
      secs.push('【当前场景（@ 场景 行用；只有变化才写，未写的字段保留原值）】\n' + (scBits.length ? scBits.join(' ｜ ') : '（尚未记录）'));
      const idxM = storyBuildIndex(stM);
      const rootsM = storyRootSummaries(stM);
      let lastIntactM = null;
      for (let i = rootsM.length - 1; i >= 0; i--) {
        if (storyIsSumIntact(stM, rootsM[i], idxM)) { lastIntactM = rootsM[i]; break; }
      }
      if (lastIntactM && lastIntactM.text) {
        const lblM = lastIntactM.level === 2 ? ('前情总览' + (lastIntactM.seq || 1)) : ('第' + (lastIntactM.seq || 1) + '卷');
        const rngM = storySumRangeText(lastIntactM);
        const tailM = storySmartClip(String(lastIntactM.text || '').slice(-100), 100);
        secs.push('【上一卷衔接（仅作时间线参考，勿重复记录）】\n[' + lblM + (rngM ? ' · ' + rngM : '') + '] ' + tailM);
      }
      const evsM = (stM.events || []).slice(-12);
      const evTxt = evsM.length
        ? evsM.map((e) => '- ' + (e.floor ? ('第' + e.floor + '楼 ') : '') + '[' + [e.time, e.place].filter(Boolean).join(' · ') + '] ' + String(e.text || '').replace(/\s+/g, ' ')).join('\n')
        : '（尚未记录事件）';
      secs.push('【最近事件（已记录，不要重复记；@ 事件 行用）】\n' + evTxt);
    }
    if (!dirOnly) {
      const planCtx = mgrPlanContextText(base, dParts.lastAiText);
      if (planCtx) secs.push(planCtx);
    }
    /* v5.2.0 优化 3：把玩家币种与账户单独列清楚（新建 / 删除账户要照这里的币种名、账户名写） */
    {
      const plM = playerOf(base);
      if (plM) {
        const extM = normPlayerExt(plM.playerExt || {});
        const mnyM = extM.money;
        const curByIdM = {}; for (const c of mnyM.currencies) curByIdM[c.id] = c;
        const curTxt = mnyM.currencies.map((c) => c.name + '（' + (c.units || []).map((u) => u.name).join('/') + '）').join('、') || '（无）';
        const acctTxt = mnyM.accounts.map((a) => {
          const c = curByIdM[a.cur];
          return a.name + '（' + (c ? c.name + ' ' + fmtMoney(c, a.balance) : '币种缺失') + '）';
        }).join('、') || '（无）';
        secs.push('【' + (readPlayMode() === 'god' ? '主角' : '玩家') + ' · 金钱账户与币种（$ 金钱 行用）】\n币种：' + curTxt + '\n账户：' + acctTxt);
      }
    }
    if (goals.length) {
      const goalLine = (g) => {
        const label = g.cat ? ('分类「' + g.cat + (g.sub ? '·' + g.sub : '') + '」') : '';
        if (g.kind === 'build') {
          const pr = g.cat ? goalProgress(g) : null;
          const bits = ['建设'];
          if (label) bits.push(label);
          if (g.need) bits.push('要新增 ' + g.need + ' 条' + (pr ? ('（已新增 ' + pr.added + ' 条，还差 ' + Math.max(0, g.need - pr.added) + ' 条；原有条目不算进度）') : ''));
          else bits.push('条数不限');
          return '- ' + String(g.text || '') + '（' + bits.join('；') + '）';
        }
        if (g.kind === 'modify') {
          return '- ' + String(g.text || '') + '（修改' + (g.target ? ('：目标条目「' + g.target + '」') : '') + (label ? ('；' + label) : '') + '；改到位后写 ! 或由成功 ~ 自动标记）';
        }
        return '- ' + String(g.text || '') + '（自动判断' + (g.target ? ('：目标条目「' + g.target + '」') : '') + (label ? ('；' + label) : '') + '；自己决定 + 新建或 ~ 改写，满足后写 ! 设定方向｜方向原文｜达成）';
      };
      secs.push('【设定方向 · 跟踪中】\n' + goals.map(goalLine).join('\n'));
    }
    if (dirOnly) {
      secs.push('【最近对话（最近 ' + cfg.rounds + ' 轮）】\n' + (mgrRecentDialogue(cfg.rounds) || '（没有对话）'));
      secs.push('【任务 · 立即执行设定方向】\n只处理【设定方向 · 跟踪中】列出的方向（不要处理最近对话里的其它新信息、不要顺手整理整库）：① 建设类用 + 新建 / ~ 补全，达到目标条数（原有条目不算进度）；② 修改类用 ~ 改写目标条目（只写要改的字段）；③ 自动判断类自己决定 + 新建或 ~ 改写；④ 达成后写 ! 设定方向｜方向原文｜达成。单批最多 ' + MGR_MAX_OPS + ' 行 / ' + MGR_MAX_OPS + ' 条新增；没有可做的就输出空的 <world_edit></world_edit>。只输出一个 <world_edit>…</world_edit> 区块。');
    } else {
      if (dParts.historyText) {
        secs.push('【前情参考（只读 · 仅供理解上下文，严禁从此区重复提取设定/事件/金钱变动）】\n' + dParts.historyText);
      }
      secs.push('【本轮待处理楼层（第 ' + (dParts.floorNum || '?') + ' 楼 · 唯一写入依据）】\n' + (dParts.targetText || '（没有对话）'));
      const tasks = [];
      if (writeWorld) {
        tasks.push('① 按「最高原则 · 最小改动」在 <world_edit>…</world_edit> 里记录本轮新出现 / 新变化 / 新揭示的设定（改已有只用 ~，只写有新信息的字段；有人换装写 ~ 分类｜标题｜衣装:当前穿戴，新揭示 / 变化的习惯或性癖写 ~ 分类｜标题｜习惯:…（或 性癖:…，动物没有性癖），角色或玩家的「当前动作」/ 角色的「内心想法」变了写 ~ 分类｜标题｜当前动作:…（或 内心想法:…）；角色的长期规划有实际推进写 ~ 分类｜标题｜规划进展:已发生的事实（只写正文已发生的事；没发生不写；不得改 长期规划）；买卖/消费/收款务必成对核对 $ 金钱 与 $ 物品，玩家正文明确的花钱 / 收钱写 $ 金钱｜已有账户名｜±金额（或省写账户名 $ 金钱｜-金额）、开户写 $ 金钱｜+ 账户名｜币种｜余额:金额、改名写 $ 金钱｜~ 旧账户名｜改名:新名、销户写 $ 金钱｜- 账户名｜转入:另一同币种账户（余额不为 0 必须转入），物品用 $ 物品）');
        if (tidy) tasks.push('② 顺手整理整库（触发词只留彼此不重叠的最短叫法、补齐明确缺失或错误的关系），没有可整理的就不写');
        else tasks.push('② 本轮只记录本轮新出现 / 新变化 / 新揭示的设定与剧情，不顺手扫描整理无关旧条目（仅对本轮新建或修改的条目补全最短不重叠触发词与明确关系）');
      }
      if (writeStory) {
        tasks.push('③ 在 <story_edit>…</story_edit> 里写剧情变更：场景有变化（时间推进 / 换地点 / 有人加入离场）写 @ 场景｜…（只写变化字段，加入用 在场+:角色名，离场用 在场-:角色名）；本轮正文有影响后续的大事写 @ 事件｜时间｜地点｜事件内容（0–2 条）；没有就不写');
      }
      const fmtHint = (writeWorld && writeStory)
        ? '依次输出 <world_edit>…</world_edit> 和 <story_edit>…</story_edit> 两个区块（空则留空块，不要解释）。'
        : (writeWorld ? '只输出一个 <world_edit>…</world_edit> 区块（空则留空块）。' : '只输出一个 <story_edit>…</story_edit> 区块（空则留空块）。');
      tasks.push('④ 单批最多 ' + MGR_MAX_OPS + ' 行 / ' + MGR_MAX_OPS + ' 条新增，宁缺勿滥；' + fmtHint);
      secs.push('【任务】\n只处理【本轮待处理楼层】：' + tasks.join('；'));
    }
    return secs.join('\n\n');
  }
  function mgrStripFences(raw) {
    let txt = String(raw == null ? '' : raw)
      .replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '')
      .trim();
    const fenceM = txt.match(/^```[a-zA-Z0-9_-]*\s*\n([\s\S]*?)\n```$/);
    if (fenceM) txt = String(fenceM[1] || '').trim();
    return txt;
  }
  function mgrExtractSections(raw) {
    const txt = mgrStripFences(raw);
    if (!txt) return null;
    const wm = txt.match(/<world_edit\b[^>]*>([\s\S]*?)<\/world_edit>/i);
    const sm = txt.match(/<(?:story_edit|剧情编辑)\b[^>]*>([\s\S]*?)<\/(?:story_edit|剧情编辑)>/i);
    let worldBody = wm ? String(wm[1] || '') : null;
    let storyBody = sm ? String(sm[1] || '') : null;
    if (worldBody == null && storyBody == null) {
      const we = weExtract(txt);
      if (we != null) worldBody = we;
    }
    if (worldBody != null) {
      /* 向下兼容：若模型把 @ 行写进了 <world_edit> 内，照常分流进 storyBody */
      const wKeep = [];
      const sExtra = [];
      for (const ln of worldBody.split(/\r?\n/)) {
        if (isAtLine(ln)) sExtra.push(ln);
        else wKeep.push(ln);
      }
      if (sExtra.length) {
        worldBody = wKeep.join('\n');
        storyBody = [storyBody || '', sExtra.join('\n')].filter(Boolean).join('\n');
      }
    }
    if (worldBody == null && storyBody == null) {
      /* 兜底：模型没写标签，但整段就是若干行协议 */
      const lines = txt.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (lines.length && lines.every((l) => /^[+\-~＝=＃#？?！!＋－～$＄@＠]/.test(l))) {
        const wLines = [], sLines = [];
        for (const l of lines) { if (isAtLine(l)) sLines.push(l); else wLines.push(l); }
        worldBody = wLines.join('\n');
        storyBody = sLines.join('\n');
      } else {
        return null;
      }
    }
    return { worldBody: worldBody == null ? '' : worldBody, storyBody: storyBody == null ? '' : storyBody };
  }
  function mgrExtractBody(raw) {
    const sec = mgrExtractSections(raw);
    if (!sec) return null;
    return [sec.worldBody, sec.storyBody].map((x) => String(x || '').trim()).filter(Boolean).join('\n');
  }
  function mgrLastAiIdx() {
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    for (let i = arr.length - 1; i >= 0; i--) if (arr[i] && !arr[i].is_user) return i;
    return -1;
  }
  function mgrRecordSkips(r, msg, idx) {
    const tag = msg ? fbFloorTag(msg, idx) : { floor: '', mkey: '' };
    for (const s of (r && r.skip ? r.skip : [])) {
      try {
        const fb = readFb();
        const dup = fb.items.some((x) => x && x.state === 'open' && x.title === '未生效的记录' && String(x.raw || '') === String(s.raw || ''));
        if (dup) continue;
        fb.items.push(fbNewItem({
          kind: '挡', cat: '', title: '未生效的记录', raw: String(s.raw || ''),
          problem: String(s.why || '') + ' ｜ 原文：' + String(s.raw || '').slice(0, 120), at: chatLen(),
          floor: tag.floor, mkey: tag.mkey,
        }));
        writeFb({ v: 1, at: fb.at, runs: fb.runs, items: fb.items });
      } catch (e) {}
    }
  }
  /* 副 API 管理员同样要尊重「禁止整理」(orgLock)：勾了禁整的条目不能改 / 删 / 加同名，
   * 关系端点含禁整的也不能加删（返回原因即拦下；找不到条目则放行给 weApply 自己报错）。 */
  function mgrOrgLockBlock(base, op) {
    if (!op) return '';
    const sym = op.sym;
    const p = op.parts || [];
    try {
      if (sym === '~' || sym === '-' || sym === '+') {
        const rc = weResolveCat(p[0]);
        if (!rc || !rc.cat) return '';
        const t = String(p[1] || '').trim();
        if (!t) return '';
        const sub = weCatExplicitSub(p[0]) ? rc.sub : '';
        const loc = weLocateItem(base, rc.cat, t, sub);
        if (loc && loc.ok && loc.item) {
          if (loc.item.orgLock === true) {
            return '「' + String(loc.item.title || t) + '」标了「禁止整理」（禁整），副 API 管理员不改它';
          }
          if (sym === '-' && rc.cat === '地理环境') {
            const cObj = (base.cats || []).find((x) => x.name === '地理环境');
            const queue = [loc.item];
            const seen = new Set([loc.item.id]);
            while (queue.length) {
              const cur = queue.shift();
              for (const x of ((cObj && cObj.items) || [])) {
                if (x && x.parent === cur.id && !seen.has(x.id)) {
                  if (x.orgLock === true) {
                    return '子地理「' + String(x.title || '') + '」标了「禁止整理」（禁整），副 API 管理员不可连带删除';
                  }
                  seen.add(x.id);
                  queue.push(x);
                }
              }
            }
          }
        }
      } else if (sym === '=') {
        const aTok = String(p[0] || '').trim();
        const bTok = String(p[1] || '').trim();
        const bToks = /[,，、]/.test(bTok) ? bTok.split(/[,，、]/).map((x) => x.trim()).filter(Boolean) : [bTok];
        for (const tok of [aTok].concat(bToks)) {
          if (!tok) continue;
          const h = weRelResolve(base, tok);
          if (h && h.ok && h.item && (h.item.orgLock === true || h.item.lock === true)) {
            return '「' + String(h.item.title || tok) + '」标了「' + (h.item.orgLock === true ? '禁止整理' : '锁定') + '」，副 API 管理员不动与它相关的关系';
          }
        }
      }
    } catch (e) {}
    return '';
  }

  /* 对某条 AI 楼层跑一次副 API 管理。manual=true 忽略「已管理过」（强制重跑本层）。 */
  async function mgrRunFloor(idx, opts) {
    opts = opts || {};
    const manual = !!opts.manual;
    if (!mgrIsSub()) { if (manual) toast('warning', '当前是「主 API 写入」模式；切到副 API 接管后才用管理员。'); return { ok: false, why: 'not_sub' }; }
    if (orgBusy) { if (manual) toast('info', '正在整理，稍等…'); else mgrEnqueueFloor(idx); return { ok: false, why: 'busy' }; }
    if (typeof maintBusy !== 'undefined' && maintBusy) { if (manual) toast('info', '正在整库维护，稍等…'); else mgrEnqueueFloor(idx); return { ok: false, why: 'busy' }; }
    if (mgrBusy) { if (manual) toast('info', '正在管理，稍等…'); else mgrEnqueueFloor(idx); return { ok: false, why: 'busy' }; }
    if (isLegacyChat()) { if (manual) toast('warning', '旧结构（只读）不参与副 API 管理。'); return { ok: false, why: 'legacy' }; }
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    if (!Array.isArray(arr) || !arr.length) return { ok: false, why: 'empty_chat' };
    const id = (idx == null) ? mgrLastAiIdx() : Number(idx);
    if (!(id >= 0 && id < arr.length) || !arr[id] || arr[id].is_user) {
      if (manual) toast('info', '还没有可管理的 AI 回复。');
      return { ok: false, why: 'no_ai' };
    }
    const msg = arr[id];
    const key = weKey(msg);
    mgrBusy = true;
    mgrRunning = { floor: id + 1, at: Date.now() };
    try { if (panelRoot()) rerender(); } catch (e) {}
    const chatKey0 = orgChatKey();
    const metaRef0 = meta();
    const modeEpoch0 = mgrModeEpoch;
    try {
      const cfgRun = mgrCfg();
      if (!manual && cfgRun.skipOpeningFloor !== false && mgrIsOpeningOnly(arr, id)) {
        log('[副API管理] 第 0 楼为开场白且尚未开局，跳过自动整理');
        return { ok: true, skipped: true, why: 'opening_floor' };
      }
      const writeWorld = cfgRun.autoWriteWorld !== false;
      const writeStory = cfgRun.autoWriteStory !== false;
      if (!writeWorld && !writeStory) {
        if (manual) toast('info', '自动写设定与自动写剧情均已关闭。');
        return { ok: true, skipped: true, why: 'both_off' };
      }
      const o0 = readOps();
      if (!o0.basis) { o0.basis = { base: normBase(readBase()), at: Date.now(), n: chatLen() }; o0.patches = {}; o0.dirPatches = {}; writeOps(o0); }
      let forcedBase = null;
      if (o0.patches[key] && !opts.force) return { ok: true, skipped: true, why: 'already' };
      if (o0.patches[key] && opts.force) {
        const oSim = JSON.parse(JSON.stringify(o0));
        delete oSim.patches[key];
        const stPre = weRebuild(id, oSim) || { base: normBase(JSON.parse(JSON.stringify(readBase()))) };
        let baseNext = stPre.base;
        const dBatches0 = (oSim.dirPatches && Array.isArray(oSim.dirPatches[key])) ? oSim.dirPatches[key] : [];
        if (dBatches0.length) {
          baseNext = normBase(JSON.parse(JSON.stringify(baseNext)));
          weApplyDirBatches(baseNext, dBatches0);
        }
        forcedBase = baseNext;
      }
      if (o0.basis && !forcedBase) weAdoptExternal(o0, id);
      const baseSig0 = readBaseStableSig();
      const sceneAt0 = Number((readStory().scene || {}).at) || 0;
      let rawTxt = await orgCallModel(mgrSystemPrompt(), mgrUserPrompt('floor', id, forcedBase || null));
      if (!mgrIsSub() || mgrModeEpoch !== modeEpoch0) { log('[副API管理] 模式已切换，丢弃本次结果'); return { ok: false, why: 'mode_changed' }; }
      if (!mgrSameChat(chatKey0, metaRef0)) { log('[副API管理] 聊天已切换，丢弃本次结果'); return { ok: false, why: 'chat_changed' }; }
      arr = []; try { arr = ctx().chat || []; } catch (e) { arr = []; }
      if (!arr[id] || weKey(arr[id]) !== key) { log('[副API管理] 楼层内容已变，丢弃本次结果'); return { ok: false, why: 'floor_changed' }; }
      let sections = mgrExtractSections(rawTxt);
      if (!sections && cfgRun.retryOnBadFormat !== false && String(rawTxt || '').trim()) {
        try {
          const retrySys = '你是格式修正助手。只把输入内容整理为 <world_edit>…</world_edit> 和 <story_edit>…</story_edit> 两个区块（不要解释、不要输出区块外文字；没有则留空块）。';
          const retryUsr = '请严格按 <world_edit>…</world_edit>（设定变更）与 <story_edit>…</story_edit>（@ 场景 / @ 事件）格式重新输出以下内容：\n' + String(rawTxt).slice(0, 1200);
          rawTxt = await orgCallModel(retrySys, retryUsr);
          if (!mgrIsSub() || mgrModeEpoch !== modeEpoch0) return { ok: false, why: 'mode_changed' };
          if (!mgrSameChat(chatKey0, metaRef0)) return { ok: false, why: 'chat_changed' };
          arr = []; try { arr = ctx().chat || []; } catch (e) { arr = []; }
          if (!arr[id] || weKey(arr[id]) !== key) { log('[副API管理] 重试期间楼层内容已变，丢弃本次结果'); return { ok: false, why: 'floor_changed' }; }
          sections = mgrExtractSections(rawTxt);
        } catch (e) {}
      }
      const o = readOps();
      if (!o.basis) { o.basis = { base: normBase(readBase()), at: Date.now(), n: chatLen() }; o.patches = {}; o.dirPatches = {}; }
      if (!sections) {
        const err = '返回里没有 <world_edit> / <story_edit> 区块（' + String(rawTxt || '').slice(0, 80).replace(/\s+/g, ' ') + '）';
        o.mgrLast = { floor: id + 1, at: Date.now(), n: 0, worldN: 0, storyN: 0, sceneCh: false, evN: 0, skipN: 0, raw: 0, model: orgModelLabel(), err, briefs: [], skips: [] };
        writeOps(o);
        syncFabErrBadge();
        log('[副API管理] 失败：' + err);
        if (manual) toast('warning', '副 API 管理失败：' + err);
        return { ok: false, why: err };
      }
      const curBaseNow = normBase(readBase());
      const baseEditedWhileWaiting = readBaseStableSig() !== baseSig0;
      const sceneEditedWhileWaiting = (Number((readStory().scene || {}).at) || 0) !== sceneAt0;
      const st = forcedBase ? { base: forcedBase } : (weRebuild(id, o) || { base: normBase(JSON.parse(JSON.stringify(curBaseNow))) });
      /* v5.3.4：同一层重跑 → 先清掉这层上次留下的反馈 */
      fbDropFloorKeys([key]);
      /* v6.0.0 P4 / v6.10.0：同层重跑在拿到有效返回后才清掉上次记的事件与场景日志（失败无损） */
      if (!sceneEditedWhileWaiting) {
        try { storyDropFloorKeys([key]); } catch (e) {}
      }
      const ops = [];
      const atLines = [];
      if (writeWorld) {
        for (const ln of String(sections.worldBody || '').split(/\r?\n/)) {
          const one = weParseLine(ln);
          if (one) ops.push(one);
          else if (writeStory && isAtLine(ln)) atLines.push(ln);
        }
      }
      if (writeStory) {
        for (const ln of String(sections.storyBody || '').split(/\r?\n/)) {
          if (isAtLine(ln)) atLines.push(ln);
        }
      }
      const work = baseEditedWhileWaiting
        ? normBase(JSON.parse(JSON.stringify(curBaseNow)))
        : normBase(JSON.parse(JSON.stringify(forcedBase || st.base)));
      if (baseEditedWhileWaiting) log('[副API管理] 等待期间检测到手动编辑，基于最新设定增量合并');
      const preSkip = [];
      const allowedOps = [];
      for (const op of ops) {
        const why = mgrOrgLockBlock(work, op);
        if (why) { preSkip.push({ raw: op.raw, why }); continue; }
        allowedOps.push(op);
      }
      const r = allowedOps.length
        ? weApply(allowedOps, { allowAdd: true, manual: true, base: work, dry: true, layerKey: key, floor: id + 1, fbMkey: key, maxOps: MGR_MAX_OPS, maxNew: MGR_MAX_OPS })
        : { done: [], skip: [], changed: false };
      /* v6.0.0 P4 / v6.8.0：@ 场景 / @ 事件（存在 sjda_story，不进 base / 不进 patches） */
      const storySkips = [];
      let storyN = 0;
      let evN = 0;
      let sceneCh = false;
      const prevSceneTime = String(((readStory() || {}).scene || {}).time || '');
      {
        for (const ln of atLines) {
          const pp = storyAtParse(ln);
          if (!pp) {
            storySkips.push({ raw: ln, why: '不认识的 @ 行（只认 @ 场景 / @ 事件）' });
            continue;
          }
          if (pp.kind === 'scene' && sceneEditedWhileWaiting) {
            storySkips.push({ raw: ln, why: '等待期间已手动修改当前场景，跳过自动覆盖' });
            continue;
          }
          if (pp.kind === 'event' && evN >= 2) { storySkips.push({ raw: ln, why: '每轮最多记 2 条 @ 事件（超出已忽略）' }); continue; }
          let res;
          try { res = storyApplyAt(work, ln, { floor: String(id + 1), mkey: key }); } catch (e) { res = { applied: false, why: String((e && e.message) || e) }; }
          if (!res.applied) { storySkips.push({ raw: ln, why: res.why || '未应用' }); continue; }
          storyN++;
          if (pp.kind === 'scene') sceneCh = true;
          if (pp.kind === 'event') {
            evN++;
            try {
              const stTmp = readStory();
              const evLast = stTmp.events[stTmp.events.length - 1];
              let ch = false;
              if (evLast && !evLast.time && stTmp.scene.time) { evLast.time = stTmp.scene.time; ch = true; }
              if (evLast && !evLast.place && stTmp.scene.place) { evLast.place = stTmp.scene.place; ch = true; }
              if (ch) writeStory(stTmp);
            } catch (e) {}
          }
          for (const w of (res.warns || [])) storySkips.push({ raw: ln, why: w });
        }
      }
      /* v6.22.0：@ 场景 时间推进 → 自动生成标准 ~ 角色｜<名>｜年龄:<新值> 写入 work 与 r.done（随 o.patches 精确回滚） */
      let autoAgeN = 0;
      if (sceneCh && readAutoAge()) {
        try {
          const nextSceneTime = String(((readStory() || {}).scene || {}).time || '');
          if (nextSceneTime && nextSceneTime !== prevSceneTime) {
            const skipAgeSet = new Set();
            for (const d of r.done) {
              const rw = String((d && d.raw) || '');
              if (/^[~～]\s*角色\s*[｜|]/.test(rw) && /[｜|]\s*年龄\s*[:：]/.test(rw)) {
                const segs = rw.split(/[｜|]/);
                if (segs[1]) skipAgeSet.add(segs[1].trim());
                if (d.title) skipAgeSet.add(String(d.title).trim());
              }
            }
            const autoAge = buildAutoAgeOps(work, prevSceneTime, nextSceneTime, skipAgeSet);
            if (autoAge.ops.length) {
              const ar = weApply(autoAge.ops, { allowAdd: false, manual: true, base: work, dry: true, layerKey: key, floor: id + 1, fbMkey: key, maxOps: 100, maxNew: 0 });
              if (ar && ar.done && ar.done.length) {
                for (const x of ar.done) r.done.push(x);
                r.changed = true;
                autoAgeN = ar.done.length;
              }
            }
          }
        } catch (e) { warn('自动年龄联动异常', e); }
      }
      for (const s of preSkip) r.skip.push(s);
      for (const s of storySkips) r.skip.push(s);
      const worldN = r.done.length;
      const lines = r.done.map((x) => x.raw).filter(Boolean);
      const idxs = r.done.map((x) => x.idx);
      /* v6.22.0：交易漏扣审计（副 API 路径，仅在有账户且开关开启时触发；须在 nSkip 计算前 push） */
      try {
        if (isTradeRuleActive(work)) {
          const plT = playerOf(work);
          const mnyT = plT && plT.playerExt && plT.playerExt.money;
          const daT = mnyT ? resolveDefaultAccount(mnyT) : null;
          const cleanBodyT = mgrStripEdit(msg.mes);
          const tradeWarn = detectUnpaidTrade(cleanBodyT, lines, daT ? daT.name : '');
          if (tradeWarn && tradeWarn.suspect) {
            r.skip.push({ raw: tradeWarn.suggestRaw, why: tradeWarn.why });
          }
        }
      } catch (e) {}
      const nDone = worldN + storyN, nSkip = r.skip.length;
      if (r.changed || forcedBase) weCommit({ base: work });
      if (((ops.length || autoAgeN) && lines.length) || storyN) {
        o.patches[key] = { fp: weFp(msg, id), lines, idxs, at: Date.now(), src: 'sub', cap: MGR_MAX_OPS, model: orgModelLabel(), ...(forcedBase ? { dirsFirst: true } : {}), ...(!writeWorld ? { worldOff: true } : {}) };
      } else {
        o.patches[key] = { fp: weFp(msg, id), lines: [], idxs: [], at: Date.now(), src: 'sub', noop: true, cap: MGR_MAX_OPS, model: orgModelLabel(), ...(!writeWorld ? { worldOff: true } : {}) };
      }
      const briefs = [];
      for (const x of r.done) { const b = weFormatOpLabel(x.raw, x.title, x.updated).brief; if (b && briefs.indexOf(b) < 0) briefs.push(String(b).slice(0, 80)); }
      if (sceneCh) briefs.push('@ 场景已更新');
      if (autoAgeN) briefs.push('随时间上调 ' + autoAgeN + ' 位角色年龄');
      if (evN) briefs.push('@ 事件 ' + evN + ' 条');
      const skipBriefs = r.skip.slice(0, 6).map((x) => String(x.why || x.raw || '').slice(0, 120));
      o.last = { mesId: id, key: key, fp: weFp(msg, id), snap: '', at: Date.now(), n: nDone, skipN: nSkip, raw: ops.length, patched: lines.length, lines, src: 'sub' };
      if (id === 0) o.openingDoneKey = key;
      o.mgrLast = {
        floor: id + 1, at: Date.now(), n: nDone, worldN, storyN, sceneCh, evN, skipN: nSkip,
        raw: ops.length, model: orgModelLabel(), err: '',
        briefs: briefs.slice(0, 8), skips: skipBriefs,
      };
      try { weCompactOps(o, arr); } catch (e) {}
      writeOps(o);
      syncFabErrBadge();
      mgrRecordSkips(r, msg, id);
      try {
        if (ops.length || r.changed || storyN || nSkip) {
          diagPush({ k: 'r', f: id + 1, n: ops.length, ok: nDone, sk: nSkip, ch: (r.changed || storyN) ? 1 : 0, rb: (st && st.used) ? 1 : 0,
            d: briefs.slice(0, 6),
            s: r.skip.slice(0, 6).map((x) => ({ r: String(x.raw || '').slice(0, 90), w: String(x.why || '').slice(0, 140) })) });
        }
      } catch (e2) {}
      if (r.changed || storyN) {
        try { inject(); } catch (e) {}
        try { rerender(); } catch (e) {}
        log('[副API管理] 第 ' + (id + 1) + ' 楼：生效 ' + nDone + ' 条（设定 ' + worldN + ' · 剧情 ' + storyN + '）· 跳过 ' + nSkip + ' 条');
        if (manual) toast('success', '副 API 管理完成：生效 ' + nDone + ' 条' + (nSkip ? ('，跳过 ' + nSkip + ' 条（反馈页可查）') : ''));
      } else {
        log('[副API管理] 第 ' + (id + 1) + ' 楼：没有改动' + (nSkip ? ('（跳过 ' + nSkip + ' 条）') : ''));
        if (manual) toast('info', '副 API 管理完成：没有需要改动的地方' + (nSkip ? ('（跳过 ' + nSkip + ' 条）') : '') + '。');
      }
      try { storyMaybeAutoSummary(); } catch (e) {}
      return { ok: true, applied: !!(r.changed || storyN), done: nDone, worldN, storyN, sceneCh, evN, skipped: nSkip, story: storyN, lines };
    } catch (e) {
      if (!mgrSameChat(chatKey0, metaRef0)) return { ok: false, why: 'chat_changed' };
      const msgErr = String((e && e.message) || e).slice(0, 180);
      try {
        const oe = readOps();
        oe.mgrLast = { floor: id + 1, at: Date.now(), n: 0, worldN: 0, storyN: 0, sceneCh: false, evN: 0, skipN: 0, raw: 0, model: orgModelLabel(), err: msgErr, briefs: [], skips: [] };
        writeOps(oe);
        syncFabErrBadge();
      } catch (e2) {}
      warn('[副API管理] 失败：' + msgErr);
      if (manual) toast('warning', '副 API 管理失败：' + msgErr);
      return { ok: false, why: msgErr };
    } finally {
      mgrBusy = false;
      mgrRunning = null;
      try { if (panelRoot()) rerender(); } catch (e) {}
      mgrDrainQueue();
    }
  }
  /* v5.2.0 优化 4：「设定方向 · 立即执行」—— 用户拍板（设定方向走副 API 会晚一轮）。
   * 副模式下手动让管理员只执行跟踪中的方向（不记录最近对话 / 不顺手整理整库），立刻建/改设定。
   * 结果挂到锚点（最近一条 AI 楼层）的 dirPatches[key] 批次里，重放时紧跟该楼层补丁之后；
   * 推进基线 / 撤销 / 重跑本层时按同构规则一起处理（见 weRebuild / mgrRunFloor / weMarkBasis）。 */
  async function mgrRunDirections() {
    if (!mgrIsSub()) { toast('warning', '当前是「主 API 写入」模式：设定方向由主 AI 在下一轮按 <setting_goal> 执行；切到副 API 接管后可立即执行。'); return { ok: false, why: 'not_sub' }; }
    if (orgBusy) { toast('info', '正在整理，稍等…'); return { ok: false, why: 'busy' }; }
    if (typeof maintBusy !== 'undefined' && maintBusy) { toast('info', '正在整库维护，稍等…'); return { ok: false, why: 'busy' }; }
    if (mgrBusy) { toast('info', '管理员正在忙，稍等…'); return { ok: false, why: 'busy' }; }
    if (isLegacyChat()) { toast('warning', '旧结构（只读）不参与副 API 管理。'); return { ok: false, why: 'legacy' }; }
    const goals0 = readGoals().list.filter(goalAlive);
    if (!goals0.length) { toast('info', '没有跟踪中的设定方向。'); return { ok: false, why: 'no_goals' }; }
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    const anchorIdx = mgrLastAiIdx();
    const anchorMsg = (anchorIdx >= 0 && arr[anchorIdx]) ? arr[anchorIdx] : null;
    const anchorKey = anchorMsg ? weKey(anchorMsg) : '';
    mgrBusy = true;
    const chatKey0 = orgChatKey();
    const metaRef0 = meta();
    const modeEpoch0 = mgrModeEpoch;
    try {
      const o0 = readOps();
      if (!o0.basis) { o0.basis = { base: normBase(readBase()), at: Date.now(), n: chatLen() }; o0.patches = {}; o0.dirPatches = {}; writeOps(o0); }
      if (o0.basis) weAdoptExternal(o0, chatLen());   // 整库重放（含已有 dirPatches）对齐；不一致就以当前设定为新基线
      const rawTxt = await orgCallModel(mgrSystemPrompt('dir'), mgrUserPrompt('dir'));
      if (!mgrIsSub() || mgrModeEpoch !== modeEpoch0) { log('[副API管理·方向] 模式已切换，丢弃本次结果'); return { ok: false, why: 'mode_changed' }; }
      if (chatKey0 && orgChatKey() !== chatKey0) { log('[副API管理·方向] 聊天已切换，丢弃本次结果'); return { ok: false, why: 'chat_changed' }; }
      arr = []; try { arr = ctx().chat || []; } catch (e) { arr = []; }
      if (anchorKey) {
        const curAnchor = (anchorIdx >= 0 && arr[anchorIdx]) ? arr[anchorIdx] : null;
        if (!curAnchor || weKey(curAnchor) !== anchorKey) { log('[副API管理·方向] 锚点楼层内容已变，丢弃本次结果'); return { ok: false, why: 'floor_changed' }; }
      }
      const o = readOps();
      /* 等待期间若设定被手动改动（基线与当前不一致）→ 丢弃结果，避免覆盖用户手改 */
      if (o.basis) {
        const stChk = weRebuild(chatLen(), o);
        let curBaseSig = ''; try { curBaseSig = readBaseStableSig(); } catch (e) { curBaseSig = ''; }
        if (!stChk || !curBaseSig || weStable(stChk.base) !== curBaseSig) {
          const err0 = '设定在等待期间被修改，已丢弃本次方向执行结果';
          o.dirLast = { at: Date.now(), n: 0, skipN: 0, raw: 0, model: orgModelLabel(), err: err0 };
          writeOps(o);
          log('[副API管理·方向] ' + err0);
          try { rerender(); } catch (e) {}
          toast('warning', err0);
          return { ok: false, why: 'changed' };
        }
      }
      const body = mgrExtractBody(rawTxt);
      if (body == null) {
        const err = '返回里没有 <world_edit> 区块（' + String(rawTxt || '').slice(0, 80).replace(/\s+/g, ' ') + '）';
        o.dirLast = { at: Date.now(), n: 0, skipN: 0, raw: 0, model: orgModelLabel(), err };
        writeOps(o);
        log('[副API管理·方向] 失败：' + err);
        toast('warning', '设定方向执行失败：' + err);
        try { rerender(); } catch (e) {}
        return { ok: false, why: err };
      }
      const ops = [];
      for (const ln of String(body || '').split(/\r?\n/)) { const one = weParseLine(ln); if (one) ops.push(one); }
      const work = normBase(JSON.parse(JSON.stringify(readBase())));
      const preSkip = [];
      const allowedOps = [];
      for (const op of ops) {
        const why = mgrOrgLockBlock(work, op);
        if (why) { preSkip.push({ raw: op.raw, why }); continue; }
        allowedOps.push(op);
      }
      const seq = anchorKey ? (((o.dirPatches && Array.isArray(o.dirPatches[anchorKey])) ? o.dirPatches[anchorKey].length : 0) + 1) : 0;
      const layerKey = anchorKey ? ('dir|' + anchorKey + '|' + seq) : 'dir';
      const r = allowedOps.length
        ? weApply(allowedOps, { allowAdd: true, manual: true, base: work, dry: true, layerKey: layerKey, floor: anchorIdx >= 0 ? anchorIdx + 1 : '', fbMkey: anchorKey, maxOps: MGR_MAX_OPS, maxNew: MGR_MAX_OPS })
        : { done: [], skip: [], changed: false };
      for (const s of preSkip) r.skip.push(s);
      const nDone = r.done.length, nSkip = r.skip.length;
      const lines = r.done.map((x) => x.raw).filter(Boolean);
      const idxs = r.done.map((x) => x.idx);
      const modelLbl = orgModelLabel();
      if (r.changed) {
        weCommit({ base: work });
        if (anchorKey && lines.length) {
          const batch = { lines, idxs, layerKey, at: Date.now(), src: 'sub', cap: MGR_MAX_OPS, model: modelLbl };
          o.dirPatches = o.dirPatches || {};
          o.dirPatches[anchorKey] = (Array.isArray(o.dirPatches[anchorKey]) ? o.dirPatches[anchorKey] : []).concat([batch]);
        } else if (!anchorKey) {
          /* 没有任何 AI 楼层可挂载：直接把结果定为新基线（从下一楼起按它重放） */
          o.basis = { base: normBase(JSON.parse(JSON.stringify(work))), at: Date.now(), n: chatLen() };
          o.patches = {};
          o.dirPatches = {};
        }
      }
      o.dirLast = { at: Date.now(), floor: anchorIdx >= 0 ? anchorIdx + 1 : 0, n: nDone, skipN: nSkip, raw: ops.length, model: modelLbl, err: '' };
      writeOps(o);
      mgrRecordSkips(r, anchorMsg, anchorIdx);
      try {
        if (ops.length || r.changed || nSkip) {
          const briefs = [];
          for (const x of r.done) { const b = weFormatOpLabel(x.raw, x.title, x.updated).brief; if (b && briefs.indexOf(b) < 0) briefs.push(b); }
          diagPush({ k: 'r', f: anchorIdx >= 0 ? anchorIdx + 1 : 0, n: ops.length, ok: nDone, sk: nSkip, ch: r.changed ? 1 : 0, rb: 0,
            d: briefs.slice(0, 6).map((x) => String(x).slice(0, 80)),
            s: r.skip.slice(0, 6).map((x) => ({ r: String(x.raw || '').slice(0, 90), w: String(x.why || '').slice(0, 140) })) });
        }
      } catch (e2) {}
      try { inject(); } catch (e) {}
      try { rerender(); } catch (e) {}
      if (r.changed) {
        log('[副API管理·方向] 立即执行：生效 ' + nDone + ' 条 · 跳过 ' + nSkip + ' 条');
        toast('success', '设定方向执行完成：生效 ' + nDone + ' 条' + (nSkip ? ('，跳过 ' + nSkip + ' 条（反馈页可查）') : ''));
      } else {
        log('[副API管理·方向] 立即执行：没有可执行的改动' + (nSkip ? ('（跳过 ' + nSkip + ' 条）') : ''));
        toast('info', '设定方向执行完成：没有可执行的改动' + (nSkip ? ('（跳过 ' + nSkip + ' 条）') : '') + '。');
      }
      return { ok: true, applied: !!r.changed, done: nDone, skipped: nSkip, lines };
    } catch (e) {
      if (!mgrSameChat(chatKey0, metaRef0)) return { ok: false, why: 'chat_changed' };
      const msgErr = String((e && e.message) || e).slice(0, 180);
      try {
        const oe = readOps();
        oe.dirLast = { at: Date.now(), n: 0, skipN: 0, raw: 0, model: orgModelLabel(), err: msgErr };
        writeOps(oe);
        try { rerender(); } catch (e2) {}
      } catch (e2) {}
      warn('[副API管理·方向] 失败：' + msgErr);
      toast('warning', '设定方向执行失败：' + msgErr);
      return { ok: false, why: msgErr };
    } finally {
      mgrBusy = false;
      mgrDrainQueue();
    }
  }
  function mgrAfterMessage(opts) {
    if (!mgrIsSub()) return;
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    const id = (opts && opts.idx != null) ? Number(opts.idx) : mgrLastAiIdx();
    const valid = (id >= 0 && id < arr.length && arr[id] && !arr[id].is_user);
    const curKey = valid ? weKey(arr[id]) : '';
    const isBusy = mgrBusy || orgBusy || (typeof maintBusy !== 'undefined' && maintBusy);
    if (isBusy) {
      if (valid) mgrEnqueueFloor(id);
      return;
    }
    if (mgrTimer) {
      if (mgrTimerFloorKey && curKey && mgrTimerFloorKey !== curKey && mgrTimerFloorIdx >= 0) {
        if (valid) mgrEnqueueFloor(id);
        return;
      }
      clearTimeout(mgrTimer);
      mgrTimer = null;
    }
    mgrTimerFloorIdx = valid ? id : -1;
    mgrTimerFloorKey = curKey;
    const waitMs = (opts && Number.isFinite(Number(opts.delayMs)) && Number(opts.delayMs) >= 0) ? Number(opts.delayMs) : MGR_DELAY_MS;
    const chatKey0 = orgChatKey();
    mgrTimer = setTimeout(() => {
      const targetIdx = mgrTimerFloorIdx;
      mgrTimer = null;
      mgrTimerFloorIdx = -1;
      mgrTimerFloorKey = '';
      try {
        if (!mgrIsSub()) return;
        if (chatKey0 && orgChatKey() !== chatKey0) return;
        mgrRunFloor(targetIdx >= 0 ? targetIdx : null, { manual: false });
      } catch (e) {}
    }, waitMs);
  }
  function mgrUndoFloor(idx) {
    const id = (idx == null) ? mgrLastAiIdx() : Number(idx);
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    if (!(id >= 0 && id < arr.length) || !arr[id]) return { ok: false, why: 'no_ai' };
    const o = readOps();
    const key = weKey(arr[id]);
    const hasStory = (() => {
      try {
        const stU = readStory();
        return (stU.events || []).some((e) => e && String(e.mkey || '') === key)
          || (stU.sceneLog || []).some((x) => x && String(x.mkey || '') === key);
      } catch (e) { return false; }
    })();
    if (!o.patches[key] && !hasStory && !(id === 0 && o.openingDoneKey === key)) return { ok: false, why: 'no_patch' };
    const w = hostWin();
    if (w && typeof w.confirm === 'function' && !w.confirm('撤销第 ' + (id + 1) + ' 楼的副 API 管理结果？（回到本层之前的设定）')) return { ok: false, why: 'cancelled' };
    if (o.patches[key]) delete o.patches[key];
    if (o.dirPatches && o.dirPatches[key]) delete o.dirPatches[key];
    if (id === 0 && o.openingDoneKey === key) delete o.openingDoneKey;
    const st = weRebuild(chatLen(), o);
    if (st) { WE_AI_WRITING = true; try { writeBase(st.base); } finally { WE_AI_WRITING = false; } }
    try { fbDropFloorKeys([key]); } catch (e) {}
    try { storyDropFloorKeys([key]); } catch (e) {}
    if (o.mgrLast && Number(o.mgrLast.floor) === id + 1) o.mgrLast = Object.assign({}, o.mgrLast, { n: 0, worldN: 0, storyN: 0, sceneCh: false, evN: 0, skipN: 0, undo: true, at: Date.now() });
    writeOps(o);
    try { inject(); } catch (e) {}
    try { rerender(); } catch (e) {}
    return { ok: true };
  }

  /* 独立「配置」页（用户 22:25 拍板：不与设置抽屉混在一起）：
   *   设定维护模式（主 API 写入 / 副 API 接管）+ 副 API 模型 / 破限 / 旧版自动整理 / 最近记录。 */
  function cfgPageHtml() {
    const cfg = mgrCfg();
    const sub = cfg.mode === 'sub';
    const o = readOps();
    const ml = o.mgrLast || null;
    let statusHtml = '';
    if (sub) {
      statusHtml = ml
        ? '<div class="sjda-formhint sjda-mgrlast" data-sjda-mgrlast="1">最近一次管理：' + (ml.floor ? ('第 ' + ml.floor + ' 楼 · ') : '') + esc(agoText(ml.at))
          + (ml.err ? (' · <b class="sjda-direrr">失败：' + esc(String(ml.err).slice(0, 100)) + '</b>') : (' · 生效 ' + (ml.n || 0) + ' 条' + (ml.skipN ? (' · 跳过 ' + ml.skipN + ' 条（反馈页可查）') : '') + (ml.undo ? ' · 已撤销本层' : '')))
          + (ml.model ? (' · ' + esc(String(ml.model))) : '') + '</div>'
        : '<div class="sjda-formhint sjda-mgrlast" data-sjda-mgrlast="1">还没有管理记录。</div>';
    }
    return '<div class="sjda-cfgpage" data-sjda-cfgpage="1">'
      + '<div class="sjda-cfgcard">'
      + '<div class="sjda-sheetnote sjda-cfgnote">设定维护方式（全局设置，不随设定导出）。'
      + '<b>主 API 写入</b> = 沿用现状：主 AI 在正文末尾输出 &lt;world_edit&gt;。'
      + '<b>副 API 接管</b> = 主 AI 只写正文，每轮回复落定后由副 API 管理员按双分区协议（&lt;world_edit&gt; + &lt;story_edit&gt;）自动记录设定变更与剧情场景 / 事件（单批最多 ' + MGR_MAX_OPS + ' 行，默认只做增量记录，整库整理交给「整库维护」，也可在下方开启每轮顺手整理）；人物的「长期规划」由你填写，管理员只在正文明确发生推进时更新「规划进展」（只记已发生，不改长期规划）。</div>'
      + '<div class="sjda-field" data-sjda-mgrbox="1"><label class="sjda-flabel">设定维护模式</label>'
      + '<label class="sjda-mgrpick"><input type="radio" name="sjda-mgrmode" data-sjda-mgrmode="1" value="main"' + (!sub ? ' checked' : '') + '><span><b>主 API 写入（现状）</b>：主 AI 在正文末尾写 &lt;world_edit&gt;；规则 01/02/03 为写入协议版。</span></label>'
      + '<label class="sjda-mgrpick"><input type="radio" name="sjda-mgrmode" data-sjda-mgrmode="1" value="sub"' + (sub ? ' checked' : '') + '><span><b>副 API 接管（每轮自动）</b>：主 AI 只写正文（不注入 &lt;world_edit_rule&gt; / 设定方向 / 玩家维护提示）；每轮 AI 回复落定后管理员自动增量记录设定与剧情；删楼 / 编辑 / swipe 自动回退本层改动与场景。</span></label>'
      + (sub
        ? (() => {
            return '<div class="sjda-frow">'
              + '<span class="sjda-formhint">最近对话轮数</span><input class="sjda-input" type="number" min="1" max="' + MGR_MAX_ROUNDS + '" data-sjda-mgrrounds="1" value="' + cfg.rounds + '" style="width:84px;flex:0 0 auto;margin-bottom:0">'
              + '<span class="sjda-formhint">（前情参考与本轮待处理楼层硬隔离）</span></div>'
              + '<div class="sjda-mgrchecks">'
              + '<label class="sjda-mgrpick"><input type="checkbox" data-sjda-mgrworld="1"' + (cfg.autoWriteWorld !== false ? ' checked' : '') + '><span>自动写设定（&lt;world_edit&gt;）</span></label>'
              + '<label class="sjda-mgrpick"><input type="checkbox" data-sjda-mgrstory="1"' + (cfg.autoWriteStory !== false ? ' checked' : '') + '><span>自动写剧情场景 / 事件（&lt;story_edit&gt;）</span></label>'
              + '<label class="sjda-mgrpick"><input type="checkbox" data-sjda-mgrtidy="1"' + (cfg.tidyWithFloor ? ' checked' : '') + '><span>每轮顺手整理整库（默认关；关时仅增量记录，整库整理交给「整库维护」）</span></label>'
              + '<label class="sjda-mgrpick"><input type="checkbox" data-sjda-mgrretry="1"' + (cfg.retryOnBadFormat !== false ? ' checked' : '') + '><span>格式失守时自动纠偏重试 1 次</span></label>'
              + '<label class="sjda-mgrpick"><input type="checkbox" data-sjda-mgrskip0="1"' + (cfg.skipOpeningFloor !== false ? ' checked' : '') + '><span>跳过开场白（第 0 楼）自动整理（默认开；选好开场白发出首条消息后自动并入首轮一并整理，也可点「管理本层」提前整理）</span></label>'
              + '</div>'
              + statusHtml
              + '<div class="sjda-itemrelacts"><button class="sjda-btn" data-sjda-mgrnow="1">立即管理本层</button><button class="sjda-btn" data-sjda-mgrundo="1">撤销本层管理</button><button class="sjda-btn" data-sjda-mgrcatchup="1">检查漏同步楼层</button></div>'
              + '<div class="sjda-formhint">切换模式会把当前设定定为新基线（之前的楼层补丁 / 整理批次不再回退）。删楼回退按楼层生效（含场景日志）；删除条目进「最近删除」回收站。单批最多 ' + MGR_MAX_OPS + ' 行 / ' + MGR_MAX_OPS + ' 条新增。</div>';
          })()
        : '')
      + '</div></div>'
      + '<div class="sjda-cfgcard">'
      + '<div class="sjda-secthead"><span class="sjda-secttitle">' + (sub ? '副 API 管理员 · 模型 / 破限' : '整理模型 / 破限（旧版整理）') + '</span></div>'
      + orgSheetHtml()
      + '</div></div>';
  }

  /* ---------- v6.14.0：副 API 漏层检测与按需区间补录（严禁向聊天楼层挂微胶囊） ---------- */
  const mgrCatchupState = { running: false, stopReq: false, total: 0, done: 0, curFloor: 0, ok: 0, fail: 0, errs: [] };
  function mgrScanMissingFloors() {
    const arr = ctx().chat;
    const chat = Array.isArray(arr) ? arr : [];
    const o = readOps();
    const patches = (o && o.patches && typeof o.patches === 'object') ? o.patches : {};
    const cfg = mgrCfg();
    const hasUser = chat.some((m) => m && m.is_user && !m.is_system);
    const aiIndices = [];
    for (let i = 0; i < chat.length; i++) {
      const m = chat[i];
      if (!m || m.is_user || m.is_system) continue;
      const body = stripWorldEditForScan(String(m.mes == null ? '' : m.mes)).trim();
      if (!body) continue;
      aiIndices.push(i);
    }
    const firstNonZeroAi = aiIndices.find((idx) => idx > 0);
    const firstNonZeroKey = (firstNonZeroAi != null && chat[firstNonZeroAi]) ? weKey(chat[firstNonZeroAi]) : '';
    const firstNonZeroPatched = !!(firstNonZeroKey && patches[firstNonZeroKey]);

    const missing = [];
    let synced = 0;
    for (const i of aiIndices) {
      const m = chat[i];
      const key = weKey(m);
      if (!key) continue;
      if (patches[key]) { synced++; continue; }
      if (i === 0 && cfg.skipOpeningFloor !== false) {
        if (!hasUser || o.openingDoneKey === key || firstNonZeroPatched) continue;
      }
      const raw = stripWorldEditForScan(String(m.mes == null ? '' : m.mes)).replace(/\s+/g, ' ').trim();
      missing.push({ idx: i, floor: i + 1, key, preview: raw.slice(0, 60) });
    }
    return { missing, synced, totalAi: aiIndices.length };
  }
  function mgrStopCatchup() {
    if (!mgrCatchupState.running) return;
    mgrCatchupState.stopReq = true;
    try { paintCatchupSheet(); } catch (e) {}
  }
  function catchupBodyHtml() {
    const scan = mgrScanMissingFloors();
    const st = mgrCatchupState;
    const prog = st.running
      ? '<div class="sjda-catchupprog">正在补录第 <b>' + (st.curFloor || '?') + '</b> 楼（' + st.done + ' / ' + st.total + '）· 成功 ' + st.ok + ' · 失败 ' + st.fail + (st.stopReq ? '（正在停止…）' : '') + '</div>'
      : (st.total > 0 && st.done > 0
        ? '<div class="sjda-catchupprog">上次补录：完成 ' + st.done + '/' + st.total + ' · 成功 ' + st.ok + ' · 失败 ' + st.fail + '</div>'
        : '');
    const listHtml = scan.missing.length
      ? scan.missing.map((it) =>
          '<label class="sjda-mgrpick" style="margin:4px 0"><input type="checkbox" data-sjda-catchidx="' + it.idx + '" checked>'
          + '<span><b>第 ' + it.floor + ' 楼</b>：' + esc(it.preview || '（空）') + '</span></label>'
        ).join('')
      : '<div class="sjda-relempty">✅ 未发现漏同步楼层（已同步 ' + scan.synced + ' / ' + scan.totalAi + ' 层）。</div>';
    return '<div class="sjda-sheetnote" style="margin-top:0">按楼层升序逐层调用 <code>mgrRunFloor</code> 补录（不会向聊天区挂载任何微胶囊）。已跳过未开局/已并入第 0 楼。已同步 <b>' + scan.synced + '</b> 层 · 漏同步 <b>' + scan.missing.length + '</b> 层。</div>'
      + prog
      + (scan.missing.length
        ? '<div class="sjda-itemrelacts" style="margin-bottom:6px">'
          + '<button type="button" class="sjda-mini" data-sjda-catchsel="all">全选</button>'
          + '<button type="button" class="sjda-mini" data-sjda-catchsel="5">最近 5 楼</button>'
          + '<button type="button" class="sjda-mini" data-sjda-catchsel="10">最近 10 楼</button>'
          + '<button type="button" class="sjda-mini" data-sjda-catchsel="none">清空</button>'
          + '</div>'
        : '')
      + '<div class="sjda-catchuplist">' + listHtml + '</div>';
  }
  function catchupFootBtnHtml() {
    return mgrCatchupState.running
      ? '<button class="sjda-btn sjda-mini-danger" data-sjda-catchstop="1">停止补录</button>'
      : '<button class="sjda-btn sjda-btn-primary" data-sjda-catchrun="1">开始按序补录</button>';
  }
  function paintCatchupSheet() {
    const sh = sheetEl();
    if (!sh) return;
    const body = sh.querySelector('[data-sjda-catchupwrap="1"]');
    if (body) body.innerHTML = catchupBodyHtml();
    const foot = sh.querySelector('[data-sjda-catchupfoot="1"]');
    if (foot) foot.innerHTML = catchupFootBtnHtml();
  }
  function openCatchupSheet() {
    openSheet({
      title: '副 API 漏层检测与补录',
      body: '<div data-sjda-catchupwrap="1">' + catchupBodyHtml() + '</div>',
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">关闭</button>'
        + '<span data-sjda-catchupfoot="1">' + catchupFootBtnHtml() + '</span>',
    });
  }
  async function mgrRunCatchup(indices) {
    if (mgrCatchupState.running) { toast('info', '正在补录中，请等待或点停止。'); return { ok: false, why: 'running' }; }
    if (typeof maintBusy !== 'undefined' && maintBusy) { toast('warning', '整库维护正在运行，请稍后。'); return { ok: false, why: 'maint_busy' }; }
    if (mgrRunning) { toast('warning', '副 API 正在处理楼层，请稍后。'); return { ok: false, why: 'mgr_busy' }; }
    const uniq = Array.from(new Set((Array.isArray(indices) ? indices : []).map((x) => Math.floor(Number(x))).filter((x) => Number.isFinite(x) && x >= 0))).sort((a, b) => a - b);
    if (!uniq.length) { toast('info', '请先勾选要补录的楼层。'); return { ok: false, why: 'empty' }; }
    const chatKey0 = orgChatKey();
    const metaRef0 = meta();
    mgrCatchupState.running = true;
    mgrCatchupState.stopReq = false;
    mgrCatchupState.total = uniq.length;
    mgrCatchupState.done = 0;
    mgrCatchupState.curFloor = 0;
    mgrCatchupState.ok = 0;
    mgrCatchupState.fail = 0;
    mgrCatchupState.errs = [];
    try { paintCatchupSheet(); } catch (e) {}
    try {
      for (const idx of uniq) {
        if (mgrCatchupState.stopReq || !mgrSameChat(chatKey0, metaRef0)) break;
        mgrCatchupState.curFloor = idx + 1;
        try { paintCatchupSheet(); } catch (e) {}
        let r = null;
        try {
          r = await mgrRunFloor(idx, { manual: true, force: false });
        } catch (err) {
          r = { ok: false, why: (err && err.message) || String(err) };
        }
        if (!mgrSameChat(chatKey0, metaRef0)) break;
        mgrCatchupState.done++;
        if (r && r.ok !== false) mgrCatchupState.ok++;
        else {
          mgrCatchupState.fail++;
          mgrCatchupState.errs.push('第 ' + (idx + 1) + ' 楼：' + String((r && r.why) || '失败'));
        }
        try { paintCatchupSheet(); } catch (e) {}
      }
    } finally {
      mgrCatchupState.running = false;
      mgrCatchupState.curFloor = 0;
      try { paintCatchupSheet(); } catch (e) {}
      try { rerender(); } catch (e) {}
    }
    const stopped = mgrCatchupState.stopReq;
    toast(mgrCatchupState.fail ? 'warning' : 'success',
      (stopped ? '已停止补录：' : '补录完成：') + '成功 ' + mgrCatchupState.ok + ' 层' + (mgrCatchupState.fail ? (' · 失败 ' + mgrCatchupState.fail + ' 层') : ''));
    return { ok: true, done: mgrCatchupState.done, succeeded: mgrCatchupState.ok, failed: mgrCatchupState.fail, stopped };
  }

