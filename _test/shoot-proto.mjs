/* ============================================================
 * 世界基底（自动） · 原型页截图（人工视觉核验用）
 * ------------------------------------------------------------
 * 拍的是 `原型-三页导航.html`（手工原型），不是脚本渲染出来的面板。
 * 用途：改完原型先自看一眼，别把「点了没反应 / 挤成两行」交到用户手里。
 *
 * 跑法： node _test/shoot-proto.mjs
 * 产出： _test/_preview/proto-<状态>.png
 * ============================================================ */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(__dirname, '..', '原型-三页导航.html');
const OUT = path.join(__dirname, '_preview');
fs.mkdirSync(OUT, { recursive: true });

let chromium = null;
const cands = [];
if (process.env.ST_PW_URL) cands.push(process.env.ST_PW_URL);
try {
  const ws = path.resolve(path.dirname(process.execPath), '..', '..', 'workspace', 'node_modules');
  cands.push(pathToFileURL(path.join(ws, 'playwright', 'index.mjs')).href);
} catch (e) { /* 推不出来就走裸包名 */ }
cands.push('playwright');
for (const u of cands) {
  if (!u) continue;
  try { ({ chromium } = await import(u)); break; } catch (e) {}
}
if (!chromium) { console.log('SKIP: 未找到 playwright。'); process.exit(0); }

/* 中文路径会让 file:/// 截图静默失败 → 复制到纯 ASCII 临时目录 */
const TMP = path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'sjda-proto');
fs.mkdirSync(TMP, { recursive: true });
const PAGE = path.join(TMP, 'proto.html');
fs.copyFileSync(SRC, PAGE);

const browser = await chromium.launch({
  channel: 'msedge', headless: true,
  args: ['--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check'],
});
const ctx = await browser.newContext({ viewport: { width: 430, height: 900 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(String(e)));
await page.goto(`file:///${PAGE.replace(/\\/g, '/')}?cb=${Date.now()}`, { waitUntil: 'load' });
await page.waitForTimeout(200);

const shot = async (name) => {
  await page.waitForTimeout(120);
  await page.locator('.stage').screenshot({ path: path.join(OUT, `proto-${name}.png`) });
  console.log('已生成 _preview/proto-' + name + '.png');
};
const click = async (sel) => {
  const n = await page.locator(sel).count();
  if (!n) { console.log('⚠ 点不到 ' + sel); return false; }
  await page.locator(sel).first().click();
  return true;
};

/* 清旧图：页面结构变了，旧文件名会混淆（例如 build 页已下线） */
for (const f of fs.readdirSync(OUT)) {
  if (/^proto-.*\.png$/.test(f)) fs.unlinkSync(path.join(OUT, f));
}

/* 01 当前设定（v2.0 默认页；分类行箭头与名称同行） */
await shot('01-cur');

/* 02 当前注入（四个框，全展开） */
await click('[data-tab="inj"]');
await shot('02-inj');

/* 03 反馈页 · 列表（五类问题，每条给不同出口） */
await click('[data-tab="fb"]');
await shot('03-fb-list');

/* 04 反馈页 · 空态 */
if (await click('[data-fbview="empty"]')) await shot('04-fb-empty');

/* 05 反馈页 · 评价中 */
if (await click('[data-fbview="loading"]')) await shot('05-fb-loading');

/* 06 「去这条 ›」→ 跳当前设定并高亮条目 */
if (await click('[data-fbview="list"]')) await click('[data-goto="老陈"]');
await shot('06-fb-goto');

/* 07 关系浮层（只填称谓） */
await click('[data-sheet="rel"]');
await shot('07-rel-list');
/* 08 关系 · 编辑 */
await click('[data-reledit]');
await shot('08-rel-edit');
/* 09 关系类型选择器：两步 */
await click('#typeBtn');
await shot('09-type-pick');
await click('#typeList [data-tc="社会"]');
await shot('09b-type-pick2');
await click('#typeBtn');
/* 10 选人面板 */
await click('[data-pick="B"]');
await shot('10-rel-pick');
await click('[data-mask="rel"] [data-close]');

/* 11 设置（关系上限 + 最近删除 + 类型库） */
await click('[data-sheet="settings"]');
await shot('11-settings');
await click('[data-mask="settings"] [data-sheet="reltypes"]');
await shot('11b-reltypes');
await click('#rtAdd');
await shot('11c-reltype-add');
await click('[data-mask="reltypes"] [data-close]');
await click('[data-sheet="settings"]');
await click('[data-mask="settings"] [data-sheet="trash"]');
await shot('12-trash');
await click('[data-mask="trash"] [data-close]');

/* 13 副 API 浮层（反馈页要用，保留） */
await click('[data-sheet="subapi"]');
await shot('13-subapi');
await click('[data-mask="subapi"] [data-close]');

/* 14 收起面板 → 看到被盖住的酒馆顶栏与聊天 */
await click('#peek');
await shot('14-peek');

/* 溢出检查 */
const r = await page.evaluate(() => {
  const stage = document.querySelector('.stage').getBoundingClientRect();
  return {
    docW: document.documentElement.scrollWidth, vw: window.innerWidth,
    overflow: [...document.querySelectorAll('.panel *, .stui *')]
      .filter((el) => { const b = el.getBoundingClientRect(); return b.width > 0 && b.right > stage.right + 0.5; })
      .slice(0, 5).map((el) => el.className || el.tagName),
  };
});
console.log('横向溢出：', r.docW <= r.vw + 1 && r.overflow.length === 0 ? '无' : JSON.stringify(r));
if (errs.length) console.log('JS 报错：', errs);

await browser.close();
