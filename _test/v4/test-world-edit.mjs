import assert from 'node:assert/strict';
import { HIGH_RISK_REASONS, OP_TYPES, USER_TOKEN } from '../../src/core/constants.js';
import {
  createEmptyOpsLog,
  createEmptyState,
  createEntity,
  createSettingGoal,
  floorKeyOf,
} from '../../src/core/schema.js';
import { applyFloorBatch, rebuildFromChat } from '../../src/core/event-sourcing.js';
import {
  WE_OPEN_RE,
  buildSettingGoalBlock,
  buildWorldEditRuleBlock,
  buildWorldEditStaticProtocol,
  compileWorldEditToBatch,
  countCategoryEntities,
  extractWorldEditBlock,
  getGoalProgress,
  isGoalAlive,
  parseWorldEditLines,
  stripWorldEdit,
} from '../../src/core/world-edit.js';
import { createWorldEditDisplayHider } from '../../src/runtime/display-hide.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log('=== [v5] test-world-edit.mjs ===');

test('stripWorldEdit: aliases, fullwidth tags, </tableEdit>, and streaming tail', () => {
  const cases = [
    '正文前。\n<world_edit>\n+ 人物｜老周｜掌柜\n</world_edit>\n正文后。',
    '正文。\n<world-edit>\n+ 人物｜老周｜掌柜\n</world-edit>',
    '正文。\n<世界编辑>\n+ 人物｜老周｜掌柜\n</世界编辑>',
    '正文。\n<设定编辑>\n+ 人物｜老周｜掌柜\n</设定编辑>',
    '正文。\n＜world_edit＞\n+ 人物｜老周｜掌柜\n＜/world_edit＞',
    '正文。</tableEdit><world_edit>\n+ 人物｜老周｜掌柜\n</world_edit>',
  ];
  for (const raw of cases) {
    const clean = stripWorldEdit(raw);
    assert.ok(!WE_OPEN_RE.test(clean), `tag leaked in: ${clean}`);
    assert.ok(clean.includes('正文'));
  }
  assert.ok(stripWorldEdit(cases[5]).includes('</tableEdit>'));

  const streaming = '雨夜中他推开门。\n<world_edit>\n+ 角色｜阿青｜还没写完';
  assert.equal(stripWorldEdit(streaming, { streaming: false }), streaming);
  assert.equal(stripWorldEdit(streaming, { streaming: true }), '雨夜中他推开门。');
});

test('extractWorldEditBlock: single, multiple, unclosed, and closed+trailing unclosed', () => {
  const none = extractWorldEditBlock('普通正文没有区块');
  assert.deepEqual(none, { found: false, content: '', truncated: false });

  const one = extractWorldEditBlock('正文\n<world_edit>\n+ 角色｜林晚｜记者\n</world_edit>');
  assert.equal(one.found, true);
  assert.equal(one.truncated, false);
  assert.equal(one.content, '+ 角色｜林晚｜记者');

  const multi = extractWorldEditBlock('<world_edit>+ 角色｜甲｜一</world_edit>\n中\n<世界编辑>+ 角色｜乙｜二</世界编辑>');
  assert.equal(multi.found, true);
  assert.equal(multi.truncated, false);
  assert.equal(multi.content, '+ 角色｜甲｜一\n+ 角色｜乙｜二');

  const unclosed = extractWorldEditBlock('正文\n<world_edit>\n+ 角色｜丙｜截断了');
  assert.deepEqual(unclosed, { found: false, content: '', truncated: true });

  const tailTrunc = extractWorldEditBlock('<world_edit>+ 角色｜甲｜完</world_edit>\n<world_edit>+ 角色｜乙｜断');
  assert.equal(tailTrunc.found, true);
  assert.equal(tailTrunc.truncated, true);
  assert.equal(tailTrunc.content, '+ 角色｜甲｜完');
});

