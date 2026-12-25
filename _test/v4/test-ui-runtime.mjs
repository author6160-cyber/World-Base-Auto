import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { KEYS, SLOTS, USER_TOKEN } from '../../src/core/constants.js';
import {
  createChronicleChapter,
  createChronicleEvent,
  createEmptyState,
  createEntity,
  createPendingChange,
  createRelation,
  createSettingGoal,
  createThread,
} from '../../src/core/schema.js';
import { createFactory1998State } from './fixture-factory1998.mjs';
import { setDirectorNote } from '../../src/director/director.js';
import { runSchedulePipeline } from '../../src/scheduler/injector.js';
import { collectSecretBoundaries, formatEntityL2 } from '../../src/scheduler/renderer.js';
import { createDefaultSubApiConfig } from '../../src/subapi/client.js';
import { createDefaultUiPrefs, diffLinesSimple, escapeHtml, formatRelationPerspective, normalizeUiPrefs } from '../../src/ui/dom.js';
import { createChatHud } from '../../src/ui/hud.js';
import { createModalController } from '../../src/ui/modal.js';
import { createWorkbenchShell } from '../../src/ui/shell.js';
import * as dashboardView from '../../src/ui/views/dashboard.js';
import * as archiveView from '../../src/ui/views/archive.js';
import * as graphView from '../../src/ui/views/graph.js';
import * as chronicleView from '../../src/ui/views/chronicle.js';
import * as reviewView from '../../src/ui/views/review-timeline.js';
import * as xrayView from '../../src/ui/views/xray-sandbox.js';
import * as workshopView from '../../src/ui/views/workshop.js';
import * as directorView from '../../src/ui/views/director-view.js';
import * as settingsView from '../../src/ui/views/settings.js';
import * as templatesView from '../../src/ui/views/templates.js';
import { createWorldBaseV4Runtime } from '../../src/runtime/app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..', '..');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

function makeMockElement(tag, doc) {
  const listeners = new Map();
  const attrs = new Map();
  const styleProps = new Map();
  const classes = new Set();
  const children = [];
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    id: '',
    type: '',
    innerHTML: '',
    textContent: '',
    value: '',
    scrollTop: 0,
    scrollLeft: 0,
    clientWidth: 0,
    scrollWidth: 0,
    offsetLeft: 0,
    offsetWidth: 0,
    parentNode: null,
    style: {
      setProperty(k, v) { styleProps.set(k, String(v)); },
      getPropertyValue(k) { return styleProps.get(k) || ''; },
      right: '',
      bottom: '',
      display: '',
    },
    classList: {
      add(...cs) { cs.forEach((c) => classes.add(c)); },
      remove(...cs) { cs.forEach((c) => classes.delete(c)); },
      contains(c) { return classes.has(c); },
    },
    set className(v) {
      classes.clear();
      String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
    },
    get className() { return Array.from(classes).join(' '); },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k) || null; },
    appendChild(child) {
      child.parentNode = el;
      children.push(child);
      if (child.id) doc._byId.set(child.id, child);
      return child;
    },
    removeChild(child) {
      const idx = children.indexOf(child);
      if (idx >= 0) children.splice(idx, 1);
      child.parentNode = null;
      if (child.id) doc._byId.delete(child.id);
      return child;
    },
    addEventListener(ev, cb) {
      listeners.set(ev, [...(listeners.get(ev) || []), cb]);
    },
    removeEventListener(ev, cb) {
      listeners.set(ev, (listeners.get(ev) || []).filter((x) => x !== cb));
    },
    querySelector(sel) {
      if (sel === '.wb4-main') return null;
      if (sel === '.wb4-capsule') return children.find((c) => c.classList && c.classList.contains('wb4-capsule')) || null;
      return null;
    },
    querySelectorAll() { return []; },
    get children() { return children; },
    getBoundingClientRect() { return { bottom: 640, top: 0, left: 0, right: 390, width: 390, height: 640 }; },
  };
  return el;
}

function makeMockHostEnv(sheldBottom = 640) {
  const winListeners = new Map();
  const docListeners = new Map();
  const activeObservers = new Set();
  const byId = new Map();

  const doc = {
    _byId: byId,
    visibilityState: 'visible',
    head: null,
    body: null,
    createElement(tag) { return makeMockElement(tag, doc); },
    getElementById(id) { return byId.get(id) || null; },
    querySelector(sel) {
      if (sel === '#sheld') return sheldEl;
      const m = sel.match(/^#chat \.mes\[mesid="(\d+)"\]$/);
      if (m) return byId.get(`mes_${m[1]}`) || null;
      return null;
    },
    querySelectorAll() { return []; },
    addEventListener(ev, cb) { docListeners.set(ev, [...(docListeners.get(ev) || []), cb]); },
    removeEventListener(ev, cb) { docListeners.set(ev, (docListeners.get(ev) || []).filter((x) => x !== cb)); },
  };

  doc.head = makeMockElement('head', doc);
  doc.body = makeMockElement('body', doc);

  const sheldEl = makeMockElement('div', doc);
  sheldEl.id = 'sheld';
  sheldEl.getBoundingClientRect = () => ({ bottom: sheldBottom, top: 0, left: 0, right: 390 });
  doc.body.appendChild(sheldEl);

  const menu = makeMockElement('div', doc);
  menu.id = 'extensionsMenu';
  doc.body.appendChild(menu);

  const extSettings = makeMockElement('div', doc);
  extSettings.id = 'extensions_settings2';
  doc.body.appendChild(extSettings);

  class MockResizeObserver {
    constructor(cb) { this.cb = cb; this.connected = false; }
    observe() { this.connected = true; activeObservers.add(this); }
    disconnect() { this.connected = false; activeObservers.delete(this); }
  }

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    document: doc,
    visualViewport: {
      _listeners: new Map(),
      addEventListener(ev, cb) { this._listeners.set(ev, [...(this._listeners.get(ev) || []), cb]); },
      removeEventListener(ev, cb) { this._listeners.set(ev, (this._listeners.get(ev) || []).filter((x) => x !== cb)); },
      count() { let n = 0; for (const a of this._listeners.values()) n += a.length; return n; },
    },
    ResizeObserver: MockResizeObserver,
    addEventListener(ev, cb) { winListeners.set(ev, [...(winListeners.get(ev) || []), cb]); },
    removeEventListener(ev, cb) { winListeners.set(ev, (winListeners.get(ev) || []).filter((x) => x !== cb)); },
  };
  win.parent = win;

  const countWinListeners = () => {
    let n = 0;
    for (const a of winListeners.values()) n += a.length;
    return n + win.visualViewport.count();
  };
  const countDocListeners = () => {
    let n = 0;
    for (const a of docListeners.values()) n += a.length;
    return n;
  };

  return { win, doc, sheldEl, setSheldBottom: (b) => { sheldBottom = b; }, countWinListeners, countDocListeners, activeObservers };
}

console.log('=== [v4] test-ui-runtime.mjs ===');

await test('1. XSS security audit across all views', () => {
  const xss = '"><img src=x onerror="window.__xss=1">';
  const state = createEmptyState();
  const ent = createEntity({
    id: 'e_xss',
    catId: 'cat_char',
    name: `角色${xss}`,
    aliases: [`别名${xss}`],
    tags: [`标签${xss}`],
    canon: {
      summary: `核心${xss}`,
      secrets: [{ text: `秘密${xss}`, knownBy: [USER_TOKEN] }],
    },
    state: { locationText: `地点${xss}`, statusText: `状态${xss}`, inventory: [`道具${xss}`] },
    visibility: 'secret',
    knownBy: [USER_TOKEN],
  });
  const ent2 = createEntity({ id: 'e_2', catId: 'cat_char', name: '林晚' });
  state.entities[ent.id] = ent;
  state.entities[ent2.id] = ent2;
  state.scene = { inWorldTime: xss, locationName: xss, presentEntityIds: ['e_xss', 'e_2'], atmosphere: xss };
  state.relations.r1 = createRelation({ fromId: 'e_xss', toId: 'e_2', labelAB: xss, labelBA: xss, visibility: 'secret' });
  state.chronicle.chapters.push(createChronicleChapter({ id: 'ch1', title: xss, summary: xss, keyFacts: [xss], eventIds: ['ev1'] }));
  state.chronicle.events.push(createChronicleEvent({ id: 'ev1', floorIndex: 1, title: xss, detail: xss, chapterId: 'ch1' }));
  state.chronicle.events.push(createChronicleEvent({ id: 'ev2', floorIndex: 2, title: xss, detail: xss }));
  state.threads.t1 = createThread({ id: 't1', title: xss, detail: xss, visibility: 'secret' });
  state.goals.g1 = createSettingGoal({ id: 'g1', text: xss });
  state.pendingQueue.push(createPendingChange({
    id: 'p1',
    floorIndex: 2,
    riskReason: 'CORE_CANON_REWRITE',
    targetName: xss,
    note: xss,
    previewDiff: { before: `旧${xss}`, after: `新${xss}` },
    op: { op: 'entity_patch_canon', target: 'e_xss', canonAppend: xss },
  }));
  state.director = setDirectorNote(state.director, xss, [{ is_user: true, mes: 'hi' }]);

  const opsLog = { v: 4, basis: null, patchOrder: ['fk1'], patches: { fk1: { floorKey: 'fk1', floorIndex: 1, at: Date.now(), ops: [{ op: 'entity_patch_state', target: xss }], summaries: [xss] } }, audit: [{ floorIndex: 1, summaries: [`角色${xss}`] }] };
  const trash = { v: 4, items: [], snapshots: [{ id: 'sn1', at: Date.now(), reason: xss, state }] };
  const scheduleResult = runSchedulePipeline(state, [{ is_user: true, mes: xss }]);
  const viewCtx = {
    state,
    opsLog,
    trash,
    subApiConfig: createDefaultSubApiConfig(),
    uiPrefs: createDefaultUiPrefs(),
    stProfiles: [{ id: 'p1', name: xss, api: 'openai', model: xss }],
    templateLib: { v: 4, defaultId: 't_xss', list: [{ id: 't_xss', name: xss, description: xss, state, persona: { name: xss, avatar: 'x.png' }, updatedAt: '' }] },
    itemSnippetLib: { v: 4, list: [{ id: 'sn_xss', name: xss, categories: [], entities: [{ id: 'e_xss', name: xss }], relations: [] }] },
    hasGlobalStorage: true,
    currentPersona: { name: xss, avatar: 'x.png', hasRegistry: true },
    stPersonas: [{ avatar: 'x.png', name: xss, title: xss, isCurrent: true }],
    tplUsed: { id: 't_xss', name: xss },
    chatNoAutoTpl: false,
    editingTemplate: null,
    chatMessages: [{ is_user: true, mes: 'hi' }],
    scheduleResult,
    uiState: {
      archiveSelectedId: 'e_xss',
      expandedChapters: { ch1: true },
      graphSelectedId: 'e_xss',
      reviewSubTab: 'pending',
      tplPickerOpen: true,
      tplPickerKind: 'full',
    },
  };

  const outputs = [
    ['dashboard', dashboardView.render(viewCtx)],
    ['archive', archiveView.render(viewCtx)],
    ['graph', graphView.render(viewCtx)],
    ['chronicle', chronicleView.render(viewCtx)],
    ['templates', templatesView.render(viewCtx)],
    ['review-pending', reviewView.render(viewCtx)],
    ['review-timeline', reviewView.render({ ...viewCtx, uiState: { ...viewCtx.uiState, reviewSubTab: 'timeline' } })],
    ['xray', xrayView.render(viewCtx)],
    ['workshop', workshopView.render(viewCtx)],
    ['director', directorView.render(viewCtx)],
    ['settings', settingsView.render(viewCtx)],
  ];

  for (const [label, html] of outputs) {
    assert.ok(!/<img\b/i.test(html), `${label} must NOT render unescaped <img>`);
    assert.ok(!/onerror="/i.test(html), `${label} must NOT render unescaped onerror=`);
  }
  assert.ok(outputs[0][1].includes(escapeHtml(xss)), 'escaped payload text must stay readable');
});

await test('2. static anti-regression audit: zero native prompt/confirm, zero 55vh shrink, theme CSS invariants', () => {
  const srcFiles = [];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.name.endsWith('.js')) srcFiles.push(full);
    }
  };
  walk(path.join(ROOT, 'src'));
  for (const file of srcFiles) {
    const text = fs.readFileSync(file, 'utf8');
    const rel = path.relative(ROOT, file);
    assert.ok(!/\bwindow\.prompt\s*\(/.test(text), `${rel} must NOT call window.prompt`);
    assert.ok(!/\bwindow\.confirm\s*\(/.test(text), `${rel} must NOT call window.confirm`);
    assert.ok(!text.includes('sjdb-typing'), `${rel} must NOT reintroduce sjdb-typing`);
    assert.ok(!text.includes('55vh'), `${rel} must NOT reintroduce 55vh focus shrink`);
    if (rel.includes(`views${path.sep}`)) {
      assert.ok(!/grid-template-columns\s*:/.test(text), `${rel} must NOT use inline grid-template-columns`);
    }
  }
  const css = fs.readFileSync(path.join(ROOT, 'src/ui/theme.css'), 'utf8');
  const cssCode = css.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(cssCode.includes('.wb4-'));
  assert.ok(cssCode.includes('[data-wb4-theme="light"]'));
  assert.ok(cssCode.includes('--wb4-h'));
  assert.ok(cssCode.includes('color-scheme: dark'));
  assert.ok(cssCode.includes('.wb4-split-graph'));
  assert.ok(cssCode.includes('.wb4-split-chronicle'));
  assert.ok(cssCode.includes('select.wb4-select'));
  assert.ok(!cssCode.includes('55vh'));
});

await test('3. graph layout split perspectives (character / faction / item) on 东北纺织厂1998 + pan/zoom viewBox', () => {
  const emptyLayout = graphView.computeGraphLayout(createEmptyState());
  assert.equal(emptyLayout.nodes.length, 0);
  assert.ok(graphView.renderGraphSvg(createEmptyState(), emptyLayout).includes('暂无角色'));

  const state = createFactory1998State();

  const charLayout = graphView.computeGraphLayout(state, { mode: 'character', filter: 'all', width: 760, height: 440 });
  assert.ok(charLayout.nodes.length > 0 && charLayout.nodes.length <= 10, 'character view must only show character nodes');
  assert.ok(charLayout.nodes.every((n) => n.role === 'character'), 'no location/rule/history in character view');

  const factionLayout = graphView.computeGraphLayout(state, { mode: 'faction', filter: 'all', width: 760, height: 440 });
  assert.ok(factionLayout.nodes.some((n) => n.role === 'faction'));
  assert.ok(factionLayout.nodes.every((n) => n.role === 'faction' || n.role === 'character'));

  const itemLayout = graphView.computeGraphLayout(state, { mode: 'item', filter: 'all', width: 760, height: 440 });
  assert.ok(itemLayout.nodes.some((n) => n.role === 'item'));
  assert.ok(itemLayout.unownedItems.length > 0, 'unlinked items should be flagged as unowned');
  assert.ok(itemLayout.nodes.every((n) => n.role === 'item' || n.role === 'character' || n.role === 'faction'));

  const svg = graphView.renderGraphSvg(state, charLayout, charLayout.nodes[0].id, 2, { x: 40, y: -20 });
  assert.ok(svg.startsWith('<svg') && svg.includes('</svg>'));
  assert.ok(svg.includes('data-wb4-graph-svg="1"'));
  assert.ok(svg.includes('viewBox="150.0 130.0 380.0 220.0"'), 'zoom=2 pan=(40,-20) must offset viewBox precisely');
  assert.ok(!svg.includes('NaN'));
});

await test('4. diffLinesSimple & X-Ray sandbox rendering', () => {
  const diff = diffLinesSimple('第一行\n旧设定', '第一行\n新设定\n补充行');
  assert.ok(diff.some((d) => d.type === 'del' && d.text === '旧设定'));
  assert.ok(diff.some((d) => d.type === 'add' && d.text === '新设定'));
  assert.ok(diff.some((d) => d.type === 'add' && d.text === '补充行'));

  const s = createEmptyState();
  s.entities.e_1 = createEntity({ id: 'e_1', catId: 'cat_char', name: '林晚', summary: '记者' });
  const simRes = runSchedulePipeline(s, [], { simulatedUserInput: '找林晚' });
  const html = xrayView.render({ state: s, scheduleResult: simRes, uiState: { sandboxInput: '找林晚', sandboxResult: simRes } });
  assert.ok(html.includes('wb4-stacked-bar'));
  assert.ok(html.includes('林晚'));
});

await test('5. shell.js zero-leak lifecycle across 5 open/close cycles & #sheld height sync', () => {
  const env = makeMockHostEnv(520);
  const shell = createWorkbenchShell({
    doc: env.doc,
    win: env.win,
    getContextData: () => ({
      state: createEmptyState(),
      opsLog: { v: 4, patchOrder: [], patches: {}, audit: [] },
      trash: { v: 4, items: [], snapshots: [] },
      subApiConfig: createDefaultSubApiConfig(),
      uiPrefs: createDefaultUiPrefs(),
      stProfiles: [],
      legacyInfo: { found: false, chatKeys: [], globalKeys: [] },
      chatMessages: [],
      scheduleResult: null,
      directorActive: false,
      syncing: false,
    }),
    actions: { cycleTheme() {} },
  });

  for (let i = 0; i < 5; i++) {
    shell.open('dashboard');
    const panel = env.doc.getElementById('wb4-panel');
    assert.ok(panel);
    assert.equal(panel.style.getPropertyValue('--wb4-h'), '520px', 'panel height must follow #sheld.bottom');
    assert.equal(env.activeObservers.size, 1, 'exactly 1 ResizeObserver active while open');
    shell.close();
    assert.equal(env.countWinListeners(), 0, 'window + visualViewport listeners MUST be 0 after close');
    assert.equal(env.activeObservers.size, 0, 'ResizeObserver MUST disconnect on close');
  }

  env.setSheldBottom(410);
  shell.open('archive');
  assert.equal(env.doc.getElementById('wb4-panel').style.getPropertyValue('--wb4-h'), '410px');
  shell.teardown();
  assert.equal(env.doc.getElementById('wb4-panel'), null);
  assert.equal(env.countWinListeners(), 0);
  assert.equal(env.activeObservers.size, 0);
});

await test('6. end-to-end runtime/app.js: activate, shallow-clone interceptor, MESSAGE_RECEIVED <world_edit> consume, MESSAGE_DELETED rollback, teardown', async () => {
  const env = makeMockHostEnv(720);
  const listeners = new Map();
  const injections = {};
  const chat_metadata = {
    [KEYS.CHAT_STATE]: JSON.stringify({
      ...createEmptyState(),
      entities: {
        ent_zhou: createEntity({ id: 'ent_zhou', catId: 'cat_char', name: '老周', summary: '调度员' }),
      },
    }),
  };
  const origAiMes = '老周坐在屋里。\n<world_edit>\n~ 角色｜老周｜状态:喝茶压惊\n+ 人物｜新茶客｜路过的陌生人\n</world_edit>';
  const chat = [
    { is_user: false, mes: '欢迎来到老茶馆，故事尚未开始。', swipe_id: 0 },
  ];
  const globalStore = {};

  const fakeST = {
    getContext: () => ({
      chatMetadata: chat_metadata,
      chat,
      chatId: 'rt_chat_1',
      getCurrentChatId: () => 'rt_chat_1',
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
      accountStorage: {
        getItem: (k) => globalStore[k] || null,
        setItem: (k, v) => { globalStore[k] = v; },
      },
      setExtensionPrompt(key, val, pos, depth, scan) {
        injections[key] = { val, pos, depth, scan };
      },
      saveMetadata() {},
      saveSettingsDebounced() {},
    }),
  };

  let fetchCalls = 0;
  const runtime = createWorldBaseV4Runtime({
    getST: () => fakeST,
    win: env.win,
    doc: env.doc,
    autosaveDelay: 20,
    fetchImpl: async () => {
      fetchCalls += 1;
      throw new Error('v5 daily maintenance must never call a background API');
    },
  });

  runtime.activate();
  assert.ok(env.doc.getElementById('wb4-ext-menu-wrap'), 'Wand menu mounted');
  assert.ok(env.doc.getElementById('wb4-ext-settings'), 'Settings drawer mounted');

  // 新建聊天自带 0 楼开场白触发 MESSAGE_RECEIVED(0, 'first_message') -> 绝不调用副 API
  for (const cb of listeners.get('message_received') || []) await cb(0, 'first_message');
  assert.equal(fetchCalls, 0, 'opening greeting floor 0 MUST NOT trigger any API call');

  // 用户发言后再收 AI 回复 -> interceptor 浅克隆去旧标签 + MESSAGE_RECEIVED(2, 'normal') 触发提取
  chat.push({ is_user: true, mes: '我去见老周', swipe_id: 0 });
  chat.push({ is_user: false, mes: origAiMes, swipe_id: 0 });
  const clonedChat = [...chat];
  await runtime.interceptor(clonedChat);
  assert.ok(!clonedChat[2].mes.includes('<world_edit>'), 'interceptor prompt copy must strip <world_edit>');
  assert.ok(chat[2].mes.includes('<world_edit>'), 'original ctx.chat[2].mes MUST remain untouched');
  assert.equal(injections[SLOTS.RULES_TOP].scan, false);
  assert.equal(injections[SLOTS.SCENE_D1].scan, false);

  for (const cb of listeners.get('message_received') || []) await cb(2, 'normal');
  assert.equal(fetchCalls, 0, 'v5 consumes <world_edit> locally with zero background API calls');
  assert.equal(runtime.getState().entities.ent_zhou.state.statusText, '喝茶压惊');
  assert.ok(Object.values(runtime.getState().entities).some((e) => e.name === '新茶客'), 'unlocked + line auto-applies');
  assert.ok(chat[2].mes.includes('<world_edit>'), 'consuming a floor MUST NOT mutate ctx.chat[i].mes');
  const rep = runtime.getLastTurnReport();
  assert.ok(rep && rep.floorIndex === 2, 'lastTurnReport recorded for floor 2');

  // 下一轮发送前调用 interceptor：浅克隆去块不得改变 floorKeyOf 导致误回滚刚写入的楼层 #2 补丁
  const nextTurnClone = chat.map((m) => ({ ...m }));
  await runtime.interceptor(nextTurnClone);
  assert.ok(!nextTurnClone[2].mes.includes('<world_edit>'), 'next-turn interceptor copy must strip <world_edit>');
  assert.ok(chat[2].mes.includes('<world_edit>'), 'next-turn interceptor must keep original ctx.chat[2].mes untouched');
  assert.equal(runtime.getState().entities.ent_zhou.state.statusText, '喝茶压惊', 'interceptor MUST NOT falsely roll back persisted <world_edit> patch');
  assert.ok(Object.values(runtime.getState().entities).some((e) => e.name === '新茶客'), 'interceptor MUST preserve newly created entity');

  // MESSAGE_DELETED 触发回滚
  chat.pop();
  for (const cb of listeners.get('message_deleted') || []) cb();
  assert.equal(runtime.getState().entities.ent_zhou.state.statusText, '', 'deleted floor state MUST roll back');
  assert.ok(!Object.values(runtime.getState().entities).some((e) => e.name === '新茶客'), 'deleted floor entity MUST roll back');

  // teardown 彻底清理所有监听、槽位与 DOM
  runtime.teardown();
  let remainingEvents = 0;
  for (const arr of listeners.values()) remainingEvents += arr.length;
  assert.equal(remainingEvents, 0, 'all eventSource listeners must be removed on teardown');
  for (const key of Object.values(SLOTS)) {
    assert.equal(injections[key].val, '');
    assert.equal(injections[key].pos, -1);
  }
  assert.equal(env.doc.getElementById('wb4-ext-menu-wrap'), null);
  assert.equal(env.doc.getElementById('wb4-ext-settings'), null);
  assert.equal(env.doc.getElementById('wb4-hud-ball'), null);
  assert.equal(env.countWinListeners(), 0);
});

