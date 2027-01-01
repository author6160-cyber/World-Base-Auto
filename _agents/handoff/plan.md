# Task T-012: 第一期长局性能与稳定性治理（滚动基线压缩、副 API 队列与退避重试、热路径索引与增量 DOM 隐藏，v6.18.0）

> 完整四期优化路线图与本期详细设计见：`_docs/方案-v6.18.0-长局性能稳定性优化与四期路线图.md`（基于 `dev` `v6.17.0` 增量演进，严禁触碰 `main`）。

## 1. Goal（目标）
在不改动任何写入协议、提示词与 Schema 的前提下，落地成熟期优化第一期 **v6.18.0**：
1. **2A 事件溯源滚动基线压缩 + `weStable` 缓存短路**：`12-we-engine.js` 新增 `weCompactOps`（存活补丁楼层 > 40 时自动将早期补丁折叠进 `basis`，稳定保留最近 20 个有补丁楼层的删楼/swipe 回退能力）；`02-store.js` 新增 `readBaseStableSig()` 懒缓存消除单轮重复深序列化。
2. **2B 副 API 楼层 FIFO 队列 + 指数退避重试 + `mgrRunDirections` 崩溃修复 + 悬浮球极简红点**：`10-subapi.js` 将单布尔 `mgrPending` 升级为按 `weKey` 去重的有界 FIFO 队列（`MGR_QUEUE_MAX = 12`，删楼/换聊自动跳过）；`orgCallModel` 升级为 2 次指数退避（`[1000, 2500]` ms，支持 `opts.retryDelays` 测试覆盖，严禁对 400/401/403/404/422/AbortError 重试）；修复 `mgrRunDirections` `catch` 块未定义 `metaRef0` 的潜伏 `ReferenceError`；复用 `#sjda-fab` 极简红点 `.has-err` 反馈副 API 失败（严守 `废案.md §12`，不增额外 UI 控件）。
3. **2C 热路径 O(N) 索引化 + `index.js` 流式节流与增量 DOM 清洗**：`04-story-inject.js` `activeBase()` 头部建 `locById` 索引消除循环内线性扫描；`index.js` 对 `STREAM_TOKEN_RECEIVED` 增加关键字快筛 + 80ms 合并节流，`MutationObserver` 改为按 `MutationRecord` 精准定位变动 `.mes[mesid]` 增量清洗。

## 2. Architecture & Key Contracts（硬性契约与红线）
- **严禁修改的文件（Out of Scope）**：
  - `books/**`（零改世界书规则与写入协议）
  - `桌面编辑器.html`、`README.md`
  - `script/src/01-schema.js`、`03-render-player.js`、`05-ui-core.js`、`07-ui-pages.js`、`08-maint.js`、`08b-graph-export.js`、`09-panel.css`、`10b-assist.js`、`11-sheets-export.js`
  - 严禁触碰 `main` 分支；严禁 `git push --force`；全仓保持纯 LF。
  - 严守 `废案.md §12`：禁止新增普通玩家调参开关、楼层常驻状态条或新弹窗。