test('parseWorldEditLines: fullwidth symbols, pipe family, bracket cat, 2-part split, ~ semicolon, # hint', () => {
  const block = [
    '＋ [人物] 林晚 | 调查记者｜别名:小林',
    '～ 角色丨老周∣状态:受伤；位置:码头',
    '－ 器物¦锈钥匙',
    '＝ 老周│主角‖甲称:老友｜乙称:恩人',
    '？ 铁盒｜里面装的究竟是什么？',
    '！ 设定方向｜补齐医院医生｜达成',
    '+ 器物｜怀表：银壳旧表，刻着年份。',
    '# 注释或旧格式',
  ].join('\n');
  const parsed = parseWorldEditLines(block);
  assert.equal(parsed.ops.length, 7);
  assert.equal(parsed.ops[0].sym, '+');
  assert.equal(parsed.ops[0].parts[0], '人物');
  assert.equal(parsed.ops[0].parts[1], '林晚');
  assert.equal(parsed.ops[1].sym, '~');
  assert.equal(parsed.ops[2].sym, '-');
  assert.equal(parsed.ops[3].sym, '=');
  assert.equal(parsed.ops[4].sym, '?');
  assert.equal(parsed.ops[5].sym, '!');
  assert.equal(parsed.ops[6].parts[1], '怀表');
  assert.equal(parsed.ops[6].parts[2], '银壳旧表，刻着年份。');
  assert.equal(parsed.invalidLines.length, 1);
  assert.ok(parsed.invalidLines[0].why.includes('固定为 7 个核心分类'));
});

