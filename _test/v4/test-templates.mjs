import assert from 'node:assert/strict';
import { KEYS, USER_TOKEN } from '../../src/core/constants.js';
import {
  createChronicleChapter,
  createChronicleEvent,
  createEmptyState,
  createEntity,
  createRelation,
  createSettingGoal,
  createThread,
} from '../../src/core/schema.js';
import {
  bindTemplateToPersona,
  checkPersonaTemplateNotice,
  createEmptyItemSnippetLib,
  createEmptyTemplateLib,
  createTemplateEntry,
  deleteTemplate,
  exportTemplatesBundle,
  extractSubsetForTemplate,
  findTemplateForPersona,
  getCurrentPersona,
  hasWorldContent,
  importTemplatesBundle,
  listStPersonas,
  mergeItemSnippetIntoState,
  mergeWorldStates,
  normalizeTemplateLib,
  renameTemplate,
  resolveAutoMountTemplate,
  sanitizeTemplateState,
  setDefaultTemplate,
  unbindTemplatePersona,
  upsertTemplate,
} from '../../src/core/templates.js';
import { createWorldBaseV4Runtime } from '../../src/runtime/app.js';
import * as templatesView from '../../src/ui/views/templates.js';

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log('=== [v4] test-templates.mjs ===');

function makeRuntimeEnv(initial = {}) {
  const listeners = new Map();
  const injections = {};
  const chat_metadata = initial.chatMetadata || {};
  const globalStore = initial.globalStore || {};
  let chatId = initial.chatId !== undefined ? initial.chatId : 'chat_1';
  let name1 = initial.name1 !== undefined ? initial.name1 : '白鹭';
  let user_avatar = initial.user_avatar !== undefined ? initial.user_avatar : 'bailu.png';
  const powerUserSettings = initial.powerUserSettings !== undefined
    ? initial.powerUserSettings
    : {
      personas: { 'bailu.png': '白鹭', 'qingniao.png': '青鸟' },
      persona_descriptions: { 'bailu.png': { title: '主角一号' } },
    };
  const hasGlobal = initial.hasGlobal !== false;

  const fakeST = {
    getContext: () => ({
      chatMetadata: chat_metadata,
      chat: initial.chat || [],
      chatId,
      getCurrentChatId: () => chatId,
      name1,
      user_avatar,
      powerUserSettings,
      event_types: {
        MESSAGE_SENT: 'message_sent',
        MESSAGE_RECEIVED: 'message_received',
        MESSAGE_SWIPED: 'message_swiped',
        MESSAGE_EDITED: 'message_edited',
        MESSAGE_DELETED: 'message_deleted',
        CHAT_CHANGED: 'chat_changed',
        CHAT_LOADED: 'chat_loaded',
        CHAT_CREATED: 'chat_created',
        PERSONA_CHANGED: 'persona_changed',
        CHARACTER_MESSAGE_RENDERED: 'character_message_rendered',
        GENERATION_ENDED: 'generation_ended',
      },
      extension_prompt_types: { NONE: -1, IN_PROMPT: 0, IN_CHAT: 1, BEFORE_PROMPT: 2 },
      eventSource: {
        on(ev, cb) { listeners.set(ev, [...(listeners.get(ev) || []), cb]); },
        removeListener(ev, cb) { listeners.set(ev, (listeners.get(ev) || []).filter((x) => x !== cb)); },
      },
      ...(hasGlobal ? {
        accountStorage: {
          getItem: (k) => (k in globalStore ? globalStore[k] : null),
          setItem: (k, v) => { globalStore[k] = String(v); },
        },
      } : {}),
      setExtensionPrompt(key, val, pos, depth, scan) {
        injections[key] = { val, pos, depth, scan };
      },
      saveMetadata() {},
      saveSettingsDebounced() {},
    }),
  };

  const rt = createWorldBaseV4Runtime({ getST: () => fakeST, autosaveDelay: 20 });
  return {
    rt,
    chat_metadata,
    globalStore,
    injections,
    listeners,
    setChatId: (v) => { chatId = v; },
    setPersona: (n, a) => { name1 = n; user_avatar = a; },
    emit: async (ev, ...args) => {
      for (const cb of listeners.get(ev) || []) await cb(...args);
    },
  };
}

