# ST 脚本零依赖测试方法论

> 目的：仅依赖 Node.js + `jsdom`（几何/真浏览器冒烟可选 Playwright），在本地复现「语法检查与人工读码永远发现不了」的真 bug——包括事件委托遮罩吞点击、跨 document 挂载静默失败、缓存 `getContext()` 丢数据、双端逻辑漂移、XSS 漏转义、移动端软键盘遮挡。

---

## 一、为什么必须跑真脚本测试

`node --check` 只能证明「能解析」，证明不了「能工作」。典型漏网 bug：
- **裸 `closest('[data-close]')`**：需要真实 DOM 祖先链才能暴露所有按钮点击全判成关闭。
- **跨 document 创建挂载**：需要两个独立 `window`（`iframeWin.parent = parentWin`）才能暴露 `TypeError` 被吞导致的静默无反应。
- **缓存 `getContext()`**：需要「引用会变」的假 ST 才能暴露更新后读写落到孤儿对象。

---

## 二、跨平台可移植测试环境

**不要在测试或构建脚本里写死用户名、盘符或父级中文目录名**（否则换机、CI 或 GitHub 克隆改目录名时会直接 `ENOENT` 或静默 `SKIP`）：
- 项目根目录一律用相对脚本自身的 `path.join(__dirname, '..')`（避免 `join(ROOT, '..', '<中文目录名>')` 的往返拼接）。
- `NODE_PATH` 对 ESM `import` **无效**；按以下优先级动态解析 `jsdom`：

```js
import path from 'node:path';
import { pathToFileURL } from 'node:url';

function jsdomUrlCandidates() {
  const list = [];
  if (process.env.ST_JSDOM_URL) list.push(process.env.ST_JSDOM_URL);
  try {
    const ws = path.resolve(path.dirname(process.execPath), '..', '..', 'workspace', 'node_modules');
    list.push(pathToFileURL(path.join(ws, 'jsdom', 'lib', 'api.js')).href);
  } catch (e) {}
  list.push('jsdom'); // 裸包名：支持装在项目或祖先目录（如上一级）node_modules
  return list;
}
```
> 建议将 `jsdom` 装在仓库外的祖先工作目录（`npm install --prefix <上级目录> jsdom --no-audit --no-fund`），既能让所有测试裸 `import 'jsdom'` 命中，又不污染仓库 `git status`。

---

## 三、核心手法：假上下文 + 双 document + 跑真实源码

**绝不复制逻辑到测试里测副本**——直接用 `new Function` 把生产源码跑起来。

### 3.1 构造可换引用的假 ST 上下文
```js
function makeFakeST(initial, chatMessages = []) {
  let chat_metadata = { ...initial }; // 模拟 export let，会被整体换引用
  const listeners = {}, injections = {}, saved = [];
  const getContext = () => ({
    chatMetadata: chat_metadata,      // 每次调用返回【当前】绑定
    chat: chatMessages,
    chatId: 'fake',
    getCurrentChatId: () => 'fake',
    event_types: {
      MESSAGE_RECEIVED: 'message_received',
      MESSAGE_DELETED: 'message_deleted',
      MESSAGE_EDITED: 'message_edited',
      MESSAGE_SWIPED: 'message_swiped',
      CHAT_CHANGED: 'chat_id_changed',
      GENERATION_AFTER_COMMANDS: 'GENERATION_AFTER_COMMANDS',
      GENERATION_ENDED: 'generation_ended',
    },
    extension_prompt_types: { NONE: -1, IN_PROMPT: 0, IN_CHAT: 1, BEFORE_PROMPT: 2 },
    eventSource: {
      on(ev, cb) { (listeners[ev] = listeners[ev] || []).push(cb); },
      removeListener(ev, cb) { if (listeners[ev]) listeners[ev] = listeners[ev].filter((x) => x !== cb); },
    },
    setExtensionPrompt(key, value, pos, depth, scan) { injections[key] = { value, pos, depth, scan }; },
    updateChatMetadata(nv, reset) { chat_metadata = reset ? { ...nv } : { ...chat_metadata, ...nv }; },
    saveMetadata() { saved.push(JSON.parse(JSON.stringify(chat_metadata))); },
  });
  return { getContext, listeners, injections, saved, live: () => chat_metadata };
}
```

