# Task T-002 Report (Round 2): Review 全部 5 项缺陷修复

- **Status**: `READY_FOR_REVIEW`
- **Branch**: `dev`（未触碰 `main`）
- **Round**: 2
- **Version**: `6.9.0`（`manifest.json` / `00-header.js` / `ext/editor.js` / `script/编辑器.src.js` 同步）

## 逐项修复对照（Round 1 `review.md`）
1. **`create` 档 `+` 同名覆写绕过**（`script/src/10b-assist.js`：`assistFilterWorldOp`）
   - 在 `sym === '+'` 分支解析分类与标题，用 `weLocateItem`（地理兼容 `weFindGeoByPath`）检测目标是否已存在；命中时 `create` 档硬拦截并说明禁止用 `+` 覆盖修改，`edit` 档提前拦截 `lock === true` 与玩家 `名称/标题/性别/触发/触发词` 控制项。
2. **v2 现有关系上下文漏读**（`script/src/10b-assist.js`：`assistHitItemsText`、`assistRelsText`）
   - `assistHitItemsText` 的 `subBase` 保留端点都在 `ids` 内的 `it.rel` 条目；`assistRelsText` 改为读取 `relItems(base)` 并解构 `e.item.rel`（按 `REL_DEFS[r.kind].label` 及 `r.ab`/`r.ba` 渲染）。
3. **本轮用户消息未参与条目命中展开**（`script/src/10b-assist.js`：`assistSend`）
   - 先构造含当前 `msgText` 的 `turnMsgs`，再传给 `assistSystemPrompt(perm, baseNow, goalsNow, turnMsgs)`，首轮提及老角色/地点即可展开完整正文。
4. **同批新建条目 + 建设方向基线偏低**（`script/src/10b-assist.js`：`assistCatCount`、`assistApplyDirOpsToList`）
   - 新增 `assistCatCount(base, catName, subName)` 读取传入的工作副本 `base`，避免把同批新建条目错算进已完成进度。
5. **审单明细与并发防覆盖**（`script/src/10b-assist.js`：`assistPreviewProposal`、`assistProposalCardHtml`；`script/src/11-sheets-export.js`）
   - 预览条目保留 `fmt.body` 并在勾选行附简洁摘要；变更明细 `<details>` 同时展示 `added` / `changed` / `relsAdded` / `relsRemoved`；`data-sjda-assistapply` 按钮带上 `data-sig="${esc(weStable(baseNow))}"`，点击时作为 `expectedRaw` 传给 `assistApplyProposal`。

## 改动文件清单
- `script/src/10b-assist.js`：修复上述 5 项缺陷。
- `script/src/11-sheets-export.js`：`data-sjda-assistapply` 读取并透传 `data-sig` 作为 `expectedRaw`。
- `script/编辑器.src.js`、`ext/editor.js`：由 `node ext/build-ext.mjs` 重建同步。
- `_test/test-v2.mjs`：新增 `§38.10` / `§38.10b` / `§38.11` / `§38.12`。
- `_test/test-ui-v2.mjs`：补充新增明细预览、`data-sig` 及过期 `expectedRaw` 拦截断言。

## 验证摘要
- `node ext/build-ext.mjs --check`：通过（`manifest.json` = `6.9.0`，产物 = 源）。
- `node books/build.mjs --check`：通过（3 条，2803 字）。
- `node _test/test-drift.mjs`：**55 通过 / 0 失败**（纯 LF、CSS 括号平衡、版本一致）。
- `node _test/test-v2.mjs`：**555 通过 / 0 失败**（含 `§38.10~38.12`）。
- `node _test/test-ui-v2.mjs`（`/tmp/jsdom-env` 实跑）：**372 通过 / 0 失败**。
- `node _test/audit-injection.mjs`：退出码 0。
- 其余 23 支测试本轮未受改动影响（Round 1 全量 26 支 0 失败 0 SKIP；已移除 `~/node_modules` 软链）。
