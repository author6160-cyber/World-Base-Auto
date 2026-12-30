# Task T-002 Report: 开场白（第 0 楼）保护与副 API 设定共创助手（v6.9.0）

- **Status**: `READY_FOR_REVIEW`
- **Branch**: `dev`（未触碰 `main`）
- **Round**: 1
- **Version**: `6.9.0`（`manifest.json` / `00-header.js` / `ext/editor.js` / `script/编辑器.src.js` 同步）

## 改动文件清单
- `script/src/00-header.js`：`VERSION` 升至 `'6.9.0'`。
- `ext/build-ext.mjs`：`EDITOR_MODULES` 在 `'10-subapi.js'` 后注册 `'10b-assist.js'`。
- `script/src/10-subapi.js`：`orgCallModel` 支持 `opts.messages` 多轮透传与 `generateRaw` 兜底；新增 `MGR_SWIPE_DELAY_MS = 1600`、`skipOpeningFloor`（默认开）、`mgrIsOpeningOnly`/`mgrOpeningOnlyNow`；`mgrRunFloor` 第 0 楼自动门禁与 `openingDoneKey`；`mgrFloorDialogueParts`/`mgrUserPrompt` 首轮正式回复自动并入未入库第 0 楼（从 `histSlice` 去重并纳入分层上下文匹配）；`mgrAfterMessage(opts)` 支持 `delayMs`；`mgrUndoFloor` 撤销第 0 楼时清 `openingDoneKey`；`cfgPageHtml` 新增 `data-sjda-mgrskip0`。
- `script/src/12-we-engine.js`：`readOps()` 保留 `openingDoneKey`（防 `writeOps()` 丢字段）。
- `script/src/10b-assist.js`（新建）：实现 `sjda_assist_chat` / `sjda_assist_snap`、`assistSystemPrompt`、`assistParseReply`（含 `isAtLine` 拦截）、代码级三档硬权限过滤（`read` / `create` / `edit` + `lock` / `orgLock` / 玩家身份控制项 / 已停用分类新增拦截）、沙盒 Diff 预演与逐项勾选应用、一键无损撤销（同时还原 `base` 与 `goals`）、`assistSend`/`assistStop`/`assistClear`/`assistSetPerm` 及抽屉 UI。
- `script/src/04-story-inject.js`：`CHAT_CHANGED` 调 `assistResetRuntime()`；`MESSAGE_SWIPED` 传 `{ delayMs: MGR_SWIPE_DELAY_MS }`。
- `script/src/05-ui-core.js`、`script/src/07-ui-pages.js`：第 0 楼未开局等待提示；顶栏「助手」（`data-sjda-assist="1"`）与设定方向页「💬 聊需求共创」（`data-sjda-assist="dir"`）。
- `script/src/09-panel.css`：新增助手抽屉/权限胶囊/气泡/审单卡片样式（无反引号、无反斜杠）。
- `script/src/11-sheets-export.js`：绑定 `data-sjda-mgrskip0` 与全部 `data-sjda-assist*` 事件及 `Ctrl/Cmd+Enter`。
- `script/src/13-templates-boot.js`：暴露并清理 `__sjdaAssist*` 调试/测试钩子。
- `_test/test-v2.mjs`、`_test/test-ui-v2.mjs`：旧 swipe 反馈测试等待时间适配 `1600ms`；新增 `§38`（15 项）与 v6.9.0 UI 用例（12 项）。
- 构建产物：`script/编辑器.src.js`、`ext/editor.js`、`manifest.json`。

## 验证摘要
- `node ext/build-ext.mjs --check`：通过（`manifest.json` = `6.9.0`，产物 = 源）。
- `node books/build.mjs --check`：通过（3 条，2803 字）。
- `node _test/test-drift.mjs`：**55 通过 / 0 失败**（纯 LF、CSS 括号平衡、版本一致）。
- 全量 26 支 `_test/test-*.mjs`（含 `/tmp/jsdom-env` 实跑全部 13 支 UI 测试）：**1596 通过 / 0 失败 / 0 SKIP**（`test-v2` 551 / `test-ui-v2` 371 / `test-desktop` 199 / `test-extension` 69 / `test-worldbook` 44 / `test-worldbook-sync` 43 / `test-cats` 24 等）。
- `node _test/audit-injection.mjs`：退出码 0。

## 偏差与修复说明
- 实测发现并已顺手修复 3 处真实缺陷：
  1. `12-we-engine.js` `readOps()` 补带 `openingDoneKey`，避免 `writeOps()` 丢弃标记导致首轮重复并入第 0 楼。
  2. `10b-assist.js` `assistChatSlot` 的 `isEmpty` 改为仅当 `perm === 'create'` 且无消息时视为为空，确保 `read`/`edit` 档位在空对话下也能持久化。
  3. `10b-assist.js` `assistParseReply` 在 `weParseLine` 前显式调 `isAtLine(s)` 拦截 `@` 场景/事件行。
- 仓库外临时目录 `/tmp/jsdom-env` 仅用于实跑 UI 测试，未改动仓库依赖；完成后已移除 `~/node_modules` 软链。
