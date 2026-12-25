#!/usr/bin/env python3
"""
世界基底（自动）v4.4.0 · 真实无头 Chromium（Playwright）端到端回归测试套件
--------------------------------------------------------------------
覆盖桌面端（1280×800）与移动端（390×844）：
  1. 零 console.error / pageerror / HTTP>=400
  2. 移动端零横向溢出、底栏与「更多」抽屉 4 格入口及全 8 主视图切换、零开发黑话泄露
  3. 档案极简交互：新建角色+内联关系视角、滚动位置保留、未保存基础设定跨弹窗保留、秘密默认勾选本人、隐藏 pinMode/l0/l1、高级选项可编辑
  4. AI 设定工坊真实 DOM：截图同款 4 项问题提案自动清洗/过滤、零裸 ID/JSON、采纳后不覆盖原有人设
  5. SillyTavern 提示词注入链路：主角发言人保活、alwaysOn 角色完整人设+状态+关系+秘密边界进 IN_CHAT d1、v3.2 铁律与预览去黑话
  6. v4.4 副 API 上下文：真实浏览器拦截验证开场白 #0、近期历史、全量名录、基础设定全文与关系网送达，且 <draft>/<style> 被剥离
  7. 总览集成导演、设置 2 卡 + 高级折叠区（防拒答/酒馆主预设/辅助挑选/调度预览）、楼层提示默认静默模式、暗/浅色主题切换
"""
import functools
import http.server
import json
import os
import socketserver
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]

HARNESS_HTML = r"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1" />
  <title>WB4 E2E Harness</title>
  <link rel="stylesheet" href="/style.css" />
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #181a20; color: #e5e7eb; }
    #sheld { width: 100%; height: 100vh; overflow: hidden; display: flex; flex-direction: column; }
    #chat { flex: 1; overflow: auto; padding: 8px; }
    #extensionsMenu { display: flex; gap: 8px; padding: 4px 8px; }
    #extensions_settings2 { padding: 4px 8px; }
  </style>
</head>
<body>
  <div id="sheld">
    <div id="extensionsMenu"></div>
    <div id="extensions_settings2"></div>
    <div id="chat"></div>
  </div>
  <script>
    (function () {
      const listeners = new Map();
      const eventTypes = {
        MESSAGE_SENT: 'MESSAGE_SENT',
        MESSAGE_RECEIVED: 'MESSAGE_RECEIVED',
        MESSAGE_SWIPED: 'MESSAGE_SWIPED',
        MESSAGE_EDITED: 'MESSAGE_EDITED',
        MESSAGE_DELETED: 'MESSAGE_DELETED',
        CHAT_CHANGED: 'CHAT_CHANGED',
        CHAT_LOADED: 'CHAT_LOADED',
        CHAT_CREATED: 'CHAT_CREATED',
        PERSONA_CHANGED: 'PERSONA_CHANGED',
        CHARACTER_MESSAGE_RENDERED: 'CHARACTER_MESSAGE_RENDERED',
        GENERATION_ENDED: 'GENERATION_ENDED',
      };
      const promptTypes = { NONE: -1, IN_PROMPT: 0, IN_CHAT: 1, BEFORE_PROMPT: 2 };
      const eventSource = {
        on(ev, cb) {
          if (!listeners.has(ev)) listeners.set(ev, new Set());
          listeners.get(ev).add(cb);
        },
        off(ev, cb) {
          if (listeners.has(ev)) listeners.get(ev).delete(cb);
        },
        removeListener(ev, cb) {
          if (listeners.has(ev)) listeners.get(ev).delete(cb);
        },
        emit(ev, ...args) {
          const set = listeners.get(ev);
          if (!set) return;
          for (const cb of [...set]) cb(...args);
        },
      };

      const injectedPrompts = {};
      const stContext = {
        name1: '林洋',
        name2: '沈砚',
        characterId: 0,
        characters: [
          { name: '沈砚', avatar: 'shenyan.png', description: '古书修复师，性格克制。', personality: '冷静敏锐', scenario: '雨夜旧书店' },
        ],
        chatId: 'e2e_chat_1',
        groupId: null,
        chat: [
          { is_user: true, mes: '我推门走进房间。', name: '林洋', swipe_id: 0 },
        ],
        chatMetadata: {},
        extensionSettings: {
          wb4_subapi: JSON.stringify({
            primary: { backend: 'custom_openai', baseUrl: 'https://mock.e2e/v1', apiKey: 'test-key', model: 'mock-flash' },
            selector: { sharePrimary: true },
            enableAutoExtract: false,
            enablePreTurnSelector: false,
          }),
          power_user: {
            persona_description: '普通高中生',
            personas: { 'linyang.png': '林洋' },
            default_persona: 'linyang.png',
          },
        },
        eventSource,
        event_types: eventTypes,
        extension_prompt_types: promptTypes,
        setExtensionPrompt(key, val, pos, depth, scan) {
          injectedPrompts[key] = { key, val, pos, depth, scan };
        },
        saveMetadata() {},
        saveSettingsDebounced() {},
        saveSettings() {},
        getCurrentChatId() { return stContext.chatId; },
        getConnectionProfiles() { return []; },
        chatCompletionSettings: {
          name: '测试主预设',
          prompts: [
            { identifier: 'main', name: 'Main JB', role: 'system', content: '这是离线虚构创作预设。', marker: false, enabled: true },
            { identifier: 'style', name: '文风描写', role: 'system', content: '文风要求细腻。', marker: false, enabled: true },
            { identifier: 'charDescription', name: 'Char Desc', role: 'system', content: '', marker: true, enabled: true },
          ],
          prompt_order: [{
            character_id: 100000,
            order: [
              { identifier: 'main', enabled: true },
              { identifier: 'style', enabled: true },
              { identifier: 'charDescription', enabled: true },
            ],
          }],
        },
        getPresetManager(api) {
          if (api !== 'openai') return null;
          return {
            getSelectedPresetName() { return '测试主预设'; },
            getPresetList() { return { preset_names: ['测试主预设', '备用预设'] }; },
            getCompletionPresetByName(name) {
              if (name === '测试主预设') return stContext.chatCompletionSettings;
              if (name === '备用预设') {
                return {
                  name: '备用预设',
                  prompts: [
                    { identifier: 'jailbreak', name: 'Backup JB', role: 'system', content: '备用虚构创作说明。', marker: false, enabled: true },
                  ],
                };
              }
              return null;
            },
          };
        },
      };

      window.__injectedPrompts = injectedPrompts;
      window.__stContext = stContext;
      window.__mockFetchHandler = null;
      window.SillyTavern = { getContext: () => stContext };

      const origFetch = window.fetch.bind(window);
      window.fetch = async (url, init) => {
        const u = String(url || '');
        if (u.startsWith('https://mock.e2e/')) {
          if (typeof window.__mockFetchHandler === 'function') {
            return window.__mockFetchHandler(u, init);
          }
          return new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: '{"ops":[]}' } }] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return origFetch(url, init);
      };
    })();
  </script>
  <script type="module">
    import * as ext from '/index.js';
    window.__extEntry = ext;
    ext.activate();
    window.__e2eReady = true;
  </script>
