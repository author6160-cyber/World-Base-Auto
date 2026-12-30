# Task T-001: 优化剧情页「下一步剧情」模块与副 API 设定/剧情写入（v6.8.0）

## 1. Goal（目标）
全面优化 **剧情页「下一步剧情」模块**（防误丢恢复、角色主体绑定、编排交互提效、注入引导与叙事视角协同）以及 **副 API 对设定与剧情的写入管线**（单次调用双分区协议、本轮/前情硬隔离、默认剥离整库整理、分层设定上下文、`@ 场景` 按楼层回退与在场增减、并发修改保护、事件截断/去重/大总结阈值、本轮变更摘要条与解析容错），在 `dev` 分支落地并同步版本号至 `6.8.0`。

## 2. Architecture & Key Decisions（关键决策）
- **决策 1（副 API 调用模式）**：坚持**模式 A（单次调用 · 双分区协议）**，不做双调用以免拖慢游玩进度。提示词要求副 API 依次输出 `<world_edit>…</world_edit>`（仅设定变更：`+`/`~`/`-`/`=`/`$`/`!`/`?`）与 `<story_edit>…</story_edit>`（仅剧情变更：`@ 场景`/`@ 事件`）；解析层保持**完全向后兼容**（若模型仍把 `@` 行写在 `<world_edit>` 内，照常解析执行，不报错）。
- **决策 2（每轮顺手整理整库默认关闭）**：`mgrCfg()` 新增 `tidyWithFloor: false`（默认关闭）。默认每轮只做增量记录（本轮正文新事实 + 本轮新涉及条目的触发词/关系 + 剧情场景/事件），整库整理交给「整库维护」浮层；配置页保留开关允许用户按需开启。
- **决策 3（单向兼容与现有测试契约）**：
  - `sjda_story` 数据结构全部向后兼容旧聊天；`next.beats[i].actor` 与 `next.keep` 均为可选字段；`nextLast` 仅存最近一次消耗快照、**绝不自动注入、删楼不自动复活**。
  - 剧情页顶部的副 API 状态摘要条使用独立样式 `.sjda-mgrbar`（**不要用 `.sjda-pfcard`**，避免破坏 `test-ui-v2` 对 `[data-sjda-story] > .sjda-pfcard` 的 4 卡顺序断言）。
  - 保留既有关键文案锚点：默认非锁定态卡片头保留 `仅你填写 · 一次性` 与 `AI 回复落地后自动清空`；`autoSum` 提示/toast 保留 `每 20 轮` 字样；`mgrSystemPrompt` / `mgrUserPrompt` 保留既有段落标题锚点（`@ 场景｜时间:…｜地点:…｜在场:…｜备注:…`、`@ 事件｜时间｜地点｜事件内容`、`【当前场景（@ 场景 行）】`、`【事件流水（@ 事件 行）】`、`事件 ≠「历史」条目`、`【当前场景（@ 场景 行用`、`【最近事件（已记录，不要重复记`）。
- **不做什么（Out of Scope）**：
  - 不做两次独立副 API 调用（模式 B）；
  - 不修改 `books/frag/*.md` 或 `books/sub/*.md`（世界书规则保持不变）；
  - 不碰 `main` 分支（严禁推送/合并 `main`）。

## 3. Ordered Steps（执行步骤）

### Step 1：下一步剧情数据结构与注入加固（`script/src/04-story-inject.js`）
1. **扩展节拍与快照归一（`storyNextBeatsNorm` / `storyNextNorm` / `storySlot` / `setStoryNextBeats` / `clearConsumedNextStory`）**：
   - `storyNextBeatsNorm(arr)`：每拍保留可选字段 `actor`（`String(raw.actor || '').trim().slice(0, 30)`，仅非空时写入或统一存 `actor: ''` 但输出无多余空格）。
   - `storyNextNorm(nx)`：增加 `keep: o.keep === true`（默认 `false` = 本轮后自动清空；`true` = 保留到手动清空）。
   - `storySlot`：增加 `nextLast`（最近一次被消耗的 `{ text, beats, at }`，经 `storyNextNorm` 归一，默认 `{ text: '', beats: [], at: 0 }`；在空槽判定中，若仅 `nextLast` 非空也可保留，或保留 `nextLast` 供页面恢复）；增加 `sceneLog`（数组，最多保留最近 30 条 `{ mkey, floor, prev }`，用于删楼/swipe/重跑/撤销回退场景）。
   - `setStoryNextBeats(beats, opts)`：支持 `opts.keep`（传 boolean 更新 `keep`，省略则保留当前 `st.next.keep`）。
   - `clearConsumedNextStory()`：
     - 若 `st.next.keep === true`，直接返回 `0`（不清空，供连续多轮使用）；
     - 否则，将当前非空的 `{ text, beats, at: Date.now() }` 复制到 `st.nextLast`，再把 `st.next` 置为 `{ text: '', beats: [], keep: false, at: 0 }`，写回并返回 `1`。
   - 新增 `restoreLastNextStory()`：将 `st.nextLast` 的 `beats`（或旧 `text`）恢复回 `st.next`（保留当前 `keep`），返回恢复的节拍数组。
