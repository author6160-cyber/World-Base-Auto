/* ============================================================
 * 世界基底（自动） · 真实全局世界书自动同步零依赖测试
 * ------------------------------------------------------------
 * 不依赖 jsdom / Playwright，纯 Node 直接覆盖：
 *   1. buildRulesWorldbookObject 与 books/世界基底-自动-世界书.json 逐条逐字段一致（除 displayIndex）且返回独立对象
 *   2. isManagedWorldbookUpToDate 正反用例
 *   3. 模拟 ST 启动时序（早于 initWorldInfo → APP_READY）+ isTrueBoolean 严格字符串校验：
 *      - 首次启动自动创建并勾选，且未调用冗余 loadWorldInfo
 *      - 二次同步完全幂等（不重复 saveWorldInfo）
 *      - 旧版残缺世界书自动升级到 5 条
 *      - 单关 enableSpecial / enableWorldBase → 条目 disable；全关 → 自动取消勾选；重开 → 自动重勾
 *      - 无 SlashCommandParser.commands.world 时回退 DOM #world_info selected + change
 *      - autoSyncWorldbook=false 时不覆写不重勾
 *      - saveWorldInfo 缺失时报告 api_unavailable 且绝不写 setExtensionPrompt
 *      - onDisable() 取消勾选并保留书文件，同时中止竞态中的旧同步
 *      - worldBaseAutoInterceptor 清除残留旧规则槽并浅克隆剥离 <world_edit>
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

/* 构造轻量 mock DOM（仅实现 index.js 用到的 #world_info 与 Event） */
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
    world_base_auto: opts.settings ? { ...opts.settings } : undefined,
  };
  if (extensionSettings.world_base_auto === undefined) delete extensionSettings.world_base_auto;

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
    /* 严格复刻 ST utils.js：传布尔 true 会抛 TypeError */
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

  const ctxObj = {
    chat,
    chatMetadata: {},
    chatId: 'wb-sync-test',
    getCurrentChatId: () => 'wb-sync-test',
    extensionSettings,
    event_types: {
      APP_READY: 'app_ready',
      CHAT_CHANGED: 'chat_id_changed',
      CHAT_LOADED: 'chat_loaded',
      WORLDINFO_SETTINGS_UPDATED: 'worldinfo_settings_updated',
      WORLDINFO_UPDATED: 'worldinfo_updated',
    },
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
      /* ST 源码：不深拷贝直接缓存 */
      worldStore.set(name, data);
      emit('worldinfo_updated', name, data);
    },
    async updateWorldInfoList() {
      counts.updateList++;
      rebuildSelect();
    },
    reloadWorldInfoEditor() { counts.reloadEditor++; },
  };

  if (opts.noSaveApi) {
    delete ctxObj.saveWorldInfo;
  }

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
              /* 复刻 ST world-info.js：不自行去重 */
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

console.log('\n=== 1. buildRulesWorldbookObject 与 books/世界基底-自动-世界书.json 逐字段核对 ===');
{
  const built = JSON.parse(fs.readFileSync(path.join(ROOT, 'books/世界基底-自动-世界书.json'), 'utf8'));
  const objA = extMod.buildRulesWorldbookObject();
  const objB = extMod.buildRulesWorldbookObject();

  check('每次调用返回完全独立的新对象（防 saveWorldInfo 缓存串改）',
    objA !== objB && objA.entries !== objB.entries && objA.entries['0'] !== objB.entries['0']);

  const topSame = ['name', 'description', 'scanDepth', 'tokenBudget', 'recursiveScanning', 'extensions']
    .every((k) => JSON.stringify(built[k]) === JSON.stringify(objA[k]));
  check('顶层字段与 books/世界基底-自动-世界书.json 完全一致', topSame);

  const diffs = [];
  for (let i = 0; i < 5; i++) {
    const a = built.entries[String(i)];
    const b = objA.entries[String(i)];
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (k === 'displayIndex') continue;
      if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) diffs.push(`entry[${i}].${k}`);
    }
  }
  check('★★ 5 条条目所有字段（除 displayIndex）逐字逐值一致', diffs.length === 0, diffs.join(', '));
}

console.log('\n=== 2. isManagedWorldbookUpToDate 正反用例 ===');
{
  const desired = extMod.buildRulesWorldbookObject();
  const same = structuredClone(desired);
  check('完全一致时返回 true', extMod.isManagedWorldbookUpToDate(same, desired) === true);

  const missingExtFlag = structuredClone(desired);
  delete missingExtFlag.entries['2'].extensions.ignore_budget;
  check('缺 extensions.ignore_budget 返回 false', extMod.isManagedWorldbookUpToDate(missingExtFlag, desired) === false);

  const wrongCount = structuredClone(desired);
  delete wrongCount.entries['4'];
  check('条目数不足 5 条返回 false', extMod.isManagedWorldbookUpToDate(wrongCount, desired) === false);

  const changedBody = structuredClone(desired);
  changedBody.entries['0'].content += '\n改动';
  check('正文有改动返回 false', extMod.isManagedWorldbookUpToDate(changedBody, desired) === false);

  const changedDisable = structuredClone(desired);
  changedDisable.entries['3'].disable = true;
  check('disable 状态不同返回 false', extMod.isManagedWorldbookUpToDate(changedDisable, desired) === false);
}