await test('1. CRUD, state sanitization, and hasWorldContent checks', () => {
  const dirty = createEmptyState();
  assert.equal(hasWorldContent(dirty), false);
  dirty.entities.e1 = createEntity({ id: 'e1', catId: 'cat_char', name: '林晚', heat: { lastMentionFloor: 9, lastSceneFloor: 8 } });
  dirty.entities.e1.state.updatedAtFloor = 7;
  dirty.pendingQueue = [{ id: 'p1', op: { op: 'entity_create', name: '临时' } }];
  dirty.director.note = { at: 5, text: '临时指令' };
  dirty.director.godMode = { on: true, offFrom: -1 };
  assert.equal(hasWorldContent(dirty), true);

  const clean = sanitizeTemplateState(dirty);
  assert.equal(clean.pendingQueue.length, 0);
  assert.equal(clean.director.note, null);
  assert.equal(clean.director.godMode.on, false);
  assert.equal(clean.entities.e1.heat.lastMentionFloor, -1);
  assert.equal(clean.entities.e1.state.updatedAtFloor, -1);

  let lib = createEmptyTemplateLib();
  const add1 = upsertTemplate(lib, createTemplateEntry({ id: 't1', name: '校园', state: clean }));
  assert.equal(add1.ok, true);
  lib = add1.lib;
  assert.equal(upsertTemplate(lib, createTemplateEntry({ id: 't2', name: '校园' })).ok, false, 'duplicate name rejected');
  lib = renameTemplate(lib, 't1', '现代校园').lib;
  assert.equal(lib.list[0].name, '现代校园');
  lib = setDefaultTemplate(lib, 't1').lib;
  assert.equal(lib.defaultId, 't1');
  lib = setDefaultTemplate(lib, 't1').lib;
  assert.equal(lib.defaultId, '', 'toggle default again clears defaultId');
  lib = setDefaultTemplate(lib, 't1').lib;
  lib = deleteTemplate(lib, 't1').lib;
  assert.equal(lib.list.length, 0);
  assert.equal(lib.defaultId, '');
});

await test('2. Persona binding: 1-to-1 dedup, name-first/avatar-fallback, rename recovery & conflict resolution', () => {
  const sA = createEmptyState();
  sA.entities.a = createEntity({ id: 'a', catId: 'cat_char', name: '白鹭专属' });
  const sB = createEmptyState();
  sB.entities.b = createEntity({ id: 'b', catId: 'cat_char', name: '青鸟专属' });

  let lib = normalizeTemplateLib({
    v: 4,
    list: [
      { id: 'tA', name: '模板A', state: sA, persona: { name: '白鹭', avatar: 'bailu.png' } },
      { id: 'tB', name: '模板B', state: sB, persona: { name: '白鹭', avatar: 'bailu.png' } },
    ],
  });
  assert.ok(lib.list[0].persona && !lib.list[1].persona, 'dirty lib dedups to one template per persona');

  // 改绑自动解绑旧模板
  const rebind = bindTemplateToPersona(lib, 'tB', { name: '白鹭', avatar: 'bailu.png' });
  assert.equal(rebind.ok, true);
  assert.equal(rebind.unboundName, '模板A');
  assert.equal(rebind.lib.list[0].persona, null);
  assert.equal(rebind.lib.list[1].persona.name, '白鹭');

  // 复原 A->白鹭, B->青鸟，验证名字优先与头像兜底
  lib = bindTemplateToPersona(rebind.lib, 'tA', { name: '白鹭', avatar: 'bailu.png' }).lib;
  lib = bindTemplateToPersona(lib, 'tB', { name: '青鸟', avatar: 'cross.png' }).lib;

  // 名字与头像指向不同模板 -> 必须听名字
  assert.equal(findTemplateForPersona(lib, { name: '白鹭', avatar: 'cross.png' }).id, 'tA');
  // 改名后名字失配 -> 头像兜底找回
  assert.equal(findTemplateForPersona(lib, { name: '白鹭改名了', avatar: 'bailu.png' }).id, 'tA');

  lib = unbindTemplatePersona(lib, 'tA').lib;
  assert.equal(findTemplateForPersona(lib, { name: '白鹭', avatar: 'bailu.png' }), null);

  // ST Persona 列表与无 registry 降级
  const ctx = {
    name1: '白鹭',
    user_avatar: 'bailu.png',
    powerUserSettings: {
      personas: { 'bailu.png': '白鹭', 'qingniao.png': '青鸟' },
      persona_descriptions: { 'qingniao.png': { title: '剑客' } },
    },
  };
  const cur = getCurrentPersona(ctx);
  assert.equal(cur.avatar, 'bailu.png');
  assert.equal(cur.hasRegistry, true);
  const list = listStPersonas(ctx);
  assert.equal(list[0].isCurrent, true);
  assert.equal(list[0].name, '白鹭');
  assert.equal(list[1].title, '剑客');

  const noReg = getCurrentPersona({ name1: '孤星' });
  assert.equal(noReg.name, '孤星');
  assert.equal(noReg.hasRegistry, false);

  // 优先级：人物专属 > 默认
  const tLib = normalizeTemplateLib({
    v: 4,
    defaultId: 'tB',
    list: [
      { id: 'tA', name: '模板A', state: sA, persona: { name: '白鹭', avatar: 'bailu.png' } },
      { id: 'tB', name: '模板B', state: sB },
    ],
  });
  assert.equal(resolveAutoMountTemplate(tLib, { name: '白鹭', avatar: '' }).reason, 'persona');
  assert.equal(resolveAutoMountTemplate(tLib, { name: '路人', avatar: '' }).reason, 'default');
});