await test('7. shell.js implements Plan A dual navigation (grouped desktop sidebar + fixed 5-slot mobile tabbar + More drawer)', () => {
  const env = makeMockHostEnv(640);
  const shell = createWorkbenchShell({
    doc: env.doc,
    win: env.win,
    getContextData: () => ({
      state: {
        ...createEmptyState(),
        pendingQueue: [createPendingChange({ riskReason: 'CORE_CANON_REWRITE', op: { op: 'entity_create', name: '新角色' } })],
      },
      opsLog: { v: 4, patchOrder: [], patches: {}, audit: [] },
      trash: { v: 4, items: [], snapshots: [] },
      subApiConfig: createDefaultSubApiConfig(),
      uiPrefs: createDefaultUiPrefs(),
      stProfiles: [],
      templateLib: { v: 4, defaultId: '', list: [] },
      itemSnippetLib: { v: 4, list: [] },
      hasGlobalStorage: true,
      currentPersona: { name: '白鹭', avatar: '', hasRegistry: false },
      stPersonas: [],
      tplUsed: null,
      chatNoAutoTpl: false,
      editingTemplate: null,
      personaNotice: null,
      chatMessages: [],
      scheduleResult: null,
      directorActive: false,
      syncing: false,
    }),
    actions: { cycleTheme() {} },
  });

  shell.open('dashboard');
  const panel = env.doc.getElementById('wb4-panel');
  const shellEl = panel.children.find((c) => c.classList.contains('wb4-shell'));
  const workspaceEl = shellEl.children.find((c) => c.classList.contains('wb4-workspace'));
  const navBefore = workspaceEl.children.find((c) => c.classList.contains('wb4-nav'));
  const mainEl = workspaceEl.children.find((c) => c.classList.contains('wb4-main'));
  const mobileBar = shellEl.children.find((c) => c.classList.contains('wb4-mobile-tabbar'));
  const moreDrawer = shellEl.children.find((c) => c.classList.contains('wb4-more-drawer'));
  assert.ok(navBefore && mainEl, 'desktop sidebar and main area exist');
  assert.ok(mobileBar, 'mobile 5-slot tabbar exists');
  assert.ok(moreDrawer, 'mobile More drawer exists');

  // 桌面端左侧栏精简为 2 组 8 项
  const groupTitles = navBefore.children
    .filter((c) => c.classList.contains('wb4-nav-group-title'))
    .map((c) => c.textContent);
  assert.deepEqual(groupTitles, ['世界浏览', '辅助工具']);
  const navIds = navBefore.children
    .filter((c) => c.classList.contains('wb4-nav-item'))
    .map((c) => c.getAttribute('data-wb4-nav-id'));
  assert.deepEqual(navIds, ['dashboard', 'archive', 'graph', 'chronicle', 'workshop', 'review', 'templates', 'settings']);

  // 移动端底栏固定 5 格（4 个高频 + 更多 ≡），零横向溢出
  assert.equal(mobileBar.children.length, 5, 'mobile tabbar MUST have exactly 5 slots');
  assert.deepEqual(
    mobileBar.children.map((c) => c.getAttribute('data-wb4-tab-id')),
    ['dashboard', 'archive', 'graph', 'workshop', 'more'],
  );

  // 「更多」抽屉默认隐藏
  assert.ok(moreDrawer.classList.contains('wb4-hidden'), 'More drawer MUST start hidden');

  // 切页与重渲染均复用导航 DOM，不重建
  mainEl.scrollTop = 180;
  shell.rerender();
  assert.equal(workspaceEl.children.find((c) => c.classList.contains('wb4-nav')), navBefore);
  assert.equal(shellEl.children.find((c) => c.classList.contains('wb4-mobile-tabbar')), mobileBar);
  assert.equal(mainEl.scrollTop, 180);

  shell.open('settings');
  assert.equal(workspaceEl.children.find((c) => c.classList.contains('wb4-nav')), navBefore, 'desktop nav DOM reused');
  assert.equal(shellEl.children.find((c) => c.classList.contains('wb4-mobile-tabbar')), mobileBar, 'mobile tabbar DOM reused');
  assert.equal(mainEl.scrollTop, 0, 'tab switch MUST reset main.scrollTop to 0');

  // 第 5 格「更多」按钮绑定抽屉切换，且带有待确认角标；close() 会强制收起抽屉
  const moreBtn = mobileBar.children[4];
  assert.equal(moreBtn.getAttribute('data-wb4-action'), 'shell:toggle_more');
  const moreBadge = moreBtn.children.find((c) => c.classList.contains('wb4-mobile-tab-badge'));
  assert.ok(moreBadge && moreBadge.textContent === '1', 'More tab should display pending badge count');
  shell.close();
  assert.ok(moreDrawer.classList.contains('wb4-hidden'), 'More drawer MUST hide on shell.close()');

  shell.teardown();
});

await test('8. v4.2: director role filter, settings dynamic visibility, plain-language copy audit & zero legacy migration UI', () => {
  const st = createEmptyState();
  const c1 = createEntity({ id: 'ent_a', catId: 'cat_char', name: '林晚' });
  const f1 = createEntity({ id: 'ent_f', catId: 'cat_faction', name: '清风阁' });
  const i1 = createEntity({ id: 'ent_i', catId: 'cat_item', name: '旧怀表' });
  const loc = createEntity({ id: 'ent_loc', catId: 'cat_geo', name: '旧钟楼' });
  const rule = createEntity({ id: 'ent_rule', catId: 'cat_rules', name: '夜间宵禁' });
  const hist = createEntity({ id: 'ent_hist', catId: 'cat_history', name: '十年前大火' });
  st.entities = { ent_a: c1, ent_f: f1, ent_i: i1, ent_loc: loc, ent_rule: rule, ent_hist: hist };
  st.pendingQueue = [createPendingChange({ riskReason: 'CORE_CANON_REWRITE', op: { op: 'entity_create', name: '测试角色' } })];

  // 导演干预页：排除地点、规则、历史；默认只显示角色，可切换势力 / 器物
  const dirCharHtml = directorView.render({ state: st, uiState: { directorScope: 'character' } });
  assert.ok(dirCharHtml.includes('林晚'));
  assert.ok(!dirCharHtml.includes('旧钟楼'));
  assert.ok(!dirCharHtml.includes('夜间宵禁'));
  assert.ok(!dirCharHtml.includes('十年前大火'));
  assert.ok(!dirCharHtml.includes('清风阁'));
  assert.ok(!dirCharHtml.includes('旧怀表'));

  const dirFacHtml = directorView.render({ state: st, uiState: { directorScope: 'faction' } });
  assert.ok(dirFacHtml.includes('清风阁') && !dirFacHtml.includes('林晚') && !dirFacHtml.includes('旧钟楼'));

  const dirItemHtml = directorView.render({ state: st, uiState: { directorScope: 'item' } });
  assert.ok(dirItemHtml.includes('旧怀表') && !dirItemHtml.includes('林晚') && !dirItemHtml.includes('夜间宵禁'));

  // 设置页：动态表单显隐（st_profile 隐藏 baseUrl/apiKey，显示 profile summary 和覆盖模型名；custom_openai 隐藏 stProfileId；sharePrimary 隐藏连接字段）
  const profiles = [{ id: 'p1', name: '我的中转站', model: 'gpt-4o-mini', source: 'openai' }];
  const cfgProfile = createDefaultSubApiConfig();
  cfgProfile.primary.backend = 'st_profile';
  cfgProfile.primary.stProfileId = 'p1';
  cfgProfile.selector.sharePrimary = true;
  const setProfHtml = settingsView.render({
    subApiConfig: cfgProfile,
    uiPrefs: createDefaultUiPrefs(),
    stProfiles: profiles,
    state: st,
    uiState: {},
  });
  assert.ok(setProfHtml.includes('wb4-profile-summary'), 'st_profile should show selected profile summary');
  assert.ok(setProfHtml.includes('覆盖模型名'), 'st_profile should show optional model override field');
  assert.ok(!setProfHtml.includes('data-set="primary.baseUrl"'), 'st_profile MUST hide primary.baseUrl');
  assert.ok(!setProfHtml.includes('data-set="primary.apiKey"'), 'st_profile MUST hide primary.apiKey');
  assert.ok(!setProfHtml.includes('data-set="selector.baseUrl"'), 'sharePrimary MUST hide selector.baseUrl');
  assert.ok(!setProfHtml.includes('data-set="selector.stProfileId"'), 'sharePrimary MUST hide selector.stProfileId');

  const cfgCustom = createDefaultSubApiConfig();
  cfgCustom.primary.backend = 'custom_openai';
  cfgCustom.selector.sharePrimary = false;
  cfgCustom.selector.backend = 'custom_openai';
  const setCustomHtml = settingsView.render({
    subApiConfig: cfgCustom,
    uiPrefs: createDefaultUiPrefs(),
    stProfiles: profiles,
    state: st,
    uiState: {},
  });
  assert.ok(setCustomHtml.includes('data-set="primary.baseUrl"'));
  assert.ok(!setCustomHtml.includes('data-set="primary.stProfileId"'));

  // 界面人话文案审计：10 大视图 + 楼层胶囊不得出现开发术语或旧版迁移入口
  const baseCtx = {
    state: st,
    opsLog: { v: 4, patchOrder: [], patches: {}, audit: [] },
    trash: { v: 4, items: [], snapshots: [] },
    subApiConfig: cfgProfile,
    uiPrefs: createDefaultUiPrefs(),
    stProfiles: profiles,
    templateLib: { v: 4, defaultId: '', list: [{ id: 't1', name: '测试世界', description: '简介', state: st, persona: { name: '白鹭', avatar: 'bailu.png' }, updatedAt: '' }] },
    itemSnippetLib: { v: 4, list: [] },
    hasGlobalStorage: true,
    currentPersona: { name: '白鹭', avatar: 'bailu.png', hasRegistry: true },
    stPersonas: [{ avatar: 'bailu.png', name: '白鹭', title: '', isCurrent: true }],
    tplUsed: null,
    chatNoAutoTpl: false,
    editingTemplate: null,
    chatMessages: [],
    scheduleResult: runSchedulePipeline(st, [], { budgetTokens: 2000 }),
    directorActive: true,
    syncing: false,
    uiState: {
      archiveCatId: 'all',
      archiveFilter: 'all',
      archiveQuery: '',
      archiveSelectedId: 'ent_a',
      graphMode: 'character',
      graphFilter: 'all',
      graphZoom: 1,
      graphPanX: 0,
      graphPanY: 0,
      graphSelectedId: '',
      directorScope: 'character',
      expandedChapters: {},
      reviewSubTab: 'pending',
      sandboxInput: '',
      sandboxResult: null,
      workshopInstruction: '',
      workshopPreview: null,
      onboardingRaw: '',
      onboardingPreview: null,
      presetExtract: null,
      tplPickerOpen: true,
      tplPickerKind: 'full',
    },
  };
  const renderedAll = [
    dashboardView.render(baseCtx),
    archiveView.render(baseCtx),
    graphView.render(baseCtx),
    chronicleView.render(baseCtx),
    templatesView.render(baseCtx),
    reviewView.render(baseCtx),
    xrayView.render(baseCtx),
    workshopView.render(baseCtx),
    directorView.render(baseCtx),
    settingsView.render(baseCtx),
  ].join('\n');
  for (const forbidden of ['IN_CHAT d0', 'IN_CHAT d1', '钉选L2', 'Mode B', 'CORE_CANON_REWRITE', '一键迁移旧版数据', '检测到旧版']) {
    assert.ok(!renderedAll.includes(forbidden), `UI copy MUST NOT expose forbidden text: ${forbidden}`);
  }
  const visibleAll = renderedAll.replace(/<[^>]+>/g, ' ');
  for (const forbiddenVisible of ['__USER__', '目标实体', 'subapi', 'selector', 'floorKey', 'basisFloor']) {
    assert.ok(!visibleAll.includes(forbiddenVisible), `Visible UI text MUST NOT expose forbidden term: ${forbiddenVisible}`);
  }
  assert.ok(!renderedAll.includes('分析本楼') && !renderedAll.includes('补扫'), 'v5 retired per-floor analysis / catch-up copy must be gone');
});

await test('9. v4.2.1: promptNewEntity supports category pick, rejects empty name, handles text-node clicks, and guards !chatReady', async () => {
  // 构造支持 querySelector / 事件监听的轻量弹窗 DOM
  const mounted = [];
  const makeCtrl = (attrs = {}) => {
    const ls = new Map();
    return {
      nodeType: 1,
      value: '',
      textContent: '',
      style: { display: '' },
      focus() {},
      getAttribute: (k) => attrs[k] || null,
      addEventListener(ev, cb) { ls.set(ev, [...(ls.get(ev) || []), cb]); },
      emit(ev, payload) { for (const cb of ls.get(ev) || []) cb(payload); },
      closest(sel) {
        const m = /^\[data-wb4-modal\]$/.exec(sel);
        return (m && 'data-wb4-modal' in attrs) ? this : null;
      },
    };
  };
  const nameInp = makeCtrl({ 'data-wb4-ne': 'name' });
  const catSel = makeCtrl({ 'data-wb4-ne': 'catId' });
  const summaryInp = makeCtrl({ 'data-wb4-ne': 'summary' });
  const errEl = makeCtrl({ 'data-wb4-ne-err': '' });
  const formEl = makeCtrl({ 'data-wb4-ne-form': '' });
  const okBtn = makeCtrl({ 'data-wb4-modal': 'ok' });
  const cancelBtn = makeCtrl({ 'data-wb4-modal': 'cancel' });
  const bySel = {
    '[data-wb4-ne="name"]': nameInp,
    '[data-wb4-ne="catId"]': catSel,
    '[data-wb4-ne="summary"]': summaryInp,
    '[data-wb4-ne-err]': errEl,
    '[data-wb4-ne-form]': formEl,
    '[data-wb4-modal="ok"]': okBtn,
    '[data-wb4-modal="cancel"]': cancelBtn,
  };

  let lastHtml = '';
  const body = {
    children: [],
    appendChild(child) {
      child.parentNode = body;
      mounted.push(child);
      body.children.push(child);
      return child;
    },
    removeChild(child) {
      body.children = body.children.filter((x) => x !== child);
      child.parentNode = null;
    },
  };
  const mockDoc = {
    body,
    createElement() {
      const ls = new Map();
      const el = {
        className: '',
        parentNode: null,
        set innerHTML(v) { lastHtml = String(v); },
        get innerHTML() { return lastHtml; },
        addEventListener(ev, cb) { ls.set(ev, [...(ls.get(ev) || []), cb]); },
        emit(ev, payload) { for (const cb of ls.get(ev) || []) cb(payload); },
        querySelector: (sel) => bySel[sel] || null,
      };
      return el;
    },
  };

  const modal = createModalController(body, mockDoc);
  const st = createEmptyState();
  const promise = modal.promptNewEntity({
    categories: st.categories,
    defaultCatId: 'cat_char',
    canSave: true,
  });
  assert.ok(lastHtml.includes('data-wb4-ne="catId"'), 'modal must render category select');
  assert.ok(lastHtml.includes('value="cat_faction"') && lastHtml.includes('势力组织'));

  // 1) 空名称点击确定 -> 不得静默关闭，必须显示错误提示
  nameInp.value = '   ';
  const bd = mounted[mounted.length - 1];
  okBtn.emit('click', { target: okBtn, preventDefault() {}, stopPropagation() {} });
  assert.equal(body.children.length, 1, 'modal MUST stay open on empty name');
  assert.equal(errEl.textContent, '请先输入条目名称');
  assert.equal(errEl.style.display, '');

  // 2) 填入有效名称并选择「势力组织」，模拟移动端点击按钮内的文本节点（nodeType: 3, 无 .closest）
  nameInp.value = '清风阁';
  catSel.value = 'cat_faction';
  summaryInp.value = '城西老牌武馆';
  const textNodeTarget = { nodeType: 3, parentElement: okBtn };
  bd.emit('click', { target: textNodeTarget, preventDefault() {}, stopPropagation() {} });
  const result = await promise;
  assert.deepEqual(result, { name: '清风阁', catId: 'cat_faction', summary: '城西老牌武馆', relations: [] });
  assert.equal(body.children.length, 0, 'modal MUST close after valid submit');

  // 3) archiveView arch:new_entity：同步切换分类并重置过滤条件以展示新建条目
  const uiState = { archiveCatId: 'cat_char', archiveFilter: 'locked', archiveQuery: '旧词', archiveSelectedId: '' };
  let captured = null;
  let rerendered = 0;
  await archiveView.handleAction('arch:new_entity', {}, {
    state: st,
    editingTemplate: null,
    chatReady: true,
    uiState,
    rerender: () => { rerendered += 1; },
    modal: {
      promptNewEntity: async () => ({ name: '青铜钥匙', catId: 'cat_item', summary: '旧阁楼发现' }),
      toast() {},
    },
    actions: {
      createEntityManual(payload) {
        captured = payload;
        return { id: 'ent_new_item', ...payload };
      },
    },
  });
  assert.deepEqual(captured, { name: '青铜钥匙', catId: 'cat_item', summary: '旧阁楼发现' });
  assert.equal(uiState.archiveCatId, 'cat_item');
  assert.equal(uiState.archiveFilter, 'all');
  assert.equal(uiState.archiveQuery, '');
  assert.equal(uiState.archiveSelectedId, 'ent_new_item');
  assert.equal(rerendered, 1);

  // 4) !chatReady 且非模板编辑模式 -> 提示前往「模板库」，不弹无效窗、不静默吞掉
  let warnMsg = '';
  let modalOpened = false;
  await archiveView.handleAction('arch:new_entity', {}, {
    state: st,
    editingTemplate: null,
    chatReady: false,
    uiState,
    rerender() {},
    modal: {
      promptNewEntity: async () => { modalOpened = true; return null; },
      toast(msg) { warnMsg = msg; },
    },
    actions: { createEntityManual() { throw new Error('must not be called when !chatReady'); } },
  });
  assert.equal(modalOpened, false);
  assert.ok(warnMsg.includes('模板库'), 'must guide user to 模板库 when !chatReady');

  // 5) runtime.createEntityManual 在 !isChatReady() 时返回 null
  const noChatEnv = makeMockHostEnv(640);
  const rtNoChat = createWorldBaseV4Runtime({
    getST: () => ({ getContext: () => ({ chatMetadata: {}, chat: [], chatId: '', getCurrentChatId: () => '' }) }),
    win: noChatEnv.win,
    doc: noChatEnv.doc,
  });
  rtNoChat.activate();
  assert.equal(rtNoChat.actions.createEntityManual({ name: '测试', catId: 'cat_char' }), null);
  rtNoChat.teardown();
});

