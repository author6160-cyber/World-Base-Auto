/* ============================================================
 * 世界基底（自动） · 面板截图（配合 render-panel.mjs 使用）
 * ------------------------------------------------------------
 * 前置：先跑 `node _test/render-panel.mjs` 生成 _preview/panel-<宽>.html
 * 本脚本用 Playwright 驱动 Edge 逐宽度截图 + 编程断言「无横向溢出」。
 *
 * 跑法： node _test/shoot-panel.mjs
 * 产出： _test/_preview/m<宽度>.png  + 控制台溢出报告表
 *
 * 为什么不用 `msedge --headless --screenshot`：
 *   本机 Edge 自动更新到 154.0.4258.62 后，其自带无头截图会「静默 exit 0
 *   但不产出文件」（旧 --headless 同样失效，连最小 HTML 都截不出）。
 *   Playwright 自带驱动通道，稳定可用。
 * ============================================================ */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PREVIEW = path.join(__dirname, '_preview');

// 与 render-panel.mjs 的 WIDTHS 保持一致
const WIDTHS = [320, 360, 390, 414, 430, 600, 640, 641, 900];
// 只对这几个宽度出 PNG（其余仅做溢出断言，省时间）
const SHOT = new Set([320, 360, 390, 430, 900]);

/* Playwright 定位（换机可移植，与 jsdom 同一套思路）：
 * 环境变量 → 从「当前 node 可执行文件」反推受管 workspace → 裸包名。
 * ⚠️ 旧版写死了 C:/Users/a/… 的 npx 缓存路径 —— 换用户名后静默 SKIP，
 *    看起来像"没有 playwright"，实际是路径过期（2026-10-20 修）。
 * 浏览器用 channel:'msedge' 复用系统 Edge，不需要 playwright install。 */
let chromium = null;
const pwCandidates = [];
if (process.env.ST_PW_URL) pwCandidates.push(process.env.ST_PW_URL);
try {
  const ws = path.resolve(path.dirname(process.execPath), '..', '..', 'workspace', 'node_modules');
  pwCandidates.push(pathToFileURL(path.join(ws, 'playwright', 'index.mjs')).href);
} catch (e) { /* 推不出来就跳过这一档 */ }
pwCandidates.push('playwright');
for (const u of pwCandidates) {
  if (!u) continue;
  try { ({ chromium } = await import(u)); break; } catch (e) {}
}
if (!chromium) { console.log('SKIP: 未找到 playwright，布局截图跳过。'); process.exit(0); }

// 中文路径会让 file:/// 截图静默失败 → 复制到纯 ASCII 临时目录
const TMP = path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'sjda-shoot');
fs.mkdirSync(TMP, { recursive: true });
for (const w of WIDTHS) {
  const src = path.join(PREVIEW, `panel-${w}.html`);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(TMP, `p${w}.html`));
  // v1.7.0：软键盘只跟「单条编辑页」有关（阅读页根本没有输入框）
  const srcD = path.join(PREVIEW, `panel-${w}-item.html`);
  if (fs.existsSync(srcD)) fs.copyFileSync(srcD, path.join(TMP, `p${w}-item.html`));
  /* ⚠️ detail（当前设定页）也要复制。漏这一步时会去量 TMP 里**上一次**留下的旧文件，
   * 而那种"量到了、但量的是旧页面"最难发现 —— 页头高度读出 null 就是它的症状。 */
  const srcC = path.join(PREVIEW, `panel-${w}-detail.html`);
  const dstC = path.join(TMP, `p${w}-detail.html`);
  if (fs.existsSync(srcC)) fs.copyFileSync(srcC, dstC);
  else if (fs.existsSync(dstC)) fs.unlinkSync(dstC);   // 没有新页就删掉旧的，别拿残影充数
}

const browser = await chromium.launch({
  channel: 'msedge', headless: true,
  args: ['--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check'],
});

