# Task T-015: 第四期（收官期）——文档精简重构、版本补齐与发版筹备（v6.21.0）

> 完整方案见：`_docs/方案-v6.21.0-文档精简与发版筹备.md`（基于 `dev` `v6.20.0` 增量推进，**严禁触碰 `main` 分支**）。

## 1. Goal（目标）
完成成熟期四期优化路线图**第四期（4/4 收官期）**，落地 **v6.21.0**（纯版本递增 + 文档精简重构 + 文档防漂移守卫，运行时行为 100% 不变）：
1. **版本递增至 `6.21.0`**：更新 `script/src/00-header.js` `VERSION = '6.21.0'`，执行 `node ext/build-ext.mjs` 联动同步 `script/编辑器.src.js`、`ext/editor.js`、`manifest.json`、`package.json`。
2. **4A-1 拆分新建 `CHANGELOG.md`**：将原 `README.md` 中的 `v6.7.1`–`v4.0.0` 版本日志完整无损迁出至根目录 `CHANGELOG.md`，并在顶部按倒序补齐 `v6.21.0` → `v6.8.0` 共 14 个版本的完整准确变更记录（逐一对照 `_docs/方案-v6.*.md` 与代码事实）。
3. **4A-2 重构精简玩家向 `README.md`（硬约束 ≤ 15 KB）**：将 97.7 KB 的旧 README 重构为玩家 3 分钟上手的现代首页，完整同步 `v6.8`–`v6.21` 全部能力、最新目录结构与 `npm` 构建/测试命令，彻底清除已退役的 `桌面编辑器.html` / `test-desktop.mjs` 引用，同时严格保留 `test-drift.mjs §5` 废弃分支与重建口径守卫，顶部/底部清晰链接 `CHANGELOG.md`。
4. **4A-3 同步 `经验库/README.md`**：更新顶栏仓库状态至 `dev v6.21.0`（保留 `main` 停 `v6.1.1` 禁推口径与 `§5` 守卫关键字），将文档地图 `废案.md` 描述同步为 `17 条`（含离线桌面编辑器退役）。
5. **4A-4 升级 `_test/test-drift.mjs`**：清理顶部旧注释的桌面编辑器残留，将 `README.md`、`CHANGELOG.md`、`经验库/README.md` 纳入 LF 守卫，并新增 `=== 8. v6.21.0 文档精简与发版口径守卫 ===`。

## 2. Architecture & Key Contracts（硬性契约与红线）
- **严禁修改的文件（Out of Scope）**：
  - `index.js`、`style.css`、`ext/shared.js`、`ext/build-ext.mjs`、`books/build.mjs`、`books/frag/*.md`、`books/sub/*.md`、`books/skeleton.json`、`books/entries.json`；
  - 除 `script/src/00-header.js`（**仅改 `VERSION`**）之外的全部 `script/src/*`；
  - 除 `经验库/README.md` 之外的 `经验库/*.md`；
  - **严禁触碰 `main` 分支**（合入 `main` 必须等本任务验收通过且用户真机验收后明确解禁）；严禁 `git push --force`；严禁提交 `node_modules/` 或 `package-lock.json`；全仓保持纯 LF。
- **关键契约（逐条核对）**：
  1. **`README.md` 体积与守卫契约**：
     - UTF-8 字节数 **严格 ≤ 15360**（建议 8–13 KB）；
     - 必须保留 `test-drift.mjs §5` 全部守卫关键字：`已废弃`、`DEPRECATED`、`archive/v4`、`archive/v5`、`不是同一套架构`、`v3.2`、`重新编号`、`v4.0.x`、`v5.0.0`；
     - 严禁再出现已退役文件名 `桌面编辑器.html`、`test-desktop.mjs`（提及旧离线桌面端时仅写作「离线桌面编辑器已于 v6.20.0 退役，详见 `经验库/废案.md`」）；
     - 必须包含 `CHANGELOG.md` 链接与 `npm run test:strict` 测试命令，世界书字数写实际值 `3113 字`（≤ 7000）。
  2. **`CHANGELOG.md` 契约**：
     - 根目录 `CHANGELOG.md`，纯 LF；
     - 倒序覆盖 `v6.21.0` → `v6.8.0`（对照 `_docs/方案-v6.*.md` 与 `git log`，严禁编造功能），并完整承接原 `README.md` 第 22–303 行的 `v6.7.1` → `v4.0.0` 历史记录（零丢失）。
  3. **`经验库/README.md` 契约**：
     - 保持纯 LF，保留 `版本号口径`、`schema`、`已废弃` 守卫关键字；
     - 仅更新顶栏状态行（第 3 行）与文档地图中 `废案.md` 条目数（`16 条` → `17 条`），不改动正文经验内容。
  4. **`_test/test-drift.mjs` 第 8 节守卫契约**：
     - 第 2 节 LF 清单加入 `README.md`、`CHANGELOG.md`、`经验库/README.md`；
     - 顶部注释移除过时的「离线 桌面编辑器.html」描述；
     - 新增第 8 节 `=== 8. v6.21.0 文档精简与发版口径守卫 ===`，断言：
       - `README.md` UTF-8 字节数 ≤ `15360`；
       - `README.md` 链接 `CHANGELOG.md` 且包含 `npm run test:strict`；
       - `README.md` 不含已退役文件名 `桌面编辑器.html` 与 `test-desktop.mjs`；
       - `CHANGELOG.md` 存在且包含 `v6.21.0`、`v6.20.0`、`v6.19.0`、`v6.18.0`、`v6.8.0`、`v6.7.1`、`v4.0.0`。

