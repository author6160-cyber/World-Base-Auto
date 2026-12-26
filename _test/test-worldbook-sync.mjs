/* ============================================================
 * 世界基底（自动） · 原生世界书双模式（纯内存内置 + 旧版回退）零依赖测试
 * ------------------------------------------------------------
 * 不依赖 jsdom / Playwright，纯 Node 直接覆盖：
 *   Part A（ST 1.14+ 纯内存内置模式，含 WORLDINFO_ENTRIES_LOADED）：
 *     1. supportsMemoryWorldInfo 正反判定
 *     2. 启动零 saveWorldInfo / 零 updateWorldInfoList / 零建书 + 清空 4 个旧规则槽
 *     3. WORLDINFO_ENTRIES_LOADED 精确注入 5 条到 globalLore（逐字等于 books/frag/*.md，含双 ignore_budget）
 *     4. 单关 enableSpecial / enableWorldBase / 双关 / 关 builtinWorldInfo
 *     5. 从 v3.2.0-wb-sync 升级过渡：未修改版自动取消勾选（保留文件）→ 内存正常注入
 *     6. 用户手改版同名书：不强行取消勾选 + 去重守卫绝不重复注入
 *     7. onDisable() 解除 WORLDINFO_ENTRIES_LOADED 监听，后续不再注入
 *   Part B（ST <1.14.0 兼容回退模式，无 WORLDINFO_ENTRIES_LOADED）：
 *     8. buildRulesWorldbookObject 与 books/世界基底-自动-世界书.json 一致 + isManagedWorldbookUpToDate
 *     9. 首次创建、幂等、旧书升级、开关切换、DOM 回退、autoSyncWorldbook 旧配置平滑迁移
 *     10. saveWorldInfo 缺失降级提醒、竞态中止、worldBaseAutoInterceptor 清旧槽与浅克隆
 *
 * 跑法： node _test/test-worldbook-sync.mjs
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

let pass = 0, fail = 0;
const check = (name, cond, detail = '') => cond
  ? (pass++, console.log('  PASS  ' + name))
  : (fail++, console.log('  FAIL  ' + name + (detail ? '  >> ' + detail : '')));

const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));

globalThis.__SJDA_EXT_NO_AUTOBOOT = true;
const extMod = await import(pathToFileURL(path.join(ROOT, 'index.js')).href);
const rulesMod = await import(pathToFileURL(path.join(ROOT, 'ext/rules.js')).href);
const BOOK = rulesMod.RULES_BOOK_NAME;

function createMockEnv(opts = {}) {
  const worldStore = new Map();
  if (opts.initialBooks) {
    for (const [k, v] of Object.entries(opts.initialBooks)) {
      worldStore.set(k, structuredClone(v));
    }
  }
  let selectedWorldInfo = opts.initialSelected ? opts.initialSelected.slice() : [];
  let changeBound = false;
  const listeners = {};
  const injections = {};
  const warnings = [];
  const counts = {
    load: 0,
    save: 0,
    updateList: 0,
    reloadEditor: 0,
    saveSettings: 0,
    worldCmd: 0,
    domChange: 0,
  };
  const chat = opts.chat ? opts.chat.slice() : [];
  const extensionSettings = {
    world_info: {},
  };
  if (opts.settings !== undefined) {
    extensionSettings.world_base_auto = { ...opts.settings };
  }

  const selectEl = {
    id: 'world_info',
    options: [],
    listeners: {},
    addEventListener(ev, fn) {
      (this.listeners[ev] = this.listeners[ev] || []).push(fn);
    },
    dispatchEvent(ev) {
      const fns = this.listeners[ev.type] || [];
      for (const fn of fns) fn(ev);
    },
  };

  function rebuildSelect() {
    selectEl.options = [];
    const names = Array.from(worldStore.keys());
    names.forEach((name, i) => {
      const opt = {
        value: String(i),
        textContent: name,
        selected: selectedWorldInfo.includes(name),
        getAttribute(attr) { return attr === 'value' ? String(i) : null; },
      };
      selectEl.options.push(opt);
    });
  }

  function bindInitWorldInfo() {
    if (changeBound) return;
    changeBound = true;
    selectEl.addEventListener('change', () => {
      counts.domChange++;
      selectedWorldInfo = selectEl.options
        .filter((o) => o.selected)
        .map((o) => o.textContent.trim());
      counts.saveSettings++;
      emit('worldinfo_settings_updated');
    });
  }

  if (opts.initWorldInfoBound) bindInitWorldInfo();
  rebuildSelect();

  function emit(ev, ...args) {
    for (const cb of (listeners[ev] || []).slice()) cb(...args);
  }

  function isTrueBooleanStrict(arg) {
    return ['on', 'true', '1'].includes(arg.trim().toLowerCase());
  }

  const mockDoc = {
    getElementById(id) {
      if (id === 'world_info') return opts.noSelectEl ? null : selectEl;
      return null;
    },
    querySelectorAll() { return []; },
    querySelector() { return null; },
  };

  const mockWin = {
    addEventListener() {},
    removeEventListener() {},
    toastr: {
      warning(m) { warnings.push(String(m)); },
      success() {},
      info() {},
      error() {},
    },
  };

  const eventTypes = {
    APP_READY: 'app_ready',
    CHAT_CHANGED: 'chat_id_changed',
    CHAT_LOADED: 'chat_loaded',
    WORLDINFO_SETTINGS_UPDATED: 'worldinfo_settings_updated',
    WORLDINFO_UPDATED: 'worldinfo_updated',
  };
  if (opts.withEntriesLoadedEvent) {
    eventTypes.WORLDINFO_ENTRIES_LOADED = 'worldinfo_entries_loaded';
  }

  const ctxObj = {
    chat,
    chatMetadata: {},
    chatId: 'wb-sync-test',
    getCurrentChatId: () => 'wb-sync-test',
    extensionSettings,
    event_types: eventTypes,
    extension_prompt_types: { NONE: -1, IN_PROMPT: 0, IN_CHAT: 1, BEFORE_PROMPT: 2 },
    eventSource: {
      on(ev, cb) { (listeners[ev] = listeners[ev] || []).push(cb); },
      removeListener(ev, cb) { if (listeners[ev]) listeners[ev] = listeners[ev].filter((x) => x !== cb); },
    },
    setExtensionPrompt(key, value, pos, depth, scan) {
      injections[key] = { value, pos, depth, scan };
    },
    saveSettingsDebounced() { counts.saveSettings++; },
    getWorldInfoNames: () => Array.from(worldStore.keys()),
    async loadWorldInfo(name) {
      counts.load++;
      if (opts.onLoad) await opts.onLoad(name);
      return worldStore.has(name) ? structuredClone(worldStore.get(name)) : null;
    },
    async saveWorldInfo(name, data, immediately) {
      counts.save++;
      if (opts.onSave) await opts.onSave(name, data, immediately);
      worldStore.set(name, data);
      emit('worldinfo_updated', name, data);
    },
    async updateWorldInfoList() {
      counts.updateList++;
      rebuildSelect();
    },
    reloadWorldInfoEditor() { counts.reloadEditor++; },
  };

  if (opts.noSaveApi) delete ctxObj.saveWorldInfo;

  if (!opts.noWorldCmd) {
    ctxObj.SlashCommandParser = {
      commands: {
        world: {
          callback(args, text) {
            counts.worldCmd++;
            isTrueBooleanStrict(args.silent);
            const target = String(text || '').trim().toLowerCase();
            const opt = selectEl.options.find((o) => o.textContent.trim().toLowerCase() === target);
            if (!opt) throw new Error('world not found: ' + text);
            const realName = opt.textContent.trim();
            if (args.state === 'off') {
              const idx = selectedWorldInfo.indexOf(realName);
              if (idx !== -1) selectedWorldInfo.splice(idx, 1);
              opt.selected = false;
            } else {
              selectedWorldInfo.push(realName);
              opt.selected = true;
            }
            if (changeBound) selectEl.dispatchEvent({ type: 'change' });
            counts.saveSettings++;
            emit('worldinfo_settings_updated');
            return '';
          },
        },
      },
    };
  }

  globalThis.document = mockDoc;
  globalThis.window = mockWin;
  globalThis.SillyTavern = { getContext: () => ctxObj };

  return {
    worldStore,
    getSelected: () => selectedWorldInfo.slice(),
    setSelected(arr) { selectedWorldInfo = arr.slice(); rebuildSelect(); },
    selectEl,
    listeners,
    injections,
    warnings,
    counts,
    extensionSettings,
    chat,
    emit,
    bindInitWorldInfo,
    rebuildSelect,
    async teardown() {
      await extMod.onDisable();
    },
  };
}

console.log('\n=== Part A: ST 1.14+ 纯内存内置模式（WORLDINFO_ENTRIES_LOADED）===');
{
  check('supportsMemoryWorldInfo：有事件时为 true，无事件时为 false',
    extMod.supportsMemoryWorldInfo({ eventSource: {}, event_types: { WORLDINFO_ENTRIES_LOADED: 'x' } }) === true
    && extMod.supportsMemoryWorldInfo({ eventSource: {}, event_types: {} }) === false);

  const env = createMockEnv({ withEntriesLoadedEvent: true, initWorldInfoBound: true });
  env.injections.sjda_rule_top = { value: 'OLD', pos: 0, depth: 0, scan: false };
  extMod.activate();
  await tick();

  check('纯内存模式：rulesMode === memory', globalThis.__worldBaseAutoExt.rulesMode() === 'memory');
  check('★★★ 零磁盘世界书写入 / 零 updateWorldInfoList / 零建书',
    env.counts.save === 0 && env.counts.updateList === 0 && env.worldStore.size === 0 && env.counts.load === 0,
    JSON.stringify(env.counts));
  check('4 个旧规则槽全空',
    ['sjda_rule_top', 'sjda_rule_d1', 'tsxt_rule_top', 'tsxt_rule_d1']
      .every((k) => env.injections[k] && env.injections[k].value === '' && env.injections[k].pos === -1));

  const payload = { globalLore: [], characterLore: [], chatLore: [], personaLore: [] };
  env.emit('worldinfo_entries_loaded', payload);
  check('★★★ 触发 WORLDINFO_ENTRIES_LOADED 后精确注入 5 条到 globalLore（Before Char + @D d1 + 双 ignore_budget）',
    payload.globalLore.length === 5
    && payload.globalLore.every((e) => e.world === BOOK && e.ignoreBudget && e.extensions && e.extensions.ignore_budget)
    && payload.globalLore[0].position === 0 && payload.globalLore[3].position === 0
    && payload.globalLore[1].position === 4 && payload.globalLore[1].depth === 1
    && payload.globalLore[2].position === 4 && payload.globalLore[2].depth === 1
    && payload.globalLore[4].position === 4 && payload.globalLore[4].depth === 1);

  const fragEntries = JSON.parse(fs.readFileSync(path.join(ROOT, 'books/entries.json'), 'utf8'));
  const allFragMatch = payload.globalLore.every((e) => {
    const raw = fs.readFileSync(path.join(ROOT, 'books/frag', fragEntries[String(e.uid)].file), 'utf8').replace(/\r\n/g, '\n');
    return e.content === raw;
  });
  check('★★ 内存注入的 5 条正文逐字等于 books/frag/*.md', allFragMatch);

  /* 单关 enableSpecial → 仅 3 条 */
  env.extensionSettings.world_base_auto.enableSpecial = false;
  const pNoSp = { globalLore: [], characterLore: [], chatLore: [], personaLore: [] };
  env.emit('worldinfo_entries_loaded', pNoSp);
  check('单关 enableSpecial：仅注入 0..2 共 3 条',
    pNoSp.globalLore.length === 3 && pNoSp.globalLore.every((e) => e.uid <= 2));

  /* 单关 enableWorldBase → 仅 2 条 */
  env.extensionSettings.world_base_auto.enableWorldBase = false;
  env.extensionSettings.world_base_auto.enableSpecial = true;
  const pNoWb = { globalLore: [], characterLore: [], chatLore: [], personaLore: [] };
  env.emit('worldinfo_entries_loaded', pNoWb);
  check('单关 enableWorldBase：仅注入 3..4 共 2 条',
    pNoWb.globalLore.length === 2 && pNoWb.globalLore.every((e) => e.uid >= 3));

  /* 双关 → 0 条 */
  env.extensionSettings.world_base_auto.enableSpecial = false;
  const pBothOff = { globalLore: [], characterLore: [], chatLore: [], personaLore: [] };
  env.emit('worldinfo_entries_loaded', pBothOff);
  check('双模块全关：注入 0 条', pBothOff.globalLore.length === 0);

  /* 关闭 builtinWorldInfo → 0 条 */
  env.extensionSettings.world_base_auto.enableWorldBase = true;
  env.extensionSettings.world_base_auto.enableSpecial = true;
  env.extensionSettings.world_base_auto.builtinWorldInfo = false;
  const pManual = { globalLore: [], characterLore: [], chatLore: [], personaLore: [] };
  env.emit('worldinfo_entries_loaded', pManual);
  check('关闭 builtinWorldInfo：注入 0 条', pManual.globalLore.length === 0);

  /* 卸载后解除监听，后续触发不再注入 */
  env.extensionSettings.world_base_auto.builtinWorldInfo = true;
  await env.teardown();
  const pAfterOff = { globalLore: [], characterLore: [], chatLore: [], personaLore: [] };
  env.emit('worldinfo_entries_loaded', pAfterOff);
  check('onDisable() 解除监听，后续触发不再注入', pAfterOff.globalLore.length === 0);
}