const rows = [];
for (const w of WIDTHS) {
  const mobile = w <= 640;
  const ctx = await browser.newContext({
    viewport: { width: w, height: 1500 },
    deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile,
  });
  const page = await ctx.newPage();
  await page.goto(`file:///${TMP.replace(/\\/g, '/')}/p${w}.html?cb=${Date.now()}`, { waitUntil: 'load' });
  await page.waitForTimeout(250);

  const r = await page.evaluate(() => {
    const box = document.querySelector('.sjda-box');
    const bb = box.getBoundingClientRect();
    const over = [];
    document.querySelectorAll('#sjda-panel *').forEach((el) => {
      const b = el.getBoundingClientRect();
      if (b.right > window.innerWidth + 0.5 && b.width > 0) over.push(el.className || el.tagName);
    });
    return {
      docW: document.documentElement.scrollWidth, vw: window.innerWidth,
      boxL: Math.round(bb.left), boxR: Math.round(bb.right), boxW: Math.round(bb.width),
      overflow: over.slice(0, 4),
    };
  });
  r.w = w; r.ok = r.docW <= r.vw + 1 && r.overflow.length === 0;

  /* 「当前设定」页单独量一次（v1.11）：页头三个按钮（关系 / 全部展开 / ＋新建分类）
   * 与分类下拉框都在这一页，而主页是「设定共建」，里面根本没有它们。
   * 以前这里不量 —— 于是「页头按钮挤爆」这类问题只能靠肉眼。 */
  if (fs.existsSync(path.join(TMP, `p${w}-detail.html`))) {
    await page.goto(`file:///${TMP.replace(/\\/g, '/')}/p${w}-detail.html?cb=${Date.now()}`, { waitUntil: 'load' });
    await page.waitForTimeout(180);
    const d = await page.evaluate(() => {
      const over = [];
      document.querySelectorAll('#sjda-panel *').forEach((el) => {
        const b = el.getBoundingClientRect();
        if (b.right > window.innerWidth + 0.5 && b.width > 0) over.push(el.className || el.tagName);
      });
      const head = document.querySelector('.sjda-secthead');
      const hb = head ? head.getBoundingClientRect() : null;
      return {
        docW: document.documentElement.scrollWidth, vw: window.innerWidth,
        overflow: over.slice(0, 4),
        headH: hb ? Math.round(hb.height) : null,
        relBtn: !!document.querySelector('[data-sjda-rels]'),
      };
    });
    r.dOk = d.docW <= d.vw + 1 && d.overflow.length === 0;
    r.dOver = d.overflow;
    r.dHeadH = d.headH;
  }
  rows.push(r);

  if (SHOT.has(w)) {
    const out = path.join(PREVIEW, `m${w}.png`);
    await page.screenshot({ path: out });
    console.log(`已截图 ${out}`);
  }
  await ctx.close();
}

console.log('\n宽度  | 视口 | 文档宽 | box 左/右/宽      | 溢出 | 判定 | 当前设定页');
console.log('------|------|--------|-------------------|------|------|----------');
for (const r of rows) {
  console.log(
    String(r.w).padStart(5) + ' | ' + String(r.vw).padStart(4) + ' | ' + String(r.docW).padStart(6) + ' | ' +
    (r.boxL + '/' + r.boxR + '/' + r.boxW).padEnd(17) + ' | ' + String(r.overflow.length).padStart(4) + ' | ' +
    (r.ok ? 'OK' : 'FAIL' + (r.overflow.length ? ' → ' + r.overflow.join(' , ') : ''))
    + ' | ' + (r.dOk === undefined ? '—'
      : (r.dOk ? 'OK（页头 ' + r.dHeadH + 'px 高）'
        : 'FAIL' + (r.dOver && r.dOver.length ? ' → ' + r.dOver.join(' , ') : '')))
  );
}
const bad = rows.filter((r) => !r.ok || r.dOk === false);
console.log('结论：' + (bad.length ? bad.length + ' 个宽度存在横向溢出' : '全部宽度无横向溢出'));

/* ---------- 手机端键盘让位验证（v1.7.5 的新机制） ----------
 * 真机事实：酒馆本体在软键盘弹出时"很自然地整体上移、中间没有缝隙"，
 * 靠的是它自己收窄 `#sheld`。面板现在挂进 #sheld 里（position:absolute;inset:0），
 * 所以**只要容器矮了，面板就必须精确贴着容器底边** —— 这就是本段要量的事。
 *
 * 旧版错在哪（记录于此，别再回退）：
 *   ① 靠 visualViewport 算键盘 → 读到的是 iframe 自己的，恒 0，面板纹丝不动；
 *   ② 靠 55vh 打字视图 → 聚焦瞬间高度骤减四成，真机"正弹输入法就闪退"。
 * 所以这里**再也不验 55vh**，只验"跟不跟得上容器"。
 *
 * 判据（严格）：面板底边与 #sheld 底边的距离 = 0（±1px）—— 差一点就是"中间有缝隙"。
 * 另外断言面板顶边不越界、高度不超过容器（max-height:100% 是否真的生效）。 */
