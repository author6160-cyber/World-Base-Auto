/* ============================================================
 * 世界基底（自动） · ST 原生扩展综合回归测试
 * ------------------------------------------------------------
 * 覆盖：
 *   1. manifest.json 结构 + ext/build-ext.mjs --check 零漂移守卫
 *   2. 纯函数 stripWorldEdit（标准 / 别名 / tableEdit 共存 / 流式未闭合）
 *   3. 5 条内置常驻规则逐字等于 books/frag/*.md，且分槽正确
 *   4. 无酒馆助手环境（零 TH API）完整启动：魔棒菜单双项 + 设置抽屉 + 面板打开
 *   5. 提示词拦截器 worldBaseAutoInterceptor：去块且绝不修改原始 ctx.chat 对象
 *   6. 显示层隐藏：初次渲染 / 流式 / 收到新 AI 回复既消费进设定又隐藏显示
 *   7. 热启停开关（世界基底 / 特殊系统 / 内置规则 / 内置隐藏）+ 旧世界书冲突提示
 *   8. onDisable() 彻底卸载清理（8 个注入槽 + 菜单项 + 设置抽屉）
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

/* 准备宿主页面 JSDOM（无任何酒馆助手全局 API） */
const dom = new JSDOM(`<!doctype html><html><body>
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
let savedMetaCount = 0;
let savedSettingsCount = 0;
const chat = [
  { is_user: true, name: '玩家', mes: '我去码头找老陈。' },
  {
    is_user: false,
    name: '旁白',
    mes: '码头上雾气弥漫。\n\n<world_edit>\n+ 人物｜老陈｜码头老管事，左脚微跛。\n</world_edit>',
  },
];
let chatMetadata = {};
const extensionSettings = {
  world_info: { selected_world_info: [] },
};

const fakeST = {
  getContext: () => ({
    chat,
    chatMetadata,
    chatId: 'ext-test-chat',
    getCurrentChatId: () => 'ext-test-chat',
    extensionSettings,
    event_types: {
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

console.log('\n=== 2. 纯函数 stripWorldEdit 与内置 5 条规则 ===');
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

  const entriesMap = JSON.parse(fs.readFileSync(path.join(ROOT, 'books/entries.json'), 'utf8'));
  const fragCount = Object.keys(entriesMap).length;
  check('BUILTIN_RULES 条数等于 books/entries.json（5 条）', rulesMod.BUILTIN_RULES.length === fragCount && fragCount === 5);
  let allExact = true;
  for (const r of rulesMod.BUILTIN_RULES) {
    const raw = fs.readFileSync(path.join(ROOT, 'books/frag', r.file), 'utf8').replace(/\r\n/g, '\n');
    if (r.content !== raw) allExact = false;
  }
  check('★★ 5 条内置规则正文逐字等于 books/frag/*.md', allExact);

  const slotsAll = extMod.buildRuleSlots({ enableWorldBase: true, enableSpecial: true, builtinRules: true });
  check('世界基底规则分槽正确（top 含 <world_auto_rule> / d1 含最高铁律与写入协议）',
    slotsAll.sjda_rule_top.includes('<world_auto_rule>')
    && slotsAll.sjda_rule_d1.includes('最高铁律')
    && slotsAll.sjda_rule_d1.includes('设定写入协议'));
  check('特殊系统规则分槽正确（top 含特殊系统法则 / d1 含子块语义）',
    slotsAll.tsxt_rule_top.includes('特殊系统 · 遵守法则')
    && slotsAll.tsxt_rule_d1.includes('特殊系统 · 各子块语义'));
  const slotsNoSp = extMod.buildRuleSlots({ enableWorldBase: true, enableSpecial: false, builtinRules: true });
  check('关闭特殊系统时仅清空 tsxt_rule_*', !!slotsNoSp.sjda_rule_top && !slotsNoSp.tsxt_rule_top && !slotsNoSp.tsxt_rule_d1);
}

console.log('\n=== 3. 无酒馆助手启动：魔棒入口 + 设置抽屉 + 内置规则 + 初始显示隐藏 ===');
{
  extMod.activate();
  check('★ 启动后 __sjdaExtBuiltinHide 为 true（编辑器识别为插件内置隐藏）', globalThis.__sjdaExtBuiltinHide === true);
  check('★ 魔棒菜单挂载世界基底入口 #sjda-ext-menu-item', !!dom.window.document.getElementById('sjda-ext-menu-item'));
  check('★ 魔棒菜单挂载特殊系统入口 #tsxt-ext-menu-item', !!dom.window.document.getElementById('tsxt-ext-menu-item'));
  check('★ ST 扩展设置抽屉 #sjda-ext-settings 已挂载', !!dom.window.document.getElementById('sjda-ext-settings'));

  check('内置规则 4 槽均已注入到正确位置（IN_PROMPT / IN_CHAT d1）',
    injections.sjda_rule_top && injections.sjda_rule_top.pos === 0 && injections.sjda_rule_top.value.includes('<world_auto_rule>')
    && injections.sjda_rule_d1 && injections.sjda_rule_d1.pos === 1 && injections.sjda_rule_d1.depth === 1
    && injections.tsxt_rule_top && injections.tsxt_rule_top.pos === 0
    && injections.tsxt_rule_d1 && injections.tsxt_rule_d1.pos === 1 && injections.tsxt_rule_d1.depth === 1);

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

  chat[2].mes = '风声骤起，桥头亮起灯笼。\n\n<world_edit>\n+ 地理环境｜黑石桥｜城西石桥，夜里挂红灯笼。｜触发:黑石桥\n</world_edit>';
  m2.querySelector('.mes_text').innerHTML = fakeST.getContext().messageFormatting(chat[2].mes);
  fire('message_received', 2);
  fire('character_message_rendered', 2);

  const finalHtml = m2.querySelector('.mes_text').innerHTML;
  check('★★ 新楼层显示层隐藏 <world_edit>', finalHtml.includes('桥头亮起灯笼') && !finalHtml.includes('world_edit'), finalHtml);
  const baseObj = JSON.parse(chatMetadata.sjda_base || '{}');
  const geoCat = (baseObj.cats || []).find((c) => c.name === '地理环境');
  const bridge = geoCat && (geoCat.items || []).find((it) => it.title === '黑石桥');
  check('★★★ 同一轮 AI 写入的「黑石桥」已被编辑器成功消费并写入设定',
    !!bridge && bridge.body.includes('城西石桥'), JSON.stringify(bridge));
}

console.log('\n=== 6. 扩展设置抽屉打开双面板 + 旧世界书冲突提醒 + 热启停开关 ===');
{
  const settingsEl = dom.window.document.getElementById('sjda-ext-settings');
  settingsEl.querySelector('[data-sjda-exts-open="editor"]').click();
  check('点抽屉按钮可打开世界基底面板 #sjda-panel', !!dom.window.document.getElementById('sjda-panel'));
  settingsEl.querySelector('[data-sjda-exts-open="special"]').click();
  check('点抽屉按钮可打开特殊系统面板 #tsxt-panel', !!dom.window.document.getElementById('tsxt-panel'));

  /* 模拟勾选了旧世界书 → 触发切聊天刷新警告 */
  extensionSettings.world_info.selected_world_info = ['【世界基底（自动）】'];
  fire('chat_id_changed');
  const warnEl = settingsEl.querySelector('[data-sjda-exts-warn]');
  check('检测到旧世界书勾选时显示防重复注入提醒',
    warnEl && warnEl.style.display !== 'none' && warnEl.textContent.includes('【世界基底（自动）】'));

  /* 热关闭特殊系统 */
  const spChk = settingsEl.querySelector('[data-sjda-exts-opt="enableSpecial"]');
  spChk.checked = false;
  spChk.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  check('热关闭特殊系统：魔棒项移除且 tsxt_rule_* / tsxt_state / tsxt_dir 全清',
    !dom.window.document.getElementById('tsxt-ext-menu-item')
    && injections.tsxt_rule_top.value === '' && injections.tsxt_rule_d1.value === ''
    && injections.tsxt_state.value === '' && injections.tsxt_dir.value === ''
    && !!dom.window.document.getElementById('sjda-ext-menu-item'));

  /* 热重新打开特殊系统 */
  spChk.checked = true;
  spChk.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  check('热重启特殊系统：魔棒项与 tsxt_rule_* 恢复',
    !!dom.window.document.getElementById('tsxt-ext-menu-item')
    && injections.tsxt_rule_top.value.includes('特殊系统'));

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
  extMod.onDisable();
  check('卸载后全部 4 个内置规则槽清空',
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
}

/* 恢复全局，退出 */
Object.assign(globalThis, origGlobals);

console.log('\n----------------------------------------');
console.log(`结果：${pass} 通过 / ${fail} 失败`);
process.exit(fail > 0 ? 1 : 0);
