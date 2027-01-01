# Task T-014b: 修复 CI `test:strict` 门禁失败（`test-extension.mjs` 与 `test-ui-v2.mjs`）并补全全量 jsdom 验证

> 关联母方案：`_docs/方案-v6.20.0-工程防退化基建与桌面端退役.md`（基于 `dev` `v6.20.0` `6ef07d9` 修复 CI 门禁，严禁触碰 `main`）。

## 1. Goal（目标）
GitHub Actions 在 `dev` 分支首次真实安装 `jsdom` 执行 `npm run test:strict`（run `53133405614` / `53134829348`）后，暴露 2 个失败项（其余 29 项全绿）：
1. `_test/test-ui-v2.mjs` 崩溃：`ReferenceError: openP is not defined at sigBtnCheck (_test/test-ui-v2.mjs:2652:5)`（且该块内 `sleep` 同样超出前面块的局部作用域）。
2. `_test/test-extension.mjs` 断言失败：`121 通过 / 1 失败`（因 `_test/run-all.mjs` 失败详情仅截最后 40 行，CI 日志未打印出具体失败断言名）。

本任务目标：
1. 在本地安装 `jsdom`（**不入仓** `node_modules/` 与 `package-lock.json`），复现并定位全部 2 项失败的真实根因；
2. 分别修复 `_test/test-ui-v2.mjs` 既有夹具问题，以及 `_test/test-extension.mjs` 对应根因（**严格区分测试夹具 Bug 与业务代码 Bug**，若属于 `index.js` 或 `script/src/*` 真实回归/缺陷须按根因修复并重跑构建，不得通过弱化断言蒙混过关）；
3. 优化 `_test/run-all.mjs` 失败详情输出：在打印最后 40 行之前，先提取并打印所有含 `FAIL` / `✗` / `Error:` 的关键行，避免未来 CI 日志再次被噪声淹没；
4. 本地跑通 `npm run check` 与 `npm run test:strict` 达到 **31 PASS / 0 SKIP / 0 FAIL**，推送后确认 GitHub Actions `dev` 分支转绿。

## 2. Architecture & Key Contracts（硬性契约与红线）
- **版本与分支红线**：
  - 保持 `VERSION` / `manifest.json` / `package.json` = `6.20.0`（不升版本）；
  - 仅在 `dev` 分支作业；严禁触碰 `main`；严禁 `git push --force`；全仓保持纯 LF。
- **依赖不入仓红线**：
  - 安装 `jsdom` 请使用 `npm install --no-audit --no-fund --no-package-lock`（如仍生成 `package-lock.json` 须在提交前删除）；
  - 提交前确认 `git status` 不含 `node_modules/` 与 `package-lock.json`。
- **严禁弱化测试**：
  - 禁止通过删除、注释、放宽断言或绕开 `jsdom` 逻辑来让测试变绿；
  - 若 `_test/test-extension.mjs` 失败源于真实业务代码缺陷（如 `index.js` 或 `script/src/*`），必须修复源码并执行 `node ext/build-ext.mjs` 同步产物，确保 `npm run check` 为 0 漂移；
  - 若改了 `script/src/*` 或 `index.js`，须在 `report.md` 中明确说明根因与改动范围，并确认不影响 `audit-injection.mjs`（动态规则 397 字基准不变）。
- **Out of Scope**：
  - 不改 `books/frag/*.md`、`books/sub/*.md`、`books/skeleton.json`、`books/entries.json`、`README.md`、`CHANGELOG.md`、`style.css`、`桌面编辑器.html`（已退役，禁回潮）。

## 3. Ordered Steps（执行步骤）

1. **安装本地 `jsdom` 并完整复现两项失败**
   - 运行 `npm install --no-audit --no-fund --no-package-lock`；
   - 分别单独运行：
     - `node _test/test-extension.mjs`（记录精确失败的断言名称与实际输出）
     - `node _test/test-ui-v2.mjs`（记录崩溃栈与后续断言运行情况）
   - 运行 `node _test/run-all.mjs --strict` 确认复现与 CI 一致（29 PASS / 0 SKIP / 2 FAIL）。