2. **优化 `nextStoryBlock()`**：
   - 单条 `整段` 且 `actor` 为空（或仅有旧 `text`）：保持原有单块措辞，零回归。
   - 有 `beats` 时：每行格式为 `actor ? ((i + 1) + '. 【' + b.actor + ' · ' + b.type + '】' + text) : ((i + 1) + '. 【' + b.type + '】' + text)`。
   - 多拍（`beats.length >= 2`）尾注增加篇幅与顺序锚定：`每拍自然展开、合理分配篇幅，确保全部 N 拍都在本轮正文落地，不要前重后轻或草草略过末尾节拍`。
   - 视角冲突消解：在尾注中补充 `作者在以上节拍中明确指定的动作 / 心理 / 情节优先于常规叙事视角限制，其余未指定部分仍遵循叙事视角`（解决玩家模式下作者显式给 `<user>` 写【内心想法】拍与 `PLAY_MODE_PROMPT.player` 打架的问题）。

### Step 2：剧情写入一致性与精准度加固（`script/src/04-story-inject.js` + `script/src/07-ui-pages.js` + `script/src/12-we-engine.js`）
1. **`@ 场景` 增量在场语法与角色名容错（`04-story-inject.js`：`storyAtParse` / `storyResolvePresent` / `storyApplyAt`）**：
   - `STORY_SCENE_FIELDS` 支持解析 `在场+`（别名 `加入`、`入场`、`新增在场`）与 `在场-`（别名 `离开`、`离场`、`移除在场`）。
   - `storyResolvePresent(base, raw)`：匹配前清洗名称常见前后缀（如去首尾 `角色·` / `人物·`、去尾部 `（主角）` / `(主角)` / `（玩家）` / `(玩家)`），再按标题/触发词匹配；非上帝模式仍把玩家名归入 `unknown` 并提示「玩家天然在场」。
   - `storyApplyAt(base, raw, layer)`：
     - `在场`（全量）：保持现有逻辑（空值清空，非空按解析结果替换）；
     - `在场+`：合并 `r.ids` 到 `sc.present`（去重）；
     - `在场-`：从 `sc.present` 移除 `r.ids`；
     - 写入新 `st.scene` 前，若 `layer && layer.mkey` 非空且本次 `sceneLog` 中尚未为该 `mkey` 记录过 `prev`，则把变更前的 `storySceneNorm(st.scene)` 追加到 `st.sceneLog`（保留最近 30 条）。
2. **`@ 场景` 按楼层回退（`04-story-inject.js` + `12-we-engine.js`）**：
   - 在 `04-story-inject.js` 新增 `storyRollbackSceneForKeys(keys)` 与 `storyPruneDeadSceneLog()`：
     - 当 `storyDropFloorKeys(keys)` 被调用（同层重跑 / `mgrUndoFloor` / 单卡重新生成）时：若 `sceneLog` 存在对应 `mkey` 的记录（取最早被丢弃那条的 `prev`），恢复 `st.scene = storySceneNorm(entry.prev)` 并移除对应 `sceneLog` 项。
     - 当 `storyPruneDeadEvents()` 被 `rebuildFromChat()` 调用（删楼 / swipe / 编辑）时：同步检查 `st.sceneLog` 中已不在当前存活 AI 楼层里的条目；若存在死楼层记录，按**最早一条被删/失效楼层的 `prev`** 恢复 `st.scene`（前提：若用户在失效楼层之后手动改过场景且 `st.scene.at` 明显晚于最后一条 `sceneLog` 记录，则尊重用户手改，可记 `sceneLog` 条目 `appliedAt` 比对 `st.scene.at === lastLog.appliedAt` 或 `st.scene.at <= lastLog.appliedAt`），并清理死 `sceneLog` 项。
