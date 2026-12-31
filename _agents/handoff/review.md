# T-009 Review（v6.15.0 · Round 1）

- **Verdict**: `CHANGES_REQUESTED`
- **Round**: 1 → 2
- **Commit Reviewed**: `512d40f`
- **禁改文件核查**：通过（`books/*`、`桌面编辑器.html`、`index.js`、`style.css`、`01/02/03/04/05/10/10b/12` 均零改动）。

## 问题与修复要求（共 5 项）

### 1. [P0] 「保存为 .md」与「保存为 .json」调用了不存在的 `saveTextAsFile`（运行时必崩）
- **位置**：`script/src/11-sheets-export.js:2583`（`data-sjda-chrnsave`）与 `script/src/11-sheets-export.js:2597`（`data-sjda-loresave`）
- **原因**：仓库内文件下载辅助函数名是 `saveTextFile(filename, text)`（定义于 `11-sheets-export.js:1302`，注意参数顺序是 `(filename, text)` 且返回布尔值），不存在 `saveTextAsFile`，点击两个保存按钮会直接抛 `ReferenceError`。
- **修复指令**：改为调用 `const ok = saveTextFile('世界基底-编年史-' + stamp() + '.md', md)` 与 `const ok = saveTextFile('世界基底-ST世界书-' + stamp() + '.json', txt)`，并按 `ok` 结果给出 toast 反馈（参考 L1582 / L2879）。

### 2. [P0] 模板增量同步对比原始秘密 ID 导致伪变更 + 无向关系端点互换误判新增
- **位置**：`script/src/13-templates-boot.js`（`tplItemDiffSummary`、`tplRelSemSig`、`diffBaseToTemplate`）
- **原因**：
  1. `diffBaseToTemplate` 直接调用 `fieldsSig(it) !== fieldsSig(hit.item)`，而 `fieldsSig` 拼的是条目内部 `secrets[].knowIds` 原始 ID；聊天与模板的条目 ID 天生不同，导致带知晓人的秘密在同步完成后依然**永远误报「秘密变化」**（`tplItemDiffSummary` 同病）；
  2. `tplRelSemSig` 直接拼接 `[k, ka, kb, ab, ba]`，未对无向关系 `role` / `orgrel` 做正反规范化，若聊天与模板的 `a`/`b` 顺序相反，会把已有关系误判为「新增关系」。
- **修复指令**：
  1. 新增基于语义键的条目对比函数（对 `fields`、控制项、玩家扩展与**把 `secrets[].knowIds` 转为 `tplEndSemKey(base, kid)` 后排序**的秘密签名分别比对），同步用于 `diffBaseToTemplate` 与 `tplItemDiffSummary`；
  2. `tplRelSemSig` 对 `k === 'role' || k === 'orgrel'` 计算 `[k, ka, kb, ab, ba]` 与 `[k, kb, ka, ba, ab]` 取字典序较小者。

### 3. [P1] 模板回写污染 `sticky: 0`、漏排除秘密自身 ID 且未处理清空秘密
- **位置**：`script/src/13-templates-boot.js`（`tplCtrlSig`、`remapSecretsToTarget`、`applyTemplateIncrementalSync`）
- **原因**：
  1. `applyTemplateIncrementalSync` 中 `loc.item.sticky = Number(u.item.sticky) || 0` 把原本未设粘性（`undefined` = 默认 1 轮粘性）的条目污染成了显式 `sticky: 0`（0 轮粘性），改变注入语义；
  2. `remapSecretsToTarget` 未排除 `mapped === targetItemId`，且当 `p.src.secrets` 为 `undefined`/空时 `if (Array.isArray(p.src.secrets))` 跳过了清空模板旧秘密。
- **修复指令**：
  1. `sticky` 仅在 `u.item.sticky != null && u.item.sticky !== ''` 时写入数字，否则 `delete loc.item.sticky`；`tplCtrlSig` / `tplItemDiffSummary` 同步区分 `undefined` 与 `0`；
  2. `remapSecretsToTarget` 过滤 `mapped && mapped !== targetItemId` 并经 `normSecrets(..., targetItemId)` 归一；更新分支无论 `p.src.secrets` 是否为数组，结果非空则赋值、为空则 `delete p.dst.secrets`。

### 4. [P1] 合并导入前传卷号碰撞 + 图谱摘要字段键未对齐 v2 Schema
- **位置**：`script/src/08b-graph-export.js:35`（`graphItemSummary`）与 `script/src/08b-graph-export.js:733-755`（`importChronicleAsPrequel`）
- **原因**：
  1. 合并模式（`merge === true`）导入前传时，若目标聊天已存在 `seq = 1` 的卷宗而导入项 `r.卷号 = 1`，`rawSeq > 0` 会直接赋 `seq = 1` 导致同层卷号碰撞；
  2. `graphItemSummary` 优先字段列表为 `['身份', '定位', '简介', '外貌', '性格', '说明', '特征', '概述', '描述']`，缺少 v2 实际主字段 `'介绍'`、`'规则内容'`、`'内容'`、`'历史内容'`、`'体系内容'`、`'技能'`。
- **修复指令**：
  1. `importChronicleAsPrequel` 在合并模式下记录同层已用 `usedSeq1`/`usedSeq2`，若 `rawSeq` 已被占用则顺延分配 `seq1++`/`seq2++` 并更新集合；
  2. `graphItemSummary` 优先字段更新为 `['介绍', '性格', '外貌', '规则内容', '内容', '历史内容', '体系内容', '技能', '补充']`。

### 5. [P1] 补齐 `_test/test-assets-viz.mjs` 回归断言
- **位置**：`_test/test-assets-viz.mjs`
- **修复指令**：补充纯 Node 断言（保持 0 `jsdom`、0 SKIP）覆盖：
  1. 模板增量同步：同秘密同知晓人但内部 ID 不同时不误报变更；无向 `role` 端点互换时不误判新增；更新未设 `sticky` 的条目后 `sticky` 保持 `undefined`（非 `0`）；
  2. 前传合并导入：目标聊天已有 `seq = 1` 卷宗时，新导入 `卷号: 1` 自动顺延为 `seq = 2` 不碰撞；
  3. 源码守卫：确认 `script/src/11-sheets-export.js` 与 `script/src/08b-graph-export.js` 不含 `saveTextAsFile`。

## 修复后验证
重新运行 `node ext/build-ext.mjs`、`node ext/build-ext.mjs --check`、`node books/build.mjs --check`、`node _test/test-drift.mjs`、`node _test/test-assets-viz.mjs` 及全量 `_test/test-*.mjs`，确认 0 失败后更新 `report.md` 并推送 `checkpoint`。
