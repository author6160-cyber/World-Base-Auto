/* ============================================================
 * 世界基底（自动） · 桌面编辑器 冒烟测试（真浏览器里跑一遍）
 * ------------------------------------------------------------
 * 防漂移测试只比对"函数行为一致"，它不会执行这个 HTML。
 * 所以另开一支：用 Playwright 真的打开它、点一遍，确认
 *   ① 没有 JS 报错  ② 界面真渲染出来  ③ 关键操作真的работ
 *   ④ 全程不发任何 http(s) 请求（这才是"自包含、能放 U 盘"的硬证据）
 *
 * 跑法： node _test/smoke-editor.mjs
 * 产出： _test/_preview/editor.png
 * ============================================================ */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PREVIEW = path.join(__dirname, '_preview');
/* 不要写死别人的机器路径（这台机器上就一直 SKIP，等于没跑）。
 * 与 shoot-proto 同一套解析：先看环境变量，再从当前 node 的 workspace 反推。 */
const PW_CANDIDATES = [process.env.ST_PW_URL];
try {
  const ws = path.resolve(path.dirname(process.execPath), '..', '..', 'workspace', 'node_modules');
  PW_CANDIDATES.push(pathToFileURL(path.join(ws, 'playwright', 'index.mjs')).href);
} catch (e) { /* 推不出来就走裸包名 */ }
PW_CANDIDATES.push('playwright');
let chromium = null;
for (const c of PW_CANDIDATES) {
  if (!c) continue;
  try { ({ chromium } = await import(c)); break; } catch (e) { /* 试下一个 */ }
}
if (!chromium) { try { ({ chromium } = await import('playwright')); } catch (e) {} }
if (!chromium) { console.log('SKIP: 未找到 playwright，桌面编辑器冒烟测试跳过。'); process.exit(0); }

let pass = 0, fail = 0;
const check = (n, c, e) => c ? (pass++, console.log('  PASS  ' + n))
                            : (fail++, console.log('  FAIL  ' + n + (e ? '  >> ' + e : '')));

// 中文路径会让 file:// 出问题 → 复制到纯 ASCII 临时目录（同 shoot-panel 的做法）
const TMP = path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'sjda-smoke');
fs.mkdirSync(TMP, { recursive: true });
fs.mkdirSync(PREVIEW, { recursive: true });
fs.copyFileSync(path.join(ROOT, '桌面编辑器.html'), path.join(TMP, 'editor.html'));

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu', '--no-first-run'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage();

