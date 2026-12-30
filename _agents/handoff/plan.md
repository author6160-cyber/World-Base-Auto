# Task T-003: 长篇剧情蓝图、伏笔记忆与编剧共创体系（v7.0.0）

> 完整归档方案见：`_docs/方案-v7.0.0-长篇剧情蓝图与编剧共创.md`（与本任务单同步，请严格按步骤与护栏落地并补齐回归测试）。

## 1. Goal（目标）
在 `dev` 分支落地 **v7.0.0 完整长篇剧情体系（方案 B）**，彻底解决旧剧情引擎（自动强推/抢戏/跳时间）与当前版本（缺宏观骨架/伏笔压缩丢失/无编剧共创）的双重缺陷：
1. **长篇蓝图（`sjda_blueprint`）**：总纲（想法/大纲/基调/全局真相）+ 分幕（Act）+ 里程碑节点（Milestone）+ 伏笔台账（Foreshadowing）+ 分卷归档记忆（Volumes）。**零倒计时、零每轮递增、零自动跳幕**；按触发词/在场场景/钉选按需软注入（单轮 ≤2 节点 + ≤2 伏笔 + ≤1 归档卷），**物理隔离所有 `secret` 幕后真相永不进主 AI**，三模式（玩家为主 / 观察 / 上帝）差异化护栏。
2. **副 API 每轮事实核销与楼层回退**：复用 `<story_edit>`，仅当正文明确演出时用 `@ 节点` / `@ 伏笔` 核销进展/埋设/回收，绑定 `floorLog` 随删楼 / swipe / 编辑 / 重跑 / 撤销自动回退，绝不改写作者大纲或编造下一步。
3. **编剧共创工作台（升级 `10b-assist.js`）**：支持「作者写简单想法 → 副 API 编剧出草案（`<blueprint_edit>` / `<next_edit>` / 可选 `<world_edit>` 含审单确认后的 `长期规划`）→ 多轮批阅修改 → 沙盒 Diff 逐项勾选应用 → 一键原子撤销」；支持节点/伏笔「⚡ 直接落拍」与「🎬 助手拆拍」无缝接入「下一步剧情」。
4. **分卷归档记忆**：收束一卷时一键将当前大总结固化为带关键词的历史卷摘要并可选清空旧大总结开启新卷，突破 400 字单总结瓶颈。

## 2. Architecture & Key Decisions（关键决策与硬红线）
- **红线 1（防旧引擎回潮守卫）**：`_test/test-drift.mjs` 禁止 `06-plot-engine.js` 及 `plotBriefBlock|readPlot|writePlot|plotSyncFloor|plotSplit|plotPageHtml|plotAtParse|plotApplyAt|plotTickRounds`。新模块必须命名为 **`script/src/06-blueprint.js`**，全套符号使用 **`bp*`** 前缀，存储键 **`sjda_blueprint`**。
- **红线 2（剧情页 4 卡断言保护）**：`_test/test-ui-v2.mjs` 断言 `[data-sjda-story] > .sjda-pfcard` 恰好为 4 张（`next`/`scene`/`sum`/`ev`）。剧情页蓝图工作台容器**必须使用 `.sjda-bpbox`（严禁加 `.sjda-pfcard`）**，置于 `storyMgrBarHtml()` 之后、`[data-sjda-nextcard]` 之前。
- **红线 3（幕后真相物理隔离）**：`premise.secret`、`node.secret`、`foreshadow.secret` **严禁出现在 `bpInjectBlock()` 与主 AI 注入中**，仅作者面板（默认折叠点👁查看）和副 API 编剧模式可见。
- **红线 4（人物「长期规划」锁定不降级）**：`12-we-engine.js` 的 `weAddV2`/`weUpdV2`/`weUpdV2Player` 仅在显式传 `opts.allowAuthorPlan === true` 时放行 `长期规划`；该标记**仅允许** `10b-assist.js` 在 `story` 模式审单预演/应用时传入（必须经用户勾选点击确认应用），主 AI 与副 API 每轮管理依然 100% 硬拦。
- **红线 5（零回归与范围边界）**：空蓝图下 `bpInjectBlock()` 与 `bpMgrVerifyContextText()` 均返回 `''`，对既有 555 项 `test-v2` 与 372 项 `test-ui-v2` 零干扰；不改 `books/frag/*.md`、`books/sub/*.md`、`桌面编辑器.html`、`index.js`；**严禁触碰 `main`**。

## 3. Ordered Steps（执行步骤，建议做 2 次 checkpoint）