test('compileWorldEditToBatch + applyFloorBatch: quota, upsert, inline/USER_TOKEN rels, governance, questions, goals', () => {
  let state = createEmptyState();
  state.entities.ent_zhou = createEntity({ id: 'ent_zhou', catId: 'cat_char', name: '老周', summary: '港务局调度' });
  state.entities.ent_locked = createEntity({
    id: 'ent_locked',
    catId: 'cat_char',
    name: '陈院长',
    summary: '不可擅改',
    flags: { locked: true },
  });
  state.entities.ent_rule = createEntity({ id: 'ent_rule', catId: 'cat_rules', name: '午夜禁行', summary: '零点封港' });

  const chat = [{ is_user: true, mes: '开场' }, { is_user: false, mes: '回复' }];
  const fk = floorKeyOf(chat[1]);

  // 1) 无设定方向：默认新增上限 1 条，同名同分类 + 自动转更新不占额度，行内关系与主角关系生效
  const block1 = [
    '+ 人物｜老周｜港务局资深调度｜别名:老周头',
    '+ 人物｜林晚｜调查记者｜关系:老周（旧识）,主角（线人）',
    '+ 人物｜王科长｜超出默认额度',
    '~ 角色｜老周｜追加:左腿微跛；状态:警觉；位置:码头；名称:周伯；粘性:5；停用:否',
    '~ 角色｜陈院长｜追加:暗中收贿',
    '~ 世界规则｜午夜禁行｜追加:暴雨加严',
    '- 角色｜林晚',
    '~ 角色｜不存在的人｜状态:离线',
  ].join('\n');

  const b1 = compileWorldEditToBatch(state, block1, { floorKey: fk, floorIndex: 1 });
  assert.ok(b1.blockedItems.some((x) => x.riskReason === HIGH_RISK_REASONS.QUOTA_EXCEEDED && x.op && x.op.name === '王科长'));
  assert.ok(b1.blockedItems.some((x) => x.riskReason === HIGH_RISK_REASONS.BLOCKED_LINE && x.rawLine.includes('不存在的人')));

  const r1 = applyFloorBatch(state, createEmptyOpsLog(), b1);
  state = r1.state;
  // 王科长未自动写入，但在 pendingQueue 中带 op，可人工直接采纳
  assert.equal(Object.values(state.entities).some((e) => e.name === '王科长'), false);
  assert.ok(state.pendingQueue.some((p) => p.riskReason === HIGH_RISK_REASONS.QUOTA_EXCEEDED && p.op && p.op.name === '王科长'));
  // 老周已更新并改名为周伯，保留别名/粘性/启用
  assert.equal(state.entities.ent_zhou.name, '周伯');
  assert.ok(state.entities.ent_zhou.canon.summary.includes('左腿微跛'));
  assert.ok(state.entities.ent_zhou.aliases.includes('老周头'));
  assert.equal(state.entities.ent_zhou.state.statusText, '警觉');
  assert.equal(state.entities.ent_zhou.state.locationText, '码头');
  assert.equal(state.entities.ent_zhou.meta.stickyHint, 5);
  assert.equal(state.entities.ent_zhou.flags.enabled, true);
  // 林晚已创建，并建立了与周伯及 USER_TOKEN 的双向关系
  const lin = Object.values(state.entities).find((e) => e.name === '林晚');
  assert.ok(lin, '林晚 should be created');
  const rels = Object.values(state.relations);
  assert.ok(rels.some((r) => (r.fromId === lin.id && r.toId === 'ent_zhou') || (r.toId === lin.id && r.fromId === 'ent_zhou')));
  assert.ok(rels.some((r) => (r.fromId === lin.id && r.toId === USER_TOKEN) || (r.toId === lin.id && r.fromId === USER_TOKEN)));
  // 锁定/规则/删除一律进待确认
  assert.ok(state.pendingQueue.some((p) => p.riskReason === HIGH_RISK_REASONS.LOCKED && p.targetId === 'ent_locked'));
  assert.ok(state.pendingQueue.some((p) => p.riskReason === HIGH_RISK_REASONS.WORLD_RULE && p.targetId === 'ent_rule'));
  assert.ok(state.pendingQueue.some((p) => p.riskReason === HIGH_RISK_REASONS.DELETE && p.targetId === lin.id));

  // 1b) ? 提问行每轮最多保留 3 条
  const block1q = [
    '？ 铁匣｜究竟是谁留下的？',
    '？ 暗号｜来源为何？',
    '？ 钥匙｜能否打开三号柜？',
    '？ 第四问｜应被截断忽略？',
  ].join('\n');
  const b1q = compileWorldEditToBatch(state, block1q, { floorKey: 'fk1q', floorIndex: 2 });
  assert.equal(b1q.questions.length, 3, 'questions must be capped at 3 per turn');

  // 2) 有活跃设定方向：单轮新增放宽至 3 条，build 自动达标，modify 自动达成，! 模糊匹配 auto 达成
  const baseChar = countCategoryEntities(state, '角色');
  const gBuild = createSettingGoal({ id: 'g_b', kind: 'build', cat: '角色', need: 3, base: baseChar, text: '补充 3 名新角色' });
  const gMod = createSettingGoal({ id: 'g_m', kind: 'modify', target: '周伯', text: '补写周伯的年轻往事' });
  const gAuto = createSettingGoal({ id: 'g_a', kind: 'auto', text: '完善码头夜班暗线' });
  state.goals[gBuild.id] = gBuild;
  state.goals[gMod.id] = gMod;
  state.goals[gAuto.id] = gAuto;

  const block2 = [
    '+ 角色｜甲医生｜急诊主刀',
    '+ 角色｜乙护士｜夜班护士长',
    '+ 角色｜丙保安｜门卫队长',
    '+ 角色｜丁路人｜超额第四条',
    '~ 角色｜周伯｜追加:年轻时曾在远洋货轮掌舵。',
    '! 设定方向｜完善码头夜班暗线｜达成',
  ].join('\n');
  const b2 = compileWorldEditToBatch(state, block2, { floorKey: 'fk2', floorIndex: 3 });
  assert.equal(b2.blockedItems.filter((x) => x.riskReason === HIGH_RISK_REASONS.QUOTA_EXCEEDED).length, 1);
  const r2 = applyFloorBatch(state, r1.opsLog, b2);
  assert.equal(r2.state.goals.g_b.done, true, 'build goal auto-completes when added >= need');
  assert.equal(r2.state.goals.g_m.done, true, 'modify goal auto-completes when target edited');
  assert.equal(r2.state.goals.g_a.done, true, 'auto goal completes via ! line');
  assert.equal(isGoalAlive(r2.state, r2.state.goals.g_b), false);
  assert.deepEqual(getGoalProgress(r2.state, r2.state.goals.g_b).added, 3);
});

