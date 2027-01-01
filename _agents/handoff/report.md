# Worker Report — T-012（v6.18.0 长局性能与稳定性治理）

- **状态**：`READY_FOR_REVIEW`（Round 1）
- **分支**：`dev`（未触碰 `main`）
- **版本**：`6.17.0` → **`6.18.0`**（`script/src/00-header.js` + `manifest.json` 已同步）

## 改动文件清单（严禁清单文件 `git diff` 为零）
- `script/src/00-header.js`：`VERSION` 升至 `'6.18.0'`。
- `script/src/02-store.js`：`baseInfoCache` 增 `stableSig: null`，新增懒计算缓存 `readBaseStableSig()`（绑定 `metaRef === m && raw === r` 外部改写守卫）。
- `script/src/12-we-engine.js`：新增 `WE_COMPACT_TRIGGER = 40` / `WE_COMPACT_KEEP = 20` 与 `weCompactOps(o, arr, opts)`；接入 `consumeWorldEdit()` 落盘前；`weAdoptExternal` / `consumeWorldEdit` 复用 `readBaseStableSig()`。
- `script/src/10-subapi.js`：
  - `orgCallModel` 升级为 `ORG_RETRY_DELAYS = [1000, 2500]` 2 次指数退避（支持 `opts.retryDelays` 与 abort 可中断等待；绝不对 4xx/AbortError 重试）；
  - `mgrPending` 替换为按 `weKey` 去重有界 FIFO 队列（`MGR_QUEUE_MAX = 12`，`mgrClearQueue` / `mgrEnqueueFloor` / `mgrDrainQueue`），删楼/换聊/切主模式自动跳过或清空；
  - `mgrRunFloor` 落盘前接入 `weCompactOps(o, arr)`、复用 `readBaseStableSig()`；修复 `mgrRunDirections` 缺失 `const metaRef0 = meta();`；
  - 新增 `syncFabErrBadge()` 在成功/失败/切模式时联动 `#sjda-fab` 极简红点。
- `script/src/04-story-inject.js`：`CHAT_CHANGED` 改调 `mgrClearQueue()` 并同步 `syncFabErrBadge()`；`activeBase()` 头部单次构建 `locById` 消除循环内 O(N²) 扫描。
- `script/src/13-templates-boot.js`：挂载 `__sjdaWeCompact`、`__sjdaMgrQueueState`、`__sjdaMgrCallModel`、`__sjdaMgrRunFloor`、`__sjdaSyncFabErrBadge`、`__sjdaReadBaseStableSig`，并在 `teardown()` 中统一清理与调用 `mgrClearQueue()`。
- `index.js` & `style.css`：新增并导出 `syncFloatingBallBadge(hasErr, tip)`（挂 `globalThis.__sjdaSyncFabBadge`，卸载清理）；`style.css` 新增纯 CSS `#sjda-fab.has-err::after`；`onStream` 增加 `WE_OPEN_RE.test(probeText)` 快筛 + `80ms` 合并节流；`startChatObserver` 改为按 `MutationRecord` 精准收集变动 `.mes[mesid]` 增量清洗。
- `script/编辑器.src.js` / `ext/editor.js` / `manifest.json`：`node ext/build-ext.mjs` 同步生成。
- `_test/test-v2.mjs`：更新 `P2 超时` 断言（重试 2 次共 3 次）；新增 `§42`（`42.1`–`42.10` 共 14 条断言）覆盖 2A/2B/2C。

## 验证摘要（全部退出码 0）
- `node ext/build-ext.mjs --check`：PASS（全部产物 = 源，`manifest.json` = `6.18.0`）
- `node books/build.mjs --check`：PASS（产物 = 源）
- `node _test/test-drift.mjs`：PASS
- `node _test/test-worldbook.mjs`：PASS
- `node _test/test-ops-tools.mjs`：PASS
- `node _test/test-v2.mjs`：PASS（**612 通过 / 0 失败**，含 `§42` 全部 14 条）
- `node _test/test-extension.mjs`：SKIP（本沙盒未安装 `jsdom`，退出码 0；`index.js`/`style.css` 已由 `42.10` 源码守卫覆盖）
- `node _test/audit-injection.mjs`：PASS（与 v6.17.0 基线持平，0 退化）

## 偏差说明
- 无架构/契约偏差；仅在 `13-templates-boot.js` 额外暴露 4 个仅用于测试与排障的只读/触发钩子（并在 `teardown()` 中全量置 `null`）。