### Step 1：版本号与构建注册（`script/src/00-header.js` + `ext/build-ext.mjs`）
- `script/src/00-header.js`：`  const VERSION = '7.0.0';`（保持 2 空格缩进）。
- `ext/build-ext.mjs`：`EDITOR_MODULES` 在 `'05-ui-core.js'` 之后插入 `'06-blueprint.js'`。

### Step 2：新建 `script/src/06-blueprint.js`（蓝图数据 / 软注入 / 事实核销 / 分卷归档 / 编辑协议 / UI）
1. **数据槽与归一**：`BP_KEY = 'sjda_blueprint'`、`bpSlot`、`bpNorm`、`bpIsEmpty`、`readBlueprint`、`writeBlueprint`、`bpStable`、`bpActiveAct`、`bpNewId`。上限：`BP_MAX_ACTS=12`、`BP_MAX_NODES=16`、`BP_MAX_FORESHADOWS=40`、`BP_MAX_VOLUMES=12`、`BP_LOG_MAX=40`。
2. **主 AI 按需软注入 `bpInjectBlock(base)`**：
   - 早退：`isLegacyChat() || !bp.enabled` → `''`。
   - 匹配语料：`scanTexts()` + 当前场景 `place`/`note`/`present` 角色名。
   - 仅从当前未完结活跃幕选 `pending`/`active` 节点（`pin` 优先，其次 `trigger` 命中，≤2 条）；伏笔选 `planted` 或 `unplanted && pin`（`pin` 优先，其次 `trigger` 命中，≤2 条）；归档卷选 `pin`（≤2）或 `keywords` 命中补足 1 条；无任何命中（含无活跃幕 goal）返回 `''`。
   - **严禁输出任何 `secret` 字段**；按 `readPlayMode()`（`player`/`observer`/`god`，玩家名替换同步 `playPerspectiveText`）输出差异化软背景与时间线护栏；若 `storyNextText()` 非空附加「本轮以【下一步剧情】为准」协同说明。
3. **副 API 事实核销与楼层回退**：
   - `bpAtParse(raw)`：解析 `@ 节点｜标题｜状态:进行中|已达成｜进展:…` 与 `@ 伏笔｜标题｜状态:已埋设|已回收｜说明:…`。
   - `bpApplyAt(raw, layer)`：仅更新已有节点/伏笔（绝不新建），写前记 `floorLog`（同 `(mkey, kind, targetId)` 只记一次 `prev`），无实质变化返回 `applied: false`。
   - `bpDropFloorKeys(keys)` 与 `bpPruneDeadFloors()`：倒序回退失效 `mkey` 对应改动并清理 `floorLog`。
   - `bpMgrVerifyContextText()`：给副 API 管理员提供精简的当前活跃幕待核销节点与未回收伏笔清单（无活跃项返回 `''`）。
4. **编剧编辑协议纯函数**：
   - `bpParseEditLine(raw)` / `bpFilterEditOp(op, perm, bp)` / `bpApplyEditOps(bp, ops, perm)`：支持总纲（`~ 总纲｜…`）、幕/节点/伏笔/归档的 `+`/`~`/`-`，代码级硬执行 `read`/`create`/`edit` 权限（`create` 拦 `~`/`-` 及撞同名，总纲仅允许填当前为空的字段），生成 Diff 预览（真相字段标 `[幕后真相·不注入主AI]`）。
   - `bpParseNextBlock(body)`：解析 `<next_edit>`（`模式:替换|追加` + `+ 节拍｜类型:…｜角色:…｜内容:…` / 编号简写），归一至 `NEXT_BEAT_TYPES` 与 `NEXT_BEAT_MAX`。
5. **分卷归档与一键落拍**：
   - `bpBuildArchiveDraft()`、`bpArchiveVolume(opts)`（归档卷摘要 + 可选清空当前大总结 + 可选完结当前幕并切下一幕）。
   - `bpDropToNext(kind, id)`（零 API 将节点台前/伏笔追加至 `sjda_story.next` 并刷新）。
   - `bpSplitWithAssist(kind, id)`（打开编剧助手 `story` 模式带入该节点/伏笔含真相与当前场景，发起拆拍请求）。
6. **蓝图工作台 UI 与编辑浮层**：
   - `bpStoryBarHtml(base)`（外层 `.sjda-bpbox`，**严禁 `.sjda-pfcard`**）：折叠紧凑顶栏（当前幕/节点数/伏笔数/归档数/总开关/展开/编剧共创/收束本卷）+ 展开 4 子页签（`acts`/`fs`/`vol`/`premise`）+ 幕/节点/伏笔/归档编辑与确认浮层；真相默认折叠点 `👁` 展开。