await test('3. Runtime auto-mount, noauto opt-out, !isChatReady guard, persona switch notice & reversible snapshot', async () => {
  const sA = createEmptyState();
  sA.entities.a = createEntity({ id: 'a', catId: 'cat_char', name: '白鹭设定' });
  const sB = createEmptyState();
  sB.entities.b = createEntity({ id: 'b', catId: 'cat_char', name: '青鸟设定' });

  const env = makeRuntimeEnv({
    chatId: '', // 未就绪
    globalStore: {
      [KEYS.GLOBAL_TEMPLATES]: JSON.stringify(normalizeTemplateLib({
        v: 4,
        list: [
          { id: 'tA', name: '白鹭模板', state: sA, persona: { name: '白鹭', avatar: 'bailu.png' } },
          { id: 'tB', name: '青鸟模板', state: sB, persona: { name: '青鸟', avatar: 'qingniao.png' } },
        ],
      })),
    },
  });
  env.rt.activate();
  assert.equal(env.chat_metadata[KEYS.CHAT_STATE], undefined, 'MUST NOT write when chat is not ready');

  // 切换到空的新聊天 -> 自动挂载白鹭模板
  env.setChatId('chat_new_1');
  await env.emit('chat_changed');
  assert.ok(env.rt.getState().entities.a, 'persona-bound template auto-mounted on empty chat');
  assert.equal(env.chat_metadata[KEYS.CHAT_TPL_USED].id, 'tA');

  // 已有设定聊天切换 persona -> 绝不覆盖，且生成 personaNotice 提示条
  env.setPersona('青鸟', 'qingniao.png');
  await env.emit('persona_changed', 'qingniao.png');
  assert.ok(env.rt.getState().entities.a && !env.rt.getState().entities.b, 'existing chat MUST NOT be overwritten on persona switch');
  const notice = checkPersonaTemplateNotice({
    state: env.rt.getState(),
    lib: env.rt.getTemplateLib(),
    who: { name: '青鸟', avatar: 'qingniao.png' },
    tplUsed: env.chat_metadata[KEYS.CHAT_TPL_USED],
  });
  assert.equal(notice.template.id, 'tB');

  // 手动套用青鸟模板 -> 套前存了可逆快照，并更新 wb4_tpl_used
  assert.equal(env.rt.actions.applyTemplateToChat('tB'), true);
  assert.ok(env.rt.getState().entities.b && !env.rt.getState().entities.a);
  assert.equal(env.chat_metadata[KEYS.CHAT_TPL_USED].id, 'tB');
  const trash = env.chat_metadata[KEYS.CHAT_TRASH];
  assert.ok(trash && trash.snapshots.length >= 1, 'snapshot saved before overwriting chat');

  // 还原快照 -> 恢复白鹭设定，同时清空 wb4_tpl_used
  env.rt.actions.restoreSnapshot(trash.snapshots[0].id);
  assert.ok(env.rt.getState().entities.a);
  assert.equal(env.chat_metadata[KEYS.CHAT_TPL_USED], undefined);

  // 关闭本聊天自动挂载后清空状态 -> 重载不得再自动带入
  env.rt.actions.toggleChatNoAutoTemplate();
  assert.equal(env.chat_metadata[KEYS.CHAT_NO_AUTO_TPL], 1);
  delete env.chat_metadata[KEYS.CHAT_STATE];
  await env.emit('chat_changed');
  assert.equal(Object.keys(env.rt.getState().entities).length, 0, 'wb4_noauto must prevent auto-mount');

  // 导入旧版 JSON 必须被拒绝
  env.rt.actions.importWorldJson(JSON.stringify({ 分类: [] }));
  assert.equal(Object.keys(env.rt.getState().entities).length, 0);

  // 导入新版 JSON 必须清空 wb4_tpl_used
  env.chat_metadata[KEYS.CHAT_TPL_USED] = { id: 'tB', name: '青鸟模板' };
  env.rt.actions.importWorldJson(JSON.stringify(sB));
  assert.ok(env.rt.getState().entities.b);
  assert.equal(env.chat_metadata[KEYS.CHAT_TPL_USED], undefined);

  env.rt.teardown();
});

