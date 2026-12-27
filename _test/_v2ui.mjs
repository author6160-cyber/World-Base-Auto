/* ============================================================
 * 世界基底（自动） · v2 面板 UI 共享夹具（jsdom 双 document）
 * ------------------------------------------------------------
 * 从 test-ui-v2.mjs 抽出：假 ST 上下文 + 父/iframe 双窗口 + 面板操作助手。
 * 迁移后的旧 UI 测试（search / hint / trash / rel-* / 模板 等）统一 import。
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

function jsdomUrlCandidates() {
  const list = [];
  if (process.env.ST_JSDOM_URL) list.push(process.env.ST_JSDOM_URL);
  try {
    const ws = path.resolve(path.dirname(process.execPath), '..', '..', 'workspace', 'node_modules');
    list.push(pathToFileURL(path.join(ws, 'jsdom', 'lib', 'api.js')).href);
  } catch (e) { /* ignore */ }
  list.push('jsdom');
  return list;
}
let JSDOM;
{
  let lastErr = null;
  for (const c of jsdomUrlCandidates()) {
    if (!c) continue;
    try { ({ JSDOM } = await import(c)); break; } catch (e) { lastErr = e; }
  }
  if (!JSDOM) { console.log('SKIP: 未安装 jsdom（' + (lastErr && lastErr.message) + '）'); process.exit(0); }
}

export const SRC = fs.readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'script', '编辑器.src.js'), 'utf8');

export const parentWin = new JSDOM('<!doctype html><html><body></body></html>').window;
export const iframeWin = new JSDOM('<!doctype html><html><body></body></html>').window;
Object.defineProperty(iframeWin, 'parent', { value: parentWin, configurable: true });

export const storeMap = new Map();
export const meta = {};
export const listeners = {};
export const injections = {};
export const btnHandlers = {};
export const ctx = {
  chatMetadata: meta,
  chatId: 'fake-chat-id',
  getCurrentChatId: () => 'fake-chat-id',
  chat: [{ is_user: true, mes: '开始' }],
  name1: '',
  substituteParams(s) { return String(s == null ? '' : s).replace(/<\s*user\s*>/gi, () => String(ctx.name1 || '')).replace(/\{\{\s*user\s*\}\}/gi, () => String(ctx.name1 || '')); },
  event_types: {
    MESSAGE_RECEIVED: 'message_received', MESSAGE_SWIPED: 'message_swiped',
    MESSAGE_SENT: 'message_sent', CHAT_CHANGED: 'chat_id_changed', CHAT_LOADED: 'chat_loaded',
    MESSAGE_DELETED: 'message_deleted', MESSAGE_EDITED: 'message_edited',
    GENERATION_AFTER_COMMANDS: 'G',
  },
  extension_prompt_types: { NONE: -1, IN_CHAT: 1, BEFORE_PROMPT: 2 },
  eventSource: { on(e, cb) { (listeners[e] = listeners[e] || []).push(cb); }, removeListener() {} },
  setExtensionPrompt(k, v, p, d) { injections[k] = { value: v, pos: p, depth: d }; },
  saveMetadata() {},
  accountStorage: { getItem: (k) => (storeMap.has(k) ? storeMap.get(k) : null), setItem: (k, v) => { storeMap.set(k, String(v)); } },
};
export const toastLog = [];
parentWin.toastr = {
  info(m) { toastLog.push(['info', m]); }, success(m) { toastLog.push(['success', m]); },
  warning(m) { toastLog.push(['warning', m]); }, error(m) { toastLog.push(['error', m]); },
};
export const promptLog = [];
export function setPromptSeq(arr) {
  promptLog._seq = (arr || []).slice();
  parentWin.prompt = (msg, def) => { promptLog.push(msg); return promptLog._seq ? promptLog._seq.shift() : (promptLog._next); };
}
export function setPromptNext(v) { promptLog._next = v; }
parentWin.prompt = (msg, def) => { promptLog.push(msg); return promptLog._next; };
parentWin.confirm = () => true;

const sandbox = {
  SillyTavern: { getContext: () => ctx },
  console, window: iframeWin, document: iframeWin.document, navigator: iframeWin.navigator,
  appendInexistentScriptButtons: () => {}, eventOnButton: (n, cb) => { btnHandlers[n] = cb; },
};
sandbox.globalThis = sandbox;
sandbox.addEventListener = () => {};
const fn = new Function('globalThis', 'window', 'document', 'navigator', 'SillyTavern', 'console',
  'appendInexistentScriptButtons', 'eventOnButton', SRC);
fn(sandbox, iframeWin, iframeWin.document, iframeWin.navigator, sandbox.SillyTavern, console,
  sandbox.appendInexistentScriptButtons, sandbox.eventOnButton);

export const P = () => parentWin.document.getElementById('sjda-panel');
export const click = (el) => { if (el) el.dispatchEvent(new parentWin.MouseEvent('click', { bubbles: true })); };
export const fire = (ev) => (listeners[ev] || []).forEach((cb) => { try { cb(); } catch (e) { console.log('   (事件回抛 ' + ev + ': ' + e.message + ')'); } });
export const baseOf = () => JSON.parse(meta.sjda_base || '{"v":2,"cats":[]}');
export const catOf = (name) => (baseOf().cats || []).find((c) => c.name === name) || { items: [] };
export const itemOf = (cat, title) => (catOf(cat).items || []).find((x) => x && x.title === title) || null;
export const relCatOf = () => (baseOf().cats || []).find((c) => c.name === '人物关系') || { items: [] };
export function openCur() { btnHandlers['编辑世界基底（自动）'](); const tab = P() && P().querySelector('[data-sjda-tab="cur"]'); if (tab) click(tab); }
export function closeP() { const b = P() && P().querySelector('[data-sjda-close]'); if (b) click(b); }
export function setInput(el, v) { el.value = v; el.dispatchEvent(new parentWin.Event('input', { bubbles: true })); }
export function openCat(name) {
  const row = Array.from(P().querySelectorAll('.sjda-catrow')).find((c) => c.querySelector('.sjda-cardname').textContent === name);
  if (!row) return;
  if (!row.classList.contains('sjda-catrow-open')) click(row.querySelector('[data-sjda-opencat]'));
}
export function pickAttr(sel, attr, prefix) {
  return Array.from(P().querySelectorAll(sel)).find((el) => String(el.getAttribute(attr) || '').startsWith(prefix)) || null;
}
export function openSheetBy(attr) {
  const el = P().querySelector('[' + attr + ']');
  if (el) click(el);
  return P().querySelector('.sjda-sheet');
}

export function makeChecker() {
  let pass = 0, fail = 0;
  const check = (n, c, e) => c ? (pass++, console.log('  PASS  ' + n))
    : (fail++, console.log('  FAIL  ' + n + (e ? '  >> ' + e : '')));
  const done = () => { console.log('\n----------------------------------------'); console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败'); process.exit(fail ? 1 : 0); };
  return { check, done };
}
