/* ============================================================
 * 世界基底（自动） · ST 原生扩展综合回归测试
 * ------------------------------------------------------------
 * 覆盖：
 *   1. manifest.json 结构 + ext/build-ext.mjs --check 零漂移守卫
 *   2. 纯函数 stripWorldEdit（标准 / 别名 / tableEdit 共存 / 流式未闭合）
 *   3. 3 条内置常驻规则逐字等于 books/frag/*.md，且构建对象结构正确
 *   4. 无酒馆助手环境（零 TH API）完整启动：魔棒菜单双项 + 设置抽屉 + 纯内存 WORLDINFO_ENTRIES_LOADED（零磁盘写入、4 个旧规则槽全空）
 *   5. 提示词拦截器 worldBaseAutoInterceptor：清旧槽 + 去块且绝不修改原始 ctx.chat 对象
 *   6. 显示层隐藏：初次渲染 / 流式 / 收到新 AI 回复既消费进设定又隐藏显示
 *   7. 热启停开关（世界基底 / 内置 3 条常驻规则 / 内置隐藏）+ 旧世界书冲突提示（不误报自身）
 *   8. onDisable() 彻底卸载清理（解除 WORLDINFO_ENTRIES_LOADED 监听 + 动态与旧槽全清 + 菜单项 + 设置抽屉）
 *
 * 跑法： node _test/test-extension.mjs
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

function jsdomUrlCandidates() {
  const list = [];
  if (process.env.ST_JSDOM_URL) list.push(process.env.ST_JSDOM_URL);
  try {
    const ws = path.resolve(path.dirname(process.execPath), '..', '..', 'workspace', 'node_modules');
    list.push(pathToFileURL(path.join(ws, 'jsdom', 'lib', 'api.js')).href);
  } catch (e) {}
  list.push('jsdom');
  return list;
}

let JSDOM;
{
  let lastErr = null;
  for (const c of jsdomUrlCandidates()) {
    if (!c) continue;
    try { ({ JSDOM } = await import(c)); break; } catch (e) { lastErr = e; }
  }
  if (!JSDOM) {
    console.log('SKIP: 未安装 jsdom（' + (lastErr && lastErr.message) + '），原生扩展测试跳过。');
    process.exit(0);
  }
}

let pass = 0, fail = 0;
const check = (name, cond, detail = '') => cond
  ? (pass++, console.log('  PASS  ' + name))
  : (fail++, console.log('  FAIL  ' + name + (detail ? '  >> ' + detail : '')));

const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));

console.log('\n=== 1. manifest.json 与产物零漂移守卫 ===');
{
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  const editorSrc = fs.readFileSync(path.join(ROOT, 'script/编辑器.src.js'), 'utf8');
  const editorVer = (editorSrc.match(/const VERSION\s*=\s*'([\d.]+)'/) || [])[1];

  check('manifest.display_name 为 世界基底（自动）', manifest.display_name === '世界基底（自动）', manifest.display_name);
  check('manifest.js 指向 index.js 且文件存在', manifest.js === 'index.js' && fs.existsSync(path.join(ROOT, 'index.js')));
  check('manifest.css 指向 style.css 且文件存在', manifest.css === 'style.css' && fs.existsSync(path.join(ROOT, 'style.css')));
  check('manifest.version 与编辑器 VERSION 一致', manifest.version === editorVer, manifest.version + ' vs ' + editorVer);
  check('manifest.generate_interceptor 已注册', manifest.generate_interceptor === 'worldBaseAutoInterceptor');
  check('manifest.hooks 含 activate / enable / disable / delete',
    manifest.hooks && manifest.hooks.activate && manifest.hooks.enable && manifest.hooks.disable && manifest.hooks.delete);
  check('manifest.hooks.chatSurface = registerChatSurface（TauriTavern 内容处理器入口）', manifest.hooks && manifest.hooks.chatSurface === 'registerChatSurface');

  let ok = true, err = '';
  try { execFileSync(process.execPath, [path.join(ROOT, 'ext/build-ext.mjs'), '--check'], { stdio: 'pipe' }); }
  catch (e) { ok = false; err = String(e.stderr || e.stdout || e.message).slice(0, 160); }
  check('★★ ext/build-ext.mjs --check 通过（ext/rules.js + editor.js = 源）', ok, err);
}

/* 准备宿主页面 JSDOM（无任何酒馆助手全局 API，含真实 #world_info 多选框） */
const dom = new JSDOM(`<!doctype html><html><body>
  <select id="world_info" multiple></select>
  <div id="sheld" style="height:800px">
    <div id="chat">
      <div class="mes" mesid="0"><div class="mes_text">玩家发言</div></div>
      <div class="mes" mesid="1"><div class="mes_text"></div></div>
    </div>
  </div>
  <div id="extensionsMenu"></div>
  <div id="extensions_settings2"></div>
</body></html>`, { url: 'http://localhost:8000/' });

const origGlobals = {
  window: globalThis.window,
  document: globalThis.document,
  MutationObserver: globalThis.MutationObserver,
  SillyTavern: globalThis.SillyTavern,
  __SJDA_EXT_NO_AUTOBOOT: globalThis.__SJDA_EXT_NO_AUTOBOOT,
};

globalThis.window = dom.window;
globalThis.document = dom.window.document;
let moDisconnectCount = 0;
const origMoDisconnect = dom.window.MutationObserver.prototype.disconnect;
dom.window.MutationObserver.prototype.disconnect = function (...args) {
  moDisconnectCount++;
  return origMoDisconnect.apply(this, args);
};
globalThis.MutationObserver = dom.window.MutationObserver;
globalThis.__SJDA_EXT_NO_AUTOBOOT = true;
dom.window.toastr = { success() {}, warning() {}, error() {}, info() {} };

const listeners = {};
const injections = {};
const worldStore = new Map();
let selectedWorldInfo = [];
let savedWorldInfoCount = 0;
let updateWorldInfoListCount = 0;
let savedMetaCount = 0;
let savedSettingsCount = 0;

function isTrueBooleanStrict(arg) {
  return ['on', 'true', '1'].includes(arg.trim().toLowerCase());
}

function rebuildWorldInfoSelect() {
  const sel = dom.window.document.getElementById('world_info');
  sel.innerHTML = '';
  const names = Array.from(worldStore.keys());
  names.forEach((name, i) => {
    const opt = dom.window.document.createElement('option');
    opt.value = String(i);
    opt.textContent = name;
    opt.selected = selectedWorldInfo.includes(name);
    sel.appendChild(opt);
  });
}

const chat = [
  { is_user: true, name: '玩家', mes: '我去码头找老陈。' },
  {
    is_user: false,
    name: '旁白',
    mes: '码头上雾气弥漫。\n\n<world_edit>\n+ 人物｜老陈｜码头老管事，左脚微跛。\n</world_edit>',
  },
];
let chatMetadata = {};
let messageFormattingCalls = 0;
/* 模拟 TauriTavern(1.19.1) / ST 1.15+ 的 MessageFormatter 单例：钩子注册后可被测试直接调用 */
const formatterHooks = [];
const fakeMessageFormatter = {
  stage: { BEFORE_REGEX: 'beforeRegex', AFTER_REGEX: 'afterRegex', AFTER_MARKDOWN: 'afterMarkdown' },
  order: { EARLIEST: 0, EARLY: 10, NORMAL: 50, LATE: 90, LATEST: 100 },
  addHook(fn, opts) { formatterHooks.push({ fn, opts: opts || {} }); },
};
const extensionSettings = {
  world_info: {},
  /* 预置上一版（dd87ff6，已撤回）遗留的 Global 隐藏正则 + 一条用户自己的美化正则：
   * 验证 activate 时只清理我们那条、保留用户脚本。 */
  regex: [
    { id: 'sjda-world-edit-hide', scriptName: '【世界基底（自动）】隐藏 <world_edit>', findRegex: '/x/g', replaceString: '', placement: [2], disabled: false, markdownOnly: true, promptOnly: false, runOnEdit: true },
    { id: 'test-user-beautify', scriptName: '通用正文美化', findRegex: '/<now_plot>([\\s\\S]*)<\\/now_plot>/gi', replaceString: '<div>$1</div>', placement: [2], disabled: false, markdownOnly: true, promptOnly: false, runOnEdit: true },
  ],
};

