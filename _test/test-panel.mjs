/* ============================================================
 * 世界基底（自动） · 面板综合回归（v4.0.x 测试迁移）
 * ------------------------------------------------------------
 * 原 v1 的 test-panel（2414 行）随旧 UI（自由分类 / 关系浮层 / 想法 / 副 API）报废。
 * 新的面板专项拆成三层：
 *   · test-ui-v2：设定页核心（8 类导航 / 地理树 / 二级分组 / 表单 / 关系块 / 搜索 / 诊断日志）
 *   · test-search / test-hint / test-trash / test-rel-* / test-*-template：各自专项
 *   · 本文件：面板其余页面与总览操作为一体的「综合烟测」——
 *       工具栏 · 条目开关/排序/展开字段 · 设定方向页 · 反馈页 · 导出浮层 · 恢复 8 类 · 主题切换。
 * 跑法： node _test/test-panel.mjs
 * ============================================================ */
import { meta, ctx, P, click, fire, setInput, baseOf, catOf, itemOf, openCur, closeP, openCat, toastLog, injections, makeChecker } from './_v2ui.mjs';
import { v2Seed, roleSpec, orgSpec } from './_fixtures.mjs';

const { check, done } = makeChecker();

/* ---------- 1. 总览 + 工具栏 ---------- */
console.log('\n=== 1. 总览：8 类 + 工具行（模板/导入/导出/恢复 8 类） ===');
meta.sjda_base = v2Seed([
  { name: '角色', items: [roleSpec('林知夏', { '性格': '沉静' }, { id: 'r1' }), roleSpec('沈砚', { '性格': '寡言' }, { id: 'r2' })] },
]);
fire('G');
openCur();
check('总览渲染 8 个分类行', P().querySelectorAll('.sjda-catrow').length === 8);
check('工具行四件套：模板 / 导入 / 导出 / 恢复 8 类',
  !!P().querySelector('[data-sjda-tpl]') && !!P().querySelector('[data-sjda-import]')
  && !!P().querySelector('[data-sjda-export]') && !!P().querySelector('[data-sjda-restorecats]'));
check('空分类显示「空分类」且带计数 0（器物）', (() => {
  const row = Array.from(P().querySelectorAll('.sjda-catrow')).find((c) => c.querySelector('.sjda-cardname').textContent === '器物');
  return !!row && /空分类/.test(row.textContent) && !!row.querySelector('[data-sjda-additem]');
})());
check('有「全部展开/收起」按钮', !!P().querySelector('[data-sjda-toggleall]'));

toastLog.length = 0;
click(P().querySelector('[data-sjda-restorecats]'));
check('点「恢复 8 类」：分类仍是固定 8 类且有提示', (baseOf().cats || []).filter((c) => c.name !== '人物关系').length === 8 && toastLog.length > 0, JSON.stringify(toastLog.slice(-2)));

/* ---------- 2. 条目卡操作：开/关 · 上移/下移 · 展开字段 ---------- */
console.log('\n=== 2. 条目卡：停用开关 / 排序 / 展开看字段 ===');
openCat('角色');
check('展开角色后 2 张条目卡', P().querySelectorAll('.sjda-item').length === 2, String(P().querySelectorAll('.sjda-item').length));

click(P().querySelector('[data-sjda-itemtoggle="r1"]'));
check('点「开」→ 条目停用（on=false）且卡片标「已停用」',
  (() => { const it = itemOf('角色', '林知夏'); return !!it && it.on === false; })()
  && /已停用/.test(Array.from(P().querySelectorAll('.sjda-item')).find((el) => /林知夏/.test(el.textContent)).textContent));
click(P().querySelector('[data-sjda-itemtoggle="r1"]'));
check('再点一次 → 重新启用', itemOf('角色', '林知夏').on !== false);

click(P().querySelector('[data-sjda-itemdown="r1"]'));
check('点「↓」→ 林知夏 下移到 沈砚 之后', (catOf('角色').items || []).filter((x) => !x.player).map((x) => x.title).join(',') === '沈砚,林知夏', JSON.stringify((catOf('角色').items || []).filter((x) => !x.player).map((x) => x.title)));
click(P().querySelector('[data-sjda-itemup="r1"]'));
check('点「↑」→ 回到原位', (catOf('角色').items || []).filter((x) => !x.player).map((x) => x.title).join(',') === '林知夏,沈砚');

click(P().querySelector('[data-sjda-itemexpand="r1"]'));
check('点「⋯/收起」→ 展开全部字段（性别：女 / 性格：沉静）',
  (() => { const card = Array.from(P().querySelectorAll('.sjda-item')).find((el) => /林知夏/.test(el.textContent)); return !!card && !!card.querySelector('.sjda-itemfields') && /性别/.test(card.textContent) && /沉静/.test(card.textContent); })());
closeP();