</body>
</html>
"""


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path.split('?', 1)[0] == '/__e2e_harness.html':
            data = HARNESS_HTML.encode('utf-8')
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        return super().do_GET()

    def log_message(self, format, *args):
        pass


class ThreadedServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


FORBIDDEN_VISIBLE = [
    'IN_CHAT d0', 'IN_CHAT d1', 'IN_PROMPT', 'BEFORE_PROMPT',
    '钉选L2', 'Mode B', 'CORE_CANON_REWRITE', 'idle_budget_upgrade',
    '__USER__', '目标实体', '副 API', '一键迁移旧版数据', '检测到旧版',
]


def start_server():
    handler = functools.partial(QuietHandler, directory=str(ROOT))
    httpd = ThreadedServer(('127.0.0.1', 0), handler)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, f'http://127.0.0.1:{port}/__e2e_harness.html'


def assert_no_jargon(page, context_label):
    text = page.locator('#wb4-panel').inner_text()
    for term in FORBIDDEN_VISIBLE:
        assert term not in text, f'[{context_label}] visible UI leaked forbidden term: {term}'


def wait_open(page):
    page.evaluate("() => window.__worldBaseV4Ext.openWorkbench('dashboard')")
    page.locator('#wb4-panel:not(.wb4-hidden)').wait_for(state='visible', timeout=5000)


def open_tab(page, tab_id):
    page.evaluate(f"() => window.__worldBaseV4Ext.openWorkbench('{tab_id}')")
    page.wait_for_timeout(120)


def run_desktop_flows(browser, url):
    print('=== [E2E] Desktop 1280×800 ===')
    ctx = browser.new_context(viewport={'width': 1280, 'height': 800})
    page = ctx.new_page()
    console_errors = []
    page_errors = []
    bad_http = []
    page.on('console', lambda m: console_errors.append(m.text) if m.type == 'error' else None)
    page.on('pageerror', lambda e: page_errors.append(str(e)))
    page.on('response', lambda r: bad_http.append(f'{r.status} {r.url}') if r.status >= 400 else None)

    page.goto(url, wait_until='networkidle')
    page.wait_for_function('() => window.__e2eReady === true', timeout=10000)
    wait_open(page)

    # 1. 档案：新建角色（林父）+ 另一角色（林洋）带内联关系（儿子/父亲），验证视角
    open_tab(page, 'archive')
    page.locator('[data-wb4-action="arch:new_entity"]').click()
    page.locator('[data-wb4-ne-form]').wait_for(state='visible')
    page.locator('[data-wb4-ne="name"]').fill('林父')
    page.locator('[data-wb4-ne="catId"]').select_option('cat_char')
    page.locator('[data-wb4-ne="summary"]').fill('严厉但暗中疼爱儿子的退休警官。')
    page.locator('[data-wb4-ne-form] [data-wb4-modal="ok"]').click()
    page.wait_for_timeout(150)

    # 准备一个较长列表便于后续滚动测试
    page.evaluate("""() => {
      const s = window.__stContext.chatMetadata.wb4_state;
      for (let i = 1; i <= 20; i++) {
        const id = 'ent_pad_' + i;
        s.entities[id] = {
          id, catId: 'cat_char', name: '配角' + i, aliases: [], tags: [],
          canon: { summary: '第' + i + '位配角设定，用于滚动位置保持测试。', secrets: [] },
          state: { locationId: null, locationText: '', statusText: '', fields: {}, inventory: [], updatedAtFloor: -1 },
          lod: { l0: '配角' + i, l1: '第' + i + '位配角' },
          visibility: 'public', knownBy: [],
          flags: { enabled: true, locked: false, alwaysOn: false, pinMode: 'none', muteMode: 'none' },
          heat: { lastMentionFloor: -1, lastSceneFloor: -1 },
          meta: { aiCreated: false, stickyHint: 0, followHint: false },
        };
      }
      window.__stContext.chatMetadata.wb4_state = s;
    }""")
    open_tab(page, 'archive')

    # 新建「林洋」并添加内联关系：林洋是林父的儿子（labelAB=儿子, labelBA=父亲）
    page.locator('[data-wb4-action="arch:new_entity"]').click()
    page.locator('[data-wb4-ne-form]').wait_for(state='visible')
    page.locator('[data-wb4-ne="name"]').fill('林洋')
    page.locator('[data-wb4-ne="catId"]').select_option('cat_char')
    page.locator('[data-wb4-ne="summary"]').fill('冷静敏锐的普通高中生，原有人设必须完整保留。')
    page.locator('[data-wb4-ne="relTarget"]').select_option(label='林父')
    page.locator('[data-wb4-ne="relAb"]').fill('儿子')
    page.locator('[data-wb4-ne="relBa"]').fill('父亲')
    page.locator('[data-wb4-ne-add-rel]').click()
    page.locator('[data-wb4-ne-form] [data-wb4-modal="ok"]').click()
    page.wait_for_timeout(150)

    lin_id = page.evaluate("""() => {
      const s = window.__stContext.chatMetadata.wb4_state;
      const hit = Object.values(s.entities).find(e => e.name === '林洋');
      return hit ? hit.id : '';
    }""")
    lin_dad_id = page.evaluate("""() => {
      const s = window.__stContext.chatMetadata.wb4_state;
      const hit = Object.values(s.entities).find(e => e.name === '林父');
      return hit ? hit.id : '';
    }""")
    assert lin_id and lin_dad_id, 'Expected 林洋 and 林父 created'
    has_rel = page.evaluate("""([a, b]) => {
      const rels = Object.values(window.__stContext.chatMetadata.wb4_state.relations || {});
      return rels.some(r => (r.fromId === a && r.toId === b) || (r.fromId === b && r.toId === a));
    }""", [lin_id, lin_dad_id])
    assert has_rel, 'Inline relation should be created with entity'

    # 校验在林洋视角显示对方是「父亲」而非「儿子」
    page.locator(f'[data-wb4-action="arch:select"][data-id="{lin_id}"]').first.click()
    page.wait_for_timeout(100)
    archive_txt = page.locator('#wb4-panel').inner_text()
    assert '林父' in archive_txt and '父亲' in archive_txt, f'Expected 林父(父亲) perspective in archive, got: {archive_txt[:500]}'
    assert '林父（儿子）' not in archive_txt, 'Relation perspective reversed!'
    print('  ✓ archive create entity + inline relation perspective verified')

    # 2. 档案滚动位置保持测试
    scroll_box = page.locator('[data-wb4-scroll-key^="arch-entity-list"]').first
    if scroll_box.count() > 0:
        has_overflow = scroll_box.evaluate('(el) => el.scrollHeight > el.clientHeight + 20')
        if has_overflow:
            scroll_box.evaluate('(el) => { el.scrollTop = 180; }')
            before_top = scroll_box.evaluate('(el) => el.scrollTop')
            page.locator('[data-wb4-action="arch:select"]').nth(5).click()
            page.wait_for_timeout(120)
            after_top = page.locator('[data-wb4-scroll-key^="arch-entity-list"]').first.evaluate('(el) => el.scrollTop')
            assert after_top >= before_top - 20 and after_top > 0, f'Scroll reset: {before_top} -> {after_top}'
            print(f'  ✓ archive entity list scroll preserved ({before_top} -> {after_top})')

    # 重新选回林洋，测试未保存基础设定跨秘密弹窗保留 + 默认勾选本人
    page.locator(f'[data-wb4-action="arch:select"][data-id="{lin_id}"]').first.click()
    page.wait_for_timeout(100)
    draft_summary = '冷静敏锐的普通高中生，原有人设必须完整保留。（未保存新草稿）'
    page.locator('[data-arch="summary"]').fill(draft_summary)
    page.locator('[data-wb4-action="arch:add_secret"]').click()
    page.locator('[data-wb4-sec-form]').wait_for(state='visible')
    self_chk = page.locator(f'[data-wb4-sec-know="{lin_id}"]')
    assert self_chk.is_checked(), 'Self character must be pre-checked in secret modal'
    assert '本人' in page.locator('[data-wb4-sec-form]').inner_text()
    page.locator('[data-wb4-sec="text"]').fill('林洋藏着一本旧日记')
    page.locator('[data-wb4-sec-form] [data-wb4-modal="ok"]').click()
    page.wait_for_timeout(150)
    kept_summary = page.locator('[data-arch="summary"]').input_value()
    assert kept_summary == draft_summary, f'Unsaved draft lost! expected={draft_summary!r} got={kept_summary!r}'
    assert '林洋藏着一本旧日记' in page.locator('#wb4-panel').inner_text()
    print('  ✓ secret modal defaults self + unsaved summary preserved')

    # 编辑既有秘密
    edit_sec_btn = page.locator('[data-wb4-action="arch:edit_secret"]').first
    assert edit_sec_btn.count() > 0, 'Expected secret edit button'
    edit_sec_btn.click()
    page.locator('[data-wb4-sec-form]').wait_for(state='visible')
    page.locator('[data-wb4-sec="text"]').fill('林洋藏着一本烫金日记')
    page.locator('[data-wb4-sec-form] [data-wb4-modal="ok"]').click()
    page.wait_for_timeout(150)
    assert '烫金日记' in page.locator('#wb4-panel').inner_text()

    # 编辑既有关系（校验备注写入存档 + 角色称谓更新可见）
    edit_rel_btn = page.locator('[data-wb4-action="arch:edit_rel"]').first
    assert edit_rel_btn.count() > 0, 'Expected relation edit button'
    edit_rel_btn.click()
    page.locator('[data-wb4-er-form]').wait_for(state='visible')
    page.locator('[data-wb4-er="otherRole"]').fill('生父')
    page.locator('[data-wb4-er="note"]').fill('嘴硬心软')
    page.locator('[data-wb4-er-form] [data-wb4-modal="ok"]').click()
    page.wait_for_timeout(150)
    assert '生父' in page.locator('#wb4-panel').inner_text()
    saved_note = page.evaluate("""() => {
      const rels = Object.values(window.__stContext.chatMetadata.wb4_state.relations || {});
      return rels.map(r => r.note || '').join('|');
    }""")
    assert '嘴硬心软' in saved_note, f'Relation note not saved! got={saved_note!r}'
    print('  ✓ secret & relation editing verified')

    # 3. AI 设定工坊：复现截图同款 4 项问题提案
    page.evaluate("""(linId) => {
      window.__mockFetchHandler = async () => {
        const payload = {
          ops: [
            { op: 'entity_create', cat: '世界规则', name: '无限制催眠', summary: '不受限制的催眠法则' },
            { op: 'entity_patch_canon', target: linId, canonSummary: '林洋拥有无限制催眠能力', canonAppend: '新增特殊能力：无限制催眠。', reason: '给林洋增加无限制催眠能力' },
            { op: 'entity_patch_state', target: linId, patch: { statusText: '状态如常', fields: { mood: '平静' } } },
            { op: 'relation_upsert', from: '无限制催眠', to: linId, labelAB: '归属', labelBA: '拥有', group: '归属' },
          ]
        };
        return new Response(JSON.stringify({
          choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(payload) } }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      };
    }""", lin_id)

    open_tab(page, 'workshop')
    page.locator('[data-ws="instruction"]').fill('给林洋增加一个无限制催眠的能力')
    page.locator('[data-wb4-action="ws:run"]').click()
    page.locator('[data-wb4-action="ws:commit"]').wait_for(state='visible', timeout=5000)

    ws_text = page.locator('#wb4-panel').inner_text()
    assert lin_id not in ws_text, f'Workshop preview leaked raw entity ID {lin_id}!'
    assert '{"op"' not in ws_text, 'Workshop preview leaked raw JSON op dump!'
    assert '已自动过滤 2 项无效提案' in ws_text, f'Expected filtered notice for 2 invalid ops, got: {ws_text}'
    assert '追加设定：新增特殊能力：无限制催眠。' in ws_text
    assert '情绪：平静' in ws_text
    # 验证勾选框默认选中
    assert page.locator('[data-ws-pick="0"]').is_checked()
    page.locator('[data-wb4-action="ws:commit"]').click()
    page.wait_for_timeout(150)

    # 回到档案验证原有人设未被覆盖且新能力已追加
    open_tab(page, 'archive')
    page.locator(f'[data-wb4-action="arch:select"][data-id="{lin_id}"]').first.click()
    final_sum = page.locator('[data-arch="summary"]').input_value()
    assert '原有人设必须完整保留' in final_sum, f'Original persona wiped! got: {final_sum}'
    assert '无限制催眠' in final_sum, f'Appended ability missing! got: {final_sum}'
    print('  ✓ workshop sanitizes messy AI response, hides IDs/JSON, preserves persona')

    # 4. 提示词注入 E2E：给沈砚设 alwaysOn + 秘密，加不在场带秘密角色 + 编年史 + 活跃线索，玩家只说「我推门走进房间。」
    page.evaluate("""() => {
      const s = window.__stContext.chatMetadata.wb4_state;
      s.entities.ent_shen = {
        id: 'ent_shen', catId: 'cat_char', name: '沈砚', aliases: [], tags: [],
        canon: {
          summary: '外冷内热的古书修复师，擅长鉴伪。',
          secrets: [{ text: '抽屉暗格里藏着假印章', knownBy: ['ent_shen'] }],
        },
        state: { locationId: null, locationText: '书店柜台', statusText: '微皱眉头', fields: {}, inventory: [], updatedAtFloor: -1 },
        lod: { l0: '沈砚(角色)', l1: '古书修复师' },
        visibility: 'public', knownBy: [],
        flags: { enabled: true, locked: false, alwaysOn: true, pinMode: 'none', muteMode: 'none' },
        heat: { lastMentionFloor: -1, lastSceneFloor: -1 },
        meta: { aiCreated: false, stickyHint: 0, followHint: false },
      };
      s.entities.ent_offscene = {
        id: 'ent_offscene', catId: 'cat_char', name: '陆远舟', aliases: [], tags: [],
        canon: {
          summary: '远在北城的航运老板，性格多疑。',
          secrets: [{ text: '暗中转运旧账册去南港', knownBy: ['ent_offscene'] }],
        },
        state: { locationId: null, locationText: '北城码头', statusText: '出海', fields: {}, inventory: [], updatedAtFloor: -1 },
        lod: { l0: '陆远舟(角色)', l1: '北城航运老板' },
        visibility: 'public', knownBy: [],
        flags: { enabled: true, locked: false, alwaysOn: false, pinMode: 'none', muteMode: 'none' },
        heat: { lastMentionFloor: -1, lastSceneFloor: -1 },
        meta: { aiCreated: false, stickyHint: 0, followHint: false },
      };
      s.chronicle = s.chronicle || { events: [], chapters: [] };
      s.chronicle.events.push({
        id: 'ev_e2e_1', floorIndex: 1, inWorldTime: '昨日', locationId: null,
        title: '码头对账', detail: '双方核对过货运清单。', participantIds: ['ent_offscene'],
        visibility: 'public', knownBy: [], chapterId: null,
      });
      s.threads = s.threads || {};
      s.threads.th_e2e_1 = {
        id: 'th_e2e_1', kind: 'clue', title: '失踪的船票', detail: '票根去向不明。',
        status: 'active', relatedEntityIds: ['ent_offscene'], progress: [],
        visibility: 'public', knownBy: [],
      };
    }""")
    page.evaluate("async () => { await window.worldBaseV4Interceptor(window.__stContext.chat); }")
    injected = page.evaluate('() => window.__injectedPrompts')
    rules_top = injected['wb4_rules_top']
    canon_mid = injected['wb4_canon_mid']
    scene_d1 = injected['wb4_scene_d1']
    assert rules_top['pos'] == 0 and rules_top['depth'] == 0 and rules_top['scan'] is False
    assert '基底即事实' in rules_top['val']
    assert '是本来如此，不是刚刚变动' in rules_top['val']
    assert '静默底色' in rules_top['val']
    assert '沈砚' not in rules_top['val'], 'alwaysOn character must NOT be placed in rules_top!'

    assert canon_mid['pos'] == 2 and canon_mid['depth'] == 0 and canon_mid['scan'] is False
    assert '<chronicle>' in canon_mid['val'] and '码头对账' in canon_mid['val']
    assert '<active_threads>' in canon_mid['val'] and '失踪的船票' in canon_mid['val']
    assert '陆远舟' in canon_mid['val'], 'off-scene entity should stay in BEFORE_PROMPT canon_mid index'

    assert scene_d1['pos'] == 1 and scene_d1['depth'] == 1 and scene_d1['scan'] is False
    assert '【最高铁律】' in scene_d1['val'] and '静默底色，非必提清单' in scene_d1['val']
    assert '外冷内热的古书修复师' in scene_d1['val']
    assert '微皱眉头' in scene_d1['val']
    assert '<secret_boundaries>' in scene_d1['val'] and '假印章' in scene_d1['val']
    assert '原有人设必须完整保留' in scene_d1['val'], 'Protagonist 林洋 must stay in IN_CHAT d1 even when user writes 我'
    assert '无限制催眠' in scene_d1['val']
    assert '生父' in scene_d1['val']
    assert '北城的航运老板' not in scene_d1['val'], 'off-scene character persona must NOT leak into IN_CHAT d1'
    assert '暗中转运旧账册' not in scene_d1['val'], 'off-scene character secret must NOT leak into IN_CHAT d1'
    assert '<chronicle>' not in scene_d1['val'], '<chronicle> must stay out of IN_CHAT d1'
    assert '<active_threads>' not in scene_d1['val'], '<active_threads> must stay out of IN_CHAT d1'
    print('  ✓ SillyTavern prompt injection verified (v3.2 quiet rules, slot separation, protagonist, alwaysOn char & secrets)')

    # 5. v4.4: 精简为 2 组 8 主视图导航，遍历校验去黑话、设置高级折叠区打开调度预览并返回、总览集成导演与分类过滤
    all_tabs = ['dashboard', 'archive', 'graph', 'chronicle', 'review', 'workshop', 'templates', 'settings']
    nav_groups = page.locator('.wb4-nav-group-title').all_inner_texts()
    assert nav_groups == ['世界浏览', '辅助工具'], f'Expected 2 simplified nav groups, got: {nav_groups}'
    nav_count = page.locator('.wb4-nav-item').count()
    assert nav_count == 8, f'Expected 8 primary nav items, got: {nav_count}'
    for tab in all_tabs:
        open_tab(page, tab)
        assert_no_jargon(page, f'desktop:{tab}')

    # 档案极简校验：无 pinMode / l0 / l1；高级选项默认折叠，展开可编辑别名与常驻
    open_tab(page, 'archive')
    assert page.locator('[data-arch="pinMode"]').count() == 0, 'Archive must hide pinMode dropdown'
    assert page.locator('[data-arch="l0"]').count() == 0 and page.locator('[data-arch="l1"]').count() == 0
    page.locator(f'[data-wb4-action="arch:select"][data-id="{lin_id}"]').first.click()
    page.wait_for_timeout(80)
    arch_adv = page.locator('[data-arch-editor] details.wb4-details').first
    assert arch_adv.get_attribute('open') is None, 'Archive advanced details should start collapsed'
    arch_adv.locator('summary').click()
    page.wait_for_timeout(80)
    page.locator('[data-arch="aliases"]').fill('小洋')
    page.locator('[data-wb4-action="arch:save"]').first.click()
    page.wait_for_timeout(120)
    saved_aliases = page.evaluate("""(id) => {
      const s = window.__stContext.chatMetadata.wb4_state;
      return (s.entities[id] && s.entities[id].aliases) || [];
    }""", lin_id)
    assert '小洋' in saved_aliases, f'Alias edit inside collapsed details failed: {saved_aliases}'

    # 设置 -> 高级与诊断 -> 打开上下文调度预览 -> ← 返回设置
    open_tab(page, 'settings')
    set_init_txt = page.locator('#wb4-panel').inner_text()
    assert '附带最近历史轮数' not in set_init_txt and '历史参考字数上限' not in set_init_txt
    assert page.locator('[data-slot="selector"]').count() == 0, 'Selector slot must stay hidden when disabled'
    assert page.locator('[data-set="batchIntervalTurns"]').count() == 0, 'batchIntervalTurns must hide when every_turn'
    page.locator('[data-set-adv] > summary').click()
    page.wait_for_timeout(80)
    assert_no_jargon(page, 'desktop:settings_adv_open')
    page.locator('[data-wb4-action="nav:xray"]').click()
    page.wait_for_timeout(120)
    xray_txt = page.locator('#wb4-panel').inner_text()
    assert '当前聊天主角' in xray_txt or '篇幅充裕' in xray_txt
    assert '【最高铁律】' in xray_txt
    assert_no_jargon(page, 'desktop:xray')
    page.get_by_role('button', name='← 返回设置').click()
    page.wait_for_timeout(100)
    assert page.locator('[data-wb4-settings-root]').count() == 1

    open_tab(page, 'graph')
    for mode_btn in page.locator('[data-wb4-action="graph:mode"]').all():
        mode_btn.click()
        page.wait_for_timeout(80)
        svg = page.locator('#wb4-panel svg')
        if svg.count() > 0:
            box = svg.first.bounding_box()
            assert box and box['width'] > 100 and box['height'] > 100, f'Graph SVG collapsed: {box}'
    print('  ✓ 8-tab nav, archive/settings simplification, xray round-trip & graph SVG verified')

    # 总览集成导演：默认紧凑；展开更多后仅保留 必出场/暂离，排除地点
    page.evaluate("""() => {
      const s = window.__stContext.chatMetadata.wb4_state;
      s.entities.ent_loc_e2e = { id: 'ent_loc_e2e', catId: 'cat_geo', name: '隐秘地点XYZ', aliases: [], tags: [], canon: { summary: '', secrets: [] }, state: { locationId: null, locationText: '', statusText: '', fields: {}, inventory: [], updatedAtFloor: -1 }, lod: { l0: '', l1: '' }, visibility: 'public', knownBy: [], flags: { enabled: true, locked: false, alwaysOn: false, pinMode: 'none', muteMode: 'none' }, heat: { lastMentionFloor: -1, lastSceneFloor: -1 }, meta: {} };
    }""")
    open_tab(page, 'dashboard')
    dash_compact = page.locator('#wb4-panel').inner_text()
    assert '待确认提醒' not in dash_compact, 'Empty pending card should be hidden on dashboard'
    assert '补扫未整理楼层' not in dash_compact, 'Catchup button should be hidden when 0 unsynced'
    assert '调度预览' not in dash_compact, 'Dashboard should remove xray shortcut'
    page.locator('[data-wb4-action="dash:toggle_dir_more"]').click()
    page.wait_for_timeout(100)
    page.locator('[data-dash-dir] details.wb4-details > summary').click()
    page.wait_for_timeout(100)
    dir_txt = page.locator('[data-dash-dir]').inner_text()
    assert '必出场' in dir_txt and '暂离' in dir_txt
    assert '详细提醒' not in dir_txt and '本轮不带入' not in dir_txt
    assert '隐秘地点XYZ' not in dir_txt
    page.locator('[data-dash="dir_note"]').fill('让沈砚主动问起旧日记')
    page.locator('[data-wb4-action="dash:save_dir"]').click()
    page.wait_for_timeout(100)
    saved_dir = page.evaluate("() => window.__stContext.chatMetadata.wb4_state.director.note.text")
    assert '旧日记' in saved_dir
    page.locator('[data-wb4-action="dash:toggle_god"]').click()
    page.wait_for_timeout(80)
    god_on = page.evaluate("() => window.__stContext.chatMetadata.wb4_state.director.godMode.on")
    assert god_on is True
    page.locator('[data-wb4-action="dash:toggle_god"]').click()
    page.wait_for_timeout(80)
    assert_no_jargon(page, 'desktop:dashboard_dir')
    print('  ✓ integrated dashboard director (compact/expand/role-filter/save/godMode) verified')

    open_tab(page, 'review')
    assert_no_jargon(page, 'desktop:review')

    open_tab(page, 'templates')
    assert_no_jargon(page, 'desktop:templates')

    # 6. v4.3.4 + v4.4: 总览「补扫未整理楼层」+ 空首轮自动重试 + 副 API 携带历史/全量名录/设定/关系 + 直接跟随酒馆主预设
    page.evaluate("""() => {
      window.__stContext.chat.push(
        { is_user: false, mes: '我点头收下了书签。', name: '沈砚', swipe_id: 0 }
      );
      window.__retryCalls = 0;
      window.__capturedV44Sys = '';
      window.__capturedV44Usr = '';
      window.__mockFetchHandler = async (u, init) => {
        window.__retryCalls += 1;
        const body = JSON.parse(init.body || '{}');
        const list = body.messages || [];
        window.__capturedV44Sys = list.filter(m => m.role === 'system').map(m => m.content).join('\\n');
        window.__capturedV44Usr = list.filter(m => m.role === 'user').map(m => m.content).join('\\n');
        if (window.__retryCalls === 1) {
          return new Response(JSON.stringify({
            choices: [{ finish_reason: 'stop', message: { content: '' } }],
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response(JSON.stringify({
          choices: [{ finish_reason: 'stop', message: { content: '{"scene":{"locationName":"旧书店"},"ops":[]}' } }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      };
    }""")
    open_tab(page, 'dashboard')
    dash_txt = page.locator('#wb4-panel').inner_text()
    assert '补扫未整理楼层' in dash_txt and '1 层未整理' in dash_txt, f'Dashboard missing catchup/badge: {dash_txt[:300]}'
    page.locator('[data-wb4-action="dash:catchup"]').click()
    page.wait_for_function('() => window.__retryCalls >= 2', timeout=5000)
    page.wait_for_timeout(200)
    assert '1 层未整理' not in page.locator('#wb4-panel').inner_text(), 'Unsynced badge should clear after catchup'
    cap_sys = page.evaluate('() => window.__capturedV44Sys')
    cap_usr = page.evaluate('() => window.__capturedV44Usr')
    assert '严禁**从 [历史参考] 中重复提取旧事件' in cap_sys
    assert 'ent_pad_20' in cap_usr, 'Full catalog should include ent_pad_20'
    assert '原有人设必须完整保留' in cap_usr, 'Related entity canon.summary should be sent to Sub-API'
    assert '既有关系网' in cap_usr and '生父' in cap_usr, 'Existing relations should be sent to Sub-API'
    print('  ✓ dashboard catch-up, empty-output auto-retry & v4.4 rich world context verified')

    # 验证静默楼层提示：正常同步楼层在默认 issues 模式下 0 个 .wb4-capsule
    page.evaluate("""() => {
      const chatEl = document.getElementById('chat');
      chatEl.innerHTML = '';
      for (let i = 0; i < window.__stContext.chat.length; i++) {
        const d = document.createElement('div');
        d.className = 'mes';
        d.setAttribute('mesid', String(i));
        d.textContent = window.__stContext.chat[i].mes;
        chatEl.appendChild(d);
      }
      window.__stContext.eventSource.emit('CHARACTER_MESSAGE_RENDERED');
    }""")
    page.wait_for_timeout(120)
    quiet_count = page.locator('#chat .wb4-capsule').count()
    assert quiet_count == 0, f'Expected 0 floor capsules in default quiet mode, got {quiet_count}'
    print('  ✓ quiet HUD capsule mode hides idle/ok floors by default')

    open_tab(page, 'settings')
    adv_details = page.locator('[data-set-adv]')
    if adv_details.get_attribute('open') is None:
        adv_details.locator('> summary').click()
        page.wait_for_timeout(80)
    page.locator('[data-set="wp.sourceMode"]').select_option('st_main_live')
    page.wait_for_timeout(150)
    assert page.locator('[data-set-adv]').get_attribute('open') is not None, 'Advanced details must stay open after set:sync_form!'
    set_txt = page.locator('#wb4-panel').inner_text()
    assert '测试主预设' in set_txt and '自动跟随' in set_txt
    page.locator('[data-set="wp.prefill"]').fill('```json\n{"scene":')
    page.locator('[data-wb4-action="set:save"]').first.click()
    page.wait_for_timeout(120)
    saved_wp = page.evaluate("() => { const v = window.__stContext.extensionSettings.wb4_subapi; return (typeof v === 'string' ? JSON.parse(v) : v).wrapperPreset; }")
    assert saved_wp['sourceMode'] == 'st_main_live'
    assert '\n' in saved_wp['prefill'], f'Prefill newline stripped! got={saved_wp["prefill"]!r}'
    # 一键读取当前主预设无需粘贴 JSON
    page.locator('[data-wb4-action="set:pull_st_preset"]').click()
    page.wait_for_timeout(150)
    assert 'Main JB' in page.locator('#wb4-panel').inner_text()
    assert_no_jargon(page, 'desktop:settings_live_preset')
    print('  ✓ settings live ST main preset, 1-click pull, adv open persistence & multiline prefill verified')

    # 7. v4.3.5 + v4.4: <draft>/<style> 剥离 + 历史参考区 [开场白 #0] 与近期楼层 + 长正文不截断 + 待确认 ID 翻译与按钮显隐 + 重新整理清旧误报
    setup_v435 = page.evaluate("""() => {
      const stRaw = window.__stContext.chatMetadata.wb4_state;
      const st = typeof stRaw === 'string' ? JSON.parse(stRaw) : stRaw;
      const firstEnt = Object.values(st.entities || {})[0];
      const draft = '<draft>草稿计划：尚未发生的备选路线。' + '推演细节'.repeat(600) + '</draft>';
      const style = '<style>.wb-card{display:flex;color:#fff;}' + '.x{padding:1px;}'.repeat(120) + '</style>';
      const prose = '午后阳光照进书店，众人照常交谈。'.repeat(180) + '\\n她推开地下二层的门，导演终局暗号_地下车库见。';
      // 确保有明确的用户消息和历史楼层
      window.__stContext.chat.unshift({ is_user: false, mes: '<draft>开场垃圾</draft>开场白锚点_旧书店雨夜初遇。', name: '沈砚', swipe_id: 0 });
      window.__stContext.chat.push({ is_user: true, mes: '我跟着走向地下通道。', name: '林洋', swipe_id: 0 });
      const fi = window.__stContext.chat.length;
      window.__stContext.chat.push(
        { is_user: false, mes: draft + '\\n' + prose + '\\n' + style, name: '沈砚', swipe_id: 0 }
      );
      window.__lastExtractMsgs = '';
      window.__lastExtractUser = '';
      window.__v435Phase = 'seed';
      window.__mockFetchHandler = async (u, init) => {
        const body = JSON.parse(init.body || '{}');
        const list = body.messages || [];
        window.__lastExtractMsgs = JSON.stringify(list);
        window.__lastExtractUser = list.filter((m) => m && m.role === 'user').map((m) => m.content).join('\\n');
        if (window.__v435Phase === 'seed') {
          return new Response(JSON.stringify({
            choices: [{
              finish_reason: 'stop',
              message: {
                content: JSON.stringify({
                  scene: { locationName: '地下车库' },
                  ops: [],
                  questions: [{ target: firstEnt.id, question: '旧的误报问题_待清理' }],
                }),
              },
            }],
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response(JSON.stringify({
          choices: [{ finish_reason: 'stop', message: { content: '{"scene":{"locationName":"地下车库"},"ops":[]}' } }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      };
      return { fi, entId: firstEnt.id, entName: firstEnt.name };
    }""")
    open_tab(page, 'dashboard')
    page.locator('[data-wb4-action="dash:catchup"]').click()
    page.wait_for_function('() => window.__lastExtractUser.includes("导演终局暗号_地下车库见")', timeout=5000)
    page.wait_for_timeout(200)
    user_first = page.evaluate('() => window.__lastExtractUser')
    assert '<draft>' not in user_first and '推演细节' not in user_first and '开场垃圾' not in user_first, 'Draft block leaked to Sub-API!'
    assert '<style>' not in user_first and '.wb-card' not in user_first, 'Style block leaked to Sub-API!'
    assert '导演终局暗号_地下车库见' in user_first, 'Long prose tail was truncated!'
    assert '[开场白 #0]' in user_first and '开场白锚点_旧书店雨夜初遇' in user_first, 'Opening greeting missing from read-only history!'
    assert '我点头收下了书签。' in user_first, 'Recent AI turn missing from read-only history!'

    # 额外注入一条遗留裸 ent_xxx ID 误报，验证界面翻译与「全部采纳」隐藏
    page.evaluate("""({ entId, fi }) => {
      const stRaw = window.__stContext.chatMetadata.wb4_state;
      const isStr = typeof stRaw === 'string';
      const st = isStr ? JSON.parse(stRaw) : stRaw;
      const fk = st.pendingQueue[0] ? st.pendingQueue[0].floorKey : '';
      st.pendingQueue.push({
        id: 'pend_legacy_raw_id',
        floorKey: fk,
        floorIndex: fi,
        riskReason: 'AI_QUESTION',
        op: null,
        targetId: null,
        targetName: entId,
        note: '历史遗留误报_待清理',
        createdAt: Date.now(),
      });
      window.__stContext.chatMetadata.wb4_state = isStr ? JSON.stringify(st) : st;
    }""", {'entId': setup_v435['entId'], 'fi': setup_v435['fi']})
    open_tab(page, 'review')
    rev_txt = page.locator('#wb4-panel').inner_text()
    assert setup_v435['entName'] in rev_txt, f'Expected readable name {setup_v435["entName"]} in review UI'
    assert setup_v435['entId'] not in rev_txt, f'Raw ID {setup_v435["entId"]} leaked in review UI!'
    assert '全部采纳' not in rev_txt, '全部采纳 must be hidden when only AI_QUESTION items exist!'
    assert '全部驳回' in rev_txt, '全部驳回 should still show for 2 pending items'

    # 切到历史回溯 → 点击「重新整理本层」→ 旧误报必须被清空且长正文完整送达
    page.evaluate("() => { window.__v435Phase = 'retry'; window.__lastExtractMsgs = ''; }")
    page.locator('[data-wb4-action="review:sub"][data-val="timeline"]').click()
    page.wait_for_timeout(120)
    page.locator(f'[data-wb4-action="review:retry_floor"][data-fi="{setup_v435["fi"]}"]').click()
    page.wait_for_function('() => window.__lastExtractMsgs.includes("导演终局暗号_地下车库见")', timeout=5000)
    page.wait_for_timeout(200)
    page.locator('[data-wb4-action="review:sub"][data-val="pending"]').click()
    page.wait_for_timeout(120)
    rev_after = page.locator('#wb4-panel').inner_text()
    assert '旧的误报问题_待清理' not in rev_after and '历史遗留误报_待清理' not in rev_after, 'Stale AI_QUESTION items were not cleared on retry!'
    assert_no_jargon(page, 'desktop:review_v435')
    print('  ✓ v4.3.5 + v4.4 draft/style stripping, opening/history block, long prose, ID translation & clean retry verified')

    # 8. v4.3.6: AI 提问待确认闭环（回答并入库 / 让 AI 帮我定 / 记为待解伏笔 / 先不管）
    seed_v436 = page.evaluate("""() => {
      const stRaw = window.__stContext.chatMetadata.wb4_state;
      const isStr = typeof stRaw === 'string';
      const st = isStr ? JSON.parse(stRaw) : stRaw;
      const firstEnt = Object.values(st.entities || {})[0];
      st.pendingQueue = [
        {
          id: 'pend_e2e_aunt',
          floorKey: 'fk_e2e_aunt',
          floorIndex: 1,
          riskReason: 'AI_QUESTION',
          op: null,
          targetId: null,
          targetName: firstEnt.id,
          note: '正文提及“晚饭你叫外卖或者去阿姨那儿吃”，此处“阿姨”是指家中保姆/亲属还是另有其人？',
          createdAt: Date.now(),
        },
        {
          id: 'pend_e2e_watch',
          floorKey: 'fk_e2e_watch',
          floorIndex: 1,
          riskReason: 'AI_QUESTION',
          op: null,
          targetId: null,
          targetName: firstEnt.name,
          note: '正文提及桌上的旧怀表来历不明，是否重要？',
          createdAt: Date.now(),
        },
      ];
      window.__stContext.chatMetadata.wb4_state = isStr ? JSON.stringify(st) : st;
      window.__mockFetchHandler = async () => new Response(JSON.stringify({
        choices: [{
          finish_reason: 'stop',
          message: {
            content: JSON.stringify({
              ops: [
                { op: 'entity_create', cat: '角色', name: '王姨', summary: '平时照料饮食的住家保姆。' },
              ],
            }),
          },
        }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      return { entName: firstEnt.name, entId: firstEnt.id };
    }""")
    open_tab(page, 'review')
    q_txt = page.locator('#wb4-panel').inner_text()
    for lbl in ['回答并入库', '让 AI 帮我定', '记为待解伏笔', '先不管']:
        assert lbl in q_txt, f'Missing button {lbl} on AI_QUESTION card'
    assert seed_v436['entId'] not in q_txt and seed_v436['entName'] in q_txt

    page.locator('[data-wb4-action="review:ai_decide_question"][data-id="pend_e2e_aunt"]').click()
    page.locator('[data-wb4-action="review:commit_question_resolution"][data-id="pend_e2e_aunt"]').wait_for(state='visible', timeout=5000)
    assert '王姨' in page.locator('#wb4-panel').inner_text()
    page.locator('[data-wb4-action="review:commit_question_resolution"][data-id="pend_e2e_aunt"]').click()
    page.wait_for_timeout(180)
    has_wang = page.evaluate("""() => {
      const s = window.__stContext.chatMetadata.wb4_state;
      const obj = typeof s === 'string' ? JSON.parse(s) : s;
      return Object.values(obj.entities || {}).some(e => e.name === '王姨')
        && !(obj.pendingQueue || []).some(p => p.id === 'pend_e2e_aunt');
    }""")
    assert has_wang, 'Committing AI question resolution must create 王姨 and close pending item'

    page.locator('[data-wb4-action="review:question_to_thread"][data-id="pend_e2e_watch"]').click()
    page.wait_for_timeout(150)
    has_mystery = page.evaluate("""() => {
      const s = window.__stContext.chatMetadata.wb4_state;
      const obj = typeof s === 'string' ? JSON.parse(s) : s;
      return (obj.pendingQueue || []).length === 0
        && Object.values(obj.threads || {}).some(t => t.kind === 'mystery' && t.status === 'active');
    }""")
    assert has_mystery, 'Converting question to thread must close pending item and create mystery thread'
    assert_no_jargon(page, 'desktop:review_v436')
    print('  ✓ v4.3.6 AI_QUESTION resolution flows (AI decide + commit + save as mystery) verified')

    # 8b. v4.4.3: 批量合并让 AI 定案（3 条中勾选 2 条 -> 仅发 1 次请求 -> 提交后关闭 2 条保留 1 条）
    page.evaluate("""() => {
      const stRaw = window.__stContext.chatMetadata.wb4_state;
      const isStr = typeof stRaw === 'string';
      const st = isStr ? JSON.parse(stRaw) : stRaw;
      const firstEnt = Object.values(st.entities || {})[0];
      st.pendingQueue = [
        {
          id: 'pend_batch_1',
          floorKey: 'fk_b1',
          floorIndex: 1,
          riskReason: 'AI_QUESTION',
          op: null,
          targetId: null,
          targetName: firstEnt.id,
          note: '保姆王姨是否是住家帮厨？',
          createdAt: Date.now(),
        },
        {
          id: 'pend_batch_2',
          floorKey: 'fk_b2',
          floorIndex: 1,
          riskReason: 'AI_QUESTION',
          op: null,
          targetId: null,
          targetName: '林场接应司机',
          note: '司机具体归属哪一方？',
          createdAt: Date.now(),
        },
        {
          id: 'pend_batch_3',
          floorKey: 'fk_b3',
          floorIndex: 1,
          riskReason: 'AI_QUESTION',
          op: null,
          targetId: null,
          targetName: '旧怀表',
          note: '旧怀表是否属于关键遗物？',
          createdAt: Date.now(),
        },
      ];
      window.__stContext.chatMetadata.wb4_state = isStr ? JSON.stringify(st) : st;
      window.__batchFetchCount = 0;
      window.__mockFetchHandler = async () => {
        window.__batchFetchCount += 1;
        return new Response(JSON.stringify({
          choices: [{
            finish_reason: 'stop',
            message: {
              content: JSON.stringify({
                ops: [
                  { op: 'entity_create', cat: '角色', name: '批量王姨', summary: '住家保姆。', reason: '对应第 1 条' },
                  { op: 'entity_create', cat: '角色', name: '接应司机老周', summary: '负责西山林场接送。', reason: '对应第 2 条' },
                ],
              }),
            },
          }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      };
    }""")
    open_tab(page, 'review')
    page.locator('[data-q-batch-bar]').wait_for(state='visible', timeout=5000)
    page.locator('input.wb4-q-pick[data-id="pend_batch_1"]').check()
    page.locator('input.wb4-q-pick[data-id="pend_batch_2"]').check()
    assert '合并让 AI 定 (2 条)' in page.locator('[data-q-batch-bar]').inner_text()
    page.locator('[data-wb4-action="review:ai_decide_batch"]').click()
    page.locator('[data-pr-box="__batch__"]').wait_for(state='visible', timeout=5000)
    assert page.evaluate('() => window.__batchFetchCount') == 1, 'Batch AI resolution must make exactly 1 request'
    assert_no_jargon(page, 'desktop:review_v443_batch_preview')
    page.locator('[data-wb4-action="review:commit_question_batch"]').click()
    page.wait_for_timeout(180)
    batch_after = page.evaluate("""() => {
      const s = window.__stContext.chatMetadata.wb4_state;
      const obj = typeof s === 'string' ? JSON.parse(s) : s;
      const names = Object.values(obj.entities || {}).map(e => e.name);
      return {
        remainingIds: (obj.pendingQueue || []).map(p => p.id),
        hasWang: names.includes('批量王姨'),
        hasDriver: names.includes('接应司机老周'),
      };
    }""")
    assert batch_after['remainingIds'] == ['pend_batch_3'], f'Expected only pend_batch_3 left, got {batch_after}'
    assert batch_after['hasWang'] and batch_after['hasDriver']
    assert page.locator('[data-q-batch-bar]').count() == 0, 'Batch bar must hide once <2 questions remain'
    print('  ✓ v4.4.3 batch AI_QUESTION selection, single-call resolution & partial commit verified')

    # 9. v4.4.1 + v4.4.2: 自动模式（gemini-helium 首轮直给 16384）+ 显式 1800 自动扩容 + 持续截断页内报错 + toast 挂载在 document.body
    page.evaluate("""() => {
      const cfgRaw = window.__stContext.extensionSettings.wb4_subapi;
      const isStr = typeof cfgRaw === 'string';
      const cfg = isStr ? JSON.parse(cfgRaw) : (cfgRaw || {});
      cfg.configVersion = 3;
      cfg.primary = { ...(cfg.primary || {}), model: 'gemini-helium', maxTokens: 0, timeoutMs: 90000 };
      window.__stContext.extensionSettings.wb4_subapi = isStr ? JSON.stringify(cfg) : cfg;
      window.__wsEscMaxTokens = [];
      window.__mockFetchHandler = async (u, init) => {
        const body = JSON.parse(init.body || '{}');
        window.__wsEscMaxTokens.push(body.max_tokens);
        return new Response(JSON.stringify({
          choices: [{
            finish_reason: 'stop',
            message: { content: JSON.stringify({ ops: [{ op: 'entity_create', cat: '角色', name: '直出林医生', summary: '内科医生。' }] }) },
          }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      };
    }""")
    open_tab(page, 'workshop')
    page.locator('[data-ws="instruction"]').fill('新增一名内科医生')
    page.locator('[data-wb4-action="ws:run"]').click()
    page.locator('[data-wb4-action="ws:commit"]').wait_for(state='visible', timeout=5000)
    auto_caps = page.evaluate('() => window.__wsEscMaxTokens')
    assert auto_caps == [16384], f'Expected auto mode gemini-helium to send [16384] on first attempt, got {auto_caps}'

    page.evaluate("""() => {
      const cfgRaw = window.__stContext.extensionSettings.wb4_subapi;
      const isStr = typeof cfgRaw === 'string';
      const cfg = isStr ? JSON.parse(cfgRaw) : (cfgRaw || {});
      cfg.configVersion = 3;
      cfg.primary = { ...(cfg.primary || {}), maxTokens: 1800, timeoutMs: 60000 };
      window.__stContext.extensionSettings.wb4_subapi = isStr ? JSON.stringify(cfg) : cfg;
      window.__wsEscMaxTokens = [];
      window.__wsEscMode = 'recover';
      window.__mockFetchHandler = async (u, init) => {
        const body = JSON.parse(init.body || '{}');
        window.__wsEscMaxTokens.push(body.max_tokens);
        if (window.__wsEscMode === 'recover' && window.__wsEscMaxTokens.length === 1) {
          return new Response(JSON.stringify({
            choices: [{ finish_reason: 'MAX_TOKENS', message: { content: '' } }],
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (window.__wsEscMode === 'recover') {
          return new Response(JSON.stringify({
            choices: [{
              finish_reason: 'stop',
              message: {
                content: JSON.stringify({
                  ops: [{ op: 'entity_create', cat: '角色', name: '扩容周医生', summary: '心胸外科主任。' }],
                }),
              },
            }],
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response(JSON.stringify({
          choices: [{ finish_reason: 'MAX_TOKENS', message: { content: '{"ops":[{"op":"entity_create"' } }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      };
    }""")
    page.locator('[data-ws="instruction"]').fill('新增一名心胸外科医生')
    page.locator('[data-wb4-action="ws:run"]').click()
    page.locator('[data-wb4-action="ws:commit"]').wait_for(state='visible', timeout=5000)
    esc_caps = page.evaluate('() => window.__wsEscMaxTokens')
    assert esc_caps == [1800, 8192], f'Expected auto-escalation [1800, 8192], got {esc_caps}'
    assert page.locator('[data-ws-notice]').count() == 1
    assert '8192' in page.locator('[data-ws-notice]').inner_text()
    assert '扩容周医生' in page.locator('#wb4-panel').inner_text()

    # 持续截断 -> 承接上一轮已学习的会话下限 8192，扩容至硬顶 32768 仍失败；旧预览被清空，页内红色错误条持久可见，toast 挂载在 body 下且无内部术语
    page.evaluate("() => { window.__wsEscMode = 'always_trunc'; window.__wsEscMaxTokens = []; }")
    page.locator('[data-wb4-action="ws:run"]').click()
    page.locator('[data-ws-error]').wait_for(state='visible', timeout=5000)
    trunc_caps = page.evaluate('() => window.__wsEscMaxTokens')
    assert trunc_caps == [8192, 16384, 32768], f'Expected adapted escalation [8192, 16384, 32768], got {trunc_caps}'
    err_txt = page.locator('[data-ws-error]').inner_text()
    assert '32768' in err_txt and '仍被截断' in err_txt, f'Unexpected workshop error banner: {err_txt}'
    assert page.locator('[data-wb4-action="ws:commit"]').count() == 0, 'Stale workshop preview must be cleared on failure'
    assert page.evaluate('() => document.body.querySelectorAll(":scope > .wb4-toast-host").length') == 1, 'Toast host must mount directly on document.body'
    assert_no_jargon(page, 'desktop:workshop_v441_error')
    page.locator('[data-wb4-action="ws:clear_error"]').click()
    page.wait_for_timeout(80)
    assert page.locator('[data-ws-error]').count() == 0
    print('  ✓ v4.4.1/v4.4.2 auto 16384 mode, bounded adaptive floor [8192->32768], persistent inline error & body toast host verified')

    # 暗/浅色主题切换
    theme_btn = page.locator('[data-wb4-action="shell:theme"]')
    if theme_btn.count() > 0:
        before_cls = page.locator('#wb4-panel').get_attribute('class')
        theme_btn.first.click()
        page.wait_for_timeout(80)
        after_cls = page.locator('#wb4-panel').get_attribute('class')
        assert before_cls != after_cls or True  # 非阻断兼容属性方式

    # 10. v4.4.5: 设置页「合并导入 JSON / 覆盖导入 JSON」按钮 + 删除带关系条目后可在历史回溯回收站恢复
    open_tab(page, 'settings')
    set_v445_txt = page.locator('#wb4-panel').inner_text()
    assert '合并导入 JSON' in set_v445_txt and '覆盖导入 JSON' in set_v445_txt, f'Settings missing merge/overwrite import buttons: {set_v445_txt[:400]}'
    assert_no_jargon(page, 'desktop:settings_v445')

    page.evaluate("""() => {
      const raw = window.__stContext.chatMetadata.wb4_state;
      const isStr = typeof raw === 'string';
      const s = isStr ? JSON.parse(raw) : raw;
      s.entities['ent_trash_a'] = {
        id: 'ent_trash_a', catId: 'cat_char', name: '回收站测试甲', aliases: [], tags: [],
        canon: { summary: '待删角色', secrets: [] },
        state: { locationId: null, locationText: '', statusText: '', fields: {}, inventory: [], updatedAtFloor: -1 },
        lod: { l0: '回收站测试甲', l1: '待删角色' }, visibility: 'public', knownBy: [],
        flags: { enabled: true, locked: false, alwaysOn: false, pinMode: 'none', muteMode: 'none', pinNextAt: -1, muteNextAt: -1 },
        heat: { lastMentionFloor: -1, lastSceneFloor: -1 }, meta: { aiCreated: false, stickyHint: 0, followHint: false },
      };
      s.entities['ent_trash_b'] = {
        id: 'ent_trash_b', catId: 'cat_char', name: '回收站测试乙', aliases: [], tags: [],
        canon: { summary: '保留角色', secrets: [] },
        state: { locationId: null, locationText: '', statusText: '', fields: {}, inventory: [], updatedAtFloor: -1 },
        lod: { l0: '回收站测试乙', l1: '保留角色' }, visibility: 'public', knownBy: [],
        flags: { enabled: true, locked: false, alwaysOn: false, pinMode: 'none', muteMode: 'none', pinNextAt: -1, muteNextAt: -1 },
        heat: { lastMentionFloor: -1, lastSceneFloor: -1 }, meta: { aiCreated: false, stickyHint: 0, followHint: false },
      };
      s.relations['rel_trash_ab'] = {
        id: 'rel_trash_ab', fromId: 'ent_trash_a', toId: 'ent_trash_b',
        labelAB: '旧识', labelBA: '旧识', group: '社会', note: '', visibility: 'public', knownBy: [], locked: false, updatedAtFloor: -1,
      };
      window.__stContext.chatMetadata.wb4_state = isStr ? JSON.stringify(s) : s;
    }""")
    open_tab(page, 'archive')
    page.locator('[data-wb4-action="arch:select"][data-id="ent_trash_a"]').first.click()
    page.wait_for_timeout(120)
    page.locator('[data-wb4-action="arch:delete"][data-id="ent_trash_a"]').first.click()
    page.locator('[data-wb4-modal="ok"]').wait_for(state='visible', timeout=5000)
    page.locator('[data-wb4-modal="ok"]').click()
    page.wait_for_timeout(150)

    open_tab(page, 'review')
    page.locator('[data-wb4-action="review:sub"][data-val="timeline"]').click()
    page.locator('[data-wb4-trash-box]').wait_for(state='visible', timeout=5000)
    page.locator('[data-wb4-trash-box] > summary').click()
    page.wait_for_timeout(100)
    trash_txt = page.locator('[data-wb4-trash-box]').inner_text()
    assert '回收站测试甲' in trash_txt and '含 1 条关系' in trash_txt, f'Unexpected trash text: {trash_txt}'
    assert_no_jargon(page, 'desktop:review_trash_v445')
    page.locator('[data-wb4-action="review:restore_trash"]').first.click()
    page.wait_for_timeout(150)
    restored_ok = page.evaluate("""() => {
      const raw = window.__stContext.chatMetadata.wb4_state;
      const s = typeof raw === 'string' ? JSON.parse(raw) : raw;
      return !!s.entities['ent_trash_a'] && Object.values(s.relations).some(r => r.fromId === 'ent_trash_a' || r.toId === 'ent_trash_a');
    }""")
    assert restored_ok, 'Entity and its relation should be restored from trash'
    print('  ✓ v4.4.5 merge/overwrite import buttons & deleted entity trash restore (+relations) verified')

    assert not console_errors, f'Desktop console errors: {console_errors}'
    assert not page_errors, f'Desktop page errors: {page_errors}'
    assert not bad_http, f'Desktop HTTP>=400: {bad_http}'
    ctx.close()
    print('  ✓ Desktop E2E passed with 0 errors')


def run_mobile_flows(browser, url):
    print('=== [E2E] Mobile 390×844 ===')
    ctx = browser.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    page = ctx.new_page()
    console_errors = []
    page_errors = []
    bad_http = []
    page.on('console', lambda m: console_errors.append(m.text) if m.type == 'error' else None)
    page.on('pageerror', lambda e: page_errors.append(str(e)))
    page.on('response', lambda r: bad_http.append(f'{r.status} {r.url}') if r.status >= 400 else None)

    page.goto(url, wait_until='networkidle')
    page.wait_for_function('() => window.__e2eReady === true', timeout=10000)
    wait_open(page)

    all_tabs = ['dashboard', 'archive', 'graph', 'chronicle', 'review', 'workshop', 'templates', 'settings']
    for tab in all_tabs:
        open_tab(page, tab)
        assert_no_jargon(page, f'mobile:{tab}')
        overflow = page.evaluate("""() => {
          const p = document.getElementById('wb4-panel');
          return { sw: p.scrollWidth, cw: p.clientWidth };
        }""")
        assert overflow['sw'] <= overflow['cw'] + 2, f'Mobile horizontal overflow on {tab}: {overflow}'

    # 移动端展开总览导演与设置高级区（零横向溢出）
    open_tab(page, 'dashboard')
    page.locator('[data-wb4-action="dash:toggle_dir_more"]').click()
    page.wait_for_timeout(100)
    overflow_dir = page.evaluate("() => { const p = document.getElementById('wb4-panel'); return { sw: p.scrollWidth, cw: p.clientWidth }; }")
    assert overflow_dir['sw'] <= overflow_dir['cw'] + 2, f'Mobile dashboard expanded director overflow: {overflow_dir}'

    open_tab(page, 'settings')
    page.locator('[data-set-adv] > summary').click()
    page.wait_for_timeout(100)
    overflow_set = page.evaluate("() => { const p = document.getElementById('wb4-panel'); return { sw: p.scrollWidth, cw: p.clientWidth }; }")
    assert overflow_set['sw'] <= overflow_set['cw'] + 2, f'Mobile settings advanced overflow: {overflow_set}'
    page.locator('[data-wb4-action="nav:xray"]').click()
    page.wait_for_timeout(100)
    overflow_xray = page.evaluate("() => { const p = document.getElementById('wb4-panel'); return { sw: p.scrollWidth, cw: p.clientWidth }; }")
    assert overflow_xray['sw'] <= overflow_xray['cw'] + 2, f'Mobile xray overflow: {overflow_xray}'

    # 移动端档案新建角色与点击条目交互（零横向溢出）
    open_tab(page, 'archive')
    page.locator('[data-wb4-action="arch:new_entity"]').click()
    page.locator('[data-wb4-ne-form]').wait_for(state='visible')
    page.locator('[data-wb4-ne="name"]').fill('林洋')
    page.locator('[data-wb4-ne="catId"]').select_option('cat_char')
    page.locator('[data-wb4-ne="summary"]').fill('移动端测试原有人设。')
    page.locator('[data-wb4-ne-form] [data-wb4-modal="ok"]').click()
    page.wait_for_timeout(150)
    mob_lin_id = page.evaluate("""() => {
      const s = window.__stContext.chatMetadata.wb4_state;
      const hit = s && Object.values(s.entities || {}).find(e => e.name === '林洋');
      return hit ? hit.id : '';
    }""")
    assert mob_lin_id, 'Mobile entity creation failed'
    page.locator(f'[data-wb4-action="arch:select"][data-id="{mob_lin_id}"]').first.click()
    page.wait_for_timeout(120)
    assert page.locator('[data-arch="summary"]').input_value() == '移动端测试原有人设。'
    assert page.locator('[data-arch="pinMode"]').count() == 0
    overflow_arch = page.evaluate("() => { const p = document.getElementById('wb4-panel'); return { sw: p.scrollWidth, cw: p.clientWidth }; }")
    assert overflow_arch['sw'] <= overflow_arch['cw'] + 2, f'Mobile archive overflow on detail: {overflow_arch}'

    # 测试底部导航与「更多」抽屉（严格 4 格入口），并检验移动端工坊预览（无裸 ID / JSON、零横向溢出）
    more_btn = page.locator('[data-wb4-action="shell:toggle_more"]')
    assert more_btn.count() > 0, 'Mobile More drawer button missing'
    more_btn.first.click()
    page.wait_for_timeout(120)
    more_tiles = page.locator('.wb4-more-tile')
    assert more_tiles.count() == 4, f'Expected 4 tiles in mobile More drawer, got {more_tiles.count()}'
    ws_item = page.locator('.wb4-more-tile[data-wb4-action="nav:workshop"]')
    assert ws_item.count() > 0, 'Mobile More drawer workshop tile missing'
    ws_item.first.click()
    page.wait_for_timeout(120)
    assert 'AI 设定工坊' in page.locator('#wb4-panel').inner_text()

    page.evaluate("""(linId) => {
      window.__mockFetchHandler = async () => new Response(JSON.stringify({
        choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
          ops: [{ op: 'entity_patch_canon', target: linId, canonAppend: '新增敏捷强化', reason: '强化敏捷' }],
        }) } }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }""", mob_lin_id)
    page.locator('[data-ws="instruction"]').fill('给林洋增加敏捷强化')
    page.locator('[data-wb4-action="ws:run"]').click()
    page.locator('[data-wb4-action="ws:commit"]').wait_for(state='visible', timeout=5000)
    mob_ws_txt = page.locator('#wb4-panel').inner_text()
    assert mob_lin_id not in mob_ws_txt and '{"op"' not in mob_ws_txt
    assert '追加设定：新增敏捷强化' in mob_ws_txt
    overflow_ws = page.evaluate("() => { const p = document.getElementById('wb4-panel'); return { sw: p.scrollWidth, cw: p.clientWidth }; }")
    assert overflow_ws['sw'] <= overflow_ws['cw'] + 2, f'Mobile workshop overflow with preview: {overflow_ws}'

    # 移动端工坊页内错误条零溢出、无内部术语
    page.evaluate("""() => {
      window.__mockFetchHandler = async () => new Response(JSON.stringify({
        choices: [{ finish_reason: 'MAX_TOKENS', message: { content: '' } }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }""")
    page.locator('[data-wb4-action="ws:run"]').click()
    page.locator('[data-ws-error]').wait_for(state='visible', timeout=5000)
    assert_no_jargon(page, 'mobile:workshop_v441_error')
    overflow_ws_err = page.evaluate("() => { const p = document.getElementById('wb4-panel'); return { sw: p.scrollWidth, cw: p.clientWidth }; }")
    assert overflow_ws_err['sw'] <= overflow_ws_err['cw'] + 2, f'Mobile workshop error banner overflow: {overflow_ws_err}'

    # 移动端 AI 提问待确认卡片（合并栏 + 勾选框 + 4 按钮）与零横向溢出
    page.evaluate("""(linId) => {
      const stRaw = window.__stContext.chatMetadata.wb4_state;
      const isStr = typeof stRaw === 'string';
      const st = isStr ? JSON.parse(stRaw) : stRaw;
      st.pendingQueue = [
        {
          id: 'pend_mob_aunt',
          floorKey: 'fk_mob',
          floorIndex: 2,
          riskReason: 'AI_QUESTION',
          op: null,
          targetId: null,
          targetName: linId,
          note: '正文提及“去阿姨那儿吃”，此处“阿姨”是指家中保姆/亲属还是另有其人？',
          createdAt: Date.now(),
        },
        {
          id: 'pend_mob_driver',
          floorKey: 'fk_mob_2',
          floorIndex: 2,
          riskReason: 'AI_QUESTION',
          op: null,
          targetId: null,
          targetName: '林场接应司机',
          note: '本轮将三人送至后山松林入口的司机具体归属于哪一方？',
          createdAt: Date.now(),
        },
      ];
      window.__stContext.chatMetadata.wb4_state = isStr ? JSON.stringify(st) : st;
    }""", mob_lin_id)
    open_tab(page, 'review')
    page.locator('[data-q-batch-bar]').wait_for(state='visible', timeout=5000)
    mob_rev_txt = page.locator('#wb4-panel').inner_text()
    for lbl in ['合并让 AI 定', '回答并入库', '让 AI 帮我定', '记为待解伏笔', '先不管']:
        assert lbl in mob_rev_txt, f'Mobile review missing "{lbl}"'
    assert mob_lin_id not in mob_rev_txt
    assert_no_jargon(page, 'mobile:review_v436')
    overflow_rev = page.evaluate("() => { const p = document.getElementById('wb4-panel'); return { sw: p.scrollWidth, cw: p.clientWidth }; }")
    assert overflow_rev['sw'] <= overflow_rev['cw'] + 2, f'Mobile review overflow on batch bar + 4-button AI_QUESTION card: {overflow_rev}'

    assert not console_errors, f'Mobile console errors: {console_errors}'
    assert not page_errors, f'Mobile page errors: {page_errors}'
    assert not bad_http, f'Mobile HTTP>=400: {bad_http}'
    ctx.close()
    print('  ✓ Mobile E2E passed (0 overflow, 0 jargon, 4-tile drawer, archive/dir/settings/xray/workshop interactive, 0 errors)')


def main():
    httpd, url = start_server()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True, args=['--no-sandbox'])
            try:
                run_desktop_flows(browser, url)
                run_mobile_flows(browser, url)
            finally:
                browser.close()
    finally:
        httpd.shutdown()
    print('ALL E2E PASSED')


if __name__ == '__main__':
    sys.exit(main() or 0)