const fakeST = {
  getContext: () => ({
    chat,
    chatMetadata,
    chatId: 'ext-test-chat',
    getCurrentChatId: () => 'ext-test-chat',
    extensionSettings,
    event_types: {
      APP_READY: 'app_ready',
      GENERATION_AFTER_COMMANDS: 'generation_after_commands',
      MESSAGE_SENT: 'message_sent',
      MESSAGE_RECEIVED: 'message_received',
      MESSAGE_UPDATED: 'message_updated',
      MESSAGE_EDITED: 'message_edited',
      MESSAGE_SWIPED: 'message_swiped',
      MESSAGE_DELETED: 'message_deleted',
      CHAT_CHANGED: 'chat_id_changed',
      CHAT_LOADED: 'chat_loaded',
      PERSONA_CHANGED: 'persona_changed',
      GENERATION_ENDED: 'generation_ended',
      CHARACTER_MESSAGE_RENDERED: 'character_message_rendered',
      MORE_MESSAGES_LOADED: 'more_messages_loaded',
      STREAM_TOKEN_RECEIVED: 'stream_token_received',
      WORLDINFO_ENTRIES_LOADED: 'worldinfo_entries_loaded',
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
    updateChatMetadata(nv, reset) {
      chatMetadata = reset ? { ...nv } : { ...chatMetadata, ...nv };
    },
    saveMetadata() { savedMetaCount++; },
    saveSettingsDebounced() { savedSettingsCount++; },
    getWorldInfoNames: () => Array.from(worldStore.keys()),
    async loadWorldInfo(name) {
      return worldStore.has(name) ? structuredClone(worldStore.get(name)) : null;
    },
    async saveWorldInfo(name, data) {
      savedWorldInfoCount++;
      worldStore.set(name, data);
      fire('worldinfo_updated', name, data);
    },
    async updateWorldInfoList() {
      updateWorldInfoListCount++;
      rebuildWorldInfoSelect();
    },
    reloadWorldInfoEditor() {},
    SlashCommandParser: {
      commands: {
        world: {
          callback(args, text) {
            isTrueBooleanStrict(args.silent);
            const targetName = String(text || '').trim();
            const sel = dom.window.document.getElementById('world_info');
            const opt = Array.from(sel.options).find((o) => o.textContent.trim().toLowerCase() === targetName.toLowerCase());
            if (!opt) throw new Error('World not found: ' + targetName);
            const realName = opt.textContent.trim();
            if (args.state === 'off') {
              const idx = selectedWorldInfo.indexOf(realName);
              if (idx !== -1) selectedWorldInfo.splice(idx, 1);
              opt.selected = false;
            } else {
              selectedWorldInfo.push(realName);
              opt.selected = true;
            }
            savedSettingsCount++;
            fire('worldinfo_settings_updated');
            return '';
          },
        },
      },
    },
    messageFormatter: fakeMessageFormatter,
    messageFormatting(mes) {
      messageFormattingCalls++;
      return '<p>' + String(mes).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>') + '</p>';
    },
  }),
};
globalThis.SillyTavern = fakeST;

const fire = (ev, ...args) => {
  for (const cb of (listeners[ev] || []).slice()) cb(...args);
};

/* 模拟 ST 初始渲染（尚未隐藏时，原文带 <world_edit> 进 DOM） */
dom.window.document.querySelector('#chat .mes[mesid="1"] .mes_text').innerHTML =
  fakeST.getContext().messageFormatting(chat[1].mes);

const extMod = await import(pathToFileURL(path.join(ROOT, 'index.js')).href);
const rulesMod = await import(pathToFileURL(path.join(ROOT, 'ext/rules.js')).href);

console.log('\n=== 2. 纯函数 stripWorldEdit 与规则世界书构建 ===');
{
  const s1 = '夜色降临。\n\n<world_edit>\n+ 人物｜阿青｜守门人。\n</world_edit>';
  check('标准 <world_edit> 剥离干净', extMod.stripWorldEdit(s1) === '夜色降临。', JSON.stringify(extMod.stripWorldEdit(s1)));

  const s2 = '对话结束。\n<世界编辑>\n~ 人物｜阿青｜正文:受了伤。\n</世界编辑>';
  check('中文别名 <世界编辑> 同样剥离', extMod.stripWorldEdit(s2) === '对话结束。', JSON.stringify(extMod.stripWorldEdit(s2)));

  const s3 = '正文。\n</tableEdit><world_edit>\n+ 器物｜铜铃｜旧物。\n</world_edit>';
  check('兼容 </tableEdit> 同行共存（保留 </tableEdit>）', extMod.stripWorldEdit(s3) === '正文。\n</tableEdit>', JSON.stringify(extMod.stripWorldEdit(s3)));

  const s4 = '流式输出中……\n<world_edit>\n+ 人物｜未闭合';
  check('非流式不误删未闭合块', extMod.stripWorldEdit(s4, { streaming: false }) === s4);
  check('流式模式隐藏未闭合尾部 <world_edit>', extMod.stripWorldEdit(s4, { streaming: true }) === '流式输出中……', JSON.stringify(extMod.stripWorldEdit(s4, { streaming: true })));

  const s5 = '普通正文，没有任何区块。';
  check('普通正文原样返回', extMod.stripWorldEdit(s5) === s5);

  const s6 = '正文。\n```xml\n<world_edit>\n+ 人物｜老陈｜码头管事。\n</world_edit>\n```\n结尾。';
  check('代码围栏包裹的 <world_edit> 整段剥离',
    extMod.stripWorldEdit(s6) === '正文。\n结尾。', JSON.stringify(extMod.stripWorldEdit(s6)));

  const s7 = '前文。<world_edit>+ 器物｜铜铃｜旧物。</world_edit>后文。';
  check('同行紧邻 <world_edit> 剥离并保留前后正文',
    extMod.stripWorldEdit(s7) === '前文。后文。', JSON.stringify(extMod.stripWorldEdit(s7)));

  const s8 = '说明：格式是 `<world_edit>示例</world_edit>`。';
  check('行内反引号保护不被误删',
    extMod.stripWorldEdit(s8) === s8, JSON.stringify(extMod.stripWorldEdit(s8)));

  const entriesMap = JSON.parse(fs.readFileSync(path.join(ROOT, 'books/entries.json'), 'utf8'));
  const fragCount = Object.keys(entriesMap).length;
  check('BUILTIN_RULES 条数等于 books/entries.json（3 条）', rulesMod.BUILTIN_RULES.length === fragCount && fragCount === 3);
  let allExact = true;
  for (const r of rulesMod.BUILTIN_RULES) {
    const raw = fs.readFileSync(path.join(ROOT, 'books/frag', r.file), 'utf8').replace(/\r\n/g, '\n');
    if (r.content !== raw) allExact = false;
  }
  check('★★ 3 条内置规则正文逐字等于 books/frag/*.md', allExact);

  const wbAll = extMod.buildRulesWorldbookObject();
  const wbOff = extMod.buildRulesWorldbookObject({ enableWorldBase: false });
  check('规则世界书默认 3 条全启用且带 ignoreBudget + extensions.ignore_budget',
    Object.keys(wbAll.entries).length === 3
    && Object.values(wbAll.entries).every((e) => !e.disable && e.ignoreBudget && e.extensions && e.extensions.ignore_budget));
  check('关闭世界基底时 3 条全禁用',
    Object.values(wbOff.entries).every((e) => e.disable === true));
}

console.log('\n=== 3. 无酒馆助手启动：魔棒入口 + 设置抽屉 + 纯内存 WORLDINFO_ENTRIES_LOADED + 初始显示隐藏 ===');
{
  /* 预置旧版规则槽残留，验证启动时会被彻底清空 */
  injections.sjda_rule_top = { value: 'OLD', pos: 0, depth: 0, scan: false };
  injections.sjda_rule_d1 = { value: 'OLD', pos: 1, depth: 1, scan: false };
  injections.tsxt_rule_top = { value: 'OLD', pos: 0, depth: 0, scan: false };
  injections.tsxt_rule_d1 = { value: 'OLD', pos: 1, depth: 1, scan: false };

  extMod.activate();
  await tick();

  check('★ 启动后 __sjdaExtBuiltinHide 为 true（编辑器识别为插件内置隐藏）', globalThis.__sjdaExtBuiltinHide === true);
  check('★ 启动时自动清理上一版遗留的 Global 隐藏正则（只删我们那条，用户美化脚本保留）',
    extensionSettings.regex.length === 1 && extensionSettings.regex[0].id === 'test-user-beautify',
    JSON.stringify(extensionSettings.regex.map((x) => x && x.id)));
  check('★ 魔棒菜单挂载世界基底入口 #sjda-ext-menu-item', !!dom.window.document.getElementById('sjda-ext-menu-item'));
  check('★ ST 扩展设置抽屉 #sjda-ext-settings 已挂载', !!dom.window.document.getElementById('sjda-ext-settings'));

  check('★★★ 4 个旧 setExtensionPrompt 规则槽全部清空（pos=-1）',
    ['sjda_rule_top', 'sjda_rule_d1', 'tsxt_rule_top', 'tsxt_rule_d1']
      .every((k) => injections[k] && injections[k].value === '' && injections[k].pos === -1));

  check('★★★ 纯内存模式零磁盘世界书写入（savedWorldInfoCount=0 / worldStore.size=0）',
    savedWorldInfoCount === 0 && updateWorldInfoListCount === 0 && worldStore.size === 0);

  const payload = { globalLore: [], characterLore: [], chatLore: [], personaLore: [] };
  fire('worldinfo_entries_loaded', payload);
  check('★★★ WORLDINFO_ENTRIES_LOADED 精确注入 3 条到 globalLore（01 Before Char，02/03 @D depth 1）',
    payload.globalLore.length === 3
    && payload.globalLore[0].position === 0
    && payload.globalLore[1].position === 4 && payload.globalLore[1].depth === 1
    && payload.globalLore[2].position === 4 && payload.globalLore[2].depth === 1
    && payload.globalLore.every((e) => e.world === rulesMod.RULES_BOOK_NAME && e.ignoreBudget && e.extensions && e.extensions.ignore_budget));

  const mes1Html = dom.window.document.querySelector('#chat .mes[mesid="1"] .mes_text').innerHTML;
  check('★★ 初始聊天楼层的 <world_edit> 已在显示层隐藏',
    mes1Html.includes('码头上雾气弥漫') && !mes1Html.includes('world_edit') && !mes1Html.includes('老陈'), mes1Html);
  check('★★ 原始 chat[1].mes 一字未动（供脚本读取与回滚）', chat[1].mes.includes('<world_edit>') && chat[1].mes.includes('老陈'));
}

console.log('\n=== 4. 提示词拦截器 worldBaseAutoInterceptor（浅克隆不污染原聊天） ===');
{
  const promptChat = chat.slice();
  const origRef = chat[1];
  await globalThis.worldBaseAutoInterceptor(promptChat, 4096, () => {}, 'normal');
  check('★★ 提示词数组里第 1 楼已剥离 <world_edit>',
    promptChat[1].mes === '码头上雾气弥漫。', JSON.stringify(promptChat[1].mes));
  check('★★★ 拦截器浅克隆了消息对象，绝未原地修改原 chat[1].mes',
    promptChat[1] !== origRef && chat[1] === origRef && chat[1].mes.includes('<world_edit>'));
  check('拦截器保持 4 个旧规则槽为空',
    ['sjda_rule_top', 'sjda_rule_d1', 'tsxt_rule_top', 'tsxt_rule_d1']
      .every((k) => injections[k].value === '' && injections[k].pos === -1));
}

console.log('\n=== 5. 流式隐藏 + AI 新回复消费写入与显示隐藏协同 ===');
{
  /* 新增第 2 楼 AI 消息：先模拟流式未闭合，再模拟完整落地 */
  chat.push({ is_user: false, name: '旁白', mes: '' });
  const m2 = dom.window.document.createElement('div');
  m2.className = 'mes';
  m2.setAttribute('mesid', '2');
  m2.innerHTML = '<div class="mes_text">风声骤起。<br>&lt;world_edit&gt;<br>+ 地理环境｜黑石桥</div>';
  dom.window.document.getElementById('chat').appendChild(m2);

  fire('stream_token_received', '风声骤起。\n<world_edit>\n+ 地理环境｜黑石桥');
  await new Promise((r) => setTimeout(r, 120));
  const streamHtml = m2.querySelector('.mes_text').innerHTML;
  check('★ 流式期间未闭合 <world_edit> 实时隐藏',
    streamHtml.includes('风声骤起') && !streamHtml.includes('黑石桥') && !streamHtml.includes('world_edit'), streamHtml);

  chat[2].mes = '风声骤起，桥头亮起灯笼。\n\n<world_edit>\n+ 地理环境｜黑石桥｜位置:城西｜介绍:城西石桥，夜里挂红灯笼。｜触发:黑石桥\n</world_edit>';
  m2.querySelector('.mes_text').innerHTML = fakeST.getContext().messageFormatting(chat[2].mes);
  fire('message_received', 2);
  fire('character_message_rendered', 2);

  const finalHtml = m2.querySelector('.mes_text').innerHTML;
  check('★★ 新楼层显示层隐藏 <world_edit>', finalHtml.includes('桥头亮起灯笼') && !finalHtml.includes('world_edit'), finalHtml);
  const baseObj = JSON.parse(chatMetadata.sjda_base || '{}');
  const geoCat = (baseObj.cats || []).find((c) => c.name === '地理环境');
  const bridge = geoCat && (geoCat.items || []).find((it) => it.title === '黑石桥');
  check('★★★ 同一轮 AI 写入的「黑石桥」已被编辑器成功消费并写入设定',
    !!bridge && !!bridge.fields && String(bridge.fields['介绍'] || '').includes('城西石桥'), JSON.stringify(bridge));
}

console.log('\n=== 5b. 显示层隐藏「就地清理」（保住正文美化 iframe 等第三方后处理） ===');
{
  const chatEl = dom.window.document.getElementById('chat');
  const addMes = (id, mesText, inner) => {
    chat.push({ is_user: false, name: '旁白', mes: mesText });
    const m = dom.window.document.createElement('div');
    m.className = 'mes';
    m.setAttribute('mesid', String(id));
    m.innerHTML = '<div class="mes_text">' + inner + '</div>';
    chatEl.appendChild(m);
    return m;
  };
  const before = chat.length;

  /* A. 块文本单独成段 + 前面有美化卡片（iframe）→ 只删块段落，美化卡片必须保留 */
  const mA = addMes(3,
    '正文一句。\n\n<world_edit>\n~ 角色｜测试｜爱好:读书\n! 设定方向｜测试方向｜达成\n</world_edit>',
    '<p>正文一句。</p><div class="beauty-card" data-mark="1"><iframe srcdoc="beauty"></iframe></div><p>~ 角色｜测试｜爱好:读书<br>! 设定方向｜测试方向｜达成</p>');
  fire('character_message_rendered', 3);
  const htmlA = mA.querySelector('.mes_text').innerHTML;
  check('★★ 有块楼层：就地清理块段落、保留美化卡片（不整条重绘）',
    htmlA.includes('data-mark="1"') && htmlA.includes('正文一句')
    && !htmlA.includes('设定方向') && !htmlA.includes('角色｜测试') && !htmlA.includes('world_edit'), htmlA);

  /* B. DOM 里已无块（渲染期钩子/正则已删）→ 只记指纹、绝不重绘 */
  const mB = addMes(4,
    '另一句正文。\n\n<world_edit>\n~ 角色｜测试｜爱好:散步\n</world_edit>',
    '<p>另一句正文。</p><div class="beauty-card" data-mark="2">kept</div>');
  fire('character_message_rendered', 4);
  const htmlB = mB.querySelector('.mes_text').innerHTML;
  check('★★ DOM 干净（渲染期已删块）时绝不整条重绘（美化卡片保留）',
    htmlB.includes('data-mark="2"') && htmlB.includes('kept'), htmlB);

  /* C. 块文本与正文混在同一段 → 就地只剪掉探针文字（不再整条重绘） */
  const mC = addMes(5,
    '混排正文。\n<world_edit>\n~ 角色｜测试｜爱好:跑步\n</world_edit>',
    '<p>混排正文。~ 角色｜测试｜爱好:跑步</p>');
  const callsBeforeC = messageFormattingCalls;
  fire('character_message_rendered', 5);
  const htmlC = mC.querySelector('.mes_text').innerHTML;
  check('★★ 混排段落就地剪掉块行（不整条重绘），块不泄漏、正文保留',
    htmlC.includes('混排正文') && !htmlC.includes('跑步') && !htmlC.includes('world_edit')
    && messageFormattingCalls === callsBeforeC, htmlC);

  /* D. 块行被卷进美化代码块（pre>code，模拟「<now_plot> 里包了 <world_edit>」）→ 剪探针但保留 TH-render iframe 卡片 */
  const mD = addMes(6,
    '正文。\n<world_edit>\n~ 角色｜卡片｜爱好:飞行\n</world_edit>',
    '<div class="TH-render" data-mark="3"><pre><code>&lt;!DOCTYPE html&gt;&lt;body&gt;正文 ~~~ 角色｜卡片｜爱好:飞行 ~~~&lt;/body&gt;</code></pre><iframe srcdoc="beauty"></iframe></div>');
  const callsBeforeD = messageFormattingCalls;
  fire('character_message_rendered', 6);
  const htmlD = mD.querySelector('.mes_text').innerHTML;
  check('★★ 块行卷进代码块时：保住 TH-render + iframe 卡片，剪掉块行，绝不整条重绘',
    htmlD.includes('class="TH-render"') && htmlD.includes('<iframe') && htmlD.includes('DOCTYPE')
    && !htmlD.includes('爱好:飞行') && !htmlD.includes('world_edit')
    && messageFormattingCalls === callsBeforeD, htmlD);

  /* D2. 残留清不掉（标签字面藏在属性里）但含 TH-render 卡片 → 跳过整条重绘（不拆卡片），诊断行记录 */
  const mD2 = addMes(7,
    '正文。\n<world_edit>\n~ 角色｜测试｜爱好:下棋\n</world_edit>',
    '<div class="TH-render" data-mark="4"><pre><code>x</code></pre><iframe srcdoc="beauty"></iframe></div>');
  const attrNode = dom.window.document.createElement('div');
  attrNode.setAttribute('data-note', '<world_edit>');
  mD2.querySelector('.mes_text').appendChild(attrNode);
  const callsBeforeD2 = messageFormattingCalls;
  fire('character_message_rendered', 7);
  const htmlD2 = mD2.querySelector('.mes_text').innerHTML;
  check('★★ 清不干净且含前端卡片 → 跳过整条重绘（iframe 卡片保留）',
    htmlD2.includes('class="TH-render"') && htmlD2.includes('<iframe') && htmlD2.includes('data-mark="4"')
    && messageFormattingCalls === callsBeforeD2, htmlD2);
  {
    const diag = dom.window.document.querySelector('#sjda-ext-settings [data-sjda-exts-diag]');
    check('★★ 设置抽屉有隐藏诊断行（钩子已挂 + 最近楼层状态）',
      !!diag && /钩子已挂/.test(diag.textContent) && /最近 #7/.test(diag.textContent), diag && diag.textContent);
  }

  /* E. messageFormatter BEFORE_REGEX 钩子：直接删块（含未闭合尾部） */
  {
    const hk = formatterHooks.find((x) => x.opts && x.opts.stage === 'beforeRegex');
    check('★ messageFormatter BEFORE_REGEX 钩子已注册（EARLIEST）', !!hk && hk.opts.order === 0);
    let res = '';
    try { res = hk ? hk.fn('正文。\n<world_edit>\n~ 角色｜钩子｜爱好:游泳', { isUser: false, isReasoning: false }) : ''; } catch (e) {}
    check('★★ 钩子直接删块（完整块 / 漏写闭标签的尾部都删）',
      res.includes('正文') && !res.includes('角色｜钩子') && !res.includes('world_edit'), res);
  }

  /* F. TauriTavern ChatSurface 内容处理器：在交给运行时前从 HTML 字符串剪块 */
  {
    let captured = null;
    globalThis.__TAURITAVERN__ = {
      api: {
        chatSurface: {
          isManagedOwnershipRequired: () => true,
          registerContentProcessor(def) { captured = def; return { refresh() {} }; },
        },
      },
    };
    extMod.registerChatSurface();
    check('★ registerChatSurface 注册内容处理器（world-base-auto/world-edit-hide）',
      !!captured && captured.id === 'world-base-auto/world-edit-hide');
    const out = captured
      ? await captured.prepare(
        { message: { mes: '正文一句。\n\n<world_edit>\n~ 角色｜处理器｜爱好:钓鱼\n</world_edit>' }, mesid: 9 },
        async () => '<p>正文一句。</p><p>~ 角色｜处理器｜爱好:钓鱼</p>')
      : '';
    check('★★ 内容处理器在交给运行时前剪掉块（正文保留、块行消失）',
      out.includes('正文一句') && !out.includes('钓鱼') && !out.includes('world_edit'), out);
    const outInside = captured
      ? await captured.prepare(
        { message: { mes: '正文。\n<world_edit>\n~ 角色｜内嵌｜爱好:画画\n</world_edit>' }, mesid: 10 },
        async () => '<div class="TH-render"><pre><code>&lt;body&gt;正文 ~~~ 角色｜内嵌｜爱好:画画&lt;/body&gt;</code></pre></div>')
      : '';
    check('★★ 块行在代码块里也能剪掉（预处理阶段 HTML 已干净，运行时不会再看到块）',
      outInside.includes('TH-render') && outInside.includes('正文') && !outInside.includes('画画'), outInside);
    const clean = '<p>正文一句。</p>';
    const out2 = captured
      ? await captured.prepare({ message: { mes: '正文一句。' }, mesid: 11 }, async () => clean)
      : '';
    check('★ 无 <world_edit> 的楼层 HTML 原样返回（不解析不改写）', out2 === clean, out2);
    delete globalThis.__TAURITAVERN__;
  }

  /* 清理测试楼层 */
  chat.length = before;
  [3, 4, 5, 6, 7].forEach((id) => { const n = chatEl.querySelector('.mes[mesid="' + id + '"]'); if (n) n.remove(); });
}

console.log('\n=== 6. 扩展设置抽屉打开单面板 + 旧世界书冲突提醒 + 热启停开关 ===');
{
  const settingsEl = dom.window.document.getElementById('sjda-ext-settings');
  settingsEl.querySelector('[data-sjda-exts-open="editor"]').click();
  check('点抽屉按钮可打开世界基底面板 #sjda-panel', !!dom.window.document.getElementById('sjda-panel'));
  check('不再有特殊系统面板入口', !settingsEl.querySelector('[data-sjda-exts-open="special"]') && !dom.window.document.getElementById('tsxt-panel'));

  fire('chat_id_changed');
  const warnEl = settingsEl.querySelector('[data-sjda-exts-warn]');
  check('纯内存模式下无冲突警告', warnEl && warnEl.style.display === 'none', warnEl && warnEl.textContent);

  /* 热关闭世界基底 → 魔棒项移除、内存注入 0 条 */
  const wbChk = settingsEl.querySelector('[data-sjda-exts-opt="enableWorldBase"]');
  wbChk.checked = false;
  wbChk.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  await tick();
  const pNoWb = { globalLore: [], characterLore: [], chatLore: [], personaLore: [] };
  fire('worldinfo_entries_loaded', pNoWb);
  check('热关闭世界基底：魔棒项移除、tsxt 旧槽清空、仅内存注入 0 条',
    !dom.window.document.getElementById('sjda-ext-menu-item')
    && injections.tsxt_state.value === '' && injections.tsxt_dir.value === ''
    && injections.tsxt_rule_top.value === '' && injections.tsxt_rule_d1.value === ''
    && pNoWb.globalLore.length === 0);

  /* 热重新打开世界基底 → 恢复注入 3 条 */
  wbChk.checked = true;
  wbChk.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  await tick();
  const pAllOn = { globalLore: [], characterLore: [], chatLore: [], personaLore: [] };
  fire('worldinfo_entries_loaded', pAllOn);
  check('热重启世界基底：魔棒项与内存注入 3 条恢复',
    !!dom.window.document.getElementById('sjda-ext-menu-item')
    && pAllOn.globalLore.length === 3);

  /* 热关闭内置隐藏 → 原文回显，再打开重新隐藏 */
  const hideChk = settingsEl.querySelector('[data-sjda-exts-opt="builtinHide"]');
  hideChk.checked = false;
  hideChk.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  const restoredHtml = dom.window.document.querySelector('#chat .mes[mesid="1"] .mes_text').innerHTML;
  check('关闭内置隐藏后 __sjdaExtBuiltinHide=false 且回显原文',
    globalThis.__sjdaExtBuiltinHide === false && restoredHtml.includes('world_edit'));

  hideChk.checked = true;
  hideChk.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  const rehiddenHtml = dom.window.document.querySelector('#chat .mes[mesid="1"] .mes_text').innerHTML;
  check('重新开启内置隐藏后再次隐藏',
    globalThis.__sjdaExtBuiltinHide === true && !rehiddenHtml.includes('world_edit'));
  check('开关改动触发了 saveSettingsDebounced', savedSettingsCount >= 4, String(savedSettingsCount));
}

console.log('\n=== 7. onDisable() 彻底卸载清理 ===');
{
  const moBefore = moDisconnectCount;
  await extMod.onDisable();
  check('卸载时已调用 MutationObserver.disconnect() 断开聊天观察器', moDisconnectCount > moBefore, moBefore + ' -> ' + moDisconnectCount);
  const pAfterOff = { globalLore: [], characterLore: [], chatLore: [], personaLore: [] };
  fire('worldinfo_entries_loaded', pAfterOff);
  check('卸载后已解除 WORLDINFO_ENTRIES_LOADED 监听，不再注入条目', pAfterOff.globalLore.length === 0);
  check('卸载后全部 4 个旧规则槽保持清空',
    injections.sjda_rule_top.value === '' && injections.sjda_rule_d1.value === ''
    && injections.tsxt_rule_top.value === '' && injections.tsxt_rule_d1.value === '');
  check('卸载后动态注入槽（sjda_base / sjda_before / tsxt_state / tsxt_dir）清空',
    injections.sjda_base.value === '' && injections.sjda_before.value === ''
    && injections.tsxt_state.value === '' && injections.tsxt_dir.value === '');
  check('卸载后魔棒入口与扩展设置抽屉全部移除',
    !dom.window.document.getElementById('sjda-ext-menu-item')
    && !dom.window.document.getElementById('sjda-ext-settings'));
  check('卸载后 __sjdaExtBuiltinHide 归零', globalThis.__sjdaExtBuiltinHide === false);
}

/* 恢复全局，退出 */
Object.assign(globalThis, origGlobals);

console.log('\n=== 9. 副 API 模式规则切换（v5.2.0）：01/02/03 换成 books/sub 文本 ===');
{
  const savedMode = globalThis.__sjdaMode;
  try {
    globalThis.__sjdaMode = 'main';
    const mainEntries = extMod.buildMemoryWorldInfoEntries();
    globalThis.__sjdaMode = 'sub';
    const subEntries = extMod.buildMemoryWorldInfoEntries();
    const byUid = (arr, u) => arr.find((e) => Number(e.uid) === u) || {};
    const m0 = byUid(mainEntries, 0), m1 = byUid(mainEntries, 1), m2 = byUid(mainEntries, 2);
    const s0 = byUid(subEntries, 0), s1 = byUid(subEntries, 1), s2 = byUid(subEntries, 2);
    check('主模式：01/02/03 为写入协议版（含 <world_edit> / 设定写入协议）',
      /<world_edit> 区块改动/.test(String(m0.content)) && /<world_edit> 区块/.test(String(m1.content)) && /设定写入协议/.test(String(m2.content)));
    check('副 API 模式：01 改为「设定交由后台记录，正文只管演绎」（不再指示 AI 写 <world_edit> 区块改动）',
      /设定交由后台记录/.test(String(s0.content)) && !/正文末尾的 <world_edit> 区块改动/.test(String(s0.content)));
    check('副 API 模式：02 改为「设定由后台管理员自动记录；不要输出 <world_edit> 区块」',
      /后台管理员根据正文自动记录/.test(String(s1.content)) && /不要输出 <world_edit> 区块/.test(String(s1.content)) && !/设定只能通过/.test(String(s1.content)));
    check('副 API 模式：03 换成短提示「设定维护方式（副 API 模式）」（不含写入协议/字段表）',
      /设定维护方式（副 API 模式）/.test(String(s2.content)) && /不要输出 <world_edit> 区块/.test(String(s2.content))
      && !/设定写入协议/.test(String(s2.content)) && !/8 类字段键/.test(String(s2.content)),
      String(s2.content).slice(0, 120));
    check('副 API 模式：条目数仍 3 条，且 02/03 内容换成副模式文本',
      subEntries.length === 3 && String(s2.content) !== String(m2.content) && String(s1.content) !== String(m1.content));
    const wbSub = extMod.buildRulesWorldbookObject();
    check('buildRulesWorldbookObject（回退/导出）在副 API 模式下同样使用 books/sub 文本',
      /设定维护方式（副 API 模式）/.test(String(wbSub.entries['2'].content)));
    globalThis.__sjdaMode = 'main';
    const wbMain = extMod.buildRulesWorldbookObject();
    check('切回主模式后恢复写入协议文本（buildRulesWorldbookObject）', /设定写入协议/.test(String(wbMain.entries['2'].content)));
  } finally {
    if (savedMode === undefined) { try { delete globalThis.__sjdaMode; } catch (e) { globalThis.__sjdaMode = undefined; } }
    else globalThis.__sjdaMode = savedMode;
  }
}

console.log('\n=== 10. v6.10.0：stripPlotDirectives / insertPlotTagAtSelection / 历史标记剥离 / isUnmodifiedManagedWorldbook ===');
{
  check('stripPlotDirectives 剥离全角/半角/中英冒号标记并保护行内反引号',
    extMod.stripPlotDirectives('前文【剧情：林知夏推门】中段[剧情:下雨]`【剧情：代码里】`尾段') === '前文中段`【剧情：代码里】`尾段');
  check('stripPlotDirectives 无标记时原样返回',
    extMod.stripPlotDirectives('普通对话内容') === '普通对话内容');

  const insEmpty = extMod.insertPlotTagAtSelection('你好世界', 2, 2);
  check('insertPlotTagAtSelection 无选区插入【剧情：】且光标落在冒号后',
    insEmpty.value === '你好【剧情：】世界' && insEmpty.start === 6 && insEmpty.end === 6,
    JSON.stringify(insEmpty));

  const insWrap = extMod.insertPlotTagAtSelection('你好世界', 2, 4);
  check('insertPlotTagAtSelection 有选区一键包裹并把光标移到】后',
    insWrap.value === '你好【剧情：世界】' && insWrap.start === 9 && insWrap.end === 9,
    JSON.stringify(insWrap));

  // worldBaseAutoInterceptor: 仅剥离 < lastUserIdx 历史用户消息，不改原对象，不清空纯标记消息
  const cMock = {
    chatMetadata: { sjda_cats: { v: 1, cats: { '角色': { off: true } } } },
    extensionSettings: { world_base_auto: { enableWorldBase: true, builtinWorldInfo: true, builtinHide: true, plotQuickBtn: true, stripOldPlotTags: true } },
    event_types: {},
    eventSource: { on() {}, removeListener() {}, makeLast() {} },
    chat: [],
    setExtensionPrompt() {},
    messageFormatter: { addHook() {}, stage: { BEFORE_REGEX: 'beforeRegex' }, order: { EARLIEST: 0 } },
  };
  let hookAddCount = 0;
  cMock.messageFormatter.addHook = () => { hookAddCount++; };
  const prevST = globalThis.SillyTavern;
  try {
    globalThis.SillyTavern = { getContext: () => cMock };
    extMod.activate();
    extMod.teardownExtension();
    extMod.activate();
    check('反复启停扩展不会重复注册 messageFormatter 钩子', hookAddCount === 1, 'hookAddCount=' + hookAddCount);

    const m0 = { is_user: true, mes: '旧发言【剧情：让守卫放行】继续' };
    const m1 = { is_user: false, mes: 'AI 回复' };
    const m2 = { is_user: true, mes: '【剧情：纯标记历史】' };
    const m3 = { is_user: false, mes: 'AI 回复 2' };
    const m4 = { is_user: true, mes: '最新发言【剧情：门外响起脚步声】' };
    const chatReq = [m0, m1, m2, m3, m4];
    await extMod.worldBaseAutoInterceptor(chatReq, 0, () => {}, 'normal');
    check('拦截器剥离历史用户楼层【剧情：…】且不改原对象',
      chatReq[0] !== m0 && chatReq[0].mes === '旧发言继续' && m0.mes === '旧发言【剧情：让守卫放行】继续',
      JSON.stringify(chatReq[0]));
    check('拦截器不清空纯标记历史用户消息',
      chatReq[2] === m2 && chatReq[2].mes === '【剧情：纯标记历史】');
    check('拦截器保留最新用户楼层的【剧情：…】标记',
      chatReq[4] === m4 && chatReq[4].mes === '最新发言【剧情：门外响起脚步声】');

    const cleanBook = extMod.buildRulesWorldbookObject({ enableWorldBase: true }, 'main', {});
    check('isUnmodifiedManagedWorldbook 不受当前聊天 sjda_cats 干扰',
      extMod.isUnmodifiedManagedWorldbook(cleanBook) === true);

    // DOM: v6.16.0 #sjda-input-qr-group 融入可见 #qr--bar 同排 / 双按钮插入 / 自愈 / 隐藏降级 / 开关隐显 / 卸载清理
    const prevDoc = globalThis.document;
    const prevWin = globalThis.window;
    try {
      const qrDom = new JSDOM('<!doctype html><html><body><div id="form_sheld"><div id="qr--bar"><div class="qr--buttons"><button type="button" class="qr--button" id="native-qr-1">原生</button></div></div><div id="nonQRFormItems"><form id="send_form"><textarea id="send_textarea"></textarea></form></div></div><div id="extensions_settings2"></div></body></html>');
      globalThis.window = qrDom.window;
      globalThis.document = qrDom.window.document;
      extMod.teardownExtension();
      cMock.extensionSettings.world_base_auto.plotQuickBtn = true;
      extMod.activate();
      const qrBar = qrDom.window.document.getElementById('qr--bar');
      const qrBtns = qrBar.querySelector('.qr--buttons');
      const inlineGroup = qrDom.window.document.getElementById('sjda-input-qr-group');
      const fallbackBar = qrDom.window.document.getElementById('sjda-plot-qr-bar');
      const plotBtn = inlineGroup && inlineGroup.querySelector('[data-sjda-insert-tag="plot"][data-sjda-insert-plot="1"]');
      const settingBtn = inlineGroup && inlineGroup.querySelector('[data-sjda-insert-tag="setting"]');
      check('可见 #qr--bar 时 #sjda-input-qr-group 融入 .qr--buttons 同排且无降级条',
        !!inlineGroup && qrBtns.contains(inlineGroup) && !fallbackBar && !!plotBtn && !!settingBtn);
      const ta = qrDom.window.document.getElementById('send_textarea');
      ta.value = '推开木门';
      ta.selectionStart = 2;
      ta.selectionEnd = 4;
      let inputFired = false;
      ta.addEventListener('input', () => { inputFired = true; });
      plotBtn.click();
      check('点击【剧情】按钮包裹选区并派发 input 事件',
        ta.value === '推开【剧情：木门】' && inputFired, ta.value);
      ta.value = '林知夏\n城主妹妹';
      ta.selectionStart = 0;
      ta.selectionEnd = ta.value.length;
      settingBtn.click();
      check('点击【设定】按钮支持多行选区包裹',
        ta.value === '【设定：林知夏\n城主妹妹】', ta.value);

      // 模拟原生 QR 重绘清空 #qr--bar → MutationObserver 自愈恢复
      qrBtns.innerHTML = '<button type="button" class="qr--button" id="native-qr-2">重绘</button>';
      await new Promise((r) => setTimeout(r, 25));
      const healedGroup = qrDom.window.document.getElementById('sjda-input-qr-group');
      check('原生 QR 重绘清空后 MutationObserver 自动自愈恢复双按钮组',
        !!healedGroup && qrBtns.contains(healedGroup) && !!qrDom.window.document.getElementById('native-qr-2'));

      // #qr--bar 隐藏 → 自动降级为 #sjda-plot-qr-bar
      qrBar.style.display = 'none';
      await new Promise((r) => setTimeout(r, 25));
      check('#qr--bar 隐藏后自动降级为独立 #sjda-plot-qr-bar',
        !qrDom.window.document.getElementById('sjda-input-qr-group') && !!qrDom.window.document.getElementById('sjda-plot-qr-bar'));

      // 恢复 #qr--bar 可见 → 重新融入
      qrBar.style.display = '';
      await new Promise((r) => setTimeout(r, 25));
      check('#qr--bar 恢复可见后重新融入同排并移除降级条',
        !!qrDom.window.document.getElementById('sjda-input-qr-group') && !qrDom.window.document.getElementById('sjda-plot-qr-bar'));

      const toggle = qrDom.window.document.querySelector('[data-sjda-exts-opt="plotQuickBtn"]');
      if (toggle) {
        toggle.checked = false;
        toggle.dispatchEvent(new qrDom.window.Event('change', { bubbles: true }));
        check('关闭 plotQuickBtn 开关后清理双按钮组',
          !qrDom.window.document.getElementById('sjda-input-qr-group') && !qrDom.window.document.getElementById('sjda-plot-qr-bar'));
        toggle.checked = true;
        toggle.dispatchEvent(new qrDom.window.Event('change', { bubbles: true }));
        check('重新开启 plotQuickBtn 开关后恢复双按钮组',
          !!qrDom.window.document.getElementById('sjda-input-qr-group'));
      }
      extMod.teardownExtension();
      check('卸载扩展后彻底清理且不删原生 QR 按钮',
        !qrDom.window.document.getElementById('sjda-input-qr-group')
        && !qrDom.window.document.getElementById('sjda-plot-qr-bar')
        && !!qrDom.window.document.getElementById('native-qr-2'));
    } finally {
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
    }

    // v6.16.0: 多行 / 多块 / 嵌套括号 / 代码围栏保护 / 历史【设定】防丢保险
    {
      const sample = [
        '前文',
        '【设定：林知夏【外号青锋】',
        '是城主妹妹】',
        '```md',
        '【设定：围栏内忽略】',
        '【剧情：围栏内忽略】',
        '```',
        '行内`【设定：行内忽略】`和[设定:第二块]',
        '未闭合【设定：不要吞噬尾巴',
      ].join('\n');
      const extracted = extMod.extractInputTags(sample, 'setting');
      check('extractInputTags 支持多行、多块、嵌套括号、代码围栏/行内保护且忽略未闭合',
        extracted.length === 2
        && extracted[0] === '林知夏【外号青锋】\n是城主妹妹'
        && extracted[1] === '第二块',
        JSON.stringify(extracted));
      const strippedOnlyPlot = extMod.stripInputTags('A【剧情：p1】B【设定：s1】C', { plot: true, setting: false });
      check('stripInputTags 支持按类型独立剥离',
        strippedOnlyPlot === 'AB【设定：s1】C', strippedOnlyPlot);
      const insSetting = extMod.insertInputTagAtSelection('第一行\n第二行', 0, 7, '设定');
      check('insertInputTagAtSelection 支持【设定：…】多行包裹',
        insSetting.value === '【设定：第一行\n第二行】' && insSetting.start === insSetting.value.length,
        JSON.stringify(insSetting));

      const weKeyTest = (m) => {
        const s = String((m && m.mes) || '');
        let h = 0;
        for (let i = 0; i < s.length; i++) h = ((h * 31) + s.charCodeAt(i)) | 0;
        const sd = (m && m.send_date != null && String(m.send_date) !== '') ? String(m.send_date) : '';
        return String(h) + '|' + String((m && m.swipe_id != null) ? m.swipe_id : 0) + '|' + s.length + (sd ? ('|' + sd) : '');
      };
      const aiSynced = { is_user: false, mes: 'AI已入库<world_edit>\n+ 角色｜林知夏\n</world_edit>', swipe_id: 0 };
      const aiWorldOff = { is_user: false, mes: 'AI关闭设定写入', swipe_id: 0 };
      const aiUnsynced = { is_user: false, mes: 'AI尚未入库', swipe_id: 0 };
      cMock.chatMetadata.sjda_ops = {
        patches: {
          [weKeyTest(aiSynced)]: { lines: ['+ 角色｜林知夏'] },
          [weKeyTest(aiWorldOff)]: { lines: [], worldOff: true },
        },
      };
      extMod.activate();
      const reqGuard = [
        { is_user: true, mes: '头1【设定：已入库】【剧情：旧剧情】尾1' },
        aiSynced,
        { is_user: true, mes: '头2【设定：worldOff保留】【剧情：旧剧情2】尾2' },
        aiWorldOff,
        { is_user: true, mes: '头3【设定：未入库保留】【剧情：旧剧情3】尾3' },
        aiUnsynced,
        { is_user: true, mes: '最新【设定：当前保留】【剧情：当前剧情】' },
      ];
      await extMod.worldBaseAutoInterceptor(reqGuard, 0, () => {}, 'normal');
      check('防丢保险：已入库且非 worldOff 的历史【设定：…】与【剧情：…】均剥离',
        reqGuard[0].mes === '头1尾1', JSON.stringify(reqGuard[0].mes));
      check('防丢保险：worldOff 补丁的历史【设定：…】暂缓剥离，【剧情：…】照常剥离',
        reqGuard[2].mes === '头2【设定：worldOff保留】尾2', JSON.stringify(reqGuard[2].mes));
      check('防丢保险：无补丁的历史【设定：…】暂缓剥离，【剧情：…】照常剥离',
        reqGuard[4].mes === '头3【设定：未入库保留】尾3', JSON.stringify(reqGuard[4].mes));
      check('防丢保险：最新用户楼层保留【设定】与【剧情】',
        reqGuard[6].mes === '最新【设定：当前保留】【剧情：当前剧情】', JSON.stringify(reqGuard[6].mes));

      // Round 2: JSON 字符串形态 sjda_ops（真机 kvSlot.write 存储格式）
      cMock.chatMetadata.sjda_ops = JSON.stringify({
        patches: {
          [weKeyTest(aiSynced)]: { lines: ['+ 角色｜林知夏'] },
          [weKeyTest(aiWorldOff)]: { lines: [], worldOff: true },
        },
      });
      const reqStr = [
        { is_user: true, mes: '头S【设定：字符串已入库】尾S' },
        aiSynced,
        { is_user: true, mes: '头W【设定：字符串worldOff】尾W' },
        aiWorldOff,
        { is_user: true, mes: '最新S【设定：保留】' },
      ];
      await extMod.worldBaseAutoInterceptor(reqStr, 0, () => {}, 'normal');
      check('防丢保险（R2）：JSON 字符串 sjda_ops 下已入库【设定：…】正常剥离且 worldOff 暂缓',
        reqStr[0].mes === '头S尾S' && reqStr[2].mes === '头W【设定：字符串worldOff】尾W',
        JSON.stringify([reqStr[0].mes, reqStr[2].mes]));

      // Round 2: 面板手改封存 basis（patches 被清空但 basis.n 与 last/mgrLast 已记录）继续剥离
      cMock.chatMetadata.sjda_ops = JSON.stringify({
        basis: { n: 2 },
        patches: {},
        last: { mesId: 1 },
      });
      const reqSealed = [
        { is_user: true, mes: '头B【设定：封存前已入库】尾B' },
        aiUnsynced,
        { is_user: true, mes: '头U【设定：封存后未入库】尾U' },
        { is_user: false, mes: '新AI未入库' },
        { is_user: true, mes: '最新B【设定：保留】' },
      ];
      await extMod.worldBaseAutoInterceptor(reqSealed, 0, () => {}, 'normal');
      check('防丢保险（R2）：面板编辑封存 basis 后旧楼层继续剥离，新未入库楼层暂缓',
        reqSealed[0].mes === '头B尾B' && reqSealed[2].mes === '头U【设定：封存后未入库】尾U',
        JSON.stringify([reqSealed[0].mes, reqSealed[2].mes]));

      // Round 2: 首次初始化空 basis（无 last / mgrLast，maxRecIdx = -1）不误剥离
      cMock.chatMetadata.sjda_ops = JSON.stringify({
        basis: { n: 4 },
        patches: {},
      });
      const reqInitBasis = [
        { is_user: true, mes: '头I【设定：初始空basis暂缓】尾I' },
        aiUnsynced,
        { is_user: true, mes: '最新I【设定：保留】' },
      ];
      await extMod.worldBaseAutoInterceptor(reqInitBasis, 0, () => {}, 'normal');
      check('防丢保险（R2）：无 last/mgrLast 的初始空 basis 不误剥离历史【设定：…】',
        reqInitBasis[0].mes === '头I【设定：初始空basis暂缓】尾I',
        JSON.stringify(reqInitBasis[0].mes));

      extMod.teardownExtension();
    }

    // v6.11.0: 悬浮球纯函数钳制与吸附 + 挂载 / 点击 / 开关隐显 / enableWorldBase 联动 / 卸载清理
    check('DEFAULT_SETTINGS.floatingBall 默认开启', extMod.DEFAULT_SETTINGS.floatingBall === true);
    const snapLeft = extMod.clampFloatingBallPos(80, 300, 1280, 720, 44);
    check('clampFloatingBallPos 左半屏自动吸附左边距 10px',
      snapLeft.side === 'left' && snapLeft.x === 10 && snapLeft.y === 300, JSON.stringify(snapLeft));
    const snapRight = extMod.clampFloatingBallPos(900, 300, 1280, 720, 44);
    check('clampFloatingBallPos 右半屏自动吸附右边距 10px',
      snapRight.side === 'right' && snapRight.x === 1280 - 44 - 10 && snapRight.y === 300, JSON.stringify(snapRight));
    const clampTop = extMod.clampFloatingBallPos(10, -50, 390, 844, 42);
    check('clampFloatingBallPos 顶边安全钳制 >= 56px', clampTop.y === 56 && clampTop.yRatio === 0, JSON.stringify(clampTop));
    const clampBot = extMod.clampFloatingBallPos(380, 9999, 390, 844, 42);
    check('clampFloatingBallPos 底边安全钳制避开底部 76px',
      clampBot.y === 844 - 42 - 76 && clampBot.yRatio === 1, JSON.stringify(clampBot));
    const clampShort = extMod.clampFloatingBallPos(10, 999, 320, 120, 42);
    check('clampFloatingBallPos 极矮视口安全退回 [8, vh-size-8]',
      clampShort.y >= 8 && clampShort.y <= 120 - 42 - 8, JSON.stringify(clampShort));

    const prevDoc2 = globalThis.document;
    const prevWin2 = globalThis.window;
    try {
      const fabDom = new JSDOM('<!doctype html><html><body><div id="extensions_settings2"></div></body></html>');
      globalThis.window = fabDom.window;
      globalThis.document = fabDom.window.document;
      extMod.teardownExtension();
      cMock.extensionSettings.world_base_auto.enableWorldBase = true;
      cMock.extensionSettings.world_base_auto.floatingBall = true;
      extMod.activate();
      const fab = fabDom.window.document.getElementById('sjda-fab');
      check('默认挂载悬浮球 #sjda-fab', !!fab && fab.tagName === 'BUTTON' && fab.getAttribute('data-sjda-fab') === '1');
      // 拖拽防误触 + 位置持久化（不打开面板，且写入 localStorage['sjda_fab_pos']）
      const prevLS = globalThis.localStorage;
      const lsMap = new Map();
      globalThis.localStorage = {
        getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
        setItem: (k, v) => { lsMap.set(String(k), String(v)); },
        removeItem: (k) => { lsMap.delete(k); },
      };
      try {
        const mkPtr = (type, x, y) => {
          const ev = new fabDom.window.Event(type, { bubbles: true, cancelable: true });
          ev.clientX = x;
          ev.clientY = y;
          ev.pointerId = 1;
          ev.button = 0;
          ev.pointerType = 'touch';
          return ev;
        };
        fab.dispatchEvent(mkPtr('pointerdown', 900, 300));
        fabDom.window.dispatchEvent(mkPtr('pointermove', 120, 220));
        fabDom.window.dispatchEvent(mkPtr('pointerup', 120, 220));
        fab.click();
        check('拖拽 >= 6px 后立即 click 不会误开面板', !fabDom.window.document.getElementById('sjda-panel'));
        const savedPosRaw = globalThis.localStorage.getItem('sjda_fab_pos');
        const savedPos = savedPosRaw ? JSON.parse(savedPosRaw) : null;
        check('拖拽松手后吸附并持久化位置到 localStorage[sjda_fab_pos]',
          !!savedPos && (savedPos.side === 'left' || savedPos.side === 'right') && typeof savedPos.yRatio === 'number' && savedPos.yRatio >= 0 && savedPos.yRatio <= 1,
          savedPosRaw || 'null');
      } finally {
        globalThis.localStorage = prevLS;
      }
      // 重建悬浮球验证单击打开面板（用新激活绕过防误触窗口）
      extMod.teardownExtension();
      extMod.activate();
      const fab2 = fabDom.window.document.getElementById('sjda-fab');
      fab2.click();
      check('单击悬浮球可触发打开面板（#sjda-panel）', !!fabDom.window.document.getElementById('sjda-panel'));
      const fabToggle = fabDom.window.document.querySelector('[data-sjda-exts-opt="floatingBall"]');
      check('扩展设置抽屉包含 floatingBall 开关', !!fabToggle);
      if (fabToggle) {
        fabToggle.checked = false;
        fabToggle.dispatchEvent(new fabDom.window.Event('change', { bubbles: true }));
        check('关闭 floatingBall 开关后隐藏 #sjda-fab', !fabDom.window.document.getElementById('sjda-fab'));
        fabToggle.checked = true;
        fabToggle.dispatchEvent(new fabDom.window.Event('change', { bubbles: true }));
        check('重新开启 floatingBall 开关后恢复 #sjda-fab', !!fabDom.window.document.getElementById('sjda-fab'));
      }
      const wbToggle = fabDom.window.document.querySelector('[data-sjda-exts-opt="enableWorldBase"]');
      if (wbToggle) {
        wbToggle.checked = false;
        wbToggle.dispatchEvent(new fabDom.window.Event('change', { bubbles: true }));
        check('关闭 enableWorldBase 开关后联动隐藏 #sjda-fab', !fabDom.window.document.getElementById('sjda-fab'));
        wbToggle.checked = true;
        wbToggle.dispatchEvent(new fabDom.window.Event('change', { bubbles: true }));
        check('重新开启 enableWorldBase 开关后联动恢复 #sjda-fab', !!fabDom.window.document.getElementById('sjda-fab'));
      }
      extMod.teardownExtension();
      check('卸载扩展后彻底清理 #sjda-fab', !fabDom.window.document.getElementById('sjda-fab'));
    } finally {
      globalThis.document = prevDoc2;
      globalThis.window = prevWin2;
    }
  } finally {
    try { extMod.teardownExtension(); } catch (e) {}
    globalThis.SillyTavern = prevST;
  }
}

console.log('\n=== 14. v6.18.0：红点延迟挂载回放、流式快筛节流与观察器增量/纯删节点 ===');
{
  const prevST = globalThis.SillyTavern;
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevMO = globalThis.MutationObserver;
  try {
    const dom14 = new JSDOM('<!doctype html><html><body><div id="chat">'
      + '<div class="mes" mesid="0"><div class="mes_text">hello world</div></div>'
      + '<div class="mes" mesid="1"><div class="mes_text">正文<world_edit>+ 角色｜甲</world_edit></div></div>'
      + '</div></body></html>', { url: 'http://localhost/' });
    const evs = {};
    const on = (e, cb) => { (evs[e] = evs[e] || []).push(cb); };
    const emit = (e, ...a) => { for (const cb of (evs[e] || [])) cb(...a); };
    const chatArr = [
      { is_user: true, mes: 'hello world' },
      { is_user: false, mes: '正文<world_edit>+ 角色｜甲</world_edit>' },
    ];
    const store14 = new Map([['sjda_mgrcfg', JSON.stringify({ mode: 'sub', rounds: 6 })]]);
    const stCtx = {
      chat: chatArr,
      chatMetadata: {
        sjda_ops: JSON.stringify({ v: 2, mgrLast: { floor: 2, at: 1, err: '网关超时 504' } }),
      },
      accountStorage: {
        getItem: (k) => (store14.has(k) ? store14.get(k) : null),
        setItem: (k, v) => { store14.set(k, v); },
      },
      extensionSettings: { world_base_auto: { enableWorldBase: true, builtinHide: true, floatingBall: true, builtinWorldInfo: false } },
      event_types: {
        STREAM_TOKEN_RECEIVED: 'stream',
        GENERATION_ENDED: 'gen_end',
        CHAT_CHANGED: 'chat_changed',
      },
      eventSource: { on, makeLast: on, removeListener() {}, off() {} },
      setExtensionPrompt() {},
      saveSettingsDebounced() {},
      saveMetadataDebounced() {},
      getCurrentChatId: () => 'c14',
    };
    let moCb = null;
    class MockMO {
      constructor(cb) { moCb = cb; }
      observe() {}
      disconnect() { moCb = null; }
    }
    globalThis.SillyTavern = { getContext: () => stCtx };
    globalThis.document = dom14.window.document;
    globalThis.window = dom14.window;
    globalThis.MutationObserver = MockMO;

    // 14.1 副模式首启时 chatMetadata.sjda_ops 已含 mgrLast.err：bootAfterChatReady() 先缓存红点，随后挂载 #sjda-fab 自动回放
    check('14.1a activate 前 #sjda-fab 尚未挂载',
      !dom14.window.document.getElementById('sjda-fab'));
    extMod.activate();
    const fabBtn = dom14.window.document.getElementById('sjda-fab');
    check('14.1b activate() 后挂载的 #sjda-fab 自动回放 .has-err 红点与失败摘要 title',
      !!fabBtn && fabBtn.classList.contains('has-err') && /504/.test(String(fabBtn.getAttribute('title') || '')),
      fabBtn ? `${fabBtn.className} | ${fabBtn.getAttribute('title')}` : 'no-fab');
    extMod.syncFloatingBallBadge(false, '');
    check('14.1c syncFloatingBallBadge(false) 立即移除红点并恢复默认 title',
      !fabBtn.classList.contains('has-err') && !/最近执行失败/.test(String(fabBtn.getAttribute('title') || '')));

    // 14.2 STREAM_TOKEN_RECEIVED 无 <world_edit> 快筛零 DOM 修改 + 有块 80ms 节流与 GENERATION_ENDED 清除
    const mes1Text = dom14.window.document.querySelector('.mes[mesid="1"] .mes_text');
    mes1Text.innerHTML = '纯正文流式片段';
    emit('stream', '纯正文流式片段');
    await new Promise((r) => setTimeout(r, 20));
    check('14.2a 流式正文不含 <world_edit> 时快筛直接跳过',
      mes1Text.innerHTML === '纯正文流式片段');
    mes1Text.innerHTML = '正文<world_edit>+ 角色｜乙</world_edit>';
    emit('stream', '正文<world_edit>+ 角色｜乙</world_edit>');
    await new Promise((r) => setTimeout(r, 15));
    check('14.2b 命中 <world_edit> 后进入 80ms 节流等待',
      mes1Text.innerHTML.includes('world_edit'));
    await new Promise((r) => setTimeout(r, 95));
    check('14.2c 节流到期后执行隐藏清洗',
      !mes1Text.innerHTML.includes('world_edit'));
    emit('stream', '新流<world_edit>+ 角色｜丙</world_edit>');
    emit('gen_end');
    await new Promise((r) => setTimeout(r, 100));
    check('14.2d GENERATION_ENDED 立即清除节流计时器并完成终态清洗',
      !mes1Text.innerHTML.includes('world_edit'));

    // 14.3 MutationObserver 纯删节点不触发全量重扫 + 单楼新增节点仅清洗变动楼层
    const mes0El = dom14.window.document.querySelector('.mes[mesid="0"]');
    const mes1El = dom14.window.document.querySelector('.mes[mesid="1"]');
    const mes0Text = mes0El.querySelector('.mes_text');
    mes0Text.innerHTML = '待测0<world_edit>+ 角色｜零</world_edit>';
    mes1Text.innerHTML = '待测1<world_edit>+ 角色｜一</world_edit>';
    if (moCb) {
      moCb([{
        type: 'childList',
        target: dom14.window.document.getElementById('chat'),
        addedNodes: [],
        removedNodes: [dom14.window.document.createElement('div')],
      }]);
    }
    await new Promise((r) => setTimeout(r, 55));
    check('14.3a MutationObserver 纯删节点不触发全量重扫',
      mes0Text.innerHTML.includes('world_edit') && mes1Text.innerHTML.includes('world_edit'));
    if (moCb) {
      moCb([{
        type: 'childList',
        target: mes1Text,
        addedNodes: [dom14.window.document.createElement('span')],
        removedNodes: [],
      }]);
    }
    await new Promise((r) => setTimeout(r, 55));
    check('14.3b MutationObserver 单楼变更仅增量清洗对应楼层（mesid=1）',
      mes0Text.innerHTML.includes('world_edit') && !mes1Text.innerHTML.includes('world_edit'));
  } finally {
    try { extMod.teardownExtension(); } catch (e) {}
    globalThis.SillyTavern = prevST;
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.MutationObserver = prevMO;
  }
}

console.log('\n----------------------------------------');
console.log(`结果：${pass} 通过 / ${fail} 失败`);
process.exit(fail > 0 ? 1 : 0);