await test('10. v4.3.0: inline relations on create & edit, USER_TOKEN graph & item owner replacement, live archive search, multi-field modals, Escape modal priority & template picker state preservation', async () => {
  // 构造支持字段交互的轻量 DOM 控制器
  const makeField = (attrs = {}, initVal = '', initChecked = false) => {
    const ls = new Map();
    return {
      nodeType: 1,
      value: initVal,
      checked: initChecked,
      textContent: '',
      style: { display: '' },
      focus() {},
      getAttribute: (k) => (k in attrs ? String(attrs[k]) : null),
      setAttribute: (k, v) => { attrs[k] = String(v); },
      addEventListener(ev, cb) { ls.set(ev, [...(ls.get(ev) || []), cb]); },
      emit(ev, payload = {}) { for (const cb of ls.get(ev) || []) cb({ target: this, preventDefault() {}, stopPropagation() {}, ...payload }); },
      closest(sel) {
        const m = /^\[([a-z0-9-]+)(?:="([^"]*)")?\]$/i.exec(sel);
        if (!m) return null;
        if (!(m[1] in attrs)) return null;
        return m[2] === undefined || String(attrs[m[1]]) === m[2] ? this : null;
      },
    };
  };

  const makeModalHarness = (fieldMap, multiMap = {}) => {
    let lastHtml = '';
    const mounted = [];
    const body = {
      children: [],
      appendChild(child) { child.parentNode = body; mounted.push(child); body.children.push(child); return child; },
      removeChild(child) { body.children = body.children.filter((x) => x !== child); child.parentNode = null; },
    };
    const mockDoc = {
      body,
      createElement() {
        const ls = new Map();
        const el = {
          className: '',
          parentNode: null,
          set innerHTML(v) { lastHtml = String(v); },
          get innerHTML() { return lastHtml; },
          addEventListener(ev, cb) { ls.set(ev, [...(ls.get(ev) || []), cb]); },
          emit(ev, payload = {}) { for (const cb of ls.get(ev) || []) cb({ preventDefault() {}, stopPropagation() {}, ...payload }); },
          querySelector: (sel) => fieldMap[sel] || null,
          querySelectorAll: (sel) => multiMap[sel] || [],
        };
        return el;
      },
    };
    return { body, mockDoc, modal: createModalController(body, mockDoc), getHtml: () => lastHtml };
  };

  // A) runtime 原子新建角色（含势力 + 关系）与器物归属替换/清除、编年史/线索增删、场景在场名单
  const rtEnv = makeMockHostEnv(720);
  const chat_metadata = { [KEYS.CHAT_STATE]: JSON.stringify(createEmptyState()) };
  const fakeST = {
    getContext: () => ({
      chatMetadata: chat_metadata,
      chat: [{ is_user: true, mes: '开始测试', swipe_id: 0 }],
      chatId: 'v43_chat',
      getCurrentChatId: () => 'v43_chat',
      event_types: {},
      extension_prompt_types: { NONE: -1, IN_PROMPT: 0, IN_CHAT: 1, BEFORE_PROMPT: 2 },
      eventSource: { on() {}, removeListener() {} },
      accountStorage: { getItem: () => null, setItem() {} },
      setExtensionPrompt() {},
      saveMetadata() {},
      saveSettingsDebounced() {},
    }),
  };
  const rt = createWorldBaseV4Runtime({ getST: () => fakeST, win: rtEnv.win, doc: rtEnv.doc });
  rt.activate();

  const fac = rt.actions.createEntityManual({ name: '青云宗', catId: 'cat_faction', summary: '名门正派' });
  const lin = rt.actions.createEntityManual({
    name: '林晚',
    catId: 'cat_char',
    summary: '内门弟子',
    relations: [
      { fromId: '__SELF__', toId: fac.id, labelAB: '弟子', labelBA: '所属势力', group: '归属', visibility: 'public' },
      { fromId: '__SELF__', toId: USER_TOKEN, labelAB: '朋友', labelBA: '朋友', group: '社会', visibility: 'public' },
    ],
  });
  const sword = rt.actions.createEntityManual({
    name: '青锋剑',
    catId: 'cat_item',
    summary: '古剑',
    relations: [
      { fromId: '__SELF__', toId: lin.id, labelAB: '佩剑', labelBA: '持有', group: '归属', visibility: 'public' },
    ],
  });
  const rule = rt.actions.createEntityManual({ name: '宗门戒律', catId: 'cat_rules', summary: '严禁私斗' });

  let sNow = rt.getState();
  assert.equal(Object.keys(sNow.relations).length, 3, 'atomic createEntityManual must persist all inline relations');

  // 更换器物归属为玩家本人 -> 必须替换旧归属，而非产生双主人
  rt.actions.setItemOwnerManual({ itemId: sword.id, ownerId: USER_TOKEN, labelAB: '贴身信物', labelBA: '持有', visibility: 'secret' });
  sNow = rt.getState();
  const swordRels = Object.values(sNow.relations).filter((r) => r.fromId === sword.id || r.toId === sword.id);
  assert.equal(swordRels.length, 1, 'setItemOwnerManual must replace previous owner relation');
  assert.equal(swordRels[0].toId, USER_TOKEN);
  assert.equal(swordRels[0].visibility, 'secret');

  // clearItemOwner 必须也能清除归属给 USER_TOKEN 的器物
  rt.actions.clearItemOwner(sword.id);
  sNow = rt.getState();
  assert.equal(Object.values(sNow.relations).filter((r) => r.fromId === sword.id || r.toId === sword.id).length, 0, 'clearItemOwner must clear USER_TOKEN owner');

  // 重新挂回给玩家本人，测试图谱虚拟节点与渲染
  rt.actions.setItemOwnerManual({ itemId: sword.id, ownerId: USER_TOKEN, labelAB: '持有', labelBA: '持有', visibility: 'public' });
  sNow = rt.getState();

  // 更新场景（含在场角色名单）
  rt.actions.updateScene({ inWorldTime: '深秋子夜', locationName: '演武场', atmosphere: '灯火通明', presentEntityIds: [lin.id, 'missing_id'] });
  assert.deepEqual(rt.getState().scene.presentEntityIds, [lin.id]);

  // 编年史事件 & 线索增删
  rt.actions.addChronicleEventManual({ title: '比武夺魁', detail: '林晚胜出', inWorldTime: '深秋清晨', visibility: 'secret' });
  const evId = rt.getState().chronicle.events[0].id;
  assert.equal(rt.getState().chronicle.events[0].visibility, 'secret');
  rt.actions.deleteChronicleEventManual(evId);
  assert.equal(rt.getState().chronicle.events.length, 0);

  rt.actions.addThreadManual({ kind: 'quest', title: '找回玉佩', detail: '传闻失落在后山', visibility: 'public' });
  const thId = Object.keys(rt.getState().threads)[0];
  assert.equal(rt.getState().threads[thId].kind, 'quest');
  rt.actions.deleteThreadManual(thId);
  assert.equal(Object.keys(rt.getState().threads).length, 0);

  // saveEntityManual 不传 hidden state 字段时不得清空已有 state
  rt.actions.updateEntityStatus(lin.id, '状态良好');
  rt.actions.saveEntityManual(lin.id, { name: '林晚', catId: 'cat_char', summary: '新简介：剑修天才', lod: { l0: '', l1: '' }, state: {} });
  assert.equal(rt.getState().entities[lin.id].state.statusText, '状态良好', 'omitted state fields must be preserved');
  assert.ok(rt.getState().entities[lin.id].lod.l0.includes('剑修天才'), 'auto L0 must refresh when cleared');

  // B) archive.js 内联关系渲染（零裸露 __USER__）、实时搜索刷新、非角色分类字段精简
  sNow = rt.getState();
  const archHtmlChar = archiveView.render({ state: sNow, opsLog: { audit: [] }, uiState: { archiveCatId: 'all', archiveFilter: 'all', archiveQuery: '', archiveSelectedId: lin.id } });
  assert.ok(archHtmlChar.includes('角色关系与势力归属'), 'character editor must show inline relation section');
  assert.ok(archHtmlChar.includes('青云宗') && archHtmlChar.includes('玩家本人'));
  assert.ok(!archHtmlChar.replace(/<[^>]+>/g, ' ').includes('__USER__'), 'archive visible text must NOT leak __USER__');

  const archHtmlRule = archiveView.render({ state: sNow, opsLog: { audit: [] }, uiState: { archiveCatId: 'all', archiveFilter: 'all', archiveQuery: '', archiveSelectedId: rule.id } });
  assert.ok(archHtmlRule.includes('动态状态（一般无需填写）'), 'rule editor must collapse dynamic state');
  assert.ok(!archHtmlRule.includes('随身携带'), 'rule editor must hide irrelevant inventory field');

  // 实时搜索 refreshEntityList
  const fakeListEl = { innerHTML: '' };
  const fakePanel = { querySelector: (sel) => (sel === '[data-arch-list]' ? fakeListEl : null) };
  archiveView.refreshEntityList(fakePanel, { state: sNow, uiState: { archiveCatId: 'all', archiveFilter: 'all', archiveQuery: '青锋', archiveSelectedId: '' } });
  assert.ok(fakeListEl.innerHTML.includes('青锋剑') && !fakeListEl.innerHTML.includes('林晚'), 'refreshEntityList must filter live by query');

  // archive arch:set_item_owner 动作
  let ownerPayload = null;
  await archiveView.handleAction('arch:set_item_owner', { getAttribute: (k) => (k === 'data-id' ? sword.id : null) }, {
    state: sNow,
    uiState: {},
    panelEl: {
      querySelector: (sel) => (sel === '[data-arch-rel-box]' ? {
        querySelector: (inner) => ({
          '[data-arch-rel="target"]': { value: lin.id },
          '[data-arch-rel="ab"]': { value: '本命剑' },
          '[data-arch-rel="secret"]': { checked: false },
        })[inner] || null,
      } : null),
    },
    modal: { toast() {} },
    actions: { setItemOwnerManual(p) { ownerPayload = p; }, addRelationManual() {}, clearItemOwner() {} },
  });
  assert.deepEqual(ownerPayload, { itemId: sword.id, ownerId: lin.id, labelAB: '本命剑', labelBA: '持有', visibility: 'public' });

  // C) graph.js 旧版虚拟玩家节点保留展示、移除新建下拉中的玩家本人（我）、默认不同端点、点击连线切换节点
  const charLayout = graphView.computeGraphLayout(sNow, { mode: 'character', filter: 'all', width: 760, height: 440 });
  assert.ok(charLayout.nodes.some((n) => n.id === USER_TOKEN && n.name === '玩家本人' && n.isUser), 'character graph must include virtual player node when linked');
  const graphHtml = graphView.render({ state: sNow, uiState: { graphMode: 'character', graphFilter: 'all', graphSelectedId: USER_TOKEN } });
  assert.ok(graphHtml.includes('玩家本人') && graphHtml.includes('旧版记录中的玩家节点'));
  assert.ok(!graphHtml.includes('玩家本人（我）'), 'graph pickers must NOT synthesize 玩家本人（我） option');
  assert.ok(!graphHtml.replace(/<[^>]+>/g, ' ').includes('__USER__'), 'graph visible text must NOT leak __USER__');

  // 验证甲乙默认选项不相同（加入第二个角色「师兄」后，甲=林晚，乙=师兄）
  const broEnt = createEntity({ id: 'ent_bro', catId: 'cat_char', name: '师兄' });
  const sGraph = { ...sNow, entities: { ...sNow.entities, ent_bro: broEnt } };
  const graphHtmlLin = graphView.render({ state: sGraph, uiState: { graphMode: 'character', graphFilter: 'all', graphSelectedId: lin.id } });
  assert.ok(graphHtmlLin.includes(`<option value="${lin.id}" selected>林晚</option>`), 'from select should pre-select clicked node');
  assert.ok(graphHtmlLin.includes('<option value="ent_bro" selected>师兄</option>'), 'to select should default to a different character node');

  // 点击连线选中另一端节点
  const relLinUser = Object.values(sNow.relations).find((r) => r.fromId === lin.id && r.toId === USER_TOKEN);
  const edgeUiState = { graphMode: 'character', graphSelectedId: lin.id };
  let edgeRerender = 0;
  await graphView.handleAction('graph:edge', { getAttribute: (k) => (k === 'data-id' ? relLinUser.id : null) }, {
    state: sNow, uiState: edgeUiState, rerender: () => { edgeRerender += 1; }, modal: { toast() {} }, actions: {}, panelEl: null,
  });
  assert.equal(edgeUiState.graphSelectedId, USER_TOKEN);
  assert.equal(edgeRerender, 1);

  // D) promptNewEntity（角色含势力 + 草稿关系自动收集）
  const relSection = makeField({ 'data-wb4-ne-rel-section': '' });
  const facSel = makeField({ 'data-wb4-ne': 'factionId' }, fac.id);
  const facRole = makeField({ 'data-wb4-ne': 'factionRole' }, '长老');
  const relTarget = makeField({ 'data-wb4-ne': 'relTarget' }, USER_TOKEN);
  const relAb = makeField({ 'data-wb4-ne': 'relAb' }, '师父');
  const relBa = makeField({ 'data-wb4-ne': 'relBa' }, '徒弟');
  const relSec = makeField({ 'data-wb4-ne': 'relSecret' }, '', true);
  const relList = makeField({ 'data-wb4-ne-rel-list': '' });
  relSection.querySelector = (sel) => ({
    '[data-wb4-ne="factionId"]': facSel,
    '[data-wb4-ne="factionRole"]': facRole,
    '[data-wb4-ne="relTarget"]': relTarget,
    '[data-wb4-ne="relAb"]': relAb,
    '[data-wb4-ne="relBa"]': relBa,
    '[data-wb4-ne="relSecret"]': relSec,
    '[data-wb4-ne-rel-list]': relList,
  })[sel] || null;
  const neName = makeField({ 'data-wb4-ne': 'name' }, '顾清风');
  const neCat = makeField({ 'data-wb4-ne': 'catId' }, 'cat_char');
  const neSum = makeField({ 'data-wb4-ne': 'summary' }, '掌门师兄');
  const neOk = makeField({ 'data-wb4-modal': 'ok' });
  const neHarness = makeModalHarness({
    '[data-wb4-ne="name"]': neName,
    '[data-wb4-ne="catId"]': neCat,
    '[data-wb4-ne="summary"]': neSum,
    '[data-wb4-ne-rel-section]': relSection,
    '[data-wb4-ne-err]': makeField({ 'data-wb4-ne-err': '' }),
    '[data-wb4-ne-form]': makeField({ 'data-wb4-ne-form': '' }),
    '[data-wb4-modal="ok"]': neOk,
    '[data-wb4-modal="cancel"]': makeField({ 'data-wb4-modal': 'cancel' }),
  });
  const nePromise = neHarness.modal.promptNewEntity({ categories: sNow.categories, defaultCatId: 'cat_char', state: sNow, canSave: true });
  assert.ok(relSection.innerHTML.includes('所属势力'), 'character create modal must render faction picker');
  neOk.emit('click');
  const neRes = await nePromise;
  assert.equal(neRes.name, '顾清风');
  assert.equal(neRes.relations.length, 2, 'must auto-collect faction and unadded draft relation row on submit');
  assert.equal(neRes.relations[0].toId, fac.id);
  assert.equal(neRes.relations[0].labelAB, '长老');
  assert.equal(neRes.relations[1].toId, USER_TOKEN);
  assert.equal(neRes.relations[1].visibility, 'secret');

  // E) 多字段合并弹窗：场景 / 编年史事件 / 伏笔线索 / 秘密
  const scOk = makeField({ 'data-wb4-modal': 'ok' });
  const scHarness = makeModalHarness({
    '[data-wb4-sc-form]': makeField({ 'data-wb4-sc-form': '' }),
    '[data-wb4-sc="inWorldTime"]': makeField({}, '冬夜'),
    '[data-wb4-sc="locationName"]': makeField({}, '藏书阁'),
    '[data-wb4-sc="atmosphere"]': makeField({}, '风雪大作'),
    '[data-wb4-modal="ok"]': scOk,
    '[data-wb4-modal="cancel"]': makeField({ 'data-wb4-modal': 'cancel' }),
  }, {
    '[data-wb4-sc-present]': [makeField({ 'data-wb4-sc-present': lin.id }, '', true)],
  });
  const scProm = scHarness.modal.promptSceneEditor({ scene: sNow.scene, state: sNow });
  scOk.emit('click');
  assert.deepEqual(await scProm, { inWorldTime: '冬夜', locationName: '藏书阁', atmosphere: '风雪大作', presentEntityIds: [lin.id] });

  const evOk = makeField({ 'data-wb4-modal': 'ok' });
  const evHarness = makeModalHarness({
    '[data-wb4-ev-form]': makeField({}),
    '[data-wb4-ev="title"]': makeField({}, '密室失窃'),
    '[data-wb4-ev="inWorldTime"]': makeField({}, '子时'),
    '[data-wb4-ev="detail"]': makeField({}, '掌门印信不翼而飞'),
    '[data-wb4-ev="secret"]': makeField({}, '', true),
    '[data-wb4-ev-err]': makeField({}),
    '[data-wb4-modal="ok"]': evOk,
    '[data-wb4-modal="cancel"]': makeField({ 'data-wb4-modal': 'cancel' }),
  });
  const evProm = evHarness.modal.promptChronicleEvent({ defaultTime: '子时' });
  evOk.emit('click');
  assert.deepEqual(await evProm, { title: '密室失窃', detail: '掌门印信不翼而飞', inWorldTime: '子时', visibility: 'secret' });

  const thOk = makeField({ 'data-wb4-modal': 'ok' });
  const thHarness = makeModalHarness({
    '[data-wb4-th-form]': makeField({}),
    '[data-wb4-th="kind"]': makeField({}, 'quest'),
    '[data-wb4-th="title"]': makeField({}, '彻查失窃'),
    '[data-wb4-th="detail"]': makeField({}, '三天内找出内鬼'),
    '[data-wb4-th="secret"]': makeField({}, '', false),
    '[data-wb4-th-err]': makeField({}),
    '[data-wb4-modal="ok"]': thOk,
    '[data-wb4-modal="cancel"]': makeField({ 'data-wb4-modal': 'cancel' }),
  });
  const thProm = thHarness.modal.promptThread();
  thOk.emit('click');
  assert.deepEqual(await thProm, { kind: 'quest', title: '彻查失窃', detail: '三天内找出内鬼', visibility: 'public' });

  const secOk = makeField({ 'data-wb4-modal': 'ok' });
  const secHarness = makeModalHarness({
    '[data-wb4-sec-form]': makeField({}),
    '[data-wb4-sec="text"]': makeField({}, '其实是掌门弟子'),
    '[data-wb4-sec="extra"]': makeField({}, '神秘老者, 我'),
    '[data-wb4-sec-err]': makeField({}),
    '[data-wb4-modal="ok"]': secOk,
    '[data-wb4-modal="cancel"]': makeField({ 'data-wb4-modal': 'cancel' }),
  }, {
    '[data-wb4-sec-know]': [makeField({ 'data-wb4-sec-know': USER_TOKEN }, '', true), makeField({ 'data-wb4-sec-know': lin.id }, '', true)],
  });
  const secProm = secHarness.modal.promptSecret({ state: sNow });
  secOk.emit('click');
  assert.deepEqual(await secProm, { text: '其实是掌门弟子', knownBy: [USER_TOKEN, lin.id, '神秘老者'] });

  // F) Escape 键优先关闭弹窗而不是关闭整个工作台
  const escEnv = makeMockHostEnv(640);
  const escWinListeners = [];
  const origAdd = escEnv.win.addEventListener;
  escEnv.win.addEventListener = (ev, cb) => {
    if (ev === 'keydown') escWinListeners.push(cb);
    return origAdd.call(escEnv.win, ev, cb);
  };
  const escShell = createWorkbenchShell({
    doc: escEnv.doc,
    win: escEnv.win,
    getContextData: () => ({
      state: sNow, opsLog: { v: 4, patchOrder: [], patches: {}, audit: [] }, trash: { v: 4, items: [], snapshots: [] },
      subApiConfig: createDefaultSubApiConfig(), uiPrefs: createDefaultUiPrefs(), stProfiles: [],
      templateLib: { v: 4, defaultId: '', list: [] }, itemSnippetLib: { v: 4, list: [] },
      hasGlobalStorage: true, chatMessages: [], scheduleResult: null, directorActive: false, syncing: false,
    }),
    actions: { cycleTheme() {} },
  });
  escShell.open('archive');
  const confirmProm = escShell.getModal().confirm({ title: '测试弹窗', message: '按 Esc 关闭' });
  assert.equal(escShell.getModal().hasActiveModal(), true);
  for (const cb of escWinListeners) cb({ key: 'Escape' });
  assert.equal(await confirmProm, false);
  assert.equal(escShell.getModal().hasActiveModal(), false);
  assert.equal(escShell.isOpen(), true, 'Escape must dismiss active modal without closing workbench');
  escShell.teardown();

  // G) templates.js 切换保存类型保留名称与勾选项
  const tplUi = { tplPickerOpen: true, tplPickerKind: 'full', tplPickerName: '', tplPickerChecked: [] };
  await templatesView.handleAction('tpl:picker_kind', { value: 'snippet' }, {
    state: sNow,
    uiState: tplUi,
    rerender() {},
    panelEl: {
      querySelector: (sel) => (sel === '[data-tpl-picker]' ? {
        querySelector: (inner) => (inner === '[data-tpl-pick-name]' ? { value: '开局组合' } : null),
        querySelectorAll: (inner) => (inner === '[data-tpl-pick]' ? [{ checked: true, getAttribute: () => lin.id }, { checked: false, getAttribute: () => fac.id }] : []),
      } : null),
    },
  });
  assert.equal(tplUi.tplPickerKind, 'snippet');
  assert.equal(tplUi.tplPickerName, '开局组合');
  assert.deepEqual(tplUi.tplPickerChecked, [lin.id]);
  const tplHtml = templatesView.render({ state: sNow, hasGlobalStorage: true, templateLib: { v: 4, defaultId: '', list: [] }, itemSnippetLib: { v: 4, list: [] }, uiState: tplUi });
  assert.ok(tplHtml.includes('value="开局组合"'), 'template picker must restore typed name');
  assert.ok(tplHtml.includes(`data-tpl-pick="${lin.id}" checked`), 'template picker must restore checked items');

  rt.teardown();
});

await test('11. v4.3.1: asymmetric relation perspective across archive, graph, modal pills & AI prompt renderer (A is B\'s 儿子)', async () => {
  const s = createEmptyState();
  const entA = createEntity({ id: 'ent_a', catId: 'cat_char', name: '角色A' });
  const entB = createEntity({ id: 'ent_b', catId: 'cat_char', name: '角色B' });
  const entC = createEntity({ id: 'ent_c', catId: 'cat_char', name: '角色C' });
  s.entities = { ent_a: entA, ent_b: entB, ent_c: entC };

  // 1) 双向不对称：A 是 B 的儿子，B 是 A 的父亲
  const relAB = createRelation({ id: 'r_ab', fromId: 'ent_a', toId: 'ent_b', labelAB: '儿子', labelBA: '父亲', group: '亲属' });
  // 2) 对称：A 和 C 是朋友
  const relAC = createRelation({ id: 'r_ac', fromId: 'ent_a', toId: 'ent_c', labelAB: '朋友', labelBA: '朋友', group: '社会' });
  s.relations = { r_ab: relAB, r_ac: relAC };

  assert.equal(formatRelationPerspective(relAB, 'ent_a').summary, '父亲 · 本方：儿子');
  assert.equal(formatRelationPerspective(relAB, 'ent_b').summary, '儿子 · 本方：父亲');
  assert.equal(formatRelationPerspective(relAC, 'ent_a').summary, '朋友');

  // archive.js 视角
  const archA = archiveView.render({ state: s, opsLog: { audit: [] }, uiState: { archiveSelectedId: 'ent_a' } });
  assert.ok(archA.includes('父亲 · 本方：儿子'), 'archive A must show B as 父亲 · 本方：儿子');
  assert.ok(!archA.includes('角色B（儿子）'), 'archive A must NOT show B as 儿子');
  assert.ok(archA.includes('（朋友）') && !archA.includes('朋友 · 本方：朋友'), 'symmetric relation must stay concise');

  const archB = archiveView.render({ state: s, opsLog: { audit: [] }, uiState: { archiveSelectedId: 'ent_b' } });
  assert.ok(archB.includes('儿子 · 本方：父亲'), 'archive B must show A as 儿子 · 本方：父亲');

  // graph.js 视角与 SVG 连线中点文案
  const graphA = graphView.render({ state: s, uiState: { graphMode: 'character', graphFilter: 'all', graphSelectedId: 'ent_a' } });
  assert.ok(graphA.includes('角色B（父亲 · 本方：儿子）'), 'graph detail A must show B as 父亲 · 本方：儿子');
  assert.ok(graphA.includes('儿子/父亲'), 'graph SVG edge label must display both sides for asymmetric relation');
  const graphB = graphView.render({ state: s, uiState: { graphMode: 'character', graphFilter: 'all', graphSelectedId: 'ent_b' } });
  assert.ok(graphB.includes('角色A（儿子 · 本方：父亲）'), 'graph detail B must show A as 儿子 · 本方：父亲');

  // AI prompt renderer 视角
  const l2A = formatEntityL2(s, entA);
  const l2B = formatEntityL2(s, entB);
  assert.ok(l2A.includes('与 角色B（对方是父亲，本方是儿子）'), `unexpected L2 A: ${l2A}`);
  assert.ok(l2B.includes('与 角色A（对方是儿子，本方是父亲）'), `unexpected L2 B: ${l2B}`);
  assert.ok(l2A.includes('与 角色C（朋友）'), `unexpected symmetric L2 A: ${l2A}`);

  // 3) archive arch:add_rel 单侧填写 ab='儿子', ba='' -> 不得把 '儿子' 复制进 labelBA
  let savedRel = null;
  await archiveView.handleAction('arch:add_rel', { getAttribute: (k) => (k === 'data-id' ? 'ent_a' : null) }, {
    state: s,
    uiState: {},
    panelEl: {
      querySelector: (sel) => (sel === '[data-arch-rel-box]' ? {
        getAttribute: () => '亲属',
        querySelector: (inner) => ({
          '[data-arch-rel="target"]': { value: 'ent_b' },
          '[data-arch-rel="ab"]': { value: '儿子' },
          '[data-arch-rel="ba"]': { value: '' },
          '[data-arch-rel="secret"]': { checked: false },
        })[inner] || null,
      } : null),
    },
    modal: { toast() {} },
    actions: { addRelationManual(p) { savedRel = p; } },
  });
  assert.deepEqual(savedRel, {
    fromId: 'ent_a',
    toId: 'ent_b',
    labelAB: '儿子',
    labelBA: '',
    group: '亲属',
    visibility: 'public',
  });

  // 4) 单侧关系渲染与 AI prompt（A 视角绝不显示 B（儿子））
  const sOne = createEmptyState();
  sOne.entities = { ent_a: entA, ent_b: entB };
  sOne.relations = { r_one: createRelation({ id: 'r_one', fromId: 'ent_a', toId: 'ent_b', labelAB: '儿子', labelBA: '', group: '亲属' }) };
  const archOneA = archiveView.render({ state: sOne, opsLog: { audit: [] }, uiState: { archiveSelectedId: 'ent_a' } });
  const archOneB = archiveView.render({ state: sOne, opsLog: { audit: [] }, uiState: { archiveSelectedId: 'ent_b' } });
  assert.ok(archOneA.includes('（本方是其儿子）') && !archOneA.includes('（儿子）'));
  assert.ok(archOneB.includes('（儿子）'));
  assert.ok(formatEntityL2(sOne, entA).includes('与 角色B（本方是其儿子）'));
  assert.ok(formatEntityL2(sOne, entB).includes('与 角色A（儿子）'));

  // 5) modal.js 新建角色草稿胶囊显示正确视角
  const mkNode = (attrs = {}, val = '') => {
    const ls = new Map();
    return {
      nodeType: 1,
      value: val,
      checked: false,
      innerHTML: '',
      textContent: '',
      style: { display: '' },
      focus() {},
      getAttribute: (k) => (k in attrs ? String(attrs[k]) : null),
      addEventListener(ev, cb) { ls.set(ev, [...(ls.get(ev) || []), cb]); },
      emit(ev, payload = {}) { for (const cb of ls.get(ev) || []) cb({ target: this, preventDefault() {}, stopPropagation() {}, ...payload }); },
      closest(sel) {
        const m = /^\[([a-z0-9-]+)(?:="([^"]*)")?\]$/i.exec(sel);
        if (!m || !(m[1] in attrs)) return null;
        return m[2] === undefined || String(attrs[m[1]]) === m[2] ? this : null;
      },
    };
  };
  const relSection = mkNode({ 'data-wb4-ne-rel-section': '' });
  const relList = mkNode({ 'data-wb4-ne-rel-list': '' });
  const addRelBtn = mkNode({ 'data-wb4-ne-add-rel': '' });
  const relTarget = mkNode({ 'data-wb4-ne': 'relTarget' }, 'ent_b');
  const relAb = mkNode({ 'data-wb4-ne': 'relAb' }, '儿子');
  const relBa = mkNode({ 'data-wb4-ne': 'relBa' }, '父亲');
  const relSec = mkNode({ 'data-wb4-ne': 'relSecret' });
  relSection.querySelector = (sel) => ({
    '[data-wb4-ne-rel-list]': relList,
    '[data-wb4-ne="relTarget"]': relTarget,
    '[data-wb4-ne="relAb"]': relAb,
    '[data-wb4-ne="relBa"]': relBa,
    '[data-wb4-ne="relSecret"]': relSec,
  })[sel] || null;
  const cancelBtn = mkNode({ 'data-wb4-modal': 'cancel' });
  const body = { children: [], appendChild(c) { c.parentNode = body; body.children.push(c); return c; }, removeChild(c) { body.children = body.children.filter((x) => x !== c); } };
  const mockDoc = {
    body,
    createElement() {
      const ls = new Map();
      return {
        className: '',
        parentNode: null,
        innerHTML: '',
        addEventListener(ev, cb) { ls.set(ev, [...(ls.get(ev) || []), cb]); },
        querySelector: (sel) => ({
          '[data-wb4-ne="name"]': mkNode({}, ''),
          '[data-wb4-ne="catId"]': mkNode({}, 'cat_char'),
          '[data-wb4-ne="summary"]': mkNode({}, ''),
          '[data-wb4-ne-rel-section]': relSection,
          '[data-wb4-ne-err]': mkNode(),
          '[data-wb4-ne-form]': mkNode(),
          '[data-wb4-modal="ok"]': mkNode({ 'data-wb4-modal': 'ok' }),
          '[data-wb4-modal="cancel"]': cancelBtn,
        })[sel] || null,
      };
    },
  };
  const modal = createModalController(body, mockDoc);
  const prom = modal.promptNewEntity({ categories: s.categories, defaultCatId: 'cat_char', state: s, canSave: true });
  relSection.emit('click', { target: addRelBtn });
  assert.ok(relList.innerHTML.includes('角色B（父亲 · 本方：儿子）'), `unexpected modal pill html: ${relList.innerHTML}`);
  assert.ok(!relList.innerHTML.includes('角色B（儿子）'));
  cancelBtn.emit('click');
  await prom;
});

