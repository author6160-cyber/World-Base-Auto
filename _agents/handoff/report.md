# Worker 执行报告 — Task T-014b（v6.20.0 · Round 1）

- **状态**：`READY_FOR_REVIEW`
- **分支**：`dev`（严禁触碰 `main`）
- **版本**：保持 **`6.20.0`**（未改动业务源码与构建产物）

## 根因定位与改动清单
1. **`_test/test-extension.mjs`（原 121/1 → 现 122/0）**
   - **失败断言**：`★ 流式期间未闭合 <world_edit> 实时隐藏`（实际输出保留了未闭合 `<world_edit>`）。
   - **根因（测试夹具 Bug）**：`index.js` 在 `STREAM_TOKEN_RECEIVED` 上有意实现了 `STREAM_HIDE_THROTTLE_MS = 80` 尾沿节流；测试在 `fire('stream_token_received', ...)` 后同步立刻读 DOM，未等待节流定时器触发。
   - **修复**：在 `fire('stream_token_received', ...)` 后补充 `await new Promise((r) => setTimeout(r, 120));`，未修改业务源码。
2. **`_test/test-ui-v2.mjs`（原崩溃 → 现 373/0）**
   - **崩溃与失败点**：
     - `v6.10.0` 块（第 2652 行）调用未定义的 `openP()`，且未在块内定义 `sleep`，并使用未定义的 `dom.window.Event`（文件实际夹具为 `openCur()` 与 `parentWin.Event`）。
     - 人物表单字段顺序断言（第 145-146 行）仍为 `v6.13.0` 之前的旧列表，漏掉了已上线的 `技能`（位于 `衣装` 后）与 `秘密`（位于 `规划进展` 后）。
   - **修复**：在 `v6.10.0` 块补齐局部 `sleep`、`openP()` → `openCur()`、`dom.window.Event` → `parentWin.Event`；将第 145-146 行预期字段顺序同步为当前 Schema 真实顺序。
3. **`_test/run-all.mjs`**
   - 失败详情输出前新增关键错行摘录（匹配 `/(^|\s)(FAIL|✗|❌)\b|ReferenceError:|TypeError:|AssertionError:/`，最多 20 行），随后保留最后 30 行尾部日志，避免 CI 吞掉具体失败断言。

## 验证摘要
- 本地 `npm install --no-audit --no-fund --no-package-lock` 安装 `jsdom`（`node_modules/` 已被忽略，未生成 `package-lock.json`）。
- `npm run check`：**PASS**（`script/编辑器.src.js` / `ext/rules.js` / `ext/editor.js` / `books/世界基底-自动-世界书.json` 产物 = 源，`manifest.json` / `package.json` = `6.20.0`）。
- `npm run test:strict`（`node _test/run-all.mjs --strict`）：**31 PASS / 0 SKIP / 0 FAIL**，断言汇总 **1671 通过 / 0 失败**（64.9s）。
  - `_test/test-extension.mjs`：**122/0**
  - `_test/test-ui-v2.mjs`：**373/0**
  - `_test/test-drift.mjs`：**72/0**
  - `_test/test-v2.mjs`：**623/0**
- 生产源码与 Out of Scope 文件零改动；`git status` 无 `node_modules/`、无 `package-lock.json`；纯 LF；`main` 未触碰。

## 偏差说明
- 修复 `openP()` / `sleep` 后顺带复现并同步修正了 `test-ui-v2.mjs` 内两处既有夹具/旧断言漂移（`dom.window.Event` → `parentWin.Event`，以及第 145-146 行 `v6.13.0` 新增 `技能` / `秘密` 字段后的预期顺序）。
