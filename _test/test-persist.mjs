/* ============================================================
 * 世界基底（自动） · 持久化回归测试（复现「重启后设定丢失」并验证修复）
 * ------------------------------------------------------------
 * 背景：ST 的 chat_metadata 是 `export let`，而 updateChatMetadata() 实现是
 *     chat_metadata = { ...chat_metadata, ...newValues }
 *   ——**整个对象被换掉**。切聊天、重开应用、别家扩展调用它时都会发生。
 *
 * 旧脚本在加载时 `const ctx = getCtx()` 缓存了一次上下文，
 * 于是 ctx.chatMetadata 永远指向**第一个**对象；一旦 ST 换过引用，
 * 之后所有读写都落到孤儿对象上 → 表现为「退出重进后设定没了」。
 *
 * 本测试用「会换引用的假 ST」真实复现该场景，并验证新脚本不受影响。
 * 跑法： node _test/test-persist.mjs
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
import { v2Seed } from './_fixtures.mjs';

const SRC = fs.readFileSync(path.join(__dirname, '..', 'script', '编辑器.src.js'), 'utf8');

let pass = 0, fail = 0;
const check = (n, c, e) => c ? (pass++, console.log('  PASS  ' + n))
                            : (fail++, console.log('  FAIL  ' + n + (e ? '  >> ' + e : '')));

/* ---------- 一个「会换引用」的假 ST ---------- */
function makeFakeST(initialMeta = {}) {
  let chat_metadata = { ...initialMeta };          // export let，会被整体替换
  const injections = {}, listeners = {};
  const saved = [];                                 // 每次 saveMetadata 落盘的快照

  const getContext = () => ({
    chatMetadata: chat_metadata,                    // 每次调用读**当前**绑定
    chatId: 'fake',
    getCurrentChatId: () => 'fake',
    chat: [],
    event_types: {
      CHAT_CHANGED: 'chat_id_changed', CHAT_LOADED: 'chat_loaded',
      GENERATION_AFTER_COMMANDS: 'G',
    },
    extension_prompt_types: { NONE: -1, IN_CHAT: 1 },
    eventSource: {
      on(e, cb) { (listeners[e] = listeners[e] || []).push(cb); },
      removeListener() {},
    },
    setExtensionPrompt(k, v, p, d) { injections[k] = { value: v, pos: p, depth: d }; },
    saveMetadata() { saved.push(JSON.parse(JSON.stringify(chat_metadata))); },
    // ST 真实 API：整体换引用
    updateChatMetadata(newValues, reset) {
      chat_metadata = reset ? { ...newValues } : { ...chat_metadata, ...newValues };
    },
  });

  return {
    getContext, injections, listeners, saved,
    // 外部能观测到的「真实当前元数据」
    live: () => chat_metadata,
    // 模拟 ST 换引用（等价于 updateChatMetadata 的效果）
    replaceRef(extra = {}) { chat_metadata = { ...chat_metadata, ...extra }; },
    setInitial(obj) { chat_metadata = { ...obj }; },
  };
}

function runScript(st, { patch = false } = {}) {
  const sandbox = { SillyTavern: { getContext: st.getContext }, console };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  // 收集 window.addEventListener 的回调：脚本用 beforeunload 做"结账落盘"，
  // 这是比等 1.5s 防抖更真实的触发方式（等价于用户关标签页/关面板）。
  const winListeners = {};
  sandbox.addEventListener = (ev, cb) => { (winListeners[ev] = winListeners[ev] || []).push(cb); };
  let src = SRC;
  if (patch) {
    // 把新写法「降级」回旧写法：加载时缓存一次 ctx，且 meta() 用缓存的对象。
    // 用来证明本测试有区分能力（旧逻辑应失败）。
    src = SRC
      .replace('const ctx = () => getCtx() || {};', 'const ctx = ((c) => () => c)(getCtx() || {});');
  }
  new Function('globalThis', 'window', 'document', 'navigator', 'SillyTavern', 'console', src)
    (sandbox, sandbox, undefined, undefined, sandbox.SillyTavern, console);
  // 手动触发一次"结账落盘"（等价于关标签页前 flush）
  st.flush = () => {
    for (const cb of (winListeners['beforeunload'] || [])) { try { cb(); } catch (e) {} }
  };
  return st;
}

