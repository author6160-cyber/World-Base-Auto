/* ============================================================
 * 世界基底（自动） · 桌面编辑器回归（离线单文件 HTML · jsdom）
 * 覆盖：旧数据只读展示（设定导出 v1 / 模板备份 v1）、v2 校验（分类/必填/上级/关系）、导出新模板结构（版本 2）
 * 跑法： node _test/test-desktop.mjs
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

function jsdomUrlCandidates() {
  const list = [];
  if (process.env.ST_JSDOM_URL) list.push(process.env.ST_JSDOM_URL);
  try {
    const ws = path.resolve(path.dirname(process.execPath), '..', '..', 'workspace', 'node_modules');
    list.push(pathToFileURL(path.join(ws, 'jsdom', 'lib', 'api.js')).href);
  } catch (e) { /* ignore */ }
  list.push('jsdom');
  return list;
}
let JSDOM;
{
  let lastErr = null;
  for (const c of jsdomUrlCandidates()) {
    if (!c) continue;
    try { ({ JSDOM } = await import(c)); break; } catch (e) { lastErr = e; }
  }
  if (!JSDOM) { console.log('SKIP: 未安装 jsdom（' + (lastErr && lastErr.message) + '）'); process.exit(0); }
}

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const HTML = fs.readFileSync(path.join(ROOT, '桌面编辑器.html'), 'utf8');

let pass = 0, fail = 0;
const check = (n, c, e) => c ? (pass++, console.log('  PASS  ' + n)) : (fail++, console.log('  FAIL  ' + n + (e ? '  >> ' + e : '')));

const dom = new JSDOM(HTML, { runScripts: 'dangerously', url: 'http://localhost/desktop.html' });
const win = dom.window;
const doc = win.document;
const api = win.__wbaDesktop;
check('页面脚本已加载（__wbaDesktop 存在）', !!(api && api.validate && api.renderOld));

console.log('\n=== 1. 旧设定导出（版本 1 便携格式）只读展示 ===');
{
  const oldPortable = {
    版本: 1,
    分类: [
      { 名称: '人物', 条目: [
        { 标题: '林知夏', 内容: '17 岁，学生。', 触发词: ['林知夏'], 粘性: 2, 关系: { 甲: '林知夏', 甲分类: '人物', 乙: '沈砚', 乙分类: '人物', 甲称: '同学', 乙称: '同学' } },
        { 标题: '老陈', 内容: '码头帮的人。', 停用: true },
      ] },
      { 名称: '地理', 条目: [{ 标题: '雾港', 内容: '终年有雾的港口城市。' }] },
    ],
  };
  const r = api.renderOld(oldPortable);
  check('解析成功（2 组 / 3 条 / 1 条旧关系）', r.ok && r.groups === 2 && r.total === 3 && r.rels === 1, JSON.stringify(r));
  doc.getElementById('oldView').innerHTML = doc.getElementById('oldView').innerHTML; // noop 保持
  api.renderOld(oldPortable);
  const view = doc.getElementById('oldView').textContent;
  const rel = doc.getElementById('relView').textContent;
  check('展示标题 / 正文 / 触发词 / 粘性 / 停用', /林知夏/.test(view) && /17 岁，学生。/.test(view) && /触发词：林知夏/.test(view) && /粘性 2/.test(view) && /停用/.test(view), view);
  check('关系清单带两端分类与称谓', /林知夏（人物） ↔ 沈砚（人物）/.test(rel) && /甲称：同学/.test(rel), rel);
}

console.log('\n=== 2. 旧模板备份（版本 1）只读展示 ===');
{
  const backup = {
    格式: '世界基底-自动-模板备份', 版本: 1,
    基础模板: [{ 名称: '云港', 设定: { 版本: 1, 分类: [{ 名称: '世界规则', 条目: [{ 标题: '灵气', 内容: '人人可感。' }] }] } }],
    条目模板: [],
  };
  const r = api.renderOld(backup);
  check('模板备份解析成功（1 组 / 1 条）', r.ok && r.groups === 1 && r.total === 1, JSON.stringify(r));
  check('展示带模板名与分类', /\[基础模板\] 云港 · 世界规则/.test(doc.getElementById('oldView').textContent));
}