### Step 3：接入注入、楼层回退与副 API 核销（`04-story-inject.js` + `10-subapi.js` + `12-we-engine.js`）
- `04-story-inject.js`：
  - `injectCore` 接入 `bpBlk = bpInjectBlock(readBase())`，纳入 `hasAnyWorldContent` 与拼接顺序（`body + nextBlk + bpBlk + planBlk + ... + playBlk`）。
  - `storyDropFloorKeys` 末尾调用 `bpDropFloorKeys(keys)`；`storyPruneDeadEvents` 末尾调用 `bpPruneDeadFloors()`。
  - `CHAT_CHANGED` 重置蓝图 UI 临时态（`UI.bpOpen = false; UI.bpTab = 'acts'; UI.bpActView = ''; UI.bpReveal = {};`）。
- `10-subapi.js`：
  - `mgrSystemPrompt` 在 `<story_edit>` 处补充 `@ 节点` / `@ 伏笔` 可选事实核销说明（保留全部既有锚点）。
  - `mgrUserPrompt('floor', id)` 当 `writeStory` 且 `bpMgrVerifyContextText()` 非空时附加核销参考段与任务③核销提示（空蓝图零改动）。
  - `mgrRunFloor` 处理 `atLines` 时，若 `storyAtParse(ln)` 为空则交 `bpAtParse(ln)` + `bpApplyAt(ln, { floor: String(id + 1), mkey: key })`，计入 `storyN` / `briefs` / `storySkips`。
- `12-we-engine.js`：
  - `weAddV2` / `weUpdV2` / `weUpdV2Player` / `weApply` 支持 `opts.allowAuthorPlan === true`（默认 `false`），仅此标记为真时跳过「长期规划」拦截。
- **建议此处跑一次 `node ext/build-ext.mjs && node _test/test-drift.mjs && node _test/test-v2.mjs` 并打中间 `checkpoint`**。

### Step 4：升级编剧共创助手与全面板接线（`10b-assist.js` + `05-ui-core.js` + `07-ui-pages.js` + `09-panel.css` + `11-sheets-export.js` + `13-templates-boot.js`）
- `10b-assist.js`：
  - `assistChatSlot` 增加 `mode: 'world' | 'story'`（默认 `'world'`）；新增 `assistSetMode(mode)`。
  - 新增 `assistStorySystemPrompt(perm, base, goals, bp, story, history)`：注入当前视角模式、全量蓝图（**含全部 `secret`**）、当前场景/大总结/事件/下一步剧情/最近 6 条对话、全量人物长期规划、目录与命中条目，以及 `<blueprint_edit>` / `<next_edit>` / `<world_edit>` / `<dir_edit>` 协议。
  - `assistParseReply` 在 `story` 模式下解析 `<blueprint_edit>`（经 `bpParseEditLine` + `bpFilterEditOp`）与 `<next_edit>`（经 `bpParseNextBlock`，`read` 拦截），在 `proposal` 存 `mode`、`bpOps`、`nextPatch`；`world` 模式保持原有行为 100% 不变。
  - `assistPreviewProposal` 扩展预演 `bpItems`（调 `bpApplyEditOps` 含 Diff 与 `[幕后真相·不注入主AI]` 标记）与 `nextItems`（节拍列表预览），并在 `proposal.mode === 'story'` 时给 `weApply` 传 `allowAuthorPlan: true`。
  - `assistStateSig(base, bp, story)` 综合防覆盖签名（`assistApplyProposal` 兼容旧只传 `weStable(base)` 的 `expectedRaw`）；`assistSnapSlot` 扩展存 `blueprint` 与 `storyNext`，`assistUndoLast` 原子还原全部 4 项（`base`/`goals`/`blueprint`/`story.next`）。
  - 抽屉 UI 顶部加模式切换胶囊（`设定共创` / `编剧共创`）；`story` 模式底部提供 4 个快捷按钮（整理蓝图变更单 / 玩家跑偏顺势改纲 / 拆成下一步节拍 / 配套建设定与规划）；`openAssistSheet(entry, opts)` 支持 `entry === 'story'`、`opts.prefill`、`opts.autoSend`。
- `05-ui-core.js`：`storyPageHtml()` 在 `storyMgrBarHtml()` 之后、`[data-sjda-nextcard]` 之前拼接 `bpStoryBarHtml(base)`。
- `07-ui-pages.js`：`injPageHtml()` 在 `planInjBlock` 前新增 `bpInjBlock`（`data-sjda-injbp="1"`）。
- `09-panel.css`：新增 `.sjda-bpbox` 及蓝图/编剧模式样式（加 `#${PANEL_ID}` 作用域、**严禁反引号与反斜杠**、保持 `@media` 与 `{}` 括号平衡）。
- `11-sheets-export.js`：委托绑定全部 `data-sjda-bp*` 与 `data-sjda-assistmode`；`data-sjda-assist` 支持 `'story'`；导出弹窗新增可选「附带长篇蓝图」勾选项（默认关），导入支持还原 `blueprint`。
- `13-templates-boot.js`：暴露 `__sjdaBpRead`、`__sjdaBpWrite`、`__sjdaBpDropNext`、`__sjdaBpArchive`、`__sjdaBpInject`、`__sjdaAssistSetMode`。