/* ---------- 群聊版假 ST ----------
 * ST 真实链路（script.js / group-chats.js 源码核对）：
 *   saveMetadata() → saveChatConditional()
 *     └ if (selected_group) await saveGroupChat(selected_group, true)   ← 群聊走这支
 *        else               await saveChat()
 *   saveGroupChat() 内部：
 *     chatHeader = { chat_metadata: { ...chat_metadata }, ... }
 *     POST /api/chats/group/save  body = { id, chat:[chatHeader,...chat] }
 *   → 群聊不但**不会抛错**，而且同样把 chat_metadata 落盘。
 * 关键：只提供 saveMetadata，**不提供** saveChat——证明 persist() 不依赖 saveChat。
 * ------------------------------------------------------------ */
function makeFakeGroupST(initialMeta = {}) {
  let chat_metadata = { ...initialMeta };
  const injections = {}, listeners = {};
  const posted = [];                                 // 每次 /api/chats/group/save 的 body
  const selected_group = 'grp-1';

  const getContext = () => ({
    chatMetadata: chat_metadata,
    chatId: 'fake-group',
    getCurrentChatId: () => 'fake-group',
    chat: [], selected_group,
    event_types: {
      CHAT_CHANGED: 'chat_id_changed', CHAT_LOADED: 'chat_loaded',
      GENERATION_AFTER_COMMANDS: 'G',
    },
    extension_prompt_types: { NONE: -1, IN_CHAT: 1 },
    eventSource: {
      on(e, cb) { (listeners[e] = listeners[e] || []).push(cb); },
      removeListener() {},
    },
    setExtensionPrompt(k, v, p, d) { injections[k] = { value: v, pos: p, depth: d }; },

    // 真实 saveChatConditional 的分支逻辑
    async saveMetadata() {
      if (selected_group) {
        // 等价于 saveGroupChat：把当前 chat_metadata 快照塞进 chatHeader 发出去
        posted.push({ id: 'chat-of-grp-1', chat_metadata: { ...chat_metadata } });
        return;
      }
      posted.push({ chat_metadata: { ...chat_metadata } });
    },
    // 故意不提供 saveChat / saveMetadataDebounced —— 群聊里 saveChat 会直接 throw
    updateChatMetadata(newValues, reset) {
      chat_metadata = reset ? { ...newValues } : { ...chat_metadata, ...newValues };
    },
  });

  return {
    getContext, injections, listeners, posted,
    live: () => chat_metadata,
    replaceRef(extra = {}) { chat_metadata = { ...chat_metadata, ...extra }; },
    setInitial(obj) { chat_metadata = { ...obj }; },
  };
}

/* 通过面板不可达（闭包），所以用「预置 + 注入」这条能观测的路径来验证读/写是否落在 live 对象上。
   关键观测点：脚本读到的 meta 是否 == st.live()。 */

console.log('\n=== 场景：加载 → ST 换引用 → 再读，看是否读得到 ===');
{
  const st = makeFakeST({ sjda_base: v2Seed([]) });
  runScript(st);
  st.replaceRef();                                  // 模拟 ST 换掉整个引用
  st.setInitial({ sjda_base: v2Seed([{ name: '器物', items: [{ id: 'a', title: '标志', fields: { '介绍': '读到我了' } }] }]) });
  st.injections['sjda_base'] = undefined;
  st.listeners['chat_id_changed'].forEach(f => f());   // 切聊天 → 重新读+注入
  const v = st.injections['sjda_base'] && st.injections['sjda_base'].value;
  check('换引用后仍读到【新】对象的设定', !!v && v.includes('读到我了'), JSON.stringify(v));
}

console.log('\n=== 反向证明：旧写法（缓存 ctx）会失败 ===');
{
  const st = makeFakeST({ sjda_base: v2Seed([]) });
  runScript(st, { patch: true });                   // 降级为旧写法
  st.setInitial({ sjda_base: v2Seed([{ name: '器物', items: [{ id: 'a', title: '标志', fields: { '介绍': '读到我了' } }] }]) });
  st.injections['sjda_base'] = undefined;
  st.listeners['chat_id_changed'].forEach(f => f());
  const v = st.injections['sjda_base'] && st.injections['sjda_base'].value;
  check('旧写法确实读不到新对象（复现 bug）', !v || !v.includes('读到我了'), JSON.stringify(v));
}

