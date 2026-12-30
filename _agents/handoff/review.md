# Review: T-005 (Round 1)

- **Verdict**: CHANGES_REQUESTED

## Checked Criteria
- [x] 红线零触碰：`01/02/03/04/12/13`、`books/*`、`桌面编辑器.html` 与 `index.js` 拦截器/隐藏/世界书逻辑 `git diff` 均为零改动；`main` 未触碰。
- [x] 构建与基础回归：`ext/build-ext.mjs --check`、`books/build.mjs --check`、`test-drift.mjs`（57/0）及 26 支测试全数通过；全仓纯 LF；`09-panel.css` 无反引号/反斜杠、括号与 `@media` 闭合。
- [x] 玩家页金钱 3 列 KPI、叙事视角 Segmented Control + 自然因果 Toggle Switch、设定页 3×2 窄屏工具网格、配置页 `.sjda-cfgcard` 分组、设置抽屉卡片行、宿主 `style.css` 均符合设计方向与 DOM 契约。
- [ ] `09-panel.css` 重复规则清理、副 API 状态条左色条层叠顺序与移动端 `16px` 防缩放覆盖存在 3 处缺陷（见下方 1–3）。
- [ ] 悬浮球 `mountFloatingBall()` 存在重建监听泄漏与移动端拖拽防误触窗口过短问题，且缺少拖拽防误触回归用例（见下方 4–5）。

## Issues & Required Fixes

1. **`script/src/09-panel.css:604-606`** — `.sjda-mgrbar.is-running` / `.is-err` / `.is-ok` 把 `border-color` 写在 `border-left-color` 之后，CSS 简写 `border-color` 会直接把刚设置的 3px 左强调色条覆盖回浅色 `*-bd` → 将三行中的 `border-color` 全部移至 `border-left-color` 之前（如 `border-color:var(--sjda-info-bd);border-left-color:var(--sjda-info);background:var(--sjda-info-bg);`）。

2. **`script/src/09-panel.css:425` 与 `script/src/09-panel.css:483`** — `.sjda-pickhint` 仍存在两处顶层重复声明（L483 覆盖 L425 的 `font-size` 并给导入行 `.sjda-pickrow` 内的 `.sjda-pickhint` 强加了 `margin-bottom:6px`），未满足验收标准 2 → 合并为单一基础规则 `.sjda-pickhint{font-size:12px;line-height:1.6;color:var(--sjda-muted);margin:0 0 6px 2px;}`，并用 `.sjda-pickrow .sjda-pickhint{flex:1 1 150px;min-width:0;margin:0;}` 区分导入行内提示（删掉重复的顶层 `.sjda-pickhint`）。

3. **`script/src/09-panel.css:525-559` 对比 `script/src/09-panel.css:597,600,613,653`** — 移动端 `@media (max-width:640px)` 的 `font-size:16px` 规则位于 L558，但文件后段的 `.sjda-nbtype`（L597，`12.5px`）、`.sjda-textarea.sjda-nbtext`（L600，`13.5px`，选择器优先级更高）、`.sjda-nbactor`（L613，`12.5px`）与 `.sjda-assistin`（L653，`13px`）覆盖了移动端 `16px`，导致 iOS Safari 聚焦下一步剧情节拍框或副 API 助手输入框时仍会触发自动缩放 → 在文件末尾新增（或并入末段）`@media (max-width:640px)` 规则，确保 `.sjda-textarea.sjda-nbtext, .sjda-nbtype, .sjda-nbactor, .sjda-assistin { font-size: 16px; }`。

4. **`index.js:1653-1657`, `index.js:1675-1679`, `index.js:1756`** — 悬浮球 3 处健壮性缺陷：
   - L1675–1679：`mountFloatingBall()` 在 `#sjda-fab` 被外部 DOM 移除后重建按钮时直接覆盖 `fabCleanup`，**未先调用旧的 `fabCleanup()`**，导致旧 `window` 上的 `pointermove` / `pointerup` / `pointercancel` / `resize` 监听泄漏 → 在 `doc.createElement('button')` 前先清理旧 `fabCleanup`（`if (typeof fabCleanup === 'function') { try { fabCleanup(); } catch (e) {} fabCleanup = null; }`）；
   - L1756：`suppressClickUntil = Date.now() + 50` 仅 50ms，在移动端触屏/WebView 上 `pointerup` 到合成 `click` 延迟常达 100~300ms，拖完松手仍可能误开面板 → 改为 `Date.now() + 400`；
   - L1653–1657：`fabViewport()` 优先从 `(getChatDocument() && getChatDocument().defaultView)` 读取 `innerWidth` / `innerHeight`，再回退 `window` / `globalThis`，并在绑定 `resize` / `pointermove` / `pointerup` 时使用同一宿主 `win`。

5. **`_test/test-extension.mjs:740-776`** — 悬浮球回归用例缺少「拖拽防误触 + 位置持久化」验证 → 补充用例：在 `#sjda-fab` 上派发 `pointerdown` → 位移 ≥ 6px 的 `pointermove` → `pointerup` → 紧接 `fab.click()`，断言**不会打开 `#sjda-panel`**，且位置吸附后持久化写入 `localStorage['sjda_fab_pos']`（兼容 JSDOM 环境无 `PointerEvent` 时用 `Event` 附 `clientX`/`clientY`/`pointerId` 字段触发）。

## Summary
整体架构、视觉方向与红线把控非常扎实，但发现 3 处真实 CSS 层叠/移动端缩放缺陷、1 组悬浮球监听泄漏与移动端误触窗口问题及 1 处测试缺口。请逐项修复后重建产物（`node ext/build-ext.mjs`），跑通 `build-ext --check`、`test-drift.mjs`、全量测试（含 jsdom 下 `test-extension.mjs` 悬浮球新用例）后回传 Round 2 复验。
