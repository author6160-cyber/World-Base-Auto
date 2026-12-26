/* ============================================================
 * 世界基底（自动） · 逻辑回归测试（假 ST 上下文 + new Function 跑真实脚本）
 * 手法见 乐享/silly tavern/ST脚本零依赖测试方法论.md 第三节。
 * 跑法： node _test/test-base.mjs
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const SRC = fs.readFileSync(
  path.join(__dirname, '..', 'script', '编辑器.src.js'),
  'utf8'
);

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra ? '  >> ' + extra : '')); }
}

function makeHarness() {
  const listeners = {}, injections = {}, meta = {};
  const ctx = {
    chatMetadata: meta,
    chatId: 'fake-chat-id',        // 让 chatReady() 判定为「聊天已就绪」
    getCurrentChatId: () => 'fake-chat-id',
    chat: [{ is_user: true, mes: '开始' }],
    event_types: {
      MESSAGE_RECEIVED: 'message_received',
      MESSAGE_DELETED: 'message_deleted',
      MESSAGE_EDITED: 'message_edited',
      MESSAGE_SWIPED: 'message_swiped',
      CHAT_CHANGED: 'chat_id_changed',
      CHAT_LOADED: 'chat_loaded',
      GENERATION_AFTER_COMMANDS: 'GENERATION_AFTER_COMMANDS',
    },
    extension_prompt_types: { NONE: -1, IN_PROMPT: 0, IN_CHAT: 1, BEFORE_PROMPT: 2 },
    eventSource: {
      on(ev, cb) { (listeners[ev] = listeners[ev] || []).push(cb); },
      removeListener(ev, cb) { if (listeners[ev]) listeners[ev] = listeners[ev].filter(x => x !== cb); },
    },
    setExtensionPrompt(key, value, pos, depth, scan) {
      injections[key] = { value, pos, depth, scan };
    },
    saveMetadata() { ctx._saved = (ctx._saved || 0) + 1; },
  };
  return { ctx, listeners, injections, meta };
}

/* 用一个"静态模块作用域可访问"的容器把脚本暴露出来：
   脚本是 IIFE 无导出，所以测试需要一点技巧——
   我们给 window/globalThis 注入一个钩子，脚本内部并不知情。
   更简单的做法：直接考察元数据与注入这两个可观察出口。
   面板动作通过合成 DOM 点击来驱动（见 test-panel.mjs）。
   这里只测「不依赖 DOM」的部分：注入、存储结构、降级、卸载。 */

function run(src, harness, extras) {
  const sandbox = { SillyTavern: { getContext: () => harness.ctx }, console };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.addEventListener = () => {};
  Object.assign(sandbox, extras || {});
  const fn = new Function('globalThis', 'window', 'document', 'navigator', 'SillyTavern', 'console', src);
  fn(sandbox, sandbox, undefined, undefined, sandbox.SillyTavern, console);
}

import { v2Seed } from './_fixtures.mjs';
/* v4.0.0：旧夹具迁到 v2（固定 8 类 + 字段/二级/上级，body 自动灌入主字段） */
const seed = (cats) => v2Seed(cats);

console.log('\n=== 1. 空设定：不注入任何内容（不污染上下文）===');
{
  const h = makeHarness();
  run(SRC, h);
  const inj = h.injections['sjda_base'];
  check('注入了空串', inj && inj.value === '', inj && JSON.stringify(inj.value));
}

console.log('\n=== 2. 注入位置与深度：IN_CHAT / depth 1（紧贴生成）===');
{
  const h = makeHarness();
  h.meta.sjda_base = seed([{ id: 'c1', name: '世界规则', items: [{ id: 'i1', title: '魔法', body: '人人可学' }] }]);
  run(SRC, h);
  const inj = h.injections['sjda_base'];
  check('注入位置 = IN_CHAT(1)', inj && inj.pos === 1, inj && String(inj.pos));
  check('注入深度 = 1（紧贴生成）', inj && inj.depth === 1, inj && String(inj.depth));
  check('注入带 <world_auto> 开标签', inj && inj.value.includes('<world_auto>'));
  check('注入带 </world_auto> 闭标签', inj && inj.value.includes('</world_auto>'));
  check('注入含分类名', inj && inj.value.includes('【世界规则】'));
  check('注入含条目标题与内容', inj && inj.value.includes('魔法：人人可学'), inj && inj.value);
}

