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
import { meta, storeMap, P, click, fire, openCur, closeP, itemOf, catOf, toastLog, makeChecker, parentWin } from './_v2ui.mjs';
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
  { name: '旧片段', base: { v: 1, cats: [{ id: 'c1', name: '人物', items: [{ id: 'i1', title: '旧人', body: '旧正文。'.repeat(200), trigger: ['旧人'], sticky: 2, on: false }] }] }, updatedAt: '2026-12-01 10:00' },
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

/* ---------- 旧模板导出：直接下载文件 + 浮层可保存 / 复制全文（v4.0.10） ---------- */
console.log('\n=== 旧模板导出：直接触发下载（不是只能复制） ===');
click(P().querySelector('[data-sjda-tpl]'));
{
  const sh2 = P().querySelector('.sjda-sheet');
  const oldExpBtn = sh2.querySelector('[data-sjda-itploldexp="旧片段"]');
  check('旧格式条目模板行有「导出」按钮', !!oldExpBtn);
  const dl = [];
  const origCreate = parentWin.URL.createObjectURL;
  const origRevoke = parentWin.URL.revokeObjectURL;
  const origClick = parentWin.HTMLAnchorElement.prototype.click;
  parentWin.URL.createObjectURL = () => 'blob:test-old-tpl';
  parentWin.URL.revokeObjectURL = () => {};
  parentWin.HTMLAnchorElement.prototype.click = function () { dl.push({ name: String(this.download || '') }); };
  toastLog.length = 0;
  click(oldExpBtn);
  const expSheet = P().querySelector('.sjda-sheet');
  check('点「导出」立即触发下载（.json 文件名带模板名与版本）', dl.length === 1 && /^世界基底-自动-旧模板-旧片段-v1-\d{8}-\d{4}\.json$/.test(dl[0].name), JSON.stringify(dl));
  check('有「已触发下载」提示（toast）', toastLog.some((t) => /已触发下载/.test(String(t[1]))), JSON.stringify(toastLog));
  check('导出浮层有「保存为文件」「复制全文」「关闭」三个按钮（不再只能复制）',
    !!expSheet && !!expSheet.querySelector('[data-sjda-sheetsave]') && !!expSheet.querySelector('[data-sjda-sheetcopy]')
    && /保存为文件/.test(expSheet.querySelector('[data-sjda-sheetsave]').textContent)
    && /复制全文/.test(expSheet.querySelector('[data-sjda-sheetcopy]').textContent), expSheet && expSheet.textContent.slice(0, 200));
  const ta = expSheet.querySelector('[data-sjda-exporttext]');
  let parsed = null;
  try { parsed = JSON.parse(ta.value); } catch (e) { /* ignore */ }
  const bodyFull = '旧正文。'.repeat(200);
  check('导出文本为完整旧版便携 JSON（版本 1，内容 800 字未截断）',
    !!parsed && parsed['版本'] === 1 && parsed['分类'][0]['名称'] === '人物'
    && parsed['分类'][0]['条目'][0]['标题'] === '旧人'
    && parsed['分类'][0]['条目'][0]['内容'] === bodyFull
    && parsed['分类'][0]['条目'][0]['停用'] === true
    && parsed['分类'][0]['条目'][0]['粘性'] === 2, ta.value.slice(0, 160));
  click(expSheet.querySelector('[data-sjda-sheetsave]'));
  check('浮层「保存为文件」也能再次触发下载（同一文件名）', dl.length === 2 && dl[1].name === dl[0].name, JSON.stringify(dl));
  parentWin.URL.createObjectURL = origCreate;
  parentWin.URL.revokeObjectURL = origRevoke;
  parentWin.HTMLAnchorElement.prototype.click = origClick;
}

closeP();
done();
