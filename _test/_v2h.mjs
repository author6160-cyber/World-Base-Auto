/* ============================================================
 * 世界基底（自动） · v2 核心测试共享夹具（v4.0.x 测试迁移）
 * ------------------------------------------------------------
 * 从 test-v2.mjs 抽出：假 ST 上下文 + 脚本加载 + 注入/写入助手。
 * 新迁移的旧测试（world-edit / base / rel-multi 等）统一从这里 import，
 * 不再各抄一套 v1 固件。
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SRC = fs.readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'script', '编辑器.src.js'), 'utf8');

export function makeHarness() {
  const listeners = {}, injections = {}, meta = {};
  const ctx = {
    chatMetadata: meta,
    chatId: 'fake-chat-id',
    getCurrentChatId: () => 'fake-chat-id',
    chat: [{ is_user: true, mes: '开始' }],
    name1: '',
    substituteParams(s) { return String(s == null ? '' : s).replace(/<\s*user\s*>/gi, () => String(ctx.name1 || '')).replace(/\{\{\s*user\s*\}\}/gi, () => String(ctx.name1 || '')); },
    event_types: {
      MESSAGE_RECEIVED: 'message_received', MESSAGE_DELETED: 'message_deleted', MESSAGE_EDITED: 'message_edited',
      MESSAGE_SWIPED: 'message_swiped', CHAT_CHANGED: 'chat_id_changed', CHAT_LOADED: 'chat_loaded',
      GENERATION_AFTER_COMMANDS: 'GENERATION_AFTER_COMMANDS',
    },
    extension_prompt_types: { NONE: -1, IN_PROMPT: 0, IN_CHAT: 1, BEFORE_PROMPT: 2 },
    eventSource: {
      on(ev, cb) { (listeners[ev] = listeners[ev] || []).push(cb); },
      removeListener(ev, cb) { if (listeners[ev]) listeners[ev] = listeners[ev].filter((x) => x !== cb); },
    },
    setExtensionPrompt(key, value, pos, depth, scan) { injections[key] = { value, pos, depth, scan }; },
    saveMetadata() {},
    accountStorage: (() => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); } }; })(),
  };
  return { ctx, listeners, injections, meta };
}

export function run(h) {
  const sandbox = { SillyTavern: { getContext: () => h.ctx }, console };
  sandbox.window = sandbox; sandbox.globalThis = sandbox; sandbox.addEventListener = () => {};
  const fn = new Function('globalThis', 'window', 'document', 'navigator', 'SillyTavern', 'console', SRC);
  fn(sandbox, sandbox, undefined, undefined, sandbox.SillyTavern, console);
  h.win = sandbox;      // v5.1.0：测试可直接调 __sjdaOrgNow 等控制台入口
  return sandbox;
}

export const fire = (h, ev) => (h.listeners[ev] || []).forEach((cb) => { try { cb(); } catch (e) { console.log('   (事件回抛 ' + ev + ': ' + e.message + ')'); } });
export const baseOf = (h) => { try { return JSON.parse(h.meta.sjda_base || '{"v":2,"cats":[]}'); } catch (e) { return { v: 2, cats: [] }; } };
export const injBase = (h) => (h.injections['sjda_base'] || {}).value || '';
/* 只看 <world_auto> 设定正文（不含 <world_edit_rule> 的示例） */
export const autoOnly = (h) => {
  const v = injBase(h);
  const a = v.indexOf('<world_auto>'), b = v.indexOf('</world_auto>');
  return (a >= 0 && b > a) ? v.slice(a, b) : v;
};
export const catOf = (h, name) => (baseOf(h).cats || []).find((c) => c.name === name) || { items: [] };
export const itemOf = (h, cat, title) => (catOf(h, cat).items || []).find((x) => x && x.title === title) || null;
export const relItems = (h) => ((baseOf(h).cats || []).find((c) => c.name === '人物关系') || { items: [] }).items || [];
export const fbItems = (h) => { try { return (JSON.parse(h.meta.sjda_feedback || '{"items":[]}').items || []); } catch (e) { return []; } };
export const openBlocks = (h) => fbItems(h).filter((x) => x && x.state === 'open' && x.kind === '挡');
export const trashList = (h) => { try { return (JSON.parse(h.meta.sjda_trash || '{}').list || []); } catch (e) { return []; } };
export function aiWrite(h, lines) {
  h.ctx.chat.push({ is_user: false, mes: '正文。\n<world_edit>\n' + lines.join('\n') + '\n</world_edit>' });
  fire(h, 'message_received');
}
export function goalOn(h) {
  h.meta.sjda_setgoals = JSON.stringify({ v: 4, list: [{ id: 'g1', kind: 'build', text: '搭一套测试设定', cat: '', need: 9, on: true, done: false, from: 0, base: 0 }] });
}
export const msg = (mes, isUser) => ({ is_user: !!isUser, mes });

export function makeChecker() {
  let pass = 0, fail = 0;
  const check = (n, c, e) => c ? (pass++, console.log('  PASS  ' + n))
    : (fail++, console.log('  FAIL  ' + n + (e ? '  >> ' + e : '')));
  const done = () => { console.log('\n----------------------------------------'); console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败'); process.exit(fail ? 1 : 0); };
  return { check, done };
}
