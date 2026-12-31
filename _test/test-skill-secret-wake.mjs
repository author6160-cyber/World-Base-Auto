/* ============================================================
 * 世界基底（自动） · v6.13.0 人物技能 / 结构化秘密(含知晓人) / 当前场景自动唤醒 专项回归
 * （纯 Node + _v2h.mjs，零 jsdom 依赖，0 SKIP）
 * 跑法： node _test/test-skill-secret-wake.mjs
 * ============================================================ */
import { makeHarness, run, fire, autoOnly, makeChecker } from './_v2h.mjs';
import { v2Seed, roleSpec, geoSpec } from './_fixtures.mjs';

const { check, done } = makeChecker();

function findChar(h, title) {
  const b = JSON.parse(h.meta.sjda_base || '{}');
  const c = (b.cats || []).find((x) => x.name === '角色');
  return ((c && c.items) || []).find((x) => x && x.title === title) || null;
}

// ============================================================
// 1. 技能字段：人物 & 玩家 CRUD、别名归一、顺序、动物拦截、无秘密零护栏
// ============================================================
{
  const h = makeHarness();
  run(h);
  h.meta.sjda_base = v2Seed([
    {
      name: '角色',
      items: [
        { id: 'player', title: '<user>', sub: '人物', player: true, fields: { 性别: '男', 衣装: '青衫', 技能: '鉴定术', 爱好: '喝茶' } },
        roleSpec('林知夏', { 衣装: '白裙', 技能: '太极拳', 爱好: '读书' }, { id: 'r1' }),
        { id: 'a1', title: '大黄', sub: '动物', fields: { 性别: '雄', 种族: '犬' } },
      ],
    },
  ]);
  h.ctx.chat = [
    { is_user: true, mes: '开场。' },
    { is_user: false, mes: '正文。\n<world_edit>\n~ 角色｜林知夏｜武功:太极拳、剑法\n~ 角色｜大黄｜技能:咬人\n</world_edit>' },
  ];
  fire(h, 'message_received');
  const lin = findChar(h, '林知夏');
  const dog = findChar(h, '大黄');
  check('技能别名「武功」归一并写入人物', lin && lin.fields && lin.fields['技能'] === '太极拳、剑法', JSON.stringify(lin && lin.fields));
  check('动物写「技能」被拦截', dog && (!dog.fields || !dog.fields['技能']), JSON.stringify(dog && dog.fields));

  fire(h, 'GENERATION_AFTER_COMMANDS');
  const auto = autoOnly(h);
  const pCloth = auto.indexOf('衣装：青衫'), pSkill = auto.indexOf('技能：鉴定术'), pHobby = auto.indexOf('爱好：喝茶');
  check('玩家注入顺序：衣装 → 技能 → 爱好', pCloth >= 0 && pSkill > pCloth && pHobby > pSkill, JSON.stringify({ pCloth, pSkill, pHobby }));
  const rCloth = auto.indexOf('衣装：白裙'), rSkill = auto.indexOf('技能：太极拳、剑法'), rHobby = auto.indexOf('爱好：读书');
  check('人物注入顺序：衣装 → 技能 → 爱好', rCloth >= 0 && rSkill > rCloth && rHobby > rSkill, JSON.stringify({ rCloth, rSkill, rHobby }));
  check('无秘密时零【信息边界】护栏开销', !auto.includes('【信息边界】'), auto.slice(-200));
}

