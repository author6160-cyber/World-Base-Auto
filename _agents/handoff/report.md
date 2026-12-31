# Task T-006 执行汇报（Worker）

- **任务**：剧情分卷大总结（L1/L2 森林）与事件流水优化（`v6.12.0`）
- **状态**：`READY_FOR_REVIEW`
- **分支 / 基线**：`dev`（严禁触碰 `main`）

## 改动文件清单
- `script/src/00-header.js`：`VERSION` 升至 `6.12.0`。
- `script/src/04-story-inject.js`：落地不可变 L1/L2 分卷数据模型与 `STORY_SUM_CFG_DEF`、句末智能截断 `storySmartClip`、森林派生与最小拆解降级算法（`storyBuildIndex` / `storySelectChronicle` / `storyBrokenSummaryIds` / `storyUnsummarizedEvents`）；放宽事件上限至 140/100 字与 24 条/1600 字安全预算；`storyPruneDeadEvents()` 增加 `autoSumAt` 钳制；切聊天重置 `UI.sumSel`。
- `script/src/07-ui-pages.js`：拆分 L1/L2 两套保真压缩 Prompt；实现不可变封卷 `storyGenSummary`（含单卷重生成 L1/L2）、`storyMergeL2` 与 `storyMaybeAutoMergeL2`；升级 `storyMaybeAutoSummary`（30 轮增量 / 20+3 条兜底 / 留尾 3 条 / 幂等防重）；新增 `summaryDelete` 并升级 `summaryEditSheet`/`summaryEditOk`/`summaryClear`；重绘「剧情卷宗」卡片（折叠历史卷与 L2 原分卷、勾选合卷、参数配置格）；`injPageHtml()` 增加总览/分卷/事件层级计数。
- `script/src/05-ui-core.js`：新增 `UI.sumSel`；`storyEventsCardHtml()` 区分未归卷/已归卷并标注 `留尾` 与所属卷号 `第N卷`；`openEventSheet()` 字数提示更新为 ≤80（上限 140）。
- `script/src/10-subapi.js`：增强 `@ 事件` 时间锚点与命题保真约束；管理员上下文新增 1 行 `【上一卷衔接】` 并扩充最近事件参考窗口至 12 条。
- `script/src/11-sheets-export.js`：面板打开重置 `UI.sumSel`；注册 `data-sjda-sumsel` / `data-sjda-sumcfg` / `data-sjda-sumdel` / `data-sjda-summerge` 并向 `sumregen`/`sumedit`/`sumeditok` 透传卷 id。
- `script/src/13-templates-boot.js`：暴露并清理测试钩子 `hostWin().__sjdaStoryMergeL2`。
- `script/src/09-panel.css`：新增 `.sjda-vol*` 卷宗卡片、L2 徽标、受损警示、子卷折叠与参数格样式（无反引号、无反斜杠）。
- `script/编辑器.src.js`、`ext/editor.js`、`manifest.json`：由 `node ext/build-ext.mjs` 自动同步（`6.12.0`）。
- `_test/test-v2.mjs`、`_test/test-ui-v2.mjs`：适配不可变分卷与默认阈值（保留全部既有交互与 P0 弹窗回归覆盖）。
- `_test/test-story-volumes.mjs`：新增分卷大总结专项回归（10 项断言）。

## 验证摘要
- `node ext/build-ext.mjs --check` → PASS（`manifest.json` = `6.12.0`，产物与源码一致）。
- `node books/build.mjs --check` → PASS。
- `node _test/test-drift.mjs` → **57 通过 / 0 失败**（纯 LF、CSS 括号与 `@media` 闭合、无反引号/反斜杠）。
- `node _test/test-story-volumes.mjs` → **10 通过 / 0 失败**（黑洞消除、L1 智能截断、4 卷全保留、自动/手动 L2 合卷、删楼局部降级与单卷恢复、旧档兼容、`events=0` 纯轮数模式）。
- `node _test/test-v2.mjs` → **579 通过 / 0 失败**。
- 其余非 jsdom 测试（`autosave` / `base` / `bugfix-268` / `cats` / `persist` / `persona-template` / `rel-multi` / `trigger` / `worldbook` / `worldbook-sync` / `world-edit`）→ 全部退出码 0、0 失败。
- 使用临时目录安装 `jsdom`（未污染仓库）运行 `node _test/test-ui-v2.mjs`：`5u` 与 `5aa`（P0 sumedit）全部 **0 失败**。

## 偏差与备注
- 禁改清单文件（`books/*`、`桌面编辑器.html`、`index.js`、`style.css`、`01/02/08/10b/12`）`git diff` 为零；未向仓库引入任何第三方依赖。
- 临时安装 `jsdom` 跑 `test-ui-v2.mjs` 时发现仓库既有问题：`_test/test-ui-v2.mjs:2652`（v6.10.0 用例）调用未定义的 `openP()`，属任务外既有缺陷，未越权修改。
- 云端沙盒默认未预装 `jsdom`，因此批量命令中依赖 `jsdom` 的旧 UI 脚本输出 `SKIP`（未失败）。