const KB = 320;
const CASES = [
  { tag: '键盘280', h: 844, kb: 280, shot: false, strict: true  },
  { tag: '键盘320', h: 844, kb: KB,  shot: true,  strict: true  },   // 真机常见
  { tag: '键盘400', h: 844, kb: 400, shot: true,  strict: false },   // 压力测试：超高键盘
  { tag: '无键盘',  h: 844, kb: 0,   shot: false, strict: true  },   // 对照
];
const detailUrl = `file:///${TMP.replace(/\\/g, '/')}/p390-item.html`;

const measureOn = (page) => page.evaluate(() => {
  const box = document.querySelector('.sjda-box');
  const b = box.getBoundingClientRect();
  const f = document.querySelector('.sjda-textarea') || document.querySelector('.sjda-input');
  const fb = f ? f.getBoundingClientRect() : null;
  const sh = document.getElementById('sheld').getBoundingClientRect();
  return {
    top: Math.round(b.top), bottom: Math.round(b.bottom), h: Math.round(b.height),
    fieldTop: fb ? Math.round(fb.top) : null, fieldBottom: fb ? Math.round(fb.bottom) : null,
    sheldTop: Math.round(sh.top), sheldBottom: Math.round(sh.bottom), sheldH: Math.round(sh.height),
    vh: window.innerHeight,
  };
});
/* 模拟"键盘把界面顶上去"：酒馆是改 #sheld 的高度，不是改视口。 */
const setSheld = async (page, h) => {
  await page.evaluate((hh) => { document.getElementById('sheld').style.height = hh + 'px'; }, h);
  await page.waitForTimeout(80);
  await page.evaluate(() => {
    const wrap = document.querySelector('.sjda-body-wrap');
    if (wrap) wrap.scrollTop = wrap.scrollHeight;   // 滚到底：最坏情况
  });
};

console.log('\n=== 手机端键盘让位：面板必须跟着 #sheld 收窄（不留缝隙） ===');
let kbFail = 0, kbWarn = 0;
for (const c of CASES) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: c.h }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto(detailUrl + '?cb=' + Date.now(), { waitUntil: 'load' });
  await page.waitForTimeout(200);

  const sheldH = c.h - c.kb;
  await setSheld(page, sheldH);
  const m = await measureOn(page);
  if (c.shot) await page.screenshot({ path: path.join(PREVIEW, `kb-${c.tag}.png`) });

  const gap = m.sheldBottom - m.bottom;         // 面板底边离容器底边多远（要 0）
  const fitsH = m.h <= m.sheldH + 1;            // 高度没超过容器（max-height:100% 生效）
  const inScreen = m.top >= -1;                 // 顶边没被推出屏幕
  const atBottom = Math.abs(gap) <= 1;          // 精确贴底 —— "中间没有缝隙"
  const ok = fitsH && inScreen && atBottom;

  if (!ok) { if (c.strict) kbFail++; else kbWarn++; }

  console.log(`\n[${c.tag}] 视口 390×${c.h}｜#sheld 高 ${m.sheldH}｜键盘 ${c.kb}px`
              + (c.strict ? '' : '（压力测试，仅供参考不计失败）'));
  console.log(`  面板 top=${m.top} bottom=${m.bottom} h=${m.h}`
              + ` ｜容器底 ${m.sheldBottom}`
              + ` → 缝隙 ${gap}px ${atBottom ? '✓贴合' : '✗有缝隙/被裁'}`
              + `｜高度 ${fitsH ? '✓未超容器' : '✗超出容器 ' + (m.h - m.sheldH) + 'px'}`
              + `｜顶边 ${inScreen ? '✓在屏内' : '✗被推出屏幕'}`);
  console.log(`  判定：${ok ? 'OK' : '⚠ 不合格'}（输入框 ${m.fieldTop}~${m.fieldBottom}，容器底 ${m.sheldBottom}）`);

  await ctx.close();
}
console.log('\n键盘让位结论：' + (kbFail ? `${kbFail} 档失败` + (kbWarn ? `、${kbWarn} 档压力测试不合格` : '')
                                       : `全部通过${kbWarn ? `（${kbWarn} 档压力测试不合格，仅提示）` : ''}`));

