# Worker Report — T-012（v6.18.0 长局性能与稳定性治理 · Round 3）

- **状态**：`READY_FOR_REVIEW`（Round 3）
- **分支**：`dev`（未触碰 `main`）
- **版本**：`6.18.0`（`script/src/00-header.js` + `manifest.json` 已同步）

## Round 3 收尾修复清单（严禁清单文件 `git diff` 为零）
1. **`index.js` `startChatObserver()` 纯删节点短路**
   - 在 `if (obsScheduled) return;` 前增加 `if (!isStreamingNow && !obsNeedFull && !dirtyObsIds.size) return;`。
   - 将 `if (needFull || !ids.length)` 拆分为 `if (needFull) { hideAllRenderedMessages(); return; }` 与 `if (!ids.length) return;`，彻底杜绝纯删节点触发全量 DOM 重扫。
2. **`script/src/10-subapi.js` `mgrAfterMessage()` 严格 FIFO 顺序**
   - 当 `mgrTimer` 已指向更早不同楼层时，改为对新到楼层 `id` 执行 `if (valid) mgrEnqueueFloor(id); return;`，保留原 `mgrTimer` 先跑更早楼层，避免后写覆盖前写。
3. **`_test/test-extension.mjs` `14.1` 真实首启端到端回放**
   - 在 `stCtx` 中配置 `accountStorage`（`sjda_mgrcfg: mode='sub'`）与 `chatMetadata.sjda_ops`（`mgrLast.err: '网关超时 504'`），验证 `extMod.activate()` → `bootAfterChatReady()` 先缓存红点、挂载 `#sjda-fab` 后自动回放 `.has-err` 与 `title`。
4. **`_test/test-v2.mjs`**：同步更新 `42.5e`（断言楼层 2 入队、保持严格 FIFO）与 `42.10a`（新增观察器短路及移除 `if (needFull || !ids.length)` 守卫）。
5. **构建产物**：已运行 `node ext/build-ext.mjs` 同步 `script/编辑器.src.js` 与 `ext/editor.js`。

## 验证摘要（全部退出码 0）
- `node ext/build-ext.mjs --check`：PASS（产物 = 源，`manifest.json` = `6.18.0`）
- `node books/build.mjs --check`：PASS（产物 = 源）
- `node --check _test/test-extension.mjs`：PASS
- `node _test/test-drift.mjs`：PASS
- `node _test/test-worldbook.mjs`：PASS
- `node _test/test-ops-tools.mjs`：PASS（38 通过 / 0 失败）
- `node _test/test-v2.mjs`：PASS（**616 通过 / 0 失败**，含 `§42.5e` 与 `§42.10a/b`）
- `node _test/audit-injection.mjs`：PASS（0 退化）

## 偏差说明
- 无偏差；未触碰 `books/**`、`08-maint.js`、`桌面编辑器.html`、`README.md` 及 `main`。
