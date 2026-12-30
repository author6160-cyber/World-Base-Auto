# Code Review: Task T-003 (v7.0.0) — Round 1

- **Verdict**: `CHANGES_REQUESTED`
- **Reviewed Commit**: `011ab52`
- **Reviewer**: Planner（重模型）
- **Date**: 2026-12-30

整体架构、防旧引擎回潮守卫、`secret` 物理隔离、`.sjda-bpbox` 避开 4 卡断言与核心模块拆分质量很高；但代码审计发现 **5 项需在 Round 2 修复的问题**（含 1 项字符主体静默丢数据 Bug 与 1 项核心批阅体验缺口）：

## 问题清单与修复要求

### 1. [P0 · 数据丢失] `<next_edit>` 与直落节拍误用字段名 `who`，导致角色主体 `actor` 落盘后被静默丢弃
- **位置**：
  - `script/src/06-blueprint.js:945-977`（`bpParseNextBlock`）
  - `script/src/06-blueprint.js:1069`（`bpDropToNext`）
  - `script/src/10b-assist.js:847, 849, 938`（`assistPreviewProposal` / `assistApplyProposal`）
- **原因**：`sjda_story.next.beats` 在 `04-story-inject.js:171-174`（`storyNextBeatsNorm`）与 `nextStoryBlock`（`L1235`）中的规范字段名为 **`actor`**（上限 30 字），而非 `who`。当前代码写入 `who` 后，经 `writeStory` / `storyNextBeatsNorm` 归一会被直接丢弃，`角色:沈砚` 无法生效。
- **修复要求**：
  - 将 `bpParseNextBlock`、`bpDropToNext` 与 `10b-assist.js` 中的 `who` 统一改为 `actor`（截取上限同步 30 字，写入 `st.next` 前通过 `storyNextBeatsNorm` 归一）；
  - 在 `_test/test-v2.mjs §39.5c` 显式断言 `stAp.next.beats[0].actor === '沈砚'`，并校验 `nextStoryBlock()` 输出含 `【沈砚 · 动作】`。

### 2. [P1 · 核心审单体验] 编剧审单卡片未展示蓝图起草的字段明细与旧→新 Diff，用户无法批阅草案正文
- **位置**：
  - `script/src/06-blueprint.js:729-921`（`bpApplyEditOps`）
  - `script/src/10b-assist.js:1086-1095, 1129-1159`（`assistProposalCardHtml`）
- **原因**：`prev.bpDiff` 虽已计算但未在 `<details>` 渲染，且 `bpApplyEditOps` 返回的 `label` 只含标题与 `[含幕后真相·不注入主AI]` 标记，不展示副 API 起草的 `大纲`/`目标`/`触发词`/`台前`/`内容`/`真相` 具体文本或旧→新对比，作者在点「确认应用」前看不到草案正文。
- **修复要求**：
  - 在 `bpApplyEditOps` 为每条成功 `statuses` 生成精简 `details`（新增项列出关键字段预览，如 `触发` / `台前` / `内容` / `[幕后真相·不注入主AI]` 实际值；修改项列出 `字段：旧 → 新`）；
  - 在 `assistProposalCardHtml` 将蓝图明细与设定明细一并纳入 `<details class="sjda-assistdet"><summary>变更明细预览（N 项）</summary>…</details>`（并在蓝图复选框行或明细区清晰展示，确保仅含 `<blueprint_edit>` 时也能展开批阅）。

### 3. [P1 · 可观测性] 副 API 核销 `@ 节点` / `@ 伏笔` 未并入 `o.mgrLast.briefs`
- **位置**：`script/src/10-subapi.js:2243-2257, 2292-2296`（`mgrRunFloor`）
- **原因**：`bpApplyAt` 已返回 `bpRes.brief`，但 `mgrRunFloor` 只做了 `storyN++` 未收集 `bpRes.brief`，导致剧情页顶部副 API 状态条「明细」与 `diagPush` 在核销节点/伏笔后明细为空。
- **修复要求**：
  - 在 `mgrRunFloor` 收集 `bpBriefs`（`if (bpRes.brief) bpBriefs.push(bpRes.brief)`）并于 `L2295` 并入 `briefs`（沿用 `.slice(0, 8)` 上限）；
  - 在 `_test/test-v2.mjs §39.3` 补充断言 `o.mgrLast.briefs` 包含已核销的节点/伏笔简述。

### 4. [P2 · 边界缺陷] `~ 节点｜…｜幕:目标幕` 跨幕迁移失效 & 助手切换模式未更新抽屉标题
- **位置**：
  - `script/src/06-blueprint.js:804-822`（`bpApplyEditOps` `~ node` 分支）
  - `script/src/10b-assist.js:112-119, 1255-1265`（`assistSetMode` / `paintAssistSheet`）
- **原因**：
  1. `bpParseEditLine` 将 `~ 节点｜旧节点｜幕:第二幕` 中的 `fields['幕']` 赋给 `op.actTitle`，但 `bpApplyEditOps` 只在 `a.title === op.actTitle` 中找旧节点，导致跨幕移动报「未找到节点」；
  2. 在已打开的助手抽屉点击「设定共创 / 编剧共创」切换模式时，`paintAssistSheet` 只重绘 body，未同步更新 `.sjda-sheethead` 标题。
- **修复要求**：
  1. `~ node` 优先按同名节点定位（若 `op.actTitle` 幕里就有则命中，否则在全幕查找）；若 `f['幕']` 指向另一已有幕（且未达 `BP_MAX_NODES` 且无同名节点），将其从原幕移入目标幕；
  2. 在 `paintAssistSheet()` 中同步更新抽屉标题元素（`副 API 编剧共创助手` / `副 API 设定助手`）。

### 5. [P2 · 测试补齐] 补全三模式护栏、长期规划隔离、UI 想法起草/审单/归档回归
- **位置**：`_test/test-v2.mjs`（`§39`）、`_test/test-ui-v2.mjs`（v7.0.0 回归段）
- **修复要求**：
  - `_test/test-v2.mjs §39` 补充断言：① `player` / `observer` / `god` 三模式差异化护栏文案；② 确认 `world` 模式助手与日常 `mgrRunFloor` 仍硬拦 `长期规划`（仅 `story` 模式审单放行）；③ `~ 节点｜…｜幕:第二幕` 跨幕移动；④ 上述 Defect 1/3 的 `actor` 与 `mgrLast.briefs` 校验。
  - `_test/test-ui-v2.mjs` 补充真实 DOM 断言：① 切「总纲与想法」填想法点 `data-sjda-bppremisedraft` 唤起编剧助手并预填；② 编剧模式审单卡片展示蓝图变更明细预览并完成勾选应用 + 一键撤销；③ 点击 `data-sjda-bparchive` 收束本卷弹窗并归档成功；④ 切换模式胶囊后抽屉标题同步变化。

---

## 复验门禁
修复完成后重新运行 `node ext/build-ext.mjs`、`node ext/build-ext.mjs --check`、`node books/build.mjs --check`、`node _test/test-drift.mjs`、全量 26 支 `_test/test-*.mjs`（0 失败 0 SKIP）及 `node _test/audit-injection.mjs`，更新 `report.md` / `state.json` / `HANDOFF.md` 并推送 `dev` 检查点。
