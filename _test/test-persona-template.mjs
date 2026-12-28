/* ============================================================
 * 世界基底（自动） · 「基础模板绑用户 / 新聊天自动套用」回归（v4.0.x 测试迁移）
 * ------------------------------------------------------------
 * 三条硬语义（v2.1 起沿用，v4 改成 v2 模板）：
 *   ① 只在「本聊天一条设定都没有」时自动套用；已有设定一律不动；
 *   ② 匹配 头像优先、名字兜底；没匹配上 → 退回全局默认模板；
 *   ③ 套用的是副本：本聊天里改，不回写模板；
 *   ④ 旧格式（v1）模板只读，不自动套用。
 * v4 修复（测试迁移时发现）：v4 的 normBase/emptyBase 恒带 8 个空分类，
 *   applyTemplateIfEmpty 旧判定 `(cats||[]).length` 永远为真 → 模板从不自动套用。
 *   本文件同时钉住该修复（按「条目数」判空）。
 * 跑法： node _test/test-persona-template.mjs
 * ============================================================ */
import { makeHarness, run, fire, aiWrite, goalOn, itemOf, makeChecker } from './_v2h.mjs';
import { v2Seed } from './_fixtures.mjs';

const { check, done } = makeChecker();

function mkBase(title) {
  return JSON.parse(v2Seed([{ name: '世界规则', items: [{ id: 'w_' + title, title, fields: { '适用范围': '全境', '规则内容': title + '的内容。' } }] }]));
}
function seedStore(h, extra) {
  h.ctx.accountStorage.setItem('sjda_templates', JSON.stringify({
    v: 2, def: '默认套',
    list: [
      { name: '张三套', base: mkBase('张三专属法则'), persona: { name: '张三', avatar: '' }, updatedAt: '2026-12-27 10:00' },
      { name: '默认套', base: mkBase('默认法则'), updatedAt: '2026-12-27 10:00' },
    ].concat(extra || []),
  }));
}

console.log('\n=== 1. 新聊天 + 绑定的用户 → 自动套用绑定模板（副本） ===');
{
  const h = makeHarness();
  seedStore(h);
  h.ctx.name1 = '张三';
  h.meta.sjda_base = v2Seed([]);          // 空设定（8 个空分类、0 条目）
  run(h);
  fire(h, 'chat_id_changed');
  check('自动带入绑定模板：张三专属法则', !!itemOf(h, '世界规则', '张三专属法则'), JSON.stringify(h.meta.sjda_base && h.meta.sjda_base.slice(0, 120)));
  check('不会错套默认模板（默认法则 不在）', !itemOf(h, '世界规则', '默认法则'));

  /* ③ 副本：本聊天修改不影响模板库里的内容 */
  goalOn(h);
  aiWrite(h, ['~ 世界规则｜张三专属法则｜规则内容:被本聊天改过。']);
  const stored = JSON.parse(h.ctx.accountStorage.getItem('sjda_templates'));
  const t = stored.list.find((x) => x.name === '张三套');
  const f = (t.base.cats.find((c) => c.name === '世界规则').items || [])[0].fields;
  check('套用的是副本：本聊天改内容，模板库里的原值不动', f['规则内容'] === '张三专属法则的内容。', JSON.stringify(f));
}

console.log('\n=== 2. 没有绑定的人 → 退回全局默认模板 ===');
{
  const h = makeHarness();
  seedStore(h);
  h.ctx.name1 = '李四';
  h.meta.sjda_base = v2Seed([]);
  run(h);
  fire(h, 'chat_id_changed');
  check('无绑定 → 套用默认模板（默认法则）', !!itemOf(h, '世界规则', '默认法则') && !itemOf(h, '世界规则', '张三专属法则'));
}

console.log('\n=== 3. 已有设定 → 一律不自动套用（不碰用户内容） ===');
{
  const h = makeHarness();
  seedStore(h);
  h.ctx.name1 = '张三';
  h.meta.sjda_base = v2Seed([{ name: '世界规则', items: [{ id: 'w0', title: '我自己的法则', fields: { '适用范围': '全境', '规则内容': '先写的。' } }] }]);
  run(h);
  fire(h, 'chat_id_changed');
  check('已有 1 条 → 模板不自动套用（我的条目还在、模板条目没进来）',
    !!itemOf(h, '世界规则', '我自己的法则') && !itemOf(h, '世界规则', '张三专属法则'));
}

console.log('\n=== 4. 旧格式（v1）模板只读：不自动套用 ===');
{
  const h = makeHarness();
  h.ctx.accountStorage.setItem('sjda_templates', JSON.stringify({
    v: 2, def: '旧套', list: [{ name: '旧套', base: { v: 1, cats: [{ id: 'c', name: '人物', items: [{ id: 'i', title: '老陈', body: '书店老板' }] }] } }],
  }));
  h.ctx.name1 = '张三';
  h.meta.sjda_base = v2Seed([]);
  run(h);
  fire(h, 'chat_id_changed');
  check('旧格式模板不会被套用（空设定仍是 0 条）', (JSON.parse(h.meta.sjda_base || '{"cats":[]}').cats || []).every((c) => !(c.items || []).length));
}

console.log('\n=== 5. v6.0.0：模板携带分类配置（自动套用） ===');
{
  const h = makeHarness();
  h.ctx.accountStorage.setItem('sjda_templates', JSON.stringify({
    v: 2, def: '分类套',
    list: [{ name: '分类套', base: mkBase('分类法则'), cats: { '力量体系': { off: true }, '角色': { prompt: '只写人物，不写动物' } }, updatedAt: '2026-12-28 15:00' }],
  }));
  h.ctx.name1 = '';
  h.meta.sjda_base = v2Seed([]);
  run(h);
  fire(h, 'chat_id_changed');
  const cfg = JSON.parse(h.meta.sjda_cats || '{}');
  check('新聊天自动套用模板时带上分类配置（力量体系 停用 + 角色自定义提示词）',
    !!itemOf(h, '世界规则', '分类法则') && cfg.v === 1 && cfg.cats && cfg.cats['力量体系'] && cfg.cats['力量体系'].off === true
    && cfg.cats['角色'] && cfg.cats['角色'].prompt === '只写人物，不写动物', JSON.stringify(cfg));
}

done();
