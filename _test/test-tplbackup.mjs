/* ============================================================
 * 世界基底（自动） · 「模板备份」回归（v4.0.x 测试迁移）
 * ------------------------------------------------------------
 * 两个全局库（基础模板 + 条目模板）整份导出 / 导入：
 *   ① 导出：合法 JSON、版本 2、含两库模板名与内容；
 *   ② 导入（默认跳过同名）：新增备份里多出来的模板，同名的不覆盖；
 *   ③ 导入（覆盖同名 / 替换全部）走同一解析器（本文件测导出文本的往返）。
 * 跑法： node _test/test-tplbackup.mjs
 * ============================================================ */
import { meta, storeMap, P, click, fire, openCur, closeP, makeChecker } from './_v2ui.mjs';
import { v2Seed } from './_fixtures.mjs';

const { check, done } = makeChecker();
const mkBase = (title) => JSON.parse(v2Seed([{ name: '世界规则', items: [{ id: 'w1', title, fields: { '适用范围': '全境', '规则内容': title + '的内容。' } }] }]));

storeMap.clear();
storeMap.set('sjda_templates', JSON.stringify({ v: 2, def: '模板甲', list: [
  { name: '模板甲', base: mkBase('甲的法则'), updatedAt: '2026-12-27 10:00' },
] }));
storeMap.set('sjda_itemtpls', JSON.stringify({ v: 1, list: [
  { name: '片段乙', base: mkBase('乙的法则'), updatedAt: '2026-12-27 10:00' },
] }));

console.log('\n=== 1. 设置 → 模板备份：导出 ===');
meta.sjda_base = v2Seed([]);
fire('G');
openCur();
click(P().querySelector('[data-sjda-settings]'));
click(P().querySelector('[data-sjda-tplbkp]'));
let sh = P().querySelector('.sjda-sheet');
check('模板备份浮层打开：显示当前库统计（基础 1 套 · 条目 1 套）', /基础模板 1/.test(sh.textContent) && /条目模板 1/.test(sh.textContent), sh.textContent.slice(0, 160));
const exp = sh.querySelector('[data-sjda-exporttext]');
let bk = null;
try { bk = JSON.parse(exp.value); } catch (e) { bk = null; }
check('导出文本是合法 JSON：版本 2 + 基础模板 1 + 条目模板 1', !!bk && Number(bk.版本) === 2 && (bk.基础模板 || []).length === 1 && (bk.条目模板 || []).length === 1, exp && exp.value.slice(0, 160));
check('导出文本含两套模板名称与内容', /模板甲/.test(exp.value) && /片段乙/.test(exp.value) && /甲的法则/.test(exp.value));

console.log('\n=== 2. 导入备份（默认跳过同名）：新增库里没有的 ===');
const bkOrig = JSON.parse(exp.value);
const bk2 = JSON.parse(exp.value);
const clone = JSON.parse(JSON.stringify(bk2.基础模板[0]));
clone.名称 = '模板丙';
bk2.基础模板.push(clone);

click(sh.querySelector('[data-sjda-tplbkmode="in"]'));
sh = P().querySelector('.sjda-sheet');
const ta = sh.querySelector('[data-sjda-importtext="tplbkp"]');
check('切到导入视图：有粘贴框与「执行导入」', !!ta && !!sh.querySelector('[data-sjda-tplbkrun]'));
ta.value = JSON.stringify(bk2);
click(sh.querySelector('[data-sjda-tplbkrun]'));
sh = P().querySelector('.sjda-sheet');
{
  const lib = JSON.parse(storeMap.get('sjda_templates'));
  check('导入后：新增 模板丙，原 模板甲 保留（同名跳过）',
    (lib.list || []).some((x) => x.name === '模板丙') && (lib.list || []).some((x) => x.name === '模板甲') && (lib.list || []).length === 2,
    JSON.stringify((lib.list || []).map((x) => x.name)));
  check('浮层给出导入完成提示', /导入完成/.test(sh.textContent), sh.textContent.slice(-200));
}

console.log('\n=== 3. 导入方式：替换全部 → 以备份为准 ===');
click(sh.querySelector('[data-sjda-tplbkmode2="replace"]'));
sh = P().querySelector('.sjda-sheet');
sh.querySelector('[data-sjda-importtext="tplbkp"]').value = JSON.stringify(bkOrig);
click(sh.querySelector('[data-sjda-tplbkrun]'));
{
  const lib = JSON.parse(storeMap.get('sjda_templates'));
  check('替换全部后：模板丙 被清掉，只剩备份里的 模板甲', (lib.list || []).length === 1 && lib.list[0].name === '模板甲', JSON.stringify((lib.list || []).map((x) => x.name)));
}

closeP();
done();