// 清掉旧的命名（上一版产物）
for (const f of ['kb-390-before.png', 'kb-390-after.png']) {
  const p = path.join(PREVIEW, f);
  if (fs.existsSync(p)) fs.unlinkSync(p);
}

/* ---------- CSSOM 探针：确认「跟容器走」这套声明真的被引擎接受 ----------
 * 只读源码文本容易骗自己（写了 absolute，但后面有条同名声明把它覆盖了 / 或者
 * 整条被解析期丢弃）。这里直接读 CSSOM 里**规则声明**的最终值，把契约变成事实：
 *   #sjda-panel height → var(--sjda-h)      （全屏覆盖，但底边跟 #sheld 走）
 *   #sjda-panel .sjda-mask    → absolute   （遮罩相对根节点，不是相对视口）
 *   #sjda-panel .sjda-box     → max-height:100%（相对容器，容器矮它就矮）
 *   且样式表里**不再有任何** .sjda-typing 规则（整套高度切换已删除，防回归）。 */
{
  const ctxP = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const pageP = await ctxP.newPage();
  await pageP.goto(detailUrl + '?cb=' + Date.now(), { waitUntil: 'load' });
  await pageP.waitForTimeout(120);
  const got = await pageP.evaluate(() => {
    const found = { coverH: null, mask: null, boxMH: null, sheetPos: null, typingLeft: 0 };
    // ⚠️ 不能用 `if (r.cssRules)` 判断"这是分组规则"：现代引擎里
    // CSSStyleRule 自己也有 cssRules（空列表，但 truthy），那样会永远跳过选择器检查。
    const walk = (rules) => {
      for (const r of Array.from(rules)) {
        if (typeof r.selectorText === 'string') {
          const sel = r.selectorText.trim();
          if (/sjda-typing/.test(sel)) found.typingLeft++;
          // ⚠️ 同一个选择器可能出现多次（基础规则 + 窄屏覆盖），覆盖那条若没写
          // position，r.style.position 会是空串 —— 只记录**有值**的那次，否则会误判。
          if (sel === '#sjda-panel' && r.style.height) found.coverH = r.style.height;
          if (sel === '#sjda-panel .sjda-mask' && r.style.position) found.mask = r.style.position;
          if (sel === '#sjda-panel .sjda-sheet' && r.style.position) found.sheetPos = r.style.position;
          if (sel === '#sjda-panel .sjda-box' && r.style.maxHeight) found.boxMH = r.style.maxHeight;
        } else if (r.cssRules && r.cssRules.length) {
          walk(r.cssRules);      // @media 等分组规则
        }
      }
    };
    for (const sheet of Array.from(document.styleSheets)) {
      let rules;
      try { rules = sheet.cssRules; } catch (e) { continue; }
      walk(rules);
    }
    return found;
  });
  const okPos = /var\(--sjda-h/.test(got.coverH || '') && got.mask === 'absolute';
  const okH = got.boxMH === '100%';
  console.log('\nCSSOM 探针（"跟容器走"的声明是否被引擎接受）');
  console.log('  #sjda-panel height = ' + (got.coverH || '—'));
  console.log('  #sjda-panel .sjda-mask    position = ' + (got.mask || '—'));
  console.log('  #sjda-panel .sjda-sheet   position = ' + (got.sheetPos || '—'));
  console.log('  #sjda-panel .sjda-box     max-height = ' + (got.boxMH || '—'));
  console.log('  残留 .sjda-typing 规则数 = ' + got.typingLeft);
  if (!okPos) { kbFail++; console.log('  ✗ 根节点高度没用 --sjda-h —— 键盘弹出时面板不会跟着矮'); }
  if (!okH)   { kbFail++; console.log('  ✗ 面板高度上限不是 100% —— 容器矮了面板不会跟着矮（会顶出屏幕）'); }
  if (got.typingLeft) { kbFail++; console.log('  ✗ 仍残留 .sjda-typing 规则 —— 高度切换没删干净，闪退会复发'); }
  if (okPos && okH && !got.typingLeft) console.log('  ✓ 三项契约全部成立');
  await ctxP.close();
}

await browser.close();
process.exit(bad.length || kbFail ? 1 : 0);