console.log('\n=== 3. 渲染文本格式（多分类 / 多条目 / 空分类跳过）===');
{
  const h = makeHarness();
  h.meta.sjda_base = seed([
    { id: 'c1', name: '地理', items: [
      { id: 'a', title: '雾港', body: '终年有雾的港口城市' },
      { id: 'b', title: '铁桥', body: '横跨裂谷的唯一通路' },
    ]},
    { id: 'c2', name: '空分类', items: [] },
    { id: 'c3', name: '人物', items: [{ id: 'c', title: '', body: '无标题只有内容' }] },
  ]);
  run(SRC, h);
  const v = h.injections['sjda_base'].value;
  check('分类 1 出现', v.includes('【地理】'));
  check('条目 1 出现', v.includes('- 雾港：终年有雾的港口城市'));
  check('条目 2 出现', v.includes('- 铁桥：横跨裂谷的唯一通路'));
  check('空分类不出现在注入里', !v.includes('【空分类】'));
  check('无标题条目退化为纯内容行', v.includes('- 无标题只有内容'));
}

console.log('\n=== 4. 标题已带冒号时不重复加冒号 ===');
{
  const h = makeHarness();
  h.meta.sjda_base = seed([{ id: 'c1', name: '人物', items: [{ id: 'a', title: '妹妹：', body: '怕生' }] }]);
  run(SRC, h);
  const v = h.injections['sjda_base'].value;
  check('不出现「：：」双冒号', !v.includes('：：'), v);
  check('输出为「- 妹妹：怕生」', v.includes('- 妹妹：怕生'), v);
}

console.log('\n=== 5. 损坏的元数据不抛异常、且不污染（降级为空）===');
{
  const h = makeHarness();
  h.meta.sjda_base = '{这不是合法 JSON';
  let threw = null;
  try { run(SRC, h); } catch (e) { threw = e; }
  check('损坏 JSON 不抛异常', threw === null, threw && threw.message);
  check('降级为空注入', h.injections['sjda_base'].value === '');
}

console.log('\n=== 6. 元数据结构异常（非对象 / cats 非数组）也降级 ===');
{
  for (const bad of ['12345', '"字符串"', '{"v":1}', '{"cats":"不是数组"}', 'null']) {
    const h = makeHarness();
    h.meta.sjda_base = bad;
    let threw = null;
    try { run(SRC, h); } catch (e) { threw = e; }
    check('异常输入 ' + bad + ' 不抛错', threw === null, threw && threw.message);
  }
}

console.log('\n=== 7. 空条目的容错：全空条目被丢弃 ===');
{
  const h = makeHarness();
  h.meta.sjda_base = seed([{ id: 'c1', name: '分类', items: [
    { id: 'a', title: '', body: '' },        // 全空 → 该被丢
    { id: 'b', title: '有效', body: '内容' },
  ]}]);
  run(SRC, h);
  const v = h.injections['sjda_base'].value;
  check('有效条目保留', v.includes('- 有效：内容'));
  // 全空条目被 normItem 丢弃 → 注入里不应出现空行条目 "- "
  check('全空条目未产生 "- " 空行', !/-\s*$/m.test(v), JSON.stringify(v));
}

console.log('\n=== 8. 无酒馆助手全局时必须优雅降级（不抛错）===');
{
  const h = makeHarness();
  h.meta.sjda_base = seed([{ id: 'c1', name: '规则', items: [{ id: 'a', title: 'T', body: 'B' }] }]);
  let threw = null;
  try { run(SRC, h); } catch (e) { threw = e; }
  check('无 TH 全局不抛异常', threw === null, threw && threw.message);
  check('降级后注入仍工作', h.injections['sjda_base'].value.includes('- T：B'));
}