### 3.2 双 document 沙箱（不可省）
任何「跑在 iframe、挂 UI 到宿主」的脚本，用单 `document` 测等于假安全：
```js
const parentQ = new JSDOM('<!doctype html><html><body id="toppage"></body></html>');
const iframeQ = new JSDOM('<!doctype html><html><body id="scripthost"></body></html>');
const parentWin = parentQ.window;
const iframeWin = iframeQ.window;
Object.defineProperty(iframeWin, 'parent', { value: parentWin, configurable: true });

const winListeners = {};
const sandbox = {
  SillyTavern: { getContext: () => st.getContext() },
  console,
  window: iframeWin,
  document: iframeWin.document,
  navigator: iframeWin.navigator,
  addEventListener: (ev, cb) => { (winListeners[ev] = winListeners[ev] || []).push(cb); },
};
// 宿主专属 API 只挂父页面
parentWin.toastr = { success() {}, warning() {}, error() {}, info() {} };
parentWin.navigator.clipboard = { writeText: () => Promise.resolve() };
// 执行完后断言：面板在 parentWin.document，且 iframeWin.document 内零残留
```

---

## 四、证明测试不是空跑（反证纪律）

通过的测试可能是假通过（事件没触发、断言写空）。**每个关键测试都应做反向验证**：
- **用旧/坏写法跑同一场景必须红**。例如持久化测试里用 `src.replace('const ctx = () => getCtx() || {};', 'const ctx = ((c) => () => c)(getCtx() || {});')` 降级回「缓存 ctx」旧写法，确认测试立刻报错。
- **正向与反向断言成对出现**：
  - 测「空区块不清账本」→ 同时测「非空区块确实覆盖」；
  - 测「点按钮开/保存面板」→ 同时测「点标题不误关面板」；
  - 测「XSS 转义」→ 断言无新增标签元素 **且** `textContent` 保留原文。

---

## 五、专项测试手法

### 5.1 持久化回归（换引用 / 首启 / 群聊）
覆盖 6 个场景：① 加载 → `updateChatMetadata` 换引用 → 仍读到新对象（带降级反证）；② 首启预置写入 `live` 且触发 `saveMetadata`；③ 换引用后 `live` 完整；④ 「先读到空 meta → 再载入真实聊天」时序；⑤ 无 `chatId` 时不写任何预置；⑥ **群聊落盘**：造一个**只提供 `saveMetadata`、故意不提供 `saveChat`** 的假 ST 并模拟 `selected_group` 字符串 id，验证不报错且落盘体含目标 key。

### 5.2 防抖自动落盘（真定时器三层）
1. **排队**：改动后**立即**断言 `saved.length === 0`。
2. **合并**：快速连改 5 次后 `await sleep(防抖窗口 + 余量)`，断言落盘次数 **== 1**。
3. **结清**：改动后不等定时器，直接触发收集到的 `beforeunload` / `pagehide` 回调，断言落盘次数 **> 0**。
4. **不堆积**：模拟累加 30 条并多次落盘，断言唯一 id 数 == 30。

> 踩坑：① 别用会触发 `seedIfEmpty` 的 `CHAT_CHANGED` 造改动，会覆盖测试预置；② 关闭面板结清断言前先制造「待写」，否则无待写正确不落盘会误红。

### 5.3 防漂移与预览同源
- **最强做法（能内联就别造副本）**：如果预览页展示的就是面板本身，写生成器直接内联生产源码到 `<script id="xxx-prod-src">` 配极简假宿主（注意用字符串拼接而非模板字面量包源码，先断言不含 `</script`），漂移测试退化为逐字节 `===` 比对。
- **双 UI 共享核心（无法整份内联）**：参考 `test-drift.mjs` 的四层防线：
  1. **屏蔽字符串（含嵌套 `${}` 模板字面量）与注释后按花括号配对切函数**（比朴素 `return` 行匹配更稳，不被分支/字符串里的 `}` 骗到）；两侧用各自那份依赖组装命名空间，喂同一批边界语料（空值 / 仅空白 / 中英文冒号 / 含闭合标签 / 多行 CRLF）逐字节比对。
  2. **常量表正则抽取比对**：如 `const DEFAULT_CATS = [...]` 从两侧源码各自解析后比对，不硬编码期望值。
  3. **自动发现守卫放最前面**：扫两侧所有同名函数，若逐字相同（按**行首**切并归一最小公共缩进）却既未登记也未豁免，立即报「漏登记：X」退出（避免后续先抛 `ReferenceError` 掩盖原因）；沙箱 `return {...}` 从清单派生，消灭第三个登记点。
  4. **行尾一致性守卫**：检测所有源/产物文件，严禁同一文件内**混用** CRLF 与 lone LF。
