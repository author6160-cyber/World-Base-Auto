# Execution Report: Task T-003 (v7.0.0)

- **Status**: `READY_FOR_REVIEW`
- **Role**: Worker（轻模型）
- **Branch**: `dev`（未触碰 `main`）
- **Version**: `6.9.0` → `7.0.0`

## 改动文件清单
- `script/src/00-header.js`: 升级 `VERSION` 为 `7.0.0`。
- `ext/build-ext.mjs`: 在 `EDITOR_MODULES` 的 `05-ui-core.js` 后注册 `06-blueprint.js`。
- `script/src/06-blueprint.js`（新增）: 落地 `sjda_blueprint` 数据槽、`bpNorm`/`bpStable`/`bpActiveAct`、`bpInjectBlock`（按需 ≤2 节点 / ≤2 伏笔 / ≤1 归档卷、物理隔离一切 `secret`、三模式护栏与下一步协同）、`@ 节点`/`@ 伏笔` 核销与 `floorLog` 回退、`<blueprint_edit>`/`<next_edit>` 解析与权限硬拦、分卷归档、直落节拍/助手拆拍及 `.sjda-bpbox` UI 与浮层。
- `script/src/04-story-inject.js`: `injectCore` 接入 `bpBlk`；`storyDropFloorKeys`/`storyPruneDeadEvents` 联动蓝图回退；`CHAT_CHANGED` 重置蓝图 UI 临时态。
- `script/src/10-subapi.js`: `mgrSystemPrompt` 补可选核销格式；`mgrUserPrompt` 仅在非空蓝图时附加核销参考；`mgrRunFloor` 路由 `@ 节点`/`@ 伏笔` 至 `bpApplyAt`。
- `script/src/12-we-engine.js`: `weAddV2`/`weUpdV2`/`weUpdV2Player`/`weApply` 仅当 `opts.allowAuthorPlan === true`（默认 `false`）时放行 `长期规划`。
- `script/src/10b-assist.js`: 扩展 `world`/`story` 双模式、`assistStorySystemPrompt`（全量含真相+现场+最近对话+人物规划）、`<blueprint_edit>`/`<next_edit>` 审单预览与勾选、仅 `story` 审单传 `allowAuthorPlan: true`、综合签名与 4 槽原子撤销、模式胶囊与快捷按钮、`openAssistSheet('story', opts)`。
- `script/src/05-ui-core.js`: `storyPageHtml` 在 `storyMgrBarHtml()` 后挂载 `bpStoryBarHtml(base)`（使用 `.sjda-bpbox`，不破坏 4 张 `.sjda-pfcard`）。
- `script/src/07-ui-pages.js`: `injPageHtml` 新增 `data-sjda-injbp` 展示长篇蓝图软注入预览。
- `script/src/09-panel.css`: 新增 `.sjda-bpbox` 与 `.sjda-assistmodes` 作用域样式（无反引号/反斜杠，括号平衡）。
- `script/src/11-sheets-export.js`: 绑定全部 `data-sjda-bp*` / `data-sjda-assistmode` / `b`、`n` 勾选框，新增默认关闭的「附带长篇蓝图」导出与导入还原。
- `script/src/13-templates-boot.js`: 暴露并清理 `__sjdaBp*` 与 `__sjdaAssistSetMode`。
- 构建产物同步: `script/编辑器.src.js`、`ext/editor.js`、`manifest.json`（`7.0.0`）。
- 测试与审计: `_test/test-v2.mjs` 新增 `§39`；`_test/test-ui-v2.mjs` 新增 v7.0.0 UI 回归；`_test/audit-injection.mjs` 新增 H 段字符账单。

## 验证摘要
- `node ext/build-ext.mjs --check`: exit 0（零漂移，`manifest.json` = `7.0.0`）
- `node books/build.mjs --check`: exit 0
- `node _test/test-drift.mjs`: `56 通过 / 0 失败`（纯 LF、CSS 括号平衡、无旧引擎文件与 9 个禁止符号）
- `node _test/audit-injection.mjs`: 正常，H 段长篇蓝图块 ≈ 253 字符，幕后真相泄漏 = **否**
- 全量 26 支 `_test/test-*.mjs`（使用 `/tmp/jsdom-env` + `ST_JSDOM_URL`）: **0 失败 / 0 SKIP**
  - `test-v2.mjs`: `567 通过 / 0 失败`（含 `§39` 全部 12 项新断言）
  - `test-ui-v2.mjs`: `378 通过 / 0 失败`（含 4 张 `.sjda-pfcard` 守卫、`.sjda-bpbox`、真相显隐、直落节拍、`data-sjda-injbp`、编剧模式胶囊）
  - `test-desktop.mjs`: `199 通过 / 0 失败`；`test-extension.mjs`: `69 通过 / 0 失败`；`test-worldbook.mjs`: `44 通过 / 0 失败`

## 偏差说明
- 无架构/范围偏差；未修改 `books/frag/*.md`、`books/sub/*.md`、`桌面编辑器.html`、`index.js`。
- 过程中修正了新增测试自身的三处调用名（`boot`→`makeHarness`+`run`、`mk()`→`openCur()`/`parentWin`、`__sjdaMgrRunFloor`→`__sjdaMgrNow`、`MESSAGE_DELETED`→`message_deleted`），生产代码一次绿。