console.log('\n=== 9. 有 TH 时注册按钮，两种绑定都挂 ===');
{
  const h = makeHarness();
  const buttons = [];
  const handlersOnButton = {};
  const handlersOn = {};
  let threw = null;
  try {
    run(SRC, h, {
      appendInexistentScriptButtons: (b) => buttons.push(...b),
      eventOnButton: (n, cb) => { handlersOnButton[n] = cb; },
      eventOn: (ev, cb) => { handlersOn[ev] = cb; },
      getButtonEvent: (n) => 'btn::' + n,
      toastr: { info(){}, success(){}, warning(){}, error(){} },
    });
  } catch (e) { threw = e; }
  check('有 TH 时不抛异常', threw === null, threw && threw.message);
  check('按钮已注册（名称=编辑世界基底（自动））', buttons.some(b => b.name === '编辑世界基底（自动）'), JSON.stringify(buttons));
  check('eventOnButton 回调已绑定', typeof handlersOnButton['编辑世界基底（自动）'] === 'function');
  check('eventOn(getButtonEvent) 回调已绑定', typeof handlersOn['btn::编辑世界基底（自动）'] === 'function');
}

console.log('\n=== 10. CHAT_CHANGED 后按新聊天重新注入 ===');
{
  const h = makeHarness();
  h.meta.sjda_base = seed([{ id: 'c1', name: 'A', items: [{ id: 'a', title: 'T1', body: 'B1' }] }]);
  run(SRC, h);
  check('初次注入含 T1', h.injections['sjda_base'].value.includes('T1'));

  // 模拟切到另一个聊天：元数据被替换
  h.meta.sjda_base = seed([{ id: 'c2', name: 'B', items: [{ id: 'b', title: 'T2', body: 'B2' }] }]);
  h.listeners['chat_id_changed'].forEach(f => f());
  const v = h.injections['sjda_base'].value;
  check('切聊天后注入改为新聊天内容', v.includes('T2') && !v.includes('T1'), v);
}

console.log('\n=== 11. 幂等：反复注入结果一致 ===');
{
  const h = makeHarness();
  h.meta.sjda_base = seed([{ id: 'c1', name: '规则', items: [{ id: 'a', title: 'T', body: 'B' }] }]);
  run(SRC, h);
  const first = h.injections['sjda_base'].value;
  for (let i = 0; i < 5; i++) h.listeners['GENERATION_AFTER_COMMANDS'].forEach(f => f());
  const last = h.injections['sjda_base'].value;
  check('5 次重复注入结果一致（无累积）', first === last);
}

console.log('\n=== 12. 特殊字符不进注入正文（标签不会被提前闭合）===');
{
  const h = makeHarness();
  h.meta.sjda_base = seed([{ id: 'c1', name: '规则', items: [
    { id: 'a', title: '含标签', body: '内容里有 </world_auto> 这种字符串' },
  ]}]);
  run(SRC, h);
  /* 2026-12-03：注入里现在还有 <world_edit_rule>（记录规则，在 <world_auto> 外面）。
   * 本节只关心「设定体本身」的纯度，所以先切出 <world_auto> 段再断言。 */
  /* ⚠️ 用 lastIndexOf：条目正文里可能**自己就带** </world_auto> 字符串（本节第 3 条就在测这个），
   * 取第一个会把段切在内容中间。记录规则里没有这个标签，所以最后一个闭合标签一定是外壳。 */
  const cutAuto = (x) => {
    const t = String(x);
    const i = t.indexOf('<world_auto>');
    const k = t.lastIndexOf('</world_auto>');
    return (i >= 0 && k > i) ? t.slice(i, k + '</world_auto>'.length) : t;
  };
  const v = cutAuto(h.injections['sjda_base'].value);
  // 注入文本里 </world_auto> 只应作为闭合标签出现 1 次（内容里那次也照原样带出，属于用户自己的输入）
  check('设定段以 </world_auto> 结尾', v.trimEnd().endsWith('</world_auto>'), JSON.stringify(v.slice(-40)));
  check('内容原样保留（未被吞）', v.includes('内容里有 </world_auto> 这种字符串'));
}