- **产物 = 源守卫**：对 `script/*.src.js` 与根目录产物运行 `--check`；对工具卡运行 `test-card.mjs` 验证 JSON/PNG chunk 与源逐字一致、PNG 逐像素抽验、造坏卡反证。

### 5.4 XSS 转义审计：用行为测试替代静态扫描
静态扫 `innerHTML` 误报高且无法证明运行时行为。统一向**所有用户可写字段**（分类名/标题/正文/名词/文件名）灌入载荷：
```text
"><img src=x onerror="window.__xss=1">
```
逐个打开会拼接用户文本的界面与表单回填，断言：不生成任何 `<img>` 等注入标签、`__xss` 未置位、原文在 `textContent` 中完整可见。**并做一次反证**：临时拿掉一处 `esc()`，审计必须红。

### 5.5 轮次 / 幂等键 / 注入污染审计
- **轮次计数测试**必须连带触发 `GENERATION_AFTER_COMMANDS`（模拟重生成/swipe），否则压不到「最后一条 AI 下标幂等键」。
- **一次性指令测试**（如 `oneShotAlive`）须覆盖：待生成 / 生成中占位 AI / 回复落地不删 / 同深度重新生成保留 / 发下一条 user 消息后过期清除。
- **注入污染审计**：运行 `audit-injection.mjs` 打印 `setExtensionPrompt` 逐字节原文，验证空设定长度 0、外壳开销恒定（见 [AI提示词与世界书设计.md](./AI提示词与世界书设计.md) §5）。

---

## 六、CSS 布局与移动端软键盘几何验证（Playwright）

单元测试测不到 CSS 几何。真渲染真截图要点：
1. **从真脚本抽真 HTML + 真 CSS**：jsdom 跑真脚本打开面板后提取 `style.textContent` 与 `.mask.outerHTML`。
2. **⚠️ 补回作用域根节点包裹层**：若 CSS 写成 `#sjda-panel .xxx`，抽 HTML 时漏补 `<div id="sjda-panel" class="...">` 会导致所有规则一条不命中。渲染后用 `getComputedStyle` 校验关键属性（如 `borderRadius`、`position: fixed`）确认样式生效。
3. **量化横向溢出**：在 `320 / 360 / 390 / 414 / 640 / 641 / 900` 多档屏宽（`isMobile: true, hasTouch: true`）断言 `documentElement.scrollWidth <= window.innerWidth + 1` 且无元素 `right > innerWidth + 0.5`。
4. **软键盘几何验证（对应当前 `#sheld` 高度跟随方案）**：
   - jsdom 逻辑断言：核验 `syncPanelH` 在 `#sheld` 底边变化（模拟键盘弹出收窄 `#sheld`）时同步更新 `--sjda-h`；取不到 `#sheld` 时回退 `innerHeight`；编辑页视图类正确切换；**防回退断言**检查代码未重新引入已废弃的 `sjdb-typing` / `55vh` 聚焦骤缩逻辑。
   - 滚动兜底断言：桩函数 `getBoundingClientRect` 须返回「文档坐标 − `scrollTop`」（恒定矩形会造成二次累加滚动的假失败）；每次测试前先 `blur()` 再 `focus()`（已聚焦元素再 `focus()` 不触发 `focusin`）。
   - 双视口机制几何量测（如跑无头浏览器）：同时测「视口不缩 + 模拟底部键盘区」与「视口缩」两档，确保输入框与面板底边均位于键盘上沿之上，并做去掉跟随机制后重新被盖住的反证。
5. **非 ASCII 路径与缓存坑**：含中文路径的 `file://` URL 在部分无头浏览器里会静默截图失败 → 先拷至纯 ASCII 临时目录再打开，加 `?cb=Date.now()` 破缓存；改完 CSS 后**先重跑 `render-panel.mjs`** 刷新预览页再截图。
6. **测试交互小坑**：
   - 展开/折叠按钮是 toggle，测试辅助函数须先查展开态 DOM 是否存在再决定点不点；
   - 改了 `meta` 后只点当前已激活的 tab 可能直接 `return` 不重绘 → 先关面板再重开；
   - `console.warn(msg, errObj)` 在 jsdom 里会把 `Error` 对象打印成类似未捕获堆栈 → 仅拼 `err.message`。