await test('12. v4.3.2: secret self-knowledge default & edit, relation edit in archive/graph, and no redundant player picker option', async () => {
  const mkNode = (attrs = {}, val = '', checked = false) => {
    const ls = new Map();
    return {
      nodeType: 1,
      value: val,
      checked,
      innerHTML: '',
      textContent: '',
      style: { display: '' },
      focus() {},
      getAttribute: (k) => (k in attrs ? String(attrs[k]) : null),
      addEventListener(ev, cb) { ls.set(ev, [...(ls.get(ev) || []), cb]); },
      emit(ev, payload = {}) { for (const cb of ls.get(ev) || []) cb({ target: this, preventDefault() {}, stopPropagation() {}, ...payload }); },
      closest(sel) {
        const m = /^\[([a-z0-9-]+)(?:="([^"]*)")?\]$/i.exec(sel);
        if (!m || !(m[1] in attrs)) return null;
        return m[2] === undefined || String(attrs[m[1]]) === m[2] ? this : null;
      },
    };
  };
  const mkModal = (fieldMap, multiMap = {}) => {
    let lastHtml = '';
    const body = { children: [], appendChild(c) { c.parentNode = body; body.children.push(c); return c; }, removeChild(c) { body.children = body.children.filter((x) => x !== c); } };
    const mockDoc = {
      body,
      createElement() {
        const ls = new Map();
        return {
          className: '',
          parentNode: null,
          set innerHTML(v) { lastHtml = String(v); },
          get innerHTML() { return lastHtml; },
          addEventListener(ev, cb) { ls.set(ev, [...(ls.get(ev) || []), cb]); },
          querySelector: (sel) => fieldMap[sel] || null,
          querySelectorAll: (sel) => multiMap[sel] || [],
        };
      },
    };
    return { modal: createModalController(body, mockDoc), getHtml: () => lastHtml };
  };

  // 1) runtime setup with A, B, Faction, Item, secret, and asymmetric relation (A is B's 儿子)
  const rtEnv = makeMockHostEnv(720);
  const chat_metadata = { [KEYS.CHAT_STATE]: JSON.stringify(createEmptyState()) };
  const fakeST = {
    getContext: () => ({
      chatMetadata: chat_metadata,
      chat: [{ is_user: true, mes: '开始测试', swipe_id: 0 }],
      chatId: 'v432_chat',
      getCurrentChatId: () => 'v432_chat',
      event_types: {},
      extension_prompt_types: { NONE: -1, IN_PROMPT: 0, IN_CHAT: 1, BEFORE_PROMPT: 2 },
      eventSource: { on() {}, removeListener() {} },
      accountStorage: { getItem: () => null, setItem() {} },
      setExtensionPrompt() {},
      saveMetadata() {},
      saveSettingsDebounced() {},
    }),
  };
  const rt = createWorldBaseV4Runtime({ getST: () => fakeST, win: rtEnv.win, doc: rtEnv.doc });
  rt.activate();
  const entA = rt.actions.createEntityManual({ name: '角色A', catId: 'cat_char', summary: '主角' });
  const entB = rt.actions.createEntityManual({ name: '角色B', catId: 'cat_char', summary: '长辈' });
  const facX = rt.actions.createEntityManual({ name: '青冥宗', catId: 'cat_faction', summary: '大派' });
  const itemY = rt.actions.createEntityManual({ name: '古玉', catId: 'cat_item', summary: '信物' });
  rt.actions.addEntitySecret(entA.id, '其实不是亲生的', []);
  rt.actions.addRelationManual({ fromId: entA.id, toId: entB.id, labelAB: '儿子', labelBA: '父亲', group: '亲属', visibility: 'public' });

  let s = rt.getState();
  const origSecId = s.entities[entA.id].canon.secrets[0].id;
  const relId = Object.keys(s.relations)[0];

  // 2) collectSecretBoundaries strictly respects self-unaware secret
  const allocA = { selectedEntities: { L2: [s.entities[entA.id]], L1: [] }, selectedEvents: [], selectedThreads: [] };
  const linesUnaware = collectSecretBoundaries(s, allocA, [entA.id, entB.id]);
  assert.ok(linesUnaware.some((l) => l.includes('角色A、角色B不知情') || l.includes('角色A不知情')), `expected self-unaware line, got: ${linesUnaware.join(' | ')}`);

  // Update secret to be known by A (via updateEntitySecret) -> preserves id, removes 角色A from 不知情
  rt.actions.updateEntitySecret(entA.id, 0, '其实是前朝遗孤', [entA.id]);
  s = rt.getState();
  assert.equal(s.entities[entA.id].canon.secrets[0].id, origSecId, 'updateEntitySecret must preserve secret id');
  assert.equal(s.entities[entA.id].canon.secrets[0].text, '其实是前朝遗孤');
  assert.deepEqual(s.entities[entA.id].canon.secrets[0].knownBy, [entA.id]);
  const allocAAware = { selectedEntities: { L2: [s.entities[entA.id]], L1: [] }, selectedEvents: [], selectedThreads: [] };
  const linesAware = collectSecretBoundaries(s, allocAAware, [entA.id, entB.id]);
  assert.ok(linesAware.some((l) => l.includes('[仅知情: 角色A]') && l.includes('（角色B不知情）') && !l.includes('角色A不知情')), `expected A aware & B unaware, got: ${linesAware.join(' | ')}`);

  // 3) promptSecret add mode on character A: self pre-checked, labeled 角色A（本人）, no 玩家本人 checkbox, shows self-unaware hint
  const addSecCancel = mkNode({ 'data-wb4-modal': 'cancel' });
  const addSecH = mkModal({
    '[data-wb4-sec-form]': mkNode(),
    '[data-wb4-sec="text"]': mkNode(),
    '[data-wb4-sec="extra"]': mkNode(),
    '[data-wb4-sec-err]': mkNode(),
    '[data-wb4-modal="ok"]': mkNode({ 'data-wb4-modal': 'ok' }),
    '[data-wb4-modal="cancel"]': addSecCancel,
  });
  const addSecProm = addSecH.modal.promptSecret({ state: s, ownerEntityId: entA.id });
  const addSecHtml = addSecH.getHtml();
  assert.ok(addSecHtml.includes(`data-wb4-sec-know="${entA.id}" checked`), 'add secret on character must pre-check self');
  assert.ok(addSecHtml.includes('角色A（本人）'), 'add secret must label self with（本人）');
  assert.ok(addSecHtml.includes('取消勾选表示连本人也不知情'), 'add secret must explain self-unaware behavior');
  assert.ok(!addSecHtml.includes('玩家本人'), 'promptSecret must NOT render synthetic 玩家本人 checkbox');
  addSecCancel.emit('click');
  await addSecProm;

  // 4) promptSecret edit mode + arch:edit_secret action
  let archEditSecArgs = null;
  const esCancel = mkNode({ 'data-wb4-modal': 'cancel' });
  const esH = mkModal({
    '[data-wb4-sec-form]': mkNode(),
    '[data-wb4-sec="text"]': mkNode(),
    '[data-wb4-sec="extra"]': mkNode(),
    '[data-wb4-sec-err]': mkNode(),
    '[data-wb4-modal="ok"]': mkNode({ 'data-wb4-modal': 'ok' }),
    '[data-wb4-modal="cancel"]': esCancel,
  });
  const esProm = esH.modal.promptSecret({ state: s, ownerEntityId: entA.id, initial: s.entities[entA.id].canon.secrets[0] });
  assert.ok(esH.getHtml().includes('编辑隐秘设定'));
  assert.ok(esH.getHtml().includes('其实是前朝遗孤'));
  assert.ok(esH.getHtml().includes(`data-wb4-sec-know="${entA.id}" checked`));
  esCancel.emit('click');
  await esProm;

  await archiveView.handleAction('arch:edit_secret', {
    getAttribute: (k) => (k === 'data-id' ? entA.id : (k === 'data-idx' ? '0' : null)),
  }, {
    state: s,
    uiState: {},
    modal: {
      promptSecret: async () => ({ text: '已修改秘密', knownBy: [entA.id, entB.id] }),
      toast() {},
    },
    actions: {
      updateEntitySecret(id, idx, text, knownBy) {
        archEditSecArgs = { id, idx, text, knownBy };
        rt.actions.updateEntitySecret(id, idx, text, knownBy);
      },
    },
  });
  assert.deepEqual(archEditSecArgs, { id: entA.id, idx: 0, text: '已修改秘密', knownBy: [entA.id, entB.id] });
  assert.equal(rt.getState().entities[entA.id].canon.secrets[0].id, origSecId);

  // 5) promptEditRelation perspective from BOTH entA (isFrom=true) and entB (isFrom=false), plus secret toggle
  const erSelfInpA = mkNode({}, '养子');
  const erOtherInpA = mkNode({}, '养父');
  const erGrpA = mkNode({}, '亲属');
  const erNoteA = mkNode({}, '幼年收养');
  const erSecA = mkNode({}, '', false);
  const erWrapA = mkNode();
  erWrapA.style.display = 'none';
  const erOkA = mkNode({ 'data-wb4-modal': 'ok' });
  const erHA = mkModal({
    '[data-wb4-er-form]': mkNode(),
    '[data-wb4-er="selfRole"]': erSelfInpA,
    '[data-wb4-er="otherRole"]': erOtherInpA,
    '[data-wb4-er="group"]': erGrpA,
    '[data-wb4-er="note"]': erNoteA,
    '[data-wb4-er="secret"]': erSecA,
    '[data-wb4-er-known-wrap]': erWrapA,
    '[data-wb4-er="knownByExtra"]': mkNode({}, ''),
    '[data-wb4-er-err]': mkNode(),
    '[data-wb4-modal="ok"]': erOkA,
    '[data-wb4-modal="cancel"]': mkNode({ 'data-wb4-modal': 'cancel' }),
  }, {
    '[data-wb4-er-know]': [mkNode({ 'data-wb4-er-know': entA.id }, '', true)],
  });
  const erPromA = erHA.modal.promptEditRelation({ state: s, relation: s.relations[relId], selfId: entA.id });
  assert.ok(erHA.getHtml().includes('角色A 是 角色B 的') && erHA.getHtml().includes('角色B 是 角色A 的'));
  erSecA.checked = true;
  erSecA.emit('change');
  assert.equal(erWrapA.style.display, '', 'toggling secret checkbox must show relation knownBy picker');
  erOkA.emit('click');
  assert.deepEqual(await erPromA, {
    labelAB: '养子',
    labelBA: '养父',
    group: '亲属',
    note: '幼年收养',
    visibility: 'secret',
    knownBy: [entA.id],
  });

  // From entB perspective (isFrom = false): selfRole = B's role (labelBA), otherRole = A's role (labelAB)
  const erSelfInpB = mkNode({}, '师父');
  const erOtherInpB = mkNode({}, '徒弟');
  const erOkB = mkNode({ 'data-wb4-modal': 'ok' });
  const erHB = mkModal({
    '[data-wb4-er-form]': mkNode(),
    '[data-wb4-er="selfRole"]': erSelfInpB,
    '[data-wb4-er="otherRole"]': erOtherInpB,
    '[data-wb4-er="group"]': mkNode({}, '组织'),
    '[data-wb4-er="note"]': mkNode({}, ''),
    '[data-wb4-er="secret"]': mkNode({}, '', false),
    '[data-wb4-er-known-wrap]': mkNode(),
    '[data-wb4-er="knownByExtra"]': mkNode({}, ''),
    '[data-wb4-er-err]': mkNode(),
    '[data-wb4-modal="ok"]': erOkB,
    '[data-wb4-modal="cancel"]': mkNode({ 'data-wb4-modal': 'cancel' }),
  });
  const erPromB = erHB.modal.promptEditRelation({ state: s, relation: s.relations[relId], selfId: entB.id });
  assert.ok(erHB.getHtml().includes('角色B 是 角色A 的') && erHB.getHtml().includes('角色A 是 角色B 的'));
  assert.ok(erHB.getHtml().includes('value="父亲"') && erHB.getHtml().includes('value="儿子"'));
  erOkB.emit('click');
  const resB = await erPromB;
  assert.equal(resB.labelAB, '徒弟', 'from entB perspective, otherRole maps back to canonical labelAB');
  assert.equal(resB.labelBA, '师父', 'from entB perspective, selfRole maps back to canonical labelBA');

  // 6) arch:edit_rel and graph:edit_rel wire to actions.updateRelationManual
  let archPatch = null;
  await archiveView.handleAction('arch:edit_rel', {
    getAttribute: (k) => (k === 'data-id' ? relId : (k === 'data-self' ? entA.id : null)),
  }, {
    state: s,
    uiState: {},
    modal: {
      promptEditRelation: async () => resB,
      toast() {},
    },
    actions: {
      updateRelationManual(id, patch) {
        archPatch = { id, patch };
        rt.actions.updateRelationManual(id, patch);
      },
    },
  });
  assert.equal(archPatch.id, relId);
  assert.equal(rt.getState().relations[relId].labelAB, '徒弟');
  assert.equal(rt.getState().relations[relId].labelBA, '师父');

  let graphPatch = null;
  await graphView.handleAction('graph:edit_rel', {
    getAttribute: (k) => (k === 'data-id' ? relId : (k === 'data-self' ? entB.id : null)),
  }, {
    state: rt.getState(),
    uiState: {},
    modal: {
      promptEditRelation: async () => ({ labelAB: '弟子', labelBA: '恩师', group: '组织', note: '闭关收徒', visibility: 'public', knownBy: [] }),
      toast() {},
    },
    actions: {
      updateRelationManual(id, patch) {
        graphPatch = { id, patch };
        rt.actions.updateRelationManual(id, patch);
      },
    },
  });
  assert.equal(graphPatch.id, relId);
  assert.equal(rt.getState().relations[relId].labelAB, '弟子');
  assert.equal(rt.getState().relations[relId].labelBA, '恩师');

  // 7) No redundant 玩家本人（我） picker options in archive.js, graph.js, or modal.js
  s = rt.getState();
  for (const id of [entA.id, facX.id, itemY.id]) {
    const html = archiveView.render({ state: s, opsLog: { audit: [] }, uiState: { archiveSelectedId: id } });
    assert.ok(!html.includes('玩家本人（我）'), `archive picker for ${id} must omit 玩家本人（我）`);
    assert.ok(!html.includes('data-arch-know="__USER__"'), `archive secret knownBy for ${id} must omit synthetic __USER__ checkbox`);
  }
  const archA = archiveView.render({ state: s, opsLog: { audit: [] }, uiState: { archiveSelectedId: entA.id } });
  assert.ok(archA.includes('arch:edit_rel') && archA.includes('arch:edit_secret'));
  assert.ok(archA.includes('若本人未勾选，表示连本人也不知情'));
  assert.ok(archA.includes('角色A（本人）'));
  for (const mode of ['character', 'faction', 'item']) {
    const gHtml = graphView.render({ state: s, uiState: { graphMode: mode, graphFilter: 'all', graphSelectedId: entA.id } });
    assert.ok(!gHtml.includes('玩家本人（我）'), `graph mode ${mode} must omit 玩家本人（我）`);
    assert.ok(!gHtml.includes('角色 / 玩家或势力'));
  }
  const gCharA = graphView.render({ state: s, uiState: { graphMode: 'character', graphFilter: 'all', graphSelectedId: entA.id } });
  assert.ok(gCharA.includes('graph:edit_rel'));

  const neCancel = mkNode({ 'data-wb4-modal': 'cancel' });
  const neRelSec = mkNode({ 'data-wb4-ne-rel-section': '' });
  neRelSec.querySelector = () => null;
  const neH = mkModal({
    '[data-wb4-ne="name"]': mkNode(),
    '[data-wb4-ne="catId"]': mkNode({}, 'cat_char'),
    '[data-wb4-ne="summary"]': mkNode(),
    '[data-wb4-ne-rel-section]': neRelSec,
    '[data-wb4-ne-err]': mkNode(),
    '[data-wb4-ne-form]': mkNode(),
    '[data-wb4-modal="ok"]': mkNode({ 'data-wb4-modal': 'ok' }),
    '[data-wb4-modal="cancel"]': neCancel,
  });
  const neProm = neH.modal.promptNewEntity({ categories: s.categories, defaultCatId: 'cat_char', state: s, canSave: true });
  assert.ok(!neRelSec.innerHTML.includes('玩家本人（我）'), 'promptNewEntity must omit 玩家本人（我）');
  neCancel.emit('click');
  await neProm;

  rt.teardown();
});