// ============================================================
// 2. 秘密：`%` 行新增/合并/知晓+/拦截/防透视渲染/删楼回退
// ============================================================
{
  const h = makeHarness();
  run(h);
  const seedObj = JSON.parse(v2Seed([
    {
      name: '角色',
      items: [
        { id: 'player', title: '<user>', sub: '人物', player: true, fields: { 性别: '男' } },
        roleSpec('林知夏', {}, { id: 'r1' }),
        roleSpec('沈砚', {}, { id: 'r2' }),
        roleSpec('锁住的甲', {}, { id: 'r3', lock: true }),
        { id: 'a1', title: '小猫', sub: '动物', fields: { 性别: '雌', 种族: '猫' } },
      ],
    },
  ]));
  const plSeed = seedObj.cats.find((c) => c.name === '角色').items.find((x) => x.id === 'player');
  plSeed.secrets = [{ id: 'ps1', text: '真实身份是密探', knowIds: [], knowNote: '' }];
  h.meta.sjda_base = JSON.stringify(seedObj);
  h.ctx.chat = [
    { is_user: true, mes: '开场。' },
    {
      is_user: false,
      mes: '第一回合。\n<world_edit>\n% 林知夏｜手腕有旧伤｜知晓:仅本人\n% 小猫｜偷吃鱼干｜知晓:林知夏\n% 锁住的甲｜不能写的秘密\n% 林知夏｜手腕有旧伤｜删除:是\n</world_edit>',
    },
  ];
  fire(h, 'message_received');
  let lin = findChar(h, '林知夏');
  let cat = findChar(h, '小猫');
  let locked = findChar(h, '锁住的甲');
  check('% 新增仅本人秘密成功', lin && Array.isArray(lin.secrets) && lin.secrets.length === 1 && lin.secrets[0].text === '手腕有旧伤' && lin.secrets[0].knowIds.length === 0, JSON.stringify(lin && lin.secrets));
  check('% 动物写秘密被拦截', !cat.secrets || cat.secrets.length === 0);
  check('% 锁定人物写秘密被拦截', !locked.secrets || locked.secrets.length === 0);

  fire(h, 'GENERATION_AFTER_COMMANDS');
  let auto = autoOnly(h);
  check('注入渲染玩家秘密（仅本人）', auto.includes('秘密：真实身份是密探（知晓人：仅本人；其余角色不知情）'), auto);
  check('注入渲染人物秘密（仅本人）', auto.includes('秘密：手腕有旧伤（知晓人：仅本人；其余角色不知情）'), auto);
  check('有秘密时末尾仅追加 1 行【信息边界】', (auto.match(/【信息边界】/g) || []).length === 1, auto.slice(-200));

  // 第 2 轮：知晓+: 追加已建档人物 + 玩家 + 未建档备注
  h.ctx.chat.push({ is_user: true, mes: '继续。' });
  h.ctx.chat.push({
    is_user: false,
    mes: '第二回合。\n<world_edit>\n% 林知夏｜旧伤｜知晓+:沈砚,<user>,黑鸦高层\n</world_edit>',
  });
  fire(h, 'message_received');
  lin = findChar(h, '林知夏');
  check('% 知晓+: 追加 knowIds 与 knowNote 成功', lin.secrets[0].knowIds.includes('r2') && lin.secrets[0].knowIds.includes('player') && lin.secrets[0].knowNote.includes('黑鸦高层'), JSON.stringify(lin.secrets[0]));

  fire(h, 'GENERATION_AFTER_COMMANDS');
  auto = autoOnly(h);
  check('注入渲染多知晓人与备注', /秘密：手腕有旧伤（知晓人：本人、沈砚、.*黑鸦高层；未列角色不知情）/.test(auto), auto);

  // 第 3 轮：同文秘密再次写入 → 合并知晓人不重复建条
  h.ctx.chat.push({ is_user: true, mes: '再继续。' });
  h.ctx.chat.push({
    is_user: false,
    mes: '第三回合。\n<world_edit>\n% 林知夏｜手腕有旧伤｜知晓:旧识\n</world_edit>',
  });
  fire(h, 'message_received');
  lin = findChar(h, '林知夏');
  check('% 同文秘密合并知晓备注不重复建条', lin.secrets.length === 1 && lin.secrets[0].knowNote.includes('旧识') && lin.secrets[0].knowNote.includes('黑鸦高层'), JSON.stringify(lin.secrets));

  // 删第 3、2 轮楼层 → 自动回退知晓人
  h.ctx.chat.splice(5, 1);
  fire(h, 'message_deleted');
  h.ctx.chat.splice(3, 1);
  fire(h, 'message_deleted');
  lin = findChar(h, '林知夏');
  check('删楼后 % 知晓+: 无损回退', lin && lin.secrets.length === 1 && lin.secrets[0].knowIds.length === 0 && !lin.secrets[0].knowNote, JSON.stringify(lin && lin.secrets));

  // 删第 1 轮楼层 → 新增秘密也完全回退
  h.ctx.chat.splice(1, 1);
  fire(h, 'message_deleted');
  lin = findChar(h, '林知夏');
  check('删楼后 % 新增秘密完全回退', !lin.secrets || lin.secrets.length === 0, JSON.stringify(lin && lin.secrets));
}

