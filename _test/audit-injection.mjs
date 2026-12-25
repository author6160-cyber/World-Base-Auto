import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
const SRC = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'script', '编辑器.src.js'), 'utf8');

function runWith(metaObj) {
  const inj = {};
  const ctx = {
    chatMetadata: metaObj, chat: [{ is_user: true, mes: 'x' }],
    event_types: { GENERATION_AFTER_COMMANDS: 'G', CHAT_CHANGED: 'c' },
    extension_prompt_types: { NONE: -1, IN_CHAT: 1 },
    eventSource: { on() {}, removeListener() {} },
    setExtensionPrompt(k, v, p, d) { inj[k] = { v, p, d }; },
    saveMetadata() {},
    // ⚠️ 必须给 chatId：脚本有「首启时序：未就绪不写」这条铁律（见 MEMORY.md 铁律 2），
    //    没有 chatId 就不会预置默认分类，meta.sjda_base 会一直是 undefined。
    //    这个工具比那条铁律更早写，所以曾经一直是坏的。
    chatId: 'audit-chat', getCurrentChatId: () => 'audit-chat',
  };
  const sb = { SillyTavern: { getContext: () => ctx }, console };
  sb.window = sb; sb.globalThis = sb; sb.addEventListener = () => {};
  new Function('globalThis', 'window', 'document', 'navigator', 'SillyTavern', 'console', SRC)
    (sb, sb, undefined, undefined, sb.SillyTavern, console);
  return { inj, meta: metaObj };
}

console.log('=== A. 首次进入（还没有任何设定）===');
{
  const { inj, meta } = runWith({});
  console.log('元数据分类数 =', JSON.parse(meta.sjda_base).cats.length, '（预置的分类名）');
  console.log('注入值       =', JSON.stringify(inj.sjda_base.v));
  console.log('注入长度     =', inj.sjda_base.v.length, '字符');
  console.log('→ 完全不进 prompt');
}

console.log('\n=== B. 你写 1 条设定 ===');
{
  const seed = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '地理', items: [{ id: 'a', title: '雾港', body: '终年有雾' }] }] });
  const { inj } = runWith({ sjda_base: seed });
  const v = inj.sjda_base.v;
  const content = '【地理】\n- 雾港：终年有雾';
  const shell = v.length - content.length;
  console.log('注入原文 =');
  console.log(JSON.stringify(v));
  console.log('总长     =', v.length, '字符');
  console.log('你的内容 =', content.length, '字符');
  console.log('外壳开销 =', shell, '字符（' + (shell / v.length * 100).toFixed(1) + '%）');
  console.log('→ 外壳 = <world_auto> 开 + 闭标签 + 两个换行，仅此而已');
}

console.log('\n=== C. 你写 3 分类 8 条 ===');
{
  const cats = [
    { id: 'c1', name: '世界规则', items: Array.from({ length: 4 }, (_, i) => ({ id: 'a' + i, title: '规则' + (i + 1), body: '内容' + (i + 1) })) },
    { id: 'c2', name: '地理环境', items: Array.from({ length: 3 }, (_, i) => ({ id: 'b' + i, title: '地点' + (i + 1), body: '描述' + (i + 1) })) },
    { id: 'c3', name: '人物', items: [{ id: 'd1', title: '某人', body: '介绍' }] },
  ];
  const { inj } = runWith({ sjda_base: JSON.stringify({ v: 1, cats }) });
  const v = inj.sjda_base.v;
  let content = 0;
  for (const c of cats) { content += ('【' + c.name + '】').length; for (const it of c.items) content += ('\n- ' + it.title + '：' + it.body).length; }
  content += 2 * (cats.length - 1); // 分类间空行
  console.log('总长     =', v.length, '字符');
  console.log('你的内容 =', content, '字符');
  console.log('外壳开销 =', v.length - content, '字符（' + ((v.length - content) / v.length * 100).toFixed(1) + '%）');
  console.log('→ 无论多少条，外壳开销恒为 ' + ('<world_auto>\n'.length + '\n</world_auto>'.length) + ' 字符');
}

console.log('\n=== D. 每轮的重复量（这是真正的"冗余"大头）===');
{
  // 本轮注入在每轮生成前都会出现一次，所以 N 轮 = N 份
  const seed = JSON.stringify({ v: 1, cats: [{ id: 'c1', name: '地理', items: [{ id: 'a', title: '雾港', body: '终年有雾' }] }] });
  const { inj } = runWith({ sjda_base: seed });
  const perTurn = inj.sjda_base.v.length;
  console.log('单轮注入 =', perTurn, '字符 ≈', Math.ceil(perTurn / 1.5), 'token（中文粗估）');
  console.log('10 轮     =', perTurn * 10, '字符');
  console.log('→ 这是"设定本身"必须占的成本；除此之外脚本不自造任何东西');
}
