# Worker Report — T-012（v6.18.0 长局性能与稳定性治理 · Round 2）

- **状态**：`READY_FOR_REVIEW`（Round 2）
- **分支**：`dev`（未触碰 `main`）
- **版本**：`6.18.0`（`script/src/00-header.js` + `manifest.json` 已同步）

## Round 2 缺陷修复清单（严禁清单文件 `git diff` 为零）
1. **缺陷 1（严重）：副 API 防抖覆盖丢层 & 锁释放未出队**
   - `script/src/10-subapi.js`：
     - `mgrAfterMessage(opts)` 改为先取目标楼层 `id`，若 `mgrBusy || orgBusy || maintBusy` 立即 `mgrEnqueueFloor(id)` 返回；未忙但已有挂起 `mgrTimer` 指向不同前楼层时，先把前楼层入队再重设 `mgrTimer`（`mgrClearQueue()` 同步复位 `mgrTimerFloorIdx` / `mgrTimerFloorKey`）。
     - `orgRun()` `finally` 在 `orgBusy = false;` 后补调用 `mgrDrainQueue()`。
     - 新增 `mgrScheduleMaintRecheck()`：在 `08-maint.js` 零改动前提下，`maintBusy` 期间队列非空时复用 `mgrDrainTimer` 1000ms 后自动复检出队（`mgrClearQueue()` / `teardown()` 自动清理）。
2. **缺陷 2（中等）：悬浮球红点注册顺序 & 未挂载状态缓存**
   - `index.js`：新增模块级 `fabBadgeState = { hasErr: false, tip: '' }`，`syncFloatingBallBadge()` 无条件先缓存状态再更新 DOM；`mountFloatingBall()` 挂节点后立即回放缓存状态；`activate()` 将 `globalThis.__sjdaSyncFabBadge = syncFloatingBallBadge;` 移至 `syncModules();` 之前；`teardownExtension()` 重置 `fabBadgeState`。
   - `script/src/13-templates-boot.js`：`bootAfterChatReady()` 在 `inject()` 后补调 `syncFabErrBadge()`。
3. **缺陷 3（中等）：观察器纯删节点误触发全量重扫 & 缺失行为级测试**
   - `index.js`：`startChatObserver()` 对 `#chat` 上纯 `removedNodes`（无 `addedNodes`）的 `childList` 记录直接 `continue`，不置 `obsNeedFull = true`。
   - `_test/test-extension.mjs`：新增 `§14`（3 组真实 DOM 行为断言：红点延迟挂载回放、流式快筛/80ms 节流/`GENERATION_ENDED` 清除、观察器纯删跳过 & 单楼增量清洗）。
   - `_test/test-v2.mjs`：新增 `42.5d`/`42.5e`/`42.5f` 与 `42.10b`（纯 Node mock `document` 直接运行 `index.js` `syncFloatingBallBadge`）。
   - `script/编辑器.src.js` / `ext/editor.js`：已通过 `node ext/build-ext.mjs` 同步。

## 验证摘要（全部退出码 0）
- `node ext/build-ext.mjs --check`：PASS（全部产物 = 源，`manifest.json` = `6.18.0`）
- `node books/build.mjs --check`：PASS（产物 = 源）
- `node _test/test-drift.mjs`：PASS
- `node _test/test-worldbook.mjs`：PASS
- `node _test/test-ops-tools.mjs`：PASS（38 通过 / 0 失败）
- `node _test/test-v2.mjs`：PASS（**616 通过 / 0 失败**，含 `§42` 全部 18 条）
- `node _test/test-extension.mjs`：SKIP（本沙盒未安装 `jsdom`，退出码 0；`§14` 已就绪待含 `jsdom` 环境实跑）
- `node _test/audit-injection.mjs`：PASS（与 v6.17.0 基线持平，0 退化）

## 偏差说明
- 无架构/契约偏差；未触碰 `books/**`、`08-maint.js`、`桌面编辑器.html`、`README.md` 及 `main`。
