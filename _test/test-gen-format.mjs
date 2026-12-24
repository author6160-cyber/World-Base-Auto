/* ============================================================
 * 生成器格式契约测试
 * ------------------------------------------------------------
 * 守的是「AI 产出的 JSON → 桌面编辑器 → 再导出」这一整条往返：
 *   ① 样例能被真正导入（不是解析通过就算，要走 importCommit 落库）
 *   ② 关系按「分类+标题」回填成 id，导出时还能还原成名字
 *   ③ 心气跟得上（导入并替换 / 合并进来 两条路都要）
 *   ④ 往返幂等：导出 → 再解析 → 再导出，逐字相同
 *
 * 为什么单独一支：生成器每改一次字段，坏的都是这条链，而它坏起来是**静默**的
 * （导入成功、少了几条关系/心气），不测就只能靠人眼看。
 *
 * 跑法： node _test/test-gen-format.mjs
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HTML = path.join(__dirname, '..', '桌面编辑器.html');
const SAMPLE = path.join(__dirname, '..', '_docs', '样例-东北纺织厂1998.json');

let JSDOM = null;
const cands = [];
try {
  const ws = path.resolve(path.dirname(process.execPath), '..', '..', 'workspace', 'node_modules');
  cands.push(pathToFileURL(path.join(ws, 'jsdom', 'lib', 'api.js')).href);
} catch (e) { /* 推不出来就裸包名 */ }
cands.push('jsdom');
for (const u of cands) { try { ({ JSDOM } = await import(u)); break; } catch (e) {} }
if (!JSDOM) { console.log('SKIP: 未安装 jsdom。'); process.exit(0); }

let pass = 0, fail = 0;
const check = (name, ok, info) => {
  if (ok) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (info ? '  >> ' + String(info).slice(0, 300) : '')); }
};

const html = fs.readFileSync(HTML, 'utf8');
const sampleText = fs.readFileSync(SAMPLE, 'utf8');
const sample = JSON.parse(sampleText);

const dom = new JSDOM(html, {
  runScripts: 'dangerously',
  url: 'http://localhost/desktop-editor.html',
  pretendToBeVisual: true,
});
const w = dom.window;
const errs = [];
w.addEventListener('error', (e) => errs.push(String(e.error || e.message)));
await new Promise((r) => setTimeout(r, 400));
w.confirm = () => true;

console.log('\n=== 0. 页面能起来 ===');
check('★ 启动无 JS 错误', errs.length === 0, errs.join(' | '));

/* importCommit 要读 #pasteArea —— 那是 openImportModal 动态插进 mbody 的，
 * 所以先开弹层、再塞文本，与用户真点「导入并替换」走同一条路。 */
function doImport(text, merge) {
  w.openImportModal();
  w.document.querySelector('#pasteArea').value = text;
  w.importCommit(!!merge);
}
const exportNow = () => JSON.parse(w.exportText());
const byName = (o, n) => (o.分类 || []).find((c) => c.名称 === n) || { 条目: [] };

console.log('\n=== 1. 导入样例（替换）===');
doImport(sampleText, false);
let out = exportNow();

const wantPeople = (sample.分类.find((c) => c.名称 === '人物') || { 条目: [] }).条目.length;
const wantRules = (sample.分类.find((c) => c.名称 === '世界规则') || { 条目: [] }).条目.length;
check(`★ 人物条目全进来了（${wantPeople} 条）`, byName(out, '人物').条目.length === wantPeople,
  '实际 ' + byName(out, '人物').条目.length);
check(`★ 世界规则全进来了（${wantRules} 条）`, byName(out, '世界规则').条目.length === wantRules);

const rels = byName(out, '人物关系').条目;
check('★ 关系条目数对得上', rels.length === sample.分类.find((c) => c.名称 === '人物关系').条目.length,
  '实际 ' + rels.length);
check('★ 每条关系都回填成了「关系」对象（没退化成普通条目）',
  rels.every((r) => r.关系 && r.关系.甲 && r.关系.乙 && (r.关系.甲称 || r.关系.乙称)),
  JSON.stringify(rels.filter((r) => !r.关系).map((r) => r.标题)));

const rel1 = rels.find((r) => r.标题 && r.标题.indexOf('陈建国') >= 0 && r.标题.indexOf('<user>') >= 0);
check('★ 关系两端名字还原正确（陈建国 ↔ <user>）',
  !!rel1 && rel1.关系.甲 === '陈建国' && rel1.关系.乙 === '<user>',
  JSON.stringify(rel1 && rel1.关系));
check('★ 称谓方向没被交换（甲称=父亲 / 乙称=儿子）',
  !!rel1 && rel1.关系.甲称 === '父亲' && rel1.关系.乙称 === '儿子',
  JSON.stringify(rel1 && rel1.关系));

console.log('\n=== 2. 心气：导入并替换 ===');
check(`★ 心气 ${sample.心气.length} 人全部带入`, out.心气 && out.心气.length === sample.心气.length,
  '实际 ' + (out.心气 ? out.心气.length : 0));
