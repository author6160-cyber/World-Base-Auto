/* ============================================================
 * 世界基底（自动） · SillyTavern 原生扩展入口
 * ------------------------------------------------------------
 * 零配置开箱即用，不依赖酒馆助手（Tavern Helper）：
 *   1. 内置 5 条常驻规则自动注入（无需手动导入全局世界书，免疫 tokenBudget 丢弃）
 *   2. 内置 <world_edit> 双层隐藏（无需手动挂载全局正则）：
 *      · 提示词层：通过 manifest.generate_interceptor 浅克隆消息去块（绝不修改原始 chat[i].mes）
 *      · 显示层：监听渲染/编辑/滑动/流式事件，用 messageFormatting 重绘干净视图
 *   3. 内置两个零耦合面板模块：
 *      · 世界基底（自动）编辑器（魔棒菜单 + 扩展设置抽屉入口）
 *      · 特殊系统面板（导演指令 + 上帝模式）
 *   4. 在 ST「扩展」面板提供四个独立开关与一键打开入口，随时热启停并彻底清理注入槽
 * ============================================================ */
import { BUILTIN_RULES, RULES_BOOK_NAME, RULES_TOTAL_CHARS } from './ext/rules.js';
import { bootEditor } from './ext/editor.js';
import { bootSpecial } from './ext/special.js';

const EXT_TAG = '[世界基底（自动）·扩展]';
const SETTINGS_KEY = 'world_base_auto';
const SETTINGS_DOM_ID = 'sjda-ext-settings';

export const RULE_SLOTS = {
  wbTop: 'sjda_rule_top',
  wbD1: 'sjda_rule_d1',
  spTop: 'tsxt_rule_top',
  spD1: 'tsxt_rule_d1',
};

export const DEFAULT_SETTINGS = Object.freeze({
  enableWorldBase: true,
  enableSpecial: true,
  builtinRules: true,
  builtinHide: true,
});

const WE_OPEN_RE = /[<＜]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞]/i;
const WE_BLOCK_RE = /(^[ \t]*|<\/tableEdit>[ \t]*)[<＜]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞][\s\S]*?[<＜]\s*[\/／]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞][ \t]*$/gim;
const WE_STREAM_TAIL_RE = /(^[ \t]*|\n[ \t]*|<\/tableEdit>[ \t]*)[<＜]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞][\s\S]*$/i;

const log = (...a) => { try { console.log(EXT_TAG, ...a); } catch (e) {} };
const warn = (...a) => { try { console.warn(EXT_TAG, ...a); } catch (e) {} };

function getCtx() {
  try {
    if (globalThis.SillyTavern && typeof globalThis.SillyTavern.getContext === 'function') {
      return globalThis.SillyTavern.getContext();
    }
  } catch (e) {}
  return null;
}
const ctx = () => getCtx() || {};

/* ---------- 1. 纯函数：<world_edit> 隐藏与规则分槽 ---------- */

export function stripWorldEdit(text, opts = {}) {
  const raw = String(text == null ? '' : text);
  if (!raw || !WE_OPEN_RE.test(raw)) return raw;
  let out = raw.replace(WE_BLOCK_RE, '$1');
  if (opts && opts.streaming) {
    out = out.replace(WE_STREAM_TAIL_RE, '$1');
  }
  if (out !== raw) {
    out = out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/[ \t\r\n]+$/, '');
  }
  return out;
}

export function buildRuleSlots(settings) {
  const s = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  const by = (scope, isTop) => BUILTIN_RULES
    .filter((r) => r.scope === scope && (isTop ? r.position !== 4 : r.position === 4))
    .sort((a, b) => a.order - b.order)
    .map((r) => r.content.trim())
    .filter(Boolean)
    .join('\n\n');

  const wbOn = !!(s.enableWorldBase && s.builtinRules);
  const spOn = !!(s.enableSpecial && s.builtinRules);
  return {
    [RULE_SLOTS.wbTop]: wbOn ? by('world_base', true) : '',
    [RULE_SLOTS.wbD1]: wbOn ? by('world_base', false) : '',
    [RULE_SLOTS.spTop]: spOn ? by('special', true) : '',
    [RULE_SLOTS.spD1]: spOn ? by('special', false) : '',
  };
}

