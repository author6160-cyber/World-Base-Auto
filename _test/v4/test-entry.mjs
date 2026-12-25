import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SLOTS, WB4_VERSION } from '../../src/core/constants.js';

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
    innerHTML: '',
    textContent: '',
    value: '',
    scrollTop: 0,
    parentNode: null,
    style: {
      setProperty(k, v) { styleProps.set(k, String(v)); },
      getPropertyValue(k) { return styleProps.get(k) || ''; },
      right: '',
      bottom: '',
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
    querySelector() { return null; },
    querySelectorAll() { return []; },
    get children() { return children; },
    getBoundingClientRect() { return { bottom: 720, top: 0, left: 0, right: 390 }; },
  };
  return el;
}

function makeMockEnv() {
  const byId = new Map();
  const doc = {
    _byId: byId,
    visibilityState: 'visible',
    head: null,
    body: null,
    createElement(tag) { return makeMockElement(tag, doc); },
    getElementById(id) { return byId.get(id) || null; },
    querySelector(sel) {
      if (sel === '#sheld') return sheld;
      return null;
    },
    querySelectorAll() { return []; },
    addEventListener() {},
    removeEventListener() {},
  };
  doc.head = makeMockElement('head', doc);
  doc.body = makeMockElement('body', doc);

  const sheld = makeMockElement('div', doc);
  sheld.id = 'sheld';
  doc.body.appendChild(sheld);

  const menu = makeMockElement('div', doc);
  menu.id = 'extensionsMenu';
  doc.body.appendChild(menu);

  const extSettings = makeMockElement('div', doc);
  extSettings.id = 'extensions_settings2';
  doc.body.appendChild(extSettings);

  class MockResizeObserver {
    observe() {}
    disconnect() {}
  }

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    document: doc,
    visualViewport: {
      addEventListener() {},
      removeEventListener() {},
    },
    ResizeObserver: MockResizeObserver,
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: true }),
  };

  const prompts = new Map();
  const eventMap = new Map();
  const chat = [
    { is_user: true, mes: '打开旧档案袋查看名单' },
    {
      is_user: false,
      mes: '她抽出了发黄的档案。\n<world_edit>\n+ 人物｜李明｜旧厂会计\n</world_edit>',
    },
  ];
  const ctx = {
    chatId: 'entry-test-chat',
    getCurrentChatId: () => 'entry-test-chat',
    chat,
    chatMetadata: {},
    extensionSettings: {},
    eventTypes: {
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
    eventSource: {
      on(ev, cb) { eventMap.set(ev, [...(eventMap.get(ev) || []), cb]); },
      removeListener(ev, cb) { eventMap.set(ev, (eventMap.get(ev) || []).filter((x) => x !== cb)); },
    },
    saveMetadata: async () => {},
    saveSettingsDebounced: () => {},
    setExtensionPrompt(key, value, pos, depth, scan) {
      prompts.set(key, { value, pos, depth, scan });
    },
  };

  return {
    win,
    doc,
    prompts,
    chat,
    st: { getContext: () => ctx },
  };
}

console.log('test-entry.mjs:');

const prevNoAutoBoot = globalThis.__WB4_EXT_NO_AUTOBOOT;
const prevST = globalThis.SillyTavern;
globalThis.__WB4_EXT_NO_AUTOBOOT = true;
const entry = await import('../../index.js');

try {
  await test('manifest.json matches v4.4.6 contract and exported hooks', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
    assert.equal(manifest.version, '4.4.6');
    assert.equal(manifest.version, WB4_VERSION);
    assert.equal(manifest.js, 'index.js');
    assert.equal(manifest.css, 'style.css');
    assert.equal(manifest.generate_interceptor, 'worldBaseV4Interceptor');
    assert.deepEqual(Object.keys(manifest.hooks).sort(), ['activate', 'delete', 'disable', 'enable']);
    for (const [hook, fnName] of Object.entries(manifest.hooks)) {
      assert.equal(typeof entry[fnName], 'function', `hook ${hook} -> ${fnName} must be exported function`);
    }
    assert.equal(typeof entry.worldBaseV4Interceptor, 'function');
    assert.equal(globalThis.worldBaseV4Interceptor, entry.worldBaseV4Interceptor);
  });

  await test('style.css imports src/ui/theme.css?v=4.4.6 and hides legacy <world_edit>', () => {
    const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
    assert.ok(css.includes("@import url('./src/ui/theme.css?v=4.4.6');"), 'style.css must import theme.css?v=4.4.6');
    assert.ok(css.includes('.mes_text world_edit'), 'style.css must hide legacy <world_edit>');
    assert.ok(css.includes('display: none !important;'));
  });

  await test('activate, interceptor shallow-clone stripping, onDisable, onEnable, and onDelete lifecycle', async () => {
    const env = makeMockEnv();
    globalThis.SillyTavern = env.st;

    const rt = entry.activate({ win: env.win, doc: env.doc });
    assert.ok(rt, 'activate should return runtime instance');
    assert.equal(globalThis.__worldBaseV4Ext.version, '4.4.6');
    assert.ok(env.doc.getElementById('wb4-ext-settings'), 'settings drawer should be mounted');
    assert.ok(env.doc.getElementById('wb4-ext-menu-wrap'), 'wand menu item should be mounted');
    assert.ok(env.doc.getElementById('wb4-hud-ball'), 'floating HUD ball should be mounted');

    const originalAiMsg = env.chat[1];
    const clonedChat = [...env.chat];
    await globalThis.worldBaseV4Interceptor(clonedChat, 4096, () => {}, 'normal');

    // Original message object must remain untouched; interceptor shallow-clones stripped message
    assert.ok(originalAiMsg.mes.includes('<world_edit>'), 'original message must not be mutated');
    assert.notEqual(clonedChat[1], originalAiMsg, 'stripped message should be shallow-cloned');
    assert.ok(!clonedChat[1].mes.includes('<world_edit>'), 'cloned message must strip legacy <world_edit>');
    assert.ok(env.prompts.has(SLOTS.RULES_TOP), 'RULES_TOP slot should be injected');

    // Disable tears down DOM, clears slots, and removes global debug handle
    entry.onDisable();
    assert.equal(env.doc.getElementById('wb4-ext-settings'), null);
    assert.equal(env.doc.getElementById('wb4-ext-menu-wrap'), null);
    assert.equal(env.doc.getElementById('wb4-hud-ball'), null);
    assert.equal(globalThis.__worldBaseV4Ext, undefined);
    for (const slot of Object.values(SLOTS)) {
      assert.equal(env.prompts.get(slot)?.value || '', '', `slot ${slot} must be cleared on disable`);
    }

    // Re-enable and delete cleanly
    const rt2 = entry.onEnable();
    assert.ok(rt2);
    assert.equal(globalThis.__worldBaseV4Ext.version, '4.4.6');
    // Note: onEnable() uses default globalThis.document when called without args;
    // verify teardown via onDelete() leaves global state clean either way.
    entry.onDelete();
    assert.equal(globalThis.__worldBaseV4Ext, undefined);
  });
} finally {
  entry.teardownExtension();
  if (prevST === undefined) delete globalThis.SillyTavern;
  else globalThis.SillyTavern = prevST;
  if (prevNoAutoBoot === undefined) delete globalThis.__WB4_EXT_NO_AUTOBOOT;
  else globalThis.__WB4_EXT_NO_AUTOBOOT = prevNoAutoBoot;
}

console.log(`  Passed ${passed} tests.`);
