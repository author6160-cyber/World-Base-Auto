# Task T-009 执行汇报（Round 2 · v6.15.0）

- **状态**：`READY_FOR_REVIEW`
- **版本**：`6.15.0`（`manifest.json` / `ext/editor.js` / `script/编辑器.src.js` 已同步构建）
- **基线**：`dev @ 3034bfe`

## Round 2 修复清单（对应 Round 1 `review.md` 全部 5 项）
1. **[P0] 「保存为 .md」与「保存为 .json」调用不存在的 `saveTextAsFile`**（`script/src/11-sheets-export.js`）：
   - `data-sjda-chrnsave` 与 `data-sjda-loresave` 已改为调用仓库既有 `saveTextFile(filename, text)` 并按返回布尔值提示下载结果 toast。
2. **[P0] 模板增量同步对比原始秘密 ID 与无向关系方向**（`script/src/13-templates-boot.js`）：
   - 新增 `tplFieldsOnlySig` / `tplSecretsSemSig` / `tplItemSemChanged`，将 `secrets[].knowIds` 转为 `tplEndSemKey(base, kid)` 排序后再对比，同步用于 `diffBaseToTemplate` 与 `tplItemDiffSummary`。
   - `tplRelSemSig` 对无向关系 `role` / `orgrel` 取正反字典序较小者，避免端点互换误判新增。
3. **[P1] 模板回写污染 `sticky: 0`、漏排除自身 ID 与未清空旧秘密**（`script/src/13-templates-boot.js`）：
   - 新增 `tplNormSticky` 区分 `undefined` 与 `0`，`tplCtrlSig` / `tplItemDiffSummary` / `applyTemplateIncrementalSync` 均保持未设粘性为 `undefined`（`delete loc.item.sticky`）。
   - `remapSecretsToTarget` 过滤 `mapped && mapped !== targetItemId` 并经 `normSecrets(..., targetItemId)` 归一；更新/新增分支结果为空时均 `delete` 对应 `secrets`。
4. **[P1] 合并导入前传卷号碰撞 + 图谱摘要字段对齐 v2**（`script/src/08b-graph-export.js`）：
   - `importChronicleAsPrequel` 合并模式维护 `usedSeq1` / `usedSeq2`，`rawSeq` 已被占用时自动顺延至下一可用卷号。
   - `graphItemSummary` 优先字段更新为 `['介绍', '性格', '外貌', '规则内容', '内容', '历史内容', '体系内容', '技能', '补充']`。
5. **[P1] 补齐 `_test/test-assets-viz.mjs` 回归断言**（纯 Node，0 `jsdom`，0 SKIP）：
   - 新增断言覆盖：同秘密同知晓人跨 ID 不误报变更、无向 `role` 端点互换不误判新增、未设 `sticky` 回写保持 `undefined`、前传合并导入卷号 `1` 冲突顺延为 `2`、`saveTextAsFile` 源码守卫。

## 验证摘要
- `node ext/build-ext.mjs && node ext/build-ext.mjs --check`：通过（`6.15.0` 产物一致）。
- `node books/build.mjs --check`：通过（3 条 · 3043 字）。
- `node _test/test-drift.mjs`：58 通过 / 0 失败。
- `node _test/test-assets-viz.mjs`：**42 通过 / 0 失败**（0 SKIP）。
- 全量 `_test/test-*.mjs`：0 失败（`ALL_DONE`）。
- 禁改清单：`books/*`、`桌面编辑器.html`、`index.js`、`style.css`、`01/02/03/04/05/10/10b/12` 均零改动。