console.log('\n=== 3. ST 启动时序（早于 initWorldInfo → APP_READY）+ 首次创建 + 幂等 ===');
{
  const env = createMockEnv({ initWorldInfoBound: false });
  env.injections.sjda_rule_top = { value: 'STALE', pos: 0, depth: 0, scan: false };
  extMod.activate();
  await tick();

  check('首次创建未调用冗余 loadWorldInfo（避免后端缺文件报错日志）', env.counts.load === 0, 'load=' + env.counts.load);
  check('首次启动调用 saveWorldInfo + updateWorldInfoList + /world 选中',
    env.counts.save === 1 && env.counts.updateList === 1 && env.counts.worldCmd === 1,
    JSON.stringify(env.counts));
  check('早启动阶段已完成勾选且无重复',
    env.getSelected().length === 1 && env.getSelected()[0] === BOOK);
  check('遗留 sjda_rule_top 已清空', env.injections.sjda_rule_top.value === '' && env.injections.sjda_rule_top.pos === -1);

  /* 模拟 ST initWorldInfo() 绑定 change 并触发 APP_READY */
  env.bindInitWorldInfo();
  env.emit('app_ready');
  await tick();
  check('APP_READY 二次同步完全幂等（saveWorldInfo 仍为 1）',
    env.counts.save === 1 && env.getSelected().length === 1 && env.getSelected()[0] === BOOK,
    'save=' + env.counts.save + ', sel=' + JSON.stringify(env.getSelected()));

  const st2 = await extMod.syncManagedWorldbook();
  check('手动再调 syncManagedWorldbook 也完全幂等（written=false）',
    st2.status === 'synced' && st2.written === false && env.counts.save === 1);

  await env.teardown();
  check('teardown 取消勾选但保留书文件', env.getSelected().length === 0 && env.worldStore.has(BOOK));
}

console.log('\n=== 4. 旧版残缺世界书自动升级到 5 条 ===');
{
  const partial = extMod.buildRulesWorldbookObject();
  delete partial.entries['3'];
  delete partial.entries['4'];
  partial.entries['0'].content = '旧版残缺内容';

  const env = createMockEnv({ initialBooks: { [BOOK]: partial }, initWorldInfoBound: true });
  extMod.activate();
  await tick();

  const upgraded = env.worldStore.get(BOOK);
  check('已自动检测差异并覆盖升级到完整 5 条',
    env.counts.load === 1 && env.counts.save === 1
    && Object.keys(upgraded.entries).length === 5
    && upgraded.entries['0'].content.includes('<world_auto_rule>')
    && env.getSelected().includes(BOOK),
    JSON.stringify(env.counts));

  await env.teardown();
}

console.log('\n=== 5. 单关 / 双关 / 重开同步规则书条目与勾选状态 ===');
{
  const env = createMockEnv({
    initWorldInfoBound: true,
    settings: { enableWorldBase: true, enableSpecial: false, autoSyncWorldbook: true, builtinHide: true },
  });
  extMod.activate();
  await tick();

  let book = env.worldStore.get(BOOK);
  check('仅开世界基底：0..2 启用，3..4 禁用，且书保持勾选',
    !book.entries['0'].disable && !book.entries['1'].disable && !book.entries['2'].disable
    && book.entries['3'].disable && book.entries['4'].disable
    && env.getSelected().includes(BOOK));

  /* 模拟仅开特殊系统 */
  env.extensionSettings.world_base_auto.enableWorldBase = false;
  env.extensionSettings.world_base_auto.enableSpecial = true;
  await extMod.syncManagedWorldbook();
  book = env.worldStore.get(BOOK);
  check('仅开特殊系统：0..2 禁用，3..4 启用，且书保持勾选',
    book.entries['0'].disable && book.entries['1'].disable && book.entries['2'].disable
    && !book.entries['3'].disable && !book.entries['4'].disable
    && env.getSelected().includes(BOOK));

  /* 两者全关 → 自动取消勾选 */
  env.extensionSettings.world_base_auto.enableSpecial = false;
  const bothOff = await extMod.syncManagedWorldbook();
  check('双模块全关：自动取消勾选（status=disabled_both）且保留书文件',
    bothOff.status === 'disabled_both' && !env.getSelected().includes(BOOK) && env.worldStore.has(BOOK));

  /* 重新开启 → 自动重勾 */
  env.extensionSettings.world_base_auto.enableWorldBase = true;
  const backOn = await extMod.syncManagedWorldbook();
  check('重新开启世界基底：自动重新勾选（status=synced）',
    backOn.status === 'synced' && env.getSelected().includes(BOOK));

  await env.teardown();
}

