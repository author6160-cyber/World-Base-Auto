# Review — T-012（v6.18.0 第一期长局性能与稳定性治理 · Round 1）

- **verdict**: `CHANGES_REQUESTED`
- **round**: `1` → `2`
- **reviewedCommit**: `ebc919f`
- **总体评价**：2A（`weCompactOps` / `readBaseStableSig`）、2B 基础退避与 `metaRef0` 修复、2C `activeBase` 索引化主体完成度高，禁改文件 `git diff` 为零，全部非 jsdom 测试 0 失败。但逐行复核发现 **3 项实质性缺陷**（副 API 防抖覆盖漏层 & 队列释放遗漏、悬浮球红点首启/延迟挂载竞态丢失、观察器纯删节点误触发全量扫描 + `test-extension.mjs` 漏补行为断言），需修复后进入 Round 2 复验。

---

## 必改项（精确到 `file:line`）

### 1. [严重] 副 API 队列在 `mgrAfterMessage` 防抖期间会覆盖丢层，且 `orgBusy` / `maintBusy` 释放后未出队
- **位置**：`script/src/10-subapi.js:2613-2625`、`script/src/10-subapi.js:1274`、`script/src/10-subapi.js:2265-2267`
- **问题原因**：
  1. `mgrAfterMessage(opts)` 无条件 `clearTimeout(mgrTimer)` 并仅在 500ms 后调用 `mgrRunFloor(null)`（只取当前末楼）。若 `mgrBusy === true`（或 500ms 防抖窗口内）先后到达第 2、3 层 AI 回复，第 3 层会清掉第 2 层的 `mgrTimer`，导致第 2 层**从未调用 `mgrEnqueueFloor` 而永久漏跑**。
  2. `mgrRunFloor()` 遇 `orgBusy` 或 `maintBusy` 时会把楼层入队 `mgrQueue`，但 `orgRun()` 的 `finally` 块（`10-subapi.js:1274`）置 `orgBusy = false` 后未调用 `mgrDrainQueue()`；遇 `maintBusy`（`08-maint.js` 属禁改文件）时队列也没有复检出队触发器，导致入队楼层滞留。
- **修复要求**：
  1. `mgrAfterMessage(opts)`：先取目标楼层 `id = (opts && opts.idx != null) ? Number(opts.idx) : mgrLastAiIdx()`；若当前处于 `mgrBusy || orgBusy || (typeof maintBusy !== 'undefined' && maintBusy)`，**立即调用 `mgrEnqueueFloor(id)` 入队并返回**（不走 `mgrTimer` 覆盖）；若未忙但已有挂起的 `mgrTimer` 指向不同的前一条非用户楼层（记录 `mgrTimerFloorIdx` / `mgrTimerFloorKey`），先对前一条楼层 `mgrEnqueueFloor(mgrTimerFloorIdx)` 入队，再为新楼层重设 `mgrTimer`；并在 `mgrClearQueue()` 中同步复位 `mgrTimerFloorIdx = -1` / `mgrTimerFloorKey = ''`。
  2. 在 `10-subapi.js` `orgRun()` `finally`（`orgBusy = false;` 之后）补调用 `try { mgrDrainQueue(); } catch (e) {}`。
  3. 保持 `08-maint.js` 不动的前提下：若 `mgrEnqueueFloor` / `mgrDrainQueue` 检测到 `typeof maintBusy !== 'undefined' && maintBusy` 且队列非空，调度一次轻量延时复检（如 1000ms，复用 `mgrDrainTimer` 并在 `mgrClearQueue()` / `teardown` 中清理），等 `maintBusy` 释放后自动出队。
  4. 在 `_test/test-v2.mjs §42` 补充回归断言：模拟 `mgrBusy === true` 期间连续调用两次 `mgrAfterMessage({ idx })`（或模拟两条新 AI 楼层连续触发 `mgrAfterMessage()`，不等 500ms）→ 两层均立即入队不丢失；以及 `orgBusy` 结束后可自动出队。

