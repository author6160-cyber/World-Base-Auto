# T-008 Execution Report（v6.14.0 · Round 1）

- **Status**: `READY_FOR_REVIEW`
- **Branch**: `dev`（未触碰 `main`）
- **Task**: 第二期运维工具包——#3 零 LLM 本地体检与双条目无损合并 + #2 开局冷启动拆解（复用 `10b-assist.js`）+ #4 副 API 漏层检测与按需区间补录

## 改动文件清单
- `script/src/00-header.js`：`VERSION` 升至 `6.14.0`。
- `script/src/02-store.js`：新增 `validateMergePair`、`previewMergeItems`、`mergeItems`（共用 `runMergeItemsInPlace`），禁玩家/禁自合/禁人物动物互合；合并字段（含 `技能`/`补充` 等拼接）、触发词（保留 `src.title`）、控制项、秘密；地理树防成环与子节点重挂；R1–R8 关系边去重防自环并调 `placeNormalize`；全局 `secrets[].knowIds` 与玩家 `debts[].ref`/`creditorRef`/`items[].relic` 替换；源条目与冲突边同组进回收站，`writeBase` + `storyReplacePresentId` + `weMarkBasis()` + `inject()`。
- `script/src/04-story-inject.js`：新增 `storyReplacePresentId(srcId, dstId)`；`CHAT_CHANGED` 钩子中止并重置 `mgrCatchupState`。
- `script/src/08-maint.js`：实现 `auditBaseLocal(base, story)`（检出 `dup_exact`/`dup_near`/`req_missing`/`req_placeholder`/`trigger_broad`/`trigger_redundant`/`trigger_dup`/`rel_dangling`/`ejs_conflict`/`scene_unmapped`/`orphan_rel`）；`curHeadHtml` 增 `体检`/`合并` 按钮；实现 `openLocalAuditSheet()`、`renderMergePreviewHtml()`、`openMergeSheet()`。
- `script/src/10b-assist.js`：扩展 `assistSend` 支持 `opts.forceCreate` 与 `opts.displayText`；新增 `assistCollectImportSource`（支持当前角色卡 + 可选内嵌/绑定世界书并跳过 `【世界基底（自动）】`、`14000` 字截断；粘贴原文 `16000` 字截断）、`assistRunDecompose`（强制 `create` 审单流不自动写库）与 `openDecomposeSheet()`；抽屉顶栏与空态增 `📥 开局拆解` 按钮。
- `script/src/10-subapi.js`：新增 `mgrCatchupState`、`mgrScanMissingFloors()`（跳过未开局/`openingDoneKey`/首条正式 AI 已补丁的第 0 楼）、`mgrRunCatchup(indices)`（升序、支持 `stopReq` 与切聊防串写）、`mgrStopCatchup()`、`openCatchupSheet()`、`paintCatchupSheet()`；`cfgPageHtml` 副模式区增 `检查漏同步楼层` 按钮（不新增 `.sjda-mgrpick`）。
- `script/src/05-ui-core.js`：`storyMgrBarHtml()` 内增紧凑 `补录` / `补录(N)` 按钮（保持 `[data-sjda-story] > .sjda-pfcard` 4 卡直接子元素契约）。
- `script/src/11-sheets-export.js`：绑定全部新增浮层与操作委托（`localaudit`/`mergeopen`/`mergepair`/`mergeok`/合并下拉实时预览、`assistdecomp`/`decompmode`/`decompgo`、`mgrcatchup`/`catchsel`/`catchrun`/`catchstop`）。
- `script/src/09-panel.css`：新增体检分级徽标、合并预览卡片、拆解切换条、补录进度条样式（无反引号/反斜杠）。
- `_test/test-ops-tools.mjs`：新增纯 Node（0 `jsdom`、0 SKIP）专项回归测试，覆盖体检全部检测码、双条目合并全量迁移与防环、开局拆解采集与 `create` 审单、漏层扫描与升序补录。

## 验证结果
- `node ext/build-ext.mjs && node ext/build-ext.mjs --check`：通过（`manifest.json` = `6.14.0`，产物 = 源）。
- `node books/build.mjs --check`：通过（3 条，正文 **3043 字**）。
- `node _test/test-drift.mjs`：通过（0 失败，纯 LF，CSS 闭合且无反引号/反斜杠）。
- `node _test/test-ops-tools.mjs`：**30 通过 / 0 失败（纯 Node，0 SKIP）**。
- 全量 `_test/test-*.mjs`：全部 exit 0，0 失败。

## 禁改核查
- `books/*`、`桌面编辑器.html`、`index.js`、`style.css`、`01-schema.js`、`03-render-player.js`、`12-we-engine.js`、`13-templates-boot.js` 均零改动；未向聊天楼层注入任何微胶囊。
- 偏差：无（注：`assistRunDecompose` 对 `openAssistSheet` 做了 `try/catch` 兜底以兼容无 DOM 测试环境）。
