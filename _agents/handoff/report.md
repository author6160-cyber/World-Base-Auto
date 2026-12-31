# Task T-010 执行汇报（Worker · Round 1）

- **状态**：`READY_FOR_REVIEW`
- **版本**：`6.15.0` → `6.16.0`（分支 `dev`）
- **归档方案**：`_docs/方案-v6.16.0-用户输入设定标签与原生快速回复栏融合.md`

## 改动文件清单
- `script/src/00-header.js`：`VERSION` 升至 `'6.16.0'`。
- `index.js`：
  - 新增多行/多块/嵌套括号/代码围栏与行内反引号保护的 `scanInputTags` / `extractInputTags` / `stripInputTags` / `insertInputTagAtSelection`，保留兼容导出 `stripPlotDirectives` 与 `insertPlotTagAtSelection`。
  - `worldBaseAutoInterceptor` 先保存 `origChat = chat.slice()`，新增与 `12-we-engine.js` 同构的 `floorWeKey(m)`；历史 `【设定：…】` 仅在紧随 AI 楼层存在 `sjda_ops.patches[key]` 且 `!p.worldOff` 时剥离，未入库或 `worldOff` 时暂缓剥离。
  - 重构 `mountPlotQuickBar` / `removePlotQuickBar` / `syncPlotQuickBar`：可见 `#qr--bar` 时将 `#sjda-input-qr-group`（紧邻 `【剧情】` + `【设定】`）嵌入其最后一个可见 `.qr--buttons`（无则直接进 `#qr--bar`）；隐藏/缺失时降级为 `#sjda-plot-qr-bar`；挂载轻量 `MutationObserver` 自愈守护，卸载时断开并清理。
  - 修复 `bindTagGroupClick` 派发 `input` 事件时优先使用 `doc.defaultView.Event`（解决 JSDOM 跨 realm 构造器问题）。
  - 更新设置抽屉 `plotQuickBtn` 与 `stripOldPlotTags` 文案（保留键名不变）。
- `style.css`：新增 `#sjda-input-qr-group` 行内弹性布局，并共享 `.sjda-plot-qr-btn` 样式至两容器。
- `script/src/04-story-inject.js`：新增同源 `scanInputTags` / `extractInputTags`；升级 `PLAY_PLOT_TAG_RULE` 为双标签规则；`injectCore` 支持空设定下含 `【剧情：`/`【设定：` 时冷启动注入（主模式含 `【设定：` 时同步注入 `recordBlock`）。
- `script/src/05-ui-core.js`：`playModeBarHtml()` 底部提示文案同步为双标签与多行说明。
- `script/src/07-ui-pages.js`：`recordBlock()` 两个分支均补充用户输入含 `【设定：…】` 时忠实落库说明。
- `script/src/10-subapi.js`：`mgrSystemPrompt()` 最高原则 1 开出 `【本轮作者钦定设定】` 唯一例外（方案 A）；`mgrFloorDialogueParts()` 提取 `authorSettings` 并更新 `userHdr`；`mgrUserPrompt()` 在 `!dirOnly && writeWorld && authorSettings.length` 时置顶输出权威区；`mgrRunFloor()` 在 `!writeWorld` 时标记 `worldOff: true`。
- `manifest.json` / `ext/editor.js` / `script/编辑器.src.js`：由 `node ext/build-ext.mjs` 同步构建（`6.16.0`）。
- `_test/test-extension.mjs` / `_test/test-v2.mjs`：更新既有断言并补齐多行/嵌套/代码保护、防丢保险、`#qr--bar` 融合与自愈/降级、空设定冷启动及副 API 权威区/worldOff 全量回归。

## 验证摘要
- `node ext/build-ext.mjs --check`：通过（`manifest.json` = `6.16.0`，产物 = 源）。
- `node books/build.mjs --check`：通过（产物 = 源，3 条 / 3043 字）。
- `node _test/test-drift.mjs`：**58 通过 / 0 失败**。
- `ST_JSDOM_URL=file:///tmp/st-jsdom/node_modules/jsdom/lib/api.js node _test/test-extension.mjs`：**110 通过 / 0 失败**（0 SKIP）。
- `node _test/test-v2.mjs`：**587 通过 / 0 失败**。
- 其余 27 个测试文件（含 `test-world-edit.mjs` / `test-worldbook-sync.mjs` / `test-worldbook.mjs` / `test-desktop.mjs` 等）全部 **0 失败**。

## 偏差与既有问题说明
- `_test/test-ui-v2.mjs:2652` 在带 `jsdom` 运行时抛既有 `ReferenceError: openP is not defined`（v6.10.0 自然因果测试段既有夹具问题，不在 T-010 改动范围内，未擅自修改）。
- 禁止清单文件 `git diff` 为零；`main` 分支未触碰。