// ============================================================
// 3. 当前场景自动唤醒（#1）：在场人物 + 地理路径/祖先链 + 随身器物 + 配额 + 开关
// ============================================================
{
  const h = makeHarness();
  run(h);
  const filler = [];
  for (let i = 1; i <= 22; i++) {
    filler.push(roleSpec('路人' + i, {}, { id: 'p_' + i, trigger: ['路人' + i] }));
  }
  h.meta.sjda_base = v2Seed([
    {
      name: '角色',
      items: [
        roleSpec('林知夏', {}, { id: 'lin', trigger: ['林知夏'] }),
        roleSpec('停用甲', {}, { id: 'off1', trigger: ['停用甲'], on: false }),
        ...filler,
      ],
    },
    {
      name: '地理环境',
      items: [
        geoSpec('江南', { 介绍: '水乡' }, { id: 'g_root', trigger: ['江南'] }),
        geoSpec('青石镇', { 介绍: '古镇' }, { id: 'g_town', parent: 'g_root', trigger: ['青石镇'] }),
      ],
    },
    {
      name: '器物',
      items: [
        { id: 'w1', title: '青锋剑', fields: { 介绍: '随身佩剑' }, trigger: ['青锋剑'] },
      ],
    },
    {
      name: '人物关系',
      items: [
        { id: 'rel_w1_lin', title: '青锋剑—林知夏', rel: { kind: 'own', a: 'w1', b: 'lin' } },
      ],
    },
  ]);
  h.ctx.chat = [
    { is_user: true, mes: filler.map((_, i) => '路人' + (i + 1)).join(' ') },
  ];
  h.meta.sjda_story = JSON.stringify({
    scene: { time: '黄昏', place: '江南/青石镇', present: ['lin', 'off1'], note: '', at: Date.now() },
    sceneLog: [], next: { text: '', beats: [], keep: false, at: 0 }, nextLast: { text: '', beats: [], at: 0 },
    events: [], summaries: [], autoSum: false, autoSumAt: 0, sumCfg: {},
  });
  fire(h, 'GENERATION_AFTER_COMMANDS');
  const auto = autoOnly(h);
  check('scene.present 在场人物无触发也自动唤醒（不占 20 条配额）', auto.includes('- 林知夏'), auto.slice(0, 600));
  check('scene.present 停用人物不唤醒', !auto.includes('- 停用甲'));
  check('scene.place 精确路径唤醒当前地点及地理祖先链', auto.includes('- 青石镇') && auto.includes('- 江南'));
  check('在场人物的专属器物经隐式跟随自动连带唤醒', auto.includes('- 青锋剑'));

  // 关闭 sceneWake → 恢复旧行为（不唤醒林知夏/青石镇）
  const st = JSON.parse(h.meta.sjda_story);
  st.sceneWake = false;
  h.meta.sjda_story = JSON.stringify(st);
  fire(h, 'GENERATION_AFTER_COMMANDS');
  const autoOff = autoOnly(h);
  check('关闭 sceneWake 后不再自动唤醒在场人物与地点', !autoOff.includes('- 林知夏') && !autoOff.includes('- 青石镇'), autoOff.slice(0, 400));
}

done();