export function buildRulesWorldbookJson() {
  const entries = {};
  const sorted = BUILTIN_RULES.slice().sort((a, b) => Number(a.uid) - Number(b.uid));
  sorted.forEach((r, i) => {
    entries[String(i)] = {
      uid: i,
      key: [],
      keysecondary: [],
      comment: String(r.comment || ''),
      content: String(r.content || ''),
      constant: true,
      selective: false,
      selectiveLogic: 0,
      addMemo: true,
      order: Number(r.order),
      position: Number(r.position),
      disable: false,
      excludeRecursion: true,
      preventRecursion: true,
      delayUntilRecursion: false,
      probability: 100,
      useProbability: true,
      depth: Number(r.depth),
      group: '',
      groupOverride: false,
      groupWeight: 100,
      scanDepth: null,
      caseSensitive: null,
      matchWholeWords: null,
      useGroupScoring: null,
      automationId: '',
      role: 0,
      vectorized: false,
      displayIndex: i,
      cooldown: 0,
      delay: 0,
      ignoreBudget: true,
      matchCharacterDepthPrompt: false,
      matchCharacterDescription: false,
      matchCharacterPersonality: false,
      matchCreatorNotes: false,
      matchPersonaDescription: false,
      matchScenario: false,
      outletName: '',
      sticky: 0,
      triggers: [],
      characterFilter: { isExclude: false, names: [], tags: [] },
      extensions: { ignore_budget: true },
    };
  });
  const book = {
    name: RULES_BOOK_NAME,
    description: '世界基底（自动）+ 特殊系统（共用一本）：世界设定即事实（遵守法则 / 最高铁律 / 写入协议）+ 特殊系统强制干预（导演指令 / 上帝模式：遵守法则 / 子块语义）。5 条常驻。',
    scanDepth: 4,
    tokenBudget: 2800,
    recursiveScanning: true,
    extensions: {
      type: 'asset',
      depth: 4,
      budget: 2800,
      partial_match: false,
    },
    entries,
  };
  return JSON.stringify(book, null, 2) + '\n';
}

function textHash(s) {
  let h = 5381;
  const str = String(s || '');
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) & 0x7fffffff;
  return str.length + ':' + h.toString(36);
}

/* ---------- 2. 扩展设置持久化 ---------- */

function readSettings() {
  const c = ctx();
  const es = c.extensionSettings;
  if (!es || typeof es !== 'object') return { ...DEFAULT_SETTINGS };
  const raw = es[SETTINGS_KEY];
  if (!raw || typeof raw !== 'object') {
    es[SETTINGS_KEY] = { ...DEFAULT_SETTINGS };
    return es[SETTINGS_KEY];
  }
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    if (typeof raw[k] !== 'boolean') raw[k] = v;
  }
  return raw;
}

function saveSettings() {
  try {
    const c = ctx();
    if (typeof c.saveSettingsDebounced === 'function') { c.saveSettingsDebounced(); return; }
    if (typeof c.saveSettings === 'function') { c.saveSettings(); }
  } catch (e) { warn('保存扩展设置失败', e); }
}

/* ---------- 3. 内置规则注入（免疫世界书预算） ---------- */

function syncBuiltinRules() {
  const c = ctx();
  if (typeof c.setExtensionPrompt !== 'function') return;
  const PT = c.extension_prompt_types || c.extensionPromptTypes || {};
  const posPrompt = (PT.IN_PROMPT != null) ? PT.IN_PROMPT : 0;
  const posChat = (PT.IN_CHAT != null) ? PT.IN_CHAT : 1;
  const posNone = (PT.NONE != null) ? PT.NONE : -1;

  const slots = buildRuleSlots(readSettings());
  const apply = (key, val, pos, depth) => {
    try {
      c.setExtensionPrompt(key, val, val ? pos : posNone, depth, false);
    } catch (e) { warn('注入内置规则失败 ' + key, e); }
  };

  apply(RULE_SLOTS.wbTop, slots[RULE_SLOTS.wbTop], posPrompt, 0);
  apply(RULE_SLOTS.wbD1, slots[RULE_SLOTS.wbD1], posChat, 1);
  apply(RULE_SLOTS.spTop, slots[RULE_SLOTS.spTop], posPrompt, 0);
  apply(RULE_SLOTS.spD1, slots[RULE_SLOTS.spD1], posChat, 1);
}