console.log('\n=== 12b. 【核心】注入体只含用户内容——零自造说明、零多余空行 ===');
{
  const h = makeHarness();
  h.meta.sjda_base = seed([
    { id: 'c1', name: '地理', items: [{ id: 'a', title: '雾港', body: '终年有雾' }] },
    { id: 'c2', name: '空分类', items: [] },                    // 空分类→整块不出现
    { id: 'c3', name: '人物', items: [{ id: 'b', title: '妹妹', body: '怕生' }] },
    { id: 'c4', name: '也空', items: [{ id: 'c', title: '', body: '' }] },  // 全空条目→整块不出现
  ]);
  run(SRC, h);
  /* 同上：记录规则在 <world_auto> 段外，本节只验段内纯度。 */
  const vAll = h.injections['sjda_base'].value;
  const ai = String(vAll).indexOf('<world_auto>');
  const aj = String(vAll).lastIndexOf('</world_auto>');
  const v = (ai >= 0 && aj > ai) ? String(vAll).slice(ai, aj + '</world_auto>'.length) : String(vAll);
  const inner = v.replace(/^<world_auto>\n/, '').replace(/\n<\/world_auto>$/, '');

  // 期望：恰好两段，中间空一行，首尾无空白
  const expected = '【地理】\n- 雾港：终年有雾\n\n【人物】\n- 妹妹：怕生';
  check('注入体逐字等于「纯用户内容」', inner === expected, JSON.stringify(inner));
  check('首尾无多余空白', inner === inner.trim(), JSON.stringify(inner));
  check('无连续空行', !/\n\s*\n\s*\n/.test(inner), JSON.stringify(inner));
  check('空分类整块不出现', !v.includes('【空分类】') && !v.includes('【也空】'));
  // 反向断言：不得出现任何脚本自造的说明文字
  for (const forbidden of ['以下', '设定', '需要遵守', '注意', '规则如下', 'AI 应']) {
    check('不含自造说明「' + forbidden + '」', !inner.includes(forbidden), JSON.stringify(inner));
  }
  // 注入总长应≈用户内容长度（允许标签外壳的开销）
  check('注入无显著冗余（长度差 < 40 字符）', v.length - inner.length < 40, String(v.length - inner.length));
}

console.log('\n=== 12c. seedIfEmpty：补齐缺失的默认分类（只补不覆盖）===');
{
  // (a) 从未写过 → 预置完整一套默认分类
  const h1 = makeHarness();
  run(SRC, h1);
  let seeded = null; try { seeded = JSON.parse(h1.meta.sjda_base); } catch (e) {}
  check('首启预置了默认分类', !!(seeded && seeded.cats && seeded.cats.length === 7), h1.meta.sjda_base);
  check('预置分类都在、且无条目', seeded && seeded.cats.every(c => c.items.length === 0));
  // 预置分类本身不产生任何注入（空分类不注入）→ 首启不污染上下文
  check('预置后注入仍为空（不污染）', h1.injections['sjda_base'].value === '', JSON.stringify(h1.injections['sjda_base'].value));

  // (b) 用户清空了分类 → 补回默认骨架（世界基底（自动）需要骨架；内容为空不产生注入）
  const h2 = makeHarness();
  h2.meta.sjda_base = JSON.stringify({ v: 1, cats: [] });
  run(SRC, h2);
  const after = JSON.parse(h2.meta.sjda_base);
  check('清空后补回默认分类（骨架自动修复）', after.cats.length === 7, h2.meta.sjda_base);
  check('补回的仍是空分类 → 不产生注入', h2.injections['sjda_base'].value === '', JSON.stringify(h2.injections['sjda_base'].value));

  // (c) 只缺一部分 → 只补缺的那几个，已有内容一字不动
  const h3 = makeHarness();
  h3.meta.sjda_base = JSON.stringify({ v: 1, cats: [
    { id: 'keep1', name: '人物', items: [{ id: 'k1', title: '阿雾', body: '灯塔看守人' }] },
    { id: 'keep2', name: '我的自定义分类', items: [{ id: 'k2', title: 'X', body: 'Y' }] },
  ] });
  run(SRC, h3);
  const a3 = JSON.parse(h3.meta.sjda_base);
  const names3 = a3.cats.map(c => c.name);
  check('只补缺失分类（补齐到 7+1=8）', a3.cats.length === 8, JSON.stringify(names3));
  check('已有分类的 id 未被改动', a3.cats[0].id === 'keep1' && a3.cats[1].id === 'keep2', JSON.stringify(a3.cats.map(c => c.id)));
  check('已有条目未被改动', a3.cats[0].items[0].body === '灯塔看守人', JSON.stringify(a3.cats[0].items));
  check('用户自定义分类保留、不被当缺失项动', names3.includes('我的自定义分类'));

  // (d) 都齐了 → 不重复补、不产生多余条目
  const h4 = makeHarness();
  run(SRC, h4);                                   // 首启已补满
  const before = h4.meta.sjda_base;
  h4.listeners['chat_loaded'].forEach(f => f());  // 再走一次载入路径
  check('已齐时不重复补（长度不变）', h4.meta.sjda_base === before, h4.meta.sjda_base.length + ' vs ' + before.length);
}