const errors = [], external = [];
// ⚠️ 只靠 page.on('pageerror') 不可靠（实测有一次未捕获异常它没报）。
// 再加一层：在页面里最早装一个全局错误收集器，最后读出来对账。
await page.addInitScript(() => {
  window.__errs = [];
  window.addEventListener('error', (e) => window.__errs.push('error: ' + (e.message || e.error)));
  window.addEventListener('unhandledrejection', (e) => window.__errs.push('reject: ' + (e.reason && e.reason.message || e.reason)));
});
page.on('pageerror', (e) => errors.push(String(e && e.message || e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
page.on('request', (r) => { const u = r.url(); if (!u.startsWith('file://') && !u.startsWith('data:') && !u.startsWith('blob:')) external.push(u); });
// 页面自己会弹 prompt/confirm（新建分类、删除等），一律接受并给个默认答案
page.on('dialog', async (d) => { await d.accept(d.type() === 'prompt' ? '测试分类' : undefined); });

await page.goto('file:///' + TMP.replace(/\\/g, '/') + '/editor.html', { waitUntil: 'load' });
await page.waitForTimeout(300);

const pageErrs = async () => [...errors, ...(await page.evaluate(() => window.__errs || []))];

console.log('\n=== 1. 真的能跑起来，且不发任何网络请求 ===');
{
  const all = await pageErrs();
  check('无 JS 报错 / console error', all.length === 0, all.slice(0, 3).join(' | '));
}
check('全程没有 http(s) 请求（自包含，可放 U 盘）', external.length === 0, external.slice(0, 3).join(' | '));
check('标题正确', (await page.title()).includes('桌面编辑器'), await page.title());

console.log('\n=== 2. 界面渲染：默认骨架 = 与手机端同一套 7 个分类 ===');
const cats0 = await page.$$eval('.catitem', (els) => els.map((e) => e.querySelector('.nm').textContent.trim()));
check('默认就是 7 个分类', cats0.length === 7, JSON.stringify(cats0));
check('分类名与手机端 DEFAULT_CATS 一致',
      cats0.join(',') === '世界规则,地理环境,势力组织,人物,器物,历史,其他', JSON.stringify(cats0));
const stats0 = await page.evaluate(() => ({
  cats: document.getElementById('sCats').textContent,
  items: document.getElementById('sItems').textContent,
  bytes: +document.getElementById('sBytes').textContent,
  lines: +document.getElementById('sLines').textContent,
  raw: document.getElementById('rawpre').textContent,
}));
check('7 个分类都是空的（0 条目 / 0 字节注入）', stats0.cats === '7' && stats0.items === '0' && stats0.bytes === 0 && stats0.lines === 0,
      JSON.stringify(stats0));
check('空设定不注入', stats0.raw.includes('不会注入任何内容'), stats0.raw.slice(0, 40));
check('顶栏有「补齐默认分类」按钮', await page.$('[data-op="restorecats"]') !== null);

console.log('\n=== 2b. 载入示例（示例仍在，只是不再当默认） ===');
await page.click('[data-op="sample"]');
await page.waitForTimeout(150);
const cats = await page.$$eval('.catitem', (els) => els.map((e) => e.querySelector('.nm').textContent.trim()));
check('示例是 3 个分类', cats.length === 3, JSON.stringify(cats));
check('示例分类名正确', cats.join(',') === '世界规则,地理环境,人物', JSON.stringify(cats));
const statsSample = await page.evaluate(() => ({
  cats: document.getElementById('sCats').textContent,
  items: document.getElementById('sItems').textContent,
  bytes: +document.getElementById('sBytes').textContent,
  lines: +document.getElementById('sLines').textContent,
}));
check('统计：3 分类 / 4 条目', statsSample.cats === '3' && statsSample.items === '4', JSON.stringify(statsSample));
check('统计：注入字节数 > 0 且行数 > 0', statsSample.bytes > 0 && statsSample.lines > 0, JSON.stringify(statsSample));

const raw = await page.$eval('#rawpre', (e) => e.textContent);
check('注入原文含 <world_auto> 外壳', raw.startsWith('<world_auto>') && raw.trimEnd().endsWith('</world_auto>'), raw.slice(0, 40));
check('注入原文含示例条目', raw.includes('没有手机：这个世界从未发明手机') && raw.includes('【世界规则】'), raw.slice(0, 120));

console.log('\n=== 3. 编辑操作 ===');
// 选中第一条的「改」→ 表单应回填
await page.click('.item .mini[data-op="edititem"]');
await page.waitForTimeout(80);
const t1 = await page.$eval('#fTitle', (e) => e.value);
const b1 = await page.$eval('#fBody', (e) => e.value);
check('点「改」表单回填标题', t1.length > 0, t1);
check('点「改」表单回填内容', b1.length > 0, b1);
check('按钮文案变成「保存修改」', (await page.$eval('.pbtn.p', (e) => e.textContent)).includes('保存修改'));
await page.click('[data-op="canceledit"]');
await page.waitForTimeout(60);
check('取消编辑后按钮回到「添加」', (await page.$eval('.pbtn.p', (e) => e.textContent)).trim() === '添加');

// 新增一条
await page.fill('#fTitle', '测试新增标题');
await page.fill('#fBody', '测试新增内容');
await page.click('.pbtn.p');
await page.waitForTimeout(120);
const stats1 = await page.evaluate(() => ({
  items: document.getElementById('sItems').textContent,
  dirty: document.getElementById('dirtyText').textContent,
}));
check('新增后条目数 4 → 5', stats1.items === '5', JSON.stringify(stats1));
check('新增后标记为「未保存」', stats1.dirty === '未保存', stats1.dirty);
check('新条目出现在列表里', (await page.$eval('.items', (e) => e.textContent)).includes('测试新增标题'));
const raw2 = await page.$eval('#rawpre', (e) => e.textContent);
check('注入原文同步更新', raw2.includes('测试新增标题：测试新增内容'));

console.log('\n=== 4. 导入弹层：导入并替换（含人话报错与版本校验）===');
await page.click('[data-op="import"]');
await page.waitForTimeout(80);
check('导入弹层已打开', !(await page.$eval('#modal', (e) => e.hidden)));
check('弹层里有「选择 .json 文件…」入口', await page.$('[data-op="mfile"]') !== null);
check('弹层里同时给出两种方式（合并进来 / 导入并替换）', await page.$('[data-op="mmerge"]') !== null && await page.$('[data-op="mok"]') !== null);
// 非法 JSON
await page.fill('#pasteArea', '这不是 JSON {{{');
await page.click('[data-op="mok"]');
await page.waitForTimeout(80);
const errShown = await page.$eval('#pasteErr', (e) => ({ shown: e.style.display === 'block', txt: e.textContent }));
check('非法 JSON 显示人话报错', errShown.shown && errShown.txt.includes('不是合法的 JSON'), errShown.txt.slice(0, 60));
check('非法输入时弹层保持打开', !(await page.$eval('#modal', (e) => e.hidden)));
check('非法输入不改动数据（条目数仍为 5）', (await page.$eval('#sItems', (e) => e.textContent)) === '5');
// 未知版本
await page.fill('#pasteArea', JSON.stringify({ 版本: 99, 分类: [] }));
await page.click('[data-op="mok"]');
await page.waitForTimeout(80);
const errVer = await page.$eval('#pasteErr', (e) => e.textContent);
check('未知版本被明确拒绝并说明', errVer.includes('格式版本不认识') && errVer.includes('99'), errVer.slice(0, 80));
// 合法导入
await page.fill('#pasteArea', JSON.stringify({ 版本: 1, 分类: [{ 名称: '导入类', 条目: [{ 标题: 'T', 内容: 'B' }] }] }));
await page.click('[data-op="mok"]');
await page.waitForTimeout(120);
check('合法导入后弹层关闭', await page.$eval('#modal', (e) => e.hidden));
check('导入后只剩 1 个分类', (await page.$eval('#sCats', (e) => e.textContent)) === '1');
check('导入后的内容正确', (await page.$eval('.catitem .nm', (e) => e.textContent)) === '导入类');

console.log('\n=== 4b. 「补齐默认分类」：只补缺失，不动已有（与手机端同规则）===');
await page.click('[data-op="restorecats"]');
await page.waitForTimeout(150);
const catsAfter = await page.$$eval('.catitem', (els) => els.map((e) => e.querySelector('.nm').textContent.trim()));
check('补齐后 = 已有的「导入类」+ 7 个默认 = 8 个', catsAfter.length === 8, JSON.stringify(catsAfter));
check('「导入类」仍在且排第一（没被覆盖、没被挪走）', catsAfter[0] === '导入类', JSON.stringify(catsAfter));
check('7 个默认分类都补回来了',
      ['世界规则', '地理环境', '势力组织', '人物', '器物', '历史', '其他'].every((n) => catsAfter.includes(n)),
      JSON.stringify(catsAfter));
const rawAfter = await page.$eval('#rawpre', (e) => e.textContent);
check('补齐不动已有条目的内容', rawAfter.includes('【导入类】') && rawAfter.includes('T：B'), rawAfter.slice(0, 120));
await page.click('[data-op="restorecats"]');
await page.waitForTimeout(120);
check('已齐时再点不重复补（仍是 8）', (await page.$$eval('.catitem', (e) => e.length)) === 8);
check('已齐时给出「无需补齐」提示', (await page.$eval('#banner', (e) => e.textContent)).includes('无需补齐'),
      await page.$eval('#banner', (e) => e.textContent));

console.log('\n=== 4c. 「合并进来」：只丢重复正文，同名不同正文两条都留 ===');
{
  const beforeCats = await page.$$eval('.catitem', (e) => e.length);          // 8
  const mergeJson = JSON.stringify({ 版本: 1, 分类: [
    { 名称: '导入类',  条目: [{ 标题: 'T', 内容: 'B' }, { 标题: 'T', 内容: 'B2' }] },   // 第一条完全重复；第二条同名不同正文
    { 名称: '地理环境', 条目: [{ 标题: '雾港', 内容: '终年有雾' }] },                    // 已有空分类 → 追加
    { 名称: '全新分类', 条目: [{ 标题: 'X', 内容: '独一无二' }] },                       // 新分类
    { 名称: '其他',    条目: [{ 标题: '换个标题', 内容: '独一无二' }] },                 // 正文与上一条相同 → 跳过
  ]});
  await page.click('[data-op="import"]');
  await page.waitForTimeout(80);
  await page.fill('#pasteArea', mergeJson);
  await page.click('[data-op="mmerge"]');                                    // confirm 由对话处理器自动接受
  await page.waitForTimeout(200);
  check('合并后弹层关闭', await page.$eval('#modal', (e) => e.hidden));
  const cats = await page.$$eval('.catitem', (els) => els.map((e) => e.querySelector('.nm').textContent.trim()));
  check('分类 8 → 9（新建了「全新分类」）', cats.length === beforeCats + 1, JSON.stringify(cats));
  check('新分类排在最后', cats[cats.length - 1] === '全新分类', JSON.stringify(cats));
  check('条目数 1 → 4（B2 冲突保留 + 雾港 + X）',
        (await page.$eval('#sItems', (e) => e.textContent)) === '4', await page.$eval('#sItems', (e) => e.textContent));
  const raw = await page.$eval('#rawpre', (e) => e.textContent);
  check('原有条目内容一字未动', raw.includes('- T：B\n'), raw.slice(0, 80));
  check('同名不同正文的那份也进来了', raw.includes('T：B2'), '');
  check('正文重复的那条被跳过（没有出现两次「独一无二」）',
        (raw.match(/独一无二/g) || []).length === 1, String((raw.match(/独一无二/g) || []).length));
  const banner = await page.$eval('#banner', (e) => e.textContent);
  check('报告说清新增/跳过条数', banner.includes('新增') && banner.includes('跳过'), banner.slice(0, 80));
  check('点名提醒「同名但正文不同、两条都保留」', banner.includes('同名') || banner.includes('都保留'), banner.slice(0, 120));

  // ★ 幂等：同一个文件再合并一次，不该再长出任何东西
  const catsBefore2 = (await page.$$eval('.catitem', (e) => e.length));
  const itemsBefore2 = await page.$eval('#sItems', (e) => e.textContent);
  await page.click('[data-op="import"]');
  await page.waitForTimeout(80);
  await page.fill('#pasteArea', mergeJson);
  await page.click('[data-op="mmerge"]');
  await page.waitForTimeout(200);
  check('★ 重复合并同一个文件：弹层不关、提示「没有新内容」',
        !(await page.$eval('#modal', (e) => e.hidden)) && (await page.$eval('#pasteErr', (e) => e.textContent)).includes('没有新内容'),
        await page.$eval('#pasteErr', (e) => e.textContent));
  await page.click('[data-op="mclose"]');
  await page.waitForTimeout(120);
  check('★ 重复合并没有改变分类数 / 条目数',
        (await page.$$eval('.catitem', (e) => e.length)) === catsBefore2 && (await page.$eval('#sItems', (e) => e.textContent)) === itemsBefore2,
        catsBefore2 + '/' + itemsBefore2);
}

console.log('\n=== 4d. 「导入并替换」仍然是整体替换（没被合并逻辑带坏）===');
{
  await page.click('[data-op="import"]');
  await page.waitForTimeout(80);
  await page.fill('#pasteArea', JSON.stringify({ 版本: 1, 分类: [{ 名称: '只剩我', 条目: [{ 标题: 'A', 内容: 'B' }] }] }));
  await page.click('[data-op="mok"]');
  await page.waitForTimeout(200);
  check('替换后只剩 1 个分类', (await page.$eval('#sCats', (e) => e.textContent)) === '1', await page.$eval('#sCats', (e) => e.textContent));
  check('替换后只剩 1 条', (await page.$eval('#sItems', (e) => e.textContent)) === '1');
  check('旧内容确实没了', !(await page.$eval('#rawpre', (e) => e.textContent)).includes('独一无二'));
  // 复原一支有内容的样例，供后面的保存流程用
  await page.click('[data-op="import"]');
  await page.waitForTimeout(80);
  await page.fill('#pasteArea', JSON.stringify({ 版本: 1, 分类: [
    { 名称: '导入类', 条目: [{ 标题: 'T', 内容: 'B' }] },
    { 名称: '地理环境', 条目: [{ 标题: '雾港', 内容: '终年有雾' }] },
  ] }));
  await page.click('[data-op="mok"]');
  await page.waitForTimeout(200);
}

console.log('\n=== 5. 导出内容与手机端格式一致 ===');
const exported = await page.evaluate(() => {
  // 直接调页面里的导出实现（它就是共享核心）
  return exportText();
});
let parsed = null; try { parsed = JSON.parse(exported); } catch (e) {}
check('导出是 {版本,分类:[{名称,条目:[{标题,内容}]}]}',
      !!(parsed && parsed.版本 === 1 && parsed.分类[0].名称 === '导入类' && parsed.分类[0].条目[0].标题 === 'T'),
      exported.slice(0, 120));
check('导出不含内部 id', !/\"id\"/.test(exported), exported.slice(0, 120));

console.log('\n=== 6. 草稿机制（明确标注为"本机草稿"）===');
const draft = await page.evaluate(() => localStorage.getItem('sjda_desktop_draft_v1'));
check('改动后自动写入本机草稿', !!draft && draft.includes('导入类'), String(draft).slice(0, 80));

console.log('\n=== 7. 保存流程：绑定一次 → 之后原地覆盖；另存为一定换文件；重命名 ===');
// 用桩替换 showSaveFilePicker，模拟"用户在系统对话框里选了文件"（真实对话框 headless 弹不出来）
// ⚠️ 桩里**忠实复现**浏览器的一条硬规则：原生 prompt/confirm/alert 会吃掉 user activation，
//    之后同一个手势里再调 showSaveFilePicker 会抛 SecurityError。所以这里也按这个规则抛。
//    （每来一次真实点击就重置计数 = 新的手势有新的 activation）
await page.evaluate(() => {
  window.__writes = [];
  window.__picks = [];
  window.__dl = [];
  window.__promptN = 0;
  const realPrompt = window.prompt;
  window.prompt = function (...a) { window.__promptN++; return realPrompt.apply(window, a); };
  document.addEventListener('click', () => { window.__promptN = 0; }, true);   // 新的一次点击 = 新手势
  window.showSaveFilePicker = async (opts) => {
    if (window.__promptN > 0) {
      throw new DOMException('Must be handling a user gesture to show a file picker.', 'SecurityError');
    }
    const want = (opts && opts.suggestedName) || '未命名.json';
    window.__picks.push(want);
    return {
      kind: 'file',
      name: want,
      createWritable: async () => ({ write: async (t) => { window.__writes.push(t); }, close: async () => {} }),
    };
  };
});
check('绑定前状态栏提示「首次保存选位置」', (await page.$eval('#bindLabel', (e) => e.textContent)).includes('首次保存选位置'),
      await page.$eval('#bindLabel', (e) => e.textContent));

await page.click('[data-op="save"]');
await page.waitForTimeout(250);
let sv = await page.evaluate(() => ({
  picks: window.__picks.slice(), writes: window.__writes.length,
  bind: document.getElementById('bindLabel').textContent,
  file: document.getElementById('fileLabel').textContent,
}));
check('首次「保存」弹了一次系统对话框', sv.picks.length === 1, JSON.stringify(sv.picks));
check('对话框默认名 = 当前文件名', sv.picks[0] === '世界基底（自动）.json', JSON.stringify(sv.picks));
check('内容已写入', sv.writes === 1, JSON.stringify(sv));
check('状态栏变成「保存即覆盖」', sv.bind.includes('保存即覆盖'), sv.bind);
check('文件名跟着对话框里选的走', sv.file === '世界基底（自动）.json', sv.file);

// 改点东西 → 第二次保存：不应再弹框，直接覆盖
await page.fill('#fTitle', '第二次保存');
await page.fill('#fBody', '覆盖测试内容');
await page.click('.pbtn.p');
await page.waitForTimeout(150);
await page.click('[data-op="save"]');
await page.waitForTimeout(250);
sv = await page.evaluate(() => ({ picks: window.__picks.length, writes: window.__writes.length }));
check('★ 第二次「保存」不再弹对话框（不再产生 (1)(2) 副本）', sv.picks === 1, JSON.stringify(sv));
check('★ 第二次确实又写了一次（就地覆盖）', sv.writes === 2, JSON.stringify(sv));
check('写入的是最新内容', (await page.evaluate(() => window.__writes[window.__writes.length - 1])).includes('第二次保存'));

// 「另存为」→ 一定重新弹框（**不再先弹 prompt**：原生模态会吃掉手势，picker 必失败）
await page.click('[data-op="saveas"]');
await page.waitForTimeout(250);
sv = await page.evaluate(() => ({ picks: window.__picks.slice(), writes: window.__writes.length, promptN: window.__promptN }));
check('「另存为」一定重新弹对话框', sv.picks.length === 2, JSON.stringify(sv.picks));
check('★ 「另存为」不再先弹 prompt（先弹就必然 SecurityError）', sv.promptN === 0, String(sv.promptN));
check('「另存为」把当前文件名作为对话框默认名（改名在系统对话框里做）',
      sv.picks[1] === '世界基底（自动）.json', JSON.stringify(sv.picks));

// 「重命名」→ 只改名；已绑定则解除绑定（这里用桩把 prompt 换成另一个名字）
await page.evaluate(() => { window.prompt = () => '雾港世界'; });
await page.click('[data-op="rename"]');
await page.waitForTimeout(200);
sv = await page.evaluate(() => ({
  file: document.getElementById('fileLabel').textContent,
  bind: document.getElementById('bindLabel').textContent,
  banner: document.getElementById('banner').textContent,
}));
check('「重命名」改掉了文件名', sv.file === '雾港世界.json', sv.file);
check('改名后如实说明「下次保存会再问一次位置」', sv.banner.includes('改名'), sv.banner.slice(0, 60));
check('改名后解除绑定（状态栏回到「首次保存选位置」）', sv.bind.includes('首次保存选位置'), sv.bind);
await page.click('[data-op="save"]');
await page.waitForTimeout(250);
sv = await page.evaluate(() => ({ picks: window.__picks.slice() }));
check('改名后再保存：按新名字重新弹一次对话框', sv.picks.length === 3 && sv.picks[2] === '雾港世界.json', JSON.stringify(sv.picks));

console.log('\n=== 7b. 兜底路径：浏览器没有保存 API / 对话框弹不出来 ===');
// 重新载入（句柄只活在页面里，刷新后自然没了）→ 恢复草稿 → 回到"未绑定"状态
await page.reload({ waitUntil: 'load' });
await page.waitForTimeout(200);
await page.click('[data-op="__restore"]');
await page.waitForTimeout(250);
check('刷新后回到「未绑定」状态（句柄不跨刷新）',
      (await page.$eval('#bindLabel', (e) => e.textContent)).includes('首次保存选位置'),
      await page.$eval('#bindLabel', (e) => e.textContent));
const curName = await page.$eval('#fileLabel', (e) => e.textContent);

// (a) 没有 API（Firefox / Safari）→ 走下载，并明说不会覆盖
await page.evaluate(() => {
  window.showSaveFilePicker = undefined;
  window.__dl = [];
  HTMLAnchorElement.prototype.click = function () { if (this.download) window.__dl.push(this.download); };
  markDirty(dirty);          // 现实中 API 可用性不会中途变；这里手动刷一次状态栏文案
});
check('无 API 时状态栏直说「保存将下载副本」',
      (await page.$eval('#bindLabel', (e) => e.textContent)).includes('下载副本'),
      await page.$eval('#bindLabel', (e) => e.textContent));
await page.click('[data-op="save"]');
await page.waitForTimeout(200);
let dl = await page.evaluate(() => window.__dl.slice());
check('退回「下载」', dl.length === 1, JSON.stringify(dl));
check('下载用的是当前文件名', dl[0] === curName, JSON.stringify(dl) + ' vs ' + curName);
check('明确告知浏览器不会覆盖、会生成副本',
      (await page.$eval('#banner', (e) => e.textContent)).includes('不会覆盖'),
      (await page.$eval('#banner', (e) => e.textContent)).slice(0, 60));

// (b) 有 API 但弹不出来 / 用户取消 → 给一条能自己走通的出路
await page.evaluate(() => {
  window.showSaveFilePicker = async () => { throw new DOMException('nope', 'AbortError'); };
});
await page.click('[data-op="save"]');
await page.waitForTimeout(200);
check('取消/弹不出时给出可恢复提示',
      (await page.$eval('#banner', (e) => e.textContent)).includes('保存已取消'),
      (await page.$eval('#banner', (e) => e.textContent)).slice(0, 60));
check('提示里带「改用下载保存」按钮', await page.$('[data-op="savedownload"]') !== null);
await page.click('[data-op="savedownload"]');
await page.waitForTimeout(200);
check('点它真的能退回下载', (await page.evaluate(() => window.__dl.length)) === 2, '');

// (c) ★ picker 抛 SecurityError（环境用不了）→ 必须**当场真的下载**，不能只显示一句话
await page.evaluate(() => {
  window.__dl = [];
  window.showSaveFilePicker = async () => { throw new DOMException('Must be handling a user gesture to show a file picker.', 'SecurityError'); };
});
await page.click('[data-op="save"]');
await page.waitForTimeout(250);
check('★ 对话框打不开时**真的**触发了下载（不是只嘴上说"已改用下载"）',
      (await page.evaluate(() => window.__dl.length)) === 1, JSON.stringify(await page.evaluate(() => window.__dl)));
check('横幅如实说明"打不开系统保存对话框"',
      (await page.$eval('#banner', (e) => e.textContent)).includes('打不开系统保存对话框'),
      (await page.$eval('#banner', (e) => e.textContent)).slice(0, 80));
check('这一路都没有抛异常', (await pageErrs()).length === 0, (await pageErrs()).slice(0, 2).join(' | '));

console.log('\n=== 7d. 反证：上面那个桩确实抓得住「prompt 之后再调 picker」这个错 ===');
{
  // 7b 里 reload 过页面，桩被冲掉了 → 这里重新装一套（与第 7 节同一套规则）
  await page.evaluate(() => {
    window.__promptN = 0;
    const realPrompt = window.prompt;
    window.prompt = function (...a) { window.__promptN++; return realPrompt.apply(window, a); };
    document.addEventListener('click', () => { window.__promptN = 0; }, true);   // 新的一次点击 = 新手势
    window.showSaveFilePicker = async () => {
      if (window.__promptN > 0) {
        throw new DOMException('Must be handling a user gesture to show a file picker.', 'SecurityError');
      }
      return { kind: 'file', name: 'tmp.json', createWritable: async () => ({ write: async () => {}, close: async () => {} }) };
    };
  });
  const r = await page.evaluate(async () => {
    const out = {};
    // A：先弹原生模态再调 picker —— 这正是旧 doSaveAs 的写法，应当失败
    await new Promise((res) => {
      document.body.addEventListener('click', async () => {
        window.prompt('随便问一句');
        try { await window.showSaveFilePicker({ suggestedName: 'a.json' }); out.afterPrompt = 'ok'; }
        catch (e) { out.afterPrompt = e.name; }
        res();
      }, { once: true });
      document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    // B：不弹模态，直接调 —— 应当成功（说明失败不是别的原因）
    await new Promise((res) => {
      document.body.addEventListener('click', async () => {
        try { await window.showSaveFilePicker({ suggestedName: 'b.json' }); out.direct = 'ok'; }
        catch (e) { out.direct = e.name; }
        res();
      }, { once: true });
      document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    return out;
  });
  check('反证成立：prompt 之后再调 picker 会 SecurityError（旧写法必错、测试抓得到）',
        r.afterPrompt === 'SecurityError', JSON.stringify(r));
  check('对照：不弹模态直接调就成功（说明失败不是别的原因）', r.direct === 'ok', JSON.stringify(r));
}

console.log('\n=== 8. 名词库 / [[ ]] 已移除；关系类型库可用（v1.13）===');
{
  check('工具栏没有「名词库」「转为引用」',
        (await page.$('[data-op="nouns"]')) === null && (await page.$('[data-op="refscan"]')) === null);

  await page.click('[data-op="import"]');
  await page.waitForTimeout(80);
  await page.fill('#pasteArea', JSON.stringify({ 版本: 1, 名词: ['荣耀协会'], 分类: [
    { 名称: '人物', 条目: [{ 标题: '灰塔', 内容: '[[荣耀协会]]的会长，[[幽灵词]]的朋友' }] },
    { 名称: '势力组织', 条目: [{ 标题: '荣耀协会', 内容: '把持码头' }] },
  ] }));
  await page.click('[data-op="mok"]');
  await page.waitForTimeout(250);

  const rawR = await page.$eval('#rawpre', (e) => e.textContent);
  check('★★ 读取时 [[X]] 剥成纯文字（内容不丢）',
        rawR.includes('灰塔：荣耀协会的会长，幽灵词的朋友') && !rawR.includes('[['), rawR.slice(0, 160));
  check('★★ 数据里不再有 nouns 字段', await page.evaluate(() => typeof base.nouns) === 'undefined');
  check('★ 导出里没有「名词」字段',
        !(await page.evaluate(() => exportText())).includes('"名词"'));
  check('★ 列表里不再渲染引用高亮小片', (await page.$$('.xref')).length === 0);

  // —— 关系类型库 ——
  await page.evaluate(() => openRelModal());
  await page.waitForTimeout(120);
  await page.click('[data-op="reltypes"]');
  await page.waitForTimeout(150);
  check('★★ 类型库入口能打开，内置 14 类',
        /14 类/.test(await page.$eval('#mtitle', (e) => e.textContent)),
        await page.$eval('#mtitle', (e) => e.textContent));
  const libText = await page.$eval('#mbody', (e) => e.textContent);
  check('★ 三个分组都在（亲属 / 社会 / 组织）',
        ['亲属', '社会', '组织'].every((x) => libText.includes(x)), libText.slice(0, 80));
  check('★ 精简生效：旧的细分类型不再出现',
        !libText.includes('舅父') && !libText.includes('岳父') && !libText.includes('军官'));

  await page.click('[data-op="rtadd"]');
  await page.waitForTimeout(100);
  await page.fill('#rtGroup', '门派');
  await page.fill('#rtA', '师兄');
  await page.fill('#rtB', '师弟');
  await page.click('[data-op="rtsave"]');
  await page.waitForTimeout(150);
  check('★★ 自建类型出现在库里',
        (await page.$eval('#mbody', (e) => e.textContent)).includes('师兄→师弟'),
        (await page.$eval('#mbody', (e) => e.textContent)).slice(-120));

  await page.click('[data-op="reltypeback"]');
  await page.waitForTimeout(100);
  await page.click('[data-op="relnew"]');
  await page.waitForTimeout(120);
  check('★★ 编辑页是「关系分类 + 关系类型」两个下拉',
        !!(await page.$('#rGroup')) && !!(await page.$('#rType')));
  await page.selectOption('#rGroup', '门派');
  await page.waitForTimeout(120);
  const typeOpts = await page.$$eval('#rType option', (els) => els.map((e) => e.value));
  check('★★ 选了分类后，类型下拉只列该组（含刚加的师兄）',
        typeOpts.includes('师兄/师弟') && !typeOpts.includes('老师/学生'), JSON.stringify(typeOpts));
  await page.selectOption('#rType', '师兄/师弟');
  await page.waitForTimeout(120);
  const preview = await page.$eval('#mbody', (e) => e.textContent);
  check('★ 选完类型 → 两句称谓自动生成',
        preview.includes('师兄') && preview.includes('师弟'), preview.slice(0, 160));

  await page.click('[data-op="reltypes"]');
  await page.waitForTimeout(120);
  await page.click('[data-id="仇人|仇人"]');
  await page.waitForTimeout(120);
  check('★ 隐藏内置项后从库里消失',
        !(await page.$eval('#mbody', (e) => e.textContent)).includes('仇人'));
  await page.click('[data-op="rtreset"]');
  await page.waitForTimeout(120);
  const after = await page.$eval('#mbody', (e) => e.textContent);
  check('★★ 「恢复内置」放回来，自建的仍保留',
        after.includes('仇人') && after.includes('师兄→师弟'), after.slice(0, 120));
  await page.click('[data-op="reltypeback"]');     // 类型库页没有「关闭」：先回编辑页
  await page.waitForTimeout(100);
  await page.click('[data-op="relback"]');         // 再回关系列表
  await page.waitForTimeout(100);
  await page.click('[data-op="mclose"]');
  await page.waitForTimeout(80);
}

console.log('\n=== 8d. 转义审计：用户写进字段的 HTML 不会被当成标签执行 ===');
{
  // 载荷同时覆盖两种注入面：① 文本节点里塞标签 ② 用引号从属性里逃逸出去
  const PAY = '"><img src=x onerror="window.__xss=1"><script>window.__xss=2</script>';
  await page.evaluate(() => { window.__xss = 0; });
  await page.click('[data-op="import"]');
  await page.waitForTimeout(80);
  await page.fill('#pasteArea', JSON.stringify({ 版本: 1, 分类: [
    { 名称: PAY, 条目: [{ 标题: PAY, 内容: PAY }] },
  ] }));
  await page.click('[data-op="mok"]');
  await page.waitForTimeout(300);

  const audit = async () => page.evaluate(() => ({
    imgs: document.querySelectorAll('img').length,
    scripts: document.querySelectorAll('script[src], body > script:not([data-app])').length,
    xss: window.__xss || 0,
  }));

  let a = await audit();
  check('★ 导入后：载荷没被解析成标签、也没执行（img / script / onerror 全为 0）',
        a.imgs === 0 && a.xss === 0, JSON.stringify(a));
  check('载荷以纯文本原样可见（是转义，不是被吞掉）',
        (await page.$eval('#rawpre', (e) => e.textContent)).includes('<img src=x'),
        (await page.$eval('#rawpre', (e) => e.textContent)).slice(0, 120));

  // v1.13：名词库 / 插入引用 / 转为引用三个弹层已删除，不再有对应的注入面。

  // 表单回填：标题走 value="..." 属性，正文走 textarea 文本
  await page.click('.items .item .mini[data-op="edititem"]');
  await page.waitForTimeout(150);
  check('编辑表单回填：标题/正文原样取回，未破坏属性', 
        (await page.$eval('#fTitle', (e) => e.value)) === PAY
        && (await page.$eval('#fBody', (e) => e.value)) === PAY,
        JSON.stringify({ t: await page.$eval('#fTitle', (e) => e.value) }));
  a = await audit();
  check('表单回填后依然无标签注入', a.imgs === 0 && a.xss === 0, JSON.stringify(a));
  await page.click('[data-op="canceledit"]');
  await page.waitForTimeout(80);

  // 清干净，别把载荷留给后面的用例
  await page.click('[data-op="import"]');
  await page.waitForTimeout(80);
  await page.fill('#pasteArea', JSON.stringify({ 版本: 1, 分类: [{ 名称: '人物', 条目: [] }] }));
  await page.click('[data-op="mok"]');
  await page.waitForTimeout(200);
}

console.log('\n=== 8f. 条目「停用」开关（桌面端）===');
{
  await page.click('[data-op="import"]');
  await page.waitForTimeout(80);
  await page.fill('#pasteArea', JSON.stringify({ 版本: 1, 分类: [
    { 名称: '人物', 条目: [{ 标题: '灰塔', 内容: '会长' }, { 标题: '路人', 内容: '不说话' }] },
  ] }));
  await page.click('[data-op="mok"]');
  await page.waitForTimeout(250);

  const raw0 = await page.$eval('#rawpre', (e) => e.textContent);
  check('停用前：两条都在注入原文里', raw0.includes('灰塔：会长') && raw0.includes('路人：不说话'), raw0.slice(0, 80));

  const tgl = await page.$('.items .item:nth-child(2) .mini[data-op="itemtoggle"]');
  check('条目行有「开 / 关」开关，默认是「开」', !!tgl && (await tgl.textContent()).trim() === '开');
  await page.click('.items .item:nth-child(2) .mini[data-op="itemtoggle"]');
  await page.waitForTimeout(200);

  const raw1 = await page.$eval('#rawpre', (e) => e.textContent);
  check('★ 停用后「查看注入原文」里不再有这一条',
        !raw1.includes('路人') && !raw1.includes('不说话'), raw1.slice(0, 80));
  check('启用那条照常注入', raw1.includes('灰塔：会长'));
  check('被停用的条目在列表里**仍然可见**（没被删），并且视觉弱化 + 标注',
        (await page.$$('.items .item.off')).length === 1
        && (await page.$$('.items .item .offbadge')).length === 1,
        'off=' + (await page.$$('.items .item.off')).length);
  check('分类表头标出停用条数',
        (await page.$eval('#colbody .hd .bd', (e) => e.textContent)).includes('1 停用'),
        await page.$eval('#colbody .hd .bd', (e) => e.textContent));
  check('开关变成「关」', (await page.$eval('.items .item:nth-child(2) .mini[data-op="itemtoggle"]', (e) => e.textContent)).trim() === '关');
  check('横幅说明了"内容仍保留、随时点开恢复"',
        (await page.$eval('#banner', (e) => e.textContent)).includes('仍然保留')
        || (await page.$eval('#banner', (e) => e.textContent)).includes('仍保留'),
        await page.$eval('#banner', (e) => e.textContent));

  await page.click('.items .item:nth-child(2) .mini[data-op="itemtoggle"]');
  await page.waitForTimeout(200);
  check('★ 再点一下 → 恢复注入，且 off 样式与标注都消失',
        (await page.$eval('#rawpre', (e) => e.textContent)).includes('路人：不说话')
        && (await page.$$('.items .item.off')).length === 0);
}

await page.screenshot({ path: path.join(PREVIEW, 'editor.png'), fullPage: false });
console.log('\n  （已截图 _preview/editor.png）');
{
  const all = await pageErrs();
  check('收尾仍无 JS 报错', all.length === 0, all.slice(0, 3).join(' | '));
}

await browser.close();
console.log('\n----------------------------------------');
console.log(`结果：${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
