/* ============================================================
 * 世界基底（自动） · 搜索回归（v4.0.x 测试迁移）
 * ------------------------------------------------------------
 * 两条硬要求保留：
 *   ① **打字不失焦**：输入时只重绘 body，搜索框节点原地不动（同一节点引用）；
 *   ② **命中要说得清**：标题 / 字段内容 / 触发词 / 分类名 四路命中；结果带分类路径
 *      （地理带祖先链：地理环境 › 中国 › 北京）。
 * 跑法： node _test/test-search.mjs
 * ============================================================ */
import { meta, P, click, fire, setInput, openCur, closeP, makeChecker } from './_v2ui.mjs';
import { v2Seed, roleSpec, geoSpec } from './_fixtures.mjs';

const { check, done } = makeChecker();

meta.sjda_base = v2Seed([
  { name: '地理环境', items: [
    geoSpec('中国', { '介绍': '东方大国' }, { id: 'g1', trigger: ['华夏'] }),
    geoSpec('北京', { '介绍': '有座紫禁城' }, { id: 'g2', parent: 'g1', trigger: ['燕京'] }),
  ] },
  { name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1', trigger: ['林知夏'] })] },
  { name: '器物', items: [{ id: 'k1', title: '青锋剑', fields: { '介绍': '剑身泛青' } }] },
]);
fire('G');
openCur();
const inputEl = P().querySelector('[data-sjda-search]');
check('搜索框存在', !!inputEl);

setInput(inputEl, '紫禁城');
check('★ 打字不失焦：输入后搜索框还是同一个节点', P().querySelector('[data-sjda-search]') === inputEl);
{
  const box = P().querySelector('.sjda-srows');
  check('字段内容命中 → 北京 出现在结果里', !!box && /北京/.test(box.textContent), box && box.textContent.slice(0, 150));
  check('结果显示地理路径（地理环境 › 中国 › 北京）', /地理环境 › 中国 › 北京/.test(P().querySelector('.sjda-srow .sjda-scat').textContent), P().querySelector('.sjda-srow .sjda-scat') && P().querySelector('.sjda-srow .sjda-scat').textContent);
}

setInput(inputEl, '林知夏');
check('标题命中 → 结果显示「角色 › 人物」路径', /角色 › 人物/.test(P().querySelector('.sjda-srow .sjda-scat').textContent));

setInput(inputEl, '燕京');
check('触发词命中 → 命中原因标注「触发词命中」', /触发词命中/.test(P().querySelector('.sjda-srows').textContent), P().querySelector('.sjda-srows').textContent.slice(0, 150));

setInput(inputEl, '器物');
check('分类名命中 → 列出器物类条目（青锋剑）', /青锋剑/.test(P().querySelector('.sjda-srows').textContent));

setInput(inputEl, '不存在的词xyz');
check('无结果 → 给出「没有匹配」说明而不是空白', /没有匹配/.test(P().textContent));

{
  const clr = P().querySelector('.sjda-search [data-sjda-searchclear]') || P().querySelector('[data-sjda-searchclear]');
  if (clr) click(clr);
  check('清除搜索 → 回到分类总览（不再显示搜索结果）', !P().querySelector('.sjda-srows'));
}
closeP();
done();
