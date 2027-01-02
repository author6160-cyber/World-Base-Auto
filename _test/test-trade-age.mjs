/* ============================================================
 * 世界基底（自动） · v6.22.0 交易标价自动扣款 / 时间年龄联动 / MVU 共存 专项回归
 * （纯 Node + _v2h.mjs + ext/shared.js，零 jsdom 依赖，0 SKIP）
 * 跑法： node _test/test-trade-age.mjs
 * ============================================================ */
import { makeHarness, run, fire, autoOnly, makeChecker } from './_v2h.mjs';
import { v2Seed, roleSpec } from './_fixtures.mjs';
import {
  parseCnInt,
  parseSceneDate,
  parseBirthday,
  calcAgeDelta,
  advanceAgeText,
  detectUnpaidTrade,
  stripMvuBlocks,
  stripWorldEditForScan,
} from '../ext/shared.js';

const { check, done } = makeChecker();

function makePlayerWithMoney(extra = {}) {
  return {
    id: 'player',
    title: '<user>',
    sub: '人物',
    player: true,
    fields: Object.assign({ 性别: '男', 年龄: '20岁', 性格: '沉稳', 种族: '人类' }, extra.fields || {}),
    playerExt: Object.assign({
      money: {
        base: 'c1',
        currencies: [{ id: 'c1', name: '人民币', symbol: '¥', units: [{ name: '元', step: 1 }], rate: 1 }],
        accounts: [
          { id: 'a1', name: '钱包现金', cur: 'c1', balance: 500 },
          { id: 'a2', name: '招商储蓄卡', cur: 'c1', balance: 2000 },
        ],
        debts: [],
        defAcct: extra.defAcct || '',
      },
      items: [],
    }, extra.playerExt || {}),
  };
}

function getBase(h) {
  return JSON.parse(h.meta.sjda_base || '{}');
}

function findChar(h, title) {
  const b = getBase(h);
  const c = (b.cats || []).find((x) => x.name === '角色');
  return ((c && c.items) || []).find((x) => x && (x.title === title || (title === 'player' && x.player))) || null;
}