await test('4. Template edit mode works even without active chat and stays completely isolated from chat state', () => {
  const env = makeRuntimeEnv({ chatId: '' });
  env.rt.activate();

  const tpl = env.rt.actions.createBlankTemplate({ name: '提前搭建的世界' });
  assert.ok(tpl && tpl.id);
  assert.equal(env.rt.getEditingTemplate().id, tpl.id);

  // 在没有打开任何聊天的情况下增删条目、场景与关系
  env.rt.actions.updateScene({ locationName: '云顶茶寮' });
  const c1 = env.rt.actions.createEntityManual({ name: '阿青', catId: 'cat_char' });
  const c2 = env.rt.actions.createEntityManual({ name: '老茶头', catId: 'cat_char' });
  env.rt.actions.addRelationManual({ fromId: c1.id, toId: c2.id, labelAB: '常客', labelBA: '掌柜', group: '社会' });

  // 验证修改已写入全局模板库，且聊天元数据完全干净
  const saved = env.rt.getTemplateLib().list.find((t) => t.id === tpl.id);
  assert.equal(saved.state.scene.locationName, '云顶茶寮');
  assert.equal(Object.keys(saved.state.entities).length, 2);
  assert.equal(Object.keys(saved.state.relations).length, 1);
  assert.equal(env.chat_metadata[KEYS.CHAT_STATE], undefined, 'chat state must stay untouched during template editing');

  env.rt.actions.exitTemplateEditMode({ silent: true });
  assert.equal(env.rt.getEditingTemplate(), null);
  env.rt.teardown();
});

