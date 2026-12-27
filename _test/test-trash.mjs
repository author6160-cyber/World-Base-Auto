/* ============================================================
 * 世界基底（自动） · 回收站（最近删除）回归（v4.0.x 测试迁移）
 * ------------------------------------------------------------
 * 覆盖：空态提示 / 删条目进回收站 / 逐条恢复（放回原位置）/ 清空记录；
 * 地理子树同组恢复见 test-ui-v2 §4、关系级联组恢复见 test-rel-cascade。
 * 跑法： node _test/test-trash.mjs
 * ============================================================ */
import { meta, P, click, fire, itemOf, baseOf, openCur, closeP, openCat, makeChecker } from './_v2ui.mjs';
import { v2Seed, roleSpec } from './_fixtures.mjs';

const { check, done } = makeChecker();
const trashOf = () => { try { return (JSON.parse(meta.sjda_trash || '{}').list || []); } catch (e) { return []; } };

function openTrash() {
  click(P().querySelector('[data-sjda-settings]'));
  click(P().querySelector('[data-sjda-trash]'));
  return P().querySelector('.sjda-sheet');
}

console.log('\n=== 1. 空态 ===');
meta.sjda_base = v2Seed([
  { name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1' })] },
  { name: '世界规则', items: [{ id: 'w1', title: '宵禁', fields: { '适用范围': '全城', '规则内容': '入夜后不得上街。' } }] },
]);
delete meta.sjda_trash;
fire('G');
openCur();
let sh = openTrash();
check('空回收站有说明文字（还没有任何删除记录）', /还没有任何删除记录/.test(sh.textContent), sh.textContent.slice(0, 120));
click(sh.querySelector('[data-sjda-sheetclose]'));
closeP();

console.log('\n=== 2. 删条目 → 回收站有记录 → 恢复 ===');
openCur();
openCat('世界规则');
click(P().querySelector('[data-sjda-edititem="w1"]'));
click(P().querySelector('[data-sjda-delitem="w1"]'));
check('宵禁 已从设定移除', !itemOf('世界规则', '宵禁'));
check('回收站记了 1 条（含条目名与分类）',
  trashOf().length === 1 && trashOf()[0].item && trashOf()[0].item.title === '宵禁' && trashOf()[0].catName === '世界规则',
  JSON.stringify(trashOf().map((x) => [x.catName, x.item && x.item.title])));
closeP();

openCur();
sh = openTrash();
check('最近删除浮层列出 宵禁（带「恢复」按钮）',
  /宵禁/.test(sh.textContent) && !!sh.querySelector('[data-sjda-restoretrash]'), sh.textContent.slice(0, 160));
click(sh.querySelector('[data-sjda-restoretrash]'));
check('恢复：宵禁 回到世界规则（字段原样）',
  !!itemOf('世界规则', '宵禁') && itemOf('世界规则', '宵禁').fields['规则内容'] === '入夜后不得上街。',
  JSON.stringify(itemOf('世界规则', '宵禁')));
check('恢复后回收站条目清空', (trashOf().length || 0) === 0, String(trashOf().length));
click(P().querySelector('.sjda-sheet [data-sjda-sheetclose]'));
closeP();

console.log('\n=== 3. 清空记录 ===');
openCur();
openCat('角色');
click(P().querySelector('[data-sjda-edititem="r1"]'));
click(P().querySelector('[data-sjda-delitem="r1"]'));
check('删除林知夏 → 回收站有记录', trashOf().length >= 1);
closeP();
openCur();
sh = openTrash();
click(sh.querySelector('[data-sjda-cleartrash]'));
check('点「清空记录」→ 回收站清空且浮层重绘为空态',
  trashOf().length === 0 && /还没有任何删除记录/.test(P().querySelector('.sjda-sheet').textContent),
  String(trashOf().length));
void baseOf;
closeP();
done();