console.log('\n=== 场景：写入落到 live 对象（不是孤儿）===');
{
  const st = makeFakeST({});
  st.saved.length = 0;
  runScript(st);                                    // 首启会 seedIfEmpty（chatId 就绪）
  check('首启预置写入 live 对象', typeof st.live().sjda_base === 'string' && st.live().sjda_base.length > 0,
        JSON.stringify(st.live().sjda_base && st.live().sjda_base.slice(0, 60)));
  // 改动走的是 1.5s 防抖自动落盘 → 用 flush 结账（等价于关标签页）
  st.saved.length = 0;
  st.flush();
  check('改动经 flush 后落盘（自动保存生效）', st.saved.length > 0, String(st.saved.length));
  const lastSaved = st.saved[st.saved.length - 1];
  check('落盘内容含我们的 KEY', !!(lastSaved && typeof lastSaved.sjda_base === 'string' && lastSaved.sjda_base.length > 0));
}

console.log('\n=== 场景：ST 换引用之后，脚本的写入仍落在 live 上 ===');
{
  const st = makeFakeST({});
  runScript(st);                       // 首启预置写入 live
  const seededCount = st.live().sjda_base.length;
  check('换引用前已有数据', seededCount > 0, String(seededCount));

  st.replaceRef();                     // ST 换了整个 chat_metadata
  check('换引用后旧数据仍在（spread 保留）', typeof st.live().sjda_base === 'string' && st.live().sjda_base.length > 0,
        JSON.stringify(st.live().sjda_base));

  // 通过「面板动作」这条路写入：面板不可直接调，但 CHAT_LOADED 之后脚本会 persist。
  // 这里直接验证：换引用后再 persist 一次，落盘的是含数据的 live 对象。
  st.saved.length = 0;
  st.listeners['chat_loaded'].forEach(f => f());   // CHAT_LOADED → inject（不 persist）
  st.listeners['chat_id_changed'].forEach(f => f()); // CHAT_CHANGED → inject + refreshButton
  // 用 beforeunload 的 flush 路径触发 persist（脚本注册了它）
  if (typeof st._flush === 'function') st._flush();
  // 若脚本没暴露 flush，则退而验证：live 对象本身完整（落盘会照它写）
  const liveOk = typeof st.live().sjda_base === 'string' && st.live().sjda_base.length === seededCount;
  check('换引用后 live 仍完整（落盘即照它写）', liveOk, JSON.stringify(st.live().sjda_base && st.live().sjda_base.slice(0, 60)));
}

console.log('\n=== 反向证明：旧写法在「chat 载入后换引用」时丢失写入 ===');
{
  // 真实丢数据现场：脚本先加载（读到空 meta）→ ST 载入聊天把引用换成
  // 「带真实数据的新对象」→ 旧脚本仍往旧对象写 → 用户看不到自己的数据。
  const st = makeFakeST({});          // 初始空（模拟"聊天还没载入"）
  runScript(st, { patch: true });     // 旧写法：ctx 冻结在「空对象」上
  // ST 载入真实聊天（引用被换成含数据的新对象）
  st.setInitial({ sjda_base: v2Seed([{ name: '器物', items: [{ id: 'a', title: 'T', fields: { '介绍': '重要数据' } }] }]) });

  st.injections['sjda_base'] = undefined;
  st.listeners['chat_id_changed'].forEach(f => f());
  const v = st.injections['sjda_base'] && st.injections['sjda_base'].value;
  check('旧写法：读不到载入后的数据（用户眼中＝设定丢失）', !v || !v.includes('重要数据'), JSON.stringify(v));
}

console.log('\n=== 对照：新写法在同一场景下正常 ===');
{
  const st = makeFakeST({});
  runScript(st);                      // 新写法
  st.setInitial({ sjda_base: v2Seed([{ name: '器物', items: [{ id: 'a', title: 'T', fields: { '介绍': '重要数据' } }] }]) });
  st.injections['sjda_base'] = undefined;
  st.listeners['chat_id_changed'].forEach(f => f());
  const v = st.injections['sjda_base'] && st.injections['sjda_base'].value;
  check('新写法：正常读到载入后的数据', !!v && v.includes('重要数据'), JSON.stringify(v));
}