console.log('\n=== Part A2: 从 v3.2.0-wb-sync 升级过渡 & 用户手改书避重 ===');
{
  /* 未修改托管版：应自动取消勾选并保留文件 */
  const unmanagedCopy = extMod.buildRulesWorldbookObject({ enableWorldBase: true, enableSpecial: false });
  const envUp = createMockEnv({
    withEntriesLoadedEvent: true,
    initWorldInfoBound: true,
    initialBooks: { [BOOK]: unmanagedCopy },
    initialSelected: [BOOK],
  });
  extMod.activate();
  await tick();

  check('升级过渡：未修改托管版自动取消勾选且保留书文件',
    envUp.worldStore.has(BOOK)
    && !envUp.getSelected().includes(BOOK)
    && globalThis.__worldBaseAutoExt.worldbookState().autoUncheckedLegacy === true,
    JSON.stringify(globalThis.__worldBaseAutoExt.worldbookState()));

  const pUp = { globalLore: [], characterLore: [], chatLore: [], personaLore: [] };
  envUp.emit('worldinfo_entries_loaded', pUp);
  check('升级过渡后内存注入 5 条正常生效', pUp.globalLore.length === 5);
  await envUp.teardown();

  /* 用户手改版同名书：绝不强行取消勾选，且去重守卫跳过内存注入 */
  const userEdited = extMod.buildRulesWorldbookObject();
  userEdited.entries['0'].content += '\n用户自定义追加规则';
  const envCustom = createMockEnv({
    withEntriesLoadedEvent: true,
    initWorldInfoBound: true,
    initialBooks: { [BOOK]: userEdited },
    initialSelected: [BOOK],
  });
  extMod.activate();
  await tick();

  check('用户手改版同名书：不强行取消勾选',
    envCustom.getSelected().includes(BOOK)
    && globalThis.__worldBaseAutoExt.worldbookState().skippedDuplicate === true);

  const pDup = {
    globalLore: [{ uid: 0, world: BOOK, content: userEdited.entries['0'].content }],
    characterLore: [],
    chatLore: [],
    personaLore: [],
  };
  envCustom.emit('worldinfo_entries_loaded', pDup);
  check('去重守卫：已有同名书条目时绝不重复注入', pDup.globalLore.length === 1);

  await envCustom.teardown();
  check('纯内存模式卸载不触碰用户勾选的同名世界书', envCustom.getSelected().includes(BOOK));
}