2. **修复 `_test/test-ui-v2.mjs` 末尾 `v6.10.0` 块夹具缺陷**
   - 查看 `_test/test-ui-v2.mjs:2649-2694`：
     - 该文件顶部定义的面板打开函数为 `openCur()`（第 84 行），并无 `openP()`；
     - `sleep` 仅在前几个块内部局部声明（第 1154 / 1348 / 1454 / 2559 行），第 2650 行的块内未声明 `sleep`；
   - 在该块内补齐 `sleep`（或提升 `sleep` 到文件公共辅助区）并将 `openP()` 改为 `openCur()`（或按该块语义打开面板），运行 `node _test/test-ui-v2.mjs` 检查所有 `v6.10.0` 断言是否全部真实通过；若后续断言暴露额外夹具/真实问题，一并排查修复并记录在 `report.md`。

3. **定位并根因修复 `_test/test-extension.mjs` 失败断言**
   - 根据第 1 步复现出的具体失败断言定位根因（例如排查 `§14` 红点回放、流式节流、`MockMO` 覆盖了 `#chat` 观察器回调、或真实运行时逻辑缺陷）；
   - 区分「测试夹具 Bug」与「业务源码 Bug」做针对性根因修复；
   - 如修改了 `script/src/*` 或 `index.js`，执行 `node ext/build-ext.mjs` 同步产物并核对 `node _test/audit-injection.mjs`。

4. **增强 `_test/run-all.mjs` 失败详情摘要（小改，防 CI 吞关键错行）**
   - 在 `_test/run-all.mjs` 输出 `失败详情` 时，若 `f.output` 中存在匹配 `/(^|\s)(FAIL|✗|❌)\b|ReferenceError:|TypeError:|AssertionError:/` 的行，先打印这些关键错行（最多 20 行），再附带尾部日志（如最后 30 行），确保以后 CI 一眼能看到失败断言。

5. **全量严格模式验证与推仓**
   - 运行 `npm run check`（`ext/build-ext.mjs --check` + `books/build.mjs --check`）→ 0 漂移；
   - 运行 `npm run test:strict`（`node _test/run-all.mjs --strict`）→ **0 SKIP / 0 FAIL**；
   - 运行 `node _test/test-drift.mjs` 与 `node _test/audit-injection.mjs` 确认 0 退化；
   - 确认 `git status` 不含 `node_modules/` / `package-lock.json`；
   - 更新 `_agents/handoff/report.md`、`state.json`（`phase: "READY_FOR_REVIEW"`）、`_agents/HANDOFF.md`（≤40 行），按协议 commit + push 到 `dev`。
   - 若沙盒内 `gh` 可用，推送后顺手用 `gh run list -R author6160-cyber/World-Base-Auto --limit 3` 记录触发的 CI run 状态（或由 Planner 验收时复核）。

## 4. Verification Commands（验证命令与预期输出）
- `npm run check` — 预期：退出码 0，产物与源码完全同步，`VERSION`/`manifest.json`/`package.json` 均为 `6.20.0`。
- `node _test/test-extension.mjs` — 预期：0 失败（输出全部断言通过数）。
- `node _test/test-ui-v2.mjs` — 预期：0 失败（`v6.10.0` 块全部通过，不再抛 `ReferenceError`）。
- `npm run test:strict` — 预期：**31 PASS / 0 SKIP / 0 FAIL**，退出码 0。
- `node _test/audit-injection.mjs` — 预期：与 v6.20.0 基准一致（动态规则 397 字，0 退化）。
- `git status --short` — 预期：无 `node_modules/`、无 `package-lock.json`、工作区干净。

## 5. Acceptance Criteria（验收标准）
- [ ] `node _test/test-extension.mjs` 在真实 `jsdom` 下 0 失败，且 `report.md` 清楚写明原失败断言名、根因（测试 Bug 还是源码 Bug）及修复细节。
- [ ] `node _test/test-ui-v2.mjs` 在真实 `jsdom` 下 0 失败，`v6.10.0` 区块断言完整运行通过。
- [ ] `_test/run-all.mjs` 失败详情可稳定展示关键 `FAIL`/异常行，不再被末尾噪声截断。
- [ ] `npm run check` 与 `npm run test:strict` 均为 **0 FAIL / 0 SKIP**（31/31 PASS）。
- [ ] 未弱化/删减任何既有断言；未触碰 Out of Scope 文件与 `main`；无 `node_modules/` 与 `package-lock.json` 入仓；全仓纯 LF。

## 6. Escalation / Stop Conditions（熔断条件）
- 同一根因报错连续修复 2 次仍失败；
- 发现 `_test/test-extension.mjs` 或 `_test/test-ui-v2.mjs` 暴露出需要大改核心架构（超过单函数局部修复）的深层运行时缺陷；
- 沙盒网络被限无法安装 `jsdom`（若无法 `npm install`，请立即升级回报，由 Planner/用户处理）。
