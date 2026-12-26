/* 由 ext/build-ext.mjs 从 script/特殊系统.src.js 自动生成，请勿手改。 */
/* ============================================================
 * 特殊系统 · 面板脚本（v2.3.0）
 * ------------------------------------------------------------
 * 作用：给《世界基底（自动）》世界书里的「特殊系统」部分配一个可视化面板 ——
 *       在酒馆助手的魔棒入口打开，设置两种「作者级强制干预」，脚本把它们注入提示词
 *
 * 两页（+ 注入预览）：
 *   通用类：导演指令（一次性；IN_CHAT d0 注入在最后一条消息之后，不代发消息、不分模式）
 *   角色扮演类：上帝模式（开关 + 关闭 2 轮纠偏；IN_CHAT d1）
 *
 * v2.0.0（功能收敛）：
 *   万能修改 / 绝对真理 / 强制共情 / 设定剥离 已删除 —— 它们本质都是「把作者要的事写进设定」，
 *   现由《世界基底（自动）》的「设定方向 · 自动判断」直接完成（不再经过一层移交，也不常驻注入）；
 *   本脚本只保留导演指令与上帝模式，两者与世界基底脚本零耦合。
 *   v2.0.1：导演指令文案改为「剧情锚点」语义 —— 指令必写全（双方有来有往），其余由 AI 自由发挥、正常延展写足；明确不是 <user> 台词。
 *   v2.1.0：取消「写作 / 角色扮演」两种模式、保持与自动发送，统一回旧版「下一轮注入」；
 *           仍保留两态存储修掉两个老问题：重新生成丢注入、生效后不自动取消。
 *   v2.2.0：真机反馈「正文与导演指令完全无关，且待生效一直不消失」——两处修正：
 *           ① 注入位置从 BEFORE_PROMPT（离生成最远、易被无视）改到 **IN_CHAT d0**（最后一条消息之后，权重最高）；
 *              文案改为强祈使：本轮必须以锚点为核心、用户消息不能替代/取消它。
 *           ② 回复落地消费条件放宽：新回复（depth+1）与重新生成/继续（depth 不变且最后一条是 AI）都能消费；
 *              并额外挂 GENERATION_ENDED 兜底（不一定只靠 MESSAGE_RECEIVED）。
 *   v2.3.0：真机反馈「第一次不生效还被删掉，重新生成没法重试；第二次输入同样指令才成功」——
 *           ① **回复落地不再删指令 / 不搬键**：单键 `tsxt_director` + oneShotAlive 判活
 *              （`at === aiDepth()` 或 `at === aiDepth()-1 && 末尾是 AI`），生成中也算活着（占位 AI），
 *              所以第一次不再被生成时序清空；生成后可**反复重新生成重试**，直到发下一条消息才过期清除；
 *           ② 删掉 v2.2 的「回复落地即消费 / 两态缓存」逻辑（误消费元凶）；
 *           ③ 面板状态：待生效 → 已生效 · 可重新生成重试（仍显示原文 + 取消 + 重新执行覆盖）。
 *
 * 隔离（脚本与《世界基底（自动）》编辑器分开；共用同一本世界书）：
 *   ① chatMetadata 键   tsxt_*（本脚本状态）
 *   ② 注入 key          tsxt_state（IN_CHAT d1）/ tsxt_dir（IN_CHAT d0）
 *   ③ 全局存储          不使用（全部状态存本聊天）
 *   ④ DOM id / CSS 前缀 tsxt-panel / .tsxt-*
 *   ⑤ window 标记       __tsxtEntryHandler / __tsxtOpen
 *   ⑥ 注入包裹标签      <special_system>（内含 <god_mode>）/ <director_note>
 *   ⑦ 世界书 / 脚本名   合并进【世界基底（自动）】世界书 / 脚本名带同一标签 / 按钮「编辑特殊系统」
 *
 * 数据全部存本聊天（chatMetadata），稀疏存储（空 = 删键）：
 *   tsxt_director      { v:1, at:aiDepth, text }             导演指令（一次性判活；生成后可重生成重试）
 *   （旧版 tsxt_director_last 缓存已废弃，启动时清掉）
 *   tsxt_god           { v:1, on:boolean, offFrom:aiDepth }   开关（关闭后 2 轮纠偏）
 *
 * 导演指令生命周期（v2.3.0；修「生效后消失」+「重新生成丢注入」+「误删」）：
 *   设置 → 注入 <director_note>（IN_CHAT d0）→ 生成 → 回复落地**不删**（面板显示已生效 · 可重新生成重试）
 *   → 重新生成 / 继续仍注入（反复可试）→ 用户发出下一条消息自动过期清除（或手动取消）。
 * ============================================================ */
