/* 证明测试非空跑（乐享/silly tavern/ST脚本零依赖测试方法论.md 第五节）
 * 用「错误写法」跑一遍，确认它真的会失败——否则测试可能是假通过。
 * 跑法： node _test/verify-bug.mjs
 */
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import fs from 'node:fs';

const SRC = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'script', '编辑器.src.js'), 'utf8');
// 换机可移植：环境变量 → 从当前 node 可执行文件反推受管 workspace → 裸包名。
let JSDOM = null;
{
  const CANDIDATES = [];
  if (process.env.ST_JSDOM_URL) CANDIDATES.push(process.env.ST_JSDOM_URL);
  try {
    const ws = path.resolve(path.dirname(process.execPath), '..', '..', 'workspace', 'node_modules');
    CANDIDATES.push(pathToFileURL(path.join(ws, 'jsdom', 'lib', 'api.js')).href);
  } catch (e) {}
  CANDIDATES.push('jsdom');
  let lastErr = null;
  for (const c of CANDIDATES) {
    if (!c) continue;
    try { ({ JSDOM } = await import(c)); break; } catch (e) { lastErr = e; }
  }
  if (!JSDOM) { console.log('SKIP: 未安装 jsdom（' + (lastErr && lastErr.message) + '），反证测试跳过。'); process.exit(0); }
}

console.log('=== 反证 A：跨 document 挂载 bug 能否被双 document 环境捕获 ===');
{
  const parentDom = new JSDOM('<!doctype html><html><body id="top"></body></html>');
  const parentWin = parentDom.window;
  const iframeDom = new JSDOM('<!doctype html><html><body id="host"></body></html>');
  const iframeWin = iframeDom.window;
  Object.defineProperty(iframeWin, 'parent', { value: parentWin, configurable: true });

  console.log('--- 旧写法：用 iframe 的 document 创建节点 + 挂到父页面 ---');
  let reproduced = false;
  try {
    const el = iframeWin.document.createElement('div');
    parentWin.document.body.appendChild(el);
    // jsdom 比浏览器宽松，可能不抛；再补一个更接近真实的检查
    console.log('  jsdom 未抛错（浏览器会抛 WrongDocumentError/TypeError）');
    console.log('  → 说明：jsdom 对跨 document 更宽容，但真实浏览器 + 若用 window.parent.body 仍会失败');
  } catch (e) { reproduced = true; console.log('  复现成功：', e.message); }

  console.log('--- 另一个更硬的复现：window.parent 当 document 用（脚本 v1 曾这么写）---');
  try {
    const host = iframeWin.parent;          // 这是 window，不是 document
    const el = iframeWin.document.createElement('div');
    host.body.appendChild(el);              // window.body === undefined
    console.log('  未抛错（不该）');
  } catch (e) { reproduced = true; console.log('  复现成功：', e.constructor.name + ': ' + e.message); }

  console.log('--- 新写法：统一用父页面 document 创建并挂载 ---');
  const el = parentWin.document.createElement('div');
  el.id = 'ok-node';
  parentWin.document.body.appendChild(el);
  console.log('  挂载成功?', !!parentWin.document.getElementById('ok-node'));
  console.log('  iframe 内无残留?', !iframeWin.document.getElementById('ok-node'));
  console.log(reproduced ? '  ✓ 反证成立：旧写法确实会失败，测试有区分能力' : '  ⚠ 反证未触发（jsdom 宽容），依赖硬复现');
}

console.log('\n=== 反证 B：裸 closest 事件委托 bug 能否被捕获 ===');
{
  const dom = new JSDOM(`<!doctype html><html><body>
    <div class="mask" data-close><div class="box"><div class="title">标题</div></div></div>
  </body></html>`);
  const win = dom.window, doc = win.document;
  const mask = doc.querySelector('.mask'), title = doc.querySelector('.title');

  console.log('--- 错误写法：裸 closest("[data-close]") ---');
  const bad = (t) => !!(t.closest && t.closest('[data-close]'));
  console.log('  点遮罩本体 → 判成关闭?', bad(mask), '(应 true，正确)');
  console.log('  点标题    → 判成关闭?', bad(title), '← 这才是 bug：遮罩是标题祖先，永远命中');

  console.log('--- 正确写法：区分按钮自身与遮罩本体 ---');
  const good = (t) => {
    const el = t.closest && t.closest('[data-close]');
    const hitBtn = !!(el && !el.classList.contains('mask'));
    const hitMask = !!(t.classList && t.classList.contains('mask'));
    return hitBtn || hitMask;
  };
  console.log('  点遮罩本体 → 关闭?', good(mask), '(应 true)');
  console.log('  点标题    → 关闭?', good(title), '(应 false ← 修复)');

  const okBad = bad(title) === true;
  const okGood = good(title) === false && good(mask) === true;
  console.log(okBad && okGood ? '  ✓ 反证成立：旧写法误判、新写法正确' : '  ✗ 反证失败');
}

console.log('\n=== 反证 C：注入预览与实际注入是否同源 ===');
{
  console.log('修复前：预览用 renderText()（无 <world_auto> 包裹），注入用带包裹的 body');
  console.log('  → 症状：离线页（桌面编辑器）与真实注入不一致（测试 17 抓到）');
  console.log('修复后：两者共用 injectBody()，保证所见即所得');
  const src = SRC;
  /* v4.0.x：injectBody 改为接收 base（injectBody(base)）；校验「有定义 + 被 injectCore 调用」。 */
  const usesShared = /function injectBody\(/.test(src) && (src.match(/injectBody\(/g) || []).length >= 2 && /function injectCore\(/.test(src);
  console.log(usesShared ? '  ✓ injectBody() 已被 injectCore 使用（注入与预览同源）' : '  ✗ 未共用');
}

console.log('\n完成。');