await test('13. v4.3.2: archive scroll-key preservation, unsaved draft auto-save, vis_toggle self default & promptEditRelation polish', async () => {
  const s = createEmptyState();
  const entA = createEntity({ id: 'ent_a', catId: 'cat_char', name: '角色A', summary: '旧简介' });
  const entB = createEntity({ id: 'ent_b', catId: 'cat_char', name: '角色B', summary: '伙伴' });
  const facX = createEntity({ id: 'ent_fac', catId: 'cat_faction', name: '青云宗', summary: '宗门' });
  s.entities = { ent_a: entA, ent_b: entB, ent_fac: facX };

  // 1) archive.js 与 templates.js 输出 data-wb4-scroll-key
  const archHtml = archiveView.render({ state: s, opsLog: { audit: [] }, uiState: { archiveCatId: 'cat_char', archiveSelectedId: 'ent_a' } });
  assert.ok(archHtml.includes('data-wb4-scroll-key="arch-cat-rail"'), 'archive cat rail must carry scroll key');
  assert.ok(archHtml.includes('data-wb4-scroll-key="arch-entity-list:cat_char"'), 'archive entity list must carry category-scoped scroll key');
  const tplHtml = templatesView.render({ state: s, hasGlobalStorage: true, templateLib: { v: 4, defaultId: '', list: [] }, itemSnippetLib: { v: 4, list: [] }, uiState: { tplPickerOpen: true, tplPickerKind: 'full', tplPickerName: '', tplPickerChecked: [] } });
  assert.ok(tplHtml.includes('data-wb4-scroll-key="tpl-pick-list"'), 'template picker list must carry scroll key');

  // 2) shell.js rerender 在同页刷新时保留并恢复横向/纵向滚动位置，切页后重置
  const env = makeMockHostEnv(640);
  const rafQueue = [];
  env.win.requestAnimationFrame = (cb) => { rafQueue.push(cb); return rafQueue.length; };
  const makeScrollNode = (key, left = 0, top = 0) => ({
    scrollLeft: left,
    scrollTop: top,
    isConnected: true,
    getAttribute: (k) => (k === 'data-wb4-scroll-key' ? key : null),
  });
  let currentRail = makeScrollNode('arch-cat-rail', 0, 0);
  let mainNode = null;
  const origCreate = env.doc.createElement.bind(env.doc);
  env.doc.createElement = (tag) => {
    const el = origCreate(tag);
    const origSetClass = Object.getOwnPropertyDescriptor(el, 'className').set;
    Object.defineProperty(el, 'className', {
      get() { return el._cls || ''; },
      set(v) {
        el._cls = v;
        origSetClass.call(el, v);
        if (String(v || '').includes('wb4-main')) {
          mainNode = el;
          let _html = '';
          Object.defineProperty(el, 'innerHTML', {
            get() { return _html; },
            set(h) {
              _html = String(h || '');
              if (_html.includes('data-wb4-scroll-key="arch-cat-rail"')) {
                // 模拟 innerHTML 重建 DOM 后滚动条归零
                currentRail = makeScrollNode('arch-cat-rail', 0, 0);
              } else {
                currentRail = null;
              }
            },
          });
          el.querySelectorAll = (sel) => (sel === '[data-wb4-scroll-key]' && currentRail ? [currentRail] : []);
        }
      },
    });
    return el;
  };
  const shell = createWorkbenchShell({
    doc: env.doc,
    win: env.win,
    getContextData: () => ({
      state: s, opsLog: { v: 4, patchOrder: [], patches: {}, audit: [] }, trash: { v: 4, items: [], snapshots: [] },
      subApiConfig: createDefaultSubApiConfig(), uiPrefs: createDefaultUiPrefs(), stProfiles: [],
      templateLib: { v: 4, defaultId: '', list: [] }, itemSnippetLib: { v: 4, list: [] },
      hasGlobalStorage: true, chatMessages: [], scheduleResult: null, directorActive: false, syncing: false,
    }),
    actions: {},
  });
  shell.open('archive');
  assert.ok(mainNode && currentRail, 'shell must mount archive main and cat rail');
  currentRail.scrollLeft = 180;
  currentRail.scrollTop = 95;
  mainNode.scrollTop = 220;
  shell.rerender();
  assert.equal(currentRail.scrollLeft, 180, 'cat rail scrollLeft must survive same-tab rerender');
  assert.equal(currentRail.scrollTop, 95, 'cat rail scrollTop must survive same-tab rerender');
  assert.equal(mainNode.scrollTop, 220, 'main scrollTop must survive same-tab rerender');
  // 模拟同步布局阶段浏览器将 scrollLeft 重置为 0，验证 rAF reapply
  currentRail.scrollLeft = 0;
  for (const fn of rafQueue) fn();
  assert.equal(currentRail.scrollLeft, 180, 'rAF reapply must restore zeroed rail scrollLeft');
  // 切到其他页时 mainEl.scrollTop 必须重置为 0
  shell.open('settings');
  assert.equal(mainNode.scrollTop, 0, 'switching tab must reset main scrollTop to 0');
  shell.teardown();

  // 3) archive.js 未点保存直接添加关系/秘密时自动保存基础设定；未改动时不触发多余保存
  const rtEnv = makeMockHostEnv(720);
  const chat_metadata = { [KEYS.CHAT_STATE]: JSON.stringify(s) };
  const fakeST = {
    getContext: () => ({
      chatMetadata: chat_metadata,
      chat: [{ is_user: true, mes: '测试', swipe_id: 0 }],
      chatId: 'v432_draft',
      getCurrentChatId: () => 'v432_draft',
      event_types: {},
      extension_prompt_types: { NONE: -1, IN_PROMPT: 0, IN_CHAT: 1, BEFORE_PROMPT: 2 },
      eventSource: { on() {}, removeListener() {} },
      accountStorage: { getItem: () => null, setItem() {} },
      setExtensionPrompt() {},
      saveMetadata() {},
      saveSettingsDebounced() {},
    }),
  };
  const rt = createWorldBaseV4Runtime({ getST: () => fakeST, win: rtEnv.win, doc: rtEnv.doc });
  rt.activate();

  const makeMockEditorPanel = (summaryVal, relTargetVal = 'ent_b') => {
    const form = {
      getAttribute: (k) => (k === 'data-arch-editor' ? 'ent_a' : null),
      querySelector: (sel) => ({
        '[data-arch="name"]': { value: '角色A' },
        '[data-arch="catId"]': { value: 'cat_char' },
        '[data-arch="summary"]': { value: summaryVal },
      })[sel] || null,
      querySelectorAll: () => [],
    };
    const relBox = {
      getAttribute: () => '社会',
      querySelector: (sel) => ({
        '[data-arch-rel="target"]': { value: relTargetVal },
        '[data-arch-rel="ab"]': { value: '朋友' },
        '[data-arch-rel="ba"]': { value: '朋友' },
        '[data-arch-rel="secret"]': { checked: false },
      })[sel] || null,
    };
    return {
      querySelector: (sel) => {
        if (sel === '[data-arch-editor="ent_a"]' || sel === '[data-arch-editor]') return form;
        if (sel === '[data-arch-rel-box]') return relBox;
        return null;
      },
    };
  };

  // 3a) 未修改时添加关系 -> 不得触发 saveEntityManual
  let saveCalls = [];
  const callOrder = [];
  await archiveView.handleAction('arch:add_rel', { getAttribute: (k) => (k === 'data-id' ? 'ent_a' : null) }, {
    state: rt.getState(),
    uiState: {},
    panelEl: makeMockEditorPanel('旧简介'),
    modal: { toast() {} },
    actions: {
      saveEntityManual(id, patch) { saveCalls.push({ id, patch }); callOrder.push('save'); rt.actions.saveEntityManual(id, patch); },
      addRelationManual(rel) { callOrder.push('rel'); rt.actions.addRelationManual(rel); },
    },
  });
  assert.equal(saveCalls.length, 0, 'clean editor must NOT trigger redundant saveEntityManual');
  assert.deepEqual(callOrder, ['rel']);

  // 3b) 修改了基础设定但未点保存 -> 先调用 saveEntityManual 再添加关系，保留新简介
  saveCalls = [];
  callOrder.length = 0;
  let toastMsg = '';
  await archiveView.handleAction('arch:add_rel', { getAttribute: (k) => (k === 'data-id' ? 'ent_a' : null) }, {
    state: rt.getState(),
    uiState: {},
    panelEl: makeMockEditorPanel('刚刚写的新基础设定'),
    modal: { toast(m) { toastMsg = m; } },
    actions: {
      saveEntityManual(id, patch) { saveCalls.push({ id, patch }); callOrder.push('save'); rt.actions.saveEntityManual(id, patch); },
      addRelationManual(rel) { callOrder.push('rel'); rt.actions.addRelationManual(rel); },
    },
  });
  assert.deepEqual(callOrder, ['save', 'rel'], 'dirty editor must auto-save BEFORE addRelationManual');
  assert.equal(rt.getState().entities.ent_a.canon.summary, '刚刚写的新基础设定');
  assert.ok(toastMsg.includes('自动保存'));
  const reRendered = archiveView.render({ state: rt.getState(), opsLog: { audit: [] }, uiState: { archiveSelectedId: 'ent_a' } });
  assert.ok(reRendered.includes('刚刚写的新基础设定'));

  // 3c) 再次修改基础设定后未点保存就添加秘密 -> 同样自动保存
  callOrder.length = 0;
  await archiveView.handleAction('arch:add_secret', { getAttribute: (k) => (k === 'data-id' ? 'ent_a' : null) }, {
    state: rt.getState(),
    uiState: {},
    panelEl: makeMockEditorPanel('补充后的基础设定'),
    modal: { promptSecret: async () => ({ text: '身世秘密', knownBy: ['ent_a'] }), toast() {} },
    actions: {
      saveEntityManual(id, patch) { callOrder.push('save'); rt.actions.saveEntityManual(id, patch); },
      addEntitySecret(id, text, kb) { callOrder.push('secret'); rt.actions.addEntitySecret(id, text, kb); },
    },
  });
  assert.deepEqual(callOrder, ['save', 'secret'], 'dirty editor must auto-save BEFORE addEntitySecret');
  assert.equal(rt.getState().entities.ent_a.canon.summary, '补充后的基础设定');

  // 4) arch:vis_toggle 切换为 secret 且无勾选时，默认勾选本人
  const selfChk = { checked: false, getAttribute: (k) => (k === 'data-arch-know' ? 'ent_a' : null) };
  const otherChk = { checked: false, getAttribute: (k) => (k === 'data-arch-know' ? 'ent_b' : null) };
  const knowWrap = { style: { display: 'none' }, querySelectorAll: () => [selfChk, otherChk] };
  const visEditor = { getAttribute: (k) => (k === 'data-arch-editor' ? 'ent_a' : null), querySelector: () => knowWrap };
  await archiveView.handleAction('arch:vis_toggle', { value: 'secret' }, {
    state: rt.getState(), uiState: {}, actions: {}, modal: {},
    panelEl: { querySelector: () => visEditor },
  });
  assert.equal(knowWrap.style.display, '');
  assert.equal(selfChk.checked, true, 'switching visibility to secret with no知情者 checked must auto-check self');
  assert.equal(otherChk.checked, false);

  // 5) promptEditRelation 保留自定义分组 & 势力视角下反转 FACTION_REL_PRESETS 方向
  const facRel = createRelation({ id: 'r_fac', fromId: 'ent_a', toId: 'ent_fac', labelAB: '弟子', labelBA: '所属宗门', group: '师门' });
  const erSelf = { value: '', focus() {}, addEventListener() {} };
  const erOther = { value: '', focus() {}, addEventListener() {} };
  const erGrp = { value: '师门' };
  const erErr = { textContent: '', style: { display: 'none' } };
  const erCancel = { nodeType: 1, getAttribute: (k) => (k === 'data-wb4-modal' ? 'cancel' : null), addEventListener() {}, closest: (sel) => (sel === '[data-wb4-modal]' ? erCancel : null) };
  let erHtml = '';
  let bdClick = null;
  const erBody = { children: [], appendChild(c) { c.parentNode = erBody; erBody.children.push(c); return c; }, removeChild(c) { erBody.children = erBody.children.filter((x) => x !== c); } };
  const erDoc = {
    body: erBody,
    createElement() {
      return {
        className: '',
        parentNode: null,
        set innerHTML(v) { erHtml = String(v); },
        get innerHTML() { return erHtml; },
        addEventListener(ev, cb) { if (ev === 'click') bdClick = cb; },
        querySelector: (sel) => ({
          '[data-wb4-er="selfRole"]': erSelf,
          '[data-wb4-er="otherRole"]': erOther,
          '[data-wb4-er="group"]': erGrp,
          '[data-wb4-er-err]': erErr,
          '[data-wb4-modal="cancel"]': erCancel,
        })[sel] || null,
      };
    },
  };
  const erModal = createModalController(erBody, erDoc);
  const erProm = erModal.promptEditRelation({ state: { ...s, relations: { r_fac: facRel } }, relation: facRel, selfId: 'ent_fac' });
  assert.ok(erHtml.includes('<option value="师门" selected>师门</option>'), 'custom relation.group must be preserved in select');
  // 点击第一个预设（成员）：势力作为 anchor 时，selfRole 应为「所属势力」，otherRole 应为「成员」
  const presetBtn = { nodeType: 1, getAttribute: (k) => (k === 'data-wb4-er-preset' ? '0' : null), closest: (sel) => (sel === '[data-wb4-er-preset]' ? presetBtn : null) };
  bdClick({ target: presetBtn, preventDefault() {}, stopPropagation() {} });
  assert.equal(erSelf.value, '所属势力', 'faction anchor preset must swap ab/ba so selfRole is 所属势力');
  assert.equal(erOther.value, '成员', 'faction anchor preset must swap ab/ba so otherRole is 成员');
  bdClick({ target: erCancel, preventDefault() {}, stopPropagation() {} });
  await erProm;

  rt.teardown();
});

await test('14. v4.3.6: pending AI_QUESTION UI renders 回答并入库 / 让 AI 帮我定 / 记为待解伏笔 / 先不管, converts to mystery thread, and commits AI proposal while closing pending item', async () => {
  const s = createEmptyState();
  s.entities.ent_yaoxi = createEntity({ id: 'ent_yaoxi', catId: 'cat_char', name: '姚曦', summary: '公司高管，工作繁忙。' });
  const q1 = createPendingChange({
    id: 'pend_q_aunt',
    floorKey: 'fk_4',
    floorIndex: 4,
    riskReason: 'AI_QUESTION',
    op: null,
    targetId: null,
    targetName: 'ent_yaoxi',
    note: '正文提及姚曦“晚饭你叫外卖或者去阿姨那儿吃”，此处“阿姨”是指家中保姆/亲属还是另有其人？',
  });
  s.pendingQueue = [q1];

  const revHtml = reviewView.render({
    state: s,
    opsLog: { v: 4, patches: {}, patchOrder: [] },
    trash: { snapshots: [] },
    uiState: { reviewSubTab: 'pending' },
  });
  for (const label of ['姚曦', '回答并入库', '让 AI 帮我定', '记为待解伏笔', '先不管']) {
    assert.ok(revHtml.includes(label), `review UI missing "${label}" for AI_QUESTION`);
  }
  assert.ok(!revHtml.includes('ent_yaoxi'), 'review UI must NOT leak raw ent_yaoxi ID');
  assert.ok(!revHtml.includes('全部采纳'), 'review UI must hide 全部采纳 when no op items exist');

  const dashHtml = dashboardView.render({
    state: s,
    opsLog: { v: 4, patches: {}, patchOrder: [] },
    directorActive: false,
    unsyncedCount: 0,
    uiState: {},
  });
  assert.ok(dashHtml.includes('去处理') && dashHtml.includes('先不管'), 'dashboard must show 去处理 / 先不管 for AI_QUESTION');
  assert.ok(!dashHtml.includes('ent_yaoxi'), 'dashboard must NOT leak raw ent_yaoxi ID');

  // 端到端运行时：AI 帮我定 → 采纳关闭；记为待解伏笔 → 转成 mystery 线索
  const rtEnv = makeMockHostEnv(720);
  const q2 = createPendingChange({
    id: 'pend_q_mystery',
    floorKey: 'fk_6',
    floorIndex: 6,
    riskReason: 'AI_QUESTION',
    op: null,
    targetId: null,
    targetName: '姚曦',
    note: '正文提及一只未署名的旧怀表来源不明，是否是旧物？',
  });
  const initState = { ...s, pendingQueue: [q1, q2] };
  const chat_metadata = { [KEYS.CHAT_STATE]: JSON.stringify(initState) };
  let rawCalls = 0;
  let fetchCalls14 = 0;
  const fakeST = {
    getContext: () => ({
      chatMetadata: chat_metadata,
      chat: [{ is_user: true, mes: '你晚餐吃什么？', swipe_id: 0 }, { is_user: false, mes: '晚饭你叫外卖或者去阿姨那儿吃。', swipe_id: 0 }],
      chatId: 'v436_q',
      getCurrentChatId: () => 'v436_q',
      isGenerating: () => false,
      async generateRaw() {
        rawCalls += 1;
        return JSON.stringify({
          ops: [
            { op: 'entity_create', cat: '角色', name: '王姨', summary: '姚家请的住家保姆，照顾日常饮食。' },
            { op: 'relation_upsert', from: '王姨', to: '姚曦', labelAB: '住家保姆', labelBA: '雇主', group: '社会' },
          ],
        });
      },
      extensionSettings: {},
      event_types: {},
      extension_prompt_types: { NONE: -1, IN_PROMPT: 0, IN_CHAT: 1, BEFORE_PROMPT: 2 },
      eventSource: { on() {}, removeListener() {} },
      accountStorage: { getItem: () => null, setItem() {} },
      setExtensionPrompt() {},
      saveMetadata() {},
      saveSettingsDebounced() {},
    }),
  };
  const rt = createWorldBaseV4Runtime({
    getST: () => fakeST,
    win: rtEnv.win,
    doc: rtEnv.doc,
    fetchImpl: async () => {
      fetchCalls14 += 1;
      throw new Error('default main_api mode must NOT call fetchImpl');
    },
  });
  rt.activate();

  // 1) 让 AI 帮我定 → 返回预览 → 采纳并关闭 q1
  const propRes = await rt.actions.proposeQuestionResolution('pend_q_aunt', { mode: 'ai_decide' });
  assert.equal(propRes.ok, true);
  assert.equal(rawCalls, 1, 'default main_api question resolution must call generateRaw once');
  assert.equal(fetchCalls14, 0, 'default main_api question resolution must NOT call fetchImpl');
  assert.equal(propRes.previews.length, 2);
  assert.equal(rt.actions.commitQuestionResolution('pend_q_aunt', propRes.ops), true);
  const afterCommit = rt.getState();
  assert.ok(!afterCommit.pendingQueue.some((p) => p.id === 'pend_q_aunt'), 'committed question must be removed from pendingQueue');
  assert.ok(Object.values(afterCommit.entities).some((e) => e.name === '王姨'), 'proposed character 王姨 must be created');

  // 2) 记为待解伏笔 → 移除 q2 并创建 active mystery thread
  assert.equal(rt.actions.convertPendingQuestionToThread('pend_q_mystery'), true);
  const afterThread = rt.getState();
  assert.equal(afterThread.pendingQueue.length, 0, 'converted question must be removed from pendingQueue');
  const mystery = Object.values(afterThread.threads).find((t) => t.kind === 'mystery' && t.status === 'active');
  assert.ok(mystery && mystery.title.includes('姚曦'), 'mystery thread must be created with readable title');
  assert.ok(mystery.relatedEntityIds.includes('ent_yaoxi'), 'mystery thread should link target entity');

  rt.teardown();
});

await test('15. v5.0: compact HUD ball, 8-tab nav, dashboard lastTurnReport & director, settings v5 controls & copy audit', async () => {
  // 15a. HUD: legacy capsules removed, pending badge & truncatedAlert ⚠ on #wb4-hud-ball, hide when showHudBall=false
  const defPrefs = normalizeUiPrefs({});
  assert.equal(defPrefs.floorCapsuleMode, 'off');
  assert.equal(defPrefs.mainApiAutoEdit, true);
  assert.equal(defPrefs.hideWorldEdit, true);

  const bodyChildren = [];
  const legacyCapsules = [
    { parentNode: null, remove() { if (this.parentNode) this.parentNode.removeChild(this); } },
  ];
  const capsuleHost = {
    removeChild(node) {
      const idx = legacyCapsules.indexOf(node);
      if (idx >= 0) legacyCapsules.splice(idx, 1);
      node.parentNode = null;
    },
  };
  legacyCapsules[0].parentNode = capsuleHost;

  const hudDoc = {
    body: {
      appendChild(el) { el.parentNode = hudDoc.body; bodyChildren.push(el); },
      removeChild(el) {
        const i = bodyChildren.indexOf(el);
        if (i >= 0) bodyChildren.splice(i, 1);
        el.parentNode = null;
      },
    },
    createElement() {
      const attrs = new Map();
      return {
        id: '',
        style: {},
        innerHTML: '',
        parentNode: null,
        setAttribute(k, v) { attrs.set(k, String(v)); },
        getAttribute(k) { return attrs.get(k) || ''; },
        addEventListener() {},
        removeEventListener() {},
      };
    },
    querySelectorAll(sel) {
      return sel === '.wb4-capsule' ? [...legacyCapsules] : [];
    },
    addEventListener() {},
    removeEventListener() {},
  };
  let curPrefs = { ...createDefaultUiPrefs(), showHudBall: true };
  const hud = createChatHud({ doc: hudDoc, win: null, getUiPrefs: () => curPrefs });
  hud.syncFloorCapsules([], {}, { pendingCount: 3, truncatedAlert: false });
  assert.equal(legacyCapsules.length, 0, 'legacy .wb4-capsule elements must be removed');
  assert.equal(bodyChildren.length, 1);
  assert.ok(bodyChildren[0].innerHTML.includes('>3<'), 'HUD ball must show pending count badge');
  assert.ok(bodyChildren[0].innerHTML.includes('🌐'));

  hud.syncFloorCapsules([], {}, { pendingCount: 0, truncatedAlert: true });
  assert.ok(bodyChildren[0].innerHTML.includes('⚠') && bodyChildren[0].innerHTML.includes('>!<'), 'HUD ball must show truncation alert icon and ! badge');

  curPrefs = { ...curPrefs, showHudBall: false };
  hud.syncFloorCapsules([], {}, { pendingCount: 2, truncatedAlert: true });
  assert.equal(bodyChildren.length, 0, 'HUD ball must unmount when showHudBall=false');
  hud.teardown();

  // 15b. Dashboard: v5 lastTurnReport summary/truncation, hides empty pending/catchup/xray, integrated director
  const s = createEmptyState();
  s.stateFieldsSchema = [{ key: 'mood', label: '情绪' }];
  s.entities.ent_a = createEntity({
    id: 'ent_a',
    catId: 'cat_char',
    name: '林晚',
    state: { statusText: '警觉', fields: { mood: '紧张' } },
  });
  s.entities.ent_loc = createEntity({ id: 'ent_loc', catId: 'cat_geo', name: '隐秘仓库' });
  s.scene.presentEntityIds = ['ent_a'];
  const dashClean = dashboardView.render({
    state: s,
    opsLog: { v: 4, patchOrder: [], patches: {}, audit: [], lastTurnReport: { floorIndex: 2, appliedCount: 1, pendingCount: 0, blockedCount: 0, truncated: false, summaries: ['更新 角色「林晚」'] } },
    chatMessages: [],
    uiPrefs: createDefaultUiPrefs(),
    uiState: { dashDirectorExpanded: false, directorScope: 'character' },
  });
  assert.ok(dashClean.includes('世界概览与主 API 维护状态'));
  assert.ok(dashClean.includes('data-dash-last-report') && dashClean.includes('更新 角色「林晚」'));
  assert.ok(!dashClean.includes('待确认提醒'), 'dashboard must hide empty pending card');
  assert.ok(!dashClean.includes('补扫未整理楼层'), 'dashboard must hide retired catchup button');
  assert.ok(!dashClean.includes('调度预览'), 'dashboard must remove xray shortcut');

  const dashTrunc = dashboardView.render({
    state: s,
    opsLog: { v: 4, patchOrder: [], patches: {}, audit: [], lastTurnReport: { floorIndex: 3, truncated: true, appliedCount: 0, pendingCount: 0, blockedCount: 0, summaries: [] } },
    chatMessages: [],
    uiPrefs: createDefaultUiPrefs(),
    uiState: {},
  });
  assert.ok(dashTrunc.includes('疑似被截断'));

  const dashDirExp = dashboardView.render({
    state: s,
    opsLog: { v: 4, patchOrder: [], patches: {}, audit: [] },
    chatMessages: [],
    uiPrefs: createDefaultUiPrefs(),
    uiState: { dashDirectorExpanded: true, directorScope: 'character' },
  });
  assert.ok(dashDirExp.includes('必出场') && dashDirExp.includes('暂离'));
  assert.ok(!dashDirExp.includes('详细提醒') && !dashDirExp.includes('本轮不带入'), 'simplified director must hide pinNext/muteNext buttons');
  assert.ok(!dashDirExp.includes('隐秘仓库'), 'director must exclude locations');

  // 15c. Settings: v5 controls present, retired controls absent, save preserves hidden/collapsed values
  const cfg = createDefaultSubApiConfig();
  cfg.workshopMode = 'main_api';
  cfg.primary.maxTokens = 12000;
  cfg.wrapperPreset = { ...cfg.wrapperPreset, sourceMode: 'st_main_live', triggerMode: 'on_refusal', prefill: '```json\n{' };
  const setMain = settingsView.render({
    subApiConfig: cfg,
    uiPrefs: createDefaultUiPrefs(),
    stProfiles: [],
    state: s,
    uiState: { settingsAdvOpen: false },
  });
  assert.ok(setMain.includes('data-set="ui.mainApiAutoEdit"'));
  assert.ok(setMain.includes('data-set="ui.hideWorldEdit"'));
  assert.ok(setMain.includes('data-set="ui.showHudBall"'));
  assert.ok(setMain.includes('data-set="workshopMode"'));
  assert.ok(setMain.includes('data-set-adv') && !setMain.includes('data-set-adv open'), 'advanced section starts collapsed');
  for (const retired of ['data-set="cadence"', 'data-set="batchIntervalTurns"', 'data-slot="selector"', 'data-set="ui.floorCapsuleMode"']) {
    assert.ok(!setMain.includes(retired), `retired settings control must NOT appear: ${retired}`);
  }

  let savedSub = null;
  let savedUi = null;
  const mockRoot = {
    querySelector: (sel) => ({
      '[data-set="workshopMode"]': { value: 'sub_api' },
      '[data-set="ui.mainApiAutoEdit"]': { checked: false },
      '[data-set="ui.hideWorldEdit"]': { checked: false },
      '[data-set="ui.showHudBall"]': { checked: true },
    })[sel] || null,
  };
  await settingsView.handleAction('set:save', null, {
    panelEl: { querySelector: (sel) => (sel === '[data-wb4-settings-root]' ? mockRoot : null) },
    subApiConfig: cfg,
    uiPrefs: createDefaultUiPrefs(),
    uiState: {},
    modal: { toast() {} },
    actions: { saveSettings(ns, nu) { savedSub = ns; savedUi = nu; } },
  });
  assert.equal(savedSub.workshopMode, 'sub_api');
  assert.equal(savedSub.primary.maxTokens, 12000, 'collapsed maxTokens must be preserved');
  assert.equal(savedSub.wrapperPreset.sourceMode, 'st_main_live', 'collapsed wp.sourceMode must be preserved');
  assert.equal(savedSub.wrapperPreset.prefill, '```json\n{', 'collapsed wp.prefill must be preserved');
  assert.equal(savedUi.mainApiAutoEdit, false);
  assert.equal(savedUi.hideWorldEdit, false);
  assert.equal(savedUi.showHudBall, true);

  // 15d. Archive: hides pinMode/l0/l1, keeps locked & visibility at top, folds enabled/alwaysOn/aliases/tags
  const archHtml = archiveView.render({
    state: s,
    opsLog: { audit: [{ floorIndex: 1, summaries: ['更新林晚'] }] },
    uiState: { archiveSelectedId: 'ent_a' },
  });
  assert.ok(!archHtml.includes('data-arch="pinMode"'), 'archive must hide pinMode dropdown');
  assert.ok(!archHtml.includes('data-arch="l0"') && !archHtml.includes('data-arch="l1"'), 'archive must hide manual l0/l1 inputs');
  assert.ok(!archHtml.includes('data-wb4-action="nav:templates"'), 'archive must remove duplicate templates button');
  assert.ok(archHtml.includes('高级选项（别名、标签、常驻与停用）'));
  assert.ok(archHtml.includes('data-arch="enabled"') && archHtml.includes('data-arch="alwaysOn"'));
  assert.ok(archHtml.includes('最近变更记录 (1)'));

  // 15e. Chronicle / Workshop / Templates simplification
  const chronHtml = chronicleView.render({ state: s, uiState: {} });
  assert.ok(!chronHtml.includes('尚无归档章节'));
  assert.ok(!chronHtml.includes('归档早期'), 'archive button hidden when < 8 events');
  const wsHtml = workshopView.render({ state: s, subApiConfig: cfg, uiState: {} });
  assert.ok(wsHtml.includes('<summary>开局一键拆解'), 'onboarding card collapses when entities exist');
  assert.ok(wsHtml.includes('data-ws-mode="main_api"'));
  const tplHtml = templatesView.render({
    state: s,
    templateLib: { v: 4, defaultId: '', list: [{ id: 't1', name: '测试', state: s, persona: null, updatedAt: '' }] },
    itemSnippetLib: { v: 4, list: [] },
    hasGlobalStorage: true,
    uiState: {},
  });
  assert.ok(tplHtml.includes('导入导出与自动挂载设置') && tplHtml.includes('<summary>更多操作</summary>'));

  // 15f. xray return button & plain-language audit on simplified rendered views
  const xrayHtml = xrayView.render({ scheduleResult: runSchedulePipeline(s, [], { budgetTokens: 2000 }), uiState: {}, state: s });
  assert.ok(xrayHtml.includes('返回设置') && xrayHtml.includes('data-wb4-action="nav:settings"'));
  const visibleCheck = [dashClean, dashDirExp, setMain, archHtml, chronHtml, wsHtml, tplHtml, xrayHtml].join('\n').replace(/<[^>]+>/g, ' ');
  for (const bad of ['__USER__', '目标实体', 'IN_CHAT d0', 'IN_CHAT d1', '钉选L2', 'Mode B', 'CORE_CANON_REWRITE', 'subapi', 'selector', 'floorKey', 'basisFloor']) {
    assert.ok(!visibleCheck.includes(bad), `v5.0 UI must not leak forbidden copy: ${bad}`);
  }
});

