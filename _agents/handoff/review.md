# Review — T-012（v6.18.0 第一期长局性能与稳定性治理 · Round 2）

- **verdict**: `CHANGES_REQUESTED`
- **round**: `2` → `3`
- **reviewedCommit**: `3e9350c`
- **总体评价**：Round 1 的 3 项主体方向都已落地且 `test-v2` 616/0 全绿，但逐行手推执行路径发现 **3 处收尾细节 Bug**（均极小、总计 ~15 行修复），其中 2 处会直接导致优化失效或在 `jsdom` 环境下令 `test-extension.mjs §14` 必败，须修正后进入 Round 3 终验通过。

---

## 必改项（精确到 `file:line`）

### 1. [严重] `index.js:1726-1745`：`startChatObserver()` 纯删节点跳过后仍触发 `hideAllRenderedMessages()` 全量重扫
- **位置**：`index.js:1698-1745`
- **问题原因**：
  - 第 1698–1702 行对 `#chat` 纯移除节点执行 `continue;` 后，`obsNeedFull` 为 `false`、`dirtyObsIds` 为空，但第 1726 行仍启动 30ms 定时器；
  - 定时器内第 1742 行写的是 `if (needFull || !ids.length) { hideAllRenderedMessages(); return; }`，`!ids.length` 为真依然执行全量扫描（优化完全被抵消，且有 `jsdom` 时 `_test/test-extension.mjs` `14.3a` 必败）。
- **修复要求**：
  1. 在 `index.js:1726`（`if (obsScheduled) return;`）之前新增短路：
     ```js
     if (!isStreamingNow && !obsNeedFull && !dirtyObsIds.size) return;
     ```
  2. 将 `index.js:1742-1745` 改为：
     ```js
     if (needFull) {
       hideAllRenderedMessages();
       return;
     }
     if (!ids.length) return;
     ```
  3. 在 `_test/test-v2.mjs §42.10a` 中增加源码守卫断言（确认 `if (!isStreamingNow && !obsNeedFull && !dirtyObsIds.size) return;` 及不再有 `if (needFull || !ids.length)`）。

### 2. [中等] `script/src/10-subapi.js:2643-2649`：防抖窗内连续两楼到达时顺序倒置（先跑第 2 楼再跑第 1 楼，后写覆盖前写）
- **位置**：`script/src/10-subapi.js:2643-2649`
- **问题原因**：
  - 防抖窗内第 1 楼已设 `mgrTimer`，第 2 楼到达时代码把**第 1 楼**推进 `mgrQueue`、把 `mgrTimer` 改成跑**第 2 楼**；导致 500ms 后先跑 `mgrRunFloor(2)`、再出队跑 `mgrRunFloor(1)`。由于 `mgrRunFloor(1)` 结束时 `weCommit({ base: work })`（`10-subapi.js:2442`）以 `weRebuild(1)` 落盘，会反向覆盖掉第 2 楼的 `sjda_base` 状态！
- **修复要求**：
  1. `mgrAfterMessage` 在 `mgrTimer` 已存在且指向更早的不同楼层（`mgrTimerFloorKey && curKey && mgrTimerFloorKey !== curKey && mgrTimerFloorIdx >= 0`）时，改为**把新到的楼层 `id` 推入 `mgrQueue`（`mgrEnqueueFloor(id)`），保持原 `mgrTimer` 继续先跑更早楼层**并 `return`！这样执行顺序严格按时间递增（第 1 楼 → 第 2 楼 → 第 3 楼）。
  2. 同步更新 `_test/test-v2.mjs §42.5e`：验证防抖窗内先后到达楼层 1、楼层 2 时，楼层 2 进入队列（保持楼层 1 先跑、楼层 2 后出队的严格 FIFO 顺序）。

### 3. [中等] `_test/test-extension.mjs:1016-1025`：`14.1b` 用例在真实 `jsdom` 环境下会自相矛盾失败
- **位置**：`_test/test-extension.mjs:985-1028`
- **问题原因**：
  - `14.1a` 在 `extMod.activate()` 前手动置红点，但 `stCtx` 中 `enableWorldBase: true` 且为默认 `main` 模式（无 `mgrLast.err`）；随后 `extMod.activate()` 会跑 `bootEditor() → bootAfterChatReady() → syncFabErrBadge()`，按主模式合法把红点清为 `false`，导致 `14.1b` 断言 `has-err` 必败。
- **修复要求**：
  - 改用真实首启 + 延迟挂载端到端场景：在 `stCtx` 中提供 `accountStorage`（`sjda_mgrcfg: '{"mode":"sub"}'`）与 `chatMetadata.sjda_ops = JSON.stringify({ v: 2, mgrLast: { floor: 2, err: '网关超时 504' } })`，`extMod.activate()` 时由 `bootAfterChatReady()` 先于 `mountFloatingBall()` 写入缓存红点，挂载 `#sjda-fab` 后自动回放，断言 `fabBtn.classList.contains('has-err') && /504/.test(title)`；接着验证 `syncFloatingBallBadge(false, '')` 清除红点与 title。

---

## 修复完成后验收动作
1. 重新执行 `node ext/build-ext.mjs`、`node ext/build-ext.mjs --check`、`node books/build.mjs --check`、`node --check _test/test-extension.mjs`。
2. 跑齐 `test-drift` / `test-worldbook` / `test-ops-tools` / `test-v2` / `audit-injection`。
3. 更新 `_agents/handoff/report.md`（≤60 行）、`state.json`（`READY_FOR_REVIEW`）、`_agents/HANDOFF.md` 并推送 `checkpoint`。