console.log('\n=== Part B: ST <1.14.0 兼容回退模式（自动同步全局世界书）===');
{
  const built = JSON.parse(fs.readFileSync(path.join(ROOT, 'books/世界基底-自动-世界书.json'), 'utf8'));
  const objA = extMod.buildRulesWorldbookObject();
  const objB = extMod.buildRulesWorldbookObject();

  check('每次调用返回完全独立的新对象',
    objA !== objB && objA.entries !== objB.entries && objA.entries['0'] !== objB.entries['0']);

  const diffs = [];
  for (let i = 0; i < 5; i++) {
    const a = built.entries[String(i)];
    const b = objA.entries[String(i)];
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (k === 'displayIndex') continue;
      if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) diffs.push(`entry[${i}].${k}`);
    }
  }
  check('5 条条目所有字段（除 displayIndex）与构建世界书一致', diffs.length === 0, diffs.join(', '));

  const desired = extMod.buildRulesWorldbookObject();
  const missingExt = structuredClone(desired);
  delete missingExt.entries['2'].extensions.ignore_budget;
  check('isManagedWorldbookUpToDate 正反校验',
    extMod.isManagedWorldbookUpToDate(structuredClone(desired), desired) === true
    && extMod.isManagedWorldbookUpToDate(missingExt, desired) === false);

  /* 早于 initWorldInfo() 启动 → APP_READY 幂等 */
  const env = createMockEnv({ withEntriesLoadedEvent: false, initWorldInfoBound: false });
  extMod.activate();
  await tick();
  check('无 WORLDINFO_ENTRIES_LOADED 时自动回退 worldbook_fallback',
    globalThis.__worldBaseAutoExt.rulesMode() === 'worldbook_fallback'
    && env.counts.load === 0 && env.counts.save === 1 && env.getSelected().length === 1);
  env.bindInitWorldInfo();
  env.emit('app_ready');
  await tick();
  check('APP_READY 二次同步幂等', env.counts.save === 1 && env.getSelected().length === 1);
  await env.teardown();
  check('回退模式 teardown 取消勾选并保留书文件', env.getSelected().length === 0 && env.worldStore.has(BOOK));

  /* 旧版残缺世界书升级 */
  const partial = extMod.buildRulesWorldbookObject();
  delete partial.entries['3'];
  delete partial.entries['4'];
  const envPartial = createMockEnv({ initialBooks: { [BOOK]: partial }, initWorldInfoBound: true });
  extMod.activate();
  await tick();
  check('回退模式旧版残缺书自动升级到 5 条', Object.keys(envPartial.worldStore.get(BOOK).entries).length === 5);
  await envPartial.teardown();

  /* 单关 / 双关 / 重开 */
  const envSw = createMockEnv({
    initWorldInfoBound: true,
    settings: { enableWorldBase: true, enableSpecial: false, builtinWorldInfo: true, builtinHide: true },
  });
  extMod.activate();
  await tick();
  let b = envSw.worldStore.get(BOOK);
  check('回退模式仅开世界基底：0..2 启 3..4 禁', !b.entries['0'].disable && b.entries['3'].disable && envSw.getSelected().includes(BOOK));
  envSw.extensionSettings.world_base_auto.enableWorldBase = false;
  await extMod.syncManagedWorldbook();
  check('回退模式双关：自动取消勾选', !envSw.getSelected().includes(BOOK));
  envSw.extensionSettings.world_base_auto.enableSpecial = true;
  await extMod.syncManagedWorldbook();
  b = envSw.worldStore.get(BOOK);
  check('回退模式重开特殊系统：自动重勾且 3..4 启', envSw.getSelected().includes(BOOK) && !b.entries['3'].disable && b.entries['0'].disable);
  await envSw.teardown();

  /* DOM 回退 */
  const envDom = createMockEnv({ initWorldInfoBound: true, noWorldCmd: true });
  extMod.activate();
  await tick();
  check('无 /world 命令时 DOM change 回退生效', envDom.counts.domChange === 1 && envDom.getSelected().includes(BOOK));
  await envDom.teardown();

  /* 旧配置 autoSyncWorldbook: false 平滑迁移到 builtinWorldInfo: false */
  const customBook = { name: BOOK, entries: { '0': { content: '用户自定义' } } };
  const envMig = createMockEnv({
    initWorldInfoBound: true,
    initialBooks: { [BOOK]: customBook },
    settings: { enableWorldBase: true, enableSpecial: true, autoSyncWorldbook: false, builtinHide: true },
  });
  extMod.activate();
  await tick();
  const sAfter = globalThis.__worldBaseAutoExt.settings();
  check('旧配置 autoSyncWorldbook:false 平滑迁移为 builtinWorldInfo:false（不覆写不重勾）',
    sAfter.builtinWorldInfo === false
    && !('autoSyncWorldbook' in sAfter)
    && envMig.counts.save === 0
    && envMig.getSelected().length === 0);
  await envMig.teardown();

  /* saveWorldInfo 缺失降级提醒 */
  const envNoApi = createMockEnv({ noSaveApi: true, initWorldInfoBound: true });
  extMod.activate();
  await tick();
  check('saveWorldInfo 缺失时提示 api_unavailable 且不写 setExtensionPrompt',
    globalThis.__worldBaseAutoExt.worldbookState().status === 'api_unavailable'
    && envNoApi.warnings.length === 1
    && ['sjda_rule_top', 'sjda_rule_d1', 'tsxt_rule_top', 'tsxt_rule_d1']
      .every((k) => !envNoApi.injections[k] || envNoApi.injections[k].value === ''));
  await envNoApi.teardown();

  /* 竞态中止 + 拦截器清旧槽且浅克隆 */
  let releaseSave;
  const saveStarted = new Promise((res) => {
    const e = createMockEnv({
      initWorldInfoBound: true,
      onSave: () => { res(); return new Promise((r) => { releaseSave = r; }); },
    });
    globalThis.__wbRaceEnv = e;
  });
  const envRace = globalThis.__wbRaceEnv;
  delete globalThis.__wbRaceEnv;
  extMod.activate();
  await saveStarted;
  const disP = extMod.onDisable();
  releaseSave();
  await disP;
  check('竞态中卸载后未重勾且未调 updateWorldInfoList',
    !envRace.getSelected().includes(BOOK) && envRace.counts.updateList === 0);

  const origMsg = { is_user: false, name: '旁白', mes: '夜雨。\n\n<world_edit>\n+ 人物｜阿青｜门卫。\n</world_edit>' };
  const envInt = createMockEnv({ withEntriesLoadedEvent: true, initWorldInfoBound: true, chat: [origMsg] });
  extMod.activate();
  await tick();
  envInt.injections.sjda_rule_top = { value: 'DIRTY', pos: 0, depth: 0, scan: false };
  const promptChat = [origMsg];
  await globalThis.worldBaseAutoInterceptor(promptChat, 4096, () => {}, 'normal');
  check('拦截器清旧槽并浅克隆去块不改原对象',
    envInt.injections.sjda_rule_top.value === ''
    && promptChat[0] !== origMsg
    && promptChat[0].mes === '夜雨。'
    && origMsg.mes.includes('<world_edit>'));
  await envInt.teardown();
}