---

## 六之二、真实无头浏览器（Playwright）全链路回归（v4.3.3–v4.3.6，已验证（静态））

`jsdom` 能快速覆盖状态、回滚与协议逻辑，但仍有盲区：**真实 CSS 横向溢出、单行 `<input>` 静默吞换行、隐藏桌面侧栏与移动抽屉选择器碰撞、「存了但界面没画」的字段、异步提取完整闭环**。原则上**绝不把日常回归测试转嫁给用户**——每修完一次真机问题都固化进 E2E：

1. **零侵入挂载 Harness**：用 Python `http.server` 直挂仓库，提供轻量内存 Harness 页（mock `SillyTavern.getContext()`、`getPresetManager('openai')`、`chatCompletionSettings` 与 `fetch`），直接加载生产 `index.js` + `style.css`（参考 `_test/v4/e2e-browser.py`）。
2. **双视口硬断言**：同时跑桌面端（`1280×800`）与移动端（`390×844`，`is_mobile=True, has_touch=True`），遍历全部视图并硬断言：
   - 零 `console.error` / `pageerror` / `HTTP >= 400`；
   - 移动端全视图及关键交互展开态 `scrollWidth <= clientWidth + 2`；
   - 全视图可见文本通过 `FORBIDDEN_VISIBLE` 黑名单巡检（零开发黑话、零裸 `ent_xxx` / JSON 泄露）。
3. **关键用户路径与请求体核验**：
   - 验证真实滚动位置保活（`scrollLeft` / `scrollTop` 前后对比）、跨弹窗未保存草稿保活、编辑保存后**页面可见回显**（而非只查存储对象）；
   - 在 mock `fetch` 拦截端核验发给副 API 的实际 `user` 消息正文（确认 `<draft>/<style>` 已剥离、长正文尾部未被截断、首轮不带 prefill、空回复自动重试、主预设读取与多行 prefill 保留 `\n`）。
4. **运行卫生**：执行 Python E2E 加 `PYTHONDONTWRITEBYTECODE=1`（同时 `.gitignore` 忽略 `__pycache__/`），避免污染工作树。

---

## 七、标准回归跑法（仓库根目录）

```bash
# v4.x ST 原生扩展
find src _test -name '*.js' -o -name '*.mjs' | xargs -n1 node --check
for f in _test/v4/test-*.mjs; do node "$f" || exit 1; done
node -e "const m=JSON.parse(require('fs').readFileSync('manifest.json','utf8')); import('./src/core/constants.js').then(c=>{ if(m.version!==c.WB4_VERSION) process.exit(1); console.log('MANIFEST OK', m.version); })"
PYTHONDONTWRITEBYTECODE=1 python3 _test/v4/e2e-browser.py

# 历史脚本仓参考（若含构建器/工具卡/审计脚本）
node script/build-scripts.mjs --check   # ① 产物 = 源
node _test/audit-injection.mjs          # ② 注入污染审计
```

> 参考规模：《世界基底（自动）》v4.3.6 含 8 套 `_test/v4/test-*.mjs`（64 项单测）+ 双视口 Playwright E2E `_test/v4/e2e-browser.py`。

---

## 八、交付前自检清单

- [ ] `node --check`、版本联动校验（`manifest.json` / 运行时常量 / `style.css?v=`）通过
- [ ] 全部逻辑回归与双 document DOM 回归全绿，无意外 `SKIP`
- [ ] 双视口 Playwright E2E 全绿（零报错、移动端零横向溢出、零黑话/裸 ID 泄露）
- [ ] 关键新 bug 补有反向断言与坏变体反证
- [ ] 依赖缺失降级路径测过
- [ ] 注入类功能跑过污染审计（外壳开销恒定、空设定长度 0）
- [ ] 双份实现跑过防漂移测试（函数 + 常量 + 自动发现守卫 + 行尾一致性）
- [ ] 跨轮状态跑过换引用持久化测试与群聊无 `saveChat` 测试
- [ ] 测试脚本无硬编码用户名、盘符或父级中文目录名
- [ ] 交付说明明确区分「已实测 / 已静态验证 / 需真机验证」