test('prompt builders: static protocol, rule block quota 1 vs 3, setting_goal 3 kinds + 6000 cap', () => {
  const s = createEmptyState();
  const proto = buildWorldEditStaticProtocol();
  assert.ok(proto.includes('<world_edit>') && proto.includes('! 设定方向'));

  const rNoGoal = buildWorldEditRuleBlock(s);
  assert.ok(rNoGoal.includes('最多 1 条新增'));

  s.entities.e_long = createEntity({
    id: 'e_long',
    catId: 'cat_char',
    name: '长文档角色',
    summary: '甲'.repeat(3500),
  });
  s.entities.e_long2 = createEntity({
    id: 'e_long2',
    catId: 'cat_char',
    name: '第二长文档角色',
    summary: '乙'.repeat(3500),
  });
  s.entities.e_long3 = createEntity({
    id: 'e_long3',
    catId: 'cat_char',
    name: '第三长文档角色',
    summary: '丙'.repeat(3500),
  });
  s.goals.gb = createSettingGoal({ id: 'gb', kind: 'build', cat: '角色', need: 2, base: 3, text: '新增角色' });
  s.goals.gm = createSettingGoal({ id: 'gm', kind: 'modify', target: '长文档角色', text: '润色简介' });
  s.goals.ga = createSettingGoal({ id: 'ga', kind: 'auto', text: '确立新势力' });

  const rWithGoal = buildWorldEditRuleBlock(s);
  assert.ok(rWithGoal.includes('最多 3 条新增'));

  const goalBlock = buildSettingGoalBlock(s);
  assert.ok(goalBlock.includes('<setting_goal>'));
  assert.ok(goalBlock.includes('要新增 2 条'));
  assert.ok(goalBlock.includes('改「角色」「长文档角色」'));
  assert.ok(goalBlock.includes('自动判断'));
  assert.ok(goalBlock.includes('未列出'), 'should truncate context text beyond 6000 chars');
});

test('createWorldEditDisplayHider: DOM hide, streaming tail, fp dedup, restore without mutating chat.mes', () => {
  const rawMes = '雨声淅沥。\n<world_edit>\n+ 角色｜阿岚｜茶客\n</world_edit>';
  const chat = [{ is_user: false, name: 'AI', is_system: false, mes: rawMes }];
  let formatCalls = 0;
  const ctx = {
    chat,
    messageFormatting(text) {
      formatCalls += 1;
      return `<p>${text}</p>`;
    },
  };
  const mesTextEl = {
    dataset: {},
    innerHTML: `<p>${rawMes}</p>`,
    textContent: rawMes,
    querySelectorAll() { return []; },
  };
  const node = {
    getAttribute(k) { return k === 'mesid' ? '0' : null; },
    querySelector(sel) { return sel === '.mes_text' ? mesTextEl : null; },
  };
  const doc = {
    getElementById() { return null; },
    querySelector(sel) {
      return sel === '#chat .mes[mesid="0"] .mes_text' ? mesTextEl : null;
    },
    querySelectorAll(sel) {
      return sel === '#chat .mes[mesid]' ? [node] : [];
    },
  };

  const hider = createWorldEditDisplayHider({
    host: { getContext: () => ctx },
    doc,
    isEnabled: () => true,
  });

  assert.equal(hider.hideOneMessage(0, { streaming: false }), true);
  assert.equal(chat[0].mes, rawMes, 'chat[0].mes must NEVER be mutated');
  assert.ok(!mesTextEl.innerHTML.includes('<world_edit>'));
  assert.ok(mesTextEl.innerHTML.includes('雨声淅沥。'));
  assert.equal(formatCalls, 1);

  // Sync textContent to verify wb4HideFp dedup prevents redundant redraw
  mesTextEl.textContent = '雨声淅沥。';
  assert.equal(hider.hideOneMessage(0, { streaming: false }), false);
  assert.equal(formatCalls, 1);

  // Streaming unclosed tail hide
  const streamText = '门开了。\n<world_edit>\n+ 角色｜影';
  chat[0].mes = streamText;
  assert.equal(hider.hideOneMessage(0, { streaming: true, overrideMes: streamText }), true);
  assert.equal(mesTextEl.innerHTML, '<p>门开了。</p>');

  // Teardown restores raw message
  chat[0].mes = rawMes;
  hider.teardown();
  assert.equal(mesTextEl.dataset.wb4HideFp, undefined);
  assert.equal(mesTextEl.innerHTML, `<p>${rawMes}</p>`);
});