function clearBuiltinRules() {
  const c = ctx();
  if (typeof c.setExtensionPrompt !== 'function') return;
  const PT = c.extension_prompt_types || c.extensionPromptTypes || {};
  const posNone = (PT.NONE != null) ? PT.NONE : -1;
  for (const key of Object.values(RULE_SLOTS)) {
    try { c.setExtensionPrompt(key, '', posNone, 0, false); } catch (e) {}
  }
}

function detectLegacyWorldbooks() {
  const found = [];
  try {
    const c = ctx();
    const list = (c.extensionSettings && c.extensionSettings.world_info && Array.isArray(c.extensionSettings.world_info.selected_world_info))
      ? c.extensionSettings.world_info.selected_world_info
      : (Array.isArray(globalThis.selected_world_info) ? globalThis.selected_world_info : []);
    for (const name of list) {
      const s = String(name || '');
      if (s === RULES_BOOK_NAME || s === '【特殊系统】' || s === '世界基底-自动-世界书') found.push(s);
    }
  } catch (e) {}
  return found;
}

/* ---------- 4. 内置 <world_edit> 双层隐藏（零全局正则） ---------- */

function isBuiltinHideOn() {
  const s = readSettings();
  return !!(s.enableWorldBase && s.builtinHide);
}

function syncHideFlag() {
  globalThis.__sjdaExtBuiltinHide = isBuiltinHideOn();
}

function getChatDocument() {
  return (typeof document !== 'undefined') ? document : null;
}

function hideOneMessageDisplay(mesId, opts = {}) {
  if (!isBuiltinHideOn()) return false;
  const doc = getChatDocument();
  if (!doc) return false;
  const c = ctx();
  const chat = c.chat;
  const id = Number(mesId);
  if (!Array.isArray(chat) || !Number.isInteger(id) || id < 0 || id >= chat.length) return false;
  const msg = chat[id];
  if (!msg || msg.is_user) return false;
  const sourceMes = (opts && typeof opts.overrideMes === 'string' && opts.overrideMes)
    ? opts.overrideMes
    : (typeof msg.mes === 'string' ? msg.mes : '');
  if (!sourceMes || !WE_OPEN_RE.test(sourceMes)) return false;

  const el = doc.querySelector('#chat .mes[mesid="' + id + '"] .mes_text');
  if (!el) return false;

  const streaming = !!(opts && opts.streaming);
  const cleanMes = stripWorldEdit(sourceMes, { streaming });
  const fp = textHash((streaming ? 'S|' : 'F|') + sourceMes);

  if (el.dataset && el.dataset.sjdaHideFp === fp && !WE_OPEN_RE.test(el.textContent || '')) {
    return false;
  }

  if (typeof c.messageFormatting === 'function') {
    try {
      const html = c.messageFormatting(cleanMes, msg.name, msg.is_system, msg.is_user, id);
      if (typeof html === 'string' && el.innerHTML !== html) el.innerHTML = html;
    } catch (e) {
      warn('重绘隐藏区块失败', e);
    }
  } else {
    try {
      const nodes = el.querySelectorAll('world_edit, custom-world_edit');
      nodes.forEach((n) => n.remove());
      const cur = el.innerHTML;
      const next = stripWorldEdit(cur, { streaming });
      if (next !== cur) el.innerHTML = next;
    } catch (e) {}
  }

  if (el.dataset) el.dataset.sjdaHideFp = fp;
  return true;
}

