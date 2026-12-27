/* ============================================================
 * 世界基底（自动） · 「整体覆盖前快照」回归（v4.0.x 测试迁移）
 * ------------------------------------------------------------
 * 为什么单独一支：「导入并替换」会把 sjda_base 整个换掉 —— 这是数据安全功能。
 *   ① 覆盖前真的存了、存的是覆盖前的内容；
 *   ② 「最近删除 → 换回」真的整体换回，且换回本身也会留快照（还能再换回去）；
 *   ③ 空设定不占快照额度（也不会在文案里假承诺）。
 * 跑法： node _test/test-snapshot.mjs
 * ============================================================ */
import { meta, P, click, fire, itemOf, openCur, closeP, makeChecker } from './_v2ui.mjs';
import { v2Seed } from './_fixtures.mjs';

const { check, done } = makeChecker();
const trashOf = () => { try { return (JSON.parse(meta.sjda_trash || '{}').list || []); } catch (e) { return []; } };
const portJson = JSON.stringify({
  版本: 2,
  分类: [{ 名称: '器物', 条目: [{ 标题: '青锋剑', 字段: { '介绍': '一柄剑' }, 触发词: ['青锋剑'] }] }],
  关系: [],
});

console.log('\n=== 1. 导入并替换：先存快照，再换掉 ===');
meta.sjda_base = v2Seed([{ name: '世界规则', items: [{ id: 'w1', title: '宵禁', fields: { '适用范围': '全城', '规则内容': '入夜后不得上街。' } }] }]);
delete meta.sjda_trash;
fire('G');
openCur();
click(P().querySelector('[data-sjda-import]'));
{
  const sh = P().querySelector('.sjda-sheet');
  sh.querySelector('[data-sjda-importtext]').value = portJson;
  click(sh.querySelector('[data-sjda-sheetok]'));
}
check('替换生效：青锋剑 进来了、宵禁 没了', !!itemOf('器物', '青锋剑') && !itemOf('世界规则', '宵禁'));
{
  const snap = trashOf().find((x) => x && x.kind === 'all');
  check('覆盖前存了整体快照（内容 = 旧设定 宵禁）',
    !!snap && (snap.base.cats || []).some((c) => (c.items || []).some((it) => it.title === '宵禁')),
    JSON.stringify(trashOf().map((x) => x.kind)));
}
closeP();

console.log('\n=== 2. 最近删除 → 换回（整体恢复，且可再换回） ===');
openCur();
click(P().querySelector('[data-sjda-settings]'));
click(P().querySelector('[data-sjda-trash]'));
{
  const sh = P().querySelector('.sjda-sheet');
  const row = Array.from(sh.querySelectorAll('.sjda-trashrow')).find((r) => /导入替换前的设定/.test(r.textContent));
  check('回收站列出「导入替换前的设定」并可换回', !!row && !!row.querySelector('[data-sjda-restoretrash]'), sh.textContent.slice(0, 160));
  click(row.querySelector('[data-sjda-restoretrash]'));
}
check('换回后：宵禁 回来、青锋剑 消失', !!itemOf('世界规则', '宵禁') && !itemOf('器物', '青锋剑'));
check('换回前也留了快照（还能再换回去）',
  trashOf().some((x) => x && x.kind === 'all' && (x.base.cats || []).some((c) => (c.items || []).some((it) => it.title === '青锋剑'))),
  JSON.stringify(trashOf().map((x) => x.kind)));
closeP();

console.log('\n=== 3. 空设定导入替换不占快照额度 ===');
meta.sjda_base = v2Seed([]);
delete meta.sjda_trash;
fire('G');
openCur();
click(P().querySelector('[data-sjda-import]'));
{
  const sh = P().querySelector('.sjda-sheet');
  sh.querySelector('[data-sjda-importtext]').value = portJson;
  click(sh.querySelector('[data-sjda-sheetok]'));
}
check('空设定替换：不存快照（回收站为空）', trashOf().length === 0, JSON.stringify(trashOf().map((x) => x.kind)));
check('空设定替换本身照常生效（青锋剑 在）', !!itemOf('器物', '青锋剑'));
closeP();

done();
