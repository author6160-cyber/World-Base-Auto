/* ============================================================
 * 世界基底（自动） · 触发分流回归测试
 * ------------------------------------------------------------
 * 覆盖：常驻照发 / 命中才发 / 粘性档期 / **swipe 自愈** / 扫描窗口 / 截断 / 脏键清理。
 *
 * 为什么单独一支：test-base 用「加载脚本 → 看注入」的方式，每支只能观察**一轮**；
 * 而粘性与自愈的本质是**跨轮**的（第 N 轮命中、第 N+2 轮失效、swipe 后自动恢复）。
 * 这里改为：加载一次脚本，然后反复触发「生成前」钩子（GENERATION_AFTER_COMMANDS，
 * 也就是真机上注入发生的时机），并在每次触发之间改动 ctx.chat —— 相当于快进对话。
 *
 * 跑法： node _test/test-trigger.mjs
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
import { v2Seed } from './_fixtures.mjs';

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
    chatId: 'fake-chat-id',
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
      removeListener(ev, cb) { if (listeners[ev]) listeners[ev] = listeners[ev].filter((x) => x !== cb); },
    },
    setExtensionPrompt(key, value, pos, depth, scan) {
      injections[key] = { value, pos, depth, scan };
    },
    saveMetadata() { ctx._saved = (ctx._saved || 0) + 1; },
  };
  return { ctx, listeners, injections, meta };
}

function run(src, harness) {
  const sandbox = { SillyTavern: { getContext: () => harness.ctx }, console };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.addEventListener = () => {};
  new Function('globalThis', 'window', 'document', 'navigator', 'SillyTavern', 'console', src)
    (sandbox, sandbox, undefined, undefined, sandbox.SillyTavern, console);
}

/* ---------- 小工具 ---------- */
const GEN = 'GENERATION_AFTER_COMMANDS';
const fire = (h) => { for (const cb of (h.listeners[GEN] || [])) cb(); };
const v = (h) => h.injections['sjda_base'].value;
const msg = (mes, isUser) => ({ is_user: !!isUser, mes });
/* v4.0.x 迁移：夹具从 v1（body）换成 v2（固定分类 + 字段）；body 自动灌进「介绍」。 */
const book = (items) => v2Seed([{ name: '势力组织', items }]);
const hitsOf = (h) => { try { return JSON.parse(h.meta.sjda_hits || '{}'); } catch (e) { return {}; } };

const ALWAYS = { id: 'w', title: '世界底色', body: '这个世界没有手机' };
const TRIG = { id: 'a', title: '商会', body: '把持码头装卸权', trigger: ['码头'], sticky: 2 };

/* ============================================================ */
console.log('\n=== 1. 常驻照发；触发条目「命中才发」 ===');
{
  const h1 = makeHarness();
  h1.meta.sjda_base = book([ALWAYS, TRIG]);
  h1.ctx.chat = [msg('开始', true)];
  run(SRC, h1); fire(h1);
  check('常驻条目始终在（世界底色）', v(h1).includes('世界底色'));
  check('★ 未命中的触发条目不在 —— 这就是"针对性"', !v(h1).includes('商会'), JSON.stringify(v(h1)));
  check('未命中时不写命中记录', hitsOf(h1).a === undefined, JSON.stringify(hitsOf(h1)));

  const h2 = makeHarness();
  h2.meta.sjda_base = book([ALWAYS, TRIG]);
  h2.ctx.chat = [msg('开始', true), msg('他往码头走去。')];
  run(SRC, h2); fire(h2);
  check('★ 命中后注入', v(h2).includes('商会'), JSON.stringify(v(h2)));
  check('记录的是「命中那条消息」的索引（=1）', hitsOf(h2).a === 1, JSON.stringify(hitsOf(h2)));
}