function hideAllRenderedMessages() {
  if (!isBuiltinHideOn()) return;
  const doc = getChatDocument();
  if (!doc) return;
  const nodes = doc.querySelectorAll('#chat .mes[mesid]');
  for (const node of nodes) {
    const mid = node.getAttribute('mesid');
    if (mid != null && mid !== '') hideOneMessageDisplay(Number(mid), { streaming: false });
  }
}

function restoreRenderedMessages() {
  const doc = getChatDocument();
  if (!doc) return;
  const c = ctx();
  const chat = c.chat;
  if (!Array.isArray(chat)) return;
  const nodes = doc.querySelectorAll('#chat .mes[mesid]');
  for (const node of nodes) {
    const mid = Number(node.getAttribute('mesid'));
    const el = node.querySelector('.mes_text');
    if (!el || !el.dataset || !el.dataset.sjdaHideFp) continue;
    delete el.dataset.sjdaHideFp;
    const msg = chat[mid];
    if (msg && typeof c.messageFormatting === 'function') {
      try {
        el.innerHTML = c.messageFormatting(msg.mes, msg.name, msg.is_system, msg.is_user, mid);
      } catch (e) {}
    }
  }
}

/* 提示词层拦截器（由 manifest.json generate_interceptor 注册）
 * ⚠️ 官方文档硬规则：chat 数组里的消息对象是可变的，绝不可原地改 m.mes；
 *    必须浅克隆替换 chat[i] = { ...m, mes: cleaned }，保证 ctx().chat 原文完整供脚本消费与重放。 */
export async function worldBaseAutoInterceptor(chat, contextSize, abort, type) {
  if (!extActive) return;
  syncBuiltinRules();
  if (!isBuiltinHideOn() || !Array.isArray(chat)) return;
  for (let i = 0; i < chat.length; i++) {
    const m = chat[i];
    if (!m || m.is_user || typeof m.mes !== 'string') continue;
    if (!WE_OPEN_RE.test(m.mes)) continue;
    const cleaned = stripWorldEdit(m.mes, { streaming: false });
    if (cleaned !== m.mes) {
      chat[i] = { ...m, mes: cleaned };
    }
  }
}
globalThis.worldBaseAutoInterceptor = worldBaseAutoInterceptor;

/* ---------- 5. 扩展事件与 DOM 观察器 ---------- */

let extActive = false;
let editorHandle = null;
let specialHandle = null;
const extHooked = [];
let chatObserver = null;
let obsScheduled = false;

function hookExt(eventName, cb) {
  try {
    const c = ctx();
    const ET = c.event_types || c.eventTypes || {};
    const es = c.eventSource;
    if (es && ET[eventName]) {
      es.on(ET[eventName], cb);
      extHooked.push([ET[eventName], cb]);
    }
  } catch (e) {}
}

function unhookExtAll() {
  const c = ctx();
  const es = c.eventSource;
  for (const [ev, cb] of extHooked) {
    try {
      if (es && typeof es.removeListener === 'function') es.removeListener(ev, cb);
      else if (es && typeof es.off === 'function') es.off(ev, cb);
    } catch (e) {}
  }
  extHooked.length = 0;
}

function bindDisplayHooks() {
  unhookExtAll();

  const onMsg = (mesId) => {
    if (mesId != null) hideOneMessageDisplay(mesId, { streaming: false });
    else hideAllRenderedMessages();
  };
  const onChat = () => {
    syncBuiltinRules();
    hideAllRenderedMessages();
    refreshSettingsDrawer();
  };
  const onStream = (streamedText) => {
    const c = ctx();
    if (Array.isArray(c.chat) && c.chat.length) {
      hideOneMessageDisplay(c.chat.length - 1, {
        streaming: true,
        overrideMes: (typeof streamedText === 'string' && streamedText) ? streamedText : null,
      });
    }
  };

  hookExt('CHARACTER_MESSAGE_RENDERED', onMsg);
  hookExt('MESSAGE_UPDATED', onMsg);
  hookExt('MESSAGE_EDITED', onMsg);
  hookExt('MESSAGE_SWIPED', onMsg);
  hookExt('MESSAGE_RECEIVED', onMsg);
  hookExt('GENERATION_ENDED', () => hideAllRenderedMessages());
  hookExt('CHAT_CHANGED', onChat);
  hookExt('CHAT_LOADED', onChat);
  hookExt('MORE_MESSAGES_LOADED', () => hideAllRenderedMessages());
  hookExt('STREAM_TOKEN_RECEIVED', onStream);
  hookExt('GENERATION_AFTER_COMMANDS', syncBuiltinRules);
  hookExt('MESSAGE_SENT', syncBuiltinRules);

  startChatObserver();
}

