# Review: T-010 (Round 1)

- **Verdict**: CHANGES_REQUESTED

## Checked Criteria
- [x] 多行 / 多块 / 嵌套括号 / 代码围栏与行内反引号保护解析器（`index.js`、`script/src/04-story-inject.js`）实现完整且忽略未闭合标签。
- [x] 主 API 规则（`PLAY_PLOT_TAG_RULE`）、空设定冷启动（`injectCore`）、主模式 `recordBlock` 与玩家页提示文案均准确到位。
- [x] 副 API 权威直通区（`mgrSystemPrompt` 方案 A 唯一例外、`mgrFloorDialogueParts` 提取 `authorSettings`、`mgrUserPrompt` 置顶输出、`mgrRunFloor` `worldOff: true`）实现准确无误。
- [x] 原生 `#qr--bar` 同排融合、隐藏/缺失自动降级、开关显隐与卸载零残留（不碰原生 QR 按钮）逻辑正确；禁止清单文件零改动、`manifest.json` = `6.16.0`、全仓纯 LF。
- [ ] **历史 `【设定：…】` 防丢剥离在真机 JSON 字符串存储形态与面板编辑封存基线后存在 2 处真实缺陷**（见下方 #1、#2）。
- [ ] **`MutationObserver` 回调未剪枝 `#nonQRFormItems` 高频变更且 `onChat` 缺 `syncPlotQuickBar()` 兜底**（见下方 #3）。

## Issues & Required Fixes

1. **`index.js:1438-1441`（P0 · 真机阻塞）** — `script/src/02-store.js:1175` 的 `kvSlot.write()` 是用 `JSON.stringify(v)` 将 `sjda_ops` 以 **JSON 字符串**存入 `chatMetadata.sjda_ops` 的；但 `index.js:1439-1440` 直接按对象读 `ops.patches`，导致真机环境下 `patches` 恒为空 `{}`、已入库的历史 `【设定：…】` **永远不会被剥离**。
   - **修复要求**：在 `try/catch` 内兼容字符串与对象两种形态读取 `sjda_ops`（`const rawOps = c && c.chatMetadata && c.chatMetadata.sjda_ops; const ops = typeof rawOps === 'string' ? JSON.parse(rawOps) : rawOps;`）；并在 `_test/test-extension.mjs` 防丢保险用例中覆盖 **`JSON.stringify(...)` 字符串形态**。

2. **`index.js:1446-1454`（P1 · 面板手改后旧设定复活冲突）** — 当用户在面板手动编辑条目或套模板时，`weMarkBasis()`（`12-we-engine.js:1622-1623`）会推进 `ops.basis = { ..., n: chatLen() }` 并**清空 `ops.patches = {}`**（同时保留 `ops.last` / `ops.mgrLast`）。当前拦截器只查 `patches[floorWeKey(nxt)]`，会导致面板手改之后，之前已经入库的旧楼层 `【设定：…】` 重新停止剥离并回到主 AI 提示词里与新设定打架。
   - **修复要求**：从 `ops` 提取 `basisN = (ops && ops.basis && Number.isFinite(Number(ops.basis.n))) ? Number(ops.basis.n) : -1` 与 `maxRecIdx = Math.max((ops && ops.last && ops.last.mesId != null) ? Number(ops.last.mesId) : -1, (ops && ops.mgrLast && ops.mgrLast.floor != null) ? Number(ops.mgrLast.floor) - 1 : -1)`；对历史用户楼层 `i` 紧随的非用户楼层 `j`：
     - 若 `patches[floorWeKey(nxt)]` 存在 → `stripSetting = !p.worldOff`；
     - 否则若 `j < basisN && j <= maxRecIdx` → `stripSetting = true`（已记录并被封存进 `basis`）；
     - 否则 `stripSetting = false`（未入库继续暂缓；首次初始化 `basis` 但尚无任何 `last`/`mgrLast` 时 `maxRecIdx = -1`，不会误剥离）。
   - 在 `_test/test-extension.mjs` 补充上述「封存后继续剥离」与「无 `last`/`mgrLast` 的初始空 `basis` 暂缓剥离」两条断言。

3. **`index.js:1790-1799` & `index.js:1562-1568`（P2 · 性能剪枝与切聊天兜底）** — `ensureQrObserver` 监听 `#form_sheld` 整棵子树但回调未过滤 `#nonQRFormItems`（输入框自动调高 `style`、发送/停止按钮切 class 都会高频触发 `scheduleQrResync()`）；同时 `onChat` 未顺手调 `syncPlotQuickBar()`。
   - **修复要求**：`MO` 回调接收 `records`，若所有 `record.target` 均位于 `#nonQRFormItems` 内（`t === nonQr || nonQr.contains(t)`）直接 `return` 不调度；`onChat`（`index.js:1562-1568`）补充调用 `syncPlotQuickBar()`。

## Summary
整体架构与主/副 API 双端闭环质量很高，但走查发现真机 `chatMetadata.sjda_ops` JSON 字符串未解析（P0）、面板编辑清 `patches` 后旧设定复活（P1）及 `MutationObserver` 未过滤输入区高频变更（P2）共 3 项需修复；修复并补齐 `_test/test-extension.mjs` 断言后即可复验通过。