3. **`@ 事件` 截断放宽与相似度去重（`04-story-inject.js`）**：
   - `STORY_EVENT_TEXT_CLIP` 从 `40` 提高到 `70`（`STORY_EVENT_TEXT_MAX` 保持 `100`）。
   - 新增辅助函数 `storyEventSimilar(a, b)`：去空白标点后，若完全相等、包含关系（短串长度 ≥ 8 且被长串包含）、或二元字符集 Jaccard 相似度 ≥ `0.75`，判定为重复事件。在 `storyApplyAt` 的同层与最近 3 条去重中复用（保留原提示文案含 `最近已记过同样的事件` / `本轮已记过同样的事件`）。
4. **自动大总结按未总结事件阈值优先触发（`04-story-inject.js` + `07-ui-pages.js`）**：
   - 新增常量 `STORY_AUTO_SUM_EVENTS = 12`。
   - `storyMaybeAutoSummary()`：开启 `st.autoSum` 后，若未总结事件数 `unsum >= STORY_AUTO_SUM_EVENTS` **或**（`aiN > 0 && aiN % STORY_AUTO_SUM_ROUNDS === 0 && unsum > 0`），且本轮 `Number(st.autoSumAt) !== aiN`，则触发 `storyGenSummary({ auto: true })` 并记 `st.autoSumAt = aiN`。
   - `storySummaryCardHtml()` 与勾选 toast 文案保留 `每 20 轮` 同时补充 `或未总结满 12 条`。

### Step 3：副 API 写入管线重构与加固（`script/src/10-subapi.js` + `script/src/12-we-engine.js`）
1. **配置项扩展（`10-subapi.js`：`mgrCfg` / `mgrCfgSave` / `cfgPageHtml`）**：
   - `mgrCfg()` 新增：
     - `tidyWithFloor: false`（每轮顺手整理整库，默认关）；
     - `autoWriteWorld: true`（自动写设定，默认开）；
     - `autoWriteStory: true`（自动写剧情场景/事件，默认开）；
     - `retryOnBadFormat: true`（格式失守自动纠偏重试 1 次，默认开）。
   - 在 `cfgPageHtml()` 副模式配置区展示以上复选框（`data-sjda-mgrtidy`、`data-sjda-mgrworld`、`data-sjda-mgrstory`、`data-sjda-mgrretry`），并在 `11-sheets-export.js` 绑定 change 保存。
2. **上下文硬隔离 + 分层设定投喂（`10-subapi.js`：`mgrRecentDialogue` / `mgrTieredBaseContext` / `mgrUserPrompt` / `mgrSystemPrompt`）**：
   - 新增 `mgrFloorDialogueParts(rounds, floorIdx)`：
     - 把目标楼层 `arr[targetIdx]`（以及紧邻其前的一条用户消息，若有）单独作为 `targetText`；
     - 把目标之前的其余对话（最多 `rounds - 1` 轮）作为 `historyText`。
     - `mgrUserPrompt('floor', floorIdx)` 输出两个硬隔离小节：
       - `【前情参考（只读 · 仅供理解上下文，严禁从此区重复提取设定/事件/金钱变动）】`
       - `【本轮待处理楼层（第 X 楼 · 唯一写入依据）】`
   - 新增 `mgrTieredBaseContext(base, lastAiText, prevUserText)`（用于 `task !== 'dir'` 且 `!cfg.tidyWithFloor` 时）：
     - 计算「活跃条目集合」：玩家/主角 + 当前场景 `present` 人物 + 标题或任一触发词命中本轮正文/紧邻用户消息的条目 + 锁定外的在场关联条目（最多直接相邻关系 1 跳）；
     - 活跃条目用完整渲染（类似 `coreText` 子集，确保含【玩家】块、完整字段、衣装/状态等），其余未出场条目合并成紧凑索引 `【其余设定目录（精简索引；如本轮提及仍可用 ~ 修改）】`（每条 1 行：`分类·类别｜标题｜触发词`），不再同时重复倾倒全量 `coreText` + 全量 `orgCatalog`！
     - 当 `task === 'dir'` 或 `cfg.tidyWithFloor === true` 时，保留全量 `coreText` + `orgCatalog`（确保整库整理与设定方向拥有全库视野）。
   - 更新 `mgrSystemPrompt(task)` 与 `mgrUserPrompt(task, floorIdx)`：
     - 引入**模式 A 双分区协议**：明确要求设定改动写在 `<world_edit>…</world_edit>`，剧情改动（`@ 场景` / `@ 事件`）写在 `<story_edit>…</story_edit>`（空则留空块）；同时保留原有格式示例与正则锚点字符串，并在 `@ 场景` 说明中补充 `在场+:新入场人` / `在场-:离场人`（换场全量覆盖才用 `在场:…`）。
     - 当 `cfg.tidyWithFloor === false`（默认）时：任务段明确写「**本轮只记录本轮新出现 / 新变化 / 新揭示的设定与剧情，不顺手扫描整理无关旧条目**（仅对本轮新建或修改的条目补全最短不重叠触发词与明确关系）」；当 `cfg.tidyWithFloor === true` 时保留 `顺手整理整库` 指令。
     - 若 `cfg.autoWriteWorld === false`，提示词省略设定写任务；若 `cfg.autoWriteStory === false`，省略 `<story_edit>` 任务。