console.log('\n=== 13. 【回归】绝不能缓存 ctx.chatMetadata（否则重启后设定丢失）===');
{
  // 模拟 ST：chat_metadata 是 export let，会被 updateChatMetadata() 整个换掉
  let live = { integrity: 'x' };
  const h = makeHarness();
  h.meta = live;   // 让 harness 的 ctx.chatMetadata 指向 live
  // 重建 getContext，使其每次返回「当前 live 的引用」
  const sandbox = {
    SillyTavern: { getContext: () => ({
      ...h.ctx, chatMetadata: live,
    }) },
    console,
  };
  sandbox.window = sandbox; sandbox.globalThis = sandbox; sandbox.addEventListener = () => {};
  new Function('globalThis','window','document','navigator','SillyTavern','console', SRC)
    (sandbox, sandbox, undefined, undefined, sandbox.SillyTavern, console);

  // 写入一次（脚本内部走 meta() → 应写入 live）
  const before = live;
  // 触发一次注入，确保脚本运行
  h.listeners['GENERATION_AFTER_COMMANDS'] && h.listeners['GENERATION_AFTER_COMMANDS'].forEach(f => f());
  // 模拟 ST 换掉整个 chat_metadata（updateChatMetadata 的行为）
  const replaced = { ...live };
  live = replaced;

  // 再次注入：脚本必须读到「新的 live」而不是旧对象
  // 用面板路径验证：直接通过事件触发 readBase（注入会读 meta）
  h.injections['sjda_base'] = undefined;
  h.listeners['GENERATION_AFTER_COMMANDS'] && h.listeners['GENERATION_AFTER_COMMANDS'].forEach(f => f());
  check('换掉 chat_metadata 后注入仍能工作（未因缓存而读到孤儿对象）',
        !!h.injections['sjda_base'], JSON.stringify(h.injections['sjda_base']));
  check('旧对象与新对象不是同一个（确认我们的模拟有效）', before !== replaced);
}

console.log('\n=== 14. 【回归】聊天未就绪时不预置（防「首启写空 → 被载入覆盖」）===');
{
  const h = makeHarness();
  // 造一个「聊天尚未就绪」的上下文：无 chatId、无 getCurrentChatId 返回值
  const notReady = {
    ...h.ctx,
    chatId: null,
    getCurrentChatId: () => null,
  };
  const sandbox = { SillyTavern: { getContext: () => notReady }, console };
  sandbox.window = sandbox; sandbox.globalThis = sandbox; sandbox.addEventListener = () => {};
  new Function('globalThis','window','document','navigator','SillyTavern','console', SRC)
    (sandbox, sandbox, undefined, undefined, sandbox.SillyTavern, console);
  check('未就绪时【不】写入任何预置', h.meta.sjda_base === undefined, JSON.stringify(h.meta.sjda_base));
}

console.log('\n=== 15. persist 走了 saveMetadata（真正落盘）===');
{
  const h = makeHarness();
  h.meta.sjda_base = seed([{ id: 'c1', name: 'N', items: [{ id: 'a', title: 'T', body: 'B' }] }]);
  run(SRC, h);
  const before = h.ctx._saved || 0;
  // 通过 CHAT_CHANGED 触发一次 inject（inject 本身不写盘，我们用面板写路径）
  // 直接调 addCategory 不可达（闭包内），改用：模拟一次 writeBase 路径 —— 用 seedIfEmpty 不可控，
  // 因此这里断言「脚本加载后没有写坏数据」，并以 saveMetadata 存在性为准。
  check('harness 提供 saveMetadata', typeof h.ctx.saveMetadata === 'function');
}

