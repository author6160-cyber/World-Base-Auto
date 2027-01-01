# Planner 验收结论 — Task T-015（v6.21.0 · Round 1）

- **结论**：**APPROVED / DONE（成熟期四期优化工程 4/4 全部圆满收官）**
- **验收提交**：`dev @ be82de7`
- **验收日期**：2027-01-01
- **分支与版本**：`dev`（`main` 未触碰）；`VERSION` / `manifest.json` / `package.json` = `6.21.0`

## 1. 逐项核查结果
1. **版本联动（`6.21.0`）**：
   - `script/src/00-header.js` 仅递增 `VERSION = '6.21.0'`，`script/编辑器.src.js`、`ext/editor.js`、`manifest.json`、`package.json` 已由 `ext/build-ext.mjs` 全量同步，0 漂移。
2. **独立 `CHANGELOG.md`（新建，370 行，纯 LF）**：
   - 程序化比对确认 `oldHistoryPreserved = true`：原 `README.md` 第 22–303 行（`v6.7.1` → `v4.0.0`）逐字无损迁出；
   - 顶部倒序补齐 `v6.21.0` → `v6.8.0` 共 14 个版本记录，准确对应各 `_docs/方案-v6.*.md`，未编造未记录日期。
3. **重构精简玩家向 `README.md`（109 行，9504 B，纯 LF）**：
   - 体积从 `97,662 B` 降至 **`9,504 B`**（≤ `15,360 B`，瘦身 90.3%）；
   - 全面同步截至 `v6.21.0` 的 6 大核心能力、最新目录结构、`npm` 脚本命令（含 `npm run test:strict`）、世界书 `3113 字` 与动态规则 `397 字`；
   - 彻底清除已退役的 `桌面编辑器.html` / `test-desktop.mjs` 引用；完整保留 `test-drift.mjs §5` 全部废弃分支与版本口径守卫词；清晰链接 `CHANGELOG.md` 与发版方案。
4. **同步 `经验库/README.md`**：
   - 仅更新第 3 行顶栏仓库状态（`dev v6.21.0`、`main` 停 `v6.1.1` 禁推，31/31 全绿 / 1678 断言）与第 22 行 `废案.md` 计数（`17 条`，含离线桌面端退役），正文无误伤，纯 LF。
5. **升级 `_test/test-drift.mjs`（79/0）**：
   - 清理顶部过时注释；将 `README.md`、`CHANGELOG.md`、`经验库/README.md` 纳入 LF 守卫；新增第 8 节 `v6.21.0 文档精简与发版口径守卫`（体积 ≤ 15360 B、`CHANGELOG.md` + `npm run test:strict` 链接、禁退役文件名回潮、`CHANGELOG.md` 关键里程碑覆盖）。
6. **红线与范围**：
   - Out of Scope 文件零改动；无 `node_modules/` 或 `package-lock.json` 入仓；全仓纯 LF；`main` 分支未触碰。

## 2. 独立复验记录（Planner 本地含 `jsdom` 实跑 + CI 实查）
- `npm run check`：**PASS**（产物 = 源，`manifest.json` / `package.json` = `6.21.0`，世界书 3 条 / 3113 字）。
- `npm run test:strict`：**31 PASS / 0 SKIP / 0 FAIL**，断言汇总 **1678 通过 / 0 失败**（67.4s，含 `test-drift` 79/0、`test-extension` 122/0、`test-ui-v2` 373/0、`test-v2` 623/0）。
- `node _test/audit-injection.mjs`：**PASS**（动态规则 = 397 字符，与 v6.19.0 / v6.20.0 逐字一致，0 退化）。
- GitHub Actions `dev` 分支 run `53147890253`（提交 `be82de7`）：**`completed / success`**（1m18s）。

## 3. 发版后续
- 成熟期四期优化工程（`T-012` → `T-013` → `T-014/T-014b` → `T-015`）全部完成，当前停在 `dev @ v6.21.0` 待用户按 `_docs/方案-v6.21.0-文档精简与发版筹备.md` §三 真机验收；
- **待用户明确解禁 `main`** 后，再按 §四 标准 SOP 执行清场与 `dev → main` 常规合并 + 打 tag `v6.21.0`。