function stopChatObserver() {
  if (chatObserver) {
    try { chatObserver.disconnect(); } catch (e) {}
    chatObserver = null;
  }
  obsScheduled = false;
}

function startChatObserver() {
  stopChatObserver();
  const doc = getChatDocument();
  const MO = (typeof MutationObserver === 'function') ? MutationObserver : null;
  if (!doc || !MO) return;
  const chatEl = doc.getElementById('chat');
  if (!chatEl) return;

  chatObserver = new MO(() => {
    if (!isBuiltinHideOn() || obsScheduled) return;
    obsScheduled = true;
    setTimeout(() => {
      obsScheduled = false;
      if (extActive && isBuiltinHideOn()) hideAllRenderedMessages();
    }, 30);
  });
  try {
    chatObserver.observe(chatEl, { childList: true, subtree: true });
  } catch (e) { stopChatObserver(); }
}

/* ---------- 6. 模块热启停 ---------- */

function syncModules() {
  const s = readSettings();
  syncHideFlag();

  if (s.enableWorldBase && !editorHandle) {
    try { editorHandle = bootEditor() || null; }
    catch (e) { warn('启动世界基底编辑器失败', e); }
  } else if (!s.enableWorldBase && editorHandle) {
    try { editorHandle.teardown(); } catch (e) {}
    editorHandle = null;
  }

  if (s.enableSpecial && !specialHandle) {
    try { specialHandle = bootSpecial() || null; }
    catch (e) { warn('启动特殊系统面板失败', e); }
  } else if (!s.enableSpecial && specialHandle) {
    try { specialHandle.teardown(); } catch (e) {}
    specialHandle = null;
  }

  syncBuiltinRules();
  if (isBuiltinHideOn()) hideAllRenderedMessages();
  else restoreRenderedMessages();
  refreshSettingsDrawer();
}

/* ---------- 7. ST 原生扩展设置抽屉 ---------- */

function downloadRulesWorldbook() {
  const json = buildRulesWorldbookJson();
  const filename = '世界基底-自动-世界书.json';
  const doc = getChatDocument();
  const win = typeof window !== 'undefined' ? window : globalThis;
  const URLApi = (win && win.URL) || (typeof URL !== 'undefined' ? URL : null);
  if (doc && typeof Blob === 'function' && URLApi && typeof URLApi.createObjectURL === 'function') {
    try {
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URLApi.createObjectURL(blob);
      const a = doc.createElement('a');
      a.href = url;
      a.download = filename;
      a.style.display = 'none';
      doc.body.appendChild(a);
      a.click();
      setTimeout(() => {
        try { a.remove(); } catch (e) {}
        try { URLApi.revokeObjectURL(url); } catch (e) {}
      }, 200);
      try { if (win.toastr && typeof win.toastr.success === 'function') win.toastr.success('已导出「' + filename + '」，导入酒馆世界书并取消勾选「内置 5 条常驻规则自动注入」即可对比测试。'); } catch (e) {}
      return true;
    } catch (e) {
      warn('下载世界书 JSON 失败，尝试复制剪贴板', e);
    }
  }
  try {
    if (win && win.navigator && win.navigator.clipboard && typeof win.navigator.clipboard.writeText === 'function') {
      win.navigator.clipboard.writeText(json);
      try { if (win.toastr && typeof win.toastr.info === 'function') win.toastr.info('已将规则世界书 JSON 复制到剪贴板。'); } catch (e) {}
      return true;
    }
  } catch (e) {}
  warn('当前环境不支持下载或复制剪贴板，请直接导入仓库内的 books/世界基底-自动-世界书.json');
  return false;
}

