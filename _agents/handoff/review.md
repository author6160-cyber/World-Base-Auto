# Planner 验收结论 — Task T-014b（v6.20.0 · Round 1）

- **结论**：**APPROVED / DONE**
- **验收提交**：`dev @ 386ad54`
- **验收日期**：2027-01-01
- **分支与版本**：`dev`（`main` 未触碰）；`VERSION` / `manifest.json` / `package.json` = `6.20.0`

## 1. 逐项核查结果
1. **`_test/test-extension.mjs`（121/1 → 122/0）**：
   - 确认原失败断言为 `★ 流式期间未闭合 <world_edit> 实时隐藏`（第 375 行）。
   - 根因属实：`v6.18.0`（T-012）在 `index.js` 引入了 `STREAM_HIDE_THROTTLE_MS = 80` 尾沿节流，旧用例同步直读 DOM 未等待节流触发。补齐 `await new Promise((r) => setTimeout(r, 120))` 与 §14 节流契约完全一致，无弱化断言。
2. **`_test/test-ui-v2.mjs`（崩溃 → 373/0）**：
   - `v6.10.0` 块（第 2649–2694 行）补齐局部 `sleep`、`openP()` → `openCur()`、`dom.window.Event` → `parentWin.Event`，与同文件既有夹具写法一致。
   - 第 145–146 行人物表单字段顺序同步补入 `技能`（`衣装` 后）与 `秘密`（`规划进展` 后），已对照 `script/src/01-schema.js` 核实为 `v6.13.0` 真实顺序。
3. **`_test/run-all.mjs`**：
   - 失败详情前置摘录关键错行（最多 20 行）再附尾 30 行，有效防止 CI 日志被噪声淹没。
   - 非阻塞备注：正则 `/(^|\s)(FAIL|✗|❌)\b|.../` 对非词字符 `✗`/`❌` 后接空格时 `\b` 不触发，但全部 `_test/test-*.mjs` 失败均使用 `  FAIL  ` 前缀可正常命中，且构建脚本输出短于 30 行完整落在尾日志中，不影响门禁。
4. **范围与红线**：
   - 改动严格限定在 `_test/run-all.mjs`、`_test/test-extension.mjs`、`_test/test-ui-v2.mjs` 及交接文件；生产源码与 Out of Scope 文件 0 改动；无 `node_modules/` 与 `package-lock.json` 入仓；全仓纯 LF；`main` 未触碰。

## 2. 独立复验记录（Planner 本地含 `jsdom` 实跑 + CI 实查）
- `npm run check`：**PASS**（产物 = 源，`manifest.json` / `package.json` = `6.20.0`）。
- `npm run test:strict`：**31 PASS / 0 SKIP / 0 FAIL**，断言汇总 **1671 通过 / 0 失败**（66.2s；所有 12 项此前 SKIP 的 `jsdom` 用例已首次在本地与 CI 双端全绿）。
- `node _test/audit-injection.mjs`：**PASS**（动态规则 = 397 字符，与 v6.19.0/v6.20.0 基准逐字一致）。
- GitHub Actions `dev` 分支 run `53145590764`（提交 `386ad54`）：**`completed / success`**（1m1s）。