- **关键契约（务必逐条遵守）**：
  1. **`weCompactOps(o, arr, opts)` 契约（`12-we-engine.js`）**：
     - 常量：`WE_COMPACT_TRIGGER = 40`、`WE_COMPACT_KEEP = 20`；支持 `opts = { trigger, keep }` 覆盖（均取正整数，防非正数死循环）。
     - 守卫：当 `!o || !o.basis || !o.basis.base`、或 `Array.isArray(o.org) && o.org.length > 0`（有活跃自动整理批次，禁止破坏撤销链）、或 `!Array.isArray(arr) || !arr.length` 时直接返回 `{ compacted: false, folded: 0 }`。
     - 按 `arr` 升序收集存在 `o.patches[mk]` 或非空 `o.dirPatches[mk]` 的非用户楼层 `patchedFloors` 与全部存活非用户键 `aliveKeys`；若 `patchedFloors.length <= trigger` 或 `patchedFloors.length <= keep`，仅清理死键（若有）并返回 `{ compacted: false, folded: 0 }`。
     - 超限时：`keepFrom = patchedFloors.length - keep`、`cutoffIdx = patchedFloors[keepFrom].idx`，调用 `weRebuild(cutoffIdx, o)` 得到新基线 `o.basis = { base: foldedSt.base, at: Date.now(), n: cutoffIdx }`；仅删 `0 .. keepFrom - 1` 对应 `patches`/`dirPatches` 及死键，完整保留最后 `keep` 层的 `patches`/`dirPatches`。
     - 在 `consumeWorldEdit()` 与 `mgrRunFloor()` 写入 `o.patches[key]` 后、`writeOps(o)` 前自动调用；同时暴露 `hostWin().__sjdaWeCompact = (opts) => ...`（并在 `13-templates-boot.js` `teardown` 中置 `null`）方便测试。
     - **核心不变量**：压缩前后 `weStable(weRebuild(arr.length, o).base)` 严格一致；压缩后删除最后 `keep` 层内任意一层仍能精确回退。
  2. **`readBaseStableSig()` 缓存契约（`02-store.js`）**：
     - `baseInfoCache` 增 `stableSig: null`，`resetBaseInfoCache()` 与缓存未命中重建时必置 `null`。
     - `readBaseStableSig()` 走 `readBaseInfo()`（已绑定 `metaRef === m && raw === r` 守卫，外部改写元数据必失效），懒计算并缓存 `weStable(...)`。
     - 注意函数加载顺序：`02-store.js` 先于 `12-we-engine.js`，`readBaseStableSig()` 在运行期才被调用，或直接内置等价 `stableJson` / 调用已提升函数 `weStable`（须确认在沙箱中无 `ReferenceError`）。
  3. **副 API FIFO 队列 + 退避重试契约（`10-subapi.js`、`04-story-inject.js`、`13-templates-boot.js`）**：
     - `MGR_QUEUE_MAX = 12`，`mgrQueue = []`，`mgrDrainTimer = null`；提供 `mgrClearQueue()`、`mgrEnqueueFloor(idx)`、`mgrDrainQueue()`。
     - `mgrRunFloor` 遇忙（`mgrBusy || orgBusy || maintBusy`）且 `!manual` 时调用 `mgrEnqueueFloor(idx)` 按 `weKey` 去重入队（满 12 条时丢最旧）；`mgrRunFloor` 与 `mgrRunDirections` 的 `finally` 释放锁后调用 `mgrDrainQueue()`。
     - `mgrDrainQueue()` 从队首弹出并按 `weKey` 在当前 `ctx().chat` 重新定位最新下标（删楼自动跳过、换聊/切主模式自动清空、已存在 `o.patches[key]` 自动跳过），串行调度下一层。
     - `CHAT_CHANGED`（`04-story-inject.js`）、`mgrSetMode` 切回主模式（`10-subapi.js`）、`teardown`（`13-templates-boot.js`）三处均必须调用 `mgrClearQueue()` 清理队列与 `mgrDrainTimer`。
     - `mgrRunDirections()` 顶部补 `const metaRef0 = meta();` 修复 2508 行 `catch` 块 `ReferenceError`。
     - `orgCallModel()` 瞬态重试升级为 `ORG_RETRY_DELAYS = [1000, 2500]`（支持 `opts.retryDelays` 覆盖），每次重试前检查 `extSignal && extSignal.aborted` 与 `orgIsTransientErr(err)`；退避等待可被 `extSignal` 中断。
  4. **悬浮球极简红点契约（`index.js`、`style.css`、`10-subapi.js`、`04-story-inject.js`）**：
     - `index.js` 新增并导出 `syncFloatingBallBadge(hasErr, tip)`（同步挂到 `globalThis.__sjdaSyncFabBadge`，卸载时置 `null` 并移除 `.has-err`）；`style.css` 新增 `#sjda-fab.has-err::after`（8px 红点，纯 CSS，零新 DOM 节点）。
     - `10-subapi.js` 新增 `syncFabErrBadge()`：仅在 `mgrIsSub()` 且 `readOps().mgrLast && readOps().mgrLast.err` 时亮红点并带简短错误提示；成功完成、切主模式、切到无错聊天时自动清红点。
  5. **热路径索引与增量 DOM 隐藏契约（`04-story-inject.js`、`index.js`）**：
     - `activeBase()` 头部单次构建 `locById = Object.create(null)`，替换内部循环中所有 `findItemById` 与 `ciOf`，输出条目与顺序与原逻辑 100% 一致。
     - `index.js` `onStream`：先做 `WE_OPEN_RE.test(probeText)` 快筛（未命中直接 return，零 DOM 读写）；命中后以 `STREAM_HIDE_THROTTLE_MS = 80` 合并节流；`onFinalMsg` / `onGenEnd` / `onChat` / `clearPendingHideTimers` 立即取消节流计时器并清 pending。
     - `index.js` `startChatObserver()`：按 `MutationRecord` 的 `target` / `addedNodes` 精准收集变动 `.mes[mesid]` ID 集合，仅清洗变动楼层；仅当无法归属具体 `.mes` 时回退 `hideAllRenderedMessages()`；`stopChatObserver()` 清理集合状态。

