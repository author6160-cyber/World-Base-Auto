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

console.log('\n=== 4. 导入 / 导出含「玩家」的便携（v5.0.0） ===');
const portWithPlayer = JSON.stringify({
  版本: 2,
  分类: [
    { 名称: '角色', 条目: [{ 标题: '沈砚', 二级: '人物', 字段: { 性别: '男', 年龄: '20', 性格: '冷', 种族: '人类', 外貌: '高' } }] },
    { 名称: '势力组织', 条目: [{ 标题: '青藤中学', 二级: '学校', 字段: { 介绍: '市重点' } }] },
  ],
  关系: [
    { 类型: '隶属', 角色: '林知夏', 势力: '青藤中学', 称谓: '学生' },
    { 类型: '角色关系', 甲: '林知夏', 乙: '沈砚', 甲称: '同学', 乙称: '同学' },
  ],
  玩家: {
    名称: '林知夏', 性别: '女', 年龄: '17', 种族: '人类', 外貌: '短发', 衣装: '校服', 爱好: '看书',
    金钱: {
      基准币种: '人民币',
      币种: [
        { 名称: '人民币', 符号: '¥', 单位: [{ 名称: '元', 进位: 1 }, { 名称: '角', 进位: 10 }, { 名称: '分', 进位: 10 }] },
        { 名称: '美元', 汇率: 7.2, 单位: [{ 名称: '美元', 进位: 1 }, { 名称: '美分', 进位: 100 }] },
      ],
      账户: [{ 名称: '现金', 币种: '人民币', 余额: '320元' }, { 名称: '银行卡', 币种: '美元', 余额: '100美元' }],
      负债: [{ 债主: '房东', 币种: '美元', 金额: '50美元', 说明: '房租' }],
    },
    物品: [{ 名称: '钥匙', 数量: 2 }, { 名称: '旧日记', 数量: 1, 位置: '家中' }],
  },
});
meta.sjda_base = v2Seed([]);
delete meta.sjda_trash;
fire('G');
openCur();
click(P().querySelector('[data-sjda-import]'));
{
  const sh = P().querySelector('.sjda-sheet');
  sh.querySelector('[data-sjda-importtext]').value = portWithPlayer;
  click(sh.querySelector('[data-sjda-sheetok]'));
}
{
  const pl = itemOf('角色', '林知夏');
  check('导入含玩家：玩家条目创建（player:true / 衣装 / 字段）', !!pl && pl.player === true && pl.id === 'player' && pl.fields['衣装'] === '校服' && pl.fields['年龄'] === '17', JSON.stringify(pl));
  check('玩家金钱解析：2 账户（32000 / 10000 最小单位）+ 1 负债（房东 5000）', !!pl && pl.playerExt.money.accounts.length === 2 && pl.playerExt.money.accounts[0].balance === 32000 && pl.playerExt.money.accounts[1].balance === 10000 && pl.playerExt.money.debts[0].amount === 5000, JSON.stringify(pl && pl.playerExt && pl.playerExt.money));
  check('玩家物品解析：钥匙×2 随身 + 旧日记（家中）', !!pl && pl.playerExt.items.length === 2 && pl.playerExt.items[0].qty === 2 && pl.playerExt.items[1].loc === '家中');
  const rels = ((JSON.parse(meta.sjda_base).cats || []).find((c) => c.name === '人物关系') || { items: [] }).items || [];
  check('关系按玩家名绑定：隶属（player→青藤中学 学生）+ 角色关系（player↔沈砚）', rels.some((e) => e.rel.kind === 'affil' && e.rel.a === 'player' && e.rel.ab === '学生') && rels.some((e) => e.rel.kind === 'role' && (e.rel.a === 'player' || e.rel.b === 'player')), JSON.stringify(rels));
  check('设定页角色计数不含玩家（1 条：沈砚）', (() => { const row = Array.from(P().querySelectorAll('.sjda-catrow')).find((c) => c.querySelector('.sjda-cardname').textContent === '角色'); return row && row.querySelector('.sjda-badge').textContent === '1'; })());
}
/* 导出便携：带 玩家、分类不含玩家条目 */
{
  click(P().querySelector('[data-sjda-export]'));
  const sh = P().querySelector('.sjda-sheet');
  const ta = sh && sh.querySelector('[data-sjda-exporttext]');
  let ok = false, detail = '';
  try {
    const out = JSON.parse(ta.value);
    const roleCat = out['分类'].find((c) => c['名称'] === '角色');
    ok = !!out['玩家'] && out['玩家']['名称'] === '林知夏' && out['玩家']['衣装'] === '校服' && out['玩家']['金钱']['账户'].length === 2 && out['玩家']['物品'].length === 2 && !(roleCat['条目'] || []).some((x) => x['标题'] === '林知夏');
    detail = JSON.stringify(out['玩家'] || null).slice(0, 200);
  } catch (e) { detail = String(e && e.message || e) + ' | sheet=' + (sh ? sh.textContent.slice(0, 80) : 'none'); }
  check('插件导出便携：顶层带 玩家、分类不含玩家条目', ok, detail);
  if (sh) click(sh.querySelector('[data-sjda-sheetclose]'));
}
/* v5.0.0 修：玩家名是 `<user>` 宏时，便携里关系端点写 <user> 不被当地理路径（含 `>`） */
{
  const portMacro = JSON.stringify({
    版本: 2,
    分类: [
      { 名称: '角色', 条目: [{ 标题: '沈砚', 二级: '人物', 字段: { 性别: '男', 年龄: '20', 性格: '冷', 种族: '人类', 外貌: '高' } }] },
      { 名称: '势力组织', 条目: [{ 标题: '青藤中学', 二级: '学校', 字段: { 介绍: '市重点' } }] },
    ],
    关系: [
      { 类型: '隶属', 角色: '<user>', 势力: '青藤中学', 称谓: '学生' },
      { 类型: '角色关系', 甲: '<user>', 乙: '沈砚', 甲称: '同学', 乙称: '同学' },
    ],
    玩家: { 名称: '<user>', 性别: '女', 年龄: '17', 种族: '人类' },
  });
  click(P().querySelector('[data-sjda-import]'));
  const sh = P().querySelector('.sjda-sheet');
  sh.querySelector('[data-sjda-importtext]').value = portMacro;
  click(sh.querySelector('[data-sjda-sheetok]'));
  {
    const pl = itemOf('角色', '<user>');
    const rels = ((JSON.parse(meta.sjda_base).cats || []).find((c) => c.name === '人物关系') || { items: [] }).items || [];
    const sheetLeft = P().querySelector('.sjda-sheet');
    check('导入 玩家名=<user> 的便携：关系端点 <user> 正确绑定到玩家（不报地理路径）', !!pl && pl.player === true && rels.some((e) => e.rel.kind === 'affil' && e.rel.a === 'player' && e.rel.ab === '学生') && rels.some((e) => e.rel.kind === 'role' && (e.rel.a === 'player' || e.rel.b === 'player')), JSON.stringify({ rels, sheet: sheetLeft ? sheetLeft.textContent.slice(0, 160) : '' }));
    if (sheetLeft) click(sheetLeft.querySelector('[data-sjda-sheetclose]'));
  }
  click(P().querySelector('[data-sjda-export]'));
  {
    const sh2 = P().querySelector('.sjda-sheet');
    const ta = sh2 && sh2.querySelector('[data-sjda-exporttext]');
    let out = null; try { out = JSON.parse(ta.value); } catch (e) {}
    check('导出便携：玩家名 <user> 原样保留、关系端点仍是 <user>', !!out && out['玩家']['名称'] === '<user>' && out['关系'].some((r) => r['角色'] === '<user>' || r['甲'] === '<user>'), out ? JSON.stringify(out['关系']).slice(0, 160) : String(ta && ta.value).slice(0, 120));
    if (sh2) click(sh2.querySelector('[data-sjda-sheetclose]'));
  }
}
/* 重名：玩家名与角色同名 → 导入被挡 */
{
  const bad = JSON.parse(portWithPlayer);
  bad['分类'][0]['条目'].push({ 标题: '林知夏', 二级: '人物', 字段: { 性别: '女', 年龄: '17', 性格: '静', 种族: '人类', 外貌: '短' } });
  meta.sjda_base = v2Seed([]);
  fire('G');
  click(P().querySelector('[data-sjda-import]'));
  const sh = P().querySelector('.sjda-sheet');
  sh.querySelector('[data-sjda-importtext]').value = JSON.stringify(bad);
  click(sh.querySelector('[data-sjda-sheetok]'));
  check('导入时玩家名与角色同名 → 报错挡下（全有或全无）', !itemOf('角色', '林知夏') && /同名条目重复|重名/.test(P().querySelector('.sjda-sheet').textContent), P().querySelector('.sjda-sheet').textContent.slice(0, 160));
  if (P().querySelector('.sjda-sheet')) click(P().querySelector('.sjda-sheet [data-sjda-sheetclose]'));
}
/* 旧文件（无 玩家）导入：不报错，玩家清空 */
{
  click(P().querySelector('[data-sjda-import]'));
  const sh = P().querySelector('.sjda-sheet');
  sh.querySelector('[data-sjda-importtext]').value = portJson;
  click(sh.querySelector('[data-sjda-sheetok]'));
  check('导入无「玩家」的旧文件：照常成功，玩家清空', !!itemOf('器物', '青锋剑') && !((JSON.parse(meta.sjda_base).cats || []).find((c) => c.name === '角色') || { items: [] }).items.some((x) => x && x.player));
}
closeP();