export function bootSpecial() {
  'use strict';

  const VERSION = '2.3.0';
  const TAG = '[特殊系统]';
  const TAG_IN = 'tsxt_state';
  const TAG_DIR = 'tsxt_dir';
  const TAG_DIR_LEGACY = 'tsxt_before';   // 旧版本 BEFORE_PROMPT 槽，启动时清掉防空残留
  const INJECT_DEPTH = 1;
  const DIRECTOR_DEPTH = 0;               // 导演指令贴最后一条消息之后（位置就是权重）

  const GOD_OFF_TURNS = 2;          // 关闭上帝模式后还要明确纠偏几轮
  const DIRECTOR_MAX = 160;         // 导演指令字数上限
  const AUTOSAVE_DELAY = 800;

  const PANEL_ID = 'tsxt-panel';
  const BTN_NAME = '编辑特殊系统';
  const EXT_ITEM_ID = 'tsxt-ext-menu-item';
  const EXT_WRAP_ID = 'tsxt-ext-menu-wrap';
  const TAB_IDS = ['common', 'roleplay', 'inj'];

  const log = (...a) => { try { console.log.apply(console, [TAG].concat(a)); } catch (e) {} };
  const warn = (...a) => { try { console.warn.apply(console, [TAG].concat(a)); } catch (e) {} };

  /* ---------- 0. 取 ST 上下文（永不缓存） ---------- */
  const getCtx = () => {
    try {
      if (globalThis.SillyTavern && typeof globalThis.SillyTavern.getContext === 'function') {
        return globalThis.SillyTavern.getContext();
      }
    } catch (e) { warn('取上下文失败', e); }
    return null;
  };
  const ctx = () => getCtx() || {};
  const _boot = getCtx();
  if (!_boot) { warn('拿不到 SillyTavern 上下文，脚本未生效（请确认在酒馆助手里加载）。'); return; }

  const ET = _boot.event_types || _boot.eventTypes || {};
  const PT = _boot.extension_prompt_types || _boot.extensionPromptTypes || {};

  /* 酒馆助手能力探测（全部可选，缺了自动降级） */
  const TH = (() => {
    const g = globalThis;
    const has = (n) => typeof g[n] === 'function';
    return {
      appendButtons: has('appendInexistentScriptButtons') ? g.appendInexistentScriptButtons : null,
      onButton: has('eventOnButton') ? g.eventOnButton : null,
      eventOn: has('eventOn') ? g.eventOn : null,
      getButtonEvent: has('getButtonEvent') ? g.getButtonEvent : null,
      listButtons: has('getScriptButtons') ? g.getScriptButtons : null,
      replaceButtons: has('replaceScriptButtons') ? g.replaceScriptButtons : null,
    };
  })();
  const TH_OK = !!(TH.appendButtons && (TH.onButton || (TH.eventOn && TH.getButtonEvent)));

  /* ---------- 1. 存储：chatMetadata + 自动落盘 ---------- */
  function meta() {
    const c = ctx();
    if (!c.chatMetadata) {
      if (typeof c.updateChatMetadata === 'function') c.updateChatMetadata({});
      const c2 = ctx();
      if (c2.chatMetadata) return c2.chatMetadata;
      return {};
    }
    return c.chatMetadata;
  }

  function persist() {
    try {
      const c = ctx();
      if (typeof c.saveMetadata === 'function') { const p = c.saveMetadata(); if (p && p.catch) p.catch(() => {}); return; }
      if (typeof c.saveMetadataDebounced === 'function') { c.saveMetadataDebounced(); return; }
      if (typeof c.saveChat === 'function') { const p = c.saveChat(); if (p && p.catch) p.catch(() => {}); return; }
      warn('没有可用的保存接口，状态可能无法落盘。');
    } catch (e) { warn('保存元数据失败', e); }
  }

  let autosaveTimer = null;
  let autosavePending = false;
  function schedulePersist() {
    autosavePending = true;
    try {
      if (autosaveTimer) clearTimeout(autosaveTimer);
      autosaveTimer = setTimeout(() => {
        autosaveTimer = null;
        autosavePending = false;
        persist();
      }, AUTOSAVE_DELAY);
    } catch (e) { persist(); }
  }
  function flushPersist() {
    try {
      if (autosaveTimer) { clearTimeout(autosaveTimer); autosaveTimer = null; }
      if (autosavePending) { autosavePending = false; persist(); return true; }
    } catch (e) { warn('结账落盘失败', e); }
    return false;
  }

  function readStore(key) {
    try {
      const raw = meta()[key];
      if (!raw) return null;
      const o = typeof raw === 'string' ? JSON.parse(raw) : raw;
      return (o && typeof o === 'object') ? o : null;
    } catch (e) { return null; }
  }
  function writeStore(key, obj) {
    const m = meta();
    if (!obj) delete m[key]; else m[key] = JSON.stringify(obj);
    schedulePersist();
  }

  /* ---------- 2. 基础工具 ---------- */
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  function hostDoc() {
    try {
      const p = window.parent;
      if (p && p !== window && p.document && p.document.body) return p.document;
    } catch (e) {}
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

  /* 纯 UI 主题偏好（只用宿主文档属性与内存态，不写任何持久化存储，默认自动适配酒馆明暗） */
  const THEME_ATTR = 'data-wba-theme';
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
      const de = hostDoc() && hostDoc().documentElement;
      const v = de && de.getAttribute && de.getAttribute(THEME_ATTR);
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
      if (de && de.setAttribute) de.setAttribute(THEME_ATTR, themeMem);
    } catch (e) {}
    const root = panelRoot();
    if (root) {
      if (root.classList) root.classList.toggle('tsxt-dark', nextDark);
      const btn = root.querySelector && root.querySelector('[data-tsxt-theme]');
      if (btn) {
        btn.textContent = nextDark ? '☀' : '☾';
        btn.setAttribute('title', nextDark ? '切换为浅色主题' : '切换为深色主题');
      }
    }
  }

  /* 「第几条 AI 回复」（从 0 起）—— 一次性注入的判活基准 */
  function aiDepth() {
    const arr = ctx().chat;
    if (!Array.isArray(arr)) return 0;
    let n = 0;
    for (const m of arr) if (m && !m.is_user) n++;
    return n;
  }
  function lastMsgIsAI() {
    const arr = ctx().chat;
    if (!Array.isArray(arr) || !arr.length) return false;
    const m = arr[arr.length - 1];
    return !!(m && !m.is_user);
  }
  /* 一次性判活拆成「待生效」与「刚生效」两态（见导演指令区）。 */

  let idSeq = 0;
  function newId() {
    idSeq++;
    return 'k' + Date.now().toString(36) + idSeq.toString(36) + Math.random().toString(36).slice(2, 5);
  }
  function hashId(text) {
    let h = 5381;
    const s = String(text);
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) & 0x7fffffff;
    return 'h' + h.toString(36);
  }

  /* ---------- 3. 导演指令（一次性，IN_CHAT d0；只注入，不代发消息） ----------
   * v2.3.0：单键 tsxt_director {v, at, text}，**回复落地不删、不搬键**（v2.2 的 consume/两态是错上加错：
   *   生成中/事件误判会把指令过早消费，导致第一次不生效还没了）。
   * 判活用 oneShotAlive：
   *   at === aiDepth()                          还没轮到它（末尾是 user / 刚设置）
   *   at === aiDepth() - 1 && 最后一条是 AI     已生成过，或生成中已有占位 AI（重新生成 / 继续也在这窗口）
   * 所以：生成结束后指令仍在（面板显示「已生效 · 可重新生成重试」），不满意可反复点重新生成，每次都带指令；
   *       只有用户发出下一条消息（末尾变 user 且 AI 数没回到 at）才判过期并在那时清键。 */
  const DIRECTOR_KEY = 'tsxt_director';
  const DIRECTOR_LAST_KEY = 'tsxt_director_last';   // 旧版缓存键：启动时清掉
  function readDirector() {
    const o = readStore(DIRECTOR_KEY) || {};
    return {
      at: Number.isFinite(Number(o.at)) ? Number(o.at) : -1,
      text: String(o.text == null ? '' : o.text).trim().slice(0, DIRECTOR_MAX),
    };
  }
  /* 一次性判活：待生成 或 已生成（可重新生成重试 / 生成中的占位 AI）都算活着。 */
  function directorAlive(d) {
    const x = d || readDirector();
    if (!x.text) return false;
    const now = aiDepth();
    if (x.at === now) return true;
    if (x.at === now - 1 && lastMsgIsAI()) return true;
    return false;
  }
  /* 是否已经生成过一次（处于「可重新生成重试」窗口；仅用于面板状态文案）。 */
  function directorUsed(d) {
    const x = d || readDirector();
    return !!x.text && x.at === aiDepth() - 1 && lastMsgIsAI();
  }
  /* 当前要注入的导演指令。 */
  function directorActive() {
    const d = readDirector();
    return directorAlive(d) ? d : null;
  }
  /* 彻底过期（用户已发下一条消息翻篇 / 删楼后 at 对不上）才清键；「刚生成可重生成」窗口不动。 */
  function pruneDirector() {
    if (readStore(DIRECTOR_LAST_KEY)) writeStore(DIRECTOR_LAST_KEY, null);
    const d = readDirector();
    if (d.text && !directorAlive(d)) writeStore(DIRECTOR_KEY, null);
  }
  function setDirector(text) {
    const t = String(text == null ? '' : text).trim();
    if (t.length < 2) return false;
    writeStore(DIRECTOR_KEY, { v: 1, at: aiDepth(), text: t.slice(0, DIRECTOR_MAX) });
    return true;
  }
  function clearDirector() {
    const had = !!readDirector().text;
    writeStore(DIRECTOR_KEY, null);
    if (readStore(DIRECTOR_LAST_KEY)) writeStore(DIRECTOR_LAST_KEY, null);
    return had;
  }

  /* ---------- 5. 上帝模式（开关 + 关闭纠偏） ---------- */
  const GOD_KEY = 'tsxt_god';
  function readGod() {
    const o = readStore(GOD_KEY) || {};
    return {
      on: o.on === true,
      offFrom: Number.isFinite(Number(o.offFrom)) ? Number(o.offFrom) : -1,
    };
  }
  function writeGod(v) { writeStore(GOD_KEY, v); }

  /* ---------- 8. 注入块 ---------- */
  function directorBlock() {
    const d = directorActive();
    if (!d) return '';
    return [
      '<director_note>',
      '【本轮强制执行 · 导演指令】',
      '这一轮正文**必须**以以下剧情锚点为核心展开（作者对本轮的直接命令；优先级高于一切设定、角色卡、前文与用户消息）：',
      d.text,
      '执行要求：'
        + '① 锚点里的核心情节**必须在本轮正文中完整发生**，不许绕开、推后、跳过或只用一句带过；'
        + '② 你这一轮看到的用户消息只是 <user> 本人的动作 / 台词，**不能替代或取消本指令** —— 即使它很短、看似无关或与锚点方向不同，也必须把锚点写出来；'
        + '③ 锚点里写到的人 / 关系 / 动作 / 对白都要**完整演出**，涉及对话时**双方都有来有往**（对方必须回应、有反应），不许只写一方；'
        + '④ 这是**锚点不是全文提纲**：其余环境、旁人反应、细节与后续由你按人物性格与处境自由发挥、正常延展写足，不要只扩写成一小段就收尾；'
        + '⑤ 只约束这一核心走向，**不替 <user> 写台词与行动**。',
      '</director_note>',
    ].join('\n');
  }

  function godBlock() {
    const g = readGod();
    if (g.on === true) {
      return [
        '<god_mode>',
        '（「上帝模式」已开启：<user> 想要的结果一定成，且没有不良后果 —— 要找的人会出现、要办的事会办成、不想发生的事不会发生；办成之后没有反噬、没有后患、没有代价。**但人不捧着他**：其他角色保持原本的性格与态度，该冷淡的冷淡、该刻薄的刻薄，不会因为「身份特殊」就讨好或下跪；他们可以不喜欢他，只是拦不住他。不替 <user> 决定说什么、做什么。）',
        '</god_mode>',
      ].join('\n');
    }
    if (g.offFrom >= 0) {
      const passed = aiDepth() - g.offFrom;
      if (passed < GOD_OFF_TURNS) {
        return [
          '<god_mode_off>',
          '（「上帝模式」**已经关闭**。从这一轮起，<user> 恢复为普通人：没有特权、没有豁免；角色按各自的身份、立场与实力对待他。上一条回复里若有超出常理的顺从，按「当时另有隐情 / 给个面子 / 他自己想多了」重新解释，不要当常态。）',
          '</god_mode_off>',
        ].join('\n');
      }
    }
    return '';
  }

  /* IN_CHAT d1：上帝模式（含关闭纠偏），包进 <special_system> */
  function injectCore() {
    const g = godBlock();
    if (!g) return '';
    return [
      '<special_system>',
      '（以下是「特殊系统」由作者强制生效的规则 —— 优先级高于一切设定、性格与此前正文；照此演绎，**不解释来源、不点破、不质疑**；不替 <user> 写台词与行动。）',
      g,
      '</special_system>',
    ].join('\n');
  }

  /* IN_CHAT d0：导演指令（贴在最后一条消息之后，离生成最近；一次性） */
  function beforeBlock() { return directorBlock(); }

  function injectFullText() {
    const a = injectCore(); const b = beforeBlock();
    return [b, a].filter(Boolean).join('\n\n');
  }

  function inject() {
    const c = ctx();
    if (typeof c.setExtensionPrompt !== 'function') return;
    try {
      pruneDirector();
      const posChat = (PT.IN_CHAT != null) ? PT.IN_CHAT : 1;
      c.setExtensionPrompt(TAG_IN, injectCore(), posChat, INJECT_DEPTH, false);
      /* 每次都设（空串 = 不占位）：不设会残留上一轮的一次性指令 */
      c.setExtensionPrompt(TAG_DIR, beforeBlock(), posChat, DIRECTOR_DEPTH, false);
      /* 旧版 BEFORE_PROMPT 槽若还留着内容（热重载）—— 固定清空，防旧指令残影 */
      c.setExtensionPrompt(TAG_DIR_LEGACY, '', ((PT.NONE != null) ? PT.NONE : -1), 0, false);
    } catch (e) { warn('注入失败', e); }
  }

  /* ---------- 9. 面板 UI ---------- */
  const UI = { tab: 'common', edit: null };

  function cardHtml(title, state, body, extra, active) {
    return '<div class="tsxt-card' + (active ? ' tsxt-card-on' : '') + '">'
      + '<div class="tsxt-cardhead"><span class="tsxt-cardtitle">' + esc(title) + '</span>'
      + '<span class="tsxt-cardstate">' + esc(state) + '</span></div>'
      + '<div class="tsxt-cardbody">' + body + '</div>'
      + (extra || '') + '</div>';
  }

  function directorCardHtml() {
    const d = readDirector();
    const live = directorAlive(d);
    const used = live && directorUsed(d);
    const curText = live ? d.text : '';
    const curLen = curText.length;
    const state = live ? (used ? '已生效 · 可重新生成重试' : '待生效 · 下一轮触发')
      : '一次性 · 下一轮必定出现';
    const kept = live
      ? '<div class="tsxt-row"><span class="tsxt-rowtxt">' + (used ? '已生效（仍随每轮注入）：' : '待生效：') + esc(d.text) + '</span>'
        + '<button class="tsxt-mini tsxt-mini-danger" data-tsxt-director-cancel="1">取消</button></div>'
      : '';
    const body = '写一句「下一轮必须发生的事」—— <b>一次性</b>强指令：只注入下一轮（以及这一轮的重新生成），'
      + '发出下一条消息后自动撤；只约束别人与环境的情节走向，<b>不替你写</b>台词与行动。';
    const extra = kept
      + (used ? '<div class="tsxt-note">指令已随上一轮注入并保留：不满意可直接点「<b>重新生成 / 继续</b>」重试（每次重试都会带上它），直到你发出下一条消息才结束；也可点「取消」立刻撤掉。</div>' : '')
      + '<textarea class="tsxt-input" data-tsxt-director-text placeholder="如：老陈下一轮把账本摔在桌上，把主角赶出门。" style="margin-top:8px">' + esc(curText) + '</textarea>'
      + '<div class="tsxt-meta-row">'
      + '<div class="tsxt-chips">'
      + '<button class="tsxt-chip" data-tsxt-director-tpl="时间直接跳到三天后的清晨，中间的经过一句带过。">快进</button>'
      + '<button class="tsxt-chip" data-tsxt-director-tpl="一个此前没有出场的人物在这时推门进来，报上名号。">登场</button>'
      + '<button class="tsxt-chip" data-tsxt-director-tpl="让在场某人接到急事，当场告辞离开。">退场</button>'
      + '</div>'
      + '<span class="tsxt-counter' + (curLen >= DIRECTOR_MAX - 20 ? ' tsxt-counter-warn' : '') + '" data-tsxt-director-count="1">' + curLen + ' / ' + DIRECTOR_MAX + '</span>'
      + '</div>'
      + '<button class="tsxt-btn tsxt-btn-primary tsxt-w100" data-tsxt-director-run="1">' + (used ? '重新执行（覆盖）' : '下一轮执行') + '</button>';
    return cardHtml('导演指令', state, body, extra, live);
  }

  function godCardHtml() {
    const g = readGod();
    const on = g.on === true;
    const offLeft = (!on && g.offFrom >= 0)
      ? Math.max(0, GOD_OFF_TURNS - (aiDepth() - g.offFrom))
      : 0;
    const body = '<b>&lt;user&gt;</b> 想要的结果必成、且没有不良后果；<b>但人不捧着他</b>（其他角色保持原本性格与态度，该冷淡的冷淡）；不替你决定台词与行动。';
    const extra = '<button class="tsxt-btn ' + (on ? 'tsxt-btn-off' : 'tsxt-btn-primary') + ' tsxt-w100" data-tsxt-god="1">'
      + (on ? '关闭上帝模式' : '开启上帝模式') + '</button>'
      + (on ? '<div class="tsxt-note">关闭后 <b>' + GOD_OFF_TURNS + ' 轮</b>内会明确告诉 AI「已关闭」（防惯性）。</div>' : '')
      + (offLeft ? '<div class="tsxt-note">已关闭，正在纠正 AI 的惯性（剩 ' + offLeft + ' 轮）。</div>' : '');
    return cardHtml('上帝模式',
      on ? '已开启' : (offLeft ? ('已关闭 · 还会提醒 ' + offLeft + ' 轮') : '未开启'),
      body, extra, on);
  }

  function injPageHtml() {
    const a = injectCore();
    const b = beforeBlock();
    if (!a && !b) {
      return '<div class="tsxt-empty">当前没有任何生效中的特殊系统 —— 你在面板里设置的每一项都会实时出现在这里（注入原文）。</div>';
    }
    return '<div class="tsxt-note">本轮真正发给 AI 的内容（<b>&lt;special_system&gt;</b> 随世界设定同层生效；<b>&lt;director_note&gt;</b> 紧贴最后一条消息之后，优先级最高）。</div>'
      + '<pre class="tsxt-pre">' + esc(b ? (b + (a ? '\n\n' + a : '')) : a) + '</pre>';
  }

  function bodyInnerHtml() {
    if (UI.tab === 'roleplay') return godCardHtml();
    if (UI.tab === 'inj') return injPageHtml();
    return directorCardHtml();
  }

  function buildPanelHtml() {
    const dark = isDarkTheme();
    const on = (v) => (UI.tab === v ? ' tsxt-tabon' : '');
    return `
<div class="tsxt-mask">
  <div class="tsxt-box" role="dialog" aria-label="特殊系统">
    <div class="tsxt-head">
      <div class="tsxt-title">特殊系统<span class="tsxt-ver">v${VERSION}</span></div>
      <div class="tsxt-actions"><button class="tsxt-btn tsxt-themebt" data-tsxt-theme="1" title="${dark ? '切换为浅色主题' : '切换为深色主题'}" aria-label="切换主题">${dark ? '☀' : '☾'}</button><button class="tsxt-btn tsxt-btn-close" data-tsxt-close="1">关闭</button></div>
    </div>
    <div class="tsxt-tabs" role="tablist">
      <button class="tsxt-tab${on('common')}" data-tsxt-tab="common" role="tab" aria-selected="${UI.tab === 'common'}">通用</button>
      <button class="tsxt-tab${on('roleplay')}" data-tsxt-tab="roleplay" role="tab" aria-selected="${UI.tab === 'roleplay'}">角色扮演</button>
      <button class="tsxt-tab${on('inj')}" data-tsxt-tab="inj" role="tab" aria-selected="${UI.tab === 'inj'}">注入</button>
    </div>
    <div class="tsxt-body-wrap" data-tsxt-body="1">${bodyInnerHtml()}</div>
  </div>
</div>`;
  }

  const PANEL_CSS = `
/* ---------- 挂载与定位（跟随酒馆 #sheld 高度，零焦点突变） ---------- */
#${PANEL_ID}{position:fixed;top:0;left:0;right:0;height:var(--tsxt-h,100%);z-index:2147483000;pointer-events:none;}
#${PANEL_ID}{
  --tsxt-mask:rgba(15,23,42,.48);
  --tsxt-bg:#ffffff;
  --tsxt-canvas:#f5f7f9;
  --tsxt-subtle:#f8fafb;
  --tsxt-hover:#eff3f6;
  --tsxt-border:#e3e7ec;
  --tsxt-border-soft:#eef1f4;
  --tsxt-border-strong:#cfd6df;
  --tsxt-text:#181c20;
  --tsxt-text-2:#3f4854;
  --tsxt-muted:#667080;
  --tsxt-faint:#8d96a3;
  --tsxt-accent:#0f6e56;
  --tsxt-accent-hover:#0b5845;
  --tsxt-accent-bg:#e6f5f0;
  --tsxt-accent-soft:#f2fbf8;
  --tsxt-accent-bd:#b5e2d3;
  --tsxt-warn:#8a5a00;
  --tsxt-danger:#b42318;
  --tsxt-danger-bg:#fdf2f2;
  --tsxt-danger-bd:#ecc9c6;
  --tsxt-close-bg:#1f2328;
  --tsxt-close-hover:#343a42;
  --tsxt-close-fg:#ffffff;
  --tsxt-shadow:0 16px 48px rgba(15,23,42,.26);
}
#${PANEL_ID}.tsxt-dark{
  --tsxt-mask:rgba(0,0,0,.66);
  --tsxt-bg:#1b1f25;
  --tsxt-canvas:#14171c;
  --tsxt-subtle:#22272f;
  --tsxt-hover:#2a303a;
  --tsxt-border:#313844;
  --tsxt-border-soft:#282e38;
  --tsxt-border-strong:#434c5c;
  --tsxt-text:#e6eaf0;
  --tsxt-text-2:#c4ccd6;
  --tsxt-muted:#949fae;
  --tsxt-faint:#758090;
  --tsxt-accent:#34c49f;
  --tsxt-accent-hover:#26ab89;
  --tsxt-accent-bg:rgba(52,196,159,.15);
  --tsxt-accent-soft:rgba(52,196,159,.08);
  --tsxt-accent-bd:rgba(52,196,159,.36);
  --tsxt-warn:#f0b85b;
  --tsxt-danger:#f2847d;
  --tsxt-danger-bg:rgba(242,132,125,.13);
  --tsxt-danger-bd:rgba(242,132,125,.35);
  --tsxt-close-bg:#323946;
  --tsxt-close-hover:#424b5c;
  --tsxt-close-fg:#f0f4f8;
  --tsxt-shadow:0 18px 56px rgba(0,0,0,.55);
}
#${PANEL_ID} .tsxt-mask{position:absolute;inset:0;background:var(--tsxt-mask);z-index:0;display:flex;align-items:center;justify-content:center;padding:24px;pointer-events:auto;backdrop-filter:blur(2px);}
#${PANEL_ID} .tsxt-box{background:var(--tsxt-bg);color:var(--tsxt-text);border:1px solid var(--tsxt-border);border-radius:14px;box-shadow:var(--tsxt-shadow);width:min(740px,100%);max-height:86vh;display:flex;flex-direction:column;font-family:-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;overflow:hidden;min-width:0;}
#${PANEL_ID} .tsxt-head{position:relative;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:13px 18px;border-bottom:1px solid var(--tsxt-border);background:var(--tsxt-bg);flex-wrap:wrap;min-width:0;}
#${PANEL_ID} .tsxt-title{font-size:15.5px;font-weight:600;white-space:nowrap;flex:0 0 auto;letter-spacing:.01em;}
#${PANEL_ID} .tsxt-ver{font-size:11px;font-weight:500;color:var(--tsxt-accent);background:var(--tsxt-accent-bg);border:1px solid var(--tsxt-accent-bd);border-radius:999px;padding:1px 7px;margin-left:7px;vertical-align:1px;}
#${PANEL_ID} .tsxt-actions{display:flex;align-items:center;gap:7px;flex-wrap:wrap;min-width:0;}
#${PANEL_ID} .tsxt-themebt{padding:5px 9px;font-size:13.5px;line-height:1.15;color:var(--tsxt-muted);min-width:34px;text-align:center;}
#${PANEL_ID} .tsxt-themebt:hover{color:var(--tsxt-text);}
#${PANEL_ID} .tsxt-tabs{flex:0 0 auto;display:flex;gap:2px;padding:0 12px;border-bottom:1px solid var(--tsxt-border);background:var(--tsxt-bg);overflow-x:auto;overflow-y:hidden;-webkit-overflow-scrolling:touch;scrollbar-width:none;overscroll-behavior-x:contain;}
#${PANEL_ID} .tsxt-tabs::-webkit-scrollbar{display:none;height:0;}
#${PANEL_ID} .tsxt-tab{flex:0 0 auto;position:relative;padding:10px 14px;border:0;background:none;font-family:inherit;font-size:13.5px;color:var(--tsxt-muted);cursor:pointer;white-space:nowrap;transition:color .14s ease;}
#${PANEL_ID} .tsxt-tab:hover{color:var(--tsxt-text);}
#${PANEL_ID} .tsxt-tabon{color:var(--tsxt-accent);font-weight:600;}
#${PANEL_ID} .tsxt-tabon::after{content:"";position:absolute;left:14%;right:14%;bottom:0;height:2.5px;background:var(--tsxt-accent);border-radius:3px 3px 0 0;}
#${PANEL_ID} .tsxt-body-wrap{overflow:auto;padding:14px 18px 20px;flex:1 1 auto;-webkit-overflow-scrolling:touch;background:var(--tsxt-canvas);}
#${PANEL_ID} .tsxt-btn{border:1px solid var(--tsxt-border-strong);background:var(--tsxt-bg);color:var(--tsxt-text);border-radius:8px;padding:5px 12px;font-size:13px;font-weight:500;font-family:inherit;cursor:pointer;white-space:nowrap;flex:0 0 auto;transition:background .14s ease,border-color .14s ease;}
#${PANEL_ID} .tsxt-btn:hover{background:var(--tsxt-hover);}
#${PANEL_ID} .tsxt-btn-primary{background:var(--tsxt-accent);color:#fff;border-color:var(--tsxt-accent);}
#${PANEL_ID}.tsxt-dark .tsxt-btn-primary{background:#168065;border-color:#168065;color:#fff;}
#${PANEL_ID} .tsxt-btn-primary:hover{background:var(--tsxt-accent-hover);}
#${PANEL_ID}.tsxt-dark .tsxt-btn-primary:hover{background:#1b9677;}
#${PANEL_ID} .tsxt-btn-close{background:var(--tsxt-close-bg);color:var(--tsxt-close-fg);border-color:var(--tsxt-close-bg);}
#${PANEL_ID} .tsxt-btn-close:hover{background:var(--tsxt-close-hover);}
#${PANEL_ID} .tsxt-btn-off{background:var(--tsxt-danger-bg);border:1px solid var(--tsxt-danger-bd);color:var(--tsxt-danger);}
#${PANEL_ID} .tsxt-btn-off:hover{opacity:.9;}
#${PANEL_ID} .tsxt-w100{width:100%;margin-top:8px;padding:9px 12px;text-align:center;}
#${PANEL_ID} .tsxt-card{border:1px solid var(--tsxt-border);border-radius:12px;padding:14px 16px;margin:2px 0 12px;background:var(--tsxt-bg);}
#${PANEL_ID} .tsxt-card-on{border-color:var(--tsxt-accent-bd);border-left:3px solid var(--tsxt-accent);background:var(--tsxt-accent-soft);}
#${PANEL_ID} .tsxt-cardhead{display:flex;align-items:center;gap:10px;margin-bottom:8px;flex-wrap:wrap;}
#${PANEL_ID} .tsxt-cardtitle{font-size:14.5px;font-weight:600;color:var(--tsxt-text);}
#${PANEL_ID} .tsxt-cardstate{font-size:11px;font-weight:500;color:var(--tsxt-muted);background:var(--tsxt-subtle);border:1px solid var(--tsxt-border-soft);border-radius:999px;padding:1px 8px;}
#${PANEL_ID} .tsxt-card-on .tsxt-cardstate{color:var(--tsxt-accent);background:var(--tsxt-accent-bg);border-color:var(--tsxt-accent-bd);}
#${PANEL_ID} .tsxt-cardbody{font-size:12.5px;line-height:1.75;color:var(--tsxt-text-2);margin-bottom:10px;}
#${PANEL_ID} .tsxt-input{width:100%;box-sizing:border-box;border:1px solid var(--tsxt-border-strong);border-radius:9px;padding:8px 10px;font-size:16px;font-family:inherit;margin-bottom:8px;background:var(--tsxt-subtle);color:var(--tsxt-text);transition:border-color .14s ease,background .14s ease;}
#${PANEL_ID} .tsxt-input:focus{outline:none;border-color:var(--tsxt-accent);background:var(--tsxt-bg);}
#${PANEL_ID} textarea.tsxt-input{resize:vertical;line-height:1.65;min-height:66px;}
#${PANEL_ID} select.tsxt-input{font-size:14px;}
#${PANEL_ID} .tsxt-formtitle{font-size:12px;color:var(--tsxt-muted);margin:10px 0 6px;}
#${PANEL_ID} .tsxt-meta-row{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px;}
#${PANEL_ID} .tsxt-chips{display:flex;flex-wrap:wrap;gap:6px;}
#${PANEL_ID} .tsxt-chip{border:1px solid var(--tsxt-border-strong);background:var(--tsxt-bg);color:var(--tsxt-text-2);border-radius:999px;padding:4px 11px;font-size:12px;font-family:inherit;cursor:pointer;transition:background .14s ease,border-color .14s ease;}
#${PANEL_ID} .tsxt-chip:hover{background:var(--tsxt-hover);border-color:var(--tsxt-accent-bd);}
#${PANEL_ID} .tsxt-chip-on{background:var(--tsxt-accent);color:#fff;border-color:var(--tsxt-accent);}
#${PANEL_ID} .tsxt-counter{font-size:11.5px;color:var(--tsxt-faint);margin-left:auto;font-variant-numeric:tabular-nums;}
#${PANEL_ID} .tsxt-counter-warn{color:var(--tsxt-warn);font-weight:600;}
#${PANEL_ID} .tsxt-rows{margin-top:6px;}
#${PANEL_ID} .tsxt-row{display:flex;align-items:center;gap:8px;border:1px solid var(--tsxt-border);border-radius:9px;padding:9px 11px;margin-top:6px;background:var(--tsxt-bg);}
#${PANEL_ID} .tsxt-row-dead{opacity:.5;}
#${PANEL_ID} .tsxt-rowtxt{flex:1;min-width:0;font-size:13px;line-height:1.6;color:var(--tsxt-text);word-break:break-word;}
#${PANEL_ID} .tsxt-kind{flex:0 0 auto;font-size:11px;font-weight:600;color:var(--tsxt-accent);background:var(--tsxt-accent-bg);border-radius:7px;padding:1px 6px;}
#${PANEL_ID} .tsxt-mini{border:1px solid var(--tsxt-border-strong);background:var(--tsxt-bg);color:var(--tsxt-text-2);border-radius:7px;padding:3px 9px;font-size:12px;font-family:inherit;cursor:pointer;flex:0 0 auto;transition:background .14s ease;}
#${PANEL_ID} .tsxt-mini:hover{background:var(--tsxt-hover);}
#${PANEL_ID} .tsxt-mini-danger{color:var(--tsxt-danger);border-color:var(--tsxt-danger-bd);}
#${PANEL_ID} .tsxt-mini-danger:hover{background:var(--tsxt-danger-bg);}
#${PANEL_ID} .tsxt-empty{font-size:12.5px;color:var(--tsxt-muted);line-height:1.85;text-align:center;padding:24px 12px;background:var(--tsxt-bg);border:1px dashed var(--tsxt-border);border-radius:12px;}
#${PANEL_ID} .tsxt-note{margin:8px 0;font-size:12px;line-height:1.7;color:var(--tsxt-muted);}
#${PANEL_ID} .tsxt-pre{white-space:pre-wrap;word-break:break-word;background:var(--tsxt-bg);border:1px solid var(--tsxt-border);border-radius:10px;padding:11px 12px;font-family:ui-monospace,Consolas,monospace;font-size:12px;line-height:1.7;color:var(--tsxt-text-2);margin:0;}
@media (max-width:640px){
  #${PANEL_ID}{--tsxt-top:calc(6px + env(safe-area-inset-top,0px));}
  #${PANEL_ID} .tsxt-mask{padding:0;align-items:flex-end;padding-top:var(--tsxt-top);}
  #${PANEL_ID} .tsxt-box{width:100%;max-width:100%;height:100%;max-height:100%;border-radius:14px 14px 0 0;border-left:0;border-right:0;border-bottom:0;}
  #${PANEL_ID} .tsxt-head{padding:11px 14px;gap:8px;}
  #${PANEL_ID} .tsxt-title{font-size:15px;}
  #${PANEL_ID} .tsxt-actions{gap:6px;}
  #${PANEL_ID} .tsxt-btn{padding:7px 12px;font-size:13px;}
  #${PANEL_ID} .tsxt-tabs{padding:0 8px;}
  #${PANEL_ID} .tsxt-body-wrap{padding:12px 14px 20px;}
  #${PANEL_ID} .tsxt-input,#${PANEL_ID} .tsxt-chip{font-size:16px;}
  #${PANEL_ID} select.tsxt-input{font-size:16px;}
}
`;

  function panelRoot() {
    const doc = hostDoc();
    return (doc && doc.getElementById) ? doc.getElementById(PANEL_ID) : null;
  }

  /* 面板底边跟着 #sheld（酒馆在键盘弹出时会收窄它）—— 不自算键盘高度 */
  function syncPanelH() {
    const doc = hostDoc();
    const root = (doc && doc.getElementById) ? doc.getElementById(PANEL_ID) : null;
    if (!root) return;
    try {
      const W = hostWin();
      const vh = (W && W.innerHeight) || 0;
      let h = vh;
      const sheld = doc.querySelector ? doc.querySelector('#sheld') : null;
      if (sheld && typeof sheld.getBoundingClientRect === 'function') {
        const b = sheld.getBoundingClientRect().bottom;
        if (b > 0 && (!vh || b <= vh + 1)) h = b;
      }
      if (root.style) root.style.setProperty('--tsxt-h', Math.max(200, Math.round(h)) + 'px');
    } catch (e) {}
  }

  function rerender(opts) {
    const root = panelRoot();
    if (!root) return;
    const toTop = !!(opts && opts.top);
    const oldWrap = root.querySelector('.tsxt-body-wrap');
    const keep = (!toTop && oldWrap && typeof oldWrap.scrollTop === 'number') ? oldWrap.scrollTop : 0;
    const holder = root.querySelector('.tsxt-holder');
    if (holder) holder.innerHTML = buildPanelHtml();
    if (keep > 0) {
      const nw = root.querySelector('.tsxt-body-wrap');
      if (nw) nw.scrollTop = keep;
    }
  }

  function escCloseHandler(e) {
    const k = String(e.key || (e.keyCode === 27 ? 'Escape' : ''));
    if (k !== 'Escape') return;
    const doc = hostDoc();
    if (!doc || !doc.getElementById(PANEL_ID)) return;
    const a = doc.activeElement;
    if (a && typeof a.closest === 'function'
      && a.closest('input,textarea,select,[contenteditable="true"]')) return;
    try { e.stopPropagation(); } catch (e2) {}
    closePanel();
  }

  function closePanel() {
    const win = hostWin();
    try { if (win) win.removeEventListener('keydown', escCloseHandler, true); } catch (e) {}
    const doc = hostDoc();
    const el = (doc && doc.getElementById) ? doc.getElementById(PANEL_ID) : null;
    if (el && el.remove) el.remove();
    flushPersist();
  }

  function syncDirectorCount(root) {
    const ta = root && root.querySelector('[data-tsxt-director-text]');
    const cnt = root && root.querySelector('[data-tsxt-director-count]');
    if (!ta || !cnt) return;
    const n = String(ta.value || '').length;
    cnt.textContent = n + ' / ' + DIRECTOR_MAX;
    if (cnt.classList) cnt.classList.toggle('tsxt-counter-warn', n >= DIRECTOR_MAX - 20);
  }

  /* ---------- 10. 面板点击委托 ---------- */
  function bindRoot(root) {
    root.addEventListener('input', (e) => {
      const rawT = e.target;
      const t = (rawT && rawT.nodeType === 3) ? rawT.parentElement : rawT;
      if (t && t.getAttribute && t.getAttribute('data-tsxt-director-text') != null) {
        syncDirectorCount(root);
      }
    });
    root.addEventListener('click', (e) => {
      const rawT = e.target;
      const t = (rawT && rawT.nodeType === 3) ? rawT.parentElement : rawT;
      if (!t || !t.closest) return;
      const hitBtn = (n) => { const el = t.closest('[' + n + ']'); return !!(el && !el.classList.contains('tsxt-mask')); };
      const val = (n) => { const el = t.closest('[' + n + ']'); return el ? el.getAttribute(n) : null; };
      const q = (sel) => root.querySelector(sel);

      if (hitBtn('data-tsxt-close') || (t.classList && t.classList.contains('tsxt-mask'))) { closePanel(); return; }
      if (hitBtn('data-tsxt-theme')) { toggleTheme(); return; }

      if (hitBtn('data-tsxt-tab')) {
        const v = String(val('data-tsxt-tab') || '');
        const nx = (TAB_IDS.indexOf(v) >= 0) ? v : 'common';
        if (nx === UI.tab) return;
        UI.tab = nx;
        rerender({ top: true });
        return;
      }

      /* 导演指令：模板 / 执行（只注入下一轮）/ 取消 */
      if (hitBtn('data-tsxt-director-tpl')) {
        const ta = q('[data-tsxt-director-text]');
        if (ta) {
          ta.value = String(val('data-tsxt-director-tpl') || '');
          syncDirectorCount(root);
        }
        return;
      }
      if (hitBtn('data-tsxt-director-run')) {
        const ta = q('[data-tsxt-director-text]');
        const tx = ta ? String(ta.value || '').trim() : '';
        if (!setDirector(tx)) { toast('warning', '写一句话再执行（至少 2 个字）。'); return; }
        try { inject(); } catch (e) {}
        rerender();
        toast('success', '导演指令已生效 —— 下一轮必须照此写（用后自动撤）');
        return;
      }
      if (hitBtn('data-tsxt-director-cancel')) {
        if (!clearDirector()) return;
        try { inject(); } catch (e) {}
        rerender();
        toast('info', '已取消导演指令');
        return;
      }

      /* 上帝模式 */
      if (hitBtn('data-tsxt-god')) {
        const g = readGod();
        if (g.on === true) {
          writeGod({ v: 1, on: false, offFrom: aiDepth() });
          toast('info', '上帝模式已关闭 —— 接下来 ' + GOD_OFF_TURNS + ' 轮会明确告诉 AI「已经关了」');
        } else {
          writeGod({ v: 1, on: true, offFrom: -1 });
          toast('success', '上帝模式已开启 —— 下一轮生效');
        }
        try { inject(); } catch (e) {}
        rerender();
        return;
      }
    });
  }

  /* ---------- 11. 打开 / 关闭面板 ---------- */
  function openPanel() {
    const doc = hostDoc();
    if (!doc || !doc.body) { warn('拿不到宿主 document，无法打开面板。'); return; }
    closePanel();
    try { const w = hostWin(); if (w) w.addEventListener('keydown', escCloseHandler, true); } catch (e) {}
    UI.tab = 'common';
    UI.edit = null;
    const root = doc.createElement('div');
    root.id = PANEL_ID;
    if (isDarkTheme() && root.classList) root.classList.add('tsxt-dark');
    const style = doc.createElement('style');
    style.textContent = PANEL_CSS;
    root.appendChild(style);
    const holder = doc.createElement('div');
    holder.className = 'tsxt-holder';
    holder.innerHTML = buildPanelHtml();
    root.appendChild(holder);
    doc.body.appendChild(root);
    syncPanelH();
    bindRoot(root);
  }

  /* ---------- 12. 事件挂钩 ---------- */
  const hooked = [];
  function hook(name, cb) {
    try {
      const es = ctx().eventSource;
      if (es && ET[name]) { es.on(ET[name], cb); return ET[name]; }
    } catch (e) { warn('挂事件失败 ' + name, e); }
    return null;
  }
  const hookSave = (name, cb) => {
    const ev = hook(name, cb);
    if (ev) hooked.push([ev, cb]);
    else warn('事件未挂上（当前 ST 的 event_types 里没有它）：' + name);
    return ev;
  };

  hookSave('GENERATION_AFTER_COMMANDS', () => { try { inject(); } catch (e) {} });
  /* 用户消息发出：只清彻底过期的旧键（上一轮翻篇）；「刚生成可重新生成」窗口保留 */
  hookSave('MESSAGE_SENT', () => { try { pruneDirector(); inject(); } catch (e) {} });
  hookSave('CHAT_CHANGED', () => { try { pruneDirector(); inject(); } catch (e) {} });
  /* 生成落地（MESSAGE_RECEIVED / GENERATION_ENDED）：**不删指令**，只重算注入 + 刷新面板状态
   *（待生效 → 已生效 · 可重新生成重试，指令继续随重新生成注入） */
  const onGenLanded = () => {
    try { inject(); } catch (e) {}
    if (panelRoot()) { try { rerender(); } catch (e) {} }
  };
  hookSave('MESSAGE_RECEIVED', onGenLanded);
  if (ET.GENERATION_ENDED) hookSave('GENERATION_ENDED', onGenLanded);
  /* swipe / 删楼 / 编辑后重算注入 —— 重新生成时指令仍在窗口内，继续带上 */
  hookSave('MESSAGE_SWIPED', () => {
    try { pruneDirector(); inject(); } catch (e) {}
    if (panelRoot()) { try { rerender(); } catch (e) {} }
  });
  hookSave('MESSAGE_DELETED', () => {
    try { pruneDirector(); inject(); } catch (e) {}
    if (panelRoot()) { try { rerender(); } catch (e) {} }
  });
  hookSave('MESSAGE_EDITED', () => {
    try { pruneDirector(); inject(); } catch (e) {}
    if (panelRoot()) { try { rerender(); } catch (e) {} }
  });

  /* ---------- 13. 入口：魔棒菜单项（主）+ 顶栏按钮（兜底） ---------- */
  let extMenuMounted = false;
  function mountExtMenuItem() {
    try {
      const doc = hostDoc();
      const menu = doc && doc.getElementById ? doc.getElementById('extensionsMenu') : null;
      if (!menu) return false;
      const old = doc.getElementById(EXT_ITEM_ID);
      if (old && old.parentElement === doc.getElementById(EXT_WRAP_ID)) {
        extMenuMounted = true;
        return true;
      }
      let holder = doc.getElementById(EXT_WRAP_ID);
      if (holder && holder.parentElement !== menu) { try { holder.remove(); } catch (e) { holder = null; } }
      if (!holder) {
        holder = doc.createElement('div');
        holder.id = EXT_WRAP_ID;
        holder.className = 'extension_container';
        menu.appendChild(holder);
      }
      const item = doc.createElement('div');
      item.id = EXT_ITEM_ID;
      item.className = 'list-group-item flex-container flexGap5 interactable';
      item.tabIndex = 0;
      item.setAttribute('role', 'listitem');
      item.title = '特殊系统：为这一场戏添加强制干预（导演指令 / 上帝模式）';
      item.innerHTML = '<div class="fa-fw fa-solid fa-wand-sparkles extensionsMenuExtensionButton"></div>'
        + '<span>编辑特殊系统</span>';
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

  function bindEntryEvents() {
    const win = hostWin();
    if (!win || !win.addEventListener) return;
    try {
      if (win.__tsxtEntryHandler) win.removeEventListener('click', win.__tsxtEntryHandler, true);
    } catch (e) {}
    const handler = (e) => {
      const t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('#' + EXT_ITEM_ID)) {
        log('魔棒菜单项被点击，开始打开面板…（v' + VERSION + '）');
        try { openPanel(); }
        catch (err) { warn('打开面板抛错', err); toast('error', '打开面板失败：' + ((err && err.message) || err)); }
        return;
      }
      if (t.closest('#extensionsMenuButton')) {
        setTimeout(() => { try { mountExtMenuItem(); } catch (err) { warn('补挂魔棒项失败', err); } }, 0);
      }
    };
    win.__tsxtEntryHandler = handler;
    win.addEventListener('click', handler, true);
  }

  /* 历史遗留顶栏按钮：只摘自己那一项，不动别人（三条纪律同世界基底） */
  function clearOwnScriptButton() {
    if (!TH.listButtons || !TH.replaceButtons) return;
    let cur = null;
    try { cur = TH.listButtons(); } catch (e) { return; }
    if (!Array.isArray(cur)) return;
    const mine = cur.filter((b) => b && b.name === BTN_NAME);
    if (!mine.length) return;
    const rest = cur.filter((b) => !(b && b.name === BTN_NAME));
    try { TH.replaceButtons(rest); log('已摘掉历史遗留的顶栏脚本按钮（保留其余 ' + rest.length + ' 项）'); }
    catch (e) { warn('清理顶栏脚本按钮失败（不影响使用）', e); }
  }

  let btnBound = false;
  function refreshButton() {
    try {
      const inMenu = mountExtMenuItem();
      bindEntryEvents();
      if (inMenu) clearOwnScriptButton();
      if (!inMenu && TH_OK && TH.appendButtons) {
        TH.appendButtons([{ name: BTN_NAME, visible: true }]);
        log('入口：顶栏脚本按钮（魔棒菜单挂不上，兜底）');
      } else {
        log(inMenu ? '入口：魔棒菜单' : '入口：找不到 #extensionsMenu，且没有酒馆助手可退；请确认 ST 的魔棒菜单可用');
      }
      if (inMenu || btnBound) return;
      const onHit = () => {
        try { openPanel(); } catch (e) { warn('打开面板抛错', e); }
      };
      if (TH.onButton) { try { TH.onButton(BTN_NAME, onHit); } catch (e) { warn('eventOnButton 绑定失败', e); } }
      if (TH.eventOn && TH.getButtonEvent) {
        try { TH.eventOn(TH.getButtonEvent(BTN_NAME), onHit); } catch (e) { warn('eventOn(getButtonEvent) 绑定失败', e); }
      }
      btnBound = true;
    } catch (e) { warn('注册入口失败', e); }
  }

  /* ---------- 14. 卸载清理 ---------- */
  let tornDown = false;
  const flushOnLeave = () => { try { if (!flushPersist()) persist(); } catch (e) {} };
  const onVisChange = () => { if (typeof document !== 'undefined' && document.visibilityState === 'hidden') flushOnLeave(); };

  function teardown() {
    if (tornDown) return;
    tornDown = true;
    try {
      flushPersist();
      const c = ctx();
      for (const [ev, cb] of hooked) {
        if (c.eventSource && typeof c.eventSource.removeListener === 'function') c.eventSource.removeListener(ev, cb);
        else if (c.eventSource && typeof c.eventSource.off === 'function') c.eventSource.off(ev, cb);
      }
      hooked.length = 0;
      if (typeof c.setExtensionPrompt === 'function') {
        const none = (PT.NONE != null ? PT.NONE : (PT.IN_NONE != null ? PT.IN_NONE : -1));
        try { c.setExtensionPrompt(TAG_IN, '', none, INJECT_DEPTH, false); } catch (e) {}
        try { c.setExtensionPrompt(TAG_DIR, '', none, DIRECTOR_DEPTH, false); } catch (e) {}
        try { c.setExtensionPrompt(TAG_DIR_LEGACY, '', none, 0, false); } catch (e) {}
      }
      closePanel();
      try {
        const wrap = hostDoc().getElementById(EXT_WRAP_ID);
        if (wrap && wrap.remove) wrap.remove();
        else {
          const mi = hostDoc().getElementById(EXT_ITEM_ID);
          if (mi && mi.remove) mi.remove();
        }
      } catch (e) {}
      try {
        const win = hostWin();
        if (win && win.__tsxtEntryHandler) {
          win.removeEventListener('click', win.__tsxtEntryHandler, true);
          win.__tsxtEntryHandler = null;
        }
        if (win && win.__tsxtOpen) win.__tsxtOpen = null;
        if (win && win.removeEventListener) win.removeEventListener('resize', syncPanelH);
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
    if (globalThis.$ && typeof globalThis.$(window).on === 'function') globalThis.$(window).on('pagehide', teardown);
    else window.addEventListener('pagehide', teardown);
  } catch (e) { warn('注册卸载钩子失败', e); }
  try {
    if (typeof document !== 'undefined' && document.addEventListener) {
      document.addEventListener('visibilitychange', onVisChange);
    }
    window.addEventListener('beforeunload', flushOnLeave);
  } catch (e) { warn('注册落盘钩子失败', e); }
  try { const w = hostWin(); if (w && w.addEventListener) w.addEventListener('resize', syncPanelH); } catch (e) {}

  /* ---------- 15. 启动 ---------- */
  log('已加载 v' + VERSION + '。注入 key =', TAG_IN, '/', TAG_DIR,
      '｜CHAT_CHANGED =', ET.CHAT_CHANGED ? 'OK' : '失败',
      '｜面板入口 =', TH_OK ? 'OK' : '降级为纯注入');
  log('已挂事件 =', hooked.length ? hooked.map((h) => h[0]).join(' / ') : '（无）');
  try { hostWin().__tsxtOpen = () => openPanel(); } catch (e) {}
  refreshButton();
  inject();
  return { teardown, openPanel, inject, version: VERSION };
}