// ============================================================
// 1. 纯函数单元测试：数字 / 历法 / 生日 / 年龄差 / 漏扣审计 / MVU 剥离
// ============================================================
{
  check('parseCnInt 阿拉伯与中文数字',
    parseCnInt('2026') === 2026 &&
    parseCnInt('二〇二六') === 2026 &&
    parseCnInt('元') === 1 &&
    parseCnInt('十二') === 12 &&
    parseCnInt('三十五') === 35 &&
    parseCnInt('一百零八') === 108,
    String([parseCnInt('2026'), parseCnInt('二〇二六'), parseCnInt('元'), parseCnInt('十二'), parseCnInt('三十五'), parseCnInt('一百零八')]));

  const d1 = parseSceneDate('1998年5月12日 傍晚');
  check('parseSceneDate 公历年月日', d1 && d1.era === 'AD' && d1.year === 1998 && d1.month === 5 && d1.day === 12, JSON.stringify(d1));

  const d2 = parseSceneDate('2026-03-01');
  check('parseSceneDate ISO 横杠格式', d2 && d2.era === 'AD' && d2.year === 2026 && d2.month === 3 && d2.day === 1, JSON.stringify(d2));

  const d3 = parseSceneDate('1998/5/12');
  const d4 = parseSceneDate('1998.5.12');
  check('parseSceneDate 斜杠/点号格式', d3 && d3.year === 1998 && d4 && d4.month === 5 && d4.day === 12, JSON.stringify({ d3, d4 }));

  const d5 = parseSceneDate('1998年春');
  check('parseSceneDate 季节格式', d5 && d5.era === 'AD' && d5.year === 1998 && d5.month === 3 && d5.day === 15, JSON.stringify(d5));

  const d6 = parseSceneDate('庆历三年五月十二日');
  check('parseSceneDate 中式纪年', d6 && d6.era === '庆历' && d6.year === 3 && d6.month === 5 && d6.day === 12, JSON.stringify(d6));

  const d7 = parseSceneDate('天元12年3月');
  check('parseSceneDate 架空纪年', d7 && d7.era === '天元' && d7.year === 12 && d7.month === 3 && d7.day === null, JSON.stringify(d7));

  const d8 = parseSceneDate('第3年5月');
  check('parseSceneDate 第N年', d8 && d8.era === '第' && d8.year === 3 && d8.month === 5, JSON.stringify(d8));

  check('parseSceneDate 纯时钟/相对时间不误判',
    parseSceneDate('18:20') === null &&
    parseSceneDate('第三天 傍晚 18:20') === null &&
    parseSceneDate('去年秋天') === null &&
    parseSceneDate('') === null);

  const b1 = parseBirthday('5月12日');
  const b2 = parseBirthday('05-12');
  const b3 = parseBirthday('5/12');
  const b4 = parseBirthday('五月十二');
  const b5 = parseBirthday('1990年5月12日');
  check('parseBirthday 多格式解析',
    b1 && b1.month === 5 && b1.day === 12 &&
    b2 && b2.month === 5 && b2.day === 12 &&
    b3 && b3.month === 5 && b3.day === 12 &&
    b4 && b4.month === 5 && b4.day === 12 &&
    b5 && b5.month === 5 && b5.day === 12,
    JSON.stringify({ b1, b2, b3, b4, b5 }));

  // 跨年但未到生日 → +0；跨过生日 → +1；同年跨生日 → +1
  check('calcAgeDelta 跨年未过生日不加岁',
    calcAgeDelta(parseSceneDate('2025年10月1日'), parseSceneDate('2026年2月1日'), b1) === 0);
  check('calcAgeDelta 跨年且过生日加1岁',
    calcAgeDelta(parseSceneDate('2025年10月1日'), parseSceneDate('2026年5月12日'), b1) === 1);
  check('calcAgeDelta 同年过生日加1岁',
    calcAgeDelta(parseSceneDate('2026年5月11日'), parseSceneDate('2026年5月13日'), b1) === 1);
  check('calcAgeDelta 重复推进不重复加岁',
    calcAgeDelta(parseSceneDate('2026年5月12日'), parseSceneDate('2026年8月1日'), b1) === 0);
  check('calcAgeDelta 无生日按跨年差值',
    calcAgeDelta(parseSceneDate('2025年1月1日'), parseSceneDate('2027年1月1日'), null) === 2);
  check('calcAgeDelta 无生日同年不加岁',
    calcAgeDelta(parseSceneDate('2025年1月1日'), parseSceneDate('2025年12月31日'), null) === 0);
  check('calcAgeDelta 倒退/跨纪年/超100年返回0',
    calcAgeDelta(parseSceneDate('2026年5月1日'), parseSceneDate('2025年5月1日'), null) === 0 &&
    calcAgeDelta(parseSceneDate('庆历三年五月'), parseSceneDate('天元四年五月'), null) === 0 &&
    calcAgeDelta(parseSceneDate('2000年1月1日'), parseSceneDate('2101年1月1日'), null) === 0);
  check('calcAgeDelta 闰日 2月29日 跨 2/28→3/1 准确计 1 次',
    calcAgeDelta(parseSceneDate('2025年2月28日'), parseSceneDate('2025年3月1日'), parseBirthday('2月29日')) === 1);

  check('advanceAgeText 保留格式且不动模糊值',
    advanceAgeText('17', 2) === '19' &&
    advanceAgeText('17岁', 1) === '18岁' &&
    advanceAgeText('20 周岁', 3) === '23 周岁' &&
    advanceAgeText('5虚岁', 1) === '6虚岁' &&
    advanceAgeText('不详', 1) === null &&
    advanceAgeText('三十多岁', 1) === null &&
    advanceAgeText('约20岁', 1) === null &&
    advanceAgeText('17-18岁', 1) === null);

  const w1 = detectUnpaidTrade('她在店里买下一把雨伞，花了30元。', ['$ 物品｜+ 雨伞｜随身｜数量:1'], '钱包现金');
  check('detectUnpaidTrade 命中买东西漏扣款', w1 && w1.suspect === true && w1.suggestRaw === '$ 金钱｜钱包现金｜-金额', JSON.stringify(w1));
  check('detectUnpaidTrade 已扣款不误报',
    detectUnpaidTrade('买下雨伞，花了30元。', ['$ 物品｜+ 雨伞｜随身｜数量:1', '$ 金钱｜钱包现金｜-30元'], '钱包现金') === null);
  check('detectUnpaidTrade 已记负债不误报',
    detectUnpaidTrade('赊账买下雨伞，花了30元。', ['$ 物品｜+ 雨伞｜随身｜数量:1', '$ 负债｜掌柜｜+30元｜说明:赊账'], '钱包现金') === null);
  check('detectUnpaidTrade 免费拾取不误报',
    detectUnpaidTrade('你在路边捡到一张旧书签。', ['$ 物品｜+ 旧书签｜随身｜数量:1'], '钱包现金') === null);
  check('detectUnpaidTrade 裸字「块/元」非交易不误报',
    detectUnpaidTrade('你捡起一块石头。', ['$ 物品｜+ 石头｜随身｜数量:1'], '钱包现金') === null &&
    detectUnpaidTrade('朋友送了一块玉佩给你。', ['$ 物品｜+ 玉佩｜随身｜数量:1'], '钱包现金') === null &&
    detectUnpaidTrade('他递给你一本元代古籍。', ['$ 物品｜+ 元代古籍｜随身｜数量:1'], '钱包现金') === null);

  const dp1 = parseSceneDate('时间到了1998年5月12日');
  const dp2 = parseSceneDate('今年2026年3月');
  check('parseSceneDate 带前置语的 4 位公历年归一为 AD',
    dp1 && dp1.era === 'AD' && dp1.year === 1998 && dp1.month === 5 && dp1.day === 12 &&
    dp2 && dp2.era === 'AD' && dp2.year === 2026 && dp2.month === 3 &&
    calcAgeDelta(dp1, parseSceneDate('1999年5月12日'), null) === 1,
    JSON.stringify({ dp1, dp2 }));

  const mvuText = '正文开始\n<UpdateVariable>\nstat_data.gold = 999;\n</UpdateVariable>\n正文结束';
  check('stripMvuBlocks 剥离 <UpdateVariable>', stripMvuBlocks(mvuText).indexOf('UpdateVariable') < 0 && stripMvuBlocks(mvuText).includes('正文开始') && stripMvuBlocks(mvuText).includes('正文结束'));
  check('stripWorldEditForScan 一并剥离 <UpdateVariable>', stripWorldEditForScan(mvuText + '<world_edit>+ 角色｜甲</world_edit>').indexOf('stat_data') < 0);
}

