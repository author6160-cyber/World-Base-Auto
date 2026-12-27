/* ============================================================
 * 世界基底（自动） · 「条目模板」回归（v4.0.x 测试迁移）
 * ------------------------------------------------------------
 * v2 的条目模板 = 若干条目的片段（只合并、不覆盖；同名跳过并报数）。
 * 覆盖：
 *   ① 模板浮层列出条目模板（新格式有「导入…」；旧格式标「旧格式 · 不可修改」且不可导入）；
 *   ② 打开导入浮层默认全选、显示条数；
 *   ③ 应用后：新条目并入；同名条目跳过、绝不改动现有内容。
 * 跑法： node _test/test-item-template.mjs
 * ============================================================ */
import { meta, storeMap, P, click, fire, openCur, closeP, itemOf, catOf, toastLog, makeChecker } from './_v2ui.mjs';
import { v2Seed, orgSpec } from './_fixtures.mjs';

const { check, done } = makeChecker();

/* 条目模板库（ST 全局存储）：一套新格式 + 一套旧格式（只读） */
storeMap.clear();
const tplBase = JSON.parse(v2Seed([
  { name: '势力组织', items: [
    orgSpec('青龙会', '宗门帮派', { '介绍': '模板版介绍' }, { id: 'to1' }),
    orgSpec('白鹤楼', '宗门帮派', { '介绍': '新势力' }, { id: 'to2' }),
  ] },
]));
storeMap.set('sjda_itemtpls', JSON.stringify({ v: 1, list: [
  { name: '势力片段', base: tplBase, updatedAt: '2026-12-27 10:00' },
  { name: '旧片段', base: { v: 1, cats: [] }, updatedAt: '2026-12-01 10:00' },
] }));

meta.sjda_base = v2Seed([
  { name: '势力组织', items: [orgSpec('青龙会', '宗门帮派', { '介绍': '本地介绍' }, { id: 'o1' })] },
]);
fire('G');
openCur();
click(P().querySelector('[data-sjda-tpl]'));
const sh = P().querySelector('.sjda-sheet');
check('模板浮层：有「条目模板」分组', /条目模板/.test(sh.textContent), sh.textContent.slice(0, 160));
check('条目模板行有「导入…」按钮（势力片段）', !!sh.querySelector('[data-sjda-itpluse="势力片段"]'));
check('旧格式条目模板：标「旧格式 · 不可修改」且没有导入按钮',
  /旧格式 · 不可修改/.test(sh.textContent) && !sh.querySelector('[data-sjda-itpluse="旧片段"]'), sh.textContent.slice(-260));

click(sh.querySelector('[data-sjda-itpluse="势力片段"]'));
const use = P().querySelector('.sjda-sheet');
check('导入浮层默认全选 2 条并显示已选计数',
  use.querySelectorAll('[data-sjda-itplpick]:checked').length === 2 && /已选 2 条/.test(use.textContent), use.textContent.slice(0, 200));

toastLog.length = 0;
click(use.querySelector('[data-sjda-itplapply="势力片段"]'));
check('应用后：白鹤楼 并入设定', !!itemOf('势力组织', '白鹤楼'), JSON.stringify((catOf('势力组织').items || []).map((x) => x.title)));
check('同名青龙会不覆盖（本地介绍保留）', itemOf('势力组织', '青龙会').fields['介绍'] === '本地介绍', JSON.stringify(itemOf('势力组织', '青龙会')));
check('有导入反馈（toast）', toastLog.some((t) => /导入|并入|条/.test(String(t[1]))), JSON.stringify(toastLog));

closeP();
done();