console.log('\n=== 2. 粘性档期：命中后按 sticky 轮保持 ===');
{
  const h = makeHarness();
  h.meta.sjda_base = book([TRIG]);                 // sticky = 2
  h.ctx.chat = [msg('开始', true), msg('他往码头走去。')];   // 命中于索引 1
  run(SRC, h); fire(h);
  check('命中当轮注入', v(h).includes('商会'));

  h.ctx.chat.push(msg('接下来是别的事。'));
  fire(h);
  check('+1 轮：仍注入', v(h).includes('商会'), JSON.stringify(v(h)));

  h.ctx.chat.push(msg('又过了一天。'));
  fire(h);
  check('+2 轮：仍注入（sticky=2 的边界）', v(h).includes('商会'), JSON.stringify(v(h)));

  h.ctx.chat.push(msg('再往后。'));
  fire(h);
  check('+3 轮：粘性到期 → 不再注入', !v(h).includes('商会'), JSON.stringify(v(h)));
}

console.log('\n=== 3. sticky=0 只保命中当轮 ===');
{
  const h = makeHarness();
  h.meta.sjda_base = book([{ ...TRIG, sticky: 0 }]);
  h.ctx.chat = [msg('开始', true), msg('他往码头走去。')];
  run(SRC, h); fire(h);
  check('命中当轮注入', v(h).includes('商会'));
  h.ctx.chat.push(msg('下一句无关。'));
  fire(h);
  check('下一轮即失效', !v(h).includes('商会'), JSON.stringify(v(h)));
}

console.log('\n=== 4. ★ swipe / 重新生成的自愈（不靠任何回滚逻辑） ===');
{
  const h = makeHarness();
  h.meta.sjda_base = book([TRIG]);                 // sticky = 2
  h.ctx.chat = [msg('开始', true), msg('他往码头走去。')];
  run(SRC, h); fire(h);
  for (let i = 0; i < 3; i++) { h.ctx.chat.push(msg('无关的第 ' + i + ' 句。')); fire(h); }
  check('前置：推进 3 轮后已过期', !v(h).includes('商会'), JSON.stringify(v(h)));

  h.ctx.chat.pop();                                // 相当于 swipe 掉最后一条
  fire(h);
  check('★ swipe 后自动恢复注入（判据是纯函数，无需回滚）',
        v(h).includes('商会'), JSON.stringify(v(h)) + ' chatLen=' + h.ctx.chat.length);

  const h2 = makeHarness();
  h2.meta.sjda_base = book([TRIG]);
  h2.ctx.chat = [msg('开始', true), msg('他往码头走去。')];
  run(SRC, h2); fire(h2);
  check('（对照）未 swipe 时同样处于有效期内', v(h2).includes('商会'));
}

console.log('\n=== 5. 扫描窗口：滑出最近 4 条后不再算命中 ===');
{
  const h = makeHarness();
  h.meta.sjda_base = book([{ ...TRIG, sticky: 0 }]);
  // 6 条：索引 0 含"码头"，窗口 = 最近 4 条 = 索引 2..5 → 触发词已在窗口外
  h.ctx.chat = [msg('码头', true), msg('a'), msg('b'), msg('c'), msg('d'), msg('e')];
  run(SRC, h); fire(h);
  check('触发词落在窗口之外 → 不算命中、不注入', !v(h).includes('商会'), JSON.stringify(v(h)));

  const h2 = makeHarness();
  h2.meta.sjda_base = book([{ ...TRIG, sticky: 0 }]);
  h2.ctx.chat = [msg('a'), msg('b'), msg('c'), msg('码头', true)];   // 索引 3，在窗口内
  run(SRC, h2); fire(h2);
  check('触发词在窗口之内 → 命中、注入', v(h2).includes('商会'), JSON.stringify(v(h2)));
}

console.log('\n=== 6. 命中过多时截断（防把注入撑爆） ===');
{
  const items = [{ id: 'w', title: '常驻', body: '永远在' }];
  for (let i = 0; i < 20; i++) items.push({ id: 't' + i, title: '细节' + i, body: 'x', trigger: ['码头'] });
  const h = makeHarness();
  h.meta.sjda_base = book(items);
  h.ctx.chat = [msg('开始', true), msg('码头上很热闹。')];
  run(SRC, h); fire(h);
  const cnt = (v(h).match(/- 细节/g) || []).length;
  check('★ 触发条目被截断到上限 20 条（v5.3.1：12 → 20）', cnt === 20, '实际 ' + cnt);
  check('常驻条目不受截断影响', v(h).includes('- 常驻') && v(h).includes('介绍：永远在'));
}

