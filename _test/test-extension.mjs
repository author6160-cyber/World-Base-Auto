/* ============================================================
 * 世界基底（自动） · ST 原生扩展综合回归测试
 * ------------------------------------------------------------
 * 覆盖：
 *   1. manifest.json 结构 + ext/build-ext.mjs --check 零漂移守卫
 *   2. 纯函数 stripWorldEdit（标准 / 别名 / tableEdit 共存 / 流式未闭合）
 *   3. 5 条内置常驻规则逐字等于 books/frag/*.md，且构建对象结构正确
 *   4. 无酒馆助手环境（零 TH API）完整启动：魔棒菜单双项 + 设置抽屉 + 纯内存 WORLDINFO_ENTRIES_LOADED（零磁盘写入、4 个旧规则槽全空）
 *   5. 提示词拦截器 worldBaseAutoInterceptor：清旧槽 + 去块且绝不修改原始 ctx.chat 对象
 *   6. 显示层隐藏：初次渲染 / 流式 / 收到新 AI 回复既消费进设定又隐藏显示
 *   7. 热启停开关（世界基底 / 特殊系统 / 内置 5 条常驻规则 / 内置隐藏）+ 旧世界书冲突提示（不误报自身）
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

  let ok = true, err = '';
  try { execFileSync(process.execPath, [path.join(ROOT, 'ext/build-ext.mjs'), '--check'], { stdio: 'pipe' }); }
  catch (e) { ok = false; err = String(e.stderr || e.stdout || e.message).slice(0, 160); }
  check('★★ ext/build-ext.mjs --check 通过（ext/rules.js + editor.js + special.js = 源）', ok, err);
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
/* 预置一条「预设式」美化 Global 正则（模拟用户已有美化脚本）：验证扩展启动后把自己那条
 * Global 隐藏正则置顶到它前面（ST 顺序 Global→Scoped→Preset，置顶才能先删块）。 */