/* ---------- 3. 设定方向页：新增一条方向 → 保存进 meta 并注入 ---------- */
console.log('\n=== 3. 设定方向页：新增 / 保存 / 列表与注入 ----------');
meta.sjda_base = v2Seed([]);
delete meta.sjda_setgoals;
fire('G');
openCur();
click(P().querySelector('[data-sjda-tab="dirs"]'));
check('设定方向页空态 + 「＋ 新增」按钮', /还没有设定方向/.test(P().querySelector('.sjda-body-wrap').textContent) && !!P().querySelector('[data-sjda-plotnew="dirs"]'));
click(P().querySelector('[data-sjda-plotnew="dirs"]'));
{
  const ta = P().querySelector('[data-sjda-plottext]');
  check('新增表单出现（方向文本输入框 + 保存按钮）', !!ta && !!P().querySelector('[data-sjda-plotsave]'));
  setInput(ta, '城南需要一名外科医生');
  click(P().querySelector('[data-sjda-plotsave]'));
}
{
  const o = JSON.parse(meta.sjda_setgoals || '{"list":[]}');
  const g = (o.list || [])[0];
  check('方向已保存进本聊天元数据（含原文）', !!g && /城南需要一名外科医生/.test(String(g.text || g.target || '')), JSON.stringify(o).slice(0, 200));
}
fire('G');
check('保存后列表显示该方向并计入「跟踪」', (() => { click(P().querySelector('[data-sjda-tab="cur"]')); click(P().querySelector('[data-sjda-tab="dirs"]')); return /城南需要一名外科医生/.test(P().querySelector('.sjda-body-wrap').textContent); })());
check('注入里有 <setting_goal>（有新方向在跟踪）', /<setting_goal>/.test((injections['sjda_base'] || {}).value || ''));
closeP();

/* ---------- 4. 反馈页 ---------- */
console.log('\n=== 4. 反馈页：徽标计数 / 列表 / 忽略 ----------');
meta.sjda_base = v2Seed([]);
meta.sjda_feedback = JSON.stringify({ v: 1, at: 0, runs: 0, items: [
  { id: 'f1', kind: '问', cat: '', title: '人物', problem: '问题A：他到底是谁？', state: 'open', at: 1 },
  { id: 'f2', kind: '挡', cat: '', title: '未生效的记录', raw: '+ 未知分类｜x｜y:z', problem: '原因B：分类固定为 8 类', state: 'open', at: 2 },
] });
fire('G');
openCur();
const fbTab = P().querySelector('[data-sjda-tab="fb"]');
check('反馈 tab 有徽标 2（两条待处理）', /2/.test((fbTab.querySelector('.sjda-tabbadge') || {}).textContent || ''), fbTab.textContent);
click(fbTab);
const fbText = P().querySelector('.sjda-body-wrap').textContent;
check('反馈页列出两条（问题A / 原因B）', /问题A/.test(fbText) && /原因B/.test(fbText), fbText.slice(0, 200));
click(P().querySelector('[data-sjda-fbignore="f1"]'));
{
  const st = (JSON.parse(meta.sjda_feedback).items || []).find((x) => x.id === 'f1');
  const badge = P().querySelector('[data-sjda-tab="fb"] .sjda-tabbadge');
  check('点「忽略」→ f1 置 ignored、徽标变 1', !!st && st.state === 'ignored' && !!badge && /1/.test(badge.textContent), JSON.stringify(st));
}
closeP();

/* ---------- 5. 导出浮层 ---------- */
console.log('\n=== 5. 导出浮层：v2 便携 JSON ===');
meta.sjda_base = v2Seed([{ name: '器物', items: [{ id: 'k1', title: '青锋剑', fields: { '介绍': '一柄剑' }, trigger: ['青锋剑'] }] }]);
fire('G');
openCur();
click(P().querySelector('[data-sjda-export]'));
{
  const sh = P().querySelector('.sjda-sheet');
  const ta = sh && sh.querySelector('[data-sjda-exporttext]');
  let ok = false;
  try { const o = JSON.parse(ta.value); ok = Number(o.版本) === 2 && Array.isArray(o.分类) && JSON.stringify(o).includes('青锋剑'); } catch (e) {}
  check('导出浮层给出版本 2 的便携 JSON（含 青锋剑）', !!sh && !!ta && ok, ta && ta.value.slice(0, 120));
  check('导出浮层有「复制 / 保存为文件」按钮', !!sh.querySelector('[data-sjda-sheetcopy]') && !!sh.querySelector('[data-sjda-sheetsave]'));
  click(sh.querySelector('[data-sjda-sheetclose]'));
}

/* ---------- 6. 主题切换 ---------- */
console.log('\n=== 6. 主题切换不炸 ===');
{
  let threw = false;
  try { click(P().querySelector('[data-sjda-theme]')); } catch (e) { threw = true; }
  check('点主题按钮：面板仍在且未抛错', !threw && !!P());
}
closeP();

done();