console.log('\n=== 7. 删除条目后清理脏键（防 hits 无限堆积） ===');
{
  const h = makeHarness();
  h.meta.sjda_base = book([TRIG]);
  h.ctx.chat = [msg('开始', true), msg('他去码头。')];
  run(SRC, h); fire(h);
  check('先确认已记录命中', typeof hitsOf(h).a === 'number', JSON.stringify(hitsOf(h)));

  h.meta.sjda_base = book([{ id: 'b', title: '别的', body: 'y' }]);   // 相当于用户在面板里删掉了商会
  fire(h);
  check('★ 已删条目的命中键被清理', hitsOf(h).a === undefined, JSON.stringify(hitsOf(h)));
}

console.log('\n=== 8. 停用的触发条目不注入、也不留命中记录 ===');
{
  const h = makeHarness();
  h.meta.sjda_base = book([{ ...TRIG, on: false }]);
  h.ctx.chat = [msg('开始', true), msg('他往码头走去。')];
  run(SRC, h); fire(h);
  check('停用条目即使命中也不注入', !v(h).includes('商会'), JSON.stringify(v(h)));
  check('停用条目不进命中记录', hitsOf(h).a === undefined, JSON.stringify(hitsOf(h)));
}

console.log('\n=== 9. 3A-1：扫描触发词前剥离 <world_edit>（不自触发、不改 chat[i].mes）===');
{
  const h = makeHarness();
  h.meta.sjda_base = book([TRIG]);
  const rawMes = '今晚院子里安静无事。\n<world_edit>\n+ 势力组织｜商会｜码头上的商帮。｜触发词:码头\n</world_edit>';
  h.ctx.chat = [msg('开始', true), msg(rawMes)];
  run(SRC, h); fire(h);
  check('★★ <world_edit> 里出现的触发词不会触发条目', !v(h).includes('商会'), JSON.stringify(v(h)));
  check('★ 不污染 sjda_hits', hitsOf(h).a === undefined, JSON.stringify(hitsOf(h)));
  check('★★ chat[i].mes 原文一字未改', h.ctx.chat[1].mes === rawMes);

  /* 正文里真的提到触发词 + 附带 <world_edit> → 正文里的照常命中 */
  const h2 = makeHarness();
  h2.meta.sjda_base = book([TRIG]);
  h2.ctx.chat = [msg('开始', true), msg('他提着灯去码头。\n<world_edit>\n+ 人物｜路人｜过路人\n</world_edit>')];
  run(SRC, h2); fire(h2);
  check('★ 正文里出现的触发词照常命中', v(h2).includes('商会'), JSON.stringify(v(h2)));
}

console.log('\n=== 10. 3A-2：只读联动当前生效的导演指令（不污染 sjda_hits）===');
{
  const h = makeHarness();
  h.meta.sjda_base = book([TRIG]);
  /* 1 条用户 + 1 条 AI → aiDepth() === 1 */
  h.ctx.chat = [msg('开始', true), msg('院子里很安静。')];
  h.meta.tsxt_director = JSON.stringify({ text: '下一幕把人物带到码头交易。', at: 1 });
  run(SRC, h); fire(h);
  check('★★ 导演指令点名触发词 → 本轮激活并注入该条目', v(h).includes('商会'), JSON.stringify(v(h)));
  check('★★ 导演联动不污染 sjda_hits（下一轮不会凭空粘住）', hitsOf(h).a === undefined, JSON.stringify(hitsOf(h)));

  /* 清掉导演指令 → 立刻停止注入 */
  delete h.meta.tsxt_director;
  fire(h);
  check('★ 清掉导演指令后立刻停止注入', !v(h).includes('商会'), JSON.stringify(v(h)));

  /* 过期导演指令（at 比当前 aiDepth 落后 ≥ 2）→ 不再激活 */
  h.ctx.chat.push(msg('继续', true), msg('第二轮结束。'), msg('再继续', true), msg('第三轮结束。'));
  h.meta.tsxt_director = JSON.stringify({ text: '去码头。', at: 1 });
  fire(h);
  check('★ 已过期导演指令不再触发条目', !v(h).includes('商会'), JSON.stringify(v(h)));
}

console.log('\n----------------------------------------');
console.log(`结果：${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
