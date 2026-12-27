/* ============================================================
 * 世界基底（自动） · 「新建条目顺手加关系」回归（v4.0.x 测试迁移）
 * ------------------------------------------------------------
 * 语义（沿用旧 v2.4.1 的结论，换成 v4 的选条目对话框）：
 *   ① 新建条目页的关系区直接给「＋ 添加xx」按钮；
 *   ② 点它先按「添加」同一套校验落盘（拿 id），校验不过不落盘、不弹框；
 *   ③ 落盘后弹「选条目」对话框（只列对应分类），选完加关系；
 *   ④ 回来之后刚填的表单字段还在（保存的是完整字段，不是半成品）。
 * 跑法： node _test/test-rel-inline.mjs
 * ============================================================ */
import { meta, P, click, fire, setInput, catOf, itemOf, relCatOf, openCur, closeP, openCat, pickAttr, makeChecker } from './_v2ui.mjs';
import { v2Seed, roleSpec, orgSpec } from './_fixtures.mjs';

const { check, done } = makeChecker();

console.log('\n=== 新建条目页：直接加关系（先校验落盘拿 id，再选条目） ===');
meta.sjda_base = v2Seed([
  { name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1' })] },
  { name: '势力组织', items: [orgSpec('青龙会', '宗门帮派', {}, { id: 'o1' })] },
]);
fire('G');
openCur();
openCat('角色');
{
  const row = Array.from(P().querySelectorAll('.sjda-catrow')).find((c) => c.querySelector('.sjda-cardname').textContent === '角色');
  click(row.querySelector('[data-sjda-additem]'));
}
check('新建页关系区有「＋ 添加势力」按钮（不再写「保存这一条后再添加」）',
  !/保存这一条后再添加/.test(P().textContent) && !!pickAttr('[data-sjda-reladdk]', 'data-sjda-reladdk', 'affil|'));

click(pickAttr('[data-sjda-reladdk]', 'data-sjda-reladdk', 'affil|'));
check('必填没填就点关系按钮 → 不保存、不弹选条目框',
  (catOf('角色').items || []).filter((x) => !x.player).length === 1 && !P().querySelector('.sjda-sheet'), JSON.stringify((catOf('角色').items || []).map((x) => x.title)));

(() => {
  const q = (s) => P().querySelector(s);
  setInput(q('[data-sjda-f-title]'), '沈砚');
  setInput(q('[data-sjda-f="性别"]'), '男');
  setInput(q('[data-sjda-f="年龄"]'), '18');
  setInput(q('[data-sjda-f="性格"]'), '寡言');
  setInput(q('[data-sjda-f="种族"]'), '人类');
  setInput(q('[data-sjda-f="外貌"]'), '高瘦');
})();
click(pickAttr('[data-sjda-reladdk]', 'data-sjda-reladdk', 'affil|'));
const dlg = P().querySelector('.sjda-sheet');
check('填好必填后点按钮：自动落盘并弹出选条目框（只列势力组织：青龙会）',
  !!dlg && !!dlg.querySelector('[data-sjda-rl-target]')
  && Array.from(dlg.querySelectorAll('[data-sjda-rl-target] option')).map((o) => o.value).join(',') === ',o1',
  dlg && dlg.textContent.slice(0, 120));

dlg.querySelector('[data-sjda-rl-target]').value = 'o1';
setInput(dlg.querySelector('[data-sjda-rl-one]'), '学生');
click(dlg.querySelector('[data-sjda-rladdok]'));

const shen = itemOf('角色', '沈砚');
check('条目落盘且表单里填的字段都在（不丢字）',
  !!shen && shen.fields['性别'] === '男' && shen.fields['性格'] === '寡言' && shen.fields['外貌'] === '高瘦' && shen.fields['种族'] === '人类',
  JSON.stringify(shen && shen.fields));
check('关系同时落库（沈砚 → 青龙会，身份=学生）',
  relCatOf().items.some((x) => x.rel && x.rel.kind === 'affil' && x.rel.a === shen.id && x.rel.b === 'o1' && x.rel.ab === '学生'),
  JSON.stringify(relCatOf().items));
check('加完关系仍停在沈砚的编辑页（不是跳回列表）',
  !!P().querySelector('.sjda-formpage') && /沈砚/.test(P().querySelector('.sjda-detailname').textContent));
check('编辑页关系区回显「青龙会（学生）」', /青龙会（学生）/.test(P().querySelector('.sjda-formpage').textContent));

closeP();
done();