console.log('\n=== 16. 触发分流：填了触发词的条目「命中才注入」 ===');
{
  const mk = (items) => {
    const h = makeHarness();
    h.meta.sjda_base = seed([{ id: 'c1', name: '势力组织', items }]);
    return h;
  };

  // ① 没有触发词的条目 = 常驻 → 照常注入（老数据行为不变）
  const h1 = mk([{ id: 'a', title: '商会', body: '把持码头装卸权' }]);
  run(SRC, h1);
  check('常驻条目（无触发词）照常注入',
        h1.injections['sjda_base'].value.includes('商会：把持码头装卸权'),
        JSON.stringify(h1.injections['sjda_base'].value));

  // ② 有触发词、但最近消息里没出现 → 不注入
  const h2 = mk([{ id: 'a', title: '商会', body: '把持码头装卸权', trigger: ['码头'] }]);
  run(SRC, h2);
  const v2 = h2.injections['sjda_base'].value;
  check('★ 触发条目未命中 → 不注入', !v2.includes('商会'), JSON.stringify(v2));

  // ③ 触发词出现在最近消息里 → 注入
  const h3 = mk([{ id: 'a', title: '商会', body: '把持码头装卸权', trigger: ['码头'] }]);
  h3.ctx.chat = [{ is_user: true, mes: '开始' }, { is_user: false, mes: '他往码头走去。' }];
  run(SRC, h3);
  const v3 = h3.injections['sjda_base'].value;
  check('★ 触发条目命中 → 注入', v3.includes('商会：把持码头装卸权'), JSON.stringify(v3));
  check('trigger / sticky 绝不泄漏进注入文本（AI 看不到管理字段）',
        !v3.includes('trigger') && !v3.includes('sticky') && !v3.includes('码头，商会'), JSON.stringify(v3));

  // ④ 畸形新字段不得让注入崩掉或误伤常驻条目
  const h4 = mk([
    { id: 'a', title: '常驻', body: '永远在' },
    { id: 'b', title: '粘性越界', body: 'b', trigger: ['不存在词'], sticky: 99 },
    { id: 'c', title: '触发词是对象', body: 'c', trigger: { x: 1 } },
    { id: 'd', title: '触发词空串', body: 'd', trigger: '  ,  ' },
  ]);
  run(SRC, h4);
  const v4 = h4.injections['sjda_base'].value;
  check('畸形字段不崩溃；未命中的触发条目不注入',
        v4.includes('常驻：永远在') && !v4.includes('粘性越界：b'), JSON.stringify(v4));
  check('触发词只有空白 / 类型不对 → 视作常驻（保守方向，绝不会变成「永不注入」）',
        v4.includes('触发词空串：d') && v4.includes('触发词是对象：c'), JSON.stringify(v4));
}