test('chronicle & thread syntax: + 编年史, +/~ 伏笔/线索/任务/谜团, quotas, 历史 separation, rollback & prompts', () => {
  let state = createEmptyState();
  state.entities.ent_zhou = createEntity({ id: 'ent_zhou', catId: 'cat_char', name: '老周', summary: '调度员' });
  state.entities.ent_dock = createEntity({ id: 'ent_dock', catId: 'cat_geo', name: '旧码头', summary: '货运码头' });
  const chat = [
    { is_user: true, mes: '走吧' },
    { is_user: false, mes: '码头夜谈' },
  ];
  const fk = floorKeyOf(chat[1]);

  // 1) + 编年史 + 4 种 thread 前缀 + + 历史（仍走实体 cat_history）均不抢占实体额度
  const block1 = [
    '+ 编年史｜码头夜谈｜沈砚与主角核对旧账｜时间:子夜｜地点:旧码头｜人物:老周,主角｜秘密:是｜知情:老周,主角',
    '+ 伏笔｜旧怀表｜表盖松动｜关联:老周',
    '+ 线索｜潮湿船票｜夹在柜台缝隙',
    '+ 历史｜1995年旧火｜厂区曾失火',
    '+ 角色｜阿福｜茶摊伙计',
  ].join('\n');
  const b1 = compileWorldEditToBatch(state, block1, { floorKey: fk, floorIndex: 1 });
  assert.equal(b1.blockedItems.filter((x) => x.riskReason === HIGH_RISK_REASONS.BLOCKED_LINE).length, 0, `unexpected BLOCKED_LINE: ${JSON.stringify(b1.blockedItems)}`);
  assert.ok(b1.blockedItems.some((x) => x.riskReason === HIGH_RISK_REASONS.QUOTA_EXCEEDED && x.op && x.op.name === '阿福'), 'second entity 阿福 should hit QUOTA_EXCEEDED after + 历史');
  // 历史 + 阿福 共 2 个实体新增，第 2 个实体阿福超出无目标默认 1 条上限（验证编年史/伏笔不占额度，历史占实体额度）
  const r1 = applyFloorBatch(state, createEmptyOpsLog(), b1);
  state = r1.state;
  const ev = state.chronicle.events.find((e) => e.title === '码头夜谈');
  assert.ok(ev, 'chronicle event should be created');
  assert.equal(ev.floorIndex, 1);
  assert.equal(ev.inWorldTime, '子夜');
  assert.equal(ev.locationId, 'ent_dock');
  assert.deepEqual(ev.participants || ev.participantIds, ['ent_zhou', USER_TOKEN]);
  assert.equal(ev.visibility, 'secret');
  assert.deepEqual(ev.knownBy, ['ent_zhou', USER_TOKEN]);
  assert.ok(Object.values(state.threads).some((t) => t.title === '旧怀表' && t.kind === 'foreshadow' && t.relatedEntityIds.includes('ent_zhou')));
  assert.ok(Object.values(state.threads).some((t) => t.title === '潮湿船票' && t.kind === 'clue'));
  assert.ok(Object.values(state.entities).some((e) => e.name === '1995年旧火' && e.catId === 'cat_history'), '+ 历史 must stay in cat_history entities');
  assert.ok(!state.chronicle.events.some((e) => e.title === '1995年旧火'), '+ 历史 must NOT enter chronicle.events');

  // 2) 验证 + 编年史 / + 伏笔 单独出现时不占默认 1 条实体额度，同时 + 角色 可正常创建
  const chat2 = [...chat, { is_user: true, mes: '继续' }, { is_user: false, mes: '二楼' }];
  const fk2 = floorKeyOf(chat2[3]);
  const block2 = [
    '+ 编年史｜铁门开启｜打开旧仓库铁门',
    '+ 任务｜寻找账册｜需在天亮前找到底账',
    '+ 谜团｜无名纸条｜桌缝里的警告纸条',
    '+ 角色｜守夜人｜值守仓库的老头',
    '~ 伏笔｜旧怀表｜进展:表盖刻有林字；状态:已解',
    '~ 伏笔｜不存在线索｜状态:已解',
  ].join('\n');
  const b2 = compileWorldEditToBatch(state, block2, { floorKey: fk2, floorIndex: 3 });
  // 2 个 thread 新建已满（任务+谜团），第 3 条 ~ 伏笔｜旧怀表 会超每轮 2 条伏笔上限 -> 测一下分开跑
  assert.ok(b2.blockedItems.some((x) => x.riskReason === HIGH_RISK_REASONS.BLOCKED_LINE && x.note.includes('伏笔/线索记录上限')));
  const r2 = applyFloorBatch(state, r1.opsLog, b2);
  state = r2.state;
  assert.ok(Object.values(state.entities).some((e) => e.name === '守夜人'), 'chronicle/thread lines must NOT consume entity creation quota');
  assert.ok(Object.values(state.threads).some((t) => t.title === '寻找账册' && t.kind === 'quest'));
  assert.ok(Object.values(state.threads).some((t) => t.title === '无名纸条' && t.kind === 'mystery'));

  // 3) ~ 伏笔 推进与完结 + 不存在的 ~ 伏笔 被拦截
  const chat3 = [...chat2, { is_user: true, mes: '核查' }, { is_user: false, mes: '三楼' }];
  const fk3 = floorKeyOf(chat3[5]);
  const block3 = [
    '~ 伏笔｜旧怀表｜进展:表盖刻有林字；状态:已解',
    '~ 伏笔｜不存在线索｜状态:已解',
  ].join('\n');
  const b3 = compileWorldEditToBatch(state, block3, { floorKey: fk3, floorIndex: 5 });
  assert.ok(b3.blockedItems.some((x) => x.riskReason === HIGH_RISK_REASONS.BLOCKED_LINE && x.rawLine.includes('不存在线索')));
  const r3 = applyFloorBatch(state, r2.opsLog, b3);
  const watch = Object.values(r3.state.threads).find((t) => t.title === '旧怀表');
  assert.equal(watch.status, 'resolved');
  assert.ok(watch.progress.some((p) => p.note.includes('表盖刻有林字')));

  // 4) 单轮 3 条编年史 -> 前 2 条生效，第 3 条拦截
  const bCap = compileWorldEditToBatch(r3.state, [
    '+ 编年史｜事件甲｜甲经过',
    '+ 事件｜事件乙｜乙经过',
    '+ 大事记｜事件丙｜丙经过',
  ].join('\n'), { floorKey: 'fk_cap', floorIndex: 7 });
  assert.equal(bCap.ops.filter((o) => o.op === OP_TYPES.CHRONICLE_APPEND).length, 2);
  assert.ok(bCap.blockedItems.some((x) => x.riskReason === HIGH_RISK_REASONS.BLOCKED_LINE && x.note.includes('编年史记录上限')));

  // 5) 删楼回滚：移除第 5 层与第 1 层 -> 对应进度/事件/伏笔精确回退
  const rb1 = rebuildFromChat(r3.opsLog, chat2, r3.state);
  assert.equal(Object.values(rb1.state.threads).find((t) => t.title === '旧怀表').status, 'active');
  const rb2 = rebuildFromChat(rb1.opsLog, [{ is_user: true, mes: '开场' }], rb1.state);
  assert.equal(rb2.state.chronicle.events.length, 0);
  assert.equal(Object.keys(rb2.state.threads).length, 0);

  // 6) 提示词协议与贴身规则包含编年史与伏笔
  const proto = buildWorldEditStaticProtocol();
  const rule = buildWorldEditRuleBlock(createEmptyState());
  assert.ok(proto.includes('编年史') && proto.includes('伏笔'));
  assert.ok(rule.includes('编年史') && rule.includes('伏笔'));
});

