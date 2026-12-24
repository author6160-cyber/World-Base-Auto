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
import { migrateV3PortableJson } from '../../src/core/migrate-v3.js';
import { setDirectorNote } from '../../src/director/director.js';
import { runSchedulePipeline } from '../../src/scheduler/injector.js';
import { createDefaultSubApiConfig } from '../../src/subapi/client.js';
import { createDefaultUiPrefs, diffLinesSimple, escapeHtml } from '../../src/ui/dom.js';
import { renderFloorCapsuleHtml } from '../../src/ui/hud.js';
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

await test('1. XSS security audit across all 9 views and floor micro-capsule', () => {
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
    legacyInfo: { found: true, chatKeys: ['sjda_base'], globalKeys: [] },
    chatMessages: [{ is_user: true, mes: 'hi' }],
    scheduleResult,
    uiState: {
      archiveSelectedId: 'e_xss',
      expandedChapters: { ch1: true },
      graphSelectedId: 'e_xss',
      reviewSubTab: 'pending',
    },
  };

  const outputs = [
    ['dashboard', dashboardView.render(viewCtx)],
    ['archive', archiveView.render(viewCtx)],
    ['graph', graphView.render(viewCtx)],
    ['chronicle', chronicleView.render(viewCtx)],
    ['review-pending', reviewView.render(viewCtx)],
    ['review-timeline', reviewView.render({ ...viewCtx, uiState: { ...viewCtx.uiState, reviewSubTab: 'timeline' } })],
    ['xray', xrayView.render(viewCtx)],
    ['workshop', workshopView.render(viewCtx)],
    ['director', directorView.render(viewCtx)],
    ['settings', settingsView.render(viewCtx)],
    ['capsule', renderFloorCapsuleHtml('fk1', 1, { status: 'refused', refusalReason: xss, summaries: [xss] }, { expanded: true })],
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

await test('3. graph layout & SVG rendering on empty, filtered, and real 26-entity 东北纺织厂1998', () => {
  const emptyLayout = graphView.computeGraphLayout(createEmptyState());
  assert.equal(emptyLayout.nodes.length, 0);
  assert.ok(graphView.renderGraphSvg(createEmptyState(), emptyLayout).includes('暂无节点'));

  const raw = JSON.parse(fs.readFileSync(path.join(ROOT, '_docs/样例-东北纺织厂1998.json'), 'utf8'));
  const { state } = migrateV3PortableJson(raw);
  const fullLayout = graphView.computeGraphLayout(state, { filter: 'all', width: 760, height: 440 });
  assert.equal(fullLayout.nodes.length, 26);
  assert.equal(fullLayout.edges.length, 10);
  for (const n of fullLayout.nodes) {
    assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y), 'node coords must be finite');
  }
  const svg = graphView.renderGraphSvg(state, fullLayout, fullLayout.nodes[0].id, 1.2);
  assert.ok(svg.startsWith('<svg') && svg.includes('</svg>'));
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

await test('6. end-to-end runtime/app.js: activate, shallow-clone interceptor, MESSAGE_RECEIVED extract, MESSAGE_DELETED rollback, teardown', async () => {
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
  const origAiMes = '老周坐在屋里。\n<world_edit>\n+ 人物｜假路人｜测试\n</world_edit>';
  const chat = [
    { is_user: true, mes: '我去见老周', swipe_id: 0 },
    { is_user: false, mes: origAiMes, swipe_id: 0 },
  ];
  const globalStore = {
    [KEYS.GLOBAL_SUBAPI]: JSON.stringify({
      ...createDefaultSubApiConfig(),
      enabled: true,
      primary: {
        ...createDefaultSubApiConfig().primary,
        backend: 'custom_openai',
        baseUrl: 'https://mock.test/v1',
        model: 'flash',
      },
    }),
  };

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

  const runtime = createWorldBaseV4Runtime({
    getST: () => fakeST,
    win: env.win,
    doc: env.doc,
    autosaveDelay: 20,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        choices: [{
          finish_reason: 'stop',
          message: {
            content: JSON.stringify({
              scene: { locationName: '茶楼', presentNames: ['老周'] },
              ops: [{ op: 'entity_patch_state', target: '老周', patch: { statusText: '喝茶压惊' } }],
            }),
          },
        }],
      }),
    }),
  });

  runtime.activate();
  assert.ok(env.doc.getElementById('wb4-ext-menu-wrap'), 'Wand menu mounted');
  assert.ok(env.doc.getElementById('wb4-ext-settings'), 'Settings drawer mounted');

  // interceptor 必须浅克隆去除旧版 <world_edit>，且不改原始 ctx.chat[1].mes
  const clonedChat = [...chat];
  await runtime.interceptor(clonedChat);
  assert.ok(!clonedChat[1].mes.includes('<world_edit>'), 'interceptor prompt copy must strip <world_edit>');
  assert.ok(chat[1].mes.includes('<world_edit>'), 'original ctx.chat[1].mes MUST remain untouched');
  assert.equal(injections[SLOTS.RULES_TOP].scan, false);
  assert.equal(injections[SLOTS.SCENE_D1].scan, false);

  // MESSAGE_RECEIVED 触发异步副 API 提取并写入状态
  for (const cb of listeners.get('message_received') || []) await cb(1);
  assert.equal(runtime.getState().entities.ent_zhou.state.statusText, '喝茶压惊');

  // MESSAGE_DELETED 触发回滚
  chat.pop();
  for (const cb of listeners.get('message_deleted') || []) cb();
  assert.equal(runtime.getState().entities.ent_zhou.state.statusText, '', 'deleted floor state MUST roll back');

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