3. **双分区解析 + 纠偏重试 + 并发修改保护 + 配额保底（`10-subapi.js` + `12-we-engine.js`）**：
   - 新增 `mgrExtractSections(raw)`（复用/升级 `mgrExtractBody`）：
     - 先剥离 `<think>…</think>` 和外层 markdown 代码围栏（`` ```...``` ``）；
     - 分别提取 `<world_edit>…</world_edit>`（`worldBody`）和 `<story_edit>…</story_edit>`（或中文别名 `<剧情编辑>`，记为 `storyBody`）；
     - 兼容兜底：若没有 `<story_edit>`，但 `<world_edit>` 内含 `@` 行，照常把 `@` 行分流到剧情管线；若无标签但整段是协议行，按符号自动分流；两者皆未命中返回 `null`。
   - **格式失守单次纠偏重试**：在 `mgrRunFloor` 中，若 `sections == null` 且 `cfg.retryOnBadFormat !== false` 且原始返回非空，追加一次简短纠偏调用（把原输出截断 ≤400 字交给模型「仅按 `<world_edit>…</world_edit>` 和 `<story_edit>…</story_edit>` 格式重新输出，不要解释」），再解析一次。
   - **并发编辑保护（`mgrRunFloor`）**：
     - 在调用 `orgCallModel` 前记录 `baseSig0 = weStable(normBase(readBase()))` 与 `sceneAt0 = Number((readStory().scene || {}).at) || 0`；
     - 返回后先检查 `base`：若等待期间用户手动改动了设定（`!opts.force && weStable(normBase(readBase())) !== baseSig0`），把最新 `readBase()` 作为 `work`（且不回退用户手改，只增量叠加不冲突操作，同时记日志；若连基线都已推进则重读最新 `base` 再应用，绝不拿调用前的旧 `forcedBase`/`st.base` 覆盖用户手改！）；
     - 检查 `scene`：若等待期间 `Number((readStory().scene || {}).at) || 0 !== sceneAt0`（用户手动改了场景），跳过本次 `@ 场景` 写入并在 `storySkips` 记录「等待期间已手动修改当前场景，跳过自动覆盖」，但 `@ 事件` 仍正常写入。
   - **配额计数不因跳过挤掉有效关系（`12-we-engine.js`：`weApply`）**：
     - 将 `weApply` 中两处 `if (done.length + skip.length >= maxOps)` 改为 **`if (done.length >= maxOps)`**（同时增加硬防爆上限 `done.length + skip.length >= maxOps * 3` 防止恶意超长输入），确保前序语法错误/跳过行不会挤掉后置的合法 `=` 关系行！
   - **运行态与变更摘要记录（`10-subapi.js`）**：
     - 在 `mgrRunFloor` 开始前把运行态（模块变量 `mgrRunning = { floor: id + 1, at: Date.now() }`）置位并触发轻量 `rerender()`（仅当面板打开时），`finally` 清空。
     - `o.mgrLast` 补充细粒度统计：`worldN`（设定生效数）、`storyN`（剧情生效数）、`sceneCh`（boolean）、`evN`（新增事件数）、`briefs`（最多 8 条简短摘要数组，含设定与场景/事件）、`skips`（最多 6 条跳过原因简述）。