function fullPrompt(h) {
  return String((h.injections && h.injections.sjda_base && h.injections.sjda_base.value) || '');
}

// ============================================================
// 2. 交易写实规则按开关 + 有无账户自适应注入
// ============================================================
{
  // 无账户时静默
  const hNoAcct = makeHarness();
  run(hNoAcct);
  hNoAcct.meta.sjda_base = v2Seed([{
    name: '角色',
    items: [{ id: 'player', title: '<user>', sub: '人物', player: true, fields: { 性别: '男' } }],
  }]);
  hNoAcct.ctx.chat = [{ is_user: true, mes: '开场。' }];
  fire(hNoAcct, 'GENERATION_AFTER_COMMANDS');
  check('无账户时交易规则自动静默', !fullPrompt(hNoAcct).includes('【日常交易 · 明码标价】'));

  // 有账户且默认开启 → 注入
  const hOn = makeHarness();
  run(hOn);
  hOn.meta.sjda_base = v2Seed([{ name: '角色', items: [makePlayerWithMoney()] }]);
  hOn.ctx.chat = [{ is_user: true, mes: '开场。' }];
  fire(hOn, 'GENERATION_AFTER_COMMANDS');
  check('有账户且开关开启时注入交易规则', fullPrompt(hOn).includes('【日常交易 · 明码标价】'));

  // 关闭 sjda_playtrade → 静默
  hOn.meta.sjda_playtrade = JSON.stringify(false);
  fire(hOn, 'GENERATION_AFTER_COMMANDS');
  check('关闭 sjda_playtrade 后交易规则静默', !fullPrompt(hOn).includes('【日常交易 · 明码标价】'));
}