await test('7. shell.js preserves persistent nav DOM and bottom nav scrollLeft across tab switches and rerenders', () => {
  const env = makeMockHostEnv(640);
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

  shell.open('dashboard');
  const panel = env.doc.getElementById('wb4-panel');
  const shellEl = panel.children.find((c) => c.classList.contains('wb4-shell'));
  const workspaceEl = shellEl.children.find((c) => c.classList.contains('wb4-workspace'));
  const navBefore = workspaceEl.children.find((c) => c.classList.contains('wb4-nav'));
  const mainEl = workspaceEl.children.find((c) => c.classList.contains('wb4-main'));
  assert.ok(navBefore && mainEl);

  navBefore.scrollLeft = 260;
  navBefore.clientWidth = 370;
  navBefore.scrollWidth = 760;
  navBefore.getBoundingClientRect = () => ({ left: 0, right: 370, top: 580, bottom: 636, width: 370, height: 56 });
  for (const btn of navBefore.children) {
    const id = btn.getAttribute('data-wb4-nav-id');
    if (id === 'settings') {
      // Fully visible inside [0..370] -> scrollLeft MUST stay 260
      btn.getBoundingClientRect = () => ({ left: 120, right: 200, top: 586, bottom: 626, width: 80, height: 40 });
    } else if (id === 'workshop') {
      // Clipped on right edge [330..410] -> scrollLeft MUST nudge right (> 260)
      btn.getBoundingClientRect = () => ({ left: 330, right: 410, top: 586, bottom: 626, width: 80, height: 40 });
    } else {
      btn.getBoundingClientRect = () => ({ left: 0, right: 80, top: 586, bottom: 626, width: 80, height: 40 });
    }
  }

  mainEl.scrollTop = 180;
  // Same-tab rerender keeps main.scrollTop and nav.scrollLeft intact
  shell.rerender();
  assert.equal(workspaceEl.children.find((c) => c.classList.contains('wb4-nav')), navBefore);
  assert.equal(mainEl.scrollTop, 180);
  assert.equal(navBefore.scrollLeft, 260);

  // Switch to already-visible tab -> nav DOM reused, nav.scrollLeft stays 260, main.scrollTop resets to 0
  shell.open('settings');
  const navAfter = workspaceEl.children.find((c) => c.classList.contains('wb4-nav'));
  assert.equal(navAfter, navBefore, 'nav DOM MUST be reused, never recreated');
  assert.equal(navAfter.scrollLeft, 260, 'visible tab switch MUST NOT reset nav.scrollLeft');
  assert.equal(mainEl.scrollTop, 0, 'tab switch MUST reset main.scrollTop to 0');

  // Switch to clipped tab -> nav.scrollLeft nudges right (260 + (410 - 370) + 12 = 312)
  shell.open('workshop');
  assert.equal(navAfter.scrollLeft, 312, 'clipped tab switch should nudge nav.scrollLeft into view');

  shell.teardown();
});

console.log(`ALL PASSED (${passed} tests)`);