const h1 = (out.心气 || []).find((h) => h.人物 === '赵卫东');
check('★ 心气「可承认」没丢（赵卫东 长期目标）',
  !!h1 && Array.isArray(h1.可承认) && h1.可承认.indexOf('长期目标') >= 0,
  JSON.stringify(h1));
check('★ 心气默认保密（陈建国 无「可承认」）',
  !!(out.心气 || []).find((h) => h.人物 === '陈建国' && h.可承认 == null),
  JSON.stringify((out.心气 || []).find((h) => h.人物 === '陈建国')));

console.log('\n=== 3. 往返幂等 ===');
const once = w.exportText();
doImport(once, false);
const twice = w.exportText();
check('★ 导出 → 再导入 → 再导出，逐字相同', once === twice,
  '长度 ' + once.length + ' vs ' + twice.length);

console.log('\n=== 4. 心气：合并进来（回归 v1.20 修的缺口）===');
/* 先清成一个只有一个人物的底子，再合并一份「新人 + 心气」 */
const baseOnly = JSON.stringify({ 版本: 1, 分类: [
  { 名称: '人物', 条目: [{ 标题: '陆一', 内容: '性别：男\n年龄：40' }] },
] });
doImport(baseOnly, false);
const patch = JSON.stringify({ 版本: 1, 分类: [
  { 名称: '人物', 条目: [{ 标题: '陆二', 内容: '性别：女\n年龄：36' }] },
], 心气: [
  { 人物: '陆二', 人物分类: '人物', 长期目标: ['让人记住她'], 短期目标: ['把账要回来'], 逆鳞: '有人提她前夫' },
] });
doImport(patch, true);
const merged = exportNow();
check('★ 合并后新人进来了', byName(merged, '人物').条目.some((x) => x.标题 === '陆二'),
  JSON.stringify(byName(merged, '人物').条目.map((x) => x.标题)));
check('★ 合并带入了心气（这条以前会静默丢失）',
  !!(merged.心气 || []).find((h) => h.人物 === '陆二'),
  '心气 ' + JSON.stringify(merged.心气));

console.log('\n=== 5. 体检器与样例一致 ===');
/* 样例本身应当 0 错误（有警告是正常的：触发词撞车） */
const { execFileSync } = await import('node:child_process');
let code = 0, stdout = '';
try {
  stdout = execFileSync(process.execPath, [path.join(__dirname, 'check-world.mjs'), SAMPLE], { encoding: 'utf8' });
} catch (e) {
  code = e.status || 1;
  stdout = String(e.stdout || '');
}
check('★ 样例体检 0 错误（退出码 0）', code === 0, stdout.slice(-400));
check('★ 体检报告认得出「关系条目不算常驻」', stdout.indexOf('关系 10') >= 0 || stdout.indexOf('+ 关系') >= 0,
  stdout.split('\n').filter((l) => l.indexOf('分类') >= 0).join(' | '));

console.log('\n=== 6. 人物六维模板 ===');
const DIMS = ['性别', '年龄', '外貌', '性格', '工作', '爱好'];
const samplePeople = (sample.分类.find((c) => c.名称 === '人物') || { 条目: [] }).条目;
check('★ 样例每个都按六维写全', samplePeople.length > 0 && samplePeople.every((p) =>
  DIMS.every((d) => p.内容.split('\n').some((l) => l.startsWith(d + '：') && l.slice(d.length + 1).trim().length > 0))),
  '人数 ' + samplePeople.length);
check('★ 六维顺序固定（性别→年龄→外貌→性格→工作→爱好）', samplePeople.every((p) => {
  const lead = '\n' + p.内容;
  const idx = DIMS.map((d) => lead.indexOf('\n' + d + '：'));
  return idx.every((v, i) => v >= 0 && (i === 0 || v > idx[i - 1]));
}));
/* 反例：体检器必须拦住缺维人物，否则规则只写在文档里、没人执行 */
const os = await import('node:os');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sjda-world-'));
const badFile = path.join(tmpDir, 'bad.json');
fs.writeFileSync(badFile, JSON.stringify({ 版本: 1, 分类: [
  { 名称: '人物', 条目: [{ 标题: '缺维人', 内容: '性别：男\n年龄：30' }] },
] }), 'utf8');
let badCode = 0, badOut = '';
try {
  execFileSync(process.execPath, [path.join(__dirname, 'check-world.mjs'), badFile], { encoding: 'utf8', stdio: 'pipe' });
} catch (e) {
  badCode = e.status || 1;
  badOut = String(e.stdout || '');
}
check('★ 体检器拦住缺六维的人物（退出码 1）',
  badCode === 1 && badOut.indexOf('缺六维字段') >= 0, badOut.slice(-400));
fs.rmSync(tmpDir, { recursive: true, force: true });

console.log('\n' + '─'.repeat(56));
console.log(fail === 0 ? `全部通过：${pass} 项` : `失败 ${fail} 项 / 共 ${pass + fail} 项`);
process.exit(fail === 0 ? 0 : 1);