## 3. Ordered Steps（执行步骤）

1. **版本递增（`script/src/00-header.js`）**
   - `VERSION` 由 `'6.17.0'` 升至 `'6.18.0'`。

2. **实现 2A：滚动基线压缩与 `readBaseStableSig()` 缓存（`02-store.js`、`12-we-engine.js`、`13-templates-boot.js`）**
   - `script/src/02-store.js`：在 `baseInfoCache` 中增加 `stableSig: null`，实现 `readBaseStableSig()`。
   - `script/src/12-we-engine.js`：新增 `WE_COMPACT_TRIGGER = 40`、`WE_COMPACT_KEEP = 20` 与 `weCompactOps(o, arr, opts)`；接入 `consumeWorldEdit()` 落盘前；将 `weAdoptExternal` / `consumeWorldEdit` 中对当前 `readBase()` 的 `weStable` 比较改为复用 `readBaseStableSig()`。
   - `script/src/13-templates-boot.js`：暴露 `hostWin().__sjdaWeCompact` 并在 `teardown()` 中清理，同步在 `teardown()` 中清理 `mgrClearQueue()`。

3. **实现 2B：副 API FIFO 队列、指数退避、`mgrRunDirections` 修复与悬浮球红点（`10-subapi.js`、`04-story-inject.js`、`index.js`、`style.css`）**
   - `script/src/10-subapi.js`：
     - 升级 `orgCallModel` 支持 `ORG_RETRY_DELAYS = [1000, 2500]` 与 `opts.retryDelays`、abort 可中断等待；
     - 用 `mgrQueue` + `mgrClearQueue` + `mgrEnqueueFloor` + `mgrDrainQueue` 替换单布尔 `mgrPending`，并暴露测试友好的 `hostWin().__sjdaMgrQueueState`（`teardown` 清理）；
     - `mgrRunFloor` 落盘前接入 `weCompactOps(o, arr)`，内部 `readBase()` 签名复用 `readBaseStableSig()`；
     - 修复 `mgrRunDirections()` 缺少 `const metaRef0 = meta();` 的潜伏 bug；
     - 新增 `syncFabErrBadge()` 并在成功/失败/切模式时同步红点状态。
   - `script/src/04-story-inject.js`：`CHAT_CHANGED` 清理块改为调用 `mgrClearQueue()` 并同步 `syncFabErrBadge()`。
   - `index.js` & `style.css`：实现并导出 `syncFloatingBallBadge(hasErr, tip)`，挂 `globalThis.__sjdaSyncFabBadge`，`style.css` 增加 `#sjda-fab.has-err::after` 红点样式。

4. **实现 2C：热路径 O(N) 索引与流式/观察器增量 DOM 清洗（`04-story-inject.js`、`index.js`）**
   - `script/src/04-story-inject.js`：`activeBase()` 头部构建 `locById`，替换循环内 `findItemById` / `ciOf`。
   - `index.js`：升级 `onStream`（`WE_OPEN_RE` 快筛 + 80ms 合并节流 + 终态清计时器）与 `startChatObserver`（`MutationRecord` 精准收集变动 `mesid` 增量清洗）。

