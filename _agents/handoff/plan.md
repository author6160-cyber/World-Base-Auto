# Task T-002: 开场白（第 0 楼）自动整理保护与副 API 设定共创助手（v6.9.0）

> 完整归档方案见：`_docs/方案-v6.9.0-开场白保护与副API助手.md`（与本任务单同步，请以本清单逐步落地并补齐测试）。

## 1. Goal（目标）
在 `dev` 分支落地 v6.9.0：
1. **开场白（第 0 楼）自动整理保护**：未开局的第 0 楼跳过副 API 自动触发（含新聊天与开场白 swipe），首轮正式回复时自动并入未入库的第 0 楼一并整理；手动「管理本层」仍可随时整理第 0 楼；`MESSAGE_SWIPED` 加长防抖；配置页提供开关（默认开）。
2. **副 API 设定共创助手（受控审单流）**：新增统一助手聊天抽屉（标题栏「助手」+ 设定方向页「💬 聊需求共创」快捷入口），支持多轮沟通共创配套设定条目 / 关系 / 设定方向；通过「默认零写入 + 三档权限代码级硬锁（`read` / `create` / `edit`）+ 沙盒 Diff 逐项勾选审单 + 防覆盖 + 一键撤销」防止乱改。

## 2. Architecture & Key Decisions（关键决策）
- **决策 1（第 0 楼门禁与首轮自动并入）**：
  - `mgrCfg()` 新增 `skipOpeningFloor: true`；自动触发（`!manual`）命中 `id === 0 && !arr.some(m => m && m.is_user)` 时返回 `{ ok: true, skipped: true, why: 'opening_floor' }`，不调模型不报错。
  - 手动整理第 0 楼后在 `sjda_ops` 记录 `openingDoneKey = key0`（撤销第 0 楼时清除）。
  - 首轮正式 AI 回复（`targetIdx > 0`、`arr[0]` 为 AI 开场白、`arr.slice(1, targetIdx)` 无其它 AI 消息、且 `arr[0]` 无补丁且 `o.openingDoneKey !== key0`）自动将 `arr[0]` 并入 `targetText`（从 `histSlice` 排除，避免在前情参考重复），并纳入 `mgrTieredBaseContext` 匹配文本。
  - `MESSAGE_SWIPED` 防抖 `MGR_SWIPE_DELAY_MS = 1600`（`MESSAGE_RECEIVED` 保持 `500ms`）。
- **决策 2（独立模块 `script/src/10b-assist.js`）**：
  - 注册到 `ext/build-ext.mjs` 的 `EDITOR_MODULES`（紧跟 `'10-subapi.js'` 后）。
  - 扩展 `10-subapi.js` 的 `orgCallModel(sys, user, opts)` 支持 `opts.messages` 多轮数组（`ConnectionManager` / `ChatCompletionService` 原生多轮，`generateRaw` 文本拼接兜底）。
- **决策 3（防乱改四道硬闸门）**：
  - 对话永不自动落盘；三档权限均为 JS 代码级硬拦截：`read`（全拦）、`create`（默认：仅放行 `+` / `=` / `<dir_edit>` 新增方向，拦 `~`/`-`/`- =`/`$`/`@`）、`edit`（放开 `~` / `- =` / `<dir_edit>` 标记达成，硬拦 `-` 删条目 / `$` / `@` / `lock` / `orgLock` / 玩家名称·性别·触发词 / 已停用分类新增）。
  - 沙盒 `dry-run` 预演 + 逐项复选框审单；应用前存独立快照 `sjda_assist_snap`（`{ proposalId, base, goals, at, summary }`，不碰 `sjda_maint_snap`），支持一键撤销；聊天记录存 `sjda_assist_chat`（按聊天隔离，上限 32 条，不注入、不随导出）。
- **不做什么（Out of Scope）**：
  - 本期不做全插件操作（剧情写入、玩家账目写入、删除条目、分类停用开关）；
  - 不改 `books/frag/*.md`、`books/sub/*.md`、`桌面编辑器.html`；严禁触碰 `main`。

## 3. Ordered Steps（执行步骤）
1. **`script/src/00-header.js` + `ext/build-ext.mjs`**
   - `VERSION` 升为 `'6.9.0'`（2 空格缩进）；`EDITOR_MODULES` 在 `'10-subapi.js'` 后注册 `'10b-assist.js'`。
2. **`script/src/10-subapi.js` + `script/src/04-story-inject.js` + `script/src/05-ui-core.js` + `script/src/07-ui-pages.js` + `script/src/11-sheets-export.js`**
   - `mgrCfg` / `mgrCfgSave` / `cfgPageHtml` 增加 `skipOpeningFloor: true` 及复选框 `data-sjda-mgrskip0="1"`（在 `11-sheets-export.js` 绑定 `change`）。
   - `mgrRunFloor` 增加开场白门禁（`mgrIsOpeningOnly(arr, id)`）与 `o.openingDoneKey` 标记；`mgrUndoFloor` 撤销第 0 楼时清除 `o.openingDoneKey`。
   - `mgrFloorDialogueParts` / `mgrUserPrompt` 在首轮正式回复自动并入未入库的第 0 楼（含从 `histSlice` 去重及并入 `mgrTieredBaseContext` 匹配文本）。
   - `mgrAfterMessage(opts)` 支持 `delayMs`，`04-story-inject.js` 的 `MESSAGE_SWIPED` 传 `MGR_SWIPE_DELAY_MS = 1600`。
   - `storyMgrBarHtml`（`05-ui-core.js`）与 `weDiagCardHtml`（`07-ui-pages.js`）在仅第 0 楼未开局且 `!ml` 时展示等待开局提示。
   - 扩展 `orgCallModel(sys, user, opts)` 支持 `opts.messages` 多轮消息透传及 `generateRaw` 兜底。