console.log('\n=== Part C: <world_edit> 三层隐藏、DOMPurify 脱标签漏隐复现与 messageFormatter 钩子 ===');
{
  const sFenced = '正文。\n```xml\n<world_edit>\n+ 人物｜老陈｜码头管事。\n</world_edit>\n```\n结尾。';
  check('stripWorldEdit：代码围栏包裹整段剥离',
    extMod.stripWorldEdit(sFenced) === '正文。\n结尾。', JSON.stringify(extMod.stripWorldEdit(sFenced)));

  const sInline = '前文。<world_edit>+ 器物｜铜铃｜旧物。</world_edit>后文。';
  check('stripWorldEdit：同行紧邻剥离并保留前后正文',
    extMod.stripWorldEdit(sInline) === '前文。后文。', JSON.stringify(extMod.stripWorldEdit(sInline)));

  const sBacktick = '说明：格式是 `<world_edit>示例</world_edit>`。';
  check('stripWorldEdit：行内反引号保护不被误删',
    extMod.stripWorldEdit(sBacktick) === sBacktick, JSON.stringify(extMod.stripWorldEdit(sBacktick)));

  const probes = extMod.extractWorldEditLeakProbes(
    '夜雾。\n<world_edit>\n+ 人物｜老陈｜码头老管事，左脚微跛。\n~ 地理环境｜黑石桥｜正文:夜挂红灯。\n</world_edit>',
    false,
  );
  check('extractWorldEditLeakProbes：精确提取去掉前缀符号后的设定行探针',
    probes.includes('人物｜老陈｜码头老管事，左脚微跛。')
    && probes.includes('地理环境｜黑石桥｜正文:夜挂红灯。'),
    JSON.stringify(probes));

  /* 模拟 DOMPurify 剥除 <world_edit> 标签但保留内部文本 + 覆写同一 DOM 节点复现真实 Bug */
  const stripTags = (html) => String(html || '').replace(/<[^>]*>/g, '');
  const domPurifyFormat = (mes) => {
    const noWeTags = String(mes || '').replace(/<\/?world_edit>/gi, '');
    return noWeTags.split(/\n+/).filter(Boolean).map((p) => '<p>' + p + '</p>').join('');
  };

  let rawHtml = '';
  const mesTextEl = {
    dataset: {},
    get innerHTML() { return rawHtml; },
    set innerHTML(v) { rawHtml = String(v || ''); },
    get textContent() { return stripTags(rawHtml); },
    querySelectorAll() { return []; },
  };
  const mesNode = {
    getAttribute(attr) { return attr === 'mesid' ? '0' : null; },
    querySelector(sel) { return sel === '.mes_text' ? mesTextEl : null; },
  };

  const aiMes = {
    is_user: false,
    name: '旁白',
    mes: '码头雾气弥漫。\n\n<world_edit>\n+ 人物｜老陈｜码头老管事，左脚微跛。\n</world_edit>',
  };
  rawHtml = domPurifyFormat(aiMes.mes);

  const listeners = {};
  let makeLastCount = 0;
  let formatterHooks = [];
  const messageFormatter = {
    stage: { BEFORE_REGEX: 'beforeRegex', AFTER_REGEX: 'afterRegex', AFTER_MARKDOWN: 'afterMarkdown' },
    order: { EARLIEST: 0 },
    addHook(fn, opts) { formatterHooks.push({ fn, opts }); },
  };
  const extensionSettings = {
    world_info: {},
    world_base_auto: { enableWorldBase: true, enableSpecial: true, builtinWorldInfo: true, builtinHide: true },
  };
  globalThis.document = {
    getElementById() { return null; },
    querySelector(sel) { return sel === '#chat .mes[mesid="0"] .mes_text' ? mesTextEl : null; },
    querySelectorAll(sel) { return sel === '#chat .mes[mesid]' ? [mesNode] : []; },
  };
  globalThis.window = {
    addEventListener() {},
    removeEventListener() {},
    toastr: { warning() {}, success() {}, info() {}, error() {} },
  };
  globalThis.SillyTavern = {
    getContext: () => ({
      chat: [aiMes],
      chatMetadata: {},
      chatId: 'hide-bug-chat',
      getCurrentChatId: () => 'hide-bug-chat',
      extensionSettings,
      event_types: {
        CHARACTER_MESSAGE_RENDERED: 'character_message_rendered',
        MESSAGE_UPDATED: 'message_updated',
        MESSAGE_RECEIVED: 'message_received',
        GENERATION_ENDED: 'generation_ended',
        GENERATION_STOPPED: 'generation_stopped',
        STREAM_TOKEN_RECEIVED: 'stream_token_received',
        WORLDINFO_ENTRIES_LOADED: 'worldinfo_entries_loaded',
      },
      extension_prompt_types: { NONE: -1, IN_PROMPT: 0, IN_CHAT: 1, BEFORE_PROMPT: 2 },
      eventSource: {
        on(ev, cb) { (listeners[ev] = listeners[ev] || []).push(cb); },
        makeLast(ev, cb) { makeLastCount++; (listeners[ev] = listeners[ev] || []).push(cb); },
        removeListener(ev, cb) { if (listeners[ev]) listeners[ev] = listeners[ev].filter((x) => x !== cb); },
      },
      setExtensionPrompt() {},
      saveSettingsDebounced() {},
      messageFormatting: domPurifyFormat,
      messageFormatter,
    }),
  };
  const emit = (ev, ...args) => { for (const cb of (listeners[ev] || []).slice()) cb(...args); };

  extMod.activate();
  await tick();
  check('★ makeLast 已用于 CHARACTER_MESSAGE_RENDERED / MESSAGE_UPDATED', makeLastCount === 2, String(makeLastCount));
  check('★ 首次隐藏清掉被 DOMPurify 脱标签的设定行',
    mesTextEl.innerHTML === '<p>码头雾气弥漫。</p>' && !!mesTextEl.dataset.sjdaHideFp && !!mesTextEl.dataset.sjdaDomFp,
    mesTextEl.innerHTML);

  /* 复现真实 Bug：同一 DOM 节点被 ST 后续覆写回带脱标签设定行的脏 HTML */
  mesTextEl.innerHTML = domPurifyFormat(aiMes.mes);
  emit('character_message_rendered', 0);
  check('★★★ 覆写脏 HTML（无 <world_edit> 标签仅剩设定行）后立即重新隐藏干净',
    mesTextEl.innerHTML === '<p>码头雾气弥漫。</p>', mesTextEl.innerHTML);

  /* 再次覆写并由 GENERATION_ENDED 兜底修复 */
  mesTextEl.innerHTML = domPurifyFormat(aiMes.mes);
  emit('generation_ended', 1);
  check('★★★ GENERATION_ENDED 同样能拦截并清洗覆写脏 DOM',
    mesTextEl.innerHTML === '<p>码头雾气弥漫。</p>', mesTextEl.innerHTML);

  /* 第三方记忆插件追加卡片：不应被误覆盖 */
  mesTextEl.innerHTML = '<p>码头雾气弥漫。</p><div class="mem-card">记忆表格</div>';
  emit('message_updated', 0);
  check('★★★ 第三方插件追加卡片到干净 DOM 时绝不误覆盖',
    mesTextEl.innerHTML.includes('mem-card') && !mesTextEl.textContent.includes('老陈'),
    mesTextEl.innerHTML);

  /* 测试 ctx.messageFormatter 同步钩子 */
  check('ctx.messageFormatter 已注册 BEFORE_REGEX 最早顺序钩子',
    formatterHooks.length === 1
    && formatterHooks[0].opts.stage === 'beforeRegex'
    && formatterHooks[0].opts.order === 0);
  const mfFn = formatterHooks[0].fn;
  check('messageFormatter 钩子：AI 消息去块',
    mfFn(aiMes.mes, { isUser: false, isReasoning: false }) === '码头雾气弥漫。');
  check('messageFormatter 钩子：isUser / isReasoning 原样透传',
    mfFn(aiMes.mes, { isUser: true, isReasoning: false }) === aiMes.mes
    && mfFn(aiMes.mes, { isUser: false, isReasoning: true }) === aiMes.mes);
  extensionSettings.world_base_auto.builtinHide = false;
  check('messageFormatter 钩子：builtinHide=false 时原样透传',
    mfFn(aiMes.mes, { isUser: false, isReasoning: false }) === aiMes.mes);
  extensionSettings.world_base_auto.builtinHide = true;

  await extMod.onDisable();
  check('messageFormatter 钩子：onDisable() 后原样透传',
    mfFn(aiMes.mes, { isUser: false, isReasoning: false }) === aiMes.mes);
}

console.log('\n----------------------------------------');
console.log(`结果：${pass} 通过 / ${fail} 失败`);
process.exit(fail > 0 ? 1 : 0);
