/* ============================================================
 * 世界基底（自动） · 「删条目级联清理关系 + 回收站同组恢复」回归（v4.0.x 测试迁移）
 * ------------------------------------------------------------
 * 语义（v4 固定关系）：
 *   ① 删条目时，引用它的关系边一起删（不留孤儿边）；
 *   ② 连带删掉的关系与条目进回收站同一组（可按组一次恢复）；
 *   ③ 恢复整组：条目 + 关系都回来，关系两端仍指向原条目；
 *   ④ 删除 / 恢复都有可见反馈（toast 或面板重绘）。
 * 跑法： node _test/test-rel-cascade.mjs
 * ============================================================ */
import { meta, P, click, fire, setInput, baseOf, itemOf, relCatOf, openCur, closeP, openCat, pickAttr, toastLog, makeChecker } from './_v2ui.mjs';
import { v2Seed, roleSpec } from './_fixtures.mjs';

const { check, done } = makeChecker();

const trashOf = () => { try { return (JSON.parse(meta.sjda_trash || '{}').list || []); } catch (e) { return []; } };

console.log('\n=== 1. 先建一条关系：器物「青锋剑」属于「林知夏」 ===');
meta.sjda_base = v2Seed([
  { name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1' })] },
  { name: '器物', items: [{ id: 'k1', title: '青锋剑', fields: { '介绍': '一柄剑' } }] },
]);
fire('G');
openCur();
openCat('器物');
click(P().querySelector('[data-sjda-edititem="k1"]'));
click(pickAttr('[data-sjda-reladdk]', 'data-sjda-reladdk', 'owner|'));
{
  const d = P().querySelector('.sjda-sheet');
  d.querySelector('[data-sjda-rl-target]').value = 'r1';
  click(d.querySelector('[data-sjda-rladdok]'));
}
check('关系已建：青锋剑 → 林知夏（own）',
  relCatOf().items.some((x) => x.rel && x.rel.kind === 'own' && x.rel.a === 'k1' && x.rel.b === 'r1'),
  JSON.stringify(relCatOf().items));
closeP();

console.log('\n=== 2. 面板删掉「林知夏」→ 关系级联删除并同组进回收站 ===');
openCur();
openCat('角色');
click(P().querySelector('[data-sjda-edititem="r1"]'));
toastLog.length = 0;
click(P().querySelector('[data-sjda-delitem="r1"]'));
check('条目「林知夏」已删', !itemOf('角色', '林知夏'));
check('引用它的 own 关系边一并被清理（无孤儿边）',
  !relCatOf().items.some((x) => x.rel && (x.rel.a === 'r1' || x.rel.b === 'r1')),
  JSON.stringify(relCatOf().items));
{
  const tr = trashOf();
  const g = tr.filter((x) => x && x.group);
  check('回收站有同组记录（条目 + 关系）', g.length >= 2 && g.every((x) => x.group === g[0].group), JSON.stringify(g.map((x) => [x.kind, x.catName, x.item && x.item.title])));
}
closeP();

console.log('\n=== 3. 设置 → 最近删除：按组恢复 ===');
openCur();
click(P().querySelector('[data-sjda-settings]'));
click(P().querySelector('[data-sjda-trash]'));
const sheet = P().querySelector('.sjda-sheet');
const groupBtn = Array.from(sheet.querySelectorAll('[data-sjda-restoretrash]')).find((b) => /恢复整组/.test(b.textContent));
check('回收站里出现「恢复整组」按钮', !!groupBtn, sheet.textContent.slice(0, 160));
click(groupBtn);
check('整组恢复：林知夏 回来', !!itemOf('角色', '林知夏'));
check('整组恢复：own 关系也回来（青锋剑 → 林知夏）',
  relCatOf().items.some((x) => x.rel && x.rel.kind === 'own' && x.rel.a === 'k1' && x.rel.b === 'r1'),
  JSON.stringify(relCatOf().items));

closeP();
done();