test('v5.0.2: full state fields (+, upsert, ~), fantasy schema mapping, shorthand, backticks/lists/code-fence & d0 rule checklist', () => {
  // 1) 代码围栏剥离与反引号/列表前缀容错
  const fenced = '雨夜对话。\n```xml\n<world_edit>\n+ 角色｜阿青｜店小二\n</world_edit>\n```\n结束。';
  const stripped = stripWorldEdit(fenced);
  assert.ok(!stripped.includes('```') && !stripped.includes('<world_edit>') && stripped.includes('雨夜对话') && stripped.includes('结束。'));

  const parsedFmt = parseWorldEditLines([
    '`+ 角色｜甲｜描述甲`',
    '- + 角色｜乙｜描述乙',
    '* ~ 角色｜甲｜情绪:警惕',
    '1. - 角色｜乙',
    '~ 角色｜甲情绪:愤怒',
  ].join('\n'));
  assert.equal(parsedFmt.invalidLines.length, 0);
  assert.equal(parsedFmt.ops[0].sym, '+');
  assert.equal(parsedFmt.ops[1].sym, '+');
  assert.equal(parsedFmt.ops[2].sym, '~');
  assert.equal(parsedFmt.ops[3].sym, '-');
  assert.equal(parsedFmt.ops[4].sym, '~');
  assert.equal(parsedFmt.ops[4].parts[1], '甲');

  // 2) + 新建、+ 同名 upsert 与 ~ 更新完整状态字段（不污染 canon.summary）
  let state = createEmptyState();
  state.stateFieldsSchema = [
    { key: 'location', label: '位置' },
    { key: 'realm', label: '境界/修为' },
    { key: 'condition', label: '灵力/伤势' },
    { key: 'mood', label: '情绪' },
    { key: 'outfit', label: '装束' },
    { key: 'holding', label: '随身物品' },
  ];
  const bCreate = compileWorldEditToBatch(state,
    '+ 角色｜陆青｜外门弟子｜位置:丹房｜状态:值守；境界:练气七层；伤势:轻微烫伤；情绪:警惕；装束:青灰道袍；持物:药杵,玉瓶；获得:令牌',
    { floorKey: 'fk_s1', floorIndex: 1 }
  );
  assert.equal(bCreate.blockedItems.filter((x) => x.riskReason === HIGH_RISK_REASONS.BLOCKED_LINE).length, 0);
  const rCreate = applyFloorBatch(state, createEmptyOpsLog(), bCreate);
  state = rCreate.state;
  const bCreate2 = compileWorldEditToBatch(state,
    '+ 角色｜阿木｜杂役｜获得:扫帚；失去:无用',
    { floorKey: 'fk_s1b', floorIndex: 2 }
  );
  assert.equal(bCreate2.blockedItems.filter((x) => x.riskReason === HIGH_RISK_REASONS.BLOCKED_LINE).length, 0);
  const rCreate2 = applyFloorBatch(state, rCreate.opsLog, bCreate2);
  state = rCreate2.state;
  const amu = Object.values(state.entities).find((e) => e.name === '阿木');
  assert.ok(amu);
  assert.deepEqual(amu.state.inventory, ['扫帚']);
  const lu = Object.values(state.entities).find((e) => e.name === '陆青');
  assert.ok(lu);
  assert.equal(lu.canon.summary, '外门弟子', 'state fields must NOT leak into canon.summary');
  assert.equal(lu.state.locationText, '丹房');
  assert.equal(lu.state.statusText, '值守');
  assert.equal(lu.state.fields.realm, '练气七层');
  assert.equal(lu.state.fields.condition, '轻微烫伤');
  assert.equal(lu.state.fields.mood, '警惕');
  assert.equal(lu.state.fields.outfit, '青灰道袍');
  assert.deepEqual(lu.state.inventory, ['药杵', '玉瓶', '令牌']);

  // + 同名同分类 upsert & ~ 省略分类简写 & - 省略分类删除
  const bUp = compileWorldEditToBatch(state, [
    '+ 角色｜陆青｜外门药房弟子｜情绪:恼火；失去:玉瓶；获得:残缺丹方',
    '~ 陆青｜修为:练气八层；装束:沾灰道袍',
    '- 阿木',
  ].join('\n'), { floorKey: 'fk_s2', floorIndex: 3 });
  assert.equal(bUp.blockedItems.filter((x) => x.riskReason === HIGH_RISK_REASONS.BLOCKED_LINE).length, 0, JSON.stringify(bUp.blockedItems));
  const rUp = applyFloorBatch(state, rCreate2.opsLog, bUp);
  const lu2 = rUp.state.entities[lu.id];
  assert.equal(lu2.canon.summary, '外门药房弟子');
  assert.equal(lu2.state.fields.mood, '恼火');
  assert.equal(lu2.state.fields.realm, '练气八层');
  assert.equal(lu2.state.fields.outfit, '沾灰道袍');
  assert.deepEqual(lu2.state.inventory, ['药杵', '令牌', '残缺丹方']);
  assert.ok(rUp.state.pendingQueue.some((p) => p.riskReason === HIGH_RISK_REASONS.DELETE && p.targetName === '阿木'));

  // 3) buildWorldEditRuleBlock 含示例、动态题材字段名、设定方向清单与警示
  rUp.state.goals.gb = createSettingGoal({ id: 'gb', kind: 'build', cat: '角色', need: 2, base: 1, text: '补充两位外门师兄' });
  rUp.state.goals.gm = createSettingGoal({ id: 'gm', kind: 'modify', target: '陆青', text: '补写身世' });
  rUp.state.goals.ga = createSettingGoal({ id: 'ga', kind: 'auto', text: '完善药房规矩' });
  const ruleWithGoals = buildWorldEditRuleBlock(rUp.state);
  assert.ok(ruleWithGoals.includes('<world_edit>') && ruleWithGoals.includes('</world_edit>'));
  assert.ok(ruleWithGoals.includes('境界/修为') && ruleWithGoals.includes('情绪') && ruleWithGoals.includes('装束'));
  assert.ok(ruleWithGoals.includes('只写在正文里不算落实设定'));
  assert.ok(ruleWithGoals.includes('补充两位外门师兄') && ruleWithGoals.includes('补写身世') && ruleWithGoals.includes('完善药房规矩'));
  assert.ok(ruleWithGoals.includes('! 设定方向｜方向原文｜达成'));
  assert.ok(ruleWithGoals.includes('最多 3 条新增'));
});

console.log(`ALL PASSED (${passed} tests)`);