function mountSettingsDrawer() {
  const doc = getChatDocument();
  if (!doc) return;
  const host = doc.getElementById('extensions_settings2') || doc.getElementById('extensions_settings');
  if (!host) return;

  let root = doc.getElementById(SETTINGS_DOM_ID);
  if (!root) {
    root = doc.createElement('div');
    root.id = SETTINGS_DOM_ID;
    root.className = 'extension_container';
    root.innerHTML = [
      '<div class="inline-drawer">',
      '  <div class="inline-drawer-toggle inline-drawer-header">',
      '    <b>世界基底（自动）</b>',
      '    <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>',
      '  </div>',
      '  <div class="inline-drawer-content">',
      '    <div class="sjda-exts-meta" data-sjda-exts-status></div>',
      '    <div class="sjda-exts-actions">',
      '      <button type="button" class="menu_button" data-sjda-exts-open="editor">打开世界基底面板</button>',
      '      <button type="button" class="menu_button" data-sjda-exts-open="special">打开特殊系统面板</button>',
      '      <button type="button" class="menu_button" data-sjda-exts-export-wb="1">导出规则世界书 JSON</button>',
      '    </div>',
      '    <label class="sjda-exts-row"><input type="checkbox" data-sjda-exts-opt="enableWorldBase">',
      '      <span><b>启用世界基底（自动）</b><span class="sjda-exts-sub">设定面板、触发分流注入、设定方向与 &lt;world_edit&gt; 自动维护</span></span></label>',
      '    <label class="sjda-exts-row"><input type="checkbox" data-sjda-exts-opt="enableSpecial">',
      '      <span><b>启用特殊系统</b><span class="sjda-exts-sub">导演指令（一次性 IN_CHAT d0）与上帝模式</span></span></label>',
      '    <label class="sjda-exts-row"><input type="checkbox" data-sjda-exts-opt="builtinRules">',
      '      <span><b>内置 5 条常驻规则自动注入</b><span class="sjda-exts-sub">无需手动导入世界书（取消勾选并导入规则世界书 JSON 可对比「世界书 vs 插件注入」效果，共 ' + RULES_TOTAL_CHARS + ' 字）</span></span></label>',
      '    <label class="sjda-exts-row"><input type="checkbox" data-sjda-exts-opt="builtinHide">',
      '      <span><b>内置隐藏 &lt;world_edit&gt;</b><span class="sjda-exts-sub">聊天显示与历史提示词双隐藏，无需手动挂载全局正则</span></span></label>',
      '    <div class="sjda-exts-warn" data-sjda-exts-warn style="display:none"></div>',
      '  </div>',
      '</div>',
    ].join('\n');

    root.addEventListener('click', (ev) => {
      const exportBtn = ev.target && ev.target.closest ? ev.target.closest('[data-sjda-exts-export-wb]') : null;
      if (exportBtn) {
        downloadRulesWorldbook();
        return;
      }
      const btn = ev.target && ev.target.closest ? ev.target.closest('[data-sjda-exts-open]') : null;
      if (!btn) return;
      const which = btn.getAttribute('data-sjda-exts-open');
      if (which === 'editor') {
        if (!editorHandle) {
          const s = readSettings();
          s.enableWorldBase = true;
          saveSettings();
          syncModules();
        }
        if (editorHandle && typeof editorHandle.openPanel === 'function') editorHandle.openPanel();
      } else if (which === 'special') {
        if (!specialHandle) {
          const s = readSettings();
          s.enableSpecial = true;
          saveSettings();
          syncModules();
        }
        if (specialHandle && typeof specialHandle.openPanel === 'function') specialHandle.openPanel();
      }
    });

    root.addEventListener('change', (ev) => {
      const inp = ev.target && ev.target.closest ? ev.target.closest('[data-sjda-exts-opt]') : null;
      if (!inp) return;
      const key = inp.getAttribute('data-sjda-exts-opt');
      if (!(key in DEFAULT_SETTINGS)) return;
      const s = readSettings();
      s[key] = !!inp.checked;
      saveSettings();
      syncModules();
    });

    host.appendChild(root);
  }
  refreshSettingsDrawer();
}

