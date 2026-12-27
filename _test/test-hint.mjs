/* ============================================================
 * 世界基底（自动） · 「注入体量 + 触发命中可见」回归（v4.0.x 测试迁移）
 * ------------------------------------------------------------
 * 把内部状态摆到台面上，口径必须与真实注入一致：
 *   ① 页头胶囊「注入 N 条 · M 字」与实际注入条数对得上；
 *   ② 条目卡的三态徽标不互相冒充：本轮注入 / 未命中 / 常驻（每轮都注入）；
 *   ③ 「注入」页给出注入原文、体量分布、命中记录（第几楼 · 粘性剩几轮）。
 * 跑法： node _test/test-hint.mjs
 * ============================================================ */
import { meta, ctx, P, click, fire, openCur, closeP, openCat, makeChecker } from './_v2ui.mjs';
import { v2Seed, roleSpec } from './_fixtures.mjs';

const { check, done } = makeChecker();

meta.sjda_base = v2Seed([
  { name: '世界规则', items: [{ id: 'w1', title: '宵禁', fields: { '适用范围': '全城', '规则内容': '入夜后不得上街。' } }] },
  { name: '角色', items: [roleSpec('林知夏', {}, { id: 'r1', trigger: ['林知夏'] })] },
  { name: '器物', items: [{ id: 'k1', title: '青锋剑', fields: { '介绍': '一柄剑' }, trigger: ['青锋剑'] }] },
]);
/* 模拟一条对话：林知夏 被提到（青锋剑 没被提到） */
ctx.chat.push({ is_user: false, mes: '林知夏走进来。' });
fire('G');

openCur();
const pill = P().querySelector('.sjda-count');
check('页头胶囊显示注入条数与字数（注入 3 条 = 常驻 宵禁 + 命中 林知夏 + 玩家块）', !!pill && /注入 3 条 · \d+ 字/.test(pill.textContent), pill && pill.textContent);

openCat('世界规则');
openCat('角色');
openCat('器物');
const cardOf = (title) => Array.from(P().querySelectorAll('.sjda-item')).find((el) => new RegExp(title).test(el.textContent)) || null;
const cLin = cardOf('林知夏');
const cJian = cardOf('青锋剑');
const cQu = cardOf('宵禁');
check('命中条目卡：显示「本轮注入」徽标 + 「触发」标签', !!cLin && /本轮注入/.test(cLin.textContent) && /触发/.test(cLin.textContent), cLin && cLin.textContent.slice(0, 120));
check('未命中条目卡：显示「未命中」徽标（不是本轮注入）', !!cJian && /未命中/.test(cJian.textContent) && !/本轮注入/.test(cJian.textContent), cJian && cJian.textContent.slice(0, 120));
check('常驻条目卡：写明「常驻（每轮都注入）」且无 未命中 徽标', !!cQu && /常驻（每轮都注入）/.test(cQu.textContent) && !/未命中/.test(cQu.textContent), cQu && cQu.textContent.slice(0, 120));

click(P().querySelector('[data-sjda-tab="inj"]'));
const injPage = P().querySelector('.sjda-body-wrap').textContent;
check('注入页有「注入原文」且含 <world_auto> 与条目内容', /注入原文/.test(injPage) && /<world_auto>/.test(injPage) && /林知夏/.test(injPage));
check('注入页有「体量分布」与常驻/触发计数', /体量分布/.test(injPage) && /常驻 2 · 触发 1/.test(injPage), injPage.slice(0, 200));
check('命中记录：林知夏 第 2 楼 · 粘性剩', /命中记录/.test(injPage) && /林知夏/.test(injPage) && /第 2 楼 · 粘性剩/.test(injPage), injPage.slice(-300));

closeP();
done();