5. **构建与回归测试（`ext/build-ext.mjs`、`_test/test-v2.mjs`、`_test/test-extension.mjs`）**
   - 运行 `node ext/build-ext.mjs` 同步 `script/编辑器.src.js`、`ext/editor.js`、`ext/rules.js`、`manifest.json`（`6.18.0`）。
   - 在 `_test/test-v2.mjs` 新增 **`§42`（v6.18.0 长局性能与稳定性治理）**，覆盖：
     - 2A：`weCompactOps` 超过阈值（含默认 45 层实测 + 小窗口 opts）正确折叠早期补丁、压缩前后 `weStable(weRebuild)` 100% 一致、保留的最近 20 层删楼可精准回退、存在活跃 `o.org` 时安全跳过压缩；`readBaseStableSig()` 命中缓存且外部改写 `meta()[KEY]` 时自动失效；
     - 2B：副 API `mgrBusy` 期间连续到达 3 层非用户消息全部按序入队并逐层串行完成（不漏中间楼层）、队列按 `weKey` 去重、中途删楼自动跳过、`CHAT_CHANGED` 自动清空；`orgCallModel` 对 429/503 指数退避重试 2 次后成功（用 `retryDelays: [0, 0]`）、对 400/401/403 立即失败不重试、对 `AbortSignal` 立即中止；`mgrRunDirections` 异常分支不再抛 `metaRef0 ReferenceError`；`syncFabErrBadge` 在失败亮红点/成功清红点/切主模式清红点；
     - 2C：`activeBase()` 在大库（60+ 条目含强注、场景唤醒、跟随、地理树、历史 1-hop）下输出准确无遗漏。
   - 在 `_test/test-extension.mjs` 新增测试（若环境缺 jsdom 保持优雅 SKIP，同时在 `_test/test-v2.mjs` 或纯 Node 断言中覆盖 `index.js` 纯逻辑/源码守卫）：
     - 覆盖 `syncFloatingBallBadge` 切换 `.has-err` 与 `title`；
     - 覆盖 `STREAM_TOKEN_RECEIVED` 无 `<world_edit>` 时零 DOM 扫描、含 `<world_edit>` 时节流合并并在 `GENERATION_ENDED` 完整清除；
     - 覆盖 `MutationObserver` 单楼 DOM 变动仅清洗对应楼层而非全量重扫。

## 4. Verification Commands（验证命令与预期输出）
- `node ext/build-ext.mjs --check` — 预期：全部产物 = 源，`manifest.json` = `6.18.0`，退出码 0。
- `node books/build.mjs --check` — 预期：产物 = 源，退出码 0。
- `node _test/test-drift.mjs` — 预期：0 失败（纯 LF、语法合法、产物同步）。
- `node _test/test-worldbook.mjs` — 预期：0 失败。
- `node _test/test-ops-tools.mjs` — 预期：0 失败。
- `node _test/test-v2.mjs` — 预期：0 失败（含新增 `§42` 全部断言通过）。
- `node _test/test-extension.mjs` — 预期：0 失败（若本沙盒无 `jsdom` 如实注明 SKIP）。
- `node _test/audit-injection.mjs` — 预期：注入字符账单与 v6.17.0 基线持平（0 退化）。

## 5. Acceptance Criteria（验收标准）
- [ ] `weCompactOps` 在存活补丁 > 40 层时自动压缩旧补丁入 `basis`、保留最近 20 层可回退、有活跃 `o.org` 时跳过，且压缩前后 `weRebuild` 状态严格一致；`readBaseStableSig()` 缓存与外部改写失效语义正确。
- [ ] 副 API 并发到达多楼层走 FIFO 队列不漏层（删楼/换聊安全跳过）；`orgCallModel` 2 次指数退避且绝不对 4xx/Abort 重试；`mgrRunDirections` `metaRef0` 修复；悬浮球 `.has-err` 红点联动正常且不违背 `废案.md §12`。
- [ ] `activeBase()` 消除循环内线性扫描且输出与原逻辑等价；`index.js` 流式快筛 + 80ms 节流与 `MutationObserver` 精准单楼清洗生效，卸载无计时器/引用残留。
- [ ] 严禁修改文件 `git diff` 为零；全仓纯 LF；`manifest.json` 与 `VERSION` 均为 `6.18.0`；`main` 未触碰。

## 6. Escalation / Stop Conditions（熔断条件）
- 同一根因报错连续修复 2 次仍失败；
- 发现 `weCompactOps` 与现有 `test-v2.mjs` 删楼/整理/重放测试出现不可调和的语义冲突；
- 需要改动禁止清单内文件或引入外部依赖。