## 3. Ordered Steps（执行步骤）

1. **版本递增与产物同步**
   - 修改 `script/src/00-header.js`：`const VERSION = '6.21.0';`；
   - 运行 `node ext/build-ext.mjs`，确认 `script/编辑器.src.js`、`ext/editor.js`、`manifest.json`、`package.json` 全部同步为 `6.21.0`。

2. **创建 `CHANGELOG.md`（4A-1）**
   - 快速查阅 `_docs/方案-v6.8.0-*.md` 至 `_docs/方案-v6.21.0-*.md` 标题与核心摘要（必要时用 `git log --grep` 核对日期），在 `CHANGELOG.md` 顶部倒序编写 `v6.21.0` → `v6.8.0` 变更记录；
   - 将原 `README.md` 的 `v6.7.1` → `v4.0.0` 历史章节完整无损迁入 `CHANGELOG.md` 下半部分；确认纯 LF。

3. **重构精简玩家向 `README.md`（4A-2）**
   - 按 `_docs/方案-v6.21.0-文档精简与发版筹备.md` §2.2 骨架重写 `README.md`：精简清晰、玩家友好、同步截至 `v6.21.0` 全部核心能力、最新仓库目录与 `npm` 命令、链接 `CHANGELOG.md`；
   - 核对 UTF-8 字节数 ≤ `15360`、纯 LF、包含全部 `§5` 守卫词、且完全不含 `桌面编辑器.html` / `test-desktop.mjs`。

4. **同步 `经验库/README.md`（4A-3）**
   - 仅更新第 3 行顶栏状态（`dev` 至 `v6.21.0`、`main` 仍停 `v6.1.1` 禁推）及第 22 行 `废案.md` 计数（`17 条`），保持纯 LF。

5. **升级 `_test/test-drift.mjs` 文档守卫（4A-4）**
   - 清理顶部注释桌面端残留，将 `README.md` / `CHANGELOG.md` / `经验库/README.md` 加入 LF 检查，新增第 8 节 `v6.21.0 文档精简与发版口径守卫`。

6. **全量严格验证（带 `jsdom`）与推仓**
   - 若本地尚无 `node_modules/jsdom`，运行 `npm install --no-audit --no-fund --no-package-lock`；
   - 运行 `npm run check`（0 漂移，版本全为 `6.21.0`）；
   - 运行 `npm run test:strict`（`node _test/run-all.mjs --strict`）→ 必须 **31 PASS / 0 SKIP / 0 FAIL**；
   - 运行 `node _test/audit-injection.mjs` → 动态规则仍为 **397 字**（0 退化）；
   - 确认 `git status --short` 无 `node_modules/`、无 `package-lock.json`、未触碰 Out of Scope 文件与 `main`；
   - 更新 `_agents/handoff/report.md`、`state.json`（`phase: "READY_FOR_REVIEW"`）、`_agents/HANDOFF.md`（≤40 行），commit + push 到 `dev`。

## 4. Verification Commands（验证命令与预期输出）
- `npm run check` — 预期：退出码 0，产物 = 源，`VERSION` / `manifest.json` / `package.json` 均为 `6.21.0`。
- `node -e "const fs=require('fs'); const b=Buffer.byteLength(fs.readFileSync('README.md','utf8')); console.log('README bytes=', b); if(b>15360) process.exit(1);"` — 预期：打印字节数 ≤ `15360`，退出码 0。
- `node _test/test-drift.mjs` — 预期：0 失败（含新第 8 节文档守卫与 LF 检查）。
- `npm run test:strict` — 预期：**31 PASS / 0 SKIP / 0 FAIL**，退出码 0。
- `node _test/audit-injection.mjs` — 预期：动态规则 397 字，与 v6.20.0 基准完全一致。
- `git status --short` — 预期：工作区干净，无 `node_modules/` 与 `package-lock.json`。

## 5. Acceptance Criteria（验收标准）
- [ ] `VERSION` / `manifest.json` / `package.json` / `script/编辑器.src.js` / `ext/editor.js` 全部同步为 `6.21.0` 且 `npm run check` 0 漂移。
- [ ] 根目录新建 `CHANGELOG.md`（纯 LF），完整保留原 `v4.0.0`–`v6.7.1` 记录并准确补齐 `v6.8.0`–`v6.21.0`。
- [ ] `README.md` 重构完成且 **UTF-8 ≤ 15360 字节**（纯 LF），同步截至 `v6.21.0` 全部特性与 `npm` 命令，无 `桌面编辑器.html` / `test-desktop.mjs` 残留，且满足 `test-drift.mjs §5` 与新增 `§8` 全部断言。
- [ ] `经验库/README.md` 顶栏状态与 `废案.md` 条目计数已同步且正文无误伤。
- [ ] `npm run test:strict` 全量 **31 PASS / 0 SKIP / 0 FAIL**，且 GitHub Actions `dev` 分支 CI 保持绿灯。
- [ ] Out of Scope 文件 `git diff` 为零；无 `node_modules/` 与 `package-lock.json` 入仓；`main` 未触碰。

## 6. Escalation / Stop Conditions（熔断条件）
- 同一根因报错连续修复 2 次仍失败；
- 发现某旧测试隐式依赖了 `README.md` 已被迁走的历史文案且无法在文档守卫范围内协调；
- 需要修改 Out of Scope 列表中的业务代码或触碰 `main` 分支。