### Step 5：产物构建、测试补齐与全量验证
- 运行 `node ext/build-ext.mjs` 同步 `script/编辑器.src.js`、`ext/editor.js`、`manifest.json`（`7.0.0`）。
- `_test/test-v2.mjs` 新增 **`§39`**：覆盖蓝图归一、按触发词/场景/钉选按需注入与数量上限、**幕后真相物理隔离（`premise.secret`/`node.secret`/`foreshadow.secret` 绝不进 `injBase`）**、玩家/观察/上帝三模式护栏与下一步剧情协同、`<story_edit>` `@ 节点` / `@ 伏笔` 核销及删楼/swipe/重跑/撤销自动回退、分卷归档创建与关键词唤醒、编剧模式全量含真相上下文 + `<blueprint_edit>` / `<next_edit>` / `allowAuthorPlan` 三档硬拦截 + 勾选应用与原子撤销、主 AI 与日常副 API 仍硬拦 `长期规划`。
- `_test/test-ui-v2.mjs` 新增 **`5af` / v7.0.0 回归段**：剧情页 `.sjda-bpbox` 渲染且**不破坏 `[data-sjda-story] > .sjda-pfcard` 4 卡顺序**、作者填想法一键唤起编剧助手、幕/节点/伏笔/归档 UI 操作、真相内联显隐、一键「直落节拍」、注入页 `data-sjda-injbp`、编剧模式切换与 `<blueprint_edit>`/`<next_edit>` 审单勾选应用与撤销。
- `_test/audit-injection.mjs` 新增 `H. 长篇蓝图与伏笔字符账单`。

## 4. Verification Commands（验证命令与预期输出）
- `node ext/build-ext.mjs --check` — 退出码 0，`manifest.json` = `7.0.0`，源/产物零漂移。
- `node books/build.mjs --check` — 退出码 0。
- `node _test/test-drift.mjs` — **0 失败**（纯 LF、CSS 括号平衡、不含旧引擎文件与 9 个禁止符号）。
- `for f in _test/test-*.mjs; do node "$f" || exit 1; done`（若缺 jsdom 用 `/tmp/jsdom-env` + `ST_JSDOM_URL`）— **全部 26 支 0 失败 0 SKIP**（含 `test-v2 §39` 与 `test-ui-v2` 新段）。
- `node _test/audit-injection.mjs` — 正常输出且含 H 段长篇蓝图账单。

## 5. Acceptance Criteria（验收标准）
- [ ] `script/src/06-blueprint.js` 独立模块落地并接入构建；无旧剧情引擎文件或禁用符号回潮。
- [ ] 长篇蓝图支持总纲/分幕/节点/伏笔/分卷归档；空蓝图 0 注入；按需软注入严格受控（≤2 节点 / ≤2 伏笔 / ≤1 归档卷），**所有 `secret` 物理隔离永不进主 AI**，三模式护栏与下一步剧情协同生效。
- [ ] 副 API `<story_edit>` 支持 `@ 节点` / `@ 伏笔` 已发生事实核销，且随删楼 / swipe / 编辑 / 重跑 / 撤销完整回退。
- [ ] 编剧共创助手支持「简单想法 → 出草案 → 批阅修改 → 勾选审单 → 原子撤销」，支持 `<blueprint_edit>`、`<next_edit>` 与审单确认后的 `长期规划` 联动（主 AI / 日常副 API 仍硬拦 `长期规划`），三档权限代码级硬拦截。
- [ ] 剧情页 `.sjda-bpbox` 支持展开编辑、一键直落节拍、助手拆拍、收束归档本卷，且不破坏 4 张 `.sjda-pfcard` 断言；注入页展示 `data-sjda-injbp`。
- [ ] 全量 26 支测试 + `build-ext --check` + `books/build --check` + `test-drift` + `audit-injection` 全部通过；未触碰 `main`，已推送 `dev` 检查点。

## 6. Escalation / Stop Conditions（熔断条件）
- 同一根因报错连续修复 2 次仍失败；
- 发现需要修改 `books/frag/*.md`、`books/sub/*.md`、`index.js` 或 `桌面编辑器.html`；
- 既有核心测试契约出现无法向后兼容的冲突。