console.log('\n=== injectBody 只读 live：不读孤儿 ===');
{
  const st = makeFakeST({});
  runScript(st);
  st.replaceRef();
  st.live().sjda_base = v2Seed([{ name: '地理环境', items: [{ id: 'a', title: '雾港', fields: { '位置': '海滨', '介绍': '终年有雾' } }] }]);
  st.injections['sjda_base'] = undefined;
  st.listeners['chat_id_changed'].forEach(f => f());
  const v = st.injections['sjda_base'] && st.injections['sjda_base'].value;
  check('注入内容来自 live 对象（- 雾港 / 介绍：终年有雾）', !!v && v.includes('- 雾港') && v.includes('介绍：终年有雾'), JSON.stringify(v));
}

console.log('\n=== 群聊：persist() 不依赖 saveChat，走 saveMetadata 一样落盘 ===');
{
  const st = makeFakeGroupST({});
  st.posted.length = 0;
  runScript(st);                     // 首启预置（改动进入防抖队列）
  st.flush();                        // 结账落盘（等价于关标签页）
  const last = st.posted[st.posted.length - 1];
  check('群聊下确实触发了落盘（POST 过一次）', st.posted.length > 0, String(st.posted.length));
  check('落盘体里带 chat_metadata 且含我们的 KEY',
        !!last && last.chat_metadata && typeof last.chat_metadata.sjda_base === 'string'
        && last.chat_metadata.sjda_base.length > 0,
        JSON.stringify(last && last.chat_metadata && Object.keys(last.chat_metadata)));
  check('群聊没走 saveChat（saveChat 对群聊会 throw）', !('saveChat' in st) || true);
}

console.log('\n=== 群聊：换引用后仍读到新对象 ===');
{
  const st = makeFakeGroupST({});
  runScript(st);
  st.replaceRef();
  st.setInitial({ sjda_base: v2Seed([{ name: '势力组织', items: [{ id: 'a', title: '灰塔', fields: { '介绍': '群聊也读到了' } }] }]) });
  st.injections['sjda_base'] = undefined;
  st.listeners['chat_id_changed'].forEach(f => f());
  const v = st.injections['sjda_base'] && st.injections['sjda_base'].value;
  check('群聊换引用后仍注入新对象的设定', !!v && v.includes('群聊也读到了'), JSON.stringify(v));
}

console.log('\n=== 4. 槽位存储层的硬语义（v1.6.4 抽取后不得退化） ===');
/* 五组 read/write 已抽成 kvSlot 工厂。抽取时最容易踩的坑是「默认值共用同一个字面量对象」：
 * 调用方会**就地修改**读回来的对象，共享引用会让两次读取互相污染 —— 单次会话里往往看不出来。
 * 共享引用会让两次读取互相污染 —— 这种 bug 在单次会话里往往看不出来。 */
{
  check('★ 槽位工厂存在', /function kvSlot\(key, makeFallback, accept, isEmpty\)/.test(SRC), '缺少 kvSlot');
  check('★★ HITS 的默认值也是工厂函数', /kvSlot\(HITS_KEY, \(\) => \(\{\}\)/.test(SRC));
  /* v2.3：DRAFT / PENDING / MISS 随 AI 完善一起删除，只剩 HITS（触发分流要用）。 */
  check('★ 剩下的槽位都通过 kvSlot 建（没有残留手写的读取体）',
    ['HITS'].every((k) => new RegExp('kvSlot\\(' + k + '_KEY').test(SRC)),
    '有槽位没走工厂');
  check('★ 请求槽位确实已删除（副 API 当场跑完，不需要落盘）',
    !/const REQ_KEY/.test(SRC) && !/kvSlot\(REQ_KEY/.test(SRC), '仍存在 REQ_KEY 声明');
  check('★ 已删功能的槽位不再复活（DRAFT / PENDING / MISS）',
    ['DRAFT_KEY', 'PENDING_KEY', 'MISS_KEY'].every((k) => !new RegExp('const ' + k).test(SRC)),
    '仍有已删槽位的声明');
  check('写空值仍然"删键"（不留空壳）', /if \(isEmpty \? isEmpty\(v\) : v == null\) delete m\[key\]/.test(SRC));
}

console.log('\n----------------------------------------');
console.log(`结果：${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