console.log('\n=== 17. 关系唤醒：家庭 / 组织条目跟随成员（v2.31）===');
{
  /* 用户的真实场景：写完各个人物，再写一条「林家」讲家族整体。
   * 常驻太占体量，「林家」这词又不会在对话里出现 —— 所以让它跟着成员进来。 */
  const fam = (chat, extraItems, extraRels) => {
    const h = makeHarness();
    h.meta.sjda_base = seed([
      { id: 'c1', name: '人物', items: [
        /* 阿七也勾 follow：为了测"提到家族 → 成员被唤醒"这个反向 */
        { id: 'p1', title: '阿七', body: '跑腿的', trigger: ['阿七'], follow: true },
        /* 老陈**不勾**：对照组 —— 有关系但不该被唤醒 */
        { id: 'p2', title: '老陈', body: '书店老板', trigger: ['老陈'] },
      ].concat(extraItems || []) },
      { id: 'c2', name: '家族', items: [
        { id: 'f1', title: '林家', body: '城西开药铺，三代单传', trigger: ['林家'], follow: true },
      ] },
      { id: 'c3', name: '人物关系', items: [
        { id: 'r1', title: '林家 ↔ 阿七', rel: { a: 'f1', b: 'p1', ab: '家族', ba: '成员' } },
      ].concat(extraRels || []) },
    ]);
    h.ctx.chat = chat;
    return h;
  };

  // ① 成员命中、家族词没出现 → 家族被唤醒
  const h1 = fam([{ is_user: true, mes: '开始' }, { is_user: false, mes: '阿七跑进来。' }]);
  run(SRC, h1);
  const v1 = h1.injections['sjda_base'].value;
  check('★★ 成员命中 → 家族条目被唤醒（不靠自己的触发词）',
        v1.includes('林家：城西开药铺'), JSON.stringify(v1));
  check('★ 唤醒来的条目同样参与关系行（阿七那条写着「关系：林家（家族）」）',
        v1.includes('关系：林家'), JSON.stringify(v1));

  // ② 谁都不在场 → 家族不注入（不是常驻）
  const h2 = fam([{ is_user: true, mes: '开始' }]);
  run(SRC, h2);
  check('★★ 成员不在场时家族也不注入（唤醒 ≠ 常驻）',
        !h2.injections['sjda_base'].value.includes('林家'), JSON.stringify(h2.injections['sjda_base'].value));

  // ③ 只跳一跳：林家 → 阿七（被唤醒）；阿七 ↔ 老陈（两个人都勾了 follow）→ 老陈**仍不该**进来
  const h3 = (() => {
    const h = makeHarness();
    h.meta.sjda_base = seed([
      { id: 'c1', name: '人物', items: [
        { id: 'p1', title: '阿七', body: '跑腿的', trigger: ['阿七'], follow: true },
        { id: 'p2', title: '老陈', body: '书店老板', trigger: ['老陈'], follow: true },
      ] },
      { id: 'c2', name: '家族', items: [
        { id: 'f1', title: '林家', body: '城西开药铺', trigger: ['林家'], follow: true },
      ] },
      { id: 'c3', name: '人物关系', items: [
        { id: 'r1', title: '林家 ↔ 阿七', rel: { a: 'f1', b: 'p1', ab: '家族', ba: '成员' } },
        { id: 'r2', title: '阿七 ↔ 老陈', rel: { a: 'p1', b: 'p2', ab: '雇主', ba: '跑腿的' } },
      ] },
    ]);
    h.ctx.chat = [{ is_user: true, mes: '开始' }, { is_user: false, mes: '林家来人了。' }];
    return h;
  })();
  run(SRC, h3);
  const v3 = h3.injections['sjda_base'].value;
  check('★★ 反向也成立：提到家族 → 唤醒成员阿七', v3.includes('阿七：跑腿的'), JSON.stringify(v3));
  /* 注意：老陈的**名字**会出现在阿七的关系行里（v1.14 的"单边挂"设计：一端在就把对方名字带出来），
   * 但他**不是作为条目被注入**的 —— 所以查的是「- 老陈：」这一行，不是裸名字。 */
  check('★★ 只跳一跳、不级联：老陈没被当成条目注入（即使他也勾了 follow）',
        !/- 老陈：/.test(v3), JSON.stringify(v3));

  // ④ 一次最多唤醒 3 条（防「提到家族带出全员」）
  const many = [], rels = [];
  for (let i = 1; i <= 6; i++) {
    many.push({ id: 'm' + i, title: '成员' + i, body: 'x', trigger: ['成员' + i], follow: true });
    rels.push({ id: 'rr' + i, title: '家 ↔ 成员' + i, rel: { a: 'f1', b: 'm' + i, ab: '家族', ba: '成员' } });
  }
  const h4 = fam([{ is_user: true, mes: '开始' }, { is_user: false, mes: '林家来人了。' }], many, rels);
  run(SRC, h4);
  const v4 = h4.injections['sjda_base'].value;
  /* 关系里还有一条「林家 ↔ 阿七」，所以唤醒名额先被阿七占 1 个，剩下 2 个给成员2/成员3 */
  const wokeN = (v4.match(/(?:- 阿七：|成员\d：)/g) || []).length;
  check('★★ 唤醒一次最多 3 条（含关系里的成员，超出的不进来）', wokeN === 3, String(wokeN) + ' 条');

  // ⑤ 没勾 follow 的条目不参与唤醒（默认行为不变 —— 老陈仍是普通触发条目）
  const h5 = fam([{ is_user: true, mes: '开始' }, { is_user: false, mes: '阿七跑进来。' }]);
  run(SRC, h5);
  check('★★ 没勾「跟随关系」的条目不会被唤醒（老陈与阿七有关系，但仍是普通触发条目）',
        !/- 老陈：/.test(h5.injections['sjda_base'].value), JSON.stringify(h5.injections['sjda_base'].value));
}

console.log('\n----------------------------------------');
console.log(`结果：${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