3. **`script/src/10b-assist.js`（新建）**
   - 实现 `assistChatSlot`（`sjda_assist_chat`）、`assistSnapSlot`（`sjda_assist_snap`）与运行态管理（`CHAT_CHANGED` 中重置并中止请求）。
   - 实现动态上下文与系统提示词 `assistSystemPrompt`（全库目录 + 命中条目展开 + 现有关系 + 设定方向 + 分类提示词/停用态 + `mgrSchemaText()`）。
   - 实现 `assistParseReply` + 硬权限过滤 `assistFilterWorldOp` / `assistParseDirLine` / `assistFilterDirOp`（单次上限 `ASSIST_MAX_OPS = 40`）。
   - 实现 `assistPreviewProposal`（基于当前最新 `readBase()` 沙盒 `weApply(dry:true)` + `maintDiff` 旧→新字段对比 + 依赖未勾选提醒）、`assistApplyProposal`（复验权限 + 存快照 + `writeBase`/`writeGoals` + 刷新）、`assistUndoLast`（还原 `base` 与 `goals` 并清快照）。
   - 实现 `assistSend` / `assistStop` / `assistClear` / `assistSetPerm` 及 `openAssistSheet(entry)` / `paintAssistSheet()` 抽屉 UI（权限胶囊、快捷指令「整理成变更单」「转为设定方向」、嵌入式审单卡片与逐项勾选/全选/应用/撤销）。
4. **`script/src/07-ui-pages.js` + `script/src/09-panel.css` + `script/src/11-sheets-export.js` + `script/src/04-story-inject.js` + `script/src/13-templates-boot.js`**
   - 标题栏 `.sjda-actions` 新增 `data-sjda-assist="1"`（「助手」）；`dirListHtml` 头部新增 `data-sjda-assist="dir"`（「💬 聊需求共创」）。
   - `09-panel.css` 新增助手抽屉、权限栏、气泡、审单卡片样式（**禁止反引号与反斜杠**，兼容浅/深主题与移动端）。
   - `11-sheets-export.js` 绑定全部 `data-sjda-assist*` 事件与 `Ctrl/Cmd+Enter` 发送；`04-story-inject.js` 的 `CHAT_CHANGED` 重置助手运行态；`13-templates-boot.js` 暴露 `__sjdaAssistSend` / `__sjdaAssistApply` / `__sjdaAssistUndo` / `__sjdaAssistSetPerm` / `__sjdaAssistState` / `__sjdaAssistOpen`。
5. **构建与回归测试（`_test/test-v2.mjs`、`_test/test-ui-v2.mjs`）**
   - 运行 `node ext/build-ext.mjs` 同步全部产物与 `manifest.json`（`6.9.0`）。
   - `_test/test-v2.mjs` 新增 `§38`（第 0 楼门禁、首轮自动并入与不重复/回退、swipe 防抖、助手多轮/兜底/三档硬拦截/勾选应用/方向写入/一键撤销/切聊天隔离）。
   - `_test/test-ui-v2.mjs` 新增助手入口、权限切换、审单卡片交互、配置页 `data-sjda-mgrskip0` 与第 0 楼提示断言。

## 4. Verification Commands（验证命令与预期输出）
- `node ext/build-ext.mjs --check` — 预期：全部产物 = 源，`manifest.json` = `6.9.0`，退出码 0。
- `node books/build.mjs --check` — 预期：世界书产物一致，退出码 0。
- `node _test/test-drift.mjs` — 预期：0 失败（纯 LF、版本/符号无漂移）。
- `for f in _test/test-*.mjs; do node "$f" || exit 1; done` — 预期：全量 26 支测试 **0 失败 0 SKIP**。
- `node _test/audit-injection.mjs` — 预期：加载 v6.9.0 正常。

## 5. Acceptance Criteria（验收标准）
- [ ] 新聊天第 0 楼及开场白 swipe 不自动调副 API，无报错，状态条提示等待开局；手动「管理本层」可显式整理第 0 楼。
- [ ] 首轮正式回复自动并入未入库的第 0 楼一并整理（前情参考不重复，开场白实体展开）；已手动整理第 0 楼或后续轮次不再重复并入。
- [ ] 配置页提供 `skipOpeningFloor` 开关（默认开）；`MESSAGE_SWIPED` 防抖生效。
- [ ] 标题栏「助手」与设定方向页「💬 聊需求共创」可打开助手抽屉，主/副模式均可用，多轮对话按聊天隔离。
- [ ] `read` / `create` / `edit` 三档为代码级硬拦截；提案永不自动落盘，支持沙盒 Diff 逐项勾选应用与一键无损撤销（同时还原设定与设定方向）。
- [ ] 全部构建检查与测试 0 失败；未修改 `main`。

## 6. Escalation / Stop Conditions（熔断条件）
- 同一根因报错连续修复 2 次失败；
- 需要修改 `books/frag/*.md`、`books/sub/*.md` 或计划外核心架构；
- 现有测试契约与新需求存在无法向后兼容的冲突。
