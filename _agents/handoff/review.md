# Review: T-005 (Round 2)

- **Verdict**: APPROVED

## Checked Criteria
- [x] **修复项 1（`script/src/09-panel.css:604-606`）**：`.sjda-mgrbar.is-running` / `.is-err` / `.is-ok` 已将 `border-color` 移至 `border-left-color` 之前，3px 状态强调左色条生效。
- [x] **修复项 2（`script/src/09-panel.css:425-426`）**：`.sjda-pickhint` 合并为单一基础规则并用 `.sjda-pickrow .sjda-pickhint` 区分导入行提示，顶层无冲突重复定义。
- [x] **修复项 3（`script/src/09-panel.css:659-664`）**：末段 `@media (max-width:640px)` 补齐 `.sjda-textarea.sjda-nbtext` / `.sjda-nbtype` / `.sjda-nbactor` / `.sjda-assistin` 的 `font-size:16px`，彻底防 iOS Safari 聚焦缩放。
- [x] **修复项 4（`index.js:1653-1657, 1685-1688, 1766, 1786`）**：新增 `fabHostWin()` 统一宿主 `defaultView`、重建前先清理旧 `fabCleanup()` 防监听泄漏、拖拽防误触窗口放宽至 `400ms`。
- [x] **修复项 5（`_test/test-extension.mjs:752-789`）**：已补齐悬浮球拖拽 ≥ 6px 抑制 `click` 不弹面板与 `localStorage['sjda_fab_pos']` 持久化回归用例，且 jsdom 实跑 15/15 全过。
- [x] **全量红线与构建校验**：`01/02/03/04/12/13`、`books/*`、`桌面编辑器.html`、`index.js` 拦截器/隐藏/世界书逻辑 `git diff` 零改动；`ext/build-ext.mjs --check`、`books/build.mjs --check`、`test-drift.mjs`（57/0）全部通过，`manifest.json` = `6.11.0`，全仓纯 LF，`main` 未触碰。

## Summary
Round 1 提出的 5 项缺陷已全部精准修复并同步重建产物，全量校验通过且严格遵守零后台/逻辑/注入红线。Task T-005（v6.11.0）验收通过（APPROVED / DONE），用户可在酒馆 `dev` 分支直接点击更新实测新前端 UI 与悬浮球入口。
