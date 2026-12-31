# T-007 Review（v6.13.0 · Round 1）

- **Verdict**: `CHANGES_REQUESTED`
- **Round**: 1 → 2
- **Commit Reviewed**: `d2ed24d`
- **禁改文件核查**：通过（`books/sub/*`、`books/skeleton.json`、`books/entries.json`、`index.js`、`style.css`、`08-maint.js`、`13-templates-boot.js` 均零改动）。

## 问题与修复要求（共 6 项）

### 1. [P0] 秘密编辑表单未实时同步草稿，重绘或点关系会丢用户输入
- **位置**：`script/src/11-sheets-export.js:1956-1986`（`input` 监听）及 `script/src/11-sheets-export.js:2041-2060`（`change` 监听）
- **原因**：用户在人物编辑表单或玩家编辑页输入秘密文本（`data-sjda-sectext`）、未建档备注（`data-sjda-secnote`）或勾选知晓人复选框（`data-sjda-seckid`）时，既没有同步更新 `UI.formDraft.secrets`，也没有更新 `playerDraft.cur.secrets`。只要后台 AI 回复触发 `rerender()`，用户刚填的秘密内容与勾选就会被旧草稿覆盖清空。
- **修复指令**：
  1. 在 `input` 监听中捕获 `data-sjda-sectext` 与 `data-sjda-secnote`：通过 `t.closest('[data-sjda-secscope]')` 判断所属范围——若为 `'player'` 且 `playerDraft && playerDraft.cur`，立即执行 `playerDraft.cur.secrets = readSecretsFromDom(root, (playerOf(readBase()) || {}).id || PLAYER_ID, true)`；若为 `'item'`，立即执行 `syncItemFormDraft(root)`；
  2. 在 `change` 监听中捕获 `data-sjda-seckid`：按同样分支实时同步 `playerDraft.cur.secrets` 或 `syncItemFormDraft(root)`。

### 2. [P0] 共创助手系统提示词未告知 `%` 秘密行语法与权限
- **位置**：`script/src/10b-assist.js:235-251`（`assistSystemPrompt`）
- **原因**：`assistFilterWorldOp` 已在 `create`/`edit` 档放行 `%` 行，但 `assistSystemPrompt` 的 `permRule`（L238-239，其中 `create` 档仍写明「仅限 `+` 新增条目 与 `=` 新增关系」）和输出协议说明（L248）均未提及 `%` 秘密行，导致助手实际对话时不会产出 `%` 提案。
- **修复指令**：在 `assistSystemPrompt` 的 `create`/`edit` 档 `permRule` 与 `<world_edit>` 协议行（L248）补充 `% 角色名｜秘密内容｜知晓:人1,人2（追加知晓人用 知晓+:人名；仅人物与玩家，禁删）`。

### 3. [P1] `mergeBase` 仅合并玩家新增秘密时漏计 `addedItems` 并误判 `skipped`
- **位置**：`script/src/02-store.js:417-425, 477-485`（`mergeBase`）
- **原因**：当目标玩家普通字段均非空、导入源仅新增了 `sit.secrets` 时，前文 `if (merged) report.addedItems++` 在 `pendingPlayerSecrets` 真正合并前就已执行，导致 `report.addedItems` 为 `0` 且被误推入 `report.skipped`。
- **修复指令**：记录 `dstPlayerMerged` / `dstPlayerSkipIdx`（或在循环结束后合并 `pendingPlayerSecrets` 时检测 `res.changed`）：若 `res.changed` 为真且此前未计入玩家合并，则递增 `report.addedItems++` 并移除对应 `dstPlayer` 的 `skipped` 记录。

### 4. [P1] `桌面编辑器.html` 未透传 `秘密` 导致打开再导出丢失 + `test-desktop.mjs` 字段断言漂移
- **位置**：`桌面编辑器.html`（`normItemD` / `normPlayerItemD` / `portableOfBaseD` / `playerToPortableD` / `parseImportD` / `playerFromPortableD`）与 `_test/test-desktop.mjs:264`
- **原因**：
  1. `桌面编辑器.html` 同步了 `技能` 但未保留/透传便携 JSON 中的 `秘密` 数组，用桌面编辑器导入再导出会静默丢失全部秘密；
  2. `_test/test-desktop.mjs:264` 的人物字段顺序断言仍未包含 `衣装` 后新增的 `技能`（在有 `jsdom` 环境下会失败）。
- **修复指令**：
  1. 在 `桌面编辑器.html` 中对 `角色·人物` 与 `玩家` 无损透传 `秘密` 数组（导入时原样挂在条目的 `secretsRaw` 或 `secrets` 上，导出时原样写回 `o.秘密`）；
  2. 更新 `_test/test-desktop.mjs:264` 的人物字段顺序断言，在 `衣装` 后加入 `技能`。

### 5. [P2] 注入页 `injPageHtml` 对同时触发且在场的条目重复渲染两行
- **位置**：`script/src/07-ui-pages.js:1656-1682`（`injPageHtml`）
- **原因**：若某在场人物/地点同时命中触发词，`hitRows` 与 `sceneWokeRows` 会各输出一行同名记录；且循环内重复调用了 `readBase()`。
- **修复指令**：先缓存 `const fullBase = readBase()` 与 `sceneWokeSet`；若条目已在 `hitRows` 中出现，直接在同一行标题旁附 `<span class="sjda-scenebadge">场景在场</span>`，`sceneWokeRows` 只列**未靠触发命中、纯粹由场景自动唤醒**的条目。

### 6. [P1] 补齐 `_test/test-skill-secret-wake.mjs` 回归覆盖
- **位置**：`_test/test-skill-secret-wake.mjs`
- **修复指令**：补充以下纯 Node 回归断言（保持 0 `jsdom` 依赖、0 SKIP）：
  1. 便携导出导入（`portableOfBase` → `parseImportEx`）往返重绑人物与玩家 `秘密` 的 `knowIds` 与未建档 `knowNote`；
  2. `mergeBase` 合并普通人物与「仅玩家新增秘密」场景（`report.addedItems >= 1` 且无误判 `skipped`）；
  3. 共创助手 `assistFilterWorldOp` 与 `assistSystemPrompt` 对 `%` 秘密行的支持（`read` 拦、`create`/`edit` 放行、动物/锁定拦、`assistSystemPrompt` 含 `%` 协议说明）。

## 修复后验证
重新运行 `node ext/build-ext.mjs`、`node ext/build-ext.mjs --check`、`node books/build.mjs --check`、`node _test/test-drift.mjs`、`node _test/test-worldbook.mjs`、`node _test/test-skill-secret-wake.mjs` 及全量 `_test/test-*.mjs`，确认 0 失败后更新 `report.md` 并推送 `checkpoint`。
