/* ============================================================
 * 世界基底（自动） · 写入协议边界回归（v4.0.x 测试迁移）
 * ------------------------------------------------------------
 * 原 v1 版（正文整段替换 / 7 类 / 关系类型库 等）已随协议 v2 报废；v2 的主干用例在
 * test-v2.mjs。本文件保留「协议边界」这一层：
 *   全角符号与竖线家族、无符号行忽略、删除与回收站、? 提问、! 方向达成、
 *   锁定条目、停用、删楼回退、空区块不报错。
 * 跑法： node _test/test-world-edit.mjs
 * ============================================================ */
import { makeHarness, run, fire, itemOf, fbItems, openBlocks, trashList, aiWrite, goalOn, autoOnly, makeChecker } from './_v2h.mjs';
import { v2Seed, roleSpec } from './_fixtures.mjs';

const { check, done } = makeChecker();

console.log('\n=== 1. 全角符号 / 竖线家族 / 无符号行 ===');
{
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([]);
  goalOn(h);
  run(h);
  aiWrite(h, ['＋ 世界规则｜宵禁｜适用范围:全城｜规则内容:入夜后不得上街。']);
  check('全角「＋」与全角「｜」→ 正常新建', !!itemOf(h, '世界规则', '宵禁'), JSON.stringify(itemOf(h, '世界规则', '宵禁')));
  aiWrite(h, ['～ 世界规则｜宵禁｜规则内容:入夜后不得出门。']);
  const it = itemOf(h, '世界规则', '宵禁');
  check('全角「～」→ 字段级更新（只改写出来的字段）', !!it && it.fields['规则内容'] === '入夜后不得出门。' && it.fields['适用范围'] === '全城', JSON.stringify(it && it.fields));
  const fbN = openBlocks(h).length;
  aiWrite(h, ['这一行没有符号，应当被忽略', '+ 世界规则｜夜巡｜适用范围:全城｜规则内容:宵禁后巡街。']);
  check('无符号行被忽略、好行照常生效', !!itemOf(h, '世界规则', '夜巡') && openBlocks(h).length === fbN, JSON.stringify(fbItems(h)));
  aiWrite(h, ['- 世界规则｜夜巡']);
  check('删除行 → 条目移除并进回收站', !itemOf(h, '世界规则', '夜巡') && trashList(h).some((x) => x.item && x.item.title === '夜巡'), JSON.stringify(trashList(h).map((x) => x.item && x.item.title)));
}

console.log('\n=== 2. ? 提问 / ! 方向达成 ===');
{
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([{ name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1' })] }]);
  goalOn(h);
  run(h);
  aiWrite(h, ['? 林知夏｜她真的失忆了吗？']);
  check('? 行 → 反馈页出现「问」条目', fbItems(h).some((x) => x.kind === '问' && /失忆/.test(String(x.problem || x.title || ''))), JSON.stringify(fbItems(h)));
  aiWrite(h, ['! 设定方向｜搭一套测试设定｜达成']);
  const g = (JSON.parse(h.meta.sjda_setgoals || '{"list":[]}').list || [])[0];
  check('! 行 → 对应设定方向被标记达成（done=true）', !!g && g.done === true, JSON.stringify(g));
}

console.log('\n=== 3. 锁定条目：AI 不可改 / 不可删 ===');
{
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([{ name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1', lock: true })] }]);
  goalOn(h);
  run(h);
  aiWrite(h, ['~ 角色｜林知夏｜性格:开朗']);
  check('锁定条目：~ 被挡（性格未变）', itemOf(h, '角色', '林知夏').fields['性格'] === '沉稳' && /锁定/.test(openBlocks(h).slice(-1)[0].problem || ''), openBlocks(h).slice(-1)[0] && openBlocks(h).slice(-1)[0].problem);
  aiWrite(h, ['- 角色｜林知夏']);
  check('锁定条目：- 被挡（条目还在）', !!itemOf(h, '角色', '林知夏') && /锁定/.test(openBlocks(h).slice(-1)[0].problem || ''), openBlocks(h).slice(-1)[0] && openBlocks(h).slice(-1)[0].problem);
}

console.log('\n=== 4. 停用 / 删楼回退 / 空区块 ===');
{
  const h = makeHarness();
  h.meta.sjda_base = v2Seed([{ name: '世界规则', items: [{ id: 'w1', title: '宵禁', fields: { '适用范围': '全城', '规则内容': '入夜后不得上街。' } }] }]);
  goalOn(h);
  run(h);
  h.ctx.chat.push({ is_user: false, mes: '正文。\n<world_edit>\n~ 世界规则｜宵禁｜停用:是\n</world_edit>' });
  fire(h, 'message_received');
  const it = itemOf(h, '世界规则', '宵禁');
  check('~ 停用:是 → 条目 on=false', !!it && it.on === false, JSON.stringify(it));
  fire(h, 'GENERATION_AFTER_COMMANDS');
  check('停用条目不再注入', !autoOnly(h).includes('- 宵禁'), autoOnly(h).slice(0, 200));

  const h2 = makeHarness();
  h2.meta.sjda_base = v2Seed([]);
  goalOn(h2);
  run(h2);
  aiWrite(h2, ['+ 世界规则｜宵禁｜适用范围:全城｜规则内容:入夜后不得上街。']);
  check('先写入 1 条', !!itemOf(h2, '世界规则', '宵禁'));
  h2.ctx.chat.pop();
  fire(h2, 'message_deleted');
  check('删楼 → 重放回退（条目消失）', !itemOf(h2, '世界规则', '宵禁'));

  const h3 = makeHarness();
  h3.meta.sjda_base = v2Seed([{ name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1' })] }]);
  run(h3);
  h3.ctx.chat.push({ is_user: false, mes: '正文。\n<world_edit>\n</world_edit>' });
  fire(h3, 'message_received');
  check('空 <world_edit> 区块：不报错、不写反馈', fbItems(h3).length === 0, JSON.stringify(fbItems(h3)));
}

done();