// ============================================================
// 3. $ 金钱：2 段简写、泛称别名兜底、defAcct 优先级、专有未知账户拦截、删除账户不退化
// ============================================================
{
  const h = makeHarness();
  run(h);
  h.meta.sjda_base = v2Seed([{ name: '角色', items: [makePlayerWithMoney({ defAcct: 'a2' })] }]);
  h.ctx.chat = [
    { is_user: true, mes: '去买东西。' },
    {
      is_user: false,
      mes: '你买了点心。\n<world_edit>\n$ 金钱｜-100元\n$ 金钱｜+50元\n$ 金钱｜钱包｜-30元\n$ 金钱｜瑞士银行｜-20元\n</world_edit>',
    },
  ];
  fire(h, 'message_received');
  let pl = findChar(h, 'player');
  let accts = pl.playerExt.money.accounts;
  const a1 = accts.find((a) => a.id === 'a1');
  const a2 = accts.find((a) => a.id === 'a2');
  check('defAcct 优先承接 2 段扣款/入账与泛称别名兜底（2000-100+50-30=1920）', a2.balance === 1920 && a1.balance === 500, JSON.stringify(accts));
  const fb = JSON.parse(h.meta.sjda_feedback || '{"items":[]}');
  check('专有未知账户「瑞士银行」仍被拦截记入反馈', (fb.items || []).some((x) => String(x.problem || '').includes('瑞士银行')), JSON.stringify(fb));

  // 删除已有账户（含余额转入）语义不退化
  h.ctx.chat.push({ is_user: true, mes: '销户。' });
  h.ctx.chat.push({
    is_user: false,
    mes: '你把储蓄卡里的钱转入现金后销户。\n<world_edit>\n$ 金钱｜- 招商储蓄卡｜转入:钱包现金\n</world_edit>',
  });
  fire(h, 'message_received');
  pl = findChar(h, 'player');
  accts = pl.playerExt.money.accounts;
  check('删除已有账户（转入另一账户）不退化且清理 defAcct',
    accts.length === 1 && accts[0].name === '钱包现金' && accts[0].balance === 2420 && !pl.playerExt.money.defAcct,
    JSON.stringify(pl.playerExt.money));
}

// ============================================================
// 4. 主 API 漏扣款审计
// ============================================================
{
  const h = makeHarness();
  run(h);
  h.meta.sjda_base = v2Seed([{ name: '角色', items: [makePlayerWithMoney({ defAcct: 'a1' })] }]);
  h.ctx.chat = [
    { is_user: true, mes: '买书。' },
    {
      is_user: false,
      mes: '你在书店花钱买下一本《世界史》，定价45元。\n<world_edit>\n$ 物品｜+ 《世界史》｜随身｜数量:1\n</world_edit>',
    },
  ];
  fire(h, 'message_received');
  const fb = JSON.parse(h.meta.sjda_feedback || '{"items":[]}');
  const ops = JSON.parse(h.meta.sjda_ops || '{}');
  check('主 API 买物品漏扣款记入反馈提醒且 skipN >= 1',
    (fb.items || []).some((x) => String(x.problem || '').includes('未见')) &&
    ops.last && ops.last.skipN >= 1,
    JSON.stringify({ fb, last: ops.last }));
}