console.log('\n=== 3. 新模板校验（v2 规则） ===');
{
  check('初始骨架（8 类空 + 关系[]）校验通过', api.validate(api.SKELETON).ok, JSON.stringify(api.validate(api.SKELETON).errors));
  const okR = api.validate(JSON.stringify(api.SAMPLE));
  check('完整示例校验通过（含地理三级 / 关系 5 条）', okR.ok, JSON.stringify(okR.errors && okR.errors.slice(0, 3)));
  const bad1 = JSON.parse(JSON.stringify(api.SAMPLE)); bad1['分类'][0]['名称'] = '服装';
  const v1 = api.validate(JSON.stringify(bad1, null, 2));
  check('未知分类 → 报错并带行号', !v1.ok && v1.errors.some((x) => /第 \d+ 行/.test(x) && /服装/.test(x) && /8 类/.test(x)), JSON.stringify(v1.errors));
  const bad2 = JSON.parse(JSON.stringify(api.SAMPLE));
  delete bad2['分类'][0]['条目'][0]['字段']['外貌'];
  const v2r = api.validate(JSON.stringify(bad2, null, 2));
  check('缺必填字段 → 报错写明字段', !v2r.ok && v2r.errors.some((x) => /缺必填字段/.test(x) && /外貌/.test(x)), JSON.stringify(v2r.errors));
  const bad3 = JSON.parse(JSON.stringify(api.SAMPLE)); bad3['分类'][2]['条目'][2]['上级'] = '火星';
  const v3 = api.validate(JSON.stringify(bad3, null, 2));
  check('上级路径不存在 → 报错', !v3.ok && v3.errors.some((x) => /上级「火星」不存在/.test(x)), JSON.stringify(v3.errors));
  const bad4 = JSON.parse(JSON.stringify(api.SAMPLE)); bad4['分类'][2]['条目'][0]['上级'] = '中国/北京/海淀区';
  const v4 = api.validate(JSON.stringify(bad4, null, 2));
  check('上级成环 / 自指 → 报错', !v4.ok && v4.errors.some((x) => /成环|不存在/.test(x)), JSON.stringify(v4.errors));
  const bad5 = JSON.parse(JSON.stringify(api.SAMPLE));
  bad5['关系'] = [{ 类型: '常住地址', 角色: '林知夏', 地点: '北京' }, { 类型: '常住地址', 角色: '林知夏', 地点: '中国' }];
  const v5 = api.validate(JSON.stringify(bad5, null, 2));
  check('同一角色两个常住地址 → 报错（每角色 1 个）', !v5.ok && v5.errors.some((x) => /已有「常住地址」/.test(x)), JSON.stringify(v5.errors));
  const bad6 = JSON.parse(JSON.stringify(api.SAMPLE)); bad6['关系'][2] = { 类型: '隶属', 角色: '林知夏', 势力: '青龙会' };
  const v6 = api.validate(JSON.stringify(bad6, null, 2));
  check('隶属缺称谓 → 报错（身份/职位必填）', !v6.ok && v6.errors.some((x) => /缺身份\/职位/.test(x)), JSON.stringify(v6.errors));
  const bad7 = JSON.parse(JSON.stringify(api.SAMPLE)); bad7['关系'].push({ 类型: '归属', 器物: '青锋剑', 角色: '旺财' });
  const v7 = api.validate(JSON.stringify(bad7, null, 2));
  check('关系端点类别不符 → 报错（旺财 是动物不是人物）', !v7.ok && v7.errors.some((x) => /宾语端不能是/.test(x)), JSON.stringify(v7.errors));
  const badJson = '{\n  "分类": [\n    {oops}\n  ]\n}';
  const v8 = api.validate(badJson);
  check('JSON 语法错误 → 报错带行号', !v8.ok && v8.errors.some((x) => /第 \d+ 行/.test(x)), JSON.stringify(v8.errors));
}

console.log('\n=== 4. 页面交互：校验 → 导出新模板 ===');
{
  doc.getElementById('newArea').value = JSON.stringify(api.SAMPLE);
  doc.getElementById('validateBtn').click();
  check('校验通过提示', /校验通过/.test(doc.getElementById('okBox').textContent), doc.getElementById('okBox').textContent);
  check('导出按钮启用', doc.getElementById('exportBtn').disabled === false);
  doc.getElementById('exportBtn').click();
  const outText = doc.getElementById('outArea').value;
  check('导出结果非空', !!outText && doc.getElementById('outWrap').style.display !== 'none');
  const out = JSON.parse(outText);
  check('导出物结构：版本 2 + 基础模板[{名称, 设定:{分类, 关系}}]', out['版本'] === 2 && Array.isArray(out['基础模板']) && out['基础模板'].length === 1
    && typeof out['基础模板'][0]['名称'] === 'string' && out['基础模板'][0]['设定'] && Array.isArray(out['基础模板'][0]['设定']['分类'])
    && Array.isArray(out['基础模板'][0]['设定']['关系']), outText.slice(0, 160));
  check('内层「设定」没有 版本 键（由插件 tplBackupParse 接受）', !('版本' in out['基础模板'][0]['设定']));
  /* 兼容性：把内层设定补上 版本 2 交给 check-world（与插件同规则）→ 0 错误 */
  const inner = Object.assign({ '版本': 2 }, out['基础模板'][0]['设定']);
  const tmp = path.join(os.tmpdir(), 'wba-desktop-export-' + Date.now() + '.json');
  fs.writeFileSync(tmp, JSON.stringify(inner, null, 2));
  let cwOut = '', cwCode = 0;
  try { cwOut = execFileSync(process.execPath, [path.join(ROOT, '_test', 'check-world.mjs'), tmp, '--quiet'], { encoding: 'utf8' }); }
  catch (e) { cwCode = 1; cwOut = String((e && e.stdout) || (e && e.message) || ''); }
  try { fs.unlinkSync(tmp); } catch (e) {}
  check('导出设定通过 check-world 体检（0 错误）', cwCode === 0, cwOut);
}

console.log('\n----------------------------------------');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