### Step 4：剧情页 UI 全面升级（`script/src/05-ui-core.js` + `script/src/11-sheets-export.js` + `script/src/09-panel.css`）
1. **副 API 本轮变更摘要条（`05-ui-core.js`：`storyMgrBarHtml()`）**：
   - 在 `storyPageHtml()` 顶部（`[data-sjda-nextcard]` 之前）渲染 `<div class="sjda-mgrbar" data-sjda-mgrbar="1">…</div>`（仅 `mgrIsSub()` 时展示，**不使用 `.sjda-pfcard`**）：
     - 若 `mgrRunning`：显示 `副 API：正在处理第 X 楼…`；
     - 否则读 `readOps().mgrLast`：显示 `副 API · 第 X 楼：设定 N · 场景/事件 M（跳过 S）` 或失败原因；
     - 提供快捷按钮：`明细`（展开/折叠 `UI.mgrDetail`，列出 `briefs` 与 `skips`）、`重跑`（`data-sjda-mgrnow="1"`）、`撤销`（`data-sjda-mgrundo="1"`）。
2. **下一步剧情卡片升级（`05-ui-core.js`：`storyPageHtml` / `nextBeatRowHtml` / 新增动作函数）**：
   - 卡片头部：保留 `下一步剧情` + 标签（默认 `仅你填写 · 一次性`；若勾选持续锁定显示 `仅你填写 · 持续保留`）；新增动态状态徽标（`待生效 · N 拍` / `有未保存修改`）。
   - 每拍行 `nextBeatRowHtml(b, i, n, actors)`：
     - 新增可选角色下拉 `<select class="sjda-input sjda-nbactor" data-sjda-beat-actor="i">`：首项 `（不限角色）`，接着优先列「当前在场人物 + 玩家/主角」（带 `· 在场` 标记），再列其余「角色·人物」。
     - 行操作增加 `＋`（`data-sjda-beatinsert="i"`，在当前拍下方直接插入一拍）。
   - 卡片底部操作区：
     - 保留 `＋ 添加一条节拍`、`保存`（`data-sjda-nextsave`）、`清空`（`data-sjda-nextclear`）；
     - 若 `st.nextLast` 非空（有最近一次被消耗的节拍）：展示**`恢复上次（N 拍）`**按钮（`data-sjda-nextrestore="1"`）；
     - 新增**`批量拆拍`**按钮（`data-sjda-nextsplit="1"`，打开轻量浮层粘贴多行文本，按非空行一键拆成节拍追加或替换到草稿）；
     - 新增**`保留直到手动清空`**勾选框（`data-sjda-nextkeep="1"`，默认不勾选；勾选时保存为 `keep: true`）；
     - 新增**`预览注入`**折叠按钮（`data-sjda-nextprev="1"`，切换 `UI.nextPrev`，展开显示基于当前草稿生成的 `nextStoryBlock` 预览原文）。
   - `syncNextDraftFromDom()` 同步读取 `data-sjda-beat-actor` / `data-sjda-beat-type` / `data-sjda-beat-text`，并标记草稿未保存态对比（`nextDraftDirty()`）。
3. **事件绑定与样式（`11-sheets-export.js` + `09-panel.css`）**：
   - 在 `11-sheets-export.js` 绑定 `data-sjda-beat-actor` change、`data-sjda-beatinsert`、`data-sjda-nextrestore`、`data-sjda-nextsplit`、`data-sjda-nextsplitok`、`data-sjda-nextkeep`、`data-sjda-nextprev`、`data-sjda-mgrdetail` 以及配置页新开关 `data-sjda-mgrtidy` / `data-sjda-mgrworld` / `data-sjda-mgrstory` / `data-sjda-mgrretry`。
   - 在 `09-panel.css` 补充 `.sjda-mgrbar`、`.sjda-nbactor`、`.sjda-nbstatus`、`.sjda-nbprev` 样式，保持括号配对与移动端自适应（注意 `test-drift.mjs` 的 CSS 括号守卫）。

### Step 5：版本号、构建产物、测试更新与新增回归（`00-header.js` / `manifest.json` / `ext/build-ext.mjs` / `_test/*`）
1. 将 `script/src/00-header.js` 中 `VERSION` 升至 `'6.8.0'`（保持 2 空格缩进），同步 `manifest.json` 的 `version` 为 `"6.8.0"`，运行 `node ext/build-ext.mjs` 重建 `script/编辑器.src.js` 与 `ext/editor.js`。
2. **更新 2 处因架构升级而有意变更的既有测试断言（`_test/test-v2.mjs`）**：
   - 约 L1767：改为验证默认模式不强制带 `顺手整理整库`（聚焦本轮增量记录），开启 `tidyWithFloor: true` 后包含 `顺手整理整库`；
   - 约 L2518：改为验证删掉第 3 楼后，事件回退且 **`@ 场景` 随 `sceneLog` 自动回退到第 2 楼的 `城南钟楼顶层`**。