const beautifyRegex = {
  id: 'test-now-plot-beautify',
  scriptName: '通用正文美化',
  findRegex: '/<now_plot>([\\s\\S]*)<\\/now_plot>/gi',
  replaceString: '<div class="beautified">$1</div>',
  trimStrings: [],
  placement: [2],
  disabled: false,
  markdownOnly: true,
  promptOnly: false,
  runOnEdit: true,
  substituteRegex: 0,
  minDepth: null,
  maxDepth: null,
};
const extensionSettings = {
  world_info: {},
  regex: [beautifyRegex],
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
    messageFormatting(mes) {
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
  check('BUILTIN_RULES 条数等于 books/entries.json（5 条）', rulesMod.BUILTIN_RULES.length === fragCount && fragCount === 5);
  let allExact = true;
  for (const r of rulesMod.BUILTIN_RULES) {
    const raw = fs.readFileSync(path.join(ROOT, 'books/frag', r.file), 'utf8').replace(/\r\n/g, '\n');
    if (r.content !== raw) allExact = false;
  }
  check('★★ 5 条内置规则正文逐字等于 books/frag/*.md', allExact);

  const wbAll = extMod.buildRulesWorldbookObject();
  const wbNoSp = extMod.buildRulesWorldbookObject({ enableWorldBase: true, enableSpecial: false });
  check('规则世界书默认 5 条全启用且带 ignoreBudget + extensions.ignore_budget',
    Object.keys(wbAll.entries).length === 5
    && Object.values(wbAll.entries).every((e) => !e.disable && e.ignoreBudget && e.extensions && e.extensions.ignore_budget));
  check('关闭特殊系统时仅禁用条目 3..4',
    !wbNoSp.entries['0'].disable && !wbNoSp.entries['1'].disable && !wbNoSp.entries['2'].disable
    && wbNoSp.entries['3'].disable && wbNoSp.entries['4'].disable);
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
  check('★ 魔棒菜单挂载世界基底入口 #sjda-ext-menu-item', !!dom.window.document.getElementById('sjda-ext-menu-item'));
  check('★ 魔棒菜单挂载特殊系统入口 #tsxt-ext-menu-item', !!dom.window.document.getElementById('tsxt-ext-menu-item'));
  check('★ ST 扩展设置抽屉 #sjda-ext-settings 已挂载', !!dom.window.document.getElementById('sjda-ext-settings'));

  check('★★★ 4 个旧 setExtensionPrompt 规则槽全部清空（pos=-1）',
    ['sjda_rule_top', 'sjda_rule_d1', 'tsxt_rule_top', 'tsxt_rule_d1']
      .every((k) => injections[k] && injections[k].value === '' && injections[k].pos === -1));

  check('★★★ 纯内存模式零磁盘世界书写入（savedWorldInfoCount=0 / worldStore.size=0）',
    savedWorldInfoCount === 0 && updateWorldInfoListCount === 0 && worldStore.size === 0);

  const payload = { globalLore: [], characterLore: [], chatLore: [], personaLore: [] };
  fire('worldinfo_entries_loaded', payload);
  check('★★★ WORLDINFO_ENTRIES_LOADED 精确注入 5 条到 globalLore（01/04 Before Char，02/03/05 @D depth 1）',
    payload.globalLore.length === 5
    && payload.globalLore[0].position === 0 && payload.globalLore[3].position === 0
    && payload.globalLore[1].position === 4 && payload.globalLore[1].depth === 1
    && payload.globalLore[2].position === 4 && payload.globalLore[2].depth === 1
    && payload.globalLore[4].position === 4 && payload.globalLore[4].depth === 1
    && payload.globalLore.every((e) => e.world === rulesMod.RULES_BOOK_NAME && e.ignoreBudget && e.extensions && e.extensions.ignore_budget));

  const mes1Html = dom.window.document.querySelector('#chat .mes[mesid="1"] .mes_text').innerHTML;
  check('★★ 初始聊天楼层的 <world_edit> 已在显示层隐藏',
    mes1Html.includes('码头上雾气弥漫') && !mes1Html.includes('world_edit') && !mes1Html.includes('老陈'), mes1Html);
  check('★★ 原始 chat[1].mes 一字未动（供脚本读取与回滚）', chat[1].mes.includes('<world_edit>') && chat[1].mes.includes('老陈'));

  /* v5.0.0 增补：Global 隐藏正则自动维护（置顶在美化正则之前） */
  const rx0 = extensionSettings.regex[0];
  check('★★★ 启动后在 Global 正则列表首位自动创建「隐藏 <world_edit>」（置顶在美化脚本之前）',
    extensionSettings.regex.length === 2
    && rx0 && rx0.id === 'sjda-world-edit-hide'
    && rx0.scriptName === '【世界基底（自动）】隐藏 <world_edit>'
    && extensionSettings.regex[1] && extensionSettings.regex[1].id === 'test-now-plot-beautify',
    JSON.stringify(extensionSettings.regex.map((x) => x && x.id)));
  check('★★ 该正则字段：markdownOnly=true / promptOnly=false / placement=[2] / runOnEdit / 无深度限制 / 替换为空',
    !!rx0 && rx0.markdownOnly === true && rx0.promptOnly === false
    && Array.isArray(rx0.placement) && rx0.placement.length === 1 && rx0.placement[0] === 2
    && rx0.runOnEdit === true && rx0.disabled === false && rx0.replaceString === ''
    && rx0.minDepth == null && rx0.maxDepth == null);
  {
    const mm = String(rx0 && rx0.findRegex || '').match(/^\/([\s\S]*)\/([a-z]*)$/);
    const mkRe = () => (mm ? new RegExp(mm[1], mm[2]) : null);
    const sample = '正文 <div class="card">状态栏</div>\n\n<now_plot>\n故事内容\n</now_plot>\n\n<world_edit>\n~ 角色｜姚曦｜爱好:瑜伽、健身、骑行、与林洋oo\n! 设定方向｜姚曦的爱好增加与林洋oo｜达成\n</world_edit>\n尾注';
    const out = mkRe() ? sample.replace(mkRe(), '') : sample;
    check('★★ 该正则整块删 <world_edit>（含 ~/! 行与块内任意内容），不碰 <now_plot> 与前后正文',
      !!mm && out.includes('故事内容') && out.includes('状态栏') && out.includes('尾注')
      && !out.includes('world_edit') && !out.includes('设定方向') && !out.includes('与林洋oo'),
      JSON.stringify(out));
    const aliases = '前文＜世界编辑＞\n+ 角色｜甲｜介绍:x\n＜／世界编辑＞\n<设定编辑>\n! 设定方向｜a｜达成\n</设定编辑>后文';
    const out2 = mkRe() ? aliases.replace(mkRe(), '') : aliases;
    check('★ 该正则兼容中文别名与全角尖括号/斜杠',
      !!mm && out2.replace(/\s+/g, '') === '前文后文' && !/世界编辑|设定编辑/.test(out2), JSON.stringify(out2));
  }
  fire('chat_id_changed');
  check('★ 重复同步幂等：不会重复建第二条（仍为 2 条：ours + 美化）',
    extensionSettings.regex.filter((x) => x && x.id === 'sjda-world-edit-hide').length === 1
    && extensionSettings.regex.length === 2 && extensionSettings.regex[0].id === 'sjda-world-edit-hide');
  extensionSettings.regex[0].disabled = true;      // 模拟被用户/ST 改动
  extensionSettings.regex.push(extensionSettings.regex.shift()); // 模拟次序被挪到美化后面
  fire('chat_id_changed');
  check('★ 被改动/挪位后下次同步自动复位（启用 + 置顶）',
    extensionSettings.regex[0].id === 'sjda-world-edit-hide' && extensionSettings.regex[0].disabled === false,
    JSON.stringify(extensionSettings.regex.map((x) => [x.id, x.disabled])));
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

console.log('\n=== 6. 扩展设置抽屉打开双面板 + 旧世界书冲突提醒 + 热启停开关 ===');
{
  const settingsEl = dom.window.document.getElementById('sjda-ext-settings');
  settingsEl.querySelector('[data-sjda-exts-open="editor"]').click();
  check('点抽屉按钮可打开世界基底面板 #sjda-panel', !!dom.window.document.getElementById('sjda-panel'));
  settingsEl.querySelector('[data-sjda-exts-open="special"]').click();
  check('点抽屉按钮可打开特殊系统面板 #tsxt-panel', !!dom.window.document.getElementById('tsxt-panel'));

  fire('chat_id_changed');
  const warnEl = settingsEl.querySelector('[data-sjda-exts-warn]');
  check('纯内存模式下无冲突警告', warnEl && warnEl.style.display === 'none', warnEl && warnEl.textContent);

  /* 模拟勾选了冲突旧书【特殊系统】 → 触发切聊天刷新警告 */
  worldStore.set('【特殊系统】', { entries: {} });
  selectedWorldInfo.push('【特殊系统】');
  rebuildWorldInfoSelect();
  fire('chat_id_changed');
  check('检测到冲突旧书【特殊系统】勾选时显示防重复注入提醒且不误报自身',
    warnEl && warnEl.style.display !== 'none'
    && warnEl.textContent.includes('【特殊系统】')
    && !warnEl.textContent.includes('检测到旧世界书「【世界基底（自动）】'));

  /* 取消冲突旧书 */
  selectedWorldInfo = selectedWorldInfo.filter((x) => x !== '【特殊系统】');
  rebuildWorldInfoSelect();

  /* 热关闭特殊系统 → WORLDINFO_ENTRIES_LOADED 仅注入 3 条（0..2），且不写 setExtensionPrompt */
  const spChk = settingsEl.querySelector('[data-sjda-exts-opt="enableSpecial"]');
  spChk.checked = false;
  spChk.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  await tick();
  const pNoSp = { globalLore: [], characterLore: [], chatLore: [], personaLore: [] };
  fire('worldinfo_entries_loaded', pNoSp);
  check('热关闭特殊系统：魔棒项移除、tsxt_state/tsxt_dir 清空、仅内存注入 3 条（0..2）',
    !dom.window.document.getElementById('tsxt-ext-menu-item')
    && injections.tsxt_state.value === '' && injections.tsxt_dir.value === ''
    && injections.tsxt_rule_top.value === '' && injections.tsxt_rule_d1.value === ''
    && pNoSp.globalLore.length === 3 && pNoSp.globalLore.every((e) => e.uid <= 2)
    && !!dom.window.document.getElementById('sjda-ext-menu-item'));

  /* 热重新打开特殊系统 → 恢复注入 5 条 */
  spChk.checked = true;
  spChk.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  await tick();
  const pAllOn = { globalLore: [], characterLore: [], chatLore: [], personaLore: [] };
  fire('worldinfo_entries_loaded', pAllOn);
  check('热重启特殊系统：魔棒项与内存注入 5 条恢复',
    !!dom.window.document.getElementById('tsxt-ext-menu-item')
    && pAllOn.globalLore.length === 5);

  /* 热关闭内置隐藏 → 原文回显，再打开重新隐藏 */
  const hideChk = settingsEl.querySelector('[data-sjda-exts-opt="builtinHide"]');
  hideChk.checked = false;
  hideChk.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  const restoredHtml = dom.window.document.querySelector('#chat .mes[mesid="1"] .mes_text').innerHTML;
  check('关闭内置隐藏后 __sjdaExtBuiltinHide=false 且回显原文',
    globalThis.__sjdaExtBuiltinHide === false && restoredHtml.includes('world_edit'));
  check('★ 关闭内置隐藏同时移除 Global 隐藏正则（只留用户的美化脚本）',
    extensionSettings.regex.length === 1 && extensionSettings.regex[0].id === 'test-now-plot-beautify',
    JSON.stringify(extensionSettings.regex.map((x) => x && x.id)));

  hideChk.checked = true;
  hideChk.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  const rehiddenHtml = dom.window.document.querySelector('#chat .mes[mesid="1"] .mes_text').innerHTML;
  check('重新开启内置隐藏后再次隐藏',
    globalThis.__sjdaExtBuiltinHide === true && !rehiddenHtml.includes('world_edit'));
  check('★ 重新开启后 Global 隐藏正则回到首位（仍在美化脚本之前）',
    extensionSettings.regex.length === 2 && extensionSettings.regex[0].id === 'sjda-world-edit-hide'
    && extensionSettings.regex[1].id === 'test-now-plot-beautify',
    JSON.stringify(extensionSettings.regex.map((x) => x && x.id)));
  check('开关改动触发了 saveSettingsDebounced', savedSettingsCount >= 4, String(savedSettingsCount));
}

console.log('\n=== 7. onDisable() 彻底卸载清理 ===');
{
  await extMod.onDisable();
  const pAfterOff = { globalLore: [], characterLore: [], chatLore: [], personaLore: [] };
  fire('worldinfo_entries_loaded', pAfterOff);
  check('卸载后已解除 WORLDINFO_ENTRIES_LOADED 监听，不再注入条目', pAfterOff.globalLore.length === 0);
  check('卸载后全部 4 个旧规则槽保持清空',
    injections.sjda_rule_top.value === '' && injections.sjda_rule_d1.value === ''
    && injections.tsxt_rule_top.value === '' && injections.tsxt_rule_d1.value === '');
  check('卸载后动态注入槽（sjda_base / sjda_before / tsxt_state / tsxt_dir）清空',
    injections.sjda_base.value === '' && injections.sjda_before.value === ''
    && injections.tsxt_state.value === '' && injections.tsxt_dir.value === '');
  check('卸载后魔棒双入口与扩展设置抽屉全部移除',
    !dom.window.document.getElementById('sjda-ext-menu-item')
    && !dom.window.document.getElementById('tsxt-ext-menu-item')
    && !dom.window.document.getElementById('sjda-ext-settings'));
  check('卸载后 __sjdaExtBuiltinHide 归零', globalThis.__sjdaExtBuiltinHide === false);
  check('★ 卸载后自动撤销 Global 隐藏正则（不留幽灵配置，用户美化脚本保留）',
    extensionSettings.regex.length === 1 && extensionSettings.regex[0].id === 'test-now-plot-beautify',
    JSON.stringify(extensionSettings.regex.map((x) => x && x.id)));
}

/* 恢复全局，退出 */
Object.assign(globalThis, origGlobals);

console.log('\n----------------------------------------');
console.log(`结果：${pass} 通过 / ${fail} 失败`);
process.exit(fail > 0 ? 1 : 0);
