# Task T-005 Round 2 修复汇报（v6.11.0）

- **状态**：`READY_FOR_REVIEW`（Round 2）
- **分支**：`dev`（未触碰 `main`）
- **方案归档**：`_docs/方案-v6.11.0-前端UI整体优化与悬浮球入口.md`

## Round 1 Review 5 项逐项修复
1. **副 API 状态条左色条被覆盖**（`script/src/09-panel.css`）：将 `.sjda-mgrbar.is-running` / `.is-err` / `.is-ok` 的 `border-color` 移至 `border-left-color` 之前，保留 3px 左侧强调色条。
2. **`.sjda-pickhint` 重复声明**（`script/src/09-panel.css`）：删除末尾重复顶层规则，合并为单一基础规则并用 `.sjda-pickrow .sjda-pickhint` 精准控制导入行内间距。
3. **移动端 `16px` 防缩放覆盖**（`script/src/09-panel.css`）：在文件末段追加 `@media (max-width:640px)`，强制 `.sjda-textarea.sjda-nbtext` / `.sjda-nbtype` / `.sjda-nbactor` / `.sjda-assistin` 为 `font-size:16px`。
4. **悬浮球监听泄漏、防误触窗口与宿主 `window` 统一**（`index.js`）：
   - 新增 `fabHostWin()` 优先取 `getChatDocument()?.defaultView`，同时用于 `fabViewport()` 与 `pointermove`/`pointerup`/`pointercancel`/`resize` 监听绑定；
   - `mountFloatingBall()` 重建 `#sjda-fab` 前先调用并清空旧 `fabCleanup()`，防止监听泄漏；
   - `suppressClickUntil` 从 `+50ms` 延长至 `+400ms` 适配移动端触屏延迟。
5. **补充拖拽防误触与位置持久化测试**（`_test/test-extension.mjs`）：新增 `pointerdown` → 位移 ≥ 6px `pointermove` → `pointerup` → 紧接 `fab.click()` 断言不打开 `#sjda-panel`，并断言 `localStorage['sjda_fab_pos']` 已持久化有效 `{ side, yRatio }`。

## 重建产物
- `ext/editor.js` / `script/编辑器.src.js` / `manifest.json`：已通过 `node ext/build-ext.mjs` 同步重建（`6.11.0`）。

## 验证摘要
- `node ext/build-ext.mjs --check` & `node books/build.mjs --check`：通过（全部产物 = 源，`manifest.json` = `6.11.0`）。
- `node _test/test-drift.mjs`：**57 通过 / 0 失败**（纯 LF、CSS 括号与 `@media` 闭合、无反引号/反斜杠、v6.11.0 样式类守卫全过）。
- `for f in _test/test-*.mjs; do node "$f" || exit 1; done`：全部 26 支测试退出码 0（默认环境未预装 `jsdom`）。
- 临时挂 `jsdom` 实跑 `test-extension.mjs`：新增悬浮球全部 **15/15 PASS**（含拖拽防误触与 `localStorage['sjda_fab_pos']` 持久化）；整体 98 通过 / 1 失败（既有 `点击【剧情】按钮包裹选区并派发 input 事件`，非本次变更）。
- 红线核查：`01/02/03/04/12/13`、`books/*`、`桌面编辑器.html`、`index.js` 拦截器/隐藏/世界书逻辑零改动。