### 2. [中等] 悬浮球红点注册晚于 `bootEditor()` 且未缓存状态，重载页面或延迟挂载时红点丢失
- **位置**：`index.js:2482-2485`、`index.js:2218-2235`、`script/src/13-templates-boot.js:2004-2014`
- **问题原因**：
  1. `index.js:2482` 先执行 `syncModules()`（内部执行 `bootEditor()`），直到第 2485 行才设置 `globalThis.__sjdaSyncFabBadge = syncFloatingBallBadge`；且 `13-templates-boot.js` `bootAfterChatReady()` 未调用 `syncFabErrBadge()`，导致刷新页面进入含 `mgrLast.err` 的聊天时红点不亮。
  2. `index.js:2219` `syncFloatingBallBadge()` 在 `#sjda-fab` 尚未挂载（如 `APP_READY` 延迟 300ms 挂载前）时直接 `return false` 丢弃了状态，后续 `mountFloatingBall()` 创建按钮后不会回放红点。
- **修复要求**：
  1. `index.js` 模块顶层增加 `let fabBadgeState = { hasErr: false, tip: '' };`：`syncFloatingBallBadge(hasErr, tip)` 先无条件保存 `fabBadgeState`，若 `#sjda-fab` 已存在则立即同步 `.has-err` 与 `title`；`mountFloatingBall()` 创建完 `btn` 后立即回放 `syncFloatingBallBadge(fabBadgeState.hasErr, fabBadgeState.tip)`；`teardownExtension()` 重置 `fabBadgeState = { hasErr: false, tip: '' }`。
  2. `index.js` `activate()` 中将 `globalThis.__sjdaSyncFabBadge = syncFloatingBallBadge;` 移至 `syncModules();` **之前**。
  3. `script/src/13-templates-boot.js` `bootAfterChatReady()` 在 `inject()` 之后补调用 `try { syncFabErrBadge(); } catch (e) {}`。

### 3. [中等] `startChatObserver()` 纯删节点误触发全量重扫 + 漏补 `_test/test-extension.mjs` 行为级测试
- **位置**：`index.js:1695-1718`、`_test/test-extension.mjs`、`_test/test-v2.mjs`
- **问题原因**：
  1. `index.js:1695-1718` 当 `#chat` 发生纯移除节点变更（`rec.type === 'childList' && rec.target === chatEl && (!rec.addedNodes || !rec.addedNodes.length) && rec.removedNodes && rec.removedNodes.length`）时，`matched` 为 `false` 置 `obsNeedFull = true`，删楼/收起节点时白白触发 `hideAllRenderedMessages()` 扫遍全量 DOM。
  2. `plan.md` 第 5 步明确要求在 `_test/test-extension.mjs` 新增 3 组行为级 DOM 测试（无 `jsdom` 时保持优雅 SKIP），Round 1 未修改 `_test/test-extension.mjs`，且未用纯 Node mock 验证 `syncFloatingBallBadge` 运行时行为。
- **修复要求**：
  1. `index.js` `startChatObserver()`：对 `#chat` 上的纯移除 `childList` 记录（无 `addedNodes`、仅有 `removedNodes`）直接 `continue`，不置 `obsNeedFull = true`。
  2. 在 `_test/test-extension.mjs` 末尾补齐 3 组真实 DOM 行为断言：`syncFloatingBallBadge`（含先设红点再延迟挂载 `#sjda-fab` 回放生效）、`STREAM_TOKEN_RECEIVED` 无块快筛跳过 + 有块 80ms 合并节流与 `GENERATION_ENDED` 清除、`MutationObserver` 单楼变更增量清洗 & 纯删节点不触发全量扫描。
  3. 在 `_test/test-v2.mjs §42.10` 中增加纯 Node mock `globalThis.document` 直接导入并运行 `index.js` `syncFloatingBallBadge(true/false)`（含先调用再挂载回放或直接验证 `.has-err` 与 `title`），确保当前无 `jsdom` 沙盒也能真实执行其运行时逻辑。

---

## 修复完成后验收动作
1. 重新运行 `node ext/build-ext.mjs` 与 `node ext/build-ext.mjs --check`、`node books/build.mjs --check`。
2. 跑齐 `test-drift` / `test-worldbook` / `test-ops-tools` / `test-v2` / `test-extension` / `audit-injection`。
3. 严禁触碰禁改清单文件（`books/**`、`08-maint.js`、`桌面编辑器.html`、`README.md`、`main` 等）。
4. 更新 `_agents/handoff/report.md`（≤60 行）、置 `state.json` 为 `READY_FOR_REVIEW`、更新 `_agents/HANDOFF.md` 并 `relay.mjs checkpoint` 推送 `dev`。