await test('5. Subset extraction, non-destructive item snippet merge, bundle export/import & unavailable storage fallback', () => {
  const s = createEmptyState();
  s.entities.c1 = createEntity({ id: 'c1', catId: 'cat_char', name: '林晚' });
  s.entities.c2 = createEntity({ id: 'c2', catId: 'cat_char', name: '陈建国' });
  s.entities.c3 = createEntity({ id: 'c3', catId: 'cat_char', name: '未勾选路人' });
  s.relations.r_keep = createRelation({ id: 'r_keep', fromId: 'c1', toId: 'c2', labelAB: '徒弟', labelBA: '师父' });
  s.relations.r_user = createRelation({ id: 'r_user', fromId: USER_TOKEN, toId: 'c1', labelAB: '朋友', labelBA: '朋友' });
  s.relations.r_drop = createRelation({ id: 'r_drop', fromId: 'c1', toId: 'c3', labelAB: '认识', labelBA: '认识' });

  const sub = extractSubsetForTemplate(s, ['c1', 'c2']);
  assert.equal(sub.entities.length, 2);
  assert.equal(sub.relations.length, 2, 'only relations with both endpoints kept (or __USER__) should be included');

  // 目标世界已存在「林晚」→ 合并必须跳过同名不覆盖，但新增陈建国并重连关系
  const target = createEmptyState();
  target.entities.exist_lin = createEntity({ id: 'exist_lin', catId: 'cat_char', name: '林晚', summary: '保留原设定' });
  const merged = mergeItemSnippetIntoState(target, sub);
  assert.equal(merged.addedEntities, 1);
  assert.equal(merged.skippedCount, 1);
  assert.equal(merged.addedRelations, 2);
  assert.equal(merged.state.entities.exist_lin.canon.summary, '保留原设定', 'existing entity must NEVER be overwritten');

  // 整库导出/导入（合并跳过同名，并拒绝旧版 JSON）
  const tplLib = normalizeTemplateLib({ v: 4, list: [{ id: 't1', name: '导出套', state: sub.state }] });
  const snipLib = { v: 4, list: [{ id: 'sn1', name: '导出片段', categories: [], entities: sub.entities, relations: sub.relations }] };
  const bundleText = JSON.stringify(exportTemplatesBundle(tplLib, snipLib));
  const imp1 = importTemplatesBundle(bundleText, createEmptyTemplateLib(), createEmptyItemSnippetLib());
  assert.equal(imp1.ok, true);
  assert.equal(imp1.addedTemplates, 1);
  assert.equal(imp1.addedSnippets, 1);

  const imp2 = importTemplatesBundle(bundleText, imp1.templates, imp1.snippets);
  assert.equal(imp2.addedTemplates, 0);
  assert.equal(imp2.skippedTemplates, 1);
  assert.equal(imp2.skippedSnippets, 1);

  const oldImp = importTemplatesBundle(JSON.stringify({ 分类: [] }), imp1.templates, imp1.snippets);
  assert.equal(oldImp.ok, false);

  // 全局存储不可用时的降级提示页面
  const unavailHtml = templatesView.render({ hasGlobalStorage: false });
  assert.ok(unavailHtml.includes('暂不可用'));
  assert.ok(unavailHtml.includes('不受影响'));
});