await test('16. v4.4.1: body-mounted toast host, fallback toast, persistent inline errors across all views, stale preview clearing & copy audit', async () => {
  const s = createEmptyState();
  s.entities.ent_a = createEntity({ id: 'ent_a', catId: 'cat_char', name: '林晚' });
  s.pendingQueue.push({
    id: 'pend_q1',
    floorKey: 'fk_q1',
    floorIndex: 1,
    riskReason: 'AI_QUESTION',
    op: null,
    targetId: 'ent_a',
    targetName: '林晚',
    note: '这个角色与主角是什么关系？',
    createdAt: Date.now(),
  });

  // 16a. modal.js mounts .wb4-toast-host on doc.body (not inside panel) and cleans up on teardown
  const bodyChildren = [];
  const panelChildren = [];
  const makeSimpleEl = (tag) => {
    const attrs = new Map();
    const listeners = new Map();
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      className: '',
      textContent: '',
      parentNode: null,
      children: [],
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      addEventListener(ev, cb) { listeners.set(ev, [...(listeners.get(ev) || []), cb]); },
      emit(ev) { for (const cb of listeners.get(ev) || []) cb({ target: el }); },
      appendChild(ch) { ch.parentNode = el; el.children.push(ch); return ch; },
      removeChild(ch) { el.children = el.children.filter((x) => x !== ch); ch.parentNode = null; },
    };
    return el;
  };
  const body = {
    children: bodyChildren,
    appendChild(ch) { ch.parentNode = body; bodyChildren.push(ch); return ch; },
    removeChild(ch) { const i = bodyChildren.indexOf(ch); if (i >= 0) bodyChildren.splice(i, 1); ch.parentNode = null; },
  };
  const fakePanelRoot = {
    getAttribute: (k) => (k === 'data-wb4-theme' ? 'light' : null),
    appendChild(ch) { ch.parentNode = fakePanelRoot; panelChildren.push(ch); return ch; },
  };
  const mockDoc = { body, createElement: (t) => makeSimpleEl(t) };
  const modal = createModalController(fakePanelRoot, mockDoc);
  modal.toast('生成失败：超过输出上限', 'error', 60000);
  assert.equal(panelChildren.length, 0, 'toast host must NOT be mounted inside #wb4-panel');
  assert.equal(bodyChildren.length, 1, 'toast host must be mounted on document.body');
  assert.equal(bodyChildren[0].className, 'wb4-toast-host');
  assert.equal(bodyChildren[0].getAttribute('data-wb4-theme'), 'light', 'toast host must sync panel theme');
  assert.equal(bodyChildren[0].children.length, 1);
  // 点击可提前关闭 toast
  bodyChildren[0].children[0].emit('click');
  assert.equal(bodyChildren[0].children.length, 0, 'clicking toast must dismiss it early');
  modal.teardown();
  assert.equal(bodyChildren.length, 0, 'modal.teardown must remove toast host');

  // 16b. shell.showToast() works even before shell.open() via fallback toast host
  const fbEnv = makeMockHostEnv(1280);
  const fbShell = createWorkbenchShell({
    doc: fbEnv.doc,
    win: fbEnv.win,
    getContextData: () => ({
      state: s, opsLog: { v: 4, patchOrder: [], patches: {}, audit: [] }, trash: { v: 4, items: [], snapshots: [] },
      subApiConfig: createDefaultSubApiConfig(), uiPrefs: createDefaultUiPrefs(), stProfiles: [],
      templateLib: { v: 4, defaultId: '', list: [] }, itemSnippetLib: { v: 4, list: [] },
      hasGlobalStorage: true, chatMessages: [], scheduleResult: null, directorActive: false, syncing: false,
    }),
    actions: { cycleTheme() {} },
  });
  fbShell.showToast('后台整理异常', 'error', 60000);
  const fbToasts = fbEnv.doc.body.children.filter((el) => el && el.className === 'wb4-toast-host');
  assert.equal(fbToasts.length, 1, 'shell.showToast must render fallback toast host before workbench opens');
  assert.equal(fbToasts[0].children.length, 1);
  fbShell.teardown();
  assert.equal(fbEnv.doc.body.children.filter((el) => el && el.className === 'wb4-toast-host').length, 0, 'shell.teardown must clean up fallback toast host');

  // 16c. Workshop: failure clears stale preview, persists inline error, auto-escalation shows notice; onboarding expands on error
  const wsUi = { workshopPreview: { previews: [{ op: { op: 'entity_create', name: '旧提案' } }] }, workshopInstruction: '补 2 名医生' };
  await workshopView.handleAction('ws:run', null, {
    state: s,
    uiState: wsUi,
    panelEl: { querySelector: (sel) => (sel === '[data-ws="instruction"]' ? { value: '补 2 名医生' } : null) },
    modal: { toast() {} },
    rerender() {},
    actions: {
      runWorkshop: async () => ({
        ok: false,
        error: '生成内容超过模型输出上限（已自动扩容至 16384 仍被截断）。请精简本次指令分批生成，或在「设置 → 高级与诊断」中调大最大输出长度。',
      }),
    },
  });
  assert.equal(wsUi.workshopPreview, null, 'stale preview must be cleared on failure');
  assert.ok(wsUi.workshopError.includes('16384'));
  const wsErrHtml = workshopView.render({ state: s, uiState: wsUi });
  assert.ok(wsErrHtml.includes('data-ws-error') && wsErrHtml.includes('已自动扩容至 16384') && wsErrHtml.includes('data-wb4-action="ws:clear_error"'));

  const wsEscUi = { workshopInstruction: '补 1 名医生' };
  await workshopView.handleAction('ws:run', null, {
    state: s,
    uiState: wsEscUi,
    panelEl: { querySelector: (sel) => (sel === '[data-ws="instruction"]' ? { value: '补 1 名医生' } : null) },
    modal: { toast() {} },
    rerender() {},
    actions: {
      runWorkshop: async () => ({
        ok: true,
        previews: [{ op: { op: 'entity_create', cat: '角色', name: '周医生', summary: '外科医生' }, governance: { decision: 'auto' } }],
        rejectedOps: [{ error: '关系端点不存在：A ↔ B' }],
        retriedForMaxTokens: true,
        usedMaxTokens: 8192,
      }),
    },
  });
  const wsNoticeHtml = workshopView.render({ state: s, uiState: wsEscUi });
  assert.ok(wsNoticeHtml.includes('data-ws-notice') && wsNoticeHtml.includes('8192'));
  assert.ok(wsNoticeHtml.includes('关系端点不存在：A ↔ B'), 'rejectedHint should include concrete rejection reasons');

  // onboarding error expands card automatically
  const onbErrHtml = workshopView.render({ state: s, uiState: { onboardingError: '拆解失败：超出上限' } });
  assert.ok(!onbErrHtml.includes('<summary>开局一键拆解') && onbErrHtml.includes('data-onb-error'));

  // 16d. Review AI_QUESTION inline error + Chronicle inline archive error + Dashboard failedFloors + Settings inline slot test result
  const revUi = { reviewSubTab: 'pending' };
  await reviewView.handleAction('review:ai_decide_question', { getAttribute: () => 'pend_q1' }, {
    state: s,
    uiState: revUi,
    panelEl: { querySelector: () => null },
    modal: { toast() {} },
    rerender() {},
    actions: { proposeQuestionResolution: async () => ({ ok: false, error: '生成内容超过模型输出上限' }) },
  });
  const revErrHtml = reviewView.render({ state: s, opsLog: { patchOrder: [], patches: {} }, trash: { snapshots: [] }, uiState: revUi });
  assert.ok(revErrHtml.includes('data-pr-error="pend_q1"') && revErrHtml.includes('生成内容超过模型输出上限'));

  const chronUi = {};
  await chronicleView.handleAction('chron:archive_now', null, {
    state: s,
    uiState: chronUi,
    modal: { toast() {} },
    rerender() {},
    actions: { archiveChronicleNow: async () => ({ ok: false, error: '章节归档超过上限' }) },
  });
  const chronErrHtml = chronicleView.render({ state: s, uiState: chronUi });
  assert.ok(chronErrHtml.includes('data-chron-error') && chronErrHtml.includes('章节归档超过上限'));

  const dashErrHtml = dashboardView.render({
    state: s,
    opsLog: { v: 4, patchOrder: [], patches: {}, audit: [], lastTurnReport: { floorIndex: 4, truncated: true, appliedCount: 0, pendingCount: 0, blockedCount: 0, summaries: [] } },
    chatMessages: [],
    uiPrefs: createDefaultUiPrefs(),
    uiState: {},
  });
  assert.ok(dashErrHtml.includes('data-dash-last-report') && dashErrHtml.includes('疑似被截断'));

  const setUi = {};
  await settingsView.handleAction('set:test_slot', { getAttribute: () => 'primary' }, {
    panelEl: { querySelector: () => null },
    subApiConfig: createDefaultSubApiConfig(),
    uiPrefs: createDefaultUiPrefs(),
    uiState: setUi,
    modal: { toast() {} },
    rerender() {},
    actions: {
      saveSettings() {},
      testSubApiSlot: async () => ({ ok: false, error: '输出达到长度上限（4096）' }),
    },
  });
  const setErrHtml = settingsView.render({
    subApiConfig: createDefaultSubApiConfig(),
    uiPrefs: createDefaultUiPrefs(),
    stProfiles: [],
    state: s,
    uiState: setUi,
  });
  assert.ok(setErrHtml.includes('data-slot-test-result="primary"') && setErrHtml.includes('输出达到长度上限（4096）'));

  // 16e. v4.4.2 settings auto maxTokens renders blank + auto placeholder, clearing saves 0, explicit saves integer
  assert.ok(setErrHtml.includes('最大输出长度（留空自动）'));
  assert.ok(setErrHtml.includes('placeholder="自动（常规 8192 / 推理 16384）"'));
  assert.ok(setErrHtml.includes('data-set="primary.maxTokens" value=""'));
  let savedAutoSub = null;
  await settingsView.handleAction('set:save', null, {
    panelEl: {
      querySelector: (sel) => (sel === '[data-wb4-settings-root]' ? {
        querySelector: (inner) => ({ '[data-set="primary.maxTokens"]': { value: '' } })[inner] || null,
      } : null),
    },
    subApiConfig: { ...createDefaultSubApiConfig(), primary: { ...createDefaultSubApiConfig().primary, maxTokens: 12000 } },
    uiPrefs: createDefaultUiPrefs(),
    uiState: {},
    modal: { toast() {} },
    actions: { saveSettings(ns) { savedAutoSub = ns; } },
  });
  assert.equal(savedAutoSub.primary.maxTokens, 0, 'clearing maxTokens must save 0 (auto)');
  let savedCustomSub = null;
  await settingsView.handleAction('set:save', null, {
    panelEl: {
      querySelector: (sel) => (sel === '[data-wb4-settings-root]' ? {
        querySelector: (inner) => ({ '[data-set="primary.maxTokens"]': { value: '12000' } })[inner] || null,
      } : null),
    },
    subApiConfig: createDefaultSubApiConfig(),
    uiPrefs: createDefaultUiPrefs(),
    uiState: {},
    modal: { toast() {} },
    actions: { saveSettings(ns) { savedCustomSub = ns; } },
  });
  assert.equal(savedCustomSub.primary.maxTokens, 12000);

  // Plain-language jargon audit on all new error banners
  const allNewText = [wsErrHtml, wsNoticeHtml, onbErrHtml, revErrHtml, chronErrHtml, dashErrHtml, setErrHtml].join('\n').replace(/<[^>]+>/g, ' ');
  for (const bad of ['__USER__', '目标实体', 'IN_CHAT d0', 'IN_CHAT d1', '钉选L2', 'Mode B', 'CORE_CANON_REWRITE', 'subapi', 'selector', 'floorKey', 'basisFloor']) {
    assert.ok(!allNewText.includes(bad), `v4.4.1 inline alerts must not leak forbidden copy: ${bad}`);
  }
});