function refreshSettingsDrawer() {
  const doc = getChatDocument();
  if (!doc) return;
  const root = doc.getElementById(SETTINGS_DOM_ID);
  if (!root) return;
  const s = readSettings();
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    const inp = root.querySelector('[data-sjda-exts-opt="' + key + '"]');
    if (inp) inp.checked = !!s[key];
  }
  const statusEl = root.querySelector('[data-sjda-exts-status]');
  if (statusEl) {
    const ev = editorHandle ? ('v' + editorHandle.version) : '已停用';
    const sv = specialHandle ? ('v' + specialHandle.version) : '已停用';
    statusEl.textContent = '原生扩展模式（无需酒馆助手）｜编辑器 ' + ev + ' ｜特殊系统 ' + sv;
  }
  const warnEl = root.querySelector('[data-sjda-exts-warn]');
  if (warnEl) {
    const legacy = s.builtinRules ? detectLegacyWorldbooks() : [];
    if (legacy.length) {
      warnEl.style.display = '';
      warnEl.textContent = '提示：检测到旧世界书「' + legacy.join('、') + '」仍处于勾选状态；当前已开启内置规则自动注入，建议取消勾选旧世界书以免重复注入。';
    } else {
      warnEl.style.display = 'none';
      warnEl.textContent = '';
    }
  }
}

function removeSettingsDrawer() {
  const doc = getChatDocument();
  if (!doc) return;
  const root = doc.getElementById(SETTINGS_DOM_ID);
  if (root && root.remove) root.remove();
}

/* ---------- 8. 生命周期钩子与启动 ---------- */

export function activate() {
  if (extActive) return;
  if (!getCtx()) {
    warn('拿不到 SillyTavern 上下文，跳过启动。');
    return;
  }
  extActive = true;
  syncHideFlag();
  bindDisplayHooks();
  syncModules();
  mountSettingsDrawer();
  globalThis.__worldBaseAutoExt = {
    version: editorHandle ? editorHandle.version : '3.2.0',
    specialVersion: specialHandle ? specialHandle.version : '2.3.0',
    openEditor: () => editorHandle && editorHandle.openPanel(),
    openSpecial: () => specialHandle && specialHandle.openPanel(),
    settings: () => ({ ...readSettings() }),
    teardown: teardownExtension,
  };
  log('原生扩展已就绪（内置规则 + 内置隐藏 + 双面板）。');
}

export function teardownExtension() {
  if (!extActive && !editorHandle && !specialHandle) return;
  extActive = false;
  globalThis.__sjdaExtBuiltinHide = false;
  stopChatObserver();
  unhookExtAll();
  clearBuiltinRules();
  if (editorHandle) {
    try { editorHandle.teardown(); } catch (e) {}
    editorHandle = null;
  }
  if (specialHandle) {
    try { specialHandle.teardown(); } catch (e) {}
    specialHandle = null;
  }
  restoreRenderedMessages();
  removeSettingsDrawer();
  log('原生扩展已卸载清理。');
}

export function onEnable() { activate(); }
export function onDisable() { teardownExtension(); }
export function onDelete() { teardownExtension(); }

/* 兼容未自动调用 hooks.activate 的 ST 版本：DOM 就绪后幂等启动 */
function autoBoot() {
  if (globalThis.__SJDA_EXT_NO_AUTOBOOT) return;
  if (typeof globalThis.$ === 'function') {
    globalThis.$(() => {
      if (!extActive && getCtx()) activate();
    });
  } else if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => { if (!extActive && getCtx()) activate(); }, { once: true });
    } else if (getCtx()) {
      activate();
    }
  }
}

autoBoot();