3. **新增回归测试**：
   - `_test/test-v2.mjs`（新增 `§37`）：
     - 下一步剧情：`actor` 主体格式化与留空兼容、`nextLast` 消耗快照与 `restoreLastNextStory`、删楼不自动复活、`keep: true` 不自动清空、多拍篇幅锚定与视角优先级提示；
     - 副 API 设定/剧情写入：`<world_edit>` + `<story_edit>` 双分区解析与旧格式兼容、前情参考/本轮楼层硬隔离、默认不顺手整理整库 + 分层设定索引、`@ 场景` 的 `在场+:` / `在场-:` 增量修改、角色名括号/前缀容错、`@ 场景` 在删楼 / `mgrUndoFloor` 时自动回退、等待期间手改场景不被覆盖、`@ 事件` 70 字截断与相似度去重、`weApply` 跳过行不挤占合法关系配额、未总结事件满 12 条自动触发大总结、格式失守 1 次纠偏重试。
   - `_test/test-ui-v2.mjs`（新增 `5ae`）：
     - 剧情页副 API 摘要条渲染与明细展开（不破坏 4 张 `.sjda-pfcard` 断言）、角色主体下拉与行内 `＋` 插入、消耗后出现「恢复上次」并一键回填、「保留直到手动清空」开关、批量拆拍浮层、注入原文预览折叠、配置页新开关持久化。
4. 按 `_agents/PROTOCOL.md` 更新 `_agents/HANDOFF.md`（≤40 行），并在 `dev` 上执行 `node _agents/scripts/relay.mjs checkpoint` 推送。

## 4. Verification Commands（验证命令与预期输出）
- `node ext/build-ext.mjs --check` — 预期：退出码 0，校验通过（`rules.js` / `editor.js` / `manifest.json` 全部对齐）
- `node books/build.mjs --check` — 预期：退出码 0，校验通过
- `node _test/test-drift.mjs` — 预期：0 失败（含纯 LF、CSS 括号、`CAT_DEFS` 一致性）
- `node _test/test-v2.mjs` — 预期：0 失败（含 `§36` 全部通过 + 新增 `§37` 全部通过）
- `node _test/test-ui-v2.mjs` — 预期：0 失败（含 `5s`/`5ad` 全部通过 + 新增 `5ae` 全部通过）
- 全量测试脚本 `for f in _test/test-*.mjs; do node "$f" || exit 1; done` — 预期：全部 26 支 0 失败 0 SKIP（若 `ST_JSDOM_URL` 需指定，沿用环境既有方式）
- `node _test/audit-injection.mjs` — 预期：正常输出，版本号显示 `6.8.0`

## 5. Acceptance Criteria（验收标准）
- [ ] 下一步剧情支持 `nextLast` 恢复上次、可选 `keep` 持续保留、每拍可选 `actor` 角色主体（优先在场+玩家/主角）、行内插拍、多行批量拆拍、折叠预览注入、未保存徽标，且兼容单条「整段」与旧数据。
- [ ] 副 API 单次调用采用 `<world_edit>` + `<story_edit>` 双分区协议（向下兼容旧格式），硬隔离前情与本轮正文，默认关闭每轮顺手整理整库并启用分层设定上下文。
- [ ] `@ 场景` 支持 `在场+:` / `在场-:` 增量修改、名称容错，并支持随删楼 / swipe / 重跑本层 / 撤销本层管理自动回退（且不覆盖等待期间用户手改）。
- [ ] `@ 事件` 注入截断放宽至 70 字、增加轻量相似度去重；自动大总结在未总结事件 ≥ 12 条或满 20 轮时触发。
- [ ] `weApply` 跳过行不再挤掉有效 `=` 关系配额；格式失守支持 1 次自动纠偏重试；剧情页顶部展示副 API 本轮变更摘要条与明细/重跑/撤销入口。
- [ ] `ext/build-ext.mjs --check`、`books/build.mjs --check`、`test-drift.mjs` 及全量 `_test/test-*.mjs` 0 失败，且纯 LF、不碰 `main`、已推送 `dev` 检查点。

## 6. Escalation / Stop Conditions（熔断条件）
- 遇到以下情况立即置为 `BLOCKED` 并写入 `.ai-handoff/escalation.md`：
  - 同一根因报错在连续 2 次修复尝试后仍然失败；
  - 需要修改计划外模块（如 `books/frag/*.md`、`index.js` 核心架构）或新增第三方依赖；
  - 发现与既有核心测试契约存在无法在不破坏产品目标前提下调和的矛盾。