await test('17. v4.4.3: batch AI_QUESTION toolbar, selection toggle, single-call batch resolution, partial commit & inline batch error', async () => {
  const s = createEmptyState();
  s.entities.ent_yaoxi = createEntity({ id: 'ent_yaoxi', catId: 'cat_char', name: '姚曦', summary: '公司高管。' });
  const q1 = createPendingChange({
    id: 'pend_b1',
    floorKey: 'fk_b4',
    floorIndex: 4,
    riskReason: 'AI_QUESTION',
    op: null,
    targetId: null,
    targetName: 'ent_yaoxi',
    note: '保姆称呼具体是谁？',
  });
  const q2 = createPendingChange({
    id: 'pend_b2',
    floorKey: 'fk_b4',
    floorIndex: 4,
    riskReason: 'AI_QUESTION',
    op: null,
    targetId: null,
    targetName: '林场接应司机',
    note: '司机具体归属哪边？',
  });
  const q3 = createPendingChange({
    id: 'pend_b3',
    floorKey: 'fk_b5',
    floorIndex: 5,
    riskReason: 'AI_QUESTION',
    op: null,
    targetId: null,
    targetName: '旧怀表',
    note: '怀表是否属于关键信物？',
  });

  // 1 条提问 -> 不显示合并栏
  const oneHtml = reviewView.render({
    state: { ...s, pendingQueue: [q1] },
    opsLog: { v: 4, patches: {}, patchOrder: [] },
    trash: { snapshots: [] },
    uiState: { reviewSubTab: 'pending' },
  });
  assert.ok(!oneHtml.includes('data-q-batch-bar'), 'single question must NOT show batch bar');
  assert.ok(!oneHtml.includes('wb4-q-pick'), 'single question must NOT show selection checkbox');

  // 3 条提问 -> 显示合并栏与勾选框，且仍不显示「全部采纳」
  const multiState = { ...s, pendingQueue: [q1, q2, q3] };
  const multiUi = { reviewSubTab: 'pending', selectedQuestionIds: [] };
  const multiHtml = reviewView.render({
    state: multiState,
    opsLog: { v: 4, patches: {}, patchOrder: [] },
    trash: { snapshots: [] },
    uiState: multiUi,
  });
  assert.ok(multiHtml.includes('data-q-batch-bar'), '3 questions must show batch toolbar');
  assert.ok(multiHtml.includes('合并让 AI 定 (全部 3 条)'), 'default label should mention all 3 items');
  assert.ok(multiHtml.includes('wb4-q-pick'), 'cards must render selection checkboxes');
  assert.ok(!multiHtml.includes('全部采纳'), 'must still hide 全部采纳 when no op items exist');
  assert.ok(!multiHtml.includes('ent_yaoxi'), 'must NOT leak raw entity ID');

  // 勾选 2 条 -> 文案更新为「合并让 AI 定 (2 条)」；全选/取消全选切换正常
  await reviewView.handleAction('review:toggle_q_select', { getAttribute: () => 'pend_b1', checked: true }, { state: multiState, uiState: multiUi, rerender() {} });
  await reviewView.handleAction('review:toggle_q_select', { getAttribute: () => 'pend_b2', checked: true }, { state: multiState, uiState: multiUi, rerender() {} });
  const twoSelHtml = reviewView.render({
    state: multiState,
    opsLog: { v: 4, patches: {}, patchOrder: [] },
    trash: { snapshots: [] },
    uiState: multiUi,
  });
  assert.ok(twoSelHtml.includes('合并让 AI 定 (2 条)'));

  await reviewView.handleAction('review:toggle_q_select_all', null, { state: multiState, uiState: multiUi, rerender() {} });
  assert.deepEqual(multiUi.selectedQuestionIds, ['pend_b1', 'pend_b2', 'pend_b3']);
  await reviewView.handleAction('review:toggle_q_select_all', null, { state: multiState, uiState: multiUi, rerender() {} });
  assert.deepEqual(multiUi.selectedQuestionIds, []);

  // 合并失败 -> 清空旧草稿并显示持久页内错误条
  const errUi = {
    reviewSubTab: 'pending',
    selectedQuestionIds: ['pend_b1', 'pend_b2'],
    pendingResolveDraft: { isBatch: true, pendingIds: ['pend_b1', 'pend_b2'], mode: 'ai_decide', preview: { previews: [] } },
  };
  await reviewView.handleAction('review:ai_decide_batch', { getAttribute: () => null }, {
    state: multiState,
    uiState: errUi,
    panelEl: { querySelector: () => null },
    modal: { toast() {} },
    rerender() {},
    actions: { proposeQuestionResolutionBatch: async () => ({ ok: false, error: '合并请求超时' }) },
  });
  assert.equal(errUi.pendingResolveDraft, null, 'stale batch draft must be cleared on failure');
  const errHtml = reviewView.render({
    state: multiState,
    opsLog: { v: 4, patches: {}, patchOrder: [] },
    trash: { snapshots: [] },
    uiState: errUi,
  });
  assert.ok(errHtml.includes('data-pr-error="__batch__"') && errHtml.includes('合并请求超时'));

  // 端到端运行时：仅发 1 次请求合并解决 2 条，提交后关闭 2 条并保留第 3 条
  const rtEnv = makeMockHostEnv(730);
  const chat_metadata = { [KEYS.CHAT_STATE]: JSON.stringify(multiState) };
  let fetchCount = 0;
  let capturedPrompt = '';
  const fakeST = {
    getContext: () => ({
      chatMetadata: chat_metadata,
      chat: [
        { is_user: true, mes: '出发吧', swipe_id: 0 },
        { is_user: false, mes: '开场。', swipe_id: 0 },
        { is_user: true, mes: '去哪', swipe_id: 0 },
        { is_user: false, mes: '后山。', swipe_id: 0 },
        { is_user: false, mes: '姚曦让保姆叫了接应司机送大家去松林。', swipe_id: 0 },
        { is_user: false, mes: '桌上放着一块旧怀表。', swipe_id: 0 },
      ],
      chatId: 'v443_batch',
      getCurrentChatId: () => 'v443_batch',
      extensionSettings: {
        [KEYS.GLOBAL_SUBAPI]: JSON.stringify({
          workshopMode: 'sub_api',
          primary: { backend: 'custom_openai', baseUrl: 'https://mock.v443/v1', apiKey: 'k', model: 'mock' },
        }),
      },
      event_types: {},
      extension_prompt_types: { NONE: -1, IN_PROMPT: 0, IN_CHAT: 1, BEFORE_PROMPT: 2 },
      eventSource: { on() {}, removeListener() {} },
      accountStorage: { getItem: () => null, setItem() {} },
      setExtensionPrompt() {},
      saveMetadata() {},
      saveSettingsDebounced() {},
    }),
  };
  const rt = createWorldBaseV4Runtime({
    getST: () => fakeST,
    win: rtEnv.win,
    doc: rtEnv.doc,
    fetchImpl: async (url, init) => {
      fetchCount += 1;
      capturedPrompt = JSON.parse(init.body).messages.map((m) => m.content).join('\n');
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          choices: [{
            finish_reason: 'stop',
            message: {
              content: JSON.stringify({
                ops: [
                  { op: 'entity_create', cat: '角色', name: '王姨', summary: '住家保姆。', reason: '对应第 1 条' },
                  { op: 'entity_patch_canon', target: '姚曦', canonAppend: '往返西山林场常由家里雇的专职司机接送。', reason: '对应第 2 条' },
                ],
              }),
            },
          }],
        }),
      };
    },
  });
  rt.activate();
  const batchRes = await rt.actions.proposeQuestionResolutionBatch(['pend_b1', 'pend_b2']);
  assert.equal(fetchCount, 1, 'batch resolution must send exactly 1 request');
  assert.equal(batchRes.ok, true);
  assert.equal(batchRes.previews.length, 2);
  assert.deepEqual(batchRes.pendingIds, ['pend_b1', 'pend_b2']);
  const instrPart = capturedPrompt.split('[作者工坊指令]')[1] || '';
  assert.ok(instrPart.includes('姚曦') && !instrPart.includes('ent_yaoxi'));
  assert.ok(instrPart.includes('林场接应司机'));
  assert.ok((instrPart.match(/【楼层 #4 摘录】/g) || []).length === 1, 'same floor excerpt should be deduplicated');

  // 渲染批量预览 HTML 做无内部术语与 XSS 检查
  const previewHtml = reviewView.render({
    state: multiState,
    opsLog: { v: 4, patches: {}, patchOrder: [] },
    trash: { snapshots: [] },
    uiState: {
      reviewSubTab: 'pending',
      selectedQuestionIds: ['pend_b1', 'pend_b2'],
      pendingResolveDraft: { isBatch: true, pendingIds: ['pend_b1', 'pend_b2'], mode: 'ai_decide', preview: batchRes },
    },
  });
  assert.ok(previewHtml.includes('data-pr-box="__batch__"'));
  assert.ok(previewHtml.includes('覆盖 2 条提问 · 2 项变更'));
  assert.ok(previewHtml.includes('采纳勾选并关闭这 2 条提问'));
  const plainPrev = previewHtml.replace(/<[^>]+>/g, ' ');
  for (const bad of ['__USER__', '目标实体', 'IN_CHAT d0', 'IN_CHAT d1', '钉选L2', 'Mode B', 'CORE_CANON_REWRITE', 'subapi', 'selector', 'floorKey', 'basisFloor', 'ent_yaoxi']) {
    assert.ok(!plainPrev.includes(bad), `batch preview leaked forbidden text: ${bad}`);
  }

  assert.equal(rt.actions.commitQuestionResolution(['pend_b1', 'pend_b2'], batchRes.ops), true);
  const after = rt.getState();
  assert.deepEqual(after.pendingQueue.map((p) => p.id), ['pend_b3'], 'batch commit must close only covered items and keep pend_b3');
  assert.ok(Object.values(after.entities).some((e) => e.name === '王姨'));
  assert.ok(after.entities.ent_yaoxi.canon.summary.includes('专职司机'));

  rt.teardown();
});

await test('v4.4.5: runtime hooks (GENERATION_AFTER_COMMANDS, unconditional MESSAGE_RECEIVED/GENERATION_ENDED), trash restore UI, rename location sync, legacy worldbook warning & God Mode cooldown label', async () => {
  const rtEnv = makeMockHostEnv(730);
  const listeners = new Map();
  const prompts = new Map();
  const chatMetadata = {};
  const chat = [
    { is_user: false, mes: '开场。', name: '沈砚' },
    { is_user: true, mes: '我们先在茶室聊聊。', name: '林洋' },
  ];
  const ctx = {
    chatMetadata,
    chat,
    chatId: 'v445_runtime_chat',
    getCurrentChatId: () => 'v445_runtime_chat',
    extensionSettings: {
      world_info: {
        selected_world_info: ['【世界基底（自动）】'],
      },
      [KEYS.GLOBAL_SUBAPI]: JSON.stringify({
        enabled: false,
        primary: { backend: 'custom_openai', baseUrl: '', apiKey: '', model: '' },
        selector: { sharePrimary: true },
      }),
    },
    event_types: {
      GENERATION_AFTER_COMMANDS: 'generation_after_commands',
      MESSAGE_SENT: 'message_sent',
      MESSAGE_RECEIVED: 'message_received',
      GENERATION_ENDED: 'generation_ended',
      MESSAGE_SWIPED: 'message_swiped',
      MESSAGE_EDITED: 'message_edited',
      MESSAGE_DELETED: 'message_deleted',
      CHAT_CHANGED: 'chat_changed',
      CHAT_LOADED: 'chat_loaded',
      CHAT_CREATED: 'chat_created',
      PERSONA_CHANGED: 'persona_changed',
      CHARACTER_MESSAGE_RENDERED: 'character_message_rendered',
    },
    extension_prompt_types: { NONE: -1, IN_PROMPT: 0, IN_CHAT: 1, BEFORE_PROMPT: 2 },
    eventSource: {
      on(ev, cb) { listeners.set(ev, [...(listeners.get(ev) || []), cb]); },
      removeListener(ev, cb) { listeners.set(ev, (listeners.get(ev) || []).filter((x) => x !== cb)); },
    },
    accountStorage: { getItem: () => null, setItem() {} },
    setExtensionPrompt(key, value, pos, depth, scan) {
      prompts.set(key, { value, pos, depth, scan });
    },
    saveMetadata() {},
    saveSettingsDebounced() {},
  };
  const env = {
    win: rtEnv.win,
    doc: rtEnv.doc,
    ctx,
    chat,
    chatMetadata,
    prompts,
    st: { getContext: () => ctx },
    async emit(name, ...args) {
      const ev = ctx.event_types[name] || name;
      for (const cb of [...(listeners.get(ev) || [])]) {
        await cb(...args);
      }
    },
  };
  const rt = createWorldBaseV4Runtime({
    getST: () => env.st,
    win: env.win,
    doc: env.doc,
  });
  rt.activate();

  // 1. 旧版 v3 世界书冲突提醒出现在 ST 扩展抽屉
  const drawer = env.doc.getElementById('wb4-ext-settings');
  assert.ok(drawer && drawer.innerHTML.includes('wb4-legacy-warn') && drawer.innerHTML.includes('【世界基底（自动）】'));

  // 2. 重命名当前场景 locationId 对应实体同步更新 scene.locationName
  const loc = rt.actions.createEntityManual({ name: '老茶室', catId: 'cat_geo', summary: '木窗朝南的旧茶室。' });
  const a = rt.actions.createEntityManual({ name: '沈砚', catId: 'cat_char', summary: '茶室掌柜。' });
  const b = rt.actions.createEntityManual({ name: '陆远舟', catId: 'cat_char', summary: '远方客商。' });
  const sSeed = rt.getState();
  sSeed.scene.locationId = loc.id;
  sSeed.scene.locationName = '老茶室';
  sSeed.scene.presentEntityIds = [a.id];
  env.chatMetadata[KEYS.CHAT_STATE] = sSeed;
  rt.actions.saveEntityManual(loc.id, { name: '听雨茶寮' });
  assert.equal(rt.getState().scene.locationName, '听雨茶寮', 'renaming current location entity must sync scene.locationName');

  // 3. 删除带关系的地点条目 -> 清理 scene.locationId，存入回收站 { entity, relations }，并可通过 UI 恢复
  rt.actions.addRelationManual({ fromId: loc.id, toId: a.id, labelAB: '驻守人', labelBA: '常驻地', group: '社会' });
  rt.actions.addRelationManual({ fromId: loc.id, toId: b.id, labelAB: '老主顾', labelBA: '熟铺', group: '社会' });
  rt.actions.deleteEntityManual(loc.id);
  const afterDel = rt.getState();
  assert.equal(afterDel.entities[loc.id], undefined);
  assert.equal(afterDel.scene.locationId, null, 'deleting current location entity must clear scene.locationId');
  assert.equal(Object.keys(afterDel.relations).length, 0);
  const trash = env.chatMetadata[KEYS.CHAT_TRASH];
  assert.equal(trash.items.length, 1);
  assert.equal(trash.items[0].payload.entity.name, '听雨茶寮');
  assert.equal(trash.items[0].payload.relations.length, 2);

  const tlHtml = reviewView.render({
    state: afterDel,
    opsLog: { v: 4, patchOrder: [], patches: {}, audit: [] },
    trash,
    uiState: { reviewSubTab: 'timeline' },
  });
  assert.ok(tlHtml.includes('已删除条目回收站 (1)'));
  assert.ok(tlHtml.includes('听雨茶寮') && tlHtml.includes('含 2 条关系'));
  assert.ok(tlHtml.includes('data-wb4-action="review:restore_trash"'));

  assert.equal(rt.actions.restoreTrashItem(trash.items[0].id), true);
  const afterRestore = rt.getState();
  assert.ok(afterRestore.entities[loc.id], 'restored entity must reappear');
  assert.equal(Object.keys(afterRestore.relations).length, 2, 'restored entity must recover surviving relations');
  assert.equal(env.chatMetadata[KEYS.CHAT_TRASH].items.length, 0);

  // 4. 副 API 关闭时：GENERATION_AFTER_COMMANDS / MESSAGE_RECEIVED / GENERATION_ENDED 仍必须重注入 & 清理过期状态
  const sDir = rt.getState();
  sDir.director.enabled = true;
  sDir.director.godMode = { on: true, offFrom: -1 };
  env.chatMetadata[KEYS.CHAT_STATE] = sDir;

  // 关闭上帝模式 -> 进入 2 轮收尾冷却（offFrom = 1）
  rt.actions.toggleGodMode();
  const cooledHtml1 = dashboardView.render({
    state: rt.getState(),
    opsLog: { v: 4, patchOrder: [], patches: {}, audit: [] },
    chatMessages: env.chat,
    uiState: {},
  });
  assert.ok(cooledHtml1.includes('上帝模式：收尾(2轮)'), `expected cooldown(2) label, got: ${cooledHtml1.slice(0, 400)}`);

  // GENERATION_AFTER_COMMANDS 注入最新状态（含 <special_system><god_mode_off>）
  env.prompts.delete(SLOTS.SCENE_D1);
  await env.emit('GENERATION_AFTER_COMMANDS');
  assert.ok((env.prompts.get(SLOTS.SCENE_D1)?.value || '').includes('<special_system>'));
  assert.ok((env.prompts.get(SLOTS.SCENE_D1)?.value || '').includes('<god_mode_off>'));

  // 落地 1 条 AI 回复（副 API 关闭！）-> MESSAGE_RECEIVED 仍重算冷却为 1 轮并更新注入
  env.chat.push({ is_user: false, mes: '陆远舟托人捎来消息。', name: '沈砚' });
  await env.emit('MESSAGE_RECEIVED', env.chat.length - 1, 'normal');
  const cooledHtml2 = dashboardView.render({
    state: rt.getState(),
    opsLog: { v: 4, patchOrder: [], patches: {}, audit: [] },
    chatMessages: env.chat,
    uiState: {},
  });
  assert.ok(cooledHtml2.includes('上帝模式：收尾(1轮)'));
  assert.ok(
    (env.prompts.get(SLOTS.SCENE_D1)?.value || '').includes('陆远舟'),
    'MESSAGE_RECEIVED must refresh foreground prompt slots even when sub-API is off'
  );

  // 再落地 1 条 AI 回复 -> GENERATION_ENDED 清理过期 offFrom 并撤掉 <god_mode_off>
  env.chat.push({ is_user: true, mes: '继续聊。', name: '林洋' });
  env.chat.push({ is_user: false, mes: '茶水见底。', name: '沈砚' });
  await env.emit('GENERATION_ENDED');
  assert.equal(rt.getState().director.godMode.offFrom, -1, 'GENERATION_ENDED must prune expired godMode cooldown');
  assert.ok(!(env.prompts.get(SLOTS.SCENE_D1)?.value || '').includes('<god_mode_off>'));

  rt.teardown();
});

await test('v4.4.6: regenerate/swipe pre-gen rollback, director preserves rollback patches & rebases at===now+1, dryRun/quiet guards & continue', async () => {
  const rtEnv = makeMockHostEnv(730);
  const listeners = new Map();
  const prompts = new Map();
  const chatMetadata = {};
  const chat = [
    { is_user: false, mes: '开场。', name: '沈砚' },
    { is_user: true, mes: '我们先在茶室聊聊。', name: '林洋' },
  ];
  const ctx = {
    name1: '林洋',
    chatMetadata,
    chat,
    chatId: 'v446_regen_chat',
    getCurrentChatId: () => 'v446_regen_chat',
    extensionSettings: {},
    event_types: {
      GENERATION_AFTER_COMMANDS: 'generation_after_commands',
      MESSAGE_SENT: 'message_sent',
      MESSAGE_RECEIVED: 'message_received',
      GENERATION_ENDED: 'generation_ended',
      MESSAGE_SWIPED: 'message_swiped',
      MESSAGE_EDITED: 'message_edited',
      MESSAGE_DELETED: 'message_deleted',
      CHAT_CHANGED: 'chat_changed',
      CHAT_LOADED: 'chat_loaded',
      CHAT_CREATED: 'chat_created',
      PERSONA_CHANGED: 'persona_changed',
      CHARACTER_MESSAGE_RENDERED: 'character_message_rendered',
    },
    extension_prompt_types: { NONE: -1, IN_PROMPT: 0, IN_CHAT: 1, BEFORE_PROMPT: 2 },
    eventSource: {
      on(ev, cb) { listeners.set(ev, [...(listeners.get(ev) || []), cb]); },
      removeListener(ev, cb) { listeners.set(ev, (listeners.get(ev) || []).filter((x) => x !== cb)); },
    },
    accountStorage: { getItem: () => null, setItem() {} },
    setExtensionPrompt(key, value, pos, depth, scan) {
      prompts.set(key, { value, pos, depth, scan });
    },
    saveMetadata() {},
    saveSettingsDebounced() {},
  };
  let fetchCalls446 = 0;
  const rt = createWorldBaseV4Runtime({
    getST: () => ({ getContext: () => ctx }),
    win: rtEnv.win,
    doc: rtEnv.doc,
    fetchImpl: async () => {
      fetchCalls446 += 1;
      throw new Error('v5 regenerate/swipe must never call background API');
    },
  });
  const emit = async (name, ...args) => {
    const ev = ctx.event_types[name] || name;
    for (const cb of [...(listeners.get(ev) || [])]) await cb(...args);
  };

  rt.activate();
  const lin = rt.actions.createEntityManual({ name: '林洋', catId: 'cat_char', summary: '探访者。' });

  // 1. 落地楼层 #2（ai1: 二楼阁楼 + 拿到铜钥匙），且原消息保留 <world_edit>
  const ai1Mes = '你在二楼阁楼里拿到了一把铜钥匙。\n<world_edit>\n~ 角色｜林洋｜位置:二楼阁楼；追加:拿到铜钥匙\n</world_edit>';
  chat.push({ is_user: false, mes: ai1Mes, name: '沈砚', swipe_id: 0 });
  await emit('MESSAGE_RECEIVED', 2, 'normal');
  assert.equal(rt.getState().entities[lin.id].state.locationText, '二楼阁楼');
  assert.ok(rt.getState().entities[lin.id].canon.summary.includes('拿到铜钥匙'));
  assert.ok(chat[2].mes.includes('<world_edit>'));

  // 2. 在 ai1 之上设置导演指令 -> 绝不能清空 wb4_ops.patches！
  rt.actions.setDirectorNote('本轮改成在一楼客厅遇到停电');
  const opsAfterDir = chatMetadata[KEYS.CHAT_OPS];
  assert.equal(opsAfterDir.patchOrder.length, 1, 'setDirectorNote must NOT wipe wb4_ops rollback patches');

  // 3. 点「重新生成」：ST 先弹出 ai1 再触发 GENERATION_AFTER_COMMANDS('regenerate') 和 interceptor(..., 'regenerate')
  const savedAi1 = chat.pop();
  await emit('GENERATION_AFTER_COMMANDS', 'regenerate', {}, false);
  await rt.interceptor([...chat], 4096, () => {}, 'regenerate');
  const d1AfterRegen = prompts.get(SLOTS.SCENE_D1)?.value || '';
  const dirAfterRegen = prompts.get(SLOTS.DIRECTOR_D0)?.value || '';
  assert.ok(!d1AfterRegen.includes('二楼阁楼') && !d1AfterRegen.includes('拿到铜钥匙'), 'regenerated reply must NOT see discarded floor state');
  assert.ok(dirAfterRegen.includes('本轮改成在一楼客厅遇到停电'), 'director note set right before regenerate must be rebased and kept');

  // 4. dryRun=true 与 quiet 均不得改动状态或槽位
  const prevD1 = d1AfterRegen;
  chat.push(savedAi1);
  await emit('GENERATION_AFTER_COMMANDS', 'regenerate', {}, true);
  await rt.interceptor([...chat], 4096, () => {}, 'quiet');
  assert.equal(prompts.get(SLOTS.SCENE_D1)?.value || '', prevD1, 'dryRun/quiet must NOT overwrite prompt slots');

  // 5. swipe 场景：恢复 ai1 并补回楼层 #2 补丁，生成 swipe 时末尾仍挂旧 AI -> 仅内存回滚注入，落盘保留旧补丁直到新 swipe 落地
  await emit('MESSAGE_RECEIVED', 2, 'normal');
  assert.equal(rt.getState().entities[lin.id].state.locationText, '二楼阁楼');
  await emit('GENERATION_AFTER_COMMANDS', 'swipe', {}, false);
  await rt.interceptor([...chat], 4096, () => {}, 'swipe');
  assert.ok(!(prompts.get(SLOTS.SCENE_D1)?.value || '').includes('拿到铜钥匙'), 'swipe prompt must hide old swipe state in memory');
  assert.equal(rt.getState().entities[lin.id].state.locationText, '二楼阁楼', 'swipe preview must NOT erase persisted state before reply lands');

  // 新 swipe 落地（eventType=undefined）-> 自动识别旧补丁失配并回滚后解析新楼层
  chat[2] = { is_user: false, mes: '你留在一楼客厅找到了手电筒。\n<world_edit>\n~ 角色｜林洋｜位置:一楼客厅；追加:发现手电筒\n</world_edit>', name: '沈砚', swipe_id: 1 };
  await emit('MESSAGE_RECEIVED', 2, undefined);
  assert.equal(rt.getState().entities[lin.id].state.locationText, '一楼客厅');
  assert.ok(rt.getState().entities[lin.id].canon.summary.includes('发现手电筒'));
  assert.ok(!rt.getState().entities[lin.id].canon.summary.includes('拿到铜钥匙'), 'old 拿到铜钥匙 must be rolled back on swipe landing');

  // 6. continue 场景：续写前保留当前楼层状态，落地后重新解析完整续写楼层
  await emit('GENERATION_AFTER_COMMANDS', 'continue', {}, false);
  assert.ok((prompts.get(SLOTS.SCENE_D1)?.value || '').includes('一楼客厅'), 'continue MUST keep current floor state before continuation');
  chat[2] = { is_user: false, mes: '你留在一楼客厅找到了手电筒。随后走到后院井边拾起麻绳。\n<world_edit>\n~ 角色｜林洋｜位置:后院井边；追加:拾起麻绳\n</world_edit>', name: '沈砚', swipe_id: 1 };
  await emit('MESSAGE_RECEIVED', 2, 'continue');
  assert.equal(rt.getState().entities[lin.id].state.locationText, '后院井边');
  assert.ok(rt.getState().entities[lin.id].canon.summary.includes('拾起麻绳'));
  assert.equal(fetchCalls446, 0);

  rt.teardown();
});

await test('18. v5.0.0: MESSAGE_SWIPED A↔B, MESSAGE_EDITED truncation repair & replay, workshopMainApiBusy guard, 3-kind goals, AI delete trash restore, BLOCKED_LINE retry & setWorkshopMode', async () => {
  const rtEnv = makeMockHostEnv(730);
  const listeners = new Map();
  const prompts = new Map();
  const chatMetadata = {};
  const extSettings = {};
  const chat = [
    { is_user: false, mes: '开场。', name: '沈砚', swipe_id: 0 },
    { is_user: true, mes: '开始调查。', name: '林洋', swipe_id: 0 },
  ];
  let deferredResolve = null;
  const ctx = {
    chatMetadata,
    chat,
    chatId: 'v5_e2e_unit',
    getCurrentChatId: () => 'v5_e2e_unit',
    extensionSettings: extSettings,
    isGenerating: () => false,
    async generateRaw() {
      return new Promise((resolve) => { deferredResolve = resolve; });
    },
    event_types: {
      GENERATION_AFTER_COMMANDS: 'generation_after_commands',
      MESSAGE_SENT: 'message_sent',
      MESSAGE_RECEIVED: 'message_received',
      GENERATION_ENDED: 'generation_ended',
      MESSAGE_SWIPED: 'message_swiped',
      MESSAGE_EDITED: 'message_edited',
      MESSAGE_DELETED: 'message_deleted',
      CHAT_CHANGED: 'chat_changed',
      CHAT_LOADED: 'chat_loaded',
      CHAT_CREATED: 'chat_created',
      PERSONA_CHANGED: 'persona_changed',
      CHARACTER_MESSAGE_RENDERED: 'character_message_rendered',
    },
    extension_prompt_types: { NONE: -1, IN_PROMPT: 0, IN_CHAT: 1, BEFORE_PROMPT: 2 },
    eventSource: {
      on(ev, cb) { listeners.set(ev, [...(listeners.get(ev) || []), cb]); },
      removeListener(ev, cb) { listeners.set(ev, (listeners.get(ev) || []).filter((x) => x !== cb)); },
    },
    accountStorage: {
      getItem: (k) => (k in extSettings ? extSettings[k] : null),
      setItem: (k, v) => { extSettings[k] = v; },
    },
    setExtensionPrompt(key, value, pos, depth, scan) {
      prompts.set(key, { value, pos, depth, scan });
    },
    saveMetadata() {},
    saveSettingsDebounced() {},
  };
  const emit = async (name, ...args) => {
    const ev = ctx.event_types[name] || name;
    for (const cb of [...(listeners.get(ev) || [])]) await cb(...args);
  };

  const rt = createWorldBaseV4Runtime({ getST: () => ({ getContext: () => ctx }), win: rtEnv.win, doc: rtEnv.doc });
  rt.activate();

  // 1) MESSAGE_SWIPED A↔B instant re-parse
  chat.push({ is_user: false, mes: '遇见A。\n<world_edit>\n+ 角色｜分支甲｜第一条分支\n</world_edit>', name: '沈砚', swipe_id: 0 });
  await emit('MESSAGE_RECEIVED', 2, 'normal');
  assert.ok(Object.values(rt.getState().entities).some((e) => e.name === '分支甲'));

  chat[2] = { is_user: false, mes: '遇见B。\n<world_edit>\n+ 角色｜分支乙｜第二条分支\n</world_edit>', name: '沈砚', swipe_id: 1 };
  await emit('MESSAGE_SWIPED', 2);
  assert.ok(!Object.values(rt.getState().entities).some((e) => e.name === '分支甲'));
  assert.ok(Object.values(rt.getState().entities).some((e) => e.name === '分支乙'));

  chat[2] = { is_user: false, mes: '遇见A。\n<world_edit>\n+ 角色｜分支甲｜第一条分支\n</world_edit>', name: '沈砚', swipe_id: 0 };
  await emit('MESSAGE_SWIPED', 2);
  assert.ok(Object.values(rt.getState().entities).some((e) => e.name === '分支甲'));
  assert.ok(!Object.values(rt.getState().entities).some((e) => e.name === '分支乙'));

  // 2) MESSAGE_EDITED truncation repair & earlier-floor replay preserving later floor
  chat.push({ is_user: true, mes: '继续。', name: '林洋', swipe_id: 0 });
  chat.push({ is_user: false, mes: '半截。\n<world_edit>\n+ 角色｜修补角色｜未闭合', name: '沈砚', swipe_id: 0 });
  await emit('MESSAGE_RECEIVED', 4, 'normal');
  assert.equal(rt.getLastTurnReport().truncated, true, 'unclosed <world_edit> must flag truncated');
  assert.ok(rtEnv.doc.getElementById('wb4-hud-ball').innerHTML.includes('⚠'), 'HUD ball must show ⚠ on truncation');

  chat[4] = { is_user: false, mes: '修好。\n<world_edit>\n+ 角色｜修补角色｜已闭合角色\n</world_edit>', name: '沈砚', swipe_id: 0 };
  await emit('MESSAGE_EDITED', 4);
  assert.equal(rt.getLastTurnReport().truncated, false, 'closing tag via edit must clear truncation');
  assert.ok(Object.values(rt.getState().entities).some((e) => e.name === '修补角色'));

  // Editing earlier floor #2 replaces 分支甲 -> 新甲 while preserving floor #4 修补角色
  chat[2] = { is_user: false, mes: '改写A。\n<world_edit>\n+ 角色｜新甲｜编辑后角色\n</world_edit>', name: '沈砚', swipe_id: 0 };
  await emit('MESSAGE_EDITED', 2);
  const afterEditNames = Object.values(rt.getState().entities).map((e) => e.name);
  assert.ok(afterEditNames.includes('新甲') && !afterEditNames.includes('分支甲'), 'edited floor #2 must replace patch');
  assert.ok(afterEditNames.includes('修补角色'), 'later floor #4 patch must replay and survive');

  // 3) workshopMainApiBusy guard prevents re-entrant runtime events while generateRaw is running
  const pendingWs = rt.actions.runWorkshop('加个测试人物');
  const opsBeforeBusy = JSON.stringify(chatMetadata[KEYS.CHAT_OPS]);
  chat.push({ is_user: true, mes: '并发插嘴', name: '林洋', swipe_id: 0 });
  chat.push({ is_user: false, mes: '并发回复。\n<world_edit>\n+ 角色｜并发幽灵｜不应写入\n</world_edit>', name: '沈砚', swipe_id: 0 });
  await emit('GENERATION_AFTER_COMMANDS', 'normal', {}, false);
  await rt.interceptor([...chat], 4096, () => {}, 'normal');
  await emit('MESSAGE_RECEIVED', 6, 'normal');
  await emit('GENERATION_ENDED');
  assert.ok(!Object.values(rt.getState().entities).some((e) => e.name === '并发幽灵'), 'busy guard must block MESSAGE_RECEIVED mutation');
  assert.equal(JSON.stringify(chatMetadata[KEYS.CHAT_OPS]), opsBeforeBusy, 'busy guard must not touch wb4_ops');
  deferredResolve('{"ops":[{"op":"entity_create","cat":"角色","name":"工坊角色","summary":"生成完成"}]}');
  const wsDone = await pendingWs;
  assert.equal(wsDone.ok, true);
  assert.equal(wsDone.usedMode, 'main_api');
  // Once finished, normal MESSAGE_RECEIVED resumes
  await emit('MESSAGE_RECEIVED', 6, 'normal');
  assert.ok(Object.values(rt.getState().entities).some((e) => e.name === '并发幽灵'));

  // 4) 3-kind goals + <setting_goal> injection + progress badge + auto-complete
  rt.actions.addGoal({ kind: 'build', cat: '角色', need: 1, text: '补充一名线人' });
  rt.actions.addGoal({ kind: 'modify', target: '新甲', text: '补写新甲的旧伤' });
  rt.actions.addGoal({ kind: 'auto', text: '明确码头夜班规矩' });
  await rt.interceptor([...chat], 4096, () => {}, 'normal');
  const midGoal = prompts.get(SLOTS.CANON_MID)?.value || '';
  assert.ok(midGoal.includes('<setting_goal>') && midGoal.includes('补充一名线人') && midGoal.includes('补写新甲的旧伤') && midGoal.includes('明确码头夜班规矩'));
  const wsGoalHtml = workshopView.render({ state: rt.getState(), subApiConfig: { workshopMode: 'main_api', primary: {} }, uiState: {} });
  assert.ok(wsGoalHtml.includes('已新增 0/1 条'), 'workshop must show build goal progress badge');
  chat.push({ is_user: true, mes: '继续推进。', name: '林洋', swipe_id: 0 });
  chat.push({ is_user: false, mes: '推进完成。\n<world_edit>\n+ 角色｜阿林｜码头线人\n~ 角色｜新甲｜追加:右腕有旧伤\n! 设定方向｜明确码头夜班规矩｜达成\n</world_edit>', name: '沈砚', swipe_id: 0 });
  await emit('MESSAGE_RECEIVED', 8, 'normal');
  const goalsAfter = Object.values(rt.getState().goals);
  assert.equal(goalsAfter.length, 3);
  assert.ok(goalsAfter.every((g) => g.done === true), 'all 3 goal kinds should auto-complete');

  // 5) Accepted AI ENTITY_DELETE -> trash restore (+ surviving relation)
  const entDel = Object.values(rt.getState().entities).find((e) => e.name === '阿林');
  const entKeep = Object.values(rt.getState().entities).find((e) => e.name === '新甲');
  const sRel = rt.getState();
  sRel.relations.rel_test_del = createRelation({ id: 'rel_test_del', fromId: entDel.id, toId: entKeep.id, labelAB: '线人', labelBA: '接头人' });
  chatMetadata[KEYS.CHAT_STATE] = sRel;

  chat.push({ is_user: true, mes: '离场与错行。', name: '林洋', swipe_id: 0 });
  chat.push({ is_user: false, mes: '测试删除与错行。\n<world_edit>\n- 角色｜阿林\n~ 角色｜不存在目标｜状态:未知\n</world_edit>', name: '沈砚', swipe_id: 0 });
  await emit('MESSAGE_RECEIVED', 10, 'normal');
  const pendDel = rt.getState().pendingQueue.find((p) => p.riskReason === 'DELETE' && p.targetName === '阿林');
  const pendBlk = rt.getState().pendingQueue.find((p) => p.riskReason === 'BLOCKED_LINE');
  assert.ok(pendDel, 'AI delete must land in pendingQueue');
  assert.ok(pendBlk, 'bad line must land in pendingQueue as BLOCKED_LINE');

  // 6) BLOCKED_LINE card isolated from AI_QUESTION batch bar & retryBlockedLine fixes it
  const revBlkHtml = reviewView.render({
    state: {
      ...rt.getState(),
      pendingQueue: [
        pendBlk,
        createPendingChange({ id: 'q_iso_1', riskReason: 'AI_QUESTION', targetName: '新甲', note: '提问1' }),
      ],
    },
    opsLog: { v: 4, patches: {}, patchOrder: [] },
    trash: { snapshots: [], items: [] },
    uiState: { reviewSubTab: 'pending' },
  });
  assert.ok(revBlkHtml.includes('data-blocked-line-card'), 'BLOCKED_LINE card must render data-blocked-line-card');
  assert.ok(!revBlkHtml.includes('data-q-batch-bar'), 'BLOCKED_LINE must NOT be counted as an AI_QUESTION in batch bar');

  const retryRes = rt.actions.retryBlockedLine(pendBlk.id, '~ 角色｜新甲｜状态:已警觉');
  assert.equal(retryRes.ok, true);
  assert.equal(retryRes.appliedCount, 1);
  assert.equal(rt.getState().entities[entKeep.id].state.statusText, '已警觉');
  assert.ok(!rt.getState().pendingQueue.some((p) => p.id === pendBlk.id), 'retried BLOCKED_LINE must be removed');

  // Accept AI delete -> moves entity + relation to trash -> restoreTrashItem recovers both
  rt.actions.resolvePending(pendDel.id, 'accept');
  assert.equal(rt.getState().entities[entDel.id], undefined, 'accepted AI delete must remove entity');
  const trashItems = (chatMetadata[KEYS.CHAT_TRASH] && chatMetadata[KEYS.CHAT_TRASH].items) || [];
  assert.ok(trashItems.length >= 1, 'accepted AI delete must push entity to trash');
  const restRes = rt.actions.restoreTrashItem(trashItems[0].id);
  assert.equal(restRes, true);
  assert.ok(rt.getState().entities[entDel.id], 'restored entity must return');
  assert.ok(rt.getState().relations.rel_test_del, 'restored surviving relation must return');

  // 7) setWorkshopMode persistence & Workshop mode bar rendering
  rt.actions.setWorkshopMode('sub_api');
  const rawCfg1 = extSettings[KEYS.GLOBAL_SUBAPI];
  const savedCfg1 = typeof rawCfg1 === 'string' ? JSON.parse(rawCfg1) : rawCfg1;
  assert.equal(savedCfg1.workshopMode, 'sub_api');
  const wsSubHtml = workshopView.render({ state: rt.getState(), subApiConfig: savedCfg1, uiState: {} });
  assert.ok(wsSubHtml.includes('data-ws-mode="sub_api"') && wsSubHtml.includes('data-ws-mode-warn'));
  rt.actions.setWorkshopMode('main_api');
  const rawCfg2 = extSettings[KEYS.GLOBAL_SUBAPI];
  const savedCfg2 = typeof rawCfg2 === 'string' ? JSON.parse(rawCfg2) : rawCfg2;
  assert.equal(savedCfg2.workshopMode, 'main_api');

  // 8) v5.0.1: Main-API <world_edit> chronicle & thread recording, UI render, CANON_MID injection & MESSAGE_DELETED rollback
  chat.push({ is_user: true, mes: '把今晚的事记下来。', name: '林洋', swipe_id: 0 });
  const chronFloorIdx = chat.length;
  chat.push({
    is_user: false,
    mes: '雨夜交谈结束。\n<world_edit>\n+ 编年史｜旧码头夜谈｜沈砚与林洋核对旧账｜时间:子夜｜人物:沈砚,主角\n+ 伏笔｜假印章去向｜抽屉暗格少了一枚印章｜关联:沈砚\n</world_edit>',
    name: '沈砚',
    swipe_id: 0,
  });
  await emit('MESSAGE_RECEIVED', chronFloorIdx, 'normal');
  const sChron = rt.getState();
  assert.ok(sChron.chronicle.events.some((e) => e.title === '旧码头夜谈'), 'chronicle event must be recorded');
  assert.ok(Object.values(sChron.threads).some((t) => t.title === '假印章去向' && t.kind === 'foreshadow'), 'foreshadow thread must be recorded');
  const chronHtml = chronicleView.render({ state: sChron, uiState: {} });
  assert.ok(chronHtml.includes('旧码头夜谈') && chronHtml.includes('假印章去向'), 'chronicleView must display recorded event and thread');
  await rt.interceptor([...chat], 4096, () => {}, 'normal');
  const midChron = prompts.get(SLOTS.CANON_MID)?.value || '';
  assert.ok(midChron.includes('<chronicle>') && midChron.includes('旧码头夜谈'), '<chronicle> must inject into CANON_MID');
  assert.ok(midChron.includes('<active_threads>') && midChron.includes('假印章去向'), '<active_threads> must inject into CANON_MID');

  chat.pop();
  await emit('MESSAGE_DELETED');
  const sAfterDel = rt.getState();
  assert.ok(!sAfterDel.chronicle.events.some((e) => e.title === '旧码头夜谈'), 'deleted floor chronicle event must roll back');
  assert.ok(!Object.values(sAfterDel.threads).some((t) => t.title === '假印章去向'), 'deleted floor thread must roll back');

  rt.teardown();
});

await test('19. v5.0.2: commitGoalState preserves basis/patches, manual basis regen/edit/delete, GENERATION_ENDED fallback, archive state dedup & dashboard triage', async () => {
  const rtEnv = makeMockHostEnv(731);
  const listeners = new Map();
  const prompts = new Map();
  const chatMetadata = {};
  const extSettings = {};
  const chat = [
    { is_user: false, mes: '开场白。', name: '沈砚', swipe_id: 0 },
    { is_user: true, mes: '走进旧书店。', name: '林洋', swipe_id: 0 },
    { is_user: false, mes: '沈砚抬头看你。\n<world_edit>\n+ 角色｜沈砚｜古书店掌柜\n</world_edit>', name: '沈砚', swipe_id: 0 },
  ];
  const ctx = {
    chatMetadata,
    chat,
    chatId: 'v502_runtime',
    getCurrentChatId: () => 'v502_runtime',
    extensionSettings: extSettings,
    isGenerating: () => false,
    event_types: {
      GENERATION_AFTER_COMMANDS: 'generation_after_commands',
      MESSAGE_SENT: 'message_sent',
      MESSAGE_RECEIVED: 'message_received',
      GENERATION_ENDED: 'generation_ended',
      MESSAGE_SWIPED: 'message_swiped',
      MESSAGE_EDITED: 'message_edited',
      MESSAGE_DELETED: 'message_deleted',
      CHAT_CHANGED: 'chat_changed',
      CHAT_LOADED: 'chat_loaded',
      CHAT_CREATED: 'chat_created',
      PERSONA_CHANGED: 'persona_changed',
      CHARACTER_MESSAGE_RENDERED: 'character_message_rendered',
    },
    extension_prompt_types: { NONE: -1, IN_PROMPT: 0, IN_CHAT: 1, BEFORE_PROMPT: 2 },
    eventSource: {
      on(ev, cb) { listeners.set(ev, [...(listeners.get(ev) || []), cb]); },
      removeListener(ev, cb) { listeners.set(ev, (listeners.get(ev) || []).filter((x) => x !== cb)); },
    },
    accountStorage: {
      getItem: (k) => (k in extSettings ? extSettings[k] : null),
      setItem: (k, v) => { extSettings[k] = v; },
    },
    setExtensionPrompt(key, value, pos, depth, scan) {
      prompts.set(key, { value, pos, depth, scan });
    },
    saveMetadata() {},
    saveSettingsDebounced() {},
  };
  const emit = async (name, ...args) => {
    const ev = ctx.event_types[name] || name;
    for (const cb of [...(listeners.get(ev) || [])]) await cb(...args);
  };

  const rt = createWorldBaseV4Runtime({ getST: () => ({ getContext: () => ctx }), win: rtEnv.win, doc: rtEnv.doc });
  rt.activate();
  await emit('MESSAGE_RECEIVED', 2, 'normal');
  const shen0 = Object.values(rt.getState().entities).find((e) => e.name === '沈砚');
  assert.ok(shen0, 'floor #2 created 沈砚');

  // 1) addGoal MUST NOT advance basisFloorIndex or wipe patches; regenerating floor #2 auto-completes goal
  const opsBeforeGoal = chatMetadata[KEYS.CHAT_OPS];
  assert.equal(opsBeforeGoal.basisFloorIndex, -1);
  assert.equal(opsBeforeGoal.patchOrder.length, 1);
  rt.actions.addGoal({ kind: 'modify', target: '沈砚', text: '补写沈砚的左手旧疤' });
  const opsAfterGoal = chatMetadata[KEYS.CHAT_OPS];
  assert.equal(opsAfterGoal.basisFloorIndex, -1, 'addGoal must NOT bump basisFloorIndex');
  assert.equal(opsAfterGoal.patchOrder.length, 1, 'addGoal must NOT wipe patches');
  assert.ok((prompts.get(SLOTS.DIRECTOR_D0)?.value || '').includes('补写沈砚的左手旧疤'), 'd0 must contain active goal action checklist');

  // Toggle goal done -> undone prunes GOAL_PROGRESS so replay does not re-check it
  chat[2] = {
    is_user: false,
    mes: '重生后的回复。\n<world_edit>\n+ 角色｜沈砚｜古书店掌柜\n~ 角色｜沈砚｜追加:左手虎口有旧疤；情绪:警惕；伤势:右腕擦伤；装束:深灰长衫；持物:钢笔,怀表\n</world_edit>',
    name: '沈砚',
    swipe_id: 1,
  };
  await emit('MESSAGE_RECEIVED', 2, 'regenerate');
  const g1 = Object.values(rt.getState().goals)[0];
  assert.equal(g1.done, true, 'modify goal should auto-complete after regen');
  const shenRegen = Object.values(rt.getState().entities).find((e) => e.name === '沈砚');
  assert.ok(shenRegen.canon.summary.includes('左手虎口有旧疤'));
  assert.equal(shenRegen.state.fields.mood, '警惕');
  assert.equal(shenRegen.state.fields.condition, '右腕擦伤');
  assert.equal(shenRegen.state.fields.outfit, '深灰长衫');
  assert.deepEqual(shenRegen.state.inventory, ['钢笔', '怀表']);

  // 2) archiveView renders mood/condition/outfit and omits empty duplicate general location/holding inputs
  const archHtml = archiveView.render({
    state: rt.getState(),
    opsLog: chatMetadata[KEYS.CHAT_OPS],
    uiState: { archiveSelectedId: shenRegen.id },
  });
  assert.ok(archHtml.includes('data-arch-sf="mood"') && archHtml.includes('警惕'));
  assert.ok(archHtml.includes('data-arch-sf="condition"') && archHtml.includes('右腕擦伤'));
  assert.ok(archHtml.includes('data-arch-sf="outfit"') && archHtml.includes('深灰长衫'));
  assert.ok(!archHtml.includes('data-arch-sf="location"'), 'empty duplicate location schema field must be hidden');
  assert.ok(!archHtml.includes('data-arch-sf="holding"'), 'empty duplicate holding schema field must be hidden');

  // 3) Manual edit at floor #4 sets basisFloorIndex=4 & basisFloorKey, yet regen / edit / delete+continue ALL work
  chat.push({ is_user: true, mes: '继续聊。', name: '林洋', swipe_id: 0 });
  chat.push({ is_user: false, mes: '旧第四楼。', name: '沈砚', swipe_id: 0 });
  rt.actions.saveEntityManual(shenRegen.id, { state: { ...shenRegen.state, locationText: '书店柜台' } });
  assert.equal(chatMetadata[KEYS.CHAT_OPS].basisFloorIndex, 4);
  assert.ok(chatMetadata[KEYS.CHAT_OPS].basisFloorKey, 'manual edit must anchor basisFloorKey');

  // Edit floor #4 (changed floorKey) -> must re-parse and NOT skip under_basis!
  chat[4] = {
    is_user: false,
    mes: '编辑后的第四楼。\n<world_edit>\n~ 角色｜沈砚｜情绪:恼火\n</world_edit>',
    name: '沈砚',
    swipe_id: 0,
  };
  await emit('MESSAGE_EDITED', 4);
  assert.equal(rt.getState().entities[shenRegen.id].state.fields.mood, '恼火', 'editing floor #4 after manual save must re-parse');

  // Regenerate floor #4 after another manual save -> allowUnderBasis lowers basisFloorIndex and applies cleanly
  rt.actions.saveEntityManual(shenRegen.id, { state: { ...rt.getState().entities[shenRegen.id].state, statusText: '站立' } });
  chat[4] = {
    is_user: false,
    mes: '重生成的第四楼。\n<world_edit>\n~ 角色｜沈砚｜情绪:平静\n</world_edit>',
    name: '沈砚',
    swipe_id: 1,
  };
  await emit('MESSAGE_RECEIVED', 4, 'regenerate');
  assert.equal(rt.getState().entities[shenRegen.id].state.fields.mood, '平静', 'regenerating floor #4 after manual save must apply');
  assert.equal(chatMetadata[KEYS.CHAT_OPS].basisFloorIndex, 3, 'allowUnderBasis must lower basisFloorIndex below floor #4');

  // Delete back to floor #2 then add new AI floor #4 -> still applies cleanly
  chat.pop();
  await emit('MESSAGE_DELETED');
  chat.push({
    is_user: false,
    mes: '删除后重续第四楼。\n<world_edit>\n~ 角色｜沈砚｜装束:湿雨衣\n</world_edit>',
    name: '沈砚',
    swipe_id: 2,
  });
  // 4) GENERATION_ENDED fallback consumes unconsumed floor #4 idempotently (even without MESSAGE_RECEIVED)
  await emit('GENERATION_ENDED');
  assert.equal(rt.getState().entities[shenRegen.id].state.fields.outfit, '湿雨衣', 'GENERATION_ENDED must consume unconsumed floor #4');
  const patchCountBeforeDup = Object.keys(chatMetadata[KEYS.CHAT_OPS].patches[Object.keys(chatMetadata[KEYS.CHAT_OPS].patches)[0]]?.ops || []).length;
  await emit('GENERATION_ENDED');
  const patchCountAfterDup = Object.keys(chatMetadata[KEYS.CHAT_OPS].patches[Object.keys(chatMetadata[KEYS.CHAT_OPS].patches)[0]]?.ops || []).length;
  assert.equal(patchCountAfterDup, patchCountBeforeDup, 'repeated GENERATION_ENDED must be idempotent');

  // 5) Dashboard triage: missing <world_edit> with active goal warns clearly; unconsumed <world_edit> shows reparse button
  rt.actions.addGoal({ kind: 'auto', text: '确立后院秘密通道' });
  chat.push({ is_user: true, mes: '问后院。', name: '林洋', swipe_id: 0 });
  chat.push({ is_user: false, mes: '普通回复没有写入区块。', name: '沈砚', swipe_id: 0 });
  await emit('MESSAGE_RECEIVED', 6, 'normal');
  const dashMissingHtml = dashboardView.render({
    state: rt.getState(),
    opsLog: chatMetadata[KEYS.CHAT_OPS],
    chatMessages: chat,
    uiState: {},
    uiPrefs: { mainApiAutoEdit: true },
  });
  assert.ok(dashMissingHtml.includes('主 API 未输出 <world_edit> 区块') || dashMissingHtml.includes('主 API 未输出 &lt;world_edit&gt; 区块'));
  assert.ok(dashMissingHtml.includes('仍有设定方向待落实'));

  chat.push({ is_user: true, mes: '再问。', name: '林洋', swipe_id: 0 });
  chat.push({
    is_user: false,
    mes: '漏读楼层。\n<world_edit>\n~ 角色｜沈砚｜情绪:惊喜\n</world_edit>',
    name: '沈砚',
    swipe_id: 0,
  });
  const dashUnreadHtml = dashboardView.render({
    state: rt.getState(),
    opsLog: chatMetadata[KEYS.CHAT_OPS],
    chatMessages: chat,
    uiState: {},
    uiPrefs: { mainApiAutoEdit: true },
  });
  assert.ok(dashUnreadHtml.includes('读取本楼写入') && dashUnreadHtml.includes('dash:reparse_latest'));
  const reparseRes = rt.actions.reparseLatestFloor();
  assert.equal(reparseRes.ok, true);
  assert.equal(rt.getState().entities[shenRegen.id].state.fields.mood, '惊喜');
  // Re-running reparseLatestFloor is idempotent (still 1 mood patch, no crash)
  const reparseRes2 = rt.actions.reparseLatestFloor();
  assert.equal(reparseRes2.ok, true);
  assert.equal(rt.getState().entities[shenRegen.id].state.fields.mood, '惊喜');

  rt.teardown();
});

console.log(`ALL PASSED (${passed} tests)`);