console.log('\n=== 6. 无 /world 命令时回退 DOM #world_info selected + change ===');
{
  const env = createMockEnv({ initWorldInfoBound: true, noWorldCmd: true });
  extMod.activate();
  await tick();

  check('DOM 回退路径成功选中并触发 change',
    env.counts.domChange === 1 && env.getSelected().includes(BOOK),
    JSON.stringify(env.counts) + ' sel=' + JSON.stringify(env.getSelected()));

  await env.teardown();
  check('DOM 回退路径 teardown 成功取消勾选', !env.getSelected().includes(BOOK));
}

console.log('\n=== 7. autoSyncWorldbook=false 时不覆写不重勾 ===');
{
  const customBook = { name: BOOK, entries: { '0': { content: '用户自定义' } } };
  const env = createMockEnv({
    initWorldInfoBound: true,
    initialBooks: { [BOOK]: customBook },
    initialSelected: [],
    settings: { enableWorldBase: true, enableSpecial: true, autoSyncWorldbook: false, builtinHide: true },
  });
  extMod.activate();
  await tick();

  check('关闭自动同步后不覆写世界书、不强行重勾',
    env.counts.save === 0
    && env.worldStore.get(BOOK).entries['0'].content === '用户自定义'
    && env.getSelected().length === 0
    && globalThis.__worldBaseAutoExt.worldbookState().status === 'manual');

  await env.teardown();
}

console.log('\n=== 8. saveWorldInfo 缺失时降级提醒且绝不回退 setExtensionPrompt ===');
{
  const env = createMockEnv({ noSaveApi: true, initWorldInfoBound: true });
  extMod.activate();
  await tick();

  const st = globalThis.__worldBaseAutoExt.worldbookState();
  check('api_unavailable 状态正确且弹出一次 warning toast',
    st.status === 'api_unavailable' && env.warnings.length === 1);
  check('绝不静默回退到 setExtensionPrompt 规则槽',
    ['sjda_rule_top', 'sjda_rule_d1', 'tsxt_rule_top', 'tsxt_rule_d1']
      .every((k) => !env.injections[k] || env.injections[k].value === ''));

  await env.teardown();
}

console.log('\n=== 9. onDisable() 中止竞态中的旧同步 + 拦截器清旧槽且浅克隆 ===');
{
  let releaseSave;
  const saveStarted = new Promise((res) => {
    const env = createMockEnv({
      initWorldInfoBound: true,
      onSave: () => {
        res();
        return new Promise((r) => { releaseSave = r; });
      },
    });
    globalThis.__wbRaceEnv = env;
  });
  const env = globalThis.__wbRaceEnv;
  delete globalThis.__wbRaceEnv;

  extMod.activate();
  await saveStarted;
  const disablePromise = extMod.onDisable();
  releaseSave();
  await disablePromise;

  check('竞态中卸载后未重新勾选规则世界书且未调 updateWorldInfoList',
    !env.getSelected().includes(BOOK) && env.counts.updateList === 0,
    'sel=' + JSON.stringify(env.getSelected()) + ' updateList=' + env.counts.updateList);

  /* 重新启用验证 worldBaseAutoInterceptor 清旧槽 + 浅克隆 */
  const origMsg = { is_user: false, name: '旁白', mes: '夜雨。\n\n<world_edit>\n+ 人物｜阿青｜门卫。\n</world_edit>' };
  const env2 = createMockEnv({ initWorldInfoBound: true, chat: [origMsg] });
  extMod.activate();
  await tick();
  env2.injections.sjda_rule_top = { value: 'DIRTY', pos: 0, depth: 0, scan: false };
  const promptChat = [origMsg];
  await globalThis.worldBaseAutoInterceptor(promptChat, 4096, () => {}, 'normal');

  check('拦截器清空残留旧规则槽', env2.injections.sjda_rule_top.value === '' && env2.injections.sjda_rule_top.pos === -1);
  check('拦截器浅克隆剥离 <world_edit> 且原对象一字未改',
    promptChat[0] !== origMsg && promptChat[0].mes === '夜雨。' && origMsg.mes.includes('<world_edit>'));

  await env2.teardown();
}

console.log('\n----------------------------------------');
console.log(`结果：${pass} 通过 / ${fail} 失败`);
process.exit(fail > 0 ? 1 : 0);