await test('6. v4.4.5: mergeWorldStates 4-collision idempotent rules & actions.importWorldJson merge mode', () => {
  const dst = createEmptyState();
  dst.scene.locationName = '城南茶馆';
  dst.entities.e_same = createEntity({ id: 'e_same', catId: 'cat_char', name: '沈砚', summary: '茶馆掌柜。' });
  dst.entities.e_diff = createEntity({ id: 'e_diff', catId: 'cat_char', name: '林晚', summary: '报社记者。' });
  dst.entities.e_body = createEntity({ id: 'e_body', catId: 'cat_item', name: '旧怀表', summary: '黄铜壳停摆怀表。' });
  dst.relations.r_exist = createRelation({ id: 'r_exist', fromId: 'e_same', toId: 'e_diff', labelAB: '熟人', labelBA: '熟人' });
  dst.chronicle.chapters.push(createChronicleChapter({ id: 'ch_1', title: '第一章', summary: '雨夜重逢', entityIds: ['e_same'] }));
  dst.threads.th_1 = createThread({ id: 'th_1', kind: 'clue', title: '旧信去向', relatedEntityIds: ['e_diff'] });
  dst.goals.g_1 = createSettingGoal({ id: 'g_1', kind: 'auto', text: '逐步揭示茶馆来历' });

  const src = createEmptyState();
  src.categories.push({ id: 'cat_custom_used', name: '民俗', role: 'other', fixed: false, isRuleCategory: false, order: 7 });
  src.categories.push({ id: 'cat_custom_empty', name: '空壳分类', role: 'other', fixed: false, isRuleCategory: false, order: 8 });
  src.scene.locationName = '不应该覆盖已有地点';
  src.scene.inWorldTime = '民国十二年秋';
  src.entities.s_same = createEntity({ id: 's_same', catId: 'cat_char', name: '沈砚', summary: '茶馆掌柜。' }); // ① 完全相同 -> 跳过并映射
  src.entities.s_diff = createEntity({ id: 's_diff', catId: 'cat_char', name: '林晚', summary: '另一位同名女医师。' }); // ② 同名异义 -> 两者都留
  src.entities.s_body = createEntity({ id: 's_body', catId: 'cat_other', name: '古董铜表', summary: '黄铜壳停摆怀表。' }); // ③ 跨分类同正文 -> 跳过
  src.entities.s_new = createEntity({ id: 's_new', catId: 'cat_custom_used', name: '送灯习俗', summary: '中秋河灯祭祖。' }); // ④ 全新 -> 按需建分类
  src.entities.s_empty_cat_dup = createEntity({ id: 's_empty_cat_dup', catId: 'cat_custom_empty', name: '重复表', summary: '黄铜壳停摆怀表。' });
  src.relations.sr_dup = createRelation({ id: 'sr_dup', fromId: 's_diff', toId: 's_same', labelAB: '熟人', labelBA: '熟人' }); // 与 e_same<->e_diff 不重复（因为 s_diff 是新建同名异义）
  src.relations.sr_same_rev = createRelation({ id: 'sr_same_rev', fromId: 's_same', toId: 'e_diff', labelAB: '熟人', labelBA: '熟人' }); // 已有关系 -> 去重
  src.relations.sr_new = createRelation({ id: 'sr_new', fromId: 's_same', toId: 's_new', labelAB: '熟知', labelBA: '传承' });
  src.chronicle.chapters.push(createChronicleChapter({ id: 'ch_dup', title: '第一章', summary: '雨夜重逢', entityIds: ['s_same'] }));
  src.chronicle.events.push(createChronicleEvent({ id: 'ev_new', floorIndex: 3, title: '河灯漂远', detail: '灯火熄于桥洞。', participantIds: ['s_same', 's_new'] }));
  src.threads.th_dup = createThread({ id: 'th_dup', kind: 'clue', title: '旧信去向' });
  src.threads.th_new = createThread({ id: 'th_new', kind: 'mystery', title: '熄灭的河灯', relatedEntityIds: ['s_new'] });
  src.goals.g_dup = createSettingGoal({ id: 'g_dup', kind: 'auto', text: '逐步揭示茶馆来历' });
  src.goals.g_new = createSettingGoal({ id: 'g_new', kind: 'auto', text: '拓展水乡民俗背景' });

  const m1 = mergeWorldStates(dst, src);
  assert.equal(m1.addedCategories, 1, 'only used custom category should be created (no empty shell)');
  assert.ok(!m1.state.categories.some((c) => c.name === '空壳分类'));
  assert.ok(m1.state.categories.some((c) => c.name === '民俗'));
  assert.equal(m1.skippedIdentical, 1);
  assert.equal(m1.keptNameConflicts, 1);
  assert.equal(m1.skippedDupBody, 2);
  assert.equal(m1.addedEntities, 2);
  assert.equal(m1.addedRelations, 2);
  assert.equal(m1.addedChapters, 0);
  assert.equal(m1.addedEvents, 1);
  assert.equal(m1.addedThreads, 1);
  assert.equal(m1.addedGoals, 1);
  assert.equal(m1.state.scene.locationName, '城南茶馆', 'existing scene field must not be overwritten');
  assert.equal(m1.state.scene.inWorldTime, '民国十二年秋', 'blank scene field should be filled');

  // 再次合并同一份 src 必须完全幂等（0 新增条目/关系/事件/线索/方向）
  const m2 = mergeWorldStates(m1.state, src);
  assert.equal(m2.addedEntities, 0, 'second merge must be idempotent');
  assert.equal(m2.addedRelations, 0);
  assert.equal(m2.addedEvents, 0);
  assert.equal(m2.addedThreads, 0);
  assert.equal(m2.addedGoals, 0);

  // 运行时 actions.importWorldJson({ mode: 'merge' })：保留现有设定、写快照、幂等去重
  const env = makeRuntimeEnv({ chatId: 'merge_chat_1' });
  env.rt.activate();
  const baseEnt = env.rt.actions.createEntityManual({ name: '沈砚', catId: 'cat_char', summary: '茶馆掌柜。' });
  assert.ok(baseEnt);
  const resMerge = env.rt.actions.importWorldJson(JSON.stringify(src), { mode: 'merge' });
  assert.ok(resMerge && resMerge.addedEntities >= 2);
  assert.ok(Object.values(env.rt.getState().entities).some((e) => e.name === '沈砚'));
  assert.ok(Object.values(env.rt.getState().entities).some((e) => e.name === '送灯习俗'));
  const trash = env.chat_metadata[KEYS.CHAT_TRASH];
  assert.ok(trash && trash.snapshots.some((sn) => sn.reason.includes('合并导入 JSON 前备份')));
  env.rt.teardown();
});

console.log(`ALL PASSED (${passed} tests)`);