// ============================================================
// 5. 副 API 场景跨年自动上调年龄 + 防重复 + 删楼/Swipe 精确回滚 + MVU 清洗
// ============================================================
{
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const __dir = path.dirname(fileURLToPath(import.meta.url));
  const SRC = fs.readFileSync(path.join(__dir, '..', 'script', '编辑器.src.js'), 'utf8');
  const patchedSrc = SRC.replace(/\}\)\(\);\s*$/, '\n;globalThis.__t622 = { mgrRunFloor, mgrCfgSave, mgrStripEdit, readOps, readStory, writeStory, readBase, writeBase, buildAutoAgeOps, playPerspectiveText, readPlayTrade, writePlayTrade, readAutoAge, writeAutoAge, weApply, weMarkBasis };\n})();');

  const h = makeHarness();
  let callN = 0;
  h.ctx.generateRaw = async () => {
    callN++;
    return callN === 1
      ? '<world_edit>\n~ 角色｜林知夏｜年龄:19岁\n</world_edit>\n<story_edit>\n@ 场景｜时间:2026年6月1日｜地点:旧书店\n</story_edit>'
      : (callN === 2
        ? '<world_edit>\n</world_edit>\n<story_edit>\n@ 场景｜时间:2027年6月1日｜地点:海边\n</story_edit>'
        : '<world_edit>\n$ 物品｜+ 铜壶｜随身｜数量:1\n</world_edit>\n<story_edit>\n</story_edit>');
  };
  const prevST = globalThis.SillyTavern;
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  try {
    globalThis.window = { addEventListener() {}, removeEventListener() {}, SillyTavern: { getContext: () => h.ctx } };
    globalThis.document = { body: { appendChild() {} }, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, createElement: () => ({ style: {}, setAttribute() {}, addEventListener() {}, appendChild() {}, querySelector: () => null, querySelectorAll: () => [] }) };
    globalThis.SillyTavern = { getContext: () => h.ctx };
    new Function(patchedSrc)();
    const api = globalThis.__t622;
    delete globalThis.__t622;

    api.mgrCfgSave({ mode: 'sub', autoWriteWorld: true, autoWriteStory: true, rounds: 2 });
    h.meta.sjda_base = v2Seed([{
      name: '角色',
      items: [
        makePlayerWithMoney({ fields: { 性别: '男', 年龄: '20岁', 生日: '5月12日' } }),
        roleSpec('林知夏', { 年龄: '18岁', 生日: '3月10日' }, { id: 'r1' }),
        roleSpec('陈老', { 年龄: '约六十岁' }, { id: 'r2' }),
        roleSpec('锁住的乙', { 年龄: '25岁' }, { id: 'r3', lock: true }),
      ],
    }]);
    h.meta.sjda_story = JSON.stringify({ scene: { time: '2025年10月1日', place: '车站', present: [], note: '' }, events: [], summaries: [] });
    h.ctx.chat = [
      { is_user: true, mes: '过了一年。' },
      { is_user: false, mes: '转眼到了2026年6月1日。<UpdateVariable>stat_data.x = 1;</UpdateVariable>' },
    ];
    check('mgrStripEdit 剥离 <UpdateVariable>', !api.mgrStripEdit(h.ctx.chat[1].mes).includes('UpdateVariable'));

    await api.mgrRunFloor(1, { manual: true });
    check('副 API 跨年：玩家自动 20岁→21岁', findChar(h, 'player').fields['年龄'] === '21岁', JSON.stringify(findChar(h, 'player').fields));
    check('副 API 跨年：同轮 AI 已显式改年龄的角色不重复加岁（保持 19岁）', findChar(h, '林知夏').fields['年龄'] === '19岁', JSON.stringify(findChar(h, '林知夏').fields));
    check('副 API 跨年：模糊年龄与锁定条目不动', findChar(h, '陈老').fields['年龄'] === '约六十岁' && findChar(h, '锁住的乙').fields['年龄'] === '25岁');

    // 验证 patch 里确实写入了标准的 ~ 角色｜...｜年龄:21岁
    const ops1 = api.readOps();
    const patchVals = Object.values(ops1.patches || {});
    check('副 API 自动年龄行已写入 o.patches 保证回滚同构',
      patchVals.some((p) => (p.lines || []).some((l) => /年龄:21岁/.test(l))),
      JSON.stringify(ops1.patches));

    // 第 2 轮：关闭 sjda_autoage → 即使场景时间推进也不上调年龄
    api.writeAutoAge(false);
    h.ctx.chat.push({ is_user: true, mes: '又过一年。' });
    h.ctx.chat.push({ is_user: false, mes: '转眼到了2027年6月1日。' });
    await api.mgrRunFloor(3, { manual: true });
    check('关闭 sjda_autoage 后时间推进不改年龄（独立于 sjda_playtrade）',
      findChar(h, 'player').fields['年龄'] === '21岁' && findChar(h, '林知夏').fields['年龄'] === '19岁');

    // 第 3 轮：副 API 买物品漏扣款审计 → mgrLast.skipN >= 1 且落盘反馈
    h.ctx.chat.push({ is_user: true, mes: '去集市。' });
    h.ctx.chat.push({ is_user: false, mes: '你在集市花80元买下一个铜壶。' });
    await api.mgrRunFloor(5, { manual: true });
    const ops3 = api.readOps();
    const fb3 = JSON.parse(h.meta.sjda_feedback || '{"items":[]}');
    check('副 API 买物品漏扣款：mgrLast.skipN >= 1 且写入 sjda_feedback',
      ops3.mgrLast && ops3.mgrLast.skipN >= 1 && ops3.last && ops3.last.skipN >= 1 &&
      (fb3.items || []).some((x) => String(x.problem || '').includes('铜壶')),
      JSON.stringify({ mgrLast: ops3.mgrLast, fb3 }));

    // 删掉第 3、2、1 轮 → 触发 weRebuild 精确回滚年龄
    h.ctx.chat.splice(1, 5);
    fire(h, 'message_deleted');
    check('删楼后年龄精确回滚至初始值（玩家 20岁 / 林知夏 18岁）',
      findChar(h, 'player').fields['年龄'] === '20岁' && findChar(h, '林知夏').fields['年龄'] === '18岁',
      JSON.stringify({ player: findChar(h, 'player').fields['年龄'], lin: findChar(h, '林知夏').fields['年龄'] }));

    // 手动改场景时间触发 buildAutoAgeOps + weApply
    api.writeAutoAge(true);
    const bManual = api.readBase();
    const aa = api.buildAutoAgeOps(bManual, '2025年10月1日', '2026年6月1日');
    const ar = api.weApply(aa.ops, { allowAdd: false, manual: true, base: bManual, dry: true, maxOps: 100, maxNew: 0 });
    check('手动场景时间推进生成并应用自动年龄操作（玩家+林知夏均 +1 岁）',
      ar.changed && aa.changes.length === 2 &&
      aa.changes.some((c) => c.to === '21岁') && aa.changes.some((c) => c.to === '19岁'),
      JSON.stringify(aa.changes));
  } finally {
    globalThis.SillyTavern = prevST;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
  }
}

// ============================================================
// 6. 玩家「生日」字段与 MVU 双开关相互独立
// ============================================================
{
  const h = makeHarness();
  run(h);
  h.meta.sjda_base = v2Seed([{
    name: '角色',
    items: [makePlayerWithMoney({ fields: { 性别: '女', 年龄: '18岁', 生日: '7月20日' } })],
  }]);
  h.ctx.chat = [{ is_user: true, mes: '开场。' }];
  h.meta.sjda_autoage = JSON.stringify(false);
  fire(h, 'GENERATION_AFTER_COMMANDS');
  const full = fullPrompt(h);
  check('玩家块正确渲染可选「生日」字段', full.includes('生日：7月20日'), full);
  check('仅关 sjda_autoage 时交易规则仍保持注入（双开关独立）', full.includes('【日常交易 · 明码标价】'));
}

done();