console.log('\n=== 5. 便携往返：「禁止整理」orgLock（v5.1.0） ===');
{
  openCur();
  const port = JSON.stringify({
    版本: 2,
    分类: [
      { 名称: '角色', 条目: [{ 标题: '甲', 二级: '人物', 字段: { 性别: '男', 年龄: '20', 性格: '稳', 种族: '人类', 外貌: '高' }, 禁整: true }] },
    ],
    关系: [],
  });
  click(P().querySelector('[data-sjda-import]'));
  const sh = P().querySelector('.sjda-sheet');
  sh.querySelector('[data-sjda-importtext]').value = port;
  click(sh.querySelector('[data-sjda-sheetok]'));
  check('导入便携：禁整:true → 条目 orgLock=true', !!itemOf('角色', '甲') && itemOf('角色', '甲').orgLock === true, JSON.stringify(itemOf('角色', '甲')));
  click(P().querySelector('[data-sjda-export]'));
  const sh2 = P().querySelector('.sjda-sheet');
  const ta = sh2 && sh2.querySelector('[data-sjda-exporttext]');
  let out = null; try { out = JSON.parse(ta.value); } catch (e) {}
  const roleCat = out && out['分类'].find((c) => c['名称'] === '角色');
  check('导出便携：带 禁整:true（不写 false）', !!roleCat && roleCat['条目'].some((x) => x['标题'] === '甲' && x['禁整'] === true), JSON.stringify(roleCat && roleCat['条目'][0]));
  if (sh2) click(sh2.querySelector('[data-sjda-sheetclose]'));
}

done();
