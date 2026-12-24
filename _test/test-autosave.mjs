/* ============================================================
 * 世界基底（自动） · 自动落盘验证（真定时器）
 * ------------------------------------------------------------
 * 用户诉求：「我每次都要手动保存吗？忘了怎么办？」
 * 本测试回答：**不需要**。改动后 1.5s 会自动落盘；即使一直不改，
 * 也不会出现「越积越多」——每次落盘写的是**当前全量快照**，不是增量。
 *
 * 跑法： node _test/test-autosave.mjs
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC = fs.readFileSync(path.join(__dirname, '..', 'script', '编辑器.src.js'), 'utf8');

let pass = 0, fail = 0;
const check = (n, c, e) => c ? (pass++, console.log('  PASS  ' + n))
                            : (fail++, console.log('  FAIL  ' + n + (e ? '  >> ' + e : '')));

function makeFakeST(initialMeta = {}) {
  let chat_metadata = { ...initialMeta };
  const injections = {}, listeners = {}, winListeners = {};
  const saved = [];                       // 每次落盘的**全量快照**

  const getContext = () => ({
    chatMetadata: chat_metadata,
    chatId: 'auto-chat', getCurrentChatId: () => 'auto-chat',
    chat: [], event_types: { CHAT_CHANGED: 'chat_id_changed', CHAT_LOADED: 'chat_loaded', GENERATION_AFTER_COMMANDS: 'G' },
    extension_prompt_types: { NONE: -1, IN_CHAT: 1 },
    eventSource: { on(e, cb) { (listeners[e] = listeners[e] || []).push(cb); }, removeListener() {} },
    setExtensionPrompt(k, v, p, d) { injections[k] = { value: v, pos: p, depth: d }; },
    saveMetadata() { saved.push(JSON.parse(JSON.stringify(chat_metadata))); },
    updateChatMetadata(nv, reset) { chat_metadata = reset ? { ...nv } : { ...chat_metadata, ...nv }; },
  });

  return {
    getContext, injections, listeners, saved, winListeners,
    live: () => chat_metadata,
    setInitial(o) { chat_metadata = { ...o }; },
  };
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const KEY = 'sjda_base';

function runScript(st) {
  const sandbox = { SillyTavern: { getContext: st.getContext }, console };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  sandbox.addEventListener = (ev, cb) => { (st.winListeners[ev] = st.winListeners[ev] || []).push(cb); };
  const nop = { addEventListener() {}, dispatchEvent() {}, visibilityState: 'visible', getElementById: () => null };
  new Function('globalThis', 'window', 'document', 'navigator', 'SillyTavern', 'console', SRC)
    (sandbox, sandbox, nop, undefined, sandbox.SillyTavern, console);
  return st;
}

/* 触发一次 CHAT_CHANGED（会让脚本 seedIfEmpty → 缺分类时 writeBase，产生真实"改动"） */
function causeChange(st) {
  st.listeners['chat_id_changed'].forEach(f => f());
}

console.log('\n=== 1. 改动后无需任何手动操作，自动落盘 ===');
{
  const st = makeFakeST({});
  runScript(st);
  await sleep(60);                 // 让启动预置的防抖先结算
  st.saved.length = 0;

  // 制造一次改动：清空 → CHAT_CHANGED 触发补齐骨架（= 一次 writeBase）
  st.live()[KEY] = JSON.stringify({ v: 1, cats: [] });
  causeChange(st);
  check('改动已写入 live（尚未落盘）', st.saved.length === 0, '已落盘 ' + st.saved.length + ' 次');

  await sleep(2000);               // 等过 1.5s 防抖
  check('1.5s 后自动落盘（用户没点任何按钮）', st.saved.length > 0, String(st.saved.length));
  check('落盘内容是补齐后的骨架', JSON.parse(st.saved.at(-1)[KEY]).cats.length === 7,
        st.saved.at(-1)[KEY]);
}

console.log('\n=== 2. 连续多次改动 → 合并为少数几次落盘（防抖生效）===');
{
  const st = makeFakeST({});
  runScript(st);
  await sleep(60);
  st.saved.length = 0;
  // 快速连续改 5 次
  for (let i = 0; i < 5; i++) {
    st.live()[KEY] = JSON.stringify({ v: 1, cats: [{ id: 'c' + i, name: '分类' + i, items: [] }] });
    causeChange(st);
    await sleep(20);               // 远小于 1.5s 防抖窗口
  }
  await sleep(2000);
  check('5 次快改合并为 1 次落盘（不刷屏请求）', st.saved.length === 1, String(st.saved.length));
}

console.log('\n=== 3. 关键：落盘是「全量快照」，不会越积越多 ===');
{
  const st = makeFakeST({});
  runScript(st);
  await sleep(60);

  // 用 CHAT_CHANGED 制造多次「写入 -> 落盘」循环；
  // 每轮先塞入累积数据，再让 seedIfEmpty 写回（它读的是 live，能保住已有条目）。
  for (let round = 0; round < 3; round++) {
    // 累积 10 条（模拟用户批量编辑后触发一次落盘）
    const cur = JSON.parse(st.live()[KEY] || '{"v":1,"cats":[]}');
    if (!cur.cats.length) cur.cats.push({ id: 'c1', name: '世界规则', items: [] });
    for (let i = 0; i < 10; i++) {
      const n = round * 10 + i + 1;
      cur.cats[0].items.push({ id: 'i' + n, title: '条目' + n, body: '内容' + n });
    }
    st.live()[KEY] = JSON.stringify(cur);
    causeChange(st);                  // 触发 seedIfEmpty → 若缺分类则 writeBase（会产生落盘）
    await sleep(1700);
  }
  // 兜底：确保有一笔落在最后状态（等价于关页面结清）
  for (const cb of (st.winListeners['beforeunload'] || [])) cb();

  const last = JSON.parse(st.saved.at(-1)[KEY]);
  const n = last.cats.reduce((s, c) => s + c.items.length, 0);
  check('最终落盘含全部 30 条（不丢）', n === 30, '实际 ' + n + ' 条');
  check('快照里没有重复条目（不是增量累加）',
        new Set(last.cats.flatMap(c => c.items.map(i => i.id))).size === 30,
        '唯一 id 数 = ' + new Set(last.cats.flatMap(c => c.items.map(i => i.id))).size);
  console.log('  · 说明：每次落盘写的是"当前全量"，所以元数据体积只随设定数增长，不随保存次数增长。');
}

console.log('\n=== 4. 忘了也没关系：切后台/关页面会强制结清 ===');
{
  const st = makeFakeST({});
  runScript(st);
  await sleep(60);
  st.saved.length = 0;

  st.live()[KEY] = JSON.stringify({ v: 1, cats: [] });
  causeChange(st);                     // 产生待写的改动（在防抖窗口内）
  check('改动处于"待写"状态', st.saved.length === 0, String(st.saved.length));

  // 立刻触发 beforeunload（等价于用户直接关标签页，没等防抖）
  for (const cb of (st.winListeners['beforeunload'] || [])) cb();
  check('关页面前被强制结清（不丢）', st.saved.length > 0, String(st.saved.length));
}

console.log('\n----------------------------------------');
console.log(`结果：${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
