# Task T-004 Report（Worker 执行汇报）

- **状态**：`READY_FOR_REVIEW`（Round 1 开发与自测完成，未触碰 `main`）
- **版本**：`6.10.0`（`script/src/00-header.js` + `manifest.json` + 全部构建产物已同步）

## 改动文件清单
- `script/src/00-header.js`：`VERSION` 升至 `'6.10.0'`。
- `index.js`：导出 `stripPlotDirectives` / `insertPlotTagAtSelection`；新增 `plotQuickBtn` / `stripOldPlotTags` 配置与抽屉复选框；`worldBaseAutoInterceptor` 浅克隆剥离历史用户楼层（`< lastUserIdx`）旧标记且保留纯标记消息；挂载/卸载独立 `#sjda-plot-qr-bar`；`isUnmodifiedManagedWorldbook` 传空分类 `{}` 比对；`teardownExtension` 保留 `formatterHookedObj` 防重复挂钩。
- `style.css`：新增 `#sjda-plot-qr-bar` / `.sjda-plot-qr-btn` 紧凑样式。
- `script/src/03-render-player.js`：新增 `PLAY_CAUSAL_KEY`（`sjda_playcausal`）与 `readPlayCausal`/`writePlayCausal`（默认关）。
- `script/src/04-story-inject.js`：`playPerspectiveText` 追加 `【剧情：…】` 必落地规则及 `player`/`observer` 可选「自然因果」双向护栏（保留既有锚点词句）；修复 `storyAtParse` `@ 事件` 保留空段、`relUpsert` `setLabels` 防自环、`MESSAGE_EDITED` 兼容字符串数字、`CHAT_CHANGED` 中止 `maintAbortCtrl` 并清定时器。
- `script/src/05-ui-core.js`：`playModeBarHtml` 在非上帝模式追加 `data-sjda-playcausal="1"` 与混写提示（保持 3 颗模式按钮）。
- `script/src/02-store.js`：`mergeBase` 补入玩家空字段递增计数；`pushSnapshot` 空判据含 `!playerOf(cur)`。
- `script/src/11-sheets-export.js`：`portableOfBase`/`parseImportEx` 保留停用条目与 `on:false` 关系（`停用: true`，`place` 仍折叠）；玩家便携往返补 `触发词`/`粘性`；`applyImportExtra(extra, true)` 合并导入不冲配置；`goalProgress` 排除玩家；条目表单实时同步 `UI.formDraft` 并在切条目/删除时清理；绑定 `data-sjda-playcausal`；`closeSheet` 关闭维护加载态时中止 `maintAbortCtrl`。
- `script/src/12-we-engine.js`：`weUpdV2` 锁定检查前移到 `isPlayerItem` 之前；`weAddV2`/`weUpdV2` 禁 AI 写 `锁定`；`weRelV2`/`weRelDelV2` 拦锁定端点；`weApply` 深拷贝 `readBase()` 并透传删除组 `group` 给 `dropRelsFor`。
- `script/src/10-subapi.js`：新增 `mgrSameChat` 守卫 `orgRun`/`mgrRunFloor`/`mgrRunDirections` 正常与 `catch` 分支；`mgrOrgLockBlock` 统一用 `weResolveCat`+`sub` 并查 `lock`/`orgLock` 与地理后代；`mgrSystemPrompt` 明确以 AI 正文实际落地为准；`mgrRunFloor(force)` 失败无损；0 改动写 `noop: true`；`orgIsTransientErr` 支持 `TimeoutError`/`超时` 重试 1 次。
- `script/src/08-maint.js`：`maintReportTidy` 仅对 `canRelCat` 报孤儿；修复模式跨分类 `migRels` 带显式分类前缀/`｜位置` 并在删旧条目后执行；`maintPreviewRun` 守卫 `ctrl` 引用。
- `script/src/10b-assist.js`：`assistFilterWorldOp` 用 `weResolveCat`+`sub` 并禁写 `锁定`；`assistSystemPrompt` 补协议与示例；新增轻量 `assistBaseSig`（兼容旧 `weStable` 串）；`assistPreviewProposal` 批量预演；已应用卡片免重演；`paintAssistSheet` 保持滚动；`assistSend` 失败/中止撤回孤儿 user 消息并附提案摘要；`assistUndoLast` 仅 `worldChanged` 还原 `base` 并二次确认；`assistClear` 清快照。
- `script/src/09-panel.css`：`.sjda-assistcard` 改 `var(--sjda-bg)`；补 `.sjda-playcausal` 样式（无反引号/反斜杠）。
- `script/src/13-templates-boot.js`：`applyTemplateIfEmpty` 防覆盖玩家单聊；`tplPortableOf` 补 `版本: 2`；`tplBackup*` 保留 `分类配置`；`teardown()` 中止 `assistAbortCtrl`/`maintAbortCtrl`。
- `_test/check-world.mjs`：补 `长期规划`/`规划进展`/`触发词`/`粘性`。
- `_test/test-extension.mjs`、`_test/test-v2.mjs`、`_test/test-ui-v2.mjs`：新增 v6.10.0 全量回归用例；同步更新 3 条与 v6.10.0 预期一致的旧断言（`noop: true`、超时重试 `n === 2`、F9 `g2.base: 2`）。

## 验证结果摘要
- `node ext/build-ext.mjs --check`：通过（全部产物 = 源，`manifest.json` = `6.10.0`）
- `node books/build.mjs --check`：通过（3 条常驻规则一致）
- `node _test/test-drift.mjs`：**55 通过 / 0 失败**（纯 LF、CSS 括号闭合、无废弃残留）
- `node _test/test-v2.mjs`：**567 通过 / 0 失败**（含新增 `§39` 全部 12 项回归）
- `node _test/audit-injection.mjs`：通过（exit 0）
- 其余 `test-*.mjs`：全部 exit 0（其中 10 支依赖 `jsdom` 的 UI/扩展测试因当前 VM 未安装 `jsdom` 自动 `SKIP`，已用 `node --check` 校验语法无误，请 Planner/本地环境含 `jsdom` 时复跑 `test-extension.mjs` 与 `test-ui-v2.mjs`）。

## 偏差说明
- 本机无 `jsdom` 依赖（未改动仓库依赖文件），故 DOM 端测试处于 `SKIP` 状态，其余纯 Node 测试全部 0 失败通过。
- 在 `_test/check-world.mjs` 玩家 `allowF` 额外补上了随 `playerToPortable` 往返的 `触发词`/`粘性`。
